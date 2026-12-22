/**
 * HTTP routes for the Skill Management Center.
 * All routes are same-origin + loopback only, JSON only, no-store.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildCards, summarizeCategories, isWritable } from './catalog.js'
import { writeInvocationFile, InvocationError } from './frontmatter.js'
import { moveSkillToAppTrash, listAppTrash, restoreFromAppTrash, emptyAppTrash, SkillTrashError } from './trash.js'
import { createLocalSkill, installSkillFromRepo, updateSkillFromRepo, SkillCreateError } from './skill-create.js'
import { describeUpdateSource, OPEN_PSTACK_ID, syncLocalWithBundled, bundledSkillsInfo } from './openpstack.js'
import { SOURCE_LEVEL1, provenanceOf, sourceGroupFor, buildSourceIndex } from './categories.js'
import {
  reconcileSkills,
  setAssignment,
  addCategory,
  renameCategory,
  setCategoryKeywords,
  deleteCategory,
  reorderCategories,
} from './state.js'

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
    const visibleSkills = snapshot.skills.filter((skill) => {
      // Official host and third-party plugin skills are displayed strictly as
      // the host really provides them. A skill file that merely sits on disk
      // must never be fabricated into those source categories.
      const prov = provenanceOf(skill)
      if (prov === 'official' || prov === 'third-party-plugin') return String(skill.source || '') === 'bundled'
      return true
    })
    const installs = (state.installs && typeof state.installs === 'object') ? state.installs : {}
    const cards = buildCards(visibleSkills, state).map((card) => ({
      ...card,
      updateSource: describeUpdateSource(card, pack),
      sourceGroup: sourceGroupFor(card, { inSkillPack: packNames.has(card.name) }),
      // Where this skill came from, when we installed it ourselves.
      install: installs[card.name] || null,
    }))
    return {
      revision: runtime.revision,
      complete,
      generatedAt: new Date().toISOString(),
      cwd,
      total: cards.length,
      newCount: cards.filter((c) => c.isNew).length,
      skills: cards,
      categories: summarizeCategories(state, cards),
      sourceIndex: buildSourceIndex(cards),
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
      kind: 'exact', path: `${ROUTE_PREFIX}/set-invocation`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req)
          if (!body || body.__invalid) { json(res, 400, { ok: false, error: 'invalid JSON body' }); return }
          const { name, field, value } = body
          if (typeof name !== 'string' || !NAME_RE.test(name) || (field !== 'model' && field !== 'user') || typeof value !== 'boolean') {
            json(res, 400, { ok: false, error: 'expected {name, field: model|user, value: boolean}' }); return
          }
          const cwd = cwdFromReq(req)
          const { skill } = await findSkill(name, cwd)
          if (!skill) { json(res, 404, { ok: false, code: 'NOT_FOUND', message: '找不到该技能' }); return }
          if (!isWritable(skill)) { json(res, 200, { ok: false, code: 'READ_ONLY', message: '只读技能（内置、运行时或没有可写 SKILL.md），不能改调用开关' }); return }
          if (typeof body.mtimeMs === 'number' && Number.isFinite(body.mtimeMs)) {
            try {
              const now = fs.statSync(skill.path).mtimeMs
              if (Math.abs(now - body.mtimeMs) > 50) { json(res, 200, { ok: false, code: 'CONFLICT', message: '文件已变更，请刷新后重试' }); return }
            } catch {}
          }
          try {
            const r = await writeInvocationFile(skill.path, field, value)
            runtime.revision += 1
            runtime.snapshotCache = null
            notifySkillsChanged()
            await sleep(20)
            json(res, 200, { ok: true, changed: r.changed })
          } catch (e) {
            if (e instanceof InvocationError) json(res, 200, { ok: false, code: e.code, message: e.message })
            else throw e
          }
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/set-category`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req)
          if (!body || body.__invalid || typeof body.name !== 'string' || !NAME_RE.test(body.name)) { json(res, 400, { ok: false, error: 'invalid body' }); return }
          const state = store.load()
          if (body.categoryId === null || body.categoryId === undefined) {
            setAssignment(state, body.name, null); store.save(state); json(res, 200, { ok: true, categoryId: null }); return
          }
          if (typeof body.categoryId !== 'string' || !state.categories.some((c) => c.id === body.categoryId)) { json(res, 400, { ok: false, error: 'unknown category' }); return }
          setAssignment(state, body.name, body.categoryId, 'manual')
          store.save(state)
          json(res, 200, { ok: true, categoryId: body.categoryId })
        } catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
    {
      kind: 'exact', path: `${ROUTE_PREFIX}/categories`,
      handler: async (req, res) => {
        if (!guard(req, res, 'POST')) return
        try {
          const body = await readJsonBody(req)
          if (!body || body.__invalid || typeof body.action !== 'string') { json(res, 400, { ok: false, error: 'invalid body' }); return }
          const state = store.load()
          let ok = false
          if (body.action === 'create') ok = !!addCategory(state, body.name, body.keywords)
          else if (body.action === 'rename') ok = renameCategory(state, body.id, body.name)
          else if (body.action === 'keywords') ok = setCategoryKeywords(state, body.id, body.keywords)
          else if (body.action === 'delete') ok = deleteCategory(state, body.id)
          else if (body.action === 'reorder') ok = reorderCategories(state, body.ids)
          if (!ok) { json(res, 400, { ok: false, error: 'category action failed' }); return }
          store.save(state)
          json(res, 200, { ok: true, categories: [...state.categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) })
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
              if ((prov === 'official' || prov === 'third-party-plugin') && s.source !== 'bundled') return false
              const sg = sourceGroupFor(s, { inSkillPack: packNames.has(s.name) })
              if (sg.level1Id !== body.level1Id) return false
              if (body.leafKey && sg.leafKey !== body.leafKey) return false
              if (body.functionCategoryId && (state.assignments[s.name]?.categoryId ?? 'other') !== body.functionCategoryId) return false
              return true
            })
          } else {
            members = snapshot.skills.filter((s) => (state.assignments[s.name]?.categoryId ?? 'other') === body.categoryId)
          }
          const changedNames = []
          const skipped = []
          for (const skill of members) {
            const current = skill.invocation?.modelInvocable !== false
            if (current === body.value) continue
            if (!isWritable(skill)) { skipped.push({ name: skill.name, reason: '只读' }); continue }
            try {
              await writeInvocationFile(skill.path, 'model', body.value)
              runtime.revision += 1
              runtime.snapshotCache = null
              changedNames.push(skill.name)
            } catch (e) {
              skipped.push({ name: skill.name, reason: e instanceof InvocationError ? e.message : String(e?.message ?? e) })
            }
          }
          if (changedNames.length) notifySkillsChanged()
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
        try { json(res, 200, { ok: true, plugin: 'skill-center', revision: runtime.revision, total: (await ctx.skills.snapshot({ cwd: defaultCwd() })).skills.length }) }
        catch (e) { json(res, 500, { ok: false, error: String(e?.message ?? e) }) }
      },
    },
  ]

  const legacyRoutes = routes
    .filter((r) => typeof r.path === 'string' && r.path.startsWith(ROUTE_PREFIX + '/'))
    .map((r) => ({ ...r, path: LEGACY_ROUTE_PREFIX + r.path.slice(ROUTE_PREFIX.length) }))
  return [...routes, ...legacyRoutes].map((r) => ({ ...r, auth: 'anonymous' }))
}
