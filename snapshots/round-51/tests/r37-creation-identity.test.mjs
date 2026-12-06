import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCatalog} from '../src/catalog.js';
import {canonicalAliasBucket} from '../src/canonical-places.js';
import {createSession} from '../src/session.js';
import {createBaselineEngine} from '../src/baseline.js';
import {canDeletePersonalPlace} from '../ui/place-editor.js';

const base=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
test('旧个人记录占了官方点号时，冷暖目录、编辑页和地区详情都拒绝删除',async()=>{
  const duplicate='45011', personal='45012', official='45013';
  const region={code:'13'}, rows=[duplicate,official].map(id=>({id,name:'官方'+id,nameSurfaceVersion:1,kind:'poi',regionCode:'13'}));
  const parts=[{path:'full.json',regionCodes:['13'],count:2}];
  const buckets=[...new Set(rows.map(row=>canonicalAliasBucket(row.id)))];
  const aliasParts=buckets.map(bucket=>({bucket,path:'alias'+bucket+'.json'}));
  const files=new Map([['manifest.json',{runtimeSource:{kind:'overture'},adminNodes:[],regions:[region],canonicalPlaces:{parts,aliasParts}}],
    ['full.json',{rows}], ...aliasParts.map(a=>[a.path,{aliases:Object.fromEntries(rows.filter(r=>canonicalAliasBucket(r.id)===a.bucket)
      .map(row=>[row.id,{id:row.id,path:parts[0].path}]))}])]);
  const state={revision:1,extensionUi:{interfaceMode:'author'},placeEdits:{overrides:{},created:{
    [duplicate]:{name:'导入时重号'}, [personal]:{name:'个人新点'}
  }}};
  const store={read:()=>structuredClone(state),update:async()=>{throw Error('不得写入');}};
  const reads=[];
  const catalog=createCatalog({baseData:base,baseUrl:'http://example.test/',useWorker:false,fetcher:async value=>{
    const key=new URL(value).pathname.split('/data/national/')[1];reads.push(key);return Response.json(files.get(key));
  }});
  const prepare=Object.assign(async data=>{catalog.setPersonalPlaces(data);return false;},{resolve:id=>catalog.resolve(id),resolveBuiltin:id=>catalog.resolveBuiltin(id)});
  const session=createSession({store,engine:createBaselineEngine(structuredClone(base)),prepareUserData:prepare});
  const ui={bridge:{store,catalog}};
  try {
    catalog.setPersonalPlaces(state);
    assert.equal(await canDeletePersonalPlace(ui,official),false);
    assert.equal(reads.length,0,'普通官方点不需要另读资料');
    for(let pass=0;pass<2;pass++){
      const previousReads=reads.length;
      assert.equal((await catalog.resolveBuiltin(duplicate)).name,'官方'+duplicate);
      assert.equal(await canDeletePersonalPlace(ui,duplicate),false);
      assert.equal((await session.runtime.readPlaceEdit(duplicate)).canDeletePersonalPlace,false);
      await assert.rejects(session.runtime.deletePlaceEdit(duplicate),/只能删除个人自建/);
      assert.equal(await canDeletePersonalPlace(ui,personal),true);
      assert.equal((await session.runtime.readPlaceEdit(personal)).canDeletePersonalPlace,true);
      if(pass)assert.equal(reads.length,previousReads,'第二次验证复用目录分片');
    }
    state.extensionUi.interfaceMode='simple';
    const before=reads.length;
    assert.equal(await canDeletePersonalPlace(ui,personal),false);
    assert.equal(reads.length,before,'用户模式不查删除权限');
  } finally {catalog.destroy();}
});
