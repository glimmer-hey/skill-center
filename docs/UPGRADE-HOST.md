# 换宿主版本后的核对 / Host Upgrade Checklist

`engines.DSH` 的上界固定放在「当前大版本 +1」，所以宿主升级（含预览版、rc）不会再被闸门挡住。
代价是：一旦宿主接口变动，插件会**装上但不工作**，这比被拒绝安装更难发现。因此换宿主版本后按本页从上到下跑一遍，
任何一项读不出预期，先回滚宿主，不要在现场改插件。

页面里的路径都是占位符原形；命令里的 `<端口>` 用宿主当次实际端口替换（每次重启会变）。

## 0. 升级前先留后路

1. 记下升级前基线：`curl -s http://127.0.0.1:<端口>/api/skill-center/health` 的 `total`（本机为 `85`）。
2. 确认手里还有旧版宿主安装包，能回滚。

## 1. 插件是否还活着

```bash
curl -s http://127.0.0.1:<端口>/api/skill-center/health
```

预期：`{"ok":true,...,"total":<升级前数字>,"node":"...","zstd":true}`。

- 只有 `401`：路由没注册 → 插件没加载或加载失败，先去插件管理看报错。
- 返回 200 但 `total` 变小：快照少了一批技能，继续第 2 项。

## 2. provider 是否还注册成功

```bash
curl -s http://127.0.0.1:<端口>/api/skill-center/snapshot \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);const m={};for(const k of j.skills)m[k.source]=(m[k.source]||0)+1;console.log(m)})'
```

预期：`custom` 为 `69`（包内原地服务的 open-pstack 技能），其余为宿主自带与其他插件。
`custom` 为 0 或缺失，说明 `registerProvider` 那一层变了，插件等于空壳。

## 3. 作用域过滤是否还生效

```bash
curl -s "http://127.0.0.1:<端口>/api/skill-center/snapshot?cwd=<某个工作区绝对路径>" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).total))'
```

预期：与不带 `cwd` 的总数相同（当前没有限定作用域的技能）。若某技能被设为「除勾选的之外可见」，
这台工作区的总数应比全局少 1。数字与设置不符，就是 provider 的 `cwd` 传参变了。

## 4. 三条写入接口是否还能用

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

## 5. 界面

在宿主里打开技能中心，逐项确认：

- 单页 + 三个页签（技能总览 / 技能市场 / 技能管理）
- 顶栏五个控件（搜索 / 分类 / 来源 / 可见范围 / 状态）
- 统计五格（技能总数 / 模型可调用 / 模型不可调用 / 范围有限制 / 目录占用）
- 动作组四个：重新扫描 / 新建技能 / 从链接安装 / 统计调用
- 见不到技能列表而是空白：就是历史上那个「主面板零节点」问题，先拿前端异常栈，不要盲改结构

## 6. 会话日志格式（影响调用统计）

```bash
zstd -dc ~/.DSH/sessions/<项目目录>/<会话目录>/session.v4.jsonl.zstd | head -1
```

预期首行是 `{"type":"session","version":4,...}`，且日志里有 `{"type":"tool/call",...,"data":{"name":"skill",...}}`。

- `version` 变成 5 或字段改名：`lib/usage-scan.js` 的解析假设失效，调用统计会静默变 0。改解析，不要改判定口径。
- 宿主 Node 不再提供 `zlib.createZstdDecompress`：`/health` 的 `zstd` 变 `false`，统计接口会返回 `ZSTD_UNAVAILABLE`。

## 7. 收尾

全部通过后，把本节实测的宿主版本号写进 `README.md` 的「宿主版本」一行（「实测基线」）。
只要有一项没过，就把 `engines` 上界收回到出问题那个大版本之前，并在 CHANGELOG 里写清现象，不要靠猜修。
