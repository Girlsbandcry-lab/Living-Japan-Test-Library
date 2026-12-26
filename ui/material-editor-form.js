import {mountPriorityWords,mountSliceWords} from './material-word-controls.js';
import {presentChoiceSheet} from './material-choice-sheet.js';
import {bindHeightSession} from './textarea-heights.js';
import {pointNext,showChange,writerActions} from './guide-feedback.js';
import {bringIntoEditor,markConditionPair,mountConditionShelf,sceneWordHint} from './material-condition-fields.js';
import {esc} from './dom.js';
import {confirmEditorExit,draftMarker} from './material-draft.js';
import {jumpLabel} from './jump-label.js';
import {materialNumber,nextPersonalNumber} from '../src/material-numbers.js';
import {bindSpatialBadgeField} from './place-type-icon.js';
import {openRealmCalendarEditor} from './realm-calendar-editor.js';
import {environmentConditionForm,fragmentConditionText,readEventLead} from './environment-condition-editor.js';
import {applyEventChanges, copyLocalEnvironmentDraft, eventWakeSummary, lines, draftCalendars, readMaterialDraft, same, saveEnvironmentDraft, valuesOf, wakeOptions} from './material-editor-data.js';
import {regionGroups,regionSelection,directRegion,regionMemberIncludesChildren,rememberRegionMember} from '../src/region-groups.js';
import {directoryBranch,folderScope,folderLead} from '../src/environment-directory.js';
import {ownRegionSource,scopeCounts} from './material-detail.js';
import {isEnvironmentDirectory} from '../src/material-subject-targets.js';
import {memberList,mountRegionMemberPicker,paintMemberPaths} from './region-member-picker.js';
import {categoryPath,isManualSlice,materialCategoryNodeId,materialPackageId,materialPromptHeading} from '../src/material-library.js';
import {MATERIAL_LAYER_LABELS} from '../src/material-catalog.js';
import {canonicalPlaceTypeNode} from '../src/place-taxonomy-v3.js';
import {inheritedTagSource, isLivingBeltType, spatialDefaultExpansionTag, spatialMaterialCategory} from '../src/spatial-place-types.js';
import {activeConditionRow,activeConditions,calendarWeekChoices} from '../src/material-conditions.js';
import {materialConditionReview} from '../src/material-condition-overlap.js';
import {environmentSubjectName,buildEnvironmentSubjects} from '../src/environment-material-subjects.js';
import {interfaceMode} from '../src/ui-preferences.js';
import {materialBodyName,sliceMatcher,sliceClockSummary,eventLeadSummary,eventAreaNames,eventReferenceMatches} from './material-overview.js';
import {sliceShortName,conditionBadge,weatherBadge} from './material-labels.js';
import {eventScope,venueEditor} from './material-event-scope.js';
import {isEventAreaRule} from '../src/event-venues.js';
import {calendarChoiceName,inheritedTransition,limitBadges,limitLabels,typeNames,venueTypeEditor,verifyCalendarMove,worldName} from './material-editor-settings.js';

const options=(rows,selected)=>rows.map(({value,label})=>`<option value="${esc(value)}"${value===selected?' selected':''}>${esc(label)}</option>`).join('');
const button=(attr,label)=>`<button type="button" ${attr}>${esc(label)}</button>`;
const input=(id,label,value='',extra='')=>`<label>${label}<input name="${id}" value="${esc(value)}" autocomplete="off" ${extra}></label>`;
const select=(id,label,items,value,extra='')=>`<label>${label}<select name="${id}" ${extra}>${options(items,value)}</select></label>`;
const area=(id,label,extra='')=>`<label>${label}<textarea name="${id}" rows="2" ${extra}></textarea></label>`;
const headings=[{value:'formal',label:'展示全名'},{value:'category',label:'按分类名合并'},{value:'none',label:'隐藏标题'}];
const displayHeadings=headings.map(h=>h.value==='category'?{...h,label:'按分类名显示'}:h);
const count=text=>Array.from(String(text || '').trim()).length+'字';
const mainSwitch=enabled=>`<button type="button" class="lj-switch lj-paper-switch${enabled?' on':''}" data-me-switch="main" role="switch" aria-checked="${enabled}"></button>`;
const pieceAction=(enabled,blocked)=>blocked?(enabled?'原为启用':'已暂停'):enabled?'暂停':'启用';
function pieceSwitch(key,label,enabled,blocked=false) {
  return `<button type="button" class="lj-me-piece" data-me-switch="${key}" role="switch" aria-checked="${enabled}" aria-label="${label}，暂停或启用"${blocked?' disabled':''}>${pieceAction(enabled,blocked)}</button>`;
}
function invert(control) {
  control.ariaChecked=String(control.ariaChecked!=='true');
  if (control.dataset.meSwitch==='main') control.classList.toggle('on',control.ariaChecked==='true');
}
function labelFor(piece,subject,lib) {
  if (Object.hasOwn(piece,'sliceLabel')) return sliceShortName(piece.title,piece);
  if (subject.layer==='EV' && piece.title===subject.name) return '';
  return sliceShortName(piece.title,subject.layer==='TN' && lib.fragments[piece.id] || piece);
}
const activeFor=item=>item.edit.active ?? item.source.active ?? true;

// LJ-R77-AUTHOR-GUIDE: 提示当前带出方式需要什么，不改变已有保存条件。
function keywordHint(layer,wakeMode) {
  if(layer==='TN' && wakeMode==='auto_regional') return '自动带出可留空。另按词带出时填，如初夏阵雨';
  const example={TN:'初夏阵雨',EV:'河畔灯会',IN:'家庭餐厅',EX:'河畔步道'}[layer];
  const other=layer==='TN'?'':layer==='EV'?'。按场所或手挂带出时可留空':'。同类补充或手挂时可留空';
  return '按词带出时必填，如'+example+other;
}

export function parentChoices(lib,draft) {
  const {subject,spatial}=draft;
  const rows=Object.values(lib.categories), parents=new Set(rows.map(row=>row.parentId));
  const movesCategory=!draft.independent;
  const choices=[{value:'',label:'不设上级（'+MATERIAL_LAYER_LABELS[subject.layer]+'顶层）'}];
  const counts=new Map();
  for (const row of rows) {
    if (row.layer!==subject.layer || (row.nodeRole==='material_tag')!==(subject.nodeRole==='material_tag')) continue;
    const folder=spatial ? row.nodeRole==='place_type' || row.spatialKind==='folder' || parents.has(row.id) || row.id===subject.parentId : isEnvironmentDirectory(lib,row.id);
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

function parentPicker(form,field,moveTo){
  const doc=form.ownerDocument;
  const trigger=form.querySelector('[data-parent-open]');
  function sync(){
    trigger.textContent=field.selectedOptions[0]?.textContent || '未选择';
    trigger.disabled=field.disabled;
  }
  function open(){
    const dialog=doc.createElement('dialog');
    dialog.className='lj-me-choice-sheet';
    dialog.setAttribute('aria-label','选择上级目录');
    dialog.innerHTML='<header><strong>上级目录</strong><button type="button" data-close-parent>收起 ×</button></header>'+
      '<input type="search" autofocus autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="搜索上级目录" placeholder="搜目录名称或路径" autocomplete="off"><div></div>';
    const input=dialog.querySelector('input'), choices=dialog.lastElementChild;
    const rows=Array.from(field.options);
    function list(){
      const tokens=input.value.toLocaleLowerCase().trim().split(/\s+/);
      choices.innerHTML=rows.filter(opt=>tokens.every(t=>opt.text.toLocaleLowerCase().includes(t))).map(opt=>{
        const parts=opt.text.split(' › '), name=parts.pop();
        return '<button type="button" data-parent-choice="'+esc(opt.value)+'" aria-pressed="'+opt.selected+'"><span>'+esc(name)+'</span>'+
          (parts.length?'<small>'+esc(parts.join(' › '))+'</small>':'')+'</button>';
      }).join('') || '<p>没有找到目录</p>';
      choices.scrollTop=0;
    }
    input.addEventListener('input',list);
    input.addEventListener('keydown',e=>{
      if(e.key==='Enter' && !e.isComposing){e.preventDefault();choices.querySelector('button')?.click();}
    });
    dialog.addEventListener('click',e=>{
      const button=e.target.closest('button');
      if(!button)return;
      if(button.hasAttribute('data-parent-choice') && field.value!==button.dataset.parentChoice)moveTo(button.dataset.parentChoice);
      dialog.close();
    });
    dialog.addEventListener('close',()=>{dialog.remove();trigger.focus({preventScroll:true});},{once:true});
    form.append(dialog);
    list();
    presentChoiceSheet(dialog);
    choices.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  }
  trigger.addEventListener('click',open);
  field.addEventListener('change',sync);
  sync();
}

function parentField(lib,draft) {
  const {subject,sharedDirectory,regions,originalParent,category}=draft;
  const label=sharedDirectory?'共用目录「'+esc(category.name)+'」的上级目录':'上级目录';
  const field=`<label>${label}<button type="button" data-parent-open aria-haspopup="dialog"></button><select name="parentId" hidden>${options(parentChoices(lib,draft),subject.parentId || '')}</select></label>`;
  if (draft.creating || draft.spatial) return field;
  const canRestore=originalParent!==undefined && originalParent!==subject.parentId;
  const affected=sharedDirectory && regions.map(row=>row.label).join('、');
  const impact=affected ? '会一起移动的地区 · '+esc(affected) : '';
  return `<div class="lj-me-parent${impact || canRestore?' lj-me-wide':''}">${field}
    ${button('data-cancel-move hidden','取消移动')}
    ${canRestore?button('data-restore-parent','恢复原上级'):''}
    ${impact?'<small data-move-impact>'+impact+'</small>':''}
  </div>`;
}

function leadField(id,value) {
  const choices=[['','沿用上级'],[0,'不预热'],[3,'3 天'],[7,'7 天'],[15,'15 天']];
  return `<details class="lj-me-wide lj-lead-days" data-lead-field="${id}">
    <summary><span>节前预热</span><span data-lead-value aria-live="polite"></span></summary>
    <div role="group" aria-label="常用预热天数">
      ${choices.map(([days,name])=>button('data-lead-days="'+days+'"',name)).join('')}
      <button type="button" data-lead-custom>自填</button>
      <label hidden><input name="${id}" value="${esc(value ?? '')}" type="number" inputmode="numeric" min="0" max="15" step="1" placeholder="天数" aria-label="节前预热天数（0～15）">天</label>
    </div>
  </details>`;
}

function bindLeadChoice(lead,source) {
  if (!lead) return;
  const row=lead.closest('[data-lead-field]'), value=row.querySelector('[data-lead-value]');
  const buttons=[...row.querySelectorAll('[data-lead-days]')];
  const custom=row.querySelector('[data-lead-custom]');
  function setCustom(active) {
    custom.hidden=active;
    lead.closest('label').hidden=!active;
  }
  setCustom(!buttons.some(b=>b.dataset.leadDays===lead.value));
  custom.onclick=()=>{
    setCustom(true);
    lead.focus();
    lead.select();
  };
  const format=days=>days===0?'不预热':days+' 天';
  const sync=()=>{
    const {days,name,parent}=source(), own=lead.value!=='';
    const inherited=name?'沿用「'+name+'」':parent?'沿用上级':'未设置';
    const label=lead.validity.badInput || !lead.validity.valid ? '请填 0 至 15 的整数' :
      own?format(Number(lead.value)):inherited+' · '+format(days);
    if (value.textContent!==label) value.textContent=label;
    value.classList.toggle('is-inherited',!own);
    buttons[0].textContent=parent?'沿用上级':'留空';
    buttons[0].title=inherited+' · '+format(days);
    for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.leadDays===lead.value && !lead.validity.badInput));
  };
  for(const b of buttons)b.onclick=()=>{
    setCustom(false);
    lead.value=b.dataset.leadDays;
    for(const type of ['input','change'])lead.dispatchEvent(new Event(type,{bubbles:true}));
    showChange(value);
  };
  lead.oninput=sync;
  sync();
  return sync;
}

// LJ-PILOT-MAT · 由每套历法实际生成的字段决定可加项，保留模型中未编辑的值。
function conditionControls(host,model,changes={},spec,prefix='',memory,extras=[]) {
  const rows=model.fields, values={...valuesOf(rows),...changes};
  const weekdays=calendarWeekChoices().map(([value,label])=>({value:String(value),label}));
  const months=Array.from({length:12},(_,i)=>({value:String(i+1),label:(i+1)+'月'}));
  host.innerHTML=rows.map(field=>{
    const {id,multiple,pillToggle,half,type,placeholder}=field;
    const symbol=/^(schedule|sliceDates|months|seasons|startDate|daysOfMonth|weekdays)$/.test(id)?'📅 ': /^(startTime|timePreset|solarFrom|periodIds)$/.test(id)?'⏱ ':'';
    const paired=['startTime','endTime','eventStart','eventEnd','endDate'].includes(id);
    const label=id==='daylightProfile'?'仅在下列日照下匹配':symbol+(paired?field.label.split('（')[0]:field.label), key=prefix+id;
    const value=values[id], attrs=type==='time'?'':`placeholder="${esc((id==='sliceDates'?'例：':'')+(placeholder || '可留空'))}"`;
    if (pillToggle || multiple) {
      const items=pillToggle==='months'?months:pillToggle==='weekdays'?weekdays:field.options;
      const active=new Set(Array.isArray(value) ? value.map(String) : String(value || '').split(/[,，、\s]+/u));
      return `<fieldset data-checks="${key}"><legend>${esc(label)}</legend>
        <div>${items.map(item=>`<label><input type="checkbox" name="${key}" value="${esc(item.value)}"${active.has(item.value)?' checked':''}>${['weatherTypes','eventWeather'].includes(id)?weatherBadge(item.value,item.label,spec):'<span>'+esc(item.label)+'</span>'}</label>`).join('')}</div></fieldset>`;
    }
    if(id==='sliceDates')return `<div class="lj-me-wide">
      <div class="lj-me-venue-tools"><label for="ljSliceDates">${esc(label)}</label>${button('data-clear-slice-dates aria-label="清空限定日期"','清空')}</div>
      <textarea id="ljSliceDates" name="${key}" rows="${Math.max(2,Math.min(4,value.split('\n').length))}" ${attrs}></textarea></div>`;
    if(id==='leadDays')return leadField(id,value);
    const control=field.options ? select(key,label,field.options,value) :
      field.multiline ? area(key,label,attrs) : input(key,label,value,attrs+(type?' type="'+type+'"':''));
    return half ? control : `<div class="lj-me-wide">${control}</div>`;
  }).join('');
  for (const area of host.querySelectorAll('textarea')) area.value=values[area.name.slice(prefix.length)] || '';
  const field=id=>host.querySelector('[name="'+prefix+id+'"]');
  const group=(id,label,keys=[id],defaults={})=>({
    id,label,defaults,
    nodes:keys.map(key=>{
      const input=field(key);
      if (!input) return;
      const owner=input.closest('.lj-me-fields');
      let node=input;
      while (node.parentElement!==owner) node=node.parentElement;
      return node;
    })
  });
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
  const pairs=[['startDate','endDate'],['startTime','endTime'],['solarFrom','solarTo'],['eventStart','eventEnd']]
    .map(([a,b])=>[field(a),field(b)]).filter(([a,b])=>a&&b);
  for (const input of pairs.flat()){
    const label=input.closest('label');
    const heading=host.ownerDocument.createElement('span');
    heading.append(label.firstChild);
    label.prepend(heading);
  }
  function markPairs(notify=true) {
    for (const [from,to] of pairs) markConditionPair(from,to,notify);
  }
  host.oninput=()=>markPairs();
  host.onchange=event=>{
    const id=event.target.name.slice(prefix.length);
    if (['timePreset','startTime','endTime'].includes(id)) {
      const updated=model.onFieldChange(id,read());
      for (const [name,value] of Object.entries(updated)) field(name).value=value;
    }
    markPairs();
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
  let describeReferences;
  if (field('eventStart')) {
    const panel=host.ownerDocument.createElement('details');
    panel.className='lj-me-wide';
    panel.dataset.ruleBlock='references';
    const weatherGroup=host.querySelector('[data-checks=eventWeather]');
    panel.innerHTML='<summary>举办时段'+(weatherGroup?'与天气':'')+' · 仅供参考<span data-reference-summary></span></summary><div class="lj-me-fields"></div>';
    panel.lastElementChild.append(field('eventStart').closest('label'),field('eventEnd').closest('label'));
    if(weatherGroup)panel.lastElementChild.append(weatherGroup);
    host.append(panel);
    describeReferences=conditions=>{
      const startTime=field('eventStart').value,endTime=field('eventEnd').value;
      const weather=[...panel.querySelectorAll('input:checked')];
      const match=eventReferenceMatches({startTime,endTime,weatherTypes:weather.map(e=>e.value)},conditions);
      const summary=match.time && match.weather?'与生效限制相同':[
        match.time?'时段同生效限制':[startTime,endTime].filter(Boolean).join('–'),
        ...(match.weather?['天气同生效限制']:weather.map(e=>e.closest('label').textContent.trim()))
      ].filter(Boolean).join(' · ');
      panel.querySelector('[data-reference-summary]').textContent=summary || '选填';
    };
    mountConditionShelf(panel.lastElementChild,[
      group('eventStart','参考时刻',['eventStart','eventEnd']),group('eventWeather','参考天气')
    ],memory);
    mountConditionShelf(host,[
      group('schedule','会期'),
      group('planningWeekdays',spec?.weekMode==='custom_cycle'?'到场循环日':'到场星期')
    ],memory);
    const schedule=host.querySelector('[data-condition=schedule]');
    if (schedule) {
      host.prepend(schedule);
      const lead=host.querySelector('[data-lead-field]');
      if (lead) schedule.after(lead);
    }
    host.append(panel);
  } else {
    mountConditionShelf(host,[
      group('seasons','季节'),group('months','月份'),group('daysOfMonth','每月几日'),
      group('monthParts','上中下旬'),group('startDate','起止月日',['startDate','endDate']),
      group('sliceDates','限定日期'),group('periodIds','作品时段'),
      group('weekdays',spec?.weekMode==='custom_cycle'?'循环日':'星期'),
      group('daylightProfile','日照限制'),
      group('dayPart','昼夜'),
      group('timePreset','时刻',['timePreset','startTime','endTime'],{[prefix+'timePreset']:'none'}),
      group('solarFrom','日照时段',['solarFrom','solarTo']),group('weatherTypes','天气'),...extras
    ],memory);
  }
  markPairs(false);
  const initial=read();
  function changed() {
    const values=read();
    // Preserve explicit clears when switching to a calendar without those fields.
    return {...changes,...Object.fromEntries(Object.entries(values).filter(([id,v])=>!same(initial[id],v) || Object.hasOwn(changes,id)))};
  }
  return {changed,describeReferences,apply(){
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

function sliceEntry(doc,item,{spatial,subject,versions},spec,blocked,inherited,index,lead,lib,inheritedBadges,ui,regionId) {
  const piece={...item.source,...item.edit};
  const originalLabel=labelFor(item.source,subject,lib);
  const label=item.edit.sliceLabel ?? originalLabel;
  const local=Object.hasOwn(item.edit,'localVenue')?item.edit.localVenue:
    piece.eventPreview?.localScope ? {...eventScope(piece.eventPreview),venueTypeIds:piece.venueTypeIds || []} : null;
  const leadOnly=piece.leadOnly ?? piece.eventPreview?.leadOnly;
  const needsLead=!lead?.days || !lead.dated || lead.issue;
  const action=`<span class="lj-me-toggle-line"><span data-active-label></span>${pieceSwitch('active','本片',activeFor(item),blocked)}</span>`;
  const row=doc.createElement('section');
  row.dataset.sliceRow=item.id;
  row.innerHTML=`<h3 tabindex="-1"><span data-slice-caption>${esc(label || '切片 #'+index)}</span>
      <span class="lj-me-count" data-chars></span>${button('data-name-add','＋短名')}${button('data-restore-body','恢复本段原文')}${spatial?'':action}
    </h3>
    <div data-slice-review>
      <div class="lj-me-compare"><div data-inherits>${inheritedBadges || '整条不限'}</div>${button('data-edit-subject','← 改整条')}</div>
      <div data-slice-own></div>
      <div data-slice-effect aria-live="polite"></div>
    </div>
    <div class="lj-me-fields">
      ${spatial?`<div class="lj-me-wide lj-me-toggle-line">${sliceMode(isManualSlice(piece))}${action}</div>`:''}
      ${spatial?`<div class="lj-me-wide lj-me-mode-info"><span data-mode-hint></span><span>手挂 ${ui.reader?.boundPlacesForCategory?.(item.id)?.length || 0} 处</span>${button('data-note-add','＋挂接备注')}</div>
      <label class="lj-me-wide" data-scope-note>挂接备注（选填）<input name="scopeNote" autocomplete="off" placeholder="可留空，如仅挂在有露台的店" value="${esc(piece.scopeNote || '')}"></label>`:''}
      <label class="lj-me-wide">切片短名（可留空）<input data-slice-title name="sliceTitle" autocomplete="off" placeholder="留空按条件显示，如周末夜间" value="${esc(label)}"></label>
      ${spatial?'<div class="lj-me-wide" data-scene-words>'+area('sliceKeywords','场内触发词（每行一个）','placeholder="例：洗手间&#10;厕所"')+'<small>留空不要求提词。多个词只需提到一个，已填条件仍有效。</small></div>':''}
      ${subject.layer==='EV'?`<label class="lj-me-wide lj-me-scope" ${!lead && !leadOnly?'hidden':''}><input type="checkbox" name="leadOnly" ${leadOnly?'checked':''}>仅预热期使用，正式举办时不带出</label>
      <small data-lead-unset class="lj-me-wide" hidden>${!lead?'当前历法无会期，无法预热。可取消此限制。':
        lead.issue?esc(lead.issue)+button('data-edit-event="'+lead.field+'"',lead.field==='schedule'?'改会期':'改预热天数'):
        !lead.days?(lead.dated?'还没设预热天数，本片暂不带出。':'还缺会期和预热天数，本片暂不带出。')+button('data-edit-event="leadDays"','去设预热天数'):
        !lead.dated?'还没填会期，本片暂不带出。'+button('data-edit-event="schedule"','去填会期'):''}</small>
      <label class="lj-me-wide lj-me-scope"><input type="checkbox" name="localScope" ${local?'checked':''}>本片单设场所范围，不沿用整条的场所设置</label>
      <div data-local-venue class="lj-me-wide" ${local?'':'hidden'}><div data-local-groups></div><div data-local-types></div></div>`:''}
      <div class="lj-me-wide lj-me-condition-head">本片附加条件 <small>按需添加</small></div>
      <div class="lj-me-fields lj-me-wide" data-conditions></div>
      <label class="lj-me-wide"><span>切片正文 <small data-body-needed></small></span><textarea name="sliceBody" rows="4" data-slice-body placeholder="写条件符合时要带出的内容"></textarea></label>
    </div>`;
  const find=selector=>row.querySelector(selector);
  const title=find('[data-slice-title]'), keywords=find('[name=sliceKeywords]');
  function optionalName(trigger,field,key) {
    const label=field.closest('label');
    trigger.onclick=()=>{
      item[key]=true;
      trigger.hidden=true;
      label.hidden=false;
      field.focus({preventScroll:true});
      bringIntoEditor(label);
      pointNext(field);
    };
    return enabled=>{
      const open=Boolean(item[key] || field.value);
      trigger.hidden=!enabled || open;
      label.hidden=!enabled || !open;
    };
  }
  optionalName(find('[data-name-add]'),title,'nameOpen')(true);
  const manual=find('[name=byRequest][value=manual]');
  if (manual) {
    const showNote=optionalName(find('[data-note-add]'),find('[name=scopeNote]'),'noteOpen');
    function showMode() {
      showNote(manual.checked);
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
  control.onclick=()=>{
    invert(control);
    control.dispatchEvent(new Event('input',{bubbles:true}));
  };
  const localSwitch=find('[name=localScope]');
  const leadSwitch=find('[name=leadOnly]');
  if (leadSwitch) {
    const hint=find('[data-lead-unset]');
    hint.hidden=!leadOnly || !needsLead;
    leadSwitch.onchange=()=>{
      hint.hidden=!leadSwitch.checked || !needsLead;
      if(!hint.hidden)pointNext(hint.querySelector('button'));
    };
  }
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
  const extras=keywords?[{id:'sliceKeywords',label:'场内词',nodes:[find('[data-scene-words]')]}]:[];
  const conditions=conditionControls(find('[data-conditions]'),model,item.changes,spec,'',item.choices,extras);
  const bodyNote=find('[data-body-needed]');
  const bodyHint=()=>{bodyNote.textContent=readBody().trim()?'':'可先保存条件，补上正文后才能带出';};
  bodyHint();
  find('[data-slice-body]').addEventListener('input',bodyHint);
  for (const area of row.querySelectorAll('textarea')) area.dataset.heightSlice=item.id;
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
  return {item,row,title,capture,heading:find('h3'),lead};
}

function readSlice(item,layer,calendar) {
  const {source,edit,changes}=item;
  if (!Object.keys(changes).length) return activeConditionRow({...source,...edit});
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
function regionControl(host,ui,draft,isFolder,changed,syncCalendar,fixed) {
  let data=ui.engine.data, lib=data.materialLibrary;
  const {subject,creating}=draft;
  const initial=regionSelection(data,subject.regionId);
  const initialId=initial.regionId;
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
  // LJ-PILOT-ROOT-MOVE · 上级有范围就跟随。无上级的新节庆不能替作者选「不限地区」。
  const unassignedFolder=!creating && isFolder() && !draft.category.authorRegionId;
  let follow=!fixed && (creating || unassignedFolder || Boolean(subject.inheritRegion));
  const event=subject.layer==='EV';
  const defaultMode=()=>parent.value?'inherit':event?'group':'any';
  const initialMode=initial.mode==='missing'?'group':initial.mode;
  let mode=follow && (creating || parent.value)?defaultMode():initialMode, groupId=initialMode==='group'?initialId:'', picker;
  let ids=initial.mode==='direct' ? initial.memberIds : [], direct, selectedId=initial.mode==='direct'?initialId:'';
  let generatedName='', affected;
  const singleRegions=Object.values(data.materialLibrary.regions || {}).filter(row=>!row.scopeKind && !groups.some(group=>group.id===row.id) &&
    (!data.boardFolderRegions?.[row.id] || regionMemberIncludesChildren(data,row)));
  function groupLabels() {
    const rows=groups.map(row=>({value:row.id,label:row.name+(row.memberIds.length?'':' · 缺少成员')}));
    if (groupId && !groups.some(row=>row.id===groupId)) rows.push({value:groupId,label:lib.regions[groupId]?.name || '原地区未匹配 · '+groupId});
    return rows;
  }
  title.addEventListener('input',()=>{generatedName='';});
  function suggestName() {
    if (!creating || title.value.trim() && title.value!==generatedName) return;
    generatedName=isFolder() && mode==='group' ? groups.find(row=>row.id===groupId)?.name || '' : '';
    title.value=generatedName;
  }
  const scopeName=id=>id==='@any'?'不限地区':lib.regions?.[id]?.name || '指定地区';
  const initialSource=creating || subject.inheritRegion || unassignedFolder ? '' : ownRegionSource(ui,draft.category,draft.entry);
  function preview(inherited) {
    const id=select.value, linked=mode==='inherit', label=select.selectedOptions[0]?.text;
    const provider=lib.categories[inherited.providerId] || (linked && categoryPath(lib,parent.value)[0]);
    const moved=parent.value!==(subject.parentId || ''), different=initialId!==id;
    const changedScope=moved || different || linked!==Boolean(subject.inheritRegion);
    const own=follow && !parent.value && id==='@any'?'默认':
      !different && initialSource || (creating && !parent.value?'': '个人单设');
    source.textContent=!id ? (mode==='direct'?'至少选一个地区或地点':'') :
      linked ? (provider?'沿用「'+provider.name+'」':'沿用上级')+(provider?.name===label?'':' · '+label) :
      own+(parent.value?(id===inherited.regionId?' · 与上级范围相同':' · 上级为'+scopeName(inherited.regionId)):'');
    source.hidden=!source.textContent;
    source.classList.toggle('is-independent',!linked);
    const parts=[];
    if (!creating && id && changedScope) parts.push(different?scopeName(initialId)+' → '+label:'适用地区不变');
    if (!creating && isFolder()) parts.push(...scopeCounts(affected ||= directoryBranch(lib,subject.id)));
    impact.hidden=!parts.length;
    impact.textContent=parts.join(' · ');
    impact.classList.toggle('is-change',Boolean(id && changedScope));
    impact.classList.toggle('is-unrestricted',different && id==='@any');
  }
  function render() {
    if (fixed) {
      if(fixed.groupId){
        mode='group';
        groupId=fixed.groupId;
      }else{
        rememberRegionMember(data,fixed);
        mode='direct';
        direct ||= directRegion(data,[fixed.id]);
      }
      inherit.parentElement.hidden=true;
      target.hidden=true;
      select.closest('.lj-region-line').hidden=true;
      const scopeId=fixed.groupId || direct.id;
      select.innerHTML=options([{value:scopeId,label:fixed.name || direct?.name}],scopeId);
      members.innerHTML=(fixed.groupId?'<strong>'+esc(fixed.name)+'</strong> ':'')+
        memberList(data,fixed.groupId?regionSelection(data,scopeId).memberIds:[fixed.id]);
      paintMemberPaths(members,ui);
      syncCalendar?.();
      return;
    }
    const inherited=folderScope(lib,parent.value || null);
    inherit.hidden=!parent.value;
    for (const button of modes) button.setAttribute('aria-pressed',String(button.dataset.regionMode===mode));
    addGroup.hidden=mode!=='group' || !ui.manageRegionGroup;
    const missing=groupId && !groups.some(row=>row.id===groupId);
    manage.hidden=addGroup.hidden || !groupId || missing;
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
      const unfold=members.querySelector('details')?.open;
      const items=memberList(data,area.memberIds);
      members.innerHTML=area.memberIds.length>3 ? '<details'+(unfold?' open':'')+'><summary>组合成员 · '+area.memberIds.length+' 处</summary>'+items+'</details>' :
        area.memberIds.length ? items :
        select.value!=='jp' ? '缺少成员，暂不按地区自动带出' : '';
      members.hidden=!members.innerHTML;
      paintMemberPaths(members,ui);
    }
    preview(inherited);
    setup.disabled=!select.value || Boolean(mode==='group' && missing);
    syncCalendar?.();
    choose.textContent=jumpLabel('package','region',groupId?'选择组合 · '+(select.selectedOptions[0]?.text || '未找到组合'):'选择地区组合（必选）');
    choose.title=choose.textContent;
  }
  function focusSelection() {
    const control=mode==='direct'?target.querySelector('input[type=search]'):!choose.hidden?choose:select.hidden?addGroup:select;
    control?.focus({preventScroll:true});
    bringIntoEditor(host);
    if(mode==='direct') host.ownerDocument.defaultView.requestAnimationFrame(()=>{
      if(mode==='direct' && control===host.ownerDocument.activeElement) bringIntoEditor(host);
    });
    pointNext(control);
  }
  for (const button of modes) button.onclick=()=>{
    const next=button.dataset.regionMode;
    if (next==='inherit' && !parent.value) return;
    if (mode===next && !(next==='any' && follow)) return;
    follow=next==='inherit';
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
    if (mode==='direct' || mode==='group') focusSelection();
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
    bringIntoEditor(control);
    showChange(control);
  }
  choose.onclick=()=>editGroup(groupId,true);
  manage.onclick=()=>editGroup(groupId);
  addGroup.onclick=()=>editGroup();
  render();
  return {
    get direct(){return mode==='direct' && direct?.scopeKind==='direct'?direct:null;},
    get mode(){return mode;},
    get follows(){return mode==='inherit' || !parent.value && mode==='any' && follow && !event;},
    parentChanged(){
      if (follow) {
        mode=defaultMode();
        if(creating && event && !parent.value)groupId='';
      }
      render();changed();
    },
    suggestName,refreshGroups,
    focus:focusSelection,
    destroy(){picker?.destroy();}
  };
}

function formMarkup(draft,lib,canRestore,localEnvironment) {
  const {subject:s,spatial,creating}=draft, {layer}=s;
  const hasChildren=s.id && Object.values(lib.categories).some(row=>row.parentId===s.id);
  const kinds=[{value:'leaf',label:'独立词条'},{value:'folder',label:'目录夹'}];
  const kindField=creating && !localEnvironment ? `<fieldset class="lj-me-mode lj-me-kind" aria-label="类型"><div>${kinds.map(option=>
    `<label><input type="radio" name="kind" value="${option.value}" aria-label="${option.label}"${option.value===s.kind?' checked':''}><span>${option.label}</span></label>`).join('')}
    <small ${spatial?'data-class-use':'data-kind-note'} aria-live="polite"></small></div></fieldset>`
    : spatial ? select('kind','类型',kinds,s.kind,hasChildren?'disabled':'') : '';
  const fieldName=input('name','<span>名称 <small data-title-mark>必</small></span>',s.name,'aria-required="true"');
  const tagAllowed=spatial && !isLivingBeltType(s.id);
  return `<header>${button('data-me-back class="lj-nav-back-accent"',creating?'← 返回':'← 返回详情')}<strong><span class="lj-me-title-kind"></span><span data-me-title></span></strong>
      <span class="lj-me-toggle-line"><span data-main-label></span>${mainSwitch(draft.enabled)}</span>
    </header>
    <div data-pause hidden></div>
    <nav data-me-nav aria-label="词条编辑分页">
      <button type="button" data-jump="settings"><span>基本设置</span><small data-basic-feedback aria-hidden="true"></small></button>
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
      ${spatial?'<strong class="lj-scene-word-hint" data-scene-match aria-live="polite" hidden>'+sceneWordHint+'</strong>':''}
    </nav>
    <div class="lj-me-scroll">
      <section data-me-section="settings" aria-label="基本设置">
        ${spatial?(creating?'':'<div class="lj-me-context" data-class-use></div>'):`<div class="lj-me-context lj-me-location">
          <span data-world></span>${layer==='EV'?`<span data-subject class="lj-me-event-links">${button('data-jump="schedule"','会期 ↓')}${button('data-jump="event"','地点 ↓')}</span>`:''}
        </div>`}
        <div class="lj-me-fields">
          ${kindField}
          ${fieldName}
          ${parentField(lib,draft)}
          ${spatial ? input('badgeText','图标缩略字（1～3 字）',s.badgeText) : ''}
          ${tagAllowed ? input('expansionTag','<span>归纳签 <small data-tag-source></small><small data-tag-example> · 如「'+(layer==='EX'?'有树荫和长椅':'有咖啡和面包甜点')+'」</small></span>',s.expansionTag) : ''}
          ${layer==='TN'?input('transitionMinutes','切片时段衔接（分钟）',s.transitionMinutes ?? '','type="number" min="0" step="1"'):''}
          ${layer==='EV' && (draft.creating || s.kind==='folder') ? leadField('folderLeadDays',s.eventLeadDays) : ''}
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
          ${layer==='TN'?`<div class="lj-me-wide lj-me-wake-hint"><small data-wake-effect aria-live="polite"></small>${button('data-set-conditions aria-controls="lj-me-common" aria-expanded="false"','展开条件 ▾')}</div>`:''}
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
          <summary>${layer==='TN'?'整条条件':layer==='EV'?'额外生效限制':'适用限制'}<span data-limits></span>${draft.subjectDefaults?button('data-restore-limits hidden title="仅恢复整条条件，保留正文和切片"','恢复预填'):''}</summary>
          <div class="lj-me-fields" data-common-fields></div>
        </details>
        ${!spatial?`<details data-subject data-rule-block="venues">
          <summary>${layer==='EV'?'生效地区与场馆':'限定适用场所'}<span data-venue-summary></span></summary>
          <div data-venue-editor></div>
          <div data-venue-types></div>
        </details>`:''}
        <details data-subject data-rule-block="heading">
          <summary><span class="lj-me-heading-label">正文标题</span><span data-heading-summary aria-live="polite"></span></summary>
          <div class="lj-me-fields">
            ${select('headingMode',spatial?'手挂或单独带出时':'发送给正文 AI 的标题',spatial?headings:displayHeadings,s.headingMode || 'category')}
            ${input('displayTitle',spatial || layer==='TN'?'另取标题（选填）':'展示全名',s.displayTitle,'placeholder="留空沿用词条名"')}
          </div>
        </details>
      </section>
      <section data-subject data-base-card data-me-section="base">
        <h3><span data-base-label></span><span class="lj-me-count" data-chars></span>${button('data-restore-body','恢复本段原文')}
          <span data-base-tools class="lj-me-toggle-line"><span data-base-active></span>${pieceSwitch('base','本篇正文',draft.baseEnabled)}</span>
        </h3>
        ${spatial?'<div data-general-hint class="lj-me-context" hidden>下级分类没有通用正文时，可沿用这篇泛类正文。</div>':''}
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
      ${button('data-me-discard class="lj-nav-back-accent"','返回')}${canRestore?button('data-restore-all',!spatial && s.kind==='folder'?'恢复目录设置':'恢复整条'):''}
      ${button('data-me-save','保存并返回')}
      <button type="submit" data-me-stay class="primary">保存</button>
    </footer>`;
}

function attachForm(host,ui,node,draft,opts,actions) {
  const doc=host.ownerDocument, form=doc.createElement('form');
  const lib=ui.engine.data.materialLibrary;
  const {subject,spatial}=draft;
  form.className='lj-material-editor';
  bindHeightSession(form,opts.heightSession);
  form.dataset.materialEditor='';
  form.noValidate=true;
  form.innerHTML=formMarkup(draft,lib,opts.canRestore && opts.onRestore,opts.localEnvironment);
  host.replaceChildren(form);
  const get=selector=>form.querySelector(selector), fields=form.elements;
  const title=fields.namedItem('name'), kind=fields.namedItem('kind');
  const marker=draftMarker(form);
  const views=opts.view?.views || {subject:new Map(),base:new Map(),event:new Map(),keywords:new Map(),slices:new Map(),auto:new Map()};
  const list=get('[data-slice-list]'), addButton=get('[data-slice-add]');
  const inheritedRow=get('[data-me-section=slices] [data-inherits]');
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
    const eventTarget=jump==='event' || jump==='schedule' || jump==='leadDays';
    const eventField=jump;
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
      const leadRow=eventField==='leadDays' && fields.leadDays?.closest('details');
      if(leadRow)leadRow.open=true;
      align(panel);
      const target=toVenue?panel.querySelector('summary'):leadRow?leadRow.querySelector('[aria-pressed=true]') || fields.leadDays:panel.querySelector('[data-condition-add="'+eventField+'"]:not([hidden])') || fields[eventField] || panel.querySelector('input,select,button');
      (target || title).focus({preventScroll:true});
      if(target)bringIntoEditor(target);
      pointNext(target);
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
      if (activeSlice.problemField) {
        const target=conditionTarget(activeSlice.row,activeSlice.problemField);
        if (target) bringIntoEditor(target.strip);
      }
      return;
    }
    if (jump) showPage(jump);
  };
  const badge=spatial && bindSpatialBadgeField(form,()=>subject.nodeRole!=='material_tag' && !fields.parentId.value && !canonicalPlaceTypeNode(subject.id));
  const autoFields=[];
  let priority;
  for (const [id,label] of [['transitionMinutes','切片时段衔接'],['badgeText','图标缩略字'],['expansionTag','归纳签']]) {
    const field=fields.namedItem(id);
    if(!field)continue;
    const parent=field.closest('label'), slot=doc.createElement('div');
    slot.className='lj-me-auto';
    parent.before(slot);
    mountConditionShelf(slot,[{id,label,nodes:[parent]}],views.auto);
    if (id==='expansionTag' && subject.nodeRole!=='material_tag') {
      priority=mountPriorityWords(slot,draft,updated);
      const panel=slot.querySelector('[data-priority-panel]');
      panel.open=!!views.priorityOpen;
      panel.ontoggle=()=>{views.priorityOpen=panel.open;};
    }
    const add=slot.querySelector('[data-condition-add]'), summary=doc.createElement('span');
    const hint=doc.createElement('small');
    summary.textContent=label;
    add.replaceChildren(summary,hint);
    add.setAttribute('aria-label','自定'+label);
    add.title='自定'+label;
    autoFields.push(()=>{
      const origin=id==='badgeText' && title.value.trim()?'自动取字 · ':id==='expansionTag' && field.placeholder && (field.value.trim() || title.value.trim() || get('[data-tag-source]').textContent!=='沿用分类名')?get('[data-tag-source]').textContent+' · ':'';
      hint.textContent=origin+field.placeholder;
    });
  }
  const isFolder=()=>(kind?.value || subject.kind)==='folder';
  const displayTitle=()=>subject.layer!=='TN' && fields.headingMode.value!=='formal' && fields.headingMode.value!==subject.headingMode ? '' : fields.displayTitle.value.trim();
  // LJ-PILOT-HEADING · 同类参考用供稿细类名，手挂与单独带出看标题选项。
  const mayUseType=(body,parts)=>subject.nodeRole!=='material_tag' &&
    Boolean(body?.trim() || !parts.length || parts.some(p=>!(p.edit?.manualOnly ?? isManualSlice(p.source || p))));
  let typeHeading=spatial && mayUseType(subject.body,subject.slices);
  function updateHeading(tag,usesSign) {
    const headingMode=fields.headingMode.value, custom=displayTitle();
    const slot=get('[data-heading-summary]');
    if(!spatial) {
      slot.textContent=[fields.headingMode.selectedOptions[0]?.textContent,headingMode==='formal' && custom].filter(Boolean).join(' · ');
      return;
    }
    const name=title.value.trim();
    const categoryTitle=headingMode==='category' && custom;
    const result=materialPromptHeading({},{name,layer:subject.layer,displayTitle:custom,headingMode});
    const label=headingMode==='category' && !categoryTitle && tag ? tag : result.title;
    const standard=typeHeading && name;
    fields.headingMode.querySelector('[value=category]').textContent=categoryTitle?'按指定标题合并':usesSign?'按归纳签合并':'按分类名合并';
    fields.displayTitle.placeholder=headingMode==='formal' ? name || '留空沿用词条名' : tag || '留空沿用分类名';
    const automatic=standard?'<span>同类参考·'+esc(name)+'</span>':'';
    const manual=(standard?'手挂与通用 · ':'')+(headingMode==='none'?'隐藏标题':label);
    const summary=manual || (!automatic && fields.headingMode.selectedOptions[0]?.textContent);
    const html=automatic+(summary?'<span data-heading-choice>'+esc(summary)+'</span>':'');
    if(slot.innerHTML!==html)slot.innerHTML=html;
  }
  function leadSource(){
    const parent=fields.parentId.value || null;
    const {days,providerId}=folderLead(lib,parent);
    return {days,parent,name:lib.categories[providerId]?.name};
  }
  const folderLeadSync=bindLeadChoice(fields.folderLeadDays,leadSource);
  const currentLead=()=>readEventLead(fields.leadDays?.value) ?? leadSource().days;
  let leadSync;
  const inheritedMinutes=()=> (!isFolder() && !draft.creating && !draft.independent ? draft.category?.transitionMinutes : null) ??
    inheritedTransition(lib.categories,fields.parentId.value);
  function updateFields() {
    const folder=isFolder();
    if (spatial) {
      const tag=subject.nodeRole==='material_tag';
      get('[data-class-use]').textContent=tag?'在「地区」把这份街景素材挂到需要的地点。':
        folder?(draft.creating?'可写泛类正文和条件切片':'目录夹也能写泛类正文和条件切片。'):'在「地区」选作分类，符合条件时补充通用正文';
      get('[data-general-hint]').hidden=tag || !folder;
    }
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
    if(fields.folderLeadDays) {
      fields.folderLeadDays.closest('details').hidden=!folder;
      folderLeadSync();
    }
    leadSync?.();
    if (fields.transitionMinutes) {
      const inherited=inheritedMinutes();
      fields.transitionMinutes.placeholder=inherited?'留空继承 '+inherited+' 分钟':'留空继承 · 0 分钟准时';
    }
    if (!spatial) {
      for (const element of form.querySelectorAll('[data-subject]:not(section)')) element.hidden=folder;
      if (folder) showPage('settings',false);
    }
    const categoryTitle=spatial && subject.headingMode==='category' && subject.displayTitle && fields.headingMode.value==='category';
    fields.displayTitle.closest('label').hidden=fields.headingMode.value!=='formal' && !categoryTitle;
    let resolvedTag='',usesSign=false;
    if (fields.expansionTag) {
      const parent=spatialMaterialCategory(lib.categories,fields.parentId.value);
      const tag=fields.expansionTag;
      tag.closest('label').hidden=Boolean(parent?.pathIds.some(isLivingBeltType));
      const fallback=(!parent || folder) && !draft.creating && spatialDefaultExpansionTag(draft.category);
      const inherited=inheritedTagSource(parent,!folder,fallback) && parent.effectiveExpansionTag;
      const previous=tag.placeholder;
      const automatic=inherited || fallback || title.value.trim();
      tag.placeholder=automatic || '留空沿用上级归纳签或分类名';
      const set=Boolean(tag.value.trim());
      if(!tag.closest('label').hidden) {
        resolvedTag=tag.value.trim() || automatic;
        usesSign=Boolean(set || inherited || fallback);
      }
      priority?.update(parent);
      get('[data-tag-example]').hidden=set;
      get('[data-tag-source]').textContent=set ? '本处单设' : inherited ? '继承上级' : fallback ? '默认' : '沿用分类名';
      const remove=get('[data-condition-remove=expansionTag]');
      remove.textContent=set?(inherited?'改回沿用':'改回默认'):'×';
      remove.title=remove.ariaLabel=set?remove.textContent+' · '+tag.placeholder:'收起归纳签';
      if(!set && (inherited || fallback) && previous && previous!==tag.placeholder && !get('[data-condition-add=expansionTag]').hidden)
        showChange(get('[data-condition-add=expansionTag] small'));
    }
    updateHeading(resolvedTag,usesSign);
    for (const update of autoFields) update();
  }
  if(fields.expansionTag)fields.expansionTag.oninput=updateFields;
  if(spatial)title.addEventListener('input',updateFields);
  for (const field of form.querySelectorAll('[name=kind]')) field.onchange=()=>{updateFields();region?.suggestName();};
  function moveTo(parentId) {
    fields.parentId.value=parentId || '';
    fields.parentId.dispatchEvent(new Event('change',{bubbles:true}));
  }
  const cancelMove=get('[data-cancel-move]'),restoreParent=get('[data-restore-parent]');
  if (cancelMove) cancelMove.onclick=()=>moveTo(subject.parentId);
  if (restoreParent) restoreParent.onclick=()=>moveTo(draft.originalParent);
  parentPicker(form,fields.parentId,moveTo);
  fields.parentId.onchange=()=>{
    updateFields();region?.parentChanged();
  };
  fields.headingMode.onchange=updateFields;
  fields.displayTitle.oninput=updateFields;
  fields.activationKeywords.value=(subject.activationKeywords || []).join('\n');
  const words=get('[data-me-keywords]');
  mountConditionShelf(words,[{id:'activationKeywords',label:'独立激活词',nodes:[words.firstElementChild]}],views.keywords);
  let gate=Boolean(subject.keywordGate);
  const wordPanel=spatial ? null : words.querySelector('.lj-condition-controls');
  if (wordPanel) {
    wordPanel.classList.add('lj-me-word-field');
    const label=fields.activationKeywords.closest('label');
    label.firstChild.replaceWith(doc.createElement('span'));
    label.firstChild.innerHTML='<span data-activation-label aria-live="polite"></span><small>（每行一个）</small>';
    wordPanel.insertAdjacentHTML('beforeend','<label class="lj-me-need-word"><input type="checkbox" data-require-word>需满足前提</label>');
  }
  const wordHint=doc.createElement('small');
  wordHint.dataset.activationHint='';
  wordHint.setAttribute('aria-live','polite');
  if (spatial) {
    fields.activationKeywords.after(wordHint);
    wordHint.textContent='独立激活词可带出通用正文，切片仍须在对应地点触发。';
  } else wordPanel.append(wordHint);
  const requiredWord=get('[data-require-word]');
  function reflectGate(flash=false) {
    if (!requiredWord) return;
    const label=gate?'需满足前提的激活词':'独立激活词';
    requiredWord.checked=gate;
    wordHint.textContent=gate?'按词带出时，还须符合地区等已设条件。':'本轮直接提到任一词可带出正文，切片仍按各自条件。';
    const title=get('[data-activation-label]');
    title.textContent=label;
    fields.activationKeywords.setAttribute('aria-label',label);
    const add=get('[data-condition-add=activationKeywords]'), undo=get('[data-condition-undo=activationKeywords]');
    const remove=get('[data-condition-remove=activationKeywords]');
    add.textContent='＋'+label;add.title=add.ariaLabel='添加'+label;
    undo.textContent=undo.ariaLabel='↶ 恢复'+label;
    remove.title=remove.ariaLabel='移除'+label;
    if (flash)showChange(title);
  }
  reflectGate();
  updateFields();

  const readBody=proseEditor(get('[data-base-card]'),subject.body,draft.baseVersion);
  function directoryWarning() {
    if (fields.body.value.trim() || slices.length) return '草稿有正文或切片，切回独立词条才能保存';
    const held=[];
    if (lines(fields.activationKeywords.value).length) held.push('激活词');
    if (fields.wakeMode && fields.wakeMode.value!==regionalWake()) held.push('带出方式');
    if (fields.calendarRealm.selectedIndex>0) held.push('日期依据');
    if (fields.schedule?.value.trim()) held.push('会期');
    if (Number(fields.leadDays?.value)) held.push('预热天数');
    if (fields.eventAccess?.value==='linked') held.push('取用方式');
    if (fields.eventStart?.value || fields.eventEnd?.value) held.push('参考时刻');
    if (get('[name=eventWeather]:checked')) held.push('参考天气');
    if (Object.entries(subjectLimits.changed()).some(([key,value])=>key!=='timePreset' && String(value ?? '').trim()))
      held.push(subject.layer==='TN'?'整条条件':'额外生效限制');
    if (types().length) held.push('场所类别');
    if (venues()?.venueScopes.length) held.push('场所分组');
    if (fields.placeNames.value.trim()) held.push(subject.layer==='TN'?'适用地点名':'场馆名');
    if (fields.headingMode.value!==subject.headingMode || fields.displayTitle.value.trim())
      held.push('正文标题');
    return held.length?'目录不保存'+held.join('、')+'。可切回独立词条查看。':'';
  }
  function updateSectionTabs() {
    const directory=!spatial && isFolder();
    const context=get('[data-kind-note]');
    if (context) {
      const warning=directory && directoryWarning();
      const text=warning || (directory?'管理下级的开关和适用地区':'可写正文和条件切片');
      if (context.textContent!==text) context.textContent=text;
      context.classList.toggle('lj-me-review',Boolean(warning));
    }
    const baseTab=get('[data-jump=base]'), slicesTab=get('[data-jump=slices]');
    baseTab.disabled=slicesTab.disabled=directory;
    get('[data-base-count]').textContent=directory?'目录夹不写':count(fields.body.value);
    const returnTo=resume && !directory;
    get('[data-slice-tab]').textContent=returnTo?'回切片 #'+(slices.indexOf(resume.item)+1):'条件切片';
    get('[data-slices-count]').hidden=Boolean(returnTo);
    get('[data-slices-count]').textContent=directory?'目录夹不写':slices.length?slices.length+' 片':'未添加';
  }
  function updateControls() {
    const pause=get('[data-pause]');
    const localPause=isFolder()?'本目录和下级均已停用':'本条正文和切片均已停用';
    pause.textContent=opts.blockedBy ? (enabled()?'随上级停':isFolder()?'本目录已停用':'本条已停用')+' · '+opts.blockedBy+'已停用' : enabled()?'':localPause;
    pause.hidden=!pause.textContent;
    updateSectionTabs();
    get('[data-base-tools]').hidden=!fields.body.value.trim() || (!slices.length && !isFolder() && baseEnabled());
    main.classList.toggle('is-inherited',enabled() && Boolean(opts.blockedBy));
    updatePiece(base,get('[data-base-active]'));
    if (activeSlice) updatePiece(get('[data-me-switch=active]'),get('[data-active-label]'));
  }
  function updatePiece(control,label) {
    const on=control.ariaChecked==='true', disabled=blocked();
    control.disabled=disabled;
    control.textContent=pieceAction(on,disabled);
    label.textContent=disabled && on ? (enabled()?'随上级停用':'随总开关停用') : '';
    label.hidden=!label.textContent;
  }
  for (const control of [main,base]) control.onclick=()=>{
    invert(control);
    updated();
    if (!activeSlice) renderSlices();
  };
  let newSlices=draft.fresh?subject.slices.length:0;
  function newItem(source) {
    const id=source.id || nextPersonalNumber(lib,subject.layer,'S',++newSlices);
    const choices=views.slices.get(id) || new Map();
    views.slices.set(id,choices);
    return {id,choices,source:spatial?{...source,manualOnly:isManualSlice(source)}:source,edit:{},changes:{}};
  }
  const slices=subject.slices.map(newItem);
  const mustMention=()=>gate && fields.wakeMode?.value==='keyword_or_bound';
  const links=subject.layer==='TN' ? mountSliceWords(words,{subject,field:fields.activationKeywords,changed:updated,
    view:views.wordLinks ||= {},
    // LJ-CHOICE-SLICE-LABEL · 指定切片沿用编辑页，留空时用条件和固定编号辨认。
    parts:()=>slices.map(item=>({id:item.id,on:activeFor(item),get label(){
      const {name,conditions}=summary(item);
      return name || [...conditions,materialNumber(lib,lib.fragments[item.id],'S') || item.id].join(' · ');
    }}))}) : null;
  const search=get('[data-slice-search]'), pane=get('[data-slice-pane]'), sliceNav=get('[data-slice-nav]');
  const prev=get('[data-slice-prev]'), next=get('[data-slice-next]');
  let activeSlice, lastSlice, resume, visible=[], scrollTop=0;
  search.value=opts.view?.query ?? opts.sliceQuery ?? '';
  let eventControls, calendar, originalCalendar, chosenCalendar, selectedCalendar, warning, subjectLimits, baseLimits, calendarProblem='';
  const changedCalendar=()=>!same(calendar,originalCalendar);
  // LJ-R79-WAKE: suggest the regional route only for a new, geographically limited entry.
  let suggestWake=draft.creating && !draft.fresh && subject.layer==='TN';
  const regionalWake=()=>fields.regionId.value && fields.regionId.value!=='@any' ? 'auto_regional' : 'keyword_or_bound';
  function suggestRegionalMode(){
    if (suggestWake && !fields.activationKeywords.value.trim()) {
      fields.wakeMode.value=regionalWake();
    }
  }
  const region=spatial?null:regionControl(get('.lj-me-region'),ui,draft,isFolder,()=>{suggestRegionalMode();configure();updated();},opts.syncCalendar,opts.localEnvironment?.entity);
  if(spatial)opts.syncCalendar?.();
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
    fields.activationKeywords.addEventListener('input',()=>{suggestWake=false;});
  }
  if (requiredWord) requiredWord.oninput=()=>{
    suggestWake=false;
    gate=requiredWord.checked;
    reflectGate(true);
  };
  const types=spatial?null:venueTypeEditor(get('[data-venue-types]'),lib,subject.venueTypeIds);
  const venues=!spatial?venueEditor(get('[data-venue-editor]'),draft.sample.eventPreview,eventAreaNames,false,subject.layer==='TN',ui,subject.regionId):null;
  const inheritedScope=()=>({...(venues?.() || eventScope(draft.sample?.eventPreview)),venueTypeIds:types?.() || []});
  function venueSummary(){
    if (!venues) return;
    const {venueScopes:rules,venueTypeIds}=inheritedScope();
    const site=subject.layer==='TN'?'地点名':'场馆名';
    const free=lines(get('[data-venue-editor] [data-venue-free]').value);
    const types=typeNames(lib,venueTypeIds);
    const whole=rules.filter(isEventAreaRule).length;
    let anchors=0,aliases=0,regional=0;
    for(const r of rules){
      const areaNames=eventAreaNames(r.area || [],r.anchors || [],r.areaNames);
      anchors+=new Set((r.anchors || []).filter(a=>!areaNames.includes(a))).size;
      aliases+=new Set(r.names).size;
      regional+=new Set(areaNames).size;
    }
    const labels=[
      rules.length===1 && rules[0].area?.length ? rules[0].area.at(-1)+(whole?'整区':'') :
        rules.length && rules.length+' 组'+(whole?'（整区 '+whole+' 组）':''),
      anchors && site+' '+anchors,aliases && '当地识别名 '+aliases,regional && '地域识别名 '+regional,
      free.length && (!rules.length && free.length<3?free.join('、'):'不限区'+site+' '+free.length),
      types.length && (types.length<3?types.join('、'):'场所类别 '+types.length),
    ];
    get('[data-venue-summary]').textContent=labels.filter(Boolean).join(' · ') || '选填，留空不限场所';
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
  const subjectRules=row=>({conditions:activeConditions(row.subjectConditions) || {},calendar:row.subjectCalendar || {}});
  const initialRules=subjectRules(subject), defaults=draft.subjectDefaults && subjectRules(draft.subjectDefaults);
  let common=initialRules;
  const filled=rule=>Object.entries(rule || {}).filter(([,value])=>Array.isArray(value)?value.length:value!=='' && value!=null)
    .sort(([a],[b])=>a.localeCompare(b));
  const matchesDefaults=rules=>same(filled(rules.conditions),filled(defaults.conditions)) && same(filled(rules.calendar),filled(defaults.calendar));
  function limits(kind,source,changes) {
    const panel=get('[data-rule-block="'+kind+'"]');
    if (!panel) return;
    const model=environmentConditionForm(source,subject.layer,calendar,{part:kind});
    const controls=conditionControls(panel.querySelector('.lj-me-fields'),model,changes,calendar,kind+'-',views[kind]);
    const read=()=>controls.apply() || source;
    const reset=panel.querySelector('[data-restore-limits]');
    const badges=(rules=read())=>{
      const {conditions,calendar:own}=rules;
      return limitBadges(conditions,kind==='base' && subject.layer==='EV'?{dayPart:own?.dayPart,timeWindows:own?.timeWindows}:own,calendar);
    };
    function update() {
      let html,current;
      try {current=read();html=badges(current);} catch {html='条件待补全';}
      panel.querySelector('[data-limits]').innerHTML=html || '不限';
      if(reset)reset.hidden=Boolean(current && matchesDefaults(current));
      if(kind==='base' && !panel.open) panel.hidden=!html;
      return current;
    }
    if(reset)reset.onclick=event=>{
      event.preventDefault();
      views.subject.clear();
      common=defaults;
      subjectLimits=limits('subject',common);
      if(calendarProblem)configure(fields.calendarRealm.value);
      updated();
      const summary=panel.querySelector('summary');
      summary.focus({preventScroll:true});
      bringIntoEditor(summary);
      showChange(panel.open?panel.querySelector('[data-common-fields]'):summary);
    };
    update();
    return {update,badges,read,changed:controls.changed,apply(){
      try {
        const edited=controls.apply();
        if(changedCalendar())verifyCalendarMove({conditions:(edited || source).conditions},calendar,calendar);
        return edited || (kind==='subject' && source!==initialRules ? source : null);
      }
      catch (error) {
        showSubject();
        showPage(kind==='base'?'base':'settings',false);
        panel.open=true;align(panel);
        const missing=panel.querySelector('[aria-invalid=true]');
        if(missing) {missing.focus({preventScroll:true});bringIntoEditor(missing);pointNext(missing);}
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
    const {choices,current}=draftCalendars(ui.engine.data,draft,fields.regionId?.value,region?.direct,selected ?? selectedCalendar);
    const target=current.calendarSpec;
    const basis=get('[data-date-basis]'),effect=get('[data-basis-effect]');
    basis.hidden=choices.length<2 && !current.missingCalendar;
    fields.calendarRealm.innerHTML=options(choices.map(c=>({value:c.realmId,label:c.label})),current.realmId);
    effect.classList.toggle('lj-me-review',Boolean(current.inactive));
    effect.textContent=current.missingCalendar?(current.missingRegion?'原地区未匹配，请重新选择。':'历法未匹配，请先指定历法。'):
      current.elsewhere?'原历法仍在别处使用。可改选地区或当地历法。':
      current.inactive?'原历法已停用。保留原条件，或改选当前历法。':
      current.locals?.length>1?'「'+current.locals.join('」「')+'」都能用这套公历日期。':
      '月份、循环日、时段名和天象按所选历法判断。不限这些条件时，各地都可用。';
    calendarProblem='';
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
        calendarProblem='历法冲突 · '+where+' · '+error.message.replace(/。+$/u,'')+'。仍按'+calendarChoiceName(chosenCalendar)+'显示。';
        if(!basis.hidden){effect.classList.add('lj-me-review');effect.textContent=calendarProblem;}
        regionReview();
        return;
      }
    }
    if(!subjectLimits)originalCalendar=target;
    calendar=target;
    chosenCalendar=current;
    if (!spatial) {
      get('[data-world]').textContent=worldName(ui)+' · '+(choices.length>1 && !current.missingCalendar?'多套历法':calendarChoiceName(current));
      regionReview();
    }
    subjectLimits=limits('subject',common,commonChanges);
    if (draft.entry?.base) baseLimits=limits('base',draft.entry.base,baseChanges);
    if (subject.layer==='TN') {
      warning=()=>{
        const scope=inheritedScope();
        const restricted=scope.placeNames.length || scope.venueScopes.length || scope.venueTypeIds.length;
        const mode=fields.wakeMode.value;
        const requireWord=mustMention();
        const automatic=mode==='auto_regional', words=lines(fields.activationKeywords.value);
        fields.activationKeywords.placeholder=gate?'按词带出时填入，一个词一行':keywordHint('TN',mode);
        for (const option of form.querySelectorAll('[data-wake-mode]')) {
          const regional=option.dataset.wakeMode==='auto_regional';
          option.textContent=regional?'按地区自动带出':requireWord?'提到激活词':'独立提词或手动挂接';
          option.setAttribute('aria-pressed',String(option.dataset.wakeMode===mode));
        }
        links.update(gate);
        const hint=get('[data-wake-effect]');
        get('[data-set-conditions]').hidden=!automatic && !requireWord;
        const message=requireWord ? (words.length?'在范围内满足条件，还要提到以下任一词。':'还没有激活词，暂不带出。') :
          automatic && gate && words.length ? '符合条件会自动带出。提到下列词时，也要满足相同条件。' :
          automatic ? (!fields.regionId.value?'请先选定范围。':restricted?'指定场所符合条件时自动带出。':
          fields.regionId.value==='@any'?'不限地区，符合条件就会自动带出。':'在所选范围内符合条件就带出，无需提及。')
          : words.length?'提到下列词或在地点手挂后才会带出。':'只填标题不会激活。填入激活词，或到「地区」手挂。';
        hint.hidden=!message;
        if (hint.textContent!==message) hint.textContent=message;
      };
      warning();
    }
    if (subject.layer==='EV') {
      const model=environmentConditionForm(draft.sample,'EV',calendar,{part:'event'});
      model.fields=model.fields.filter(field=>field.id!=='placeNames');
      const eventFields=get('[data-event-fields]'), mode=get('[data-event-mode]');
      const wasOpen=eventFields.querySelector('[data-lead-field]')?.open;
      eventControls=conditionControls(eventFields,model,eventChanges,calendar,'',views.event);
      leadSync=bindLeadChoice(fields.leadDays,leadSource);
      if(wasOpen && fields.leadDays)fields.leadDays.closest('details').open=true;
      if (fields.eventAccess) {
        fields.eventAccess.closest('label').classList.toggle('lj-me-on-schedule',
          Boolean(draft.creating && !draft.sample?.eventPreview?.scheduledAccess));
      }
      jumpSchedule.hidden=!fields.schedule;
      get('[data-event-heading]').textContent=fields.schedule?'会期':'活动设置';
      warning=()=>{
        const hint=get('[data-lead-warning]'), info=get('[data-lead-status]');
        mode.classList.remove('lj-me-review');
        try {
          if(changedCalendar())checkEventDates();
          const entered=lines(fields.activationKeywords.value).length;
          fields.activationKeywords.placeholder=gate?'在地区和会期等条件内提到才生效':keywordHint('EV');
          const viaWords=!entered?'手动挂接':gate?'符合条件时提词或手动挂接':'独立激活词或手动挂接';
          mode.textContent=eventWakeSummary(draft,calendar,eventEdits(),types()).replace('提词／关联唤醒',viaWords);
          if (!fields.leadDays || !fields.schedule) {hint.hidden=info.hidden=true;return;}
          const lead=currentLead();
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
          mode.textContent=/^会期(请|超出)/u.test(error.message)?'请按'+calendarChoiceName(current)+'重填会期，或留空':'会期待核';
          hint.hidden=info.hidden=true;
        }
      };
      warning();
    }
    renderSlices();
  }
  configure();
  fields.calendarRealm.onchange=()=>{selectedCalendar=fields.calendarRealm.value;configure();updated();};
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
    return value ?? inheritedMinutes();
  }
  function reviewPiece(piece,common) {
    return materialConditionReview(common.conditions,piece.conditions,calendar,transitionMinutes(piece));
  }
  // 只按原判断返回的条件找已填项。两侧可能分别用月份、具体日期或季节。
  function conditionTarget(scope,field,subjectSide=false) {
    if (!field) return;
    const prefix=subjectSide?'subject-':'';
    const find=key=>{
      const nodes=[...scope.querySelectorAll('[name="'+prefix+key+'"]')];
      const control=nodes.find(n=>!n.disabled && !n.closest('[hidden]') &&
        (n.type==='checkbox'?n.checked:Boolean(n.value)));
      const strip=control?.closest('.lj-condition-item');
      if (!strip) return;
      const time=key==='startTime' || key==='endTime';
      return {strip,focus:!subjectSide && time?strip:control};
    };
    const direct=find(field);
    if (direct) return direct;
    const dates=['months','seasons','monthParts','daysOfMonth','startDate'];
    if (!dates.includes(field)) return;
    const choices=dates.map(find).filter(Boolean);
    if (choices.length===1) return choices[0];
  }
  function revealCondition(target) {
    const {strip,focus}=target;
    if (strip===focus) strip.tabIndex=-1;
    focus.focus({preventScroll:true});
    bringIntoEditor(strip);
    if (focus!==strip) bringIntoEditor(focus);
    pointNext(strip);
  }
  function uncoverCondition() {
    const input=doc.activeElement;
    if (!input || !pane.contains(input) || !input.matches('input,select,textarea')) return;
    const item=input.closest('.lj-condition-item');
    const strip=pane.querySelector('[data-slice-review].is-short');
    if (!item || !strip) return;
    const field=input.closest('label') || input;
    const bar=strip.getBoundingClientRect(),box=field.getBoundingClientRect();
    if (box.top>=bar.bottom || box.bottom<=bar.top && pane.scrollTop===0) return;
    const room=pane.getBoundingClientRect().bottom-bar.bottom-16;
    bringIntoEditor(item.offsetHeight<=room?item:field.offsetHeight<=room?field:input);
  }
  pane.addEventListener('focusin',uncoverCondition);
  function updateReview() {
    if (!activeSlice) return;
    const {item,row}=activeSlice;
    const own=row.querySelector('[data-slice-own]'), effect=row.querySelector('[data-slice-effect]');
    let description='',conflict=false,common,piece,combined=false;
    activeSlice.problemField='';
    try {common=subjectLimits.read();} catch { /* 整条缺项由整条摘要指出。 */ }
    try {
      piece=readSlice(item,subject.layer,calendar);
      const {dates,labels}=sliceLabels(piece,activeSlice.lead);
      if (spatial && !piece.pendingCondition && piece.activationKeywords?.length) {
        combined=Boolean(dates.length || common && subjectLimits.badges(common));
      }
      const badges=dates.map(text=>conditionBadge(text,piece,calendar)).join('');
      const text=labels.map(label=>'<span class="lj-me-slice-label">'+esc(label)+'</span>').join('');
      own.innerHTML='<span>本片</span> '+(badges+text || '无附加条件');
    } catch {
      own.textContent='本片 · 条件待补全';
    }
    if (common && piece) {
      const result=reviewPiece(piece,common);
      activeSlice.problemField=result.field;
      conflict=Boolean(result.reason);
      description=conflict?'⚠ '+(result.shortReason || result.reason):
        result.time && piece.conditions?.startTime && (transitionMinutes(piece) || common.conditions?.startTime)
          ? '生效时段 '+result.time : '';
    }
    const spot=conflict && conditionTarget(row,activeSlice.problemField);
    const action=effect.querySelector('button');
    if (effect.dataset.summary!==description || Boolean(action)!==Boolean(spot)) {
      effect.dataset.summary=description;
      if (spot) {
        const link=doc.createElement('button');
        link.type='button';
        link.textContent=description+' · 改本片';
        link.onclick=()=>{
          const current=conditionTarget(row,activeSlice.problemField);
          if(current) revealCondition(current);
        };
        effect.replaceChildren(link);
      } else effect.textContent=description;
      if (description) showChange(effect);
    }
    effect.classList.toggle('is-conflict',conflict);
    if (spatial) sliceNav.querySelector('[data-scene-match]').hidden=conflict || !combined;
    const panel=row.querySelector('[data-slice-review]');
    panel.classList.toggle('is-short',panel.offsetHeight<=Math.min(126,pane.clientHeight*(conflict?0.43:0.34)));
    uncoverCondition();
  }
  function sliceLabels(piece,lead) {
    const own=piece.calendar;
    const calendarRule=subject.layer==='EV' && own?.start && same(own.start,draft.sample.calendar?.start) && same(own.end,draft.sample.calendar?.end)
      ? {dayPart:own.dayPart,timeWindows:own.timeWindows} : own;
    const dates=fragmentConditionText(lib,{...piece,calendar:calendarRule,regionId:'@any',scopeNote:''},{asParts:true,calendarSpec:calendar})
      .filter(label=>!['不限地域','通用','不限时间和天气'].includes(label) && !label.startsWith('不限地区、'));
    const labels=[];
    if (piece.leadOnly ?? piece.eventPreview?.leadOnly) labels.push(lead?.dated && lead.days && !lead.issue?'仅会期前 '+lead.days+' 天':'仅预热期使用');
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
    const {dates,labels}=sliceLabels(piece,(piece.leadOnly ?? piece.eventPreview?.leadOnly) && sliceLead(item));
    const conditions=[...dates,...labels];
    if (incomplete) conditions.unshift('条件待补全');
    if (spatial && piece.manualOnly && piece.scopeNote) conditions.push(piece.scopeNote);
    const name=labelFor(piece,subject,lib);
    const conflict=!incomplete && common && reviewPiece(piece,common).reason;
    return {name,chars:count(piece.body),piece,conditions,conflict};
  }
  inheritedRow.onclick=event=>{
    if(!event.target.closest('[data-edit-common]'))return;
    showPage('settings',false);
    const panel=get('[data-rule-block=subject]');
    panel.open=true;
    align(panel);
    panel.querySelector('summary').focus({preventScroll:true});
    pointNext(panel.querySelector('[data-common-fields]'));
  };
  function renderSlices() {
    inheritedRow.innerHTML=(inheritedBadges() || '整条不限')+(spatial?'':button('data-edit-common','← 改整条'));
    updateSectionTabs();
    const matches=sliceMatcher(search.value);
    let limits;
    try {limits=subjectLimits.read();} catch { /* The common fields can still be incomplete. */ }
    const all=slices.map((item,index)=>({item,index,...summary(item,limits)}));
    const clock=sliceClockSummary(subject.layer,all.map(row=>row.piece));
    const sharedSearch=matches && limits?limitLabels(limits.conditions,limits.calendar,calendar).join(' '):'';
    const rows=all.filter(({name,conditions,index,item})=>!matches ||
      matches(name+' '+sharedSearch+' '+conditions.join(' ')+' '+materialNumber(lib,lib.fragments[item.id],'S'),index+1));
    visible=rows.map(r=>r.item);
    get('.lj-me-search').hidden=!slices.length && !search.value;
    get('[data-clear-search]').hidden=!search.value;
    get('[data-total]').hidden=!matches;
    get('[data-total]').textContent=(matches?rows.length+' / ':'')+slices.length+' 条';
    get('[data-common]').innerHTML=clock?conditionBadge(clock,all[0].piece,calendar):'';
    get('[data-bulk-tools]').hidden=slices.length<2;
    for (const btn of tools.querySelectorAll('[data-bulk]')) {
      const on=btn.dataset.bulk==='on';
      btn.textContent=(matches?'匹配项':'全部')+(on?'启用':'停用');
      btn.disabled=blocked() || !visible.some(item=>activeFor(item)!==on);
    }
    list.innerHTML=rows.map(({item,index,name,chars,piece,conditions,conflict},i)=>{
      const labels=conditions.filter(label=>label!==clock);
      if (!labels.length && !name && !clock) labels.push('无附加条件');
      const badges=labels.map(label=>conditionBadge(label,piece,calendar)).join('');
      return `<div data-slice-item="${esc(item.id)}"${item===lastSlice?' class="is-current"':''}>
        <span class="lj-me-rowtext">
          <button type="button" data-slice-open><small>#${index+1}</small><strong data-slice-caption>${esc(name)}</strong></button>
          ${badges}${conflict?'<span class="lj-me-review" title="'+esc(conflict)+'">⚠ 条件冲突</span>':''}
        </span>
        <small>${chars}</small>
        <div>${pieceSwitch('slice','第'+(index+1)+'条切片',activeFor(item),blocked())}
          ${rows.length>1 ? button('data-up aria-label="上移切片"'+(i?'':' disabled'),'↑')+button('data-down aria-label="下移切片"'+(i<rows.length-1?'':' disabled'),'↓') : ''}
          ${button('data-edit-slice aria-label="编辑切片"','编辑')}${button('data-slice-remove aria-label="删除切片"','删除')}</div>
      </div>`;
    }).join('') || (matches ? '<p>没有匹配的切片</p>' : '');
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
    updateSectionTabs();
  }
  // LJ-PILOT-EVENT-LEAD · 按保存时的会期检查新片与原片，回到原片时不替作者选条件。
  function sliceLead(item){
    if(!eventControls || !fields.leadDays || !fields.schedule)return;
    const source=item.source.id?item.source:draft.sample;
    const edits=eventControls.changed();
    let event=source;
    if(edits.schedule!==undefined || edits.leadDays!==undefined){
      try {event=applyEventChanges(source,calendar,edits);}
      catch(error){return {issue:error.message,field:error.message.includes('预热天数')?'leadDays':'schedule'};}
    }
    try {return {days:currentLead(),dated:Boolean(event.calendar?.start)};}
    catch(error){return {issue:error.message,field:'leadDays'};}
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
    const lead=sliceLead(item);
    activeSlice=sliceEntry(doc,item,draft,calendar,blocked(),inheritedScope(),slices.indexOf(item)+1,lead,lib,inheritedBadges(),ui,fields.regionId?.value);
    lastSlice=item;
    pane.replaceChildren(activeSlice.row);
    updatePiece(get('[data-me-switch=active]'),get('[data-active-label]'));
    const editWhole=event=>{
      const top=pane.scrollTop;
      const problem=activeSlice.problemField;
      showSubject();
      setResume({item,top});
      const field=event.currentTarget.dataset.editEvent;
      if(field){
        showPage(field,false);
        const add=get('[data-condition-add="'+field+'"]:not([hidden])');
        if(add && !get('[data-condition-undo="'+field+'"]:not([hidden])'))add.click();
        return;
      }
      showPage('settings',false);
      const panel=get('[data-rule-block=subject]');
      panel.open=true;
      align(panel);
      const target=conditionTarget(panel,problem,true);
      const missing=panel.querySelector('[aria-invalid=true]');
      if (target) revealCondition(target);
      else if (missing) {
        missing.focus({preventScroll:true});
        bringIntoEditor(missing);
        pointNext(missing);
      } else panel.querySelector('summary').focus({preventScroll:true});
    };
    for(const link of activeSlice.row.querySelectorAll('[data-edit-subject],[data-edit-event]'))link.onclick=editWhole;
    updateReview();
    pane.scrollTop=0;
    const i=visible.indexOf(item);
    prev.hidden=next.hidden=visible.length<2;
    get('[data-slice-position]').hidden=visible.length<2 && !search.value;
    prev.disabled=i<=0;
    next.disabled=i>=visible.length-1;
    get('[data-slice-position]').textContent=(search.value?'#'+(slices.indexOf(item)+1)+' · 匹配 ':'')+(i+1)+' / '+visible.length;
    activeSlice.heading.focus({preventScroll:true});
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

  function snapshot() {
    const values={settings:[enabled(),region?.mode,venues?.(),priority?.read(),gate,links?.read()],base:[baseEnabled()],slices:slices.map(item=>[item.id,item.edit,item.changes])};
    for(const section of scroller.querySelectorAll('[data-me-section]')) {
      for(const el of section.querySelectorAll('[name]')) {
        values[section.dataset.meSection].push(el.type==='checkbox' || el.type==='radio'?el.checked:el.value);
      }
    }
    return Object.fromEntries(Object.entries(values).map(([id,items])=>[id,JSON.stringify(items)]));
  }
  let initial=snapshot();
  let dirty=false;
  function updateTabs() {
    const current=snapshot();
    let changed=false;
    for (const tab of tabs.children) {
      const id=tab.dataset.jump, edited=current[id]!==initial[id];
      if (edited && !tab.classList.contains('is-changed') && tab.getAttribute('aria-pressed')==='false' && !tabs.hidden) showChange(tab);
      tab.classList.toggle('is-changed',edited);
      changed ||= edited;
    }
    const required=[], blank=!title.value.trim();
    if(blank)required.push('名称');
    if(!spatial && !fields.regionId.value)required.push('适用地区');
    if((spatial || !isFolder()) && get('[data-me-section=settings] .lj-me-missing'))required.push('起止');
    if(!spatial && !isFolder() && get('[data-venue-editor] [name=venueArea][aria-invalid=true]'))required.push('所在地区');
    const label=get('[data-title-mark]'), message=get('[data-basic-feedback]');
    const parent=lib.categories[fields.parentId.value]?.name || MATERIAL_LAYER_LABELS[subject.layer];
    const scope=spatial ? (fields.parentId.value?'上级 · '+parent:parent+'顶层') :
      (region.mode==='inherit'?'沿用 · ':'')+(fields.regionId.selectedOptions[0]?.text || '');
    const text=required.length?'缺'+required.join('、'):scope;
    const settingsTab=message.closest('button');
    if(message.dataset.text && text!==message.dataset.text)showChange(settingsTab);
    message.dataset.text=text;
    settingsTab.setAttribute('aria-description',text);
    settingsTab.title=text;
    message.classList.toggle('is-required',Boolean(required.length));
    const headline=get('[data-me-title]'), prefix=get('.lj-me-title-kind');
    const name=title.value.trim() || (draft.creating?'在「'+parent+'」中新增':subject.name);
    headline.textContent=headline.title=name;
    prefix.textContent=draft.creating && opts.localEnvironment?.copy?'另存为本地稿 · ':blank && draft.creating?'':(draft.creating?'新增':'编辑')+(isFolder()?'目录':'词条')+' · ';
    label.textContent=blank?'必':'✓';
    label.classList.toggle('is-filled',!blank);
    if(!blank) title.removeAttribute('aria-invalid');
    return changed;
  }
  function updated() {
    activeSlice?.capture();
    if(spatial){
      const next=mayUseType(fields.body.value,slices);
      if(next!==typeHeading){typeHeading=next;updateFields();}
    }
    updateReview();
    updateControls();
    const rules=subjectLimits.update();
    eventControls?.describeReferences?.(rules?.conditions);
    baseLimits?.update();
    venueSummary();
    regionReview();
    warning?.();
    const now=updateTabs();
    alert.textContent='';
    status.innerHTML=now?'● 未保存<span class="lj-me-shortcut"> · Ctrl+S 保存</span>':draft.creating?'尚未创建':'已保存';
    writerActions(get('[data-me-stay]'),get('[data-me-discard]'),now,!get('[data-basic-feedback]').classList.contains('is-required'));
    status.classList.toggle('is-dirty',now);
    dirty=now;
    markDraft();
  }
  function markDraft(){
    marker.update({id:node.id,creating:draft.creating,folder:isFolder(),name:title.value,dirty,
      parent:lib.categories[fields.parentId.value]?.name || MATERIAL_LAYER_LABELS[subject.layer],
      info:!spatial && isFolder()?'目录夹':opts.localEnvironment && slices.length?'正文 '+count(fields.body.value)+' · 切片 '+slices.length+' 片':count(fields.body.value)});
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
    if (!name) {
      showSubject();showPage('settings',false);
      title.setAttribute('aria-invalid','true');
      title.focus({preventScroll:true});bringIntoEditor(title.closest('label'));pointNext(title);
      throw Error('请填写名称');
    }
    const edit={...subject,name,kind:kind?.value || subject.kind,parentId:fields.parentId.value || null};
    if (edit.subjectConditions) edit.subjectConditions=activeConditions(edit.subjectConditions);
    if(chosenCalendar && !isFolder())edit.calendarRealmId=chosenCalendar.realmId;
    if (enabled()!==draft.enabled) edit.enabled=enabled();
    if (draft.fresh || baseEnabled()!==draft.baseEnabled) edit.baseEnabled=baseEnabled();
    if (spatial) {
      try {edit.badgeText=badge();}
      catch (error) {showSubject();showPage('settings');fields.badgeText.focus();throw error;}
      if (fields.expansionTag) edit.expansionTag=fields.expansionTag.value.trim();
      if (priority) edit.priorityKeywords=priority.read();
    } else {
      edit.regionId=fields.regionId.value;
      edit.inheritRegion=region.follows;
      if (!edit.regionId) {
        showSubject();showPage('settings');region.focus();
        throw Error(region.mode==='direct'?'请至少选择一个地区或地点':'请选择地区组合、指定地区或不限地区');
      }
      if (region.direct) edit.directRegion=region.direct;
      if (fields.transitionMinutes) {
        const value=fields.transitionMinutes.value;
        edit.transitionMinutes=value===''?null:Number(value);
        if (fields.transitionMinutes.validity.badInput || value && (!Number.isInteger(edit.transitionMinutes) || edit.transitionMinutes<0)) {
          showSubject();showPage('settings');fields.transitionMinutes.focus();throw Error('切片时段衔接请填 0 或正整数分钟，留空继承上级');
        }
      }
      if (subject.layer==='EV') {
        const lead=edit.kind==='folder'?fields.folderLeadDays:fields.leadDays;
        if(lead && !lead.validity.valid){
          showSubject();showPage('settings',false);lead.closest('details').open=true;lead.focus();
          throw Error('节前预热天数请填 0 至 15 的整数，或留空沿用上级');
        }
        if(edit.kind==='folder')edit.eventLeadDays=readEventLead(lead?.value);
      }
      if (fields.wakeMode) edit.wakeMode=fields.wakeMode.value;
      if (edit.kind==='folder') {
        if (slices.length || readBody().trim()) {
          const leaf=get('[name=kind][value=leaf]');
          if (leaf) {bringIntoEditor(leaf.closest('fieldset'));pointNext(leaf.nextElementSibling);}
          throw Error('目录不存正文或切片，请切回独立词条');
        }
        return {edit};
      }
    }
    edit.headingMode=fields.headingMode.value;
    edit.displayTitle=displayTitle();
    edit.activationKeywords=lines(fields.activationKeywords.value);
    if (requiredWord) edit.keywordGate=gate;
    if (links) edit.keywordSliceIds=links.read();
    if(types) edit.venueTypeIds=types();
    const common=subjectLimits.apply();
    if (common) {
      edit.subjectConditions=common.conditions;
      edit.subjectCalendar=common.calendar || {};
    }
    const baseRules=baseLimits?.apply() || (draft.fresh && draft.entry?.base);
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
        const problem=activeSlice.row.querySelector('[aria-invalid=true]') ||
          activeSlice.row.querySelector('[data-local-venue]:not([hidden]) [data-add-venue]') ||
          activeSlice.row.querySelector('[data-condition]:not([hidden]) :is(input,select,textarea)') || activeSlice.heading;
        problem.focus({preventScroll:true});bringIntoEditor(problem);pointNext(problem);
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
        const field=panel.querySelector('[name=venueArea][aria-invalid=true]') || panel.querySelector('[data-add-venue]');
        field.focus({preventScroll:true});bringIntoEditor(field);pointNext(field);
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
  get('[data-me-discard]').onclick=actions.back;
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
    return {page,views,positions:{...positions,[page]:activeSlice?scrollTop:scroller.scrollTop},scrollTop,paneTop:pane.scrollTop,
      query:search.value,lastId:lastSlice?.id,resumeTop:resume?.top,activeId:activeSlice?.item.id,matchIds:visible.map(item=>item.id),name:current?.name,index,
      start:current?.selectionStart,end:current?.selectionEnd,fieldTop:current?.scrollTop,
      openLimits:[...scroller.querySelectorAll('[data-rule-block][open]')].map(panel=>panel.dataset.ruleBlock),
      compare:Boolean((activeSlice?.row || scroller).querySelector('[data-compare][open]'))};
  }
  return {
    refreshContext(lookup){
      markDraft();
      if(!lookup)return;
      const next=lookup(node.id,draft.creating);
      if(next===opts.blockedBy)return;
      opts.blockedBy=next;
      updateControls();
      if(!activeSlice && page==='slices')renderSlices();
    },
    confirmLeave:()=>confirmEditorExit(ui,form),
    dirty(){
      activeSlice?.capture();
      const values=snapshot();
      return Object.keys(values).some(id=>values[id]!==initial[id]);
    },
    read,remember,focusId:()=>lastSlice?.id,
    saved:()=>{
      for(const memory of [views.auto,views.keywords,views.subject,views.event,views.base,...views.slices.values()])
        for(const slot of memory.values()) delete slot.before;
      initial=snapshot();updated();
    },
    saveControl:()=>get('[data-me-stay]'),
    busy:value=>{form.inert=value;},
    error:message=>{alert.textContent=message;status.textContent='';},
    remove:()=>{marker.clear();region?.destroy();doc.removeEventListener('keydown',keydown,true);form.remove();},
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
      } else if (!form.dirty() && (savedId || !draft.creating)) {
        if (stay) {
          ui.notify?.('当前词条已是最新保存状态','',form.saveControl(),'已保存');
          return true;
        }
        close();
        if(redirect)await opts.onClose?.(savedId,form.focusId());
        return true;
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
          id=await saveEnvironmentDraft(ui,draft.fresh || draft,edit,input.eventChanges,opts.localEnvironment?.save);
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
            canRestore:updated.canRestore ?? !isUserCategory(updated.categoryId)};
          form.remove();
          mount(host,updated,current,next,id);
        }
        ui.notify?.('已保存','',active?.form.saveControl());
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
    ui.notify?.(restore?'已恢复原设置'+(draft.spatial || draft.subject.kind!=='folder'?'和原文':''):'已保存');
    return true;
  }
  async function leave(redirect=false) {
    if (busy) return false;
    if (!active) {request++;return true;}
    const {form,opts,savedId}=active;
    if (form.dirty()) {
      const result=await form.confirmLeave();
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
      back:()=>leave(true),restore:()=>commit(true,true)});
    active={host,node,opts,draft,form,savedId};
  }
  async function open(host,node,opts={}) {
    if (!host || !node || interfaceMode(ui)==='simple' || active && !await leave()) return false;
    const ticket=++request;
    let draft=await readMaterialDraft(ui,node,Boolean(opts.creating),isUserCategory(node.categoryId));
    if (draft.creating && opts.localEnvironment?.copy)
      draft=await copyLocalEnvironmentDraft(ui,draft,opts.localEnvironment.copy);
    if (ticket!==request) return false;
    if (draft.creating && opts.localEnvironment) draft.subject.kind='leaf';
    else if (draft.creating && (opts.initialKind==='folder' || opts.initialKind==='leaf')) draft.subject.kind=opts.initialKind;
    const doc=host.ownerDocument;
    let link=doc.getElementById('lj-material-editor-style');
    if (!link) {
      link=doc.createElement('link');
      link.id='lj-material-editor-style';
      link.rel='stylesheet';
      link.href=new URL('./material-editor.css',import.meta.url).href;
      const ready=new Promise(resolve=>{link.onload=link.onerror=resolve;});
      doc.head.append(link);
      await ready;
      if (ticket!==request) return false;
    }
    mount(host,node,draft,{...opts,heightSession:{}});
    return true;
  }
  return {open,leave:()=>leave(),isOpen:()=>Boolean(active),isDirty:()=>Boolean(active?.form.dirty()),save,
    refreshContext:lookup=>active?.form.refreshContext(lookup)};
}
