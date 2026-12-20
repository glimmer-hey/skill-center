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

test('overview KPI row stays one row regardless of viewport width', () => {
  const base = /\.smc-kpis\{[^}]*grid-template-columns:repeat\(6,/.test(source)
  assert.equal(base, true, '.smc-kpis 应为六列')
  const overrides = [...source.matchAll(/@media[^{]*\{[^}]*\.smc-kpis[^}]*\}/g)]
  assert.deepEqual(overrides, [], '不应有媒体查询改写 .smc-kpis 的列数')
})

test('clickable modules breathe instead of using a dashed border', () => {
  assert.match(source, /@keyframes smc-breathe/)
  assert.match(source, /\.smc-kpi--click\{[^}]*animation:smc-breathe/)
  assert.doesNotMatch(source, /\.smc-kpi--click\{[^}]*border-style:dashed/)
})

test('skill management is one page with two inline sections, not sub-tabs', () => {
  const manage = source.slice(source.indexOf('function ManageTab(props)'))
  const body = manage.slice(0, manage.indexOf('function MarketTab(props)'))
  assert.match(body, /'aria-label': '分类管理'/)
  assert.match(body, /'aria-label': '回收站'/)
  assert.doesNotMatch(body, /useState\('categories'\)/, '不应再有子标签状态')
})

test('pack panel keeps the release tag next to the version and drops update buttons', () => {
  const info = source.slice(source.indexOf('function PackInfoPanel(props)'))
  const body = info.slice(0, info.indexOf('\n    function '))
  assert.match(body, /smc-pack-tag/)
  assert.doesNotMatch(body, /检查更新|更新 open-pstack 技能包/)
  assert.doesNotMatch(source, /PackUpdatePanel/)
})
