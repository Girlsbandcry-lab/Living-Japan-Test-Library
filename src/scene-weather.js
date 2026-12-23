import {gregorianPreset,usesGregorianWeather,builtinWeather} from './gregorian-preset.js';
import {compatibleWeather,weatherStateForIds,weatherTypeIds} from './weather-state.js';

// LJ-WEATHER-READ · 先识别同一栏完整词组，再按实况、转变和相容关系取值。
const everyday={
  clear:['放晴','转晴','轉晴','天晴了'],
  overcast:['天色阴沉','转阴','轉陰'],
  cloudy:['多雲'],
  rain:['正在下雨','下起雨','下起了雨','下着雨','外面下雨','窗外下雨','过云雨','雨が降る','凍雨'],
  light_rain:['小雨が降る','雨丝','雨絲','霧雨','淅沥小雨'],
  steady_rain:['一直下雨','连绵的雨','持续下雨'],
  rainstorm:['大暴雨','特大暴雨','狂风暴雨','狂風暴雨'],
  snow:['正在下雪','下起雪','雪が降る'],
  light_snow:['细雪','零星飘雪','ちらつく雪'],
  heavy_snow:['雪が激しく降る'],
  snow_cover:['雪が積もる','雪に覆われた','積雪'],
  strong_wind:['阵风很强','风力很强','強風','狂风','狂風'],
  thunder:['雷電','閃電','雷声','雷聲'],
  typhoon_approach:['台风接近前','台风来袭前','台风登陆前','台风前夜','台风将至','台风逼近','台風接近前'],
  typhoon:['台风正在接近','台风登陆','台风来袭','遇上台风','刮起台风','刮着台风','刮台风','台風が接近','台風上陸','台风天','台风夜','遇台风','台风来了','台風'],
  post_typhoon:['台风过境之后','台风过去后','台风走后','台风刚过','台风离开后'],
  not_raining:['刚下完雨','下完雨了','雨已停','雨停了','已经停雨','雨已经停了','雨刚停','不再下雨']
};
const declaredOnly={
  clear:['晴好','晴空','晴间少云','间晴','間晴','风和日丽','風和日麗','晴れ','sunny','clear'],
  overcast:['陰沉','晴到阴','晴到陰','overcast'],
  cloudy:['晴間多雲','晴時多雲','阴晴不定','陰晴不定','曇り','cloudy','partly cloudy'],
  not_raining:['雨止','雨歇','停雨','雨後','雨过后','雨過後','rain stopped'],
  breeze:['和风','和風','そよ風','light breeze','breeze'],
  strong_wind:['strong wind','strong winds'],
  snow:['雪','飘雪','飄雪','落雪','snow','snowy','snowing'],
  light_snow:['light snow'],heavy_snow:['heavy snow','blizzard'],
  rain:['雨','rain','rainy','raining','freezing rain'],light_rain:['light rain','drizzle'],
  heavy_rain:['heavy rain'],rainstorm:['rainstorm','downpour'],
  fog:['mist','fog','foggy','薄霧'],dense_fog:['dense fog'],
  thunder:['thunder','lightning'],sleet:['sleet'],hail:['hail'],frost:['frost'],
  dust_storm:['dust storm','sandstorm'],extreme_heat:['extreme heat'],
};
// HD-WEATHER-ACTUAL · 判断完整天象的实况。明确消退只撤销本项，同日回看仍可保留相容项。
const negate=/(?:没有|沒有|并未|並未|并非|並非|不是|不再|不见|不下|不会有?|未见|未見|无|無|没|沒|非|不|未|\bno|\bnot|\bwithout)\s*(?:正在|在|再)?\s*(?:一直|持续|持續)?\s*(?:(?:刮|有|降|飘|飄|下|来|見|见|遇)(?:过|上|到|起了?|着|著|了)?)?(?:雨[夹夾])?\s*$/iu;
const cancelled=/^\s*(?:也|都)?(?:已经|已經|已|早已|早就|刚刚?|剛剛?)?\s*(?:停(?!车|車|靠|放|留)|消失|过去了?|過去了?|散(?!发|發|布|步)|消散|退去|不再[下刮起]?|结束了?|結束了?|化了|融化|(?:没有|沒有)(?:了|$))/u;
const linked=/^[ \t]*(?:伴(?:随|有|着)?|和|与|與|及|夹着|夾著)?[ \t]*$/u;
const indirect=/(?:如果|万一|假如|要是|若是|是否|会不会|可能|或许|或將|预计|预报|预告|預報|预测|据说|听说|听到说|希望|盼望|想着|想起|说起|提起|提到|回忆|回想|记得|去年|以前|曾经|从前|昨天|昨日|昨晚|上周|上个月|明天|明日|后天|下周|将来|仿佛|好似|宛如|彷彿|犹如|如同|就像|像是|像一场|像在|心里|心中|天气预报|比喻|预防|防范|害怕|担心|一旦|等到|等着|\b(?:tomorrow|yesterday|forecast|maybe|possible|if|chance of)\b)/iu;
const current=/(?:当下|现在|眼下|此刻|此时|目前|如今|\bnow\b)/iu;
const transition=/(?:转为?|轉為?|改为|改為|变成|變成|变为|變為|→|->|随后|then)\s*$/iu;
const shortConnector=/^(?:伴有?|和|有|与|與|无|無|转|轉|时有|及|[，,、 ·]+)?(?:微[风風]|[轻輕强強大][风風]|[浓濃]?[雾霧]|[积積]雪|[晴阴陰雨雪]|返潮|极端高温)/u;
const endMark=/[。!?;\n\r]/u;
const quote=/《[^》\n]*》|〈[^〉\n]*〉|【(?:书名|题名|标题)[^】\n]*】/gu;

function isActual(text,word,from,end,declared){
  const left=text.slice(0,from).split(/[，,、。!?;\n\r]/u).at(-1);
  const right=text.slice(end).split(/[，,、。;\n\r]/u)[0];
  if(/(?:[?？]|(?:吗|呢|么|嗎|でしょうか)[」”"'！!。]?\s*$)/u.test(right))return false;
  const context=left.split(current).at(-1);
  if(indirect.test(context))return false;
  if(!declared && /^(?:的)?(?:照片|预报|演习|警报|预警|模拟|场景|电影|这首歌|的那天|的时候用|过后的回忆)/u.test(right))return false;
  if(/(?:别|別)(?:再)?(?:下|刮|来)?\s*$/u.test(left))return false;
  if(negate.test(left)||cancelled.test(right))return 'absent';
  if(/^[风風]雪$/u.test(word)&&/[微轻輕]$/u.test(left))return false;
  if(/^[晴阴陰雨雪雾霧]$/u.test(word)){
    if(!declared && (/[\p{L}\p{N}]$/u.test(left) || /^[\p{L}\p{N}]/u.test(right)))return false;
    const before=left.trimEnd(),after=right.trimStart();
    if(/下(?:微|轻|輕|强|強|大)[风風]$/u.test(left))return false;
    if(/[\p{L}\p{N}]$/u.test(left) && !/(?:转|轉|伴有?|为|與|与|和|微风|微風|强风|強風|大风|[积積]雪|[濃浓]?[雾霧])$/u.test(before))return false;
    if(/^[\p{L}\p{N}]/u.test(right) && !shortConnector.test(after) && !/^(?:转|轉|变成|時有|有时)/u.test(after))return false;
  }
  if(!declared && /^(?:台风|台風)$/u.test(word)){
    if(!/^\s*(?:$|[,、:…)\]】」"']|暴雨|大雨|(?:仍|还|還)?(?:没|沒|未)(?:有)?(?:停|走|离开|離開|结束|結束))/u.test(right))return false;
    if(!/(?:^|[、:…([【「"']|今日|今天|今晚|今晨|当晚|当天|现在|此刻|上午|下午|中午|傍晚|晚上|清晨|凌晨|早晨|半夜|次日|隔天|\d{1,2}:\d{2}|\d{1,2}[日号点时]|东京|京都|日本|北海道|大阪|外面|窗外|当地|此处|这里|周边|[都道府县市区町村站港])\s*$/u.test(left))return false;
  }
  return true;
}

function literal(word) {
  return (/^[a-z0-9]/i.test(word)?'(?<![a-z0-9])':'')+word.replace(/[.*+?^$()|[\]\\]/g,'\\$&')+(/[a-z0-9]$/i.test(word)?'(?![a-z0-9])':'');
}
function compile(additional,declared,spec,normalize) {
  const words=new Map(),own=new Set();
  const add=(id,forms)=>{if(own.has(id))return;for(const name of forms)if(name){const form=normalize(name);if(form&&!words.has(form))words.set(form,id)}};
  const local=spec?.customWeathers || [];
  for(const row of local)add(row.id,[row.name]);
  for(const row of local)add(row.id,row.aliases || []);
  for(const row of local)own.add(row.id);
  if(usesGregorianWeather(spec)){
    for(const {id,name,aliases} of gregorianPreset.weather){
      add(id,[name,...aliases].filter(t=>declared || !['阴','陰','雨停','雨后','停雨后','阴沉','晴间多云','起雾','有雾'].includes(t)));
    }
    for(const {type,triggers} of additional)if(builtinWeather(type,spec))add(type,triggers || []);
    for(const [id,forms] of Object.entries(everyday))add(id,forms);
    if(declared)for(const [id,forms] of Object.entries(declaredOnly))add(id,forms);
  }
  if(!words.size)return {};
  // 在消费词根前让位。「下着雨」吞掉雨字后再拒绝，已经找不到「雨夹雪」。
  function form(word){
    const part=literal(word);
    if(!builtinWeather(words.get(word),spec))return part;
    if(/雨$/u.test(word))return part+'(?![夹夾](?:雪|冰雹)|[丝絲雪衣伞傘靴])';
    if(/雪$/u.test(word))return part+'(?!白|色|纺|紡|糕|碧|花纹)';
    if(/[雾霧]$/u.test(word))return part+'(?!化器|灯|燈)';
    if(/[风風]$/u.test(word))return part+'(?!扇|筝|箏|衣)';
    return part;
  }
  const pattern=new RegExp([...words.keys()].sort((a,b)=>b.length-a.length).map(form).join('|'),'gu');
  return {words,pattern};
}

export function createSceneWeatherReader(packages,normalize) {
  const extra=packages.flatMap(p=>p.activation?.kind==='explicit_weather'?p.activation.weatherTriggerGroups || []:[]);
  const cache=new WeakMap(),base={};
  return function readWeather(value,declared=false,spec,ended) {
    const text=normalize(value);
    if(!text)return null;
    const key=spec || base;
    if(!cache.has(key))cache.set(key,[]);
    const {words,pattern}=cache.get(key)[+declared] ??= compile(extra,declared,spec,normalize);
    if(!pattern)return null;
    const input=text.replace(quote,span=>' '.repeat(span.length));
    let hits=[],previous,priorWord;
    const inactive=new Set();
    for(const match of input.matchAll(pattern)){
      const word=match[0],start=match.index,end=start+word.length;
      const token=words.get(word),civil=builtinWeather(token,spec);
      const paired=civil&&priorWord?.civil&&linked.test(input.slice(priorWord.end,start));
      const actual=paired&&priorWord.actual==='absent'?'absent':isActual(input,civil?word:'',start,end,declared);
      const types=[token];
      const thunder=civil&&token==='heavy_rain'&&word==='雷雨'&&builtinWeather('thunder',spec);
      if(thunder&&declared)types.push('thunder');
      if(civil&&token==='rainstorm'&&/^狂[风風]暴雨$/u.test(word)&&builtinWeather('strong_wind',spec))types.push('strong_wind');
      // 撤销范围不依赖正文能否单独触发该词。合说「都停了」时，调换先后仍撤掉同一组。
      const stops=[...types];
      if(thunder&&!declared)stops.push('thunder');
      if(civil&&token==='rain'&&/^(?:(?:正在|外面|窗外)?下(?:着|起了?)?|降)?雨$/u.test(word))
        stops.push(...['light_rain','steady_rain','heavy_rain','rainstorm'].filter(id=>builtinWeather(id,spec)));
      if(civil&&token==='snow'&&/^(?:正在)?(?:下起?|降)雪$/u.test(word))
        stops.push(...['light_snow','heavy_snow'].filter(id=>builtinWeather(id,spec)));
      const group=paired?priorWord.group:new Set();
      if(actual)for(const id of stops)group.add(id);
      priorWord={civil,end,actual,group};
      if(actual==='absent'){
        for(const id of /^\s*都/u.test(input.slice(end))?group:stops)inactive.add(id);
        hits=hits.filter(h=>!inactive.has(h.type));
        continue;
      }
      // 正文的「微风」「下雪」只识别明确的否定或结束，沿用原有实况范围。
      if(!actual||(!declared&&civil&&(token==='breeze'||word==='下雪')))continue;
      for(const type of types)inactive.delete(type);
      const between=input.slice(previous?.end??0,start);
      if((!declared&&!(paired&&linked.test(between)))||endMark.test(between))hits=[];
      else if(civil && previous && (transition.test(between) || /^[转轉]/u.test(word))){
        const changedWind=['strong_wind','breeze'].includes(token);
        hits=hits.filter(h=>h.type==='not_raining'||h.type==='post_typhoon'||h.type==='snow_cover'||
          (changedWind?!['strong_wind','breeze'].includes(h.type):h!==previous && /[,、]/u.test(input.slice(h.end,previous.index))));
      }
      for(const type of types){
        if(type==='breeze' && hits.some(h=>h.type==='typhoon') && !compatibleWeather('typhoon',type,spec))continue;
        hits=hits.filter(h=>h.type!==type && compatibleWeather(h.type,type,spec));
        previous={type,index:start,end};
        hits.push(previous);
      }
    }
    if(ended)for(const id of inactive)ended.add(id);
    if(!hits.length)return null;
    const index=hits[0].index,end=hits.at(-1).end;
    return {...weatherStateForIds(hits.map(h=>h.type),spec),index,end,trigger:text.slice(index,end)};
  };
}

export function activeSceneWeather(weather,ended,spec){
  if(!weather||!ended.size)return weather||null;
  const ids=weatherTypeIds(weather,spec),active=ids.filter(id=>!ended.has(id));
  if(active.length===ids.length)return weather;
  if(!active.length)return null;
  const {index,end,trigger}=weather;
  return {...weatherStateForIds(active,spec),index,end,trigger};
}
