/**
 * The bundled open-pstack pack must be served in place as a `custom` root.
 * A copy into a user skill root would be a second, drifting copy of the same
 * skills, so this test pins the in-place contract.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createLocalProvider, PROVIDER_NAME } from '../lib/local-skills.js'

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
