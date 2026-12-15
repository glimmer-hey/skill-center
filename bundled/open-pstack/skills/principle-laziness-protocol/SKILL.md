---
name: principle-laziness-protocol
description: "重构、评估 diff 大小，或想加抽象层时用。倾向删除，做能解决问题的最小改动。"
user-invocable: false
disable-model-invocation: true
---

# Laziness Protocol

- **Consolidate decisions.** Do not repeat the same choice in several places. Put it behind one source of truth and pass the result as a simple flag.
- **Minimize the diff.** Make the smallest change that solves the problem. Fewer lines beat "elegant" boilerplate.
