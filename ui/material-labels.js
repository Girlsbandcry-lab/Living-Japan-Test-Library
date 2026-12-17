import {esc} from './dom.js';
import {calendarWeather,calendarWeatherLabels,gregorianPreset} from '../src/gregorian-preset.js';

// LJ-R62-CONDITION-LABELS
export const weatherOptions=gregorianPreset.weather.map(({id:value,name:label})=>({value,label}));
const byWeather=new Map(gregorianPreset.weather.map(row=>[row.id,row]));
export function weatherHue(id,spec) {
  const hue=calendarWeather(id,spec)?.hue;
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
const timeNames=new RegExp('^(?:'+gregorianPreset.periods.map(row=>row.name).join('|')+'|午后|晚上|夜间|白天|日出|日落)','u');
export function conditionBadge(label,fragment={},spec=null) {
  const c=fragment.conditions || {}, text=String(label);
  if(c.weatherTypes?.length || c.excludedWeatherTypes?.length) {
    const labels=calendarWeatherLabels(spec);
    for(const id of c.weatherTypes || [])if((labels.get(id) || id)===text)return weatherBadge(id,text,spec);
    for(const id of c.excludedWeatherTypes || [])if('排除'+(labels.get(id) || id)===text)return weatherBadge(id,text,spec);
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
  return String(title ?? '').trim();
}
