/**
 * 页面级冒烟：把 client.js 里的组件真正执行一遍。
 *
 * 为什么需要它：这个仓库踩过三次「静态检查全过、一进界面就崩」——
 * 渲染期 setState 死循环、副作用里引用已删变量、误删页面状态变量。
 * node --check 与组件引用检查都看不见这些，只有真的调用组件、真的执行
 * useEffect 才会暴露。这个文件就是把当时的临时脚本固化下来。
 *
 * 做法：从 client.js 截出组件区段，用最小 React（useState 有初值、useEffect
 * 立即执行、useMemo 立即求值）渲染，再收集产出的 className。截取依赖函数
 * 名，改名时这里会失败——那是提醒，不是噪音。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')

/** 最小 React：副作用与记忆化都真的跑，setState 只记初值。 */
function makeReact(seeded = []) {
  let idx = 0
  const errors = []
  const effects = []
  const React = {
    h: (type, props, ...kids) => ({ type, props: props || {}, kids: kids.flat(Infinity) }),
    useState(init) {
      const v = seeded[idx]
      idx += 1
      return [v === undefined ? (typeof init === 'function' ? init() : init) : v, () => {}]
    },
    useEffect(fn) { effects.push(fn) },
    useMemo(fn) {
      try { return fn() } catch (e) { errors.push('memo: ' + e.message); return null }
    },
    useCallback(fn) { return fn },
    useRef(v) { return { current: v } },
    Fragment: 'Fragment',
  }
  const flush = () => {
    while (effects.length) {
      const fn = effects.shift()
      try { fn() } catch (e) { errors.push('effect: ' + e.message) }
    }
  }
  return { React, errors, flush }
}

/** 截出一段组件源码，并把 h / 钩子 / 依赖改写成注入名。 */
function extract(from, to) {
  const start = source.indexOf(from)
  const end = source.indexOf(to, start)
  assert.ok(start > 0, '找不到起点：' + from)
  assert.ok(end > start, '找不到终点：' + to)
  let body = source.slice(start, end)
  body = body
    .replace(/\buseState\(/g, 'R.useState(')
    .replace(/\buseEffect\(/g, 'R.useEffect(')
    .replace(/\buseMemo\(/g, 'R.useMemo(')
    .replace(/\bh\(/g, 'R.h(')
    .replace(/\bapi\./g, 'D.api.')
    .replace(/\bshortRoot\(/g, 'D.shortRoot(')
    .replace(/\bscopeWords\(/g, 'D.scopeWords(')
    .replace(/\bshortGloss\(/g, 'D.shortGloss(')
  return body
}

const scopeWords = (sc) => (!sc || sc.mode === 'global')
  ? '全局'
  : (sc.mode === 'scoped' ? '仅 ' + (sc.roots || []).length + ' 个项目' : '除 ' + (sc.roots || []).length + ' 个项目外')

// 与 client.js 的 shortGloss 同义：取第一句、超 22 字截断、无中文退回分类名。
// 这里复制一份是因为组件按函数名切片执行，组件外的纯函数进不了切片。
const shortGloss = (description, fallback) => {
  const text = String(description || '').replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, ' ').trim()
  if (text === '') return fallback || ''
  const first = (text.split(/[。；;.]/)[0] || text).trim()
  const cut = first.length > 22 ? first.slice(0, 22) + '…' : first
  return /[\u4e00-\u9fa5]/.test(cut) ? cut : (fallback || '')
}

const deps = {
  api: new Proxy({}, { get: () => async () => ({ ok: true }) }),
  shortRoot: (r) => String(r).split('/').pop(),
  scopeWords,
  shortGloss,
}

function collect(tree) {
  const seen = new Set()
  const texts = []
  const walk = (n, d = 0) => {
    if (!n || typeof n !== 'object' || d > 60) return
    if (Array.isArray(n)) { for (const k of n) walk(k, d + 1); return }
    if (n.props && n.props.className) seen.add(n.props.className)
    for (const k of (n.kids || [])) {
      if (typeof k === 'string') texts.push(k)
      else walk(k, d + 1)
    }
  }
  walk(tree)
  return { seen, texts }
}

const suggest = {
  units: 1,
  categories: [
    { id: 'code', name: '代码与工程实践' },
    { id: 'principle-design', name: '原则 · 设计与建模' },
  ],
  exempt: ['principle-design'],
  profiles: [{ root: '/p/a', name: 'a', chars: 9000, claims: [{ categoryId: 'code', coverage: 0.5 }], rows: [{ categoryId: 'code', coverage: 0.5, hits: [] }] }],
  fallback: [],
  skippedProjects: [],
  rule: { minCorpus: 8000 },
  stored: {},
  draft: null,
  canRollback: false,
  pendingScan: 0,
  skippedUncontrolled: 0,
}

const plan = {
  decisions: [
    { name: 'demo', categoryId: 'code', categoryName: '代码与工程实践', mode: 'scoped', roots: ['/p/a'], source: 'matrix', changed: true, manual: false, description: '演示用技能，做一件事。' },
  ],
  stats: { skills: 1, changed: 1, limited: 1, exempt: 0, manual: 0, unclaimed: 0 },
}

test('隔离页在真实结构下能完整渲染，并画出待写入明细', () => {
  const { React, errors, flush } = makeReact([
    suggest,
    [{ root: '/p/a', name: 'a', workspaces: ['/p/a'], workspaceCount: 1, selfOnly: true, origin: 'seed' }],
    { '/p/a': new Set(['code']) },
    plan,
  ])
  const body = extract('    function columnLabels(', '    function CreateSkillModal(')
  const factory = new Function('R', 'D', body + '\nreturn IsolationPage;')
  const IsolationPage = factory(React, deps)
  const tree = IsolationPage({ say: () => {}, reload: () => {} })
  flush()
  const { seen, texts } = collect(tree)

  assert.deepEqual(errors, [], '副作用与记忆化不得抛错')
  assert.ok([...seen].some((c) => /smc-mx\b/.test(c)), '矩阵要画出来')
  assert.ok([...seen].some((c) => /smc-iso-pending/.test(c)), '有待写入时要有明细区')
  assert.ok([...seen].some((c) => /smc-pending-row/.test(c)), '明细里要有逐条行')
  assert.ok(texts.some((t) => /待写入 1 项/.test(t)), '明细标题要带条数')
  // 明细只露英文 id 时看不出这行在改什么，要跟一句中文功能概念。
  assert.ok(texts.some((t) => /· 演示用技能，做一件事/.test(t)), '明细行要带中文功能概念')
  assert.ok(texts.some((t) => /不参与隔离/.test(t)), '豁免分类要有说明')
  // 能力边界必须写在页面上：宿主的预设层直接扫用户技能目录，隔离只能覆盖本插件
  // 自己提供的技能，表上不出现的那些不是漏了。
  assert.ok(texts.some((t) => /隔离只管本插件提供的技能/.test(t)), '要写明隔离的能力边界')
})

test('使用说明按五组渲染，每组都有条目标题', () => {
  const { React, errors } = makeReact()
  const body = extract('    const USAGE_SECTIONS', '    function OverviewTab(')
  const factory = new Function('R', 'D', body + '\nreturn UsageNotes;')
  const UsageNotes = factory(React, deps)
  const { texts } = collect(UsageNotes())
  const groups = ['调用与成本', '可见范围怎么生效', '配置隔离', '预填从哪来', '谁说了算']
  for (const g of groups) assert.ok(texts.includes(g), '缺少分组：' + g)
  assert.ok(texts.some((t) => /列出但关掉调用开关/.test(t)), '要说明隔离靠关开关而不是不列出')
  assert.deepEqual(errors, [])
})
