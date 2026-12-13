import {esc} from './dom.js';

// LJ-R62-CONDITION-LABELS
const weatherTable = [
  ['clear','晴朗',37],['cloudy','阴天／多云',213],['rain','下雨',207],['light_rain','小雨',186],
  ['steady_rain','持续降雨',219],['heavy_rain','大雨／雷雨',257],['snow','降雪',192],
  ['light_snow','小雪',172],['heavy_snow','大雪',230],['snow_cover','积雪',202],
  ['typhoon_approach','台风前夕',16],['typhoon','台风天气',347],['post_typhoon','台风过后',158],
  ['strong_wind','强风',268],['not_raining','已经停雨',145],['breeze','微风',123],['rainstorm','暴雨',288],
];
export const weatherOptions = weatherTable.map(([value,label])=>({value,label}));
const byWeather=new Map(weatherTable.map(([id,name,hue])=>[id,{name,hue}]));
export function weatherHue(id,spec) {
  const hue=spec?.customWeathers?.find(item=>item.id===id)?.hue ?? byWeather.get(id)?.hue;
  if (Number.isInteger(hue) && hue>=0 && hue<360) return hue;
  return [...String(id)].reduce((h,c)=>(h*31+c.codePointAt(0))%360,0);
}
export function newWeatherHue(existing) {
  const used=new Set([...byWeather.values()].map(v=>v.hue).concat(existing));
  const choices=Array.from({length:360},(_,i)=>i).filter(i=>!used.has(i));
  const spaced=choices.filter(i=>[...used].every(j=>Math.min(Math.abs(i-j),360-Math.abs(i-j))>=10));
  const pool=spaced.length?spaced:choices;
  return pool[Math.floor(Math.random()*pool.length)] ?? Math.floor(Math.random()*360);
}
export function weatherBadge(id,label,spec=null) {
  return `<span class="lj-condition-tag lj-weather-tag" style="--lj-weather-hue:${weatherHue(id,spec)}">${esc(label)}</span>`;
}
const timeNames=/^(?:凌晨|清晨|上午|正午|午后|下午|傍晚|夜间|深夜|白天|日出|日落)/u;
export function conditionBadge(label,fragment={},spec=null) {
  const c=fragment.conditions || {}, text=String(label);
  for (const id of c.weatherTypes || []) {
    const name=spec?.customWeathers?.find(w=>w.id===id)?.name ?? byWeather.get(id)?.name ?? id;
    if (name===text) return weatherBadge(id,text,spec);
  }
  const first=text.split('、')[0];
  const matches=(list,key)=>list?.some(v=>(key?v[key]:v)===first);
  const isTime=/\d{1,2}:\d\d/u.test(text) || timeNames.test(first) ||
    matches(spec?.customPeriods,'name') || c.periodIds?.includes(first);
  const isDate=matches(spec?.months,'name') || matches(spec?.weekNames) ||
    /^(?:每月|第\d|周|星期|礼拜|(?:上|中|下)旬|提前\d|结束后\d|\d{1,2}[-/月日]|[春夏秋冬]$)/u.test(first);
  const kind=isTime?'time':isDate?'date':'';
  const icon=isTime?'⏱':isDate?'📅':'';
  const visible=isTime?text.replace(/(\d\d:\d\d)\s*至\s*(\d\d:\d\d)/gu,'$1–$2'):text;
  return `<span class="lj-condition-tag${kind?' lj-'+kind+'-tag':''}">${icon?'<span aria-hidden="true">'+icon+'</span> ':''}${esc(visible)}</span>`;
}
export function sliceShortName(title,fragment={}) {
  if(Object.hasOwn(fragment,'sliceLabel')) return String(fragment.sliceLabel ?? '').trim();
  const name=String(title ?? '').trim(), raw=fragment.title || name, c=fragment.conditions || {};
  const id=fragment.categoryId || '';
  if(c.months?.length && id.startsWith('tn.light.') &&
    ((c.weatherTypes?.length && /^\d{1,2}月.+·(?:晴朗|阴天多云|小雨与持续降雨|大雨与雷雨|台风天气|已经停雨|降雪|积雪)$/u.test(raw)) ||
      /^\d{1,2}月昼夜长短基准$/u.test(raw)))return '';
  if(id==='tn.weather.climate-baseline' && /^旬期气候与空气·/u.test(name) && c.months?.length)return '';
  if(c.startTime && c.endTime && name.replace(/\s/g,'').replace(/[–—~-]/u,'至')===c.startTime+'至'+c.endTime)return '';
  if(c.months?.length && c.monthParts?.length && id.startsWith('tn.'))return name.replace(/·\d{1,2}月[上中下]旬(?:—\d{1,2}月[上中下]旬)?$/u,'');
  return name;
}
