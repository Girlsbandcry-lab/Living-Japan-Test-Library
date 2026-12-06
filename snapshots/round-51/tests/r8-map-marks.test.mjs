import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/catalog.js';
import { placeMarkGeometry, placeMarkIcon, placeMarkColors, placeMarkLayers } from '../src/favorite-star.js';
import {readFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');

test('画布实绘验证日夜骑边、筛选下父楼保持清晰、展开后书签回到成员',async()=>{
  // The canvas recording fixture owns a simulated frame clock in its own process.
  await promisify(execFile)(process.execPath,[fileURLToPath(new URL('./map-favorite-star.test.mjs',import.meta.url))]);
});

test('三态共用方形章：夹页在星后，远景居中、近景骑边，夜间关闭底晕',async()=>{
 const css=await read('ui/place-reading.css');
 for(const [fav,body] of [[true,false],[false,true],[true,true]]){
  for(const micro of [true,false]){
   const layers=placeMarkLayers(fav,body,micro),svg=placeMarkIcon(fav,body,{micro});
   assert.equal(layers.length,Number(fav)+Number(body));
   assert.equal(svg.includes('lj-mark-fold'),body&&!micro);
   if(fav&&body){
    assert.deepEqual(layers.map(x=>x.kind),['book','star']);
    assert.ok(layers[0].pts[0][1]>layers[0].pts[1][1],'书签上沿向左倾斜');
    assert.ok(layers[1].sep && svg.includes('lj-mark-sep'));
    assert.ok(svg.indexOf('lj-mark-book')<svg.indexOf('lj-mark-star'));
   }
  }
  const far=placeMarkGeometry(fav,body,33,45,2,{centered:true}),near=placeMarkGeometry(fav,body,33,45,13);
  assert.deepEqual([far.x,far.y,far.radius,far.micro],[33,45,4.35,true]);
  assert.equal(near.micro,false);assert.equal(near.x,33-13*.74);assert.equal(near.y,45-13*.74);assert.equal(near.bookX,near.x);
 }
 for(const pal of Object.values(placeMarkColors))for(const value of Object.values(pal).filter(Boolean))assert.ok(css.includes(value));
 assert.equal(placeMarkColors.night.markHalo,'');assert.match(css,/body\[data-theme="night"\] .lj-place-medal .lj-mark-halo\s*\{\s*display:\s*none/);
 assert.ok(!css.includes('[data-place-mark="both"]'));
 assert.match(css,/\.lj-board-marker>\.lj-place-medal\{[^}]*width:12\.5px;height:12\.5px/);
 const runtime=await read('ui/runtime.css');
 assert.match(runtime,/\.lj-map-pick-icon-wrap>\.lj-place-medal\{[^}]*width:15\.5px;height:15\.5px/);
 const src=await read('src/national-map.js');
 assert.ok(src.includes('drawCircleIcon(iconContext,entity,13,13,11.5'));
 assert.ok(src.includes("iconHost.insertAdjacentHTML('beforeend',placeMarkIcon(fav,content))"));
 assert.ok(!src.includes("nameLine.insertAdjacentHTML('afterbegin',placeMarkIcon"));
});

test('不同尺寸站环和店标的三种骑边章连同日间底晕均不超过宿主直径六成，独立章热区包含完整墨迹',()=>{
  for (const [fav,body] of [[true,false],[false,true],[true,true]]) {
    for (const rim of [3,3.75,4.75,5.75,7.25,7.725,9.725,11.825,14]) {
      const mark=placeMarkGeometry(fav,body,50,50,rim);
      const points=placeMarkLayers(fav,body,mark.micro).flatMap(layer=>layer.pts);
      for(const axis of [0,1]) {
        const coords=points.map(p=>p[axis]*mark.radius);
        const halo=mark.micro?Math.min(1.55,mark.radius*.40):2;
        assert.ok(Math.max(...coords)-Math.min(...coords)+halo<=2*rim*.60);
      }
    }
    const mark=placeMarkGeometry(fav,body,50,50,0,{standalone:true});
    assert.ok(mark.micro && mark.centered);assert.equal(mark.x,50);assert.equal(mark.y,50);
    for(const layer of placeMarkLayers(fav,body,true))for(const [x,y] of layer.pts)
      assert.ok(Math.abs(x)*mark.radius<=mark.reach && Math.abs(y)*mark.radius<=mark.reach);
  }
});

test('真实目录从标记成员按代向上到子楼和父楼；更换标记后不沿用上次状态',async t=>{
 const parent='051X1',nested='051X2',shop='051XQ',station='ring',section='section';
 const row=(id,kind,within,ring)=>({id,name:id,kind,coordinates:{x:10,y:10},regionCode:'13',...(ring?{officialRail:{mapStationId:ring}}:{}),
  related:within?[{kind:'within',membershipKind:'facility_member',id:within}]:[]});
 const rows=new Map([row(station,'station'),row(section,'station',null,station),row('railshop','poi',section),row(parent,'facility'),row(nested,'facility',parent),row(shop,'poi',nested)].map(x=>[x.id,x]));
 for(const child of rows.values())for(const edge of child.related.filter(x=>x.kind==='within'))rows.get(edge.id).related.push({kind:'contains',membershipKind:'facility_member',id:child.id});
 const calls=[];
 class WorkerFixture {
  postMessage({id,method,args}){calls.push(method);let result;
   if(method==='init')result=true;
   else if(method==='canonicalResolve')result=rows.get(args[0])||null;
   else if(method==='canonicalFacilityMemberIds')result=[...rows.values()].filter(r=>r.related.some(e=>e.id===args[0])).map(r=>r.id);
   else if(method==='canonicalPeerRows'||method==='canonicalResolveLights')result=args[0].map(k=>rows.get(k));
   else if(method==='viewport')result={entities:[],anchors:[],contextAreas:[],editedPriorities:{ring:{...rows.get(station),mapRole:'station'}}};
   else throw Error('Unexpected '+method);
   queueMicrotask(()=>this.onmessage({data:{id,result:structuredClone(result)}}));
  }terminate(){}
 }
 const original=Object.getOwnPropertyDescriptor(globalThis,'Worker');
 Object.defineProperty(globalThis,'Worker',{value:WorkerFixture,configurable:true});
 t.after(()=>original?Object.defineProperty(globalThis,'Worker',original):delete globalThis.Worker);
 const catalog=createCatalog({baseUrl:'https://example.test/',packSnapshot:{},fetcher:async()=>Response.json({runtimeSource:{kind:'overture'},regions:[],canonicalPlaces:{parts:[]}})});
 const get=async (favoriteIds,bodyIds)=>catalog.viewport('metro',[0,0,200,200],{priorityIds:[...new Set([...favoriteIds,...bodyIds])],favoriteIds,bodyIds,mode:'detail'});
 let view=await get([shop],[shop,'railshop']);assert.ok(view.favoriteContainerIds.includes(parent)&&view.favoriteContainerIds.includes(nested));
 for(const id of [parent,nested,station])assert.ok(view.contentContainerIds.includes(id),id);
 assert.ok(!view.favoriteContainerIds.includes(station));
 const owner={...rows.get(parent),adminNodeId:'district',capitalFavoriteContainer:true,capitalContentContainer:true};
 const group=await catalog.requestFacilityGroup(parent,{favoriteIds:[shop],bodyIds:[shop,'railshop'],owner});
 assert.ok(group.members.some(x=>x.id===nested && x.capitalFavoriteContainer && x.capitalContentContainer));
 view=await get([],['railshop']);assert.ok(!view.contentContainerIds.includes(parent));assert.equal(view.favoriteContainerIds.length,0);assert.ok(calls.includes('canonicalResolve'));
});
