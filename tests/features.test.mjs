import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'

import { createStateStore, reconcileSkills, STATE_VERSION } from '../lib/state.js'
import { moveSkillToTrash, SkillTrashError } from '../lib/trash.js'
import { createRoutes, ROUTE_PREFIX } from '../lib/routes.js'
import { readInvocationFlags } from '../lib/frontmatter.js'
import { provenanceOf, sceneCategoryFor, sourceGroupFor, buildSourceIndex, switchSummary, SOURCE_LEVEL1, DEFAULT_CATEGORIES, classify } from '../lib/categories.js'
import vm from 'node:vm'

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'smc-feature-')) }

test('legacy state migrates to the built-in 10 classes with automatic assignments only', () => {
  const dir = tmpdir()
  const legacy = {
    version: 1,
    categories: [
      { id: 'quality', name: '质量验证', order: 20, keywords: ['测试'] },
      { id: 'cat-custom', name: '我的分类', order: 90, keywords: ['自定义词'] },
      { id: 'other', name: '其他', order: 80, keywords: [] },
    ],
    assignments: {
      a: { categoryId: 'quality', mode: 'auto' },
      b: { categoryId: 'cat-custom', mode: 'manual' },
      c: { categoryId: 'quality', mode: 'manual' },
    },
    known: ['a', 'b', 'c'], newly: {}, bootstrapped: true,
  }
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(legacy))
  const state = createStateStore(dir).load()
  assert.equal(state.version, STATE_VERSION)
  // 分类只走自动：用户自建分类被丢弃，只剩内置 10 类
  assert.equal(state.categories.length, DEFAULT_CATEGORIES.length)
  assert.equal(state.categories.some((c) => c.id === 'cat-custom'), false)
  assert.ok(state.categories.some((c) => c.id === 'code'))
  // 迁移后不留任何归属，下一次 reconcile 全部按自动重算
  assert.deepEqual(state.assignments, {})
  reconcileSkills(state, [
    { name: 'a', description: '写一个测试用例并验证行为' },
    { name: 'b', description: '自定义词' },
  ])
  assert.equal(state.assignments.a.mode, 'auto')
  assert.equal(state.assignments.b.mode, 'auto')
  const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'))
  assert.equal(onDisk.version, STATE_VERSION)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('moveSkillToTrash moves the whole skill folder and refuses read-only or unsafe roots', () => {
  const root = tmpdir()
  const trash = tmpdir()
  const dir = path.join(root, 'skills', 'demo-skill')
  fs.mkdirSync(path.join(dir, 'references'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: demo-skill\n---\nbody\n')
  fs.writeFileSync(path.join(dir, 'references', 'x.md'), 'resource')
  const r = moveSkillToTrash({ name: 'demo-skill', path: path.join(dir, 'SKILL.md'), source: 'user-agents' }, { trashDir: trash, allowedRoots: [path.join(root, 'skills')] })
  assert.equal(r.ok, true)
  assert.equal(fs.existsSync(dir), false)
  assert.ok(fs.existsSync(path.join(r.to, 'SKILL.md')))
  assert.ok(fs.existsSync(path.join(r.to, 'references', 'x.md')))
  assert.throws(() => moveSkillToTrash({ name: 'x', path: path.join(dir, 'SKILL.md'), source: 'bundled' }, { trashDir: trash, allowedRoots: [path.join(root, 'skills')] }), (e) => e instanceof SkillTrashError && e.code === 'READ_ONLY')
  const outside = path.join(tmpdir(), 'evil', 'SKILL.md')
  fs.mkdirSync(path.dirname(outside), { recursive: true })
  fs.writeFileSync(outside, 'x')
  assert.throws(() => moveSkillToTrash({ name: 'evil', path: outside, source: 'user-agents' }, { trashDir: trash, allowedRoots: [path.join(root, 'skills')] }), (e) => e instanceof SkillTrashError && e.code === 'UNSAFE_ROOT')
  fs.rmSync(root, { recursive: true, force: true })
  fs.rmSync(trash, { recursive: true, force: true })
  fs.rmSync(path.dirname(path.dirname(outside)), { recursive: true, force: true })
})

function makeHarness(tmp) {
  const skillDir = path.join(tmp, 'skills', 'alpha')
  fs.mkdirSync(skillDir, { recursive: true })
  const file = path.join(skillDir, 'SKILL.md')
  fs.writeFileSync(file, '---\nname: alpha\ndescription: 测试一个东西\n---\n\n# Alpha body\n')
  const records = [{ name: 'alpha', description: '测试一个东西', source: 'user-agents', path: file }]
  const registry = {
    async snapshot() {
      return { complete: true, skills: records.map((r) => ({ name: r.name, description: r.description, whenToUse: '', source: r.source, provider: 'skill-filesystem', path: r.path, invocation: readInvocationFlags(fs.readFileSync(r.path, 'utf8')) })) }
    },
    async get(name) {
      const r = records.find((x) => x.name === name)
      if (!r) return undefined
      return { name: r.name, description: r.description, path: r.path, content: fs.readFileSync(r.path, 'utf8').replace(/^---[\s\S]*?---\s*/, ''), metadata: {} }
    },
    invalidateCache() {},
  }
  const ctx = { skills: registry, get(name) { return name === 'workingDirectory' ? { defaultDirectory: tmp } : undefined }, emit() {} }
  const store = createStateStore(path.join(tmp, 'skill-management-center'))
  const routes = createRoutes({ ctx, store, runtime: { revision: 0 }, market: {}, harnessHome: tmp, trashDir: path.join(tmp, 'trash') })
  return { routes, store, skillDir, file }
}

async function call(routes, name, { method = 'GET', url = '', body } = {}) {
  const route = routes.find((r) => r.path === `${ROUTE_PREFIX}/${name}`)
  assert.ok(route)
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])
  req.method = method
  req.url = `/api/skill-management-center/${name}${url}`
  req.headers = { host: 'localhost:1' }
  req.socket = { remoteAddress: '127.0.0.1' }
  const out = {}
  const res = { writableEnded: false, writeHead(status) { out.status = status }, end(t) { out.body = t ? JSON.parse(t) : undefined; this.writableEnded = true } }
  await route.handler(req, res)
  return out
}

test('detail returns raw SKILL.md and delete-skill moves entry to Trash and cleans state', async () => {
  const tmp = tmpdir()
  const h = makeHarness(tmp)
  const s0 = await call(h.routes, 'snapshot')
  assert.equal(s0.body.total, 1)
  assert.ok(h.store.load().assignments.alpha)
  const detail = await call(h.routes, 'detail', { url: '?name=alpha' })
  assert.equal(detail.body.ok, true)
  assert.match(detail.body.raw, /name: alpha/)
  assert.match(detail.body.raw, /# Alpha body/)
  const del = await call(h.routes, 'delete-skill', { method: 'POST', body: { name: 'alpha' } })
  assert.equal(del.body.ok, true)
  assert.equal(fs.existsSync(h.skillDir), false)
  assert.ok(fs.existsSync(path.join(del.body.to, 'SKILL.md')))
  assert.equal(h.store.load().assignments.alpha, undefined)
  fs.rmSync(tmp, { recursive: true, force: true })
})


test('v2 state migrates to the automatic taxonomy: nothing manual survives', () => {
  const dir = tmpdir()
  const v2 = {
    version: 2,
    categories: [
      { id: 'docs', name: '文档写作', order: 60, keywords: ['文档'] },
      { id: 'other', name: '其他', order: 200, keywords: [] },
      { id: 'cat-mine', name: '我的', order: 300, keywords: [] },
    ],
    assignments: {
      autoSkill: { categoryId: 'docs', mode: 'auto' },
      manualSkill: { categoryId: 'cat-mine', mode: 'manual' },
    },
    known: ['autoSkill', 'manualSkill'], newly: {}, bootstrapped: true,
  }
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(v2))
  const state = createStateStore(dir).load()
  assert.equal(state.version, STATE_VERSION)
  assert.ok(state.categories.some((c) => c.id === 'review-test'))
  assert.equal(state.categories.some((c) => c.id === 'cat-mine'), false, '自建分类不再保留')
  assert.equal(state.assignments.autoSkill, undefined)
  assert.equal(state.assignments.manualSkill, undefined, '手动归属不再保留')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('provenance, functional categories and two-level source index stay independent', () => {
  assert.equal(provenanceOf({ source: 'bundled', provider: 'dsh-office' }), 'official')
  assert.equal(provenanceOf({ source: 'bundled', provider: 'runtime' }), 'official')
  assert.equal(provenanceOf({ source: 'bundled', provider: 'mystery', path: '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/foo/SKILL.md' }), 'official')
  assert.equal(provenanceOf({ source: 'bundled', provider: 'guizang-design', path: '/Users/x/.dsh/profiles/desktop/node_modules/dsh-guizang-design/skills/a/SKILL.md' }), 'third-party-plugin')
  assert.equal(provenanceOf({ source: 'user-agents', provider: 'universal-plugin-hub-skills', path: '/Users/x/.agents/skills/a/SKILL.md' }), 'local')
  assert.equal(sceneCategoryFor({ name: 'office', description: 'Word Excel PDF' }), 'platform')
  assert.equal(sceneCategoryFor({ name: 'office', description: 'Word Excel PDF', source: 'bundled', provider: 'dsh-office' }), 'platform')
  assert.equal(sceneCategoryFor({ name: 'guizang-ppt-skill', description: 'PPT 幻灯片', source: 'bundled', provider: 'guizang-design' }), 'writing-design')
  assert.equal(sceneCategoryFor({ name: 'principle-attack-the-premise', description: '先验证前提' }), 'principle-verify')

  const official = sourceGroupFor({ name: 'office', source: 'bundled', provider: 'dsh-office' })
  assert.equal(official.level1Name, '官方宿主')
  assert.equal(official.level2Name, '办公文档')
  const third = sourceGroupFor({ name: 'guizang-ppt-skill', source: 'bundled', provider: 'guizang-design' })
  assert.equal(third.level1Name, '第三方插件')
  assert.equal(third.level2Name, '设计与视觉产出')
  const workflow = sourceGroupFor({ name: 'tdd', source: 'user-agents' }, { inSkillPack: true })
  assert.equal(workflow.level1Name, 'open-pstack 技能包')
  assert.equal(workflow.level2Name, '工作流 · 编码与规范')
  assert.equal(workflow.leafKey, 'skill-pack--flow-build')
  const principle = sourceGroupFor({ name: 'principle-attack-the-premise', source: 'user-agents', description: '先验证前提再修' }, { inSkillPack: true })
  assert.equal(principle.level2Name, '原则 · 验证与排障')
  const other = sourceGroupFor({ name: 'autoglm-browser-agent', source: 'user-agents' })
  assert.equal(other.level1Name, '本地其他来源')
  assert.equal(other.level2Name, '浏览器自动化')
  const otherUnknown = sourceGroupFor({ name: 'alpha', source: 'user-agents', description: '普通说明' })
  assert.equal(otherUnknown.level1Name, '本地其他来源')

  const cards = [
    { sourceGroup: official, modelInvocable: true, categoryId: 'office-docs' },
    { sourceGroup: third, modelInvocable: false, categoryId: 'design' },
    { sourceGroup: workflow, modelInvocable: true, categoryId: 'testing' },
    { sourceGroup: principle, modelInvocable: true, categoryId: 'principle-verify' },
    { sourceGroup: other, modelInvocable: false, categoryId: 'tools-automation' },
  ]
  const index = buildSourceIndex(cards)
  // 五层来源；本用例卡片未覆盖「插件代写」，该层为空，由前端隐藏。
  assert.deepEqual(index.map((n) => n.name), ['官方宿主', '第三方插件', 'open-pstack 技能包', '本地其他来源'])
  const packNode = index.find((n) => n.name === 'open-pstack 技能包')
  // 技能包与其它来源统一两级：总分类 → 主项，不再有中间层或三级展开。
  assert.deepEqual(packNode.children.map((c) => c.name).sort(), ['工作流 · 编码与规范', '原则 · 验证与排障'].sort())
  for (const child of packNode.children) assert.deepEqual(child.children ?? [], [], '主项下不应再有三级')
})

test('sidebar entry id and main panel key stay identical for the real client bundle', async () => {
  const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let definition
  vm.runInNewContext(src, { window: { __ModuleLoader__: { load(value) { definition = value } } } }, { filename: 'client.js' })
  assert.equal(definition.id, '@glimmer-hey/skill-center')
  const React = {
    createElement: () => null, useState: (v) => [v, () => {}], useEffect: () => {},
    useMemo: (fn) => fn(), useRef: (v) => ({ current: v }), useCallback: (fn) => fn,
  }
  const client = definition.factory((name) => name === 'react' ? React : {})
  assert.deepEqual([...client.inject], ['slots', 'locale'])
  const registered = []
  const ctx = {
    locale: { bind: () => (key) => key === 'entry.label' ? '技能中心' : key, register() {} },
    slots: {
      inject(name, callback) {
        // Like the host service, expose the scoped registration while the
        // injected slot declaration is active; the callback returns nothing.
        callback()
        return () => {}
      },
      register(options) {
        registered.push(options)
        return () => {}
      },
    },
    effect() {},
  }
  client.apply(ctx)
  const list = registered.find((r) => r.name === 'sidebar.panellist')
  const main = registered.find((r) => r.name === 'main')
  assert.ok(list, 'sidebar button must be registered')
  assert.ok(main, 'main page must be registered')
  assert.equal(list.id, main.key)
  assert.equal(list.label(), '技能中心')
})


test('source group summary uses every actual invocation state, not only writable or filtered members', () => {
  assert.equal(SOURCE_LEVEL1.length, 4)
  assert.equal(SOURCE_LEVEL1.find((x) => x.id === 'external').name, '本地其他来源')
  assert.equal(SOURCE_LEVEL1.find((x) => x.id === 'external').name, '本地其他来源')
  assert.equal(SOURCE_LEVEL1.some((x) => x.id === 'other'), false)
  assert.equal(SOURCE_LEVEL1.find((x) => x.id === 'external').name, '本地其他来源')
  const official = [
    { modelInvocable: true, writable: false, sourceGroup: { level1Id: 'official-host', level1Key: 'official-host', leafKey: 'official-host--office', level2Id: 'office', level2Name: '办公文档', level2Hint: '' } },
  ]
  const group = buildSourceIndex(official).find((n) => n.id === 'official-host')
  assert.equal(group.state, 'read-only')
  assert.equal(group.onCount, 1)
  assert.equal(group.offCount, 0)
  assert.equal(group.writableCount, 0)
  assert.equal(group.mixed, false)
  const thirdParty = [
    { modelInvocable: true, writable: false, sourceGroup: { level1Id: 'third-party-plugin', level1Key: 'third-party-plugin', leafKey: 'third-party-plugin--a', level2Id: 'a', level2Name: 'A', level2Hint: '' } },
    { modelInvocable: false, writable: false, sourceGroup: { level1Id: 'third-party-plugin', level1Key: 'third-party-plugin', leafKey: 'third-party-plugin--a', level2Id: 'a', level2Name: 'A', level2Hint: '' } },
  ]
  // 只读组内部有开有关时也标记混合：开关形状要反映真实分歧，只是不可点
  assert.deepEqual(switchSummary(thirdParty), { count: 2, onCount: 1, offCount: 1, writableCount: 0, mixed: true, state: 'read-only', split: 'mixed' })
  const siblings = [
    ...official,
    { modelInvocable: true, writable: true, sourceGroup: { level1Id: 'external', level1Key: 'external', leafKey: 'external--x', level2Id: 'x', level2Name: 'X', level2Hint: '' } },
    { modelInvocable: false, writable: true, sourceGroup: { level1Id: 'external', level1Key: 'external', leafKey: 'external--x', level2Id: 'x', level2Name: 'X', level2Hint: '' } },
    { modelInvocable: true, writable: true, sourceGroup: { level1Id: 'external', level1Key: 'external', leafKey: 'external--x', level2Id: 'x', level2Name: 'X', level2Hint: '' } },
  ]
  const ext = buildSourceIndex(siblings).find((n) => n.id === 'external')
  assert.equal(ext.state, 'mixed')
  assert.equal(ext.count, 3)
  assert.equal(ext.onCount, 2)
  assert.equal(ext.offCount, 1)
  assert.equal(ext.writableCount, 3)
  assert.equal(ext.mixed, true)
  // Legacy 「手动安装」 members fold into 本地其他来源; the retired bucket is gone.
  const legacy = buildSourceIndex([{ modelInvocable: true, writable: false, sourceGroup: { level1Id: 'other', level1Key: 'other', leafKey: 'external--x', level2Id: 'x', level2Name: 'X' } }])
  assert.equal(legacy.some((n) => n.id === 'other'), false)
  const folded = legacy.find((n) => n.id === 'external')
  assert.equal(folded.count, 1)
  assert.equal(folded.children.length, 1)
})


test('one list: category is a filter, not a second navigation', () => {
  const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  for (const gone of ['foldedKeys', 'onFold', 'setCollapsed', 'smc-fold-title', 'smc-rail-fold']) {
    assert.equal(src.includes(gone), false, gone + ' 不应再出现：分类不做折叠')
  }
  // 筛选回到左侧竖栏：搜索是输入框；档位 / 分类 / 归属 / 可见范围列成可点的行
  assert.ok(src.includes("className: 'smc-rail'"), '必须有左侧筛选竖栏')
  const rail = src.slice(src.indexOf("className: 'smc-rail'"), src.indexOf("className: 'smc-content"))
  const labels = (rail.match(/className: 'smc-field-label'/g) || []).length
  assert.equal(labels, 1, '只剩「搜索」一个输入框字段，其余四个维度都是列表')
  for (const label of ['搜索', '调用档位', '分类', '归属', '可见范围']) {
    assert.ok(src.includes(`'${label}'`), '缺少筛选维度：' + label)
  }
  // 四个维度用同一套结构逐行列出（FACETS），下拉一个不留。
  // 维度按管理动作取：调用档位（能改的开关）优先于「模型可调用」这类投影，
  // 归属（可写 / 只读）优先于「来源」（内置与运行时都不可写，分不开管理动作）。
  assert.ok(src.includes('const FACETS = ['), '四个筛选维度必须来自同一份 FACETS 定义')
  for (const dim of ["dim: 'tier'", "dim: 'category'", "dim: 'owner'", "dim: 'scope'"]) {
    assert.ok(src.includes(dim), '缺少维度：' + dim)
  }
  // 被替掉的两种分法不应再作为筛选条件存在
  assert.equal(src.includes('stateFilter'), false, '「状态」已被调用档位取代')
  assert.equal(src.includes('sourceFilter'), false, '「来源」已被归属取代')
  assert.ok(src.includes("label: '调用档位'") && src.includes("label: '归属'"), '两个新维度的标题')
  assert.ok(src.includes('TIERS_UI') && src.includes("'name-only'"), '调用档位四档要与卡片上的下拉同源')
  assert.ok(rail.includes('FACETS.map'), '竖栏要按 FACETS 逐维渲染')
  assert.equal(rail.includes('smc-select'), false, '竖栏里不应再有下拉框')
  assert.ok(src.includes('function railRow('), '列表行要有统一的可点行组件')
  // 某一档为 0 时那一行仍要保留：options 里定义的是完整清单，计数只用于显示。
  // 一旦出现 options: (...) .filter(...)，0 个的那一档就会被裁掉。
  const facetSrc = src.slice(src.indexOf('const FACETS = ['), src.indexOf('const facetPools'))
  assert.equal(/options:[\s\S]*?\}\s*\.filter\(/.test(facetSrc), false, '计数为 0 的选项也要显示这一行')
  assert.ok(facetSrc.includes('空的那一类仍要占一行'), '分类清单要是固定的一套，空类写 0')
  // 「全部 xx」行不再重复列出：点已选中的项等于取消
  assert.equal(rail.includes("name: '全部分类'"), false, '不再单列「全部分类」行，点中项取消即全部')
  assert.ok(rail.includes("f.onPick(active ? 'all' : opt.id)"), '点已选中的项应取消该维筛选')
  // 单一列表：分组标题仍在，但不再有第二套导航
  assert.ok(src.includes("h('h2', { className: 'smc-group-name'"))
  assert.ok(src.includes('smc-content--single'))
  for (const gone of ['smc-index-switch', 'smc-rail-cat', 'sourceIndex', 'projectIndex.roots']) {
    assert.equal(src.includes(gone), false, gone + ' 是旧的双索引入口，必须移除')
  }
})

// 2026-12-27 实测事故：筛选判定写成组件内的 const 箭头函数、又放在 useMemo 之后，
// 首屏因短路不报错，一点选项就撞暂时性死区，整个面板黑屏。这两条断言把「判定必须
// 是模块级纯函数」和「调用档位真的能筛」都锁住。
test('filter predicates live at module scope and filter by tier', () => {
  const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const overviewAt = src.indexOf('    function OverviewTab(')
  assert.ok(overviewAt > 0, '找不到 OverviewTab')
  // 判定函数必须在组件之前定义：组件内的声明顺序会随改动漂移，模块级不会
  for (const name of ['function tierOf(', 'function matchesFilters(']) {
    const at = src.indexOf(name)
    assert.ok(at > 0 && at < overviewAt, name + ' 必须是组件外的模块级函数')
  }
  // 组件里不该再自己定义一份判定，否则又回到作用域顺序上
  const overviewBody = src.slice(overviewAt, src.indexOf('    const MARKET_DISCLAIMER'))
  assert.equal(/const tierOf\s*=/.test(overviewBody), false, '组件内不应再声明 tierOf')
  assert.equal(/function matchesFilters/.test(overviewBody), false, '组件内不应再声明 matchesFilters')

  // 真的跑一遍：四维里档位/归属/范围各挡一种情况，证明判定按预期生效
  const fnSrc = src.slice(src.indexOf('    function skillMatchesQuery'), src.indexOf('    function invocationModeMeta'))
  const { matchesFilters, tierOf } = new Function(fnSrc + '\nreturn { matchesFilters, tierOf }')()
  const base = { query: '', category: 'all', owner: 'all', scope: 'all', tier: 'all' }
  const writableOn = { name: 'a', tier: 'on', writable: true }
  const readonlyUserOnly = { name: 'b', tier: 'user-only', writable: false, scope: { mode: 'scoped', roots: ['/p'] } }

  assert.equal(tierOf(writableOn), 'on', '没有 tier 字段时按默认「开启」')
  assert.equal(tierOf({ name: 'c' }), 'on')
  assert.equal(matchesFilters(writableOn, base), true, '各维为 all 时全部命中')
  assert.equal(matchesFilters(readonlyUserOnly, { ...base, tier: 'on' }), false, '档位不同必须被筛掉')
  assert.equal(matchesFilters(readonlyUserOnly, { ...base, tier: 'user-only' }), true, '按档位能选中')
  assert.equal(matchesFilters(readonlyUserOnly, { ...base, owner: 'own' }), false, '只读不算可写')
  assert.equal(matchesFilters(readonlyUserOnly, { ...base, scope: 'global' }), false, '受限不算全局')
  assert.equal(matchesFilters(writableOn, { ...base, query: 'zzz' }), false, '关键词不命中要筛掉')
})

// 面板数字原来落在「所有工作区之外」，隔离判定因此放行，显示的是全库 78；而「/」菜单按
// 会话 cwd 过滤。两者口径不同，用户看到的是「面板说开启、/ 里没有」。这条锁住对齐方式：
// 选择器默认全部，选了项目就把该项目目录作为 cwd 交给 snapshot，服务端用同一份隔离判定。
test('panel scope: 全部 by default, a project sends its cwd to snapshot', () => {
  const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  // 请求侧：snapshot 接受 cwd，并放进 query
  assert.match(src, /snapshot: \(cwd\) => apiCall\('snapshot', cwd \? \{ params: \{ cwd \} \} : undefined\)/
    , 'api.snapshot 必须能把 cwd 传下去')
  assert.match(src, /await api\.snapshot\(cwdRef\.current \|\| undefined\)/, '取快照要带上当前范围')
  // 默认值：空字符串＝全部，不是某个项目
  assert.match(src, /const \[scopeCwd, setScopeCwd\] = useState\(''\)/, '范围默认必须是「全部」')
  assert.match(src, /\{ value: '' \}, '全部（全库）'/, '「全部」选项的值必须是空串')
  // 选择器与命中名：选了项目要把项目名写进指标格的解释里
  assert.ok(src.includes("h('span', { className: 'smc-kpi-label' }, '范围')"), '要有范围选择器')
  assert.ok(src.includes('const scopeName = useMemo('), '要能算出当前范围的项目名')
  assert.ok(src.includes("current 范围") === false && src.includes("'当前范围：'"), '指标格要说明当前范围')
  // 口径切换要重新取数，否则数字还是旧的
  assert.match(src, /\}, \[reload, scopeCwd\]\)/, '范围变化要触发重新取快照')
})

test('fixed frame: only the list scrolls; baseline left rail; drawer body is the sole drawer scroller', () => {
  const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const css = src.slice(src.indexOf('const CSS = `'), src.indexOf('@media (max-width'))
  assert.match(css, /\.smc-root\{[^}]*max-height:calc\(100vh - 44px\);overflow:hidden/)
  assert.match(css, /\.smc-content\{[^}]*max-height:calc\(100vh - 196px\);overflow-y:auto;overscroll-behavior:contain/)
  assert.match(css, /\.smc-content>\*\{flex:0 0 auto;min-height:0\}/)
  // 筛选栏是固定框架的一部分，不随列表滚动；用 flex 还是 grid 排是排版细节，不锁。
  assert.match(css, /\.smc-body\{[^}]*display:flex/)
  assert.match(css, /\.smc-drawer-body\{[^}]*overflow-y:auto;overscroll-behavior:contain/)
  assert.equal(src.includes('smc-drawer-listpane'), false)
  const drawer = src.slice(src.indexOf('function DetailDrawer('), src.indexOf('const PACK_ACTIVE'))
  assert.ok(drawer.includes("el.style.setProperty('overflow', 'hidden', 'important')"))
  assert.ok(drawer.includes("closeRef.current?.focus({ preventScroll: true })"))
  assert.ok(drawer.includes('SKILL.md 原文'))
  assert.equal(drawer.includes('DrawerCatalog'), false)
  assert.match(drawer, /event\.deltaY < 0 \? inner\.scrollTop <= 0 : inner\.scrollTop >= max - 1/)
})

test('the curated category table still applies after the taxonomy was merged', () => {
  // 人工表里写的是当年那套分类 id（code-comprehension / review / testing …）。
  // 并类之后那些 id 不在现役分类里，若不先走退役映射，整张表会静默失效，
  // 归属退回关键词打分——本机因此把「审查测试」类技能错分到代码实践。
  const cat = (skill) => classify(skill, DEFAULT_CATEGORIES)
  assert.equal(cat({ name: 'interrogate', description: '让几个对手尽力攻破你的改动' }), 'review-test', '退役 id review → 审查测试')
  assert.equal(cat({ name: 'tdd', description: '先写一个会失败的测试' }), 'review-test', '退役 id testing → 审查测试')
  assert.equal(cat({ name: 'how', description: '讲清一个子系统怎么运行' }), 'code', '退役 id code-comprehension → 代码')
  assert.equal(cat({ name: 'babysit', description: '盯一个已开的 PR' }), 'delivery', '退役 id git-pr → 交付')
  assert.equal(cat({ name: 'unslop', description: '去掉文字里的 AI 腔' }), 'writing-design', '退役 id writing → 写作视觉')
  assert.equal(cat({ name: 'reflect', description: '从本次会话里提取长期经验' }), 'platform', '退役 id memory-learning → 平台')
})
