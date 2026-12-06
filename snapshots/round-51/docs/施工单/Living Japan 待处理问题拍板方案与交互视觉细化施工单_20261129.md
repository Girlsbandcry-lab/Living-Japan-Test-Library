# Living Japan 待处理问题拍板方案与交互视觉细化施工单（2026-11-29）

- **制定日期**：2026-11-29
- **对应问题单**：承接并正式拍板 GitHub `source` 分支 [《日本板块待处理问题》](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/docs/%E5%B7%A5%E7%A8%8B%E7%AE%A1%E7%90%86/%E5%BE%85%E5%A4%84%E7%90%86%E9%97%AE%E9%A2%98.md) 中的 01、02、03 三项议题，并新增第 04 项「地区页与标题收藏金星视觉统一」与第 05 项「首次（或刷新后）打开插件与横竖切换卡顿专项优化」
- **关联总路线与总设计单**：与 [《拓展当前功能与后续演进总路线图》](../%E6%8B%93%E5%B1%95%E5%BD%93%E5%89%8D%E5%8A%9F%E8%83%BD%E4%B8%8E%E5%90%8E%E7%BB%AD%E6%BC%94%E8%BF%9B%E6%80%BB%E8%B7%AF%E7%BA%BF%E5%9B%BE.md)、[《后续演进实现设计总单与 Codex 施工验收填表》](../Living%20Japan%20%E5%90%8E%E7%BB%AD%E6%BC%94%E8%BF%9B%E5%AE%9E%E7%8E%B0%E8%AE%BE%E8%AE%A1%E6%80%BB%E5%8D%95%E4%B8%8E%20Codex%20%E6%96%BD%E5%B7%A5%E9%AA%8C%E6%94%B6%E5%A1%AB%E8%A1%A8_20261129.md) 及 《Living Japan 工程交接、版本号管理与 GitHub 留痕总规范》 配套衔接；本单聚焦提示词拼装质量、设置交互体验与收藏金星视觉一致性，本单的版本号递增、双分支自动同步、历史目标留痕与标准回执格式严格按该总规范执行
- **代码基线**：公开仓库 [`main`](https://github.com/Girlsbandcry-lab/Living-Japan/tree/6e365cd291ab938db00a77745fae45507392c024) [@](https://github.com/Girlsbandcry-lab/Living-Japan/tree/6e365cd291ab938db00a77745fae45507392c024) [`6e365cd`](https://github.com/Girlsbandcry-lab/Living-Japan/tree/6e365cd291ab938db00a77745fae45507392c024) ／ [`source`](https://github.com/Girlsbandcry-lab/Living-Japan/tree/ab3a4d7) [@](https://github.com/Girlsbandcry-lab/Living-Japan/tree/ab3a4d7) [`ab3a4d7`](https://github.com/Girlsbandcry-lab/Living-Japan/tree/ab3a4d7)（版本基线 [`manifest.json`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/main/manifest.json) `v20261126.8`，地区数据 [`region-data`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/region-data/region-packs/catalog.json) [@](https://github.com/Girlsbandcry-lab/Living-Japan/blob/region-data/region-packs/catalog.json) [`a502791`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/region-data/region-packs/catalog.json) `SDQ20261126.3`）
- **分工说明**：本单全部属于代码逻辑、界面交互、视觉配色与自动化验收工作，交由 GPT Codex 实现并在 [待处理问题.md](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/docs/%E5%B7%A5%E7%A8%8B%E7%AE%A1%E7%90%86/%E5%BE%85%E5%A4%84%E7%90%86%E9%97%AE%E9%A2%98.md) 对应条目下回填实测结果；至于 [docs/待注入/](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/docs/%E5%BE%85%E6%B3%A8%E5%85%A5/README.md) 的文稿采用与 31 处新增地点的细分类号补齐，由主理人与 Gemini 另行直接生成定稿数据文件，本轮无需改动作品正文文件。

## 第一章、 全局交互体验、用词净化与配色按钮设计准则（施工前通读）

为了让界面既延续仓库现有的沉稳质感，又真正顺手好用，以下四项交互与视觉准则贯穿本单所有改动：

### 1.1 界面与最终提示词全面使用自然人话，不露出内部施工术语

无论是面板界面文案、悬停提示、预设名称，还是最终组装发给写作 AI 的提示词外层标题，一律使用日常直观用语，避免出现开发阶段的内部结构词：

| **内部开发概念（仅限源码注释使用，勿出现在界面与提示词中）** | **界面与提示词对外统一自然文案** |
| :--- | :--- |
| 大生活带 ／ 小生活带 ／ `〔大带〕` ／ `〔小带〕` | 界面统称 **大片区** ／ **周边街圈（或片区）**；提示词标题只写干净地名（如 `【新宿东口一带】`） |
| 正中焦点 ／ 向上溯源 ／ 向下穿透 ／ 封顶容器 ／ 直属成员 ／ 楼层壳 | 界面统称 **当前地点** ／ **所属街区与建筑** ／ **内部店铺与场所** |
| 模式 1 ／ 模式 2 ／ 常驻环境层 ／ 压力测试 ／ 旬期基准 | 界面统称 **按地点单独关联** ／ **平时自动带出** ／ **全部开启**；提示词标题用自然短词（如 `【天气与空气】`，去掉"基准"二字） |
| 后台词条 `fragment.title` 中的括号条件与日期后缀（如 `（降雨与停雨）·11月中旬—12月下旬`） | 默认直接输出干净正文分段；确需附短提示时剥除括号条件与日期范围后缀 |

### 1.2 视线焦点与鼠标最短动线设计（就地操作、即时反馈、少嵌套）

1. **避免抽屉套抽屉与长列表折叠**：只有包含数百个细分类的大表才使用外层折叠卡（复用 [`ui/settings.css`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/settings.css) 现成的 `.lj-settings-fold-card`），卡片内部不再嵌套二级 `<details>` 抽屉；2～4 个选项的切换直接使用平铺分段按钮（`.set12-segment`）或单行下拉框（`<select>`），一次点击即完成。
2. **就地生效，不让视线与鼠标跨屏折返跑**：
   - 切换开关、切换下拉档位、切换场景预设方案时，像现有「常用设置」一样**当场即时保存生效**，不要让用户在卡片顶部选完方案还得移动鼠标去屏幕最底端找保存条；底部浮动保存条（`.lj-settings-float-savebar`）仅在用户手改了多处数字输入框尚未提交时按既有逻辑浮现。
   - 分组批量设值（「本组设为 N」）的数字框与「应用」按钮紧挨排布（间距 `4px～6px`），且在数字框内按 `Enter` 回车键即可直接应用到本组，原位刷新数字，不跳滚动条、不丢焦点。
3. **局部更新保持零位移**：任何开关切换、预设切换、收藏点击或局部列表刷新，均保留当前滚动位置（`scrollTop`）与键盘焦点，不整页闪回顶部。

### 1.3 按钮三级主次权重与现成配色规范（日夜双主题对齐）

延续 [`ui/runtime.css`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/runtime.css)、[`ui/settings.css`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/settings.css) 与 [`ui/materials.css`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/materials.css) 的现有配色变量体系，通过清晰的明暗与边框权重区分操作主次，不在同一行堆砌多个同权重的实心框：

| **视觉层级** | **适用控件场景** | **日间主题（day）视觉表现** | **夜间主题（night）视觉表现** | **尺寸与圆角基准** |
| :--- | :--- | :--- | :--- | :--- |
| **一级：主强调态**（每屏最多 1 处） | 弹窗确认保存、底部未保存浮条「保存修改」、详情主动作 | 软青底 `var(--soft)` ＋ 主青字 `var(--accent)` ＋ 实线青框 `1px solid var(--accent)`，`font-weight: 650` | 沿用夜间 `var(--soft)` 与提亮主色 `var(--accent)`，对比度清晰不刺眼 | 高度 `var(--lj-action-size)`（桌面 `28px` / 手机 `30px`），圆角 `4px`，内边距 `0 10px` |
| **二级：常规操作态** | 「应用」本组名额、「方案管理…」、「挑选自动项」 | 面板底 `var(--panel)` ＋ 正文字色 `var(--ink)` ＋ 柔和控件框 `1px solid var(--control-line)`；悬停转 `var(--hover)` | 面板暗底 `var(--panel)` ＋ 浅字 `var(--ink)` ＋ 暗色控件线 `var(--control-line)`；悬停微亮 | 高度同上，字号 `12.5px`，单行不折行（`white-space: nowrap`） |
| **三级：静默辅助态** | 「恢复方案默认」、卡片底部「查看当前聊天预览 →」、弹窗内「重命名」 | 透明底 `transparent` ＋ 次要字色 `var(--muted)` ＋ 无外框（或极淡虚线框）；悬停才浮现 `var(--surface-alt)` 底与 `var(--ink)` 字 | 透明底 ＋ 夜间 `var(--muted)` 柔和灰蓝字；悬停转 `var(--ink)` | 平时退居背景不抢视线，仅在需要时（如本组确有手改差额时）才显示 |
| **危险操作态** | 方案管理弹窗内的「删除此自定义方案」 | 平时透明底配低饱和暖红字 `var(--origin, #ad4338)` ＋ 淡红框 `color-mix(in srgb, var(--origin) 38%, var(--line))` | 夜间配柔和珊瑚红 `#ffaca6`（对齐现有专属弹窗删除色），绝不用刺眼纯红实底 | 仅放在「方案管理…」二级弹窗内，主界面不摆删除按钮 |
| **手改差额微标** | 附近店铺细分类名额被用户手动改离当前预设基准值时 | 数字输入框左侧 `6px × 6px` 实心圆点，颜色用现有 `var(--copper, #b5582a)`（暖铜色），不贴文字徽章 | 夜间同用 `var(--copper)` 提亮态，安静醒目且零额外宽度占用 | 圆点与输入框间距 `5px`，恢复为预设值后圆点自动消失 |

## 第二章、 五项具体模块实现规格

### WP-FIX-01｜地区页、详情栏与标题「收藏金星（金心黑边）」全界面视觉统一

#### 1. 现状痛点定位

- 地图画布（[`src/national-map.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/national-map.js) 第 133–149 行、[`src/map-palette.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/map-palette.js) 第 34 与 43 行）以及地图叠点列表（[`ui/runtime.css`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/runtime.css) 第 592–598 行 `.lj-map-pick-favorite`）已经升级成了非常醒目的**「金色星芯 ＋ 深黑描边」五角星**（夜间为琥珀金星芯 ＋ 冷银白描边）。
- 但地区页 [`ui/browse.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/browse.js) 第 99–103 行的 `favoriteButton()` 仍在渲染普通文本符号 `★ / ☆`，配合 [`ui/runtime.css`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/runtime.css) 第 165 行 `.lj-place-favorite.is-favorite` 的深墨绿字色，在日间主题下看起来是一颗暗黑星；同时地图选中标题 [`ui/runtime.css`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/runtime.css) 第 4520 行的 `.lj-title-favorite::after` 用的也是铜褐色文本字符 `★`，视觉语言割裂。

#### 2. 具体实现方案

1. **抽取出共享的收藏五角星 SVG 渲染辅助函数**（如新建轻量模块 `ui/favorite-star-icon.js` 或放在公共图标工具中），复用 [`src/national-map.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/national-map.js) 同源五角星几何顶点（`viewBox="-1.4 -1.4 2.8 2.8"`，`stroke-linejoin="round"`）：
   - **已收藏态（**`marked = true`**）**：
      - **日间主题（默认** `body`**）**：星芯填充 `#f2b83f`（暖金色），外缘描边 `#20170f`（近黑墨色，`stroke-width: 0.18`，在小尺寸按钮内依然保持清晰利落的"金心黑边"质感，与首都圈地图金星完全一致）；
      - **夜间主题（**`body[data-theme="night"]`**）**：星芯填充 `#e5a43a`（琥珀金），外缘描边 `#d9e8f7`（冷银白，与 `.lj-map-pick-favorite` 夜间态完全一致；若在极浅高亮底上也可保持高对比度清晰轮廓）。
   - **未收藏态（**`marked = false`**）**：使用同一颗 SVG 五角星轮廓，`fill: transparent`，描边 `stroke: var(--muted)`（`stroke-width: 0.16`），悬停时描边过渡为 `#c98a18` 并透出极淡暖金内芯 `rgba(242, 184, 63, 0.18)`，消除不同操作系统下文本字符 `★` 与 `☆` 字号忽大忽小的跳动。
2. **统一三处界面的收藏星样式**：
   - **地区页列表行紧凑星钮（**`.lj-place-favorite.compact`**）**：列表行右侧固定 `var(--lj-icon-size)` 方钮，内嵌 `16px × 16px` 上述 SVG 星标；未收藏时底透明、无重框（保持列表清爽，悬停才显浅底框），已收藏时按钮底色用柔和暖金浅衬 `color-mix(in srgb, #f2b83f 14%, var(--panel))`，边框用 `color-mix(in srgb, #c98a18 38%, var(--line))`，不再用青绿色 `.is-favorite` 底。
   - **地区页详情操作栏「收藏 / 已收藏」按钮（**`.lj-place-favorite:not(.compact)`**）**：左侧放 `15px × 15px` 同款金心黑边 SVG 星标，右侧文字 `收藏` ／ `已收藏`；已收藏态采用上述柔和暖金浅衬底色＋深色正文 `var(--ink)`（夜间为浅色正文 `var(--ink)`），既醒目又不与旁边的主按钮「＋追加名称」撞青色。
   - **地图卡片标题尾随星（**`[data-map-title].lj-title-favorite`**）**：将 [`ui/runtime.css`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/runtime.css) 第 4520 行的纯文本 `content: '★'` 替换为同款 `14px × 14px` 内联 SVG 背景图或内联 SVG 节点（日间 `#f2b83f` 金心 ＋ `#20170f` 黑边，夜间 `#e5a43a` 金心 ＋ `#d9e8f7` 银白边），保留 `[data-map-title].lj-title-favorite` 选择器不变以兼容流程演示高亮定位。
   - **顺手修正导览旧文案**：在 [`ui/workflow-chapters.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/workflow-chapters.js) 第 48 行将过期的 `"金星也会出现在地点图标的右上角"` 更正为 `"金星也会贴在地点图标的左下角"`。

### WP-FIX-02｜「天气与四季」双模式独立开关与外层清爽分组拼装（对应待处理问题 01）

#### 1. 现状痛点定位

- **开关耦合导致模式 1 与模式 2 互相误伤**：在 [`src/material-library.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/material-library.js) 第 292、311、477、488 行，8 个 `TN` 分支全部写死了 `autoRegional: true` 且默认全开。全开时 102 个末级分类（含 26 种专名花木的秋冬枯枝休眠段、动物冬季静默段）全员进入首都圈日常环境自动触发；但若用户在词条页把某类（如 `荷花与睡莲` 或 `泥泞`）关掉，代码直接判为 `control_group_off`，连带将该词条挂在具体公园或水岸上的按地点触发也一并掐死了。
- **外层拼装缺失二级归属**：[`src/legacy/engine.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/legacy/engine.js) 第 4105–4121 行只输出一层 `【首都圈】`，将不同主题的段落无序混排在一起。

#### 2. 具体实现方案

1. **底层解耦「词条可用总开关」与「随地区自动带出（**`tnAutoRegional`**）」两个维度**：
   - **既有词条开关（**`settings.layers.TN`**、**`settings.groups`**、**`settings.packages`**）**：保持原有含义，管"这条内容本身是否允许启用"（默认全开）。
   - **新增设置字段** `settings.tnAutoRegional`（持久化于 `livingJapanSettings`，随用户备份导入导出）：
      - 数据结构：`{ mode: 'urban_daily' | 'nature_full' | 'all' | 'bound_only' | 'custom', customEnabledIds: string[] }`，默认值为 `{ mode: 'urban_daily', customEnabledIds: [] }`。
      - 各预设档位自动包含的 `TN` 末级分类 ID 清单（精确写死）：
         - `urban_daily`**（城市日常 · 默认）**：开启 `tn.light.*`（除已命中具体时刻段时自动省略泛昼长基准外全部开启）、`tn.weather.*`（全部 16 类）、`tn.temperature.*`（全部 11 类）、`tn.clothing.*`（全部 10 类）、`tn.seasonal.*`（全部 11 类）、`tn.surface.*` 中除 `tn.surface.mud`（泥泞）外的 11 类城市路面、以及 `tn.plants` 中最具城市街面普适感知的 5 类（`tn.plants.street-trees` 行道树、`tn.plants.ginkgo` 银杏、`tn.plants.maple` 枫与槭、`tn.plants.sakura` 樱花、`tn.plants.grass` 草地与野草）和 `tn.wildlife.birds`（鸟类）。其余 21 种专名花木（荷花、彼岸花、紫藤、绣球、梅、桃、鸢尾等）、5 类特定生境动物及 `tn.surface.mud` 默认**不随全区自动带出**，但在挂给具体公园／庭园／水岸／街圈（`library.bindings`）或命中独立有效词时**100% 正常触发**！
         - `nature_full`**（郊野与公园）**：在 `urban_daily` 基础上额外开启 `tn.surface.mud`、全部 `tn.plants.*`（26 类）与全部 `tn.wildlife.*`（6 类）——实际等价于全量自然环境开启，供郊外、公园或自然纪行场景一键切换。
         - `all`**（全部开启）**：102 个 `TN` 末级分类全部随地区自动带出（与此前压力测试口径一致，随时可一键复现全量输出）。
         - `bound_only`**（仅按地点关联时带出）**：随地区自动带出集合为空，所有 `TN` 词条仅在挂接了具体地点／片区或命中关键词时才随该地点输出。
         - `custom`**（自定义勾选）**：按 `customEnabledIds` 中记录的末级分类 ID 集合决定谁随地区自动带出。
   - **去重衔接**：若某段 `TN` 片段在本轮已因挂接具体地点而归入下方某 `【地点名】` 正文块内输出，顶层 `### 天气与四季` 自动跳过该重复片段（已有 `placedPackageIds` 机制继续保持）。
2. **词条页** `天气与四季` **交互与按钮设计（**[`ui/materials.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/materials.js) **＋** [`ui/materials.css`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/materials.css)**）**：
   - **不在列表每一行末尾加第二个开关**，保护 `390px` 手机版与 `430×860` 竖版的单行标题宽度。
   - 当用户在词条页处于 `天气与四季`（`layer:TN` 及其下属地域如 `首都圈`）时，在现有的顶栏工具条 `.lj-material-tools` 左侧放置紧凑的一组就地控件：
      - 标签＋下拉框：`平时自动带出：[城市日常（默认）▾]`（选项：`城市日常（默认）`、`郊野与公园`、`全部开启`、`仅按地点关联`、`自定义（已选 N 项）`），切换下拉**立即保存生效**；
      - 二级按钮：`挑选自动项`（高度 `26px`，复用 `.lj-material-tools .lj-button` 样式）——点击后直接进入词条页现有的左侧复选框模式（复用 `.lj-material-pick`），此时工具条切换为提示 `勾选平时随地区自动带出的项目（未勾项仍可挂给具体地点）` ＋ 一级按钮 `保存自动项` ＋ 三级静默按钮 `取消`。
   - 平时浏览 `TN` 分类列表时，凡当前处于"随地区自动带出"集合内的末级分类，在标题旁现有的 `.lj-material-title-line` 内附一枚安静的现成小签 `<span class="lj-material-prose-tag">自动</span>`（高度 `18px`，浅青底蓝青字），未在自动集合内的不贴多余标签，界面干净利落。
3. **最终提示词** `### 天气与四季` **的外层分组与自然清洗（**[`src/legacy/engine.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/legacy/engine.js) **第 4105–4121 行）**：
   - 在每个气候区标题（如 `【首都圈】`）下，按固定认知顺序将命中的 `TN` 段落归入最多 8 个简洁二级组头（无命中段的组自动省略）：
      1. `【天光与夜色】`（对应 `tn.light`；注：当同轮已命中具体时刻段 `tn.light.slot-*` 时，自动略过泛月度说明 `tn.light.daylength`，避免半夜场景混入日出日落白昼说明）
      2. `【天气与空气】`（对应 `tn.weather`）
      3. `【气温与体感】`（对应 `tn.temperature`；顺手将 [`src/builtin-metro-tn-materials.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/builtin-metro-tn-materials.js) 中 `builtin:tn.temperature.cool:09` 与 `cool:10` 仲秋至深秋凉意的月日上限收口至 `11-10`，消除与 `11-11` 起算的 `寒冷` 段同屏温区打架）
      4. `【日常衣着】`（对应 `tn.clothing`）
      5. `【街面与地面】`（对应 `tn.surface`）
      6. `【时令起居】`（对应 `tn.seasonal`）
      7. `【草木景致】`（对应 `tn.plants`）
      8. `【鸟兽虫鱼】`（对应 `tn.wildlife`）
   - **保留互补多段并存，清洗冗余后台标题**：同一末级分类下的互补切片（如进入／离开暖气房、盛夏居家／街头／商铺避暑、樱花盛开／落花交界期）**全部保留并存，不做机械单选裁剪**。单段输出时不硬塞后台原始 `fragment.title`；仅当**同一末级分类下本轮同时命中 >= 2 段**时，才在段首附上清洗后的简短自然前缀（去掉与末级名重复的前半截、去掉 `（降雨与停雨）` 等条件括号及 `·11月中旬—12月下旬` 日期尾缀，例如 `樱花·盛开期：……`、`进出暖气场所（进入室内）：……`），其余单段直接输出干净正文。

### WP-FIX-03｜地点上下级链路控制、标题同行简介与「双区浓缩名单」排版（对应待处理问题 02、03）

#### 1. 现状痛点定位

- [`src/living-area-expansion.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/living-area-expansion.js) 第 8–11 行 `usesDirectMemberScope` 仅包含小生活带与有下属的街道／邻里，直接命中**车站、商业复合大楼、馆内分区**时不会向下列出站内／楼内店铺；第 189–190 行命中任意单店时会把所属大片区底下的全部小生活带无上限倒出；第 127、150 行只要正中地点有正文或触发了专属切片，就会吞掉该地点自身的一句话介绍（`summary`）。
- 名单里没有一句话介绍的店铺目前逐行重复打印 40 多行 `店名（登记分类）`，既占字数又稀释重点。

#### 2. 最终提示词统一输出版式（核心拍板规格）

1. **容器块与正中当前地点块的统一标题格式**：
   - 凡带一句话介绍（且在对应简介配额内）的区域、建筑、车站或当前命中地点，标题行统一采用**同行内嵌格式**：<br>
      `【地点或片区名】：一句话介绍`
   - 若该对象没有一句话介绍（或已被用户明确清空，或上级容器超出了上级简介条数上限），则直接写干净的 `【地点或片区名】`，不留冒号。
2. **内部下属名单与附近同级名单的「双区浓缩排版」**：<br>
   在所属容器块（如 `【中野百老汇】：一句话介绍` 或 `【吉祥寺站北口周边】：一句话介绍`）下方，将入选的周边／内部地点分为上下两区紧凑排布（不再逐行打印括号分类）：
   - **上半区（精写简介行）**：入选池中有有效一句话介绍且在「简介条数上限」内的地点，每行一条：<br>
      `点名：一句话介绍`
   - **下半区（同类聚合名录行）**：入选池中没有一句话介绍的地点，**以及因超出上半区简介条数上限而退下来的地点**（收起简介保留店名，绝不丢店），按其登记分类名称归并成每类一行，店名之间用顿号 `、` 分隔：<br>
      `登记分类：名字、名字、名字、名字`
   - 示例效果：

```text
### 东京都武藏野市

【吉祥寺站北口周边】：一句话介绍
名店A：一句话介绍
名店B：一句话介绍
烧鸟专门店：店1、店2、店3
赤提灯大众酒场：店4、店5
音像唱片店与二手黑胶店：店6、店7

【正中的当前对象名】：一句话介绍

独立常驻正文（若有独稿）或 通用类型词条常驻正文（若无独稿自动匹配或手动挂接）……

当前激活的地点专属条件词条 ／ 通用词条时段天气切片 ／ 地点挂接的环境或节庆词条……

```

3. **直接命中容器自身时的合并规则（防重名标题出现两次）**：
   - 当用户直接点名一座车站、一栋商场大楼、一条商店街或一个片区本身时，它既是当前正中对象，又需要按设置展开其内部店铺名单。
   - 此时**只输出一次** `【容器名】：一句话介绍`，其下先排布该容器自身的常驻正文与当前激活切片，随后空一行直接接它的双区内部店铺名录（不重复打印第二个同名 `【容器名】` 标题，也不插入 `〔内部直属地点〕` 之类的工程小标题）。
4. **入选与裁剪的四级绝对优先级（收藏星永远高于未收藏项）**：<br>
   无论是在细分类名额 `N` 内选店、按总店数上限裁剪，还是在「仅保留有简介或收藏的店铺」精简模式下筛选，优先级严格锁死为：<br>
   `1. 收藏且有简介 ＞ 2. 收藏无简介 ＞ 3. 普通有简介（单店独有简介优先于连锁通稿简介） ＞ 4. 普通无简介`
   - **关键防顶替保护**：即便后续批量为数万家连锁分店注入通用一句话介绍，`普通有简介` 也绝不能顶掉用户打星的 `收藏无简介` 店铺！
   - 在上半区简介条数超限时，优先保留全部 `收藏且有简介`，先将 `普通有简介` 降级退入下半区只露店名；在下半区同一分类行的店名序列中，收藏店铺固定排在该行最前面；当用户选择「仅保留有简介或 ★ 收藏的店铺」时，`收藏无简介` 依然保留在下半区按 `登记分类：收藏店名` 输出。

#### 3. 设置页「周边与上下级地点展开」折叠卡交互设计（ui/settings.js 地点设置 页签）

- 将原 `常用设置` 里孤立拗口的 `同级其他大生活带介绍`（[`ui/settings.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/settings.js) 第 246 行）移入本卡并改名为自然文案 `顺带介绍相邻大片区`（底层仍兼容旧存档布尔字段 `expandPeerLivingAreas`）。
- 在 `地点设置` 页签中，位于 `四个常用地点` 下方、`附近店铺分类名额` 上方，使用现成 `.lj-settings-fold-card` 渲染本卡：
   - **折叠卡标题栏**：主标题 `周边与上下级地点展开`，副标题 `控制命中地点时顺带附上的所属街区、内部店铺与周边名录`，右侧 `.lj-fold-badge` 实时显示简短状态摘要（如 `街圈范围 · 内部24 · 邻店15`）。
   - **卡内仅设 5 行清爽标准设置行（复用** `row()`**，切换即时保存生效）**：

| **行号** | **左侧标题与简短说明** | **右侧就地控件与默认值** | **底层映射行为说明** |
| :--- | :--- | :--- | :--- |
| **1** | **当前地点的一句话简介**显示在 `【地点名】：` 同行右侧的定性简介 | 下拉框：• `始终显示（默认）`• `仅无详细正文时显示`• `不显示` | 修正原 `living-area-expansion.js:127/150` 命中正文或专属词条即吞掉自身 `summary` 的问题 |
| **2** | **顺带介绍所属街区与建筑**沿所在楼宇、车站、周边街圈向上补充空间背景 | 下拉框 `上级范围`：• `不附带`• `仅所在建筑或车站`• `到周边街圈（默认）`• `到整个大片区`＋ 紧接数字框 `最多 [ 2 ] 条简介`＋ 复选 `含相邻大片区（默认不勾）` | 将复杂的"层数＋封顶容器"合二为一：`仅建筑车站`＝只取直接父级建筑/站；`到周边街圈`＝向上取至小生活带（最多2层）；`到整个大片区`＝向上取至大生活带（最多3层）。默认不倾倒同大片区下的其他无关小生活带 |
| **3** | **提到街区、车站或商场时**直接点名片区、街道、车站或大楼时，列出其内部场所 | 下拉框：• `列出里面的店铺与场所（默认）`• `仅街区列出，车站与商场不展开`• `不列出内部场所`＋ `每类 [ 4 ] · 简介最多 [ 8 ] · 总数上限 [ 24 ]` | 正式把 `车站`、`复合建筑`、`馆内分区` 纳入向下展开范围（[`place-identities.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/place-identities.js) 同步拉取其 `contains` 成员）；若第 1 层全是无具体店名的楼层分区壳且无单店，自动向下多取 1 层单店 |
| **4** | **提到具体单店时**按下方「附近店铺分类名额」顺带列出同街区或同楼邻店 | 开关 `默认开` ＋ `简介最多 [ 6 ] · 总数上限 [ 15 ]` ＋ 复选 `点名车站或商场时也附带外部邻店（默认不勾）` | 总数上限防止综合商圈几十个细类累加爆长；点名容器自身时默认专心列内部店铺，不混入站外邻店 |
| **5** | **无简介店铺的展示方式**控制名单下半区未写一句话简介的普通登记点 | 下拉框：• `按「分类：店名、店名」合并（默认）`• `仅保留有简介或 ★ 收藏的店铺`• `逐行显示「店名（分类）」`＋ 右侧三级静默链接按钮 `查看当前聊天预览 →` | 点击 `查看当前聊天预览 →` 直接切到「诊断」页刷新预览，改完设置一步验效 |

### WP-FIX-04｜附近店铺 560+ 细分类「场景倾向预设 ＋ 成人场所三档控制 ＋ 组批设 ＋ 自定义方案」

#### 1. 现状痛点定位

[`ui/settings.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/settings.js) 第 306–316 行的同级配额面板涵盖 26 个新体系大组（560 个末级类）＋ 10 个通用旧类，目前全部默认填 5 且无组级批量修改或预设切换，医疗诊所（38 类）、官公署（33 类）、学校教室（33 类）、成人风俗（17 类）与日常餐饮便利店同占 5 名额，手动逐格修改负担极重。

#### 2. 折叠卡头部两行工具条精确布局（防拥挤、短动线）

将折叠卡主标题更新为更直观的 附近店铺分类名额（右侧 .lj-fold-badge 显示如 日常街景 · 固定名单），内部顶栏拆为整齐的两行（每行控件高度统一 30px）：

- **第一行（场景与尺度栏）**：<br>
   `场景倾向：[ 日常街景（默认）▾ ]`　`[ 方案管理… ]`（二级按钮）　靠右对齐 `成人场所：[ 不出现 ▾ ]`
- **第二行（抽取与检索栏）**：<br>
   `抽取方式：[ 固定名单 ▾ ]`　`[ ⌕ 搜索要调整名额的地点分类… ]`　`[ 清空 ]`
- **分组标题行（**`.lj-map-point-heading` **右侧就地批设）**：<br>
   右侧放置紧凑内联组：`本组设为` `<input type="number" min="0" style="width:52px">` `<button>应用</button>`（支持输入框内按 `Enter` 直接应用），若本组内存在偏离当前预设基准的手改项，紧挨左侧浮现三级静默按钮 `恢复默认`（无改动时隐藏）。
- **「方案管理…」轻量弹窗（复用** `.lj-dialog`**，最大宽度** `420px`**）**：<br>
   点开后提供：① `将当前名额另存为新方案`（输入名称＋保存按钮，一键存入个人方案列表并设为当前激活）；② 已保存个人方案列表，每行显示方案名＋就地 `切换使用`、`用当前修改覆盖`、`重命名`、`删除`（内置预设不可删除，个人自定义方案随 `livingJapanSettings.peerQuotaProfiles` 持久化并纳入用户备份导入导出）。
- **「成人场所」三档独立遮罩逻辑（**`settings.adultPlacesMode`**）**：<br>
   管辖范围：`in.adult` 大组全部细类（情侣酒店、风俗案内所、泡泡浴、成人音像包厢等）、`ex.nightlife-alley.neon-entertainment.fuzoku-district`（风俗专门街区）以及通用分类 `风`。
   - `hidden`（`不出现`**，默认**）：运行态抽取同级与下属名单时强制将上述类别名额视为 `0`（不覆盖方案里保存的原始数字，方便各年龄层日常安心使用；用户在聊天里明确打出某店全名时仍按具名地点自身开关处理）；
   - `preset`（`按当前方案`）：解除遮罩，按当前所选场景方案或用户手改值原样生效；
   - `night_open`（`夜场多出`）：解除遮罩，且对当前方案中名额为 `0` 的上述类别自动按夜场基准放行（情侣酒店 `2`、风俗案内所与代表店铺类 `2`、其余成人细类 `1`）。

#### 3. 内置 8 套预设方案的精确名额分配表（直接按组与中类规则生成，零歧义）

每套内置预设作为基准字典，未单独点名的分类按其所属大组／中类基准值取值（用户在任一预设上手改的单项存入 `peerPlaceQuotas` 差额覆盖表，并在数字框左显示 `6px` 暖铜色圆点）：

| **分类大组／关键中类 ID** | **1. 日常街景 (默认)** | **2. 逛街与美食** | **3. 乐队与二次元** | **4. 深夜横丁与酒馆** | **5. 古街社寺与散步** | **6. 校园与放学路** | **7. 极简省字数** | **8. 全部统一(5)** |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `in.dining` 日常餐饮、快餐与茶点烘焙 | **3** | **4** | **2** (快餐面类3) | **2** (拉面中华4) | **2** (和食茶菓4) | **3** (快餐烘焙4) | **1** | **5** |
| `in.drinking` 居酒屋、立饮与夜间酒场 | **2** | **2** | **2** (音乐酒廊4) | **5** | **1** (小料理2) | **0** | **1** | **5** |
| `in.retail` 超市、便利店与生鲜杂货 | **2** (便利店3) | **3** | **2** | **2** (便利店烟酒3) | **2** (青果铭果3) | **3** | **1** (仅便利超市) | **5** |
| `in.specialty` 服饰、书店文具与兴趣二手 | **2** | **4** (服饰美妆5) | **3** (书店音像乐器古着5) | **1** | **2** (古书器皿3) | **3** (书店文具单车4) | **1** | **5** |
| `in.subculture` 动漫游戏、推活与亚文化 | **1** | **2** | **5** | **1** | **0** | **2** | **0** | **5** |
| `in.entertainment` 影院剧场、游艺与休闲 | **2** | **3** (影院街机KTV4) | **4** (Livehouse排练室街机5) | **3** (KTV麻将柏青哥) | **1** (传统剧场2) | **2** (街机KTV3) | **0** | **5** |
| `in.culture-leisure` 文化展馆、观景与温浴 | **2** | **2** (展望台水族馆3) | **1** | **1** (钱汤桑拿3) | **4** (博物美术钱汤) | **3** (图书馆体育馆) | **0** | **5** |
| `in.religion` 神社、寺院、教会与祭祀 | **1** | **1** | **1** | **1** (街角稻荷1) | **4** | **1** | **0** | **5** |
| `in.transport` 铁路车站、巴士出租与驻轮 | **2** (修车物流0) | **2** | **2** | **2** (出租车乘降3) | **2** | **2** (通学车站驻轮3) | **1** (仅车站) | **5** |
| `in.medical-life` 医疗、药局与美容便民 | **1** (专科病房0) | **1** (美容美甲2) | **0** (药局1) | **0** (药局1) | **0** | **1** | **0** | **5** |
| `in.public-welfare` 官公署、警消、邮局银行 | **1** (仅交番邮局ATM，官厅0) | **1** (ATM宅配1) | **0** (交番ATM1) | **1** (仅交番) | **0** (邮局交番1) | **1** (公民馆交番邮局) | **0** | **5** |
| `in.education` 学校校园、私塾与培育 | **1** (内部教室0) | **0** | **1** (音乐艺校大学2) | **0** | **0** | **4** | **0** | **5** |
| `in.living-work` 酒店旅馆、住宅与办公厂房 | **1** (仅酒店1，住居厂房0) | **1** (都市酒店2) | **1** (商务胶囊1) | **2** (商务胶囊简宿) | **2** (和式温泉旅馆3) | **1** (团地住宅2) | **0** | **5** |
| `in.adult` 成人风俗与情侣酒店 (受成人下拉统管) | **0** | **0** | **0** | **2** (锁开启时归0) | **0** | **0** | **0** | **5** (锁开启时归0) |
| `in.complex-amenities` 商业大楼、站内商区与便民 | **2** | **4** | **3** | **2** (杂居大楼3) | **1** | **2** | **1** | **5** |
| `in.stalls-vendors` 街边屋台、餐车与市集露店 | **1** | **3** | **1** | **4** (夜间屋台) | **3** (参道茶屋市集) | **1** | **0** | **5** |
| `ex.*` 10 个街区与户外大组（及通用旧类 `food-drink`～`outdoor-ex`） | 街区公园水岸 **2**，工业住居 **1**，风俗街 **0** | 商店街繁华街 **4**，广场公园 **2**，其余 **0～1** | 繁华后街学生街 **3**，公园水岸 **1** | 饮屋横丁欢街屋台岸 **4**，其余 **1** | 参道老街公园庭园坂道水岸山岳 **4** | 住宅团地学生街商店街河堤公园 **3** | 核心街园 **1**，其余 **0** | **5** (通用旧类按对应主题同档映射) |

(注：「8. 全部统一」档位在选中时可在旁边小数字框将基准值从 `5` 一键改为任意 `0～20` 整数，满足全开测试或一键清零从头手配的需要。)

### WP-FIX-05｜首次（或刷新后）打开插件与横竖版切换卡顿专项优化

#### 1. 现状痛点与源码级根因定位

经逐文件核查当前仓库与 [02_Round2_交接与后续修正_AI.md](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/docs/%E8%BD%AE%E6%AC%A1%E4%BA%A4%E6%8E%A5/02_Round2_%E4%BA%A4%E6%8E%A5%E4%B8%8E%E5%90%8E%E7%BB%AD%E4%BF%AE%E6%AD%A3_AI.md) 第 23、83 行记录（Round 2 实测地图首次切至新范围仍需 `3.33 秒`、往复切换中位数 `0.60 秒`、首次可见范围约 `3.15 秒`），两处卡顿由以下 **6 个具体代码瓶颈叠加**造成：

1. **刷新后点达摩球死等** `await ready`**，前几秒零视觉反馈**（[`src/bootstrap.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/bootstrap.js) 第 56–60、183–195 行）：`open()` 首行直接 `await ready; await pending;`，在后台拉包、解压、校验与建引擎全部跑完前连窗口外框都不渲染，用户点击后毫无反应。
2. **启动期创建又销毁第 1 个临时 Worker，同一批 Gzip 分包重复** `no-store` **解压校验 2～3 遍**（[`src/bootstrap.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/bootstrap.js) 第 84–120 行、[`src/map-place-composition.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/map-place-composition.js) 第 7–44 行、[`src/region-pack-resources.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/region-pack-resources.js) 第 55–85 行）：`buildWorkspace()` 先调 `library.prepareSelection` → `resolveMapContent` 启动第 1 个临时 `createCatalog` Worker 把 `runtime.json` 与 425 处内置地点涉及的分包解压校验一遍，随即 `terrain.destroy()` 连人带缓存销毁；紧接着 `app.js` 又建空缓存 Fetcher 和第 2 个 Worker 重拉重解压一遍；且 `createPackResourceFetcher` 仅缓存 `3 块 / 16 MB`，跨多区读取时反复发生 LRU 淘汰重解压。
3. **主线程连续 4～5 次全量** `JSON.parse(JSON.stringify(data))` **深拷贝与重复编译引擎**（[`src/app.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/app.js) 第 24、42、52、55、58 行 ＋ [`src/baseline.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/baseline.js) 第 20–27、93 行）：`loadBaseline`、`packSnapshot`、`prepareUserData`、`terms` 与 `session.start()` 背靠背连续调用 4～5 次 `createBaselineEngine`，每次都在主线程深拷贝数 MB 数据并重遍历数千个词条计算触发词。
4. **首屏地图对 425+ 个收藏点发起串行跨线程 IPC 风暴，且 5 个大页首帧全量同步挂载**（[`src/catalog.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/catalog.js) 第 1291–1325、1701–1706 行 ＋ [`ui/controller.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/controller.js) 第 255 行）：首屏 `catalog.viewport()` 先并发数百条 `resolveEntity` IPC，紧接着 `favoriteMemberContainers()` 用 `while (queue.length) { await resolveRequestPlace(id) }`**逐个串行**跨 Worker 查询全部 425 个内置收藏点及其父楼宇，强行把全首都圈数十个区分包解压完才出首帧；同时 `controller.js` 在首帧一次性同步挂载全部 5 个主页面与导览。
5. **每次点「横竖」都先等网络写盘，再整颗** `iframe.src` **拆除重装**（[`src/app.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/app.js) 第 271–331 行）：`setLayout()` 先阻塞等待 `await store.update(...)` 写盘返回，再调 `disposeFrame()` 拆毁全部 DOM 与地图实例，改写 `frame.src = ui/${next}.html`，每次横竖互切都重走一遍 68～128 KB HTML 加载、224 KB `runtime.css` 解析、16 个模块初始化与地图重建。
6. **横竖画布宽高比不同导致视口缓存与楼宇成员缓存双失配**（[`src/catalog.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/catalog.js) 第 614–620、1248–1256 行）：`lastViewport` 仅存单条精确 `bounds`，横版（`8:5`）切竖版（`430×319`）时 `bounds` 矩形必不相等而穿透重算；`viewportFacilityGroups` 将整行 `options.owner` 拼入缓存键也极易失配。

#### 2. 六步具体改造方案

1. **点击达摩球** `< 60 ms` **即时开壳反馈（消除点击假死）**：
   - 在 [`src/bootstrap.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/bootstrap.js) 与 [`src/app.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/app.js) 中拆开「窗口壳显示」与「后台数据就绪」：若用户在 `ready` 完成前点击 `#living-japan-open`，当帧立即创建并展示符合上次记忆尺寸与日夜主题配色的窗口外框（严禁白底闪屏），居中显示安静自然的状态提示 `正在准备地图与词条…`（附关闭按钮，可随时关窗取消等待），待 `workspace` 就绪后原地挂载真实视图。
2. **单实例分包解压缓存共享 ＋ 官方默认作品免双 Worker 重复校验**：
   - 在 [`src/bootstrap.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/bootstrap.js) 同一板块快照周期内复用**唯一 1 个共享** `packResourceFetcher`，并将 [`src/region-pack-resources.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/region-pack-resources.js) 的已解压块 LRU 缓存上限从 `3 块 / 16 MB` 提升至 `12 块 / 48 MB`；同一会话内已通过 SHA-256 校验的分包记入已验集合，淘汰后再读时免重复跑整包 SHA-256。
   - 当挂载未修改的官方内置地点包（`japan-metro-places-SDQ20261128-v2.json`）且无外部自定义底图文件时，直接复用主 `catalog` 或已载入的基准身份表合成，**彻底移除启动期在** `resolveMapContent` **里新建又立刻** `destroy()` **第 1 个临时** `terrain` **Worker 的双倍冷启动开销**（保留作者导入／校验外部作品文件时的完整校验逻辑不变）。
3. **主线程引擎编译四合一（全启动周期只调 1 次** `createBaselineEngine`**）**：
   - 为 [`src/baseline.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/baseline.js)`loadBaseline()` 增加 `{ deferEngine: true }` 参数；在 [`src/app.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/app.js) 中等 `bundledFavoriteIds`、`sharedMaterials`、`regionPackageMode` 与 `prepareUserData(store.read())` 全部写入 `baseline.data` 后，**只调用唯一 1 次** `createBaselineEngine(baseline.data, store.read())` 传入 `createSession`，并在 `session.start()` 签名未变时直接复用该引擎实例，零重复深拷贝。
4. **首屏视口收藏容器单次批量反查 ＋ 非当前页懒挂载（Lazy Mount）**：
   - 重构 [`src/catalog.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/catalog.js) 第 1291–1325 行 `favoriteMemberContainers` 与第 1704 行 `priorityIds` 解析：改为在 `national-worker.js` 内提供单次批量查询接口，优先基于 `contexts.json` 与当前已载入的轻量区级索引一次性返回**与当前地图** `bounds` **相交**的收藏点、正文点及其所属父楼宇／车站环 ID；不在当前视野 `bounds` 内的外区收藏点绝不在首屏提前触发跨区分包解压，彻底消灭 425 次串行 Worker 往返。
   - 重构 [`ui/controller.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/controller.js) 第 255 行：首帧仅挂载当前展示页（如默认 `map`）；其余未打开的页面（`region`、`package`、`diagnostic`、`settings`）改为首次点击进入该页签时挂载，或在首屏就绪后的空闲帧（`requestIdleCallback` / `setTimeout(..., 120)`）后台分步预挂载。
5. **横版 ↔ 竖版双** `<iframe>` **保活热切换（Keep-Alive Frames）＋ 异步存盘**：
   - 在 [`src/app.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/app.js)`setLayout()` 中：通过 `prepareLayoutChange` 未保存检查后，**当帧立即切换窗口布局与几何尺寸**，将 `store.update` 改为非阻塞后台写入（失败时弹通知，不再卡住界面切换等待网络请求）。
   - 在 `#living-japan-shell` 内按布局键（`desktop`、`portrait`、`mobile`）保活已创建的 `<iframe>`（同一设备会话最多同时驻留横版与竖版 2 个实例，**保持 DOM 父节点不变，切勿跨父节点搬移** `<iframe>` **以免触发浏览器强制重载**）。切换横竖时不再调用 `dispose()` 销毁旧文档或重写 `frame.src`，而是将旧 `iframe` 设为 `hidden = true` 并调 `suspendLayout()` 暂停其后台订阅重绘，将目标 `iframe` 设为 `hidden = false` 并调 `activateLayout(resume)` 原地同步当前页签、地图视野（`state.mapView`）、选中对象、路线端点与焦点；主窗口首次打开并空闲 1.2 秒后，可在后台静默预热另一套布局空壳，使首次点击「横竖」也能秒切。
   - **导览与测试选择器同步适配**：将 [`ui/workflow-tour.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/workflow-tour.js)（第 133、392 行）、[`ui/workflow-actions.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/workflow-actions.js)（第 90 行）中的 `#living-japan-shell iframe` 改为 `#living-japan-shell iframe:not([hidden])`，并在 [`ui/workflow-tour.css`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/ui/workflow-tour.css)（第 73 行）与宿主壳样式中明确 `#living-japan-shell > iframe[hidden] { display: none !important; }`，确保新手导览和焦点恢复 100% 指向当前可见布局。
6. **跨宽高比包络视口缓存与稳定楼宇缓存键**：
   - 将 [`src/catalog.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/src/catalog.js) 第 614 行单条 `lastViewport` 扩展为 8 槽位 LRU 视口缓存；当新请求与已缓存项同属相同 `[code, mode, detail, scaleBand, pointVisibility, editedSignature]` 且新 `bounds` 完全包含于某已缓存大视口（如从宽幅横版切到同中心同倍率的窄幅竖版）时，直接从缓存点集中按新 `bounds` 快速裁剪返回，免重扫分包。
   - 将第 1251 行 `viewportFacilityGroups` 的缓存键简化为稳定标量 `[supplementVersion, id, favoriteRevision]`（移除整行 `options.owner` JSON 序列化），使横版与竖版地图渲染器 100% 命中同一份已读楼宇与车站成员缓存。

#### 3. 硬性性能验收指标（必须在实测脚本与回执中填报修前 vs 修后毫秒数）

- **入口点击首帧响应**：页面刷新后立即点击 `#living-japan-open` 至窗口壳可见耗时 `<= 60 ms`；
- **启动内部冗余清零**：单次冷启动创建的 `national-worker.js` 实例数 `=== 1`，`createBaselineEngine` 调用次数 `=== 1`；
- **首次（或刷新后）打开至地图可交互总耗时**：较当前基线压降至 `<= 1,200 ms` 以内；
- **横竖版切换耗时**：首次横版 ↔ 竖版切换（含地图页同中心视野）从 `3,330 ms` 压降至 `<= 350 ms`；二次及连续往复横竖切换（保活热切）从 `600 ms` 压降至 `<= 100 ms`，连续切换 10 次无白屏闪烁、无内存或活跃订阅泄漏。

## 第三章、 版本递增、自动化检查、标准回执与 GitHub 双分支同步要求

完成上述五项代码与界面实现后，请严格遵循 《Living Japan 工程交接、版本号管理与 GitHub 留痕总规范》 依次完成检查、留痕回执与 GitHub 自动同步推送：

1. **递增扩展版本号（**`vYYYYMMDD.N`**）**：因本单修改了 `src/` 与 `ui/` 运行态代码，必须按交付当日东京日期将 [`manifest.json`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/main/manifest.json) 的 `"version"` 更新为 `vYYYYMMDD.1`（同日再次交付顺延 `.2`），并同步更新 `main` 与 `source` 根目录 `README.md`「这一版有什么」首行的版本号说明，严禁继续沿用旧版 `v20261126.8`。
2. **红线不变量与自动化隔离测试（新增** `tests/prompt-hierarchy-and-presets.test.mjs`**、**`tests/tn-dual-mode.test.mjs` **与** `tests/startup-and-layout-switch-perf.test.mjs`**）**：
   - 核验 [`src/boards.js`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/main/src/boards.js) 严格保持 `15,002 B` 与 SHA-256 `692cd2c76a688dd5af1de3c583a15ba87873b58a73914b1a9a36da198fc9fc6d`；核验 [`data/region-pack-source.json`](https://github.com/Girlsbandcry-lab/Living-Japan/blob/main/data/region-pack-source.json) 指向远端 `region-data` 清单 URL；新增 `tests/startup-and-layout-switch-perf.test.mjs`：断言单次冷启动 Worker 实例创建数严格等于 1、`createBaselineEngine` 编译次数严格等于 1、425 个收藏点首屏视口查询不触发全区串行 `canonicalResolve`、以及横竖连续切换 10 次后保活 iframe 不重载且活跃订阅数恒定不增长。
   - 实跑首都圈江东区 11 月 25 日凌晨停雨场景对比 `城市日常（默认）`、`郊野与公园`、`全部开启`、`仅按地点关联` 四档输出，验证关闭某植物平时自动带出后，挂给具体公园时仍能随该公园块正常发出，且外层 8 个二级组头干净自然、无后台条件尾缀。
   - 用「单店 → 所在商场与街圈」、「车站或大楼自身 → 内部店铺」、「市场前片区 53 项成员」三组真实数据验证：`【标题】：一句话介绍` 同行格式、上半区 `点名：介绍` ＋ 下半区 `登记分类：名字、名字` 合并格式、简介超限自动降级入下半区不丢店名，以及模拟批量注入普通连锁店简介后，`★ 收藏无简介` 店铺在分类名额与总上限裁剪中 100% 排在 `普通有简介` 之前不被顶替。
   - 验证 8 套场景预设切换、组级回车批设、暖铜色手改圆点、「成人场所」三档遮罩（锁定时 `in.adult.*` 归零、解锁原值恢复）及个人自定义方案的新建／重命名／备份导入导出闭环。
3. **三视口日夜截图与提示词前后样本归档（存入** `source` **分支** `docs/轮次交接/assets/round3/`**）**：
   - 保存同一输入下修前 vs 修后的完整提示词纯文本对照（`prompt_diff_tn_and_places.md`）；
   - 在桌面横版、`430×860` 竖版、`390×844` 手机版的日间与夜间主题下采集核心截图（压缩至单图 `<= 300 KB`）与同名 DOM 测量 JSON，确认地区页与标题「金心黑边」收藏星（日间 `#f2b83f`＋`#20170f`、夜间 `#e5a43a`＋`#d9e8f7`）与地图金星一致、横向溢出 `0 px`、局部切换与批设滚动位移 `0 px`。
4. **过往目标留痕与标准详细回执编写（只增不改）**：
   - 原封不动保留 `01_Round1_施工与验收_AI.md` 与 `02_Round2_交接与后续修正_AI.md` 历史快照；
   - 在 `source` 分支新建 `docs/轮次交接/03_Round3_<YYYYMMDD>_提示词展开与设置交互_回执.md`，严格按总规范第五章的 **6 节固定模板**逐项填齐（版本与新旧 Commit 对账表、改动文件与起止行号清单、5 张工单（`WP-FIX-01` ～ `WP-FIX-05`）逐条销账与偏离说明、修前修后段数／字数对照、`npm test` 结果与三视口截图溢出表、遗留观察项），并在第 5 节附上**首次/刷新打开耗时、首次横竖切换耗时、二次往复横竖切换耗时**的修前 vs 修后实测毫秒对比表，并在 [docs/轮次交接/README.md](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/docs/%E8%BD%AE%E6%AC%A1%E4%BA%A4%E6%8E%A5/README.md) 追加 Round 3 入口行；
   - 在 [docs/工程管理/待处理问题.md](https://github.com/Girlsbandcry-lab/Living-Japan/blob/source/docs/%E5%B7%A5%E7%A8%8B%E7%AE%A1%E7%90%86/%E5%BE%85%E5%A4%84%E7%90%86%E9%97%AE%E9%A2%98.md) 保留原题不删，将 01、02、03 标题加上 `[已解决 · vYYYYMMDD.N]` 并在各节末尾追加拍板摘要、源码链接与 Round 3 回执链接；同时将本施工单脱敏副本存入 `docs/` 并填妥下方销账表。
5. **自动同步推送 GitHub 双分支（编写并运行** `scripts/sync-release.mjs`**）**：
   - 将运行态白名单文件（`README.md`、`manifest.json`、`index.js`、`style.css`、`assets/`、`data/`、`src/`、`ui/`，统一 LF 换行，严禁带入 `docs/`、`tests/`、`scripts/` 等工程目录）快进提交推送至 `main` 分支（Commit 格式：`Living Japan vYYYYMMDD.N | 统一收藏金星、天气双模式、地点展开预设与启动横竖秒切优化`，严禁 `--force` 强推）；
   - 将生成的真实 `main` Commit SHA 回填入 Round 3 回执文档后，将完整源码、测试、截图样本与回执一并快进提交推送至 `source` 分支（本轮未改地区分片，`region-data` 分支保持不动；Releases 与 Tags 保持留空）。

Round 3 登记后台准备和首屏读取，Round 4 登记横竖切换和收藏星，Round 5 登记天气、地点名单和附近店铺。2026-11-30 五项均已销账。

| **工单编号** | **模块名称** | **修改文件与起止行号（Codex 回填）** | **新增／运行自动测试结果（Codex 回填）** | **三视口日夜截图与提示词对照路径（Codex 回填）** | **状态** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **WP-FIX-01** | 地区页、详情与地图标题收藏星 | [共享顶点](../../src/favorite-star.js) 1–11；其他逐文件行号见[Round 4 回执](../轮次交接/04_Round4_20261130_横竖切换与收藏金星_回执.md)第 2 节 | 整套 24 项通过 | [Round 4 回执](../轮次交接/04_Round4_20261130_横竖切换与收藏金星_回执.md)第 4、5 节 | 已解决 · v20261130.3 |
| **WP-FIX-02** | 天气与四季双模式独立开关与自然二级组头拼装 | [天气筛选](../../src/tn-auto-regional.js) 1–73；[原文匹配](../../src/material-library.js) 395–480；逐文件行号见[Round 5 回执](../轮次交接/05_Round5_20261130_天气地点与店铺预设_回执.md)第 2 节 | 新增天气隔离测试 5 项；五档及木场公园挂接实测通过。全套 40 项通过 | [五档与公园挂接](../轮次交接/assets/round5/weather-round4.json)、[提示词全文](../轮次交接/assets/round5/prompt_diff_tn_and_places.md)；三视口日夜图见[Round 5 回执](../轮次交接/05_Round5_20261130_天气地点与店铺预设_回执.md)第 5 节 | 已解决 · v20261130.4 |
| **WP-FIX-03** | 上下级链路控制、标题同行简介、双区浓缩名单与收藏防顶替 | [地点名单](../../src/living-area-expansion.js) 186–262；[收藏排序](../../src/peer-place-selection.js) 47–91；逐文件行号见[Round 5 回执](../轮次交接/05_Round5_20261130_天气地点与店铺预设_回执.md)第 2 节 | 新增关系与名单隔离测试 6 项；东京站 94 选 24，简介收起后市场前片区 24 个店名保留。全套 40 项通过 | [实际候选与简介配额](../轮次交接/assets/round5/hierarchy-round4.json)、[提示词全文](../轮次交接/assets/round5/prompt_diff_tn_and_places.md)；三视口日夜图见[Round 5 回执](../轮次交接/05_Round5_20261130_天气地点与店铺预设_回执.md)第 5 节 | 已解决 · v20261130.4 |
| **WP-FIX-04** | 附近店铺 8 套场景预设、成人三档开关、组批设与自定义方案存档 | [场景名额](../../src/peer-quota-profiles.js) 1–136；[场景卡与方案](../../ui/peer-quota-controls.js) 1–75；逐文件行号见[Round 5 回执](../轮次交接/05_Round5_20261130_天气地点与店铺预设_回执.md)第 2 节 | 新增场景及备份隔离测试 5 项；八套场景、成人三档、组批设与个人方案往返均通过。全套 40 项通过 | [真实酒馆设置与备份](../轮次交接/assets/round5/wp04-ui-8958.json)、[提示词全文](../轮次交接/assets/round5/prompt_diff_tn_and_places.md)；三视口日夜图见[Round 5 回执](../轮次交接/05_Round5_20261130_天气地点与店铺预设_回执.md)第 5 节 | 已解决 · v20261130.4 |
| **WP-FIX-05** | 首次（或刷新后）打开插件与横竖版保活秒切性能优化 | 后台准备 [baseline.js](../../src/baseline.js) 114–117 行、[app.js](../../src/app.js) 16、59–80 行、[bootstrap.js](../../src/bootstrap.js) 24–27、105–122、132–136、148 行、[composition-memory.js](../../src/composition-memory.js) 1–34 行、[map-place-composition.js](../../src/map-place-composition.js) 7–8 行<br>首屏读取 [worker-read-memory.js](../../src/worker-read-memory.js) 1–80 行、[catalog.js](../../src/catalog.js) 644–666、693–695、818、1072–1090、1177、1222–1300、1305–1376 行<br>版本 [manifest.json](../../manifest.json) 9 行、[README.md](../../README.md) 19 行 | [查询记忆测试](../../tests/worker-read-memory.test.mjs) 4 项、12 条断言通过。两个真实测试酒馆的地图及 28 组楼站成员，改前改后内容和顺序一致。空库各查 1,327 次，再刷新后四类查询均为 0。整套测试记录见[阶段回执](../%E8%BD%AE%E6%AC%A1%E4%BA%A4%E6%8E%A5/03_Round3_20261130_%E8%AF%BB%E5%8F%96%E4%BC%98%E5%8C%96%E9%98%B6%E6%AE%B5%E5%9B%9E%E6%89%A7.md)。 | [两宿主量测记录](../%E8%BD%AE%E6%AC%A1%E4%BA%A4%E6%8E%A5/assets/round3/read-performance.json)。从后台就绪后点开至原读取提示撤下，空库中位数 8.417 秒／8.580 秒，再刷新为 0.770 秒／0.849 秒（依次为 8964／8958）。本阶段未采集三视口日夜截图、提示词前后样本或用户亲手实测。 | **已解决 · v20261130.3**。第二部分主理人拍板免做；第四部分首次 264／289 ms，热切 19 次均 ≤25 ms。源码行号、三视口日夜截图与 24 项测试见[Round 4 回执](../轮次交接/04_Round4_20261130_横竖切换与收藏金星_回执.md)。 .4 保留选点、路线与地图轮廓。六次首切 169–275 ms，三轮热切最高 48 ms，两个活动订阅保持稳定。见[Round 5 回执](../轮次交接/05_Round5_20261130_天气地点与店铺预设_回执.md)第 5 节。 |

### Round 8 返修补记（2026-11-30）

| 事项 | 本次处理 | 验收记录 |
|---|---|---|
| WP-FIX-01 / 03 / 04 后续返修与 Phase 1 日历 | 重排各端标题与分类，楼宇随折叠成员显示标记，修正名额与日历日期；伴随首都圈资料更新。 | [第八轮回执](../轮次交接/08_Round8_20261130_全端界面与首都圈资料_回执.md) |

### Round 9 返修补记（2026-11-30）

| 事项 | 本次处理 | 验收记录 |
|---|---|---|
| 地图徽章、焦点收藏和地区工作台 | 收藏和有稿合成方形徽章，远景小点居中绘制，点选地点后可在定位键左边收藏。地区目录和详情恢复较舒适的行距、字号和按钮尺寸。 | [第九轮回执](../轮次交接/09_Round9_20261130_星章与地区工作台_回执.md) |

### Round 10 地图搜索补记（2026-11-30）

| 事项 | 交付内容 | 验收记录 |
|---|---|---|
| 搜索结果标记、当前视野与离岛 | 坐标附近显示水滴或聚合胶囊，同一查询可随当前视野重排，总览先看主体再看全境。 | [第十轮回执](../轮次交接/10_Round10_20261130_地图搜索与视野重排_回执.md) |

### Round 11 补记（2026-11-30）

| 事项 | 本轮交付 | 实测与恢复 |
|---|---|---|
| 地图、窄版顶栏、诊断与小日历 | 搜索编号随退出收起，日历按钮分开，诊断仅列本轮相关项，开关按整支归并，长列表分批，原始记录可复制或展开，试算全文整卡阅读。 | [第十一轮回执](../轮次交接/11_Round11_20261130_诊断人话与搜索残留修复_回执.md) |

### Round 12 补记（2026-11-30）

| 事项 | 验收范围 | 交付记录 |
|---|---|---|
| 窄版阅读与全域搜索 | 电脑竖版与手机的窗内布局、专属及公共词条阅读、本轮与当前关闭开关、组合检索、场景排序和搜索焦点卡 | [第十二轮回执](../轮次交接/12_Round12_20261130_窄版阅读与全域搜索_回执.md) |

### 第十三轮补记（2026-11-30）

窄版融边、纸透地图、画布标记和计数、带词返回、地点检索与气候目录的实测结果见[现有待处理问题记录](../工程管理/待处理问题.md#round-13)。
