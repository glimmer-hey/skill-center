# 69 个内置技能 · 来源与引用索引

本表按技能名索引，不表示技能中心原创或对各作品拥有排他版权。每一行指向本插件的 [SKILL.md](../bundled/open-pstack/skills/) 和 [v0.9.188 上游原始技能树](https://github.com/michael-denyer/pstack-claude/tree/v0.9.188/plugins/pstack/skills)。归类“基础原则/工作流”是技能中心的本地索引；上游表格列出的来源族不等于新增了法律权利。

- **实际使用许可**：MIT，保留原始版权和许可文本。版权与许可全文见 [`bundled/open-pstack/LICENSE`](../bundled/open-pstack/LICENSE)、[Cursor Team Kit 许可](../bundled/open-pstack/LICENSE-cursor-team-kit)、[thermos 许可](../bundled/open-pstack/LICENSE-thermos)、[原始技能子集声明](../bundled/open-pstack/NOTICE-skills.md) 和[完整上游声明](../bundled/open-pstack/NOTICE.md)。只涉及技能子树，不打包原上游的其它宿主集成、服务配置、凭据或作者表。
- **谁的作品**：Lauren Tan 的 pstack 原作为直觉与原则主线；Michael Denyer 的 open-pstack 做了多宿主移植、补充与维护；Cursor 提供 cursor-team-kit 和 thermos 的作品。本中心沿用全部作者署名，不把其技能改写为技能中心原创。
- **我们的改动**：本机已打包版本对 69 个 SKILL.md 的 `description` 调整为简体中文简介，并带有本地 `disable-model-invocation` / `user-invocable` 调用配置；21 个上游技能的基础正文与辅助文件逐字节一致，其余 48 个为上游符号/运行时替换后的移植正文，在本次迁移中未另改其正文与辅助文件。中文简介、调用开关与上游端口本身的适配均非百分百原样。引用的辅助文件随技能目录保留。

## 基础原则（24）

| 技能 | 插件内文件 | 上游作品族 |
|---|---|---|
| `principle-attack-the-premise` | [查看](../bundled/open-pstack/skills/principle-attack-the-premise/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-boundary-discipline` | [查看](../bundled/open-pstack/skills/principle-boundary-discipline/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-build-the-lever` | [查看](../bundled/open-pstack/skills/principle-build-the-lever/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-encode-lessons-in-structure` | [查看](../bundled/open-pstack/skills/principle-encode-lessons-in-structure/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-exhaust-the-design-space` | [查看](../bundled/open-pstack/skills/principle-exhaust-the-design-space/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-experience-first` | [查看](../bundled/open-pstack/skills/principle-experience-first/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-explain-the-number` | [查看](../bundled/open-pstack/skills/principle-explain-the-number/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-fix-root-causes` | [查看](../bundled/open-pstack/skills/principle-fix-root-causes/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-foundational-thinking` | [查看](../bundled/open-pstack/skills/principle-foundational-thinking/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-guard-the-context-window` | [查看](../bundled/open-pstack/skills/principle-guard-the-context-window/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-laziness-protocol` | [查看](../bundled/open-pstack/skills/principle-laziness-protocol/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-make-operations-idempotent` | [查看](../bundled/open-pstack/skills/principle-make-operations-idempotent/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-migrate-callers-then-delete-legacy-apis` | [查看](../bundled/open-pstack/skills/principle-migrate-callers-then-delete-legacy-apis/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-minimize-reader-load` | [查看](../bundled/open-pstack/skills/principle-minimize-reader-load/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-model-the-domain` | [查看](../bundled/open-pstack/skills/principle-model-the-domain/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-never-block-on-the-human` | [查看](../bundled/open-pstack/skills/principle-never-block-on-the-human/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-outcome-oriented-execution` | [查看](../bundled/open-pstack/skills/principle-outcome-oriented-execution/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-prove-it-works` | [查看](../bundled/open-pstack/skills/principle-prove-it-works/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-redesign-from-first-principles` | [查看](../bundled/open-pstack/skills/principle-redesign-from-first-principles/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-separate-before-serializing-shared-state` | [查看](../bundled/open-pstack/skills/principle-separate-before-serializing-shared-state/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-sequence-verifiable-units` | [查看](../bundled/open-pstack/skills/principle-sequence-verifiable-units/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-subtract-before-you-add` | [查看](../bundled/open-pstack/skills/principle-subtract-before-you-add/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-test-behavior-not-implementation` | [查看](../bundled/open-pstack/skills/principle-test-behavior-not-implementation/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `principle-type-system-discipline` | [查看](../bundled/open-pstack/skills/principle-type-system-discipline/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |

## 工作流（45）

| 技能 | 插件内文件 | 上游作品族 |
|---|---|---|
| `architect` | [查看](../bundled/open-pstack/skills/architect/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `arena` | [查看](../bundled/open-pstack/skills/arena/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `automate-me` | [查看](../bundled/open-pstack/skills/automate-me/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `babysit` | [查看](../bundled/open-pstack/skills/babysit/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `benchmark-checklist` | [查看](../bundled/open-pstack/skills/benchmark-checklist/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `blast-radius` | [查看](../bundled/open-pstack/skills/blast-radius/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `bro` | [查看](../bundled/open-pstack/skills/bro/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `correct` | [查看](../bundled/open-pstack/skills/correct/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `create-formal-verification-skill` | [查看](../bundled/open-pstack/skills/create-formal-verification-skill/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `create-verification-skill` | [查看](../bundled/open-pstack/skills/create-verification-skill/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `deslop` | [查看](../bundled/open-pstack/skills/deslop/SKILL.md) | [cursor-team-kit](https://github.com/cursor/plugins/tree/e46364b8be46000b7df0f260550cd712afbb8d36/cursor-team-kit) |
| `figure-it-out` | [查看](../bundled/open-pstack/skills/figure-it-out/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `fix-ci` | [查看](../bundled/open-pstack/skills/fix-ci/SKILL.md) | [cursor-team-kit](https://github.com/cursor/plugins/tree/e46364b8be46000b7df0f260550cd712afbb8d36/cursor-team-kit) |
| `fix-merge-conflicts` | [查看](../bundled/open-pstack/skills/fix-merge-conflicts/SKILL.md) | [cursor-team-kit](https://github.com/cursor/plugins/tree/e46364b8be46000b7df0f260550cd712afbb8d36/cursor-team-kit) |
| `get-pr-comments` | [查看](../bundled/open-pstack/skills/get-pr-comments/SKILL.md) | [cursor-team-kit](https://github.com/cursor/plugins/tree/e46364b8be46000b7df0f260550cd712afbb8d36/cursor-team-kit) |
| `how` | [查看](../bundled/open-pstack/skills/how/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `in-your-own-words` | [查看](../bundled/open-pstack/skills/in-your-own-words/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `interrogate` | [查看](../bundled/open-pstack/skills/interrogate/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `ketchup` | [查看](../bundled/open-pstack/skills/ketchup/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `ketchup-video` | [查看](../bundled/open-pstack/skills/ketchup-video/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `maintain-formal-verification-skill` | [查看](../bundled/open-pstack/skills/maintain-formal-verification-skill/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `maintain-verification-skill` | [查看](../bundled/open-pstack/skills/maintain-verification-skill/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `make-pr-easy-to-review` | [查看](../bundled/open-pstack/skills/make-pr-easy-to-review/SKILL.md) | [cursor-team-kit](https://github.com/cursor/plugins/tree/e46364b8be46000b7df0f260550cd712afbb8d36/cursor-team-kit) |
| `no-comments` | [查看](../bundled/open-pstack/skills/no-comments/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `no-prose` | [查看](../bundled/open-pstack/skills/no-prose/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `poteto-help` | [查看](../bundled/open-pstack/skills/poteto-help/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `poteto-mode` | [查看](../bundled/open-pstack/skills/poteto-mode/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `recall` | [查看](../bundled/open-pstack/skills/recall/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `reflect` | [查看](../bundled/open-pstack/skills/reflect/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `reframe` | [查看](../bundled/open-pstack/skills/reframe/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `setup-pstack` | [查看](../bundled/open-pstack/skills/setup-pstack/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `sharpen` | [查看](../bundled/open-pstack/skills/sharpen/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `show-me-your-work` | [查看](../bundled/open-pstack/skills/show-me-your-work/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `statechart` | [查看](../bundled/open-pstack/skills/statechart/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `swarm` | [查看](../bundled/open-pstack/skills/swarm/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `tdd` | [查看](../bundled/open-pstack/skills/tdd/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `teach` | [查看](../bundled/open-pstack/skills/teach/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `technical-writing` | [查看](../bundled/open-pstack/skills/technical-writing/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `thermo-nuclear-code-quality-review` | [查看](../bundled/open-pstack/skills/thermo-nuclear-code-quality-review/SKILL.md) | [thermos](https://github.com/cursor/plugins/tree/118e73b0e196e4d49d5aade7ce6dd8985a621f68/thermos) |
| `thermo-nuclear-review` | [查看](../bundled/open-pstack/skills/thermo-nuclear-review/SKILL.md) | [thermos](https://github.com/cursor/plugins/tree/118e73b0e196e4d49d5aade7ce6dd8985a621f68/thermos) |
| `thermos` | [查看](../bundled/open-pstack/skills/thermos/SKILL.md) | [thermos](https://github.com/cursor/plugins/tree/118e73b0e196e4d49d5aade7ce6dd8985a621f68/thermos) |
| `typescript-best-practices` | [查看](../bundled/open-pstack/skills/typescript-best-practices/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `unslop` | [查看](../bundled/open-pstack/skills/unslop/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |
| `what-did-i-get-done` | [查看](../bundled/open-pstack/skills/what-did-i-get-done/SKILL.md) | [cursor-team-kit](https://github.com/cursor/plugins/tree/e46364b8be46000b7df0f260550cd712afbb8d36/cursor-team-kit) |
| `why` | [查看](../bundled/open-pstack/skills/why/SKILL.md) | [pstack 与后续增补](https://github.com/michael-denyer/pstack-claude/blob/v0.9.188/NOTICE.md) |

## 辅助许可与文件

保留上游作者提供的许可证、NOTICE、许可附件与运行所需脚本，不是冗余体积。许可列表重合时保留一份原样文本，不删重复署名；历史 NOTICE 引用的原仓库其它文件属于出处而非本插件分发清单。完整上游 NOTICE 中个别未随技能子树带入的路径不表示本插件承诺安装原仓库其它集成。
