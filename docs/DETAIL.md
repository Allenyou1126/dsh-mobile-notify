# dsh-mobile-notify

审批、提问、（可选）turn-done 和模型主动推送的 Web 优先通知插件。

- **三层独立启停**：同一 bundle 下有通知能力（`dsh-mobile-notify`）、事件触发（`dsh-mobile-notify-events`）、模型工具（`dsh-mobile-notify-tool`）三行。events/tool 依赖 core；关闭任一事件/工具行不影响其他层。
- **Web 优先**：页面可见且聚焦时在右下角弹出浮动提醒卡；如果当前正在查看的就是触发事件的那个 Session，不弹卡（会话内已显示 pending），按已提醒处理。页面隐藏/未聚焦时使用浏览器系统通知。
- **手机回退**：只有 Web 未成功提醒、且 Android Shell 不在前台时，才通过 Server酱³ App 推送。
- **深链**：Server酱³ 消息里的 `scopen://top.allenyou.dsh?...` 可由 Android 薄壳拉起并回到对应会话。
- **TAG 分组**：默认 `dsh` + `dsh-approval` / `dsh-question` / `dsh-plan-review` / `dsh-turn` / `dsh-test` / `dsh-notice`，可在 Server酱³ App 内过滤。
- **模型主动推送**：`mobile_notify` 工具允许模型在用户明确要求时推送一条自定义标题/正文通知；与审批/提问走同一套 Web-first、presence/ack、detail/privacy 和限流流程。
- **按对话 turnDone**：对话标题栏的 🔔 按钮可单独开启/关闭该对话的 turn-done 通知；设置保存在插件自己的 storage domain（`mobile_notify/turn_done`），不写入 Session 日志。

## 安装

```sh
pnpm install
pnpm build
dsh plugin --profile <profile> add /absolute/path/to/dsh-mobile-notify
# 重启 DSH Web，刷新页面
```

必须做：

1. 打开 **Plugins → 移动通知 → Configuration**。bundle 自带 `publicBase: https://dsh.allenyou.top/` 默认值；如部署地址不同，在配置卡里改“DSH 外部地址”。
2. 确认 **Plugins → 移动通知** 出现三行：core、events、tool；默认启用。通知能力行必须启用，事件/工具行才会激活。
3. 首次联调保持 `dryRun`；确认 presence/ack/浮动提醒卡正常，再在配置卡里切 `Server酱³`。
4. 在配置卡填写 App 版 `sctp...` SendKey。它写入 DSH `credentials`，不会出现在 profile 配置或客户端响应中；可随时清除。
5. 确认手机 App 通知权限、MiPush 和 `scopen` 关联启动已放行。
6. 旧通知插件应已移除（本次安装已执行）；不要与 `dsh-web-ui-notify` 同时启用。
7. 需要模型主动推送时，确认 `dsh-mobile-notify-tool` 行启用；`dryRun` 下会让模型调用一次即可验证。配置卡不再有 `notify.modelTool` 开关。

配置卡保存普通字段后 DSH 会重启通知能力行；“保存请求已发出，正在确认…”期间不要重复提交。完整字段和 TAG 规则见仓库 `.agents/specs/architecture.md` §8.3 / §9 / §10；本文件不重复维护。

## 模型主动推送

`mobile_notify` 接收 `title`（必填，最多 60 字符）和 `body`（可选，最多 1000 字符，保留换行），把通知排入与审批/提问相同的 `DecisionEngine`，工具只返回 `queued: true`。

- 页面打开时，Client 每 5 秒轮询 `GET /mobile/notices`，把待发送通知发布成该会话的 pending 提醒，再显示浮动卡/Web Notification 并等待 ack；页面不存在或 ack 失败时才回退 Server酱³。
- Host 为 notice 保留 15 秒 ack 宽限（`NOTICE_POLL_MS`/`NOTICE_ACK_MS`），覆盖一个轮询周期。
- 遵循 `detail`/`privacy`：`summary` 显示标题/正文和会话；`title` 仅显示“DSH · 通知”和会话；`generic` 不显示标题正文、会话名或原因。
- 遵循去抖、等待 ack、presence、`inPageCountsAsDelivered`、浏览器通知开关和推送限流。
- 默认 TAG 为 `dsh|dsh-notice`，可在“逐项覆盖事件 Tag”中改 `notice`。
- 当前会话有效时附 `scopen://...&kind=notice`；否则使用配置的网页地址。
- 在 **Plugins → 移动通知** 中关闭 `dsh-mobile-notify-tool` 行后，模型不再看到该工具；事件触发行不受影响。

该工具用于“跑完通知我”这类明确请求；不要用它复述普通回复或替代审批/提问提醒。

## 按对话开关 turnDone

对话标题栏右侧的 **🔔 完成通知** 按钮只影响当前对话的 turn-done：

- 点击切换开/关；未设置过的对话跟随全局 `notify.turnDone`。
- 开关写入该 Session 的插件记录，重启/重开对话后仍保留。
- 不影响审批/提问、`mobile_notify`，也不影响其他对话；关闭事件触发行时按钮隐藏。

## TAG 用法

- `dsh`：全部 DSH 消息。
- `dsh-approval` / `dsh-question` / `dsh-plan-review`：需要处理的入口。
- `dsh-test`：配置卡“发送测试推送”的测试消息；可在 App 内单独过滤/清理。
- `dsh-notice`：模型通过 `mobile_notify` 主动推送的消息；默认 `kindTags.notice` 可覆盖。
- 不使用会话名/原因/sessionId 做动态 Tag；Tag 总数默认 ≤8，`extra` ≤6。
- Tag 只有在出现含它的消息后才会出现在 App 侧栏；先发一次测试推送再设置过滤偏好。

## 限制

- 页面关闭后没有 Web Notification；由 Host 在 grace 超时后回退 Server酱³（若手机不在前台）。
- 浏览器通知权限默认拒绝时，右下角浮动提醒卡仍在；手机推送按回退规则执行。
- Server酱³ 的锁屏详情、Tag 过滤和阅读偏好由 App 控制，插件无法替用户设置。
- 不提供通知内批准/拒绝；必须打开会话。
- 当前实现默认不做 FCM/Mi Push SDK、SSE/FGS；模型通知靠 5 秒轮询送达页面，本仓库不包含 Android Shell。
- `turnDone` 默认关闭；它没有 Client pendingInteraction，Client 通过 Session 的 `running: true → false` 观察完成并发送浏览器 Web Notification。只有浏览器确认显示（onshow）才 ack delivered=true 并抑制 Server酱³；未授权/构造失败/onerror 时不 ack，Host 才回退。turnDone 不生成浮动卡。
- 关闭事件触发行后，审批/提问/turn 不再触发；关闭工具行后，未完成的 notice 被取消，Client 停止轮询并回收已发布的通知。
- Client 的层状态在 focus/visibility 恢复时刷新，最长约 60 秒；Host 侧行开关立即生效。

## 排障

- `/mobile/health`：查看 transport、pending/pendingNotices/presence 计数、storage 状态与最近推送结果（需 DSH 登录）。
- 配置卡“发送测试推送”：验证 Server酱³ 链路与 TAG；dryRun 时只记录不发送。
- 配置卡不显示：先确认 `dsh-mobile-notify` core 行处于 active。0.5.0 起不再写 Session 插件记录、不再依赖 `appendPluginRecord`；`@deepseek-ai/dsh-tools` 以 peerDependency 声明，由 DSH profile 解析到运行中安装的副本。core 行仍不显示时，检查 Plugin Manager 的 row diagnostic 与 `/mobile/health` 的 `storage` 字段。
- 模型通知迟迟不出现：确认工具行启用（Client 只有在该行启用时才轮询 `/mobile/notices`）、页面可见；最迟约 5 秒出现，15 秒内不 ack 才回退手机。
- turnDone 重启后丢失：`/mobile/health` 的 `storage` 应为 `ready`；为 `unavailable`/`error` 时说明 storage 服务缺失或打开失败，此时开关只在当前进程内生效。
- 开了 `turnDone` 仍收到 Server酱³：确认浏览器通知权限为 `granted`；未授权时按规则不 ack，Host 会回退。可在配置卡点“请求通知权限”，保存 turnDone 时也会请求。
- 浮动提醒卡不出现：检查 `shell.overlay` 是否可用，或 `notify.inPage=false`。
- 事件触发行显示 pending：确认 `dsh-mobile-notify` core 行已启用且 `sessions` 服务可用；工具行还要求 `tools` 服务。
- 关闭事件触发行后仍看到浮动卡：等待一次 focus/60 秒刷新或刷新页面；Host 侧已停止推送。
- 手机收不到：先测 App 通知权限/MiPush；再测 `scopen` 拉起；最后看 Host 日志中的 `upstream_failed` / `rate_limited`。
- `/mobile/bootstrap` 必须经 oauth2-proxy，DSH 只绑 loopback；不要直接公网暴露。
