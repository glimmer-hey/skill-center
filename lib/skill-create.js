/**
 * Creating a local skill and installing one from a repository link.
 * Both write only inside the user skills root; nothing is ever removed.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'

import { mergeSkillFrontmatter } from './openpstack.js'

export const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export class SkillCreateError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'SkillCreateError'
    this.code = code
  }
}

function yamlQuote(text) {
  return JSON.stringify(String(text))
}

/** Build a SKILL.md body with the same frontmatter shape the panel already reads. */
export function buildSkillMarkdown({ name, description, whenToUse, body, modelInvocable = true, userInvocable = true }) {
  const lines = ['---', `name: ${name}`, `description: ${yamlQuote(description)}`]
  if (whenToUse) lines.push(`when_to_use: ${yamlQuote(whenToUse)}`)
  if (modelInvocable === false) lines.push('disable-model-invocation: true')
  if (userInvocable === false) lines.push('user-invocable: false')
  lines.push('---', '')
  const text = String(body || '').trim()
  lines.push(text || `# ${name}`, '')
  return lines.join('\n')
}

/** Create `<root>/<name>/SKILL.md`. Refuses to overwrite an existing skill. */
export function createLocalSkill(input, { userSkillsRoot } = {}) {
  const name = String(input?.name || '').trim()
  if (!SKILL_NAME_RE.test(name)) {
    throw new SkillCreateError('BAD_NAME', '技能名只能是小写字母、数字与连字符，例如 my-skill')
  }
  const description = String(input?.description || '').trim()
  if (!description) throw new SkillCreateError('NO_DESCRIPTION', '请填写功能简介，它会显示在抽屉的「功能速览」里')
  if (description.length > 300) throw new SkillCreateError('LONG_DESCRIPTION', '功能简介请控制在 300 字以内')

  if (!userSkillsRoot) throw new SkillCreateError('NO_ROOT', '用户技能目录不可用')
  const dir = path.join(userSkillsRoot, name)
  if (fs.existsSync(dir)) throw new SkillCreateError('EXISTS', '已经存在同名技能：' + name)

  const file = path.join(dir, 'SKILL.md')
  const markdown = buildSkillMarkdown({ ...input, name, description })
  try { fs.mkdirSync(dir, { recursive: true }) } catch (e) {
    throw new SkillCreateError('WRITE_FAILED', '创建技能目录失败：' + String(e?.message ?? e))
  }
  try { fs.writeFileSync(file, markdown, 'utf8') } catch (e) {
    throw new SkillCreateError('WRITE_FAILED', '写入 SKILL.md 失败：' + String(e?.message ?? e))
  }
  return { ok: true, name, path: file, dir }
}

function stamp() {
  return new Date().toISOString().replace(/[-:T]/g, '').replace(/\..*/, '')
}

/**
 * Replace a skill directory with a newer copy from upstream.
 * The existing SKILL.md keeps its local description and invocation flags;
 * the previous directory is moved into `backupDir` so the update is reversible.
 */
export function replaceSkillDirAtomic(srcDir, destDir, { backupDir = null } = {}) {
  if (!fs.existsSync(srcDir)) throw new SkillCreateError('NO_SOURCE', '上游副本里找不到这个技能')
  const tmp = destDir + '.new-' + process.pid + '-' + Date.now()
  copyDir(srcDir, tmp)
  const localSkill = path.join(destDir, 'SKILL.md')
  const nextSkill = path.join(tmp, 'SKILL.md')
  if (fs.existsSync(localSkill) && fs.existsSync(nextSkill)) {
    const merged = mergeSkillFrontmatter(fs.readFileSync(localSkill, 'utf8'), fs.readFileSync(nextSkill, 'utf8'))
    fs.writeFileSync(nextSkill, merged, 'utf8')
  }
  let backup = null
  if (fs.existsSync(destDir)) {
    const name = path.basename(destDir) + '-replaced-' + stamp()
    backup = backupDir ? path.join(backupDir, name) : destDir + '.old-' + stamp()
    try { fs.mkdirSync(path.dirname(backup), { recursive: true }) } catch {}
    fs.renameSync(destDir, backup)
  }
  try {
    fs.renameSync(tmp, destDir)
  } catch (e) {
    try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
    if (backup && !fs.existsSync(destDir)) { try { fs.renameSync(backup, destDir) } catch {} }
    throw new SkillCreateError('REPLACE_FAILED', '替换技能目录失败：' + String(e?.message ?? e))
  }
  return { ok: true, backup }
}

/** Update one already-installed skill from its repository link. */
export async function updateSkillFromRepo(input, { userSkillsRoot, backupDir = null } = {}) {
  const url = String(input?.url || '').trim()
  const name = String(input?.name || '').trim()
  if (!url) throw new SkillCreateError('NO_URL', '这个技能没有记录仓库地址')
  if (!SKILL_NAME_RE.test(name)) throw new SkillCreateError('BAD_NAME', '技能名不可用')
  const dest = path.join(userSkillsRoot, name)
  if (!fs.existsSync(dest)) throw new SkillCreateError('NOT_FOUND', '本机没有这个技能')

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-center-update-'))
  try {
    const repoDir = path.join(tmp, 'repo')
    await gitClone(url, repoDir)
    const found = discoverSkills(repoDir).find((s) => s.name === name)
    if (!found) throw new SkillCreateError('NOT_FOUND', '仓库里已经没有这个技能（可能被上游删除或改名）')
    return replaceSkillDirAtomic(found.dir, dest, { backupDir })
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
  }
}

function gitClone(url, dir, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    execFile('git', ['clone', '--depth', '1', '--quiet', url, dir], { timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new SkillCreateError('CLONE_FAILED', '拉取仓库失败：' + String((stderr || err.message || '').trim()).slice(0, 300)))
      else resolve({ stdout, stderr })
    })
  })
}

function dirBytes(dir) {
  let total = 0
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) total += dirBytes(p)
      else if (e.isFile()) { try { total += fs.statSync(p).size } catch {} }
    }
  } catch {}
  return total
}

function readDescription(file) {
  try {
    const text = fs.readFileSync(file, 'utf8')
    const m = /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)/.exec(text)
    if (!m) return ''
    const d = /^\s*description\s*:\s*(.+)$/m.exec(m[1])
    if (!d) return ''
    return d[1].trim().replace(/^["']|["']$/g, '').slice(0, 200)
  } catch { return '' }
}

/** Find skill folders inside a cloned repo: the root itself, then up to two levels down. */
export function discoverSkills(rootDir) {
  const found = []
  const seen = new Set()
  const SKIP = new Set(['.git', 'node_modules', '.github'])
  const push = (dir) => {
    if (seen.has(dir)) return
    seen.add(dir)
    const file = path.join(dir, 'SKILL.md')
    if (fs.existsSync(file)) {
      found.push({ dir, name: path.basename(dir), description: readDescription(file) })
    }
  }
  const walk = (dir, depth) => {
    if (depth > 2) return
    push(dir)
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !SKIP.has(e.name)) } catch { return }
    for (const e of entries) walk(path.join(dir, e.name), depth + 1)
  }
  walk(rootDir, 0)
  return found
}

function copyDir(src, dest) {
  fs.cpSync(src, dest, { recursive: true, verbatimSymlinks: true })
}

/**
 * Clone a repository link and install every skill it holds into the user skills root.
 * Existing skills are skipped, never overwritten.
 */
export async function installSkillFromRepo(input, { userSkillsRoot, tmpRoot = os.tmpdir() } = {}) {
  const url = String(input?.url || '').trim()
  if (!url) throw new SkillCreateError('NO_URL', '请填写仓库地址')
  let parsed
  try { parsed = new URL(url) } catch { throw new SkillCreateError('BAD_URL', '仓库地址格式不正确') }
  if (parsed.protocol !== 'https:') throw new SkillCreateError('BAD_URL', '只支持 https 仓库地址')
  if (!userSkillsRoot) throw new SkillCreateError('NO_ROOT', '用户技能目录不可用')

  const tmp = fs.mkdtempSync(path.join(tmpRoot, 'skill-center-install-'))
  const repoDir = path.join(tmp, 'repo')
  try {
    await gitClone(url, repoDir)
    const skills = discoverSkills(repoDir)
    if (!skills.length) throw new SkillCreateError('NO_SKILL', '这个仓库里没有找到 SKILL.md')

    const installed = []
    const skipped = []
    for (const s of skills) {
      const name = s.name
      if (!SKILL_NAME_RE.test(name)) { skipped.push({ name, reason: '目录名不是合法的技能名' }); continue }
      const dest = path.join(userSkillsRoot, name)
      if (fs.existsSync(dest)) { skipped.push({ name, reason: '已存在同名技能' }); continue }
      try {
        copyDir(s.dir, dest)
        installed.push({ name, description: s.description })
      } catch (e) { skipped.push({ name, reason: String(e?.message ?? e) }) }
    }
    if (!installed.length && !skipped.length) throw new SkillCreateError('INSTALL_FAILED', '没有可安装的技能')
    return { ok: installed.length > 0, installed, skipped, source: url, repoBytes: dirBytes(repoDir) }
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
  }
}

/**
 * Move one skill directory into the plugin-owned root.
 *
 * A skill stays isolatable only while it lives under a root this plugin owns: a
 * copy inside a directory the host's own scanner reads is served from a nearer
 * registry layer, where no flag of ours reaches. Nothing is deleted — the entry
 * is renamed into the target root, and an existing target is never overwritten.
 */
export function adoptSkillDir({ name, dir, targetRoot } = {}) {
  const clean = String(name || '')
  if (!SKILL_NAME_RE.test(clean)) throw new SkillCreateError('BAD_NAME', '技能名不合法：' + clean)
  if (!targetRoot) throw new SkillCreateError('NO_ROOT', '目标目录不可用')
  const from = path.resolve(String(dir || ''))
  const dest = path.join(targetRoot, clean)
  if (from === dest) return { moved: false, path: dest }
  let stat
  try { stat = fs.statSync(from) } catch { throw new SkillCreateError('NOT_FOUND', '原位置已经找不到：' + from) }
  if (!stat.isDirectory()) throw new SkillCreateError('NOT_DIR', '只收归目录形式的技能：' + from)
  if (!fs.existsSync(path.join(from, 'SKILL.md'))) throw new SkillCreateError('NO_SKILL_MD', '目录里没有 SKILL.md：' + from)
  if (fs.existsSync(dest)) throw new SkillCreateError('EXISTS', '自有目录里已经有同名技能：' + clean)
  try { fs.mkdirSync(targetRoot, { recursive: true }) } catch {}
  try {
    fs.renameSync(from, dest)
  } catch (e) {
    throw new SkillCreateError('MOVE_FAILED', '移动失败（可能跨磁盘）：' + String(e?.message ?? e))
  }
  return { moved: true, path: dest }
}
