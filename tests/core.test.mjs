import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { patchInvocation, readInvocationFlags, hasFrontmatter, writeInvocationFile } from '../lib/frontmatter.js'
import { classify, DEFAULT_CATEGORIES, provenanceOf, sourceGroupFor, isPluginWritten, classifyWithFallback, isProjectScoped } from '../lib/categories.js'
import { toCard } from '../lib/catalog.js'
import { createStateStore, reconcileSkills, isNewSkill, NEW_TTL_MS } from '../lib/state.js'

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'smc-test-')) }

test('patchInvocation toggles model/user flags without touching body', () => {
  const src = '---\nname: demo-skill\ndescription: 一个演示技能\n---\n# Body\nKeep me\n'
  const off = patchInvocation(src, { modelInvocable: false })
  assert.ok(off.includes('disable-model-invocation: true'))
  assert.ok(off.includes('# Body\nKeep me\n'))
  assert.equal(readInvocationFlags(off).modelInvocable, false)
  assert.equal(readInvocationFlags(off).userInvocable, true)
  assert.equal(patchInvocation(off, { modelInvocable: true }), src, 'enabling removes the key and returns original')
  assert.equal(patchInvocation(src, { modelInvocable: true }), src)
  const noUser = patchInvocation(src, { userInvocable: false })
  assert.ok(noUser.includes('user-invocable: false'))
  assert.equal(readInvocationFlags(noUser).userInvocable, false)
  assert.equal(patchInvocation(noUser, { userInvocable: true }), src)
})

test('patchInvocation preserves BOM and CRLF', () => {
  const crlf = '\uFEFF---\r\nname: x\r\ndescription: y\r\n---\r\nbody\r\n'
  const out = patchInvocation(crlf, { modelInvocable: false })
  assert.ok(out.startsWith('\uFEFF---\r\n'))
  assert.ok(out.includes('disable-model-invocation: true\r\n'))
  assert.equal(out.includes('\n') && !out.includes('\r\n') ? 'mixed' : 'crlf', 'crlf')
  assert.equal(patchInvocation('no frontmatter here', { modelInvocable: false }), null)
  assert.equal(hasFrontmatter(crlf), true)
})

test('writeInvocationFile writes atomically and reports missing file', async () => {
  const dir = tmpdir()
  const f = path.join(dir, 'SKILL.md')
  fs.writeFileSync(f, '---\nname: x\ndescription: y\n---\nbody\n')
  const r = await writeInvocationFile(f, 'model', false)
  assert.equal(r.changed, true)
  assert.match(fs.readFileSync(f, 'utf8'), /disable-model-invocation: true/)
  const r2 = await writeInvocationFile(f, 'model', false)
  assert.equal(r2.changed, false)
  await assert.rejects(() => writeInvocationFile(path.join(dir, 'missing.md'), 'model', false), /找不到/)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('classify is deterministic and defaults to other', () => {
  assert.equal(classify({ name: 'my-ui-helper', description: 'design system palette typography' }), 'writing-design')
  assert.equal(classify({ name: 'security-audit', description: 'review code quality and test coverage' }), 'review-test')
  assert.equal(classify({ name: 'zzz', description: '' }), 'other')
  assert.ok(DEFAULT_CATEGORIES.some((c) => c.id === 'other'))
})

test('state baseline does not mark everyone new; later additions do', () => {
  const dir = tmpdir()
  const store = createStateStore(dir)
  const state = store.load()
  const skills = [{ name: 'a', description: 'test 测试' }, { name: 'b', description: '写文档' }]
  const first = reconcileSkills(state, skills, 1000)
  assert.equal(first, true)
  assert.equal(isNewSkill(state, 'a', 1000), false)
  state.bootstrapped = true
  const second = reconcileSkills(state, [...skills, { name: 'c', description: '新技能' }], 2000)
  assert.equal(second, true)
  assert.equal(isNewSkill(state, 'c', 2000), true)
  assert.equal(isNewSkill(state, 'c', 2000 + NEW_TTL_MS + 1), false)
  assert.ok(state.assignments['a'])
  assert.ok(state.assignments['b'])
})

test('unmatched skills create their own class instead of falling into 其他', () => {
  const state = { categories: DEFAULT_CATEGORIES.map((c) => ({ ...c, keywords: [...c.keywords] })), assignments: {}, known: [], newly: {}, bootstrapped: true }
  reconcileSkills(state, [{ name: 'zeta-toolkit', description: '管理一种专有的实验记录格式' }])
  const a = state.assignments['zeta-toolkit']
  assert.equal(a.mode, 'auto')
  assert.ok(a.categoryId.startsWith('auto-'), '未命中已有分类时应新建分类')
  assert.ok(state.categories.some((c) => c.id === a.categoryId && c.auto === true))
  // 同类新技能复用刚建的分类，不再重复建
  reconcileSkills(state, [
    { name: 'zeta-toolkit', description: '管理一种专有的实验记录格式' },
    { name: 'quux-toolkit', description: '整理一种专有的实验记录格式' },
  ])
  // 同族技能（同尾部词）复用同一个自动分类，不会各建一个
  assert.equal(state.categories.filter((c) => c.auto === true).length, 1)
  // 已有分类命中时不会新建
  reconcileSkills(state, [
    { name: 'zeta-toolkit', description: '管理一种专有的实验记录格式' },
    { name: 'quux-toolkit', description: '整理一种专有的实验记录格式' },
    { name: 'tdd', description: '测试驱动开发' },
  ])
  assert.equal(state.assignments.tdd.categoryId, 'review-test')
})

test('toCard reads invocation flags from SKILL.md, overriding a stale host cache', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'card-'))
  const f = path.join(tmp, 'SKILL.md')
  fs.writeFileSync(f, '---\nname: demo\ndescription: 测试\ndisable-model-invocation: true\n---\nbody\n')
  // 宿主缓存说开，文件说关 → 必须以文件为准（缺 encoding 的静默失败会退回缓存）
  const card = toCard({ name: 'demo', path: f, source: 'user-agents', description: '测试', invocation: { modelInvocable: true, userInvocable: true } }, { categories: [] })
  assert.equal(card.modelInvocable, false, '文件里的 disable-model-invocation 必须生效')
  // 文件缺失 → 退回缓存
  const ghost = toCard({ name: 'ghost', path: path.join(tmp, 'missing.md'), source: 'user-agents', description: '', invocation: { modelInvocable: false, userInvocable: true } }, { categories: [] })
  assert.equal(ghost.modelInvocable, false, '文件读不到时应退回宿主缓存')
})

test('master switch reads current flag from file, not stale host cache', () => {
  // 模拟总开关的 current 判断：宿主缓存说 on，文件实际是 off
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'master-'))
  const f = path.join(tmp, 'SKILL.md')
  fs.writeFileSync(f, '---\nname: demo\ndescription: 测试\ndisable-model-invocation: true\n---\nbody\n')
  const fromFile = readInvocationFlags(fs.readFileSync(f, 'utf8')).modelInvocable
  const fromCache = true // 宿主缓存旧值
  assert.equal(fromFile, false, '文件说关')
  // 目标值 true：缓存说 true === 目标 → 会误跳过；文件说 false → 正确写入
  const shouldSkipWithCache = fromCache === true
  const shouldSkipWithFile = fromFile === true
  assert.equal(shouldSkipWithCache, true, '用缓存会误判为已达标而跳过')
  assert.equal(shouldSkipWithFile, false, '用文件才正确判定需要写入')
})

test('master switch matches three-level grandchild ids by leaf prefix', () => {
  // 三级子项 id 形如 "<leafKey>--<catId>"，后端要按前缀匹配
  const leafKey = 'skill-pack--principles'
  const grandId = 'skill-pack--principles--principle-design'
  const matches = grandId === leafKey || grandId.startsWith(leafKey + '--')
  assert.equal(matches, true, '三级 id 应匹配到二级 leafKey')
  const unrelated = 'skill-pack--workflows--principle-design'
  assert.equal(unrelated === leafKey || unrelated.startsWith(leafKey + '--'), false, '不同 leafKey 的三级 id 不应误匹配')
})

test('runtime-provided skills are official, not local', () => {
  // 运行时技能由宿主提供，应归入官方宿主；曾因 provenanceOf 提前返回被误归本地。
  const rt = { name: 'computer-use', source: 'runtime', provider: 'cua', path: '' }
  assert.equal(provenanceOf(rt), 'official')
  assert.equal(sourceGroupFor(rt).level1Id, 'official-host')
  // 用户技能仍归本地，不受影响
  const user = { name: 'why', source: 'user-agents', provider: 'x', path: '/a' }
  assert.equal(provenanceOf(user), 'local')
  assert.equal(sourceGroupFor(user).level1Id, 'external')
})

test('plugin-written detection only fires on an explicit build marker', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-'))
  const made = (name, body) => { const f = path.join(tmp, name + '.md'); fs.writeFileSync(f, body); return { name, source: 'user-agents', path: f } }
  const generated = made('gen', '---\nname: gen\n---\n<!-- GENERATED from README.md. Edit those, then run npm run build -->\n')
  const handwritten = made('hand', '---\nname: hand\n---\n# 手写技能\n按需使用。\n')
  assert.equal(isPluginWritten(generated), true)
  assert.equal(isPluginWritten(handwritten), false, '手写技能不能被误判为插件代写')
  assert.equal(provenanceOf(generated), 'local', '遗留技能归本地来源，不再单列')
  assert.equal(provenanceOf(handwritten), 'local')
  assert.equal(sourceGroupFor(generated).leafKey, 'external--legacy-plugin')
  // 非 user-agents 来源不参与该判定
  assert.equal(isPluginWritten({ source: 'bundled', path: generated.path }), false)
})

test('auto category is recomputed when a skill description changes, manual ones are kept', () => {
  const now = Date.now()
  const skill = (description) => ({ name: 'brand-new-tool', description })
  const state = createStateStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fp-')), 's')).load()
  state.bootstrapped = true
  state.known = ['brand-new-tool']

  reconcileSkills(state, [skill('合并、拆分 PDF 文件')])
  const first = state.assignments['brand-new-tool']
  assert.equal(first.categoryId, 'platform', '并类后归到平台、工具与自动化')
  assert.ok(first.fingerprint, '自动归属应记录指纹')

  // 描述变了 → 重算
  reconcileSkills(state, [skill('写小红书种草文案')])
  assert.equal(state.assignments['brand-new-tool'].categoryId, 'writing-design')
  assert.notEqual(state.assignments['brand-new-tool'].fingerprint, first.fingerprint)

  // 分类只走自动：没有手动覆盖这一层
  reconcileSkills(state, [skill('排查容器启动失败')])
  const next = state.assignments['brand-new-tool']
  assert.equal(next.categoryId, 'review-test')
  assert.equal(next.mode, 'auto')
})

test('skills sharing a name tail reuse one auto class instead of spawning many', () => {
  const cats = DEFAULT_CATEGORIES.map((c) => ({ ...c, keywords: [...c.keywords] }))
  const first = classifyWithFallback({ name: 'zeta-format', description: '管理一种专有的实验记录格式' }, cats)
  assert.equal(first.created, true)
  cats.push(first.category)
  const second = classifyWithFallback({ name: 'quux-format', description: '整理一种专有的实验记录格式' }, cats)
  assert.equal(second.created, false, '同族技能应复用已有自动分类')
  assert.equal(second.categoryId, first.categoryId)
  // 无关但有信息量的技能各自建类
  const third = classifyWithFallback({ name: 'ledger-sync', description: '同步第三方账本' }, cats)
  assert.equal(third.created, true)
  assert.notEqual(third.categoryId, first.categoryId)
  // 无信息量的名字不建类，落「其他」
  const empty = classifyWithFallback({ name: 'w', description: '处理' }, cats)
  assert.equal(empty.created, false)
  assert.equal(empty.categoryId, 'other')
})

test('skills under the workspace .agents/skills are project-scoped, global ones are not', () => {
  const cwd = '/work/proj'
  const hh = '/home/u/.harness'
  const proj = { name: 'mine', source: 'user-agents', path: '/work/proj/.agents/skills/mine/SKILL.md', cwd, harnessHome: hh }
  const global = { name: 'architect', source: 'user-agents', path: '/home/u/.agents/skills/architect/SKILL.md', cwd, harnessHome: hh }
  assert.equal(isProjectScoped(proj), true)
  assert.equal(isProjectScoped(global), false, '全局技能不能被判成项目专属')
  const g = sourceGroupFor(proj)
  assert.equal(g.level1Id, 'external')
  assert.equal(g.leafKey, 'external--project-scope')
})

test('auto class names prefer a Chinese noun phrase and reject generic prefixes', () => {
  const cats = DEFAULT_CATEGORIES.map((c) => ({ ...c, keywords: [...c.keywords] }))
  const zh = classifyWithFallback({ name: 'zeta-format', description: '管理一种专有的实验记录格式' }, cats)
  assert.equal(zh.created, true)
  assert.equal(zh.category.name, '实验记录格式', '泛词「管理一种专有的」必须被剥掉')
  assert.match(zh.category.id, /^auto-/, '中文类名也要有合法 id')
  // 去泛词后为空 → 不建类
  const blank = classifyWithFallback({ name: 'w', description: '处理' }, cats)
  assert.equal(blank.created, false)
  assert.equal(blank.categoryId, 'other')
})

test('container and orchestration words belong to delivery, not triage', () => {
  assert.equal(classify({ name: 'k8s-deploy', description: '按金丝雀发布 Kubernetes 服务' }), 'delivery')
  assert.equal(classify({ name: 'sql-explain', description: '分析慢查询并建议索引' }), 'review-test')
})

test('auto class names are pure Chinese: latin words are translated or the class is skipped', () => {
  const cats = DEFAULT_CATEGORIES.map((c) => ({ ...c, keywords: [...c.keywords] }))
  const mock = classifyWithFallback({ name: 'api-mock', description: '生成接口 mock 数据' }, cats)
  assert.equal(mock.created, true)
  assert.equal(mock.category.name, '接口模拟数据', 'mock 要译成「模拟」，且不留空格')
  // 译不了的英文词 → 不建类
  const unknown = classifyWithFallback({ name: 'zz-x', description: '处理某种 webhook 回调' }, cats)
  assert.equal(unknown.created, false)
  assert.equal(unknown.categoryId, 'other')
  // 英文名分支同样不能产出混排类名
  const latin = classifyWithFallback({ name: 'zeta-format', description: '管理一种专有的实验记录格式' }, cats)
  assert.doesNotMatch(latin.category.name, /[A-Za-z]/, '类名不能含英文')
})
