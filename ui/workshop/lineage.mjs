// HD-STUDIO-LINEAGE · 另存对照只换工程，改编延续整套来源，增补只交改动和所需的原版。
import {authorForCreation,declaredBy,newNumbers,workIdentity,workKey} from './identity.mjs';
import {projectSeed,log,active,sameDraftSlice} from './ledger.mjs';
import {draftOf,verifyBorrowedCalendar} from './calendars.mjs';
import {existingBoard} from './blank-board.mjs';
import {requirePlaces,areasOf} from './sites.mjs';
import {prepareMaterials,isStockBoard,unpackMaterials} from './materials.mjs';

import {readWorkZipBundle} from '../../src/work-bundle-reader.js';
import {validateContentFile} from '../../src/content-file.js';
import {validateComponentFile,samePublicationContent as same} from '../../src/portable-components.js';

import {workReferenceIds} from '../../src/work-reserve-anchors.js';
import {orderPlaceExclusiveEntries,stablePlaceExclusiveEntryId} from '../../src/place-exclusive-entries.js';

const rootOf=f=>f.lineageId||f.authorId+'/'+f.workId;
function valid(check){
  if(!check.valid)throw Error(check.errors.map(e=>e.message).join('、'));
}
export async function readEdition(file){
  const {mapFile,placesFile:source,materialsFile}=await readWorkZipBundle(new Uint8Array(await file.arrayBuffer()));
  return checkEdition({file:source,mapFile,materialsFile});
}
export function checkEdition(bundle){
  const {file,mapFile,materialsFile}=bundle;
  if(file?.format!=='living-japan-author-places'||!file.places?.length)throw Error('请选择含已建地点的作品 ZIP。');
  if(file.placeDependencies?.length)throw Error('这是一份增补。请先打开它所需的原版工程或完整作品。');
  const check=f=>valid(validateContentFile(f,{knownBoards:['japan']}));
  check(file);
  if(Object.keys(file).some(k=>k.startsWith('workbench')))throw Error('这份早期作品还带着旧工作台资料，不能直接拿来重新发布。');
  // HD-STUDIO-STOCK-EDITION · 预置底图不随包，词条与地点仍须出自同一作者、同一作品的同一版。
  if(file.mapId==='japan'){
    if(mapFile||materialsFile)throw Error('请选择日本板块的地点作品包。');
  }else if(!mapFile&&file.packKind==='board-addon'&&file.targetBoardId===file.mapId){
    if(materialsFile&&!isStockBoard(file.mapId))throw Error('这张底图目前只支持地点与专属切片，请保留带词条的原包。');
  }else{
    if(!mapFile||mapFile.baseBoardId!=='standalone'||mapFile.places?.length)throw Error('请用这套独立板块的完整作品包，包含底图和地点。');
    check(mapFile);
    if(!same(mapFile.worldCalendar,file.worldCalendar))throw Error('底图和地点采用的历法不同，请先核对原包。');
  }
  if(materialsFile){
    if(materialsFile.format!=='living-japan-materials')throw Error('随包资料不是词条包，请核对原包。');
    valid(validateComponentFile(materialsFile));
  }
  for(const part of [mapFile,materialsFile].filter(Boolean)){
    if(part.mapId!==file.mapId||part.authorId!==file.authorId||part.version!==file.version||
        part.workId!==file.workId+(part===materialsFile?'-materials':''))throw Error('地点与随包资料需要来自同一份作品的同一版。');
  }
  if(materialsFile?.calendarWorkId&&materialsFile.calendarWorkId!==file.workId||
      materialsFile?.worldCalendar&&!same(materialsFile.worldCalendar,file.worldCalendar))
    throw Error('词条和原作地点的历法或来源不同，请先核对原包。');
  return {file,mapFile,materialsFile};
}
export function comparisonOf(p,list,title){
  if(active(p)||p.notes.some(t=>t.pending))throw Error('请先等本轮工作结束，再另存对照。');
  const row=structuredClone(p);
  Object.assign(row,workIdentity(p),{id:newNumbers(list).id,title:title.trim()||p.title+' · 对照',version:0,
    comparison:{from:p.id,at:Date.now(),title:p.title}});
  log(row,'另存为本机对照，保留手记、资料和收稿记录。');
  return row;
}
export function materialCounts(file){
  if(!file)return [];
  const types=file.categories.filter(c=>c.layer==='IN'||c.layer==='EX').length;
  if(!isStockBoard(file.mapId))return ['分类 '+types,'环境词条 '+file.fragments.length];
  const layers=new Map(file.categories.map(c=>[c.id,c.layer]));
  const subjects=new Map(file.fragments.map(f=>[f.categoryId,layers.get(f.categoryId)]));
  const byLayer=[...subjects.values()];
  const count=(...keys)=>byLayer.filter(layer=>keys.includes(layer)).length;
  const slices=file.fragments.length-subjects.size;
  return [['点位分类',types],['分类正文',count('IN','EX')],['环境词条',count('TN')],['活动词条',count('EV')],['词条切片',slices]]
    .filter(([,value])=>value).map(([label,value])=>label+' '+value);
}
async function checkMaterials(p,original,places){
  if(!original)return;
  // HD-STUDIO-CALENDAR-OWNER · 按原作核对恢复内容，再按新作发放历法归属。
  const originalView={...p,authorId:places.authorId,workId:places.workId,amends:null,termsAncestry:null};
  const restored=await prepareMaterials(originalView,places);
  const {file,header}=restored;
  for(const key of ['categories','fragments','regions','bindings']){
    if(!same((file||header)[key],original[key]||[]))throw Error('原包还有制作台当前无法还原的分类或词条。请保留原包，未建立缺少资料的副本。');
  }
  const {bySource}=p.amends||workKey(p)===workKey(places)?restored:await prepareMaterials(p);
  for(const type of p.materials.types)type.number=bySource.get(type.id).number;
  for(const term of p.materials.terms){
    const row=bySource.get(term.id);term.number=row.number;
    if(row.sliceNumber)term.sliceNumber=row.sliceNumber;
  }
}
async function loadPublicParents(env,file){
  await requirePlaces(env,workReferenceIds(file.places));
}
export async function fromEdition(input,action,title,{japan,openBoard,resolveBoard,list=[]}){
  const {file,mapFile,materialsFile}=checkEdition(input);
  const iterate=action==='iterate',patch=action==='patch';
  if(!['iterate','derive','patch'].includes(action))throw Error('请选择作品用途。');
  const creator=await authorForCreation(list);
  if(iterate){
    if(file.authorId!==creator.id||file.authorId==='trial')throw Error('续更需要原作者的本机身份。也可以另存改编或增补。');
    if(list.some(row=>!row.comparison&&workKey(row)===workKey(file)))throw Error('工程簿里已有这份原作，请从原工程续写。');
  }
  const fiction=!!mapFile,isJapan=file.mapId==='japan';
  const base=!fiction&&!isJapan?existingBoard(file.mapId,await resolveBoard?.(file.mapId)):null;
  const p=await projectSeed({title:iterate?file.title:title||file.title,fiction,boardName:mapFile?.mapName,
    existingBoard:base&&{id:base.mapId,name:base.name}},list);
  p.mapId=file.mapId;
  if(iterate)p.workId=file.workId;
  if(fiction)p.mapTemplate=structuredClone(mapFile);
  if(fiction||materialsFile){
    p.materials=unpackMaterials(materialsFile);
    if(materialsFile)p.termsAncestry=iterate?{...materialsFile.lineageId&&{lineageId:materialsFile.lineageId},...materialsFile.basedOn&&{basedOn:materialsFile.basedOn}}:
      {lineageId:rootOf(materialsFile),basedOn:declaredBy(materialsFile)};
  }
  const env=isJapan?(typeof japan==='function'?await japan():japan):await openBoard(p,base);
  if(isJapan)await loadPublicParents(env,file);
  const api=await env.session(p,{file,mode:iterate?'iterate':'derive'});
  const f=draftOf(p);
  if(patch){
    delete f.lineageId;delete f.basedOn;
    p.amends=structuredClone({file,mapFile,materialsFile});
    p.originalMaterials=structuredClone(p.materials);
  }
  if(iterate)p.continuedFrom=declaredBy(file);
  await api.verify();
  if(fiction||materialsFile){
    await checkMaterials(p,materialsFile,file);
    env.syncMaterials(p);
  }else if(isJapan){
    const roots=[...new Set(file.places.map(r=>r.parentId).filter(id=>env.basePlace(id)))];
    if(roots.length===1)p.parent=roots[0];
    p.areaIds=areasOf(env,p);
  }
  log(p,(iterate?'续写':patch?'为原作增补':'整套改编')+' · 《'+file.title+'》第 '+file.version+' 版');
  return p;
}

// 只有在打包时才抽出差异，作者始终能用本体看完整地点。
function contentOnly(materials){
  if(!materials)return null;
  const clean=({number,sliceNumber,...data})=>data;
  return {types:materials.types.map(clean),terms:materials.terms.map(clean)};
}
export function amendment(p,source,{editing=false}={}){
  const base=p.amends.file,original=new Map(base.places.map(row=>[row.id,row]));
  if(!same(contentOnly(p.materials),contentOnly(p.originalMaterials))||!same(base.worldCalendar,source.worldCalendar)||
      p.amends.mapFile&&p.amends.mapFile.mapName!==p.boardName)
    throw Error('地点增补只发原地点的改动。改动了板块、历法或通用词条时，请另存整套改编。');
  const rows=[],refs=[],out={format:source.format,schemaVersion:2,authorId:source.authorId,workId:source.workId,
    mapId:source.mapId,title:source.title,version:source.version};
  for(const key of ['packKind','targetBoardId','requiredRegionPackIds','nextPlaceSeq','nextExclusiveSeq'])
    if(source[key]!==undefined)out[key]=source[key];
  if(p.authorName)out.credits=['署名　'+p.authorName];
  for(const row of source.places){
    const old=original.get(row.id);
    if(!old)throw Error('「'+row.name+'」是新增地点。当前增补只发原地点的改动，如需一起发布，请另存整套改编。');
    original.delete(row.id);
    const change={id:row.id},ref={...declaredBy(base),placeId:row.id};
    for(const key of new Set([...Object.keys(old),...Object.keys(row)])){
      if(['id','exclusiveEntries','exclusiveEntryOrder','withdrawnExclusiveEntryIds','withdrawnLegacyOfficialEntries'].includes(key))continue;
      if(same(row[key],old[key]))continue;
      if(!Object.hasOwn(row,key))throw Error('增补不能清空「'+(old.name||old.id)+'」的原有栏。请保留原值或另存整套改编。');
      change[key]=structuredClone(row[key]);
    }
    const previous=new Map((old.exclusiveEntries||[]).map(s=>[s.id,s]));
    const edited=[],ids=[];
    for(const item of row.exclusiveEntries||[]){
      const before=previous.get(item.id)||previous.get(stablePlaceExclusiveEntryId(item));
      if(before)previous.delete(before.id);
      // 原作可能仍用旧片号。比较时对齐新编号，依赖仍指向原版实际保存的那一片。
      const original=before&&before.id!==item.id?{...before,id:item.id,legacyOfficialEntry:item.legacyOfficialEntry}:before;
      if(sameDraftSlice(item,original))continue;
      if(before)ids.push(before.id);
      edited.push(structuredClone(item));
    }
    if(previous.size)throw Error('这份增补撤下了原作的切片。请保留原片或另存为整套改编。');
    if(edited.length)change.exclusiveEntries=edited;
    if(ids.length)ref.exclusiveEntryIds=ids;
    const order=r=>orderPlaceExclusiveEntries(r.exclusiveEntries||[],r.exclusiveEntryOrder);
    const prior=order(old).map(stablePlaceExclusiveEntryId),sorted=order(row);
    const current=sorted.map(stablePlaceExclusiveEntryId);
    if(!same(current,[...prior,...current.filter(id=>!prior.includes(id))]))
      change.exclusiveEntryOrder=structuredClone(row.exclusiveEntryOrder?.length?row.exclusiveEntryOrder:sorted.map(e=>e.legacyOfficialEntry||e.id));
    if(Object.keys(change).length===1)continue;
    rows.push(change);refs.push(ref);
  }
  if(original.size)throw Error('增补不能撤下原作地点，请恢复地点或另存整套改编。');
  if(editing&&!rows.length)return;
  if(!rows.length)throw Error('还没有要交付的改动。可以给原地点加一片，或修改已有内容。');
  out.places=rows;out.placeDependencies=refs;
  verifyBorrowedCalendar(p.amends,out);
  const required=workReferenceIds(rows);
  const anchors=source.reserveAnchors?.filter(t=>required.has(t.id)||t.referenceIds?.some(id=>required.has(id)));
  if(anchors?.length)out.reserveAnchors=anchors;
  const check=validateContentFile(out,{knownBoards:['japan'],strictWorkRelease:true});
  const invalidDate=check.errors.find(e=>e.path.endsWith('.conditions'));
  if(invalidDate)throw Error('增补包无法单独保存这条切片的日期条件。'+invalidDate.message+'。可以从原作选「整套改编」，保留完整历法。');
  if(!editing)valid(check);
  return out;
}
