/**
 * HTTP routes for the Skill Management Center.
 * All routes are same-origin + loopback only, JSON only, no-store.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as zlib from 'node:zlib'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { buildCards, summarizeCategories, isWritable, estimateTokens } from './catalog.js'
import { PROVIDER_NAME } from './local-skills.js'
import { moveSkillToAppTrash, listAppTrash, restoreFromAppTrash, emptyAppTrash, SkillTrashError } from './trash.js'
import { createLocalSkill, installSkillFromRepo, updateSkillFromRepo, adoptSkillDir, SkillCreateError } from './skill-create.js'
import { describeUpdateSource, OPEN_PSTACK_ID, syncLocalWithBundled, bundledSkillsInfo } from './openpstack.js'
import { SOURCE_LEVEL1, provenanceOf, sourceGroupFor, buildSourceIndex } from './categories.js'
import { projectRoots, skillsForRoot, localSkillNames, readWorkspacePaths, isolationUnits, unitsFromProjects } from './workspaces.js'
import { readSessionCwds, linkTargets, listLinks } from './isolation.js'
import { reconcileSkills, isTier, setTier, tierOf, TIERS, setScope, scopeOf, scopeIsManual, visibleAt, hiddenAt, isScopeMode, emptyUsageCache, USAGE_CACHE_VERSION } from './state.js'
import { listSessionLogs, scanStep, aggregateUsage } from './usage-scan.js'
import { suggestScopes, decideScopes } from './scope-suggest.js'

const execFileP = promisify(execFile)

/**
 * What one skill costs the model's context just by being offered: its name plus
 * its description. A `name-only` skill is advertised by the name alone, which is
 * exactly what that tier buys, so the two numbers stay comparable.
 */
function advertisedTokens(card) {
  if (card.tier === 'name-only') return estimateTokens(card.name)
  return estimateTokens([card.name, card.description, card.whenToUse].filter(Boolean).join(' '))
}

export const ROUTE_PREFIX = '/api/skill-center'
export const LEGACY_ROUTE_PREFIX = '/api/skill-management-center'
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function json(res, status, payload) {
  if (res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
  })
  res.end(JSON.stringify(payload))
}

async function readJsonBody(req, maxBytes = 64 * 1024) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > maxBytes) return { __invalid: 'too-large' }
    chunks.push(chunk)
  }
  if (total === 0) return null
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : { __invalid: 'not-object' }
  } catch {
    return { __invalid: 'bad-json' }
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)) }

export function createRoutes({
  ctx,
  store,
  runtime,
  market,
  harnessHome = path.join(os.homedir(), '.dsh'),
  trashDir = path.join(os.homedir(), '.Trash'),
  packs = null,
  pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  onRescan = null,
  userSkillsRoot = path.join(os.homedir(), '.agents', 'skills'),
  appTrashDir = null,
}) {
  const appTrash = appTrashDir || path.join(harnessHome, 'skill-center', 'trash')
  // Skill roots an entry may be deleted from or restored into.
  const skillRootsFor = (cwd) => [
    path.join(harnessHome, 'skills'),
    userSkillsRoot,
    path.join(cwd, path.basename(harnessHome), 'skills'),
    path.join(cwd, '.agents', 'skills'),
  ]

  // Record where a skill came from, so updates and uninstalls can work by origin.
  function recordInstall(state, name, record) {
    if (!state.installs || typeof state.installs !== 'object') state.installs = {}
    state.installs[name] = {
      kind: record.kind,
      source: record.source || '',
      detail: record.detail || '',
      installedAt: new Date().toISOString(),
    }
  }

  const guardAllowed = (req) => {
    const h = req.headers ?? {}
    for (const k of ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'cf-connecting-ip', 'x-real-ip', 'true-client-ip', 'forwarded']) {
      if (h[k] !== undefined) return false
    }
    try {
      const conn = typeof ctx.get === 'function' ? ctx.get('connection', false) : ctx.connection
      if (conn && typeof conn.admit === 'function') {
        const a = conn.admit(req)
        if (a && !a.rejection && a.peer) return true
      }
    } catch {}
    const addr = String(req.socket?.remoteAddress ?? '')
    if (!(addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1')) return false
    if (h.host) {
      try {
        const u = new URL('http://' + h.host)
        if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(u.hostname)) return false
      } catch { return false }
    }
    if (h.origin) {
      try { if (new URL(h.origin).host !== h.host) return false } catch { return false }
    }
    return true
  }

  const guard = (req, res, method) => {
    if (!guardAllowed(req)) { json(res, 403, { ok: false, error: 'forbidden: loopback only' }); return false }
    if (req.method !== method) { json(res, 405, { ok: false, error: 'method not allowed' }); return false }
    return true
  }

  function defaultCwd() {
    try {
      const wd = typeof ctx.get === 'function' ? ctx.get('workingDirectory', false) : ctx.workingDirectory
      if (wd?.defaultDirectory) return wd.defaultDirectory
    } catch {}
    try { return process.cwd() } catch { return '/' }
  }

  function cwdFromReq(req) {
    try {
      const u = new URL(req.url, 'http://localhost')
      const c = u.searchParams.get('cwd')
      if (c && c.length < 2048) {
        try { if (fs.statSync(c).isDirectory()) return c } catch {}
      }
    } catch {}
    return defaultCwd()
  }

  function loadClassificationOverrides() {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(store.dataDir || path.join(harnessHome, 'skill-center'), 'classification-overrides.json'), 'utf8'))
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
      return Object.fromEntries(Object.entries(raw).filter(([k, v]) => typeof k === 'string' && typeof v === 'string'))
    } catch { return {} }
  }

  // Session records are walked to build the workspace list, so the answer is
  // cached here as well. It only feeds the visibility decision, which must match
  // the provider's: same roots, same minute of staleness.
  let visibilityRootsCache = { at: 0, roots: [] }
  function workspaceRootsForVisibility() {
    if (Date.now() - visibilityRootsCache.at < 60_000) return visibilityRootsCache.roots
    try {
      visibilityRootsCache = { at: Date.now(), roots: readWorkspacePaths(harnessHome).map((w) => w.path) }
    } catch {
      visibilityRootsCache = { at: Date.now(), roots: [] }
    }
    return visibilityRootsCache.roots
  }

  async function buildSnapshot(cwd, preloaded) {
    if (packs) {
      const pack = packs.getPack(OPEN_PSTACK_ID)
      const info = bundledSkillsInfo(packs.pluginDir)
      if (pack && info && pack.installedVersion !== info.version) {
        // A newly installed plugin ships its bundled open-pstack pack. If the
        // local managed copy is from an older plugin payload, sync it first.
        try {
          const synced = syncLocalWithBundled(packs)
          if (synced && synced.ok) {
            const names = [...(synced.installed || []), ...(synced.updated || [])]
            if (names.length) notifySkillsChanged()
          }
        } catch (e) { try { console.warn('[skill-center] bundled skill sync failed:', e?.message || e) } catch {} }
      }
    }
    const snapshot = preloaded || await ctx.skills.snapshot({ cwd })
    const state = store.load()
    const complete = snapshot.complete === true
    const changed = reconcileSkills(state, snapshot.skills, Date.now(), complete, loadClassificationOverrides())
    if (changed) store.save(state)
    let pack = null
    let packSummaries = []
    let packNames = new Set()
    if (packs) {
      pack = packs.getPack(OPEN_PSTACK_ID)
      packSummaries = packs.summaries()
      packNames = new Set(pack?.managedSkills || [])
    }
    // The page has to mean the same thing by "hidden" as the provider does. A
    // scoped-away skill is still listed by the provider — that listing is what
    // shadows the host's unfiltered copy — so it is dropped here instead, or the
    // 清单 page would report skills this workspace cannot actually reach.
    const visibilityRoots = workspaceRootsForVisibility()
    const visibleSkills = snapshot.skills.filter((skill) => {
      if (hiddenAt(state, skill.name, cwd, visibilityRoots)) return false
      // Official host and third-party plugin skills are displayed strictly as
      // the host really provides them. A skill file that merely sits on disk
      // must never be fabricated into those source categories.
      const prov = provenanceOf(skill)
      const src = String(skill.source || '')
      // Host-provided sources are `bundled` (shipped files) and `runtime`
      // (exposed by the app itself); anything else is a user copy on disk.
      const hostProvided = src === 'bundled' || src === 'runtime'
      if (prov === 'official' || prov === 'third-party-plugin') return hostProvided
      return true
    })
    const installs = (state.installs && typeof state.installs === 'object') ? state.installs : {}
    // Project-scoped detection needs the working directory the snapshot was
    // built for, plus the harness home for the twin `<harness>/skills` path.
    const scopeHint = { cwd, harnessHome }
    // Summed from the per-transcript cache, so a scan of one file updates every
    // skill it mentions without rewriting a per-skill ledger.
    const usage = aggregateUsage(state.usage && state.usage.files)
    const cards = buildCards(visibleSkills, state).map((card) => ({
      ...card,
      updateSource: describeUpdateSource(card, pack),
      sourceGroup: sourceGroupFor({ ...card, ...scopeHint }, { inSkillPack: packNames.has(card.name) }),
      // Where this skill came from, when we installed it ourselves.
      install: installs[card.name] || null,
      // What it costs the model's context just by being offered.
      advertiseTokens: advertisedTokens(card),
      // How often its body was loaded by a session, read from transcripts.
      usage: usage[card.name] || null,
    }))
    return {
      revision: runtime.revision,
      complete,
      generatedAt: new Date().toISOString(),
      cwd,
      total: cards.length,
      newCount: cards.filter((c) => c.isNew).length,
      usageMeta: {
        scannedAt: Number(state.usage && state.usage.scannedAt) || 0,
        files: Object.keys((state.usage && state.usage.files) || {}).length,
      },
      // The real cost of the model-facing catalog: what a session pays in
      // context when every invocable skill is advertised with its description.
      contextTokens: cards.reduce((n, c) => n + (c.modelInvocable === true ? c.advertiseTokens : 0), 0),
      // What the same catalog would cost with every skill set to 只露名字:
      // the gap is the reachable saving, so the panel can state it in one number.
      contextTokensBare: cards.reduce((n, c) => n + (c.modelInvocable === true ? estimateTokens(c.name) : 0), 0),
      skills: cards,
      categories: summarizeCategories(state, cards),
      sourceIndex: buildSourceIndex(cards),
      // Project isolation: top-level folders under the workspaces' common
      // ancestor, each with the skills it can see. Derived, never hard-coded.
      projectIndex: await (async () => {
        const { ancestor, roots } = projectRoots({ harnessHome })
        const harnessDirName = path.basename(harnessHome)
        // Counts must describe each folder's own view, so they are computed from
        // the full catalog (no cwd) and then filtered by every skill's scope.
        // Using the current session's cards would make the folders disagree.
        let catalog = cards
        if (state.scopes && Object.keys(state.scopes).length > 0) {
          try {
            const all = await ctx.skills.snapshot({})
            catalog = buildCards(all.skills, state)
          } catch {}
        }
        return {
          ancestor,
          roots: roots.map((r) => {
            const { local } = skillsForRoot(r, catalog)
            const visible = catalog.filter((c) => visibleAt(c.scope, r.path))
            const localNames = [...new Set([...local.map((c) => c.name), ...localSkillNames(r, harnessDirName)])]
            const on = visible.filter((c) => c.modelInvocable === true).length
            return {
              id: r.id, name: r.name, path: r.path,
              workspaceCount: r.workspaces.length,
              workspaces: r.workspaces,
              count: visible.length,
              onCount: on,
              offCount: visible.length - on,
              names: visible.map((c) => c.name),
              localCount: localNames.length,
              localNames,
            }
          }),
        }
      })(),
      packs: packSummaries,
      bundledPack: bundledSkillsInfo(packs?.pluginDir) ? { available: true, version: bundledSkillsInfo(packs.pluginDir).version } : { available: false },
    }
  }

  // The snapshot walks the catalog and stats every skill file, so keep the
  // last result until something actually changes (revision bump) or the user
  // asks for a rescan that finds new or removed skills.
  function stateFingerprint() {
    try {
      const st = fs.statSync(path.join(store.dataDir || path.join(harnessHome, 'skill-center'), 'state.json'))
      return String(st.mtimeMs) + ':' + String(st.size)
    } catch { return 'none' }
  }

  function overridesFingerprint() {
    try {
      const st = fs.statSync(path.join(store.dataDir || path.join(harnessHome, 'skill-center'), 'classification-overrides.json'))
      return String(st.mtimeMs) + ':' + String(st.size)
    } catch { return 'none' }
  }

  async function makeSnapshot(cwd) {
    const snapshot = await ctx.skills.snapshot({ cwd })
    const signal = [
      runtime.revision,
      snapshot.complete === true ? 'c' : 'p',
      overridesFingerprint(),
      stateFingerprint(),
      snapshot.skills.map((s) => s.name).join(','),
    ].join('|')
    const cached = runtime.snapshotCache
    if (cached && cached.cwd === cwd && cached.signal === signal) return cached.data
    const data = await buildSnapshot(cwd, snapshot)
    runtime.snapshotCache = { cwd, signal, data }
    return data
  }

  function notifySkillsChanged() {
    runtime.revision += 1
    try { ctx.skills.invalidateCache?.() } catch {}
    try { ctx.emit?.('skills/change') } catch {}
  }

  async function findSkill(name, cwd) {
    const snapshot = await ctx.skills.snapshot({ cwd })
    return { snapshot, skill: snapshot.skills.find((s) => s.name === name) }
  }

  // Session records are many small files, so the intersection is cached; the
  // drawer asks for it on open, not per card.
  let isolationCache = { at: 0, units: [], allowed: [] }
  /**
   * Assignable units, two levels deep: one per project root (a directory the
   * host would call the project, i.e. the nearest `.git` ancestor) and the
   * individual workspaces inside it. Both are valid scope roots — visibility is
   * matched by path prefix — so a project-level setting covers its children and
   * a workspace-level one narrows inside it.
   */
  function isolationModel() {
    const now = Date.now()
    if (now - isolationCache.at < 60_000) return isolationCache
    try {
      const workspaces = readWorkspacePaths(harnessHome).map((w) => w.path)
      const cwds = readSessionCwds(harnessHome)
      const live = linkTargets({ workspaces, sessionCwds: cwds })
      // 清单一律优先：它是正本，`.git` 只在清单为空时当一次性初稿。
      const listed = unitsFromProjects(store.load().projects, live)
      const units = listed || isolationUnits(live).map((u) => ({ ...u, origin: 'seed' }))
      const allowed = [...new Set([...units.map((u) => u.root), ...live])]
      isolationCache = { at: now, units, allowed }
    } catch {
      isolationCache = { at: now, units: [], allowed: [] }
    }
    return isolationCache
  }
  function isolationTargets() {
    return isolationModel().allowed
  }

  const routes = [
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/rescan`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          if (typeof onRescan === 'function') onRescan()
          try { ctx.skills.invalidateCache?.() } catch {}
          const cwd = cwdFromReq(req)
          const snapshot = await ctx.skills.snapshot({ cwd })
          const state = store.load()
          const before = new Set(state.known || [])
          const after = new Set(snapshot.skills.map((s) => s.name))
          const added = [...after].filter((n) => !before.has(n))
          const removed = [...before].filter((n) => !after.has(n))
          // Only re-walk and re-render when the directory set really moved.
          if (added.length > 0 || removed.length > 0) {
            runtime.revision += 1
            runtime.snapshotCache = null
          }
          const complete = snapshot.complete === true
          const changed = reconcileSkills(state, snapshot.skills, Date.now(), complete, loadClassificationOverrides())
          if (changed) store.save(state)
          const newCount = (state.known || []).filter((n) => state.newly && state.newly[n]).length
          json(res, 200, {
            ok: true, total: after.size, newCount, added: added.length, removed: removed.length,
            reindexed: added.length > 0 || removed.length > 0,
            generatedAt: new Date().toISOString(),
          })
        } catch (e) {
          json(res, 500, { ok: false, error: String(e?.message || e) })
        }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/snapshot`,
      handler: async (req, res) => {
        if (!guard(req, res, 'GET')) return
        try { json(res, 200, await makeSnapshot(cwdFromReq(req))) }
        catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/detail`,
      handler: async (req, res) => {
        if (!guard(req, res, 'GET')) return
        try {
          const u = new URL(req.url, 'http://localhost')
          const name = u.searchParams.get('name') || ''
          if (!NAME_RE.test(name)) { json(res, 400, { ok: false, error: 'invalid skill name' }); return }
          const cwd = cwdFromReq(req)
          const def = await ctx.skills.get(name, { cwd })
          if (!def) { json(res, 404, { ok: false, error: 'skill not found' }); return }
          let raw = String(def.content ?? '')
          if (typeof def.path === 'string' && def.path !== '') {
            try { raw = fs.readFileSync(def.path, 'utf8') } catch {}
          }
          json(res, 200, { ok: true, name, content: String(def.content ?? ''), raw, metadata: def.metadata ?? {} })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      // 前端自己报错。浏览器控制台普通人不会开，但它崩了必须有人知道原因：
      // 面板在挂载、渲染、副作用里抛出的错误都会回到这里，落进 state.clientErrors，
      // 排查时直接读 state.json 就有原文。
      kind: 'exact', path: `${ROUTE_PREFIX}/client-error`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req, 64 * 1024)
          if (!body || body.__invalid) { json(res, 400, { ok: false, error: 'invalid JSON body' }); return }
          const state = store.load()
          if (!Array.isArray(state.clientErrors)) state.clientErrors = []
          state.clientErrors.push({
            at: Date.now(),
            kind: String(body.kind || 'error').slice(0, 40),
            message: String(body.message || '').slice(0, 800),
            stack: String(body.stack || '').slice(0, 2000),
          })
          state.clientErrors = state.clientErrors.slice(-20)
          store.save(state)
          json(res, 200, { ok: true })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      // Read-only: what the plugin would propose, and why. Nothing is written.
      kind: 'exact', path: `${ROUTE_PREFIX}/scope-suggest`,
      handler: async (req, res) => {
        if (!guard(req, res, 'GET')) return
        try {
          const state = store.load()
          // 先补一小批扫描：新会话只有被扫过才会进入任务语料，否则建议永远停在
          // 上一次扫描的结果上。每次只读一小段，不在这个请求里久留。
          if (!state.usage || typeof state.usage.files !== 'object') state.usage = emptyUsageCache()
          if (Number(state.usage.v) !== USAGE_CACHE_VERSION) state.usage = emptyUsageCache()
          let scan = { remaining: 0, scanned: 0 }
          try {
            const logs = await listSessionLogs(path.join(harnessHome, 'sessions'))
            scan = await scanStep(logs, state.usage.files, { maxFiles: 20, maxMs: 1500 })
            if (scan.scanned > 0) { state.usage.scannedAt = Date.now(); store.save(state) }
          } catch {}
          const snapshot = await buildSnapshot(defaultCwd())
          const units = isolationModel().units
          const harnessDirName = path.basename(harnessHome)
          const ownSkills = {}
          for (const unit of units) {
            try { ownSkills[unit.root] = localSkillNames({ path: unit.root }, harnessDirName) } catch { ownSkills[unit.root] = [] }
          }
          const result = suggestScopes({
            units,
            cards: snapshot.skills || [],
            files: (state.usage && state.usage.files) || {},
            ownSkills,
            // 分类关键词表就是判定「这个项目在做什么」的依据
            categories: state.categories || [],
          })
          json(res, 200, {
            ok: true,
            ...result,
            // 页面要画「项目 × 分类」矩阵和「单个技能」两栏，得知道分类清单和
            // 每条技能当前存的是什么，才能算出「应用 N 项」。
            categories: (state.categories || []).map((c) => ({ id: c.id, name: c.name })),
            stored: (snapshot.skills || []).reduce((acc, s) => {
              if (!acc[s.name]) acc[s.name] = { ...scopeOf(state, s.name), manual: scopeIsManual(state, s.name) }
              return acc
            }, {}),
            // Current stored scopes, so the panel can say "N 条与建议一致" rather
            // than pretending every suggestion is a change.
            // 上次没点确定的勾选：只用来恢复界面，从不参与可见性判断。
            draft: state.isolationDraft || null,
            current: Object.keys(state.scopes || {}).length,
            canRollback: !!(state.scopeHistory && Array.isArray(state.scopeHistory.scopes)),
            // 还有多少日志没扫：新会话要扫过才会进入任务语料
            pendingScan: scan.remaining,
          })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      // 配置隔离页的草稿：存「勾了但还没确定」的状态，只为刷新后不丢判断。
      // 它与 `scopes` 完全分开：写草稿永远不会改变谁能看到哪个技能。
      kind: 'exact', path: `${ROUTE_PREFIX}/isolation-draft`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req, 2 * 1024 * 1024)
          if (!body || body.__invalid) { json(res, 400, { ok: false, error: 'invalid JSON body' }); return }
          const state = store.load()
          if (body.action === 'clear') {
            state.isolationDraft = null
            store.save(state)
            json(res, 200, { ok: true, cleared: true }); return
          }
          if (body.action !== 'save') { json(res, 400, { ok: false, error: 'action 只能是 save / clear' }); return }
          const allowed = isolationTargets()
          const claims = {}
          for (const [root, list] of Object.entries(body.claims && typeof body.claims === 'object' ? body.claims : {})) {
            if (!allowed.includes(root)) continue
            claims[root] = Array.isArray(list) ? list.filter((c) => typeof c === 'string' && c) : []
          }
          const pins = {}
          for (const [name, value] of Object.entries(body.pins && typeof body.pins === 'object' ? body.pins : {})) {
            if (!NAME_RE.test(name) || !value || !isScopeMode(value.mode)) continue
            pins[name] = {
              mode: value.mode,
              roots: Array.isArray(value.roots) ? value.roots.filter((r) => typeof r === 'string' && allowed.includes(r)) : [],
            }
          }
          const touched = Array.isArray(body.touched) ? body.touched.filter((r) => typeof r === 'string' && r) : []
          state.isolationDraft = { claims, pins, touched, at: Date.now() }
          store.save(state)
          json(res, 200, { ok: true, savedAt: state.isolationDraft.at })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      // Read-only preview of the same derivation the apply step uses, so the page
      // can show「应用 N 项」without shipping a second implementation of the rule.
      kind: 'exact', path: `${ROUTE_PREFIX}/scope-plan`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req, 512 * 1024)
          if (!body || body.__invalid || !body.claims || typeof body.claims !== 'object') {
            json(res, 400, { ok: false, error: 'expected {claims: {root: [categoryId]}, overrides}' }); return
          }
          const allowed = isolationTargets()
          const claims = {}
          for (const [root, list] of Object.entries(body.claims || {})) {
            if (!allowed.includes(root)) continue
            claims[root] = Array.isArray(list) ? list.filter((c) => typeof c === 'string' && c) : []
          }
          const overrides = {}
          for (const [name, value] of Object.entries(body.overrides || {})) {
            if (!NAME_RE.test(name) || !value || !isScopeMode(value.mode)) continue
            overrides[name] = {
              mode: value.mode,
              roots: Array.isArray(value.roots) ? value.roots.filter((r) => typeof r === 'string' && allowed.includes(r)) : [],
            }
          }
          const snapshot = await buildSnapshot(defaultCwd())
          const units = isolationModel().units
          const harnessDirName = path.basename(harnessHome)
          const ownSkills = {}
          for (const unit of units) {
            try { ownSkills[unit.root] = localSkillNames({ path: unit.root }, harnessDirName) } catch { ownSkills[unit.root] = [] }
          }
          const state = store.load()
          const stored = {}
          for (const s of snapshot.skills || []) {
            if (!stored[s.name]) stored[s.name] = { ...scopeOf(state, s.name), manual: scopeIsManual(state, s.name) }
          }
          const plan = decideScopes({ units, cards: snapshot.skills || [], claims, overrides, stored, ownSkills })
          json(res, 200, { ok: true, ...plan })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      // Apply a reviewed set of decisions. The whole scope table is snapshotted
      // first so one button can put it back.
      kind: 'exact', path: `${ROUTE_PREFIX}/scope-apply`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req, 512 * 1024)
          if (!body || body.__invalid || !Array.isArray(body.decisions)) {
            json(res, 400, { ok: false, error: 'expected {decisions: [{name, mode, roots}]}' }); return
          }
          const allowed = isolationTargets()
          const clean = []
          for (const d of body.decisions) {
            if (!d || typeof d.name !== 'string' || !NAME_RE.test(d.name) || !isScopeMode(d.mode)) continue
            const roots = Array.isArray(d.roots) ? d.roots.filter((r) => typeof r === 'string' && allowed.includes(r)) : []
            clean.push({ name: d.name, mode: d.mode, roots, manual: d.manual === true })
          }
          if (clean.length === 0) { json(res, 400, { ok: false, error: '没有可应用的条目' }); return }
          const state = store.load()
          state.scopeHistory = { at: Date.now(), scopes: JSON.parse(JSON.stringify(state.scopes || {})) }
          for (const d of clean) setScope(state, d.name, { mode: d.mode, roots: d.roots, manual: d.manual })
          // 草稿已经落成正式配置，留着只会让下次打开时显示过期的勾选。
          state.isolationDraft = null
          store.save(state)
          runtime.revision += 1
          runtime.snapshotCache = null
          notifySkillsChanged()
          json(res, 200, { ok: true, applied: clean.length })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      // Put the scope table back to what it was before the last apply.
      kind: 'exact', path: `${ROUTE_PREFIX}/scope-rollback`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const state = store.load()
          const h = state.scopeHistory
          if (!h || !Array.isArray(h.scopes)) { json(res, 200, { ok: false, code: 'NO_HISTORY', error: '没有可回滚的配置' }); return }
          state.scopes = {}
          for (const entry of h.scopes) {
            if (!entry || typeof entry.name !== 'string') continue
            setScope(state, entry.name, { mode: entry.mode, roots: entry.roots, manual: entry.manual === true })
          }
          delete state.scopeHistory
          store.save(state)
          runtime.revision += 1
          runtime.snapshotCache = null
          notifySkillsChanged()
          json(res, 200, { ok: true, restored: h.scopes.length, at: h.at })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      // One bounded slice of transcript scanning per call: the caller repeats
      // until `remaining` is zero, so no request holds the host for long.
      kind: 'exact', path: `${ROUTE_PREFIX}/usage-scan`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const state = store.load()
          if (!state.usage || typeof state.usage !== 'object' || typeof state.usage.files !== 'object') {
            state.usage = emptyUsageCache()
          }
          // A cache written by an older format cannot be trusted for attribution.
          if (Number(state.usage.v) !== USAGE_CACHE_VERSION) {
            state.usage = emptyUsageCache()
          }
          const files = await listSessionLogs(path.join(harnessHome, 'sessions'))
          const step = await scanStep(files, state.usage.files, { maxFiles: 40, maxMs: 4500 })
          if (step.unsupported) {
            json(res, 200, {
              ok: false, code: 'ZSTD_UNAVAILABLE', total: files.length,
              error: '宿主运行时不能解压会话日志（缺 zstd），读不到调用记录',
            })
            return
          }
          if (step.remaining === 0) {
            // A finished pass may drop transcripts that were deleted since.
            const live = new Set(files)
            for (const file of Object.keys(state.usage.files)) {
              if (!live.has(file)) delete state.usage.files[file]
            }
          }
          state.usage.scannedAt = Date.now()
          store.save(state)
          runtime.revision += 1
          runtime.snapshotCache = null
          json(res, 200, {
            ok: true,
            total: files.length,
            scanned: step.scanned,
            reused: step.reused,
            failed: step.failed,
            remaining: step.remaining,
            usage: aggregateUsage(state.usage.files),
          })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/isolation`,
      handler: async (req, res) => {
        if (!guard(req, res, 'GET')) return
        try {
          const { units } = isolationModel()
          json(res, 200, {
            ok: true,
            // One entry per project root, each carrying the workspaces inside it.
            // `selfOnly` means there is no deeper registered workspace to offer,
            // so the drawer can skip a child level that would repeat the same path.
            // `origin` says whether the row came from the project list (`list`) or
            // from the automatic first draft (`seed`).
            targets: units.map((u) => ({
              root: u.root,
              name: u.name,
              workspaceCount: u.workspaceCount,
              workspaces: u.workspaces,
              selfOnly: u.selfOnly,
              origin: u.origin || 'seed',
              hasGit: u.hasGit,
              links: listLinks(u.root),
            })),
          })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      // 项目清单的增删改。清单是隔离分组的正本：改名、拆成更细的目录、移出一行
      // 都在这里完成，不需要为了「让插件认出这是一个项目」去磁盘上建 .git。
      kind: 'exact', path: `${ROUTE_PREFIX}/project-edit`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req, 64 * 1024)
          if (!body || body.__invalid || typeof body.action !== 'string') {
            json(res, 400, { ok: false, error: 'expected {action, root, name}' }); return
          }
          const state = store.load()
          if (!state.projects || typeof state.projects !== 'object') state.projects = {}
          const root = typeof body.root === 'string' ? body.root.replace(/\/+$/, '') : ''
          const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : ''
          // 落成清单：把当前自动识别的结果一次写成清单。改名与移出会先自己调
          // 一次，否则「改第一行」会顺手把另外九行丢掉。
          const seed = () => {
            const workspaces = readWorkspacePaths(harnessHome).map((w) => w.path)
            const cwds = readSessionCwds(harnessHome)
            const live = linkTargets({ workspaces, sessionCwds: cwds })
            state.projects = {}
            for (const u of isolationUnits(live)) state.projects[u.root] = { name: u.name, at: Date.now() }
          }
          if (body.action === 'seed') {
            seed()
          } else if (body.action === 'reset') {
            // 清空清单 = 回到自动识别当初稿
            state.projects = {}
          } else if (body.action === 'rename') {
            if (Object.keys(state.projects).length === 0) seed()
            if (!state.projects[root]) { json(res, 404, { ok: false, error: '清单里没有这一行' }); return }
            state.projects[root] = { ...state.projects[root], name, at: Date.now() }
          } else if (body.action === 'add') {
            if (!path.isAbsolute(root)) { json(res, 400, { ok: false, error: '要给绝对路径' }); return }
            let isDir = false
            try { isDir = fs.statSync(root).isDirectory() } catch {}
            if (!isDir) { json(res, 400, { ok: false, error: '目录不存在：' + root }); return }
            state.projects[root] = { name: name || path.basename(root), at: Date.now() }
          } else if (body.action === 'remove') {
            if (Object.keys(state.projects).length === 0) seed()
            delete state.projects[root]
          } else {
            json(res, 400, { ok: false, error: 'action 只能是 seed / reset / add / rename / remove' }); return
          }
          store.save(state)
          isolationCache = { at: 0, units: [], allowed: [] }
          runtime.revision += 1
          json(res, 200, { ok: true, projects: state.projects })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      // 把留在宿主会扫的目录里的技能收归自有根：只有落在自有根里，它的可见范围
      // 才轮得到本插件说了算，也才可能被隔离。只搬目录，不删内容，不覆盖同名。
      kind: 'exact', path: `${ROUTE_PREFIX}/adopt-skill`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req)
          if (!body || body.__invalid) { json(res, 400, { ok: false, error: 'invalid JSON body' }); return }
          const name = String(body.name || '')
          if (!NAME_RE.test(name)) { json(res, 400, { ok: false, error: 'invalid skill name' }); return }
          const snapshot = await ctx.skills.snapshot({})
          const skill = snapshot.skills.find((s) => s.name === name)
          if (!skill || typeof skill.path !== 'string' || skill.path === '') {
            json(res, 404, { ok: false, error: '找不到这个技能的文件，可能由插件运行时注册' }); return
          }
          // 只从宿主自己会扫的那两个用户根搬：别处（内置包、别的插件、项目目录）
          // 要么不该动，要么搬了会破坏那个来源。
          const dir = path.dirname(path.resolve(skill.path))
          const hostRoots = [
            path.resolve(path.join(harnessHome, 'skills')),
            path.resolve(path.join(os.homedir(), '.agents', 'skills')),
          ]
          if (!hostRoots.includes(path.dirname(dir)) || path.basename(dir) !== name) {
            json(res, 400, { ok: false, code: 'NOT_ADOPTABLE', error: '这个技能不在可收归的用户目录里，路径：' + skill.path }); return
          }
          const moved = adoptSkillDir({ name, dir, targetRoot: userSkillsRoot })
          notifySkillsChanged()
          if (typeof onRescan === 'function') { try { onRescan() } catch {} }
          json(res, 200, { ok: true, from: dir, to: moved.path })
        } catch (e) {
          if (e instanceof SkillCreateError) { json(res, 200, { ok: false, code: e.code, message: e.message }); return }
          json(res, 500, { ok: false, error: String(e?.message ?? e) })
        }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/set-tier`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req)
          if (!body || body.__invalid) { json(res, 400, { ok: false, error: 'invalid JSON body' }); return }
          const { name, tier } = body
          if (typeof name !== 'string' || !NAME_RE.test(name) || !isTier(tier)) {
            json(res, 400, { ok: false, error: `expected {name, tier: ${TIERS.join('|')}}` }); return
          }
          // The tier lives in the plugin's own state, so SKILL.md is never
          // rewritten: read-only, bundled and shared skills all get a switch.
          const state = store.load()
          if (!setTier(state, name, tier)) { json(res, 400, { ok: false, error: 'unknown tier' }); return }
          store.save(state)
          runtime.revision += 1
          runtime.snapshotCache = null
          notifySkillsChanged()
          json(res, 200, { ok: true, tier })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/category-master`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req)
          const sourceMode = body && body.indexMode === 'source'
          if (!body || body.__invalid || typeof body.value !== 'boolean' ||
            (sourceMode ? (typeof body.level1Id !== 'string' || (body.leafKey !== undefined && typeof body.leafKey !== 'string'))
              : typeof body.categoryId !== 'string')) {
            json(res, 400, { ok: false, error: 'expected {categoryId, value: boolean} or {indexMode:"source", level1Id, leafKey?, value}' })
            return
          }
          if (sourceMode && body.functionCategoryId !== undefined && typeof body.functionCategoryId !== 'string') {
            json(res, 400, { ok: false, error: 'functionCategoryId must be a string' })
            return
          }
          if (sourceMode && !SOURCE_LEVEL1.some((x) => x.id === body.level1Id)) {
            json(res, 400, { ok: false, error: 'unknown source group' })
            return
          }
          const cwd = cwdFromReq(req)
          const snapshot = await ctx.skills.snapshot({ cwd })
          const state = store.load()
          const changed = reconcileSkills(state, snapshot.skills, Date.now(), snapshot.complete === true, loadClassificationOverrides())
          if (changed) store.save(state)
          let members
          if (sourceMode) {
            const packNames = new Set(packs?.getPack(OPEN_PSTACK_ID)?.managedSkills || [])
            members = snapshot.skills.filter((s) => {
              const prov = provenanceOf(s)
              if ((prov === 'official' || prov === 'third-party-plugin') && s.source !== 'bundled' && s.source !== 'runtime') return false
              const sg = sourceGroupFor(s, { inSkillPack: packNames.has(s.name) })
              if (sg.level1Id !== body.level1Id) return false
              // Sources are uniformly 总分类 → 主项: one exact key, no grandchildren.
              if (body.leafKey && body.leafKey !== sg.leafKey) return false
              return true
            })
          } else {
            members = snapshot.skills.filter((s) => (state.assignments[s.name]?.categoryId ?? 'other') === body.categoryId)
          }
          // The tier is authoritative, so the master switch moves tiers. Writing
          // SKILL.md here would be silently ignored (the provider overrides the
          // file flags), which is exactly the dead switch this used to be.
          const changedNames = []
          const skipped = []
          for (const skill of members) {
            if (String(skill.provider ?? '') !== PROVIDER_NAME) {
              skipped.push({ name: skill.name, reason: '由宿主或所属插件提供，本插件改不了' })
              continue
            }
            const current = tierOf(state, skill.name) !== 'off'
            if (current === body.value) continue
            setTier(state, skill.name, body.value ? 'on' : 'off')
            changedNames.push(skill.name)
          }
          if (changedNames.length) {
            store.save(state)
            notifySkillsChanged()
          }
          json(res, 200, { ok: true, changed: changedNames, skipped })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/market-status`,
      handler: async (req, res) => {
        if (!guard(req, res, 'GET')) return
        try { json(res, 200, market.getStatus()) } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/market-sync`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req).catch(() => ({}))
          const r = await market.sync(body && typeof body.source === 'string' ? body.source : undefined)
          json(res, 200, r)
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/market-clear`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req).catch(() => ({}))
          const r = await market.clear(body && typeof body.source === 'string' ? body.source : undefined)
          json(res, 200, r)
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      // Read back the market's side of every skill installed from it: still
      // listed, gone, or changed on disk since. Nothing here writes anything.
      kind: 'exact', path: `${ROUTE_PREFIX}/market-audit`,
      handler: async (req, res) => {
        if (!guard(req, res, 'GET')) return
        try {
          const state = store.load()
          json(res, 200, { ok: true, rows: market.audit(state.installs || {}), sources: market.getStatus().sources })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      // Refresh one skill from the market copy. Only ever replaces a directory
      // the user installed from that same source, and keeps a backup.
      kind: 'exact', path: `${ROUTE_PREFIX}/market-update`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req)
          if (!body || body.__invalid || typeof body.name !== 'string') { json(res, 400, { ok: false, error: 'expected {name, source?}' }); return }
          const state = store.load()
          const record = state.installs ? state.installs[body.name] : null
          const sourceId = typeof body.source === 'string' && body.source !== '' ? body.source : (record && record.source) || ''
          const r = await market.update(body.name, sourceId)
          if (r.ok) {
            if (record) {
              state.installs[body.name] = { ...record, updatedAt: new Date().toISOString() }
              store.save(state)
            }
            notifySkillsChanged()
          }
          json(res, 200, r)
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/market-list`,
      handler: async (req, res) => {
        if (!guard(req, res, 'GET')) return
        try {
          const u = new URL(req.url, 'http://localhost')
          json(res, 200, market.list(
            u.searchParams.get('source') || undefined,
            u.searchParams.get('query') || '',
            Number(u.searchParams.get('page') || 1),
            Number(u.searchParams.get('size') || 30),
          ))
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/market-install`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req)
          if (!body || body.__invalid || typeof body.name !== 'string') { json(res, 400, { ok: false, error: 'expected {name}' }); return }
          const snapshot = await ctx.skills.snapshot({ cwd: cwdFromReq(req) })
          const exists = snapshot.skills.find((s) => s.name === body.name)
          if (exists) { json(res, 200, { ok: false, code: 'EXISTS', message: '同名技能已在技能目录中（' + (exists.source || 'unknown') + '），未安装' }); return }
          const r = await market.install(body.name, typeof body.source === 'string' ? body.source : undefined)
          if (r.ok) {
            const state = store.load()
            recordInstall(state, body.name, { kind: 'market', source: typeof body.source === 'string' ? body.source : '', detail: r.dest || '' })
            store.save(state)
            notifySkillsChanged()
          }
          json(res, 200, r)
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/delete-skill`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req)
          if (!body || body.__invalid || typeof body.name !== 'string' || !NAME_RE.test(body.name)) {
            json(res, 400, { ok: false, error: 'expected {name}' })
            return
          }
          const cwd = cwdFromReq(req)
          const { skill } = await findSkill(body.name, cwd)
          if (!skill) { json(res, 404, { ok: false, code: 'NOT_FOUND', message: '找不到该技能' }); return }
          if (!isWritable(skill)) {
            json(res, 200, { ok: false, code: 'READ_ONLY', message: '只读技能（内置、运行时或没有可写 SKILL.md）不能删除' })
            return
          }
          const roots = skillRootsFor(cwd)
          if (String(skill.source || '').startsWith('custom')) roots.push(path.dirname(skill.path))
          try {
            const before = store.load()
            const assignment = before.assignments ? before.assignments[skill.name] : null
            const install = before.installs ? before.installs[skill.name] : null
            const extra = {}
            if (assignment) { extra.categoryId = assignment.categoryId; extra.categoryMode = assignment.mode }
            if (install) extra.install = install
            const moved = moveSkillToAppTrash(skill, {
              appTrashDir: appTrash, allowedRoots: roots,
              extra: Object.keys(extra).length ? extra : null,
            })
            const state = store.load()
            if (state.assignments) delete state.assignments[skill.name]
            if (state.installs) delete state.installs[skill.name]
            if (state.newly) delete state.newly[skill.name]
            if (Array.isArray(state.known)) state.known = state.known.filter((n) => n !== skill.name)
            store.save(state)
            notifySkillsChanged()
            json(res, 200, moved)
          } catch (e) {
            if (e instanceof SkillTrashError) json(res, 200, { ok: false, code: e.code, message: e.message })
            else throw e
          }
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/trash-list`,
      handler: async (req, res) => {
        if (!guard(req, res, 'GET')) return
        try { json(res, 200, { ok: true, items: listAppTrash(appTrash) }) }
        catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/trash-restore`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req)
          if (!body || body.__invalid || typeof body.entry !== 'string') {
            json(res, 400, { ok: false, error: 'expected {entry}' })
            return
          }
          const cwd = cwdFromReq(req)
          const r = restoreFromAppTrash(appTrash, body.entry, { allowedRoots: skillRootsFor(cwd) })
          if (r.ok && r.name && (r.categoryId || r.install)) {
            // Put the skill back into the category and origin it was deleted from.
            const state = store.load()
            if (r.categoryId) {
              if (!state.assignments) state.assignments = {}
              state.assignments[r.name] = { categoryId: r.categoryId, mode: r.categoryMode || 'manual' }
            }
            if (r.install) {
              if (!state.installs) state.installs = {}
              state.installs[r.name] = r.install
            }
            store.save(state)
          }
          notifySkillsChanged()
          json(res, 200, r)
        } catch (e) {
          if (e instanceof SkillTrashError) { json(res, 200, { ok: false, code: e.code, message: e.message }); return }
          json(res, 500, { ok: false, error: String(e?.message ?? e) })
        }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/trash-empty`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          json(res, 200, emptyAppTrash(appTrash, { systemTrashDir: trashDir }))
        } catch (e) {
          if (e instanceof SkillTrashError) { json(res, 200, { ok: false, code: e.code, message: e.message }); return }
          json(res, 500, { ok: false, error: String(e?.message ?? e) })
        }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/create-skill`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req)
          if (!body || body.__invalid) { json(res, 400, { ok: false, error: 'expected JSON body' }); return }
          const r = createLocalSkill(body, { userSkillsRoot })
          const state = store.load()
          recordInstall(state, r.name, { kind: 'local', source: '新建', detail: r.path })
          store.save(state)
          notifySkillsChanged()
          json(res, 200, r)
        } catch (e) {
          if (e instanceof SkillCreateError) { json(res, 200, { ok: false, code: e.code, message: e.message }); return }
          json(res, 500, { ok: false, error: String(e?.message ?? e) })
        }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/update-skill`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req)
          if (!body || body.__invalid || typeof body.name !== 'string' || !NAME_RE.test(body.name)) {
            json(res, 400, { ok: false, error: 'expected {name}' })
            return
          }
          const state = store.load()
          const record = state.installs ? state.installs[body.name] : null
          if (!record) { json(res, 200, { ok: false, code: 'NO_ORIGIN', message: '这个技能没有安装来源记录，无法按来源更新' }); return }
          if (record.kind === 'local') { json(res, 200, { ok: false, code: 'NO_UPSTREAM', message: '本地新建的技能没有上游可更新' }); return }
          if (record.kind === 'bundled') { json(res, 200, { ok: false, code: 'NO_UPSTREAM', message: '内置技能随插件版本更新，不在面板里单独更新' }); return }

          let r
          if (record.kind === 'market') {
            r = await market.update(body.name, record.source)
          } else if (record.kind === 'repo') {
            const out = await updateSkillFromRepo({ url: record.source, name: body.name }, {
              userSkillsRoot, backupDir: appTrash,
            })
            r = { ok: true, name: body.name, backup: out.backup }
          } else {
            r = { ok: false, code: 'NO_UPSTREAM', message: '未知的来源类型：' + record.kind }
          }

          if (r && r.ok) {
            const next = store.load()
            if (!next.installs) next.installs = {}
            next.installs[body.name] = { ...record, updatedAt: new Date().toISOString() }
            store.save(next)
            notifySkillsChanged()
          }
          json(res, 200, r)
        } catch (e) {
          if (e instanceof SkillCreateError) { json(res, 200, { ok: false, code: e.code, message: e.message }); return }
          json(res, 500, { ok: false, error: String(e?.message ?? e) })
        }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/install-skill`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req)
          if (!body || body.__invalid || typeof body.url !== 'string') {
            json(res, 400, { ok: false, error: 'expected {url}' })
            return
          }
          const r = await installSkillFromRepo({ url: body.url }, { userSkillsRoot })
          if (r.ok) {
            const state = store.load()
            for (const it of r.installed || []) recordInstall(state, it.name, { kind: 'repo', source: body.url, detail: it.description || '' })
            store.save(state)
            notifySkillsChanged()
          }
          json(res, 200, r)
        } catch (e) {
          if (e instanceof SkillCreateError) { json(res, 200, { ok: false, code: e.code, message: e.message }); return }
          json(res, 500, { ok: false, error: String(e?.message ?? e) })
        }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/health`,
      handler: async (req, res) => {
        if (!guard(req, res, 'GET')) return
        try {
          json(res, 200, {
            ok: true,
            plugin: 'skill-center',
            revision: runtime.revision,
            total: (await ctx.skills.snapshot({ cwd: defaultCwd() })).skills.length,
            // Diagnostics: the host's own Node version decides whether session
            // logs can be read in-process (zstd arrived in Node 22.15/23.8).
            node: process.versions.node,
            zstd: typeof zlib.zstdDecompressSync === 'function',
          })
        }
        catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
  ]

  const legacyRoutes = routes
    .filter((r) => typeof r.path === 'string' && r.path.startsWith(ROUTE_PREFIX + '/'))
    .map((r) => ({ ...r, path: LEGACY_ROUTE_PREFIX + r.path.slice(ROUTE_PREFIX.length) }))
  return [...routes, ...legacyRoutes].map((r) => ({ ...r, auth: 'anonymous' }))
}
