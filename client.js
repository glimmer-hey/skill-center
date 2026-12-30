window.__ModuleLoader__.load({
  id: '@glimmer-hey/skill-center',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useMemo, useRef, useCallback, Fragment } = React

    const NS = 'skill-center'
    const API = 'api/skill-center/'

    /**
     * 把前端错误送回插件自己的状态文件。
     *
     * 面板在挂载或副作用里抛错时，用户只会看到「进不去」，而控制台没人会开。
     * 这里主动上报，排查时读 state.json 的 clientErrors 就有原文。
     */
    function reportClientError(kind, error) {
      try {
        const message = error && (error.message || String(error))
        const stack = error && error.stack ? error.stack : ''
        const body = JSON.stringify({ kind, message, stack })
        fetch(new URL(API + 'client-error', document.baseURI).toString(), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
        }).catch(() => {})
      } catch {}
    }

    function apiUrl(path, params) {
      const q = params ? new URLSearchParams(params).toString() : ''
      return new URL(API + path + (q ? '?' + q : ''), document.baseURI).toString()
    }

    async function apiCall(path, options) {
      const o = options || {}
      const url = apiUrl(path, o.params)
      const init = { method: o.method || 'GET', headers: {} }
      if (o.body !== undefined) {
        init.headers['content-type'] = 'application/json'
        init.body = JSON.stringify(o.body)
      }
      let res
      try { res = await fetch(url, init) } catch (e) { throw new Error('无法连接技能中心：' + (e && e.message ? e.message : e)) }
      let body = null
      try { body = await res.json() } catch {}
      if (!res.ok) throw new Error((body && (body.error || body.message)) || ('HTTP ' + res.status))
      return body
    }

    const api = {
      // 带 cwd 时服务端按该目录算作用域：与「/」菜单用的是同一份隔离判定。
      snapshot: (cwd) => apiCall('snapshot', cwd ? { params: { cwd } } : undefined),
      detail: (name) => apiCall('detail', { params: { name } }),
      setTier: (name, tier) => apiCall('set-tier', { method: 'POST', body: { name, tier } }),
      adoptSkill: (name) => apiCall('adopt-skill', { method: 'POST', body: { name } }),
      isolation: () => apiCall('isolation'),
      usageScan: () => apiCall('usage-scan', { method: 'POST', body: {} }),
      scopeSuggest: () => apiCall('scope-suggest'),
      scopePlan: (claims, overrides) => apiCall('scope-plan', { method: 'POST', body: { claims, overrides } }),
      draftSave: (claims, pins, touched) => apiCall('isolation-draft', { method: 'POST', body: { action: 'save', claims, pins, touched } }),
      draftClear: () => apiCall('isolation-draft', { method: 'POST', body: { action: 'clear' } }),
      scopeApply: (decisions) => apiCall('scope-apply', { method: 'POST', body: { decisions } }),
      scopeRollback: () => apiCall('scope-rollback', { method: 'POST', body: {} }),
      projectEdit: (action, root, name) => apiCall('project-edit', { method: 'POST', body: { action, root, name } }),
      categoryMaster: (target, value) => apiCall('category-master', {
        method: 'POST',
        body: typeof target === 'string' ? { categoryId: target, value } : { ...target, value },
      }),
      marketStatus: () => apiCall('market-status'),
      marketAudit: () => apiCall('market-audit'),
      marketUpdate: (name, source) => apiCall('market-update', { method: 'POST', body: { name, source } }),
      marketSync: (source) => apiCall('market-sync', { method: 'POST', body: { source } }),
      marketList: (source, query, page, size) => apiCall('market-list', { params: { source: source || '', query: query || '', page: String(page || 1), size: String(size || 30) } }),
      marketInstall: (name, source) => apiCall('market-install', { method: 'POST', body: { name, source } }),
      marketClear: (source) => apiCall('market-clear', { method: 'POST', body: { source } }),
      deleteSkill: (name) => apiCall('delete-skill', { method: 'POST', body: { name } }),
      rescan: () => apiCall('rescan', { method: 'POST', body: {} }),
      trashList: () => apiCall('trash-list'),
      trashRestore: (entry) => apiCall('trash-restore', { method: 'POST', body: { entry } }),
      trashEmpty: () => apiCall('trash-empty', { method: 'POST', body: {} }),
      createSkill: (input) => apiCall('create-skill', { method: 'POST', body: input }),
      installSkill: (url) => apiCall('install-skill', { method: 'POST', body: { url } }),
      updateSkill: (name) => apiCall('update-skill', { method: 'POST', body: { name } }),
    }

    function fmtTime(iso) {
      if (!iso) return '—'
      try { return new Date(iso).toLocaleTimeString('zh-CN', { hour12: false }) } catch { return String(iso) }
    }

    function fmtDate(iso) {
      if (!iso) return '—'
      try {
        const d = new Date(iso)
        const p = (n) => String(n).padStart(2, '0')
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
      } catch { return String(iso) }
    }

    function fmtBytes(n) {
      if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
      if (n < 1024) return n + ' B'
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
      return (n / 1024 / 1024).toFixed(1) + ' MB'
    }

    /** Token counts are estimates; keep them readable instead of exact-looking. */
    function fmtTokens(n) {
      if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
      if (n < 1000) return String(Math.round(n))
      if (n < 1000000) return (n / 1000).toFixed(1) + 'k'
      return (n / 1000 / 1000).toFixed(1) + 'M'
    }

    /** "12 次 · 2026-12-20" — the count is what matters, the date explains it. */
    function fmtUsage(usage) {
      if (!usage || !(usage.count > 0)) return ''
      const when = usage.lastUsedAt ? fmtDate(new Date(usage.lastUsedAt).toISOString()) : ''
      return '调用 ' + usage.count + ' 次' + (when ? ' · 最近 ' + when : '')
    }

    function installLabel(record) {
      if (!record) return ''
      if (record.kind === 'market') return '市场 · ' + (record.source || '未知来源')
      if (record.kind === 'repo') return '链接安装'
      if (record.kind === 'local') return '本地新建'
      if (record.kind === 'bundled') return '内置技能包'
      return String(record.kind || '')
    }

    function installUpdatable(record) {
      return !!record && (record.kind === 'market' || record.kind === 'repo')
    }

    function skillMatchesQuery(skill, query) {
      const q = String(query || '').trim().toLowerCase()
      if (!q) return true
      const hay = [skill.name, skill.description, skill.whenToUse, skill.sourceLabel, skill.provider].join(' ').toLowerCase()
      return q.split(/\s+/).filter(Boolean).every((token) => hay.includes(token))
    }

    /** 技能的调用档位；没存过档位就是默认的「开启」。 */
    function tierOf(skill) {
      return skill && skill.tier && skill.tier !== '' ? skill.tier : 'on'
    }

    /**
     * 一条技能是否命中当前筛选。任一维为 'all' 就是这一维不筛。
     *
     * 这段本来写在组件里，用组件内的 const 箭头函数判定档位；那种写法在渲染期
     * 靠短路侥幸不报错，一旦点了档位就会撞上暂时性死区，整个面板直接黑屏。
     * 放到模块级并收成一个函数后，判定不再依赖组件内的声明顺序。
     */
    function matchesFilters(skill, f) {
      if (!skillMatchesQuery(skill, f.query)) return false
      if (f.category !== 'all' && (skill.categoryId || 'other') !== f.category) return false
      if (f.owner === 'own' && !skill.writable) return false
      if (f.owner === 'readonly' && skill.writable) return false
      const scopeMode = skill.scope ? skill.scope.mode : 'global'
      if (f.scope === 'global' && scopeMode !== 'global') return false
      if (f.scope === 'scoped' && scopeMode === 'global') return false
      if (f.tier !== 'all' && tierOf(skill) !== f.tier) return false
      return true
    }

    function invocationModeMeta(skill) {
      const model = !!skill.modelInvocable
      const user = !!skill.userInvocable
      if (model && user) return {
        key: 'both', label: '双向可调用',
        detail: '模型可以自动调用；你也可以在输入框通过 / 技能名 手动调用。',
      }
      if (model) return {
        key: 'model-only', label: '仅模型可调用',
        detail: '只允许模型调用；不会出现在输入框的 / 手动调用菜单，避免被手动误触发。',
      }
      if (user) return {
        key: 'user-only', label: '仅用户可手动调用',
        detail: '不在模型技能目录中；只有你在输入框通过 / 技能名 手动调用时，才会把完整内容加载给模型。',
      }
      return {
        key: 'off', label: '已停用',
        detail: '模型与用户都无法调用；不会进入模型技能目录，也不会出现在 / 手动调用菜单。',
      }
    }

    // Summaries are computed from the complete membership in the API snapshot.
    // The visible/filtered cards are deliberately NOT passed into this helper.



    function useCenterData(scopeCwd) {
      const [data, setData] = useState(null)
      const [error, setError] = useState('')
      const [loading, setLoading] = useState(true)
      const alive = useRef(true)
      const pending = useRef(null)
      const queued = useRef(false)
      // 选择器改了就换口径重新取，但在飞请求不能读旧值，所以用 ref 兜住最新一个。
      const cwdRef = useRef(scopeCwd || '')
      cwdRef.current = scopeCwd || ''
      const reload = useCallback((silent) => {
        // Poll and action responses must never race: one read at a time, and
        // an explicit refresh arriving during a poll gets one fresh follow-up
        // instead of being dropped or resolving against pre-write state.
        if (pending.current) {
          if (!silent) queued.current = true
          return pending.current
        }
        const run = (async () => {
          let fresh = null
          try {
            const d = normalizeSnapshot(await api.snapshot(cwdRef.current || undefined))
            fresh = d
            if (d && alive.current) { setData(d); setError('') }
            else if (alive.current) setError('技能目录返回了无法识别的数据')
          } catch (e) {
            if (alive.current) setError(e && e.message ? e.message : String(e))
          } finally {
            pending.current = null
            if (alive.current) {
              setLoading(false)
              if (queued.current) { queued.current = false; void reload(false) }
            }
          }
          return fresh
        })()
        pending.current = run
        return run
      }, [])

      // One snapshot on mount. No polling and no reload on focus: the data is
      // refreshed only by the explicit 刷新 / 重新扫描 / 检查更新 actions.
      useEffect(() => {
        alive.current = true
        reload(false)
        return () => {
          alive.current = false
          queued.current = false
          pending.current = null
        }
      }, [reload, scopeCwd])

      return { data, error, loading, reload }
    }

    function Switch(props) {
      const checked = !!props.checked
      const mixed = !!props.mixed
      const disabled = !!props.disabled || !!props.loading
      return h('button', {
        type: 'button',
        className: 'smc-switch' + (checked ? ' smc-switch--on' : '') + (mixed ? ' smc-switch--mixed' : ''),
        role: 'switch',
        'aria-checked': mixed ? 'mixed' : (checked ? 'true' : 'false'),
        'aria-label': props.label || '开关',
        title: props.title || props.label || '',
        disabled,
        onClick: (e) => { e.stopPropagation(); if (!disabled) props.onChange(!checked) },
      }, h('span', { className: 'smc-switch-knob' }))
    }

    function Badge(props) {
      return h('span', { className: 'smc-badge' + (props.tone ? ' smc-badge--' + props.tone : ''), title: props.title || '' }, props.children)
    }

    function Kpi(props) {
      // 可点的指标仍是「数字」，只是能点一下把列表筛到它那一项；不做成动作按钮，
      // 否则指标带又会和动作组混在一起。
      const tappable = typeof props.onClick === 'function'
      return h(tappable ? 'button' : 'div', {
        className: 'smc-kpi' + (tappable ? ' smc-kpi--stat' : '') + (tappable && props.active ? ' is-active' : ''),
        title: props.title || undefined,
        ...(tappable ? { type: 'button', onClick: props.onClick, 'aria-pressed': props.active ? 'true' : 'false' } : {}),
      },
        h('div', { className: 'smc-kpi-main' },
          h('div', { className: 'smc-kpi-value' },
            String(props.value),
            props.unit ? h('span', { className: 'smc-kpi-unit' }, props.unit) : null),
          h('div', { className: 'smc-kpi-label' }, props.label)))
    }

    function KpiAction(props) {
      const hasValue = props.value !== undefined && props.value !== null
      return h('button', {
        type: 'button',
        className: 'smc-kpi smc-kpi--click' + (hasValue ? ' smc-kpi--value' : ''),
        title: props.hint || props.label,
        onClick: props.onClick,
        disabled: !!props.disabled,
      },
        h('div', { className: 'smc-kpi-main' },
          hasValue
            ? h('div', { className: 'smc-kpi-value' },
              props.glyph ? h('span', { className: 'smc-kpi-inline-icon', 'aria-hidden': 'true' }, props.glyph) : null,
              String(props.value))
            : h('div', { className: 'smc-kpi-action-icon', 'aria-hidden': 'true' }, props.glyph || '＋'),
          h('div', { className: 'smc-kpi-label' },
            props.label,
            props.corner ? h('span', { className: 'smc-kpi-corner' }, ' · ' + props.corner) : null)
        )
      )
    }

    const CATEGORY_VISUAL = {
      requirements: { glyph: 'design', label: '需求澄清与方案设计', steps: ['澄清目标', '比较方案', '确认取舍'] },
      'principle-design': { glyph: 'design', label: '原则 · 设计与建模', steps: ['厘清边界', '建立模型', '按原则取舍'] },
      'principle-verify': { glyph: 'review', label: '原则 · 验证与排障', steps: ['写下断言', '运行验证', '追到根因'] },
      'principle-discipline': { glyph: 'memory', label: '原则 · 精简与协作', steps: ['先删再加', '写成结构', '小步协作'] },
      'code-comprehension': { glyph: 'research', label: '代码理解与架构', steps: ['读懂代码', '画出边界', '讲清设计'] },
      'code-quality': { glyph: 'code', label: '编码规范与清理', steps: ['发现噪音', '改成约束', '删掉多余'] },
      review: { glyph: 'review', label: '审查与评估', steps: ['收集变更', '审查缺陷', '给出结论'] },
      testing: { glyph: 'review', label: '测试与验证', steps: ['准备用例', '执行校验', '输出结论'] },
      debugging: { glyph: 'research', label: '调试与性能诊断', steps: ['采集证据', '定位瓶颈', '验证修复'] },
      'git-pr': { glyph: 'workflow', label: 'Git 与 PR 协作', steps: ['检查分支', '处理改动', '验证合并'] },
      writing: { glyph: 'docs', label: '写作与表达优化', steps: ['明确读者', '组织内容', '润色交付'] },
      'progress-recovery': { glyph: 'workflow', label: '进度汇报与会话恢复', steps: ['收集进展', '标出待决', '给出下一步'] },
      'memory-learning': { glyph: 'memory', label: '记忆与经验沉淀', steps: ['提取经验', '沉淀结构', '按需复用'] },
      'workflow-orchestration': { glyph: 'workflow', label: '工作流与多代理协作', steps: ['拆解任务', '分派子代理', '汇总验证'] },
      'skill-config': { glyph: 'generic', label: '技能导航与配置', steps: ['找到技能', '配置模型', '验证生效'] },
      'plugins-pages': { glyph: 'generic', label: '插件、页面与技能市场', steps: ['确认插件', '搭建页面', '验证产物'] },
      'office-docs': { glyph: 'docs', label: '办公文档与文件处理', steps: ['读取文件', '处理内容', '导出结果'] },
      design: { glyph: 'design', label: '设计与视觉呈现', steps: ['选择风格', '生成版式', '导出成品'] },
      'tools-automation': { glyph: 'workflow', label: '工具与浏览器自动化', steps: ['接入工具', '执行操作', '回读结果'] },
      other: { glyph: 'generic', label: '通用技能', steps: ['读取输入', '执行技能', '产出结果'] },
    }
    const FALLBACK_VISUAL = { glyph: 'generic', label: '通用技能', steps: ['读取输入', '执行技能', '产出结果'] }

    function pickVisual(skill) {
      return CATEGORY_VISUAL[skill.categoryId] || { ...FALLBACK_VISUAL, label: skill.categoryName || '通用技能' }
    }

    function MotifGlyph(props) {
      const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }
      const id = props.id
      let children
      if (id === 'review') children = [h('circle', { cx: 18, cy: 18, r: 9, ...common }), h('path', { d: 'M25 25l6 6', ...common }), h('path', { d: 'M14 18l3 3 5-6', ...common })]
      else if (id === 'code') children = [h('path', { d: 'M14 12 6 20l8 8M26 12l8 8-8 8M22 9l-4 22', ...common })]
      else if (id === 'docs') children = [h('path', { d: 'M10 6h14l7 7v21H10z', ...common }), h('path', { d: 'M24 6v7h7M14 18h12M14 23h12M14 28h8', ...common })]
      else if (id === 'design') children = [h('rect', { x: 6, y: 6, width: 28, height: 28, rx: 4, ...common }), h('circle', { cx: 20, cy: 20, r: 7, ...common }), h('path', { d: 'M20 13v14M13 20h14', ...common })]
      else if (id === 'research') children = [h('circle', { cx: 18, cy: 18, r: 9, ...common }), h('path', { d: 'M25 25l6 6M14 24v-4M18 24v-7M22 24v-2', ...common })]
      else if (id === 'workflow') children = [h('rect', { x: 3, y: 17, width: 9, height: 9, rx: 2, ...common }), h('rect', { x: 15, y: 4, width: 9, height: 9, rx: 2, ...common }), h('rect', { x: 15, y: 29, width: 9, height: 9, rx: 2, ...common }), h('path', { d: 'M12 22h3M24 13v4M24 22v7', ...common })]
      else if (id === 'memory') children = [h('ellipse', { cx: 20, cy: 10, rx: 11, ry: 5, ...common }), h('path', { d: 'M9 10v20c0 3 5 5 11 5s11-2 11-5V10M9 20c0 3 5 5 11 5s11-2 11-5', ...common })]
      else if (id === 'media') children = [h('rect', { x: 4, y: 8, width: 32, height: 23, rx: 3, ...common }), h('path', { d: 'M17 15l8 5-8 5z', ...common })]
      else children = [h('circle', { cx: 20, cy: 20, r: 4, fill: 'currentColor' }), h('path', { d: 'M20 6v7M20 27v7M6 20h7M27 20h7', ...common }), h('circle', { cx: 20, cy: 6, r: 2, ...common }), h('circle', { cx: 20, cy: 34, r: 2, ...common }), h('circle', { cx: 6, cy: 20, r: 2, ...common }), h('circle', { cx: 34, cy: 20, r: 2, ...common })]
      return h('svg', { className: 'smc-diagram-icon', viewBox: '0 0 40 40', 'aria-hidden': 'true' }, children)
    }

    function SkillDiagram(props) {
      const skill = props.skill
      const visual = pickVisual(skill)
      const motif = visual.glyph
      const steps = visual.steps
      const compact = props.compact === true
      return h('div', {
        className: 'smc-diagram' + (compact ? ' smc-diagram--compact' : ''),
        role: 'img',
        'aria-label': '功能示意图：' + visual.label + '，流程 ' + steps.join('，'),
      },
        h('div', { className: 'smc-diagram-main' },
          h(MotifGlyph, { id: motif }),
          h('div', { className: 'smc-diagram-copy' },
            h('div', { className: 'smc-diagram-title' }, '功能示意 · ' + visual.label),
            compact ? null : h('div', { className: 'smc-diagram-sub' }, '依据分类与简介关键词匹配，用于快速识别能力方向')
          )
        ),
        h('div', { className: 'smc-diagram-flow', 'aria-hidden': 'true' },
          steps.map((step, i) => h('span', { key: step + i, className: 'smc-diagram-part' },
            h('span', { className: 'smc-diagram-step' }, step),
            i < steps.length - 1 ? h('span', { className: 'smc-diagram-arrow' }, '→') : null
          ))
        )
      )
    }

    // The overview lists every skill under its level-1 group instead of paging:
    // a pager hid newly discovered skills behind a second page.
    function SkillGrid({ id, cards, renderCard }) {
      return h('div', { id, className: 'smc-grid' }, (cards || []).map(renderCard))
    }

    // 五档：每一档是「可见性 × 放行」的一个固定组合。值存在插件自己的状态里，
    // 不改 SKILL.md，所以只读来源、内置来源也能单独切换。
    const TIERS_UI = [
      { key: 'on', label: '开启', hint: '模型自动调用，也可手动点' },
      { key: 'name-only', label: '只露名字', hint: '模型只见名字不占上下文，仍可手动点' },
      { key: 'user-only', label: '只给用户', hint: '不进模型技能目录，只有手动点才加载' },
      { key: 'off', label: '关闭', hint: '模型和用户都不能用' },
    ]

    function TierSelect(props) {
      const current = TIERS_UI.find((t) => t.key === props.value) || TIERS_UI[0]
      return h('select', {
        className: 'smc-select smc-tier',
        value: props.value,
        disabled: props.disabled,
        title: '调用档位：' + current.hint,
        'aria-label': props.label + ' 的调用档位，当前为' + current.label,
        onClick: (e) => e.stopPropagation(),
        onChange: (e) => { e.stopPropagation(); props.onChange(e.target.value) },
      }, ...TIERS_UI.map((t) => h('option', { value: t.key, title: t.hint }, t.label)))
    }

    function SkillCard(props) {
      const s = props.skill
      const busy = props.busy === s.name
      const mode = invocationModeMeta(s)
      const update = s.updateSource || {}
      return h('article', {
        className: 'smc-card' + (s.isNew ? ' smc-card--new' : '') + (busy ? ' smc-card--busy' : ''),
        tabIndex: 0,
        'aria-label': '技能 ' + s.name,
        onClick: () => props.onOpen(s.name),
        onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); props.onOpen(s.name) } },
      },
        h('div', { className: 'smc-card-top' },
          h('div', { className: 'smc-name-row' },
            h('h3', { className: 'smc-name', title: s.name }, s.name),
            s.isNew ? h(Badge, { tone: 'new' }, '新') : null,
            h('span', { className: 'smc-source', title: '来源：' + (s.source || '') }, s.sourceLabel || s.source),
            isAdoptable(s) ? h('button', {
              type: 'button',
              className: 'smc-adopt-chip',
              title: '移到插件自有目录：留在用户技能目录里就没法按项目隔离',
              onClick: (e) => { e.stopPropagation(); props.onAdopt(s) },
            }, '收归') : null,
            s.install ? h('span', {
              className: 'smc-install-chip smc-install-chip--' + (s.install.kind || 'other'),
              title: '安装来源：' + installLabel(s.install) + (s.install.installedAt ? '（' + fmtDate(s.install.installedAt) + ' 安装）' : ''),
            }, installLabel(s.install)) : null
          ),
          h('span', { className: 'smc-card-switch' },
            s.tier !== null && s.tier !== undefined
              ? h(TierSelect, {
                value: s.tier,
                disabled: busy,
                label: s.name,
                onChange: (tier) => props.onSetTier(s, tier),
              })
              : h(TierReadonly, { skill: s })
          )
        ),
        h('div', { className: 'smc-card-text' },
          h('p', { className: 'smc-desc', title: s.description || '' }, s.description || '（无简介）'),
          // 同批技能共用的更新标识由分组标题承担，卡片上不再重复 69 遍。
          !props.sharedUpdate && update.updateLabel
            ? h('p', { className: 'smc-update-line', title: update.updateNote || '' }, '更新 ' + update.updateLabel)
            : null
        ),
        // 一行元信息：字数、token、用量，全部 11px 灰字。归属与来源分组留在抽屉里。
        h('div', { className: 'smc-card-meta' },
          h('div', { className: 'smc-attrs' },
            h('span', { className: 'smc-attr' }, s.charCount + ' 字'),
            h('span', { className: 'smc-attr' }, typeof s.tokenEstimate === 'number' ? '≈' + s.tokenEstimate + ' token' : '无正文'),
            s.usage ? h('span', { className: 'smc-attr smc-attr--usage', title: '统计自宿主会话日志，点统计调用刷新' }, fmtUsage(s.usage)) : null
          ),
          h('span', { className: 'smc-card-more' }, '详情 ›')
        )
      )
    }

    /**
     * 还能不能「收归」：技能还在宿主会扫的用户技能目录里。
     * 只要还躺在那儿，宿主预设层就会用那一份，本插件的可见范围与开关都盖不住它；
     * 搬进自有目录之后才轮得到插件说话。
     */
    function isAdoptable(skill) {
      const src = String((skill && skill.source) || '')
      return String((skill && skill.provider) || '') === 'skill-center-local' && src.startsWith('user-')
    }

    // Project isolation: one block per top-level folder, listing the skills that
    // folder's workspaces can see. Paths come from the host, never hard-coded.
    function foreignTierOf(skill) {
      const model = skill.modelInvocable !== false
      const user = skill.userInvocable !== false
      if (model && user) return { key: 'on', label: '开启', note: '模型可自动调用，也可手动点' }
      if (model && !user) return { key: 'only-model', label: '仅模型', note: '模型可自动调用，不进手动菜单' }
      if (!model && user) return { key: 'user-only', label: '只给用户', note: '不进模型目录，只有手动点才加载' }
      return { key: 'off', label: '关闭', note: '模型和用户都不能用' }
    }

    function TierReadonly(props) {
      const t = foreignTierOf(props.skill)
      return h('span', {
        className: 'smc-tier-ro smc-tier-ro--' + t.key,
        title: '由宿主或所属插件提供，本插件不能修改。当前：' + t.note,
      }, t.label)
    }

    /** Last two segments, enough to tell workspaces apart in a narrow drawer. */
    function shortRoot(root) {
      const parts = String(root || '').split('/').filter(Boolean)
      return parts.slice(-2).join('/') || root
    }

    /** 一条已存的范围用中文说清：全局，还是只在/除了哪几个项目。 */
    function scopeWords(scope) {
      if (!scope || scope.mode === 'global') return '全局'
      const n = (scope.roots || []).length
      return scope.mode === 'scoped' ? '仅 ' + n + ' 个项目' : '除 ' + n + ' 个项目外'
    }

    /**
     * 技能的中文功能概念：取描述的第一句，够短才用。
     * 明细里只露英文 id 时，人得先记住每个 id 是干什么的才敢点「确定应用」；
     * 描述本身是英文的（少数技能）对中文界面没帮助，退回分类名。
     */
    function shortGloss(description, fallback) {
      // 括号里多半是例子与限定条件，先删掉再取首句，免得截断后留下半截括号。
      const text = String(description || '').replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, ' ').trim()
      if (text === '') return fallback || ''
      const first = (text.split(/[。；;.]/)[0] || text).trim()
      const cut = first.length > 22 ? first.slice(0, 22) + '…' : first
      return /[\u4e00-\u9fa5]/.test(cut) ? cut : (fallback || '')
    }

    function DetailDrawer(props) {
      const s = props.skill
      const mode = invocationModeMeta(s)
      const update = s.updateSource || {}
      const canSwitch = s.writable
      const canDelete = s.writable
      const [detail, setDetail] = useState(null)
      const [detailError, setDetailError] = useState('')
      const [busy, setBusy] = useState('')
      const [copyState, setCopyState] = useState('')
      const [confirmDelete, setConfirmDelete] = useState(false)
      const [updating, setUpdating] = useState(false)
      const [deleting, setDeleting] = useState(false)
      const closeRef = useRef(null)
      const bodyRef = useRef(null)
      const wheel = (event) => {
        if (event.ctrlKey) return
        let inner = event.target
        while (inner && inner !== document.body && inner !== document.documentElement) {
          if (inner.scrollHeight > inner.clientHeight + 1 && /(auto|scroll|overlay)/.test(window.getComputedStyle(inner).overflowY)) break
          inner = inner.parentElement
        }
        if (!inner || inner === document.body || inner === document.documentElement) return
        const max = inner.scrollHeight - inner.clientHeight
        if (event.deltaY < 0 ? inner.scrollTop <= 0 : inner.scrollTop >= max - 1) event.preventDefault()
      }
      useEffect(() => {
        const screen = document.documentElement, browsed = document.body, root = document.querySelector('.smc-root')
        const scroller = browsed.scrollWidth > browsed.clientWidth || browsed.scrollTop > 0 ? browsed : screen
        const top = scroller.scrollTop, left = scroller.scrollLeft
        for (const el of [screen, browsed, root]) {
          if (!el) continue
          el.style.setProperty('overflow', 'hidden', 'important')
          el.style.setProperty('overflow-anchor', 'none', 'important')
        }
        scroller.scrollTop = top; scroller.scrollLeft = left
        return () => {
          for (const el of [screen, browsed, root]) {
            if (!el) continue
            el.style.removeProperty('overflow'); el.style.removeProperty('overflow-anchor')
          }
          scroller.scrollTop = top; scroller.scrollLeft = left
        }
      }, [])
      useEffect(() => {
        try { closeRef.current?.focus({ preventScroll: true }) } catch {}
        const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); props.onClose() } }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [])
      useEffect(() => {
        let alive = true
        setDetail(null); setDetailError(''); setCopyState(''); setConfirmDelete(false); setDeleting(false)
        if (bodyRef.current) bodyRef.current.scrollTop = 0
        api.detail(s.name).then((d) => { if (alive) setDetail(d) }).catch((e) => { if (alive) setDetailError(e.message || String(e)) })
        return () => { alive = false }
      }, [s.name])


      const copyRaw = async () => {
        const text = detail ? (detail.raw || detail.content || '') : ''
        if (!text) return
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text)
          } else {
            const ta = document.createElement('textarea')
            ta.value = text
            ta.style.position = 'fixed'
            ta.style.opacity = '0'
            document.body.appendChild(ta)
            ta.select()
            const ok = document.execCommand('copy')
            ta.remove()
            if (!ok) throw new Error('clipboard unavailable')
          }
          setCopyState('已复制')
          if (props.say) props.say('已复制 ' + s.name + ' 的 SKILL.md 原文')
        } catch (e) {
          setCopyState('复制失败')
          if (props.say) props.say('复制失败：' + (e && e.message ? e.message : e), 'error')
        }
        setTimeout(() => setCopyState(''), 2200)
      }
      const doUpdate = async () => {
        if (updating) return
        setUpdating(true)
        try { await props.onUpdateSkill(s.name) } finally { setUpdating(false) }
      }
      const askDelete = async () => {
        if (!confirmDelete) { setConfirmDelete(true); return }
        setDeleting(true)
        try { await props.onDeleteSkill(s) } finally { setDeleting(false) }
      }
      const cats = props.categories
      const sg = s.sourceGroup || {}
      const functionCat = cats.find((c) => c.id === s.categoryId)
      return h('div', { className: 'smc-drawer-backdrop', onClick: props.onClose },
        h('aside', {
          className: 'smc-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': '技能详情：' + s.name,
          onClick: (e) => e.stopPropagation(),
        },
          h('div', { className: 'smc-drawer-head' },
            h('h2', { className: 'smc-drawer-title' }, s.name),
            h('button', { ref: closeRef, type: 'button', className: 'smc-btn smc-btn--ghost', onClick: props.onClose, 'aria-label': '关闭详情' }, '关闭')
          ),
          h('div', { className: 'smc-drawer-body', ref: bodyRef, tabIndex: 0, role: 'region', 'aria-label': '技能详情', onWheel: wheel },
            h('div', { className: 'smc-quick-read' },
              h('div', { className: 'smc-quick-head' },
                h('span', { className: 'smc-invocation-title' }, '功能速览'),
                sg.level1Name ? h(Badge, { title: '来源层级索引' }, sg.level1Name + ' › ' + sg.level2Name) : null,
                functionCat ? h(Badge, { tone: 'model-only', title: functionCat.hint || '功能场景索引' }, functionCat.name) : null
              ),
              h('div', { className: 'smc-quick-usecase' },
                h('span', { className: 'smc-quick-usecase-label' }, '适用功能'),
                h('div', { className: 'smc-quick-usecase-body' },
                  h('strong', { className: 'smc-quick-usecase-name' }, functionCat ? functionCat.name : '未分类'),
                  functionCat && functionCat.hint ? h('span', { className: 'smc-quick-usecase-hint' }, functionCat.hint) : null
                )
              ),
              h('span', { className: 'smc-quick-label' }, '它做什么'),
              h('p', { className: 'smc-quick-desc' }, s.description || '（无简介）'),
              s.whenToUse ? h('p', { className: 'smc-quick-when' }, '适用场景：' + s.whenToUse) : null
            ),
            h(SkillDiagram, { skill: s }),
            h('div', { className: 'smc-invocation-panel smc-invocation-panel--' + mode.key },
              h('div', { className: 'smc-invocation-head' },
                h('span', { className: 'smc-invocation-title' }, '调用方式'),
                h(Badge, { tone: mode.key }, mode.label)
              ),
              h('p', { className: 'smc-invocation-desc' }, mode.detail)
            ),
            h('div', { className: 'smc-update-panel' },
              h('div', { className: 'smc-update-head' },
                h('span', { className: 'smc-invocation-title' }, '更新来源'),
                update.label ? h(Badge, null, update.label) : null
              ),
              h('p', { className: 'smc-update-label' }, update.updateLabel || '来源未登记'),
              h('p', { className: 'smc-invocation-note' }, update.updateNote || '用户安装的本地技能，尚未登记更新源。')
            ),
            h('div', { className: 'smc-detail-controls' },
              canSwitch ? null : h('p', { className: 'smc-muted' }, '该技能由宿主或所属插件提供，调用档位只读，显示的是真实生效状态。'),
              ...(s.tier !== null && s.tier !== undefined
                ? [h('label', { className: 'smc-control-line' }, '调用档位',
                    h(TierSelect, { value: s.tier, disabled: busy !== '', label: s.name, onChange: (tier) => props.onSetTier(s, tier) }))]
                : [h('label', { className: 'smc-control-line' }, '调用档位',
                    h(TierReadonly, { skill: s }))]),
              h('label', { className: 'smc-control-line' }, '分类 ',
                h('span', { className: 'smc-muted', 'aria-label': '技能功能分类', title: '功能场景由插件按名称与简介自动判定，不能手动指定' },
                  (functionCat ? functionCat.name : (s.categoryName || '其他')) + '（自动）')),
            ),
            h('details', { className: 'smc-detail-more' },
              h('summary', null, '技术属性、路径与索引详情'),
              h('div', { className: 'smc-detail-attrs' },
                sg.level1Name ? h('div', null, '来源层级：' + sg.level1Name + ' › ' + sg.level2Name + (sg.level2Hint ? '（' + sg.level2Hint + '）' : '')) : null,
                functionCat ? h('div', null, '功能场景：' + functionCat.name + (functionCat.hint ? ' — ' + functionCat.hint : '')) : null,
                h('div', null, '来源：' + (s.sourceLabel || s.source) + ' （' + s.source + '）'),
                h('div', null, '提供方：' + (s.provider || '—')),
                h('div', null, '路径：' + (s.path || '—')),
                h('div', null, '上下文：目录 ≈' + fmtTokens(s.advertiseTokens) + ' token'
                  + (s.tier === 'name-only' ? '（已按只露名字计）' : '')
                  + ' · 加载正文 ≈' + fmtTokens(s.tokenEstimate) + ' token'),
                h('div', null, '调用记录：' + (fmtUsage(s.usage) || '还没有统计到（会话日志里没有它的调用，或尚未扫描）')),
                h('div', null, '属性：' + (s.writable ? '可写' : '只读') + ' · 简介 ' + s.charCount + ' 字' + (typeof s.byteCount === 'number' ? ' · 全文 ' + fmtBytes(s.byteCount) + ' · ≈' + s.tokenEstimate + ' token' : ' · 无本地正文')),
                h('div', null, '调用方式：' + mode.label + '（模型 ' + (s.modelInvocable ? '开' : '关') + ' / 用户 ' + (s.userInvocable ? '开' : '关') + '）')
              )
            ),
            h('div', { className: 'smc-section-head' },
              h('div', null,
                h('h3', { className: 'smc-section-title' }, 'SKILL.md 原文'),
                h('span', { className: 'smc-muted' }, detail && detail.raw ? '完整文件（含 frontmatter）' : '正文')
              ),
              h('button', { type: 'button', className: 'smc-btn', disabled: !detail, onClick: copyRaw }, copyState || '复制原文')
            ),
            h('details', { className: 'smc-raw-details' },
              h('summary', null, detail && detail.raw ? '展开完整原文（含 frontmatter）' : '展开原文'),
              detailError ? h('p', { className: 'smc-error' }, detailError) : null,
              detail ? h('pre', { className: 'smc-pre' }, detail.raw || detail.content || '（正文为空）') : h('p', { className: 'smc-muted' }, '读取中…')
            ),
            s.install
              ? h('div', { className: 'smc-drawer-origin' },
                h('div', { className: 'smc-danger-copy' },
                  h('span', { className: 'smc-danger-title' }, '安装来源'),
                  h('span', { className: 'smc-muted' },
                    installLabel(s.install)
                    + (s.install.kind !== 'market' && s.install.source ? ' · ' + s.install.source : '')
                    + (s.install.installedAt ? ' · ' + fmtDate(s.install.installedAt) + ' 安装' : '')
                    + (s.install.updatedAt ? ' · ' + fmtDate(s.install.updatedAt) + ' 更新过' : ''))
                ),
                installUpdatable(s.install)
                  ? h('button', {
                    type: 'button', className: 'smc-btn', disabled: updating,
                    title: '按记录的来源重新拉取并替换内容；你在简介与调用开关上的改动会保留',
                    onClick: () => doUpdate(),
                  }, updating ? '更新中…' : '从来源更新')
                  : h('span', { className: 'smc-muted' }, s.install.kind === 'local' ? '本地新建，没有上游' : '随插件版本更新')
              )
              : null,
            h('div', { className: 'smc-drawer-danger' },
              h('div', { className: 'smc-danger-copy' },
                h('span', { className: 'smc-danger-title' }, s.writable ? '删除技能' : '只读技能不可在此删除'),
                h('span', { className: 'smc-muted' }, s.writable ? '将整个技能目录移入技能中心回收站，可在面板里恢复。' : '只读技能不能删除。')
              ),
              h('button', {
                type: 'button', className: 'smc-btn smc-btn--danger',
                disabled: !canDelete || deleting, onClick: askDelete,
                title: s.writable ? '移入技能中心回收站' : '只读技能不能删除',
              }, deleting ? '删除中…' : confirmDelete ? '确认移入回收站' : '删除技能')
            )
          )
        )
      )
    }

    function PackInfoPanel(props) {
      const p = (props.packs || [])[0]
      if (!p) return null
      const u = p.lastUpdate || {}
      const installed = p.bundledVersion || p.installedVersion || '未知'
      const managed = p.managedCount || 0
      return h('section', { className: 'smc-pack-info', 'aria-label': '内置 open-pstack 技能包' },
        h('div', { className: 'smc-pack-info-head' },
          h('span', { className: 'smc-pack-info-title' }, '内置 open-pstack 技能包'),
          h('span', { className: 'smc-pack-info-ver' }, 'v' + installed),
          p.bundledReleasedAt ? h('span', { className: 'smc-pack-info-date' }, '发布于 ' + fmtDate(p.bundledReleasedAt)) : null,
          h('span', { className: 'smc-pack-tag' }, '随插件版本更新')
        ),
        h('p', { className: 'smc-pack-info-text' },
          '技能包跟着插件版本一起走：每次插件更新会把上游最新技能包打进插件并同步到本机，这里不再提供单独检查或更新。'
        ),
        h('div', { className: 'smc-pack-info-meta' },
          h('span', null, '受管 ' + managed + ' 个技能')
        )
      )
    }

    // A one-line reminder that expands: the panel is the only place these rules
    // are visible, so they belong next to the numbers they explain.
    /**
     * 使用说明：按「一组一问」组织，每条只说一件事，一句话能读完。
     * 长段落没人读，结构比措辞重要。
     */
    const USAGE_SECTIONS = [
      ['调用与成本', [
        '四档：开启 / 只露名字 / 只给用户 / 关闭。改的是插件自己的状态，不动 SKILL.md，只读来源也能切。',
        '「目录占用」＝模型每轮都要付的名称＋简介；改成「只露名字」只剩名称，差额就是可省的部分。',
        '加载正文的开销只在真被调用时才产生，卡片上另有一项。',
      ]],
      ['可见范围怎么生效', [
        '按路径前缀生效：给一个目录设范围，它下面所有子目录自动跟随。',
        '「仅这些」只在这些项目可见；「除此以外」在这些项目隐藏、其它照旧。不复制文件、不做软链。',
        '做法是「列出但关掉调用开关」：宿主的技能注册表按层合并，光是「不列出」遮不住另一层的同名技能，只有占住同名位置再把开关关掉才真看不见。',
      ]],
      ['配置隔离', [
        '一张「项目 × 分类」表：勾上＝这个项目要这一类，技能跟着自己所属的分类走，改一格影响一批。',
        '共 9 类；原则三列固定全局、不进矩阵，要关某个技能请用调用档位。',
        '勾选只算不写：点「确定应用」才写盘，写前自动存快照，可撤销。',
        '一行里一个格子都不勾＝这一类对所有项目隐藏，不是放开。',
      ]],
      ['预填从哪来', [
        '依据是本项目会话任务文本里的关键词覆盖率，越高越说明它主要在做这一类。',
        '语料不足 8000 字的项目标「薄」，判断只作参考。',
        '词面匹配分不清「项目需要」与「笔记里提到」，所以预填是建议，留哪些格子由你定。',
      ]],
      ['谁说了算', [
        '只有本插件自己提供的技能（内置包与插件数据目录）才能隔离：它们只存在于本插件能控制的目录里。',
        '宿主内置、第三方插件、以及仍放在 ~/.agents/skills 或宿主技能目录里的技能，由各自的 provider 供给，且宿主预设层优先，隔离管不到，始终可见。',
        '项目清单是分组的正本（路径前缀），不依赖 .git；首次按 .git 给出初稿，之后以清单为准。',
        '只有跑过至少一轮对话的会话才算数：打开即关的空会话不会让目录变成项目。',
      ]],
    ]

    function UsageNotes() {
      return h('details', { className: 'smc-notes' },
        h('summary', { className: 'smc-notes-summary' },
          h('span', { className: 'smc-sum-label' }, '使用说明'),
          h('span', { className: 'smc-sum-hint' }, '调用档位 · 可见范围 · 配置隔离 · 预填依据')),
        h('div', { className: 'smc-notes-body' },
          ...USAGE_SECTIONS.map(([title, items]) => h('section', { key: title, className: 'smc-notes-sec' },
            h('h4', { className: 'smc-notes-h' }, title),
            h('ul', { className: 'smc-notes-list' }, ...items.map((t) => h('li', { key: t }, t))))))
      )
    }

    /** 竖栏里的一行可点筛选：名字左对齐、条数右对齐，选中态整行高亮。 */
    function railRow({ active, name, count, title, onClick }) {
      return h('button', {
        type: 'button',
        className: 'smc-rail-row' + (active ? ' smc-rail-row--active' : ''),
        'aria-pressed': active ? 'true' : 'false',
        title: title || name,
        onClick,
      },
        h('span', { className: 'smc-rail-row-name' }, name),
        h('span', { className: 'smc-rail-row-count' }, String(count))
      )
    }

    function OverviewTab(props) {
      const d = props.data
      const [scanBusy, setScanBusy] = useState(false)
      const [panel, setPanel] = useState(null)
      const [query, setQuery] = useState('')
      const [categoryFilter, setCategoryFilter] = useState('all')
      const [ownerFilter, setOwnerFilter] = useState('all')
      const [scopeFilter, setScopeFilter] = useState('all')
      const [tierFilter, setTierFilter] = useState('all')

      const [usageBusy, setUsageBusy] = useState(false)
      const [usageProgress, setUsageProgress] = useState('')

      const onScan = async () => {
        if (scanBusy) return
        setScanBusy(true)
        try {
          const r = await api.rescan()
          props.say?.(r?.ok === false ? (r.error || '扫描失败') : '扫描完成：共 ' + r.total + ' 个技能，新发现 ' + (r.newCount || 0) + ' 个', r?.ok === false ? 'error' : 'ok')
          props.onReload?.()
        } catch (e) { props.say?.(e.message || String(e), 'error') } finally { setScanBusy(false) }
      }

      /**
       * Invocation counts come from the host's session logs, and a full pass
       * reads a lot of them. The server hands back one bounded slice per call,
       * so this loops until it says nothing is left — the panel stays usable
       * and the user sees how far it got.
       */
      const runUsageScan = async () => {
        if (usageBusy) return
        setUsageBusy(true)
        setUsageProgress('准备中…')
        try {
          for (let round = 0; round < 400; round += 1) {
            const r = await api.usageScan()
            if (!r || r.ok === false) {
              props.say?.((r && r.error) || '调用统计失败', 'error')
              setUsageProgress('')
              return
            }
            const total = Number(r.total) || 0
            const left = Number(r.remaining) || 0
            setUsageProgress('已读 ' + (total - left) + ' / ' + total)
            if (left === 0) {
              setUsageProgress('')
              const names = Object.keys(r.usage || {}).length
              props.say?.('调用统计完成：' + total + ' 个会话日志，' + names + ' 个技能有调用记录')
              await props.onReload?.(true)
              return
            }
          }
          props.say?.('统计未完成：分批次数已到上限，再点一次继续', 'error')
          setUsageProgress('')
        } catch (e) {
          props.say?.(e.message || String(e), 'error')
          setUsageProgress('')
        } finally { setUsageBusy(false) }
      }

      const cards = d.skills || []
      // 当前范围的项目名：非空表示整页已限定到该项目（口径与「/」一致）。
      const scopeName = useMemo(() => {
        const hit = (props.targets || []).find((t) => t.root === props.scopeCwd)
        return hit ? hit.name : ''
      }, [props.targets, props.scopeCwd])
      const userCount = cards.filter((s) => s.userInvocable).length
      const onCount = cards.filter((s) => s.modelInvocable).length
      const offCount = d.total - onCount
      const limitedCount = cards.filter((s) => s.scope && s.scope.mode !== 'global').length
      const usageMeta = d.usageMeta || { scannedAt: 0, files: 0 }
      const usageTotal = cards.reduce((n, s) => n + ((s.usage && s.usage.count) || 0), 0)

      // 当前四个筛选维度收成一个普通对象，判定交给模块级的 matchesFilters。
      const filterState = { query, category: categoryFilter, owner: ownerFilter, scope: scopeFilter, tier: tierFilter }

      const filtered = useMemo(
        () => cards.filter((s) => matchesFilters(s, filterState)),
        [cards, query, categoryFilter, ownerFilter, scopeFilter, tierFilter]
      )

      // 竖栏每一维的计数：除自身那一维外，其余条件都算上——否则搜了关键词还显示
      // 全量数字，点进去就对不上。
      const withFiltersExcept = (skip) => cards.filter(
        (s) => matchesFilters(s, { ...filterState, [skip]: 'all' })
      )

      // 四个维度共用一个形状：值、文案、计数。行上不再挂「全部 xx」——不选任何一项
      // 就是全部，再列一行 78 只是把同一个数字说四遍。点已选中的行＝取消。
      // 四段按「这个维度真能把当前技能分得开吗」重排：调用档位取代原来的状态，
      // 归属取代原来的来源。
      // 顺序不是随手排的：按「区分为 → 可动性 → 诊断」排，行数也顺着 10 → 4 → 2 → 2 收敛。
      // 实测当前 78 个技能，最大一档占比：分类 17%、可见范围 62%、归属 92%、档位 100%，
      // 所以分类必须最靠前；归属与档位都近乎一边倒，一个垫底当诊断、一个紧随其后当动作。
      const FACETS = [
        {
          dim: 'category', label: '分类', value: categoryFilter, onPick: setCategoryFilter,
          // 分类清单是固定的一套，空的那一类仍要占一行（计数写 0），不能因为 0 个就消失。
          options: (d.categories || []).map((c) => ({
            id: c.id, name: c.name, hint: c.hint || '', test: (s) => (s.categoryId || 'other') === c.id,
          })),
        },
        {
          // 调用档位是管理动作本身（卡右上角那个下拉），状态只是它的投影。原来的
          // 「模型可调用 / 不可调用」分法把「只给用户」也算进「可调用」，和隔离页
          // 的说法对不上；按档位看才与你要做的操作一致。
          dim: 'tier', label: '调用档位', value: tierFilter, onPick: setTierFilter,
          options: [
            { id: 'on', name: '开启', test: (s) => !s.tier || s.tier === 'on' },
            { id: 'name-only', name: '只露名字', test: (s) => s.tier === 'name-only' },
            { id: 'user-only', name: '只给用户', test: (s) => s.tier === 'user-only' },
            { id: 'off', name: '关闭', test: (s) => s.tier === 'off' },
          ],
        },
        {
          dim: 'scope', label: '可见范围', value: scopeFilter, onPick: setScopeFilter,
          options: [
            { id: 'global', name: '全局', hint: '所有项目都能看到', test: (s) => !s.scope || s.scope.mode === 'global' },
            { id: 'scoped', name: '有限制', hint: '只在勾选的项目里出现', test: (s) => !!(s.scope && s.scope.mode !== 'global') },
          ],
        },
        {
          // 来源有三个取值，其中「内置 5 / 运行时 1」只回答「是谁提供的」，不是管理
          // 关心的「我能不能改」——内置与运行时都不能改，自定义都能改，两种分法在
          // 当前数据上划出同一条线。所以按归属分两档，来源信息保留在每张卡片上。
          dim: 'owner', label: '归属', value: ownerFilter, onPick: setOwnerFilter,
          options: [
            { id: 'own', name: '可写', hint: '插件自有根里的技能', test: (s) => !!s.writable },
            { id: 'readonly', name: '只读', hint: '宿主或别的插件提供，只能改调用档位', test: (s) => !s.writable },
          ],
        },
      ]
      const facetPools = {}
      for (const f of FACETS) facetPools[f.dim] = withFiltersExcept(f.dim)

      // One list: grouped by category for orientation, never a second navigation.
      const groups = useMemo(() => {
        const byCat = new Map()
        for (const s of filtered) {
          const id = s.categoryId || 'other'
          if (!byCat.has(id)) byCat.set(id, [])
          byCat.get(id).push(s)
        }
        const order = (d.categories || []).map((c) => c.id)
        return [...byCat.entries()].map(([id, list]) => {
          const cat = (d.categories || []).find((c) => c.id === id)
          // 一组里如果整批技能出自同一处，那句话是分组的事实，不是每张卡的。
          const labels = new Set(list.map((s) => (s.updateSource && s.updateSource.updateLabel) || ''))
          const sharedUpdate = list.length >= 3 && labels.size === 1 ? [...labels][0] : ''
          return { id, name: cat ? cat.name : '其他', hint: cat ? cat.hint : '', cards: list, sharedUpdate }
        }).sort((a, b) => {
          const ia = order.indexOf(a.id)
          const ib = order.indexOf(b.id)
          return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib)
        })
      }, [filtered, d.categories])

      const anyFilter = !!(query || categoryFilter !== 'all' || ownerFilter !== 'all' || scopeFilter !== 'all' || tierFilter !== 'all')
      // 已在这一项上就退回全部，否则先清空再落到这一项：点数字看到的条数就是筛出来的条数。
      const onlyStat = (already, apply) => { resetFilters(); if (!already) apply() }
      const resetFilters = () => {
        setQuery(''); setCategoryFilter('all'); setOwnerFilter('all'); setScopeFilter('all'); setTierFilter('all')
      }

      return h('div', { className: 'smc-overview' },
        d.complete === false ? h('div', { className: 'smc-banner smc-banner--warn' }, '技能目录尚未完整，显示的可能是部分结果，稍后会自动重试。') : null,
        d.newCount > 0 ? h('div', { className: 'smc-banner smc-banner--new' },
          '新发现 ' + d.newCount + ' 个技能：' + cards.filter((s) => s.isNew).map((s) => s.name).join('、')) : null,
        h('div', { className: 'smc-topline' },
          h('div', { className: 'smc-kpis' },
            // 范围是指标带的**口径**，不是又一个筛选，所以占指标带的第一格：同样的分隔线、
            // 同样的高度与内边距，读起来是「这一带数字都属于哪个范围」。
            h('label', { className: 'smc-kpi smc-kpi--scope' },
              h('span', { className: 'smc-kpi-label' }, '范围'),
              h('select', {
                className: 'smc-select smc-scope-select',
                value: props.scopeCwd || '',
                onChange: (e) => props.onScope(e.target.value),
                'aria-label': '限定到某个工作区',
                title: '选一个项目就只统计它可见的技能，与「/」菜单同一口径；选「全部」看全库',
              },
                h('option', { value: '' }, '全部（全库）'),
                (props.targets || []).map((t) => h('option', { key: t.root, value: t.root }, t.name))
              )
            ),
            // 「/」菜单只列用户可调用的技能，与「模型可调用」不是同一个数（该项目 43 vs 45）。
            // 紧跟范围格，因为「/ 里有哪些」正是由这个口径决定的。
            h('div', { className: 'smc-kpi smc-kpi--slash', title: '「/」菜单只列用户可调用的技能；口径与左侧范围一致' },
              h('span', { className: 'smc-kpi-value' }, String(userCount)),
              h('span', { className: 'smc-kpi-label' }, '「/」可调用')
            ),
            // 指标即筛选：点一下只留这一类，再点一次退回全部。数字与列表始终对得上，
            // 因为点之前会先把别的筛选清掉；「技能总数」就是那个「退回全部」。
            h(Kpi, {
              value: d.total,
              label: '技能总数',
              active: !anyFilter,
              title: (scopeName ? '当前范围：' + scopeName + '，只有该项目可见的 ' + d.total + ' 个；选「全部」看全库' : '')
                || (anyFilter ? '点一下清空筛选，看全部 ' + d.total + ' 个' : '当前就是全部'),
              onClick: anyFilter ? resetFilters : null,
            }),
            h(Kpi, {
              value: onCount,
              label: '模型可调用',
              active: tierFilter === 'on',
              title: onCount > 0 ? '点一下只看这 ' + onCount + ' 个档位为「开启」的技能' : '没有可调用的技能',
              onClick: onCount > 0 ? () => onlyStat(tierFilter === 'on', () => setTierFilter('on')) : null,
            }),
            h(Kpi, {
              value: offCount,
              label: '模型不可调用',
              // 不可调用不是一种档位：「只露名字 / 只给用户 / 关闭」以及宿主只读的都可能落进来，
              // 一个指标格表达不了那个集合。所以这一格不做筛选入口，只报数，具体哪一档看左侧。
              active: false,
              title: offCount > 0
                ? '这 ' + offCount + ' 个技能的档位不是「开启」；它们分散在几个档位里，按左侧「调用档位」逐档看'
                : '所有技能的档位都是「开启」',
              onClick: null,
            }),
            h(Kpi, {
              value: limitedCount,
              label: '范围有限制',
              active: scopeFilter === 'scoped',
              title: limitedCount > 0 ? '点一下只看这 ' + limitedCount + ' 个受限的技能' : '没有受限的技能',
              onClick: limitedCount > 0 ? () => onlyStat(scopeFilter === 'scoped', () => setScopeFilter('scoped')) : null,
            }),
            h(Kpi, {
              value: fmtTokens(d.contextTokens),
              unit: 'token',
              label: '目录占用',
              // The saving is reachable by switching tiers, so name it here
              // instead of making the user add the numbers up themselves.
              title: '模型可调用的技能都挂在一份目录里，名称加简介合计约占 ' + fmtTokens(d.contextTokens)
                + ' token。全部改成「只露名字」可降到约 ' + fmtTokens(d.contextTokensBare) + ' token。',
            })
          )
        ),
        // 动作不是筛选也不是统计：单独一行，和上下的指标带、筛选栏都分开。
        h('div', { className: 'smc-actions', role: 'group', 'aria-label': '技能操作' },
          h(KpiAction, {
            glyph: '↻',
            label: scanBusy ? '扫描中…' : '重新扫描',
            hint: '点一下扫描技能目录并刷新数据，看有没有新装的技能',
            corner: d.newCount > 0 ? '+' + d.newCount + ' 新增' : null,
            onClick: onScan,
            disabled: scanBusy,
          }),
          h(KpiAction, {
            glyph: '＋', label: '新建技能',
            hint: '填名称、简介、正文，直接写进用户技能目录',
            onClick: () => setPanel('create'),
          }),
          h(KpiAction, {
            glyph: '↓', label: '从链接安装',
            hint: '填 https 仓库地址，把仓库里的技能装进来',
            onClick: () => setPanel('install'),
          }),
          h(KpiAction, {
            glyph: '∑',
            label: usageBusy ? (usageProgress || '统计中…') : '统计调用',
            hint: usageMeta.scannedAt
              ? '扫描宿主会话日志，统计每个技能被调用过多少次。上次扫描 ' + fmtDate(new Date(usageMeta.scannedAt).toISOString())
              : '扫描宿主会话日志，统计每个技能被调用过多少次；首次要读较多文件，会分批进行',
            corner: usageTotal > 0 ? usageTotal + ' 次' : null,
            onClick: runUsageScan,
            disabled: usageBusy,
          })
        ),
        panel === 'create'
          ? h(CreateSkillModal, {
            onClose: () => setPanel(null),
            say: props.say,
            onDone: () => { setPanel(null); props.onReload?.(true) },
          })
          : null,
        panel === 'install'
          ? h(InstallSkillModal, {
            onClose: () => setPanel(null),
            say: props.say,
            onDone: () => props.onReload?.(true),
          })
          : null,
        // 使用说明留在竖栏上方：它是整页的说明，不参与筛选，也不该被挤进窄栏。
        h(UsageNotes, null),
        h('div', { className: 'smc-body' },
          // 筛选回到左侧竖栏：搜索 / 状态是下拉，分类与来源直接列成可点的行。
          // 分类与来源本来就是「一次选一个」，列出来比下拉少一次点击，还能带上条数。
          h('aside', { className: 'smc-rail', role: 'group', 'aria-label': '技能筛选' },
            h('div', { className: 'smc-rail-title' }, '筛选'),
            h('label', { className: 'smc-field-label' }, '搜索'),
            h('input', {
              className: 'smc-input', type: 'search',
              placeholder: '名称 / 简介 / 适用场景', value: query,
              onChange: (e) => setQuery(e.target.value), 'aria-label': '搜索技能',
            }),
            // 四个维度同构：标题行带总数，选项逐行列出并带计数。点已选中的项＝取消。
            FACETS.map((f) => {
              const pool = facetPools[f.dim]
              return h('div', { key: f.dim, className: 'smc-rail-group', role: 'group', 'aria-label': '按' + f.label + '筛选' },
                h('div', { className: 'smc-rail-group-title' },
                  h('span', null, f.label),
                  h('span', { className: 'smc-rail-group-count', title: '这一维不筛选时的总数' }, String(pool.length))
                ),
                f.options.map((opt) => {
                  const active = f.value === opt.id
                  const count = pool.filter(opt.test).length
                  return railRow({
                    key: f.dim + '-' + opt.id, active, name: opt.name, count,
                    title: (opt.hint || opt.name) + ' · ' + count + ' 个技能' + (active ? '（再点一次取消）' : ''),
                    onClick: () => f.onPick(active ? 'all' : opt.id),
                  })
                })
              )
            }),
            h('div', { className: 'smc-rail-stats' }, anyFilter ? '共 ' + filtered.length + ' / ' + d.total + ' 个' : '共 ' + d.total + ' 个 · 未筛选'),
            anyFilter ? h('button', { type: 'button', className: 'smc-btn smc-btn--ghost', onClick: resetFilters }, '清空筛选') : null
          ),
        h('main', { className: 'smc-content smc-content--single', id: 'smc-cat-all' },
          filtered.length === 0 ? h('div', { className: 'smc-empty' }, '没有匹配的技能。换个关键词，或点「清空」把筛选退回去。') : null,
          groups.map((g) => h('section', { key: g.id, className: 'smc-group', id: 'smc-cat-' + g.id },
            h('div', { className: 'smc-group-head' },
              h('h2', { className: 'smc-group-name', title: g.hint || '' }, g.name),
              h('span', { className: 'smc-count' }, g.cards.length + ' 个'),
              g.sharedUpdate
                ? h('span', { className: 'smc-group-update', title: '这一组技能都来自同一处' }, '更新 ' + g.sharedUpdate)
                : null,
              // 示意图按分类走，同一分组里每张卡本来是同一块内容，画一次就够。
              g.cards.length > 0 ? h('span', { className: 'smc-group-visual', title: '该分类的通用流程' },
                h(MotifGlyph, { id: pickVisual(g.cards[0]).glyph }),
                h('span', { className: 'smc-group-steps' }, pickVisual(g.cards[0]).steps.join(' → '))
              ) : null
            ),
            h(SkillGrid, {
              id: 'smc-grid-' + g.id, cards: g.cards,
              renderCard: (s) => h(SkillCard, {
                key: s.name, skill: s, busy: props.busyName,
                sharedUpdate: g.sharedUpdate,
                onOpen: props.onOpen, onSetTier: props.onSetTier, onAdopt: props.onAdopt,
              }),
            })
          ))
        )
        )
      )
    }

    const MARKET_DISCLAIMER = '第三方仓库由各自作者维护。本插件只做克隆缓存与文件复制，不审核技能内容、不执行其中的脚本，也不对其质量、许可与安全性负责；安装前请自行确认来源与许可。'

    // The market index has no version field, so the comparison is by content.
    // Saying "different" instead of "newer" keeps the claim true after a local
    // edit, which would otherwise read as "update available" forever.
    const AUDIT_STATUS = {
      'up-to-date': '与市场缓存一致',
      'update-available': '市场缓存里的内容与本地不同（市场已更新，或者你改过它）',
      unpublished: '这个来源已不再收录它，缓存里找不到',
      'local-missing': '本机已经找不到这个技能',
      'no-index': '这个来源还没同步，无法比对',
    }

    function Modal(props) {
      return h('div', { className: 'smc-modal-backdrop', onClick: props.onClose },
        h('div', {
          className: 'smc-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': props.title,
          onClick: (e) => e.stopPropagation(),
        },
          h('div', { className: 'smc-modal-head' },
            h('h2', { className: 'smc-modal-title' }, props.title),
            h('button', { type: 'button', className: 'smc-btn smc-btn--ghost', onClick: props.onClose, 'aria-label': '关闭' }, '关闭')
          ),
          h('div', { className: 'smc-modal-body' }, props.children),
          props.footer ? h('div', { className: 'smc-modal-foot' }, props.footer) : null
        )
      )
    }

    /**
     * 配置隔离页。
     *
     * 一张表管批量（项目 × 分类），一行一个技能管例外（跟随分类 / 全局 / 自定义）。
     * 勾选只是意图，落在草稿里；点「确定应用」才写盘，写盘前自动存快照。
     * 页面自己不算归属——每次勾选都让服务端用与写盘同一套规则算一遍改动数，
     * 免得预览和最终结果分家。
     */
    /**
     * 列头用的短名。表宽有限，只能放五个字左右，但「原则」下面有三类，
     * 砍掉后缀会造成三列同名——所以重名时改用「前段·次段」来区分。
     */
    function columnLabels(categories) {
      const parts = (name) => String(name || '')
        .split(/[·、/（(]/).map((t) => t.trim()).filter(Boolean)
        // 截断后尾巴上留下「与/和/的」会读成残句，去掉。
        .map((t) => t.replace(/[与和的及]+$/, ''))
      const base = categories.map((c) => {
        const head = parts(c.name)[0] || String(c.name || '')
        return head.length > 5 ? head.slice(0, 5) : head
      })
      const seen = new Map()
      for (const label of base) seen.set(label, (seen.get(label) || 0) + 1)
      return categories.map((c, i) => {
        if ((seen.get(base[i]) || 0) === 1) return base[i]
        const seg = parts(c.name).slice(0, 2).map((t) => (t.length > 3 ? t.slice(0, 3) : t).replace(/[与和的及]+$/, ''))
        return seg.length > 1 ? seg.join('·') : base[i]
      })
    }

    function IsolationPage(props) {
      const [suggest, setSuggest] = useState(null)
      const [units, setUnits] = useState([])
      const [claims, setClaims] = useState(null)
      const [plan, setPlan] = useState(null)
      const [busy, setBusy] = useState('')
      const [error, setError] = useState('')
      const [renaming, setRenaming] = useState('')
      const [renameText, setRenameText] = useState('')
      const [splitting, setSplitting] = useState('')
      const [touchedRows, setTouchedRows] = useState(() => new Set())
      const [draftAt, setDraftAt] = useState(0)
      // 执行「全部恢复全局」后为 true：矩阵暂停参与，否则下次刷新会把隔离写回去
      const [released, setReleased] = useState(false)
      // 二次确认：宿主 webview 里 window.confirm 可能不弹，改用插件自己的弹窗
      const [ask, setAsk] = useState(null)
      const [nonce, setNonce] = useState(0)
      const [planNonce, setPlanNonce] = useState(0)

      useEffect(() => {
        let alive = true
        Promise.all([api.scopeSuggest(), api.isolation()])
          .then(([sug, iso]) => {
            if (!alive) return
            setSuggest(sug)
            setUnits((Array.isArray(iso && iso.targets) ? iso.targets : [])
              .filter((u) => u && typeof u.root === 'string' && u.root))
            const draft = sug && sug.draft
            const table = {}
            if (draft && draft.claims && Object.keys(draft.claims).length) {
              for (const [root, list] of Object.entries(draft.claims)) table[root] = new Set(list)
              setTouchedRows(new Set(Array.isArray(draft.touched) ? draft.touched : []))
              setDraftAt(draft.at || 0)
            } else {
              for (const p of (sug && sug.profiles) || []) {
                table[p.root] = new Set(((p.claims || []).map((c) => c.categoryId)).filter(Boolean))
              }
            }
            setClaims(table)
          })
          .catch((e) => { if (alive) setError(e.message || String(e)) })
        return () => { alive = false }
      }, [nonce])

      // 勾选变了就让服务端算一遍「要写几条」。节流 180ms，拖一串格子只发一次。
      useEffect(() => {
        if (!claims || released) return
        let alive = true
        const timer = setTimeout(() => {
          const table = {}
          for (const [root, set] of Object.entries(claims)) table[root] = [...set]
          api.scopePlan(table, {})
            .then((r) => { if (alive && r) { setPlan(r); setError('') } })
            .catch((e) => { if (alive) setError(e.message || String(e)) })
        }, 180)
        return () => { alive = false; clearTimeout(timer) }
      }, [claims, planNonce, released])

      // 勾了但还没确定的，防抖存草稿：只为刷新页面后判断还在，不影响可见性。
      useEffect(() => {
        if (!claims) return
        if (touchedRows.size === 0) return
        let alive = true
        const timer = setTimeout(() => {
          const table = {}
          for (const [root, set] of Object.entries(claims)) table[root] = [...set]
          api.draftSave(table, {}, [...touchedRows])
            .then((r) => { if (alive && r && r.ok) setDraftAt(r.savedAt) })
            .catch(() => {})
        }, 600)
        return () => { alive = false; clearTimeout(timer) }
      }, [claims, touchedRows])

      const markTouched = (root) => setTouchedRows((prev) => {
        if (prev.has(root)) return prev
        const next = new Set(prev)
        next.add(root)
        return next
      })
      const flipClaim = (root, categoryId) => {
        markTouched(root)
        setClaims((prev) => {
          const next = { ...prev }
          const set = new Set(next[root] || [])
          if (set.has(categoryId)) set.delete(categoryId)
          else set.add(categoryId)
          next[root] = set
          return next
        })
      }
      const flipColumn = (categoryId, on) => {
        for (const unit of units) markTouched(unit.root)
        setClaims((prev) => {
          const next = { ...prev }
          for (const unit of units) {
            const set = new Set(next[unit.root] || [])
            if (on) set.add(categoryId)
            else set.delete(categoryId)
            next[unit.root] = set
          }
          return next
        })
      }
      const refreshAdvice = async () => {
        if (busy) return
        setReleased(false)
        setBusy('refresh'); setError('')
        try {
          const fresh = await api.scopeSuggest()
          setSuggest(fresh)
          const next = { ...claims }
          for (const p of (fresh && fresh.profiles) || []) {
            if (touchedRows.has(p.root)) continue
            next[p.root] = new Set(((p.claims || []).map((c) => c.categoryId)).filter(Boolean))
          }
          for (const unit of units) if (!next[unit.root]) next[unit.root] = new Set()
          setClaims(next)
          setPlanNonce((n) => n + 1)
          props.say?.('已按最新会话重算建议，你勾过的行保留原样', 'ok')
        } catch (e) { setError(e.message || String(e)) } finally { setBusy('') }
      }

      const editProject = async (action, root, name, skipAsk) => {
        if (busy) return
        // 清空清单会丢掉所有改名与拆分，属于不可逆的界面改动，先问一句。
        if (action === 'reset' && !skipAsk) {
          setAsk({
            title: '清空项目清单？',
            body: '你改过的项目名、拆出来的行都会丢失，分组回到按 .git 识别的初稿。可见范围与调用档位不受影响。',
            ok: '清空清单',
            run: () => { setAsk(null); void editProject('reset', '', '', true) },
          })
          return
        }
        setBusy('project'); setError('')
        try {
          const r = await api.projectEdit(action, root, name)
          if (!r || r.ok === false) { setError((r && r.error) || '清单没保存成功'); return }
          const label = action === 'rename' ? '已改名' : action === 'add' ? '已拆出一行' : action === 'remove' ? '已移出清单' : '已回到自动识别'
          props.say?.(label + (action === 'reset' ? '' : '：' + (name || shortRoot(root))), 'ok')
          setRenaming(''); setSplitting('')
          setNonce((n) => n + 1)
        } catch (e) { setError(e.message || String(e)) } finally { setBusy('') }
      }

      const apply = async () => {
        if (busy || !plan) return
        const changed = (plan.decisions || []).filter((d) => d.changed)
        if (changed.length === 0) { setError('没有改动'); return }
        setBusy('apply'); setError('')
        try {
          const r = await api.scopeApply(changed.map((d) => ({ name: d.name, mode: d.mode, roots: d.roots })))
          if (!r || r.ok === false) { setError((r && r.error) || '应用失败'); return }
          props.say?.('已写入 ' + r.applied + ' 条可见范围，可用「撤销上次配置」还原', 'ok')
          try { await api.draftClear() } catch {}
          setDraftAt(0); setTouchedRows(new Set())
          await props.reload?.(true)
          setNonce((n) => n + 1)
        } catch (e) { setError(e.message || String(e)) } finally { setBusy('') }
      }

      /**
       * 把当前所有受限技能恢复成全局：撤销「自动隔离」最直接的一步。
       * 走同一个 scope-apply，所以写盘前照样存快照，点错了能撤回。
       */
      const limitedCount = (plan && plan.decisions ? plan.decisions : []).filter((d) => d.mode !== 'global').length
      const askClearAll = () => {
        if (busy || limitedCount === 0) return
        setAsk({
          title: '全部恢复全局？',
          body: '会把当前受限的 ' + limitedCount + ' 个技能改成所有项目可见。'
            + '写盘前自动存快照，之后可以用「撤销上次配置」撤回。',
          ok: '恢复全局',
          run: () => { setAsk(null); void clearAll() },
        })
      }
      const clearAll = async () => {
        if (busy) return
        const limited = (plan && plan.decisions ? plan.decisions : []).filter((d) => d.mode !== 'global')
        if (limited.length === 0) { setError('当前没有受限的技能'); return }
        setBusy('clear'); setError('')
        try {
          const r = await api.scopeApply(limited.map((d) => ({ name: d.name, mode: 'global', roots: [] })))
          if (!r || r.ok === false) { setError((r && r.error) || '恢复失败'); return }
          props.say?.('已把 ' + r.applied + ' 个技能恢复为全局可见，可用「撤销上次配置」撤回', 'ok')
          setReleased(true); setPlan({ decisions: [], stats: { changed: 0, skills: 0, limited: 0, exempt: 0, manual: 0, unclaimed: 0 } })
          try { await api.draftClear() } catch {}
          setDraftAt(0); setTouchedRows(new Set())
          await props.reload?.(true)
          setNonce((n) => n + 1)
        } catch (e) { setError(e.message || String(e)) } finally { setBusy('') }
      }

      const rollback = async () => {
        if (busy) return
        setBusy('rollback'); setError('')
        try {
          const r = await api.scopeRollback()
          if (!r || r.ok === false) { setError((r && r.error) || '没有可回滚的配置'); return }
          props.say?.('已恢复到上次配置之前：' + r.restored + ' 条', 'ok')
          // 回滚后页面上的勾选是旧判断，草稿也就过期了。
          try { await api.draftClear() } catch {}
          setDraftAt(0); setTouchedRows(new Set())
          await props.reload?.(true)
          setNonce((n) => n + 1)
        } catch (e) { setError(e.message || String(e)) } finally { setBusy('') }
      }

      const categories = (suggest && suggest.categories) || []
      const profiles = (suggest && suggest.profiles) || []
      const decisions = (plan && plan.decisions) || []
      const stats = (plan && plan.stats) || { changed: 0, skills: 0, limited: 0, manual: 0, unclaimed: 0 }
      const coverage = useMemo(() => {
        const map = new Map()
        for (const p of profiles) map.set(p.root, new Map((p.rows || []).map((r) => [r.categoryId, r.coverage])))
        return map
      }, [profiles])
      const thinRoots = useMemo(() => new Set((((suggest || {}).skippedProjects) || []).map((p) => p.root)), [suggest])
      const colLabels = useMemo(() => columnLabels(categories), [categories])
      const colLabelOf = useMemo(() => {
        const map = new Map()
        categories.forEach((c, i) => map.set(c.id, colLabels[i] || c.name))
        return map
      }, [categories, colLabels])
      // 每一列有多少个技能：勾这一列就是一次动这么多条，先让数看着就知道分量。
      // 兜底来的格子：分类没人认领时系统替你挑了一个项目，要标出来
      const fallbackSet = useMemo(() => {
        const set = new Set()
        for (const f of (suggest && suggest.fallback) || []) set.add(f.categoryId + '|' + f.root)
        return set
      }, [suggest])
      const colCounts = useMemo(() => {
        const map = new Map()
        for (const d of decisions) map.set(d.categoryId || '', (map.get(d.categoryId || '') || 0) + 1)
        return map
      }, [decisions])
      // 每个分类里有哪些技能：只读展示，用来核对分类判得准不准
      const byCategory = useMemo(() => {
        const map = new Map()
        for (const d of decisions) {
          const key = d.categoryId || ''
          if (!map.has(key)) map.set(key, [])
          map.get(key).push(d.name)
        }
        for (const list of map.values()) list.sort((a, b) => a.localeCompare(b))
        return map
      }, [decisions])

      const pending = stats.changed
      // 待写入明细：拿「已存的」与「推导出来的」逐条对照，显示 从 → 到
      const pendingRows = useMemo(() => {
        if (!plan) return []
        const stored = (suggest && suggest.stored) || {}
        return decisions.filter((d) => d.changed).map((d) => {
          const before = stored[d.name] || { mode: 'global', roots: [] }
          return {
            name: d.name,
            gloss: shortGloss(d.description, d.categoryName),
            from: scopeWords(before),
            to: scopeWords(d),
            toGlobal: d.mode === 'global',
          }
        }).sort((a, b) => a.name.localeCompare(b.name))
      }, [plan, decisions, suggest])
      const pendingToGlobal = pendingRows.filter((r) => r.toGlobal).length
      const pendingToScoped = pendingRows.length - pendingToGlobal
      const minCorpus = (suggest && suggest.rule && suggest.rule.minCorpus) || 8000

      /* ── 矩阵：列头点一下整列勾上/清掉，行头管项目本身 ── */
      // 一个技能都没有的分类不占列：空列只会让表更宽，勾它也不会改变任何东西
      const exemptIds = new Set((suggest && suggest.exempt) || [])
      // 9 类全画；豁免类排在最后，避免它们插在可操作列中间打断扫读。
      // sort 是稳定排序，同类内部仍保持分类表原顺序。
      const columns = categories
        .filter((c) => (colCounts.get(c.id) || 0) > 0)
        .sort((a, b) => Number(exemptIds.has(a.id)) - Number(exemptIds.has(b.id)))
      const headNode = h('thead', null, h('tr', null,
        h('th', { className: 'smc-mx-proj' }, h('span', { className: 'smc-mx-th' }, '项目')),
        h('th', { className: 'smc-mx-chars' }, h('span', { className: 'smc-mx-th' }, '语料')),
        ...columns.map((c, i) => {
          const exempt = exemptIds.has(c.id)
          const on = units.some((u) => (claims?.[u.root] || new Set()).has(c.id))
          const label = h('span', { className: 'smc-mx-collabel' }, colLabelOf.get(c.id) || c.name)
          const count = h('span', { className: 'smc-mx-colcount' }, (colCounts.get(c.id) || 0) + ' 个')
          if (exempt) {
            return h('th', {
              key: c.id, className: 'smc-mx-col is-exempt',
              title: c.name + '：固定全局，所有项目都能看到，不能按项目单独设置。要关掉其中某个技能，用调用档位「关闭」。',
            },
              h('span', { className: 'smc-mx-colbtn' },
                label,
                // 「全局」并进数量那一行：豁免列与其它列保持同样两行高，表头才齐
                h('span', { className: 'smc-mx-colcount' }, (colCounts.get(c.id) || 0) + ' 个·全局')))
          }
          return h('th', { key: c.id, className: 'smc-mx-col' + (on ? ' is-on' : '') },
            h('button', {
              type: 'button', className: 'smc-mx-colbtn',
              title: c.name + '（' + (colCounts.get(c.id) || 0) + ' 个技能）：点一下把这一列全部勾上或清掉',
              onClick: () => flipColumn(c.id, !units.every((u) => (claims?.[u.root] || new Set()).has(c.id))),
            }, label, count))
        })))

      const rowNode = (u) => {
        const prof = profiles.find((p) => p.root === u.root) || { chars: 0 }
        const thin = thinRoots.has(u.root) || prof.chars < minCorpus
        const cov = coverage.get(u.root) || new Map()
        const children = (u.workspaces || []).filter((dir) => dir !== u.root && dir.startsWith(u.root + '/'))
        return h('tr', { key: u.root },
          h('th', { className: 'smc-mx-proj', title: u.root },
            renaming === u.root
              ? h('input', {
                className: 'smc-mx-rename', value: renameText, autoFocus: true, 'aria-label': '项目名',
                onChange: (e) => setRenameText(e.target.value),
                onKeyDown: (e) => {
                  if (e.key === 'Enter') { e.preventDefault(); editProject('rename', u.root, renameText) }
                  if (e.key === 'Escape') { e.preventDefault(); setRenaming('') }
                },
                // 点了别处也当保存：输入了再丢掉是最让人白干的一种。
                onBlur: () => {
                  const next = renameText.trim()
                  if (next && next !== (u.name || shortRoot(u.root))) editProject('rename', u.root, next)
                  else setRenaming('')
                },
              })
              : h('span', { className: 'smc-mx-namerow' },
                h('span', { className: 'smc-mx-name' }, u.name || shortRoot(u.root)),
                thin ? h('span', { className: 'smc-mx-thin', title: '任务文本不足 ' + minCorpus + ' 字，分类判断只作参考' }, '薄') : null),
            h('span', { className: 'smc-mx-tools' },
              h('button', {
                type: 'button', className: 'smc-mx-tool', title: '改这一行显示的名字（只改清单，不动磁盘）',
                onClick: () => { setRenaming(u.root); setRenameText(u.name || shortRoot(u.root)) },
              }, '改名'),
              children.length
                ? h('button', {
                  type: 'button', className: 'smc-mx-tool', title: '把它的某个子目录单独拆成一行',
                  onClick: () => setSplitting((prev) => prev === u.root ? '' : u.root),
                }, '拆细')
                : null,
              h('button', {
                type: 'button', className: 'smc-mx-tool', title: '从清单里移出这一行（不影响磁盘）',
                onClick: () => editProject('remove', u.root, ''),
              }, '移出'))),
          h('td', { className: 'smc-mx-chars' }, (prof.chars / 1000).toFixed(1) + 'k'),
          ...columns.map((c) => {
            if (exemptIds.has(c.id)) {
              return h('td', {
                key: c.id, className: 'smc-mx-cell is-exempt',
                title: '这一类固定全局：' + (u.name || u.root) + ' 也能看到这 ' + (colCounts.get(c.id) || 0) + ' 个技能（不可单独设置）',
              },
                h('span', { className: 'smc-mx-always', 'aria-label': '固定全局，本项可见' }, '✓'))
            }
            const on = (claims?.[u.root] || new Set()).has(c.id)
            const pct = cov.get(c.id) || 0
            const fb = fallbackSet.has(c.id + '|' + u.root)
            const hint = (u.name || u.root) + ' × ' + c.name + '：'
              + (pct > 0 ? '覆盖率 ' + Math.round(pct * 100) + '%' : '没有命中关键词')
              + (fb ? '（兜底：这一类没有更强的项目，系统替你挑的）' : '')
            return h('td', { key: c.id, className: 'smc-mx-cell' + (on ? ' is-on' : '') + (fb ? ' is-fallback' : '') },
              h('label', { className: 'smc-mx-box', title: hint },
                h('input', {
                  type: 'checkbox', checked: on,
                  onChange: () => flipClaim(u.root, c.id),
                  'aria-label': (u.name || u.root) + ' 要 ' + c.name,
                }),
                h('span', { className: 'smc-mx-pct' + (on ? ' is-on' : '') + (pct >= 0.25 ? ' is-strong' : '') },
                  pct > 0 ? Math.round(pct * 100) + '%' : '·'))
            )
          }))
      }

      const splitRow = (u) => {
        const children = (u.workspaces || []).filter((dir) => dir !== u.root && dir.startsWith(u.root + '/'))
        if (splitting !== u.root || children.length === 0) return null
        return h('tr', { key: u.root + ':split' },
          h('td', { className: 'smc-mx-splitcell', colSpan: 2 + columns.length },
            h('div', { className: 'smc-mx-split' },
              h('span', null, '选一个子目录单独成行：'),
              children.map((dir) => h('button', {
                key: dir, type: 'button', className: 'smc-btn',
                title: dir, onClick: () => editProject('add', dir, shortRoot(dir)),
              }, shortRoot(dir))))))
      }

      const matrixNode = h('div', { className: 'smc-mx-wrap' },
        h('table', { className: 'smc-mx' }, headNode,
          h('tbody', null, ...units.flatMap((u) => [rowNode(u), splitRow(u)].filter(Boolean)))))
      /* ── 单个技能 ── */
      const thinList = (((suggest || {}).skippedProjects) || [])

      return h('div', { className: 'smc-iso-page' },
        h('div', { className: 'smc-page-head' },
          h('h2', { className: 'smc-page-title' }, '配置隔离'),
          h('span', { className: 'smc-page-lead' }, '按项目决定哪些技能出现，改完点确定才写入'),
          h('div', { className: 'smc-page-actions' },
            h('button', {
              type: 'button', className: 'smc-btn', disabled: !!busy,
              title: '重扫新会话、重算分类建议；你勾过的行保持原样',
              onClick: refreshAdvice,
            }, busy === 'refresh' ? '重算中…' : '刷新建议'),
            h('button', {
              type: 'button', className: 'smc-btn', disabled: !!busy || stats.limited === 0,
              title: stats.limited > 0
                ? '把受限的 ' + stats.limited + ' 个技能全部恢复全局；写前存快照，可撤回'
                : '当前没有受限技能',
              onClick: askClearAll,
            }, busy === 'clear' ? '恢复中…' : '全部恢复全局'),
            // 主按钮随状态走：有改动就写，没改动就撤上一次，两者都没有才显示禁用态。
            pending > 0
              ? h('button', { type: 'button', className: 'smc-btn smc-btn--primary', disabled: !!busy, onClick: apply },
                busy === 'apply' ? '写入中…' : '确定应用 ' + pending + ' 项')
              : suggest && suggest.canRollback
                ? h('button', { type: 'button', className: 'smc-btn smc-btn--primary', disabled: !!busy, onClick: rollback },
                  busy === 'rollback' ? '回滚中…' : '撤销上次配置')
                : h('button', { type: 'button', className: 'smc-btn', disabled: true, title: '勾选矩阵后这里会变成「确定应用」' },
                  '没有待写入的改动'))
        ),

        pendingRows.length
          ? h('details', { className: 'smc-iso-pending' },
            h('summary', null,
              h('span', null, '待写入 ' + pendingRows.length + ' 项'),
              h('span', { className: 'smc-sum-hint' },
                pendingToScoped + ' 项设为有范围 · ' + pendingToGlobal + ' 项清回全局')),
            h('div', { className: 'smc-pending-list' },
              ...pendingRows.map((r) => h('div', { key: r.name, className: 'smc-pending-row' },
                // 名称后面跟一句中文功能概念：只有 id 时看不出这行到底在改什么。
                h('span', { className: 'smc-pending-name', title: r.gloss ? r.name + '：' + r.gloss : r.name },
                  r.name,
                  r.gloss ? h('span', { className: 'smc-pending-gloss' }, ' · ' + r.gloss) : null),
                h('span', { className: 'smc-pending-from' }, r.from),
                h('span', { className: 'smc-pending-arrow', 'aria-hidden': 'true' }, '→'),
                h('span', { className: 'smc-pending-to' + (r.toGlobal ? ' is-off' : '') }, r.to)))))
          : null,
        released
          ? h('div', { className: 'smc-iso-released' },
            h('span', null, '当前已全部恢复全局：隔离没有生效，矩阵暂时不参与。'),
            h('button', { type: 'button', className: 'smc-btn smc-btn--mini', onClick: refreshAdvice }, '重新按扫描结果预填'))
          : null,
        exemptIds.size
          ? h('p', { className: 'smc-iso-exempt' },
            '不参与隔离：',
            categories.filter((c) => exemptIds.has(c.id)).map((c) => c.name).join('、'),
            '。这三类是跨项目通用的方法论，固定全局；要关掉其中某个技能，到「技能清单」把它的调用档位设为「关闭」。')
          : null,
        // 能力边界写在这里，别让人以为表上没出现的就是漏了：宿主的预设层直接扫
        // 用户技能目录，那份同名技能我们盖不住，隔离只能覆盖本插件自己提供的那部分。
        h('p', { className: 'smc-iso-exempt' },
          '隔离只管本插件提供的技能：',
          '宿主官方包、你自己装的插件、以及仍放在 ~/.agents/skills 或宿主技能目录里的技能由各自的 provider 供给，在所有会话始终可见，不计入上表。'),
        h('div', { className: 'smc-iso-summary' },
          h('span', null, '项目 ' + units.length),
          h('span', null, '技能 ' + stats.skills),
          h('span', null, '有范围 ' + stats.limited),
          h('span', { className: pending > 0 ? 'is-pending' : '' }, '待写入 ' + pending),
          stats.manual > 0 ? h('span', null, '手改 ' + stats.manual) : null,
          draftAt > 0 && pending > 0 ? h('span', { className: 'is-draft' }, '草稿已存') : null,
          suggest && suggest.pendingScan > 0 ? h('span', { className: 'is-muted' }, '待扫 ' + suggest.pendingScan + ' 个日志') : null,
          suggest && suggest.skippedUncontrolled > 0
            ? h('span', { className: 'is-muted' }, '宿主技能不参与 ' + suggest.skippedUncontrolled)
            : null),

        h('p', { className: 'smc-iso-legend' },
          '勾 = 这个项目要这一类技能；格子里的百分比是这一类「稀有」关键词在本项目会话任务里被命中的比例，越高越说明它主要在做这一类，`·` 表示一个都没命中。点列头可整列勾上或清掉。带虚线框的格子是**兜底**：那一类没有更强的项目，系统挑了一个顶上，免得整类技能谁也看不到。'),
        !suggest ? h('p', { className: 'smc-muted' }, '正在分析工作区…') : matrixNode,
        // 只读：每类里装了哪些技能，用来核对分类判得准不准（分类不可手改）
        h('details', { className: 'smc-iso-more' },
          h('summary', null,
            h('span', null, '每类里有哪些技能'),
            h('span', { className: 'smc-sum-hint' }, '只读 · 用来核对分类判得准不准')),
          h('div', { className: 'smc-iso-catlist' },
            ...columns.map((c) => {
              const names = byCategory.get(c.id) || []
              if (names.length === 0) return null
              return h('div', { key: c.id, className: 'smc-iso-catrow' },
                h('span', { className: 'smc-iso-catname' }, c.name),
                h('span', { className: 'smc-iso-catskills' }, names.join('、')))
            }))),
        thinList.length
          ? h('details', { className: 'smc-iso-more' },
            h('summary', null,
              h('span', null, '判断依据薄的项目 ' + thinList.length + ' 个'),
              h('span', { className: 'smc-sum-hint' }, '语料不足 ' + (minCorpus / 1000) + 'k 字 · 仍可勾，只是判断不可靠')),
            h('p', { className: 'smc-muted' },
              thinList.map((p) => (p.name || shortRoot(p.root)) + '（' + (p.chars / 1000).toFixed(1) + 'k）').join('、')
              + '。仍然可以为它们勾选分类，只是自动判断不可靠。'))
          : null,
        h('details', { className: 'smc-iso-more' },
          h('summary', null,
            h('span', null, '项目清单怎么来的'),
            h('span', { className: 'smc-sum-hint' }, '分组正本，不依赖 .git')),
          h('p', { className: 'smc-muted' },
            '正本是一份路径前缀清单，不靠 .git 判断：目录不必变成仓库就能当项目，一个目录里放两个仓库也能拆成两行。'
            + '首次按 .git 自动识别出初稿，之后在行头改名、拆细、移出都写进清单；删光所有行就回到自动识别。'),
          // 这个按钮只清「分组清单」，与可见范围、调用档位无关。
          // 措辞写全，避免被当成「恢复出厂」。
          h('div', { className: 'smc-iso-reset' },
            h('button', {
              type: 'button', className: 'smc-btn smc-btn--mini',
              disabled: !!busy || !units.some((u) => u.origin === 'list'),
              title: units.some((u) => u.origin === 'list')
                ? '清掉你改过的项目名与拆出来的行，回到按 .git 识别的初稿'
                : '当前就是自动识别出来的初稿，没有可清的清单',
              onClick: () => editProject('reset', '', ''),
            }, '清空清单，回到自动识别'),
            h('span', { className: 'smc-muted smc-iso-reset-hint' }, '只改分组，不动可见范围与调用档位'))),

        ask
          ? h(Modal, {
            title: ask.title,
            onClose: () => setAsk(null),
            footer: [
              h('button', { key: 'c', type: 'button', className: 'smc-btn smc-btn--ghost', onClick: () => setAsk(null) }, '取消'),
              h('button', { key: 'o', type: 'button', className: 'smc-btn smc-btn--primary', onClick: ask.run }, ask.ok || '确认'),
            ],
          }, h('p', { className: 'smc-modal-hint' }, ask.body))
          : null,
        error ? h('p', { className: 'smc-error' }, error) : null
      )
    }

    function CreateSkillModal(props) {
      const [name, setName] = useState('')
      const [description, setDescription] = useState('')
      const [body, setBody] = useState('')
      const [modelOn, setModelOn] = useState(true)
      const [userOn, setUserOn] = useState(true)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const submit = async () => {
        if (busy) return
        setBusy(true)
        setError('')
        try {
          const r = await api.createSkill({
            name: name.trim(), description: description.trim(), body,
            modelInvocable: modelOn, userInvocable: userOn,
          })
          if (!r || r.ok === false) { setError((r && (r.message || r.error)) || '创建失败'); return }
          props.say && props.say('已创建技能：' + r.name)
          props.onDone && props.onDone()
        } catch (e) { setError(e.message || String(e)) } finally { setBusy(false) }
      }
      return h(Modal, {
        title: '新建技能', onClose: props.onClose,
        footer: [
          h('button', { key: 'c', type: 'button', className: 'smc-btn smc-btn--ghost', onClick: props.onClose }, '取消'),
          h('button', { key: 's', type: 'button', className: 'smc-btn smc-btn--primary', disabled: busy, onClick: submit }, busy ? '创建中…' : '创建'),
        ],
      },
        h('p', { className: 'smc-modal-hint' }, '会写入用户技能目录下的 <技能名>/SKILL.md，重名会被拒绝。'),
        h('label', { className: 'smc-field-label' }, '技能名（小写字母、数字、连字符）'),
        h('input', {
          className: 'smc-input', value: name, placeholder: 'my-skill',
          onChange: (e) => setName(e.target.value),
        }),
        h('label', { className: 'smc-field-label' }, '功能简介（显示在抽屉的功能速览里）'),
        h('input', {
          className: 'smc-input', value: description, placeholder: '一句话说清做什么、什么时候用',
          onChange: (e) => setDescription(e.target.value),
        }),
        h('label', { className: 'smc-field-label' }, '正文（Markdown，留空则只写标题）'),
        h('textarea', {
          className: 'smc-textarea', value: body, placeholder: '# 用法',
          onChange: (e) => setBody(e.target.value),
        }),
        h('div', { className: 'smc-check-row' },
          h('label', null, h('input', { type: 'checkbox', checked: modelOn, onChange: (e) => setModelOn(e.target.checked) }), ' 允许模型自动调用'),
          h('label', null, h('input', { type: 'checkbox', checked: userOn, onChange: (e) => setUserOn(e.target.checked) }), ' 允许你手动调用')
        ),
        error ? h('p', { className: 'smc-error' }, error) : null
      )
    }

    function InstallSkillModal(props) {
      const [url, setUrl] = useState('')
      const [busy, setBusy] = useState(false)
      const [result, setResult] = useState(null)
      const [error, setError] = useState('')
      const submit = async () => {
        if (busy || !url.trim()) return
        setBusy(true)
        setError('')
        setResult(null)
        try {
          const r = await api.installSkill(url.trim())
          setResult(r)
          if (!r || r.ok === false) setError((r && (r.message || r.error)) || '没有装进任何技能')
          else props.onDone && props.onDone()
        } catch (e) { setError(e.message || String(e)) } finally { setBusy(false) }
      }
      return h(Modal, {
        title: '从链接安装技能', onClose: props.onClose,
        footer: [
          h('button', { key: 'c', type: 'button', className: 'smc-btn smc-btn--ghost', onClick: props.onClose }, '关闭'),
          h('button', { key: 's', type: 'button', className: 'smc-btn smc-btn--primary', disabled: busy || !url.trim(), onClick: submit }, busy ? '安装中…' : '安装'),
        ],
      },
        h('p', { className: 'smc-modal-hint' }, '支持 https 仓库地址。仓库里每个含 SKILL.md 的目录都会装进用户技能目录，同名技能跳过、不覆盖。'),
        h('p', { className: 'smc-modal-hint' }, '提醒：会先整仓浅克隆再筛选，大仓库或含大量素材的仓库会占用较多时间与磁盘；建议只填专门放技能的仓库。'),
        h('label', { className: 'smc-field-label' }, '仓库地址'),
        h('input', {
          className: 'smc-input', value: url, placeholder: 'https://github.com/owner/repo',
          onChange: (e) => setUrl(e.target.value),
        }),
        result && result.repoBytes
          ? h('p', { className: result.repoBytes > 50 * 1024 * 1024 ? 'smc-error' : 'smc-modal-hint' },
            '仓库体积 ' + fmtBytes(result.repoBytes) + (result.repoBytes > 50 * 1024 * 1024 ? '，偏大：确认这些内容都需要再继续使用。' : '。'))
          : null,
        result && result.installed && result.installed.length
          ? h('div', null,
            h('label', { className: 'smc-field-label' }, '已安装 ' + result.installed.length + ' 个'),
            h('ul', { className: 'smc-modal-hint' }, result.installed.map((it) => h('li', { key: it.name }, it.name + (it.description ? '：' + it.description : ''))))
          ) : null,
        result && result.skipped && result.skipped.length
          ? h('div', null,
            h('label', { className: 'smc-field-label' }, '跳过 ' + result.skipped.length + ' 个'),
            h('ul', { className: 'smc-modal-hint' }, result.skipped.map((it, i) => h('li', { key: it.name + i }, it.name + '：' + it.reason)))
          ) : null,
        error ? h('p', { className: 'smc-error' }, error) : null
      )
    }

    function TrashPanel(props) {
      const [items, setItems] = useState(null)
      const [busy, setBusy] = useState('')
      const [confirmEmpty, setConfirmEmpty] = useState(false)
      const [error, setError] = useState('')
      const load = async () => {
        try {
          const r = await api.trashList()
          setItems(Array.isArray(r && r.items) ? r.items : [])
        } catch (e) { setError(e.message || String(e)); setItems([]) }
      }
      useEffect(() => { load() }, [])
      const restore = async (item) => {
        setBusy(item.entry)
        setError('')
        try {
          const r = await api.trashRestore(item.entry)
          if (!r || r.ok === false) { setError((r && (r.message || r.error)) || '恢复失败'); return }
          props.say && props.say('已恢复技能：' + r.name)
          await load()
          props.onDone && props.onDone()
        } catch (e) { setError(e.message || String(e)) } finally { setBusy('') }
      }
      const empty = async () => {
        if (!confirmEmpty) { setConfirmEmpty(true); return }
        setBusy('__empty__')
        setError('')
        try {
          const r = await api.trashEmpty()
          const n = (r && r.moved && r.moved.length) || 0
          props.say && props.say(n ? '已将 ' + n + ' 个条目移入系统废纸篓' : '回收站已经是空的')
          setConfirmEmpty(false)
          await load()
        } catch (e) { setError(e.message || String(e)) } finally { setBusy('') }
      }
      const list = items || []
      return h('div', { className: 'smc-manage-pane' },
        h('div', { className: 'smc-section-head' },
          h('div', null,
            h('h2', { className: 'smc-section-title' }, '回收站' + (items ? '（' + list.length + '）' : '')),
            h('span', { className: 'smc-muted' }, '这里只放本插件删掉的技能；恢复会放回原技能目录，清空是移进系统废纸篓，仍可再找回。')
          ),
          h('button', {
            type: 'button', className: 'smc-btn smc-btn--danger',
            disabled: !list.length || busy === '__empty__', onClick: empty,
          }, busy === '__empty__' ? '处理中…' : (confirmEmpty ? '确认清空（移入系统废纸篓）' : '清空回收站'))
        ),
        items === null ? h('p', { className: 'smc-muted' }, '读取中…') : null,
        items && !list.length ? h('p', { className: 'smc-muted' }, '回收站是空的。') : null,
        h('div', { className: 'smc-trash-list' }, list.map((item) => h('div', { className: 'smc-trash-row', key: item.entry },
          h('div', { className: 'smc-trash-meta' },
            h('span', { className: 'smc-trash-name' }, item.name),
            h('span', { className: 'smc-trash-sub' }, (item.from || '未知原路径') + ' · ' + fmtBytes(item.bytes))
          ),
          h('button', {
            type: 'button', className: 'smc-btn smc-btn--mini', disabled: busy === item.entry,
            onClick: () => restore(item),
          }, busy === item.entry ? '恢复中…' : '恢复')
        ))),
        error ? h('p', { className: 'smc-error' }, error) : null
      )
    }

    function MarketTab(props) {
      const [status, setStatus] = useState(null)
      const [activeId, setActiveId] = useState('')
      const [query, setQuery] = useState('')
      const [page, setPage] = useState(1)
      const [list, setList] = useState({ total: 0, items: [], page: 1, size: 30 })
      const [busy, setBusy] = useState('')
      const [loading, setLoading] = useState(false)
      const [error, setError] = useState('')
      const [installBusy, setInstallBusy] = useState('')
      const [clearBusy, setClearBusy] = useState('')
      const [audit, setAudit] = useState(null)
      const [auditBusy, setAuditBusy] = useState('')

      const loadAudit = useCallback(() => {
        api.marketAudit()
          .then((r) => setAudit(Array.isArray(r && r.rows) ? r.rows : []))
          .catch(() => setAudit([]))
      }, [])
      useEffect(() => { loadAudit() }, [loadAudit])

      const sources = (status && status.sources) || []
      const active = sources.find((x) => x.id === activeId) || sources[0] || null

      const refreshStatus = useCallback(async () => {
        try {
          const r = await api.marketStatus()
          setStatus(r)
          setActiveId((prev) => prev || (r.sources && r.sources[0] ? r.sources[0].id : ''))
          return r
        } catch { return null }
      }, [])
      const loadList = useCallback((sourceId, q, p) => {
        if (!sourceId) return
        setLoading(true)
        api.marketList(sourceId, q, p, 1000).then((r) => { setList(r); setError('') }).catch((e) => setError(e.message)).finally(() => setLoading(false))
      }, [])

      useEffect(() => { refreshStatus() }, [refreshStatus])
      useEffect(() => { setPage(1); loadList(active ? active.id : '', query, 1) }, [active && active.id, query, loadList])

      const doSync = async () => {
        if (!active) return
        setBusy(active.id); setError('')
        try {
          const r = await api.marketSync(active.id)
          if (!r.ok) setError(r.error || '同步失败')
          await refreshStatus()
          loadList(active.id, query, 1)
          loadAudit()
          if (r.ok) props.say(active.name + ' 已同步：' + r.count + ' 个技能', 'ok')
        } catch (e) { setError(e.message) } finally { setBusy('') }
      }
      const confirmClear = async (src) => {
        const ok = typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm('删除「' + src.name + '」已下载到本地的缓存与索引？\n已安装到技能库的技能不受影响，之后可再次同步。')
          : true
        if (!ok) return
        setClearBusy(src.id); setError('')
        try {
          const r = await api.marketClear(src.id)
          if (!r.ok) setError(r.error || '清理失败')
          else props.say(src.name + ' 本地缓存已清除（移入废纸篓）', 'ok')
          await refreshStatus()
          loadList(src.id, '', 1)
        } catch (e) { setError(e.message) } finally { setClearBusy('') }
      }
      const doInstall = async (name) => {
        if (!active) return
        setInstallBusy(name); setError('')
        try {
          const r = await api.marketInstall(name, active.id)
          if (r.ok) { props.say('已安装 ' + name + ' 到用户技能库', 'ok'); props.reload && await props.reload(true); loadList(active.id, query, page); loadAudit() }
          else setError(r.message || (r.code === 'EXISTS' ? '同名技能已存在' : '安装失败'))
        } catch (e) { setError(e.message) } finally { setInstallBusy('') }
      }

      /** Replace one installed skill with the market copy, keeping a backup. */
      const doUpdate = async (row) => {
        if (auditBusy) return
        setAuditBusy(row.name); setError('')
        try {
          const r = await api.marketUpdate(row.name, row.source)
          if (r.ok) {
            props.say('已用市场版覆盖 ' + row.name + '（旧目录已备份）', 'ok')
            loadAudit()
            if (props.reload) await props.reload(true)
          } else setError(r.message || '更新失败')
        } catch (e) { setError(e.message) } finally { setAuditBusy('') }
      }

      const pages = Math.max(1, Math.ceil(list.total / (list.size || 30)))

      return h('div', { className: 'smc-market' },
        h(PackInfoPanel, { packs: props.packs }),
        h('div', { className: 'smc-market-head' },
          h('div', null,
            h('h2', { className: 'smc-section-title' }, '技能市场'),
            h('p', { className: 'smc-market-lead' }, '四个来源共用一个入口，各自独立同步；安装只复制文件，不执行其中的任何内容。')
          )
        ),
        h('div', { className: 'smc-market-sources', role: 'tablist', 'aria-label': '市场来源' },
          sources.map((src) => h('button', {
            key: src.id, type: 'button', role: 'tab', 'aria-selected': active && active.id === src.id,
            className: 'smc-market-source' + (active && active.id === src.id ? ' smc-market-source--active' : ''),
            onClick: () => { setActiveId(src.id); setQuery(''); setPage(1) },
          },
            h('span', { className: 'smc-market-source-name' }, src.name),
            h('span', { className: 'smc-market-source-count' }, src.synced ? src.count + ' 条' : '未同步')
          ))
        ),
        h('p', { className: 'smc-market-disclaimer' }, '免责说明：' + MARKET_DISCLAIMER),
        active
          ? h('div', { className: 'smc-market-fit' },
            h('div', { className: 'smc-market-fit-line' },
              h('span', { className: 'smc-market-fit-key' }, '来源'),
              h('span', { className: 'smc-market-fit-value' }, active.repo + ' · ' + active.branch)
            ),
            h('div', { className: 'smc-market-fit-line' },
              h('span', { className: 'smc-market-fit-key' }, '许可'),
              h('span', { className: 'smc-market-fit-value' }, active.license)
            ),
            h('div', { className: 'smc-market-fit-line smc-market-fit-line--key' },
              h('span', { className: 'smc-market-fit-key' }, '适配度'),
              h('span', { className: 'smc-market-fit-value' }, active.fit)
            ),
            h('div', { className: 'smc-market-fit-line' },
              h('span', { className: 'smc-market-fit-key' }, '免责'),
              h('span', { className: 'smc-market-fit-value smc-market-fit-value--muted' }, '该仓库内容由其作者独立维护，本插件仅作克隆与复制，不担保可用性与合规性。')
            ),
            h('div', { className: 'smc-market-fit-line' },
              h('span', { className: 'smc-market-fit-key' }, '规模'),
              h('span', { className: 'smc-market-fit-value' }, (active.estSkills || '未知') + ' 技能 · 同步后' + (active.estSize || '未知'))
            ),
            h('div', { className: 'smc-market-fit-line' },
              h('span', { className: 'smc-market-fit-key' }, '上次同步'),
              h('span', { className: 'smc-market-fit-value' }, active.lastSyncAt ? fmtTime(active.lastSyncAt) : '从未')
            ),
            h('div', { className: 'smc-market-actions' },
              h('button', { type: 'button', className: 'smc-btn smc-btn--primary', disabled: !!busy, onClick: doSync },
                busy === active.id ? '同步中…' : '同步这个来源'),
              h('button', {
                type: 'button', className: 'smc-btn', disabled: !!busy || !active.synced,
                title: '删除这个来源已下载到本地的仓库缓存与索引，已安装到技能库的技能不受影响',
                onClick: () => confirmClear(active),
              }, clearBusy === active.id ? '清理中…' : '清除本地缓存'))
          )
          : null,
        active && active.lastError ? h('div', { className: 'smc-banner smc-banner--warn' }, '上次同步失败：' + active.lastError) : null,
        audit && audit.length > 0
          ? h('div', { className: 'smc-market-audit' },
            h('div', { className: 'smc-market-audit-head' },
              h('h3', { className: 'smc-section-title' }, '已装技能回读'),
              h('span', { className: 'smc-muted' }, '按 SKILL.md 内容比对本地与市场缓存，共 ' + audit.length + ' 个从市场装的技能')
            ),
            h('div', { className: 'smc-market-list' }, audit.map((row) => h('div', { key: row.name + '@' + row.source, className: 'smc-market-row' },
              h('div', { className: 'smc-market-text' },
                h('strong', null, row.name),
                h('span', { className: 'smc-market-desc', title: AUDIT_STATUS[row.status] || row.status },
                  (AUDIT_STATUS[row.status] || row.status) + ' · ' + row.sourceName)
              ),
              row.status === 'update-available'
                ? h('button', {
                  type: 'button', className: 'smc-btn', disabled: !!auditBusy,
                  title: '用市场缓存里的版本覆盖本地目录，旧目录会先备份',
                  onClick: () => doUpdate(row),
                }, auditBusy === row.name ? '更新中…' : '用市场版覆盖')
                : h('span', { className: 'smc-market-tag smc-market-tag--' + row.status }, row.status === 'up-to-date' ? '一致' : '需处理')
            )))
          )
          : null,
        error ? h('div', { className: 'smc-banner smc-banner--warn' }, error) : null,
        active && !active.synced ? h('div', { className: 'smc-empty' }, '这个来源还没同步过。点「同步这个来源」按需拉取它的 skills 子树。') : null,
        h('div', { className: 'smc-market-search' },
          h('input', { className: 'smc-input smc-input--wide', type: 'search', placeholder: '搜索市场技能（名称 / 简介）', value: query, onChange: (e) => setQuery(e.target.value), 'aria-label': '搜索市场技能' }),
          h('span', { className: 'smc-muted' }, '共 ' + list.total + ' 条')
        ),
        loading ? h('p', { className: 'smc-muted' }, '读取市场索引…') : null,
        h('div', { className: 'smc-market-list' }, (list.items || []).map((it) => h('div', { key: it.name, className: 'smc-market-row' },
          h('div', { className: 'smc-market-text' }, h('strong', null, it.name), h('span', { className: 'smc-market-desc' }, it.description || '（无简介）')),
          h('button', { type: 'button', className: 'smc-btn', disabled: installBusy === it.name, onClick: () => doInstall(it.name) }, installBusy === it.name ? '安装中…' : '安装')
        ))),
        list.total > (list.items || []).length
          ? h('p', { className: 'smc-muted' }, '共 ' + list.total + ' 个，已列出前 ' + (list.items || []).length + ' 个；用搜索缩小范围可看到其余条目。')
          : null,
        // 回收站放在这一页：它和「安装」是同一件事的两头——装进来、弄回来。
        h('section', { className: 'smc-manage-block', 'aria-label': '回收站' },
          h(TrashPanel, { say: props.say, onDone: props.reload }))
      )
    }

    const CSS = `.smc-root{box-sizing:border-box;width:100%;height:100%;max-height:calc(100vh - 44px);overflow:hidden;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-size:13px;line-height:1.5;font-family:var(--dsw-font-family,inherit)}
.smc-root *{box-sizing:border-box}
.smc-header{position:sticky;top:0;z-index:20;min-height:56px;padding:10px 16px 8px;background:var(--dsw-alias-bg-base);border-bottom:1px solid var(--dsw-alias-border-l1)}
.smc-title-row{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
.smc-title{font-size:18px;line-height:1.25;margin:0;font-weight:650}
.smc-sub{color:var(--dsw-alias-label-secondary);font-size:12px;margin-top:2px}
.smc-tabs{display:flex;gap:4px;margin-top:8px}
.smc-tab{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;padding:6px 10px;border-radius:6px;cursor:pointer}
.smc-tab:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.smc-tab--active{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}
.smc-overview{padding:12px 16px 24px}
.smc-topline{display:flex;align-items:stretch;gap:12px;margin:0 0 8px}
/* 范围选择器贴在指标带左侧：它决定指标带的统计口径，不属于筛选 */
/* 范围占指标带第一格：与其它指标格同高、同分隔线，读起来是「这一带数字属于哪个范围」 */
.smc-kpi--scope{display:flex;align-items:center;justify-content:center;gap:6px;padding:0 10px;cursor:default}
.smc-kpi--slash{cursor:default}
.smc-scope-select{height:26px;max-width:9.5em;box-sizing:border-box;padding:0 6px;font-size:12px}
/* 一层：指标带。整条一个容器，项与项之间只用一条竖线分开——数字是内容，不需要各自加框。 */
.smc-kpis{display:grid;grid-template-columns:auto repeat(6,minmax(0,1fr));gap:0;flex:1 1 auto;min-width:0;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.smc-kpi{position:relative;display:flex;align-items:center;justify-content:center;gap:10px;background:transparent;border:0;border-right:1px solid var(--dsw-alias-border-l1);border-radius:0;padding:9px 12px;min-height:48px;box-sizing:border-box;text-align:left;min-width:0}
.smc-kpis>.smc-kpi:last-child{border-right:0}
.smc-kpi-main{display:flex;flex-direction:column;gap:1px;min-width:0;align-items:center;text-align:center}
.smc-kpi-value{font-size:18px;line-height:1.2;font-weight:650;font-variant-numeric:tabular-nums}
.smc-kpi-unit{font-size:11px;font-weight:400;color:var(--dsw-alias-label-secondary);margin-left:2px}
.smc-kpi-label{font-size:11px;color:var(--dsw-alias-label-secondary);line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.smc-btn--mini{display:inline-flex;align-items:center;justify-content:center;align-self:flex-start;gap:4px;height:26px;padding:0 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:500;line-height:1;text-align:center;white-space:nowrap;cursor:pointer;transition:border-color .15s ease,color .15s ease,background .15s ease}
.smc-btn--mini:hover:not(:disabled){border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.smc-btn--mini:disabled{opacity:.5;cursor:default}
.smc-btn--mini:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.smc-field-label{font-size:12px;color:var(--dsw-alias-label-secondary);margin-top:6px}
.smc-input{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:6px;padding:5px 8px;font:inherit;min-width:0;max-width:100%}
.smc-textarea{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:6px;padding:6px 8px;font:inherit;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;min-height:130px;resize:vertical;min-width:0;max-width:100%}
.smc-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:flex-start;margin:0 0 10px}
/* 动作与筛选控件同一规格：同高、同圆角、同边框。呼吸提示只表示「这里能点」。 */
.smc-kpi--stat{cursor:pointer;font:inherit;color:inherit;text-align:center}
.smc-kpi--stat:hover{background:var(--dsw-alias-bg-layer-2)}
.smc-kpi--stat:hover .smc-kpi-value{color:var(--dsw-alias-brand-primary)}
.smc-kpi--stat.is-active .smc-kpi-value,.smc-kpi--stat.is-active:hover .smc-kpi-value{color:var(--dsw-alias-brand-primary)}
.smc-kpi--stat.is-active{background:var(--dsw-alias-bg-layer-2)}
.smc-kpi--stat.is-active .smc-kpi-label{color:var(--dsw-alias-brand-primary)}
.smc-kpi--click{cursor:pointer;font:inherit;color:inherit;flex:0 0 auto;justify-content:center;gap:6px;min-height:32px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1);border-right:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);animation:smc-breathe 3.2s ease-in-out infinite}
.smc-kpi--click .smc-kpi-main{flex-direction:row;align-items:center;gap:5px}
.smc-kpi--click .smc-kpi-value{font-size:13px;line-height:1}
.smc-kpi--click .smc-kpi-label{font-size:12px;color:var(--dsw-alias-label-primary);max-width:11em}
.smc-kpi--click:hover{animation-play-state:paused;border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}
.smc-kpi--click:disabled{opacity:.6;cursor:default;animation:none}
@keyframes smc-breathe{0%,100%{border-color:var(--dsw-alias-border-l1);box-shadow:0 0 0 0 color-mix(in srgb, var(--dsw-alias-brand-primary) 0%, transparent)}50%{border-color:color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-border-l1));box-shadow:0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent)}}

@media (prefers-reduced-motion: reduce){.smc-kpi--click{animation:none}
}
.smc-kpi-action-icon{font-size:14px;line-height:1;color:var(--dsw-alias-brand-primary);font-weight:600}
.smc-kpi-inline-icon{margin-right:4px;color:var(--dsw-alias-brand-primary);font-weight:600}
.smc-kpi-corner{font-size:10px;line-height:1.2;color:var(--dsw-alias-brand-primary);white-space:nowrap}
.smc-manage{display:flex;flex-direction:column;gap:0}
.smc-manage-block{display:flex;flex-direction:column;gap:8px;padding:14px 16px}
.smc-manage-block + .smc-manage-block{border-top:1px solid var(--dsw-alias-border-l1)}
.smc-manage-pane{display:flex;flex-direction:column;gap:10px}
.smc-trash-list{display:flex;flex-direction:column;gap:8px;max-height:min(52vh,520px);overflow-y:auto;padding-right:4px}
.smc-pack-info{border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:12px 14px;margin:0 0 14px;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;gap:6px}
.smc-pack-info-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.smc-pack-info-title{font-weight:600}
.smc-pack-tag{font-size:11px;padding:1px 6px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);font-weight:600}
.smc-pack-info-ver{font-size:12.5px;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.smc-pack-info-date{font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.smc-pack-info-text{margin:0;color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:1.6}
.smc-pack-info-meta{display:flex;flex-wrap:wrap;gap:14px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.smc-modal-backdrop{position:fixed;inset:0;z-index:60;background:color-mix(in srgb, var(--dsw-alias-label-primary) 24%, transparent);display:flex;align-items:center;justify-content:center;padding:20px}
.smc-modal{width:min(560px,94vw);max-height:86vh;display:flex;flex-direction:column;overflow:hidden;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l2);border-radius:12px;box-shadow:0 8px 28px color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent)}
.smc-modal-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid var(--dsw-alias-border-l2)}
.smc-modal-title{margin:0;font-size:15px;font-weight:600;color:var(--dsw-alias-label-primary)}
.smc-modal-body{padding:14px 16px;overflow:auto;display:flex;flex-direction:column;gap:10px}
.smc-modal-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:12px 16px;border-top:1px solid var(--dsw-alias-border-l2)}
.smc-modal-hint{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5}
.smc-trash-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px}
.smc-trash-meta{display:flex;flex-direction:column;gap:2px;min-width:0}
.smc-trash-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.smc-trash-sub{color:var(--dsw-alias-label-secondary);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.smc-check-row{display:flex;align-items:center;gap:6px;font-size:13px}
.smc-input:focus-visible,.smc-select:focus-visible,.smc-btn:focus-visible,.smc-switch:focus-visible,.smc-card:focus-visible,.smc-tab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.smc-input--wide{min-width:220px;flex:1}
.smc-select{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:6px;padding:4px 6px;font:inherit;max-width:100%}
.smc-select:disabled{opacity:.56;cursor:not-allowed}
.smc-content{min-width:0;display:flex;flex-direction:column;gap:12px;max-height:calc(100vh - 196px);overflow-y:auto;overscroll-behavior:contain;box-sizing:border-box;padding:4px 8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);margin-bottom:10px}
.smc-content>*{flex:0 0 auto;min-height:0}
.smc-content>.smc-group{width:100%;min-width:0}
.smc-group-head{min-width:0}
.smc-group-name{overflow-wrap:normal;white-space:nowrap}
.smc-group-head .smc-group-name{flex:0 0 auto;white-space:nowrap}
/* 分组不再套框：一条分隔线加一个稍大的标题就够，少一层边框就多一层层次 */
.smc-group{border:0;border-top:1px solid var(--dsw-alias-border-l1);border-radius:0;background:transparent;overflow:visible;scroll-margin-top:76px;padding-top:4px}
.smc-group:first-of-type{border-top:0}
.smc-group-head{display:flex;align-items:center;gap:8px;padding:6px 2px 8px;min-height:0;flex-wrap:wrap;border:0;border-bottom:1px solid var(--dsw-alias-border-l1);border-radius:0;background:transparent}
.smc-group-name{font-size:15px;margin:0;font-weight:650;letter-spacing:.01em}
.smc-group-update{font-size:11px;color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:0 6px;white-space:nowrap}
.smc-count{font-size:12px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.smc-group-visual{display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;margin-left:auto}
.smc-group-visual .smc-diagram-icon{width:18px;height:18px;flex:0 0 18px}
.smc-group-steps{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.smc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:8px;padding:8px 2px;align-items:stretch}
.smc-card{border:1px solid transparent;border-radius:8px;background:var(--dsw-alias-bg-layer-1);padding:9px 11px;cursor:pointer;display:flex;flex-direction:column;gap:5px;min-width:0;height:100%}
.smc-card:hover{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2)}
.smc-card--new{border-left:3px solid var(--dsw-alias-brand-primary)}
.smc-card--busy{opacity:.65}
.smc-adopt-chip{font:inherit;font-size:10.5px;line-height:1;padding:2px 5px;border-radius:4px;cursor:pointer;border:1px dashed var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary)}
.smc-adopt-chip:hover{border-style:solid;color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.smc-card-top{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}
.smc-name-row{display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0}
.smc-name{font-size:13px;font-weight:650;margin:0;overflow-wrap:anywhere;font-family:var(--dsw-font-family,inherit)}
.smc-source{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.smc-badge{display:inline-block;font-size:10px;line-height:1.4;padding:0 5px;border-radius:4px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.smc-desc{margin:0;color:var(--dsw-alias-label-primary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:12px}
.smc-card-text{display:flex;flex-direction:column;gap:2px;min-height:0}
.smc-card-meta{display:flex;align-items:flex-end;justify-content:space-between;gap:8px;margin-top:auto}
.smc-update-line{margin:0;color:var(--dsw-alias-label-secondary);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.smc-attrs{flex:1;min-width:0;display:flex;flex-wrap:wrap;flex-direction:row;gap:0 8px;font-size:11px;color:var(--dsw-alias-label-secondary);margin-top:0}
.smc-attr{white-space:nowrap}
.smc-attr--usage{color:var(--dsw-alias-brand-primary)}
.smc-card-switch{display:inline-flex;align-items:center;gap:5px;flex-shrink:0}
.smc-tier{font-size:11px;padding:2px 6px;max-width:118px}
.smc-card-more{margin-left:auto;color:var(--dsw-alias-brand-primary);font-size:11px;white-space:nowrap}
.smc-switch{position:relative;display:inline-block;width:30px;height:18px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);padding:0;cursor:pointer;vertical-align:middle}
.smc-switch:disabled{opacity:.42;cursor:not-allowed;filter:grayscale(1)}
.smc-switch--mixed .smc-switch-knob{box-shadow:0 0 0 1px var(--dsw-alias-brand-primary)}
.smc-switch-knob{position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:var(--dsw-alias-label-secondary);transition:left .15s ease}
.smc-switch--on{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.smc-switch--on .smc-switch-knob{left:14px;background:var(--dsw-alias-bg-base)}
.smc-switch--mixed{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 20%, var(--dsw-alias-bg-layer-2));border-color:var(--dsw-alias-brand-primary)}
.smc-switch--mixed .smc-switch-knob{left:8px;background:var(--dsw-alias-brand-primary)}
.smc-btn{border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;padding:4px 8px;cursor:pointer}
.smc-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.smc-btn:disabled{opacity:.45;cursor:not-allowed}
.smc-btn--primary{background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);border-color:var(--dsw-alias-brand-primary);font-weight:600}
.smc-btn--ghost{background:transparent}
.smc-btn--danger{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.smc-btn--danger:hover:not(:disabled){background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent)}
.smc-banner{padding:6px 10px;border-radius:6px;margin-bottom:8px;font-size:12px;border:1px solid var(--dsw-alias-border-l1)}
.smc-banner--warn{color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}
/* 折叠入口：默认三角太小、不明显。改成整行可点的条，左侧箭头 + 右侧一句提示 */
.smc-notes{margin:0 0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.smc-notes summary,.smc-iso-more summary{list-style:none;cursor:pointer}
.smc-notes summary::-webkit-details-marker,.smc-iso-more summary::-webkit-details-marker{display:none}
.smc-notes summary::before,.smc-iso-more summary::before{content:'▸';display:inline-block;width:1em;color:var(--dsw-alias-label-secondary);transition:transform .15s ease}
.smc-notes[open] summary::before,.smc-iso-more[open] summary::before{transform:rotate(90deg)}
.smc-notes summary:hover,.smc-iso-more summary:hover{background:var(--dsw-alias-bg-layer-2)}
.smc-notes summary:focus-visible,.smc-iso-more summary:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.smc-notes-summary{display:flex;align-items:center;gap:8px;padding:7px 10px;font-size:12px;color:var(--dsw-alias-label-primary)}
.smc-sum-label{font-weight:600}
.smc-sum-hint{font-size:11px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.smc-notes-body{padding:2px 12px 10px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary);display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:4px 24px}
.smc-notes-sec{margin:6px 0}
.smc-notes-h{margin:0 0 3px;font-size:12px;font-weight:650;color:var(--dsw-alias-label-primary)}
.smc-notes-list{margin:0;padding-left:16px;display:flex;flex-direction:column;gap:3px}
.smc-notes-list li{list-style:disc}
.smc-notes-body p{margin:4px 0}
.smc-notes-body strong{color:var(--dsw-alias-label-primary);font-weight:600}
.smc-banner--new{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.smc-panel-error{max-width:640px;margin:40px auto;padding:18px 20px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:10px;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;gap:10px}
.smc-panel-error-title{margin:0;font-size:14px;font-weight:650}
.smc-panel-error-text{margin:0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary)}
.smc-panel-error-detail{margin:0;padding:8px 10px;border-radius:8px;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;word-break:break-word;max-height:220px;overflow:auto;color:var(--dsw-alias-state-error-primary)}
.smc-empty{padding:22px;text-align:center;color:var(--dsw-alias-label-secondary);border:1px dashed var(--dsw-alias-border-l2);border-radius:8px}
.smc-muted{color:var(--dsw-alias-label-secondary);font-size:12px;margin:0}
.smc-diagram{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:8px;padding:10px 12px;margin:2px 0 6px;display:flex;flex-direction:column;gap:8px}
.smc-diagram-main{display:flex;align-items:center;gap:10px}
.smc-diagram-icon{width:40px;height:40px;flex:0 0 40px;color:var(--dsw-alias-brand-primary)}
.smc-diagram-copy{min-width:0}
.smc-diagram-title{font-size:12px;font-weight:650}
.smc-diagram-sub{font-size:11px;color:var(--dsw-alias-label-secondary);margin-top:1px}
.smc-diagram-flow{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.smc-diagram--compact{padding:6px 8px;gap:5px;background:var(--dsw-alias-bg-layer-2)}
.smc-diagram--compact .smc-diagram-main{gap:7px}
.smc-diagram--compact .smc-diagram-icon{width:24px;height:24px;flex-basis:24px}
.smc-diagram--compact .smc-diagram-title{font-size:11px}
.smc-diagram--compact .smc-diagram-flow{gap:3px}
.smc-diagram--compact .smc-diagram-part{gap:3px}
.smc-diagram--compact .smc-diagram-step{padding:0 5px;font-size:10px}
.smc-diagram-part{display:inline-flex;align-items:center;gap:4px}
.smc-diagram-step{display:inline-block;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;padding:1px 7px;font-size:11px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.smc-diagram-arrow{color:var(--dsw-alias-label-secondary);font-size:11px}
.smc-error{color:var(--dsw-alias-state-error-primary)}
.smc-section-title{font-size:15px;margin:0}
.smc-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:4px}
.smc-drawer-backdrop{position:fixed;inset:0;z-index:50;background:color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent);display:flex;justify-content:flex-end}
.smc-drawer{width:min(600px,94vw);height:100%;display:flex;flex-direction:column;overflow:hidden;background:var(--dsw-alias-bg-overlay);border-left:1px solid var(--dsw-alias-border-l2);box-shadow:0 0 18px color-mix(in srgb, var(--dsw-alias-label-primary) 16%, transparent)}
.smc-drawer-head{display:flex;flex:0 0 auto;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.smc-drawer-title{font-size:17px;margin:0;overflow-wrap:anywhere}
.smc-drawer-body{display:flex;flex-direction:column;gap:12px;padding:12px 16px 24px;overflow-y:auto;overscroll-behavior:contain;min-height:0}
.smc-drawer-body:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.smc-detail-attrs{font-size:12px;color:var(--dsw-alias-label-secondary);display:flex;flex-direction:column;gap:3px;overflow-wrap:anywhere;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:8px;padding:10px 12px;line-height:1.55}
.smc-invocation-panel{border:1px solid var(--dsw-alias-border-l1);border-left:3px solid var(--dsw-alias-brand-primary);border-radius:8px;background:var(--dsw-alias-bg-layer-1);padding:10px 12px;display:flex;flex-direction:column;gap:5px}
.smc-quick-read{border:1px solid var(--dsw-alias-border-l1);border-left:3px solid var(--dsw-alias-brand-primary);border-radius:8px;background:var(--dsw-alias-bg-layer-1);padding:10px 12px;display:flex;flex-direction:column;gap:6px}
.smc-quick-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.smc-quick-usecase{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border:1px solid var(--dsw-alias-brand-primary);border-radius:7px;background:var(--dsw-alias-bg-layer-2)}
.smc-quick-usecase-label{flex:0 0 auto;font-size:11px;font-weight:650;line-height:1.6;color:var(--dsw-alias-brand-primary);white-space:nowrap}
.smc-quick-usecase-body{display:flex;flex-direction:column;gap:2px;min-width:0}
.smc-quick-usecase-name{font-size:13px;font-weight:650;line-height:1.45;color:var(--dsw-alias-label-primary)}
.smc-quick-usecase-hint{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
.smc-quick-label{display:block;font-size:11px;font-weight:650;color:var(--dsw-alias-label-secondary);margin-top:1px}
.smc-quick-desc{margin:0;font-size:13px;line-height:1.6;color:var(--dsw-alias-label-primary)}
.smc-quick-when{margin:0;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary)}
.smc-invocation-panel--off{border-left-style:dashed;border-left-color:var(--dsw-alias-border-l2)}
.smc-invocation-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.smc-invocation-title{font-size:12px;font-weight:650;color:var(--dsw-alias-label-primary)}
.smc-invocation-desc{margin:0;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-primary)}
.smc-invocation-note{margin:0;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
.smc-update-panel{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);padding:10px 12px;display:flex;flex-direction:column;gap:5px}
.smc-update-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.smc-update-label{margin:0;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-primary)}
.smc-detail-controls{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:10px 12px;display:flex;flex-direction:column;gap:8px}
.smc-control-line{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px}
.smc-pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:10px 12px;font-size:12px;line-height:1.55;max-height:48vh;overflow:auto;margin:0}
.smc-tier-ro{font-size:11px;padding:2px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);white-space:nowrap;cursor:default}
.smc-tier-ro--off{opacity:.72;border-style:dashed}
.smc-btn--active{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.smc-body{display:flex;gap:10px;align-items:flex-start;min-height:0;margin-bottom:10px}
.smc-body>.smc-content{flex:1 1 auto;min-width:0}
/* 筛选竖栏：搜索 / 状态下拉，分类与来源列成可点的行；整栏独立滚动，不把页面撑长 */
.smc-rail{position:sticky;top:0;flex:0 0 176px;width:176px;max-height:calc(100vh - 196px);overflow-y:auto;overscroll-behavior:contain;box-sizing:border-box;display:flex;flex-direction:column;gap:2px;padding:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
.smc-rail-title{font-size:12px;font-weight:650;color:var(--dsw-alias-label-primary);letter-spacing:.04em;text-transform:uppercase}
/* 宽度交给竖栏，原生 select 按最长选项撑开会让整栏随内容变宽 */
.smc-rail .smc-input{width:100%;box-sizing:border-box;height:28px;min-width:0;padding:0 8px}
/* 档项名（筛选 / 搜索 / 分类 / 调用档位 / 可见范围 / 归属）用全亮，选项行与计数留灰：
   名字是坐标，先把「这是哪一维」读清楚，值再逐层看。 */
.smc-rail .smc-field-label{color:var(--dsw-alias-label-primary)}
/* 分组用留白分，不用分隔线：24 行里四条线比留白更吵 */
.smc-rail-group{display:flex;flex-direction:column;gap:1px;margin-top:10px}
.smc-rail-group:first-of-type{margin-top:8px}
.smc-rail-group-title{display:flex;align-items:baseline;justify-content:space-between;gap:6px;font-size:11px;font-weight:650;color:var(--dsw-alias-label-primary);padding:0 8px 3px}
.smc-rail-group-count{font-variant-numeric:tabular-nums}
/* 整栏只有三种状态，与面板其它选中态同一套语言：
   灰 = 没选（label-secondary）；全亮 = 指上（label-primary）；主题色 = 选中（brand-primary）。
   层级靠字号与字重区分（段标题 11px/650、行 12px/400），不靠透明度——透明度会让
   同一层级在 hover、选中、计数之间出现四五种亮度。 */
.smc-rail-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;column-gap:8px;min-height:24px;padding:2px 8px;border:0;border-left:2px solid transparent;border-radius:0 6px 6px 0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1.4;text-align:left;cursor:pointer;min-width:0}
.smc-rail-row:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.smc-rail-row--active{background:var(--dsw-alias-bg-layer-2);border-left-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);font-weight:600}
/* 选中后再指上去仍留在主题色，不要退回「全亮」——否则两种状态看起来一样 */
.smc-rail-row--active:hover{color:var(--dsw-alias-brand-primary)}
.smc-rail-row:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.smc-rail-row-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.smc-rail-row-count{justify-self:end;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.smc-rail-stats{font-size:11px;color:var(--dsw-alias-label-secondary);padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1);margin-top:10px}
.smc-content--single{display:block}
.smc-content--single .smc-group{margin-bottom:14px}
.smc-detail-more,.smc-raw-details{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);padding:8px 12px}
.smc-detail-more summary,.smc-raw-details summary{cursor:pointer;font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.5}
.smc-detail-more[open] summary,.smc-raw-details[open] summary{color:var(--dsw-alias-label-primary);margin-bottom:8px}
.smc-detail-more .smc-detail-attrs,.smc-raw-details .smc-pre{background:var(--dsw-alias-bg-layer-2)}
.smc-drawer-danger{display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--dsw-alias-border-l1);margin-top:4px;padding-top:12px}
.smc-drawer-origin{display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--dsw-alias-border-l1);margin-top:8px;padding-top:10px}
.smc-install-chip{display:inline-block;font-size:10px;line-height:1.45;padding:0 5px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.smc-install-chip--market{color:var(--dsw-alias-brand-primary);border-color:color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-border-l2))}
.smc-danger-copy{display:flex;flex-direction:column;gap:2px;font-size:12px;min-width:0}
.smc-danger-title{font-weight:650;color:var(--dsw-alias-label-primary)}
.smc-market{padding:12px 16px 24px}
.smc-market-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
.smc-market-search{display:flex;gap:8px;align-items:center;margin:8px 0}
.smc-market-sources{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:4px 0 10px}
.smc-market-source{display:flex;flex-direction:column;gap:2px;align-items:flex-start;min-width:0;width:100%;padding:8px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer;text-align:left;transition:border-color .15s ease,color .15s ease,background .15s ease}
.smc-market-source:hover{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}
.smc-market-source--active{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-weight:600}
.smc-market-source-name{font-size:12px}
.smc-market-source-count{font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.smc-market-fit{display:flex;flex-direction:column;gap:4px;position:relative;padding:10px 12px;margin-bottom:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.smc-market-fit-line{display:flex;gap:10px;font-size:12px;line-height:1.65}
.smc-market-fit-key{flex:0 0 auto;width:52px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.smc-market-fit-value{flex:1 1 auto;min-width:0;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.smc-market-fit-line--key .smc-market-fit-value{font-weight:600;color:var(--dsw-alias-label-primary)}
.smc-market-fit-value--muted{color:var(--dsw-alias-label-secondary)}
.smc-market-lead{font-size:12px;color:var(--dsw-alias-label-secondary);margin:2px 0 8px;line-height:1.6}
.smc-market-disclaimer{margin:0 0 10px;padding:8px 12px;border:1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, var(--dsw-alias-border-l1));border-left:3px solid var(--dsw-alias-state-warn-primary);border-radius:8px;background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent);font-size:12px;line-height:1.6;color:var(--dsw-alias-label-primary)}
.smc-market-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px}
.smc-market-audit{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);padding:10px 12px;margin:0 0 10px}
.smc-market-audit-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:8px}
.smc-market-tag{font-size:10px;line-height:1.45;padding:0 6px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.smc-market-tag--update-available{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}
.smc-market-tag--up-to-date{opacity:.75}
.smc-market-list{display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;overflow:hidden}
.smc-market-row{display:flex;gap:12px;align-items:center;padding:7px 10px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
.smc-market-row:last-child{border-bottom:0}
.smc-market-text{flex:1;min-width:0;display:flex;flex-direction:column}
.smc-market-desc{font-size:12px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.smc-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:70;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:8px 14px;font-size:12px;box-shadow:0 2px 8px color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent)}
.smc-toast--error{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}

@media (max-width:1100px){.smc-market-sources{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media (max-width:1100px){}

@media (max-width:820px){.smc-topline{flex-direction:column;align-items:stretch}
}

@media (max-width:860px){.smc-body{flex-direction:column}
.smc-rail{position:static;flex:1 1 auto;width:auto;align-self:stretch;max-height:none}
}

@media (max-width:600px){.smc-grid{grid-template-columns:1fr}
.smc-title-row{flex-direction:column}
.smc-actions{justify-content:flex-start}
}

@media (prefers-reduced-motion:reduce){.smc-switch-knob{transition:none}
}
/* 配置隔离页：四层——页头、概览数字、分段、主体。间距统一 10px。 */
.smc-iso-page{display:flex;flex-direction:column;gap:10px;padding:12px 16px 24px;min-width:0}
.smc-page-head{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.smc-page-title{margin:0;font-size:15px;font-weight:650}
.smc-page-lead{font-size:12px;color:var(--dsw-alias-label-secondary);flex:1 1 12em;min-width:0}
.smc-page-actions{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-left:auto}
/* 概览：一行数字，不做卡片 */
.smc-iso-summary{display:flex;flex-wrap:wrap;gap:4px 14px;padding:7px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);font-size:12px;color:var(--dsw-alias-label-secondary)}
.smc-iso-summary .is-pending{color:var(--dsw-alias-brand-primary);font-weight:650}
.smc-iso-summary .is-draft{color:var(--dsw-alias-brand-primary)}
.smc-iso-summary .is-muted{opacity:.75}
.smc-iso-pending{border:1px solid var(--dsw-alias-brand-primary);border-radius:8px;background:color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, transparent)}
.smc-iso-pending summary{display:flex;align-items:center;gap:8px;padding:7px 10px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);border-radius:8px}
.smc-pending-list{max-height:220px;overflow:auto;border-top:1px solid var(--dsw-alias-border-l1);padding:4px 10px 8px}
.smc-pending-row{display:grid;grid-template-columns:minmax(8em,1fr) auto 12px auto;align-items:center;gap:8px;padding:2px 0;font-size:11.5px;line-height:1.6}
.smc-pending-name{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.smc-pending-gloss{font-family:var(--dsw-font-family,inherit);color:var(--dsw-alias-label-secondary);margin-left:1px}
.smc-pending-from{color:var(--dsw-alias-label-secondary);white-space:nowrap}
.smc-pending-arrow{color:var(--dsw-alias-label-secondary);text-align:center}
.smc-pending-to{color:var(--dsw-alias-brand-primary);white-space:nowrap}
.smc-pending-to.is-off{color:var(--dsw-alias-label-secondary)}
.smc-iso-released{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:7px 10px;border:1px solid var(--dsw-alias-brand-primary);border-radius:8px;background:color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent);font-size:12px;color:var(--dsw-alias-label-primary)}
.smc-iso-exempt{margin:0;padding:7px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-secondary)}
.smc-iso-legend{margin:0 0 8px;font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-secondary);max-width:82ch}
.smc-iso-more{margin-top:2px;border-top:1px solid var(--dsw-alias-border-l1)}
.smc-iso-catlist{display:flex;flex-direction:column;gap:4px;margin:6px 0 4px;max-height:260px;overflow:auto}
.smc-iso-catrow{display:flex;gap:10px;font-size:11.5px;line-height:1.6}
.smc-iso-catname{flex:0 0 12em;color:var(--dsw-alias-label-secondary)}
.smc-iso-catskills{flex:1;min-width:0;color:var(--dsw-alias-label-primary);word-break:break-word}
.smc-iso-more summary{display:flex;align-items:center;gap:6px;padding:7px 8px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);border-radius:6px}
.smc-iso-more p{margin:4px 0 6px;max-width:88ch}
.smc-iso-reset{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0 8px}
.smc-iso-reset-hint{font-size:11px}
/* 矩阵 */
.smc-mx-wrap{overflow:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;max-height:calc(100vh - 340px)}
.smc-mx{border-collapse:separate;border-spacing:0;width:100%;font-size:12px;table-layout:fixed}
.smc-mx th,.smc-mx td{border-bottom:1px solid var(--dsw-alias-border-l1);padding:0;text-align:center;white-space:nowrap}
.smc-mx thead th{position:sticky;top:0;z-index:2;background:var(--dsw-alias-bg-layer-2);height:36px;vertical-align:middle}
.smc-mx tbody tr:last-child th,.smc-mx tbody tr:last-child td{border-bottom:0}
.smc-mx .smc-mx-proj{position:sticky;left:0;z-index:1;background:var(--dsw-alias-bg-layer-1);text-align:left;width:9.5em;min-width:9.5em;border-right:1px solid var(--dsw-alias-border-l1);padding:0 8px;height:34px}
.smc-mx thead .smc-mx-proj{z-index:3}
.smc-mx-th{font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.smc-mx-chars{width:3.2em;font-size:10px;color:var(--dsw-alias-label-secondary)}
.smc-mx-namerow{display:flex;align-items:center;gap:5px;min-width:0}
.smc-mx-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.smc-mx-thin{flex:0 0 auto;font-size:9px;font-weight:400;color:var(--dsw-alias-state-warn-primary);border:1px solid currentColor;border-radius:3px;padding:0 2px;line-height:1.4}
.smc-mx-col{padding:0;width:64px}
.smc-mx-col.is-on{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-2))}
.smc-mx-colbtn{border:0;background:transparent;color:inherit;font:inherit;font-size:10.5px;font-weight:600;width:100%;height:36px;padding:0 2px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;line-height:1.25}
.smc-mx-collabel{display:block}
.smc-mx-colcount{display:block;font-size:9.5px;font-weight:400;color:var(--dsw-alias-label-secondary)}
.smc-mx-colbtn:hover{color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-1)}
.smc-mx-cell.is-on{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, transparent)}
.smc-mx-col.is-exempt,.smc-mx-cell.is-exempt{background:var(--dsw-alias-bg-layer-2)}
.smc-mx-col.is-exempt .smc-mx-collabel,.smc-mx-col.is-exempt .smc-mx-colcount{opacity:.6}
.smc-mx-col.is-exempt .smc-mx-colbtn{cursor:default}
.smc-mx-always{font-size:12px;font-weight:700;color:var(--dsw-alias-brand-primary);opacity:.5}
.smc-mx-cell.is-fallback .smc-mx-box{box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, transparent)}
.smc-mx-box{display:flex;align-items:center;justify-content:center;gap:2px;width:100%;height:34px;padding:0 4px;cursor:pointer}
.smc-mx-box input{width:14px;height:14px;margin:0;cursor:pointer;accent-color:var(--dsw-alias-brand-primary)}
.smc-mx-pct{font-size:10px;color:var(--dsw-alias-label-secondary);text-align:right;font-variant-numeric:tabular-nums;width:2.4em;flex:0 0 auto}
.smc-mx-pct.is-on{color:var(--dsw-alias-brand-primary)}
.smc-mx-pct.is-strong{font-weight:650}
.smc-mx-tools{display:flex;gap:2px;margin-top:1px;opacity:0;transition:opacity .12s ease}
.smc-mx-proj:hover .smc-mx-tools,.smc-mx-proj:focus-within .smc-mx-tools{opacity:1}
.smc-mx-tool{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:10px;padding:0 3px;border-radius:3px;cursor:pointer}
.smc-mx-tool:hover{color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}
.smc-mx-rename{width:8em;font:inherit;font-size:11px;padding:1px 4px;border:1px solid var(--dsw-alias-brand-primary);border-radius:4px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}
.smc-mx-splitcell{background:var(--dsw-alias-bg-layer-2)}
.smc-mx-split{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 10px;font-size:11px;color:var(--dsw-alias-label-secondary);text-align:left}
.smc-mx-split .smc-btn{height:24px;font-size:11px}
.smc-skill-listhead .smc-input{flex:1;min-width:0;height:28px}


`

    /**
     * Every field the page reads, with a value that cannot throw.
     *
     * The snapshot is an external response: a scan that has not finished, a
     * degraded host, or a failed request can all hand back a shape with fields
     * missing. Reading `data.categories.length` on such an object throws, and one
     * throw during render unmounts the whole panel — which the user sees as
     * "clicked 技能中心, back at the chat in a second". So normalise once, here.
     */
    function normalizeSnapshot(raw) {
      if (!raw || typeof raw !== 'object') return null
      const skills = Array.isArray(raw.skills) ? raw.skills.filter((x) => x && typeof x.name === 'string') : []
      return {
        ...raw,
        skills,
        total: Number.isFinite(raw.total) ? raw.total : skills.length,
        categories: Array.isArray(raw.categories) ? raw.categories.filter((c) => c && c.id) : [],
        newCount: Number.isFinite(raw.newCount) ? raw.newCount : 0,
        usageMeta: raw.usageMeta && typeof raw.usageMeta === 'object' ? raw.usageMeta : { scannedAt: 0, files: 0 },
        contextTokens: Number.isFinite(raw.contextTokens) ? raw.contextTokens : 0,
        contextTokensBare: Number.isFinite(raw.contextTokensBare) ? raw.contextTokensBare : 0,
        packs: Array.isArray(raw.packs) ? raw.packs : [],
      }
    }

    /**
     * One throw must not take the panel down with it.
     *
     * React unmounts the whole tree when a render throws, and the host then has no
     * panel content to show — the user experiences that as "clicked 技能中心, back at
     * the chat a second later". This wrapper renders the current view inside a
     * try/catch and, if it throws, keeps the failure inside the panel: what went
     * wrong, the browser's own wording, and a retry button.
     *
     * Deliberately not a class-based error boundary: the host's React may be a
     * partial object that does not export Component, and a boundary that itself
     * cannot be constructed would be worse than none.
     */
    function PanelBoundary(props) {
      const [failure, setFailure] = useState(null)
      const [revision, setRevision] = useState(0)
      const shown = useRef(null)

      // 渲染期不能 setState：一旦在 render 里抛错又 set，就会进入
      // 「抛错 → setState → 重渲染 → 再抛错」的死循环，宿主最终把面板丢掉，
      // 用户看到的就是「进技能中心一秒后弹回会话」。所以错误只先记在 ref 里。
      let view = null
      let thrown = null
      try {
        if (!failure) view = typeof props.render === 'function' ? props.render() : props.children
      } catch (e) {
        thrown = e
      }
      if (thrown && shown.current !== thrown) {
        shown.current = thrown
        try { console.error('[skill-center] 面板渲染出错', thrown) } catch {}
        reportClientError('render', thrown)
      }
      const text = failure || (thrown && (thrown.message || String(thrown)))

      useEffect(() => {
        if (thrown && !failure) setFailure(thrown.message || String(thrown))
      })

      if (!text) return h(Fragment, { key: 'r' + revision }, view)
      return h('div', { className: 'smc-root' },
        h('style', null, CSS),
        h('div', { className: 'smc-panel-error', role: 'alert' },
          h('h2', { className: 'smc-panel-error-title' }, '这块没能画出来'),
          h('p', { className: 'smc-panel-error-text' },
            '技能中心的这个视图出错退出，其它功能不受影响。下面是浏览器给出的原文：'),
          h('pre', { className: 'smc-panel-error-detail' }, text),
          h('button', {
            type: 'button', className: 'smc-btn smc-btn--primary',
            onClick: () => { shown.current = null; setFailure(null); setRevision((n) => n + 1) },
          }, '重试')))
    }

    function App(props) {
      // 范围选择器：默认「全部」＝不限定工作区，与管理全库的定位一致；选了某个项目才按
      // 它的目录取快照，这样顶栏数字与「/」菜单用的是同一份隔离判定。
      const [scopeCwd, setScopeCwd] = useState('')
      const { data, error, loading, reload } = useCenterData(scopeCwd)
      const [tab, setTab] = useState('overview')
      const [targets, setTargets] = useState([])
      useEffect(() => {
        let alive = true
        api.isolation()
          .then((r) => { if (alive) setTargets((r && r.targets) || []) })
          .catch(() => {})
        return () => { alive = false }
      }, [])
      const [detailName, setDetailName] = useState(null)
      const [busyName, setBusyName] = useState('')
      const [masterBusy, setMasterBusy] = useState('')
      const [toast, setToast] = useState(null)
      const toastTimer = useRef(null)

      useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current) }, [])
      const say = useCallback((text, tone) => {
        setToast({ text, tone: tone || 'ok' })
        if (toastTimer.current) clearTimeout(toastTimer.current)
        toastTimer.current = setTimeout(() => setToast(null), 3200)
      }, [])

      // One branch for "no data yet": loading and failure differ only in wording,
      // and two early returns made the first paint hop between two shapes.
      if (!data) {
        return h('div', { className: 'smc-root' },
          h('style', null, CSS),
          loading
            ? h('div', { className: 'smc-empty' }, '技能中心加载中…')
            : h('div', null,
              h('div', { className: 'smc-banner smc-banner--warn' }, '加载失败：' + (error || '未知错误')),
              h('button', { className: 'smc-btn', onClick: () => reload(false) }, '重试')))
      }

      const detailSkill = detailName ? data.skills.find((s) => s.name === detailName) : null

      // A snapshot can outlive the files it describes (a skill-pack update rewrites
      // every SKILL.md). Writing with a stale mtime answers CONFLICT, which used to
      // look like a dead switch. Refresh once, then retry without the stale guard.
      const onSetTier = async (skill, tier) => {
        setBusyName(skill.name)
        try {
          const r = await api.setTier(skill.name, tier)
          if (!r || r.ok === false) { say((r && (r.message || r.error)) || '切换失败', 'error'); return }
          const meta = TIERS_UI.find((t) => t.key === tier) || { label: tier }
          say('已设为「' + meta.label + '」：' + skill.name)
          await reload(true)
        } catch (e) { say(e.message || String(e), 'error') } finally { setBusyName('') }
      }


      const onAdopt = async (skill) => {
        setBusyName(skill.name)
        try {
          const r = await api.adoptSkill(skill.name)
          if (!r || r.ok === false) { say((r && (r.message || r.error)) || '收归失败', 'error'); return }
          say('已收归自有目录：' + skill.name + '，现在可以按项目设置了')
          await reload(true)
        } catch (e) { say(e.message || String(e), 'error') } finally { setBusyName('') }
      }

      const onUpdateSkill = async (name) => {
        try {
          const r = await api.updateSkill(name)
          if (!r || r.ok === false) { say((r && (r.message || r.error)) || '更新失败', 'error'); return r }
          say('已更新技能：' + name)
          await reload(true)
          return r
        } catch (e) { say(e.message || String(e), 'error'); return { ok: false } }
      }

      const onDeleteSkill = async (skill) => {
        try {
          const r = await api.deleteSkill(skill.name)
          if (!r.ok) { say(r.message || '删除失败', 'error'); return r }
          say('已将 ' + skill.name + ' 移入技能中心回收站')
          setDetailName(null)
          await reload(true)
          return r
        } catch (e) { say(e.message || String(e), 'error'); return { ok: false, message: String(e) } }
      }

      const onMaster = async (target, value) => {
        if (busyName || masterBusy) return
        const key = target.functionCategoryId || target.leafKey || target.level1Id
        setMasterBusy(key)
        try {
          const r = await api.categoryMaster(target, value)
          if (r?.ok) {
            const failed = r.skipped?.length ? ' · 未修改 ' + r.skipped.length + ' 个（只读或写入失败）' : ''
            say('已将 ' + r.changed.length + ' 个可写技能设为' + (value ? '允许' : '不允许') + '模型调用' + failed)
          } else say(r?.error || '总开关失败', 'error')
          await reload(false)
        } catch (e) { say(e.message || String(e), 'error') } finally { setMasterBusy('') }
      }

      return h('div', { className: 'smc-root' },
        h('style', null, CSS),
        h('header', { className: 'smc-header' },
          h('div', { className: 'smc-title-row' },
            h('div', null,
              h('h1', { className: 'smc-title' }, '技能中心'),
              h('div', { className: 'smc-sub' }, '已发现 ' + data.total + ' 个技能 · ' + data.categories.length + ' 个分类 · 更新 ' + fmtTime(data.generatedAt) + (error ? ' · ' + error : ''))
            ),
          ),
          h('div', { className: 'smc-tabs', role: 'tablist' },
            [['overview', '技能清单'], ['isolation', '配置隔离'], ['market', '安装与回收']].map(([t, label]) => h('button', {
              key: t, type: 'button', role: 'tab', 'aria-selected': tab === t,
              className: 'smc-tab' + (tab === t ? ' smc-tab--active' : ''),
              onClick: () => setTab(t),
            }, label))
          )
        ),
        tab === 'overview' ? h(OverviewTab, {
          data, busyName, masterBusy,
          onOpen: setDetailName, onSetTier, onAdopt, onMaster, say, onReload: () => reload(true),
          targets, scopeCwd, onScope: setScopeCwd,
        }) : null,
        tab === 'market' ? h(MarketTab, { say, reload, packs: data.packs || [] }) : null,
        tab === 'isolation' ? h(IsolationPage, { say, reload }) : null,
        detailSkill ? h(DetailDrawer, { skill: detailSkill, categories: data.categories, onClose: () => setDetailName(null), onSetTier, onDeleteSkill, onUpdateSkill, say, onReload: () => reload(true) }) : null,
        toast ? h('div', { className: 'smc-toast' + (toast.tone === 'error' ? ' smc-toast--error' : ''), role: toast.tone === 'error' ? 'alert' : 'status', 'aria-live': toast.tone === 'error' ? 'assertive' : 'polite' }, toast.text) : null
      )
    }

    let translate = null
    const ZH = {
      'entry.label': '技能中心',
    }
    function apply(ctx) {
      try { translate = ctx.locale.bind(NS) } catch {}
      try { ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: { 'entry.label': 'Skill Center' } }), 'skill-center: dictionaries') } catch {}
      const icon = (props) => h('svg', { width: props.size || 20, height: props.size || 20, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 2, y: 2, width: 9, height: 9, rx: 2, stroke: 'currentColor', strokeWidth: 1.5 }),
        h('rect', { x: 13, y: 2, width: 9, height: 9, rx: 2, stroke: 'currentColor', strokeWidth: 1.5 }),
        h('rect', { x: 2, y: 13, width: 9, height: 9, rx: 2, stroke: 'currentColor', strokeWidth: 1.5 }),
        h('path', { d: 'M16.5 13.5l1.8 3.6 3.7.5-2.7 2.6.7 3.7-3.5-1.9-3.5 1.9.7-3.7-2.7-2.6 3.7-.5z', stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round' })
      )
      // 主面板入口套一层边界：任何子视图抛错都留在面板内，不再整棵卸载导致弹回会话。
      const Page = () => h(PanelBoundary, { render: () => h(App, null) })
      // 挂载期与副作用期的错误不会被错误边界接住，这里兜一层并上报。
      // 注意 React 会自己捕获渲染/副作用里的异常，只通过 console.error 打印后卸载，
      // 不会触发 window.onerror——所以 print 也要接，否则「进不去」永远没有痕迹。
      try {
        window.addEventListener('error', (e) => reportClientError('window.error', e.error || e.message))
        window.addEventListener('unhandledrejection', (e) => reportClientError('unhandledrejection', e.reason))
        const originalError = console.error
        console.error = function patchedConsoleError(...args) {
          try {
            const text = args.map((a) => (a && a.stack) ? a.stack : String(a)).join(' ')
            if (/skill-center|hooks?|Maximum update|Cannot read|is not a function|undefined/i.test(text)
              && !/skill-center\] (面板渲染出错|上报)/.test(text)) {
              reportClientError('console.error', text)
            }
          } catch {}
          return originalError.apply(console, args)
        }
      } catch {}

      const disposers = []
      try {
        // The sidebar entry id is the layout's main-panel key. Using a different
        // value for either one leaves a visible button that selects an empty panel.
        const PANEL_ID = 'skill-center'
        disposers.push(ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 35,
          label: () => (translate ? translate('entry.label') : '技能中心'),
        }, icon)))
        disposers.push(ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: PANEL_ID,
        }, Page)))
      } catch (e) { console.warn('[skill-center] slot registration failed', e) }
      ctx.effect(() => () => { for (const d of disposers) { try { d() } catch {} } }, 'skill-center: slots')
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
