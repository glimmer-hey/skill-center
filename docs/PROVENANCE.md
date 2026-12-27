# 来源、灵感与公开许可

## 本插件与 69 个技能的关系

技能中心是独立实现了可视化界面、来源分类、开关和更新工具链的本地插件，**不原创也不独占**内置的 69 个技能。内置文件来自上游开源作品：技能内容和辅助材料是主要受版权保护的部分，依据上游提供的 MIT 许可复制与分发；中文简介和调用开关的本地化由本项目在本机既有副本上整理；界面、同步与更新工具链是技能中心独立实现。技能中的提示词、方法启发源自公开的 pstack / cursor-team-kit / thermos 写作与实践，归属原作者。

- **上游移植与发行**：[michael-denyer/pstack-claude](https://github.com/michael-denyer/pstack-claude)（MIT），原作者兼维护者 Michael Denyer；npm 包 [open-pstack@1.0.3](https://registry.npmjs.org/open-pstack/-/open-pstack-1.0.3.tgz)，取技能子树 `plugin/skills/`。
- **pstack 原目标与灵感主线**：[cursor/plugins/pstack](https://github.com/cursor/plugins/tree/e46364b8be46000b7df0f260550cd712afbb8d36/pstack)，作者 Lauren Tan（MIT）。上游分段增补与移植详细来源见原始声明；此处不把每个后续出场的人都写成原文件唯一作者。
- **Cursor Team Kit**：[cursor-team-kit](https://github.com/cursor/plugins/tree/e46364b8be46000b7df0f260550cd712afbb8d36/cursor-team-kit)，作者 Cursor（MIT）：Deslop 与 PR/CI 协作类作品的来源之一。
- **Cursor thermos**：[thermos](https://github.com/cursor/plugins/tree/118e73b0e196e4d49d5aade7ce6dd8985a621f68/thermos)，作者 Cursor（MIT）：thermos 与 thermonuclear 审查思路的来源之一。
- **额外致谢与灵感边界**：来自公开 pstack 技能生态中的实践与工作流思想帮助设计了本插件；本插件未宣称获得原作者、Cursor 或 DeepSeek 的背书或联合出品。具体引用以各已保留的许可、来源声明和逐技能表为准。参考上游公开 [NOTICE](https://github.com/michael-denyer/pstack-claude/blob/v1.0.0/NOTICE.md)、[技能子集 NOTICE](https://github.com/michael-denyer/pstack-claude/blob/v1.0.0/NOTICE-skills.md) 与 [MIT 许可](https://github.com/michael-denyer/pstack-claude/blob/v1.0.0/LICENSE)。

## 实际核验及改动口径

核验日期：2026-12-16；2026-12-19 与 `npm:open-pstack@1.0.0` 逐文件比对确认内容一致，仅版本标记跟进；2026-12-22 与 `npm:open-pstack@1.0.1` 比对，受管技能集合不变（69 个，新增 0、移除 0），实际内容变动落在 `poteto-mode`（`watch-pr` 脚本拆分与 `cancel-confirm`、`snapshot-guards` 等新增文件，外加 `references/pi-tools.md` 一句模型默认值）与 `statechart`（`lean` 后端与 `run.ts` 及三个新测试）；2026-12-27 与 `npm:open-pstack@1.0.3` 比对，技能集合与文件数均一致（69 个技能、726 个文件，无增删），实文件改动 2 个：`poteto-mode/references/agy-tools.md` 与 `setup-pstack/references/runtimes.md` 的 Antigravity 模型枚举说明（`Model` 由固定档位枚举改为档位加会话内展示名），69 个 `SKILL.md` 正文与上游一致，差异只在本地中文简介与调用开关。以实取原始包为源：

- 69 个本地技能目录与上游 `plugin/skills/` 一一对应，全部取自该版本快照；`make-bot-ui` 不打包。
- 已改写的 `description` 与用户开关**不**记为“上游原样”；随技能保留的脚本与参考资料也不删。与 npm 包逐文件对照：69 个技能中仅各 `SKILL.md` 的 `description` 与调用开关与 npm 文本不同，其它 frontmatter 键（如路径条件）与正文保持；正文已是上游移植版本（包含运行名/工具映射等既有适配），未把它们计入本项目新改写。
- 随技能带入的脚本、references 与上游许可材料原样保留是正常使用条件。仅因与其他声明文字相似而删除可能丢失各作者的许可，且破坏技能引用，暂不当作无效文件。

### 许可清单

| 材料 | 作者 / 持有角色的权利声明 | 许可 | 本项目处理 |
|---|---|---|---|
| 原 pstack 衍生技能、原则、脚本和部分引用 | Lauren Tan | MIT | 保留版权及许可；中文摘要/开关为另改 |
| pstack-claude 移植与补充 | Michael Denyer | MIT | 保留来源与许可，不把其未来更新伪装成此刻发布 |
| cursor-team-kit / thermos 衍生作品 | Cursor | MIT | 保留 `LICENSE-cursor-team-kit`、`LICENSE-thermos` 和上游 NOTICE |
| 技能中心插件代码、UI、分类与整理 | skill-center contributors | MIT，见根 [LICENSE](../LICENSE) | 代码和整理元信息适用本项目许可 |
| 其它宿主与第三方插件技能 | 各插件作者 | 随宿主/所属插件提供 | 不随本插件重分发；由本机实际安装决定是否显示 |
| Harness 运行时与本机装饰主题 | 各软件权利方 | 依各自许可 | 不复制进本仓库 |

**保留义务**：MIT 允许商用、修改、再分发、合并及收费，但所有随分发副本应保留版权和许可声明。本包保留 [`LICENSE`](../bundled/open-pstack/LICENSE)、[`LICENSE-cursor-team-kit`](../bundled/open-pstack/LICENSE-cursor-team-kit)、[`LICENSE-thermos`](../bundled/open-pstack/LICENSE-thermos)、[`NOTICE`](../bundled/open-pstack/NOTICE.md)、[`NOTICE-skills`](../bundled/open-pstack/NOTICE-skills.md) 及技能目录内许可（[poteto-mode 许可目录](../bundled/open-pstack/skills/poteto-mode/references/licenses)）。安装时复制技能文件会同时保留这些目录内许可。

**本次清理**：不删原版权材料；清理根上的过期发布压缩包、本地编辑器垃圾与重复的说明入口。纳入核对的技能与其辅助许可材料均标记为 MIT；若引用技能里有对本插件撰写内容产生灵感的提示，创作方法或灵感本身不直接等于受保护代码，但所引用作品的具体代码、文案和素材按实际许可与来源引用。MIT 并非转让商标，也不提供适销性、特定用途适配、模型输出正确性或嵌入源安装方式保证。

**贡献者署名**：根 LICENSE 的 `skill-center contributors` 指本插件的独立实现及其协作贡献者，不替代任何被复制的上游版权署名。公开发布或转发时不要删除上游 LICENSE/NOTICE；后续新增或替换第三方技能，应补新的来源行、版本与许可附件，更新本表及公开引用索引。
