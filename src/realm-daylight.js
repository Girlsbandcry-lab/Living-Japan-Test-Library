import {calendarMonthDays} from './material-calendar-axis.js';

export const seasonWords = {spring:['春','春季','春天'],summer:['夏','夏季','夏天'],autumn:['秋','秋季','秋天'],winter:['冬','冬季','冬天']};
const seasonMonths = new Map([['spring',4],['summer',7],['autumn',10],['winter',1]]);
const keys = new Map(Object.entries(seasonWords).flatMap(([key,words]) => words.map(word=>[word,key])));
keys.set('fall','autumn');

export function calendarSeasonKey(name) {
  const word = String(name || '').toLowerCase();
  return keys.get(word) || word;
}

// LJ-R79-DAYLIGHT: resolve local rules before projecting dates onto the ordinary solar table.
export function daylightFor(state) {
  const spec=state?.calendarSpec, rules=state?.daylightRules;
  const base={profile:state?.daylightProfile || spec?.daylightProfile || 'normal'};
  if (!rules?.length) return base;
  const date=state.daylightDate || state.date;
  const season=calendarSeasonKey(date?.season);
  const choose=month=>{
    const row=spec?.months?.[month-1];
    const id=row?.id ?? (month && !spec?.months?.length ? String(month) : null);
    const key=row ? calendarSeasonKey(row.season) : month
      ? ['winter','spring','summer','autumn'][Math.floor(month%12/3)] : season;
    const rule=rules.find(r=>r.monthIds?.includes(id) || r.seasons?.includes(key));
    if (!rule) return base;
    return rule.profile==='fixed' ? {profile:'fixed',sunrise:rule.sunrise,sunset:rule.sunset} : {profile:rule.profile};
  };
  if (date?.month) return choose(date.month);
  const candidates=date?.months?.length ? date.months :
    season && spec?.months?.flatMap((row,i)=>calendarSeasonKey(row.season)===season ? [i+1] : []);
  if (!candidates?.length) return choose(null);
  const first=choose(candidates[0]);
  for (const month of candidates.slice(1)) {
    const next=choose(month);
    if (next.profile!==first.profile || next.sunrise!==first.sunrise || next.sunset!==first.sunset) return {profile:'unknown'};
  }
  return first;
}

export function daylightLabel(state){
  const light=daylightFor(state);
  if(light.profile==='fixed')return '日出 '+light.sunrise+' · '+(light.sunset<light.sunrise?'次日':'')+'日落 '+light.sunset;
  if(light.profile==='unknown')return '各月日照不同，待确定月份';
  return {sunless:'永夜',endless_day:'永昼',reversed_season:'反季日照'}[light.profile] || '';
}

const wrap=minute=>(minute+1440)%1440;
const hhmm=minute=>String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
const read=value=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? Number(value.slice(0,2))*60+Number(value.slice(3)) : NaN;

export function fixedDaylightPeriods(rule) {
  if (rule?.profile!=='fixed') return null;
  const rise=read(rule.sunrise), set=read(rule.sunset);
  const day=wrap(set-rise), night=1440-day;
  if (!day) return null;
  // Follow the light cycle, even when noon falls across midnight. Empty spans stay empty.
  const twilight=Math.min(30,Math.floor(night/24));
  const dawn=wrap(rise-twilight), morning=wrap(rise+Math.min(60,Math.floor(day/12)));
  const noon=wrap(rise+Math.floor(day*5/12)), afternoon=wrap(rise+Math.ceil(day*2/3));
  const evening=wrap(set-Math.min(90,Math.floor(day/8))), nightfall=wrap(set+twilight);
  const late=wrap(set+Math.floor(night*3/8)), predawn=wrap(set+Math.ceil(night/2));
  return {
    predawn:[predawn,dawn],dawn:[dawn,morning],morning:[morning,noon],
    midday:[noon,afternoon],afternoon:[afternoon,evening],pre_sunset:[evening,set],
    twilight:[set,nightfall],early_night:[nightfall,late],late_night:[late,predawn],
    daylight:[rise,set],evening:[evening,nightfall],night:[set,rise]
  };
}

export function fixedDaylightAnchors(rule) {
  const periods=fixedDaylightPeriods(rule);
  return periods ? {dawn:hhmm(periods.dawn[0]),sunrise:rule.sunrise,sunset:rule.sunset,nightfall:hhmm(periods.twilight[1])} : null;
}

export function fixedSolarPhase(periods,minutes) {
  if (!periods || !Number.isFinite(minutes)) return null;
  return ['predawn','dawn','morning','midday','afternoon','pre_sunset','twilight','early_night','late_night'].find(key=>{
    const [start,end]=periods[key];
    return start<=end ? minutes>=start && minutes<end : minutes>=start || minutes<end;
  });
}

export function fixedDaylightPhase(profile) {
  if (profile === 'sunless') return 'late_night';
  if (profile === 'endless_day') return 'midday';
  return null;
}

// Only sunrise/sunset lookups use this projection. Story dates and festivals keep their own month.
export function daylightCalendarDate(date,spec,profile) {
  if (!date || !spec?.months?.length && spec?.cycleMode !== 'seasonal' && profile !== 'reversed_season') return date;
  let month = date.month, day = date.day;
  if (spec?.months?.length || spec?.cycleMode==='seasonal') {
    const row = spec.months?.[month - 1];
    const season = calendarSeasonKey(row?.season || date.season);
    month = seasonMonths.get(season) || (row ? 1 + Math.floor((month-1)*12/spec.months.length) : null);
    if (row && day != null) day = Math.min(28,Math.ceil(day*28/row.days));
  }
  if (!month) return null;
  if (profile === 'reversed_season') month = (month + 5) % 12 + 1;
  if (day != null) day = Math.min(day,calendarMonthDays(date.year,month));
  return {...date,month,day};
}
