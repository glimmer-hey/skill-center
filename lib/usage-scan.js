/**
 * Invocation counts, read from the host's own session logs.
 *
 * The host keeps no per-skill call ledger and does not route an invocation
 * through the provider (it reads the file by path), so there is nothing to
 * observe at runtime. What it *does* keep is the transcript of every session:
 * a JSONL file, one line per event, with `tool/call` rows carrying the tool name
 * and its arguments. A skill invocation is a `tool/call` named `skill` whose
 * arguments name the skill — that is the honest source for a usage count.
 *
 * Three constraints shape this module:
 * - Logs can be large (here: 717 files, 170 MB compressed), so they are read as
 *   a stream and only candidate lines are parsed.
 * - A full pass must never block a page: callers pass a deadline and get a
 *   `partial` flag, then continue on the next call.
 * - A file is only re-read when its size or mtime changed.
 */

import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import * as zlib from 'node:zlib'
import { createInterface } from 'node:readline'

const TOOL_CALL_MARK = '"type":"tool/call"'
const USER_MSG_MARK = '"type":"user/message"'
/** Per transcript cap for extracted task text; the project level caps again. */
const MAX_TASK_CHARS = 2000
/** Text that is injected by the host or by an agent, not written by a person. */
const NOISE_BLOCKS = [
  /<system-reminder>[\s\S]*?<\/system-reminder>/g,
  /<relevant-memories>[\s\S]*?<\/relevant-memories>/g,
  /<response-annotations>[\s\S]*?<\/response-annotations>/g,
]
const AGENT_OPENER = /^\s*你是[\s\S]{0,40}?启动的[\s\S]{0,20}?agent/i
const SKILL_TOOL = 'skill'
/** A single transcript line larger than this is a tool result, never a call. */
const MAX_LINE_BYTES = 4 * 1024 * 1024
const FILE_RE = /^session(?:\.[a-z0-9]+)?\.jsonl(?:\.zstd)?$/i

/** Every transcript file under <sessions>/<project>/<session>/. */
export async function listSessionLogs(sessionsDir) {
  const out = []
  let projects = []
  try { projects = await fsp.readdir(sessionsDir, { withFileTypes: true }) } catch { return out }
  for (const project of projects) {
    if (!project.isDirectory()) continue
    const projectDir = path.join(sessionsDir, project.name)
    let sessions = []
    try { sessions = await fsp.readdir(projectDir, { withFileTypes: true }) } catch { continue }
    for (const session of sessions) {
      if (!session.isDirectory()) continue
      const sessionDir = path.join(projectDir, session.name)
      let entries = []
      try { entries = await fsp.readdir(sessionDir, { withFileTypes: true }) } catch { continue }
      // A session can keep several generations; the highest one is the current
      // log. Reading every generation would count the same calls twice.
      const logs = entries.filter((e) => e.isFile() && FILE_RE.test(e.name)).map((e) => e.name)
      if (logs.length === 0) continue
      const chosen = pickLatestGeneration(logs)
      if (chosen) out.push(path.join(sessionDir, chosen))
    }
  }
  return out
}

/** `session.jsonl.zstd` beats `session.v2.jsonl.zstd` beats `session.v4...`. */
function pickLatestGeneration(names) {
  let best = null
  let bestRank = -1
  for (const name of names) {
    const m = /^session(?:\.([a-z0-9]+))?\.jsonl/i.exec(name)
    const tag = m && m[1] ? m[1] : ''
    const rank = /^v\d+$/i.test(tag) ? Number(tag.slice(1)) : 0
    if (rank > bestRank) { bestRank = rank; best = name }
  }
  return best
}

/**
 * Task text a person actually typed in this session.
 *
 * The transcript mixes three kinds of "user" message: real prompts, host
 * injections wrapped in reminder tags, and prompts an agent wrote for another
 * agent. Only the first kind says what this project was used for, so the other
 * two are removed rather than counted as context.
 */
export function cleanTaskText(raw) {
  let text = String(raw || '')
  for (const re of NOISE_BLOCKS) text = text.replace(re, ' ')
  if (AGENT_OPENER.test(text)) return ''
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * Count skill loads in one transcript.
 * Returns the per-skill counts and the most recent timestamp seen for each.
 */
export async function scanLogFile(file, { signal } = {}) {
  const counts = Object.create(null)
  const last = Object.create(null)
  let cwd = ''
  const tasks = []
  const zstd = /\.zstd$/i.test(file)
  if (zstd && typeof zlib.createZstdDecompress !== 'function') {
    const err = new Error('zstd-unavailable')
    err.code = 'ZSTD_UNAVAILABLE'
    throw err
  }
  const source = fs.createReadStream(file)
  const stream = zstd ? source.pipe(zlib.createZstdDecompress()) : source
  const rl = createInterface({ input: stream, crlfDelay: Infinity })
  try {
    for await (const line of rl) {
      if (signal && signal.aborted) break
      if (line.length > MAX_LINE_BYTES) continue
      // The header line carries the working directory this session ran in, which
      // is what lets a call be attributed to a project rather than to "somewhere".
      if (cwd === '' && line.indexOf('"type":"session"') !== -1) {
        try {
          const head = JSON.parse(line)
          if (typeof head.cwd === 'string' && head.cwd !== '') cwd = head.cwd
        } catch {}
        continue
      }
      if (line.indexOf(USER_MSG_MARK) !== -1 && tasks.length < MAX_TASK_CHARS) {
        try {
          const row = JSON.parse(line)
          const parts = ((row.data && row.data.content) || [])
            .filter((c) => c && c.type === 'text' && typeof c.text === 'string')
            .map((c) => c.text)
          const cleaned = cleanTaskText(parts.join('\n'))
          if (cleaned.length >= 4) tasks.push(cleaned.slice(0, 400))
        } catch {}
        continue
      }
      // Cheap reject first: most lines are prompts, messages and results.
      if (line.indexOf(TOOL_CALL_MARK) === -1) continue
      let row
      try { row = JSON.parse(line) } catch { continue }
      const data = row && row.data
      if (!data || data.name !== SKILL_TOOL) continue
      let args
      try { args = JSON.parse(data.arguments) } catch { args = null }
      const name = args && typeof args.name === 'string' ? args.name : ''
      if (!name) continue
      counts[name] = (counts[name] || 0) + 1
      const at = Number(row.time) || 0
      if (at > (last[name] || 0)) last[name] = at
    }
  } finally {
    rl.close()
    stream.destroy()
    source.destroy()
  }
  return { counts, last, cwd, tasks: tasks.join(' ').slice(0, MAX_TASK_CHARS) }
}

/** Cache key for one file: anything but size and mtime means "unchanged". */
async function fileStamp(file) {
  try {
    const info = await fsp.stat(file)
    return { size: info.size, mtime: Math.floor(info.mtimeMs) }
  } catch {
    return null
  }
}

/**
 * Advance a scan by at most `maxFiles` files or `maxMs` milliseconds.
 *
 * `cache` is the caller's per-file record ({ [file]: {size, mtime, counts, last} })
 * and is mutated in place; the result says how much work is left so the caller
 * can keep the request short and continue on the next one.
 */
export async function scanStep(files, cache, { maxFiles = 60, maxMs = 6000, now = Date.now() } = {}) {
  let scanned = 0
  let reused = 0
  let failed = 0
  const started = Date.now()
  const pending = []
  for (const file of files) {
    if (scanned >= maxFiles || Date.now() - started > maxMs) { pending.push(file); continue }
    const stamp = await fileStamp(file)
    if (!stamp) { failed += 1; delete cache[file]; continue }
    const hit = cache[file]
    if (hit && hit.size === stamp.size && hit.mtime === stamp.mtime) { reused += 1; continue }
    try {
      const { counts, last, cwd, tasks } = await scanLogFile(file)
      cache[file] = { size: stamp.size, mtime: stamp.mtime, counts, last, cwd, tasks }
      scanned += 1
    } catch (e) {
      failed += 1
      // An unreadable log must not poison the next pass.
      delete cache[file]
      if (e && e.code === 'ZSTD_UNAVAILABLE') return { scanned, reused, failed, remaining: files.length - scanned, unsupported: true }
    }
  }
  return { scanned, reused, failed, remaining: pending.length, unsupported: false }
}

/** Sum the per-file cache into one row per skill. */
export function aggregateUsage(cache) {
  const out = Object.create(null)
  for (const entry of Object.values(cache || {})) {
    if (!entry || typeof entry !== 'object') continue
    const counts = entry.counts || {}
    const last = entry.last || {}
    for (const [name, n] of Object.entries(counts)) {
      if (typeof name !== 'string' || !name) continue
      const count = Number(n)
      if (!Number.isFinite(count) || count <= 0) continue
      const row = out[name] || { count: 0, lastUsedAt: 0 }
      row.count += Math.floor(count)
      const at = Number(last[name]) || 0
      if (at > row.lastUsedAt) row.lastUsedAt = at
      out[name] = row
    }
  }
  return out
}
