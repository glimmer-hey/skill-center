# 技能中心 · Skill Center

> DeepSeek Harness（DSH）本地可视化技能管理插件：安装后即得 69 个本地化 **open-pstack** 技能包；以来源层级 + 功能场景双索引管理你的主机技能，支持调用开关、功能速览抽屉、后台 agent 更新与技能市场。

[![Version](https://img.shields.io/badge/version-1.0.1-blue)](#) [![License: MIT](https://img.shields.io/badge/license-MIT-green)](#license) [![Tests](https://img.shields.io/badge/tests-node%3Atest-success)](#)

## 为什么选技能中心

- **内置 open-pstack 技能包，装完即用**：69 个本地化技能（24 条基础原则 + 45 个工作流，版本 `0.9.188`）随插件打包，首次启用自动安装到 `~/.agents/skills/`。其他工具也能直接使用同一套技能。
- **两套索引，一屏切换**：
  - **来源层级**：官方宿主 / 第三方插件 / **open-pstack 技能包** / 外部来源 / 其他；技能包下分 **基础原则** 与 **工作流**，再按功能场景细分。每级都有可用总开关（仅只读内置来源置灰）。
  - **功能场景**：19 个细分用途分类（需求与方案、原则设计/验证/精简、代码理解、代码质量、审查、测试验证、调试性能、Git PR、写作表达、进度恢复、记忆沉淀、工作流编排、技能导航、插件市场、办公文档、设计呈现、工具自动化）+「其他」兜底。只保留分类导航，不设分类总开关。
- **抽屉围绕“快速了解功能”优化**：顶部「适用功能」醒目卡片显示功能场景与范围，随后是功能示意图、调用方式（双向 / 仅模型 / 仅用户 / 已停用）与更新来源；技术属性与完整原文默认折叠，一键复制原文。
- **官方与第三方只展示宿主真实提供的技能**：不把普通用户文件伪装成官方或第三方来源；官方技能随宿主/官方插件更新，第三方插件技能跟随所属插件。
- **open-pstack 后台更新**：点按钮启动真实 DSH 后台 agent，从 npm 校验并下载最新 `open-pstack`，按 `DSH` 适配、保留中文简介与你的调用开关后再原子替换；删除项移入系统废纸篓。更新只作用于 open-pstack 受管技能，`make-bot-ui` 永久排除。
- **用户技能失效兜底**：若宿主升级或预设导致默认用户目录扫描被关闭，技能中心自动补充本地技能提供器，仍能看到并使用 `~/.agents/skills` 的用户技能。
- **更多**：搜索/筛选、来源层级总开关、技能卡片内联示意图、新技能发现、技能市场（ntd-resource）搜索与安装、分类管理。

## 安装

### 从 GitHub 安装（推荐）

在 DeepSeek Harness 中打开 **插件（Plugins）→ 安装插件 / 添加插件**，填写仓库地址：

```text
https://github.com/glimmer-hey/skill-center
```

或在 DSH 会话中让 Agent 执行：

```text
plugin_manager install_bundle target: https://github.com/glimmer-hey/skill-center
```

> 仓库地址：[glimmer-hey/skill-center](https://github.com/glimmer-hey/skill-center)。

> 提示：GitHub 仓库名不必与 npm 包名相同；仓库名 `skill-center`、内部包名 `@local/skill-center` 保持不变即可。

### 本地开发安装

```bash
git clone https://github.com/glimmer-hey/skill-center.git
# 然后在 DSH 插件管理中选择该目录，或：
# plugin_manager install_bundle target: /绝对路径/skill-center
```

安装并启用后，左侧栏出现 **技能中心** 图标；点击打开主栏整页。

## 首次使用会自动发生什么

1. 插件把内置的 `bundled/open-pstack/skills/` 复制到 `~/.agents/skills/`（仅当目录不存在；不覆盖已有技能）。
2. 技能中心扫描宿主真实技能 + 用户技能：
   - 官方宿主：随 DeepSeek Harness 提供的技能
   - 第三方插件：已安装插件自带的技能
   - open-pstack 技能包：69 个受管技能
   - 外部来源：其他用户技能（如你自行安装的浏览器自动化等）
3. `~/.dsh/skill-center/` 会出现 `state.json`、`packs.json`、市场缓存。首次启动的 state 会按 85 个已知技能基线建立。

## 配置（可选）

插件默认零配置。需要自定义用户技能扫描根目录时，可在 profile 补丁中为 `skill-center` 传入 `skillRoots` 数组（绝对路径或 `~` 展开前的字符串路径）。普通用户无需设置。

其他可选环境变量沿用 DSH 约定：

- `DSH_HOME`：DSH 配置根目录（默认 `~/.dsh`）
- `DSH_AGENTS_HOME`：共享 Agent 配置根（默认 `~/.agents`）

## 开源发布到 GitHub

1. 本仓库已发布在 [glimmer-hey/skill-center](https://github.com/glimmer-hey/skill-center)。以下是从本地源码更新仓库的流程。
2. 在使用 GitHub CLI（本机如尚未登录，优先用浏览器在 GitHub 网页创建仓库并上传）：

```bash
git init -b main
git add .
git commit -m "feat: skill-center 1.0.0 with bundled open-pstack pack"
git remote add origin https://github.com/glimmer-hey/skill-center.git
git push -u origin main
```

3. 完成后上面的链接即用于安装；Issues、PR、Actions 管理入口都位于该仓库。

## 数据与安全

- 状态文件：`~/.dsh/skill-center/state.json`（v4 分类、归属与发现账本）、`packs.json`（open-pstack 基线与更新状态）、市场缓存；**不写 profile 的 `cordis.patch.yml`**。
- 写技能只改 `SKILL.md` frontmatter 的 `disable-model-invocation` / `user-invocable` 两个键；只接受可写用户来源。
- 删除只针对已知本地技能根目录的可写条目，整体移入系统废纸篓（`~/.Trash`），可恢复。
- 所有路由 `/api/skill-center/*`（并保留 `/api/skill-management-center/*` 兼容别名）做同源 + 回环检查，JSON only、no-store、请求体 ≤ 64KB。
- 内置 open-pstack 技能包来自 `npm:open-pstack@0.9.188`（MIT，上游 `https://github.com/michael-denyer/pstack-claude`），中文简介与调用开关随包携带；更新下载校验 sha512 完整性。
- 只有点击「同步市场」或更新按钮时联网。

## 目录结构

```text
skill-center/
├── index.js                 # 宿主入口：数据迁移、内置包安装、本地技能兜底、路由
├── client.js                # 管理台前端（总览、双索引、抽屉、市场、分类管理）
├── package.json             # DSH bundle 清单
├── cordis.patch.yml         # profile 插入声明
├── icon.svg / locale/       # 图标与中英文元数据
├── bundled/open-pstack/     # 内置 69 个本地化 open-pstack 技能（0.9.188）
├── lib/
│   ├── catalog.js           # 技能摘要与调用属性
│   ├── categories.js        # 来源层级 / 功能场景双索引
│   ├── frontmatter.js       # SKILL.md 调用开关原子写入
│   ├── local-skills.js      # 用户技能目录兜底提供器
│   ├── market.js            # 技能市场索引与安装
│   ├── openpstack.js        # 内置包同步、npm 更新、暂存、原子应用与回滚
│   ├── openpstack-agent.js  # 后台更新 agent 启动与提示词
│   ├── routes.js            # /api/skill-center 路由（含兼容别名）
│   ├── state.js             # state v4 迁移
│   └── trash.js             # 移入系统废纸篓
├── scripts/openpstack-update.mjs  # 后台更新 CLI（prepare/apply/status）
└── tests/                   # node:test 测试套件
```

## 贡献与许可

- 参与贡献见 [CONTRIBUTING.md](CONTRIBUTING.md)
- 安全问题见 [SECURITY.md](SECURITY.md)
- 变更记录见 [CHANGELOG.md](CHANGELOG.md)
- 本插件代码采用 [MIT License](LICENSE)。内置 open-pstack 技能包沿用上游 MIT 许可，声明见 `bundled/open-pstack/NOTICE.md`。
