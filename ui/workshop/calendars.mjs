import {ownsDraft,workIdentity} from './identity.mjs';
// HD-STUDIO-CALENDARS · 用本体同一份地点历法和继承规则，工程不写个人地区库。
import {boardCalendarContext,calendarWorkKey,resolveWorldCalendar,registeredWorldCalendars} from '../../src/world-calendar.js';
import {readPackAttributes} from '../../src/work-pack-attributes.js';

export const draftOf=p=>Object.values(p.files||{}).find(f=>ownsDraft(p,f)&&f.mapId===p.mapId&&Array.isArray(f.places));
export const placeSource=p=>draftOf(p)||{...workIdentity(p),mapId:p.mapId,title:p.title||'本工程',version:1,
  ...(!p.existingBoard&&{calendarBase:'gregorian'}),places:[]};
export function describeCalendar(result){
  if(result.missingCalendar||result.calendarConflicts)return '历法待核对';
  const spec=result.calendarSpec;
  const label=result.calendarBase==='gregorian'?'公历':spec?.months?.length?spec.months.length+' 个月':spec?.cycleMode==='seasonal'?'季节历':'自由历法';
  return [spec?.name&&spec.name!==label?spec.name:'',label,result.timeStasis?'时间停滞':''].filter(Boolean).join(' · ');
}
export function projectClocks(p){
  const file=placeSource(p);
  const board={id:p.mapId,mapId:p.mapId,works:[file]};
  const world=boardCalendarContext(board);
  // 未建点还没有自己的编号，官方上级下的新点仍属于当前作品。
  const data={boardId:p.mapId,worldCalendarContext:{...world,board:world.works[calendarWorkKey(file)]}};
  const cache=new Map();
  return id=>{
    if(!cache.has(id)){
      const active=resolveWorldCalendar(data,id);
      const spec=active.calendarSpec;
      const label=describeCalendar(active);
      const extra=spec?.months?.map(m=>m.name+' '+m.days+' 日').join('、')||spec?.seasonNames?.join('、')||'';
      const clock=[label,extra,spec?.timekeepingNote].filter(Boolean).join('　');
      cache.set(id,{id:active.realmId,label,clock,active});
    }
    return cache.get(id);
  };
}

// HD-STUDIO-AMEND-CALENDAR · 本体按作品认历法号。增补不能让原作中借用同一历法的地点失去日期。
export function verifyBorrowedCalendar({file,mapFile},patch){
  if(!patch.places.some(row=>row.realmOverride))return;
  const context=works=>({boardId:file.mapId,worldCalendarContext:boardCalendarContext({mapId:file.mapId,mapFile,works})});
  const before=context([file]),after=context([file,patch]),known=registeredWorldCalendars(after);
  for(const row of Object.values(after.worldCalendarContext.places)){
    const rule=row.realmOverride;
    if(!rule?.realmId||rule.worldCalendar||known.has(rule.realmId))continue;
    if(!resolveWorldCalendar(after,row.id).missingCalendar||resolveWorldCalendar(before,row.id).missingCalendar)continue;
    const original=before.worldCalendarContext.places[row.id];
    throw Error('增补后「'+(original?.name||row.name||row.id)+'」会找不到共用的历法。请单独设置当地历法，或从原作选「整套改编」。');
  }
}
function boardRule(file){
  return file.worldCalendar?{worldCalendar:file.worldCalendar,realmId:file.worldCalendar.realmId}:undefined;
}
function applyCalendars(file,changes){
  for(const [id,rule] of changes){
    if(!id){
      const cal=rule?.worldCalendar;
      const spec=typeof cal==='object'&&cal?{...cal}:{};
      for(const k of ['timeStasis','realmId','daylightProfile'])if(rule?.[k]!==undefined)spec[k]=rule[k];
      if(Object.keys(spec).length){
        spec.cycleMode??=spec.months?.length?'months':'gregorian';
        file.worldCalendar=spec;
        file.calendarBase=spec.cycleMode==='gregorian'?'gregorian':'free';
      }else{
        delete file.worldCalendar;
        if(cal==='gregorian')file.calendarBase='gregorian';
        else delete file.calendarBase;
      }
      continue;
    }
    const row=file.places.find(r=>r.id===id);
    if(!row)throw Error('这个地点已不在本工程里。请重新选择。');
    if(rule)row.realmOverride=structuredClone(rule);else delete row.realmOverride;
  }
}
function editorData(file,rows,changes){
  const draft={...file,places:rows.map(r=>({...r}))};
  applyCalendars(draft,changes);
  const regions={},byId={};
  for(const row of draft.places){
    const {id,name,parentId,realmOverride}=row;
    regions[id]={id,name,parentId,realmOverride};
    byId[id]=row;
  }
  const attr=readPackAttributes(draft);
  return {boardId:file.mapId,realmScopeId:'@work:'+file.authorId+'/'+file.workId,
    worldCalendarContext:boardCalendarContext({id:file.mapId,...attr,places:draft.places}),
    canonicalPlaceContexts:{rows:byId},workCalendarBase:attr.calendarBase,materialLibrary:{regions}};
}
export async function editCalendars(env,p,id,editing,save){
  const {openRealmCalendarDialog}=await import('../../ui/realm-calendar-editor.js');
  const file=draftOf(p),rows=env.current(p);
  const data=changes=>editorData(file,rows,changes);
  const result=openRealmCalendarDialog({
    doc:document,project:true,data,source:{target:editing?'工程设置':'工程目录'},
    raw:()=>({boardRealmOverride:boardRule(file),regions:data(new Map()).materialLibrary.regions}),
    commit:changes=>save(n=>{
      if(n.amends&&changes.has(''))throw Error('增补沿用原作的默认历法，请在「查看」中选择原地点。');
      applyCalendars(draftOf(n),changes);
    })
  },id);
  // 工程按当前地点或整部作品设置，未接入个人地区组合。
  const dialog=document.querySelector('dialog[data-realm-editor]');
  if(!dialog)return result;
  const area=dialog.querySelector('[data-rule]');
  const scopes=dialog.querySelector('[data-scope-list]');
  const restrictDefault=()=>{
    if(!p.amends||dialog.hasAttribute('data-example'))return;
    for(const el of dialog.querySelectorAll('[data-scope-id=""],#lj-realm-scope option[value=""]')){
      el.disabled=true;el.title='增补沿用原作的默认历法';
    }
  };
  const search=dialog.querySelector('[data-scope-search]');
  search.placeholder='搜历法、地点或短号';
  search.setAttribute('aria-label',search.placeholder);
  dialog.querySelector('.lj-realm-rail .lj-realm-heading small').textContent='适用范围';
  function guide(){
    restrictDefault();
    const marker=area.querySelector('[data-marker]');
    const choice=area.querySelector('[data-calendar-choice]');
    if(!choice||!marker||choice.contains(marker)||dialog.hasAttribute('data-example'))return;
    choice.append(marker);
    const dates=area.querySelector('[data-field="date"]');
    if(dates&&!dates.open)dates.querySelector('summary').click();
  }
  guide();
  const watch=new MutationObserver(guide);
  watch.observe(area,{childList:true});
  if(p.amends&&scopes)watch.observe(scopes,{childList:true});
  try{return await result;}finally{watch.disconnect();}
}
