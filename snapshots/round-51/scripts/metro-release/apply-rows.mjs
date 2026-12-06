import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {applyMetroPointFixesToRows} from '../apply-metro-point-fixes.mjs';
import {IN_PLACE_TAXONOMY_V3,EX_PLACE_TAXONOMY_V3} from '../../src/place-taxonomy-v3.js';
import textScript from '../../src/legacy/text-script.js';
const [stage,patchPath]=process.argv.slice(2);
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const write=(p,v)=>writeFileSync(stage+'/'+p,JSON.stringify(v));
const patch=read(patchPath), rows=read(stage+'/target-rows.json');
const list=[...EX_PLACE_TAXONOMY_V3,...IN_PLACE_TAXONOMY_V3];
const nodes=new Map(list.map(n=>[n.id,n])),parents=new Set(list.map(n=>n.parentId));
assert.equal(nodes.size,680);assert.equal(list.filter(n=>!parents.has(n.id)).length,564);
for(const [id,fix] of Object.entries(patch.reclassifications)){
 const n=nodes.get(fix.to);assert.ok(n&&!parents.has(n.id),id);assert.equal(n.name,fix.type,id);assert.equal(n.prefix,fix.categoryCode,id);
 assert.equal(rows[id].classificationId,fix.from,id);
}
for(const [id,fix] of Object.entries(patch.renames))assert.equal(rows[id].name,fix.fromName,id);
for(const [id,fix] of Object.entries(patch.hierarchyFixes)){
 const row=rows[id];assert.equal(row.kind,'facility',id);
 assert.deepEqual(row.related.filter(e=>e.kind==='contains').map(e=>e.id),[fix.reparentChildId],id);
 assert.ok(rows[fix.reparentChildId].related.some(e=>e.kind==='within'&&e.id===id),id);
}
const {stats}=applyMetroPointFixesToRows(rows,patch);
assert.deepEqual(stats,{reclassified:18623,shellsFlattened:596,childrenReparented:596,renamed:84});
write('patched-rows.json',rows);write('taxonomy.json',list.map(({id,name,parentId,prefix,layer,iconId})=>({id,name,parentId:parentId||'layer:'+layer,layer,prefix,iconId})));
const convert=textScript.createConverter(read(stage+'/runtime/data/runtime/runtime.json').textConversion);
const names={};
for(const [id,fix] of Object.entries(patch.renames)){
 const name=fix.toName;
 const variants=t=>[...new Set([t,convert.toSimplified(t),convert.toTraditional(t)])];
 names[id]={add:variants(name),remove:variants(fix.fromName)};
}
write('name-forms.json',names);console.log(JSON.stringify(stats));
