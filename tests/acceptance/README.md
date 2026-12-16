# IM API 验收

## 图片预览、视频进度与收藏表情

构建 Release API 和聊天 H5 后，运行 `node desktop/tests/chat-media-latest-smoke.cjs`，验证 PNG/JPEG/WebP/GIF、旧缓存回退、主窗口被最大化预览遮挡后的授权校验、首次进入贴底及主动翻历史。该脚本还在两个隔离窗口中检查视频粘贴待发送、限速上传的双方百分比圆环、最终视频替换及右键复制再发送。

视频验收还包括超过 100 MB 的原生复制、4 MB 分片中断重试与下载哈希、拖拽、取消后重试、实际解码播放，以及全屏按钮和 Esc 返回。夹具使用 [MDN CC0 flower.mp4](https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4)，固定 SHA-256 为 `0cd83d944a6ca7822b4a8306cecc60a36e859b041f6702c6a1ad9ead78924451`；下载缓存仅在 `.dbg/video-fixtures`，不随客户端发布。

`node tests/acceptance/video-progress-acceptance.mjs` 验证私聊及群聊进度接收范围、真实发送者、限流、字节边界、取消、不生成未读和解散群拒绝上报。`node tests/acceptance/chat-retention-acceptance.mjs` 同时验证独立收藏在真实 Worker 清理、重启及重新登录后仍可读取和发送，原消息仍不可访问，其他账号不能使用收藏引用。

`npm --prefix desktop test` 包含上传终态竞态、旧收藏迁移、仅清除服务器确认失效的收藏及网络错误保留的回归用例。

## 聊天保留任务、在线状态与缓存

先构建当前 Release Host、聊天 H5 和 Vben 管理台，在仓库根执行：

```powershell
node tests/acceptance/chat-retention-acceptance.mjs --ui
node --experimental-vm-modules --test frontend/chat/tests/chat-retention-checks.cjs
npm --prefix desktop test
```

API 脚本使用独立 SQLite、随机账号与密钥，验证管理员认证、默认三天及北京时间零点、首次启动不立即删除、配置范围与并发、重启持久化、PC / 移动在线合并、停用与动态启用、实际 Worker 分批删除、引用外键、预览和未读、附件拒绝、单调消息序号、租约竞争、故障事务回滚与重试。只将该次临时库的任务时间调至过去，不修改服务器时间或正式数据。

`--ui` 使用真实 H5 / Vben 生产构建与隔离 Electron 目录，检查配置保存、刷新、删除规则确认、390px 布局、PC 搜索间距、已缓存消息收到清理推送后从页面及原生缓存消失，以及实际连接关闭后管理台显示未在线。截图和日志位于被 Git 忽略的 `.dbg/chat-retention-*`。前端与桌面单测覆盖授权过期、断网、换号、旧请求竞态、清理边界回退与账号隔离；SQL Server 的追加迁移和生产环境发布需另行验收。

## 客户端修改密码

构建 API 与聊天 H5 后，设置 `IM_TEST_API_DLL` 为该次 Release 的 `IMApp.HttpApi.Host.dll`，执行 `node tests/acceptance/admin-password-acceptance.mjs --client-ui`。脚本使用隔离数据库和随机测试账号，覆盖当前密码、新密码长度、重复密码、未授权访问、失败时会话保留、成功后的 PC/移动实时断线与刷新令牌/后台会话失效，以及重启持久化。

`--client-ui` 通过 Electron 加载真实 H5 和 API，验证电脑端、390px 手机布局、深浅主题、确认取消、错误反馈、防重复提交、输入清理、改密后旧密码失败及新密码登录。测试不读取正式管理员密码，不操作正式账号，也不在诊断记录中保存密码或令牌。

同一脚本覆盖 GitHub / Gitee 来源标记及改密限制、管理员专用令牌、群封控后的加密 HTTP / Hub 拦截、群主限制、解封保留原群禁言、管理员解散后的在线/离线通知与历史访问边界及重启持久化。可设置 `IM_TEST_LEGACY_API_DLL` 为升级前程序集，先在旧结构创建账号和群，再验证兼容升级。

构建管理端后附加 `--ui` 验证注册来源列、授权账号无改密操作、封控/解封/解散确认与取消，以及真实列表刷新。Windows 无前台测试窗口时可设置 `IM_TEST_OFFSCREEN=true` 使用 Electron 离屏渲染。

## 国家地区资料与账号复制

设置 `IM_TEST_LEGACY_API_DLL` 为升级前API、`IM_TEST_API_DLL` 为本次API，然后运行 `node tests/acceptance/profile-location-acceptance.mjs`。使用隔离SQLite验证追加列、旧账号与会话保留、部分更新兼容、输入校验、访问边界、重启持久化和清空字段。实际EXE设置 `IM_DESKTOP_TEST_EXECUTABLE`、`IM_TEST_API_URL` 后运行 `node desktop/tests/profile-location-smoke.cjs`，验证真实保存、刷新、完整账号复制、无页面滚动及浅深主题按钮颜色；脚本会创建两名专用验收用户并恢复剪贴板内容。

## GitHub / Gitee OAuth 2.0

桌面回跳验收同时覆盖托盘实例唤醒、无效链接拒绝、DPAPI加密交接以及退出客户端后凭回跳参数恢复登录；回调页分别检查网页返回链接与桌面 `imapp://` 链接。Windows安装器注册可另设 `IM_NSIS_COMPILER` 后运行 `node desktop/tests/oauth-protocol-installer.cjs`，使用独立临时协议验证路径含空格时的引号和卸载所有权判断，不覆盖用户的IM协议。

先构建API，再设置 `IM_TEST_API_DLL` 为构建的 `IMApp.HttpApi.Host.dll` 并执行 `node tests/acceptance/oauth-login-acceptance.mjs`。可额外设置 `IM_TEST_LEGACY_API_DLL` 为旧版API程序集，验证已有数据库升级后账号及会话保留。该脚本自行启动隔离SQLite/API和本地GitHub模拟端，不读取真实GitHub密钥或连接公网数据库。覆盖state、PKCE、浏览器关联Cookie、一次性兑换、错误和取消、首次注册、同名隔离、跨端会话、刷新退出、并发注册和封禁/删除边界。设置 `IM_TEST_OAUTH_PROVIDER=github` 或 `gitee` 分别运行两种平台；额外设置 `IM_TEST_OAUTH_UI=true`、`IM_DESKTOP_TEST_EXECUTABLE` 为本次安装版EXE、`PLAYWRIGHT_BROWSERS_PATH` 为独立测试浏览器目录，可验证桌面自动登录、Web弹窗、移动浏览器回跳和深浅主题选中颜色。模拟端地址只在显式Testing环境允许，并强制loopback；生产始终使用对应平台官方端点。

使用 Node.js 20.19 或更高版本，无需安装额外测试依赖。先按仓库根目录 README 启动 API；脚本通过 `IM_TEST_API_URL` 选择目标，默认使用开发地址 `http://localhost:58034`。地址可以带部署路径，不能包含账号、密码、查询参数或片段。

## 跨端已读同步：16 项

与免打扰一起验证时，可使用[临时 SQLite 验收入口](../../.codex/knowledge/pitfalls/验收环境.md)，避免向正在运行的服务写入测试账号。

```powershell
node tests/acceptance/conversation-read-sync-acceptance.mjs
```

使用聊天端已有的 SignalR 依赖，运行前需在 `frontend/chat` 完成 `npm ci`。脚本创建三个带 `read_sync_` 前缀的独立账号和一个验收群，不替换现有用户登录；PC 和移动端以同账号两类真实会话进行检查。覆盖双向已读推送、HTTP / Hub 调用、事务提交、并发及旧水位、未读新消息、权限隔离、重复通知、免打扰和断线重连。

默认测试密码随机生成，不输出或保存；可通过 `IM_TEST_READ_SYNC_PASSWORD` 预先指定自行保存的密码用于后续界面验收。测试数据保留，末尾会在验收群留 1 条未读消息。报告为 `TestResults/acceptance/conversation-read-sync-acceptance.json`，不包含令牌、密码或密钥。

## PC / 移动端会话：15 项

```powershell
node tests/acceptance/client-session-acceptance.mjs
```

使用聊天端已有的 SignalR 依赖，运行前需在 `frontend/chat` 完成 `npm ci`。脚本创建一个带 `session_qa_` 前缀的独立账号，密码在运行时随机生成且不保存或输出；不会替换现有用户的登录。检查两个类型并存、各自同端替换、定向断线、旧 HTTP/刷新/重连被拒绝、非法类型和错误密码不影响现有登录、正常刷新不改变会话、共用实时消息、按签名会话退出、两端正常并发及同端两次正常并发。测试结束退出本脚本的有效会话，保留验收账号和自聊记录。

报告为 `TestResults/acceptance/client-session-acceptance.json`，不包含密码、访问令牌或加密密钥。

## 免打扰、好友验证提示、群头像与朋友圈详情：17 项

```powershell
node tests/acceptance/chat-notification-details-acceptance.mjs
```

此脚本使用聊天端已有的 SignalR 依赖，运行前需在 `frontend/chat` 完成 `npm ci`。它创建 11 个带唯一 `notify_qa_` 前缀的账号、一个 10 人群、一组好友关系及相应私聊、消息和朋友圈数据，覆盖真实加密 HTTP 和 SignalR 投递。检查免打扰静默、@ 本人例外、@ 他人不可绕过、恢复通知、自发消息与系统消息静默、私聊伪造 @ 不可绕过、双方同一条好友验证提示、重复处理防重、系统消息不可伪造、群头像人数上限与当前资料、单条动态详情及认证、好友、反向拉黑权限。

仅在允许创建验收数据的开发或测试环境运行。密码运行时随机生成，不保存或输出；账号和测试数据保留，临时拉黑在检查后恢复。报告为 `TestResults/acceptance/chat-notification-details-acceptance.json`，不包含令牌、密钥和密码。

从仓库根目录运行下面的命令。报告始终写入当前仓库的 `TestResults/acceptance/`，目录会自动创建，并由现有 `.gitignore` 排除。成功退出码为 `0`，检查失败退出码为 `1`。脚本不打印密码、访问令牌或加密会话密钥。

## 头像资料卡与自聊：24 项

```powershell
node tests/acceptance/profile-card-selfchat-acceptance.mjs
```

此脚本会创建 3 个带唯一账号名的“资料卡验收”用户，上传内置的有效 1×1 PNG 头像，建立好友、备注、共同群和自聊数据。测试覆盖本人/好友/共同群成员/陌生人的资料边界、隐私字段和备注隔离、共同群退出、双向拉黑，以及自聊重复创建、实时资料、消息权限和隐藏后的恢复。

脚本只操作本次新建的用户及其关系；临时拉黑会在检查后解除。QA 账号、群聊、自聊和消息会保留供查看，不会清理其他业务数据。因此应使用允许创建验收数据的开发或测试环境。新建账号名和 ID 记录在 `TestResults/acceptance/profile-card-selfchat-acceptance.json`，控制台只输出结果摘要。

默认在运行时生成测试密码，既不写入报告也不输出。需要随后自行登录这些 QA 账号时，可以在运行前通过环境变量 `IM_TEST_PROFILE_PASSWORD` 提供自己保存的测试密码。测试不依赖本机凭据文件、DPAPI、现有账号或磁盘图片。

## 朋友圈作者过滤与通知分页：15 项

此脚本使用三个现有测试账号，仅进行登录、动态查询和通知查询，不发表内容、不处理申请、不标记通知已读。运行前需要满足：

- 作者账号与好友账号为双向未拉黑好友，且两人各有至少一条可见动态。
- 陌生人账号与上述两人均没有可见朋友圈的好友关系。
- 作者账号有至少 6 条当前可见的互动通知，以覆盖每页 5 条的第二页。
- 三个账号互不相同，验收期间避免新增或删除通知，保证分页顺序可比较。

所有账号名和密码均从环境变量读取，没有默认测试账号：

| 环境变量 | 含义 |
| --- | --- |
| `IM_TEST_OWNER_USERNAME` / `IM_TEST_OWNER_PASSWORD` | 作者及被检查通知的账号 |
| `IM_TEST_FRIEND_USERNAME` / `IM_TEST_FRIEND_PASSWORD` | 与作者互为好友、也有动态的账号 |
| `IM_TEST_STRANGER_USERNAME` / `IM_TEST_STRANGER_PASSWORD` | 无权查看上述两人动态的账号 |

PowerShell 7 示例，密码使用隐藏输入：

```powershell
$env:IM_TEST_OWNER_USERNAME = Read-Host '作者账号'
$env:IM_TEST_OWNER_PASSWORD = Read-Host '作者密码' -MaskInput
$env:IM_TEST_FRIEND_USERNAME = Read-Host '好友账号'
$env:IM_TEST_FRIEND_PASSWORD = Read-Host '好友密码' -MaskInput
$env:IM_TEST_STRANGER_USERNAME = Read-Host '陌生人账号'
$env:IM_TEST_STRANGER_PASSWORD = Read-Host '陌生人密码' -MaskInput
node tests/acceptance/moment-pagination-author-acceptance.mjs
Remove-Item Env:IM_TEST_OWNER_PASSWORD, Env:IM_TEST_FRIEND_PASSWORD, Env:IM_TEST_STRANGER_PASSWORD
```

检查覆盖作者筛选的正反向好友权限、陌生人不可扩权、原通知列表兼容、分页边界、去重与稳定排序、超大页码以及通知所有者不能被查询参数覆盖。报告为 `TestResults/acceptance/moment-pagination-author-acceptance.json`，不保存现有账号名、密码或通知正文。

只检查 JavaScript 语法，不调用接口：

```powershell
node --check tests/acceptance/profile-card-selfchat-acceptance.mjs
node --check tests/acceptance/moment-pagination-author-acceptance.mjs
```

## 群生命周期与聊天滚动回归

`node tests/acceptance/group-lifecycle-acceptance.mjs` 启动独立临时 SQLite API 并创建专用账号，覆盖新群及邀请后立即可见、退出重入、隐藏聊天和旧摘要缺失、非群主解散拦截、在线与离线持久解散提示、原群历史及非成员权限、PC/移动双端已读同步、删除提示后的权限边界。只操作该次临时数据，默认使用当前 Release Host，可通过 `IM_TEST_API_DLL` 指定其他构建。

默认直接执行聊天端 `conversationApi.remove`，覆盖真实客户端参数与服务端绑定。另设 `IM_TEST_GROUP_DELETE_TRANSPORT=body` 或 `query` 分别回归旧客户端 JSON 请求体与 URL 参数，检查冲突或无效参数不会改变会话状态。

`node desktop/tests/chat-stability-smoke.cjs` 需要先构建 H5，并安装聊天端和桌面端依赖。脚本使用独立 API、临时数据库、同源测试代理和隔离 Electron 配置，验证慢请求期间继续滚动及收消息时的历史锚点、分页后滚轮不被延迟写入覆盖、窄屏长昵称表情气泡，以及浅色/深色的会话、消息、收藏、设置和聊天操作菜单。它还验证收到邀请时旧目录响应不会覆盖新结果，以及在线、离线解散后的只读展示与群目录过滤。诊断截图和日志保存在 `.dbg/chat-stability-*`。

## 页面骨架屏与主题过渡

构建 H5 后运行 `node desktop/tests/loading-skeleton-smoke.cjs`。脚本启动临时 SQLite API、同源代理和独立 Electron 配置，创建本次专用账号及数据，分别暂停首屏模块、懒加载页面和业务接口，检查深浅色启动、通讯录各分组、首次消息、朋友圈与缓存刷新、选择和资料弹窗、群邀请的加载取消边界、接口失败重试及空消息状态。还覆盖窄屏群列表、好友申请和聊天消息，以及页面模块失败后的主题与重试。截图和诊断仅写入被 Git 忽略的 `.dbg/loading-skeleton-*`，不操作正式客户端和线上账号。

同一脚本会调用 `desktop/tests/media-picker-recovery-smoke.cjs`，在真实隔离 Electron 中验证聊天发送文件、账号头像、朋友圈多图与窄屏头像的取消后重选、旧 WebView 焦点回退、实际上传预览、临时 URL 释放以及紧凑重试按钮。`node frontend/chat/tests/media-picker-recovery-checks.cjs` 覆盖取消、重复点击、路由切换和 PC/移动拍摄参数；`node frontend/chat/tests/history-media-cache-checks.cjs` 覆盖文本缓存验证、媒体缓存单次读取、撤回和权限失败。

## 朋友圈可见范围、提醒与语言切换

`node tests/acceptance/moment-audience-acceptance.mjs` 使用旧版 Host 创建临时 SQLite 数据后升级，覆盖旧账号和动态保留、重复迁移、双向好友候选搜索分页、四种范围、列表与作者页过滤、详情及图片字节和权限、点赞评论、未读及实时通知、提醒去重和离线持久化，以及无效名单不产生部分写入。`IM_TEST_LEGACY_API_DLL` 和 `IM_TEST_API_DLL` 可分别指定旧版及新版 Host。SQL Server 的追加迁移尚需在对应数据库环境验证。

`desktop/tests/loading-skeleton-smoke.cjs` 还会调用 `moments-options-locales-smoke.cjs`，验证发布范围与提醒的取消和确认、仅自己清空提醒、Esc 只关闭子弹窗、真实发布名单和提醒详情跳转、双击复制完整消息（含表情和换行）、收藏“发送”、中英繁即时切换与重启保存、用户正文和草稿不变、快速历史无骨架闪烁及无加载文字，并覆盖窄屏选择与接口失败重试。设置 `IM_TEST_FOCUS_MOMENTS=true` 可单独验证这一组交互。

## 存储目录、普通文件缓存与网址

`node --test desktop/tests/cache-storage.test.cjs desktop/tests/local-chat-cache.test.cjs` 覆盖设置持久化、大小边界、目录逐文件迁移与原数据保留、目标冲突和链接、失败回滚、旧账号目录兼容、迁移时排队读取、小文件缓存复用、真实字节大小限制、失效链接、撤回及账号隔离。`node frontend/chat/tests/message-links-checks.cjs` 验证网址、标点、括号、换行、表情原文及不安全协议。

构建 H5 后设置 `IM_TEST_FOCUS_STORAGE=true` 运行 `node desktop/tests/loading-skeleton-smoke.cjs`，会使用独立数据库、配置和临时目录调用 `storage-links-smoke.cjs`。它以真实上传和实时投递验证文件自动缓存、开关及大小输入、目录选择取消和实际迁移、系统保存窗口导出原始字节、进程重启后的配置及缓存复用、撤回和清理；网址测试拦截默认浏览器启动并验证点击跳转与双击整条复制。截图覆盖中英文、深浅色，不更改正式客户端配置或用户文件。

## 客户端版本与升级验收

`node tests/acceptance/desktop-releases-acceptance.mjs` 使用临时 SQLite 数据库，验证旧库升级、管理员权限、上传与大小边界、版本顺序、不可变发布、撤回、签名、Range 和差分 blockmap 路径，以及重启后的密钥与记录保留。`IM_TEST_HOST_DLL` 可指定当前发布的 Host。设置 `IM_RELEASE_UI_SCRIPT=desktop/tests/admin-releases-smoke.cjs` 可在同一隔离流程中验收后台真实上传与发布页面。SQL Server 的同等迁移尚需在对应环境验证。

`IM_UPDATE_INSTALL_ACCEPTANCE=true node desktop/tests/update-install-smoke.cjs` 构建独立 QA appId、隔离安装目录与更新缓存，验证冷缓存全量、暖缓存差分及真正静默安装重启，不覆盖用户正式客户端。只在修改升级或安装流程时运行。

`node tests/acceptance/cache-feedback-acceptance.mjs` 使用隔离数据库，先启动旧1.0.17 Host再升级当前Host，覆盖旧图片尺寸、消息版本复用、撤回和引用撤回、权限、反馈去重、管理员处理、并发修订与密文持久化。通过 `IM_TEST_LEGACY_DLL` / `IM_TEST_HOST_DLL` 指定构建文件。

`node desktop/tests/cache-favorites-feedback-smoke.cjs` 需要同源聊天与管理台、隔离API、指定 `IM_DESKTOP_TEST_EXECUTABLE` 和 `IM_TEST_API_URL`，以及预先授权的 `IM_TEST_ADMIN_USERNAME` / `IM_TEST_ADMIN_PASSWORD`。它创建独立用户，验证真实安装版的日期缓存、图片撤回、慢网占位、收藏菜单、反馈与后台处理、新消息提示，以及通过系统文件选择器发布图片、失败保留草稿和好友读取。测试代理对带 `slow-image-qa` 参数的图片延迟2500ms。

`node desktop/tests/chat-layout-smoke.cjs` 覆盖实际拖入文件、粘贴待发送、图片关闭、会话缓存、短文本与长昵称气泡、延迟图片比例和滚动位置，以及托盘显隐和整行导航。`IM_DESKTOP_VERIFY_UPDATES=true` 额外验证 1.0.11 打包客户端的设置更新入口，需要同时指定匹配的 `IM_DESKTOP_TEST_EXECUTABLE`、`IM_DESKTOP_TEST_SERVER_URL` 和 `IM_TEST_API_URL`。这些检查创建独立测试账号，不使用已有账号令牌。

## ChineseBQB 表情库与附件秒传

从仓库根目录执行 `node tests/acceptance/stickers-upload-acceptance.mjs`。脚本启动隔离 SQLite API，覆盖固定素材目录、账号隔离、分组版本冲突、跨端实时变更、首传和哈希复用、并发去重、伪造哈希和长度拒绝、旧客户端上传、附件分类隔离、撤回和离群权限、加密落盘及重启持久化。`IM_TEST_API_DLL` 可指定构建后的 API，不连接公网数据。

目录验收覆盖 115 组、5887 张、小首屏响应、分页搜索、全量个人收藏、839 张大组、按需原图与 WebP 缩略图、不可变缓存、ETag、Range 和资源白名单。加 `--ui` 在同源测试代理和独立 Electron 资料目录中验证真实添加／发送、手选／拖拽／粘贴秒传、浅深主题链接颜色、刷新持久化和 390px 布局；先完成 H5 构建。截图和 API 诊断保存在 `.dbg/stickers-upload-*`，测试密码和密钥随机生成且不输出。`node frontend/chat/scripts/import-stickers.cjs` 另校验全量映射以及 101 张本地图片的尺寸、内容哈希和上游 Git blob。

## 连续消息发送与重试

`node tests/acceptance/message-send-acceptance.mjs --ui` 使用隔离 SQLite、随机账号和独立 Electron 目录，验证消息发送标识去重、旧客户端、不同发送者和会话隔离、撤回与重启持久化，以及慢网连续发送、立即清空、待发送气泡、失败重试、下一条草稿保留、切换会话与移动布局。先构建后端和聊天 H5；`npm --prefix desktop test` 另覆盖队列顺序、重试点击、会话变化及实时确认先于 HTTP 失败的场景。

## Vben 管理台与密码操作

`node tests/acceptance/admin-password-acceptance.mjs --ui` 在隔离 SQLite、随机密码和独立 Electron 资料目录中验证普通账号和匿名访问拒绝、管理员保护、已删除账号、密码长度与确认、旧密码、新旧相同拒绝、PC/移动即时断线、旧访问和刷新令牌失效、管理员会话戳及重启持久化，并检查数据库和日志不含明文密码。`--ui` 还覆盖真实 Vben 生产构建的登录、概览、搜索、修改昵称和群名、密码重置、反馈处理、版本草稿、文件校验、管理员改密及 390px 适配。先运行管理台类型检查和构建，测试不会连接或改写公网账号。
