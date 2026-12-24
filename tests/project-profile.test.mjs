/**
 * 「这个项目在做什么」用插件自己的分类关键词判定，而不是逐技能比字面。
 * 这两条性质决定结果可不可信：到处都有的词不能计分，虚无语料不能凭空命中。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { buildKeywordIdf, profileOf } from '../lib/project-profile.js'

const CATEGORIES = [
  { id: 'code', name: '代码', keywords: ['代码', '重构', 'lint', '模块'] },
  { id: 'writing', name: '写作', keywords: ['文档', '文案', 'ui', '排版'] },
]

test('profileOf picks the category the text actually talks about', () => {
  const projects = [
    '今天重构了模块，跑 lint，代码干净了',
    '写一份文档，排版和 ui 都调整一下，文案也要改',
    '周末去爬山',
  ]
  const { idf } = buildKeywordIdf(projects, CATEGORIES)
  const code = profileOf(projects[0], CATEGORIES, { idf })
  const writing = profileOf(projects[1], CATEGORIES, { idf })
  assert.equal(code[0].categoryId, 'code')
  assert.ok(code[0].score >= 0.3, '真实命中要达到阈值')
  assert.equal(writing[0].categoryId, 'writing')
  assert.ok(writing[0].hits.length >= 2, '要能说出命中了哪些词')
})

test('a keyword present in every project scores nothing', () => {
  const projects = ['文档 代码', '文档 重构', '文档 lint']
  const { idf } = buildKeywordIdf(projects, CATEGORIES)
  assert.ok(idf('code', '代码') > 0, '只在一个项目出现 → 有权重')
  assert.equal(idf('writing', '文档'), 0, '三个项目都有 → 权重为 0')
  // 「文档」在三个项目都出现 → 权重为 0，不能让它把写作类顶上去
  const p = profileOf('文档 重构 lint', CATEGORIES, { idf })
  const writing = p.find((x) => x.categoryId === 'writing')
  assert.equal(writing, undefined, '全是公共词的分类直接不出现')
})

test('an empty or unrelated corpus yields no profile', () => {
  const projects = ['代码 重构', '文档 排版']
  const { idf } = buildKeywordIdf(projects, CATEGORIES)
  assert.deepEqual(profileOf('', CATEGORIES, { idf }), [])
  assert.deepEqual(profileOf('今天天气很好', CATEGORIES, { idf }), [])
})
