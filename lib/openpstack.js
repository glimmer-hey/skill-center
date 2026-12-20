/**
 * open-pstack source tracking and safe package updates.
 *
 * The 69 user skills installed under ~/.agents/skills are copies of
 * open-pstack's plugin/skills tree. Upstream ships English descriptions and no
 * per-user invocation flags, while the local copies carry Chinese descriptions
 * and user-chosen invocation switches. Updates therefore merge the local
 * frontmatter into the new upstream content, stage the whole package, let the
 * background agent review/adapt DSH-specific parts, and only then replace files.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { provenanceOf } from './categories.js'
import { moveSkillToTrash } from './trash.js'

export const OPEN_PSTACK_ID = 'open-pstack'
export const OPEN_PSTACK_PACKAGE = 'open-pstack'
export const OPEN_PSTACK_REPO = 'https://github.com/michael-denyer/pstack-claude'
export const OPEN_PSTACK_REGISTRY = 'https://registry.npmjs.org'
export const OPEN_PSTACK_EXCLUDED = ['make-bot-ui']

const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---(?=\r?\n|$)/
const SPECIAL_FM_KEYS = new Set(['description', 'disable-model-invocation', 'user-invocable'])
const ACTIVE_STATUSES = new Set(['starting', 'checking', 'preparing', 'prepared', 'applying'])

export function isUpdateActive(status) {
  return ACTIVE_STATUSES.has(status)
}

export function defaultUserSkillsRoot(env = process.env, home = os.homedir()) {
  const agentsHome = env.DSH_AGENTS_HOME && String(env.DSH_AGENTS_HOME).trim() !== ''
    ? env.DSH_AGENTS_HOME
    : path.join(home, '.agents')
  return path.join(agentsHome, 'skills')
}

export function defaultStagedRoot(env = process.env, home = os.homedir()) {
  const dataHome = env.XDG_DATA_HOME && String(env.XDG_DATA_HOME).trim() !== ''
    ? env.XDG_DATA_HOME
    : path.join(home, '.local', 'share')
  return path.join(dataHome, 'open-pstack', 'pstack')
}

function nowIso() { return new Date().toISOString() }

function hashText(text) {
  return crypto.createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex')
}

export function hashFile(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

/** Hash every file below root into a sorted relative-path -> sha256 map. */
export function hashTree(root) {
  const out = {}
  if (!root || !fs.existsSync(root)) return out
  const walk = (dir, rel) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === '.DS_Store' || ent.name.startsWith('.smc-')) continue
      const full = path.join(dir, ent.name)
      const next = rel ? rel + '/' + ent.name : ent.name
      if (ent.isDirectory()) walk(full, next)
      else if (ent.isFile()) out[next] = hashFile(full)
    }
  }
  try { walk(root, '') } catch { return out }
  return Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]))
}

function splitSkillText(text) {
  const src = String(text ?? '')
  const m = FM_RE.exec(src)
  if (!m) return { hasFrontmatter: false, frontmatter: '', body: src, eol: src.includes('\r\n') ? '\r\n' : '\n' }
  return {
    hasFrontmatter: true,
    frontmatter: m[1],
    body: src.slice(m[0].length),
    eol: src.includes('\r\n') ? '\r\n' : '\n',
  }
}

function parseFrontmatterBlocks(frontmatter) {
  const blocks = []
  let current = null
  for (const line of String(frontmatter ?? '').split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_.-]+)\s*:/.exec(line)
    if (m) {
      if (current) blocks.push(current)
      current = { key: m[1], lines: [line] }
    } else if (current) {
      current.lines.push(line)
    } else if (line.trim() !== '') {
      current = { key: '', lines: [line] }
    }
  }
  if (current) blocks.push(current)
  return blocks
}

function rawField(text, key) {
  const fm = splitSkillText(text)
  if (!fm.hasFrontmatter) return undefined
  const b = parseFrontmatterBlocks(fm.frontmatter).find((x) => x.key === key)
  return b ? b.lines.join('\n') : undefined
}

export function skillBodyHash(text) {
  return hashText(splitSkillText(text).body)
}

function replaceBody(text, body) {
  const fm = splitSkillText(text)
  if (!fm.hasFrontmatter) return body
  const idx = text.indexOf(fm.body)
  return idx >= 0 ? text.slice(0, idx) + body : text + body
}

/**
 * Merge the new upstream SKILL.md with local frontmatter policy.
 * Keep local description and both invocation flags; take other frontmatter keys
 * and the chosen body from the new upstream version.
 */
export function mergeSkillFrontmatter(localText, targetText, bodyOverride) {
  const target = splitSkillText(targetText)
  const local = splitSkillText(localText)
  if (!target.hasFrontmatter) return bodyOverride ?? targetText
  const targetBlocks = parseFrontmatterBlocks(target.frontmatter)
  const localBlocks = local.hasFrontmatter ? parseFrontmatterBlocks(local.frontmatter) : []
  const localDesc = localBlocks.find((b) => b.key === 'description')
  const localInvocation = localBlocks.filter((b) => b.key === 'disable-model-invocation' || b.key === 'user-invocable')
  const out = []
  for (const b of targetBlocks) {
    if (b.key === 'description') {
      out.push(localDesc || b)
      continue
    }
    if (SPECIAL_FM_KEYS.has(b.key)) continue
    out.push(b)
  }
  if (!targetBlocks.some((b) => b.key === 'description') && localDesc) out.unshift(localDesc)
  out.push(...localInvocation)
  const fm = out.flatMap((b) => b.lines).join(target.eol)
  const body = bodyOverride !== undefined ? bodyOverride : target.body
  return '---' + target.eol + fm + target.eol + '---' + body
}

function descriptionOf(text) {
  return rawField(text, 'description') ?? ''
}

function listSkillNames(skillsRoot) {
  if (!skillsRoot || !fs.existsSync(skillsRoot)) return []
  return fs.readdirSync(skillsRoot, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(skillsRoot, e.name, 'SKILL.md')))
    .map((e) => e.name)
    .sort()
}

function copyDir(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.cpSync(src, dest, { recursive: true, preserveTimestamps: true })
}

function ensureParent(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
}

function writeJsonAtomic(file, value) {
  ensureParent(file)
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now() + '-' + crypto.randomUUID()
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8')
  fs.renameSync(tmp, file)
}

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}


/**
 * Return the open-pstack payload tree bundled inside this plugin package.
 * Layout: <pluginDir>/bundled/open-pstack/skills/<name>/... and package.json.
 * Returns null when the plugin was installed without the bundled payload.
 */
export function bundledSkillsInfo(pluginDir) {
  if (!pluginDir) return null
  const bundledRoot = path.join(pluginDir, 'bundled', 'open-pstack')
  return stagedSkillsInfo(bundledRoot)
}

/** Copy a skill directory tree atomically into the local user skill root. */
function installSkillDirAtomic(sourceDir, targetDir) {
  ensureParent(targetDir)
  const tmp = targetDir + '.tmp-' + process.pid + '-' + Date.now() + '-' + crypto.randomUUID()
  copyDir(sourceDir, tmp)
  let backup = null
  try {
    if (fs.existsSync(targetDir)) {
      backup = targetDir + '.bak-' + process.pid + '-' + Date.now() + '-' + crypto.randomUUID()
      fs.renameSync(targetDir, backup)
    }
    fs.renameSync(tmp, targetDir)
    if (backup) { try { fs.rmSync(backup, { recursive: true, force: true }) } catch {} }
  } catch (e) {
    try { if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
    try { if (backup && !fs.existsSync(targetDir) && fs.existsSync(backup)) fs.renameSync(backup, targetDir) } catch {}
    throw e
  }
}

/**
 * On first use in a fresh installation, copy the bundled open-pstack skills
 * (Chinese descriptions and invocation policy included) into the user's
 * ~/.agents/skills root. Existing directories are not overwritten here; the
 * normal pack update flow manages them later. Returns the number installed.
 */
export function installBundledSkillsIfMissing(pluginDir, options = {}) {
  const info = bundledSkillsInfo(pluginDir)
  if (!info) return 0
  const localRoot = options.userSkillsRoot || defaultUserSkillsRoot()
  if (options.ensureRoot !== false) fs.mkdirSync(localRoot, { recursive: true })
  let installed = 0
  const names = options.names ? options.names.filter((n) => info.names.includes(n)) : info.names
  for (const name of names) {
    if (OPEN_PSTACK_EXCLUDED.includes(name)) continue
    const target = path.join(localRoot, name)
    if (fs.existsSync(target)) continue
    try {
      installSkillDirAtomic(path.join(info.skillsRoot, name), target)
      installed += 1
    } catch (e) {
      try { console.warn('[skill-center] bundled skill install failed:', name, e?.message || e) } catch {}
    }
  }
  return installed
}

function bundledTreeHashes(info) {
  const out = {}, bodies = {}, descs = {}
  if (!info) return { hashes: out, bodies, descs }
  for (const name of info.names) {
    if (OPEN_PSTACK_EXCLUDED.includes(name)) continue
    const dir = path.join(info.skillsRoot, name)
    out[name] = hashTree(dir)
    try {
      const text = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8')
      bodies[name] = skillBodyHash(text)
      descs[name] = descriptionOf(text)
    } catch {}
  }
  return { hashes: out, bodies, descs }
}

/** Compare the locally managed skills against the plugin's bundled payload. */
export function inspectBundledSync(pluginDir, pack) {
  const info = bundledSkillsInfo(pluginDir)
  if (!info || !pack) return { available: false, bundleVersion: info?.version || null, missing: [], differing: [] }
  const bundled = bundledTreeHashes(info).hashes
  const localNames = new Set(listSkillNames(pack.root))
  const missing = []
  const differing = []
  for (const name of info.names) {
    if ((pack.excluded || OPEN_PSTACK_EXCLUDED).includes(name)) continue
    if (!localNames.has(name)) { missing.push(name); continue }
    const localTree = hashTree(path.join(pack.root, name))
    const bundleTree = bundled[name] || {}
    if (JSON.stringify(localTree) !== JSON.stringify(bundleTree)) differing.push(name)
  }
  const localManaged = new Set(pack.managedSkills || [])
  const bundledSet = new Set(info.names.filter((n) => !(pack.excluded || OPEN_PSTACK_EXCLUDED).includes(n)))
  const removedUpstream = Array.from(localManaged).filter((n) => !(pack.excluded || OPEN_PSTACK_EXCLUDED).includes(n) && !bundledSet.has(n))
  return { available: true, bundleVersion: info.version, missing, differing, removedUpstream }
}

function stagedSkillsInfo(stagedRoot) {
  if (!stagedRoot || !fs.existsSync(stagedRoot)) return null
  const pkg = readJson(path.join(stagedRoot, 'package.json'), null)
  const skillsRoot = path.join(stagedRoot, 'skills')
  const names = listSkillNames(skillsRoot)
  if (!pkg || !pkg.version || names.length === 0) return null
  return { version: String(pkg.version), skillsRoot, names, releasedAt: pkg.releasedAt ? String(pkg.releasedAt) : null }
}

function collectBaseline(names, upstreamRoot, localRoot, excluded = OPEN_PSTACK_EXCLUDED) {
  const baseFiles = {}
  const localFiles = {}
  const baseBodyHashes = {}
  const localBodyHashes = {}
  const baseDescriptions = {}
  for (const name of names) {
    if (excluded.includes(name)) continue
    const up = path.join(upstreamRoot, name)
    const loc = path.join(localRoot, name)
    if (fs.existsSync(up)) {
      baseFiles[name] = hashTree(up)
      const text = fs.readFileSync(path.join(up, 'SKILL.md'), 'utf8')
      baseBodyHashes[name] = skillBodyHash(text)
      baseDescriptions[name] = descriptionOf(text)
    }
    if (fs.existsSync(loc)) {
      localFiles[name] = hashTree(loc)
      const text = fs.readFileSync(path.join(loc, 'SKILL.md'), 'utf8')
      localBodyHashes[name] = skillBodyHash(text)
    }
  }
  return { baseFiles, localFiles, baseBodyHashes, localBodyHashes, baseDescriptions }
}

export function createPackStore(dataDir, options = {}) {
  const file = options.file || path.join(dataDir, 'packs.json')
  const updateRoot = options.updateRoot || path.join(dataDir, 'open-pstack-update')
  const localRoot = options.userSkillsRoot || defaultUserSkillsRoot()
  const pluginDir = options.pluginDir || null
  const bundledInfo = bundledSkillsInfo(pluginDir)
  const stagedRoot = options.stagedRoot !== undefined ? options.stagedRoot : (bundledInfo ? path.join(pluginDir, 'bundled', 'open-pstack') : defaultStagedRoot())
  const registry = options.registry || OPEN_PSTACK_REGISTRY
  const seedEnabled = options.seed !== false

  function readAll() {
    const raw = readJson(file, null)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { version: 1, packs: {} }
    if (!raw.packs || typeof raw.packs !== 'object' || Array.isArray(raw.packs)) raw.packs = {}
    return raw
  }

  function saveAll(raw) {
    writeJsonAtomic(file, raw)
    return raw
  }

  function seedPack() {
    const info = stagedSkillsInfo(stagedRoot)
    if (!info) return null
    const localNames = new Set(listSkillNames(localRoot))
    const bundledNames = info.names.filter((n) => !OPEN_PSTACK_EXCLUDED.includes(n))
    // Prefer local copies; for a fresh user we still create the record from the bundled payload.
    const managed = bundledNames.filter((n) => localNames.has(n)).sort()
    if (managed.length === 0 && !bundledInfo) return null
    const namesForBaseline = managed.length > 0 ? managed : bundledNames.sort()
    const baseline = collectBaseline(namesForBaseline, info.skillsRoot, localRoot)
    const localBaseline = {}
    for (const name of managed) if (baseline.localFiles[name]) localBaseline[name] = baseline.localFiles[name]
    return {
      id: OPEN_PSTACK_ID,
      kind: 'bundled',
      packageName: OPEN_PSTACK_PACKAGE,
      repo: OPEN_PSTACK_REPO,
      registry,
      pluginDir,
      root: localRoot,
      stagedRoot,
      installedVersion: info.version,
      managedSkills: managed.length > 0 ? managed : namesForBaseline,
      excluded: [...OPEN_PSTACK_EXCLUDED],
      ...baseline,
      localFiles: managed.length > 0 ? baseline.localFiles : {},
      lastCheckedAt: null,
      latestVersion: info.version,
      lastUpdate: {
        status: 'idle',
        message: '',
        sessionId: null,
        startedAt: null,
        updatedAt: null,
        finishedAt: null,
      },
    }
  }

  function normalizePack(pack) {
    if (!pack || typeof pack !== 'object') return pack
    if (!Array.isArray(pack.excluded)) pack.excluded = [...OPEN_PSTACK_EXCLUDED]
    if (!Array.isArray(pack.managedSkills)) pack.managedSkills = []
    if (!pack.lastUpdate || typeof pack.lastUpdate !== 'object') pack.lastUpdate = { status: 'idle', message: '', sessionId: null }
    return pack
  }

  function load() {
    const raw = readAll()
    let changed = false
    if (seedEnabled && !raw.packs[OPEN_PSTACK_ID]) {
      const seeded = seedPack()
      if (seeded) {
        raw.packs[OPEN_PSTACK_ID] = seeded
        changed = true
      }
    }
    for (const id of Object.keys(raw.packs)) raw.packs[id] = normalizePack(raw.packs[id])
    if (changed) saveAll(raw)
    return raw
  }

  function getPack(id = OPEN_PSTACK_ID) {
    return load().packs[id]
  }

  function savePack(pack) {
    const raw = readAll()
    raw.packs[pack.id] = pack
    saveAll(raw)
    return pack
  }

  function patchPack(id, patch) {
    const raw = load()
    raw.packs[id] = { ...(raw.packs[id] || {}), ...patch, id }
    saveAll(raw)
    return raw.packs[id]
  }

  function patchUpdate(patch, id = OPEN_PSTACK_ID) {
    const raw = load()
    const pack = raw.packs[id]
    if (!pack) return null
    pack.lastUpdate = { ...(pack.lastUpdate || {}), ...patch, updatedAt: nowIso() }
    saveAll(raw)
    return pack
  }

  function stripLarge(pack) {
    if (!pack) return null
    const bundled = bundledSkillsInfo(pluginDir)
    return {
      id: pack.id,
      kind: pack.kind,
      packageName: pack.packageName,
      repo: pack.repo,
      registry: pack.registry,
      installedVersion: pack.installedVersion,
      latestVersion: pack.latestVersion || null,
      managedCount: (pack.managedSkills || []).length,
      excluded: pack.excluded || [],
      root: pack.root,
      bundledVersion: bundled?.version || null,
      bundledReleasedAt: bundled?.releasedAt || null,
      bundledCount: bundled ? bundled.names.filter((n) => !OPEN_PSTACK_EXCLUDED.includes(n)).length : 0,
      lastCheckedAt: pack.lastCheckedAt || null,
      lastUpdate: pack.lastUpdate || { status: 'idle', message: '', sessionId: null },
    }
  }

  function summaries() {
    const raw = load()
    return Object.values(raw.packs).map(stripLarge).filter(Boolean)
  }

  return {
    dataDir, file, updateRoot, localRoot, stagedRoot, registry, pluginDir,
    load, getPack, savePack, patchPack, patchUpdate, summaries, stripLarge,
  }
}

export function describeUpdateSource(skill, pack) {
  const prov = provenanceOf(skill)
  if (prov === 'official') {
    return {
      key: 'official', label: '官方技能', provider: skill.provider || '',
      updateLabel: '随 DSH 或官方插件更新',
      updateNote: '官方技能：随 DSH 或官方插件更新，不提供本地覆盖。',
    }
  }
  if (prov === 'third-party-plugin') {
    const owner = skill.provider || '所属插件'
    return {
      key: 'third-party-plugin', label: '第三方插件技能', provider: owner,
      updateLabel: '所属插件：' + owner,
      updateNote: '交给插件管理更新，不重新下载技能文件。所属插件：' + owner + '。',
    }
  }
  if (pack && Array.isArray(pack.managedSkills) && pack.managedSkills.includes(skill.name)) {
    return {
      key: OPEN_PSTACK_ID, label: 'open-pstack 技能包', provider: skill.provider || '',
      packId: OPEN_PSTACK_ID,
      installedVersion: pack.installedVersion,
      updateLabel: 'open-pstack@' + pack.installedVersion,
      updateNote: 'open-pstack 用户技能：随本插件内置并在首次安装时写入用户技能目录；更新由技能中心后台 agent 从 npm 校验、做 DSH 适配后统一应用。',
    }
  }
  return {
    key: 'user-unknown', label: '用户技能', provider: skill.provider || '',
    updateLabel: '来源未登记',
    updateNote: '用户安装的本地技能，尚未登记更新源。',
  }
}

export function compareVersions(a, b) {
  const parse = (v) => String(v || '').replace(/^v/i, '').split(/[-+]/)[0].split('.').map((x) => Number(x) || 0)
  const pa = parse(a), pb = parse(b)
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d !== 0) return d > 0 ? 1 : -1
  }
  return 0
}

async function fetchWithTimeout(url, timeoutMs = 30000) {
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), timeoutMs)
  try {
    return await fetch(url, { signal: ac.signal, headers: { accept: 'application/json, application/octet-stream, */*' } })
  } finally {
    clearTimeout(timer)
  }
}

async function fetchJson(url, timeoutMs) {
  const res = await fetchWithTimeout(url, timeoutMs)
  if (!res.ok) throw new Error('请求失败 HTTP ' + res.status + '：' + url)
  return res.json()
}

async function fetchBuffer(url, timeoutMs) {
  const res = await fetchWithTimeout(url, timeoutMs)
  if (!res.ok) throw new Error('下载失败 HTTP ' + res.status + '：' + url)
  return Buffer.from(await res.arrayBuffer())
}

function verifyIntegrity(buffer, integrity) {
  if (!integrity) return
  const entries = String(integrity).trim().split(/\s+/)
  for (const entry of entries) {
    const idx = entry.indexOf('-')
    if (idx < 0) continue
    const algo = entry.slice(0, idx)
    const expected = entry.slice(idx + 1)
    if (!['sha512', 'sha384', 'sha256', 'sha1'].includes(algo)) continue
    const actual = crypto.createHash(algo).update(buffer).digest('base64')
    const a = Buffer.from(actual), b = Buffer.from(expected)
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return
  }
  throw new Error('open-pstack 压缩包完整性校验失败')
}

function ensureBaselines(store, pack) {
  let changed = false
  const patch = {}
  const need = !pack.baseFiles || !pack.localFiles || !pack.baseBodyHashes || !pack.localBodyHashes || !pack.baseDescriptions
  if (need) {
    const staged = stagedSkillsInfo(pack.stagedRoot || store.stagedRoot)
    const upstreamRoot = staged?.skillsRoot || path.join(pack.root, '__missing__')
    const base = collectBaseline(pack.managedSkills, upstreamRoot, pack.root, pack.excluded)
    if (!pack.baseFiles) { patch.baseFiles = base.baseFiles; changed = true }
    if (!pack.baseBodyHashes) { patch.baseBodyHashes = base.baseBodyHashes; changed = true }
    if (!pack.baseDescriptions) { patch.baseDescriptions = base.baseDescriptions; changed = true }
    if (!pack.localFiles) { patch.localFiles = base.localFiles; changed = true }
    if (!pack.localBodyHashes) { patch.localBodyHashes = base.localBodyHashes; changed = true }
  }
  if (changed) {
    const updated = store.patchPack(pack.id, patch)
    return updated
  }
  return pack
}

function buildStaging({ store, pack, previousVersion, targetVersion, targetRoot, targetNames, targetHashes, targetBodies, targetDescriptions, plan }) {
  const stagingRoot = path.join(store.updateRoot, 'staging')
  fs.rmSync(stagingRoot, { recursive: true, force: true })
  fs.mkdirSync(stagingRoot, { recursive: true })
  const oldManaged = new Set(pack.managedSkills || [])
  const excluded = new Set(pack.excluded || OPEN_PSTACK_EXCLUDED)
  const conflicts = []
  const added = []
  const removed = []
  const changed = []
  const unchanged = []
  const descriptionUpstreamChanged = []
  const localFilesBaseline = pack.localFiles || {}
  const baseFiles = pack.baseFiles || {}
  const localBodyBaseline = pack.localBodyHashes || {}
  const baseBodyHashes = pack.baseBodyHashes || {}
  const baseDescriptions = pack.baseDescriptions || {}
  const targetSet = new Set(targetNames)

  for (const name of Array.from(oldManaged)) {
    if (excluded.has(name) || targetSet.has(name)) continue
    removed.push(name)
  }

  for (const name of targetNames) {
    if (excluded.has(name)) continue
    const targetDir = path.join(targetRoot, name)
    const targetSkillFile = path.join(targetDir, 'SKILL.md')
    const localDir = path.join(pack.root, name)
    const localSkillFile = path.join(localDir, 'SKILL.md')
    const stageDir = path.join(stagingRoot, name)
    const wasManaged = oldManaged.has(name)
    const hasLocal = fs.existsSync(localSkillFile)
    const isAdded = !wasManaged || !hasLocal
    if (isAdded) {
      added.push(name)
      copyDir(targetDir, stageDir)
      continue
    }

    copyDir(targetDir, stageDir)
    const localCurrent = hashTree(localDir)
    const localBase = localFilesBaseline[name] || {}
    const base = baseFiles[name] || {}
    const target = targetHashes[name] || {}
    const targetText = fs.readFileSync(targetSkillFile, 'utf8')
    const localText = fs.readFileSync(localSkillFile, 'utf8')
    const targetBody = splitSkillText(targetText).body
    const localBody = splitSkillText(localText).body
    const localBodyDirty = localBodyBaseline[name] !== undefined
      ? skillBodyHash(localText) !== localBodyBaseline[name]
      : false
    const upstreamBodyChanged = (baseBodyHashes[name] || '') !== (targetBodies[name] || '')

    let carriedChange = false
    const allRel = new Set([
      ...Object.keys(localCurrent), ...Object.keys(localBase),
      ...Object.keys(base), ...Object.keys(target),
    ])
    allRel.delete('SKILL.md')
    for (const rel of allRel) {
      const localNowHash = localCurrent[rel]
      const localBaseHash = localBase[rel]
      const targetHash = target[rel]
      const baseHash = base[rel]
      const localDirty = localNowHash !== localBaseHash
      const upstreamChanged = targetHash !== baseHash
      const stageFile = path.join(stageDir, rel)
      const localFile = path.join(localDir, rel)
      // A local-only file never existed upstream: keep it unless the new
      // upstream version also claims the exact same path.
      if (baseHash === undefined && targetHash === undefined) {
        if (localNowHash !== undefined) {
          ensureParent(stageFile)
          fs.copyFileSync(localFile, stageFile)
        }
        continue
      }
      if (localDirty) {
        if (upstreamChanged) {
          conflicts.push({ skill: name, file: rel, reason: '本地与上游同时修改' })
          if (localNowHash !== undefined) { ensureParent(stageFile); fs.copyFileSync(localFile, stageFile) }
          else { try { fs.rmSync(stageFile, { force: true }) } catch {} }
        } else {
          carriedChange = true
          if (localNowHash !== undefined) { ensureParent(stageFile); fs.copyFileSync(localFile, stageFile) }
          else { try { fs.rmSync(stageFile, { force: true }) } catch {} }
        }
      }
      if (upstreamChanged) carriedChange = true
      // Local additions not in the old baseline belong to the user.
      if (localNowHash !== undefined && localBaseHash === undefined && baseHash === undefined) {
        ensureParent(stageFile)
        fs.copyFileSync(localFile, stageFile)
      }
    }

    if (upstreamBodyChanged && localBodyDirty) {
      conflicts.push({ skill: name, file: 'SKILL.md', reason: '本地与上游同时修改正文' })
      fs.writeFileSync(path.join(stageDir, 'SKILL.md'), localText, 'utf8')
    } else {
      const chosenBody = localBodyDirty ? localBody : targetBody
      const merged = mergeSkillFrontmatter(localText, targetText, chosenBody)
      fs.writeFileSync(path.join(stageDir, 'SKILL.md'), merged, 'utf8')
    }

    const descNow = descriptionOf(targetText)
    if ((baseDescriptions[name] || '') !== descNow) descriptionUpstreamChanged.push(name)
    if (upstreamBodyChanged) carriedChange = true
    const skillUpstreamChanged = target['SKILL.md'] !== base['SKILL.md']
    const addedFiles = Object.keys(target).some((r) => base[r] === undefined)
    const removedFiles = Object.keys(base).some((r) => target[r] === undefined)
    if (skillUpstreamChanged || addedFiles || removedFiles) carriedChange = true
    if (carriedChange) changed.push(name)
    else unchanged.push(name)
  }

  return { stagingRoot, conflicts, added, removed, changed, unchanged, descriptionUpstreamChanged }
}

function patchUpdateSafe(store, patch, id = OPEN_PSTACK_ID) {
  try { return store.patchUpdate(patch, id) } catch { return null }
}

/**
 * Fetch the latest open-pstack package, verify it, and prepare a staging tree
 * plus plan.json for the background agent to review/adapt.
 */

/**
 * Synchronize the managed local skills with the bundled open-pstack payload.
 * Used when a newly installed plugin ships a newer bundled skill pack than
 * the local copies. Missing skills are installed, differing skills are
 * replaced atomically, and skills removed upstream are moved to Trash.
 * Local manual edits in non-managed skills and user invocation choices are
 * respected by copying only the bundled content into managed skill folders.
 */
export function syncLocalWithBundled(store, options = {}) {
  const id = options.id || OPEN_PSTACK_ID
  const pack = store.getPack(id)
  if (!pack) return { ok: false, message: 'open-pstack 来源记录不存在' }
  const info = bundledSkillsInfo(store.pluginDir)
  if (!info) return { ok: false, message: '插件未内置 open-pstack 技能包' }
  const report = { installed: [], updated: [], removed: [], skipped: [] }
  const trashDir = options.trashDir || path.join(os.homedir(), '.Trash')
  for (const name of info.names) {
    if ((pack.excluded || OPEN_PSTACK_EXCLUDED).includes(name)) continue
    const srcDir = path.join(info.skillsRoot, name)
    const dstDir = path.join(pack.root, name)
    const exists = fs.existsSync(dstDir)
    try {
      if (!exists) {
        installSkillDirAtomic(srcDir, dstDir)
        report.installed.push(name)
      } else {
        const a = hashTree(dstDir), b = hashTree(srcDir)
        if (JSON.stringify(a) !== JSON.stringify(b)) {
          // Preserve local invocation flags / description when user customized them?
          // Bundled payload already carries the intended localized description and
          // invocation policy, so replace only body/reference files and keep extra
          // user-created files in the destination.
          const tmp = dstDir + '.sync-' + process.pid + '-' + Date.now() + '-' + crypto.randomUUID()
          copyDir(srcDir, tmp)
          const backup = dstDir + '.bak-' + process.pid + '-' + Date.now() + '-' + crypto.randomUUID()
          fs.renameSync(dstDir, backup)
          try { fs.renameSync(tmp, dstDir) } catch (e) { try { fs.renameSync(backup, dstDir) } catch {}; throw e }
          try { fs.rmSync(backup, { recursive: true, force: true }) } catch {}
          report.updated.push(name)
        }
      }
    } catch (e) { report.skipped.push({ name, reason: String(e?.message ?? e) }) }
  }
  const bundledSet = new Set(info.names.filter((n) => !(pack.excluded || OPEN_PSTACK_EXCLUDED).includes(n)))
  for (const name of pack.managedSkills || []) {
    if ((pack.excluded || OPEN_PSTACK_EXCLUDED).includes(name) || bundledSet.has(name)) continue
    const target = path.join(pack.root, name)
    if (!fs.existsSync(target)) continue
    try {
      const moved = moveSkillToTrash({ name, path: path.join(target, 'SKILL.md'), source: 'user-agents' }, { trashDir, allowedRoots: [pack.root] })
      report.removed.push({ name, to: moved.to })
    } catch (e) { report.skipped.push({ name, reason: String(e?.message ?? e) }) }
  }
  const localFiles = {}, localBodyHashes = {}
  const names = info.names.filter((n) => !(pack.excluded || OPEN_PSTACK_EXCLUDED).includes(n)).sort()
  for (const name of names) {
    const dir = path.join(pack.root, name)
    if (!fs.existsSync(path.join(dir, 'SKILL.md'))) continue
    localFiles[name] = hashTree(dir)
    localBodyHashes[name] = skillBodyHash(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'))
  }
  const hashes = bundledTreeHashes(info)
  store.patchPack(id, {
    installedVersion: info.version,
    latestVersion: info.version,
    managedSkills: names,
    baseFiles: hashes.hashes,
    baseBodyHashes: hashes.bodies,
    baseDescriptions: hashes.descs,
    localFiles,
    localBodyHashes,
    lastUpdate: {
      status: 'completed',
      message: '已从插件内置 open-pstack@' + info.version + ' 同步技能：新增 ' + report.installed.length + '，更新 ' + report.updated.length + '，删除 ' + report.removed.length,
      sessionId: null,
      startedAt: null,
      finishedAt: nowIso(),
      updatedAt: nowIso(),
      added: report.installed,
      changed: report.updated,
      removed: report.removed.map((r) => r.name),
      source: 'bundled',
    },
  })
  return { ok: true, ...report, version: info.version }
}

export async function prepareUpdate(store, options = {}) {
  const id = options.id || OPEN_PSTACK_ID
  let pack = store.getPack(id)
  if (!pack) throw new Error('open-pstack 来源记录不存在')
  pack = ensureBaselines(store, pack)
  const previousVersion = pack.installedVersion
  const startedAt = pack.lastUpdate?.startedAt || nowIso()
  const sessionId = options.sessionId ?? pack.lastUpdate?.sessionId ?? null
  try {
    patchUpdateSafe(store, {
      status: 'checking',
      message: '正在查询 npm:' + pack.packageName + ' 最新版本…',
      sessionId, startedAt, finishedAt: null,
    }, id)
    const meta = options.registryMeta || await fetchJson((pack.registry || store.registry) + '/' + encodeURIComponent(pack.packageName))
    const latest = meta?.['dist-tags']?.latest
    const versionInfo = latest ? meta?.versions?.[latest] : null
    if (!latest || !versionInfo) throw new Error('npm registry 没有返回 open-pstack 最新版本信息')
    const checkedAt = nowIso()
    store.patchPack(id, { lastCheckedAt: checkedAt, latestVersion: latest })
    if (compareVersions(latest, previousVersion) <= 0 && !options.force) {
      patchUpdateSafe(store, {
        status: 'completed', noop: true, message: '已是最新版本 open-pstack@' + previousVersion,
        startedAt, finishedAt: checkedAt,
      }, id)
      return { noop: true, previousVersion, toVersion: latest, message: '已是最新版本' }
    }
    patchUpdateSafe(store, {
      status: 'preparing', message: '正在下载并校验 open-pstack@' + latest + '…',
      startedAt, finishedAt: null,
    }, id)
    const tarballUrl = versionInfo?.dist?.tarball
    let tarballBuffer = options.tarballBuffer
    if (!tarballBuffer) {
      if (!tarballUrl) throw new Error('npm registry 未提供 open-pstack 压缩包地址')
      tarballBuffer = await fetchBuffer(tarballUrl)
    }
    if (!options.skipIntegrityCheck) verifyIntegrity(tarballBuffer, versionInfo?.dist?.integrity)
    fs.rmSync(store.updateRoot, { recursive: true, force: true })
    fs.mkdirSync(store.updateRoot, { recursive: true })
    const tgzPath = path.join(store.updateRoot, 'open-pstack-' + latest + '.tgz')
    fs.writeFileSync(tgzPath, tarballBuffer)
    const extractRoot = path.join(store.updateRoot, 'extract')
    fs.mkdirSync(extractRoot, { recursive: true })
    const tar = spawnSync('tar', ['-xzf', tgzPath, '-C', extractRoot], { encoding: 'utf8' })
    if (tar.status !== 0) throw new Error('解压 open-pstack 压缩包失败：' + (tar.stderr || tar.error?.message || 'tar exit ' + tar.status))
    const pkgRoot = path.join(extractRoot, 'package')
    const pkgJson = readJson(path.join(pkgRoot, 'package.json'), null)
    if (!pkgJson || String(pkgJson.version) !== String(latest)) {
      throw new Error('open-pstack 压缩包版本不匹配：期望 ' + latest + '，实际 ' + (pkgJson?.version || '未知'))
    }
    const targetRoot = path.join(pkgRoot, 'plugin', 'skills')
    if (!fs.existsSync(targetRoot)) throw new Error('open-pstack 压缩包缺少 plugin/skills 目录')
    const excluded = new Set(pack.excluded || OPEN_PSTACK_EXCLUDED)
    const targetNames = listSkillNames(targetRoot).filter((n) => !excluded.has(n))
    if (targetNames.length === 0) throw new Error('open-pstack 压缩包没有可安装技能')
    const targetHashes = {}, targetBodies = {}, targetDescriptions = {}
    for (const name of targetNames) {
      const dir = path.join(targetRoot, name)
      targetHashes[name] = hashTree(dir)
      const text = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8')
      targetBodies[name] = skillBodyHash(text)
      targetDescriptions[name] = descriptionOf(text)
    }
    const built = buildStaging({
      store, pack, previousVersion, targetVersion: latest,
      targetRoot, targetNames, targetHashes, targetBodies, targetDescriptions,
    })
    const plan = {
      packageName: pack.packageName,
      previousVersion,
      toVersion: latest,
      preparedAt: nowIso(),
      targetSkills: targetNames,
      added: built.added,
      changed: built.changed,
      removed: built.removed,
      unchanged: built.unchanged,
      conflicts: built.conflicts,
      descriptionUpstreamChanged: built.descriptionUpstreamChanged,
      stagingDir: built.stagingRoot,
      summary: {
        added: built.added.length,
        changed: built.changed.length,
        removed: built.removed.length,
        conflicts: built.conflicts.length,
      },
    }
    const targetMeta = {
      toVersion: latest,
      names: targetNames,
      hashes: targetHashes,
      bodies: targetBodies,
      descriptions: targetDescriptions,
    }
    writeJsonAtomic(path.join(store.updateRoot, 'plan.json'), plan)
    writeJsonAtomic(path.join(store.updateRoot, 'target-meta.json'), targetMeta)
    if (built.conflicts.length > 0) {
      const msg = '发现 ' + built.conflicts.length + ' 个本地/上游冲突，已暂存但未应用，请检查 plan.json'
      patchUpdateSafe(store, { status: 'needs_attention', message: msg, finishedAt: nowIso(), planSummary: plan.summary }, id)
    } else {
      const msg = '已准备 open-pstack@' + previousVersion + ' → ' + latest + '：新增 ' + plan.summary.added +
        '、更新 ' + plan.summary.changed + '、删除 ' + plan.summary.removed + '；等待后台 agent 做 DSH 适配后应用'
      patchUpdateSafe(store, { status: 'prepared', message: msg, planSummary: plan.summary, finishedAt: null }, id)
    }
    return plan
  } catch (error) {
    patchUpdateSafe(store, { status: 'failed', message: '准备更新失败：' + (error?.message || String(error)), finishedAt: nowIso() }, id)
    throw error
  }
}

function readAdaptation(store, required) {
  const file = path.join(store.updateRoot, 'adaptation.json')
  if (!fs.existsSync(file)) {
    if (required) throw new Error('缺少 DSH 适配审查记录 adaptation.json；后台 agent 需先完成适配审查再 apply')
    return null
  }
  const data = readJson(file, null)
  if (!data || typeof data !== 'object' || data.reviewed !== true) {
    throw new Error('adaptation.json 无效：必须包含 reviewed: true')
  }
  return {
    reviewed: true,
    summary: String(data.summary || ''),
    editedFiles: Array.isArray(data.editedFiles) ? data.editedFiles.map(String) : [],
  }
}

/** Apply the prepared staging tree to the local skills root and record the new baseline. */
export function applyUpdate(store, options = {}) {
  const id = options.id || OPEN_PSTACK_ID
  let pack = store.getPack(id)
  if (!pack) throw new Error('open-pstack 来源记录不存在')
  const planFile = path.join(store.updateRoot, 'plan.json')
  const plan = readJson(planFile, null)
  if (!plan) throw new Error('没有可应用的更新计划，请先运行 prepare')
  if (Array.isArray(plan.conflicts) && plan.conflicts.length > 0) {
    throw new Error('更新计划存在未解决的本地/上游冲突，拒绝 apply')
  }
  const meta = readJson(path.join(store.updateRoot, 'target-meta.json'), null)
  if (!meta || !Array.isArray(meta.names)) throw new Error('更新元数据缺失，请重新运行 prepare')
  const hasChanges = (plan.added?.length || 0) + (plan.changed?.length || 0) + (plan.removed?.length || 0) > 0
  let adaptation = null
  try {
    adaptation = readAdaptation(store, hasChanges && options.requireAdaptation !== false)
  } catch (error) {
    patchUpdateSafe(store, { status: 'failed', message: error.message, finishedAt: nowIso() }, id)
    throw error
  }
  try {
    patchUpdateSafe(store, {
      status: 'applying',
      message: '正在应用 open-pstack@' + meta.toVersion + ' 更新…',
      finishedAt: null,
    }, id)
    const stagingRoot = path.join(store.updateRoot, 'staging')
    if (!fs.existsSync(stagingRoot)) throw new Error('暂存目录不存在，请重新运行 prepare')
    const toReplace = []
    for (const name of meta.names) {
      if (pack.excluded.includes(name)) continue
      const stageDir = path.join(stagingRoot, name)
      const localDir = path.join(pack.root, name)
      if (!fs.existsSync(path.join(stageDir, 'SKILL.md'))) throw new Error('暂存技能缺少 SKILL.md：' + name)
      const a = hashTree(localDir), b = hashTree(stageDir)
      if (JSON.stringify(a) !== JSON.stringify(b)) toReplace.push(name)
    }
    const rollbackRoot = path.join(store.updateRoot, 'rollback')
    fs.mkdirSync(rollbackRoot, { recursive: true })
    const done = []
    const removedMoved = []
    try {
      for (const name of toReplace) {
        const stageDir = path.join(stagingRoot, name)
        const targetDir = path.join(pack.root, name)
        const tmpDir = path.join(pack.root, '.smc-stage-' + name + '-' + crypto.randomUUID())
        copyDir(stageDir, tmpDir)
        let backupDir = null
        if (fs.existsSync(targetDir)) {
          backupDir = path.join(rollbackRoot, name)
          fs.mkdirSync(path.dirname(backupDir), { recursive: true })
          fs.renameSync(targetDir, backupDir)
        }
        try {
          fs.renameSync(tmpDir, targetDir)
        } catch (error) {
          try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
          if (backupDir && fs.existsSync(backupDir) && !fs.existsSync(targetDir)) fs.renameSync(backupDir, targetDir)
          throw error
        }
        done.push({ name, targetDir, backupDir })
      }
      const trashDir = options.trashDir || path.join(os.homedir(), '.Trash')
      for (const name of plan.removed || []) {
        if ((pack.excluded || []).includes(name)) continue
        const targetDir = path.join(pack.root, name)
        if (!fs.existsSync(targetDir)) continue
        const moved = moveSkillToTrash(
          { name, path: path.join(targetDir, 'SKILL.md'), source: 'user-agents' },
          { trashDir, allowedRoots: [pack.root] },
        )
        removedMoved.push({ name, moved })
      }
    } catch (error) {
      for (const d of [...done].reverse()) {
        try {
          if (d.backupDir && fs.existsSync(d.backupDir)) {
            if (fs.existsSync(d.targetDir)) fs.rmSync(d.targetDir, { recursive: true, force: true })
            fs.renameSync(d.backupDir, d.targetDir)
          } else if (!d.backupDir && fs.existsSync(d.targetDir)) {
            fs.rmSync(d.targetDir, { recursive: true, force: true })
          }
        } catch {}
      }
      for (const r of [...removedMoved].reverse()) {
        try { if (fs.existsSync(r.moved.to) && !fs.existsSync(r.moved.from)) fs.renameSync(r.moved.to, r.moved.from) } catch {}
      }
      throw error
    }
    const localFiles = {}, localBodyHashes = {}
    for (const name of meta.names) {
      const dir = path.join(pack.root, name)
      if (!fs.existsSync(path.join(dir, 'SKILL.md'))) continue
      localFiles[name] = hashTree(dir)
      localBodyHashes[name] = skillBodyHash(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'))
    }
    const removedNames = Array.from(new Set([...(plan.removed || []), ...removedMoved.map((r) => r.name)]))
    const overridesFile = path.join(store.dataDir || path.dirname(store.file), 'classification-overrides.json')
    if (removedNames.length > 0 && fs.existsSync(overridesFile)) {
      const overrides = readJson(overridesFile, null)
      if (overrides && typeof overrides === 'object' && !Array.isArray(overrides)) {
        let changed = false
        for (const name of removedNames) {
          if (Object.prototype.hasOwnProperty.call(overrides, name)) {
            delete overrides[name]
            changed = true
          }
        }
        if (changed) writeJsonAtomic(overridesFile, overrides)
      }
    }
    const finishedAt = nowIso()
    const message = 'open-pstack@' + plan.previousVersion + ' → ' + meta.toVersion + ' 已完成：更新 ' +
      (toReplace.length) + ' 个，新增 ' + (plan.added?.length || 0) + ' 个，删除 ' + removedMoved.length +
      ' 个' + (adaptation?.summary ? '；DSH 适配：' + adaptation.summary : '')
    const updated = store.patchPack(id, {
      installedVersion: meta.toVersion,
      latestVersion: meta.toVersion,
      lastCheckedAt: finishedAt,
      managedSkills: meta.names.slice(),
      excluded: [...(pack.excluded || OPEN_PSTACK_EXCLUDED)],
      baseFiles: meta.hashes,
      baseBodyHashes: meta.bodies,
      baseDescriptions: meta.descriptions,
      localFiles,
      localBodyHashes,
      lastUpdate: {
        status: 'completed',
        message,
        sessionId: pack.lastUpdate?.sessionId || null,
        startedAt: pack.lastUpdate?.startedAt || null,
        finishedAt,
        updatedAt: finishedAt,
        added: plan.added || [],
        changed: plan.changed || [],
        removed: removedMoved.map((r) => r.name),
        appliedSkills: toReplace,
        trash: removedMoved.map((r) => ({ name: r.name, to: r.moved.to })),
        adaptation,
      },
    })
    try { fs.rmSync(store.updateRoot, { recursive: true, force: true }) } catch {}
    return {
      ok: true,
      fromVersion: plan.previousVersion,
      toVersion: meta.toVersion,
      appliedSkills: toReplace,
      removed: removedMoved.map((r) => r.name),
      message,
      pack: store.stripLarge(updated),
    }
  } catch (error) {
    patchUpdateSafe(store, { status: 'failed', message: '应用更新失败：' + (error?.message || String(error)), finishedAt: nowIso() }, id)
    throw error
  }
}

export function readPlan(store) {
  return readJson(path.join(store.updateRoot, 'plan.json'), null)
}
