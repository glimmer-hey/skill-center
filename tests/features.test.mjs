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
import { provenanceOf, sceneCategoryFor, sourceGroupFor, buildSourceIndex, switchSummary, SOURCE_LEVEL1 } from '../lib/categories.js'
import vm from 'node:vm'

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'smc-feature-')) }

test('v1 state migrates to detailed v4 functional categories while keeping custom manual categories', () => {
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
  const store = createStateStore(dir)
  const state = store.load()
  assert.equal(state.version, STATE_VERSION)
  assert.equal(state.categories.length, 21)
  assert.ok(state.categories.some((c) => c.id === 'requirements'))
  assert.ok(state.categories.some((c) => c.id === 'principle-design'))
  assert.equal(state.categories.some((c) => c.id === 'official-skills'), false)
  assert.ok(state.categories.some((c) => c.id === 'cat-custom'))
  assert.equal(state.assignments.b.categoryId, 'cat-custom')
  assert.equal(state.assignments.b.mode, 'manual')
  assert.equal(state.assignments.a, undefined)
  assert.equal(state.assignments.c, undefined)
  reconcileSkills(state, [
    { name: 'a', description: '写一个测试用例并验证行为' },
    { name: 'b', description: '自定义词' },
  ])
  assert.equal(state.assignments.a.mode, 'auto')
  assert.ok(state.assignments.a.categoryId)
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


test('v2 state migrates to v4: auto assignments are recomputed, manual ones kept', () => {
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
  assert.ok(state.categories.some((c) => c.id === 'testing'))
  assert.ok(state.categories.some((c) => c.id === 'principle-verify'))
  assert.equal(state.categories.some((c) => c.id === 'official-skills'), false)
  assert.equal(state.assignments.autoSkill, undefined)
  assert.deepEqual(state.assignments.manualSkill, { categoryId: 'cat-mine', mode: 'manual' })
  fs.rmSync(dir, { recursive: true, force: true })
})

test('provenance, functional categories and two-level source index stay independent', () => {
  assert.equal(provenanceOf({ source: 'bundled', provider: 'dsh-office' }), 'official')
  assert.equal(provenanceOf({ source: 'bundled', provider: 'runtime' }), 'official')
  assert.equal(provenanceOf({ source: 'bundled', provider: 'mystery', path: '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/foo/SKILL.md' }), 'official')
  assert.equal(provenanceOf({ source: 'bundled', provider: 'guizang-design', path: '/Users/x/.dsh/profiles/desktop/node_modules/dsh-guizang-design/skills/a/SKILL.md' }), 'third-party-plugin')
  assert.equal(provenanceOf({ source: 'user-agents', provider: 'universal-plugin-hub-skills', path: '/Users/x/.agents/skills/a/SKILL.md' }), 'local')
  assert.equal(sceneCategoryFor({ name: 'office', description: 'Word Excel PDF' }), 'office-docs')
  assert.equal(sceneCategoryFor({ name: 'office', description: 'Word Excel PDF', source: 'bundled', provider: 'dsh-office' }), 'office-docs')
  assert.equal(sceneCategoryFor({ name: 'guizang-ppt-skill', description: 'PPT 幻灯片', source: 'bundled', provider: 'guizang-design' }), 'design')
  assert.equal(sceneCategoryFor({ name: 'principle-attack-the-premise', description: '先验证前提' }), 'principle-verify')

  const official = sourceGroupFor({ name: 'office', source: 'bundled', provider: 'dsh-office' })
  assert.equal(official.level1Name, '官方宿主')
  assert.equal(official.level2Name, '办公文档')
  const third = sourceGroupFor({ name: 'guizang-ppt-skill', source: 'bundled', provider: 'guizang-design' })
  assert.equal(third.level1Name, '第三方插件')
  assert.equal(third.level2Name, '设计与视觉产出')
  const workflow = sourceGroupFor({ name: 'tdd', source: 'user-agents' }, { inSkillPack: true })
  assert.equal(workflow.level1Name, 'open-pstack 技能包')
  assert.equal(workflow.level2Name, '工作流')
  const principle = sourceGroupFor({ name: 'principle-attack-the-premise', source: 'user-agents' }, { inSkillPack: true })
  assert.equal(principle.level2Name, '基础原则')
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
  assert.deepEqual(index.map((n) => n.name), ['官方宿主', '第三方插件', 'open-pstack 技能包', '本地其他来源'])
  const packNode = index.find((n) => n.name === 'open-pstack 技能包')
  assert.deepEqual(packNode.children.map((c) => c.name), ['基础原则', '工作流'])
  const principleNode = packNode.children.find((c) => c.name === '基础原则')
  assert.deepEqual(principleNode.children.map((c) => c.name), ['原则 · 验证与排障'])
  const workflowNode = packNode.children.find((c) => c.name === '工作流')
  assert.deepEqual(workflowNode.children.map((c) => c.name), ['测试与验证'])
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
  assert.deepEqual(switchSummary(thirdParty), { count: 2, onCount: 1, offCount: 1, writableCount: 0, mixed: false, state: 'read-only' })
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


test('category rows are plain headers: no caret, no folding state anywhere', () => {
  const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.equal(src.includes('foldedKeys'), false)
  assert.equal(src.includes('onFold'), false)
  assert.equal(src.includes('setCollapsed'), false)
  assert.equal(src.includes('smc-fold-title'), false)
  assert.equal(src.includes('smc-rail-fold'), false)
  const cat = src.slice(src.indexOf('function CategorySection('), src.indexOf('function MasterSwitch('))
  assert.ok(cat.includes("h('h2', { className: 'smc-group-name'"))
  const source = src.slice(src.indexOf('function SourceGroupSection('), src.indexOf('function DetailDrawer('))
  assert.ok(source.includes('h(SkillGrid, { id: bodyId, cards: visibleChildCards, renderCard })'),
    '一级分类下的技能应一次性全部渲染，不再分页')
  assert.ok(source.includes("id: 'smc-source-' + child.id"))
})

test('fixed frame: only the list scrolls; baseline left rail; drawer body is the sole drawer scroller', () => {
  const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const css = src.slice(src.indexOf('const CSS = `'), src.indexOf('@media (max-width'))
  assert.match(css, /\.smc-root\{[^}]*max-height:calc\(100vh - 44px\);overflow:hidden/)
  assert.match(css, /\.smc-content\{[^}]*max-height:calc\(100vh - 196px\);overflow-y:auto;overscroll-behavior:contain/)
  assert.match(css, /\.smc-content>\*\{flex:0 0 auto;min-height:0\}/)
  assert.match(css, /\.smc-rail-cats\{[^}]*max-height:calc\(\(100vh - 500px\) \* 0\.8\);overflow-y:auto/)
  assert.match(css, /\.smc-drawer-body\{[^}]*overflow-y:auto;overscroll-behavior:contain/)
  assert.equal(src.includes('smc-drawer-listpane'), false)
  const drawer = src.slice(src.indexOf('function DetailDrawer('), src.indexOf('const PACK_ACTIVE'))
  assert.ok(drawer.includes("el.style.setProperty('overflow', 'hidden', 'important')"))
  assert.ok(drawer.includes("closeRef.current?.focus({ preventScroll: true })"))
  assert.ok(drawer.includes('SKILL.md 原文'))
  assert.equal(drawer.includes('DrawerCatalog'), false)
  assert.match(drawer, /event\.deltaY < 0 \? inner\.scrollTop <= 0 : inner\.scrollTop >= max - 1/)
})
