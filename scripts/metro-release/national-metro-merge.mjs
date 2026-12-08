import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {PublishedRegions} from './region-v2-maintain.mjs';
import {RegionOutput, NATIONAL, pack, readJson, save} from './region-v2-io.mjs';
import {encodeReserveRows} from './region-v2-encode.mjs';
import {validateContentFile} from '../../src/content-file.js';
import {rebuildCapitalDirectory} from './capital-directory-types.mjs';

const dogRuns=new Set(['032DU','0AR0E']);
const leaf=row=>row.typeId || row.materialTypeId || row.classificationId || row.typePathIds?.at(-1);
const campusStages=new Map([
  ['in.education.nursery-elementary.elem-school',0],
  ['in.education.middle-high.middle-school',1],['in.education.middle-high.high-school',1],
  ['in.education.middle-high.middle-high-school',1],['in.education.middle-high.private-escalator-academy',1],
  ['in.education.university-vocational.university-campus',2],
]);
function preserveSchool(decision,patch) {
  if(!decision)return '';
  const action=decision.action,stage=campusStages.get(patch.newTypeId);
  if(['unit','reuse','review'].includes(action))return action;
  if(action==='keep' && stage!==undefined)return 'retain-non-campus';
  if(action==='campus' && stage!==decision.level)return 'verified-school-stage';
  return '';
}
function updatedRow(row,patch) {
  const type=patch.newTypeId, parts=type.split('.');
  const levels=[parts.slice(0,2).join('.'),parts.slice(0,3).join('.'),type];
  if(row.typePathIds?.[0]?.startsWith('layer:'))levels.unshift('layer:'+(parts[0]==='in'?'IN':'EX'));
  return {...row,categoryCode:patch.newCategoryCode,classificationId:type,materialTypeId:type,typeId:type,
    type:patch.newType,displayType:patch.newType,typePathIds:levels};
}

// Preserve the effective identities in the verified campus edition. Match the two earlier classification tables by ID only.
export function finishMetro({base,entry,output,receipt,patches,authors,authorOutput,audit,schoolDecisions,pilot,expectedCatalog}, {makeListing,preserveResources,finishCatalog}) {
  assert.notEqual(path.resolve(authors),path.resolve(authorOutput),'Keep the source collection read-only');
  assert.equal(path.dirname(path.resolve(authorOutput)),path.dirname(path.resolve(audit)),'Place the derived author file next to the separate audit');
  const view=new PublishedRegions(base,entry), prior=readJson(receipt);
  assert.equal(view.manifests.get('metro').version,'SDQ20261207.1');
  assert.ok(!view.core.placeDeltaPath && !view.reserve.placeDeltaPath,'Use the consolidated 12/07 edition');
  const decisions=new Map(readFileSync(schoolDecisions,'utf8').trim().split(/\r?\n/).map(line=>JSON.parse(line)).map(r=>[r.id,r]));
  const authorFile=readJson(authors),authorIds=new Set(authorFile.places.map(r=>r.id)),inherited=new Map();
  const diff=[],result={},listings=[],allIds=new Set(),dogs={},officialRows=[];
  const baseClass=new Map();
  for(const [lane,id,expected] of [['official','metro',1621],['reserve','metro-reserve',16760]]) {
    const delta=readJson(path.join(patches,'metro-'+lane+'-v32-delta.json'));
    const edits=new Map(delta.entries.map(e=>[e.id,e]));
    assert.equal(edits.size,expected);assert.equal(delta.changedRowCount,expected);
    const spec=lane==='official'?view.core:view.reserve,manifest=view.manifests.get(id);
    const out=new RegionOutput(output,id), changedFiles=new Set(),live=new Set();
    const fragment=structuredClone(manifest.nationalManifestFragment),canonical=fragment.canonicalPlaces;
    const search=view.read(id,spec.placeSearchPath);
    const tuples=new Map(search.rows.map(row=>[row[0],row]));
    const actions={};
    for (const table of canonical.placeTables) {
      const rows=view.effectiveTable(table);let changed=false;
      for (let i=0;i<rows.length;i++) {
        const source=rows[i];assert.ok(!allIds.has(source.id),source.id);allIds.add(source.id);
        if(dogRuns.has(source.id))dogs[source.id]={typeId:leaf(source),parentId:source.parentId || source.related?.find(r=>r.kind==='within')?.id};
        const patch=edits.get(source.id);
        if(patch){
          assert.ok(!dogRuns.has(source.id));live.add(source.id);
          const current=leaf(source),decision=decisions.get(source.id),preserve=preserveSchool(decision,patch);
          let outcome;
          if(preserve)outcome=preserve;
          else if(current===patch.newTypeId && source.categoryCode===patch.newCategoryCode)outcome='already-current';
          else {
            assert.ok(current===patch.oldTypeId || decision?.action==='campus',source.id+' changed before patch');
            const row=rows[i]=updatedRow(source,patch);changed=true;outcome='applied';
            const tuple=tuples.get(row.id);assert.ok(tuple,row.id+' search tuple');
            tuple[2]=patch.newTypeId;
          }
          actions[outcome]=(actions[outcome]||0)+1;
          diff.push([source.id,lane,decision?.action||'',current,patch.newTypeId,leaf(rows[i]),outcome,decision?.primary||'']);
        }
        if(lane==='official' && authorIds.has(source.id))inherited.set(source.id,rows[i]);
        if(lane==='official')officialRows.push(rows[i]);
        if(patch || dogRuns.has(source.id))baseClass.set(source.id,leaf(rows[i]));
      }
      if(changed){
        const raw=pack(lane==='reserve'?encodeReserveRows(rows):{rows});
        table.jsonBytes=raw.length;out.raw(NATIONAL+table.path,raw);changedFiles.add(NATIONAL+table.path);
      }
    }
    for (const patch of edits.values())if(!live.has(patch.id)) {
      const decision=decisions.get(patch.id);assert.ok(['archive','redirect'].includes(decision?.action),patch.id+' unresolved');
      const outcome=decision.action;actions[outcome]=(actions[outcome]||0)+1;
      diff.push([patch.id,lane,outcome,'',patch.newTypeId,'',outcome,decision.primary||'']);
    }
    assert.equal(Object.values(actions).reduce((a,b)=>a+b,0),expected);
    out.json(canonical.placeSearchPath,search);changedFiles.add(NATIONAL+canonical.placeSearchPath);
    if(lane==='official'){
      const asset=view.read(id,fragment.mapAssetsPath),logical=asset.medium.directory;
      const workTypes=authorFile.places.map(row=>{
        const source=inherited.get(row.id);
        return source ? {...row,typeId:leaf(source),type:source.displayType||source.type} : row;
      });
      const directory=rebuildCapitalDirectory(view.read(id,logical),officialRows,workTypes);
      out.json(logical,directory.directory);changedFiles.add(NATIONAL+logical);
      delete fragment.adminNodes; // already carried by the mandatory common package
      const listing=readJson(path.join(pilot,'catalog.json')).packages.find(p=>p.id==='metro');
      const geo=readJson(path.join(pilot,listing.manifestUrl));assert.equal(geo.chunks.length,2);
      preserveResources(out,geo,pilot);Object.assign(fragment,geo.nationalManifestFragment);
    }
    preserveResources(out,manifest,base,key=>!changedFiles.has(key));
    listings.push(makeListing(out,manifest,view.listings.get(id),fragment));
    result[lane]={inputs:expected,actions,rows:canonical.placeTables.reduce((sum,t)=>sum+t.count,0)};
  }
  assert.equal(allIds.size,535598);
  assert.equal(inherited.size,570);assert.equal(Object.keys(dogs).length,2);assert.equal(authorIds.size,605);
  let high=0;
  for(const row of authorFile.places) {
    const source=inherited.get(row.id);
    if(!source) {assert.ok(row.id>='0F0F9' && row.id<='0F0G7' && row.typeId,row.id);high++;continue;}
    const type=leaf(source);assert.ok(type,row.id);row.typeId=type;row.type=source.displayType||source.type;
  }
  assert.equal(high,35);
  const validation=validateContentFile(authorFile,{knownBoards:['japan']});
  assert.ok(validation.valid,JSON.stringify(validation.errors.slice(0,3)));
  const reference=readFileSync(authors,'utf8');
  const text=JSON.stringify(authorFile,null,2)+(reference.endsWith('\n')?'\n':'');
  save(authorOutput,Buffer.from(text));
  finishCatalog(output,[prior.listings[0],...listings,...prior.listings.slice(1)],{expectedCatalog});
  const published=new PublishedRegions(output,'catalog-reserve-delta.json');
  for(const desc of [...published.core.placeTables,...published.reserve.placeTables])for(const row of published.effectiveTable(desc)) {
    if(baseClass.has(row.id)){assert.equal(leaf(row),baseClass.get(row.id));baseClass.delete(row.id);}
    if(inherited.has(row.id))assert.equal(leaf(row),leaf(inherited.get(row.id)));
  }
  assert.equal(baseClass.size,0);
  save(audit,pack({version:'JP20261209.1',metro:result,authored:{total:605,inherited:570,unchanged:35},dogs,
    national:prior.rows,geoChunks:prior.geoChunks,deltaFields:['id','pool','campusAction','currentType','proposedType','finalType','outcome','redirectTarget'],delta:diff}));
  console.log(JSON.stringify({metro:result,authored:[570,high],dogs}));
}
