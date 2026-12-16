/**
 * Two independent skill indexes:
 * 1. Source hierarchy: 官方宿主 / 第三方插件 / open-pstack 技能包 / 本地其他来源 / 手动安装,
 *    each split by function or use scope (技能包 includes 基础原则 / 工作流 and function categories).
 * 2. Detailed single-level function taxonomy for quickly understanding what a
 *    skill does. classification is deterministic and offline; known skill names
 *    use curated assignments, new names fall back to keyword scoring.
 */

const cat = (id, name, order, hint, keywords) => ({ id, name, order, hint, keywords })

export const DEFAULT_CATEGORIES = Object.freeze([
  cat('requirements', '需求澄清与方案设计', 10, '把目标问清、把方案做深，再开始动手', [
    '需求', '方案', '设计', '原型', '提示词', '重写', '澄清', '复述', '取舍', '架构设计', 'brainstorm', 'sharpen', 'reframe', 'architect', 'arena', 'figure-it-out', 'requirement', 'prompt',
  ]),
  cat('principle-design', '原则 · 设计与建模', 20, '数据结构、边界、类型、状态和产品取舍的底层原则', [
    '原则', '类型', '边界', '模型', '建模', '状态机', '数据结构', '原型', '重设计', '体验优先', '类型系统', '幂等', '共享状态',
  ]),
  cat('principle-verify', '原则 · 验证与排障', 30, '证明结果、解释数字、写行为测试和追根因的原则', [
    '原则', '验证', '证明', '测试', '排障', '根因', '数字', '测量', '失败', '前提', '可验证单元',
  ]),
  cat('principle-discipline', '原则 · 精简与协作', 40, '少做、做对、留下结构，并让协作与迁移更稳的原则', [
    '原则', '精简', '删除', '最小改动', '上下文', '协作', '迁移', '结构', '脚本', '生成器', '工具', '不要阻塞', '读者负担',
  ]),
  cat('code-comprehension', '代码理解与架构', 50, '读懂现有代码、模块边界和设计原因', [
    '代码', '理解', '架构', '模块', '为什么', '为什么这样设计', '讲清', '教学', '阅读代码', 'codebase', 'untangle', 'teach', 'how', 'why',
  ]),
  cat('code-quality', '编码规范与清理', 60, '清掉冗余、注释噪音和重复错误，把规则变成约束', [
    '规范', '清理', '冗余', '注释', '风格', '最佳实践', 'typescript', 'eslint', 'lint', '重构', '重复错误', '规则', 'slop', '质量',
  ]),
  cat('review', '审查与评估', 70, '从缺陷、安全、可维护性角度做独立审查', [
    '审查', '评审', '评估', '审计', '代码质量', '安全', '缺陷', '攻击', '攻破', '漏洞', '可维护性', 'review', 'audit', 'security', 'code quality',
  ]),
  cat('testing', '测试与验证', 80, '写失败测试、可执行验证、形式化模型和性能基准核对', [
    '测试', '验证', '回归', '基准', '形式化', '证明', 'tla', 'lean', 'tdd', 'benchmark', 'verification', 'verify', 'test', 'proof', 'property', 'statechart', 'blast-radius', '性能数字',
  ]),
  cat('debugging', '调试与性能诊断', 90, '定位运行问题和性能瓶颈，用真实采集数据说话', [
    '调试', '排障', '性能', '瓶颈', '追踪', '采样', '火焰图', 'cpu', 'stall', 'trace', 'profile', 'inspector', 'debug', 'troubleshoot',
  ]),
  cat('git-pr', 'Git 与 PR 协作', 100, 'CI、冲突、评审意见、PR 描述与合并维护', [
    'pr', 'pull request', 'git', 'ci', '提交', '分支', '合并', '冲突', '评审意见', '评论', '合并请求', 'commit', 'merge', 'review comments', 'babysit',
  ]),
  cat('writing', '写作与表达优化', 110, '技术写作、去 AI 腔、中文润色、复述与个人语气', [
    '写作', '文档', '技术写作', '润色', '中文', '语气', '表达', '文案', '去 ai 腔', '人味', '重说', '改写', '写作风格', 'writing', 'prose', 'humanize', 'voice', 'unslop',
  ]),
  cat('progress-recovery', '进度汇报与会话恢复', 120, '离开再回来时快速恢复进度、待决事项和交付记录', [
    '进度', '汇报', '恢复', '最近', '会话', '待决', '总结', '进展', '短视频', '决策日志', 'ketchup', 'recall', 'what-did-i-get-done', 'show-me-your-work',
  ]),
  cat('memory-learning', '记忆与经验沉淀', 130, '把会话经验沉淀成长期记忆，或写回技能改进', [
    '记忆', '经验', '长期', '学习', '沉淀', '上下文', 'memory', 'hindsight', 'reflect', '会话经验',
  ]),
  cat('workflow-orchestration', '工作流与多代理协作', 140, '总入口、流程编排、多代理并行或竞争', [
    '工作流', '流程', '编排', '协同', '协作', '多代理', '子代理', '并行', 'worker', 'swarm', 'orchestration', 'playbook', 'workflow', '调度', 'poteto-mode',
  ]),
  cat('skill-config', '技能导航与配置', 150, '找到合适的技能、配置角色模型、创建个人模式', [
    '技能', '导航', '配置', '模型规则', '个人模式', '自动化', 'automate', 'setup-pstack', 'poteto-help', '技能帮助', '推理强度',
  ]),
  cat('plugins-pages', '插件、页面与技能市场', 160, 'DSH 插件帮助、应用内页面搭建、插件市场安装', [
    '插件', '页面', '市场', '安装卡片', '应用内', '小工具', 'plugin', 'market', 'page', 'personalized', 'install card',
  ]),
  cat('office-docs', '办公文档与文件处理', 170, 'Word、PowerPoint、Excel、PDF 的读写、转换与渲染', [
    'word', 'excel', 'powerpoint', 'pdf', 'office', 'pptx', 'docx', 'xlsx', '办公', '电子表格', '演示文稿', 'document',
  ]),
  cat('design', '设计与视觉呈现', 180, 'UI/UX 设计系统、网页排版、网页 PPT 和社交卡片', [
    'ui', 'ux', '界面', '视觉', '配色', '字体', '设计系统', '交互', '排版', '幻灯片', 'ppt', '海报', '封面', '卡片', '网页', 'design system', 'palette', 'typography', 'wireframe', 'social card', 'slide',
  ]),
  cat('tools-automation', '工具与浏览器自动化', 190, '浏览器自动化、Orca 工作区、终端与外部工具操作', [
    '浏览器', '自动化', 'ork', 'orca', '终端', '工作区', '浏览器自动化', 'browser', 'automation', 'worktree', 'terminal', 'cli',
  ]),
  cat('other', '其他', 200, '暂时没有合适功能归属的技能', []),
])

export const LEGACY_CATEGORY_IDS = Object.freeze(['development', 'quality', 'docs', 'design', 'research', 'workflow', 'memory', 'other'])
export const LEGACY_V3_CATEGORY_IDS = Object.freeze([
  'development', 'review', 'testing', 'debugging', 'git-pr', 'docs', 'design', 'presentation',
  'research', 'prompting', 'workflow', 'memory', 'media', 'office',
  'official-skills', 'third-party-plugin-skills', 'other',
])
export const PROTECTED_CATEGORY_IDS = Object.freeze(['official-skills', 'third-party-plugin-skills', 'other'])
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
const PRINCIPLE_GROUP = { id: 'principles', name: '基础原则', order: 10, hint: '单条可复用的工程原则，模型按需读取，也支持显式调用' }
const WORKFLOW_GROUP = { id: 'workflows', name: '工作流', order: 20, hint: '可独立调用的工作流与操作技能' }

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
  const curated = FUNCTION_CATEGORY_BY_SKILL[name]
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

export function provenanceOf(skill) {
  const source = String(skill?.source ?? '')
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
      : inSkillPack ? 'skill-pack' : 'external'
  const level1 = SOURCE_LEVEL1_BY_ID[level1Id]
  let level2
  if (level1Id === 'skill-pack') {
    level2 = String(skill?.name ?? '').startsWith('principle-') ? PRINCIPLE_GROUP : WORKFLOW_GROUP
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
  const state = total === 0 ? 'empty' : writable === 0 ? 'read-only'
    : on === total ? 'all-on' : on === 0 ? 'all-off' : 'mixed'
  return { count: total, onCount: on, offCount: total - on, writableCount: writable, mixed: state === 'mixed', state }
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
      const known = root.id === 'skill-pack'
        ? (sg.level2Id === 'principles' ? PRINCIPLE_GROUP : WORKFLOW_GROUP)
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
      if (root.id === 'skill-pack') {
        const byFunction = new Map()
        for (const card of childCards) {
          const catId = card.categoryId || 'other'
          if (!byFunction.has(catId)) {
            const c = DEFAULT_CATEGORIES.find((x) => x.id === catId)
            byFunction.set(catId, {
              id: child.id + '--' + catId, functionCategoryId: catId,
              name: c ? c.name : '其他', hint: c ? c.hint : '', order: c ? c.order : 900,
              ...countBy([]), _cards: [],
            })
          }
          byFunction.get(catId)._cards.push(card)
        }
        child.children = Array.from(byFunction.values()).map((grand) => {
          const { _cards, ...counts } = grand
          return { ...counts, ...countBy(_cards) }
        }).sort((a, b) => (a.order - b.order) || a.name.localeCompare(b.name, 'zh-CN'))
      }
    }
  }
  return roots
}
