# HTTP 试用部署

常规 `docker-compose.yml` 继续要求 HTTPS。用户明确要求暂不使用证书时，单独使用本目录的 HTTP 试用配置。此模式的密码、令牌和消息密钥传输没有 TLS 保护，只使用测试账号和测试内容。浏览器系统通知、麦克风等依赖安全上下文的能力可能不可用。

在仓库根目录执行（将地址替换成实际地址，端口与 `IM_HTTP_PORT` 保持一致）：

```sh
sh deploy/prepare-http.sh http://server:8080
docker compose --env-file .env -p imapp-current -f deploy/docker-compose.http.yml config --quiet
docker compose --env-file .env -p imapp-current -f deploy/docker-compose.http.yml build
docker compose --env-file .env -p imapp-current -f deploy/docker-compose.http.yml up -d
```

准备脚本不会覆盖已有 `.env`。密钥由服务器生成，不能提交 Git。API 只接入 Docker 内网，不暴露后端端口。`Networking:InsecureHttpOrigin` 只允许明确配置的 HTTP Host，默认没有 HTTP 例外。Web 只有这个镜像构建启用同源 HTTP；不能借此访问任意 HTTP API。

旧 IM 容器名称与新容器相同时，在镜像构建完成后停止、改名保留旧容器，再启动新容器。新 Compose 项目使用新的数据卷，不迁移旧账号和聊天。不要执行 `down -v` 或删除旧容器、数据卷。切换失败时停止新容器、改名，恢复旧容器名称并启动即可回退。其他项目容器与 Nginx 配置不需要修改。

访问 `http://server:8080/` 和 `/admin/`。先在聊天端注册测试账号；管理台仍需通过 `IM_ADMIN_USER_IDS` 配置授权，默认关闭管理员登录。升级 HTTPS 时使用根目录 Compose 与有效证书，移除 HTTP 试用配置并重新构建 Web。

对应的桌面试用包需要显式设置 `IM_DESKTOP_ALLOW_HTTP=true`、`IM_DESKTOP_SERVER_URL=http://server:8080` 后运行 `npm run dist:win`。不设置这个开关的桌面包仍然只接受 HTTPS。
