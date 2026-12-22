import { jumpLabel } from './jump-label.js';
import {createCalendarArea,deeperCalendarArea,isFolderCalendar} from './calendar-area.js';
import {weatherHue} from './material-labels.js';
import { esc } from './dom.js';
import {suggestedConditions,trialNotice} from './material-trial.js';
import {diagnosticResults} from './diagnostic-results.js';
import {bindingsByPlace} from '../src/reading-data.js';
import { storyPeriods } from '../src/story-time-nodes.js';
import {calendarWeatherLabels,weatherCalendar,gregorianPreset,usesDefaultGregorianPeriods} from '../src/gregorian-preset.js';
import {environmentBindingState,environmentSubjectKey} from '../src/material-subject-targets.js';
import {publishedAddress} from '../src/material-numbers.js';
import {isPausedBoardRegion} from '../src/board-region-containers.js';
import {regionIdsForPlace,regionMember} from '../src/region-groups.js';
import { eventPlanningWindow, eventOccurrence, eventPhaseParagraphs, eventLeadPriority, supersededCalendarEvents, evaluateMaterialWindow } from '../src/material-leaf-import.js';
import { calendarDayNumber, calendarMonthDays, calendarMonthPart, calendarShift, calendarWeekday, calendarWeekLength } from '../src/material-calendar-axis.js';
import {fitsLocalCalendar,hasCalendarCycle,realmMaterialVisible,resolveWorldCalendar} from '../src/world-calendar.js';
import {availableCalendarViews,calendarPlaceLabel,calendarScopePath,calendarLabel} from '../src/calendar-scopes.js';
import {calendarPresetTitle} from './realm-calendar-name.js';
import {calendarSeasonKey,daylightLabel} from '../src/realm-daylight.js';
import {calendarSeasons} from '../src/calendar-seasons.js';
import {refreshTrialSelection,selectedCalendarWeather,trialSeasonDate} from '../src/calendar-sandbox.js';
import {showChange,pointNext} from './guide-feedback.js';
import { evaluateConditionWindow, weatherTypeIds,weatherStateForIds } from '../src/material-conditions.js';
import { listPlaceExclusiveEntries } from '../src/place-exclusive-entries.js';
import { calendarFocusPlace, placeAdministrativeIdentity } from '../src/place-admin-context.js';
import { foldSmartKey } from '../src/smart-name-folding.js';
import { registeredActivationNames, surfaceNameOf } from '../src/place-surface-names.js';
import { requiresEventVenue, createEventVenueIndex, matchSceneEventVenues, matchesVenueType, venueKey } from '../src/event-venues.js';
import { venueAtEntity } from '../src/material-venue-gates.js';
import { currentVenueScopes } from '../src/venue-links.js';
import { placeTextGroupBlockReason } from '../src/living-area-expansion.js';
import { isHiddenPlace } from '../src/place-hidden.js';
import {playerAdultVisibility} from '../src/player-adult-visibility.js';
import { placeParentContexts } from '../src/place-identities.js';

// LJ-R2-STORY-CALENDAR: the calendar's trial belongs only to its visible window.
const WEEK = ['周日','周一','周二','周三','周四','周五','周六'];
const COMMON_YEAR = 2001;
const pad = n => String(n).padStart(2,'0');
const key = d => `${d.year || ''}-${d.month}-${d.day}`;
function utc(d){
  const date=new Date(0), year=d.year || COMMON_YEAR;
  // Years beyond Date's range keep the same weekday and leap-year pattern every 400 years.
  date.setUTCFullYear(year<=270000?year:2000+year%400,d.month-1,d.day || 1);
  return date;
}
const clock = minutes => ({minutes,hour:Math.floor(minutes/60),minute:minutes%60});
const stamp = text => {const [h,m]=text.split(':').map(Number);return clock(h*60+m);};
// LJ-R63-CALENDAR: calculations, cells and trial text follow the same local calendar.
const monthLabel=(m,spec)=>spec?.months?.[m-1]?.name || m+'月';
const dayLabel=(date,spec)=>monthLabel(date.month,spec)+date.day+'日';
export function shiftCalendarDate(date, days=0, months=0, spec) {
  const count=spec?.months?.length;
  if(count) {
    const index=date.month-1+months;
    const start=months?{year:date.year?date.year+Math.floor(index/count):null,month:(index%count+count)%count+1,day:1}:date;
    return calendarShift(start,days,spec);
  }
  const value=utc(date);
  const baseYear=value.getUTCFullYear();
  if(months){value.setUTCDate(1);value.setUTCMonth(value.getUTCMonth()+months);}
  value.setUTCDate(value.getUTCDate()+days);
  return {year:date.year?date.year+value.getUTCFullYear()-baseYear:null,month:value.getUTCMonth()+1,day:value.getUTCDate()};
}
export function calendarMonth(year,month,weekdayShift=0,spec){
  if(spec?.months?.length || spec?.weekMode && spec.weekMode!=='seven_day'){
    const length=calendarWeekLength(spec);
    const at=calendarWeekday({year:year || COMMON_YEAR,month,day:1},spec);
    const offset=length && at!=null?(at+weekdayShift+(spec.weekMode==='custom_cycle'?0:6))%length:0;
    return {offset,days:Array.from({length:calendarMonthDays(year || COMMON_YEAR,month,spec)},(_,i)=>({year,month,day:i+1}))};
  }
  const first={year,month,day:1}, offset=(utc(first).getUTCDay()+weekdayShift+6)%7;
  const days=shiftCalendarDate(first,-1,1).day;
  return {offset,days:Array.from({length:days},(_,i)=>({...first,day:i+1}))};
}
function weekdayShift(state){
  const day=state.date;
  if (state.calendarSpec) {
    const length=calendarWeekLength(state.calendarSpec);
    const at=day?.day && calendarWeekday({...day,year:COMMON_YEAR},state.calendarSpec);
    return !day?.year && at!=null && length && Number.isInteger(state.weekday?.exact)?(state.weekday.exact-at+length)%length:0;
  }
  return !day?.year && day?.day && Number.isInteger(state.weekday?.exact)
    ? (state.weekday.exact-utc(day).getUTCDay()+7)%7 : 0;
}
function datedState(date, base, at, shift){
  const spec=base.calendarSpec;
  if (spec) {
    const length=calendarWeekLength(spec);
    const value=calendarWeekday({...date,year:date.year || COMMON_YEAR},spec);
    const day=length && value!=null?(value+shift)%length:null;
    const label=spec.weekMode==='custom_cycle'?spec.weekNames?.[day]:WEEK[day];
    return {...base,date:{...date,precision:'day',season:calendarSeasonKey(spec.months?.[date.month-1]?.season) || undefined,monthPart:calendarMonthPart(date,spec)},
      weekday:day==null?null:{exact:day,weekdays:[day],label},effectiveWeekday:day,clockEndpoint:at};
  }
  const weekday=(utc(date).getUTCDay()+shift)%7;
  return {...base,date:{...date,precision:'day',monthPart:Math.min(2,Math.floor((date.day-1)/10))},
    weekday:{exact:weekday,weekdays:[weekday],label:WEEK[weekday]},effectiveWeekday:weekday,
    clockEndpoint:at};
}
const periodic = entry => entry.enabled!==false && !entry.withdrawn && entry.body?.trim() &&
  !entry.activationKeywords?.length && ['months','monthParts','weekdays','daysOfMonth','startDate','endDate'].some(key=>entry.conditions?.[key]?.length);

// LJ-CALENDAR-EVENT-ID · 目录标色、活动替代和近期合并都随对象编号。
const annualDirectory=publishedAddress('EV_D000035');
const markLabels={annual:'年中行事',festival:'节庆活动',local:'本地点活动',notice:'节前预告'};
function ongoingPlaceWindow(c,year,spec) {
  if(c.weekdays?.length || c.daysOfMonth?.length)return false;
  if(!c.startDate || !c.endDate)return Boolean(c.months?.length || c.monthParts?.length);
  const point=(text,y)=>{const [month,day]=text.split('-').map(Number);return calendarDayNumber({year:y,month,day},spec);};
  return point(c.endDate,year+(c.endDate<c.startDate?1:0))-point(c.startDate,year)+1>7;
}

function forecastDates(event, start, end, upcoming, story, shift, startsAfterAnchor) {
  const schedule=event.venueOrAttached!==false && event.eventPreview?.planning;
  const conditions=Object.fromEntries(['months','monthParts','weekdays','startDate','endDate','daysOfMonth']
    .filter(k=>event.dayConditions?.[k]?.length).map(k=>[k,event.dayConditions[k]]));
  if (!schedule?.weekdays?.length && !Object.keys(conditions).length) return null;
  const within=new Set(upcoming.map(key)), visible=[], nextRun=[];
  let restricted=false, firstFutureEnded=false, inFuture=startsAfterAnchor;
  const yearDays=story.calendarSpec?.months?.reduce((total,m)=>total+m.days,0) || 366;
  for(let offset=0;offset<=yearDays;offset++){
    const day=shiftCalendarDate(start,offset,0,story.calendarSpec);
    const id=key(day),state=datedState(day,story,clock(720),shift);
    if(within.has(id))inFuture=true;
    const valid=(!schedule || eventPlanningWindow(schedule,{calendar:event.dateWindow,conditions},state)) &&
      evaluateConditionWindow(conditions,state,{leadMinutes:0}).matched;
    if(valid && within.has(id))visible.push(day);
    if(valid && inFuture && !firstFutureEnded)nextRun.push(day);
    if(!valid){restricted=true;if(nextRun.length)firstFutureEnded=true;}
    if(id===key(end))break;
  }
  return restricted ? (visible.length?visible:nextRun) : null;
}
export function calendarForecast({month,anchor,story={},events=[],entries=[],calendarSegments=[],byDay=new Map(),venueReminders=false,mentionedEventId}){
  const spec=story.calendarSpec;
  const shift=weekdayShift(story),grid=calendarMonth(month.year,month.month,shift,spec),dots=new Set(),marks=new Map(),ongoing=new Map(),list=[];
  const dates=new Map(grid.days.map(d=>[key(d),d])), missingPhaseBodies=new Set();
  const upcoming=anchor?.day?Array.from({length:8},(_,i)=>shiftCalendarDate(anchor,i,0,spec)):[];
  for(const d of upcoming)dates.set(key(d),d);
  const locals=entries.filter(e=>periodic(e) && fitsLocalCalendar(story,e));
  for(const [id,day] of dates){
    const saved=byDay.get(id);
    if(saved)continue;
    const state=datedState(day,story,story.clockEndpoint || null,shift),rows=[],leadPriorities=new Map();
    for(const f of events){
      if(f.eventPreview?.requiresYear&&!day.year)continue;
      const schedule=f.venueOrAttached!==false && f.eventPreview?.planning;
      const fragment={title:f.title,calendar:f.dateWindow,eventPreview:f.eventPreview,conditions:f.dayConditions,environmentRole:f.environmentRole};
      if((f.subjectConditions || f.subjectCalendar) && !evaluateMaterialWindow({subjectConditions:f.subjectConditions,
        subjectCalendar:f.subjectCalendar},state,{calendarSegments}).matched)continue;
      const {phase,planning,reason}=eventOccurrence(fragment,state,calendarSegments,{venue:f.venueOrAttached!==false,overview:true,keyword:mentionedEventId!=null && mentionedEventId===f.id});
      if(!phase || phase.stage==='after' || (reason && !(reason==='floating_session' && !state.clockEndpoint)))continue;
      const preview=phase.stage==='before';
      if(venueReminders && (preview || phase.startOffset>0 || planning?.stage==='before' || reason))continue;
      let leadRank;
      if(preview){
        const chapters=eventPhaseParagraphs(phase,f.body);
        if(!chapters && f.lazyPackageId)missingPhaseBodies.add(f.lazyPackageId);
        if(typeof f.body==='string' && !f.body.trim() && !f.lazyPackageId)continue;
        leadRank=eventLeadPriority(f,chapters);
        const group=f.subjectKey || f.id;
        leadPriorities.set(group,Math.max(leadRank,leadPriorities.get(group) ?? -1));
      }
      const start=shiftCalendarDate(day,phase.startOffset,0,spec),end=shiftCalendarDate(day,phase.endOffset,0,spec);
      const span=planning?.endOffset-planning?.startOffset+1 || phase.endOffset-phase.startOffset+1;
      const isOngoing=span>7 && (Boolean(schedule) || !f.dayConditions?.weekdays?.length);
      const color=preview?'notice':f.annual?'annual':'festival';
      rows.push({id:f.id,title:f.title,location:f.location,priority:f.priority ?? 2,preview,leadRank,start,end,startOffset:phase.startOffset,event:f,
        ongoing:isOngoing,color,kind:markLabels[color]});
    }
    for(const entry of locals){
      const {startTime,endTime,...dateConditions}=entry.conditions;
      const c=state.clockEndpoint ? entry.conditions : dateConditions;
      if(evaluateConditionWindow(c,state,{allowUnknownWeather:true}).matched)
        rows.push({id:entry.id,title:entry.title,supersededEventIds:entry.supersededEventIds,priority:0,kind:'本地点活动',color:'local',ongoing:ongoingPlaceWindow(c,day.year || COMMON_YEAR,spec),hours:startTime && endTime?startTime+'–'+endTime:''});
    }
    const muted=supersededCalendarEvents(new Set(rows.map(r=>r.event?.sourceId)),rows.flatMap(r=>r.supersededEventIds || []));
    byDay.set(id,rows.filter(r=>!muted.has(r.event?.sourceId) && (!r.preview || r.leadRank===leadPriorities.get(r.event.subjectKey || r.id))));
  }
  for(const [id,day] of dates){
    const rows=byDay.get(id), colors=new Set();
    for(const row of rows){
      if(row.ongoing){if(day.month===month.month && !row.preview)ongoing.set(row.id,row);continue;}
      colors.add(row.color);
    }
    if([...colors].some(color=>color!=='notice'))dots.add(id);
    if(colors.size)marks.set(id,[...colors]);
  }
  const scheduled=new Map();
  for(const date of upcoming){
    for(const item of byDay.get(key(date)) || []){
      if(item.ongoing)continue;
      const id=JSON.stringify([item.id,item.start?key(item.start):'local',item.end && key(item.end)]);
      const existing=scheduled.get(id);
      if(existing){
        if(!item.preview && item.start && !existing.noticeAtAnchor){existing.kind=item.kind;existing.color=item.color;}
        if(!item.start && key(existing.dates.at(-1))!==key(date))existing.dates.push(date);
        continue;
      }
      const specific=item.start && forecastDates(item.event,item.start,item.end,upcoming,story,shift,
        item.startOffset+upcoming.indexOf(date)>=0);
      if(specific && !specific.length)continue;
      const {event,startOffset,...display}=item;
      const row={...display,noticeAtAnchor:item.preview && key(date)===key(anchor),specific:Boolean(specific),date:specific?.[0] || item.start || date,dates:specific || [item.start || date]};
      list.push(row);scheduled.set(id,row);
    }
  }
  list.sort((a,b)=>a.priority-b.priority);
  return {grid,dots,marks,ongoing:[...ongoing.values()],list,missingPhaseBodies};
}

// LJ-R62-CALENDAR-AREA: district announcements never enter the scene's trial inputs.
export function regionalCalendarDays(events,month,story,calendarSegments) {
  const byDay=new Map();
  if(!events.length)return byDay;
  calendarForecast({month,anchor:month,story,calendarSegments,events,byDay,venueReminders:true});
  const result=new Map();
  for(const [id,rows] of byDay){
    const items=new Map();
    for(const row of rows){
      for(const scope of row.event.districts){
        const subjectKey=row.event.subjectKey || row.id;
        const group=JSON.stringify([subjectKey,scope.district]);
        if(!items.has(group))items.set(group,{...scope,subjectKey,title:row.event.subjectName || row.title,
          ongoing:row.ongoing,sourceId:row.id,packageId:row.event.packageId,venues:new Map()});
        const item=items.get(group);
        item.ongoing &&= row.ongoing;
        if(scope.venue)item.venues.set(foldSmartKey(scope.venue),scope.venue);
        else item.whole=true;
      }
    }
    if(items.size)result.set(id,[...items.values()].map(({venues,...item})=>({...item,venue:[...venues.values()].join('、')}))
      .sort((a,b)=>Number(a.ongoing)-Number(b.ongoing) || Number(b.local)-Number(a.local) ||
      a.district.localeCompare(b.district,'zh-CN')));
  }
  return result;
}

const surroundingLabel=area=>area.nearbyLabel || area.region+(area.local?'其他地区':'');
// LJ-PILOT-CALENDAR · 日期两侧仅表示地域，数字下方只排当天的活动类别。
function areaDayMarks(rows,area,visibleSides) {
  const labels=[];
  function side(local){
    if(!rows.some(row=>row.local===local && !row.ongoing))return '';
    const name=local?area.local:surroundingLabel(area);
    labels.push(name+'有活动');
    visibleSides.add(local);
    return `<em aria-hidden="true" class="lj-cal-side is-${local?'near':'far'}"><i class="lj-cal-mark" data-tone="nearby"></i></em>`;
  }
  const html=side(true)+side(false);
  return {labels,html};
}

function areaDayList(area,days,date,events,spec,visibleSides) {
  if(!area || !days.size)return '';
  const here=area.local, there=surroundingLabel(area);
  const today=events.filter(r=>!r.ongoing),long=events.filter(r=>r.ongoing);
  const areaKey=(local,name)=>name && visibleSides.has(local)
    ? `<span class="${local?'is-near':'is-far'}${today.some(r=>r.local===local)?' is-today':''}"><i class="lj-cal-mark" data-tone="nearby"></i>${esc(name)}</span>`
    : '';
  const legend=visibleSides.size || today.length
    ? `<div class="lj-cal-area-key">${areaKey(true,here)}${areaKey(false,there)}<span>周边活动${today.length?' · '+today.length:''}</span></div>`
    : '';
  const render=row=>{
    const whole=row.whole?(/市$/u.test(row.district)?'全市':/区$/u.test(row.district)?'全区':'全域'):'';
    const venue=whole+(row.venue?(whole?' · 会场':'到')+'「'+esc(row.venue)+'」':'');
    return `<div data-cal-area-event="${esc(row.sourceId)}"><strong>${esc(row.district)}</strong><span>${esc(row.title)} <span class="lj-cal-venue">${venue}</span></span></div>`;
  };
  const list=rows=>`<div class="lj-cal-area-list" tabindex="0" aria-label="${esc(dayLabel(date,spec))}各地活动">${rows.map(render).join('')}</div>`;
  return legend+(today.length?list(today):'')+(long.length?`<details class="lj-cal-area-ongoing"><summary>附近长会期参考·${long.length}</summary>${list(long)}</details>`:'');
}

export function enabledCalendarEvents(engine,settings,place,preparedContexts,overrides,areaPreview){
  const library=engine.data.materialLibrary;
  if(!library||settings.masterEnabled===false||settings.layers?.EV===false)return [];
  place=calendarFocusPlace(place,engine.data.canonicalPlaceContexts?.adminNodes);
  const realm=resolveWorldCalendar(engine.data,place);
  const folderMode=isFolderCalendar(engine.data);
  const folder=folderMode && (areaPreview?.area || createCalendarArea(engine.data,place));
  const admin=placeAdministrativeIdentity(place,engine.data);
  const area=new Set([...(admin?.path || []).map(node=>node.name || node.label),
    ...(place?.adminNodes || []).map(node=>node.name || node.label),
    ...(place?.adminPath || []).filter(node=>typeof node==='string'),
    ...(place?.isAdministrative?String(place.name || '').split(/\s+/):[])].filter(Boolean).map(name=>foldSmartKey(name)));
  const enabled=entity=>!isHiddenPlace(entity,settings.hiddenPlaceIds,engine.data) && !isPausedBoardRegion(entity,settings) &&
    settings.groups?.['LJ_ADMIN_PLACE_'+entity?.id]!==false;
  const visibleMember=entity=>enabled(entity) && areaPreview?.acceptsPlace?.(entity)!==false;
  const contexts=(preparedContexts || (place?[{entity:place},...placeParentContexts(place,engine.data).map(entity=>({entity,attachedOnly:true}))]:[]))
    .filter(({entity})=>enabled(entity));
  const direct=contexts.filter(row=>!row.attachedOnly && !row.climateOnly).map(row=>row.entity).filter(Boolean);
  const byPlace=bindingsByPlace(engine.data);
  const siteFor=entity=>{
    const regions=new Set(realm.isolationRegionIds);
    for(const id of regionIdsForPlace(engine.data,entity,library))regions.add(id);
    return {entity,regions,links:byPlace.get(entity.id)};
  };
  const sites=direct.map(siteFor);
  const district=contexts.find(row=>row.climateOnly && row.entity?.id===place?.id)?.entity;
  const localArea=district && siteFor(district);
  // Parent places can describe the area, but only direct stops supply manual links.
  const linked=sites.filter(site=>site.links);
  const venuesForScene=matchSceneEventVenues(createEventVenueIndex(library),engine.data,[],{activeAdministrativeContext:place?.isAdministrative?place:null},contexts);
  const venueHere=venueAtEntity(venuesForScene,direct.map(row=>row.id));
  // 只认本级行政区命中的整区活动，不给它附加场馆类型或地点手挂。
  const districtEvents=localArea && venuesForScene.byEntity.get(district.id);
  const rows=[];
  for(const item of engine.data.packages){
    if(item.layer!=='EV'||!item.materialFragmentId||!engine.packageEnabled(item,settings))continue;
    const f=library.fragments[item.materialFragmentId];
    if((!f?.calendar?.start && !f?.eventPreview?.planning)||f.pendingCondition)continue;
    if(!realmMaterialVisible(realm,f,library.categories?.[f.categoryId]))continue;
    if(folder && !folder.corresponds(f,true))continue;
    const typed=Boolean(f.venueTypeIds?.length);
    const scopes=f.eventPreview?.venueScopes || [], venues=f.eventPreview?.placeNames || [];
    const regionName=library.regions?.[f.regionId]?.name;
    const requiresVenue=requiresEventVenue(f,'EV');
    const automatic=!requiresVenue && (f.dateTrigger || typed);
    const anywhere=!f.regionId || f.regionId==='@any';
    const national=automatic && anywhere && !typed && !scopes.length && !venues.length;
    const sameFolder=!folder || folder.corresponds(f);
    const eligible=typed?sites.filter(site=>matchesVenueType(f,site.entity,library)):sites;
    const inRegion=site=>anywhere || site.regions.has(f.regionId) || !library.regions?.[f.regionId]?.scopeKind && !site.regions.size && (
      folderMode ? folder?.path.includes(f.regionId) : regionName && area.has(foldSmartKey(regionName)));
    const regional=automatic && sameFolder && (!typed && (anywhere || localArea && inRegion(localArea)) || eligible.some(inRegion));
    const onsite=place && sameFolder && (eligible.find(site=>venueHere(f,site.entity.id) &&
      (inRegion(site) || !library.regions?.[f.regionId]?.scopeKind && !typed && !site.regions.size)) ||
      (!typed && districtEvents?.has(f.id) && inRegion(localArea) && localArea));
    const attached=sameFolder && linked.find(site=>{
      const state=environmentBindingState(site.links,f,library);
      if(!state.attached || state.paused || !inRegion(site))return false;
      if(typed && !eligible.includes(site))return false;
      return !requiresVenue || venueHere(f,site.entity.id);
    });
    let location=null;
    if(onsite){
      const here=onsite.entity;
      const names=new Set([surfaceNameOf(here),...registeredActivationNames(here),...area].filter(Boolean).map(venueKey));
      const labels=currentVenueScopes(f,engine.data);
      for(const scope of labels){
        const region=(scope.area || []).map(name=>foldSmartKey(name));
        const sameArea=region.length && region.every(part=>area.has(part));
        const anchored=(scope.anchors || []).find(name=>names.has(venueKey(name)));
        const named=sameArea && (scope.names || []).find(name=>names.has(venueKey(name)));
        if(anchored && (!region.length || !area.size || area.has(region[0])) || named){location=anchored || named;break;}
        if(sameArea && !location)location=scope.area.at(-1);
      }
      if(!labels.length)location=venues.find(name=>names.has(venueKey(name))) || (!venues.length && regionName && area.has(foldSmartKey(regionName))?regionName:null);
      if(!location)location=surfaceNameOf(here);
    }
    if(!location && attached)location=surfaceNameOf(attached.entity) || '本地';
    if(!location && regional){
      if(typed)location=surfaceNameOf(eligible.find(inRegion)?.entity) || regionName || '本地';
      else if(national)location='不限地区';
      else {
        const linked=f.eventPreview?.placeLinks?.length || scopes.some(scope=>scope.links?.length);
        const host=linked?currentVenueScopes(f,engine.data).find(scope=>scope.anchors?.length)?.anchors[0]:venues[0];
        location=host || calendarPlaceLabel(engine.data,library.regions?.[f.regionId]) || '本地';
      }
    }
    const nearby=!location && areaPreview?.area && (scopes.length || venues.length || (folderMode || library.regions?.[f.regionId]?.memberIds?.length) && automatic);
    // Judge a nearby event by its own venue. It is never part of this scene's prompt.
    const acceptSite=typed ? row=>matchesVenueType(f,row,library) && !isHiddenPlace(row,settings.hiddenPlaceIds,engine.data) : null;
    const districts=nearby?areaPreview.area.classify(f,acceptSite,visibleMember):[];
    if(!location && !districts.length)continue;
    const override=overrides?.records?.['P/'+item.id];
    const custom=typeof override?.body==='string';
    if(custom && !override.body.trim())continue;
    const dateWindow=f.calendar && {...f.calendar,event:true,...(custom?{phaseParagraphs:undefined}:{})}, dayConditions=f.conditions || {};
    let category=library.categories?.[f.categoryId];
    const subjectKey=category?environmentSubjectKey(category,f):f.id;
    if (Object.hasOwn(f,'subjectParentId')) category=library.categories?.[f.subjectParentId];
    while(category?.parentId)category=library.categories[category.parentId];
    const annual=national || category?.id===annualDirectory;
    const entry={id:f.id,subjectKey,standingBody:f.standingBody,environmentRole:f.environmentRole,ownBody:f.ownBody,
      subjectConditions:f.subjectConditions,subjectCalendar:f.subjectCalendar,venueOrAttached:Boolean(onsite || attached || districts.length),
      sourceId:f.officialEventSourceId || f.id,title:f.title,location,annual,priority:national?2:1,eventPreview:f.eventPreview,dateWindow,dayConditions,get body(){return custom?override.body:f.body || undefined;},lazyPackageId:!custom && f.sharedBodyRef?.hasText?item.id:null};
    if(location)rows.push(entry);
    else if(custom || f.sharedBodyRef?.hasText || f.body?.trim()) {
      entry.districts=districts;
      entry.subjectName=f.subjectName;
      entry.packageId=item.id;
      areaPreview.events.push(entry);
    }
  }
  return rows;
}

// LJ-R62-COMPACT-CALENDAR
export function calendarControls(state,weatherLabels,spec,ready=true) {
  const fmt=pt=>Number.isInteger(pt?.hour)&&Number.isInteger(pt?.minute)?pad(pt.hour)+':'+pad(pt.minute):'';
  const time=fmt(state?.clockEndpoint || state?.timeRange?.endPoint);
  const start=fmt(state?.timeRange?.start);
  const periods=spec?.customPeriods || [];
  const periodId=state?.clockEndpoint?.periodId;
  const selected=periods.find(p=>periodId?p.id===periodId:p.name===state?.periodName);
  const periodName=selected?.name;
  const realmId=state?.realmId || spec?.realmId || (spec?undefined:gregorianPreset.realmId);
  const civil=state?.calendarBase!=='free' && usesDefaultGregorianPeriods(realmId,spec);
  const shortcuts=civil?storyPeriods.filter(([name])=>!periods.some(p=>p.name===name)):[];
  const presets=periods.map(p=>
    `<button type="button" data-cal-time="${esc(p.startTime || 'period')}" data-cal-period="${esc(p.name)}" data-cal-period-id="${esc(p.id)}" aria-pressed="${p===selected}">${esc(p.name)}${p.startTime?' <b>'+esc(p.startTime)+'</b>':''}</button>`).join('')+
    shortcuts.map(([name,at])=>
      `<button type="button" data-cal-time="${esc(at)}" aria-pressed="${!selected && at===time}">${esc(name)} <b>${esc(at)}</b></button>`).join('');
  const sky=weatherCalendar(state,spec);
  const ids=weatherTypeIds(state?.weather,sky), id=ids[0];
  const choices=calendarWeatherLabels(sky,weatherLabels);
  const combined=ids.length>1 && ids.map(key=>choices.get(key)).join(' · ');
  const options=(combined?`<option disabled hidden selected>${esc(combined)}</option>`:'')+
    [...choices].map(([key,name])=>`<option value="${esc(key)}"${!combined && key===id?' selected':''}>${esc(name)}</option>`).join('');
  const color=id?`class="lj-condition-tag lj-weather-tag" style="--lj-weather-hue:${weatherHue(id,sky)}"`:'';
  const locked=ready?'':' inert';
  const light=daylightLabel(state);
  return `<div class="lj-peek-cell is-time"${locked}>
    <dt><label for="ljCalClock">当前时刻</label>${presets?'<button type="button" data-cal-presets aria-expanded="false" aria-controls="ljCalTimes">时段 ▾</button>':''}</dt>
    <dd>${periodName?esc(periodName)+' ':''}${start && start!==time?esc(start)+'–':''}<input id="ljCalClock" type="time" class="lj-cal-clock" data-cal-clock value="${time}"></dd>
    ${light?'<dd class="lj-cal-daylight">'+esc(light)+'</dd>':''}
    ${presets?'<dd class="lj-cal-presets" id="ljCalTimes" role="group" aria-label="快捷时段" hidden>'+presets+'</dd>':''}
  </div><div class="lj-peek-cell is-weather"${locked}>
    <dt><label for="ljCalWeather">天气状态</label></dt>
    <dd><select id="ljCalWeather" data-cal-weather ${choices.size?color:'disabled'}><option value="">${state?.missingCalendar?'历法未匹配':choices.size?'未指定':'未设天象'}</option>${options}</select></dd>
  </div>`;
}

function trialWeatherLink(count, source) {
  return count?'<button type="button" class="lj-button lj-cal-weather-detail" data-story-peek-action="diagnostic" data-cal-layer="TN">'+jumpLabel(source,'diagnostic','天气与环境·'+count)+'</button>':'';
}

const followsStory=realm=>realm?.calendarBase==='free' && !hasCalendarCycle(realm.calendarSpec);
// LJ-PILOT-CALENDAR-PRESET · 直达键保留历制，当前名称和编辑入口跟着同一处生效范围。
function calendarEditScope(data,realm,view,current,place){
  const regions=data.materialLibrary?.regions || {};
  const selectable=id=>id==='' || (id && (regions[id]?regions[id].scopeKind!=='direct' || regions[id].realmOverride:regionMember(data,id).available));
  if(view && selectable(view.scopeId))return view.scopeId;
  if(place){
    const local=place.trialVenue?place.adminNodeId:place.id;
    if((regions[local]?.realmOverride || place.realmOverride) && selectable(local))return local;
    const matched=regionIdsForPlace(data,place).findLast(id=>regions[id]?.realmOverride &&
      !realm.calendarConflicts?.includes(id) && resolveWorldCalendar(data,id).realmId===realm.realmId);
    if(matched)return matched;
  }
  if(current && selectable(current.scopeId))return current.scopeId;
  return Object.values(regions).find(r=>r.realmOverride?.worldCalendar && r.realmOverride.realmId===realm.realmId)?.id || '';
}
function calendarHeading(views,current,positions,scopeId,data){
  const name=v=>v && (v.calendarSpec?.name || calendarPresetTitle(v)===v.realmId)?calendarPresetTitle(v):'';
  const label=v=>{
    const path=v===current && scopeId!==v.scopeId?calendarScopePath(data,scopeId):v.path;
    return [name(v),path,calendarLabel(v.calendarSpec,v.calendarBase)].filter(Boolean).join(' · ');
  };
  const preset=name(current)?`<span class="lj-cal-preset" title="${esc(label(current))}">${esc(name(current))}</span>`:'';
  if(views.length<2)return '<strong>故事小日历'+preset+'</strong>';
  const civil=views.filter(v=>v.realmId==='gregorian' || v.calendarSpec?.cycleMode==='gregorian');
  const fictional=views.filter(v=>!civil.includes(v) && !followsStory(v));
  const free=views.filter(followsStory);
  const recent=[...positions.keys()].reverse();
  const primary=list=>{
    if(current && list.includes(current))return current;
    for(const id of recent){
      const previous=list.find(v=>v.realmId===id);
      if(previous)return previous;
    }
    return list[0];
  };
  const button=(v,text)=>v?`<button type="button" data-cal-view="${esc(v.realmId)}" aria-pressed="${v===current}" title="${esc(label(v))}">${text}</button>`:'';
  const left=civil.length ? button(primary(civil),'公历') : button(primary(free),'随剧情');
  const right=fictional.length ? button(primary(fictional),'架空历') : civil.length ? button(primary(free),'随剧情') : '';
  const menu=views.length>Number(!!left)+Number(!!right)?`<label class="lj-cal-chooser" title="${esc(current?label(current):'按地区选择历法')}">${preset}▾<select data-cal-views aria-label="按地区选择历法">
    ${views.map(v=>`<option value="${esc(v.realmId)}"${v===current?' selected':''}>${esc(label(v))}</option>`).join('')}
  </select></label>`:preset;
  return `<div class="lj-cal-views" role="group" aria-label="查看历法">${left}${right}${menu}</div>`;
}

export function createStoryCalendar(ui,weatherLabels,redraw){
  const counts=new WeakMap();
  function trialCounts(record){
    if(!counts.has(record)){
      const data=ui.engine.data;
      const shown=diagnosticResults(record,{data,placeById:id=>ui.bridge.catalog?.get?.(id)}).filter(r=>r.status==='injected');
      counts.set(record,{total:shown.length,weather:shown.filter(r=>r.layer==='TN').length});
    }
    return counts.get(record);
  }
  let material=null;
  let localConditions;
  function areaClock(){
    const story=localStory();
    return JSON.stringify([story.realmId,story.date,story.clockEndpoint || story.timeRange?.endPoint,story.periodName,story.weekday,story.weather]);
  }
  function areaLinks(record){
    if(!material?.area || !record)return '';
    const {primary,keep,adjusted={}}=material.area;
    const fragments=record.diagnostics?.materialPipeline?.selected || [];
    const ids=new Set(fragments.filter(r=>record.packageIds.includes(r.packageId)).map(r=>r.id));
    const targets=[...primary,...keep].filter(id=>ids.has(id));
    const other=Object.keys(adjusted).find(id=>ids.has(id) && !targets.includes(id));
    if(!targets.length && other)targets.push(other);
    return targets.map(id=>{
      const f=ui.engine.data.materialLibrary.fragments[id];
      const kept=keep.includes(id);
      const title=(adjusted[id] || f.sliceLabel || f.subjectName || material.name)+(kept && f.conditions?.startDate?' · '+f.conditions.startDate+' 至 '+f.conditions.endDate:'');
      return '<button type="button" class="lj-button" data-env-find="'+esc(id)+'">'+(kept?'保留 · ':'')+esc(title)+' ↓</button>';
    }).join('');
  }
  function locateProse(line){
    const prose=line?.closest('pre');
    if(prose){
      const box=prose.getBoundingClientRect(), row=line.getBoundingClientRect();
      const top=Math.max(box.top,prose.previousElementSibling.getBoundingClientRect().bottom);
      const padding=Math.max(15,Math.min(75,(box.bottom-top-row.height)/2));
      prose.scrollTop+=row.top-top-padding;
    }
    showChange(line || document.querySelector('.lj-cal-material'));
    pointNext(line || document.querySelector('[data-story-peek-action="close"]'));
  }
  function areaProse(record){
    const prompt=record.prompt || '这次没有资料输出。';
    if(!material?.area)return esc(prompt);
    const slots=[],sources=ui.engine.data.packages,seen=new Set(),offsets=new Map();
    const overrides=ui.bridge.store.read().livingJapanTextOverrides;
    for(const packageId of record.packageIds){
      const p=sources.find(row=>row.id===packageId);
      if(p?.layer!=='TN' || !p.materialFragmentId)continue;
      const text=ui.engine.resolveEffectiveBody(p,trial,overrides)?.body?.trim();
      if(!text || seen.has(p.materialFragmentId))continue;
      const offset=prompt.indexOf(text,offsets.get(text) || 0);
      if(offset===-1)continue;
      offsets.set(text,offset+text.length);
      seen.add(p.materialFragmentId);
      slots.push({offset,text,id:p.materialFragmentId,title:p.title,hit:material.ids.includes(packageId) || !!material.area.adjusted?.[p.materialFragmentId]});
    }
    let at=0,html='';
    for(const part of slots.sort((a,b)=>a.offset-b.offset || b.text.length-a.text.length)){
      if(part.offset<at)continue;
      html+=esc(prompt.slice(at,part.offset))+'<a href="#'+encodeURIComponent(part.id)+'" class="lj-env-line'+(part.hit?' is-hit':'')+'" data-env-fragment="'+esc(part.id)+'" title="回到词条 · '+esc(part.title||'查看原片')+'">'+esc(part.text)+'</a>';
      at=part.offset+part.text.length;
    }
    return html+esc(prompt.slice(at));
  }
  let trial=null, result=null, page=null, serial=0, cache=null, eventCache=null, request=null, full=null, expanded=false;
  let scope={}, planReady=null, pending=null, trialPlace=null, warmKey;
  const selectedPlace=()=>ui.regionGroups?.selectedPlace?.() || ui.state.selected;
  const placeKey=p=>p.id || JSON.stringify([p.adminNodeId,p.name || p.label,p.adminPath?.map(n=>n.id || n.name || n)]);
  const needsRefresh=()=>Boolean(trial && request && request.revision!==ui.savedRevision);
  const shared=ui.bridge.state || ui.state;
  // LJ-R77-CALENDAR-VIEW: each visited calendar keeps its own page and optional sandbox in this window.
  let live={},activePlace=null,chatPlace=null,view=null,choices,realm,chatRealm,positions=new Map();
  function clearSelection(){
    serial++;material=trial=result=page=cache=eventCache=request=full=planReady=pending=view=null;
    expanded=false;trialPlace=null;
  }
  function reset({keepParams=false}={}){
    if(!keepParams && shared.diagnosticUi)shared.diagnosticUi.calendarParams=null;
    clearSelection();scope={};positions=new Map();
  }
  const selection=()=>({material,trial,result,page,request,full,expanded,trialPlace,scope,planReady,view});
  function restoreSelection(saved){
    ({material,trial,result,page,request,full,expanded,trialPlace,scope,planReady,view}=saved);
    cache=eventCache=warmKey=pending=null;
    const token=++serial;
    if(trial && !result && planReady)planReady.then(value=>{if(token===serial){result=value;redraw();}}).catch(()=>{});
  }
  // LJ-R22-CALENDAR-RESUME: hand off only the selected sandbox, including work still finishing.
  function suspendLayout(){
    shared.storyCalendar={...selection(),positions,choices};
    ++serial;pending=null;
  }
  function activateLayout(){
    if(!shared.storyCalendar)return;
    ({positions,choices}=shared.storyCalendar);
    restoreSelection(shared.storyCalendar);
  }
  function startPlan(input){
    refreshTrialSelection(input,realm,weatherLabels);
    request={...input,revision:ui.savedRevision,includeBodies:false};
    result=full=pending=null;
    planReady=ui.bridge.session.preview(undefined,{calendarTrial:request});
    redraw();
    return planReady;
  }
  async function refreshTrial(diag){
    if(diag)context(diag.restoredStoryState ?? diag.channels?.TN?.state,diag);
    if(!trial || !request || activePlace?.id!==request.placeId || realm.realmId!==trial.realmId){
      reset({keepParams:true});redraw();return null;
    }
    const token=++serial, wasExpanded=expanded;
    const plan=await startPlan(request);
    if(token!==serial)return null;
    result=plan;
    const updated=plan.diagnostics?.restoredStoryState;
    if(updated){
      const original=trial;
      trial={...updated,...localFields()};
      if(material?.initialTrial===original)material.initialTrial=trial;
      if(page && !calendarMonthDays(page.year,page.month,realm.calendarSpec))page=null;
    }
    if(wasExpanded)await resolveFullTrial();
    redraw();return result;
  }
  function location(diag={}){
    const match=diag.placeMatch, id=match?.directPlaceIds?.[0] || diag.livingAreaExpansion?.directPlaceIds?.[0];
    const evidence=match?.matches?.find(row=>row.id===id);
    chatPlace=diag.focusPlace || (id && (ui.engine.data.canonicalPlaceContexts?.rows?.[id] || ui.bridge.catalog?.get?.(id) ||
      {id,name:evidence?.displayName || id})) || match?.activeAdministrativeContext || null;
    const data=ui.engine.data,library=data.materialLibrary,revision=ui.bridge.viewRevision;
    if(!choices || choices.data!==data || choices.library!==library || choices.revision!==revision){
      choices={data,library,revision,views:availableCalendarViews(data)};
      if(view){
        view=choices.views.find(v=>v.realmId===view.realmId);
        if(!view)clearSelection();
      }
      positions.clear();
    }
    if(trialPlace?.fromChat && chatPlace && placeKey(chatPlace)!==placeKey(trialPlace.place))clearSelection();
    const mapPlace=selectedPlace();
    const simulatedPlace=!material?.inputTrial && material?.place;
    const focus=trial ? (trialPlace.fromChat && chatPlace || trialPlace.place) : (chatPlace || mapPlace || null);
    activePlace=view?view.place:material?.withoutPlace && !material.inputTrial?null:simulatedPlace || focus;
    const usingMap=Boolean(chatPlace && activePlace && chatPlace.id!==activePlace.id);
    const alternative=chatPlace && !view && !simulatedPlace && activePlace && (usingMap?chatPlace:mapPlace?.id!==chatPlace.id && mapPlace);
    chatRealm=chatPlace?resolveWorldCalendar(data,chatPlace):choices.views[0];
    if(!chatPlace && live.calendarSpec)chatRealm={realmId:live.realmId || live.calendarSpec.realmId,
      calendarSpec:live.calendarSpec,daylightProfile:live.daylightProfile || live.calendarSpec.daylightProfile,daylightRules:live.daylightRules};
    realm=activePlace?activePlace===chatPlace?chatRealm:resolveWorldCalendar(data,activePlace.trialVenue?activePlace.adminNodeId:activePlace)
      :view || (material?.withoutPlace && !material.inputTrial?choices.views[0]:chatRealm);
    return {place:activePlace,alternative:alternative || null,usingMap};
  }
  function changeView(id){
    if(!id || id===realm.realmId)return;
    const next=choices.views.find(v=>v.realmId===id);
    if(!next)return;
    positions.delete(realm.realmId);
    positions.set(realm.realmId,selection());
    const saved=positions.get(id);
    clearSelection();
    if(saved){restoreSelection(saved);positions.delete(id);}
    else if(chatRealm.realmId!==id)view=next;
    redraw();
  }
  function context(state,diag){
    live=state || {};
    const place=location(diag);
    const selected=choices.views.find(v=>v.realmId===realm.realmId);
    const currentScopeId=calendarEditScope(ui.engine.data,realm,view,selected,place.place);
    return {...place,state:current(),spec:realm.calendarSpec,view,currentScopeId,readOnly:Boolean(view && !view.place && !view.isDefault),
      heading:calendarHeading(choices.views,selected,positions,currentScopeId,ui.engine.data)};
  }
  function showChatPreview(record){
    if(!record)return;
    full=result=record;
    expanded=false;
  }
  function localFields(){
    return {calendarBase:realm?.calendarBase,calendarSpec:realm?.calendarSpec,realmId:realm?.realmId,
      missingCalendar:realm?.missingCalendar,daylightProfile:realm?.daylightProfile,daylightRules:realm?.daylightRules};
  }
  function localStory(){
    const compatible=chatRealm?.realmId===realm?.realmId;
    return {...(compatible?live:{}),...localFields()};
  }
  function current(){return trial || localStory();}
  function localSpec(){return realm?.calendarSpec || null;}
  function month(){
    const d=current().date, spec=localSpec();
    const start=spec?.months?.length?(trialSeasonDate(d,spec)?.months?.[0] || 1):new Date().getMonth()+1;
    return page || {year:d?.year || null,month:d?.month && d.month<=(spec?.months?.length || 12)?d.month:start,day:1};
  }
  function entries(settings){
    if(!activePlace || activePlace.trialVenue || isHiddenPlace(activePlace,settings.hiddenPlaceIds,ui.engine.data) || placeTextGroupBlockReason(settings,activePlace))return [];
    return listPlaceExclusiveEntries(ui,activePlace);
  }
  function correction(state){
    return state.weekdayCorrected ? `<p class="lj-cal-note" data-calendar-correction>文内字面：${esc(WEEK[state.scannedWeekday?.exact])} → 实际采用：${esc(WEEK[state.effectiveWeekday])}（${esc(state.date?.year)}公历）</p>` : '';
  }
  function overnight(state,local,diag){
    const conditions=local.filter(periodic).map(x=>x.conditions);
    for(const row of diag?.materialPipeline?.selected || []){
      const f=ui.engine.data.materialLibrary?.fragments?.[row.id];if(f?.conditions)conditions.push(f.conditions);
    }
    const w=state.effectiveWeekday ?? state.weekday?.exact;
    const names=state.calendarSpec?.weekMode==='custom_cycle'?state.calendarSpec.weekNames:WEEK;
    const recorded=[...(diag?.materialPipeline?.selected || []),...(diag?.placeExclusiveEntries?.selected || [])].some(row=>row.overnightFromPreviousDay);
    const matchesPrevious=c=>{if(!(c.startTime>c.endTime))return false;const match=evaluateConditionWindow(c,state,{leadMinutes:0});return match.matched&&match.overnightFromPreviousDay;};
    if(!calendarWeekLength(state.calendarSpec)||!Number.isInteger(w)||!Number.isInteger(state.clockEndpoint?.hour)||!(recorded||conditions.some(matchesPrevious)))return '';
    const at=state.clockEndpoint;
    return `<p class="lj-cal-note" data-calendar-overnight>${esc(names[w])} ${pad(at.hour)}:${pad(at.minute)} · 夜场归属前夜${esc(names[(w+names.length-1)%names.length])}</p>`;
  }
  function markup(state,settings,diag,display=context(state,diag)){
    const {spec,readOnly}=display, seasonal=spec?.cycleMode==='seasonal',free=followsStory(realm),hasGrid=!seasonal && !free;
    const now=display.state, d=now.date || {}, visibleMonth=month(), base=localStory();
    const active=trial?{...base,...trial,weekdayCorrected:false,weekday:null,...(d.day?datedState(d,{calendarSpec:spec},trial.clockEndpoint,weekdayShift(base)):{})}:base;
    const revision=ui.bridge.viewRevision,context=ui.engine.data.materialLibrary;
    const district=activePlace && activePlace===chatPlace ? diag?.placeMatch?.activeAdministrativeContext : null;
    const address=p=>p && [p.id,p.adminNodeId,p.adminPath?.map(n=>n.id || n),p.trialVenue?p.name:null];
    const addressKey=JSON.stringify([realm.realmId,realm.daylightProfile,realm.daylightRules,address(activePlace),address(district)]);
    if(!eventCache || eventCache.library!==context || eventCache.revision!==revision || eventCache.place!==activePlace?.id || eventCache.addressKey!==addressKey){
      const placeName=activePlace?.name || activePlace?.label || '';
      const overrides=ui.bridge.store?.read()?.[ui.engine.data.textOverrideKey];
      const area=deeperCalendarArea(createCalendarArea(ui.engine.data,activePlace),createCalendarArea(ui.engine.data,district));
      const nearby={area,events:[],acceptsPlace:playerAdultVisibility(ui).acceptsPlace};
      const events=hasGrid && !readOnly?enabledCalendarEvents(ui.engine,settings,activePlace,activePlace?.trialVenue?[{entity:activePlace}]:undefined,overrides,nearby):[];
      const local=hasGrid && !readOnly?entries(settings):[];
      eventCache={library:context,revision,place:activePlace?.id,addressKey,placeName,events,nearby,overrides,entries:local};
    }
    if (hasGrid && !readOnly && activePlace?.id && (diag?.placeMatch || diag?.restoredStoryState) && warmKey!==eventCache && ui.bridge.session?.prepareCalendarLocation) {
      const batch=warmKey=eventCache,windowScope=scope,id=activePlace.id;
      const current=()=>windowScope===scope && batch===eventCache && activePlace?.id===id;
      setTimeout(()=>{
        if(current())ui.bridge.session.prepareCalendarLocation(windowScope,id,current).then(contexts=>{
          if(!contexts || !current())return;
          const resolved=contexts.find(c=>c.entity?.id===id)?.entity;
          const area=deeperCalendarArea(batch.nearby.area,createCalendarArea(ui.engine.data,resolved));
          const refreshed={area,events:[],acceptsPlace:batch.nearby.acceptsPlace};
          batch.events=enabledCalendarEvents(ui.engine,settings,activePlace,contexts,batch.overrides,refreshed);
          batch.nearby=refreshed;
          cache=null;redraw();
        }).catch(()=>{}); // The requested trial retries a failed background read.
      },0);
    }
    const mentionedEventId=trial && material?.simulatedWord ? material.fragment?.id : undefined;
    const local=eventCache.entries,range=JSON.stringify([mentionedEventId,spec,visibleMonth.year,visibleMonth.month,weatherTypeIds(now.weather,weatherCalendar(realm)),now.clockEndpoint?.minutes,now.clockEndpoint?.periodId,weekdayShift(active)]);
    const {nearby}=eventCache;
    if(nearby.range!==range){
      nearby.range=range;
      nearby.days=regionalCalendarDays(nearby.events,visibleMonth,active,ui.engine.data.calendarSegments);
    }
    const signature=JSON.stringify([range,d.year,d.month,d.day]);
    if(!cache||cache.signature!==signature||cache.source!==eventCache){
      const byDay=cache?.range===range && cache.source===eventCache?cache.byDay:new Map();
      cache={signature,range,source:eventCache,byDay,value:!hasGrid?{grid:{days:[],offset:0},ongoing:[],list:[],missingPhaseBodies:[]}:calendarForecast({month:visibleMonth,anchor:d,story:active,events:eventCache.events,entries:settings.masterEnabled===false?[]:local,calendarSegments:ui.engine.data.calendarSegments,byDay,
        mentionedEventId})};
    }
    const frame=cache;
    const ids=[...frame.value.missingPhaseBodies];
    if(ids.length && !frame.phaseRead && ui.bridge.session?.ensureBodies){
      frame.phaseRead=ui.bridge.session.ensureBodies(ids).then(changed=>{
        if(changed && cache===frame){cache=null;redraw();}
      }).catch(()=>{}); // Explicitly opening the trial retries an unavailable body.
    }
    const {grid,marks,ongoing,list}=frame.value;
    const seasonOnly=!d.month && spec?.months?.length && trialSeasonDate(d,spec)?.season;
    const label=(seasonOnly?'浏览 · ':'')+(visibleMonth.year?visibleMonth.year+'年':'')+monthLabel(visibleMonth.month,spec);
    const record=needsRefresh()?null:full || result;
    const issued=new Set(record?.packageIds || []);
    const activeDiag=record?.diagnostics || (!view && !trial && activePlace===chatPlace && diag);
    const selected=new Set((activeDiag?.materialPipeline?.selected || []).map(row=>row.id));
    const shown=new Set(nearby.events.filter(row=>issued.has(row.packageId) || selected.has(row.id)).map(row=>row.subjectKey));
    const regionalRows=date=>{
      const id=key(date), rows=nearby.days.get(id);
      if(!rows)return [];
      const today=date.day===d.day && date.month===d.month && date.year==d.year;
      const local=new Set(frame.byDay.get(id)?.map(row=>row.event?.subjectKey));
      return rows.filter(row=>!local.has(row.subjectKey) && !(today && shown.has(row.subjectKey)));
    };
    const visibleSides=new Set(), visibleKinds=new Set(), selectedKinds=new Set();
    const days=grid.days.map(date=>{
      const dayMarks=marks.get(key(date)) || [];
      const colors=Object.keys(markLabels).filter(kind=>dayMarks.includes(kind));
      const selectedDay=date.day===d.day && date.month===d.month && date.year==d.year;
      for(const kind of colors) {
        visibleKinds.add(kind);
        if(selectedDay)selectedKinds.add(kind);
      }
      const eventIds=(cache.byDay.get(key(date)) || []).map(row=>row.id);
      const sides=areaDayMarks(regionalRows(date),nearby.area,visibleSides);
      const labels=colors.map(c=>markLabels[c]).concat(sides.labels).join('、');
      const name=esc(dayLabel(date,spec)+(labels?'，'+labels:''));
      const icons=colors.map(c=>`<i class="lj-cal-mark" data-tone="${c}"></i>`).join('');
      return `<button type="button" data-cal-day="${date.day}"${readOnly?' disabled':''} data-cal-event-ids="${esc(JSON.stringify(eventIds))}" aria-label="${name}"${labels?` title="${name}"`:''} aria-pressed="${selectedDay}" class="${colors.includes('notice')?'has-notice':colors.length?'has-event':''}"><span>${date.day}</span>${sides.html}<b aria-hidden="true">${icons}</b></button>`;
    }).join('');
    const legend=Object.entries(markLabels).filter(([tone])=>visibleKinds.has(tone))
      .map(([tone,name])=>`<span${selectedKinds.has(tone)?' class="is-today"':''}><i class="lj-cal-mark" data-tone="${tone}"></i>${name}</span>`).join('');
    const sustained=ongoing.length?`<details class="lj-cal-season"><summary>当季持续 / 会期参考 · ${ongoing.length}</summary>${ongoing.map(r=>`<div data-cal-event-id="${esc(r.id)}">${esc(r.title)}${r.hours?' · '+esc(r.hours):''}</div>`).join('')}</details>`:'';
    const week=spec?.weekMode==='custom_cycle'?spec.weekNames:calendarWeekLength(spec)?['一','二','三','四','五','六','日']:[];
    const weekdays=week.map(t=>`<span>${esc(t)}</span>`).join('');
    const columns=week.length || (spec?.weekMode==='ten_day_xun'?10:7);
    const gridStyle=columns===7?'':` style="grid-template-columns:repeat(${columns},minmax(30px,1fr));overflow-x:auto"`;
    const rows=list.map(row=>{
      const label=date=>esc(dayLabel(date,spec));
      const range=(start,end)=>key(start)===key(end)?label(start):label(start)+'–'+(start.month===end.month?end.day+'日':label(end));
      const consecutive=row.dates.every((date,i)=>!i||key(shiftCalendarDate(row.dates[i-1],1,0,spec))===key(date));
      const shown=row.start&&!row.specific?range(row.start,row.end):consecutive?range(row.date,row.dates.at(-1)):row.dates.map(label).join('、');
      return `<div data-cal-event-id="${esc(row.id)}"><small data-tone="${row.color}">${row.kind}</small><span>${esc(row.title)}${row.hours?` <small>⏱ ${esc(row.hours)}</small>`:''}${row.location?`<small>（${esc(row.location)}）</small>`:''}</span><time>${shown}</time></div>`;
    }).join('');
    const empty=seasonOnly?`已读到${esc(seasonOnly)}，月日未定。点选日期可试算`:
      d.day?(ongoing.length?'暂无其他短期活动':nearby.days.size?'这几天只有附近活动':!activePlace?'没有定位，暂未找到不限地区的活动':'这几天没有符合条件的活动'):d.month?`已读到故事月份（${d.year?d.year+'年':''}${esc(monthLabel(d.month,spec))}），点选上方日期即可试算当日词条`:'尚未读到故事日期，点选日期可试算';
    const titles=(result?.titles || []).slice(0,3).map(esc).join('、');
    let trialPreview='<p class="lj-cal-trial-info">正在试算…</p>';
    if(record){
      const {total:count,weather}=trialCounts(record);
      const label=count && record.packageIds.length?`这次试算带出 ${count} 项资料`:'这次试算带出地点信息';
      const tooltip=label+' · '+(expanded?'点击收起全文':'点击展开全文')+(titles?'（'+titles+'）':'');
      const copy=full?.prompt?'<button type="button" class="lj-button lj-cal-copy" data-story-peek-action="copy-trial">复制试算全文</button>':'';
      trialPreview=count || (full?Boolean(full.prompt):result.hasPlaceStructure)?`<details class="lj-cal-output" ${expanded?'open':''}><summary class="lj-cal-trial-info" title="${tooltip}">${label} · ${expanded?'点击收起快览':'点击快速预览正文'}</summary><div class="lj-cal-actions">${full?trialWeatherLink(weather,ui.state.page):''}${areaLinks(full)}${copy}</div><pre tabindex="0" aria-label="试算全文">${full?areaProse(full):'正在提取正文…'}</pre></details>`:'<p class="lj-cal-trial-info">这次没有资料输出。</p>';
    }
    const monthView=free?'':seasonal?`<div class="lj-cal-month lj-cal-seasons">${calendarSeasons(spec).map(({id,name})=>
      `<button type="button" data-cal-day="${esc(id)}"${readOnly?' disabled':''} aria-pressed="${calendarSeasonKey(d.season)===id}">${esc(name)}</button>`).join('')}</div>`:`
      <div class="lj-cal-month"><button type="button" class="lj-button" data-cal-month="-1" aria-label="上个月">‹</button><strong>${esc(label)}</strong>${visibleMonth.year || spec?.months?.length?'':'<small>平年日历基准</small>'}<button type="button" class="lj-button" data-cal-month="1" aria-label="下个月">›</button></div>
      <div class="lj-cal-grid"${gridStyle}><div class="lj-cal-week">${weekdays}</div>${'<i></i>'.repeat(grid.offset)}${days}</div>
      ${readOnly?'':`${legend?`<div class="lj-cal-legend">${legend}</div>`:''}${areaDayList(nearby.area,nearby.days,d,regionalRows(d),spec,visibleSides)}${sustained}
      <div class="lj-cal-forecast"><strong>当日及未来 7 天</strong>${activePlace?.name?`<small>本地点：${esc(calendarPlaceLabel(ui.engine.data,activePlace))}</small>`:''}</div>
      <div class="lj-cal-list" tabindex="0" aria-label="近期活动预告">${rows || `<p>${empty}</p>`}</div>`}`;
    return `<section class="lj-calendar" aria-label="故事小日历">
      ${trialNotice(material,record,trial)}
      ${correction(active)}${settings.masterEnabled===false?'':overnight(active,local,activeDiag)}
      ${material?.area && trial?trialPreview:''}${monthView}${!material?.area && (trial || result)?trialPreview:''}</section>`;
  }
  async function tryMaterial(target){
    reset();
    material=target;
    redraw();
    if(target.area){
      const previous=localConditions?.clock===areaClock()?localConditions:null;
      const practice=ui.bridge.workflowDemo && realm.realmId===gregorianPreset.realmId;
      await choose(previous || (practice?{date:{year:2026,month:6,day:18},time:'21:00',weather:weatherStateForIds(['light_rain','dense_fog'],weatherCalendar(realm))}:{preserveUnknown:true}));
      return;
    }
    if(target.fragment && !target.inputTrial && !target.error){
      const suggest=withWord=>suggestedConditions(target.fragment,localStory(),localSpec(),ui.engine.data.calendarSegments,withWord,
        {venueOrAttached:target.venueOrAttached,preferCurrent:true,realmId:realm.realmId,daylightProfile:realm.daylightProfile,daylightRules:realm.daylightRules});
      let conditions=suggest(false);
      if(target.simulatedWord && target.fragment.eventPreview?.planning?.floatingSession){
        if(conditions.reason)conditions=suggest(true);
        else target.simulatedWord='';
      }
      if(conditions.reason){material.error=conditions.reason;material.repair=true;redraw();return;}
      await choose({...conditions,preserveUnknown:true});
    }
  }
  async function choose({day,time,weather,date:initial,periodName,periodId,preserveUnknown=false}){
    if(view && !view.place && !view.isDefault)return;
    const previous=current(), visible=month(), spec=localSpec();
    const selected=initial || (day?{...visible,day:Number(day)}:previous.date || {});
    const date=selected.season && !selected.month ? trialSeasonDate(selected,spec) || {} : selected;
    const endpoint=previous.clockEndpoint || previous.timeRange?.endPoint;
    if(time===undefined && !periodName)periodId ??= endpoint?.periodId;
    const named=spec?.customPeriods?.find(row=>periodId?row.id===periodId:row.name===periodName);
    periodName=named?.name;
    const at=named?{...(time?stamp(time):named.id===endpoint?.periodId?endpoint:{}),periodId:named.id}
      :time?stamp(time):endpoint || (preserveUnknown?null:clock(720));
    const sky=weatherCalendar(realm);
    const selectedWeather=selectedCalendarWeather(weather===undefined?previous.weather:weather,sky,weatherLabels);
    const local=localStory(), exact=date.day && datedState(date,{calendarSpec:spec},at,weekdayShift(local));
    const sameDay=!date.year && date.month===local.date?.month && date.day===local.date?.day;
    const knownWeekday=calendarWeekLength(spec) && (date.year && exact?.weekday || sameDay && local.weekday) || null;
    const dateState=exact?.date || (date.month || date.season ? {...date,precision:date.month?(Number.isInteger(date.monthPart)?'month_part':'month'):'season'} : null);
    trial={date:dateState,...localFields(),weekday:knownWeekday,
      ...(periodName && {periodName}),clockEndpoint:at,weather:selectedWeather};
    page=null;expanded=false;
    const token=++serial;
    trialPlace={place:activePlace,fromChat:Boolean(!view && !material && chatPlace && activePlace===chatPlace)};
    const place=activePlace,placeName=eventCache?.place===place?.id?eventCache?.placeName || '':place?.name || place?.label || '';
    const placeText=[...(place?.trialVenue?place.adminPath:[]),placeName,material?.localWord,material?.simulatedWord].filter(Boolean).join(' ');
    const next=await startPlan({placeText,placeId:place?.id,state:trial,scope,environmentPath:material?.area?.path});
    if(token===serial){
      result=next;
      if(material?.area){
        localConditions={clock:areaClock(),date:trial.date,time:Number.isInteger(at?.hour)?pad(at.hour)+':'+pad(at.minute):undefined,
          periodId:at?.periodId,periodName:trial.periodName,weather:trial.weather,preserveUnknown:true};
        expanded=true;
        await resolveFullTrial();
        if(token!==serial)return;
      }
      redraw();
      if(material?.area){
        const hits=[...document.querySelectorAll('.lj-cal-output .lj-env-line.is-hit')];
        const line=hits.find(n=>material.area.primary.includes(n.dataset.envFragment)) ||
          hits.find(n=>material.area.keep.includes(n.dataset.envFragment)) || hits[0];
        requestAnimationFrame(()=>{if(material?.area)locateProse(line);});
      }
    }
  }
  async function action(target){
    if(target.dataset.envFind){
      locateProse(document.querySelector('[data-env-fragment="'+CSS.escape(target.dataset.envFind)+'"]'));
      return true;
    }
    // LJ-R11-CALENDAR-READER: copy only the full result of this calendar's current trial.
    if(target.dataset.storyPeekAction==='copy-trial'){
      if(!full?.prompt)return true;
      if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(full.prompt);
      else{
        const input=document.createElement('textarea');input.value=full.prompt;
        document.body.append(input);input.select();
        let copied;
        try{copied=document.execCommand('copy');}finally{input.remove();target.focus();}
        if(!copied)throw new Error('浏览器未允许复制，请选中试算全文后复制');
      }
      if (!target.dataset?.copyOrigText) target.dataset && (target.dataset.copyOrigText = target.textContent || '复制试算全文');
      if (target.textContent !== undefined) target.textContent = '✓ 已复制';
      setTimeout(() => { if (target.isConnected && target.dataset?.copyOrigText) target.textContent = target.dataset.copyOrigText; }, 1400);
      ui.notify('已复制试算全文');return true;
    }
    if(target.hasAttribute('data-cal-place-switch')){
      activePlace=activePlace?.id===chatPlace?.id?selectedPlace():chatPlace;
      const next=resolveWorldCalendar(ui.engine.data,activePlace);
      if(next.realmId!==realm.realmId){trial=page=null;}
      realm=next;
      await choose({preserveUnknown:true});return true;
    }
    if(target.dataset.calView){changeView(target.dataset.calView);return true;}
    if(target.hasAttribute('data-cal-return')){reset();redraw();return true;}
    if(target.dataset.calMonth){page=shiftCalendarDate(month(),0,Number(target.dataset.calMonth),localSpec());redraw();return true;}
    if(target.dataset.calPeriod){
      const {calPeriod,calPeriodId,calTime}=target.dataset;
      await choose({periodName:calPeriod,periodId:calPeriodId,time:calTime==='period'?undefined:calTime,preserveUnknown:true});
      return true;
    }
    if(target.dataset.calDay && localSpec()?.cycleMode==='seasonal'){
      await choose({date:{season:target.dataset.calDay},preserveUnknown:true});return true;
    }
    if(target.dataset.calDay||target.dataset.calTime){await choose({day:target.dataset.calDay,time:target.dataset.calTime});return true;}
    return false;
  }
  // LJ-R16-CALENDAR-DIAG: quick reading and diagnostics share the chosen sandbox run.
  async function resolveFullTrial({forceRefresh=false}={}) {
    if(!trial || !request)return null;
    if(!forceRefresh && (full || pending))return full || pending;
    const token=serial,source=request,revision=ui.savedRevision;
    const job=(async()=>{
      await planReady;
      if(token!==serial)return null;
      if(forceRefresh)refreshTrialSelection(source,realm,weatherLabels);
      const input=forceRefresh?{...source}:source;
      input.includeBodies=true;
      const record=await ui.bridge.session.preview(undefined,{calendarTrial:input});
      if(token!==serial || pending!==job)return null;
      if(forceRefresh){
        source.revision=revision;result=record;
        const original=trial;
        trial=source.state;
        if(material?.initialTrial===original)material.initialTrial=trial;
      }
      full=record;
      return record;
    })();
    pending=job;
    try{return await job;}finally{if(pending===job)pending=null;}
  }
  async function toggleOutput(details){
    expanded=details.open;
    const summary=details.querySelector?.('summary');
    if(summary){
      summary.textContent=summary.textContent.replace(/点击(?:快速预览正文|收起快览)$/,expanded?'点击收起快览':'点击快速预览正文');
      summary.title=summary.title.replace(/点击(?:展开|收起)全文/,expanded?'点击收起全文':'点击展开全文');
    }
    if(expanded && !full && await resolveFullTrial())redraw();
  }
  return {tryMaterial,get material(){return material;},get trial(){return trial;},get result(){return full || result;},get params(){return request;},get view(){return view;},
    get needsRefresh(){return needsRefresh();},
    suspendLayout,activateLayout,refreshTrial,changeClock:time=>choose({time}),location,context,changeView,showChatPreview,reset,markup,action,toggleOutput,resolveFullTrial,
    needsFocusedPreview:diag=>Boolean(activePlace && (!chatPlace || (diag.placeMatch?.directPlaceIds?.length||0)>1)),
    previewLocation:()=>choose({preserveUnknown:true}),changeWeather:value=>choose({weather:value})};
}
