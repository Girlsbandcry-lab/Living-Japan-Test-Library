import {boardDetails} from '../../src/board-presentation.js';
import {ownsDraft} from './identity.mjs';
// HD-STUDIO-MATERIALS · 三类词条都先交给本体收取，按原稿编号读回并核对。
import {MATERIAL_REGIONS,inferClimateRegion} from '../../src/material-climate-region.js';
import {JAPAN_SPATIAL_DIRECTORY} from '../../data/materials/japan-spatial-directory.js';
import {placeSource} from './calendars.mjs';
import {boardContainerLevel} from '../../src/board-region-containers.js';
import {placeTypeChoices,searchPlaceTypes} from '../../src/place-type-choices.js';
import {checkedBadgeText} from '../../src/spatial-category-badge.js';
import {boardCalendarContext,calendarWorkKey,resolveWorldCalendar,materialRegionCalendar} from '../../src/world-calendar.js';
import {weatherCalendar,calendarWeatherLabels} from '../../src/gregorian-preset.js';
import {validateConditions} from '../../src/material-conditions.js';
import {materialSchedule,describeDate,readEventLead} from '../../ui/environment-condition-editor.js';
import {createSharedMaterials} from '../../src/shared-materials.js';
import {materialNumber} from '../../src/material-numbers.js';
import {samePublicationContent,validateComponentFile} from '../../src/portable-components.js';

const all='@any';
// HD-STUDIO-ALL-BOARDS · 词条由工程持有，日本地区沿用官方树。
export const supportsTerms=p=>!!p?.mapId&&!p.amends;
export const mapName=p=>boardDetails(p).name||p.title||'本工程';
export function overlayMaterials(publicRows,own){
  const result=structuredClone(publicRows||{});
  if(!own)return result;
  // 与本体载入作品同序。先登记已收作品和本工程，最后放自带词条。
  if(own.fragments){
    const entries=Object.entries(result.fragments||{});
    result.fragments=Object.fromEntries([
      ...entries.filter(([,row])=>!row.bundledSource),
      ...Object.entries(own.fragments),
      ...entries.filter(([id,row])=>row.bundledSource&&!Object.hasOwn(own.fragments,id))
    ]);
  }
  for(const field of ['categories','regions','bindings','places','calendarByRealm']){
    if(own[field])Object.assign(result[field]||={},own[field]);
  }
  for(const [key,value] of Object.entries(own.numberBook||{})){
    const book=result.numberBook||={};
    book[key]=typeof value==='number'?Math.max(book[key]||0,value):value;
  }
  return result;
}
const uid=kind=>kind+'-'+crypto.randomUUID().replaceAll('-','');
const clean=value=>String(value??'').trim();

const climate=new Map(MATERIAL_REGIONS.map(row=>[row.id,row]));
const climateAreas=MATERIAL_REGIONS.map(row=>{
  const path=[];
  for(let n=row;n;n=climate.get(n.parentId))path.unshift(n.name);
  return {...row,path};
});
function climateOf(rows,id,env){
  const seen=new Set();
  let inJapan=false;
  for(let key=id;key&&!seen.has(key);){
    seen.add(key);
    const place=rows.get(key),official=!place?.parentId&&env?.basePlace?.(key);
    if(official){
      inJapan=true;
      const area=inferClimateRegion(official);
      if(area)return area;
    }
    const row=place?.parentId?place:official||place;
    key=row?.parentId||row?.related?.find(r=>r.kind==='within')?.id||row?.adminNodeId;
  }
  return inJapan?'jp':null;
}
export function climateForPlace(p,id,env){
  if(p.mapId!=='japan')return null;
  return climateOf(new Map(placeSource(p).places.map(r=>[r.id,r])),id,env);
}
function scopes(file,env){
  const places=file?.places||[],rows=new Map(places.map(row=>[row.id,row]));
  const regions=[{id:all,name:'不限地区',parentId:null,path:['不限地区']}];
  const japan=file?.mapId==='japan';
  if(japan)regions.push(...climateAreas);
  const regional=row=>(!japan&&!row.parentId)||boardContainerLevel(row.typeId);
  for(const row of places){
    if(!regional(row))continue;
    const path=[],seen=new Set();
    let parentId=null;
    for(let node=row;node;node=rows.get(node.parentId)){
      if(seen.has(node.id))throw Error('地区的上级形成循环，请先核对地点归属。');
      seen.add(node.id);
      path.unshift(node.name);
      if(node!==row&&!parentId&&regional(node))parentId=node.id;
    }
    regions.push({id:row.id,name:row.name,parentId,path});
  }
  const areas=new Map(regions.map(r=>[r.id,r]));
  const clocks=new Map();
  let data;
  function clock(id=all){
    if(!file||!areas.has(id)&&!rows.has(id))return null;
    if(!data){
      const world=boardCalendarContext({id:file.mapId,mapId:file.mapId,works:[file]});
      data={boardId:file.mapId,worldCalendarContext:{...world,board:world.works[calendarWorkKey(file)]}};
    }
    if(!clocks.has(id))clocks.set(id,resolveWorldCalendar(data,id===all?null:id));
    return clocks.get(id);
  }
  function weatherFor(id=all){
    const current=clock(id);
    if(!current||current.missingCalendar||current.calendarConflicts)return [];
    return Array.from(calendarWeatherLabels(weatherCalendar(current)),([id,name])=>({id,name}));
  }
  return {regions,areas,rows,clock,weatherFor,japan,env};
}

function datesText(calendar,spec){
  if(!calendar?.start)return '';
  return [calendar,...(calendar.additionalDates||[])].map(r=>{
    const from=describeDate(r.start,spec),to=describeDate(r.end,spec);
    return to&&from!==to?from+' 至 '+to:from;
  }).join('\n');
}

export function unpackMaterials(file){
  if(!file)return {types:[],terms:[]};
  const types=file.categories.filter(t=>['IN','EX'].includes(t.layer)).map(({id,name,parentId,layer,badgeText})=>
    ({id,name,parentId:parentId||null,layer,...(badgeText!==undefined&&{badgeText})}));
  const categories=new Map(file.categories.map(c=>[c.id,c]));
  const regions=Object.fromEntries((file.regions||[]).map(r=>[r.id,r]));
  const parents=new Map(file.fragments.filter(f=>f.ownBody||f.categoryId==='topic-'+f.id).map(f=>[f.categoryId,f.id]));
  const terms=file.fragments.map(f=>{
    const {id,title,body,regionId,conditions={}}=f;
    const row={id,title,body,regionId,weatherTypes:conditions.weatherTypes||[],startTime:conditions.startTime||'',endTime:conditions.endTime||''};
    const category=categories.get(f.categoryId),parent=parents.get(f.categoryId);
    if(!category||!parent)throw Error('这份词条缺少可还原的原稿或分类，请保留原包。');
    const kind=category.layer==='TN'?'nature':category.layer==='EV'?'event':'category';
    Object.assign(row,{kind,baseId:id===parent?'':parent,sliceLabel:f.sliceLabel||'',keywords:f.activationKeywords||[]});
    if(kind==='category')Object.assign(row,{typeId:category.id,layer:category.layer});
    if(kind==='event'){
      const preview=f.eventPreview||{};
      const spec=materialRegionCalendar(file.worldCalendar,regions,regionId);
      Object.assign(row,{venueId:preview.placeLinks?.[0]?.id||'',schedule:datesText(f.calendar,spec),leadDays:f.eventLeadDays??'',
        eventAccess:preview.scheduledAccess||'automatic',leadOnly:!!preview.leadOnly});
    }
    return row;
  });
  return {types,terms};
}

function spatialTypes(rows){
  const parents=new Set(rows.map(t=>t.parentId));
  return rows.map(({id,layer,name,parentId,badgeText})=>({id,canonicalId:id,layer,name,nodeRole:'place_type',
    spatialKind:parents.has(id)?'folder':'leaf',...(parentId&&{parentId}),...(badgeText!==undefined&&{badgeText})}));
}

const officialTypes=new Map(JAPAN_SPATIAL_DIRECTORY.filter(t=>t.nodeRole==='place_type').map(t=>[t.id,t]));
let officialChoices;
function upperType(rows,id,japan){
  return rows.find(t=>t.id===id)||(japan&&officialTypes.get(id));
}
export function projectMaterials(p){
  const source=p?.materials;
  const rows=source?.types||[],numbers=new Map(rows.map(t=>[t.id,t.number]));
  const categories=Object.fromEntries(spatialTypes(rows).map(row=>[row.id,row]));
  const japan=p?.mapId==='japan',ancestors={};
  if(japan)for(const row of rows){
    for(let t=officialTypes.get(row.parentId);t&&!ancestors[t.id];t=officialTypes.get(t.parentId))ancestors[t.id]=t;
  }
  const types=placeTypeChoices({...ancestors,...categories}).filter(t=>numbers.has(t.id)).map(t=>({...t,number:numbers.get(t.id)||''}));
  const typeById=new Map(types.map(t=>[t.id,t]));
  let parentTypes,parentById;
  const {regions,weatherFor}=scopes(p?.mapId?placeSource(p):null);
  const searchTypes=query=>{
    const key=clean(query).replace(/^#/,'').toUpperCase();
    const exact=key&&types.find(t=>t.number===key);
    return exact?[exact]:searchPlaceTypes(types,query);
  };
  return {categories,types,typeById,searchTypes,regions,terms:structuredClone(source?.terms||[]),weatherFor,
    get parentTypes(){
      if(!japan)return types;
      officialChoices??=placeTypeChoices(Object.fromEntries(officialTypes));
      return parentTypes??=[...types,...officialChoices];
    },
    get parentById(){return japan?(parentById??=new Map(this.parentTypes.map(t=>[t.id,t]))):typeById;}
  };
}

function checkTypeName(rows,{id,name,layer,parentId=null},japan){
  const duplicate=t=>t.id!==id&&t.layer===layer&&(t.parentId||null)===parentId&&t.name.normalize('NFKC')===name.normalize('NFKC');
  if(rows.some(duplicate)||japan&&JAPAN_SPATIAL_DIRECTORY.some(t=>t.nodeRole==='place_type'&&duplicate(t)))
    throw Error('此处已有同名分类，请选择已有分类或换个名称。');
}
function changeType(rows,places,change,japan){
  const old=rows.find(t=>t.id===change.id);
  if(change.id&&!old)throw Error('此分类已变化，请重新选择。');
  const id=old?.id||uid('type'),name=clean(change.name);
  const layer=change.layer||old?.layer;
  const parentId=(change.parentId===undefined?old?.parentId:change.parentId)||null;
  if(!name)throw Error('请填写点位分类名称。');
  if(!['IN','EX'].includes(layer))throw Error('请选择「场馆与店铺」或「街区与户外」。');
  if((parentId&&upperType(rows,parentId,japan)?.layer!==layer)||rows.some(t=>t.parentId===id&&t.layer!==layer))
    throw Error('请为上级和下级选择相同的分类归属。');
  const type={id,name,layer,parentId};
  if(!old||old.name!==name||old.layer!==layer||old.parentId!==parentId)checkTypeName(rows,type,japan);
  if(!parentId&&change.badgeText!==undefined)type.badgeText=checkedBadgeText(change.badgeText);
  const previousName=old?.name;
  if(old)Object.assign(old,type);else rows.push(type);
  const selected=change.placeIds===undefined?null:new Set(change.placeIds);
  for(const place of places){
    const already=place.typeId===id;
    const attach=selected?.delete(place.id);
    if(attach&&!already){
      if(boardContainerLevel(place.typeId))throw Error('「'+place.name+'」是地域容器，不能改为点位分类。');
      Object.assign(place,{typeId:id,type:name,displayType:name});
    }else if(already&&selected&&!attach){
      delete place.typeId;
      place.type=place.displayType='未分类';
    }else if(already){
      for(const key of ['type','displayType'])if(!place[key]||place[key]===previousName)place[key]=name;
    }
  }
  if(selected?.size)throw Error('所选地点已变化，请重新选择。');
  return id;
}

function listOf(values,label){
  if(values==null)return [];
  if(!Array.isArray(values)||values.some(value=>typeof value!=='string'||!value.trim()))throw Error('请重新选择'+label+'。');
  return [...new Set(values.map(clean))];
}
function conditionsOf({weatherTypes,startTime,endTime}){
  return {...(weatherTypes.length&&{weatherTypes}),...(startTime||endTime?{startTime,endTime}:{})};
}
function localClock(scope,row){
  const current=scope.areas.has(row.regionId)&&scope.clock(row.regionId);
  if(!current)throw Error('「'+row.title+'」原来的地区已变化，请重新选择适用地区。');
  if(current.missingCalendar||current.calendarConflicts)throw Error('请先核对「'+row.title+'」所在地区的历法。');
  if(row.weatherTypes.length){
    const choices=scope.weatherFor(row.regionId);
    if(row.weatherRealmId&&row.weatherRealmId!==current.realmId)throw Error('适用地区的历法已改变，请重新选择天气。');
    if(row.weatherTypes.some(key=>!choices.some(w=>w.id===key)))throw Error('「'+row.title+'」的天气不在当前历法中，请重新选择。');
  }
  validateConditions(conditionsOf(row),current.calendarSpec);
  return current;
}
function dateLine(value,spec){
  const parse=schedule=>materialSchedule({schedule}, {},spec);
  try{parse(value);return value;}catch{}
  const line=value.normalize('NFKC').trim();
  if(/^(?:每年\s*)?(?:\d{3,}年|\d{4}[-/]\d+[-/])/u.test(line))throw Error('会期按当地历法每年重复，不支持指定年份。请只填写月日。');
  const text=line.replace(/^每年\s*/u,'').replace(/(\d)\s+(?=[月日号])/gu,'$1')
    .replace(/^(\d{1,2})-(\d{1,2})\s*(?:到|至|[-—–~～])\s*(\d{1,2})-(\d{1,2})$/u,'$1月$2日 至 $3月$4日')
    .replace(/([日号底末]|(?:星期|礼拜)[日一二三四五六天])\s*(?:到|[-—–~～])\s*/gu,'$1 至 ');
  if(!text)throw Error('请在“每年”后面填写会期。');
  const same=/^(.+?[日号])\s*(?:至|~)\s*(\d+)[日号]$/u.exec(text);
  if(!same)return text;
  const start=parse(same[1]).start;
  if(!start?.day||start.day<0||+same[2]<start.day)throw Error('请写全结束的月份和日期，以免把跨月活动算成跨年。');
  const month=spec?.months?.[start.month-1]?.name||start.month+'月';
  return same[1]+' 至 '+month+same[2]+'日';
}
function eventTiming(row,spec){
  if(row.schedule&&spec?.cycleMode==='seasonal')throw Error('这里使用季节历，不能按月日设置会期。');
  const schedule=row.schedule?.split(/\r?\n/).map(line=>dateLine(line,spec)).join('\n')||'';
  return materialSchedule({...row,schedule},{},spec);
}
function inRegion(scope,place,regionId){
  if(regionId===all)return true;
  const seen=new Set();
  for(let row=place;row&&!seen.has(row.id);row=scope.rows.get(row.parentId)){
    if(row.id===regionId)return true;
    seen.add(row.id);
  }
  if(scope.japan&&climate.has(regionId)){
    const id=climateOf(scope.rows,place.id,scope.env);
    for(let area=climate.get(id);area;area=climate.get(area.parentId))if(area.id===regionId)return true;
  }
  return false;
}
function eventFields(row,fields,scope,current){
  const venueId=clean(fields.venueId),schedule=clean(fields.schedule);
  const eventAccess=fields.eventAccess||(venueId?'linked':'automatic');
  if(!['automatic','linked'].includes(eventAccess))throw Error('请重新选择活动的取用方式。');
  if(venueId){
    const venue=scope.rows.get(venueId);
    if(!venue||boardContainerLevel(venue.typeId))throw Error('请从工程地点中选择举办场馆。');
    if(!inRegion(scope,venue,row.regionId))throw Error('举办场馆不在所选地区，请核对场馆和适用地区。');
    if(scope.clock(venueId)?.realmId!==current.realmId)throw Error('举办场馆与适用地区的历法不同，请选择场馆所在的地区。');
  }
  if(!venueId&&!row.keywords.length&&(!schedule||eventAccess==='linked'))
    throw Error('请指定举办场馆、填写激活词，或设置会期并选择按日期自动带出。');
  const leadDays=readEventLead(fields.leadDays)??'';
  if(leadDays&&!schedule)throw Error('请先填写会期，再设置节前预热天数。');
  if(row.leadOnly&&(!row.baseId||!leadDays))throw Error('仅预热期使用的活动片需要挂在已设置预热天数的活动下。');
  Object.assign(row,{venueId,schedule,leadDays,eventAccess});
  const calendar=eventTiming(row,current.calendarSpec);
  row.schedule=datesText(calendar,current.calendarSpec);
}

// HD-CATEGORY-RESIDENT · 旧包中的附片只读保留，制作台只编辑一篇分类常驻。
export const archivedCategory=t=>t?.kind==='category'&&!!(t.baseId||t.sliceLabel||t.startTime||t.endTime||
  t.weatherTypes?.length||t.keywords?.length||t.leadOnly||t.activationKeywords?.length);
export function categoryFields(row,proposal=false){
  const aliases=['所属词条','片号','切片名','条件','适用条件','确认条件','开始时刻','结束时刻','天气','关键词','场内词','激活词','触发词',
    '仅预热','预热天数','conditions','activationKeywords'];
  if(proposal)aliases.push('baseId','keywords','weatherTypes','startTime','endTime','sliceLabel','leadOnly');
  if(archivedCategory(row)||aliases.some(k=>Object.hasOwn(row,k)))
    throw Error('分类正文只写一篇无条件通用常驻。局部变化可写地点专属切片，地区变化可写环境词条。');
}

function normalizeTerm(scope,source,change,previewId){
  const {types,terms}=source;
  const {id,kind}=change,old=id&&terms.find(t=>t.id===id);
  if(!['category','nature','event'].includes(kind))throw Error('请先选择要写的词条种类。');
  if(id&&old?.kind!==kind)throw Error('这篇原稿已经变化，请重新选择。');
  const fields={...old,...change},baseId=clean(fields.baseId);
  if(kind==='category'){
    if(archivedCategory(old))throw Error('原包中的分类附片只保留原文，不能修改。');
    categoryFields(fields);
  }
  const base=baseId&&terms.find(t=>t.id===baseId);
  if(baseId&&(!base||base.kind!==kind||base.baseId||base.id===id))throw Error('请为切片选择同一类词条的原稿。');
  if(old&&baseId!==old.baseId)throw Error('原稿的归属已变化，请重新选择。');
  const subject=base||fields;
  const row={kind,...(id&&{id}),title:clean(fields.title),body:typeof fields.body==='string'?fields.body:'',
    regionId:subject.regionId||all,weatherTypes:listOf(fields.weatherTypes,'适用天气'),
    startTime:clean(fields.startTime),endTime:clean(fields.endTime),
    keywords:listOf(subject.keywords,'激活词'),
    baseId,sliceLabel:baseId?clean(fields.sliceLabel)||clean(fields.title):''};
  if(baseId)row.title||=row.sliceLabel;
  const limited=!!(row.startTime||row.endTime||row.weatherTypes.length);
  if(kind==='category'){
    const typeId=clean(subject.typeId),type=types.find(t=>t.id===typeId);
    if(typeId&&!type)throw Error('这个点位分类已变化，请重新选择。');
    if(type){
      if(terms.some(t=>t.kind===kind&&!t.baseId&&t.typeId===typeId&&t.id!==id))
        throw Error('这个分类已有通用常驻，请选择修改原稿。');
      row.typeId=type.id;row.layer=type.layer;
    }else{
      const typeName=clean(subject.typeName),parentId=clean(subject.parentId)||null;
      const parent=parentId&&upperType(types,parentId,scope.japan);
      if(parentId&&!parent)throw Error('请选择本板块已有或本工程自建的上级分类，或直接选择「场馆与店铺」「街区与户外」。');
      const layer=parent?.layer||subject.layer;
      if(!typeName||!['IN','EX'].includes(layer))throw Error('请选择点位分类，或填写新分类名和分类归属。');
      checkTypeName(types,{id:previewId,name:typeName,layer,parentId},scope.japan);
      row.typeName=typeName;row.layer=layer;
      if(parentId)row.parentId=parentId;
    }
    row.title||=type?.name||row.typeName;
    if(change.placeIds!==undefined){
      row.placeIds=listOf(change.placeIds,'归入分类的地点');
      for(const pid of row.placeIds){
        const place=scope.rows.get(pid);
        if(!place||boardContainerLevel(place.typeId))throw Error('请只选择本工程的地点，不能给地域容器归类。');
        if(place.typeId&&place.typeId!==typeId)throw Error('「'+place.name+'」已有其他分类。如需调整，请先在点位分类中修改。');
      }
    }
  }
  if(!row.title)throw Error(baseId?'请填写切片名称。':'请填写词条标题。');
  const current=localClock(scope,{...row,weatherRealmId:change.weatherRealmId});
  if(kind==='event'){
    row.leadOnly=fields.leadOnly===true;
    eventFields(row,subject,scope,current);
  }
  if(baseId&&!limited&&!row.leadOnly)throw Error('请给这条切片设置适用条件。');
  return row;
}

export function checkTerm(p,change,env,previewId){
  if(!supportsTerms(p))throw Error('这份工程不能修改原作的分类或词条。');
  const scope=scopes(placeSource(p),env),source=p.materials||{types:[],terms:[]};
  const row=normalizeTerm(scope,source,change,previewId);
  if(row.baseId){
    if(change.regionId&&change.regionId!==row.regionId)throw Error('切片沿用所属词条的适用地区，请重新核对。');
    if(change.keywords?.length&&!samePublicationContent(listOf(change.keywords,'激活词'),row.keywords))
      throw Error('切片沿用整条的激活词，请在所属词条中设置。');
    if(row.kind==='event'){
      const spec=scope.clock(row.regionId).calendarSpec;
      const dates=clean(change.schedule)&&datesText(eventTiming({...row,schedule:change.schedule},spec),spec);
      if(dates&&dates!==row.schedule||['venueId','leadDays','eventAccess'].some(k=>clean(change[k])&&clean(change[k])!==clean(row[k])))
        throw Error('活动切片沿用整条的举办场馆、会期、预热天数和取用方式。');
    }
  }else if(row.id){
    for(const child of source.terms)if(child.baseId===row.id){
      if(child.leadOnly&&!row.leadDays)throw Error('「'+child.title+'」只在预热期带出，请先修改这条切片或保留预热天数。');
      if(child.weatherTypes.length&&scope.clock(child.regionId)?.realmId!==scope.clock(row.regionId).realmId)
        throw Error('「'+child.title+'」仍按原地区的天气生效，请先调整切片的天气条件。');
    }
  }
  return row;
}

export async function saveMaterial(next,change,env){
  if(!supportsTerms(next))throw Error('这份工程不能修改原作的分类或词条。');
  const file=placeSource(next);
  const materials=structuredClone(next.materials||{types:[],terms:[]});
  const places=['type','category'].includes(change.kind)?file.places.map(row=>({...row})):file.places;
  let id;
  if(change.kind==='type'){
    const oldName=materials.types.find(t=>t.id===change.id)?.name;
    id=changeType(materials.types,places,change,file.mapId==='japan');
    const type=materials.types.find(t=>t.id===id);
    for(const row of materials.terms)if(row.typeId===id){
      row.layer=type.layer;
      if(!row.baseId&&row.title===oldName)row.title=type.name;
    }
  }else{
    const {placeIds,typeName,parentId,...item}=checkTerm(next,change,env);
    if(!item.body.trim())throw Error('请填写词条正文。');
    item.id||=uid(item.kind);
    id=item.id;
    if(item.kind==='category'){
      if(!item.typeId)item.typeId=changeType(materials.types,places,{name:typeName,layer:item.layer,parentId},file.mapId==='japan');
      const {name}=materials.types.find(t=>t.id===item.typeId);
      for(const pid of placeIds||[]){
        const place=places.find(t=>t.id===pid);
        if(!place.typeId)Object.assign(place,{typeId:item.typeId,type:name,displayType:name});
      }
    }
    const index=materials.terms.findIndex(row=>row.id===id);
    if(index<0)materials.terms.push(item);
    else{
      materials.terms[index]=item;
      const scope=scopes({...file,places},env);
      for(const row of materials.terms)if(row.baseId===id&&!archivedCategory(row))Object.assign(row,normalizeTerm(scope,materials,row));
    }
  }
  const {bySource}=await prepareMaterials({...next,materials},{...file,places},env);
  for(const t of materials.types)t.number=bySource.get(t.id).number;
  for(const t of materials.terms){
    const row=bySource.get(t.id);
    t.number=row.number;t.sliceNumber=row.sliceNumber;
  }
  file.places=places;
  next.materials=materials;
  const view=projectMaterials(next);
  return view.typeById.get(id)||view.terms.find(t=>t.id===id);
}

function authorFile(source,header,scope){
  const categories=spatialTypes(source.types),fragments=[],regions=new Map();
  for(const raw of source.terms){
    const term=archivedCategory(raw)?raw:normalizeTerm(scope,source,raw);
    const {id,title,body,regionId,kind,baseId}=term;
    const current=scope.clock(regionId);
    for(let key=regionId;key&&key!==all&&!regions.has(key);){
      const area=scope.areas.get(key);
      if(!area)throw Error('请核对「'+title+'」的适用地区。');
      const {name,parentId,prefectureCodes}=area;
      const realmOverride=scope.rows.get(key)?.realmOverride;
      regions.set(key,{id:key,name,...(parentId&&{parentId}),...(prefectureCodes&&{prefectureCodes:[...prefectureCodes]}),
        ...(realmOverride&&{realmOverride:structuredClone(realmOverride)})});
      key=parentId;
    }
    const conditions=conditionsOf(term);
    const base=baseId?source.terms.find(t=>t.id===baseId):term;
    const categoryId=kind==='category'?term.typeId:'topic-'+base.id;
    const fragment={id,title,categoryId,regionId,realmId:current.realmId,body,conditions};
    if(term.keywords?.length)fragment.activationKeywords=term.keywords;
    if(baseId)fragment.sliceLabel=term.sliceLabel;
    if(kind==='category'){
      if(!baseId)fragment.ownBody=true;
    }else{
      const event=kind==='event';
      if(!baseId)categories.push({id:categoryId,name:title,layer:event?'EV':'TN',environmentKind:'subject',
        ...(!event&&{wakeMode:'auto_regional'}),...(term.keywords?.length&&{keywordGate:true})});
      fragment.subjectName=base.title;
      fragment.environmentRole=baseId||Object.keys(conditions).length?'slice':'base';
      if(event){
        const venue=scope.rows.get(term.venueId);
        const calendar=eventTiming(term,current.calendarSpec);
        fragment.eventPreview={scheduledAccess:term.eventAccess,
          ...(venue&&{placeNames:[venue.name],placeLinks:[{id:venue.id,name:venue.name}]}),...(term.leadOnly&&{leadOnly:true})};
        if(calendar.start){
          fragment.calendar=calendar;
          fragment.dateTrigger=term.eventAccess==='automatic';
        }
        if(term.leadDays!=='')fragment.eventLeadDays=term.leadDays;
      }
    }
    fragments.push(fragment);
  }
  return {...header,categories,regions:[...regions.values()],fragments};
}

// 每次只向新建的内存词条库收取，避免草稿编辑被当作覆盖同一发布版本。
export async function prepareMaterials(p,placesFile=placeSource(p),env){
  if(!placesFile||placesFile.mapId!==p.mapId||!ownsDraft(p,placesFile))
    throw Error('请先核对本工程的地点作品。');
  const {mapId,authorId,workId,title,version,worldCalendar}=placesFile;
  const header={format:'living-japan-materials',schemaVersion:1,mapId,authorId,workId:workId+'-materials',
    ...p.termsAncestry,calendarWorkId:workId,title,version,...(worldCalendar&&{worldCalendar:structuredClone(worldCalendar)}),
    categories:[],regions:[],fragments:[],bindings:[]};
  const storage=new Map(),bySource=new Map();
  const transportFor=filename=>({filename,read:async()=>structuredClone(storage.get(filename)??null),
    write:async value=>{storage.set(filename,structuredClone(value));}});
  const terms=createSharedMaterials({mapId,transportFor,includeMetro:false});
  await terms.load();
  const source=p.materials;
  if(!source?.types.length&&!source?.terms.length)return {file:null,header,terms,registration:terms.registration(undefined,[]),bySource};
  const scope=scopes(placesFile,env);
  const file=authorFile(source,header,scope);
  const check=validateComponentFile(file);
  if(!check.valid)throw Error(check.errors.map(row=>row.message).join('、'));
  const {key}=await terms.receive(file);
  await terms.adopt(key,version);
  const edition=await terms.readEdition(key,version);
  for(const field of ['categories','regions','fragments','bindings']){
    if(!samePublicationContent(file[field],edition[field]))throw Error('本体收取后分类或词条有变化，请核对正文和条件。');
  }
  const registration=terms.registration(undefined,scope.regions);
  for(const type of source.types){
    const row=registration.categories[type.id];
    if(!row||row.name!==type.name||(row.parentId||null)!==(type.parentId||null))throw Error('未能按原编号载入点位分类「'+type.name+'」及其上级。');
    bySource.set(type.id,{...row,number:materialNumber(registration,row,'C')});
  }
  const pieces=new Map(Object.values(registration.fragments).map(f=>[f.materialSource.sourceId,f]));
  for(const term of source.terms){
    const row=pieces.get(term.id);
    if(!row||row.title!==term.title||row.regionId!==term.regionId)throw Error('请核对「'+term.title+'」的标题和适用地区。');
    const slice=term.baseId||row.environmentRole==='slice';
    const number=materialNumber(registration,row,term.kind==='category'?'C':'T');
    const sliceNumber=slice?materialNumber(registration,row,'S'):'';
    if(!number||slice&&!sliceNumber)throw Error('未能读回「'+term.title+'」的词条编号。');
    bySource.set(term.id,{...row,number,sliceNumber});
  }
  return {file,header,registration,terms,bySource};
}
