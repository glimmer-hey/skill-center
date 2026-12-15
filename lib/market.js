/**
 * 技能市场：默认沿用 skills-management 的 ntd-resource 公开技能合集。
 * - 同步是显式按钮触发的 git 稀疏检出，不自动联网。
 * - 只有 market/skills 下的 SKILL.md 会被索引；安装只是复制，绝不执行里面任何内容。
 */

import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileP = promisify(execFile)

export const MARKET_REPO = 'https://gitcode.com/weibaohui/ntd-resource.git'
export const MARKET_BRANCH = 'main'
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

export function createMarket({ dataDir, harnessHome, repoUrl = MARKET_REPO, branch = MARKET_BRANCH }) {
  const repoDir = path.join(dataDir, 'market', 'ntd-resource')
  const indexFile = path.join(dataDir, 'market-index.json')
  const stateFile = path.join(dataDir, 'market-state.json')

  function getStatus() {
    const st = readJson(stateFile, {})
    const idx = readJson(indexFile, null)
    return {
      synced: Array.isArray(idx?.items),
      count: idx?.count ?? 0,
      lastSyncAt: st.lastSyncAt ?? null,
      lastError: st.lastError ?? null,
      ok: st.ok ?? null,
      repo: repoUrl,
      branch,
    }
  }

  function buildIndex() {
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

  async function sync() {
    const before = getStatus()
    try {
      fs.mkdirSync(path.join(dataDir, 'market'), { recursive: true })
      const hasRepo = fs.existsSync(path.join(repoDir, '.git'))
      if (!hasRepo) {
        try { fs.rmSync(repoDir, { recursive: true, force: true }) } catch {}
        await execFileP('git', ['clone', '--depth', '1', '--filter=blob:none', '--sparse', '-b', branch, repoUrl, repoDir], { timeout: 180000, maxBuffer: 16 * 1024 * 1024 })
        await execFileP('git', ['-C', repoDir, 'sparse-checkout', 'set', '--cone', 'skills'], { timeout: 60000, maxBuffer: 4 * 1024 * 1024 })
      } else {
        await execFileP('git', ['-C', repoDir, 'fetch', '--depth', '1', 'origin', branch], { timeout: 180000, maxBuffer: 16 * 1024 * 1024 })
        await execFileP('git', ['-C', repoDir, 'reset', '--hard', 'FETCH_HEAD'], { timeout: 60000, maxBuffer: 4 * 1024 * 1024 })
      }
      const payload = buildIndex()
      fs.writeFileSync(stateFile, JSON.stringify({ lastSyncAt: new Date().toISOString(), count: payload.count, ok: true, lastError: null }), 'utf8')
      return { ok: true, count: payload.count, lastSyncAt: payload.generatedAt }
    } catch (error) {
      const msg = String(error?.stderr || error?.message || error).slice(0, 1000)
      fs.mkdirSync(dataDir, { recursive: true })
      fs.writeFileSync(stateFile, JSON.stringify({ lastSyncAt: before.lastSyncAt, count: before.count, ok: false, lastError: msg }), 'utf8')
      return { ok: false, error: msg }
    }
  }

  function list(query = '', page = 1, size = 30) {
    const idx = readJson(indexFile, null)
    if (!Array.isArray(idx?.items)) return { total: 0, page: 1, size, items: [] }
    const q = String(query ?? '').trim().toLowerCase()
    let items = idx.items
    if (q) items = items.filter((x) => `${x.name} ${x.description ?? ''}`.toLowerCase().includes(q))
    const pg = Math.max(1, Math.floor(Number(page) || 1))
    const sz = Math.min(100, Math.max(1, Math.floor(Number(size) || 30)))
    return { total: items.length, page: pg, size: sz, items: items.slice((pg - 1) * sz, pg * sz) }
  }

  async function install(name) {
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

    const destRoot = path.join(harnessHome, 'skills')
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

  return { getStatus, sync, list, install, repoDir, indexFile, stateFile }
}
