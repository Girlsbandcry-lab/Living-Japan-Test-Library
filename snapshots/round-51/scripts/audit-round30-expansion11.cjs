'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const out = path.resolve(__dirname,'../docs/轮次交接/assets/round30/11');
const history = path.resolve(out,'../多地区追加与出发.json');
const fields = {
  parentEnabled:true,parentSummary:true,parentPeersEnabled:true,grandparentEnabled:true,grandparentSummary:true,
  grandparentPeersEnabled:true,outerAreaEnabled:true,currentSummary:'always',peers:true,containerPeers:true,
  members:'all',memberSceneQuotas:false,showOmitted:true,onlyIntroducedOrFavorite:false,
};
const numbers = {memberLimit:60,memberSummaries:3,peerLimit:12,peerSummaries:4,parentPeerLimit:7,
  parentPeerSummaries:2,grandparentPeerLimit:9,grandparentPeerSummaries:0,memberPerCategory:10};
const tags = {in:'下辖地点',out:'附近场所',p1:'附近片区',p2:'附近区域',outer:'附近大圈',p3:'附近大圈'};
const budget = {in:['memberLimit','memberSummaries'],out:['peerLimit','peerSummaries'],
  p1:['parentPeerLimit','parentPeerSummaries'],p2:['grandparentPeerLimit','grandparentPeerSummaries'],
  p3:['grandparentPeerLimit','grandparentPeerSummaries'],outer:['grandparentPeerLimit','grandparentPeerSummaries']};
const underground = '03XAM', chain=['02Z05','02X8Y','02X8Z','02XEM','02XFY','02XFZ','02XG0'];
const toy='04CL6',bay='06HNE',dense='04CK4';
const ts='2021年11月20日下午5点，大雪。';
module.exports = async function({page,actions,hash}) {
  const mode=process.env.LJ_R30_SUITE || 'limits';
  const report={mode,settingValues:numbers,host:'8964',cases:[],failures:[]}, texts={};
  const filename=path.join(out,mode+'.json');
  function save(){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(filename,JSON.stringify(report,null,2)+'\n');
    fs.writeFileSync(path.join(out,mode+'-背景.json'),JSON.stringify(texts,null,1)+'\n');}
  const places=new Map(JSON.parse(fs.readFileSync(history)).places.map(row=>[row.id,row]));
  const rows=new Map();
  async function row(id) {
    if(!rows.has(id)) rows.set(id,await page.evaluate(async id=>{
      const b=await LivingJapanReady, r=await b.catalog.resolve(id);
      if(!r)throw Error('缺少正式目录 '+id);
      const name=b.session.engine.outputTextForScript(r.name,b.session.engine.normalizeSettings(b.store.read().livingJapanSettings));
      return {id,name,kind:r.kind,summary:r.summary,role:r.livingAreaRole,children:(r.related||[]).filter(e=>e.kind==='contains').map(e=>e.id)};
    },id));
    return rows.get(id);
  }
  async function draft(id){
    if(places.has(id))return places.get(id).append;
    return '千叶县 成田市 '+(await Promise.all(chain.slice(0,chain.indexOf(id)+1).map(row))).map(x=>x.name).join(' ');
  }
  async function controls(){
    const f=await actions.open();
    if(!await f.locator('[data-lj-settings-tab="favorites"]:visible').count())await f.locator('#settingsButton:visible,.tools7 button[title="设置"]:visible').first().click();
    await f.locator('[data-lj-settings-tab="favorites"]:visible').first().click();
    const fold=f.locator('[data-settings-card="expansion"]');
    if(!await fold.evaluate(n=>n.open))await fold.locator('summary').click();
    return {f,fold};
  }
  async function apply(values) {
    const {f,fold}=await controls();
    for(const [k,v] of Object.entries(values)){
      const input=fold.locator('[data-place-expansion="'+k+'"]');
      const before=await input.evaluate(n=>n.type==='checkbox'?n.checked:n.value);
      if(String(before)===String(v))continue;
      if(typeof v==='boolean')await input.setChecked(v);
      else if(typeof v==='number'){await input.fill(String(v));await input.press('Tab');}
      else await input.selectOption(v);
      await f.waitForFunction(([key,value])=>{
        const {ui}=LivingJapanView;return ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings).placeExpansion[key]===value;
      },[k,v],{timeout:15000});
    }
    await actions.close();
  }
  async function scene(name){
    const {f}=await controls();
    const select=f.locator('[data-quota-field="peerQuotaScene"]').first();
    const fold=select.locator('xpath=ancestor::details[1]');
    if(!await fold.evaluate(n=>n.open)) await fold.locator('summary').first().click();
    await select.selectOption(name);
    await f.waitForFunction(v=>LivingJapanView.ui.engine.normalizeSettings(LivingJapanView.ui.bridge.store.read().livingJapanSettings).peerQuotaScene===v,name);
    await actions.close();
  }
  function expect(label,fn){
    try{fn();}catch(e){report.failures.push([label,e.message.slice(0,550)]);}
  }
  async function send(label,id,inspect,customText){
    let s;
    try{
      const cfg=await page.evaluate(async()=>{const b=await LivingJapanReady; const n=b.session.engine.normalizeSettings(b.store.read().livingJapanSettings);return {expansion:n.placeExpansion,scene:n.peerQuotaScene};});
      const input=customText||ts+'今天来到'+await draft(id)+'。';
      const r=await actions.send(input,'他们停下来整理手里的笔记。');
      const a=r.actual,d=a.diagnostics, exp=d.livingAreaExpansion||{};
      assert.ok(r.outgoing.includes(a.prompt)&&a.prompt.includes('<background_element>'),'宿主没有送出实际背景');
      const digest=hash(a.prompt);texts[digest]=a.prompt;
      s={label,id,input,scene:cfg.scene,options:cfg.expansion,ms:r.durationMs,promptHash:digest,chars:a.prompt.length,
        direct:d.placeMatch?.directPlaceIds||[],ids:a.packageIds,events:r.events.map(e=>e.name),floors:r.floors.length,
        groups:(exp.peerSelections||[]).filter(t=>t.parentId.startsWith('in:'+id+':')).flatMap(t=>t.groups.map(g=>({id:g.categoryId,quota:g.quota,selected:g.selectedIds.length,candidates:g.candidateIds.length}))),
        emitted:d.emittedPlaces,contexts:exp.outputContexts,sections:(exp.sections||[]).map(x=>({layer:x.layer,owner:x.ownerId,focus:x.sourceId,
          reason:x.hiddenReason,sourcePools:x.sourcePools,candidates:x.totalCandidateCount,filtered:x.filteredByIntroducedOnly,truncated:x.truncatedByLimit,chosen:x.outputIds||[],intros:x.introductionIds||[]})),
        material:(d.materialPipeline?.selected||[]).map(x=>({id:x.id,cat:x.categoryId,entity:x.entityId,packageId:x.packageId,attached:x.attached,regional:x.regional,keyword:x.keyword,typeReference:x.typeReference,bindings:x.bindingIds,activation:x.matchMode})),
        exclusives:(d.placeExclusiveEntries?.evaluated||[]).map(x=>({id:x.id,matched:x.matched,blocker:x.blocker}))};
      report.cases.push(s);
      const blocks=a.prompt.split(/(?=^### 【)/m);
      expect(label+' 焦点',()=>assert.ok(s.direct.includes(id),JSON.stringify(s.direct)));
      for(const z of s.sections.filter(x=>x.focus===id)){
        const type=z.layer.split(':')[0],b=budget[type];if(!b)continue;
        expect(label+' '+type+' 上限',()=>assert.ok(z.chosen.length<=cfg.expansion[b[0]] &&z.intros.length<=cfg.expansion[b[1]] && z.intros.every(v=>z.chosen.includes(v))));
        if(!z.chosen.length)continue;
        const owner=await row(type==='in'||type==='out'?id:z.owner);
        const block=blocks.find(t=>t.startsWith('### 【'+owner.name+'】'));
        const lines=block?.split(/\r?\n/)||[], i=lines.findIndex(t=>t==='- '+tags[type]+'：');
        const list=[];
        if(i>=0)for(const line of lines.slice(i+1)){if(!/^  - /.test(line))break; list.push(line);}
        expect(label+' '+type+' 归属与实际行',()=>assert.ok(i>=0&&list.length,owner.name+' / '+tags[type]));
        for(const rid of z.chosen){
          const {name}=await row(rid);
          expect(label+' '+type+' '+rid,()=>assert.ok(list.some(l=>l.includes(name)),name));
          if(z.intros.includes(rid))expect(label+' '+type+' 简介 '+rid,()=>assert.ok(list.some(l=>l.startsWith('  - '+name+'：')),name));
        }
      }
      for(const block of blocks.filter(t=>t.startsWith('### 【'))){
        const lines=block.split(/\r?\n/);
        for(let i=0;i<lines.length;i++)if(/^- (?:下辖地点|附近(?:场所|片区|区域|大圈))：$/.test(lines[i]))
          expect(label+' 空标题 '+lines[i],()=>assert.match(lines[i+1]||'',/^  - \S/));
      }
      if(inspect)await inspect(s,a.prompt,d);
      console.log(label,id,s.chars,'字',s.ms,'ms',report.failures.length,'异常');save();
    }catch(e){report.failures.push([label,e.stack.slice(0,800)]);save();throw e;}
    return s;
  }
  const settings={placeExpansion:{...fields},adultPlacesMode:'preset'};
  await actions.newChat(settings);
  if(mode==='limits'){
    await apply(numbers);
    for(const id of [toy,bay,dense])await send('数字异值全开 '+id,id);
    const singles={grandparentEnabled:false,grandparentSummary:false,grandparentPeersEnabled:false,outerAreaEnabled:false,
      parentEnabled:false,parentSummary:false,parentPeersEnabled:false,peers:false,containerPeers:false,currentSummary:'off',
      members:'areas',onlyIntroducedOrFavorite:true,showOmitted:false};
    const labels={grandparentPeersEnabled:'附近区域',outerAreaEnabled:'附近大圈',parentPeersEnabled:'附近片区',peers:'附近场所',containerPeers:'附近场所'};
    for(const [k,v] of Object.entries(singles)){
      await apply({[k]:v});const id=k==='outerAreaEnabled'?bay:toy;
      await send('独立切换 '+k,id,(s,text)=>{
        if(k==='containerPeers')expect('独立玩具店按普通场所列附近',()=>assert.ok(text.includes('- 附近场所：')));
        else if(labels[k])expect(k,()=>assert.ok(!text.includes('- '+labels[k]+'：')));
        if(k==='members')expect(k,()=>assert.ok(!text.includes('- 下辖地点：')));
        if(k==='showOmitted')expect(k,()=>assert.ok(!text.includes('还有未列出的地点')));
      });await apply({[k]:fields[k]});
    }
    const off={...Object.fromEntries(Object.keys(fields).filter(k=>typeof fields[k]==='boolean').map(k=>[k,false])),
      currentSummary:'off',members:'off'};
    await apply(off);await send('全部关闭',toy,(s,t)=>expect('全关',()=>assert.doesNotMatch(t,/^- (?:下辖地点|附近(?:场所|片区|区域|大圈))：/m)));
    await apply({...fields,memberPerCategory:7});
    for(const sc of ['daily','shopping','night','band']){
      await scene(sc);
      for(const on of [true,false]){
        await apply({memberSceneQuotas:on,memberLimit:60});
        await send('场景 '+sc+' '+on,dense);
      }
    }
    const scenes=report.cases.filter(c=>c.label.startsWith('场景 '));
    const delta=[];
    for(const c of scenes.filter(s=>s.options.memberSceneQuotas)){
      const off=scenes.find(s=>s.scene===c.scene&&!s.options.memberSceneQuotas);
      const others=new Map(off.groups.map(g=>[g.id,g]));
      for(const g of c.groups){
        const o=others.get(g.id);
        expect(c.scene+' 每类数量 '+g.id,()=>assert.ok(g.selected<=g.quota && (!o || o.quota<=off.options.memberPerCategory)));
        if(o&&g.quota!==o.quota&&g.selected!==o.selected)delta.push({scene:c.scene,category:g.id,on:g.selected,off:o.selected,onQuota:g.quota,offQuota:o.quota});
      }
    }
    report.categoryChanges=delta;
    await apply({memberPerCategory:0});
    await send('固定每类零',dense,s=>expect('下辖零',()=>assert.equal(s.groups.reduce((n,g)=>n+g.selected,0),0)));
    await apply({memberSceneQuotas:true});
    await send('场景忽略已置灰的零',dense,s=>expect('场景有实列',()=>assert.ok(s.groups.some(g=>g.selected>0))));
    expect('每个场景实际有分类受开关影响',()=>assert.ok(new Set(delta.filter(g=>g.off>g.onQuota).map(g=>g.scene)).size===4));
  }else if(mode==='depth'){
    await apply(numbers);
    for(const [i,id] of chain.entries()){
      await actions.newChat({...settings,placeExpansion:{...fields,...numbers}});
      await send('成田实际空间深度 '+(i+1),id);
    }
    for(const id of [toy,'07TL8','06HNJ','03MD4',underground,'00XXL','0DUB0']){
      await actions.newChat({...settings,placeExpansion:{...fields,...numbers}});
      await send('跨区独栋、店内及商场 '+id,id);
    }
  }else if(mode==='boundaries'){
    await actions.newChat({...settings,peerQuotaScene:'uniform',peerUniformQuota:20});
    await apply(numbers);
    const before=await send('博品馆未加测试简介',toy);
    const marks=before.sections.flatMap(s=>s.chosen.slice(0,8));
    await page.evaluate(async ids=>{
      const rt=(await LivingJapanReady).session.runtime;
      for(const id of new Set(ids))await rt.savePlaceEdit(id,{fields:{summary:'测试简介'+id}});
    },marks);
    const specToy=await send('同一博品馆按格设置分配简介',toy);
    const get=(c,layer)=>c.sections.find(x=>x.focus===c.id&&x.layer===layer);
    for(const [layer,n] of [['in',3],['out',4],['p1',2],['p2',0]]){
      expect('真实发送逐栏简介数 '+layer,()=>assert.equal(get(specToy,layer).intros.length,n));
    }
    expect('焦点附近名单精确触顶',()=>assert.equal(get(specToy,'out').chosen.length,numbers.peerLimit));
    expect('所属片区相邻精确触顶',()=>assert.equal(get(specToy,'p1').chosen.length,numbers.parentPeerLimit));
    await apply({grandparentPeerSummaries:1});
    const positive=await send('八个非默认正整数，附近区域附一条',toy);
    for(const [layer,n] of [['in',3],['out',4],['p1',2],['p2',1]]){
      expect('八个正数互异 '+layer,()=>assert.equal(get(positive,layer).intros.length,n));
      expect('只改一栏简介，名单不动 '+layer,()=>assert.deepEqual(get(positive,layer).chosen,get(specToy,layer).chosen));
    }
    await apply({grandparentPeerSummaries:0});
    const denseCap=await send('银座八丁目满额下辖',dense);
    expect('下辖总数达到设置上限',()=>assert.equal(get(denseCap,'in').chosen.length,numbers.memberLimit));
    const upperCap=await send('成田上级区域名额',chain[5]);
    expect('上级相邻达设置数量',()=>assert.equal(get(upperCap,'p2').chosen.length,numbers.grandparentPeerLimit));
    for(const [key,scope] of [['peerLimit','out'],['memberLimit','in'],['parentPeerLimit','p1'],['grandparentPeerLimit','p2']]){
      await apply({[key]:0});await send('名额归零 '+key,toy,(s)=>expect(key+' 只收起本列',()=>assert.equal(get(s,scope).chosen.length,0)));
      const sibling=budget[scope][1];await apply({[key]:numbers[key],[sibling]:numbers[sibling]});
    }
  }else if(mode==='fallback'){
    const objects=await page.evaluate(async()=>{
      const b=await LivingJapanReady, c=b.catalog;
      const members=e=>(e.related||[]).filter(x=>x.kind==='contains').map(x=>x.id);
      for(const areaId of ['04CK4','06HGE','03X1F','07TC0']){
        const area=await c.resolve(areaId);
        if(!area)continue;
        const list=await c.requestPeerRows(members(area),area,{memberTopology:true});
        const qualified=list.filter(e=>e?.name&&!e.livingAreaRole);
        const single=qualified.filter(e=>e.childCount===1||members(e).length===1);
        for(const shell of single){
          const full=await c.resolve(shell.id), children=members(full);
          if(children.length!==1)continue;
          const leaf=await c.resolve(children[0]);
          const others=qualified.filter(e=>e.id!==shell.id&&!members(e).includes(leaf.id)&&!e.childCount&&e.name);
          if(leaf?.name&&others.length>=3)return {area:{id:area.id,name:area.name},shell:{id:full.id,name:full.name},leaf:{id:leaf.id,name:leaf.name},others:others.slice(0,3).map(e=>e.id)};
        }
      }
      throw Error('在候选行政区未找到单店空母楼');
    });
    report.officialShell=objects;
    for(const introduced of [false,true]){
      await actions.newChat({...settings,favoritePlaceIds:objects.others,placeExpansion:{...fields,onlyIntroducedOrFavorite:introduced,peerLimit:3}});
      const f=await actions.open();
      if(!await f.locator('[data-map-query]:visible').count())await f.locator('[data-go="map"]:visible').first().click();
      const query=f.locator('[data-map-query]:visible').first();await query.fill(objects.leaf.name);
      const selected=f.locator('[data-map-search-row="'+objects.leaf.id+'"]:visible').first();
      await selected.waitFor({timeout:30000});
      const composer=page.locator('#send_textarea');await composer.fill(ts+'\n');
      await selected.locator('[data-lj-map="append"]').click();
      await page.waitForFunction(t=>document.querySelector('#send_textarea').value.includes(t),objects.leaf.name);
      const text=await composer.inputValue();await actions.close();
      await send('单店母楼补至同片区，筛选'+introduced,objects.leaf.id,(s,prompt)=>{
        const near=s.sections.find(x=>x.layer==='out'&&x.focus===objects.leaf.id);
        expect('楼内为零且从片区补进三个',()=>{
          assert.equal(near.sourcePools.find(p=>p.kind==='building').selectedCount,0);
          assert.equal(near.sourcePools.find(p=>p.kind==='area').selectedCount,3);
          assert.equal(new Set(near.chosen).size,3);
          assert.ok(prompt.includes('- 附近场所：'));
        });
      },text);
    }
  }else if(mode==='nearby-types'){
    const targets=[
      ['06HNJ','书店',false],['04CL6','有下辖的玩具店',false],['05WC1','有下辖的寺院',false],
      ['04CK4','小生活带',true],['048BJ','车站',true],['004I7','无租户购物中心',true],
      ['0053S','无租户时尚商厦',true],['03Y4P','百货',true],['01CZH','奥特莱斯',true],
      ['03X1G','写字楼',false],['03VIE','车站商业楼',true],['040EW','商业杂居楼',false],
      ['04GRT','大型地下商业街',false],['0429D','高架商业长廊',false],
    ];
    for(const [id,label,controlled] of targets){
      const place=await page.evaluate(async id=>{
        const b=await LivingJapanReady,entity=await b.catalog.resolve(id);
        const names=await import('/scripts/extensions/third-party/Living-Japan/src/injection-names.js');
        const prepared=await names.prepareInjectionPlace(entity,b.catalog);
        return {type:entity.typeId || entity.materialTypeId,kind:entity.kind,name:entity.name,
          address:names.qualifiedInjectionName(prepared,b.session.engine.data)};
      },id);
      const pair=[];
      await actions.newChat({peerQuotaScene:'uniform',peerUniformQuota:10,
        placeExpansion:{...fields,containerPeers:true,peerLimit:3,memberLimit:3}});
      for(const containerPeers of [true,false]){
        await apply({containerPeers});
        const result=await send(label+' · '+(containerPeers?'开':'关'),id,(s,t,d)=>{
          const sections=d.livingAreaExpansion.sections.filter(z=>z.sourceId===id);
          const inside=sections.find(z=>z.layer==='in'),outside=sections.find(z=>z.layer==='out');
          const allowed=!controlled||containerPeers;
          expect(label+' 附近准入',()=>assert.equal(outside.enabled,allowed));
          if(!allowed)expect(label+' 关闭后无附近',()=>assert.equal(outside.outputIds.length,0));
          else if(outside.eligibleCount>0)expect(label+' 候选进实际正文',()=>assert.ok(outside.outputIds.length));
          pair.push({inside:inside.outputIds.length,outside:outside.outputIds.length,eligible:outside.eligibleCount});
          s.nearbyGate={...place,controlled,containerPeers,enabled:outside.enabled,reason:outside.hiddenReason};
        },ts+'今天来到'+place.address+'。');
        assert.equal(result.id,id);
      }
      expect(label+' 下辖与附近独立',()=>assert.equal(pair[0].inside,pair[1].inside));
    }
  }else if(mode==='materials'){
    const ownId='r3011-own', manualId='r3011-manual', owner=toy;
    const manualBody='手动挂接验收甲。', exclusiveBody='限定暴雪验收乙。';
    async function controlsForTexts(binding,exclusive){
      await page.evaluate(async ({binding,exclusive,owner,ownId,manualId,manualBody,exclusiveBody})=>{
        const b=await LivingJapanReady,rt=b.session.runtime;
        const library=b.store.read().materialLibrary||{};
        for(const key of ['categories','places','bindings','fragments'])library[key]||={};
        library.categories[manualId]={id:manualId,name:'验收挂接类别',layer:'IN'};
        library.fragments[manualId]={id:manualId,categoryId:manualId,regionId:'@any',title:'验收手动条目',body:manualBody,enabled:true};
        library.places[owner]={id:owner,name:(await b.catalog.resolve(owner)).name};
        library.bindings[manualId]={id:manualId,entityId:owner,categoryId:manualId,enabled:binding};
        await rt.saveMaterialLibrary(library);
        const existing=b.session.engine.placeExclusiveEntriesFor(owner,b.store.read()).filter(e=>e.id!==ownId);
        await rt.savePlaceExclusiveEntries(owner,[...existing,{id:ownId,placeId:owner,title:'暴雪验收',enabled:exclusive,
          conditions:{weatherTypes:['heavy_snow']},body:exclusiveBody}]);
      },{binding,exclusive,owner,ownId,manualId,manualBody,exclusiveBody});
    }
    const cases=[
      ['正文、手挂、专属全开',true,true,true,'大雪',true,true],
      ['地点独立正文暂停',false,true,true,'大雪',true,true],
      ['手工挂接关闭',true,false,true,'大雪',false,true],
      ['场所专属暂停',true,true,false,'大雪',true,false],
      ['晴天排除暴雪专属',true,true,true,'晴朗',true,false],
      ['室内通道关闭',true,true,true,'大雪',false,false,{layers:{IN:false}}],
      ['具名地点总控关闭仍保留公共词条和时令',true,true,true,'大雪',true,false,{namedPlaceBodiesEnabled:false}],
    ];
    for(const [label,own,binding,exclusive,weather,wantManual,wantExclusive,extra] of cases){
      await actions.newChat({...settings,placeSwitches:{[owner]:own},...extra});await controlsForTexts(binding,exclusive);
      await send(label,owner,(s,t,d)=>{
        expect(label+' 手动挂接',()=>assert.equal(t.includes(manualBody),wantManual));
        expect(label+' 地点专属',()=>assert.equal(t.includes(exclusiveBody),wantExclusive));
        expect(label+' 地点独立正文',()=>assert.equal((s.emitted||[]).some(e=>e.placeId===owner&&e.hasBody),own && extra?.layers?.IN!==false && extra?.namedPlaceBodiesEnabled!==false));
        if(extra?.namedPlaceBodiesEnabled===false){
          expect(label+' 时令',()=>assert.ok(s.ids.some(id=>id.startsWith('LJ_FRAGMENT_builtin%3Atn.'))));
          expect(label+' 名录',()=>assert.ok(s.sections.filter(z=>z.focus===owner).every(z=>z.chosen.length===0)));
          expect(label+' 地点简介',()=>assert.ok(!(s.emitted||[]).find(e=>e.placeId===owner)?.hasIntroduction));
        }
        const hit=(d.materialPipeline?.selected||[]).find(e=>e.id===manualId&&e.bindingIds?.includes(manualId));
        expect(label+' 挂接证据',()=>assert.equal(Boolean(hit),wantManual));
      },'2021年11月20日下午5点，'+weather+'。今天走到了'+await draft(owner)+'。');
    }
    for(const id of ['03MD4','00XXL','02XG0',underground,'0DUB0']){
      await actions.newChat(settings);await send('正式库类别与专属 '+id,id);
    }
    const diner='02XG0';
    await actions.newChat({...settings,namedPlaceBodiesEnabled:false});
    await send('具名总控关闭仍带正式餐馆通稿',diner,(s,t,d)=>{
      const types=s.material.filter(m=>m.typeReference&&m.entity===diner);
      expect('真实餐馆通稿与季节同时保留',()=>assert.ok(types.some(m=>s.ids.includes(m.packageId)) && s.ids.some(id=>id.startsWith('LJ_FRAGMENT_builtin%3Atn.'))));
      expect('餐馆周边名录仍暂停',()=>assert.ok(s.sections.filter(z=>z.focus===diner).every(z=>!z.chosen.length)));
    });
    const selected=report.cases.flatMap(s=>s.material);
    expect('正式库无独立正文场所触发同类参考',()=>assert.ok(selected.some(m=>m.typeReference&&m.bindings?.some(b=>b.startsWith('auto:')))));
    expect('正式库的条件专属有真命中与拦截',()=>assert.ok(report.cases.some(c=>c.exclusives.some(e=>e.id!==ownId&&e.matched)) && report.cases.some(c=>c.exclusives.some(e=>e.id!==ownId&&!e.matched))));
  }else throw Error('未知套件 '+mode);
  save();assert.equal(report.failures.length,0,JSON.stringify(report.failures.slice(0,5)));return {reportFile:filename};
};
