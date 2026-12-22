import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  moveSkillToAppTrash, listAppTrash, restoreFromAppTrash, emptyAppTrash, SkillTrashError,
} from '../lib/trash.js'
import {
  createLocalSkill, discoverSkills, buildSkillMarkdown, installSkillFromRepo, replaceSkillDirAtomic, SkillCreateError,
} from '../lib/skill-create.js'

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'smc-ops-')) }

function writeSkill(root, name, text) {
  const dir = path.join(root, name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), text, 'utf8')
  return dir
}

test('app trash: delete, list, restore round-trips a skill', () => {
  const tmp = tmpdir()
  const root = path.join(tmp, 'skills')
  const trash = path.join(tmp, 'trash')
  const dir = writeSkill(root, 'demo', '---\nname: demo\ndescription: "演示"\n---\n\n正文\n')

  const moved = moveSkillToAppTrash({ name: 'demo', path: path.join(dir, 'SKILL.md'), source: 'user-agents' }, {
    appTrashDir: trash, allowedRoots: [root],
  })
  assert.equal(moved.ok, true)
  assert.equal(fs.existsSync(dir), false, '原路径必须为空')

  const items = listAppTrash(trash)
  assert.equal(items.length, 1)
  assert.equal(items[0].name, 'demo')
  assert.ok(items[0].bytes > 0)

  const back = restoreFromAppTrash(trash, items[0].entry, { allowedRoots: [root] })
  assert.equal(back.ok, true)
  assert.equal(fs.existsSync(path.join(root, 'demo', 'SKILL.md')), true)
  assert.equal(fs.existsSync(path.join(root, 'demo', 'trash-meta.json')), false, '恢复后不能留着记录文件')
  assert.equal(listAppTrash(trash).length, 0)
})

test('app trash: refuses read-only and out-of-root deletions', () => {
  const tmp = tmpdir()
  const root = path.join(tmp, 'skills')
  const other = path.join(tmp, 'elsewhere')
  const trash = path.join(tmp, 'trash')
  const dir = writeSkill(root, 'demo', '---\nname: demo\n---\n')
  const outside = writeSkill(other, 'outside', '---\nname: outside\n---\n')

  assert.throws(() => moveSkillToAppTrash({ name: 'demo', path: dir, source: 'bundled' }, { appTrashDir: trash, allowedRoots: [root] }), SkillTrashError)
  assert.throws(() => moveSkillToAppTrash({ name: 'outside', path: outside, source: 'user-agents' }, { appTrashDir: trash, allowedRoots: [root] }), SkillTrashError)
  assert.equal(fs.existsSync(dir), true)
})

test('app trash: restore refuses when a same-name skill is back', () => {
  const tmp = tmpdir()
  const root = path.join(tmp, 'skills')
  const trash = path.join(tmp, 'trash')
  const dir = writeSkill(root, 'demo', '---\nname: demo\n---\n')
  moveSkillToAppTrash({ name: 'demo', path: dir, source: 'user-agents' }, { appTrashDir: trash, allowedRoots: [root] })
  writeSkill(root, 'demo', '---\nname: demo\n---\n')
  const entry = listAppTrash(trash)[0].entry
  assert.throws(() => restoreFromAppTrash(trash, entry, { allowedRoots: [root] }), /同名技能已存在/)
})

test('app trash: emptying moves entries into the system trash, never deletes them', () => {
  const tmp = tmpdir()
  const root = path.join(tmp, 'skills')
  const trash = path.join(tmp, 'trash')
  const system = path.join(tmp, 'system-trash')
  writeSkill(root, 'one', '---\nname: one\n---\n')
  writeSkill(root, 'two', '---\nname: two\n---\n')
  moveSkillToAppTrash({ name: 'one', path: path.join(root, 'one'), source: 'user-agents' }, { appTrashDir: trash, allowedRoots: [root] })
  moveSkillToAppTrash({ name: 'two', path: path.join(root, 'two'), source: 'user-agents' }, { appTrashDir: trash, allowedRoots: [root] })

  const r = emptyAppTrash(trash, { systemTrashDir: system })
  assert.equal(r.moved.length, 2)
  assert.equal(r.failed.length, 0)
  assert.equal(listAppTrash(trash).length, 0)
  assert.equal(fs.readdirSync(system).length, 2, '清空后条目应出现在系统废纸篓')
})

test('create-skill writes SKILL.md with frontmatter, flags and refuses duplicates', () => {
  const tmp = tmpdir()
  const root = path.join(tmp, 'skills')
  fs.mkdirSync(root, { recursive: true })

  const r = createLocalSkill({
    name: 'my-skill', description: '做事用的技能', body: '# 用法\n1. 第一步',
    modelInvocable: false, userInvocable: true,
  }, { userSkillsRoot: root })
  assert.equal(r.ok, true)
  const text = fs.readFileSync(r.path, 'utf8')
  assert.match(text, /^---\nname: my-skill\n/)
  assert.match(text, /description: "做事用的技能"/)
  assert.match(text, /disable-model-invocation: true/)
  assert.doesNotMatch(text, /user-invocable/)
  assert.match(text, /# 用法/)

  assert.throws(() => createLocalSkill({ name: 'my-skill', description: 'x' }, { userSkillsRoot: root }), /同名技能/)
  assert.throws(() => createLocalSkill({ name: 'Bad Name', description: 'x' }, { userSkillsRoot: root }), /技能名只能/)
  assert.throws(() => createLocalSkill({ name: 'no-desc', description: '   ' }, { userSkillsRoot: root }), /请填写功能简介/)
})

test('buildSkillMarkdown keeps an omitted body readable', () => {
  const text = buildSkillMarkdown({ name: 'demo', description: '简介' })
  assert.match(text, /^---\nname: demo\n/)
  assert.match(text, /# demo\n$/)
})

test('discoverSkills finds the repo root, skills/* and one level down', () => {
  const tmp = tmpdir()
  writeSkill(tmp, 'single', '---\nname: single\ndescription: "根目录技能"\n---\n')
  writeSkill(path.join(tmp, 'skills'), 'alpha', '---\nname: alpha\ndescription: "甲"\n---\n')
  writeSkill(path.join(tmp, 'plugins'), 'beta', '---\nname: beta\ndescription: "乙"\n---\n')
  fs.mkdirSync(path.join(tmp, 'docs'), { recursive: true })

  const found = discoverSkills(tmp).map((s) => s.name).sort()
  assert.deepEqual(found, ['alpha', 'beta', 'single'])
})

test('install-skill rejects non-https links before touching the filesystem', async () => {
  const tmp = tmpdir()
  await assert.rejects(() => installSkillFromRepo({ url: 'git@github.com:owner/repo.git' }, { userSkillsRoot: tmp }), SkillCreateError)
  await assert.rejects(() => installSkillFromRepo({ url: 'not a url' }, { userSkillsRoot: tmp }), /格式不正确/)
  await assert.rejects(() => installSkillFromRepo({ url: '' }, { userSkillsRoot: tmp }), /请填写仓库地址/)
})

test('app trash: restore refuses an entry whose origin is outside the allowed roots', () => {
  const tmp = tmpdir()
  const root = path.join(tmp, 'skills')
  const trash = path.join(tmp, 'trash')
  const dir = writeSkill(root, 'demo', '---\nname: demo\n---\n')
  moveSkillToAppTrash({ name: 'demo', path: dir, source: 'user-agents' }, { appTrashDir: trash, allowedRoots: [root] })
  const entry = listAppTrash(trash)[0].entry
  const otherRoot = path.join(tmp, 'other-skills')
  fs.mkdirSync(otherRoot, { recursive: true })
  assert.throws(() => restoreFromAppTrash(trash, entry, { allowedRoots: [otherRoot] }), /原目录不在可管理的技能目录里/)
  assert.equal(fs.existsSync(path.join(otherRoot, 'demo')), false, '不能静默挪到别的根目录')
})

test('replaceSkillDirAtomic keeps local description and switches, and backs up the old copy', () => {
  const tmp = tmpdir()
  const dest = path.join(tmp, 'installed', 'demo')
  const src = path.join(tmp, 'upstream', 'demo')
  const backupDir = path.join(tmp, 'trash')
  fs.mkdirSync(dest, { recursive: true })
  fs.mkdirSync(src, { recursive: true })
  fs.writeFileSync(path.join(dest, 'SKILL.md'), '---\nname: demo\ndescription: "本地简介"\ndisable-model-invocation: true\n---\n\n旧正文\n')
  fs.writeFileSync(path.join(src, 'SKILL.md'), '---\nname: demo\ndescription: "upstream description"\n---\n\n新正文\n')
  fs.mkdirSync(path.join(src, 'references'), { recursive: true })
  fs.writeFileSync(path.join(src, 'references', 'a.md'), 'ref\n')

  const r = replaceSkillDirAtomic(src, dest, { backupDir })
  const text = fs.readFileSync(path.join(dest, 'SKILL.md'), 'utf8')
  assert.match(text, /description: "本地简介"/, '本地简介要保留')
  assert.match(text, /disable-model-invocation: true/, '本地开关要保留')
  assert.match(text, /新正文/, '正文应换成上游新版')
  assert.equal(fs.existsSync(path.join(dest, 'references', 'a.md')), true, '上游新增文件要带过来')
  assert.ok(r.backup && fs.existsSync(r.backup), '旧目录要备份而不是直接丢弃')
  assert.equal(fs.readdirSync(backupDir).length, 1)
})
