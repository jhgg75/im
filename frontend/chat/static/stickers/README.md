# ChineseBQB 表情资源

来源：<https://github.com/zhaoolee/ChineseBQB>，固定提交 `6bc91edfdda6ee7a833bfeab27e3bca2adc8e4ce`。

首批选取喵星人、汪星人、程序员（界面显示“打工日常”）、开心鸭、鹦鹉和猫咪日常六类，共 101 张。保留原始图片及 GIF 动画，不裁切、不重压缩，原始路径、Git blob、SHA-256、字节数和图片尺寸记录在服务端 `Resources/sticker-catalog.json`。

上游 README 的“ChineseBQB 开放数据源”说明：

> 表情包图片和标注数据完全开源，对编程感兴趣的小伙伴，可以用开放数据源开发微信小程序，制作爬虫Demo，作为机器学习数据源，都是可以的！

所选版本未提供适用于全部图片的独立 LICENSE 文件；本项目保留作者的上述说明和素材来源，不将第三方图片重新声明为本项目原创或 MIT 许可。图片中的角色、照片及商标权利仍归相应权利人。

图片通过本项目的静态服务提供，客户端运行时不请求 GitHub。用户可以预览、添加整组、创建个人分组、添加单张、重命名和移除；选择数据在服务器按账号加密保存，PC 和移动界面共用。发送复用受保护的图片消息，不创建公开聊天附件地址。

在仓库根目录执行 `node frontend/chat/scripts/import-stickers.cjs` 校验本地素材；缺少资源时执行同一脚本并加 `--download`，从固定提交下载并核对 Git blob、SHA-256 和尺寸。修改资源时先审阅清单，再导入。
