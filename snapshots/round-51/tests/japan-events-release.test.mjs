import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const extension = new URL('../', import.meta.url);
const read = async p => JSON.parse(await readFile(new URL(p, extension), 'utf8'));
const {createSharedMaterials} = await import(new URL('src/shared-materials.js', extension));
const {addUserDataToData} = await import(new URL('src/baseline.js', extension));
const {createEventVenueIndex,matchSceneEventVenues} = await import(new URL('src/event-venues.js', extension));
const {materialCalendarPhase}=await import(new URL('src/material-leaf-import.js',extension));
const {evaluateConditionWindow}=await import(new URL('src/material-conditions.js',extension));
const {selectMaterialFragments} = await import(new URL('src/material-library.js', extension));
const {sharedMaterialId} = await import(new URL('src/material-identifiers.js', extension));
const release = await read('data/materials/japan-ev-SDQ20261126.4.json');
const review = await read('scripts/japan-event-review.json');
const reviewedTerms = new Map(review.map(row => [row.name, row.terms]));
const terms = createSharedMaterials({mapId:'japan',bundledRelease:release,transportFor:()=>({read:async()=>null})});
await terms.load();
const work=terms.list().find(w=>w.workId===release.workId);
const base=await read('data/empty-runtime.json');
base.usesOfficialJapanEvents=true;
base.sharedMaterials=terms.registration();
const data=addUserDataToData(base);
const venues = createEventVenueIndex(data.materialLibrary);
const source = new Map(release.fragments.map(f=>[sharedMaterialId(work.key,f.id,'fragment'),f]));
const day=86400000;
function point(year,p) {
  const last=new Date(Date.UTC(year,p.month,0)).getUTCDate();
  let d=p.day===-1?last:p.day;
  if(p.ordinal) {
    const weekday=new Date(Date.UTC(year,p.month-1,p.ordinal===-1?last:1)).getUTCDay();
    d=p.ordinal===-1?last-(weekday-p.weekday+7)%7:1+(p.weekday-weekday+7)%7+(p.ordinal-1)*7;
  }
  return d>0 && d<=last ? Date.UTC(year,p.month-1,d) : NaN;
}
function sampleState(f,when,minutes=720) {
  const date=new Date(when);return {date:{year:date.getUTCFullYear(),month:date.getUTCMonth()+1,day:date.getUTCDate()},clockEndpoint:{minutes,hour:Math.floor(minutes/60),minute:minutes%60},weather:{type:f.conditions?.weatherTypes?.[0] || 'clear'}};
}
function evaluate(f,when,venue,keyword=false,area=[],minutes=720) {
  const state=sampleState(f,when,minutes);
  const placeMatch=area.length ? {activeAdministrativeContext:{isAdministrative:true,name:area.join(' ')}} : null;
  return selectMaterialFragments({data,settings:data.defaultSettings,storyState:state,eventVenueIds:venue ? matchSceneEventVenues(venues,data,[{text:venue}],placeMatch,[],text=>name=>text===name?{end:name.length,length:name.length}:null) : new Set(),
    keywordMatches:keyword?[{categoryId:f.categoryId,trigger:f.title}]:[],
    blockReason:()=>null,resolveBody:item=>({body:source.get(item.materialFragmentId)?.body||''})}).packages.find(x=>x.materialFragmentId===f.id);
}
const checks={terms:0,bodies:0,windows:0,firstDay:0,dayBefore:0,wrongVenue:0,planning:0,planningOtherPlace:0,planningOutside:0,planningShortNameWithoutArea:0,planningShortNameWrongArea:0};
const failures=[];
const each = (label,title,fn) => { try {fn();checks[label]++;} catch(e) {failures.push({label,title,why:e.message.slice(0,220)});} };
const articleCategories = new Set(release.fragments.map(f => f.categoryId));
assert.equal(articleCategories.size,1005);
for(const {id:sourceId,name} of release.categories.filter(c => articleCategories.has(c.id))) {
 const target=data.materialLibrary.categories[sharedMaterialId(work.key,sourceId,'category')];
 each('terms',sourceId,()=>assert.deepEqual(target.activationKeywords,reviewedTerms.get(name)));
}
for(const [id,original] of source) {
 const f=data.materialLibrary.fragments[id];
 each('bodies',f.title,()=>assert.equal(f.sharedBodyRef.charCount,original.body.trim().length));
 if(!f.eventPreview || !(f.calendar?.leadDays>0)) continue;
 const c=f.calendar,venue=f.eventPreview.placeNames[0];
 const y=f.title.includes('（平成版）')?2016:2026;
 const spans=[c,...(c.additionalDates||[])];
 const starts = spans.map(p=>point(y,p.start)).filter(Number.isFinite);
 for(const start of starts) {
   const first=start-day*c.leadDays;
   // An adjacent event window can legitimately take precedence over this buffer.
   const overlapping=spans.some(s=>[-1,0,1].some(off=>{
     const a=point(y+off,s.start);let b=point(y+off,s.end||s.start);
     if(b<a)b=point(y+off+1,s.end||s.start);
     return a!==start && first>=a-day*c.leadDays && first<=b+day*(c.tailDays||0);
   }));
   if(overlapping)continue;
   checks.windows++;
   each('firstDay',f.title,()=>{
     const result=evaluate(f,first,venue,!venue&&!f.dateTrigger);
     const paragraphs=original.body.trim().split(/\r?\n\s*\r?\n/);
     const before=c.phaseParagraphs.before.map(n=>paragraphs[n].trim()).join('\n\n');
     if (!before) { assert.equal(result,undefined,'没有预热场面的词条留至正日'); return; }
     assert.equal(result?.body,before,'按原文段落顺序仅给出节前部分');
     assert.equal(result?.promptHeading?.title,f.displayTitle || f.title,'标题单列，供最终提示词组装');
     const date=new Date(start);
     assert.equal(result.eventPreviewDate,(date.getUTCMonth()+1)+'月'+date.getUTCDate()+'日','预热标题携带本次正日');
   });
   const previous=first-day;
   const another=spans.some(s=>[-1,0,1].some(off=>{
     const a=point(y+off,s.start);let b=point(y+off,s.end||s.start);
     if(b<a)b=point(y+off+1,s.end||s.start);
     return previous>=a-day*c.leadDays && previous<=b+day*(c.tailDays||0);
   }));
   if(!another) each('dayBefore',f.title,()=>assert.ok(!evaluate(f,previous,venue,!venue&&!f.dateTrigger),'提前期外仍输出'));
   if(venue&&!f.dateTrigger)each('wrongVenue',f.title,()=>assert.ok(!evaluate(f,first,'另一地点'),'异地仍输出'));
 }
}
const washimiya={venue:'鹫宫神社',area:['埼玉县','久喜市'],wrongArea:['埼玉县','川越市']};
const scopedPlanning=new Map([
 ['鹫宫八坂祭动漫神轿渡御',washimiya],
 ['鹫宫土师祭动漫神轿巡游',washimiya],
 ['表参道圣帕特里克节巡游',{venue:'表参道',area:['东京都','涩谷区'],wrongArea:['东京都','新宿区']}],
]);
for (const f of Object.values(data.materialLibrary.fragments)) {
 const p=f.eventPreview?.planning;
 if(!p)continue;
 const ref=source.get(f.id);
 const year=p.yearCycle?2028:2026;
 const day1=Date.UTC(year,0,1);
 const windowFor = date => {
   const d=new Date(date);
   if(p.weekdays?.length&&!p.weekdays.includes(d.getUTCDay()))return false;
   const months=p.months || (!p.dates && !f.calendar?.start ? f.conditions.months : null);
   const spans = months?.length ? months.map(month=>({start:{month,day:1},end:{month,day:-1}})) :
     (p.dates || (f.calendar?.start?[f.calendar,...(f.calendar.additionalDates||[])]:[]));
   if(!spans.length)return !!p.weekdays?.length;
   return spans.some(s=>[-1,0,1].some(off=>{
    const a=point(year+off,s.start);let b=point(year+off,s.end||s.start);
    if(b<a)b=point(year+off+1,s.end||s.start);
    return Number.isFinite(a)&&date>=a-day*(p.leadDays||0)&&date<=b;
   }));
 };
 const days=Array.from({length:365},(_,i)=>day1+day*i);
 const clocks=[...new Set([...(f.conditions?.startTime?[f.conditions.startTime.split(':').reduce((h,m)=>h*60+Number(m),0)]:[]),...Array.from({length:48},(_,i)=>i*30)])];
 let hit,minutes;
 for(const day of days.filter(windowFor)){
   const at=clocks.find(min=>{
     const state=sampleState(f,day,min);
     return (!f.calendar?.start || materialCalendarPhase(f.calendar,state,data.calendarSegments,f.title)?.stage==='during') && evaluateConditionWindow(f.conditions,state).matched;
   });
   if(at!==undefined){hit=day;minutes=at;break;}
 }

 const fixture=scopedPlanning.get(f.title);
 const venue=f.eventPreview.placeNames[0];
 each('planning',f.title,()=>{
  assert.ok(hit, '该条在适用年份没有参考日期');
  if(fixture) assert.equal(venue,fixture.venue);
  const spans=p.months?.length ? p.months.map(month=>({start:{month,day:1},end:{month,day:-1}})) :
    p.dates || (f.calendar?.start ? [f.calendar,...(f.calendar.additionalDates||[])] : []);
  const floating=p.floatingSession && spans.some(span=>[-1,0,1].some(off=>{
    const a=point(year+off,span.start);let b=point(year+off,span.end || span.start);
    if(b<a)b=point(year+off+1,span.end || span.start);
    return hit>=a && hit<=b && b-a>=14*day;
  }));
  if(floating)assert.ok(!evaluate(f,hit,venue,false,fixture?.area),'未提及活动却带出宽窗会期');
  const result=evaluate(f,hit,venue,Boolean(floating),fixture?.area,minutes);
  assert.equal(result?.promptHeading?.title,f.displayTitle || f.title,'会期参考采用作者展示名');
  assert.equal(result?.body,ref.body,'会期参考保留完整原文');
 });
 each('planningOtherPlace',f.title,()=>assert.ok(!evaluate(f,hit,'异地校验样例'),'异地误出会期参考'));
 if(fixture) {
  each('planningShortNameWithoutArea',f.title,()=>assert.ok(!evaluate(f,hit,venue),'原输入只写短称，未写地区时误出会期参考'));
  each('planningShortNameWrongArea',f.title,()=>assert.ok(!evaluate(f,hit,venue,false,fixture.wrongArea),'短称相同但行政位置不符，误出会期参考'));
 }
 const blocked=days.find(d=>!windowFor(d));
 if(blocked)each('planningOutside',f.title,()=>assert.ok(!evaluate(f,blocked,venue,false,fixture?.area),'日历之外误出'));
}
const output={checks,failures};
console.log(JSON.stringify({checks,failures:failures.slice(0,30)}));if(failures.length)process.exitCode=1;
