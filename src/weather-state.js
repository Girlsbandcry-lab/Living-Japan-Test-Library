import {builtinWeather,calendarWeather} from './gregorian-preset.js';

// LJ-WEATHER-SET · 同一场景的读句、条件、冲突检查与试算使用同一套天气编号。
const rain = ['rain','light_rain','steady_rain','heavy_rain','rainstorm'];
const sky = ['clear','cloudy','overcast',...rain,'snow','light_snow','heavy_snow','sleet'];
const wind = ['breeze','strong_wind'];
const phase = ['typhoon_approach','typhoon','post_typhoon'];
const families = [sky,wind,phase,['fog','dense_fog'],['dust','dust_storm']];
const groups = new Map(families.flatMap(group=>group.map(id=>[id,group])));
const clashes = [
  ['not_raining',...rain], ['clear','dense_fog'], ['clear','hail'], ['clear','typhoon'],
  ['breeze','typhoon'], ['dust',...rain,'sleet','hail'], ['dust_storm',...rain,'sleet','hail','breeze','dense_fog'], ['extreme_heat','frost','snow','light_snow','heavy_snow','sleet'], ['hail','not_raining']
];
const order = new Map(['typhoon','typhoon_approach','post_typhoon',...sky,'not_raining',
  'snow_cover','fog','dense_fog','dust','dust_storm','thunder','hail','frost','extreme_heat','damp_return',...wind].map((id,i)=>[id,i]));

export function weatherId(token,spec) {
  return calendarWeather(token,spec)?.id;
}

export function weatherTypeIds(weather,spec) {
  const primary=typeof weather==='string'?weather:weather?.type ?? weather?.id;
  if(!primary)return [];
  return [...new Set([primary,weather.wind,...(weather.companions || [])].map(t=>weatherId(t,spec)).filter(Boolean))];
}

export function matchesWeatherType(types,weather,spec) {
  const ids=weatherTypeIds(weather,spec);
  return types.some(t=>ids.includes(weatherId(t,spec)));
}

export function compatibleWeather(a,b,spec) {
  if(a===b)return true;
  // 作品自定的天象沿用原来的主项地位。没有约定的物候不推定能跟另一主项并列。
  if(!builtinWeather(a,spec) || !builtinWeather(b,spec))
    return [a,b].some(id=>wind.includes(id) && builtinWeather(id,spec));
  if(groups.has(a) && groups.get(a)===groups.get(b))return false;
  return !clashes.some(([one,...others])=>one===a && others.includes(b) || one===b && others.includes(a));
}

export function weatherStateForIds(values,spec) {
  const ids=[];
  for(const token of values){
    const id=weatherId(token,spec);
    if(!id || ids.includes(id))continue;
    if(ids.some(other=>!compatibleWeather(id,other,spec)))return;
    ids.push(id);
  }
  if(!ids.length)return;
  const priority=id=>builtinWeather(id,spec) ? order.get(id) : -1;
  ids.sort((a,b)=>priority(a)-priority(b));
  const type=ids.shift(), air=ids.find(id=>wind.includes(id) && builtinWeather(id,spec));
  const companions=ids.filter(id=>id!==air);
  return {type,...(air && {wind:air}),...(companions.length && {companions})};
}

export function weatherForGates(gates,spec,candidates=gates.flat(),current,excluded=[]) {
  const fits=w=>!matchesWeatherType(excluded,w,spec) && gates.every(types=>matchesWeatherType(types,w,spec));
  if(current?.type && weatherId(current.type,spec) && fits(current))return weatherStateForIds(weatherTypeIds(current,spec),spec);
  const pool=new Set(candidates.map(t=>weatherId(t,spec)).filter(id=>id && !matchesWeatherType(excluded,id,spec)));
  const ids=[...new Set([...weatherTypeIds(current,spec).filter(id=>pool.has(id)),...pool])];
  const single=ids.find(fits);
  if(single)return {type:single};
  if(gates.length<2)return;
  // 只有整条和本片两层，每层满足一项即可。
  for(let i=0;i<ids.length;i++)for(const b of ids.slice(i+1)){
    const pair=weatherStateForIds([ids[i],b],spec);
    if(pair && fits(pair))return pair;
  }
}
