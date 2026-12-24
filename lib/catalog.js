/**
 * Map a ctx.skills.snapshot() SkillSummary to the fields the card shows.
 * The registry is the single source of truth: no filesystem rescan.
 */

import fs from 'node:fs'

import { readInvocationFlags } from './frontmatter.js'
import { NEW_TTL_MS, tierOf, flagsForTier, scopeOf } from './state.js'
import { switchSummary } from './categories.js'
import { PROVIDER_NAME } from './local-skills.js'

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

export function isWritable(skill, stat) {
  const source = String(skill?.source ?? '')
  if (source === 'bundled' || source === 'runtime') return false
  if (!skill?.path) return false
  if (stat !== undefined) return !!stat && stat.isFile() && /\.md$/i.test(String(skill.path))
  try {
    return fs.statSync(skill.path).isFile() && /\.md$/i.test(String(skill.path))
  } catch {
    return false
  }
}

export function toCard(skill, state, now = Date.now()) {
  // Read the flags from SKILL.md itself: the host registry can keep serving a
  // cached parse after a write, which made switches look stuck.
  let inv = skill.invocation ?? {}
  try {
    inv = readInvocationFlags(fs.readFileSync(String(skill.path ?? ''), 'utf8'))
  } catch {}
  // Skills this plugin serves itself follow the plugin-owned tier, so the
  // switch works on read-only and shared files and never rewrites SKILL.md.
  // Skills another provider serves (bundled, runtime, project roots) cannot be
  // overridden by us, so their real flags are reported as they are.
  const controlled = String(skill.provider ?? '') === PROVIDER_NAME
  const tier = controlled ? tierOf(state, skill.name) : null
  const scope = controlled ? scopeOf(state, skill.name) : null
  const flags = tier === null ? inv : flagsForTier(tier)
  const modelInvocable = flags.modelInvocable !== false
  const userInvocable = flags.userInvocable !== false
  const assignment = state.assignments?.[skill.name]
  const categoryId = assignment?.categoryId ?? 'other'
  const category = (state.categories ?? []).find((c) => c.id === categoryId)
  let description = String(skill.description ?? '')
  // `name-only` hides the description from the model, and the host forbids an
  // empty one, so the registry hands us the bare name instead. The card still
  // shows the real text, so read it back from the file — same for a skill whose
  // SKILL.md has no description at all.
  if (controlled && (description === '' || description === String(skill.name ?? ''))) {
    try {
      const text = fs.readFileSync(String(skill.path ?? ''), 'utf8')
      const m = /^description:\s*(.+)$/m.exec(text)
      if (m) description = m[1].trim().replace(/^["']|["']$/g, '')
    } catch {}
  }
  let mtimeMs = null
  let byteCount = null
  let stat = null
  try {
    stat = fs.statSync(skill.path)
    mtimeMs = stat.mtimeMs
    byteCount = stat.size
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
    tier,
    scope,
    invocationMode: invocationModeOf({ modelInvocable, userInvocable }),
    writable: isWritable(skill, stat),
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

/**
 * Rough token weight of a piece of text, using the same UTF-8-bytes-over-three
 * rule the cards use for body size. It is an estimate for comparing skills
 * against each other, not a measurement of a real tokenizer's output.
 */
export function estimateTokens(text) {
  const s = String(text ?? '')
  if (s === '') return 0
  return Math.max(1, Math.ceil(Buffer.byteLength(s, 'utf8') / 3))
}

export function summarizeCategories(state, cards) {
  return [...state.categories]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((c) => {
      const members = cards.filter((k) => k.categoryId === c.id)
      const { count, onCount, offCount, writableCount, mixed, state: key } = switchSummary(members)
      return {
        id: c.id, name: c.name, order: c.order ?? 0, hint: c.hint ?? '', keywords: c.keywords ?? [],
        count, onCount, offCount, writableCount, mixed, state: key,
      }
    })
}

export function buildCards(skills, state, now = Date.now()) {
  return skills.map((s) => toCard(s, state, now))
}
