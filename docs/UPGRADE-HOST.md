# 换宿主版本后的核对 / Host Upgrade Checklist

`engines.DSH` 的上界固定放在「当前大版本 +1」，所以宿主升级（含预览版、rc）不会再被闸门挡住。
代价是：一旦宿主接口变动，插件会**装上但不工作**，这比被拒绝安装更难发现。因此换宿主版本后按本页从上到下跑一遍，
任何一项读不出预期，先回滚宿主，不要在现场改插件。

页面里的路径都是占位符原形；命令里的 `<端口>` 用宿主当次实际端口替换（每次重启会变）。

## 0. 升级前先留后路

1. 记下升级前基线：`curl -s http://127.0.0.1:<端口>/api/skill-center/health` 的 `total`。这个数只看「升级前后有没有变」，所以按你升级前读到的为准；本机 2026-12-27 是 `77`。
2. 确认手里还有旧版宿主安装包，能回滚。

## 1. 插件是否还活着

```bash
curl -s http://127.0.0.1:<端口>/api/skill-center/health
```

预期：`{"ok":true,...,"total":<升级前数字>,"node":"...","zstd":true}`。

- 只有 `401`：路由没注册 → 插件没加载或加载失败，先去插件管理看报错。
- 返回 200 但 `total` 变小：快照少了一批技能，继续第 3 项。

## 2. 工作区存储形态（v3 起：项目行与隔离一起静默失效）

宿主 0.4.0 起 `workspace` 存储域是**版本 3**：工作区不再记一个目录，改为 `defaultEnvironmentId` 指向 `environments` 表里的一条环境，
目录在该条记录的 `resources` 里（`kind: "dir"`，第一条是主目录）。

插件按老字段 `row.path` 读会读到 **0 条**，后果比「少几个技能」严重得多：界面一行项目都没有，
而 `scopeHidesAt` 在「查不到工作区」时直接放行，于是隔离对所有会话失效；同时 `/health` 与 `/snapshot` 全部正常，最难发现。

```bash
curl -s http://127.0.0.1:<端口>/api/skill-center/scope-suggest \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log("units",j.units,"profiles",(j.profiles||[]).length)})'
```

预期：`units` 大于 0，且与侧边栏里的顶层目录行数对得上。

- `units` 为 0：先看 `~/.DSH/storages/workspace.json`。`tables.workspaces` 的记录里没有 `path` ＝ 已经是 v3；
  再确认每条记录的 `defaultEnvironmentId` 在 `tables.environments` 里能找到，且 `resources` 里有绝对路径。
- 宿主也提供 `ctx.workspaceRegistry.environments.mainDirectory(id)` 读同一个值，但本插件不 import 宿主内部包，仍走文件读取；
  改动只该落在 `lib/workspaces.js` 的 `workspaceDirectories`，不要为此引入宿主依赖。

## 3. provider 是否还注册成功

```bash
curl -s http://127.0.0.1:<端口>/api/skill-center/snapshot \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);const m={};for(const k of j.skills)m[k.source]=(m[k.source]||0)+1;console.log(m)})'
```

预期：`custom` = 包内 69 个 open-pstack 技能 + 自有根里新增的（收归、市场安装、新建）——本机当前是 72，多出的 3 个来自 `skill-center-skills`。
`custom` 比 69 还少、或整类缺失，说明 `registerProvider` 那一层变了，插件等于空壳。

## 4. 作用域过滤是否还生效

```bash
curl -s "http://127.0.0.1:<端口>/api/skill-center/snapshot?cwd=<某个工作区绝对路径>" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).total))'
```

预期：带 `cwd` 的总数**小于**不带 `cwd` 的总数，差值等于这台工作区被隔离掉的技能数（在隔离页能读出该行的勾选结果）。
两个数字相等 = 没有隐藏任何技能，要么本来一条规则都没有，要么就是第 2 项那个工作区读取坏了；前者去隔离页看有没有勾选，不要凭数字猜。

## 5. 三条写入接口是否还能用

```bash
# 读：市场回读，只读，安全
curl -s http://127.0.0.1:<端口>/api/skill-center/market-audit
# 写：把某个技能在当前工作区隐藏，再恢复
curl -s -X POST -H 'content-type: application/json' \
  -d '{"names":["<技能名>"],"root":"<工作区绝对路径>","visible":false}' \
  http://127.0.0.1:<端口>/api/skill-center/set-scope-at
```

预期：`market-audit` 返回 `{ok:true,rows:[...]}`；`set-scope-at` 返回 `changed` 里有该技能。
随后到 `~/.DSH/skill-center/state.json` 里确认 `scopes` 出现 `except` 条目，再用 `visible:true` 还原并确认 `scopes` 回到原样。

## 6. 界面

在宿主里打开技能中心，逐项确认：

- 单页 + 三个页签（技能总览 / 技能市场 / 技能管理）
- 顶栏五个控件（搜索 / 分类 / 来源 / 可见范围 / 状态）
- 统计五格（技能总数 / 模型可调用 / 模型不可调用 / 范围有限制 / 目录占用）
- 动作组四个：重新扫描 / 新建技能 / 从链接安装 / 统计调用
- 见不到技能列表而是空白：就是历史上那个「主面板零节点」问题，先拿前端异常栈，不要盲改结构

## 7. 会话日志格式（影响调用统计）

```bash
zstd -dc ~/.DSH/sessions/<项目目录>/<会话目录>/session.v4.jsonl.zstd | head -1
```

预期首行是 `{"type":"session","version":4,...}`，且日志里有 `{"type":"tool/call",...,"data":{"name":"skill",...}}`。

- `version` 变成 5 或字段改名：`lib/usage-scan.js` 的解析假设失效，调用统计会静默变 0。改解析，不要改判定口径。
- 宿主 Node 不再提供 `zlib.createZstdDecompress`：`/health` 的 `zstd` 变 `false`，统计接口会返回 `ZSTD_UNAVAILABLE`。

## 8. 收尾

全部通过后，把本节实测的宿主版本号写进 `README.md` 的「宿主版本」一行（「实测基线」）。
只要有一项没过，就把 `engines` 上界收回到出问题那个大版本之前，并在 CHANGELOG 里写清现象，不要靠猜修。
