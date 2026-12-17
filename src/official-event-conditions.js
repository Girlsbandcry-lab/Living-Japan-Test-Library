// Only activation settings live here. The original texts and user overrides remain separate.
const rules = {
  F57WTCPBX: {activationKeywords:[]}, // 元日按会期和地区带出
  FIFH4LMVI: {addNames:{index:0,names:["庆应仲通商店街"]}}, // 庆应义塾大学三田祭
  F65KZ4AZM: {addNames:{index:0,names:["早稻田大学","大隈纪念讲堂"]}}, // 早稻田大学早稻田祭
  F1JRJBLL8: {areas:[["青森县","八户市"]],remove:["八户市","八户","八戸"]}, // 八户三社大祭
  FEXTDWEX9: {areas:[["北海道","札幌市","中央区"]]}, // 北海道神宫例祭
  FHRGYLLVR: {areas:[["秋田县","横手市"]]}, // 横手雪屋祭
  FOR1TAPLD: {areas:[["青森县","弘前市"]],remove:["弘前市","弘前"]}, // 弘前睡魔祭
  FSRDH9S5Y: {areas:[["青森县","青森市"]],remove:["青森市"]}, // 青森睡魔祭
  F7XYDLTVY: {areas:[["秋田县","秋田市"]]}, // 秋田竿灯祭
  FSKAUOMU7: {areas:[["山形县","山形市"]],remove:["山形市"]}, // 山形花笠祭
  F7MONLSMX: {areas:[["岩手县","盛冈市"]],remove:["盛冈市","盛冈","盛岡"]}, // 盛冈三飒舞祭
  FZ4U9IGZW: {areas:[["宫城县","仙台市"]],remove:["仙台市","仙台"]}, // 仙台七夕祭
  FL5QYCWPN: {areas:[["埼玉县","川越市"]]}, // 川越祭
  FNNLFNPTI: {areas:[["东京都","千代田区"],["东京都","港区"],["东京都","中央区"]],planning:{yearCycle:[0,2,4,6,8,10]}}, // 东京山王祭
  FJPZ47KFM: {areas:[["东京都","台东区"]]}, // 浅草三社祭
  FEDIHF1SQ: {areas:[["东京都","江东区"]]}, // 深川八幡祭
  FBFKDBASC: {areas:[["东京都","千代田区"],["东京都","中央区"]],planning:{yearCycle:[1,3,5,7,9,11]}}, // 神田祭
  FV283WGGL: {areas:[["神奈川县","平冢市"]],remove:["平冢市","平冢","平塚"]}, // 湘南平冢七夕祭
  FPHTL1YII: {areas:[["埼玉县","秩父市"]],remove:["秩父市","秩父"]}, // 秩父夜祭
  FB8SGT8C6: {areas:[["长野县","茅野市"],["长野县","诹访市"],["长野县","下诹访町"]]}, // 诹访御柱祭里曳
  FQWW3UTUP: {venueTypeIds:["IN_C000322","IN_C000323","IN_C000328"]}, // 厄除祈祷
  FHX96IZJY: {venueTypeIds:["IN_C000322","IN_C000323","IN_C000328"]}, // 合格祈愿参拜
  FJHRB9F2S: {venueTypeIds:["IN_C000322","IN_C000323"]}, // 初诣
  FCYXK6YDJ: {areas:[["大阪府","大阪市","浪速区"]]}, // 大阪今宫戎十日戎
  FR5LQACWS: {venueTypeIds:["IN_C000322","IN_C000323"]}, // 节分追傩式
  F3EKXKQKS: {venueTypeIds:["IN_C000322","IN_C000323"]}, // 跨年结伴深夜初诣
  F5C8CGH66: {venueTypeIds:["IN_C000322","IN_C000323"]}, // 年越之大祓
  F0IN1T6QE: {venueTypeIds:["IN_C000322","IN_C000323"]}, // 七夕祭
  FK760LQYA: {venueTypeIds:["IN_C000322","IN_C000323"]}, // 神社祈年祭
  FXT33R305: {venueTypeIds:["IN_C000322","IN_C000323"]}, // 夏越之大祓
  FI59GXX14: {venueTypeIds:["IN_C000322","IN_C000323"]}, // 新尝祭
  FU4F9X6SH: {venueTypeIds:["IN_C000322","IN_C000323"]}, // 左义长
  FRWHD1COG: {venueTypeIds:["IN_C000328"]}, // 除夜之钟
  FD4L7B084: {areas:[["京都府","京都市"],["兵库县","神户市"]],remove:["京都市","神户市"]}, // 地藏盆
  FFZHIIGUQ: {venueTypeIds:["IN_C000328"]}, // 灌佛会
  FZHJ0W8WY: {venueTypeIds:["IN_C000328"]}, // 万灯会
  FWTTPEJ43: {venueTypeIds:["IN_C000328"]}, // 盂兰盆施饿鬼会
  FSIHNDC6K: {areas:[["京都府","京都市","左京区"]]}, // 鞍马火祭
  F3H7EAX5L: {areas:[["大阪府","岸和田市"]]}, // 岸和田九月旧市地车祭
  F3CF40MYF: {areas:[["大阪府","岸和田市"]]}, // 岸和田十月山手地车祭
  FNRGOUR9D: {areas:[["奈良县","奈良市"]]}, // 春日若宫御祭
  FOIZGC38W: {areas:[["岐阜县","高山市"]]}, // 春之高山祭山王祭
  FH1GK27R6: {areas:[["大阪府","大阪市","北区"]]}, // 大阪天神祭
  FFJODVR96: {areas:[["滋贺县","大津市"]]}, // 大津祭
  F4TPUD8DS: {areas:[["京都府","京都市","上京区"],["京都府","京都市","左京区"],["京都府","京都市","北区"]]}, // 京都葵祭
  FX9YZ8T05: {areas:[["京都府","京都市"]]}, // 京都祇园祭
  FMI8XT6M5: {areas:[["京都府","京都市"]]}, // 京都时代祭
  F1YK72G5G: {areas:[["京都府","京都市"]]}, // 京都五山送火
  FDMKMAVXX: {areas:[["岐阜县","郡上市"]]}, // 郡上舞彻夜踊
  FSSHOEF6L: {areas:[["岐阜县","高山市"]]}, // 秋之高山祭八幡祭
  FTJVPH9KD: {areas:[["爱知县","犬山市"]]}, // 犬山祭
  F4UQQLSJ5: {areas:[["熊本县","阿苏市"]]}, // 阿苏神社火振神事
  FQKKBK4MC: {areas:[["福冈县","福冈市"]],remove:["博多区"]}, // 博多咚打鼓海港节
  FAKPTER3W: {areas:[["福冈县","福冈市","博多区"]]}, // 博多祇园山笠
  FDQENFQAC: {areas:[["德岛县","德岛市"]],remove:["德岛市"]}, // 德岛阿波舞祭
  F8URTYNG1: {areas:[["高知县","高知市"]],remove:["高知市"]}, // 高知夜来祭
  FVQ7I7428: {areas:[["佐贺县","唐津市"]],remove:["唐津市"]}, // 唐津宫日节
  FDVMY4BUP: {areas:[["爱媛县","新居滨市"]],remove:["新居滨市","新居滨","新居浜"]}, // 新居滨太鼓祭
  FGM2EOQKB: {areas:[["长崎县","长崎市"]],remove:["长崎市"]}, // 长崎宫日节
  FYVNFVLFW: {areas:[["长崎县","长崎市"]],remove:["长崎市","長崎市"]}, // 长崎精灵流
  FNK3C3T2F: {areas:[["东京都","丰岛区"]]}, // 池袋万圣节Cosplay节
  FXSEENEGZ: {areas:[["茨城县","大洗町"]]}, // 大洗鮟鱇祭
  FIARQD4V8: {areas:[["爱知县","名古屋市","东区"],["爱知县","名古屋市","中区"]]}, // 名古屋世界Cosplay峰会
  FJO640X34: {venueTypeIds:["EX_C000145"]}, // 滑雪场雪季开放
  FHCR8NIE4: {areas:[["北海道","小樽市"]],remove:["小樽市"]}, // 小樽雪灯之路
  F6DQQMXYE: {areas:[["北海道","旭川市"]],remove:["旭川市"]}, // 旭川冬祭
  FW3QQV8HQ: {areas:[["北海道","札幌市","中央区"],["北海道","札幌市","东区"]],remove:["札幌市"]}, // 札幌雪祭
  FGK5VOAM3: {venueTypeIds:["EX_C000135"]}, // 海水浴场开放
  FGKFB86ZT: {venueTypeIds:["EX_C000127"]}, // 红叶狩
  F8QM3N79Q: {areas:[["秋田县","大仙市"]]}, // 大曲花火竞技大会
  FDZ8MIQMA: {areas:[["茨城县","土浦市"]],calendar:{start:{month:11,ordinal:1,weekday:6},end:{month:11,ordinal:1,weekday:6},additionalDates:[]}}, // 土浦全国花火竞技大会
  FKUJ00GCL: {areas:[["东京都","墨田区"],["东京都","台东区"]]}, // 隅田川花火大会
  FEH2413B1: {areas:[["新潟县","长冈市"]],remove:["长冈市","长冈"]}, // 长冈祭大花火大会
  FSKEQMFUU: {areas:[["长野县","诹访市"]]}, // 诹访湖祭湖上花火大会
  FEUZD2UZ2: {venueTypeIds:["EX_C000088","EX_C000089"]}, // 草地精致打卡野餐
  FG7VKLFIR: {areas:[["静冈县","河津町"]],remove:["河津町"]}, // 河津樱祭
  FXKSVOTEX: {venueTypeIds:["EX_C000125"]}, // 花见
  FXZQAZRBT: {venueTypeIds:["IN_C000298","EX_C000148"]}, // 初日之出
  FVA2JQXA3: {venueTypeIds:["EX_C000103"]}, // 户外日归烧烤聚会
  FFZHZS5R4: {venueTypeIds:["EX_C000102"]}, // 户外帐篷露营
  F8V9XQ0GW: {areas:[["兵库县","神户市","中央区"]]}, // 神户Luminarie彩灯节
  F4A7TP7SZ: {areas:[["北海道","札幌市","中央区"]]}, // 札幌白色灯树节
  FNR2MLDWP: {venueTypeIds:["IN_C000339"]}, // 家族扫墓归省日
  FY0IX5ETY: {venueTypeIds:["IN_C000322","IN_C000323","EX_C000065"]}, // 七五三
  F263FJ5E9: {venueTypeIds:["IN_C000312"]}, // 钱汤菖蒲汤
  FUZ2IZR5I: {venueTypeIds:["IN_C000312"]}, // 钱汤柚子汤
  FIPL4ARKY: {venueTypeIds:["IN_C000655","IN_C000122"]}, // 中元
  FVURT539Q: {calendar:{start:{month:1,ordinal:2,weekday:1,offsetDays:-1},end:{month:1,ordinal:2,weekday:1,offsetDays:-1},additionalDates:[]}}, // 北九州华装成人式
  F2VJTAKGR: {venueTypeIds:["IN_C000063"]}, // 草莓奶油蛋糕之日
  FEBAA9RGK: {venueTypeIds:["IN_C000122","IN_C000123"]}, // 草莓之日
  FWK7FLXMO: {venueTypeIds:["IN_C000312","IN_C000313"]}, // 风吕之日
  FT0JA4Q5V: {areas:[["静冈县"],["山梨县"]]}, // 富士山之日
  F17SFUH2B: {venueTypeIds:["IN_C000128"]}, // 好风吕之日
  FAPAPZR7T: {venueTypeIds:["IN_C000195"]}, // 好夫妻之日
  FW5UX7AO8: {venueTypeIds:["IN_C000461"]}, // 好夫妻之日青年入籍潮
  FF15MJOM5: {venueTypeIds:["IN_C000136"]}, // 好肉之日
  FBVMK3QQ4: {venueTypeIds:["IN_C000017"]}, // 拉面之日
  FAWGZ86LZ: {venueTypeIds:["IN_C000090","IN_C000091"]}, // 立饮之日
  FVP8BEVII: {venueTypeIds:["IN_C000121"]}, // 猫之日
  F12KQHEBY: {venueTypeIds:["IN_C000234"]}, // 女仆之日
  F50FBFM1Z: {venueTypeIds:["IN_C000312"]}, // 钱汤之日
  F1V01BESM: {venueTypeIds:["IN_C000140","IN_C000147","IN_C000095"]}, // 日本酒之日
  FGVQ5XQGY: {venueTypeIds:["IN_C000122","IN_C000123"]}, // 肉之日
  FK3Q1FNT4: {venueTypeIds:["IN_C000314"]}, // 桑拿之日
  F4K2V725F: {venueTypeIds:["IN_C000027"]}, // 烧肉之日
  FR6Q0T3P6: {venueTypeIds:["IN_C000122","IN_C000123","IN_C000141"]}, // 蔬菜之日
  FLAR5E962: {venueTypeIds:["IN_C000249"]}, // 摇滚之日
  F314A8KZS: {areas:[["爱知县","濑户市"],["三重县","伊势市"]]}, // 招财猫之日
  F6X87JL63: {venueTypeIds:["IN_C000121"]}, // Pocky之日
  FREHSQEGW: {venueTypeIds:["IN_C000655"]}, // 百货情人节巧克力博览会
  FK165YRBA: {venueTypeIds:["EX_C000011","IN_C000122","IN_C000152"]}, // 初卖
  FLW2QBAE8: {areas:[["神奈川县","川崎市","川崎区"]]}, // 川崎万圣节变装大游行
  FCPTYPWQN: {venueTypeIds:["IN_C000655","IN_C000656"]}, // 冬季大减价
  FWQLM3T99: {venueTypeIds:["IN_C000658","IN_C000122"]}, // 黑色星期五商战
  FMFRMOLLR: {venueTypeIds:["IN_C000156"]}, // 年末巨额彩票发售
  FG1AEMLVC: {venueTypeIds:["IN_C000655","IN_C000656"]}, // 夏季大减价
  FJILFM3KW: {dateTrigger:true}, // 镜开
  FRKJB9YIK: {venueTypeIds:["IN_C000473"]}, // 年贺状投递期
  F5CUVERJC: {venueTypeIds:["IN_C000445","IN_C000586"]}, // 年末大扫除
  F63YM57A9: {dateTrigger:true}, // 书初
  FYKSDDZH4: {venueTypeIds:["IN_C000655","IN_C000122"]}, // 岁暮
  FJXDL5JJF: {venueTypeIds:["IN_C000440","EX_C000049"]}, // 春季搬家季
  FDIK8Q9JN: {venueTypeIds:["IN_C000081","IN_C000581"]}, // 忘年会
  FZPHRAV5T: {venueTypeIds:["IN_C000599","IN_C000655","IN_C000152"]}, // 冬季奖金发放期
  FJJSEXNU0: {venueTypeIds:["IN_C000599","IN_C000600","IN_C000761"]}, // 工作始
  F9XDNEC90: {venueTypeIds:["IN_C000599","IN_C000655","IN_C000152"]}, // 夏季奖金发放期
  F1AIOMDD1: {venueTypeIds:["IN_C000461","IN_C000599","IN_C000600","IN_C000761"]}, // 御用纳
  FT9YVIPUJ: {areas:[["广岛县","广岛市"]]}, // 广岛和平纪念仪式
  FWGJPLS4Y: {areas:[["长崎县","长崎市"]]}, // 长崎原爆牺牲者慰灵和平祈念式
  F30QML731: {dateTrigger:true}, // 终战纪念日追悼仪式
  FIAOGOHO1: {areas:[["广岛县","广岛市","中区"]]}, // 广岛鲜花节
  FH4W14F1N: {areas:[["神奈川县","横滨市","中区"]]}, // 横滨开港纪念国际假装游行
  FJYNVAORJ: {areas:[["兵库县","神户市","中央区"]]}, // 神户祭街头巡游
  FJ90VGPWF: {areas:[["长崎县","长崎市"]]}, // 长崎灯会
  FHBMTC51N: {venueTypeIds:["IN_C000483"]}, // 岁末町内夜警
  FOFNTJCVW: {venueTypeIds:["IN_C000657"]}, // 初卖福袋现场开封交换会
  FEGK2DU41: {venueTypeIds:["EX_C000065","EX_C000066"]}, // 岁之市
  F9NXLFOD1: {areas:[["栃木县","益子町"]],remove:["栃木县益子町","益子町"]}, // 益子陶器市
  FQ8ULNKZ2: {areas:[["佐贺县","有田町"]],remove:["佐贺县有田町","有田町"]}, // 有田陶器市
  FJ6JUUHIS: {remove:["爱知县常滑市","常滑市","常滑"],addNames:{index:2,names:["常滑坡道"]}}, // 爱知国际艺术祭
  FMACCJ167: {remove:["直岛町","直島町","直岛","直島","香川县直岛","香川县直島"],addNames:{index:0,names:["直岛宫浦港","宫浦港"]}}, // 濑户内国际艺术祭
  FF9YICRVG: {remove:["十日町市","新潟县津南町","津南町","津南"]}, // 越后妻有大地艺术祭
  FP0784WY6: {venues:[{area:["大阪府","大阪市","中央区"],anchors:["难波豪华花月剧场"],names:["难波花月剧场"]}]}, // 大阪难波花月搞笑公演
  FH7TSM5SU: {venues:[{area:["东京都","中央区"],anchors:["银座歌舞伎座"],names:["歌舞伎座"]}]}, // 东京银座歌舞伎座兴行
  F65C9WN10: {areas:[["东京都","杉并区"]]}, // 高圆寺阿波舞巡演
  F0FUX61V2: {areas:[["静冈县","静冈市","葵区"]]}, // 静冈大道艺世界杯
  FG7SCX66S: {areas:[["东京都","涩谷区"]]}, // 原宿表参道超级夜来祭
  F9GYN3K2N: {areas:[["北海道","札幌市"]],planning:{dates:null},calendar:{start:{month:6,ordinal:2,weekday:0,offsetDays:-4},end:{month:6,ordinal:2,weekday:0},additionalDates:[]}}, // 札幌YOSAKOI索朗祭
  FYKELSBR0: {areas:[["宫城县","仙台市","青叶区"]]}, // 定禅寺街头爵士音乐节
  FI1AUJL3T: {areas:[["东京都","千代田区"]]}, // 丸之内狂热之日古典音乐节
  F49PCW6HW: {venueTypeIds:["IN_C000655","IN_C000664"]}, // 百货岁末年菜商战
  F56GG2UBR: {calendar:{start:{month:9,ordinal:3,weekday:1,offsetDays:-1},end:{month:9,ordinal:3,weekday:1,offsetDays:-1},additionalDates:[]}}, // 山形日本第一芋煮会
  FPJC8R7LS: {regionId:"tohoku",venueTypeIds:["EX_C000123","IN_C000122","IN_C000121"]}, // 芋煮会
  FOM5PX8QA: {venueTypeIds:["IN_C000094","IN_C000140"],calendar:{start:{month:11,ordinal:3,weekday:4,offsetDays:-1},end:{month:11,ordinal:3,weekday:4},additionalDates:[]}}, // 博若莱新酒解禁夜
  FZEFQF3T8: {areas:[["京都府","京都市","伏见区"]]}, // 京都伏见酒藏开放
  F37BL5LHH: {areas:[["广岛县","东广岛市"]]}, // 西条酒祭
  FJJ05WJYI: {venueTypeIds:["EX_C000011"]}, // 商店街福引大卖
  FZC716VQU: {venues:[{area:["东京都","新宿区"],anchors:["新大久保站","新大久保一带"],names:["新大久保"]}]}, // 新大久保韩流美食吃播巡游
  FY9YX6ZNF: {venueTypeIds:["IN_C000573"]}, // 草莓甜点自助季
  FLVG7JCD2: {addNames:{index:0,names:["大通一带"]}}, // 札幌秋季美食节
  F9S10N839: {venueTypeIds:["EX_C000089"],subjectConditions:{startTime:"06:00",endTime:"07:30",weatherTypes:["clear","cloudy","not_raining"]}}, // 暑期晨间广播体操会
  FZ116O9VD: {venueTypeIds:["EX_C000127"]}, // 溪流垂钓解禁季
  F2M2OLQAM: {areas:[["大阪府","大阪市"]]}, // 大阪马拉松
  FIHFJXEQ5: {areas:[["广岛县","尾道市"],["爱媛县","今治市"]],planning:{yearCycle:[0,2,4,6,8,10]}}, // 岛波海道国际骑行大会
  FMH1BPCG7: {areas:[["东京都","新宿区"],["东京都","千代田区"],["东京都","台东区"],["东京都","中央区"],["东京都","港区"]],planning:{floatingSession:false},calendar:{start:{month:3,ordinal:1,weekday:0},end:{month:3,ordinal:1,weekday:0},additionalDates:[]}}, // 东京马拉松
  FWEO9ITCN: {areas:[["东京都","千代田区"],["神奈川县","横滨市","鹤见区"],["神奈川县","横滨市","户冢区"],["神奈川县","平冢市"],["神奈川县","藤泽市"],["神奈川县","小田原市"],["神奈川县","箱根町"]]}, // 箱根驿传
  FXQ2K8U44: {planning:{weekdays:[0],floatingSession:false},calendar:{start:{month:1,day:12},end:{month:1,day:18},additionalDates:[]}}, // 京都三十三间堂通矢
};

// LJ-PILOT-EVENT-TREE · 读取和挑出同一份官方预填，始终用原编号，私人修改在此之后。
export function japanEventDefaults(edition) {
  const articles=new Map();
  for(const f of edition.fragments)if(f.subjectId)articles.set(f.subjectId,articles.has(f.subjectId)?null:f.id);
  const annualRoot='D5ZLLGY2L'; // 年中行事
  const annualDays={
    FCSP3Q65W:7, F22W6J4C9:7, // 端午节句、女儿节
    F25H1K42X:7, FE8N2ZS7E:7, FUWE5SSTF:15, // 情人节、万圣节、圣诞节
  };
  const categories=edition.categories.map(c=>({
    ...c,
    ...(c.layer==='EV' && !c.parentId && !c.authorRegionId && {authorRegionId:'jp'}),
    ...(c.id===annualRoot && {eventLeadDays:3}),
  }));
  const annualFolders=new Set([annualRoot]);
  for (const parentId of annualFolders) {
    for (const c of categories) if (c.parentId===parentId) annualFolders.add(c.id);
  }
  const fragments=edition.fragments.map(row=>{
    const f=structuredClone(row);
    if(f.id==='FELLSEW5K' || f.id==='FKXQEIOMH')f.sliceLabel='';
    if(f.placeScene || (articles.get(f.subjectId)===f.id && f.subjectName===f.title && f.activationKeywords?.length &&
      !f.environmentRole && !f.sliceLabel && !f.pendingCondition && !f.eventPreview?.leadOnly)){
      f.officialEventArticle=true;
      applyOfficialEventConditions(f,f.id);
    }
    if(f.subjectId && articles.get(f.subjectId)===null && !f.environmentRole) f.environmentRole='slice';
    // 仅清理该版官包写死的空值。作者的 0 天和改期在登记后另行叠入。
    if(f.calendar?.start){
      if(annualFolders.has(f.categoryId) || f.calendar.leadDays===0) delete f.calendar.leadDays;
      if(annualDays[f.id]!=null) f.calendar.leadDays=annualDays[f.id];
    }
    if(f.regionId==='@any')f.inheritRegion=true;
    return f;
  });
  return {...edition,categories,fragments};
}

export function eventArticleBase(f){
  const {startTime,endTime,weatherTypes,...conditions}=f.conditions || {};
  f.environmentRole='base';
  f.conditions=conditions;
  if(startTime || endTime || weatherTypes)f.eventPreview={...f.eventPreview,
    ...(startTime && {startTime}),...(endTime && {endTime}),...(weatherTypes && {weatherTypes})};
}

// LJ-R63-EVENT-SCOPE: project the publication by stable source ID before applying personal edits.
export function applyOfficialEventConditions(fragment,id=fragment.officialEventSourceId) {
  const source = rules[id];
  if (!source) return;
  const {areas, venues, remove, addNames, planning, calendar, ...fields} = structuredClone(source);
  Object.assign(fragment, fields);
  if (calendar) Object.assign(fragment.calendar, calendar);
  if (!areas && !venues && !remove && !addNames && !planning) return;

  const preview = fragment.eventPreview ||= {};
  if (venues) {
    preview.venueScopes = venues;
    preview.placeNames = venues.flatMap(rule => rule.anchors);
  }
  if (addNames) {
    const scope = preview.venueScopes[addNames.index];
    scope.names = [...(scope.names || []), ...addNames.names];
  }
  if (remove) {
    const keep = name => !remove.includes(name);
    preview.placeNames = preview.placeNames.filter(keep);
    preview.venueScopes = preview.venueScopes.filter(rule => {
      rule.names = rule.names.filter(keep);
      rule.anchors = rule.anchors.filter(keep);
      return rule.names.length || rule.anchors.length;
    });
  }
  if (areas) preview.venueScopes = [...(preview.venueScopes || []), ...areas.map(area => ({area}))];
  if (planning) {
    for (const [key,value] of Object.entries(planning)) {
      if (value === null) delete preview.planning[key];
      else preview.planning[key] = value;
    }
  }
}
