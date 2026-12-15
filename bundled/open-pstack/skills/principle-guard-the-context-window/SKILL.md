---
name: principle-guard-the-context-window
description: "上下文快满时用。把大量输出交给子代理处理，主线只保留摘要。"
user-invocable: false
disable-model-invocation: true
---

# Guard the Context Window

**Why:** Context overflow degrades reasoning quality, creates compression artifacts, and halts progress.

**Pattern:**
- **Size phases and cap scope.** Limit files per phase, set turn budgets, account for mechanism costs.
