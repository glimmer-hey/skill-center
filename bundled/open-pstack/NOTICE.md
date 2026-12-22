# 内置 open-pstack 技能的来源与许可

本目录是「技能中心」另行分发的 **open-pstack 1.0.1 本地化技能子集**，并非独立原创，也不是 Lauren Tan、Michael Denyer 或 Cursor 官方发布的 skill-center 插件。技能原文的著作权归各原作者；本中心仅复用已开源的能力与文案，不表示原作者对本插件的认可、赞助或背书。

- 上游 npm 包：[`open-pstack@1.0.1`](https://www.npmjs.com/package/open-pstack/v/1.0.1)，[对应源码标签 v1.0.1](https://github.com/michael-denyer/pstack-claude/tree/v1.0.1)
- 本目录取自 npm 发布内容中的 `plugin/skills/` 子树（2026-12-16 实查 0.9.188；2026-12-19 与 1.0.0 逐文件比对确认内容一致；2026-12-22 与 1.0.1 比对，差异只在 `poteto-mode` 与 `statechart` 两个技能的脚本与参考资料）；上游仓库：[michael-denyer/pstack-claude](https://github.com/michael-denyer/pstack-claude)
- **69 个技能**（24 条基础原则、45 个工作流）；`make-bot-ui` 不随插件分发。保留 1 套辅助许可材料（不计作技能）。
- **与 npm 原包的差异**：本机用户技能的 `SKILL.md` **仅 frontmatter 的 `description` 与调用开关（`disable-model-invocation` / `user-invocable`）有调整，其他路径 glob 等原有键保持**；中文简介和停用开关不是上游原样，其他技能正文和辅助文件与 npm 包逐文件核对。界面、分类、安装、同步、更新脚本及中文文案为技能中心另行编写（亦可能有开发者协作贡献）。
- **原始许可材料随本目录保留**：[MIT 主许可证](LICENSE)、[Cursor Team Kit 许可](LICENSE-cursor-team-kit)、[thermos 许可](LICENSE-thermos)、[技能子集声明](NOTICE-skills.md)、[上游移植完整来源登记](NOTICE.md)。`skills/poteto-mode/references/licenses/` 内另有随技能迁移的版权和许可文本，不能当作无效文件移除。

主要上游作者与灵感来源（著作权属于各作者；不将任何技能改为“原作者授权技能中心独占”）：[Lauren Tan 的 pstack](https://github.com/cursor/plugins/tree/e46364b8be46000b7df0f260550cd712afbb8d36/pstack)、[Lauren Tan 的 pstack-claude 多宿主移植](https://github.com/michael-denyer/pstack-claude)、Cursor 的 [cursor-team-kit](https://github.com/cursor/plugins/tree/e46364b8be46000b7df0f260550cd712afbb8d36/cursor-team-kit) 与 [thermos](https://github.com/cursor/plugins/tree/118e73b0e196e4d49d5aade7ce6dd8985a621f68/thermos)。各技能及其辅助文件来自哪个上游见 [`NOTICE-skills.md`](NOTICE-skills.md) 与 [`NOTICE.md`](NOTICE.md)。版权署名、不同上游许可、灵感来源与我们的中文改造边界均在[来源和许可说明](../../docs/PROVENANCE.md)与[逐技能引用](../../docs/SKILL_CREDITS.md)展开。

MIT 许可允许使用、复制、修改、合并、再发布并允许收费，前提是保留版权和许可声明并保留其必要内容；许可文本不是对本插件内容正确性、安全性、兼容性、原作者的推荐或声誉背书。上游的 NOTICE 是其完整源码树登记；本插件仅打包该版本的技能子树，相关原始许可证和声明已同时随包保留，未应用上游插件之外的私有服务、凭据或作者表。
