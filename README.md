# dsh-mobile-notify

> Web-first notifications for DeepSeek Harness — in-page cards and browser notifications first, Server酱³ App only as a fallback, plus a `mobile_notify` tool for explicit model-initiated pushes.

DeepSeek Harness 的 Web 优先通知插件（Host + Client bundle）。它不会一有审批或提问就推手机，而是先在 DSH 页面内提醒；只有 Web 侧没有成功提醒、且 Android Shell 不在前台时，才通过 Server酱³ App 推送。推送可以带 `scopen` 深链，并用低基数 TAG 在 App 内分组过滤。

同一个 bundle 分成三行，可在 **Plugins** 页独立启停：**通知能力**（包根行，`dsh-mobile-notify`）、**事件触发**（`dsh-mobile-notify/events`）、**模型工具**（`dsh-mobile-notify/tool`）。

## 特性

- **审批 / 提问**：右下角浮动提醒卡；点击直接回到对应会话。
- **当前会话不打扰**：事件属于你正在查看的 Session 时，不重复弹浮动卡；DSH 会话内已经显示 pending，按已提醒处理。
- **浏览器通知**：页面隐藏或未聚焦时使用 Web Notification；通知成功显示后会 ack，Host 不再推送 Server酱³。
- **turn 完成**：可选开启；支持按对话单独覆盖全局开关。Client 观察 `running: true → false`，成功显示 Web Notification 后才抑制 Server酱³；不生成浮动卡。
- **模型主动推送**：新增 `mobile_notify` 工具。模型可在你明确要求时推送一条自定义标题/正文通知；它和审批/提问一样先走页面内提醒/Web Notification，只有 Web 未送达才回退 Server酱³，并受同一套 detail/privacy、去抖、presence/ack 和限流约束。
- **三层独立启停**：关闭事件触发行不影响模型工具；关闭模型工具行不影响审批/提问提醒；关闭通知能力行则整个 bundle 静默（Client 也不再加载）。
- **Server酱³ 回退**：只有 Web 未成功提醒、且 Android Shell 不在前台时才发送；不会无条件把所有事件推手机。
- **`scopen` 深链**：消息里的 `scopen://top.allenyou.dsh?...` 可由配套 Android 薄壳拉起并回到会话；薄壳不在本仓库。
- **TAG 分组**：默认 `dsh` + `dsh-approval` / `dsh-question` / `dsh-plan-review` / `dsh-turn` / `dsh-test` / `dsh-notice`；只用稳定分组，不用会话名/原因等动态内容。
- **图形配置**：在 **Plugins → 移动通知 → Configuration** 完成，不用手工编辑服务器配置。
- **密钥隔离**：Server酱³ SendKey 存入 DSH `credentials`，不写入配置、不返回浏览器。

## 工作方式

```text
DSH approval / question / turn event
        │  events 行（可按配置过滤）
        ▼
core 行的 Host decision engine ────► Client 浮动卡 / Web Notification
        │                              │
        │                              └── delivered ack ──► 抑制 Server酱³
        │
        └── Web 未成功提醒、手机不在前台 ─────────► Server酱³ App

模型调用 mobile_notify（tool 行）
        │
        ▼
core 行的 Host decision engine（与审批/提问相同的 Web-first 流程）
```

Host 使用 presence（页面可见/聚焦、Android Shell 前后台）和 Client ack 决定是否回退；Client 在页内提醒真正挂载、浏览器通知确认显示后发 ack。

## 要求

- DeepSeek Harness `0.2.3-alpha.4` 或 `0.3.0-alpha.1`（`engines.dsh` 为 `^0.2.3-alpha.4 || ^0.3.0-alpha.1`；0.3.0 已适配，0.2.3-alpha.4 保留声明）。
- Node.js `^24.22.3 || >=26.13.1`（与 DSH 引擎要求一致）。
- DSH Web profile。
- 依赖：`@deepseek-ai/schemastery` 作为普通依赖随插件安装；`@deepseek-ai/dsh-tools` 声明为 peerDependency（同时保留 devDependency 供类型检查），运行时由 DSH profile 解析到正在运行的安装副本，因此工具定义不会被复制成第二份。
- 0.2.2-rc.5 及更早版本不再受支持：0.2.3 移除了 `Connection.authenticatedUrl`/`requestRejection`，并把 `uiSession.sessionStatus` 移到独立的 Client 包。
- 可选：
  - Server酱³ App 的 `sctp...` SendKey（用于手机回退）。
  - 配套 Android 薄壳（用于 `scopen` 深链；不包含在本仓库）。

## 安装

### 从 GitHub 安装

```bash
dsh plugin --profile <profile> add github:Allenyou1126/dsh-mobile-notify
# 重启 DSH Web，刷新页面
```

也可以在 DSH 的 **Plugins → 添加插件** 中安装仓库地址。

如果之前启用了旧的 `dsh-web-ui-notify`，请先移除/停用，避免两套通知同时响。

安装/更新后应在 **Plugins → 移动通知** 看到三行：`dsh-mobile-notify`、`dsh-mobile-notify-events`、`dsh-mobile-notify-tool`。三行默认启用；事件触发与模型工具都依赖通知能力行，通知能力关闭时它们会显示为等待状态。

### 本地开发安装

```bash
git clone https://github.com/Allenyou1126/dsh-mobile-notify.git
cd dsh-mobile-notify
npm install
npm run build
dsh plugin --profile <profile> add /absolute/path/to/dsh-mobile-notify
```

`lib/` 是构建产物，但为了支持从 GitHub 直接安装，本仓库会提交它；改源码后请重新执行 `npm run build`。

### 从 0.3.x 升级

- 原有 `dsh-mobile-notify` 行与其配置保留；bundle patch 新增 events/tool 两行。
- `notify.modelTool` 已移除。旧配置中的该字段会被忽略，下一次在配置卡保存时从 profile patch 删除；请改用 `dsh-mobile-notify-tool` 行的开关。
- 如果升级后只看到旧行，重新安装/更新 bundle 并重启 DSH；三行来自新 bundle patch，不来自 profile 手写配置。
- 关闭 `dsh-mobile-notify` 行会同时停用事件与工具；关闭 events/tool 不影响 core。

## 配置

安装后打开 **Plugins → 移动通知 → Configuration**。

| 配置 | 说明 |
|---|---|
| DSH 外部地址 | 外部可访问的 DSH 基址，经 oauth2-proxy/反向代理；用于 bootstrap 与 `scopen` 回退链接。bundle 里有一个可启动的默认值，不是你的域名时务必修改。 |
| 推送通道 | 先保持 `dryRun` 联调；确认 presence/ack 与浮动卡正常后切到 `Server酱³`。 |
| SendKey | Server酱³ App 的 `sctp...` 密钥。写入 DSH credentials，页面只显示“已配置”，可清除。 |
| Android 包名 / fallback URL | `scopen` 拉起目标与拉起失败时的网页地址；使用自己的薄壳时改成自己的包名。 |
| TAG 分组 | 启用/关闭、namespace、是否发送 catch-all/事件 Tag、逐项覆盖、额外 Tag。 |
| 提醒行为 | 审批、提问、计划确认、turn 完成；浮动卡、Web Notification、严格/普通送达、切换等待时间。事件触发行关闭时这些开关不生效。 |
| 内容详细度 / 隐私 | `summary` / `title` / `generic`，以及会话标题、原因、工具名是否进入通知。 |
| 高级限额 | 请求体、入站限流、推送频率/超时/重试。 |

首次联调建议：

1. 保持 `dryRun`，发送配置卡里的测试推送。
2. 在 DSH 页面触发一次审批/提问，确认浮动卡与点击跳转。
3. 需要手机回退时填写 SendKey，切到 `Server酱³`。
4. 确认 Server酱³ App 的通知权限、MiPush 和关联启动已放行。

保存普通配置会按 DSH 规则重启通知能力行；配置卡会显示“保存请求已发出，正在确认…”，等待重新读取即可，不要连续重复提交。配置卡会显示三行的当前启停状态，但行开关本身在 Plugins 页操作。

### 浏览器通知权限

`turnDone` 只有在浏览器 **确认显示 Web Notification**（`onshow`）后才抑制 Server酱³。请在配置卡的“浏览器通知权限”处点“请求通知权限”，或开启 `turnDone` 后保存（保存也是一次用户手势，会请求权限）。

权限为 `default`/`denied`、或通知显示失败时，不会产生成功 ack，Host 仍可能按回退规则推 Server酱³。这是有意的：只有真正成功的 Web Notification 才算 Web 已送达。

## 模型主动推送（`mobile_notify`）

插件向模型提供一个 `mobile_notify` 工具。它用于**用户明确要求通知**的场景，例如：

- “跑完后推一条通知给我。”
- “构建完成后提醒我。”
- “十分钟后如果还在跑，就通知我。”

页面打开时，Client 每 5 秒向插件自己的 `GET /mobile/notices` 取一次待发送通知，并发布成该会话的 pending 提醒；Host 为此保留 15 秒的 ack 宽限（`src/shared/timing.ts` 的 `NOTICE_POLL_MS` / `NOTICE_ACK_MS`）。页面不可见、或宽限内没有 ack 时，仍按回退规则推 Server酱³。

工具参数：

| 参数 | 必填 | 说明 |
|---|---|---|
| `title` | 是 | 通知标题，最多 60 字符；`summary` 下显示为 `DSH · <title>`，`title`/`generic` 下显示为 `DSH · 通知`。 |
| `body` | 否 | 纯文本正文，最多 1000 字符；保留换行。省略时使用标题；`title`/`generic` 下会被隐私档位隐藏。 |

行为：

- 工具只负责把通知排入 Host 的决策流程并返回 `queued: true`；后续与审批/提问使用**同一个 `DecisionEngine`**：页面存在时先显示浮动卡/Web Notification 并等待 ack，页面不存在或 ack 失败时才回退 Server酱³。
- 遵循 `notify.detail` / `privacy.*`：`summary` 显示标题/正文和会话；`title` 只显示“DSH · 通知”和会话；`generic` 不显示标题正文、会话名或原因。正文仍会清洗控制字符并转义 Markdown。
- 遵循 `debounceMs`、`graceMs`、presence、`inPage`、`inPageCountsAsDelivered`、`webNotification` 和 `limits.pushPerMinute` 等既有约束。
- 带默认 TAG `dsh|dsh-notice`；可在配置卡“逐项覆盖事件 Tag”里改 `notice`。
- 当前会话 id 有效时，消息附 `scopen://...&kind=notice`，点击可回到该会话；没有会话时回退到配置的网页地址。
- `transport=dryRun` 时只在最终回退阶段记录，不真正发送。
- 在 **Plugins → 移动通知** 中关闭 `dsh-mobile-notify-tool` 行后，模型看不到该工具；审批/提问提醒不受影响。关闭事件触发行也不会移除模型工具。

> 该工具只应在用户要求通知时调用；模型不应把普通回复、审批或提问重复推送成额外通知。

## 按对话开关 turnDone

默认使用配置卡里的全局 `notify.turnDone`。每个对话标题栏右侧有一个 **🔔 完成通知** 按钮：

- 点击开启/关闭该对话的 turn-done 通知；
- 开关值保存在插件自己的 storage domain（`mobile_notify/turn_done`，落在 `${DSH_HOME}/storages`），不写入 Session 日志，重启 DSH 或重开对话后保留；storage 服务不可用时退化为进程内生效；
- 未设置过的对话继续跟随全局 `turnDone`；
- 只影响该对话的 turn-done，不影响审批/提问或 `mobile_notify`。

## Server酱³ TAG

Server酱³ 的 `tags` 是 `|` 分隔的字符串；App 会按消息自动聚合 Tag，并支持过滤/阅读偏好，但不能手工改名或删除 Tag。

默认：

| 事件 | Tag |
|---|---|
| 全部 DSH 消息 | `dsh` |
| 审批 | `dsh-approval` |
| 提问 | `dsh-question` |
| 计划确认 | `dsh-plan-review` |
| turn 完成 | `dsh-turn` |
| 测试推送 | `dsh-test` |
| 模型主动推送 | `dsh-notice` |

- 只使用稳定、低基数的分组；不使用会话名、原因、sessionId 或 SendKey 做 Tag。
- 总数默认 ≤ 8；额外 Tag ≤ 6，每个 1–32 字符。
- Tag 只有在该消息出现后才会出现在 App 侧栏；先发一次测试推送，再设置过滤偏好。
- 在 App 内关闭某类 Tag 的阅读偏好后，不会再被该类消息打扰。

## 安全与隐私

- `/mobile/presence`、`/mobile/ack`、`/mobile/notices`、`/mobile/health`、`/mobile/settings` 等接口使用 DSH Cookie + Origin 校验；`/mobile/bootstrap` 应放在 oauth2-proxy 后面，DSH 只监听 loopback。
- SendKey 只存在 Host 的 DSH credentials；不会出现在 profile 配置、`/mobile/config`、`/mobile/settings` 响应、health、日志或通知中。
- 推送默认只带摘要，按 `detail`/`privacy` 降级；`generic` 不包含会话名、原因或工具名。
- `scopen` 只带会话标识和必要的请求字段，不携带 token/Cookie/任意 URL；薄壳只读白名单 extras。
- 不在通知内批准/拒绝；必须打开对应会话，由 DSH 自身处理审批/回答。

## 限制

- 本仓库不包含 Android Shell，也不实现 FCM、Mi Push SDK、SSE/长连接、前台服务或 Web Push；模型通知的页内送达依赖 5 秒轮询，因此最迟约 5 秒出现。
- 页面完全关闭后没有 Web Notification；若手机不在前台，由 Host 在 grace 超时后回退 Server酱³。
- Server酱³ 的锁屏详情、Tag 过滤和阅读偏好由 App 控制，插件无法替用户设置。
- `turnDone` 默认关闭；它没有浮动卡，只有成功显示 Web Notification 才抑制 Server酱³。
- `turnDone` 不推子代理；无法可靠判定时保守不推。
- turn-done 的按对话开关只覆盖该会话；“跟随全局”通过不设置该会话覆盖实现。
- `mobile_notify` 走与审批/提问相同的 Web-first 决策；关闭 `dsh-mobile-notify-tool` 行后模型不再看到该工具，Client 也不再轮询 `/mobile/notices`。
- 关闭事件触发行后，审批/提问/turn 不再由本插件触发；Client 的自动浮动卡/系统通知与标题栏 turn 按钮也会按层关闭。模型工具仍可用。
- Client 的层状态在页面 focus/visibility 恢复时刷新，最长约 60 秒；Host 侧行开关立即生效。
- 当前阶段未做真实 HyperOS/MIUI 设备、MiPush 和 `scopen` 关联启动的端到端验证；`dryRun` 与 Web 侧已验证。

## 开发

```bash
npm install
npm run check     # typecheck + node:test + esbuild
npm run build     # lib/index.js + lib/events.js + lib/tool.js + lib/client.js
npm test
```

源码结构与协议细节：

- [.agents/specs/architecture.md](.agents/specs/architecture.md)：HTTP API、presence/ack、决策状态机、TAG、配置 schema。
- [.agents/specs/goals.md](.agents/specs/goals.md)：目标、非目标、里程碑与验收清单。
- [.agents/specs/tech-stack.md](.agents/specs/tech-stack.md)：技术选型与构建方式。
- [docs/DETAIL.md](docs/DETAIL.md)：插件详情、TAG 用法与排障。

## 状态

`0.5.0`，适配 DSH 0.3.0-alpha.1：不再使用 DSH 的实验性 Session 插件记录，per-session turnDone 改存插件自己的 storage domain，模型通知改由插件路由 + Client 轮询送达页面；`defineTool` 按官方示例保留，依赖通过 peer/普通依赖声明。通知能力/事件触发/模型工具三行独立启停不变；134 项单元测试和构建通过。真机与 HyperOS 的 Server酱³、MiPush、`scopen` 拉起仍需实机验证。
