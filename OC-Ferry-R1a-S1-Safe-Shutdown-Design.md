# OC Ferry R1a-S1 — Windows Safe Shutdown Minimal Fix Design

**文档类型：** 只读研究与方案设计（本次为审核意见驱动的最小修订）。本文不构成实施授权。
**原始日期：** 2026-11-24　**本次修订日期：** 2026-11-24
**任务标识：** OC Ferry R1a-S1（基于已完成的退出生命周期调查）
**提交物：** 本文件；本次任务只修订该报告，未新增任何其他文件。原报告中的有效研究、源码证据、技术分析与设计内容全部保留。

**权限声明：** 本次仅阅读现有报告与必要源码、修订本报告并做技术一致性检查；未修改任何源码、配置、测试、安装器或数据文件；未安装依赖；未构建；未启动/停止/重启任何实例；未执行 shutdown、模型同步或数据清理；未删除或修改 `.oc-ferry.lock`、`service.pid`、`status.json`、`models.json`；未执行 Git 写操作；未创建 Memory note、隐藏文件、内部日志或其他报告。

**证据标签（全文统一使用）：**

| 标签 | 含义 |
|---|---|
| `[OFFICIAL]` | Windows / Electron / Node.js 官方文档明确保证的行为，附来源 |
| `[SOURCE]` | OC Ferry 当前源码可直接证明的行为，附文件:行号 |
| `[UNVERIFIED]` | 需要真实 Windows 运行时验证、本次未验证的假设 |
| `[PROPOSED]` | 本文建议新增的行为，尚未批准、尚未实施 |

严禁把这四类混为一谈。特别是：`[OFFICIAL]` 不等于本项目的实际行为，`[PROPOSED]` 不等于已经存在。

---

## 0. 结论先行

1. **根因（最有证据支持）：** Windows 会话结束时，Electron 不会发出 `app` 的 `before-quit` / `will-quit` / `quit` `[OFFICIAL]`；本项目把全部清理逻辑挂在 `window.on('session-end')` 触发的 `app.quit()` 链路上 `[SOURCE]`，而 `session-end` 触发时已无法阻止会话结束 `[OFFICIAL]`；在 R1a 的 `--hidden` 模式下根本没有 BrowserWindow，因此连这个过晚的钩子都不存在 `[SOURCE]`。结果：后端可能在收不到任何请求的情况下被强杀，或收到信号后进入 `shutdown()` / `syncModels()` 但来不及完成。
2. **可观测性根因：** 主进程把子进程的任意 `exit` 事件都当作"清理成功" `[SOURCE]`；后端从不向主进程发送任何 IPC 消息 `[SOURCE]`；`child_process.send()` 的 callback 只证明消息已写入通道，不证明子进程收到或处理 `[OFFICIAL]`。因此当前架构**在原理上无法区分**成功、失败、超时、断连和异常退出。
3. **唯一推荐的最小实施方案（S1，经五项 + 四项审核修订后仍为两文件）：** 在 `desktop/main.cjs` 与 `src/main.js` 两个文件内引入带 `requestId` 的 shutdown ACK 协议；成功必须同时满足"收到匹配本次 requestId 的 `result.ok=true`（其定义已包含 outcome 落盘确认 `persisted=true`）"和"随后观察到该子进程 `exit` 且 `code===0`、无 signal"，`exit` 单独出现只作异常信号；旧字符串回退只触发、不确认；普通托盘退出有界等待，超时/失败仍强制退出但如实标记。**S1 不修改锁恢复、不重构 try/finally、不触碰 sync.js/atomic.js。**
4. **必须诚实说明的限制：** Windows 会话结束没有可靠的异步清理窗口 `[OFFICIAL]`。任何"等待后端完成"的方案在会话结束时都可能失败。"下次启动识别上次中断并自愈"属于 **S2**，不是 S1 的能力，也不得写成 S1 的保证；`preventDefault()` 同样不能作为保证。因此 S1 解决的是**普通托盘退出的可判定性**，而**不**解决也不宣称解决"Windows 关机/重启/注销期间完成清理"——后者在平台上不可保证。`--hidden` 模式下无 BrowserWindow，不能依赖任何 BrowserWindow 会话事件。S1/S2/S3 的能力边界见 §4.1。
5. **`clean-success` 的证明范围（四项修订）：** 仅表示本次 S1 协议覆盖的清理步骤成功、result 的 `requestId` 与当前请求匹配、随后该子进程 `exit.code===0` 且无 signal、且 `persisted=true` 已满足；**不证明**备份文件完整性、`.oc-ferry.lock` 一定释放、所有 Runtime/OpenCode 子进程均已关闭、Windows 会话结束期间完成清理、S2 恢复能力已经实现（§2.3、§3.2、§11）。

**累计修订摘要（五项审核问题 + 四项最小修订）：** ① `syncPublished()` 成败按"本次调用的返回值"闭环判定，并承认两文件在"子步骤级确认"上的能力边界（§2.5）；② 旧版本回退明确为"仅触发、不确认"，旧协议不可凭 exit 0 判成功（§2.1、§3.2）；③ 收回"Windows 统一约 5 秒"表述，明确 S1 范围只限托盘退出（§4、§6）；④ Restart reason 由 `action('restart')` 路径显式传参，不再用 `quitting` 推断（§3.1、§8.1）；⑤ 定义 15 s 软/20 s 硬截止的精确动作、result 与 exit 的竞态、`settle()` 单飞与"匹配 requestId 的成功结果 + 退出条件"双条件（§3.2、§3.3）；⑥ 明确 S1/S2/S3 能力边界，§5 恢复内容整体归 S2（§0、§4.1、§5）；⑦ 补齐全结构化请求已处理、ACK 丢失、补发旧字符串且后端已 `stopping` 时的重复请求处理（§2.1、§2.3、§8、§9、§11）；⑧ 收紧 `syncPublished` 合法/失败/skipped/未知返回值判定，并要求 outcome 落盘确认：`persisted=false` → `result.ok=false`（§2.5、§8.2、§11）；⑨ 严格限定 `clean-success` 仅证明 S1 覆盖范围（§2.3、§3.2、§6、§9、§13）。修订后一致性检查见 §7.1(4)。

---

## 1. 当前退出失败根因摘要

### 1.1 触发链（源码事实）

| 步骤 | 位置 | 行为 | 标签 |
|---|---|---|---|
| 托盘退出 | `desktop/main.cjs:65` | `click: () => app.quit()` | `[SOURCE]` |
| 窗口关闭 | `desktop/main.cjs:28-30` | `close` → `preventDefault()` + `hide()`，不等于退出 | `[SOURCE]` |
| 会话结束钩子 | `desktop/main.cjs:32` | `window.on('session-end', () => app.quit())`，仅存在于 BrowserWindow 内 | `[SOURCE]` |
| 退出拦截 | `desktop/main.cjs:172-178` | `before-quit` → `preventDefault()` → `quitting=true` → `stopService().finally(() => { mayQuit=true; app.quit(); })` | `[SOURCE]` |
| 停止服务 | `desktop/main.cjs:152-165` | 清 timer；`service.send('shutdown', () => {})`；`Promise.race([exit, 20s])`；超时 `taskkill /PID /T /F` | `[SOURCE]` |
| 后端清理 | `src/main.js:430-450` | `stopping` 守卫 → abort → `syncPublished([])` → `runtime.stop()` → drain → flush → `process.exit(code)` | `[SOURCE]` |
| 后端信号 | `src/main.js:451-456` | `message`/`disconnect`/`SIGTERM`/`SIGINT`/异常 → `shutdown()` | `[SOURCE]` |

### 1.2 平台保证与冲突点

- `app` 的 `before-quit`、`will-quit`、`quit` 在 Windows 上因系统关机/重启/用户注销而关闭应用时**不会触发** `[OFFICIAL]`（Electron API 文档，三个事件下均注明 "On Windows, this event will not be emitted if the app is closed due to a shutdown/restart of the system or a user logout."）。
- `BrowserWindow` 的 `session-end` 只在 Windows 上触发；文档原文："Once this event fires, there is no way to prevent the session from ending." `[OFFICIAL]`
- `BrowserWindow` 的 `query-session-end`（Electron 35 起加入，因此 44.4.5 包含）可以用 `event.preventDefault()` 延迟关机，但文档明确"generally best to respect the user's choice to end the session" `[OFFICIAL]`（Electron 35 发布说明 + BrowserWindow API）。
- `app` 对象没有 `session-end` 或 `query-session-end` 事件 `[OFFICIAL]`；`powerMonitor` 的 `shutdown` 事件仅 Linux/macOS `[OFFICIAL]`。
- 结论：在 Windows 上，普通窗口模式只有一个**过晚**的 `session-end` 钩子；`--hidden` 模式下没有 BrowserWindow，因此**没有任何 Electron 层的会话结束钩子** `[SOURCE]+[OFFICIAL]`。这是 R1a 引入的结构性盲区（R1a 让 `window` 保持 undefined，见 `desktop/main.cjs:18,206`）。
- Windows 侧：`WM_QUERYENDSESSION` 要求应用立即返回，把清理推迟到 `WM_ENDSESSION`；该文档描述"5 秒后系统显示阻止关机的应用信息并允许用户终止"这一窗口行为；critical shutdown 无法被阻止 `[OFFICIAL]`（Microsoft Learn, WM_QUERYENDSESSION / WM_ENDSESSION）。**该 5 秒描述不等同于所有 Windows 场景、所有应用类型都能获得 5 秒异步清理时间**（详见 §4.1 修订）；可用时间属 `[UNVERIFIED]`。因此不存在可依赖的长异步清理窗口。

### 1.3 可观测性缺口（为什么"清理未完成"无法被发现）

- `desktop/main.cjs:157` 使用 `service.send('shutdown', () => {})`，callback 为空；Node 文档原文：callback "is invoked after the message is sent but before the child process may have received it"，参数仅为 `null` 或 `Error` `[OFFICIAL]`。它既不确认收到，也不确认处理成功。
- `desktop/main.cjs:155,158` 以 `service.once('exit', resolve)` 为唯一完成信号，且 `exited.then(() => true)` **忽略退出码与信号** `[SOURCE]`。因此崩溃、`taskkill /F`、正常 `process.exit(0)`、`process.exit(1)` 全部被判定为"成功"。
- 后端 `src/main.js` 中不存在任何 `process.send(...)` `[SOURCE]`（grep 结果：仅有 `process.on('message', ...)`）。主进程不可能知道 `syncPublished([])` 或 `runtime.stop()` 的结果。
- `syncPublished()`（`src/main.js:100-113`）把错误吞进 `sync.error` 后返回，不抛异常 `[SOURCE]`；`shutdown()` 中 `await syncPublished([])` 无法向上报告失败。
- Node 文档：`exit` 事件触发时 stdio 可能仍未关闭；`close` 才在 stdio 关闭后触发 `[OFFICIAL]`。`exit` 本身不代表任何清理完成语义——这是"不要用 exit 判定清理成功"的官方依据。

### 1.4 与用户已提供现场证据的一致性

用户提供的"后端曾进入 `shutdown()` 和 `syncModels()`，但清理未完成"与上述分析一致：`syncModels` 调用点在 `src/main.js:439` 的 `syncPublished([])`，而该调用之后还有 `runtime.stop()`、多个 await 与 flush（`src/main.js:440-446`）。进程在任意一步被 OS 或主进程 20 秒超时后的 `taskkill /F` 终止，都会留下中间态，而主进程仍会记为成功 `[SOURCE]+[INFERRED-from-SOURCE]`（推断部分未运行时验证）。

---

## 2. 后端 shutdown ACK 协议设计 `[PROPOSED]`

### 2.1 传输与兼容性

- 复用现有 `child_process.fork` 建立的 IPC 通道 `[SOURCE]`：**不引入新传输、不新增第二个服务管理架构**。
- 所有新消息为 JSON 对象，含 `v`、`type`、`requestId`、`seq`、`at`；主进程与后端都按 `requestId` 过滤、按 `seq` 丢弃乱序/重复。
- **向后兼容（版本错配场景，修订）：** 新后端继续接受旧的字符串 `'shutdown'`；新主进程先发结构化请求，若在短窗口（建议 500–800 ms）内没有收到 `ack`，再补发一次旧字符串。**该回退仅代表"尝试触发旧版本退出"，不代表能够确认旧版本后端完成清理**；其唯一作用是避免版本混用时永久挂住。
- **回退时的重复请求处理（四项修订，完整场景，`[PROPOSED]`）：**
  1. 主进程发送结构化 `shutdown.request(requestId=R)` 并启动 500–800 ms 的 ACK 观察窗；该窗口**不重置** 15 s / 20 s 截止，也不创建新的 requestId。
  2. 若新后端已收到 R 并进入 `stopping`，但 `ack` 丢失或主进程尚未安装监听器而未记录，则主进程在观察窗后补发旧字符串 `'shutdown'`，置 `legacyFallbackSent=true`。
  3. 新后端的 `message` 处理器收到字符串时：若 `stopping===false` 且无活动 requestId，按旧协议触发一次 `shutdown()`（无 requestId、无 result、不可确认）`[SOURCE]`（当前行为 `src/main.js:451-456`）；若 `stopping===true`，**不得**再次调用 `shutdown()`，**不得**覆盖或重置 `shutdownState.requestId` / `currentRequestId`，**不得**生成第二个独立 shutdown 流程，只回 `ack{status:'duplicate', requestId:R}` 或 `progress{stage:'legacy-fallback', state:'duplicate', requestId:R}`（新增行为，`[PROPOSED]`）。
  4. 主进程收到任何 duplicate 消息仍按 R 归属处理；`legacyFallbackSent` 本身既不创建 requestId，也不进入 `clean-success`。若后续收到匹配 R 的 `result` 且 exit 条件满足，成功来自**原结构化协议**，**不是**来自回退。
  5. 若始终没有匹配 R 的 `result`，终态只能是 `legacy-triggered-unconfirmed`（或 `backend-exited` / `wait-timeout`），**绝不允许**仅凭回退、duplicate ack 或 exit code 0 判成功。
  - 当前源码只有 `stopping` 守卫可复用；requestId 保留、duplicate 回执与 `legacyFallbackSent` 均为新增设计，尚未实施 `[PROPOSED]`。Node IPC 通道有序，故"ACK 丢失"更可能源于主进程监听/过滤时机而非通道丢包，但本设计仍按防御性场景处理 `[UNVERIFIED]`。
- **新旧协议的结果可确认性必须分开定义（修订）：**

| 协议路径 | 可确认的结果 | 不可确认的结果 |
|---|---|---|
| 新协议（结构化 requestId） | 请求进入通道（`send` callback）；后端收到（`ack`）；阶段进展（`progress`）；后端自报最终结论（`result`，含 `persisted`）；后端实际退出（`exit` 的 code/signal） | callback 不代表"已收到/已处理"；`result` 未送达主进程时，后端自报的结论不可确认；后端未自报时，退出码 0 不代表清理完成 |
| 旧协议（字符串 `'shutdown'`） | 旧后端进程确实退出（观察到 `exit`）；退出 code/signal 可作诊断；端口释放可作事实 | `syncPublished([])` 是否成功、`runtime.stop()` 是否完成、flush 是否落盘、备份是否写完整、outcome 是否持久化；**exit code 0 也不等于完整清理成功** `[SOURCE]`（旧后端 `shutdown()` 忽略 `syncPublished` 返回值，且无任何结果消息）；duplicate ack 不构成成功确认 |

因此，**仅在没有任何匹配原 `requestId` 的新协议 result 时**，回退路径的主进程终态才固定为 `legacy-triggered-unconfirmed`（或明确的 `legacy-exit-observed`），**绝不允许**仅凭回退、duplicate ack 或 exit code 0 进入 `clean-success` / 写 `result.ok=true`；若原结构化请求实际已被处理，成功仍必须由匹配 `requestId` 的 result + exit 双条件证明（§3.2）。

### 2.2 消息结构示例

主进程 → 后端（请求）：
```json
{
  "v": 1,
  "type": "shutdown.request",
  "requestId": "7f3c1e6a-...",
  "reason": "tray",
  "attempt": 1,
  "budgetMs": 15000,
  "issuedAt": "2026-11-24T13:40:00.000Z"
}
```
`reason` 取 `tray` / `restart` / `session-end` / `signal`。

后端 → 主进程（收到确认）：
```json
{
  "v": 1, "type": "shutdown.ack", "requestId": "7f3c1e6a-...",
  "seq": 1, "status": "accepted", "stopping": true,
  "at": "2026-11-24T13:40:00.012Z"
}
```
重复请求时 `status: "duplicate"`，并附上当前状态或已缓存的 result，绝不重复执行清理。

后端 → 主进程（阶段结果，每阶段 start + ok/fail 两条）：
```json
{
  "v": 1, "type": "shutdown.progress", "requestId": "7f3c1e6a-...",
  "seq": 3, "stage": "cleanup-models", "state": "ok",
  "detail": { "target": "workbuddy", "changed": true },
  "at": "2026-11-24T13:40:00.180Z"
}
```
阶段集合：`prepare`、`cleanup-models`、`stop-runtime`、`drain`、`flush-state`、`finalize`。

后端 → 主进程（最终结果，唯一权威）：
```json
{
  "v": 1, "type": "shutdown.result", "requestId": "7f3c1e6a-...",
  "seq": 11, "ok": true, "exitCode": 0,
  "stages": ["prepare:ok", "cleanup-models:ok", "stop-runtime:ok", "drain:ok", "flush-state:ok"],
  "cleanupModels": "ok",
  "residue": [],
  "persisted": true,
  "at": "2026-11-24T13:40:00.640Z"
}
```
`ok=false` 时 `residue` 列出未完成阶段名，例如 `["cleanup-models:fail"]`。
`cleanupModels` 取 `ok` / `fail` / `skipped`，含义见 §2.5；它是本次 `syncPublished([])` 返回值的判定结果，**不是**对 `state.sync.error` 或 `status.json` 的读取。`persisted` 表示本次 shutdown outcome 已通过 `src/main.js` 内的直写步骤确认落盘；四项修订后 **`persisted:false` 时 `result.ok` 必须为 false**，`residue` 加入 `flush-state:fail`，主进程只能判 `clean-failure`，不得判 `clean-success`，也不得声称退出结果已持久化（§2.5、§3.2、§11）。

### 2.3 逐项回答研究问题

1. **如何确认收到：** 后端在 `shutdown()` 入口、设置 `stopping=true` 之后立即 `process.send(ack)`。`ack.status=accepted` 表示进入清理。
2. **如何报告开始：** `ack` 本身就是"shutdown 开始"信号；紧随其后是首个 `progress{stage:'prepare', state:'start'}`。
3. **如何报告各阶段结果：** 每个阶段包一层 `reportStage(name, async fn)`，发出 `start`，成功/失败后发 `ok`/`fail`，失败原因写入 `detail`（不含敏感信息）。映射到现有 `src/main.js:433-446` 的六个清理块。
4. **如何报告最终成功/失败：** `shutdown.result`。**只有在所有 await 结束后、且 `process.exit` 之前发送**；`result.ok=true` 还必须满足 `persisted===true`（四项修订，§2.5），否则强制 `ok=false`。发送时等待 `send` 的 callback（仅表示写入通道成功）后再退出，降低结果丢失概率 `[OFFICIAL]+[UNVERIFIED]`（callback 后主进程是否处理完仍无法保证，需运行时验证）。
5. **主进程区分八种状态：**

| 状态 | 触发条件 | 主进程判定 | 是否算"清理成功" |
|---|---|---|---|
| 请求已发送 | `send()` callback 为 `null` | 仅写入通道 `[OFFICIAL]`，不是收到 | 否 |
| 请求已收到 | `ack{status:accepted}` 且 requestId 匹配 | 后端进入清理 | 否 |
| 清理进行中 | 收到 `progress` | 记录阶段 | 否 |
| 清理成功 | 匹配本次 requestId 的 `result.ok===true`（含 `persisted===true`），随后同一子进程 `exit.code===0` 且无 signal | 唯一成功判据；`exitCode` 字段仅为后端自报诊断，不替代实际 `exit` 事件 | **是（仅限 S1 覆盖范围，见下方）** |
| 清理失败 | `result.ok===false`（含 `persisted:false`、`cleanupModels=fail`、未知/非法返回值），或 `result.ok===true` 但实际 `exit.code!==0` / 有 signal | 按失败处理，记录 residue；`ok=false` 时退出码为 1 | 否 |
| 等待超时 |  deadline 到仍未收到 result | 记录超时，强制退出 | 否 |
| IPC 意外断开 | `disconnect` 早于 result | 记录断连 | 否 |
| 后端异常退出 | `exit` 早于 result，或 `error` 事件 | 记录异常退出，绝不算成功 | 否 |

**`clean-success` 的证明范围（四项修订）：** 仅证明 ①本次 S1 协议覆盖的清理阶段获得成功结果；② result 的 `requestId` 与当前请求匹配；③随后该子进程 `exit.code===0` 且无 signal；④持久化要求已满足（§2.5 的 `persisted=true`）。它**不证明**备份文件完整性、`.oc-ferry.lock` 一定释放、所有 Runtime/OpenCode 子进程均已关闭、Windows 关机/重启/注销期间完成清理、S2 恢复能力已经实现。以上边界必须在 §11 验收中逐项检查。

6. **失败时是否仍退出 / 保留什么数据：** 仍然退出（不允许挂住，必须有界）；后端以非零码退出，**尽力**写入 outcome：若写入失败则 `persisted=false`、`result.ok=false` 并记 `flush-state:fail`，不得声称结果已持久化。必须保留：用户自有 WorkBuddy/DSH 条目、备份文件、`api-key`、`settings.json`、`probe-cache.json`、`.oc-ferry.lock` 归属信息。绝不因为"清理失败"而删除用户数据或扩大清理范围。
7. **ACK 丢失、重复请求、重复 shutdown、消息乱序：**
   - ACK 丢失：主进程不阻塞在 ACK 上，以 result / exit / deadline 为终止条件；ACK 只用于 UI 与早期诊断。
   - 重复请求：后端保留 `{requestId, phase, result}` 状态；相同 requestId → 重发 ack/缓存 result，不重复执行；不同 requestId 且 `stopping` → 回 `ack{status:'duplicate'}` 并附当前状态；这是复用现有 `stopping` 守卫（`src/main.js:431`），不是新增第二套状态机。
   - 重复 shutdown / 旧字符串回退：由 `stopping` 守卫 + requestId 双重保证幂等；`stopping===true` 时旧字符串只回 duplicate，不重复执行、不重置 requestId、不生成第二流程（§2.1 `[PROPOSED]`）。
   - 乱序：IPC 通道本身有序，但仍用 `seq` 做防御性丢弃（`seq <= lastSeq` 忽略）。
   - `disconnect`/信号路径：后端仍调用同一 `shutdown()`（带 `reason`，无 requestId），尽力持久化 outcome；此时通道已断，不再尝试发送 result `[SOURCE]+[PROPOSED]`。
8. **避免仅凭 exit 判定成功：** 见 2.3 第 5 项。`exit` 处理器改写为：若已收到匹配且 `ok=true` 的 result → 确认成功；否则一律记为"异常退出/未确认"，即使退出码为 0。

### 2.4 后端"异步任务完成条件" `[PROPOSED]`

`shutdown.result` 只在以下条件全部满足时发送：
- `syncPublished([])` 的 promise 已 resolve，且返回值符合 §2.5 的合法成功形状（`changed` 与 `count` 同时存在且类型正确，无 `error` / `skipped`）；
- `runtime?.stop()` 已 resolve；
- `refreshing` 与 `probeTask` 已 settle；
- `syncWrites`、`probeCache.flush()`、`statusWrites` 已 resolve；
- 上述 outcome 已通过 `src/main.js` 内新增的 `persistOutcome()` 复用现有 `atomicWrite` 直接写 `status.json` 并确认成功；当前 `update()` 捕获写失败仅 `console.error`，所以 `await statusWrites` 不构成持久化证据 `[SOURCE]`；新增确认属 `[PROPOSED]`。

任一阶段失败/超时 → `ok=false`，列出 residue，仍发送 result，仍退出。注意：**本方案不在 S1 中把整个 `shutdown()` 重构成 try/finally**；失败即"未确认"，靠超时兜底，足够安全。try/finally 结构重构属于后续阶段，独立验收。

### 2.5 `syncPublished()` 成败检测闭环（新增，针对审核问题 1）

**源码确认（`src/main.js:100-113`，`[SOURCE]`）：**
- `syncPublished(published)` 返回一个 promise（`syncWrites` 链的尾部），链内 `sync` 的取值为三种之一：
  1. `FERRY_NO_SYNC==='1'` → `{ skipped: true, count, target }`；
  2. `await writePublished(active, published)` 成功 → `writePublished` 的返回值，WorkBuddy 路径为 `syncModels()` 的 `{ changed, count, backup? }` 或 `{ changed:false, count }`；
  3. `writePublished` 抛错 → `catch (e) { sync = { error: e.message, target: active } }`，**不向外抛出，promise 仍然 resolve**。
- 链内随后执行 `update({ sync: { ...sync, time } })`，该写入经 `statusWrites` 串行化、异步落盘（`src/main.js:49-54`），**与本次调用的返回值不是同一个对象，也不保证在返回时已写入磁盘**。
- `state.sync` 是全局共享字段：任何一次 `syncPublished` 调用（导入、目标切换、轮末自动同步、启动自愈）都会覆盖它。因此 `state.sync.error` / `status.json.sync.error` **可能来自历史调用，不能证明本次失败**；反过来，本次失败也可能被后续调用覆盖成"无 error"。

**结论：Promise resolve 不能作为同步成功证据；`state.sync.error` 不能作为本次失败证据。** 唯一可靠的本次结论来源是 `await syncPublished([])` 的返回值本身。

**判定算法（在 `src/main.js` 的 `shutdown()` 内实现，`[PROPOSED]`；返回值形状为 `[SOURCE]`）：**

```
const sync = await syncPublished([]);   // 本次调用的直接返回值；Promise resolve 不作为成功证据
let cleanupModels;

function hasErrorField(s) {
  return !!s && typeof s === 'object' && !Array.isArray(s) && 'error' in s;
}

function isLegalSuccess(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
  if (hasErrorField(s)) return false;                          // 任何 error 字段（空串/非字符串）一律失败
  if (s.skipped === true) return false;
  if (typeof s.changed !== 'boolean') return false;
  if (!Number.isInteger(s.count) || s.count < 0) return false; // count 必须为非负整数
  if ('backup' in s && typeof s.backup !== 'string') return false;
  if (s.target === 'dsh') return Array.isArray(s.profiles);
  return s.target === undefined || s.target === 'workbuddy';
}

if (hasErrorField(sync))                        cleanupModels = 'fail';    // 明确失败：任何 error 字段
else if (sync?.skipped === true)                cleanupModels = 'skipped'; // 合法跳过
else if (isLegalSuccess(sync))                  cleanupModels = 'ok';      // 合法成功
else                                            cleanupModels = 'fail';    // 未知/非法按失败或未确认
```

- **明确失败 `[SOURCE]`：** 返回 `{ error, target }`（`src/main.js:106-107`）→ `cleanupModels='fail'`。**任何含 `error` 字段的返回对象一律判失败**——无论 `error` 的值是字符串、空字符串、数字、`null` 还是对象，只要对象自身存在 `error` 键即判失败，不得因“error 不是字符串或字符串为空”而绕过检查。
- **合法跳过 `[SOURCE]`：** `FERRY_NO_SYNC==='1'` 返回 `{ skipped: true, count, target }`（`src/main.js:104`）→ `cleanupModels='skipped'`；本次仍不得报 `clean-success`（除非审核方另行批准，本次不批准）。
- **合法成功 `[SOURCE]`：** WorkBuddy 返回 `{ changed: boolean, count: number, backup?: string }`（`src/sync.js:87,97`），DSH 返回 `{ changed: boolean, count: number, profiles: string[], target: 'dsh' }`（`src/dsh-config.js:157`、`src/main.js:92-97`）；**`changed` 与 `count` 必须同时存在且类型正确：`changed` 必须是布尔值，`count` 必须是非负整数（`Number.isInteger(count) && count >= 0`）**；仅出现其中一个字段、`count` 为负数/小数/非数字一律按失败/未确认处理。
- **未知/非法返回：** `null`、非对象、数组、字段类型不符（如 `count` 为负数/小数/非数字，`error` 为空字符串或非字符串）、`target` 非预期、同时含 `error` 与 `changed` 等 → `cleanupModels='fail'`，不得判成功。
- **持久化与 `result.ok`（四项修订）：** `result.ok=true` 必须同时满足 ①`cleanupModels === 'ok'`（`skipped` 与 `fail` 均不判成功）②`persistOutcome()` 返回 `persisted===true`。当前 `update()` 会 `catch` 写失败仅打印日志，`await statusWrites` 不能证明落盘 `[SOURCE]`（`src/main.js:49-54`）；因此 S1 必须在 `src/main.js` 内新增一次性 outcome 直写确认 `[PROPOSED]`，写失败则 `result.ok=false`、`residue` 加 `flush-state:fail`、退出码 1。主进程终态为 `clean-failure`，不得称 `clean-success`、不得声称结果已持久化。
- **本次 vs 历史的区分：** 算法只检查本次 `await` 表达式的返回值，从不读取 `state.sync` / `status.json.sync`。若历史调用曾写 `sync.error`，而本次返回 `{changed:true,...}`，本次仍判 `ok`；若本次返回 `{error}` 而历史无错误，本次仍判 `fail`。

**主进程如何可靠判断：** `src/main.js` 把 `cleanupModels`、`stages`、`residue`、`persisted` 与 `ok` 一并写入 `shutdown.result`；`desktop/main.cjs` 只按 requestId 校验这条消息，并显式确认 `result.ok===true && result.persisted===true`（后者由 `result.ok` 的定义保证，仍校验以防错误实现），不解析 `status.json` 推断同步成败。这样判定链是"本次返回值 + 本次落盘确认 → IPC result → 主进程"，全部落在两个候选文件内。

**两文件方案的能力边界（不得隐瞒，也不得用未验证字段代替）：**
- 两文件**足以**判定"本次同步整体成功 / 失败 / 跳过"以及"outcome 是否落盘"（后者通过在 `src/main.js` 内新增 `persistOutcome()` 复用现有 `atomicWrite`，不修改 `src/atomic.js`），并让主进程可靠获知该结论。
- 两文件**不能**确认：备份文件是否完整、锁是否成功释放、错误的具体类型、`models.json` 的字节级最终状态、所有 Runtime/OpenCode 子进程是否均已关闭。这些属于 `syncModels` / `atomic.js` / `runtime.js` 内部细节，S1 不承诺。
- 若审核方要求 S1 必须提供上述子步骤级确认，则两文件不足，须列为技术缺口等待用户决定；**不得**通过读取 `state.sync`、推测 `status.json` 或扩大解释 `clean-success` 来伪装成已确认。

## 3. 主进程等待和超时处理设计

### 3.1 A. 普通托盘退出

- 用户点托盘"退出 OC Ferry" → `app.quit()` → `before-quit`（保留 `desktop/main.cjs:172-178` 结构）→ `stopService()` 改为 `shutdownBackend({reason:'tray'})`。
- 主进程生成 `requestId`，发送结构化请求，启动 deadline（建议 15 s 软截止 + 20 s 硬截止，总退出时延不超过现状 20 s）。
- 终止条件采用**"先到且有效者胜出、终态不可覆盖"**规则（详见 §3.2），不是简单的 `result > deadline > disconnect > exit > error` 优先级；`exit` 先于 result 到达时判 `backend-exited`，迟到的 result 不得覆盖；result 先到也必须等到 exit 双条件才判成功。
- 仅在 §3.2 双条件满足（匹配 requestId 的 `result.ok=true` + 随后该子进程 `exit.code===0`、无 signal）时记 `clean-success`，清理 timer/log，设 `mayQuit=true`，`app.quit()`。**不弹窗**。只有 result 而 exit 未到，不得记成功。
- 失败/超时/断连/异常退出：记录分类与 residue 到 `app.log`，然后沿用现有 `taskkill /PID /T /F`（Windows）兜底，设 `mayQuit=true` 退出。
- **用户提示：** 托盘退出时用户在场，建议在失败/超时时用一次短的非阻塞提示（tray balloon 或 `dialog.showMessageBox` 且限定在退出前一次性显示）；成功时静默。会话结束路径禁止弹窗。
- **Restart（修订，针对审核问题 4）：** 不再用通用布尔 `quitting` 推断退出原因。真正执行 `action('restart')` 的分支（`desktop/main.cjs:79-83`）必须**显式**调用 `stopService({ reason:'restart' })`，把 reason 写入 shutdown 请求与本地状态，然后才重置 state 并 `await startService()`。托盘退出 / `before-quit` 路径显式传 `reason:'tray'`。
  - `startService()` 时重置 `currentRequestId` 与状态机；`service.on('exit')`（`:147-149`）在 `reason==='restart'` 或 `quitting` 为真时不得写 `phase:'error'`，避免重启路径假错误状态。
  - 旧子进程的迟到 `message`/`exit` 必须按 `requestId`/service 实例归属过滤，不得落到新实例的状态上。
  - Restart 只允许触发一次 shutdown：`action()` 已有 `actionBusy` 互斥（`:78`），`shutdownBackend()` 再加"同一 service 实例单飞"守卫；不得由 `disconnect`/`exit` 监听器对同一次 stop 重复发起。
  - 原 relaunch 行为保持：先 `await` 到本次 shutdown `settle()`（成功或明确的有界失败），再 `await startService()`；失败/超时仍 relaunch，但记录"重启前清理未确认"，不得记为 `clean-success`。

### 3.2 主进程状态机与竞态规则（修订，针对审核问题 5）

落点：`desktop/main.cjs:13` 附近新增变量。状态扩展为：

```
idle → request-sent → received → cleaning
                                   ├→ clean-success          （result + exit 双条件满足）
                                   ├→ clean-failure          （result.ok=false）
                                   ├→ legacy-triggered-unconfirmed （旧字符串回退）
                                   ├→ wait-timeout
                                   ├→ ipc-disconnected
                                   └→ backend-exited
```

**单飞与终态不可覆盖（明确定义）：**
- 状态机带 `settled` 布尔量与 `currentRequestId`；只有第一条匹配本次 requestId 的终态能调用 `settle()`。
- `settle()` 是唯一写终态的入口：先清两个计时器、移除一次性监听、决定是否需要 kill，再设 `mayQuit=true` 并 `app.quit()`。任何迟到的 `result` / `exit` / `disconnect` / 计时器回调在进入处理前都检查 `settled`，为真则直接丢弃。
- 这保证不会重复 `app.quit()`、不会用迟到 result 覆盖已判定的失败、也不会让旧 service 的 exit 影响新实例。

**结果先到与进程退出的顺序处理（明确定义）：**

| 顺序 / 情形 | 判定 | 终态 |
|---|---|---|
| 先收到匹配 requestId 的 `result.ok=false` | 后端自报失败；记录 `residue`；后端退出码应为 1 | `clean-failure`；若实际 exit code 为 0 仍保持失败（自报失败优先），并记录不一致 |
| 先收到匹配 requestId 的 `result.ok=true`，随后 `exit` 且 `code===0` 且无 `signal` | 双条件满足 | `clean-success` |
| 收到 `result.ok=true`，但 `exit` 的 `code!==0` 或有 `signal` | 结果与实际退出不一致 | `clean-failure`（记录 result/exit 不一致），**不得**判成功 |
| 收到 `result.ok=true`，但硬截止前始终没有 `exit` | 进程退出条件未满足 | `wait-timeout`，不得判成功 |
| `exit` 先于任何有效 `result` 到达 | 后端可能崩溃或被强杀；**即使 exit code 为 0 也不可确认清理** | `backend-exited`；之后迟到的 result 被 `settled` 丢弃 |
| 后端已发 result 但主进程未收到（通道在送达前断开） | 主进程侧不存在有效 result | `ipc-disconnected` 或 `backend-exited`；不得判成功 |
| `disconnect` 早于 result | 通道不可用 | `ipc-disconnected`；后续消息丢弃 |
| 15 s 软截止触发 | 只记录"超时预警"，不改变状态、不 kill | 仍是 `cleaning`，继续等待到硬截止 |

**成功的充要条件：** 收到有效且 `requestId` 匹配的 `shutdown.result{ok:true}`（其定义已包含 `persisted===true`，见 §2.5）**并且**随后观察到同一子进程 `exit`、`code===0`、无 `signal`。二者缺一不可；`legacyFallbackSent` 或 duplicate ack 不计入任一条件。

**明确声明：** `child.send` 的 callback 只证明消息已写入 IPC 通道，参数仅 `null`/`Error` `[OFFICIAL]`；它既不是"后端已收到"也不是"后端已处理/已成功"的证据。请求已发送状态不得升级为请求已收到。

**`clean-success` 不证明的事项（四项修订，须在 §11 验收）：** 备份文件完整性、`.oc-ferry.lock` 已释放、所有 Runtime/OpenCode 子进程已关闭、Windows 关机/重启/注销期间完成清理、S2 恢复能力已实现。它只证明本小节列出的 S1 条件。

### 3.3 超时数值与确切动作（修订）

| 时限 | 触发条件 | 确切动作 |
|---|---|---|
| 15 s 软截止 | 请求发出后 15 s 仍未收到有效 result | **仅记录 `soft-timeout` 诊断**；状态保持 `cleaning`；不 kill、不设 `mayQuit`、不改终态；作用是提示"后端可能卡住"，给硬截止前留出处置记录 |
| 20 s 硬截止 | 请求发出后 20 s 仍未 `settle()` | 以 `wait-timeout` 进入 `settle()`；若子进程仍在，执行 Windows `taskkill /PID /T /F`（POSIX `SIGKILL`）；`mayQuit=true`，`app.quit()` |
| 结果已到但 exit 未到 | `result.ok=true` 后等待 `exit` | 复用硬截止的剩余预算；到 20 s 仍无 exit → 以 `wait-timeout` `settle()`，**不得**因"已有 result"判成功 |
| 会话结束 | `reason==='session-end'` | 只发非阻塞请求，budget 极短（建议 ≤2 s）；不进入新协议终态判定、不 `preventDefault()`、不弹窗；不承诺完成 |

硬截止沿用现有 `desktop/main.cjs:158` 的 20 s，不延长用户可感知的退出时长。

---

## 4. Windows 会话结束场景的安全策略 `[PROPOSED]`

### 4.1 设计原则

**S1 / S2 / S3 能力边界（修订，必须严格遵守）：**

| 阶段 | 负责（且仅负责） | 明确不负责 |
|---|---|---|
| **S1** | **普通托盘退出**的协议确认（`shutdown.request`/ACK/progress/result）、有界等待（15 s 软 / 20 s 硬）、结果记录（日志与本次状态）、以及防止"无 result 却判成功"的误报 | 下次启动自动识别上次中断；自动残留恢复/保守自愈；Windows 关机/重启/注销期间完成清理；备份完整性/锁释放/所有 OpenCode 子进程关闭的子步骤级证明；`query-session-end` 延迟 |
| **S2** | 识别上次异常退出、残留状态恢复（`.oc-ferry.lock`、`service.pid`、`status.json`、`models.json`、备份）、基于 outcome 的保守自愈、锁身份审计 | 协议 ACK 与等待（S1 已完成）；Windows 会话结束期间的实时强化；真实系统行为验证 |
| **S3** | Windows 会话结束强化（`query-session-end` 可选短延迟、runtime 子进程 PID 记录、孤儿临时文件清理）与真实系统行为验证（注销/重启/关机实测记录） | 把未验证行为写成已保证；把会话结束清理写成 S1 承诺 |

凡是下文出现"恢复""自愈""下次启动识别"等表述，均指 **S2**，不是 S1 已实现或 S1 保证的行为。`[SOURCE]` 只对当前源码成立，`[PROPOSED]` 一律未实施。

**会话结束不保证异步清理；S1 不解决此问题。** 官方事实：`session-end` 触发后无法阻止会话结束；`query-session-end` 只能有限延迟且文档明确应尊重用户结束会话的选择；`WM_QUERYENDSESSION` 文档说明应用应立即返回、把清理推迟到 `WM_ENDSESSION`，并描述"5 秒后系统显示阻止关机的应用信息、允许用户终止"这一窗口行为；critical shutdown 无法被阻止 `[OFFICIAL]`。**修订：不得把"约 5 秒"固定描述为所有 Windows 场景统一拥有的清理预算**——该描述只对应特定消息阶段与特定应用类型；窗口应用、控制台/Node 子进程、服务、以及不同 Windows 版本与策略下的可用时间并不相同，实际值属 `[UNVERIFIED]`，需现场验证。因此本方案**不把安全性建立等待之上**，S1 也不宣称解决会话结束期间的清理，只建立三件事：

1. 不误判：即使会话结束导致清理未完成，也不把它记录为成功。
2. 不留假状态：在可持久化的退出路径上，不把 `status.json` 停在误导性的 `ready`/`stopped`；会话结束极短窗口内无法写入时如实记为未确认。
3. 为 S2 留信息：写入的 outcome 可供**后续 S2**识别残留；"下次启动识别并保守自愈"本身属于 S2，不是 S1 的行为或保证（§5 全部为 S2 建议）。

### 4.2 普通窗口模式

- 保留 `window.on('session-end', ...)`（`desktop/main.cjs:32`）作为最后机会触发：只发一个**非阻塞**的 `shutdown.request{reason:'session-end', budgetMs:2000}` 并立即让 `app.quit()` 继续，绝不 `await`。该路径**不承诺后端完成清理**，也**不进入新协议的 `clean-success` 判定**（没有可依赖的 result/exit 观察机会）。
- 可选（后续阶段）：增加 `window.on('query-session-end', e => ...)`，在 `reasons` 不含 `critical` 时 `e.preventDefault()` 换取极短窗口，同步发请求后立刻 `app.quit()`。文档警告应尊重用户选择，故此项**不列入最小方案**，需用户单独批准 `[OFFICIAL]+[PROPOSED]`。
- 不假设 `before-quit` 会在会话结束时触发（官方明确不触发）`[OFFICIAL]`。

### 4.3 `--hidden` 模式

- R1a 让 `window` 保持 undefined（`desktop/main.cjs:18,206`），因此 `session-end` 监听器不存在；`app` 没有会话结束事件，`powerMonitor.shutdown` 仅 Linux/macOS `[SOURCE]+[OFFICIAL]`。
- **结论**：Windows 会话结束时，隐藏模式没有 Electron 层钩子可依赖。唯一可行的安全策略是：后端在关键写入点持久化"进行中/未完成"标记，为第 5 节所述的 **S2** 恢复提供信息；该恢复不属于 S1，也不是本次保证。若需要 Windows 原生 WM_QUERYENDSESSION 支持，必须新增 native 模块或常驻隐藏窗口——两者都超出最小方案且前者引入依赖、后者破坏 R1a 验收，均不推荐 `[PROPOSED]`。
- `[UNVERIFIED]` 真实注销/重启/关机时，fork 出的后端是否会收到 `disconnect`、收到时还剩多少时间，必须在现场验证。

### 4.4 哪些清理必须在会话结束前完成，哪些无法保证

| 类别 | 项目 | 依据 |
|---|---|---|
| 必须保证（靠设计而非等待，其中恢复属 S2） | 用户自有模型条目不被删除；不误报成功；不删除未知归属锁；不误杀进程 | 可由 mergeModels 归属标记保证 `[SOURCE]`；残留恢复属 S2 建议（不在 S1 实现）`[PROPOSED]` |
| 尽力而为 | `syncPublished([])` 摘除自有条目、`runtime.stop()` 停 OpenCode、flush 状态与缓存 | 受 Windows 会话结束消息阶段、应用类型与系统策略限制；可用时间不确定，**不是统一的"约 5 秒"预算** `[OFFICIAL]+[UNVERIFIED]` |
| 无法保证 | 写完整备份、写完整日志、关闭所有 stdio、送达 `shutdown.result` | 进程可能被直接终止 `[OFFICIAL]` |

---

## 5. 中断后状态恢复策略 `[PROPOSED]`

> **范围声明（四项修订）：** 本节全部内容属于 **S2** 的建议，不属于 S1 实施范围，也不是 S1 的保证；S1 只负责 §2–§3 的普通托盘退出判定与有界等待。下文凡称"恢复/自愈"均按 S2 理解。

### 5.1 必须保证的安全属性（hard invariants）

1. 用户自有条目（无 `ocFerryOwner: 'oc-ferry-v1'` 标记）永不删除、永不改写 `[SOURCE]`（`src/sync.js:11-21,40-48`）。
2. 只凭 PID 文件存在不能判断进程存活；以端口绑定为准（`src/service-instance.js:5-17` 先绑定端口，`src/main.js:26-28` 后写 `service.pid`）`[SOURCE]`。
3. 只凭锁文件存在不能判断锁失效；不自动删除无法确认归属的锁。
4. 不用 `status.json` 的 `phase:ready` 判断本次实例就绪；当前主进程已按 `value.pid === service?.pid` 过滤（`desktop/main.cjs:70-72`），后端只复用 `previous.modelResults`（`src/main.js:39,47`）`[SOURCE]`。
5. 主进程任何情况下都不挂住，`mayQuit` 一定被设置。
6. 保留 `api-key`、`settings.json`、`probe-cache.json` 与备份文件，不改格式。

### 5.2 逐项恢复

| 残留 | 当前行为 `[SOURCE]` | 建议恢复策略 `[PROPOSED]` |
|---|---|---|
| `.oc-ferry.lock` | `sync.js:77-81` 仅按 mtime>5min 删除，然后 `fs.open('wx')`；锁内容为空、无身份信息；`finally` 释放 | 禁止"只要存在就删"。启动时先确认本实例端口绑定成功（无活跃实例），再按已有的 5 分钟 stale 规则由 `syncModels` 处理；fresh 锁只等待/重试不删除。锁文件名本身带 `oc-ferry` 命名空间可视为产品归属，但**不能证明是哪一个实例**，故删除需满足 stale + 无活跃端口两个条件，并写审计日志。写 PID+nonce 到锁内是后续阶段。 |
| `service.pid` | `main.js:28` 绑定后写入；`main.js:447` 退出前 unlink | 忽略其内容；不作为存活依据。绑定端口成功后直接用自己的 PID 覆盖；不因 pid 文件存在去 kill 任何进程；不做"清理式删除"。 |
| `status.json` 仍为 ready | `main.js:39,47` 只复用 modelResults，phase 初始化为 starting | 维持现状：旧 ready 不传播。追加 `shutdown` outcome 字段；恢复时若 outcome 缺失/failed，则本次启动视为"未确认关闭后重启"，触发一次保守自愈（见下）。旧版本构建忽略未知字段，向后兼容。 |
| WorkBuddy `models.json` 同步未完成 | 冷启动（无新鲜缓存）调用 `syncPublished([])`（`main.js:459-462`）；热启动跳过 | 若上次 outcome 为 failed/缺失，则**强制按冷启动处理一次**：先 `syncPublished([])` 摘自有条目，再按既有规则重新同步。依赖 `mergeModels` 保证用户条目不动。不得用备份文件覆盖当前配置（备份可能不完整）。 |
| 备份创建中断 | `.bak` 在 atomicWrite 之前写（`sync.js:91-96`）；`atomicWrite` 的 `.tmp` 由 finally 清理（`sync.js:24-31`） | 不自动恢复 `.bak`（可能是部分内容）；原 `models.json` 在 atomicWrite 前未被触碰，因此安全。孤儿 `.tmp` 惰性文件不参与读取，可留待人工；批量删除仅可作为后续阶段、且限于产品命名模式与足够旧的文件。 |
| 后端 Runtime 未完全关闭 | `runtime.js:218-224` SIGTERM 后 4 s 未退则 SIGKILL | 禁止按"所有 opencode 进程"批量 kill（会误杀用户自己的 OpenCode）。后续阶段可在 status.json 记录 runtime 子进程 PID 与隔离路径，仅当 PID 与路径同时匹配时终止。S1 仅记录风险，不做进程清理。 |

### 5.3 尽力而为项目

- 在会话结束极短窗口内尽量发出 `shutdown.request`，尽量完成 `syncPublished([])`。
- 尽量 flush 日志与状态；失败则如实记录，不伪造成功。
- 清理孤儿 `.tmp` / 老化 `.bak`（后续阶段，独立验收）。

---

## 6. 三种启动模式与退出行为兼容性矩阵

| 场景 | 主窗口 | Tray | 后端服务 | API | 退出/会话钩子 | S1 后变化 |
|---|---|---|---|---|---|---|
| 普通启动（无 `--hidden`） | 显示（`main.cjs:206`） | 创建（`:202-205`） | fork 启动（`:208`） | 正常 | `before-quit` + `session-end` | 仅新增 IPC 消息与等待逻辑；窗口行为不变 |
| `--hidden` 启动 | **不显示**，`window` 保持 undefined（`main.cjs:18,206`） | 创建（`:202-205`，先于分支） | 同样 fork（`:208`） | 正常 | 仅 `before-quit`；**无** `session-end` | 不改变 R1a 修改范围；不创建窗口；后端/API/托盘不变 |
| 托盘退出 | 隐藏或关闭到托盘 | 菜单入口存在 | 收到 shutdown | 退出期间 503（`main.js:435-437`） | `before-quit` → 新 ACK 等待 | 以匹配 requestId 的 result.ok（含 `persisted=true`）+ 同一子进程 exit 0 无 signal 双条件判定；超时/回退如实标记；不破坏"退出后无残留服务进程"既有验收（不扩展为所有 OpenCode 子进程） |
| 会话结束（普通窗口） | 随会话结束 | 随会话结束 | 可能被强杀 | 不可用 | 过晚的 `session-end`（`main.cjs:32`） | 只发非阻塞请求，不延长关机；**不承诺清理完成，不进入 `clean-success`**；S1 不解决此场景 |
| 会话结束（`--hidden`） | 无窗口 | 随会话结束 | 可能被强杀 | 不可用 | **无 Electron 钩子**：不能依赖 `query-session-end` / `session-end`（均为 BrowserWindow 事件） | S1 无会话钩子；第 5 节恢复属 S2，不属本次；明确记录平台限制 |

**不得改变：** API 行为、模型同步规则、`FERRY_*` 环境变量语义、单实例端口判据、R1a 已批准的 `desktop/main.cjs` 修改范围（不回滚、不扩写成窗口方案）。

**`clean-success` 边界声明（四项修订）：** 上表的"成功"只覆盖 S1 协议阶段，不代表备份完整性、锁释放、所有 OpenCode 子进程关闭、会话结束清理或 S2 恢复能力已被证明（§2.3、§3.2、§11）。

---

## 7. 需要修改的最少文件及原因

| 文件 | 是否修改 | 原因 |
|---|---|---|
| `desktop/main.cjs` | **是（S1）** | 主进程侧必须生成 requestId、发送新请求、监听 `message`/`disconnect`、实现状态机与超时、改写 `exit` 判定。退出编排只在此文件。 |
| `src/main.js` | **是（S1）** | 后端侧必须发 ack/progress/result、幂等处理重复请求、在 exit 前持久化 outcome。清理阶段全在此文件。 |
| `src/sync.js` | 否（S1） | 现有 `mergeModels`/归属标记/锁/备份已满足安全不变量；锁身份增强属后续阶段。 |
| `src/atomic.js`、`src/service-instance.js`、`src/runtime.js` | 否 | 已有机制可直接复用；改动会扩大回归面。 |
| `package.json`、构建脚本、测试、配置 | 否 | 本次不引入依赖、不扩展 R1a 范围。 |

**为什么不能只改 1 个文件：** ACK 是双向协议。只改主进程无法获得后端阶段结果；只改后端主进程仍会把 `exit` 当成功。两个文件是协议闭环的最小集合。
**为什么不改更多：** 每一处额外改动都会扩大 R1a 已验收范围之外的回归面，且与"分阶段、独立验收"冲突。

### 7.1 修订后一致性与文件清单核对（新增，针对任务第三部分）

**(1) 每条 IPC 消息与状态逻辑的落点核对：**

| 新增项 | 需要修改的文件 | 是否已在 §8 清单中体现 | 是否暗含第三个文件 |
|---|---|---|---|
| `shutdown.request`（requestId/reason/budgetMs）发送 | `desktop/main.cjs`（`shutdownBackend`） | 是（8.1 `:152-165`） | 无 |
| `shutdown.request` 接收与幂等 | `src/main.js`（`message` handler + `shutdownState`） | 是（8.2 `:37`、`:451-456`） | 无 |
| `shutdown.ack` 发送/接收 | `src/main.js` 发送、`desktop/main.cjs` 状态机消费 | 是（8.1 `:144-149`、8.2 `:430-450`） | 无 |
| `shutdown.progress` 发送/接收 | `src/main.js` 发送、`desktop/main.cjs` 记录 | 是（同上） | 无 |
| `shutdown.result` 发送/接收与 requestId 校验 | 两文件 | 是（同上） | 无 |
| 本次 `syncPublished` 返回值判定（§2.5） | `src/main.js`（`shutdown` 内） | 是（8.2 `:430-450`） | **否**——明确不读 `status.json` 反推 |
| 15 s / 20 s 计时器与 `settle()` 单飞 | `desktop/main.cjs` | 是（8.1 `:13`、`:152-165`） | 无 |
| Restart 显式 reason 与单飞 | `desktop/main.cjs`（`action('restart')`） | 是（8.1 `:79-83`、`:172-178`） | 无 |
| Legacy 字符串补发与 `legacy-triggered-unconfirmed` | 两文件 | 是（8.1 `:152-165`、8.2 `:451-456`） | 无 |
| `status.json` 写 `shutdown` outcome 并确认 `persisted` | `src/main.js`（新增 `persistOutcome()`，复用 `src/atomic.js` 的 `atomicWrite`；不改 `update()` 的其他调用） | 是（8.2 `:49-54`、`:430-450`） | 无——`src/atomic.js` / `src/sync.js` 不修改 |

**(2) 最终推荐方案与文件清单一致性：** §13 推荐 S1，文件清单为 `desktop/main.cjs` + `src/main.js`；§8 的每个修改落点均落在这两个文件内；§7 表格对 `src/sync.js`、`src/atomic.js`、`src/service-instance.js`、`src/runtime.js`、`package.json`、构建脚本、测试与配置均标注"否/不改"。两者一致，没有清单遗漏或清单外的隐含修改。

**(3) 是否暗含第三个文件：** 没有。两个最可能被误认为需要第三个文件的事项是"本次同步失败检测"与"outcome 是否落盘"：§2.5 明确把前者放在 `src/main.js` 的 `await syncPublished([])` 返回值上、后者放在 `src/main.js` 新增的 `persistOutcome()` 上，结果通过 `shutdown.result` 传给主进程，**不依赖读取 `state.sync` / `status.json.sync` 反推本次同步成败**（那是共享对象，且与本次调用无一一对应）。若审核要求备份完整性 / 锁释放 / 全部子进程关闭等子步骤确认，则两文件确实不足，属能力边界，见 §2.5 末段，须等待用户决定，不自行扩大范围。

**(4) 修订后内部一致性检查（四项修订要求，文档级检查，未执行测试）：**

| # | 检查项 | 结论 |
|---|---|---|
| 1 | §0 的方案摘要与 §13 的推荐方案一致 | 一致：均为"S1 两文件、普通托盘退出可判定、会话结束不承诺" |
| 2 | §4 的 S1/S2/S3 边界与 §5、§6、§10 一致 | 一致：§5 已整体标注为 S2；§6 明确会话结束不属 S1；§10 分阶段不合并 |
| 3 | §2 的 IPC 协议与 §8 的两个文件修改清单一致 | 一致：request/ack/progress/result、legacy 回退、`persistOutcome` 均落在两文件 |
| 4 | §2.5 的返回值判定与 §11 的验收标准一致 | 一致：合法成功/明确失败/skipped/未知形状、历史字段隔离、持久化失败均有对应验收 |
| 5 | `persisted`、`result.ok`、`clean-success` 定义无冲突 | 无冲突：`persisted=false` → `result.ok=false`；`clean-success` 还要求匹配 requestId + exit 0 无 signal |
| 6 | 旧协议回退不会导致重复 shutdown | 不重复：§2.1 规定 `stopping` 时旧字符串只回 duplicate，不重置 requestId、不新建流程；终态不靠回退判成功 |
| 7 | S1 仍严格只修改两文件 | 是：`desktop/main.cjs`、`src/main.js`；`src/atomic.js` 只复用不修改 |
| 8 | 未把 S2/S3 实现提前纳入 S1 | 是：恢复/锁审计/会话强化/真实验证均在 S2/S3 |
| 9 | 第 13 节完整保留 | 是：原推荐结论与"任何更多文件都会扩大 R1a 之外的回归面"均保留，仅做最小边界澄清 |
| 10 | §15 继续明确等待审核、不代表获准实施 | 是：§15 保留相应声明 |

---

## 8. 每个文件拟修改的具体位置与逻辑（均为建议，未实施）

### 8.1 `desktop/main.cjs`

- **`:13` 状态变量**：新增 `shutdownState`（状态机）、`currentRequestId`、`lastSeq`、`deadlineTimer`、`softTimer`、`settled` 单飞标志。
- **`:79-83` `action('restart')`（修订新增落点）**：在真正执行 restart 的分支显式 `await stopService({ reason:'restart' })`，再重置 state 与 `await startService()`；不得用 `quitting` 推断 reason；old service 的迟到事件按 requestId 过滤，不影响新实例。
- **`:144-149` service 事件处理器**：新增 `service.on('message', handler)` 按 requestId/seq 处理 ack/progress/result，并把 `legacyFallbackSent` 后的 duplicate 消息按原 requestId 归属处理；`service.on('disconnect', handler)` 在 result 前到达则置 `ipc-disconnected`；扩展 `error` 事件分类；`exit` 处理器按 §3.2 实现双条件判定：只有"匹配 requestId 的 `result.ok=true` + `persisted===true` + 本次实际 `exit.code===0` 且无 signal"才判 `clean-success`（`exitCode` 仅作诊断）；`reason==='restart'` 或 `quitting` 为真时不写 `phase:'error'`；任何终态后 `settled` 丢弃迟到事件。
- **`:152-165` stopService()**：包装为 `shutdownBackend({reason})`；生成 requestId；结构化 send（500–800 ms 无 ack 才补发旧字符串并置 `legacyFallbackSent`，**不重置 requestId、不延长 15 s / 20 s 截止**）；仅当始终没有匹配原 requestId 的 result 时终态才固定 `legacy-triggered-unconfirmed`，若原协议 result 后续到达仍按 §3.2 双条件判定；启动软/硬计时器；`settle()` 统一收尾（清双计时器、`log.end()`、设置 `mayQuit`）。保留 Windows `taskkill /PID /T /F` 与 POSIX `SIGKILL` 兜底；同一 service 实例单飞。
- **`:172-178` before-quit**：保持拦截结构，显式 `shutdownBackend({ reason:'tray' })`；**删除原 `reason: quitting?'restart':'tray'` 推断**；确保 `settled` 幂等。
- **`:32` session-end**：仅发送非阻塞 `reason:'session-end'` 请求，不 await、不弹窗、不创建窗口；不进入 `clean-success` 判定。
- **不改动**：`:18`、`:206` 的 R1a 逻辑；托盘菜单结构；`action()` allowlist。

### 8.2 `src/main.js`

- **`:37` 状态变量**：新增 `shutdownState = { requestId:null, phase:'idle', result:null, lastSeq:0 }`。
- **`:430-450` shutdown(code)**：保留 `stopping` 守卫；函数签名扩展为 `shutdown(code, {reason, requestId})`；入口发 ack；把 `:433-446` 六个清理块包进 `reportStage()`；每阶段发 progress；`await syncPublished([])` 的**返回值**按 §2.5 严格形状判定 `cleanupModels`（合法成功 / 明确失败 / skipped / 未知均分别处理，未知按 fail），Promise resolve 本身不作为成功证据；不读取 `state.sync.error` / `status.json.sync.error` 推断本次结果；全部结束后新增 `persistOutcome()` 复用现有 `atomicWrite` 直写 `status.json` 并返回布尔确认（**不把 `update()` 的 `catch` 当成功**，当前 `update()` 写失败仅 `console.error` `[SOURCE]`）；`persisted=false` 时 `result.ok=false` 并加入 `flush-state:fail`，退出码 1；组装 `result`（含 `cleanupModels`、`residue`、`persisted`、`ok`）；用 `process.send(result, cb)` 并在 cb 后 `process.exit(code)`。
- **`:451-456` 信号处理器**：`message` 处理器兼容字符串 `'shutdown'`（旧协议，触发后无 result、不可确认）与结构化对象；`stopping===true` 时旧字符串只回 duplicate，**不重复调用 shutdown、不覆盖/重置 requestId、不生成第二流程**（§2.1 `[PROPOSED]`）；重复/繁忙请求回 `ack{status:'duplicate'}` 或缓存 result；`disconnect`/`SIGTERM`/`SIGINT`/异常 → 同一 `shutdown()`，reason 不同；`stopping` 守卫保证同一次 stop 只执行一次。
- **`:49-54` update()**：其他调用路径保持原实现不变；仅在 `shutdown()` 内新增一次性 `persistOutcome()` 复用现有原子写能力并显式返回写成功/失败。不修改 `src/atomic.js`。
- **不改动**：`syncPublished`、`syncModels`、probe/cache/runtime 内部逻辑；`:459-462` 冷启动自愈（S2 才增强）。本次同步成败由 `shutdown()` 内的返回值判定，不通过修改这些函数实现。

---

## 9. 风险与回归风险

| 风险 | 等级 | 说明与缓解 |
|---|---|---|
| result 在 exit 前未送达 → 假失败 | 中 | `process.send` callback 只保证写入通道 `[OFFICIAL]`；等待 callback 后再 exit 可降低概率，但需运行时验证 `[UNVERIFIED]`。假失败是安全侧（不会误报成功）。 |
| `action('restart')` 走新等待逻辑 | 中 | 修订：在 `action('restart')` 路径显式传 `reason:'restart'`，不用 `quitting` 推断；单飞 + requestId 归属过滤；抑制旧 `exit`→error；settle 后才 relaunch，失败仍 relaunch 但记"未确认"。 |
| 会话结束时仍无窗口钩子 | 高（已知限制） | S1 不承诺修复，也不宣称解决关机/重启/注销清理；恢复策略属 S2；需在 S3/现场验收中如实记录。 |
| 版本错配（安装版 ↔ 工作区版） | 中 | 修订：结构化请求无 ack → 500–800 ms 后补发旧字符串；`stopping` 时旧字符串只回 duplicate，不重置 requestId、不新建流程；仅无匹配原 requestId 的 result 时终态为 `legacy-triggered-unconfirmed`；旧后端 exit 0 也不得判成功。 |
| `syncPublished` 返回值被误判为成功 | 高 | 修订：按 §2.5 只检查本次返回值；合法成功必须 `changed` 与 `count` 同时存在且类型正确，仅 `changed` 或仅 `count` 不是成功；未知形状按失败；禁止用 `state.sync.error` / `status.json.sync.error` 反推；子步骤级确认超出两文件能力，已列为边界。 |
| 迟到 result 覆盖终态 / 重复退出 | 中 | 修订：`settled` 单飞 + requestId 校验 + `settle()` 单一入口；迟到 result/exit/timeout 一律丢弃（§3.2）。 |
| `status.json` outcome 未落盘 | 中 | 四项修订：`update()` 写失败被 catch 仅打印日志，不能证明落盘 `[SOURCE]`；S1 在 `src/main.js` 内新增 `persistOutcome()` 直写确认；失败即 `result.ok=false` / `flush-state:fail`，不称 `clean-success`，不声称已持久化 `[PROPOSED]`。旧构建忽略新增字段，无需迁移。 |
| `clean-success` 被过度解读 | 中 | 四项修订：只证明 S1 覆盖阶段成功 + requestId 匹配 + exit 0 无 signal + 持久化满足；§11 明确不检查/不声称备份完整性、锁释放、全部 OpenCode 子进程关闭、会话结束清理、S2 恢复。 |
| 等待时间超过现状 20 s | 低 | 硬截止沿用 20 s；会话结束使用极短 budget。 |
| 新 `message` 监听器与 `readState` 并发 | 低 | 状态机变量只在主进程内写；`readState` 仍按 pid 过滤；终态后清 timer。 |
| 误删用户数据 / 误杀进程 | 高（安全红线） | S1 不含任何锁删除/进程清理逻辑；恢复策略以"不删、不杀、不覆盖"为默认。 |
| 范围蔓延到 H1/H2/H3/R2/R3/Hermes | 流程风险 | 明确排除；本方案不触碰版本字符串、并发配额、探测超时、集成测试、安装卸载、适配器。 |

---

## 10. 分阶段实施顺序

| 阶段 | 名称 | 内容 | 文件 | 前置条件 |
|---|---|---|---|---|
| **S1（本次推荐唯一最小方案）** | 可判定退出 | ACK 协议、主进程等待/超时、exit 不再等于成功、legacy 回退 | `desktop/main.cjs`、`src/main.js` | 用户批准 |
| S2 | 中断恢复 | 读取 `status.json` shutdown outcome；未确认关闭后强制一次保守自愈；锁身份审计 | `src/main.js`、`src/sync.js` | S1 独立验收通过 + 单独批准 |
| S3 | 会话结束强化 | `query-session-end` 可选短延迟；runtime 子进程 PID 记录；孤儿临时文件清理 | `desktop/main.cjs`、`src/main.js` | S2 通过 + 真实 Windows 现场验证 + 单独批准 |

严禁把 S1/S2/S3 合并成一次改动。每阶段独立提交、独立验收、独立回滚。

---

## 11. 每阶段独立测试及验收标准

> 以下为建议的标准，**本次未执行任何测试**。所有测试需在真实 Windows 环境用打包构建进行；记录时间戳、构建版本、安装路径；脱敏 `api-key` 与 Bearer token。

### S1 验收

1. 普通托盘退出：`app.log` 出现完整阶段序列与 `result.ok=true`、`cleanupModels=ok`、`persisted=true`；随后 `exit.code===0` 且无 signal；`status.json` 中存在与本次 requestId 匹配的 shutdown outcome；无残留 `OC Ferry.exe` 与后端服务子进程（不扩展为所有 OpenCode 子进程）；无端口 41980 监听；用户自有条目保留、自有条目被摘除（与既有验收一致）。**只有 result + exit 双条件满足才判 `clean-success`，且只证明 S1 覆盖范围。**
2. 本次同步失败（审核问题 1）：注入使 `writePublished` 抛错（测试数据目录）→ `await syncPublished([])` 返回 `{error}` → `cleanupModels=fail`、`result.ok=false`、residue 含 `cleanup-models:fail`；主进程判 `clean-failure`，仍退出；不得因 Promise resolve 而记为成功。
3. 历史 `sync.error` 不干扰（审核问题 1）：先制造 `state.sync.error` 非空的场景，再让本次 `syncPublished([])` 成功 → 本次仍判 `cleanupModels=ok`；证明判定未读取历史状态字段。
4. 未知 / 非法返回值（四项修订）：注入 `writePublished` 返回 `{count:1}`、`null` 或同时含 `error` 与 `changed` → `cleanupModels=fail`、`result.ok=false`；证明未仅凭 `changed` 或 `count` 单字段判成功。
5. 持久化失败（四项修订）：注入 outcome 直写失败 → `persisted=false`、`result.ok=false`、residue 含 `flush-state:fail`；主进程判 `clean-failure`；日志不得写 `clean-success`，也不得声称退出结果已持久化。
6. `clean-success` 边界（四项修订）：在成功用例中检查日志/状态不得声称备份完整、锁已释放、所有 OpenCode 子进程已关闭、会话结束清理已完成或 S2 恢复已实现；这些不属于 S1 验收范围，须在 S2/S3 另验。
7. 假成功回归（审核问题 5）：人为让后端在清理中途 `process.exit(0)`（无 result）→ 主进程必须判为 `backend-exited`，**即使 exit code 为 0** 也不得判成功。
8. result / exit 竞态（审核问题 5）：覆盖三种顺序——(a) result 先到且 exit code 0 → `clean-success`；(b) exit 先到、result 后到 → 保持 `backend-exited`，迟到 result 不覆盖；(c) 后端发了 result 但主进程未收到 → `ipc-disconnected`/`backend-exited`，不得判成功。
9. 超时动作（审核问题 5）：15 s 软截止只写诊断、不 kill、不改终态；20 s 硬截止以 `wait-timeout` `settle()` 并触发 taskkill；两者都不产生二次 `settle()`。
10. ACK 丢失但 result 到达 → 仍可进入 `clean-success`（前提是 `persisted=true` 且 exit 条件满足）。
11. 重复请求 / 迟到 result：连发两次相同 requestId → 只执行一次清理；终态后到达的 result/exit 被 `settled` 丢弃，终态不变。
12. 旧协议回退的重复请求（四项修订）：结构化请求已被新后端处理、ACK 未记录、500–800 ms 后补发旧字符串且后端已 `stopping` → 日志只出现一次清理、requestId 未变、无第二流程；若原 result 到达且 exit 条件满足，仍按结构化协议判成功，回退本身不记成功；若无原 result 则终态为 `legacy-triggered-unconfirmed`。
13. 版本错配（审核问题 2）：旧后端 + 新主进程 → 无 ack 后补发字符串，终态固定 `legacy-triggered-unconfirmed`；**旧后端 exit 0 也不得判 `clean-success`**。
14. Restart（审核问题 4）：从 `action('restart')` 发起 → 请求 `reason='restart'`；确认只触发一次 shutdown；旧 `exit` 监听器不写 `phase:'error'`；settle 后 relaunch 并再次达到 ready。
15. 启动模式不变：R1a 的 8 项验收（普通启动、隐藏启动、托盘、后端服务启动、ready、重开窗口、退出重启、隐藏初始化）全部保持 PASS。

### S2 验收

16. 硬杀后端于 `syncModels` 中途 → 重启后用户条目逐字节保留，自有条目被清理，`.bak` 未被用于覆盖，锁未被误删。
17. 残留 `service.pid` 指向无关活进程 → 重启不 kill 该进程；端口绑定成功并用自身 PID 覆盖。
18. 残留 `status.json phase=ready` 且 pid 不匹配 → 主进程不接受该状态；API 在启动期返回 503。

### S3 验收

19. 真实注销/重启/关机各一次（普通窗口与 `--hidden` 分别）→ 记录实际收到的 Electron/Windows 事件、可用时间、`app.log` 结果；不得声称未观测到的清理成功。

---

## 12. 回滚方案

- **S1 回滚：** 恢复 `desktop/main.cjs` 与 `src/main.js` 两个文件的改动前版本；`status.json` 中新增的 `shutdown` 字段被旧构建忽略，无需数据迁移；不删除、不修改任何用户配置或数据目录内容。
- **触发条件：** S1 任一验收 FAIL（特别是"无 result 却判成功"、"本次同步失败 / 未知返回值被判成功"、"outcome 未落盘却称 `clean-success`"、"restart 重复 shutdown"）、启动模式回归、退出挂住超过硬截止、出现用户数据损失。
- **S2/S3 回滚：** 各自按文件独立回退；因为阶段独立，S1 可保留。
- **若已安装版受影响：** 回滚为代码回退 + 重新构建/发布；不执行卸载或注册表清理（R3 范围，未授权）。
- **验证回滚：** 重跑 S1 验收第 1、15 项，确认回到"exit 即结束"的旧行为且 R1a 8 项仍 PASS。

---

## 13. 推荐的唯一最小实施方案

**推荐：仅实施 S1。** 理由：

1. 它精确对应两条最有证据的根因——"无法区分清理成功/失败"与"exit 被误当成功"——且是两条独立证据链的交汇点。
2. 最小闭合集只有 2 个文件；任何单文件方案都无法形成双向协议；任何更多文件都会扩大 R1a 之外的回归面。
3. 它不修改锁恢复、不重构 try/finally、不触碰 sync/atomic/port/runtime，符合"分阶段、独立验收"的硬性要求。
4. 它保持三种启动/退出行为、API 行为、模型同步规则与 R1a 修改范围不变。
5. 它以"失败也如实记录并退出"为安全默认，不会因为等待而挂住，也不会因为超时而误报成功。

**明确不推荐：** 在 S1 中同时加入 `query-session-end.preventDefault()` 延迟、锁身份写入、runtime 进程清理或 try/finally 重构。这些要么依赖未验证的 Windows 运行时行为，要么扩大改动范围，应分别进入 S2/S3 并单独批准。

**必须向用户/ChatGPT 明示的限制：** S1 不保证 Windows 会话结束时清理完成；该保证在 Windows 平台机制下不存在。S1 保证的是"不误判 + 托盘退出可判定 + 有界退出 + 在其范围内持久化 outcome 供 S2 后续使用"。`clean-success` 只表示 §2.3 / §3.2 列出的 S1 条件满足，不证明备份完整性、锁释放、所有 OpenCode 子进程关闭、会话结束清理或 S2 恢复能力（§11）。若审核方要求会话结束也必须完成清理，则需求本身需要重新定义（例如改为常驻 Windows 服务或原生 WM_QUERYENDSESSION 处理），这超出本次最小修复范围。

---

## 14. 明确排除范围（本次未研究、未修改）

H1 版本字符串；H2 并发配额；H3 Probe fallback timeout；R2 集成测试；R3 安装/卸载/发布；Hermes 新适配器；无关模块重构。

---

## 15. 最终声明

本文所有 `[SOURCE]` 条目来自对 `desktop/main.cjs`、`src/main.js`、`src/sync.js`、`src/dsh-config.js`、`src/atomic.js`、`src/service-instance.js`、`src/runtime.js`、`src/probe-cache.js`、`src/platform.js`、`package.json`、`build/installer.nsh`、`docs/设计说明.md` 及相关历史报告的只读审查；所有 `[OFFICIAL]` 条目来自 Electron 官方文档（app / BrowserWindow / WindowSessionEndEvent / powerMonitor）、Electron 35 发布说明、Node.js `child_process` 官方文档、Microsoft Learn（WM_QUERYENDSESSION / WM_ENDSESSION）；所有 `[UNVERIFIED]` 条目均标注为需真实 Windows 运行时验证；所有 `[PROPOSED]` 条目均未实施。

本次修订任务只修改了本文件 `OC-Ferry-R1a-S1-Safe-Shutdown-Design.md`，未新增任何其他文件。没有修改任何源码、配置、测试、安装器或数据文件；没有执行任何代码实施、构建、测试、服务启动/停止/重启、依赖安装或 Git 写操作；没有执行 shutdown、模型同步或数据清理；没有删除或修改 `.oc-ferry.lock`、`service.pid`、`status.json`、`models.json`；没有创建 Memory note、隐藏文件、内部日志或其他报告。已完成 §7.1(4) 的 10 项文档级内部一致性检查，结论均为一致 / 无冲突，未执行运行时测试。

关于第 13 节完整性：仓库中的原始报告第 13 节是完整的（原第 382 行含完整结论"任何更多文件都会扩大 R1a 之外的回归面"）。此前聊天展示中的截断只是展示层截断，不是文件缺失；本次修订**完整保留**第 13 节原有推荐结论，未删除、未缩写，仅在限制段增加一处 `clean-success` 边界澄清。

**修订完成，提交后立即停止，等待用户与 ChatGPT 审核。本文不代表 R1a-S1 已获批准实施。**
