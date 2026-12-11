import {esc} from './dom.js';
import {inspect} from '../src/file-format.js';
import {registeredWorldCalendars, resolveWorldCalendar, realmOverrideSchema, validateCalendarDefinition} from '../src/world-calendar.js';
import {MATERIAL_ANY_REGION_ID, regionPath} from '../src/material-library.js';
import {readThemePreference} from '../src/ui-preferences.js';

const modes = [['inherit','沿用原历法'],['gregorian','公历'],['seasonal','季节，无年份'],['custom','自定义月份']];
const daylight = [['','沿用原设置'],['normal','正常四季'],['reversed_season','反季日照'],['sunless','永夜／无日照'],['endless_day','永昼']];
const clocks = [['24h','24 小时'],['twelve_shichen','十二时辰'],['eight_natural','自然八时段']];
const weeks = [['seven_day','七天一周'],['ten_day_xun','上中下旬'],['custom_cycle','自定义周期'],['none','无星期']];
const switches = [['','沿用原设置'],['true','开启'],['false','关闭']];
const options = (choices,value) => choices.map(([id,label]) => '<option value="'+esc(id)+'"'+(id===String(value ?? '')?' selected':'')+'>'+esc(label)+'</option>').join('');
const select = (name,label,list,value,attrs='') => '<label>'+label+'<select name="'+name+'" '+attrs+'>'+options(list,value)+'</select></label>';
const words = text => text.split(/[,，、｜|\n]/u).map(word=>word.trim()).filter(Boolean);
const valueOf = (form,name) => form.elements.namedItem(name).value.trim();

function namedRow(doc, type, item = {}) {
  const month = type==='month', label=month?'月份':type==='period'?'时段':'天象';
  const row = doc.createElement('div');
  row.dataset[type+'Row']='';
  row.className='lj-realm-row';
  row.dataset.key=item.id || '';
  row.innerHTML=(month?'<span data-month-number></span>':'')+
    '<label>'+label+'名<input name="'+type+'Name" value="'+esc(item.name || '')+'"></label>'+
    (month?'<label>天数<input name="monthDays" type="number" min="1" step="1" value="'+esc(String(item.days ?? 30))+'"></label>':'')+
    '<button type="button" data-remove aria-label="删除'+label+'">删除</button>'+
    '<details><summary>'+(month?'季节与别名':type==='period'?'对应时刻与别名':'别名')+'</summary><div class="lj-realm-grid">'+
    (month?'<label>季节<input name="monthSeason" value="'+esc(item.season || '')+'"></label>':'')+
    (type==='period'?'<label>开始时刻（选填）<input type="time" name="periodStart" value="'+esc(item.startTime || '')+'"></label><label>结束时刻<input type="time" name="periodEnd" value="'+esc(item.endTime || '')+'"></label>':'')+
    '<label>别名（用顿号分隔）<input name="'+type+'Aliases" value="'+esc((item.aliases || []).join('、'))+'"></label></div></details>';
  return row;
}

function readRows(container,type) {
  return [...container.children].map((row,i)=>{
    const get = suffix=>row.querySelector('[name="'+type+suffix+'"]').value.trim();
    const name=get('Name');
    if (!name) throw Error(type==='month'?'请填写第 '+(i+1)+' 个月的月名。':'请填写'+(type==='period'?'时段名':'天象名')+'，或删除该空行。');
    const aliases=words(get('Aliases'));
    const id=row.dataset.key || type+'-'+crypto.randomUUID();
    if (type==='period') {
      const startTime=get('Start'),endTime=get('End');
      if (Boolean(startTime)!==Boolean(endTime)) throw Error(name+'的起止时刻须同时填写，或都留空。');
      return {id,name,...(startTime && {startTime,endTime}),...(aliases.length && {aliases})};
    }
    if (type==='weather') return {id,name,...(aliases.length && {aliases})};
    const days=Number(get('Days')),season=get('Season');
    if (!Number.isSafeInteger(days) || days<1) throw Error(name+'的天数须为正整数。');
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

export async function openRealmCalendarEditor(ui, regionId) {
  return openRealmCalendarDialog({
    doc:ui.doc || document, theme:readThemePreference(ui.bridge.store.read()),
    data:()=>ui.engine.data, raw:()=>ui.bridge.store.read().materialLibrary || {},
    async commit(changes) {
      let next=ui.bridge.store.read().materialLibrary || {};
      for (const [region,rule] of changes) next=updatePersonalRealm(next,region,rule);
      await ui.bridge.session.runtime.saveMaterialLibrary(next);
      await ui.refresh();
    },
  },regionId);
}

export async function openRealmCalendarDialog({doc,data:getData,raw,commit,project=false,theme='auto'},regionId) {
  if (doc.querySelector('dialog[data-realm-editor]')) return false;
  if (!doc.getElementById('lj-realm-calendar-style')) {
    const style=doc.createElement('link');
    style.id='lj-realm-calendar-style';style.rel='stylesheet';style.href=new URL('./realm-calendar-editor.css',import.meta.url).href;
    doc.head.append(style);
  }
  let data=getData(new Map());
  const library=data.materialLibrary;
  const regions=Object.values(library.regions).filter(r=>r.id!==MATERIAL_ANY_REGION_ID)
    .map(r=>[r.id,regionPath(library,r.id).map(n=>n.name).join(' › ')]);
  const dialog=doc.createElement('dialog');dialog.dataset.realmEditor='';
  // LJ-R62-REALM-PAPER: a host-mounted dialog cannot inherit the panel iframe's theme.
  const activeTheme=theme!=='auto' ? theme : doc.querySelector('.wb-host-shell:not([hidden]),#living-japan-viewport')?.dataset.theme ||
    doc.documentElement.dataset.ljHostTheme || doc.body.dataset.theme || doc.documentElement.dataset.theme ||
    (doc.defaultView?.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'night' : 'day');
  dialog.dataset.theme=['night','dark'].includes(activeTheme) ? 'night' : 'day';
  dialog.setAttribute('aria-labelledby','lj-realm-heading');
  dialog.innerHTML='<form novalidate><header><h2 id="lj-realm-heading">地区与历法</h2>'+
    '<button type="button" data-realm-close aria-label="关闭地区与历法" title="关闭（Esc）">×</button></header>'+
    '<div class="lj-realm-scroll">'+select('scope','配置范围',[['','板块默认'],...regions],library.regions[regionId]?regionId:'')+
    '<div data-rule></div></div><footer><span role="alert"></span><button type="button" data-realm-restore>恢复原设定</button>'+
    '<button type="button" data-realm-cancel>取消</button><button type="submit" data-realm-save>保存</button></footer></form>';
  const form=dialog.querySelector('form'), area=form.querySelector('[data-rule]'), scope=form.elements.scope;
  const alert=form.querySelector('[role=alert]'),restore=form.querySelector('[data-realm-restore]');
  let original={},currentMode,previousChoice,viewedScope=scope.value,dirty=false,specEdited=false,saving=false;
  const drafts=new Map();
  const monthList=()=>area.querySelector('[data-months]');
  const weatherList=()=>area.querySelector('[data-weathers]');
  const periodList=()=>area.querySelector('[data-periods]');
  function numberMonths() {
    [...monthList().children].forEach((row,i)=>row.querySelector('[data-month-number]').textContent=String(i+1));
  }
  function showFields() {
    const mode=form.elements.calendarMode.value;
    area.querySelector('[data-custom]').hidden=!['seasonal','custom','gregorian'].includes(mode);
    area.querySelector('[data-month-box]').hidden=mode!=='custom';
    area.querySelector('[data-week-names]').hidden=form.elements.weekMode.value!=='custom_cycle';
    const bound=form.elements.calendarMode.value.startsWith('bound:');
    form.elements.realmId.readOnly=bound;
    if (bound) form.elements.realmId.value=form.elements.calendarMode.value.slice(6);
  }
  function showScope() {
    const id=scope.value, source=raw();
    data=getData(drafts);
    const calendars=registeredWorldCalendars(data);
    original=(drafts.has(id) ? drafts.get(id) : id ? library.regions[id]?.realmOverride : project ? source.boardRealmOverride : library.boardRealmOverride) || {};
    const local=(id ? source.regions?.[id]?.realmOverride : source.boardRealmOverride);
    restore.hidden=!local;
    const active=resolveWorldCalendar(data,id || undefined);
    const originalCal=original.worldCalendar;
    const spec=typeof originalCal==='object' ? {...active.calendarSpec,...originalCal} : active.calendarSpec || {};
    const bound=original.realmId && calendars.has(original.realmId) && !originalCal;
    currentMode=typeof originalCal==='object'?(originalCal.cycleMode==='gregorian'?'gregorian':originalCal.cycleMode==='seasonal'?'seasonal':'custom'):originalCal==='gregorian'?'gregorian':bound?'bound:'+original.realmId:'inherit';
    const bindings=[...calendars.keys()].filter(key=>!(typeof originalCal==='object' && (original.realmId || originalCal.realmId)===key))
      .map(key=>['bound:'+key,'绑定已有历法 · '+key]);
    const today=active.calendarBase==='gregorian'?'公历':active.calendarSpec?.months?.length ? active.calendarSpec.months.length+' 个月':active.calendarSpec?.cycleMode==='seasonal'?'季节，无年份':'自由历法';
    area.innerHTML='<div class="lj-realm-grid">'+select('calendarMode','历法',[[modes[0][0],project && !id?'随作品底图默认':'沿用原历法（当前'+today+'）'],...modes.slice(1),...(project && !id?[]:bindings)],currentMode)+
      select('daylightProfile','日照',daylight,original.daylightProfile)+'</div>'+
      '<div data-custom>'+
        '<div data-month-box><div class="lj-realm-heading"><h3>月份顺序</h3><button type="button" data-add-month>＋月份</button></div><div data-months></div></div>'+
        '<div class="lj-realm-grid">'+select('clockMode','计时方式',clocks,spec.clockMode || '24h')+
          select('weekMode','周制',weeks,spec.weekMode || 'seven_day')+'</div>'+
        '<label data-week-names>循环日名（按顺序用顿号分隔）<input name="weekNames" value="'+esc((spec.weekNames || []).join('、'))+'"></label>'+
        '<div class="lj-realm-heading"><h3>作品时段</h3><button type="button" data-add-period>＋时段</button></div><div data-periods></div>'+
        '<details><summary>特殊辨时方式</summary><label>怎样辨认时段<textarea name="timekeepingNote" rows="2" placeholder="例如，花瓣变蓝时进入休息期">'+esc(spec.timekeepingNote || '')+'</textarea></label></details>'+
        '<div class="lj-realm-heading"><h3>自定义天象</h3><button type="button" data-add-weather>＋天象</button></div><div data-weathers></div>'+
      '</div><details class="lj-realm-extra" '+(original.realmId || original.timeStasis!=null || original.isolateParentUniversal!=null ? 'open':'')+'><summary>界域与继承</summary>'+
      '<label>界域标识<input name="realmId" placeholder="选填" value="'+esc(original.realmId || originalCal?.realmId || '')+'"></label>'+
      '<div class="lj-realm-grid">'+(id?select('isolateParentUniversal','屏蔽母界通用气候与活动',switches,original.isolateParentUniversal):'')+
        select('timeStasis','时间停滞',switches,original.timeStasis)+'</div>'+'</details>';
    for (const month of spec.months?.length?spec.months:[{}]) monthList().append(namedRow(doc,'month',month));
    for (const period of spec.customPeriods || []) periodList().append(namedRow(doc,'period',period));
    for (const weather of spec.customWeathers || []) weatherList().append(namedRow(doc,'weather',weather));
    viewedScope=id;dirty=false;previousChoice=currentMode;specEdited=false;numberMonths();showFields();alert.textContent='';
  }
  function readRule(id) {
    const rule={...original},mode=valueOf(form,'calendarMode'),realmId=valueOf(form,'realmId'),daylightProfile=valueOf(form,'daylightProfile');
    if (realmId) rule.realmId=realmId; else delete rule.realmId;
    if (daylightProfile) rule.daylightProfile=daylightProfile; else delete rule.daylightProfile;
    if (['custom','seasonal','gregorian'].includes(mode)) {
      const changed=specEdited || mode!==currentMode;
      if (mode==='gregorian' && !changed && typeof original.worldCalendar!=='object') rule.worldCalendar='gregorian';
      else if (!changed && typeof original.worldCalendar==='object') rule.worldCalendar={...original.worldCalendar};
      else {
        const prior=typeof original.worldCalendar==='object' ? original.worldCalendar : {};
        const spec={...prior,cycleMode:mode==='custom'?'months':mode,clockMode:valueOf(form,'clockMode'),weekMode:valueOf(form,'weekMode')};
        if (mode==='custom') {
          spec.months=readRows(monthList(),'month');
          if (!spec.months.length) throw Error('请至少添加一个月份。');
        } else delete spec.months;
        const weathers=readRows(weatherList(),'weather'),periods=readRows(periodList(),'period'),note=valueOf(form,'timekeepingNote');
        for (const [key,val] of [['customWeathers',weathers],['customPeriods',periods],['timekeepingNote',note]]) {
          if (val.length) spec[key]=val; else delete spec[key];
        }
        if (spec.weekMode==='custom_cycle') spec.weekNames=words(valueOf(form,'weekNames'));
        else delete spec.weekNames;
        if (realmId) spec.realmId=realmId; else delete spec.realmId;
        rule.worldCalendar=mode==='gregorian' && !weathers.length && !periods.length && !note && spec.clockMode==='24h' && spec.weekMode==='seven_day' ? 'gregorian' : spec;
      }
    } else delete rule.worldCalendar;
    for (const key of ['timeStasis','isolateParentUniversal']) if (form.elements.namedItem(key)) {
      const value=valueOf(form,key);
      if (value) rule[key]=value==='true'; else delete rule[key];
    }
    if (!rule.realmId && (rule.isolateParentUniversal || mode==='custom' || mode==='seasonal')) rule.realmId=(data.realmScopeId || '@'+(data.boardId || 'japan'))+'/'+(id || 'board');
    const issues=[];
    inspect(rule,realmOverrideSchema,'地区',issues);
    if (typeof rule.worldCalendar==='object') validateCalendarDefinition(rule.worldCalendar,'历法',issues);
    if (issues.length) throw Error(issues[0].message);
    return Object.keys(rule).length?rule:null;
  }
  showScope();
  scope.onchange=()=>{
    try {
      if (dirty) drafts.set(viewedScope,readRule(viewedScope));
      showScope();
    } catch (error) {scope.value=viewedScope;alert.textContent=error.message;}
  };
  area.oninput=event=>{dirty=true;if (event.target.closest('[data-custom]')) specEdited=true;};
  area.onchange=event=>{
    dirty=true;
    if (event.target.closest('[data-custom]')) specEdited=true;
    if (event.target===form.elements.calendarMode) {
      const next=event.target.value;
      if (['gregorian','seasonal'].includes(next) && previousChoice!==next) {
        form.elements.clockMode.value='24h';
        form.elements.weekMode.value=next==='seasonal'?'none':'seven_day';
        form.elements.timekeepingNote.value='';
        periodList().replaceChildren();weatherList().replaceChildren();
      }
      if (previousChoice.startsWith('bound:') || next==='gregorian' || next==='inherit') form.elements.realmId.value='';
      previousChoice=next;
    }
    showFields();
  };
  area.onclick=event=>{
    const addMonth=event.target.closest('[data-add-month]'),addWeather=event.target.closest('[data-add-weather]'),addPeriod=event.target.closest('[data-add-period]'),remove=event.target.closest('[data-remove]');
    if (!addMonth && !addWeather && !addPeriod && !remove) return;
    dirty=true;specEdited=true;
    if (remove) remove.closest('[data-month-row],[data-weather-row],[data-period-row]').remove();
    else {
      const row=namedRow(doc,addMonth?'month':addPeriod?'period':'weather');
      (addMonth?monthList():addPeriod?periodList():weatherList()).append(row);row.querySelector('input').focus();
    }
    numberMonths();
  };
  return new Promise(resolve=>{
    const close=result=>{dialog.close();dialog.remove();resolve(result);};
    async function save(reset) {
      if (saving) return;
      try {
        if (reset || dirty) drafts.set(viewedScope,reset ? null : readRule(viewedScope));
        if (!drafts.size) {close(true);return;}
        saving=true;form.inert=true;
        await commit(drafts);
        close(true);
      } catch(error) {saving=false;form.inert=false;alert.textContent=error.message;}
    }
    form.onsubmit=event=>{event.preventDefault();void save(false);};
    restore.onclick=()=>void save(true);
    const cancel=event=>{event.preventDefault();event.stopPropagation();if(!saving) close(false);};
    form.querySelector('[data-realm-close]').onclick=cancel;
    form.querySelector('[data-realm-cancel]').onclick=cancel;
    dialog.oncancel=cancel;
    dialog.onkeydown=event=>{if(event.key==='Escape' && !event.isComposing) cancel(event);};
    doc.body.append(dialog);dialog.showModal();scope.focus();
  });
}
