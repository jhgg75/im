# Windows 安装版与服务器部署验收

2026-11-27，Windows 开发目录 `D:\im`。业务代码提交 `ca70158`。本次用户选择 Electron，并明确确认先使用 HTTP 试用，不申请证书、不迁移旧账号和聊天数据。

## 交付

- Windows x64 NSIS 安装器：`output/desktop/IM-Setup-1.0.0-x64.exe`，约 115.8 MiB。
- 安装包 SHA-256：`DBE34EFADB92F4E680D8CB1C3DAF4BF7C9A35C554C333ABEF566395D29E57432`。
- 实际安装目录：`D:\im\.dbg\installed-desktop`，使用独立测试用户配置验收。
- 公网站点：`http://1.117.66.143:8080/`；管理台 `/admin/` 继续要求单独配置管理员授权。
- 服务器目录：`/home/ubuntu/imapp-20261127`；Compose 项目 `imapp-current`，新数据卷与旧项目分离。
- 旧 IM 容器停止后保留为 `imapp-api-before-20261127`、`imapp-web-before-20261127`，旧卷未删除。其他项目继续运行。

## 部署方式

通过用户在 Codex 内打开的腾讯云 OrcaTerm 操作 Ubuntu，未继续控制用户的 Edge 窗口。私有源码通过文件管理器上传，未向服务器写入 Git 凭据。服务器生成并保存自己的 `.env` 密钥，不输出或提交密钥。

Web 镜像在服务器完成源码构建；SDK 基础镜像下载较慢，API 使用本地已发布并验证的产物组装运行镜像。核实旧运行时为 Microsoft.NETCore.App / Microsoft.AspNetCore.App 8.0.30 后复用该运行镜像。发布包不含本地数据库、上传、日志和开发配置，SHA-256 校验通过后才构建、切换。

## 验证结果

| 检查 | 结果 |
| --- | --- |
| 聊天 H5 与管理台生产构建 | 通过；聊天端存在已有 Sass 旧 API 提示，运行配置脚本保留为部署时文件 |
| .NET 8 API Release 发布 | 通过 |
| HTTPS 默认策略、限定 HTTP 试用、错误 Host、无效配置 | 4 项实际 Host 启动检查通过 |
| 前端同源 HTTP 范围与旧地址清理 | 通过 |
| 桌面地址及导航限制 | 5 项通过 |
| 桌面开发启动、失败恢复和页面隔离 | 通过 |
| 安装器实际安装、已安装 EXE 公网登录、PC 聊天界面、单实例和沙箱 | 通过 |
| 公网 PC / 移动分端会话与同端互踢 | 15/15 通过 |
| 公网双向已读、重连、新消息边界、免打扰状态保持和 Hub 发送 | 14/14 通过 |
| 现有通知、设备识别及未读回归 | 通过 |

桌面截图：`output/desktop/installed-login.png`、`output/desktop/installed-chat.png`。公网 API 报告位于被 Git 忽略的 `TestResults/acceptance/`。

当前是未配置代码签名的 HTTP 测试构建，不绕过系统安全提示；密码和令牌传输没有 TLS 保护，浏览器系统通知、麦克风等安全上下文能力可能不可用。未进行卸载验收、签名验收或压力测试。
