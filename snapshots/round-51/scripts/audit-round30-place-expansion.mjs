// Run with the installed region-pack registry, then the output JSON. Reads only package resources.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import {createCatalog} from '../src/catalog.js';
import {composeRegionIndex} from '../src/region-pack-runtime.js';
import {createBaselineEngine,addUserDataToData} from '../src/baseline.js';
import {applyAuthorPlaces} from '../src/author-place-data.js';
import {createCanonicalContextPreparer} from '../src/place-identities.js';
import {isFloorSection,isSpatialShell} from '../src/place-expansion-options.js';
import {prepareInjectionPlace,qualifiedInjectionName} from '../src/injection-names.js';
import {surfaceNameOf} from '../src/place-surface-names.js';

const [registry,reportPath]=process.argv.slice(2);
const manifests=Object.values(JSON.parse(fs.readFileSync(registry)).packages).map(p=>p.installed?.manifest).filter(Boolean);
const files=Object.assign({},...manifests.map(m=>m.files)),chunks=new Map();
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const root=pathToFileURL(process.cwd()+'/'),index=composeRegionIndex(read('data/region-framework.json'),{manifests});
const reads=[];
function bytes(key) {
  const f=files[key];if(!f)return fs.readFileSync(key);
  if(!chunks.has(f.chunkId)){
    const zip=fs.readFileSync(path.join(path.dirname(registry),'living-japan-pack-'+f.chunkId+'.json.gz'));
    chunks.set(f.chunkId,JSON.parse(gunzipSync(zip)).files);
    if(chunks.size>12)chunks.delete(chunks.keys().next().value);
  }
  return Buffer.from(chunks.get(f.chunkId)[key],'base64');
}
const fetcher=async u=>{
  const key=decodeURIComponent(String(u).slice(root.href.length));
  reads.push(key);
  return key==='data/national/manifest.json'?Response.json(index):new Response(bytes(key));
};
fetcher.chunkFor=name=>files[name]?.chunkId;
const authors=read('data/materials/japan-metro-places-SDQ20261130-v4.json').places;
const data=applyAuthorPlaces(JSON.parse(bytes('data/runtime/runtime.json')),{places:authors});
const catalog=createCatalog({baseUrl:root,fetcher,baseData:data,useWorker:false});
catalog.setAuthorPlaces(authors);
const prepare=await createCanonicalContextPreparer({catalog,index:await catalog.loadIndex(),data,baseUrl:root,fetcher});
await prepare({});
const engine=createBaselineEngine(addUserDataToData(data,{}));
const text='2021年 11月20日 下午5点 大雪\n<!--traffic info： 从 东京都 港区 虎之门之丘周边 虎之门 升本处出发 驾车（或出租），至 东京都 中央区 银座八丁目 博品馆TOY PARK银座本店（目的地），所需时间约7分钟 -->';
if (process.argv.includes('--shells')) {
  const counts={rows:0,parents:0,emptyParents:0,bareFloors:0,namedFacilityWithoutSummary:0,floorLabel:0,floor:0},examples={};
  for (const key of Object.keys(files).filter(p=>p.startsWith('data/national/canonical/rows/'))) {
    const {rows}=JSON.parse(gunzipSync(bytes(key)));
    for (const row of rows) {
      counts.rows++;
      for(const field of ['floor','floorLabel']) if (row[field]!==undefined && row[field]!==null && String(row[field]).trim()) {
        counts[field]++;if(!examples[field])examples[field]={id:row.id,name:row.name,field,value:row[field]};
      }
      const child=row.related?.find(e=>e.kind==='contains');if(!child)continue;
      counts.parents++;
      const tag=!surfaceNameOf(row)?'emptyParents':isFloorSection(row)?'bareFloors':!row.summary?.trim()&&row.kind==='facility'?'namedFacilityWithoutSummary':'';
      if (!tag)continue;
      counts[tag]++;
      if (!examples[tag] || tag==='bareFloors' && row.name==='2F' && examples[tag].name!=='2F') {
        examples[tag]={id:row.id,name:row.name,kind:row.kind,shell:isSpatialShell(row),summary:row.summary,childId:child.id};
      }
    }
  }
  for(const e of Object.values(examples)) {
    if(!e.childId)continue;
    const child=await catalog.resolve(e.childId);
    if(!child)continue;
    const withParents=await prepareInjectionPlace(child,catalog);
    e.childAddress=qualifiedInjectionName(withParents,data);e.childName=child.name;
  }
  const id='009N3',place=await catalog.resolve(id),settings=engine.normalizeSettings({});
  const prepared=await prepare.prepareRequest([],settings,{engine,focusPlaceId:id,calendarTrial:true});
  const entry=prepared.livingExpansion.entries.find(e=>e.entity.id===id);
  const selected=entry.addressParents.map(row=>({id:row.id,name:row.name}));
  const directParents=await Promise.all(place.related.filter(e=>e.kind==='within').map(async e=>{
    const parent=await catalog.resolve(e.id);return {id:parent.id,name:parent.name};
  }));
  assert.ok(directParents.length>1);assert.equal(selected.filter(row=>directParents.some(p=>p.id===row.id)).length,1);
  const selectedObjects=[place,...await Promise.all(selected.map(p=>catalog.resolve(p.id)))];
  for(let i=1;i<selectedObjects.length;i++)assert.ok(selectedObjects[i-1].related.some(e=>e.kind==='within'&&e.id===selectedObjects[i].id));
  console.log(JSON.stringify({counts,examples,multiParent:{id,name:place.name,directParents,selectedChain:selected}}));catalog.destroy();process.exit(0);
}
const cases=[];
const bay='东京都 江东区 丰洲站·LaLaport周边 丰洲Bayside Cross', favorite={favoritePlaceIds:['06HNJ']};
async function sample(label,id,input,config={},top={}){
  const settings=engine.normalizeSettings({...top,placeExpansion:{peers:true,containerPeers:true,members:'all',parentPeersEnabled:true,grandparentPeersEnabled:true,outerAreaEnabled:true,showOmitted:true,...config}});
  const messages=[{is_user:true,mes:input}];
  const start=performance.now(),prior=reads.length;
  const prepared=await prepare.prepareRequest(messages,settings,{engine,requestType:'normal'});
  assert.ok(prepared.directPlaceIds.includes(id),label+': '+JSON.stringify(prepared.directPlaceIds));
  const result=engine.runEngine(messages,settings,prepared),diag=result.diagnostics.livingAreaExpansion;
  const lines=result.prompt.split('\n');
  for(let n=0;n<lines.length;n++)if(/^-(?: 下辖地点| 附近场所| 附近片区| 附近区域| 附近大圈)：$/u.test(lines[n]))
    assert.match(lines[n+1],/^  - \S/u,'空名单标题不得进入提示词');
  for(const item of diag.outputContexts)if(!item.isFocus){
    const hasAttached=diag.placedMaterials.some(p=>p.entityId===item.id);
    if(!hasAttached && !item.hasIntroduction && !item.lists.length) {
      assert.ok(lines.some((s,n)=>s.startsWith('### 【'+item.name+'】') && lines[n+1]?.trim()),'无文字的非焦点块应收起');
    }
  }
  const elapsedMs=+(performance.now()-start).toFixed(1),resources=reads.slice(prior);
  const own=await catalog.resolve(id),parents=await Promise.all(own.related.filter(r=>r.kind==='within').map(r=>catalog.resolve(r.id)));
  const raw=await catalog.browsePage(catalog.browseEntryId(own),{offset:0,limit:200,mapChildren:true});
  const entry=prepared.livingExpansion.entries.find(e=>e.entity.id===id);
  const sections=diag.sections.map(s=>({...s,owner:s.ownerId===id?own.name:entry.ancestors?.find(r=>r.id===s.ownerId)?.name}));
  const note={label,id,kind:own.kind,name:own.name,directPlaceIds:prepared.directPlaceIds,officialChildren:raw.total,
    settings:{...config,...top},elapsedMs,resourceReads:resources.length,uniqueResources:new Set(resources).size,
    directoryReads:resources.filter(s=>s.includes('/geographic/')).length,detailReads:resources.filter(s=>s.includes('/rows/')).length,
    declared:own.childCount,rawContains:own.related.filter(e=>e.kind==='contains').length,
    parents:parents.map(p=>({id:p.id,name:p.name,kind:p.kind,contains:p.related.filter(e=>e.kind==='contains').length})),
    path:entry.ancestors?.map(r=>[r.id,r.name,r.livingAreaRole || r.kind]),sections,outputContexts:diag.outputContexts,
    outputHeadings:result.prompt.split('\n').filter(s=>s.startsWith('### 【')||/^-(?: 下辖| 附近)/u.test(s)),
    omittedLines:result.prompt.split('\n').filter(s=>s==='还有未列出的地点。').length};
  cases.push(note);console.log(label,JSON.stringify({...note,sections:sections.map(s=>[s.layer,s.owner,s.totalCandidateCount,s.filteredByIntroducedOnly,s.outputIds.length]),outputHeadings:note.outputHeadings.slice(0,7)}));
  return note;
}
const densityMode=process.argv.find(arg=>arg.startsWith('--density='));
if(densityMode) {
  const config={onlyIntroducedOrFavorite:densityMode.endsWith('on')};
  const runs=[];
  for(const label of ['首次','重复']) {
    const r=await sample(label,'06HNE',bay,config,favorite);
    runs.push({label,elapsedMs:r.elapsedMs,resourceReads:r.resourceReads,uniqueResources:r.uniqueResources,directoryReads:r.directoryReads,
      detailReads:r.detailReads,lists:r.sections.map(s=>({layer:s.layer,total:s.totalCandidateCount,shown:s.outputIds.length}))});
  }
  fs.writeFileSync(reportPath,JSON.stringify(runs));catalog.destroy();process.exit(0);
}
const h=await sample('路线终点及完整展开','04CL6',text);assert.equal(h.kind,'facility');assert.equal(h.rawContains,10);assert.equal(h.officialChildren,10);
assert.ok(h.parents.some(p=>p.id==='04CK4'&&p.contains===146));assert.ok(h.outputHeadings.some(t=>t.includes('京桥地域')));
const filteredMuseum=await sample('同路线开启仅有介绍或收藏','04CL6',text,{onlyIntroducedOrFavorite:true});
assert.ok(!filteredMuseum.outputHeadings.includes('- 下辖地点：') && filteredMuseum.sections[0].hiddenReason==='all_filtered');
await sample('丰洲3的商业容器对照','06HNI','东京都 江东区 丰洲 Urban Dock LaLaport丰洲3',{onlyIntroducedOrFavorite:true});
const closed=await sample('白板母楼按直接下辖列出','06HNE',bay,{onlyIntroducedOrFavorite:false},favorite);
const promoted=await sample('丰洲3未入选时递补收藏书店','06HNE',bay,{onlyIntroducedOrFavorite:true},favorite);
assert.ok(closed.sections[0].outputIds.includes('06HNI') && !closed.sections[0].outputIds.includes('06HNJ'));
assert.ok(promoted.sections[0].outputIds.includes('06HNJ') && !promoted.sections[0].outputIds.includes('06HNI'));
const tenant=await prepareInjectionPlace(await catalog.resolve('04CL7'),catalog);
const nearby=await sample('馆内优先，银座八丁目真实片区补足','04CL7',qualifiedInjectionName(tenant,data),
  {peerLimit:2,onlyIntroducedOrFavorite:true},{favoritePlaceIds:['04CL8','04D2K']});
const nearbyRow=nearby.sections.find(s=>s.layer==='out');
assert.deepEqual(nearbyRow.outputIds,['04CL8','04D2K']);
assert.deepEqual(nearbyRow.sourcePools.map(pool=>[pool.kind,pool.selectedCount]),[['building',1],['area',1]]);
assert.ok(nearby.outputContexts.find(context=>context.id===tenant.id && context.isFocus).lists.some(list=>list.label==='附近场所' && list.count===2));
for(const id of ['02XG0','03XAM','03JLX']) {
  const place=await prepareInjectionPlace(await catalog.resolve(id),catalog);
  const deep=await sample('深层场馆的实际行政与空间路径',id,qualifiedInjectionName(place,data),{onlyIntroducedOrFavorite:true});
  assert.ok(deep.path.some(([, ,role])=>role==='large'));
  assert.ok(!deep.outputContexts.some(item=>!item.isFocus && !item.hasIntroduction && !item.lists.length));
}
const report={source:'本机已安装的common和metro正式资料，605处作者资料与正式目录真实读取，在隔离Node引擎运行。',input:text,cases};
report.shellScope=JSON.parse(execFileSync(process.execPath,[process.argv[1],registry,reportPath,'--shells'],{encoding:'utf8'}));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lj-round30-density-'));
try {
  report.freshVsWarm={environment:'两个新Node进程分别首次查询丰洲Bayside Cross，再在本进程立即重复。请求数为实际资料资源读，不含程序启动；首轮计时含读取、解压和提示词组装。'};
  for(const mode of ['off','on']) {
    const dest=path.join(dir,mode+'.json');
    execFileSync(process.execPath,[process.argv[1],registry,dest,'--density='+mode],{stdio:['ignore','ignore','inherit']});
    report.freshVsWarm[mode]=read(dest);
  }
} finally {
  for(const name of ['off.json','on.json']) if(fs.existsSync(path.join(dir,name)))fs.unlinkSync(path.join(dir,name));
  fs.rmdirSync(dir);
}
if (process.argv.includes('--host')) {
  const host=createRequire(import.meta.url)('./full-flow-map-check.cjs');
  try {
    await host.boot('desktop');
    const composer=host.page.locator('#send_textarea');
    await composer.fill(text);
    const run=async name=>{
      const entry=await host.page.evaluate(async()=>{
        const b=await window.LivingJapanReady, start=performance.now();
        const r=await b.session.preview(), d=r.diagnostics;
        return {ms:+(performance.now()-start).toFixed(1), ids:d.placeMatch.directPlaceIds, wrapped:r.prompt.includes('<background_element>'),
          sections:d.livingAreaExpansion.sections,contexts:d.livingAreaExpansion.outputContexts,
          omitted:r.prompt.split('\n').filter(line=>line==='还有未列出的地点。').length};
      });
      assert.deepEqual(entry.ids,['04CL6']);assert.ok(entry.wrapped);
      assert.equal(entry.sections.find(s=>s.layer==='in').directChildCount,10);
      report.browser8964.push({name,...entry});
    };
    report.browser8964=[];
    await run('冷窗直接在宿主输入完整交通草稿');
    await host.f.locator('#settingsButton:visible,.tools7 button[title="设置"]:visible').first().click();
    await host.f.locator('[data-lj-settings-tab="favorites"]:visible').first().click();
    const fold=host.f.locator('details[data-settings-card="expansion"]');
    if(!await fold.evaluate(n=>n.open))await fold.locator('summary').click();
    async function setField(key,value) {
      const input=fold.locator('[data-place-expansion="'+key+'"]');
      const before=await input.evaluate(n=>n.type==='checkbox'?n.checked:n.value);
      if(String(before)===String(value))return;
      const old=await input.elementHandle();
      if(typeof value==='boolean')await input.setChecked(value);
      else if(key==='members')await input.selectOption(value);
      else {await input.fill(String(value));await input.press('Tab');}
      await host.f.waitForFunction(node=>!node.isConnected,old,{timeout:20000});
      await host.f.waitForFunction(([key,value])=>{
        const {ui}=LivingJapanView;
        return ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings).placeExpansion[key]===value;
      },[key,value],{timeout:10000});
    }
    for(const key of ['containerPeers','showOmitted','parentPeersEnabled','grandparentPeersEnabled','outerAreaEnabled']){
      await setField(key,true);
    }
    await setField('members','all');await setField('memberSceneQuotas',false);
    await setField('memberPerCategory',20);await setField('memberLimit',24);
    await setField('onlyIntroducedOrFavorite',false);
    await run('设置页实际关闭仅有介绍或收藏');
    assert.equal(report.browser8964[1].sections.find(s=>s.layer==='in').outputIds.length,10);
    await setField('onlyIntroducedOrFavorite',true);
    await run('设置页实勾仅有介绍或收藏、显示省略、显示外层、附近及其相邻片区');
    assert.ok(!report.browser8964[2].contexts.find(c=>c.isFocus)?.lists.some(l=>l.label==='下辖地点'));
    assert.equal(report.browser8964[2].sections.find(s=>s.layer==='in').outputIds.length,0);
  } finally {await host.close();}
}
fs.mkdirSync(path.dirname(reportPath),{recursive:true});fs.writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');catalog.destroy();
