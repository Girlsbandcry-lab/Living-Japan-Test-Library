import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {inferMaterialRegionFromVenue,parseMaterialLeaves} from '../src/material-leaf-import.js';
import {inferClimateRegion,selectMaterialFragments} from '../src/material-library.js';
import {BUILTIN_METRO_TN_FRAGMENTS} from '../src/builtin-metro-tn-materials.js';
import {buildMaterialsModel} from '../ui/materials.js';
import {renderMaterialPreview} from '../ui/material-preview.js';

const runtime=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
const engine=createBaselineEngine(runtime);
const library=engine.data.materialLibrary;
const families={
  hokkaido:['hokkaido-sw','hokkaido-nw','hokkaido-east'], tohoku:['tohoku-nihonkai','tohoku-pacific'],
  kanto:['metro','kitakanto-koshin'],tokai:['tokai-coast','tokai-gifu'],
  kinki:['kinki-central','kinki-wakayama','kinki-north'], chugoku:['sanin','sanyo'],
  shikoku:['shikoku-seto','shikoku-pacific'], 'kyushu-s':['kyushu-s-main','amami'],okinawa:['okinawa-main','sakishima']
};
test('九个大区保留八个自然分类与全部指定子地域，有明确县归属的地点取最具体层级',()=>{
  const model=buildMaterialsModel(engine);
  for(const [parent, ids] of Object.entries(families)){
    const children=model.nodes.get('material-region:'+parent).children.map(id=>model.nodes.get(id));
    assert.deepEqual(new Set(children.filter(row=>row.kind==='material-region').map(row=>row.regionId)),new Set(ids));
    assert.equal(children.filter(row=>row.kind==='material-category'&&row.categoryId.startsWith('tn.')).length,8);
    for(const id of ids){
      const region=library.regions[id];assert.equal(region.parentId,parent);
      for(const code of region.prefectureCodes||[]) assert.equal(inferClimateRegion({prefectureCode:code},library),id);
    }
  }
  assert.equal(inferClimateRegion({prefectureCode:'01'},library),'hokkaido');
  assert.equal(inferClimateRegion({prefectureCode:'47'},library),'okinawa');
  assert.equal(inferClimateRegion({climateRegionId:'amami',prefectureCode:'46'},library),'amami');
  assert.deepEqual(library.regions.metro.prefectureCodes,['11','12','13','14']);
  assert.equal(BUILTIN_METRO_TN_FRAGMENTS.length,1142);
  for(const fragment of BUILTIN_METRO_TN_FRAGMENTS)assert.equal(library.fragments[fragment.id].regionId,'metro');
  assert.ok(model.search('首都圈').some(row=>row.regionId==='metro'&&row.kind==='material-region'));
});
test('新旧收稿文件夹和地域名称均落在同一正式编号',async()=>{
  for(const [name,id] of [['首都圈','metro'],['首都城市圈','metro'],['北关东·甲信','kitakanto-koshin'],['道东·鄂霍次克','hokkaido-east'],['先岛诸岛','sakishima']]){
    assert.equal(inferMaterialRegionFromVenue(name),id);
    const file={name:'审校样例.md',webkitRelativePath:'天气与四季/'+name+'/气候/审校样例.md',text:async()=>'示例。'};
    const parsed=await parseMaterialLeaves([file],{mapId:'jp',authorId:'sample',workId:'sample',version:'1'});
    assert.equal(parsed.fragments[0].regionId,id);
    assert.equal(parsed.regions.find(r=>r.id===id).name,library.regions[id].name);
  }
});
test('聊天与预览均可从空子地域回退到大区和全国，子地域填写后先取子稿',()=>{
  for(const id of Object.values(families).flat()){
    const parent=library.regions[id].parentId,category='tn.weather.clear';
    const chain=['jp',parent,id];
    function pick(bodies) {
      const fragments=Object.fromEntries(chain.map(region=>[region,{id:region,regionId:region,categoryId:category,title:region,ownBody:true,conditions:{}}]));
      const packages=chain.map(region=>({id:region,materialFragmentId:region}));
      const data={places:[],packages,materialLibrary:{...library,bindings:{},places:{},fragments}};
      return selectMaterialFragments({data,settings:{masterEnabled:true,tnAutoRegional:{mode:'all'}},placeContexts:[{entity:{id:'test-place',climateRegionId:id}}],storyState:{date:{month:6,day:1}},resolveBody:item=>({body:bodies[item.id]||''}),blockReason:()=>null}).diagnostics.selected;
    }
    for(const [bodies,winner] of [[{jp:'全国'},'jp'],[{jp:'全国',[parent]:'大区'},parent],[{jp:'全国',[parent]:'大区',[id]:'子地域'},id]]){
      const picked=pick(bodies);assert.deepEqual(picked.map(row=>row.id),[winner]);
      const rows=[...chain,'other'].filter(region=>region==='other'||bodies[region]).map(region=>({regionId:region,region,title:region,conditions:'不限',body:bodies[region]||'外地',slotKey:region}));
      const html=renderMaterialPreview({rows},[id],()=>'',library);
      assert.ok(html.indexOf('data-preview-slot="'+winner+'"')===html.indexOf('data-preview-slot='));
      assert.ok(html.indexOf('<details>')>html.indexOf('data-preview-slot="jp"'));
    }
  }
});
