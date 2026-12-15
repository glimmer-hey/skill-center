/**
 * SKILL.md invocation-flag patching.
 *
 * The harness filesystem skill provider derives invocation policy from the
 * SKILL.md frontmatter: `disable-model-invocation: true` turns model calling
 * off, `user-invocable: false` turns user calling off. Omitted means true.
 * We only touch those two top-level keys and keep every other byte intact.
 */

import { readFile, writeFile, rename, stat, realpath, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

const FM_RE = /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)(?=\r?\n|$)/

export class InvocationError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'InvocationError'
    this.code = code
  }
}

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

function keyLineRe(key) {
  return new RegExp('^\\s*' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:')
}

/**
 * Return patched text, or null when the file has no frontmatter block.
 * patch: { modelInvocable?: boolean, userInvocable?: boolean }
 */
export function patchInvocation(text, patch) {
  const bom = text.charCodeAt(0) === 0xfeff ? text[0] : ''
  const body = stripBom(text)
  const m = FM_RE.exec(body)
  if (!m) return null
  const eol = body.includes('\r\n') ? '\r\n' : '\n'
  let lines = m[1].split(/\r?\n/)

  const removeKey = (key) => {
    const re = keyLineRe(key)
    lines = lines.filter((line) => !re.test(line))
  }

  if (Object.prototype.hasOwnProperty.call(patch, 'modelInvocable')) {
    removeKey('disable-model-invocation')
    if (patch.modelInvocable === false) lines.push('disable-model-invocation: true')
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'userInvocable')) {
    removeKey('user-invocable')
    if (patch.userInvocable === false) lines.push('user-invocable: false')
  }

  const start = m.index + m[0].indexOf(m[1])
  const prefix = body.slice(0, start)
  const suffix = body.slice(start + m[1].length)
  return bom + prefix + lines.join(eol) + suffix
}

/**
 * Atomically write one invocation flag back to the skill's own SKILL.md.
 * Throws InvocationError with a user-readable code; never leaves a temp file.
 */
export async function writeInvocationFile(filePath, field, value) {
  if (field !== 'model' && field !== 'user') {
    throw new InvocationError('INVALID', 'field 必须是 model 或 user')
  }
  if (typeof value !== 'boolean') throw new InvocationError('INVALID', 'value 必须是布尔值')
  let before
  try {
    before = await stat(filePath)
  } catch {
    throw new InvocationError('NOT_FOUND', '找不到该技能的 SKILL.md')
  }
  if (!before.isFile()) throw new InvocationError('INVALID', '技能路径不是文件')

  let actual
  try {
    actual = await realpath(filePath)
  } catch {
    throw new InvocationError('NOT_FOUND', '无法解析技能文件路径')
  }

  let raw
  try {
    raw = await readFile(actual, 'utf8')
  } catch {
    throw new InvocationError('NOT_FOUND', '无法读取该技能的 SKILL.md')
  }

  let patched
  try {
    patched = field === 'model'
      ? patchInvocation(raw, { modelInvocable: value })
      : patchInvocation(raw, { userInvocable: value })
  } catch {
    throw new InvocationError('INVALID', 'SKILL.md frontmatter 解析失败')
  }
  if (patched === null) throw new InvocationError('INVALID', '该 SKILL.md 没有 frontmatter，不能改写调用开关')
  if (patched === raw) return { changed: false }

  const tmp = actual + '.tmp-' + randomUUID()
  try {
    await writeFile(tmp, patched, { encoding: 'utf8', mode: before.mode & 0o777 })
    await rename(tmp, actual)
  } catch (error) {
    try { await unlink(tmp) } catch {}
    throw new InvocationError('WRITE_FAILED', '写入 SKILL.md 失败：' + (error?.message ?? String(error)))
  }
  return { changed: true }
}

/** Read current policy flags from text (used by tests; the live list comes from ctx.skills). */
export function readInvocationFlags(text) {
  const m = FM_RE.exec(stripBom(text))
  const block = m ? m[1] : ''
  const get = (key) => {
    const line = block.split(/\r?\n/).find((l) => keyLineRe(key).test(l))
    if (!line) return undefined
    const v = line.slice(line.indexOf(':') + 1).trim().toLowerCase()
    return v === 'true' || v === '1' || v === 'yes'
  }
  const dmi = get('disable-model-invocation')
  const ui = get('user-invocable')
  return { modelInvocable: dmi !== true, userInvocable: ui !== false }
}

export function hasFrontmatter(text) {
  return FM_RE.test(stripBom(text))
}
