import {esc,pulseCue} from './dom.js';
import {weatherHue,newWeatherHue} from './material-labels.js';
import {inspect} from '../src/file-format.js';
import {hasCalendarCycle, registeredWorldCalendars, resolveWorldCalendar, realmOverrideSchema, validateCalendarDefinition} from '../src/world-calendar.js';
import {regionGroups,regionMember,regionMemberIncludesChildren} from '../src/region-groups.js';
import {MATERIAL_ANY_REGION_ID} from '../src/material-library.js';
import {availableCalendarViews,calendarLabel,calendarScopePath} from '../src/calendar-scopes.js';
import {calendarChangeImpact,releaseUnusedCalendars} from '../src/calendar-impact.js';
import {interfaceMode,readThemePreference} from '../src/ui-preferences.js';
import {localLightEditor} from './realm-light-editor.js';
import {calendarSeasons} from '../src/calendar-seasons.js';
import {timePresets} from './environment-condition-editor.js';
import {structuredClock} from '../src/story-time-nodes.js';

const modes = [['gregorian','公历'],['seasonal','只记季节，无年月日'],['custom','自定义月份']];
const daylight = [['normal','正常四季'],['reversed_season','反季日照'],['sunless','永夜'],['endless_day','永昼']];
// LJ-R78-REALM-HINTS：解释所选历法实际采用的天色和钟点，含沿用和共用。
function daylightHint(light,cycle) {
  if (light==='sunless') return '全天按夜间、深夜筛选词条。写 12:00，钟点仍是 12:00。';
  if (light==='endless_day') return '全天按白天、正午筛选词条。写 23:00，钟点仍是 23:00。';
  if (light==='reversed_season') return '估算昼夜时把季节错开半年，日期和节日不变。';
  if (cycle==='seasonal') return '根据故事里的季节和时刻估算昼夜。';
  if (cycle==='months') return '结合时刻和四季估算昼夜，未标四季时看月序。';
  return '按故事日期和时刻估算昼夜，供词条筛选。';
}
const clocks = [['24h','24 小时'],['twelve_shichen','十二时辰'],['eight_natural','自然八时段']];
const weeks = [['seven_day','七天一周'],['ten_day_xun','每月均分三旬'],['custom_cycle','自定循环日'],['none','无星期']];
const switches = enabled => [['','沿用 · '+(enabled?'开启':'关闭')],['true','开启'],['false','关闭']];
const options = (choices,value) => choices.map(([id,label]) => '<option value="'+esc(id)+'"'+(id===String(value ?? '')?' selected':'')+'>'+esc(label)+'</option>').join('');
const select = (name,label,list,value,attrs='') => '<label>'+label+'<select name="'+name+'" '+attrs+'>'+options(list,value)+'</select></label>';
export const calendarWords = text => text.split(/[,，、｜|\n]/u).map(word=>word.trim()).filter(Boolean);
const valueOf = (form,name) => form.elements.namedItem(name).value.trim();

// LJ-R81-CLOCK-TABLE
function showClockTable(host,clockMode,readOnly=false) {
  if(host.dataset.mode===clockMode)return;
  host.dataset.mode=clockMode;
  host.hidden=!clockMode || clockMode==='24h';
  if(host.hidden){host.replaceChildren();return;}
  const label=clocks.find(([id])=>id===clockMode)[1];
  const rows=timePresets({clockMode});
  host.innerHTML=(readOnly?'<h3>沿用'+label+'</h3>':'')+
    '<dl aria-label="'+label+'对照表">'+rows.map(({id,startTime,endTime})=>
      '<div><dt>'+id+'</dt><dd>'+startTime+'–'+endTime+'</dd></div>').join('')+'</dl>';
}

function periodOverlap(panel,clockMode) {
  if(clockMode==='24h')return '';
  for(const row of panel.querySelectorAll('[data-period-row]')){
    const aliases=calendarWords(row.querySelector('[name=periodAliases]').value);
    for(const token of [row.querySelector('[name=periodName]').value.trim(),...aliases]){
      if(!token)continue;
      const match=structuredClock(token,{clockMode});
      if(match?.raw!==token.normalize('NFKC') || match.endPoint.periodStart==null)continue;
      const timed=row.querySelector('[name=periodStart]').value && row.querySelector('[name=periodEnd]').value;
      return '故事写「'+token+'」时优先用自定时段。'+(timed?'':'起止留空时只认名称，不套用表里的时间。');
    }
  }
  return '';
}

function invalid(field,message) {
  const group=field.closest('details');
  if (group) group.open=true;
  field.focus();
  throw Error(message);
}

const rowNames={month:'月',period:'时段',weather:'天象'};
const examples={month:['红月','赤月、绯月'],period:['燃灯','点灯时、暮钟'],weather:['星雨','坠星、流光雨']};
function describeRow(row,type) {
  const get=key=>row.querySelector('[name='+type+key+']')?.value.trim();
  const time=[get('Start'),get('End')];
  const summary=[get('Season'),time.some(Boolean) && time.map(t=>t || '待填').join('–'),get('Aliases')].filter(Boolean);
  row.querySelector('summary').textContent=summary.length ? summary.join(' · ') :
    ({month:'季节与别名',period:'对应时刻与别名',weather:'别名'})[type];
  row.querySelector('[data-remove]').setAttribute('aria-label','删除'+rowNames[type]+'「'+(get('Name') || '未命名')+'」');
}

function namedRow(doc, type, item = {}) {
  const month = type==='month', label=rowNames[type];
  const row = doc.createElement('div');
  row.dataset[type+'Row']='';
  row.className='lj-realm-row';
  row.dataset.key=item.id || type+'-'+crypto.randomUUID();
  const hue=item.hue ?? weatherHue(item.id);
  if(type==='weather' && item.hue!=null) row.dataset.hue=item.hue;
  row.innerHTML=(month?'<span data-month-number></span>':'')+
    '<label><span>'+label+'名</span><input required name="'+type+'Name" placeholder="必填，如'+examples[type][0]+'" value="'+esc(item.name || '')+'"></label>'+
    (month?'<label><span>天数</span><input required name="monthDays" type="number" min="1" step="1" placeholder="必填" value="'+esc(String(item.days ?? 30))+'"></label>':'')+
    (type==='weather'?'<label class="lj-realm-hue" style="--hue:'+hue+'"><span>标签色</span><input type="range" name="weatherHue" min="0" max="359" value="'+hue+'"></label>':'')+
    '<button type="button" data-remove>删除</button>'+
    '<details><summary></summary><div class="lj-realm-grid">'+
    (month?'<label>所属季节<input name="monthSeason" list="lj-local-seasons" placeholder="如雨季，留空不分季" value="'+esc(item.season || '')+'"></label>':'')+
    (type==='period'?'<small>只写「燃灯」就能按名称匹配。要让钟点也能匹配，请同时填起止。</small>'+
      '<label>开始时刻<input type="time" name="periodStart" value="'+esc(item.startTime || '')+'"></label><label>结束时刻<input type="time" name="periodEnd" value="'+esc(item.endTime || '')+'"></label>':'')+
    '<label'+(month?'':' class="lj-realm-wide"')+'>别名 · 多个用顿号隔开<input name="'+type+'Aliases" placeholder="如'+examples[type][1]+'" value="'+esc((item.aliases || []).join('、'))+'"></label></div></details>';
  describeRow(row,type);
  return row;
}

function readRows(container,type) {
  return [...container.children].map((row,i)=>{
    const field=suffix=>row.querySelector('[name="'+type+suffix+'"]');
    const get = suffix=>field(suffix).value.trim();
    const name=get('Name');
    if (!name) invalid(field('Name'),type==='month'?'请填写第 '+(i+1)+' 个月的月名。':'请填写'+rowNames[type]+'名，或删除该空行。');
    const aliases=calendarWords(get('Aliases'));
    const id=row.dataset.key;
    if (type==='period') {
      const startTime=get('Start'),endTime=get('End');
      if (Boolean(startTime)!==Boolean(endTime)) invalid(field(startTime?'End':'Start'),name+'的起止时刻须同时填写，或都留空。');
      return {id,name,...(startTime && {startTime,endTime}),...(aliases.length && {aliases})};
    }
    if (type==='weather') return {id,name,...(row.dataset.hue!=null && {hue:Number(row.dataset.hue)}),...(aliases.length && {aliases})};
    const days=Number(get('Days')),season=get('Season');
    if (!Number.isSafeInteger(days) || days<1) invalid(field('Days'),name+'的天数须为正整数。');
    return {id,index:i+1,name,days,...(season && {season}),...(aliases.length && {aliases})};
  });
}

// Personal board data stays in this board's existing store. Resetting removes only its override.
export function updatePersonalRealm(raw,regionId,rule) {
  const next=structuredClone(raw || {});
  if (!regionId) {
    if (rule) next.boardRealmOverride=rule;
    else delete next.boardRealmOverride;
  } else {
    next.regions ||= {};
    const entry={...next.regions[regionId],id:regionId};
    if (rule) entry.realmOverride=rule;
    else delete entry.realmOverride;
    if (Object.keys(entry).length>1) next.regions[regionId]=entry;
    else delete next.regions[regionId];
  }
  return next;
}

function calendarChoices(data,regionId,direct) {
  const library=data.materialLibrary;
  const groups=new Map(regionGroups(data).map(g=>[g.id,g]));
  const selected=direct || library.regions[regionId];
  const members=selected?.scopeKind==='direct' && !selected.realmOverride ? selected.memberIds : null;
  const labels=new Map();
  const addMember=id=>{
    if (id && id!==MATERIAL_ANY_REGION_ID && (library.regions[id] || regionMember(data,id).available))
      labels.set(id,calendarScopePath(data,id));
  };
  if (members) members.forEach(addMember);
  else if (regionId && !library.regions[regionId]) addMember(regionId);
  labels.set('','板块默认');
  for(const row of Object.values(library.regions)){
    if(row.id===MATERIAL_ANY_REGION_ID || row.scopeKind==='direct' && !row.realmOverride)continue;
    labels.set(row.id,groups.has(row.id)?'地区组合 · '+row.name:row.scopeKind==='direct'?'指定地区 · '+row.name:calendarScopePath(data,row.id));
  }
  const desired=members ? members.length===1 && members[0] : regionId && regionId!==MATERIAL_ANY_REGION_ID ? regionId : '';
  return {labels,groups,initial:labels.has(desired)?desired:null};
}

function previewScopes(data,changes) {
  if(!changes.size)return data;
  const materialLibrary={...data.materialLibrary,regions:{...data.materialLibrary.regions}};
  for(const [id,realmOverride] of changes){
    if(!id)materialLibrary.boardRealmOverride=realmOverride;
    else materialLibrary.regions[id]={...materialLibrary.regions[id],id,realmOverride};
  }
  return {...data,materialLibrary};
}

function calendarBindings(data,original,views) {
  const calendars=registeredWorldCalendars(data);
  const sources=new Map(views.map(view=>[view.realmId,view.label]));
  for(const row of Object.values(data.materialLibrary.regions)) {
    const rule=row.realmOverride;
    if(typeof rule?.worldCalendar!=='object')continue;
    const key=rule.realmId || rule.worldCalendar.realmId;
    if(key)sources.set(key,calendarScopePath(data,row.id)+' · '+calendarLabel(rule.worldCalendar));
  }
  const archive={...data.sharedMaterials?.calendarByRealm,...data.materialLibrary.calendarByRealm};
  const retained={...data.materialLibrary,calendarByRealm:{...archive}};
  if(Object.keys(archive).some(key=>!sources.has(key)))releaseUnusedCalendars(retained);
  const rows=[];
  for(const [key,spec] of calendars){
    if (key==='gregorian' || original.worldCalendar && (original.realmId || original.worldCalendar.realmId)===key) continue;
    if (archive[key] && !sources.has(key) && !retained.calendarByRealm?.[key] && original.realmId!==key) continue;
    const label=sources.get(key) || '资料保留 · '+calendarLabel(spec);
    rows.push(['bound:'+key,'共用 · '+label]);
  }
  return rows;
}

function calendarPanel(doc,mode,spec={}) {
  const panel=doc.createElement('div');
  panel.dataset.custom='';
  panel.hidden=!modes.some(([key])=>key===mode);
  if(panel.hidden)return panel;
  const block=(type,title,label)=>'<div class="lj-realm-heading"><h3>'+title+'</h3><button type="button" data-add-'+type+'>＋'+label+'</button></div><div data-'+type+'s></div>';
  panel.innerHTML=(mode==='custom'?'<div data-month-box>'+block('month','月份顺序','月份')+'<datalist id="lj-local-seasons"></datalist></div>':'')+
    (mode==='seasonal'?'<label>季名 · 多个用顿号隔开<input name="seasonNames" placeholder="留空用春夏秋冬，如恒纪元、乱纪元" value="'+esc((spec.seasonNames || []).join('、'))+'"></label>':'')+
    '<div class="lj-realm-grid" data-clock-choice><div>'+select('clockMode','计时方式',clocks,spec.clockMode || '24h','aria-describedby="lj-time-example"')+
      '<small id="lj-time-example" data-time-example></small></div><div>'+
      select('weekMode','周制',weeks,spec.weekMode || (mode==='seasonal'?'none':'seven_day'),'aria-describedby="lj-week-effect"')+
      '<small id="lj-week-effect" data-week-effect></small></div></div>'+
    '<div data-clock-table hidden></div>'+
    '<label data-week-names>循环日名 · 按顺序填写，不能重复<input name="weekNames" placeholder="必填，如迎星日、停泊日、启航日" value="'+esc((spec.weekNames || []).join('、'))+'"></label>'+
    '<div>'+block('period','作品另有时段名','自定时段')+'<small data-period-overlap role="status" hidden></small></div>'+
    '<details><summary>特殊辨时方式 · 仅供辅助 AI 识别</summary><label>怎样辨认时段<textarea name="timekeepingNote" rows="2" placeholder="选填，如花瓣变蓝时进入燃灯">'+esc(spec.timekeepingNote || '')+'</textarea></label></details>'+
    '<div>'+block('weather','自定义天象','天象')+'</div><small data-word-conflict role="status" hidden></small>';
  const monthList=panel.querySelector('[data-months]');
  if (monthList) for(const month of spec.months?.length?spec.months:[{}]) monthList.append(namedRow(doc,'month',month));
  for (const period of spec.customPeriods || []) panel.querySelector('[data-periods]').append(namedRow(doc,'period',period));
  for (const weather of spec.customWeathers || []) panel.querySelector('[data-weathers]').append(namedRow(doc,'weather',weather));
  return panel;
}

function nameWarning(panel,seasons) {
  const labels=new Map();
  function check(word,label) {
    const key=word.normalize('NFKC').trim().toLowerCase();
    if(!key)return;
    if(labels.has(key))return '「'+word+'」同时用于'+labels.get(key)+'和'+label+'，建议换个写法以免误认。';
    labels.set(key,label);
  }
  for(const type of Object.keys(rowNames)){
    let count=0;
    for(const row of panel.querySelectorAll('[data-'+type+'-row]')){
      const label='第 '+(++count)+' 个'+rowNames[type];
      const names=[row.querySelector('[name='+type+'Name]').value,...calendarWords(row.querySelector('[name='+type+'Aliases]').value)];
      for(const name of new Set(names)){
        const warning=check(name,label);
        if(warning)return warning;
      }
    }
  }
  for(const {name} of seasons){
    const warning=check(name,'季名');
    if(warning)return warning;
  }
  if(panel.querySelector('[name=weekMode]').value==='custom_cycle'){
    for(const word of calendarWords(panel.querySelector('[name=weekNames]').value)){
      const warning=check(word,'循环日名');
      if(warning)return warning;
    }
  }
  return '';
}

export const canEditRegionCalendar=ui=>!ui.state?.castPlacePick && !ui.state?.castScopePick && (!ui.bridge.workflowDemo || ui.bridge.workflowDemo.calendarPractice) && interfaceMode(ui)==='author';

export async function openRealmCalendarEditor(ui, regionId, direct, source) {
  if(!canEditRegionCalendar(ui))return false;
  return openRealmCalendarDialog({
    doc:ui.doc || document, theme:readThemePreference(ui.bridge.store.read()),
    editRegionGroup:ui.editRegionGroup,source,
    data:changes=>previewScopes(ui.engine.data,changes), raw:()=>ui.bridge.store.read().materialLibrary || {},direct,
    checkImpact(changes) {
      const personal=ui.bridge.store.read();
      return calendarChangeImpact(ui.engine.data,personal.materialLibrary || {},changes,personal);
    },
    async commit(changes) {
      let next=ui.bridge.store.read().materialLibrary || {};
      for (const [region,rule] of changes) next=updatePersonalRealm(next,region,rule);
      await ui.bridge.session.runtime.saveMaterialLibrary(next);
      await ui.refresh();
    },
  },regionId);
}

export async function openRealmCalendarDialog({doc,data:getData,raw,commit,checkImpact,direct,editRegionGroup,source,project=false,theme='auto'},regionId) {
  if (doc.querySelector('dialog[data-realm-editor]')) return false;
  if (!doc.getElementById('lj-realm-calendar-style')) {
    const style=doc.createElement('link');
    style.id='lj-realm-calendar-style';style.rel='stylesheet';style.href=new URL('./realm-calendar-editor.css',import.meta.url).href;
    doc.head.append(style);
  }
  let data=getData(new Map());
  let {labels,groups,initial}=calendarChoices(data,regionId,direct);
  const choose=initial===null?'<option selected disabled value="@choose">请选择要修改的地区</option>':'';
  const groupButtons=editRegionGroup?'<button type="button" data-realm-group="new" aria-haspopup="dialog">新建组合</button>'+
    '<button type="button" data-realm-group="edit" aria-haspopup="dialog" hidden>编辑组合</button>':'';
  const dialog=doc.createElement('dialog');dialog.dataset.realmEditor='';
  // LJ-R62-REALM-PAPER: a host-mounted dialog cannot inherit the panel iframe's theme.
  const activeTheme=theme!=='auto' ? theme : doc.querySelector('.wb-host-shell:not([hidden]),#living-japan-viewport')?.dataset.theme ||
    doc.documentElement.dataset.ljHostTheme || doc.body.dataset.theme || doc.documentElement.dataset.theme ||
    (doc.defaultView?.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'night' : 'day');
  dialog.dataset.theme=['night','dark'].includes(activeTheme) ? 'night' : 'day';
  dialog.setAttribute('aria-labelledby','lj-realm-heading');
  const from=source ? '来自'+source.target+(source.name?' · '+source.name:'') : '';
  dialog.innerHTML='<form novalidate><header><h2 id="lj-realm-heading">地区与历法</h2>'+
    (from?'<small title="'+esc(from)+'">'+esc(from)+'</small>':'')+
    '<button type="button" data-realm-close aria-label="关闭地区与历法" title="关闭（Esc）">×</button></header>'+
    '<div class="lj-realm-scroll"><div><div class="lj-realm-heading lj-realm-scope"><label for="lj-realm-scope">'+(project?'适用地区':'设置范围')+'</label>'+groupButtons+'</div>'+
    '<select id="lj-realm-scope" name="scope">'+choose+options([...labels],initial??'@choose')+'</select></div>'+
    '<div data-rule></div></div><footer><small data-pending hidden></small><div role="alert"></div><button type="button" data-realm-restore>恢复此处</button>'+
    '<button type="button" data-realm-cancel class="lj-nav-back-accent">取消</button><button type="submit" data-realm-save>保存</button></footer></form>';
  const form=dialog.querySelector('form'), area=form.querySelector('[data-rule]'), scope=form.elements.scope;
  const alert=form.querySelector('[role=alert]'),restore=form.querySelector('[data-realm-restore]');
  const saveButton=form.querySelector('[data-realm-save]'),pending=form.querySelector('[data-pending]');
  const editGroup=form.querySelector('[data-realm-group=edit]');
  let viewedScope=scope.value,dirty=false,saving=false,committed=false,confirmation;
  let original,currentMode,currentPanel,modeDrafts,conflicts,inheritedRealm,inheritedSource;
  const drafts=new Map(),editors=new Map();
  const monthList=()=>area.querySelector('[data-months]');
  const weatherList=()=>area.querySelector('[data-weathers]');
  const periodList=()=>area.querySelector('[data-periods]');
  // LJ-R77-REVEAL: move only this dialog's body, and only far enough to read a newly exposed control.
  function reveal(first,last=first) {
    if(!first || !last || !area.contains(first) || !last.getClientRects().length)return;
    const scroller=area.parentElement,view=scroller.getBoundingClientRect();
    const top=first.getBoundingClientRect().top-view.top,bottom=last.getBoundingClientRect().bottom-view.bottom;
    if(top<0)scroller.scrollTop+=top-6;
    else if(bottom>0)scroller.scrollTop+=Math.max(0,Math.min(top-6,bottom+6));
  }
  function numberMonths() {
    const rows=monthList()?.children;
    if (rows) [...rows].forEach((row,i)=>row.querySelector('[data-month-number]').textContent=String(i+1));
  }
  function clearFeedback() {
    alert.textContent='';
    confirmation=null;
    dialog.removeAttribute('data-confirm-restore');
    restore.textContent='恢复此处';
    const affected=new Set(drafts.keys());
    if (dirty) affected.add(viewedScope);
    saveButton.textContent=affected.size>1?'保存 '+affected.size+' 处':project?'保存':'保存历法';
    saveButton.classList.toggle('is-dirty',!!affected.size);
    pending.hidden=!affected.size || affected.size===1 && affected.has(viewedScope);
    pending.textContent=pending.hidden?'':'待保存 · '+[...affected].map(id=>labels.get(id)).join('、');
  }
  // LJ-R77-REALM-FORM: keep the input for each calendar choice local to its own scope.
  function showFields() {
    const mode=form.elements.calendarMode.value,bound=mode.startsWith('bound:');
    if (!modeDrafts.has(mode)) {
      const initial=mode===currentMode, spec=initial && typeof original.worldCalendar==='object'?original.worldCalendar:undefined;
      const key=initial && !bound ? original.realmId || spec?.realmId || '' : '';
      const lights=localLightEditor(doc,initial?original.daylightRules:null,invalid,reveal);
      modeDrafts.set(mode,{panel:calendarPanel(doc,mode,spec),key,lights,edited:false});
    }
    const entry=modeDrafts.get(mode);
    if (entry!==currentPanel) {
      currentPanel=entry;
      const slot=area.querySelector('[data-panel]'),lightPanel=area.querySelector('[data-light-panel]');
      slot.replaceChildren(entry.panel);
      (entry.panel.querySelector('[data-clock-choice]') || slot).before(lightPanel);
      lightPanel.replaceChildren(entry.lights.element);
      const id=form.elements.realmId;
      id.value=entry.key.startsWith('@')?'':entry.key;
      const hideMarker=bound || !entry.key && !['custom','seasonal'].includes(mode);
      area.querySelector('[data-marker]').hidden=hideMarker;
      area.querySelector('[data-marker-title]').hidden=hideMarker;
      id.readOnly=bound;
      const follow=mode==='inherit' || bound && mode.slice(6)===inheritedRealm.realmId;
      const spec=follow?inheritedRealm.calendarSpec:bound?registeredWorldCalendars(data).get(mode.slice(6)):
        mode===currentMode?original.worldCalendar:null;
      entry.lightSource=follow?inheritedRealm.daylightRules:null;
      entry.spec=spec;
      showClockTable(area.querySelector('[data-inherited-clock]'),entry.panel.hidden && spec?.clockMode || '',true);
      entry.cycle=mode==='custom'?'months':mode==='seasonal'?'seasonal':spec?.cycleMode || (spec?.months?.length?'months':'gregorian');
      entry.free=follow && inheritedRealm.calendarBase==='free' && !hasCalendarCycle(spec);
      entry.light=(follow?inheritedRealm:spec)?.daylightProfile || 'normal';
      entry.frozen=(follow?inheritedRealm:spec)?.timeStasis ?? (mode!=='gregorian' && !bound && inheritedRealm.timeStasis);
      form.elements.daylightProfile.options[0].text='沿用 · '+daylight.find(([key])=>key===entry.light)[1];
      form.elements.timeStasis.options[0].text=switches(entry.frozen)[0][1];
      numberMonths();
    }
    const panel=entry.panel;
    let draft=entry.spec;
    if(mode==='seasonal'){
      const names=calendarWords(valueOf(form,'seasonNames'));
      draft={cycleMode:'seasonal',seasonNames:names.length?names:undefined};
    }else if(mode==='custom'){
      draft={cycleMode:'months',months:[...monthList().children].map((row,i)=>({
        id:row.dataset.key,name:row.querySelector('[name=monthName]').value.trim() || '第 '+(i+1)+' 个月',
        season:row.querySelector('[name=monthSeason]').value.trim()
      }))};
    }
    const seasons=calendarSeasons(draft);
    const lights=area.querySelector('[data-light-panel]');
    lights.hidden=entry.free;
    if(!entry.free)entry.lights.refresh(draft,form.elements.daylightProfile.value?null:entry.lightSource);
    if (!panel.hidden) {
      const suggestions=panel.querySelector('datalist');
      if(suggestions){
        const list=seasons.map(s=>s.name);
        if(suggestions.dataset.current!==JSON.stringify(list)){
          suggestions.dataset.current=JSON.stringify(list);
          suggestions.innerHTML=list.map(name=>'<option value="'+esc(name)+'"></option>').join('');
        }
      }
      const customWeek=form.elements.weekMode.value==='custom_cycle';
      const clockMode=form.elements.clockMode.value;
      panel.querySelector('[data-time-example]').textContent={
        '24h':'写「18:30」或「傍晚六点半」即可。',
        twelve_shichen:'「卯时」按整段匹配，写 06:10 则按钟点。',
        eight_natural:'「黄昏」按「昏」整段匹配，也认 18:30。'
      }[clockMode];
      showClockTable(panel.querySelector('[data-clock-table]'),clockMode);
      const overlap=panel.querySelector('[data-period-overlap]');
      overlap.textContent=periodOverlap(panel,clockMode);
      overlap.hidden=!overlap.textContent;
      const effect=panel.querySelector('[data-week-effect]');
      effect.textContent={
        seven_day:'词条可按周一至周日、周末筛选。',
        none:'日历不排星期，词条不按星期筛选。',
        ten_day_xun:'每月分上、中、下旬，不按星期筛选。',
        custom_cycle:'按下面的日名依次循环，一行填完。'
      }[form.elements.weekMode.value];
      panel.querySelector('[data-week-names]').hidden=!customWeek;
      form.elements.weekNames.required=customWeek;
      const warning=panel.querySelector('[data-word-conflict]');
      warning.textContent=nameWarning(panel,seasons);
      warning.hidden=!warning.textContent;
    }
    const hint=area.querySelector('[data-mode-effect]');
    const conflict=mode==='inherit' && conflicts.length;
    hint.classList.toggle('is-conflict',Boolean(conflict));
    hint.textContent=conflict ? conflicts.join('、')+' 使用多套历法，暂按上级。可单独指定当地历法。' :
      bound ? form.elements.calendarMode.selectedOptions[0].text+' · 月表、时段和天象随来源更新，资料仍按各自地区取用。' :
      mode==='seasonal' ? '只认故事写出的季节，不推算月日。' :
      mode==='custom' ? '月份有自己的名字或天数时用。至少填一个月。' :
      mode==='gregorian' ? '使用平常的年月日，如 7 月 13 日。' :
      mode==='inherit' && inheritedSource ? '历法来自'+inheritedSource+'。' :
      entry.free ? '故事有年月日或季节时，再选相应历法。' :
      entry.cycle==='gregorian' ? '日常年月日可沿用。要改计时方式，选「公历」。' : '沿用现有的月份、时段和天象。';
    hint.hidden=!hint.textContent;
    const light=form.elements.daylightProfile.value || entry.light;
    const namedOnly=entry.cycle==='seasonal' && seasons.some(s=>!['spring','summer','autumn','winter'].includes(s.id));
    area.querySelector('[data-light-effect]').textContent=(namedOnly && ['normal','reversed_season'].includes(light)?
      '自定季名无法估算昼夜。需要区分时，请按季节另设日照。':daylightHint(light,entry.cycle))+
      (form.elements.daylightProfile.value && entry.lightSource?.length?' 不再沿用上级日照例外。':'');
    const active=(value,parent)=>value==='' ? parent : value==='true';
    const still=active(form.elements.timeStasis.value,entry.frozen);
    const local=active(form.elements.isolateParentUniversal?.value || '',inheritedRealm.isolateParentUniversal);
    const dateUnit=entry.cycle==='seasonal'?'季节':'日期';
    area.querySelector('[data-clock-effect]').textContent=entry.free?'未设历法，时间停滞不生效。':
      still?'停在进入后最先读到的'+dateUnit+'和时刻。天气可变，离开后恢复。':dateUnit+'和时刻跟随故事推进。';
    const source=area.querySelector('[data-source-effect]');
    if(source)source.textContent=local?'跳过上级通用天气和活动。':'上级天气和活动符合条件时也会带出。';
    area.querySelector('[data-extra-active]').textContent=still && !entry.free?'（开）':'';
    if(source)area.querySelector('[data-source-title]').textContent=local?' · 只取本地':' · 上级资料';
    const oldKey=original.realmId || original.worldCalendar?.realmId;
    area.querySelector('[data-marker-effect]').textContent=oldKey && currentMode===mode && entry.key!==oldKey ?
      '更改标记后，原有活动可能仍只认原来的历法。':'标记用来区分资料所用的历法。保存后，其他地区可在「历法」里选「共用」。';
  }
  function refreshScopeLabel(){
    const id=viewedScope,regions=data.materialLibrary.regions;
    const count=groups.get(id)?.memberIds.length ?? regions[id]?.memberIds?.length;
    const where=!id?'本板块未单设历法的地区跟随这里。':count!=null?'此范围含 '+count+' 处。各地单独设置优先。':
      regionMemberIncludesChildren(data,{id}) || Object.values(regions).some(r=>r.parentId===id)?'作用于此地和未单设历法的下辖地区。':'只作用于此处。';
    scope.title=labels.get(id);
    area.querySelector('[data-scope-effect]').textContent=(scope.title.length>18?scope.title+' · ':'')+where;
  }
  function showScope() {
    viewedScope=scope.value;
    if(editGroup)editGroup.hidden=!groups.has(viewedScope);
    dirty=false;currentPanel=null;clearFeedback();
    saveButton.disabled=!labels.has(viewedScope);
    if(saveButton.disabled){
      area.innerHTML='<small>各地分别使用当地历法。先选一处，再修改这处的设置。</small>';
      restore.hidden=true;
      return;
    }
    const id=viewedScope,source=raw();
    data=getData(drafts);
    const library=data.materialLibrary,region=library.regions[id];
    const local=id ? source.regions?.[id]?.realmOverride : source.boardRealmOverride;
    restore.hidden=!local;
    const inheritedData=previewScopes(data,new Map([[id,null]]));
    inheritedRealm=resolveWorldCalendar(inheritedData,id?{id,realmOverride:null}:undefined);
    if (!editors.has(id)){
      original=(id?region?.realmOverride:project?local:library.boardRealmOverride) || {};
      const cal=original.worldCalendar;
      const bound=original.realmId && !cal && registeredWorldCalendars(data).has(original.realmId);
      currentMode=typeof cal==='object'?(cal.cycleMode==='gregorian'?'gregorian':cal.cycleMode==='seasonal'?'seasonal':'custom'):
        cal==='gregorian'?'gregorian':bound?'bound:'+original.realmId:'inherit';
      editors.set(id,{original,currentMode,choice:currentMode,modeDrafts:new Map()});
    }
    const editor=editors.get(id);
    ({original,currentMode,modeDrafts}=editor);
    const edit=(drafts.has(id)?drafts.get(id):original) || {};
    const views=availableCalendarViews(data);
    const origin=views.find(view=>view.realmId===inheritedRealm.realmId && view.scopeId!==id);
    inheritedSource=origin && !origin.isDefault && origin.realmId!=='gregorian' ? origin.path : '';
    const use=calendarBindings(data,original,views);
    const inherited=project && !id ? '随作品底图默认' : (id?'沿用上级':'沿用板块原设定')+
      ' · '+calendarLabel(inheritedRealm.calendarSpec,inheritedRealm.calendarBase);
    conflicts=(inheritedRealm.calendarConflicts || []).map(key=>library.regions[key]?.name).filter(Boolean);
    area.innerHTML='<small data-scope-effect></small>'+
      '<div class="lj-realm-grid"><div>'+select('calendarMode','历法',[['inherit',inherited],...modes,...(project && !id ? [] : use)],editor.choice,'aria-describedby="lj-mode-effect"')+
      '<small id="lj-mode-effect" data-mode-effect hidden></small></div><div>'+
      select('daylightProfile','当地日照（可沿用）',[['','沿用'],...daylight],edit.daylightProfile,'aria-describedby="lj-light-effect"')+
      '<small id="lj-light-effect" data-light-effect aria-live="polite"></small></div></div>'+
      '<div data-panel></div><div data-light-panel></div><div data-inherited-clock hidden></div>'+
      '<details class="lj-realm-extra" '+(edit.timeStasis!=null || edit.isolateParentUniversal!=null?'open':'')+'><summary>时间停滞<span data-extra-active></span>'+
        (id?'<span data-source-title></span>':'')+'<span data-marker-title> · 历法标记</span></summary>'+
        '<div class="lj-realm-grid"><div'+(id?'':' class="lj-realm-wide"')+'>'+select('timeStasis','时间停滞',switches(inheritedRealm.timeStasis),edit.timeStasis,'aria-describedby="lj-clock-effect"')+
        '<small id="lj-clock-effect" data-clock-effect aria-live="polite"></small></div>'+
        (id?'<div>'+select('isolateParentUniversal','只取本地资料',switches(inheritedRealm.isolateParentUniversal),edit.isolateParentUniversal)+
          '<small data-source-effect aria-live="polite"></small></div>':'')+'</div>'+
        '<div data-marker><label>历法标记<input name="realmId" aria-describedby="lj-marker-effect" placeholder="留空自动区分各套历法和对应活动"></label>'+
        '<small id="lj-marker-effect" data-marker-effect aria-live="polite"></small></div>'+
      '</details>';
    refreshScopeLabel();
    showFields();
  }
  function readRule(id) {
    const rule={...original},mode=valueOf(form,'calendarMode'),daylightProfile=valueOf(form,'daylightProfile');
    const realmId=mode.startsWith('bound:') ? mode.slice(6) : currentPanel.key;
    if (realmId) rule.realmId=realmId; else delete rule.realmId;
    if (daylightProfile) rule.daylightProfile=daylightProfile; else delete rule.daylightProfile;
    const lightRules=currentPanel.free?[]:currentPanel.lights.read();
    if(lightRules.length)rule.daylightRules=lightRules;else delete rule.daylightRules;
    if (['custom','seasonal','gregorian'].includes(mode)) {
      const changed=currentPanel.edited || mode!==currentMode;
      if (mode==='gregorian' && !changed && typeof original.worldCalendar!=='object') rule.worldCalendar='gregorian';
      else if (!changed && typeof original.worldCalendar==='object') rule.worldCalendar={...original.worldCalendar};
      else {
        const prior=mode===currentMode && typeof original.worldCalendar==='object' ? original.worldCalendar : {};
        const spec={...prior,cycleMode:mode==='custom'?'months':mode,clockMode:valueOf(form,'clockMode'),weekMode:valueOf(form,'weekMode')};
        if (mode==='custom') {
          spec.months=readRows(monthList(),'month');
          if (!spec.months.length) invalid(area.querySelector('[data-add-month]'),'请至少添加一个月份。');
        } else delete spec.months;
        const seasons=mode==='seasonal'?calendarWords(valueOf(form,'seasonNames')):[];
        if(seasons.length)spec.seasonNames=seasons;else delete spec.seasonNames;
        const weathers=readRows(weatherList(),'weather'),periods=readRows(periodList(),'period'),note=valueOf(form,'timekeepingNote');
        for (const [key,val] of [['customWeathers',weathers],['customPeriods',periods],['timekeepingNote',note]]) {
          if (val.length) spec[key]=val; else delete spec[key];
        }
        if (spec.weekMode==='custom_cycle') spec.weekNames=calendarWords(valueOf(form,'weekNames'));
        else delete spec.weekNames;
        if (realmId) spec.realmId=realmId; else delete spec.realmId;
        rule.worldCalendar=mode==='gregorian' && !weathers.length && !periods.length && !note && spec.clockMode==='24h' && spec.weekMode==='seven_day' ? 'gregorian' : spec;
      }
    } else delete rule.worldCalendar;
    for (const key of ['timeStasis','isolateParentUniversal']) if (form.elements.namedItem(key)) {
      const value=valueOf(form,key);
      if (value) rule[key]=value==='true'; else delete rule[key];
    }
    if(mode==='gregorian' && rule.worldCalendar==='gregorian' && rule.realmId?.startsWith('@')) delete rule.realmId;
    if ((!rule.realmId || rule.realmId==='gregorian') && typeof rule.worldCalendar==='object') {
      const scopeKey=(data.realmScopeId || '@'+(data.boardId || 'japan'))+'/'+(id || 'board');
      rule.realmId=scopeKey+(mode==='gregorian'?'/civil':'');
    }
    const issues=[];
    inspect(rule,realmOverrideSchema,'地区',issues);
    if (typeof rule.worldCalendar==='object') validateCalendarDefinition(rule.worldCalendar,'历法',issues);
    if (issues.length) {
      if (issues[0].path.endsWith('.seasonNames')) invalid(form.elements.seasonNames,issues[0].message);
      if (issues[0].path.endsWith('.weekNames')) invalid(form.elements.weekNames,issues[0].message);
      throw Error(issues[0].message);
    }
    return Object.keys(rule).length?rule:null;
  }
  showScope();
  scope.onchange=()=>{
    try {
      if (dirty) drafts.set(viewedScope,readRule(viewedScope));
      showScope();
    } catch (error) {scope.value=viewedScope;alert.textContent=error.message;}
  };
  // LJ-R79-CALENDAR-GROUP
  for(const button of form.querySelectorAll('[data-realm-group]'))button.onclick=async()=>{
    if(saving)return;
    saving=true;
    const scroller=area.parentElement,top=scroller.scrollTop;
    let selected=false;
    dialog.close();
    try {
      const group=await editRegionGroup(button===editGroup?viewedScope:undefined,
        {calendar:true,target:'历法'});
      if(!group)return;
      committed=true;
      data=getData(drafts);
      ({labels,groups}=calendarChoices(data,regionId,direct));
      scope.innerHTML=choose+options([...labels],viewedScope);
      scope.value=viewedScope;
      clearFeedback();
      if(!groups.has(group.id))throw Error('组合已保存，请重新打开「地区与历法」查看。');
      if(group.id===viewedScope)refreshScopeLabel();
      if(dirty)drafts.set(viewedScope,readRule(viewedScope));
      scope.value=group.id;
      showScope();
      selected=true;
    } catch(error) {
      alert.textContent=error.message;
    } finally {
      saving=false;
      dialog.showModal();
      scroller.scrollTop=selected?0:top;
      (selected?scope:button).focus({preventScroll:true});
      if(selected)pulseCue(scope,'lj-purpose-target',1600);
    }
  };
  area.oninput=area.onchange=event=>{
    dirty=true;
    clearFeedback();
    if(event.target.closest('[data-custom]') && !event.target.closest('[data-light-panel]')) currentPanel.edited=true;
    if(event.target.name==='weatherHue'){
      event.target.closest('[data-weather-row]').dataset.hue=event.target.value;
      event.target.parentElement.style.setProperty('--hue',event.target.value);
    }
    if (event.target===form.elements.calendarMode) editors.get(viewedScope).choice=event.target.value;
    if (event.target===form.elements.realmId) {
      currentPanel.key=event.target.value.trim();
      currentPanel.edited=true;
    }
    const row=event.target.closest('.lj-realm-row');
    if(row)describeRow(row,row.hasAttribute('data-month-row')?'month':row.hasAttribute('data-period-row')?'period':'weather');
    showFields();
    if(event.type==='change' && event.target.tagName==='SELECT'){
      const key=event.target.name;
      const effect={
        calendarMode:event.target.value==='custom'?'[data-month-row]':'[data-mode-effect]',
        daylightProfile:'[data-light-effect]',clockMode:event.target.value==='24h'?'[data-time-example]':'[data-clock-table]',
        weekMode:event.target.value==='custom_cycle'?'[data-week-names]':'[data-week-effect]',
        timeStasis:'[data-clock-effect]',isolateParentUniversal:'[data-source-effect]'
      }[key];
      if(effect)reveal(event.target.closest('label'),area.querySelector(effect));
    }
  };
  area.onclick=event=>{
    const details=event.target.closest('summary')?.parentElement;
    if(details && !details.open){
      doc.defaultView.requestAnimationFrame(()=>{
        if(details.open)reveal(details.closest('.lj-realm-row') || details);
      });
      return;
    }
    const addMonth=event.target.closest('[data-add-month]'),addWeather=event.target.closest('[data-add-weather]'),addPeriod=event.target.closest('[data-add-period]'),remove=event.target.closest('[data-remove]');
    if (!addMonth && !addWeather && !addPeriod && !remove) return;
    dirty=true;currentPanel.edited=true;clearFeedback();
    if (remove) remove.closest('[data-month-row],[data-weather-row],[data-period-row]').remove();
    else {
      const row=namedRow(doc,addMonth?'month':addPeriod?'period':'weather',addWeather?
        {hue:newWeatherHue([...weatherList().querySelectorAll('[name=weatherHue]')].map(el=>Number(el.value)))}:{});
      (addMonth?monthList():addPeriod?periodList():weatherList()).append(row);
      row.querySelector('input').focus({preventScroll:true});
      reveal(row);
    }
    numberMonths();showFields();
  };
  return new Promise(resolve=>{
    const close=result=>{dialog.close();dialog.remove();resolve(result);};
    async function save(reset) {
      if (saving || saveButton.disabled) return;
      try {
        const changes=reset?new Map([[viewedScope,null]]):new Map(drafts);
        if (!reset && dirty) changes.set(viewedScope,readRule(viewedScope));
        if (!changes.size) {close(true);return;}
        if (checkImpact && confirmation!==reset) {
          clearFeedback();
          const {notice,problems,affected}=checkImpact(changes);
          if (problems.length) {alert.textContent=problems.join('\n');return;}
          if (affected.length || notice) {
            confirmation=reset;
            dialog.toggleAttribute('data-confirm-restore',reset);
            alert.textContent=[reset?'恢复「'+labels.get(viewedScope)+'」':null,notice,...affected].filter(Boolean).join('\n');
            (reset?restore:saveButton).textContent=reset?'确认恢复':'确认保存';
            return;
          }
        }
        saving=true;form.inert=true;
        await commit(changes);
        if(reset) {
          drafts.delete(viewedScope);editors.delete(viewedScope);
          if(drafts.size) {
            committed=true;saving=false;form.inert=false;
            showScope();
            pending.textContent='已恢复此处。'+pending.textContent;
            return;
          }
        }
        close(true);
      } catch(error) {saving=false;form.inert=false;clearFeedback();alert.textContent=error.message;}
    }
    form.onsubmit=event=>{event.preventDefault();void save(false);};
    restore.onclick=()=>void save(true);
    const cancel=event=>{event.preventDefault();event.stopPropagation();if(!saving) close(committed);};
    form.querySelector('[data-realm-close]').onclick=cancel;
    form.querySelector('[data-realm-cancel]').onclick=cancel;
    dialog.oncancel=cancel;
    dialog.onkeydown=event=>{if(event.key==='Escape' && !event.isComposing) cancel(event);};
    doc.body.append(dialog);dialog.showModal();scope.focus();
  });
}
