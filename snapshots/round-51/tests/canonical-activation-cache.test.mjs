import assert from 'node:assert/strict';
import { createCatalog } from '../src/catalog.js';
import { canonicalAliasBucket } from '../src/canonical-places.js';

const rows=Array.from({length:5010},(_,index)=>({
  id:(20000+index).toString(36).toUpperCase().padStart(5,'0'),
  name:'实体'+index, nameSurfaceVersion:1, kind:'poi', regionCode:'13',
}));
const path='canonical/test-rows.json';
const buckets = new Map();
for (const row of rows) {
  const key = canonicalAliasBucket(row.id);
  if (!buckets.has(key)) buckets.set(key, []);
  buckets.get(key).push(row);
}
const payload=new Map([
  ['manifest.json',{adminNodes:[],regions:[{code:'13'}],canonicalPlaces:{
    parts:[{path,count:rows.length,regionCodes:['13']}],
    aliasParts:[...buckets.keys()].map(bucket=>({bucket,path:'aliases/'+bucket+'.json'})),
  }}],
  [path,{rows}],
  ...[...buckets].map(([bucket,items])=>['aliases/'+bucket+'.json',{aliases:Object.fromEntries(items.map(row=>[row.id,{id:row.id,path}]))}]),
]);
const baseUrl=new URL('https://local.test/Living-Japan/');
const fetcher=async value=> {
  const key=new URL(value).pathname.split('/data/national/')[1];
  return payload.has(key)?Response.json(payload.get(key)):new Response(null,{status:404});
};
const catalog=createCatalog({baseUrl,fetcher});
const first=rows[0].id;
try {
  for(const item of rows) assert.equal((await catalog.resolve(item.id)).id,item.id);
  assert.equal(catalog.stats().rawBuiltinEntries,5000);
  catalog.setPersonalPlaces({placeEdits:{overrides:{[first]:{name:'转存后的修改'}},created:{}}});
  assert.equal((await catalog.resolve(first)).name,'转存后的修改');
  assert.equal((await catalog.resolveBuiltin(first)).name,'实体0');
  assert.equal(catalog.stats().rawBuiltinEntries,5000);
  console.log(JSON.stringify({ticket:'LJ-050',pressureRows:rows.length,evictedThenReloaded:first,cache:catalog.stats(),pass:true}));
} finally {catalog.destroy();}
assert.equal(catalog.stats().rawBuiltinEntries,0);
