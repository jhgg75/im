# ChineseBQB 表情资源

来源：<https://github.com/zhaoolee/ChineseBQB>，固定提交 `6bc91edfdda6ee7a833bfeab27e3bca2adc8e4ce`。

接入该固定版本的全部 115 类、5887 张表情。保留首批 101 张素材、原有 ID 及用户分组兼容。原始路径、Git blob、SHA-256、字节数和图片尺寸记录在服务端 `Resources/sticker-catalog.json`，按需资源白名单记录在 `Resources/sticker-assets.json`。

上游 README 的“ChineseBQB 开放数据源”说明：

> 表情包图片和标注数据完全开源，对编程感兴趣的小伙伴，可以用开放数据源开发微信小程序，制作爬虫Demo，作为机器学习数据源，都是可以的！

所选版本未提供适用于全部图片的独立 LICENSE 文件；本项目保留作者的上述说明和素材来源，不将第三方图片重新声明为本项目原创或 MIT 许可。图片中的角色、照片及商标权利仍归相应权利人。

客户端通过本项目 API 按页读取分类及图片。服务端只从上游开放数据源 `https://zhaoolee.com/ChineseBQB/` 的固定白名单获取缩略图和原图，并持久缓存在现有媒体数据卷的 `sticker-assets`；首次获取原图会校验长度、尺寸、SHA-256 和 Git blob。客户端不直连 GitHub或第三方素材域名。缩略图使用 WebP，发送和预览保留原图及 GIF 动画，不把约 569 MB 的原图全部塞入仓库或每次发布包。

用户可以预览、整组添加、创建个人分组、单张加入、重命名和移除；最多 150 个分组、总计 12000 张、每组 1000 张，支持完整加入 839 张的大分类。选择数据在服务器按账号加密保存，PC 和移动界面共用。发送复用受保护的图片消息，不创建公开聊天附件地址。首次加载需要服务器能够访问开放数据源；缓存命中后无需重复获取上游图片。

在仓库根目录执行 `node frontend/chat/scripts/import-stickers.cjs` 校验全量清单、按需资源映射及 101 张本地图片的真实字节。加 `--download` 只补齐本地素材，不自动下载全部原图。

`sync-sticker-catalog.cjs` 用固定 Git tree、官方 `catalog/index.json` 与 `catalog/search.json` 重建目录，输入文件可通过三个位置参数指定。它核对分类计数和 Git blob，保留相同源路径的旧 ID；更新上游版本时先审阅变更，不执行上游脚本。运行时资源失败不写入缓存，界面可单张重试。
