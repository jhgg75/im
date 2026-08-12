# Debug Session: chat-auto-scroll [OPEN]

- **Status**: [OPEN]
- **Issue**: H5 浏览器聊天页进入详情、自己发送消息、收到别人消息时，消息列表没有稳定滚到底部，最后一条消息可能被悬浮输入框遮挡。
- **Debug Server**: http://127.0.0.1:7777/event
- **Log File**: .dbg/trae-debug-log-chat-auto-scroll.ndjson

## Reproduction Steps
1. 打开聊天详情页。
2. 观察首次进入时是否直接定位到最底部。
3. 发送一条消息，观察是否自动贴底。
4. 再触发一条实时消息，观察是否继续贴底且不被输入框遮挡。

## Hypotheses & Verification
| ID | Hypothesis | Likelihood | Effort | Evidence |
|----|------------|------------|--------|----------|
| A | 实际滚动容器命中错误，滚动命令未作用于真实 H5 容器 | High | Low | Rejected |
| B | 滚动触发时机早于 DOM 高度稳定时机，导致贴底被吞掉 | High | Low | Partially confirmed |
| C | 输入框占位与消息区可视高度计算不一致，导致“看起来没到底” | Medium | Low | Confirmed |
| D | 发送/收消息后的后续布局或历史加载流程覆盖了刚设置的滚动位置 | Medium | Medium | Rejected |

## Instrumentation
- pages/chat/chat.vue
  - A: 初始化完成后的消息与高度状态
  - B: 发送消息完成后的滚动前状态
  - C: 实时收消息后的 shouldFollow 判定
  - D: 布局测量后的实际高度
  - E: H5 真正执行滚动时的容器状态

## Log Evidence
- `.dbg/trae-debug-log-chat-auto-scroll.ndjson`
- 关键证据：
  - `D layout measured`: `viewportHeight=913`、`contentHeight=180`、`messageCount=0`
  - `E h5 scroll applied`: `scrollHeight=913`、`clientHeight=913`、`targetTop=0`
  - 说明在消息不足一屏时，页面根本没有形成可滚动距离，问题不是“滚动命令失效”，而是“内容默认贴顶部显示”。
  - 有消息较多时，`E h5 scroll applied` 记录为 `scrollTop=1544`、`scrollHeight=2340`、`clientHeight=796`
  - 说明 H5 强制滚动本身可以生效，严重问题出在消息区布局没有默认贴底。

## Fix
- 将聊天页根容器从 `min-height: 100vh` 改为 `height: 100vh` 并隐藏外层溢出。
- 将 `.message-stack-wrap` 和新增 `.message-list` 设为纵向 flex，并用 `justify-content: flex-end` 保证消息不足一屏时也贴底显示。
- 保留 H5 原生滚动贴底逻辑，用于消息超过一屏、自己发送消息、别人发来新消息时继续自动滚动。

## Verification Conclusion
- 进入聊天页默认底部、消息不足一屏也贴底：应由布局修复保证。
- 自己发送/别人来消息时自动贴底：由现有 H5 强制滚动逻辑继续保证。
- 当前等待用户在真实登录态下确认最终表现。
