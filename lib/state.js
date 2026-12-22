/**
 * Plugin-owned state: category definitions, per-skill category assignment,
 * and the "known / newly seen" ledger used for the 新 badge.
 * Everything lives in <harness home>/skill-center/state.json.
 */

import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { cloneDefaultCategories, LEGACY_CATEGORY_IDS, LEGACY_V3_CATEGORY_IDS, PROTECTED_CATEGORY_IDS, sceneCategoryFor } from './categories.js'

export const STATE_VERSION = 4
export const NEW_TTL_MS = 10 * 60 * 1000

export function createStateStore(dataDir) {
  const stateFile = path.join(dataDir, 'state.json')
  let cache = null

  function freshState() {
    return {
      version: STATE_VERSION,
      categories: cloneDefaultCategories(),
      assignments: {},
      known: [],
      newly: {},
      installs: {},
      bootstrapped: false,
    }
  }

  function normalize(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return freshState()
    const base = freshState()
    const categories = Array.isArray(raw.categories) && raw.categories.length > 0 ? raw.categories : base.categories
    return {
      version: STATE_VERSION,
      categories: categories
        .filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string')
        .map((c) => ({ ...c, keywords: Array.isArray(c.keywords) ? c.keywords.map(String) : [] })),
      assignments: raw.assignments && typeof raw.assignments === 'object' ? raw.assignments : {},
      installs: raw.installs && typeof raw.installs === 'object' && !Array.isArray(raw.installs) ? raw.installs : {},
      known: Array.isArray(raw.known) ? raw.known.filter((x) => typeof x === 'string') : [],
      newly: raw.newly && typeof raw.newly === 'object' ? raw.newly : {},
      bootstrapped: raw.bootstrapped === true,
    }
  }

  function validCategories(list) {
    return (Array.isArray(list) ? list : [])
      .filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string')
      .map((c) => ({ ...c, keywords: Array.isArray(c.keywords) ? c.keywords.map(String) : [] }))
  }

  function migrateLegacy(raw) {
    const next = freshState()
    // v1/v2/v3 -> v4: source categories became a computed two-level index and
    // the editable functional taxonomy was expanded. Keep user-created custom
    // categories and manual assignments to any valid new/custom category;
    // recompute all automatic assignments from the new taxonomy.
    const legacyBuiltin = new Set([...LEGACY_CATEGORY_IDS, ...LEGACY_V3_CATEGORY_IDS])
    const keptCustom = validCategories(raw?.categories)
      .filter((c) => !legacyBuiltin.has(c.id) && !next.categories.some((x) => x.id === c.id))
    next.categories = [...next.categories, ...keptCustom]
    const validIds = new Set(next.categories.map((c) => c.id))
    next.assignments = {}
    for (const [name, a] of Object.entries(raw?.assignments && typeof raw.assignments === 'object' ? raw.assignments : {})) {
      if (a && a.mode === 'manual' && typeof a.categoryId === 'string' && validIds.has(a.categoryId)) {
        next.assignments[name] = { categoryId: a.categoryId, mode: 'manual' }
      }
    }
    next.categories.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    next.known = Array.isArray(raw?.known) ? raw.known.filter((x) => typeof x === 'string') : []
    next.newly = raw?.newly && typeof raw.newly === 'object' ? raw.newly : {}
    next.bootstrapped = raw?.bootstrapped === true
    return next
  }

  function load() {
    if (cache) return cache
    try {
      const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { cache = freshState(); return cache }
      if ((Number(parsed.version) || 0) < STATE_VERSION) {
        const next = migrateLegacy(parsed)
        save(next)
        return next
      }
      cache = normalize(parsed)
    } catch {
      cache = freshState()
    }
    return cache
  }

  function save(state) {
    fs.mkdirSync(dataDir, { recursive: true })
    const tmp = stateFile + '.tmp-' + randomUUID()
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
    fs.renameSync(tmp, stateFile)
    cache = state
  }

  return { dataDir, stateFile, load, save, freshState }
}

/**
 * Reconcile the state with the current snapshot's skill list.
 * First call establishes the baseline without marking everyone "new".
 * Returns true when state changed (caller should save).
 */
export function reconcileSkills(state, skills, now = Date.now(), complete = false, overrides = null) {
  let changed = false
  const names = skills.map((s) => String(s.name))
  const present = new Set(names)

  if (!state.bootstrapped) {
    state.known = Array.from(new Set(names))
    state.newly = {}
    state.bootstrapped = true
    changed = true
  } else {
    const known = new Set(state.known ?? [])
    for (const n of names) {
      if (!known.has(n)) {
        known.add(n)
        state.newly[n] = now
        changed = true
      }
    }
    state.known = Array.from(known)
  }

  for (const s of skills) {
    const cur = state.assignments?.[s.name]
    const overrideId = overrides && typeof overrides === 'object' && typeof overrides[s.name] === 'string'
      ? overrides[s.name]
      : null
    if (overrideId && state.categories.some((c) => c.id === overrideId) && (!cur || cur.mode !== 'manual')) {
      if (!cur || cur.categoryId !== overrideId || cur.mode !== 'auto') {
        if (!state.assignments) state.assignments = {}
        state.assignments[s.name] = { categoryId: overrideId, mode: 'auto' }
        changed = true
      }
      continue
    }
    const exists = cur && state.categories.some((c) => c.id === cur.categoryId)
    if (!exists) {
      if (!state.assignments) state.assignments = {}
      state.assignments[s.name] = { categoryId: sceneCategoryFor(s, state.categories), mode: 'auto' }
      changed = true
    }
  }

  const now2 = now
  for (const [name, at] of Object.entries(state.newly ?? {})) {
    if (typeof at !== 'number' || now2 - at > NEW_TTL_MS) {
      delete state.newly[name]
      changed = true
    }
  }
  // Only a complete snapshot may prune removed skills. A partial discovery
  // attempt must not wipe category assignments or known entries.
  if (complete) {
    for (const name of Object.keys(state.assignments ?? {})) {
      if (!present.has(name)) { delete state.assignments[name]; changed = true }
    }
    for (const name of Object.keys(state.newly ?? {})) {
      if (!present.has(name)) { delete state.newly[name]; changed = true }
    }
    if (Array.isArray(state.known)) {
      const kept = state.known.filter((n) => present.has(n))
      if (kept.length !== state.known.length) { state.known = kept; changed = true }
    }
  }
  return changed
}

export function isNewSkill(state, name, now = Date.now()) {
  const at = state.newly?.[name]
  return typeof at === 'number' && now - at < NEW_TTL_MS
}

export function setAssignment(state, name, categoryId, mode = 'manual') {
  if (categoryId === null || categoryId === undefined) {
    delete state.assignments[name]
    return true
  }
  if (!state.categories.some((c) => c.id === categoryId)) return false
  state.assignments[name] = { categoryId, mode }
  return true
}

export function addCategory(state, name, keywords = []) {
  const clean = String(name ?? '').trim().slice(0, 30)
  if (!clean) return null
  if (state.categories.some((c) => c.name === clean)) return null
  const id = 'cat-' + randomUUID().slice(0, 8)
  const maxOrder = Math.max(0, ...state.categories.map((c) => Number(c.order) || 0))
  const cat = { id, name: clean, order: maxOrder + 10, keywords: Array.isArray(keywords) ? keywords.map(String) : [] }
  state.categories.push(cat)
  return cat
}

export function renameCategory(state, id, name) {
  const c = state.categories.find((x) => x.id === id)
  const clean = String(name ?? '').trim().slice(0, 30)
  if (!c || !clean) return false
  c.name = clean
  return true
}

export function setCategoryKeywords(state, id, keywords) {
  const c = state.categories.find((x) => x.id === id)
  if (!c) return false
  c.keywords = Array.isArray(keywords) ? keywords.map(String) : []
  return true
}

export function deleteCategory(state, id) {
  if (PROTECTED_CATEGORY_IDS.includes(id)) return false
  const i = state.categories.findIndex((c) => c.id === id)
  if (i < 0) return false
  state.categories.splice(i, 1)
  for (const [name, a] of Object.entries(state.assignments ?? {})) {
    if (a?.categoryId === id) state.assignments[name] = { categoryId: 'other', mode: 'auto' }
  }
  return true
}

export function reorderCategories(state, ids) {
  if (!Array.isArray(ids)) return false
  const set = new Set(ids)
  if (set.size !== ids.length) return false
  if (!ids.every((id) => state.categories.some((c) => c.id === id))) return false
  ids.forEach((id, i) => {
    const c = state.categories.find((x) => x.id === id)
    c.order = (i + 1) * 10
  })
  return true
}
