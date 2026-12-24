# 更新与维护 / Update Guide

本页随项目维护，每次影响用户或维护者操作的变更同步更新。版本号以 [package.json](../package.json) 和 GitHub Releases 为准；历史变更见 [CHANGELOG](../CHANGELOG.md)。

## 快速更新

### 其他人：技能中心

1. 在 DeepSeek Harness 的**插件（Plugins）→ 安装插件**选择本仓库 `https://github.com/glimmer-hey/skill-center` 或已发布的安装包。公开源可匿名拉取；不要贴个人令牌到插件代码、Issue 或 README。
2. 更新插件包后启用，**刷新或重新打开 Harness 窗口，再点「技能中心」**以确认客户端新代码已加载。打开左侧「技能中心」，默认按来源分级展示。
3. 技能包更新随插件版本走，界面不再提供「检查更新 / 更新技能包」按钮。`bundled/open-pstack/skills/` 是唯一正本：发现上游有新版本时，`npm pack open-pstack@<版本>` 解包到临时目录，先把技能树与正本逐文件比对（只在本地有的文件要先查清再覆盖），除 `SKILL.md` 外一律取上游；`SKILL.md` 只保留本地的 `description`、`user-invocable`、`disable-model-invocation` 三个字段，正文用上游。同步 `VERSION` 与 `package.json` 的 `version` / `releasedAt`（取 `npm view open-pstack time` 的真实时间），`make-bot-ui` 永久排除，跑全量测试后随下一次插件发版一起发布。临时目录用完移入废纸篓。
4. 新装时插件自带的 69 技能仅在目标目录已有同名技能时保留用户副本；用插件内置版本升级时会同步内置的技能内容。

### 维护者：本 Git 仓库

```bash
git clone git@github.com:glimmer-hey/skill-center.git
cd skill-center
node --version                         # Node.js 20+
node --test tests/*.test.mjs
```

1. 从 `main` 创建修改分支并更新必要的测试。**不要直接编辑 Swift/宿主或第三方插件技能**。来源分类、UI、同步和更新脚本由本插件自身维护。
2. `node --test tests/*.test.mjs` 通过，再用本机 Harness 的插件管理加载本地目录并**打开页面验证真实操作**；仅 API 有数据不代表入口正常。`npm pack --dry-run --json` 核对包中必含 `package.json`、`cordis.patch.yml`、`bundled/open-pstack/VERSION`、`README.md`、`LICENSE` 和上游许可。
3. 更新 [CHANGELOG](../CHANGELOG.md)、README 和功能或行为相关的维护文档（包括本页在新规则改变时）。
4. 发版前核对 `package.json` 的 `engines.DSH` 与 `node` 是否仍覆盖实测基线。上界固定放在「当前大版本 +1」（现为 `<0.5.0`），这样预览版与小版本升级不会被闸门挡住；代价是宿主接口一旦变动会「装上但半坏」，比被拒绝安装更难发现，所以**每次换宿主版本后必须按 [升级核对](UPGRADE-HOST.md) 跑一遍**，任何一项读不出预期就先回滚宿主，不要在现场改插件。
5. 发布采用语义版本：兼容修复升 patch；新行为/界面约定升 minor。提 PR 并等 GitHub Actions，合并后创建带变更说明的 GitHub Release 和对应 tag；不要覆盖他人已发布的 tag。
5. 如果本机使用本地路径连接（plugin link），更改会立即影响当前开发环境；需要插件管理重新加载后再测。克隆仓库可与挂载到本机的插件目录分开，防止 iCloud 同步与开发编辑相撞。

### 本机改动为什么不生效：file: 依赖是副本，不是链接

宿主把 profile 里 `file:` 指向源码目录的插件**物化成真实目录副本**放在 `~/.harness/profiles/desktop/node_modules/<包名>`，不是符号链接。所以改仓库源码后，即使重启宿主也只是重新加载那份旧副本，界面和接口都不会变。

判断方法：`stat -f "%HT" <副本路径>` 应为 `Directory`，且副本的 `package.json` 版本落后于仓库。

刷新顺序（每次改完源码、要本机看效果时）：

```bash
# 1) 旧副本先进废纸篓留底
BK=~/.Trash/skill-center-nodecopy-$(date +%Y%m%d-%H%M%S)
mv <副本路径> "$BK"
# 2) 从仓库同步一份新的
mkdir -p <副本路径>
rsync -a --exclude '.git' --exclude 'node_modules' --exclude '.DS_Store' /Users/heyang/Projects/skill-center/ <副本路径>/
# 3) 复核版本与关键文件，再重载插件
node -p "require('<副本路径>/package.json').version"
```

副本里出现旧版本号、插件页显示 `v` 落后于仓库，都先查这一层，不要当成宿主缓存。

### 常驻任务：跟进上游 open-pstack

插件内置技能包按「随插件版本更新」处理，所以每次发版前先做一次上游核对：

```bash
npm view open-pstack version          # 上游最新
cat bundled/open-pstack/VERSION       # 本次内置
```

两边不一致时：`prepare` → 适配审查 → `apply` → 把新版技能同步进 `bundled/open-pstack/` 并更新 `VERSION` 与 `bundled/open-pstack/package.json` 的版本，同时把该版本在 npm 上的真实发布时间写进 `package.json` 的 `releasedAt`（取 `npm view open-pstack time` 里对应版本的时间），面板会显示这个日期 → 升插件版本发版。一致时本项无需动作。

### 更新内置包时的适配审查清单

`apply` 强制要求 `~/.harness/skill-center/open-pstack-update/adaptation.json`，缺了会直接拒绝。审查按下面几条做：

- `make-bot-ui` 永不安装、永不更新、永不删除。
- 其他受管技能完全跟随 `npm:open-pstack` 的增减，不自行留旧技能。
- 只允许改暂存目录、写 `adaptation.json` 与 `classification-overrides.json`；不要直接编辑 `~/.agents/skills`，也不要改插件源码。
- 暂存的 `SKILL.md` 已合并本地中文简介与当前调用开关：不要改回英文，也不要改动开关状态。
- 新增技能要给中文简介，并归入已有功能场景，不新建分类。
- 核对 `poteto-mode` 的平台映射引用（含 `deepseek-harness-tools.md`）；上游若只留下 Claude/Cursor 专属假设，只在暂存里做最小修正。
- 结果写入 `{"reviewed":true,"summary":"…","editedFiles":["staging/<技能>/<文件>"]}`，再跑 `apply`。

### 发版顺序（固定）

**本地先装最新 → 本机验证通过 → 再发包 → 发包后不再从 npm 重装。**

- 开发与验收都在 `file:` 直连的本地仓库里做，这是用户真实使用的链路；本机跑的就是最新改动。
- 只有本机页面与接口都验过、没有问题，才做 tag、GitHub Release 与 npm 发布。
- 发布完成后**不要**再用 `npm i @glimmer-hey/skill-center` 或干净目录安装来做验收：那会用 npm 版覆盖本机 `file:` 链接，把开发态换成发布态，还可能撞上发布年龄闸门导致整表校验失败。
- 发包后的验收对象是远端一致性：registry 上的 `version` 与 `dist-tags`、GitHub Release 是否 Latest、远端 HEAD 与本地是否一致。
- 包内字段（补丁名、客户端模块 id、`bundled/open-pstack/VERSION`）应在发包前的 `npm pack --dry-run` 阶段核对，而不是发布后下载回来查。

```bash
# 仅在维护者本人已配置 GitHub SSH 且修改已审阅后运行
git switch -c fix/your-change
git add <相关文件>
git commit -m 'fix: …'
git push -u origin fix/your-change
# 在 GitHub 页面创建 PR；主仓拥有者可合并必要变更
```

> 当前插件的 package `name` 为 `@glimmer-hey/skill-center`，本地以 `file:` 源码链接安装，公共 npm 只负责对外分发；客户端模块 id 必须与包名一致。不要把 GitHub 私钥或密码提交到仓库，也不要通过放宽安全校验来「修通」安装。

#### npm 发布只走 Trusted Publishing（不要再用 2FA 验证码）

npm 上这个包的发布权限绑的是 GitHub OIDC，发布由 `.github/workflows/publish.yml` 完成：

- 触发方式二选一：推 `v*` 标签，或在仓库目录执行 `gh workflow run publish.yml --ref main`。
- 工作流先跑 `node --test tests/*.test.mjs`，通过后才 `npm publish --provenance --access public`；测试挂了就不发，这是发布前的闸门，不要绕过。
- 全程没有长期令牌，也不需要人工输入验证码。`--auth-type=web` 与浏览器登录**都不能**授权发布：会话令牌只够读，publish 仍会返回 `EOTP`，别再绕这一圈。
- 绑定信息在 npm 包设置页的 **Trusted Publisher** 一节：Provider 选 GitHub Actions，仓库 `glimmer-hey/skill-center`，workflow 文件名 `publish.yml`，环境留空。新建的绑定会显示 `Pending validation`，验证方式就是**在期限内成功发布一次**。
- 发布后回读 `registry.npmjs.org` 确认 `dist-tags.latest` 指向新版本；`latest` 与具体版本端点都可能延迟几分钟，直查 `/@scope%2Fname/<version>` 比等标签刷新更快。
- **两次算出的 `shasum` 不一致是正常的**：tarball 里的文件时间戳参与哈希，本地 `npm pack` 与 CI 构建必然不同。判断内容一致看 `integrity` 与包页面的 provenance，不看 `shasum`。
- 本机仍保持 `file:` 安装，不用 npm 版覆盖本地。

## 功能与规则概览

- **来源层级**（默认页）：官方宿主 → 第三方插件 → open-pstack 技能包 → 本地其他来源。官方/第三方仅由宿主真实 `bundled` 技能得出；来源与工具权限不混淆。
- **open-pstack 三级结构**：基础原则 / 工作流 / 功能场景，正文按来源、分组、功能场景平铺展示，不做折叠；左侧分类列表保持原样，仅用于筛选与定位。
- **分级总开关**：来源、工作流/原则、第三级功能都按**该组全量成员**计算 `开 / 关 / 混合（部分开启） / 只读 / 无技能`，不受当前搜索或筛选影响。点击将全体可写成员设为相反状态：全开→全关、全关→全开、混合→先全关。只读成员不写；即使只读项全部关闭，也不能把它与可写成员的关闭混成同一个状态。
- **开关可交互与真实状态分离**：有可写成员时，分组开关可操作但只写可写成员；没有可写成员时显示真实状态、灰色不可点。分级内技能开关同样保留实际状态；不可写的控件灰色且 disabled，抽屉不可写时不改分类/删除。
- **真实可调用口径**：模型开关开=该技能可被模型索引或调用；模型开关关=不可被模型调用。用户开关管 `/技能` 手动调用，两类互不等价。「仅用户」不等于「已停用」。
- **功能场景索引**：用于从一个具体用途快速发现技能的单层分类视图；功能场景自身不设总开关；只有技能可写开启/关闭入口。自定义分类是本地元数据，手动归类优先不被自动归并覆盖。
- **本地新增技能跟进**：状态基线记录发现历史；未登记来源的技能统一归入本地其他来源并按关键词分类展示，不伪造官方、第三方身份。技能目录不再后台轮询，改由「新发现」卡片上的「重新扫描」按钮按需触发。
- **抽屉**：原始功能速览/适用功能说明、来源徽标、调用/更新来源、原文折叠可复制；技术路径等不混入调用状态。
- **同步与缓存**：周期性只在可见时读取；用户点击或操作后的刷新会排队，不丢过期写后 read-back；当技能文件在编辑前后发生变化，服务会以文件版本判断并拒绝覆盖。
- **安全删除**：仅允许把本地用户技能目录中的可写技能移入系统废纸篓，UI 二次确认，保留恢复；排除只读内置、第三方插件、凭据和其他文件。

## 版本与复查清单

- [ ] 有两态加混合样式、只读灰色禁点、无技能样式；只读组真实 `on/off` 计数不归零。
- [ ] 左侧各分类各只有一枚原生箭头，点箭头只切换对应子级，点名称只筛选；右栏、开关和统计不变。分类区与抽屉的滚动相互独立，到自身边界不带动背景；抽屉原有内容与操作保留。
- [ ] 改一个技能模型开关后，该技能所属最内层、上级和顶级来源数值正确，其他组和本地存储的主体值未误改。
- [ ] 只读来源对 `category-master` 的无权限写入不产生跳过以外的任何文件变更。
- [ ] 打开 GitHub README、LICENSE、docs 相关链接和 release 能看到说明；验证安装与 69 个内置技能可被读到。
- [ ] 核心回归：`node --test tests/*.test.mjs`、CI 成功、在线页面实际刷新后可用。
- [ ] 若新增许可或技能：更新 [`SKILL_CREDITS.md`](SKILL_CREDITS.md) 与 [`PROVENANCE.md`](PROVENANCE.md)，不删任何在先许可。

## 工作区与运行数据

- 插件源码/文档/测试随 Git 维护。
- runtime `state.json`、`packs.json`、`market*`、暂存/回滚及日志不提交 Git；它们位于 `~dsh/skill-center/`。删除/卸载的废弃运行数据移入系统废纸篓；不要提交或清除用户真实技能以清理仓库。
- 不含旧 zip 双份包、编辑器 `.DS_Store`、`.tgz` 临时包或仅开发机专属文件。一次安装对应一个清晰来源（GitHub 或 Release 包），维护者应保持 release 内容与发布 tag 同步。
