# Living Japan R1 施工与验收 · AI 接手版

## 版本和阅读顺序

R1 是 2026-11-28 对 v13 / `SDQ20261126.7` 深审结果的第一轮施工。施工交付为 v13.1 / `SDQ20261126.8`，地区资料为 `SDQ20261126.3`。使用实包读出 10 个地区包、939 个活动分块和 536,034 个地点及目录对象。该轮地图为 19 个板块、27 幅原图，38 份独立板块内容 JSON 用作空目录或词条种子。

| 阶段 | 记录与作用 |
| --- | --- |
| R1 施工前深审 | 原分发包在隔离目录只读组装。按宿主与存储、板块与作品、地点检索、词条收稿、场地和生活带、四通道与情景、地图与面板、分发与预览八个节点追踪。Sim 01–11 与 22 张浏览器图形成 59 工单，P0／P1／P2／P3 各 1／15／33／10 项。工单包含已复现偏差、界面观察及代码风险。 |
| R1 首轮施工与回归 | 修订分发、作品收稿、地点与情景判断、地图和界面。Sim 01–09 重新运行，浏览器留下 R01–R12 图与同名 DOM 记录。逐项台账保存原工单号、处置、证据与当时源码定位。对照原审计源树的文件清单记录 61 个新增、修改或移除项。 |
| R1 三处收官微补丁 | 首次实装追出账户资料目录错位。随后修导览观察器和 EX 场地上下文。全套 Sim 再跑，59 项重新检查证据，首轮浏览器证据按原件归档。 |
| 2026-11-29 后续 | 同一个 `SDQ20261126.8` 标识仍用于后续交接，附件日期和覆盖顺序用于辨认实现。手动导览、正式地点作品、跨午夜、星标细调、编辑图和日本拼缝，以后续专项或对应公开版本的证据为准。以下 R1 图和运行数仅适用于各行所列场景。 |

原始深审确认正式四外包齐全，也找出三份与正式件重名、内容不同的历史散件。地区包与地图定义文件 `src/boards.js` 是保护对象。R1 的正式地区分片没有重写，27 幅原图与板块定义在收官核对中保持一致。首轮地图底图计数与后来目录内图像及 JSON 的实物数量对应不同交付批次。

## 九项已确认的规则

| 规则 | R1 落地与证据 |
| --- | --- |
| 竖版比例 | 内画布 430×860，壳留边后等比例缩放。R04 的 430×860 浏览器视口实显约 421×842，内外横向溢出均为 0 px。 |
| 台风和花火 | 独立台风词被识别为当前天气时，停发花火。已过去或被否定的台风有对照，后句转晴可恢复。Sim 07 的台风与花火复验覆盖这些边界。 |
| 场地驻留 | 连续留在同一点可在设定范围内回读。经过另一个直接命中的点再返回时，从本次驻留起读，临时点位仍能参与边界判断。Sim 04、08。 |
| 跨日与星期 | 日期推进时清除旧星期。已知公历年可推算，句尾明示的星期或周末计划优先。校验平闰月日及有年代限制的节日。Sim 05、07。 |
| 地点内容开关 | 常驻正文与专属按总开关、具名地点、所属行政区、单点等层级执行，专属另看该条启停。EX／IN 关闭各自的通用词条。收官补丁额外验证关闭 EX 后保留仍适用的地点、上级、行政与单层周边简介。Sim 08 及引擎集成。 |
| 专属条件与恢复 | 非法或只填一端的时间、非法月日阻止保存，现存错误值不触发；只暂停的条目继承作者新版并继续暂停。作者条目撤下可在地点详情恢复，同页刷新名称及状态。Sim 08、R07、R08。 |
| 地图空间及收藏 | 历史图空选收右栏，选择后展开，作品内容按地图身份读；日本主图的 1,224 处当轮默认名店星可取消并保存，历史同号地点不会继承。Sim 02、03，R01–R03。 |
| 诊断的开关层级 | 明确显示已识别行政区，即使没有具名地点。关父支只汇总有效受限内容，关单叶只列该叶。R09、R10 分别为一行、26 子类／30 段和 1 子类／2 段。 |
| 同版本覆盖与品牌对账 | 同身份、同版本且内容一致跳过，内容变化需确认，过期确认不能覆盖更新的数据。正式底座实数为 651 个主品牌、84,097 家分店、941 个识别词形。Sim 02、03，R12。 |

## 59 工单的可追踪记录

下列 `src/`、`ui/`、`preview/` 与 `detector/` 路径从公开 `source` 分支仓库根开始。定位为负责该规则的文件，后续改版会移动代码。首轮分发脚本、审计校验命令和 Sim 原件采用历史附件内名称。测试组、专项编号和 R 图号见后两节。

### 安装、恢复、作品、板块与校验

| 工单 | 首轮处置和定位 | 证据 |
| --- | --- | --- |
| LJ-001 | 按发行清单的文件名、大小、指纹唯一取卷，三份旧同名散件隔离。历史 Windows／Mac 安装工具。 | Windows 隔离与实物核对 |
| LJ-002 | 预览读取实际数据规格，三种布局共用数据验证。`preview/host.js`、`preview/server.mjs`。 | 浏览器、预览检查 |
| LJ-003 | 缺块、坏块记录状态，带正式本地恢复来源时可以离线重装。`src/bootstrap.js`、`src/region-pack-manager.js`、`src/region-pack-resources.js`。 | Sim 09 |
| LJ-004 | 安装前核目标与全部源件，替换失败保留恢复入口，按账户保留启停状态。账户目录规格见收官记录。历史 Windows／Mac 安装工具。 | 分发验收与收官专项 |
| LJ-005 | 独立校验与正式收稿规则对齐，接收旧作品和新星期、专属字段的合法格式。`detector/作品文件校验.html`。 | R11、校验器专项 |
| LJ-008 | 同版同内容跳过，异内容确认，同包与单件一致，旧确认不能覆盖更新版本。`src/map-content-library.js`、`src/portable-components.js`、`ui/interface-mode.js`。 | Sim 03、R12 |
| LJ-017 | 缺正式卷停止，组装后查版本、各数据块和板块数。历史安装工具。 | Windows 分发隔离验收 |
| LJ-018 | 历史审计校验可按正式 gzip 块查数据，不再要求先展开一份内层副本。早期 `detector/check_audit.mjs`、`detector/check.mjs` 属归档入口。 | Sim 01 和资料检查 |
| LJ-019 | 同实例外部事务排队，内部回调持事务令牌，保留挂载和回滚两处失败的原因。`src/region-pack-manager.js`。 | Sim 09 |
| LJ-023 | 检查 PNG 的尺寸、图像数据和结束块，截断时给可读错误。`src/content-file.js`、`src/board-map.js`。 | Sim 03、校验器专项 |
| LJ-024 | 已选自定义地图失效可回到日本主图并提示旧编号，保存档案继续保留。`src/board-profiles.js`、`src/bootstrap.js`。 | Sim 03 |
| LJ-048 | Mac 组装只用清单列明的卷，暂存通过再替换，不拾取上次组装输出。历史 Mac 安装工具。 | 兼容 Bash 内两次真卷组装 |
| LJ-049 | 在格式或板块加载的负责入口给出结构性错误。`src/content-file.js`、`src/portable-components.js`、`src/board-map.js`。 | 校验器专项 |
| LJ-053 | 仅有专属的稀疏作品保留既有常驻稿；个人专属可保住原点快照的地点归属。`src/author-place-data.js`、`src/personal-place-data.js`。 | Sim 03、08 与浏览器 |

### 地点检索、收藏、地图与显示

| 工单 | 首轮处置和定位 | 证据 |
| --- | --- | --- |
| LJ-006 | 日本默认星与独立板块分离，个人取消重读保留。`src/region-pack-runtime.js`、`src/board-runtime.js`。 | Sim 02、03，R01、R03 |
| LJ-007 | 单改归档原名不会吞掉已登记别名，搜索和激活都能读该别名。`src/place-surface-names.js`、`src/place-edits.js`。 | Sim 02、地图作品专项 |
| LJ-015 | 竖版内画布和缩放尺寸遵循九项规则。`src/app.js`、`ui/runtime.css`。 | R04、静态 |
| LJ-021 | 对账正式数据的品牌、门店与识别词形。初始交接的 652／84,148 未能从正式包追出缺的是哪组。 | Sim 02 实盘 |
| LJ-022 | 明确公交停靠类型先于泛化铁路判断。`src/place-taxonomy-v3.js`、`src/station-presentation.js`。 | Sim 02、地图作品专项 |
| LJ-036 | 手机宽度下地点卡主要按钮可读并可点开正文。`ui/runtime.css`、`ui/mobile.html`。 | R05 |
| LJ-037 | 地图空选收右栏，选中显示作品，标题和图例给界面留出位置。`src/board-map.js`、`ui/map.js`、`ui/runtime.css`。 | R02、R03、原图核对 |
| LJ-041 | 总览或底图加载失败后移除该次等待记录，同实例后续可重试。`src/national-map.js`。 | 地图作品专项 |
| LJ-042 | 同名近邻点有不同楼层、房号或门店标记时分开，旧类型对应正确图标。`src/map-point-dedup.js`、`src/place-taxonomy-v3.js`、`src/map-point-icons.js`。 | 地图作品专项 |
| LJ-045 | 地图切区、读文章、气候与挂词条采用最新请求，旧请求慢回时不覆盖新对象。`ui/map.js`、`ui/reader.js`、`ui/place-materials.js`、`ui/bulk-place-material.js`。 | 设置竞态专项 |
| LJ-047 | 普通详情补足可用原名与完整激活名，呈现已存个人登记字段。`ui/browse.js`、`ui/place-editor.js`。 | 浏览器附加断言、Sim 02 |
| LJ-050 | 原始点缓存上限 5,000 条并可重新读取；块错误保留定位。`src/catalog.js`、`src/canonical-places.js`。 | 5,010 条缓存专项 |
| LJ-051 | 保持现有连锁锚点、配对和优先级，回看复用地点解析器。混用坐标的广泛样本仍缺。`src/legacy/engine.js`。 | Sim 02、驻留专项 |
| LJ-055 | 地图销毁解绑字体监听，词条路径防成环。`src/national-map.js`、`ui/materials.js`。密图连续操作的设备耗时另待测。 | 隔离专项、原图核对 |

### 输入、剧情时地、活动与交通

| 工单 | 首轮处置和定位 | 证据 |
| --- | --- | --- |
| LJ-009 | 18 个隐藏标记设置的同名、混合嵌套和残缺块由栈清理，隐藏的优先标签不会进入四通道。`src/legacy/engine.js`。 | Sim 04、引擎专项 |
| LJ-010 | 提取最后完整的用户输入区；孤立结束标记或残缺尾段不引入外围假正文。`src/legacy/engine.js`。 | Sim 04、引擎专项 |
| LJ-011 | 新日期清旧星期，明确的句尾星期或周末优先，公历年可供推算。`src/legacy/engine.js`。 | Sim 05 |
| LJ-012 | 现时独立台风词进入天气判断，花火停发。`src/legacy/engine.js`、`src/material-library.js`。 | Sim 07、引擎专项 |
| LJ-013 | 活动仅给节前节后天数时按正文解析阶段。`src/material-library.js`、`src/material-leaf-import.js`。 | 材料／交通专项 |
| LJ-025 | 处理中文带空格否定及英文星期否定，句末明确更正可生效。`src/legacy/engine.js`。 | Sim 05 |
| LJ-026 | 验证平闰月日，已知年代过滤不相符的诞生日及公开参贺。`src/legacy/engine.js`、`src/material-leaf-import.js`。 | Sim 05、07 |
| LJ-027 | 同句按台风相位判断，跨句由最新有效天气覆盖，否定、转述、未来及往年有各自对照。`src/legacy/engine.js`。 | Sim 07、引擎专项 |
| LJ-028 | 收稿读取带空格的星期范围及每周语法。`src/material-leaf-import.js`。 | 材料／交通专项、全量复收 |
| LJ-029 | 明确异地时拦区域活动；地域未指定但活动专词匹配时保留诊断说明。`src/material-library.js`。 | Sim 07 |
| LJ-030 | 回看遇另一个直接命中地点即截断，临时点参加判断。`src/place-identities.js`、`src/legacy/engine.js`。 | Sim 04、08 |
| LJ-044 | 清理交通粗估附注，把有效起终点留给地点解析，估时不会混成剧情时间。`src/traffic-comment.js`、`src/legacy/engine.js`。 | 材料／交通专项 |
| LJ-052 | 同族选最具体项，具体项停用时不补发宽范围项；保留已有日期与条件语义。`src/material-library.js`。 | 材料／交通专项 |
| LJ-054 | 路线按实际秒数排序，交通补充同批重复编号去重并报告，关联诊断按实际非空输出标记。`src/transit-service.js`、`src/legacy/transit-time.js`、`src/legacy/engine.js`。 | 材料／交通、引擎集成 |
| LJ-057 | 回看归一入口允许 0–20 层，明确 0 有效，空白禁止写入。`src/legacy/engine.js`、`ui/settings.js`。 | 设置与引擎专项 |

### 场地专属、词条、诊断与设置

| 工单 | 首轮处置和定位 | 证据 |
| --- | --- | --- |
| LJ-014 | 地点专属拒收不完整或非法钟点、月日，既有非法条件无法触发。`src/place-exclusive-entries.js`、`src/material-conditions.js`。 | Sim 08、R07 |
| LJ-016 | 分支数字计入后代类别自身的正文，清空的个人改稿不计。`ui/materials.js`。 | 首轮浏览器附加断言；收官查源码 |
| LJ-020 | 布局模式保存且读回成功后才广播，失败保留当前界面与浮标。`src/ui-preferences.js`、`src/floating-entry.js`。 | 设置竞态专项 |
| LJ-031 | 场地自有正文与专属按独立开关归属处理，后续微补丁还校验 EX 不误停背景简介。`src/living-area-expansion.js`、`src/legacy/engine.js`。 | Sim 08、引擎集成 |
| LJ-032 | 纯暂停只保存启停，作者新版本替换正文及条件，继续暂停。`src/place-exclusive-entries.js`。 | Sim 08 |
| LJ-033 | 总闸关闭时不扫描场地专属并生成一项总闸诊断。`src/legacy/engine.js`、`ui/diagnostics.js`。 | Sim 08；首轮单行文案为源码核对 |
| LJ-034 | 详情内可展开并恢复撤下条目，编辑失败保留窗口内提示。`src/place-exclusive-entries.js`、`src/session.js`。 | R07、R08、Sim 08；收官该项查源码 |
| LJ-035 | 向宿主直属编辑窗同步夜间配色。`src/session.js`、`src/place-exclusive-entries.js`、`ui/runtime.css`。 | R07；收官查源码 |
| LJ-038 | 星期在同一胶囊内显示，矮窗限制浮卡底边。气象显示已有台风逼近与过境后。`ui/controller.js`、`ui/runtime.css`。 | R06 |
| LJ-039 | 开关保存串行，同一帧连按两次仍保留最终目标。`ui/materials.js`。 | 首轮真实预览附加断言 |
| LJ-040 | 诊断按当前点击入口打开词条目录，失效目标和试算错误有反馈。`ui/diagnostics.js`。 | 首轮浏览器；收官查源码 |
| LJ-043 | 搜索缓存按标准化目录路径与查询区分。`src/text-search-session.js`。 | 设置竞态专项 |
| LJ-046 | 保存设置区分空白和 0，拒绝大于 20 的回看值，分步失败指明已成功与待重试项。`ui/settings.js`。 | 设置竞态专项 |
| LJ-056 | 对齐五页名称、导览用语与常用位置 8 字限制。`ui/guide.js`、`ui/workflow-chapters.js`、`ui/settings.js`。 | 静态核对 |
| LJ-058 | 恢复自带后，当前地点详情立即撤下改稿状态并重绘。`ui/browse.js`、`src/session.js`。 | R08、Sim 08 首轮 |
| LJ-059 | 显示已识别行政区与具名点状态，父开关与单叶限制按实际受限正文归并。`ui/diagnostics.js`、`src/material-library.js`。 | R09、R10 与真实数据 |

## Sim 01–09 与专项

下表为 R1 收官目录的实际复跑回执。其复跑调整了相对定位，以及 Sim 09 在模拟账户使用的资料目录。Sim 01 的历史外包清点限定四个原始大包，其余原用例输入和预期沿用。这些结果是历史回执，本次编文仅核对记录。

| 检查组 | 收官结果 | 归档证据文件 |
| --- | --- | --- |
| Sim 01 发行与资料 | 三个校验入口均退出 0；10 个地区包、939 块、53,833 个不同文件、536,034 个点及目录、19 板块、38 个板块 JSON、27 图，另核 7 个合法作品样例。 | `Sim_01_results.json`、`Sim_01_archive_current.log`、`Sim_01_validator_round1.log` |
| Sim 02 地点检索与连锁 | 95/95。 | `Sim_02_v13_1.log` |
| Sim 03 板块与作品 | 54/54。 | `Sim_03_v13_1.log` |
| Sim 04 四通道与回看 | 35/35。 | `Sim_04_runtime.log` |
| Sim 05 星期与日期 | 37/37。 | `Sim_05_runtime.log` |
| Sim 06 天气与四季 | 27/27。102 篇逐篇或全目录复收均与内置 1,142 段逐段一致。 | `Sim_06_07_runtime.log`、`Sim_06_output.json`、`Sim_06_C37_leaf_reimport_runtime.log` |
| Sim 07 活动与节庆 | 58/58，读取 1,005 篇原数据。 | `Sim_06_07_runtime.log`、`Sim_07_output.json` |
| Sim 08 场地专属 | 29/29。 | `Sim_08_output.jsonl` |
| Sim 09 地区包状态 | 13/13，含缺块、坏块、离线重装及事务。 | `Sim_09_round1.log` |

收官专项另有引擎 18 项、材料／交通 6 项、引擎集成 3 项、地图作品 11 项、缓存压力 1 项、设置竞态 10 项、校验器 8 项，均有通过记录。对应 `Sim_R1_engine_green.log`、`Sim_R1_material_transit.log`、`Sim_R1_engine_integration.log`、`Sim_R1_WP3_v13_1.log`、`Sim_R1_WP3_cache_v13_1.log`、`Sim_R1_WP6_settings_races.log`、`WP2_regression_green.log`。校验器专项走本地 HTTP；网页真实交互另见 R11。

`Sim_R1_59tickets.log` 收官总计 59/59 证据检查通过，其中 45 项有当轮运行证据，LJ-016／034／035／040／056 仅在当轮核对源码，LJ-015／036／037／038／039／047／058／059 沿用首轮证据，LJ-001 在该次逐单运行核对发行原件。12 对首轮截图和页面原始记录重新核对配对与尺寸。原始审计的 Sim 06 曾将两条未满足季节或台风相位限制的用例预期判错，原始记录仍在，补测确认应拦，这两条没有登记为程序缺陷。

## R01–R12 浏览器场景

R1 在 2026-11-28 的独立预览中用 Chromium 操作并逐图查看。每个场景均留同名 PNG 和 DOM 测量 JSON，手机场景使用浏览器视口。下表记录公开可叙述的复核点。

| 场景 | 原件标识 | 所见 |
| --- | --- | --- |
| R01 | `R01_preview_desktop_ready_day` | 日本主图默认收藏可见，桌面四个常用标签不再溢出。 |
| R02 | `R02_board_sengoku_collapsed_right` | 战国图的标题与图例可读，默认收右栏。 |
| R03 | `R03_board_tang_selected_expanded` | 唐代作者地图点选后显示该图自己的说明，日本同号收藏星没有出现。 |
| R04 | `R04_portrait_proportional_check` | 430×860 内画布在留边外壳中实显约 421×842，内外溢出 0 px。 |
| R05 | `R05_mobile_map_action_row_day` | 390×844 的浏览器中三个地点按钮零横向溢出，正文打开。 |
| R06 | `R06_story_peek_weekday_nowrap_night` | 夜间速览的星期整体在一行，底部按钮位于视口内。 |
| R07 | `R07_place_exclusive_modal_night` | 深色编辑窗显示时段缺一端的报错。非法钟点另由 Sim 08 断言。 |
| R08 | `R08_author_restore_and_withdrawn_drawer` | 同一详情即时恢复默认，撤下的自带条目有折叠恢复入口。 |
| R09 | `R09_diagnostics_admin_and_parent_collapsed` | 仅行政区已识别，关闭父级显示 1 行、26 个子类、30 段。 |
| R10 | `R10_diagnostics_single_leaf_blocked` | 关闭一叶显示 1 行、1 子类、2 段。与 R09 对照，实际采用 28 项回到 56 项。 |
| R11 | `R11_validator_page_all_green` | 网页收到七份格式通过，整合包匹配 4/4。 |
| R12 | `R12_same_version_overwrite_confirm` | 文件选择入口加载同版异内容，弹出覆盖与取消。截图截点在选择之前，写入结果由隔离断言提供。 |

## 收官微补丁与真实宿主边界

1. **账户资料目录。** 首轮 Claude 审阅副本保留了带旧写入位置的 Windows 02 与 Mac 03。首次导入独立 SillyTavern 1.19.0 后，地区登记的 HTTP 读取为 404。纠正到账户实际读取的用户文件目录后，登记及抽查分块变为 200，核对 939 块。收官根据账户目录布局调整安装脚本，18 项隔离回归覆盖新版和旧版布局、账户选择与边界，Windows 正式卷组装和隔离安装已测。Mac 正式卷在 Windows Bash 兼容环境中组装两次；原生 macOS 双击安装仍待实测。
2. **导览观察器。** 首轮浏览器切布局时两次报观察器参数类型错误。收官 `ui/guide.js` 在页面尚未挂载或窗口已分离时检查有效目标和事件对象。真实导览入口配隔离页面对象由修前 2/6 到修后 6/6；另在内置浏览器操作三种布局，记录应用错误及未捕获异常均为 0。后续手动翻页和保存停留属于另一次流程验收。
3. **EX 与地点上下文。** `src/legacy/engine.js` 中关闭 EX 只停其通用词条，保留依具名地点开关仍可采用的背景简介。关闭具名地点开关时这些简介退下；常驻正文命中时地点本身的短简介让位。修前失败与修后通过原件对应 `ROUND1-MICRO-3`，并纳入 3 项正式引擎集成。

首轮 Windows 工具的 5 项隔离检查、收官 Windows 安装、后来的公开扩展安装是三类证据。2026-11-29 公开发布回执另记一套空白 SillyTavern 1.19.0，经内置扩展入口安装并下载 584 个首都圈及公共文件，逐个通过清单核对。它验证当日公开安装与下载路径。R1 与该公开回执均没有日常酒馆、实体手机、原生 macOS 安装或在线写作模型的实测记录。

## 归档证据和公开复核入口

| 要追的问题 | 原始证据索引 |
| --- | --- |
| 为什么立单、当时怎么复现 | 施工前归档《Living Japan 全链路源码深审与实测审计报告 · AI 技术版》T3 节为八节点，T6 节为 Sim 和 22 图，T7 节为原 59 项与严重级别。 |
| 为什么这样修、每单如何验 | R1 归档《Living Japan v13.1 第一轮 AI 复核台账》的《59 张工单》《12 张预览复验 DOM 测量》《完整源码改动清单》。分组说明为 `WP1_WP2_分发与校验.md`、`WP3_WP6_地图作品与保存竞态.md`、`引擎与专属回归.md`。 |
| 哪些是首轮浏览器图 | R1 原图日志归档内 `UI_Visual_Audit_Report.md` 及上节列出的 R01–R12 PNG／JSON。 |
| 收官重新跑了什么 | 收官归档《收官微补丁全套回归》及上述 Sim 和专项日志。安装见 `安装账户目录回归.log`，观察器见 `微补丁02_导览观察器本地回归.log`，引擎见 `微补丁3_修前红测.log` 与 `微补丁3_修后绿测.log`。 |
| 第一轮之后使用了哪些证据 | Claude 首轮交接的《补充实装回报》说明旧安装脚本与真实宿主目录。11 月 29 日 Gemini 技术复核台账记载首轮 59 项和九项规则已经复核，并记录后续附件的版本；当日公开发布与真实安装另有独立回执。 |

上述原件名称供持有对应归档的维护者核对。公开仓库的开发说明是 `docs/开发与复核.md`。现有公开 Node 测试清单为 `tests/canonical-activation-cache.test.mjs`、`tests/geographic-directory-overlays.test.mjs`、`tests/japan-events-release.test.mjs`、`tests/map-favorite-star.test.mjs`、`tests/material-transit.test.mjs`。它们覆盖现行公开代码的缓存、目录覆盖、活动、地图收藏以及词条和交通。公开预览用 `preview/server.mjs`，作品文件可用 `detector/作品文件校验.html` 和 `detector/examples/` 核对。首轮 Sim 的完整数据组合、临时账户、交互证据需要对应的历史附件才能复现。
