/**
 * Proposing a scope layout from evidence the plugin already has.
 *
 * The rule set is deliberately small and every entry can be explained: a skill
 * is narrowed only when something observable says it belongs to particular
 * projects. "No evidence" is not evidence — such skills are left global and
 * reported as undecided instead of being hidden somewhere by accident.
 *
 * Signals, strongest first:
 * 1. `used`   — the skill's body was loaded by a session whose cwd sits under
 *               that project. This is what the transcripts already record.
 * 2. `own`    — the project ships its own copy of the skill, so the plugin's
 *               copy must not shadow it there.
 * 3. uncertain — nothing above matched; reported, never applied automatically.
 */

import { buildKeywordIdf, profileOf } from './project-profile.js'

const MODE_GLOBAL = 'global'
const MODE_SCOPED = 'scoped'
const MODE_EXCEPT = 'except'

/** Does `dir` sit in `root` (itself or below it)? Mirrors the provider's rule. */
function under(dir, root) {
  if (typeof dir !== 'string' || typeof root !== 'string' || !dir || !root) return false
  const d = dir.replace(/[\\/]+$/, '')
  const r = root.replace(/[\\/]+$/, '')
  return d === r || d.startsWith(r + '/')
}

/**
 * Which project each call came from.
 * Returns { [skill]: Set<root> } using the unit roots, so a call under a sub
 * directory is attributed to the project that contains it.
 */
/** A single call is not a pattern: below this, a skill is left alone. */
export const MIN_CALLS = 2

export function usageByProject(files, units) {
  const out = Object.create(null)
  const roots = (Array.isArray(units) ? units : [])
    .map((u) => (u && typeof u.root === 'string' ? u.root : ''))
    .filter(Boolean)
    // Longest first: a nested unit must win over its parent when both match.
    .sort((a, b) => b.length - a.length)
  for (const entry of Object.values(files || {})) {
    const cwd = entry && typeof entry.cwd === 'string' ? entry.cwd : ''
    if (!cwd) continue
    const owner = roots.find((r) => under(cwd, r))
    if (!owner) continue
    for (const [skill, count] of Object.entries((entry && entry.counts) || {})) {
      if (!(Number(count) > 0)) continue
      if (!out[skill]) out[skill] = new Set()
      out[skill].add(owner)
    }
  }
  return out
}

/**
 * Turn a per-unit visibility choice into the cheapest stored mode.
 * A skill visible in most places is better stored as "except these few"; one
 * visible in a few places is better stored as "only these".
 */
/**
 * How to express "visible here and not there" with the least state.
 *
 * `visibleRoots` empty means the user ticked nothing for this skill, i.e. it is
 * wanted nowhere. That is expressible — "hidden everywhere" is a blacklist of
 * every project — and it must NOT fall back to global: reading "nobody needs
 * this" as "everybody gets it" is the opposite of what was ticked, and it used
 * to hand a removed category back to every project on apply.
 */
export function encodeVisibility(visibleRoots, allRoots) {
  const all = [...new Set(allRoots.filter(Boolean))]
  if (all.length === 0) return { mode: MODE_GLOBAL, roots: [] }
  const visible = new Set(visibleRoots.filter((r) => all.includes(r)))
  if (visible.size === 0) return { mode: MODE_EXCEPT, roots: all }
  if (visible.size === all.length) return { mode: MODE_GLOBAL, roots: [] }
  const hidden = all.filter((r) => !visible.has(r))
  if (hidden.length <= visible.size) return { mode: MODE_EXCEPT, roots: hidden }
  return { mode: MODE_SCOPED, roots: all.filter((r) => visible.has(r)) }
}

/**
 * Build the proposal list.
 *
 * @param units   project units from `isolationUnits`
 * @param cards   skill cards from the snapshot (name, categoryName, description)
 * @param files   the per-transcript usage cache
 * @param ownSkills  { [root]: string[] } skills each project carries itself
 */
/**
 * A project claims the categories it is mainly about — its top two by evidence.
 *
 * Thresholds were tried first and rejected: with a coverage score the busiest
 * project swallowed every category, with a concentration score a 2000-character
 * project won on two sentences. "Top two by evidence, and only when there is
 * enough text to mean anything" needs no tuning and reads the same to a person.
 */
export const CLAIMED_CATEGORIES = 2
/**
 * Below this the task text is too thin to describe a way of working.
 * Measured corpus sizes on this machine: 2.1k / 2.3k / 3.0k / 6.4k / 6.6k /
 * 13.6k / 16.2k / 32.6k / 41.4k / 60k characters. At 3k a scratch folder with
 * three sessions claimed two categories and was handed 17 skills. 8k keeps the
 * five projects with real history and moves 48 of 73 skills; 6k lets two more
 * projects in and moves 57.
 */
export const MIN_CORPUS = 8000
/** Ceiling per project so one chatty project cannot dominate the weighting. */
const MAX_PROJECT_CHARS = 60000

/** Task text per project root, from every transcript recorded under it. */
export function projectCorpora(files, units) {
  const roots = (Array.isArray(units) ? units : [])
    .map((u) => (u && typeof u.root === 'string' ? u.root : ''))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
  const out = Object.create(null)
  for (const root of roots) out[root] = []
  for (const entry of Object.values(files || {})) {
    const cwd = entry && typeof entry.cwd === 'string' ? entry.cwd : ''
    const text = entry && typeof entry.tasks === 'string' ? entry.tasks : ''
    if (!cwd || !text) continue
    const owner = roots.find((r) => cwd === r || cwd.startsWith(r + '/'))
    if (!owner) continue
    out[owner].push(text)
  }
  const corpora = Object.create(null)
  for (const root of roots) corpora[root] = out[root].join(' ').slice(0, MAX_PROJECT_CHARS)
  return corpora
}

/** The text a skill is judged by: what it does and when it applies. */
function skillText(card) {
  return [card.name, card.description, card.whenToUse, card.categoryName].filter(Boolean).join(' ')
}

/**
 * Build the proposal list.
 *
 * @param units   project units from `isolationUnits`
 * @param cards   skill cards from the snapshot (name, description, whenToUse, categoryName, scope)
 * @param files   the per-transcript cache: counts, last, cwd, tasks
 * @param ownSkills  { [root]: string[] } skills each project carries itself
 */
export function suggestScopes({ units = [], cards = [], files = {}, ownSkills = {}, categories = [] } = {}) {
  const roots = units.map((u) => u && u.root).filter(Boolean)
  const isolatable = cards.filter((c) => c && c.scope !== null && c.scope !== undefined)
  const skippedUncontrolled = cards.length - isolatable.length

  const used = usageByProject(files, units)
  const corpora = projectCorpora(files, units)
  const usableCategories = categories.filter((c) => c && Array.isArray(c.keywords) && c.keywords.length > 0)
  const { idf } = buildKeywordIdf(roots.map((r) => corpora[r] || ''), usableCategories)

  // What each project claims, and what it looks like overall.
  const profiles = Object.create(null)
  const claims = Object.create(null)   // categoryId -> roots that claim it
  const skippedProjects = []
  for (const root of roots) {
    const text = corpora[root] || ''
    const rows = profileOf(text, usableCategories, { idf })
    profiles[root] = rows
    if (text.length < MIN_CORPUS) { skippedProjects.push(root); continue }
    // 按覆盖率排序：各分类的关键词数量从 11 到 63 不等，按累计证据量排会让
    // 关键词多的分类永远占优，覆盖率则在同一把尺子上比较。
    const byCoverage = [...rows].sort((a, b) => b.coverage - a.coverage)
    for (const row of byCoverage.slice(0, CLAIMED_CATEGORIES)) {
      if (!claims[row.categoryId]) claims[row.categoryId] = []
      claims[row.categoryId].push(root)
    }
  }

  const calls = Object.create(null)
  for (const entry of Object.values(files || {})) {
    for (const [skill, n] of Object.entries((entry && entry.counts) || {})) {
      const c = Number(n)
      if (Number.isFinite(c) && c > 0) calls[skill] = (calls[skill] || 0) + c
    }
  }

  const proposals = []
  const undecided = []

  for (const card of isolatable) {
    const name = card.name
    const categoryId = card.categoryId || ''
    const usedIn = [...(used[name] || [])].filter((r) => roots.includes(r))
    const ownedBy = roots.filter((r) => Array.isArray(ownSkills[r]) && ownSkills[r].includes(name))
    const claimedBy = (claims[categoryId] || []).filter((r) => !ownedBy.includes(r))

    const matched = claimedBy.map((root) => {
      const row = (profiles[root] || []).find((x) => x.categoryId === categoryId)
      return { root, score: row ? row.score : 0, hits: row ? row.hits.slice(0, 3) : [], category: row ? row.name : '' }
    })

    const visible = [...new Set([...usedIn, ...claimedBy])].filter((r) => !ownedBy.includes(r))

    if (visible.length === 0 && ownedBy.length === 0) {
      undecided.push({ name, reason: categoryId ? 'NO_EVIDENCE' : 'NO_CATEGORY', best: 0 })
      continue
    }
    const total = calls[name] || 0
    if (claimedBy.length === 0 && usedIn.length > 0 && ownedBy.length === 0 && total < MIN_CALLS) {
      undecided.push({ name, reason: 'TOO_FEW_CALLS', calls: total })
      continue
    }

    const next = encodeVisibility(visible, roots)
    const reasons = []
    if (claimedBy.length) reasons.push('PROJECT_CLAIMS_CATEGORY')
    if (usedIn.length) reasons.push('USED_IN')
    if (ownedBy.length) reasons.push('OWN_COPY')
    const top = matched[0]
    proposals.push({
      name,
      categoryId,
      mode: next.mode,
      roots: next.roots,
      reasons,
      usedIn,
      ownedBy,
      calls: total,
      detail: top && top.category
        ? '「' + top.category + '」被 ' + claimedBy.length + ' 个项目认领（' + top.hits.join('、') + '）'
        : (usedIn.length ? '在 ' + usedIn.length + ' 个项目里共调用 ' + total + ' 次' : '这些项目自带同名技能，插件版在这里隐藏'),
      matches: matched,
    })
  }

  proposals.sort((a, b) => a.name.localeCompare(b.name))
  undecided.sort((a, b) => a.name.localeCompare(b.name))
  return {
    units: roots.length,
    proposals,
    undecided,
    skippedUncontrolled,
    skippedProjects: skippedProjects.map((root) => ({
      root,
      name: (units.find((u) => u.root === root) || {}).name || '',
      chars: (corpora[root] || '').length,
    })),
    rule: { claimedCategories: CLAIMED_CATEGORIES, minCorpus: MIN_CORPUS },
    profiles: roots.map((root) => ({
      root,
      name: (units.find((u) => u.root === root) || {}).name || '',
      chars: (corpora[root] || '').length,
      claims: (claims && Object.keys(claims).length
        ? (profiles[root] || []).slice(0, CLAIMED_CATEGORIES).filter((row) => (claims[row.categoryId] || []).includes(root))
        : []),
      top: [...(profiles[root] || [])].sort((a, b) => b.coverage - a.coverage).slice(0, 4),
      // 全量分类覆盖率：页面要把每个项目 × 每个分类画成一格，只给前几名不够。
      // 没命中的分类不出现在这里，读的一方按 0 处理。
      rows: (profiles[root] || []).map((row) => ({
        categoryId: row.categoryId,
        coverage: Number(row.coverage.toFixed(3)),
        hits: row.hits,
      })),
    })),
    generatedAt: new Date().toISOString(),
  }
}

const MODES = new Set([MODE_GLOBAL, MODE_SCOPED, MODE_EXCEPT])

function sameRoots(a, b) {
  const x = [...new Set(a || [])].sort()
  const y = [...new Set(b || [])].sort()
  return x.length === y.length && x.every((v, i) => v === y[i])
}

/**
 * Turn the hand-checked table into one decision per skill.
 *
 * The table is `claims: {root: [categoryId]}`, exactly what the page shows as
 * checkboxes. A skill follows its own category — visible in the projects that
 * claim it, hidden elsewhere — unless the user pinned it by hand, in which case
 * the pin wins and the scan never touches it again. That split is the whole
 * point of the two layers: the table moves many skills at once, a pin moves one.
 *
 * Two answers are deliberately not errors: a category nobody claims leaves its
 * skills global (hiding them everywhere is not what "no project wants this" is
 * usually meant to say), and a project that ships its own copy never gets the
 * plugin copy, because that is a fact rather than a preference.
 */
export function decideScopes({ units = [], cards = [], claims = {}, overrides = {}, stored = {}, ownSkills = {} } = {}) {
  const roots = (Array.isArray(units) ? units : [])
    .map((u) => (u && typeof u.root === 'string' ? u.root : ''))
    .filter(Boolean)
  const claimList = (root) => (Array.isArray(claims?.[root]) ? claims[root].filter((c) => typeof c === 'string' && c) : [])
  const claimedBy = (categoryId, ownedBy) => roots.filter((r) => !ownedBy.includes(r) && claimList(r).includes(categoryId))

  const decisions = []
  const count = { manual: 0, matrix: 0, unclaimed: 0 }
  for (const card of Array.isArray(cards) ? cards : []) {
    if (!card || typeof card.name !== 'string' || card.name === '') continue
    // 由别的 provider 注册的技能没有 scope 字段，本插件改不动，也不该被算进改动数。
    if (card.scope === null || card.scope === undefined) continue
    const name = card.name
    const categoryId = card.categoryId || ''
    const ownedBy = roots.filter((r) => Array.isArray(ownSkills[r]) && ownSkills[r].includes(name))
    const manual = overrides ? overrides[name] : null
    let mode = MODE_GLOBAL
    let list = []
    let source = 'matrix'
    if (manual && MODES.has(manual.mode)) {
      mode = manual.mode
      list = (Array.isArray(manual.roots) ? manual.roots : []).filter((r) => roots.includes(r))
      // 手改成「一个都不勾」也要表达成隐藏全部，而不是放开全部。
      if (list.length === 0 && mode === MODE_SCOPED) mode = MODE_EXCEPT
      if (list.length === 0) list = [...roots]
      source = 'manual'
    } else {
      const visible = categoryId ? claimedBy(categoryId, ownedBy) : []
      // 没有项目认领这一类：用户的意思是「哪里都不要」，所以是黑名单全开。
      // 仍然标 unclaimed，让界面能说清「这 N 个是被取消的，不是没人管」。
      if (visible.length === 0) source = 'unclaimed'
      const next = encodeVisibility(visible, roots)
      mode = next.mode
      list = next.roots
    }
    const prev = stored[name] || { mode: MODE_GLOBAL, roots: [] }
    const changed = mode !== prev.mode || !sameRoots(list, prev.roots)
    count[source] = (count[source] || 0) + 1
    decisions.push({
      name,
      categoryId,
      categoryName: card.categoryName || '',
      mode,
      roots: list,
      source,
      ownedBy,
      changed,
      manual: source === 'manual',
    })
  }
  decisions.sort((a, b) => a.name.localeCompare(b.name))
  return {
    decisions,
    stats: {
      skills: decisions.length,
      changed: decisions.filter((d) => d.changed).length,
      manual: count.manual,
      matrix: count.matrix,
      unclaimed: count.unclaimed,
      limited: decisions.filter((d) => d.mode !== MODE_GLOBAL).length,
    },
  }
}
