// LJ-PILOT-GREGORIAN · 官方公历的签、读法与默认值。个人另设只存自己的改动。
const periods = [
  {id:'dawn',name:'清晨',startHour:5,at:'06:00',aliases:['一早']},
  {id:'morning',name:'上午',startHour:9,at:'09:30',aliases:[]},
  {id:'midday',name:'正午',startHour:12,at:'12:00',aliases:['中午']},
  {id:'afternoon',name:'下午',startHour:14,at:'15:00',aliases:['午后']},
  {id:'evening',name:'傍晚',startHour:17,at:'18:00',aliases:[]},
  {id:'night',name:'夜晚',startHour:19,at:'20:00',aliases:['晚上','晚间','夜里','夜间']},
  {id:'late_night',name:'深夜',startHour:22,at:'23:00',aliases:['半夜','半夜里','午夜']},
  {id:'predawn',name:'凌晨',startHour:0,at:'02:00',aliases:[]},
];
// “早上”是常用的 08:00 快捷读法，落在清晨时段内。
const shortcuts = [{name:'早上',at:'08:00',aliases:['早晨']}];
const weather = [
  ['clear','晴朗',37,'晴','晴天'],
  ['cloudy','多云',213,'多雲','晴间多云'],
  ['overcast','阴天',226,'阴','陰','陰天','阴沉'],
  ['rain','下雨',207,'降雨','阵雨','雨天','冻雨'],
  ['light_rain','小雨',186,'细雨','毛毛雨'],
  ['steady_rain','持续降雨',219,'连绵降雨'],
  ['heavy_rain','大雨／雷雨',257,'大雨','雷雨','强降雨'],
  ['rainstorm','暴雨',288],
  ['thunder','雷电',266,'打雷','闪电','雷鳴'],
  ['hail','冰雹',191,'下冰雹'],
  ['sleet','雨夹雪',205,'雨夾雪','みぞれ'],
  ['snow','降雪',192,'下雪'],
  ['light_snow','小雪',172],
  ['heavy_snow','大雪',230,'暴雪','风雪'],
  ['snow_cover','积雪',202,'路面积雪'],
  ['frost','霜冻',184,'霜凍','结霜'],
  ['fog','雾',176,'薄雾','起雾','有雾','霧'],
  ['dense_fog','浓雾',217,'大雾','濃霧','大霧'],
  ['dust','沙尘／扬沙',33,'沙尘','扬沙','黄沙'],
  ['dust_storm','沙尘暴',24,'沙塵暴'],
  ['extreme_heat','极端高温',7,'極端高溫'],
  ['damp_return','返潮',164],
  ['breeze','微风',123,'轻风','微風','輕風'],
  ['strong_wind','强风',268,'大风'],
  ['typhoon_approach','台风前夕',16,'台风接近前夕','台风来临前'],
  ['typhoon','台风天气',347,'台风','台风过境'],
  ['post_typhoon','台风过后',158,'台风过境后','台風一過','台风一过'],
  ['not_raining','已经停雨',145,'雨停','雨刚停','雨后','停雨后'],
].map(([id,name,hue,...aliases])=>({id,name,hue,aliases}));

export const gregorianPreset = {
  realmId:'gregorian',name:'公历',cycleMode:'gregorian',clockMode:'24h',weekMode:'seven_day',
  timekeepingNote:'',periods,shortcuts,weather,
};
export const weatherLabels=Object.fromEntries(weather.map(({id,name})=>[id,name]));

// LJ-WEATHER-REALM · 公历预设和在原公历上加签的地区用内置表。另建历法即使采用公历月日，也有自己的天象。
const scopedSkies=new WeakMap();
const emptySky=Object.freeze({customWeathers:Object.freeze([])});
const gregorianById=new Map(weather.map(row=>[row.id,row]));
export function usesGregorianWeather(spec) {
  if(!spec)return true;
  const id=spec.realmId;
  if(spec.months?.length || (spec.cycleMode && spec.cycleMode!=='gregorian'))return false;
  return id==='gregorian' || (spec.cycleMode==='gregorian' && (!id || id.startsWith('@') && id.endsWith('/civil')));
}

// 随剧情与公历都可能没有月表。只给天气读空表，不改变日期和时刻的判法。
export function weatherCalendar(realm,spec=realm?.calendarSpec) {
  const id=realm?.realmId;
  if(!spec)return (realm?.calendarBase ?? realm?.workCalendarBase)==='free' || id && id!=='gregorian' ? emptySky : null;
  if(!id || spec.realmId || spec.months?.length || spec.cycleMode==='seasonal')return spec;
  let byRealm=scopedSkies.get(spec);
  if(!byRealm)scopedSkies.set(spec,byRealm=new Map());
  if(!byRealm.has(id))byRealm.set(id,{...spec,realmId:id});
  return byRealm.get(id);
}

export function builtinWeather(id,spec) {
  return usesGregorianWeather(spec) && !spec?.customWeathers?.some(row=>row.id===id) ? gregorianById.get(id) : undefined;
}

export function calendarWeather(token,spec) {
  if(!token)return;
  const local=spec?.customWeathers;
  return local?.find(row=>row.id===token) || builtinWeather(token,spec) ||
    local?.find(row=>row.name===token) || local?.find(row=>row.aliases?.includes(token));
}

// 天象与内置天气同名时仍各用原编号和匹配词。
export function calendarWeatherLabels(spec,defaults=weatherLabels) {
  const labels=new Map(usesGregorianWeather(spec)?Object.entries(weatherLabels).map(([id,name])=>[id,defaults?.[id] || name]):[]);
  if(!spec?.customWeathers?.length)return labels;
  const local=new Map(spec.customWeathers.map(w=>[w.id,w.name]));
  const builtin=new Set([...labels].filter(([id])=>!local.has(id)).map(([,name])=>name));
  const clashes=new Set([...local.values()].filter(name=>builtin.has(name)));
  for(const [id,name] of local)labels.set(id,name);
  for(const [id,name] of labels)if(clashes.has(name))labels.set(id,name+(local.has(id)?' · 本历':' · 内置'));
  return labels;
}
export const isGregorianCalendar=spec=>!spec || spec.cycleMode===gregorianPreset.cycleMode;

export function usesDefaultGregorianPeriods(realmId,spec) {
  if(realmId===gregorianPreset.realmId)return true;
  return !!realmId?.startsWith('@') && realmId.endsWith('/civil') &&
    spec?.cycleMode===gregorianPreset.cycleMode && spec.clockMode===gregorianPreset.clockMode && spec.weekMode===gregorianPreset.weekMode;
}

// 另名公历铺出的签有自己的编号和起止。只认成套的签名，不替未填的钟点补值。
export function authoredGregorianPeriods(spec) {
  if(spec?.cycleMode!==gregorianPreset.cycleMode || !spec.customPeriods?.length)return [];
  const rows=periods.map(tag=>spec.customPeriods.find(p=>p.name===tag.name));
  return rows.every(Boolean)?rows:[];
}

export function gregorianPeriodAt(minutes) {
  if(!Number.isFinite(minutes))return null;
  const value=((minutes%1440)+1440)%1440;
  return periods.findLast(p=>p.startHour>0 && value>=p.startHour*60) || periods.at(-1);
}
