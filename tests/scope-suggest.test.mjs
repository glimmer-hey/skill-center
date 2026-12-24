/**
 * The scope suggester only narrows a skill when something observable says so.
 * These tests pin the two properties that make it safe to press a button that
 * rewrites a lot of state: no evidence means no change, and the stored mode is
 * the cheapest one that expresses the decision.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { usageByProject, encodeVisibility, suggestScopes, MIN_CALLS } from '../lib/scope-suggest.js'

const units = [
  { root: '/p/a', name: 'a' },
  { root: '/p/b', name: 'b' },
  { root: '/p/c', name: 'c' },
]

test('usageByProject attributes a call to the project containing the session cwd', () => {
  const files = {
    '/log/1': { cwd: '/p/a/sub', counts: { tdd: 2 } },
    '/log/2': { cwd: '/p/a', counts: { how: 1 } },
    '/log/3': { cwd: '/p/b/x/y', counts: { tdd: 3 } },
    '/log/4': { cwd: '', counts: { tdd: 9 } },
    '/log/5': { cwd: '/elsewhere', counts: { tdd: 4 } },
  }
  const used = usageByProject(files, units)
  assert.deepEqual([...used.tdd].sort(), ['/p/a', '/p/b'], '子目录归到所属项目；无 cwd 与项目外的不计')
  assert.deepEqual([...used.how], ['/p/a'])
})

test('usageByProject prefers the nested unit when both would match', () => {
  const nested = [{ root: '/p/a' }, { root: '/p/a/deck' }]
  const used = usageByProject({ '/log/1': { cwd: '/p/a/deck/deep', counts: { tdd: 1 } } }, nested)
  assert.deepEqual([...used.tdd], ['/p/a/deck'], '更具体的项目根优先')
})

test('encodeVisibility picks the cheapest mode; ticking nothing means hidden everywhere', () => {
  const all = ['/p/a', '/p/b', '/p/c']
  assert.deepEqual(encodeVisibility(all, all), { mode: 'global', roots: [] }, '全可见就是不存限制')
  // 一个都不勾 = 哪里都不要。这必须表达成「对所有项目隐藏」，不能退回全局：
  // 把「没人需要」读成「所有项目都用得上」正好是反的。
  assert.deepEqual(encodeVisibility([], all), { mode: 'except', roots: all })
  assert.deepEqual(encodeVisibility(['/p/a'], all), { mode: 'scoped', roots: ['/p/a'] })
  assert.deepEqual(encodeVisibility(['/p/a', '/p/b'], all), { mode: 'except', roots: ['/p/c'] })
  assert.deepEqual(encodeVisibility(['/p/z'], all), { mode: 'except', roots: all }, '不属于任何单位的格子不算可见')
})

test('suggestScopes narrows on use, hides where the project ships its own copy, leaves the rest global', () => {
  const files = {
    '/log/1': { cwd: '/p/a/x', counts: { tdd: 2, how: 1 } },
    '/log/2': { cwd: '/p/b', counts: { tdd: 1, how: 1 } },
  }
  const g = { mode: 'global', roots: [] }
  const cards = [
    { name: 'tdd', scope: g }, { name: 'how', scope: g }, { name: 'ops-batch', scope: g }, { name: 'untouched', scope: g },
  ]
  const ownSkills = { '/p/b': ['how'] }
  const r = suggestScopes({ units, cards, files, ownSkills })

  const byName = Object.fromEntries(r.proposals.map((p) => [p.name, p]))
  assert.equal(byName.tdd.mode, 'except')
  assert.deepEqual(byName.tdd.roots, ['/p/c'], '在 2/3 的项目里用过 → 存成「除了第三个」')
  assert.deepEqual(byName.tdd.usedIn.sort(), ['/p/a', '/p/b'])

  // how 在 a、b 都调用过，但 b 自带同名版：b 必须从可见集合里剔除，只剩 a。
  assert.equal(byName.how.mode, 'scoped')
  assert.deepEqual(byName.how.roots, ['/p/a'])
  assert.deepEqual(byName.how.ownedBy, ['/p/b'])
  assert.ok(byName.how.reasons.includes('OWN_COPY'))

  assert.deepEqual(r.undecided.map((u) => u.name).sort(), ['ops-batch', 'untouched'], '未判定项单独列出')
  assert.ok(r.undecided.every((u) => ['NO_EVIDENCE', 'NO_CATEGORY', 'TOO_FEW_CALLS'].includes(u.reason)))
  assert.equal(byName.untouched, undefined, '没有依据的技能不出现在建议里，保持全局')
})

test('suggestScopes leaves a skill alone when it was only called once', () => {
  const files = { '/log/1': { cwd: '/p/a', counts: { once: 1 } } }
  const r = suggestScopes({ units, cards: [{ name: 'once', scope: { mode: 'global', roots: [] } }], files, ownSkills: {} })
  assert.equal(r.proposals.length, 0, '一次调用不算归属证据')
  assert.deepEqual(r.undecided, [{ name: 'once', reason: 'TOO_FEW_CALLS', calls: 1 }])
  assert.equal(MIN_CALLS, 2)
})

test('suggestScopes ignores skills this plugin cannot control', () => {
  const files = { '/log/1': { cwd: '/p/a', counts: { hostskill: 5, ours: 5 } } }
  const cards = [
    { name: 'hostskill', scope: null },                             // 宿主自带：改不动
    { name: 'ours', scope: { mode: 'global', roots: [] } },
  ]
  const r = suggestScopes({ units, cards, files, ownSkills: {} })
  assert.deepEqual(r.proposals.map((p) => p.name), ['ours'], '宿主技能不参与建议')
  assert.equal(r.skippedUncontrolled, 1)
  assert.ok(!r.undecided.some((u) => u.name === 'hostskill'), '也不该出现在无依据里')
})
