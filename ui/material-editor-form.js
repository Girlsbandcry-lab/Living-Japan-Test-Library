import {confirmTextDraftExit, esc, pulseCue} from './dom.js';
import {jumpLabel} from './jump-label.js';
import {materialNumber,nextPersonalNumber} from '../src/material-numbers.js';
import {bindSpatialBadgeField} from './place-type-icon.js';
import {openRealmCalendarEditor} from './realm-calendar-editor.js';
import {environmentConditionForm,fragmentConditionText} from './environment-condition-editor.js';
import {applyEventChanges,emissionOptions, eventWakeSummary, lines, draftCalendars, readMaterialDraft, same, saveEnvironmentDraft, valuesOf, wakeOptions} from './material-editor-data.js';
import {regionGroups,regionSelection,directRegion,regionMemberIncludesChildren} from '../src/region-groups.js';
import {directoryBranch,folderScope} from '../src/environment-directory.js';
import {isEnvironmentDirectory} from '../src/material-subject-targets.js';
import {memberList,mountRegionMemberPicker,paintMemberPaths} from './region-member-picker.js';
import {categoryPath, isManualSlice, materialCategoryNodeId,materialPackageId} from '../src/material-library.js';
import {MATERIAL_LAYER_LABELS} from '../src/material-catalog.js';
import {canonicalPlaceTypeNode} from '../src/place-taxonomy-v3.js';
import {isLivingBeltType, spatialMaterialCategory} from '../src/spatial-place-types.js';
import {calendarWeekChoices} from '../src/material-conditions.js';
import {materialConditionReview} from '../src/material-condition-overlap.js';
import {environmentSubjectName,buildEnvironmentSubjects} from '../src/environment-material-subjects.js';
import {interfaceMode} from '../src/ui-preferences.js';
import {materialBodyName,sliceMatcher,eventLeadSummary,eventAreaNames} from './material-overview.js';
import {sliceShortName,conditionBadge,weatherBadge} from './material-labels.js';
import {eventScope,venueEditor} from './material-event-scope.js';
import {calendarName,inheritedTransition,limitBadges,typeNames,venueTypeEditor,verifyCalendarMove,worldName} from './material-editor-settings.js';

const options=(rows,selected)=>rows.map(({value,label})=>`<option value="${esc(value)}"${value===selected?' selected':''}>${esc(label)}</option>`).join('');
const button=(attr,label)=>`<button type="button" ${attr}>${esc(label)}</button>`;
const input=(id,label,value='',extra='')=>`<label>${label}<input name="${id}" value="${esc(value)}" autocomplete="off" ${extra}></label>`;
const select=(id,label,items,value,extra='')=>`<label>${label}<select name="${id}" ${extra}>${options(items,value)}</select></label>`;
const area=(id,label,extra='')=>`<label>${label}<textarea name="${id}" rows="2" ${extra}></textarea></label>`;
const headings=[{value:'formal',label:'展示全名'},{value:'category',label:'按分类名合并'},{value:'none',label:'隐藏标题'}];
const count=text=>Array.from(String(text || '').trim()).length+'字';
const toggle=(key,label,enabled=true,disabled=false)=>`<button type="button" class="lj-switch${enabled?' on':''}" data-me-switch="${key}" role="switch" aria-checked="${enabled}" aria-label="${label}" title="${label}"${disabled?' disabled':''}></button>`;
function invert(control) {
  control.ariaChecked=String(control.ariaChecked!=='true');
  control.classList.toggle('on',control.ariaChecked==='true');
}
const labelFor=(piece,subject)=>subject.layer==='EV' && !Object.hasOwn(piece,'sliceLabel') && piece.title===subject.name
  ? '' : sliceShortName(piece.title || '',piece);
const activeFor=item=>item.edit.active ?? item.source.active ?? true;

// LJ-R77-AUTHOR-GUIDE: 提示当前带出方式需要什么，不改变已有保存条件。
function keywordHint(layer,wakeMode) {
  if(layer==='TN' && wakeMode==='auto_regional') return '自动带出可留空。另按词带出时填，如初夏阵雨';
  const example={TN:'初夏阵雨',EV:'河畔灯会',IN:'家庭餐厅',EX:'河畔步道'}[layer];
  const other=layer==='TN'?'':layer==='EV'?'。按场所或手挂带出时可留空':'。同类补充或手挂时可留空';
  return '按词带出时必填，如'+example+other;
}

function sliceStatus(control) {
  return control.disabled?'随总开关停用':control.ariaChecked==='true'?'本片启用':'本片已停用';
}

export function parentChoices(lib,draft) {
  const {subject,spatial}=draft;
  const rows=Object.values(lib.categories), parents=new Set(rows.map(row=>row.parentId));
  const movesCategory=!draft.independent;
  const choices=[{value:'',label:'不设上级（'+MATERIAL_LAYER_LABELS[subject.layer]+'顶层）'}];
  const counts=new Map();
  for (const row of rows) {
    if (row.layer!==subject.layer || (row.nodeRole==='material_tag')!==(subject.nodeRole==='material_tag')) continue;
    const folder=spatial ? row.spatialKind==='folder' || parents.has(row.id) || row.id===subject.parentId : isEnvironmentDirectory(lib,row.id);
    if (!folder) continue;
    const path=categoryPath(lib,row.id);
    if (movesCategory && path.some(part=>part.id===subject.id)) continue;
    const label=path.map(part=>part.name).join(' › ');
    counts.set(label,(counts.get(label) || 0)+1);
    choices.push({value:row.id,label});
  }
  for (const item of choices) {
    if (item.value && counts.get(item.label)>1) {
      const number=materialNumber(lib,lib.categories[item.value],spatial?'C':'D');
      if (number) item.label+=' · '+number;
    }
  }
  return choices;
}

function parentField(lib,draft) {
  const {subject,sharedDirectory,regions,originalParent,category}=draft;
  const label=sharedDirectory?'共用目录「'+esc(category.name)+'」的上级目录':'上级目录';
  const field=select('parentId',label,parentChoices(lib,draft),subject.parentId || '');
  if (draft.creating || draft.spatial) return field;
  const canRestore=originalParent!==undefined && originalParent!==subject.parentId;
  const affected=sharedDirectory && regions.map(row=>row.label).join('、');
  const impact=affected ? '会一起移动的地区 · '+esc(affected) : '';
  return `<div class="lj-me-parent${impact || canRestore?' lj-me-wide':''}">${field}
    ${button('data-cancel-move hidden','取消移动')}
    ${canRestore?button('data-restore-parent','恢复原厂归属'):''}
    ${impact?'<small data-move-impact>'+impact+'</small>':''}
  </div>`;
}

function conditionControls(host,model,changes={},spec,prefix='') {
  const rows=model.fields, values={...valuesOf(rows),...changes};
  const weekdays=calendarWeekChoices().map(([value,label])=>({value:String(value),label}));
  const months=Array.from({length:12},(_,i)=>({value:String(i+1),label:(i+1)+'月'}));
  host.innerHTML=rows.map(field=>{
    const {id,multiple,pillToggle,half,type,placeholder}=field;
    const symbol=/^(schedule|sliceDates|months|seasons|startDate|daysOfMonth|weekdays)$/.test(id)?'📅 ': /^(startTime|timePreset|solarFrom|periodIds)$/.test(id)?'⏱ ':'';
    const label=symbol+field.label, key=prefix+id;
    const value=values[id], attrs=type==='time'?'':`placeholder="${esc(placeholder || '可留空')}"`;
    if (pillToggle || multiple) {
      const items=pillToggle==='months'?months:pillToggle==='weekdays'?weekdays:field.options;
      const active=new Set(Array.isArray(value) ? value.map(String) : String(value || '').split(/[,，、\s]+/u));
      return `<fieldset data-checks="${key}"><legend>${esc(label)}</legend>
        <div>${items.map(item=>`<label><input type="checkbox" name="${key}" value="${esc(item.value)}"${active.has(item.value)?' checked':''}>${['weatherTypes','eventWeather'].includes(id)?weatherBadge(item.value,item.label,spec):'<span>'+esc(item.label)+'</span>'}</label>`).join('')}</div></fieldset>`;
    }
    if(id==='sliceDates')return `<div class="lj-me-wide">
      <div class="lj-me-venue-tools"><label for="ljSliceDates">${esc(label)}</label>${button('data-clear-slice-dates aria-label="清空限定日期"','清空')}</div>
      <textarea id="ljSliceDates" name="${key}" rows="${Math.max(2,Math.min(4,value.split('\n').length))}" ${attrs}></textarea></div>`;
    if(id==='leadDays')return `<div class="lj-me-wide lj-lead-days">
      ${input(id,label,value,'type="number" min="0" max="15" step="1" placeholder="0 表示不预热"')}
      <div role="group" aria-label="常用预热天数">${[0,3,7,15].map(days=>button('data-lead-days="'+days+'"',days?days+'天':'不预热')).join('')}</div></div>`;
    const control=field.options ? select(key,label,field.options,value) :
      field.multiline ? area(key,label,attrs) : input(key,label,value,attrs+(type?' type="'+type+'"':''));
    return half ? control : `<div class="lj-me-wide">${control}</div>`;
  }).join('');
  for (const area of host.querySelectorAll('textarea')) area.value=values[area.name.slice(prefix.length)] || '';
  const field=id=>host.querySelector('[name="'+prefix+id+'"]');
  function read() {
    const result={};
    for (const {id,multiple,pillToggle} of rows) {
      if (!multiple && !pillToggle) result[id]=field(id).value;
      else {
        const all=[...host.querySelectorAll('[name="'+prefix+id+'"]:checked')].map(input=>input.value);
        result[id]=multiple?all:all.join(pillToggle==='months'?'、':',');
      }
    }
    return result;
  }
  host.onchange=event=>{
    const id=event.target.name.slice(prefix.length);
    if (!['timePreset','startTime','endTime'].includes(id)) return;
    const updated=model.onFieldChange(id,read());
    for (const [name,value] of Object.entries(updated)) field(name).value=value;
  };
  const dates=field('sliceDates');
  if (dates) {
    const clear=host.querySelector('[data-clear-slice-dates]');
    dates.oninput=()=>{clear.disabled=!dates.value;};
    dates.oninput();
    clear.onclick=()=>{
      dates.value='';
      dates.dispatchEvent(new Event('input',{bubbles:true}));
      dates.focus();
    };
  }
  const lead=field('leadDays');
  if(lead){
    const buttons=host.querySelectorAll('[data-lead-days]');
    const sync=()=>buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.leadDays===lead.value)));
    for(const b of buttons)b.onclick=()=>{
      lead.value=b.dataset.leadDays;
      for(const type of ['input','change'])lead.dispatchEvent(new Event(type,{bubbles:true}));
    };
    lead.oninput=sync;
    sync();
  }
  if (field('eventStart')) {
    const panel=host.ownerDocument.createElement('details');
    panel.className='lj-me-wide';
    panel.dataset.ruleBlock='references';
    panel.innerHTML='<summary>举办时段与天气 · 仅供参考<span data-reference-summary></span></summary><div class="lj-me-fields"></div>';
    panel.lastElementChild.append(field('eventStart').closest('label'),field('eventEnd').closest('label'),
      host.querySelector('[data-checks=eventWeather]'));
    host.append(panel);
    const describe=()=>{
      const time=[field('eventStart').value,field('eventEnd').value].filter(Boolean).join('–');
      const weather=[...panel.querySelectorAll('input:checked')].map(e=>e.closest('label').textContent.trim());
      panel.querySelector('[data-reference-summary]').textContent=[time,...weather].filter(Boolean).join(' · ') || '选填';
    };
    panel.addEventListener('input',describe);
    describe();
  }
  const initial=read();
  function changed() {
    const values=read();
    // Preserve explicit clears when switching to a calendar without those fields.
    return {...changes,...Object.fromEntries(Object.entries(values).filter(([id,v])=>!same(initial[id],v) || Object.hasOwn(changes,id)))};
  }
  return {changed,apply(){
    const edits=changed();
    return Object.keys(edits).length ? model.apply({...valuesOf(rows),...edits}) : null;
  }};
}

function proseEditor(host,body,original) {
  const area=host.querySelector('textarea[data-slice-body],textarea[name=body]');
  const restore=host.querySelector('[data-restore-body]'), badge=host.querySelector('[data-chars]');
  area.value=body || '';
  const initial=area.value;
  function update() {
    badge.textContent=count(area.value);
    if (restore) restore.disabled=area.value===String(original).replace(/\r\n?/g,'\n');
  }
  if (restore) {
    restore.hidden=original===undefined;
    if (original!==undefined) {
      const compare=host.ownerDocument.createElement('details');
      compare.dataset.compare='';
      compare.innerHTML='<summary>对照原文</summary><pre></pre>';
      compare.querySelector('pre').textContent=original;
      area.insertAdjacentElement('afterend',compare);
    }
    restore.onclick=()=>{
      area.value=original;
      area.dispatchEvent(new Event('input',{bubbles:true}));
      area.focus();
    };
  }
  area.oninput=update;
  update();
  return ()=>area.value===initial ? body || '' :
    original!==undefined && area.value===original.replace(/\r\n?/g,'\n') ? original : area.value;
}

// LJ-R69-SLICE: changing how the slice applies never changes a place's saved links.
function sliceMode(manual) {
  return `<fieldset class="lj-me-mode" aria-label="适用方式">
    <label><input type="radio" name="byRequest" value="auto"${manual?'':' checked'}><span>同类自动</span></label>
    <label><input type="radio" name="byRequest" value="manual"${manual?' checked':''}><span>仅手动挂接</span></label>
  </fieldset>`;
}

function sliceEntry(doc,item,{spatial,subject,versions},spec,blocked,inherited,index,leadDays,lib,inheritedBadges,ui,regionId) {
  const piece={...item.source,...item.edit};
  const originalLabel=labelFor(item.source,subject);
  const label=item.edit.sliceLabel ?? originalLabel;
  const local=Object.hasOwn(item.edit,'localVenue')?item.edit.localVenue:
    piece.eventPreview?.localScope ? {...eventScope(piece.eventPreview),venueTypeIds:piece.venueTypeIds || []} : null;
  const leadOnly=piece.leadOnly ?? piece.eventPreview?.leadOnly;
  const row=doc.createElement('section');
  row.dataset.sliceRow=item.id;
  row.innerHTML=`<h3><span data-slice-caption>${esc(label || '切片 #'+index)}</span>
      <span class="lj-me-count" data-chars></span>${button('data-restore-body','恢复此段原厂正文')}
    </h3>
    <div data-slice-review>
      <div class="lj-me-compare"><div data-inherits>${inheritedBadges || '整条不限'}</div>${button('data-edit-subject','← 改整条')}</div>
      <div data-slice-own></div>
      <div data-slice-effect aria-live="polite"></div>
    </div>
    <div class="lj-me-fields">
      <div class="lj-me-wide lj-me-toggle-line">
        ${spatial?sliceMode(isManualSlice(piece)):''}
        <span data-active-label></span>${toggle('active','本片开关',activeFor(item),blocked)}
      </div>
      ${spatial?`<div class="lj-me-wide lj-me-mode-info"><span data-mode-hint></span><span>手挂 ${ui.reader?.boundPlacesForCategory?.(item.id)?.length || 0} 处</span></div>
      <label class="lj-me-wide" data-scope-note>挂接备注（选填）<input name="scopeNote" autocomplete="off" placeholder="可留空，如仅挂在有露台的店" value="${esc(piece.scopeNote || '')}"></label>`:''}
      <label class="lj-me-wide">切片短名（可留空）<input data-slice-title name="sliceTitle" autocomplete="off" placeholder="留空按条件显示，如周末夜间" value="${esc(label)}"></label>
      ${spatial?'<div class="lj-me-wide">'+area('sliceKeywords','场内触发词（每行一个）','placeholder="留空不要求提及。填写后，到了适用地点还需提到其中一个词，如考前自习"')+'</div>':''}
      <label class="lj-me-wide">切片正文<textarea name="sliceBody" rows="4" data-slice-body placeholder="要带出本片，正文必填。留空可先保存条件。"></textarea></label>
      ${subject.layer==='EV'?`<label class="lj-me-wide lj-me-scope" ${leadDays==null && !leadOnly?'hidden':''}><input type="checkbox" name="leadOnly" ${leadOnly?'checked':''}>仅预热期使用，正式举办时不带出</label>
      <small data-lead-unset class="lj-me-wide" ${leadOnly && !leadDays?'':'hidden'}>${leadDays==null?'当前历法无会期，无法预热。可取消此限制。':'尚未设置预热天数，请在基本设置中填写。'}</small>
      <label class="lj-me-wide lj-me-scope"><input type="checkbox" name="localScope" ${local?'checked':''}>本片单设场所范围，不沿用整条的场所设置</label>
      <div data-local-venue class="lj-me-wide" ${local?'':'hidden'}><div data-local-groups></div><div data-local-types></div></div>`:''}
      <h3 class="lj-me-wide">本片附加条件</h3><div class="lj-me-fields lj-me-wide" data-conditions></div>
    </div>`;
  const find=selector=>row.querySelector(selector);
  const title=find('[data-slice-title]'), keywords=find('[name=sliceKeywords]');
  const manual=find('[name=byRequest][value=manual]');
  if (manual) {
    function showMode() {
      find('[data-scope-note]').hidden=!manual.checked;
      find('[data-mode-hint]').textContent=manual.checked
        ? '仅在「地区」里手动挂了本片的地点，才按条件触发。'
        : '同类地点没有独立正文时，按条件自动补充。也可单独手挂。';
    }
    find('.lj-me-mode').onchange=showMode;
    showMode();
  }
  if (keywords) keywords.value=(piece.activationKeywords || []).join('\n');
  title.oninput=()=>{find('[data-slice-caption]').textContent=title.value.trim() || '切片 #'+index;};
  const control=find('[data-me-switch=active]');
  find('[data-active-label]').textContent=sliceStatus(control);
  control.onclick=()=>{
    invert(control);
    control.dispatchEvent(new Event('input',{bubbles:true}));
  };
  const localSwitch=find('[name=localScope]');
  const leadSwitch=find('[name=leadOnly]');
  if (leadSwitch) leadSwitch.onchange=()=>{find('[data-lead-unset]').hidden=!leadSwitch.checked || Boolean(leadDays);};
  const readVenue=localSwitch && venueEditor(find('[data-local-groups]'),local || inherited,eventAreaNames,true,false,ui,regionId);
  const localTypes=localSwitch && venueTypeEditor(find('[data-local-types]'),lib,(local || inherited).venueTypeIds,true);
  if (localSwitch) {
    localSwitch.onchange=()=>{
      find('[data-local-venue]').hidden=!localSwitch.checked;
      const scope=find('[data-inherited-scope]');
      if (scope) scope.hidden=localSwitch.checked;
    };
    localSwitch.onchange();
  }
  const readBody=proseEditor(row,piece.body,versions.get(piece.id));
  const model=environmentConditionForm(item.source,subject.layer,spec,{part:'slice'});
  const initial=valuesOf(model.fields);
  const conditions=conditionControls(find('[data-conditions]'),model,item.changes,spec);
  function capture() {
    const next={body:readBody()};
    if (title.value.trim()!==originalLabel) next.sliceLabel=title.value.trim();
    const active=control.ariaChecked==='true';
    if (active!==(item.source.active!==false)) next.active=active;
    if (keywords) next.activationKeywords=lines(keywords.value);
    if (manual) {
      next.manualOnly=manual.checked;
      next.scopeNote=find('[name=scopeNote]').value.trim();
    }
    if (localSwitch) {
      if (leadSwitch.checked!==Boolean(item.source.eventPreview?.leadOnly)) next.leadOnly=leadSwitch.checked;
      const scope=localSwitch.checked ? {...(readVenue() || local || inherited),venueTypeIds:localTypes()} : null;
      const old=item.source.eventPreview;
      if (!same(scope,old?.localScope?{...eventScope(old),venueTypeIds:item.source.venueTypeIds || []}:null)) next.localVenue=scope;
    }
    item.edit=Object.fromEntries(Object.entries(next).filter(([key,value])=>key==='sliceLabel' ||
      !same(value,item.source[key] ?? (key==='activationKeywords'?[]:''))));
    item.changes=Object.fromEntries(Object.entries(conditions.changed()).filter(([key,value])=>!same(value,initial[key])));
  }
  return {item,row,title,capture};
}

function readSlice(item,layer,calendar) {
  const {source,edit,changes}=item;
  if (!Object.keys(changes).length) return {...source,...edit};
  const model=environmentConditionForm(source,layer,calendar,{part:'slice'});
  return {...model.apply({...valuesOf(model.fields),...changes}),...edit};
}

// LJ-R77-REBASE: carry the actual text into the new date fields. Only controls that would
// disappear or change meaning need to block the switch. Never write the preflight copy.
function moveDateFields(source,layer,part,from,to,edits={}) {
  const model=environmentConditionForm(source,layer,from,{part});
  const values={...valuesOf(model.fields),...edits};
  const changes={...edits}, check={...edits};
  if(to?.cycleMode!=='seasonal'){
    const next=valuesOf(environmentConditionForm(source,layer,to,{part}).fields);
    for(const key of ['schedule','planningDates','sliceDates','startDate','endDate','daysOfMonth']){
      if(!(key in values && key in next))continue;
      if(values[key]!==next[key])changes[key]=values[key];
      else delete changes[key];
      if(key==='schedule' && values.solarDate==='year' && values.schedule)continue;
      check[key]='';
    }
  }
  return {changes,check,read:()=>model.apply({...values,...check})};
}

// LJ-R62-EVENT-NOTES: legacy author notes are read-only and never form inputs.
function eventNotes(draft) {
  const source=[draft.entry?.base,...(draft.entry?.slices || []).map(row=>row.fragment)];
  const notes=[...new Set(source.flatMap(f=>[f?.eventPreview?.planning?.note,f?.eventPreview?.timingNote]).filter(Boolean))];
  if(!notes.length)return '';
  return '<details data-event-notes><summary>作者备忘 · 不发给 AI</summary>'+
    notes.map(note=>'<p>'+esc(note)+'</p>').join('')+'</details>';
}

// LJ-R74-SCOPE-EDIT: keep an explicit exception distinct from an equal inherited value.
function regionControl(host,ui,draft,isFolder,changed) {
  let data=ui.engine.data, lib=data.materialLibrary;
  const {subject,creating}=draft;
  const initialId=subject.regionId;
  const initial=regionSelection(data,initialId);
  let groups=regionGroups(data);
  const fields=host.closest('form').elements, title=fields.namedItem('name');
  const parent=fields.parentId, inherit=host.querySelector('[data-region-mode="inherit"]');
  const source=host.querySelector('[data-region-source]'), impact=host.querySelector('[data-region-impact]');
  const select=host.querySelector('[name=regionId]'), members=host.querySelector('[data-group-members]');
  const target=host.querySelector('[data-member-picker]'), manage=host.querySelector('[data-group-manage]');
  const addGroup=host.querySelector('[data-group-new]'),choose=host.querySelector('[data-group-pick]');
  const origin=()=>({target:isFolder()?'目录':'词条',name:title.value.trim() || (isFolder()?'新目录':'新词条')});
  const modes=host.querySelectorAll('[data-region-mode]');
  const setup=host.querySelector('[data-me-calendar]');
  let follow=creating || Boolean(subject.inheritRegion);
  let mode=follow && parent.value?'inherit':initial.mode, groupId=initial.mode==='group'?initialId:'', picker;
  let ids=initial.mode==='direct' ? initial.memberIds : [], direct, selectedId=initial.mode==='direct'?initialId:'';
  let generatedName='', affected;
  const singleRegions=Object.values(data.materialLibrary.regions || {}).filter(row=>!row.scopeKind && !groups.some(group=>group.id===row.id) &&
    (!data.boardFolderRegions?.[row.id] || regionMemberIncludesChildren(data,row)));
  function groupLabels() {
    const rows=groups.map(row=>({value:row.id,label:row.name+(row.memberIds.length?'':' · 缺少成员')}));
    if (groupId && !groups.some(row=>row.id===groupId)) rows.push({value:groupId,label:lib.regions[groupId]?.name || '原地区暂不可用'});
    return rows;
  }
  title.addEventListener('input',()=>{generatedName='';});
  function suggestName() {
    if (!creating || title.value.trim() && title.value!==generatedName) return;
    generatedName=isFolder() && mode==='group' ? groups.find(row=>row.id===groupId)?.name || '' : '';
    title.value=generatedName;
  }
  const scopeName=id=>id==='@any'?'不限地区':lib.regions?.[id]?.name || '指定地区';
  function preview(inherited) {
    const id=select.value, linked=mode==='inherit', label=select.selectedOptions[0]?.text;
    const provider=lib.categories[inherited.providerId];
    source.textContent=mode==='direct' && !id ? '至少选一个地区或地点' :
      linked ? (provider?'继承自「'+provider.name+'」设置':'上级未指定地区')+' · '+label :
      parent.value ? '单独设置'+(id===inherited.regionId?' · 与上级范围相同':' · 上级为'+scopeName(inherited.regionId)) : '';
    source.hidden=!source.textContent;
    source.classList.toggle('is-independent',!linked);
    const moved=parent.value!==(subject.parentId || ''), different=initialId!==id;
    impact.hidden=creating || !id || !moved && !different && linked===Boolean(subject.inheritRegion);
    if (impact.hidden) return;
    const parts=[different ? scopeName(initialId)+' → '+label : '适用地区不变'];
    if (isFolder()) {
      affected ||= directoryBranch(lib,subject.id);
      const {total,inherited:count}=affected;
      if (total) parts.push('随本目录 '+count+' 条','保留各自范围 '+(total-count)+' 条');
    }
    impact.textContent=parts.join(' · ');
    impact.classList.toggle('is-unrestricted',different && id==='@any');
  }
  function render() {
    const inherited=folderScope(lib,parent.value || null);
    inherit.hidden=!parent.value;
    for (const button of modes) button.setAttribute('aria-pressed',String(button.dataset.regionMode===mode));
    addGroup.hidden=mode!=='group' || !ui.manageRegionGroup;
    manage.hidden=addGroup.hidden || !groupId;
    target.hidden=mode!=='direct';
    select.closest('.lj-region-line').hidden=mode!=='group';
    choose.hidden=!ui.chooseRegionGroup || !groups.length;
    select.hidden=!choose.hidden || (!groups.length && !addGroup.hidden);
    members.hidden=true;
    if (mode==='inherit') {
      select.innerHTML=options([{value:inherited.regionId,label:scopeName(inherited.regionId)}],inherited.regionId);
    } else if (mode==='group') {
      select.innerHTML=options([{value:'',label:'必选一个地区组合'},...groupLabels()],groupId);
    } else {
      if (mode==='direct') {
        if (!picker) picker=mountRegionMemberPicker(target,ui,{ids,onChange(next){
          ids=next;
          direct=null;
          selectedId=ids.length===1 && singleRegions.some(row=>row.id===ids[0]) ? ids[0] : '';
          render();changed();
        }});
        if (ids.length && !selectedId) direct ||= directRegion(data,ids);
      }
      const value=mode==='any'?'@any':selectedId || direct?.id || '';
      const label=mode==='any'?'不限地区':direct?.name || data.materialLibrary.regions[value]?.name || '指定地区';
      const alternatives=mode==='direct'?singleRegions.filter(r=>r.id!==value).map(r=>({value:r.id,label:r.name})):[];
      select.innerHTML=options([{value,label},...alternatives],value);
    }
    if ((mode==='inherit' || mode==='group') && select.value && select.value!=='@any') {
      const area=regionSelection(data,select.value);
      members.innerHTML=area.memberIds.length ? memberList(data,area.memberIds) :
        select.value!=='jp' ? '缺少成员，暂不按地区自动带出' : '';
      members.hidden=!members.innerHTML;
      paintMemberPaths(members,ui);
    }
    preview(inherited);
    setup.disabled=!select.value;
    choose.textContent=jumpLabel('package','region',groupId?'选择组合 · '+(select.selectedOptions[0]?.text || '未找到组合'):'选择地区组合（必选）');
    choose.title=choose.textContent;
  }
  for (const button of modes) button.onclick=()=>{
    const next=button.dataset.regionMode;
    if (next==='inherit' && !parent.value) return;
    follow=next==='inherit';
    if (mode===next) return;
    if (mode==='inherit') {
      const current=regionSelection(data,select.value);
      if (current.mode===next && next==='group') groupId=select.value;
      if (current.mode===next && next==='direct') {
        direct=null;
        selectedId=select.value;
        ids=current.memberIds;
        picker?.setIds(ids);
      }
    }
    mode=next;render();suggestName();changed();
  };
  select.onchange=()=>{
    if (mode==='direct') {
      direct=null;
      selectedId=select.value;
      ids=regionSelection(data,selectedId).memberIds;
      picker.setIds(ids);
    } else groupId=select.value;
    render();suggestName();changed();
  };
  function refreshGroups(){
    data=ui.engine.data;
    lib=data.materialLibrary;
    groups=regionGroups(data);
    render();
  }
  async function editGroup(id,pick=false){
    const result=pick ? await ui.chooseRegionGroup(id,origin()) : await ui.manageRegionGroup(id,{edit:true,source:origin()});
    if (!result || !host.isConnected) return;
    groupId=result.id;
    refreshGroups();
    suggestName();
    changed();
    const control=choose.hidden?select:choose;
    control.focus({preventScroll:true});
    pulseCue(control,'lj-purpose-target',1600);
  }
  choose.onclick=()=>editGroup(groupId,true);
  manage.onclick=()=>editGroup(groupId);
  addGroup.onclick=()=>editGroup();
  render();
  return {
    get direct(){return mode==='direct' && direct?.scopeKind==='direct'?direct:null;},
    get mode(){return mode;},
    parentChanged(){
      if (follow) mode=parent.value?'inherit':'any';
      render();changed();
    },
    suggestName,refreshGroups,
    focus(){(mode==='direct'?target.querySelector('input'):!choose.hidden?choose:select.hidden?addGroup:select).focus();},
    destroy(){picker?.destroy();}
  };
}

function formMarkup(draft,lib,node,canRestore) {
  const {subject:s,spatial,creating}=draft, {layer}=s;
  const hasChildren=s.id && Object.values(lib.categories).some(row=>row.parentId===s.id);
  const title=creating ? '在「'+(node.name || draft.category?.name || MATERIAL_LAYER_LABELS[layer])+'」中新增' :
    '编辑'+(s.kind==='folder'?'目录':'词条')+' · '+s.name;
  const kinds=[{value:'leaf',label:'独立词条'},{value:'folder',label:'目录夹'}];
  const kindField=creating ? `<fieldset class="lj-me-mode lj-me-kind"><legend>类型（二选一）</legend><div>${kinds.map(option=>
    `<label><input type="radio" name="kind" value="${option.value}"${option.value===s.kind?' checked':''}><span>${option.label}</span></label>`).join('')}</div></fieldset>`
    : spatial ? select('kind','类型',kinds,s.kind,hasChildren?'disabled':'') : '';
  const fieldName=input('name','名称（必填）',s.name,'aria-required="true"');
  const tagAllowed=spatial && !isLivingBeltType(s.id);
  return `<header>${button('data-me-back class="lj-nav-back-accent"',creating?'← 返回':'← 返回详情')}<strong>${esc(title)}</strong>
      <span class="lj-me-toggle-line"><span data-main-label></span>${toggle('main','本项总开关',draft.enabled)}</span>
    </header>
    <div data-pause hidden></div>
    <nav data-subject data-me-nav aria-label="词条编辑分页">
      ${button('data-jump="settings"','基本设置')}
      <button type="button" data-jump="base"><span data-base-name></span><small data-base-count></small></button>
      <button type="button" data-jump="slices"><span data-slice-tab>条件切片</span> <small data-slices-count></small></button>
    </nav>
    <div data-slice-tools hidden>
      <div class="lj-me-search">
        <input type="search" data-slice-search autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="短名、条件或 #37" aria-label="查找本条切片" autocomplete="off">
        ${button('data-clear-search aria-label="清空查找" hidden','×')}
      </div>
      <span data-total></span>${button('data-slice-add','＋ 新增切片')}
      <div data-bulk-tools><span data-common></span>${button('data-bulk="on"','全部启用')}${button('data-bulk="off"','全部停用')}</div>
    </div>
    <nav data-slice-nav hidden aria-label="切片编辑">
      ${button('data-slice-return class="lj-nav-back-accent"','← 返回速览')}<span data-slice-position></span>
      ${button('data-slice-prev','上一条')}${button('data-slice-next','下一条')}
    </nav>
    <div class="lj-me-scroll">
      <section data-me-section="settings"><h3>基本设置${layer==='EV'?`<span data-subject class="lj-me-event-links">${button('data-jump="schedule"','会期 ↓')}${button('data-jump="event"','地点 ↓')}</span>`:''}</h3>
        ${spatial?'<div class="lj-me-context" data-class-use></div>':'<div class="lj-me-context" data-world></div>'}
        <div class="lj-me-fields">
          ${kindField}
          ${fieldName}
          ${parentField(lib,draft)}
          ${spatial ? input('badgeText','图标缩略字（1～3 字）',s.badgeText) : select('semanticEmission','AI 识别目录',emissionOptions,s.semanticEmission)}
          ${tagAllowed ? input('expansionTag','<span>展开归纳标签 <small data-tag-source></small></span>',s.expansionTag) : ''}
          ${layer==='TN'?input('transitionMinutes','渐变时段衔接（分钟）',s.transitionMinutes ?? '','type="number" min="0" step="1"'):''}
          ${!spatial ? `<div class="lj-me-region lj-me-wide">
            <div class="lj-region-line"><span>适用地区</span>
              <div role="group" aria-label="适用地区">
                ${button('data-region-mode="inherit"','继承上级')}${button('data-region-mode="any"','不限地区')}${button('data-region-mode="direct"','指定地区')}${button('data-region-mode="group"','地区组合')}
              </div>
              ${button('data-me-calendar aria-haspopup="dialog"',jumpLabel('package','region','地区与历法'))}
            </div>
            <div data-region-source hidden></div>
            <div class="lj-region-line"><select name="regionId" aria-label="地区组合"></select>${button('data-group-pick aria-haspopup="dialog"','选择地区组合')}${button('data-group-new aria-haspopup="dialog"',jumpLabel('package','region','新建组合'))}${button('data-group-manage aria-haspopup="dialog"',jumpLabel('package','region','编辑组合'))}</div>
            <div data-group-members></div><div data-member-picker></div>
            <div data-region-impact aria-live="polite" hidden></div>
          </div>
          <small class="lj-me-wide lj-me-review" data-region-review hidden></small>` : ''}
        </div>
        <div data-subject class="lj-me-fields">
          <div class="lj-me-wide" data-date-basis hidden>
            <div class="lj-region-line"><span>日期依据</span><select name="calendarRealm" aria-label="日期依据"></select></div>
            <small data-basis-effect aria-live="polite"></small>
          </div>
          ${layer==='TN'?`<div class="lj-me-wide lj-region-line"><span>带出方式</span>
            <input type="hidden" name="wakeMode" value="${esc(s.wakeMode)}">
            <div role="group" aria-label="带出方式">${wakeOptions.map(o=>button('data-wake-mode="'+o.value+'"',o.label)).join('')}</div>
          </div>`:''}
          ${layer==='TN'?`<div class="lj-me-wide lj-me-wake-hint"><small data-wake-effect aria-live="polite"></small>${button('data-set-conditions aria-controls="lj-me-common" aria-expanded="false"','展开条件 ▾')}${button('data-keyword-open','＋ 激活词')}</div>`:''}
          <div class="lj-me-wide" data-me-keywords>${area('activationKeywords','独立激活词（每行一个）','placeholder="'+keywordHint(layer,s.wakeMode)+'"')}</div>
        </div>
      ${layer==='EV'?`<div data-subject data-event-fold>
        <h3><span data-event-heading>会期</span><small data-event-mode></small></h3>
        <div class="lj-me-fields" data-event-fields></div>
        <div data-lead-status hidden></div>
        <div data-lead-warning hidden></div>
        ${eventNotes(draft)}
      </div>`:''}
        <details id="lj-me-common" data-rule-block="subject" ${spatial?'':'data-subject'}>
          <summary>${layer==='TN'?'共同环境条件':layer==='EV'?'额外生效限制':'适用限制'}<span data-limits></span></summary>
          <div class="lj-me-fields" data-common-fields></div>
        </details>
        ${!spatial?`<details data-subject data-rule-block="venues">
          <summary>${layer==='EV'?'生效地区与场馆':'限定适用场所'}<span data-venue-summary></span></summary>
          <div data-venue-types></div>
          <div data-venue-editor></div>
        </details>`:''}
        <details data-subject data-rule-block="heading">
          <summary>${layer==='TN'?'关联参考标题':'正文标题'}<span data-heading-summary></span></summary>
          <div class="lj-me-fields">
            ${select('headingMode',layer==='TN'?'关联参考标题（时令与气候仅列正文）':'发送给正文 AI 的标题',headings,s.headingMode || 'category')}
            ${input('displayTitle','展示全名',s.displayTitle,'placeholder="留空沿用词条名"')}
          </div>
        </details>
      </section>
      <section data-subject data-base-card data-me-section="base">
        <h3><span data-base-label></span><span class="lj-me-count" data-chars></span>${button('data-restore-body','恢复此段原厂正文')}</h3>
        <div data-base-tools class="lj-me-toggle-line"><span data-base-active></span>${toggle('base','正文开关',draft.baseEnabled)}</div>
        <textarea rows="9" name="body" aria-label="正文" placeholder="推荐填整条共用的内容。只用「条件切片」时可留空。"></textarea>
        ${!spatial && draft.entry?.base?`<details data-rule-block="base" hidden>
          <summary>仅此正文的原有限制<span data-limits></span></summary><div class="lj-me-fields" data-base-fields></div>
        </details>`:''}
      </section>
      <section data-subject data-me-section="slices">
        <div data-inherits></div>
        <div data-slice-list></div>
      </section>
    </div>
    <div class="lj-me-scroll" data-slice-pane hidden></div>
    <footer>
      <div><span role="status"></span><span role="alert"></span></div>
      ${button('data-me-discard','放弃修改')}${canRestore?button('data-restore-all','恢复原厂'):''}
      <button type="submit" data-me-stay>保存</button>
      ${button('data-me-save class="primary"','保存并返回')}
    </footer>`;
}

function attachForm(host,ui,node,draft,opts,actions) {
  const doc=host.ownerDocument, form=doc.createElement('form');
  const lib=ui.engine.data.materialLibrary;
  const {subject,spatial}=draft;
  form.className='lj-material-editor';
  form.dataset.materialEditor='';
  form.noValidate=true;
  form.innerHTML=formMarkup(draft,lib,node,opts.canRestore && opts.onRestore);
  host.replaceChildren(form);
  const get=selector=>form.querySelector(selector), fields=form.elements;
  const title=fields.namedItem('name'), kind=fields.namedItem('kind');
  const list=get('[data-slice-list]'), addButton=get('[data-slice-add]');
  const alert=get('[role=alert]'), status=get('[role=status]');
  const scroller=list.closest('.lj-me-scroll');
  const main=get('[data-me-switch=main]'), base=get('[data-me-switch=base]');
  const enabled=()=>main.ariaChecked==='true', baseEnabled=()=>base.ariaChecked==='true';
  const blocked=()=>!enabled() || Boolean(opts.blockedBy);
  const tabs=get('[data-me-nav]'), tools=get('[data-slice-tools]');
  const positions={...opts.view?.positions};
  let page='settings';
  function align(row) {
    scroller.scrollTop+=row.getBoundingClientRect().top-scroller.getBoundingClientRect().top-8;
  }
  function showPage(jump,focusField=true) {
    const eventTarget=jump==='event' || jump==='schedule';
    const toVenue=jump==='event';
    if (eventTarget) jump='settings';
    if (page!==jump) positions[page]=scroller.scrollTop;
    page=jump;
    for (const panel of scroller.querySelectorAll('[data-me-section]')) panel.hidden=panel.dataset.meSection!==page;
    for (const tab of tabs.children) tab.setAttribute('aria-pressed',String(tab.dataset.jump===page));
    tools.hidden=page!=='slices';
    scroller.scrollTop=positions[page] || 0;
    const eventFold=get('[data-event-fold]');
    if (eventFold) eventFold.hidden=page!=='settings' || isFolder();
    if (page==='slices') renderSlices();
    if (eventTarget && eventFold) {
      const panel=toVenue?get('[data-rule-block=venues]'):eventFold;
      if(toVenue) panel.open=true;
      align(panel);
      (toVenue?fields.placeNames:fields.schedule || panel.querySelector('input,select,button') || title).focus({preventScroll:true});
      return;
    }
    if (!focusField) return;
    const focus={settings:title,base:fields.body,slices:addButton};
    focus[jump].focus({preventScroll:true});
  }
  const jumpEvent=get('[data-jump=event]');
  if (jumpEvent) jumpEvent.onclick=()=>showPage('event');
  const jumpSchedule=get('[data-jump=schedule]');
  if (jumpSchedule) jumpSchedule.onclick=()=>showPage('schedule');
  tabs.onclick=event=>{
    const jump=event.target.closest('[data-jump]')?.dataset.jump;
    if (jump==='slices' && resume && slices.includes(resume.item)) {
      const {item,top}=resume;
      openSlice(item);
      pane.scrollTop=top;
      return;
    }
    if (jump) showPage(jump);
  };
  const badge=spatial && bindSpatialBadgeField(form,()=>subject.nodeRole!=='material_tag' && !fields.parentId.value && !canonicalPlaceTypeNode(subject.id));
  const isFolder=()=>(kind?.value || subject.kind)==='folder';
  function updateFields() {
    const folder=isFolder();
    if (spatial) get('[data-class-use]').textContent=subject.nodeRole==='material_tag'?'在「地区」把这份街景素材挂到需要的地点。':
      folder?'下级分类没有通用正文时，可沿用本目录的通用正文。':'可在「地区」选作地点分类，符合条件时补充通用正文。';
    title.placeholder='必填，如'+(folder
      ? {TN:'四季风物',EV:'夏日祭典',IN:'餐饮店',EX:'街头景观'}
      : {TN:'凌晨至三点',EV:'河畔灯会',IN:'家庭餐厅',EX:'河畔步道'})[subject.layer];
    const cancelMove=get('[data-cancel-move]'),restoreParent=get('[data-restore-parent]');
    if (cancelMove) cancelMove.hidden=fields.parentId.value===(subject.parentId || '');
    if (restoreParent) restoreParent.disabled=fields.parentId.value===(draft.originalParent || '');
    fields.body.setAttribute('aria-label',materialBodyName(subject.layer,folder));
    get('[data-base-label]').textContent=materialBodyName(subject.layer,folder);
    get('[data-base-name]').textContent=materialBodyName(subject.layer,folder);
    get('[data-main-label]').textContent=folder?'整组含下级':'整条含切片';
    main.ariaLabel=main.title=folder?'控制本目录及全部下级':'控制本条正文和全部切片';
    if (fields.transitionMinutes) {
      const id=folder || draft.creating ? fields.parentId.value : subject.id;
      const inherited=inheritedTransition(lib.categories,id);
      fields.transitionMinutes.placeholder=inherited?'留空继承 '+inherited+' 分钟':'留空继承 · 0 分钟准时';
    }
    if (!spatial) {
      fields.semanticEmission.closest('label').hidden=!folder;
      for (const element of form.querySelectorAll('[data-subject]:not(section)')) element.hidden=folder;
      if (folder) showPage('settings',false);
    }
    const categoryTitle=spatial && subject.headingMode==='category' && subject.displayTitle && fields.headingMode.value==='category';
    fields.displayTitle.closest('label').hidden=fields.headingMode.value!=='formal' && !categoryTitle;
    const customTitle=fields.headingMode.value==='formal' || categoryTitle ? fields.displayTitle.value.trim() : '';
    get('[data-heading-summary]').textContent=[fields.headingMode.selectedOptions[0]?.textContent,customTitle].filter(Boolean).join(' · ');
    if (fields.expansionTag) {
      const parent=spatialMaterialCategory(lib.categories,fields.parentId.value);
      const tag=fields.expansionTag;
      tag.closest('label').hidden=Boolean(parent?.pathIds.some(isLivingBeltType));
      const inherited=parent?.authoredExpansionTag;
      const fallback=(!draft.creating && draft.category?.defaultExpansionTag) ||
        parent?.pathIds.map(id=>lib.categories[id].defaultExpansionTag).findLast(Boolean);
      tag.placeholder=inherited || fallback || title.value.trim() || '留空沿用上级归纳标签或分类名';
      get('[data-tag-source]').textContent=tag.value.trim() ? '自定' : inherited ? '继承上级' : fallback ? '默认' : '沿用分类名';
    }
  }
  if (fields.expansionTag) {
    fields.expansionTag.oninput=updateFields;
    title.addEventListener('input',updateFields);
  }
  for (const field of form.querySelectorAll('[name=kind]')) field.onchange=()=>{updateFields();region?.suggestName();};
  function moveTo(parentId) {
    fields.parentId.value=parentId || '';
    fields.parentId.dispatchEvent(new Event('change',{bubbles:true}));
  }
  const cancelMove=get('[data-cancel-move]'),restoreParent=get('[data-restore-parent]');
  if (cancelMove) cancelMove.onclick=()=>moveTo(subject.parentId);
  if (restoreParent) restoreParent.onclick=()=>moveTo(draft.originalParent);
  fields.parentId.onchange=()=>{
    if(draft.creating)get('header strong').textContent='在「'+(lib.categories[fields.parentId.value]?.name || MATERIAL_LAYER_LABELS[subject.layer])+'」中新增';
    updateFields();region?.parentChanged();
  };
  fields.headingMode.onchange=updateFields;
  fields.displayTitle.oninput=updateFields;
  fields.activationKeywords.value=(subject.activationKeywords || []).join('\n');
  updateFields();

  const readBody=proseEditor(get('[data-base-card]'),subject.body,draft.baseVersion);
  function updateControls() {
    const pause=get('[data-pause]');
    pause.textContent=opts.blockedBy?'上级已停用 · '+opts.blockedBy:!enabled()?(isFolder()?'本目录和下级均已停用':'本条正文和切片均已停用'):'';
    pause.hidden=!pause.textContent;
    get('[data-base-count]').textContent=count(fields.body.value);
    get('[data-slices-count]').textContent=slices.length;
    get('[data-base-tools]').hidden=!fields.body.value.trim() || (!slices.length && !isFolder() && baseEnabled());
    get('[data-base-active]').textContent=blocked()?'随总开关停用':baseEnabled()?'本篇正文启用':'仅本篇正文已停用';
    base.disabled=blocked();
    const toggle=get('[data-me-switch=active]');
    if (toggle) {
      toggle.disabled=blocked();
      get('[data-active-label]').textContent=sliceStatus(toggle);
    }
  }
  for (const control of [main,base]) control.onclick=()=>{
    invert(control);
    updated();
    if (!activeSlice) renderSlices();
  };
  let newSlices=0;
  const newItem=source=>({id:source.id || nextPersonalNumber(lib,subject.layer,'S',++newSlices),
    source:spatial ? {...source,manualOnly:isManualSlice(source)} : source,edit:{},changes:{}});
  const slices=subject.slices.map(newItem);
  const search=get('[data-slice-search]'), pane=get('[data-slice-pane]'), sliceNav=get('[data-slice-nav]');
  const prev=get('[data-slice-prev]'), next=get('[data-slice-next]');
  let activeSlice, lastSlice, resume, visible=[], scrollTop=0;
  search.value=opts.view?.query ?? opts.sliceQuery ?? '';
  let eventControls, calendar, originalCalendar, chosenCalendar, warning, subjectLimits, baseLimits, calendarProblem='';
  const changedCalendar=()=>!same(calendar,originalCalendar);
  // LJ-R79-WAKE: suggest the regional route only for a new, geographically limited entry.
  let suggestWake=draft.creating && subject.layer==='TN', showKeywords=false;
  function suggestRegionalMode(){
    if (suggestWake && !fields.activationKeywords.value.trim()) {
      fields.wakeMode.value=fields.regionId.value && fields.regionId.value!=='@any' ? 'auto_regional' : 'keyword_or_bound';
    }
  }
  const region=spatial?null:regionControl(get('.lj-me-region'),ui,draft,isFolder,()=>{suggestRegionalMode();configure();updated();});
  if (subject.layer==='TN') {
    suggestRegionalMode();
    // LJ-R81-INLINE-CONDITIONS
    const expander=get('[data-set-conditions]'),panel=get('[data-rule-block=subject]');
    function showExpansion(){
      expander.textContent=panel.open?'收起条件 ▴':'展开条件 ▾';
      expander.setAttribute('aria-expanded',String(panel.open));
    }
    panel.addEventListener('toggle',showExpansion);
    expander.onclick=()=>{
      panel.open=!panel.open;
      showExpansion();
      if(!panel.open)return;
      const edge=scroller.getBoundingClientRect(),below=panel.querySelector('summary').getBoundingClientRect().bottom;
      const room=expander.getBoundingClientRect().top-edge.top-8;
      scroller.scrollTop+=Math.max(0,Math.min(room,below+64-edge.bottom));
    };
    get('[data-keyword-open]').onclick=()=>{
      showKeywords=true;
      warning();
      fields.activationKeywords.focus();
    };
    fields.activationKeywords.addEventListener('input',()=>{suggestWake=false;});
  }
  const types=spatial?null:venueTypeEditor(get('[data-venue-types]'),lib,subject.venueTypeIds);
  const venues=!spatial?venueEditor(get('[data-venue-editor]'),draft.sample.eventPreview,eventAreaNames,false,subject.layer==='TN',ui,subject.regionId):null;
  const inheritedScope=()=>({...(venues?.() || eventScope(draft.sample?.eventPreview)),venueTypeIds:types?.() || []});
  function venueSummary(){
    if (!venues) return;
    const scope=inheritedScope();
    const names=[...new Set([...typeNames(lib,scope.venueTypeIds),
      ...scope.venueScopes.map(r=>r.area?.at(-1)),...scope.placeNames].filter(Boolean))];
    get('[data-venue-summary]').textContent=names.length>3?names.slice(0,2).join('、')+' 等 '+names.length+' 项':names.join('、') || '选填，留空不限场所';
  }
  const eventEdits=()=>{
    const scope=venues?.();
    return {...eventControls?.changed(),...(scope && {scope})};
  };
  function checkEventDates(all=false) {
    const edited=eventControls?.apply();
    if(!eventControls || !changedCalendar())return;
    const verify=({calendar:dates,eventPreview})=>verifyCalendarMove({calendar:dates,eventPreview},calendar,calendar);
    verify(edited || draft.sample);
    if(all){
      const changes=eventControls.changed();
      for(const item of slices)verify(applyEventChanges(item.source,calendar,changes));
    }
  }
  function limits(kind,source,changes) {
    const panel=get('[data-rule-block="'+kind+'"]');
    if (!panel) return;
    const model=environmentConditionForm(source,subject.layer,calendar,{part:kind});
    const controls=conditionControls(panel.querySelector('.lj-me-fields'),model,changes,calendar,kind+'-');
    const read=()=>controls.apply() || source;
    const badges=()=>{
      const {conditions,calendar:own}=read();
      return limitBadges(conditions,kind==='base' && subject.layer==='EV'?{dayPart:own?.dayPart,timeWindows:own?.timeWindows}:own,calendar);
    };
    function update() {
      let html;
      try {html=badges();} catch {html='条件待补全';}
      panel.querySelector('[data-limits]').innerHTML=html || '不限';
      if(kind==='base' && !panel.open) panel.hidden=!html;
    }
    update();
    return {update,badges,read,changed:controls.changed,apply(){
      try {
        const edited=controls.apply();
        if(changedCalendar())verifyCalendarMove({conditions:(edited || source).conditions},calendar,calendar);
        return edited;
      }
      catch (error) {
        showSubject();
        showPage(kind==='base'?'base':'settings',false);
        panel.open=true;align(panel);
        throw error;
      }
    }};
  }
  function inheritedBadges() {
    const labels=[];
    if (!spatial) {
      labels.push(esc(fields.regionId.selectedOptions[0]?.text || '不限地域'));
      const scope=inheritedScope();
      const places=scope.venueScopes.map(row=>[...(row.area||[]),...(row.anchors||[])].join(' › ')).filter(Boolean);
      const space=[...typeNames(lib,scope.venueTypeIds),...(places.length?places:scope.placeNames)];
      if (space.length) labels.push('<span data-inherited-scope>'+esc(space.join('、'))+'</span>');
      if (fields.schedule?.value.trim()) labels.push(esc(fields.schedule.value.trim().replaceAll('\n','、')));
    }
    try {labels.push(subjectLimits.badges());} catch {labels.push('共同条件待补全');}
    const parts=labels.filter(Boolean);
    return parts.length?'<span>整条</span> '+parts.join(' '):'';
  }
  function regionReview() {
    if (spatial) return;
    const alert=get('[data-region-review]'), regionId=fields.regionId.value;
    if (isFolder()) {alert.hidden=true;return;}
    const match=title.value.trim();
    const others=regionId!==draft.regionId && Object.values(lib.fragments || {}).some(f=>{
      const cat=lib.categories[f.categoryId];
      return f.regionId===regionId && cat?.layer===subject.layer && environmentSubjectName(cat,f)===match;
    });
    alert.textContent=[others?'目标地区已有同名词条，保存后两条独立保留。':'',get('[data-date-basis]').hidden && calendarProblem].filter(Boolean).join(' ');
    alert.hidden=!alert.textContent;
  }
  function configure(selected) {
    if (!spatial && !fields.regionId.value && subjectLimits) {
      get('[data-date-basis]').hidden=true;
      calendarProblem='';regionReview();return;
    }
    const {choices,current}=draftCalendars(ui.engine.data,draft,fields.regionId?.value,region?.direct,selected || chosenCalendar?.realmId);
    const target=current.calendarSpec;
    const basis=get('[data-date-basis]'),effect=get('[data-basis-effect]');
    basis.hidden=choices.length<2;
    fields.calendarRealm.innerHTML=options(choices.map(c=>({value:c.realmId,label:c.label})),current.realmId);
    effect.classList.toggle('lj-me-review',Boolean(current.inactive));
    effect.textContent=current.elsewhere?'原历法仍在别处使用。可改选地区或当地历法。':
      current.inactive?'原历法已停用。保留原条件，或改选当前历法。':
      '月份、循环日、时段名和天象按所选历法判断。不限这些条件时，各地都可用。';
    calendarProblem='';
    const common={conditions:subject.subjectConditions || {},calendar:subject.subjectCalendar};
    let commonChanges=subjectLimits?.changed(),baseChanges=baseLimits?.changed(),eventChanges=eventControls?.changed();
    if (subjectLimits && !isFolder() && !same(calendar,target)) {
      let where='整条条件';
      try {
        const verify=fragment=>verifyCalendarMove(fragment,calendar,target);
        const move=(row,part,edits)=>moveDateFields(row,subject.layer,part,calendar,target,edits);
        const shared=move(common,'subject',commonChanges);
        verify(shared.read());
        commonChanges=shared.changes;
        where='活动设置';
        const event=eventControls && move(draft.sample,'event',eventChanges);
        if(event){
          eventChanges=event.changes;
          if(!draft.entry)verify(event.read());
        }
        const verifyPart=part=>verify(event?applyEventChanges(part,calendar,event.check):part);
        if(baseLimits){
          where='正文';
          const base=move(draft.entry.base,'base',baseChanges);
          verifyPart(base.read());
          baseChanges=base.changes;
        }
        const moves=slices.map((item,i)=>{
          where='第 '+(i+1)+' 片';
          const next=move(item.source,'slice',item.changes);
          verifyPart(next.read());
          return next.changes;
        });
        slices.forEach((item,i)=>{item.changes=moves[i];});
      } catch (error) {
        calendarProblem='历法冲突 · '+where+' · '+error.message.replace(/。+$/u,'')+'。仍按'+calendarName(calendar,chosenCalendar?.calendarBase)+'显示。';
        if(!basis.hidden){effect.classList.add('lj-me-review');effect.textContent=calendarProblem;}
        regionReview();
        return;
      }
    }
    if(!subjectLimits)originalCalendar=target;
    calendar=target;
    chosenCalendar=current;
    if (!spatial) {
      get('[data-world]').textContent=worldName(ui)+' · '+(choices.length>1?'多套历法':calendarName(calendar,current.calendarBase));
      regionReview();
    }
    subjectLimits=limits('subject',common,commonChanges);
    if (draft.entry?.base) baseLimits=limits('base',draft.entry.base,baseChanges);
    if (subject.layer==='TN') {
      warning=()=>{
        const scope=inheritedScope();
        const restricted=scope.placeNames.length || scope.venueScopes.length || scope.venueTypeIds.length;
        const mode=fields.wakeMode.value;
        fields.activationKeywords.placeholder=keywordHint('TN',mode);
        for (const option of form.querySelectorAll('[data-wake-mode]')) {
          option.setAttribute('aria-pressed',String(option.dataset.wakeMode===mode));
        }
        const hint=get('[data-wake-effect]');
        const automatic=mode==='auto_regional', words=fields.activationKeywords.value.trim();
        const compact=automatic && !words && !showKeywords;
        get('[data-me-keywords]').hidden=compact;
        get('[data-keyword-open]').hidden=!compact;
        get('[data-set-conditions]').hidden=!automatic;
        const message=automatic ? (!fields.regionId.value?'请先选定范围。':restricted?'指定场所符合条件时自动带出。':
          fields.regionId.value==='@any'?'不限地区，符合条件就会自动带出。':'在所选范围内符合条件就带出，无需提及。')
          : words?'提到下列词或在地点手挂后才会带出。':'只填标题不会激活。填入激活词，或到「地区」手挂。';
        hint.hidden=!message;
        if (hint.textContent!==message) hint.textContent=message;
      };
      warning();
    }
    if (subject.layer==='EV') {
      const model=environmentConditionForm(draft.sample,'EV',calendar,{part:'event'});
      model.fields=model.fields.filter(field=>field.id!=='placeNames');
      const eventFields=get('[data-event-fields]'), mode=get('[data-event-mode]');
      eventControls=conditionControls(eventFields,model,eventChanges,calendar);
      jumpSchedule.hidden=!fields.schedule;
      get('[data-event-heading]').textContent=fields.schedule?'会期':'活动设置';
      warning=()=>{
        const hint=get('[data-lead-warning]'), info=get('[data-lead-status]');
        mode.classList.remove('lj-me-review');
        try {
          if(changedCalendar())checkEventDates();
          mode.textContent=eventWakeSummary(draft,calendar,eventEdits(),types()).replace('提词／关联唤醒','独立激活词或手动挂接');
          if (!fields.leadDays || !fields.schedule) {hint.hidden=info.hidden=true;return;}
          const lead=Number(fields.leadDays.value);
          const bodies=[{source:draft.entry?.base || {},body:readBody(),edited:readBody()!==draft.baseVersion,on:baseEnabled()},
            ...slices.map(item=>({source:item.source,body:item.edit.body ?? item.source.body,on:activeFor(item),
              leadOnly:item.edit.leadOnly ?? item.source.eventPreview?.leadOnly,
              edited:item.edit.body!==undefined || item.source.body!==draft.versions.get(item.source.id)}))];
          const present=bodies.filter(row=>row.on && row.body?.trim());
          const scheduled=lead>0 && fields.schedule.value.trim();
          const dedicated=present.filter(part=>part.leadOnly);
          const labels=eventLeadSummary(present.map(({source,body,edited,leadOnly})=>({
            fragment:{calendar:{...source.calendar,start:true,leadDays:lead},eventPreview:{leadOnly}},record:edited,body,hasText:true
          })));
          info.textContent=scheduled?labels.join(' ／ '):lead>0 && !draft.sample?.eventPreview?.planning
            ? '保留预热 '+lead+' 天，填好会期后生效。':'';
          info.hidden=!info.textContent;
          hint.textContent=scheduled && !present.length?'预热期暂无可用正文':
            !lead && dedicated.length?'存在预热专用切片，尚未设置预热天数。':'';
          hint.hidden=!hint.textContent;
        } catch (error) {
          mode.classList.add('lj-me-review');
          mode.textContent=/^会期(请|超出)/u.test(error.message)?'请按'+calendarName(calendar,current.calendarBase)+'重填会期，或留空':'会期待核';
          hint.hidden=info.hidden=true;
        }
      };
      warning();
    }
    renderSlices();
  }
  configure();
  fields.calendarRealm.onchange=()=>{configure(fields.calendarRealm.value);updated();};
  if (!spatial) {
    get('[data-me-calendar]').onclick=async()=>{
      const before=ui.engine.data.materialLibrary;
      const saved=await openRealmCalendarEditor(ui,fields.regionId.value,region.direct,{name:title.value.trim(),target:isFolder()?'目录':'词条'});
      if (saved || before!==ui.engine.data.materialLibrary) {
        region.refreshGroups();
        configure();updated();
      }
    };
  }

  function transitionMinutes(piece) {
    if (subject.layer!=='TN') return 0;
    const value=fields.transitionMinutes.value==='' ? null : Number(fields.transitionMinutes.value);
    if (value===subject.transitionMinutes && piece.transitionMinutes!=null) return piece.transitionMinutes;
    return value ?? inheritedTransition(lib.categories,fields.parentId.value);
  }
  function reviewPiece(piece,common) {
    return materialConditionReview(common.conditions,piece.conditions,calendar,transitionMinutes(piece));
  }
  function updateReview() {
    if (!activeSlice) return;
    const {item,row}=activeSlice;
    const own=row.querySelector('[data-slice-own]'), effect=row.querySelector('[data-slice-effect]');
    let description='', conflict=false;
    activeSlice.problemField='';
    try {
      const common=subjectLimits.read();
      const piece=readSlice(item,subject.layer,calendar);
      const result=reviewPiece(piece,common);
      activeSlice.problemField=result.field;
      const {dates,labels}=sliceLabels(piece);
      const badges=dates.map(text=>conditionBadge(text,piece,calendar)).join('');
      const text=labels.map(label=>'<span class="lj-me-slice-label">'+esc(label)+'</span>').join('');
      own.innerHTML='<span>本片</span> '+(badges+text || '无附加条件');
      conflict=Boolean(result.reason);
      description=conflict?'⚠ '+(result.shortReason || result.reason):
        result.time && piece.conditions?.startTime && (transitionMinutes(piece) || common.conditions?.startTime)
          ? '生效时段 '+result.time : '';
    } catch {
      own.textContent='本片 · 条件待补全';
    }
    effect.textContent=description;
    effect.classList.toggle('is-conflict',conflict);
    const panel=row.querySelector('[data-slice-review]');
    panel.classList.toggle('is-short',panel.offsetHeight<=Math.min(126,pane.clientHeight*0.32));
  }
  function sliceLabels(piece) {
    const own=piece.calendar;
    const calendarRule=subject.layer==='EV' && own?.start && same(own.start,draft.sample.calendar?.start) && same(own.end,draft.sample.calendar?.end)
      ? {dayPart:own.dayPart,timeWindows:own.timeWindows} : own;
    const dates=fragmentConditionText(lib,{...piece,calendar:calendarRule,regionId:'@any',scopeNote:''},{asParts:true,calendarSpec:calendar})
      .filter(label=>!['不限地域','通用','不限时间和天气'].includes(label) && !label.startsWith('不限地区、'));
    const labels=[];
    if (piece.leadOnly ?? piece.eventPreview?.leadOnly) labels.push('仅预热期使用');
    if (spatial) {
      labels.push(piece.manualOnly?'仅手动挂接':'同类自动');
      if (piece.activationKeywords?.length) labels.push('场内触发词：'+piece.activationKeywords.join('、'));
    }
    const local=Object.hasOwn(piece,'localVenue') ? piece.localVenue : piece.eventPreview?.localScope && piece.eventPreview;
    if (local) labels.push('单独范围',...typeNames(lib,local.venueTypeIds || piece.venueTypeIds),
      ...(local.venueScopes || []).map(group=>group.area?.join(' › ')).filter(Boolean),...(local.placeNames || []));
    return {dates,labels};
  }
  function summary(item,common) {
    let piece,incomplete=false;
    try {
      piece=readSlice(item,subject.layer,calendar);
    } catch {
      piece={...item.source,...item.edit};
      incomplete=true;
    }
    const {dates,labels}=sliceLabels(piece);
    const conditions=[...dates,...labels];
    if (incomplete) conditions.unshift('条件待补全');
    if (spatial && piece.manualOnly && piece.scopeNote) conditions.push(piece.scopeNote);
    const name=labelFor(piece,subject);
    const time=piece.conditions?.startTime && piece.conditions.startTime+' 至 '+piece.conditions.endTime;
    const conflict=!incomplete && common && reviewPiece(piece,common).reason;
    return {name,chars:count(piece.body),piece,time,conditions,conflict};
  }
  function renderSlices() {
    get('[data-me-section=slices] [data-inherits]').innerHTML=inheritedBadges();
    get('[data-slices-count]').textContent=slices.length;
    const matches=sliceMatcher(search.value);
    let limits;
    try {limits=subjectLimits.read();} catch { /* The common fields can still be incomplete. */ }
    const all=slices.map((item,index)=>({item,index,...summary(item,limits)}));
    const common=all.length>1 && all[0].time && all.every(row=>row.time===all[0].time) ? all[0].time : '';
    const rows=all.filter(({name,conditions,index,item})=>!matches ||
      matches(name+' '+conditions.join(' ')+' '+materialNumber(lib,lib.fragments[item.id],'S'),index+1,lib.fragments[item.id]?.title || item.source.title));
    visible=rows.map(r=>r.item);
    get('[data-clear-search]').hidden=!search.value;
    get('[data-total]').textContent=(matches?rows.length+' / ':'')+slices.length+' 条';
    get('[data-common]').innerHTML=common?conditionBadge(common,all[0].piece,calendar):'';
    get('[data-bulk-tools]').hidden=!slices.length;
    for (const btn of tools.querySelectorAll('[data-bulk]')) {
      const on=btn.dataset.bulk==='on';
      btn.textContent=(matches?'匹配项':'全部')+(on?'启用':'停用');
      btn.disabled=blocked() || !visible.some(item=>activeFor(item)!==on);
    }
    list.innerHTML=rows.map(({item,index,name,chars,piece,conditions,conflict},i)=>{
      const labels=conditions.filter(label=>label!==common);
      if (!labels.length && !name && !common) labels.push('无附加条件');
      const badges=labels.map(label=>conditionBadge(label,piece,calendar)).join('');
      return `<div data-slice-item="${esc(item.id)}"${item===lastSlice?' class="is-current"':''}>
        <span class="lj-me-rowtext">
          <button type="button" data-slice-open><small>#${index+1}</small><strong data-slice-caption>${esc(name)}</strong></button>
          ${badges}${conflict?'<span class="lj-me-review" title="'+esc(conflict)+'">⚠ 条件冲突</span>':''}
        </span>
        <small>${chars}</small>
        <div>${toggle('slice','第'+(index+1)+'条切片',activeFor(item),blocked())}
          ${button('data-up aria-label="上移切片"'+(i?'':' disabled'),'↑')}${button('data-down aria-label="下移切片"'+(i<rows.length-1?'':' disabled'),'↓')}
          ${button('data-edit-slice aria-label="编辑切片"','编辑')}${button('data-slice-remove aria-label="删除切片"','删除')}</div>
      </div>`;
    }).join('') || (matches ? '<p>没有匹配的切片</p>' : '<p>尚未添加条件切片</p>');
  }
  function setSlice(item,on) {
    if (on===(item.source.active!==false)) delete item.edit.active;
    else item.edit.active=on;
  }
  tools.onclick=event=>{
    const bulk=event.target.closest('[data-bulk]');
    if (!bulk) return;
    for (const item of visible) setSlice(item,bulk.dataset.bulk==='on');
    updated();
    renderSlices();
  };
  get('[data-clear-search]').onclick=()=>{
    search.value='';
    renderSlices();
    search.focus();
  };
  function revealItem(item) {
    const row=list.children[visible.indexOf(item)];
    const target=row?.querySelector('[data-edit-slice]') || (search.value ? search : addButton);
    target.focus({preventScroll:true});
    const box=target.getBoundingClientRect(), outer=scroller.getBoundingClientRect();
    if (box.top<outer.top || box.bottom>outer.bottom) align(row || target);
  }
  function setResume(target) {
    resume=target;
    const tab=get('[data-jump=slices]');
    tab.toggleAttribute('data-resume-slice',Boolean(target));
    get('[data-slice-tab]').textContent=target?'回切片 #'+(slices.indexOf(target.item)+1):'条件切片';
    get('[data-slices-count]').hidden=Boolean(target);
  }
  function openSlice(item) {
    if (!item) return;
    setResume(null);
    if (!activeSlice) {
      showPage('slices',false);
      scrollTop=scroller.scrollTop;
    }
    else activeSlice.capture();
    if (!visible.includes(item)) {
      search.value='';
      renderSlices();
    }
    scroller.hidden=tabs.hidden=tools.hidden=true;
    sliceNav.hidden=pane.hidden=false;
    const leadDays=eventControls && fields.leadDays && Number(eventControls.changed().leadDays ?? item.source.calendar?.leadDays ?? fields.leadDays.value);
    activeSlice=sliceEntry(doc,item,draft,calendar,blocked(),inheritedScope(),slices.indexOf(item)+1,leadDays,lib,inheritedBadges(),ui,fields.regionId?.value);
    lastSlice=item;
    pane.replaceChildren(activeSlice.row);
    activeSlice.row.querySelector('[data-edit-subject]').onclick=()=>{
      const top=pane.scrollTop;
      const problem=activeSlice.problemField;
      showSubject();
      setResume({item,top});
      showPage('settings',false);
      const panel=get('[data-rule-block=subject]');
      panel.open=true;
      align(panel);
      const input=problem && panel.querySelector('[name="subject-'+problem+'"]');
      if (input) {
        const group=input.closest('fieldset') || input.closest('label');
        const rowTop=group.getBoundingClientRect().top-scroller.getBoundingClientRect().top;
        if (rowTop>scroller.clientHeight*0.65) scroller.scrollTop+=rowTop-scroller.clientHeight/3;
        input.focus({preventScroll:true});
        pulseCue(group);
      } else panel.querySelector('summary').focus({preventScroll:true});
    };
    updateReview();
    pane.scrollTop=0;
    const i=visible.indexOf(item);
    prev.disabled=i<=0;
    next.disabled=i>=visible.length-1;
    get('[data-slice-position]').textContent=(search.value?'#'+(slices.indexOf(item)+1)+' · 匹配 ':'')+(i+1)+' / '+visible.length;
    activeSlice.title.focus({preventScroll:true});
  }
  function showSubject(focusList=false) {
    if (!activeSlice) return;
    activeSlice.capture();
    activeSlice=null;
    pane.replaceChildren();
    sliceNav.hidden=pane.hidden=true;
    scroller.hidden=tabs.hidden=tools.hidden=false;
    if(calendarProblem) {
      configure(fields.calendarRealm.value);
      if(calendarProblem)renderSlices();
    }else renderSlices();
    scroller.scrollTop=scrollTop;
    if (focusList) revealItem(lastSlice);
  }
  get('[data-slice-return]').onclick=()=>showSubject(true);
  prev.onclick=()=>openSlice(visible[visible.indexOf(activeSlice.item)-1]);
  next.onclick=()=>openSlice(visible[visible.indexOf(activeSlice.item)+1]);
  search.oninput=()=>{renderSlices();scroller.scrollTop=0;};
  search.onkeydown=event=>{
    if (event.key==='Enter' && !event.isComposing) {
      event.preventDefault();
      openSlice(visible[0]);
    }
  };

  const snapshot=()=>JSON.stringify([enabled(),baseEnabled(),region?.mode,venues?.(),slices.map(item=>[item.id,item.edit,item.changes]),
    [...scroller.querySelectorAll('[name]')].map(el=>el.type==='checkbox' || el.type==='radio'?el.checked:el.value)]);
  let initial=snapshot();
  let dirty=false;
  function updated() {
    activeSlice?.capture();
    updateReview();
    updateControls();
    subjectLimits.update();
    baseLimits?.update();
    venueSummary();
    regionReview();
    warning?.();
    const now=initial!==snapshot();
    alert.textContent='';
    status.textContent=now?'● 有未保存修改 · Ctrl+S 保存':draft.creating?'尚未创建':'已保存';
    if (now && !dirty) pulseCue(status);
    status.classList.toggle('is-dirty',now);
    dirty=now;
  }
  updated();
  form.addEventListener('input',updated);
  form.addEventListener('change',event=>{
    if(calendarProblem && !activeSlice && event.target!==fields.calendarRealm && event.target.closest('[data-rule-block],[data-event-fields]'))
      configure(fields.calendarRealm.value);
    updated();
  });
  for (const option of form.querySelectorAll('[data-wake-mode]')) option.onclick=()=>{
    suggestWake=false;
    if (fields.wakeMode.value===option.dataset.wakeMode) return;
    fields.wakeMode.value=option.dataset.wakeMode;
    updated();
  };
  addButton.onclick=()=>{
    const item=newItem({title:'',body:'',conditions:{}});
    slices.push(item);
    visible.push(item);
    openSlice(item);
    updated();
  };
  list.onclick=event=>{
    const target=event.target.closest('button'), row=target?.closest('[data-slice-item]');
    if (!row) return;
    const i=Array.prototype.indexOf.call(list.children,row), item=visible[i];
    if (target.hasAttribute('data-edit-slice') || target.hasAttribute('data-slice-open')) return openSlice(item);
    const index=slices.indexOf(item);
    if (target.hasAttribute('data-me-switch')) {
      setSlice(item,!activeFor(item));
    } else if (target.hasAttribute('data-slice-remove')) {
      slices.splice(index,1);
      if (!slices.length) search.value='';
    } else {
      const neighbor=visible[i+(target.hasAttribute('data-up')?-1:1)];
      const other=slices.indexOf(neighbor);
      [slices[index],slices[other]]=[neighbor,item];
    }
    renderSlices();
    revealItem(slices.includes(item)?item:visible[Math.min(i,visible.length-1)]);
    updated();
  };
  function read() {
    activeSlice?.capture();
    if (calendarProblem && !isFolder()) {
      configure(fields.calendarRealm.value);
      if (calendarProblem) {showSubject();showPage('settings');(get('[data-date-basis]').hidden ? region : fields.calendarRealm)?.focus();throw Error(calendarProblem);}
    }
    const name=title.value.trim();
    if (!name) {showSubject();showPage('settings');title.focus(); throw Error('请填写名称');}
    const edit={...subject,name,kind:kind?.value || subject.kind,parentId:fields.parentId.value || null};
    if(!chosenCalendar?.inactive && chosenCalendar && !isFolder())edit.calendarRealmId=chosenCalendar.realmId;
    if (enabled()!==draft.enabled) edit.enabled=enabled();
    if (baseEnabled()!==draft.baseEnabled) edit.baseEnabled=baseEnabled();
    if (spatial) {
      try {edit.badgeText=badge();}
      catch (error) {showSubject();showPage('settings');fields.badgeText.focus();throw error;}
      if (fields.expansionTag) edit.expansionTag=fields.expansionTag.value.trim();
    } else {
      edit.semanticEmission=fields.semanticEmission.value;
      edit.regionId=fields.regionId.value;
      edit.inheritRegion=region.mode==='inherit';
      if (!edit.regionId) {
        showSubject();showPage('settings');region.focus();
        throw Error(region.mode==='direct'?'请至少选择一个地区或地点':'请选择地区组合');
      }
      if (region.direct) edit.directRegion=region.direct;
      if (fields.transitionMinutes) {
        const value=fields.transitionMinutes.value;
        edit.transitionMinutes=value===''?null:Number(value);
        if (fields.transitionMinutes.validity.badInput || value && (!Number.isInteger(edit.transitionMinutes) || edit.transitionMinutes<0)) {
          showSubject();showPage('settings');fields.transitionMinutes.focus();throw Error('时段衔接请填 0 或正整数分钟，留空继承上级');
        }
      }
      if (fields.wakeMode) edit.wakeMode=fields.wakeMode.value;
      if (edit.kind==='folder') {
        if (slices.length || readBody().trim()) throw Error('目录不存正文或切片，请切回独立词条');
        return {edit};
      }
    }
    edit.headingMode=fields.headingMode.value;
    edit.displayTitle=edit.headingMode!=='formal' && edit.headingMode!==subject.headingMode ? '' : fields.displayTitle.value.trim();
    edit.activationKeywords=lines(fields.activationKeywords.value);
    if(types) edit.venueTypeIds=types();
    const common=subjectLimits.apply();
    if (common) {
      edit.subjectConditions=common.conditions;
      edit.subjectCalendar=common.calendar || {};
    }
    const baseRules=baseLimits?.apply();
    if (baseRules) edit.baseRules=baseRules;
    edit.body=readBody();
    edit.slices=slices.map(item=>{
      try {
        const piece=readSlice(item,subject.layer,calendar);
        if(changedCalendar())verifyCalendarMove(subject.layer==='EV'?{conditions:piece.conditions}:piece,calendar,calendar);
        if (piece.localVenue) validateVenue(piece.localVenue,true);
        if (!piece.id) {
          piece.id=item.id;
          piece.sliceLabel=piece.sliceLabel || '';
          piece.title=piece.sliceLabel || '依条件显示';
        }
        return piece;
      } catch (error) {
        if (activeSlice?.item!==item) openSlice(item);
        else activeSlice.title.focus();
        throw error;
      }
    });
    try {checkEventDates(true);}
    catch (error) {
      showSubject();showPage('schedule');
      if (Boolean(fields.eventStart.value)!==Boolean(fields.eventEnd.value)) {
        get('[data-rule-block=references]').open=true;
        (fields.eventStart.value?fields.eventEnd:fields.eventStart).focus();
      }
      throw error;
    }
    if (venues?.()) {
      try {validateVenue(venues());}
      catch (error) {
        showSubject();showPage('settings',false);
        const panel=get('[data-rule-block=venues]');
        panel.open=true;align(panel);
        (panel.querySelector('[name=venueArea]') || fields.placeNames).focus();
        throw error;
      }
    }
    return {edit,eventChanges:eventEdits()};
  }
  function validateVenue({venueScopes,placeNames,venueTypeIds},local=false) {
    if (local && !venueScopes.length && !placeNames.length && !venueTypeIds?.length) throw Error('请填写本片的影响范围、场馆名或场所类别');
    if (venueScopes.some(row=>row.names.length && !row.area.length)) throw Error('当地识别别名需要填写所在地区');
  }
  function keydown(event) {
    if (event.isComposing || !form.isConnected || doc.querySelector('dialog[open]')) return;
    const save=(event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='s';
    if (!save && event.key!=='Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (save) void actions.save();
    else if (event.target.closest?.('.lj-region-picker')?.querySelector('[data-region-expand][aria-expanded=true]'))
      event.target.closest('.lj-region-picker').querySelector('[data-region-expand]').click();
    else if (event.target.closest?.('[data-venue-search]')) event.target.closest('[data-venue-search]').querySelector('[data-close-search]').click();
    else if (activeSlice) showSubject(true);
    else if (event.target===search && search.value) {search.value='';renderSlices();}
    else void actions.back();
  }
  get('[data-me-back]').onclick=actions.back;
  get('[data-me-discard]').onclick=actions.discard;
  get('[data-me-save]').onclick=actions.finish;
  const restore=get('[data-restore-all]');
  if (restore) restore.onclick=actions.restore;
  form.onsubmit=event=>{event.preventDefault();void actions.save();};
  doc.addEventListener('keydown',keydown,true);
  const view=opts.view;
  const first=opts.addSlice || opts.focusSlice?'slices':opts.focusBase?'base':opts.tab || 'settings';
  showPage(!spatial && isFolder()?'settings':view?.page || first,!view);
  if (view) {
    for(const id of view.openLimits || []) {
      const panel=get('[data-rule-block="'+id+'"]');
      if (panel && !panel.hidden) panel.open=true;
    }
    lastSlice=slices.find(item=>item.id===view.lastId);
    if (view.resumeTop!=null && lastSlice) setResume({item:lastSlice,top:view.resumeTop});
    if (view.activeId) {
      const previous=new Set(view.matchIds);
      visible=slices.filter(item=>previous.has(item.id));
      openSlice(slices.find(item=>item.id===view.activeId));
    }
    else if (lastSlice) renderSlices();
    scrollTop=view.scrollTop;
    const target=[...form.querySelectorAll('[name]')].filter(el=>el.name===view.name)[view.index];
    if (target) {
      target.focus({preventScroll:true});
      if (view.start!=null) target.setSelectionRange(view.start,view.end);
      target.scrollTop=view.fieldTop;
    }
    if (view.compare) {
      const compare=(activeSlice?.row || scroller).querySelector('[data-compare]');
      if (compare) compare.open=true;
    }
    scroller.scrollTop=view.positions[page] || 0;
    pane.scrollTop=view.paneTop;
  } else if (opts.addSlice) addButton.click();
  else if (opts.focusSlice) openSlice(slices.find(item=>item.id===opts.focusSlice));
  function remember() {
    const current=doc.activeElement;
    const index=[...form.querySelectorAll('[name]')].filter(el=>el.name===current?.name).indexOf(current);
    return {page,positions:{...positions,[page]:activeSlice?scrollTop:scroller.scrollTop},scrollTop,paneTop:pane.scrollTop,
      query:search.value,lastId:lastSlice?.id,resumeTop:resume?.top,activeId:activeSlice?.item.id,matchIds:visible.map(item=>item.id),name:current?.name,index,
      start:current?.selectionStart,end:current?.selectionEnd,fieldTop:current?.scrollTop,
      openLimits:[...scroller.querySelectorAll('[data-rule-block][open]')].map(panel=>panel.dataset.ruleBlock),
      compare:Boolean((activeSlice?.row || scroller).querySelector('[data-compare][open]'))};
  }
  return {
    dirty:()=>dirty,read,remember,focusId:()=>lastSlice?.id,
    saved:()=>{initial=snapshot();updated();},
    busy:value=>{form.inert=value;},
    error:message=>{alert.textContent=message;status.textContent='';},
    remove:()=>{region?.destroy();doc.removeEventListener('keydown',keydown,true);form.remove();},
  };
}

// LJ-R62-MATERIAL-EDITOR: one draft and one transaction for the entire subject across all four channels.
export function createInlineMaterialEditor(ui,isUserCategory) {
  let active=null, busy=false, request=0;
  function close() {
    active?.form.remove();
    active=null;
    request++;
  }
  async function commit(redirect,restore=false,stay=false) {
    if (!active || busy) return false;
    const {form,draft,node,opts,host,savedId}=active;
    busy=true;
    let id,categoryId,edit,view;
    try {
      if (restore) {
        id=await opts.onRestore(node);
        if (!id) return false;
      } else if (!form.dirty() && savedId) {
        if (stay) return true;
        id=savedId;
      } else {
        const input=form.read();
        edit=input.edit;
        if (stay) view=form.remember();
        form.busy(true);
        if (draft.spatial) {
          const saved=await ui.bridge.session.runtime.saveSpatialSubject(edit,draft.original);
          id=materialCategoryNodeId(saved.id);
          categoryId=saved.id;
        } else {
          id=await saveEnvironmentDraft(ui,draft,edit,input.eventChanges);
          categoryId=draft.category.id;
        }
      }
      if (stay) {
        active.savedId=id;
        form.saved();
        await ui.refresh();
        let updated=await opts.onSaved?.(id,form.focusId());
        if (!updated && ui.engine.data.materialLibrary.categories[categoryId]) {
          const hit=row=>row && materialPackageId(row.id)===id;
          const entry=!draft.spatial && edit.kind!=='folder' &&
            buildEnvironmentSubjects(ui.engine.data,{includeDrafts:true}).find(s=>hit(s.base) || s.slices.some(p=>hit(p.fragment)));
          updated={categoryId,layer:node.layer,regionId:edit.regionId,environmentSubject:entry || undefined,name:edit.name};
        }
        if (updated) {
          const current=await readMaterialDraft(ui,updated,false,isUserCategory(updated.categoryId));
          const next={...opts,creating:false,addSlice:false,focusSlice:null,focusBase:false,view,
            blockedBy:Object.hasOwn(updated,'blockedBy')?updated.blockedBy:opts.blockedBy,
            canRestore:!isUserCategory(updated.categoryId)};
          form.remove();
          mount(host,updated,current,next,id);
        }
        ui.notify?.('已保存');
        return true;
      }
      close();
    } catch (error) {
      form.error(error.message);
      return false;
    } finally {
      busy=false;
      form.busy(false);
    }
    if (!restore) await ui.refresh();
    if (redirect) await opts.onClose?.(id,form.focusId());
    ui.notify?.(restore?'已恢复原厂':'已保存');
    return true;
  }
  async function leave(redirect=false,discard=false) {
    if (busy) return false;
    if (!active) {request++;return true;}
    const {form,opts,savedId}=active;
    if (form.dirty() && !discard) {
      const result=await confirmTextDraftExit(ui);
      if (result==='save') return commit(redirect);
      if (result!=='discard') return false;
    }
    close();
    if (redirect) await opts.onClose?.(savedId,form.focusId());
    return true;
  }
  const save=()=>commit(true);
  function mount(host,node,draft,opts,savedId) {
    const form=attachForm(host,ui,node,draft,opts,{save:()=>commit(false,false,true),finish:save,
      back:()=>leave(true),discard:()=>leave(true,true),restore:()=>commit(true,true)});
    active={host,node,opts,draft,form,savedId};
  }
  async function open(host,node,opts={}) {
    if (!host || !node || interfaceMode(ui)==='simple' || active && !await leave()) return false;
    const ticket=++request;
    const draft=await readMaterialDraft(ui,node,Boolean(opts.creating),isUserCategory(node.categoryId));
    if (ticket!==request) return false;
    const doc=host.ownerDocument;
    if (!doc.getElementById('lj-material-editor-style')) {
      const link=doc.createElement('link');
      link.id='lj-material-editor-style';
      link.rel='stylesheet';
      link.href=new URL('./material-editor.css',import.meta.url).href;
      doc.head.append(link);
    }
    mount(host,node,draft,opts);
    return true;
  }
  return {open,leave:()=>leave(),isOpen:()=>Boolean(active),isDirty:()=>Boolean(active?.form.dirty()),save};
}
