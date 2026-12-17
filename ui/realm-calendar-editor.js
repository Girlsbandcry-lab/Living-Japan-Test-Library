// LJ-PILOT-CAL · 填写、试读和选择生效范围共用同一份未保存的历法。
import {esc} from './dom.js';
import {pointNext,showChange,acknowledge} from './guide-feedback.js';
import {weatherHue,newWeatherHue} from './material-labels.js';
import {inspect} from '../src/file-format.js';
import {nextScopeNumber,recordScopeNumber,numberedScopeId,scopeNumberQuery} from '../src/scope-numbers.js';
import {calendarNumbers,calendarManagersForPlace,cycleDayId,hasCalendarCycle, registeredWorldCalendars, resolveWorldCalendar, realmOverrideSchema, validateCalendarDefinition} from '../src/world-calendar.js';
import {calendarScopeConflict,regionGroups,regionGroupUsage,regionMember,regionMemberIncludesChildren,rememberRegionMember} from '../src/region-groups.js';
import {MATERIAL_ANY_REGION_ID,selectedEventText} from '../src/material-library.js';
import {availableCalendarViews,calendarPlaceLabel,calendarScopePath,materialCalendarChoices} from '../src/calendar-scopes.js';
import {gregorianPreset,usesDefaultGregorianPeriods,usesGregorianWeather,weatherCalendar} from '../src/gregorian-preset.js';
import {calendarChangeImpact,releaseUnusedCalendars} from '../src/calendar-impact.js';
import {interfaceMode,readThemePreference} from '../src/ui-preferences.js';
import {localLightEditor} from './realm-light-editor.js';
import {calendarSeasons,calendarSeasonLabel} from '../src/calendar-seasons.js';
import {timePresets} from './environment-condition-editor.js';
import {structuredClock} from '../src/story-time-nodes.js';
import {mountCalendarTrial} from './realm-calendar-trial.js';
import {calendarExamples,exampleRule} from './realm-calendar-examples.js';
import {calendarPresetTitle} from './realm-calendar-name.js';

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
  if(field.form?.hasAttribute('data-trying'))throw Error(message);
  for(let group=field.closest('details');group;group=group.parentElement.closest('details'))group.open=true;
  throw Object.assign(Error(message),{field});
}

const rowNames={month:'月',period:'时段',weather:'天象'};
const clockHints={
  '24h':'写「18:30」或「傍晚六点半」即可。',
  twelve_shichen:'「卯时」按整段匹配，写 06:10 则按钟点。',
  eight_natural:'「黄昏」按「昏」整段匹配，也认 18:30。'
};

function modeRows(name,label,choices,value,guide=false) {
  const control=select(name,label,choices,value);
  if(guide)return control;
  const date={
    gregorian:['常规 1～12 月','按公历读年月日，如 7 月 13 日。'],
    custom:['自定月份表','月名必填，天数默认 30。可加别名和归属季。'],
    seasonal:['只记季节或时期','只认季名或大时期，不推算月日。'],
    vocabulary:['不另设年月','只登记识别词。'],
    seven_day:['七天一周','按周一至周日、周末筛选。'],
    ten_day_xun:['每月均分三旬','只分上、中、下旬。'],
    custom_cycle:['自定循环日','按日名依次循环，例如迎星日、停泊日。'],
    none:['无星期','不排星期，词条也不按星期筛选。']
  };
  const render=([key,text])=>{
    const [title,detail]=date[key] || (key==='inherit'?[text.split(' · ')[0],text.split(' · ').slice(1).join(' · ')]:
      key.startsWith('bound:')?['共用历法',text.replace(/^共用 · /,'')]:[text,clockHints[key]]);
    return '<label><input type="radio" data-realm-pick="'+name+'" name="choose-'+name+'" value="'+esc(key)+'"'+(key===value?' checked':'')+'>'+
      '<span>'+esc(title)+'</span><small>'+esc(detail || '')+'</small></label>';
  };
  const local=choices.filter(([key])=>!key.startsWith('bound:')),shared=choices.filter(([key])=>key.startsWith('bound:'));
  return '<div hidden>'+control+'</div><div class="lj-realm-options" role="radiogroup" aria-label="'+label+'">'+
    local.map(render).join('')+(shared.length?'<details'+(value.startsWith('bound:')?' open':'')+'><summary>共用已有历法 · '+shared.length+'</summary>'+shared.map(render).join('')+'</details>':'')+'</div>';
}

function reflectMode(field) {
  const choice=field.form.querySelector('[data-realm-pick="'+field.name+'"]:checked');
  if(choice?.value===field.value)return;
  const active=[...field.form.querySelectorAll('[data-realm-pick="'+field.name+'"]')].find(row=>row.value===field.value);
  if(!active)return;
  active.checked=true;
  if(active.closest('.lj-realm-options details'))active.closest('details').open=true;
}

function optionalCells(button){
  const key=button.dataset.addCell;
  return (key==='Time'?['Start','End']:[key]).map(name=>button.parentElement.querySelector('label.lj-cell-'+name));
}
function exposeCells(action,controls){
  for(const control of controls)control.hidden=false;
  action.hidden=true;
}
function describeRow(row,type) {
  for(const action of row.querySelectorAll('[data-add-cell]:not([hidden])')){
    const pair=optionalCells(action);
    if(pair.some(cell=>cell.querySelector('input').value.trim()))exposeCells(action,pair);
  }
  const get=key=>row.querySelector('[name='+type+key+']')?.value.trim();
  const summary=row.querySelector('summary');
  if(summary)summary.textContent=[get('Season'),get('Aliases')].filter(Boolean).join(' · ') || '季节与别名';
  row.querySelector('[data-remove]').setAttribute('aria-label','删除'+rowNames[type]+'「'+(get('Name') || '未命名')+'」');
}

function namedRow(doc, type, item = {},guide=false) {
  const month = type==='month', label=rowNames[type];
  const row = doc.createElement('div');
  row.dataset[type+'Row']='';
  row.className='lj-realm-row';
  row.dataset.key=item.id || type+'-'+crypto.randomUUID();
  const hue=item.hue ?? weatherHue(item.id);
  if(type==='weather' && item.hue!=null) row.dataset.hue=item.hue;
  const range=type==='period' && !item.startTime && !item.endTime;
  const optional=(key,text)=>'<button type="button" class="lj-cell-'+key+'" data-add-cell="'+key+'">＋'+text+'</button>';
  const cell=(key,title,value,attrs)=>{
    const offered=!guide && !value && (key==='Aliases' || key==='Season');
    const hidden=offered || range && (key==='Start' || key==='End');
    return (offered?optional(key,title):'')+'<label class="lj-cell-'+key+'"'+(hidden?' hidden':'')+'><span>'+title+'</span><input name="'+type+key+'" '+attrs+' value="'+esc(String(value || ''))+'"></label>';
  };
  const extra=cell('Aliases','别名',(item.aliases || []).join('、'),'placeholder="选填" title="多个别名用顿号隔开"')+
    (month?cell('Season','归属季',item.season,'list="lj-local-seasons" placeholder="选填"'):'');
  // 互动导览单独练习展开季节与别名，日常填写直接排在表中。
  row.innerHTML=(month?'<span data-month-number></span>':'')+
    cell('Name',label+'名',item.name,'required placeholder="必填"')+
    (month?cell('Days','天数',item.days ?? 30,'required type="number" min="1" step="1" placeholder="必填"'):'')+
    (month && guide?'<details><summary></summary><div class="lj-realm-grid">'+extra+'</div></details>':extra)+
    (type==='weather'?'<label class="lj-realm-hue" style="--hue:'+hue+'"><span>标签色</span><input type="range" name="weatherHue" min="0" max="359" value="'+hue+'"></label>':'')+
    (type==='period'?(range?optional('Time','起止'):'')+cell('Start','开始',item.startTime,'type="time"')+cell('End','结束',item.endTime,'type="time"'):'')+
    '<button type="button" title="删除这一行" data-remove>×</button>';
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
  if(typeof rule?.worldCalendar==='object')recordScopeNumber(next,rule.realmId || rule.worldCalendar.realmId);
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

function calendarMember(data,id,catalog) {
  const row=data.canonicalPlaceContexts?.rows?.[id] || data.placeEdits?.created?.[id] || catalog?.get?.(id);
  if(row){
    rememberRegionMember(data,row);
    for(const parent of row.parents || [])rememberRegionMember(data,catalog?.get?.(parent.id));
  }
  return row;
}
function calendarChoices(data,regionId,direct,catalog) {
  const library=data.materialLibrary;
  const groups=new Map(regionGroups(data).map(g=>[g.id,g]));
  const selected=direct || library.regions[regionId];
  const members=selected?.scopeKind==='direct' && !selected.realmOverride ? selected.memberIds : null;
  const labels=new Map();
  const addMember=id=>{
    const place=calendarMember(data,id,catalog);
    if (id && id!==MATERIAL_ANY_REGION_ID && (library.regions[id] || regionMember(data,id).available)){
      const sameName=place && calendarPlaceLabel(data,place).endsWith(' · '+id);
      labels.set(id,calendarScopePath(data,id)+(sameName?' #'+id:''));
    }
  };
  if (members) members.forEach(addMember);
  else if (regionId && !library.regions[regionId]) addMember(regionId);
  labels.set('','板块默认');
  for(const row of Object.values(library.regions)){
    if(row.id===MATERIAL_ANY_REGION_ID || row.scopeKind==='direct' && !row.realmOverride)continue;
    if(groups.has(row.id))labels.set(row.id,'地区组合 · '+row.name);
    else if(row.scopeKind==='direct')labels.set(row.id,'指定地区 · '+row.name);
    else if(!labels.has(row.id)){
      if(row.realmOverride)addMember(row.id);
      else labels.set(row.id,calendarScopePath(data,row.id));
    }
  }
  const counts=new Map();
  for(const name of labels.values())counts.set(name,(counts.get(name)||0)+1);
  for(const [id,name] of labels)if(counts.get(name)>1)labels.set(id,name+' #'+id);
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
  // 与保存时一致，原提供组换历后，仍在共用的组继续读取原来的定义。
  const rules=[materialLibrary.boardRealmOverride,...Object.values(materialLibrary.regions).map(row=>row.realmOverride)].filter(Boolean);
  const referenced=new Set(rules.filter(rule=>!rule.worldCalendar).map(rule=>rule.realmId).filter(Boolean));
  for(const id of changes.keys()){
    const old=id?data.materialLibrary.regions[id]?.realmOverride:data.materialLibrary.boardRealmOverride;
    const spec=old?.worldCalendar,key=old?.realmId || spec?.realmId;
    if(typeof spec==='object' && key && referenced.has(key) &&
      !rules.some(rule=>typeof rule.worldCalendar==='object' && (rule.realmId || rule.worldCalendar?.realmId)===key)){
      materialLibrary.calendarByRealm={...materialLibrary.calendarByRealm,[key]:spec};
    }
  }
  return {...data,materialLibrary};
}

function calendarBindings(data,original,views) {
  const calendars=registeredWorldCalendars(data);
  const numbers=calendarNumbers(data,calendars);
  const sources=new Map(views.map(view=>[view.realmId,view.label]));
  for(const row of Object.values(data.materialLibrary.regions)) {
    const rule=row.realmOverride;
    if(typeof rule?.worldCalendar!=='object')continue;
    const key=rule.realmId || rule.worldCalendar.realmId;
    if(key)sources.set(key,calendarScopePath(data,row.id)+' · '+calendarPresetTitle({realmId:key,calendarSpec:rule.worldCalendar}));
  }
  const archive={...data.sharedMaterials?.calendarByRealm,...data.materialLibrary.calendarByRealm};
  const retained={...data.materialLibrary,calendarByRealm:{...archive}};
  if(Object.keys(archive).some(key=>!sources.has(key)))releaseUnusedCalendars(retained);
  const rows=[];
  for(const [key,spec] of calendars){
    if (key==='gregorian' || original.worldCalendar && (original.realmId || original.worldCalendar.realmId)===key) continue;
    if (archive[key] && !sources.has(key) && !retained.calendarByRealm?.[key] && original.realmId!==key) continue;
    const label=sources.get(key) || '资料保留 · '+calendarPresetTitle({realmId:key,calendarSpec:spec});
    rows.push(['bound:'+key,'共用 · '+label+' · '+numbers.get(key)]);
  }
  return rows;
}

const sections=[['date','月份或大时期'],['week','循环日'],['clock','时刻'],['weather','天象物候'],['note','给副 AI 的注释'],['daylight','昼夜与日照']];
const periodNames={2:['日间','夜间'],8:gregorianPreset.periods.map(p=>p.name)};
function periodLabels(readOnly){
  if(!readOnly)return '<div class="lj-realm-heading" data-period-labels>'+button('lay-periods="2"','铺 2 签 · 日间、夜间')+
    button('lay-periods="8"','铺 8 签 · 清晨至凌晨')+'<small>只添名称，不填起止。</small></div>';
  const rows=gregorianPreset.periods;
  const two=n=>String(n).padStart(2,'0');
  return '<div class="lj-realm-tags" aria-label="公历时段">'+rows.map(({id,name,startHour},i)=>{
    const end=(rows[(i+1)%rows.length].startHour+23)%24;
    return '<span data-period-tag="'+id+'">'+name+'<small>'+two(startHour)+':00–'+two(end)+':59</small></span>';
  }).join('')+'</div>';
}
const weatherKey='<div class="lj-realm-weather" aria-label="内置天气">'+gregorianPreset.weather.map(({id,name,hue})=>
  '<span data-weather-tag="'+id+'" style="--lj-weather-hue:'+hue+'">'+name+'</span>').join('')+'</div>';
const button=(action,label,extra='')=>'<button type="button" data-'+action+' '+extra+'>'+label+'</button>';
const nextWeekId=()=>'d'+crypto.randomUUID().slice(0,8);
const cycleRow=(word,id=nextWeekId())=>'<div><input required data-week-id="'+esc(id)+'" aria-label="循环日名" value="'+esc(word)+'" placeholder="日名（必填）">'+button('remove-day','×','aria-label="删除该日"')+'</div>';
const mergedWeekIds=new WeakMap();
function weekIds(panel,names) {
  const cells=[...panel.querySelectorAll('[data-week-cells] input')];
  if(cells.length)return cells.map(field=>field.dataset.weekId);
  const line=panel.querySelector('[name=weekNames]');
  const ids=mergedWeekIds.get(line) || new Map();
  mergedWeekIds.set(line,ids);
  return names.map(name=>{
    if(!ids.has(name))ids.set(name,nextWeekId());
    return ids.get(name);
  });
}
function weekEntries(panel) {
  const cells=[...panel.querySelectorAll('[data-week-cells] input')];
  if(cells.length)return cells.map(field=>field.value.trim());
  return calendarWords(panel.querySelector('[name=weekNames]').value);
}
const rowBlock=(type,title,label)=>'<div class="lj-realm-heading"><h3>'+title+'</h3><small data-'+type+'-count></small>'+button('add-'+type,'＋'+label)+'</div><div data-'+type+'s></div>';

function calendarPanel(doc,mode,spec={},guide=false) {
  const panel=doc.createElement('div');
  const reading=mode==='place';
  const editable=mode==='vocabulary' || modes.some(([key])=>key===mode);
  panel.toggleAttribute('data-editable',editable);
  const natural=!guide && !spec.seasonNames?.length;
  const seasons=(natural?'<button type="button" data-add-cell="Seasons">春、夏、秋、冬　＋自定季名或大时期</button>':'')+
    '<label class="lj-cell-Seasons"'+(natural?' hidden':'')+'>季名或大时期 · 用顿号隔开<input name="seasonNames" placeholder="留空用春夏秋冬，如恒纪元、乱纪元" value="'+esc((spec.seasonNames || []).join('、'))+'"></label>';
  const fields={
    date:'<div data-mode-slot></div><div data-custom'+(editable?'':' hidden')+'>'+
      (mode==='custom'?'<div data-month-box>'+rowBlock('month','月份表','加一月')+'<datalist id="lj-local-seasons"></datalist></div>':'')+
      (mode==='seasonal'?seasons:'')+'</div>',
    week:modeRows('weekMode','周制',weeks,spec.weekMode || (mode==='seasonal'?'none':gregorianPreset.weekMode),guide)+
      '<small id="lj-week-effect" data-week-effect></small>'+
      '<div data-week-names><div class="lj-realm-heading" data-week-tools><h3>循环日名</h3>'+
      button('lay="7"','铺 7 格')+button('lay="10"','铺 10 格')+button('week-convert','','hidden')+button('lay="1"','＋加一日')+'</div>'+
      '<input name="weekNames" aria-label="循环日名，按顺序用顿号隔开" placeholder="必填，如迎星日、停泊日、启航日" value="'+esc((spec.weekNames || []).join('、'))+'">'+
      '<div data-week-cells>'+(spec.weekNames || []).map((word,i)=>cycleRow(word,cycleDayId(spec,i))).join('')+'</div></div>',
    clock:modeRows('clockMode','计时方式',clocks,spec.clockMode || gregorianPreset.clockMode)+
      '<div data-clock-table hidden></div><div data-period-key></div>'+
      rowBlock('period','作品时段签','加一个')+'<small data-period-overlap role="status" hidden></small>',
    weather:rowBlock('weather','作品天象与物候','加一个'),
    note:'<textarea name="timekeepingNote" aria-label="给副 AI 的注释" rows="3" placeholder="写给识别副 AI 的话，如花瓣变蓝时进入燃灯">'+esc(spec.timekeepingNote || gregorianPreset.timekeepingNote)+'</textarea>'+
      '<div class="lj-realm-heading">'+button('insert-note','＋插入「此处无时间」')+button('clear-note','清空')+'</div>'
  };
  panel.innerHTML=sections.map(([key,title],index)=>{
    if(key==='daylight' && !reading)return '<div data-light-panel></div>';
    const locked=reading || !editable && !['date','daylight'].includes(key);
    const body=locked?'<div data-vocabulary="'+key+'"></div>'+(key==='clock'?'<div data-period-key></div>':'')+
      (reading?'':button('customize','在此处另设')) : fields[key];
    const band=reading?(index?'天象与日照':'日期与时刻'):(index?'用到再添':'默认就能用');
    return (index%3===0?'<h3 class="lj-realm-band">'+band+'</h3>':'')+
      '<details class="lj-realm-field" data-field="'+key+'"><summary><span>'+title+'</span><span class="lj-realm-sum"><i></i><small></small></span></summary>'+
      '<div class="lj-realm-fields">'+body+(key==='clock'?'<div data-inherited-clock hidden></div>':'')+'</div></details>';
  }).join('')+'<small data-word-conflict role="status" hidden></small>';
  if(!editable)return panel;
  const monthList=panel.querySelector('[data-months]');
  if (monthList) for(const month of spec.months?.length?spec.months:[{}]) monthList.append(namedRow(doc,'month',month,guide));
  for (const period of spec.customPeriods || []) panel.querySelector('[data-periods]').append(namedRow(doc,'period',period));
  for (const weather of spec.customWeathers || []) panel.querySelector('[data-weathers]').append(namedRow(doc,'weather',weather));
  return panel;
}

function presentation(panel,form,entry,mode) {
  const spec=entry.spec || {}, editable=panel.hasAttribute('data-editable');
  const reading=mode==='place';
  const field=key=>panel.querySelector('[data-field='+key+']');
  function show(key,tag,text,expanded=text){
    const row=field(key), notes=row.querySelector('[data-vocabulary]');
    row.querySelector('.lj-realm-sum i').textContent=tag;
    row.dataset.state=tag;
    row.querySelector('.lj-realm-sum small').textContent=text;
    if(notes){notes.textContent=expanded;notes.hidden=!expanded;}
  }
  const label=(choices,v)=>choices.find(([id])=>id===v)?.[1] || '';
  const compact=words=>words.slice(0,3).join('、')+(words.length>3?' 等':'');
  const data=(type,source)=>editable?[...panel.querySelectorAll('[name='+type+'Name]')].map(f=>f.value.trim()).filter(Boolean):(source || []).map(r=>r.name);
  const months=data('month',spec.months), periods=data('period',spec.customPeriods), weather=data('weather',spec.customWeathers);
  const holder=panel.querySelector('[data-period-key]');
  const civil=entry.civil;
  if(holder.dataset.civil!==String(civil)){
    holder.dataset.civil=String(civil);
    holder.innerHTML=civil || editable?periodLabels(civil):'';
  }
  const actions=holder.querySelector('[data-period-labels]');
  if(actions){
    const taken=new Set(periods.concat([...panel.querySelectorAll('[name=periodAliases]')].flatMap(el=>calendarWords(el.value))));
    for(const b of actions.querySelectorAll('[data-lay-periods]'))b.hidden=periodNames[b.dataset.layPeriods].every(name=>taken.has(name));
    actions.hidden=!actions.querySelector('button:not([hidden])');
  }
  const aliases=rows=>(rows || []).map(r=>r.name + (r.aliases?.length?' · '+r.aliases.join('、'):'')+(r.startTime?' · '+r.startTime+'–'+r.endTime:'')).join('\n');
  const week=editable ? form.elements.weekMode.value : (spec.weekMode || gregorianPreset.weekMode);
  const dayNames=editable?weekEntries(panel):(spec.weekNames || []);
  const days=dayNames.filter(Boolean),lack=dayNames.length-days.length;
  const clock=editable ? form.elements.clockMode.value : spec.clockMode || gregorianPreset.clockMode;
  const note=editable?valueOf(form,'timekeepingNote'):spec.timekeepingNote;
  const localLight=!reading && valueOf(form,'daylightProfile');
  const light=localLight || entry.light;
  const seasons=mode==='seasonal'?calendarWords(form.elements.seasonNames.value):spec.seasonNames;
  const cycle=mode==='custom'?'months':mode==='seasonal'?'seasonal':entry.cycle;
  const date=mode==='vocabulary'?'不另设年月 · 按当前范围取用':entry.free?'随剧情':cycle==='months'?(months.length?'自定月份表 · '+months.length+' 个月 · '+compact(months):'先填第一个月的月名'):
    cycle==='seasonal'?'只记季节 · '+(compact(seasons || []) || '春夏秋冬'):'公历 · 1～12 月';
  const mark=reading?entry.label:mode==='inherit'?'沿用':!editable?'共用':'';
  const monthLines=reading && spec.months?.length?spec.months.map(m=>[m.name,m.days+' 天',m.season && calendarSeasonLabel(m.season,spec),m.aliases?.join('、')].filter(Boolean).join(' · ')).join('\n'):date;
  show('date',mark || (mode==='gregorian'?'默认':mode==='custom' && !months.length?'待填':'已选'),date,monthLines);
  show('week',mark || (week==='none'?'未用':week==='seven_day'?'默认':week==='custom_cycle' && (!days.length || lack)?'待填':'已选'),
    week==='custom_cycle'?(lack?dayNames.length+' 格 · 还差 '+lack+' 个日名':days.length?days.length+' 天一轮 · '+compact(days):'先填循环日名'):label(weeks,week),
    label(weeks,week)+(week==='custom_cycle'?' · '+days.join('、'):''));
  const civilSummary=civil?' · '+gregorianPreset.periods.length+' 个时段':'';
  show('clock',mark || (clock===gregorianPreset.clockMode && !periods.length?'默认':'已选'),
    label(clocks,clock)+civilSummary+(periods.length?' · '+(civil?'另添 ':'')+periods.length+' 个 · '+compact(periods):''),
    [civil?'':label(clocks,clock),aliases(spec.customPeriods)].filter(Boolean).join('\n'));
  const builtins=entry.gregorianWeather && !entry.free && cycle==='gregorian';
  const sample=form.querySelector('#lj-realm-sample'),example=builtins?'微风':weather[0];
  if(sample)sample.placeholder='写一句带地点和时间的故事。'+(example?'也可写「天气：'+example+'」。':'');
  const weatherPanel=field('weather').querySelector('.lj-realm-fields');
  const tags=weatherPanel.querySelector('.lj-realm-weather');
  if(builtins && !tags)weatherPanel.insertAdjacentHTML('afterbegin',weatherKey);
  if(!builtins)tags?.remove();
  const added=weather.length+' 个 · '+compact(weather);
  show('weather',weather.length?'已填':mark || (builtins?'默认':'选填'),
    builtins?gregorianPreset.weather.length+' 种内置天气'+(weather.length?' · 另添 '+added:''):
      weather.length?added:'未设天象',aliases(spec.customWeathers));
  show('note',note?'已填':'选填',note || '未填写',note || '');
  if(reading)field('note').hidden=!note;
  const fieldLight=field('daylight');
  const local=entry.free?[]:[...fieldLight.querySelectorAll('[data-exceptions]>[data-kind]')];
  const lighting=label(daylight,light);
  if(local.length){
    const first=local[0],setting=first.querySelector('select');
    const names=[...first.querySelectorAll('[data-light-choices] input:checked')].map(box=>box.nextElementSibling.textContent);
    const [rise,set]=[...first.querySelectorAll('[type=time]')].map(box=>box.value);
    const fixed=setting.value==='fixed';
    const state=!names.length?'待选月份或季节':!setting.value?'待选日照':fixed && (!rise || !set)?'待填日出日落':
      fixed?rise+'–'+(set<rise?'次日':'')+set:setting.selectedOptions[0].textContent;
    const summary=[lighting,compact(names),state,local.length>1?'等 '+local.length+' 条':''].filter(Boolean).join(' · ');
    show('daylight',state.startsWith('待')?'待填':'已选',summary);
  }else{
    const inherited=!entry.free && !localLight && entry.lightSource?.length;
    show('daylight',localLight?'已选':reading?mark:'沿用',lighting+(inherited?reading?' · '+inherited+' 条例外':' · 沿用上级 '+inherited+' 条':''),
      reading?[daylightHint(light,entry.cycle),entry.lightDetails].filter(Boolean).join('\n'):undefined);
  }
  const count=panel.querySelector('[data-month-count]');
  if(count){
    const days=[...panel.querySelectorAll('[name=monthDays]')];
    count.textContent=days.length+' 个月 · 一年 '+days.reduce((n,v)=>n+Number(v.value || 0),0)+' 天';
  }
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
    for(const word of weekEntries(panel)){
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
    paper:ui.bridge.store.read().extensionUi?.paperTexture!==false,
    ui,readScene:ui.engine.resolveTimeStateDetailed,
    editRegionGroup:ui.editRegionGroup,source,
    data:changes=>previewScopes(ui.engine.data,changes), raw:()=>ui.bridge.store.read().materialLibrary || {},direct,
    readPlaceEntries:()=>ui.bridge.store.read().placeExclusiveEntries,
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

export async function openRealmCalendarDialog({doc,data:getData,raw,readPlaceEntries,commit,checkImpact,direct,editRegionGroup,source,project=false,theme='auto',paper=true,readScene,ui},regionId) {
  if (doc.querySelector('dialog[data-realm-editor]')) return false;
  if (!doc.getElementById('lj-realm-calendar-style')) {
    const style=doc.createElement('link');
    style.id='lj-realm-calendar-style';style.rel='stylesheet';style.href=new URL('./realm-calendar-editor.css',import.meta.url).href;
    doc.head.append(style);
  }
  let data=getData(new Map());
  let {labels,groups,initial}=calendarChoices(data,regionId,direct,ui?.bridge?.catalog);
  const choose=initial===null?'<option selected disabled value="@choose">请选择要修改的地区</option>':'';
  const groupButtons=editRegionGroup?'<button type="button" data-realm-group="new" aria-haspopup="dialog">新建组合</button>'+
    '<button type="button" data-realm-group="edit" aria-haspopup="dialog" hidden>编辑组合</button>':'';
  const dialog=doc.createElement('dialog');dialog.dataset.realmEditor='';
  // LJ-R62-REALM-PAPER: a host-mounted dialog cannot inherit the panel iframe's theme.
  const activeTheme=theme!=='auto' ? theme : doc.querySelector('.wb-host-shell:not([hidden]),#living-japan-viewport')?.dataset.theme ||
    doc.documentElement.dataset.ljHostTheme || doc.body.dataset.theme || doc.documentElement.dataset.theme ||
    (doc.defaultView?.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'night' : 'day');
  dialog.dataset.theme=['night','dark'].includes(activeTheme) ? 'night' : 'day';
  dialog.dataset.tex=paper?'on':'off';
  dialog.toggleAttribute('data-has-trial',Boolean(readScene));
  dialog.setAttribute('aria-labelledby','lj-realm-heading');
  const origin=source ? source.target+(source.name?'「'+source.name+'」':'') :
    groups.has(regionId)?'地区组合「'+groups.get(regionId).name+'」':
    ui?.state?.page==='package'?'词条':project?'作品':'地区';
  const from='返回'+origin;
  dialog.innerHTML='<form novalidate><header><h2 id="lj-realm-heading" title="'+esc(from)+'">地区与历法</h2>'+
    '<div class="lj-realm-tabs">'+button('writing','填写处','aria-pressed="true"')+button('examples','示例 · 5','aria-pressed="false"')+'</div>'+
    '<input type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-scope-search aria-label="搜历法、地区组合或短号" placeholder="搜历法、地区组合或短号">'+
    button('new-calendar','＋新建历法')+button('realm-close','×','aria-label="关闭地区与历法" title="关闭（Esc）"')+'</header>'+
    '<div class="lj-realm-return">'+button('realm-cancel','← '+esc(from),'title="'+esc(from)+'"')+'</div>'+
    '<nav class="lj-realm-tabs" data-worlds hidden>'+calendarExamples.map(({title},i)=>button('world="'+i+'"',esc(title))).join('')+'</nav>'+
    '<div class="lj-realm-work"><aside class="lj-realm-rail"><div class="lj-realm-heading"><h3>历法预设</h3><small>生效于几组</small></div>'+
    '<nav aria-label="历法预设和地区" data-scope-list></nav></aside>'+
    '<div class="lj-realm-scroll"><div class="lj-realm-focus"><div class="lj-realm-heading"><h3 data-realm-name></h3><small data-preset-number hidden></small><input data-preset-name aria-label="新历法名" title="新历法名" placeholder="新历法名（必填）" autocomplete="off" hidden>'+
    '<details class="lj-realm-scope"><summary>管理 ▾</summary><div>'+button('rename-calendar','改名','hidden')+button('shared-calendar','编辑共用历法','hidden')+groupButtons+button('manage','删除历法')+'</div></details></div>'+
    '<div class="lj-realm-reach"><label for="lj-realm-scope" data-realm-where>查看</label><select id="lj-realm-scope" name="scope">'+choose+options([...labels],initial??'@choose')+'</select>'+
    '<small data-scope-effect></small>'+button('associate','改范围 ▾','title="修改生效的地区组合" aria-expanded="false"')+'</div><div data-binding-summary hidden></div><div data-management hidden></div></div><div data-rule></div></div>'+
    (readScene ? '<aside class="lj-realm-trial"><div class="lj-realm-heading"><label for="lj-realm-sample">试一句</label>'+button('trial-expand','试一句','aria-expanded="false" aria-controls="lj-realm-sample"')+button('calendar-next','换一句','hidden')+button('try-scene','本地试算')+'</div>'+
    '<textarea id="lj-realm-sample"></textarea><div data-scene-result aria-live="polite"></div></aside>' : '')+
    '</div><footer><small data-pending hidden></small><div role="alert"></div>'+button('realm-restore','恢复此处')+
    button('copy-calendar','拷成我的新历法','hidden')+
    button('discard-edits','放弃改动','hidden')+'<button type="submit" data-realm-save>保存</button></footer></form>';
  const form=dialog.querySelector('form'), area=form.querySelector('[data-rule]'), scope=form.elements.scope;
  const alert=form.querySelector('[role=alert]'),restore=form.querySelector('[data-realm-restore]');
  const saveButton=form.querySelector('[data-realm-save]'),pending=form.querySelector('[data-pending]');
  const editGroup=form.querySelector('[data-realm-group=edit]');
  let viewedScope=scope.value,dirty=false,saving=false,committed=false,confirmation;
  let original,currentMode,currentPanel,modeDrafts,conflicts,inheritedRealm,inheritedSource,viewedPlace;
  let drafts=new Map(),editors=new Map();
  let world=null,authorState,sentence=0,exampleData,openField='';
  const newPresets=new Map();
  const allocated=new Set();
  function issueId(civil=false) {
    const id=nextScopeNumber(raw(),'CL_P',[...registeredWorldCalendars(data).keys(),...allocated],readPlaceEntries?.());
    allocated.add(id);
    return civil?'@'+id+'/civil':id;
  }
  const pendingKey='@draft:new';
  let proposal=null;
  const presetName=form.querySelector('[data-preset-name]'),associate=form.querySelector('[data-associate]');
  const rename=form.querySelector('[data-rename-calendar]'),sharedCalendar=form.querySelector('[data-shared-calendar]');
  let renaming=null;
  const binding=form.querySelector('[data-binding-summary]'),discard=form.querySelector('[data-discard-edits]');
  const where=form.querySelector('[data-realm-where]');
  const pendingName=()=>proposal?.name.trim() || '未命名历法';
  const scopes=form.querySelector('[data-scope-list]'),search=form.querySelector('[data-scope-search]');
  const management=form.querySelector('[data-management]'),nameBox=form.querySelector('[data-realm-name]');
  const nextSentence=form.querySelector('[data-calendar-next]'),copyButton=form.querySelector('[data-copy-calendar]');
  const sample=form.querySelector('#lj-realm-sample');
  const calendars=()=>world?exampleData:getData(drafts);
  const groupCaption=group=>labels.get(group.id)?.replace(/^地区组合 · /u,'') || group.name;
  function scopeIssue(projected,ids=[]){
    if(world || project)return '';
    const changed=new Set([...drafts.keys(),...ids]);
    return changed.size?calendarScopeConflict(getData(new Map()),projected,changed):'';
  }
  const localRule=(data,id)=>id?data.materialLibrary.regions[id]?.realmOverride:data.materialLibrary.boardRealmOverride;
  const byScope=(data,key)=>resolveWorldCalendar(data,key ? {id:key,realmOverride:localRule(data,key)} : undefined);
  // LJ-PILOT-PRESET · 改名只改显示。共用组与已有条件按原编号取同一份定义。
  function personalSource(view,key) {
    if(world || project || proposal || !key || key==='gregorian')return;
    const stored=raw();
    for(const id of labels.keys()){
      const rule=localRule(view,id);
      if(typeof rule?.worldCalendar!=='object' || (rule.realmId || rule.worldCalendar.realmId)!==key)continue;
      const personal=drafts.get(id) || (id?stored.regions?.[id]?.realmOverride:stored.boardRealmOverride);
      if(typeof personal?.worldCalendar==='object')return {id};
      return;
    }
    const saved=stored.calendarByRealm?.[key],here=stored.regions?.[viewedScope]?.realmOverride;
    if(saved && !here?.worldCalendar && here?.realmId===key && groups.has(viewedScope) &&
      !view.sharedMaterials?.calendarByRealm?.[key] && view.materialLibrary.calendarByRealm?.[key]===registeredWorldCalendars(view).get(key))
      return {id:viewedScope,saved};
  }
  function nameTaken(name,except) {
    if(name==='公历' || name==='gregorian' || scopeNumberQuery(name))return true;
    const active=new Set(availableCalendarViews(data).map(view=>view.realmId));
    for(const [key,spec] of registeredWorldCalendars(data)){
      if(key!==except && active.has(key) && (key===name || spec.name===name))return true;
    }
    return false;
  }
  function groupStats(library,key) {
    const own=[],inherited=[];
    for(const group of groups.values()){
      if(byScope(library,group.id).realmId!==key)continue;
      const rule=localRule(library,group.id);
      (rule?.worldCalendar || rule?.realmId?own:inherited).push(group);
    }
    return {own,inherited};
  }
  const scopeStats=(own,inherited)=>[own.length?'单独指定 '+own.length+' 组':'',inherited.length?'沿用 '+inherited.length+' 组':''].filter(Boolean).join(' · ');
  let scopePreview=null,scopeSignature='';
  function refreshRail() {
    const term=search.value.trim().toLowerCase();
    const pos=scopes.scrollTop;
    const bucket=new Map();
    const projected=proposal?proposedData():scopePreview || data;
    const numbers=world?new Map():calendarNumbers(projected);
    const wanted=scopeNumberQuery(term);
    for(const [key,name] of labels){
      const example=world?.groups.find(g=>g.id===key);
      const fresh=key===pendingKey;
      const realm=example || fresh?null:byScope(projected,key);
      const id=example?.id || (fresh?pendingKey:realm.realmId);
      const title=example?.name || (id===pendingKey?pendingName():calendarPresetTitle(realm));
      if(!bucket.has(id))bucket.set(id,{id,title,entries:[],total:example?.at.length || 0});
      const item=bucket.get(id);
      if(groups.has(key))item.total++;
      const groupNumber=groups.get(key)?.shortNumber;
      const calNumber=numbers.get(id) || numberedScopeId(id);
      if(wanted ? wanted!==groupNumber && wanted!==calNumber :
        term && ![name,title,groupNumber,calNumber,...(example?.at.flat() || [])].join(' ').toLowerCase().includes(term))continue;
      item.entries.push({key,name,owns:typeof localRule(projected,key)?.worldCalendar==='object'});
    }
    const row=({key,name},content,cls='')=>'<button type="button" class="'+cls+'" data-scope-id="'+esc(key)+'" title="'+esc(name)+'" aria-pressed="'+(key===viewedScope)+'">'+content+
      (!world && key===pendingKey?'<i>新</i>':!world && (drafts.has(key) || key===viewedScope && dirty)?'<i>改</i>':'')+'</button>';
    scopes.innerHTML=[...bucket.values()].filter(b=>b.entries.length).sort((a,b)=>Number(b.id==='gregorian')-Number(a.id==='gregorian')).map(({id,title,entries,total})=>{
      const owner=entries.find(e=>e.key===viewedScope) || entries.find(e=>e.owns) || entries[0];
      const other=id===pendingKey && !term?[]:entries.filter(e=>e!==owner);
      return row(owner,'<span>'+esc(title)+(id==='gregorian' && labels.has('') && byScope(projected,'').realmId==='gregorian'?' · 默认':'')+
        '</span><small>'+(id===pendingKey&&!total?'待选组':total?total+' 组':owner.key?'当地单设':'板块默认')+'</small>','lj-realm-preset')+
        (other.length?'<details class="lj-realm-places" '+(term?'open':'')+'><summary>其他适用地区 · '+other.length+'</summary>'+
          other.map(e=>row(e,esc(e.name))).join('')+'</details>':'');
    }).join('') || '<small>没有相符的历法或地区</small>';
    scopes.scrollTop=pos;
  }
  search.oninput=refreshRail;
  search.onkeydown=event=>{if(event.key==='Enter')event.preventDefault();};
  scopes.onclick=event=>{
    const item=event.target.closest('[data-scope-id]');
    if(!item)return;
    if(doc.defaultView.innerWidth<=880){search.value='';refreshRail();}
    if(item.dataset.scopeId===viewedScope)return;
    scope.value=item.dataset.scopeId;
    scope.onchange();
    scopes.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  };
  function readRealm({preview=false}={}) {
    if(!labels.has(viewedScope))throw Error('先选择一处地区。');
    if(viewedPlace)return preview?{realm:viewedPlace.realm,data,scopeId:viewedScope,group:viewedPlace.name,
      conflict:scopeIssue(data)}:viewedPlace.realm;
    let rule;
    form.toggleAttribute('data-trying',preview);
    try{rule=readRule(viewedScope);}finally{form.removeAttribute('data-trying');}
    const id=proposal?.selected.values().next().value || viewedScope;
    const awaitingGroup=!!proposal && id===pendingKey;
    const changes=proposal && !awaitingGroup?proposalChanges(rule,proposal.id):new Map([[id,rule]]);
    if(!proposal && !world){
      const editor=editors.get(id);
      if(editor.choice===currentMode && typeof original.worldCalendar==='object' && typeof rule?.worldCalendar==='object')
        editor.definition=rule;
      keepBoundSources(changes,data,false);
    }
    const combined=previewScopes(data,changes);
    const realm=byScope(combined,id);
    return preview?{realm,data:combined,scopeId:id,example:!!world,awaitingGroup,conflict:scopeIssue(combined,changes.keys()),
      group:world?.groups.find(g=>g.id===id)?.at.map(([label])=>label).join('、') || groups.get(id)?.name}:realm;
  }
  const runTrial=ui?.bridge?.session?.preview && !project ? (text,preview)=>
    ui.bridge.session.preview(undefined,{calendarTrial:{text,includeBodies:false,
      projection:{library:preview.data.materialLibrary,realm:preview.realm}}}) : null;
  async function readTrialBody(row,state){
    const session=ui.bridge.session;
    await session.ensureBodies([row.packageId]);
    const engine=session.engine, item=engine.data.packages.find(p=>p.id===row.packageId);
    if(!item || item.materialFragmentId!==row.id)return '';
    const {body}=engine.resolveEffectiveBody(item,state,ui.bridge.store.read().livingJapanTextOverrides);
    return row.leadParagraphs ? selectedEventText(body || '',row.leadParagraphs) : body;
  }
  const trial=sample?mountCalendarTrial({form,readScene,readRealm,focusCondition,runTrial,readTrialBody}):null;
  const resetScene=()=>trial?.reset();
  const monthList=()=>area.querySelector('[data-months]');
  const weatherList=()=>area.querySelector('[data-weathers]');
  const periodList=()=>area.querySelector('[data-periods]');
  // LJ-R77-REVEAL: move only this dialog's body, and only far enough to read a newly exposed control.
  function reveal(first,last=first) {
    if(!first || !last || !area.contains(first) || !last.getClientRects().length)return;
    const scroller=area.parentElement,view=scroller.getBoundingClientRect();
    const head=management.parentElement;
    const inset=doc.defaultView.getComputedStyle(head).position==='sticky'?head.offsetHeight:0;
    const top=first.getBoundingClientRect().top-view.top-inset,bottom=last.getBoundingClientRect().bottom-view.bottom;
    if(top<0)scroller.scrollTop+=top-6;
    else if(bottom>0)scroller.scrollTop+=Math.max(0,Math.min(top-6,bottom+6));
  }
  function reportProblem(error){
    alert.textContent=error.message;
    const field=error.field;
    if(!field)return;
    trial?.collapse();
    const section=field.closest('[data-field]');
    if(section)openSection(section.dataset.field);
    field.focus({preventScroll:true});
    reveal(field);pointNext(field);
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
    if(dirty || proposal)affected.add(viewedScope);
    discard.hidden=!!world || !affected.size;
    pending.hidden=false;
    if(world){pending.textContent='示例里的改动切换后复原。';return;}
    const wasDirty=saveButton.classList.contains('is-dirty');
    const count=affected.size;
    saveButton.hidden=!count;
    saveButton.textContent=count>1?'保存 '+count+' 处':project?'保存':'保存历法';
    saveButton.classList.toggle('is-dirty',!!count);
    pending.classList.toggle('is-dirty',!!count);
    if(dirty && !scopes.querySelector('[aria-pressed=true] i'))refreshRail();
    pending.textContent=count?(proposal && !proposal.selected.size?'待选组 · ':'待保存 · ')+
      [...affected].map(id=>id===pendingKey?pendingName():labels.get(id)).join('、'):'尚无改动';
    if(!wasDirty && count && !proposal)pointNext(saveButton);
  }
  // LJ-R77-REALM-FORM: keep the input for each calendar choice local to its own scope.
  function showFields() {
    const mode=form.elements.calendarMode.value,bound=mode.startsWith('bound:');
    if (!modeDrafts.has(mode)) {
      const initial=mode===currentMode, spec=initial && typeof original.worldCalendar==='object'?original.worldCalendar:undefined;
      let key=proposal?proposal.id:initial && !bound ? original.realmId || spec?.realmId || '' :
        !world && !bound && mode!=='inherit' ? newPresets.get(viewedScope) || '' : '';
      if(!world && !key && ['custom','seasonal','vocabulary'].includes(mode))key=issueId();
      const lights=localLightEditor(doc,initial?original.daylightRules:null,invalid,reveal);
      modeDrafts.set(mode,{panel:calendarPanel(doc,mode,spec,ui?.bridge.workflowDemo?.calendarPractice),key,lights,edited:false});
    }
    const entry=modeDrafts.get(mode);
    if (entry!==currentPanel) {
      currentPanel=entry;
      const slot=area.querySelector('[data-panel]');
      const choice=area.querySelector('[data-calendar-choice]'),day=area.querySelector('[data-day-choice]');
      slot.replaceChildren(entry.panel);
      entry.panel.querySelector('[data-mode-slot]').replaceChildren(choice);
      reflectMode(form.elements.calendarMode);
      const light=entry.lights.element;
      light.classList.add('lj-realm-field');
      light.dataset.field='daylight';
      light.querySelector('[data-day-choice]')?.remove();
      light.querySelector('summary').after(day);
      entry.panel.querySelector('[data-light-panel]').replaceChildren(light);
      openSection(openField);
      const nameField=form.elements.calendarName;
      const hideMarker=!!proposal || !!world || bound || !['custom','seasonal'].includes(mode) ||
        mode===currentMode && typeof original.worldCalendar==='object';
      nameField.value=entry.name || '';
      area.querySelector('[data-marker]').hidden=hideMarker;
      area.querySelector('[data-marker-title]').hidden=hideMarker;
      const follow=mode==='inherit' || bound && mode.slice(6)===inheritedRealm.realmId;
      const spec=follow?inheritedRealm.calendarSpec:bound?registeredWorldCalendars(data).get(mode.slice(6)):
        mode===currentMode?original.worldCalendar:null;
      entry.lightSource=follow?inheritedRealm.daylightRules:null;
      entry.spec=spec;
      entry.missing=follow?!!inheritedRealm.missingCalendar:bound && !spec;
      showClockTable(area.querySelector('[data-inherited-clock]'),!entry.panel.hasAttribute('data-editable') && spec?.clockMode || '',true);
      entry.cycle=mode==='custom'?'months':mode==='seasonal'?'seasonal':spec?.cycleMode || (spec?.months?.length?'months':'gregorian');
      entry.free=entry.missing || (follow || mode==='vocabulary') && inheritedRealm.calendarBase==='free' && !hasCalendarCycle(spec);
      entry.civil=world?viewedScope==='x_kanto' && mode==='gregorian':
        mode==='inherit'?inheritedRealm.realmId==='gregorian':mode==='gregorian' && (!entry.key || entry.key==='gregorian');
      entry.gregorianWeather=follow?usesGregorianWeather(weatherCalendar(inheritedRealm)):
        !entry.missing && usesGregorianWeather({realmId:bound?mode.slice(6):entry.key,cycleMode:entry.cycle});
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
    const displayName=proposal?pendingName():entry.name || editors.get(viewedScope).title;
    if(displayName && !bound && (proposal || entry.name || mode===currentMode))draft={...draft,name:displayName};
    const seasons=calendarSeasons(draft);
    const lights=entry.lights.element;
    lights.toggleAttribute('data-free',entry.free);
    if(!entry.free)entry.lights.refresh(draft,form.elements.daylightProfile.value?null:entry.lightSource);
    const lightHeading=lights.querySelector('summary');
    const extra=entry.free?'':lightHeading.textContent;
    lightHeading.innerHTML='<span>昼夜与日照</span><span class="lj-realm-sum"><i></i><small></small></span>'+
      '<small id="lj-light-effect" data-light-effect aria-live="polite"></small>';
    lights.querySelector('[data-day-choice] h3').textContent=extra;
    if (panel.hasAttribute('data-editable')) {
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
      reflectMode(form.elements.clockMode);
      showClockTable(panel.querySelector('[data-clock-table]'),clockMode);
      const overlap=panel.querySelector('[data-period-overlap]');
      overlap.textContent=periodOverlap(panel,clockMode);
      overlap.hidden=!overlap.textContent;
      const effect=panel.querySelector('[data-week-effect]');
      reflectMode(form.elements.weekMode);
      panel.querySelector('[data-week-names]').hidden=!customWeek;
      const split=!!panel.querySelector('[data-week-cells] input'), names=weekEntries(panel);
      const line=form.elements.weekNames;
      line.hidden=split;
      line.required=customWeek && !split;
      for(const tool of panel.querySelectorAll('[data-lay]:not([data-lay="1"])'))tool.hidden=split || !!names.length;
      const convert=panel.querySelector('[data-week-convert]');
      convert.hidden=!names.length || names.some(name=>!name || calendarWords(name)[0]!==name);
      convert.textContent=split?'合为一行':'分成 '+names.length+' 格';
      effect.hidden=!customWeek || split;
      effect.textContent='按顺序填一行，用顿号隔开。也可以分格填。';
      const warning=panel.querySelector('[data-word-conflict]');
      warning.textContent=nameWarning(panel,seasons);
      warning.hidden=!warning.textContent;
    }
    const hint=area.querySelector('[data-mode-effect]');
    const conflict=mode==='inherit' && conflicts.length;
    hint.classList.toggle('is-conflict',Boolean(conflict));
    hint.textContent=entry.missing?'原历法未匹配，保留原编号。可另选历法。':conflict ? conflicts.join('、')+' 使用多套历法，暂按上级。可单独指定当地历法。' :
      bound ? '月表、时段和天象随来源更新，资料仍按各自地区取用。' :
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
    if(!proposal && !world) {
      let current;
      if(dirty){
        try{current=readRealm({preview:true});}
        catch(error){if(!(error instanceof Error) || error instanceof TypeError)throw error;}
      }
      const active=current?.realm || byScope(data,viewedScope);
      const rule=localRule(current?.data || data,viewedScope);
      const signature=JSON.stringify([active.realmId,calendarPresetTitle(active),typeof rule?.worldCalendar,rule?.realmId,current?.conflict]);
      entry.civil=usesDefaultGregorianPeriods(active.realmId,active.calendarSpec);
      entry.gregorianWeather=usesGregorianWeather(weatherCalendar(active));
      if(current)scopePreview=current.data;
      if(current && signature!==scopeSignature){
        const before=binding.textContent;
        refreshScopeLabel();refreshRail();
        if(binding.textContent!==before && !binding.hidden)showChange(binding);
      }
      if(!dirty || current)scopeSignature=signature;
    }else if(proposal && !world){
      form.setAttribute('data-trying','');
      try{proposal.current=readRule(pendingKey);}
      catch(error){if(error instanceof TypeError)throw error;}
      finally{form.removeAttribute('data-trying');}
      if(proposal.selected.size)refreshScopeLabel();
    }
    presentation(panel,form,entry,mode);
    const currentTitle=world?.groups.find(g=>g.id===viewedScope)?.name ||
      calendarPresetTitle({realmId:mode.startsWith('bound:')?mode.slice(6):mode==='inherit'?inheritedRealm.realmId:entry.key,calendarSpec:draft,calendarBase:entry.free?'free':undefined});
    nameBox.textContent=entry.missing?'历法未匹配':currentTitle;
    const main=area.querySelector('[data-mode-effect]');
    main.classList.toggle('is-collapsible',!conflict && !bound);
    const use=form.querySelector('[data-associate]');
    use.hidden=!!world || entry.missing || !proposal && (project || entry.free);
    const manageRule=form.querySelector('[data-manage]');
    const selectedRule=localRule(scopePreview || data,viewedScope);
    manageRule.hidden=!!world || !!proposal || !selectedRule?.worldCalendar && !selectedRule?.realmId ||
      selectedRule?.worldCalendar===gregorianPreset.realmId || !selectedRule?.worldCalendar && selectedRule?.realmId===gregorianPreset.realmId;
    manageRule.textContent=typeof selectedRule?.worldCalendar==='object' && (selectedRule.realmId || selectedRule.worldCalendar.realmId)!=='gregorian' ? '删除历法':'改用公历';
    const key=bound?mode.slice(6):mode==='inherit'?inheritedRealm.realmId:entry.key;
    const numberBox=form.querySelector('[data-preset-number]');
    const activeKey=proposal?.id || (dirty && scopePreview ? byScope(scopePreview,viewedScope).realmId : key || byScope(data,viewedScope).realmId);
    const number=world?'':numberedScopeId(activeKey) || calendarNumbers(scopePreview || data).get(activeKey);
    numberBox.textContent=number || '';
    numberBox.hidden=!number || !!proposal;
    numberBox.title='历法短号';
    const provider=personalSource(scopePreview || data,key);
    rename.hidden=!provider || provider.id!==viewedScope || !!provider.saved || mode!==currentMode || bound;
    sharedCalendar.hidden=!provider || provider.id===viewedScope && !provider.saved;
    resetScene();
    area.querySelector('[data-marker-effect]').textContent='短号自动分配。保存后，其他地区可选「共用」。';
  }
  function refreshScopeLabel(){
    const issue=management.hidden?scopeIssue(proposal?proposedData():scopePreview || data,
      proposal?proposal.selected:scopePreview?[viewedScope]:[]):'';
    binding.classList.toggle('is-conflict',Boolean(issue));
    if(proposal){
      refreshProposalSummary();
      if(issue){binding.textContent=issue;binding.hidden=false;}
      return;
    }
    const view=scopePreview || data;
    const id=viewedScope,regions=view.materialLibrary.regions;
    if(!world && (groups.has(id) || !id)){
      const active=byScope(view,id),key=active.realmId,local=localRule(view,id);
      const {own,inherited}=groupStats(view,key);
      const source=own.find(row=>typeof localRule(view,row.id)?.worldCalendar==='object');
      const origin=active.missingCalendar?'历法未匹配':!id?'':typeof local?.worldCalendar==='object'?'本组提供历法':
        source?'来自 '+source.name:key==='gregorian'?(local?.worldCalendar || local?.realmId?'指定公历':'沿用公历'):
        local?.realmId && active.calendarSpec?'共用已存历法':'沿用上级';
      const used=groups.has(id)?materialCalendarChoices(view,id):[];
      const localInfo=used.length>1?'成员用 '+used.length+' 套历法':used.length && used[0].realmId!==key?'成员用'+calendarPresetTitle(used[0]):'';
      const stats=scopeStats(own,inherited);
      binding.textContent=[origin==='沿用公历' && !own.length?'':origin,stats,localInfo].filter(Boolean).join(' · ');
      binding.hidden=!binding.textContent;
    }
    const count=groups.get(id)?.memberIds.length ?? regions[id]?.memberIds?.length;
    const g=world?.groups.find(g=>g.id===id);
    const usage=groups.has(id)?regionGroupUsage(data,id):null;
    const uses=usage && [usage.TN && '环境 '+usage.TN+' 条',usage.EV && '节庆 '+usage.EV+' 条'].filter(Boolean);
    const where=g?g.at.length+' 组 · '+g.at.reduce((sum,[,n])=>sum+n,0)+' 处':!id?'未单设时沿用':count!=null?count+' 处'+(uses?uses.length?' · '+uses.join(' · '):'':' · 各地单设优先'):
      regionMemberIncludesChildren(data,{id}) || Object.values(regions).some(r=>r.parentId===id)?'含未单设的下辖地区。':'仅此处';
    scope.title=labels.get(id)+(groups.has(id)?' · '+groups.get(id).shortNumber:'');
    form.querySelector('[data-scope-effect]').textContent=where;
    scope.selectedOptions[0].textContent=g?g.at.map(([name])=>name).join('、'):groups.has(id)?groupCaption(groups.get(id)):scope.title;
    if(issue){binding.textContent=issue;binding.hidden=false;}
  }
  function readPlace(id) {
    if(!id || world || project || proposal || groups.has(id))return;
    const row=data.materialLibrary.regions[id],direct=row?.scopeKind==='direct';
    const point=direct && row.memberIds?.length===1?row.memberIds[0]:id;
    const location=calendarMember(data,point,ui?.bridge?.catalog);
    const member=regionMember(data,point);
    if(!direct && (!member.available || regionMemberIncludesChildren(data,{id:point})))return;
    const focus=location || {id:point,parentId:member.parentId};
    const realm=resolveWorldCalendar(data,focus);
    return {realm,name:direct?row.name:member.name,memberId:!direct?point:undefined,managers:calendarManagersForPlace(data,focus)};
  }
  function showPlace() {
    const {realm,managers}=viewedPlace,spec=realm.calendarSpec || {};
    const own=managers.some(row=>row.id===viewedScope);
    const panel=calendarPanel(doc,'place',spec);
    let lightDetails='';
    if(realm.daylightRules?.length){
      const light=localLightEditor(doc,null,invalid,reveal);
      light.refresh(spec,realm.daylightRules);
      lightDetails=light.element.querySelector('[data-from-parent]').textContent;
    }
    presentation(panel,form,{spec,gregorianWeather:usesGregorianWeather(weatherCalendar(realm)),label:own?'本处':'沿用',cycle:spec.cycleMode || (spec.months?.length?'months':'gregorian'),
      free:realm.calendarBase==='free' && !hasCalendarCycle(spec),civil:usesDefaultGregorianPeriods(realm.realmId,realm.calendarSpec),
      light:realm.daylightProfile,lightSource:realm.daylightRules,lightDetails},'place');
    showClockTable(panel.querySelector('[data-inherited-clock]'),spec.clockMode || '',true);
    area.replaceChildren(panel);
    openSection(openField);
    nameBox.textContent=calendarPresetTitle(realm);
    const numberBox=form.querySelector('[data-preset-number]');
    numberBox.textContent=calendarNumbers(data).get(realm.realmId) || numberedScopeId(realm.realmId) || '';
    numberBox.hidden=!numberBox.textContent;
    scope.title=labels.get(viewedScope);
    const number=' #'+viewedScope;
    if(scope.title.endsWith(number))scope.selectedOptions[0].textContent=viewedPlace.name+number;
    associate.hidden=form.querySelector('[data-manage]').hidden=true;
    form.querySelector('.lj-realm-scope').hidden=!editRegionGroup;
    form.querySelector('[data-scope-effect]').textContent=(realm.timeStasis?'时间停滞 · ':'')+'下辖未另设时沿用';
    binding.hidden=false;
    binding.classList.remove('is-conflict');
    binding.replaceChildren();
    if(own){binding.textContent=restore.hidden?'本处原有设置':'本处原有设置 · 恢复后沿用上级';return;}
    binding.append('沿用 ');
    const sources=managers.length?managers:[{id:'',name:'板块默认'}];
    for(const source of sources){
      const caption=labels.get(source.id) || source.name;
      if(!labels.has(source.id)){binding.append(caption);continue;}
      const jump=doc.createElement('button');
      jump.type='button';jump.dataset.ownerScope=source.id;
      jump.textContent=caption+' ↗';
      jump.onclick=()=>{scope.value=source.id;scope.onchange();};
      binding.append(jump);
    }
  }
  function showScope() {
    scopePreview=null;
    viewedPlace=null;
    if(!world)trial?.collapse();
    viewedScope=scope.value;
    form.querySelector('.lj-realm-scope').open=false;
    form.querySelector('.lj-realm-scope').hidden=false;
    hideManager();
    nameBox.hidden=!!proposal;
    rename.hidden=sharedCalendar.hidden=true;
    presetName.hidden=!proposal;
    presetName.title='新历法名';
    presetName.setAttribute('aria-label',presetName.title);
    if(proposal)presetName.value=proposal.name;
    scope.hidden=!!proposal;
    where.textContent=proposal || world?'生效于':'查看';
    associate.textContent=proposal && !proposal.selected.size?'选地区组合 ▾':'改范围 ▾';
    binding.hidden=true;
    if(editGroup)editGroup.hidden=!!world || !groups.has(viewedScope);
    const create=form.querySelector('[data-realm-group=new]');
    if(create)create.hidden=!!world;
    data=calendars();
    dirty=false;currentPanel=null;clearFeedback();
    area.parentElement.scrollTop=0;
    refreshRail();
    trial?.reset(true);
    saveButton.disabled=!labels.has(viewedScope);
    if(saveButton.disabled){
      nameBox.textContent='选择地区';
      form.querySelector('[data-scope-effect]').textContent='';
      form.querySelector('[data-preset-number]').hidden=true;
      form.querySelector('[data-manage]').hidden=form.querySelector('[data-associate]').hidden=true;
      area.innerHTML='<small>各地分别使用当地历法。先选一处，再修改这处的设置。</small>';
      restore.hidden=true;
      return;
    }
    const id=viewedScope,source=raw();
    const library=data.materialLibrary,region=library.regions[id];
    const local=id ? source.regions?.[id]?.realmOverride : source.boardRealmOverride;
    restore.hidden=!!world || !!proposal || !local;
    viewedPlace=readPlace(id);
    if(viewedPlace){showPlace();return;}
    const inheritedData=previewScopes(data,new Map([[id,null]]));
    inheritedRealm=resolveWorldCalendar(inheritedData,id?{id,realmOverride:null}:undefined);
    if (!editors.has(id)){
      original=proposal?proposal.seed:(id?region?.realmOverride:project?local:library.boardRealmOverride) || {};
      if(drafts.has(id))original=drafts.get(id) || {};
      if(!original.worldCalendar && scopeNumberQuery(original.realmId))original={...original,realmId:byScope(data,id).realmId};
      const cal=original.worldCalendar;
      const civil=cal===gregorianPreset.realmId || !cal && original.realmId===gregorianPreset.realmId;
      const bound=!civil && original.realmId && !cal && (registeredWorldCalendars(data).has(original.realmId) || byScope(data,id).missingCalendar);
      currentMode=typeof cal==='object'?(cal.cycleMode==='gregorian'?'gregorian':cal.cycleMode==='seasonal'?'seasonal':cal.months?'custom':'vocabulary'):
        civil?'gregorian':bound?'bound:'+original.realmId:'inherit';
      editors.set(id,{original,currentMode,title:cal?.name,choice:currentMode,modeDrafts:new Map()});
    }
    const editor=editors.get(id);
    ({original,currentMode,modeDrafts}=editor);
    const edit=(drafts.has(id)?drafts.get(id):original) || {};
    const views=availableCalendarViews(data);
    const origin=views.find(view=>view.realmId===inheritedRealm.realmId && view.scopeId!==id);
    inheritedSource=origin && !origin.isDefault && origin.realmId!=='gregorian' ? origin.path : '';
    const use=calendarBindings(data,original,views);
    if(currentMode.startsWith('bound:') && !use.some(([key])=>key===currentMode))
      use.push([currentMode,'未匹配 · '+original.realmId]);
    const inherited=project && !id ? '随作品底图默认' : (id?'沿用上级':'沿用板块原设定')+
      ' · '+calendarPresetTitle(inheritedRealm);
    conflicts=(inheritedRealm.calendarConflicts || []).map(key=>library.regions[key]?.name).filter(Boolean);
    const vocabulary=currentMode==='vocabulary'?[['vocabulary','不另设年月 · 仅登记识别词']]:[];
    const modeChoices=proposal?[...modes,...vocabulary]:[['inherit',inherited],...modes,...vocabulary,...(project && !id ? [] : use)];
    area.innerHTML='<div data-calendar-choice>'+modeRows('calendarMode','历法',modeChoices,editor.choice,ui?.bridge.workflowDemo?.calendarPractice)+'</div>'+
      '<small id="lj-mode-effect" data-mode-effect hidden></small>'+
      '<div data-day-choice>'+select('daylightProfile','当地日照',[['','沿用'],...daylight],edit.daylightProfile,'aria-describedby="lj-light-effect"')+'<h3></h3></div>'+
      '<div data-panel></div>'+
      '<details class="lj-realm-extra" '+(edit.timeStasis!=null || edit.isolateParentUniversal!=null?'open':'')+'><summary>时间停滞<span data-extra-active></span>'+
        (id?'<span data-source-title></span>':'')+'<span data-marker-title> · 历法名</span></summary>'+
        '<div class="lj-realm-grid"><div'+(id?'':' class="lj-realm-wide"')+'>'+select('timeStasis','时间停滞',switches(inheritedRealm.timeStasis),edit.timeStasis,'aria-describedby="lj-clock-effect"')+
        '<small id="lj-clock-effect" data-clock-effect aria-live="polite"></small></div>'+
        (id?'<div>'+select('isolateParentUniversal','只取本地资料',switches(inheritedRealm.isolateParentUniversal),edit.isolateParentUniversal)+
          '<small data-source-effect aria-live="polite"></small></div>':'')+'</div>'+
        '<div data-marker><label>历法名<input name="calendarName" aria-describedby="lj-marker-effect" placeholder="留空自动按月份或季节显示"></label>'+
        '<small id="lj-marker-effect" data-marker-effect aria-live="polite"></small></div>'+
      '</details>';
    refreshScopeLabel();
    if(ui?.bridge.workflowDemo?.calendarPractice)openField='date';
    showFields();
  }
  function readRule(id) {
    const rule={...original},mode=valueOf(form,'calendarMode'),daylightProfile=valueOf(form,'daylightProfile');
    const realmId=proposal?proposal.id:mode.startsWith('bound:') ? mode.slice(6) : currentPanel.key;
    if (realmId) rule.realmId=realmId; else delete rule.realmId;
    if(currentPanel.name && nameTaken(currentPanel.name,realmId))invalid(form.elements.calendarName,'请填写不重复的历法名。');
    if (daylightProfile) rule.daylightProfile=daylightProfile; else delete rule.daylightProfile;
    const lightRules=currentPanel.free?[]:currentPanel.lights.read();
    if(lightRules.length)rule.daylightRules=lightRules;else delete rule.daylightRules;
    if (['custom','seasonal','gregorian','vocabulary'].includes(mode)) {
      const changed=currentPanel.edited || mode!==currentMode;
      if (mode==='gregorian' && !changed && typeof original.worldCalendar!=='object') {
        if(original.worldCalendar || original.realmId!==gregorianPreset.realmId)rule.worldCalendar=gregorianPreset.realmId;
      }
      else if (!changed && typeof original.worldCalendar==='object') rule.worldCalendar={...original.worldCalendar};
      else {
        const prior=mode===currentMode && typeof original.worldCalendar==='object' ? original.worldCalendar : {};
        const spec={...prior,cycleMode:mode==='custom'?'months':mode,clockMode:valueOf(form,'clockMode'),weekMode:valueOf(form,'weekMode')};
        if(mode==='vocabulary')delete spec.cycleMode;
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
        if(spec.weekMode==='custom_cycle'){
          const empty=[...area.querySelectorAll('[data-week-cells] input')].find(f=>!f.value.trim());
          if(empty)invalid(empty,'请填写循环日名或删除空格。');
          spec.weekNames=weekEntries(area);
          if(!spec.weekNames.length)invalid(form.elements.weekNames,'请填至少一个循环日名。');
          spec.weekIds=weekIds(area,spec.weekNames);
        }
        else {delete spec.weekNames;delete spec.weekIds;}
        if (realmId && realmId!==gregorianPreset.realmId) spec.realmId=realmId; else delete spec.realmId;
        rule.worldCalendar=mode===gregorianPreset.cycleMode && (!realmId || realmId===gregorianPreset.realmId || realmId.startsWith('@') && !numberedScopeId(realmId)) &&
          !weathers.length && !periods.length && !note && spec.clockMode===gregorianPreset.clockMode && spec.weekMode===gregorianPreset.weekMode ?
          gregorianPreset.realmId : spec;
      }
    } else delete rule.worldCalendar;
    for (const key of ['timeStasis','isolateParentUniversal']) if (form.elements.namedItem(key)) {
      const value=valueOf(form,key);
      if (value) rule[key]=value==='true'; else delete rule[key];
    }
    if(mode==='gregorian' && rule.worldCalendar==='gregorian' && rule.realmId?.startsWith('@')) delete rule.realmId;
    if ((!rule.realmId || rule.realmId==='gregorian') && typeof rule.worldCalendar==='object') {
      currentPanel.generated ||= issueId(mode==='gregorian');
      rule.realmId=currentPanel.generated;
    }
    if(typeof rule.worldCalendar==='object'){
      const name=proposal?pendingName():currentPanel.name || mode===currentMode && editors.get(id).title;
      if(name)rule.worldCalendar.name=name;
      if(numberedScopeId(rule.realmId))rule.worldCalendar.realmId=rule.realmId;
    }
    const issues=[];
    inspect(rule,realmOverrideSchema,'地区',issues);
    if (typeof rule.worldCalendar==='object') validateCalendarDefinition(rule.worldCalendar,'历法',issues);
    if (issues.length) {
      if (issues[0].path.endsWith('.seasonNames')) invalid(form.elements.seasonNames,issues[0].message);
      if (issues[0].path.endsWith('.weekNames')) invalid(area.querySelector('[data-week-cells] input') || form.elements.weekNames,issues[0].message);
      throw Error(issues[0].message);
    }
    return Object.keys(rule).length?rule:null;
  }
  function openSection(key) {
    openField=key;
    for(const row of area.querySelectorAll('[data-field]'))row.open=row.dataset.field===key;
  }
  function focusCondition(key,rowId){
    if(management.hasAttribute('data-picking'))hideManager();
    openSection(key);
    const section=area.querySelector('[data-field="'+key+'"]');
    let row;
    if(rowId && key==='week'){
      const names=section.querySelector('[data-week-names]:not([hidden])');
      row=names?.querySelector('[data-week-cells]').children[Number(rowId)];
      const line=names?.querySelector('[name=weekNames]:not([hidden])');
      if(line){
        const part=[...line.value.matchAll(/[^,，、｜|\n]+/gu)].filter(m=>m[0].trim())[Number(rowId)];
        if(part){
          line.focus({preventScroll:true});
          line.setSelectionRange(part.index,part.index+part[0].length);
          if(line.scrollWidth>line.clientWidth){
            const style=doc.defaultView.getComputedStyle(line),pen=doc.createElement('canvas').getContext('2d');
            pen.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
            pen.letterSpacing=style.letterSpacing;
            const start=pen.measureText(line.value.slice(0,part.index)).width, length=pen.measureText(part[0]).width;
            line.scrollLeft=start-Math.max(0,(line.clientWidth-length)/2);
          }
          reveal(line);showChange(line);return;
        }
      }
    }else if(rowId){
      const matches=[...section.querySelectorAll('.lj-realm-row')].filter(el=>el.dataset.key===rowId);
      if(matches.length===1)row=matches[0];
    }
    const destination=row || section.querySelector('summary');
    const aliases=key!=='date' && row?.querySelector('.lj-cell-Aliases:not([hidden]) input');
    (aliases || row?.querySelector('input') || destination).focus({preventScroll:true});
    reveal(destination);
    showChange(destination);
  }
  function toggleExample(index) {
    if(index!=null){
      if(!world){
        authorState={labels,groups,drafts,editors,viewedScope,dirty,source:scope.innerHTML,sample:sample?.value,openField,
          proposal,openGroups:!management.hidden && management.hasAttribute('data-picking'),top:area.parentElement.scrollTop};
        proposal=null;
        dialog.removeAttribute('data-creating');
        if(editors.has(viewedScope)){
          const editor=editors.get(viewedScope);
          editor.values=['daylightProfile','isolateParentUniversal','timeStasis'].map(name=>[name,form.elements[name]?.value]);
        }
      }
      world=calendarExamples[index];
      sentence=0;
      const regions=Object.fromEntries(world.groups.map(g=>[g.id,{id:g.id,name:g.name,realmOverride:exampleRule(g)}]));
      exampleData={materialLibrary:{regions,isolatedBoard:true},workCalendarBase:'free'};
      drafts=new Map();editors=new Map();groups=new Map();
      labels=new Map(world.groups.map(g=>[g.id,g.name+' · '+g.at.map(([n])=>n).join('、')]));
      scope.innerHTML=options([...labels],world.says[0][1] || world.groups[0].id);
      for(const tab of form.querySelectorAll('[data-world]'))tab.setAttribute('aria-pressed',Number(tab.dataset.world)===index);
      openField='';
    } else if(world){
      world=null;
      ({labels,groups,drafts,editors,openField,proposal}=authorState);
      dialog.toggleAttribute('data-creating',!!proposal);
      scope.innerHTML=authorState.source;
      scope.value=authorState.viewedScope;
    } else return;
    const ex=!!world;
    dialog.toggleAttribute('data-example',ex);
    form.querySelector('[data-writing]').setAttribute('aria-pressed',!ex);
    form.querySelector('[data-examples]').setAttribute('aria-pressed',ex);
    form.querySelector('[data-worlds]').hidden=!ex;
    if(nextSentence)nextSentence.hidden=!ex;
    copyButton.hidden=!ex;saveButton.hidden=ex;
    search.value='';
    showScope();
    if(ex)showSentence();
    else{
      dirty=authorState.dirty;
      const editor=editors.get(viewedScope);
      for(const [name,value] of editor?.values || [])if(value!=null)form.elements[name].value=value;
      if(editor)showFields();
      trial?.setSample(authorState.sample || '');
      clearFeedback();refreshRail();
      if(authorState.openGroups)groupPicker();
      area.parentElement.scrollTop=authorState.top;
    }
  }
  function showSentence() {
    const [text,id]=world.says[sentence];
    if(id && scope.value!==id){scope.value=id;showScope();showChange(scopes.querySelector('[aria-pressed=true]'));}
    if(nextSentence)nextSentence.textContent='换一句 '+(sentence+1)+'/'+world.says.length;
    trial?.setSample(text);showChange(sample);
  }
  form.querySelector('[data-examples]').onclick=()=>{if(!world)toggleExample(0);};
  form.querySelector('[data-writing]').onclick=()=>toggleExample(null);
  for(const tab of form.querySelectorAll('[data-world]'))tab.onclick=()=>toggleExample(Number(tab.dataset.world));
  if(nextSentence)nextSentence.onclick=()=>{sentence=(sentence+1)%world.says.length;showSentence();};

  function saveDraft() {
    if(proposal){stageProposal();return;}
    if(dirty){
      const rule=readRule(viewedScope);
      keepBoundSources(new Map([[viewedScope,rule]]));
      drafts.set(viewedScope,rule);
    }
    data=calendars();
    scopePreview=null;
    if(scope.value===viewedScope && !editors.has(viewedScope))showScope();
  }
  function stage(id,rule) {
    drafts.set(id,rule);
    editors.delete(id);
  }
  // 更换原来源组时，尚在共用的组合必须继续读到同一份定义。
  function keepBoundSources(changes,base=data,stageNow=true,reset=false) {
    const finalRule=id=>changes.has(id)?changes.get(id):localRule(base,id);
    for(const [id,rule] of changes){
      const old=localRule(base,id);
      const key=old?.realmId || old?.worldCalendar?.realmId;
      if(!key || key==='gregorian' || typeof old.worldCalendar!=='object')continue;
      if(typeof rule?.worldCalendar==='object' && (rule.realmId || rule.worldCalendar.realmId)===key)continue;
      if([...labels.keys()].some(other=>{
        const active=finalRule(other);
        return typeof active?.worldCalendar==='object' && (active.realmId || active.worldCalendar.realmId)===key;
      }))continue;
      const next=[...groups.keys()].find(other=>finalRule(other)?.realmId===key && !finalRule(other).worldCalendar);
      if(!next)continue;
      const draft=reset?null:editors.get(id)?.definition;
      const definition=draft?.realmId===key?draft.worldCalendar:old.worldCalendar;
      const transferred={...finalRule(next),worldCalendar:structuredClone(definition)};
      changes.set(next,transferred);
      if(!stageNow)continue;
      stage(next,transferred);
      editors.delete(id);
      if(newPresets.has(id))newPresets.set(next,key);
      newPresets.delete(id);
    }
  }
  function pickScope(id) {
    search.value='';scope.value=id;
    showScope();
    scopes.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  }
  function manage(label,html,apply) {
    trial?.collapse();
    management.innerHTML=html+'<div class="lj-realm-actions">'+button('dismiss','取消')+button('apply',label)+'</div>';
    management.hidden=false;
    management.querySelector('[data-dismiss]').onclick=()=>{management.hidden=true;};
    management.querySelector('[data-apply]').onclick=()=>{
      try{apply();management.hidden=true;}catch(error){reportProblem(error);}
    };
    management.querySelector('input')?.focus({preventScroll:true});
    area.parentElement.scrollTop=0;
  }
  // 未选组时，草稿只参与试读。真实保存时按原存档格式落在所选组合上。
  function proposalChanges(rule,key){
    const changes=new Map();
    let first=true;
    for(const id of proposal.selected){
      const previous={...localRule(data,id),realmId:key};
      delete previous.worldCalendar;
      if(first){
        first=false;
        Object.assign(previous,rule,{realmId:key,worldCalendar:{...rule.worldCalendar,name:pendingName(),realmId:key}});
      }
      changes.set(id,previous);
    }
    return changes;
  }
  function proposedData(){
    return previewScopes(data,proposalChanges(proposal.current || proposal.seed,pendingKey));
  }
  function refreshProposalSummary(){
    const picked=[...proposal.selected].map(id=>groups.get(id)).filter(Boolean);
    const text=form.querySelector('[data-scope-effect]');
    text.classList.toggle('is-missing',!picked.length);
    if(!picked.length){
      text.textContent='必选 · 还没选地区组合';
      associate.textContent='选地区组合 ▾';
      binding.hidden=true;
      return;
    }
    const {own,inherited}=groupStats(proposedData(),pendingKey);
    const places=new Set(picked.flatMap(group=>group.memberIds));
    text.textContent=picked.slice(0,2).map(groupCaption).join('、')+(picked.length>2?' 等 '+picked.length+' 组':'');
    associate.textContent='改范围 ▾';
    binding.textContent='选中 '+own.length+' 组 · '+places.size+' 处'+
      (inherited.length?'，另有 '+inherited.length+' 组沿用':'');
    binding.hidden=false;
  }
  function leaveProposal(){
    const origin=proposal.from;
    labels.delete(pendingKey);
    editors.delete(pendingKey);
    scope.querySelector('option[data-pending-option]')?.remove();
    proposal=null;
    dialog.removeAttribute('data-creating');
    return origin;
  }
  function stageProposal(){
    const key=proposal.id,name=proposal.name.trim();
    if(!name || nameTaken(name)){
      invalid(presetName,'请填写不重复的历法名，避开已登记的名称和短号。');
    }
    if(!proposal.selected.size){
      if(management.hidden)groupPicker();
      const target=management.querySelector('label:not([hidden])>[data-pick-group]:not([disabled])') ||
        management.querySelector('[data-group-search],[data-create-group]');
      target?.focus();
      pointNext(target?.closest('label') || target || associate);
      throw Error('先勾选生效的地区组合。');
    }
    const rule=readRule(pendingKey);
    const changes=proposalChanges(rule,key);
    const problem=scopeIssue(previewScopes(data,changes),changes.keys());
    if(problem){
      if(management.hidden)groupPicker();
      throw Error(problem);
    }
    keepBoundSources(changes);
    const first=proposal.selected.values().next().value;
    for(const [id,next] of changes)stage(id,next);
    newPresets.set(first,key);
    leaveProposal();
    dirty=false;
    pickScope(first);
  }
  function createProposal(seed,name='',text=''){
    if(world)toggleExample(null);
    if(proposal){stageProposal();}
    saveDraft();
    let i=1;
    if(name==='公历')name='公历副本';
    const prefix=name || '新历法';
    if(!name || nameTaken(name))do{name=prefix+' '+i++;}while(nameTaken(name));
    const id=issueId();
    proposal={id,name,from:viewedScope,selected:new Set(),seed:{...seed,realmId:id,worldCalendar:{...seed.worldCalendar,name,realmId:id}}};
    labels.set(pendingKey,name);
    const option=doc.createElement('option');
    option.value=pendingKey;option.textContent=name;option.dataset.pendingOption='';
    scope.append(option);
    dialog.setAttribute('data-creating','');
    openField='';
    pickScope(pendingKey);
    trial?.setSample(text);
    presetName.focus({preventScroll:true});presetName.select();
    showChange(scopes.querySelector('[aria-pressed=true]'));
    pointNext(associate);
  }
  rename.onclick=()=>{
    hideManager();
    renaming={title:editors.get(viewedScope).title,old:nameBox.textContent,dirty};
    presetName.title='历法名';
    presetName.setAttribute('aria-label',presetName.title);
    presetName.value=renaming.old;
    nameBox.hidden=true;
    presetName.hidden=false;
    presetName.focus({preventScroll:true});presetName.select();
  };
  presetName.onblur=()=>{
    if(!renaming)return;
    renaming=null;
    presetName.hidden=true;nameBox.hidden=false;
  };
  presetName.oninput=()=>{
    if(renaming){
      const name=presetName.value.trim();
      const conflict=name && name!==renaming.old && nameTaken(name,currentPanel.key);
      const change=name && !conflict && name!==renaming.old;
      editors.get(viewedScope).title=change?name:renaming.title;
      dirty=renaming.dirty || !!change;
      if(!dirty){scopePreview=null;delete editors.get(viewedScope).definition;}
      clearFeedback();showFields();refreshRail();
      if(conflict)alert.textContent='这个名字已有历法在用，仍保留原名。';
      return;
    }
    proposal.name=presetName.value;
    labels.set(pendingKey,pendingName());
    if(proposal.current?.worldCalendar)proposal.current.worldCalendar.name=pendingName();
    refreshRail();clearFeedback();
  };
  presetName.onkeydown=event=>{
    if(renaming && !event.isComposing && ['Enter','Escape'].includes(event.key)){
      event.preventDefault();event.stopPropagation();
      if(event.key==='Escape'){presetName.value=renaming.old;presetName.oninput();}
      presetName.blur();rename.closest('details').querySelector('summary').focus({preventScroll:true});
      return;
    }
    if(event.key==='Enter' && !event.isComposing){event.preventDefault();if(management.hidden)groupPicker();}
  };
  sharedCalendar.onclick=()=>{
    try{
      saveDraft();
      const provider=personalSource(data,byScope(data,viewedScope).realmId);
      if(!provider)return;
      if(provider.saved)stage(viewedScope,{...localRule(data,viewedScope),worldCalendar:structuredClone(provider.saved)});
      pickScope(provider.id);showChange(nameBox);
    }catch(error){reportProblem(error);}
  };
  function hideManager(){
    management.hidden=true;
    associate.setAttribute('aria-expanded','false');
    delete management.dataset.picking;
  }
  function groupPicker(){
    if(!proposal)saveDraft();
    const key=proposal?pendingKey:byScope(data,viewedScope).realmId;
    const options=[...groups.values()];
    management.dataset.picking='';
    management.hidden=false;
    associate.setAttribute('aria-expanded','true');
    trial?.collapse();
    management.innerHTML='<div class="lj-realm-heading">'+
      (options.length>6?'<input type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-group-search aria-label="搜索地区组合" placeholder="搜索地区组合">':'<h3>选择地区组合</h3>')+
      (editRegionGroup?button('create-group','＋新建组合'):'')+button('fold-groups','收起')+'</div>'+
      '<div class="lj-realm-groups">'+options.map(group=>
        '<label><input type="checkbox" data-pick-group value="'+esc(group.id)+'">'+
        '<span>'+esc(groupCaption(group))+'</span><small></small></label>').join('')+'</div>'+
      '<small data-group-note role="status"></small>';
    const boxes=[...management.querySelectorAll('[data-pick-group]')];
    const note=management.querySelector('[data-group-note]');
    const term=management.querySelector('[data-group-search]');
    function render(){
      const projected=proposal?proposedData():data;
      let count=0;
      boxes.forEach((box,index)=>{
        const group=options[index],id=group.id;
        const active=byScope(projected,id);
        const target=active.realmId===key;
        const source=localRule(projected,id);
        const declared=!!(source?.worldCalendar || source?.realmId);
        const owner=target && typeof source?.worldCalendar==='object';
        box.checked=proposal?proposal.selected.has(id):target;
        box.disabled=!proposal && target && (id===viewedScope || owner || key==='gregorian');
        const row=box.closest('label');
        const filtered=term?.value.trim().toLowerCase();
        row.hidden=!!filtered && (scopeNumberQuery(filtered)?group.shortNumber!==scopeNumberQuery(filtered):
          !(groupCaption(group)+' '+group.shortNumber).toLowerCase().includes(filtered));
        if(!row.hidden)count++;
        row.toggleAttribute('data-inherited',target&&!declared);
        const state=owner?'提供历法':target?(declared?'单独指定':'沿用'):
          '现用 '+calendarPresetTitle(active);
        row.querySelector('small').textContent=group.memberIds.length+' 处 · '+state;
      });
      const problem=scopeIssue(projected,proposal?.selected);
      note.classList.toggle('is-conflict',Boolean(problem));
      note.textContent=problem || (!count?(options.length?'没有相符的地区组合。':'请先新建地区组合。'):
        proposal?'勾选的组单独指定，其他组可随上级沿用。':
        key==='gregorian'?'勾选后该组改用公历。':'勾选表示正在使用，含沿用的组。取消勾选改用公历。');
    }
    for(const box of boxes)box.onchange=()=>{
      const id=box.value;
      if(proposal){
        if(box.checked)proposal.selected.add(id);else proposal.selected.delete(id);
      }else{
        const next={...localRule(data,id)};
        delete next.worldCalendar;delete next.realmId;
        if(!box.checked || key==='gregorian')next.worldCalendar='gregorian';
        else next.realmId=key;
        keepBoundSources(new Map([[id,next]]));
        stage(id,next);data=calendars();
      }
      render();
      const before=binding.hidden?'':binding.textContent;
      refreshScopeLabel();refreshRail();clearFeedback();resetScene();
      if(before!==(binding.hidden?'':binding.textContent))showChange(binding.hidden?form.querySelector('[data-scope-effect]'):binding);
      if(note.classList.contains('is-conflict'))showChange(note);
      else if(proposal && proposal.selected.size===1 && box.checked)pointNext(saveButton);
    };
    if(term){
      term.oninput=render;
      term.onkeydown=event=>{if(event.key==='Enter')event.preventDefault();};
    }
    management.querySelector('[data-fold-groups]').onclick=()=>{hideManager();refreshScopeLabel();associate.focus({preventScroll:true});};
    const create=management.querySelector('[data-create-group]');
    if(create)create.onclick=()=>form.querySelector('[data-realm-group=new]').onclick();
    render();
    area.parentElement.scrollTop=0;
    (term || boxes.find(box=>!box.disabled) || create)?.focus({preventScroll:true});
  }
  form.querySelector('[data-new-calendar]').onclick=()=>{
    try{createProposal({worldCalendar:{cycleMode:gregorianPreset.cycleMode,clockMode:gregorianPreset.clockMode,weekMode:gregorianPreset.weekMode}});}
    catch(error){reportProblem(error);}
  };
  copyButton.onclick=()=>{
    try{
      const group=world.groups.find(g=>g.id===viewedScope),seed=readRule(viewedScope);
      if(!seed?.worldCalendar || typeof seed.worldCalendar!=='object')throw Error('请先选择一套有月表、季节或自定词的历法。');
      createProposal(seed,group.name,sample?.value);
    }catch(error){reportProblem(error);}
  };
  const actionMenu=form.querySelector('.lj-realm-scope');
  actionMenu.ontoggle=()=>{
    if(!actionMenu.open)return;
    hideManager();
    if(form.querySelector('[data-trial-expand][aria-expanded=true]'))trial?.collapse();
  };
  form.addEventListener('click',event=>{
    if(actionMenu.open && !event.target.closest('.lj-realm-scope summary'))actionMenu.open=false;
  },true);
  associate.onclick=()=>{
    if(!management.hidden){hideManager();refreshScopeLabel();return;}
    try{groupPicker();}catch(error){reportProblem(error);}
  };
  form.querySelector('[data-manage]').onclick=()=>{
    try{
      hideManager();
      saveDraft();
      const selected=byScope(data,viewedScope),key=selected.realmId;
      const rule=localRule(data,viewedScope);
      const linked=[...groups.keys()].filter(id=>id!==viewedScope && localRule(data,id)?.realmId===key && !localRule(data,id)?.worldCalendar);
      const own=typeof rule?.worldCalendar==='object' && key!=='gregorian';
      const targets=[viewedScope,...(own?linked:[])];
      const after=previewScopes(data,new Map(targets.map(id=>[id,{worldCalendar:'gregorian'}])));
      const indirect=own?[...groups.values()].filter(group=>!targets.includes(group.id) &&
        byScope(data,group.id).realmId===key && byScope(after,group.id).realmId==='gregorian'):[];
      const message=targets.map(id=>labels.get(id)).join('、')+(indirect.length?'，及随之沿用的 '+indirect.length+' 组（'+indirect.map(g=>g.name).join('、')+'）':'');
      manage(own?'确认删除':'确认改用公历','<p>'+(own?'删除这套历法后，':'')+esc(message)+' 将改用公历。当地单独设置的日照和开关保留。</p>',()=>{
        for(const id of targets){
          const previous={...localRule(data,id),worldCalendar:'gregorian'};delete previous.realmId;
          stage(id,previous);
        }
        pickScope(viewedScope);
      });
    }catch(error){reportProblem(error);}
  };
  showScope();
  scope.onchange=()=>{
    try {
      const desired=scope.value;
      if(!world)saveDraft();
      scope.value=desired;
      openField='';
      showScope();
      showChange(nameBox);
    } catch (error) {scope.value=viewedScope;reportProblem(error);}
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
        {calendar:true,target:'历法',...(viewedPlace?.memberId && {memberId:viewedPlace.memberId})});
      if(!group)return;
      committed=true;
      data=getData(drafts);
      ({labels,groups}=calendarChoices(data,regionId,direct,ui?.bridge?.catalog));
      if(proposal)labels.set(pendingKey,pendingName());
      scope.innerHTML=choose+options([...labels],viewedScope);
      if(proposal)scope.selectedOptions[0].dataset.pendingOption='';
      scope.value=viewedScope;
      clearFeedback();
      if(!groups.has(group.id))throw Error('组合已保存，请重新打开「地区与历法」查看。');
      if(proposal){
        proposal.selected.add(group.id);
        refreshScopeLabel();refreshRail();clearFeedback();resetScene();
        groupPicker();showChange(binding);
        pointNext(saveButton);
        return;
      }
      if(group.id===viewedScope)refreshScopeLabel();
      if(dirty)drafts.set(viewedScope,readRule(viewedScope));
      scope.value=group.id;
      showScope();
      selected=true;
    } catch(error) {
      reportProblem(error);
    } finally {
      saving=false;
      dialog.showModal();
      scroller.scrollTop=selected?0:top;
      (selected?scope:button).focus({preventScroll:true});
      if(selected)showChange(scope);
    }
  };
  area.addEventListener('paste',event=>{
    const line=event.target;
    if(line.name!=='weekNames')return;
    const raw=event.clipboardData?.getData('text/plain');
    if(!raw || !/[\r\n]/u.test(raw))return;
    event.preventDefault();
    line.setRangeText(raw.replace(/[\r\n]+/gu,'、'),line.selectionStart,line.selectionEnd,'end');
    line.dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));
  });
  area.oninput=area.onchange=event=>{
    // 切组时旧输入框被移除也会触发 change，不能把上一组的修改记在新组。
    if(!currentPanel)return;
    const pick=event.target.dataset.realmPick;
    if(pick){
      if(event.type==='change' && event.target.checked){
        const field=form.elements[pick];
        field.value=event.target.value;
        field.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}));
        event.target.focus({preventScroll:true});
      }
      return;
    }
    dirty=true;
    clearFeedback();
    if(event.target.closest('[data-week-cells]'))form.elements.weekNames.value=[...area.querySelectorAll('[data-week-cells] input')].map(i=>i.value).join('、');
    const part=event.target.closest('[data-field]');
    if(part && part.dataset.field!=='daylight' && event.target.name!=='calendarMode'){
      currentPanel.edited=true;
      if(!part.open)openSection(part.dataset.field);
    }
    if(event.target.name==='calendarMode')openField='date';
    if(event.target.name==='weatherHue'){
      event.target.closest('[data-weather-row]').dataset.hue=event.target.value;
      event.target.parentElement.style.setProperty('--hue',event.target.value);
    }
    if (event.target===form.elements.calendarMode) editors.get(viewedScope).choice=event.target.value;
    if (event.target===form.elements.calendarName) {
      currentPanel.name=event.target.value.trim();
      currentPanel.edited=true;
    }
    const row=event.target.closest('.lj-realm-row');
    if(row)describeRow(row,row.hasAttribute('data-month-row')?'month':row.hasAttribute('data-period-row')?'period':'weather');
    showFields();
    if(event.type==='change' && event.target.tagName==='SELECT'){
      const key=event.target.name;
      const effect={
        calendarMode:event.target.value==='custom'?'[data-month-row]':event.target.value==='seasonal'?'[data-add-cell="Seasons"]:not([hidden]),.lj-cell-Seasons:not([hidden])':'[data-mode-effect]',
        daylightProfile:'[data-light-effect]',clockMode:event.target.value==='24h'?'[data-period-key]':'[data-clock-table]',
        weekMode:event.target.value==='custom_cycle'?'[data-week-names]':'[data-week-effect]',
        timeStasis:'[data-clock-effect]',isolateParentUniversal:'[data-source-effect]'
      }[key];
      const activeChoice=area.querySelector('[data-realm-pick="'+key+'"]:checked');
      if(effect){
        const view=area.querySelector(effect);
        reveal((activeChoice || event.target).closest('label'),view);
        if(view?.getClientRects().length)showChange(view);
      }
    }
  };
  area.onclick=event=>{
    const setValue=(name,value)=>{
      const target=form.elements[name];
      target.value=value;
      target.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}));
    };
    const addCell=event.target.closest('[data-add-cell]');
    if(addCell){
      const controls=optionalCells(addCell);
      exposeCells(addCell,controls);
      const first=controls[0].querySelector('input');
      first.focus({preventScroll:true});pointNext(first);
      reveal(controls[0],controls.at(-1));
      return;
    }
    const lay=event.target.closest('[data-lay]'),drop=event.target.closest('[data-remove-day]');
    const fill=event.target.closest('[data-lay-periods]');
    if(fill){
      const taken=new Set([...periodList().querySelectorAll('[name=periodName],[name=periodAliases]')].flatMap(el=>calendarWords(el.value)));
      const names=periodNames[fill.dataset.layPeriods].filter(name=>!taken.has(name));
      if(!names.length)return;
      const rows=names.map(name=>namedRow(doc,'period',{name}));
      periodList().append(...rows);
      dirty=true;currentPanel.edited=true;
      clearFeedback();showFields();reveal(rows[0]);
      return;
    }
    const convert=event.target.closest('[data-week-convert]');
    if(lay || drop || convert){
      const cells=area.querySelector('[data-week-cells]'),line=form.elements.weekNames;
      const wasSplit=!!cells.children.length;
      const previous=drop?.parentElement,near=previous?.nextElementSibling || previous?.previousElementSibling;
      if(drop)previous.remove();
      else if(wasSplit && convert){
        mergedWeekIds.set(line,new Map([...cells.querySelectorAll('input')].map(field=>[field.value.trim(),field.dataset.weekId])));
        cells.replaceChildren();
      }
      else{
        if(!wasSplit){
          const names=weekEntries(area),ids=weekIds(area,names);
          cells.innerHTML=names.map((word,i)=>cycleRow(word,ids[i])).join('');
          mergedWeekIds.delete(line);
        }
        if(lay)for(let i=0;i<Number(lay.dataset.lay);i++)cells.insertAdjacentHTML('beforeend',cycleRow(''));
      }
      if(convert)showFields();
      else setValue('weekNames',[...cells.querySelectorAll('input')].map(i=>i.value).join('、'));
      const focus=near?.querySelector('input') || (lay?cells.children[cells.children.length-Number(lay.dataset.lay)]?.querySelector('input'):cells.querySelector('input')) || line;
      focus.focus({preventScroll:true});reveal(focus);
      showChange(cells.children.length?cells:line);
      return;
    }
    if(event.target.closest('[data-insert-note],[data-clear-note]')){
      const note=valueOf(form,'timekeepingNote'),empty='此处无时间流逝概念，请勿输出任何时间、月份、循环日或阶段信号。';
      setValue('timekeepingNote',event.target.closest('[data-clear-note]')?'':note.includes(empty)?note:[note,empty].filter(Boolean).join('\n'));
      form.elements.timekeepingNote.focus();return;
    }
    if(event.target.closest('[data-customize]')){
      const field=event.target.closest('[data-field]').dataset.field;
      const spec=currentPanel.spec || {},mode=spec.months?.length?'custom':spec.cycleMode==='seasonal'?'seasonal':'gregorian';
      if(!modeDrafts.has(mode))modeDrafts.set(mode,{panel:calendarPanel(doc,mode,spec,ui?.bridge.workflowDemo?.calendarPractice),key:'',lights:localLightEditor(doc,original.daylightRules,invalid,reveal),edited:true});
      setValue('calendarMode',mode);
      openSection(field);
      reveal(area.querySelector('[data-field='+field+']'));
      return;
    }
    if(event.target.closest('[data-field]>summary')){
      event.preventDefault();
      if(management.hasAttribute('data-picking'))hideManager();
      const row=event.target.closest('[data-field]');
      openSection(row.open?'':row.dataset.field);
      reveal(row);
      return;
    }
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
    openSection(event.target.closest('[data-field]').dataset.field);
    if (remove) remove.closest('[data-month-row],[data-weather-row],[data-period-row]').remove();
    else {
      const row=namedRow(doc,addMonth?'month':addPeriod?'period':'weather',addWeather?
        {hue:newWeatherHue([...weatherList().querySelectorAll('[name=weatherHue]')].map(el=>Number(el.value)))}:{},ui?.bridge.workflowDemo?.calendarPractice);
      (addMonth?monthList():addPeriod?periodList():weatherList()).append(row);
      row.querySelector('input').focus({preventScroll:true});
      reveal(row);
    }
    numberMonths();showFields();
  };
  return new Promise(resolve=>{
    const close=result=>{dialog.close();dialog.remove();resolve(result);};
    async function save(reset) {
      if (saving || world || saveButton.disabled) return;
      try {
        if(proposal)stageProposal();
        const changes=reset?new Map([[viewedScope,null]]):new Map(drafts);
        if (!reset && dirty) changes.set(viewedScope,readRule(viewedScope));
        if (!changes.size) return;
        keepBoundSources(changes,getData(new Map()),false,reset);
        if (checkImpact && confirmation!==reset) {
          clearFeedback();
          const {notice,problems,affected}=checkImpact(changes);
          if (problems.length) {alert.textContent=problems.join('\n');return;}
          if (affected.length || notice) {
            confirmation=reset;
            dialog.toggleAttribute('data-confirm-restore',reset);
            alert.textContent=[reset?'恢复「'+labels.get(viewedScope)+'」':null,notice,...affected].filter(Boolean).join('\n');
            (reset?restore:saveButton).textContent=reset?'确认恢复':'确认保存';
            pointNext(reset?restore:saveButton);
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
        acknowledge(reset?restore:saveButton,reset?'已恢复':'已保存');
        setTimeout(()=>close(true),620);
      } catch(error) {saving=false;form.inert=false;clearFeedback();reportProblem(error);}
    }
    form.onsubmit=event=>{event.preventDefault();void save(false);};
    restore.onclick=()=>void save(true);
    discard.onclick=()=>{
      if(saving)return;
      const target=proposal?leaveProposal():viewedScope;
      dirty=false;drafts.clear();editors.clear();newPresets.clear();
      openField='';pickScope(target);
      showChange(nameBox);
    };
    const cancel=event=>{
      event.preventDefault();event.stopPropagation();
      if(saving)return;
      if(actionMenu.open && event.key==='Escape'){
        actionMenu.open=false;actionMenu.querySelector('summary').focus({preventScroll:true});return;
      }
      if(!management.hidden && !world && event.key==='Escape'){hideManager();return;}
      // LJ-PILOT-CLOCK-EXIT · 先让当前栏完成输入，避免失焦的 change 清掉离开确认。
      if(form.contains(doc.activeElement) && doc.activeElement.matches('input,textarea'))doc.activeElement.blur();
      if(world && (authorState.proposal || authorState.dirty || authorState.drafts.size))toggleExample(null);
      if(!world && (proposal || dirty || drafts.size)){
        discard.hidden=true;
        alert.innerHTML='还有未保存的改动。'+button('keep-draft','继续填写')+button('abandon','放弃并返回');
        alert.querySelector('[data-keep-draft]').onclick=()=>clearFeedback();
        alert.querySelector('[data-abandon]').onclick=()=>close(committed);
        alert.querySelector('[data-keep-draft]').focus();
        pointNext(proposal && !proposal.selected.size?associate:saveButton);
        return;
      }
      close(committed);
    };
    form.querySelector('[data-realm-close]').onclick=cancel;
    form.querySelector('[data-realm-cancel]').onclick=cancel;
    dialog.oncancel=cancel;
    dialog.onkeydown=event=>{if(event.key==='Escape' && !event.isComposing) cancel(event);};
    doc.body.append(dialog);dialog.showModal();scope.focus();if(source)showChange(form.querySelector('[data-realm-cancel]'));
    if (scopes.offsetWidth) {
      const active=scopes.querySelector('[aria-pressed=true]');
      active?.scrollIntoView({block:'nearest'});
      (active || search).focus({preventScroll:true});
    }
  });
}
