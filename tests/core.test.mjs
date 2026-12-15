import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { patchInvocation, readInvocationFlags, hasFrontmatter, writeInvocationFile } from '../lib/frontmatter.js'
import { classify, DEFAULT_CATEGORIES } from '../lib/categories.js'
import { createStateStore, reconcileSkills, isNewSkill, setAssignment, addCategory, deleteCategory, reorderCategories, NEW_TTL_MS } from '../lib/state.js'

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
  assert.equal(classify({ name: 'my-ui-helper', description: 'design system palette typography' }), 'design')
  assert.equal(classify({ name: 'security-audit', description: 'review code quality and test coverage' }), 'review')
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

test('category CRUD helpers work and preserve manual assignments', () => {
  const state = { categories: DEFAULT_CATEGORIES.map((c) => ({ ...c, keywords: [...c.keywords] })), assignments: {}, known: [], newly: {}, bootstrapped: true }
  const c = addCategory(state, '数据工具', ['sql'])
  assert.ok(c && c.id)
  assert.equal(setAssignment(state, 'a', c.id, 'manual'), true)
  assert.equal(state.assignments.a.mode, 'manual')
  assert.equal(deleteCategory(state, c.id), true)
  assert.equal(state.assignments.a.categoryId, 'other')
  assert.equal(deleteCategory(state, 'other'), false)
  assert.equal(deleteCategory(state, 'official-skills'), false)
  assert.equal(deleteCategory(state, 'third-party-plugin-skills'), false)
  assert.equal(reorderCategories(state, state.categories.map((x) => x.id).reverse()), true)
})
