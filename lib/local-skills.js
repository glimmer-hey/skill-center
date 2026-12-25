/**
 * Local skills provider for the skill center.
 *
 * Serves two kinds of root:
 * - `extraRoots`: directories that belong to this plugin, mainly the bundled
 *   open-pstack pack. They are served in place as `custom` (rank 300), so the
 *   pack exists exactly once on disk instead of being copied into a user root.
 * - `roots` / defaults: the standard user skill directories. The host's
 *   built-in skill-filesystem may be configured without them (e.g. after a
 *   system update or in a learning preset), so the center keeps a complete
 *   view as a gap-filler.
 * Duplicate names are resolved by registry rank, not by this provider, and the
 * provider never mutates user files.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { flagsForTier, scopeHidesAt } from './state.js'

/**
 * Minimal frontmatter reader for YAML scalars and folded/literal blocks.
 * Avoids any dependency on host-internal modules or profile packages.
 */
function parseYaml(frontmatter) {
  const out = {}
  const lines = String(frontmatter ?? '').split(/\r?\n/)
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const m = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line)
    if (!m) { i += 1; continue }
    const key = m[1]
    let value = m[2].trim()
    i += 1
    if (value === '' || value === '>' || value === '>-' || value === '|' || value === '|-') {
      const folded = value.startsWith('>')
      const parts = []
      while (i < lines.length && /^\s+\S/.test(lines[i])) { parts.push(lines[i].trim()); i += 1 }
      out[key] = folded ? parts.join(' ') : parts.join('\n')
      continue
    }
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1).replace(/\\"/g, '"').replace(/''/g, "'")
    }
    if (value === 'true') out[key] = true
    else if (value === 'false') out[key] = false
    else out[key] = value
    // skip indented continuation lines of structured metadata
    while (i < lines.length && /^\s+/.test(lines[i])) i += 1
  }
  return out
}

const PROVIDER_NAME = 'skill-center-local'
const fmRe = /^---\r?\n([\s\S]*?)\r?\n---(?=\r?\n|$)/

/**
 * Ranks of the roots this provider owns.
 *
 * Two providers serve these directories. One is the host's scanner in the global
 * layer, at 400 (`~/.DSH/skills`) and 500 (`~/.agents/skills`), which
 * ignores scopes. Duplicate names in one layer are resolved by rank, so our ranks
 * sit strictly below those two and the flags we report — including the "off" we
 * use to isolate a skill — are the ones the registry keeps for global-layer reads.
 * A tie loses: the host registered first.
 *
 * This does NOT cover the catalog the model is given: the `standard` agent preset
 * mounts its own `skill-filesystem` in the preset's scope, and a nearer layer wins
 * a duplicate name outright, whatever the rank. As long as a copy of a skill sits
 * in a user root that preset scans, that copy is the one the model sees, and no
 * flag of ours can reach it. Removing the duplicates is the only way isolation
 * becomes real for a model session.
 *
 * The bundled pack keeps 300 (the registry's custom rank); it has no counterpart
 * served by the host, and it must stay above the user directories so the pack
 * remains the one authoritative copy of those 69 skills.
 */
const RANK_BUNDLED_PACK = 300
const RANK_HARNESS_HOME = 350
const RANK_AGENTS_HOME = 360

/** Told to the registry for a skill this session must not reach. */
const HIDDEN_INVOCATION = Object.freeze({ modelInvocable: false, userInvocable: false })

function defaultRoots() {
  const home = os.homedir()
  const agentsHome = process.env.DSH_AGENTS_HOME && process.env.DSH_AGENTS_HOME.trim() !== ''
    ? process.env.DSH_AGENTS_HOME
    : path.join(home, '.agents')
  const harnessHome = process.env.DSH_HOME && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME
    : path.join(home, '.dsh')
  return [
    { path: path.join(harnessHome, 'skills'), source: 'user-dsh', rank: RANK_HARNESS_HOME },
    { path: path.join(agentsHome, 'skills'), source: 'user-agents', rank: RANK_AGENTS_HOME },
  ]
}

function parseFrontmatter(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '')
  const m = fmRe.exec(src)
  if (!m) return { data: {}, body: src }
  let data = {}
  try { data = parseYaml(m[1]) ?? {} } catch { data = {} }
  return { data, body: src.slice(m[0].length) }
}

function listSkillDirs(root) {
  const out = []
  if (!root || !fs.existsSync(root)) return out
  let entries = []
  try { entries = fs.readdirSync(root, { withFileTypes: true }) } catch { return out }
  for (const ent of entries) {
    const dir = path.join(root, ent.name)
    const file = path.join(dir, 'SKILL.md')
    if (ent.isDirectory() && fs.existsSync(file)) out.push({ name: ent.name, dir, file })
    else if (ent.isFile() && ent.name.endsWith('.md')) out.push({ name: ent.name.slice(0, -3), dir: root, file: dir })
  }
  return out
}

function sketch(entry, rootSpec, stat) {
  let text = ''
  try { text = fs.readFileSync(entry.file, 'utf8') } catch { return null }
  const { data, body } = parseFrontmatter(text)
  const name = String(data.name || entry.name)
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) return null
  const invocation = {
    modelInvocable: data['disable-model-invocation'] !== true,
    userInvocable: data['user-invocable'] !== false,
  }
  return {
    name,
    description: String(data.description || ''),
    whenToUse: data.whenToUse ? String(data.whenToUse) : '',
    invocation,
    source: rootSpec.source,
    provider: PROVIDER_NAME,
    rank: rootSpec.rank,
    path: entry.file,
    directory: entry.dir,
    body,
    metadata: {},
  }
}

export function createLocalProvider(ctx, options = {}) {
  const explicitRoots = Array.isArray(options.roots) && options.roots.length > 0
    ? options.roots.map((p) => ({ path: String(p), source: 'custom', rank: RANK_BUNDLED_PACK }))
    : null
  const extraRoots = Array.isArray(options.extraRoots)
    ? options.extraRoots.filter(Boolean).map((p) => ({ path: String(p), source: 'custom', rank: RANK_BUNDLED_PACK }))
    : []
  const roots = (explicitRoots || defaultRoots()).concat(extraRoots)
  // Read on every list()/get(): changing a tier must show up immediately,
  // without waiting for a rescan to rebuild the scan cache.
  const tierOfFn = typeof options.tierOf === 'function' ? options.tierOf : null
  const scopeOfFn = typeof options.scopeOf === 'function' ? options.scopeOf : null

  const workspaceRootsFn = typeof options.workspaceRoots === 'function' ? options.workspaceRoots : null

  /**
   * Visibility is decided here, per session directory: a `scoped` skill stays out
   * of every session started outside its roots — no files, no `.git`, no copy in
   * the project folder.
   *
   * Deciding it here is not enough to enforce it: the host's own scanner serves
   * the same directories and keeps the name reachable, so the skill is still
   * listed with its invocation switched off. See `scopeHidesAt`.
   */
  function hidden(name, cwd) {
    if (!scopeOfFn) return false
    try {
      const scope = scopeOfFn(name)
      return scopeHidesAt(scope, cwd, workspaceRootsFn ? workspaceRootsFn() : [])
    } catch {
      return false
    }
  }


  // `name-only` hides the description from the model so the skill costs almost
  // no context, while the body still loads on demand. The empty string is only
  // ever internal: the host rejects a candidate whose description is empty
  // (`SKILL_INVALID_DEFINITION`), so `list()` substitutes the bare name.
  function descriptionFor(name, base) {
    if (!tierOfFn) return base
    try {
      return tierOfFn(name) === 'name-only' ? '' : base
    } catch {
      return base
    }
  }

  function invocationFor(name, base) {
    if (!tierOfFn) return base
    try {
      const tier = tierOfFn(name)
      return tier ? flagsForTier(tier) : base
    } catch {
      return base
    }
  }

  let snapshot = []
  let complete = true
  let disposed = false
  let invoking = false

  function readAll() {
    // One entry per name, keeping the lowest rank (the strongest source).
    // Without this, a name present in both a user root (400/500) and the
    // bundled pack (300) would be listed twice and get() would resolve the
    // weaker copy, so the catalog and the loaded body could disagree.
    const byName = new Map()
    let allComplete = true
    for (const root of roots) {
      try {
        for (const entry of listSkillDirs(root.path)) {
          let stat
          try { stat = fs.statSync(entry.file) } catch { continue }
          if (!stat.isFile()) continue
          const s = sketch(entry, root, stat)
          if (!s) continue
          const prev = byName.get(s.name)
          if (!prev || s.rank < prev.rank) byName.set(s.name, s)
        }
      } catch { allComplete = false }
    }
    return { list: [...byName.values()], complete: allComplete }
  }

  function refresh() {
    const next = readAll()
    snapshot = next.list
    complete = next.complete
    if (!invoking) { try { control.invalidate() } catch {} }
  }

  const provider = {
    name: PROVIDER_NAME,
    async list(lookup = {}) {
      invoking = true
      // Serve the cached scan. Directories are only re-read by an explicit
      // rescan() from the skill center, never on page open or refresh.
      // Never call back into the registry here (that would recurse into this
      // provider). Duplicate names are resolved by registry rank, which is why
      // our user-root ranks sit below the host's 400/500.
      const cwd = lookup && lookup.cwd
      const candidates = snapshot.map((s) => {
        // A hidden skill is still listed — with both invocation switches off —
        // so this entry wins the rank contest and the host's unfiltered copy of
        // the same name never reaches the model's catalog.
        const isHidden = hidden(s.name, cwd)
        return {
          name: s.name,
          description: descriptionFor(s.name, s.description) || s.name,
          whenToUse: descriptionFor(s.name, s.whenToUse),
          invocation: isHidden ? HIDDEN_INVOCATION : invocationFor(s.name, s.invocation),
          source: s.source,
          provider: PROVIDER_NAME,
          rank: s.rank,
          path: s.path,
          locator: { provider: PROVIDER_NAME, name: s.name, path: s.path },
        }
      })
      invoking = false
      return { candidates, complete }
    },
    async get(candidate, lookup = {}) {
      // The body stays unreadable from a session the scope excludes: the listing
      // already refuses the model, and this refuses anyone bypassing the catalog.
      if (!candidate || hidden(candidate.name, lookup && lookup.cwd)) return undefined
      const hit = snapshot.find((s) => s.name === candidate.name)
      if (!hit) return undefined
      let text = ''
      try { text = fs.readFileSync(hit.path, 'utf8') } catch { return undefined }
      const parsed = parseFrontmatter(text)
      return {
        name: hit.name,
        description: hit.description || hit.name,
        whenToUse: hit.whenToUse,
        invocation: invocationFor(hit.name, hit.invocation),
        source: hit.source,
        provider: PROVIDER_NAME,
        path: hit.path,
        content: parsed.body,
        metadata: {},
        resourceBase: { kind: 'directory', path: hit.directory },
      }
    },
  }

  let disposeRegistration = () => {}
  let control = { invalidate() {} }
  try {
    const skills = typeof ctx.get === 'function' ? ctx.get('skills', false) : ctx.skills
    if (skills && typeof skills.registerProvider === 'function') {
      disposeRegistration = skills.registerProvider((c) => { control = c; return provider })
      // First refresh populates the provider cache; provider.list refreshes again on read.
      refresh()
    }
  } catch (e) {
    try { console.warn('[skill-center] local provider registration failed:', e?.message || e) } catch {}
  }

  // No background watching: the roots are only re-read when the user asks for a
  // rescan from the skill center, or when a snapshot is requested.
  return {
    rescan() {
      if (disposed) return
      refresh()
      try { ctx.emit?.('skills/change') } catch {}
    },
    dispose() {
      if (disposed) return
      disposed = true
      try { disposeRegistration() } catch {}
    },
  }
}

export { PROVIDER_NAME, defaultRoots, parseFrontmatter }
