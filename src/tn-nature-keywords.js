// LJ-PILOT-NATURE-SLICES · 词后未列切片时适用整条，官方专指词只列有对应内容的切片。
const vocabulary = {
  'tn.surface.mud': '泥泞',
  'tn.plants.sakura': '樱花 樱树 樱林 樱瓣 樱吹雪 花吹雪 叶樱 染井吉野 八重樱 河津樱 山樱',
  'tn.plants.ume': '梅花 梅树 梅林 梅枝 梅香 红梅 白梅 冬梅 垂枝梅',
  'tn.plants.peach': '桃花 桃树 花桃 桃林 桃枝 碧桃 垂枝桃 照手桃',
  'tn.plants.magnolia': '玉兰 木兰 白玉兰 紫玉兰 辛夷',
  'tn.plants.camellia': '山茶 茶花 寒椿 薮椿 乙女椿',
  'tn.plants.azalea': '杜鹃 杜鹃花 映山红 皋月杜鹃',
  'tn.plants.wisteria': '紫藤 藤花 紫藤花 藤萝',
  'tn.plants.hydrangea': '绣球 绣球花 紫阳花 八仙花 额绣球',
  'tn.plants.iris': [
    ['鸢尾 花菖蒲', [
      'builtin:tn.plants.iris:01', 'builtin:tn.plants.iris:02', 'builtin:tn.plants.iris:03', 'builtin:tn.plants.iris:04',
      'builtin:tn.plants.iris:05', 'builtin:tn.plants.iris:06', 'builtin:tn.plants.iris:s1178', 'builtin:tn.plants.iris:07',
    ]],
    ['菖蒲', ['builtin:tn.plants.iris:01', 'builtin:tn.plants.iris:02', 'builtin:tn.plants.iris:03', 'builtin:tn.plants.iris:04', 'builtin:tn.plants.iris:05']],
    ['燕子花', ['builtin:tn.plants.iris:02', 'builtin:tn.plants.iris:03', 'builtin:tn.plants.iris:06', 'builtin:tn.plants.iris:s1178']],
    ['蝴蝶花', ['builtin:tn.plants.iris:01', 'builtin:tn.plants.iris:07']],
    ['野生花菖蒲 青果荚 鸢尾果荚', ['builtin:tn.plants.iris:s1177']],
  ],
  'tn.plants.lotus': '荷花 荷叶 莲花 睡莲 莲蓬 荷塘 荷池 莲池',
  'tn.plants.sunflower': '向日葵 向阳花 葵花 葵花田',
  'tn.plants.cosmos': '波斯菊 秋樱 大波斯菊 格桑花',
  'tn.plants.red-spider-lily': '彼岸花 曼珠沙华 红花石蒜 石蒜',
  'tn.plants.osmanthus': '桂花 桂树 木犀 木樨 金木犀 银木犀 金桂 银桂 丹桂',
  'tn.plants.ginkgo': '银杏 白果树 公孙树 银杏叶 银杏林',
  'tn.plants.maple': '枫树 枫叶 枫林 红枫 槭树 槭叶 鸡爪槭 三角枫 色木槭',
  'tn.plants.pine': [
    ['松树 松针 松枝 黑松 赤松 五针松'],
    ['松林', ['builtin:tn.plants.pine:01', 'builtin:tn.plants.pine:02', 'builtin:tn.plants.pine:03', 'builtin:tn.plants.pine:04', 'builtin:tn.plants.pine:07']],
    ['松果', ['builtin:tn.plants.pine:01', 'builtin:tn.plants.pine:02', 'builtin:tn.plants.pine:03', 'builtin:tn.plants.pine:04',
      'builtin:tn.plants.pine:05', 'builtin:tn.plants.pine:s1172', 'builtin:tn.plants.pine:s1173']],
  ],
  'tn.plants.cedar-cypress': '杉树 杉林 柳杉 日本柳杉 桧树 桧木 桧林 桧柏 扁柏 日本扁柏 杉桧',
  'tn.plants.bamboo': '竹子 竹林 竹丛 竹叶 竹梢 竹笋 竹竿 孟宗竹 真竹 矮竹',
  'tn.plants.evergreen-broadleaf': '常绿阔叶 常绿阔叶树 常绿硬叶树 樟树 香樟 白栎 锥栗 铁冬青 冬青树',
  'tn.plants.subtropical': '亚热带植物 棕榈 海枣 苏铁 铁树 芭蕉',
  'tn.plants.reeds': '芦苇 芦荡 芦苇荡 芦苇丛 芒草 蒲苇 荻草 香蒲 真菰',
  'tn.plants.azalea-bloom': '三叶杜鹃 平户杜鹃 久留米杜鹃 杜鹃花期',
  'tn.plants.osmanthus-bloom': '桂花香 桂花树',
  'tn.plants.ume-bloom': '早梅 梅花盛开',
  'tn.plants.sasanqua': '茶梅 茶梅花',
  'tn.plants.pollen': '杉桧花粉 柳杉花粉 扁柏花粉 杉树花粉',
  'tn.plants.hydrangea-bloom': '绣球花期 绣球盛开',
  'tn.plants.wetland': [
    ['湿地草本'],
    ['芦花 荻花', ['builtin:tn.plants.reeds:05', 'builtin:tn.plants.reeds:06']],
    ['千屈菜', ['builtin:tn.plants.wetland:s1162']],
    ['沟荞麦', ['builtin:tn.plants.reeds:03', 'builtin:tn.plants.reeds:04', 'builtin:tn.plants.reeds:05', 'builtin:tn.plants.reeds:06']],
  ],
  'tn.plants.ginkgo-fruit': '银杏果 白果 银杏掉果',
  'tn.plants.grass': '草地 草坪 草皮 野草 草坡 春草 枯草 狗尾草 三叶草 蒲公英',
  'tn.plants.moss-ferns': '苔藓 青苔 绿苔 石苔 蕨类 蕨草 蕨叶 羊齿植物 瓦韦 蹄盖蕨',
  'tn.plants.street-trees': '行道树 道旁树 道路绿化树 榉树 悬铃木 鹅掌楸 四照花 毛梾',
  'tn.plants.garden-flowers': [
    ['花坛 花圃 花箱 花钵 草花 庭院花草'],
    ['三色堇 角堇', ['builtin:tn.plants.garden-flowers:01', 'builtin:tn.plants.garden-flowers:02', 'builtin:tn.plants.garden-flowers:03']],
    ['香雪球', ['builtin:tn.plants.garden-flowers:01', 'builtin:tn.plants.garden-flowers:06']],
    ['叶牡丹', ['builtin:tn.plants.garden-flowers:01', 'builtin:tn.plants.garden-flowers:02', 'builtin:tn.plants.garden-flowers:03']],
    ['郁金香 粉蝶花 玛格丽特花', ['builtin:tn.plants.garden-flowers:04']],
    ['长春花 百日菊 百日草 彩叶草', ['builtin:tn.plants.garden-flowers:05']],
    ['四季秋海棠 矮牵牛', ['builtin:tn.plants.garden-flowers:05', 'builtin:tn.plants.garden-flowers:07']],
    ['万寿菊 鸡冠花 千日红 大丽花 鼠尾草', ['builtin:tn.plants.garden-flowers:06']],
  ],
  'tn.wildlife.birds': [
    ['鸟类 鸟群 鸟鸣 鸟叫 鸟啼 鸟声 候鸟 留鸟'],
    ['啄木鸟', ['builtin:tn.wildlife.birds:09']],
    ['麻雀', ['builtin:tn.wildlife.birds:09', 'builtin:tn.wildlife.birds:10', 'builtin:tn.wildlife.birds:13']],
    ['雀鸟', [
      'builtin:tn.wildlife.birds:09', 'builtin:tn.wildlife.birds:10',
      'builtin:tn.wildlife.birds:13',
    ]],
    ['乌鸦 鸦群 鸦鸣', ['builtin:tn.wildlife.birds:04', 'builtin:tn.wildlife.birds:06', 'builtin:tn.wildlife.birds:11']],
    ['鸽子 灰鸽 鸽群', ['builtin:tn.wildlife.birds:05', 'builtin:tn.wildlife.birds:11']],
    ['斑鸠', ['builtin:tn.wildlife.birds:04']],
    ['椋鸟', ['builtin:tn.wildlife.birds:05', 'builtin:tn.wildlife.birds:06', 'builtin:tn.wildlife.birds:13']],
    ['鹡鸰', ['builtin:tn.wildlife.birds:05', 'builtin:tn.wildlife.birds:13']],
  ],
  'tn.wildlife.insects': [
    ['昆虫'],
    ['萤火虫 萤火 流萤 源氏萤 平家萤', ['builtin:tn.wildlife.insects:02']],
    ['蜻蜓 赤蜻 红蜻蜓 黄蜻', ['builtin:tn.wildlife.insects:14']],
    ['蝴蝶 纹白蝶 菜粉蝶 粉蝶 灰蝶 蜜蜂 熊蜂 访花昆虫 食蚜蝇', ['builtin:tn.wildlife.insects:01']],
    ['蜗牛 蛞蝓 鼠妇 西瓜虫', ['builtin:tn.wildlife.insects:03', 'builtin:tn.wildlife.insects:04']],
    ['螳螂卵 卵鞘 虫茧 越冬昆虫', ['builtin:tn.wildlife.insects:18']],
  ],
  // LJ-PILOT-INSECT-SOUNDS · 词随片移动，切片地址沿用原编号。
  'tn.wildlife.insect-sounds': [
    ['蝉鸣 蝉声 蝉叫 蝉噪', [
      'builtin:tn.wildlife.insects:06', 'builtin:tn.wildlife.insects:07', 'builtin:tn.wildlife.insects:08',
      'builtin:tn.wildlife.insects:09', 'builtin:tn.wildlife.insects:10', 'builtin:tn.wildlife.insects:11',
      'builtin:tn.wildlife.insects:12', 'builtin:tn.wildlife.insects:13',
    ]],
    ['蝉壳 蝉蜕', ['builtin:tn.wildlife.insects:06', 'builtin:tn.wildlife.insects:07', 'builtin:tn.wildlife.insects:10']],
    ['知了', [
      'builtin:tn.wildlife.insects:06', 'builtin:tn.wildlife.insects:07', 'builtin:tn.wildlife.insects:08',
      'builtin:tn.wildlife.insects:09', 'builtin:tn.wildlife.insects:10', 'builtin:tn.wildlife.insects:11',
      'builtin:tn.wildlife.insects:12', 'builtin:tn.wildlife.insects:13',
    ]],
    ['油蝉', ['builtin:tn.wildlife.insects:07', 'builtin:tn.wildlife.insects:08', 'builtin:tn.wildlife.insects:10']],
    ['蟪蛄', ['builtin:tn.wildlife.insects:06', 'builtin:tn.wildlife.insects:07']],
    ['熊蝉', ['builtin:tn.wildlife.insects:07']],
    ['蛁蟟', ['builtin:tn.wildlife.insects:07', 'builtin:tn.wildlife.insects:08']],
    ['暮蝉', ['builtin:tn.wildlife.insects:09']],
    ['寒蝉', ['builtin:tn.wildlife.insects:13']],
    ['早蝉', ['builtin:tn.wildlife.insects:06']],
    ['秋虫 虫鸣 虫声 虫叫 蟋蟀 蛐蛐 铃虫 青松虫 钲叩', ['builtin:tn.wildlife.insects:15', 'builtin:tn.wildlife.insects:16', 'builtin:tn.wildlife.insects:17']],
    ['蚊子 蚊虫 花蚊 库蚊', ['builtin:tn.wildlife.insects:05']],
    ['飞蛾 金龟子 趋光昆虫', ['builtin:tn.wildlife.insects:10']],
  ],
  'tn.wildlife.mammals': [
    ['哺乳动物'],
    ['小型兽类', ['builtin:tn.wildlife.mammals:07']],
    ['街猫 街头猫 野猫 流浪猫 社区猫 公园猫 猫群', [
      'builtin:tn.wildlife.mammals:01', 'builtin:tn.wildlife.mammals:02', 'builtin:tn.wildlife.mammals:03',
      'builtin:tn.wildlife.mammals:04', 'builtin:tn.wildlife.mammals:05', 'builtin:tn.wildlife.mammals:06',
    ]],
    ['果子狸 狸猫 貉子 狸狗 蝙蝠 家蝠', ['builtin:tn.wildlife.mammals:07']],
  ],
  'tn.wildlife.amphibians-reptiles': [
    ['两栖动物', [
      'builtin:tn.wildlife.amphibians-reptiles:01', 'builtin:tn.wildlife.amphibians-reptiles:03', 'builtin:tn.wildlife.amphibians-reptiles:04',
      'builtin:tn.wildlife.amphibians-reptiles:05',
    ]],
    ['爬行动物', ['builtin:tn.wildlife.amphibians-reptiles:02', 'builtin:tn.wildlife.amphibians-reptiles:05']],
    ['蛙鸣 蛙声 蛙叫 青蛙 雨蛙', ['builtin:tn.wildlife.amphibians-reptiles:01', 'builtin:tn.wildlife.amphibians-reptiles:03', 'builtin:tn.wildlife.amphibians-reptiles:04']],
    ['牛蛙', ['builtin:tn.wildlife.amphibians-reptiles:01']],
    ['树蛙', ['builtin:tn.wildlife.amphibians-reptiles:01', 'builtin:tn.wildlife.amphibians-reptiles:03', 'builtin:tn.wildlife.amphibians-reptiles:04']],
    ['蟾蜍 癞蛤蟆', ['builtin:tn.wildlife.amphibians-reptiles:04', 'builtin:tn.wildlife.amphibians-reptiles:05']],
    ['蛙卵', ['builtin:tn.wildlife.amphibians-reptiles:01', 'builtin:tn.wildlife.amphibians-reptiles:05']],
    ['蜥蜴 石龙子 草蜥', ['builtin:tn.wildlife.amphibians-reptiles:02']],
  ],
  'tn.wildlife.freshwater': [
    ['淡水鱼 淡水生物'],
    ['溪鱼', ['builtin:tn.wildlife.freshwater:01']],
    ['池鱼', [
      'builtin:tn.wildlife.freshwater:02', 'builtin:tn.wildlife.freshwater:03', 'builtin:tn.wildlife.freshwater:04',
      'builtin:tn.wildlife.freshwater:05', 'builtin:tn.wildlife.freshwater:06', 'builtin:tn.wildlife.freshwater:07',
      'builtin:tn.wildlife.freshwater:08', 'builtin:tn.wildlife.freshwater:09', 'builtin:tn.wildlife.freshwater:10',
    ]],
    ['河鱼', [
      'builtin:tn.wildlife.freshwater:01', 'builtin:tn.wildlife.freshwater:02', 'builtin:tn.wildlife.freshwater:03',
      'builtin:tn.wildlife.freshwater:04', 'builtin:tn.wildlife.freshwater:05', 'builtin:tn.wildlife.freshwater:06',
      'builtin:tn.wildlife.freshwater:07', 'builtin:tn.wildlife.freshwater:08', 'builtin:tn.wildlife.freshwater:09',
      'builtin:tn.wildlife.freshwater:10',
    ]],
    ['锦鲤 游鲤 鲤鱼 鲫鱼', [
      'builtin:tn.wildlife.freshwater:02', 'builtin:tn.wildlife.freshwater:03', 'builtin:tn.wildlife.freshwater:04',
      'builtin:tn.wildlife.freshwater:07', 'builtin:tn.wildlife.freshwater:08', 'builtin:tn.wildlife.freshwater:09',
      'builtin:tn.wildlife.freshwater:10',
    ]],
    ['香鱼 甜鱼 雅罗鱼', ['builtin:tn.wildlife.freshwater:01']],
    ['乌龟 水龟 草龟 红耳龟 龟群', [
      'builtin:tn.wildlife.freshwater:02', 'builtin:tn.wildlife.freshwater:03', 'builtin:tn.wildlife.freshwater:04',
      'builtin:tn.wildlife.freshwater:05', 'builtin:tn.wildlife.freshwater:06', 'builtin:tn.wildlife.freshwater:07',
      'builtin:tn.wildlife.freshwater:08', 'builtin:tn.wildlife.freshwater:09', 'builtin:tn.wildlife.freshwater:10',
    ]],
  ],
  'tn.wildlife.marine': [
    ['海洋生物 海岸生物 潮间带 滩涂生物 蟹贝 沙蟹 寄居蟹 潮蟹 招潮蟹 螃蟹 蛤蜊'],
  ],
  'tn.wildlife.seasonal-birds': [
    ['树莺 黄莺', ['builtin:tn.wildlife.birds:01']],
    ['林鸟', ['builtin:tn.wildlife.birds:01', 'builtin:tn.wildlife.seasonal-birds:s1148']],
    ['绣眼鸟 山雀', ['builtin:tn.wildlife.seasonal-birds:s1148']],
    ['燕子 家燕 燕群', ['builtin:tn.wildlife.birds:02', 'builtin:tn.wildlife.seasonal-birds:s1149',
      'builtin:tn.wildlife.seasonal-birds:s1150', 'builtin:tn.wildlife.birds:03', 'builtin:tn.wildlife.seasonal-birds:s1151']],
    ['燕巢', ['builtin:tn.wildlife.birds:02', 'builtin:tn.wildlife.seasonal-birds:s1150']],
    ['大苇莺 东方大苇莺 苇莺', ['builtin:tn.wildlife.birds:07']],
    ['黄眉姬鹟 姬鹟 小杜鹃 杜鹃鸟 杜鹃啼', ['builtin:tn.wildlife.seasonal-birds:s1152']],
    ['绿鹭 鹭鸟', ['builtin:tn.wildlife.seasonal-birds:s1153']],
  ],
  'tn.wildlife.pond-winter': '野鸭 鸭群 潜鸭 凤头潜鸭 琵嘴鸭',
  'tn.wildlife.harbor-winter': '海鸥 鸥群 红嘴鸥',
  'tn.wildlife.moat-winter': '水堀 护城河 有水的城濠',
  'tn.wildlife.marine-raptors': '鱼鹰 黑鸢 海岸猛禽',
  'tn.wildlife.jellyfish': '水母 海蜇 海月水母 灯水母 僧帽水母',
  'tn.wildlife.coastal-fish': '海鸟 滨鸟 海洋鱼类 鸬鹚 海鸬鹚 鳀鱼 鲻鱼 近岸鱼群',
  'tn.wildlife.storm-shore': [
    ['风暴海岸'],
    ['海藻 贝壳', ['builtin:tn.wildlife.storm-shore:s1147']],
  ],
};

const byCategory = new Map();
for (const [id, words] of Object.entries(vocabulary)) {
  const terms = new Map();
  for (const [list, slices] of typeof words === 'string' ? [[words]] : words) {
    for (const word of list.split(' ')) terms.set(word, slices);
  }
  byCategory.set(id, terms);
}

export const natureKeywords = categoryId => [...(byCategory.get(categoryId)?.keys() || [])];

export function natureKeywordSlices(categoryId) {
  const result = {};
  for (const [word, slices] of byCategory.get(categoryId) || []) {
    if (slices !== undefined) result[word] = [...slices];
  }
  return result;
}

// 旧表单同时写词条和每片的词单。只处理仍带旧归属或跨条片号的稿。
const insectId='tn.wildlife.insects', callsId='tn.wildlife.insect-sounds';
const callLinks=natureKeywordSlices(callsId);
const callSlices=new Set(Object.values(callLinks).flat());
const moved=id=>callSlices.has(id);
function splitInsectWords(words,links,calls) {
  // 仅在对照表上有编号时跟随编号。空列表保持未指定，没设对应的个人词仍属原条。
  const belong=word=>links[word]?.length ? links[word].some(id=>moved(id)===calls)
    : Object.hasOwn(callLinks,word)===calls;
  return {
    activationKeywords:words.filter(belong),
    keywordSliceIds:Object.fromEntries(Object.entries(links).filter(([word])=>belong(word))
      .map(([word,ids])=>[word,ids.filter(id=>moved(id)===calls)])),
  };
}
export function moveInsectSelections({categories,fragments}) {
  const old=categories[insectId];
  const prior=[...callSlices].some(id=>fragments[id]?.categoryId===insectId);
  const into=()=>categories[callsId] ||= {id:callsId};
  const hidden=old?.hiddenSliceIds?.filter(moved);
  if (hidden?.length) {
    const dest=into();
    dest.hiddenSliceIds=[...new Set([...(dest.hiddenSliceIds || []),...hidden])];
    old.hiddenSliceIds=old.hiddenSliceIds.filter(id=>!moved(id));
    if (!old.hiddenSliceIds.length) delete old.hiddenSliceIds;
  }
  if (!prior && !Object.values(old?.keywordSliceIds || {}).some(ids=>Array.isArray(ids) && ids.some(moved))) return;
  const words=old?.activationKeywords ?? [...natureKeywords(insectId),...natureKeywords(callsId)];
  const links=old?.keywordSliceIds ?? {...natureKeywordSlices(insectId),...callLinks};
  for (const row of Object.values(fragments)) {
    if (row.categoryId!==insectId || !row.id.startsWith('builtin:tn.wildlife.insects:')) continue;
    const calls=moved(row.id);
    if (calls) {
      row.categoryId=callsId;
      if (row.subjectName && (row.subjectName==='昆虫' || row.subjectName===old?.name)) delete row.subjectName;
    }
    if (row.keywordSliceIds) Object.assign(row,splitInsectWords(row.activationKeywords ?? words,row.keywordSliceIds,calls));
    else if (row.activationKeywords) {
      if (old?.activationKeywords && row.activationKeywords.length===words.length &&
          row.activationKeywords.every((word,i)=>word===words[i])) delete row.activationKeywords;
      else row.activationKeywords=splitInsectWords(row.activationKeywords,links,calls).activationKeywords;
    }
  }
  if (!old || !(old.activationKeywords || old.keywordSliceIds)) return;
  Object.assign(old,splitInsectWords(words,links,false));
  const dest=into(), part=splitInsectWords(words,links,true);
  dest.activationKeywords ??= part.activationKeywords;
  dest.keywordSliceIds ??= part.keywordSliceIds;
}
// LJ-PILOT-NATURE-PREFILL · 旧填写表只存了改动后的词单。已撤的预填词留在个人旧稿时仍需作者指定，不能因缺键改为整条。
const retiredDefaults = {
  'tn.wildlife.birds': '白鹭 苍鹭 黑尾鸥 银鸥',
  'tn.wildlife.insects': '凤蝶',
  'tn.wildlife.mammals': '鹿群 小鹿 野鹿 梅花鹿 奈良鹿 蝦夷鹿 虾夷鹿 松鼠 飞鼠 鼯鼠 狐狸 赤狐 北狐 野狐',
  'tn.wildlife.amphibians-reptiles': '壁虎 守宫 乌龟 水龟 草龟 红耳龟 龟群',
  'tn.wildlife.marine': '海鸥 鸥群 红嘴鸥 黑尾鸥 银鸥 蛏子',
};

export function keepPersonalNatureLinks(defaults, saved) {
  const prior=retiredDefaults[defaults.id];
  if (!prior || !saved?.activationKeywords?.length || saved.keywordSliceIds!==undefined) return;
  const pending=prior.split(' ').filter(word=>saved.activationKeywords.includes(word));
  if (!pending.length) return;
  return {...defaults.keywordSliceIds,...Object.fromEntries(pending.map(word=>[word,[]]))};
}

// These everyday compound words contain the name of a different object or animal.
const excludedSuffix = {
  梅花: /^(?:鹿|桩|樁|扳手|螺丝|螺絲|形|状|狀|印章)/,
  桃花: /^(?:运|運|债|債|劫|眼)/,
  杜鹃: /^(?:[鸟鳥啼鸣鳴叫])/,
  蝴蝶: /^(?:花|结|結|刀|泳)/,
  粉蝶: /^花/,
  燕子: /^花/,
  葵花: /^(?:宝典|寶典)/,
};

function natureKeywordOccurrenceAllowed(keyword, text, start, end) {
  if (excludedSuffix[keyword]?.test(text.slice(end))) return false;
  if (keyword === '昆虫' && /[趋趨]光$/u.test(text.slice(0,start))) return false;
  if (keyword === '知了' && /[通告得获獲感预預熟察认認]/u.test(text[start - 1] || '')) return false;
  return true;
}

// LJ-NATURE-WHOLE · 同一处只认完整的登记词。分属不同词条时也不把里面的短词再算一遍。
export function natureOccurrenceFor(words, scanner) {
  let spans;
  return (word,text,start,end)=>{
    if (!natureKeywordOccurrenceAllowed(word,text,start,end)) return false;
    if (!spans) {
      spans=[];
      for (const term of words) for (const raw of scanner.matchedRawSpans(term)) {
        if (!raw) continue;
        for (let i=text.indexOf(raw);i>=0;i=text.indexOf(raw,i+1)) {
          if (natureKeywordOccurrenceAllowed(term,text,i,i+raw.length)) spans.push([i,i+raw.length]);
        }
      }
    }
    return !spans.some(([a,b])=>a<=start && end<=b && (a<start || end<b));
  };
}
