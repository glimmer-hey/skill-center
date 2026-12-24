/**
 * The two layers of 项目隔离: the table decides for a whole category, a pin
 * decides for one skill and survives every later rescan.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { decideScopes, encodeVisibility } from '../lib/scope-suggest.js'
import { scopeOf, setScope, scopeIsManual, createStateStore } from '../lib/state.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const UNITS = [
  { root: '/w/alpha', name: 'alpha' },
  { root: '/w/beta', name: 'beta' },
  { root: '/w/gamma', name: 'gamma' },
]

const card = (name, categoryId, extra = {}) => ({
  name, categoryId, categoryName: categoryId, scope: { mode: 'global', roots: [] }, ...extra,
})

const skills = [
  card('writer', 'docs'),
  card('builder', 'eng'),
  card('lonely', 'nobody-claims-this'),
  card('foreign', 'eng'),
]

test('a skill follows its category: visible where the column is ticked', () => {
  const { decisions, stats } = decideScopes({
    units: UNITS,
    cards: skills,
    claims: { '/w/alpha': ['docs'], '/w/beta': ['docs', 'eng'] },
    stored: {},
  })
  const byName = new Map(decisions.map((d) => [d.name, d]))
  // docs 被三个里的两个认领：藏起来的那一个比列出来的两个短，于是写成黑名单
  assert.deepEqual(byName.get('writer').roots, ['/w/gamma'])
  assert.equal(byName.get('writer').mode, 'except')
  assert.equal(byName.get('builder').mode, 'scoped')
  assert.deepEqual(byName.get('builder').roots, ['/w/beta'])
  // 没人认领 = 用户把这个分类的勾全取消了 = 哪里都不要。表达成对所有项目隐藏，
  // 而不是退回全局（那会把取消的分类重新发给每个项目）。
  assert.equal(byName.get('lonely').mode, 'except')
  assert.deepEqual(byName.get('lonely').roots, ['/w/alpha', '/w/beta', '/w/gamma'])
  assert.equal(byName.get('lonely').source, 'unclaimed')
  assert.equal(stats.changed, 4, '四条都要写，其中一条是「对所有项目隐藏」')
  assert.equal(stats.limited, 4)
})

test('a project that ships its own copy never gets the plugin copy', () => {
  const { decisions } = decideScopes({
    units: UNITS,
    cards: skills,
    claims: { '/w/alpha': ['eng'], '/w/beta': ['eng'] },
    ownSkills: { '/w/alpha': ['foreign'] },
  })
  const foreign = decisions.find((d) => d.name === 'foreign')
  assert.deepEqual(foreign.ownedBy, ['/w/alpha'])
  assert.deepEqual(foreign.roots, ['/w/beta'], '自带同名技能的项目要从白名单里剔掉')
})

test('a pin wins over the table, and stays pinned afterwards', () => {
  const base = { units: UNITS, cards: skills, claims: { '/w/alpha': ['docs'], '/w/beta': ['docs'] } }
  const pinned = decideScopes({ ...base, overrides: { writer: { mode: 'global', roots: [] } } })
  const writer = pinned.decisions.find((d) => d.name === 'writer')
  assert.equal(writer.mode, 'global')
  assert.equal(writer.manual, true)
  assert.equal(writer.source, 'manual')

  // 换一张表再算：别的技能跟着变，被钉住的不动
  const next = decideScopes({ ...base, claims: { '/w/gamma': ['docs', 'eng'] }, overrides: { writer: { mode: 'global', roots: [] } } })
  assert.equal(next.decisions.find((d) => d.name === 'writer').mode, 'global')
  assert.deepEqual(next.decisions.find((d) => d.name === 'builder').roots, ['/w/gamma'])
})

test('a stored value that already matches is not counted as a change', () => {
  const { decisions, stats } = decideScopes({
    units: UNITS,
    cards: [card('writer', 'docs')],
    claims: { '/w/alpha': ['docs'] },
    stored: { writer: { mode: 'scoped', roots: ['/w/alpha'] } },
  })
  assert.equal(decisions[0].changed, false)
  assert.equal(stats.changed, 0)
})

test('skills owned by another provider are left out entirely', () => {
  const { decisions, stats } = decideScopes({
    units: UNITS,
    cards: [card('third-party', 'docs', { scope: null })],
    claims: { '/w/alpha': ['docs'] },
  })
  assert.equal(decisions.length, 0)
  assert.equal(stats.skills, 0)
})

test('encodeVisibility picks the shorter way to say the same thing', () => {
  const all = ['/w/a', '/w/b', '/w/c']
  assert.deepEqual(encodeVisibility(all, all), { mode: 'global', roots: [] })
  assert.deepEqual(encodeVisibility(['/w/a', '/w/b'], all), { mode: 'except', roots: ['/w/c'] })
  assert.deepEqual(encodeVisibility(['/w/a'], all), { mode: 'scoped', roots: ['/w/a'] })
})

test('the manual flag lives in state and survives a save, but never widens a scope', () => {
  const state = {}
  setScope(state, 'demo', { mode: 'scoped', roots: ['/w/one'] })
  assert.equal(scopeIsManual(state, 'demo'), false, '普通写入不算手改')

  setScope(state, 'demo', { mode: 'scoped', roots: ['/w/one'], manual: true })
  assert.equal(scopeIsManual(state, 'demo'), true)
  assert.deepEqual(scopeOf(state, 'demo'), { mode: 'scoped', roots: ['/w/one'] }, '解析结果不变，别的调用方不受影响')

  // 不传 manual 时保留原标记，免得一次批量写入把手改降级成自动
  setScope(state, 'demo', { mode: 'except', roots: ['/w/two'] })
  assert.equal(scopeIsManual(state, 'demo'), true)

  // 显式传 false 才清掉
  setScope(state, 'demo', { mode: 'except', roots: ['/w/two'], manual: false })
  assert.equal(scopeIsManual(state, 'demo'), false)

  // 收回范围（= 全局）会把整条删掉，标记也跟着走
  setScope(state, 'demo', { mode: 'global', roots: [] })
  assert.equal(state.scopes.demo, undefined)
  assert.equal(scopeIsManual(state, 'demo'), false)
})

test('the manual flag survives the on-disk round trip', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smc-scope-'))
  try {
    const store = createStateStore(dir)
    const state = store.load()
    setScope(state, 'kept', { mode: 'scoped', roots: ['/w/one'], manual: true })
    setScope(state, 'plain', { mode: 'scoped', roots: ['/w/one'] })
    store.save(state)

    const back = store.load()
    assert.equal(scopeIsManual(back, 'kept'), true)
    assert.equal(scopeIsManual(back, 'plain'), false)
    assert.deepEqual(scopeOf(back, 'kept'), { mode: 'scoped', roots: ['/w/one'] })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('ticking nothing twice never flips back to "visible everywhere"', () => {
  const cards = [card('orphan', 'nobody')]
  const first = decideScopes({ units: UNITS, cards, claims: {}, stored: {} })
  assert.equal(first.decisions[0].mode, 'except')
  // 写盘后用同一份表再算一次：结果稳定，不会因为「已经有范围了」而反转
  const stored = { orphan: { mode: first.decisions[0].mode, roots: first.decisions[0].roots } }
  const second = decideScopes({ units: UNITS, cards, claims: {}, stored })
  assert.equal(second.decisions[0].mode, 'except')
  assert.deepEqual(second.decisions[0].roots, first.decisions[0].roots)
  assert.equal(second.decisions[0].changed, false, '第二次不该再算改动')
})
