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
  // 统计格与动作组同排；统计格的列数固定为统计项数，不随视口宽度改变。
  // 数出统计条上有几个 Kpi，列数必须与之相等，否则最后一项会单独掉到第二行。
  const kpiCount = [...src.matchAll(/h\(Kpi, \{/g)].length
  assert.ok(kpiCount >= 4, '统计条至少四项')
  // 指标带首格是范围选择器（auto），其后是 kpiCount 个 Kpi，再加一格「/ 菜单可用」。
  // 列数必须覆盖这全部格子，否则最后一项会单独掉到第二行。
  assert.match(src, new RegExp('\\.smc-kpis\\{[^}]*grid-template-columns:auto repeat\\(' + (kpiCount + 1) + ','))
  assert.match(src, /className: 'smc-kpi smc-kpi--slash'/, '要有一格说明「/」菜单可用数')
  assert.match(src, /className: 'smc-kpi smc-kpi--scope'/, '范围要作为指标带的第一格')
  assert.match(src, /\.smc-topline\{[^}]*display:flex/)
  assert.match(src, /\.smc-actions\{[^}]*display:flex/)
  const overrides = [...src.matchAll(/@media[^{]*\{[^}]*\.smc-kpis[^}]*\}/g)]
  assert.deepEqual(overrides, [], '不应有媒体查询改写 .smc-kpis 的列数')
  // 产生新技能的动作不能出现在筛选栏里
  const rail = src.slice(src.indexOf("className: 'smc-rail'"), src.indexOf("className: 'smc-content"))
  assert.equal(rail.includes('从链接安装'), false, '安装入口属于动作，不属于筛选')
  assert.equal(rail.includes('新建技能'), false, '新建入口属于动作，不属于筛选')
})

test('clickable modules breathe instead of using a dashed border', () => {
  assert.match(source, /@keyframes smc-breathe/)
  assert.match(source, /\.smc-kpi--click\{[^}]*animation:smc-breathe/)
  assert.doesNotMatch(source, /\.smc-kpi--click\{[^}]*border-style:dashed/)
})

test('deleted skills sit on the install page; no page edits categories', () => {
  // 回收站与安装是同一件事的两头（装进来、弄回来），所以它跟着市场页走，
  // 不再为它单开一级标签。分类则是全自动的，任何一级页都不留写入口。
  const start = source.indexOf('function MarketTab(props)')
  assert.ok(start > 0, '市场页还在')
  const body = source.slice(start, source.indexOf('const CSS = `', start))
  assert.match(body, /'aria-label': '回收站'/, '回收站挂在市场页里')
  assert.doesNotMatch(source, /function ManageTab/, '不应再有一级「技能管理」壳页')
  assert.doesNotMatch(body, /'aria-label': '分类管理'/, '分类管理已移除')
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
  // 单技能的范围写接口随「只按分类批量管隔离」一起删除：范围只能来自矩阵。
  assert.doesNotMatch(source, /set-scope'/, '不得再出现单技能范围写接口')
  assert.match(source, /scope-apply/, '批量应用接口必须在位')
})

test('a broken view stays inside the panel instead of unmounting it', () => {
  // 面板渲染抛错时 React 会卸载整棵树，宿主界面随之回到会话——用户看到的是
  // 「点进技能中心，一秒后弹回」。边界必须存在，且不能依赖 React.Component：
  // 宿主给的 React 可能没有导出它，那样边界自己就构造不出来。
  assert.match(source, /function PanelBoundary\(props\)/)
  assert.doesNotMatch(source, /extends\s+React\.Component/, '不要依赖宿主的 React.Component')
  assert.match(source, /h\(PanelBoundary, \{ render:/, '主面板入口要套上边界')
  // 快照是外部数据：字段缺失不该在渲染期抛 TypeError
  assert.match(source, /function normalizeSnapshot\(raw\)/)
  assert.match(source, /categories: Array\.isArray\(raw\.categories\)/)
  // 快照可以带 cwd（范围选择器），但必须仍然过 normalizeSnapshot
  assert.match(source, /const d = normalizeSnapshot\(await api\.snapshot\([^)]*\)\)/)
})
