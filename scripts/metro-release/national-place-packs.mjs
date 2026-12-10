import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { NATIONAL, pack, sha } from './region-v2-io.mjs';
import { writeTable, searchBytes, activationModeWithNames } from './region-v2-places.mjs';
import { normalizeSurfacePlaceEntity, storedPlaceNames } from '../../src/place-surface-names.js';
import { createStationPresenter } from '../../src/station-presentation.js';
import { prepareSearchFields } from '../../src/search-text.js';
import { IN_PLACE_TAXONOMY_V3,EX_PLACE_TAXONOMY_V3,canonicalPlaceTypeNode } from '../../src/place-taxonomy-v3.js';
import textScript from '../../src/legacy/text-script.js';
import traditionalPhrases from '../../data/text-conversion-s2t.js';
import {readJson} from './region-v2-io.mjs';

export const classifiedPackages = ['kinki','kitakanto','chubu','hokkaido','kyushu-okinawa','tohoku','chugoku','shikoku'];
export const runtimePackage = name => name.replace('kitakanto','kanto');

export function zipJson(zip, member) {
  // bsdtar is part of Windows. Python's standard library also reads ZIP members on Unix.
  const windows = process.platform === 'win32';
  const command = windows ? 'tar.exe' : 'python3';
  const args = windows ? ['-xOf',zip,member] :
    ['-c','import sys,zipfile;sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))',zip,member];
  return JSON.parse(execFileSync(command,args,{maxBuffer:180*1024*1024,windowsHide:true}));
}

const cmp = (a,b) => a<b ? -1 : a>b ? 1 : 0;
const boundsOf = boxes => boxes.reduce((a,b)=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])]);
const byCode = rows => new Map(rows.map(row=>[row.officialCode,row]));
const presentStation=createStationPresenter();
const taxonomyLabels=new Map([...IN_PLACE_TAXONOMY_V3,...EX_PLACE_TAXONOMY_V3].map(row=>[row.id,row.name]));
let converter;
export function acceptedWords(name,aliases=[]) {
  converter ||= textScript.createConverter({...readJson(new URL('../../data/empty-runtime.json',import.meta.url)).textConversion,s2t:traditionalPhrases});
  return [...new Set([name,...aliases].flatMap(word=>[word,converter.convert(word,'simplified'),converter.convert(word,'traditional')]).filter(Boolean))];
}
export function acceptedTypePath(id){
  const leaf=canonicalPlaceTypeNode(id),chain=[];
  assert.ok(leaf?.isLeaf,id);
  for(let node=leaf;node;node=canonicalPlaceTypeNode(node.parentId))chain.unshift(node.id);
  return ['layer:'+leaf.layer,...chain];
}
function surfaceFor(raw, returned) {
  const official=returned?.name || raw.surfaceName?.trim();
  const source=official || raw.originalName;
  const beltTail=/^(.*(?:駅|站|驛|驿))(一带|周边)$/u.exec(source);
  const name=official ? source : raw.kind==='station' ? presentStation({name:source,kind:'station'}).name :
    beltTail ? presentStation({name:beltTail[1],kind:'station'}).name+beltTail[2] : source;
  return normalizeSurfacePlaceEntity({name,...(returned ? {originalName:returned.originalName,searchAliases:returned.searchAliases} : official && {originalName:raw.originalName})});
}

function spansFor(members, districts) {
  const index = new Map(districts.map((name,i)=>[name,i]));
  const spans = [];
  members.sort((a,b)=>a[0]-b[0]);
  for (const [n,district,lane] of members) {
    const last = spans.at(-1), key = index.get(district);
    if (last && last[1]+1===n && last[2]===key && last[3]===lane) last[1] = n;
    else spans.push([n,n,key,lane]);
  }
  return spans;
}

// LJ-R59B-NATIONAL-PLACES: the numbered catalog and archive names have distinct uses.
export function compileRegionalPlaces({name,zip,admins,projection,main,optional,registry,returns}) {
  const packages=[name,name+'-reserve'];
  const id = runtimePackage(name), source = byCode(admins), districtOf = new Map();
  const laneMaps=[], locatorRows=[], links=[], counts=[], vocabularies=[];
  const audit = {formal:0,reserve:0,publishedNames:0,returnedNames:0,returnedIntros:0,archivedNames:0,draftNames:0,draftEqualsOriginal:0,coordinates:0};
  for (const [lane,sourceName] of packages.entries()) {
    const rows = zipJson(zip,sourceName+'/classified.json');
    const spec = {schemaVersion:2,nameSurfaceVersion:1,placeTables:[],counts:{canonicalPlaces:rows.length,located:rows.length}};
    const districts = new Map(), vocab=[], activation=[];
    Object.assign(spec.counts,{sourcePlaces:0,structurePlaces:0,poiPlaces:0,facilityPlaces:0});
    const output = lane ? optional : main;
    for (const raw of rows) {
      assert.match(raw.id,/^[0-9A-T][0-9A-Z]{4}$/);
      assert.ok(!registry.has(raw.id),'Duplicate point '+raw.id); registry.add(raw.id);
      const admin=source.get(raw.adminCode);
      assert.ok(admin && admin.regionCode===raw.prefectureCode,raw.id+' administrative identity');
      assert.ok(raw.typeId && raw.taxonomyId===raw.typeId,raw.id+' classification');
      assert.ok(raw.parentId && raw.originalName,raw.id);
      const x=Number(raw.lon)*projection.xScale+projection.xOffset, y=Number(raw.lat)*projection.yScale+projection.yOffset;
      assert.ok(raw.lon && raw.lat && Number.isFinite(x) && Number.isFinite(y),raw.id+' coordinates');
      const returned=lane ? undefined : returns.get(raw.id), surface=surfaceFor(raw,returned);
      const name=surface.name, role=raw.kind==='largeBelt' ? 'large' : raw.kind==='smallBelt' ? 'small' : null;
      const type=returned?.typeId || raw.taxonomyId,parts=type.split('.');
      const label=taxonomyLabels.get(type);
      assert.ok(label && (returned || !raw.type || raw.type===label),raw.id+' taxonomy label');
      if(returned)assert.ok(returned.regionPack===id && returned.baseV32TypeId===raw.taxonomyId,raw.id+' approved base type or region mismatch');
      spec.counts[role?'structurePlaces':'sourcePlaces']++;
      if(raw.kind==='poi')spec.counts.poiPlaces++;
      if(raw.kind==='facility')spec.counts.facilityPlaces++;
      const row={id:raw.id,name,...(surface.originalName && {originalName:surface.originalName}),nameSurfaceVersion:1,regionCode:raw.prefectureCode,
        adminNodeId:admin.id,adminPath:[...(admin.adminPath || []),admin.id],parentId:raw.parentId,
        kind:role?'living_area':raw.kind,...(role && {livingAreaRole:role}),categoryCode:returned?canonicalPlaceTypeNode(type).prefix:raw.categoryCode,
        classificationId:type,materialTypeId:type,typeId:type,type:label,displayType:label,
        typePathIds:returned?acceptedTypePath(type):[parts.slice(0,2).join('.'),parts.slice(0,3).join('.'),type],
        coordinates:{longitude:Number(raw.lon),latitude:Number(raw.lat),x,y,crs:projection.crs}};
      const summary=(returned?.summary || raw.oneLineIntroduction || '').trim();
      if(summary) {row.summary=summary;row.hasSummary=true;}
      if(returned){
        if(returned.originalName)row.originalName=returned.originalName;else delete row.originalName;
        if(surface.searchAliases?.length)row.searchAliases=surface.searchAliases;
        spec.counts.summaries=(spec.counts.summaries||0)+Number(!!summary);
        if(type!==raw.taxonomyId)audit.changedTypes=(audit.changedTypes||0)+1;
      }
      if(returned) {returned.used=true;audit.returnedNames++;if(returned.summary)audit.returnedIntros++;}
      if(row.originalName)audit.archivedNames++;
      if(!districts.has(raw.adminCode))districts.set(raw.adminCode,[]);
      districts.get(raw.adminCode).push(row);
      districtOf.set(raw.id,raw.adminCode);links.push([raw.id,raw.parentId]);
      locatorRows.push([parseInt(raw.id,36),raw.adminCode,lane]);
      const words=returned?acceptedWords(name,row.searchAliases):[name];
      const declared=storedPlaceNames({name,originalName:row.originalName,fullNames:returned?.fullNames ?? raw.declaredFullNames ?? raw.fullNames});
      if(declared.length) row.fullNames=declared;
      vocab.push([raw.id,prepareSearchFields(words),type,admin.id,role]);
      if(!lane && name) activation.push(activationModeWithNames({id:row.id,name,fullNames:words,lookupTerms:words,regionCode:row.regionCode,adminNodeId:admin.id,kind:row.kind,xy:[x,y]},row));
      audit.publishedNames+=Number(!!name); audit.draftNames+=Number(!!raw.draftName);
      audit.draftEqualsOriginal+=Number(!!raw.draftName && raw.draftName===raw.originalName); audit.coordinates++;
    }
    laneMaps.push({districts,output,spec,activation});
    vocabularies.push(vocab);counts.push(rows.length);
  }
  const children=new Map(),cross=new Map(),adminIds=new Set(admins.map(a=>a.id));
  for (const [child,parent] of links) {
    assert.ok(districtOf.has(parent) || adminIds.has(parent),child+' unknown parent '+parent);
    children.set(parent,(children.get(parent)||0)+1);
    if(districtOf.has(parent)&&districtOf.get(child)!==districtOf.get(parent)) {
      if(!cross.has(parent))cross.set(parent,new Set());cross.get(parent).add(districtOf.get(child));
    }
  }
  const prefix='canonical/place-tables/'+id+'/';
  const approvedRows=[...returns.values()].filter(row=>row.regionPack===id)
    .map(({used,...record})=>record).sort((a,b)=>cmp(a.id,b.id));
  if(approvedRows.length){
    laneMaps[0].spec.approvedVolumePath=prefix+'approved-volumes.json.gz';
    main.json(laneMaps[0].spec.approvedVolumePath,{schemaVersion:1,rows:approvedRows});
  }
  for (const [lane,{districts,output,spec,activation}] of laneMaps.entries()) {
    for (const [code,rows] of [...districts].sort(([a],[b])=>cmp(a,b))) {
      const admin=source.get(code);
      for(const row of rows) if(children.has(row.id)) {
        row.childCount=children.get(row.id); row.hasChildren=true;
      }
      const adminDirectIds={[admin.id]:rows.filter(r=>r.parentId===admin.id).map(r=>r.id)};
      writeTable(code,rows,!!lane,output,spec,{regionCodes:[admin.regionCode],adminNodeIds:[admin.id],adminDirectIds});
      const table=spec.placeTables.at(-1);
      table.hasLivingAreas=rows.some(r=>r.livingAreaRole);
      table.hasStations=rows.some(r=>r.kind==='station');
    }
    spec.placeSearchPath=prefix+(lane?'search-reserve':'search-official')+'.json.gz';
    output.raw(NATIONAL+spec.placeSearchPath,searchBytes(vocabularies[lane]));
    if (!lane) {
      const districts=[...new Set(locatorRows.map(row=>row[1]))].sort();
      spec.placeLocatorPath=prefix+'location.json.gz';
      output.json(spec.placeLocatorPath,{districts,spans:spansFor(locatorRows,districts),aliases:{},
        crossDistricts:Object.fromEntries([...cross].map(([id,codes])=>[id,[...codes].sort()]))});
      spec.placeActivationPath=prefix+'activation.json.gz';output.json(spec.placeActivationPath,{rows:activation});
    }
  }
  [audit.formal,audit.reserve]=counts;
  return {official:laneMaps[0].spec,reserve:laneMaps[1].spec,audit};
}

export function makeRegionView({id,name,fragment,read,output}) {
  const maps=fragment.regions.map(region=>read(NATIONAL+region.mapPath));
  const codes=fragment.regions.map(r=>r.code), bounds=boundsOf(maps.map(m=>m.region.defaultBounds));
  fragment.regions.forEach((region,i)=>{region.bounds=maps[i].region.defaultBounds;region.packageId=id;});
  // A regional overview uses only base cartography. Points and rail services are read from their own indexes.
  const geo={bounds,labels:[],land:[],parkPolys:[],rivers:[]};
  for(const layer of ['labels','land','parkPolys','rivers'])for(const m of maps)geo[layer].push(...(m.geo?.[layer] || []));
  const value={region:{code:id,name,coverage:codes,defaultBounds:bounds},geo,roads:[],transport:{railways:[],stations:[]},
    poi:{cats:[],list:[]},meta:{geometryOnly:true}};
  const file='view-'+id+'.json.gz';
  const raw=pack(value);output.raw(NATIONAL+file,raw);
  const chunk=output.blocks.get(output.files[NATIONAL+file].chunkId);
  const overlays=new Map(fragment.regions.flatMap(r=>(r.overlayParts || []).map(o=>[o.path,o])));
  fragment.views=[{code:id,name,packageId:id,regionCodes:codes,coverage:codes,bounds,mapPath:file,bytes:chunk.bytes,jsonBytes:raw.length,sha256:sha(raw),overlayParts:[...overlays.values()]}];
}
