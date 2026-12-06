import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlaceReadingIndex,createPlaceReadingLookup,refreshPlaceReadingBody,readingAction} from '../src/place-reading.js';
import {placeMarkIcon} from '../src/favorite-star.js';
import {materialPackageId} from '../src/material-library.js';

const shop={id:'03YE5',materialTypeId:'cafe'};
const fragment=(id,categoryId)=>({id,categoryId,title:'通用资料',regionId:'@any',body:'可直接阅读'});
const fragments={f:fragment('f','cafe'),g:fragment('g','books')};
const data={packages:Object.values(fragments).map(f=>({id:materialPackageId(f.id),materialFragmentId:f.id,body:f.body})),
  materialLibrary:{fragments,bindings:{b:{entityId:shop.id,categoryId:'books'},c:{entityId:shop.id,categoryId:'books'}}}};
test('manual and shop-type generic entries are deduplicated, readable for both interface modes',()=>{
  const index=createPlaceReadingIndex(data), s=index.stats(shop);
  assert.equal(index.hasIndependentContent(shop),false);assert.equal(s.genCount,2);
  assert.equal(readingAction(s,false).text,'查看通用词条 (2)');assert.equal(readingAction(s,true).disabled,false);
  const none=index.stats({id:'00443'});
  assert.equal(readingAction(none,false).disabled,true);assert.equal(readingAction(none,true).text,'＋撰写正文');
});
test('empty personal overrides remove a bookmark; one nonwithdrawn entry still marks a place',()=>{
  const record={id:'local',title:'试验词条',conditions:{},body:'试验用文字',enabled:false};
  const authored={...data,packages:[...data.packages,{id:'p',placeId:shop.id,body:'手持地图'}],authorPlaceExclusiveEntries:{[shop.id]:[record]}};
  const i=createPlaceReadingIndex(authored),s=i.stats(shop);assert.equal(s.chars,4);assert.equal(s.indepCount,1);assert.equal(s.genCount,1);
  assert.equal(readingAction(s,false).text,'查看正文 4字 · 词条 1/1');
  const short=createPlaceReadingIndex(authored,{placeBodyOverrides:{[shop.id]:{main:{body:''}}}});
  assert.equal(short.hasIndependentContent(shop),true);assert.equal(short.stats(shop).hasProse,false);
  const cleared=createPlaceReadingIndex(authored,{placeBodyOverrides:{[shop.id]:{main:{body:''}}},placeExclusiveEntries:{[shop.id]:[{id:'local',withdrawn:true}]}});
  assert.equal(cleared.hasIndependentContent(shop),false);assert.equal(cleared.stats(shop).genCount,2);
});
test('the three states share one icon, no mark when neither applies',()=>{
  assert.equal(placeMarkIcon(false,false),'');assert.match(placeMarkIcon(true,false),/data-place-mark="favorite"/);
  assert.match(placeMarkIcon(false,true),/data-place-mark="content"/);assert.match(placeMarkIcon(true,true),/data-place-mark="both"/);
  assert.equal(placeMarkIcon(true,true).match(/<svg/g).length,1);
});
test('generic counts honor disabled packages, paused bindings, personal text and lazy author bodies',()=>{
  const f=fragment('f','cafe'), g=fragment('g','books');
  f.body='';f.sharedBodyRef={hasText:true};
  const [fp,gp]=[f,g].map(row=>({id:materialPackageId(row.id),materialFragmentId:row.id,body:row.body}));
  const library={fragments:{f,g},bindings:{c:{entityId:shop.id,categoryId:'cafe'},b:{entityId:shop.id,categoryId:'books'}}};
  const fixture={packages:[fp,gp],materialLibrary:library};
  assert.deepEqual(createPlaceReadingIndex(fixture).stats(shop).fragments.map(x=>x.id),['f','g']);
  assert.equal(createPlaceReadingIndex(fixture,{},p=>p.id!==gp.id).stats(shop).genCount,1);
  assert.equal(createPlaceReadingIndex(fixture,{livingJapanTextOverrides:{records:{['P/'+fp.id]:{body:''}}}}).stats(shop).genCount,1);
  library.bindings.c.enabled=false;
  assert.deepEqual(createPlaceReadingIndex(fixture).stats(shop).fragments.map(x=>x.id),['g']);
  library.bindings.secondBook={entityId:shop.id,categoryId:'books',enabled:false};
  assert.equal(createPlaceReadingIndex(fixture).stats({...shop,canonicalPlace:true}).genCount,0);
  assert.equal(createPlaceReadingIndex(fixture).stats(shop).genCount,1);
  const stored={placeExclusiveEntries:{[shop.id]:[{id:'gone',withdrawn:true}]}};
  assert.equal(createPlaceReadingIndex(fixture,stored).hasIndependentContent({...shop,exclusiveEntries:[{id:'gone',body:'旧稿'}]}),false);
});
test('both layouts read the same host index; a new save or a new data source invalidates it',()=>{
  let revision=0, hide=false, reads=0;
  const session={engine:{data,normalizeSettings:s=>s,packageEnabled:(p,s)=>!s.hide}};
  const lookup=createPlaceReadingLookup(session,{read(){reads++;return {livingJapanSettings:{hide}}}},()=>revision);
  const desktop=lookup(),portrait=lookup();assert.equal(portrait,desktop);assert.equal(reads,1);
  assert.equal(desktop.stats(shop).genCount,2);
  hide=true;revision++;
  const edited=lookup();assert.notEqual(edited,desktop);assert.equal(edited.stats(shop).genCount,0);
  assert.equal(lookup(),edited);assert.equal(reads,2);
  session.engine.data={...data};assert.notEqual(lookup(),edited);assert.equal(reads,3);
});

test('独立常驻按非空正文槽计数，专属词条单计，别名和正文加载不会重复登记',()=>{
  const place={id:'03YE5',packageIds:['main','second','second','season','generic','blank']};
  const entry={id:'evening',title:'晚间',body:'闭馆时段',enabled:true};
  const packages=[
    {id:'main',placeId:place.id,layer:'EX',authorBodyRef:{hasText:true,length:6}},
    {id:'second',placeId:place.id,layer:'EX',userSlotId:'second',body:'  第二篇  '},
    {id:'season',placeId:place.id,activation:{kind:'calendar_variant'},body:'季节稿'},
    {id:'blank',placeId:place.id,body:'  '},
    {id:'generic',placeId:place.id,materialFragmentId:'shared',body:'通稿'}
  ];
  const data={packages,authorPlaceExclusiveEntries:{[place.id]:[entry]}};
  function counts(i){const s=i.stats(place);return [s.proseCount,s.proseChars,s.indepCount,s.exclusiveChars]}
  const i=createPlaceReadingIndex(data);
  assert.deepEqual(counts(i),[2,9,1,4]);
  packages[0].body='改了';
  refreshPlaceReadingBody(data,'main');
  assert.deepEqual(counts(i),[2,5,1,4]);
  const edited=createPlaceReadingIndex(data,{placeBodyOverrides:{[place.id]:{main:{body:''}}}});
  assert.deepEqual(counts(edited),[1,3,1,4]);
  const own=createPlaceReadingIndex({packages:[]},{placeBodyOverrides:{'local':{main:{body:'自己的正文'}}}});
  assert.equal(own.stats({id:'local'}).proseCount,1);
  const mixed={packages:[{id:'extra',placeId:place.id,layer:'OTHER',body:'另存的正文'},
    {id:'main',placeId:place.id,layer:'EX',body:'主稿'}]};
  const mixedStats=createPlaceReadingIndex(mixed,{placeBodyOverrides:{[place.id]:{main:{body:''}}}}).stats(place);
  assert.equal(mixedStats.proseCount,1);
  assert.equal(mixedStats.proseChars,'另存的正文'.length);
});
