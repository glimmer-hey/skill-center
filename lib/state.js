/**
 * Plugin-owned state: category definitions, per-skill category assignment,
 * and the "known / newly seen" ledger used for the 新 badge.
 * Everything lives in <harness home>/skill-center/state.json.
 */

import fs from 'node:fs'
import path from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { cloneDefaultCategories, RETIRED_CATEGORY_MAP, sceneCategoryFor, classifyWithFallback, DEFAULT_CATEGORIES } from './categories.js'

export const STATE_VERSION = 4
export const NEW_TTL_MS = 10 * 60 * 1000

/**
 * Five tiers, ordered from most to least available to the model and the user.
 * The plugin owns this value; SKILL.md is never rewritten for it, so a shared
 * or read-only skill still gets a per-machine switch.
 */
export const TIERS = ['on', 'name-only', 'user-only', 'off']
export const DEFAULT_TIER = 'on'

export function isTier(value) {
  return TIERS.includes(value)
}

/** Effective tier for one skill. An unset skill is fully available. */
export function tierOf(state, name) {
  const stored = state?.tiers?.[name]
  return isTier(stored) ? stored : DEFAULT_TIER
}

/** Store a tier; the default is deleted rather than written, so state stays small. */
export function setTier(state, name, tier) {
  if (!isTier(tier)) return false
  if (!state.tiers || typeof state.tiers !== 'object') state.tiers = {}
  if (tier === DEFAULT_TIER) delete state.tiers[name]
  else state.tiers[name] = tier
  return true
}

/** Keep only well-formed entries; an unknown tier falls back to the default. */
function sanitizeTiers(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  for (const [name, tier] of Object.entries(raw)) {
    if (typeof name !== 'string' || name === '') continue
    if (!isTier(tier) || tier === DEFAULT_TIER) continue
    out[name] = tier
  }
  return out
}

/**
 * The invocation flags a tier asks the registry to advertise.
 * `name-only` keeps both switches on: it hides the description from the model,
 * which costs nothing until the body is actually loaded.
 */
/**
 * Scope has three modes, all expressed through one root list:
 * - `global`: visible everywhere, no restriction stored at all;
 * - `scoped`:  visible only under the listed roots (a whitelist);
 * - `except`:  visible everywhere except the listed roots (a blacklist).
 *
 * The blacklist exists because "hide this skill in that one project" is the
 * common case, and a whitelist can only express it by enumerating every other
 * workspace — which then goes stale the moment a new workspace appears.
 */
export const DEFAULT_SCOPE = 'global'
export const SCOPE_MODES = ['global', 'scoped', 'except']

export function isScopeMode(mode) {
  return SCOPE_MODES.includes(mode)
}

export function scopeOf(state, name) {
  const raw = state?.scopes?.[name]
  if (!raw || typeof raw !== 'object') return { mode: DEFAULT_SCOPE, roots: [] }
  const mode = raw.mode === 'scoped' || raw.mode === 'except' ? raw.mode : DEFAULT_SCOPE
  const roots = Array.isArray(raw.roots) ? raw.roots.filter((r) => typeof r === 'string' && r) : []
  // No roots means no restriction, whichever mode asked for it: a whitelist of
  // nothing hides everywhere and a blacklist of nothing hides nowhere, and
  // neither is worth a stored entry.
  if (mode !== DEFAULT_SCOPE && roots.length === 0) return { mode: DEFAULT_SCOPE, roots: [] }
  return { mode, roots }
}

export function setScope(state, name, { mode, roots } = {}) {
  if (typeof name !== 'string' || name === '') return false
  const nextMode = mode === 'scoped' || mode === 'except' ? mode : DEFAULT_SCOPE
  const nextRoots = Array.isArray(roots) ? [...new Set(roots.filter((r) => typeof r === 'string' && r))] : []
  if (!state.scopes || typeof state.scopes !== 'object') state.scopes = {}
  // No root list means global: store nothing rather than an empty restriction.
  if (nextMode === DEFAULT_SCOPE || nextRoots.length === 0) delete state.scopes[name]
  else state.scopes[name] = { mode: nextMode, roots: nextRoots }
  return true
}

/** True when a session started at `cwd` may see this skill. */
export function visibleAt(scope, cwd) {
  if (!scope || (scope.mode !== 'scoped' && scope.mode !== 'except')) return true
  // No working directory: do not hide a skill on a call that cannot be scoped.
  if (typeof cwd !== 'string' || cwd === '') return true
  const clean = cwd.replace(/[\\/]+$/, '')
  const hit = scope.roots.some((root) => {
    const r = String(root).replace(/[\\/]+$/, '')
    return clean === r || clean.startsWith(r + '/')
  })
  return scope.mode === 'scoped' ? hit : !hit
}

function sanitizeScopes(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  for (const [name, value] of Object.entries(raw)) {
    if (typeof name !== 'string' || name === '') continue
    if (!value || typeof value !== 'object') continue
    if (value.mode !== 'scoped' && value.mode !== 'except') continue
    const roots = Array.isArray(value.roots) ? value.roots.filter((r) => typeof r === 'string' && r) : []
    if (roots.length === 0) continue
    out[name] = { mode: value.mode, roots }
  }
  return out
}

/**
 * Invocation cache: one row per transcript file, keyed by path, holding the
 * skill loads found in it. Kept in state so a second scan only reads files whose
 * size or mtime changed; the totals are summed from here on every read.
 */
export function emptyUsageCache() {
  return { files: {}, scannedAt: 0 }
}

function sanitizeUsageCache(raw) {
  const out = emptyUsageCache()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  out.scannedAt = Number(raw.scannedAt) > 0 ? Number(raw.scannedAt) : 0
  const files = raw.files
  if (!files || typeof files !== 'object' || Array.isArray(files)) return out
  for (const [p, value] of Object.entries(files)) {
    if (typeof p !== 'string' || p === '' || !value || typeof value !== 'object') continue
    const counts = Object.create(null)
    for (const [name, n] of Object.entries(value.counts && typeof value.counts === 'object' ? value.counts : {})) {
      const count = Number(n)
      if (typeof name === 'string' && name !== '' && Number.isFinite(count) && count > 0) counts[name] = Math.floor(count)
    }
    const last = Object.create(null)
    for (const [name, t] of Object.entries(value.last && typeof value.last === 'object' ? value.last : {})) {
      const at = Number(t)
      if (typeof name === 'string' && name !== '' && Number.isFinite(at) && at > 0) last[name] = at
    }
    out.files[p] = { size: Number(value.size) || 0, mtime: Number(value.mtime) || 0, counts, last }
  }
  return out
}

/**
 * Make skills visible or hidden at exactly one workspace.
 *
 * The caller thinks in one question — "can this project see the skill?" — while
 * the stored model needs the mode that answers it with the least state. This
 * function does that translation, one skill at a time, and reports the names it
 * could not obey so the caller can explain why instead of silently doing
 * something else.
 */
export function applyScopeAt(state, names, root, visible) {
  const changed = []
  const skipped = []
  if (typeof root !== 'string' || root === '' || !Array.isArray(names)) return { changed, skipped }
  for (const name of names) {
    if (typeof name !== 'string' || name === '') continue
    const scope = scopeOf(state, name)
    const listed = scope.roots.includes(root)
    const shownHere = scope.mode === 'global'
      || (scope.mode === 'scoped' && listed)
      || (scope.mode === 'except' && !listed)
    if (visible === shownHere) continue
    if (visible) {
      // Grant: drop the exception, or extend the whitelist.
      if (scope.mode === 'except') setScope(state, name, { mode: 'except', roots: scope.roots.filter((r) => r !== root) })
      else setScope(state, name, { mode: 'scoped', roots: [...scope.roots, root] })
      changed.push(name)
      continue
    }
    if (scope.mode === 'scoped') {
      const rest = scope.roots.filter((r) => r !== root)
      // Its one and only workspace: hiding it here would leave it visible
      // nowhere, which this model deliberately cannot express. The tier switch
      // is the honest answer, so refuse instead of quietly widening the scope.
      if (rest.length === 0) { skipped.push({ name, reason: 'ONLY_ROOT' }); continue }
      setScope(state, name, { mode: 'scoped', roots: rest })
    } else {
      setScope(state, name, { mode: 'except', roots: [...scope.roots, root] })
    }
    changed.push(name)
  }
  return { changed, skipped }
}

export function flagsForTier(tier) {
  switch (tier) {
    case 'off': return { modelInvocable: false, userInvocable: false }
    case 'user-only': return { modelInvocable: false, userInvocable: true }
    default: return { modelInvocable: true, userInvocable: true }
  }
}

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
      tiers: {},
      scopes: {},
      usage: emptyUsageCache(),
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
      tiers: sanitizeTiers(raw.tiers),
      scopes: sanitizeScopes(raw.scopes),
      usage: sanitizeUsageCache(raw.usage),
      known: Array.isArray(raw.known) ? raw.known.filter((x) => typeof x === 'string') : [],
      newly: raw.newly && typeof raw.newly === 'object' ? raw.newly : {},
      bootstrapped: raw.bootstrapped === true,
    }
  }

  function migrateLegacy(raw) {
    const next = freshState()
    // The functional taxonomy is now fully automatic: the built-in 10 classes
    // are the only source of truth, and every assignment is recomputed. Manual
    // assignments and user-created categories are dropped (retired ids are
    // remapped once so nothing points at a class that no longer exists).
    next.categories = cloneDefaultCategories()
    next.assignments = {}
    for (const [name, a] of Object.entries(raw?.assignments && typeof raw.assignments === 'object' ? raw.assignments : {})) {
      if (a && a.mode === 'manual' && typeof a.categoryId === 'string') {
        const mapped = RETIRED_CATEGORY_MAP[a.categoryId]
        if (mapped) next.assignments[name] = { categoryId: mapped, mode: 'auto' }
      }
    }
    next.categories.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    next.known = Array.isArray(raw?.known) ? raw.known.filter((x) => typeof x === 'string') : []
    next.newly = raw?.newly && typeof raw.newly === 'object' ? raw.newly : {}
    next.tiers = sanitizeTiers(raw?.tiers)
    next.scopes = sanitizeScopes(raw?.scopes)
    next.usage = sanitizeUsageCache(raw?.usage)
    next.bootstrapped = raw?.bootstrapped === true
    return next
  }

  function load() {
    if (cache) return cache
    try {
      const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { cache = freshState(); return cache }
      // Migrate on version bump OR when the stored taxonomy no longer matches the
      // built-in one: replacing the class table must not depend on a version bump.
      const storedIds = (Array.isArray(parsed.categories) ? parsed.categories : []).map((c) => c && c.id).filter(Boolean).sort().join(',')
      const builtinIds = DEFAULT_CATEGORIES.map((c) => c.id).sort().join(',')
      if ((Number(parsed.version) || 0) < STATE_VERSION || storedIds !== builtinIds) {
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
// Fingerprint of the text that drives auto-classification: when a skill's
// description (or name) changes, the auto category is recomputed instead of
// keeping a stale assignment forever.
function classifyFingerprint(skill) {
  const parts = [skill?.name, skill?.description, skill?.whenToUse ?? skill?.when_to_use]
    .map((v) => String(v ?? ''))
  return createHash('sha1').update(parts.join('\u0000')).digest('hex').slice(0, 16)
}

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
    const fingerprint = classifyFingerprint(s)
    const exists = cur && state.categories.some((c) => c.id === cur.categoryId)
    const stale = cur && cur.mode === 'auto' && cur.fingerprint && cur.fingerprint !== fingerprint
    if (!exists || stale) {
      if (!state.assignments) state.assignments = {}
      // Match an existing class first; only a skill nothing fits creates one.
      const res = classifyWithFallback(s, state.categories)
      if (res.created && res.category && !state.categories.some((c) => c.id === res.category.id)) {
        state.categories.push(res.category)
        state.categories.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      }
      state.assignments[s.name] = { categoryId: res.categoryId, mode: 'auto', fingerprint }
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
    for (const name of Object.keys(state.tiers ?? {})) {
      if (!present.has(name)) { delete state.tiers[name]; changed = true }
    }
    // Scopes are deliberately NOT pruned here. A scoped skill is absent from a
    // snapshot taken for another working directory by design, so "not present"
    // does not mean "removed" — pruning it would silently reset every scope to
    // global on the next read.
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

export function setAssignment(state, name, categoryId, mode = 'manual', skill = null) {
  if (categoryId === null || categoryId === undefined) {
    delete state.assignments[name]
    return true
  }
  if (!state.categories.some((c) => c.id === categoryId)) return false
  const prev = state.assignments[name]
  state.assignments[name] = { categoryId, mode, fingerprint: skill ? classifyFingerprint(skill) : prev?.fingerprint }
  return true
}
