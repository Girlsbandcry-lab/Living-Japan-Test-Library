import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createMaterialEditor, materialSchedule } from '../ui/material-editor.js';
import { readMaterialDraft, saveEnvironmentDraft, valuesOf } from '../ui/material-editor-data.js';
import { environmentConditionForm } from '../ui/environment-condition-editor.js';
import { buildPlaceMaterialIndex, foldedRegionalRows, materialPickerPage } from '../ui/place-materials.js';
import { currentDisabledScopes } from '../ui/diagnostic-disabled.js';
import { createUserStore } from '../src/storage.js';
import { computeUserExclusiveOverlayForPlace, mergePlaceExclusiveEntriesForPlace } from '../src/place-exclusive-entries.js';
import { supersededCalendarEvents } from '../src/material-leaf-import.js';
import { validateContentFile } from '../src/content-file.js';
import { placeExpansionCard } from '../ui/place-expansion-settings.js';

const json = path=>readFile(new URL('../data/materials/'+path,import.meta.url),'utf8').then(JSON.parse);

test('天气与节庆编辑表单继续保留提示词标题、节庆场馆和浮动公历',async()=>{
  for(const [layer,heading] of [['TN','none'],['EV','formal']]) {
    const cat={id:'cat',layer,name:'活动'}, f={id:'sample',categoryId:'cat',title:'管理名',regionId:'@any',conditions:{}};
    let saved;
    const library={regions:{},categories:{cat},fragments:{sample:f}};
    const ui={engine:{data:{materialLibrary:library},editableVariantsForPackage:()=>[{body:'',slotKey:'P/sample'}]},bridge:{store:{read:()=>({materialLibrary:library})},session:{runtime:{saveEnvironmentEdit:async value=>{saved=value;}}}},
      async refresh(){}, notify(message,level){if(level==='error')throw Error(message);},
    };
    const node={layer,categoryId:'cat',regionId:'@any',environmentSubject:{name:'活动',slices:[{fragment:f,title:f.title}]}};
    const draft=await readMaterialDraft(ui,node,false,false);
    assert.equal(draft.subject.headingMode,heading);
    const form=environmentConditionForm(f,layer,null,{part:'slice'});
    assert.ok(form.fields.some(field=>field.id==='solarFrom'));
    assert.ok(!form.fields.some(field=>['regionId','headingMode','displayTitle'].includes(field.id)));
    const event=environmentConditionForm(f,layer,null,{part:'event'});
    assert.equal(event.fields.some(field=>field.id==='schedule'),layer==='EV');
    const piece={...form.apply(valuesOf(form.fields)),title:'新管理名',body:'第一行\n第二行'};
    const edit={...draft.subject,slices:[piece],headingMode:'formal',displayTitle:'展示名'};
    await saveEnvironmentDraft(ui,draft,edit,layer==='EV'?{placeNames:'新会场',leadDays:'4',schedule:'5月第3个星期六 至 5月第3个星期日'}:{});
    assert.deepEqual(saved.bodies,[['sample','第一行\n第二行']]);
    const row=saved.fragments.find(fragment=>fragment.id==='sample');
    assert.equal(row.title,'新管理名'); assert.equal(row.displayTitle,'展示名');
    if(layer==='EV') {
      assert.deepEqual(row.eventPreview.placeNames,['新会场']);
      assert.deepEqual(row.calendar.start,{month:5,weekday:6,ordinal:3});
      assert.equal(row.calendar.leadDays,4);
    }
  }
  assert.throws(()=>materialSchedule({schedule:'2月30日',leadDays:'1'}),/会期/);
});

test('A6 挂接列表保留显式挂接、关键词和选中项，仅折起全局天气',()=>{
  const categories={rain:{id:'rain',name:'降雨',layer:'TN',wakeMode:'auto_regional'},woods:{id:'woods',name:'森林',layer:'TN'},
    child:{id:'child',name:'竹林',layer:'TN',parentId:'woods',wakeMode:'auto_regional'},event:{id:'event',name:'新年',layer:'EV',activationKeywords:['新年']},
    venue:{id:'venue',name:'商场',layer:'IN',nodeRole:'place_type'}};
  const lib={categories},model=buildPlaceMaterialIndex(categories), state={parentId:null,query:'',layer:'TN'};
  const regional=foldedRegionalRows(model,lib,{},[{categoryId:'rain'}]);
  assert.deepEqual([...regional.hidden].sort(),['child','woods']);
  assert.deepEqual(materialPickerPage(model,state,48,regional).rows.map(row=>row.id),['rain']);
  assert.equal(materialPickerPage(model,{...state,layer:'IN'},48,regional).rows[0].id,'venue');
  assert.equal(materialPickerPage(model,{...state,query:'新年'},48,regional).rows[0].id,'event');
  assert.equal(materialPickerPage(model,{...state,showGlobal:true},48,regional).rows.length,2);
});

test('A4 施工单所列同题及冬夏同人展在作者作品逐项存在，个人可取消或恢复替代',async()=>{
  const [places,events]=await Promise.all([json('japan-metro-places-SDQ20261130-v4.json'),json('japan-ev-SDQ20261126.4.json')]);
  assert.deepEqual(validateContentFile(places,{knownBoards:['japan']}).errors,[]);
  const publicIds=new Set(events.fragments.map(f=>f.id));
  const locals=places.places.flatMap(p=>p.exclusiveEntries||[]).filter(e=>e.supersededEventIds?.length);
  assert.equal(locals.length,37); assert.equal(locals.flatMap(e=>e.supersededEventIds).length,38);
  for(const entry of locals)for(const id of entry.supersededEventIds)assert.ok(publicIds.has(id),entry.title+'缺少公共节庆');
  const author=locals.find(row=>row.id==='pex_05wc1_02');
  assert.deepEqual([...supersededCalendarEvents(new Set(['FJPZ47KFM']),null,author.supersededEventIds)],['FJPZ47KFM']);
  const overlay=computeUserExclusiveOverlayForPlace('05WC1',[author],[{...author,supersededEventIds:[]}]);
  const edited=mergePlaceExclusiveEntriesForPlace('05WC1',[author],overlay);
  assert.deepEqual(edited[0].supersededEventIds,[]);
  assert.equal(supersededCalendarEvents(new Set(['FJPZ47KFM']),null,edited[0].supersededEventIds).size,0);
  assert.equal(mergePlaceExclusiveEntriesForPlace('05WC1',[author],[])[0].supersededEventIds[0],'FJPZ47KFM');
});

test('A7 内置默认与手动单篇、专属和本处挂接停用分开列出，上级关闭时不重复列出',()=>{
  const lib={categories:{cat:{id:'cat',name:'词条',layer:'EV'}},fragments:{a:{title:'内置'},b:{title:'手动'}},
    places:{point:{name:'地点'}},bindings:{here:{entityId:'point',categoryId:'cat',enabled:false}}};
  const data={materialLibrary:lib,packages:[{id:'a',materialFragmentId:'a',layer:'EV',defaultEnabled:false},{id:'b',materialFragmentId:'b',layer:'EV'}],
    placeExclusiveEntries:{point:[{id:'only',title:'专属',enabled:false}]}};
  const rows=currentDisabledScopes({packages:{b:false}},data);
  assert.equal(rows.filter(row=>row.kind==='package').length,2); assert.equal(rows.find(row=>row.id==='a').builtinDefault,true);
  assert.deepEqual(rows.filter(row=>row.id==='point').map(row=>row.kind),['place-exclusive','place-binding']);
  assert.equal(currentDisabledScopes({layers:{EV:false}},data).some(row=>['place-binding','package'].includes(row.kind)),false);
});

test('A8 旧存档始终显示只改一次，新选择和导出恢复均保留',async()=>{
  let remote={livingJapanSettings:{placeExpansion:{currentSummary:'always'}}};
  const store=createUserStore({transport:{async read(){return structuredClone(remote);},async write(value){remote=structuredClone(value);}}});
  await store.load();
  assert.equal(store.read().livingJapanSettings.placeExpansion.currentSummary,'withoutBody');
  await store.update(data=>{data.livingJapanSettings.placeExpansion.currentSummary='always';});
  await store.load();
  assert.equal(store.read().livingJapanSettings.placeExpansion.currentSummary,'always');
  assert.equal(JSON.parse(store.exportBackup()).data.livingJapanSettings.migratedCurrentSummaryDefaultV3,true);
  const html=placeExpansionCard({},(name,fields)=>name+fields,true);
  for(const name of ['上级区域与附近区域','所属片区与附近片区','命中地点及其附近场所','仅无常驻正文时显示（默认）','下辖地点'])assert.ok(html.includes(name));
});

test('点位编辑草稿持有的挂接支持原处暂停、恢复、解除，默认类型停用可撤销',async()=>{
  for (const table of ['created','overrides']) {
    const entity={id:'00001',name:'试验店',climateRegionId:'metro'};
    const stored={bindings:[{categoryId:'manual',enabled:true},{categoryId:'other',enabled:true}]};
    const state={placeEdits:{[table]:{'00001':stored}},materialLibrary:{}};
    const lib={categories:{manual:{id:'manual',name:'手动'},other:{id:'other',name:'另一个'},auto:{id:'auto',name:'默认'}},bindings:{},regions:{},places:{}};
    const refresh=()=>{lib.bindings=Object.fromEntries(stored.bindings.map(row=>{
      const id='place-edit:00001:'+row.categoryId;return [id,{...row,id,entityId:entity.id}];
    }));};
    refresh();
    const replies=[];
    const ui={engine:{data:{materialLibrary:lib}},bridge:{store:{read:()=>state},session:{runtime:{
      async savePlaceEdit(id,options){assert.equal(id,entity.id);stored.bindings=options.bindings;refresh();},
      async saveMaterialLibrary(){assert.fail('挂接应保存在地点草稿');},
    }}},async refresh(){},notify(){},async ask(){return replies.shift();}};
    const editor=createMaterialEditor(ui);
    await editor.togglePlaceBinding(entity,'manual');
    assert.deepEqual(stored.bindings,[{categoryId:'manual',enabled:false},{categoryId:'other',enabled:true}]);
    await editor.togglePlaceBinding(entity,'manual');
    assert.equal(stored.bindings[0].enabled,true);
    await editor.togglePlaceBinding(entity,'auto',true);
    assert.deepEqual(stored.bindings.at(-1),{categoryId:'auto',enabled:false,autoTypeOverride:true});
    await editor.togglePlaceBinding(entity,'auto',true);
    assert.deepEqual(stored.bindings.map(row=>row.categoryId),['manual','other']);
    replies.push({id:'remove',values:{bindingId:'place-edit:00001:manual',climateRegionId:'metro'}},{id:'close'});
    await editor.showPlace(entity,{stayInReader:true});
    assert.deepEqual(stored.bindings,[{categoryId:'other',enabled:true}]);
  }
});
