import {esc} from './dom.js';
import {inspect} from '../src/file-format.js';
import {registeredWorldCalendars, resolveWorldCalendar, realmOverrideSchema, validateCalendarDefinition} from '../src/world-calendar.js';
import {MATERIAL_ANY_REGION_ID, regionPath} from '../src/material-library.js';

const modes = [['inherit','沿用原历法'],['gregorian','公历'],['custom','自定义历法']];
const daylight = [['','沿用原设置'],['normal','正常四季'],['reversed_season','反季日照'],['sunless','永夜／无日照'],['endless_day','永昼']];
const clocks = [['24h','24 小时'],['twelve_shichen','十二时辰'],['eight_natural','自然八时段']];
const weeks = [['seven_day','七天一周'],['ten_day_xun','上中下旬'],['custom_cycle','自定义周期'],['none','无星期']];
const switches = [['','沿用原设置'],['true','开启'],['false','关闭']];
const options = (choices,value) => choices.map(([id,label]) => '<option value="'+esc(id)+'"'+(id===String(value ?? '')?' selected':'')+'>'+esc(label)+'</option>').join('');
const select = (name,label,list,value,attrs='') => '<label>'+label+'<select name="'+name+'" '+attrs+'>'+options(list,value)+'</select></label>';
const words = text => text.split(/[,，、｜|\n]/u).map(word=>word.trim()).filter(Boolean);
const valueOf = (form,name) => form.elements.namedItem(name).value.trim();

function namedRow(doc, type, item = {}) {
  const month = type==='month', label=month?'月份':'天象';
  const row = doc.createElement('div');
  row.dataset[type+'Row']='';
  row.className='lj-realm-row';
  row.dataset.key=item.id || '';
  row.innerHTML=(month?'<span data-month-number></span>':'')+
    '<label>'+label+'名<input name="'+type+'Name" value="'+esc(item.name || '')+'"></label>'+
    (month?'<label>天数<input name="monthDays" type="number" min="1" step="1" value="'+esc(String(item.days ?? 30))+'"></label>':'')+
    '<button type="button" class="lj-button" data-remove aria-label="删除'+label+'">删除</button>'+
    '<details><summary>'+(month?'季节与别名':'别名')+'</summary><div class="lj-realm-grid">'+
    (month?'<label>季节<input name="monthSeason" value="'+esc(item.season || '')+'"></label>':'')+
    '<label>别名（用顿号分隔）<input name="'+type+'Aliases" value="'+esc((item.aliases || []).join('、'))+'"></label></div></details>';
  return row;
}

function readRows(container,type) {
  return [...container.children].map((row,i)=>{
    const get = suffix=>row.querySelector('[name="'+type+suffix+'"]').value.trim();
    const name=get('Name');
    if (!name) throw Error(type==='month'?'请填写第 '+(i+1)+' 个月的月名。':'请填写天象名，或删除该空行。');
    const aliases=words(get('Aliases'));
    const id=row.dataset.key || type+'-'+crypto.randomUUID();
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
  const doc=ui.doc || document;
  if (doc.querySelector('dialog[data-realm-editor]')) return false;
  if (!doc.getElementById('lj-realm-calendar-style')) {
    const style=doc.createElement('link');
    style.id='lj-realm-calendar-style';style.rel='stylesheet';style.href=new URL('./realm-calendar-editor.css',import.meta.url).href;
    doc.head.append(style);
  }
  const data=ui.engine.data, library=data.materialLibrary, raw=()=>ui.bridge.store.read().materialLibrary || {};
  const calendars=registeredWorldCalendars(data);
  const regions=Object.values(library.regions).filter(r=>r.id!==MATERIAL_ANY_REGION_ID)
    .map(r=>[r.id,regionPath(library,r.id).map(n=>n.name).join(' › ')]);
  const dialog=doc.createElement('dialog');dialog.dataset.realmEditor='';
  dialog.setAttribute('aria-labelledby','lj-realm-heading');
  dialog.innerHTML='<form novalidate><header><h2 id="lj-realm-heading">地区与历法</h2></header>'+
    '<div class="lj-realm-scroll">'+select('scope','配置范围',[['','板块默认'],...regions],library.regions[regionId]?regionId:'')+
    '<div data-rule></div></div><footer><span role="alert"></span><button type="button" class="lj-button" data-realm-restore>恢复原设定</button>'+
    '<button type="button" class="lj-button" data-realm-cancel>取消</button><button type="submit" class="lj-button is-accent" data-realm-save>保存</button></footer></form>';
  const form=dialog.querySelector('form'), area=form.querySelector('[data-rule]'), scope=form.elements.scope;
  const alert=form.querySelector('[role=alert]'),restore=form.querySelector('[data-realm-restore]');
  let original={},currentMode,previousChoice,viewedScope=scope.value,dirty=false,specEdited=false,saving=false;
  const drafts=new Map();
  const monthList=()=>area.querySelector('[data-months]');
  const weatherList=()=>area.querySelector('[data-weathers]');
  function numberMonths() {
    [...monthList().children].forEach((row,i)=>row.querySelector('[data-month-number]').textContent=String(i+1));
  }
  function showFields() {
    area.querySelector('[data-custom]').hidden=form.elements.calendarMode.value!=='custom';
    area.querySelector('[data-week-names]').hidden=form.elements.weekMode.value!=='custom_cycle';
    const bound=form.elements.calendarMode.value.startsWith('bound:');
    form.elements.realmId.readOnly=bound;
    if (bound) form.elements.realmId.value=form.elements.calendarMode.value.slice(6);
  }
  function showScope() {
    const id=scope.value, source=raw();
    original=(drafts.has(id) ? drafts.get(id) : id ? library.regions[id]?.realmOverride : library.boardRealmOverride) || {};
    const local=(id ? source.regions?.[id]?.realmOverride : source.boardRealmOverride);
    restore.hidden=!local;
    const active=resolveWorldCalendar(data,id || undefined);
    const originalCal=original.worldCalendar;
    const spec=typeof originalCal==='object' ? {...active.calendarSpec,...originalCal} : active.calendarSpec || {};
    const bound=original.realmId && calendars.has(original.realmId) && !originalCal;
    currentMode=typeof originalCal==='object'?'custom':originalCal==='gregorian'?'gregorian':bound?'bound:'+original.realmId:'inherit';
    const bindings=[...calendars.keys()].filter(key=>!(typeof originalCal==='object' && (original.realmId || originalCal.realmId)===key))
      .map(key=>['bound:'+key,'绑定已有历法 · '+key]);
    const today=active.calendarBase==='gregorian'?'公历':active.calendarSpec?.months?.length ? active.calendarSpec.months.length+' 个月':'自由历法';
    area.innerHTML='<div class="lj-realm-grid">'+select('calendarMode','历法',[[modes[0][0],'沿用原历法（当前'+today+'）'],...modes.slice(1),...bindings],currentMode)+
      select('daylightProfile','日照',daylight,original.daylightProfile)+'</div>'+
      '<div data-custom>'+
        '<div class="lj-realm-heading"><h3>月份顺序</h3><button type="button" class="lj-button" data-add-month>＋月份</button></div><div data-months></div>'+
        '<div class="lj-realm-grid">'+select('clockMode','计时方式',clocks,spec.clockMode || '24h')+
          select('weekMode','周制',weeks,spec.weekMode || 'seven_day')+'</div>'+
        '<label data-week-names>循环日名（按顺序用顿号分隔）<input name="weekNames" value="'+esc((spec.weekNames || []).join('、'))+'"></label>'+
        '<div class="lj-realm-heading"><h3>自定义天象</h3><button type="button" class="lj-button" data-add-weather>＋天象</button></div><div data-weathers></div>'+
      '</div><details class="lj-realm-extra" '+(original.realmId || original.timeStasis!=null || original.isolateParentUniversal!=null ? 'open':'')+'><summary>界域与继承</summary>'+
      '<label>界域标识<input name="realmId" placeholder="选填" value="'+esc(original.realmId || originalCal?.realmId || '')+'"></label>'+
      (id?'<div class="lj-realm-grid">'+select('isolateParentUniversal','屏蔽母界通用气候与活动',switches,original.isolateParentUniversal)+
        select('timeStasis','时间停滞',switches,original.timeStasis)+'</div>':'')+'</details>';
    for (const month of spec.months?.length?spec.months:[{}]) monthList().append(namedRow(doc,'month',month));
    for (const weather of spec.customWeathers || []) weatherList().append(namedRow(doc,'weather',weather));
    viewedScope=id;dirty=false;previousChoice=currentMode;specEdited=false;numberMonths();showFields();alert.textContent='';
  }
  function readRule(id) {
    const rule={...original},mode=valueOf(form,'calendarMode'),realmId=valueOf(form,'realmId'),daylightProfile=valueOf(form,'daylightProfile');
    if (realmId) rule.realmId=realmId; else delete rule.realmId;
    if (daylightProfile) rule.daylightProfile=daylightProfile; else delete rule.daylightProfile;
    if (mode==='custom') {
      if (specEdited || currentMode!=='custom') {
        const months=readRows(monthList(),'month'),weathers=readRows(weatherList(),'weather');
        if (!months.length) throw Error('请至少添加一个月份。');
        const weekMode=valueOf(form,'weekMode');
        const prior = typeof original.worldCalendar==='object' ? original.worldCalendar : {};
        rule.worldCalendar={...prior,months,
          clockMode:valueOf(form,'clockMode'),weekMode,customWeathers:weathers};
        if (weekMode==='custom_cycle') rule.worldCalendar.weekNames=words(valueOf(form,'weekNames'));
        else delete rule.worldCalendar.weekNames;
      } else rule.worldCalendar={...original.worldCalendar};
      if (realmId) rule.worldCalendar.realmId=realmId; else delete rule.worldCalendar.realmId;
    } else if (mode==='gregorian') rule.worldCalendar='gregorian';
    else delete rule.worldCalendar;
    for (const key of ['timeStasis','isolateParentUniversal']) if (form.elements.namedItem(key)) {
      const value=valueOf(form,key);
      if (value) rule[key]=value==='true'; else delete rule[key];
    }
    if (!rule.realmId && (rule.isolateParentUniversal || mode==='custom')) rule.realmId='@'+(data.boardId || 'japan')+'/'+(id || 'board');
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
      if (previousChoice.startsWith('bound:') || next==='gregorian' || next==='inherit') form.elements.realmId.value='';
      previousChoice=next;
    }
    showFields();
  };
  area.onclick=event=>{
    const addMonth=event.target.closest('[data-add-month]'),addWeather=event.target.closest('[data-add-weather]'),remove=event.target.closest('[data-remove]');
    if (!addMonth && !addWeather && !remove) return;
    dirty=true;specEdited=true;
    if (remove) remove.closest('[data-month-row],[data-weather-row]').remove();
    else {
      const row=namedRow(doc,addMonth?'month':'weather');
      (addMonth?monthList():weatherList()).append(row);row.querySelector('input').focus();
    }
    numberMonths();
  };
  return new Promise(resolve=>{
    const close=result=>{dialog.close();dialog.remove();resolve(result);};
    async function save(reset) {
      if (saving) return;
      try {
        drafts.set(viewedScope,reset ? null : readRule(viewedScope));
        let next=raw();
        for (const [region,rule] of drafts) next=updatePersonalRealm(next,region,rule);
        saving=true;form.inert=true;
        await ui.bridge.session.runtime.saveMaterialLibrary(next);
        await ui.refresh();
        close(true);
      } catch(error) {saving=false;form.inert=false;alert.textContent=error.message;}
    }
    form.onsubmit=event=>{event.preventDefault();void save(false);};
    restore.onclick=()=>void save(true);
    form.querySelector('[data-realm-cancel]').onclick=()=>{if(!saving) close(false);};
    dialog.oncancel=event=>{event.preventDefault();if(!saving) close(false);};
    doc.body.append(dialog);dialog.showModal();scope.focus();
  });
}
