/**
 * Launch the open-pstack update as a real background DSH agent session.
 * The agent runs the deterministic prepare/apply scripts in pluginDir and
 * performs the DSH-adaptation review in the staged copy before applying.
 */

import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { DEFAULT_CATEGORIES } from './categories.js'

function nowIso() { return new Date().toISOString() }

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)) }

export function buildOpenPstackPrompt({ pluginDir, dataDir, pack }) {
  const script = path.join(pluginDir, 'scripts', 'openpstack-update.mjs')
  const updateDir = path.join(dataDir, 'open-pstack-update')
  const classificationFile = path.join(dataDir, 'classification-overrides.json')
  const functionGuide = DEFAULT_CATEGORIES
    .filter((c) => c.id !== 'other')
    .map((c) => '- ' + c.id + '（' + c.name + '）：' + (c.hint || ''))
    .join('\n')
  return [
    '你是技能中心启动的 open-pstack 后台更新 agent。请自主完成，不要向用户提问，不要修改本任务范围以外的文件。',
    '',
    '目标：把 open-pstack 技能包从当前版本 ' + pack.installedVersion + ' 更新到 npm 最新版本。',
    '',
    '技能中心现在有两种索引，更新时必须保持一致：',
    'A. 来源层级索引（自动计算，不要手工修改）：第一层固定为「官方宿主 / 第三方插件 / open-pstack 技能包 / 本地其他来源 / 手动安装」，第二层按功能或用途细分；其中 open-pstack 技能包固定分为「基础原则」（principle-*）和「工作流」，这两类下面再按下方功能场景索引细分为第三层。',
    'B. 功能场景索引（单层、更详细，用于让用户快速了解技能能做什么）：已有分类如下：',
    functionGuide,
    '',
    '硬性规则：',
    '1. 永不安装、更新或删除 make-bot-ui。',
    '2. 其他受管技能完全跟随 npm:open-pstack 包的增减与内容变化。',
    '3. 不得直接编辑本地 ~/.agents/skills，也不得修改技能中心插件源码；只允许修改暂存目录、写入本流程的 adaptation.json 与 classification-overrides.json，并运行本流程脚本。',
    '4. 暂存区的 SKILL.md 已合并本地中文 description 和当前调用开关；不要改回英文，也不要改动调用开关状态。',
    '5. 删除由 apply 脚本移入系统废纸篓，不要自行 rm。',
    '6. 不要新建功能分类，也不要修改来源层级；新增技能必须归入上面已有的一个功能场景。',
    '',
    '执行步骤：',
    '1. 运行：node ' + JSON.stringify(script) + ' prepare',
    '   然后读取：' + JSON.stringify(path.join(updateDir, 'plan.json')),
    '   - 若 noop=true：直接结束并汇报“已是最新版本”。',
    '   - 若 conflicts 非空：不要运行 apply；结束并汇报冲突列表。',
    '2. 检查 plan.added、plan.changed、plan.removed 与 plan.descriptionUpstreamChanged，以及暂存目录：' +
      JSON.stringify(path.join(updateDir, 'staging')),
    '   先做功能速览与分类补全：',
    '   - 对每个 plan.added 的新技能：把 staging 中 SKILL.md 的 description 写成简洁、准确的中文，直白说明“功能是什么 + 什么时候用”，便于在管理中心抽屉的「功能速览」中一眼读懂；英文 description 不能直接留给用户；',
    '   - 对 plan.descriptionUpstreamChanged 列出的技能：复核 staging 中保留的中文简介是否仍准确，必要时改写；',
    '   - 为每个新增技能，或简介变更后原分类不再合适的技能，在 ' + JSON.stringify(classificationFile) + ' 里写入 / 合并映射：{"技能名":"已有功能分类 id"}；如果分类仍合适就不要重复写；若确实没有合适分类，选最接近的一个，并在 adaptation.json 的 summary 中标记待人工复核。',
    '   再做 DSH 适配审查：',
    '   - 核对 poteto-mode/SKILL.md 与 references/dsh-tools.md 的引用、DeepSeek Harness 工具映射和各技能运行时说明；',
    '   - 若上游变更引入了仅适用于 Claude/Cursor 的工具假设或失效引用，只在 staging 中做最小修正；若上游已自带 DSH 适配，则不改文件并如实记录；',
    '   - 不要改动 staging 以外的文件，也不要安装额外依赖。',
    '3. 把适配审查结果写到：' + JSON.stringify(path.join(updateDir, 'adaptation.json')) + '，必须是 JSON：',
    '   {"reviewed":true,"summary":"一句话说明审查结论和所做修改","editedFiles":["staging/<skill>/<file>"]}',
    '4. 运行：node ' + JSON.stringify(script) + ' apply',
    '   该脚本会原子替换本地受管技能、把 npm 中已删除的技能移入系统废纸篓，并更新技能中心来源状态。',
    '5. 运行：node ' + JSON.stringify(script) + ' status，最后简要汇报版本变化、新增/更新/删除数量、新增技能的中文功能简介与功能分类、DSH 适配结论和任何失败。',
  ].join('\n')
}

export function getSessionController(ctx) {
  try {
    if (typeof ctx.get === 'function') {
      const sc = ctx.get('sessionController', false)
      if (sc) return sc
    }
  } catch {}
  return ctx.sessionController
}

export function getAgentsService(ctx) {
  try {
    if (typeof ctx.get === 'function') {
      const a = ctx.get('agents', false)
      if (a) return a
    }
  } catch {}
  return ctx.agents
}

export async function startOpenPstackAgent(ctx, { pluginDir, dataDir, packStore, cwd }) {
  const sc = getSessionController(ctx)
  if (!sc || typeof sc.create !== 'function' || typeof sc.prompt !== 'function') {
    throw new Error('后台 agent 不可用：DSH sessionController 服务不可用')
  }
  const pack = packStore.getPack()
  if (!pack) throw new Error('open-pstack 来源记录不存在')
  let workspaceId
  try {
    const registry = typeof ctx.get === 'function' ? ctx.get('workspaceRegistry', false) : ctx.workspaceRegistry
    if (registry && typeof registry.resolveByPath === 'function' && cwd) {
      const workspace = await registry.resolveByPath(cwd)
      if (workspace?.id) workspaceId = workspace.id
    }
  } catch {}
  let created
  try {
    created = workspaceId ? await sc.create({ workspaceId }) : await sc.create({ cwd })
  } catch (firstError) {
    if (!workspaceId) throw firstError
    created = await sc.create({ cwd })
  }
  const sessionId = created?.sessionId
  if (!sessionId) throw new Error('后台更新 agent 创建失败：未返回 sessionId')
  const prompt = buildOpenPstackPrompt({ pluginDir, dataDir, pack })
  const startedAt = nowIso()
  packStore.patchUpdate({
    status: 'starting',
    message: '后台更新 agent 已启动，准备检查 npm:' + pack.packageName + '…',
    sessionId,
    startedAt,
    finishedAt: null,
    added: null,
    changed: null,
    removed: null,
    appliedSkills: null,
  })
  const requestId = 'smc-openpstack-' + randomUUID()
  try {
    await sc.prompt(
      {
        sessionId,
        requestId,
        mode: 'queue',
        content: [{ type: 'text', text: prompt }],
      },
      AbortSignal.timeout(30000),
    )
  } catch (error) {
    packStore.patchUpdate({
      status: 'failed',
      message: '向后台更新 agent 投递任务失败：' + (error?.message || String(error)),
      finishedAt: nowIso(),
    })
    throw error
  }
  return { sessionId, requestId }
}

/**
 * Wait until the background session is idle. Returns false when the session is
 * not observable in this host (e.g. after an app restart).
 */
export async function waitForUpdateAgent(ctx, sessionId, { waitForSpawnMs = 5000 } = {}) {
  const agents = getAgentsService(ctx)
  if (!agents || typeof agents.get !== 'function') return false
  let agent
  const deadline = Date.now() + waitForSpawnMs
  while (Date.now() < deadline) {
    agent = agents.get(sessionId)
    if (agent) break
    await sleep(100)
  }
  if (!agent) return false
  if (typeof agent.whenIdle === 'function') await agent.whenIdle()
  return true
}
