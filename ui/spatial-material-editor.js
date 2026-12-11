import {esc} from './dom.js';
import {categoryPath} from '../src/material-library.js';
import {calendarWeekChoices, validateConditions} from '../src/material-conditions.js';
import {canonicalPlaceTypeNode} from '../src/place-taxonomy-v3.js';
import {bindSpatialBadgeField} from './place-type-icon.js';

const channelNames = {IN:'场馆与店铺', EX:'街区与户外'};
const option = (id,name,selected) => `<option value="${esc(id)}"${selected ? ' selected' : ''}>${esc(name)}</option>`;
const numericList = value => value.trim() ? [...new Set(value.trim().split(/[,，、\s]+/u).map(Number))] : [];

function parentOptions(library,subject) {
  const rows = Object.values(library.categories);
  const parents = new Set(rows.map(row => row.parentId));
  const items = rows.filter(row => row.layer === subject.layer
    && (row.nodeRole === 'material_tag') === (subject.nodeRole === 'material_tag')
    && (parents.has(row.id) || row.spatialKind === 'folder' || row.id === subject.parentId))
    .map(row => ({row,path:categoryPath(library,row.id)}))
    .filter(({path}) => !subject.id || !path.some(row => row.id === subject.id));
  return option('',channelNames[subject.layer] + '（顶层）',!subject.parentId)
    + items.map(({row,path}) => option(row.id,path.map(part => part.name).join(' › '),row.id === subject.parentId)).join('');
}

function choices(name, options, values = []) {
  return options.map(([value,label]) => `<label><input type="checkbox" name="${name}" value="${esc(value)}"${values.includes(value) ? ' checked' : ''}><span>${esc(label)}</span></label>`).join('');
}

function sliceEditor(slice, weatherOptions,calendarSpec) {
  const row = document.createElement('details');
  row.dataset.sliceRow = '';
  const c = slice.conditions || {};
  const weather = weatherOptions.map(({value,label}) => [value,label]);
  for (const key of c.weatherTypes || []) if (!weather.some(([id]) => id === key)) weather.push([key,key]);
  const listField = (key,label,placeholder) => `<label>${label}<input name="${key}" value="${esc((c[key] || []).join('、'))}" placeholder="${placeholder}"></label>`;
  row.innerHTML = `<summary><span data-slice-caption>${esc(slice.title || '新切片')}</span></summary>
    <div class="lj-spatial-slice-fields">
      ${slice.scopeNote ? `<label><span><input type="checkbox" data-slice-enabled ${slice.enabled ? 'checked' : ''}>启用此特色切片</span><small>${esc(slice.scopeNote)}</small></label>` : ''}
      <label>切片短名<input data-slice-title value="${esc(slice.title)}" placeholder="比如：平日晚间"></label>
      <div class="lj-spatial-pair"><label>开始时刻<input type="time" name="startTime" value="${esc(c.startTime)}"></label>
        <label>结束时刻<input type="time" name="endTime" value="${esc(c.endTime)}"></label></div>
      <fieldset class="lj-spatial-checks lj-spatial-weekdays"><legend>适用星期</legend>${choices('weekdays',calendarWeekChoices(calendarSpec),c.weekdays)}</fieldset>
      <details class="lj-spatial-more"${c.weatherTypes?.length || c.months?.length || c.daysOfMonth?.length || c.monthParts?.length || c.startDate ? ' open' : ''}><summary>天气与日期条件</summary>
        <fieldset class="lj-spatial-checks"><legend>适用天气</legend>${choices('weatherTypes',weather,c.weatherTypes)}</fieldset>
        <div class="lj-spatial-pair">${listField('months','适用月份','如 6、7、8')}${listField('daysOfMonth','每月适用日','如 5、15')}</div>
        <fieldset class="lj-spatial-checks"><legend>月内时段</legend>${choices('monthParts',[[0,'上旬'],[1,'中旬'],[2,'下旬']],c.monthParts)}</fieldset>
        <div class="lj-spatial-pair"><label>起始月日<input name="startDate" placeholder="12-20" value="${esc(c.startDate)}"></label>
          <label>结束月日<input name="endDate" placeholder="01-10" value="${esc(c.endDate)}"></label></div>
      </details>
      <label>切片正文<textarea rows="4" data-slice-body></textarea></label>
      <button type="button" class="lj-button" data-slice-remove>移除此切片</button>
    </div>`;
  const text = selector => row.querySelector(selector);
  const body = text('[data-slice-body]');
  body.value = slice.body || '';
  const initialBody = body.value;
  text('[data-slice-title]').oninput = event => { text('[data-slice-caption]').textContent = event.target.value || '新切片'; };
  text('[data-slice-remove]').onclick = () => {
    const next = row.nextElementSibling?.querySelector('summary') || row.previousElementSibling?.querySelector('summary') || row.closest('form').querySelector('[data-slice-add]');
    row.remove();
    next.focus();
  };
  function read() {
    const conditions = {...c};
    const checked = key => [...row.querySelectorAll(`[name="${key}"]:checked`)].map(input => input.value);
    // Preserve the order and absent fields of imported conditions the author left untouched.
    for (const key of ['weekdays','monthParts','weatherTypes','months','daysOfMonth']) {
      if (key==='weekdays' && !calendarWeekChoices(calendarSpec).length) continue;
      const values = ['months','daysOfMonth'].includes(key) ? numericList(text(`[name="${key}"]`).value)
        : key === 'weatherTypes' ? checked(key) : checked(key).map(Number);
      const previous = c[key] || [];
      if (values.length === previous.length && values.every(value => previous.includes(value))) continue;
      if (values.length) conditions[key] = values;
      else delete conditions[key];
    }
    for (const key of ['startDate','endDate','startTime','endTime']) {
      const value = text(`[name="${key}"]`).value.trim();
      if (value !== (c[key] || '')) {
        if (value) conditions[key] = value;
        else delete conditions[key];
      }
    }
    const title = text('[data-slice-title]').value.trim();
    if (!title) throw Error('请填写切片短名。');
    validateConditions(conditions,calendarSpec);
    return {...slice,title,body:body.value === initialBody ? (slice.body || '') : body.value,conditions,
      ...(slice.scopeNote && {enabled:text('[data-slice-enabled]').checked})};
  }
  return {row,read};
}

export function openSpatialMaterialEditor({library,subject,weatherOptions,calendarSpec,save,focusSlice,addSlice = false}) {
  if (document.querySelector('[data-spatial-editor]')) return;
  if (!document.getElementById('lj-spatial-material-style')) {
    const link = document.createElement('link');
    link.id = 'lj-spatial-material-style';
    link.rel = 'stylesheet';
    link.href = new URL('./spatial-material-editor.css',import.meta.url).href;
    document.head.append(link);
  }
  const dialog = document.createElement('dialog');
  dialog.dataset.spatialEditor = '';
  dialog.setAttribute('aria-labelledby','lj-spatial-editor-heading');
  const tags = subject.nodeRole === 'material_tag';
  const hasChildren = subject.id && Object.values(library.categories).some(row => row.parentId === subject.id);
  dialog.innerHTML = `<form novalidate>
    <header><h2 id="lj-spatial-editor-heading">${subject.id ? '编辑' : '新增'}${tags ? '街景素材' : '业态分类'}</h2><span>${channelNames[subject.layer]}</span></header>
    <div class="lj-spatial-scroll">
      <div class="lj-spatial-pair"><label>分类类型<select name="kind">${option('leaf',tags ? '素材标签' : '末梢细分类',!hasChildren && subject.kind !== 'folder')}${option('folder',tags ? '素材文件夹' : '业态分类文件夹',hasChildren || subject.kind === 'folder')}</select></label>
        <label>所属上级分类夹<select name="parentId">${parentOptions(library,subject)}</select></label></div>
      <label>分类名称<input name="name" autocomplete="off" required value="${esc(subject.name)}"></label>
      <label hidden>图标缩略字（选填，1～3 字）<input name="badgeText" autocomplete="off" value="${esc(subject.badgeText)}"></label>
      <label>展开归纳签 <span class="lj-spatial-optional">选填</span><input name="expansionTag" value="${esc(subject.expansionTag)}" aria-describedby="lj-spatial-tag-hint"></label>
      <small id="lj-spatial-tag-hint">例：咖啡和蛋糕、有live可以看。留空沿用上级归纳签或分类名。</small>
      <label><span data-base-label></span><textarea name="body" rows="4" placeholder="正文可留空"></textarea></label>
      <section class="lj-spatial-slices"><div class="lj-spatial-slice-head"><h3>条件切片</h3><button class="lj-button" type="button" data-slice-add>＋添加切片</button></div><div data-slice-list></div></section>
    </div>
    <footer><span role="alert"></span><button type="button" class="lj-button" data-spatial-cancel>取消</button><button type="submit" class="lj-button" data-spatial-save>保存</button></footer>
  </form>`;
  const form = dialog.querySelector('form');
  const fields = form.elements;
  const badgeText = bindSpatialBadgeField(form,()=>!tags && !fields.parentId.value && !canonicalPlaceTypeNode(subject.id));
  const body = fields.namedItem('body');
  body.value = subject.body || '';
  const initialBody = body.value;
  const kind = fields.namedItem('kind'), list = form.querySelector('[data-slice-list]');
  if (hasChildren) kind.querySelector('[value=leaf]').disabled = true;
  function showBaseLabel() {
    form.querySelector('[data-base-label]').textContent = kind.value === 'folder' ? '泛类兜底正文' : '常设基底正文';
  }
  kind.onchange = showBaseLabel;
  showBaseLabel();
  const readers = new WeakMap();
  function appendSlice(slice, expand) {
    const {row,read} = sliceEditor(slice,weatherOptions,calendarSpec);
    readers.set(row,read);
    list.append(row);
    row.open = Boolean(expand);
    return row;
  }
  for (const slice of subject.slices || []) appendSlice(slice,focusSlice && slice.id === focusSlice);
  function insertSlice() {
    const row = appendSlice({title:'',body:'',conditions:{}},true);
    row.querySelector('[data-slice-title]').focus();
  }
  form.querySelector('[data-slice-add]').onclick = insertSlice;
  let saving = false;
  return new Promise(resolve => {
    function close(result) {
      dialog.close();
      dialog.remove();
      resolve(result);
    }
    form.querySelector('[data-spatial-cancel]').onclick = () => { if (!saving) close(); };
    dialog.oncancel = event => { event.preventDefault(); if (!saving) close(); };
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving) return;
      const status = form.querySelector('[role=alert]');
      status.textContent = '';
      try {
        const name = fields.namedItem('name').value.trim();
        if (!name) { fields.namedItem('name').focus(); throw Error('请填写分类名称。'); }
        const slices = Array.from(list.children,row => {
          try { return readers.get(row)(); }
          catch (error) { row.open = true; row.querySelector('[data-slice-title]').focus(); throw error; }
        });
        saving = true;
        form.inert = true;
        const saved = await save({...subject,name,parentId:fields.namedItem('parentId').value || null,kind:kind.value,
          badgeText:badgeText(),expansionTag:fields.namedItem('expansionTag').value.trim(),body:body.value === initialBody ? (subject.body || '') : body.value,slices});
        close(saved);
      } catch (error) {
        status.textContent = error.message;
        saving = false;
        form.inert = false;
      }
    };
    document.body.append(dialog);
    dialog.showModal();
    if (addSlice) insertSlice();
    else if (focusSlice) list.querySelector('details[open]>summary')?.focus();
    else fields.namedItem('name').focus();
  });
}
