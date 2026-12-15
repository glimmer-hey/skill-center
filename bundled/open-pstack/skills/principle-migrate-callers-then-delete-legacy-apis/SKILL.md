---
name: principle-migrate-callers-then-delete-legacy-apis
description: "新内部 API 上线而旧调用方还在时用。在同一轮里迁移调用方并删掉旧 API。"
user-invocable: false
disable-model-invocation: true
---

# Migrate Callers Then Delete Legacy APIs

- Update tests to assert the new contract, and delete tests that only protect pre-refactor implementation details

**When this applies:**
- No external users depend on backward compatibility
- The project can absorb coordinated breaking changes
- The new API is part of a simplification or refactor initiative
