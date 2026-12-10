// LJ-R41-BIRD-GUARD: the bird's dialogue and matching help actions.
export const birdGuards = {
  'missing-macro': {
    speech: '上一轮没有调用 {{livingjapan}}。\n啾还没确认是哪一步停住啦。',
    reason: '这轮没用到展开宏',
    help: '点「配置角色书」给当前角色卡补上背景宏，或在卡的主世界书里检查 {{livingjapan}} 条目是否启用。',
    actions: ['setup-worldbook', 'copy', 'diagnostics'],
  },
  'macro-entry-absent': {
    speech: '当前角色书和启用的世界书中，啾没找到已开启的 {{livingjapan}} 条目。',
    reason: '当前使用的书缺少已启用的背景宏',
    help: '点「配置角色书」选择这张卡的历法和时间地点栏，再确认写入。也可以在角色书里手动启用背景宏条目。',
    actions: ['setup-worldbook', 'copy', 'diagnostics'],
  },
  'macro-bound-inactive': {
    speech: '角色书里有 {{livingjapan}}，但当前发言角色没用上这本书啾。',
    reason: '角色书尚未在当前会话生效',
    help: '检查当前发言角色绑定的主世界书，也可以点「配置角色书」补上背景宏。',
    actions: ['setup-worldbook', 'diagnostics'],
  },
  'macro-slot-closed': {
    speech: '书里的背景准备好啦！当前聊天预设关了「角色定义之前」的世界书位置啾。',
    reason: '预设关闭了角色定义之前的世界书位置',
    help: '打开聊天补全预设，在提示词列表中启用 World Info (↑Char)／角色定义之前，然后再发一轮。',
    actions: ['diagnostics'],
  },
  'macro-entry-skipped': {
    speech: '当前启用的书里有 {{livingjapan}}，但上一轮没有调用它啾。',
    reason: '书里有背景宏，上一轮未触发',
    help: '查看含宏条目的常驻开关、关键词及其他触发条件，再发一轮核对。',
    actions: ['diagnostics'],
  },
  'dropped-macro': {
    speech: '人类！啾刚帮大家铺好的整条街，\n怎么在半路被拦在门外啦？\n是不是预设关了前置世界书，或者漏勾忽略预算啾？',
    reason: '背景展开了，但没发出去',
    help: '在当前预设里点亮「World Info (↑Char)／角色定义之前」，让长背景留在对话前面。自建世界书条目还要勾选「忽略预算（Ignore Budget）」并点亮蓝灯常驻。',
    actions: ['setup-worldbook', 'diagnostics'],
  },
  'missing-both': {
    speech: '人类，啾准备好帮大家搬街景啦！\n不过现在是哪个月、落在哪条街呀？\n啾两边都没找到，正原地转圈呢！',
    reason: '还缺日期和地点',
    help: '首轮可以写一句日期、时段和舞台地点，也可以用故事小日历补上日期。点「配置角色书」启用时间地点栏后，啾会接着读每轮的 <time_loc> 栏。',
    actions: ['calendar', 'setup-worldbook', 'diagnostics'],
  },
  'missing-time': {
    speech: '人类，啾穿越成功了…\n现在是什么时候？啾没找到？\n为什么幼儿园的小朋友吃得比1992年还要差？\n这是2077吗？',
    reason: '地点有了，还缺日期',
    help: '用故事小日历拨到剧情当天，或在开场写一句日期和时段。点「配置角色书」启用时间地点栏后，啾会接着读每轮的 <time_loc> 时间栏。',
    actions: ['calendar', 'setup-worldbook', 'diagnostics'],
  },
  'missing-month-day': {
    speech: '读到了时刻，但还缺公历月日。\n补齐月日，啾就能把季节和日照对到当天啦！',
    reason: '已读到时刻，还缺完整的公历月日',
    help: '在时间栏补上几月几日，例如「4月3日 16:15」。年份可以省略，也可以用故事小日历选好日期。',
    actions: ['calendar', 'diagnostics'],
  },
  'ambiguous-place': {
    speech: '人类，啾查到好几处叫这名字的地方！\n大家到底在哪个区哪个市呀？\n啾怕飞错片场害大家迷路啾！',
    reason: '这个地名还需要市区',
    help: '在地点前补上所属市或区，或到地图里选好地点，点「追加」。启用角色书的时间地点栏后，啾会接着读每轮的 <time_loc> 地点栏。',
    actions: ['map', 'diagnostics'],
  },
  'missing-place': {
    speech: '人类，啾来拯救世界了！\n大家现在都在哪？啾没找到？',
    reason: '还缺能定位的地点',
    help: '写出舞台里的地点，能补上所属城市或区域更好。也可以到地图里选好地点，点「追加」。启用时间地点栏后，啾会接着读每轮的 <time_loc> 地点栏。',
    actions: ['map', 'diagnostics'],
  },
};

export const guardActionLabels = {
  'setup-worldbook': '配置角色书',
  copy: '复制 {{livingjapan}}',
  diagnostics: '查看诊断',
  calendar: '拨一下故事小日历',
  map: '去地图选个地点',
};
