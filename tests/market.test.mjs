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
