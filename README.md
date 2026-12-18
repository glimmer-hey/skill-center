# 技能中心 · Skill Center

DeepSeek Harness（DSH）本地可视化技能管理插件，面向会安装多个技能的用户。**自带 69 个本地化 open-pstack 技能（0.9.188）**，安装并启用后写入用户技能目录，不需要单独安装 open-pstack。

- 当前版本：[package.json](package.json) 与 [Releases](https://github.com/glimmer-hey/skill-center/releases) 为准。
- 开源许可：插件代码 [MIT](LICENSE)，内置技能依上游 MIT 授权，详见[来源与许可](docs/PROVENANCE.md)及[完整上游许可](bundled/open-pstack/NOTICE.md)。

## 功能概览

### 1. 来源分级 + 功能场景两套索引

进入管理页默认显示**来源层级**；切换到「功能场景」可按用途查找，单层 20 类（19 个用途 +「其他」）。官方宿主和第三方插件只展示宿主实际提供的技能；来源归属和实际调用资格分开。

| 来源 | 怎么来 | 更新责任 | 是否可在此改开关 |
|---|---|---|---|
| 官方宿主 | 宿主/官方插件扫描到的真实技能 | 随 Harness 或其官方插件更新 | 保留开关，只读禁用 |
| 第三方插件 | 已安装插件真实提供的技能 | 跟随所属插件管理 | 保留开关，只读禁用 |
| open-pstack 技能包 | 插件内置并写入用户的技能 + 用户技能根扫描 | 本插件内置版本/后台更新 | 可写 |
| 本地其他来源 | 本机已识别但来源未登记的用户技能 | 没有统一更新源 | 可写 |

open-pstack 再分**基础原则（24）→ 功能场景**与**工作流（45）→ 功能场景**；技能中心整页固定：顶部信息、统计与筛选不滚动，只有右侧技能列表滚动。分类与技能卡片始终完整展示，不做折叠。左侧分类列表保持原样，只用于筛选和定位。打开详情抽屉时底层窗口不动，只有原有详情内容滚动。抽屉保留来源路径、适用用途、功能速览、调用方式、完整原文与复制。

### 2. 分级与内层开关真实同步

- 入口统计基于**整组实际模型调用状态**：全开、全关，或既开又关显示**居中的 indeterminate 开关 +「部分开启」**。只读禁用的开关保持真实外观，和已关闭的灰色不可写开关有文字与形状区别。
- 当前面板的搜索/筛选只改变可见范围，**不改变总开关计算范围**；分级总开关只改组内可写成员，不改变只读成员，也不连带改到关联组。
- 「模型可调用」管模型自动/按需调用；「用户可调用」管 `/技能名` 手动调用。两者都能开、关，也可仅允许其中一方。统计中的“可调用”指模型入口。
- 抽屉对只读技能保留真实开关，禁用权限修改、分类修改和删除；技能可写时原样写入 `SKILL.md` frontmatter，保留正文；删除二次确认后移入系统废纸篓。

### 3. 内置包与自身维护

- 全新的技能目录没有同名技能时，首次启用将插件里的 69 个技能复制过去。同名技能目录已存在时保留已有副本。
- 顶部按钮「更新 open-pstack 技能包」启动后台 agent；从 `npm:open-pstack` 取新版检查 sha512、暂存并做 DSH 适配，合并你选择的中文简介/调用开关，再原子应用；移除项移入废纸篓。只改 open-pstack，永久排除 `make-bot-ui`。其他来源保留用户现有调用权限。
- 若宿主升级后默认用户技能根没被扫到，技能中心有仅扫描本地用户技能目录的兜底提供器；它不创造宿主技能，也不为非 open-pstack 技能提供更新。
- **技能市场**内置四个第三方来源（ntd-resource 中文合集、K-Dense 科研技能库、marketingskills 营销库、agentic-awesome 大合集），可逐个按需同步、查看规模与适配度、清除本地缓存，并安装市场目录提供的条目；**分类管理**可创建/重命名/排序/设置关键词；自定义分类是本地元数据，手动归类不被自动重算覆盖。

## 安装与更新

### 其他人从这里安装

推荐在 DeepSeek Harness 的**插件（Plugins）→ 安装插件/添加插件**填入仓库地址；不需要 GitHub 登录、SSH 或 API 令牌，也不需要克隆和维护本地源码：

```text
https://github.com/glimmer-hey/skill-center
```

支持插件管理工具时也可以直接让 Agent 使用 `plugin_manager install_bundle target: https://github.com/glimmer-hey/skill-center`。**标签与发布包**位于 [Releases](https://github.com/glimmer-hey/skill-center/releases)；链接是公开源，安装后在列表启用插件。新开或重进一个页面查看左侧「技能中心」。

### 更新插件、内置技能或本仓库

见 **[更新与维护指南](docs/MAINTENANCE.md)**：普通用户更新内置技能与插件、开发者同步 Git、审批变更和发版核查都在这里。不要为了常用功能配置个人 GitHub 长期令牌。

## 兼容性与运行载体

| 项目 | 要求 | 说明 |
| --- | --- | --- |
| 宿主版本 | `>=0.2.0 <=0.3.0-rc.4` | 写在 `package.json` 的 `engines` 里，不满足时安装会被拒；覆盖 0.2.x 全系到 `0.3.0-rc.4`（含 rc.4，不含后续 rc） |
| Node.js | `>=20` | 宿主与插件运行期要求 |
| React | `^19.3.1` | 作为 peer 依赖由宿主提供，插件不打包第二份 |
| 渲染载体 | Web 页面（`dsh.client.platform = web`） | 桌面端是内嵌 WebView，同一套面板；CLI 等无界面载体不会出现「技能中心」入口 |
| 宿主客户端包 | locale / ui-renderer / ui-layout | 面板通过这三个包注入，随宿主版本提供 |

已实测基线：DSH `0.3.0-rc.3` + Node 20（2026-12-16），此前在 `0.3.0-rc.2` 与 `0.2.3-alpha.2` 上验证过可用。

**不显示入口时按序排查**：插件列表里是否已启用 → 宿主版本是否落在上表范围 → 是否需要新开一个页面（面板在页面加载时注册）→ 宿主日志里是否有 loader 跳过或客户端注入失败。

## 首次使用与配置

1. 安装 → 启用 → 新开会话或打开「技能中心」。插件首次启用会把内置技能复制到 `~dsh/skills/`；不覆写已有副本。
2. 插件读取两类来源：宿主实际注册的 `bundled` 技能（官方、第三方插件）与本机用户技能目录（open-pstack、本地其他来源）。安装的宿主和插件不同，显示数量可能不同。
3. 默认零配置。若需自定义本地技能扫描目录，可在 profile 插件配置中填写 `skillRoots`（路径数组）。默认读取 `DSH_HOME` 与 `DSH_AGENTS_HOME` 对应的技能目录（未设置则使用 `~/.dsh` 与 `~/.agents`）。

## 数据、权限与研发

- 运行数据在 `~dsh/skill-center/`（如 `state.json`、`packs.json`、市场缓存），与发布源码分离，不进 Git；服务支持从旧数据路径一次性迁移。修改只触发需要读回的状态刷新，删除只接受本地已知可写用户目录。
- 所有 `/api/skill-center/*` 请求仅回环/同源，JSON、no-store、有请求体上限；兼容旧接口别名，不改变用户文件分类优先与调用权限保护。
- **素材与引用**：[许可总览与灵感来源](docs/PROVENANCE.md)、[69 技能逐项来源索引](docs/SKILL_CREDITS.md)、[原始技能子集声明](bundled/open-pstack/NOTICE-skills.md)。MIT 的版权及许可不因项目改名或 UI 再发布而去掉；原作者不对本插件背书。
- **参与开源**：[贡献指南](CONTRIBUTING.md)、[变更记录](CHANGELOG.md)、[安全报告](SECURITY.md)、[GitHub Issues](https://github.com/glimmer-hey/skill-center/issues)、[Actions](https://github.com/glimmer-hey/skill-center/actions)。

## 目录

```text
skill-center/
├── index.js                   # 宿主入口（数据迁移、内置安装、技能来源兜底、路由注册）
├── client.js                  # 页面与管理操作（来源、两套索引、抽屉、市场、分类）
├── cordis.patch.yml / package.json # 插件清单及打包白名单
├── bundled/open-pstack/       # 69 个技能、版本、上游许可与声明
├── lib/                       # 数据、分类、开关、安全删除、后台更新
├── scripts/openpstack-update.mjs # prepare / plan / apply / status
├── docs/                      # 三类文档，见下方索引
│   ├── MAINTENANCE.md         # 更新、发版与复查清单
│   ├── PROVENANCE.md          # 代码与技能的上游来源与许可
│   └── SKILL_CREDITS.md       # 69 个技能逐项署名
├── tests/                     # node:test 回归套件
├── README.md / LICENSE / CHANGELOG.md
└── .github/                   # PR/Issue 模板与云端测试工作流
```

核心规则以本仓库源码及测试为准；最近一次布局重整与发布说明见 [v2.0.0](CHANGELOG.md)。

## 第三方技能来源与免责声明

技能市场只做两件事：把来源仓库的 `skills/` 子树浅克隆到本地缓存，以及在安装时把对应目录复制进用户技能库。它不审核技能内容、不执行其中的任何脚本，也不修改技能正文。

| 来源 | 仓库 | 许可 | 规模 |
| --- | --- | --- | --- |
| ntd-resource 中文合集 | `https://gitcode.com/weibaohui/ntd-resource.git` | 上游未声明 | 约 3.7k 个技能，首次同步约 380 MB |
| K-Dense 科研技能库 | `https://github.com/K-Dense-AI/scientific-agent-skills` | MIT | 约 177 个技能，约 20 MB |
| marketingskills 营销库 | `https://github.com/coreyhaines31/marketingskills` | MIT | 约 53 个技能，约 5 MB |
| agentic-awesome 大合集 | `https://github.com/sickn33/agentic-awesome-skills` | MIT | 约 3.2k 个起，约 89 MB 起 |

免责声明：

- 上述仓库均由各自作者独立维护，与本插件作者无隶属、合作或背书关系。
- 本插件不对第三方技能的质量、正确性、可用性、许可合规与安全性作任何担保；安装、启用与使用风险由使用者自行承担。
- 技能可能包含可执行脚本或提示词指令，安装前请自行阅读其 `SKILL.md` 与随附文件，确认来源可信、许可允许你的使用方式。
- 若来源仓库删除、改名或改变许可，本插件只反映同步当时的状态，不承担追踪义务。
- 需要移除本机缓存时，用市场页的「清除本地缓存」，缓存目录会移入系统废纸篓。
