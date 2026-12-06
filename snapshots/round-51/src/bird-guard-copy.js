// LJ-R41-BIRD-GUARD: the author's six lines of dialogue and their matching help actions.
export const birdGuards = {
  'missing-macro': {
    speech: '人类，啾背着一麻袋日本风物冲过来啦！\n可是放背景故事的 {{livingjapan}} 在哪呀？\n配套世界书忘挂了吗？啾',
    reason: '这轮没用到展开宏',
    help: '把配套世界书导入酒馆，在「世界书 → 全局世界书」勾上它。书里已经放好了前置背景宏和末尾的 <time_loc> 时间地点栏。自建条目请核对 {{livingjapan}} 的拼写，并点亮蓝灯常驻。',
    actions: ['download', 'copy', 'diagnostics'],
  },
  'dropped-macro': {
    speech: '人类！啾刚帮大家铺好的整条街，\n怎么在半路被拦在门外啦？\n是不是预设关了前置世界书，或者漏勾忽略预算啾？',
    reason: '背景展开了，但没发出去',
    help: '在当前预设里点亮「World Info (↑Char)／角色定义之前」，让长背景留在对话前面。自建世界书条目还要勾选「忽略预算（Ignore Budget）」并点亮蓝灯常驻。',
    actions: ['download', 'diagnostics'],
  },
  'missing-both': {
    speech: '人类，啾准备好帮大家搬街景啦！\n不过现在是哪个月、落在哪条街呀？\n啾两边都没找到，正原地转圈呢！',
    reason: '还缺日期和地点',
    help: '首轮可以写一句日期、时段和带市区的日本地名，也可以用故事小日历补上日期。挂好配套全局世界书后，啾会从每轮的 <time_loc> 栏接着读。',
    actions: ['calendar', 'download', 'diagnostics'],
  },
  'missing-time': {
    speech: '人类，啾穿越成功了…\n现在是什么时候？啾没找到？\n为什么幼儿园的小朋友吃得比1992年还要差？\n这是2077吗？',
    reason: '地点有了，还缺日期',
    help: '用故事小日历拨到剧情当天，或在开场写一句日期和时段。挂好配套全局世界书后，啾会接着读每轮的 <time_loc> 时间栏。',
    actions: ['calendar', 'download', 'diagnostics'],
  },
  'ambiguous-place': {
    speech: '人类，啾查到好几处叫这名字的地方！\n大家到底在哪个区哪个市呀？\n啾怕飞错片场害大家迷路啾！',
    reason: '这个地名还需要市区',
    help: '在地点前补上所属市或区，或到地图里选好地点，点「追加」。挂好配套全局世界书后，啾会接着读每轮的 <time_loc> 地点栏。',
    actions: ['map', 'diagnostics'],
  },
  'missing-place': {
    speech: '人类，啾来拯救世界了！\n大家现在都在哪？啾没找到？',
    reason: '日期有了，还缺地点',
    help: '首轮写一个带所属市区的日本地名，或到地图里选好地点，点「追加」。挂好配套全局世界书后，啾会接着读每轮的 <time_loc> 地点栏。',
    actions: ['map', 'diagnostics'],
  },
};

export const guardActionLabels = {
  download: '下载配套世界书',
  copy: '复制 {{livingjapan}}',
  diagnostics: '查看诊断',
  calendar: '拨一下故事小日历',
  map: '去地图选个地点',
};
