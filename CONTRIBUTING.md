# Contributing to Skill Center

Thanks for helping improve Skill Center.

## Development

Requirements: Node.js 20+.

```bash
git clone https://github.com/glimmer-hey/skill-center.git
cd skill-center
node --test tests/*.test.mjs
```

To try it in DeepSeek Harness, install the folder through the plugin manager (`plugin_manager install_bundle` with the absolute path to this directory) or from the GUI **Plugins → Add plugin**.

## Guidelines

- Keep it zero-build: the plugin is plain ESM JavaScript and a client ESM file; no external runtime dependencies.
- Never hard-code machine-specific paths, usernames or profile names in plugin code or tests.
- Deletions go to the system Trash; never `rm` user skills from plugin code.
- Preserve the dual-index behavior: source hierarchy has the master switches; function-scene index has only the category list and no group master switches.
- Add or update a test under `tests/` for every behavior change.
- Keep user-facing copy in Chinese with an English `locale` equivalent.

## Pull requests

Describe scope, verification steps and any user-visible changes. By contributing you agree your changes are licensed under the MIT License.
