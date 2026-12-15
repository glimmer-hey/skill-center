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
