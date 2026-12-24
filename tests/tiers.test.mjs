/**
 * Five tiers replace per-file switches: the plugin owns each skill's
 * availability, SKILL.md is never rewritten, and a tier change shows up on the
 * next listing without a rescan.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  TIERS, DEFAULT_TIER, isTier, tierOf, setTier, flagsForTier,
} from '../lib/state.js'
import { toCard } from '../lib/catalog.js'
import { createLocalProvider, PROVIDER_NAME } from '../lib/local-skills.js'

test('tiers: default, store, and reset', () => {
  assert.deepEqual(TIERS, ['on', 'name-only', 'user-only', 'ask', 'off'])
  assert.equal(DEFAULT_TIER, 'on')
  assert.equal(isTier('bogus'), false)

  const state = {}
  assert.equal(tierOf(state, 'anything'), 'on', 'an unset skill is fully available')

  assert.equal(setTier(state, 'demo', 'off'), true)
  assert.equal(tierOf(state, 'demo'), 'off')

  // The default is deleted rather than written, so state stays small.
  setTier(state, 'demo', 'on')
  assert.equal(state.tiers.demo, undefined)
  assert.equal(tierOf(state, 'demo'), 'on')

  assert.equal(setTier(state, 'demo', 'nope'), false)
})

test('flagsForTier maps each tier to registry flags', () => {
  assert.deepEqual(flagsForTier('on'), { modelInvocable: true, userInvocable: true })
  assert.deepEqual(flagsForTier('name-only'), { modelInvocable: true, userInvocable: true })
  assert.deepEqual(flagsForTier('ask'), { modelInvocable: true, userInvocable: true })
  assert.deepEqual(flagsForTier('user-only'), { modelInvocable: false, userInvocable: true })
  assert.deepEqual(flagsForTier('off'), { modelInvocable: false, userInvocable: false })
})

test('toCard follows the tier for our own skills, the file for foreign ones', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tier-card-'))
  const f = path.join(tmp, 'SKILL.md')
  fs.writeFileSync(f, '---\nname: demo\ndescription: 测试\nuser-invocable: false\n---\nbody\n')

  // Our provider serves it: the tier wins, so a file that says "user cannot
  // invoke" still shows as fully on (that is the chosen behaviour).
  const ours = toCard({ name: 'demo', path: f, source: 'custom', provider: PROVIDER_NAME }, { categories: [] })
  assert.equal(ours.tier, 'on')
  assert.equal(ours.modelInvocable, true)
  assert.equal(ours.userInvocable, true, 'the tier overrides the file switch')

  // Switching to user-only hides it from the model but keeps it clickable.
  const userOnly = toCard(
    { name: 'demo', path: f, source: 'custom', provider: PROVIDER_NAME },
    { categories: [], tiers: { demo: 'user-only' } },
  )
  assert.equal(userOnly.modelInvocable, false)
  assert.equal(userOnly.userInvocable, true)

  // A foreign provider cannot be overridden by us, so its file flags stand.
  const foreign = toCard(
    { name: 'demo', path: f, source: 'user-agents', provider: 'filesystem' },
    { categories: [], tiers: { demo: 'on' } },
  )
  assert.equal(foreign.tier, null)
  assert.equal(foreign.userInvocable, false, 'foreign skills report their real flags')
})

test('provider applies the live tier without a rescan', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tier-prov-'))
  const skillDir = path.join(dir, 'demo')
  fs.mkdirSync(skillDir)
  fs.writeFileSync(
    path.join(skillDir, 'SKILL.md'),
    '---\nname: demo\ndescription: 演示技能\n---\nbody\n',
  )

  const tiers = { demo: 'on' }
  let registered = null
  const ctx = {
    get: (key) => (key === 'skills'
      ? { registerProvider: (factory) => { registered = factory({ signal: new AbortController().signal, invalidate() {} }); return () => {} } }
      : false),
    emit() {},
  }
  const instance = createLocalProvider(ctx, { roots: null, extraRoots: [dir], tierOf: (n) => tiers[n] })
  try {
    const before = await registered.list({})
    const b = before.candidates.find((c) => c.name === 'demo')
    assert.equal(b.invocation.modelInvocable, true)

    // Flip the tier in place: no rescan() call.
    tiers.demo = 'off'
    const after = await registered.list({})
    const a = after.candidates.find((c) => c.name === 'demo')
    assert.equal(a.invocation.modelInvocable, false, 'list() must read the tier live')
    assert.equal(a.invocation.userInvocable, false)

    tiers.demo = 'user-only'
    const third = await registered.list({})
    const t = third.candidates.find((c) => c.name === 'demo')
    assert.equal(t.invocation.modelInvocable, false)
    assert.equal(t.invocation.userInvocable, true)

    const def = await registered.get({ name: 'demo' }, {})
    assert.equal(def.invocation.userInvocable, true, 'get() must read the tier too')
  } finally {
    instance.dispose()
  }
})

test('name-only keeps a non-empty description, and the card still shows the text', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tier-nameonly-'))
  const hidden = path.join(dir, 'demo')
  const bare = path.join(dir, 'bare')
  fs.mkdirSync(hidden)
  fs.mkdirSync(bare)
  const hiddenFile = path.join(hidden, 'SKILL.md')
  fs.writeFileSync(hiddenFile, '---\nname: demo\ndescription: 演示技能\n---\nbody\n')
  fs.writeFileSync(path.join(bare, 'SKILL.md'), '---\nname: bare\n---\nbody\n')

  let registered = null
  const ctx = {
    get: (key) => (key === 'skills'
      ? { registerProvider: (factory) => { registered = factory({ signal: new AbortController().signal, invalidate() {} }); return () => {} } }
      : false),
    emit() {},
  }
  const instance = createLocalProvider(ctx, {
    roots: null,
    extraRoots: [dir],
    tierOf: (n) => (n === 'demo' ? 'name-only' : undefined),
  })
  try {
    const listed = await registered.list({})
    const d = listed.candidates.find((c) => c.name === 'demo')
    assert.equal(d.description, 'demo', 'a hidden description degrades to the name, never an empty string')
    const b = listed.candidates.find((c) => c.name === 'bare')
    assert.equal(b.description, 'bare', 'a SKILL.md without a description must not be rejected either')

    const def = await registered.get({ name: 'demo' }, {})
    assert.equal(def.description, '演示技能', 'loading the skill still reports the real text')

    const card = toCard(
      { name: 'demo', path: hiddenFile, source: 'custom', provider: PROVIDER_NAME, description: 'demo' },
      { categories: [], tiers: { demo: 'name-only' } },
    )
    assert.equal(card.description, '演示技能', 'the card reads the hidden description back from the file')
  } finally {
    instance.dispose()
  }
})
