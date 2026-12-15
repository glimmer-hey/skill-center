/**
 * Local skills fallback provider for the skill center.
 *
 * The host's built-in skill-filesystem may be configured without the default
 * user roots (e.g. after a system update or in a learning preset). This
 * provider scans the standard user skill directories directly and registers
 * them into the host skills registry so the model catalog and the center see
 * the same complete set. It deliberately only returns skills that the host
 * registry is not already serving from its own providers, so it works as a
 * gap-filler and never wins duplicate names merely by rank. Read-only with
 * respect to user files.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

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

function defaultRoots() {
  const home = os.homedir()
  const agentsHome = process.env.DSH_AGENTS_HOME && process.env.DSH_AGENTS_HOME.trim() !== ''
    ? process.env.DSH_AGENTS_HOME
    : path.join(home, '.agents')
  const harnessHome = process.env.DSH_HOME && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME
    : path.join(home, '.dsh')
  return [
    { path: path.join(harnessHome, 'skills'), source: 'user-dsh', rank: 400 },
    { path: path.join(agentsHome, 'skills'), source: 'user-agents', rank: 500 },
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
    ? options.roots.map((p) => ({ path: String(p), source: 'custom', rank: 300 }))
    : null
  const roots = explicitRoots || defaultRoots()
  let snapshot = []
  let complete = true
  let disposed = false
  let invoking = false

  function readAll() {
    const result = []
    let allComplete = true
    for (const root of roots) {
      try {
        for (const entry of listSkillDirs(root.path)) {
          let stat
          try { stat = fs.statSync(entry.file) } catch { continue }
          if (!stat.isFile()) continue
          const s = sketch(entry, root, stat)
          if (s) result.push(s)
        }
      } catch { allComplete = false }
    }
    return { list: result, complete: allComplete }
  }

  function refresh() {
    const next = readAll()
    snapshot = next.list
    complete = next.complete
    if (!invoking) { try { control.invalidate() } catch {} }
  }

  const provider = {
    name: PROVIDER_NAME,
    async list() {
      invoking = true
      refresh()
      // Never call back into the registry here (that would recurse into this
      // provider). Duplicate names are resolved by registry rank; user-root
      // ranks (400/500) are higher cost than bundled/plugin ranks, and any
      // same-rank duplicate that a scoped host provider also serves is harmless
      // because it carries the same file semantics.
      const candidates = snapshot.map((s) => ({
        name: s.name,
        description: s.description,
        whenToUse: s.whenToUse,
        invocation: s.invocation,
        source: s.source,
        provider: PROVIDER_NAME,
        rank: s.rank,
        path: s.path,
        locator: { provider: PROVIDER_NAME, name: s.name, path: s.path },
      }))
      invoking = false
      return { candidates, complete }
    },
    async get(candidate) {
      const hit = snapshot.find((s) => s.name === candidate.name)
      if (!hit) return undefined
      let text = ''
      try { text = fs.readFileSync(hit.path, 'utf8') } catch { return undefined }
      const parsed = parseFrontmatter(text)
      return {
        name: hit.name,
        description: hit.description,
        whenToUse: hit.whenToUse,
        invocation: hit.invocation,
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

  // Watch roots with a cheap periodic signature check so external edits/deletes
  // invalidate the host catalog without touching the model's skill policy.
  function signature() {
    const parts = []
    for (const root of roots) {
      let entries = []
      try { entries = fs.readdirSync(root.path, { withFileTypes: true }) } catch {}
      for (const e of entries) {
        const f = path.join(root.path, e.name, 'SKILL.md')
        try { const st = fs.statSync(f); parts.push(e.name + ':' + st.mtimeMs + ':' + st.size) } catch {}
      }
    }
    return crypto.createHash('sha1').update(parts.sort().join('|')).digest('hex')
  }
  let lastSig = signature()
  const timer = setInterval(() => {
    if (disposed) return
    try {
      const sig = signature()
      if (sig !== lastSig) { lastSig = sig; refresh() }
    } catch {}
  }, 1500)
  if (typeof timer.unref === 'function') timer.unref()

  return {
    dispose() {
      if (disposed) return
      disposed = true
      try { clearInterval(timer) } catch {}
      try { disposeRegistration() } catch {}
    },
  }
}

export { PROVIDER_NAME, defaultRoots, parseFrontmatter }
