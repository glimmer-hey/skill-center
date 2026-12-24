window.__ModuleLoader__.load({
  id: '@glimmer-hey/skill-center',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useMemo, useRef, useCallback, Fragment } = React

    const NS = 'skill-center'
    const API = 'api/skill-center/'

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
      snapshot: () => apiCall('snapshot'),
      detail: (name) => apiCall('detail', { params: { name } }),
      setTier: (name, tier) => apiCall('set-tier', { method: 'POST', body: { name, tier } }),
      setScope: (name, mode, roots) => apiCall('set-scope', { method: 'POST', body: { name, mode, roots } }),
      setScopeBatch: (names, mode, roots) => apiCall('set-scope-batch', { method: 'POST', body: { names, mode, roots } }),
      setScopeAt: (names, root, visible) => apiCall('set-scope-at', { method: 'POST', body: { names, root, visible } }),
      isolation: () => apiCall('isolation'),
      usageScan: () => apiCall('usage-scan', { method: 'POST', body: {} }),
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



    function useCenterData() {
      const [data, setData] = useState(null)
      const [error, setError] = useState('')
      const [loading, setLoading] = useState(true)
      const alive = useRef(true)
      const pending = useRef(null)
      const queued = useRef(false)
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
            const d = await api.snapshot()
            fresh = d
            if (alive.current) { setData(d); setError('') }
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
      }, [reload])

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
      return h('div', {
        className: 'smc-kpi' + (props.children ? ' smc-kpi--action' : ''),
        title: props.title || undefined,
      },
        h('div', { className: 'smc-kpi-main' },
          h('div', { className: 'smc-kpi-value' },
            String(props.value),
            props.unit ? h('span', { className: 'smc-kpi-unit' }, props.unit) : null),
          h('div', { className: 'smc-kpi-label' }, props.label)),
        props.children ? h('div', { className: 'smc-kpi-side' }, props.children) : null)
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
      const pick = props.pick || null
      const tag = props.tag || null
      return h('article', {
        className: 'smc-card' + (s.isNew ? ' smc-card--new' : '') + (busy ? ' smc-card--busy' : '')
          + (pick && pick.checked ? ' smc-card--picked' : ''),
        tabIndex: 0,
        'aria-label': '技能 ' + s.name,
        onClick: () => props.onOpen(s.name),
        onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); props.onOpen(s.name) } },
      },
        h('div', { className: 'smc-card-top' },
          h('div', { className: 'smc-name-row' },
            pick
              ? h('span', { className: 'smc-pick', onClick: (e) => e.stopPropagation() },
                h('input', {
                  type: 'checkbox', checked: pick.checked,
                  'aria-label': '选择技能 ' + s.name + ' 用于批量分配',
                  onChange: () => pick.onToggle(s.name),
                }))
              : null,
            h('h3', { className: 'smc-name', title: s.name }, s.name),
            s.isNew ? h(Badge, { tone: 'new' }, '新') : null,
            tag ? h('span', { className: 'smc-scope-chip smc-scope-chip--' + tag.tone, title: '可见范围来源：' + tag.text }, tag.text) : null,
            h('span', { className: 'smc-source', title: '来源：' + (s.source || '') }, s.sourceLabel || s.source),
            s.install ? h('span', {
              className: 'smc-install-chip smc-install-chip--' + (s.install.kind || 'other'),
              title: '安装来源：' + installLabel(s.install) + (s.install.installedAt ? '（' + fmtDate(s.install.installedAt) + ' 安装）' : ''),
            }, installLabel(s.install)) : null,
            s.categoryName ? h('span', { className: 'smc-cat-chip', title: s.categoryHint || '功能场景索引' }, s.categoryName) : null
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
          h('p', { className: 'smc-when', title: s.whenToUse || '' }, s.whenToUse ? '适用：' + s.whenToUse : ''),
          update.updateLabel ? h('p', { className: 'smc-update-line', title: update.updateNote || '' }, '更新：' + update.updateLabel) : null
        ),
        // Two lines, by what a reader actually asks: where it comes from, then
        // what it costs. Provider, writability and the exact file size are
        // technical attributes — they live in the drawer, not on the card.
        h('div', { className: 'smc-card-meta' },
          h('div', { className: 'smc-attrs' },
            s.sourceGroup || s.usage
              ? h('div', { className: 'smc-attr-row' },
                s.sourceGroup ? h('span', { className: 'smc-attr' }, '归属 ' + s.sourceGroup.level1Name + ' › ' + s.sourceGroup.level2Name) : null,
                s.usage ? h('span', { className: 'smc-attr smc-attr--usage', title: '统计自宿主会话日志，点统计调用刷新' }, fmtUsage(s.usage)) : null
              )
              : null,
            h('div', { className: 'smc-attr-row' },
              h('span', { className: 'smc-attr' }, '简介 ' + s.charCount + ' 字'),
              h('span', { className: 'smc-attr' }, typeof s.tokenEstimate === 'number' ? '≈' + s.tokenEstimate + ' token' : '无本地正文')
            )
          ),
          h('span', { className: 'smc-card-more' }, '详情 ›')
        )
      )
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

    /**
     * Isolation is offered at two levels: the project (nearest `.git` above the
     * workspace) and the individual workspaces inside it. The panel keeps them
     * as one flat list of rows with a depth, so both the picker and the drawer
     * read the same structure.
     */
    function isolationRows(targets) {
      const rows = []
      for (const unit of Array.isArray(targets) ? targets : []) {
        if (!unit || typeof unit.root !== 'string' || !unit.root) continue
        rows.push({ root: unit.root, label: unit.name || shortRoot(unit.root), depth: 0, kind: 'project' })
        if (unit.selfOnly === true) continue
        for (const ws of Array.isArray(unit.workspaces) ? unit.workspaces : []) {
          if (!ws || ws === unit.root) continue
          rows.push({ root: ws, label: shortRoot(ws), depth: 1, kind: 'workspace' })
        }
      }
      return rows
    }

    /**
     * Does one project root see this skill? Mirrors the provider's rule so the
     * list and the batch bar agree with what a session actually gets.
     */
    function scopeSeesAt(scope, root) {
      if (!scope || scope.mode === 'global') return true
      const listed = (scope.roots || []).includes(root)
      return scope.mode === 'scoped' ? listed : !listed
    }

    /** Where a skill's visibility comes from, for the tag on each card. */
    function scopeTagAt(scope, root) {
      if (!scope || scope.mode === 'global') return { text: '全局', tone: 'global' }
      const listed = (scope.roots || []).includes(root)
      if (scope.mode === 'scoped') return listed ? { text: '仅此', tone: 'only' } : { text: '别处', tone: 'off' }
      return listed ? { text: '已排除', tone: 'off' } : { text: '除此外', tone: 'global' }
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
        loadTargets()
        return () => { alive = false }
      }, [s.name])

      // Visibility scope: a global skill is listed in every workspace; a scoped
      // one only under the workspaces picked here. Enforced by the provider, so
      // nothing is copied or linked on disk.
      const [targets, setTargets] = useState(null)
      const [scopeBusy, setScopeBusy] = useState(false)
      const loadTargets = () => api.isolation()
        .then((r) => setTargets(Array.isArray(r.targets) ? r.targets : []))
        .catch(() => setTargets([]))
      const targetRows = useMemo(() => isolationRows(targets), [targets])
      const saveScope = async (mode, roots) => {
        setScopeBusy(true)
        try {
          const r = await api.setScope(s.name, mode, roots)
          if (!r || r.ok === false) { props.say((r && (r.error || r.message)) || '保存失败', 'error'); return }
          props.say(mode === 'global' ? '已设为所有工作区可见：' + s.name : '已限定到 ' + roots.length + ' 个工作区：' + s.name)
          await props.onReload()
        } catch (e) { props.say(e.message || String(e), 'error') } finally { setScopeBusy(false) }
      }
      // One checkbox list, three meanings. The mode decides whether the picked
      // workspaces are the only ones that see the skill or the only ones that
      // do not, so the same list answers both questions without a second picker.
      const scopeObj = s.scope || { mode: 'global', roots: [] }
      const pickedRoots = scopeObj.roots || []
      const toggleRoot = (root) => {
        const next = pickedRoots.includes(root) ? pickedRoots.filter((r) => r !== root) : [...pickedRoots, root]
        // Ticking the first box in "all workspaces" means "narrow it to these".
        const mode = scopeObj.mode === 'global' ? 'scoped' : scopeObj.mode
        saveScope(next.length ? mode : 'global', next)
      }
      const setScopeMode = (mode) => saveScope(mode, mode === 'global' ? [] : pickedRoots)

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
            s.tier !== null && s.tier !== undefined
              ? h('div', { className: 'smc-iso-panel' },
                h('div', { className: 'smc-iso-head' },
                  h('span', { className: 'smc-invocation-title' }, '可见范围'),
                h('span', { className: 'smc-muted' }, scopeObj.mode === 'global'
                  ? '所有工作区都能看到'
                  : scopeObj.mode === 'scoped'
                    ? '只在勾选的 ' + pickedRoots.length + ' 个工作区可见'
                    : '除勾选的 ' + pickedRoots.length + ' 个工作区外都可见')
                ),
                h('div', { className: 'smc-scope-actions', role: 'group', 'aria-label': '可见范围模式' },
                  h('button', {
                    type: 'button',
                    className: 'smc-btn' + (scopeObj.mode === 'global' ? ' smc-btn--active' : ''),
                    disabled: scopeBusy || scopeObj.mode === 'global',
                    onClick: () => setScopeMode('global'),
                  }, '所有工作区'),
                  h('button', {
                    type: 'button',
                    className: 'smc-btn' + (scopeObj.mode === 'scoped' ? ' smc-btn--active' : ''),
                    disabled: scopeBusy || pickedRoots.length === 0 || scopeObj.mode === 'scoped',
                    title: pickedRoots.length === 0 ? '先在上面勾选工作区' : '只有勾选的工作区能看到',
                    onClick: () => setScopeMode('scoped'),
                  }, '仅勾选的'),
                  h('button', {
                    type: 'button',
                    className: 'smc-btn' + (scopeObj.mode === 'except' ? ' smc-btn--active' : ''),
                    disabled: scopeBusy || pickedRoots.length === 0 || scopeObj.mode === 'except',
                    title: pickedRoots.length === 0 ? '先在上面勾选工作区' : '勾选的工作区看不到，其它都能看到',
                    onClick: () => setScopeMode('except'),
                  }, '除勾选的')
                ),
                targets === null
                  ? h('p', { className: 'smc-muted' }, '读取工作区…')
                  : targetRows.length === 0
                    ? h('p', { className: 'smc-muted' }, '没有可分配的项目。')
                    : h('div', { className: 'smc-iso-list' }, ...targetRows.map((row) => {
                      const on = pickedRoots.includes(row.root)
                      const shows = scopeSeesAt(scopeObj, row.root)
                      return h('label', {
                        key: row.root,
                        className: 'smc-iso-row smc-iso-row--pick' + (row.depth > 0 ? ' smc-iso-row--child' : ''),
                        title: row.root,
                      },
                        h('input', {
                          type: 'checkbox',
                          checked: on,
                          disabled: scopeBusy,
                          onChange: () => toggleRoot(row.root),
                        }),
                        h('span', { className: 'smc-iso-name' }, row.label),
                        row.depth === 0 ? h('span', { className: 'smc-iso-kind' }, '项目') : null,
                        on ? h('span', { className: 'smc-iso-tag' }, '已勾选') : null,
                        h('span', { className: 'smc-iso-tag' + (shows ? '' : ' smc-iso-tag--off') }, shows ? '可见' : '不可见')
                      )
                    }))
              )
              : null,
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
    function UsageNotes() {
      return h('details', { className: 'smc-notes' },
        h('summary', { className: 'smc-notes-summary' }, '使用说明：四个档位的区别、目录占用、可见范围与来源层级'),
        h('div', { className: 'smc-notes-body' },
          h('p', null, h('strong', null, '调用档位'), ' 一个下拉四档，存在插件自己的状态里，不会改写技能的 SKILL.md，所以只读来源也能单独切换。'),
          h('p', null, '开启：模型能自动调用，你也能在 / 菜单里点。只露名字：模型只看到名字、省上下文，你仍可点。只给用户：模型看不到，只有你手动点才加载。关闭：模型和你都不能用。'),
          h('p', null, '宿主自带的内置与运行时技能由别的 provider 提供，插件改不动它们，只显示真实生效状态并标为「宿主管理」。'),
          h('p', null, h('strong', null, '目录占用'), '：模型可调用的技能以「名称＋简介」挂在目录里，这部分上下文每轮都在付，统计条上的数字就是它；全改成「只露名字」只剩名称，差额就是可省的部分。加载正文的占用只在技能真被调用时才产生，卡片上另有一项。'),
          h('p', null, h('strong', null, '调用次数'), '：宿主不留调用台账，但它保留每一次会话的完整日志；点「统计调用」会扫描这些日志里的 skill 调用并汇总成每个技能的次数与最近使用时间。日志数量多，首次要分几批读完，之后只重读有变化的文件。'),
          h('p', null, h('strong', null, '可见范围'), '：默认全局可见；「仅勾选的」只在选中的工作区可见，「除勾选的」在选中的工作区隐藏、其它照旧。由 provider 在列目录时过滤，不复制文件、不放软链。顶栏「可见范围」切到某个工作区视角后，可以勾选多个技能一次性设置。'),
          h('p', null, h('strong', null, '来源层级'), '：官方宿主与第三方插件由宿主提供，只读；open-pstack 技能包随插件版本更新；本地其他来源是你自己的技能，其中「项目专属」来自当前工作区的 .agents/skills，只对本项目可见。'),
          h('p', { className: 'smc-muted' }, '档位与可见范围的改动即时生效，不需要重装技能，也不需要重新扫描。')
        )
      )
    }

    function OverviewTab(props) {
      const d = props.data
      const [scanBusy, setScanBusy] = useState(false)
      const [panel, setPanel] = useState(null)
      const [query, setQuery] = useState('')
      const [categoryFilter, setCategoryFilter] = useState('all')
      const [sourceFilter, setSourceFilter] = useState('all')
      const [scopeFilter, setScopeFilter] = useState('all')
      const [stateFilter, setStateFilter] = useState('all')

      // Workspace view. The list comes from the host, so a workspace that
      // carries no limit yet can still be picked and assigned.
      const [targets, setTargets] = useState([])
      const [picked, setPicked] = useState(() => new Set())
      const [onlyVisible, setOnlyVisible] = useState(false)
      const [batchBusy, setBatchBusy] = useState(false)
      const [usageBusy, setUsageBusy] = useState(false)
      const [usageProgress, setUsageProgress] = useState('')
      useEffect(() => {
        let alive = true
        api.isolation()
          .then((r) => {
            if (!alive) return
            setTargets(Array.isArray(r && r.targets) ? r.targets : [])
          })
          .catch(() => {})
        return () => { alive = false }
      }, [])
      const viewRoot = scopeFilter.indexOf('root:') === 0 ? scopeFilter.slice(5) : ''
      useEffect(() => { setPicked(new Set()); setOnlyVisible(false) }, [scopeFilter])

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
      const onCount = cards.filter((s) => s.modelInvocable).length
      const offCount = d.total - onCount
      const limitedCount = cards.filter((s) => s.scope && s.scope.mode !== 'global').length
      const usageMeta = d.usageMeta || { scannedAt: 0, files: 0 }
      const usageTotal = cards.reduce((n, s) => n + ((s.usage && s.usage.count) || 0), 0)

      const sourceOptions = useMemo(() => {
        const map = new Map()
        for (const s of cards) if (!map.has(s.source)) map.set(s.source, s.sourceLabel || s.source)
        return [...map.entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'zh'))
      }, [cards])

      const unitGroups = useMemo(
        () => (Array.isArray(targets) ? targets : []).filter((t) => t && typeof t.root === 'string' && t.root),
        [targets]
      )
      // 视角标签：选中的是项目根就显示项目名，选中的是子目录就显示目录名
      const viewLabel = useMemo(() => {
        if (!viewRoot) return ''
        const unit = unitGroups.find((u) => u.root === viewRoot)
        return unit ? (unit.name || shortRoot(viewRoot)) : shortRoot(viewRoot)
      }, [viewRoot, unitGroups])

      const filtered = useMemo(() => cards.filter((s) => {
        if (!skillMatchesQuery(s, query)) return false
        if (categoryFilter !== 'all' && (s.categoryId || 'other') !== categoryFilter) return false
        if (sourceFilter !== 'all' && s.source !== sourceFilter) return false
        const scopeMode = s.scope ? s.scope.mode : 'global'
        if (scopeFilter === 'global' && scopeMode !== 'global') return false
        if (scopeFilter === 'scoped' && scopeMode === 'global') return false
        // A workspace view lists both what that workspace sees and what it does
        // not: assigning only works if the hidden ones are visible here too.
        if (viewRoot && onlyVisible && !scopeSeesAt(s.scope, viewRoot)) return false
        if (stateFilter === 'on' && !s.modelInvocable) return false
        if (stateFilter === 'off' && s.modelInvocable) return false
        if (stateFilter === 'new' && !s.isNew) return false
        return true
      }), [cards, query, categoryFilter, sourceFilter, scopeFilter, stateFilter, viewRoot, onlyVisible])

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
          return { id, name: cat ? cat.name : '其他', hint: cat ? cat.hint : '', cards: list }
        }).sort((a, b) => {
          const ia = order.indexOf(a.id)
          const ib = order.indexOf(b.id)
          return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib)
        })
      }, [filtered, d.categories])

      const togglePick = (name) => setPicked((prev) => {
        const next = new Set(prev)
        if (next.has(name)) next.delete(name)
        else next.add(name)
        return next
      })
      const selectAllShown = () => setPicked(new Set(filtered.map((s) => s.name)))

      /**
       * Apply one of three intents to the selection. Two of them are plain
       * whole-list writes; the per-workspace one is answered by the server,
       * because only it knows which mode each skill can express the answer in.
       */
      const applyBatch = async (what) => {
        const names = [...picked]
        if (!names.length || batchBusy || !viewRoot) return
        setBatchBusy(true)
        try {
          if (what === 'global') {
            const r = await api.setScopeBatch(names, 'global')
            props.say?.('已恢复为所有工作区可见：' + ((r && r.changed) || names.length) + ' 个技能')
          } else {
            const r = await api.setScopeAt(names, viewRoot, what)
            const changed = (r && r.changed) || []
            const skipped = (r && r.skipped) || []
            let msg = (what ? '已设为在此工作区可见：' : '已设为在此工作区不可见：') + changed.length + ' 个'
            if (skipped.length) {
              msg += '；另有 ' + skipped.length + ' 个只在这一个工作区可见，隐藏后没有任何工作区能看到它，请改用调用档位「关闭」'
            }
            props.say?.(msg, skipped.length ? 'error' : 'ok')
          }
          setPicked(new Set())
          await props.onReload?.()
        } catch (e) { props.say?.(e.message || String(e), 'error') } finally { setBatchBusy(false) }
      }

      const anyFilter = !!(query || categoryFilter !== 'all' || sourceFilter !== 'all' || scopeFilter !== 'all' || stateFilter !== 'all')
      const resetFilters = () => {
        setQuery(''); setCategoryFilter('all'); setSourceFilter('all'); setScopeFilter('all'); setStateFilter('all')
      }

      return h('div', { className: 'smc-overview' },
        d.complete === false ? h('div', { className: 'smc-banner smc-banner--warn' }, '技能目录尚未完整，显示的可能是部分结果，稍后会自动重试。') : null,
        d.newCount > 0 ? h('div', { className: 'smc-banner smc-banner--new' },
          '新发现 ' + d.newCount + ' 个技能：' + cards.filter((s) => s.isNew).map((s) => s.name).join('、')) : null,
        h('div', { className: 'smc-topline' },
          h('div', { className: 'smc-kpis' },
            h(Kpi, { value: d.total, label: '技能总数' }),
            h(Kpi, { value: onCount, label: '模型可调用' }),
            h(Kpi, { value: offCount, label: '模型不可调用' }),
            h(Kpi, { value: limitedCount, label: '范围有限制' }),
            h(Kpi, {
              value: fmtTokens(d.contextTokens),
              unit: 'token',
              label: '目录占用',
              // The saving is reachable by switching tiers, so name it here
              // instead of making the user add the numbers up themselves.
              title: '模型可调用的技能都挂在一份目录里，名称加简介合计约占 ' + fmtTokens(d.contextTokens)
                + ' token。全部改成「只露名字」可降到约 ' + fmtTokens(d.contextTokensBare) + ' token。',
            })
          ),
          // 动作不是筛选：它们产出新技能或刷新数据，放统计右侧，与筛选栏分开。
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
          )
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
        h('div', { className: 'smc-toolbar', role: 'group', 'aria-label': '技能筛选' },
          h('input', {
            className: 'smc-input smc-toolbar-search', type: 'search',
            placeholder: '搜索名称 / 简介 / 适用场景', value: query,
            onChange: (e) => setQuery(e.target.value), 'aria-label': '搜索技能',
          }),
          h('label', { className: 'smc-filter' },
            h('span', { className: 'smc-filter-label' }, '分类'),
            h('select', { className: 'smc-select', value: categoryFilter, onChange: (e) => setCategoryFilter(e.target.value), 'aria-label': '按分类筛选' },
              h('option', { value: 'all' }, '全部分类'),
              (d.categories || []).map((c) => h('option', { key: c.id, value: c.id }, c.name)))
          ),
          h('label', { className: 'smc-filter' },
            h('span', { className: 'smc-filter-label' }, '来源'),
            h('select', { className: 'smc-select', value: sourceFilter, onChange: (e) => setSourceFilter(e.target.value), 'aria-label': '按来源筛选' },
              h('option', { value: 'all' }, '全部来源'),
              sourceOptions.map(([value, label]) => h('option', { key: value, value }, label)))
          ),
          h('label', { className: 'smc-filter' },
            h('span', { className: 'smc-filter-label' }, '可见范围'),
            h('select', { className: 'smc-select', value: scopeFilter, onChange: (e) => setScopeFilter(e.target.value), 'aria-label': '按可见范围筛选或切到工作区视角' },
              h('option', { value: 'all' }, '全部范围'),
              h('option', { value: 'global' }, '只看全局'),
              h('option', { value: 'scoped' }, '只看有限制'),
              unitGroups.length
                ? unitGroups.map((u) => h('optgroup', { key: u.root, label: u.name || shortRoot(u.root) },
                  h('option', { value: 'root:' + u.root }, '整个项目'),
                  u.selfOnly === true
                    ? null
                    : (Array.isArray(u.workspaces) ? u.workspaces : [])
                      .filter((ws) => ws && ws !== u.root)
                      .map((ws) => h('option', { key: ws, value: 'root:' + ws }, '└ ' + shortRoot(ws)))))
                : null)
          ),
          h('label', { className: 'smc-filter' },
            h('span', { className: 'smc-filter-label' }, '状态'),
            h('select', { className: 'smc-select', value: stateFilter, onChange: (e) => setStateFilter(e.target.value), 'aria-label': '按状态筛选' },
              h('option', { value: 'all' }, '全部状态'),
              h('option', { value: 'on' }, '模型可调用'),
              h('option', { value: 'off' }, '模型不可调用'),
              h('option', { value: 'new' }, '新发现'))
          ),
          anyFilter ? h('button', { type: 'button', className: 'smc-btn smc-btn--ghost', onClick: resetFilters }, '清空筛选') : null,
          h('span', { className: 'smc-toolbar-count' }, anyFilter ? '共 ' + filtered.length + ' / ' + d.total + ' 个' : '共 ' + d.total + ' 个')
        ),
        viewRoot
          ? h('div', { className: 'smc-batchbar', role: 'region', 'aria-label': '工作区批量分配' },
            h('div', { className: 'smc-batch-head' },
              h('span', { className: 'smc-batch-root', title: viewRoot }, '范围 · ' + viewLabel),
              h('span', { className: 'smc-batch-count' }, '已选 ' + picked.size + ' / 当前 ' + filtered.length + ' 个')
            ),
            h('div', { className: 'smc-batch-actions' },
              h('button', { type: 'button', className: 'smc-btn', disabled: batchBusy || filtered.length === 0, onClick: selectAllShown }, '全选当前'),
              h('button', { type: 'button', className: 'smc-btn', disabled: batchBusy || picked.size === 0, onClick: () => setPicked(new Set()) }, '清空选择'),
              h('span', { className: 'smc-batch-sep' }),
              h('button', { type: 'button', className: 'smc-btn smc-btn--primary', disabled: batchBusy || picked.size === 0, onClick: () => applyBatch(true) }, '在此可见'),
              h('button', { type: 'button', className: 'smc-btn', disabled: batchBusy || picked.size === 0, onClick: () => applyBatch(false) }, '在此不可见'),
              h('button', { type: 'button', className: 'smc-btn', disabled: batchBusy || picked.size === 0, onClick: () => applyBatch('global') }, '恢复全局'),
              h('label', { className: 'smc-batch-only' },
                h('input', { type: 'checkbox', checked: onlyVisible, onChange: (e) => setOnlyVisible(e.target.checked) }),
                ' 只看此处能看到的')
            )
          )
          : null,
        h(UsageNotes, null),
        h('main', { className: 'smc-content smc-content--single', id: 'smc-cat-all' },
          filtered.length === 0 ? h('div', { className: 'smc-empty' }, '没有匹配的技能。调整筛选或点「清空筛选」后再试。') : null,
          groups.map((g) => h('section', { key: g.id, className: 'smc-group', id: 'smc-cat-' + g.id },
            h('div', { className: 'smc-group-head' },
              h('h2', { className: 'smc-group-name', title: g.hint || '' }, g.name),
              h('span', { className: 'smc-count' }, g.cards.length + ' 个'),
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
                pick: viewRoot ? { checked: picked.has(s.name), onToggle: togglePick } : null,
                tag: viewRoot ? scopeTagAt(s.scope, viewRoot) : null,
                onOpen: props.onOpen, onSetTier: props.onSetTier,
              }),
            })
          ))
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

    // Categories are fully automatic now: this page only manages deletions.
    function ManageTab(props) {
      return h('div', { className: 'smc-manage' },
        h('section', { className: 'smc-manage-block', 'aria-label': '回收站' },
          h(TrashPanel, { say: props.say, onDone: props.reload })
        )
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
          : null
      )
    }

    const CSS = `
.smc-root{box-sizing:border-box;width:100%;height:100%;max-height:calc(100vh - 44px);overflow:hidden;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-size:13px;line-height:1.5;font-family:var(--dsw-font-family,inherit)}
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
.smc-topline{display:flex;align-items:stretch;gap:10px;margin:6px 0 10px}
.smc-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;flex:1 1 auto}
.smc-kpi{position:relative;display:flex;align-items:center;justify-content:center;gap:10px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:8px 6px;min-height:52px;box-sizing:border-box;text-align:center}
.smc-kpi-main{display:flex;flex-direction:column;gap:1px;min-width:0;align-items:center}
.smc-kpi-value{font-size:18px;line-height:1.2;font-weight:650;font-variant-numeric:tabular-nums}
.smc-kpi-unit{font-size:11px;font-weight:400;color:var(--dsw-alias-label-secondary);margin-left:2px}
.smc-kpi-label{font-size:11px;color:var(--dsw-alias-label-secondary);line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}

.smc-btn--mini{display:inline-flex;align-items:center;justify-content:center;align-self:flex-start;gap:4px;height:26px;padding:0 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:500;line-height:1;text-align:center;white-space:nowrap;cursor:pointer;transition:border-color .15s ease,color .15s ease,background .15s ease}
.smc-btn--mini:hover:not(:disabled){border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.smc-btn--mini:disabled{opacity:.5;cursor:default}
.smc-btn--mini:focus-visible{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.smc-pager{display:flex;align-items:center;gap:8px;padding:6px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);margin:8px 10px}
.smc-pager-info{font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.smc-body{display:grid;grid-template-columns:240px minmax(0,1fr);gap:12px;align-items:start}
.smc-field-label{font-size:12px;color:var(--dsw-alias-label-secondary);margin-top:6px}
.smc-input{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:6px;padding:5px 8px;font:inherit;min-width:0;max-width:100%}
.smc-textarea{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:6px;padding:6px 8px;font:inherit;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;min-height:130px;resize:vertical;min-width:0;max-width:100%}
.smc-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:stretch;flex:0 0 auto}
.smc-kpi--click{cursor:pointer;text-align:left;font:inherit;color:inherit;justify-content:center;animation:smc-breathe 3.2s ease-in-out infinite}
.smc-kpi--click.smc-kpi--value{justify-content:center;text-align:center}
.smc-kpi--click:hover{animation-play-state:paused;border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-1)}
.smc-kpi--click:disabled{opacity:.6;cursor:default;animation:none}
@keyframes smc-breathe{0%,100%{border-color:var(--dsw-alias-border-l1);box-shadow:0 0 0 0 color-mix(in srgb, var(--dsw-alias-brand-primary) 0%, transparent)}50%{border-color:color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-border-l1));box-shadow:0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent)}}
@media (prefers-reduced-motion: reduce){.smc-kpi--click{animation:none;min-width:78px;background:transparent;border-color:transparent}}
.smc-kpi-action-icon{font-size:20px;line-height:1;color:var(--dsw-alias-brand-primary);font-weight:600}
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
.smc-group-head .smc-group-name,.smc-source-child-name{flex:0 0 auto;white-space:nowrap}
.smc-source-child-title{min-width:0}
.smc-group-hint,.smc-source-child-hint{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.smc-group{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);overflow:hidden;scroll-margin-top:76px}
.smc-group-head{display:flex;align-items:center;gap:8px;padding:8px 12px;min-height:38px;flex-wrap:wrap;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2)}
.smc-group-hint{font-size:11px;color:var(--dsw-alias-label-secondary);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:360px}
.smc-group-name{font-size:14px;margin:0;font-weight:650}
.smc-count{font-size:12px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.smc-group-visual{display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden}
.smc-group-visual .smc-diagram-icon{width:18px;height:18px;flex:0 0 18px}
.smc-group-steps{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.smc-group-master{margin-left:auto;display:flex;align-items:center;gap:6px}
.smc-master-label{font-size:12px;color:var(--dsw-alias-label-secondary)}
.smc-master-status{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.smc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px;padding:10px;align-items:stretch}
.smc-source-children{display:flex;flex-direction:column;gap:10px;padding:10px}
.smc-source-child{padding:10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.smc-source-child-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;padding:0 2px}
.smc-source-child-title{display:flex;align-items:baseline;gap:8px;min-width:0;flex:1}
.smc-source-child-name{font-size:13px;margin:0;font-weight:650}
.smc-source-child-hint{font-size:11px;color:var(--dsw-alias-label-secondary);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.smc-source-child .smc-grid{padding:0}
.smc-card{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);padding:10px 12px;cursor:pointer;display:flex;flex-direction:column;gap:6px;min-width:0;height:100%}
.smc-card:hover{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2)}
.smc-card--new{border-left:3px solid var(--dsw-alias-brand-primary)}
.smc-card--busy{opacity:.65}
.smc-card-top{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}
.smc-name-row{display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0}
.smc-name{font-size:13px;font-weight:650;margin:0;overflow-wrap:anywhere;font-family:var(--dsw-font-family,inherit)}
.smc-source{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.smc-cat-chip{display:inline-block;font-size:10px;line-height:1.45;padding:0 5px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.smc-badge{display:inline-block;font-size:10px;line-height:1.4;padding:0 5px;border-radius:4px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.smc-desc{margin:0;color:var(--dsw-alias-label-primary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:12px}
.smc-card-text{display:flex;flex-direction:column;gap:2px;min-height:0}
.smc-card-meta{display:flex;align-items:flex-end;justify-content:space-between;gap:8px;margin-top:auto}
.smc-when{margin:0;color:var(--dsw-alias-label-secondary);font-size:11px;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;min-height:16px}
.smc-update-line{margin:0;color:var(--dsw-alias-label-secondary);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.smc-attrs{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;font-size:11px;color:var(--dsw-alias-label-secondary);margin-top:0}
.smc-attr-row{display:flex;flex-wrap:wrap;gap:0 8px;min-width:0}
.smc-attr{white-space:nowrap}
.smc-attr--usage{color:var(--dsw-alias-brand-primary)}
.smc-card-switch{display:inline-flex;align-items:center;gap:5px;flex-shrink:0}
.smc-switch-label{font-size:10px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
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
.smc-notes{margin:0 0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.smc-notes-summary{cursor:pointer;padding:6px 10px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.smc-notes-body{padding:2px 12px 10px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary)}
.smc-notes-body p{margin:4px 0}
.smc-notes-body strong{color:var(--dsw-alias-label-primary);font-weight:600}
.smc-banner--new{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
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
.smc-scope-actions{display:flex;gap:6px}
.smc-pick{display:inline-flex;align-items:center;flex:0 0 auto}
.smc-pick input{width:14px;height:14px;margin:0;cursor:pointer;accent-color:var(--dsw-alias-brand-primary)}
.smc-scope-chip{display:inline-block;font-size:10px;line-height:1.45;padding:0 5px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.smc-scope-chip--only{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.smc-scope-chip--off{border-style:dashed;opacity:.72}
.smc-card--picked{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 1px var(--dsw-alias-brand-primary) inset}
.smc-batchbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 12px;border:1px solid var(--dsw-alias-brand-primary);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
.smc-batch-head{display:flex;align-items:baseline;gap:8px;min-width:0}
.smc-batch-root{font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:22em}
.smc-batch-count{font-size:12px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.smc-batch-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-left:auto}
.smc-batch-sep{width:1px;height:16px;background:var(--dsw-alias-border-l2)}
.smc-batch-only{display:inline-flex;align-items:center;gap:4px;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.smc-iso-tag--off{border-style:dashed;opacity:.72}
.smc-btn--active{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.smc-iso-row--pick{cursor:pointer}
.smc-iso-row--child{padding-left:18px}
.smc-iso-kind{font-size:10px;line-height:1.4;color:var(--dsw-alias-brand-primary);border:1px solid currentColor;border-radius:4px;padding:0 4px}
.smc-toolbar{display:grid;grid-template-columns:minmax(160px,1fr) repeat(4,minmax(110px,152px)) auto;align-items:center;gap:8px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
.smc-toolbar-search{min-width:0;width:100%}
.smc-filter{display:flex;align-items:center;gap:4px;min-width:0}
/* 下拉的宽度交给格子：原生 select 会按最长选项撑开，「可见范围」里有完整工作区路径，一撑就换行 */
.smc-filter>.smc-select{flex:1 1 auto;width:0;min-width:0;text-overflow:ellipsis}
.smc-filter-label{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.smc-toolbar-count{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;justify-self:end}
.smc-content--single{display:block}
.smc-content--single .smc-group{margin-bottom:14px}
.smc-iso-panel{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:10px 12px;display:flex;flex-direction:column;gap:8px}
.smc-iso-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:space-between}
.smc-iso-list{max-height:220px;overflow:auto;display:flex;flex-direction:column;gap:4px}
.smc-iso-row{display:flex;align-items:center;gap:8px;font-size:12px}
.smc-iso-name{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary)}
.smc-iso-tag{font-size:10px;color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l2);border-radius:999px;padding:0 6px}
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
@media (max-width:1100px){.smc-market-sources{grid-template-columns:repeat(2,minmax(0,1fr))}}@media (max-width:1100px){.smc-body{grid-template-columns:1fr}.smc-rail{position:static}}
@media (max-width:820px){.smc-topline{flex-direction:column;align-items:stretch}}
@media (max-width:860px){.smc-toolbar{grid-template-columns:1fr 1fr}.smc-toolbar-search{grid-column:1/-1}.smc-toolbar-count{grid-column:1/-1}}
@media (max-width:600px){.smc-grid{grid-template-columns:1fr}.smc-title-row{flex-direction:column}.smc-actions{justify-content:flex-start}}
@media (prefers-reduced-motion:reduce){.smc-switch-knob{transition:none}}
`

    function App(props) {
      const { data, error, loading, reload } = useCenterData()
      const [tab, setTab] = useState('overview')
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

      if (loading && !data) return h('div', { className: 'smc-root' }, h('style', null, CSS), h('div', { className: 'smc-empty' }, '技能中心加载中…'))
      if (!data) return h('div', { className: 'smc-root' }, h('style', null, CSS), h('div', { className: 'smc-banner smc-banner--warn' }, '加载失败：' + (error || '未知错误')), h('button', { className: 'smc-btn', onClick: () => reload(false) }, '重试'))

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
            [['overview', '技能总览'], ['market', '技能市场'], ['manage', '技能管理']].map(([t, label]) => h('button', {
              key: t, type: 'button', role: 'tab', 'aria-selected': tab === t,
              className: 'smc-tab' + (tab === t ? ' smc-tab--active' : ''),
              onClick: () => setTab(t),
            }, label))
          )
        ),
        tab === 'overview' ? h(OverviewTab, {
          data, busyName, masterBusy,
          onOpen: setDetailName, onSetTier, onMaster, say, onReload: () => reload(true),
        }) : null,
        tab === 'market' ? h(MarketTab, { say, reload, packs: data.packs || [] }) : null,
        tab === 'manage' ? h(ManageTab, { data, reload, say }) : null,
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
      const Page = () => h(App, null)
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
