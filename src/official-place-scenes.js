import {sharedMaterialId} from './material-identifiers.js';
import {schoolScenes} from './official-school-scenes.js';

// LJ-R65-PLACE-SCENES: local activities follow the venue and an on-site keyword. Keep the publication as their shared text source.
const scenes = {
  ...schoolScenes,
  FW1GK1A4H: {types:["in.religion.shrine.grand-shrine","in.religion.temple.buddhist-temple"],words:["车辆交通安全祈祷","交通安全祈祷","新车祈祷","汽车祈祷","新车祈福","车辆祓除","车祓"]}, // 车辆交通安全祈祷
  FC9A7TOTX: {types:["in.religion.temple.buddhist-temple","in.religion.church-cemetery.pet-cemetery-tree-sea-memorial"],words:["宠物供养法会","宠物追悼法会","宠物慰灵祭","宠物供养","宠物法会"]}, // 宠物供养法会
  F246SQ5TZ: {types:["in.religion.shrine.grand-shrine","in.religion.shrine.ujigami-shrine","in.religion.shrine.kaguraden-ema"],words:["祭礼撒年糕神事","撒年糕神事","投饼神事","散饼之仪","餅まき","撒年糕","撒福饼"]}, // 祭礼撒年糕神事
  FC20APJWE: {types:["in.religion.shrine.grand-shrine","in.religion.shrine.ujigami-shrine"],words:["结缘神社恋爱祈愿参拜","结缘参拜","恋爱祈愿","求恋爱签","求姻缘","求良缘","恋爱签","缘结签"]}, // 结缘神社恋爱祈愿参拜
  FVVRRUL1L: {types:["in.religion.shrine.grand-shrine","in.religion.shrine.ujigami-shrine","in.religion.shrine.kaguraden-ema"],words:["神乐奉纳","奉纳神乐","里神乐","神乐舞","巫女舞"]}, // 神乐奉纳
  FIVVOO847: {types:["in.religion.shrine.grand-shrine","in.religion.shrine.ujigami-shrine"],words:["婴儿啼哭相扑神事","婴儿啼哭相扑","啼哭相扑","泣き相撲","婴儿相扑","泣相扑"]}, // 婴儿啼哭相扑神事
  F6B0TLT9Q: {types:["in.restricted-underground.cult-auction-cleanup.shugendo-waterfall-itako-spirit-hall"],words:["瀑布修行","泷行修行","瀑布苦行","瀑布修炼","泷行","滝行"]}, // 泷行修行
  FG4J4SSFO: {types:["in.religion.temple.buddhist-temple"],words:["寺院缘日市集","寺院缘日","缘日市集","寺庙缘日","缘日集市"]}, // 寺院缘日
  FT1D7XB02: {types:["in.religion.temple.buddhist-temple","in.religion.temple.zazen-shukubo"],words:["寺院早课","晨间勤行","朝勤行","早勤行","早课","朝课","晨课"]}, // 寺院早课
  F5GLLVOQD: {types:["in.religion.temple.buddhist-temple","in.religion.temple.zazen-shukubo"],words:["寺院坐禅会","寺院坐禅","参禅体验","打坐参禅","坐禅会","坐禅","参禅"]}, // 寺院坐禅会
  F91X6K5RR: {types:["in.religion.temple.buddhist-temple","in.religion.temple.zazen-shukubo"],words:["写经体验会","写经体验","抄经体验","寺院写经","抄经","写经","纳经"]}, // 写经体验会
  FDB4DK4M9: {types:["in.religion.shrine.grand-shrine","in.religion.shrine.ujigami-shrine","in.religion.shrine.shamusho","in.religion.temple.buddhist-temple","in.religion.temple.temple-office"],words:["御朱印巡礼","请领御朱印","集御朱印","领御朱印","御朱印帐","御朱印账","御朱印帳","求御朱印"]}, // 御朱印巡礼
  F6G0E68I4: {types:["in.subculture.maid-oshi-stage.chika-idol-stage","in.entertainment.cinema-stage.livehouse"],words:["地下偶像拼盘演出","地下偶像演出","対バンアイドル"]}, // 地下偶像拼盘演出
  FSJ01TAIU: {types:["in.drinking.bar-nightclub.nightclub","in.entertainment.cinema-stage.livehouse"],words:["动漫歌曲DJ俱乐部派对","アニクラ","动漫DJ派对"]}, // 动漫歌曲DJ俱乐部派对
  FVV3I569U: {types:["in.entertainment.cinema-stage.drama-theater"],words:["二点五次元舞台剧公演","2.5次元舞台剧","2.5次元ミュージカル","漫改舞台剧"]}, // 二点五次元舞台剧公演
  FTOZAOIEI: {types:["in.entertainment.cinema-stage.drama-theater","in.entertainment.cinema-stage.concert-hall"],words:["声优朗读剧公演","声优朗读剧"]}, // 声优朗读剧公演
  F4GXFTR9Y: {types:["in.subculture.anime-figure.anime-chain"],words:["声优新碟周边手渡会","声优手渡会","声优手渡","新碟手渡"]}, // 声优新碟周边手渡会
  FOPZDE8NM: {types:["in.complex-amenities.mall-building.shopping-mall","in.complex-amenities.public-amenities.atrium-lounge"],words:["新碟发售商业设施击掌会","新碟发售纪念活动","ハイタッチ会","偶像击掌会","新碟击掌会","击掌会"]}, // 新碟发售商业设施击掌会
  FA49UF96F: {types:["in.entertainment.cinema-stage.multiplex-cinema"],words:["影院应援上映会","発声可能上映","应援上映","応援上映","应援放映","发声上映","应援场"]}, // 影院应援上映会
  FU8NLBAWW: {types:["in.subculture.anime-figure.doujin-manga","in.culture-leisure.museum-gallery.commercial-gallery"],words:["漫画插画创作者签绘会","漫画家签绘会","イラストサイン会","插画师签绘会"]}, // 漫画插画创作者签绘会
  FEI924I2U: {types:["in.transport.rail-station.mega-terminal","in.transport.rail-station.commuter-station","in.transport.rail-station.subway-concourse","in.transport.rail-station.transfer-passage"],words:["车站推活应援广告展示期","车站应援广告","センイル広告","生日应援屏","应援广告","应援海报","生诞广告"]}, // 车站推活应援广告展示期
  F6AGK19NQ: {types:["in.subculture.anime-figure.gachapon-hall"],words:["大型扭蛋专卖店新品抽转交换潮","扭蛋专卖店交换","扭蛋新品抽转","扭蛋新品","交换扭蛋","扭蛋交换","换扭蛋"]}, // 大型扭蛋专卖店新品抽转交换潮
  FYU741UY6: {types:["in.subculture.maid-oshi-stage.maid-cafe","in.subculture.maid-oshi-stage.concept-bar"],words:["女仆概念咖啡厅生诞祭","コンカフェ生誕祭","女仆咖啡生诞祭","キャスト生誕祭","店员生诞祭","女仆生日会","生诞祭","生誕祭"]}, // 女仆概念咖啡厅生诞祭
  FKJN2VYIQ: {types:["in.subculture.maid-oshi-stage.collab-cafe"],words:["期间限定联名咖啡厅","コラボカフェ","联名咖啡厅","联名菜单","联动菜单","联名餐","角色餐"]}, // 期间限定联名咖啡厅
  F53JOA9L6: {types:["in.subculture.maid-oshi-stage.oshikatsu-cafe","in.subculture.maid-oshi-stage.collab-cafe","in.dining.cafe-sweets.boutique-cafe"],words:["推活偶像杯套应援咖啡活动","カップホルダー応援","カプホイベント","杯套应援咖啡","应援杯套","生日杯套","杯套应援"]}, // 推活偶像杯套应援咖啡活动
  FGQ705VOJ: {types:["in.retail.convenience-super.konbini","in.subculture.anime-figure.anime-chain"],words:["一番赏发售门店抽选潮","一番赏抽选","抽一番赏","一番くじ","一番赏"]}, // 一番赏发售门店抽选潮
  FVMORECPL: {types:["in.subculture.game-tcg-cosplay.tcg-battle"],words:["集换式卡牌公认店赛","TCGショップ大会","集换式卡牌店赛","卡牌公认店赛","卡牌店赛","公认赛","店铺赛","店赛"]}, // 集换式卡牌公认店赛
  F3RFOH98T: {types:["in.entertainment.arcade-karaoke.game-center"],words:["街机厅格斗游戏店内赛","ゲーセン格ゲー大会","格斗游戏店内赛","街机格斗店赛","格斗游戏店赛","格斗街机比赛","格斗店赛"]}, // 街机厅格斗游戏店内赛
  FPJB0ZKVH: {types:["in.entertainment.arcade-karaoke.game-center"],words:["街机厅音乐游戏店内赛","街机音游店赛","音乐游戏店赛","音ゲー大会","音游店内赛","音游店赛","音游比赛"]}, // 街机厅音乐游戏店内赛
  F9HF1YAT4: {types:["in.subculture.game-tcg-cosplay.murder-mystery-werewolf-parlor","in.subculture.game-tcg-cosplay.boardgame-trpg"],words:["剧本杀线下推理聚会","マーダーミステリー","谋杀之谜聚会","线下剧本杀","推理剧拼桌","剧本杀拼车","マダミス","剧本杀"]}, // 剧本杀线下推理聚会
  FRDFNXVIK: {types:["ex.waterfront-coast.beach-cape-island.surf-fishing-reef","ex.waterfront-coast.lake-dam-wetland.marsh-tidal-flat"],words:["海滩挖贝","赶海挖贝","潮干狩","挖蛤蜊","挖花蛤","挖贝"]}, // 潮干狩
  FMH0TNR8N: {types:["in.living-work.hotel-lodging.luxury-city-hotel"],words:["酒店Night Pool","都市酒店夜间泳池派对","酒店夜间泳池","ナイトプール","夜间泳池","泳池派对","夜泳派对"]}, // 都市酒店夜间泳池派对
  F22F3K04Q: {types:["ex.waterfront-coast.beach-cape-island.surf-fishing-reef"],words:["海滨矶游赶海观察","矶游赶海","岩礁赶海","潮池观察","磯遊び","矶游"]}, // 海滨矶游赶海观察
  FXHEDNDGP: {types:["ex.waterfront-coast.beach-cape-island.swimming-beach"],words:["海滩蒙眼打西瓜聚会","蒙眼打西瓜","海滩打西瓜","スイカ割り","蒙眼劈西瓜","打西瓜"]}, // 海滩蒙眼打西瓜聚会
  FEUZD2UZ2: {types:["ex.parks-gardens.urban-forest-park.imperial-national-garden","ex.parks-gardens.urban-forest-park.bousai-event-lawn"],words:["草地精致打卡野餐","时尚野餐","精致野餐","野餐打卡","草地野餐"]}, // 草地精致打卡野餐
  FD8UQJ2D7: {types:["ex.mountains-rural.satoyama-farm-orchard.pick-orchard-ranch"],words:["大棚草莓采摘","いちご狩り","草莓采摘","采摘草莓","采草莓","摘草莓"]}, // 大棚草莓采摘
  F52RF282I: {types:["ex.mountains-rural.satoyama-farm-orchard.pick-orchard-ranch"],words:["观光果园采摘","味覚狩り","采摘水果","果园采摘","采摘葡萄","采摘苹果","摘水果"]}, // 观光果园采摘
  FW9092411: {types:["ex.parks-gardens.camp-bbq-lawn.auto-campground"],words:["グランピング","豪华野奢露营","野奢露营","豪华露营","野奢营地","豪华帐篷","轻奢露营"]}, // 豪华野奢露营
  FVA2JQXA3: {types:["ex.parks-gardens.camp-bbq-lawn.day-bbq-lawn"],words:["户外日归烧烤聚会","河滩BBQ","户外烧烤","日归烧烤","烧烤聚会","户外烤肉","日归烤肉","BBQ"]}, // 户外日归烧烤聚会
  FFZHZS5R4: {types:["ex.parks-gardens.camp-bbq-lawn.auto-campground"],words:["户外帐篷露营","帐篷露营","户外露营","搭帐露营","帐篷营位","搭帐篷","扎帐篷"]}, // 户外帐篷露营
  FUNT6GCQJ: {types:["ex.mountains-rural.satoyama-farm-orchard.satoyama-rice-terrace"],words:["农园春插秧体验","春插秧体验","插秧体验","手工插秧","体验插秧"]}, // 农园春插秧体验
  FC4AQ9OO8: {types:["ex.mountains-rural.satoyama-farm-orchard.satoyama-rice-terrace"],words:["农园秋割稻体验","秋割稻体验","割稻体验","体验割稻","手工割稻"]}, // 农园秋割稻体验
  F5NWAZ98H: {types:["in.culture-leisure.sports-onsen.sauna","in.culture-leisure.sports-onsen.super-sento"],words:["桑拿馆热波师体验活动","アウフグース","桑拿热波","热波表演","桑拿热浪","热波师","热波秀"]}, // 桑拿馆热波师体验活动
  FTOQGZVFH: {types:["in.culture-leisure.sports-onsen.super-sento"],words:["深夜超级钱汤与通宵温浴休整","通宵超级钱汤","健康乐园过夜","通宵温浴","钱汤过夜","钱汤留宿","通宵泡汤","过夜假眠"]}, // 深夜超级钱汤与通宵温浴休整
  FYCK7262T: {types:["ex.historic-sando.old-post-kurazukuri.onsen-town-footbath-street"],words:["温泉街外汤巡礼","外湯めぐり","外汤巡礼","外汤巡游","外汤巡回","外汤通票","外湯巡り"]}, // 温泉街外汤巡礼
  F11YF40ZI: {types:["in.living-work.hotel-lodging.onsen-ryokan"],words:["一泊二食温泉","温泉旅馆住宿","泡温泉旅馆","温泉旅行","一泊二食"]}, // 温泉旅行
  FSCNKJE74: {types:["in.culture-leisure.zoo-theme-tower.zoo"],words:["夏日夜间动物园开放","动物园夏日夜场","夜间喂食解说","夜间动物园","动物园夜场"],conditions:{"weekdays":[0,6]}}, // 夏日夜间动物园开放
  FKL35CW1D: {types:["in.culture-leisure.zoo-theme-tower.aquarium"],words:["夜间水族馆特设开放","夜间水族馆","夜场水族馆","水族馆夜场","夜间海豚秀","夜游水族馆"]}, // 夜间水族馆特设开放
  FRW24N82E: {types:["in.dining.teishoku-fast.famiresu"],words:["初中放课后家庭餐厅闲聊局","初中放学后家庭餐厅闲聊","初中放课后家庭餐厅局","初中生放学聚餐","初中放学聚餐","初中放学闲聊"]}, // 初中放课后家庭餐厅闲聊局
  F06OYJU3B: {types:["in.education.camp-retreat-study.rinkan-seinen-club-gasshuku-lodge"],words:["初中新生宿营研修","初中新生宿营","初中宿营研修","初一新生合宿","初一宿营","初一研修"]}, // 初中新生宿营研修
  FQF02G7B3: {types:["in.culture-leisure.zoo-theme-tower.theme-park"],words:["初中生校服主题乐园出游","初中制服主题乐园出游","初中生穿校服游园","初中制服游乐园","初中生制服游园"]}, // 初中制服主题乐园出游
  FEYFEE6QK: {types:["in.dining.teishoku-fast.famiresu"],words:["放课后家庭餐厅考前自习","考前ファミレス自习","家庭餐厅考前自习","考前自习","考前复习","结伴自习"]}, // 放课后家庭餐厅考前自习
  F1VQN4ZVF: {types:["in.culture-leisure.zoo-theme-tower.theme-park"],words:["高三毕业主题乐园远足","高三毕业远足","高中毕业远足","高三毕业游园"]}, // 高三毕业主题乐园远足
  FXTRGQBJ8: {types:["in.dining.teishoku-fast.famiresu"],words:["高中放课后家庭餐厅闲聊局","高中放学后家庭餐厅闲聊","高中放課後ファミレス","高中生放学聚餐","高中放学聚餐","高中放学闲聊"]}, // 高中放课后家庭餐厅闲聊局
  F872QP9IE: {types:["in.education.camp-retreat-study.rinkan-seinen-club-gasshuku-lodge"],words:["高中新生宿营研修","高中新生宿营","高中宿营研修","高一新生合宿","高一宿营","高一研修"]}, // 高中新生宿营研修
  F12Z9D12Z: {types:["in.culture-leisure.zoo-theme-tower.theme-park"],words:["高中制服主题乐园出游","制服テーマパーク","高中生穿校服游园","高中制服游乐园","制服ディズニー","高中生制服游园"]}, // 高中制服主题乐园出游
  FRLGB1JGL: {types:["in.living-work.hotel-lodging.ryokan-tatami-guestroom","in.living-work.hotel-lodging.onsen-ryokan"],words:["修学旅行旅馆夜间同室夜谈","修学旅行枕头大战","修学旅行夜谈","修学旅行夜聊","修学旅行夜话"]}, // 修学旅行旅馆夜间同室夜谈
  FH4KGZ6UP: {types:["in.drinking.izakaya-kushi.chain-izakaya"],words:["大学研讨班恳亲饮酒会","研讨班饮酒会","研讨班恳亲会","ゼミ飲み会","研讨班聚餐"]}, // 大学研讨班恳亲饮酒会
  FZS9Z37R7: {types:["in.drinking.bar-nightclub.aiseki-shared-table-lounge"],words:["相席酒廊联谊夜","相席居酒屋","相席联谊","相席换桌","拼桌联谊"]}, // 相席酒廊联谊夜
  F5Z05B5GU: {types:["in.drinking.lgbtq-bars.drag-cabaret"],words:["变装皇后与酷儿酒吧秀场夜","二丁目酒吧秀","变装皇后表演","变装皇后秀","变装秀"]}, // 变装皇后与酷儿酒吧秀场夜
  FV6525472: {types:["in.drinking.bar-nightclub.authentic-bar"],words:["高级调酒师酒吧独酌与夜谈","正统调酒师酒吧夜谈","调酒师酒吧独酌","调酒师夜谈","吧台独酌","独酌","夜谈"]}, // 高级调酒师酒吧独酌与夜谈
  F577R87H0: {types:["in.drinking.tachinomi-bistro.wine-bistro"],words:["红酒香槟吧微醺夜叙","红酒吧夜叙","香槟吧夜叙","侍酒师荐酒","红酒吧小酌"]}, // 红酒香槟吧微醺夜叙
  FSWZAM39Q: {types:["in.drinking.snack-hostess.kyabakura","in.drinking.snack-hostess.host-club"],words:["欢街公关与牛郎生诞祭香槟塔夜","キャバ嬢生誕祭","生诞祭香槟塔","牛郎生诞祭","香槟塔庆生","生诞祭"]}, // 欢街公关与牛郎生诞祭香槟塔夜
  FGWE6J7W6: {types:["in.drinking.izakaya-kushi.chain-izakaya","in.drinking.izakaya-kushi.akachochin"],words:["居酒屋日常聚饮","去居酒屋喝酒","居酒屋聚饮","居酒屋聚餐","居酒屋喝酒","同事聚餐","聚饮"]}, // 居酒屋日常聚饮
  FEKKVNYGQ: {types:["in.drinking.tachinomi-bistro.tachinomi","in.drinking.tachinomi-bistro.kakuuchi"],words:["立饮居酒屋微醺小酌","站饮小酌","立饮小酌","站着喝酒","站饮","立饮"]}, // 立饮居酒屋微醺小酌
  FXWB7C7FK: {types:["in.drinking.snack-hostess.host-club"],words:["牛郎俱乐部指名香槟塔夜宴","香槟塔コール","牛郎店香槟塔","指名牛郎"]}, // 牛郎俱乐部指名香槟塔夜宴
  F6283Z0GM: {types:["in.drinking.snack-hostess.girls-bar"],words:["女孩酒吧吧台闲聊夜饮","ガールズバー夜饮","女孩酒吧夜饮","吧台闲聊"]}, // 女孩酒吧吧台闲聊夜饮
  FC1WO9O5F: {types:["in.drinking.snack-hostess.kyabakura"],words:["陪酒女公关俱乐部指名夜游","キャバクラ指名","夜总会指名","女公关指名","场内指名","指名陪酒","本指名"]}, // 陪酒女公关俱乐部指名夜游
  FJAXYEX65: {types:["in.dining.noodles.ramen"],words:["深夜醒酒拉面收尾局","深夜醒酒拉面","締めラーメン","酒后收尾拉面","收尾拉面","酒后拉面","醒酒拉面"]}, // 深夜醒酒拉面收尾局
  F1CML17YX: {types:["in.drinking.bar-nightclub.shisha"],words:["シーシャバー深夜聚会","水烟吧深夜聚会","去抽水烟","水烟聚会","水烟续摊","抽水烟"]}, // 水烟吧深夜聚会
  FJPN6WQE9: {types:["in.drinking.tachinomi-bistro.koryori","in.drinking.snack-hostess.snack-bar"],words:["小料理妈妈桑酒馆常客夜叙","スナック常連","常客夜叙","妈妈桑","存酒"]}, // 小料理妈妈桑酒馆常客夜叙
  FKFSXH9BE: {types:["in.dining.cafe-sweets.parfait"],words:["夜芭菲专门店收尾甜点局","シメパフェ","收尾芭菲","夜间芭菲","酒后芭菲","夜芭菲"]}, // 夜芭菲专门店收尾甜点局
  FXM0TTWNO: {types:["in.living-work.hotel-lodging.luxury-city-hotel","in.living-work.hotel-lodging.luxury-hotel-suite-club"],words:["都市酒店宅度假聚会","酒店宅度假","ホカンス","酒店度假","宅度假"]}, // 都市酒店宅度假聚会
  FLUNN59CP: {types:["in.living-work.hotel-lodging.luxury-city-hotel","in.living-work.hotel-lodging.hotel-lobby-lounge"],words:["酒店下午茶聚会","酒店下午茶","主题下午茶","ヌン活","下午茶"]}, // 酒店下午茶聚会
  FAID3VTGK: {types:["in.entertainment.arcade-karaoke.karaoke-box"],words:["卡拉OK包厢通宵欢唱","オールカラオケ","通宵卡拉OK","卡拉OK通宵","通宵欢唱","包夜唱歌","通宵唱歌","唱通宵"]}, // 卡拉OK包厢通宵欢唱
  F9YKZQPCW: {types:["in.entertainment.arcade-karaoke.manga-netcafe"],words:["漫咖双人包厢通宵过夜","ネカフェ泊まり","网吧包厢过夜","双人包厢过夜","漫咖过夜","网吧过夜","漫咖通宵","包夜"]}, // 漫咖双人包厢通宵过夜
  FTDF91P90: {types:["in.public-welfare.civic-welfare.kominkan"],words:["公民馆公开讲座","公民馆讲座","公民馆课程","公开讲座"]}, // 公民馆公开讲座
  FLC14NUXV: {types:["in.culture-leisure.library-workshop.public-library"],words:["图书馆绘本朗读会","読み聞かせ会","绘本朗读会","绘本故事会","亲子读绘本","讲故事会"]}, // 图书馆绘本朗读会
  FKIHSDMVS: {types:["ex.center-work.station-campus-tech.station-rotary-plaza","ex.streets-bridges.deck-tunnel-landmark.pedestrian-skydeck"],words:["车站前街头请愿署名","街头请愿署名","街頭署名","街头请愿","请愿签名","请愿署名"]}, // 车站前街头请愿署名
  F2V63IXB2: {types:["ex.waterfront-coast.beach-cape-island.swimming-beach","ex.waterfront-coast.beach-cape-island.surf-fishing-reef"],words:["海滩净滩环保志愿行动","捡海洋垃圾","海滩清扫","清理海滩","净滩"]}, // 海滩净滩环保志愿行动
  FXFB3IPEE: {types:["in.public-welfare.civic-welfare.kominkan","in.public-welfare.civic-welfare.chonaikai-hall"],words:["町内会例会","自治会例会","町内会开会","自治会开会","町内例会"]}, // 町内会例会
  FR1625FD2: {types:["ex.parks-gardens.urban-forest-park.metro-forest-park","ex.parks-gardens.urban-forest-park.bousai-event-lawn"],words:["公园フリーマーケット","公园跳蚤市场","公园旧货市场","跳蚤市场","旧货摊"]}, // 公园跳蚤市场
  FTZJYUJMR: {types:["in.specialty.fashion-beauty.select-shop"],words:["街头潮牌新季发售排队","潮牌新季发售排队","街头潮牌发售排队","潮牌发售排队","新款发售排队","潮牌排队"]}, // 街头潮牌新季发售排队
  F7D6BORKA: {types:["in.specialty.outdoor-living-pet.sports-sneakers","in.specialty.fashion-beauty.shoes"],words:["限量球鞋门店抽签排队","球鞋抽签排队","限量球鞋排队","限量球鞋发售","球鞋抽签","抽签买鞋","球鞋排队"]}, // 限量球鞋门店抽签排队
  FQPZ301CK: {types:["in.specialty.books-craft-music.large-bookstore","in.specialty.books-craft-music.indie-foreign-books"],words:["作家新书对谈讲座","作家对谈讲座","新书对谈会","新书对谈","作者对谈","作家对谈"]}, // 作家新书对谈讲座
  FR0K5KINZ: {types:["in.specialty.books-craft-music.large-bookstore","in.specialty.books-craft-music.local-bookstore","in.specialty.books-craft-music.indie-foreign-books"],words:["作家新书签名会","新书签售会","作家签名会","新书签名","签售新书","签售会","签名会"]}, // 作家新书签名会
  F4757F71J: {types:["in.culture-leisure.library-workshop.pottery-glass-workshop"],words:["手作体验工坊","手工体验课","手作体验","手工体验","手作课"]}, // 手作体验工坊
  FIVJY5FO8: {types:["in.culture-leisure.museum-gallery.science-planetarium"],words:["科学博物馆特别展","科学馆特别展","科学馆特展","科博特别展","恐龙特展","科学特展"]}, // 科学博物馆特别展
  FE5J08AYG: {types:["in.culture-leisure.museum-gallery.art-museum"],words:["美术馆特别展","美术馆特展","画展特展","特别展"]}, // 美术馆特别展
  FUNLXZK3Y: {types:["in.culture-leisure.museum-gallery.art-museum"],words:["美术馆夜间特设开放","夜间开放美术馆","美术馆夜场","夜间开放","夜间看展","夜场开放","夜场"]}, // 美术馆夜间特设开放
  FAI1GQ9ST: {types:["in.culture-leisure.museum-gallery.history-museum","in.culture-leisure.museum-gallery.disaster-peace-memorial-museum"],words:["乡土历史文化特展","乡土资料馆特展","地方历史特展","乡土文化展","乡土特展","历史特展"]}, // 乡土历史文化特展
  FO8JIRCKF: {types:["in.workplace-backstage.tv-film-stage-backstage.commercial-photo-greenscreen-stage"],words:["摄影棚模特轮拍会","スタジオ撮影会","摄影棚轮拍会","摄影棚拍摄会","模特轮拍","轮拍会"]}, // 摄影棚模特轮拍会
  FCTFXJNCE: {types:["in.entertainment.cinema-stage.kabuki-noh"],words:["歌舞伎公演","歌舞伎舞台","歌舞伎演出","看歌舞伎"]}, // 歌舞伎公演
  FOTRVO0O6: {types:["in.entertainment.cinema-stage.kabuki-noh"],words:["剧场能乐公演","能乐堂公演","能乐公演","能乐演出","能剧演出","看能剧","看能乐"]}, // 剧场能乐公演
  FUMWQLHKS: {types:["in.entertainment.cinema-stage.yose"],words:["落语寄席公演","落语寄席","落语演出","落语公演","看落语"]}, // 落语寄席公演
  FH5IIQ5W6: {types:["in.entertainment.cinema-stage.yose"],words:["漫才搞笑剧场公演","漫才搞笑公演","お笑いライブ","漫才公演","漫才表演","看漫才"]}, // 漫才搞笑剧场公演
  FRO8IW9X1: {types:["in.entertainment.cinema-stage.kabuki-noh"],words:["文乐人形净琉璃公演","人形净琉璃公演","人形净琉璃","文乐公演","文乐演出","看文乐"]}, // 文乐人形净琉璃公演
  FBWIP69CC: {types:["ex.center-work.station-campus-tech.station-rotary-plaza","ex.streets-bridges.deck-tunnel-landmark.pedestrian-skydeck"],words:["车站前街头弹唱","路上ライブ","街头弹唱","站前弹唱","街头驻唱","街头歌手"]}, // 车站前街头弹唱
  F798COPMR: {types:["ex.parks-gardens.urban-forest-park.metro-forest-park","ex.parks-gardens.urban-forest-park.park-openair-music-shell-yaon"],words:["公园露天舞台公演","野外音乐堂演出","公园露天公演","露天舞台演出","野音演出","公园演出"]}, // 公园露天舞台公演
  FZ74OB03D: {types:["in.complex-amenities.mall-building.shopping-mall","in.complex-amenities.public-amenities.atrium-lounge"],words:["商业设施中庭迷你演出","商场中庭演出","中庭舞台秀","中庭演出","迷你演出","商场演出"]}, // 商业设施中庭迷你演出
  FTCET8VN6: {types:["in.entertainment.cinema-stage.drama-theater"],words:["现代话剧公演","看现代话剧","话剧公演","话剧演出","看话剧"]}, // 现代话剧公演
  FY8U3T635: {types:["in.drinking.bar-nightclub.jazz-vinyl"],words:["黑胶DJ音乐酒廊夜","黑胶DJ酒廊夜","黑胶DJ之夜","黑胶DJ","黑胶放碟","黑胶选曲"]}, // 黑胶DJ音乐酒廊夜
  F69HDNRD1: {types:["in.drinking.bar-nightclub.jazz-vinyl"],words:["爵士酒吧现场演奏夜","爵士酒吧现场演奏","ジャズバー生演奏","爵士乐演奏","爵士现场","驻场演奏","爵士乐队"]}, // 爵士酒吧现场演奏夜
  F8KE8E8SH: {types:["in.drinking.bar-nightclub.nightclub"],words:["嘻哈雷鬼Club律动派对","嘻哈Club派对","雷鬼Club派对","雷鬼派对","嘻哈派对"]}, // 嘻哈雷鬼Club律动派对
  FTD4BVDIU: {types:["in.drinking.bar-nightclub.nightclub"],words:["夜店Club电音派对","夜店电音派对","电音派对","电音之夜"]}, // 夜店Club电音派对
  FPJQ9RCN5: {types:["in.drinking.bar-nightclub.nightclub"],words:["夜店VIP卡座香槟派对夜","夜店VIP卡座香槟派对","VIP卡座","卡座香槟","贵宾卡座"]}, // 夜店VIP卡座香槟派对夜
  F786SCLP4: {types:["in.entertainment.cinema-stage.multiplex-cinema","in.entertainment.cinema-stage.mini-theater"],words:["LiveViewing","影院演出实况转播会","ライブビューイング","演出实况转播","实况转播","影院直播","现场转播"]}, // 影院演出实况转播会
  FTZ2EH9CY: {types:["in.entertainment.cinema-stage.livehouse"],words:["Livehouseワンマンライブ","Livehouse乐队单独公演","ワンマンライブ","乐队单独公演","单独公演","专场演出","乐队专场"]}, // Livehouse乐队单独公演
  F6KYKM1W2: {types:["in.entertainment.cinema-stage.livehouse"],words:["Livehouse乐队对盘演出","Livehouse対バン","乐队对盘","拼盘演出","乐队对演","対バン","对盘"]}, // Livehouse乐队对盘演出
  FML6Q2JDP: {types:["in.entertainment.cinema-stage.livehouse"],words:["Livehouse现场演出","Livehouse演出","现场开演","乐队演出"]}, // Livehouse演出
  FXUPLVD30: {types:["in.entertainment.cinema-stage.livehouse"],words:["Livehouse演出先行物贩排队","演唱会物贩排队","先行物贩排队","排队买周边","先行物贩","物贩排队"]}, // Livehouse演出先行物贩排队
  F6Y5N5F8S: {types:["in.entertainment.cinema-stage.livehouse"],words:["Livehouse原声不插电弹唱夜","アコースティックライブ","不插电弹唱夜","不插电弹唱","不插电演出","原声弹唱"]}, // Livehouse原声不插电弹唱夜
  FW0255ZJB: {types:["in.entertainment.cinema-stage.concert-hall"],words:["古典交响音乐会","管弦乐音乐会","听古典音乐会","交响音乐会","古典音乐会","交响乐演出","听交响乐"]}, // 古典交响音乐会
  FGP9DEJRK: {types:["in.complex-amenities.mall-building.department-store","in.complex-amenities.mall-zones.saijijo"],words:["百货北海道物产展","北海道物产展","北海道物产","北海道展"]}, // 百货北海道物产展
  FZXKP955W: {types:["in.complex-amenities.mall-building.department-store","in.complex-amenities.mall-zones.saijijo"],words:["百货地方物产展","百货物产展","地方物产展","各地物产展"]}, // 百货地方物产展
  F74PDBMCG: {types:["in.complex-amenities.mall-building.department-store","in.complex-amenities.mall-zones.saijijo"],words:["百货全国车站便当大会","百货全国驿便大会","全国车站便当展","车站便当大会","车站便当展","驿便大会"]}, // 百货全国车站便当大会
  F6QMSX6MR: {types:["in.retail.convenience-super.supermarket","in.retail.convenience-super.mini-super","in.retail.convenience-super.gyomu-super"],words:["超市生鲜特卖感谢祭","超市生鲜特卖日","生鲜特卖","超市特卖","整点特卖","感谢日"]}, // 超市生鲜特卖感谢祭
  FNXP126ZQ: {types:["in.living-work.plant-logistics.wholesale-market"],words:["鱼市场感谢祭","水产市场开放","水产市场祭","鱼市开放日","鱼市感谢祭"]}, // 水产市场祭
  FZN823CFQ: {types:["ex.center-work.port-industrial-zone.fishing-port-town"],words:["渔港海鲜直卖大渔祭","渔港大渔祭","海鲜直卖","渔港直卖"]}, // 渔港海鲜直卖大渔祭
  F3W3JHIXJ: {types:["in.complex-amenities.mall-zones.rooftop-garden"],words:["都市天台露台烧烤派对","天台露台烧烤派对","天台烧烤派对","露台烧烤","屋顶烧烤","天台烧烤"]}, // 都市天台露台烧烤派对
  FX126GS1M: {types:["in.retail.fresh-specialty.sake-brewery-kura-shop"],words:["开放酒藏参观","酒藏开放日","酒藏开放","酒造开放","参观酒藏","蔵開き"]}, // 酒藏开放
  FSPOAENT3: {types:["in.dining.noodles.ramen"],words:["拉面名店排队吃面潮","拉面名店排队","二郎系排队","排队吃拉面","二郎系拉面","拉面排队","排队吃面"]}, // 拉面名店排队吃面潮
  FRIE6O9ZV: {types:["in.entertainment.pachinko-racing.pachinko"],words:["柏青哥新台入替晨间抽签排队","柏青哥新台晨间抽签","パチンコ新台抽選","柏青哥新台入替","新台入替","新机抽签","晨间抽签"]}, // 柏青哥新台入替晨间抽签排队
  FFMHB87XH: {types:["in.entertainment.arcade-karaoke.bowling"],words:["保龄球馆通宵畅打夜","保龄球通宵畅打","通宵打保龄球","通宵保龄球","通宵畅打","包夜打球"]}, // 保龄球馆通宵畅打夜
  FYFJORAC1: {types:["in.drinking.bar-nightclub.darts-sports"],words:["飞镖吧夜间对战局","飞镖吧夜间比赛","飞镖吧对战","飞镖对战","飞镖比赛","打飞镖"]}, // 飞镖吧夜间对战局
  FHRA64LXQ: {types:["in.subculture.maid-oshi-stage.purikura-photo-booth-arcade","in.entertainment.arcade-karaoke.game-center"],words:["街机大头贴结伴拍摄","プリクラ拍摄","街机大头贴","大头贴拍摄","拍大头贴","拍贴纸照"]}, // 街机大头贴结伴拍摄
  FQGYMEQQK: {types:["in.entertainment.pachinko-racing.mahjong"],words:["麻将馆包桌彻夜对战局","包桌彻夜打日麻","麻将馆通宵","通宵打麻将","雀荘徹夜","通宵麻将","麻将包桌","彻夜打牌"]}, // 麻将馆包桌彻夜对战局
  F900ZZHR7: {types:["in.entertainment.arcade-karaoke.billiards-darts"],words:["台球厅夜间对战局","台球厅对战","深夜打台球","台球对战","撞球对战","打台球"]}, // 台球厅夜间对战局
  F6PYGTG7Q: {types:["in.entertainment.pachinko-racing.amusement-poker-casino-bar"],words:["娱乐赌场酒吧德州扑克夜战","德州扑克酒吧夜战","酒吧德州扑克夜局","德州扑克","牌桌夜战","打德州"]}, // 娱乐赌场酒吧德州扑克夜战
  F88VD078Q: {types:["in.entertainment.arcade-karaoke.escape-room"],words:["真人密室逃脱会场公演","リアル脱出ゲーム","真人密室逃脱","密室逃脱公演","密室逃脱","真人解谜"]}, // 真人密室逃脱会场公演
  F9COEM01K: {types:["ex.waterfront-coast.beach-cape-island.surf-fishing-reef"],words:["防波堤海钓活动","防波堤海钓","防波堤垂钓","防波堤钓鱼","海边垂钓","海钓"]}, // 防波堤海钓活动
  FMR13W7RE: {types:["ex.waterfront-coast.beach-cape-island.surf-fishing-reef"],words:["海滨冲浪活动","去海边冲浪","海滨冲浪","下海冲浪","去冲浪","赶早浪","冲浪板"]}, // 海滨冲浪活动
  FGLTJ0KBF: {types:["ex.parks-gardens.urban-forest-park.metro-forest-park","ex.parks-gardens.urban-forest-park.bousai-event-lawn"],words:["亲子户外游园活动","亲子户外游园","公园亲子游园","带孩子野餐","亲子游园","公园遛娃","亲子野餐"]}, // 亲子户外游园活动
  FCF3VGKZI: {types:["in.culture-leisure.sports-onsen.rooftop-futsal-indoor-tennis"],words:["散客五人制足球拼场局","五人制足球拼场","个人足球拼场","五人制拼场","拼场踢球","個サル"]}, // 散客五人制足球拼场局
  FB2M2KR47: {types:["in.complex-amenities.mall-building.shopping-mall","in.complex-amenities.public-amenities.atrium-lounge","in.retail.home-kiosk.baby-maternity-kids-megastore"],words:["商业设施婴儿爬行比赛","ハイハイレース","婴儿爬行比赛","宝宝爬行赛","婴儿爬行赛","爬行比赛"]}, // 商业设施婴儿爬行比赛
  F3QXSMA4Q: {types:["in.entertainment.arcade-karaoke.indoor-climbing"],words:["室内攀岩抱石交流赛","ボルダリングコンペ","攀岩抱石交流赛","室内抱石赛","抱石交流赛","攀岩比赛","抱石赛"]}, // 室内攀岩抱石交流赛
  FRXJD92L6: {types:["in.drinking.bar-nightclub.darts-sports"],words:["运动酒吧赛事公开展映夜","スポーツバー観戦","运动酒吧看球","酒吧看球","赛事转播","看球"]}, // 运动酒吧赛事公开展映夜
};

export function sceneTargets(article) {
  return article.officialEventArticle && scenes[article.officialEventSourceId]?.types || [];
}

export function placeSliceId(article,categoryId) {
  return sharedMaterialId(article.id,categoryId,'fragment');
}

export function placeSlices(article) {
  return sceneTargets(article).map(categoryId=>{
    const {title,regionId,conditions,calendar,sharedBodyRef,officialEventSourceId}=article;
    const {start,end,additionalDates}=calendar || {};
    return {id:placeSliceId(article,categoryId), categoryId, title, regionId,
      builtin:true, bundledSource:true, sceneSourceId:officialEventSourceId, sharedBodyRef,
      ...(article.materialSource && {materialSource:article.materialSource}),
      activationKeywords:[...scenes[officialEventSourceId].words], conditions:structuredClone({...conditions,...scenes[officialEventSourceId].conditions}),
      ...(start && {calendar:structuredClone({start,end,...(additionalDates?.length && {additionalDates})})})};
  });
}
