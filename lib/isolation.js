/**
 * Project isolation: wire one skill into a project folder with a symlink.
 *
 * A skill lives exactly once, in the plugin pack. Making it available to one
 * project means dropping a symlink into that project's `.agents/skills`: the
 * host resolves the project root from the session's working directory, then
 * scans `<root>/.<harness>/skills` and `<root>/.agents/skills`.
 *
 * Two rules keep this safe:
 * - creating never overwrites: any existing entry with the same name is refused;
 * - removing only ever deletes a symlink. A real directory that happens to share
 *   the name is left alone, so a hand-written skill can never be destroyed.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const SESSION_DIR = path.join('storages', 'session_projcache', 'sessions')
const LINK_FOLDER = path.join('.agents', 'skills')
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Absolute directories where a session has actually been started.
 *
 * Every record is read — an earlier version stopped after 5000 files, which made
 * whole workspaces vanish from the isolation list once the host accumulated more
 * sessions than that, with nothing in the UI to show anything was missing. The
 * files are small and this result is cached by the caller, so the honest option
 * is to read them all.
 */
export function readSessionCwds(harnessHome) {
  const dir = path.join(harnessHome, SESSION_DIR)
  let entries = []
  try { entries = fs.readdirSync(dir) } catch { return [] }
  const out = new Set()
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, entry), 'utf8'))
      const cwd = raw?.record?.identity?.cwd
      if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) continue
      // A record exists as soon as a session is opened, including one that was
      // closed without asking anything: those carry `lastTurn: 0` and must not
      // make a folder look like a project someone works in. A missing field means
      // an older format, where nothing can be said — count it rather than hide it.
      const lastTurn = raw?.record?.rows?.turnBoundary?.val?.lastTurn
      if (typeof lastTurn === 'number' && lastTurn < 1) continue
      out.add(cwd)
    } catch {}
  }
  return [...out]
}

/**
 * Folders that may receive an isolation link: the ones the host recorded as a
 * workspace AND that actually hosted a session. A registered folder nobody ever
 * opened a session in gains nothing from a link.
 */
export function linkTargets({ workspaces = [], sessionCwds = [] } = {}) {
  const cwds = sessionCwds.filter((c) => typeof c === 'string' && c !== '')
  const hadSession = (p) => cwds.some((c) => c === p || c.startsWith(p + path.sep))
  const out = []
  for (const p of workspaces) {
    if (typeof p !== 'string' || !path.isAbsolute(p)) continue
    // A session started in a sub directory still counts: the host resolves the
    // project upward, so requiring an exact match dropped whole workspaces.
    if (!hadSession(p)) continue
    if (out.includes(p)) continue
    out.push(p)
  }
  return out
}

function linkDir(root) {
  return path.join(root, LINK_FOLDER)
}

/** Symlinks currently placed in one project folder, with their targets. */
export function listLinks(root) {
  const dir = linkDir(root)
  let entries = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return [] }
  const out = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    let stat
    try { stat = fs.lstatSync(full) } catch { continue }
    if (!stat.isSymbolicLink()) continue
    let target = ''
    try { target = fs.readlinkSync(full) } catch {}
    out.push({ name: entry.name, path: full, target })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Link one skill folder into one project.
 * Refuses anything that would replace an existing entry.
 */
export function linkSkill({ root, sourceDir, name } = {}) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) return { ok: false, code: 'BAD_ROOT' }
  if (typeof sourceDir !== 'string' || !path.isAbsolute(sourceDir)) return { ok: false, code: 'BAD_SOURCE' }
  if (typeof name !== 'string' || !NAME_RE.test(name)) return { ok: false, code: 'BAD_NAME' }
  try {
    if (!fs.statSync(sourceDir).isDirectory()) return { ok: false, code: 'BAD_SOURCE' }
    if (!fs.existsSync(path.join(sourceDir, 'SKILL.md'))) return { ok: false, code: 'NO_SKILL_MD' }
  } catch { return { ok: false, code: 'BAD_SOURCE' } }

  const dir = linkDir(root)
  const dest = path.join(dir, name)
  try {
    const existing = fs.lstatSync(dest)
    if (existing.isSymbolicLink()) {
      let target = ''
      try { target = fs.readlinkSync(dest) } catch {}
      if (path.resolve(dir, target) === sourceDir) return { ok: true, path: dest, unchanged: true }
      return { ok: false, code: 'LINK_EXISTS', path: dest, target }
    }
    return { ok: false, code: 'OCCUPIED', path: dest }
  } catch {}

  try {
    fs.mkdirSync(dir, { recursive: true })
    // Relative link: the project folder stays movable and readable in a backup.
    fs.symlinkSync(path.relative(dir, sourceDir), dest, 'dir')
    return { ok: true, path: dest }
  } catch (e) {
    return { ok: false, code: 'LINK_FAILED', message: String(e?.message ?? e) }
  }
}

/** Remove one isolation link. Only a symlink is ever removed. */
export function unlinkSkill({ root, name } = {}) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) return { ok: false, code: 'BAD_ROOT' }
  if (typeof name !== 'string' || !NAME_RE.test(name)) return { ok: false, code: 'BAD_NAME' }
  const dest = path.join(linkDir(root), name)
  let stat
  try { stat = fs.lstatSync(dest) } catch { return { ok: false, code: 'NOT_FOUND' } }
  if (!stat.isSymbolicLink()) return { ok: false, code: 'NOT_A_LINK', path: dest }
  try {
    fs.unlinkSync(dest)
    return { ok: true, path: dest }
  } catch (e) {
    return { ok: false, code: 'UNLINK_FAILED', message: String(e?.message ?? e) }
  }
}

/** Default harness home, matching the rest of the plugin. */
export function defaultHarnessHome() {
  const fromEnv = process.env['DSH_HOME']
  if (fromEnv && String(fromEnv).trim() !== '') return fromEnv
  return path.join(os.homedir(), '.dsh')
}
