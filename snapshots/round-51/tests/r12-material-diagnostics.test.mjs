import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {BUILTIN_METRO_TN_FRAGMENTS} from '../src/builtin-metro-tn-materials.js';
import {loadMaterialPreview,materialPreviewVersions,renderMaterialPreview} from '../ui/material-preview.js';
import {currentDisabledScopes} from '../ui/diagnostic-disabled.js';
import {diagnosticEntries} from '../ui/diagnostic-entries.js';
const base=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const engine=createBaselineEngine(base), plant='tn.plants.wisteria';
const candidates=BUILTIN_METRO_TN_FRAGMENTS.filter(row=>row.categoryId===plant);

test('单点与批量共用的紫藤顺排展示八段正式正文，父分类收录子段且保留各自编辑定位',()=>{
  const own=materialPreviewVersions(engine,plant),family=materialPreviewVersions(engine,'tn.plants');
  assert.equal(candidates.length,8);assert.equal(own.length,8);
  for(const row of candidates){
    const v=own.find(v=>v.title===row.title);
    assert.equal(v.body,row.body);assert.equal(v.region,'首都城市圈');assert.ok(v.conditions);
    assert.ok(family.find(s=>s.slotKey===v.slotKey));assert.equal(v.packageId,'LJ_FRAGMENT_'+encodeURIComponent(row.id));
  }
  const html=renderMaterialPreview({rows:own},['metro'],(id,label,attrs)=>'<button '+attrs+'>'+label+'</button>');
  assert.equal([...html.matchAll(/<article /g)].length,8);assert.doesNotMatch(html,/<select|暂无独立正文/);
  assert.equal([...html.matchAll(/class="lj-material-preview-body"/g)].length,8);
});

test('阅读前合并加载未载入包，个人稿覆盖空槽、删空覆盖隐藏，外地有稿收在可展开的列表',async()=>{
  const raw={categories:{p:{id:'p',name:'花'},c:{id:'c',parentId:'p',name:'藤'}},regions:{metro:{id:'metro',name:'首都圈'},other:{id:'other',name:'其他区'}},fragments:{}};
  const packages=[],overrides={};
  function add(id,categoryId,regionId,body,ref,ownBody){
    raw.fragments[id]={id,categoryId,regionId,conditions:{},title:id,ownBody};packages.push({id,materialFragmentId:id,body,sharedBodyRef:ref?{hasText:true}:undefined});
  }
  add('own-empty','p','metro','',false,true);add('my-own','p','metro','',false,true);
  add('cold','c','metro','',true);add('clear','c','metro','被删空的原稿');add('remote','c','other','外地稿');add('any','c','@any','通用稿');
  overrides['P/my-own']={body:'个人版本'}; overrides['P/clear']={body:''};
  const e={data:{packages,materialLibrary:raw},editableVariantsForPackage:p=>[{body:p.body,slotKey:'P/'+p.id}],normalizeTextOverrides:()=>({records:overrides})};
  const reads=[],ui={engine:e,bridge:{store:{read:()=>({})},session:{ensureBodies:async ids=>{reads.push(ids);packages.find(p=>p.id==='cold').body='新读到的正文'}}}};
  const rows=await loadMaterialPreview(ui,'p');assert.deepEqual(reads,[['cold']]);assert.deepEqual(rows.map(r=>r.body),['个人版本','新读到的正文','外地稿','通用稿']);
  const html=renderMaterialPreview({rows},['metro'],()=>'<button></button>');
  const [main,extra]=html.split('<details>');assert.match(main,/通用稿/);assert.doesNotMatch(main,/外地稿/);assert.match(extra,/外地稿/);
});

test('诊断只在当前设置总览反映精简模式与最高关闭的地域/分类/行政区/单点，不改变本轮计数',()=>{
  const data=engine.data;const city='LJ_ADMIN_PLACE_a',ward='LJ_ADMIN_PLACE_b';
  const parent='LJ_MATERIAL_metro/tn.plants',child=parent+'.wisteria';
  const byId=id=>({a:{id:'a',name:'市'},b:{id:'b',parentId:'a',name:'区'},x:{id:'x',name:'站',adminPath:['a','b']},y:{id:'y',name:'公园',adminPath:[]}})[id];
  const s={groups:{[city]:false,[ward]:false,[parent]:false,[child]:false},placeSwitches:{x:false,y:false}};
  const overview=(s)=>currentDisabledScopes(s,data,byId);
  assert.deepEqual(overview({}).map(r=>r.kind),['scope']);assert.deepEqual(overview({tnAutoRegional:{mode:'all'}}),[]);
  assert.deepEqual(currentDisabledScopes({}, {materialLibrary:{categories:{}}}),[]);
  assert.deepEqual(overview(s).map(r=>r.id),['a','y',parent,'layer:TN']);
  assert.ok(overview({groups:{[child]:false}}).some(r=>r.id===child));
  assert.ok(overview({...s,groups:{...s.groups,LJ_MATERIAL_REGION_metro:false}}).every(r=>r.id!==parent && r.id!==child));
  assert.ok(overview({...s,layers:{TN:false}}).some(r=>r.id==='layer:TN' && r.kind==='common'));assert.ok(!overview({...s,layers:{TN:false}}).some(r=>r.kind==='group'));
  assert.ok(overview({...s,namedPlaceBodiesEnabled:false}).every(r=>!['admin','point'].includes(r.kind)));
  assert.deepEqual(overview({...s,masterEnabled:false}).map(r=>r.kind),['common','scope']);
  assert.deepEqual(diagnosticEntries({status:'preview',diagnostics:{}},{data}),[]);
});

test('删除个人分类和片段按所属编号一次回读保存，失败留原稿，跨区旧稿与季节分支一并清理', async () => {
  const {createSession} = await import('../src/session.js');
  const {createUserStore} = await import('../src/storage.js');
  const {materialPackageId: pkg, materialOwnFragmentId: own} = await import('../src/material-library.js');
  const key = 'alpha/a', child = 'child', keep = 'alpha/ab';
  const toDrop = [pkg(own(key, '旧/地域')), pkg(own(child)), pkg('f')], toKeep = [pkg(own(keep)), pkg('f2')];
  const records = {}, orphans = {};
  for (const id of [...toDrop, ...toKeep]) {
    records['P/' + id] = {packageId:id, body:'固定稿', calendarSegmentId:null};
    orphans['V/winter/' + id] = {packageId:id, body:'季节稿', calendarSegmentId:'winter'};
  }
  let stored = {mapId:'japan', livingJapanTextOverrides:{records,orphans}, materialLibrary:{
    categories:{[key]:{name:'同名',layer:'EX'},[child]:{name:'下级',layer:'EX',parentId:key},[keep]:{name:'同名',layer:'EX'}},
    fragments:{f:{categoryId:child,regionId:'@any',title:'同名稿'},f2:{categoryId:keep,regionId:'@any',title:'同名稿'}},
    places:{'00001':{name:'自有测试地点'}},
    bindings:{a:{entityId:'00001',categoryId:child}, b:{entityId:'00001',categoryId:keep}},
  }};
  let writes = 0, failure = '';
  const store = createUserStore({mapId:'japan',transport:{
    read:async()=>structuredClone(stored),
    write:async next=>{
      writes++;
      if(failure === 'write') throw Error('模拟写入失败');
      if(failure !== 'readback') stored = structuredClone(next);
    },
  }});
  await store.load();
  const otherMap = {...structuredClone(stored), mapId:'other-map'};
  const otherStore = createUserStore({mapId:'other-map',transport:{
    read:async()=>structuredClone(otherMap), write:async()=>assert.fail('另一地图收到写入'),
  }});
  const otherBefore = await otherStore.load();
  const session = createSession({engine:createBaselineEngine(base),store});
  const remove = () => session.runtime.deletePersonalMaterials({categoryIds:[key,child]});
  const before = store.read();
  for (const cause of ['write','readback']) {
    failure=cause;
    await assert.rejects(remove(),cause==='write'?/模拟写入失败/:/读回不一致/);
    assert.deepEqual(store.read(),before);
  }
  failure=''; writes=0;
  await remove();
  const after=store.read(), drafts=after.livingJapanTextOverrides;
  assert.equal(writes,1);
  assert.deepEqual(Object.keys(after.materialLibrary.categories),[keep]);
  assert.deepEqual(Object.keys(after.materialLibrary.fragments),['f2']);
  assert.deepEqual(Object.keys(after.materialLibrary.bindings),['b']);
  const savedSlots = Object.keys({...drafts.records,...drafts.orphans}).sort();
  assert.deepEqual(savedSlots,toKeep.flatMap(id=>['P/'+id,'V/winter/'+id]).sort());
  writes=0;
  await session.runtime.deletePersonalMaterials({fragmentIds:['f2']});
  const last=await store.load();
  assert.equal(writes,1);
  assert.ok(last.materialLibrary.categories[keep] && last.materialLibrary.bindings.b);
  assert.deepEqual(Object.keys(last.materialLibrary.fragments),[]);
  assert.deepEqual(Object.keys({...last.livingJapanTextOverrides.records,...last.livingJapanTextOverrides.orphans}).sort(),['P/'+toKeep[0],'V/winter/'+toKeep[0]].sort());
  assert.deepEqual(await otherStore.load(),otherBefore);
});
