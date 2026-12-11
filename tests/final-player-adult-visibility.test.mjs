import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {playerAdultVisibility} from '../src/player-adult-visibility.js';
import {normalizeMapPointVisibility,isMapPointVisible} from '../src/map-point-categories.js';
import {createMapSearchSession} from '../src/map-search-session.js';
import {materialPackageId} from '../src/material-library.js';
import {buildMaterialsModel} from '../ui/materials.js';

const categories = {
  'in.adult':{id:'in.adult',name:'专属分类',layer:'IN'},
  custom:{id:'custom',name:'自建子类',layer:'IN',parentId:'in.adult'},
  topic:{id:'topic',name:'集会',layer:'EV'}, craft:{id:'craft',name:'手作',parentId:'topic',layer:'EV'},
};
const pieces = [
  {id:'base',categoryId:'craft',title:'手作',standingBody:true},
  {id:'special',categoryId:'craft',title:'手作·专场',adultOnly:true},
  {id:'catalog',categoryId:'custom',title:'通用正文',ownBody:true},
].map(row=>({...row,body:'测试正文',conditions:{},regionId:'@any'}));
const data={layerOrder:['TN','EV','IN','EX'],places:[],adminNodes:[],controlGroups:[],
  materialLibrary:{categories,fragments:Object.fromEntries(pieces.map(f=>[f.id,f])),regions:{}},
  packages:pieces.map(f=>({id:materialPackageId(f.id),materialFragmentId:f.id,layer:categories[f.categoryId].layer,hasBody:true,body:f.body}))};
function policy(mode,minutes,role='simple') {
  return playerAdultVisibility({engine:{data},bridge:{store:{read:()=>({extensionUi:{interfaceMode:role},livingJapanSettings:{adultPlacesMode:mode}})},
    session:{runtime:{directoryStoryState:()=>({clockEndpoint:{minutes,hour:Math.floor(minutes/60),minute:minutes%60}})}}}});
}

test('玩家地图和词条按同一故事时刻显示；作者可管理亲建类；混合主体仅保留可见切片',()=>{
  for (const [mode,minutes,role,allowed] of [
    ['hidden',1260,'simple',false],['night_open',1079,'simple',false],['night_open',1080,'simple',true],
    ['night_open',300,'simple',true],['night_open',301,'simple',false],['preset',720,'simple',true],['hidden',720,'author',true],
  ]) {
    const visibility=policy(mode,minutes,role);
    const pointFlags={custom:true,'风':true,other:false};
    const mapVisibility=normalizeMapPointVisibility(visibility.mapVisibility(pointFlags));
    for (const place of [{typeId:'custom'},{peer:{materialTypeId:'custom'}},{typeId:'in.adult.love-hotel'},{categoryCode:'风'}])
      assert.equal(isMapPointVisible(place,mapVisibility),allowed,JSON.stringify([mode,minutes,place]));
    assert.equal(isMapPointVisible({typeId:'other'},mapVisibility),false);
    assert.deepEqual(pointFlags,{custom:true,'风':true,other:false});
    const model=buildMaterialsModel({data},{readingOnly:role==='simple',showEmptySpatial:true,visibility});
    assert.equal(model.search('自建子类').length>0,allowed);
    assert.equal(model.search('专场').length>0,allowed);
    const subject=[...model.nodes.values()].find(row=>row.environmentSubject);
    assert.equal(subject.name,'手作');
    assert.equal(subject.sliceIds.length,allowed?2:1);
    assert.equal(model.packageNodes.has(materialPackageId('base')),true);
    assert.equal(model.packageNodes.has(materialPackageId('special')),allowed);
  }
});

test('地图搜索首屏、完整分页、同词缓存和额外收录点一起遵循玩家显隐',async ()=>{
  const items=[{id:'a',name:'样本',typeId:'in.adult'},{id:'b',name:'样本',typeId:'custom'},{id:'c',name:'普通样本'}];
  let update;
  const session=createMapSearchSession({scan:async(_,options)=>{
    options.onBatch(items,{phase:'exact-preview'});options.onBatch(items,{scanned:3});return{scanned:3};
  },onUpdate:event=>update(event)});
  for (const [mode,count] of [['preset',4],['hidden',1],['preset',4]]) {
    const shown=[];
    const result=await new Promise((resolve,reject)=>{
      update=e=>{ if(e.type==='first')shown.push(...e.result.items.map(x=>x.id)); if(e.type==='complete')resolve(e.result); if(e.type==='error')reject(Error(e.result.message));};
      session.start('样本',{regionFilter:policy(mode,720).regionFilter,pageSize:1,supplemental:[{id:'s',name:'样本',typeId:'custom'}]});
    });
    assert.equal(result.total,count); if(mode==='hidden')assert.ok(shown.every(id=>id==='c'));
    const rows=Array.from({length:result.pages},(_,page)=>session.page(result.queryId,{page,pageSize:1}).items[0].id).sort();
    assert.deepEqual(rows,count===1?['c']:['a','b','c','s']);
  }
  session.clear();
});


test('三个尺寸的玩家词条入口和阅读器在切换夜间、全天和作者模式后即时更新',systemBrowser,async t=>{
  const layouts=['desktop','portrait','mobile'];
  const imports=`import {mountMaterials} from './materials.js';
    import {createReader} from './reader.js';
    import {materialCategoryNodeId,materialPackageId} from '../src/material-library.js';
    import {environmentReadingSubject} from '../src/reading-data.js';`;
  const results=await runLayoutCheck(t,layouts,imports,async()=>{
    const data=await (await fetch('/fixture/terms.json')).json();
    const layout=new URL(location.href).searchParams.get('layout');
    const page=document.querySelector(layout==='desktop'?'#ljPackagesPage':'[data-page-root="package"]');
    page.hidden=false;page.style.display='flex';
    const config={extensionUi:{interfaceMode:'simple'},livingJapanSettings:{adultPlacesMode:'hidden'}};
    const engine={data,normalizeSettings:()=>({layers:{},groups:{},packages:{}}),normalizeTextOverrides:()=>({records:{}}),
      editableVariantsForPackage:pkg=>[{packageId:pkg.id,slotKey:'P/'+pkg.id,body:pkg.body}]};
    let minutes=720;
    const ui={layout,state:{page:'package'},engine,showPage:async()=>true,notify:()=>{},
      bridge:{store:{read:()=>config},session:{engine,runtime:{directoryStoryState:()=>({clockEndpoint:{
        hour:Math.floor(minutes/60),minute:minutes%60,minutes}})}}}};
    const materials=mountMaterials(ui),reader=createReader(ui);
    const open=async id=>{page.querySelector('[data-material-enter="'+id+'"]').click();await Promise.resolve();await Promise.resolve();};
    const assert=(v,s)=>{if(!v)throw Error(s);};
    const subject=environmentReadingSubject(data,{materialFragmentId:'base',packageIds:[materialPackageId('base')]});
    materials.render();await open('layer:IN');
    for(const [setting,time,role,count] of [['hidden',1260,'simple',1],['night_open',1080,'simple',2],['night_open',301,'simple',1],['preset',720,'simple',2],['hidden',720,'author',2]]){
      config.livingJapanSettings.adultPlacesMode=setting;config.extensionUi.interfaceMode=role;minutes=time;materials.render();
      assert(Boolean(page.querySelector('[data-material-node="'+materialCategoryNodeId('in.adult')+'"]'))===(count===2),setting+' 目录');
      assert(reader.variantsFor(subject).length===count,setting+' 阅读器切片');
    }
  },{'/fixture/terms.json':data},{waitForFrames:true});
  assert.deepEqual(results,layouts.map(()=>'ok'));
});
