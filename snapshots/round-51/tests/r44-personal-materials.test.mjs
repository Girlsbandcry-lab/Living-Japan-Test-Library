import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { createSession } from '../src/session.js';
import { purgeRetiredMaterialScaffolds } from '../src/retired-material-migration.js';
import { migrateLegacyTextFile } from '../src/personal-material-ids.js';
import { createUserStore } from '../src/storage.js';
import { materialPackageId as pkg, materialOwnFragmentId as own, materialGroupId as group } from '../src/material-library.js';

const old='ev.calendar.new-year', tower='ex.architecture.tower', target='ex.streets-bridges.deck-tunnel-landmark.outdoor-tower-monument';
const slot=id=>'P/'+pkg(id);
const record=(id,body)=>({slotKey:slot(id),packageId:pkg(id),body});
function fixture() {
  return {
    livingJapanSettings:{groups:{[group(old)]:true,['LJ_MATERIAL_%2F'+tower]:true,[group('demo.wood')]:true},
      packages:{[pkg(own(old))]:true,[pkg('keyed')]:false,[pkg(own('demo.wood'))]:true}},
    livingJapanTextOverrides:{
      records:{[slot(own(old))]:record(own(old),'另外写的元旦稿'),[slot(own('in.community'))]:record(own('in.community'),'  '),
        [slot('keyed')]:record('keyed','私人覆盖'),[slot(own(tower))]:record(own(tower),'塔身旧稿'),[slot(own(target))]:record(own(target),'现行塔稿')},
      orphans:{[slot(own(old))]:record(own(old),'同编号的另一份旧稿')}},
    materialLibrary:{
      categories:{[old]:{id:old,name:'旧新年',layer:'EV'},'my.event':{name:'私人的节日',parentId:old,layer:'EV'},
        'my.trip':{name:'我的港口',parentId:tower,layer:'EX'},'my.street':{name:'自建街景',parentId:'ex.architecture',layer:'EX'}},
      fragments:{
        [own(old)]:{id:own(old),categoryId:old,title:'个人元旦题',body:'用户写进片段的稿',regionId:'kyushu-s',conditions:{months:[1]}},
        keyed:{id:'keyed',categoryId:'ex.greenery',title:'旧街景手稿',regionId:'jp',conditions:{hours:[18]}},
        towertext:{id:'towertext',categoryId:tower,title:'我的塔',body:'塔顶风景',regionId:'jp'}},
      bindings:{old:{categoryId:old,entityId:'0TEST'},tower:{categoryId:tower,entityId:'0TEST'}}},
    personalPlaces:{'0TEST':{id:'0TEST',name:'验证',bindings:[{categoryId:old},{categoryId:tower}]}},
  };
}
test('地域带斜线时只清指定分类开关与自身片段，保留地域与其他分类开关',()=>{
  const area='@shared/old-region/local', encodedGroup='LJ_MATERIAL_'+encodeURIComponent(area+'/'+old);
  const keptGroup=group('mine/'+old,area), regionToggle='LJ_MATERIAL_REGION_'+encodeURIComponent(area+'/'+old);
  const oldPackage=pkg(own(old,area)), customPackage=pkg(own('demo.wood',area));
  const source={livingJapanSettings:{groups:{[group(old,area)]:true,[encodedGroup]:true,[keptGroup]:false,[regionToggle]:true},
    packages:{[oldPackage]:false,[customPackage]:true}}};
  purgeRetiredMaterialScaffolds(source);
  assert.deepEqual(source.livingJapanSettings.groups,{[keptGroup]:false,[regionToggle]:true});
  assert.deepEqual(source.livingJapanSettings.packages,{[customPackage]:true});
});
test('退役槽标签清空，手写正文、双稿和附带条件均可导出找回；有正式去向则保留可用',async()=>{
  let disk=fixture();let writes=0;
  const transport={read:async()=>structuredClone(disk),write:async v=>{disk=structuredClone(v);writes++;}};
  const a=createUserStore({transport,mapId:'japan'}), b=createUserStore({transport,mapId:'japan'});
  const loaded=await a.load();await b.load();assert.equal(writes,0);
  const {categories,fragments,bindings}=loaded.materialLibrary;
  assert.equal(categories[old],undefined);assert.ok(!categories['my.event'].parentId);
  assert.equal(categories['my.trip'].parentId,target);assert.ok(!categories['my.street'].parentId);
  assert.equal(fragments[own(old)],undefined);assert.equal(fragments.keyed,undefined);
  assert.equal(fragments.towertext.categoryId,target);assert.equal(bindings.tower.categoryId,target);assert.equal(bindings.old,undefined);
  assert.equal(loaded.livingJapanSettings.groups[group(old)],undefined);
  assert.equal(loaded.livingJapanSettings.groups['LJ_MATERIAL_%2F'+tower],undefined);
  assert.equal(loaded.livingJapanSettings.packages[pkg(own(old))],undefined);
  assert.equal(loaded.livingJapanSettings.packages[pkg('keyed')],undefined);
  assert.equal(loaded.livingJapanSettings.packages[pkg(own('demo.wood'))],true);
  const drafts=Object.values(loaded.livingJapanTextOverrides.orphans);
  for (const body of ['用户写进片段的稿','另外写的元旦稿','同编号的另一份旧稿','私人覆盖']) assert.ok(drafts.some(x=>x.body===body),body);
  assert.ok(drafts.every(x=>String(x.body).trim()));assert.equal(loaded.livingJapanTextOverrides.records[slot(own(target))].body,'现行塔稿');
  assert.ok(JSON.stringify(loaded).includes('塔身旧稿'));assert.ok(drafts.some(r=>r.retiredMaterial.title==='个人元旦题' && r.retiredMaterial.regionId==='kyushu-s' && r.retiredMaterial.conditions.months[0]===1));
  await a.update(d=>{d.livingJapanSettings.other=true;});
  assert.equal(writes,1);await assert.rejects(b.update(()=>{}),/另一页面/);
  assert.deepEqual(await b.load(),disk);
  const exported=a.exportBackup();const empty=createUserStore({mapId:'japan',transport:{read:async()=>null,write:async()=>{}}});
  await empty.load();const incoming=empty.importBackup(exported);assert.ok(incoming.summary.unresolved>=drafts.length);
});
test('其他地图可以继续用自己的同名分类及带正文的槽',async()=>{
  const disk=fixture();
  const store=createUserStore({mapId:'my-map',transport:{read:async()=>disk,write:async()=>{}}});
  const kept=await store.load();assert.equal(kept.materialLibrary.categories[old].name,'旧新年');
  assert.equal(kept.livingJapanTextOverrides.records[slot(own(old))].body,'另外写的元旦稿');
});

test('重复打开同一份旧来源不会重复归档相同正文',()=>{
  const raw=fixture();
  const source={materialLibrary:structuredClone(raw.materialLibrary),livingJapanTextOverrides:{}};
  purgeRetiredMaterialScaffolds(source);
  const first=structuredClone(source.livingJapanTextOverrides);
  source.materialLibrary=structuredClone(raw.materialLibrary);
  purgeRetiredMaterialScaffolds(source);
  assert.deepEqual(source.livingJapanTextOverrides,first);
});

test('用户清空已找回的退役旧稿后，读存档与单独导入都收起它，其他孤稿仍保留',async()=>{
  const saved=fixture();purgeRetiredMaterialScaffolds(saved);
  const texts=saved.livingJapanTextOverrides;
  const [empty,nonempty]=Object.entries(texts.orphans).slice(0,2);
  empty[1].body='　 \t ';
  texts.orphans.unrelated={packageId:'LJ_ARCHIVE_manual',slotKey:'unrelated',body:' ',retiredMaterial:{originalCategoryId:'demo.wood'}};
  const transport={read:async()=>saved,write:async()=>{}};
  const store=createUserStore({mapId:'japan',transport});
  const after=(await store.load()).livingJapanTextOverrides.orphans;
  assert.equal(after[empty[0]],undefined);
  assert.equal(after[nonempty[0]].body,nonempty[1].body);
  assert.deepEqual(after.unrelated,texts.orphans.unrelated);
  const file={format:'living-japan-text-overrides',records:[empty[1]],orphans:[nonempty[1],texts.orphans.unrelated]};
  const imported=migrateLegacyTextFile(file);
  assert.deepEqual(imported.records,[]);assert.deepEqual(imported.orphans,file.orphans);
  assert.equal(migrateLegacyTextFile(file,{japan:false}).records.length,1);
});

test('现行分类已写有正文时，不让迁入的旧覆盖取代它',()=>{
  const source={materialLibrary:{fragments:{[own(target)]:{categoryId:target,title:'现行稿',body:'现行稿正文'}}},
    livingJapanTextOverrides:{records:{[slot(own(tower))]:record(own(tower),'旧塔稿')}}};
  purgeRetiredMaterialScaffolds(source);
  assert.equal(source.materialLibrary.fragments[own(target)].body,'现行稿正文');
  assert.equal(source.livingJapanTextOverrides.records[slot(own(target))],undefined);
  assert.ok(Object.values(source.livingJapanTextOverrides.orphans).some(r=>r.body==='旧塔稿'));
});

test('在酒馆运行接口编辑其他词条，再单独导出正文、重导及整份备份还原，旧稿信息相同',async()=>{
  const base=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const initial=fixture();delete initial.personalPlaces;delete initial.materialLibrary.bindings;
  initial.materialLibrary.fragments.current={title:'今日词条',categoryId:'my.event',regionId:'jp',conditions:{}};
  let disk=initial;
  const memory=()=>({read:async()=>structuredClone(disk),write:async next=>{disk=structuredClone(next);}});
  const store=createUserStore({mapId:'japan',transport:memory()});await store.load();
  const session=createSession({store,engine:createBaselineEngine(base)});
  const saved=store.read().livingJapanTextOverrides.orphans;
  const key=Object.keys(saved).find(k=>saved[k].body==='另外写的元旦稿');
  const metadata=saved[key].retiredMaterial;
  await session.runtime.saveTextOverride(pkg('current'),null,'今日正文');
  assert.deepEqual(store.read().livingJapanTextOverrides.orphans[key].retiredMaterial,metadata);
  const file=JSON.parse(session.runtime.exportTextOverrides());
  const alone=file.orphans.find(r=>r.slotKey===key);assert.deepEqual(alone.retiredMaterial,metadata);
  await session.runtime.importTextOverrides(file);
  assert.deepEqual(store.read().livingJapanTextOverrides.orphans[key].retiredMaterial,metadata);
  const full=store.exportBackup();
  disk=null;const other=createUserStore({mapId:'japan',transport:memory()});await other.load();
  await other.applyImport(other.previewImport(full));
  assert.equal(other.read().livingJapanTextOverrides.orphans[key].body,'另外写的元旦稿');
  assert.deepEqual(other.read().livingJapanTextOverrides.orphans[key].retiredMaterial,metadata);
  const legacyFile={format:'living-japan-text-overrides',formatVersion:1,productId:'living-japan',
    records:[record(own(old),'单独旧稿'),record(own('in.community'),'  '),record(own(tower),'塔上新稿')]};
  const legacy=other.previewImport(legacyFile);await other.applyImport(legacy);
  assert.ok(Object.values(other.read().livingJapanTextOverrides.orphans).some(r=>r.body==='单独旧稿' && r.retiredMaterial.originalCategoryId===old));
  assert.ok(Object.values(other.read().livingJapanTextOverrides.orphans).some(r=>r.body==='塔上新稿' && r.packageId===pkg(own(target))));
  assert.equal(other.read().livingJapanTextOverrides.orphans[slot(own('in.community'))],undefined);
});
