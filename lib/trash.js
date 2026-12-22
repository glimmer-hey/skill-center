/**
 * Single-skill deletion goes to the system Trash — never an in-place rm.
 * Only entries directly inside the known local skill roots can be moved.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export class SkillTrashError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'SkillTrashError'
    this.code = code
  }
}

function safeRealpath(p) {
  try { return fs.realpathSync(p) } catch { return null }
}

function uniqueTrashName(dir, base) {
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').replace(/\..*/, '')
  let name = `${base}-${stamp}`
  let i = 1
  while (fs.existsSync(path.join(dir, name))) {
    i += 1
    name = `${base}-${stamp}-${i}`
  }
  return name
}

/**
 * Move one skill (its folder for SKILL.md, or a flat .md file) into the Trash.
 * `allowedRoots` are the only directories an entry may be moved out of.
 */
export function moveSkillToTrash(skill, { trashDir = path.join(os.homedir(), '.Trash'), allowedRoots = [] } = {}) {
  if (!skill || typeof skill.path !== 'string' || skill.path === '') {
    throw new SkillTrashError('NO_FILE', '这个技能没有本地文件，不能删除')
  }
  if (skill.source === 'bundled' || skill.source === 'runtime') {
    throw new SkillTrashError('READ_ONLY', '内置 / 运行时技能不能删除')
  }
  let lstat
  try { lstat = fs.lstatSync(skill.path) } catch { throw new SkillTrashError('NOT_FOUND', '技能文件已不存在') }
  if (!lstat.isFile() && !lstat.isDirectory()) throw new SkillTrashError('INVALID', '技能路径不是文件')

  const target = path.basename(skill.path).toLowerCase() === 'skill.md' ? path.dirname(skill.path) : skill.path
  if (!fs.existsSync(target)) throw new SkillTrashError('NOT_FOUND', '技能目录已不存在')

  const parentReal = safeRealpath(path.dirname(target))
  const roots = allowedRoots.filter((r) => typeof r === 'string' && r !== '').map(safeRealpath).filter(Boolean)
  if (!parentReal || !roots.some((r) => r === parentReal)) {
    throw new SkillTrashError('UNSAFE_ROOT', '该技能不在可管理的本地技能根目录中，拒绝删除')
  }

  try { fs.mkdirSync(trashDir, { recursive: true }) } catch (e) { throw new SkillTrashError('TRASH_UNAVAILABLE', '无法访问系统废纸篓：' + String(e?.message ?? e)) }
  const dest = path.join(trashDir, uniqueTrashName(trashDir, path.basename(target)))
  try {
    fs.renameSync(target, dest)
  } catch (e) {
    if (e && e.code === 'EXDEV') {
      try { fs.cpSync(target, dest, { recursive: true, verbatimSymlinks: true }) } catch (e2) { throw new SkillTrashError('MOVE_FAILED', '移入废纸篓失败：' + String(e2?.message ?? e2)) }
      try { fs.rmSync(target, { recursive: true, force: true }) } catch (e3) { throw new SkillTrashError('MOVE_FAILED', '已复制到废纸篓但清理原位置失败：' + String(e3?.message ?? e3)) }
    } else {
      throw new SkillTrashError('MOVE_FAILED', '移入废纸篓失败：' + String(e?.message ?? e))
    }
  }
  if (fs.existsSync(target)) throw new SkillTrashError('MOVE_FAILED', '原路径仍存在，请检查后再处理')
  return { ok: true, name: skill.name || path.basename(target), from: target, to: dest }
}

/* ------------------------------------------------------------------ *
 * Two-stage trash.
 * Deletions land in the plugin's own trash (reversible from the panel);
 * emptying it moves the entries into the system Trash — never rm.
 * ------------------------------------------------------------------ */

function stampName(base) {
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').replace(/\..*/, '')
  return `${base}-${stamp}`
}

function dirSize(dir) {
  let total = 0
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) total += dirSize(p)
      else if (e.isFile()) { try { total += fs.statSync(p).size } catch {} }
    }
  } catch {}
  return total
}

/** Move one skill into the plugin's own trash, recording where it came from. */
export function moveSkillToAppTrash(skill, { appTrashDir, allowedRoots = [], extra = null } = {}) {
  if (!skill || typeof skill.path !== 'string' || skill.path === '') {
    throw new SkillTrashError('NO_FILE', '这个技能没有本地文件，不能删除')
  }
  if (skill.source === 'bundled' || skill.source === 'runtime') {
    throw new SkillTrashError('READ_ONLY', '内置 / 运行时技能不能删除')
  }
  let lstat
  try { lstat = fs.lstatSync(skill.path) } catch { throw new SkillTrashError('NOT_FOUND', '技能文件已不存在') }
  if (!lstat.isFile() && !lstat.isDirectory()) throw new SkillTrashError('INVALID', '技能路径不是文件')

  const target = path.basename(skill.path).toLowerCase() === 'skill.md' ? path.dirname(skill.path) : skill.path
  if (!fs.existsSync(target)) throw new SkillTrashError('NOT_FOUND', '技能目录已不存在')

  const parentReal = safeRealpath(path.dirname(target))
  const roots = allowedRoots.filter((r) => typeof r === 'string' && r !== '').map(safeRealpath).filter(Boolean)
  if (!parentReal || !roots.some((r) => r === parentReal)) {
    throw new SkillTrashError('UNSAFE_ROOT', '该技能不在可管理的本地技能根目录中，拒绝删除')
  }

  try { fs.mkdirSync(appTrashDir, { recursive: true }) } catch (e) {
    throw new SkillTrashError('TRASH_UNAVAILABLE', '无法创建回收站目录：' + String(e?.message ?? e))
  }
  const entryName = uniqueTrashName(appTrashDir, stampName(path.basename(target)))
  const dest = path.join(appTrashDir, entryName)
  try {
    fs.renameSync(target, dest)
  } catch (e) {
    if (e && e.code === 'EXDEV') {
      try { fs.cpSync(target, dest, { recursive: true, verbatimSymlinks: true }) } catch (e2) {
        throw new SkillTrashError('MOVE_FAILED', '移入回收站失败：' + String(e2?.message ?? e2))
      }
      try { fs.rmSync(target, { recursive: true, force: true }) } catch (e3) {
        throw new SkillTrashError('MOVE_FAILED', '已复制到回收站但清理原位置失败：' + String(e3?.message ?? e3))
      }
    } else {
      throw new SkillTrashError('MOVE_FAILED', '移入回收站失败：' + String(e?.message ?? e))
    }
  }
  if (fs.existsSync(target)) throw new SkillTrashError('MOVE_FAILED', '原路径仍存在，请检查后再处理')

  const meta = {
    name: skill.name || path.basename(target),
    from: target,
    deletedAt: new Date().toISOString(),
    source: skill.source || '',
    sourceLabel: skill.sourceLabel || '',
  }
  if (extra && typeof extra === 'object') {
    // Keep the category assignment so a restore puts the skill back where it was.
    if (extra.categoryId) { meta.categoryId = String(extra.categoryId); meta.categoryMode = String(extra.categoryMode || 'manual') }
    // Keep the install origin too, so update/uninstall can still work after a restore.
    if (extra.install && typeof extra.install === 'object') meta.install = extra.install
  }
  try { fs.writeFileSync(path.join(dest, 'trash-meta.json'), JSON.stringify(meta, null, 2) + '\n') } catch {}
  return { ok: true, entry: entryName, name: meta.name, from: target, to: dest }
}

/** Read the plugin trash: newest first, with the recorded origin when present. */
export function listAppTrash(appTrashDir) {
  let names = []
  try { names = fs.readdirSync(appTrashDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) } catch { return [] }
  const items = names.map((entry) => {
    const dir = path.join(appTrashDir, entry)
    let meta = null
    try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'trash-meta.json'), 'utf8')) } catch {}
    let mtimeMs = 0
    try { mtimeMs = fs.statSync(dir).mtimeMs } catch {}
    return {
      entry,
      name: meta?.name || entry.replace(/-\d{8}T\d{6}.*$/, ''),
      from: meta?.from || '',
      sourceLabel: meta?.sourceLabel || '',
      categoryId: meta?.categoryId || null,
      deletedAt: meta?.deletedAt || (mtimeMs ? new Date(mtimeMs).toISOString() : ''),
      bytes: dirSize(dir),
    }
  })
  items.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)))
  return items
}

/** Move one trashed skill back to its recorded root (or the first usable root). */
export function restoreFromAppTrash(appTrashDir, entry, { allowedRoots = [] } = {}) {
  const safeEntry = String(entry || '')
  if (!safeEntry || safeEntry.includes('/') || safeEntry.includes('..')) {
    throw new SkillTrashError('INVALID', '回收站条目名不合法')
  }
  const dir = path.join(appTrashDir, safeEntry)
  if (!fs.existsSync(dir)) throw new SkillTrashError('NOT_FOUND', '回收站里没有这个条目')

  let meta = null
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'trash-meta.json'), 'utf8')) } catch {}
  const name = meta?.name || safeEntry.replace(/-\d{8}T\d{6}.*$/, '')
  if (!name) throw new SkillTrashError('INVALID', '无法判断该技能的名字')

  const roots = allowedRoots.filter((r) => typeof r === 'string' && r !== '').map(safeRealpath).filter(Boolean)
  const wantedParent = meta?.from ? safeRealpath(path.dirname(meta.from)) : null
  let root = null
  if (wantedParent) {
    // Refuse instead of silently relocating: the recorded origin is the only
    // path the user expects the skill to come back to.
    if (!roots.includes(wantedParent)) {
      throw new SkillTrashError('UNSAFE_ROOT', '原目录不在可管理的技能目录里（' + path.dirname(meta.from) + '），无法自动恢复')
    }
    root = path.dirname(meta.from)
  } else {
    root = roots[0] || null
  }
  if (!root) throw new SkillTrashError('UNSAFE_ROOT', '找不到可恢复的目标技能目录')

  const target = path.join(root, name)
  if (fs.existsSync(target)) throw new SkillTrashError('EXISTS', '同名技能已存在于 ' + target + '，请先改名或删除它')

  try {
    fs.renameSync(dir, target)
  } catch (e) {
    if (e && e.code === 'EXDEV') {
      try { fs.cpSync(dir, target, { recursive: true, verbatimSymlinks: true }) } catch (e2) {
        throw new SkillTrashError('RESTORE_FAILED', '恢复失败：' + String(e2?.message ?? e2))
      }
      try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}
    } else {
      throw new SkillTrashError('RESTORE_FAILED', '恢复失败：' + String(e?.message ?? e))
    }
  }
  try { fs.rmSync(path.join(target, 'trash-meta.json'), { force: true }) } catch {}
  return { ok: true, name, to: target, categoryId: meta?.categoryId || null, categoryMode: meta?.categoryMode || null, install: meta?.install || null }
}

/** Empty the plugin trash into the system Trash. Nothing is ever rm'd. */
export function emptyAppTrash(appTrashDir, { systemTrashDir = path.join(os.homedir(), '.Trash') } = {}) {
  const items = listAppTrash(appTrashDir)
  if (!items.length) return { ok: true, moved: [], failed: [] }
  try { fs.mkdirSync(systemTrashDir, { recursive: true }) } catch (e) {
    throw new SkillTrashError('TRASH_UNAVAILABLE', '无法访问系统废纸篓：' + String(e?.message ?? e))
  }
  const moved = []
  const failed = []
  for (const item of items) {
    const src = path.join(appTrashDir, item.entry)
    const dest = path.join(systemTrashDir, uniqueTrashName(systemTrashDir, item.entry))
    try {
      fs.renameSync(src, dest)
      moved.push({ name: item.name, to: dest })
    } catch (e) {
      try {
        fs.cpSync(src, dest, { recursive: true, verbatimSymlinks: true })
        fs.rmSync(src, { recursive: true, force: true })
        moved.push({ name: item.name, to: dest })
      } catch (e2) { failed.push({ name: item.name, error: String(e2?.message ?? e2) }) }
    }
  }
  return { ok: failed.length === 0, moved, failed }
}
