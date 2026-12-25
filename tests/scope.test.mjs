/**
 * Project isolation lives in the provider, not in the filesystem: a scoped
 * skill is simply not listed to a session started outside its workspaces.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { scopeOf, setScope, visibleAt, reconcileSkills } from '../lib/state.js'
import { createLocalProvider } from '../lib/local-skills.js'

test('scope: default is global, scoped needs at least one root', () => {
  const state = {}
  assert.deepEqual(scopeOf(state, 'any'), { mode: 'global', roots: [] })

  setScope(state, 'demo', { mode: 'scoped', roots: ['/w/one'] })
  assert.deepEqual(scopeOf(state, 'demo'), { mode: 'scoped', roots: ['/w/one'] })

  // A scoped skill with no roots would vanish everywhere; keep it global.
  setScope(state, 'demo', { mode: 'scoped', roots: [] })
  assert.deepEqual(scopeOf(state, 'demo'), { mode: 'global', roots: [] })
  assert.equal(state.scopes.demo, undefined, '默认值不写盘')
})

test('visibleAt matches the root itself and anything below it', () => {
  const scope = { mode: 'scoped', roots: ['/w/one'] }
  assert.equal(visibleAt(scope, '/w/one'), true)
  assert.equal(visibleAt(scope, '/w/one/deep/er'), true)
  assert.equal(visibleAt(scope, '/w/one-ish'), false, '前缀相同的兄弟目录不算命中')
  assert.equal(visibleAt(scope, '/w/two'), false)
  assert.equal(visibleAt(scope, ''), true, '没有 cwd 时不要一刀切藏起来')
  assert.equal(visibleAt({ mode: 'global', roots: [] }, '/anywhere'), true)
})

test('scope: the blacklist is the exact inverse of the whitelist', () => {
  const state = {}
  setScope(state, 'demo', { mode: 'except', roots: ['/w/one'] })
  assert.deepEqual(scopeOf(state, 'demo'), { mode: 'except', roots: ['/w/one'] })
  const scope = scopeOf(state, 'demo')
  // Excluded means excluded for the whole subtree, and nowhere else.
  assert.equal(visibleAt(scope, '/w/one'), false)
  assert.equal(visibleAt(scope, '/w/one/deep/er'), false)
  assert.equal(visibleAt(scope, '/w/one-ish'), true, '前缀相同的兄弟目录不算命中')
  assert.equal(visibleAt(scope, '/w/two'), true)
  assert.equal(visibleAt(scope, ''), true, '没有 cwd 时不要一刀切藏起来')
  // An empty blacklist restricts nothing, so it is not worth storing.
  setScope(state, 'demo', { mode: 'except', roots: [] })
  assert.deepEqual(scopeOf(state, 'demo'), { mode: 'global', roots: [] })
  assert.equal(state.scopes.demo, undefined)
})

test('provider switches a scoped skill off outside its workspaces instead of dropping it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scope-prov-'))
  const skillDir = path.join(dir, 'demo')
  fs.mkdirSync(skillDir)
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: demo\ndescription: 演示\n---\n正文\n')

  const scopes = { demo: { mode: 'scoped', roots: ['/w/one'] } }
  let registered = null
  const ctx = {
    get: (key) => (key === 'skills'
      ? { registerProvider: (f) => { registered = f({ signal: new AbortController().signal, invalidate() {} }); return () => {} } }
      : false),
    emit() {},
  }
  const instance = createLocalProvider(ctx, {
    roots: [dir],
    scopeOf: (n) => scopes[n] || { mode: 'global', roots: [] },
    workspaceRoots: () => ['/w/one', '/w/two'],
  })
  try {
    const inside = await registered.list({ cwd: '/w/one/sub' })
    assert.deepEqual(inside.candidates.map((c) => c.name), ['demo'], '命中工作区内应可见')
    assert.equal(inside.candidates[0].invocation.modelInvocable, true)

    // 关键契约：工作区外仍然「列出」，但两个调用开关都关掉。
    // 直接不列是遮不住的——宿主自带的扫描器还会另外提供一份同名技能，
    // 注册表按 rank 取第一个同名候选，不列就等于把位置让给宿主那份。
    const outside = await registered.list({ cwd: '/w/two' })
    assert.deepEqual(outside.candidates.map((c) => c.name), ['demo'], '必须仍然列出，否则遮不住宿主那份同名副本')
    assert.equal(outside.candidates[0].invocation.modelInvocable, false, '模型不可调用才算隔离')
    assert.equal(outside.candidates[0].invocation.userInvocable, false, '用户也不该从斜杠菜单摸到它')

    const noCwd = await registered.list({})
    assert.deepEqual(noCwd.candidates.map((c) => c.name), ['demo'], '无 cwd 时保守放行')
    assert.equal(noCwd.candidates[0].invocation.modelInvocable, true)

    // 工作区之外（管理页、宿主自身上下文）不是隔离语境，不能把技能藏起来
    const outsideAll = await registered.list({ cwd: '/elsewhere/notes' })
    assert.deepEqual(outsideAll.candidates.map((c) => c.name), ['demo'],
      '不在任何工作区里时应当放行，否则管理页会看不见自己刚设过作用域的技能')
    assert.equal(outsideAll.candidates[0].invocation.modelInvocable, true)

    assert.ok(await registered.get({ name: 'demo' }, { cwd: '/w/one' }))
    assert.equal(await registered.get({ name: 'demo' }, { cwd: '/w/two' }), undefined,
      'get() 也要跟着作用域走，不能绕过')
  } finally {
    instance.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a scoped skill survives a complete snapshot that cannot see it', () => {
  // 作用域过滤会让技能从别的会话的快照里消失，这不是「技能被删了」。
  // 早期实现把这种情况当成删除，读一次快照就把作用域清空，等于隔离自我取消。
  const state = { assignments: {}, newly: {}, known: [], tiers: {}, scopes: { demo: { mode: 'scoped', roots: ['/w/one'] } } }
  reconcileSkills(state, [{ name: 'other', description: '别的技能' }], Date.now(), true)
  assert.deepEqual(scopeOf(state, 'demo'), { mode: 'scoped', roots: ['/w/one'] },
    '不可见的技能不得被当成已删除')
})
