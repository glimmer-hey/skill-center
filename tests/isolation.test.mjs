/**
 * Isolation links: one skill, many projects, and a removal path that can never
 * eat a hand-written skill.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  readSessionCwds, linkTargets, listLinks, linkSkill, unlinkSkill,
} from '../lib/isolation.js'

function tmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function makeSkill(root, name) {
  const dir = path.join(root, name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: 测试技能\n---\n正文\n`)
  return dir
}

test('readSessionCwds ignores sessions that never ran a turn', () => {
  const home = tmp('iso-turn-')
  const dir = path.join(home, 'storages', 'session_projcache', 'sessions')
  fs.mkdirSync(dir, { recursive: true })
  const mk = (name, cwd, lastTurn) => fs.writeFileSync(path.join(dir, name), JSON.stringify({
    record: { identity: { cwd }, rows: { turnBoundary: { val: { lastTurn } } } },
  }))
  mk('empty.json', '/w/opened-but-empty', 0)
  mk('real.json', '/w/worked-in', 3)
  // 老格式没有该字段：宁可算进来，也不要凭空把项目藏掉
  fs.writeFileSync(path.join(dir, 'legacy.json'), JSON.stringify({ record: { identity: { cwd: '/w/old-format' } } }))
  assert.deepEqual(readSessionCwds(home).sort(), ['/w/old-format', '/w/worked-in'])
  fs.rmSync(home, { recursive: true, force: true })
})

test('linkTargets keeps only folders that both were registered and hosted a session', () => {
  const list = linkTargets({
    workspaces: ['/a/one', '/a/two', '/a/three'],
    sessionCwds: ['/a/one', '/a/three', '/a/elsewhere'],
  })
  assert.deepEqual(list, ['/a/one', '/a/three'])
})

test('linkTargets counts a session started in a sub directory', () => {
  const list = linkTargets({
    workspaces: ['/a/proj', '/a/idle'],
    // 宿主会从会话目录向上解析项目根，所以在子目录开会话也算这个项目开过
    sessionCwds: ['/a/proj/src/deep'],
  })
  assert.deepEqual(list, ['/a/proj'], '严格相等会把整个工作区误判成没开过会话')
})

test('readSessionCwds has no silent file cap', () => {
  const home = tmp('iso-cap-')
  const dir = path.join(home, 'storages', 'session_projcache', 'sessions')
  fs.mkdirSync(dir, { recursive: true })
  // 超过历史上的 5000 上限一小截就够说明问题
  for (let i = 0; i < 5100; i += 1) {
    fs.writeFileSync(path.join(dir, 's' + i + '.json'), JSON.stringify({ record: { identity: { cwd: '/w/' + i } } }))
  }
  const cwds = readSessionCwds(home)
  assert.equal(cwds.length, 5100, '文件多了也不能静默丢工作区')
  fs.rmSync(home, { recursive: true, force: true })
})

test('readSessionCwds reads the recorded working directory', () => {
  const home = tmp('iso-home-')
  const dir = path.join(home, 'storages', 'session_projcache', 'sessions')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ record: { identity: { cwd: '/notes/alpha' } } }))
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify({ record: { identity: { cwd: '/notes/beta' } } }))
  fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify({ record: {} }))
  assert.deepEqual(readSessionCwds(home).sort(), ['/notes/alpha', '/notes/beta'])
  fs.rmSync(home, { recursive: true, force: true })
})

test('link, list, then unlink leaves the source untouched', () => {
  const work = tmp('iso-work-')
  const pack = path.join(work, 'pack')
  const project = path.join(work, 'project')
  fs.mkdirSync(project, { recursive: true })
  const source = makeSkill(pack, 'demo')

  const created = linkSkill({ root: project, sourceDir: source, name: 'demo' })
  assert.equal(created.ok, true)
  assert.ok(fs.lstatSync(created.path).isSymbolicLink())

  const links = listLinks(project)
  assert.deepEqual(links.map((l) => l.name), ['demo'])
  assert.ok(fs.existsSync(path.join(links[0].path, 'SKILL.md')), '软链要能读到正文')

  const again = linkSkill({ root: project, sourceDir: source, name: 'demo' })
  assert.equal(again.ok, true)
  assert.equal(again.unchanged, true, '重复建同一个链接应幂等')

  const removed = unlinkSkill({ root: project, name: 'demo' })
  assert.equal(removed.ok, true)
  assert.deepEqual(listLinks(project), [])
  assert.ok(fs.existsSync(path.join(source, 'SKILL.md')), '删链接不能碰到源目录')
  fs.rmSync(work, { recursive: true, force: true })
})

test('linking refuses to replace a real folder', () => {
  const work = tmp('iso-dir-')
  const pack = path.join(work, 'pack')
  const project = path.join(work, 'project')
  const owned = path.join(project, '.agents', 'skills', 'demo')
  fs.mkdirSync(owned, { recursive: true })
  fs.writeFileSync(path.join(owned, 'SKILL.md'), '---\nname: demo\n---\n手写的\n')
  const source = makeSkill(pack, 'demo')

  const r = linkSkill({ root: project, sourceDir: source, name: 'demo' })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'OCCUPIED')

  // Removing it must not delete the hand-written folder either.
  const del = unlinkSkill({ root: project, name: 'demo' })
  assert.equal(del.ok, false)
  assert.equal(del.code, 'NOT_A_LINK')
  assert.ok(fs.existsSync(path.join(owned, 'SKILL.md')), '真实目录必须原样保留')
  fs.rmSync(work, { recursive: true, force: true })
})

test('a link is refused without SKILL.md or with a bad name', () => {
  const work = tmp('iso-bad-')
  const empty = path.join(work, 'empty')
  fs.mkdirSync(empty, { recursive: true })
  const project = path.join(work, 'project')
  fs.mkdirSync(project, { recursive: true })

  assert.equal(linkSkill({ root: project, sourceDir: empty, name: 'demo' }).code, 'NO_SKILL_MD')
  assert.equal(linkSkill({ root: project, sourceDir: empty, name: '../escape' }).code, 'BAD_NAME')
  assert.equal(unlinkSkill({ root: project, name: 'missing' }).code, 'NOT_FOUND')
  fs.rmSync(work, { recursive: true, force: true })
})
