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
| `frontend/admin` | Vue 3 管理台，使用 Element Plus 和 [Pure Admin Table](https://github.com/pure-admin/pure-admin-table)，支持概览、用户、群聊和客户端版本管理 |
| `desktop` | Electron Windows 安装版，加载 HTTPS PC 页面，参见 `desktop/README.md` |

后端依赖版本统一在 `backend/IMApp/Directory.Build.props`。ABP Framework 8.3.2 负责应用模块、EF Core、工作单元、权限与 API 入口。聊天客户端使用现有用户表和 JWT 协议。管理台通过 `/api/admin/auth/login` 签发专用令牌，管理员权限由 ABP 按配置的用户 GUID 校验。

## 本地开发

首次生成密钥后，将两项值保存到持久的密钥管理位置。复用同一个数据库和附件目录时，每次启动都应加载同一组密钥。

```powershell
$env:ChatEncryption__Key = [Convert]::ToBase64String([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:Jwt__Key = [Convert]::ToBase64String([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
dotnet run --project backend/IMApp/src/IMApp.HttpApi.Host --no-launch-profile --urls http://localhost:58034
```

先创建要授权的 IM 账户，通过聊天登录响应的 `userId` 取得 GUID，再将其填入 `Administration__UserIds` 并重启 API。多个 GUID 用逗号分隔，配置为空时管理台登录关闭。聊天令牌和管理台令牌使用不同的受众。管理台会话有效期为两小时。

在单独终端使用 Node.js 20.19 或更高版本启动聊天端。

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

Compose 从环境变量或本机 `.env` 读取 `CHAT_ENCRYPTION_KEY`、`JWT_SIGNING_KEY` 和可选的 `IM_ADMIN_USER_IDS`。将 `IM_TLS_CERTIFICATE` 和 `IM_TLS_KEY` 指向部署域名对应的 PEM 证书链及私钥文件，再运行 `docker compose up --build -d`。默认对外端口为 8443，可以通过 `IM_HTTPS_PORT` 调整。聊天端位于 HTTPS 根路径，管理台位于 `/admin/`。API 容器只在 Compose 网络内提供服务，供受信任的 Nginx 代理访问。

API 启动时会迁移旧数据库和旧消息附件。维护窗口内先停止所有旧版本写入并备份数据库和附件，确保新版本指向原来的数据卷。也可先执行数据库迁移，再由 Host 迁移原上传目录。手工运行迁移器时应设置与 Host 一致的 `ConnectionStrings__Default` 和 `ChatEncryption__Key`，SQLite 建议用绝对路径。

```powershell
dotnet run --project backend/IMApp/src/IMApp.DbMigrator
```

历史聊天正文、消息附加数据和会话预览会转为 AES-256-GCM 密文。附件逐块加密到 `ChatEncryption__MediaPath`，Compose 使用 `/app/data/message-media`。历史消息中的附件位置会在读取时转换为新的加密链接。数据库历史备份、事务日志和存储快照可能保留迁移前副本，应按现有数据保留策略处理。

## 聊天加密与性能

- 数据库按字段加密，媒体按 64 KiB 分块认证加密。视频拖动进度条只读取覆盖请求范围的分块。
- 最近消息用会话和序号索引读取。关键词搜索在该会话中按序号分批解密匹配，最多返回 50 条结果，最坏需要扫描该会话的历史。
- 发送、历史、搜索、离线同步、会话预览及实时消息正文使用 AES-256-GCM 消息封包。客户端登录后通过受认证的 HTTPS 请求获取封包密钥，服务端用它处理消息和搜索。客户端和服务端应一起升级。生产 API 仅接受 HTTPS/WSS，开发环境仅允许本机回环地址走 HTTP。构建原生客户端时通过 `VITE_IM_API_URL` 设置 HTTPS API 地址。
- 图片、视频、语音和文件使用 30 分钟有效的加密链接。读取时校验签发对象的会话成员身份、消息撤回状态和账号封禁状态，并支持 HTTP Range。有效链接可作为访问凭据，客户端应按私密数据处理。普通文件由 PC 输入区文件夹按钮选择，非空且不超过 100 MB，下载时强制作为附件保存。旧的公开消息附件路径已关闭，基于旧地址保存的本地表情可以从原消息重新收藏。密钥丢失会导致历史内容无法读取。

## 账号封禁

管理台用户列表支持临时封禁、永久封禁和解除封禁。临时封禁到期自动恢复登录资格。封禁会使账号当前的 REST 会话、刷新令牌和实时连接立即失效，解封后账号可以重新登录。配置在管理台授权列表中的管理员由部署配置管理。

## PC 与移动端登录

GitHub 与 Gitee OAuth 2.0 支持登录页一键授权，首次授权自动注册独立 IM 账号，再次授权登录同一账号。以“平台+稳定用户ID”识别账号，不按同名/邮箱合并账号，也不跨平台自动绑定。后续登录保留用户在 IM 修改过的昵称和头像。已封禁或删除的账号不能借助第三方登录重新注册。

在 OAuth App 中分别登记精确回调 `<IM根地址>/api/auth/github/callback` 与 `<IM根地址>/api/auth/gitee/callback`，关闭回调通配符。GitHub不申请仓库、私有邮箱或组织权限；Gitee只保留必选的 `user_info`。服务端私有配置分别设置 `OAuth__GitHub__ClientId/ClientSecret/CallbackUrl` 和 `OAuth__Gitee__ClientId/ClientSecret/CallbackUrl`，某平台缺配置仅关闭该平台按钮。Docker将六项写入权限600、已被Git忽略的 `.oauth.env`，运行Compose时追加 `--env-file .oauth.env`；升级旧Compose还需追加 `-f deploy/docker-compose.oauth.yml`。本机开发直接设置同名环境变量。密钥不能放入前端、安装包、构建参数、源码或公开运行配置。

两种授权都校验随机state、浏览器HttpOnly/SameSite关联Cookie和10分钟有效的一次性交接；GitHub额外校验S256 PKCE，Gitee使用服务端机密客户端的authorization_code流程。第三方Token只用于本次读取身份，不持久化；IM登录结果通过原发起端持有的单独随机凭据兑换，不放入回调URL。Web在新标签页授权，弹窗受阻时支持当前页授权后“返回IM”；Windows安装版使用系统浏览器，授权完成自动进入IM。HTTP试用沿用已配置的单一Origin限制，正常部署使用HTTPS。

1.0.22起，安装版明确传递桌面返回入口，授权结果页通过 `imapp://` 唤醒原客户端，而非在浏览器另开IM。浏览器PC和移动H5不传此入口，仍完成各自的网页登录。安装版对回跳请求与本机待完成授权进行匹配，并用系统加密支持客户端退出后的短期恢复；回跳链接不承载登录凭据。

聊天登录和注册请求支持 `clientType`，取值为 `pc` 或 `mobile`，默认 `pc`。一个账号可以同时保持一个 PC 登录和一个移动登录，同类端的新登录替换旧端。旧端会收到退出提示，其 HTTP、刷新令牌及实时连接都会失效；退出只影响当前端。浏览器根据实际设备标识选择登录类型，窗口宽度只决定界面布局。升级前备份已有数据库；兼容升级新增两个可空会话字段，旧格式聊天令牌需要重新登录一次。

PC 与移动端共用业务规则，允许不同界面交互。免打扰保留真实消息、红点及条数预览，但不计入汇总未读角标。

## 朋友圈范围与界面语言

发表朋友圈支持好友可见、仅自己、部分可见和不给谁看；指定范围最多 500 位好友，提醒最多 20 位有权查看的好友。选择名单支持服务端搜索和分页，取消不会修改原选择。提醒以持久通知保存，离线好友重新登录后仍可查看并进入动态详情。列表、作者页、详情、图片、点赞评论、通知和角标共用服务端可见权限，后续拉黑也会立即撤销读取权限。旧动态升级后保留好友可见；部署时先升级 API，再启用新网页，避免旧 API 忽略范围字段。

设置的“通用”提供简体中文、繁体中文和英语，当前设备保存偏好，即时更新主要业务界面，用户昵称、消息和草稿保持原文。翻译资源位于 `frontend/chat/locales`；修改英文资源后运行 `node frontend/chat/scripts/build-locales.cjs`，使用 `--check` 校验资源与参数。Windows 原生托盘和本地备用窗口仍沿用原界面语言。

PC 双击文字消息可选中整条消息，复制保留表情和换行；快速聊天记录请求不显示骨架，慢请求延迟显示，后台分页继续保留可见消息的位置。

Windows 客户端“通用 → 存储”可查看当前账号的缓存占用、清理缓存、更改目录及设置小文件自动下载。默认自动下载小于 20 MB 的普通文件，可设为 1–100 MB 或关闭；设置仅影响当前设备。目录选择器会在所选位置创建 `IM Files`，已有同名末级目录不会重复添加；有文件的其他目标目录不会被覆盖。更改位置先暂停缓存操作、复制并校验，再持久保存配置和清理原目录，失败时保留原缓存。旧磁盘不可访问时可以启用新目录，原位置不做删除操作。

缓存根目录下使用 `im_<账号标识>`，内部按服务地址、类型和日期隔离；新缓存文件使用 `Msg_`、`Img_`、`File_` 前缀及 `.enc` 后缀，旧目录首次访问时兼容迁移。正文和文件继续加密，缓存不能直接作为原文件打开；点击聊天文件卡片可另存为原始文件。命中缓存仍需联网校验权限和撤回状态，自动下载不会打开或执行文件。

文字消息中的 HTTP、HTTPS 和 `www.` 网址渲染为链接。浏览器打开新标签页，Windows 客户端使用系统默认浏览器；双击选中整条消息时不跳转，消息原文、表情及换行保持不变。

## 可选表情包与附件秒传

聊天表情面板右下角的“+”可打开 ChineseBQB 表情库。首批提供六组 101 张表情，可预览、整组添加、单张加入个人分组、创建或重命名分组及移除；已发送消息不受移除影响。个人选择在现有数据卷中按账号加密保存，跨 PC 和移动端同步；并发修改使用版本检查避免覆盖。经典表情与现有图片收藏入口继续保留。素材来源和固定版本见 `frontend/chat/static/stickers/README.md`。

新版上传会在流式加密存储时计算 SHA-256。再次选择相同内容、相同附件分类和扩展名时，先查询当前账号的上传索引；命中后无需重传文件正文，新的消息仍使用独立权限和下载票据，保留本次文件名。手选、拖拽、粘贴、图片、视频及语音共用上传入口。客户端无法计算哈希时继续正常上传；旧文件在新版首次上传后建立索引。跨账号不会因猜中哈希而获得附件，撤回、离群和账号权限仍实时校验。
