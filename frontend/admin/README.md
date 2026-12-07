# IM 管理台

管理端基于官方 **Vue Vben Admin 5.7.0** 重构，使用其工作区、构建配置、应用初始化、Pinia、路由布局、菜单、页签、主题、图标和请求客户端。业务页面使用 Ant Design Vue，沿用 Vben 默认风格。这里不运行官方演示应用或 Mock 服务。

应用主题色为 PC 会话选中的绿色 `#15ac70`，通过 Vben 应用级偏好统一传递给菜单、按钮、页签、表单与 Ant Design Vue；保留官方布局和深浅主题。

登录页直接使用官方 `AuthPageLayout` 与 `AuthenticationLogin`，默认左侧插画、右侧表单；窄屏使用官方单列布局。保留真实管理员密码登录及记住账号，未接入的注册、扫码和第三方后台登录入口不展示。

所有分页列表默认每页 10 条，可选 10 / 20 / 50 / 100；查询、重置和改变页大小均回到第一页。前端列表共用分页状态，后台接口未传页大小时同样默认 10 条。

## 启动与构建

需要 Node.js 22.18+ 或 24、pnpm 10.33.4，以及已启动的 IM API。

```powershell
pnpm install --frozen-lockfile
pnpm dev
pnpm --filter @vben/web-antd typecheck
pnpm build
```

开发地址为 `http://127.0.0.1:5174/admin/`。默认代理 API 至 `http://127.0.0.1:58034`；其他本地地址可通过 `IM_ADMIN_API_PROXY` 设置。生产构建输出到 `frontend/admin/dist`，部署在同源 `/admin/`，业务请求使用 `/api/admin`。

## 代码位置

| 位置 | 内容 |
| --- | --- |
| `apps/web-antd/src` | IM 管理业务、路由、会话与接口适配 |
| `apps/web-antd/src/preferences.ts` | 应用级偏好覆盖，默认浅色 |
| `packages/` | 固定版本的官方 Vben 框架包 |
| `internal/` | 官方 Vite、TypeScript、Tailwind 与构建工具 |

框架来源和许可见 [VBEN-SOURCE.md](VBEN-SOURCE.md)。业务调整优先在应用内完成，不直接修改框架默认值。

## 业务入口

- 系统概览：总量、按北京时间统计的近 14 天新增趋势，以及最近注册和建群记录。图表使用 [Apache ECharts 6.1.0](https://github.com/apache/echarts/releases/tag/6.1.0)，许可与版权声明随静态资源发布。
- 用户管理：搜索分页、注册来源、实际在线状态、修改昵称、封禁与解除封禁、重置账号密码注册用户的密码；授权账号不提供密码重置。在线状态合并 PC / 移动端有效连接，每 15 秒安静刷新。
- 群聊管理：搜索分页、成员数量、群状态、群名称维护、封控、解封和解散。封控限制群主和全部成员发送；解散向当前成员持久通知系统管理员解散群聊。
- 意见反馈：查询反馈、处理状态、内部备注与并发修订校验。
- 客户端版本：创建草稿、上传 EXE 与 blockmap、发布与撤回。
- 后台任务：聊天保留任务启停、天数、批次条数与间隔，以及运行状态、清理边界、统计和失败原因。
- 账号安全：验证当前密码后修改管理员本人密码。

管理员授权来自服务端 `Administration:UserIds`，页面不能自行授予权限。后台使用独立 JWT 受众和两小时会话，密码不写入浏览器存储；改密后所有旧会话立即失效。管理令牌保存在当前标签页的 `sessionStorage`，不复用聊天令牌，也不另建演示账号或默认密码。

聊天保留任务默认启用、保留最近 3 天，每天北京时间零点开始，默认每批 200 条、间隔 500 毫秒；首次初始化安排下一次零点。停用在当前批次完成后生效；重新启用或缩短天数需要确认。配置有版本冲突检查；删除不可撤销，延长天数不会恢复已删除消息。客户端缓存同步限制见根目录 README。

## 验收

先构建后端和本管理台，再在仓库根运行：

```powershell
node tests/acceptance/admin-password-acceptance.mjs --ui
node tests/acceptance/chat-retention-acceptance.mjs --ui
```

脚本使用隔离 SQLite、随机密码和独立 Electron 资料目录，覆盖权限、校验、PC/移动会话撤销、刷新令牌、重启持久化和真实后台交互，不修改正式账号。
