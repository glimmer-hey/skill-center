import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { commonAncestor, projectRoots, skillsForRoot, localSkillNames } from '../lib/workspaces.js'

test('commonAncestor finds the deepest shared directory', () => {
  assert.equal(commonAncestor(['/a/b/c/d', '/a/b/c/e', '/a/b/c/f/g']), '/a/b/c')
  assert.equal(commonAncestor(['/a/b']), '/a/b')
  assert.equal(commonAncestor([]), '')
})

test('projectRoots derives top-level folders from recorded workspaces, no hard-coding', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-'))
  const lib = path.join(home, 'Library', 'Notes', 'Area')
  const harness = path.join(home, '.harness')
  for (const p of [path.join(lib, '10-work'), path.join(lib, '20-life', 'deep'), path.join(harness, 'im')]) {
    fs.mkdirSync(p, { recursive: true })
  }
  fs.mkdirSync(path.join(harness, 'storages'), { recursive: true })
  fs.writeFileSync(path.join(harness, 'storages', 'workspace.json'), JSON.stringify({
    tables: { workspaces: [
      { path: path.join(lib, '10-work'), updatedAt: 1 },
      { path: path.join(lib, '20-life', 'deep'), updatedAt: 2 },
      { path: path.join(harness, 'im'), updatedAt: 3 },
    ] },
  }))
  const { ancestor, roots } = projectRoots({ harnessHome: harness, ignorePrefix: harness })
  assert.equal(ancestor, lib, '共同祖先应为两个笔记目录的公共上级')
  assert.deepEqual(roots.map((r) => r.name), ['10-work', '20-life'])
  assert.equal(roots[1].workspaces.length, 1, '深层工作区归到它的顶层目录')
  // 宿主自身目录不算用户项目
  assert.equal(roots.some((r) => r.name === 'im'), false)
  fs.rmSync(home, { recursive: true, force: true })
})

test('skillsForRoot: everything is visible, project-local ones are called out', () => {
  const root = { id: '10-work', path: '/notes/10-work' }
  const cards = [
    { name: 'global-a', path: '/plugin/bundled/global-a/SKILL.md' },
    { name: 'global-b', path: '/home/.agents/skills/global-b/SKILL.md' },
    { name: 'local-c', path: '/notes/10-work/.agents/skills/local-c/SKILL.md' },
    { name: 'sibling', path: '/notes/20-life/.agents/skills/sibling/SKILL.md' },
  ]
  const { visible, local } = skillsForRoot(root, cards)
  assert.deepEqual(visible.map((c) => c.name), ['global-a', 'global-b', 'local-c', 'sibling'],
    '宿主从项目根向上叠加全局来源，所以全局技能在任何项目里都可见')
  assert.deepEqual(local.map((c) => c.name), ['local-c'],
    '只有物理位于该目录下的技能才算本目录专属')
})

test('localSkillNames reads both skill folders, symlinked ones included', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'local-'))
  const root = { id: 'proj', path: path.join(home, 'proj') }
  const real = path.join(home, 'real-skill')
  fs.mkdirSync(real, { recursive: true })
  fs.writeFileSync(path.join(real, 'SKILL.md'), '---\nname: linked\n---\n')
  fs.mkdirSync(path.join(root.path, '.harness', 'skills', 'plain'), { recursive: true })
  fs.writeFileSync(path.join(root.path, '.harness', 'skills', 'plain', 'SKILL.md'), '---\nname: plain\n---\n')
  fs.mkdirSync(path.join(root.path, '.agents', 'skills'), { recursive: true })
  fs.symlinkSync(real, path.join(root.path, '.agents', 'skills', 'linked'))
  assert.deepEqual(localSkillNames(root, '.harness').sort(), ['linked', 'plain'],
    '软链接也算本目录专属，宿主尚未发现的技能也要数进来')
  fs.rmSync(home, { recursive: true, force: true })
})
