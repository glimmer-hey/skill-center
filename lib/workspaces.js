/**
 * Project isolation index: the host records every workspace directory it has
 * opened. We turn that flat list into the folders a user actually recognises —
 * the top-level directories under the workspaces' common ancestor — and report
 * which skills each one can see through its own .agents/skills folder.
 *
 * Nothing here is hard-coded: the ancestor and its children are derived from
 * whatever the running installation recorded, so another user's layout works
 * the same way.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const WORKSPACE_STORE = path.join('storages', 'workspace.json')

/** One storage table as a row list: newer files key records by id, older ones store an array. */
function rowsOf(table) {
  if (Array.isArray(table)) return table.filter((row) => row && typeof row === 'object')
  if (!table || typeof table !== 'object') return []
  const rows = []
  for (const [id, row] of Object.entries(table)) {
    if (!row || typeof row !== 'object') continue
    rows.push(typeof row.id === 'string' && row.id ? row : { ...row, id })
  }
  return rows
}

/**
 * Every directory the host records as a workspace.
 *
 * The `workspace` storage domain moved to version 3: a workspace no longer
 * names one directory. It owns an environment (`defaultEnvironmentId`) whose
 * `resources` are the directories it spans, the first being its main one, so
 * reading `row.path` on a v3 file yields nothing at all — which silently
 * leaves the panel with no projects and isolation switched off for everyone.
 * Both shapes are read here; version 2 rows keep their single `path`.
 */
export function workspaceDirectories(raw) {
  const tables = raw && typeof raw === 'object' && raw.tables && typeof raw.tables === 'object' ? raw.tables : {}
  const environments = new Map()
  for (const env of rowsOf(tables.environments)) environments.set(env.id, env)
  const out = []
  for (const row of rowsOf(tables.workspaces)) {
    const updatedAt = Number(row.updatedAt) || 0
    const workspaceId = typeof row.id === 'string' ? row.id : ''
    // Version 2 and earlier: one directory per record.
    if (typeof row.path === 'string' && row.path.trim() !== '') {
      out.push({ path: row.path.trim(), updatedAt, workspaceId })
      continue
    }
    // Version 3 and later: the directories live on the default environment.
    const env = environments.get(row.defaultEnvironmentId)
    for (const resource of Array.isArray(env?.resources) ? env.resources : []) {
      if (!resource || resource.kind !== 'dir') continue
      const dir = typeof resource.path === 'string' ? resource.path.trim() : ''
      if (dir !== '') out.push({ path: dir, updatedAt, workspaceId })
    }
  }
  return out
}

/** Read the host's workspace records. Missing or malformed file → empty list. */
export function readWorkspacePaths(harnessHome = path.join(os.homedir(), '.dsh')) {
  let raw
  try {
    raw = JSON.parse(fs.readFileSync(path.join(harnessHome, WORKSPACE_STORE), 'utf8'))
  } catch {
    return []
  }
  const seen = new Set()
  const out = []
  for (const entry of workspaceDirectories(raw)) {
    const p = entry.path
    if (!path.isAbsolute(p) || seen.has(p)) continue
    // A record can outlive the folder it points at.
    try {
      if (!fs.statSync(p).isDirectory()) continue
    } catch {
      continue
    }
    seen.add(p)
    out.push({ path: p, updatedAt: entry.updatedAt, workspaceId: entry.workspaceId })
  }
  return out
}

/** Deepest directory that contains every given path. */
export function commonAncestor(paths) {
  const list = paths.filter((p) => typeof p === 'string' && p)
  if (!list.length) return ''
  let parts = list[0].split(path.sep).filter(Boolean)
  for (const p of list.slice(1)) {
    const other = p.split(path.sep).filter(Boolean)
    let i = 0
    while (i < parts.length && i < other.length && parts[i] === other[i]) i++
    parts = parts.slice(0, i)
  }
  return path.sep + parts.join(path.sep)
}

/**
 * Group workspaces by the top-level folder under their common ancestor.
 * `ignorePrefix` drops records that live inside the harness's own directory —
 * those are internal scratch spaces, not places a user organises projects in.
 */
export function projectRoots({ harnessHome, ignorePrefix } = {}) {
  const home = harnessHome || path.join(os.homedir(), '.dsh')
  const skip = ignorePrefix || path.join(os.homedir(), '.dsh')
  const all = readWorkspacePaths(home)
  const usable = all.filter((w) => !w.path.startsWith(skip + path.sep) && w.path !== skip)
  if (!usable.length) return { ancestor: '', roots: [] }
  const ancestor = commonAncestor(usable.map((w) => w.path))
  const byName = new Map()
  for (const w of usable) {
    const rel = path.relative(ancestor, w.path)
    const top = rel.split(path.sep)[0]
    if (!top) continue
    const entry = byName.get(top) || { id: top, name: top, path: path.join(ancestor, top), workspaces: [], updatedAt: 0 }
    entry.workspaces.push(w.path)
    entry.updatedAt = Math.max(entry.updatedAt, w.updatedAt)
    byName.set(top, entry)
  }
  const roots = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh'))
  return { ancestor, roots }
}

/**
 * Skills visible to one project root.
 *
 * The host resolves a project root from the session's working directory upward
 * (the first `.git`), then scans that root's own `.<harness>/skills` and
 * `.agents/skills`. Everything above it — the plugin pack, the user roots, the
 * bundled set — is visible from anywhere. So a session started under `<root>`
 * sees the whole catalog; `local` marks the entries that only exist because of
 * this folder.
 */
export function skillsForRoot(root, cards) {
  const prefix = root.path + path.sep
  const local = cards.filter((c) => typeof c.path === 'string' && c.path.startsWith(prefix))
  return { visible: cards, local }
}

/**
 * Skill folders physically inside one project root, read from disk.
 * The registry only knows skills it already discovered, so a project skill the
 * host has not picked up yet (a fresh pilot, an unparsable frontmatter) would be
 * invisible here. Reading the two directories answers "what does this folder
 * itself carry" without depending on the catalog.
 */
export function localSkillNames(root, harnessDirName = '.dsh') {
  const candidates = [
    path.join(root.path, harnessDirName, 'skills'),
    path.join(root.path, '.agents', 'skills'),
  ]
  const names = new Set()
  for (const dir of candidates) {
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      if (entry.isFile() && entry.name.endsWith('.md')) { names.add(entry.name.slice(0, -3)); continue }
      // A symlinked skill directory must count too: that is how isolation links
      // are placed, and readdirSync reports a symlink as neither file nor dir.
      try {
        if (!fs.statSync(full).isDirectory()) continue
      } catch { continue }
      if (fs.existsSync(path.join(full, 'SKILL.md'))) names.add(entry.name)
    }
  }
  return [...names]
}

/**
 * The project a directory belongs to.
 *
 * The host resolves a session's project root by walking up from the working
 * directory to the first `.git`. Isolation has to use the same boundary or a
 * setting made for "the project" would not match what the host thinks the
 * project is. A directory with no `.git` above it is its own unit: guessing a
 * parent there would silently widen the scope.
 */
export function projectRootOf(dir, { maxDepth = 40 } = {}) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return ''
  let cur = dir
  for (let i = 0; i < maxDepth; i += 1) {
    try {
      if (fs.existsSync(path.join(cur, '.git'))) return cur
    } catch {}
    const up = path.dirname(cur)
    if (up === cur) break
    cur = up
  }
  return ''
}

/**
 * Fold workspaces into assignable units: one per project root, with the
 * workspaces that belong to it.
 *
 * Assigning at a project root covers everything under it, because visibility is
 * matched by path prefix. Keeping the individual workspaces as well lets a user
 * go finer inside one project without inventing a second mechanism.
 */
export function isolationUnits(workspaces) {
  const byRoot = new Map()
  for (const raw of workspaces) {
    const dir = typeof raw === 'string' ? raw : ''
    if (!dir || !path.isAbsolute(dir)) continue
    const root = projectRootOf(dir) || dir
    const entry = byRoot.get(root) || { root, workspaces: [], selfOnly: root === dir }
    if (!entry.workspaces.includes(dir)) entry.workspaces.push(dir)
    entry.selfOnly = entry.selfOnly && root === dir
    byRoot.set(root, entry)
  }
  const units = [...byRoot.values()].map((u) => ({
    root: u.root,
    name: path.basename(u.root) || u.root,
    workspaces: u.workspaces.sort(),
    workspaceCount: u.workspaces.length,
    // No second level worth offering: this directory is nobody's subdirectory,
    // so a child row would only repeat the same path. Says nothing about `.git`.
    selfOnly: u.selfOnly,
  }))
  units.sort((a, b) => a.name.localeCompare(b.name, 'zh'))
  return units
}

/**
 * Turn the stored project list into assignable rows.
 *
 * A row is a path prefix, not a repository: every registered workspace under it
 * belongs to it, which is also exactly how visibility is matched later. So a
 * folder needs no `.git` to be its own project, and one folder holding two
 * repositories can still be split into two rows.
 * Returns null for an empty list, so the caller keeps the automatic seed.
 */
export function unitsFromProjects(projects, live) {
  const entries = Object.entries(projects && typeof projects === 'object' ? projects : {})
    .filter(([root]) => typeof root === 'string' && root.startsWith('/'))
  if (entries.length === 0) return null
  const owns = (root, dir) => dir === root || dir.startsWith(root + path.sep)
  return entries.map(([root, value]) => {
    const workspaces = (Array.isArray(live) ? live : []).filter((dir) => owns(root, dir)).sort()
    const selfOnly = !(Array.isArray(live) ? live : []).some((dir) => dir !== root && owns(root, dir))
    return {
      root,
      name: (value && typeof value.name === 'string' && value.name) || path.basename(root) || root,
      workspaces: workspaces.length ? workspaces : [root],
      workspaceCount: workspaces.length || 1,
      selfOnly,
      origin: 'list',
    }
  }).sort((a, b) => a.name.localeCompare(b.name, 'zh'))
}
