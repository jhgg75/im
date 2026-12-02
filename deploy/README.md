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

## 已构建后端产物

服务器下载 SDK 受阻时，可以在开发机完成 `dotnet publish -c Release` 和业务验收，再上传发布产物。使用 `Dockerfile.api-artifact` 构建 `imapp-current-api:artifact`，并在上面的 Compose 命令追加 `-f deploy/docker-compose.api-artifact.yml`。发布包的 `api/` 只包含运行程序集、依赖、运行时配置和已核对的 `appsettings.json`，不包含本地数据库、上传、日志或开发密钥。

该 Dockerfile 默认使用官方 ASP.NET 8 运行镜像；`IM_API_RUNTIME_IMAGE` 构建参数可指定已核实版本的可信现有运行镜像。它清理的 `/app` 仅属于新镜像构建层。上传后先校验 SHA-256，再构建和切换服务。现有 Web 镜像可以沿用同一次源码构建产生的镜像。

来自Windows归档的Web产物可能带有仅所有者可读的权限。构建静态站点镜像时，应将 `/usr/share/nginx/html` 中目录设为755、文件设为644，避免Nginx工作进程返回403；修复必须进入镜像层，不能只修改运行中的容器。

## 第三方登录的出站网络

先检查容器内对 `github.com` 和 `api.github.com` 的TLS连接，不能仅凭浏览器访问成功判断。如果服务器默认DNS解析不可达，可在私有 `.oauth.env` 设置 `IM_GITHUB_IPV4` 为经可信DNS和GitHub官方 `/meta` 地址范围核验、且正常通过TLS校验的主站地址，并追加 `-f deploy/docker-compose.oauth-network.yml`。此覆盖只作用于IM API容器，未关闭证书校验；固定地址需在失效时重新核验更新，不应写入源码。

若默认1500 MTU导致.NET容器的GitHub握手超时，而独立1280 MTU网络可以正常响应，该覆盖也可将IM网络MTU设为1280（可用 `IM_DOCKER_MTU` 调整）。需先确认该网络只连接IM容器，再在保留数据卷的情况下重建网络。不要使用 `down -v`；其他项目网络不受此覆盖影响。

使用固定GitHub路由时，运行 `python3 deploy/refresh-github-route.py --project-dir /实际部署目录` 检查和恢复。脚本仅在当前地址失效时解析替代地址，限定为GitHub官方 `/meta` 公布的主站IPv4范围，并使用原域名验证TLS与HTTP响应；不可达时保留原配置。恢复只更新私有配置中的 `IM_GITHUB_IPV4` 和IM API容器现有的独立hosts条目，不重启API，也不触及其他项目。`python3 deploy/test-github-route.py` 验证地址边界和配置保留规则。

Linux部署可通过systemd的oneshot服务每两分钟运行该脚本，设置 `TimeoutStartSec=90`、`UMask=0077`，并使用项目的绝对目录。网络、官方元数据或容器不可用时，只记录失败类别，下一次自动重试；不在日志中打印OAuth密钥、授权码或令牌。
