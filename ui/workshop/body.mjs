import {boardDetails} from '../../src/board-presentation.js';
import {workIdentity,ownsDraft} from './identity.mjs';
import {sameDraftSlice} from './ledger.mjs';
// HD-STUDIO-WORK · 本体负责地点表单、作品编号、上级和作品校验。工程只提供自己的读写位置。
import {blankMap,blankBoard,blankPlaces,existingBoard} from './blank-board.mjs';
import {readPackAttributes} from '../../src/work-pack-attributes.js';
import {projectMaterials} from './materials.mjs';
export function bindCore(geo,empty,root=new URL('/',import.meta.url)){
  return bindEnvironment(geo,empty,root);
}
export async function bindBlank(p,empty,baseBoard){
  if(!p.id||!p.mapId||p.mapId==='japan')throw Error('请先选择独立板块工程。');
  const root=new URL('../../',import.meta.url);
  const [{createBoardRuntime},{createBoardCatalog},{resolveMapContent},{boardContainerLevel}]=await Promise.all(
    ['board-runtime','board-catalog','map-place-composition','board-region-containers'].map(name=>import(new URL('src/'+name+'.js',root).href)));
  if(!empty){
    const response=await fetch(new URL('data/empty-runtime.json',root));
    if(!response.ok)throw Error('无法读取本体的空白板块模板。');
    empty=await response.json();
  }
  const mapId=p.mapId,owner=p.id;
  const base=p.existingBoard?existingBoard(mapId,baseBoard):null;
  if(base){
    const {name,introduction}=boardDetails(base);
    p.boardName=name||p.boardName;p.boardIntroduction=introduction;
  }
  const publicBoard=base?.mapFile?.places?.length?(await resolveMapContent(base,{baseUrl:root})).board:base;
  const geo={rows:[...(publicBoard?.groups||[]),...(publicBoard?.places||[])],adminNodes:[],regions:[],districts:[],activePackIds:[]};
  const check=next=>{
    if(next.id!==owner||next.mapId!==mapId)throw Error('请重新打开所选工程。');
  };
  const validatePlacement=file=>{
    if(base)return resolveMapContent(existingBoard(mapId,base,[file]),{baseUrl:root});
    const map=blankMap(p,file);
    return resolveMapContent(blankBoard(map,[blankPlaces(file,map)]),{baseUrl:root});
  };
  function makeRuntime(next,file,categories){
    const board=publicBoard?{...publicBoard}:blankBoard(blankMap(next,file));
    const base=board.materials;
    board.materials=Array.isArray(base)?[...base,...Object.values(categories)]:{...base,categories:{...base?.categories,...categories}};
    const data=createBoardRuntime(empty,board);
    const {prepare}=createBoardCatalog(board,{data});
    return {data,prepare};
  }
  const env=await bindEnvironment(geo,empty,root,{mapId,base,check,validatePlacement,makeRuntime,boardContainerLevel});
  env.syncMaterials(p);
  return env;
}
async function bindEnvironment(geo,empty,root,blank){
  const load=name=>import(new URL(name+'.js',root).href);
  const [{createSession},{createBaselineEngine},{createUserStore},{createAuthorWorkshop},{createMapContentLibrary},
    {composeMapPlaces},{createPlaceDraft,placeDraftPayload,placeTypeChoices,searchPlaceTypes},{registeredSurfaceText}]=await Promise.all([
      'src/session','src/baseline','src/storage','src/author-workshop','src/map-content-library',
      'src/map-document-composition','ui/place-editor','src/place-surface-names'].map(load));
  const mapId=blank?.mapId||'japan', regionScope={japan:{adminNodes:geo.adminNodes,regions:geo.regions},activePackIds:geo.activePackIds};
  const refs=new Map([...geo.adminNodes.map(n=>({...n,isAdministrative:true,type:'行政区'})),...geo.rows].map(x=>[x.id,x]));
  const basePlace=id=>refs.get(id)||null;
  const validatePlacement=blank?.validatePlacement||((_file,_idx,pair)=>composeMapPlaces({...pair,basePlace,regionScope,protectAdministrative:true}));
  const prepare=async()=>false;
  prepare.resolveWorkshopPlace=prepare.resolveBuiltin=prepare.browseNode=basePlace;
  const store=createUserStore({mapId,boardId:mapId,transport:{filename:'studio-isolated',read:async()=>null,
    write:async()=>{throw Error('试作只能写入本工程。');}}});
  await store.load();
  const engine=blank?null:createBaselineEngine(empty);
  const categories=blank?.base?.materials;
  const localCategories=Array.isArray(categories)?Object.fromEntries(categories.map(t=>[t.id,t])):categories?.categories;
  const builtIn=placeTypeChoices(blank?localCategories||{}:engine.data.materialLibrary.categories).filter(t=>t.selectable);
  const types=[...builtIn];
  const typeById=new Map(types.map(t=>[t.id,t]));
  let custom=[];
  function searchTypes(q){
    const code=String(q??'').trim().replace(/^#/,'').toUpperCase();
    const short=/^C([1-9]\d*)$/.exec(code);
    const exact=short?typeById.get(custom[Number(short[1])-1]):code&&types.find(t=>t.number===code||t.id===code);
    return exact?[exact]:searchPlaceTypes(types,q);
  }
  function syncMaterials(next){
    blank?.check(next);
    const fresh=projectMaterials(next);
    custom=(next.materials?.types||[]).map(t=>t.id);
    types.splice(0,types.length,...builtIn,...fresh.types);
    typeById.clear();
    for(const row of types)typeById.set(row.id,row);
  }
  const parentOf=n=>n?.parentId||n?.related?.find(x=>x.kind==='within')?.id;
  const geoPath=id=>{
    const names=[],seen=new Set();
    for(let row=basePlace(id);row&&!seen.has(row.id);row=basePlace(parentOf(row))){
      seen.add(row.id); if(row.id!=='00001') names.unshift(row.name);
    }
    return names;
  };
  // HD-STUDIO-CATEGORY · 先比对原分类，再在学校语境中找接近选项。歧义保持未分类。
  function suggest(name,hint='',parents=[]){
    const words=[name,hint].map(v=>String(v||'').normalize('NFKC').trim()).filter(Boolean);
    if(blank){
      for(const value of words){
        const matches=types.filter(t=>t.name===value);
        if(matches.length===1)return matches[0].id;
      }
      return '';
    }
    if(/旧校舍|废校|已停用|旧楼/.test(name)&&!types.some(t=>t.name===name))return '';
    const path=parents.concat(name,hint).join(' ');
    const campus=/中学|初中|高中|初高一贯/.test(path)&&!/大学|专门学校|小学|幼儿园|保育园/.test(path);
    const secondary=t=>t.pathNames.some(s=>s==='初中与高中校园空间设施');
    for(const key of words){
      const exact=types.filter(t=>t.name===key&&(!secondary(t)||campus||key===hint&&key!==name));
      if(exact.length===1)return exact[0].id;
    }
    const contextual=campus?types.filter(secondary):[];
    if(campus&&/(?:高中|初中)$/.test(name)&&!/(?:旧校舍|废校|已停用|旧楼)/.test(name+' '+hint)){
      const schools=contextual.filter(t=>t.name==='初中与高中校园');
      if(schools.length===1)return schools[0].id;
    }
    const key=words.join(' ');
    if(/旧校舍|废校|已停用|旧楼/.test(key))return '';
    const schoolRules=[
      [/音乐教室|音乐室|练琴房|琴房|合奏室/,'音乐教室'],
      [/第二校舍$|第一校舍$|教学楼$|主校舍$/,''],
      [/图书馆|图书室/,'图书室'],[/学生会室/,'学生会室'],[/弓道场/,'弓道场'],
      [/体育馆(?!附楼|背面)|武道场/,'学校体育馆'],[/天文部室|文学部室|文化系社团/,'文化系社团部室'],
      [/连接走廊|连接廊桥/,'连接廊桥'],[/初中与高中校园|初高中校园|高中学校|初中学校/,'初中与高中校园']
    ];
    const rule=words.map(word=>schoolRules.find(([rx])=>rx.test(word))).find(Boolean);
    if(rule?.[1]){
      const match=contextual.filter(t=>t.name===rule[1]||t.name.includes(rule[1])&&t.name!=='初中与高中校园空间设施');
      if(match.length===1)return match[0].id;
    }
    if(rule)return '';
    for(const value of words){
      const clean=value.replace(/^第[一二三四五六七八九十0-9]+/,'').replace(/^(?:初高中|高中|校园|校内)/,'');
      if(clean.length<2)continue;
      const hits=types.filter(t=>t.name.includes(clean)&&(!secondary(t)||campus));
      if(hits.length===1&&clean.length>2)return hits[0].id;
    }
    return '';
  }
  async function session(p,source){
    blank?.check(p);
    const files=p.files;
    const transportFor=filename=>({filename,read:async()=>structuredClone(files[filename]??null),
      write:async value=>{files[filename]=structuredClone(value);}});
    const draftOfficialEntries=!blank&&geo.activePackIds?.includes('metro')?await geo.source?.readOfficialEntries?.():null;
    const library=createMapContentLibrary({transportFor,knownBoards:[mapId],validatePlacement,draftOfficialEntries});
    const work=createAuthorWorkshop({transportFor,store,library,mapId});
    await work.load();
    const existing=work.list()[0];
    const initial={title:p.title,...workIdentity(p),version:1};
    const header=existing||(source?await work.importWork(source.file,{mode:source.mode,...initial}):await work.create(initial));
    if(!ownsDraft(p,header)||p.mapId!==mapId)throw Error('请重新打开所选工程。');
    const writeTarget={type:'work',mapId,key:header.key};
    const read=()=>work.read(header.key);
    if(blank&&!existing&&!source)await work.update(header.key,file=>{
      file.packKind='board-addon';file.targetBoardId=mapId;
      file.calendarBase=blank.base?(blank.base.mapFile?.calendarBase||readPackAttributes(file,blank.base).calendarBase):'gregorian';
    },{refresh:false});
    let editor;
    function editorFor(file){
      const rows=p.materials?.types;
      if(editor&&editor.rows===rows)return editor;
      const fresh=projectMaterials(p);
      const localTypes=new Map([...builtIn,...fresh.types].map(t=>[t.id,t]));
      let sessionEngine=engine,sessionPrepare=prepare;
      if(blank){
        const scope=blank.makeRuntime(p,file,fresh.categories);
        scope.prepare.resolveWorkshopPlace=basePlace;
        sessionEngine=createBaselineEngine(scope.data);
        sessionPrepare=scope.prepare;
      }else if(fresh.types.length){
        sessionEngine=createBaselineEngine({...empty,sharedMaterials:{...empty.sharedMaterials,
          categories:{...empty.sharedMaterials?.categories,...fresh.categories}}});
      }
      const {runtime}=createSession({store,engine:sessionEngine,workshop:work,prepareUserData:sessionPrepare,canCapturePersonalPlaces:false});
      return editor={rows,runtime,localTypes};
    }
    async function save({id,name,parentId,typeId='',type,displayType,summary='',body=''}){
      const prev=await read();
      const old=id&&prev.places.find(r=>r.id===id);
      if(id&&!old)throw Error('只能编辑本工程已建的地点。');
      if(!String(name||'').trim())throw Error('请填写地点名称。');
      parentId=parentId||null;
      if(!parentId&&!blank)throw Error('请先选择所属地区或地点。');
      if(parentId&&!refs.has(parentId)&&!prev.places.some(r=>r.id===parentId))throw Error('找不到选中的所属地区或地点，请重新选择。');
      const {runtime,localTypes}=editorFor(prev),level=blank?.boardContainerLevel(typeId);
      if(typeId&&!level&&!localTypes.has(typeId))throw Error('这个分类不在当前板块里，请重新选择。');
      const d=createPlaceDraft(await runtime.readPlaceEdit(id||null,{isNew:!id,parentId,writeTarget}));
      const label=level?(displayType||type||(old?.typeId===typeId&&old.displayType)||level.label):(localTypes.get(typeId)?.name||'具名地点');
      Object.assign(d.values,{name:name.trim(),parentId,summary:summary.trim(),typeId,type:label,displayType:label});
      if(!registeredSurfaceText(d.values))throw Error('本体把这个名字当作空白，请换个表面名。');
      if(d.bodyKey) d.bodies[d.bodyKey]=body;
      const patch=placeDraftPayload(d);
      if(!body.trim()){patch.bodies={};if(id&&prev.places.find(x=>x.id===id)?.body)patch.restoreBodies=[d.bodyKey];}
      const row=await runtime.savePlaceEdit(d.id,patch);
      return row.id;
    }
    async function verify(){
      const file=await read(),check=library.validate(file);
      if(!check.valid)throw Error(check.errors.map(e=>e.message).join('、'));
      await validatePlacement(file,null,{work:file,works:[file]});
      return file;
    }
    // HD-STUDIO-SLICE-SAVE · 写手和作者共用本体的专属片发号与保存。只动指定的一片。
    async function saveSlice({targetId,sliceId,name,body,keywords=[],conditions={}}){
      const file=await read(),location=file.places.find(r=>r.id===targetId);
      if(!location)throw Error('先在工程里找到要添加专属切片的地点。');
      if(!name?.trim()||!body?.trim())throw Error('请填好片名和切片正文。');
      const old=location.exclusiveEntries||[];
      const current=old.find(row=>row.id===sliceId);
      if(sliceId&&!current)throw Error('原切片已变化，请重新选择。');
      const next={...current,id:sliceId||'new',title:name.trim(),body:body.trim(),
        activationKeywords:[...new Set(keywords.map(x=>x.trim()).filter(Boolean))],conditions:structuredClone(conditions)};
      if(!next.activationKeywords.length)delete next.activationKeywords;
      if(sameDraftSlice(current,next))return current.id;
      const desired=sliceId?old.map(r=>r.id===sliceId?next:r):[...old,next];
      const {runtime}=editorFor(file);
      await runtime.savePlaceExclusiveEntries(targetId,desired,{writeTarget});
      const saved=(await read()).places.find(r=>r.id===targetId)?.exclusiveEntries||[];
      const item=sliceId?saved.find(r=>r.id===sliceId):saved.find(r=>!old.some(from=>from.id===r.id));
      if(!item||item.body!==next.body||item.title!==next.title)throw Error('没有读回完整的专属切片，已保留原稿。');
      return item.id;
    }
    async function fillPlace(id,fields){
      const file=await read(),prior=file.places.find(r=>r.id===id);
      if(!prior)throw Error('工程中已找不到这处地点。');
      const {runtime}=editorFor(file);
      const d=createPlaceDraft(await runtime.readPlaceEdit(id,{isNew:false,writeTarget}));
      if(fields.summary!==undefined)d.values.summary=fields.summary;
      if(fields.body!==undefined){
        if(!d.bodyKey)throw Error('该地点未找到常驻正文栏。');
        d.bodies[d.bodyKey]=fields.body;
      }
      await runtime.savePlaceEdit(d.id,placeDraftPayload(d));
      return id;
    }
    return {read,save,verify,saveSlice,fillPlace};
  }
  function current(p){
    const file=Object.values(p.files).find(f=>ownsDraft(p,f)&&f.mapId===p.mapId&&Array.isArray(f.places));
    return file?.places||[];
  }
  return {geo,districtById:new Map(geo.districts.map(d=>[d.id,d])),districtOfPlace:new Map(),basePlace,geoPath,parentOf,refs,types,typeById,searchTypes,suggest,session,current,syncMaterials};
}
