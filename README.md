# 活点地图

活点地图根据故事中的时间、地点和天气，整理可供写作参考的街区、场所、节庆和环境资料。正文采用哪些细节，由作者和写作模型决定。

## 安装测试版

① 在 SillyTavern 打开「扩展 → 安装扩展」。仓库地址填下面这一行，分支填 `test`。安装完成后刷新酒馆。

```text
https://github.com/Girlsbandcry-lab/Living-Japan-Test-Library
```

② 打开「活点地图 → 地区资料」，选择需要的大区。想看更多街边店铺和小地点，可以再选对应的「街角储备」。程序随安装附带公共资料、9 个大区和 9 份街角储备。第一次安装需要下载完整分支，进入面板后从本次安装内取用各地区。

③ 在「诊断 → 日历试算」选日期和地点，在「提示词全文」查看实际带出的资料。要在写作中使用，可打开角色卡，按首次提示选择时间地点栏和展开位置。

## 这一版的资料

- 扩展 **v20261218.1** 和地区资料 **JP20261217.10** 一同发布。地图、地点、分类词条、天气环境、节庆与历法预设随包提供。
- 个人编辑、收藏、草稿和设置另存。使用「恢复官方」时，对应项目重新采用本版自带的资料。
- 旧版 Living Japan 保留在原仓库。两版分开保存，不自动接入旧版个人设置。需要保留旧内容时，请预先把自己写的正文另存。
- 内置宏仍为 `{{livingjapan}}` 和 `{{ljworldcast}}`。同一酒馆请只启用一个版本，切换后刷新。测试版不在启动时检查更新。手动检查程序更新只核对本仓库的 `test` 分支。

[查看测试分支](https://github.com/Girlsbandcry-lab/Living-Japan-Test-Library/tree/test) · [下载本版运行文件和资料 ZIP](https://github.com/Girlsbandcry-lab/Living-Japan-Test-Library/archive/refs/heads/test.zip)

## 数据来源与署名

[数据来源与许可](https://github.com/Girlsbandcry-lab/Living-Japan/tree/region-data/licenses)和[板块地图署名](data/boards/来源与读图.md)随对应资料保存。

首都圈近景支路使用 Overture Maps Foundation 2026-10-21.0 交通数据。© OpenStreetMap contributors、Overture Maps Foundation，含 TomTom 数据，按 ODbL 1.0 提供。[支路数据署名与许可](https://github.com/Girlsbandcry-lab/Living-Japan/tree/region-data/licenses)
