# Changelog

## 3.2.2 — 2026-12-24

### 改：矩阵排版按「等宽列 + 对齐数字」重排

- 表格改用固定布局，项目列 9.5em、语料列 3.2em、9 个分类列各 64px，窄窗口下不再把最后一列挤出可视区。
- 单元格内勾选框与百分比改成两栏网格：勾与不勾时数字落在同一个位置，不再一左一右地跳。
- 列头去掉彩色锁图标（它是整张表里唯一的异色块），豁免列改用淡底 + 「n 个·全局」表达，两行高度与其它列一致。
## 3.2.1 — 2026-12-24

### 新：原则三类不参与隔离

- 原则 · 设计 / 验证 / 精简（24 个技能）固定全局，不再进矩阵：它们是跨项目通用的方法论，隔离只会让多数项目看不到它们。
- 想关掉其中某个技能，仍走调用档位「关闭」——那是另一个维度，与范围互不干扰。
- 认领与兜底都跳过这三类，避免兜底给它们硬塞一个项目。

### 修：人工分类表其实一直没生效

- `FUNCTION_CATEGORY_BY_SKILL` 里写的是几轮合并前的分类 id（`code-comprehension`、`review`、`testing`…）。`classify` 拿它们比对现役分类，一个都找不到就静默退回关键词打分，整张人工表形同虚设。
- 改为先走退役映射再比对。三处实际错位随之纠正：`interrogate`、`maintain-formal-verification-skill` 归入审查测试，`macos-app-uninstall-cleanup` 归入平台工具。
- 判定逻辑的版本号并进归属指纹：以后改判据，旧归属会自动重算，不会改了代码却看不出变化。

### 修：进入插件界面崩溃（`query is not defined`）

- 删除单技能那层时误删了技能清单页（`OverviewTab`）的搜索状态，页面一挂载就 `ReferenceError`，宿主随即卸载整个主面板——表现为点「技能中心」既没有界面也不弹回。
- 已补回该状态，并用能真正实例化子组件的渲染器（真实快照、85 个技能）跑通整页。

### 新：前端错误自报通道

- 新增 `POST /api/skill-center/client-error`：面板在渲染、副作用或挂载期抛出的异常，连同 `console.error`（React 内部错误只走它）都会写进 `state.json` 的 `clientErrors`。
- 起因是这类崩溃只留在浏览器控制台里，普通用户取不到；现在排查看状态文件即可，不必再让人开控制台。

### 改：隔离只按分类管，单技能那一层撤掉

- 「项目 × 分类」和「单个技能」两页合成一页。范围只能由矩阵推导、经 `scope-apply` 一次写入；单技能的 `set-scope` 接口与抽屉里的「可见范围」面板一并删除。好处是「谁能改范围」只有一个入口，且必然带快照。
- 代价要说清：某个技能如果被分错类，现在没有逐条纠偏的口子。因此分类本身必须是可信的——见下面两条。

### 改：分类从 10 类收到 9 类，并提高判定可信度

- 「文档、工具与自动化」（3 个技能）并入「平台、记忆与多代理」，改名「平台、工具与自动化」；旧 id 通过退役映射迁移，已存的归属不会被丢在半路。
- 空分类不再占矩阵列：一个技能都没有的列只会让表更宽，勾它也不会改变任何东西。

### 修：预填比真实认领稀，白送出去一堆空置技能

- `profiles[].claims` 原先是「按证据重量排的前两名」再与认领表（按覆盖率排的前两名）取交集，两种排序不一致时交集只剩一条，页面拿到的预填比真实认领稀疏。
- 本机后果：4 个项目只认领 7 个分类，**42 个技能对所有项目隐藏**——隔离变成了禁用。

### 新：兜底认领，别再让整类技能空置

- 分类整理完仍没人认领的，交给「项目内占比最高且覆盖率 ≥ 25%」的合格项目顶上，矩阵里用虚线框标记，提示这不是强证据。
- 用占比而不是绝对覆盖率的原因：本机语料最大的项目在 10 个分类里有 7 个覆盖率最高，只因为它话说得多；按绝对值兜底会把所有分类都塞给它。
- 实测：空置技能 **42 → 0**，兜底 3 条（需求与方案、原则·设计、审查测试）。

## 3.2.0 — 2026-12-24

### 新：配置隔离页（一级标签）

- 「配置隔离」不再是弹窗，而是独立一页：上表「项目 × 分类」管批量，下表「单个技能」管例外。技能跟着自己所属的分类走，改一格影响一批；单条改过带手动标记，之后的扫描不会再覆盖它。
- 列头是能点的：一次把整列勾上或清掉；首列与表头吸住，横向滚动也知道在哪一行哪一列。列名按「前段·次段」压缩成五字内并去重，否则三类「原则」会显示成同一个名字。
- 格子里的数字是该分类关键词在本项目会话里的覆盖率，勾上时染成品牌色，一眼能分出「要」和「不要」。
- 未应用的勾选存成草稿写进 `state.json`（`isolationDraft`），刷新页面后自动恢复；它从不参与可见性判断，点确定应用后自动清掉。
- 页头四件套各就各位：`刷新建议`（重扫新会话、重算分类，**你勾过的行保持原样**）、`撤销上次配置`、`确定应用 N 项`、行头 `改名 / 拆细 / 移出`。写入前自动存快照，可一键回到上一次配置之前。

### 改：分组不再靠 `.git` 判断

- 正本换成插件自己的**项目清单**（`state.projects`，路径前缀 → 名称）。目录不必变成仓库就能当项目；一个目录里放两个仓库，也能拆成两行。
- 首次仍按 `.git` 自动识别出初稿，之后以清单为准；清单为空就回到自动识别。行头能改名、拆细、移出，删光所有行等于恢复自动识别（会先问一句）。

### 修：取消勾选的语义是反的

- 原实现里「一行里一个格子都不勾」会被编码成 `global`，即**所有项目都能看到**；用户取消一整个分类，等于把它发给每个项目。现在改成「对所有项目隐藏」。
- 新增回归测试：连续推导两次结果一致、第二次不算改动，防止再次翻转。

### 删：三条过时的机制

- `git init` 与 `git init-undo` 两个接口、页面上那块可选初始化区，以及 `hasGit` 字段。判据换成清单之后，「为了用插件去改磁盘」的理由不再存在。
- `set-scope-batch`、`set-scope-at` 两个写接口与 `applyScopeAt`。批量条与逐工作区开关都已由配置隔离页取代，留着只是两份能写的实现。
- `scripts/openpstack-update.mjs` 及其 `prepare / apply` 流水线（292 行）。它往 `~/.harness/skill-center/` 暂存、往 `~/.agents/skills/` 装回，都与现在「`bundled/open-pstack/skills/` 是唯一正本」的口径冲突。

### 新：内置技能包更新到 open-pstack 1.0.2

- 技能集合不变（69 个），文件 722 → 726。新增 `poteto-mode/scripts/shared/script-lib.mjs`、`reflect/scripts/script-lib.mjs` 与 `watch-pr` 下两个测试文件。
- 18 个 `SKILL.md` 正文各补一段：在 Codex / Copilot / Muse 等平台映射之后，显式点名本宿主，并给出相对链接失效时的兜底路径。
- 合并规则：front-matter 取上游，但保留本地 `description`（中文简介）、`user-invocable`、`disable-model-invocation` 三个字段；正文整段取上游。

### 界面：一级导航与排版收口

- 三个一级标签按实际作用命名：`技能清单` / `配置隔离` / `安装与回收`。原来那个只装回收站的「技能管理」壳页并入市场页，回收站与安装是同一件事的两头。
- 技能清单顶带分四层：指标带（整条一个容器，项间竖线分开，数字居中）→ 动作行（描边按钮，与筛选控件同规格）→ 筛选栏（搜索、分类、状态，来源与可见范围收进「更多筛选」）→ 使用说明（退成脚注）。
- 卡片从 6–7 行压到 3 行：删掉与分组标题重复的分类标签、归属行、空着的适用行；同批技能共用的更新标识提到分组标题显示一次（本机 69 处变 5 处）。
- 分组去掉外框，改用一条分隔线与稍大的标题；卡片常态无边框，悬停才描边。层次靠留白与字重，不再靠三层框。
- 「模型不可调用」指标成了按钮：点一下把列表筛到那几个。

### 修：进入面板一秒后弹回会话

- 面板加了错误边界：任何视图抛错都只在面板内显示错误卡片（含浏览器原文与重试），不再整棵卸载、把宿主逼回会话界面。
- 边界不依赖 `React.Component`——宿主给的是部分 React 对象，类组件可能直接构造失败，那会让边界自己成为新的崩溃源。
- 快照做了归一化：`categories.length` 等 6 处裸访问在字段缺失时会抛 TypeError，现在一律兜底；「加载中」与「加载失败」两个提前返回合成一个分支，首帧不再在两种结构间跳。

### 修：项目根与扫描的四处静默丢数据

- 空会话（`lastTurn < 1`）不再被当成项目根。本机 337 条空壳把 `70-预留`、`90-归档与快照` 抬成了项目；单位数 12 → **10**，覆盖工作区 40 → **38**。
- `readSessionCwds` 去掉 5000 文件上限，超过上限的会话原先会让对应工作区静默消失。
- `linkTargets` 由严格相等改前缀匹配，只在子目录开过会话的工作区不再被丢掉。
- 单位表缓存 60 秒：`git init` / 撤销后要让判断立即可见，现在写完即失效。

### 测试

- 97 → **117** 项。新增覆盖：清单作为正本的四个边界、零勾选语义的稳定性、配置隔离草案的存读清、面板错误边界与快照归一化、`hasGit` 与 `selfOnly` 的区别。
- 两条曾锁死实现细节的断言改为按意图断言；随功能删除的接口，其测试改成测替代路径，而不是直接删掉。

## 3.1.0 — 2026-12-24

### 可见范围：工作区视角 + 批量分配

- **新增黑名单模式 `except`**：一条限制现在可以是「只在勾选的工作区可见」或「除勾选的工作区外都可见」。先前只有白名单，想把某个技能在单个项目里藏起来，只能把其它工作区全部列一遍，新建工作区还会漏掉。
- **顶栏「可见范围」多出工作区视角**：选中某个工作区后，列表列出**全部**技能并标注它在该工作区是否可见（`全局` / `仅此` / `除此外` / `已排除` / `别处`），不再只筛出已经限定过的技能。
- **批量分配条**：视角下每张卡带勾选框，列表上方出现「全选当前 / 清空选择 / 在此可见 / 在此不可见 / 恢复全局」，按 `set-scope-at` 逐个换算成最少的状态。
- **拒绝把技能藏成无处可见**：一个只在一个工作区可见的技能，点「在此不可见」会被跳过并提示改用调用档位「关闭」，不静默改成全局。
- 详情抽屉的可见范围改成三档切换（所有工作区 / 仅勾选的 / 除勾选的），同一个勾选列表按模式解释；每行额外标出「可见 / 不可见」。
- 后端状态结构兼容旧数据，`STATE_VERSION` 不变：旧的白名单条目照旧可读，不触发分类迁移。
- 新增 6 项测试：黑名单与白名单互为反集、批量换算的六种转换、`ONLY_ROOT` 拒绝、批量接口幂等、未登记工作区被拒。

### 使用统计：目录占用与调用次数

- **统计条新增「目录占用 ≈token」**：模型可调用的技能都以「名称＋简介」挂在目录里，这部分上下文每轮都在付。数字按与卡片一致的字节折算规则估算，鼠标停在上面会给出「全部改成只露名字」后的对照值（本机实测：85 个技能 5.6k → 570 token）。
- **新增「统计调用」动作**：调用次数从宿主的会话日志里读，不在运行时埋点。理由有实测依据——宿主拿到技能条目后直接按路径读文件，**不经过插件 provider**（连调两次技能，`get` 一次都没被调到），所以进程内数不到。
- 扫描按批进行：每次请求最多 40 个文件或 4.5 秒，返回剩余量，前端循环直到清零，页面不会被一次长扫卡住。首次全量在本机 717 个日志、170 MB 压缩量上分 18 批读完，之后只重读大小或 mtime 变化的文件（热态一次请求即完成）。
- 每个日志文件的统计结果按 `size` + `mtime` 缓存在 `state.json`，合计在读取时求和；一轮扫完会清掉已删除的日志条目。
- 卡片与详情抽屉显示「调用 N 次 · 最近 MM-DD」；读不到的技能不显示，不拿估算值充数。
- 「使用说明」里 2.x 遗留的文案一并改正：原来是「五档」且介绍已删除的「先问」档、已移除的分组总开关，现在换成四档、目录占用、可见范围、来源层级四节。

### 市场：已装技能回读

- 技能市场新增「已装技能回读」：只列出**从市场装过**的技能（`installs` 里 `kind: market`），逐个给出与市场缓存的关系——一致 / 内容不同 / 市场已不再收录 / 本地已丢失 / 来源未同步。
- 市场索引里没有版本字段，所以比对的是 **SKILL.md 的 sha1**，措辞用「内容不同」而不是「有新版」：本地改过也会显示不同，判断权留给用户。
- 内容不同的行可以直接「用市场版覆盖」，走既有的原子替换并先备份旧目录；来源未同步时明说无法比对，不猜。
- 新增 `market-audit`（只读）与 `market-update` 两条接口；回读本身不写任何文件。
- 新增 1 项测试：覆盖五种状态、跳过非市场来源、确认回读不改动本地文件。

### 引擎闸门放宽到 `<0.5.0`，并补一份换宿主的核对清单

- `engines.DSH` 由 `>=0.2.0 <0.4.0` 改为 `>=0.2.0 <0.5.0`：宿主已经能升到 `0.4.0-alpha.1` 预览版，旧上界会在正式版出来时把插件挡在门外。
- 代价写进文档：闸门放宽后，宿主接口一旦变动就是「装上但半坏」，比被拒绝安装更难发现。所以新增 [docs/UPGRADE-HOST.md](docs/UPGRADE-HOST.md)，换宿主版本后按七步核对（插件存活、provider 注册数、作用域过滤、写入接口、界面、会话日志格式、收尾），任一项读不出预期先回滚宿主。
- 清单里的每条命令都在当前宿主（`0.3.0-rc.5`，Node 24.22.3）上实跑过：`health` 返回 `total: 85`、`zstd: true`；来源分布 `custom: 69`；带 `cwd` 的快照与全局同为 85；`market-audit` 返回空列表。
- `README.md` 与 `docs/MAINTENANCE.md` 里原来那句「先验证再放宽」改成新口径，不留自相矛盾的规则。

### 排版：统计条与动作组对齐成一行

- 统计条加到五格后，`.smc-kpis` 还写着 `repeat(4, …)`，第五格「目录占用」被挤到第二行单独占位。改成按 KPI 个数固定列数（现为 5），不再依赖内容宽度。
- `.smc-actions` 有四条互相覆盖的定义，最后生效的 `margin:12px 0 0` 让动作组整体下沉。合并成一条，与统计格同高对齐。
- 动作按钮的角标（`统计调用 · 30 次`、`重新扫描 · +1 新增`）原来是绝对定位在右下角，压住标签文字。改成跟在标签后面。
- 标签加 `white-space:nowrap` 并把 KPI 内边距收到 6px，窄面板下不再出现「模型可/调用」这种折行；顶栏在 820px 以下改成上下两段，统计一行、动作一行。
- 「目录占用」的单位从标签挪到数值后面（`5.6k token`），标签才放得下。
- 同步更新 `tests/client-bundle.test.mjs`：原来写死 `repeat(4`，改成数出统计条上有几个 `Kpi` 再断言列数，避免以后加减统计项又要手改数字。
- 筛选栏由 flex 换行改成网格：搜索 + 四个筛选 + 计数固定一行（实测高度 130 → 54px）。根因是原生 `select` 会按**最长选项**撑开，而「可见范围」里有完整工作区路径，一撑就把整行挤断；现在宽度交给格子，超出用省略号。
- 动作组不再和统计格长成同一个盒子：读数格实心，动作按钮透明、只在悬停时浮出，九宫格里一眼能分开「读数」与「能点」。
- **卡片里的「功能示意」移到分组标题**：同一分组下每张卡画的都是同一块「澄清目标 → 比较方案 → 确认取舍」，7 张卡重复 7 次。现在一个分类画一次，标题行顺带解释这个分类在干什么。卡片高度 262 → 188px（−28%），桌面端 3 列时一屏能多看到近一半技能。详情抽屉里的示意图保留。
- `tests/features.test.mjs` 里锁 `display:flex` 的那条改成接受 `flex|grid`：这条测的本意是「筛选栏属于固定框架、不随列表滚动」，不该锁具体布局方式。
- 卡片底部由三行压成两行：第一行「归属层级 + 调用次数」，第二行「简介字数 + 正文 token」。`提供方`、`可写/只读`、`全文字节数` 属于技术属性，只在详情抽屉里显示。卡片高度 262 → 166px。

## 3.0.1 — 2026-12-24

- **「从链接安装」从筛选栏移回动作组**：它产生新技能，放在搜索与筛选之间会被读成筛选器的一部分。现在「重新扫描 / 新建技能 / 从链接安装」三个动作并排在统计右侧，筛选栏只留搜索与分类、来源、可见范围、状态四项。
- 统计四格与动作组用 `.smc-topline` 分左右两组，同一行展示。
- 新增回归测试：筛选栏范围内不得出现「从链接安装」或「新建技能」。

## 3.0.0 — 2026-12-24

### 界面重建：顶栏筛选 + 单一列表

- **取消双索引**：左侧「来源层级 / 项目隔离」两条互相竞争的导航、以及左侧分类树全部移除。同一件事不再有两个入口。
- **顶栏四个筛选并列**：分类、来源、可见范围、状态，与搜索框同一行；右侧显示「共 M / N 个」并在有筛选时提供一键清空。
- **单一列表**：主区域只有一份卡片列表，按功能分类分组显示，分类只作为筛选维度，不再是独立导航。
- **统计条重排**：技能总数 / 模型可调用 / 模型不可调用 / 限定工作区四格，加上重新扫描与新建技能两个动作；「从链接安装」移入工具栏。
- **可见范围进了筛选器**：可筛「仅全局」「仅限定」，也可直接按某个工作区筛；具体设置仍在详情抽屉里。
- 移除 105 行死组件（ProjectSection、SourceGroupSection、MasterSwitch）与 23 行旧导航样式；`switchState` 等三个只被死组件调用的辅助函数一并删除。

### ask 档移除

- 五档改回四档：开启 / 只露名字 / 只给用户 / 关闭。`ask` 从未真正拦截加载（宿主原生的 `skill` 调用不经过本插件），留着等于给用户一个选了没用的选项。

### 修：作用域读一次快照就被清空

- 根因：`reconcileSkills` 在完整快照里清理「已消失技能」，而作用域过滤恰好让技能从别的会话快照里消失，于是被当成「技能被删」连带删掉作用域——设一次、读一次就自我取消，隔离形同虚设。实测截获：设置后 `scopes` 有值，读一次快照后变回 `{}`。
- 修法：完整快照不再清理作用域。不可见不等于被删除，注释写清原因；新增回归用例锁住。

### 修：管理页里设完作用域技能就消失

- 根因：宿主与插件的快照调用总会填一个默认 `cwd`，而隔离按 `cwd` 过滤，于是管理页（非工作区上下文）也把已限定的技能滤掉了。
- 修法：隔离只在「已知工作区」之间生效。调用方不在任何登记工作区内时（管理页、宿主自身上下文）返回全量，否则设完作用域就再也看不到该技能。工作区根按 60 秒缓存，避免每次列表都读文件。

### 技能只留一份、五档状态、项目隔离

- **技能只留一份**：69 个内置技能不再复制到 `~/.agents/skills`，改为插件在自己的 provider 里以 `custom` 来源（优先级 300）原地服务包内目录。装机后只有磁盘上的一份，升级不再产生第二份漂移副本；`~/.agents/skills` 里原有的 69 个重复目录已移入废纸箱，保留 3 个本机独有技能。
- **同名去重按最低优先级取一个**：同一技能同时存在于用户目录和包内时，列表与 `get()` 现在取优先级更高的那份；此前 `get()` 可能加载排名更低的内容，导致看到的名字与读到的正文不是同一个文件。
- **调用方式改五档**：原来的「模型可调用 / 用户可调用」两个开关改为一个下拉五档——开启、只露名字、只给用户、先问、关闭。档位存在插件自己的状态里，不再改写 `SKILL.md`，所以只读来源与内置来源也能单独切换。底层仍是「可见性 × 放行」两个字段，对外只露一个档位。
- **修复「只露名字」把整轮跑挂**：宿主对 provider 返回的每个技能都要求描述非空（空串直接抛 `SKILL_INVALID_DEFINITION: skill provider "skill-center-local" returned skill "..." without a description`，`get()` 出来的定义同样校验），而该档原先把描述置空，导致会话一登记技能就失败。现在隐藏的描述退化为技能名（仍然几乎不占上下文），`SKILL.md` 本身缺描述的第三方技能也走同一条兜底；卡片侧改为「描述等于技能名时回文件重读」，所以界面上仍显示完整描述。
- **先问档只登记意图**：宿主原生的 `skill` 工具不经过本插件，加载前确认只能拦插件自身发起的加载，因此该档当前效果等同「开启」，界面说明里已如实标注。
- **宿主自带来源保持原样**：内置、运行时、第三方插件提供的技能由别的 provider 管，插件改不动，仍显示原来的两个开关并写回文件，不做假开关。
- **项目隔离改为「可见范围」**：原来每个顶层目录只统计物理位于该目录下的技能，内置技能全部搬进插件包后该数字恒为 0。现改为按宿主发现规则计算——项目根向上叠加全局来源，所以显示的是会话在该目录发起时实际能看到的全部技能；另用直接扫盘（含软链接）算出「本目录专属」，宿主尚未发现的目录级技能也能数到。
- **隔离链路（后端）**：新增 `lib/isolation.js` 与三个接口（`isolation`、`isolation-link`、`isolation-unlink`）。可建链目标取「宿主登记的工作区」与「实际开过会话的目录」的交集；链接写相对路径，工作区整体搬迁不失效。
- **删除只删链接**：移除操作先用 `lstat` 判断类型，只删软链接；同名真实目录或文件一律拒绝并原样保留，手写技能不可能被误删。建链同样不覆盖任何既有条目。
- **抽屉里的「项目隔离」块**：可切换的技能在详情里列出可建链工作区，显示「已链入」并支持一键链入/移出。
- **技能包徽标改单色**：`smc-pack-tag` 从品牌色改为中性边框与次要文字色。
- **使用说明条同步更新**：改为讲五个档位的区别，并注明先问档尚未接入确认、宿主自带来源仍为两个开关。
- 回归测试：79 项通过；新增 `isolation`、`tiers`、`provider`、可见范围与扫盘含软链等用例。

### 修复调用开关「弹回原位」

- **真正的根因（实测）**：`toCard` 读 `SKILL.md` 时漏了 `'utf8'`，`readFileSync` 返回 Buffer，`readInvocationFlags` 对 Buffer 调用 `charCodeAt` 抛异常，被 `catch {}` 静默吞掉，退回宿主缓存的旧开关值。所以文件写对了，卡片仍显示旧状态——这是「按不动」的直接原因。
- **修法一**：写开关后主动让宿主技能缓存失效（`ctx.skills.invalidateCache`），再清 `runtime.snapshotCache`，面板与模型同时看到新值。
- **修法二**：卡片状态改为直接解析 `SKILL.md`（带 `'utf8'`），宿主缓存只作兜底；文件读不到时才退回缓存。
- **修法三**：写入时若时间戳已过期（技能包更新重写过文件），先刷新快照再用新时间戳重试一次。
- **总开关同步修复**：分组总开关的「当前值」改为读文件（原来读宿主缓存，缓存滞后时会误判「已达标」而跳过写入，导致部分技能没被切换）；批量写入后也补上 `invalidateCache`，模型侧技能列表同步更新。
- 回归测试：57 项通过；新增用例覆盖卡片与总开关两处的「缓存说开、文件说关」、三级子项前缀匹配、运行时技能归类、插件代写识别。
- **功能场景分类精简为 10 类**：原 20 类合并为 需求与方案设计 / 原则三项 / 代码与工程实践 / 审查、测试与排障 / 交付与协作 / 写作与视觉呈现 / 文档、工具与自动化 / 平台、记忆与多代理 / 其他。旧分类 ID 通过映射表迁移，不会留下悬空引用。
- **分类管理机制下线**：删除「分类管理」页面、分类写接口与 5 个 CRUD 函数，归属全部改为自动判定；用户自建分类与手动归属不再保留。
- **自动建类**：技能未命中任何现有分类时，按名称与简介提炼新类并持久化；同族技能（同名尾部词）复用同一个自动类；自动类上限 10 个，超出后仍落「其他」。
- **功能分类自动判定增强**：关键词表补充数据库、容器与 k8s、发布灰度、图片视频、会议纪要、接口文档、安全合规等领域词；把过泛的「合并」降为「合并冲突」，避免 PDF 合并被误判成 Git 协作。十个新技能名实测全部归入合理分类，「其他」从 5/10 降到 0/10。归属记录新增描述指纹，技能简介或名称变化后自动重算；手动指定的分类保持不被覆盖。
- **技能包分类重做，来源统一两级**：取消「基础原则 / 工作流」中间层，技能包下直接挂 7 个主项——原则三项沿用原名（`原则 · …`），工作流按职责重新划分为四项（`工作流 · 需求与规划`、`编码与规范`、`审查与验证`、`交付与沉淀`），45 个工作流技能全部显式归组，无兜底。来源索引与总开关统一为「总分类 → 主项」两级，删除了三级展开、三级匹配与前端未用组件，避免层级不一致导致的匹配错误。
- **功能场景索引改为项目隔离**：左侧第二个索引模式从「功能场景」换成「项目隔离」，罗列宿主工作区记录的顶层目录（共同祖先自动探测，不硬编码路径）。选择目录后右侧按目录分组显示可见技能。宿主自身配置目录不计入用户项目。
- **自动类名强制纯中文**：类名里出现的英文技术词按译名表转成中文（mock→模拟、api→接口、csv→逗号分隔表、json→结构化数据、sql→查询、run→运行 等）；译名表里没有的英文词不建类、落「其他」；英文名兜底分支同样过这道校验，不会产出混排类名。
- **自动建类取名规则收紧**：中文简介优先于英文技能名；类名取名词短语，剥掉「管理一种」「生成」「把」等泛词前缀；去泛词后不足 2 字或只剩虚词的技能不建类、落「其他」；无实质内容的英文名（tool、helper、w 等）同样不建类。中文类名用短哈希生成稳定 id，避免与英文名撞车。
- **容器与编排词改归交付类**：`容器`、`docker`、`kubernetes`、`k8s`、`helm`、`镜像` 等原本错放在「审查、测试与排障」，会抢走部署类技能的分；现归「交付与协作」，排障类只保留「容器启动失败」这类真实故障词。
- **项目专属技能分层**：当前工作区 `.agents/skills` 下的技能单独归入「本地其他来源 › 项目专属」，与全局技能区分开（判定基于技能路径是否落在工作区内）。只做分层展示，不提供跨作用域迁移。
- **总览页使用说明条**：统计卡下方新增可折叠说明，讲清模型可调用与用户可调用的区别、四种组合状态、来源层级含义与只读原因。
- **总开关混合态修正**：只读分组内部「有开有关」时，开关改为显示 indeterminate（混合）形状而不是普通关闭态——形状反映真实分歧，只是不可点。判定顺序改为先算开/关分布再决定只读。
- **来源层回到四层，遗留技能改归子项**：取消独立的「插件代写」来源层，「本地其他来源」下新增「旧插件遗留」子项（插件写入用户技能目录后、插件已卸载的生成技能）。判断依据仍是 `SKILL.md` 里的构建标记，只认显式标记。
：部分插件把生成的技能直接写进用户技能目录（如 `hindsight-coding-agent` 由 `mnemon-provider-hindsight` 生成），却没有通过 `bundled` 渠道暴露，原先会被误归为「本地其他来源」。现在识别 `SKILL.md` 里的构建标记（`GENERATED from` / `Auto-generated` / `@generated` / `DO NOT EDIT`），单独归入「插件代写」，保留可写开关。判定从严：只认显式标记，手写技能不受影响；没有该层成员时前端自动隐藏。
- **运行时技能归类修正**：`provenanceOf` 在 `source` 非 `bundled` 时提前返回本地，导致宿主运行时提供的技能（如 `computer-use`，`source=runtime`）被归到「本地其他来源」。现改为 `runtime` 直接判为官方；可见性与总开关过滤同步放行 `runtime`，技能不会从列表消失。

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
