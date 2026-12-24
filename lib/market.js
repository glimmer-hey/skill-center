/**
 * 技能市场：默认沿用 skills-management 的 ntd-resource 公开技能合集。
 * - 同步是显式按钮触发的 git 稀疏检出，不自动联网。
 * - 只有 market/skills 下的 SKILL.md 会被索引；安装只是复制，绝不执行里面任何内容。
 */

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'

import { replaceSkillDirAtomic } from './skill-create.js'
import { promisify } from 'node:util'

const execFileP = promisify(execFile)

export const MARKET_REPO = 'https://gitcode.com/weibaohui/ntd-resource.git'
export const MARKET_BRANCH = 'main'

// Every source is a repository whose root holds a `skills/` directory of
// `<name>/SKILL.md`. Sync is always an explicit button press; nothing runs.
export const MARKET_SOURCES = Object.freeze([
  {
    id: 'ntd-resource',
    name: 'ntd-resource 中文合集',
    repo: MARKET_REPO,
    branch: MARKET_BRANCH,
    dir: 'ntd-resource',
    license: '未标注',
    estSkills: '约 3.7k 个',
    estSize: '首次同步约 380 MB',
    fit: '中文为主、收录量最大，日常工具类技能最全；上游未声明许可，安装前建议先看内容。',
  },
  {
    id: 'scientific',
    name: 'K-Dense 科研技能库',
    repo: 'https://github.com/K-Dense-AI/scientific-agent-skills.git',
    branch: 'main',
    dir: 'scientific-agent-skills',
    license: 'MIT',
    estSkills: '约 177 个',
    estSize: '约 20 MB',
    fit: 'MIT 许可，科研与数据分析向，结构统一、质量稳定；主题偏窄，通用办公用不上。',
  },
  {
    id: 'marketing',
    name: 'marketingskills 营销库',
    repo: 'https://github.com/coreyhaines31/marketingskills.git',
    branch: 'main',
    dir: 'marketingskills',
    license: 'MIT',
    estSkills: '约 53 个',
    estSize: '约 5 MB',
    fit: 'MIT 许可，营销、文案、SEO、增长向；适合内容与推广工作，技术类技能少。',
  },
  {
    id: 'agentic-awesome',
    name: 'agentic-awesome 大合集',
    repo: 'https://github.com/sickn33/agentic-awesome-skills.git',
    branch: 'main',
    dir: 'agentic-awesome-skills',
    license: 'MIT',
    estSkills: '约 3.2k 个起（上游目录清单被截断，实际更多）',
    estSize: '约 89 MB 起',
    fit: 'MIT 许可，数千个技能，覆盖面最广；同名与低质量条目也最多，筛选成本高。',
  },
])

// The first source keeps the historical file names so an existing index still
// loads without re-cloning.
const SOURCE_BY_ID = new Map(MARKET_SOURCES.map((x) => [x.id, x]))
export function marketSource(id) {
  return SOURCE_BY_ID.get(String(id ?? '')) || MARKET_SOURCES[0]
}
const MAX_INDEX_FILES = 20000

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

function parseSimpleFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)(?=\r?\n|$)/.exec(text)
  if (!m) return {}
  const out = {}
  for (const line of m[1].split(/\r?\n/)) {
    const mm = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line)
    if (!mm) continue
    let v = mm[2].trim()
    if (v === '>-' || v === '|' || v === '>' || v === '|') v = ''
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
    out[mm[1]] = v
  }
  return out
}

function walkSkillFiles(root) {
  const out = []
  if (!fs.existsSync(root)) return out
  const stack = [root]
  while (stack.length && out.length < MAX_INDEX_FILES) {
    const dir = stack.pop()
    let entries
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const e of entries) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) stack.push(p)
      else if (e.isFile() && e.name === 'SKILL.md') out.push(p)
    }
  }
  return out
}

export function createMarket({ dataDir, harnessHome, userSkillsRoot = null }) {
  function filesOf(source) {
    const legacy = source.id === MARKET_SOURCES[0].id
    return {
      repoDir: path.join(dataDir, 'market', source.dir),
      indexFile: path.join(dataDir, legacy ? 'market-index.json' : `market-${source.id}-index.json`),
      stateFile: path.join(dataDir, legacy ? 'market-state.json' : `market-${source.id}-state.json`),
    }
  }

  function statusOf(source) {
    const { indexFile, stateFile } = filesOf(source)
    const st = readJson(stateFile, {})
    const idx = readJson(indexFile, null)
    return {
      id: source.id,
      name: source.name,
      repo: source.repo,
      branch: source.branch,
      license: source.license,
      estSkills: source.estSkills,
      estSize: source.estSize,
      fit: source.fit,
      synced: Array.isArray(idx?.items),
      count: idx?.count ?? 0,
      lastSyncAt: st.lastSyncAt ?? null,
      lastError: st.lastError ?? null,
      ok: st.ok ?? null,
    }
  }

  function getStatus() {
    return { sources: MARKET_SOURCES.map(statusOf) }
  }

  function buildIndex(source) {
    const { repoDir, indexFile } = filesOf(source)
    const root = path.join(repoDir, 'skills')
    const files = walkSkillFiles(root)
    const items = []
    for (const file of files) {
      let text = ''
      try { text = fs.readFileSync(file, 'utf8') } catch { continue }
      const fm = parseSimpleFrontmatter(text)
      const name = fm.name || path.basename(path.dirname(file))
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) continue
      const dir = path.relative(repoDir, path.dirname(file)).split(path.sep).join('/')
      let size = 0
      try { size = fs.statSync(file).size } catch {}
      items.push({ name, description: String(fm.description ?? '').slice(0, 1200), dir, size })
    }
    items.sort((a, b) => a.name.localeCompare(b.name))
    const payload = { generatedAt: new Date().toISOString(), count: items.length, items }
    fs.mkdirSync(dataDir, { recursive: true })
    const tmp = indexFile + '.tmp-' + process.pid
    fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8')
    fs.renameSync(tmp, indexFile)
    return payload
  }

  async function sync(sourceId) {
    const source = marketSource(sourceId)
    const { repoDir, indexFile, stateFile } = filesOf(source)
    const before = statusOf(source)
    try {
      fs.mkdirSync(path.join(dataDir, 'market'), { recursive: true })
      const hasRepo = fs.existsSync(path.join(repoDir, '.git'))
      if (!hasRepo) {
        try { fs.rmSync(repoDir, { recursive: true, force: true }) } catch {}
        await execFileP('git', ['clone', '--depth', '1', '--filter=blob:none', '--sparse', '-b', source.branch, source.repo, repoDir], { timeout: 300000, maxBuffer: 16 * 1024 * 1024 })
        await execFileP('git', ['-C', repoDir, 'sparse-checkout', 'set', '--cone', 'skills'], { timeout: 60000, maxBuffer: 4 * 1024 * 1024 })
      } else {
        await execFileP('git', ['-C', repoDir, 'fetch', '--depth', '1', 'origin', source.branch], { timeout: 180000, maxBuffer: 16 * 1024 * 1024 })
        await execFileP('git', ['-C', repoDir, 'reset', '--hard', 'FETCH_HEAD'], { timeout: 60000, maxBuffer: 4 * 1024 * 1024 })
      }
      const payload = buildIndex(source)
      fs.writeFileSync(stateFile, JSON.stringify({ lastSyncAt: new Date().toISOString(), count: payload.count, ok: true, lastError: null }), 'utf8')
      return { ok: true, source: source.id, count: payload.count, lastSyncAt: payload.generatedAt }
    } catch (error) {
      const msg = String(error?.stderr || error?.message || error).slice(0, 1000)
      fs.mkdirSync(dataDir, { recursive: true })
      fs.writeFileSync(stateFile, JSON.stringify({ lastSyncAt: before.lastSyncAt, count: before.count, ok: false, lastError: msg }), 'utf8')
      return { ok: false, error: msg }
    }
  }

  function list(sourceId, query = '', page = 1, size = 30) {
    const source = marketSource(sourceId)
    const { indexFile } = filesOf(source)
    const idx = readJson(indexFile, null)
    if (!Array.isArray(idx?.items)) return { source: source.id, total: 0, page: 1, size, items: [] }
    const q = String(query ?? '').trim().toLowerCase()
    let items = idx.items
    if (q) items = items.filter((x) => `${x.name} ${x.description ?? ''}`.toLowerCase().includes(q))
    const pg = Math.max(1, Math.floor(Number(page) || 1))
    const sz = Math.min(1000, Math.max(1, Math.floor(Number(size) || 30)))
    return { source: source.id, total: items.length, page: pg, size: sz, items: items.slice((pg - 1) * sz, pg * sz) }
  }

  async function install(name, sourceId) {
    const source = marketSource(sourceId)
    const { repoDir, indexFile } = filesOf(source)
    const clean = String(name ?? '')
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(clean)) return { ok: false, code: 'INVALID', message: '不是合法的技能名' }
    const idx = readJson(indexFile, null)
    const item = idx?.items?.find((x) => x.name === clean)
    if (!item) return { ok: false, code: 'NOT_FOUND', message: '市场索引里没有这个技能' }
    const base = path.resolve(repoDir, 'skills')
    const src = path.resolve(repoDir, item.dir || '')
    if (!(src === base || src.startsWith(base + path.sep))) return { ok: false, code: 'INVALID', message: '索引路径越界' }
    let real, baseReal
    try { real = fs.realpathSync(src); baseReal = fs.realpathSync(base) } catch { return { ok: false, code: 'NOT_FOUND', message: '市场缓存缺少该技能文件，请先同步市场' } }
    if (!(real === baseReal || real.startsWith(baseReal + path.sep))) return { ok: false, code: 'INVALID', message: '技能目录越界' }

    // One landing zone for every install path: the user skills root the host scans.
    const destRoot = userSkillsRoot || path.join(os.homedir(), '.agents', 'skills')
    const dest = path.join(destRoot, clean)
    if (fs.existsSync(dest)) return { ok: false, code: 'EXISTS', message: '同名技能已存在于用户技能库，未覆盖' }
    await fs.promises.mkdir(destRoot, { recursive: true })
    try {
      await fs.promises.cp(real, dest, { recursive: true, force: false, errorOnExist: true, dereference: false })
    } catch (error) {
      try { await fs.promises.rm(dest, { recursive: true, force: true }) } catch {}
      return { ok: false, code: 'COPY_FAILED', message: String(error?.message ?? error) }
    }
    return { ok: true, name: clean, dest }
  }

  async function clear(sourceId) {
    const source = marketSource(sourceId)
    const { repoDir, indexFile, stateFile } = filesOf(source)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const trash = path.join(os.homedir(), '.Trash')
    const moved = []
    try {
      if (fs.existsSync(repoDir)) {
        await fs.promises.mkdir(trash, { recursive: true })
        const target = path.join(trash, `skill-center-market-${source.id}-${stamp}`)
        await fs.promises.rename(repoDir, target)
        moved.push(target)
      }
    } catch (error) {
      return { ok: false, error: '缓存目录移动失败：' + String(error?.message ?? error) }
    }
    for (const file of [indexFile, stateFile]) {
      try { if (fs.existsSync(file)) fs.rmSync(file, { force: true }) } catch {}
    }
    return { ok: true, source: source.id, moved }
  }

  async function update(name, sourceId) {
    const source = marketSource(sourceId)
    const { repoDir, indexFile } = filesOf(source)
    const clean = String(name ?? '')
    if (!SKILL_NAME_RE.test(clean)) return { ok: false, code: 'INVALID', message: '不是合法的技能名' }
    const idx = readJson(indexFile, null)
    const item = idx?.items?.find((x) => x.name === clean)
    if (!item) return { ok: false, code: 'NOT_FOUND', message: '市场索引里没有这个技能' }
    const base = path.resolve(repoDir, 'skills')
    const src = path.resolve(repoDir, item.dir || '')
    if (!(src === base || src.startsWith(base + path.sep))) return { ok: false, code: 'INVALID', message: '索引路径越界' }
    if (!fs.existsSync(src)) return { ok: false, code: 'NO_CACHE', message: '市场缓存缺少该技能，请先同步这个来源' }
    const destRoot = userSkillsRoot || path.join(os.homedir(), '.agents', 'skills')
    const dest = path.join(destRoot, clean)
    if (!fs.existsSync(dest)) return { ok: false, code: 'NOT_INSTALLED', message: '本机没有安装这个技能' }
    try {
      const r = replaceSkillDirAtomic(src, dest, { backupDir: path.join(dataDir, 'trash') })
      return { ok: true, name: clean, backup: r.backup }
    } catch (error) {
      return { ok: false, code: 'UPDATE_FAILED', message: String(error?.message ?? error) }
    }
  }

  /**
   * Read back what the market still holds for skills installed from it.
   *
   * The index carries no version field, so "is mine older" can only be answered
   * by content: compare the installed SKILL.md against the copy in the market
   * cache. That is also the honest answer — a skill can be edited locally after
   * installing, and then it is not "outdated", it is "different".
   */
  function audit(installs) {
    const rows = []
    const root = userSkillsRoot || path.join(os.homedir(), '.agents', 'skills')
    const bySource = new Map(MARKET_SOURCES.map((s) => [s.id, []]))
    for (const [name, record] of Object.entries(installs && typeof installs === 'object' ? installs : {})) {
      if (!record || record.kind !== 'market') continue
      const source = SOURCE_BY_ID.get(String(record.source ?? '')) || MARKET_SOURCES[0]
      bySource.get(source.id).push({ name, record })
    }
    for (const source of MARKET_SOURCES) {
      const entries = bySource.get(source.id)
      if (entries.length === 0) continue
      const { repoDir, indexFile } = filesOf(source)
      const idx = readJson(indexFile, null)
      const indexed = Array.isArray(idx?.items) ? idx.items : null
      for (const { name, record } of entries) {
        const localFile = path.join(root, name, 'SKILL.md')
        const local = digestOf(localFile)
        const item = indexed ? indexed.find((x) => x.name === name) : null
        let status = 'update-available'
        if (local === '') status = 'local-missing'
        else if (indexed === null) status = 'no-index'
        else if (!item) status = 'unpublished'
        else if (digestOf(path.join(repoDir, item.dir || '', 'SKILL.md')) === local) status = 'up-to-date'
        rows.push({
          name,
          source: source.id,
          sourceName: source.name,
          status,
          installedAt: record.installedAt || null,
          marketDir: item ? item.dir || '' : '',
          localPath: local === '' ? '' : localFile,
        })
      }
    }
    rows.sort((a, b) => a.name.localeCompare(b.name))
    return rows
  }

  return { getStatus, sync, list, install, update, clear, audit }
}

/** sha1 of a file, or '' when it cannot be read. */
function digestOf(file) {
  try { return createHash('sha1').update(fs.readFileSync(file)).digest('hex') } catch { return '' }
}
