import { foldSmartKey } from './smart-name-folding.js';

// LJ-BASE13-NATURE: leaf names wake the existing regional calendar; mixed leaves also identify their subject.
const turtles = ['乌龟 水龟 草龟 红耳龟 龟群', /乌龟|水龟|草龟|红耳龟|鱼龟|龟群|龟甲|龟类/];
const gulls = ['海鸥 鸥群 红嘴鸥 黑尾鸥 银鸥', /鸥/];
const vocabulary = {
  'tn.plants.sakura': '樱花 樱树 樱林 樱瓣 樱吹雪 花吹雪 叶樱 染井吉野 八重樱 河津樱 山樱',
  'tn.plants.ume': '梅花 梅树 梅林 梅枝 梅香 红梅 白梅 早梅 冬梅 垂枝梅',
  'tn.plants.peach': '桃花 桃树 花桃 桃林 桃枝 碧桃 垂枝桃 照手桃',
  'tn.plants.magnolia': '玉兰 木兰 白玉兰 紫玉兰 辛夷',
  'tn.plants.camellia': '山茶 茶花 茶梅 寒椿 薮椿 乙女椿',
  'tn.plants.azalea': '杜鹃 杜鹃花 映山红 皋月杜鹃 平户杜鹃',
  'tn.plants.wisteria': '紫藤 藤花 紫藤花 藤萝',
  'tn.plants.hydrangea': '绣球 绣球花 紫阳花 八仙花 额绣球',
  'tn.plants.iris': '鸢尾 菖蒲 花菖蒲 燕子花 蝴蝶花',
  'tn.plants.lotus': '荷花 荷叶 莲花 睡莲 莲蓬 荷塘 荷池 莲池',
  'tn.plants.sunflower': '向日葵 向阳花 葵花 葵花田',
  'tn.plants.cosmos': '波斯菊 秋樱 大波斯菊 格桑花',
  'tn.plants.red-spider-lily': '彼岸花 曼珠沙华 红花石蒜 石蒜',
  'tn.plants.osmanthus': '桂花 桂树 木犀 木樨 金木犀 银木犀 金桂 银桂 丹桂',
  'tn.plants.ginkgo': '银杏 白果树 公孙树 银杏叶 银杏林',
  'tn.plants.maple': '枫树 枫叶 枫林 红枫 槭树 槭叶 鸡爪槭 三角枫 色木槭',
  'tn.plants.pine': '松树 松林 松针 松枝 松果 黑松 赤松 五针松',
  'tn.plants.cedar-cypress': '杉树 杉林 柳杉 日本柳杉 桧树 桧木 桧林 桧柏 扁柏 日本扁柏 杉桧',
  'tn.plants.bamboo': '竹子 竹林 竹丛 竹叶 竹梢 竹笋 竹竿 孟宗竹 真竹 矮竹',
  'tn.plants.evergreen-broadleaf': '常绿阔叶 常绿阔叶树 常绿硬叶树 樟树 香樟 白栎 锥栗 铁冬青 冬青树',
  'tn.plants.subtropical': '亚热带植物 棕榈 海枣 苏铁 铁树 芭蕉',
  'tn.plants.reeds': '芦苇 芦花 芦荡 芦苇荡 芦苇丛 芒草 蒲苇 荻花 荻草 香蒲 真菰 千屈菜 沟荞麦',
  'tn.plants.grass': '草地 草坪 草皮 野草 草坡 春草 枯草 狗尾草 三叶草 蒲公英',
  'tn.plants.moss-ferns': '苔藓 青苔 绿苔 石苔 蕨类 蕨草 蕨叶 羊齿植物 瓦韦 蹄盖蕨',
  'tn.plants.street-trees': '行道树 道旁树 道路绿化树 榉树 悬铃木 鹅掌楸 四照花 毛梾',
  'tn.plants.garden-flowers': [
    ['花坛 花圃 花箱 花钵 草花 庭院花草'],
    ['三色堇 角堇 香雪球 叶牡丹', /三色堇|角堇|香雪球|叶牡丹/],
    ['郁金香 粉蝶花 玛格丽特花', /郁金香|粉蝶花|玛格丽特/],
    ['长春花 百日菊 百日草 彩叶草 四季秋海棠 矮牵牛', /长春花|百日菊|百日草|秋海棠|彩叶草|矮牵牛/],
    ['万寿菊 鸡冠花 千日红 大丽花 鼠尾草', /万寿菊|鸡冠花|千日红|大丽花|鼠尾草/],
  ],
  'tn.wildlife.birds': [
    ['鸟类 鸟群 鸟鸣 鸟叫 鸟啼 鸟声 林鸟 候鸟 留鸟'],
    ['树莺 黄莺 苇莺', /树莺|黄莺|苇莺/],
    ['山雀 绣眼鸟 啄木鸟 麻雀 雀鸟', /山雀|绣眼鸟|啄木鸟|麻雀|雀鸟/],
    ['燕子 家燕 燕群 燕巢', /燕子|家燕|燕群|燕巢/],
    ['乌鸦 鸦群 鸦鸣', /乌鸦|鸦群|鸦鸣/],
    ['鸽子 灰鸽 鸽群 斑鸠', /鸽|斑鸠/],
    ['椋鸟 鹡鸰', /椋鸟|鹡鸰/],
    ['野鸭 鸭群 潜鸭 琵嘴鸭', /野鸭|鸭群|潜鸭|琵嘴鸭/],
    ['白鹭 苍鹭 绿鹭 鹭鸟', /白鹭|苍鹭|绿鹭|鹭鸟/],
    ['杜鹃鸟 杜鹃啼', /杜鹃鸟|小杜鹃|杜鹃啼/],
    gulls,
  ],
  'tn.wildlife.insects': [
    ['昆虫'],
    ['蝉鸣 蝉声 蝉叫 蝉噪 蝉壳 蝉蜕 知了 油蝉 蟪蛄 熊蝉 蛁蟟 暮蝉 寒蝉 早蝉', /蝉|蟪蛄|知了|蛁蟟/],
    ['萤火虫 萤火 流萤 源氏萤 平家萤', /萤/],
    ['秋虫 虫鸣 虫声 虫叫 蟋蟀 蛐蛐 铃虫 青松虫 钲叩', /秋虫|蟋蟀|蛐蛐|铃虫|青松虫|钲叩|草丛虫鸣/],
    ['蜻蜓 赤蜻 红蜻蜓 黄蜻', /蜻/],
    ['蝴蝶 纹白蝶 菜粉蝶 粉蝶 灰蝶 凤蝶 蜜蜂 熊蜂 访花昆虫 食蚜蝇', /访花昆虫|菜粉蝶|采蜜|熊蜂|纹白蝶|灰蝶|凤蝶|食蚜蝇|蝶群|蜂群/],
    ['蜗牛 蛞蝓 鼠妇 西瓜虫', /蜗牛|蛞蝓|鼠妇|西瓜虫/],
    ['蚊子 蚊虫 花蚊 库蚊', /蚊/],
    ['飞蛾 金龟子 趋光昆虫', /飞蛾|金龟子|趋光昆虫/],
    ['螳螂卵 卵鞘 虫茧 越冬昆虫', /螳螂卵|卵鞘|虫茧|越冬昆虫/],
  ],
  'tn.wildlife.mammals': [
    ['哺乳动物 小型兽类'],
    ['街猫 街头猫 野猫 流浪猫 社区猫 公园猫 猫群', /猫类|街猫|野猫|流浪猫|社区猫|公园猫|猫群/],
    ['鹿群 小鹿 野鹿 梅花鹿 奈良鹿 蝦夷鹿 虾夷鹿', /鹿/],
    ['松鼠 飞鼠 鼯鼠', /松鼠|飞鼠|鼯鼠/],
    ['狐狸 赤狐 北狐 野狐', /狐狸|赤狐|北狐|野狐/],
    ['果子狸 狸猫 貉子 狸狗', /果子狸|狸猫|貉|狸狗/],
    ['蝙蝠 家蝠', /蝙蝠|家蝠/],
  ],
  'tn.wildlife.amphibians-reptiles': [
    ['两栖动物 爬行动物'],
    ['蛙鸣 蛙声 蛙叫 青蛙 雨蛙 牛蛙 树蛙', /蛙类|蛙鸣|蛙声|蛙叫|雨蛙|牛蛙|树蛙/],
    ['蟾蜍 癞蛤蟆 蛙卵', /蟾蜍|蛤蟆|蛙卵/],
    ['蜥蜴 石龙子 草蜥', /草蜥|石龙子|草丛蜥蜴|晒太阳的蜥蜴/],
    ['壁虎 守宫', /壁虎|守宫/],
    turtles,
  ],
  'tn.wildlife.freshwater': [
    ['淡水鱼 淡水生物 溪鱼 池鱼 河鱼'],
    ['锦鲤 游鲤 鲤鱼 鲫鱼', /鲤|鲫鱼|池塘鱼群|护城河的鱼群/],
    ['香鱼 甜鱼 雅罗鱼', /香鱼|甜鱼|雅罗鱼/],
    turtles,
  ],
  'tn.wildlife.marine': [
    ['海洋生物 海岸生物 海洋鱼类'],
    ['海鸟 滨鸟', /海鸟|海湾的水鸟|海岸.*猛禽|鸥|鸬鹚/],
    gulls,
    ['潮间带 滩涂生物 蟹贝 沙蟹 寄居蟹 潮蟹 招潮蟹 螃蟹 蛤蜊 蛏子 贝壳', /潮间带|滩涂生物|蟹|蛤蜊|蛏子|贝壳/],
    ['水母 海蜇', /水母|海蜇/],
    ['鸬鹚 海鸬鹚', /鸬鹚/],
    ['鱼鹰 黑鸢', /鱼鹰|黑鸢|海岸.*猛禽/],
    ['鳀鱼 鲻鱼 近岸鱼群', /鳀鱼|鲻鱼|近岸鱼群/],
  ],
};

const byCategory = new Map();
for (const [id, words] of Object.entries(vocabulary)) {
  const terms = new Map();
  for (const [list, subject] of typeof words === 'string' ? [[words]] : words) {
    const names = list.split(' ');
    const rule = subject && {names, subject};
    for (const word of names) terms.set(word, rule);
  }
  byCategory.set(id, terms);
}

export const natureKeywords = categoryId => [...(byCategory.get(categoryId)?.keys() || [])];
export const isNatureKeyword = (categoryId, word) => byCategory.get(categoryId)?.has(word) === true;

export function natureFragmentMatches(categoryId, words, fragment) {
  const terms = byCategory.get(categoryId);
  if (!terms || words.some(word => !terms.get(word))) return true;
  const title = foldSmartKey(fragment.title || '');
  // A winter inventory can mention a butterfly or a frog solely to say it cannot be seen or heard.
  const body = foldSmartKey(fragment.body || '').replace(/(?:看不见|看不到|听不见|听不到)[^，,。；;！？!?\n]*/gu, '');
  const text = title + ' ' + body;
  return words.some(word => {
    const {names, subject} = terms.get(word);
    return subject.test(text) || names.some(name => text.includes(name));
  });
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

export function natureKeywordOccurrenceAllowed(keyword, text, start, end) {
  if (excludedSuffix[keyword]?.test(text.slice(end))) return false;
  if (keyword === '知了' && /[通告得获獲感预預熟察认認]/u.test(text[start - 1] || '')) return false;
  return true;
}
