import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

import {
  createPackStore, prepareUpdate, applyUpdate, describeUpdateSource,
  mergeSkillFrontmatter, skillBodyHash, hashTree,
  installBundledSkillsIfMissing, inspectBundledSync, syncLocalWithBundled,
} from '../lib/openpstack.js'
import { buildOpenPstackPrompt } from '../lib/openpstack-agent.js'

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

test('open-pstack prepare/apply keeps local frontmatter, follows additions/removals and skips make-bot-ui', async () => {
  const tmp = tmpdir()
  const localRoot = path.join(tmp, 'agents', 'skills')
  const stagedRoot = path.join(tmp, 'open-pstack-stage')
  fs.mkdirSync(path.join(stagedRoot, 'skills'), { recursive: true })
  fs.writeFileSync(path.join(stagedRoot, 'package.json'), JSON.stringify({ name: 'open-pstack', version: '0.9.181' }))
  writeSkill(path.join(stagedRoot, 'skills'), 'keep', '---\nname: keep\ndescription: old\n---\nold body\n', { 'refs/old.md': 'old ref\n' })
  writeSkill(path.join(stagedRoot, 'skills'), 'principle-demo', '---\nname: principle-demo\ndescription: old principle\n---\nold principle body\n')
  writeSkill(path.join(stagedRoot, 'skills'), 'removed', '---\nname: removed\ndescription: old removed\n---\nremove me\n')
  writeSkill(localRoot, 'keep', '---\nname: keep\ndescription: "中文说明"\ndisable-model-invocation: true\n---\nold body\n', { 'refs/old.md': 'old ref\n', 'local-note.txt': 'local addition\n' })
  writeSkill(localRoot, 'principle-demo', '---\nname: principle-demo\ndescription: "原则中文"\nuser-invocable: false\n---\nold principle body\n')
  writeSkill(localRoot, 'removed', '---\nname: removed\ndescription: "删除中文"\ndisable-model-invocation: true\n---\nremove me\n')

  const dataDir = path.join(tmp, 'data')
  const store = createPackStore(dataDir, {
    userSkillsRoot: localRoot, stagedRoot, updateRoot: path.join(dataDir, 'open-pstack-update'),
  })
  const seeded = store.getPack()
  assert.equal(seeded.installedVersion, '0.9.181')
  assert.deepEqual(seeded.managedSkills, ['keep', 'principle-demo', 'removed'])
  assert.deepEqual(seeded.excluded, ['make-bot-ui'])

  const tarball = makeTarball(path.join(tmp, 'target'), {
    version: '0.9.188',
    skills: {
      keep: { text: '---\nname: keep\ndescription: new english\n---\nnew body\n', extra: { 'refs/new.md': 'new ref\n' } },
      'principle-demo': { text: '---\nname: principle-demo\ndescription: new principle\nuser-invocable: false\n---\nnew principle body\n' },
      added: { text: '---\nname: added\ndescription: new skill\n---\nadded body\n' },
      'make-bot-ui': { text: '---\nname: make-bot-ui\ndescription: excluded\n---\nnever install\n' },
    },
  })
  const registryMeta = {
    'dist-tags': { latest: '0.9.188' },
    versions: { '0.9.188': { dist: { tarball: 'https://example.invalid/open-pstack-0.9.188.tgz', integrity: 'sha512-ignored' } } },
  }
  const plan = await prepareUpdate(store, { registryMeta, tarballBuffer: tarball, skipIntegrityCheck: true })
  assert.equal(plan.toVersion, '0.9.188')
  assert.deepEqual(plan.added, ['added'])
  assert.deepEqual(plan.removed, ['removed'])
  assert.ok(plan.changed.includes('keep'))
  assert.ok(plan.changed.includes('principle-demo'))
  assert.equal(plan.added.includes('make-bot-ui'), false)
  assert.deepEqual(plan.conflicts, [])

  const stagedKeep = fs.readFileSync(path.join(store.updateRoot, 'staging', 'keep', 'SKILL.md'), 'utf8')
  assert.match(stagedKeep, /description: "中文说明"/)
  assert.match(stagedKeep, /disable-model-invocation: true/)
  assert.match(stagedKeep, /new body/)
  assert.ok(fs.existsSync(path.join(store.updateRoot, 'staging', 'keep', 'refs', 'new.md')))
  assert.ok(fs.existsSync(path.join(store.updateRoot, 'staging', 'keep', 'local-note.txt')))
  const stagedPrinciple = fs.readFileSync(path.join(store.updateRoot, 'staging', 'principle-demo', 'SKILL.md'), 'utf8')
  assert.match(stagedPrinciple, /description: "原则中文"/)
  assert.match(stagedPrinciple, /user-invocable: false/)
  assert.equal(store.getPack().lastUpdate.status, 'prepared')

  const trash = path.join(tmp, 'Trash')
  assert.throws(() => applyUpdate(store, { trashDir: trash }), /adaptation\.json/)
  fs.writeFileSync(path.join(store.updateRoot, 'adaptation.json'), JSON.stringify({ reviewed: true, summary: 'DSH 映射核对通过', editedFiles: [] }))
  fs.writeFileSync(path.join(dataDir, 'classification-overrides.json'), JSON.stringify({ removed: 'writing', added: 'requirements' }))
  const applied = applyUpdate(store, { trashDir: trash })
  assert.equal(applied.ok, true)
  assert.equal(applied.toVersion, '0.9.188')
  assert.deepEqual(applied.removed, ['removed'])
  const finalKeep = fs.readFileSync(path.join(localRoot, 'keep', 'SKILL.md'), 'utf8')
  assert.match(finalKeep, /description: "中文说明"/)
  assert.match(finalKeep, /disable-model-invocation: true/)
  assert.match(finalKeep, /new body/)
  assert.ok(fs.existsSync(path.join(localRoot, 'keep', 'local-note.txt')))
  assert.ok(fs.existsSync(path.join(localRoot, 'added', 'SKILL.md')))
  assert.equal(fs.existsSync(path.join(localRoot, 'removed')), false)
  assert.equal(fs.existsSync(path.join(localRoot, 'make-bot-ui')), false)
  assert.ok(fs.readdirSync(trash).some((name) => name.startsWith('removed-')))
  const after = store.getPack()
  assert.equal(after.installedVersion, '0.9.188')
  assert.deepEqual(after.managedSkills, ['added', 'keep', 'principle-demo'])
  assert.equal(after.lastUpdate.status, 'completed')
  assert.equal(after.lastUpdate.adaptation.summary, 'DSH 映射核对通过')
  assert.equal(fs.existsSync(store.updateRoot), false)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'classification-overrides.json'), 'utf8')), { added: 'requirements' })

  const noop = await prepareUpdate(store, { registryMeta })
  assert.equal(noop.noop, true)
  fs.rmSync(tmp, { recursive: true, force: true })
})

test('background prompt includes the dual indexes, detailed function guide and classification override instructions', () => {
  const prompt = buildOpenPstackPrompt({
    pluginDir: '/tmp/skill-management-center',
    dataDir: '/tmp/smc-data',
    pack: { installedVersion: '0.9.188', packageName: 'open-pstack' },
  })
  assert.match(prompt, /来源层级索引/)
  assert.ok(prompt.includes('官方宿主 / 第三方插件 / open-pstack 技能包 / 本地其他来源'))
  assert.match(prompt, /基础原则.*工作流/)
  assert.match(prompt, /第三层/)
  assert.match(prompt, /功能场景索引/)
  assert.match(prompt, /principle-design（原则 · 设计与建模）/)
  assert.match(prompt, /classification-overrides\.json/)
  assert.match(prompt, /make-bot-ui/)
  assert.match(prompt, /DSH 适配/)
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
