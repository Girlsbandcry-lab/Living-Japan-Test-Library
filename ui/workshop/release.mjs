import {amendment} from './lineage.mjs';
import {draftExclusiveFields} from '../../src/author-workshop.js';
import {normalizePlaceExclusiveEntry} from '../../src/place-exclusive-entries.js';
import {ownsDraft,releaseStamp,issueNumber,withPlaceOrigins} from './identity.mjs';
import {isStockBoard,supportsTerms,prepareMaterials} from './materials.mjs';
import {createSharedMaterials} from '../../src/shared-materials.js';
// HD-WORK-RELEASE · 只使用工作帧的作品出口，试用不切换任何已打开的本体。
import {describeCalendar} from './calendars.mjs';
import {diagnosticDateLabel} from '../../ui/diagnostic-sources.js';
import {diagnosticWording} from '../../ui/diagnostic-reasons.js';
import {storyClockPeriod} from '../../src/story-time-nodes.js';
const core = (bridge, name) => import(new URL('src/' + name + '.js', bridge.baseUrl).href);

import {blankMap,blankBoard,blankPlaces} from './blank-board.mjs';
import {resolveWorldCalendar,realmMaterialVisible} from '../../src/world-calendar.js';
import {materialPackageId} from '../../src/material-library.js';
import {boardContainerLevel} from '../../src/board-region-containers.js';

// HD-STUDIO-WORK-PARCEL · 地点补充包和独立板块都由本体解包复读，再将同一份字节交给作者。
function workZip(entries,crc32){
  const encoder=new TextEncoder();
  let offset=0,centralLength=0;
  const files=entries.map(([path,value])=>{
    const name=encoder.encode(path),body=encoder.encode(JSON.stringify(value));
    const row={name,body,crc:crc32(body),start:offset};
    offset+=30+name.length+body.length;
    centralLength+=46+name.length;
    return row;
  });
  const bytes=new Uint8Array(offset+centralLength+22),view=new DataView(bytes.buffer);
  const word=(at,value)=>view.setUint16(at,value,true),dword=(at,value)=>view.setUint32(at,value,true);
  let directory=offset;
  for(const {name,body,crc,start} of files){
    dword(start,0x04034b50);dword(directory,0x02014b50);
    word(directory+4,20);dword(directory+42,start);
    for(const at of [start+4,directory+6]){
      word(at,20);word(at+2,0x0800);word(at+8,0x0021);
      dword(at+10,crc);dword(at+14,body.length);dword(at+18,body.length);
      word(at+22,name.length);
    }
    bytes.set(name,start+30);bytes.set(body,start+30+name.length);
    bytes.set(name,directory+46);directory+=46+name.length;
  }
  dword(directory,0x06054b50);word(directory+8,files.length);word(directory+10,files.length);
  dword(directory+12,centralLength);dword(directory+16,offset);
  return bytes;
}

export async function sourceArchive(bridge,bundle){
  const {crc32}=await core(bridge,'work-bundle-reader');
  const rows=[['map.json',bundle.mapFile],['places.json',bundle.file],['materials.json',bundle.materialsFile]].filter(([,item])=>!!item);
  return new Blob([workZip(rows,crc32)],{type:'application/zip'});
}
async function publish(bridge,target,p){
  const {json}=await bridge.workshop.export(target.key);
  const source=withPlaceOrigins(JSON.parse(json),bridge.board,p);
  if(source.mapId!==bridge.board.mapId||p&&(!ownsDraft(p,source)||source.mapId!==p.mapId))
    throw Error('工程已切换，请重新打包。');
  if(source.basedOn&&source.credits)source.credits=source.credits.map(item=>item.startsWith('署名　')?'原作'+item:item);
  if(p?.authorName?.trim()&&!p?.amends){
    const credit='署名　'+p.authorName.trim();
    source.credits=[...(source.credits||[]).filter(s=>!s.startsWith('署名　')),credit];
  }
  const entries=[];
  let materials;
  // HD-STUDIO-STOCK-ZIP · 预置板块只附本工程的词条，增补仅交付地点变化。
  const includesTerms=p?.materials?.types?.length||p?.materials?.terms?.length;
  if(p?.existingBoard){
    if(includesTerms&&!p.amends&&!supportsTerms(p))
      throw Error('这张底图目前只能交付地点，工程含有自建分类或词条，请先核对工程内容。');
    source.packKind='board-addon';
    source.targetBoardId=source.mapId;
  }
  if(p?.amends){
    const patch=amendment(p,source);
    const check=bridge.localWorks.validate(patch);
    if(!check.valid)throw Error(check.errors.map(e=>e.message).join('、'));
    entries.push(['places.json',patch]);
  }else if(source.mapId==='japan'||p?.existingBoard){
    entries.push(['places.json',source]);
    if(includesTerms&&supportsTerms(p)){
      materials=await prepareMaterials(p,source);
      if(!materials.file)throw Error('没有读到工程中的分类和词条，请先核对工程内容。');
      entries.push(['materials.json',materials.file]);
    }
  }else{
    const map=blankMap(p,source),places=blankPlaces(source,map);
    materials=await prepareMaterials(p,places);
    entries.push(['map.json',map],['places.json',places],['materials.json',materials.file??materials.header]);
    for(const [,value] of entries){
      const check=bridge.localWorks.validate(value);
      if(!check.valid)throw Error(check.errors.map(e=>e.message).join('、'));
    }
  }
  // HD-WORK-ZIP-SLICES · 仅在抽取变更后整理交付副本。沿用作者文件字段顺序，不带运行时归属。
  const places=entries.find(([path])=>path==='places.json')[1];
  for(const row of places.places)if(row.exclusiveEntries?.length){
    row.exclusiveEntries=row.exclusiveEntries.map(entry=>{
      const defaults=normalizePlaceExclusiveEntry(entry,row.id);
      if(!defaults)throw Error('请核对「'+(row.name||row.id)+'」中的专属切片。');
      return draftExclusiveFields({...defaults,supersededEventIds:[],...entry});
    });
  }
  const stamp=await releaseStamp(entries.map(([,value])=>value));
  const version=issueNumber(p,source,stamp);
  for(const [,value] of entries)value.version=version;
  const filename=source.authorId+'__'+source.workId+'_v'+version+'.zip';
  const {crc32,readWorkZipBundle}=await core(bridge,'work-bundle-reader');
  const bytes=workZip(entries,crc32);
  const {mapFile,placesFile,materialsFile}=await readWorkZipBundle(bytes);
  const loaded={'map.json':mapFile,'places.json':placesFile,'materials.json':materialsFile};
  for(const [path,value] of entries){
    if(JSON.stringify(loaded[path])!==JSON.stringify(value))throw Error('复读压缩包后「'+path+'」内容有变化，请检查原稿。');
  }
  const parcel={blob:new Blob([bytes],{type:'application/zip'}),file:placesFile,mapFile,materialsFile,name:filename,stamp};
  return {parcel,materials,source};
}
export async function packWork(bridge,target,p){
  return (await publish(bridge,target,p)).parcel;
}

const missedReason={
  region_mismatch:'地区不符',realm_mismatch:'所属世界不同',time_or_weather_mismatch:'时间或天气不符',
  keyword_mismatch:'未触发关键词',pending_condition:'条件待整理',venue_type_mismatch:'地点分类不符',
  empty_body:'正文为空',package_disabled:'词条已关闭',group_disabled:'分类已关闭',master_disabled:'总开关已关闭'
};
// HD-STUDIO-TERM-TRIAL · 只用本体最终带出的包判定命中，候选记录只用来说明原因。
function trialMaterials(result,data,mapId,materialsFile,state){
  const stock=isStockBoard(mapId);
  const pipeline=result.diagnostics?.materialPipeline||{};
  const {regions={},fragments={},categories={}}=data.materialLibrary||{};
  const materials=[],missedMaterials=[],emitted=new Set(),tried=new Map();
  const evidence=new Map((pipeline.selected||[]).map(row=>[row.packageId,row]));
  const layers=new Map((materialsFile?.categories||[]).map(c=>[c.id,c.layer]));
  const expected=(materialsFile?.fragments||[]).filter(f=>stock||layers.get(f.categoryId)==='TN');
  const owned=f=>materialsFile&&f.materialSource?.authorId===materialsFile.authorId&&f.materialSource.workId===materialsFile.workId&&
    (!stock||f.materialSource.version===materialsFile.version);
  const describe=(f,layer,row,reason)=>({
    id:f.id,title:stock&&f.sliceLabel?[f.subjectName||categories[f.categoryId]?.name||f.title,f.sliceLabel].join(' › '):f.title||row?.title||'环境词条',layer,regionId:f.regionId,
    regionName:f.regionId==='@any'?'全域':regions[f.regionId]?.name||data.boardFolderRegions?.[f.regionId]?.name||'',
    entityId:row?.entityId||null,reason,sourceId:f.materialSource?.sourceId||f.id
  });
  for(const item of result.packages||[]){
    if(!item.materialFragmentId||emitted.has(item.materialFragmentId))continue;
    const f=fragments[item.materialFragmentId],row=evidence.get(item.id);
    if(!f||(stock?!owned(f):item.layer!=='TN'))continue;
    emitted.add(f.id);
    const phase=row?.daysUntil>0?'距活动还有 '+row.daysUntil+' 天':row?.phase;
    const access=stock&&item.layer==='EV'&&(row?.keyword?'命中激活词':
      row?.calendar&&!f.dateTrigger&&f.eventPreview?.placeLinks?.length?'到达举办场馆':'');
    const reason=[phase,access].filter(Boolean).join(' · ')||
      (row?.keyword?'关键词命中':row?.typeReference?'按地点分类带出':row?.attached?'地点挂接':row?.regional?'地区匹配':'已读入');
    materials.push(describe(f,item.layer,row,reason));
  }
  if(expected.length){
    for(const row of [...(pipeline.evaluated||[]),...(pipeline.spatialMisses||[])]){
      if(!tried.has(row.packageId)||row.conditionsMatched)tried.set(row.packageId,row);
    }
    const current=new Map(Object.values(fragments).filter(owned).map(f=>[f.materialSource.sourceId,f]));
    const direct=result.diagnostics?.placeMatch?.directPlaceIds||[];
    const clocks=stock?direct.map(id=>resolveWorldCalendar(data,id)):[];
    function missed(f,layer,row){
      const why=row?.reason||row?.conditionReason;
      if(!stock)return missedReason[why]||(row?'本轮没有读入':'未触发这条环境词条');
      if(!result.diagnostics?.materialPipeline&&state.calendarBase==='free'&&!state.calendarSpec)
        return '尚未设历表，词条暂不生效。可在「工程设置」查看或修改历法';
      if(row?.blocker)return row.blocker==='binding_off'?'地点挂接已暂停':'这项资料已关闭';
      if(result.diagnostics?.livingAreaExpansion?.duplicatePackageIds?.includes(row?.packageId))return '相同正文已经带出';
      if(why==='alternate_version'&&layer==='EV')return '本次优先采用同一活动的另一片';
      if(why==='empty_body')return row.bodyUnloaded?'正文尚未读入':'正文为空';
      if(why==='calendar_mismatch'||row?.conditionReason==='calendar_mismatch'){
        if(!state.date?.month&&f.calendar?.start)return '未读到会期所需的日期';
        if(f.eventPreview?.leadOnly)return '只在预热期带出';
      }
      if(why)return diagnosticWording({kind:'material',status:'unmet',layer,fragment:f,
        evidence:row,conditionReason:row.conditionReason,storyState:state}).reason;
      if(row)return '满足条件，本次未取用';
      if(layer==='IN'||layer==='EX'){
        const sites=(pipeline.contexts||[]).filter(x=>x.materialTypeId===f.categoryId||x.typePathIds?.includes(f.categoryId));
        if(!sites.length)return '未识别到这类地点';
        if(sites.every(x=>x.hasAuthoredBody))return '地点已有常驻正文，未用分类正文';
        return '本次未用到这个分类';
      }
      if(clocks.length&&clocks.every(clock=>!realmMaterialVisible(clock,f,categories[f.categoryId])))return '本次地点的历法或适用范围不同';
      if(layer==='EV'){
        if(!f.dateTrigger){
          const venue=f.eventPreview?.placeNames?.length;
          if(f.activationKeywords?.length)return (venue?'未到举办场馆，也':'')+'未提及激活词「'+f.activationKeywords.join('、')+'」';
          if(venue)return '未到举办场馆，这项活动未设置激活词';
        }
        if(f.calendar?.start&&!state.date?.month)return '未读到会期所需的日期';
        return '未触发这项活动的日期或关联条件';
      }
      return '未触发这条环境词条';
    }
    for(const entry of expected){
      const f=current.get(entry.id);
      if(f&&emitted.has(f.id))continue;
      const layer=layers.get(entry.categoryId),row=f&&tried.get(materialPackageId(f.id));
      missedMaterials.push(describe(f||entry,layer,row,f?missed(f,layer,row):'未在当前板块启用'));
    }
  }
  return {materials,missedMaterials,materialReason:materials.length?'':[...new Set(missedMaterials.map(r=>r.reason))].join('、')||
    (stock?'本次没有读到工程词条':'本次没有读到环境词条')};
}

// HD-STUDIO-TRIAL-READING · 只用本次试读的故事状态，不把历法设置或环境参考当作读到的日期。
function trialReading(state){
  const date=state.date?.month||state.date?.season?diagnosticDateLabel({...state,stageTimeLabel:''}):'';
  const at=state.clockEndpoint??state.timeRange?.endPoint;
  const period=state.calendarSpec?.customPeriods?.find(p=>p.id===at?.periodId)?.name||storyClockPeriod(state);
  if(period)return {date,clock:period+'（时段）'};
  const point=Number.isInteger(at?.minutes)?[Math.floor(at.minutes/60),at.minutes%60]:[at?.hour,at?.minute];
  return {date,clock:point.every(Number.isInteger)?point.map(v=>String(v).padStart(2,'0')).join(':'):''};
}
function sliceReason(e,state,clock){
  if(!e.attached)return '未读到所属地点';
  if(e.blocker)return e.blocker==='exclusive_off'?'这条切片已暂停':'所属地点的正文已关闭';
  if(e.conditionsMatched)return '本次未取用';
  const why=e.conditionReason||e.reason;
  const {startTime,endTime}=e.conditions||{};
  if(why==='time_window_mismatch'&&startTime&&endTime)
    return (clock?'本次 '+clock:'未读到时刻')+'，生效时段 '+startTime+'–'+endTime;
  if(why==='keyword_mismatch')return '未提到场内触发词'+(e.activationKeywords?.length?'「'+e.activationKeywords.join('、')+'」':'');
  if(why==='empty_body')return '切片正文为空';
  return diagnosticWording({kind:'exclusive',status:'unmet',evidence:e,storyState:state,conditionReason:why}).reason;
}
export function trialReport(session,result,file,materialsFile){
  if(!result)throw Error('试读已中断，请重试。');
  const d=result.diagnostics||{},match=d.placeMatch||{};
  const ids=new Set(result.packageIds||[]);
  const source=session.engine.data.packages||[];
  const related=(a,id)=>a.placeId===id&&['EX','IN'].includes(a.layer)&&!a.materialAnchor&&!a.materialFragmentId&&!a.placeExclusive;
  const state=d.restoredStoryState??d.channels?.TN?.state??{};
  const reading=trialReading(state);
  const byPlace=new Map(file.places.map(row=>[row.id,row]));
  const pieces=(d.placeExclusiveEntries?.evaluated||[]).filter(e=>byPlace.get(e.placeId)?.exclusiveEntries?.some(s=>s.id===e.id))
    .map(e=>({title:e.title,place:e.placeName||byPlace.get(e.placeId).name||'',selected:ids.has(e.packageId),trigger:e.trigger||'',
      reason:ids.has(e.packageId)?'':sliceReason(e,state,reading.clock)}));
  const made=file.places.filter(r=>r.body?.trim()&&source.some(v=>related(v,r.id)));
  const hit=file.places.filter(r=>match.directPlaceIds?.includes(r.id));
  const used=made.filter(r=>source.some(a=>related(a,r.id)&&ids.has(a.id)));
  if(!d.placeExclusiveEntries)for(const row of hit){
    if(!row.exclusiveEntries?.length)continue;
    const realm=resolveWorldCalendar(session.engine.data,row.id);
    if(realm.calendarBase==='free'&&!realm.calendarSpec&&!realm.missingCalendar)
      for(const entry of row.exclusiveEntries)pieces.push({title:entry.title,place:row.name,selected:false,
        reason:'自由历法尚未设定历表，本体只读取常驻正文'});
  }
  const why=match.stopReason;
  const scope=match.activeAdministrativeContext;
  const area=!hit.length&&why==='no_paired_place_in_context'&&boardContainerLevel(scope?.typeId)
    &&file.places.find(r=>r.id===scope.id&&r.typeId===scope.typeId);
  const reason=area?'识别到地区　'+area.name:hit.length?'已识别工程地点':({
    master_disabled:'总开关已关闭',administrative_context_ambiguous:'地区不明确',
    administrative_context_missing:'缺少地区线索',incomplete_location_chain_generic_only:'地点缺少所属地区或地点',
    no_paired_place_in_context:'地点与所在地区不符',incompatible_region_barrier:'地区线索冲突',
    no_match:'没有匹配到地点',priority_location_boundary:'按指定地点栏读取',
    reviewed_branch_without_local_qualifier:'需要补充同名地点的归属或区域'
  })[why]||(match.ambiguousPlaceIds?.length?'有同名地点待区分':match.directPlaceIds?.length?'识别到其他地点':'没有识别到工程地点');
  const clocks=(area?[area]:hit).map(row=>({name:row.name,calendar:describeCalendar(resolveWorldCalendar(session.engine.data,row.id))}));
  return {...trialMaterials(result,session.engine.data,file.mapId,materialsFile,state),pieces,clocks,reading,ambiguous:match.ambiguousPlaceIds||[],
    area:area?.name||'',prompt:result.prompt || '',ids:[...ids],direct:hit.map(r=>r.id),used:used.map(r=>r.id),reason,
    needsRegion:why==='administrative_context_missing',
    missingIds:[...new Set((match.administrativeRejections||[]).filter(r=>r.reason==='administrative_context_missing'&&byPlace.has(r.id)).map(r=>r.id))],
    names:made.map(r=>r.name),read:match.inspected?.length||0};
}

export async function tryWork(bridge, target, text, p) {
  const sentence = String(text ?? '').trim();
  if (!sentence) throw Error('请先写一句试用的话。');
  const {parcel,materials:ownMaterials,source} = await publish(bridge,target,p);
  const {file}=parcel;
  const mapFile=p.amends?.mapFile||parcel.mapFile,materialsFile=p.amends?.materialsFile||parcel.materialsFile;
  const stock=p.existingBoard&&isStockBoard(file.mapId);
  const materials=p.amends&&mapFile?await prepareMaterials({
    ...p,authorId:p.amends.file.authorId,workId:p.amends.file.workId,termsAncestry:null
  },p.amends.file):ownMaterials;
  const [{loadBaseline,createBaselineEngine},{resolveMapContent},{createCatalog},
    {createCanonicalContextPreparer},{createSession},{createUserStore},
    {boardCalendarContext},{workCalendarState},{createBoardCatalog}] = await Promise.all([
    'baseline','map-place-composition','catalog','place-identities','session','storage',
    'world-calendar','work-calendar','board-catalog'
  ].map(name => core(bridge, name)));
  const {baseUrl, fetcher, localWorks, sharedMaterials} = bridge;
  const original = bridge.board, base = bridge.baseline.data;
  const isJapan=original.id==='japan';
  const packSnapshot = isJapan?bridge.packages?.manager?.getRuntimeSnapshot():undefined;
  const root=work=>work.lineageId||work.authorId+'/'+work.workId;
  const current=mapFile||stock?[]:original.works || (original.work ? [original.work] : []);
  const layers=p.amends?[...current.filter(w=>root(w)!==root(p.amends.file)),p.amends.file]:current;
  // 试用从解包结果读实际发布版，避免把编辑页的分类草稿或原作以外的词条带进比较。
  let stockTerms;
  if(stock&&materialsFile){
    const files=new Map();
    const transportFor=filename=>({filename,read:async()=>structuredClone(files.get(filename)??null),
      write:async value=>files.set(filename,structuredClone(value))});
    stockTerms=createSharedMaterials({mapId:file.mapId,transportFor,includeMetro:false});
    await stockTerms.load();
    const {key,version}=await stockTerms.receive(materialsFile);
    await stockTerms.adopt(key,version);
  }

  async function compare(works) {
    const board = mapFile?blankBoard(mapFile,works):{...original, works, work:works.at(-1) || null};
    let content,resolvedBoard;
    const {data,textResources} = await loadBaseline(baseUrl, {
      board, fetcher, lazyTexts:true, updateGlobalMetroNames:false,
      readAuthorBody:localWorks.readAuthorBody,
      async resolveWorkFile(baseData) {
        if (!board.work && !board.mapFile) return;
        const resolved = await resolveMapContent(board, {
          baseData, baseUrl, fetcher, packSnapshot, terrainCatalog:isJapan?bridge.catalog:undefined
        });
        content = resolved.content;
        resolvedBoard=resolved.board;
        return content;
      }
    });
    data.worldCalendarContext = boardCalendarContext(board, content?.places);
    data.workCalendarBase = workCalendarState(board).calendarBase;
    data.regionPackageMode = base.regionPackageMode;
    data.usesOfficialJapanEvents = base.usesOfficialJapanEvents;
    data.usesOfficialJapanVenues = base.usesOfficialJapanVenues;
    if (!mapFile && !stock && base.sharedMaterials) data.sharedMaterials = structuredClone(base.sharedMaterials);
    if (board.bundledFavoriteIds?.length) {
      const settings = data.defaultSettings;
      settings.builtinFavoritePlaceIds = [...new Set([...(settings.builtinFavoritePlaceIds || []), ...board.bundledFavoriteIds])];
    }
    const store = createUserStore({
      mapId:board.mapId, boardId:board.id,
      transport:{read:async () => null, write:async () => {throw Error('试用不能写入存档。');}}
    });
    await store.load();
    const catalog = isJapan?createCatalog({baseData:data,baseUrl,fetcher,packSnapshot,useWorker:false}):createBoardCatalog(resolvedBoard||board,{data});
    try {
      if (mapFile&&works.length)data.sharedMaterials=materials.registration;
      if (stockTerms&&works.length)data.sharedMaterials=stockTerms.registration(undefined,[
        ...Object.values(data.boardMaterials?.regions||{}),...Object.values(data.boardFolderRegions||{})
      ]);
      if (isJapan&&content) catalog.setAuthorPlaces(content.places, content.withdrawnIds, content.placeAliases);
      const prepareUserData = !isJapan?catalog.prepare:await createCanonicalContextPreparer({
        data, catalog:catalog.forSession, index:await catalog.loadIndex(), baseUrl, fetcher, packSnapshot
      });
      await prepareUserData?.(store.read());
      const terms=stock?works.length&&stockTerms:mapFile?works.length&&materials.terms:sharedMaterials;
      const session = createSession({
        engine:createBaselineEngine(data), store, prepareUserData, textResources,
        context:{chat:[{is_user:true,is_system:false,mes:sentence}]},
        canCapturePersonalPlaces:false,
        ensureSharedBodies:terms ? ((ids,sync) => terms.ensureBodies(ids,data,sync)) : undefined
      });
      const result = await session.preview(undefined, {silent:true,includeDraft:false});
      return trialReport(session,result,p.amends?source:file,works.length?materialsFile:null);
    } finally {
      catalog.destroy?.();
    }
  }
  const before = await compare(layers);
  const after = await compare([...layers.filter(w=>root(w)!==root(file)), file]);
  return {before:before.prompt,after:after.prompt,report:after};
}
