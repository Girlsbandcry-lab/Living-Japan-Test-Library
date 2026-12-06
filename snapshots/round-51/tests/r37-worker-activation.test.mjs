import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalAliasBucket} from '../src/canonical-places.js';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

test('R37 native browser Worker and inline activation retain complete author belts and second cores after repeated reads',systemBrowser,async t=>{
  const places=[
    {id:'44001',name:'青泉站商圈', kind:'life_area',livingAreaRole:'large'},
    {id:'44002',name:'御池站', kind:'station'},
    {id:'44003',name:'神保町·白石', kind:'life_area',livingAreaRole:'small'},
  ].map(r=>({...r,nameSurfaceVersion:1,adminNodeId:'ward',regionCode:'13'}));
  const path='details.json', root='/data/national/', files={};
  const aliasParts=places.map(({id})=>({bucket:canonicalAliasBucket(id),path:'aliases-'+id+'.json'}));
  for(const [i,{id}] of places.entries()) files[root+aliasParts[i].path]={aliases:{[id]:{id,path}}};
  files[root+path]={rows:places};
  files[root+'zones.json']={rows:[places[2]]};
  const activation=places.slice(0,2).map(r=>({prefix:r.name.slice(0,2),path:'index-'+r.id+'.json'}));
  for(const [i,p] of activation.entries())files[root+p.path]={rows:[places[i]]};
  files[root+'manifest.json']={adminNodes:[{id:'ward',name:'北山市',kind:'city'}],regions:[{code:'13'}],
    runtimeSource:{kind:'overture'},canonicalPlaces:{parts:[{path,regionCodes:['13']}], aliasParts,
      activationIndex:{parts:activation,registeredTermsOnly:true},livingAreaIndex:{parts:[{path:'zones.json',adminNodeIds:['ward']}]}}};
  const results=await runLayoutCheck(t,['desktop'],"import {createCatalog} from '/src/catalog.js';",async function(){
    const sent=Worker.prototype.postMessage, methods=[];
    Worker.prototype.postMessage=function(message,...transfer){methods.push(message.method);return sent.call(this,message,...transfer);};
    try {
      let reference;
      for(const useWorker of [true,false,true]){
        const svc=createCatalog({baseUrl:location.origin+'/',useWorker});
        try {
          svc.setAuthorPlaces([{id:'44001',name:'青泉站商圈'},{id:'44002',name:'御池站'}]);
          for(let pass=0;pass<2;pass++){
            const all=[];
            for(const [text,expected] of [['青泉','44001'],['御池','44002'],['北山市白石','44003']]){
              const found=await svc.activationCandidates([text]);
              if(found.length!==1 || found[0].id!==expected)throw Error('Missing '+expected+' for '+text+': '+JSON.stringify(found));
              all.push(found.map(r=>[r.id,r.name,r.kind,r.livingAreaRole||null]));
            }
            const value=JSON.stringify(all);
            if(reference && value!==reference)throw Error('Worker/inline candidate mismatch');
            reference=value;
          }
        } finally {svc.destroy();}
      }
      if(methods.filter(m=>m==='activationCandidates').length!==12)throw Error('Native Worker queries: '+JSON.stringify(methods));
    } finally {Worker.prototype.postMessage=sent;}
  },files);
  assert.deepEqual(results,['ok']);
});
