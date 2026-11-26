# IM 即时通讯

## 项目结构

`backend/IMApp/IMApp.sln` 是后端解决方案，各层项目位于 `backend/IMApp/src/`。聊天客户端与管理台各自安装依赖、启动和构建。

| 路径 | 职责 |
| --- | --- |
| `backend/IMApp/src/IMApp.Domain.Shared` | 共享枚举、异常和跨层数据类型 |
| `backend/IMApp/src/IMApp.Domain` | ABP 领域实体、领域规则和仓储接口 |
| `backend/IMApp/src/IMApp.Application.Contracts` | 服务接口、请求、响应和管理员权限定义 |
| `backend/IMApp/src/IMApp.Application` | 用例实现和 ABP 工作单元 |
| `backend/IMApp/src/IMApp.EntityFrameworkCore` | ABP EF Core 上下文、仓储和历史数据迁移 |
| `backend/IMApp/src/IMApp.HttpApi` | REST 控制器、SignalR Hub 和上传接口 |
| `backend/IMApp/src/IMApp.HttpApi.Host` | ASP.NET Core 启动、认证、实时通知和附件存储 |
| `backend/IMApp/src/IMApp.DbMigrator` | 独立数据库迁移入口 |
| `frontend/chat` | uni-app IM 客户端，窄屏单列，宽屏 H5 三栏 |
| `frontend/admin` | Vue 3 管理台，使用 Element Plus 和 [Pure Admin Table](https://github.com/pure-admin/pure-admin-table)，支持概览、用户和群聊管理 |

后端依赖版本统一在 `backend/IMApp/Directory.Build.props`。ABP Framework 8.3.2 负责应用模块、EF Core、工作单元、权限与 API 入口。聊天客户端使用现有用户表和 JWT 协议。管理台通过 `/api/admin/auth/login` 签发专用令牌，管理员权限由 ABP 按配置的用户 GUID 校验。

## 本地开发

首次生成密钥后，将两项值保存到持久的密钥管理位置。复用同一个数据库和附件目录时，每次启动都应加载同一组密钥。

```powershell
$env:ChatEncryption__Key = [Convert]::ToBase64String([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:Jwt__Key = [Convert]::ToBase64String([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
dotnet run --project backend/IMApp/src/IMApp.HttpApi.Host --no-launch-profile --urls http://localhost:58034
```

先创建要授权的 IM 账户，通过聊天登录响应的 `userId` 取得 GUID，再将其填入 `Administration__UserIds` 并重启 API。多个 GUID 用逗号分隔，配置为空时管理台登录关闭。聊天令牌和管理台令牌使用不同的受众。管理台会话有效期为两小时。

在单独终端启动聊天端。

```powershell
cd frontend/chat
npm ci
npm run dev:h5
```

在另一终端启动独立的 Vue 3 管理台。管理台需要 Node.js 20.19+ 或 22.12+，开发服务器将后台请求代理至本机 58034 端口。

```powershell
cd frontend/admin
npm ci
npm run dev
```

访问 [本地管理台](http://127.0.0.1:5174/)。

## Docker 与旧数据升级

Compose 从环境变量或本机 `.env` 读取 `CHAT_ENCRYPTION_KEY`、`JWT_SIGNING_KEY` 和可选的 `IM_ADMIN_USER_IDS`。运行 `docker compose up --build -d` 后，聊天端位于 [本地入口](http://localhost:8080/)，管理台位于 [管理入口](http://localhost:8080/admin/)。

API 启动时会迁移旧数据库和旧消息附件。维护窗口内先停止所有旧版本写入并备份数据库和附件，确保新版本指向原来的数据卷。也可先执行数据库迁移，再由 Host 迁移原上传目录。手工运行迁移器时应设置与 Host 一致的 `ConnectionStrings__Default` 和 `ChatEncryption__Key`，SQLite 建议用绝对路径。

```powershell
dotnet run --project backend/IMApp/src/IMApp.DbMigrator
```

历史聊天正文、消息附加数据和会话预览会转为 AES-256-GCM 密文。附件逐块加密到 `ChatEncryption__MediaPath`，Compose 使用 `/app/data/message-media`。迁移会保留原附件 URL。数据库历史备份、事务日志和存储快照可能保留迁移前副本，应按现有数据保留策略处理。

## 聊天加密与性能

- 数据库按字段加密，媒体按 64 KiB 分块认证加密。视频拖动进度条只读取覆盖请求范围的分块。
- 最近消息用会话和序号索引读取。关键词搜索在该会话中按序号分批解密匹配，最多返回 50 条结果，最坏需要扫描该会话的历史。
- 密文的读取和校验由服务端完成。生产入口应使用 HTTPS/WSS，并将 `ChatEncryption__PublicOrigin` 或 Compose 的 `IM_PUBLIC_ORIGIN` 设置为该 HTTPS 入口。
- 附件保留原有的随机链接访问方式，持有链接即可读取。密钥丢失会导致历史内容无法读取。
