import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')

test('every component referenced by h(...) is defined in the bundle', () => {
  const used = new Set()
  for (const m of source.matchAll(/\bh\(\s*([A-Z][A-Za-z0-9_]*)\s*[,)]/g)) used.add(m[1])
  const missing = [...used].filter((name) => !new RegExp(`function\\s+${name}\\s*\\(`).test(source)
    && !new RegExp(`(const|let|var)\\s+${name}\\s*=`).test(source)
    && !new RegExp(`[{,]\\s*${name}\\s*[,}]`).test(source))
  assert.deepEqual(missing, [], '这些组件被引用但没有定义：' + missing.join(', '))
})

test('stats and actions share one row; filters stay separate', () => {
  const src = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')
  // 统计四格一行，动作组在同排右侧；两者都不随视口宽度改变列数。
  assert.match(src, /\.smc-kpis\{[^}]*grid-template-columns:repeat\(4,/)
  assert.match(src, /\.smc-topline\{[^}]*display:flex/)
  assert.match(src, /\.smc-actions\{[^}]*display:flex/)
  const overrides = [...src.matchAll(/@media[^{]*\{[^}]*\.smc-kpis[^}]*\}/g)]
  assert.deepEqual(overrides, [], '不应有媒体查询改写 .smc-kpis 的列数')
  // 产生新技能的动作不能出现在筛选栏里
  const toolbar = src.slice(src.indexOf("className: 'smc-toolbar'"), src.indexOf("className: 'smc-content"))
  assert.equal(toolbar.includes('从链接安装'), false, '安装入口属于动作，不属于筛选')
  assert.equal(toolbar.includes('新建技能'), false, '新建入口属于动作，不属于筛选')
})

test('clickable modules breathe instead of using a dashed border', () => {
  assert.match(source, /@keyframes smc-breathe/)
  assert.match(source, /\.smc-kpi--click\{[^}]*animation:smc-breathe/)
  assert.doesNotMatch(source, /\.smc-kpi--click\{[^}]*border-style:dashed/)
})

test('single page: trash is a modal, categories stay automatic', () => {
  assert.equal(source.includes('function ManageTab'), false, '旧的管理页已并入单页')
  assert.doesNotMatch(source, /smc-tabs/, '不再有页签')
  assert.match(source, /title: '回收站'/, '回收站以浮层出现')
  assert.match(source, /h\(TrashPanel, \{ say, onDone/, '回收站复用原面板')
  assert.doesNotMatch(source, /'aria-label': '分类管理'/, '分类管理已移除')
  assert.doesNotMatch(source, /function CategoryAdminTab/, '不应再有分类管理组件')
  assert.doesNotMatch(source, /api\.setCategory|api\.categories/, '不应再有分类写接口调用')
})

test('pack panel keeps the release tag next to the version and drops update buttons', () => {
  const info = source.slice(source.indexOf('function PackInfoPanel(props)'))
  const body = info.slice(0, info.indexOf('\n    function '))
  assert.match(body, /smc-pack-tag/)
  assert.doesNotMatch(body, /检查更新|更新 open-pstack 技能包/)
  assert.doesNotMatch(source, /PackUpdatePanel/)
})

test('retired mechanisms stay removed: file switches and link routes', () => {
  // 写文件开关已被档位取代，软链接隔离已被作用域取代。任何一边回潮都会重新
  // 出现两套机制互相覆盖的老问题。
  assert.doesNotMatch(source, /applyInvocation|set-invocation/, '不得再出现写文件的开关调用')
  assert.doesNotMatch(source, /isolation-link|isolation-unlink/, '不得再出现软链隔离路由')
  assert.match(source, /set-tier/, '档位接口必须在位')
  assert.match(source, /set-scope/, '作用域接口必须在位')
})
