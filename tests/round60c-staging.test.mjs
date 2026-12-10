import assert from 'node:assert/strict';
import test from 'node:test';
import {parseDelimitedBlocks,serializeDelimitedBlocks} from '../src/workbench-protocol.js';
import {stageWorkbenchItems,importWorkbenchItems,stagingDestination} from '../src/workbench-staging.js';
import {resolveStagingType} from '../src/workbench-staging-types.js';
import {workbenchTypeChoices,createWorkbenchCategory,workbenchSpatialTree} from '../src/workbench-spatial-categories.js';
import {stagingCard} from '../ui/workbench-staging.js';
import {buildWorkZipBundle,readWorkZipBundle} from '../src/workbench-zip.js';
import {validateContentFile} from '../src/content-file.js';
import {validateComponentFile} from '../src/portable-components.js';
import {registeredAliasesOf,surfaceActivationNames} from '../src/place-surface-names.js';

const webp='data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEALmk0mk0iIiIiIgBoSygA';
const id=n=>'@work:sky/isles/p'+String(n).padStart(4,'0');
const leaf='sky.in.noodle';
const block=(kind,headers,body='雨点落在铜铃上。')=>['=== ITEM: '+kind+' ===',...headers,'=== BODY ===',body,'=== END ==='].join('\n');
const parse=(...blocks)=>parseDelimitedBlocks(blocks.join('\n\n')).items;

test('手贴旧材料的 CATEGORY 或 PARENT 仍指向归档支系，可与新版 TYPE 同时存在', () => {
  const cards=parse(block('MAT',['TITLE: 港区记事','CATEGORY: 街区掌故','TYPE: '+leaf]),
    block('MAT',['TITLE: 旧港记事','PARENT: 港区旧志']));
  assert.deepEqual(cards.map(item=>[item.branch,item.category]),[['街区掌故',leaf],['港区旧志','']]);
});
function project() {
  return {format:'living-japan-author-places',schemaVersion:2,authorId:'sky',workId:'isles',title:'群岛',version:1,
    packKind:'standalone-board',mapId:'japan',workbenchCategories:[{id:leaf,name:'群岛面馆',layer:'IN',nodeRole:'place_type'}],places:[
      {id:id(1),name:'天衡',type:'浮岛',typeId:'board-admin:country',hasSubMap:true,subMapImage:webp,summary:'群岛中心。'},
      {id:id(2),parentId:id(1),name:'月岛',type:'旧分类',hasSubMap:true,subMapImage:webp,subMapTitle:'星图',
        subMapPos:{u:.21,v:.32},coordinates:{latitude:35,longitude:139},summary:'旧简介',body:'旧正文',originalName:'古月島',
        searchAliases:['旧别称'],fullNames:['完整旧称'],exclusiveEntries:[{id:'@work:sky/isles/ex_0001',title:'保留切片',body:'保留正文'}]},
      {id:id(3),name:'东都',summary:'海岸。',hasSubMap:true,subMapImage:webp},
      {id:id(4),parentId:id(3),name:'月岛',summary:'东都的另一座月岛。'}]};
}

test('架空工程随手创建空夹，目录与挂接正文随 ZIP 保持同一编号；旧支系按路径合一且不随排序变号',async()=>{
  const draft=project();
  const root=createWorkbenchCategory(draft,{layer:'EX',name:'飞空群岛'}, {board:{id:'japan'}});
  const child=createWorkbenchCategory(draft,{layer:'EX',parentId:root.id,name:'星海码头'});
  const empty=createWorkbenchCategory(draft,{layer:'EX',parentId:child.id,name:'风泊位'});
  draft.places[1].typeId=empty.id;
  draft.workbenchMaterials=[
    {id:'dock-base',ch:'EX',categoryId:child.id,branch:'星海码头',title:'码头常设',cond:'',body:'通用泊岸。'},
    {id:'dock-night',ch:'EX',categoryId:child.id,branch:'星海码头',title:'码头夜间',cond:'18:00-22:00',body:'夜间收帆。'},
    {id:'old-a',ch:'IN',branch:'塔楼 / 信号室',title:'清晨',body:'升旗。'},
    {id:'old-b',ch:'IN',branch:'塔楼 / 信号室',title:'午后',cond:'13:00-15:00',body:'降旗。'},
  ];
  const oldIds=()=>[...workbenchSpatialTree(draft).materialIds.entries()].filter(([item])=>item.id.startsWith('old-')).map(([,id])=>id);
  const [a,b]=oldIds();assert.equal(a,b);
  draft.workbenchMaterials.reverse();
  assert.deepEqual(oldIds(),[a,a]);
  assert.equal(workbenchTypeChoices(draft).some(row=>row.id==='in.dining.noodles.ramen'),false);
  const {zipBytes}=await buildWorkZipBundle(draft);
  const {placesFile,materialsFile}=await readWorkZipBundle(zipBytes);
  assert.equal(placesFile.places.find(row=>row.id===id(2)).typeId,empty.id);
  assert.deepEqual(placesFile.workbenchCategories,draft.workbenchCategories);
  const nodes=new Map(materialsFile.categories.map(row=>[row.id,row]));
  assert.equal(nodes.get(empty.id).parentId,child.id);assert.equal(nodes.get(child.id).parentId,root.id);
  assert.equal(nodes.get(a).name,'信号室');
  assert.equal(materialsFile.fragments.filter(row=>row.categoryId===a).length,2);
  assert.ok(materialsFile.fragments.filter(row=>row.categoryId===child.id).every(row=>row.id.startsWith('dock-')));
  assert.equal(materialsFile.fragments.find(row=>row.id==='dock-base').ownBody,true);
  assert.equal(materialsFile.fragments.find(row=>row.id==='dock-night').conditions.startTime,'18:00');
  assert.ok(!materialsFile.fragments.some(row=>row.categoryId===empty.id));
  assert.ok([...nodes.values()].every(row=>row.id===row.canonicalId));
});

test('同名同上级原位补写，自定义名称隔离，切片原位追加，地点与材料整包可装回',async()=>{
  const draft=project(), initial=structuredClone(draft.places), count=draft.places.length;
  const items=stageWorkbenchItems(draft,parse(
    block('PLACE',['NAME: 月岛','PARENT: 天衡','TYPE: 地域容器:公国','ORIG: 月島公国','ALIAS: 玉京、月島公国','FULL_NAMES: 云海的月岛、月島公国','SUMMARY: 云海北岸。']),
    block('SLICE',['TITLE: 深夜书信','TYPE: '+leaf,'SUMMARY: 锅边来信。','PARENT: '+id(2),'COND: 22:00-05:00 · 暴雨 · 触发词：送信、邮差']),
    block('MAT',['TITLE: 港口会面','TYPE: board-admin:county','DISPLAY_TYPE: 驻港区','SUMMARY: 每年八月。','CHANNEL: EV','BRANCH: 节庆','VENUE: 月岛','COND: 8月15日 · 19:00-21:00'])));
  const returned=parse(serializeDelimitedBlocks(items));
  assert.equal(resolveStagingType(returned[2],draft).type.name,'驻港区');
  assert.equal(returned[2].branch,'节庆');assert.equal(returned[1].summary,'锅边来信。');
  for(const item of items)assert.match(stagingCard(item,draft),/data-stg-type=/);
  importWorkbenchItems(draft,items);
  assert.equal(draft.places.length,count);
  const row=draft.places[1], old=initial[1];
  for(const key of ['id','parentId','hasSubMap','subMapImage','subMapTitle','subMapPos','coordinates'])assert.deepEqual(row[key],old[key]);
  assert.deepEqual(draft.places[3],initial[3]);
  assert.deepEqual([row.typeId,row.type,row.displayType],['board-admin:prefecture','公国','公国']);
  assert.deepEqual(registeredAliasesOf(row),['旧别称','玉京']);
  assert.ok(surfaceActivationNames(row).includes('云海的月岛'));
  assert.ok(!surfaceActivationNames(row).includes(row.originalName));
  assert.equal(row.exclusiveEntries.length,2);
  assert.deepEqual(row.exclusiveEntries[0],old.exclusiveEntries[0]);
  assert.deepEqual(row.exclusiveEntries[1].activationKeywords,['送信','邮差']);
  const metadata=row=>[row.typeId,row.type,row.summary];
  assert.deepEqual(metadata(row.exclusiveEntries[1]),[leaf,'群岛面馆','锅边来信。']);
  assert.deepEqual(metadata(draft.workbenchMaterials[0]),['board-admin:county','驻港区','每年八月。']);
  assert.equal(row.exclusiveEntries[1].conditions.startTime,'22:00');
  const saved=await buildWorkZipBundle(draft), zipped=await readWorkZipBundle(saved.zipBytes);
  assert.equal(validateContentFile(zipped.placesFile).valid,true);
  const released=zipped.placesFile.places.find(p=>p.id===id(2));
  assert.equal(released.typeId,row.typeId);assert.equal(released.originalName,row.originalName);assert.equal(released.exclusiveEntries.length,2);
  assert.deepEqual(metadata(released.exclusiveEntries[1]),metadata(row.exclusiveEntries[1]));
  assert.deepEqual(metadata(zipped.placesFile.workbenchMaterials[0]),metadata(draft.workbenchMaterials[0]));
  assert.ok(zipped.mapFile.sheets.length>=2);
  assert.equal(validateComponentFile(zipped.materialsFile).valid,true);
  const frag=zipped.materialsFile.fragments[0];
  assert.deepEqual(metadata(frag),metadata(draft.workbenchMaterials[0]));
  assert.deepEqual(frag.eventPreview.placeNames,['月岛']);assert.equal(frag.conditions.startTime,'19:00');
});

test('1050个空间分类可按编号或唯一中文名选取，五级容器同义、多义、未知与日本锁定',()=>{
  const draft=project(), japan={...draft,packKind:'board-addon',workbenchCategories:[]};
  const categories=workbenchTypeChoices(japan).filter(row=>row.selectable);
  assert.deepEqual(workbenchTypeChoices(draft).filter(row=>row.selectable).map(row=>row.id),[leaf]);
  assert.ok(resolveStagingType({category:'in.dining.noodles.ramen'},draft).error);
  assert.equal(categories.length,1050);
  assert.equal(categories.filter(row=>row.level===3).length,906);
  for(const row of categories){
    assert.equal(resolveStagingType({category:row.id},japan,categories).type.id,row.id);
    const named = resolveStagingType({category:row.name},japan,categories);
    if (categories.some(other=>other.id!==row.id && other.name===row.name)) assert.match(named.error,/多个/);
    else assert.equal(named.type.id,row.id);
  }
  assert.equal(resolveStagingType({category:'扇区'},draft).type.id,'board-admin:county');
  assert.match(resolveStagingType({category:'州'},draft).error,/多个/);
  assert.match(resolveStagingType({category:'科幻空间隔断'},draft).error,/选择/);
  assert.equal(resolveStagingType({category:'自定',chosenType:{id:'board-admin:city',name:'浮空岛'}},draft).type.name,'浮空岛');
  assert.match(resolveStagingType({category:'地域容器：公国'},{...draft,packKind:'board-addon'}).error,/日本/);
  const input=stageWorkbenchItems(draft,parse(block('PLACE',['NAME: 分院','TYPE: 科幻空间隔断'])))[0];
  const before=structuredClone(draft);
  assert.throws(()=>importWorkbenchItems(draft,[input]),/选择/);assert.deepEqual(draft,before);
  input.chosenType={id:leaf,name:'手工显示'};
  importWorkbenchItems(draft,[input]);
  assert.equal(draft.places.at(-1).displayType,'群岛面馆');
});

test('定向节点随发信时冻结，另建可选，改作品标识不丢候选，异工程隔离，空内容与未提供字段可区分',()=>{
  const draft=project();
  let [item]=stageWorkbenchItems(draft,parse(block('PLACE',['NAME: 改名'])),{targetNodeId:id(2),directed:true});
  assert.equal(stagingDestination(draft,item).existing.id,id(2));
  assert.match(stagingCard(item,draft),/原位更新既有节点/);
  const conflict={...item,parentRef:'东都',destination:id(2)};
  assert.match(stagingDestination(draft,conflict).error,/天衡.*不符/);
  assert.throws(()=>importWorkbenchItems(draft,[conflict]),/另建/);
  const other=project();
  assert.throws(()=>importWorkbenchItems(other,[item]),/另一部作品/);
  draft.title='重命名';draft.workId='isles-next';
  item.name='古月島';
  importWorkbenchItems(draft,[item]);
  const updated=draft.places[1];
  const manual={...item,name:'古月島',alias:'作者指定别名',fullNames:'作者指定完整名',editedFields:['alias','fullNames']};
  importWorkbenchItems(draft,[manual]);
  assert.deepEqual(draft.places[1].searchAliases,['作者指定别名']);assert.deepEqual(draft.places[1].fullNames,['作者指定完整名']);
  assert.equal(updated.originalName,undefined);assert.deepEqual(updated.searchAliases,['旧别称']);assert.equal(updated.summary,'旧简介');
  [item]=stageWorkbenchItems(draft,parse(block('PLACE',['NAME: 古月島','PARENT: 天衡','ORIG:','ALIAS:','FULL_NAMES:','SUMMARY:'],'')));
  item.suppliedFields.push('body');
  importWorkbenchItems(draft,[item]);
  assert.deepEqual(draft.places[1].searchAliases,[]);assert.deepEqual(draft.places[1].fullNames,[]);
  assert.equal(draft.places[1].body,'');assert.equal(draft.places[1].summary,'');
  item.destination='new';item.body='另一个节点。';
  importWorkbenchItems(draft,[item]);
  assert.equal(draft.places.length,5);assert.notEqual(draft.places.at(-1).id,id(2));
  assert.equal(draft.places.at(-1).parentId,id(1));
});

test('同批上级可后到、切片可先到；误名/重名不得错挂或消耗正式编号',()=>{
  const draft=project();
  const inputs=stageWorkbenchItems(draft,parse(
    block('SLICE',['TITLE: 夜间','PARENT: 小铺']),block('PLACE',['NAME: 小铺','PARENT: 北港','TYPE: '+leaf]),
    block('PLACE',['NAME: 北港','PARENT: 东都','TYPE: 地域容器:扇区'])));
  importWorkbenchItems(draft,inputs);
  assert.equal(draft.places.at(-2).parentId,draft.places.at(-1).id);
  assert.equal(draft.places.at(-2).exclusiveEntries[0].title,'夜间');
  for(const name of ['拼写不存在','月岛']){
    const before=structuredClone(draft);
    assert.throws(()=>importWorkbenchItems(draft,stageWorkbenchItems(draft,parse(
      block('PLACE',['NAME: 架空新点']),block('SLICE',['TITLE: 无效项','PARENT: '+name])))),/所属地点/);
    assert.deepEqual(draft,before);
  }
});
