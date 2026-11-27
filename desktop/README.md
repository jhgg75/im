# Windows 安装版

Electron 加载部署后的 HTTPS PC 页面，复用 Web 的 API、实时连接、免打扰、分端登录和已读同步。安装包不包含服务器、数据库或账号数据，需要联网连接 IM 服务。

## 构建

使用 Node.js 24，在本目录执行 `npm ci`、`npm test`、`npm run dist:win`。Windows x64 NSIS 安装器输出到 `../output/desktop/IM-Setup-<版本>-x64.exe`。可选择当前用户或所有用户安装；当前用户安装无需管理员权限，所有用户安装需要 Windows 授权。目录页自动在所选父目录下添加 `IM`，已有末级 `IM` 不重复添加；拒绝与源码目录混用，以及升级安装在磁盘根目录或源码目录中的旧版本。

首次启动填写 HTTPS 根地址；也可以在打包前设置 `IM_DESKTOP_SERVER_URL` 预填默认服务器地址。生成的 `build-config.json` 不提交仓库。连接成功后地址保存到当前 Windows 用户的数据目录，后续从托盘右键“连接服务器”修改。

开发模式 `npm start` 额外允许回环 HTTP 地址，安装包默认仅允许 HTTPS。服务端证书必须通过系统正常校验。线上页面没有 Node.js 权限，隔离的聊天 preload 只开放提醒方法，主进程校验来源窗口、主 frame 和服务地址；配置窗口单独隔离且只开放连接所需的两个 IPC 方法。

窗口没有顶部菜单栏。点击关闭会隐藏到托盘，点击托盘图标恢复，托盘右键“退出 IM”结束进程。窗口未聚焦时，服务器允许提醒的新消息和新好友申请触发任务栏与托盘闪烁，恢复聚焦后停止。悬停提示显示最近的未读消息发送者、摘要和未读总数，需要部署包含提醒数据的聊天前端。免打扰继续使用服务器的通知规则。PC 会话列表宽度和输入区高度可拖动并保存。

用户明确选择无证书试用时，可以设置 `IM_DESKTOP_ALLOW_HTTP=true` 生成 HTTP 试用包，配置页会显示传输未受 TLS 保护的提示。它需要配合 `deploy/docker-compose.http.yml` 使用，只用于测试；正常构建不启用这个例外。

## 验证

启动本地聊天 H5 服务后执行 `npm run test:smoke`，覆盖 HTTP 拒绝、连接失败恢复、加载 PC 登录页和远程页面隔离。它使用独立临时用户目录，不读取已有登录令牌。`IM_DESKTOP_TEST_SERVER_URL` 可指定其他本地开发站点。

安装后设置 `IM_DESKTOP_TEST_EXECUTABLE` 为实际安装的 EXE 路径、`IM_TEST_API_URL` 为部署站点地址，再执行 `node tests/installed-smoke.cjs`。该检查创建独立测试账号，验证安装版真实登录、PC 界面、单实例与页面隔离；账号和令牌不会写入仓库。

同样的环境变量可用于 `node tests/lifecycle-smoke.cjs`、`node tests/forms-smoke.cjs`、`node tests/chat-layout-smoke.cjs`，分别检查托盘生命周期、窗口与注册提示、历史定位与尺寸保存，以及真实消息和好友申请提醒。最后一项会创建独立验收账号和群聊。`tests/installer-paths.cjs` 使用 `IM_NSIS_COMPILER` 指定的 makensis 编译并验证目录函数。

默认未配置代码签名证书，安装包为未签名的测试构建；对外正式分发时在构建环境配置签名证书。当前不提供自动更新，线上页面随服务端部署更新，Electron 宿主升级需要重新安装。
