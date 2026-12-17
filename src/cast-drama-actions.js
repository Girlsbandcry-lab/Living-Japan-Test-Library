// Phase 2 Step 1B: V3.1 all 46 single-Kanji prefixes -> 39 scene drama action groups,
// dynamic distance travel mode filtering, physical comment/prose isolation & pure #send_textarea append.
import { MAP_POINT_CATEGORIES_V3, resolvePlaceTaxonomyNode, canonicalPlaceTypePath, resolveCanonicalTypeId } from './place-taxonomy-v3.js';
import { buildLocationComment, buildTrafficComment, isSameStationWalk } from './traffic-comment.js';
import { qualifiedInjectionName } from './injection-names.js';

export const ALL_46_PREFIXES = new Set(MAP_POINT_CATEGORIES_V3.map(item => item.id));

// Cleaned neutral modern Mandarin V3.1 39-group drama action dictionary (zero regional slang, zero trailing periods).
export const V31_SCENES = Object.freeze([
  {
    id: 's01', code: '1', seal: '食', tone: 'copper', title: '食堂 · 拉面 · 餐馆',
    actions: [
      { tag: '和TA拼桌吃饭', off: '去{p}和{b}拼桌吃饭', on: '在{p}和{b}拼桌吃饭' },
      { tag: '请TA吃饭', off: '去{p}请{b}吃饭', on: '在{p}请{b}吃饭' },
      { tag: '让TA请客吃饭', off: '去{p}让{b}请客吃饭', on: '在{p}让{b}请客吃饭' },
      { tag: '给TA加道菜', off: '去{p}给{b}加道菜', on: '在{p}给{b}加道菜' },
    ],
  },
  {
    id: 's02a', code: '2A', seal: '咖', tone: 'copper', title: '咖啡馆 · 纯吃茶 · 茶寮',
    actions: [
      { tag: '坐到TA对面', off: '去{p}坐到{b}对面', on: '在{p}坐到{b}对面' },
      { tag: '点份甜点分给TA', off: '去{p}点份甜点分给{b}', on: '在{p}点份甜点分给{b}' },
      { tag: '帮TA续杯买单', off: '去{p}帮{b}续杯买单', on: '在{p}帮{b}续杯买单' },
    ],
  },
  {
    id: 's02b', code: '2B', seal: '甜', tone: 'copper', title: '面包房 · 和果子外带铺',
    actions: [
      { tag: '一起挑点心', off: '去{p}和{b}一起挑点心', on: '在{p}和{b}一起挑点心' },
      { tag: '买份点心送给TA', off: '去{p}买份点心送给{b}', on: '在{p}买份点心送给{b}' },
      { tag: '看中最后一份点心', off: '去{p}和{b}看中最后一份招牌点心', on: '在{p}和{b}看中最后一份招牌点心' },
    ],
  },
  {
    id: 's03', code: '3', seal: '摊', tone: 'copper', title: '屋台 · 餐车 · 祭典露店',
    actions: [
      { tag: '摊前分着吃', off: '去{p}摊前和{b}分着吃', on: '在{p}摊前和{b}分着吃' },
      { tag: '抢先帮TA付钱', off: '去{p}抢先帮{b}付钱', on: '在{p}抢先帮{b}付钱' },
      { tag: '买完拉TA边走边吃', off: '去{p}买完拉{b}边走边吃', on: '在{p}买完拉{b}边走边吃' },
    ],
  },
  {
    id: 's04a', code: '4A', seal: '酒', tone: 'copper', title: '居酒屋 · 立饮 · 酒吧',
    actions: [
      { tag: '和TA碰一杯', off: '去{p}和{b}碰一杯', on: '在{p}和{b}碰一杯' },
      { tag: '吧台请喝一杯', off: '去{p}吧台请{b}喝一杯', on: '在{p}吧台请{b}喝一杯' },
      { tag: '劝TA少喝点', off: '去{p}劝{b}少喝点', on: '在{p}劝{b}少喝点' },
      { tag: '接喝醉的TA回去', off: '去{p}接喝醉的{b}回去', on: '在{p}接喝醉的{b}回去' },
    ],
  },
  {
    id: 's04b', code: '4B', seal: '酒', tone: 'copper', title: '夜店 · DJ俱乐部',
    actions: [
      { tag: '拉TA进舞池', off: '去{p}拉{b}进舞池', on: '在{p}拉{b}进舞池' },
      { tag: '吧台请喝一杯', off: '去{p}吧台请{b}喝一杯', on: '在{p}吧台请{b}喝一杯' },
      { tag: '带TA出来透口气', off: '去{p}带{b}出来透口气', on: '带{b}出{p}透口气' },
    ],
  },
  {
    id: 's05', code: '5', seal: '便', tone: 'pine', title: '便利店 · 超市 · 药妆生鲜',
    actions: [
      { tag: '往购物篮放零食', off: '去{p}往{b}购物篮里放零食', on: '在{p}往{b}购物篮里放零食' },
      { tag: '帮TA提买好的东西', off: '去{p}帮{b}提买好的东西', on: '在{p}帮{b}提买好的东西' },
      { tag: '买完在门口分着吃', off: '去{p}买完吃的和{b}在门口分着吃', on: '在{p}买完吃的和{b}在门口分着吃' },
    ],
  },
  {
    id: 's06a', code: '6A', seal: '书', tone: 'accent', title: '书店 · 古书店',
    actions: [
      { tag: '看TA在翻什么书', off: '去{p}凑近看{b}在翻什么书', on: '在{p}凑近看{b}在翻什么书' },
      { tag: '挑本书推荐给TA', off: '去{p}挑本书推荐给{b}', on: '在{p}挑本书推荐给{b}' },
      { tag: '伸手拿同一本书', off: '去{p}和{b}伸手拿同一本书', on: '在{p}和{b}伸手拿同一本书' },
    ],
  },
  {
    id: 's06b', code: '6B', seal: '书', tone: 'accent', title: '唱片店 · 乐器行',
    actions: [
      { tag: '听TA试弹乐器', off: '去{p}听{b}试弹乐器', on: '在{p}听{b}试弹乐器' },
      { tag: '分戴耳机试听唱片', off: '去{p}和{b}分戴耳机试听唱片', on: '在{p}和{b}分戴耳机试听唱片' },
      { tag: '劝TA买下看中的琴', off: '去{p}劝{b}买下看中的琴', on: '在{p}劝{b}买下看中的琴' },
    ],
  },
  {
    id: 's06c', code: '6C', seal: '漫', tone: 'accent', title: '动漫周边 · 扭蛋 · 联名店',
    actions: [
      { tag: '陪TA抽扭蛋拆盲盒', off: '去{p}陪{b}抽扭蛋拆盲盒', on: '在{p}陪{b}抽扭蛋拆盲盒' },
      { tag: '交换重复的周边', off: '去{p}和{b}交换重复的周边', on: '在{p}和{b}交换重复的周边' },
      { tag: '撞见TA在买周边', off: '去{p}撞见{b}在买周边', on: '在{p}撞见{b}在买周边' },
    ],
  },
  {
    id: 's06d', code: '6D', seal: '旧', tone: 'accent', title: '服饰古着 · 花店宠物 · 杂货',
    actions: [
      { tag: '帮TA参考试穿', off: '去{p}帮{b}参考试穿', on: '在{p}帮{b}参考试穿' },
      { tag: '挑件衣服给TA试', off: '去{p}挑件衣服给{b}试', on: '在{p}挑件衣服给{b}试' },
      { tag: '互挑一身穿搭', off: '去{p}和{b}互挑一身穿搭', on: '在{p}和{b}互挑一身穿搭' },
    ],
  },
  {
    id: 's07', code: '7', seal: '商', tone: 'accent', title: '百货商场 · 购物中心 · 地下街',
    actions: [
      { tag: '拉TA去食品区试吃', off: '去{p}拉{b}去食品区试吃', on: '在{p}拉{b}去食品区试吃' },
      { tag: '陪TA逛街帮拿东西', off: '去{p}陪{b}逛街帮拿东西', on: '在{p}陪{b}逛街帮拿东西' },
      { tag: '悄悄给TA买件礼物', off: '去{p}悄悄给{b}买件礼物', on: '在{p}悄悄给{b}买件礼物' },
    ],
  },
  {
    id: 's08a', code: '8A', seal: '剧', tone: 'accent', title: '电影院',
    actions: [
      { tag: '买邻座票看同一场', off: '去{p}买邻座票和{b}看同一场', on: '在{p}买邻座票和{b}看同一场' },
      { tag: '买爆米花饮料分吃', off: '去{p}买爆米花饮料分给{b}', on: '在{p}买爆米花饮料分给{b}' },
      { tag: '散场聊刚才的电影', off: '去{p}散场后和{b}聊刚才的电影', on: '在{p}散场后和{b}聊刚才的电影' },
    ],
  },
  {
    id: 's08b', code: '8B', seal: '剧', tone: 'copper', title: 'Livehouse · 剧场 · 音乐厅',
    actions: [
      { tag: '和TA站前排看演出', off: '去{p}和{b}站前排看演出', on: '在{p}和{b}站前排看演出' },
      { tag: '带慰问品去后台', off: '带慰问品去{p}后台看{b}', on: '在{p}带慰问品去后台看{b}' },
      { tag: '散场在出口拦住TA', off: '去{p}散场出口拦住{b}', on: '在{p}散场出口拦住{b}' },
    ],
  },
  {
    id: 's09a', code: '9A', seal: '歌', tone: 'copper', title: '卡拉OK包厢',
    actions: [
      { tag: '进包厢合唱一首', off: '去{p}进包厢和{b}合唱一首', on: '在{p}进包厢和{b}合唱一首' },
      { tag: '点饮料小吃听TA唱', off: '去{p}点饮料小吃听{b}唱', on: '在{p}点饮料小吃听{b}唱' },
      { tag: '进包厢抢麦克风', off: '去{p}进{b}的包厢抢麦克风', on: '在{p}进{b}的包厢抢麦克风' },
    ],
  },
  {
    id: 's09b', code: '9B', seal: '歌', tone: 'accent', title: '音乐排练室 · 录音棚',
    actions: [
      { tag: '和TA合奏排练', off: '去{p}和{b}合奏排练', on: '在{p}和{b}合奏排练' },
      { tag: '带饮料去听排练', off: '带饮料去{p}听{b}排练', on: '在{p}听{b}排练' },
      { tag: '帮TA调音搬设备', off: '去{p}帮{b}调音搬设备', on: '在{p}帮{b}调音搬设备' },
    ],
  },
  {
    id: 's10a', code: '10A', seal: '游', tone: 'copper', title: '街机 · 球馆 · 打击场 · 乐园',
    actions: [
      { tag: '投币向TA发起对战', off: '去{p}投币向{b}发起对战', on: '在{p}投币向{b}发起对战' },
      { tag: '帮TA夹娃娃赢奖品', off: '去{p}帮{b}夹娃娃赢奖品', on: '在{p}帮{b}夹娃娃赢奖品' },
      { tag: '在旁边看TA玩', off: '去{p}在旁边看{b}玩', on: '在{p}旁边看{b}玩' },
    ],
  },
  {
    id: 's10b', code: '10B', seal: '游', tone: 'accent', title: '漫画吃茶 · 包厢网吧',
    actions: [
      { tag: '开相邻包厢', off: '去{p}开相邻包厢找{b}', on: '在{p}换到{b}相邻包厢' },
      { tag: '共用一间包厢看漫画', off: '去{p}和{b}共用一间包厢看漫画', on: '在{p}和{b}共用一间包厢看漫画' },
      { tag: '在饮料吧撞见TA', off: '去{p}在饮料吧撞见接饮料的{b}', on: '在{p}饮料吧撞见接饮料的{b}' },
    ],
  },
  {
    id: 's10c', code: '10C', seal: '游', tone: 'copper', title: '柏青哥 · 麻将棋室 · 赛马',
    actions: [
      { tag: '同桌打一局', off: '去{p}和{b}同桌打一局', on: '在{p}和{b}同桌打一局' },
      { tag: '坐TA旁边玩一局', off: '去{p}坐{b}旁边玩一局', on: '在{p}坐{b}旁边玩一局' },
      { tag: '把TA从机台边拉走', off: '去{p}把{b}从机台边拉走', on: '在{p}把{b}从机台边拉走' },
    ],
  },
  {
    id: 's11', code: '11', seal: '馆', tone: 'pine', title: '博物美术馆 · 动植物水族馆',
    actions: [
      { tag: '凑近看同件展品', off: '去{p}凑近看{b}在看的展品', on: '在{p}凑近看{b}在看的展品' },
      { tag: '在商店买纪念品送TA', off: '去{p}商店买纪念品送给{b}', on: '在{p}商店买纪念品送给{b}' },
      { tag: '小声聊展品看法', off: '去{p}小声和{b}聊对展品的看法', on: '在{p}小声和{b}聊对展品的看法' },
    ],
  },
  {
    id: 's12', code: '12', seal: '图', tone: 'pine', title: '图书馆 · 自习室 · 体验工坊',
    actions: [
      { tag: '坐TA旁边安静看书', off: '去{p}坐{b}旁边安静看书', on: '在{p}坐{b}旁边安静看书' },
      { tag: '给犯困的TA买饮料', off: '去{p}给犯困的{b}买罐饮料', on: '在{p}给犯困的{b}买罐饮料' },
      { tag: '给TA传纸条', off: '去{p}给{b}传纸条', on: '在{p}给{b}传纸条' },
    ],
  },
  {
    id: 's13', code: '13', seal: '体', tone: 'pine', title: '体育馆 · 健身房 · 武道场',
    actions: [
      { tag: '约TA比试一场', off: '去{p}约{b}比试一场', on: '在{p}约{b}比试一场' },
      { tag: '在场边递毛巾和水', off: '去{p}场边给{b}递毛巾和水', on: '在{p}场边给{b}递毛巾和水' },
      { tag: '给TA当陪练计分', off: '去{p}给{b}当陪练计分', on: '在{p}给{b}当陪练计分' },
    ],
  },
  {
    id: 's14', code: '14', seal: '汤', tone: 'pine', title: '钱汤 · 温泉 · 桑拿',
    actions: [
      { tag: '在休息处坐下聊天', off: '去{p}休息处和{b}坐下聊天', on: '在{p}休息处和{b}坐下聊天' },
      { tag: '泡完澡请喝冰牛奶', off: '去{p}泡完澡请{b}喝冰牛奶', on: '在{p}泡完澡请{b}喝冰牛奶' },
      { tag: '在门口撞见泡完出来', off: '去{p}门口撞见刚泡完出来的{b}', on: '在{p}门口撞见刚泡完出来的{b}' },
    ],
  },
  {
    id: 's15a', code: '15A', seal: '社', tone: 'copper', title: '神社 · 寺院',
    actions: [
      { tag: '一起投币参拜', off: '去{p}和{b}一起投币参拜', on: '在{p}和{b}一起投币参拜' },
      { tag: '求一枚御守送给TA', off: '去{p}求一枚御守送给{b}', on: '在{p}求一枚御守送给{b}' },
      { tag: '抽签比运势', off: '去{p}和{b}抽签比运势', on: '在{p}和{b}抽签比运势' },
    ],
  },
  {
    id: 's15b', code: '15B', seal: '宗', tone: 'muted', title: '墓园 · 纳骨堂 · 葬仪斋场',
    actions: [
      { tag: '陪TA献花扫墓', off: '去{p}陪{b}献花扫墓', on: '在{p}陪{b}献花扫墓' },
      { tag: '站身旁安静陪着', off: '去{p}站在{b}身旁安静陪着', on: '在{p}站在{b}身旁安静陪着' },
      { tag: '在出口接TA回去', off: '去{p}出口接{b}一起回去', on: '在{p}出口接{b}一起回去' },
    ],
  },
  {
    id: 's16', code: '16', seal: '医', tone: 'pine', title: '医院 · 诊所 · 药局兽医',
    actions: [
      { tag: '陪TA挂号候诊', off: '去{p}陪{b}挂号候诊', on: '在{p}陪{b}挂号候诊' },
      { tag: '带探病礼物去看TA', off: '带探病礼物去{p}看{b}', on: '在{p}把探病礼物递给{b}' },
      { tag: '帮TA去拿药缴费', off: '去{p}帮{b}去拿药缴费', on: '在{p}帮{b}去拿药缴费' },
    ],
  },
  {
    id: 's17a', code: '17A', seal: '修', tone: 'accent', title: '理发美容 · 投币洗衣 · 中介',
    actions: [
      { tag: '陪TA等衣服烘干', off: '去{p}陪{b}等衣服烘干', on: '在{p}陪{b}等衣服烘干' },
      { tag: '帮TA叠烘好的衣服', off: '去{p}帮{b}叠烘好的衣服', on: '在{p}帮{b}叠烘好的衣服' },
      { tag: '买饮料陪等边聊', off: '去{p}买罐饮料陪{b}边等边聊', on: '在{p}买罐饮料陪{b}边等边聊' },
    ],
  },
  {
    id: 's17b', code: '17B', seal: '警', tone: 'accent', title: '官公署 · 邮局银行 · 交番警署',
    actions: [
      { tag: '陪TA说明情况办手续', off: '去{p}陪{b}说明情况办手续', on: '在{p}陪{b}说明情况办手续' },
      { tag: '帮TA填表取号', off: '去{p}帮{b}填表取号', on: '在{p}帮{b}填表取号' },
      { tag: '去接被留下的TA', off: '去{p}接被留下的{b}', on: '在{p}接走{b}' },
    ],
  },
  {
    id: 's18a', code: '18A', seal: '校', tone: 'pine', title: '初高中校园',
    actions: [
      { tag: '一起吃午饭', off: '去{p}和{b}一起吃午饭', on: '在{p}和{b}一起吃午饭' },
      { tag: '在校门口等放学同走', off: '去{p}校门口等{b}放学一起走', on: '在{p}校门口等{b}放学一起走' },
      { tag: '约TA去天台说话', off: '去{p}约{b}上天台说话', on: '约{b}去{p}天台说话' },
    ],
  },
  {
    id: 's18b', code: '18B', seal: '大', tone: 'pine', title: '大学 · 专门 · 私塾驾校 · 幼小',
    actions: [
      { tag: '旁听TA的课坐旁边', off: '去{p}旁听{b}的课坐旁边', on: '在{p}旁听{b}的课坐旁边' },
      { tag: '下课找TA借笔记', off: '去{p}下课找{b}借笔记', on: '下课在{p}找{b}借笔记' },
      { tag: '去部室研究室叫TA', off: '去{p}研究室或部室叫{b}出来', on: '在{p}去部室叫{b}出来' },
    ],
  },
  {
    id: 's19', code: '19', seal: '站', tone: 'accent', title: '车站 · 机场码头巴士 · 服务区',
    actions: [
      { tag: '赶上坐同一班车', off: '去{p}赶上{b}坐同一班车', on: '在{p}赶上{b}坐同一班车' },
      { tag: '去检票口接TA', off: '去{p}检票口接{b}', on: '在{p}检票口接{b}' },
      { tag: '拉住正要进闸机的TA', off: '去{p}拉住正要进闸机的{b}', on: '在{p}拉住正要进闸机的{b}' },
    ],
  },
  {
    id: 's20', code: '20', seal: '住', tone: 'muted', title: '私宅 · 公寓 · 团地 · 宿舍',
    actions: [
      { tag: '按门铃找TA', off: '去{p}按门铃找{b}', on: '在{p}帮{b}做饭收拾' },
      { tag: '带东西送给TA', off: '带东西去{p}送给{b}', on: '在{p}把带来的东西拿给{b}' },
      { tag: '上门做客', off: '去{p}找{b}做客', on: '在{p}留下来陪{b}聊天' },
    ],
  },
  {
    id: 's21', code: '21', seal: '宿', tone: 'accent', title: '酒店 · 温泉旅馆 · 民宿',
    actions: [
      { tag: '约到大堂见面', off: '去{p}约{b}到大堂见面', on: '约{b}到{p}大堂见面' },
      { tag: '帮搬行李办入住', off: '去{p}帮{b}搬行李办入住', on: '在{p}帮{b}搬行李办入住' },
      { tag: '去敲TA的房门', off: '去{p}敲{b}的房门', on: '在{p}约{b}换浴衣出去逛' },
    ],
  },
  {
    id: 's22a', code: '22A', seal: '建', tone: 'muted', title: '写字楼 · 会展 · 工厂台站',
    actions: [
      { tag: '楼下接加班下班', off: '去{p}楼下接加班的{b}下班', on: '在{p}楼下接加班的{b}下班' },
      { tag: '带饮料点心去探班', off: '带饮料点心去{p}探{b}的班', on: '在{p}把饮料点心递给{b}' },
      { tag: '约TA出来透口气', off: '去{p}约{b}出来透口气', on: '约{b}从{p}出来透口气' },
    ],
  },
  {
    id: 's22b', code: '22B', seal: '风', tone: 'copper', title: '情侣酒店 · 成人场所',
    actions: [
      { tag: '和TA一起进去', off: '去{p}和{b}一起进去', on: '在{p}和{b}一起进去' },
      { tag: '把TA带走', off: '去{p}把{b}带走', on: '在{p}把{b}带走' },
      { tag: '在门外撞见TA', off: '经过{p}外撞见{b}', on: '在{p}外撞见{b}' },
    ],
  },
  {
    id: 's23a', code: '23A', seal: '街', tone: 'copper', title: '商店街 · 参道老街',
    actions: [
      { tag: '边走边逛小吃摊', off: '去{p}和{b}边走边逛小吃摊', on: '在{p}和{b}边走边逛小吃摊' },
      { tag: '拉TA进路边小店看', off: '去{p}拉{b}进路边小店看看', on: '在{p}拉{b}进路边小店看看' },
      { tag: '从背后拍TA一下', off: '去{p}从背后拍一下逛街的{b}', on: '从背后拍一下在{p}逛街的{b}' },
    ],
  },
  {
    id: 's23b', code: '23B', seal: '街', tone: 'copper', title: '夜间饮屋横丁 · 高架下',
    actions: [
      { tag: '挑家小店进去', off: '去{p}和{b}挑家小店进去', on: '在{p}和{b}挑家小店进去' },
      { tag: '扶喝醉的TA走', off: '去{p}扶喝醉的{b}走', on: '在{p}扶喝醉的{b}走' },
      { tag: '拉TA换家店接着喝', off: '去{p}拉{b}换家店接着喝', on: '在{p}拉{b}换家店接着喝' },
    ],
  },
  {
    id: 's23c', code: '23C', seal: '桥', tone: 'accent', title: '铁道口 · 坂道石阶 · 桥梁天桥',
    actions: [
      { tag: '并排等电车过去', off: '去{p}和{b}并排等电车过去', on: '在{p}和{b}并排等电车过去' },
      { tag: '帮提东西一起走', off: '去{p}帮{b}提东西一起走', on: '在{p}帮{b}提东西一起走' },
      { tag: '隔着栏杆朝对面招手', off: '去{p}隔着栏杆朝对面的{b}招手', on: '在{p}隔着栏杆朝对面的{b}招手' },
    ],
  },
  {
    id: 's23d', code: '23D', seal: '园', tone: 'pine', title: '公园 · 河川海滩 · 山岳展望',
    actions: [
      { tag: '去长椅坐到TA旁边', off: '去{p}长椅坐到{b}旁边', on: '在{p}长椅坐到{b}旁边' },
      { tag: '买罐饮料递给TA', off: '买罐饮料去{p}递给{b}', on: '买罐饮料递给在{p}的{b}' },
      { tag: '陪TA散步', off: '去{p}陪{b}散步', on: '在{p}陪{b}散步' },
    ],
  },
  {
    id: 'unknown', code: '兜底', seal: '?', tone: 'muted', title: '未知地点（尚未确认具体坐标）',
    isUnknown: true,
    actions: [],
  },
]);

export const SCENE_MAP = Object.freeze(Object.fromEntries(V31_SCENES.map(s => [s.id, s])));

const PREFIX_PRIMARY_SCENE = Object.freeze({
  '食': 's01',
  '面': 's01',
  '咖': 's02a',
  '甜': 's02b',
  '摊': 's03',
  '酒': 's04a',
  '便': 's05',
  '超': 's05',
  '药': 's05',
  '书': 's06a',
  '漫': 's06c',
  '服': 's06d',
  '旧': 's06d',
  '趣': 's06d',
  '店': 's06d',
  '商': 's07',
  '剧': 's08b',
  '歌': 's09a',
  '游': 's10a',
  '馆': 's11',
  '图': 's12',
  '体': 's13',
  '汤': 's14',
  '社': 's15a',
  '寺': 's15a',
  '宗': 's15b',
  '医': 's16',
  '美': 's17a',
  '修': 's17a',
  '政': 's17b',
  '警': 's17b',
  '邮': 's17b',
  '校': 's18a',
  '大': 's18b',
  '站': 's19',
  '交': 's19',
  '住': 's20',
  '宿': 's21',
  '建': 's22a',
  '风': 's22b',
  '带': 's23a',
  '街': 's23a',
  '桥': 's23c',
  '园': 's23d',
  '水': 's23d',
  '山': 's23d',
});

export function mapTaxonomyToDramaSceneId(prefix, nodeId = '', typesText = '') {
  const id = resolveCanonicalTypeId(nodeId) || nodeId;
  const path = canonicalPlaceTypePath(id);
  const beneath = parent => parent !== id && path.includes(parent);
  // The sign on a backstage room is often the sign of the public venue upstairs.
  if (beneath('IN_C000704')) return 's20';
  if (beneath('IN_C000736')) return prefix === '住' ? 's20' : 's22a';
  if (beneath('IN_C000755')) {
    if (['IN_C000776', 'IN_C000780', 'IN_C000781', 'IN_C000782'].some(key => path.includes(key))) return 's09b';
    return 's22a';
  }
  if (beneath('IN_C000835') ||
      beneath('IN_C000844') ||
      id === 'IN_C000883') return 's17b';
  if (beneath('IN_C000834')) {
    if (prefix === '宗') return 's15a';
    if (prefix === '医') return 's16';
    if (prefix === '旧' || prefix === '趣') return 's06d';
    return 's22a';
  }
  const txt = String(typesText || '');
  switch (prefix) {
    case '甜':
      if (['IN_C000067', 'IN_C000070'].some(key => path.includes(key)) || /芭菲|豆花/u.test(txt)) return 's02a';
      return 's02b';
    case '酒':
      if (['IN_C000103', 'IN_C000118'].some(key => path.includes(key)) || /夜店|舞池|DJ俱乐部/iu.test(txt)) return 's04b';
      return 's04a';
    case '药':
      if (beneath('IN_C000396') || /调剂药局|处方药局/u.test(txt)) return 's16';
      return 's05';
    case '书':
      if (['IN_C000186', 'IN_C000187'].some(key => path.includes(key)) || /乐器|唱片|黑胶|音像/u.test(txt)) return 's06b';
      return 's06a';
    case '剧':
      if (path.includes('IN_C000244') || /电影|影院|影城|シネマ/iu.test(txt)) return 's08a';
      return 's08b';
    case '歌':
      if (['IN_C000231', 'IN_C000263', 'IN_C000431', 'IN_C000442', 'IN_C000532', 'IN_C000561', 'IN_C000562', 'IN_C000650', 'IN_C000769', 'IN_C000771', 'IN_C000781', 'IN_C000789', 'IN_C000791', 'IN_C000797'].some(key => path.includes(key)) || /排练|录音|スタジオ/iu.test(txt)) return 's09b';
      return 's09a';
    case '游':
      if (['IN_C000212', 'IN_C000220', 'IN_C000256', 'IN_C000771'].some(key => path.includes(key)) || /漫咖|漫画吃茶|网吧/u.test(txt)) return 's10b';
      if (['IN_C000075', 'IN_C000266', 'IN_C000564', 'IN_C000734', 'IN_C000807', 'IN_C000808', 'IN_C000809', 'IN_C000810', 'IN_C000852', 'EX_C000074', 'EX_C000144', 'EX_C000151'].some(key => path.includes(key)) || /柏青哥|麻将|将棋|围棋|赛马|竞轮|竞艇/u.test(txt)) return 's10c';
      return 's10a';
    case '宗':
      if (['IN_C000334', 'IN_C000336', 'IN_C000337'].some(key => path.includes(key)) || /教堂|教会|清真寺|关帝庙|妈祖庙/u.test(txt)) return 's15a';
      return 's15b';
    case '校':
      if (['IN_C000506', 'IN_C000552'].some(key => path.includes(key)) || /小学|幼稚园|保育|私塾|补习|驾校|语言学校/u.test(txt)) return 's18b';
      return 's18a';
    case '街':
      if (['IN_C000670', 'EX_C000024', 'EX_C000072'].some(key => path.includes(key)) || /横丁|高架下|饮屋街|欢场/u.test(txt)) return 's23b';
      return 's23a';
    default:
      return PREFIX_PRIMARY_SCENE[prefix] || 's22a';
  }
}

export function resolveCastSceneForPlace(placeEntity, { isUnknown = false } = {}) {
  if (isUnknown || !placeEntity) {
    return {
      scene: SCENE_MAP.unknown,
      sceneId: 'unknown',
      seal: '?',
      tone: 'muted',
      taxonomyNode: null,
    };
  }
  const explicitPrefix = placeEntity.prefix && ALL_46_PREFIXES.has(placeEntity.prefix)
    ? placeEntity.prefix
    : (placeEntity.categoryCode && ALL_46_PREFIXES.has(placeEntity.categoryCode) ? placeEntity.categoryCode : '');
  const node = resolvePlaceTaxonomyNode(placeEntity);
  const prefix = explicitPrefix || node?.prefix || '建';
  const nodeId = placeEntity.typeId || node?.id || '';
  const typesText = [placeEntity.displayType, placeEntity.type, node?.name, placeEntity.name].filter(Boolean).join(' ');
  const sceneId = mapTaxonomyToDramaSceneId(prefix, nodeId, typesText);
  const scene = SCENE_MAP[sceneId] || SCENE_MAP.s22a;
  return {
    scene,
    sceneId: scene.id,
    seal: ALL_46_PREFIXES.has(prefix) ? prefix : scene.seal,
    tone: scene.tone,
    taxonomyNode: node,
  };
}

// Dynamic travel mode filtering by walking distance thresholds:
// <= 12m -> [walking, location_only]
// 13..35m -> [public_transit(if rail), walking, driving(if ok), location_only]
// > 35m -> [public_transit(if rail), driving(if ok), location_only]
export function computeCastTravelOptions({
  originPlace = null,
  destinationPlace = null,
  isPresent = false,
  isUnknown = false,
  transitResult = null,
} = {}) {
  if (isUnknown || !destinationPlace) {
    return {
      relation: 'unknown',
      isSame: false,
      modes: [],
      defaultMode: 'none',
      rosterBadge: { text: '位置未明', tone: 'muted' },
      estimates: {},
    };
  }
  const sameId = Boolean(originPlace?.id && destinationPlace?.id && originPlace.id === destinationPlace.id);
  if (isPresent || sameId) {
    return {
      relation: 'same',
      isSame: true,
      modes: [],
      defaultMode: 'location_only',
      rosterBadge: { text: '在场', tone: 'pine' },
      estimates: {},
    };
  }
  if (!originPlace) {
    return {
      relation: 'away_no_origin',
      isSame: false,
      modes: [{ id: 'location_only', label: '仅地点' }],
      defaultMode: 'location_only',
      rosterBadge: { text: '异地', tone: 'accent' },
      estimates: {},
    };
  }

  const estimates = transitResult?.estimates || {};
  const walkEst = estimates.walking;
  const railEst = estimates.public_transit;
  const driveEst = estimates.driving;

  const sameStWalk = isSameStationWalk('public_transit', railEst);
  const walkMins = (walkEst?.ok && Number.isFinite(Number(walkEst.minutes)))
    ? Math.max(1, Math.round(Number(walkEst.minutes)))
    : (sameStWalk && Number.isFinite(Number(railEst?.minutes)) ? Math.max(1, Math.round(Number(railEst.minutes))) : null);
  const railHasTrain = Boolean(
    railEst?.ok &&
    Number.isFinite(Number(railEst.minutes)) &&
    Array.isArray(railEst.railPath?.lineSegments) &&
    railEst.railPath.lineSegments.length > 0
  );
  const railMins = railHasTrain ? Math.max(1, Math.round(Number(railEst.minutes))) : null;
  const transitLabel = railEst?.modeLabel || '电车';
  const railDuration = (railEst?.hasUntimedAccess ? '站间约' : '') + railMins + '分';
  const driveMins = (driveEst?.ok && Number.isFinite(Number(driveEst.minutes)))
    ? Math.max(1, Math.round(Number(driveEst.minutes)))
    : null;

  const modes = [];
  if (walkMins !== null && walkMins <= 12) {
    modes.push({ id: 'walking', label: `步行 ${walkMins}分`, minutes: walkMins });
    modes.push({ id: 'location_only', label: '仅地点' });
    return {
      relation: 'away',
      isSame: false,
      modes,
      defaultMode: 'walking',
      rosterBadge: { text: `步行${walkMins}分`, tone: 'accent' },
      estimates,
    };
  }

  if (walkMins !== null && walkMins <= 35) {
    if (railMins !== null) modes.push({ id: 'public_transit', label: `${transitLabel} ${railDuration}`, minutes: railMins });
    modes.push({ id: 'walking', label: `步行 ${walkMins}分`, minutes: walkMins });
    if (driveMins !== null) modes.push({ id: 'driving', label: `打车 ${driveMins}分`, minutes: driveMins });
    modes.push({ id: 'location_only', label: '仅地点' });
    const defaultMode = railMins !== null ? 'public_transit' : 'walking';
    return {
      relation: 'away',
      isSame: false,
      modes,
      defaultMode,
      rosterBadge: {
        text: railMins !== null ? `${transitLabel}${railDuration}` : `步行${walkMins}分`,
        tone: 'accent',
      },
      estimates,
    };
  }

  // > 35 minutes or walk unavailable: hide multi-hour invalid walk
  if (railMins !== null) modes.push({ id: 'public_transit', label: `${transitLabel} ${railDuration}`, minutes: railMins });
  if (driveMins !== null) modes.push({ id: 'driving', label: `打车 ${driveMins}分`, minutes: driveMins });
  modes.push({ id: 'location_only', label: '仅地点' });

  const defaultMode = railMins !== null ? 'public_transit' : (driveMins !== null ? 'driving' : 'location_only');
  const badgeText = railMins !== null
    ? `${transitLabel}${railDuration}`
    : (driveMins !== null ? `打车${driveMins}分` : '异地');

  return {
    relation: 'away',
    isSame: false,
    modes,
    defaultMode,
    rosterBadge: { text: badgeText, tone: 'accent' },
    estimates,
  };
}

export function stripTrailingPeriods(text) {
  return String(text ?? '').trim().replace(/[。．.]+$/gu, '').trim();
}

function resolvePureEndpointLabel(placeEntity, fallbackLabel, engineData, convertScript) {
  let raw = '';
  if (placeEntity && typeof placeEntity === 'object') {
    raw = qualifiedInjectionName(placeEntity, engineData || {}) || placeEntity.name || placeEntity.label || '';
  }
  if (!raw) raw = String(fallbackLabel || '').trim();
  return typeof convertScript === 'function' && raw ? convertScript(raw) : raw;
}

export function buildCastGeoComment({
  isRemote = false,
  isSame = false,
  isUnknown = false,
  selectedMode = 'auto',
  travelOptions = null,
  originPlace = null,
  originFallbackLabel = '',
  destinationPlace = null,
  destinationFallbackLabel = '',
  engineData = null,
  convertScript = null,
} = {}) {
  if (isRemote || isUnknown) return '';
  const destLabel = resolvePureEndpointLabel(destinationPlace, destinationFallbackLabel, engineData, convertScript);
  if (!destLabel) return '';
  if (isSame) return buildLocationComment(destLabel);

  const opts = travelOptions || computeCastTravelOptions({ originPlace, destinationPlace, isPresent: isSame, isUnknown });
  const mode = (!selectedMode || selectedMode === 'auto')
    ? opts.defaultMode
    : (opts.modes.some(m => m.id === selectedMode) ? selectedMode : opts.defaultMode);

  if (!mode || mode === 'location_only' || mode === 'none' || !originPlace) {
    return buildLocationComment(destLabel);
  }
  const origLabel = resolvePureEndpointLabel(originPlace, originFallbackLabel, engineData, convertScript);
  if (!origLabel) return buildLocationComment(destLabel);

  let estimate = opts.estimates?.[mode];
  if (mode === 'walking' && (!estimate?.ok) && isSameStationWalk('public_transit', opts.estimates?.public_transit)) {
    estimate = opts.estimates.public_transit;
  }
  const traffic = buildTrafficComment({
    origin: { label: origLabel },
    destination: { label: destLabel },
    mode,
    estimate,
  });
  return traffic || buildLocationComment(destLabel);
}

// Builds { spokenText, geoComment } with strict physical separation:
// - spokenText: colloquial action phrase (optional literal '{{user}}' prefix, zero trailing periods)
// - geoComment: 100% pure destination / route comment (ZERO '{{user}}', ZERO character names; '' for remote actions)
export function buildCastActionPayload({
  kind = 'drama', // 'drama' | 'find' | 'wait' | 'look' | 'msg' | 'ask_where' | 'custom'
  actionDef = null,
  customDraft = '',
  characterName = '',
  placeShortLabel = '',
  isSame = false,
  isUnknown = false,
  prependUserMacro = false,
  selectedMode = 'auto',
  travelOptions = null,
  originPlace = null,
  originFallbackLabel = '',
  destinationPlace = null,
  destinationFallbackLabel = '',
  engineData = null,
  convertScript = null,
} = {}) {
  const b = String(characterName || '').trim();
  const p = String(placeShortLabel || destinationPlace?.name || destinationFallbackLabel || '').trim();
  const userLead = prependUserMacro ? '{{user}}' : '';
  const verb = isSame ? '在' : '去';

  let rawSpoken = '';
  let isRemote = false;

  if (kind === 'msg') {
    isRemote = true;
    rawSpoken = `给${b}发消息`;
  } else if (kind === 'ask_where') {
    isRemote = true;
    rawSpoken = `给${b}发消息问在哪`;
  } else if (kind === 'find') {
    rawSpoken = `${verb}${p}找${b}`;
  } else if (kind === 'wait') {
    rawSpoken = `${verb}${p}等${b}`;
  } else if (kind === 'look') {
    rawSpoken = `${verb}${p}看${b}`;
  } else if (kind === 'custom') {
    const cleanDraft = stripTrailingPeriods(customDraft);
    const autoBase = `${verb}${p}`;
    if (!cleanDraft) {
      rawSpoken = autoBase;
    } else if (
      cleanDraft.startsWith('{{user}}') ||
      (p && (cleanDraft.startsWith(`去${p}`) || cleanDraft.startsWith(`在${p}`)))
    ) {
      rawSpoken = cleanDraft;
    } else {
      rawSpoken = `${autoBase}${cleanDraft}`;
    }
  } else if (actionDef) {
    const template = isSame ? actionDef.on : actionDef.off;
    rawSpoken = String(template || '').replace(/\{p\}/gu, p).replace(/\{b\}/gu, b);
  }

  rawSpoken = stripTrailingPeriods(rawSpoken);
  const spokenText = (userLead && !rawSpoken.startsWith('{{user}}'))
    ? `${userLead}${rawSpoken}`
    : rawSpoken;

  const geoComment = buildCastGeoComment({
    isRemote,
    isSame,
    isUnknown,
    selectedMode,
    travelOptions,
    originPlace,
    originFallbackLabel,
    destinationPlace,
    destinationFallbackLabel: destinationFallbackLabel || p,
    engineData,
    convertScript,
  });

  return { spokenText, geoComment, isRemote };
}

const TRAILING_GEO_COMMENTS_RE = /(\s*(?:<!--\s*(?:traffic|location)\s+info\s*[：:][\s\S]*?-->\s*)+)$/iu;

// Pure append into #send_textarea:
// - Never overwrites existing user prose
// - Zero trailing periods
// - Places selection caret right after visible prose and right BEFORE <!--...-->
export function injectActionIntoTextarea(textarea, spokenText, geoComment = '', { preserveExisting = false } = {}) {
  if (!textarea) return { ok: false, error: '未找到聊天输入框' };
  const cleanSpoken = stripTrailingPeriods(spokenText);
  if (!cleanSpoken && !geoComment) return { ok: false, error: '无可注入内容' };

  const existing = String(textarea.value ?? '');
  const tailMatch = !preserveExisting && TRAILING_GEO_COMMENTS_RE.exec(existing);
  const visibleBefore = tailMatch ? existing.slice(0, tailMatch.index) : existing;
  const existingGeoTail = tailMatch ? tailMatch[1].trim() : '';

  const lead = (visibleBefore.length > 0 && cleanSpoken && !/[\s，,。！？!?\n；;、]$/u.test(visibleBefore)) ? '，' : '';
  const nextVisible = visibleBefore + lead + cleanSpoken;
  // When a new geoComment arrives, update/append geo metadata cleanly at the end; remote actions preserve any prior geo tail.
  const nextGeo = geoComment || existingGeoTail;

  textarea.value = nextVisible + nextGeo;
  const writtenAt = preserveExisting ? Date.now() : undefined;
  const caretPos = nextVisible.length;
  try { textarea.focus?.(); } catch {}
  try { textarea.setSelectionRange?.(caretPos, caretPos); } catch {}
  try {
    const EventCtor = textarea.ownerDocument?.defaultView?.Event || globalThis.Event;
    textarea.dispatchEvent?.(new EventCtor('input', { bubbles: true }));
  } catch {}
  if (preserveExisting && (textarea.selectionStart !== caretPos || textarea.selectionEnd !== caretPos)) {
    try { textarea.setSelectionRange?.(caretPos, caretPos); } catch {}
  }

  return {
    ok: true,
    ...(preserveExisting ? {writtenAt} : {}),
    value: textarea.value,
    caretPos,
    spokenText: cleanSpoken,
    geoComment,
  };
}
