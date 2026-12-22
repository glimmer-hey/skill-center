# Changelog

## 2.3.0 — 统一安装落点，新增来源登记与按来源更新

- **安装落点统一**：从市场安装技能原本落到 `<宿主配置目录>/skills`，与新建技能、从链接安装的 `~/.agents/skills` 不是同一处；现在全部统一到 `~/.agents/skills`，宿主扫描得到，备份与清理也只有一层。
- **新增来源登记层**：`state.json` 增加 `installs`，记录每个技能的来历——`kind`（市场／仓库链接／本地新建）、来源标识、安装时间。删除技能时随回收站一起保存，恢复时一并还原，不会因为删一次就把来历丢掉。
- 市场镜像仍留在数据目录的 `market/skills`，只作缓存、可单独清除，与技能落点分离。
- 测试补两条：市场安装落在用户技能根（且测试不再写真实目录）、来源登记在新建/删除/恢复三条路径上都正确。
- **来源列**：技能卡片上新增安装来源标记（市场 · 来源名／链接安装／本地新建／内置技能包），悬停显示安装日期。
- **按来源更新**：抽屉里新增「安装来源」区块与「从来源更新」按钮。市场装的按来源缓存重新取，链接装的按仓库地址重新拉；替换时保留你改过的中文简介与调用开关，旧目录移入技能中心回收站可回滚；本地新建与内置技能不提供该按钮。
- **内置技能包跟进到 open-pstack 1.0.1**：上游 1.0.1（npm 发布 2026-12-22）与内置 1.0.0 有实质差异，按适配审查清单核对后已同步。受管技能仍是 69 个，新增 0、移除 0；实际改动落在 `poteto-mode`（`watch-pr` 脚本拆分，新增 `cancel-confirm` 与 `snapshot-guards`，`policy` 相关测试按职责拆成多个文件）与 `statechart`（`lean` 后端与 `run.ts`，另加三个测试）。中文简介与调用开关逐文件核对无差异，`make-bot-ui` 照旧不打包。

## 2.2.0 — 技能管理页、两级回收站、新建与链接安装技能

- **页面结构**：顶部「分类管理」改为「技能管理」，分类管理与回收站都成为该页的子项；回收站不再是弹层。
- **总览入口改成模块卡片**：「新建技能」「从链接安装」放在「新发现」之后，整块卡片点按即触发，不再用小按钮；可点卡片用呼吸动效代替虚线边框。
- **卡片职责去重**：「技能总数」退回纯展示，不再可点；「新发现」是唯一的刷新入口，点一下扫描目录并刷新数据。
- **总览不再分页**：每个一级分类把技能一次铺完，去掉了「上一页 / 下一页」，新装的技能不会再被藏在第二页。
- **技能管理页排版**：分类管理与回收站统一内边距、同级标题、中间一条分隔线；该页不再有子标签，两块内容上下排列。
- **左栏分类改成定位**：点一级、二级、三级分类都只把列表平滑滚动到对应区块并高亮，不再把列表过滤成只剩那一组；「全部分类」回到顶部。
- **顶部卡片**：六块内容居中排列，「新发现」补上刷新图标。
- **回收站记住分类**：删除时把该技能的分类一起存进回收站记录，恢复时自动还原，不用重新指一次。
- **回收站可滚动**：条目多时在框内滚动，不再把页面拉长。
- **从链接安装加提醒**：弹层提示会先整仓克隆、大仓库耗时占盘；安装后显示仓库体积，超过 50 MB 标红提示。
- **接口收口**：移除已无界面的 `openpstack-update`、`check-version`、`openpstack-status`、`openpstack-sync-bundled` 四个接口，以及后台更新 agent 模块；内置技能在插件加载时自动补齐。
- **市场列表不再分页**：一次列出全部条目，超出上限时提示用搜索缩小范围。
- **内置 open-pstack 技能包**：面板从总览移到「技能市场」页顶部，只保留说明（已装版本、受管技能数、最近同步时间），取消「检查更新」与「更新技能包」按钮。技能包改为随插件版本发布，不再单独更新。

- **两级回收站**：删除技能不再直接丢进系统废纸篓，而是先进「技能中心回收站」，面板顶部「回收站」里可查看、逐条恢复、一键清空。清空是把条目移入系统废纸篓，仍然可以再找回，全程没有不可逆删除。恢复会放回原来所在的技能目录，同名冲突会拒绝并提示。
- **新建技能**：面板顶部「新建技能」填名称、功能简介、正文，直接写进用户技能目录下的 `<技能名>/SKILL.md`；可勾选是否允许模型调用与手动调用，重名与非法名称都会被拒绝。
- **从链接安装**：面板顶部「从链接安装」填一个 https 仓库地址，仓库里每个含 `SKILL.md` 的目录都会装进用户技能目录；已存在的同名技能跳过、不覆盖，界面会分别列出装上了哪些、跳过了哪些及原因。
- 删除相关文案同步改成「移入技能中心回收站」，不再说「系统废纸篓」。

## 2.1.11 — 固化发版顺序，修正文档里的上游版本引用

- 维护者流程写明固定顺序：**本地先装最新 → 本机验证通过 → 再发包 → 发包后不再从 npm 重装**。发包后只核远端一致性（registry 上的版本与 `dist-tags`、GitHub 发行版是否 Latest、远端 HEAD 与本地是否一致），不再用 npm 版覆盖本机的 `file:` 链接来「验收」。
- 包内关键字段（补丁名、客户端模块 id、内置技能包 `VERSION`）改为在发包前的 `npm pack --dry-run` 阶段核对，不做事后下载回查。
- 修正文档里残留的上游 `0.9.188` 引用：`README.md` 的插件介绍、`NOTICE.md`、`docs/PROVENANCE.md`、`docs/SKILL_CREDITS.md` 统一指向已核实的上游 `v1.0.0`，并注明与 `0.9.188` 内容一致。
- 本版只有文档与版本信息变化，不改功能、不改技能正文。

## 2.1.10 — 宿主版本范围放宽，内置技能包跟进上游 1.0.0

- 宿主版本范围从 `>=0.2.0 <=0.3.0-rc.4` 改为 `>=0.2.0 <0.4.0`：以前上界写死到具体候选版，宿主每升一个候选版插件就可能整包被挡。现在 0.3.x 全系（含各候选版）都放行，`0.4.0` 起需重新验证后再放宽。已在宿主 `0.3.0-rc.4` 上重启复核，插件正常加载、健康接口为真。
- 内置技能包版本标记从 `0.9.188` 跟进到上游 `1.0.0`：逐个比对后确认两者技能内容一致（69 个技能、无文件增减），因此只更新版本标记，不改技能正文，也不改动你本机的调用开关和中文简介。
- 图标仍全部来自插件包内内联矢量，不引用任何外部图标或图片；技能更新后抽屉里也没有新增图片依赖。
- 已知限制：上游 `1.0.0` 与本仓库内置的 `0.9.188` 内容相同，本版不带来新的技能能力。

## 2.1.9 — 客户端模块 id 跟进新包名

- `client.js` 顶部 `window.__ModuleLoader__.load({ id: ... })` 里的 id 仍是 `@local/skill-center`。宿主按新包名在页面模块图里找客户端模块，对不上就整块不 apply —— 表现为后端 200，但左侧没有「技能中心」、面板打不开。
- 这是改名遗留的第四处（前三处：profile 依赖、profile bundles 清单、插件 `cordis.patch.yml` 的 name）。同步改了 `tests/features.test.mjs` 的断言与 `docs/MAINTENANCE.md` 的说明。

## 2.1.8 — 补丁清单模块名跟进新包名

- `cordis.patch.yml` 里插入行的 `name` 从 `@local/skill-center` 改为 `@glimmer-hey/skill-center`。改名时漏了这一处，导致宿主装配出的行仍指向旧包名，在 profile 里解析不到 → 侧栏没有「技能中心」、插件页显示未运行。
- 这是改名的第三处遗留（前两处：profile 的 `bundles` 清单、`dependencies` 软链）。

## 2.1.7 — 上界跟进宿主 0.3.0-rc.4

- `engines.DSH` 由 `>=0.2.0 <=0.3.0-rc.3` 调整为 `>=0.2.0 <=0.3.0-rc.4`：宿主已自动升级到 `0.3.0-rc.4`，旧上界会把插件整包挡下，表现就是重启后左侧没有「技能中心」、插件页显示未运行。
- 教训：`engines` 上界写死到具体 rc 会让插件在宿主每次小版本升级后失效。后续考虑改为 `<0.4.0` 这类宽区间，只在确认不兼容时才收窄。

## 2.1.6 — 切换为可发布的 npm 包名

- `package.json` 的 `name` 由 `@local/skill-center` 改为 `@glimmer-hey/skill-center`，去掉 `private`，加 `publishConfig.access = public`，使这个包能被 `npm publish` 发到公共仓库。
- 原因：两个市场索引（第三方市场与官方目录派生的索引）只收录 `source.type = npm` 的条目，纯 GitHub 来源的插件无法进入搜索结果；要能被搜到并一键安装，必须提供 npm 包。
- 本机 profile 的依赖与软链已同步改名为 `@glimmer-hey/skill-center`，旧链接已移入废纸篓；宿主下次启动按新包名装载。

## 2.1.5 — 客户端改为懒加载，修复入口偶发不出现

- 根因：清单里的客户端声明是 `platform: web` + `immediately: true` + 三个 `inject`（`client-locale` / `client-ui-renderer` / `client-ui-layout`）。这要求宿主启动瞬间就把这三个客户端包准备好并立即执行本插件的客户端代码；只要那时序没对上，加载就静默失败——表现是插件页显示「已启用」、后端接口正常，但左侧没有「技能中心」入口。重新启用一次插件又会出现，看起来就是「时好时坏」。
- 修法：与同环境的稳定插件（品牌替换）保持一致，客户端声明简化为 `platform: web`，去掉 `immediately` 与 `inject`。改为点开面板时按需加载，不再依赖启动时序。
- 验证：改后重载插件，左侧出现「技能中心」并可点开，面板渲染 87 个技能、30 张卡片、4 个分页条。
- 说明：本次故障与当时的会话任务树重构无关——插件文件、profile 依赖、`node_modules` 软链当时都正常，后端也一直在服务。

## 2.1.4 — 上界改为字面量 ≤

- `engines.DSH` 由 `>=0.2.0 <0.3.0-rc.4` 改为 `>=0.2.0 <=0.3.0-rc.3`：语义等价（都含 rc.3、不含 rc.4），但直接用 `<=` 写出用户要的「≤ 0.3.0-rc.3」，读起来不再需要推导。
- README 兼容性表同步；本版无行为改动。

## 2.1.3 — 兼容范围下探到 0.2.x

- `engines.DSH` 调整为 `>=0.2.0 <0.3.0-rc.4`：覆盖 0.2.x 全系，同时仍包含 `0.3.0-rc.2` 与 `0.3.0-rc.3`。上界写法不变（`<0.3.0-rc.4` 表示含 rc.3）。
- README 兼容性表与实测基线同步：`0.3.0-rc.3` 为当前基线，`0.3.0-rc.2` 与 `0.2.3-alpha.2` 为历史验证版本。
- 提示：0.2.x 上的面板依赖宿主提供的 locale / ui-renderer / ui-layout 三个客户端包，个别早期预发布版本可能缺少其中之一，表现为入口不显示；这类情况按 README 的排查顺序处理。

## 2.1.2 — 宿主 rc.3 适配与更新后刷新

- `engines.DSH` 调整为 `>=0.3.0-rc.2 <0.3.0-rc.4`：上界随宿主升级到 `0.3.0-rc.3`，下界取实测可用过的最低版本 `0.3.0-rc.2`。README 的兼容性表与实测基线同步更新。
- 修复 open-pstack 更新完成后技能简介可能停留在旧值：更新完成回调现在会先触发一次目录重扫，再通知界面刷新（v2.0 起目录扫描改为手动，缓存不会自己失效）。
- open-pstack 后台 agent 的提示词无需随本版修改：来源层级、功能速览与硬性规则仍与当前实现一致。

## 2.1.1 — 兼容性声明

- `package.json` 增加 `engines.DSH: ">=0.3.0-rc.2 <0.4.0"`：宿主版本不在范围内时安装会被拒绝，不再出现「装上了但入口不显示」的静默失败。注意这会挡掉 0.2.x 宿主。
- README 新增「兼容性与运行载体」：宿主/Node/React 要求、`platform: web` 的载体含义（桌面内嵌 WebView 可用，CLI 无面板）、已实测基线 `0.3.0-rc.2`，以及入口不显示时的排查顺序。
- 维护指南补一条：宿主大版本升级后先实测再放宽上界，没有验证证据就保持原范围。

## 2.1.0 — 四源技能市场

- 技能市场从单一来源扩展为四个：ntd-resource 中文合集、K-Dense 科研技能库、marketingskills 营销库、agentic-awesome 大合集；每个源独立缓存、独立索引、独立状态，互不影响。
- 四张来源卡等分铺满面板宽度；明细区显示仓库、许可、适配度、规模（技能数 + 同步后占用）与上次同步时间，字号与对比度提升，适配度加粗。
- 新增「清除本地缓存」：把该来源的克隆目录移入系统废纸篓并删除索引与状态，来源回到未同步；已安装到技能库的技能不受影响。
- 市场页新增第三方来源免责说明（页面横幅 + 明细行 + README 章节 + SECURITY 条款）：只做克隆与复制，不审核、不执行、不担保质量与合规。
- 规模数据按各仓库 `skills/` 子树实测体积估算（采样 2026-12-16），大合集的上游目录清单被截断，标注为下限。

## 2.0.1 — 收尾整理

- 删除已移除折叠功能遗留的无用样式（`.smc-caret`、`.smc-fold-label`、`.smc-source-child-head--foldable` 等 9 行），减少样式表噪音。
- 四张统计卡统一由同一组件渲染：左侧竖排「数字 + 标签」，操作按钮靠右，修复第四张「新发现」排版与其余三张不一致的问题。
- 移除从未发布的 1.1.5 段落，避免版本记录与实际发布不一致；README 的变更指引指向 2.0.0。
- 统计卡高度压到 52px，按钮放大到 26px 高并在行内垂直居中。

## 2.0.0 — 布局与负载重整

**固定视口**
- 技能中心整页固定：标题、四张统计卡、技能包面板、左侧筛选都不参与滚动，只有右侧技能列表滚动，且滚轮不向宿主页面传导。
- 列表高度按列表顶端到窗口底边的实测距离计算，窗口缩放时重算，最后一张卡与容器下边框都不会被窗口裁掉。

**分类与分页**
- 移除了全部折叠交互：分类行是纯标题，不带箭头、不带折叠状态，所有技能卡片始终可见。
- 按二级分类分页：每个来源一次只展示一个二级分类，配「上一页 / 第 n / m 页 · 分类名 · 数量 / 下一页」；二级分类内卡片超过 12 个时再按页切分。
- 点击左侧分类只滚动右侧列表并筛选，页面本身不动。

**来源**
- 取消「手动安装」一级来源，来源固定为官方宿主 / 第三方插件 / open-pstack 技能包 / 本地其他来源；历史数据里的 `other` 标记自动并入本地其他来源。

**扫描与联网全部改为手动**
- 删除前端每 3 秒的快照轮询与窗口聚焦重载；删除后端每 1.5 秒的技能目录签名轮询。
- provider 改为返回缓存扫描结果；目录只在插件冷启动与点「重新扫描」时读取。
- 快照按「修订号 + 技能名单 + state 指纹 + 分类覆盖指纹」缓存；手动扫描仅在确有新增或删除时提升修订号并重建。
- 每张卡片只做一次 `statSync`（原为两次）。
- 技能包版本号后新增「检查更新」：点击才联网查 npm 的 `dist-tags.latest`，结果与新版本提示写在同一面板内；不点不发请求。

**按钮与边框**
- 「刷新」移入技能总数卡片，「重新扫描」留在新发现卡片；两者与「检查更新」统一为 22px 高细边框小按钮，文字居中。
- 列表容器与分页条使用统一的 1px 边框与 8px 圆角，滚动时顶部与底部边线保持一致。

## 1.1.4

- Skill Center is now a fixed viewport: title, KPIs, package card and filters stay put; only the right-hand skill list scrolls and its wheel does not chain to the host page.
- Category rows stay fully expanded and carry no fold/caret control, so every skill card is always visible.
- Opening a detail drawer keeps the background page in place; only the original detail body scrolls.

## 1.1.3

- Every category link in the left source rail (not just Base Principles and Workflows) now folds or expands its direct children through its enlarged arrow; the label still filters and the right-hand cards remain fully visible.
- The category portion of the left rail has a fixed available height and its own scroll, with wheel chaining blocked at boundaries. Content above the category list stays outside its scroll pane.
- Opening a detail drawer no longer scrolls the background page. Only the ordinary detail body scrolls; its original content and drawer actions are preserved.

## 1.1.2

- Only「基础原则」and「工作流」in the left source hierarchy fold, using their own enlarged, brighter `›` as the click target for their third-level links. Their names still filter, keep alignment with the ordinary second-level text start, and remain in place on fold/expand. Counts stay right aligned. Other categories, the full right-hand content and the drawer are unchanged.

## 1.1.1

- Open-pstack folding is now at the middle groups only: click the entire「基础原则」or「工作流」row heading to independently collapse/expand all its third-level categories and skills. Removed the prior third-level caret and fold state; group switches and nested controls do not trigger folding.
- Clarified this control in the README and update guide.

## 1.1.0

- Management now opens on source hierarchy by default. Renamed `外部来源` → `本地其他来源` and `其他` → `手动安装` (internal IDs remain compatible).
- Group switches summarize the whole group's real model invocation state, including read-only members. Explicit `all-on`, `all-off`, `mixed`, `read-only`, and empty states are exposed by the API and in the UI. Mixed uses a neutral indeterminate switch plus a visible label.
- Read-only group and skill switches remain visible with their real state, disabled and grey. Unknown source controls never write. Read-only details also disable destructive or classification controls.
- Third-level source categories collapse independently with proper `aria-expanded`/`aria-controls`.
- Simplified category summary counting and source-group creation; fixed dropped post-write refreshes and poll races; cleared toast timers and unused CSS; fixed updater CLI's stale data directory.
- Added source-range and tri-state regression tests; removed the unused committed root release archive and local editor debris; restored upstream MIT license texts, full NOTICE, and per-skill attribution. Added update guide.

## 1.0.1

- Fixed the sidebar「技能中心」button selecting no page: the sidebar entry ID and the main slot key had diverged during the rename. Both now use `skill-center`.
- Added a regression test that loads the real client bundle and checks registration, and a release note in README.
- Published package/repository metadata uses the real GitHub repository URL.

## 1.0.0

- Renamed from Skill Management Center (技能管理中心) to Skill Center (技能中心).
- Bundled the localized open-pstack skill pack (69 skills, 0.9.188) inside the plugin package; on a fresh install the pack is copied into `~/.agents/skills` automatically so users get the same ready-to-use user skills.
- Added a local skills fallback provider so the center still sees user skills if the host's default user-root discovery is narrowed by an upgrade or preset.
- Official and third-party skills are sourced strictly from the host/plugin registry; user-supplied files are never fabricated into those source categories.
- open-pstack updates remain scoped to the managed user skills; the background agent prompt now understands the bundled pack, dual indexes and classification overrides.
- Added a sync endpoint that compares managed local skills with the bundled payload and can install/update/remove them atomically.
- Open-sourced with MIT licensing, CI tests, issue templates and contribution guide.

### Earlier internal versions (0.1.x)

- Two-index UI: source hierarchy (official host / third-party plugins / open-pstack pack / external sources / other) and a detailed single-level functional taxonomy.
- Drawer quick-read card with prominent applicable function and source path.
- Master switches only in source hierarchy groups; single skill switches everywhere for writable user skills.
