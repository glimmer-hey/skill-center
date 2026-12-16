# Changelog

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
