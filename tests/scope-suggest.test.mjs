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

test('a category nobody claims gets one fallback project instead of idling every skill', () => {
  // 「没有项目认领」等于「对所有项目隐藏」，整类技能会空置。兜底要保证只要证据够，
  // 每个分类至少有一个项目认领；证据太薄的分类宁可不兜底。
  const cats = [
    { id: 'strong', name: '强证据', keywords: ['alpha', 'beta'] },
    { id: 'weak', name: '弱证据', keywords: ['gamma', 'delta'] },
  ]
  // a 项目语料大，命中 strong；b 项目语料小（低于门槛）却命中 weak
  const big = 'alpha beta '.repeat(900)               // > 8000 字，只命中 strong
  const small = 'gamma delta '.repeat(200)            // < 8000 字，只命中 weak
  const files = {
    '/log/a': { cwd: '/p/a', tasks: big, counts: {} },
    '/log/b': { cwd: '/p/b', tasks: small, counts: {} },
    '/log/c': { cwd: '/p/c', tasks: 'other words '.repeat(400), counts: {} },
  }
  const cards = [
    { name: 's1', categoryId: 'strong', scope: {} },
    { name: 'w1', categoryId: 'weak', scope: {} },
  ]
  const r = suggestScopes({ units, cards, files, ownSkills: {}, categories: cats })
  const claimed = new Set(r.profiles.flatMap((p) => (p.claims || []).map((c) => c.categoryId)))
  assert.ok(claimed.has('strong'), '强证据分类有人认领')
  assert.equal(claimed.has('weak'), false, '证据太薄的分类不兜底')
  assert.deepEqual(r.fallback, [], '没有兜底条目')

  // 把小项目提到门槛以上：weak 就应当被兜底认领，且标在 fallback 里
  const enough = 'gamma delta '.repeat(900)
  const r2 = suggestScopes({
    units, cards, ownSkills: {}, categories: cats,
    files: { '/log/a': { cwd: '/p/a', tasks: big, counts: {} }, '/log/b': { cwd: '/p/b', tasks: enough, counts: {} } },
  })
  const claimed2 = new Set(r2.profiles.flatMap((p) => (p.claims || []).map((c) => c.categoryId)))
  assert.ok(claimed2.has('weak'), '够门槛的分类被兜底认领')
})

test('exposed claims match the claim table, not a differently sorted slice', () => {
  // 曾经按「重量」切片再与「覆盖率」认领表取交集，顺序不一致时交集只剩一条，
  // 页面拿到的预填比真实认领稀疏，白送出去一堆空置技能。
  const cats = [
    { id: 'x', name: 'X', keywords: ['xx', 'xxx'] },
    { id: 'y', name: 'Y', keywords: ['yy', 'yyy'] },
    { id: 'z', name: 'Z', keywords: ['zz', 'zzz'] },
  ]
  const corpus = 'xx xxx yy yyy zz zzz '.repeat(700)   // 三个分类都命中，语料够大
  const r = suggestScopes({
    units: [units[0]], cards: [{ name: 's', categoryId: 'x', scope: {} }],
    files: { '/log/a': { cwd: '/p/a', tasks: corpus, counts: {} } },
    ownSkills: {}, categories: cats,
  })
  const claims = r.profiles[0].claims
  assert.ok(Array.isArray(claims))
  // 认领表里出现过的分类，必须全部出现在暴露给页面的 claims 里
  const claimedIds = new Set(claims.map((c) => c.categoryId))
  for (const c of cats) {
    const inTable = (r.fallback || []).some((f) => f.categoryId === c.id) || claimedIds.has(c.id)
    if (inTable) assert.ok(claimedIds.has(c.id), '认领表里的分类不能在预填里丢掉：' + c.id)
  }
})
