import { placeScanText, structuredSceneFields } from './structured-scene-fields.js';
import { createSmartTextScanner, foldSmartKey } from './smart-name-folding.js';
import { spatialPlaceTypeIndex } from './spatial-place-types.js';

// 同一份原始分类词供地图查找和日本目录预填，个人改词只影响本地名单。

export const GENERIC_VENUE_INTENTS = Object.freeze([
  // 住居内部（地图不收录商业 POI 的私宅室内）
  { categoryId: 'IN_C000591', layer: 'IN', nonPoiInterior: true, terms: ['一户建', '一戸建', '独栋住宅', '独栋民宅', '自家小院'] },
  { categoryId: 'IN_C000587', layer: 'IN', nonPoiInterior: true, terms: ['木造公寓', '轻钢公寓', '两层公寓', 'アパート'] },
  { categoryId: 'IN_C000588', layer: 'IN', nonPoiInterior: true, terms: ['单身公寓', '租赁公寓', '分让公寓', '公寓房间', 'マンション'] },
  { categoryId: 'IN_C000589', layer: 'IN', nonPoiInterior: true, terms: ['塔式公寓', '塔楼公寓', '超高层公寓', 'タワマン'] },
  { categoryId: 'IN_C000590', layer: 'IN', nonPoiInterior: true, terms: ['团地住宅', '公团住宅', 'UR团地', '团地楼'] },
  { categoryId: 'IN_C000592', layer: 'IN', nonPoiInterior: true, terms: ['古民家', '木造老宅', '下町长屋'] },
  { categoryId: 'IN_C000593', layer: 'IN', nonPoiInterior: true, terms: ['学生宿舍', '学生寮', '大学宿舍', '学生会馆'] },
  { categoryId: 'IN_C000594', layer: 'IN', nonPoiInterior: true, terms: ['合租屋', '青年合租屋', 'シェアハウス'] },
  { categoryId: 'IN_C000595', layer: 'IN', nonPoiInterior: true, terms: ['员工宿舍', '独身寮', '企业社宅', '社宅'] },

  // 日常餐饮、面类、和食烤肉、各国料理、咖啡甜品与酒场
  { categoryId: 'IN_C000003', layer: 'IN', terms: ['定食屋', '大众食堂', '街角食堂'] },
  { categoryId: 'IN_C000004', layer: 'IN', terms: ['牛丼店', '牛肉饭店'] },
  { categoryId: 'IN_C000005', layer: 'IN', terms: ['炸猪排店', '猪排专门店'] },
  { categoryId: 'IN_C000006', layer: 'IN', terms: ['咖喱店', '咖喱专门店', '咖喱屋'] },
  { categoryId: 'IN_C000007', layer: 'IN', terms: ['家庭餐厅', 'ファミレス'] },
  { categoryId: 'IN_C000008', layer: 'IN', terms: ['回转寿司', '回转寿司店'] },
  { categoryId: 'IN_C000010', layer: 'IN', terms: ['汉堡店', '西式快餐店', '炸鸡快餐店'] },
  { categoryId: 'IN_C000011', layer: 'IN', terms: ['便当店', '外带便当店', '饭团专门店'] },
  { categoryId: 'IN_C000012', layer: 'IN', terms: ['熟食铺', '炸鸡专门店', '惣菜店'] },
  { categoryId: 'IN_C000017', layer: 'IN', terms: ['拉面店', '拉面屋', 'ラーメン屋'] },
  { categoryId: 'IN_C000018', layer: 'IN', terms: ['沾面店', '油拌面店'] },
  { categoryId: 'IN_C000019', layer: 'IN', terms: ['立食荞麦', '站内面店'] },
  { categoryId: 'IN_C000020', layer: 'IN', terms: ['荞麦面店', '荞麦面屋'] },
  { categoryId: 'IN_C000021', layer: 'IN', terms: ['乌冬面店', '乌冬店'] },
  { categoryId: 'IN_C000024', layer: 'IN', terms: ['寿司店', '板前寿司'] },
  { categoryId: 'IN_C000025', layer: 'IN', terms: ['鳗鱼饭店', '鳗鱼料理店'] },
  { categoryId: 'IN_C000026', layer: 'IN', terms: ['天妇罗店'] },
  { categoryId: 'IN_C000027', layer: 'IN', terms: ['烤肉店', '日式烤肉店', '烧肉店'] },
  { categoryId: 'IN_C000028', layer: 'IN', terms: ['铁板烧店', '牛排店', '汉堡排店'] },
  { categoryId: 'IN_C000029', layer: 'IN', terms: ['御好烧店', '文字烧店'] },
  { categoryId: 'IN_C000030', layer: 'IN', terms: ['寿喜烧店', '涮涮锅店'] },
  { categoryId: 'IN_C000032', layer: 'IN', terms: ['怀石料理店', '割烹料亭', '料亭'] },
  { categoryId: 'IN_C000041', layer: 'IN', terms: ['中华料理店', '街角中华', '町中华'] },
  { categoryId: 'IN_C000044', layer: 'IN', terms: ['洋食屋', '传统洋食店'] },
  { categoryId: 'IN_C000045', layer: 'IN', terms: ['西餐厅', '意大利餐厅', '法式餐厅'] },
  { categoryId: 'IN_C000060', layer: 'IN', terms: ['咖啡馆', '咖啡店', '咖啡厅'] },
  { categoryId: 'IN_C000059', layer: 'IN', terms: ['纯吃茶', '吃茶店', '喫茶店'] },
  { categoryId: 'IN_C000061', layer: 'IN', terms: ['面包房', '面包店', '烘焙店'] },
  { categoryId: 'IN_C000063', layer: 'IN', terms: ['蛋糕店', '西点店', '甜品店'] },
  { categoryId: 'IN_C000064', layer: 'IN', terms: ['和果子铺', '和果子店', '甘味处'] },
  { categoryId: 'IN_C000066', layer: 'IN', terms: ['可丽饼店', '冰淇淋店'] },
  { categoryId: 'IN_C000068', layer: 'IN', terms: ['奶茶店', '外带茶饮店'] },
  { categoryId: 'IN_C000082', layer: 'IN', terms: ['居酒屋', '赤提灯酒场'] },
  { categoryId: 'IN_C000083', layer: 'IN', terms: ['烧鸟店', '烤鸡串店'] },
  { categoryId: 'IN_C000090', layer: 'IN', terms: ['立饮居酒屋', '立饮店'] },
  { categoryId: 'IN_C000098', layer: 'IN', terms: ['调酒吧', '鸡尾酒吧', '酒吧'] },
  { categoryId: 'IN_C000101', layer: 'IN', terms: ['爵士酒吧', '黑胶酒吧'] },
  { categoryId: 'IN_C000103', layer: 'IN', terms: ['夜店', 'DJ俱乐部'] },

  // 便利店、超市、药妆、零售与兴趣专门店
  { categoryId: 'IN_C000121', layer: 'IN', terms: ['便利店', 'コンビニ'] },
  { categoryId: 'IN_C000122', layer: 'IN', terms: ['超市', '食品超市', '生鲜超市'] },
  { categoryId: 'IN_C000124', layer: 'IN', terms: ['业务超市'] },
  { categoryId: 'IN_C000128', layer: 'IN', terms: ['药妆店', 'ドラッグストア'] },
  { categoryId: 'IN_C000129', layer: 'IN', terms: ['百元店', '百均店'] },
  { categoryId: 'IN_C000130', layer: 'IN', terms: ['综合折扣店', '量贩卖场'] },
  { categoryId: 'IN_C000134', layer: 'IN', terms: ['蔬果铺', '八百屋'] },
  { categoryId: 'IN_C000135', layer: 'IN', terms: ['鲜鱼铺', '鱼屋'] },
  { categoryId: 'IN_C000136', layer: 'IN', terms: ['精肉铺', '肉铺'] },
  { categoryId: 'IN_C000140', layer: 'IN', terms: ['酒类专卖店', '售酒店'] },
  { categoryId: 'IN_C000151', layer: 'IN', terms: ['家居五金中心', 'ホームセンター'] },
  { categoryId: 'IN_C000152', layer: 'IN', terms: ['家电量贩店', '电器卖场'] },
  { categoryId: 'IN_C000154', layer: 'IN', terms: ['粗点心铺', '駄菓子屋'] },
  { categoryId: 'IN_C000166', layer: 'IN', terms: ['服装店', '服饰店'] },
  { categoryId: 'IN_C000173', layer: 'IN', terms: ['美妆店', '化妆品店'] },
  { categoryId: 'IN_C000180', layer: 'IN', terms: ['书店', '综合书店'] },
  { categoryId: 'IN_C000182', layer: 'IN', terms: ['古书店', '旧书店'] },
  { categoryId: 'IN_C000183', layer: 'IN', terms: ['文具店'] },
  { categoryId: 'IN_C000185', layer: 'IN', terms: ['画材店', '美术用品店'] },
  { categoryId: 'IN_C000186', layer: 'IN', terms: ['乐器行', '乐器店', '琴行'] },
  { categoryId: 'IN_C000187', layer: 'IN', terms: ['唱片店', '中古唱片店', '黑胶唱片店', '黑胶店', '音像店'] },
  { categoryId: 'IN_C000193', layer: 'IN', terms: ['自行车店', '单车行'] },
  { categoryId: 'IN_C000195', layer: 'IN', terms: ['花店', '鲜花店'] },
  { categoryId: 'IN_C000196', layer: 'IN', terms: ['杂货店', '生活杂货铺'] },
  { categoryId: 'IN_C000197', layer: 'IN', terms: ['宠物店'] },
  { categoryId: 'IN_C000207', layer: 'IN', terms: ['古着店', '复古服饰店'] },
  { categoryId: 'IN_C000208', layer: 'IN', terms: ['中古游戏店', '二手音像店'] },

  // 亚文化、影院剧场、游艺、文化展馆、运动与温浴
  { categoryId: 'IN_C000219', layer: 'IN', terms: ['动漫周边店', '二次元周边店', '谷子店'] },
  { categoryId: 'IN_C000220', layer: 'IN', terms: ['同人志店', '漫画专门店'] },
  { categoryId: 'IN_C000221', layer: 'IN', terms: ['手办店', '模型店'] },
  { categoryId: 'IN_C000223', layer: 'IN', terms: ['扭蛋店', '扭蛋卖场'] },
  { categoryId: 'IN_C000228', layer: 'IN', terms: ['卡牌店', '集换卡牌店'] },
  { categoryId: 'IN_C000229', layer: 'IN', terms: ['桌游店', '跑团店', '桌游咖啡馆'] },
  { categoryId: 'IN_C000234', layer: 'IN', terms: ['女仆咖啡厅', '女仆咖啡馆'] },
  { categoryId: 'IN_C000245', layer: 'IN', terms: ['电影院', '影院'] },
  { categoryId: 'IN_C000249', layer: 'IN', terms: ['Livehouse', 'ライブハウス'] },
  { categoryId: 'IN_C000247', layer: 'IN', terms: ['音乐厅'] },
  { categoryId: 'IN_C000248', layer: 'IN', terms: ['小剧场', '话剧场'] },
  { categoryId: 'IN_C000254', layer: 'IN', terms: ['游戏机厅', '街机厅', 'ゲームセンター'] },
  { categoryId: 'IN_C000255', layer: 'IN', terms: ['卡拉OK', '卡拉OK包厢', 'KTV包厢'] },
  { categoryId: 'IN_C000256', layer: 'IN', terms: ['漫画吃茶', '漫咖', '网吧'] },
  { categoryId: 'IN_C000257', layer: 'IN', terms: ['保龄球馆'] },
  { categoryId: 'IN_C000258', layer: 'IN', terms: ['棒球打击场', '打击练习场'] },
  { categoryId: 'IN_C000263', layer: 'IN', terms: ['音乐排练室', '乐队练习室', '录音棚'] },
  { categoryId: 'IN_C000267', layer: 'IN', terms: ['柏青哥店', '小钢珠店', 'パチンコ店'] },
  { categoryId: 'IN_C000268', layer: 'IN', terms: ['麻将馆', '雀庄'] },
  { categoryId: 'IN_C000276', layer: 'IN', terms: ['博物馆'] },
  { categoryId: 'IN_C000277', layer: 'IN', terms: ['美术馆'] },
  { categoryId: 'IN_C000280', layer: 'IN', terms: ['画廊'] },
  { categoryId: 'IN_C000278', layer: 'IN', terms: ['科学馆', '天象馆'] },
  { categoryId: 'IN_C000289', layer: 'IN', terms: ['图书馆', '公共图书馆'] },
  { categoryId: 'IN_C000290', layer: 'IN', terms: ['自习室'] },
  { categoryId: 'IN_C000294', layer: 'IN', terms: ['动物园'] },
  { categoryId: 'IN_C000295', layer: 'IN', terms: ['水族馆'] },
  { categoryId: 'IN_C000296', layer: 'IN', terms: ['植物园'] },
  { categoryId: 'IN_C000297', layer: 'IN', terms: ['游乐园', '主题乐园'] },
  { categoryId: 'IN_C000299', layer: 'IN', terms: ['猫咖', '宠物咖啡馆'] },
  { categoryId: 'IN_C000309', layer: 'IN', terms: ['健身房'] },
  { categoryId: 'IN_C000308', layer: 'IN', terms: ['室内游泳馆', '游泳馆'] },
  { categoryId: 'IN_C000312', layer: 'IN', terms: ['钱汤', '公共澡堂'] },
  { categoryId: 'IN_C000313', layer: 'IN', terms: ['超级钱汤', '温浴中心', '温浴馆'] },
  { categoryId: 'IN_C000314', layer: 'IN', terms: ['桑拿馆', '桑拿房'] },

  // 神社寺院、交通站点、医疗便民、教育校园、酒店写字楼与商场
  { categoryId: 'IN_C000323', layer: 'IN', terms: ['神社', '氏神神社'] },
  { categoryId: 'IN_C000328', layer: 'IN', terms: ['寺院', '寺庙'] },
  { categoryId: 'IN_C000334', layer: 'IN', terms: ['教堂', '礼拜堂'] },
  { categoryId: 'IN_C000352', layer: 'IN', nonPoiInterior: true, terms: ['车站站台', '电车站台', '候车室'] },
  { categoryId: 'IN_C000350', layer: 'IN', nonPoiInterior: true, terms: ['检票口', '改札口'] },
  { categoryId: 'IN_C000360', layer: 'IN', terms: ['机场航站楼', '航站楼'] },
  { categoryId: 'IN_C000368', layer: 'IN', terms: ['投币停车场', '停车场'] },
  { categoryId: 'IN_C000371', layer: 'IN', terms: ['加油站'] },
  { categoryId: 'IN_C000398', layer: 'IN', terms: ['综合医院', '医院门诊'] },
  { categoryId: 'IN_C000399', layer: 'IN', nonPoiInterior: true, terms: ['住院病房', '医院病栋'] },
  { categoryId: 'IN_C000400', layer: 'IN', terms: ['内科诊所', '街区诊所'] },
  { categoryId: 'IN_C000401', layer: 'IN', terms: ['牙科诊所', '牙医诊所'] },
  { categoryId: 'IN_C000415', layer: 'IN', terms: ['调剂药局', '处方药局'] },
  { categoryId: 'IN_C000419', layer: 'IN', terms: ['动物医院', '宠物医院'] },
  { categoryId: 'IN_C000422', layer: 'IN', terms: ['美发沙龙', '美容室', '理发店'] },
  { categoryId: 'IN_C000434', layer: 'IN', terms: ['投币洗衣房', '自助洗衣房', 'コインランドリー'] },
  { categoryId: 'IN_C000435', layer: 'IN', terms: ['干洗店'] },
  { categoryId: 'IN_C000437', layer: 'IN', terms: ['不动产中介', '租房中介'] },
  { categoryId: 'IN_C000461', layer: 'IN', terms: ['区役所', '市役所'] },
  { categoryId: 'IN_C000464', layer: 'IN', terms: ['交番', '派出所'] },
  { categoryId: 'IN_C000473', layer: 'IN', terms: ['邮便局', '邮局'] },
  { categoryId: 'IN_C000474', layer: 'IN', terms: ['银行支行', '银行营业厅'] },
  { categoryId: 'IN_C000482', layer: 'IN', terms: ['公民馆', '社区活动中心'] },
  { categoryId: 'IN_C000507', layer: 'IN', terms: ['保育园'] },
  { categoryId: 'IN_C000508', layer: 'IN', terms: ['幼儿园'] },
  { categoryId: 'IN_C000519', layer: 'IN', nonPoiInterior: true, terms: ['高中教室', '初中教室', '学校教室', '教室走廊'] },
  { categoryId: 'IN_C000520', layer: 'IN', nonPoiInterior: true, terms: ['教职员室', '教师办公室'] },
  { categoryId: 'IN_C000521', layer: 'IN', nonPoiInterior: true, terms: ['学校保健室', '保健室'] },
  { categoryId: 'IN_C000523', layer: 'IN', nonPoiInterior: true, terms: ['校舍天台', '学校天台'] },
  { categoryId: 'IN_C000524', layer: 'IN', nonPoiInterior: true, terms: ['学校体育馆', '柔剑道场'] },
  { categoryId: 'IN_C000525', layer: 'IN', nonPoiInterior: true, terms: ['学校操场', '社团部室', '部室栋'] },
  { categoryId: 'IN_C000540', layer: 'IN', terms: ['大学讲义室', '阶梯教室', '大学校园'] },
  { categoryId: 'IN_C000541', layer: 'IN', nonPoiInterior: true, terms: ['大学研究室', '实验研究室'] },
  { categoryId: 'IN_C000544', layer: 'IN', nonPoiInterior: true, terms: ['轻音部室', '大学社团大楼'] },
  { categoryId: 'IN_C000553', layer: 'IN', terms: ['升学塾', '补习班'] },
  { categoryId: 'IN_C000555', layer: 'IN', terms: ['预备校'] },
  { categoryId: 'IN_C000558', layer: 'IN', terms: ['汽车教习所', '驾校'] },
  { categoryId: 'IN_C000572', layer: 'IN', terms: ['商务酒店'] },
  { categoryId: 'IN_C000574', layer: 'IN', terms: ['温泉旅馆', '和式旅馆'] },
  { categoryId: 'IN_C000575', layer: 'IN', terms: ['胶囊旅馆'] },
  { categoryId: 'IN_C000634', layer: 'IN', terms: ['情侣酒店', 'ラブホテル'] },
  { categoryId: 'IN_C000599', layer: 'IN', terms: ['商务写字楼', '办公大楼', '办公室'] },
  { categoryId: 'IN_C000602', layer: 'IN', terms: ['共享办公空间'] },
  { categoryId: 'IN_C000604', layer: 'IN', terms: ['国际展示场', '会展中心'] },
  { categoryId: 'IN_C000655', layer: 'IN', terms: ['百货商场', '百货店'] },
  { categoryId: 'IN_C000658', layer: 'IN', terms: ['购物中心', '大型商场'] },
  { categoryId: 'IN_C000661', layer: 'IN', terms: ['地下商业街', '地下街'] },
  { categoryId: 'IN_C000664', layer: 'IN', terms: ['百货地下食品街', 'デパ地下'] },
  { categoryId: 'IN_C000667', layer: 'IN', terms: ['美食广场'] },
  { categoryId: 'IN_C000685', layer: 'IN', terms: ['街头屋台', '关东煮屋台'] },
  { categoryId: 'IN_C000691', layer: 'IN', terms: ['流动餐车'] },

  // 街区与户外（EX）
  { categoryId: 'EX_C000014', layer: 'EX', terms: ['商店街', '买菜商店街'] },
  { categoryId: 'EX_C000012', layer: 'EX', terms: ['拱廊商店街', '天棚商店街'] },
  { categoryId: 'EX_C000023', layer: 'EX', terms: ['街头朝市', '露天早市'] },
  { categoryId: 'EX_C000026', layer: 'EX', terms: ['饮屋横丁', '居酒屋小巷'] },
  { categoryId: 'EX_C000027', layer: 'EX', terms: ['高架下酒场街'] },
  { categoryId: 'EX_C000042', layer: 'EX', terms: ['站前广场', '站前环形广场'] },
  { categoryId: 'EX_C000043', layer: 'EX', terms: ['学生街'] },
  { categoryId: 'EX_C000056', layer: 'EX', terms: ['一户建住宅街', '独栋住宅街', '闲静住宅区'] },
  { categoryId: 'EX_C000051', layer: 'EX', terms: ['集合住宅团地'] },
  { categoryId: 'EX_C000062', layer: 'EX', terms: ['下町窄巷', '木造长屋巷'] },
  { categoryId: 'EX_C000065', layer: 'EX', terms: ['神社参道', '表参道石灯笼'] },
  { categoryId: 'EX_C000087', layer: 'EX', terms: ['综合公园', '城市公园', '公园绿地'] },
  { categoryId: 'EX_C000093', layer: 'EX', terms: ['日本庭园'] },
  { categoryId: 'EX_C000098', layer: 'EX', terms: ['儿童公园', '街角小公园', '儿童游园'] },
  { categoryId: 'EX_C000102', layer: 'EX', terms: ['露营场', '露营地'] },
  { categoryId: 'EX_C000108', layer: 'EX', terms: ['石阶坡道', '长石阶'] },
  { categoryId: 'EX_C000113', layer: 'EX', terms: ['铁道平交道', '踏切'] },
  { categoryId: 'EX_C000114', layer: 'EX', terms: ['跨线天桥', '人行天桥', '高架桥洞'] },
  { categoryId: 'EX_C000123', layer: 'EX', terms: ['河川敷', '河滩草坪', '防洪堤岸'] },
  { categoryId: 'EX_C000125', layer: 'EX', terms: ['暗渠绿道', '亲水散步道'] },
  { categoryId: 'EX_C000135', layer: 'EX', terms: ['海水浴场', '海滨沙滩'] },
  { categoryId: 'EX_C000148', layer: 'EX', terms: ['山顶展望台'] },
  { categoryId: 'EX_C000149', layer: 'EX', terms: ['观景坡'] },
]);

const builtinByCategory = new Map(GENERIC_VENUE_INTENTS.map(row=>[row.categoryId,row]));
export function withBuiltinPriorityKeywords(node) {
  const spec = builtinByCategory.get(node.id);
  return spec && spec.layer === node.layer && node.nodeRole === 'place_type'
    ? {...node,defaultPriorityKeywords:[...spec.terms]} : node;
}

function termIndex(specs) {
  const keywordKeys = new Map(), byInitial = new Map();
  for (const spec of specs) for (const term of spec.terms) {
    const folded = foldSmartKey(term);
    if (!folded) continue;
    const initial = String.fromCodePoint(folded.codePointAt(0));
    keywordKeys.set(term, folded);
    if (!byInitial.has(initial)) byInitial.set(initial, new Set());
    byInitial.get(initial).add(spec);
  }
  return {keywordKeys,byInitial};
}
const defaults = termIndex(GENERIC_VENUE_INTENTS);
const dictionaries = new WeakMap();
function boardTerms(data) {
  const index = spatialPlaceTypeIndex(data.materialLibrary?.categories);
  if (!dictionaries.has(index)) {
    const specs = index.rows.filter(row=>row.effectivePriorityKeywords.length).map(row=>({
      categoryId:row.id,layer:row.layer,terms:row.effectivePriorityKeywords,
      controls:row.pathIds.map(id=>'LJ_MATERIAL_/'+encodeURIComponent(id)),
    }));
    dictionaries.set(index,termIndex(specs));
  }
  return dictionaries.get(index);
}

const negativePrefix = /(?:并非|不是|(?:没(?:有)?|不)(?:打算|准备|想|会|曾)?(?:去|走进|进去|进|经过|途经|到过|到|逛|找|在)|别(?:去|进))过?(?:附近的?|那[家间个座]|这[家间个座]|任何(?:一[家间个座])?|一家|那条|这条)*\s*$/u;
const negativeSuffix = /^(?:(?:に[はも]?|へ[はも]?|を|は)(?:行か(?:ない|なかった)|行きません|寄ら(?:ない|なかった)|入ら(?:ない|なかった))|(?:に)?(?:じゃない|ではない)|(?:并)?没(?:有)?去过)/u;
const virtualPrefix = /(?:线上|网上|网络|虚拟|脑内|脑海里|内心)(?:的)?$|(?:想起|回忆起)(?:了)?(?:那[家间条座])?$/u;

function collectTerms(text,{keywordKeys,byInitial},settings) {
  const scanner = createSmartTextScanner([text], keywordKeys), raw = scanner.normalizedInputs[0];
  const candidates = new Set(), spans = [];
  for (const initial of scanner.dictionaryInitials()) for (const spec of byInitial.get(initial) || []) candidates.add(spec);
  for (const spec of candidates) {
    if (settings?.groups && spec.controls?.some(id=>settings.groups[id]===false)) continue;
    const distinct = new Set(spec.terms.flatMap(term => scanner.matchedRawSpans(term)));
    for (const trigger of distinct) {
      for (let position=raw.indexOf(trigger); position!==-1; position=raw.indexOf(trigger,position+1)) {
        const triggerEnd = position + trigger.length;
        if ((/^[a-z0-9]/i.test(trigger) && /[a-z0-9]/i.test(raw[position-1] || '')) ||
          (/[a-z0-9]$/i.test(trigger) && /[a-z0-9]/i.test(raw[triggerEnd] || ''))) continue;
        spans.push({categoryId:spec.categoryId,layer:spec.layer,nonPoiInterior:Boolean(spec.nonPoiInterior),trigger,position,triggerEnd,length:trigger.length});
      }
    }
  }
  spans.sort((a,b) => a.position-b.position || b.length-a.length);
  let coveredEnd = -1, coveredStart = -1;
  const found = [], rejected = new Set();
  for (const hit of spans) {
    // 同一段文字可给多类提权，只有被更完整词组覆盖的短词才跳过。
    if (hit.triggerEnd <= coveredEnd && (hit.position !== coveredStart || hit.triggerEnd !== coveredEnd)) continue;
    coveredStart = hit.position;
    coveredEnd = hit.triggerEnd;
    const before = foldSmartKey(raw.slice(Math.max(0,hit.position-26),hit.position));
    const after = foldSmartKey(raw.slice(hit.triggerEnd,hit.triggerEnd+15));
    if (negativePrefix.test(before) || negativeSuffix.test(after) || virtualPrefix.test(before) ||
        (foldSmartKey(hit.trigger) === '画廊' && /^模式/u.test(after))) {
      rejected.add(hit.categoryId);
    } else found.push(hit);
  }
  return {found:found.sort((a,b)=>b.triggerEnd-a.triggerEnd || b.length-a.length), rejected};
}

export function detectGenericVenueIntents(entries = [], {maxEntries=2, layer, cache, dictionary=defaults, settings} = {}) {
  const hits = [], seen = new Set();
  for (const [entryIndex,entry] of entries.slice(0,maxEntries).entries()) {
    const bounded = entry.locationBoundary != null;
    let text = String(entry.text || ''), offset = 0;
    const fields = structuredSceneFields(text);
    const location = bounded && fields.findLast(field => field.kind === 'location' || field.kind === 'destination');
    const masked = placeScanText(text, fields);
    if (location) {
      offset = text.slice(0,location.valueStart).normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g,'').toLocaleLowerCase().length;
      text = masked.slice(location.valueStart);
    } else {
      text = masked;
    }
    const terms = cache?.get(text) || collectTerms(text,dictionary,settings);
    cache?.set(text, terms);
    for (const hit of terms.found) {
      if ((layer && hit.layer !== layer) || seen.has(hit.categoryId)) continue;
      seen.add(hit.categoryId);
      hits.push({...hit,position:hit.position+offset,triggerEnd:hit.triggerEnd+offset,entryIndex,entry});
    }
    for (const id of terms.rejected) seen.add(id);
    if (bounded || entry.hasPriorityTags || hits.length) break;
  }
  return hits;
}

export function channelVenueIntents(inEntries, exEntries, data, settings) {
  const options = {cache:new Map(),dictionary:data ? boardTerms(data) : defaults,settings};
  const read = (layer,entries) => settings?.layers?.[layer] === false || settings?.groups?.['LJ_MATERIAL_LAYER_'+layer] === false
    ? [] : detectGenericVenueIntents(entries,{...options,layer});
  return [...read('IN',inEntries), ...read('EX',exEntries)];
}

export function boostedCategorySetFromIntents(intents = []) {
  return new Set(intents.map(hit=>hit.categoryId));
}
