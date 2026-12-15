import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createMarket } from '../lib/market.js'

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'smc-market-')) }

test('market list/read/install copies from a cached index without overwriting', async () => {
  const dataDir = tmpdir()
  const harnessHome = tmpdir()
  const market = createMarket({ dataDir, harnessHome })
  const srcDir = path.join(market.repoDir, 'skills', 'demo-one')
  fs.mkdirSync(srcDir, { recursive: true })
  fs.writeFileSync(path.join(srcDir, 'SKILL.md'), '---\nname: demo-one\ndescription: 演示市场技能\n---\nhello\n')
  fs.writeFileSync(market.indexFile, JSON.stringify({ count: 1, items: [{ name: 'demo-one', description: '演示市场技能', dir: 'skills/demo-one', size: 1 }] }))

  const list = market.list('演示', 1, 30)
  assert.equal(list.total, 1)
  assert.equal(list.items[0].name, 'demo-one')

  const r = await market.install('demo-one')
  assert.equal(r.ok, true)
  assert.ok(fs.existsSync(path.join(harnessHome, 'skills', 'demo-one', 'SKILL.md')))
  const r2 = await market.install('demo-one')
  assert.equal(r2.ok, false)
  assert.equal(r2.code, 'EXISTS')

  fs.rmSync(dataDir, { recursive: true, force: true })
  fs.rmSync(harnessHome, { recursive: true, force: true })
})
