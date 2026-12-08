import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createZipBytes} from '../src/workbench-zip.js';
import {readApprovedVolumes} from '../scripts/metro-release/approved-volumes.mjs';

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
