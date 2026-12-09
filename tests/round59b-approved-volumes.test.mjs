import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createZipBytes} from '../src/workbench-zip.js';
import {readApprovedVolumes} from '../scripts/metro-release/approved-volumes.mjs';
import {compileRegionalPlaces} from '../scripts/metro-release/national-place-packs.mjs';
import {effectiveModes} from '../scripts/metro-release/region-v2-maintain.mjs';
import {unzip} from '../scripts/metro-release/region-v2-io.mjs';
import {prepareSearchFields} from '../src/search-text.js';

const oldType='ex.living-belt.large-belt.ward-city-belt', newType='in.retail.convenience-super.unmanned-shop';
const band={id:'0F0G8',surfaceName:'高茶屋站一带〔大带〕',originalName:null,prevOriginalName:'高茶屋駅一带',
  summary:' 测试生活带 ',typeId:oldType,baseV32TypeId:oldType};
const shop={id:'0F0J9',surfaceName:'正式店名',originalName:'備查旧名',summary:'测试商店',typeId:newType,baseV32TypeId:oldType,
  searchAliases:['另名','无'],famousAlias:['另名','商店别名','無']};
const work=items=>({regionPack:'kinki',items,count:items.length});
const pure={regionPack:'kinki',pointPatches:[{id:shop.id,typeId:newType}],typeIdMap:{[shop.id]:newType}};
async function temp(t) {
  const dir=await mkdtemp(path.join(tmpdir(),'lj-volume-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}
const asJson=doc=>JSON.stringify(doc);
async function zip(file, docs) {
  await writeFile(file,await createZipBytes(Object.entries(docs).map(([name,doc])=>({name,data:asJson(doc),compress:true}))));
}

test('分册目录与多个 ZIP 可重复交付，跳过旧冠名和分批备份，成品 null 优先，别名按值去重',async t=>{
  const root=await temp(t), archive=path.join(root,'第一册_v4_2.zip');
  await zip(archive,{'K01_成品_v4_2.json':work([band,shop]),'K01_纯字段版_v4_2.json':pure,
    '_分批过程备份/K01_成品_v4_2.json':{},'[旧稿]K01_成品_v4_2.json':{}});
  const second=path.join(root,'另一地区'), history=path.join(root,'_分批过程备份');
  await Promise.all([mkdir(second),mkdir(history)]);
  await writeFile(path.join(history,'K01_成品_v4_2.json'),'旧稿');
  await writeFile(path.join(second,'K02_成品_v4_2.json'),asJson({regionPack:'chubu',items:[{...band,id:'0Q000'}]}));
  const rows=await readApprovedVolumes([root,archive]), byId=new Map(rows.map(r=>[r.id,r]));
  assert.equal(rows.length,3);assert.equal(byId.get('0Q000').regionPack,'chubu');
  assert.equal(byId.get(band.id).name,'高茶屋站一带');assert.equal(byId.get(band.id).originalName,null);
  assert.equal(byId.get(band.id).summary,'测试生活带');assert.equal(byId.get(shop.id).originalName,shop.originalName);
  assert.deepEqual(byId.get(shop.id).searchAliases,['另名','商店别名']);
});

test('分册拒收冲突编号、无配套补丁、两表不符、父类、未说明的原名及错误地区',async t=>{
  const root=await temp(t), wf=path.join(root,'册_成品_v4_2.json'), pf=path.join(root,'册_纯字段版_v4_2.json');
  const publish=(filename,doc)=>writeFile(filename,asJson(doc));
  await publish(wf,work([shop]));await assert.rejects(readApprovedVolumes([root]),/补丁不一致/);
  await publish(pf,{...pure,typeIdMap:{}});await assert.rejects(readApprovedVolumes([root]),/补丁映射/);
  await publish(pf,{...pure,regionPack:'chubu'});await assert.rejects(readApprovedVolumes([root]),/地区不符/);
  await publish(pf,{...pure,regionPack:undefined});assert.equal((await readApprovedVolumes([root])).length,1);
  await publish(wf,work([{...shop,typeId:'in.retail'}]));await assert.rejects(readApprovedVolumes([root]),/四段细叶/);
  await publish(wf,work([{...shop,originalName:undefined}]));await assert.rejects(readApprovedVolumes([root]),/原名/);
  await publish(wf,work([shop]));await publish(path.join(root,'另一册_成品_v4_2.json'),work([{...shop,summary:'另一份内容'}]));
  await assert.rejects(readApprovedVolumes([root]),/两份回货内容冲突/);
});

test('正式分册登记别名经实际分表编译同时进入搜索与激活，备查旧名只存详情',async t=>{
  const root=await temp(t), classification=path.join(root,'base.zip');
  const source={id:shop.id,kind:'poi',taxonomyId:oldType,typeId:oldType,originalName:'采集旧名',parentId:'TEST-ADMIN',
    adminCode:'24001',prefectureCode:'24',lat:34.72,lon:136.51};
  const plain={...source,id:band.id,surfaceName:'河边公园'};
  await zip(classification,{'kinki/classified.json':[source,plain],'kinki-reserve/classified.json':[]});
  await zip(path.join(root,'别名册_v4_2.zip'),{'册_成品_v4_2.json':work([{...shop,fullNames:['正式店名','特有全名','備查旧名']}]),'册_纯字段版_v4_2.json':pure});
  const records=await readApprovedVolumes([path.join(root,'别名册_v4_2.zip')]);
  const files=new Map(),save=(key,bytes)=>files.set(key,JSON.parse(unzip(bytes)));
  const output={district:(_code,key,bytes)=>save(key,bytes),raw:save,json:(key,data)=>files.set('data/national/'+key,data)};
  const {official:spec}=compileRegionalPlaces({name:'kinki',zip:classification,admins:[{id:'TEST-ADMIN',officialCode:'24001',regionCode:'24'}],
    projection:{xScale:1,yScale:1,xOffset:0,yOffset:0,crs:'test'},main:output,optional:output,registry:new Set(),
    returns:new Map(records.map(row=>[row.id,row]))});
  const read=file=>files.get('data/national/'+file),row=read(spec.placeTables[0].path).rows.find(r=>r.id===shop.id);
  const search=read(spec.placeSearchPath).rows.find(([id])=>id===shop.id),activation=read(spec.placeActivationPath).rows.find(r=>r.id===shop.id);
  assert.deepEqual(row.searchAliases,['另名','商店别名']);assert.equal(row.originalName,'備查旧名');
  const words=['正式店名','另名','商店别名','商店別名'];
  assert.deepEqual(activation.fullNames,words);assert.deepEqual(activation.lookupTerms,[...words,'特有全名']);
  assert.deepEqual(activation.declaredFullNames,['正式店名','特有全名']);assert.deepEqual(row.fullNames,activation.declaredFullNames);
  assert.deepEqual(read(spec.placeActivationPath).rows.find(r=>r.id===plain.id).declaredFullNames,[]);
  assert.deepEqual(search[1],prepareSearchFields(words));assert.equal(search[2],newType);
  assert.equal(row.materialTypeId,newType);assert.equal(row.typePathIds.at(-1),newType);
  assert.equal(read(spec.approvedVolumePath).rows[0].baseV32TypeId,oldType);
});

test('维护增量从现有实体还原登记，沿用旧分片或自给激活模式都不会把别名升格',()=>{
  const detail={id:shop.id,name:'本店',searchAliases:['旧称'],fullNames:['本店','二号私宅','档案名'],originalName:'档案名',adminNodeId:'W',regionCode:'24'};
  const mode={id:shop.id,name:'本店',fullNames:['本店','旧称','档案名'],lookupTerms:['本店','旧称','档案名']};
  const data={core:{placeActivationPath:'words'},deltas:new Map(),previousDelta:{},read:()=>({rows:[mode]})};
  const edit={row:detail,lane:0}, current={base:new Map([[shop.id,edit]]),edits:new Map([[shop.id,edit]])};
  for(const patch of [{},{activationRows:[mode]}]) {
    const [next]=effectiveModes(data,patch,current).delta;
    assert.deepEqual(next.declaredFullNames,['本店','二号私宅']);
    assert.deepEqual(next.lookupTerms,['本店','旧称','二号私宅']);
  }
  current.edits.set(shop.id,{...edit,row:{...detail,fullNames:[]}});
  const [cleared]=effectiveModes(data,{},current).delta;
  assert.deepEqual(cleared.declaredFullNames,[]);
  assert.ok(!cleared.lookupTerms.includes('二号私宅'));
  const [stale]=effectiveModes(data,{activationRows:[mode]},current).delta;
  assert.ok(!stale.fullNames.includes('档案名'));
  assert.ok(!stale.lookupTerms.includes('档案名'));
  assert.ok(!Object.hasOwn(mode,'declaredFullNames'));
});
