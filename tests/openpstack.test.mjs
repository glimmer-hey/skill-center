import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

import {
  createPackStore, describeUpdateSource,
  mergeSkillFrontmatter, skillBodyHash, hashTree,
  installBundledSkillsIfMissing, inspectBundledSync, syncLocalWithBundled,
} from '../lib/openpstack.js'

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'smc-openpstack-')) }

function writeSkill(root, name, text, extra = {}) {
  const dir = path.join(root, name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), text)
  for (const [rel, value] of Object.entries(extra)) {
    const file = path.join(dir, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, value)
  }
  return dir
}

function makeTarball(root, { version, skills }) {
  const pkg = path.join(root, 'package')
  fs.mkdirSync(path.join(pkg, 'plugin', 'skills'), { recursive: true })
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: 'open-pstack', version }))
  for (const [name, spec] of Object.entries(skills)) {
    writeSkill(path.join(pkg, 'plugin', 'skills'), name, spec.text, spec.extra || {})
  }
  const tgz = path.join(root, `open-pstack-${version}.tgz`)
  const r = spawnSync('tar', ['-czf', tgz, '-C', root, 'package'], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return fs.readFileSync(tgz)
}

test('mergeSkillFrontmatter preserves localized description and invocation flags', () => {
  const local = '---\nname: tdd\ndescription: "中文简介"\ndisable-model-invocation: true\n---\nold body\n'
  const target = '---\nname: tdd\ndescription: "English description"\n---\nnew body\n'
  const merged = mergeSkillFrontmatter(local, target)
  assert.match(merged, /description: "中文简介"/)
  assert.match(merged, /disable-model-invocation: true/)
  assert.doesNotMatch(merged, /English description/)
  assert.match(merged, /new body/)
  assert.notEqual(skillBodyHash(merged), skillBodyHash(local))
  const principleLocal = '---\nname: principle-x\ndescription: "原则"\nuser-invocable: false\n---\nold principle\n'
  const principleTarget = '---\nname: principle-x\ndescription: "Rule"\nuser-invocable: false\n---\nnew principle\n'
  const pm = mergeSkillFrontmatter(principleLocal, principleTarget)
  assert.match(pm, /description: "原则"/)
  assert.match(pm, /user-invocable: false/)
  assert.match(pm, /new principle/)
})

test('describeUpdateSource shows official, third-party and open-pstack channels', () => {
  assert.equal(describeUpdateSource({ name: 'office', source: 'bundled', provider: 'dsh-office' }).updateLabel, '随 DSH 或官方插件更新')
  const third = describeUpdateSource({ name: 'guizang-voice', source: 'bundled', provider: 'guizang-design', path: '/Users/x/.dsh/profiles/desktop/node_modules/guizang/SKILL.md' })
  assert.match(third.updateLabel, /guizang-design/)
  assert.match(third.updateNote, /插件管理更新/)
  const pack = { managedSkills: ['tdd'], installedVersion: '0.9.181' }
  const p = describeUpdateSource({ name: 'tdd', source: 'user-agents', provider: 'universal-plugin-hub-skills', path: '/Users/x/.agents/skills/tdd/SKILL.md' }, pack)
  assert.equal(p.key, 'open-pstack')
  assert.equal(p.updateLabel, 'open-pstack@0.9.181')
  assert.equal(describeUpdateSource({ name: 'local-own', source: 'user-agents', provider: 'x' }, pack).updateLabel, '来源未登记')
})

test('bundled open-pstack payload can seed a fresh installation and sync updates into it', async () => {
  const tmp = tmpdir()
  const localRoot = path.join(tmp, 'agents', 'skills')
  const pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const payload = path.join(pluginDir, 'bundled', 'open-pstack', 'skills')
  assert.equal(fs.existsSync(path.join(payload, 'tdd', 'SKILL.md')), true)
  const bundledVersion = fs.readFileSync(path.join(pluginDir, 'bundled', 'open-pstack', 'VERSION'), 'utf8').trim()
  const installed = installBundledSkillsIfMissing(pluginDir, { userSkillsRoot: localRoot })
  assert.equal(installed, 69)
  assert.equal(fs.existsSync(path.join(localRoot, 'make-bot-ui')), false)
  const store = createPackStore(path.join(tmp, 'data'), {
    pluginDir, userSkillsRoot: localRoot, updateRoot: path.join(tmp, 'update'),
  })
  const pack = store.getPack()
  assert.equal(pack.installedVersion, bundledVersion)
  assert.equal(pack.managedSkills.length, 69)
  assert.equal(pack.bundledVersion, undefined)
  const summary = store.summaries()[0]
  assert.equal(summary.bundledVersion, bundledVersion)
  assert.equal(summary.bundledCount, 69)
  assert.deepEqual(inspectBundledSync(pluginDir, pack).missing, [])
  const inspect = inspectBundledSync(pluginDir, pack)
  assert.deepEqual(inspect.differing, [])

  // Simulate a plugin upgrade shipping newer skill contents and one removed skill.
  const tdd = path.join(localRoot, 'tdd', 'SKILL.md')
  fs.writeFileSync(tdd, fs.readFileSync(tdd, 'utf8') + '\nlocal stale line\n')
  const removed = path.join(localRoot, 'legacy-skill')
  fs.mkdirSync(removed, { recursive: true })
  fs.writeFileSync(path.join(removed, 'SKILL.md'), '---\nname: legacy-skill\n---\nold\n')
  fs.rmSync(path.join(localRoot, 'architect'), { recursive: true, force: true })
  store.patchPack(pack.id, { installedVersion: '0.9.187', managedSkills: [...pack.managedSkills, 'legacy-skill'] })
  const report = syncLocalWithBundled(store, { trashDir: path.join(tmp, 'trash') })
  assert.equal(report.ok, true)
  assert.deepEqual(report.installed, ['architect'])
  assert.ok(report.updated.includes('tdd'))
  assert.ok(report.removed.some((r) => r.name === 'legacy-skill'))
  assert.equal(fs.readFileSync(tdd, 'utf8').includes('local stale line'), false)
  assert.equal(fs.existsSync(path.join(localRoot, 'make-bot-ui')), false)
  assert.equal(store.getPack().installedVersion, bundledVersion)
  fs.rmSync(tmp, { recursive: true, force: true })
})
