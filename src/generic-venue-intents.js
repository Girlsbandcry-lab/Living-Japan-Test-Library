import { placeScanText, structuredSceneFields } from './structured-scene-fields.js';
import { createSmartTextScanner, foldSmartKey } from './smart-name-folding.js';

// LJ-R37-GENERIC-VENUE-INTENTS: curated generic venue vocabulary mapped to V3.1 IN/EX categories.
// Supports (1) relative ranking boost in nearby/member peer selection within existing category & total quotas,
// and (2) quota-capped generic material fallback when no concrete map POI is matched in that channel.

export const GENERIC_IN_FALLBACK_LIMIT = 2;
export const GENERIC_EX_FALLBACK_LIMIT = 1;

export const GENERIC_VENUE_INTENTS = Object.freeze([
  // 住居内部（地图不收录商业 POI 的私宅室内）
  { categoryId: 'in.living-work.housing-interior.ikkodate', layer: 'IN', nonPoiInterior: true, terms: ['一户建', '一戸建', '独栋住宅', '独栋民宅', '自家小院'] },
  { categoryId: 'in.living-work.housing-interior.wooden-apart', layer: 'IN', nonPoiInterior: true, terms: ['木造公寓', '轻钢公寓', '两层公寓', 'アパート'] },
  { categoryId: 'in.living-work.housing-interior.mansion', layer: 'IN', nonPoiInterior: true, terms: ['单身公寓', '租赁公寓', '分让公寓', '公寓房间', 'マンション'] },
  { categoryId: 'in.living-work.housing-interior.tower-mansion', layer: 'IN', nonPoiInterior: true, terms: ['塔式公寓', '塔楼公寓', '超高层公寓', 'タワマン'] },
  { categoryId: 'in.living-work.housing-interior.danchi', layer: 'IN', nonPoiInterior: true, terms: ['团地住宅', '公团住宅', 'UR团地', '团地楼'] },
  { categoryId: 'in.living-work.housing-interior.kominka-nagaya', layer: 'IN', nonPoiInterior: true, terms: ['古民家', '木造老宅', '下町长屋'] },
  { categoryId: 'in.living-work.housing-interior.student-dorm', layer: 'IN', nonPoiInterior: true, terms: ['学生宿舍', '学生寮', '大学宿舍', '学生会馆'] },
  { categoryId: 'in.living-work.housing-interior.sharehouse', layer: 'IN', nonPoiInterior: true, terms: ['合租屋', '青年合租屋', 'シェアハウス'] },
  { categoryId: 'in.living-work.housing-interior.company-shataku', layer: 'IN', nonPoiInterior: true, terms: ['员工宿舍', '独身寮', '企业社宅', '社宅'] },

  // 日常餐饮、面类、和食烤肉、各国料理、咖啡甜品与酒场
  { categoryId: 'in.dining.teishoku-fast.diner', layer: 'IN', terms: ['定食屋', '大众食堂', '街角食堂'] },
  { categoryId: 'in.dining.teishoku-fast.gyudon', layer: 'IN', terms: ['牛丼店', '牛肉饭店'] },
  { categoryId: 'in.dining.teishoku-fast.tonkatsu', layer: 'IN', terms: ['炸猪排店', '猪排专门店'] },
  { categoryId: 'in.dining.teishoku-fast.curry', layer: 'IN', terms: ['咖喱店', '咖喱专门店', '咖喱屋'] },
  { categoryId: 'in.dining.teishoku-fast.famiresu', layer: 'IN', terms: ['家庭餐厅', 'ファミレス'] },
  { categoryId: 'in.dining.teishoku-fast.kaiten-sushi', layer: 'IN', terms: ['回转寿司', '回转寿司店'] },
  { categoryId: 'in.dining.teishoku-fast.burger-chicken', layer: 'IN', terms: ['汉堡店', '西式快餐店', '炸鸡快餐店'] },
  { categoryId: 'in.dining.teishoku-fast.onigiri-bento', layer: 'IN', terms: ['便当店', '外带便当店', '饭团专门店'] },
  { categoryId: 'in.dining.teishoku-fast.sozai-karaage', layer: 'IN', terms: ['熟食铺', '炸鸡专门店', '惣菜店'] },
  { categoryId: 'in.dining.noodles.ramen', layer: 'IN', terms: ['拉面店', '拉面屋', 'ラーメン屋'] },
  { categoryId: 'in.dining.noodles.tsukemen', layer: 'IN', terms: ['沾面店', '油拌面店'] },
  { categoryId: 'in.dining.noodles.tachigui-soba', layer: 'IN', terms: ['立食荞麦', '站内面店'] },
  { categoryId: 'in.dining.noodles.soba', layer: 'IN', terms: ['荞麦面店', '荞麦面屋'] },
  { categoryId: 'in.dining.noodles.udon', layer: 'IN', terms: ['乌冬面店', '乌冬店'] },
  { categoryId: 'in.dining.washoku-grill.edomae-sushi', layer: 'IN', terms: ['寿司店', '板前寿司'] },
  { categoryId: 'in.dining.washoku-grill.unagi', layer: 'IN', terms: ['鳗鱼饭店', '鳗鱼料理店'] },
  { categoryId: 'in.dining.washoku-grill.tempura', layer: 'IN', terms: ['天妇罗店'] },
  { categoryId: 'in.dining.washoku-grill.yakiniku', layer: 'IN', terms: ['烤肉店', '日式烤肉店', '烧肉店'] },
  { categoryId: 'in.dining.washoku-grill.teppan-steak', layer: 'IN', terms: ['铁板烧店', '牛排店', '汉堡排店'] },
  { categoryId: 'in.dining.washoku-grill.okonomiyaki', layer: 'IN', terms: ['御好烧店', '文字烧店'] },
  { categoryId: 'in.dining.washoku-grill.shabu-sukiyaki', layer: 'IN', terms: ['寿喜烧店', '涮涮锅店'] },
  { categoryId: 'in.dining.washoku-grill.kaiseki-ryotei', layer: 'IN', terms: ['怀石料理店', '割烹料亭', '料亭'] },
  { categoryId: 'in.dining.world-cuisine.machi-chuka', layer: 'IN', terms: ['中华料理店', '街角中华', '町中华'] },
  { categoryId: 'in.dining.world-cuisine.yoshoku', layer: 'IN', terms: ['洋食屋', '传统洋食店'] },
  { categoryId: 'in.dining.world-cuisine.italian-french', layer: 'IN', terms: ['西餐厅', '意大利餐厅', '法式餐厅'] },
  { categoryId: 'in.dining.cafe-sweets.boutique-cafe', layer: 'IN', terms: ['咖啡馆', '咖啡店', '咖啡厅'] },
  { categoryId: 'in.dining.cafe-sweets.kissaten', layer: 'IN', terms: ['纯吃茶', '吃茶店', '喫茶店'] },
  { categoryId: 'in.dining.cafe-sweets.bakery', layer: 'IN', terms: ['面包房', '面包店', '烘焙店'] },
  { categoryId: 'in.dining.cafe-sweets.patisserie', layer: 'IN', terms: ['蛋糕店', '西点店', '甜品店'] },
  { categoryId: 'in.dining.cafe-sweets.wagashi', layer: 'IN', terms: ['和果子铺', '和果子店', '甘味处'] },
  { categoryId: 'in.dining.cafe-sweets.crepe-softserve', layer: 'IN', terms: ['可丽饼店', '冰淇淋店'] },
  { categoryId: 'in.dining.cafe-sweets.boba-tea', layer: 'IN', terms: ['奶茶店', '外带茶饮店'] },
  { categoryId: 'in.drinking.izakaya-kushi.akachochin', layer: 'IN', terms: ['居酒屋', '赤提灯酒场'] },
  { categoryId: 'in.drinking.izakaya-kushi.yakitori', layer: 'IN', terms: ['烧鸟店', '烤鸡串店'] },
  { categoryId: 'in.drinking.tachinomi-bistro.tachinomi', layer: 'IN', terms: ['立饮居酒屋', '立饮店'] },
  { categoryId: 'in.drinking.bar-nightclub.authentic-bar', layer: 'IN', terms: ['调酒吧', '鸡尾酒吧', '酒吧'] },
  { categoryId: 'in.drinking.bar-nightclub.jazz-vinyl', layer: 'IN', terms: ['爵士酒吧', '黑胶酒吧'] },
  { categoryId: 'in.drinking.bar-nightclub.nightclub', layer: 'IN', terms: ['夜店', 'DJ俱乐部'] },

  // 便利店、超市、药妆、零售与兴趣专门店
  { categoryId: 'in.retail.convenience-super.konbini', layer: 'IN', terms: ['便利店', 'コンビニ'] },
  { categoryId: 'in.retail.convenience-super.supermarket', layer: 'IN', terms: ['超市', '食品超市', '生鲜超市'] },
  { categoryId: 'in.retail.convenience-super.gyomu-super', layer: 'IN', terms: ['业务超市'] },
  { categoryId: 'in.retail.convenience-super.drugstore', layer: 'IN', terms: ['药妆店', 'ドラッグストア'] },
  { categoryId: 'in.retail.convenience-super.100yen-shop', layer: 'IN', terms: ['百元店', '百均店'] },
  { categoryId: 'in.retail.convenience-super.discount-donki', layer: 'IN', terms: ['综合折扣店', '量贩卖场'] },
  { categoryId: 'in.retail.fresh-specialty.yaoya', layer: 'IN', terms: ['蔬果铺', '八百屋'] },
  { categoryId: 'in.retail.fresh-specialty.sakanaya', layer: 'IN', terms: ['鲜鱼铺', '鱼屋'] },
  { categoryId: 'in.retail.fresh-specialty.nikuya', layer: 'IN', terms: ['精肉铺', '肉铺'] },
  { categoryId: 'in.retail.fresh-specialty.sakaya', layer: 'IN', terms: ['酒类专卖店', '售酒店'] },
  { categoryId: 'in.retail.home-kiosk.home-center', layer: 'IN', terms: ['家居五金中心', 'ホームセンター'] },
  { categoryId: 'in.retail.home-kiosk.electronics-mass', layer: 'IN', terms: ['家电量贩店', '电器卖场'] },
  { categoryId: 'in.retail.home-kiosk.dagashiya', layer: 'IN', terms: ['粗点心铺', '駄菓子屋'] },
  { categoryId: 'in.specialty.fashion-beauty.casual-apparel', layer: 'IN', terms: ['服装店', '服饰店'] },
  { categoryId: 'in.specialty.fashion-beauty.cosmetics', layer: 'IN', terms: ['美妆店', '化妆品店'] },
  { categoryId: 'in.specialty.books-craft-music.large-bookstore', layer: 'IN', terms: ['书店', '综合书店'] },
  { categoryId: 'in.specialty.books-craft-music.koshobou', layer: 'IN', terms: ['古书店', '旧书店'] },
  { categoryId: 'in.specialty.books-craft-music.stationery', layer: 'IN', terms: ['文具店'] },
  { categoryId: 'in.specialty.books-craft-music.art-supplies', layer: 'IN', terms: ['画材店', '美术用品店'] },
  { categoryId: 'in.specialty.books-craft-music.musical-instruments', layer: 'IN', terms: ['乐器行', '乐器店', '琴行'] },
  { categoryId: 'in.specialty.books-craft-music.records-vinyl', layer: 'IN', terms: ['唱片店', '中古唱片店', '黑胶唱片店', '黑胶店', '音像店'] },
  { categoryId: 'in.specialty.outdoor-living-pet.bicycle-shop', layer: 'IN', terms: ['自行车店', '单车行'] },
  { categoryId: 'in.specialty.outdoor-living-pet.florist', layer: 'IN', terms: ['花店', '鲜花店'] },
  { categoryId: 'in.specialty.outdoor-living-pet.zakka-ceramics', layer: 'IN', terms: ['杂货店', '生活杂货铺'] },
  { categoryId: 'in.specialty.outdoor-living-pet.pet-shop', layer: 'IN', terms: ['宠物店'] },
  { categoryId: 'in.specialty.secondhand-rental.furugi-vintage', layer: 'IN', terms: ['古着店', '复古服饰店'] },
  { categoryId: 'in.specialty.secondhand-rental.used-media', layer: 'IN', terms: ['中古游戏店', '二手音像店'] },

  // 亚文化、影院剧场、游艺、文化展馆、运动与温浴
  { categoryId: 'in.subculture.anime-figure.anime-chain', layer: 'IN', terms: ['动漫周边店', '二次元周边店', '谷子店'] },
  { categoryId: 'in.subculture.anime-figure.doujin-manga', layer: 'IN', terms: ['同人志店', '漫画专门店'] },
  { categoryId: 'in.subculture.anime-figure.figure-plamo', layer: 'IN', terms: ['手办店', '模型店'] },
  { categoryId: 'in.subculture.anime-figure.gachapon-hall', layer: 'IN', terms: ['扭蛋店', '扭蛋卖场'] },
  { categoryId: 'in.subculture.game-tcg-cosplay.tcg-battle', layer: 'IN', terms: ['卡牌店', '集换卡牌店'] },
  { categoryId: 'in.subculture.game-tcg-cosplay.boardgame-trpg', layer: 'IN', terms: ['桌游店', '跑团店', '桌游咖啡馆'] },
  { categoryId: 'in.subculture.maid-oshi-stage.maid-cafe', layer: 'IN', terms: ['女仆咖啡厅', '女仆咖啡馆'] },
  { categoryId: 'in.entertainment.cinema-stage.multiplex-cinema', layer: 'IN', terms: ['电影院', '影院'] },
  { categoryId: 'in.entertainment.cinema-stage.livehouse', layer: 'IN', terms: ['Livehouse', 'ライブハウス'] },
  { categoryId: 'in.entertainment.cinema-stage.concert-hall', layer: 'IN', terms: ['音乐厅'] },
  { categoryId: 'in.entertainment.cinema-stage.drama-theater', layer: 'IN', terms: ['小剧场', '话剧场'] },
  { categoryId: 'in.entertainment.arcade-karaoke.game-center', layer: 'IN', terms: ['游戏机厅', '街机厅', 'ゲームセンター'] },
  { categoryId: 'in.entertainment.arcade-karaoke.karaoke-box', layer: 'IN', terms: ['卡拉OK', '卡拉OK包厢', 'KTV包厢'] },
  { categoryId: 'in.entertainment.arcade-karaoke.manga-netcafe', layer: 'IN', terms: ['漫画吃茶', '漫咖', '网吧'] },
  { categoryId: 'in.entertainment.arcade-karaoke.bowling', layer: 'IN', terms: ['保龄球馆'] },
  { categoryId: 'in.entertainment.arcade-karaoke.batting-center', layer: 'IN', terms: ['棒球打击场', '打击练习场'] },
  { categoryId: 'in.entertainment.arcade-karaoke.music-studio', layer: 'IN', terms: ['音乐排练室', '乐队练习室', '录音棚'] },
  { categoryId: 'in.entertainment.pachinko-racing.pachinko', layer: 'IN', terms: ['柏青哥店', '小钢珠店', 'パチンコ店'] },
  { categoryId: 'in.entertainment.pachinko-racing.mahjong', layer: 'IN', terms: ['麻将馆', '雀庄'] },
  { categoryId: 'in.culture-leisure.museum-gallery.history-museum', layer: 'IN', terms: ['博物馆'] },
  { categoryId: 'in.culture-leisure.museum-gallery.art-museum', layer: 'IN', terms: ['美术馆'] },
  { categoryId: 'in.culture-leisure.museum-gallery.commercial-gallery', layer: 'IN', terms: ['画廊'] },
  { categoryId: 'in.culture-leisure.museum-gallery.science-planetarium', layer: 'IN', terms: ['科学馆', '天象馆'] },
  { categoryId: 'in.culture-leisure.library-workshop.public-library', layer: 'IN', terms: ['图书馆', '公共图书馆'] },
  { categoryId: 'in.culture-leisure.library-workshop.paid-study-room', layer: 'IN', terms: ['自习室'] },
  { categoryId: 'in.culture-leisure.zoo-theme-tower.zoo', layer: 'IN', terms: ['动物园'] },
  { categoryId: 'in.culture-leisure.zoo-theme-tower.aquarium', layer: 'IN', terms: ['水族馆'] },
  { categoryId: 'in.culture-leisure.zoo-theme-tower.botanical-garden', layer: 'IN', terms: ['植物园'] },
  { categoryId: 'in.culture-leisure.zoo-theme-tower.theme-park', layer: 'IN', terms: ['游乐园', '主题乐园'] },
  { categoryId: 'in.culture-leisure.zoo-theme-tower.animal-cafe', layer: 'IN', terms: ['猫咖', '宠物咖啡馆'] },
  { categoryId: 'in.culture-leisure.sports-onsen.24h-gym', layer: 'IN', terms: ['健身房'] },
  { categoryId: 'in.culture-leisure.sports-onsen.indoor-pool', layer: 'IN', terms: ['室内游泳馆', '游泳馆'] },
  { categoryId: 'in.culture-leisure.sports-onsen.sento', layer: 'IN', terms: ['钱汤', '公共澡堂'] },
  { categoryId: 'in.culture-leisure.sports-onsen.super-sento', layer: 'IN', terms: ['超级钱汤', '温浴中心', '温浴馆'] },
  { categoryId: 'in.culture-leisure.sports-onsen.sauna', layer: 'IN', terms: ['桑拿馆', '桑拿房'] },

  // 神社寺院、交通站点、医疗便民、教育校园、酒店写字楼与商场
  { categoryId: 'in.religion.shrine.ujigami-shrine', layer: 'IN', terms: ['神社', '氏神神社'] },
  { categoryId: 'in.religion.temple.buddhist-temple', layer: 'IN', terms: ['寺院', '寺庙'] },
  { categoryId: 'in.religion.church-cemetery.christian-church', layer: 'IN', terms: ['教堂', '礼拜堂'] },
  { categoryId: 'in.transport.rail-station.platform-waiting', layer: 'IN', nonPoiInterior: true, terms: ['车站站台', '电车站台', '候车室'] },
  { categoryId: 'in.transport.rail-station.ticket-gates', layer: 'IN', nonPoiInterior: true, terms: ['检票口', '改札口'] },
  { categoryId: 'in.transport.bus-air-port.airport-terminal', layer: 'IN', terms: ['机场航站楼', '航站楼'] },
  { categoryId: 'in.transport.road-auto.coin-parking', layer: 'IN', terms: ['投币停车场', '停车场'] },
  { categoryId: 'in.transport.road-auto.gas-station', layer: 'IN', terms: ['加油站'] },
  { categoryId: 'in.medical-life.hospital-clinic.general-hospital', layer: 'IN', terms: ['综合医院', '医院门诊'] },
  { categoryId: 'in.medical-life.hospital-clinic.inpatient-ward', layer: 'IN', nonPoiInterior: true, terms: ['住院病房', '医院病栋'] },
  { categoryId: 'in.medical-life.hospital-clinic.internal-pediatric', layer: 'IN', terms: ['内科诊所', '街区诊所'] },
  { categoryId: 'in.medical-life.hospital-clinic.dental-clinic', layer: 'IN', terms: ['牙科诊所', '牙医诊所'] },
  { categoryId: 'in.medical-life.pharmacy-vet.dispensing-pharmacy', layer: 'IN', terms: ['调剂药局', '处方药局'] },
  { categoryId: 'in.medical-life.pharmacy-vet.vet-grooming', layer: 'IN', terms: ['动物医院', '宠物医院'] },
  { categoryId: 'in.medical-life.beauty-hair.hair-salon', layer: 'IN', terms: ['美发沙龙', '美容室', '理发店'] },
  { categoryId: 'in.medical-life.daily-service.coin-laundry', layer: 'IN', terms: ['投币洗衣房', '自助洗衣房', 'コインランドリー'] },
  { categoryId: 'in.medical-life.daily-service.dry-cleaning', layer: 'IN', terms: ['干洗店'] },
  { categoryId: 'in.medical-life.daily-service.real-estate', layer: 'IN', terms: ['不动产中介', '租房中介'] },
  { categoryId: 'in.public-welfare.gov-police-fire.city-ward-hall', layer: 'IN', terms: ['区役所', '市役所'] },
  { categoryId: 'in.public-welfare.gov-police-fire.koban', layer: 'IN', terms: ['交番', '派出所'] },
  { categoryId: 'in.public-welfare.post-bank.post-office', layer: 'IN', terms: ['邮便局', '邮局'] },
  { categoryId: 'in.public-welfare.post-bank.bank-branch', layer: 'IN', terms: ['银行支行', '银行营业厅'] },
  { categoryId: 'in.public-welfare.civic-welfare.kominkan', layer: 'IN', terms: ['公民馆', '社区活动中心'] },
  { categoryId: 'in.education.nursery-elementary.kindergarten', layer: 'IN', terms: ['幼儿园', '保育园'] },
  { categoryId: 'in.education.middle-high.classroom-corridor', layer: 'IN', nonPoiInterior: true, terms: ['高中教室', '初中教室', '学校教室', '教室走廊'] },
  { categoryId: 'in.education.middle-high.staff-room', layer: 'IN', nonPoiInterior: true, terms: ['教职员室', '教师办公室'] },
  { categoryId: 'in.education.middle-high.infirmary', layer: 'IN', nonPoiInterior: true, terms: ['学校保健室', '保健室'] },
  { categoryId: 'in.education.middle-high.rooftop-bridge', layer: 'IN', nonPoiInterior: true, terms: ['校舍天台', '学校天台'] },
  { categoryId: 'in.education.middle-high.school-gym-dojo', layer: 'IN', nonPoiInterior: true, terms: ['学校体育馆', '柔剑道场'] },
  { categoryId: 'in.education.middle-high.ground-clubhouse', layer: 'IN', nonPoiInterior: true, terms: ['学校操场', '社团部室', '部室栋'] },
  { categoryId: 'in.education.university-vocational.univ-lecture-hall', layer: 'IN', terms: ['大学讲义室', '阶梯教室', '大学校园'] },
  { categoryId: 'in.education.university-vocational.univ-seminar-lab', layer: 'IN', nonPoiInterior: true, terms: ['大学研究室', '实验研究室'] },
  { categoryId: 'in.education.university-vocational.univ-club-building', layer: 'IN', nonPoiInterior: true, terms: ['轻音部室', '大学社团大楼'] },
  { categoryId: 'in.education.prep-driving.group-juku', layer: 'IN', terms: ['升学塾', '补习班'] },
  { categoryId: 'in.education.prep-driving.yobiko', layer: 'IN', terms: ['预备校'] },
  { categoryId: 'in.education.prep-driving.driving-school', layer: 'IN', terms: ['汽车教习所', '驾校'] },
  { categoryId: 'in.living-work.hotel-lodging.business-hotel', layer: 'IN', terms: ['商务酒店'] },
  { categoryId: 'in.living-work.hotel-lodging.onsen-ryokan', layer: 'IN', terms: ['温泉旅馆', '和式旅馆'] },
  { categoryId: 'in.living-work.hotel-lodging.capsule-hotel', layer: 'IN', terms: ['胶囊旅馆'] },
  { categoryId: 'in.adult.love-hotel.urban-love-hotel', layer: 'IN', terms: ['情侣酒店', 'ラブホテル'] },
  { categoryId: 'in.living-work.office-mice.highrise-office', layer: 'IN', terms: ['商务写字楼', '办公大楼', '办公室'] },
  { categoryId: 'in.living-work.office-mice.coworking-booth', layer: 'IN', terms: ['共享办公空间'] },
  { categoryId: 'in.living-work.office-mice.convention-expo', layer: 'IN', terms: ['国际展示场', '会展中心'] },
  { categoryId: 'in.complex-amenities.mall-building.department-store', layer: 'IN', terms: ['百货商场', '百货店'] },
  { categoryId: 'in.complex-amenities.mall-building.shopping-mall', layer: 'IN', terms: ['购物中心', '大型商场'] },
  { categoryId: 'in.complex-amenities.mall-building.chikagai', layer: 'IN', terms: ['地下商业街', '地下街'] },
  { categoryId: 'in.complex-amenities.mall-zones.depachika', layer: 'IN', terms: ['百货地下食品街', 'デパ地下'] },
  { categoryId: 'in.complex-amenities.mall-zones.food-court', layer: 'IN', terms: ['美食广场'] },
  { categoryId: 'in.stalls-vendors.yatai-chaya.street-yatai', layer: 'IN', terms: ['街头屋台', '关东煮屋台'] },
  { categoryId: 'in.stalls-vendors.food-truck.kitchen-car', layer: 'IN', terms: ['流动餐车'] },

  // 街区与户外（EX）
  { categoryId: 'ex.commercial-street.arcade-shotengai.local-shotengai', layer: 'EX', terms: ['商店街', '买菜商店街'] },
  { categoryId: 'ex.commercial-street.arcade-shotengai.covered-arcade', layer: 'EX', terms: ['拱廊商店街', '天棚商店街'] },
  { categoryId: 'ex.commercial-street.specialty-ethnic.asaichi-market-street', layer: 'EX', terms: ['街头朝市', '露天早市'] },
  { categoryId: 'ex.nightlife-alley.yokocho-guard.micro-yokocho', layer: 'EX', terms: ['饮屋横丁', '居酒屋小巷'] },
  { categoryId: 'ex.nightlife-alley.yokocho-guard.guard-shita', layer: 'EX', terms: ['高架下酒场街'] },
  { categoryId: 'ex.center-work.station-campus-tech.station-rotary-plaza', layer: 'EX', terms: ['站前广场', '站前环形广场'] },
  { categoryId: 'ex.center-work.station-campus-tech.gakuseigai', layer: 'EX', terms: ['学生街'] },
  { categoryId: 'ex.residential-district.detached-yamanote.suburban-ikkodate', layer: 'EX', terms: ['一户建住宅街', '独栋住宅街', '闲静住宅区'] },
  { categoryId: 'ex.residential-district.danchi-newtown-tower.kodan-ur-danchi', layer: 'EX', terms: ['集合住宅团地'] },
  { categoryId: 'ex.residential-district.shitamachi-nagaya.nagaya-bonsai-roji', layer: 'EX', terms: ['下町窄巷', '木造长屋巷'] },
  { categoryId: 'ex.historic-sando.sando-monzen.shrine-omotesando', layer: 'EX', terms: ['神社参道', '表参道石灯笼'] },
  { categoryId: 'ex.parks-gardens.urban-forest-park.metro-forest-park', layer: 'EX', terms: ['综合公园', '城市公园', '公园绿地'] },
  { categoryId: 'ex.parks-gardens.japanese-flower-garden.kaiyu-garden', layer: 'EX', terms: ['日本庭园'] },
  { categoryId: 'ex.parks-gardens.playground-dog-park.jidou-yuuen', layer: 'EX', terms: ['儿童公园', '街角小公园', '儿童游园'] },
  { categoryId: 'ex.parks-gardens.camp-bbq-lawn.auto-campground', layer: 'EX', terms: ['露营场', '露营地'] },
  { categoryId: 'ex.streets-bridges.slope-stair-pass.cliff-stone-stairs', layer: 'EX', terms: ['石阶坡道', '长石阶'] },
  { categoryId: 'ex.streets-bridges.bridge-fumikiri.rail-fumikiri', layer: 'EX', terms: ['铁道平交道', '踏切'] },
  { categoryId: 'ex.streets-bridges.bridge-fumikiri.overpass-viaduct-arch', layer: 'EX', terms: ['跨线天桥', '人行天桥', '高架桥洞'] },
  { categoryId: 'ex.waterfront-coast.river-canal-greenway.kasenjiki-bank', layer: 'EX', terms: ['河川敷', '河滩草坪', '防洪堤岸'] },
  { categoryId: 'ex.waterfront-coast.river-canal-greenway.ankyo-ryokudo', layer: 'EX', terms: ['暗渠绿道', '亲水散步道'] },
  { categoryId: 'ex.waterfront-coast.beach-cape-island.swimming-beach', layer: 'EX', terms: ['海水浴场', '海滨沙滩'] },
  { categoryId: 'ex.mountains-rural.open-viewpoint.summit-cape-deck', layer: 'EX', terms: ['山顶展望台', '观景坡'] },
]);

const keywordKeys = new Map(), byInitial = new Map();
for (const spec of GENERIC_VENUE_INTENTS) for (const term of spec.terms) {
  const folded = foldSmartKey(term), initial = String.fromCodePoint(folded.codePointAt(0));
  keywordKeys.set(term, folded);
  if (!byInitial.has(initial)) byInitial.set(initial, new Set());
  byInitial.get(initial).add(spec);
}

const negativePrefix = /(?:并非|不是|(?:没(?:有)?|不)(?:打算|准备|想|会|曾)?(?:去|走进|进去|进|经过|途经|到过|到|逛|找|在)|别(?:去|进))过?(?:附近的?|那[家间个座]|这[家间个座]|任何(?:一[家间个座])?|一家|那条|这条)*\s*$/u;
const negativeSuffix = /^(?:(?:に[はも]?|へ[はも]?|を|は)(?:行か(?:ない|なかった)|行きません|寄ら(?:ない|なかった)|入ら(?:ない|なかった))|(?:に)?(?:じゃない|ではない)|(?:并)?没(?:有)?去过)/u;
const virtualPrefix = /(?:线上|网上|网络|虚拟|脑内|脑海里|内心)(?:的)?$|(?:想起|回忆起)(?:了)?(?:那[家间条座])?$/u;

function collectTerms(text) {
  const scanner = createSmartTextScanner([text], keywordKeys), raw = scanner.normalizedInputs[0];
  const candidates = new Set(), spans = [];
  for (const initial of scanner.dictionaryInitials()) for (const spec of byInitial.get(initial) || []) candidates.add(spec);
  for (const spec of candidates) {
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
  let coveredEnd = -1;
  const found = [], rejected = new Set();
  for (const hit of spans) {
    if (hit.triggerEnd <= coveredEnd) continue;
    coveredEnd = hit.triggerEnd;
    const before = foldSmartKey(raw.slice(Math.max(0,hit.position-26),hit.position));
    const after = foldSmartKey(raw.slice(hit.triggerEnd,hit.triggerEnd+15));
    if (negativePrefix.test(before) || negativeSuffix.test(after) || virtualPrefix.test(before) ||
        (hit.categoryId === 'in.culture-leisure.museum-gallery.commercial-gallery' && /^模式/u.test(after))) {
      rejected.add(hit.categoryId);
    } else found.push(hit);
  }
  return {found:found.sort((a,b)=>b.triggerEnd-a.triggerEnd || b.length-a.length), rejected};
}

export function detectGenericVenueIntents(entries = [], {maxEntries=2, layer, cache} = {}) {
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
    const terms = cache?.get(text) || collectTerms(text);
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

export function channelVenueIntents(inEntries, exEntries) {
  const cache = new Map();
  return [...detectGenericVenueIntents(inEntries,{layer:'IN',cache}), ...detectGenericVenueIntents(exEntries,{layer:'EX',cache})];
}

export function boostedCategorySetFromIntents(intents = []) {
  return new Set(intents.map(hit=>hit.categoryId));
}
