import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { commonAncestor, projectRoots, skillsForRoot, localSkillNames, projectRootOf, isolationUnits, unitsFromProjects, readWorkspacePaths } from '../lib/workspaces.js'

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

test('projectRootOf walks up to the nearest .git, like the host does', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'smc-root-'))
  const proj = path.join(base, 'proj')
  const deep = path.join(proj, 'sub', 'deeper')
  fs.mkdirSync(deep, { recursive: true })
  fs.mkdirSync(path.join(proj, '.git'))

  assert.equal(projectRootOf(deep), proj, '子目录归到最近的项目根')
  assert.equal(projectRootOf(proj), proj, '项目根本身就是根')
  assert.equal(projectRootOf(base), '', '没有 .git 就不要往上猜')
  assert.equal(projectRootOf('relative/path'), '', '只接受绝对路径')
  fs.rmSync(base, { recursive: true, force: true })
})

test('isolationUnits folds workspaces into one unit per project root', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'smc-units-'))
  const projA = path.join(base, '10-工程')
  const projB = path.join(base, '20-研究')
  for (const p of [projA, projB]) fs.mkdirSync(path.join(p, '.git'), { recursive: true })
  const a1 = path.join(projA, 'skill-center')
  const a2 = path.join(projA, 'harness-deck')
  const b1 = path.join(projB, 'notes')
  const solo = path.join(base, 'lonely')
  for (const p of [a1, a2, b1, solo]) fs.mkdirSync(p, { recursive: true })

  const units = isolationUnits([a1, a2, b1, solo, '', null, 'relative'])
  const byRoot = Object.fromEntries(units.map((u) => [u.root, u]))

  assert.equal(units.length, 3, '两个项目根 + 一个自身即单位')
  assert.deepEqual(byRoot[projA].workspaces, [a2, a1].sort(), '同根下的工作区收在一起')
  assert.equal(byRoot[projA].workspaceCount, 2)
  assert.equal(byRoot[projA].selfOnly, false)
  assert.equal(byRoot[solo].selfOnly, true, '没有 .git 的目录不假装有下级')
  assert.equal(byRoot[solo].workspaceCount, 1)
  // 项目根整段生效：落在子目录里的会话按前缀命中同一个根
  assert.ok(a1.startsWith(byRoot[projA].root + path.sep))
  fs.rmSync(base, { recursive: true, force: true })
})

test('the project list is the authority, not `.git`', () => {
  const list = {
    '/w/one': { name: '第一个' },
    '/w/two/repo-a': { name: 'repo-a' },
  }
  const live = ['/w/one', '/w/one/sub/deeper', '/w/two/repo-a', '/w/two/repo-b']
  const units = unitsFromProjects(list, live)
  const byRoot = Object.fromEntries(units.map((u) => [u.root, u]))

  // 一个目录不必有 .git 就能当项目根，子工作区自动归到它名下
  assert.deepEqual(byRoot['/w/one'].workspaces, ['/w/one', '/w/one/sub/deeper'])
  assert.equal(byRoot['/w/one'].name, '第一个', '改名后的名字来自清单')
  // 同一父目录下的两个仓库可以各占一行
  assert.deepEqual(byRoot['/w/two/repo-a'].workspaces, ['/w/two/repo-a'])
  assert.equal(byRoot['/w/two/repo-b'], undefined, '没有列进清单的目录不成行，但仍可单独设范围')
  assert.equal(units.length, 2)
  assert.equal(byRoot['/w/one'].origin, 'list')

  // 空清单回落到自动识别，交给调用方
  assert.equal(unitsFromProjects({}, live), null)
  assert.equal(unitsFromProjects(null, live), null)
  // 非法条目被忽略，不会造出一行指向相对路径的东西
  assert.deepEqual(unitsFromProjects({ 'relative/dir': {}, '': {} }, live), null)
})

// 宿主 0.4.0 把 `workspace` 存储域升到版本 3：工作区不再记一个目录，改为拥有一个
// 环境，目录在 `defaultEnvironmentId` 指向那条记录的 `resources` 里。按老字段读会
// 一条都读不到，界面没有项目行、隔离对所有会话静默失效。
test('workspace storage v3: directories come from the default environment', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-v3-'))
  const harness = path.join(home, '.harness')
  const work = path.join(home, 'notes', '10-work')
  const workDecks = path.join(home, 'notes', '10-work-decks')
  const life = path.join(home, 'notes', '20-life')
  for (const p of [work, workDecks, life]) fs.mkdirSync(p, { recursive: true })
  fs.mkdirSync(path.join(harness, 'storages'), { recursive: true })
  fs.writeFileSync(path.join(harness, 'storages', 'workspace.json'), JSON.stringify({
    version: 3,
    tables: {
      workspaces: {
        'ws-1': { title: 'work', defaultEnvironmentId: 'env-1', sessionIds: [], updatedAt: 7 },
        'ws-2': { title: 'life', defaultEnvironmentId: 'env-2', sessionIds: [], updatedAt: 8 },
        'ws-3': { title: 'orphan', defaultEnvironmentId: 'no-such-env', sessionIds: [], updatedAt: 9 },
      },
      environments: {
        'env-1': { resources: [{ kind: 'dir', path: work }, { kind: 'dir', path: workDecks }], updatedAt: 7 },
        'env-2': { resources: [{ kind: 'dir', path: life }], updatedAt: 8 },
      },
    },
  }))

  const dirs = readWorkspacePaths(harness)
  assert.deepEqual(dirs.map((d) => d.path).sort(), [work, workDecks, life].sort(),
    '一个工作区拥有的多个目录都要读到；指向缺失环境的那条没有目录可读，跳过而不是报错')
  assert.equal(dirs.find((d) => d.path === work)?.workspaceId, 'ws-1',
    '目录带上它所属的工作区 id，调用方不必再猜')

  const { roots } = projectRoots({ harnessHome: harness })
  assert.deepEqual(roots.map((r) => r.name), ['10-work', '10-work-decks', '20-life'])
  fs.rmSync(home, { recursive: true, force: true })
})

test('workspace storage v2 and v3 files both read, dead folders dropped', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-mixed-'))
  const harness = path.join(home, '.harness')
  const alive = path.join(home, 'alive')
  fs.mkdirSync(alive, { recursive: true })
  fs.mkdirSync(path.join(harness, 'storages'), { recursive: true })
  const write = (body) => fs.writeFileSync(path.join(harness, 'storages', 'workspace.json'), JSON.stringify(body))

  // 版本 2：数组 + 单目录，宿主升级前后都还在文件里
  write({ tables: { workspaces: [{ path: alive, updatedAt: 1 }, { path: path.join(home, 'gone'), updatedAt: 2 }] } })
  assert.deepEqual(readWorkspacePaths(harness).map((d) => d.path), [alive],
    '老格式照旧读；指向已不存在目录的记录丢掉')

  // 版本 3 的对象表；同一个文件里两种形态并行也不会读重
  write({
    tables: {
      workspaces: { 'ws-a': { path: alive, defaultEnvironmentId: 'env-a', updatedAt: 1 } },
      environments: { 'env-a': { resources: [{ kind: 'dir', path: alive }] } },
    },
  })
  assert.deepEqual(readWorkspacePaths(harness).map((d) => d.path), [alive], '同一目录只出现一次')

  // 文件缺失或不是 JSON：空列表，不抛
  fs.rmSync(path.join(harness, 'storages', 'workspace.json'))
  assert.deepEqual(readWorkspacePaths(harness), [])
  fs.rmSync(home, { recursive: true, force: true })
})
