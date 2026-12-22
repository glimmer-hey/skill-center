import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'

import { createRoutes, ROUTE_PREFIX } from '../lib/routes.js'
import { createStateStore } from '../lib/state.js'
import { readInvocationFlags } from '../lib/frontmatter.js'

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'smc-route-')) }

function makeHarness(files, harnessHome, extras = {}) {
  const records = files.map((f) => ({ ...f }))
  const registry = {
    async snapshot() {
      return {
        complete: true,
        skills: records.map((r) => ({
          name: r.name, description: r.description, whenToUse: r.whenToUse || '', source: r.source,
          provider: r.provider || 'skill-filesystem', path: r.path,
          invocation: readInvocationFlags(fs.readFileSync(r.path, 'utf8')),
        })),
      }
    },
    async get(name) {
      const r = records.find((x) => x.name === name)
      if (!r) return undefined
      return { name: r.name, description: r.description, content: fs.readFileSync(r.path, 'utf8'), metadata: {} }
    },
    invalidateCache() {},
  }
  const ctx = {
    skills: registry,
    get(name) { return name === 'workingDirectory' ? { defaultDirectory: harnessHome } : undefined },
    emit() {},
  }
  const store = createStateStore(path.join(harnessHome, 'skill-management-center'))
  const runtime = { revision: 0 }
  const market = { getStatus: () => ({ synced: false, count: 0, lastSyncAt: null }), sync: async () => ({ ok: true, count: 0 }), list: () => ({ total: 0, items: [] }), install: async () => ({ ok: false }) }
  return { ctx, registry, store, runtime, market, routes: createRoutes({ ctx, store, runtime, market, ...extras }) }
}

async function call(routes, name, { method = 'GET', url = '', body, remote = '127.0.0.1' } = {}) {
  const route = routes.find((r) => r.path === `${ROUTE_PREFIX}/${name}`)
  assert.ok(route, 'route exists: ' + name)
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])
  req.method = method
  req.url = `/api/skill-management-center/${name}${url}`
  req.headers = { host: 'localhost:1' }
  req.socket = { remoteAddress: remote }
  const out = { status: 0, body: undefined, headers: undefined }
  const res = {
    writableEnded: false,
    writeHead(s, h) { out.status = s; out.headers = h },
    end(t) { out.body = t ? JSON.parse(t) : undefined; this.writableEnded = true },
  }
  await route.handler(req, res)
  return out
}

function makeSkill(harnessHome, name, text) {
  const dir = path.join(harnessHome, 'skills', name)
  fs.mkdirSync(dir, { recursive: true })
  const p = path.join(dir, 'SKILL.md')
  fs.writeFileSync(p, text)
  return { name, description: 'desc', source: 'user-agents', path: p }
}

test('snapshot -> toggle -> master switch on real temp files', async () => {
  const home = tmpdir()
  const a = makeSkill(home, 'alpha', '---\nname: alpha\ndescription: 测试一个东西\n---\nbody alpha\n')
  const b = makeSkill(home, 'beta', '---\nname: beta\ndescription: 文档写作 helper\n---\nbody beta\n')
  const { routes, store, runtime } = makeHarness([a, b], home)

  const snap0 = await call(routes, 'snapshot')
  assert.equal(snap0.status, 200)
  assert.equal(snap0.body.total, 2)
  assert.equal(snap0.body.skills.every((s) => s.modelInvocable), true)
  assert.ok(snap0.body.categories.length >= 8)

  const off = await call(routes, 'set-invocation', { method: 'POST', body: { name: 'alpha', field: 'model', value: false } })
  assert.equal(off.body.ok, true)
  assert.equal(readInvocationFlags(fs.readFileSync(a.path, 'utf8')).modelInvocable, false)

  const snap1 = await call(routes, 'snapshot')
  const alpha = snap1.body.skills.find((s) => s.name === 'alpha')
  assert.equal(alpha.modelInvocable, false)
  assert.equal(snap1.body.categories.some((c) => c.mixed), true)

  const master = await call(routes, 'category-master', { method: 'POST', body: { categoryId: alpha.categoryId, value: true } })
  assert.equal(master.body.ok, true)
  assert.ok(master.body.changed.includes('alpha'))
  assert.equal(readInvocationFlags(fs.readFileSync(a.path, 'utf8')).modelInvocable, true)

  const notFound = await call(routes, 'detail', { url: '?name=nope' })
  assert.equal(notFound.status, 404)
  const detail = await call(routes, 'detail', { url: '?name=alpha' })
  assert.equal(detail.body.ok, true)
  assert.match(detail.body.content, /body alpha/)
})

test('read-only source refuses switch; guard rejects non-loopback', async () => {
  const home = tmpdir()
  const a = makeSkill(home, 'alpha', '---\nname: alpha\ndescription: d\n---\n')
  const { routes } = makeHarness([{ ...a, source: 'bundled' }], home)
  const r = await call(routes, 'set-invocation', { method: 'POST', body: { name: 'alpha', field: 'model', value: false } })
  assert.equal(r.body.ok, false)
  assert.equal(r.body.code, 'READ_ONLY')
  const denied = await call(routes, 'snapshot', { remote: '10.0.0.8' })
  assert.equal(denied.status, 403)
})

test('principle skill is an ordinary writable user skill with normal switches', async () => {
  const home = tmpdir()
  const principle = makeSkill(home, 'principle-attack-the-premise', '---\nname: principle-attack-the-premise\ndescription: 原则\nuser-invocable: false\n---\nbody\n')
  const editable = makeSkill(home, 'alpha', '---\nname: alpha\ndescription: d\n---\nbody\n')
  const { routes } = makeHarness([principle, editable], home)

  const snap = await call(routes, 'snapshot')
  const p = snap.body.skills.find((s) => s.name === 'principle-attack-the-premise')
  assert.equal(p.invocationLocked, undefined)
  assert.equal(p.lockReason, undefined)
  assert.equal(p.modelInvocable, true)
  assert.equal(p.userInvocable, false)
  assert.equal(p.invocationMode, 'model-only')
  assert.equal(p.writable, true)

  const switched = await call(routes, 'set-invocation', { method: 'POST', body: { name: 'principle-attack-the-premise', field: 'model', value: false } })
  assert.equal(switched.body.ok, true)
  assert.equal(readInvocationFlags(fs.readFileSync(principle.path, 'utf8')).modelInvocable, false)

  const master = await call(routes, 'category-master', { method: 'POST', body: { categoryId: p.categoryId, value: true } })
  assert.equal(master.body.ok, true)
  assert.ok(master.body.changed.includes('principle-attack-the-premise'))
  assert.equal(master.body.skipped.some((x) => x.name === 'principle-attack-the-premise'), false)
  assert.equal(readInvocationFlags(fs.readFileSync(principle.path, 'utf8')).modelInvocable, true)
  assert.equal(readInvocationFlags(fs.readFileSync(editable.path, 'utf8')).modelInvocable, true)

  const userOn = await call(routes, 'set-invocation', { method: 'POST', body: { name: 'principle-attack-the-premise', field: 'user', value: true } })
  assert.equal(userOn.body.ok, true)
  const flags = readInvocationFlags(fs.readFileSync(principle.path, 'utf8'))
  assert.equal(flags.modelInvocable, true)
  assert.equal(flags.userInvocable, true)
})

test('new skill appears with isNew after baseline; set-category is manual', async () => {
  const home = tmpdir()
  const a = makeSkill(home, 'alpha', '---\nname: alpha\ndescription: d\n---\n')
  const h = makeHarness([a], home)
  const s0 = await call(h.routes, 'snapshot')
  assert.equal(s0.body.newCount, 0)
  const c = makeSkill(home, 'gamma', '---\nname: gamma\ndescription: design helper\n---\n')
  h.registry.snapshot = (async () => ({ complete: true, skills: [a, c].map((r) => ({
    name: r.name, description: r.description, whenToUse: '', source: r.source, provider: 'skill-filesystem', path: r.path,
    invocation: readInvocationFlags(fs.readFileSync(r.path, 'utf8')),
  })) }))
  const s1 = await call(h.routes, 'snapshot')
  assert.equal(s1.body.newCount, 1)
  assert.equal(s1.body.skills.find((s) => s.name === 'gamma').isNew, true)
  const set = await call(h.routes, 'set-category', { method: 'POST', body: { name: 'gamma', categoryId: 'writing' } })
  assert.equal(set.body.ok, true)
  const s2 = await call(h.routes, 'snapshot')
  const g = s2.body.skills.find((s) => s.name === 'gamma')
  assert.equal(g.categoryId, 'writing')
  assert.equal(g.categoryMode, 'manual')
})

test('snapshot exposes source-specific update channels and open-pstack pack summary', async () => {
  const home = tmpdir()
  const official = { ...makeSkill(home, 'office', '---\nname: office\ndescription: office\n---\n'), source: 'bundled', provider: 'dsh-office' }
  const plugin = { ...makeSkill(home, 'guizang-voice', '---\nname: guizang-voice\ndescription: voice\n---\n'), source: 'bundled', provider: 'guizang-design' }
  const user = makeSkill(home, 'tdd', '---\nname: tdd\ndescription: tdd\n---\n')
  const pack = { id: 'open-pstack', managedSkills: ['tdd'], installedVersion: '0.9.188' }
  const packs = {
    getPack: () => pack,
    summaries: () => [{ id: 'open-pstack', packageName: 'open-pstack', installedVersion: '0.9.188', managedCount: 1, excluded: ['make-bot-ui'], repo: 'https://github.com/michael-denyer/pstack-claude', lastUpdate: { status: 'completed', message: 'ok' } }],
  }
  const { routes } = makeHarness([official, plugin, user], home, { packs })
  const snap = await call(routes, 'snapshot')
  assert.equal(snap.body.packs[0].installedVersion, '0.9.188')
  const by = Object.fromEntries(snap.body.skills.map((s) => [s.name, s]))
  assert.equal(by.office.updateSource.updateLabel, '随 DSH 或官方插件更新')
  assert.match(by['guizang-voice'].updateSource.updateLabel, /guizang-design/)
  assert.equal(by.tdd.updateSource.key, 'open-pstack')
  assert.equal(by.tdd.updateSource.updateLabel, 'open-pstack@0.9.188')
})

test('classification overrides steer auto assignments but never override manual categories', async () => {
  const home = tmpdir()
  const a = makeSkill(home, 'alpha', '---\nname: alpha\ndescription: hello\n---\n')
  const h = makeHarness([a], home)
  const s0 = await call(h.routes, 'snapshot')
  assert.equal(s0.body.skills[0].categoryMode, 'auto')
  const overrideFile = path.join(home, 'skill-management-center', 'classification-overrides.json')
  fs.writeFileSync(overrideFile, JSON.stringify({ alpha: 'testing' }))
  const s1 = await call(h.routes, 'snapshot')
  assert.equal(s1.body.skills[0].categoryId, 'testing')
  assert.equal(s1.body.skills[0].categoryMode, 'auto')
  const manual = await call(h.routes, 'set-category', { method: 'POST', body: { name: 'alpha', categoryId: 'writing' } })
  assert.equal(manual.body.ok, true)
  fs.writeFileSync(overrideFile, JSON.stringify({ alpha: 'design' }))
  const s2 = await call(h.routes, 'snapshot')
  assert.equal(s2.body.skills[0].categoryId, 'writing')
  assert.equal(s2.body.skills[0].categoryMode, 'manual')
})

test('source-index master toggles only the matching two-level group', async () => {
  const home = tmpdir()
  const browser = makeSkill(home, 'autoglm-browser-agent', '---\nname: autoglm-browser-agent\ndescription: browser\n---\n')
  const plain = makeSkill(home, 'alpha', '---\nname: alpha\ndescription: plain\n---\n')
  const { routes } = makeHarness([browser, plain], home)
  await call(routes, 'snapshot')
  const r = await call(routes, 'category-master', {
    method: 'POST',
    body: { indexMode: 'source', level1Id: 'external', leafKey: 'external--browser', value: false },
  })
  assert.equal(r.body.ok, true)
  assert.ok(r.body.changed.includes('autoglm-browser-agent'))
  assert.equal(r.body.changed.includes('alpha'), false)
  assert.equal(readInvocationFlags(fs.readFileSync(browser.path, 'utf8')).modelInvocable, false)
  assert.equal(readInvocationFlags(fs.readFileSync(plain.path, 'utf8')).modelInvocable, true)
})

test('skill-pack source index exposes function grandchildren and their master switch is writable', async () => {
  const home = tmpdir()
  const p1 = makeSkill(home, 'principle-attack-the-premise', '---\nname: principle-attack-the-premise\ndescription: 验证前提\n---\n')
  const p2 = makeSkill(home, 'principle-foundational-thinking', '---\nname: principle-foundational-thinking\ndescription: 基础建模\n---\n')
  const wf = makeSkill(home, 'tdd', '---\nname: tdd\ndescription: 测试驱动\n---\n')
  const pack = { id: 'open-pstack', managedSkills: ['principle-attack-the-premise', 'principle-foundational-thinking', 'tdd'], installedVersion: '0.9.188' }
  const packs = { getPack: () => pack, summaries: () => [] }
  const { routes } = makeHarness([p1, p2, wf], home, { packs })
  const snap = await call(routes, 'snapshot')
  const packNode = snap.body.sourceIndex.find((n) => n.id === 'skill-pack')
  const principles = packNode.children.find((c) => c.id === 'skill-pack--principles')
  assert.deepEqual(principles.children.map((c) => c.functionCategoryId).sort(), ['principle-design', 'principle-verify'])
  const r = await call(routes, 'category-master', {
    method: 'POST',
    body: { indexMode: 'source', level1Id: 'skill-pack', leafKey: 'skill-pack--principles', functionCategoryId: 'principle-verify', value: false },
  })
  assert.equal(r.body.ok, true)
  assert.deepEqual(r.body.changed, ['principle-attack-the-premise'])
  assert.equal(readInvocationFlags(fs.readFileSync(p1.path, 'utf8')).modelInvocable, false)
  assert.equal(readInvocationFlags(fs.readFileSync(p2.path, 'utf8')).modelInvocable, true)
  assert.equal(readInvocationFlags(fs.readFileSync(wf.path, 'utf8')).modelInvocable, true)
})


test('snapshot group switches reflect readonly mixed rows and keep real counts after master toggle', async () => {
  const home = tmpdir()
  const bundledA = { name: 'alpha', description: '第三方技能 A', source: 'bundled', provider: 'guizang-design', path: path.join(home, 'guizang-a', 'SKILL.md') }
  fs.mkdirSync(path.dirname(bundledA.path), { recursive: true })
  fs.writeFileSync(bundledA.path, '---\nname: alpha\ndescription: 第三方技能 A\n---\n')
  const b = { name: 'beta', description: '第三方技能 B', source: 'bundled', provider: 'guizang-design', path: path.join(home, 'guizang-b', 'SKILL.md') }
  fs.mkdirSync(path.dirname(b.path), { recursive: true })
  fs.writeFileSync(b.path, '---\nname: beta\ndescription: 第三方技能 B\ndisable-model-invocation: true\n---\n')
  const userA = makeSkill(home, 'browser-one', '---\nname: browser-one\ndescription: browser 自动化\n---\n')
  const userB = makeSkill(home, 'browser-two', '---\nname: browser-two\ndescription: browser 自动化\ndisable-model-invocation: true\n---\n')
  const { routes, runtime } = makeHarness([bundledA, b, userA, userB], home)
  const s0 = await call(routes, 'snapshot')
  assert.equal(s0.status, 200)
  const third = s0.body.sourceIndex.find((n) => n.id === 'third-party-plugin')
  assert.deepEqual({ state: third.state, count: third.count, on: third.onCount, off: third.offCount, writable: third.writableCount, mixed: third.mixed }, { state: 'read-only', count: 2, on: 1, off: 1, writable: 0, mixed: false })
  const external = s0.body.sourceIndex.find((n) => n.id === 'external')
  assert.deepEqual({ state: external.state, count: external.count, on: external.onCount, off: external.offCount, writable: external.writableCount, mixed: external.mixed }, { state: 'mixed', count: 2, on: 1, off: 1, writable: 2, mixed: true })
  const extLeaf = external.children[0].id
  // Master toggles the source category owner: both browser skills live there; toggle the already-on set as true is a no-op, then turn all off to prove only intended scope changes.
  const noop = await call(routes, 'category-master', { method: 'POST', body: { indexMode: 'source', level1Id: 'external', leafKey: extLeaf, value: true } })
  assert.deepEqual(noop.body.changed, ['browser-two'])
  const change = await call(routes, 'category-master', { method: 'POST', body: { indexMode: 'source', level1Id: 'external', leafKey: extLeaf, value: false } })
  assert.equal(change.status, 200)
  assert.equal(change.body.ok, true)
  assert.deepEqual(change.body.changed.sort(), ['browser-one', 'browser-two'])
  const sA = await call(routes, 'snapshot')
  const extA = sA.body.sourceIndex.find((n) => n.id === 'external')
  assert.equal(extA.state, 'all-off')
  const changeBack = await call(routes, 'category-master', { method: 'POST', body: { indexMode: 'source', level1Id: 'external', leafKey: extLeaf, value: true } })
  assert.equal(changeBack.status, 200)
  assert.equal(changeBack.body.ok, true)
  assert.deepEqual(changeBack.body.changed.sort(), ['browser-one', 'browser-two'])
  assert.equal(readInvocationFlags(fs.readFileSync(bundledA.path, 'utf8')).modelInvocable, true)
  const s1 = await call(routes, 'snapshot')
  const external1 = s1.body.sourceIndex.find((n) => n.id === 'external')
  assert.equal(external1.state, 'all-on')
  assert.equal(external1.onCount, 2)
  assert.equal(external1.mixed, false)
  // role=switch semantics in native AX are tested via this exact data contract.
  assert.equal(readInvocationFlags(fs.readFileSync(bundledA.path, 'utf8')).modelInvocable, true)
})


test('master requests never mutate a read-only host or third-party group', async () => {
  const home = tmpdir()
  const inner = { name: 'guizang-ppt-skill', description: '第三方技能', source: 'bundled', provider: 'guizang-design', path: path.join(home, 'plugin', 'SKILL.md') }
  fs.mkdirSync(path.dirname(inner.path), { recursive: true })
  fs.writeFileSync(inner.path, '---\nname: guizang-ppt-skill\n---\n')
  const other = makeSkill(home, 'unrelated-local', '---\nname: unrelated-local\n---\n')
  const { routes } = makeHarness([inner, other], home)
  const before = fs.readFileSync(inner.path, 'utf8')
  const beforeOther = fs.readFileSync(other.path, 'utf8')
  for (const body of [
    { indexMode: 'source', level1Id: 'third-party-plugin', value: false },
    { indexMode: 'source', level1Id: 'third-party-plugin', leafKey: 'third-party-plugin--design-output', value: false },
  ]) {
    const r = await call(routes, 'category-master', { method: 'POST', body })
    assert.equal(r.status, 200)
    assert.equal(r.body.ok, true)
    assert.deepEqual(r.body.changed, [])
  }
  assert.equal(fs.readFileSync(inner.path, 'utf8'), before)
  assert.equal(fs.readFileSync(other.path, 'utf8'), beforeOther)
  const bad = await call(routes, 'category-master', { method: 'POST', body: { indexMode: 'source', level1Id: 'not-a-group', value: false } })
  assert.equal(bad.status, 400)
})

test('trash routes: list, restore and empty round-trip a deleted skill', async () => {
  const home = tmpdir()
  const userRoot = path.join(home, '.agents', 'skills')
  const appTrash = path.join(home, 'skill-center-trash')
  const systemTrash = path.join(home, '.Trash')
  const sk = makeSkill(home, 'demo', '---\nname: demo\ndescription: 演示\n---\nbody\n')
  const { routes } = makeHarness([sk], home, { harnessHome: home, userSkillsRoot: userRoot, appTrashDir: appTrash, trashDir: systemTrash })

  const before = await call(routes, 'trash-list')
  assert.equal(before.status, 200)
  assert.equal(before.body.items.length, 0)

  const del = await call(routes, 'delete-skill', { method: 'POST', body: { name: 'demo' } })
  assert.equal(del.body.ok, true)
  assert.equal(fs.existsSync(path.dirname(sk.path)), false)

  const listed = await call(routes, 'trash-list')
  assert.equal(listed.body.items.length, 1)
  assert.equal(listed.body.items[0].name, 'demo')

  const restored = await call(routes, 'trash-restore', { method: 'POST', body: { entry: listed.body.items[0].entry } })
  assert.equal(restored.body.ok, true)
  assert.equal(fs.existsSync(path.join(home, 'skills', 'demo', 'SKILL.md')), true)

  const del2 = await call(routes, 'delete-skill', { method: 'POST', body: { name: 'demo' } })
  assert.equal(del2.body.ok, true)
  const emptied = await call(routes, 'trash-empty', { method: 'POST', body: {} })
  assert.equal(emptied.body.ok, true)
  assert.equal(emptied.body.moved.length, 1)
  assert.equal(fs.readdirSync(systemTrash).length, 1)
})

test('create-skill writes into the user skills root and rejects bad input', async () => {
  const home = tmpdir()
  const userRoot = path.join(home, '.agents', 'skills')
  fs.mkdirSync(userRoot, { recursive: true })
  const { routes } = makeHarness([], home, { harnessHome: home, userSkillsRoot: userRoot })

  const ok = await call(routes, 'create-skill', { method: 'POST', body: { name: 'brand-new', description: '新技能', body: '# 用法' } })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.ok, true)
  assert.match(fs.readFileSync(path.join(userRoot, 'brand-new', 'SKILL.md'), 'utf8'), /name: brand-new/)

  const dup = await call(routes, 'create-skill', { method: 'POST', body: { name: 'brand-new', description: '重复' } })
  assert.equal(dup.body.ok, false)
  assert.equal(dup.body.code, 'EXISTS')

  const bad = await call(routes, 'create-skill', { method: 'POST', body: { name: 'Not Allowed', description: 'x' } })
  assert.equal(bad.body.ok, false)
  assert.equal(bad.body.code, 'BAD_NAME')
})

test('install-skill refuses a non-https link without writing anything', async () => {
  const home = tmpdir()
  const userRoot = path.join(home, '.agents', 'skills')
  fs.mkdirSync(userRoot, { recursive: true })
  const { routes } = makeHarness([], home, { harnessHome: home, userSkillsRoot: userRoot })

  const r = await call(routes, 'install-skill', { method: 'POST', body: { url: 'git@github.com:owner/repo.git' } })
  assert.equal(r.status, 200)
  assert.equal(r.body.ok, false)
  assert.equal(r.body.code, 'BAD_URL')
  assert.deepEqual(fs.readdirSync(userRoot), [])

  const missing = await call(routes, 'install-skill', { method: 'POST', body: {} })
  assert.equal(missing.status, 400)
})

test('trash restore puts the skill back into the category it was deleted from', async () => {
  const home = tmpdir()
  const userRoot = path.join(home, '.agents', 'skills')
  const appTrash = path.join(home, 'skill-center-trash')
  const sk = makeSkill(home, 'categorized', '---\nname: categorized\ndescription: 有分类\n---\nbody\n')
  const { routes, store } = makeHarness([sk], home, {
    harnessHome: home, userSkillsRoot: userRoot, appTrashDir: appTrash, trashDir: path.join(home, '.Trash'),
  })
  const state = store.load()
  state.assignments = state.assignments || {}
  state.assignments.categorized = { categoryId: 'code-quality', mode: 'manual' }
  store.save(state)

  const del = await call(routes, 'delete-skill', { method: 'POST', body: { name: 'categorized' } })
  assert.equal(del.body.ok, true)
  assert.equal(store.load().assignments.categorized, undefined, '删除时应清掉分类记录')

  const listed = await call(routes, 'trash-list')
  assert.equal(listed.body.items[0].categoryId, 'code-quality', '回收站记录里应留着分类')

  const back = await call(routes, 'trash-restore', { method: 'POST', body: { entry: listed.body.items[0].entry } })
  assert.equal(back.body.ok, true)
  const after = store.load().assignments.categorized
  assert.equal(after && after.categoryId, 'code-quality', '恢复后分类应还原')
  assert.equal(after && after.mode, 'manual')
})

test('install origin is recorded, cleared on delete and restored from trash', async () => {
  const home = tmpdir()
  const userRoot = path.join(home, '.agents', 'skills')
  const sk = makeSkill(home, 'linked-skill', '---\nname: linked-skill\ndescription: 来自链接\n---\nbody\n')
  const { routes, store } = makeHarness([sk], home, {
    harnessHome: home, userSkillsRoot: userRoot,
    appTrashDir: path.join(home, 'trash'), trashDir: path.join(home, '.Trash'),
  })

  const created = await call(routes, 'create-skill', { method: 'POST', body: { name: 'made-here', description: '本地新建' } })
  assert.equal(created.body.ok, true)
  assert.equal(store.load().installs['made-here'].kind, 'local', '新建技能要登记来源')

  // 已登记的技能被删除时，来源记录要跟着进回收站，并在恢复时回来。
  const state = store.load()
  state.installs['linked-skill'] = { kind: 'repo', source: 'https://github.com/o/r', detail: '', installedAt: new Date().toISOString() }
  store.save(state)

  const del = await call(routes, 'delete-skill', { method: 'POST', body: { name: 'linked-skill' } })
  assert.equal(del.body.ok, true)
  assert.equal(store.load().installs['linked-skill'], undefined, '删除后应清掉来源记录')

  const listed = await call(routes, 'trash-list')
  const back = await call(routes, 'trash-restore', { method: 'POST', body: { entry: listed.body.items[0].entry } })
  assert.equal(back.body.ok, true)
  const after = store.load().installs['linked-skill']
  assert.equal(after && after.kind, 'repo', '恢复后来源记录应还原')
  assert.equal(after && after.source, 'https://github.com/o/r')
})

test('update-skill refuses skills without an updatable origin', async () => {
  const home = tmpdir()
  const userRoot = path.join(home, '.agents', 'skills')
  fs.mkdirSync(userRoot, { recursive: true })
  const sk = makeSkill(home, 'no-origin', '---\nname: no-origin\n---\nbody\n')
  const { routes, store } = makeHarness([sk], home, {
    harnessHome: home, userSkillsRoot: userRoot,
    appTrashDir: path.join(home, 'trash'), trashDir: path.join(home, '.Trash'),
  })

  const none = await call(routes, 'update-skill', { method: 'POST', body: { name: 'no-origin' } })
  assert.equal(none.body.ok, false)
  assert.equal(none.body.code, 'NO_ORIGIN')

  const state = store.load()
  state.installs = { 'no-origin': { kind: 'local', source: '新建', installedAt: new Date().toISOString() } }
  store.save(state)
  const local = await call(routes, 'update-skill', { method: 'POST', body: { name: 'no-origin' } })
  assert.equal(local.body.ok, false)
  assert.equal(local.body.code, 'NO_UPSTREAM')

  const bad = await call(routes, 'update-skill', { method: 'POST', body: { name: 'Bad Name' } })
  assert.equal(bad.status, 400)
})
