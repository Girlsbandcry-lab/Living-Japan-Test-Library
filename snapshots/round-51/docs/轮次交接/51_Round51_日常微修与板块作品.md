# Round 51 日常微修与板块作品本地验收

2026-12-06。工程从已发布 v20261206.4 的源码 3a99936 起步，8964 读取 SDQ20261206.4 地区资料的已校验副本。候选留在本地 local/round51-phase2。日常酒馆未接入本轮测试。

## 改动结果

| 范围 | 实际行为 |
| --- | --- |
| A1 专属条件词条 | 编辑列表上下移只保存地点下的稳定编号顺序。作品顺序优先构成公开稿，个人顺序叠在上面。旧档原序、新项接末尾，草稿写入只从当前草稿或个人档取值。阅读窗与聊天展开共用该顺序。 |
| A2 普通叠点 | 「附近 N 处」留分类、去行政区尾巴。楼宇、地图搜索、关联列表与地区目录保持原有标识。 |
| A3 地区路径 | 正常横版、竖版主栏和竖版抽屉各自记住位置，换路径贴右。按钮挤窄时只补齐原已贴右的栏，手动左滑的位置保留。 |
| A4 写入与草稿箱 | 个人写入时无地区灰胶囊，作品草稿写入时保留琥珀提示、切回和对比。作者模式才显示作品草稿箱。 |
| A5 资料批量应用 | 下载队列尾合并登记和启用。新下的街角储备和新地区同批启用，已装但关闭的更新目标保留原开关。拨动的已装开关可暂选再一次应用，关闭窗口也会经过未存编辑保护并应用一次。 |
| B1 板块隔离 | 母板块决定地点、目录、词条、搜索和存档。底图单独引用。借日本时复用现有陆面和水域图层与经纬坐标，地区目录、搜索表与正文沿当前板块加载。自带完整地图和引用内置图幅沿旧入口读取。 |
| B2 与 B3 单一作品和撤点 | 同点外部内容只取优先的一套，内置底稿垫底，个人修改置顶。旧合成缓存不复用。旧地点号先归到现行号。撤点不允许目标是导航、行政或个人自建点。沿实际父链隐藏低优子点，高优子点可以保住实际存在的原父节点。 |
| B4 冲突处理 | 启用前只对同板块已开作品检查精确撞车；冲突可听新、听旧或停下撞车的旧包。无关作品相对顺序保留。已启用的同族改版取消时继续用原版本。 |
| C 缺件 | 现存作品的上级因地区分块缺失时，完整新点进 00003，保留原父号，恢复时回原目录。待补地区包可跳转下载或启用，缺母板块作品先入库，给管理入口。近畿正式内容属于后续资料，本轮模拟上游补齐，另用 SDQ20261206.4 的真实街角父节点执行停用及恢复。 |

## 自动化与 8964 检查环境

自动化 765 项全部通过，失败 0，跳过 0。旧基线 738 项全通过。新增专项锁定词条顺序、地区合批、作品整组归属、撤点和父链、部件缺失及板块隔离。

测试运行在原生 8964 酒馆，给测试文件单独设名，并经酒馆接口实际落盘回读。浏览器横版 1360×850、电脑竖版 760×1000、手机触屏模拟 360×844，各测日间和夜间，每组 15 项，共 90 项全部通过。聊天顺序检查读到了酒馆实际展开的宏输出。独立板块每组都打开地图页核对陆面、水域与隔离后的资料。验收结束后逐字节复核原个人存档和地区登记。实机范围为本地桌面浏览器和触屏模拟。

[8964 六组合逐项结果](assets/round51/8964六组合.json)

## 8964 工作区重建次数

旧版与候选都在 8964 操作同三份资料，即北海道、近畿和首都圈街角储备。对比使用相同的已校验数据和工作区计数方式，数字是工作区重新载入的次数。

| 操作 | 旧版 | 候选 |
| --- | ---: | ---: |
| 首都圈已经启用，下载完后启用三份资料 | 3 | 1 |
| 首都圈原来关闭，同样下载三份资料并启用 | 4 | 1 |
| 连续切两张已装卡，点一次「应用更改」 | — | 1 |
| 连续切三张已装卡，直接关闭管理窗 | — | 1 |
| 脏编辑拒绝离开，稍后确认离开 | — | 拒绝 0，确认 1 |
| 两份下载一项返回 503，另一项成功 | — | 成功项 1，失败项保留重试入口 |

[资料包前后对比与原始验收](assets/round51/8964-packs.json)

## 改动文件

- A1 词条和存档。src/author-place-data.js、src/author-workshop.js、src/baseline.js、src/legacy/engine.js、src/personal-place-aliases.js、src/personal-place-data.js、src/place-exclusive-entries.js、src/place-reading.js、src/session.js、src/storage.js、ui/place-editor.js、ui/place-reader-sections.js、ui/reader.js。
- A2 到 A4 界面。src/national-map.js、ui/author-drafts.css、ui/author-drafts.js、ui/browse.js、ui/controller.js、ui/runtime.css、ui/settings.js。
- A5 地区包。src/region-pack-manager.js、src/region-pack-panel.js、src/region-pack-panel.css。
- B/C 作品、板块及地区适用范围。src/app.js、src/board-map.js、src/bootstrap.js、src/catalog.js、src/content-file.js、src/japan-land-seams.js、src/map-content-library.js、src/map-document-composition.js、src/map-place-composition.js、src/publication-copy.js、src/region-pack-runtime.js、src/work-reserve-anchors.js、ui/interface-mode.js、ui/local-work-list.js。
- 自动化。tests/r23-stage-render.test.mjs、tests/r49-region-panel.test.mjs、tests/r49-region-transport.test.mjs、tests/r49-work-anchors.test.mjs、tests/round48-work-layers.test.mjs、tests/round48-work-list.test.mjs、tests/round51-daily-chrome.test.mjs、tests/round51-exclusive-order.test.mjs、tests/round51-work-policy.test.mjs。
- 8964 检查入口。scripts/audit-round48-host.cjs、scripts/audit-round51.cjs、scripts/audit-round51-daily.cjs、scripts/audit-round51-order.cjs、scripts/audit-round51-packs.cjs、scripts/audit-round51-works.cjs。

## 只读核验

工程与安装发布提交两边逐字节对照。永久只读的板块定义、配套世界书、两份同父选点规则，以及 19 个板块目录内的 100 个文件（含 27 张原图），共 104 份一致。互动导览与按钮讲解词典没有改动。地区资料沿用独立的既有提交 22c6afe。

[104 份 SHA-256 校验与原图逐张明细](assets/round51/只读文件SHA256.json)
