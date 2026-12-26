import { compactSourceId } from './material-identifiers.js';
import { japaneseSolarTermDay } from './japan-solar-terms.js';
import {gregorianPreset,isGregorianCalendar,builtinWeather} from './gregorian-preset.js';
import {scopeNumberQuery,personalScopeNumber,scopeNumbers} from './scope-numbers.js';
import {materialRegionCalendar} from './world-calendar.js';
import {daylightCalendarDate,daylightFor,fixedDaylightPeriods,fixedDaylightPhase} from './realm-daylight.js';
import {calendarDateAt, calendarDayNumber, calendarMonthDays, calendarMonthPart, calendarPartRange, calendarWeekday, calendarWeekLength, storyCalendarMonths} from './material-calendar-axis.js';
import { activeConditionRow, calendarWeekChoices, clock, evaluateConditionWindow, localDayPeriods, normalizeWeekdays, weekdayMatches, WEEKDAY_ORDER } from './material-conditions.js';
import {parseCalendarNumberToken} from './story-calendar-tokens.js';
import {isEnvironmentBase} from './environment-material-subjects.js';
import { BUILTIN_MATERIAL_CATEGORIES, MATERIAL_REGIONS } from './material-catalog.js';
// LJ-MATERIAL-LEAVES: retain author folders and translate both legacy headers and unified pure-text return drafts
// directly into structured `conditions` (`MM-DD` & season/text-aware buffered `HH:MM`) whenever contiguous.
const layers = { '天气与环境':'TN', '天气与四季':'TN', '天气与自然':'TN', '节庆与活动':'EV', '街区与户外':'EX', '场馆与店铺':'IN' };
const folderRegionAliases = new Map([
  ...MATERIAL_REGIONS.flatMap(region => [region.id, region.name, ...(region.searchAliases || [])].map(name => [name, region.id])),
  ['关东', 'kanto'], ['关东地方', 'kanto'], ['南关东', 'metro'], ['东京圈', 'metro'],
  ['北海道地方', 'hokkaido'], ['东北地方', 'tohoku'], ['北陆信越', 'hokuriku'],
  ['东海地方', 'tokai'], ['关西', 'kinki'], ['近畿地方', 'kinki'],
  ['四国地方', 'shikoku'], ['九州北部', 'kyushu-n'], ['南九州', 'kyushu-s'],
  ['冲绳县', 'okinawa'], ['全国', 'jp'], ['日本全国', 'jp'],
]);
const sortedLayerEntries = Object.entries(layers).sort((a, b) => b[0].length - a[0].length);
function parseFolderDirective(segment, aliases) {
  const s = String(segment || '').trim();
  function folderId(word){
    const token=scopeNumberQuery(word);
    if((token || word.startsWith('area-group:')) && !aliases.get(token || word))
      throw Error('地区组合未匹配，请核对原编号 '+word+'。');
    return aliases.get(token || word);
  }
  if (!s) return { layer: null, regionId: null, directive: false };
  if (Object.hasOwn(layers, s)) return { layer: layers[s], regionId: null, directive: true };
  for (const [label, code] of sortedLayerEntries) {
    if (s.endsWith(label)) {
      const prefix = s.slice(0, -label.length).replace(/[_·・\-\s]+$/u, '').trim();
      if (folderId(prefix)) return { layer: code, regionId: folderId(prefix), directive: true };
    }
    if (s.startsWith(label)) {
      const suffix = s.slice(label.length).replace(/^[_·・\-\s]+/u, '').trim();
      if (folderId(suffix)) return { layer: code, regionId: folderId(suffix), directive: true };
    }
  }
  if (folderId(s)) return { layer: null, regionId: folderId(s), directive: false };
  return { layer: null, regionId: null, directive: false };
}
const builtinTnTopById = new Map(BUILTIN_MATERIAL_CATEGORIES.filter(c => c.layer === 'TN' && !c.parentId).map(c => [c.id, c.name]));
const builtinTnTopNames = new Set(builtinTnTopById.values());
const builtinTnSubfolderByLeaf = (() => {
  const byId = new Map(BUILTIN_MATERIAL_CATEGORIES.filter(c => c.layer === 'TN').map(c => [c.id, c]));
  const map = new Map([
    ['月光与星辰', '天光与昼夜'],
    ['午夜至三点', '天光与昼夜'], ['三点至六点', '天光与昼夜'], ['六点至九点', '天光与昼夜'], ['九点至正午', '天光与昼夜'],
    ['正午至十五点', '天光与昼夜'], ['十五点至十八点', '天光与昼夜'], ['十八点至二十一点', '天光与昼夜'], ['二十一点至午夜', '天光与昼夜'],
    ['旬期气候与空气基准', '天气与空气'], ['旬期气候与空气', '天气与空气'],
  ]);
  for (const c of byId.values()) {
    if (!c.parentId || c.environmentKind==='folder') continue;
    let cur = c;
    while (cur?.parentId && byId.has(cur.parentId)) cur = byId.get(cur.parentId);
    if (cur && builtinTnTopById.has(cur.id)) map.set(c.name, builtinTnTopById.get(cur.id));
  }
  return map;
})();
const weatherLabels=new Map(gregorianPreset.weather.flatMap(({id,name,aliases})=>
  [name,...aliases].map(word=>[word.replaceAll('／','/'),id])));

const TIER1_NATIONWIDE_CALENDAR_TITLES = new Set([
  '正月三贺日','元日','七草之节句','成人式','节分','建国纪念之日','情人节',
  '天皇诞生日（平成版）','天皇诞生日（令和版）','女儿节','白色情人节','春分之日',
  '愚人节','昭和之日','黄金周','宪法纪念日','绿之日','端午节句','儿童之日',
  '母亲节','父亲节','七夕','海之日','山之日','盂兰盆','重阳菊之节句',
  '敬老日','秋分之日','体育之日','万圣节','文化之日','勤劳感谢日',
  '冬至','平安夜','圣诞节','大晦日',
]);

function parseKeywordList(raw) {
  if (!raw) return [];
  const out = [], seen = new Set();
  for (const part of String(raw).split(/[,，、\r\n]+/u)) {
    const w = part.trim();
    if (!w || /^(?:无|無|不限|暂无|暫無)$/.test(w) || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
  }
  return out;
}

export function inferMaterialRegionFromVenue(raw) {
  const rg = String(raw || '').trim();
  if (free(rg)) return '@any';
  const exact = folderRegionAliases.get(rg);
  if (exact) return exact;
  if (/(?:东北太平洋沿岸及各地|山梨[・·、]静冈富士山|广岛尾道至爱媛今治|大阪市中央体育馆|福冈国际中心等会场|濑户内海直岛等诸岛)/u.test(rg)) return '@any';
  if (rg.includes('千叶') && rg.includes('茨城')) return 'kanto';
  if (/(?:北海道|札幌|函馆|小樽|旭川|富良野|纹别|网走)/u.test(rg)) return 'hokkaido';
  if (/(?:青森|弘前|八户|岩手|盛冈|宫城|仙台|秋田|横手|大曲|男鹿|山形|藏王|福岛)/u.test(rg)) return 'tohoku';
  if (/(?:东京都|东京|横滨|神奈川|镰仓|川崎|湘南|平冢|千叶|幕张|成田|船桥|木更津|埼玉|川越|秩父|鹫宫)/u.test(rg)) return 'metro';
  if (/(?:茨城|常陆|土浦|大洗|栃木|足利|益子|群马|山梨|富士河口湖|长野|诹访)/u.test(rg)) return 'kanto';
  if (/(?:新潟|长冈|汤泽|十日町|富山|立山|石川|金泽|福井)/u.test(rg)) return 'hokuriku';
  if (/(?:岐阜|高山|郡上|静冈|热海|河津|伊东|爱知|名古屋|犬山|三重|伊势神宫|铃鹿|桑名)/u.test(rg)) return 'tokai';
  if (/(?:滋贺|大津|彦根|琵琶湖|京都|大阪|兵库|神户|西宫|姬路|奈良|东大寺|春日大社|和歌山|高野山|那智胜浦)/u.test(rg)) return 'kinki';
  if (/(?:鸟取|岛根|出云|冈山|广岛|宫岛|严岛)/u.test(rg)) return 'chugoku';
  if (/(?:德岛|香川|高松|爱媛|四国中央|新居滨|高知|四国四县)/u.test(rg)) return 'shikoku';
  if (/(?:山口|福冈|博多|北九州|佐贺|唐津|有田|呼子|长崎|熊本|阿苏|大分)/u.test(rg)) return 'kyushu-n';
  if (/(?:宫崎|鹿儿岛|奄美)/u.test(rg)) return 'kyushu-s';
  if (/(?:冲绳|那霸)/u.test(rg)) return 'okinawa';
  return null;
}

function isEventOccasionDescriptor(raw) {
  const s = String(raw || '').replace(/[（(][^）)]*[）)]/gu, '').trim();
  if (!s) return false;
  return /^(?:周末|周[一二三四五六日天]|每周六日|工作日|上学日|祭礼举办日|每月固定缘日|每月兴行期|每月戌日|每月第1及第3个周日为主|全年周末重赏赛日|全年指定花火举办日|流星雨期及观星会举办日|寒暑假期及黄金周|出行及大型活动前|动工吉日|上梁吉日|新碟发售期及周末|发片宣传期及周末|大型公演及巡演日|演出散场夜|大型演出及千秋乐当日|成员毕业公演日|演唱会及展会举办日|展会举办期|周末展会期|列车退役运行日|限定新品发售日|限定鞋款发售日|热门一番赏发售日|国际大赛及重要比赛夜|重大国际球赛决胜夜|大型赛事夺冠后|头衔战对局日|新机种导入日晨间|学期内指定日|定期考査前一周及考期|学期末及研究发表后|学会举办期|工作日展会期|成人式前后及毕业纪念节点|满20岁生日当日及前后|头牌公关或牛郎生日前后|角色生日前后|店员生日活动夜|推偶像生日前后|推角色或偶像生日当日及前后|市政纪念节点|新线新站开业日|震灾纪念日|选举公示期间)(?:.*)?$/u.test(s)
    || /^(?:周末|周五周六|平日夜间|工作日|上学日)(?:及|或|放课后|夜间|前夜|指定日).*$/u.test(s);
}
const numeral = s => ({一:1,二:2,两:2,三:3,四:4,五:5,七:7,十:10,十四:14,十五:15}[s] ?? Number(s));
const free = value => !value || /^(?:无|不限|全年|全年适用|全年每日|全天|全日|全时段|全天适用|无要求|无特定限制)$/.test(value.trim());

const pad2 = n => String(n).padStart(2, '0');
const fmtClock = minutes => {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
};
const round15 = minutes => Math.round(minutes / 15) * 15;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Monthly Tokyo/Japan solar baseline in minutes [dawn, sunrise, sunset, nightfall]
const MONTHLY_SOLAR = {
  1:  [380, 410, 1005, 1035],
  2:  [365, 395, 1045, 1075],
  3:  [325, 355, 1070, 1100],
  4:  [280, 310, 1095, 1125],
  5:  [245, 275, 1120, 1155],
  6:  [230, 265, 1140, 1175],
  7:  [245, 280, 1135, 1170],
  8:  [270, 300, 1110, 1140],
  9:  [300, 325, 1065, 1095],
  10: [325, 350, 1025, 1055],
  11: [350, 380,  995, 1025],
  12: [375, 405,  990, 1020],
};

function expandMonthSpan(m1, m2, length=12) {
  const out = [];
  let cur = m1;
  for (let guard = 0; guard < length; guard++) {
    out.push(cur);
    if (cur === m2) break;
    cur = cur === length ? 1 : cur + 1;
  }
  return out;
}

function activeMonthsFor({ months, startDate, endDate, calendar }) {
  if (months?.length) return months;
  if (startDate && endDate) {
    const m1 = Number(startDate.slice(0, 2)), m2 = Number(endDate.slice(0, 2));
    if (m1 >= 1 && m1 <= 12 && m2 >= 1 && m2 <= 12) return expandMonthSpan(m1, m2);
  }
  if (calendar?.start?.month) {
    const set = new Set();
    for (const span of [calendar, ...(calendar.additionalDates || [])]) {
      const m1 = span.start?.month, m2 = (span.end || span.start)?.month;
      if (m1 && m2) for (const m of expandMonthSpan(m1, m2)) set.add(m);
    }
    if (set.size) return [...set];
  }
  return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
}

function solarEnvelope(months) {
  const valid = (months?.length ? months : [1,2,3,4,5,6,7,8,9,10,11,12]).filter(m => MONTHLY_SOLAR[m]);
  // For all-year slices (>=10 months), use equinox-centered baseline so summer/winter solstice extremes don't over-stretch both ends simultaneously
  if (valid.length >= 10) {
    return { allYear: true, minDawn: 285, minSunrise: 360, maxSunrise: 360, minSunset: 1080, maxSunset: 1080, maxNightfall: 1140 };
  }
  const list = valid.map(m => MONTHLY_SOLAR[m]);
  return {
    allYear: false,
    minDawn: Math.min(...list.map(x => x[0])),
    minSunrise: Math.min(...list.map(x => x[1])),
    maxSunrise: Math.max(...list.map(x => x[1])),
    minSunset: Math.min(...list.map(x => x[2])),
    maxSunset: Math.max(...list.map(x => x[2])),
    maxNightfall: Math.max(...list.map(x => x[3])),
  };
}

function shortKey(text) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text.normalize('NFC'))) hash = BigInt.asUintN(64,(hash ^ BigInt(byte))*0x100000001b3n);
  return hash.toString(36);
}
// LJ-EV-ORDINAL-OFFSET: the relative date is part of the event, independent of preview days.
export function ordinalDatePoint(month,text,spec) {
  const match=/^(?:第([一二三四五六七八九十百千\d]+)个?|最后一?个?)(.+)$/u.exec(text);
  if (!match) return null;
  const choices=calendarWeekChoices(spec);
  const ordinal=match[1]?parseCalendarNumberToken(match[1]):-1;
  const days=calendarMonthDays(2000,month,spec);
  if (!days || !choices.length || !(ordinal===-1 || ordinal>0 && ordinal<=Math.ceil(days/choices.length))) return null;
  const name=spec?.weekMode==='custom_cycle'?match[2]:match[2].replace(/^星期|^礼拜/u,'周').replace(/^周天/u,'周日');
  const target=choices.sort((a,b)=>b[1].length-a[1].length).find(([,label])=>name.startsWith(label));
  if (!target) return null;
  const result={month,weekday:target[0],ordinal};
  const suffix=name.slice(target[1].length).trim();
  if (!suffix) return result;
  const shift=/^(?:([前后])(?:([零〇一二两三四五六七八九十百千\d]+)[日天]|日)|([+-])(\d+)[日天]?)$/u.exec(suffix);
  if (!shift) return null;
  const count=parseCalendarNumberToken((shift[2] || shift[4] || '1').replace('两','二'));
  if (!Number.isSafeInteger(count)) return null;
  if (count) result.offsetDays=shift[1]==='前' || shift[3]==='-'?-count:count;
  return result;
}
export const ordinalOffsetText=days=>days?(days<0?'前':'后')+Math.abs(days)+'天':'';

function point(text,last,allowMonthOnly=false,spec) {
  const weekday=/^(\d+)月((?:第|最后).+)$/u.exec(text);
  if(weekday) return ordinalDatePoint(+weekday[1],weekday[2],spec);
  const fixed=/^(\d+)月(?:(\d+)[日号]|([上中下])旬)$/.exec(text);
  if(fixed){
    const month=+fixed[1];
    if(fixed[2])return {month,day:+fixed[2]};
    const part='上中下'.indexOf(fixed[3]);
    const range=calendarPartRange(part,2000,month,spec);
    return range ? {month,day:last ? (part===2?-1:range[1]) : range[0]} : null;
  }
  if(allowMonthOnly){
    const m=/^(\d+)月(?:份)?$/.exec(text);
    if(m)return {month:+m[1],day:last?-1:1};
  }
  return null;
}
function asDate(p,year,spec) {
  if (!p) return null;
  const last = calendarMonthDays(year,p.month,spec);
  let day = p.day === -1 ? last : p.day;
  if (p.ordinal) {
    const length = calendarWeekLength(spec);
    if (!length || !Number.isInteger(p.weekday) || p.weekday<0 || p.weekday>=length || !(p.ordinal===-1 || Number.isInteger(p.ordinal) && p.ordinal>0)) return null;
    const anchor = p.ordinal===-1 ? last : 1;
    const weekday = calendarWeekday({year,month:p.month,day:anchor},spec);
    if (weekday===null) return null;
    day = p.ordinal===-1 ? last-(weekday-p.weekday+length)%length : 1+(p.weekday-weekday+length)%length+(p.ordinal-1)*length;
  }
  const number=calendarDayNumber({year,month:p.month,day},spec);
  if (number===null || p.offsetDays===undefined) return number;
  return p.ordinal && Number.isSafeInteger(p.offsetDays) ? number+p.offsetDays : null;
}
export function calendarWindowState(conditions,state) {
  if (!state?.calendarSpec || !state.date?.day || !conditions?.startTime || !conditions.endTime ||
      !(conditions.startTime>conditions.endTime || Number.isInteger(state.clockEndpoint?.periodStart))) return state;
  const previous=evaluateConditionWindow({startTime:conditions.startTime,endTime:conditions.endTime},state);
  const date=previous.attributedDate;
  if (!date || date.month===state.date.month && date.day===state.date.day && date.year===(state.date.year??null)) return state;
  return {...state,...(state.daylightRules?.length && {daylightDate:state.daylightDate || state.date}),
    date:{...state.date,...previous.attributedDate,monthPart:calendarMonthPart(previous.attributedDate,state.calendarSpec),
    ...(state.calendarSpec.months?.length && {season:state.calendarSpec.months[date.month-1]?.season}),
    weekdays:undefined,weekday:previous.attributedWeekday},weekday:previous.attributedWeekday,effectiveWeekday:previous.attributedWeekday};
}

function timeMatches(calendar,state,segments) {
  const part=calendar.dayPart, windows=calendar.timeWindows;
  if(!part&&!windows?.length)return true;
  const light=daylightFor(state), {profile}=light;
  if (profile==='unknown') return false;
  const phase=fixedDaylightPhase(profile);
  const fixed=fixedDaylightPeriods(light);
  const date=!phase && !fixed && daylightCalendarDate(state.daylightDate || state.date,state.calendarSpec,profile);
  const stamp=state.clockEndpoint;
  if (!phase && (!stamp || !fixed && !date?.month)) return false;
  const minutes=phase ? (phase==='midday'?720:1410) : stamp.minutes??(stamp.hour*60+stamp.minute);
  if(!Number.isFinite(minutes))return false;
  let periods=fixed;
  if (!periods) {
    const effectiveDay=date?.day ?? ([5,15,25][date?.monthPart] || 15);
    const segment=date && segments?.find(s=>Number(s.month)===date.month&&(s.dayStart==null||effectiveDay>=Number(s.dayStart))&&(s.dayEnd==null||effectiveDay<=Number(s.dayEnd)));
    const solar = state.calendarSpec && MONTHLY_SOLAR[date?.month];
    const anchors=phase ? {dawn:'05:00',sunrise:'06:00',sunset:'18:00',nightfall:'19:00'} : segment?.anchors ||
      (solar && {dawn:fmtClock(solar[0]),sunrise:fmtClock(solar[1]),sunset:fmtClock(solar[2]),nightfall:fmtClock(solar[3])});
    if(!anchors?.sunrise||!anchors?.sunset)return false;
    const value=s=>{const [h,m]=s.split(':').map(Number);return h*60+m;};
    periods=windows?.length ? localDayPeriods(anchors) : {daylight:[value(anchors.sunrise),value(anchors.sunset)]};
    if(!periods)return false;
  }
  const ranges=(windows || []).map(({from,to})=>{
    const start=periods?.[from]?.[0],end=periods?.[to]?.[1];
    if (fixed && start===end && (from===to || periods[from]?.[1]===start && periods[to]?.[0]===end)) return [];
    return [start,end];
  })
    .filter(([start,end])=>Number.isFinite(start) && Number.isFinite(end));
  const [sunrise,sunset]=periods.daylight;
  const inside=(minute,start,end)=>start<end ? minute>=start && minute<end : minute>=start || minute<end;
  const active=minute=>{
    if (windows?.length && !ranges.some(([start,end])=>inside(minute,start,end))) return false;
    const day=inside(minute,sunrise,sunset);
    return !part || (part==='day' ? day : part==='night' && !day);
  };
  if (phase || !Number.isInteger(stamp?.periodStart) || !Number.isInteger(stamp?.periodEnd)) return active(minutes);
  // A named watch can straddle sunrise, sunset or a material window boundary.
  return [stamp.periodStart,0,sunrise,sunset,...ranges.flat()].some(minute=>minute<1440 &&
    inside(minute,stamp.periodStart,stamp.periodEnd+1) && active(minute));
}
// LJ-026: known historical holiday variants only apply in their calendar era.
export function materialCalendarPhase(calendar,state={},segments=[],title='',allowAdvanceNotice=false,includeOccurrence=false) {
  const knownYear = state.date?.year;
  const spec = state.calendarSpec;
  // LJ-PILOT-CIVIL-DATES · 另设公历时段或天象不会改变节气推日和适用年份。
  const civil=isGregorianCalendar(spec);
  if (civil && knownYear != null && /^天皇诞生日(?:一般参贺)?\s*[（(]平成版[）)]$/.test(title) && (knownYear < 1989 || knownYear > 2018)) return null;
  if (civil && knownYear != null && /^天皇诞生日(?:一般参贺)?\s*[（(]令和版[）)]$/.test(title) && knownYear < 2020) return null;
  if(!calendar)return null;
  if(calendar.japanSolarTerm && !civil) return null;
  if(calendar.japanSolarTerm) {
    const day=japaneseSolarTermDay(calendar.start?.month,knownYear);
    if(day) {
      const point={month:calendar.start.month,day};
      calendar={...calendar,start:point,end:point,additionalDates:[]};
    }
  }
  if (spec && calendar.start && !Number.isInteger(state.date?.month)) {
    if ((calendar.dayPart || calendar.timeWindows?.length) && daylightFor(state).profile==='unknown') return null;
    for (const month of storyCalendarMonths(state.date,spec)) {
      const phase=materialCalendarPhase(calendar,{...state,date:{...state.date,month}},segments,title,allowAdvanceNotice,includeOccurrence);
      if (phase) return phase;
    }
    return null;
  }
  const atScheduledTime = timeMatches(calendar,state,segments);
  if(!atScheduledTime && !(allowAdvanceNotice && calendar.event && calendar.leadDays && state.date?.day))return null;
  if(!calendar.start)return {label:'',prefix:''};
  const date=state.date;
  if(!date?.month)return null;
  const year=date.year??2000;
  if(date.day){
    const today=asDate({month:date.month,day:date.day},year,spec);
    if(today===null)return null;
    const spans=[calendar, ...(calendar.additionalDates || [])];
    let best;
    for (const span of spans) {
      const endpoint=span.end||span.start;
      if(!date.year&&(span.start.ordinal||endpoint.ordinal))continue;
      for (const eventYear of [year,year-1,year+1]) {
        const start=asDate(span.start,eventYear,spec);
        let end=asDate(endpoint,eventYear,spec);
        if(start===null||end===null)continue;
        if(end<start)end=asDate(endpoint,eventYear+1,spec);
        if(end===null||today<start-(calendar.leadDays||0)||today>end+(calendar.tailDays||0))continue;
        const distance=Math.max(start-today,today-end,0);
        if (!best || distance<best.distance) best={start,end,distance,span};
      }
    }
    if (!best) return null;
    const {start,end}=best, stage=today<start?'before':today>end?'after':'during';
    if (!atScheduledTime && stage !== 'before') return null;
    const startDay = calendarDateAt(start,spec);
    const notice = stage === 'before' ? { ...(allowAdvanceNotice ? {daysUntil:start-today} : {}),
      startLabel:(spec?.months?.[startDay.month-1]?.name || startDay.month+'月')+startDay.day+'日' } : {};
    const label={before:'节前准备',during:'活动期间',after:'节后回顾'}[stage];
    const paragraphs=calendar.phaseParagraphs?.[stage];
    const occurrence = includeOccurrence ? {startOffset:start-today,endOffset:end-today} : {};
    const matchedSpan=best.span.start.offsetDays || best.span.end?.offsetDays
      ? {start:startDay,end:calendarDateAt(end,spec)} : {start:best.span.start,end:best.span.end};
    return {...notice,...occurrence,matchedSpan,label:calendar.event?label:'',stage:calendar.event?stage:null,...(Array.isArray(paragraphs)?{paragraphs}:{})};
  }
  const hasPart=Number.isInteger(date.monthPart)&&date.monthPart>=0&&date.monthPart<=2;
  const range = calendarPartRange(date.monthPart,year,date.month,spec);
  if (!range || range[0]>range[1]) return null;
  const winFirst=asDate({month:date.month,day:range[0]},year,spec);
  const winLast=asDate({month:date.month,day:range[1]},year,spec);
  if(winFirst===null||winLast===null)return null;
  const spans=[calendar, ...(calendar.additionalDates || [])];
  for (const span of spans) {
    const endpoint=span.end||span.start;
    if(span.start.ordinal||endpoint.ordinal)continue;
    for (const eventYear of [year,year-1,year+1]) {
      const start=asDate(span.start,eventYear,spec);
      let end=asDate(endpoint,eventYear,spec);
      if(start===null||end===null)continue;
      if(end<start)end=asDate(endpoint,eventYear+1,spec);
      if(end===null || start===end)continue;
      if(calendar.event) {
        if(winFirst>=start && winLast<=end)return {label:'活动期间',stage:'during',matchedSpan:{start:span.start,end:span.end}};
        continue;
      }
      const matched=(hasPart || spec)?(winFirst<=end&&winLast>=start):(winFirst>=start&&winLast<=end);
      if(matched)return {label:'',stage:null,matchedSpan:{start:span.start,end:span.end}};
    }
  }
  return null;
}
// LJ-R63-TRANSITION: only the slice clock can blend, never the subject gate or weather.
export function evaluateMaterialWindow(fragment,state={},options={}) {
  const {calendarSegments=[],transitionMinutes=fragment.transitionMinutes,allowPartialDate=true}=options;
  const strict={allowPartialDate};
  if(fragment.subjectCalendar && !materialCalendarPhase(fragment.subjectCalendar,
    calendarWindowState(fragment.subjectConditions,state),calendarSegments,fragment.title))
    return {matched:false,reason:'calendar_mismatch'};
  if(fragment.subjectConditions) {
    const gate=evaluateConditionWindow(fragment.subjectConditions,state,strict);
    if(!gate.matched)return gate;
  }
  const c=fragment.conditions || {};
  const hit=evaluateConditionWindow(c,state,strict);
  if(hit.matched || !(transitionMinutes>0) || hit.reason!=='time_window_mismatch')return hit;
  const start=clock(c.startTime),end=clock(c.endTime);
  const now=state.clockEndpoint?.minutes ?? state.minutes;
  if(start===null || end===null || !Number.isFinite(now))return hit;
  const until=(start-now+1440)%1440, since=(now-end+1440)%1440;
  if(Math.min(until,since)>transitionMinutes)return hit;
  const {startTime,endTime,...rest}=c;
  const applicable=evaluateConditionWindow(rest,state,strict);
  return applicable.matched ? {...applicable,matchMode:'transition',transition:until<=since?'before':'after'} : applicable;
}

// Determine the writing-reference window from the story calendar and the author's event window.
export function eventPlanningWindow(rule, fragment, story = {}, occurrence = false) {
  const date = story.date;
  if (!rule) return false;
  const civil=isGregorianCalendar(story.calendarSpec);
  if (rule.yearCycle?.length && (!civil || !date?.year || !rule.yearCycle.includes(((date.year-4)%12+12)%12))) return false;
  if (rule.weekdays?.length) {
    const regularWeek=civil && (!story.calendarSpec?.weekMode || story.calendarSpec.weekMode===gregorianPreset.weekMode);
    const weekdayState = regularWeek && date?.year && date?.day ? {date:{year:date.year,month:date.month,day:date.day}} : story;
    if (!weekdayMatches(rule.weekdays,weekdayState)) return false;
  }
  let spans = rule.dates;
  const months = rule.months || (!spans && !fragment.calendar?.start ? fragment.conditions?.months : null);
  if (months?.length) {
    spans = months.map(month => ({start:{month,day:1},end:{month,day:-1}}));
  } else if (!spans?.length && fragment.calendar?.start) {
    spans = [fragment.calendar,...(fragment.calendar.additionalDates || [])];
  } else if (!spans?.length && fragment.conditions?.startDate && fragment.conditions?.endDate) {
    const point = value => { const [month,day]=value.split('-').map(Number); return {month,day}; };
    spans = [{start:point(fragment.conditions.startDate),end:point(fragment.conditions.endDate)}];
  }
  if (!spans?.length) return Boolean(rule.weekdays?.length || rule.yearCycle?.length);
  if (!date?.month) return false;
  const [first,...additionalDates] = spans;
  const window = {start:first.start,end:first.end,additionalDates,leadDays:rule.leadDays||0,tailDays:0,event:Boolean(date.day)};
  const phase = materialCalendarPhase(window,story,[],'',false,occurrence);
  return occurrence ? phase : Boolean(phase);
}

// LJ-R30-CALENDAR-EVENT: one occurrence and its applicability for both the calendar and ordinary activation.
export function eventOccurrence(fragment,state={},segments=[],{venue=false,keyword=false,overview=false}={}) {
  let calendar=fragment.calendar;
  let conditions=fragment.conditions || {};
  if(overview && !state.clockEndpoint) {
    if(calendar?.dayPart || calendar?.timeWindows) calendar={...calendar,dayPart:null,timeWindows:null};
    if(conditions.startTime || conditions.endTime)conditions={...conditions,startTime:null,endTime:null};
  }
  const calendarState = calendarWindowState(conditions,state);
  const scheduled=calendar && materialCalendarPhase(calendar,calendarState,segments,fragment.title,Boolean(fragment.eventPreview || calendar.leadDays),true);
  const plan=fragment.eventPreview?.planning;
  const rule=venue && (plan?.dates?.length || plan?.months?.length || plan?.weekdays?.length ||
    plan?.yearCycle?.length || plan?.floatingSession || plan?.leadDays) ? plan : null;
  const planning=rule && eventPlanningWindow(rule,fragment,calendarState,true);
  let phase=scheduled;
  if(!calendar?.start && planning && (!calendar || scheduled)) {
    const occurrence=planning===true?{startOffset:0,endOffset:0}:planning;
    phase={...occurrence,stage:'planning',label:'会期参考'};
  }
  if((calendar || rule) && !phase || rule && !planning && phase?.stage!=='before')return {reason:'calendar_mismatch'};
  const leadOnly=fragment.eventPreview?.leadOnly;
  if(leadOnly && phase?.stage!=='before')return {reason:'calendar_mismatch'};
  if(rule?.floatingSession && planning && planning.endOffset-planning.startOffset+1>14 && !keyword)
    return {reason:'floating_session',phase,planning};
  if(phase?.stage==='before' && !leadOnly && !fragment.environmentRole){
    return {phase,planning,window:{matched:true}};
  }
  if(phase?.stage==='before' && calendar && !timeMatches(calendar,calendarState,segments))return {reason:'calendar_mismatch'};
  const window=evaluateConditionWindow(conditions,state,{allowPartialDate:true,allowUnknownWeather:!fragment.environmentRole && !leadOnly});
  return {phase,planning,window,reason:window.matched?null:window.reason};
}

export function eventPhaseParagraphs(phase, body) {
  if(phase?.stage!=='before' && phase?.stage!=='after')return null;
  return phase.paragraphs ?? (typeof body==='string'?phaseParagraphs(body)[phase.stage]:null);
}

// LJ-R62-EVENT-LEAD: rank only qualifying, readable parts of the same event.
export function eventLeadPriority(fragment,paragraphs) {
  if (fragment.eventPreview?.leadOnly) return 3;
  if (paragraphs?.length) return 2;
  return fragment.environmentRole==='base' || fragment.standingBody || fragment.ownBody ? 1 : 0;
}

// LJ-EVENT-COEXIST · 同日节庆各按自身条件入选，只认地点专属明确登记的替代关系。
export function supersededCalendarEvents(ids, replacedEventIds = []) {
  const muted = new Set();
  for (const id of replacedEventIds) if (ids.has(id)) muted.add(id);
  return muted;
}

function dateSpan(raw,spec) {
  let wording = String(raw || '')
    .replace(/[（(][^）)]*[）)]/gu, '')
    .replace(/(?:仅当天|仅当日|仅限当天|当天限定|前后|当日|当天)/gu, '')
    .replace(/\s+/gu, '');
  wording=wording.replace(/((?:周|星期|礼拜)一)前日(?:周|星期|礼拜)[日天]$/u,'$1前1天');
  const weekend=/^(\d+月(?:第[1-5一二三四五]个?|最后一?个?)(?:周|星期|礼拜)[五六])(?:至|及)(?:周|星期|礼拜)([六日天])$/u.exec(wording);
  if (weekend) {
    const start=point(weekend[1],false,false,spec);
    if (!start) return null;
    const offsetDays=(weekend[2]==='六'?6:7)-start.weekday;
    return {start,end:offsetDays?{...start,offsetDays}:start};
  }
  if (!/\d+月(?:第[1-5一二三四五]个?|最后一?个?)(?:周|星期|礼拜)[日天一二三四五六]$/u.test(wording)) {
    wording = wording.replace(/(?:及春秋祭礼日|及祭礼日|及防灾日|及比赛日|交通安全运动期|文化祭前日|彻夜踊期|巡回期|首个工作日|最后工作日|期间|指定周末|周末|周[一二三四五六日天](?:(?:至|及|或)周[一二三四五六日天])?|指定周[一二三四五六日天]|指定日|上学日)+$/u, '');
  }
  const range=wording.split(/(?:[—–~～至到]|(?<=\d日)-)/);
  if(range.length>2)return null;
  const allowMonthOnly=range.length===2;
  const start=point(range[0],false,allowMonthOnly,spec);
  if(!start)return null;
  let final=range[1]||range[0];
  const following=/^(?:翌年|次年)/.test(final);
  if(following)final=final.replace(/^(?:翌年|次年)/,'');
  if(/^\d{1,2}[日号]$/.test(final))final=start.month+'月'+final;
  const end=point(final,true,allowMonthOnly,spec);
  if(!end||start.month<1||start.month>(spec?.months?.length || 12)||end.month<1||end.month>(spec?.months?.length || 12))return null;
  if([start,end].some(x=>x.day!==undefined&&asDate(x,2000,spec)===null))return null;
  if(following && asDate(end,2000,spec)>=asDate(start,2000,spec))return null;
  return {start,end};
}
function importedLead(row,body) {
  if (row.leadDays!=null && String(row.leadDays).trim()!=='') return {leadDays:Number(row.leadDays)};
  const days=leadFromText(body);
  return days?{leadDays:days}:{};
}

function leadFromText(body) {
  const match=/(?:节前|提前|活动前)(半个月|[一二两三四五七八九十\d]+(?:个)?(?:星期|周|天|日))/.exec(body);
  if(!match)return 0;
  if(match[1]==='半个月')return 15;
  const count=match[1].replace(/个?(?:星期|周|天|日)$/,'');
  const n=({八:8,九:9,十一:11,十二:12,十三:13}[count] ?? numeral(count))*(/周|星期/.test(match[1])?7:1);
  return Number.isInteger(n)&&(n===3 || n>=7&&n<=15)?n:0;
}
export function phaseParagraphs(body) {
  const blocks=body.split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean);
  const before=[],after=[],neutral=[];
  for(const [i,text] of blocks.entries()){
    const preparation=/节前|提前(?:一|两|[0-9]+)(?:周|星期|天)|预热|筹备期间/.test(text) || leadFromText(text)>0;
    const closing=/节后|活动结束后|散场后|次日撤|收拾.*装饰/.test(text);
    const atEvent=/当天|当日|首日|每逢|庆典期间/.test(text);
    if(preparation&&!atEvent)before.push(i);
    if(closing&&!atEvent)after.push(i);
    if(!preparation&&!closing&&!atEvent)neutral.push(i);
  }
  return {before,after:after.length?after:neutral};
}
// Authored three-hour slots use an exclusive end; the engine compares inclusive clock minutes.
const slotStarts = new Map(['午夜至三点','三点至六点','六点至九点','九点至正午','正午至十五点','十五点至十八点','十八点至二十一点','二十一点至午夜'].map((label,i)=>[label,i]));
function authoredClockRange(text) {
  const slots = text.split(/[,，、]/).map(label=>slotStarts.get(label.trim()));
  if (slots.some(slot=>slot===undefined)) return null;
  const selected = new Set(slots);
  if (selected.size===8) return {startTime:'00:00',endTime:'23:59'};
  const starts = [...selected].filter(slot=>!selected.has((slot+7)%8));
  if (starts.length!==1) return null;
  const startMinutes = starts[0]*180;
  const endMinutes = (startMinutes+selected.size*180-1)%1440;
  return {startTime:fmtClock(startMinutes),endTime:fmtClock(endMinutes)};
}

const authorPeriodNames = {凌晨:'predawn',清晨:'dawn',上午:'morning',正午:'midday',午间:'midday',午后:'afternoon',傍晚:'evening',夜间:'night',夜晚:'night',深夜:'late_night',白昼:'daylight',白天:'daylight',日间:'daylight'};

// Context- & Text-Aware Buffered `HH:MM` Resolution for Verbal `激活时段`
export function resolveBufferedClockRange(rawTime, ctx = {}) {
  const t = String(rawTime || '').replace(/(?:次日|翌日|翌朝)/gu, '').trim();
  if (!t) return null;
  if (t === '放课后至傍晚') return { startTime: '15:00', endTime: '18:30' };
  const explicit = /^(\d{1,2}):([0-5]\d)\s*(?:[-—–~～至到])\s*(\d{1,2}):([0-5]\d)$/.exec(t);
  if (explicit && +explicit[1] < 24 && (+explicit[3] < 24 || (+explicit[3] === 24 && explicit[4] === '00'))) {
    const endClock = +explicit[3] === 24 ? '23:59' : pad2(+explicit[3]) + ':' + explicit[4];
    return { startTime: pad2(+explicit[1]) + ':' + explicit[2], endTime: endClock };
  }
  const slots = authoredClockRange(t);
  if (slots) {
    if (slots.startTime === '12:00' && slots.endTime === '08:59' && /(?:月光|月星|星辰|夜空|夜间)/u.test((ctx.title || '') + ' ' + (ctx.objectName || ''))) {
      const s = solarEnvelope(activeMonthsFor(ctx));
      return {
        startTime: fmtClock(clamp(round15(s.minSunset - 30), 16 * 60 + 15, 18 * 60 + 45)),
        endTime: fmtClock(clamp(round15(s.maxSunrise + 15), 4 * 60 + 30, 7 * 60)),
      };
    }
    return slots;
  }

  const months = activeMonthsFor(ctx);
  const s = solarEnvelope(months);
  const scene = ((ctx.title || '') + '\n' + (ctx.body || '')).trim();
  const layer = ctx.layer || '';

  // Continuous evening-through-morning cool window (`早晚与夜间` or `早晚` in chill/clothing/temperature context)
  if (/^(?:早晚(?:[与和、,，]?(?:夜间|夜晚))|(?:夜间|夜晚)[与和、,，]?早晚)$/.test(t) || (t === '早晚' && /发凉|微凉|寒意|凉意|叠穿|毛衣|风衣|外套|温差/.test(scene))) {
    const startMin = clamp(round15(s.minSunset - 75), 16 * 60, 17 * 60 + 15);
    return { startTime: fmtClock(startMin), endTime: '09:30' };
  }

  // Single-token or `A至B` contiguous verbal spans
  const tokens = t.split(/[,，、与和]/).map(x => x.trim()).filter(Boolean);
  if (tokens.length === 1) {
    const pair = tokens[0].split('至').map(x => x.trim());
    if (pair.length > 2 || pair.some(p => !Object.hasOwn(authorPeriodNames, p))) return null;
    const fromKey = authorPeriodNames[pair[0]], toKey = authorPeriodNames[pair.at(-1)];

    // 1. Exact single verbal period
    if (pair.length === 1) {
      if (fromKey === 'daylight') {
        if (layer === 'IN' && pair[0] === '白天') return { startTime: '08:30', endTime: '18:30' };
        if (s.allYear) return { startTime: '05:30', endTime: '18:30' };
        return { startTime: fmtClock(clamp(round15(s.minSunrise - 30), 4*60+30, 6*60+15)), endTime: fmtClock(clamp(round15(s.maxSunset + 30), 17*60+45, 19*60+30)) };
      }
      if (fromKey === 'dawn') {
        if (/起床|洗漱|早饭|早餐|晨练|通勤|上学|被窝/.test(scene)) return { startTime: '05:30', endTime: '09:00' };
        return { startTime: fmtClock(clamp(round15(s.minDawn - 15), 4*60, 5*60+45)), endTime: fmtClock(clamp(round15(s.maxSunrise + 135), 7*60+45, 9*60)) };
      }
      if (fromKey === 'morning') return { startTime: '07:30', endTime: '12:00' };
      if (fromKey === 'midday') return { startTime: '11:00', endTime: '14:30' };
      if (fromKey === 'afternoon') {
        return { startTime: '12:30', endTime: fmtClock(clamp(round15(Math.max(17*60+30, s.minSunset - 15)), 17*60+15, 18*60+15)) };
      }
      if (fromKey === 'evening') {
        return { startTime: fmtClock(clamp(round15(s.minSunset - 75), 15*60+15, 17*60+30)), endTime: fmtClock(clamp(round15(s.maxNightfall + 30), 17*60+45, 20*60)) };
      }
      if (fromKey === 'night') {
        if (/卧室|睡眠|睡前|入睡|毛巾被/.test(scene)) return { startTime: '20:30', endTime: '07:00' };
        if (/萤火虫|源氏萤|平家萤/.test(scene)) return { startTime: fmtClock(clamp(round15(s.minSunset - 15), 18*60, 18*60+45)), endTime: '03:30' };
        if ((layer === 'EV' || /花火|烟花|赛马|夜市|缘日|盆舞|祭典|彩灯|点灯|散场/.test(scene)) && !/通宵|整夜|达旦|跨年|除夕|元旦|后半夜/.test(scene)) {
          return { startTime: fmtClock(clamp(round15(s.minSunset - 30), 16*60+30, 18*60+30)), endTime: '23:00' };
        }
        if (s.allYear) return { startTime: '17:00', endTime: '05:30' };
        return { startTime: fmtClock(clamp(round15(s.minSunset - 15), 16*60+15, 18*60+30)), endTime: fmtClock(clamp(round15(s.maxSunrise + 15), 4*60+45, 7*60)) };
      }
      if (fromKey === 'late_night') return { startTime: '22:00', endTime: '04:30' };
      if (fromKey === 'predawn') return { startTime: '00:00', endTime: fmtClock(clamp(round15(s.maxSunrise + 15), 4*60+45, 6*60+30)) };
    }

    // 2. Compound `A至B` span
    if (fromKey === 'dawn' && toKey === 'morning') {
      return { startTime: fmtClock(clamp(round15(s.minDawn - 15), 4*60, 5*60+45)), endTime: '12:00' };
    }
    if (fromKey === 'dawn' && toKey === 'daylight') {
      return { startTime: fmtClock(clamp(round15(s.minDawn - 15), 4*60, 5*60+45)), endTime: fmtClock(clamp(round15(s.maxSunset + 30), 17*60+45, 19*60+30)) };
    }
    if (fromKey === 'midday' && toKey === 'afternoon') {
      return { startTime: '10:30', endTime: '17:30' };
    }
    if (fromKey === 'daylight' && toKey === 'evening') {
      return { startTime: fmtClock(clamp(round15(s.minSunrise - 30), 4*60+30, 6*60+15)), endTime: fmtClock(clamp(round15(s.maxNightfall + 30), 18*60, 20*60)) };
    }
    if (fromKey === 'daylight' && toKey === 'night') {
      if (/商铺|店铺|商业街|药妆店|餐馆|商场|百货|冰柜|冷面|营业/.test(scene)) return { startTime: '08:00', endTime: '23:30' };
      return { startTime: fmtClock(clamp(round15(s.minSunrise - 30), 4*60+30, 6*60+15)), endTime: '23:59' };
    }
    if (fromKey === 'afternoon' && toKey === 'evening') {
      return { startTime: '12:30', endTime: fmtClock(clamp(round15(s.maxNightfall + 30), 18*60, 20*60)) };
    }
    if (fromKey === 'afternoon' && toKey === 'night') {
      if (/通宵|整夜|后半夜|黎明|凌晨/.test(scene)) {
        return { startTime: '12:30', endTime: fmtClock(clamp(round15(s.maxSunrise + 15), 4*60+45, 6*60+30)) };
      }
      return { startTime: '12:30', endTime: '23:59' };
    }
    if (fromKey === 'evening' && toKey === 'night') {
      const startTime = fmtClock(clamp(round15(s.minSunset - 75), 15*60+15, 17*60+30));
      if (/买菜|超市|遛狗|夜跑|散步|泼水|花火|烟花|赛马|夜市|缘日|盆舞|祭典|彩灯|点灯|散场/.test(scene) && !/通宵|整夜|后半夜|到天亮/.test(scene)) {
        return { startTime, endTime: '23:00' };
      }
      if (/雷雨|大雨|阵雨|拔掉.*插头|大雨刚停|闷热散去/.test(scene) && !/整夜|后半夜|到天亮/.test(scene)) {
        return { startTime, endTime: '23:59' };
      }
      if (/蚊|库蚊|秋虫|青松虫|蟋蟀|钲叩|蛙|雨蛙|牛蛙|整夜|后半夜/.test(scene)) {
        return { startTime, endTime: fmtClock(clamp(round15(s.maxSunrise + 15), 4*60+45, 6*60+30)) };
      }
      return { startTime, endTime: '01:00' };
    }
    if (fromKey === 'night' && toKey === 'late_night') {
      if (layer === 'IN' || /酒后|收尾|拉面|居酒屋|深夜|通宵|营业/.test(scene)) return { startTime: '17:30', endTime: '04:30' };
      return { startTime: fmtClock(clamp(round15(s.minSunset - 15), 16*60+15, 18*60+30)), endTime: '04:30' };
    }
    if (fromKey === 'night' && (toKey === 'dawn' || toKey === 'morning' || toKey === 'predawn')) {
      const startTime = fmtClock(clamp(round15(s.minSunset - 15), 16*60+15, 18*60+30));
      if (toKey === 'morning') return { startTime, endTime: '12:00' };
      if (toKey === 'predawn') return { startTime, endTime: fmtClock(clamp(round15(s.maxSunrise + 15), 4*60+45, 6*60+30)) };
      if (/上班族|早出晚归|防寒|严寒|霜|结冰/.test(scene)) return { startTime, endTime: '09:00' };
      return { startTime, endTime: fmtClock(clamp(round15(s.maxSunrise + 135), 7*60+45, 9*60)) };
    }

    // Generic fallback for any other contiguous `A至B` pair
    const left = resolveBufferedClockRange(pair[0], ctx);
    const right = resolveBufferedClockRange(pair[1], ctx);
    if (left && right) return { startTime: left.startTime, endTime: right.endTime };
  }
  return null;
}

function authoredSolarWindows(text) {
  const windows=[];
  for (const rawPart of text.split(/[,，、与和]/)) {
    const token=rawPart.trim();
    if (!token) continue;
    if (token==='早晚') {
      windows.push({from:'dawn',to:'morning'},{from:'evening',to:'evening'});
      continue;
    }
    const pair=token.split('至').map(s=>s.trim());
    if (pair.length>2 || pair.some(label=>!Object.hasOwn(authorPeriodNames,label))) return null;
    if (pair.length===1 && (pair[0]==='夜间' || pair[0]==='夜晚')) {
      windows.push({from:'night',to:'predawn'});
      continue;
    }
    windows.push({from:authorPeriodNames[pair[0]],to:authorPeriodNames[pair.at(-1)]});
  }
  return windows.length ? windows : null;
}


function parseWeekdayTokens(raw,spec) {
  if (spec?.weekMode === 'custom_cycle') {
    const values = String(raw||'').trim().split(/[,，、／/]/u).map(name => spec.weekNames?.indexOf(name.trim()) ?? -1);
    return values.every(n=>n>=0) ? [...new Set(values)] : null;
  }
  let cleaned = String(raw || '')
    .replace(/[（(][^）)]*[）)]/gu, '')
    .replace(/^年末年初以外的\s*/u, '')
    .trim().replace(/^(?:每逢|每|逢|仅限|限)\s*/u, '')
    .trim();
  if (!cleaned || free(cleaned)) return null;
  const wkMap = { '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6 };
  const spanMatch = /^(?:周|星期|礼拜)([一二三四五六日天])\s*(?:[-—–~～至到])\s*(?:周|星期|礼拜)?([一二三四五六日天])$/u.exec(cleaned);
  if (spanMatch) {
    const startIdx = WEEKDAY_ORDER.indexOf(wkMap[spanMatch[1]]);
    const endIdx = WEEKDAY_ORDER.indexOf(wkMap[spanMatch[2]]);
    if (startIdx >= 0 && endIdx >= 0) {
      const out = [];
      for (let i = startIdx; ; i = (i + 1) % 7) {
        out.push(WEEKDAY_ORDER[i]);
        if (i === endIdx || out.length >= 7) break;
      }
      return out;
    }
  }
  const parts = cleaned.split(/[,，、/／]|(?:\s*(?:或|及|与|和)\s*)/u).map(x => x.trim()).filter(Boolean);
  if (!parts.length) return null;
  const set = new Set();
  for (const part of parts) {
    if (/^(?:平日|工作日|周一至周五|周一到周五)$/u.test(part)) {
      [1, 2, 3, 4, 5].forEach(n => set.add(n));
    } else if (/^(?:周末|週末|双休日|周六日|周六周日)$/u.test(part)) {
      [6, 0].forEach(n => set.add(n));
    } else if (/^(?:法定节假日|法定假日|节假日|假日|祝休日|国民祝日)$/u.test(part)) {
      set.add(0);
    } else {
      const m = /^(?:每逢|每|逢)?\s*(?:周|星期|礼拜)([一二三四五六日天])$/u.exec(part);
      if (!m) return null;
      set.add(wkMap[m[1]]);
    }
  }
  return set.size ? WEEKDAY_ORDER.filter(w => set.has(w)) : null;
}

function parseWeatherTokens(raw,spec) {
  const cleaned = String(raw || '')
    .replaceAll('／','/')
    .replace(/(?:[，,、\s]*(?:任选一种|任选其一|其中之一|满足其一即可|满足其一|均可|皆可)|[（(]\s*(?:任选一种|任选其一|其中之一|满足其一即可|满足其一|均可|皆可)\s*[）)])\s*$/u,'')
    .replace(/[「」『』“”"']/gu,'')
    .trim();
  if (free(cleaned)) return [];
  const parts = cleaned.split(/[,，、]|(?:\s*或\s*)/u).map(x=>x.trim()).filter(Boolean);
  if (!parts.length) return [];
  const mapped = parts.map(x=>spec?.customWeathers?.find(w=>w.id===x || w.name===x || w.aliases?.includes(x))?.id || builtinWeather(weatherLabels.get(x),spec)?.id);
  return mapped.every(Boolean) ? [...new Set(mapped)] : null;
}

function resolveEventDateTrigger(layer, row, hasKeywords) {
  if (layer !== 'EV') return false;
  if (row?.dateTriggerFlag) return /^(?:是|true|1|开启)$/i.test(String(row.dateTriggerFlag).trim());
  if (!hasKeywords) return true;
  const label = String(row?.objectName || row?.title || '').trim();
  return TIER1_NATIONWIDE_CALENDAR_TITLES.has(label);
}

function authoredMonths(text,spec) {
  if (!spec?.months?.length) return text;
  const aliases = new Map();
  spec.months.forEach((month,i) => {
    for (const label of [month.name, month.id, ...(month.aliases || [])]) if (label) aliases.set(label,(i+1)+'月');
  });
  const labels = [...aliases.keys()].sort((a,b)=>b.length-a.length);
  let output='';
  for (let i=0;i<text.length;) {
    const label=labels.find(s=>text.startsWith(s,i));
    if (label) {output+=aliases.get(label);i+=label.length;}
    else output+=text[i++];
  }
  return output;
}
function parseDateValue(raw, body, layer, row, pending, hasKeywords = false,spec) {
  const source = String(raw || '').trim();
  const season = spec?.months?.flatMap((m,i)=>m.season && m.season===source ? [i+1] : []);
  if (season?.length) return {months:season,dateTrigger:resolveEventDateTrigger(layer,row,hasKeywords)};
  const trimmed = authoredMonths(source,spec);
  const monthCount = spec?.months?.length || 12;
  if (!trimmed) return null;
  if (layer === 'EV' && hasKeywords && /及(?:开业|退职|离职)节点/u.test(trimmed)) {
    return { unrestrictedOccasion: true, dateTrigger: false };
  }
  if (trimmed === '春秋彼岸及盂兰盆期') {
    return parseDateValue('3月中旬—3月下旬或7月中旬或8月中旬或9月中旬—9月下旬', body, layer, row, pending, hasKeywords,spec);
  }
  const monthlyFixed = /^每月(\d+)[日号]$/u.exec(trimmed);
  if (monthlyFixed && +monthlyFixed[1] >= 1 && +monthlyFixed[1] <= (spec?.months?.length ? Math.max(...spec.months.map(m=>m.days)) : 31)) {
    const day = +monthlyFixed[1];
    const skipAug = /除\s*(?:8|八)\s*月休市/u.test(body || '');
    const spans = [];
    for (let m = 1; m <= monthCount; m++) {
      if (skipAug && m === 8) continue;
      const maxD = calendarMonthDays(2000,m,spec);
      if (day <= maxD) spans.push({ start: { month: m, day }, end: { month: m, day } });
    }
    if (spans.length) {
      const [first, ...rest] = spans;
      return {
        calendar: { ...first, ...(rest.length ? { additionalDates: rest } : {}), event: layer === 'EV', ...(layer!=='EV' ? {leadDays:0} : importedLead(row,body)), tailDays: 0 },
        dateTrigger: false,
      };
    }
  }
  if (/^11月酉日$/u.test(trimmed)) {
    return { months: [11], dateTrigger: resolveEventDateTrigger(layer, row, hasKeywords) };
  }
  const stripped = trimmed
    .replace(/[（(][^）)]*[）)]/gu, '')
    .replace(/(?:(?<=[旬日号月])(?<!前日)(?:指定)?周[一二三四五六日天](?:(?:至|及|或)周[一二三四五六日天])?|巡回期|期间)$/u, '')
    .trim();
  if (free(stripped)) {
    return { unrestrictedOccasion: true, dateTrigger: false };
  }
  const tokens = stripped.split(/[,，、]|(?:\s*或\s*)/u).map(s => s.trim()).filter(Boolean);
  const monthList = tokens.map(s => /^(\d+)月(?:份)?$/u.exec(s));
  if (monthList.length && monthList.every(m => m && +m[1] >= 1 && +m[1] <= monthCount)) {
    return { months: [...new Set(monthList.map(m => +m[1]))], dateTrigger: resolveEventDateTrigger(layer, row, hasKeywords) };
  }
  const spans = tokens.map(label => dateSpan(label,spec));
  if (spans.length && spans.every(Boolean)) {
    const [span,...additionalDates] = spans;
    const event = layer==='EV';
    const shouldDateTrigger = resolveEventDateTrigger(layer, row, hasKeywords);
    // Non-event single contiguous fixed date span -> map directly to structured `conditions` (`months` / `monthParts` / `MM-DD`)!
    if (!event && !additionalDates.length && !span.start.ordinal && !span.end.ordinal) {
      const s = span.start, e = span.end;
      if (s.day === 1 && e.day === -1) {
        return { months: expandMonthSpan(s.month, e.month,monthCount), dateTrigger: false };
      }
      if (s.month === e.month) {
        const p1 = [1, 11, 21].indexOf(s.day), p2 = [10, 20, -1].indexOf(e.day);
        if (p1 >= 0 && p2 >= p1) {
          const monthParts = Array.from({ length: p2 - p1 + 1 }, (_, i) => p1 + i);
          return { months: [s.month], monthParts, dateTrigger: false };
        }
      }
      const sDay = s.day === -1 ? calendarMonthDays(2000,s.month,spec) : s.day;
      const eDay = e.day === -1 ? calendarMonthDays(2000,e.month,spec) : e.day;
      return {
        startDate: pad2(s.month) + '-' + pad2(sDay),
        endDate: pad2(e.month) + '-' + pad2(eDay),
        dateTrigger: false,
      };
    }
    const single = spans.every(s=>JSON.stringify(s.start)===JSON.stringify(s.end));
    const fixedDay=/(?:仅当天|仅当日|仅限当天|当天限定)/.test(raw);
    const advance=event && !fixedDay ? importedLead(row,body) : {leadDays:0};
    const lead=advance.leadDays ?? 0;
    const onlyDay = fixedDay || (single && !!span.start.day && !/前后/.test(raw) && !lead && row.tailDays===undefined);
    const tail = event && !onlyDay ? Number(row.tailDays ?? 0) : 0;
    if (!Number.isSafeInteger(lead)||lead<0||!Number.isSafeInteger(tail)||tail<0) pending?.push('预热或结束后天数');
    const calendar = {...span,...(additionalDates.length?{additionalDates}:{}),event,...advance,tailDays:tail};
    if (event && (lead || tail)) calendar.phaseParagraphs = phaseParagraphs(body);
    return { calendar, dateTrigger: shouldDateTrigger };
  }
  if (layer === 'EV' && hasKeywords && isEventOccasionDescriptor(trimmed)) {
    return { unrestrictedOccasion: true, dateTrigger: false };
  }
  return null;
}

// LJ-Q6-RECEIPT-REGION: each manuscript uses its own board region and calendar.
function receiptRegionDirectory(rows, japan) {
  const byId = new Map(rows.map(row=>[row.id,row]));
  const aliases = new Map();
  if (japan) for (const [name,id] of folderRegionAliases) if (byId.has(id)) aliases.set(name,id);
  for (const row of rows) for (const name of [row.name,...(row.searchAliases || [])]) {
    if (name && !scopeNumberQuery(name) && !name.startsWith('area-group:')) aliases.set(name,aliases.has(name) && aliases.get(name)!==row.id ? null : row.id);
  }
  const groups=rows.filter(row=>row.scopeKind==='group' || japan && MATERIAL_REGIONS.some(r=>r.id===row.id));
  for (const row of rows)if(!scopeNumberQuery(row.id))aliases.set(row.id,row.id);
  for (const [id,number] of scopeNumbers('RG_G',groups.map(row=>row.id),japan))
    aliases.set(byId.get(id).shortNumber || number,id);
  function infer(raw) {
    const name = String(raw || '').trim();
    if (free(name)) return null;
    if (name==='@any' || /^(?:通用·)?不限地[区域]$/.test(name)) return '@any';
    if (scopeNumberQuery(name))return aliases.get(scopeNumberQuery(name)) || null;
    if (aliases.has(name)) return aliases.get(name);
    const id = japan && inferMaterialRegionFromVenue(name);
    return id==='@any' || byId.has(id) ? id : null;
  }
  return {byId,aliases,infer};
}
const japanReceiptRegions = receiptRegionDirectory(MATERIAL_REGIONS,true);

function regionConstraintMatches(raw, regionId='@any', directory=japanReceiptRegions) {
  if (free(raw)) return true;
  const inferred = directory.infer(raw);
  if (inferred==='@any') return true;
  if (!regionId || regionId==='@any') return false;
  const activeChain = new Set();
  for (let row=directory.byId.get(regionId); row && !activeChain.has(row.id); row=directory.byId.get(row.parentId)) activeChain.add(row.id);
  if (inferred && activeChain.has(inferred)) return true;
  return String(raw).split(/[,，、/／]/).some(name=>activeChain.has(directory.aliases.get(name.trim())));
}

function splitPrerequisiteClauses(prereq) {
  if (free(prereq)) return [];
  const clauses = [];
  const parts = String(prereq)
    .split(/[；;]|\s+\/\s+|\r?\n+/u)
    .flatMap(s => s.trim().split(/\s+(?=(?:日期|月份|时间范围|激活日期|激活月份范围|天气(?:条件)?|限定天气(?:条件)?|(?:适用)?地域)[：:])/u));
  for (const rawChunk of parts) {
    const chunk = rawChunk.trim();
    if (!chunk || free(chunk)) continue;
    const m = /^(.*?)[，,]\s*天气(?:条件)?(?:为|[：:])\s*(.+)$/u.exec(chunk);
    if (m) {
      if (m[1].trim() && !free(m[1].trim())) clauses.push(m[1].trim());
      clauses.push('天气：' + m[2].trim());
    } else {
      clauses.push(chunk);
    }
  }
  return clauses;
}

function conditionsFor(row,body,layer,pending=[],regionId='@any',hasKeywords=false,spec,directory=japanReceiptRegions) {
  const conditions={};
  let calendar, dateTrigger=false;
  let dateRaw = row.date?.trim() || '';
  let weekdayRaw = row.weekdays?.trim() || '';
  let weatherRaw = row.weather?.trim() || '';
  let regionRaw = row.regionConstraint?.trim() || '';
  if (!free(row.prerequisite)) {
    const clauses = splitPrerequisiteClauses(row.prerequisite);
    for (const clause of clauses) {
      if (free(clause)) continue;
      const dateMatch = /^(?:日期|月份|时间范围|激活日期|激活月份范围)[：:]\s*(.+)$/u.exec(clause);
      if (dateMatch) { dateRaw = dateRaw ? dateRaw + ',' + dateMatch[1].trim() : dateMatch[1].trim(); continue; }
      const weekdayMatch = /^(?:星期|限定星期|周几|工作日或周末)[：:]\s*(.+)$/u.exec(clause);
      if (weekdayMatch) { weekdayRaw = weekdayRaw ? weekdayRaw + '、' + weekdayMatch[1].trim() : weekdayMatch[1].trim(); continue; }
      const weatherMatch = /^(?:天气(?:条件)?(?:为|[：:])|限定天气(?:条件)?[：:])\s*(.+)$/u.exec(clause);
      if (weatherMatch) { weatherRaw = weatherRaw ? weatherRaw + '、' + weatherMatch[1].trim() : weatherMatch[1].trim(); continue; }
      const regionMatch = /^(?:适用)?地域(?:为|[：:])\s*(.+)$/u.exec(clause);
      if (regionMatch) { regionRaw = regionMatch[1].trim(); continue; }
      if (!dateRaw && parseDateValue(clause, body, layer, row, null, hasKeywords,spec)) { dateRaw = clause; continue; }
      if (!weekdayRaw && parseWeekdayTokens(clause,spec)) { weekdayRaw = clause; continue; }
      if (!weatherRaw && parseWeatherTokens(clause,spec)) { weatherRaw = clause; continue; }
      if (directory.aliases.has(clause) && regionConstraintMatches(clause,regionId,directory)) continue;
      pending.push(clause);
    }
  }
  if(!free(dateRaw)){
    const parsed = parseDateValue(dateRaw, body, layer, row, pending, hasKeywords,spec);
    if (parsed?.unrestrictedOccasion) {
      dateTrigger = false;
    } else if (parsed?.months) {
      conditions.months = parsed.months;
      if (parsed.monthParts?.length) conditions.monthParts = parsed.monthParts;
      dateTrigger = parsed.dateTrigger;
    } else if (parsed?.startDate) {
      conditions.startDate = parsed.startDate;
      conditions.endDate = parsed.endDate;
      dateTrigger = parsed.dateTrigger;
    } else if (parsed?.calendar) {
      calendar = parsed.calendar;
      dateTrigger = parsed.dateTrigger;
    } else if (!(layer === 'EV' && hasKeywords) && parseWeekdayTokens(dateRaw,spec)) {
      conditions.weekdays = parseWeekdayTokens(dateRaw,spec);
    } else {
      const combo = !(layer === 'EV' && hasKeywords)
        ? /^(.+?[月日号旬])\s*[，,、·\s]*((?:每逢|每|逢)?\s*(?:平日|工作日|周末|双休日|(?:周|星期|礼拜)[一二三四五六日天].*))$/u.exec(dateRaw.replace(/[（(][^）)]*[）)]/gu, '').trim())
        : null;
      const subDate = combo ? parseDateValue(combo[1], body, layer, row, null, hasKeywords,spec) : null;
      const subWk = combo ? parseWeekdayTokens(combo[2],spec) : null;
      if (subDate && subWk) {
        if (subDate.months) {
          conditions.months = subDate.months;
          if (subDate.monthParts?.length) conditions.monthParts = subDate.monthParts;
        } else if (subDate.startDate) {
          conditions.startDate = subDate.startDate;
          conditions.endDate = subDate.endDate;
        } else if (subDate.calendar) {
          calendar = subDate.calendar;
        }
        conditions.weekdays = subWk;
        dateTrigger = Boolean(subDate.dateTrigger);
      } else {
        pending.push(dateRaw);
      }
    }
  }
  if (!free(weekdayRaw)) {
    const wks = parseWeekdayTokens(weekdayRaw,spec);
    if (wks?.length) conditions.weekdays = spec?.weekMode==='custom_cycle' ? [...new Set([...(conditions.weekdays || []),...wks])] : normalizeWeekdays([...(conditions.weekdays || []), ...wks]);
    else pending.push(weekdayRaw);
  }
  if(!free(row.time)){
    const t=row.time.trim();
    const bufferedClock = resolveBufferedClockRange(t, {
      months: conditions.months,
      startDate: conditions.startDate,
      endDate: conditions.endDate,
      calendar,
      title: row.title || row.objectName || '',
      body,
      layer,
    });
    if (bufferedClock) {
      Object.assign(conditions, bufferedClock);
    } else {
      const windows = authoredSolarWindows(t);
      if (windows) calendar = { ...calendar, timeWindows: windows };
      else pending.push(row.time);
    }
  }
  if(!free(weatherRaw)){
    const types = parseWeatherTokens(weatherRaw,spec);
    if (types?.length) conditions.weatherTypes = types;
    else if (types === null) pending.push(weatherRaw);
  }
  if (!free(regionRaw) && !regionConstraintMatches(regionRaw,regionId,directory)) {
    pending.push('地域：' + regionRaw);
  }
  let defaultEnabled, scopeNote;
  if (!free(row.scope) && !regionConstraintMatches(row.scope,regionId,directory)) {
    if (layer === 'IN' || layer === 'EX') {
      defaultEnabled = false;
      scopeNote = row.scope.trim();
    } else {
      pending.push(row.scope);
    }
  }
  return {conditions,...(calendar?{calendar}:{}),...(dateTrigger?{dateTrigger:true}:{}),...(defaultEnabled===false?{defaultEnabled:false}:{}),...(scopeNote?{scopeNote}:{}),...(pending.length?{pendingCondition:true}:{})};
}
const fieldKeys={
  '资料类型':'docType','对象名':'objectName',
  '独立有效词':'activationKeywords','独立场景激活词':'activationKeywords','独立激活词':'activationKeywords','有效词':'activationKeywords',
  '按日期独立取用':'dateTriggerFlag','按日期自动取用':'dateTriggerFlag',
  '活动名':'title','条目名':'title','词条名':'title',
  '激活条件':'date','激活月份范围':'date','日期':'date',
  '限定星期':'weekdays','适用星期':'weekdays','星期':'weekdays',
  '激活时段':'time',
  '限定天气':'weather','限定天气条件':'weather','天气':'weather',
  '地域':'regionConstraint','适用地域':'regionConstraint',
  '挂载说明':'scope','限定前置':'prerequisite','词条编号':'leafId','版本编号':'variantId',
  '预热天数':'leadDays','结束后保留天数':'tailDays'
};
// LJ-CLEAN-RECEIPT: source citations and manuscript markers belong to the external manuscript.
const sourceLabel = '参考资料来源|参考资料|参考来源|参考文献|资料来源|来源清单|取材来源';
const referenceTail = new RegExp('(?:^|\\n)[\\t 　]*(?:#{1,6}\\s*|[-*]\\s+)?(?:\\*\\*)?(?:'+sourceLabel+')(?:\\*\\*)?[\\t 　]*(?:[：:]|(?=\\r?\\n|$))');
const inlineReference = new RegExp('(?:【(?:'+sourceLabel+'|来源)[：:][^】]*】|〔(?:'+sourceLabel+'|来源)[：:][^〕]*〕|[（(](?:'+sourceLabel+'|来源)[：:][^）)]*[）)])','g');
function manuscriptText(text) {
  const at=text.search(referenceTail);
  const body=(at<0?text:text.slice(0,at).trimEnd()).replace(inlineReference,'');
  return {body,hasReferences:body!==text};
}
function splitLeaf(text,stem){
  const clean=manuscriptText(text);
  const lines=clean.body.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\n');
  const rows=[];let row={};let body=[];let inExplicitBody=false;let afterExplicitEnd=false;
  let sharedLeafId=null, sharedObjectName=null, sharedKeywords=null;
  const flush=()=>{
    const value=body.join('\n').trim();
    if(value){
      const merged={
        ...(sharedLeafId&&!row.leafId?{leafId:sharedLeafId}:{}),
        ...(sharedObjectName&&!row.objectName?{objectName:sharedObjectName}:{}),
        ...(sharedKeywords&&!row.activationKeywords?{activationKeywords:sharedKeywords}:{}),
        ...row,
        body:value,
      };
      rows.push(merged);
    }
    body=[];row={};inExplicitBody=false;afterExplicitEnd=false;
  };
  function field(token){
    const m=/^\s*([^：:]+)[：:]\s*(.*)$/.exec(token);
    if(!m)return false;
    const key=fieldKeys[m[1].replace(/[（(].*?[）)]/g,'').trim()];
    if(!key)return false;
    if((key==='prerequisite'||key==='scope'||key==='time'||key==='date'||key==='weather')&&!row.title&&body.some(x=>x.trim())){
      const nonEmpty=body.map((s,idx)=>({s:s.trim(),idx})).filter(x=>x.s);
      const last=nonEmpty.at(-1);
      if(last&&last.s.length<=80&&!/[。！？!?]$/.test(last.s)){
        if(nonEmpty.length===1){row.title=last.s;body=[];}
        else{body.splice(last.idx);const nextTitle=last.s;flush();row.title=nextTitle;}
      }
    }
    if(body.some(x=>x.trim())&&(key==='title'||key==='leafId'||key==='variantId'||key==='objectName'||key==='docType'))flush();
    afterExplicitEnd=false;
    const val=m[2].trim();
    if(key==='leafId'){
      if(sharedLeafId && sharedLeafId!==val){
        if(!row.objectName)sharedObjectName=null;
        if(!row.activationKeywords)sharedKeywords=null;
      }
      sharedLeafId=val;
    }
    if(key==='objectName'){
      if(sharedObjectName && sharedObjectName!==val && !row.leafId)sharedLeafId=null;
      sharedObjectName=val;
    }
    if(key==='activationKeywords'&&!body.some(x=>x.trim()))sharedKeywords=val;
    if(key==='docType'&&rows.length){sharedLeafId=null;sharedObjectName=null;sharedKeywords=null;}
    row[key]=val;return true;
  }
  for(const line of lines){
    const trimmed=line.trim();
    if(trimmed==='【正文开始】'){inExplicitBody=true;afterExplicitEnd=false;continue;}
    if(trimmed==='【正文结束】'){inExplicitBody=false;flush();afterExplicitEnd=true;continue;}
    if(!inExplicitBody){
      const parts=line.replace(/^\s*#{1,6}\s*/,'').split('|').map(s=>s.trim());
      while(parts.length&&!parts.at(-1))parts.pop();
      if(parts.length>=2&&parts.slice(1).some(s=>/^激活|^限定天气/.test(s))){
        flush();row.title=parts[0];for(const token of parts.slice(1))field(token);continue;
      }
      if(parts.length===5&&!parts[0].includes('：')){
        flush();[,row.title,row.date,row.time,row.weather]=parts;continue;
      }
      if(field(trimmed))continue;
      if(afterExplicitEnd){if(!trimmed)continue;}
      if(!body.some(s=>s.trim())&&/^\s*#\s+/.test(line)){row.title=line.replace(/^\s*#\s+/,'').trim();continue;}
    }
    body.push(line);
  }
  flush();
  if(!rows.length)throw Error(stem+' 没有可收取的正文');
  return {rows,hasReferences:clean.hasReferences};
}
export function cleanMaterialFragment(fragment,layer) {
  const {sourceNotes,sourceCondition,pendingCondition,...out}=activeConditionRow(fragment);
  let pending=Boolean(pendingCondition);
  if(typeof out.body==='string'){
    const clean=manuscriptText(out.body);
    const header=/^\s*(?:资料类型|对象名|独立(?:场景)?(?:有效|激活)词|有效词|按日期(?:独立|自动)取用|活动名|条目名|词条名|激活条件|激活月份范围|日期|激活时段|限定天气(?:条件)?|天气|限定前置|挂载说明|适用地域|地域|预热天数|结束后保留天数)[：:]|^\s*【正文开始】\s*$/m;
    const pipeHeader=clean.body.split(/\r?\n/).some(line=>{
      const columns=line.split('|').map(value=>value.trim()).filter(Boolean);
      if(columns.length<2)return false;
      if(columns.slice(1).some(value=>/^(?:激活|限定天气|限定前置)[^：:|]*[：:]/.test(value)))return true;
      return columns.length===5 && (free(columns[2]) || /(?:月|日|旬)/.test(columns[2])) &&
        (free(columns[3]) || /(?:昼|白|晨|晚|午|夜|时|点)/.test(columns[3]));
    });
    if(header.test(clean.body)||pipeHeader){
      const {rows}=splitLeaf(clean.body,out.title||out.id);
      if(rows.length!==1)throw Error('同一 JSON 片段含有多份叶稿，请按原文件夹或独立片段收取。');
      const [row]=rows, kwList=parseKeywordList(row.activationKeywords), effReg=out.regionId&&out.regionId!=='@any'?out.regionId:(inferMaterialRegionFromVenue(row.regionConstraint)||'@any'), rules=conditionsFor(row,row.body,layer,[],effReg,kwList.length>0);
      out.body=row.body;
      out.conditions={...rules.conditions,...out.conditions};
      if(rules.calendar)out.calendar={...rules.calendar,...out.calendar};
      if(rules.dateTrigger)out.dateTrigger=true;
      if(rules.defaultEnabled===false && out.defaultEnabled===undefined)out.defaultEnabled=false;
      if(rules.scopeNote && !out.scopeNote)out.scopeNote=rules.scopeNote;
      pending ||= Boolean(rules.pendingCondition);
    }else out.body=clean.body.replace(/^\s*【正文开始】\s*\n?/,'').replace(/\n?\s*【正文结束】\s*$/,'').trim();
  }
  if(sourceCondition && !out.calendar && !Object.values(out.conditions||{}).some(v=>Array.isArray(v)?v.length:Boolean(v))){
    pending ||= String(sourceCondition).split(/[；;]/).some(part=>!free(part.trim()));
  }
  if(pending)out.pendingCondition=true;
  return out;
}
function sourcePathKey(path,aliases) {
  const parts = (path || '').replaceAll('\\','/').split('/');
  const channel = parts.findIndex(p => Boolean(parseFolderDirective(p,aliases).layer));
  return parts.slice(Math.max(0,channel)).join('/').normalize('NFC');
}

function expandNonEventMultiDateRow(r, layer, fallbackTitle,spec,regionAliases) {
  if (layer === 'EV') return [r];
  let dStr = !free(r.date) ? r.date.trim() : '';
  let restPrereq = r.prerequisite || '';
  if (!dStr && !free(r.prerequisite)) {
    const clauses = splitPrerequisiteClauses(r.prerequisite);
    const dateClauses = [], otherClauses = [];
    for (const cl of clauses) {
      const dm = /^(?:日期|月份|时间范围|激活日期|激活月份范围)[：:]\s*(.+)$/u.exec(cl);
      if (dm) dateClauses.push(dm[1].trim());
      else if (!dateClauses.length && !parseWeatherTokens(cl,spec) && !/^(?:适用)?地域(?:为|[：:])/u.test(cl) && !regionAliases.has(cl) && parseDateValue(cl,r.body,layer,r,null,false,spec)) {
        dateClauses.push(cl);
      } else {
        otherClauses.push(cl);
      }
    }
    if (dateClauses.length) {
      dStr = dateClauses.join(',');
      restPrereq = otherClauses.join('；');
    }
  }
  if (!dStr) return [r];
  const stripped = dStr
    .replace(/[（(][^）)]*[）)]/gu, '')
    .replace(/(?:(?<=[旬日号月])(?<!前日)(?:指定)?周[一二三四五六日天](?:(?:至|及|或)周[一二三四五六日天])?|巡回期|期间)$/u, '')
    .trim();
  if (free(stripped)) return [r];
  const tokens = stripped.split(/[,，、]|(?:\s*或\s*)/u).map(s => s.trim()).filter(Boolean);
  if (tokens.length < 2) return [r];
  if (tokens.every(s => /^(\d{1,2})月(?:份)?$/u.test(s))) return [r];
  const spans = tokens.map(t => dateSpan(authoredMonths(t,spec),spec));
  if (!spans.every(sp => sp && !sp.start.ordinal && !sp.end.ordinal)) return [r];
  const baseTitle = r.title || r.objectName || fallbackTitle;
  return tokens.map(tok => ({
    ...r,
    title: baseTitle + '·' + tok,
    date: tok,
    prerequisite: restPrereq,
  }));
}

function expandMultiClockRow(r, layer, fallbackTitle,spec) {
  if (free(r.time)) return [r];
  const rawT = String(r.time || '').trim();
  const baseTitle = r.title || r.objectName || fallbackTitle;
  const preDate = !free(r.date) ? parseDateValue(r.date,r.body,layer,r,[],false,spec) : null;
  const ctx = {
    months: preDate?.months,
    startDate: preDate?.startDate,
    endDate: preDate?.endDate,
    calendar: preDate?.calendar,
    title: baseTitle,
    objectName: r.objectName || fallbackTitle,
    body: r.body,
    layer,
  };
  if (resolveBufferedClockRange(rawT, ctx)) return [r];
  const parts = rawT.split(/[,，、与和]|(?:\s*或\s*)/u).map(s => s.trim()).filter(Boolean);
  if (parts.length < 2) return [r];
  const resolvedParts = parts.map(part => {
    const win = resolveBufferedClockRange(part, ctx);
    return win ? { part, win } : null;
  });
  if (!resolvedParts.every(Boolean)) return [r];
  return resolvedParts.map(({ part, win }) => ({
    ...r,
    title: baseTitle + '·' + part,
    time: win.startTime + '至' + win.endTime,
  }));
}
// LJ-PILOT-RECEIPT-ID · 明写的来源号优先。无号稿只在同一来源唯一时续收，不靠旧标题或片的位置猜。
function resolveLeafId({rows,path,stem,layer,previous,reserved,pathKey}) {
  const declared=rows[0].leafId;
  if(declared)return declared;
  const key=pathKey(path);
  const ids=new Set(previous.filter(row=>pathKey(row.sourcePath)===key).map(row=>row.categoryId));
  if(ids.size>1)throw Error('这份稿件上次包含多个词条，请写明词条编号：'+path);
  if(ids.size===1){
    const id=ids.values().next().value;
    if(!/^T[0-9A-Z]{8}$/.test(id))throw Error('上次已指定词条编号，请在本稿保留该编号：'+path);
    return id;
  }
  const standard=compactSourceId('leaf-'+shortKey(layer+'/'+stem),'category');
  if (!reserved.has(standard) && !previous.some(old=>old.categoryId===standard)) return standard;
  return compactSourceId('leaf-'+shortKey(layer+'/'+key),'category');
}
export async function parseMaterialLeaves(files,{mapId,authorId,workId,version,title,layer:defaultLayer,regionId:defaultRegionId,previousFragments=[],audit,calendarSpec,calendarBase,regions:availableRegions,isolatedBoard=false}={}){
  const categories=new Map(), regions=new Map(), fragments=[], leafNames=new Map(),fragmentIds=new Set();
  const input=[...files].filter(f=>/\.(?:md|txt)$/i.test(f.name)&&!/^00[_-]/.test(f.name));
  if(!input.length)throw Error('请选择含有词条正文的 Markdown 文件夹或 .md 文件');
  const directory=availableRegions ? receiptRegionDirectory(availableRegions,!isolatedBoard && mapId==='japan') : japanReceiptRegions;
  const pathKey=path=>sourcePathKey(path,directory.aliases);
  const priorOwners=new Map(previousFragments.map(f=>[f.id,f.categoryId]));
  const table=Object.fromEntries(directory.byId), specs=new Map();
  function localCalendar(id) {
    if (!specs.has(id)) specs.set(id,materialRegionCalendar(calendarSpec,table,id,calendarBase));
    return specs.get(id);
  }
  function registerRegionChain(id) {
    for (let row=directory.byId.get(id);row && !regions.has(row.id);row=directory.byId.get(row.parentId)) {
      const {id,name,parentId,prefectureCodes,realmOverride}=row;
      regions.set(id,{id,name,...(parentId && {parentId}),...(prefectureCodes && {prefectureCodes}),...(realmOverride && {realmOverride})});
    }
  }
  for(const file of input.sort((a,b)=>(a.webkitRelativePath||a.name).localeCompare(b.webkitRelativePath||b.name,'zh'))){
    const path=(file.webkitRelativePath||file.name).replaceAll('\\','/'), parts=path.split('/');
    const parsedSegments = parts.slice(0, -1).map(s => ({ raw: s, ...parseFolderDirective(s,directory.aliases) }));
    const index = parsedSegments.findIndex(s => Boolean(s.layer));
    const layer = index < 0 ? defaultLayer : parsedSegments[index].layer;
    if(!['TN','EV','EX','IN'].includes(layer))throw Error('请选择包含“天气与环境”等通道的文件夹，或为本次收稿选择通道：'+path);
    const tailSegments = parsedSegments.slice(index < 0 ? 0 : index);
    const regional=layer==='TN' || layer==='EV';
    const pathRegion=regional && parsedSegments.findLast(s=>s.regionId)?.regionId;
    const requested=scopeNumberQuery(defaultRegionId) || defaultRegionId;
    const retained=directory.byId.get(requested);
    const selected=regional && (retained?.scopeKind==='direct' && personalScopeNumber(requested).startsWith('RG_G') ? retained.id : directory.aliases.get(requested));
    if(regional && !pathRegion && requested && requested!=='@any' && !selected)
      throw Error('默认地区未匹配，请重新选择。原编号 '+requested);
    const regionId=pathRegion || selected || '@any';
    let folders = tailSegments
      .filter(s => !s.directive && !(regional && s.regionId))
      .map(s => s.raw);
    let rawStem = file.name.replace(/\.(?:md|txt)$/i,'');
    if (layer === 'TN' && !folders.length) {
      const prefixed = /^(?:词条[_-])?([^_-]+)[_-](.+)$/u.exec(rawStem);
      if (prefixed && builtinTnTopNames.has(prefixed[1])) {
        folders = [prefixed[1]];
        rawStem = prefixed[2];
      }
    }
    const {rows:rawRows,hasReferences}=splitLeaf(await file.text(),rawStem);
    if (layer === 'TN' && !folders.length) {
      const inferredSub = builtinTnSubfolderByLeaf.get(rawRows[0]?.objectName || '') || builtinTnSubfolderByLeaf.get(rawStem);
      if (inferredSub) folders = [inferredSub];
    }
    const groups=new Map();
    for(const row of rawRows){
      const previousOwner=row.variantId && priorOwners.get(row.variantId);
      if(previousOwner && row.leafId && row.leafId!==previousOwner)throw Error('正文段号已属于另一个词条：'+row.variantId);
      row.leafId ||= previousOwner;
      const clause=splitPrerequisiteClauses(row.prerequisite).map(s=>/^(?:适用)?地域(?:为|[：:])\s*(.+)$/u.exec(s)?.[1]).find(Boolean);
      row.receiptRegion=directory.infer(row.regionConstraint || clause) || regionId;
      const name=row.objectName?.trim() || rawStem;
      const key=JSON.stringify([row.leafId || null,row.leafId ? '' : name,regional ? row.receiptRegion : null]);
      if(!groups.has(key))groups.set(key,{groupStem:name,groupRows:[]});
      const group=groups.get(key);
      if(row.objectName && group.groupStem!==name)throw Error('同一词条编号写了不同的对象名：'+row.leafId);
      group.groupRows.push(row);
    }

    let folderParentId;
    for(const [i,name] of folders.entries()){
      const id=compactSourceId('dir-'+shortKey(layer+'/'+folders.slice(0,i+1).join('/')),'category');
      const existing=categories.get(id);
      if (existing && (existing.name!==name || existing.parentId!==folderParentId)) throw Error('两个文件夹的编号冲突：'+path);
      categories.set(id,{id,name,layer,...(regional && {environmentKind:'folder'}),...(folderParentId?{parentId:folderParentId}:{})});folderParentId=id;
    }

    for (const { groupStem: stem, groupRows } of groups.values()) {
      const groupPath=groups.size>1 ? path+'#'+stem+'#'+groupRows[0].receiptRegion : path;
      const rows = groupRows.flatMap(row=>{
        const local=row.receiptRegion;
        const spec=localCalendar(local);
        return expandNonEventMultiDateRow({...row,receiptRegion:local},layer,stem,spec,directory.aliases).flatMap(r=>expandMultiClockRow(r,layer,stem,spec));
      });
      const leafKeywords = parseKeywordList(rows.map(r => r.activationKeywords).filter(Boolean).join('、'));
      const parentId = folderParentId;
      const leaf=resolveLeafId({rows,path:groupPath,stem,layer,previous:previousFragments,reserved:leafNames,pathKey});
      if(leafNames.has(leaf)||categories.has(leaf))throw Error('两个词条使用同一编号：'+groupPath+'。请给其中一篇写入独立的“词条编号”。');
      leafNames.set(leaf,groupPath);
      categories.set(leaf,{
        id:leaf,
        name:stem,
        layer,
        ...(parentId?{parentId}:{}),
        ...(regional && {environmentKind:'subject'}),
        ...(leafKeywords.length?{activationKeywords:leafKeywords}:{}),
      });
      let basePresent=false;
      for(const row of rows){
        const rowRegionId=row.receiptRegion;
        registerRegionChain(rowRegionId);
        const label=row.title||row.objectName||stem;
        const id=row.variantId||compactSourceId(leaf+(label===stem?'-body':'-'+shortKey(label)),'fragment');
        if(fragmentIds.has(id))throw Error('同名正文分支需要单独的版本编号：'+groupPath+' / '+label);
        fragmentIds.add(id);
        const pending=[];
        const rules=conditionsFor(row,row.body,layer,pending,rowRegionId,leafKeywords.length>0,localCalendar(rowRegionId),directory);
        const fragment={id,title:label,categoryId:leaf,regionId:rowRegionId,body:row.body,sourcePath:path,...rules};
        if(regional){
          fragment.subjectName=stem;
          const base=!basePresent && !row.variantId && isEnvironmentBase(fragment);
          fragment.environmentRole=base?'base':'slice';
          if(base)basePresent=true;
          else fragment.sliceLabel=row.title || '';
        }
        fragments.push(fragment);
        audit?.({id,sourcePath:path,title:label,hasReferences,pending});
      }
    }
  }
  return {format:'living-japan-materials',schemaVersion:1,mapId,authorId,workId,version,title,...(calendarSpec && {worldCalendar:calendarSpec}),categories:[...categories.values()],regions:[...regions.values()],fragments,bindings:[]};
}
