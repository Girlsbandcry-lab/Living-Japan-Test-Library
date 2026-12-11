import {confirmTextDraftExit, esc, pulseCue} from './dom.js';
import {bindSpatialBadgeField} from './place-type-icon.js';
import {openRealmCalendarEditor} from './realm-calendar-editor.js';
import {environmentConditionForm} from './environment-condition-editor.js';
import {emissionOptions, lines, materialDraftCalendar, readMaterialDraft, regionOptions, same, saveEnvironmentDraft, valuesOf, wakeOptions} from './material-editor-data.js';
import {categoryPath, materialCategoryNodeId} from '../src/material-library.js';
import {MATERIAL_LAYER_LABELS} from '../src/material-catalog.js';
import {canonicalPlaceTypeNode} from '../src/place-taxonomy-v3.js';
import {isLivingBeltType, spatialMaterialCategory} from '../src/spatial-place-types.js';
import {calendarWeekChoices} from '../src/material-conditions.js';
import {environmentSubjectName} from '../src/environment-material-subjects.js';
import {interfaceMode} from '../src/ui-preferences.js';

const options=(rows,selected)=>rows.map(({value,label})=>`<option value="${esc(value)}"${value===selected?' selected':''}>${esc(label)}</option>`).join('');
const button=(attr,label)=>`<button type="button" ${attr}>${esc(label)}</button>`;
const input=(id,label,value='',extra='')=>`<label>${label}<input name="${id}" value="${esc(value)}" autocomplete="off" ${extra}></label>`;
const select=(id,label,items,value,extra='')=>`<label>${label}<select name="${id}" ${extra}>${options(items,value)}</select></label>`;
const area=(id,label,extra='')=>`<label>${label}<textarea name="${id}" rows="2" ${extra}></textarea></label>`;
const headings=[{value:'formal',label:'展示全名'},{value:'category',label:'按分类名合并'},{value:'none',label:'隐藏标题'}];
const count=text=>Array.from(String(text || '').trim()).length+'字';

function parentChoices(lib,draft) {
  const {subject,spatial}=draft;
  const rows=Object.values(lib.categories), parents=new Set(rows.map(row=>row.parentId));
  const populated=new Set(), directories=new Set();
  if (!spatial) for (const item of Object.values(lib.fragments || {})) {
    const cat=lib.categories[item.categoryId];
    if (cat?.layer!==subject.layer) continue;
    populated.add(cat.id);
    if (environmentSubjectName(cat,item)!==cat.name) directories.add(cat.id);
  }
  const choices=[{value:'',label:MATERIAL_LAYER_LABELS[subject.layer]+'（顶层）'}];
  for (const row of rows) {
    if (row.layer!==subject.layer || (row.nodeRole==='material_tag')!==(subject.nodeRole==='material_tag')) continue;
    const folder=spatial ? row.spatialKind==='folder' : row.environmentKind==='folder' || directories.has(row.id) ||
      (!row.parentId || !populated.has(row.id)) && row.environmentKind!=='subject';
    if (!folder && !parents.has(row.id) && row.id!==subject.parentId) continue;
    const path=categoryPath(lib,row.id);
    if (path.some(part=>part.id===subject.id)) continue;
    choices.push({value:row.id,label:path.map(part=>part.name).join(' › ')});
  }
  return choices;
}

function parentField(lib,draft) {
  const {subject,sharedDirectory,regions,originalParent,category}=draft;
  const label=sharedDirectory?'共用目录「'+esc(category.name)+'」的上级目录':'上级目录';
  const field=select('parentId',label,parentChoices(lib,draft),subject.parentId || '');
  if (draft.creating || draft.spatial) return field;
  const canRestore=originalParent!==undefined && originalParent!==subject.parentId;
  const affected=regions.map(row=>row.label).join('、');
  const impact=affected && (sharedDirectory || regions.length>1) ? '会一起移动的地区 · '+esc(affected) : '';
  if (!impact && !canRestore) return field;
  return `<div class="lj-me-wide">${field}
    ${impact?'<small data-move-impact>'+impact+'</small>':''}
    ${button('data-cancel-move hidden','取消移动')}
    ${canRestore?button('data-restore-parent','恢复原厂归属'):''}
  </div>`;
}

function conditionControls(host,model,changes={}) {
  const rows=model.fields, values={...valuesOf(rows),...changes};
  const weekdays=calendarWeekChoices().map(([value,label])=>({value:String(value),label}));
  const months=Array.from({length:12},(_,i)=>({value:String(i+1),label:(i+1)+'月'}));
  host.innerHTML=rows.map(field=>{
    const {id,label,multiple,pillToggle,half,type,placeholder}=field;
    const value=values[id], attrs=`placeholder="${esc(placeholder)}"`;
    if (pillToggle || multiple) {
      const items=pillToggle==='months'?months:pillToggle==='weekdays'?weekdays:field.options;
      const active=new Set(Array.isArray(value) ? value.map(String) : String(value || '').split(/[,，、\s]+/u));
      return `<fieldset data-checks="${id}"><legend>${esc(label)}</legend>
        <div>${items.map(item=>`<label><input type="checkbox" name="${id}" value="${esc(item.value)}"${active.has(item.value)?' checked':''}><span>${esc(item.label)}</span></label>`).join('')}</div></fieldset>`;
    }
    const control=field.options ? select(id,label,field.options,value) :
      field.multiline ? area(id,label,attrs) : input(id,label,value,attrs+(type?' type="'+type+'"':'')+(id==='leadDays'?' min="0" max="14"':''));
    return half ? control : `<div class="lj-me-wide">${control}</div>`;
  }).join('');
  for (const area of host.querySelectorAll('textarea')) area.value=values[area.name] || '';
  const field=id=>host.querySelector('[name="'+id+'"]');
  function read() {
    const result={};
    for (const {id,multiple,pillToggle} of rows) {
      if (!multiple && !pillToggle) result[id]=field(id).value;
      else {
        const all=[...host.querySelectorAll('[name="'+id+'"]:checked')].map(input=>input.value);
        result[id]=multiple?all:all.join(pillToggle==='months'?'、':',');
      }
    }
    return result;
  }
  host.onchange=event=>{
    const id=event.target.name;
    if (!['timePreset','startTime','endTime'].includes(id)) return;
    const updated=model.onFieldChange(id,read());
    for (const [name,value] of Object.entries(updated)) field(name).value=value;
  };
  const initial=read();
  function changed() {
    const values=read();
    return Object.fromEntries(Object.entries(values).filter(([id,v])=>!same(initial[id],v) || Object.hasOwn(changes,id)));
  }
  return {changed,apply:()=>Object.keys(changed()).length ? model.apply(read()) : null};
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

function sliceEntry(doc,piece,version,{spatial,subject},spec) {
  const row=doc.createElement('details');
  row.dataset.sliceRow=piece.id || crypto.randomUUID();
  row.innerHTML=`<summary><span data-slice-caption>${esc(piece.title || '新切片')}</span>
      <span class="lj-me-count" data-chars></span>
      ${button('data-up aria-label="上移切片"','↑')}${button('data-down aria-label="下移切片"','↓')}${button('data-slice-remove','删除')}
    </summary>
    <div class="lj-me-fields">
      ${piece.scopeNote ? `<div class="lj-me-wide"><label class="lj-me-scope"><input type="checkbox" name="scopeEnabled" ${piece.enabled?'checked':''}>按需选挂 · ${esc(piece.scopeNote)}</label></div>` : ''}
      <label class="lj-me-wide">切片短名<input data-slice-title name="sliceTitle" autocomplete="off" value="${esc(piece.title)}"></label>
      ${spatial?'<div class="lj-me-wide">'+area('sliceKeywords','场内有效触发词（每行一个）')+'</div>':''}
      <label class="lj-me-wide">切片正文<textarea name="sliceBody" rows="4" data-slice-body></textarea></label>
      ${button('data-restore-body','恢复此段原厂正文')}
      <div class="lj-me-fields lj-me-wide" data-conditions></div>
    </div>`;
  const find=selector=>row.querySelector(selector);
  const title=find('[data-slice-title]'), keywords=find('[name=sliceKeywords]');
  if (keywords) keywords.value=(piece.activationKeywords || []).join('\n');
  title.oninput=()=>{find('[data-slice-caption]').textContent=title.value.trim() || '新切片';};
  const readBody=proseEditor(row,piece.body,version);
  let conditions;
  function configure(calendar) {
    const form=environmentConditionForm(piece,subject.layer,calendar,{part:'slice'});
    conditions=conditionControls(find('[data-conditions]'),form,conditions?.changed());
  }
  configure(spec);
  function read() {
    try {
      if (!title.value.trim()) throw Error('请填写切片短名');
      const updated=conditions.apply();
      const result={...(updated || piece),title:title.value.trim(),body:readBody()};
      if (keywords) result.activationKeywords=lines(keywords.value);
      if (piece.scopeNote) result.enabled=find('[name=scopeEnabled]').checked;
      return result;
    } catch(error) {
      row.open=true;
      title.focus();
      throw error;
    }
  }
  return {row,configure,read};
}

function formMarkup(draft,lib,node,canRestore) {
  const {subject:s,spatial,creating}=draft, {layer}=s;
  const hasChildren=s.id && Object.values(lib.categories).some(row=>row.parentId===s.id);
  const title=creating ? '在「'+(node.name || draft.category?.name || MATERIAL_LAYER_LABELS[layer])+'」中新增' :
    '编辑'+(s.kind==='folder'?'目录':'词条')+' · '+s.name;
  const kinds=[{value:'leaf',label:'独立词条'},{value:'folder',label:'目录夹'}];
  const fieldName=input('name','名称',s.name);
  const tagAllowed=spatial && !isLivingBeltType(s.id);
  return `<header>${button('data-me-back','← 返回详情')}<strong>${esc(title)}</strong><button type="submit" class="primary" data-me-save>保存</button></header>
    <div class="lj-me-scroll">
      <section><h3>归属与唤醒设置</h3>
        <div class="lj-me-fields">
          ${(creating || spatial) ? select('kind','类型',kinds,s.kind,hasChildren?'disabled':'') : ''}
          ${fieldName}
          ${parentField(lib,draft)}
          ${spatial ? input('badgeText','图标缩略字（1～3 字）',s.badgeText) : select('semanticEmission','轻语义发树方式',emissionOptions,s.semanticEmission)}
          ${tagAllowed ? input('expansionTag','<span>展开归纳签 <small data-tag-source></small></span>',s.expansionTag) : ''}
        </div>
        <div data-subject class="lj-me-fields">
          ${!spatial ? `<div class="lj-me-region">${select('regionId','适用地区',regionOptions(lib),s.regionId)}${button('data-me-calendar','设置地区历法')}</div>` : ''}
          ${layer==='TN'?select('wakeMode','唤醒方式',wakeOptions,s.wakeMode):''}
          ${select('headingMode','提示词标题显示方式',headings,s.headingMode || 'category')}
          ${input('displayTitle','提示词展示全名',s.displayTitle,'placeholder="留空沿用主体名"')}
          <div class="lj-me-wide">${area('activationKeywords','独立有效词（每行一个）')}</div>
          ${layer==='EV'?'<details class="lj-me-wide" data-event-fold open><summary>会期与举办场馆</summary><div class="lj-me-fields" data-event-fields></div></details>':''}
        </div>
      </section>
      <section data-subject data-base-card>
        <h3><span data-base-label></span><span class="lj-me-count" data-chars></span>${button('data-restore-body','恢复此段原厂正文')}</h3>
        <textarea rows="5" name="body" aria-label="基底正文" placeholder="可留空"></textarea>
      </section>
      <section data-subject>
        <h3>条件切片<span class="lj-me-count" data-total></span>${button('data-slice-add','＋ 新增条件切片')}</h3>
        <div data-slice-list></div>
      </section>
    </div>
    <footer>
      <div><span role="status"></span><span role="alert"></span></div>
      ${button('data-me-discard','放弃修改')}${canRestore?button('data-restore-all','恢复原厂'):''}<button type="submit" class="primary">保存</button>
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
  const badge=spatial && bindSpatialBadgeField(form,()=>subject.nodeRole!=='material_tag' && !fields.parentId.value && !canonicalPlaceTypeNode(subject.id));
  const isFolder=()=>(kind?.value || subject.kind)==='folder';
  function updateFields() {
    const folder=isFolder();
    const cancelMove=get('[data-cancel-move]'),restoreParent=get('[data-restore-parent]');
    if (cancelMove) cancelMove.hidden=fields.parentId.value===(subject.parentId || '');
    if (restoreParent) restoreParent.disabled=fields.parentId.value===(draft.originalParent || '');
    get('[data-base-label]').textContent=folder?'泛类兜底正文':'常设基底正文';
    if (!spatial) {
      fields.semanticEmission.closest('label').hidden=!folder;
      for (const element of form.querySelectorAll('[data-subject]')) element.hidden=folder;
    }
    const categoryTitle=spatial && subject.headingMode==='category' && subject.displayTitle && fields.headingMode.value==='category';
    fields.displayTitle.closest('label').hidden=fields.headingMode.value!=='formal' && !categoryTitle;
    if (fields.expansionTag) {
      const parent=spatialMaterialCategory(lib.categories,fields.parentId.value);
      const tag=fields.expansionTag;
      tag.closest('label').hidden=Boolean(parent?.pathIds.some(isLivingBeltType));
      const inherited=parent?.authoredExpansionTag;
      const fallback=(!draft.creating && draft.category?.defaultExpansionTag) ||
        parent?.pathIds.map(id=>lib.categories[id].defaultExpansionTag).findLast(Boolean);
      tag.placeholder=inherited || fallback || title.value.trim() || '留空沿用上级归纳签或分类名';
      get('[data-tag-source]').textContent=tag.value.trim() ? '自定' : inherited ? '继承上级' : fallback ? '默认' : '沿用分类名';
    }
  }
  if (fields.expansionTag) {
    fields.expansionTag.oninput=updateFields;
    title.addEventListener('input',updateFields);
  }
  if (kind) kind.onchange=updateFields;
  function moveTo(parentId) {
    fields.parentId.value=parentId || '';
    fields.parentId.dispatchEvent(new Event('change',{bubbles:true}));
  }
  const cancelMove=get('[data-cancel-move]'),restoreParent=get('[data-restore-parent]');
  if (cancelMove) cancelMove.onclick=()=>moveTo(subject.parentId);
  if (restoreParent) restoreParent.onclick=()=>moveTo(draft.originalParent);
  fields.parentId.onchange=updateFields;
  fields.headingMode.onchange=updateFields;
  fields.activationKeywords.value=(subject.activationKeywords || []).join('\n');
  updateFields();

  const readBody=proseEditor(get('[data-base-card]'),subject.body,draft.baseVersion);
  const readers=new WeakMap();
  let eventControls, calendar;
  function configure() {
    calendar=materialDraftCalendar(ui.engine.data,draft,fields.regionId?.value);
    if (subject.layer==='EV') {
      const model=environmentConditionForm(draft.sample,'EV',calendar,{part:'event'});
      eventControls=conditionControls(get('[data-event-fields]'),model,eventControls?.changed());
    }
    for (const row of list.children) readers.get(row).configure(calendar);
  }
  configure();
  if (!spatial) {
    fields.regionId.onchange=configure;
    get('[data-me-calendar]').onclick=async()=>{
      if (await openRealmCalendarEditor(ui,fields.regionId.value)) configure();
    };
  }

  function focusSlice(row) {
    if (!row) return;
    row.querySelector('[data-slice-title]').focus({preventScroll:true});
    const scroller=get('.lj-me-scroll');
    const align=()=>{
      if (row.isConnected) scroller.scrollTop+=row.getBoundingClientRect().top-scroller.getBoundingClientRect().top-8;
    };
    align();
    const style=doc.getElementById('lj-material-editor-style');
    if (style && !style.sheet) style.addEventListener('load',align,{once:true});
  }
  function appendPiece(piece,open) {
    const item=sliceEntry(doc,piece,draft.versions.get(piece.id),draft,calendar);
    readers.set(item.row,item);
    item.row.open=Boolean(open);
    list.append(item.row);
    return item.row;
  }
  function syncOrder() {
    get('[data-total]').textContent=list.children.length+' 条';
    for (const row of list.children) {
      row.querySelector('[data-up]').disabled=!row.previousElementSibling;
      row.querySelector('[data-down]').disabled=!row.nextElementSibling;
    }
  }
  for (const piece of subject.slices) appendPiece(piece,opts.focusSlice && piece.id===opts.focusSlice);
  syncOrder();

  const snapshot=()=>JSON.stringify([[...list.children].map(row=>row.dataset.sliceRow),[...new FormData(form)]]);
  const initial=snapshot();
  let dirty=false;
  function updated() {
    const now=initial!==snapshot();
    alert.textContent='';
    status.textContent=now?'● 有未保存修改 · Ctrl+S 保存':'已是最新保存';
    if (now && !dirty) pulseCue(status);
    status.classList.toggle('is-dirty',now);
    dirty=now;
  }
  updated();
  form.addEventListener('input',updated);
  form.addEventListener('change',updated);
  addButton.onclick=()=>{
    const row=appendPiece({title:'',body:'',conditions:{}},true);
    syncOrder();
    updated();
    focusSlice(row);
  };
  list.onclick=event=>{
    const target=event.target.closest('button[data-up],button[data-down],button[data-slice-remove]');
    if (!target) return;
    event.preventDefault();
    const row=target.closest('[data-slice-row]');
    if (target.hasAttribute('data-slice-remove')) {
      const focus=(row.nextElementSibling || row.previousElementSibling)?.querySelector('summary');
      row.remove();
      (focus || addButton).focus();
    } else {
      if (target.hasAttribute('data-up')) row.previousElementSibling.before(row);
      else row.nextElementSibling.after(row);
      row.querySelector('summary').focus();
    }
    syncOrder();
    updated();
  };
  function read() {
    const name=title.value.trim();
    if (!name) {title.focus(); throw Error('请填写名称');}
    const edit={...subject,name,kind:kind?.value || subject.kind,parentId:fields.parentId.value || null};
    if (spatial) {
      edit.badgeText=badge();
      if (fields.expansionTag) edit.expansionTag=fields.expansionTag.value.trim();
    } else {
      edit.semanticEmission=fields.semanticEmission.value;
      edit.regionId=fields.regionId.value;
      if (fields.wakeMode) edit.wakeMode=fields.wakeMode.value;
      if (edit.kind==='folder') return {edit};
    }
    edit.headingMode=fields.headingMode.value;
    edit.displayTitle=edit.headingMode!=='formal' && edit.headingMode!==subject.headingMode ? '' : fields.displayTitle.value.trim();
    edit.activationKeywords=lines(fields.activationKeywords.value);
    edit.body=readBody();
    edit.slices=Array.from(list.children,row=>readers.get(row).read());
    if (eventControls) {
      try {eventControls.apply();}
      catch (error) {get('[data-event-fold]').open=true;get('[name=schedule]').focus();throw error;}
    }
    return {edit,eventChanges:eventControls?.changed()};
  }
  function keydown(event) {
    if (event.isComposing || !form.isConnected || doc.querySelector('dialog[open]')) return;
    const save=(event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='s';
    if (!save && event.key!=='Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (save) void actions.save();
    else void actions.back();
  }
  get('[data-me-back]').onclick=actions.back;
  get('[data-me-discard]').onclick=actions.discard;
  const restore=get('[data-restore-all]');
  if (restore) restore.onclick=actions.restore;
  form.onsubmit=event=>{event.preventDefault();void actions.save();};
  doc.addEventListener('keydown',keydown,true);
  if (opts.addSlice) addButton.click();
  else if (opts.focusBase) fields.body.focus();
  else if (opts.focusSlice) focusSlice(get('[data-slice-row][open]'));
  else title.focus({preventScroll:true});
  return {
    dirty:()=>dirty,read,
    busy:value=>{form.inert=value;},
    error:message=>{alert.textContent=message;status.textContent='';},
    remove:()=>{doc.removeEventListener('keydown',keydown,true);form.remove();},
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
  async function commit(redirect,restore=false) {
    if (!active || busy) return false;
    const {form,draft,node,opts}=active;
    busy=true;
    let id;
    try {
      if (restore) {
        id=await opts.onRestore(node);
        if (!id) return false;
      } else {
        const {edit,eventChanges}=form.read();
        form.busy(true);
        if (draft.spatial) {
          const saved=await ui.bridge.session.runtime.saveSpatialSubject(edit,draft.original);
          id=materialCategoryNodeId(saved.id);
        } else id=await saveEnvironmentDraft(ui,draft,edit,eventChanges);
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
    if (redirect) await opts.onClose?.(id);
    ui.notify?.(restore?'已恢复原厂':'已保存');
    return true;
  }
  async function leave(redirect=false,discard=false) {
    if (busy) return false;
    if (!active) {request++;return true;}
    const {form,opts}=active;
    if (form.dirty() && !discard) {
      const result=await confirmTextDraftExit(ui);
      if (result==='save') return commit(redirect);
      if (result!=='discard') return false;
    }
    close();
    if (redirect) await opts.onClose?.();
    return true;
  }
  const save=()=>commit(true);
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
    const form=attachForm(host,ui,node,draft,opts,{save,back:()=>leave(true),discard:()=>leave(true,true),restore:()=>commit(true,true)});
    active={node,opts,draft,form};
    return true;
  }
  return {open,leave:()=>leave(),isOpen:()=>Boolean(active),isDirty:()=>Boolean(active?.form.dirty()),save};
}
