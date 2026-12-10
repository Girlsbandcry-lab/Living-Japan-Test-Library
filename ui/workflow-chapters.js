const step = (id, title, text, action, params = {}, options = {}) => ({ id, title, text, action, params, ...options });
const scene = '4月12日，傍晚18:00，小雨。我们在示例县示例市木窗咖啡店。';
const rainScene = '4月12日，傍晚18:00。我们在示例县示例市木窗咖啡店，走到雨天檐下。天气：小雨。';
const dryScene = '7月12日，下午15:00。我们在示例县示例市木窗咖啡店，望向雨天檐下。天气：晴朗。';
const multiPlaceScene = '4月12日，傍晚18:00，小雨。我们先路过示例县示例市林荫庭院，最后走进示例县示例市木窗咖啡店坐下。';
// LJ-WORKFLOW-CONTENT-20261204
const overnightScene = (day, time) => `2026年11月${day}日，${time}。我们在示例县示例市木窗咖啡店，等夜场散席。`;
const overnightEntry = 'demo-overnight';

const macroStep = step('macro', '回自己酒馆时，确认一下 {{livingjapan}} 在不在', '打开新角色卡时，先选现代或架空历法，再选时间地点栏的样式。确认后，背景宏和定位规则会一起写入角色书。以后可以在「设置 → 常用设置」切换。', 'illustration', {
  kind: 'macro',
  kicker: '回真实酒馆前的最后一步核对',
  title: '怎么确定背景资料真的喂给了写作 AI？',
  stages: [
    { title: '开启前置世界书', text: '在预设中开启 World Info (↑Char)（角色定义之前）。自己建条目时，把 {{livingjapan}} 放在这个位置，设为蓝灯常驻并勾选「忽略预算」。' },
    { title: '瞄一眼小山雀醒着没', text: '小山雀睁着眼就代表「提示注入」开着。像平时一样写剧情或直接发消息就行。' },
    { title: '写完回诊断对账', text: '生成完打开「诊断 → 上一轮实际记录」，或者在酒馆后台看当轮发出的完整 Prompt，一眼就能核对真塞了哪些文字。' },
  ],
}, { surface: 'illustration' });

export const WORKFLOW_CHAPTERS = [
  {
    id: 'interface', label: '顺着一句聊天看背景怎么跟场',
    summary: '写一句进咖啡店避雨的剧情，看看扩展读懂了什么、AI 动笔前能拿到哪些细节。',
    steps: [
      step('purpose', '先认个门：今天拿木窗咖啡店当例子', '这是独立演示区，怎么点都不会弄乱你自己的存档。看到橘色框时，你可以亲手点框住的真按钮，也可以直接按小窗里的蓝色按钮看自动示范，看完再点「下一步」。', 'map.select', { entity: 'cafe' }),
      step('story', '像平时跑团写文一样说清时间和地方', '看底下聊天框这句：几月几号、几点钟、下什么雨、进了哪家店，顺着剧情自然写就行，不用背格式。', 'host.chat', { text: scene }, { surface: 'host' }),
      step('read', '去诊断看一眼：它读懂这句了吗？', '点开「诊断」，最上面四格直接摊开刚读到的日期、时刻、天气和所在地点——木窗咖啡店、18:00、小雨全对上了。', 'diagnostic.preview'),
      step('assembled', '再看 AI 动笔前实际会收到什么', '切到「提示词全文」，这里就是替本轮打包好的 <background_element> 背景文字。真在酒馆聊完一轮，随时能切到「上一轮实际记录」复盘当时喂了什么。', 'diagnostic.show', { tab: 'prompt' }),
      step('pages', '顶部五个入口各管一摊事', '「地图」查方位算路程，「地区」顺着行政区和楼宇翻店铺，「词条」管多处共用的时令与环境描写，「诊断」专门对账查漏，右边齿轮进「设置」调布局、日夜和读取规则。', 'settings.open', { tab: 'common' }),
      step('entry', '回聊天后，全靠这只雪见团子小山雀', '左键单击小山雀打开大面板，双击它直接暂停或恢复提示注入。电脑右键、手机长按小山雀会弹出快捷菜单，五档提示词和周边倾向随手就能切。', 'host.quickMenu', {}, { surface: 'host' }),
    ],
  },
  {
    id: 'map', label: '在地图找店、筛有稿与算路程',
    summary: '搜出木窗咖啡店，试试「有稿」筛选，再算一段走到林荫庭院的路程塞进聊天框。',
    steps: [
      step('search', '直接搜店名、别名或场所类型', '在地图搜索框输入「木窗咖啡店」。结果列表的序号和地图圆点一一对应；首都圈结果多时，还能先缩窄行政区，或点「总」让镜头罩住整页结果。', 'map.search', { query: '木窗咖啡店' }),
      step('choose', '点店名定位，顺便看清它的上下级', '点一下店名，镜头会滑过去并切出店铺卡片。只想偷瞄一眼位置不想换掉当前卡片的话，点行尾的小图钉就行。', 'map.select', { entity: 'cafe' }),
      step('reading-filter', '点一下「有稿」，只留真写了描写的点', '地图点位密的时候，开一下「有稿」会把没写独立常驻正文和专属词条的背景点淡化掉——光标了收藏金星或只有通用类型词条的点不会冒充有稿，找精修舞台特省眼。', 'map.readingFilter', { enabled: true }),
      step('full', '嫌侧栏挤？切全地图敞开看街区', '全地图把视野全让给画布，照样能搜点、切电车档／舞台档／选材档／全览档和算路线。看够了，横版点顶栏「退出全图」，竖版和手机点左上角「返」就能回来。', 'map.full', { open: true }),
      step('append', '点「＋追加」，省得手打省市区前缀', '点一下「＋追加」（或者直接双击店名大标题），聊天框里会自动填好带行政区和所属建筑的完整称呼，接着往下写剧情就行。', 'map.append', {}, { surface: 'host' }),
      step('origin', '准备转场：把咖啡店设为起点', '点「设为起点」，路线条会先记下从木窗咖啡店出发，接下来放心去挑目的地。', 'map.origin'),
      step('other-place', '再去挑目的地：林荫庭院', '选中林荫庭院后，卡片切到了庭院，但起点还稳稳记着刚才的木窗咖啡店。', 'map.select', { entity: 'court' }),
      step('destination', '把林荫庭院设为终点', '点「设为终点」，起终点就凑齐了。写返程戏时不用重选，点中间的「⇄」就能一秒对调起终点。', 'map.destination'),
      step('travel', '挑出行方式，看大概要走几分钟', '切到「步行」就能看到预估耗时；写角色开车或骑车时切对应按钮就行，同一车站楼内还会自动算楼内步行。', 'map.travel', { mode: 'walking' }),
      step('depart', '点「出发」，把移动路线直接带进聊天', '点一下出发按钮，底下聊天框就添好了起终点、交通方式和参考耗时，改顺口再发给酒馆即可。', 'map.depart', {}, { surface: 'host' }),
      step('favorite', '常据点存进「四个常用地点」，下次一键回城', '把高频据点绑进地图边上的 4 个快捷槽并起个顺口短名，以后在地图随手一按「木窗」就能瞬移回来。', 'settings.set', { scope: 'favorite', index: 0, entity: 'cafe', label: '木窗', save: true }),
    ],
  },
  {
    id: 'locations', label: '顺着楼宇翻店铺、读正文与标收藏',
    summary: '从庭院会馆钻进下辖店铺，读常驻描写，试试星标收藏和单点隐藏。',
    steps: [
      step('hall', '在「地区」页看建筑的真实空间归属', '这里选中的是庭院会馆。看标题上方的路径条，一眼就能看清它坐落在示例市 › 林荫庭院里面。', 'browse.locate', { entity: 'hall' }),
      step('children', '点「下辖」，钻进这栋楼里面看有哪些店', '点带拐角箭头的「下辖」按钮，会馆肚子里的两家咖啡店就全列出来了。逛百货大楼、地下街或车站商业体也是这么一层层往里钻。', 'browse.children', { entity: 'hall' }),
      step('cafe', '点进木窗咖啡店核对详情', '同名连锁店分不清是哪家分店时，看一眼这里的行政区和上级建筑路径就绝不会认错门。', 'browse.locate', { entity: 'cafe' }),
      step('read', '动笔写进店前，先翻翻这家店的常驻正文', '卡片上的一句话简介是给你认门和凑周边名录用的；点开正文才能读到窄柜台、木窗长桌和隔断木架这些具体陈设。', 'place.read', { entity: 'cafe' }),
      step('return', '顺着顶部路径条退回上一层会馆', '点路径上的「庭院会馆」就能退回楼宇清单，顺手去逛同一层里的其他邻店。', 'browse.locate', { entity: 'hall' }),
      step('star', '常写的宝藏店点颗 ★ 收藏起来', '点亮收藏星之后，除了地图上有醒目星章，系统在有限名额里挑「附近场所」或「下辖场所」时也会优先给收藏店留位。', 'browse.favorite', { entity: 'cafe', value: true }),
      step('map-star', '回地图瞧一眼，标题旁已经挂上金星', '在地图卡片标题旁也能直接点这颗星开关收藏，两边的状态实时互通。', 'map.select', { entity: 'cafe' }, { target: '[data-map-title].lj-title-favorite' }),
      step('hide', '哪家店跟你的世界观设定冲突？点「隐藏」雪藏它', '隐藏后地图不画它、写作也不自动带出它的资料，但记录还在「地区」目录里躺着，不会真删丢。', 'browse.hidden', { entity: 'cafe', value: true }),
      step('restore', '随时再点一下就能放出来恢复营业', '解除隐藏后，它立马重回地图，之前点的收藏星和写过的改稿全都完好无损。', 'browse.hidden', { entity: 'cafe', value: false }),
    ],
  },
  {
    id: 'edit', label: '亲手在会馆里新开一间自建书屋',
    summary: '从零建一处新地点，去地图扎个落点坐标，再写好一句话简介与常驻正文。',
    steps: [
      step('new', '在作者模式下点「＋新增」开张空白草稿', '「地点资料」「附加词条」「正文与介绍」三页共用同一份草稿，来回翻页不会丢字，全部填妥最后点一次保存就行。', 'place.open', { isNew: true, tab: 'data' }),
      step('identity', '填好店名、选准主要类型，再挂到会馆名下', '店名填「临街小书屋」，类型选书店，直接上级选「庭院会馆」。若想留日文原名备查可填「原名」（原名只留档，不参与搜索与激活），常用简称则填进「额外完整名称」。', 'place.fill', { fields: { name: '临街小书屋', fullNames: '临街小书屋' }, parent: 'hall', type: '书店' }),
      step('pick', '点「选点」，亲自去地图上给书屋挑个铺面位置', '进入地图选点模式后，拖放画布看准临街一侧点一下就能扎下临时图钉，点歪了随时重点。', 'place.pick'),
      step('back', '点「确认此位置」把坐标揣回草稿', '确认位置只会把经纬度写回刚才那份草稿，之前填好的店名和上级稳稳留着。', 'place.confirmPosition', { longitude: 139.7042, latitude: 35.6899 }, { practice: true }),
      step('text', '分开填好「一句话介绍」和「常驻正文」', '一句话简介负责在地图卡片和周边名录里露脸；常驻正文写书架、过道和靠窗阅读桌，人物真走进书屋时才会整段喂给 AI。', 'place.fill', { fields: { summary: '会馆临街一侧的小书屋，靠窗设有阅读座位。', body: '临街小书屋在会馆一层，书架沿墙排开，中央留出通道。玻璃窗旁放着两张阅读桌，门口与会馆走廊相接。' }, tab: 'text' }),
      step('save', '点「保存并返回」，新书屋正式落户会馆下辖', '保存后自动回到详情页。以后想从几万个点里快速捞出自己新建或改过的店，勾一下搜索框旁的「只看更改」就全出来了。', 'place.save'),
      step('reopen', '重新点开编辑，核对刚存下的简介与正文', '刚写的两段文字都已经存稳了。内置地点要是改乱了也不用慌，编辑页里随时能单栏或整处「恢复内置资料」。', 'place.open', { entity: 'new', tab: 'text' }),
    ],
  },
  {
    id: 'bindings', label: '给店铺挂上多处共用的雨天词条',
    summary: '把公共词条「雨天檐下」挂到木窗咖啡店身上，试试聊到店名自动带出它。',
    steps: [
      step('open', '打开木窗咖啡店的「附加词条」页签', '像店门口屋檐避雨、老木窗长桌这类好多家店都能复用的环境描写，不用每家店重写一遍，直接挂公共词条最省力。', 'place.open', { entity: 'cafe', tab: 'bindings' }),
      step('add', '点「＋添加词条」去公共库挑货', '知道词条名就直接搜，想慢慢逛就按天象、户外、店铺、节庆四大类一层层点进去看。', 'bindings.add'),
      step('choose', '搜出并勾上「雨天檐下」', '勾上的项目会暂存在「已勾选」里，就算你接着翻页或换词搜别的词条，刚打的勾也不会丢。', 'bindings.choose', { material: 'rain' }),
      step('complete', '点「完成选择」，把待选词条装进店铺草稿', '回到地点的附加词条清单后，能看到「雨天檐下」已经排进列表了，记得最后还要保存地点才算正式挂好。', 'bindings.complete'),
      step('preview', '点「预览」通读一遍，看跟这家店搭不搭', '预览不受当前聊天天气限制，随时能把晴雨昼夜各版本翻出来检查。哪天暂时不想在这家店带出它，点「暂停」就行，不影响别的店继续用。', 'bindings.preview', { material: 'rain' }),
      step('save', '点「保存并返回」，让挂接关系正式生效', '存好之后，只要剧情踩中木窗咖啡店（或它下面两层之内的子地点），系统都会自动去核对这条「雨天檐下」能不能带出来。', 'place.save'),
      step('scene', '在聊天框写一句下雨天进木窗咖啡店', '注意看，这句聊天里压根没提“屋檐”两个字，只写了小雨和木窗咖啡店。', 'host.chat', { text: scene }, { surface: 'host' }),
      step('result', '去诊断看结果：「雨天檐下」跟着咖啡店一起出来了', '因为挂接关系已经建好，认出咖啡店时就会顺带把挂在它身上的达标公共词条一并打包喂给 AI。', 'diagnostic.preview', { material: 'rain', matched: true }),
    ],
  },
  {
    id: 'packages', label: '顺藤摸瓜改一段多处共用的词条正文',
    summary: '直接从店铺草稿跳去改公共词条，存好后再一键原路退回店铺。',
    steps: [
      step('place', '在咖啡店的「附加词条」里找到「木窗与长桌」', '审地点时经常顺眼看到挂着的某条公共描写还不够细，不用关掉草稿重头去词条页大海捞针。', 'place.open', { entity: 'cafe', tab: 'bindings' }),
      step('read', '先点「预览」认准版本：改它是全店联动生效的', '提醒一句：如果某个细节只有木窗咖啡店一家独有，该写进店铺自己的常驻正文；放公共词条里改，所有挂了它的店都会一起读到新稿。', 'bindings.preview', { material: 'wood' }),
      step('go-material', '点「编辑 ↗」直达词条编辑页，顶栏留着回城票', '跳过来后留意顶栏暖金色的「← 返回地点编辑」横条——刚才那份地点草稿给你原封不动看管着呢。', 'bindings.edit'),
      step('edit', '把窗边长桌朝向庭院步道的细节补进去', '进入编辑框直接添改文字。随时可以点「对照原文」参考内置底稿是怎么写的。', 'material.edit'),
      step('save', '点「保存修改稿」，只更新当前这一版词条', '存好立马生效。以后要是后悔了，点「恢复原版」就能撤回个人改稿。', 'material.save', { text: '木框窗旁摆着一张长桌，桌面留出写字和放杯子的空处。靠窗座位朝向庭院，坐下后可以看见窗外的步道。' }),
      step('return', '点顶栏「← 返回地点编辑」，一秒回到刚才的咖啡店', '不用重新翻地区目录，直接回到离开前正预览着的那一行。', 'material.returnPlace'),
      step('verify', '再点开预览瞧瞧：新补的庭院步道已经写进去了', '公共词条和具体店铺之间来回串门修稿就是这么顺畅。', 'bindings.preview', { material: 'wood' }),
    ],
  },
  {
    id: 'conditions', label: '给词条卡准月份、时段和天气门槛',
    summary: '给「雨天檐下」加上四月傍晚小雨的适用条件，对比四月小雨与七月大晴天的取舍。',
    steps: [
      step('reader', '在词条页打开「雨天檐下」的正文阅读器', '大晴天进店要是还塞一段屋檐滴水就穿帮了，所以我们来给这段文字卡上准确的天气和时段条件。', 'material.reader', { material: 'rain' }),
      step('keyword', '顺手给它填个「独立有效词」', '把「雨天檐下」写进独立有效词后，哪怕剧情没去挂了它的咖啡店，只要台词或叙述直接提到「雨天檐下」且天气时段达标，也能单独唤出这段描写。', 'material.keywords', { keywords: ['雨天檐下'] }),
      step('open', '展开「资料信息」，点开「编辑适用条件」', '这里还能顺便调「提示词标题模式」（正式展示全名／跟随所属分类名合并／隐藏标题纯正文）。现在我们先聚焦下面的时间天气条件。', 'conditions.open'),
      step('fill', '卡死在 4 月、15:00–20:59、小雨、不限地域', '留空的项代表不限制；但凡填上去的月份、时段和天气就必须全部同时对上才放行。', 'conditions.fill', { months: [4], startTime: '15:00', endTime: '20:59', weatherTypes: ['light_rain'], regionId: 'unrestricted' }),
      step('save', '点「保存」锁好这套触发门槛', '条件存好后立即接管判断，正文内容本身不用重存。', 'conditions.save'),
      step('match', '第一场戏：4 月 18:00 下小雨，人物走到雨天檐下', '月份、傍晚时刻和小雨三条全中，去看看诊断怎么判。', 'host.chat', { text: rainScene }, { surface: 'host' }),
      step('included', '完全对上，「雨天檐下」顺利入选本轮提示词', '在诊断结果里能清楚看到它已带出。', 'diagnostic.preview', { material: 'rain', matched: true }),
      step('change', '第二场戏：挪到 7 月 15:00 大晴天，哪怕台词硬提「雨天檐下」', '故意保留触发词，只把季节和天气改成盛夏晴天，看门槛拦不拦得住。', 'host.chat', { text: dryScene }, { surface: 'host' }),
      step('excluded', '稳稳拦住！条件未到绝不强塞雨景', '诊断里能查到候选曾被唤醒，但因月份、时段与天气不符被标记为「条件未到」自动刷掉，彻底杜绝晴天漏雨的穿帮。', 'diagnostic.preview', { material: 'rain', matched: false }),
    ],
  },
  {
    id: 'places', label: '调周边店铺配额、五档写法与回看层数',
    summary: '实测把同楼邻店配额关成 0，再用快捷菜单切到「细写」档并调整回看 AI 层数。',
    steps: [
      step('scene', '先拿默认设置跑一遍木窗咖啡店场景', '聊天内容不变，我们先看默认情况下提示词里除了木窗咖啡店还会顺带捎上谁。', 'host.chat', { text: scene }, { surface: 'host' }),
      step('before', '全文里顺手带出了同会馆的邻店「石阶咖啡角」', '因为两家店同属庭院会馆，默认周边展开会把同层邻店的名字和一句话简介列进「附近场所」供 AI 备查。', 'diagnostic.preview', { tab: 'prompt' }, { passages: [{ label: '同楼邻店', text: '石阶咖啡角' }] }),
      step('zero', '这场只想专心写店内对手戏？把精品咖啡馆附近名额设为 0', '进「设置 → 地点设置 → 附近与下辖地点分类名额」，平时切「场景倾向」（8 套内置场景或自存个人方案）就能一键换整套配额；单改某一类为 0 时（旁会亮起暖铜色微调圆点），连收藏店也不会再往周边名单里塞。', 'settings.set', { scope: 'quota', key: 'in.dining.cafe-sweets.boutique-cafe', value: 0 }),
      step('result', '再刷预览：邻店干净收起，木窗咖啡店自家正文还在', '配额只管顺带列出的周边和下辖名单，绝不会误伤人物当前站着的主舞台正文。', 'diagnostic.preview', { tab: 'prompt' }, { passages: [{ label: '主舞台常驻描写', text: '木窗咖啡店开在庭院会馆临街的一侧' }] }),
      step('quick', '同一份素材，五档「外围提示词强度」决定让 AI 怎么用', '打开快捷菜单看这五档：「背景」只当客观备查；「简写」一笔带过；「标准」自然融入日常动作；「细写」放慢镜头写足光影陈设；「引导」允许借天气、周边去处或当期活动顺势推着剧情往下走。', 'host.quickMenu', {}, { surface: 'host', target: '#living-japan-floating-menu .lj-entry-wrapper' }),
      step('detailed', '点一下切成「细写」，当场生效不用另点保存', '外围档位和下面的「周边倾向」场景都是即点即存，边聊边换节奏特别顺手。', 'host.quickMode', { mode: 'detailed' }, { surface: 'host' }),
      step('sync', '进「常用设置」看一眼，外围提示词已经同步成「细写」了', '点旁边的「✎ 编辑」还能直接展开改写前后引导语、另存新档位或恢复内置默认。', 'settings.open', { tab: 'common' }, { target: '[data-settings-common="wrapperMode"]' }),
      step('history', '把「回看 AI 回复层数」改成 2，省得每轮重复敲地名', '设为 2 后，就算你这轮只写了对话没提地名，程序也会自动往上翻最近 2 层 AI 回复（比如状态栏里的 <time_loc>）找回当前场景；填 0 则严格只读本轮输入。', 'settings.set', { scope: 'reading', key: 'historyDepth', value: 2 }),
      step('save', '点底部「保存修改」存好读取设置', '读取设置这一页支持改完几项后统一按一次保存。', 'settings.save', { scope: 'reading' }),
      step('prompt', '回「提示词全文」验收：首尾说明已经换成细写要求了', '开头和结尾的包裹引导语都已切到「细写」口径，中间夹着本轮挑好的环境素材。', 'diagnostic.preview', { tab: 'prompt' }),
    ],
  },
  {
    id: 'check', label: '资料没带出来？三步排错揪出卡点',
    summary: '故意写一句漏掉行政区的店名，用诊断定位原因、补齐后再一路追查到正文与宏。',
    steps: [
      step('missing', '故意踩个常见坑：只写「木窗咖啡店」，前文也没提在哪个区市', '为了防止全国各地同名小店乱串台，普通店铺需要配对所属行政区（同句前后或回看的 AI 回复里有就行）。看看完全没区市时会怎样。', 'host.chat', { text: '4月12日，傍晚18:00，小雨。我们走进木窗咖啡店。', clearHistory: true }, { surface: 'host' }),
      step('reason', '打开诊断一眼看穿死因：「未读到地点对应的行政区」', '不用瞎猜是不是词条坏了——「所在地点」格子里直接用大白话写明了缺行政区配对。', 'diagnostic.preview'),
      step('source', '拿不准前文到底扫了哪几段？切到「读取通道」看证据', '这里会把本轮输入、回看了几层 AI 回复、命中了哪个优先标签（如 time_loc）全摊开给你查账。', 'diagnostic.show', { tab: 'channels' }),
      step('settings', '点通道右上角还能一键跳去对应的读取设置栏', '要是你的卡用了自定义状态栏标签，点过来就能添进优先标签；这次纯粹是聊天漏写了区市，回输入框补几个字就好。', 'diagnostic.openSettings', { channel: 'IN' }),
      step('correct', '在聊天框补上「示例县示例市」（放店名前后都认）', '用地图「＋追加」会自动帮你带上标准行政区前缀；自己手写剧情时，同一句里区市放前面或后面都能配对成功。', 'host.chat', { text: scene }, { surface: 'host' }),
      step('retry', '再点「刷新预览」：木窗咖啡店稳稳认出来了！', '日常调试看「当前聊天预览」，小日历试戏看「日历沙盘试算」，真发消息生成完对账看「上一轮实际记录」，三份账本互不覆盖。', 'diagnostic.preview'),
      step('text', '在「词条结果」里点任意词条名，当场就能翻看正文', '如果某条显示「被关掉」或「没写正文」，行尾还会给你准备暖金色直达按钮，点过去开开关或补完稿再退回来重刷就行。', 'diagnostic.openResult', { material: 'wood' }),
      step('whole', '退回「提示词全文」确认「木窗与长桌」已在里头', '遇到复杂疑难想找作者或朋友帮忙看时，切到隔壁「原始 JSON」一键复制结构化记录发过去最清楚。', 'diagnostic.preview', { tab: 'prompt' }, { passages: [{ label: '木窗与长桌', text: '木窗和长桌构成靠窗一侧的连续座位' }] }),
      macroStep,
    ],
  },
  {
    id: 'save', label: '备份心血改稿、管资料包与查更新',
    summary: '换设备或大改前导出一份个人备份，分清扩展程序更新与地区资料包管理。',
    steps: [
      step('entry', '换设备、清缓存或大修前，先来「资料与管理」存个档', '手头要是有还没点保存的地点或词条草稿，记得先回那边存妥，再来点「导出个人配置与点位」。', 'settings.open', { tab: 'backup' }, { target: '[data-settings-action="export"]' }),
      step('export', '导完点一下「保存备份文件」落到硬盘里才踏实', '自建地点、改过的正文、词条开关、收藏与隐藏全打包在这份轻量 JSON 里（几十兆的公共地图底包不会冗余塞进去）。', 'illustration', { kind: 'export', title: '三步把个人心血稳稳存好', stages: [ { title: '先把手头草稿存盘', text: '正在编辑的地点、词条或读取设置先点保存，确保最新改动已入库。' }, { title: '生成备份快照', text: '在「设置 → 资料与管理」点「导出个人配置与点位」。' }, { title: '保存到好找的文件夹', text: '若浏览器没自动弹出下载，点旁边的「保存备份文件」链接存好 JSON。' } ] }, { surface: 'illustration' }),
      step('import-preview', '导回备份前会先给你看差异预览，绝不闷头硬盖', '选好备份文件后，可以先看清新增几处、覆盖几处、有没有暂时对不上号的旧稿，确认无误再合并。', 'illustration', { kind: 'import', title: '恢复备份心里有底', stages: [ { title: '点「导入备份」选 JSON', text: '挑出之前留好的个人备份文件。' }, { title: '核对增改与覆盖清单', text: '预览窗会列明哪些自建点是新增、哪些同编号改稿会覆盖当前版本。' }, { title: '确认合并，旧稿不丢', text: '就算有旧版编号变动的孤儿稿，也会安全收进「未对应旧稿」区留底。' } ] }, { surface: 'illustration' }),
      step('import-result', '导完去熟悉的常去店铺瞄一眼，确认收藏和改稿就位', '不要同时开着两个酒馆标签页改同一套库，免得旧页面的缓存盖掉新改的内容。', 'illustration', { kind: 'import', title: '恢复后随手验一眼', stages: [ { title: '留意导入完成提示', text: '看一眼顶部状态条有没有提示存在未对应旧稿。' }, { title: '抽查常写地点', text: '去「地区」勾上「只看更改」，一眼就能核对个人改稿和自建点全回来了。' }, { title: '留好原备份文件', text: '重要节点多留一份带日期的 JSON，随时能回滚。' } ] }, { surface: 'illustration' }),
      step('program', '扩展界面功能和引擎升级走「检查程序更新」', '程序更新和地图数据包是分开的：升程序不会冲掉你的个人改稿与已下载的地图包。', 'illustration', { kind: 'updates', title: '升级扩展本体', stages: [ { title: '点「检查程序更新」', text: '看远端正式分支有没有发新版本。' }, { title: '按需点「更新并刷新」', text: '更新成功后，酒馆会自动刷新并加载新版本。' }, { title: '个人存档原样保留', text: '你的设置、收藏和改稿存在独立用户存储里，不会被版本升级清空。' } ] }, { surface: 'illustration' }),
      step('packages', '下首都圈 53 万点位或切其他时代板块，进「地区资料包」', '除了现代日本首都圈，这里还能切换另外 19 套世界与历史舞台板块，各板块的个人地点互不串档。', 'illustration', { kind: 'packages', title: '管理地区资料包与切换舞台板块', stages: [ { title: '点「地区资料包」打开管理窗', text: '查看首都圈等资料包的下载进度、版本号与启用状态。' }, { title: '下载并启用所需地区', text: '首次使用下载完成后点启用，回到地图即可检索完整点位。' }, { title: '多舞台独立存档', text: '切换到其他时代或世界板块时，现代日本板块的收藏和自建点依然原封不动留着。' } ] }, { surface: 'illustration' }),
      step('return', '以后哪块忘了，随时回这里单点那一章复习', '在「常用设置」顶上可一键重开完整导览与讲解，想挑单章复习也在「资料与管理」最底下候着。', 'settings.open', { tab: 'backup' }, { target: '[data-settings-action="workflow-chapter"]' }),
    ],
  },
];

const overnightChapter = {
  id: 'overnight', label: '让深夜戏跨过零点也不掉线',
  summary: '给咖啡店设一场周六 22:00 到次日 06:00 的夜场专属词条，实测过午夜与日本 25:10 深夜写法。',
  steps: [
    step('overnight-entry', '找到木窗咖啡店底下的专属词条「夜场散席」', '地点详情往下滑就是「点位专属条件词条」——专门放只在这家店特定日子、时段或天气才冒出来的独家戏份。', 'place.exclusive', { entity: 'cafe', entryId: overnightEntry }),
    step('overnight-editor', '点「编辑」看它的跨夜时段：周六 22:00 至次日 06:00', '开始时刻晚于结束时刻时，系统自动懂这是跨过零点的营业夜场（比如周六深夜一直开到周日天亮前）。', 'place.exclusive', { entity: 'cafe', entryId: overnightEntry, openEditor: true }),
    step('overnight-save', '把起止月日都锁在 11-28，做成 11 月 28 日周六当晚限定场', '点「保存并关闭」回到店铺详情。这家店平时的常驻正文照常保留，夜场词条只在条件合上时额外叠加上去。', 'place.exclusive', { entity: 'cafe', entryId: overnightEntry, saveDates: ['11-28', '11-28'] }),
    step('overnight-late', '先试周六当晚 23:10：刚过开场时间', '聊天框写 2026 年 11 月 28 日 23:10，等夜场散席。', 'host.chat', { text: overnightScene(28, '23:10') }, { surface: 'host' }),
    step('overnight-late-result', '命中！提示词里已经加上只留靠窗一排灯和收空杯的细节', '常驻描写和这条夜场专属描写一起排进了「地点详情」。', 'diagnostic.preview', { tab: 'prompt', exclusive: overnightEntry, matched: true }, { passages: [{ label: '留灯和收杯', text: '咖啡店只留入口和靠窗一排灯。店员把空杯收回柜台' }] }),
    step('overnight-next', '时针滑过零点，来到次日（11 月 29 日周日）凌晨 01:10', '或者日本深夜节目常写的「11月28日 25:10」也会自动换算到这里。看看翻过日历页后，昨晚开的那场夜戏还在不在？', 'host.chat', { text: overnightScene(29, '01:10') }, { surface: 'host' }),
    step('overnight-next-result', '稳稳续上！周日凌晨 01:10 依然归属周六晚那场夜戏', '跨夜时段会把次日凌晨算回开场那晚的日期和星期，不会一过 00:00 就突然断片。', 'diagnostic.preview', { tab: 'prompt', exclusive: overnightEntry, matched: true }, { passages: [{ label: '留灯和收杯', text: '咖啡店只留入口和靠窗一排灯。店员把空杯收回柜台' }] }),
    step('overnight-early', '反过来拨回 11 月 28 日周六自己的凌晨 01:10 试试', '同样是 28 号加上 01:10，但这会儿其实是周五晚场的尾巴，周六晚上的夜场根本还没开张呢。', 'host.chat', { text: overnightScene(28, '01:10') }, { surface: 'host' }),
    step('overnight-early-result', '滴水不漏：周五后半夜不会误触周六晚的限定夜场', '全文只保留咖啡店平时的常驻陈设，收杯留灯的夜场词条被精准排除。', 'diagnostic.preview', { tab: 'prompt', exclusive: overnightEntry, matched: false }, { passages: [{ label: '平时的常驻描写', text: '木窗咖啡店开在庭院会馆临街的一侧' }] }),
  ],
};

const tipsChapter = {
  id: 'tips', label: '隐藏操作与顺手捷径',
  summary: '把界面里不看说明书很难自己撞见的高效手势、双击暗门和防串台机制一次摸透。',
  steps: [
    step('tip-bird', '暗门 1：小山雀能双击秒睡、贴四边探头，还能秒切周边倾向', '除了左键开面板、右键（手机长按）开这个菜单，平时在聊天界面直接「双击小山雀」就能当场暂停或恢复注入；嫌挡视线就把它拖到屏幕任意一边松手，闲置一秒它会自动缩进屏边只露半个小脑袋！菜单里的「周边倾向」还能一键切换日常、逛街等 8 套周边配额方案。', 'host.quickScene', { scene: 'daily' }, { actionLabel: '试试切换周边倾向', surface: 'host', target: '#living-japan-floating-menu [data-quick-scene]' }),
    step('tip-keep-bird', '暗门 2：开面板也能留着小山雀，拉乱窗口双击边框秒复原', '默认开大面板时小山雀会退居幕后；想让它一直陪在旁边，把「打开面板时同时保留小山雀」勾上就行。另外：电脑窗口拉歪了双击窗口边缘缩放柄、竖版或手机地图上下比例拖乱了双击中间双线分隔条，都能一秒弹回默认舒服尺寸！', 'settings.open', { tab: 'common' }, { actionLabel: '查看保留小山雀开关', target: '[data-settings-common="keepBirdWithPanel"]' }),
    step('tip-double-title', '暗门 3：不用找追加键，直接双击店名大标题就能塞进聊天框', '在地图选中地点后，对着卡片上的店名大标题（或者地图上的点位）直接双击，带省市区和上级楼宇的标准全名就进了输入框！竖版和手机搜地点时，点第一下行尾会亮起「· 再点开卡」，2.5 秒内再点同一行直接展开详情；地图边上的空常用槽也能点一下直接存入当前地点。', 'map.doubleClickAppend', { entity: 'cafe' }, { actionLabel: '示范双击标题追加', surface: 'host' }),
    step('tip-reading-filter', '暗门 4：点亮「有稿」筛掉纯背景点，跳远了还能连退 5 步视野', '首都圈几十万个点看花眼时，点一下地图工具区的「有稿」，没写独立正文和专属词条的点会立刻淡化退后（光标了收藏金星或只有通用类型词条的点绝不混进来充数）。搜点或点路径跳远以后，旁边还会自动浮出「↶ 回上一视野」，最多能连退 5 步回到刚才逛的街口。', 'map.readingFilter', { enabled: true }, { actionLabel: '点亮「有稿」筛选', practice: true }),
    step('tip-single-focus', '暗门 5：一句写好几处或连按追加？自动认最后一处防串景', '看底下聊天框：先写了路过「林荫庭院」，后写了走进「木窗咖啡店」。不用怕两处室内外描写混在一起打架——同一轮或连续追加多个有效地点时，系统只激活最后那一处有效地点！', 'host.chat', { text: multiPlaceScene }, { surface: 'host', actionLabel: '填入双地点示例句' }),
    step('tip-single-focus-proof', '去诊断看证据：「先写林荫庭院，后写木窗咖啡店，采用后者」', '「所在地点」底下把取舍过程交代得明明白白。同理，AI 状态栏 <time_loc> 若写了 Next Location 转场目标，也会干净切到新片场并把旧地点归入退场记录，绝不两头串台。', 'diagnostic.preview', { expectedPlace: 'cafe' }, { actionLabel: '查看单焦点取舍记录', target: '.lj-diagnostic-reading-place' }),
    step('tip-calendar-sandbox', '暗门 6：不用改聊天原文，点顶栏「日历」原地拨表换天气试戏', '想知道半夜或下雪天这家店会多出什么隐藏词条？点开顶栏「日历」随便挑日子、改精确时刻或换 15 种天气就能沙盘试算；试完点顶上暖金色的「沙盘预览中 · 退回实况」一秒归位，聊天记录半个字都不用动。', 'calendar.trial', { time: '23:00' }, { actionLabel: '在日历试算深夜 23:00', practice: true }),
    step('tip-cheatsheet', '收好这张速查卡，全部顺手暗门都在这儿了', '以后忘了任何按钮，打开「设置 → 常用设置」或「设置 → 资料与管理」就能按页查按钮详解或单章重看演示。', 'illustration', {
      kind: 'tips-summary',
      kicker: 'Living Japan · 进阶顺手捷径速查表',
      title: '三组最省事的隐藏连招',
      stages: [
        { title: '小山雀与顶栏手势', text: '双击小山雀秒切总开关；拖到屏边自动贴边藏头；竖版与手机顶栏的单字档位胶囊（如「背▾」）单击开菜单、双击直接切注入；横版对着「注入」点右键也能开快捷菜单。' },
        { title: '地图与选点捷径', text: '双击地图点位或卡片大标题直接追加全名；窄屏搜索结果 2.5 秒内再点同一行直接开卡；空白常用槽点一下直存当前点；窗口缩放柄与竖版分隔条均可双击复原比例。' },
        { title: '智能解析防串台', text: '默认直读 <time_loc> 并跳过 <thinking>；支持日本 24–29 时制深夜跨日换算；Next Location 转场时干净阻断旧片场；同轮多地点自动只取最后 1 处有效焦点。' },
      ],
    }, { surface: 'illustration' }),
  ],
};

export const WORKFLOW_CHAPTER_OPTIONS = [...WORKFLOW_CHAPTERS.slice(0, 7), overnightChapter, ...WORKFLOW_CHAPTERS.slice(7), tipsChapter];

const introScene = '4月12日傍晚18:00，外头下着小雨，我们走进示例县示例市木窗咖啡店，在靠窗的桌边坐下。';
const introBody = '进门右手是窄柜台，靠窗是四把木椅。坐下就能看见庭院里的石板路。';
const introChapters = [
  {
    id: 'intro-story', label: '先顺着剧情聊一句',
    summary: '看看平时怎么写聊天、怎么用悬浮小山雀随手开关背景。',
    demoChat: introScene,
    steps: [
      step('story', '像平时跑团写文一样，顺手带上时间和店名就行', '看底下示例聊天框：哪天、几点、下小雨、进了哪家店，顺着剧情自然写就能认出来。看到橘色框时你可以亲手点框里的真控件，也可以直接按小窗右下角的蓝色按钮代演；想当动画片看就点顶栏「自动播放」。这里的练习完全独立，不会碰你自己的存档。', 'host.chat', { text: introScene }, { actionLabel: '显示示例剧情', surface: 'host' }),
      step('switch', '聊天旁这只雪见团子小山雀，管着全部快捷开关', '电脑右键点小山雀、手机长按它（或在面板顶栏点档位按钮），就会弹出这个快捷菜单：最上面「提示注入」是总开关，中间五档决定让 AI 把环境写多细（想让环境推着剧情走就选「引导」），下面还能秒切「周边倾向」场景。平时双击小山雀也能直接让它睡觉暂停。', 'host.quickMenu', {}, { actionLabel: '打开快捷菜单', surface: 'host', target: '#living-japan-floating-menu [data-setting="masterEnabled"]' }),
    ],
  },
  {
    id: 'intro-settings', label: '调好写法档位，让它自动跟上旧回复',
    summary: '亲手切一次「细写」档和回看层数，看扩展怎么从 AI 状态栏 <time_loc> 里自动捞出当前地点。',
    demoChat: '我们在靠窗的位置坐下，先点两杯热饮等雨停。',
    demoHistory: ['<thinking>承接傍晚进店避雨的节奏，先不要跳去林荫庭院。</thinking>\n推门进来时檐角还在滴水，店里暖黄的灯光刚亮起来。\n<time_loc>\nTime: 2026-04-12 Sun 18:00\nLocation: 示例县示例市 ｜ 庭院会馆 ｜ 木窗咖啡店\nWeather: 小雨\n</time_loc>'],
    steps: [
      step('open', '点右上角齿轮，认一下「常用设置」', '第一行就是「界面模式」：平时看地图跑剧情选「用户模式」界面最清爽；要自己建店、改正文或挂词条再切「作者模式」。旁边的开关还能让你开大面板时也把小山雀留在屏幕上。', 'settings.open', { tab: 'common' }, { actionLabel: '打开常用设置', practice: true, target: '[data-settings-common="interfaceMode"]' }),
      step('detail', '这场雨天室内戏，咱们把外围提示词调成「细写」', '默认「背景」档只把资料当客观备查，不抢戏；这次想让 AI 把窗外雨声和室内陈设写得更有质感，亲手选一次「细写」当场生效。', 'settings.set', { scope: 'common', key: 'wrapperMode', value: 'detailed' }, { actionLabel: '选择「细写」', practice: true }),
      step('reading', '切到「读取设置」看看自动跟场的秘密', '这里管简繁字体与往前看几层 AI 回复，而且四条通道出厂就默认配好了 time_loc、time_format、title 优先标签，并自动排除了 <thinking> 思考块——主流角色卡的状态栏开箱就能直读。', 'settings.open', { tab: 'reading' }, { actionLabel: '打开读取设置', practice: true, target: '[data-settings-reading="textScript"]' }),
      step('history', '这轮你没重复打店名？把「回看 AI 回复层数」填成 2', '这一句你只写了「我们在靠窗的位置坐下」。把回看层数设为 2，扩展就会自动往上翻最近两条 AI 回复找线索；填 0 则只读你当前这一句。', 'settings.set', { scope: 'reading', key: 'historyDepth', value: 2 }, { actionLabel: '填入 2 层', practice: true }),
      step('save', '点底部「保存修改」让读取设置生效', '点设置页底下的「保存修改」（或小窗里的蓝色按钮），存稳后再点「下一步」去验收。', 'settings.save', { scope: 'reading' }, { actionLabel: '保存练习设置', practice: true }),
      step('source', '去「读取通道」看：它直接从上一轮 <time_loc> 捞出了咖啡店！', '展开看这条记录：AI 思考块里的干扰词被干净跳过，扩展精准读出了 <time_loc> 里的木窗咖啡店、18:00 和小雨；如果状态栏写了 Next Location 转场新目标，它还会自动切往新片场并拦住旧店防串景。', 'diagnostic.preview', { tab: 'channels', expectedPlace: 'cafe', expectedWrapper: 'detailed', historyTag: 'time_loc' }, { actionLabel: '查看读取出处', target: '.lj-channel-card:has([data-lj-diag-settings="IN"]) > details > ul > li:last-child' }),
      step('result', '再切到「提示词全文」，看「细写」要求已经包在最外头', '上下两段引导语会叮嘱 AI 顺着人物视线写出光线与空间层次，中间夹着挑好的店铺资料。', 'diagnostic.show', { tab: 'prompt' }, { actionLabel: '打开提示词全文', practice: true }),
    ],
  },
  {
    id: 'intro-map', label: '在地图找店与翻看室内细节',
    summary: '在地图搜出故事里的木窗咖啡店，定位过去先读一遍店里长什么样。',
    demoChat: introScene,
    steps: [
      step('search', '去地图搜索框找「木窗咖啡店」', '输入店名、中文别名或场所类别（比如「书店」「公园」）都能搜。', 'map.search', { query: '木窗咖啡店', entity: 'cafe' }, { actionLabel: '搜索咖啡店', practice: true }),
      step('choose', '点结果里的「木窗咖啡店」定位过去', '选中后地图镜头会移到店门口，同时展示所属行政区和上级会馆；首都圈地图还能随时切电车档、舞台档、选材档、全览档，或点「有稿」专挑有描写的店。', 'map.select', { entity: 'cafe' }, { actionLabel: '选中咖啡店', practice: true }),
      step('read', '点「查看正文」，动笔前先摸清店里的桌椅布局', '一眼就能读到窄柜台、靠窗长桌和矮木架——想往剧情里塞动作细节时心里就有数了。', 'place.read', { entity: 'cafe', from: 'map' }, { actionLabel: '打开地点正文', target: '.lj-reader-main .text-view' }),
    ],
  },
  {
    id: 'intro-preview', label: '用故事小日历试戏，确认怎么接进酒馆',
    summary: '试试顶栏的故事小日历沙盘拨表，核对提示词全文与酒馆 {{livingjapan}} 宏。',
    demoChat: introScene,
    steps: [
      step('calendar-open', '点一下顶栏的「日历」，打开故事小日历', '不用进诊断，点这里就能一眼看清当前读到的日期、时刻、天气、所在地点，以及接下来 7 天有哪些节庆或店内活动。', 'calendar.open', {}, { actionLabel: '打开故事小日历', practice: true }),
      step('calendar-trial', '在小日历里点「深夜 23:00」，不改聊天也能沙盘试戏', '想提前看看半夜或换种天气会触发什么描写，直接在小日历里点时段或换天气就行！顶部会亮起「沙盘预览中 · 退回实况」，完全不会污染真实聊天。', 'calendar.trial', { time: '23:00' }, { actionLabel: '试算深夜 23:00', practice: true }),
      step('preview', '回诊断点「刷新预览」，核对真实聊天的准备结果', '切回「当前聊天预览」重算一次：木窗咖啡店、18:00 和小雨都严丝合缝对上了。', 'diagnostic.preview', { expectedPlace: 'cafe', expectedWeather: 'light_rain', expectedTime: '18:00' }, { actionLabel: '刷新聊天预览', practice: true }),
      step('text', '打开「提示词全文」，确认咖啡店的描写已经就位', '标出来的这句就是即将随本轮交给写作 AI 的店内环境素材。', 'diagnostic.show', { tab: 'prompt' }, { actionLabel: '查看提示词全文', practice: true, target: '.check11-reading pre,.lj-diagnostic-reading pre', passages: [{ label: '咖啡店的描写', text: '靠窗长桌面向庭院' }] }),
      macroStep,
    ],
  },
  {
    id: 'intro-author', label: '给店铺写常驻描写，再挂一段雨天公共词条',
    summary: '亲手改写木窗咖啡店的常驻正文，挂上可复用的「雨天檐下」，最后在提示词全文里双双验货。',
    demoChat: introScene,
    steps: [
      step('author-settings', '先确认「具名地点正文」总开关是开着的', '在「常用设置」里，这个开关总管具体店铺的常驻正文、专属词条和周边名录。演示区已经默认打开，咱们直接去改稿。', 'settings.open', { tab: 'common' }, { actionLabel: '查看具名正文开关', practice: true, target: '[data-settings-common="namedPlaceBodiesEnabled"]' }),
      step('open-place', '打开木窗咖啡店的编辑页，切到「正文与介绍」', '回真实酒馆时如果没看到编辑按钮，记得在顶栏点一下切成「作者」模式就全出来了。', 'place.open', { entity: 'cafe', tab: 'text' }, { actionLabel: '打开地点编辑' }),
      step('write-place', '写一段你心目中推门进去看到的常驻细节', '常驻正文不管晴雨昼夜，只要人物在这家店都会带上。我们填入右手窄柜台、靠窗四把木椅和窗外石板路。', 'place.fill', { fields: { body: introBody }, tab: 'text' }, { actionLabel: '填入示例描写', target: '[data-place-body]' }),
      step('save-place', '点「保存并返回」，把刚写的常驻正文存进这家店', '回到详情页后，正文框里已经换成你刚写的四把木椅了。', 'place.save', {}, { actionLabel: '保存并返回', practice: true, target: '[data-browse-detail] .lj-inline-prose-body' }),
      step('open-materials', '想让下雨天多一句屋檐滴水？打开这家店的「附加词条」', '像屋檐避雨这种好几家临街小店都能共用的描写，挂一条现成的公共词条最省事。', 'place.open', { entity: 'cafe', tab: 'bindings' }, { actionLabel: '打开附加词条' }),
      step('add-material', '点「＋添加词条」去词条库挑现成素材', '可以直接按关键词搜，也可以进四大分类目录慢慢挑。', 'bindings.add', {}, { actionLabel: '打开词条选择' }),
      step('choose-material', '勾上公共词条「雨天檐下」', '这条专门写小雨顺着檐口滴落石板、檐下留出避雨窄带的画面。', 'bindings.choose', { material: 'rain' }, { actionLabel: '勾选「雨天檐下」', practice: true }),
      step('finish-selection', '点「完成选择」装回店铺草稿', '回到附加词条清单，确认「雨天檐下」已经列在里面了。', 'bindings.complete', {}, { actionLabel: '完成选择', practice: true }),
      step('save-material', '再点一次「保存并返回」，让挂接正式落盘', '存好后，地点详情的「关联公共词条」卡片里就能看到它了。', 'place.save', { material: 'rain' }, { actionLabel: '保存并返回', practice: true }),
      step('preview-author', '最后回小雨场景验货：自写木椅＋共用雨檐两段齐活！', '点小窗里的两个标签按钮就能在全文里来回跳着看——一段是你给这家店独写的四把木椅，一段是挂上来的公共雨天词条，完美拼进同一轮背景里！', 'diagnostic.preview', { tab: 'prompt', material: 'rain', matched: true, promptIncludes: '靠窗是四把木椅' }, { actionLabel: '验收两段描写', target: '.check11-reading pre,.lj-diagnostic-reading pre', passages: [{ label: '店里的四把木椅', text: '靠窗是四把木椅' }, { label: '共用的檐口雨水', text: '雨水顺檐口落到石板边缘' }] }),
    ],
  },
];

export const WORKFLOW_ROLE_CHAPTERS = Object.freeze({
  user: Object.freeze(['intro-story', 'intro-settings', 'intro-map', 'intro-preview']),
  author: Object.freeze(['intro-story', 'intro-settings', 'intro-map', 'intro-preview', 'intro-author']),
});

export function workflowChapters(scope = 'all', role) {
  if (scope !== 'all') {
    const needsAuthor = ['edit', 'bindings', 'packages', 'conditions', 'overnight', 'intro-author'].includes(scope);
    if (needsAuthor && role === 'user') return [];
    return [...WORKFLOW_CHAPTER_OPTIONS, ...introChapters].filter(chapter => chapter.id === scope);
  }
  const chapterIds = Object.hasOwn(WORKFLOW_ROLE_CHAPTERS, role) ? WORKFLOW_ROLE_CHAPTERS[role] : null;
  return chapterIds ? introChapters.filter(chapter => chapterIds.includes(chapter.id)) : WORKFLOW_CHAPTERS.slice();
}

export function workflowSteps(scope = 'all', role) {
  return workflowChapters(scope, role).flatMap(chapter => chapter.steps.map((entry, index) => ({
    ...entry, id: `${chapter.id}:${entry.id}`, stepId: entry.id,
    chapterId: chapter.id, chapterLabel: chapter.label, chapterSummary: chapter.summary,
    chapterIndex: index, chapterCount: chapter.steps.length,
  })));
}

export function workflowStep(chapterId, index = 0, role) {
  if (!Number.isInteger(index) || index < 0) return null;
  return workflowSteps(chapterId, role)[index] || null;
}
