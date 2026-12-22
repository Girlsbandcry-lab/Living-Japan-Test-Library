import { interfaceMode } from './interface-mode.js';

const step = (page, target, title, summary, text, options = {}) => ({ page, target, title, summary, text, ...options });
const editorEntry = '[data-action="browse-edit"],[data-action="browse-add"]';
const regionEntry = '#loc10List,#regionList';
const modeEntry = ['[data-mode-switch="author"]','[data-mode-cycle]'];
const modeHint = '这一项只在作者模式显示：请先点顶栏「作者」，或到「设置 → 常用设置 → 界面模式」切到作者模式。';
const selectedRegion = { fallbackTarget:regionEntry, missingHint:'先在地区清单里点选一处地点，右边就会展开它的详情和操作按钮。' };
const selectedMap = { retainPages:['map','fullmap'], fallbackTarget:'[data-map-query]', missingHint:'先在地图点一个点或搜出一处地点。全地图下如果底栏收成了一行，点开卡片就能看到完整按钮。' };
const exclusive = { authorOnly:true, fallbackTarget:['[data-exclusive-action="edit"]','[data-exclusive-action="create"]',regionEntry], missingHint:'先在地区页选中具体地点，在专属切片旁点「编辑」或新增。' };
const editing = tab => ({ authorOnly:true, open:'place:'+tab, fallbackTarget:editorEntry, missingHint:'先在地区页选中可编辑的地点点「编辑」，或点「＋新增」打开空白草稿；手头已有的草稿不会丢。' });
const reading = { open:'material-detail', fallbackTarget:['[data-material-read]','.lj-material-search input'], missingHint:'先点词条名打开详情。要进入子目录，点「下辖」旁的箭头。' };
const areaGuide=(key,hint,...prior)=>({
  key:'area-'+key,authorOnly:true,open:'weather-area',retainPages:['region','package'],
  fallbackTarget:[...prior,'.lj-area-terms [data-material-read]','[data-rg="environment"]','[data-rg="list"]','[data-weather-place] [data-weather-area]',regionEntry,'[data-go="region"]'],
  missingHint:hint,
});
const subjectSettings = { open:'material-edit', authorOnly:true, fallbackTarget:['[data-slice-return]','[data-detail-action="edit"]','[data-material-read]'], missingHint:'在词条详情点「编辑词条」。正在改某条切片时，先返回切片速览。' };
const condition = { open:'conditions', authorOnly:true, fallbackTarget:['[data-edit-slice]','[data-slice-add]','[data-detail-action="edit-slice"]','[data-detail-action="add-slice"]','[data-material-read]'], missingHint:'在详情或编辑页的切片速览里选一条点「编辑」，也可以点「＋ 新增条件切片」。' };
const narrow = ui => ui.layout !== 'desktop';

// LJ-DETAILED-GUIDE-20261204: eleven live walkthroughs with human phrasing, popover hygiene and modal-aware highlighting.
export const GUIDE_CHAPTERS = [
  {id:'interface',label:'窗口、小山雀与故事小日历'},
  {id:'map',label:'地图、四档筛选与路线'},
  {id:'locations',label:'地区、正文与收藏'},
  {id:'edit',label:'新增和编辑地点'},
  {id:'bindings',label:'地点的通用词条'},
  {id:'packages',label:'词条目录与正文'},
  {id:'conditions',label:'独立有效词、标题与适用条件'},
  {id:'places',label:'常用、读取与地点设置'},
  {id:'check',label:'诊断与提示词'},
  {id:'save',label:'作品、备份与更新'},
  {id:'tips',label:'隐藏操作与顺手捷径'},
];

const groups = {
  interface:[
    step('map','#living-japan-open',"雪见团子小山雀 · 打开面板与双击秒睡",
      "聊天旁这只小山雀就是总入口：单击打开面板，双击直接暂停或恢复提示注入。",
      "打开面板不会碰你聊天框里写了一半的草稿。看小山雀睁眼还是闭眼打盹，就能一眼确认这轮会不会自动注入背景资料。",
      {surface:'host'}),
    step('map','#living-japan-open',"拖动小山雀与贴四边自动藏头",
      "觉得小山雀挡着字或发送键？按住它拖到屏幕任意一边松手就行。",
      "它会记住你放的位置。靠在屏幕边缘闲置约一秒后，它会自动缩进去只露半个脑袋；鼠标移过去或轻点一下探头就能唤出来。",
      {surface:'host'}),
    step('map','#living-japan-floating-menu',"右键或长按小山雀 · 秒开快捷开关",
      "电脑上右键点小山雀，手机上长按半秒，不用开大面板就能调核心开关。",
      "这里能秒切总开关、五档外围提示词强度（背景／简写／标准／细写／引导）、周边倾向场景方案以及四类附加资料通道，点完立即生效保存。",
      {surface:'host',open:'quick-menu',fallbackTarget:'#living-japan-open'}),
    step('map','[data-quick-controls-toggle],[data-action="master-toggle"],.auto-scan7,#autoScanToggle',"顶栏的提示注入与档位菜单",
      "横版顶栏左边点「注入」开关总闸、右边点档位开菜单；竖版和手机单击单字胶囊开菜单，双击胶囊直接切总闸。",
      "弹出的面板快捷菜单里，如果「周边倾向」旁亮起一颗暖铜色小圆点，说明你在当前场景下手动微调过某几类店铺的配额。哪怕暂停了自动注入，地图上的「＋追加」也照样能用。"),
    step('map','.nav7,.top .nav',"顶栏五个主页面各管一摊事",
      "点顶栏切换工作区，正在看的那一页会高亮。",
      "「地图」找方位、筛有稿店、算路程；「地区」顺着省市区和商场楼层翻店铺、改地点稿；「词条」管多处共用的时令与环境库；「诊断」查这轮到底喂了什么给 AI；右边齿轮进「设置」。"),
    step('map',["[data-mode-switch=\"author\"]","[data-mode-cycle]"],"顶栏秒切「用户／作者」模式",
      "平时跑剧情用「用户」最清爽；想自己建店、改描写或挂词条时，点一下切成「作者」。",
      "横版并排显示两个按钮，竖版和手机点当前模式名来回切。切换只藏起或展开编辑按钮，你写过的个人改稿、自建地点和词条一直都在生效。",
      {key:'top-mode'}),
    step('map','[data-story-peek-toggle]',"顶栏「故事小日历」",
      "不用翻去诊断页，点一下日历就能看清当前故事的日期、时刻、天气和近期活动。",
      "日历格子底下带四色圆点（年中行事、节庆活动、本地点活动）和节前虚线预告圈。点地点名字还能直接跳回地图定位。"),
    step('map',['[data-cal-return]','.lj-cal-controls','[data-cal-clock]'],"小日历沙盘试戏 · 拨时刻、换天气与退回实况",
      "想偷看半夜或下雨天这家店会多出什么描写？直接在小日历里改时刻或换 15 种天气试试。",
      "支持点选预设时段，也能在时刻框精确填到分钟（如 23:15）。一动时间或天气就会进入沙盘试算，顶栏亮起「沙盘预览中 · 退回实况」，点一下立刻归位，绝不改动真实聊天。",
      {open:'story-peek',fallbackTarget:'[data-story-peek-toggle]',missingHint:'先点开顶栏的「故事小日历」。'}),
    step('map','[data-story-peek-action="refresh"]',"小日历 · ↻ 试算当前聊天",
      "在酒馆输入框里刚敲了一句新草稿还没发，点这里就能先算一把看看效果。",
      "输入框有字就按草稿算，空着就按已发出的最新聊天算。上一轮真正发给 AI 的历史记录稳稳留着，不会被试算冲掉。",
      {open:'story-peek',fallbackTarget:'[data-story-peek-toggle]',missingHint:'先点开顶栏的「故事小日历」。'}),
    step('map',"[data-story-peek-action=\"diagnostic\"]","小日历 · 去诊断详查 ›",
      "想看这轮试算具体挑中了哪几篇正文、或者哪条为什么没中，点这里直达诊断页。",
      "如果你刚在小日历里拨过时间或天气，跳过去会自动停在「日历沙盘试算」账本上，方便逐行查全文。",
      {open:'story-peek',fallbackTarget:'[data-story-peek-toggle]',missingHint:'先点开顶栏的「故事小日历」。'}),
    step('map','.top7,.top',"按住顶栏空白处拖动窗口",
      "电脑端觉得面板挡住酒馆正文时，按住顶栏空白处就能整窗拖走。",
      "横版和竖版各自独立记住你摆的位置，下次再开还在老地方。",
      {when:ui=>ui.layout!=='mobile'}),
    step('map','[data-resize-edge]',"拖窗口边缘改大小 · 双击一秒复原",
      "字挤或想拉宽视野时，拖窗口右边、底边或右下角；拉歪了双击边缘直接恢复默认尺寸。",
      "竖版窗口拉得很窄时会自动收起横竖切换和锁定图标给内容让路，往右拉宽就回来了。手机端自动贴合屏幕并给底部聊天框留空。",
      {key:'window-resize',surface:'host',when:ui=>ui.layout!=='mobile'}),
    step('map',['#lockButton','.tools7 button[title^="锁定界面"]','.tools7 button[title^="解锁界面"]'],"锁定界面／解锁界面",
      "想边在酒馆打字边看着地图，就把锁扣上；想点窗外空白处自动收起面板，就解开锁。",
      "锁定只防误触关窗，不影响你拖动面板位置或调大小。",
      {when:ui=>ui.layout!=='mobile' && globalThis.document?.body?.dataset.windowLayout!=='mobile'}),
    step('map',['#themeButton','.tools7 button[title^="切换明暗"]'],"日间／夜间配色一键换",
      "晚上看白底刺眼时，点一下太阳月亮图标就能切深色模式。",
      "想让面板跟着电脑或手机系统自动变昼夜，去「设置 → 常用设置 → 界面主题」选「跟随系统」即可。"),
    step('settings','[data-settings-common="layout"]',"横版／竖版／手机版自由切",
      "宽屏左图右文用横版，想贴在聊天框一侧当窄条挂件用竖版，小屏触控用手机版。",
      "切换布局时正在写的地点草稿会原样跟着走；词条或设置里有未保存改动时也会先温和提醒你。",
      {tab:'common'}),
    step('map',['[data-window-close]','.tools7 [title="关闭"]'],"右上角 × 关面板回聊天",
      "查完地点点 × 收起面板即可，后台注入仍按你设好的开关照常工作。",
      "万一手头还有没点保存的改稿，关窗前会弹窗问你保存还是放弃，不怕误关白写。以后点一下小山雀随时再开。"),
  ],
  map:[
    step('map','[data-map-query]',"搜店名、中文别名或场所类别",
      "知道名字、俗称，或者想泛搜「书店」「神社」「拉面」时，直接往地图搜索框里敲。",
      "光在地图里搜出来看并不会偷改你的聊天内容；真想让 AI 用上某家店，点「＋追加」或在聊天里写进店名就行。",
      selectedMap),
    step('map','[data-map-region]',"地区下拉框 · 先圈定都县范围",
      "搜连锁店或重名车站结果太多时，先在下拉框里框死东京都、神奈川县等范围。",
      "载入了多图幅本地地图作品时，这里用来切图幅。如果提示还没装地图包，去「设置 → 资料与管理 → 地区资料包」下载启用即可。",
      selectedMap),
    step('map','[data-lj-map="search-category"]',"结果顶部的「分类／名称」切换条",
      "输入像「公园」「咖啡」这类词时，顶部会冒出分类快筛条，左右滑就能挑细分门类。",
      "点具体类别只看归入该门类的地点；想切回按字面名字和别名模糊搜，点旁边的「名称」就行。",
      {...selectedMap,missingHint:'先在地图搜索框输入一个类别词（比如「公园」或「咖啡」），结果区顶端就会出现这条切换栏。'}),
    step('map','.lj-search-pages [data-page-menu],[data-lj-map="search-fit"]',"搜索翻页与「总」总览本页",
      "结果不止一页时可翻页或点页码直跳；点右边的「总」，镜头会自动缩放到看全这一页所有点。",
      "列表每行开头的数字编号和地图画布上的号码圆点是一一对应的，对照看方位特别快。",
      {fallbackTarget:'[data-map-query]',missingHint:'先在地图搜一个结果较多的词（比如「车站」），翻页条和「总」就会显示出来。'}),
    step('map','[data-lj-map="search-choose"],[data-lj-map="search-read"]',"定位地点与 2.5 秒再点开卡",
      "点地名定位。不挪动地图，2.5 秒内再点同一地名，就能打开地点卡。",
      "行尾的数字能展开下辖地点。横版点「文」直接读这一处的正文和词条，返回后接着看搜索结果。",
      {fallbackTarget:'[data-map-query]'}),
    step('map',"[data-lj-map=\"exit-search\"]","退出搜索回到地点卡片",
      "搜完想收起结果列表、专心看刚选中的店铺详情时，点搜索区的退出键。",
      "退出搜索只收起列表，刚才选中的地点和设了一半的起终点路线都稳稳留着。",
      {...selectedMap,missingHint:'先在地图搜索框输入任意关键词，搜索结果区右上角就会出现退出键。'}),
    step('map','[data-map-mode],[data-lj-map="zoom-in"]',"首都圈地图四档与 15 级缩放",
      "首都圈按找景习惯分成四档：电车档看铁道换乘，舞台档挑街区公园大场馆，选材档找名店与特色去处，全览档逐街逐楼看全貌。",
      "右边加减号管 15 级无级缩放（最高能放大到楼内导览级），圆靶心按钮只把镜头复原，不会清掉你选中的店。窄屏四档收起时点一下当前档名就能展开。"),
    step('map','[data-lj-map="reading-filter"]',"「有稿」筛选 · 一键筛掉纯背景空点",
      "几十万个点看花眼时，点亮「有稿」，没写独立正文和专属词条的点会立刻变淡退后。",
      "判定很实在：只有真写了常驻独立正文或点位专属条件词条才算「有稿」；光挂了公共同类参考词条、或者只点了收藏星但没独写描写的点也会诚实淡化，帮你一眼锁定精修舞台。"),
    step('map',['[data-lj-map="previous-view"]','[data-lj-map="fit"]'],"↶ 回上一视野 · 跳远了连退 5 步",
      "搜了远处的店或点了上级路径镜头飞走后，点冒出来的「↶ 回上一视野」就能退回刚才盯着的街区。",
      "最多帮你记住最近 5 步镜头位置，逛商业街挑店来回比对时不用重新手拖找路。",
      {fallbackTarget:'[data-lj-map="fit"]',missingHint:'先在地图搜点或点路径跳转一次视野，「↶ 回上一视野」按钮就会自动浮现。'}),
    step('map',ui => ({ desktop:'[data-lj-map="full"]', portrait:'#brandButton', mobile:'#brandButton' })[ui.layout],"全地图大视野与一键返回",
      "想把侧栏收起来敞开看整片城区，横版点顶栏「全地图」，竖版和手机点左上角「大」。",
      "全地图下搜索、四个常用点、路线估算和左下角地点目录一个不少；看够了在原位置点「退出全图」或左上角「返」就回来了。",
      {retainPages:['map','fullmap']}),
    step('map','[data-lj-map="append"],[data-map-title]',"「＋追加」或双击标题送入聊天框",
      "点「＋追加」，或者直接双击地点大标题／地图圆点，就能把带行政归属的准确地名塞进酒馆输入框。",
      "首都圈追加会自动按「区市＋上级楼宇＋店名」排好防重名；你自己手写剧情时，区名放在店名前面或后面都能认。若连按追加或同句写了多处地点，系统按单焦点规则只激活最后那一处。",
      {fallbackTarget:'[data-map-query]'}),
    step('map','[data-lj-map="read"]',"查看正文／＋撰写正文",
      "想动笔前先看看这家店里有什么陈设，点「查看正文」（按钮上直接标着字数和词条数）。",
      "阅读器里会把常驻正文、专属条件词条和关联的公共类型词条顺着排出来给你通读；如果三样都还没写，作者模式下点它能直接开写。",
      {...selectedMap,key:'read-body'}),
    step('map','[data-lj-map="locate-region"]',"去地区查看／去地区管理",
      "想查这处地点的上下级家谱、点星收藏、雪藏隐藏或进编辑器大改，点它直达地区页对应位置。",
      "跳转过去会自动替你翻开所在行政区并选中这家店，省得自己再去目录树里一层层翻找。",
      selectedMap),
    step('map',['#placeDock [data-lj-map="details"]','#mapCompact7 [data-lj-map="details"]','[data-lj-map="close-related"]'],"全地图的楼内与周边目录抽屉",
      "在全地图选中车站或大商场后，点卡片上的目录数量展开里面有哪些店铺；同一个坐标叠了好几家店时也能点「·N处」挑具体门店。",
      "横版目录浮在左下角；竖版或手机展开目录时底卡会自动缩成窄条让出视野，点右上角 × 即可收起。",
      selectedMap),
    step('map',["[data-related-action=\"peers\"]","[data-related-action=\"own\"]",".lj-related-toolbar"],"关联地点 · 切换看「下辖」与「附近」",
      "「下辖」是这栋楼或这片街区肚子里装的店；「附近」是同一个上级底下跟它并排开的邻居。",
      "比如选中商场里的书店，「附近」列同商场的咖啡馆和杂货店；选中整座商场，「下辖」列商场各层的全部商户。超过 24 处会自动分页。",
      {...selectedMap,missingHint:'先在地图选中一处有上下级或邻店的地点，卡片下方（全地图先点目录）就会显示关联名单。'}),
    step('map',["[data-related-action=\"children\"]","[data-related-action=\"back\"]",".lj-related-page-list [data-related-action=\"choose\"]"],"关联名单里继续往里钻或就地＋追加",
      "看到某栋分馆右边带下辖数字，点数字能继续往楼里钻；点「返回」退回上一层，点行尾「＋追加」直接把店名送进聊天框。",
      "点行尾追加时目录不会关掉，方便你在逛街剧情里顺手挑两处备选店名。",
      {...selectedMap,missingHint:'先选中包含多层设施的地点并展开关联目录。'}),
    step('map','[data-lj-map="origin"],[data-lj-map="destination"]',"设起点与设终点 · 算两地移动耗时",
      "想写角色从车站去书店要走多久，先选车站点「设为起点」，再选书店点「设为终点」。",
      "搜索结果行上也能直接设起终点，连同一座大车站或商场内部的店铺之间也能估算楼内步行耗时。",
      {fallbackTarget:'[data-map-query]'}),
    step('map','[data-lj-map="travel"],[data-lj-map="depart"]',"四类出行方式与「出发」写入路线",
      "起终点齐了以后，切公共交通、驾车、步行或自行车看耗时，点「出发」就能把路线参考塞进聊天输入框。",
      "追加进聊天框的路线信息附带交通注释标记，你发出前还能随便润色字句。",
      selectedMap),
    step('map','[data-lj-map="swap-route"]',"⇄ 一键对调起点和终点",
      "逛完要写返程回刚才出发的地方？点一下双向箭头就能把起终点掉个头重算耗时。",
      "只设了一头时按钮会先置灰，两端都设好就能随时互换。",
      {...selectedMap,missingHint:'先设好起点和终点，路线栏中间的互换按钮即可点用。'}),
    step('map','[data-lj-map="clear-route"]:not(.lj-side-route-clear)',"清空路线端点",
      "这段路跑完了点「清空」，只擦掉起终点虚线和计时，你正看着的店铺卡片和搜索词原样不动。",
      "普通地图和全地图的路线条上都能随手清空。",
      {...selectedMap,missingHint:'设过至少一个起点或终点后，「清空」按钮就会出现。'}),
    step('map','[data-lj-map="favorite"][data-map-favorite]',"地图边缘的四个常用位置槽",
      "把主角的家、学校、打工店或常去的枢纽站绑进这四个槽，平时一按直接瞬移过去。",
      "小窍门：如果某个槽还是空的，先在地图选中你想存的地点，直接点一下空槽就能当场存进去！这里的 4 个快捷跳点和地区页影响周边推荐顺位的 ★ 星标收藏互不干扰。",
      selectedMap),
    step('map','[data-map-history] [data-lj-map="history"]',"最近看过的四个地点",
      "刚关掉搜索发现还想回前一家店看看？点搜索框附近的最近记录就能找回来。",
      "最多自动留最近点选过的 4 处（光点小图钉偷瞄一眼不算选中），竖版和手机退出搜索后就挂在搜索框正下方。",
      {...selectedMap,missingHint:'先在地图上点选过一处地点，最近记录条就会亮出来。'}),
    step('map','.lj-map-splitter',"竖版与手机的双线分隔条 · 双击恢复比例",
      "窄屏觉得上面地图太小或下面文字太挤时，按住中间这条双线上下拖；拖乱了双击它一秒恢复默认比例。",
      "电脑竖版和手机版会各自记住你调好的上下高度比例。",
      {key:'divider',when:narrow,fallbackTarget:'#mainPlaceDetail',missingHint:'如果正开着无边全地图，先点左上角「返」退回普通地图就能看到中间的双线分隔条。'}),
    step('map',"[data-lj-map=\"edit-rail-lines\"]","路线栏 · 电车线编辑器（作者）",
      "作者模式下点「电车线」，这里可以续编草稿，查看和编辑自建、内置线路。",
      "删除自建线路保留车站。恢复内置只撤销本线路的个人修改。",
      {...selectedMap,authorOnly:true,key:'rail-editor',missingHint:'切到作者模式并在支持轨道交通的日本地图板块查看路线栏即可找到。'}),
    step('map',["[data-rail-line]","[data-rail-action=\"new\"]","[data-rail-query]"],"电车线 · 挑现有线路或新建加站",
      "选已有线路或新建。输入站名、五位地点编号来加站，也可以点「地图建站」，在地图上选择位置并保存车站。",
      "上下箭头调整站序，按站序自动连线。用「画走向」依次点出两站间的转弯处。",
      {...selectedMap,open:'rail-editor',authorOnly:true,key:'rail-select',fallbackTarget:'[data-lj-map="edit-rail-lines"]',missingHint:'先在地图路线栏点开「电车线」。'}),
    step('map',["[data-rail-minutes]","[data-rail-action=\"up\"]","[data-rail-action=\"save\"]"],"电车线 · 排站序、填站间分钟数与保存",
      "分钟数可留空，也可手填。还没做完就点「存草稿」，正式保存后才能按新线路算路。",
      "清空站名筛选后可以调整站序。点「看全线」预览，保存后也能直接看图。",
      {...selectedMap,open:'rail-editor',authorOnly:true,key:'rail-save',fallbackTarget:['[data-rail-line]','[data-lj-map="edit-rail-lines"]'],missingHint:'打开「电车线」选一条线路后即可看到站序和分钟数输入框。'}),
  ],
  locations:[
    step('region',["#openRegionDrawer","#loc10AdminHead"],"行政结构树 · 顺着都县市区找地方",
      "横版左边常驻行政树，竖版和手机点左上角「行政结构」拉出抽屉，顺着都县一路点到区市。",
      "展开太多层看着乱时，点树头的「收起全部」一秒叠整齐。",
      {key:'admin-tree',fallbackTarget:regionEntry,missingHint:'若正开着全屏地点编辑页，先保存或取消回到地区清单即可看到行政结构。'}),
    step('region','#loc10Search,#regionSearch',"在当前地区搜索",
      "输入店名、别名或地点类型，在当前地区及它的下辖地点里查找。", "点进地点后，可回到搜索结果、回原目录，或留在这里。"),
    step('region','[data-region-filter]',"筛选和排列地点",
      "点「全部」可筛选有正文的、仅有一句话的、自建与修改过的或未分类的地点。", "浏览时可在热度和音序之间切换，收藏会排在前面。",
      {fallbackTarget:regionEntry,missingHint:'回到地区清单，在路径旁选筛选条件。'}),
    step('region',regionEntry,"清单行的三件套：选中、查看正文与下辖钻取",
      "点名字选中看右侧详情；点「查看」直接读正文；右边带拐角箭头的数字按钮代表里面还装着几处「下辖」子地点，点它往楼里钻。",
      "比如百货大楼自己的正文写整栋建筑外观与中庭，点它的下辖数字才能看到楼里入驻的一家家餐厅和书店。"),
    step('region','#regionCrumb,#loc10ListHead,.lj-detail-path',"顶部归属路径条 · 点哪层回哪层",
      "钻进站内商场或地下街深处后，点上方的真实空间归属路径就能逐级退回整栋楼、所在片区或行政区。",
      "窄屏位置紧时会把长路径智能缩略显示，点进去详情照样保留完整全称。"),
    step('region','.lj-detail-path,'+regionEntry,"地名怎么写才会被准确认出来？",
      "普通店铺需要「店名＋所属行政区」配对才算数——同一句里区名放店名前面或后面都认，或者靠回看的 AI 回复提供区名也行。",
      "碰到不同城市都有「中央区」「南区」这种重名区，顺手多带一句市名或都县名（比如埼玉市中央区）就稳了。"),
    step('region',editorEntry,"单焦点覆盖铁律与四类名称识别",
      "同一轮聊天（或连点几次＋追加）出现多处有效地点时，系统只激活最后那一处主舞台，前面的在诊断里记为让位，防止两处室内描写串景。",
      "识别时完整长名优先于短词，简繁日同源汉字自动互通；已知著名别名和额外激活名都能触发，唯独「原名留档」仅供你自己查考、不参与搜索也不触发注入。"),
    step('region',['[data-browse-detail] [data-action="browse-favorite"]','[data-action="browse-favorite"]'],"☆ 收藏／★ 已收藏 · 周边推荐优先留位",
      "常去的店点亮实心金星后，不仅在地图和列表里一眼认出，系统凑「附近场所」或「下辖场所」名单时也会优先排上你的收藏。",
      "注意名额上限依然归你在「地点设置」里定的配额管：如果某类配额设成了 0，哪怕收藏了也不会硬塞进提示词。",
      {...selectedRegion,key:'stars'}),
    step('region','[data-action="browse-hidden"]',"隐藏地点／恢复显示",
      "内置里某家现实店铺跟你的架空剧情冲突？点「隐藏」就能把它从地图画布和自动注入里双双请出去。",
      "隐藏不会连坐它下辖的子地点，也不会弄丢文字；哪天又想用了，回地区目录点一下就能恢复。",
      {fallbackTarget:regionEntry}),
    step('region','[data-action="browse-map"]',"去地图定位",
      "在地区目录翻到一家感兴趣的店，点「去地图定位」就能切回地图看它具体在哪条街、离哪个车站近。",
      "极少数纯概念或未绑坐标的条目按钮会置灰，不影响正常阅读和改写它的正文。",
      selectedRegion),
    step('region','[data-action="browse-sync-map"]',"定位到此 · 把地区目录拉到地图刚选的点",
      "刚在地图上点中一家店，切来地区页发现目录还停在别的区？点提示条上的「定位到此」一秒对齐过来。",
      "想在地图挑店、来地区页集中改稿或管专属词条时特别省时间。",
      selectedRegion),
    step('region','[data-action="browse-admin-switch"]',"行政区总开关 · 一键停用整区的地点正文",
      "在左侧行政结构点进某个区，可以在区详情里把这整个区的具名地点独立正文和专属词条暂时总关掉。",
      "关掉期间你写过的改稿和收藏全保留；只想关某一家店或某一条夜场描写时，用单点隐藏或单条开关更精细。",
      {fallbackTarget:['#openRegionDrawer','#loc10AdminHead'],missingHint:'先在「行政结构」里点选一个具体行政区，右侧区详情里就会显示这个开关。'}),
    step('region','[data-action="browse-edit"]',"编辑地点（作者）",
      "想改一家现有店铺的名字、分类、上级楼宇、挂接词条或常驻正文，点「编辑」打开三合一草稿。",
      "如果只是想读正文或点颗收藏星，不用进编辑，在详情页直接点就行。",
      {...selectedRegion,key:'edit-place',authorOnly:true}),
    step('region','[data-action="browse-add"]',"＋新增地点（作者）",
      "内置地图没收进你自创的侦探事务所、秘密基地或同人小店？在对应区或大楼目录里点「＋新增」亲手建一个。",
      "在某栋商场目录下点新增时，会贴心地默认拿这座商场当直接上级，再去地图扎个坐标点就齐活了。",
      {...selectedRegion,authorOnly:true}),
    step('region',['[data-action="browse-edit-prose"]','[data-browse-detail] [data-action="browse-compare-orig"]'],"常驻正文 · 原地编辑与对照内置底稿",
      "在详情页就能直接改写这家店的常驻描写；改完想看看官方原版怎么写的，点「对照原文」随时来回比对。",
      "对照原文只是切一下眼前看到的画面，不会覆盖你存好的个人改稿。",
      {...selectedRegion,authorOnly:true}),
    step('region','[data-action="browse-new"]',"＋空位 · 给同一家店多备一版常驻正文",
      "同一家店想备两套不同侧重的常驻环境稿，点「＋空位」就能在不重复造地图点的情况下多开一个正文槽。",
      "如果是只在雨夜、周末或特定节日才出现的描写，别用空位，往下滑用「点位专属条件词条」更合适。",
      {...selectedRegion,authorOnly:true,missingHint:'选中已有常驻正文且可编辑的具体地点后，常驻正文卡片上会显示「＋空位」。'}),
    step('region','[data-exclusive-section]',"点位专属条件词条",
      "专门存放「只在这家店＋满足特定时间／星期／日期／天气／关键词时」才额外追加进提示词的独家场景。",
      "比如居酒屋白天的常驻正文写店堂陈设，再加一条周五周六 22:00–02:00 的深夜打烊专属词条，平时不出来，踩中周末深夜自动叠加上去。",
      {...selectedRegion,missingHint:'在地区页选中具体地点后往下滑，即可看到「点位专属条件词条」区块。'}),
    step('region',['[data-exclusive-action="edit"]','[data-exclusive-action="create"]'],"＋新增／编辑专属条件词条（作者）",
      "给店铺添写夜场、定休日、季节限定摊位或店庆活动时，点这里打开条件与正文弹窗。",
      "官方自带的专属词条你也随便改；哪天想退回官方底稿，弹窗左下角有「恢复自带默认」兜底。",
      {...exclusive}),
    step('region','[data-weather-place] [data-weather-area]',"天气与环境 · 查看词条",
      "选中要调整的地区，点「查看词条」。路径末尾是这次要改的地方。",
      "「含下辖」会传给沿用本层的下辖。下辖已单独设置的那一项，按它自己的来。",
      {...selectedRegion,key:'weather-area',authorOnly:true,missingHint:'先点地区清单中的区、市或街区，在详情里找到「天气与环境」。'}),
    step('region',['[data-rg="list"]','.lj-rg-entry[data-rg="open"]'],"多处共用一份环境",
      "点「地区组合」，选一组，看看勾了哪些地区。已经建好组合的，直接用原来的成员。",
      "同一处可以加入多组。如果这组已经调整过环境，保存新增成员时，这些调整也会用到新成员。",
      {key:'environment-members',authorOnly:true}),
    step('region','[data-rg="environment"]',"给这一组调整环境",
      "点「调整环境」，核对顶上的组名。只改有差别的几条，其余继续沿用。",
      "同一处只能由一方屏蔽、改用或接管环境。有冲突时看提示里的成员和来源。只借稿追加可以共用。",
      {key:'environment-group',authorOnly:true,fallbackTarget:['[data-rg="list"]','.lj-rg-entry[data-rg="open"]'],missingHint:'在「地区组合」选好一组。正在编辑成员时先保存或取消。'}),
  ],
  edit:[
    step('region','.lj-place-editor nav',"「点位资料／正文与切片／通用词条」三页共用草稿",
      "编辑地点时这三页随便来回切，写了一半的字和刚勾的词条全都在同一份草稿里攒着，最后点一次保存就行。",
      "比如写正文时突然想起还没把店铺挂进商场名下，切回「点位资料」选好上级再翻回来，正文一字不差。",
      editing('data')),
    step('region','[data-place-field="name"]',"显示名称",
      "地图画布、搜索列表和提示词标题里正式露脸的店名就填在这儿。",
      "改掉内置地点的显示名后，它原本内置的著名中文别名依然能帮你在聊天里认出这家店。",
      editing('data')),
    step('region','.lj-place-type-trigger,[data-place-type]',"主要类型 · 决定图标、同类参考与配额归属",
      "点开类型抽屉，支持跨大类、中类和 564 个三级细分门类直接搜词定位（比如搜「书店」「跨河桥」）。",
      "主要类型同时管三件事：地图画什么图标、默认配哪篇「同类参考」公共背景、以及算周边配额时归入哪一类。",
      editing('data')),
    step('region','[data-place-field="originalName"],[data-place-field="fullNames"]',"原名留档 vs 额外完整激活名",
      "日文招牌原名填进「原名」纯粹留给你自己核对考据，不参与搜索也不会在聊天里误触发；想让某个简称或昵称在聊天里生效，每行一个填进「额外完整名称」。",
      "额外完整名称会跟显示名、内置著名别名叠加生效，角色习惯叫「老木窗」也能稳稳认出这家店。",
      editing('data')),
    step('region','[data-place-edit="parent-choice"]',"选择直接上级 · 搭起楼宇与片区嵌套",
      "点「选上级」或「换上级」，搜出店铺所在的百货商场、车站大楼或商店街，设为「直接上级」。",
      "绑好空间上级后，不仅地区目录树和地图楼内抽屉按真实楼层收纳，写作命中店铺时还能顺着往上参考最近两层空间上级的公共环境设定。",
      editing('data')),
    step('region','[data-place-edit="pick"]',"地图落点 · 去地图画布亲手扎针",
      "自建新地点（或允许挪位置的点）点「选点」，就能直接跳去地图画布放大街口精准落针。",
      "内置官方坐标锁定的真实地标此按钮会停用，防止不小心把新宿站拖到东京湾里去。",
      {...editing('data'),open:'pick'}),
    step('map','[data-lj-map="pick-confirm"],[data-lj-map="pick-cancel"]',"选点模式 · 确认位置／取消选点",
      "在地图点一下放好临时针后，按「确认此位置」把经纬度带回草稿；改主意了点「取消选点」原样返回。",
      "确认位置只是填进草稿框，回到编辑页记得再点「保存并返回」才算正式落盘。",
      {retainPages:['region','map'],fallbackTarget:'[data-place-edit="pick"],'+editorEntry}),
    step('region','[data-place-field="summary"],[data-place-body]',"一句话介绍与常驻正文分工明确",
      "「一句话介绍」精炼交代门面特色，给地图小卡片和周边名录用；「常驻正文」写进店后的具体空间细节，人物真到现场时整段提供给 AI。",
      "如果你故意把某家内置店的常驻正文删空并保存，空白也会作为你的个人版本生效（相当于清空它的常驻描写）。",
      editing('text')),
    step('region','[data-place-edit="save"],[data-place-edit="cancel"]',"保存地点与未存草稿保护",
      "点「保存」或按 Ctrl+S（Mac 用 Cmd+S）会存下三页改动，留在当前页继续写。点「保存并返回」会回到详情。",
      "刚勾选的通用词条也会一起保存。有未存改动时点「返回」，可以选择保存、放弃或继续编辑。",
      editing('data')),
    step('region','[data-place-state],[data-place-edit="restore-all"]',"单栏还原与整处恢复内置资料",
      "改完后悔了？既可以只还原名字或上级某一栏而保住自己写的正文，也能点「恢复内置资料」整处退回官方底稿。",
      "点恢复会先把官方原值填回草稿给你过目，你再点一次保存才正式生效；收藏星和隐藏状态不会被顺手冲掉。",
      editing('data')),
  ],
  bindings:[
    step('region','[data-place-edit="tab"][data-tab="bindings"],.lj-material-toolbar',"查看这家店身上挂了哪些通用词条",
      "打开地点编辑的「通用词条」，所有跟着这家店跑的共用环境词条和各自开停状态一目了然。",
      "每行都标明了所属分类路径，就算挂了两条同名细分词条也分得清谁是谁。",
      editing('bindings')),
    step('region','[data-pm-action="toggle"],[data-pm-action="remove"]',"「暂停」和「移除」差在哪？",
      "最近几章暂时不想在这家店带出某条描写就点「暂停」，以后随时一键恢复；彻底不想让它俩关联了再点「移除」。",
      "不管暂停还是移除，都只改当前这家店的挂接单子，词条库里的原文和其他挂了它的店铺丝毫不受影响。",
      {...editing('bindings'),fallbackTarget:'.lj-material-toolbar,'+editorEntry}),
    step('region','[data-pm-action="add"],.lj-material-layer-grid,[data-pm-query]',"点「＋挂接词条」去公共库挑素材",
      "打开词条选择器后，既能直接搜关键词，也能钻进四大分类或底部的通用类型词条库慢慢挑。",
      "挑词条期间外面的地点草稿稳稳替你留着，选完点「完成选择」回到草稿再统一保存地点。",
      {...editing('bindings'),open:'bindings-add'}),
    step('region','.lj-material-layer-grid,.lj-material-type-entry',"四大背景目录与可复用的类型词条",
      "先选天气与环境、节庆与活动、场馆与店铺或街区与户外，再勾选要挂给地点的分类。",
      "比如一家带书架的复合咖啡馆，主类型选了精品咖啡馆，还能在这里额外把小型书店的通用陈设词条挂上来混搭使用。",
      {...editing('bindings'),open:'bindings-add'}),
    step('region','[data-pm-choice],[data-pm-action="children"]',"左边勾选本项 vs 右边数字钻进下级",
      "左边复选框只勾当前这一项本身，右边带拐角箭头的数字按钮用来钻进子目录挑更细的词条。",
      "注意：勾父分类不会把底下几十条子词条一股脑全绑上来，想挑哪条具体雨景或设施，点数字钻进去勾对应那一条最准。",
      {authorOnly:true,fallbackTarget:'.lj-material-layer-grid',missingHint:'在地点编辑的「通用词条」点「＋挂接词条」，进入任一大类就能看到词条行。'}),
    step('region','[data-pm-query],[data-pm-action="pending"]',"跨分类搜索与「已勾选」暂存篮",
      "先在户外类勾了一条，又想去店铺类搜另一条？放心换词翻页，刚勾上的全在「已勾选」篮子里攒着呢。",
      "点开「已勾选」能集中检查这趟挑了哪几篇，不想要的当场取消勾选即可。",
      {...editing('bindings'),open:'bindings-add'}),
    step('region','[data-pm-action="complete"]',"点「完成选择」装回店铺草稿",
      "挑齐以后点「完成选择」，这批新词条就会并入地点的通用词条列表，接着记得点「保存并返回」落盘。",
      "以前早就挂好的词条和原本设为暂停的项都会保持原状态不变。",
      {authorOnly:true,fallbackTarget:'[data-pm-action="pending"],.lj-material-toolbar',missingHint:'在「＋挂接词条」里勾一项，底部就会亮起「完成选择」。'}),
    step('region','[data-pm-action="preview"]',"挂之前先点「预览」读读原文",
      "拿不准标题底下具体写了哪些细节？点行尾「预览」就能把各地域或天气版本翻出来通读一遍。",
      "预览不挑当前聊天是什么天气，大晴天也能把暴雨版、积雪版全翻出来看个明白。",
      {authorOnly:true,fallbackTarget:'.lj-material-toolbar',missingHint:'在「通用词条」列表或选择器里找任意一条点「预览」。'}),
    step('region','[data-pm-action="edit-material"]',"点「编辑 ↗」直跳词条库改稿，改完一键回草稿",
      "预览时想改共用词条，点「编辑 ↗」就能打开词条编辑页。",
      "提醒一句：改共用词条会让所有挂了它的地点一起用上新文字；存好后点顶栏暖金色的「← 返回地点编辑」就能毫发无损回到刚才的店铺草稿。",
      {authorOnly:true,fallbackTarget:'[data-pm-action="preview"]',open:'binding-preview',missingHint:'先在「通用词条」点开某条的「预览」，预览区右上角就有「编辑 ↗」。'}),
    step('region',"[data-bulk-action=\"start\"]","地区清单 · 批量给多家店挂／卸词条（作者）",
      "想给同一条商业街的十家店一口气挂上同一条祭典装饰词条？不用挨个进编辑页，在地区列表点「批量选词条」就行。",
      "作者模式下只要当前列表里有可编辑的地点，工具栏就会亮出这个省力入口。",
      {...selectedRegion,key:'bulk-place',authorOnly:true,missingHint:'切到作者模式，在地区页点进任意有具体店铺的区或商场即可看到「批量选词条」。'}),
    step('region',["[data-bulk-action=\"review\"]","[data-bulk-action=\"point\"]"],"批量选词条 · 第一步先圈定哪些店",
      "逐家打勾或点「全选本页」，选准这批目标店铺后再点「选词条」。",
      "点开「已选」还能复核一遍名单剔除误勾的店，这步还没真改任何数据。",
      {...selectedRegion,authorOnly:true,fallbackTarget:'[data-bulk-action="start"]',missingHint:'先点地区清单工具栏上的「批量选词条」。'}),
    step('region',["[data-bp-action=\"mode-add\"]","[data-bp-action=\"mode-remove\"]","[data-bp-action=\"confirm\"]"],"批量选词条 · 选添加或移除，看清变更单再确认",
      "弹窗里既能批量「添加词条」也能批量「移除已挂词条」，最后一步会列出每家店的增减明细，点确认才正式写入。",
      "没被勾选的其他店铺和词条正文自己都不受影响。",
      {...selectedRegion,authorOnly:true,fallbackTarget:['[data-bulk-action="review"]','[data-bulk-action="start"]'],missingHint:'在批量模式下勾好至少一家店并点「选词条」即可打开此弹窗。'}),
  ],
  packages:[
    step('package','#pkg10Roots,#packageRoots',"四类词条与目录",
      "点名称看详情，点「下辖」旁的箭头进下一层。目录用来收纳词条。要调整一地的环境，从地区详情点「查看词条」。",
      "目录统计有正文的词条数。全关和部分停用分开列，多个切片仍算一个词条。词条旁是基底和切片的总字数。"),
    step('package','.lj-material-row [data-material-toggle]',"整组与本条开关",
      "关「整组」会停用整个目录。天气最外层管各地，进入地区后只管当地。关一条词条时，基底和所有切片一起停。",
      "再打开时保留各段原来的开关。只想停用目录自己的兜底正文，可以单独关掉详情里的兜底开关。"),
    step('package','.lj-material-search input',"搜词条与只看更改",
      "输入名字、别名或分类词跨层查找。勾选「只看更改」可以查看自己改过的词条。",
      "清空搜索框能回到刚才的目录。"),
    step('package','[data-material-action="multi"],[data-material-pick]',"批量开关选中的词条或目录",
      "搜索后点「批量开关」，勾好项目再点「开启所选」或「关闭所选」。选中目录会影响整组。",
      "如果打开后仍显示「上级已停用」，点名称查看是哪个目录关着。"),
    step('package',['.lj-mat-compare > summary','[data-material-detail] h2'],"在同一页读完基底与条件切片",
      "横版在右栏读，竖版和手机点名称进入详情。每段正文都标出了来源，改过的内置正文可以展开「对照原文」。",
      "查看原文不会覆盖改稿。环境切片、超过两片的场所分类和超过六片的节庆先显示条件。点一条看正文，点「全部展开」看全文。",
      {...reading,key:'reader'}),
    step('package','.lj-mat-head [data-material-toggle]',"在详情里开关本项",
      "标题旁的总开关和列表同步。只想暂停其中一段时，保持总开关开启，再关掉那张卡上的开关。",
      "停用后仍可查看或编辑。总开关关闭时，条件切片也会随之停用。",
      reading),
    step('package','.lj-mat-head .lj-mat-meta,.lj-mat-places > summary',"查看唤醒方式、归纳签和关联地点",
      "标题下可以看到地区、历法、独立有效词等信息。场馆或街区有展开归纳签时，这里也会显示实际使用的短标签。",
      "展开「已挂」能跳到对应地点。如果上级目录关着，详情还会写明停用来源。",
      reading),
    step('package','[data-detail-action="edit"]',"编辑词条或目录（作者）",
      "在详情标题旁点「编辑词条」或「编辑目录」，就地调整归属、唤醒方式和正文。",
      "想只改一个条件切片，可以从那张卡的「编辑」直接定位过去。",
      {...reading,authorOnly:true}),
    step('package','[data-me-stay]',"保存修改",
      "点底部「保存」或按 Ctrl+S 会留在表内。点「保存并返回」回到详情。",
      "离开未保存的词条时会先询问。想退回详情可以点左上角的返回按钮。",
      {open:'material-edit',authorOnly:true,fallbackTarget:'[data-detail-action="edit"]',missingHint:'先打开词条详情，点「编辑词条」。'}),
    step('package','[data-detail-action="restore-body"],[data-detail-action="restore"]',"恢复原厂",
      "想保留其他改动，只在对应的正文卡上点「恢复原厂」。",
      "标题旁的「恢复原厂」针对整个词条，恢复前先核对范围。",
      {...reading,authorOnly:true,missingHint:'打开一条改过的内置词条，在详情里找「恢复原厂」。'}),
    step('package','[data-material-action="add"]',"在当前目录新增（作者）",
      "点「＋新建」。先看归入哪里，再选「独立词条」或「目录夹」。场馆和户外的独立词条能用作地点分类。",
      "能在当前分类下面新建时，先选同级或下级。打开表后可以再核对上级。",
      {authorOnly:true,fallbackTarget:'#pkg10Roots,#packageRoots',missingHint:'先进入词条目录，退出搜索和多选。'}),
    step('package',['[data-material-editor] [name="name"]','[data-create-kind="leaf"]','[data-create-at="0"]'],"给词条命名并设置归属",
      "填写名称和上级目录。天气与环境、节庆与活动可以选适用地区，活动还可在这里设置会期与举办场馆。",
      "天气可选唤醒方式。场馆与店铺、街区与户外可以查看或修改展开归纳签。",
      {open:'material-add',authorOnly:true,fallbackTarget:'[data-material-action="add"]',missingHint:'在目标目录点「＋新建」。'}),
    step('package','[data-slice-add],[data-detail-action="add-slice"]',"给词条添加条件切片",
      "点「新增条件切片」。需要单独取名时再点「＋短名」，留空会按条件显示。",
      "单独编辑这条切片的条件和正文。返回切片速览还能继续添加、调序，最后一起保存。",
      {open:'material-edit',authorOnly:true,fallbackTarget:'[data-material-action="add"]',missingHint:'在一条独立词条的详情或编辑页里查看。'}),
    step('package','[data-material-action="realm-calendar"],[data-me-calendar],dialog[data-realm-editor] [name="scope"]',"地区与历法（作者）",
      "先看哪套历法管哪些地区组合。要改当地月份、日照或特殊天象，点开对应的行。",
      "新增词条或切片时，按所选适用地区显示当地月份和时段。",
      {authorOnly:true,fallbackTarget:'[data-material-action="add"]',missingHint:'回到天气或活动目录，打开「地区与历法」。'}),
    step('package','[data-detail-action="delete"]',"自建词条的改名与删除（作者）",
      "改名请进编辑页。要删除自建词条，在详情标题旁点「删除」。",
      "官方内置词条可以关掉总开关。",
      {...reading,authorOnly:true,missingHint:'打开一条自建词条，在详情标题旁查看删除按钮。'}),
    step('package','[data-material-action="receipts"]',"词条收稿 · 导入他人分享的词条包（作者）",
      "拿到朋友或社区作者打包分享的词条作品文件时，在作者模式点「词条收稿」审阅并采用。",
      "收稿箱会把新增、更新和待补项目清清楚楚列出来，还能随时停用某份外来词条包；如果是地图与地点包则走「设置 → 常用设置 → 本地地图与地点作品」。",
      {authorOnly:true,missingHint:'切到作者模式并回到词条的常规分类视图，工具栏就会显示「词条收稿」。'}),
    step('package','[data-env-preview]',"看一处，改整组",
      "切换成员只换预览，改动仍对整组生效。",
      "各处的上级可能不同。换个成员，看看它沿用了哪些稿。",
      {...areaGuide('member','在「地区组合」选一组，点「调整环境」。手机上先返回列表。'),open:'group-area'}),
    step('package',['[data-env="batch"]','[data-env="all"]'],"一次改多条",
      "先点「沿用」找要屏蔽的稿，或点「已调整」找要恢复的稿，再点「批量调整」。",
      "核对数量，再点「屏蔽沿用」或「恢复调整」。要从其他地区多选，先点「借用词条」，再点「批量借用」。",
      {...areaGuide('batch','在地区组合里点「调整环境」，回到词条列表。'),open:'group-area'}),
    step('package','[data-env="append"]',"给当前地区或组合追加环境",
      "点「借用词条」选其他地区的稿，也能点「新写一条」。沿用本地设置的下辖也会用到它。",
      "点「确认追加」借用，原稿更新时这里也会跟着变。想独立修改，选「另存为本地稿」。",
      areaGuide('append','在地区详情点「查看词条」，或在地区组合点「调整环境」。')),
    step('package','[data-env="only"]',"只用本地或本组的环境",
      "这个开关影响所有环境目录。打开后只留当前地区或组合指定的稿，一条也没指定就会留空。",
      "关掉后重新沿用上级。本地逐条做过的选择还在，历法和活动不受这个开关影响。",
      areaGuide('only','在环境列表里找「只用本地环境」或「只用本组环境」。手机上先返回列表。')),
    step('package','[data-env="replace"]',"改用另一份稿",
      "点「改用」挑稿。新稿条件不符时，不会自动补回原稿。",
      "确认前看清地区或组名。改动也传给继续沿用的下辖，借来的稿按当地条件判断。",
      areaGuide('replace','进入地区或组合的环境列表，再点一条沿用中的词条名。')),
    step('package','.lj-env-keep label:has([data-env-keep])',"只保留选中的原片",
      "在候选稿下方看原片。点条件展开正文，再勾「保留」，最后点「确认改用」。",
      "只保留勾选的原片，每片仍按自己的条件出现。",
      areaGuide('keep','先点一条沿用中的词条，选「改用」，再点候选稿名。','[data-env="replace"]')),
    step('package',['[data-story-peek-popover] [data-env-fragment]','.lj-mat-detail[data-env-area] .lj-mat-head [data-detail-action="try"]'],"试算当地会带出哪些文字",
      "在词条标题下点「试算」。先看小日历里是哪一处，再换日期或天气看原文。",
      "点片名找原文，点蓝色正文回到对应切片。看完可以返回刚才的词条。",
      areaGuide('trial','在地区或组合里打开环境稿。正在选稿时，确认或取消后再试算。','[data-env="cancel"]')),
    step('package',['[data-env="restore"]','[data-env="hide"]'],"屏蔽一条或恢复沿用",
      "点「屏蔽」只排除这条上级稿，其他环境照常。选中已屏蔽或已改用的词条，可点「恢复沿用」。",
      "本地追加的词条显示「移除」。移除只取消这里的追加，借来的原稿仍在原处。",
      areaGuide('restore','在地区或组合的环境列表中点要屏蔽或恢复的词条名。')),
  ],
  conditions:[
    step('package','[data-detail-action="edit-slice"],[data-detail-action="add-slice"]',"从词条详情进入切片编辑",
      "在想改的切片卡上点「编辑」，或点「＋ 新增条件切片」。",
      "每次只编辑一条切片。也可以先点「编辑词条」，在切片速览中搜索短名。",
      {...reading,authorOnly:true}),
    step('package',['[data-material-editor] [name="headingMode"]','[data-rule-block="heading"] > summary'],"提示词标题显示方式",
      "展开标题这一行，可以选展示全名、按分类名合并或隐藏标题。",
      "这个选择适用于整个词条。选展示全名时可以另填展示名。",
      subjectSettings),
    step('package',['[data-material-editor] [name="activationKeywords"]','[data-condition-add="activationKeywords"]'],"独立激活词与场内词",
      "点「＋独立激活词」，每行填一个。只想在特定场所生效时，到相应切片里点「＋场内词」。",
      "例如把「进后厨」填在餐馆的切片里。需要先命中餐馆，再提到「进后厨」，单提这句话不会在别处触发。",
      subjectSettings),
    step('package',['[data-material-editor] [data-region-mode="direct"]','[data-group-pick]','[data-material-editor] [name="regionId"]'],"适用地区与历法",
      "天气与环境、节庆与活动在词条上选适用地区，通用内容可选不限地域。",
      "可以在旁边打开地区历法，查看当地如何分月、划分时段。",
      {...subjectSettings,missingHint:'在天气或活动词条的编辑页查看适用地区。'}),
    step('package','[data-slice-search],[data-edit-slice],[data-slice-add]',"在切片速览里找到要改的一条",
      "切片多时先搜短名，再点对应行的「编辑」。",
      "单片编辑页可以切换到上一条或下一条。返回速览会保留当前修改，最后点「保存」一起写入。",
      subjectSettings),
    step('package',['[data-slice-row] [data-condition-add="sliceKeywords"]','[data-slice-row] [name="sliceKeywords"]','[data-slice-row] [data-name-add]','[data-slice-row] [data-slice-title]'],"只加需要的条件，整条限制仍然生效",
      "只填场内词时，仍须在对应场所提到它。再填日期、时段或天气，就要一起满足。",
      "比如同时选了四月和小雨，四月晴天或六月小雨都不会带出这段。",
      condition),
    step('package',['[data-slice-row] [data-checks="months"],[data-slice-row] [data-checks="seasons"]','[data-slice-row] [data-condition-add="months"]','[data-slice-row] [data-condition-add="seasons"]','[data-slice-row] [data-condition-add="monthParts"]'],"当地季节、月份与上中下旬",
      "月份和上中下旬可以多选。只分季节的地区会显示季节选项。",
      "聊天只提到「四月上旬」时，可以按上旬匹配。",
      condition),
    step('package',['[data-slice-row] [name="startDate"],[data-slice-row] [name="endDate"]','[data-slice-row] [data-condition-add="startDate"]'],"起止月日与跨年",
      "像年末年初的市集，可以把起止月日写成 12-26 至 01-07，首尾两天都算在内。",
      "如果同时还勾了月份或星期，会一起核对。",
      condition),
    step('package',['[data-slice-row] [data-checks="weekdays"]','[data-slice-row] [data-condition-add="weekdays"]'],"星期或循环日",
      "只在周末摆摊的集市可以勾选周六和周日。使用循环日的地区，按当地历法选择。",
      "这里不加星期，仍会沿用整条资料已有的限制。",
      condition),
    step('package',['[data-slice-row] [name="timePreset"]','[data-slice-row] [data-condition-add="timePreset"]','[data-slice-row] [data-condition-add="periodIds"]'],"按当地时制填写时段",
      "选时段可自动填写起止时刻。使用十二时辰或自然八时段的地区，会显示对应的当地选项。",
      "手动微调后，按保存的具体时刻判断。",
      condition),
    step('package',['[data-slice-row] [name="startTime"],[data-slice-row] [name="endTime"]','[data-slice-row] [data-condition-add="timePreset"]'],"精确时刻与跨午夜场次",
      "把开始填成 22:00、结束填成 05:00 就代表跨过零点的夜场。",
      "不再限制本片时刻时，移除这一项即可。整条的时刻仍保留。",
      condition),
    step('package',['[data-slice-row] [data-checks="weatherTypes"]','[data-slice-row] [data-condition-add="weatherTypes"]'],"适用天气与自定义天象",
      "点「＋天气」选择适用天气。多选时满足任一种即可，留空不限天气。",
      "当地历法的天象也能选。整条和切片都设了天气时，两处条件都要满足。最后点「保存」。",
      condition),
    step('region',['[data-ex-group="weekdays"]','[data-condition-add="weekdays"]'],"地点专属词条 · 跨夜场次按开场日算星期",
      "给具体酒吧、Livehouse 设专属夜场时，周六 22:00 开到次日 04:00 的场次，到了周日凌晨 01:30 依然归属周六晚那一场！",
      "而周六自己凌晨 01:30 属于周五晚场的尾巴，绝不会提前误触周六晚才开的限定活动。",
      {...exclusive,key:'exclusive-weekdays'}),
    step('region',['[data-ex-group="months"]','[data-ex-start-date]','[data-ex-end-date]','[data-condition-add="months"]','[data-condition-add="dates"]'],"地点专属词条 · 限定季节月份或单日店庆",
      "起止日期填成同一天（如两个都填 11-28），就能做出只在那一天特定时段触发的单日限定演出或祭典。",
      "平时非活动日照常只出这家店的常驻正文，互不干扰。",
      exclusive),
    step('region',['[data-ex-start]','[data-ex-end]','[data-condition-add="time"]'],"地点专属词条 · 起止时刻",
      "填好开场和散场时间；留空则全天只要日期天气对上就能出。",
      "诊断页顶部依然如实显示故事发生的日历日期，跨夜归属由条件引擎在后台自动帮你对齐。",
      exclusive),
    step('region',['[data-ex-group="weatherTypes"]','[data-ex-kw]','[data-condition-add="weatherTypes"]','[data-condition-add="keywords"]'],"地点专属词条 · 天气＋店内触发词双保险",
      "比如给咖啡馆写一段「小雨＋提到露台」才出的收遮阳伞细节，把天气和有效词都填上就能精准卡位。",
      "天气可以多选，满足任一种即可。填了场内词，还得提到其中一个词才会带出。",
      exclusive),
    step('region',['[data-ex-save-stay]','[data-ex-toggle]'],"地点专属切片 · 单独开关与保存",
      "点「暂停」只停这一片，需要时点「启用」。新地点先点「应用」放入草稿，还要保存地点。",
      "已有地点的切片点「保存」就能单独存下。点「保存并关闭」回到原页。",
      exclusive),
    step('region','[data-ex-restore]',"地点专属切片 · 恢复原稿",
      "点「恢复原稿」会把这一片的条件和正文一起换回内置版本。",
      "你自己新添的专属词条不受影响。",
      {...exclusive,missingHint:'选中改过的内置专属切片，就能看到「恢复原稿」。'}),
  ],
  places:[
    step('settings','[data-settings-common="interfaceMode"]',"界面模式 · 用户模式／作者模式",
      "「用户模式」收起全部建库改稿按钮，逛图看资料最清爽；「作者模式」解锁地点与词条的新增、编辑、挂接和电车线工具。",
      "来回切换即点即存，完全不影响你已经写好的个人改稿和自建地点在后台正常工作。",
      {key:'mode',tab:'common'}),
    step('settings','[data-settings-common="keepBirdWithPanel"]',"打开面板时同时保留小山雀",
      "默认展开大面板时悬浮小山雀会暂时隐身让位；勾上它，开着面板时小山雀也会一直留在屏幕边陪跑。",
      "习惯用小山雀看睡眠状态或右键切开关的话，打开这项最顺手。",
      {tab:'common'}),
    step('settings','[data-settings-common="masterEnabled"]',"设置页的保存规矩：哪些即点即存，哪些统一保存？",
      "「常用设置」里的开关、外围提示词切换和地图图标显隐都是即点即存；「读取设置」和「四个常用地点」改完后按底部的「保存修改」一次提交。",
      "有未保存改动时底部会亮起醒目保存条，切走前也会提醒你，不用怕漏存。",
      {tab:'common'}),
    step('settings','[data-settings-common="wrapperMode"],[data-settings-action="toggle-wrapper-edit"]',"外围提示词 · 秒切档位与展开编辑／另存新档位",
      "紧挨在提示注入下方：下拉可秒切背景、简写、标准、细写、引导五档及你的自建档位；点旁边的「✎ 编辑」还能展开改写资料前后引导语、另存新档位或恢复内置默认。",
      "在顶栏或小山雀右键菜单里切档位，与这里保持完全同步；内置五档随时可一键恢复出厂原文。",
      {tab:'common'}),
    step('settings','[data-settings-common="namedPlaceBodiesEnabled"],[data-settings-common="layer:TN"]',"三层总闸分工：提示注入、具名地点正文与四类通道",
      "「提示注入」是总开关。「具名地点正文」管理具体地点的常驻描写、专属词条与周边名录。四类通用词条可以分别开关。",
      "关掉某一类大通道时，你在词条页里给单篇设的精细开关全都会原样保留。",
      {tab:'common'}),
    step('settings',"[data-settings-common=\"layer:TN\"]","四条背景资料通道各自管什么",
      "「天气与环境」管气候物候与昼夜天光，「街区与户外」管街景桥梁公园，「场馆与店铺」管室内陈设，「节庆与活动」管当期祭典。",
      "随时重开通道就能立刻恢复原先挑好的子项组合。",
      {tab:'common'}),
    step('settings','[data-settings-common="skipUserLocationInput"]',"跳过用户输入 · 让本地脚本略过玩家原文",
      "担心本地脚本把你提到的人名或店名认成当前地点，可以打开「跳过用户输入」。脚本会从回看范围内的 AI 回复里找线索。",
      "如果希望本轮新写的地点立即生效，请关掉这个开关。",
      {tab:'common'}),
    step('settings',"[data-settings-common=\"diagnostics\"]","详细诊断开关",
      "开启后，「诊断」页可查看上一轮读取了哪些楼层、词条为什么落选，以及实际送出的提示词。关闭后，从下一轮起只留发送状态和场景。",
      "随时可点「刷新预览」查看当前聊天的详细试算。切换开关会保留已经生成的记录，直到下一次发送。",
      {tab:'common'}),
    step('settings','[data-settings-reading="textScript"],[data-settings-reading="historyDepth"]',"简繁转换与回看 AI 层数",
      "简体界面按填写原文输出。开启繁体后转换说明与正文，登记地名保留写法。回看层数管本地脚本最多查几条 AI 回复，填 0 就不回看。有有效状态栏时，地点、活动和草木都看最近一栏，日期可从更早的有效栏补齐。范围内一栏都没找到，才读可见正文。",
      "改完记得点底部的「保存修改」。外围提示词五档与自建档位已合并到「常用设置」，方便和总开关放在一处随手切。",
      {tab:'reading'}),
    step('settings','[data-settings-boundary],[data-settings-channel]',"本轮输入边界、默认 <time_loc> 通道标签与防串台规则",
      "用成对标签标出本轮输入后，脚本会读最后一对里的正文。弹幕、小剧场等标签可以填进「排除」。思考和 MVU 变量更新块会自动略过。",
      "本地脚本默认优先读 time_loc、time_format、title。时间地点栏可写 Time、Location、Weather，也认日本 24–29 时制。要转场时写 Next Location，有祭典或聚餐等活动时可加一行 Activity。状态栏没写天气时，脚本会略过正文中的天气比喻。",
      {tab:'reading'}),
    step('settings','[data-favorite-index],[data-settings-action="save-favorites"]',"四个常用地点 · 给地图装上回城快捷键",
      "搜出主角的家、学校或常驻车站，填个 8 字以内的顺口简称（或直接点「用当前点」），点底部保存后就会挂在地图边缘。",
      "它只管地图上的 4 个快速定位键，和地区页影响周边推荐优先级的 ★ 收藏星各管各的。",
      {tab:'favorites'}),
    step('settings','[data-place-expansion="grandparentPeersEnabled"]',"周边与下辖地点展开 · 看哪些地方、列出多少处",
      "写商场里某家小店时，除了带出同楼邻店，勾上「列出附近区域」还能顺带交代整片商圈周边紧挨着哪些街区；底部的实时分段速览会当场展示对应那一段的变化。",
      "底部「成人场所」可选不出现、夜间显示或全天允许。这个选择同时用于玩家地图、地区、词条和聊天推荐。夜间指故事里的 18:00 至次日 05:00。",
      {tab:'favorites',open:'expansion',fallbackTarget:'[data-settings-card="expansion"] > summary'}),
    step('settings',['[data-quota-field="peerQuotaScene"]','[data-quota-manager]','[data-place-category-mode="introductions"]'],"场景倾向与个人配额方案管理",
      "可以手选日常街景、逛街与美食等方案。点「方案管理…」可另存个人方案。",
      "在小山雀右键菜单或顶栏快捷菜单里改「周边倾向」，切的就是这里的同一套方案。",
      {tab:'favorites',open:'quotas',fallbackTarget:'[data-place-category-mode="introductions"]'}),
    step('settings','[data-peer-place-quota]',"单类附近与下辖名额微调 · 暖铜色圆点标记",
      "嫌写咖啡店时顺带列出的同行太多？搜出对应分类把数字改成 0，这类邻店（哪怕点过收藏星）就绝不会再列进周边名录。",
      "只要某一项数字跟当前场景方案默认值不一样，输入框和顶栏周边倾向旁就会亮起暖铜色圆点提醒你有过手动微调。",
      {tab:'favorites',open:'quotas',fallbackTarget:'[data-place-category-mode="introductions"]'}),
    step('settings','[data-settings-common="peerSelectionMode"]',"附近地点抽取方式 · 固定名单 vs 每轮重新抽",
      "同一类符合条件的店比名额多时（扣除优先保送的 ★ 收藏店后），选「固定名单」能让同一段聊天里反复出现的街坊邻店保持稳定；选「每轮重新抽」则每次换一批新面孔增加新鲜感。",
      "切换后立即保存生效。",
      {tab:'favorites',open:'quotas',fallbackTarget:'[data-place-category-mode="introductions"]',missingHint:'展开「附近与下辖地点分类名额」，搜索框左侧就是「抽取方式」。'}),
    step('settings','[data-place-category-mode]',"分清「地图图标显示开关」和「附近分类名额」",
      "上面那卡管写作时往提示词里塞几个邻店名字；底下这张「地图图标显示开关」纯粹管地图画布上画不画某类小图标，两边互不干扰。",
      "比如嫌便利店图标满街都是太晃眼，在地图显示里关掉它，聊天写走进某家便利店时资料照常激活不误。",
      {tab:'favorites'}),
    step('settings',["[data-map-point-search]","[data-map-point-all]"],"地图图标分类快搜与成组显隐",
      "展开「地图图标显示开关」后，可按关键词搜分类单开单关，也能对当前分组点「本组显示／本组隐藏」或全局一键全开全关。",
      "改动即点即存，顶部徽章会实时显示当前开了多少类图标。",
      {tab:'favorites',fallbackTarget:'[data-place-category-mode="map"]',missingHint:'在「设置 → 地点设置」最下方点开「地图图标显示开关」折叠卡即可看到。'}),
  ],
  check:[
    step('diagnostic','[data-lj-diag-record="actual"]',"上一轮实际记录 · 查真发出去的那一轮喂了什么",
      "酒馆刚生成完回复，想核对刚才那一轮到底把哪些背景塞给了 AI，就看这本实况铁账。",
      "哪怕你生成完之后又去改了词条开关，这里依然忠实锁着上一轮发送瞬间的真实快照；想看新开关的效果请切隔壁预览。"),
    step('diagnostic','[data-lj-diag-record="preview"]',"当前聊天预览 · 不发消息先试算一把",
      "输入框里刚写了新草稿、或者刚调完设置与词条，切到这里就能提前算清下一轮会带出什么。",
      "试算绝不会替你发出聊天消息，也不会覆盖「上一轮实际记录」。"),
    step('diagnostic',['[data-lj-diag-record="calendar"]','#check11Records','#diagRecords'],"日历沙盘试算 · 承接故事小日历的拨表试戏",
      "当你在顶栏「故事小日历」里改过日期、时刻或天气并点「去诊断详查 ›」时，这里会专门亮出第三本账「日历沙盘试算」。",
      "三本账严格隔离：小日历随便试大雪或除夕夜，既不改真实聊天预览，也不碰上一轮实际记录。"),
    step('diagnostic','[data-lj-diag-action="preview"]',"刷新预览",
      "刚改完聊天输入框里的文字、地点归属或设置回来，点一下「刷新预览」立即重算最新结果。",
      "状态栏会清楚标明这次是「按输入框草稿试算」还是「按当前聊天试算」。",
      {key:'preview'}),
    step('diagnostic','.lj-diagnostic-reading-summary',"顶部四格仪表盘 · 一眼核对日期、时刻、天气与地点",
      "先扫一眼这四格：每格底下都写明了线索是从「输入框草稿」「本轮用户输入」还是「向上第几层 AI · 标签 time_loc」读出来的。",
      "如果时间写的是日本深夜 25:30，这里会展示自动换算跨日后的准确日期与凌晨 01:30。"),
    step('diagnostic','.lj-diagnostic-reading-place,[data-lj-diag-place-match]',"所在地点与单焦点让位追踪",
      "地名没认出来时会直接写出原因（比如缺行政区、重名区待补市名）；如果同轮提了多处地点，底下还会写明「先写 A，后写 B，采用后者」或「地址中的上级地点用于定位」。",
      "命中地点右边自带暖金色按钮，点一下就能直奔地区页查看或改稿。"),
    step('diagnostic',"[data-lj-diag-tab=\"results\"]","词条结果 · 逐条看为什么入选或落选",
      "这里列出本轮评估过的每条候选资料、所属通道、触发词和具体原因；直接点词条标题就能当场掀开阅读器看正文。",
      "非常适合排查某篇自己写的专属词条到底卡在了哪一项条件上。",
      {key:'diag-results'}),
    step('diagnostic','[data-lj-diag-filter],[data-lj-diag-query]',"按状态快筛（会带出／被关掉／没写正文／全部）与搜原因",
      "点顶部指标卡或筛选钮秒切状态：想查漏网之鱼点「全部」就能看到标着「条件未到」的条目和具体差了哪条门槛，还能直接搜词条名或原因关键词。",
      "数量为 0 的筛选项会自动变淡，省得空点。"),
    step('diagnostic',':is(.check11-row-v4,.lj-diag-row-v4):is(.is-status-closed,.is-status-empty) .lj-diag-fix-btn',"行尾暖金直达键 · 哪儿卡住直接跳去哪儿修",
      "看到想要的词条显示「被关掉」或「没写正文」时，点行尾右侧按钮就能一键跳去对应的开关或编辑框。",
      "修完点顶栏返回键退回诊断页，重刷一下预览就能验收。",
      {fallbackTarget:'[data-lj-diag-tab="results"]',missingHint:'在「词条结果」切到「被关掉」或「没写正文」即可看到行尾直达键；两项都为 0 说明全通畅，直接看下一项即可。'}),
    step('diagnostic','[data-lj-diag-tab="prompt"]',"提示词全文 · 预览四栏 <background_element> 成品",
      "这里按发送顺序列出「时令与气候」「节俗与活动参考」「关联街区与周边」「地点详情」。本处的正文、手挂资料和专属切片放在下辖和附近名单前。",
      "没有任何有效内容入选的栏目会自动干净省掉，绝不留空标题凑字数。"),
    step('diagnostic','[data-lj-diag-action="copy-prompt"],[data-lj-diag-action="copy-page"]',"一键复制注入提示词",
      "想把这轮拼出来的完整背景贴去别的窗口测试或留底，点复制按钮直接进剪贴板。",
      "还没产生记录时先点一次「刷新预览」就有内容可复制了。"),
    step('diagnostic','[data-lj-diag-tab="channels"]',"读取通道 · 查每层聊天和标签到底扫了哪些字",
      "怀疑某句被排除标签误伤、或者不确定 <time_loc> 有没有命中？切到「读取通道」就能看到四条通道实际截取的文本片段与标签命中明细。",
      "每张通道卡右上角还能一键跳去对应的读取设置微调标签。"),
    step('diagnostic','[data-lj-diag-tab="raw"]',"原始 JSON · 附超大文本防卡顿保护门",
      "反馈疑难杂症时最管用的完整结构化快照；超过 12 KB 的长记录会自动先收起防页面卡顿，直接点「复制诊断 JSON」就能整份拷走。",
      "确定要在面板内硬看源码时，点「确认展开查看」即可打开。"),
    step('diagnostic','[data-lj-diag-action="copy"]',"对照酒馆后台确认 {{livingjapan}} 宏实发状态",
      "底部按钮可复制诊断报告。到「设置 → 常用设置」配置这张角色卡的主世界书，再检查预设是否开启了 World Info (↑Char)（角色定义之前）。",
      "只要诊断「上一轮实际记录」状态显示「上一轮实际发送结果」，就证明酒馆生成时已经成功把这包资料领走了。"),
  ],
  save:[
    step('settings','[data-settings-action="load-local-work"]',"载入文件 · 安装本地地图与地点作品包",
      "拿到别人制作的独立地图或地点扩充文件时，在「设置 → 常用设置 → 本地地图与地点作品」点「载入文件」。",
      "词条类的分享包不走这儿，去「词条 → 词条收稿」导入。",
      {key:'local-works',tab:'common',missingHint:'打开「设置 → 常用设置」。当前环境支持本地作品文件时就会显示这组入口。'}),
    step('settings','[data-settings-action="choose-local-work"]',"选择作品 · 切换启用哪套本地作品",
      "载入进清单后，点「选择作品 → 采用所选作品」才会正式切过去生效；你自己为同编号地点写过的个人改稿依然享有最高优先级。",
      "随时可以在清单里停用外来作品切回默认底图。",
      {tab:'common',fallbackTarget:'[data-settings-action="load-local-work"]',missingHint:'先通过「载入文件」添加过本地作品后即可点选。'}),
    step('settings','[data-settings-action="export"]',"导出用户备份 · 打包全部个人改稿与设置",
      "换电脑、换手机、清浏览器缓存或大动干戈改库前，点「导出用户备份」把心血存成一份轻量 JSON。",
      "里面装齐了自建地点、地点与词条修改稿、空位、自建词条与挂接、收藏隐藏及全部偏好设置（几十兆的官方公共地区包不用冗余塞进去）。编辑器里还没点保存的半截草稿记得先存好再导。",
      {key:'backup-export',tab:'backup'}),
    step('settings','[data-settings-action="export"]',"点「保存备份文件」确认 JSON 落盘",
      "生成备份后如果浏览器拦截了自动下载，顺手点旁边亮出来的「保存备份文件」链接存到稳妥目录。",
      "重要大改前建议按日期留两份备份，随时有后悔药吃。",
      {tab:'backup'}),
    step('settings','[data-settings-action="import"]',"导入备份 · 先看清差异预览再确认合并",
      "点「导入备份」选好旧 JSON 后不会莽撞直接盖掉现存数据，而是先弹窗列出新增多少项、同位置覆盖多少项，你点头确认才合并。",
      "本地目前独有的新自建点在合并时也会完好保留。",
      {tab:'backup'}),
    step('settings','.lj-settings-live .set12-guide,.lj-settings-live .set-row:has(> ul)',"未对应旧稿兜底仓",
      "万一跨大版本导入时某篇旧改稿对应的老分类编号已经退役，系统绝不会悄悄丢掉你的文字，而是收进底部的「未对应旧稿」区留存。",
      "平时没有孤儿旧稿时这块会自动收起不占地方；再次导出备份时它们也会跟着一起安全带走。",
      {tab:'backup',fallbackTarget:'[data-settings-action="import"]',missingHint:'当前没有任何失联旧稿，所以这块兜底列表已自动收起，可直接看下一项。'}),
    step('settings','[data-settings-action="import"]',"避开多标签页双开互盖",
      "别在浏览器里同时开两个酒馆标签页一起改地点或词条库——两边各存各的容易让旧画面的状态把刚存的新稿冲掉。",
      "如果真双开了，先把正在敲的那段文字复制保住，关掉多余页面刷新后再存最稳。",
      {tab:'backup'}),
    step('settings','[data-settings-action="check-update"],[data-settings-action="update"]',"扩展程序更新 vs 地区资料更新各走各的",
      "「检查程序更新」只查活点地图测试分支。「检查资料更新」对照本次安装自带的地区资料。",
      "两边升级都严格保留你的个人改稿、自建点和收藏设置，更新完按提示刷新页面即可。",
      {tab:'backup'}),
    step('settings','[data-settings-action="region-packs"]',"打开「地区资料包」管理窗",
      "查看首都圈 53 万点位包是否已下载启用，或者切换到另外 19 套世界与历史舞台板块，都从这里进。",
      "首次安装如果地图还是空的，点进来下载并启用首都圈资料包就能立刻开逛。",
      {tab:'backup',open:'packs'}),
    step('settings','#living-japan-region-pack-panel [data-pack-action="switch-board"]',"20 套舞台板块独立存档切换",
      "除了现代日本，这里还准备了其他国家地区与历史时代板块；切去历史板块跑团时，现代都市的自建店铺和收藏不会串过去添乱，切回来原封不动。",
      "切换前只要按页面提示装齐目标板块所需的资料包即可。",
      {tab:'backup',surface:'host',open:'packs',missingHint:'先打开「地区资料包」，在板块列表查看切换按钮。'}),
    step('settings','#living-japan-region-pack-panel [data-pack-action^="install:"]',"分片下载地区资料包",
      "还没装的资料包点「下载」会显示实时分片进度，下完按提示启用即可投入使用。",
      "补下地图包只往本地添公共底图数据，已写的个人内容丝毫不乱。",
      {tab:'backup',surface:'host',open:'packs',fallbackTarget:'#living-japan-region-pack-panel [data-pack-action="refresh"]',missingHint:'已下载完成的资料包会把下载键换成启用或管理按钮，可直接看下一项。'}),
    step('settings','#living-japan-region-pack-panel [data-pack-action^="enable:"]',"暂停／启用已下载的地区资料",
      "某块区域最近几卷剧情去不到，可以点暂停让它暂不参与检索，留着本地文件以后随时秒开。",
      "当前舞台必需的核心底包会受保护，避免误停导致整个板块没地图可用。",
      {tab:'backup',surface:'host',open:'packs',missingHint:'在「地区资料包」中查看已下载条目的启用／暂停按钮。'}),
    step('settings','#living-japan-region-pack-panel [data-pack-action^="remove:"]',"移除下载腾出浏览器空间",
      "手机存储吃紧想清掉某套大资料包时点「移除下载」：只删公共分片缓存，你为里面地点写过的个人正文与收藏全都留着，以后重下自动接回。",
      "只是短期不用建议点暂停，省得重下流量。",
      {tab:'backup',surface:'host',open:'packs',missingHint:'在「地区资料包」中查看允许移除的已下载条目。'}),
    step('settings','[data-settings-action="workflow-all"]',"完整流程演示（含用户／作者路线与隐藏技巧单章）",
      "想在零风险示例工作区里从头跑一遍动画实操，点「从头看完整流程」；只想单独挑「让深夜戏跨过零点」或「隐藏操作与顺手捷径」，在下拉框选好点「看这一章」。",
      "演示区和你的真实存档彻底隔离，随便折腾。",
      {tab:'backup'}),
    step('settings','[data-settings-action="guide-page"]',"页面讲解 · 随时指哪查哪",
      "就是你现在正看着的这套实时讲解卡！以后忘了哪个角落的小按钮干嘛用，选对应章节（或直接挑「隐藏操作与顺手捷径」）点开就能原地指认。",
      "讲解卡顶部的「查找按钮」下拉框还能直接跳到任意一个按钮。",
      {tab:'backup'}),
  ],
  tips:[
    step('map','#living-japan-open',"隐藏捷径 1 · 小山雀双击秒睡、拖四边自动藏头",
      "不用点开大面板：对着小山雀快速双击，就能当场暂停或恢复提示注入（看它闭眼打盹还是睁眼就知道了）；拖到屏幕四边闲置一秒还会自动缩进去只露半个脑袋。",
      "电脑右键、手机长按小山雀 0.55 秒还能原地呼出五档强度和周边倾向菜单。",
      {surface:'host'}),
    step('settings','[data-settings-common="keepBirdWithPanel"]',"隐藏捷径 2 · 开着大面板也能留小山雀在旁陪跑",
      "想边逛地图边在旁边看着小山雀的状态？打开「设置 → 常用设置」第一行的「打开面板时同时保留小山雀」就行。",
      "勾上后就算展开主窗口，小山雀也不会退场隐身。",
      {tab:'common'}),
    step('map','[data-quick-controls-toggle],.auto-scan7,#autoScanToggle',"隐藏捷径 3 · 窄版顶栏单字胶囊双击切注入、横版注入钮右键开菜单",
      "竖版和手机顶栏那颗单字胶囊（如「背▾」「细▾」），单击是展开快捷菜单，双击直接切换提示注入总开关！横版对着「• 注入」按钮点鼠标右键也能直接弹出快捷菜单。",
      "单手操作窄窗或手机时省去来回翻设置页的麻烦。"),
    step('map','[data-resize-edge]',"隐藏捷径 4 · 窗口拉歪了？双击边缘缩放柄一秒复原",
      "把电脑横竖窗口拖得太大太扁、或者竖窗缩太窄把横竖切换和锁定图标挤没了时，对着右边、底边或右下角缩放柄直接双击，瞬间恢复最舒服的默认尺寸。",
      "选中缩放柄后还能用键盘方向键微调、按回车复原。",
      {surface:'host',when:ui=>ui.layout!=='mobile'}),
    step('map','.lj-map-splitter',"隐藏捷径 5 · 竖版与手机地图中间双线分隔条也能双击复原",
      "窄屏上下拖动中间双线把地图或卡片压得太扁时，对着双线分隔条双击一下，立刻弹回黄金分割比例。",
      "电脑竖版与手机版各自独立记忆高度。",
      {when:narrow,fallbackTarget:'#mainPlaceDetail',missingHint:'全地图下先点左上角「返」退回普通地图即可看到中间双线分隔条。'}),
    step('map','[data-map-title],#mainPlaceName,#dockPlaceName',"隐藏捷径 6 · 直接双击店名大标题或地图点位秒塞地名",
      "根本不用去底下找「＋追加」按钮——对着卡片上的地点大标题（或者地图上的圆点）直接双击，带省市区和上级建筑的标准全称就进聊天框了！",
      "竖版和手机搜出列表后，点第一下定位，不挪地图 2.5 秒内再点同一行还能直接掀开完整地点卡片。",
      selectedMap),
    step('map','[data-lj-map="favorite"][data-map-favorite]',"隐藏捷径 7 · 空白常用槽直接点一下就能存当前地点",
      "地图边上的 4 个常用位置如果有空槽，不用特意跑去设置页填表——先在地图选中你要存的店或车站，直接点一下空槽就能原地绑定！",
      "想改简称或清空重绑时再去「设置 → 地点设置」处理即可。",
      selectedMap),
    step('map','[data-lj-map="reading-filter"]',"隐藏捷径 8 · 点亮「有稿」筛掉纯背景点，跳远了用「↶ 回上一视野」",
      "嫌几十万个背景点挑花眼就开「有稿」，只留真写了独立常驻正文或专属词条的舞台；搜点跳去远方后，点旁边冒出来的「↶ 回上一视野」最多能连退 5 步回到原街口。",
      "纯点收藏星或只有公共同类词条的点不会混进「有稿」里充数。"),
    step('settings','[data-settings-boundary],[data-settings-channel]',"隐藏捷径 9 · 三大防串台暗门：单焦点、Next Location 转场阻断与 24–29 时制",
      "① 同轮聊天或连点＋追加出现多个地点时，只激活最后 1 处有效地点防串景；② <time_loc> 里的 Next Location 会作为转场目标干净阻断旧片场；③ 日本深夜「25:30」自动换算成次日凌晨 01:30 续上跨夜场次。",
      "AI 回复里只要有了 <time_loc>（哪怕漏填 Weather），本地脚本就不会从回复正文的比喻里猜天气。关闭「跳过用户输入」时，脚本也会识别你本轮写下的天气。",
      {tab:'reading'}),
  ],
};

export function guideStepsFor(ui, scope='all') {
  const chapters=scope==='all'?GUIDE_CHAPTERS:GUIDE_CHAPTERS.filter(chapter=>chapter.id===scope);
  const value=entry=>typeof entry==='function'?entry(ui):entry;
  return chapters.flatMap(chapter=>{
    const entries=(groups[chapter.id]||[]).filter(entry=>!entry.when||entry.when(ui));
    return entries.map((entry,index)=>({...entry,id:chapter.id+':'+(entry.key||index),chapterId:chapter.id,chapterLabel:chapter.label,chapterIndex:index+1,chapterCount:entries.length,target:value(entry.target),title:value(entry.title),text:value(entry.text),currentMode:interfaceMode(ui)}));
  });
}

export function guideLayerHost(doc) {
  return [...doc.querySelectorAll('dialog[open]')].filter(dialog=>dialog.open&&!dialog.hidden).at(-1)||doc.body;
}

export function guideRectInDocument(target, destination) {
  let doc=target.ownerDocument,rect=target.getBoundingClientRect();
  let box={left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom,width:rect.width,height:rect.height};
  while(doc&&doc!==destination){
    const frame=doc.defaultView?.frameElement;if(!frame)break;
    const outer=frame.getBoundingClientRect(),sx=outer.width/frame.clientWidth,sy=outer.height/frame.clientHeight;
    box={left:outer.left+box.left*sx,top:outer.top+box.top*sy,right:outer.left+box.right*sx,bottom:outer.top+box.bottom*sy,width:box.width*sx,height:box.height*sy};
    doc=frame.ownerDocument;
  }
  return box;
}

const openSelectors = {
  'group-area':'[data-rg="environment"]',
  'weather-area':'[data-rg="environment"],[data-weather-place] [data-weather-area]',
  'material-detail':'[data-material-read]', 'material-edit':'[data-slice-return],[data-detail-action="edit"]',
  conditions:'[data-edit-slice],[data-detail-action="edit-slice"]',
  'material-add':'[data-material-action="add"]',
  'bindings-add':'[data-pm-action="add"]', 'binding-preview':'[data-pm-action="preview"]',
  pick:'[data-place-edit="pick"]', quotas:'[data-place-category-mode="introductions"]',
  expansion:'[data-settings-card="expansion"] > summary',
  'story-peek':'[data-story-peek-toggle]',
  'rail-editor':'[data-lj-map="edit-rail-lines"]',
};

export async function openGuideStep(ui, entry, {document:doc=globalThis.document,find=selector=>doc?.querySelector(selector)}={}) {
  const action=entry.open;
  const note=message=>{ui.notify?.(message);return false;};
  if(entry.authorOnly&&interfaceMode(ui)==='simple')return note(modeHint);
  if(ui.state.placeEditor?.picker)return note('请先确认位置或取消选点，地点草稿仍保留。');
  if(action==='story-peek'&&doc?.querySelector?.('[data-story-peek-popover]:not([hidden])'))return true;
  const target=openSelectors[action]&&find(openSelectors[action]);
  const modal=[ui.bridge?.guideHost?.document,doc].filter(Boolean).map(owner=>owner.querySelectorAll?[...owner.querySelectorAll('dialog[open]')].filter(dialog=>!dialog.hidden).at(-1):owner.querySelector('dialog[open]')).find(dialog=>dialog&&!dialog.hidden);
  if(modal){
    if(action==='packs'&&modal.matches?.('#living-japan-region-pack-panel'))return true;
    if(!target||!modal.contains(target))return note('先用当前表单自己的取消或关闭处理，导览不会代替你放弃内容。');
  }
  if(action==='quick-menu'){ui.bridge.guideHost?.openQuickMenu?.();return Boolean(ui.bridge.guideHost?.openQuickMenu);}
  if(action==='packs'){await ui.bridge.openPackages?.({manageRegions:true});return true;}
  if(action?.startsWith('place:')){
    const tab=action.slice(6),draft=ui.state.placeEditor;
    if(draft){
      if(tab==='new')return note('已有地点草稿，请先完成或按原取消流程处理；导览不会替换它。');
      if((await ui.showPage('region'))===false)return false;
      draft.tab=tab;ui.placeEditor.render();return true;
    }
    if(tab==='new'){await ui.placeEditor.open(null,{isNew:true});return Boolean(ui.state.placeEditor);}
    const entity=ui.state.selected;
    if(!entity)return note('先在地点清单选中一个对象，或点“＋新增”查看空白表单。');
    await ui.placeEditor.open(entity,{tab});return Boolean(ui.state.placeEditor);
  }
  if(action==='bindings-add' && ui.state.placeEditor?.snapshot?.permissions?.structure===false)
    return note('这里可查看词条来源。要试挂接，请选一家可编辑的店铺。');
  if(!target||target.disabled||target.getAttribute?.('aria-disabled')==='true')return note(entry.missingHint||'请先打开讲解中所说的入口。');
  const info=target.closest('details');if(info)info.open=true;
  if(action==='expansion')return true;
  target.click();return true;
}

function disabledGuideHint(target) {
  const attribute = name => target.getAttribute?.(name);
  if (!target.disabled && attribute('aria-disabled') !== 'true') return '';
  const clean = value => (value || '').trim().replace(/\s+/g, ' ');
  const comparable = value => clean(value).replace(/[。.!！?？]+$/u, '');
  const visibleLabel = comparable(target.textContent);
  // A textual button can reuse the full help text as its accessible name.
  const label = /[\p{L}\p{N}]/u.test(visibleLabel) ? visibleLabel : comparable(attribute('aria-label'));
  const description = clean(attribute('aria-describedby')).split(' ')
    .map(id => target.ownerDocument?.getElementById(id)?.textContent).join(' ');
  return [attribute('aria-description'), description, attribute('title')]
    .map(clean).find(value => value && comparable(value) !== label) ||
    '该按钮在当前状态暂不可用。';
}

export function guideStepTarget(entry, find, mode=entry.currentMode) {
  if(entry.authorOnly&&mode==='simple'){
    for(const selector of modeEntry){
      const target=find(selector);
      if(target)return {target,missing:true,hint:modeHint};
    }
    return {target:null,missing:true,hint:modeHint};
  }
  for(const selector of Array.isArray(entry.target)?entry.target:[entry.target]) {
    const target=find(selector);
    if(target)return {target,missing:false,hint:disabledGuideHint(target)};
  }
  // LJ-GUIDE-READER-ENTRY-20261102: ordered fallback entries keep a search result's read button clear before using the earlier search field.
  let fallback=null;
  for(const selector of Array.isArray(entry.fallbackTarget)?entry.fallbackTarget:[entry.fallbackTarget]) {
    if(selector&&(fallback=find(selector)))break;
  }
  return {target:fallback,missing:true,hint:entry.missingHint||'当前入口尚未显示，请先打开本篇对应页面或选中一个地点；也可略过本项。'};
}

export function guideCoveringEditor(target,layers) {
  const rect=target.getBoundingClientRect(),x=(rect.left+rect.right)/2,y=(rect.top+rect.bottom)/2;
  return layers.find(layer=>{if(layer===target||layer.contains(target))return false;const box=layer.getBoundingClientRect();return x>=box.left&&x<=box.right&&y>=box.top&&y<=box.bottom;})||null;
}

// LJ-LIVE-GUIDE-01: live controls only; navigation uses the existing unsaved-change gates.
export function createGuideSession(ui, { settings, currentSettingsTab, canNavigate = () => true, onStep = () => {}, onClose = () => {} } = {}) {
  let steps = [], index = -1, scope = 'all', busy = false, epoch = 0, shownTab = '';
  async function move(nextIndex, nextSteps = steps, nextScope = scope) {
    if (busy || nextIndex < 0 || nextIndex >= nextSteps.length) return false;
    busy = true; const ticket = epoch;
    try {
      const next = nextSteps[nextIndex];
      const picker=Boolean(ui.state.placeEditor?.picker),samePage=(next.retainPages||[next.page]).includes(ui.state.page),changeTab=next.tab&&next.tab!==(currentSettingsTab?.()||shownTab);
      if(!canNavigate(next,{samePage,changeTab}))return false;
      if (!picker && next.page === 'settings' && ui.state.page === 'settings' && changeTab && settings?.requestLeave && !(await settings.requestLeave())) return false;
      if (!picker && !samePage && ((await ui.showPage(next.page)) === false || ui.state.page !== next.page)) return false;
      if (ticket !== epoch) return false;
      if (!picker && changeTab && ui.state.page==='settings') {await settings?.openTab?.(next.tab);shownTab=next.tab;}
      if (ticket !== epoch) return false;
      steps = nextSteps; index = nextIndex; scope = nextScope;
      await onStep(next, index, steps.length, steps); return true;
    } finally { busy = false; }
  }
  function close() { epoch++; steps = []; index = -1; shownTab=''; onClose(); }
  async function start(value = 'all') {
    const nextSteps = guideStepsFor(ui,value);
    if (!nextSteps.length) return false;
    ui.state.guideOffered = true;
    return move(0, nextSteps, value);
  }
  async function next() {
    if (busy || index < 0) return false;
    if (index < steps.length - 1) return move(index + 1);
    if (scope === 'all') await ui.bridge.store.update(data => { data.extensionUi ||= {}; data.extensionUi.guide = { ...data.extensionUi.guide, completed: true }; });
    const download=scope === 'all' && ui.bridge.packages?.required;
    close(); if(download) await ui.bridge.openPackages({focusId:'metro',required:true}); return true;
  }
  async function offer() {
    const prefs = ui.bridge.store.read().extensionUi?.guide || {};
    if(ui.bridge.packages?.required && !ui.state.guideOffered) { ui.state.guideOffered=true; return prefs.completed ? ui.bridge.openPackages({focusId:'metro',required:true}) : start('all'); }
    if (prefs.autoPrompt === false || prefs.completed || ui.state.guideOffered) return false;
    ui.state.guideOffered = true;
    const choice = await ui.ask({ title: '页面讲解 · 查按钮用途', message: '可沿着各页顺读，也可在讲解卡顶部的「查找按钮」直接跳到想看的控件（含专门的隐藏捷径章）。以后随时可从「设置 → 常用设置」或「设置 → 资料与管理」再打开。', choices: [{ id: 'start', label: '查看页面讲解', primary: true }, { id: 'later', label: '稍后再看' }, { id: 'never', label: '不再自动提示' }] });
    if (choice === 'never') await ui.bridge.store.update(data => { data.extensionUi ||= {}; data.extensionUi.guide = { ...data.extensionUi.guide, autoPrompt: false }; });
    return choice === 'start' ? start('all') : false;
  }
  return { start, next, previous: () => move(index - 1), jump:id=>move(steps.findIndex(step=>step.id===id)), close, offer };
}

export function placeGuideCard(target, card, viewport) {
  const clamp = (value, max) => Math.max(8, Math.min(value, Math.max(8, max)));
  const left = clamp(target.left, viewport.width - card.width - 8), top = clamp(target.top, viewport.height - card.height - 8);
  const choices = [{ left, top: target.bottom + 10 }, { left, top: target.top - card.height - 10 }, { left: target.right + 10, top }, { left: target.left - card.width - 10, top }];
  const fits = box => box.left >= 8 && box.top >= 8 && box.left + card.width <= viewport.width - 8 && box.top + card.height <= viewport.height - 8;
  const fit = choices.find(fits); if (fit) return fit;
  const overlap = box => Math.max(0, Math.min(box.left + card.width, target.right) - Math.max(box.left, target.left)) * Math.max(0, Math.min(box.top + card.height, target.bottom) - Math.max(box.top, target.top));
  return choices.map(box => ({ left: clamp(box.left, viewport.width - card.width - 8), top: clamp(box.top, viewport.height - card.height - 8) })).sort((a, b) => overlap(a) - overlap(b))[0];
}

export function revealGuideMechanism(mechanism) {
  const copy = mechanism.parentElement;
  const area = copy.getBoundingClientRect();
  const heading = mechanism.querySelector('summary').getBoundingClientRect();
  const explanation = mechanism.querySelector('p').getBoundingClientRect();
  if (heading.top < area.top || Math.min(explanation.bottom, explanation.top + 36) > area.bottom) {
    copy.scrollTop += Math.round(heading.top - area.top - 4);
  }
}

export function mountGuide(ui, options = {}) {
  const doc=document,hostDoc=ui.bridge.guideHost?.document||doc,view=hostDoc.defaultView;
  const documents=[...new Set([doc,hostDoc])];
  for(const owner of documents)if(!owner.getElementById('ljGuideStyle')){
    const link=owner.createElement('link');link.id='ljGuideStyle';link.rel='stylesheet';link.href=new URL('./guide.css',import.meta.url).href;owner.head.append(link);
  }
  let layer,card,ring,activeStep,priorFocus,frame,lastTarget,blockedBy,mechanismToReveal,actionBusy=false,navigationHint='';
  const stepSelectorText=step=>Array.isArray(step?.target)?step.target.join(','):String(step?.target||'');
  function closeStalePopovers(step){
    const raw=stepSelectorText(step);
    if(step?.open!=='story-peek'&&!raw.includes('story-peek')&&!raw.includes('data-cal-')){
      doc.querySelector('[data-story-peek-popover]:not([hidden]) [data-story-peek-action="close"]')?.click();
    }
    if(!raw.includes('lj-panel-quick-controls')&&doc.querySelector('#lj-panel-quick-controls:not([hidden])')){
      doc.body?.dispatchEvent(new doc.defaultView.Event('pointerdown',{bubbles:true}));
    }
    if(step?.open!=='quick-menu'&&!raw.includes('living-japan-floating-menu')&&hostDoc.querySelector?.('#living-japan-floating-menu:not([hidden])')){
      hostDoc.body?.dispatchEvent(new hostDoc.defaultView.Event('pointerdown',{bubbles:true}));
    }
  }
  const visible=node=>{
    if(!node||node.closest('[hidden],[inert]'))return false;
    const visibility=node.ownerDocument.defaultView.getComputedStyle(node).visibility;
    if(visibility==='hidden'||visibility==='collapse')return false;
    for(let details=node.parentElement?.closest('details:not([open])');details;details=details.parentElement?.closest('details:not([open])'))if(!details.querySelector(':scope > summary')?.contains(node))return false;
    const rect=node.getBoundingClientRect();return Boolean(node.getClientRects().length&&rect.width&&rect.height);
  };
  const modalIn=owner=>[...owner.querySelectorAll('dialog[open]')].filter(visible).at(-1);
  function findVisible(selector){
    if(!selector)return null;
    const owner=activeStep?.surface==='host'?hostDoc:doc,modal=modalIn(owner);
    const hostModal=owner!==hostDoc&&modalIn(hostDoc);
    if(hostModal){blockedBy=hostModal;return null;}
    const editors=[...owner.querySelectorAll('.lj-reader-overlay,.lj-place-editor,[data-material-editor]')].filter(visible);
    return [...owner.querySelectorAll(selector)].find(node=>{
      if(!visible(node))return false;
      if(modal){if(modal.contains(node))return true;blockedBy=modal;return false;}
      const cover=guideCoveringEditor(node,editors);if(cover){blockedBy ||= cover;return false;}return true;
    })||null;
  }
  function targetFor(entry){
    blockedBy=null;
    const resolved=guideStepTarget(entry,findVisible,interfaceMode(ui));
    const cover=blockedBy||(!resolved.target&&modalIn(entry.surface==='host'?hostDoc:doc));
    if(resolved.missing&&cover){
      if(cover.matches('dialog')){
        resolved.target=cover.querySelector('[data-dialog-title],h3,h2')||cover;
        resolved.hint='当前表单仍打开。可以继续阅读本表单的步骤；要看其他界面，请先用表单自己的取消或关闭处理。导览不会替你保存或放弃。';
      }else{
        const reader=cover.classList.contains('lj-reader-overlay'),material=cover.hasAttribute('data-material-editor');
        resolved.target=cover.querySelector(reader?'[data-reader="close"]':material?'[data-me-back]':'[data-place-edit="cancel"]')||cover;
        resolved.hint=reader?'阅读器覆盖了这个入口。请先关闭阅读器，也可略过。':material?'编辑词条时可以继续查看本页的讲解，或先返回详情处理未保存的改动。':'地点编辑页覆盖了入口。原草稿保持不动；可继续编辑，或用取消按提示处理后再看本项。';
      }
    }
    if(resolved.missing&&ui.state.placeEditor?.picker&&!cover){resolved.target=findVisible('[data-lj-map="pick-confirm"],[data-lj-map="pick-cancel"]')||resolved.target;resolved.hint='地图仍在选点。先确认位置或取消选点，再继续。';}
    return resolved;
  }
  function theme(){
    const source=doc.defaultView.getComputedStyle(doc.body);
    layer.dataset.theme=doc.body.dataset.theme||'day';
    for(const name of ['--accent','--on-accent','--panel','--ink','--muted','--soft','--line','--control-line']){const value=source.getPropertyValue(name).trim();if(value)layer.style.setProperty(name,value);}
  }
  function position(){
    frame=null;if(!layer||!activeStep)return;
    const parent=guideLayerHost(hostDoc);if(layer.parentNode!==parent)parent.append(layer);
    theme();
    const {target,missing,hint}=targetFor(activeStep),viewport={width:view.innerWidth,height:view.innerHeight};
    const note=card.querySelector('[data-guide-hint]');
    const status=navigationHint||hint;
    note.hidden=!status;
    if(note.textContent!==status)note.textContent=status;
    const open=card.querySelector('[data-guide="open"]');
    if(open){
      const action=activeStep.open,selector=openSelectors[action];
      const authorLocked=activeStep.authorOnly&&interfaceMode(ui)==='simple';
      open.hidden=!missing||authorLocked||Boolean(ui.state.placeEditor?.picker)||Boolean(selector&&!findVisible(selector));
      if(!selector&&documents.some(modalIn))open.hidden=true;
    }
    const next=card.querySelector('[data-guide="next"]');next.textContent=next.dataset.last==='true'?'完成讲解':'下一项';
    const maxHeight=Math.min(440,viewport.height-16,Math.max(190,viewport.height*.64));
    ring.hidden=!target;
    if(!target){
      card.style.maxHeight=`${maxHeight}px`;
      card.style.left=`${Math.max(8,(viewport.width-card.getBoundingClientRect().width)/2)}px`;
      card.style.top='12px';lastTarget=null;return;
    }
    if(lastTarget!==target){
      lastTarget=target;
      if(!mechanismToReveal)target.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    const rect=guideRectInDocument(target,hostDoc);
    Object.assign(ring.style,{left:`${Math.max(0,rect.left-3)}px`,top:`${Math.max(0,rect.top-3)}px`,width:`${Math.min(viewport.width,rect.width+6)}px`,height:`${Math.min(viewport.height,rect.height+6)}px`});
    const width=card.getBoundingClientRect().width;
    const sideSpace=Math.max(rect.left,viewport.width-rect.right)-18;
    const verticalSpace=Math.floor(Math.max(rect.top,viewport.height-rect.bottom)-18);
    const mechanism=card.querySelector('[data-guide-mechanism]');
    const readableHeight=mechanism?.open?320:0;
    const height=width>sideSpace&&verticalSpace>0?Math.min(maxHeight,Math.max(readableHeight,verticalSpace)):maxHeight;
    card.style.maxHeight=`${height}px`;
    const avoidance=target.closest('dialog[open],.lj-story-peek-pop,#lj-panel-quick-controls,#living-japan-floating-menu')||target;
    const size=card.getBoundingClientRect();
    let box=placeGuideCard(guideRectInDocument(avoidance,hostDoc),size,viewport);
    const x=(rect.left+rect.right)/2,y=(rect.top+rect.bottom)/2;
    if(avoidance!==target&&x>=box.left&&x<=box.left+size.width&&y>=box.top&&y<=box.top+size.height){
      box=placeGuideCard(rect,size,viewport);
    }
    Object.assign(card.style,{left:`${box.left}px`,top:`${box.top}px`});
  }
  const schedule=()=>{
    if(layer&&frame==null)frame=view.requestAnimationFrame(()=>{
      position();
      if(mechanismToReveal?.open)revealGuideMechanism(mechanismToReveal);
      mechanismToReveal=null;
    });
  };
  function hide(){
    if(frame!=null)view.cancelAnimationFrame(frame);frame=null;layer?.remove();layer=card=ring=activeStep=lastTarget=mechanismToReveal=null;
    if(priorFocus?.isConnected)priorFocus.focus({preventScroll:true});priorFocus=null;
  }
  const run=operation=>Promise.resolve().then(operation).catch(error=>ui.notify(error.message||String(error),'error'));
  const session=createGuideSession(ui,{...options,
    currentSettingsTab:()=>doc.querySelector('[data-lj-settings-tab][aria-pressed="true"]')?.dataset.ljSettingsTab,
    canNavigate(next,{samePage,changeTab}){
      if((!samePage||changeTab)&&documents.some(modalIn)){navigationHint='当前表单尚未关闭。请先按它自己的取消或关闭处理，再继续下一篇；导览不会放弃内容。';schedule();return false;}
      return true;
    },onClose:hide,onStep(step,index,count,steps){
      const fromDirectory=hostDoc.activeElement?.getAttribute('data-guide-directory')!=null;
      closeStalePopovers(step);
      activeStep=step;navigationHint='';
      if(!layer){
        priorFocus=doc.activeElement;layer=hostDoc.createElement('div');layer.className='lj-guide-layer';layer.dataset.ljGuide='true';
        ring=hostDoc.createElement('div');ring.className='lj-guide-ring';ring.setAttribute('aria-hidden','true');
        card=hostDoc.createElement('aside');card.className='lj-guide-card';card.setAttribute('role','dialog');card.setAttribute('aria-modal','false');card.setAttribute('aria-label','页面讲解');
        layer.append(ring,card);guideLayerHost(hostDoc).append(layer);
        card.addEventListener('toggle',event=>{
          if(event.target.getAttribute('data-guide-mechanism')==null)return;
          mechanismToReveal=event.target.open?event.target:null;
          schedule();
        },true);
        card.addEventListener('change',event=>{
          const directory=event.target.closest('[data-guide-directory]');if(!directory)return;
          const id=directory.value;
          directory.value=activeStep.id;
          run(()=>session.jump(id));
        });
        card.addEventListener('click',event=>{
          const button=event.target.closest('[data-guide]');if(!button)return;event.stopPropagation();
          const action=button.dataset.guide;
          if(action==='close'){session.close();return;}
          if(action==='open'){
            if(actionBusy)return;actionBusy=true;button.disabled=true;
            run(async()=>{try{await openGuideStep(ui,activeStep,{document:doc,find:findVisible});}finally{actionBusy=false;if(button.isConnected)button.disabled=false;schedule();}});return;
          }
          run(()=>action==='previous'?session.previous():session.next());
        });
      }
      const directory=GUIDE_CHAPTERS.map(chapter=>{
        const topics=steps.filter(topic=>topic.chapterId===chapter.id);
        if(!topics.length)return '';
        const options=topics.map(topic=>`<option value="${ui.esc(topic.id)}" ${topic.id===step.id?'selected':''}>${ui.esc(topic.title)}</option>`).join('');
        return `<optgroup label="${ui.esc(chapter.label)}">${options}</optgroup>`;
      }).join('');
      card.innerHTML=`<header><div><span class="lj-guide-chapter">${ui.esc(step.chapterLabel)}</span><strong>${ui.esc(step.title)}</strong></div><span>${index+1}/${count}</span></header><label class="lj-guide-directory"><span>查找按钮</span><select data-guide-directory>${directory}</select></label><div class="lj-guide-copy"><p>${ui.esc(step.summary)}</p><p class="lj-guide-hint" data-guide-hint role="status" hidden></p>${step.open?'<button type="button" class="lj-button lj-guide-open" data-guide="open" hidden>打开所在界面</button>':''}<details class="lj-guide-mechanism" data-guide-mechanism><summary>细看具体怎么生效</summary><p>${ui.esc(step.text)}</p></details></div><footer><button type="button" class="lj-button" data-guide="close">结束讲解</button><button type="button" class="lj-button" data-guide="previous" ${index?'':'disabled'}>上一项</button><button type="button" class="lj-button primary" data-guide="next" data-last="${index===count-1}">下一项</button></footer>`;
      lastTarget=mechanismToReveal=null;position();card.querySelector(fromDirectory?'[data-guide-directory]':'[data-guide="next"]').focus({preventScroll:true});
    }});
  const escape=event=>{if(documents.some(modalIn))return;if(layer&&event.key==='Escape'){event.preventDefault();event.stopPropagation();session.close();}};
  const observers=[];
  for(const owner of documents){
    owner.addEventListener('keydown',escape);owner.addEventListener('scroll',schedule,true);owner.defaultView?.addEventListener('resize',schedule);
    // LJ-R1-GUIDE-OBSERVE: the iframe may temporarily have no body during a layout change.
    const observeRoot = owner.body || owner.documentElement;
    if (observeRoot && owner.defaultView?.MutationObserver) {
      const observer=new owner.defaultView.MutationObserver(records=>{if(layer&&records.some(record=>!layer.contains(record.target)))schedule();});
      observer.observe(observeRoot,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','open','class','aria-pressed','style','disabled','title','aria-disabled','aria-label','aria-description','aria-describedby']});observers.push(observer);
    }
  }
  return {...session,destroy(){session.close();observers.forEach(observer=>observer.disconnect());for(const owner of documents){owner.removeEventListener('keydown',escape);owner.removeEventListener('scroll',schedule,true);owner.defaultView?.removeEventListener('resize',schedule);}}};
}
