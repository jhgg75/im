# HTTP 试用部署

聊天视频的封面由 API 服务使用 FFmpeg 从原视频生成，随原消息执行权限校验，缩略图写入加密媒体目录。两种 API 镜像均固定 Debian Bookworm 的 `ffmpeg` 软件包版本，构建参数为 `IM_FFMPEG_VERSION`。非容器开发环境可通过 `VideoPosters__FfmpegPath` 指定本机 FFmpeg 可执行文件。Debian 构建的许可及源代码信息见包内 `/usr/share/doc/ffmpeg/copyright` 和 [Debian FFmpeg 源码包](https://packages.debian.org/source/bookworm/ffmpeg)。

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

## 已有 HTTP 实例增加免费 IP HTTPS

公网语音使用 `getUserMedia`，需要浏览器信任的 HTTPS；Nginx 终止 TLS 后转发 API 和 WSS。Let's Encrypt 的公网 IP 证书使用 `shortlived` profile，有效期约六天，必须自动续期。使用 Certbot 5.4 或以上版本的 webroot 验证，需要先接受当前订户协议。IP 的 80 端口只增加 `/.well-known/acme-challenge/` 静态路径；保留该端口其他项目的代理路由。443 端口需在服务器及云防火墙放行。

```sh
# IM_PUBLIC_IP 是实际公网 IP；目录只保存 IM 自己的 ACME 账号和证书，不与其他项目共用。
sudo /opt/im-certbot/bin/certbot certonly --preferred-profile shortlived \
  --webroot --webroot-path /var/lib/imapp-acme --ip-address "$IM_PUBLIC_IP" \
  --cert-name imapp-ip --config-dir /var/lib/imapp-letsencrypt \
  --work-dir /var/lib/imapp-letsencrypt-work --logs-dir /var/log/imapp-letsencrypt
sudo python3 deploy/install-ip-tls.py --ip "$IM_PUBLIC_IP" \
  --lineage /var/lib/imapp-letsencrypt/live/imapp-ip --tls-dir /var/lib/imapp-tls
python3 deploy/render-ip-https.py --ip "$IM_PUBLIC_IP" --https-port "${IM_HTTPS_PORT:-443}" \
  --output deploy/.ip-https/nginx.conf
```

私有 `.env` 增加 `IM_HTTPS_PORT=443`、`IM_TLS_DIRECTORY=/var/lib/imapp-tls`、`IM_HTTPS_NGINX_CONFIG`（上述生成配置的绝对路径）、`IM_TRUSTED_PROXY_IPV4`（现有 IM 网络内为 Web 保留的固定 IPv4）和 `IM_DOCKER_SUBNET`（现有网络的子网）。使用当前容器 Compose labels 中的完整文件列表，追加 `-f deploy/docker-compose.ip-https.yml`；继续加载 `.env`、`.oauth.env`，先运行 `config --quiet`，再 `up -d --no-build api web`。若旧网络使用 Docker 自动分配的子网，需要先确认只连接 IM 容器，在维护窗口以相同 Compose 文件列表执行不带 `-v` 的 `down`，再用 HTTPS 覆盖重建显式子网。不要切换 Compose 项目名、数据库、密钥或数据卷。该覆盖保留旧 HTTP 端口，供旧版客户端发现并下载 HTTPS 新版；新客户端构建不再设置 HTTP 例外。

生成器使用证书对应的公网 IPv4 和 HTTPS 对外端口作为固定目标。浏览器通过旧 HTTP 地址访问聊天入口 `/` 或 `/index.html` 时，Nginx 先返回 302，再由 HTTPS 页面发起 GitHub / Gitee 授权。跳转不携带查询参数，浏览器保留原有的 `#` 路由。旧版 Electron 需要加载原站点才能检查更新，仍使用原入口。该兼容判断只影响页面导航，API、更新下载和 OAuth 同源校验不变。仅部署 HTTP 试用版时不加载这份配置。

升级已有双协议站点时，先备份实际挂载的 HTTPS 配置。若镜像的 HTTP 路由与仓库不同，通过 `--http-source` 指定容器内 `/etc/nginx/conf.d/default.conf` 的副本，核对生成结果并保留站点已有的 HTTPS 路由。检查容器内 `nginx -t` 成功后再重载。验证旧书签打开 HTTPS 登录页、两种授权都能跳转、旧版 Electron 入口仍返回 200、更新清单和分段下载可用。

HTTPS 覆盖复用 `frontend/nginx.conf` 的所有生产路由，共用 HTTP 配置中的 WebSocket upgrade map。API 仅信任固定的 Web 容器发送的 `X-Forwarded-Proto`，不将任意客户端 Header 作为 HTTPS 证明。证书目录整体只读挂载；证书安装器校验系统信任链、IP SAN、有效期及公私钥匹配后原子切换 `current`，Nginx 检查或重载失败则恢复前一代证书。运行 `python3 deploy/test-ip-https.py` 验证配置生成和失败回退规则。若 PATH 包含 Nginx，还会在回环地址启动独立实例验证跳转和兼容行为。

systemd timer 每六小时运行同一组私有目录下的 `certbot renew --quiet`，保留 `Persistent=true`；deploy hook 调用上述安装器并追加 `--reload-container imapp-web`。hook 和安装器应以 root 所有的文件安装到 `/usr/local`，私钥及 ACME 状态目录只允许 root 访问。启用后执行 `certbot renew --dry-run`，并核对 timer 下次运行时间及日志。不能只签发一次后依赖手工续期。

切换后验证公网证书信任、安全上下文、登录、WSS、语音上传及播放。GitHub/Gitee OAuth 应用的精确回调和服务端私有 CallbackUrl 一同更新为 HTTPS，保留现有 Client ID、Secret 及权限。HTTPS 是新的浏览器 Origin，Web 存储不会从 HTTP 自动继承，用户需要重新登录一次。

## 已构建后端产物

服务器下载 SDK 受阻时，可以在开发机完成 `dotnet publish -c Release` 和业务验收，再上传发布产物。使用 `Dockerfile.api-artifact` 构建 `imapp-current-api:artifact`，并在上面的 Compose 命令追加 `-f deploy/docker-compose.api-artifact.yml`。发布包的 `api/` 只包含运行程序集、依赖、运行时配置和已核对的 `appsettings.json`，不包含本地数据库、上传、日志或开发密钥。

该 Dockerfile 默认使用官方 ASP.NET 8 运行镜像；`IM_API_RUNTIME_IMAGE` 构建参数可指定已核实版本的可信现有运行镜像。它清理的 `/app` 仅属于新镜像构建层。上传后先校验 SHA-256，再构建和切换服务。现有 Web 镜像可以沿用同一次源码构建产生的镜像。

来自Windows归档的Web产物可能带有仅所有者可读的权限。构建静态站点镜像时，应将 `/usr/share/nginx/html` 中目录设为755、文件设为644，避免Nginx工作进程返回403；修复必须进入镜像层，不能只修改运行中的容器。

## 第三方登录的出站网络

先检查容器内对 `github.com` 和 `api.github.com` 的TLS连接，不能仅凭浏览器访问成功判断。如果服务器默认DNS解析不可达，可在私有 `.oauth.env` 设置 `IM_GITHUB_IPV4` 为经可信DNS和GitHub官方 `/meta` 地址范围核验、且正常通过TLS校验的主站地址，并追加 `-f deploy/docker-compose.oauth-network.yml`。此覆盖只作用于IM API容器，未关闭证书校验；固定地址需在失效时重新核验更新，不应写入源码。

若默认1500 MTU导致.NET容器的GitHub握手超时，而独立1280 MTU网络可以正常响应，该覆盖也可将IM网络MTU设为1280（可用 `IM_DOCKER_MTU` 调整）。需先确认该网络只连接IM容器，再在保留数据卷的情况下重建网络。不要使用 `down -v`；其他项目网络不受此覆盖影响。

使用固定GitHub路由时，运行 `python3 deploy/refresh-github-route.py --project-dir /实际部署目录` 检查和恢复。脚本仅在当前地址失效时解析替代地址，限定为GitHub官方 `/meta` 公布的主站IPv4范围，并使用原域名验证TLS与HTTP响应；不可达时保留原配置。恢复只更新私有配置中的 `IM_GITHUB_IPV4` 和IM API容器现有的独立hosts条目，不重启API，也不触及其他项目。`python3 deploy/test-github-route.py` 验证地址边界和配置保留规则。

Linux部署可通过systemd的oneshot服务每两分钟运行该脚本，设置 `TimeoutStartSec=90`、`UMask=0077`，并使用项目的绝对目录。网络、官方元数据或容器不可用时，只记录失败类别，下一次自动重试；不在日志中打印OAuth密钥、授权码或令牌。
