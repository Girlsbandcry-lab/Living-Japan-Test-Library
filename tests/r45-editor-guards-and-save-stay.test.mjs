import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

const layouts = ['desktop', 'portrait', 'mobile'];
const helpers = [
  'const check = (ok, message) => { if (!ok) throw Error(message); };',
  'const settle = () => new Promise(resolve => setTimeout(resolve, 0));',
  'const key = (node, key, options = {}) => node.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles:true, cancelable:true, ...options}));',
].join('\n');

// Each focus assertion needs its own active document, including the two narrow layouts.
async function checkEditorLayouts(t, imports, exercise) {
  const results = [];
  for (const layout of layouts) results.push(...await runLayoutCheck(t,[layout],imports,exercise));
  return results;
}

test('专属词条保护未保存表单、复制原地转正、连存与翻页', systemBrowser, async t => {
  const imports = "import {openPlaceExclusiveModal, requestLeavePlaceExclusiveModal} from '/src/place-exclusive-entries.js'; import {ask} from '/ui/dom.js';" + helpers;
  const results = await checkEditorLayouts(t, imports, async () => {
    const entity = {id:'08AKP', name:'验收地点'};
    const source = {id:'first', placeId:entity.id, title:'夏雨', body:'全文\n第二行', enabled:false,
      conditions:{months:[7], startTime:'18:00', endTime:'21:00'}, activationKeywords:['夏雨'], supersededEventIds:['demo-event']};
    let list = [source], writes = 0, refreshes = 0;
    const open = () => openPlaceExclusiveModal({doc:document, entity, duplicateFromId:source.id, existingEntries:list,
      ask, onSave:async rows => { list = rows; writes++; return rows; }, onAfterSave:() => { refreshes++; }});
    const root = () => document.querySelector('[data-lj-exclusive-modal]');
    const get = selector => root().querySelector('[data-ex-'+selector+']');
    const confirm = () => document.querySelector('dialog[open]');
    let result = open();
    check(get('title').value === '夏雨（副本）' && get('enabled').checked, '副本标题和启用状态');
    check(get('body').value === source.body && get('kw').value === '夏雨', '副本内容和触发词');
    get('cancel').click();
    check(await result === false && !writes && !root(), '取消未改副本无写入');
    result = open();
    const field = get('body');
    field.focus(); field.value = '副本未存';
    root().click();
    check(root()?.contains(field) && field.value === '副本未存' && !confirm(), '点击遮罩保留草稿');
    key(field,'Escape');
    check(confirm() && root(), '未存退出打开确认');
    check(key(confirm(),'Escape'), '确认框键盘事件未被父编辑器抢走');
    confirm().dispatchEvent(new Event('cancel',{cancelable:true})); await settle();
    check(!confirm() && root() && document.activeElement === field, '确认框 Esc 恢复编辑焦点');
    check(!key(field,'s',{ctrlKey:true}), 'Ctrl+S 接管浏览器快捷键');
    await settle();
    check(root() && list.length === 2 && writes === 1 && refreshes === 1, '首次保存留在窗内并通知底层');
    const copyId = list[1].id;
    check(copyId.startsWith('pex_') && source.body === '全文\n第二行' && list[0].enabled === false, '另建 ID 并保留原稿');
    check(list[1].supersededEventIds.includes('demo-event') && list[1].conditions.months.includes(7), '副本保留节庆替代关系和条件');
    get('save-stay').click(); await settle();
    check(writes === 1 && list.length === 2, '未改再次保存不写入');
    get('title').value = '改名后';
    check(!key(get('title'),'s',{metaKey:true}), 'Cmd+S 保存'); await settle();
    check(list.length === 2 && list[1].id === copyId && list[1].title === '改名后' && refreshes === 2, '连续保存更新同一条');
    get('body').value = '翻页前草稿';
    root().querySelector('[data-ex-nav="prev"]').click();
    confirm().querySelector('[data-choice="cancel"]').click(); await settle();
    check(get('body').value === '翻页前草稿', '继续编辑后保留旧稿');
    root().querySelector('[data-ex-nav="prev"]').click();
    confirm().querySelector('[data-choice="save"]').click(); await settle();
    check(get('title').value === source.title && list[1].body === '翻页前草稿', '保存再切换到上一条');
    root().querySelector('[data-ex-nav="next"]').click(); await settle();
    check(get('title').value === '改名后', '下一条恢复刚保存内容');
    root().querySelector('[data-ex-nav="create"]').click(); await settle();
    get('body').value = '无标题';
    const leaving = requestLeavePlaceExclusiveModal(document,ask);
    confirm().querySelector('[data-choice="save"]').click();
    check(await leaving === false && root() && document.activeElement === get('title'), '退出时校验失败，焦点留在标题');
    const discard = requestLeavePlaceExclusiveModal(document,ask);
    confirm().querySelector('[data-choice="discard"]').click();
    check(await discard && await result && !root(), '放弃最后一次草稿仍报告之前有保存');
  });
  assert.deepEqual(results, layouts.map(()=>'ok'));
});

test('地点另存后沿用真实正文槽、保留页签和光标，退出定位到新地点', systemBrowser, async t => {
  const imports = "import {createPlaceEditor} from '/ui/place-editor.js'; import {openPlaceExclusiveModal} from '/src/place-exclusive-entries.js'; import {ask} from '/ui/dom.js';" + helpers;
  const results = await checkEditorLayouts(t, imports, async () => {
    const layout = new URL(location.href).searchParams.get('layout');
    const locates = [], writes = [], errors = [];
    let entries = [], model = {id:'08AKP', isNew:true, values:{name:'测试地点', fullNames:[], type:'具名地点', summary:''},
      permissions:{structure:true}, bindings:[], overriddenFields:[], bodyVariants:[{slotKey:'temporary',body:'新建正文'}]};
    let editor;
    const runtime = {
      readPlaceEdit:async () => structuredClone(model),
      async savePlaceEdit(id, update) {
        writes.push(update);
        const body = Object.values(update.bodies)[0] ?? model.bodyVariants[0].body;
        model = {...model, id, isNew:false, canDeletePersonalPlace:true, values:{...model.values,...update.fields},
          bodyVariants:[{slotKey:'saved-slot', body, userSlot:true}]};
        return structuredClone(model);
      },
      savePlaceExclusiveEntries(placeId, rows) {entries = rows;return rows;},
      openPlaceExclusiveEditor(entity, entryId, doc, options) {
        return openPlaceExclusiveModal({doc, entity, entryId, existingEntries:entries, ...options,
          onSave:rows => runtime.savePlaceExclusiveEntries(entity.id, rows)});
      },
    };
    const ui = {state:{page:'region'}, layout, bridge:{session:{runtime},store:{read:()=>({})},catalog:{get:()=>null}},
      engine:{data:{packages:[]},placeExclusiveEntriesFor:()=>entries}, reader:{leave:()=>true}, showPage:()=>true, ask,
      refresh:async()=>editor.render(), refreshExclusivePlace:async entity=>check(entity.id === model.id,'刷新所属地点'),
      locateSavedPlace:async id=>locates.push(id),
      notify:(message,type)=>{if(type==='error') errors.push(message);}};
    editor = createPlaceEditor(ui); ui.placeEditor = editor;
    await editor.open(null,{tab:'text'});
    const select = selector => document.querySelector('.lj-place-editor '+selector);
    const input = (node,value) => {node.focus();node.value = value;node.dispatchEvent(new Event('input',{bubbles:true}));};
    let body = select('[data-place-body]');
    input(body,'第一次保存前的文字'); body.setSelectionRange(2,5);
    check(select('[data-place-body-count]').textContent === '待保存 · 9字', '未保存正文标明待保存');
    key(body,'s',{ctrlKey:true}); await settle();
    body = select('[data-place-body]');
    check(writes.length === 1 && writes[0].isNew && !ui.state.placeEditor.isNew, '新地点转为编辑态');
    check(body?.dataset.placeBody === 'saved-slot' && body.selectionStart === 2 && body.selectionEnd === 5, '保留正文页、真实槽与光标');
    check(!editor.dirty() && !locates.length, '原地保存后变为干净草稿');
    check(!select('[data-place-body-count]').textContent.includes('待保存'), '保存成功后恢复正文来源');
    select('[data-place-edit="save-stay"]').click(); await settle();
    check(writes.length === 1, '干净草稿没有重复提交');
    input(body,'未存地点正文，等待词条保存');
    select('[data-exclusive-action="create"]').click(); await settle();
    document.querySelector('[data-ex-title]').value = '专属标题';
    document.querySelector('[data-ex-body]').value = '即时更新的专属正文';
    document.querySelector('[data-ex-save-stay]').click(); await settle();
    check(select('.lj-exclusive-prose')?.textContent === '即时更新的专属正文', '弹窗未关闭时编辑页已更新');
    check(select('[data-place-body]').value === '未存地点正文，等待词条保存' && editor.dirty(), '底层未存输入保留');
    document.querySelector('[data-ex-cancel]').click(); await settle();
    select('[data-place-edit="save-stay"]').click(); await settle();
    check(writes.length === 2 && !writes[1].isNew && Object.keys(writes[1].bodies)[0] === 'saved-slot', '二次保存使用真实槽');
    select('[data-place-edit="cancel"]').click(); await settle();
    check(!ui.state.placeEditor && locates.length === 1 && locates[0] === model.id && !errors.length, '返回定位到刚建立的地点');
    await editor.open({id:model.id},{tab:'text'});
    input(select('[data-place-body]'),'保存并退出');
    select('[data-place-edit="save"]').click(); await settle();
    check(!ui.state.placeEditor && writes.length === 3 && model.bodyVariants[0].body === '保存并退出', '保存并返回仍可完成导览');
  });
  assert.deepEqual(results, layouts.map(()=>'ok'));
});

test('条件编辑回车留窗，分类回车存盘，批量取消不会清掉未确认的勾选', systemBrowser, async t => {
  const imports = "import {ask} from '/ui/dom.js'; import {openBulkMaterialPicker} from '/ui/bulk-place-material.js'; import {hasOpenFrameModal} from '/src/app.js';" + helpers;
  const results = await runLayoutCheck(t, ['desktop'], imports, async () => {
    const options = {title:'条件', fields:[{id:'month',label:'开始月日',value:'07-01'}],choices:[{id:'save',label:'保存'}]};
    const conditions = ask({...options, layout:'conditions'});
    check(hasOpenFrameModal(frameElement), '从宿主能检测到 iframe 内的条件弹窗');
    const field = document.querySelector('dialog[open] [name="month"]');
    check(!key(field,'Enter') && field.isConnected, '条件回车留窗');
    check(key(field,'s',{ctrlKey:true,isComposing:true}) && field.isConnected, '输入法组字不抢保存');
    check(!key(field,'s',{metaKey:true}), '条件支持 Cmd+S');
    check((await conditions).values.month === '07-01', '快捷保存返回表单值');
    const rename = ask(options);
    key(document.querySelector('dialog[open] input'),'Enter');
    check((await rename).id === 'save', '单字段回车流程保留');
    const categories = {a:{id:'a',name:'雨',layer:'TN'}, b:{id:'b',name:'雪',layer:'TN'}};
    const ui = {engine:{data:{materialLibrary:{categories,fragments:{},regions:{}}}}, bridge:{store:{read:()=>({})}}, ask};
    const result = openBulkMaterialPicker(ui,[]);
    const picker = document.querySelector('.lj-bulk-picker-dialog');
    picker.querySelector('[data-bp-action="layer"][data-layer="TN"]').click();
    picker.querySelector('[data-bp-choice="a"]').click();
    picker.querySelector('[data-bp-choice="b"]').click();
    const cancel = () => picker.dispatchEvent(new Event('cancel',{cancelable:true}));
    cancel(); cancel();
    let confirmations = document.querySelectorAll('dialog[open]:not(.lj-bulk-picker-dialog)');
    check(confirmations.length === 1 && confirmations[0].textContent.includes('已勾选的 2 条'), '双击取消只有一个按数量提示');
    confirmations[0].querySelector('[data-choice="cancel"]').click(); await settle();
    check(picker.open && picker.querySelector('[data-bp-pending-count]').textContent === '2', '继续选择保留两项');
    picker.querySelector('header [data-bp-action="cancel"]').click();
    document.querySelector('[data-choice="discard"]').click(); await settle();
    check((await result).length === 0 && !picker.isConnected, '确认放弃后才清零');
    const empty = openBulkMaterialPicker(ui,[]);
    document.querySelector('.lj-bulk-picker-dialog footer [data-bp-action="cancel"]').click();
    check((await empty).length === 0 && !document.querySelector('dialog[open]'), '空选择直接退出');
    check(!hasOpenFrameModal(frameElement), '没有弹窗时恢复外点收起');
    for (const kind of ['exclusive','type-sheet']) {
      const sheet = document.createElement('div');
      if (kind === 'exclusive') sheet.setAttribute('data-lj-exclusive-modal','');
      else sheet.className = 'lj-type-sheet-backdrop';
      document.body.append(sheet);
      check(hasOpenFrameModal(frameElement), '从宿主能检测到 iframe 内的 '+kind);
      sheet.remove();
    }
  });
  assert.deepEqual(results,['ok']);
});

test('面板内点山雀走专属词条退出，快捷菜单仍只负责打开，双击仍切换注入', systemBrowser, async t => {
  const imports = "import {createFloatingEntry} from '/src/floating-entry.js';" + helpers;
  const result = await runLayoutCheck(t, ['desktop'], imports, async () => {
    let opens = 0, leaveRequests = 0;
    const data = {livingJapanSettings:{masterEnabled:true}};
    const store = {read:()=>data, subscribe:()=>()=>{}, update:async edit=>{edit(data); return data;}};
    const entry = createFloatingEntry({document, window, store, open:()=>opens++, closeIfEditingExclusive:()=>leaveRequests++});
    const click = () => entry.button.dispatchEvent(new MouseEvent('click',{button:0, detail:1, bubbles:true}));
    const settleSingle = () => new Promise(resolve=>setTimeout(resolve,250));
    const menuOpen = () => { entry.openMenu(); entry.control.querySelector('.lj-entry-open-panel').click(); };
    menuOpen();
    check(opens === 1 && !leaveRequests, '快捷菜单从关闭态打开面板');
    entry.setOpen(true);
    menuOpen();
    check(opens === 1 && !leaveRequests, '快捷菜单没有变成关闭按钮');
    click(); await settleSingle();
    check(leaveRequests === 1 && opens === 1, '浮球单击交给已开面板判断是否退出专属编辑');
    click(); click(); await settleSingle();
    check(leaveRequests === 1 && data.livingJapanSettings.masterEnabled === false, '双击不误触退出');
    entry.destroy();
  });
  assert.deepEqual(result,['ok']);
});
