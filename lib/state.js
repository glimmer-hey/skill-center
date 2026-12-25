/**
 * Plugin-owned state: category definitions, per-skill category assignment,
 * and the "known / newly seen" ledger used for the 新 badge.
 * Everything lives in <harness home>/skill-center/state.json.
 */

import fs from 'node:fs'
import path from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { cloneDefaultCategories, RETIRED_CATEGORY_MAP, sceneCategoryFor, classifyWithFallback, DEFAULT_CATEGORIES, CLASSIFY_VERSION } from './categories.js'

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

/**
 * Was this entry made by hand rather than derived? The project-by-category scan
 * skips these, so a deliberate single-skill choice survives every rescan.
 * Kept out of `scopeOf` because every provider filter calls that one and none of
 * them care.
 */
export function scopeIsManual(state, name) {
  const raw = state?.scopes?.[name]
  return !!(raw && typeof raw === 'object' && raw.manual === true)
}

/**
 * Store one skill's visibility. Leaving `manual` undefined keeps whatever the
 * entry already said, so a caller that only knows the roots cannot silently turn
 * a suggestion into a hand-made override — only an explicit flag can.
 */
export function setScope(state, name, { mode, roots, manual } = {}) {
  if (typeof name !== 'string' || name === '') return false
  const nextMode = mode === 'scoped' || mode === 'except' ? mode : DEFAULT_SCOPE
  const nextRoots = Array.isArray(roots) ? [...new Set(roots.filter((r) => typeof r === 'string' && r))] : []
  if (!state.scopes || typeof state.scopes !== 'object') state.scopes = {}
  const wasManual = state.scopes[name] && state.scopes[name].manual === true
  const nextManual = manual === undefined ? wasManual : manual === true
  // No root list means global: store nothing rather than an empty restriction.
  if (nextMode === DEFAULT_SCOPE || nextRoots.length === 0) delete state.scopes[name]
  else state.scopes[name] = nextManual ? { mode: nextMode, roots: nextRoots, manual: true } : { mode: nextMode, roots: nextRoots }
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

/**
 * Whether a scope has to keep this skill out of a session started at `cwd`.
 *
 * Not listing the skill is not enough to hide it. The host's own scanner reads
 * the user skill directories with no concept of a scope, so the same name stays
 * reachable through that provider; duplicate names are resolved by rank, and an
 * entry nobody lists cannot shadow the copy the host still serves. The way to
 * hide a skill is therefore to keep serving it with its invocation switched off,
 * which is what `list()` does. This predicate is shared with the management page
 * so both sides mean the same thing by "hidden".
 *
 * A caller outside every tracked workspace is not a workspace session — the
 * management page and host contexts land there — so nothing is hidden there.
 */
export function scopeHidesAt(scope, cwd, workspaceRoots) {
  if (typeof cwd !== 'string' || cwd === '') return false
  if (!scope || (scope.mode !== 'scoped' && scope.mode !== 'except')) return false
  if (visibleAt(scope, cwd)) return false
  const roots = Array.isArray(workspaceRoots) ? workspaceRoots : []
  if (roots.length === 0) return false
  const clean = cwd.replace(/[\\/]+$/, '')
  return roots.some((root) => {
    if (typeof root !== 'string' || root === '') return false
    const r = root.replace(/[\\/]+$/, '')
    return clean === r || clean.startsWith(r + '/')
  })
}

/** `scopeHidesAt` for one skill of a state object. */
export function hiddenAt(state, name, cwd, workspaceRoots) {
  return scopeHidesAt(scopeOf(state, name), cwd, workspaceRoots)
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
    out[name] = value.manual === true ? { mode: value.mode, roots, manual: true } : { mode: value.mode, roots }
  }
  return out
}

/**
 * Invocation cache: one row per transcript file, keyed by path, holding the
 * skill loads found in it. Kept in state so a second scan only reads files whose
 * size or mtime changed; the totals are summed from here on every read.
 */
/** Previous scope table, kept only while it is still useful to roll back. */
function sanitizeScopeHistory(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.scopes)) return null
  const scopes = []
  for (const entry of raw.scopes) {
    if (!entry || typeof entry.name !== 'string' || entry.name === '') continue
    if (entry.mode !== 'scoped' && entry.mode !== 'except') continue
    const roots = Array.isArray(entry.roots) ? entry.roots.filter((r) => typeof r === 'string' && r) : []
    if (roots.length === 0) continue
    scopes.push({ name: entry.name, mode: entry.mode, roots, manual: entry.manual === true })
  }
  return { at: Number(raw.at) > 0 ? Number(raw.at) : 0, scopes }
}

/**
 * The isolation page's unsaved work: which category each project is ticked for,
 * plus the skills pinned by hand. Kept apart from `scopes` on purpose — a draft
 * is an intention, not a decision, so nothing here may affect visibility. It
 * exists only so a page reload does not throw away what the user just judged.
 */
function sanitizeDraft(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const claims = {}
  for (const [root, list] of Object.entries(raw.claims && typeof raw.claims === 'object' ? raw.claims : {})) {
    if (typeof root !== 'string' || !root.startsWith('/')) continue
    claims[root] = Array.isArray(list) ? list.filter((c) => typeof c === 'string' && c) : []
  }
  const pins = {}
  for (const [name, value] of Object.entries(raw.pins && typeof raw.pins === 'object' ? raw.pins : {})) {
    if (typeof name !== 'string' || name === '' || !value || typeof value !== 'object') continue
    const mode = value.mode === 'scoped' || value.mode === 'except' || value.mode === 'global' ? value.mode : 'global'
    const roots = Array.isArray(value.roots) ? value.roots.filter((r) => typeof r === 'string' && r) : []
    pins[name] = { mode, roots }
  }
  const touched = Array.isArray(raw.touched) ? raw.touched.filter((r) => typeof r === 'string' && r) : []
  if (Object.keys(claims).length === 0 && Object.keys(pins).length === 0) return null
  return { claims, pins, touched, at: Number(raw.at) > 0 ? Number(raw.at) : 0 }
}

/**
 * The project list: an absolute path prefix per row.
 *
 * This is the authoritative grouping for isolation. It exists so the plugin no
 * longer has to infer project boundaries from `.git` every time — a directory
 * never needs a repository just to be its own project — and so a machine with
 * two repositories inside one folder can still tell them apart.
 */
function sanitizeProjects(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  for (const [dir, value] of Object.entries(raw)) {
    if (typeof dir !== 'string' || dir === '' || !dir.startsWith('/')) continue
    const at = Number(value && value.at)
    const name = value && typeof value.name === 'string' ? value.name.trim().slice(0, 60) : ''
    out[dir] = name
      ? { name, at: Number.isFinite(at) && at > 0 ? at : 0 }
      : { at: Number.isFinite(at) && at > 0 ? at : 0 }
  }
  return out
}

/**
 * Bumped whenever the per-file record gains a field the suggester needs.
 * An older cache is dropped wholesale instead of being patched: a half-filled
 * record would silently attribute calls to no project at all.
 */
export const USAGE_CACHE_VERSION = 3

export function emptyUsageCache() {
  return { files: {}, scannedAt: 0, v: USAGE_CACHE_VERSION }
}

function sanitizeUsageCache(raw) {
  const out = emptyUsageCache()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  out.scannedAt = Number(raw.scannedAt) > 0 ? Number(raw.scannedAt) : 0
  const v = Number(raw.v)
  out.v = Number.isFinite(v) && v > 0 ? v : 1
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
    out.files[p] = {
      size: Number(value.size) || 0,
      mtime: Number(value.mtime) || 0,
      counts,
      last,
      // Which directory the session ran in; needed to attribute a call to a project.
      cwd: typeof value.cwd === 'string' ? value.cwd : '',
      // Cleaned task text: what this project's sessions were actually about.
      tasks: typeof value.tasks === 'string' ? value.tasks.slice(0, 4000) : '',
    }
  }
  return out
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
      // Snapshot of the scope table taken right before a bulk apply, so one
      // button can undo a configuration pass.
      scopeHistory: null,
      // 项目清单：路径前缀 → { name }。这是隔离分组的正本；没有它才回落到
      // 自动识别（`.git`）当一次性初稿，用户一旦改过就以清单为准。
      projects: {},
      // 配置隔离页的草稿：勾了但还没点「确定应用」的状态。存盘只为「刷新后
      // 别把用户的判断弄丢」，它从不参与可见性判断，清空等于没有草稿。
      isolationDraft: null,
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
      // 分类体系变动时，旧 id 就地迁到新归属：这里不改会让技能一直挂在
      // 已经不存在的分类上（例如并类后的 files-automation）。
      assignments: Object.fromEntries(Object.entries(
        raw.assignments && typeof raw.assignments === 'object' ? raw.assignments : {}
      ).map(([name, a]) => {
        const mapped = a && typeof a.categoryId === 'string' ? RETIRED_CATEGORY_MAP[a.categoryId] : ''
        return [name, mapped ? { ...a, categoryId: mapped } : a]
      })),
      installs: raw.installs && typeof raw.installs === 'object' && !Array.isArray(raw.installs) ? raw.installs : {},
      tiers: sanitizeTiers(raw.tiers),
      scopes: sanitizeScopes(raw.scopes),
      scopeHistory: sanitizeScopeHistory(raw.scopeHistory),
      projects: sanitizeProjects(raw.projects),
      isolationDraft: sanitizeDraft(raw.isolationDraft),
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
    next.scopeHistory = sanitizeScopeHistory(raw?.scopeHistory)
    next.projects = sanitizeProjects(raw?.projects)
    next.isolationDraft = sanitizeDraft(raw?.isolationDraft)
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
  // 把判定逻辑的版本也并进指纹：判据一变，旧归属自动作废重算。
  const parts = [skill?.name, skill?.description, skill?.whenToUse ?? skill?.when_to_use, 'v' + CLASSIFY_VERSION]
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
