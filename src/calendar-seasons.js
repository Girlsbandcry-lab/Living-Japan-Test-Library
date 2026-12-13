import {calendarSeasonKey,seasonWords} from './realm-daylight.js';

// LJ-R79-NAMED-SEASONS: one local season list for reading, selecting and checking conditions.
const fourSeasons=Object.values(seasonWords).map(words=>words[1]);

export function calendarSeasons(spec){
  const names=spec?.cycleMode==='seasonal' ? spec.seasonNames ?? fourSeasons : spec?.months?.map(row=>row.season) || [];
  const seasons=new Map();
  for(const name of names){
    const id=calendarSeasonKey(name);
    if(id && !seasons.has(id))seasons.set(id,{id,name});
  }
  return [...seasons.values()];
}

export function calendarSeasonLabel(id,spec){
  const key=calendarSeasonKey(id);
  return calendarSeasons(spec).find(row=>row.id===key)?.name ||
    (Object.hasOwn(seasonWords,key)?seasonWords[key][1]:String(id ?? ''));
}

export function seasonConditionMonths(c,spec){
  if(!c.seasons?.length || !spec?.months?.length)return null;
  return spec.months.flatMap((row,i)=>c.seasons.includes(calendarSeasonKey(row.season)) &&
    (!c.months?.length || c.months.includes(i+1))?[i+1]:[]);
}
