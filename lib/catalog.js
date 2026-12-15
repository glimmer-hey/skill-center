/**
 * Map a ctx.skills.snapshot() SkillSummary to the fields the card shows.
 * The registry is the single source of truth: no filesystem rescan.
 */

import fs from 'node:fs'
import { NEW_TTL_MS } from './state.js'

export const NEW_WINDOW_MS = NEW_TTL_MS

export function invocationModeOf(flags) {
  const model = flags?.modelInvocable !== false
  const user = flags?.userInvocable !== false
  if (model && user) return 'both'
  if (model) return 'model-only'
  if (user) return 'user-only'
  return 'off'
}

export function sourceLabel(source) {
  const s = String(source ?? '')
  if (s === 'bundled') return '内置'
  if (s === 'runtime') return '运行时'
  if (s === 'custom') return '自定义'
  if (s === 'user-agents') return '用户 · .agents'
  if (s === 'project-agents') return '项目 · .agents'
  if (s.startsWith('user')) return '用户目录'
  if (s.startsWith('project')) return '项目目录'
  return s || '未知'
}

export function isWritable(skill) {
  const source = String(skill?.source ?? '')
  if (source === 'bundled' || source === 'runtime') return false
  if (!skill?.path) return false
  try {
    const st = fs.statSync(skill.path)
    return st.isFile() && /\.md$/i.test(String(skill.path))
  } catch {
    return false
  }
}

export function toCard(skill, state, now = Date.now()) {
  const inv = skill.invocation ?? {}
  const modelInvocable = inv.modelInvocable !== false
  const userInvocable = inv.userInvocable !== false
  const assignment = state.assignments?.[skill.name]
  const categoryId = assignment?.categoryId ?? 'other'
  const category = (state.categories ?? []).find((c) => c.id === categoryId)
  const description = String(skill.description ?? '')
  let mtimeMs = null
  let byteCount = null
  try {
    const st = fs.statSync(skill.path)
    mtimeMs = st.mtimeMs
    byteCount = st.size
  } catch {}
  const charCount = String(skill.name ?? '').length + description.length
  const at = state.newly?.[skill.name]
  return {
    name: String(skill.name ?? ''),
    description,
    whenToUse: String(skill.whenToUse ?? ''),
    source: String(skill.source ?? ''),
    sourceLabel: sourceLabel(skill.source),
    provider: String(skill.provider ?? ''),
    path: String(skill.path ?? ''),
    modelInvocable,
    userInvocable,
    invocationMode: invocationModeOf({ modelInvocable, userInvocable }),
    writable: isWritable(skill),
    categoryId,
    categoryName: category?.name ?? '',
    categoryHint: category?.hint ?? '',
    categoryMode: assignment?.mode ?? 'auto',
    charCount,
    byteCount,
    tokenEstimate: Math.max(1, Math.ceil((byteCount ?? charCount) / 3)),
    mtimeMs,
    isNew: typeof at === 'number' && now - at < NEW_WINDOW_MS,
  }
}

export function summarizeCategories(state, cards) {
  return [...state.categories]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((c) => {
      const members = cards.filter((k) => k.categoryId === c.id)
      const on = members.filter((k) => k.modelInvocable).length
      const off = members.length - on
      return {
        id: c.id,
        name: c.name,
        order: c.order ?? 0,
        hint: c.hint ?? '',
        keywords: c.keywords ?? [],
        count: members.length,
        onCount: on,
        offCount: off,
        mixed: on > 0 && off > 0,
      }
    })
}

export function buildCards(skills, state, now = Date.now()) {
  return skills.map((s) => toCard(s, state, now))
}
