/**
 * Two independent skill indexes:
 * 1. Source hierarchy: 官方宿主 / 第三方插件 / open-pstack 技能包 / 本地其他来源 / 手动安装,
 *    each split by function or use scope (技能包 includes 基础原则 / 工作流 and function categories).
 * 2. Detailed single-level function taxonomy for quickly understanding what a
 *    skill does. classification is deterministic and offline; known skill names
 *    use curated assignments, new names fall back to keyword scoring.
 */

import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

const cat = (id, name, order, hint, keywords) => ({ id, name, order, hint, keywords })

export const DEFAULT_CATEGORIES = Object.freeze([
  cat('requirements', '需求与方案设计', 10, '澄清目标、比较方案、定下取舍再动手', [
    '需求', '方案', '设计', '原型', '提示词', '重写', '澄清', '复述', '取舍', '架构设计', 'brainstorm',
    'sharpen', 'reframe', 'architect', 'arena', 'figure-it-out', 'in-your-own-words', 'requirement', 'prompt', '规划', '拆解',
  ]),
  cat('principle-design', '原则 · 设计与建模', 20, '先想清楚结构与边界再动手', [
    '原则', '类型', '边界', '模型', '建模', '状态机', '数据结构', '原型', '重设计', '体验优先', '类型系统', '幂等', '共享状态',
  ]),
  cat('principle-verify', '原则 · 验证与排障', 30, '证明它真的能用，出错追到根因', [
    '原则', '验证', '证明', '测试', '排障', '根因', '数字', '测量', '失败', '前提', '可验证单元',
  ]),
  cat('principle-discipline', '原则 · 精简与协作', 40, '先删再加，把经验写成结构', [
    '原则', '精简', '删除', '最小改动', '上下文', '协作', '迁移', '结构', '脚本', '生成器', '工具', '不要阻塞', '读者负担',
  ]),
  cat('code', '代码与工程实践', 50, '读懂代码、守住规范、清理冗余与坏习惯', [
    '代码', '理解', '架构', '模块', '讲清', '教学', '阅读代码', 'codebase', 'untangle', 'teach', 'how', 'why',
    '规范', '清理', '冗余', '注释', '风格', '最佳实践', 'typescript', 'eslint', 'lint', '重构', '重复错误', '规则', 'slop', '质量',
    '接口文档', 'api 文档', 'openapi', 'swagger', 'apidoc', '自动修复', 'correct', 'deslop', 'no-comments', 'no-prose',
  ]),
  cat('review-test', '审查、测试与排障', 60, '独立审查、可执行验证、形式化证明与问题定位', [
    '审查', '评审', '评估', '审计', '安全', '缺陷', '攻击', '攻破', '漏洞', '可维护性', 'review', 'audit', 'security',
    '合规', '权限', '敏感信息', '密钥泄露', '数据泄露',
    '测试', '回归', '基准', '形式化', 'tla', 'lean', 'tdd', 'benchmark', 'verification', 'verify', 'test', 'proof',
    'property', 'statechart', 'blast-radius', '性能数字', '单元测试', '集成测试', '测试覆盖率', '契约测试',
    '调试', '排障', '性能', '瓶颈', '追踪', '采样', '火焰图', 'cpu', 'stall', 'trace', 'profile', 'inspector', 'debug',
    'troubleshoot', '容器启动失败', '容器崩溃', '启动失败', '网络不通', '服务起不来', '慢查询', 'sql 优化',
    '索引优化', '报错', '日志排查', '排查',
  ]),
  cat('delivery', '交付与协作', 70, '盯 PR、修 CI、收口合并、汇报进展', [
    'pr', 'pull request', 'git', 'ci', '提交', '分支', '合并冲突', '冲突', '评审意见', '评论', '合并请求', 'commit', 'merge',
    'review comments', 'babysit', '发布', '上线', '金丝雀', '灰度', 'rollout', 'canary', '流水线', 'pipeline', '部署',
    '容器', '容器化', 'docker', 'kubernetes', 'k8s', 'helm', 'kustomize', '镜像', '副本', '伸缩',
    '进度', '汇报', '恢复', '待决', '总结', '进展', '短视频', '决策日志', 'ketchup', 'recall', 'what-did-i-get-done',
    'show-me-your-work',
  ]),
  cat('writing-design', '写作与视觉呈现', 80, '技术写作、润色表达、UI 设计与多模态素材', [
    '写作', '文档', '技术写作', '润色', '中文', '语气', '表达', '文案', '去 ai 腔', '人味', '重说', '改写', '写作风格',
    'writing', 'prose', 'humanize', 'voice', 'unslop', '会议记录', '会议纪要', '待办提炼', '笔记整理', '邮件', '公众号',
    '小红书', '种草',
    'ui', 'ux', '界面', '视觉', '配色', '字体', '设计系统', '交互', '排版', '幻灯片', 'ppt', '海报', '封面', '卡片', '网页',
    'design system', 'palette', 'typography', 'wireframe', 'social card', 'slide',
    '设计系统', '配色方案', '视觉设计', '界面设计', '交互设计', '版式',
    '图片', '图像', '裁剪', '压缩', '图标', '素材', '视频', '录制',
  ]),
  // 9 类体系：「文档、工具与自动化」并进来——它只有 3 个技能，独占一列不划算，
  // 而这批技能（office / computer-use / orchestration）本就属于工具与自动化。
  cat('platform', '平台、工具与自动化', 100, '插件与页面、技能配置、记忆、多代理编排、办公与桌面自动化', [
    '插件', '页面', '市场', '安装卡片', '应用内', '小工具', 'plugin', 'market', 'page', 'personalized', 'install card',
    '技能', '导航', '配置', '模型规则', '个人模式', 'automate', 'setup-pstack', 'poteto-help', '技能帮助', '推理强度',
    '记忆', '经验', '长期', '学习', '沉淀', 'memory', 'hindsight', 'reflect', '会话经验', '知识库', '文档检索',
    '语义搜索', 'embedding', 'rag',
    '工作流', '流程', '编排', '协同', '协作', '多代理', '子代理', '并行', 'worker', 'swarm', 'orchestration',
    'playbook', 'workflow', '调度', 'poteto-mode',
    // 原「文档、工具与自动化」的关键词
    'word', 'excel', 'powerpoint', 'pdf', 'office', 'pptx', 'docx', 'xlsx', '办公', '电子表格', '演示文稿', 'document',
    '转换', '批量处理文件', '模板', '表单', '文档转换', 'pdf 合并', 'pdf 拆分', '页面提取', 'file',
    '浏览器', '自动化', '终端', '工作区', '浏览器自动化', 'browser', 'automation', 'worktree', 'terminal', 'cli',
    'cua', 'computer use', 'computer-use', '桌面操作', '屏幕操作', 'gui 操作', '键鼠',
    'orca', 'ork', 'shell', '环境配置', '系统设置',
  ]),
  cat('other', '其他', 999, '暂时没有合适功能归属的技能', []),
])

// Categories removed in the 10-class taxonomy → the class that absorbed them.
/**
 * 分类判定逻辑的版本号。改动判据（人工表、关键词、并类）就加一，
 * 让所有自动归属整份重算——否则旧结果会一直挂在指纹缓存里，
 * 改了代码却看不到任何变化。
 */
export const CLASSIFY_VERSION = 3

export const RETIRED_CATEGORY_MAP = Object.freeze({
  'code-comprehension': 'code',
  'code-quality': 'code',
  review: 'review-test',
  testing: 'review-test',
  debugging: 'review-test',
  'git-pr': 'delivery',
  'progress-recovery': 'delivery',
  writing: 'writing-design',
  design: 'writing-design',
  'office-docs': 'platform',
  'tools-automation': 'platform',
  'files-automation': 'platform',
  'plugins-pages': 'platform',
  'skill-config': 'platform',
  'memory-learning': 'platform',
  'workflow-orchestration': 'platform',
  // Older taxonomies (v1/v3) — kept so a stale state.json never points at a
  // class that no longer exists.
  development: 'code',
  docs: 'writing-design',
  presentation: 'writing-design',
  research: 'review-test',
  prompting: 'requirements',
  workflow: 'delivery',
  memory: 'platform',
  media: 'writing-design',
  office: 'platform',
  'official-skills': 'other',
  'third-party-plugin-skills': 'other',
})

export const OFFICIAL_SKILL_PROVIDERS = Object.freeze(['dsh-office', 'dsh-official-plugins', 'dsh-personalized-pages', 'runtime'])

/** Curated functional assignments for the 85 currently known skills. */
export const FUNCTION_CATEGORY_BY_SKILL = Object.freeze({
  architect: 'requirements',
  arena: 'requirements',
  'figure-it-out': 'requirements',
  sharpen: 'requirements',
  reframe: 'requirements',
  'in-your-own-words': 'requirements',

  'principle-foundational-thinking': 'principle-design',
  'principle-boundary-discipline': 'principle-design',
  'principle-type-system-discipline': 'principle-design',
  'principle-model-the-domain': 'principle-design',
  'principle-redesign-from-first-principles': 'principle-design',
  'principle-experience-first': 'principle-design',
  'principle-exhaust-the-design-space': 'principle-design',
  'principle-separate-before-serializing-shared-state': 'principle-design',
  'principle-make-operations-idempotent': 'principle-design',

  'principle-prove-it-works': 'principle-verify',
  'principle-test-behavior-not-implementation': 'principle-verify',
  'principle-fix-root-causes': 'principle-verify',
  'principle-explain-the-number': 'principle-verify',
  'principle-attack-the-premise': 'principle-verify',
  'principle-sequence-verifiable-units': 'principle-verify',

  'principle-laziness-protocol': 'principle-discipline',
  'principle-subtract-before-you-add': 'principle-discipline',
  'principle-minimize-reader-load': 'principle-discipline',
  'principle-encode-lessons-in-structure': 'principle-discipline',
  'principle-build-the-lever': 'principle-discipline',
  'principle-guard-the-context-window': 'principle-discipline',
  'principle-never-block-on-the-human': 'principle-discipline',
  'principle-migrate-callers-then-delete-legacy-apis': 'principle-discipline',
  'principle-outcome-oriented-execution': 'principle-discipline',

  how: 'code-comprehension',
  teach: 'code-comprehension',
  why: 'code-comprehension',
  'untangle-codebase': 'code-comprehension',

  'typescript-best-practices': 'code-quality',
  deslop: 'code-quality',
  'no-comments': 'code-quality',
  correct: 'code-quality',
  'no-prose': 'code-quality',

  'thermo-nuclear-review': 'review',
  'thermo-nuclear-code-quality-review': 'review',
  thermos: 'review',
  interrogate: 'review',

  tdd: 'testing',
  'benchmark-checklist': 'testing',
  'blast-radius': 'testing',
  'create-verification-skill': 'testing',
  'maintain-verification-skill': 'testing',
  'create-formal-verification-skill': 'testing',
  'maintain-formal-verification-skill': 'testing',
  statechart: 'testing',

  'inspector-trace': 'debugging',

  babysit: 'git-pr',
  'fix-ci': 'git-pr',
  'fix-merge-conflicts': 'git-pr',
  'get-pr-comments': 'git-pr',
  'make-pr-easy-to-review': 'git-pr',

  'technical-writing': 'writing',
  unslop: 'writing',
  'humanizer-zh': 'writing',
  bro: 'writing',
  'guizang-voice': 'writing',

  ketchup: 'progress-recovery',
  'ketchup-video': 'progress-recovery',
  recall: 'progress-recovery',
  'what-did-i-get-done': 'progress-recovery',
  'show-me-your-work': 'progress-recovery',

  reflect: 'memory-learning',
  'hindsight-coding-agent': 'memory-learning',

  // 系统级清理：取证、枚举、移入废纸篓，属于工具与自动化，不是代码实践
  'macos-app-uninstall-cleanup': 'platform',

  'poteto-mode': 'workflow-orchestration',
  swarm: 'workflow-orchestration',
  orchestration: 'workflow-orchestration',

  'poteto-help': 'skill-config',
  'setup-pstack': 'skill-config',
  'automate-me': 'skill-config',

  'official-plugins': 'plugins-pages',
  'personalized-pages': 'plugins-pages',
  'dsh-market-install-card': 'plugins-pages',

  office: 'office-docs',

  'ui-ux-pro-max': 'design',
  'guizang-page-skill': 'design',
  'guizang-ppt-skill': 'design',
  'guizang-social-card-skill': 'design',

  'autoglm-browser-agent': 'tools-automation',
  'orca-cli': 'tools-automation',
})

export const SOURCE_LEVEL1 = Object.freeze([
  { id: 'official-host', name: '官方宿主', order: 10, hint: 'DSH 宿主或官方插件自带' },
  { id: 'third-party-plugin', name: '第三方插件', order: 20, hint: '已安装第三方插件自带' },
  { id: 'skill-pack', name: 'open-pstack 技能包', order: 30, hint: 'open-pstack 用户技能包：基础原则与工作流' },
  { id: 'external', name: '本地其他来源', order: 40, hint: '本机已识别、来源未登记的用户技能' },
])

const SOURCE_GROUPS = Object.freeze({
  'official-host': [
    { id: 'performance', name: '性能与诊断', order: 10, hint: 'CPU 追踪、性能排障与运行诊断' },
    { id: 'office', name: '办公文档', order: 20, hint: 'Word、Excel、PPT、PDF 文件处理' },
    { id: 'plugin-pages', name: '插件与页面搭建', order: 30, hint: 'DSH 插件使用帮助与应用内页面构建' },
  ],
  'third-party-plugin': [
    { id: 'design-output', name: '设计与视觉产出', order: 10, hint: 'UI/UX 设计库、网页排版、PPT 与社交卡片' },
    { id: 'writing-voice', name: '写作与表达', order: 20, hint: '语气档案与中文润色' },
    { id: 'code-understanding', name: '代码理解', order: 30, hint: '拆解和理解代码库' },
    { id: 'market', name: '插件市场', order: 40, hint: '市场安装与推荐卡片' },
  ],
  'external': [
    { id: 'project-scope', name: '项目专属', order: 3, hint: '放在当前工作区 .agents/skills 下，只对本项目可见' },
    { id: 'legacy-plugin', name: '旧插件遗留', order: 5, hint: '插件写入用户技能目录后，插件已卸载留下的生成技能' },
    { id: 'browser', name: '浏览器自动化', order: 10, hint: '自动操作网页与浏览器' },
    { id: 'memory', name: '记忆与上下文', order: 20, hint: '长期记忆与上下文注入' },
    { id: 'workspace', name: '协作与工作区工具', order: 30, hint: 'Orca 工作区、终端、工作树与多代理协作' },
  ],
})

const SOURCE_GROUP_BY_SKILL = Object.freeze({
  'inspector-trace': ['official-host', 'performance'],
  office: ['official-host', 'office'],
  'official-plugins': ['official-host', 'plugin-pages'],
  'personalized-pages': ['official-host', 'plugin-pages'],

  'ui-ux-pro-max': ['third-party-plugin', 'design-output'],
  'guizang-page-skill': ['third-party-plugin', 'design-output'],
  'guizang-ppt-skill': ['third-party-plugin', 'design-output'],
  'guizang-social-card-skill': ['third-party-plugin', 'design-output'],
  'guizang-voice': ['third-party-plugin', 'writing-voice'],
  'humanizer-zh': ['third-party-plugin', 'writing-voice'],
  'untangle-codebase': ['third-party-plugin', 'code-understanding'],
  'dsh-market-install-card': ['third-party-plugin', 'market'],

  'autoglm-browser-agent': ['external', 'browser'],
  'hindsight-coding-agent': ['external', 'memory'],
  'orca-cli': ['external', 'workspace'],
  orchestration: ['external', 'workspace'],
})

const SOURCE_LEVEL1_BY_ID = Object.fromEntries(SOURCE_LEVEL1.map((x) => [x.id, x]))
// open-pstack pack groups live directly under 技能包: no intermediate
// 基础原则/工作流 layer, so every source is uniformly 总分类 → 主项.
const PACK_GROUPS = Object.freeze([
  { id: 'principle-design', name: '原则 · 设计与建模', order: 10, hint: '先想清楚结构与边界再动手' },
  { id: 'principle-verify', name: '原则 · 验证与排障', order: 20, hint: '证明它真的能用，出错追到根因' },
  { id: 'principle-discipline', name: '原则 · 精简与协作', order: 30, hint: '先删再加，把经验写成结构' },
  { id: 'flow-plan', name: '工作流 · 需求与规划', order: 40, hint: '澄清目标、讲清系统、决定谁来做' },
  { id: 'flow-build', name: '工作流 · 编码与规范', order: 50, hint: '写测试、守类型、清理冗余与坏习惯' },
  { id: 'flow-check', name: '工作流 · 审查与验证', order: 60, hint: '攻破改动、审计质量、留下可重跑的验证' },
  { id: 'flow-ship', name: '工作流 · 交付与沉淀', order: 70, hint: '盯 PR、修 CI、汇报进展、沉淀个人习惯' },
])
const PACK_GROUP_BY_ID = Object.fromEntries(PACK_GROUPS.map((g) => [g.id, g]))

// Workflow skills regrouped by responsibility (the previous 11 buckets are
// retired); principles reuse their existing three buckets.
const PACK_SKILL_GROUP = Object.freeze({
  architect: 'flow-plan', 'in-your-own-words': 'flow-plan', sharpen: 'flow-plan',
  reframe: 'flow-plan', why: 'flow-plan', how: 'flow-plan', 'figure-it-out': 'flow-plan',
  teach: 'flow-plan', arena: 'flow-plan', swarm: 'flow-plan', 'poteto-mode': 'flow-plan',
  'poteto-help': 'flow-plan', 'setup-pstack': 'flow-plan',
  tdd: 'flow-build', 'typescript-best-practices': 'flow-build', deslop: 'flow-build',
  'no-comments': 'flow-build', 'no-prose': 'flow-build', correct: 'flow-build',
  'automate-me': 'flow-build', statechart: 'flow-build',
  'blast-radius': 'flow-check', interrogate: 'flow-check',
  'thermo-nuclear-review': 'flow-check', 'thermo-nuclear-code-quality-review': 'flow-check',
  thermos: 'flow-check', 'create-verification-skill': 'flow-check',
  'create-formal-verification-skill': 'flow-check', 'maintain-verification-skill': 'flow-check',
  'maintain-formal-verification-skill': 'flow-check', 'benchmark-checklist': 'flow-check',
  babysit: 'flow-ship', 'fix-ci': 'flow-ship', 'fix-merge-conflicts': 'flow-ship',
  'get-pr-comments': 'flow-ship', 'make-pr-easy-to-review': 'flow-ship',
  'what-did-i-get-done': 'flow-ship', ketchup: 'flow-ship', 'ketchup-video': 'flow-ship',
  recall: 'flow-ship', reflect: 'flow-ship', 'show-me-your-work': 'flow-ship',
  bro: 'flow-ship', unslop: 'flow-ship', 'technical-writing': 'flow-ship',
})

export function cloneDefaultCategories() {
  return DEFAULT_CATEGORIES.map((c) => ({ ...c, keywords: [...c.keywords] }))
}

function occurrenceCount(haystack, needle) {
  if (!haystack || !needle) return 0
  if (/^[a-z0-9][a-z0-9 -]*$/i.test(needle)) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp('(?<![a-z0-9])' + escaped + '(?![a-z0-9])', 'g')
    return (haystack.match(re) || []).length
  }
  let count = 0
  let at = 0
  while (true) {
    const i = haystack.indexOf(needle, at)
    if (i < 0) break
    count += 1
    at = i + Math.max(1, needle.length)
  }
  return count
}

export function classify(skill, categories = DEFAULT_CATEGORIES) {
  const name = String(skill?.name ?? '').toLowerCase()
  const desc = String(skill?.description ?? '').toLowerCase()
  const when = String(skill?.whenToUse ?? skill?.when_to_use ?? '').toLowerCase()
  // 人工表里写的是当时的分类 id，分类体系合并过几轮，那些 id 大多已退役。
  // 之前直接拿去比对现存分类，找不到就退回关键词打分——整张表的权威性形同虚设。
  // 先走一次退役映射，人工判断才真正生效。
  const curatedRaw = FUNCTION_CATEGORY_BY_SKILL[name]
  const curated = curatedRaw ? (RETIRED_CATEGORY_MAP[curatedRaw] || curatedRaw) : ''
  if (curated && categories.some((c) => c.id === curated)) return curated
  let best = 'other'
  let bestScore = 0
  let bestOrder = Infinity
  for (const cat of categories) {
    if (!cat || cat.id === 'other') continue
    let score = 0
    for (const raw of cat.keywords ?? []) {
      const kw = String(raw).toLowerCase()
      if (!kw) continue
      score += occurrenceCount(name, kw) * 3 + occurrenceCount(desc, kw) + occurrenceCount(when, kw)
    }
    if (score > bestScore || (score === bestScore && score > 0 && (cat.order ?? 999) < bestOrder)) {
      best = cat.id
      bestScore = score
      bestOrder = cat.order ?? 999
    }
  }
  return bestScore > 0 ? best : 'other'
}

// Plugins sometimes materialise a skill into the user skills root instead of
// shipping it through the bundled provider. Such files carry a build marker in
// SKILL.md; treat them as plugin-written so they are not mistaken for hand-made
// local skills. Deliberately conservative: only an explicit marker counts.
const GENERATED_MARKER = /<!--\s*(?:GENERATED from|Auto-generated|@generated|DO NOT EDIT)[^>]*-->/i

export function isPluginWritten(skill) {
  if (String(skill?.source ?? '') !== 'user-agents') return false
  const file = String(skill?.path ?? '')
  if (!file) return false
  try {
    return GENERATED_MARKER.test(fs.readFileSync(file, 'utf8').slice(0, 2000))
  } catch {
    return false
  }
}

/**
 * Auto-classification with fallback creation.
 * 1. An existing class that scores above zero wins (higher score first).
 * 2. No hit → derive a new class name from the skill's own name/description and
 *    reuse an existing class with the same name when one exists.
 * Returns { categoryId, created, category } where `category` is the object to
 * append to state.categories when `created` is true.
 */
const NEW_CATEGORY_LIMIT = 10

// Leading verbs and fillers that must never become a class name on their own
// ("管理一种…" → 管理一种 is meaningless as a category).
const GENERIC_PREFIX = /^(用于|用来|可以|能够|帮助|支持|管理|处理|整理|提供|实现|完成|进行|负责|主要|本技能|该技能|这个技能|一种|一个|某种|专有的|专门的|自定义的|自定义|相关|各种|多个|批量|生成|把|将|对|按|从|以)+/
// A usable Chinese class name is a noun phrase: short, and it must still carry
// some content after the generic prefix is stripped.
const ZH_NAME_MAX = 12
const ZH_NAME_MIN = 2

// Latin technical words that show up in Chinese skill descriptions. A class name
// is shown to the user, so it must read as pure Chinese; anything not in this
// table means we cannot name the class and the skill stays in 其他.
const TECH_WORD_ZH = Object.freeze({
  mock: '模拟', mocks: '模拟', api: '接口', apis: '接口', run: '运行', runner: '运行器',
  sync: '同步', deploy: '部署', export: '导出', import: '导入', backup: '备份',
  batch: '批量', convert: '转换', translate: '翻译', format: '格式化', sql: '查询', csv: '逗号分隔表',
  pdf: '文档', json: '结构化数据', yaml: '配置', xml: '数据', html: '网页', css: '样式',
  url: '链接', http: '网络', git: '版本管理', pr: '合并请求', ci: '流水线',
  cli: '命令行', ui: '界面', ux: '体验', llm: '大模型', ai: '智能',
  k8s: '容器编排', docker: '容器', kubernetes: '容器编排', helm: '容器编排',
  word: '文档', excel: '表格', ppt: '演示文稿', office: '办公文档',
  token: '词元', prompt: '提示词', skill: '技能', skills: '技能',
  emoji: '表情', id: '标识', idcard: '证件', mac: '系统', macos: '系统', ip: '地址',
})

// Replace translatable latin words; return '' when some word has no mapping, so
// the caller falls through to "no class" instead of showing mixed script.
function translateLatinWords(text) {
  const tokens = String(text).match(/[A-Za-z][A-Za-z0-9+#.-]*/g) || []
  for (const t of tokens) {
    if (!Object.prototype.hasOwnProperty.call(TECH_WORD_ZH, t.toLowerCase())) return ''
  }
  return String(text).replace(/[A-Za-z][A-Za-z0-9+#.-]*/g, (t) => TECH_WORD_ZH[t.toLowerCase()])
}

function chineseClassName(desc) {
  const clause = String(desc ?? '').trim().split(/[，,。；;：:\n]/).map((x) => x.trim()).filter(Boolean)[0] || ''
  if (!/^[\u4e00-\u9fa5]/.test(clause)) return ''
  // Drop a trailing "…的技能/…的工具/…的功能" so the noun stays in front.
  let zh = clause.replace(GENERIC_PREFIX, '').replace(/[的地得]?技能$|[的地得]?工具$|[的地得]?功能$/, '').trim()
  // Quality gate: no leftover fillers, no verbs-only fragments, sane length.
  if (zh.length < ZH_NAME_MIN || zh.length > ZH_NAME_MAX) return ''
  if (/^(的|地|得|和|与|及|或|在|把|将|对|为)$/.test(zh)) return ''
  if (!/[\u4e00-\u9fa5]/.test(zh)) return ''
  // Mixed script is not a class name: translate what we can, refuse the rest.
  if (/[A-Za-z]/.test(zh)) {
    const translated = translateLatinWords(zh)
    if (!translated) return ''
    zh = translated.replace(/\s+/g, '').trim()
    if (zh.length < ZH_NAME_MIN) return ''
  }
  return zh
}

function deriveCategoryName(skill) {
  // Chinese description first: it names the domain better than a transliterated
  // skill id. Only when it fails the quality gate do we fall back to the name.
  const zh = chineseClassName(skill?.description)
  if (zh) return zh
  const raw = String(skill?.name ?? '').replace(/[-_]+/g, ' ').trim()
  if (!raw) return ''
  const words = raw.split(/\s+/).filter(Boolean)
  // A single generic word ("tool", "w", "helper") names nothing worth a class.
  const CONTENTLESS = new Set(['tool', 'tools', 'helper', 'skill', 'utility', 'util', 'misc', 'test', 'demo', 'x', 'w', 'a'])
  if (words.length < 2 || words.every((w) => CONTENTLESS.has(w.toLowerCase()))) return ''
  // The English fallback must also read as a real name: translate what we can
  // and refuse anything we cannot, so no mixed-script class ever appears.
  const translated = translateLatinWords(words.join(' '))
  if (!translated) return ''
  const zhName = translated.replace(/\s+/g, '').trim()
  if (zhName.length < ZH_NAME_MIN || zhName.length > ZH_NAME_MAX) return ''
  return zhName
}

export function classifyWithFallback(skill, categories = DEFAULT_CATEGORIES, { limit = NEW_CATEGORY_LIMIT } = {}) {
  const base = classify(skill, categories)
  if (base !== 'other') return { categoryId: base, created: false, category: null }

  // A class named after the skill keeps later skills of the same family together.
  const wanted = deriveCategoryName(skill)
  if (wanted) {
    const existing = categories.find((c) => String(c.name).toLowerCase() === wanted.toLowerCase())
    if (existing) return { categoryId: existing.id, created: false, category: null }
  }

  // Skills of one family (e.g. zeta-format / quux-format) share a class: the
  // longest trailing word that an existing auto class already owns wins.
  const parts = String(skill?.name ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  const tail = parts.length > 1 ? parts[parts.length - 1] : ''
  if (tail) {
    const family = categories.find((c) => c.auto === true && String(c.id).endsWith('-' + tail))
    if (family) return { categoryId: family.id, created: false, category: null }
  }

  const autoCount = categories.filter((c) => c.auto === true).length
  if (!wanted || autoCount >= limit) return { categoryId: 'other', created: false, category: null }

  // A Chinese class name has no ASCII slug; keep a readable latin part when there
  // is one and always append a short hash so distinct names never collide.
  const slug = wanted.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const hash = createHash('sha1').update(wanted).digest('hex').slice(0, 6)
  const id = slug ? 'auto-' + slug + '-' + hash : 'auto-' + hash
  if (categories.some((c) => c.id === id)) {
    return { categoryId: 'other', created: false, category: null }
  }
  const maxOrder = Math.max(...categories.map((c) => Number(c.order) || 0))
  return {
    categoryId: id,
    created: true,
    category: { id, name: wanted, order: maxOrder + 10, hint: '自动创建：新技能没有命中已有分类', keywords: [], auto: true },
  }
}

// A skill under <workspace>/.agents/skills (or the harness-named twin) belongs to
// that workspace only. `skill.cwd` is the working directory the snapshot was
// built for, so the comparison stays relative to the project being viewed.
export function isProjectScoped(skill) {
  const file = String(skill?.path ?? '')
  const cwd = String(skill?.cwd ?? '')
  if (!file || !cwd) return false
  const prefixes = [path.join(cwd, '.agents', 'skills'), path.join(cwd, path.basename(String(skill?.harnessHome ?? '')) || '__none__', 'skills')]
  return prefixes.some((prefix) => prefix && file.startsWith(prefix + path.sep))
}

export function provenanceOf(skill) {
  const source = String(skill?.source ?? '')
  // `runtime` is a host-provided source (shipped by the app, read-only), not a
  // user-installed skill: classifying it as local put it under 本地其他来源.
  if (source === 'runtime') return 'official'
  if (source !== 'bundled') return 'local'
  const provider = String(skill?.provider ?? '')
  const path = String(skill?.path ?? '')
  if (OFFICIAL_SKILL_PROVIDERS.includes(provider) || provider === 'runtime') return 'official'
  if (path.includes('/@deepseek-ai/') || path.includes('/app.asar/')) return 'official'
  return 'third-party-plugin'
}

/** Detailed single-level functional category (also saved as the default assignment). */
export function sceneCategoryFor(skill, categories = DEFAULT_CATEGORIES) {
  return classify(skill, categories)
}

export function sourceGroupFor(skill, { inSkillPack = false } = {}) {
  const prov = provenanceOf(skill)
  const level1Id = prov === 'official' ? 'official-host'
    : prov === 'third-party-plugin' ? 'third-party-plugin'
      : inSkillPack ? 'skill-pack'
        : 'external'
  const level1 = SOURCE_LEVEL1_BY_ID[level1Id]
  let level2
  if (level1Id === 'skill-pack') {
    // Principles keep their curated function bucket; every workflow skill maps
    // explicitly. Unknown names fall back to the keyword classifier.
    const packId = PACK_SKILL_GROUP[String(skill?.name ?? '')]
      || (String(skill?.name ?? '').startsWith('principle-') ? classify(skill) : null)
    level2 = (packId && PACK_GROUP_BY_ID[packId]) || null
    if (!level2) {
      const functional = classify(skill)
      const c = DEFAULT_CATEGORIES.find((x) => x.id === functional)
      level2 = { id: 'fn-' + functional, name: (String(skill?.name ?? '').startsWith('principle-') ? '原则 · ' : '工作流 · ') + (c ? c.name : '其他'), order: 900, hint: c ? c.hint : '' }
    }
  } else if (level1Id === 'external' && isProjectScoped(skill)) {
    level2 = (SOURCE_GROUPS.external || []).find((g) => g.id === 'project-scope') || null
  } else if (level1Id === 'external' && isPluginWritten(skill)) {
    level2 = (SOURCE_GROUPS.external || []).find((g) => g.id === 'legacy-plugin') || null
  } else {
    const hit = SOURCE_GROUP_BY_SKILL[String(skill?.name ?? '')]
    if (hit && hit[0] === level1Id) {
      level2 = (SOURCE_GROUPS[level1Id] || []).find((g) => g.id === hit[1])
    }
    if (!level2) {
      const functional = classify(skill)
      const c = DEFAULT_CATEGORIES.find((x) => x.id === functional)
      level2 = { id: 'fn-' + functional, name: c ? c.name : '其他', order: 900, hint: c ? c.hint : '' }
    }
  }
  if (!level2) level2 = { id: 'fn-other', name: '其他', order: 900, hint: '' }
  return {
    level1Id, level1Name: level1.name, level1Hint: level1.hint,
    level2Id: level2.id, level2Name: level2.name, level2Hint: level2.hint || '',
    level1Key: level1Id,
    leafKey: level1Id + '--' + level2.id,
  }
}

/**
 * Summarize the model-invocation switches in one group from the skills' actual
 * state. Every skill counts toward on/off counts, including read-only ones;
 * `writableCount` only controls whether a group master is actionable.
 * State names: all-on, all-off, mixed, read-only, empty.
 */
export function switchSummary(cards) {
  const total = cards.length
  const on = cards.filter((c) => c.modelInvocable === true).length
  const writable = cards.filter((c) => c.writable === true).length
  // Mixed is decided by the actual on/off split first: a read-only group whose
  // members disagree must still show the indeterminate shape, just disabled.
  const split = total === 0 ? 'empty' : on === total ? 'all-on' : on === 0 ? 'all-off' : 'mixed'
  const state = writable === 0 ? 'read-only' : split
  return { count: total, onCount: on, offCount: total - on, writableCount: writable, mixed: split === 'mixed', state, split }
}

const countBy = (cards) => switchSummary(cards)

export function buildSourceIndex(cards) {
  const roots = SOURCE_LEVEL1.map((l1) => ({
    id: l1.id, name: l1.name, order: l1.order, hint: l1.hint,
    ...countBy([]), children: [],
  }))
  const byId = new Map(roots.map((r) => [r.id, r]))
  const childMaps = new Map(roots.map((r) => [r.id, new Map()]))
  const members = new Map(roots.map((r) => [r.id, []]))
  for (const card of cards) {
    const sg = card.sourceGroup
    if (!sg) continue
    // The retired 「手动安装」 bucket folds into 本地其他来源.
    const level1Id = sg.level1Id === 'other' ? 'external' : sg.level1Id
    if (!byId.has(level1Id)) continue
    const root = byId.get(level1Id)
    members.get(root.id).push(card)
    const cmap = childMaps.get(root.id)
    let child = cmap.get(sg.leafKey)
    if (!child) {
      // Every source resolves its 主项 from one table keyed by the group id.
      const known = root.id === 'skill-pack'
        ? PACK_GROUP_BY_ID[sg.level2Id]
        : (SOURCE_GROUPS[root.id] || []).find((g) => g.id === sg.level2Id)
      child = {
        id: sg.leafKey, groupId: sg.level2Id, name: sg.level2Name,
        order: known?.order ?? 900, hint: sg.level2Hint,
        ...countBy([]), children: [], _cards: [],
      }
      cmap.set(sg.leafKey, child)
      root.children.push(child)
    }
    child._cards.push(card)
  }
  for (const root of roots) {
    Object.assign(root, countBy(members.get(root.id)))
    root.children.sort((a, b) => (a.order - b.order) || a.name.localeCompare(b.name, 'zh-CN'))
    for (const child of root.children) {
      const childCards = child._cards
      delete child._cards
      Object.assign(child, countBy(childCards))
    }
  }
  return roots
}
