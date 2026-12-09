import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { encodeReserveRows } from './region-v2-encode.mjs';
import { placeSearchFields } from '../../src/regional-place-store.js';
import {archivedOnlyPlaceName,storedPlaceNames} from '../../src/place-surface-names.js';
import { buildStationNameRules, createStationPresenter } from '../../src/station-presentation.js';
import { presentCatalogEntity } from '../../src/place-metadata.js';
import { NATIONAL, pack, readJson, save, unzip } from './region-v2-io.mjs';

const OUT = 'canonical/place-tables/';
const MAP = 'map-assets/metro/';
const oldProjection = /^data\/national\/canonical\/(?:rows|aliases|activation|index|geographic|spatial|living-areas|category-v1|search-v1)\//;
export const isOldProjection = name => oldProjection.test(name);

export function activationModeWithNames(mode, owner) {
  const declaredFullNames=storedPlaceNames(owner);
  const archived=archivedOnlyPlaceName(owner);
  const record={...mode,declaredFullNames};
  if(archived) for(const key of ['fullNames','lookupTerms']) {
    if(record[key]) record[key]=storedPlaceNames({fullNames:record[key],originalName:archived});
  }
  const terms = record.lookupTerms || record.fullNames || [record.name];
  const missing = declaredFullNames.filter(name=>!terms.includes(name));
  if(missing.length) record.lookupTerms=[...terms,...missing];
  return record;
}

const exclude = new Map();
function leafTypes(category, group, names) {
  for (const name of names.split(' ')) exclude.set(group + '.' + name, category);
}
leafTypes('office', 'in.living-work.office-mice', 'highrise-office small-office-bldg professional-firm multinational-office');
leafTypes('residential', 'in.living-work.housing-interior', 'wooden-apart mansion tower-mansion danchi ikkodate company-shataku');
leafTypes('adult', 'in.adult.fuzoku-annai', 'muryo-annaisho soapland fashion-health delivery-dispatch mens-esthe pink-salon strip-theater sm-fetish-club');
leafTypes('adult', 'in.adult.video-dating', 'kobetsu-video adult-shop deai-cafe dating-club adult-photo-studio hattenba josou-salon');
leafTypes('adult', 'in.adult.love-hotel', 'urban-love-hotel roadside-love-hotel');

function collectOfficial(value, protectedIds) {
  // Compare full string keys and values. Numerical coordinates, prose and substring matches cannot claim an ID.
  if (typeof value === 'string') {
    if (/^[0-9A-T][0-9A-Z]{4}$/.test(value)) protectedIds.add(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectOfficial(item, protectedIds);
  } else if (value && typeof value === 'object') {
    for (const [key,item] of Object.entries(value)) {
      collectOfficial(key, protectedIds);
      collectOfficial(item, protectedIds);
    }
  }
}

async function mapAssets(source, output, protectedIds) {
  const data = path.join(source, 'data');
  const moduleAt = name => import(pathToFileURL(path.join(data, name)).href);
  const [{default: curated}, medium, {capitalMapLandmarkRoles:roles}] = await Promise.all([
    moduleAt('capital-map-curated.js'), moduleAt('capital-map-medium/index.js'), moduleAt('capital-map-landmark-roles.js'),
  ]);
  for (const [id] of curated) protectedIds.add(id);
  for (const id of [...Object.keys(medium.capitalWorkTypes),...Object.keys(roles)]) protectedIds.add(id);
  const descriptor = { curated: MAP+'curated.json.gz', roles, medium: { tiles:[],
    independentPositions:medium.independentPositions, workTypes:medium.capitalWorkTypes, folder:MAP+'medium/',
    directory:MAP+'medium/place-directory.json.gz', facilities:MAP+'medium/overview-facilities.json.gz',
    positions:MAP+'medium/overview-member-positions.json.gz' },
    streets: { index:MAP+'streets/index.json', folder:MAP+'streets/', gridSize:0 } };
  output.json(descriptor.curated, curated);
  for (const file of fs.readdirSync(path.join(data,'capital-map-medium')).sort()) {
    if (!['place-directory.json.gz','overview-facilities.json.gz','overview-member-positions.json.gz'].includes(file)) continue;
    const content = fs.readFileSync(path.join(data,'capital-map-medium',file));
    output.raw(NATIONAL+descriptor.medium.folder+file,content);
    if (file==='place-directory.json.gz') {
      const dir = JSON.parse(unzip(content));
      collectOfficial(dir.workParents,protectedIds);
      collectOfficial(dir.redirects,protectedIds);
    }
  }
  const streetDir = path.join(data,'capital-local-streets');
  const streetIndex = readJson(path.join(streetDir,'index.json'));
  descriptor.streets.gridSize = streetIndex.cellSize;
  output.json(descriptor.streets.index, streetIndex);
  // Adjacent streets share a bounded group. A change in one neighbourhood has a bounded replacement cost.
  const groups = new Map();
  for (const file of fs.readdirSync(streetDir).sort()) {
    const match = /^(-?\d+)_(-?\d+)\.json\.gz$/.exec(file);
    if (!match) continue;
    const cell = Math.floor(Number(match[1])/4)+'_'+Math.floor(Number(match[2])/4);
    if (!groups.has(cell)) groups.set(cell, []);
    groups.get(cell).push([NATIONAL+descriptor.streets.folder+file,fs.readFileSync(path.join(streetDir,file))]);
  }
  for (const entries of groups.values()) output.group(entries);
  output.json(MAP+'descriptor.json',descriptor);
  const authored = readJson(path.join(data,'materials/japan-metro-places-SDQ20261130-v4.json')).places;
  assert.equal(authored.length,605);
  for (const row of authored) {
    protectedIds.add(row.id);
    collectOfficial(row.parentId,protectedIds);
    collectOfficial(row.parentIds,protectedIds);
  }
  collectOfficial(readJson(path.join(data,'materials/japan-metro-place-favorites-v3.json')),protectedIds);
  return {authored,curatedIds:curated.map(row=>row[0])};
}

export function searchTuple(row,shown,labels) {
  return [row.id,placeSearchFields(row,shown,labels),row.classificationId || row.materialTypeId || null,row.adminNodeId || null,row.livingAreaRole || null];
}

export function searchBytes(rows) {
  const compare=(a,b)=>a<b?-1:a>b?1:0;
  rows.sort((a,b)=>compare(a[2],b[2])||compare(a[1][0],b[1][0])||compare(a[3],b[3])||compare(a[0],b[0]));
  return gzipSync(pack({normalized:true,rows}),{level:9});
}

export function placeSpec(legacy) {
  const { parts,aliasParts,catalogIndex,geographicIndex,spatialIndex,activationIndex,livingAreaIndex,
    searchIndex,categorySearchIndex,...kept } = legacy;
  return {...kept,schemaVersion:2,placeTables:[]};
}
function expandBounds(bounds, coords) {
  if (!coords || !Number.isFinite(coords.x) || !Number.isFinite(coords.y)) return;
  bounds[0]=Math.min(bounds[0],coords.x); bounds[1]=Math.min(bounds[1],coords.y);
  bounds[2]=Math.max(bounds[2],coords.x); bounds[3]=Math.max(bounds[3],coords.y);
}
export function writeTable(district, rows, reserve, output, spec, geoDesc) {
  if (!rows.length) return;
  const file = OUT+(reserve?'reserve/':'official/')+district+'.json.gz';
  const ids = new Set(rows.map(r=>r.id));
  const adminDirectIds = Object.fromEntries(Object.entries(geoDesc.adminDirectIds||{}).map(([k,v])=>[k,v.filter(id=>ids.has(id))]));
  const adminCounts = Object.fromEntries(Object.entries(adminDirectIds).map(([k,v])=>[k,v.length]));
  const bounds = [Infinity,Infinity,-Infinity,-Infinity];
  for (const row of rows) {
    expandBounds(bounds,row.coordinates);
    expandBounds(bounds,row.displayAnchorCoordinates);
    if (row.livingAreaBounds) {
      const [x1,y1,x2,y2]=row.livingAreaBounds;
      expandBounds(bounds,{x:x1,y:y1}); expandBounds(bounds,{x:x2,y:y2});
    }
    if (reserve && row.coordinates) {
      delete row.coordinates.x;
      delete row.coordinates.y;
    }
  }
  // Preserve absent vs explicit null, source precision, alias fields, and per-edge metadata.
  const bytes = pack(reserve?encodeReserveRows(rows):{rows});
  if (reserve) output.raw(NATIONAL+file,bytes);
  else output.district(district,NATIONAL+file,bytes);
  spec.placeTables.push({path:file,districtCode:district,regionCodes:geoDesc.regionCodes,adminNodeIds:geoDesc.adminNodeIds,
    bounds:Number.isFinite(bounds[0])?bounds:null,count:rows.length,jsonBytes:bytes.length,adminDirectIds,adminCounts,...(reserve&&{reserve:true})});
}

export async function compileMetro(source, legacy, output, reserveOutput) {
  const fragment = legacy.manifest.nationalManifestFragment, old = fragment.canonicalPlaces;
  const spec = placeSpec(old), reserveSpec = {schemaVersion:2,placeTables:[]};
  const protectedIds = new Set(), {authored,curatedIds} = await mapAssets(source,output,protectedIds);
  const sampleKeep=new Set([...curatedIds,...authored.map(r=>r.id)]);
  for (const descriptor of [...fragment.regions,...fragment.views]) {
    const map = legacy.json({path:descriptor.mapPath});
    for (const row of map.mapAnchors || []) protectedIds.add(row.id);
    collectOfficial(map.transport,protectedIds);
  }
  for (const file of Object.keys(legacy.manifest.files).filter(p=>/\/(facility-site-geometries|living-area-geometries)\//.test(p))) {
    const geometry = legacy.json({path:file.slice(NATIONAL.length)});
    for (const feature of geometry.features) {
      protectedIds.add(feature.id);
      collectOfficial(feature.properties,protectedIds);
    }
  }
  const runtime=JSON.parse(unzip(legacy.bytes('data/runtime/runtime.json')));
  collectOfficial(runtime,protectedIds);
  const presentStation=createStationPresenter(buildStationNameRules(runtime));
  const present=row=>{
    const shown=presentStation(row);
    return shown?.displayType==='铁路车站'?shown:presentCatalogEntity(shown,{placeMetadata:runtime.placeMetadata});
  };
  const labels=new Map(old.categories.map(c=>[c.id,c.name]));
  const search=[[],[]];
  collectOfficial(legacy.json({path:old.baselineContextPath}),protectedIds);
  const districtOf = new Map(), forward = new Map(), candidates = new Map(), aliases = {};
  const geoByDistrict = new Map(), partsByDistrict = new Map();
  const regionById = new Map(fragment.adminNodes.map(node=>[node.id,node.regionCode]));
  const projection = readJson(path.join(source,'data/region-framework.json')).nationalManifest.projection;
  for (const descriptor of old.geographicIndex.parts) {
    const district = path.posix.basename(descriptor.path,'.json.gz');
    geoByDistrict.set(district,descriptor);
    for (const node of legacy.json(descriptor).nodes) {
      assert.ok(!districtOf.has(node.id),'Duplicate geography: '+node.id);
      districtOf.set(node.id,district); regionById.set(node.id,node.regionCode);
      const refs = node.parents.map(ref=>typeof ref==='string'?{id:ref}:ref);
      for (const ref of refs) protectedIds.add(ref.id);
      if (node.childCount) protectedIds.add(node.id);
      forward.set(node.id,refs);
    }
    for (const children of Object.values(descriptor.adminDirectIds||{})) for (const id of children) { protectedIds.add(id); sampleKeep.add(id); }
  }
  const promotedKinds = new Set();
  let total = 0;
  for (const descriptor of old.parts) {
    const district = descriptor.path.split('/').at(-2);
    if (!partsByDistrict.has(district)) partsByDistrict.set(district,[]);
    partsByDistrict.get(district).push(descriptor);
    for (const row of legacy.json(descriptor).rows) {
      total++;
      assert.equal(districtOf.get(row.id),district);
      if (row.summary || row.hasSummary || row.body || row.hasBody || row.kind==='life_area' ||
          row.kind==='station' || row.source?.namespace!=='overture') protectedIds.add(row.id);
      if (row.summary) sampleKeep.add(row.id);
      if (row.kind!=='poi' || (row.related || []).some(edge=>edge.kind==='contains')) {
        sampleKeep.add(row.id);
        promotedKinds.add(row.id);
      }
      for (const id of row.activationParentIds || []) protectedIds.add(id);
      for (const key of ['parentId','parentLargeAreaId','displayAnchorPlaceId']) if(row[key]) protectedIds.add(row[key]);
      const geographic = forward.get(row.id);
      const edges = (row.related || []).filter(edge=>edge.kind==='within').map(edge=>({...edge}));
      for (const ref of geographic) {
        const edge = edges.find(edge=>edge.id===ref.id);
        if (!edge) edges.push({kind:'within',...ref});
        else if (ref.regionCode) edge.regionCode = ref.regionCode;
      }
      for (const edge of edges) {
        protectedIds.add(edge.id);
        if (districtOf.has(edge.id) && districtOf.get(edge.id)!==district) protectedIds.add(row.id);
      }
      if (edges.length>1) protectedIds.add(row.id);
      for (const edge of row.related || []) {
        if (edge.kind!=='contains' && edge.kind!=='within') {
          protectedIds.add(row.id);
          protectedIds.add(edge.id);
        }
      }
      forward.set(row.id,edges);
      const reason = exclude.get(row.classificationId);
      if (reason) candidates.set(row.id,[reason,row.classificationId]);
      const p = row.coordinates;
      if (p && (p.x!=null || p.y!=null) &&
          (p.x!==p.longitude*projection.xScale+projection.xOffset || p.y!==p.latitude*projection.yScale+projection.yOffset)) {
        protectedIds.add(row.id);
      }
    }
  }
  assert.equal(total,old.counts.canonicalPlaces);
  assert.equal(total,districtOf.size);
  const authoredInMaster = authored.filter(row=>districtOf.has(row.id)).length;
  assert.equal(authoredInMaster,570);
  for (const part of legacy.ordered(old.aliasParts)) {
    for (const [k,ref] of Object.entries(legacy.json(part).aliases)) if (k!==ref.id) {
      assert.ok(districtOf.has(ref.id));
      aliases[k] = ref.id;
    }
  }
  for(const id of protectedIds) if (Object.hasOwn(aliases,id)) protectedIds.add(aliases[id]);
  const previouslyOfficial = [...districtOf.keys()].filter(id=>protectedIds.has(id)).length;
  for (const id of promotedKinds) protectedIds.add(id);
  console.log('Additional original non-POI/container identities promoted', [...districtOf.keys()].filter(id=>protectedIds.has(id)).length-previouslyOfficial);
  const laneOf = id => protectedIds.has(id)?0:candidates.has(id)?2:1;
  const districts = [...partsByDistrict.keys()].sort(), districtIndices = new Map(districts.map((d,i)=>[d,i]));
  const back = new Map(), cross = new Map(), lanes=[0,0,0], excluded = [], spans=[];
  const numberIds = [...districtOf.keys()].sort((a,b)=>parseInt(a,36)-parseInt(b,36));
  let multiParent=0,crossEdges=0,oldCoreEdges=0;
  for (const id of numberIds) {
    const lane = laneOf(id), district=districtOf.get(id), di=districtIndices.get(district), number=parseInt(id,36);
    assert.equal(number.toString(36).toUpperCase().padStart(5,'0'),id);
    lanes[lane]++;
    const last = spans.at(-1);
    if(last && last[1]+1===number && last[2]===di && last[3]===lane) last[1]=number;
    else spans.push([number,number,di,lane]);
    if(lane===2) excluded.push([id,...candidates.get(id)]);
    const edges=forward.get(id);
    if(edges.length>1) {
      multiParent++;
      assert.notEqual(lane,2,'Multi-parent exclusion: '+id);
    }
    for (const ref of edges) {
      assert.ok(regionById.has(ref.id),'Unresolved parent: '+id+' -> '+ref.id);
      if (districtOf.has(ref.id)) assert.equal(laneOf(ref.id),0);
      if(districtOf.has(ref.id) && districtOf.get(ref.id)!==district) {
        crossEdges++;
        assert.notEqual(lane,2,'Cross-district exclusion: '+id);
        if(!cross.has(ref.id)) cross.set(ref.id,new Set());
        cross.get(ref.id).add(district);
      }
      if(lane===0) {
        if(!back.has(ref.id)) back.set(ref.id,[]);
        const reverse = {id,kind:'contains',...(ref.membershipKind && {membershipKind:ref.membershipKind})};
        back.get(ref.id).push(reverse); oldCoreEdges++;
      }
    }
  }
  const crossDistricts=Object.fromEntries([...cross].map(([id,set])=>[id,[...set].sort()]));
  console.log('Master rows, lanes (official/reserve/excluded), multi-parent, cross-district',total,lanes,multiParent,crossEdges);
  const countsByLane = [0,1].map(()=>({sourcePlaces:0,structurePlaces:0,facilityPlaces:0,poiPlaces:0,located:0,relatedEdges:0}));
  const declaredById = new Map();
  for (const district of districts) {
    const buckets = [[],[]];
    for (const descriptor of partsByDistrict.get(district)) {
      for (const row of legacy.json(descriptor).rows) {
        const lane = laneOf(row.id);
        if(lane===2) continue;
        const other = (row.related || []).filter(edge=>edge.kind!=='contains' && edge.kind!=='within');
        const contained = back.get(row.id) || [];
        const originalReverse = new Map((row.related||[]).filter(r=>r.kind==='contains').map(r=>[r.id,r]));
        const children = contained.map(r=>originalReverse.get(r.id) || r);
        row.related = [...forward.get(row.id),...other,...children];
        if(children.length || row.childCount || row.hasChildren) {
          row.childCount=children.length;
          row.hasChildren=Boolean(children.length);
        }
        const counters=countsByLane[lane];
        counters[row.source?.namespace==='overture'?'sourcePlaces':'structurePlaces']++;
        if (row.kind==='facility') counters.facilityPlaces++;
        if (row.kind==='poi') counters.poiPlaces++;
        if (Number.isFinite(row.coordinates?.longitude) && Number.isFinite(row.coordinates?.latitude)) counters.located++;
        counters.relatedEdges+=row.related.length;
        const shown=present(row);
        if (!lane && (row.originalName || row.fullNames?.length || row.declaredFullNames?.length)) declaredById.set(row.id,{
          name:row.name,originalName:row.originalName,fullNames:row.fullNames,declaredFullNames:row.declaredFullNames,searchAliases:row.searchAliases,
        });
        search[lane].push(searchTuple(row,shown,labels));
        buckets[lane].push(row);
      }
    }
    writeTable(district,buckets[0],false,output,spec,geoByDistrict.get(district));
    writeTable(district,buckets[1],true,reserveOutput,reserveSpec,geoByDistrict.get(district));
  }
  const activation=new Map();
  for(const desc of legacy.ordered(old.activationIndex.parts)) {
    for(const row of legacy.json(desc).rows) {
      if (!districtOf.has(row.id) || laneOf(row.id)!==0) continue;
      assert.ok(!Object.hasOwn(row,'originalName'));
      const key=JSON.stringify(row);
      if(!activation.has(key)) activation.set(key,activationModeWithNames(row,declaredById.get(row.id)));
    }
  }
  spec.placeSearchPath=OUT+'search-official.json.gz';
  reserveSpec.placeSearchPath=OUT+'search-reserve.json.gz';
  output.raw(NATIONAL+spec.placeSearchPath,searchBytes(search[0]));
  reserveOutput.raw(NATIONAL+reserveSpec.placeSearchPath,searchBytes(search[1]));
  spec.placeActivationPath = OUT+'activation.json.gz';
  output.json(spec.placeActivationPath,{rows:[...activation.values()].sort((a,b)=>a.id.localeCompare(b.id))});
  spec.placeLocatorPath = OUT+'location.json.gz';
  output.json(spec.placeLocatorPath,{districts,spans,aliases,crossDistricts});
  spec.counts={...spec.counts,...countsByLane[0],canonicalPlaces:lanes[0],sourceCanonicalPlaces:total,reservePlaces:lanes[1],
    excludedPlaces:lanes[2],activeForwardEdges:oldCoreEdges};
  reserveSpec.counts={...countsByLane[1],canonicalPlaces:lanes[1]};
  const sampleOfficial=[...districtOf.keys()].filter(id=>sampleKeep.has(id)).length;
  const report={sourceRows:total,sampleOfficial,additionalProtected:lanes[0]-sampleOfficial,official:lanes[0],reserve:lanes[1],excluded:lanes[2],officialAuthored:authored.length,
    authoredInMaster,authoredOnly:authored.length-authoredInMaster,officialVocabularyRows:activation.size,
    geographicEdgesAcrossDistricts:crossEdges,multiParent,districts:districts.length,aliases:Object.keys(aliases).length,spans:spans.length};
  assert.equal(multiParent,17);
  assert.equal(crossEdges,48);
  for (const id of sampleKeep) if (districtOf.has(id)) assert.equal(laneOf(id),0);
  save(path.join(output.root,'audit','metro-exclusions.json.gz'),gzipSync(pack({columns:['id','reason','classificationId'],rows:excluded})));
  save(path.join(output.root,'audit','metro-summary.json'),pack(report));
  return {spec,reserveSpec,report,countsByLane};
}
