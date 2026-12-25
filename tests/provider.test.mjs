/**
 * The bundled open-pstack pack must be served in place as a `custom` root.
 * A copy into a user skill root would be a second, drifting copy of the same
 * skills, so this test pins the in-place contract.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createLocalProvider, defaultRoots, PROVIDER_NAME } from '../lib/local-skills.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const pluginDir = path.resolve(here, '..')
const bundledDir = path.join(pluginDir, 'bundled', 'open-pstack', 'skills')

function expectedNames() {
  return fs
    .readdirSync(bundledDir, { withFileTypes: true })
    .filter((ent) => ent.isDirectory() && fs.existsSync(path.join(bundledDir, ent.name, 'SKILL.md')))
    .map((ent) => ent.name)
    .sort()
}

/** Captures the provider the plugin registers on ctx.skills. */
function mount(options) {
  const controller = new AbortController()
  let registered = null
  const ctx = {
    get(key) {
      if (key !== 'skills') return false
      return {
        registerProvider(factory) {
          registered = factory({ signal: controller.signal, invalidate() {} })
          return () => { registered = null }
        },
      }
    },
    emit() {},
  }
  const instance = createLocalProvider(ctx, options)
  assert.ok(registered, 'the local provider must register itself on ctx.skills')
  return { instance, provider: registered }
}

test('bundled pack is served in place as a custom root', async () => {
  const { instance, provider } = mount({ roots: null, extraRoots: [bundledDir] })
  try {
    const listed = await provider.list({})
    const custom = listed.candidates.filter((c) => c.source === 'custom')
    assert.ok(custom.length > 0, 'expected candidates from the bundled pack')
    for (const candidate of custom) {
      assert.equal(candidate.source, 'custom')
      assert.equal(candidate.rank, 300)
      assert.equal(candidate.provider, PROVIDER_NAME)
      assert.equal(typeof candidate.invocation.modelInvocable, 'boolean')
      assert.equal(typeof candidate.invocation.userInvocable, 'boolean')
    }
    assert.deepEqual(
      custom.map((c) => c.name).sort(),
      expectedNames(),
      'every bundled skill directory must appear exactly once',
    )
  } finally {
    instance.dispose()
  }
})

test('bundled pack get() returns content and a resource base', async () => {
  const { instance, provider } = mount({ roots: null, extraRoots: [bundledDir] })
  try {
    const listed = await provider.list({})
    const first = listed.candidates.find((c) => c.source === 'custom')
    assert.ok(first, 'need at least one bundled candidate')
    const definition = await provider.get(first, {})
    assert.ok(definition, 'get() must resolve a known candidate')
    assert.notEqual(definition.content.trim(), '')
    assert.equal(definition.source, 'custom')
    assert.equal(definition.resourceBase.kind, 'directory')
    assert.ok(fs.existsSync(definition.path))
    assert.equal(await provider.get({ name: 'no-such-skill' }, {}), undefined)
  } finally {
    instance.dispose()
  }
})

test('default roots still cover the user skill directories', async () => {
  const { instance, provider } = mount({ extraRoots: [bundledDir] })
  try {
    const listed = await provider.list({})
    const sources = new Set(listed.candidates.map((c) => c.source))
    assert.ok(sources.has('custom'), 'bundled pack must stay registered alongside the defaults')
    for (const source of sources) {
      assert.ok(
        ['custom', 'user-dsh', 'user-agents'].includes(source),
        `unexpected source ${source}`,
      )
    }
  } finally {
    instance.dispose()
  }
})

test('own roots rank below the host scanner so our flags win a duplicate', () => {
  // 宿主自带的技能扫描器把 ~/.DSH/skills 记 400、~/.agents/skills 记 500，
  // 且完全不看作用域。同名技能由注册表按 rank 取第一个，打平则先注册的一方赢，
  // 所以插件自有根的 rank 必须严格更低，否则「关掉调用开关」这件事轮不到我们说了算。
  // 按顺序取而不是按 source 名字取：产品名在这份代码里是变量，写死字符串会在
  // 换版本时静默失效。
  const [harnessRoot, agentsRoot] = defaultRoots()
  assert.equal(defaultRoots().length, 2, '自有根就这两个')
  assert.ok(harnessRoot.rank < 400, 'harness 用户技能目录必须压过宿主的 400')
  assert.ok(agentsRoot.rank < 500, '.agents 技能目录必须压过宿主的 500')
  assert.ok(harnessRoot.rank < agentsRoot.rank,
    '两个自有根之间维持原来的先后：harness 目录优先于 .agents 目录')
})

test('a managed root is served as custom rank 300, like the bundled pack', async () => {
  // 技能一旦落在 ~/.agents/skills 或宿主技能目录，预设层的同名副本就盖住我们，
  // 开关全部失效。所以插件自己收留的技能必须放在宿主不扫的目录里，按 custom 根
  // 提供，和内置包同一个消费方式。
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'managed-root-'))
  fs.mkdirSync(path.join(dir, 'demo'))
  fs.writeFileSync(path.join(dir, 'demo', 'SKILL.md'), '---\nname: demo\ndescription: 演示\n---\n正文\n')
  const { instance, provider } = mount({ roots: null, extraRoots: [dir] })
  try {
    const listed = await provider.list({})
    const own = listed.candidates.find((c) => c.name === 'demo')
    assert.ok(own, 'managed root 里的技能必须被列出')
    assert.equal(own.source, 'custom')
    assert.equal(own.rank, 300)
    assert.equal(own.provider, PROVIDER_NAME)
    const loaded = await provider.get(own, {})
    assert.equal(loaded.content.includes('正文'), true, 'get() 要能读到正文')
  } finally {
    instance.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
