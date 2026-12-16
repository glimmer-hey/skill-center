# 更新与维护 / Update Guide

本页随项目维护，每次影响用户或维护者操作的变更同步更新。版本号以 [package.json](../package.json) 和 GitHub Releases 为准；历史变更见 [CHANGELOG](../CHANGELOG.md)。

## 快速更新

### 其他人：技能中心

1. 在 DeepSeek Harness 的**插件（Plugins）→ 安装插件**选择本仓库 `https://github.com/glimmer-hey/skill-center` 或已发布的安装包。公开源可匿名拉取；不要贴个人令牌到插件代码、Issue 或 README。
2. 更新插件包后启用，**刷新或重新打开 Harness 窗口，再点「技能中心」**以确认客户端新代码已加载。打开左侧「技能中心」，默认按来源分级展示。
3. 日常更新技能：点顶部「更新 open-pstack 技能包」。会启动 DSH 后台 agent 运行 `scripts/openpstack-update.mjs prepare`、适配审查、`apply`；下载包校验 sha512，保留中文简介和开关，校验后进行原子替换，删除移到废纸篓。`make-bot-ui` 不移入。此操作只改 open-pstack 的受管用户技能，不动宿主、第三方插件和本地其他来源。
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
4. 发布采用语义版本：兼容修复升 patch；新行为/界面约定升 minor。提 PR 并等 GitHub Actions，合并后创建带变更说明的 GitHub Release 和对应 tag；不要覆盖他人已发布的 tag。
5. 如果本机使用本地路径连接（plugin link），更改会立即影响当前开发环境；需要插件管理重新加载后再测。克隆仓库可与挂载到本机的插件目录分开，防止 iCloud 同步与开发编辑相撞。

```bash
# 仅在维护者本人已配置 GitHub SSH 且修改已审阅后运行
git switch -c fix/your-change
git add <相关文件>
git commit -m 'fix: …'
git push -u origin fix/your-change
# 在 GitHub 页面创建 PR；主仓拥有者可合并必要变更
```

> 当前插件的 package `name` 为 `@local/skill-center`，是本地/自托管 bundle 标识，不发布到公共 npm registry；从 GitHub/Release 安装即可。不要把 GitHub 私钥或密码提交到仓库，也不要通过放宽安全校验来「修通」安装。

## 功能与规则概览

- **来源层级**（默认页）：官方宿主 → 第三方插件 → open-pstack 技能包 → 本地其他来源 → 手动安装。官方/第三方仅由宿主真实 `bundled` 技能得出；来源与工具权限不混淆。
- **open-pstack 三级结构**：基础原则 / 工作流 / 功能场景；第三级可独立折叠。有成员的组才展示，空组不伪造技能。
- **分级总开关**：来源、工作流/原则、第三级功能都按**该组全量成员**计算 `开 / 关 / 混合（部分开启） / 只读 / 无技能`，不受当前搜索或筛选影响。点击将全体可写成员设为相反状态：全开→全关、全关→全开、混合→先全关。只读成员不写；即使只读项全部关闭，也不能把它与可写成员的关闭混成同一个状态。
- **开关可交互与真实状态分离**：有可写成员时，分组开关可操作但只写可写成员；没有可写成员时显示真实状态、灰色不可点。分级内技能开关同样保留实际状态；不可写的控件灰色且 disabled，抽屉不可写时不改分类/删除。
- **真实可调用口径**：模型开关开=该技能可被模型索引或调用；模型开关关=不可被模型调用。用户开关管 `/技能` 手动调用，两类互不等价。「仅用户」不等于「已停用」。
- **功能场景索引**：用于从一个具体用途快速发现技能的单层分类视图；功能场景自身不设总开关；只有技能可写开启/关闭入口。自定义分类是本地元数据，手动归类优先不被自动归并覆盖。
- **本地新增技能跟进**：状态基线记录发现历史；未登记来源的技能按手动安装/本地其他来源与关键词分类展示，不伪造官方、第三方身份。手动安装组下可继续按可识别功能场景归类。
- **抽屉**：原始功能速览/适用功能说明、来源徽标、调用/更新来源、原文折叠可复制；技术路径等不混入调用状态。
- **同步与缓存**：周期性只在可见时读取；用户点击或操作后的刷新会排队，不丢过期写后 read-back；当技能文件在编辑前后发生变化，服务会以文件版本判断并拒绝覆盖。
- **安全删除**：仅允许把本地用户技能目录中的可写技能移入系统废纸篓，UI 二次确认，保留恢复；排除只读内置、第三方插件、凭据和其他文件。

## 版本与复查清单

- [ ] 有两态加混合样式、只读灰色禁点、无技能样式；只读组真实 `on/off` 计数不归零。
- [ ] 三级分类可折叠，折叠仅隐藏该组技能，不改变任何开关；侧栏深链再选中可回到显示。
- [ ] 改一个技能模型开关后，该技能所属最内层、上级和顶级来源数值正确，其他组和本地存储的主体值未误改。
- [ ] 只读来源对 `category-master` 的无权限写入不产生跳过以外的任何文件变更。
- [ ] 打开 GitHub README、LICENSE、docs 相关链接和 release 能看到说明；验证安装与 69 个内置技能可被读到。
- [ ] 核心回归：`node --test tests/*.test.mjs`、CI 成功、在线页面实际刷新后可用。
- [ ] 若新增许可或技能：更新 [`SKILL_CREDITS.md`](SKILL_CREDITS.md) 与 [`PROVENANCE.md`](PROVENANCE.md)，不删任何在先许可。

## 工作区与运行数据

- 插件源码/文档/测试随 Git 维护。
- runtime `state.json`、`packs.json`、`market*`、暂存/回滚及日志不提交 Git；它们位于 `~dsh/skill-center/`。删除/卸载的废弃运行数据移入系统废纸篓；不要提交或清除用户真实技能以清理仓库。
- 不含旧 zip 双份包、编辑器 `.DS_Store`、`.tgz` 临时包或仅开发机专属文件。一次安装对应一个清晰来源（GitHub 或 Release 包），维护者应保持 release 内容与发布 tag 同步。
