<div align="center">

# IM

一个共用业务逻辑的跨端即时通信项目。支持 Web、移动布局与 Windows 安装客户端。

![.NET](https://img.shields.io/badge/.NET-8.0-512BD4?logo=dotnet&logoColor=white)
![ABP](https://img.shields.io/badge/ABP-8.3.2-2563eb)
![Vue](https://img.shields.io/badge/Vue-3-42b883?logo=vuedotjs&logoColor=white)
![Vben Admin](https://img.shields.io/badge/Vben_Admin-5.7.0-1677ff)
![Electron](https://img.shields.io/badge/Electron-Windows-47848f?logo=electron&logoColor=white)

[本地启动](#本地开发) · [后台说明](frontend/admin/README.md) · [部署](deploy/README.md) · [Windows 客户端](desktop/README.md) · [参与开发](CONTRIBUTING.md)

</div>

## 功能一览

| 模块 | 当前能力 |
| --- | --- |
| 聊天 | 单聊、群聊、回复、撤回、历史分页、已读同步、免打扰与 @ 提醒 |
| 文件与媒体 | 图片、GIF、视频、语音、拖拽和粘贴发送、账号级 SHA-256 秒传 |
| 社交 | 好友申请、通讯录、朋友圈、点赞、评论回复和可见范围 |
| 表情 | ChineseBQB 全量 115 组、5887 张，分页搜索、预览与个人分组跨端同步 |
| Windows | 托盘提醒、本地加密缓存、独立图片预览、检查更新与差分下载、企业微信浅蓝灰主题 |
| 管理台 | Vben Admin 框架、在线状态、密码管理、封禁、群聊、反馈、版本发布与聊天保留任务 |

## 页面预览

以下为独立验收环境截图，展示数据均为测试数据。

![Vben 用户管理](docs/images/admin-users.png)

<details>
<summary>查看更多页面</summary>

![Vben 默认登录页](docs/images/admin-login.png)

![Vben 系统概览](docs/images/admin-overview.png)

![ChineseBQB 表情库](docs/images/sticker-library.png)

</details>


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
| `frontend/admin` | Vben Admin 5.7.0 工作区，基于官方框架与 Ant Design Vue，管理用户、群聊、反馈和客户端版本 |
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

在另一终端启动独立的 Vue 3 管理台。管理台需要 Node.js 22.18+ 或 24 与 pnpm 10.33.4，开发服务器将后台请求代理至本机 58034 端口。

```powershell
cd frontend/admin
pnpm install --frozen-lockfile
pnpm dev
```

访问 [本地管理台](http://127.0.0.1:5174/admin/)。

## iPhone 主屏幕应用

在 iPhone 的 Safari 中打开已部署的 HTTPS 聊天站点，点击“共享 → 添加到主屏幕”，保留“作为网页 App 打开”。图标和名称使用 IM，启动时以独立窗口打开，无需安装证书。聊天需要联网，当前网页端的实时连接在应用打开时工作。iOS 锁屏、切到后台后的消息推送需要另行接入 Web Push。

PC 新消息默认播放提示音，开关和试听入口位于“设置 → 通用 → 消息提示音”。内置清脆、轻柔和双音铃声，选择保存在当前设备。会话免打扰继续由服务器判断，连续消息合并为短提示音。

## Docker 与旧数据升级

Compose 从环境变量或本机 `.env` 读取 `CHAT_ENCRYPTION_KEY`、`JWT_SIGNING_KEY` 和可选的 `IM_ADMIN_USER_IDS`。将 `IM_TLS_CERTIFICATE` 和 `IM_TLS_KEY` 指向部署域名对应的 PEM 证书链及私钥文件，再运行 `docker compose up --build -d`。默认对外端口为 8443，可以通过 `IM_HTTPS_PORT` 调整。聊天端位于 HTTPS 根路径，管理台位于 `/admin/`。API 容器只在 Compose 网络内提供服务，供受信任的 Nginx 代理访问。

API 启动时会迁移旧数据库和旧消息附件。维护窗口内先停止所有旧版本写入并备份数据库和附件，确保新版本指向原来的数据卷。也可先执行数据库迁移，再由 Host 迁移原上传目录。手工运行迁移器时应设置与 Host 一致的 `ConnectionStrings__Default` 和 `ChatEncryption__Key`，SQLite 建议用绝对路径。

```powershell
dotnet run --project backend/IMApp/src/IMApp.DbMigrator
```

历史聊天正文、消息附加数据和会话预览会转为 AES-256-GCM 密文。附件逐块加密到 `ChatEncryption__MediaPath`，Compose 使用 `/app/data/message-media`。历史消息中的附件位置会在读取时转换为新的加密链接。数据库历史备份、事务日志和存储快照可能保留迁移前副本，应按现有数据保留策略处理。

## 聊天加密与性能

文字发送后立即清空输入框并显示待发送气泡，同一会话依次提交；后续输入不受响应速度影响，失败可单独重试，切换会话后已接受的发送继续处理。可选 `clientMessageId` 使用消息主键持久去重，重试继续校验当前权限、发送者、会话和正文，不重复新增消息、序号或未读数；旧客户端省略该字段仍可使用。待发送队列保留在本次登录的内存中。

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

## 聊天记录自动保留

后台“后台任务”可配置聊天清理，默认启用，每天北京时间 00:00 开始删除超过 3 天的私聊和群聊消息，保留最近记录及好友、群成员关系。保留天数支持 1–3650 天，每批 10–1000 条、间隔 100–10000 毫秒，默认 200 条与 500 毫秒。配置持久保存并动态生效；首次升级安排下一次零点，不在启动时立即清空。每批独立事务，失败回滚并在 5 分钟后重试，数据库租约避免多进程重复执行。

任务先提交不可回退的清理时间边界，历史、搜索、离线同步、会话预览及附件访问立即按边界校验，再分批物理删除消息。在线客户端收到通知后锁定并清除当前账号消息、图片和文件缓存；重新登录、重连及返回前台时重新校验。缓存读取使用最长 2 分钟且不跨任务零点的服务器授权，过期或无法校验时不展示缓存，桌面主进程也执行同样的限制。

断网或关机设备不能被即时远程擦除；其缓存继续加密，恢复后先校验再清理。用户主动导出的文件不属于应用缓存。本任务不执行服务器附件磁盘文件、备份或存储快照的物理回收，应另按存储保留策略管理。已删除记录不会因延长保留天数而恢复。

用户管理显示实际聊天连接的在线状态，PC 或移动端任一连接有效即在线，每 15 秒安静刷新；当前部署使用单 API 实例的实时连接登记。

## 可选表情包与附件秒传

聊天表情面板右下角的“+”可打开 ChineseBQB 表情库。提供固定版本的全部 115 组 5887 张表情，可预览、整组添加、单张加入个人分组、创建或重命名分组及移除；已发送消息不受移除影响。个人选择在现有数据卷中按账号加密保存，跨 PC 和移动端同步；并发修改使用版本检查避免覆盖。经典表情与现有图片收藏入口继续保留。目录与个人分组按页加载，缩略图和原图通过服务端按需获取并持久缓存，不把整套原图打进每次安装包。旧版 101 张素材及已选分组继续兼容。素材来源和固定版本见 `frontend/chat/static/stickers/README.md`。

新版上传会在流式加密存储时计算 SHA-256。再次选择相同内容、相同附件分类和扩展名时，先查询当前账号的上传索引；命中后无需重传文件正文，新的消息仍使用独立权限和下载票据，保留本次文件名。手选、拖拽、粘贴、图片、视频及语音共用上传入口。客户端无法计算哈希时继续正常上传；旧文件在新版首次上传后建立索引。跨账号不会因猜中哈希而获得附件，撤回、离群和账号权限仍实时校验。

## 管理员密码操作

用户管理提供“重置密码”，需输入并确认新密码；账号安全提供管理员本人改密，需验证当前密码。密码为 6 至 64 个字符，不允许与旧密码相同。成功后 PC、移动端、刷新令牌及旧后台会话全部失效，需重新登录；重启服务器后仍生效。已删除的用户不可操作，已授权管理员须由本人改密。

聊天客户端在“设置 → 账号 → 修改密码”提供本人改密，仅限账号密码注册的账号；GitHub / Gitee 授权账号不提供入口，客户端和后台改密接口也会拒绝。电脑和移动布局共用同一表单，输入当前密码、新密码和确认新密码后再次确认；新密码为 6–64 位且不能与原密码相同。成功后所有设备退出并使用新密码重新登录，失败时保留原会话。表单取消、切换设置页或关闭时清空输入，密码不写入浏览器存储。

用户资料卡、联系人详情、移动端“我”和账号设置显示来自服务端的 GitHub / Gitee 标记；后台用户列表新增“注册来源”，明确区分授权注册与账号密码注册。标记只返回平台名称，不暴露第三方身份 ID。

后台群管理支持封控、解封和解散，均需管理员专用会话并确认目标群。封控阻止所有成员（包括群主）通过 HTTP / Hub 发送消息，保留群与历史；解封保留原群禁言规则。管理员解散后，包括群主在内的当前成员得到持久化的“该群已被系统管理员解散”提示，离线或服务重启后仍可查看。被移出的成员和非成员不能访问，原历史及发送权限保持关闭。兼容升级为群增加封控状态与解散管理员 ID，原群默认正常。

## 开发与验证

日常修改先提交 `dev`，完成验证后通过 `dev → main` 的 Pull Request 合并。详细约定见 [CONTRIBUTING.md](CONTRIBUTING.md)。

```powershell
dotnet build backend/IMApp/IMApp.sln -c Release
pnpm --dir frontend/admin --filter @vben/web-antd typecheck
pnpm --dir frontend/admin build
npm --prefix frontend/chat run build:h5
npm --prefix desktop test
node tests/acceptance/admin-password-acceptance.mjs --ui
node tests/acceptance/chat-retention-acceptance.mjs --ui
node tests/acceptance/stickers-upload-acceptance.mjs --ui
```

接口和界面验收使用独立 SQLite、随机凭据及独立 Electron 资料目录。更多场景见 [验收说明](tests/acceptance/README.md)。

## 第三方来源

- 管理框架来自 [vue-vben-admin v5.7.0](https://github.com/vbenjs/vue-vben-admin/tree/v5.7.0)，保留官方 MIT 许可与来源，见 [VBEN-SOURCE.md](frontend/admin/VBEN-SOURCE.md)。
- 表情来自 [ChineseBQB](https://github.com/zhaoolee/ChineseBQB)，保留固定提交、内容哈希及原始路径。素材权利与开放数据说明见 [表情来源](frontend/chat/static/stickers/README.md)，不重新声明整套素材为 MIT 许可。
