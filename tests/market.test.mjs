import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createMarket, MARKET_SOURCES } from '../lib/market.js'

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'smc-market-')) }

test('market list/read/install copies from a cached index without overwriting', async () => {
  const dataDir = tmpdir()
  const harnessHome = tmpdir()
  // Installs must land in the host's user skills root; keep the test off the real one.
  const userSkillsRoot = path.join(tmpdir(), 'skills')
  const market = createMarket({ dataDir, harnessHome, userSkillsRoot })
  const source = MARKET_SOURCES[0]
  const repoDir = path.join(dataDir, 'market', source.dir)
  const srcDir = path.join(repoDir, 'skills', 'demo-one')
  fs.mkdirSync(srcDir, { recursive: true })
  fs.writeFileSync(path.join(srcDir, 'SKILL.md'), '---\nname: demo-one\ndescription: 演示市场技能\n---\nhello\n')
  fs.writeFileSync(path.join(dataDir, 'market-index.json'), JSON.stringify({ count: 1, items: [{ name: 'demo-one', description: '演示市场技能', dir: 'skills/demo-one', size: 1 }] }))

  const list = market.list(source.id, '演示', 1, 30)
  assert.equal(list.total, 1)
  assert.equal(list.items[0].name, 'demo-one')

  const r = await market.install('demo-one', source.id)
  assert.equal(r.ok, true)
  assert.ok(fs.existsSync(path.join(userSkillsRoot, 'demo-one', 'SKILL.md')))
  const r2 = await market.install('demo-one', source.id)
  assert.equal(r2.ok, false)
  assert.equal(r2.code, 'EXISTS')

  assert.equal(market.getStatus().sources.length, 4)
  const st = market.getStatus()
  assert.ok(st.sources.every((x) => typeof x.fit === 'string' && x.fit.length > 0))
  assert.ok(st.sources.every((x) => typeof x.estSkills === 'string' && x.estSkills.length > 0))
  assert.ok(st.sources.every((x) => typeof x.estSize === 'string' && x.estSize.length > 0))
  const cleared = await market.clear(source.id)
  assert.equal(cleared.ok, true)
  assert.ok(!fs.existsSync(repoDir))
  assert.equal(market.getStatus().sources[0].synced, false)

  fs.rmSync(dataDir, { recursive: true, force: true })
  fs.rmSync(harnessHome, { recursive: true, force: true })
})

test('market audit reads back installed skills without touching them', async () => {
  const dataDir = tmpdir()
  const userSkillsRoot = path.join(tmpdir(), 'skills')
  const market = createMarket({ dataDir, harnessHome: tmpdir(), userSkillsRoot })
  const source = MARKET_SOURCES[0]
  const repoDir = path.join(dataDir, 'market', source.dir)
  const same = '---\nname: same\ndescription: 一样\n---\nbody\n'
  const newer = '---\nname: newer\ndescription: 市场已更新\n---\nbody v2\n'
  for (const [name, text] of [['same', same], ['newer', newer], ['dropped', same], ['edited', same]]) {
    fs.mkdirSync(path.join(repoDir, 'skills', name), { recursive: true })
    fs.writeFileSync(path.join(repoDir, 'skills', name, 'SKILL.md'), text)
  }
  // `dropped` is installed but has been removed from the market listing.
  fs.writeFileSync(path.join(dataDir, 'market-index.json'), JSON.stringify({
    count: 3,
    items: [
      { name: 'same', dir: 'skills/same' },
      { name: 'newer', dir: 'skills/newer' },
      { name: 'edited', dir: 'skills/edited' },
    ],
  }))
  const put = (name, text) => {
    fs.mkdirSync(path.join(userSkillsRoot, name), { recursive: true })
    fs.writeFileSync(path.join(userSkillsRoot, name, 'SKILL.md'), text)
  }
  put('same', same)
  put('newer', '---\nname: newer\ndescription: 旧版\n---\nbody v1\n')
  put('dropped', same)
  put('edited', '---\nname: edited\ndescription: 我自己改过\n---\nbody\n')

  const installs = {
    same: { kind: 'market', source: source.id },
    newer: { kind: 'market', source: source.id },
    dropped: { kind: 'market', source: source.id },
    edited: { kind: 'market', source: source.id },
    gone: { kind: 'market', source: source.id },
    handmade: { kind: 'local', source: '新建' },
  }
  const rows = market.audit(installs)
  const byName = Object.fromEntries(rows.map((r) => [r.name, r.status]))
  assert.equal(byName.same, 'up-to-date')
  assert.equal(byName.newer, 'update-available', '内容不同就是有更新')
  assert.equal(byName.edited, 'update-available', '本地改过也算不同，由用户判断')
  assert.equal(byName.dropped, 'unpublished', '市场已不再收录')
  assert.equal(byName.gone, 'local-missing', '装过但本地已经没了')
  assert.equal(byName.handmade, undefined, '不是市场装的，不参与回读')

  // Nothing is written: the files are exactly as they were.
  assert.equal(fs.readFileSync(path.join(userSkillsRoot, 'newer', 'SKILL.md'), 'utf8').includes('旧版'), true)

  const noIndex = createMarket({ dataDir: tmpdir(), harnessHome: tmpdir(), userSkillsRoot })
  assert.equal(noIndex.audit(installs)[0].status, 'no-index', '没同步过就明说，不猜')
})
