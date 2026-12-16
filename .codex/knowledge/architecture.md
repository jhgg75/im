# 架构与调用链

项目使用 .NET 8 与 ABP，版本见 [Directory.Build.props](../../backend/IMApp/Directory.Build.props)，开发入口见 [README](../../README.md)。排查时从有问题的入口追到持久化，再跟着响应和事件回到用户看见的地方。

| 位置 | 职责与核对点 |
| --- | --- |
| [Domain.Shared](../../backend/IMApp/src/IMApp.Domain.Shared)、[Domain](../../backend/IMApp/src/IMApp.Domain) | 枚举、实体与业务约束。核对会话成员是否有效、谁能发言、谁能收到提醒。 |
| [Application.Contracts](../../backend/IMApp/src/IMApp.Application.Contracts)、[Application](../../backend/IMApp/src/IMApp.Application) | 服务接口和 DTO、业务编排、工作单元。新增返回字段要检查列表、详情和实时事件是否都需要。 |
| [EF Core 仓储](../../backend/IMApp/src/IMApp.EntityFrameworkCore/Repositories) | 成员状态、用户会话摘要和消息分别持久化。注意软删除、当前用户过滤、更新竞态与逐会话查询次数。 |
| [REST](../../backend/IMApp/src/IMApp.HttpApi/Controllers)、[ChatHub](../../backend/IMApp/src/IMApp.HttpApi/Hubs/ChatHub.cs)、[Host](../../backend/IMApp/src/IMApp.HttpApi.Host) | 认证主体、授权、传输保护和实时投递。API 返回成功后仍须验证业务结果和各接收端。 |

聊天请求从 [api.js](../../frontend/chat/utils/api.js) 进入 [request.js](../../frontend/chat/utils/request.js)。发消息经过 [MessagesController.Send](../../backend/IMApp/src/IMApp.HttpApi/Controllers/MessagesController.cs) 解封请求、处理附件引用、调用应用服务，再按查看者投影并封装响应。对照 [消息请求](../../backend/IMApp/src/IMApp.Application.Contracts/DTOs/Requests/MessageRequests.cs) 和 [消息响应](../../backend/IMApp/src/IMApp.Application.Contracts/DTOs/Responses/MessageResponses.cs) 核实字段，不把加密信封当消息正文。

回程还包括 [SignalRRealtimeNotifier](../../backend/IMApp/src/IMApp.HttpApi.Host/Extensions/SignalRRealtimeNotifier.cs) → [signalr.js](../../frontend/chat/utils/signalr.js) → [会话列表](../../frontend/chat/pages/index/index.vue) 与 [聊天面板](../../frontend/chat/components/chat/ChatPanel.vue)。涉及 Windows 时继续核对 [预加载桥接](../../desktop/chat-preload.cjs) 与 [主进程](../../desktop/main.cjs)。后台走单独的 [管理 API](../../frontend/admin/apps/web-antd/src/api.ts)、[会话](../../frontend/admin/apps/web-antd/src/session.ts) 和 [路由](../../frontend/admin/apps/web-antd/src/router.ts)。
