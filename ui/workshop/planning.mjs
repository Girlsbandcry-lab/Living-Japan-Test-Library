// HD-WORKSHOP-LEAD · 讨论、工作建议和生效的拍板各自记录。
import {createDossier,orderState} from './dossier.mjs';
import {brief,lines,mark,note,section,workTitle} from './lead-directory.mjs';
import {boardDetails} from '../../src/board-presentation.js';
import {awaitingReview} from './ledger.mjs';
import {answerForDisplay,answerSources,cleanCode,createCodeBook,historyFields,historyMessages,namedFields,checkJobCitations} from './round-codes.mjs';
export {cleanCode,createCodeBook} from './round-codes.mjs';
import {decodeReply,answerText,queryCount} from './lead-reply.mjs';
import {pathOf,referenceCard,todo,authorRequest,priorityText,visibleScope,scopeTargets,opLabels,isSlice,editFields,orderParts} from './ledger.mjs';
import {sitesOf,directoryRows} from './sites.mjs';
import {prepareLeadCatalog,searchLimit,lookupLine} from './research.mjs';
import {runLookup} from './lookup.mjs';
import {climateForPlace,checkTerm,categoryFields} from './materials.mjs';
import {termNames,termRole,termLocation,termTitle,termSummary,termCalendar,isTerm} from './term-work.mjs';
import {actionRows,visibleItem,folderNotice} from './lead-actions.mjs';
import {pendingId,orderPlan} from './order-plan.mjs';
import {projectClocks} from './calendars.mjs';
import {materialText} from './preset-variables.mjs';
import {buildMessages,promptFor,indent,referencePage} from './prompts.mjs';
import {discussionSetup} from './envelope.mjs';
import {activeConditions,calendarWeekChoices,normalizeWeekdays,validateConditions} from '../../src/material-conditions.js';
import {weatherCalendar,calendarWeatherLabels,builtinWeather} from '../../src/gregorian-preset.js';
import {calendarSeasons} from '../../src/calendar-seasons.js';
import {calendarSeasonKey} from '../../src/realm-daylight.js';
import {exclusiveEntryConditionText} from '../../src/place-exclusive-entries.js';

const clean=v=>typeof v==='string'?v.trim():'';
const values=v=>Array.isArray(v)?v:[];
const line=path=>path.join(' / ');
const distinct=rows=>[...new Set(rows)];
const text=v=>Array.isArray(v)?v.map(clean).filter(Boolean).join('\n'):clean(v);
export const selectedSources=p=>p.refs.filter(r=>r.selected);
const labelFor=(env,p,id)=>line(pathOf(env,p,id));
export function siteSummary(env,p){
  if(p.boardName)return [{位置:'默认位置',直接上级:labelFor(env,p,p.parent),附近地标:'未选'}];
  const describe=id=>id?labelFor(env,p,id):'未选';
  return sitesOf(p).map(({parent,anchor},i)=>({位置:i?'位置 '+(i+1):'默认位置',直接上级:describe(parent),附近地标:describe(anchor)}));
}

const sourceOf=(r,alias,scope)=>({id:r.id,alias,title:r.title,text:r.text,book:r.origin?.book,uid:r.origin?.uid,originKind:r.origin?.kind,scope,
  ...referenceCard(r.origin),
  modified:r.origin?.sourceText!==undefined&&(r.origin.sourceText!==r.text||r.origin.sourceTitle!==r.title)});

function mentionedPlaces(env,p,question,rows){
  const names=new Map(),paths=[],parents=[];
  if(!question)return {paths,parents};
  for(const r of rows){
    const name=r.name?.trim();
    if(!name||!question.includes(name))continue;
    if(!names.has(name))names.set(name,new Set());
    names.get(name).add(r.id);
  }
  const ordered=[...names.keys()].sort((a,b)=>b.length-a.length);
  for(let at=0;at<question.length;at++){
    const name=ordered.find(s=>question.startsWith(s,at));
    if(!name)continue;
    const before=question.slice(0,at),after=question.slice(at+name.length);
    let ids=[...names.get(name)];
    if(ids.length>1){
      const prefix=before.replace(/[\s\/／>›→]/g,'').replace(/的$/,'');
      const score=id=>{
        const parents=pathOf(env,p,id).slice(0,-1);
        let suffix='';
        for(const part of parents.reverse()){
          const candidate=part.replace(/\s+/g,'')+suffix;
          if(!prefix.endsWith(candidate))break;
          suffix=candidate;
        }
        return suffix.length;
      };
      const scores=ids.map(score),best=Math.max(...scores);
      if(best)ids=ids.filter((_,i)=>scores[i]===best);
    }
    const upper=/(?:上级|所属(?:地区|地点)?)(?:为|是|选|设为|改成|改为|：|:)?[「『“\s]*$/.test(before)||
      /^[」』”\s]*(?:的?下辖|下面|作为(?:直接上级|上级|所属地点))/.test(after);
    if(upper)parents.push(...ids);
    if(!paths.some(t=>t.查询===name&&t.地点.length===ids.length&&t.地点.every((r,i)=>r.id===ids[i])))paths.push({查询:name,地点:ids.map(id=>({id,路径:labelFor(env,p,id),下辖:[]}))});
    at+=name.length-1;
  }
  return {paths,parents};
}

const localSeasons=spec=>calendarSeasons(spec?.cycleMode==='seasonal'||spec?.months?.length?spec:{cycleMode:'seasonal'});
function calendarLines(clock,book){
  const active=clock.active,spec=active.calendarSpec,sky=weatherCalendar(active);
  const names=rows=>rows?.map(r=>r.name).join('、');
  const missing=active.missingCalendar||active.calendarConflicts||active.calendarBase==='free'&&!spec;
  const items=missing?[]:[['可选季节',names(localSeasons(spec))],['可选作品时段',names(spec?.customPeriods)],
    ['循环日',spec?.weekNames?.join('、')],['可选天气元素',[...calendarWeatherLabels(sky).values()].join('、')]];
  const label=book?termCalendar(clock,true):clock.clock;
  return lines(['历法：'+(label==='公历'?'现代公历':label),...items.filter(([,value])=>value).map(([name,value])=>name+'：'+value)]);
}

function pendingWork(env,p,{read},dossier){
  const waiting=awaitingReview(p),jobs=todo(p).filter(j=>!waiting.has(j.id));
  if(!jobs.length)return [];
  const {locations,book}=dossier,{view}=orderPlan(p,jobs),parts=orderParts(p),state=orderState(p,jobs,waiting);
  const current=new Set(p.run?.entries?.map(e=>e.job)),orders=new Map();
  const planned=new Map(jobs.map(j=>[pendingId(j),j]));
  const batch=j=>JSON.stringify([parts.get(j.id),current.has(j.id)]);
  const proposed=(parent,job)=>parent.name+(batch(parent)===batch(job)?'（本单拟建）':'（另单拟建）');
  const place=(id,job)=>{
    const tail=[],seen=new Set();
    while(planned.has(id)&&!seen.has(id)){
      const parent=planned.get(id);
      seen.add(id);
      tail.unshift(proposed(parent,job));id=parent.parentId;
    }
    const root=locations.find(r=>r.id===(id||null));
    const path=root?root.path+' '+mark(root.alias):id?.startsWith('@job:')?'归属待核对':labelFor(env,p,id);
    return line([path,...tail].filter(Boolean))||'待核对';
  };
  const typeName=(id,job)=>{
    const t=book?.types.find(t=>t.id===id);
    return planned.has(id)?proposed(planned.get(id),job):t?mark(t.alias)+' '+t.name:env.typeById?.get(id)?.name;
  };
  function destination(j){
    const t=j.term;
    if(!t){
      if(isSlice(j))return '所属地点：'+place(j.targetId,j);
      if(j.op==='edit')return brief(['所在地点：'+place(j.targetId,j),j.wanted?.length&&'待改栏目：'+j.wanted.join('、')]);
      const type=typeName(j.typeId,j);
      return brief(['上级：'+place(j.parentId,j),type&&'拟用分类：'+type]);
    }
    if(j.op==='category'){
      const path=termLocation(view,t).at(-1);
      return brief(['分类归属：'+(t.layer==='EX'?'街区与户外':'场馆与店铺')+(path?' / '+path:''),
        t.placeIds?.length&&'归入地点：'+t.placeIds.map(id=>place(id,j)).join('、')]);
    }
    if(t.baseId){
      const parent=planned.get(t.baseId),live=book?.terms.find(r=>r.id===t.baseId);
      const label=parent?(state(parent)==='已派待收'?parent.name+'（已派待收）':proposed(parent,j)):
        live?live.title+' '+mark(live.alias):'待核对';
      return brief([(j.op==='event'?'所属活动：':'所属环境：')+label,t.leadOnly&&'仅预热期']);
    }
    const region=book?.regions.find(r=>r.id===t.regionId);
    return brief(['适用地区：'+(region?line(region.path):!t.regionId||t.regionId==='@any'?'不限地区':'待核对'),
      t.venueId&&'会场：'+place(t.venueId,j)]);
  }
  for(const j of jobs){
    const progress=!current.has(j.id)?'另单待派':p.run.state==='running'?'本次派发中':'本次派发已暂停';
    const key=batch(j);
    if(!orders.has(key))orders.set(key,{progress,items:[]});
    orders.get(key).items.push(j);
  }
  const names=new Set(jobs.map(state));
  const meanings={'已派待收':'已发给写手，正在等稿','待派单':'还未发给写手，所属批次见单头','待上级':'等关联的上级完成后再派',
    '已收待上级':'已收回稿，等上级完成后再写入','暂不派':'作者暂缓','已派待核':'已经发出，收件待核对',
    '未派待核':'尚未发出，派发前请核对','待续做':'已暂停，等作者继续'};
  const intro=note('只列尚未写入的工作，不要重复拟单。单号只在本封有效。'+
    [...names].map(name=>name+'＝'+meanings[name]+'。').join(''));
  return [...orders.values()].map(({items,progress},i)=>{
    const main=items.filter(j=>!planned.has(j.parentId)&&!isSlice(j)&&!j.term?.baseId);
    const names=distinct((main.length?main:items).map(j=>j.name));
    const theme=names.slice(0,3).join('、')+(names.length>3?'等':'');
    const first=items[0],request=authorRequest(first.request??p.instruction);
    const rows=items.map(j=>{
      const action=j.term?.baseId?(j.op==='event'?'活动条件切片':'环境条件切片'):termNames[j.op]||opLabels[j.op||'place'];
      const details=[j.basis&&'依据：'+read(j,'basis'),j.brief&&'要点：'+read(j,'brief'),
        j.lengthBrief&&'篇幅：'+read(j,'lengthBrief'),priorityText(j,request)];
      return lines([brief(['- '+mark(state(j))+' '+action,'目标：'+j.name,destination(j)]),...details.filter(Boolean).map(s=>indent(s))]);
    });
    return lines([!i&&intro,section('工作单',lines([request&&'工作要求：'+read(first,'request',request),...rows]),
      {批次:'第'+(i+1)+'单',主题:theme,进度:progress})]);
  });
}
// HD-LEAD-CLIMATE · 日本选址提示与派单共用同一份地区映射。
function placeClimate(book,id){
  if(!id||book?.p.mapId!=='japan')return;
  const area=climateForPlace(book.p,id,book);
  return area&&book.regions.find(r=>r.id===area);
}
// HD-LEAD-LOCAL-GUIDE · 操作说明随本轮实际资料发送，开头只作导读。
function projectLines(p,data,dossier,current){
  const {locations,calendars,book}=dossier,{receipts}=dossier.ctx();
  const address=id=>{
    const row=locations.find(r=>r.id===id);
    return row?mark(row.alias)+' '+row.path+(!id?'/':''):'';
  };
  const sites=p.amends?[]:sitesOf(p).flatMap(({parent,anchor},i)=>{
    const path=address(parent||null),near=anchor&&address(anchor);
    const area=path&&parent&&!book?.regions.some(r=>r.location?.id===parent)&&placeClimate(book,parent);
    const kind=near&&locations.find(r=>r.id===anchor)?.base?.kind==='life_area'?'（片区）':'';
    return [path&&(i?'其他上级 '+i+'：':'当前工程所选主要落点：')+path+(i?'':'（新建地点的默认上级）'),
      area&&'词条适用地区（'+(i?'其他上级 '+i:'主要落点')+'）：'+area.name,
      near&&'附近地标参考：'+near+kind].filter(Boolean);
  });
  const clocks=[...calendars.values()].map(({title,clock})=>
    (calendars.size>1?title+'\n':'')+calendarLines(clock,book));
  const board=boardDetails(p),at=address(current||null);
  const incomplete=locations.some(r=>r.built&&!r.built.body);
  const folded=locations.some(r=>r.built&&!r.full&&(r.built.body||r.pieces.some(s=>s.entry.body)))||
    dossier.ctx().materials?.rows.some(r=>!r.builtin&&r.body&&!dossier.expansion.materialFull.has(r.id));
  return lines(['# 工程说明',
    '本封记录作者提问时的工程。'+(p.amends?'本工程沿用原作，只增补已有地点与专属切片。':
      p.mapId==='japan'||p.existingBoard?'作者可以沿用板块包的地点和词条，在此基础上补充本工程的设定。':'本工程从独立空白板块开始。')+
      '作者操作按钮，制作台保存、派单和收稿。实际取用效果要经试读才能确认。',
    '同一问题多轮查阅沿用原编号。作者换了问题，先按新目录核对编号。',
    '各目录按实际归属列出已有资料。标有「已展开」的原文附在所属目录后。'+(folded?'「已写(未展开)」表示已有稿件，本封未附原文。':''),
    incomplete&&'「待写常驻」表示地点已经建好，还缺常驻正文。',
    receipts.fresh.size&&'「新入」表示刚写入工程。正文标为「新入现稿」，与「现稿」一样都已采用。',
    receipts.pending.size&&'目录按现稿列出。「有回稿待确认」表示另有「待审回稿」，尚未采用。未改的栏目只列现稿。',
    '\n## 工程与板块','当前工程名称：'+data.工程,board.name&&'板块包名：'+board.name,board.name&&'板块介绍：'+(materialText(board.introduction)||'未填写'),
    ...clocks,book&&note('历法、季节和天气由板块包提供。设计词条或切片时，可按各自支持的选项，把日期、季节、时段或天气设为触发条件。'),
    '\n## 选址与创作意向',p.amends?'本工程增补沿用原作的地点归属。':lines(sites)||'当前尚未选定默认所属地区。',
    at&&'当前查看：'+at,data.创作意向&&'作者主意向：'+materialText(data.创作意向),
    sites.length&&address(p.parent||null)&&note('主要落点是作者为'+workTitle(p)+'初选的位置，附近地标和当前查看的位置供选址时参考。最终选址和上下级关系以作者确认后写入的地点目录为准。'),
    section('待做工作',lines(data.工作单))]);
}
// HD-WORKSHOP-READING-PAGES · 每一封讨论都可能直接作答，所选资料按原顺序完整列一次。
function sourcePages(p,codeBook){
  return selectedSources(p).map(r=>{
    const scope=r.scope==='all'?'每单必带':r.scope==='lead'?'仅统筹':
      scopeTargets(r.scope??'auto').auto?'按单随附':'手动指定';
    const title=clean(r.title)||'无标题';
    const row=sourceOf(r,codeBook.issue('R',r.id,title),scope);
    row.title=title;
    return Object.assign(row,referencePage(row));
  });
}
export function leadData(env,p,current,question='',expansion,codeBook=createCodeBook(),limit=searchLimit()){
  const built=env.current(p),area=p.amends?[]:directoryRows(env,p);
  const {paths,parents}=mentionedPlaces(env,p,question,[...area,...built]);
  const named=paths.flatMap(t=>t.地点.map(r=>r.id));
  const focus=new Set([current,...paths.filter(t=>t.地点.length===1).map(t=>t.地点[0].id)].filter(Boolean));
  const listed=new Set([...(p.boardName?[null]:[]),...sitesOf(p).flatMap(s=>[s.parent,s.anchor]),
    ...built.map(r=>r.id),...todo(p).map(j=>j.parentId).filter(id=>!id?.startsWith('@job:')),
    ...parents,...named,current].filter(id=>id||p.boardName&&id===null));
  const dossier=createDossier(env,p,codeBook,{listed,focus,question,expansion});
  const {locations,book,placeLines,hasPlaces,hasChildren,hasTerms}=dossier;
  const sources=sourcePages(p,codeBook);
  const fields=historyFields(env,p,codeBook);
  const data={
    工程:p.title||'本工程',创作意向:p.goal||'',增补:!!p.amends,板块:boardDetails(p).name,
    位置:siteSummary(env,p),默认直接上级:locations.find(x=>x.id===(p.parent||null))?.alias||'未选',
    正在查看的地点:current?locations.find(x=>x.id===current)?.path||'':'',
    有效决定:p.notes.filter(n=>n.status==='decision').map(n=>({适用:visibleScope(env,p,n.scope),决定:fields.read(n,'text')})),
    讨论记录:historyMessages(env,p,question,codeBook,fields),工作单:pendingWork(env,p,fields,dossier)
  };
  const canAssign=p.amends?locations.some(r=>r.built):!!(book||locations.length);
  const parts={工程:projectLines(p,data,dossier,current),参考资料:sources,
    拍板:data.有效决定.length?['作者已确认以下决定。每条先列适用范围，再列决定。制作台只把适用于该项的拍板交给写手。拍板本身不代表已派单。',
      ...data.有效决定.map(r=>r.适用+'\n'+indent(r.决定))].join('\n'):'',
    地点:placeLines,四大词条系统:book?.lines||'',讨论:data.讨论记录};
  const hasSources=sources.length>0;
  const lookup={canLookup:!!(hasPlaces||hasTerms||hasSources),lookupRound:0,maxLookupRounds:limit,
    amends:!!p.amends,japan:p.mapId==='japan',hasPlaces,hasTerms,hasChildren,hasSources};
  return {...dossier,data,parts,codeBook,sources,lookup,canAssign};
}
function lookupState(snapshot){
  const info=snapshot.lookup;
  return {...info,allowLookup:info.canLookup&&info.lookupRound<info.maxLookupRounds};
}
export function leadScope(snapshot){
  const lookup=lookupState(snapshot);
  const {locations,book,parts}=snapshot,shown=book?.shown||new Set();
  const built=locations.filter(r=>r.built);
  const types=(book?.types||[]).filter(r=>shown.has(r.alias)),terms=(book?.terms||[]).filter(r=>shown.has(r.alias)&&r.alias.startsWith('T'));
  const mark=locations.find(r=>r.alias===snapshot.data?.默认直接上级&&!r.contextOnly)||locations.find(r=>!r.contextOnly);
  const focus=built.find(r=>r.path===snapshot.data?.正在查看的地点)||built[0];
  const piece=built.flatMap(t=>t.pieces||[]).find(e=>parts.地点.includes('['+e.alias+']'));
  const parent=mark?.alias||'';
  const node=locations.find(r=>r.id&&!r.contextOnly&&r.parts.length>1)||locations.find(r=>r.id);
  const child=snapshot.coverage?.find(r=>r.total>r.shown&&r.place!=null);
  const home=child&&locations.find(r=>r.id===child.place);
  const readable=built.find(r=>!r.full&&(r.built.body||r.pieces.length))||types.find(r=>r.body)||terms.find(r=>!r.baseId)||types.find(r=>r.selectable!==false)||terms[0]||types[0];
  const clock=(mark||focus)?.clock||snapshot.calendars?.values().next().value?.clock;
  const active=clock?.active,valid=active&&!active.missingCalendar&&!active.calendarConflicts;
  const date=valid&&active.calendarBase==='gregorian';
  const weather=valid&&(date||active.calendarSpec)?[...calendarWeatherLabels(weatherCalendar(active)).values()]:[];
  const drafts=snapshot.ctx?.().receipts;
  Object.assign(lookup,{
    editPlace:focus?.alias||'',editSlice:piece?.alias||'',parent,
    editCategory:types.find(r=>!r.builtin)?.alias||'',editTerm:terms.find(r=>!r.builtin)?.alias||'',
    hasCustomTerms:terms.some(r=>!r.builtin&&!r.baseId),category:types.find(r=>r.selectable!==false)?.alias||'',
    examplePlaces:lookup.hasPlaces?locations.map(r=>r.alias):[],exampleDown:home?.alias,
    examplePeer:node?.alias,exampleFolder:[...shown].find(n=>/^[CD]/.test(n))||'',
    exampleArticle:readable?.alias||'',exampleSource:snapshot.sources[0]?.alias||'',
    keyword:node?.parts.at(-1)||readable?.name||readable?.title||snapshot.sources[0]?.title||mark?.parts.at(-1),
    sampleRefs:snapshot.sources.filter(r=>r.scope==='按单随附').slice(0,2).map(r=>r.alias),
    weather:weather.find(w=>w==='下雨')||weather[0]||'',date:!!date,
    review:!!drafts?.pending.size,fresh:!!drafts?.fresh.size
  });
  return {canAssign:snapshot.canAssign,withTerms:!!book,lookup,lookupResult:snapshot.lookupResult};
}
export function leadMessages(snapshot,question,config=promptFor('lead'),unwrapped=false){
  const scope=leadScope(snapshot);
  return buildMessages('lead',{...snapshot.parts,本次提问:question},config,{
    finish:scope.lookup.allowLookup?'只交符合〈交回格式〉的一种结果。':'按〈交回格式〉依据已见资料作答。',
    unwrapped,...scope});
}

const conditionNames={
  月份:'months',上中下旬:'monthParts',每月日期:'daysOfMonth',星期:'weekdays',循环日:'weekdays',
  开始月日:'startDate',结束月日:'endDate',开始时刻:'startTime',结束时刻:'endTime',
  天气:'weatherTypes',时段:'periodIds',作品时段:'periodIds',季节:'seasons'
};
const triggerKeys=[...Object.keys(conditionNames),'日期','时刻'];
const sequence=value=>Array.isArray(value)?value:[value];
function keywords(row){
  const words=sequence(row.词??row.关键词??row.激活词??row.场内词??[]);
  if(words.some(w=>!clean(w)))throw Error('请逐个核对场内词或激活词');
  return distinct(words.map(clean));
}
function triggerFields(row,oldSlice=false){
  const nested=!oldSlice&&row.条件||{};
  if(typeof nested!=='object'||Array.isArray(nested))throw Error('请逐项确认切片条件');
  const raw={...activeConditions(nested)};
  for(const key of triggerKeys)if(row[key]!=null)raw[key]=row[key];
  if(raw.时刻!=null){
    const time=/^(\d{1,2}:\d{2})\s*[-~～—–至到]\s*(\d{1,2}:\d{2})$/.exec(clean(raw.时刻).normalize('NFKC'));
    if(!time)throw Error('请完整填写起止时刻，例如 6:00-8:00');
    raw.开始时刻=time[1];raw.结束时刻=time[2];delete raw.时刻;
  }
  if(raw.日期!=null){
    const date=/^(\d+)[-/月](\d+)[日号]?(?:\s*[-~～—–至到]\s*(\d+)[-/月](\d+)[日号]?)?$/.exec(clean(raw.日期).normalize('NFKC'));
    if(date){
      raw.开始月日=date[1]+'-'+date[2];raw.结束月日=date[3]?date[3]+'-'+date[4]:raw.开始月日;
    }else if(Array.isArray(raw.日期))raw.每月日期=raw.日期;
    else throw Error('请填月日或月日范围，例如 5-1 至 5-3');
    delete raw.日期;
  }
  return raw;
}
function nativeConditions(raw,clock,{term=false}={}){
  if(!Object.keys(raw).length)return {};
  const active=clock.active,spec=active.calendarSpec,sky=weatherCalendar(active);
  const weather=[...calendarWeatherLabels(sky)].map(([id,name])=>{
    const row=spec?.customWeathers?.find(w=>w.id===id)||builtinWeather(id,sky);
    return {id,name,aliases:row?.aliases};
  });
  const options={
    weatherTypes:weather,periodIds:spec?.customPeriods||[],
    seasons:localSeasons(spec),monthParts:['上旬','中旬','下旬'].map((name,id)=>({id,name})),
    weekdays:calendarWeekChoices(spec).map(([id,name])=>({id,name}))
  };
  const result={};
  for(const [label,value] of Object.entries(raw)){
    if(label==='排除天气'||value===''||Array.isArray(value)&&!value.length)continue;
    const key=Object.hasOwn(conditionNames,label)?conditionNames[label]:Object.values(conditionNames).includes(label)?label:'';
    if(!key||Object.hasOwn(result,key))throw Error('请核对条件「'+label+'」');
    if(term&&!['weatherTypes','startTime','endTime'].includes(key))throw Error('词条条件只接收天气和起止时刻，活动日期请填会期');
    if(active.missingCalendar||active.calendarConflicts||(!term&&active.calendarBase==='free'&&!spec))
      throw Error('所属地点的历法还需确认');
    if(spec?.cycleMode==='seasonal'&&['months','daysOfMonth','monthParts','startDate','endDate'].includes(key))
      throw Error('季节历不能指定月日');
    if(['startDate','endDate','startTime','endTime'].includes(key)){
      if(!clean(value))throw Error('请核对「'+label+'」');
      result[key]=clean(value).normalize('NFKC').replace(/^\d(?=:|-)|(?<=-)\d$/g,n=>'0'+n);continue;
    }
    result[key]=distinct(sequence(value).flatMap(v=>{
      if(!options[key])return /^\d+$/.test(v)?Number(v):v;
      if(key==='weekdays'&&spec?.weekMode!=='custom_cycle'){
        const days=normalizeWeekdays(v,spec);
        if(days.length)return days;
      }
      const id=key==='seasons'?calendarSeasonKey(v):v;
      const choices=options[key].filter(row=>row.name===v||row.id===id||row.aliases?.includes(v));
      if(choices.length!==1)throw Error('本地历法中无法确定「'+v+'」');
      return choices[0].id;
    }));
  }
  validateConditions(result,spec);
  return result;
}

const levels=new Map([['路过','pass'],['常去','regular'],['主舞台','main'],['pass','pass'],['regular','regular'],['main','main']]);
function jobReferences(row,snapshot){
  return distinct(sequence(row.参考??[]).map(s=>{
    const v=typeof s==='number'?String(s):cleanCode(s);
    const code=/^\d+$/.test(v)?'R'+v:v;
    const ref=snapshot.sources.find(r=>r.alias===code);
    if(!ref)throw Error('有参考资料未在本轮选用，请核对出处');
    return ref.id;
  }));
}
function region(snapshot,code){
  const {book}=snapshot;
  if(!code||code==='不限地区'||code===book.p.boardName)return '@any';
  if(/^D\d+$/.test(code))throw Error(folderNotice);
  if(snapshot.codeBook?.get(code)?.builtin&&/^[CT]\d+$/.test(code))throw Error('自带分类与词条为只读内容，请选择适用地区');
  const path=code.replace(/\s*[／/>→›]\s*/g,' / ');
  for(const matches of [t=>t.location?.alias===cleanCode(code),t=>t.id===code,
    t=>t.name===code,t=>t.searchAliases?.includes(code),t=>line(t.path)===path]){
    const found=book.regions.filter(matches);
    if(found.length>1)throw Error('有同名地区，请使用完整路径或本轮地点号');
    if(found.length)return found[0].id;
  }
  const place=snapshot.locations.find(t=>t.alias===cleanCode(code));
  const area=place&&placeClimate(book,place.id);
  if(area)return area.id;
  throw Error('请从适用地区中确认范围');
}
function placeFor(snapshot,code,venue=false){
  const target=snapshot.locations.find(t=>t.alias===code);
  if(!target?.built)throw Error(venue?'举办场馆需为本工程已建或同单新建的地点，也可省略场馆改填适用地区和词':'归入分类的地点还没有对应的工程地点');
  return target.id;
}
function typeFor(snapshot,code,use='place'){
  if(/^D\d+$/.test(code))throw Error(folderNotice);
  const type=visibleItem(snapshot,'types',code);
  if(!type)throw Error('点位分类不在本轮目录，请重新核对');
  if(type.builtin&&use==='edit')throw Error('自带分类的正文只读。请选本工程自建分类');
  if(use==='place'&&type.builtin&&type.selectable===false)throw Error('该代号是分类目录夹，请展开选择具体分类，或新建本工程分类');
  return type;
}
function categoryJob(n,snapshot,fields){
  const row=n.row;
  categoryFields(row,true);
  if([...triggerKeys,'词','会期','预热','场馆'].some(k=>Object.hasOwn(row,k)))throw Error('分类正文只写一篇无条件通用常驻');
  if(row.地区||row.适用地区)fields.regionId=region(snapshot,clean(row.地区||row.适用地区));
  if(n.existingType){
    const type=typeFor(snapshot,n.existingType,'edit');
    fields.typeId=type.id;
    fields.title||=type.name;
  }else{
    fields.typeName=clean(row.分类名称)||n.name;
    if(n.parent||/^C\d+$/.test(n.up)){
      const parent=n.parent?.job;
      fields.parentId=parent?pendingId(parent):typeFor(snapshot,n.up,'parent').id;
    }else if(/^D\d+$/.test(n.up))throw Error(folderNotice);
    else fields.layer=({'场馆与店铺':'IN','街区与户外':'EX',IN:'IN',EX:'EX'})[n.up];
  }
  if(n.places?.length)fields.placeIds=distinct(n.places.map(code=>placeFor(snapshot,code)));
}
function eventJob(n,snapshot,fields,slice){
  const r=n.row;
  const hasDays=Object.hasOwn(r,'预热天数')||Object.hasOwn(r,'预热');
  if(hasDays){
    if(slice)throw Error('请在活动主稿中设置预热天数');
    const days=Object.hasOwn(r,'预热天数')?r.预热天数:r.预热;
    if(!['string','number'].includes(typeof days)||!/^\d+$/.test(String(days).trim())||+days>15)
      throw Error('预热天数请填 0 至 15 的整数');
    if(Object.hasOwn(r,'预热天数')&&Object.hasOwn(r,'预热')&&String(r.预热)!==String(days))
      throw Error('请核对同一活动的预热天数');
    fields.leadDays=Number(days);
  }
  const schedule=text(r.会期),hasVenue=['场馆','举办地点','举办场馆'].some(k=>Object.hasOwn(r,k));
  if(schedule==='仅预热'||r.仅预热!==undefined)fields.leadOnly=schedule==='仅预热'||r.仅预热===true;
  if(r.会期!==undefined&&schedule!=='仅预热')fields.schedule=schedule;
  if(hasVenue)fields.venueId=n.hall?pendingId(n.hall.job):n.venue?placeFor(snapshot,n.venue,true):'';
  const mode=clean(r.取用方式);
  if(mode&&!['到期自动','场馆或激活词'].includes(mode))throw Error('请核对活动是到期自动带出，还是按场馆或激活词带出');
  if(r.到期自动===true||mode)fields.eventAccess=r.到期自动===true||mode==='到期自动'?'automatic':'linked';
  else if(!slice&&(!n.old||hasVenue||['词','关键词','激活词','场内词'].some(k=>Object.hasOwn(r,k))))
    fields.eventAccess=fields.venueId||fields.keywords?.length?'linked':'automatic';
}
function termJob(n,snapshot,plan){
  const {kind,row,old}=n,book=snapshot.book;
  if(!book)throw Error('本工程暂不支持派发通用词条');
  if(old&&n.name&&n.name!==old.title&&n.name!==old.sliceLabel)throw Error('原稿名称与代号不同，请核对');
  const context=plan.view;
  const baseId=n.action==='加切片'?(n.parent?pendingId(n.parent.job):n.base.id):old?.baseId;
  const base=baseId&&context.materials.terms.find(t=>t.id===baseId);
  if(baseId&&!base)throw Error('请核对所属词条的代号');
  const fields=old?plan.inherit({...old}):{kind,title:n.name,regionId:base?.regionId||'@any'};
  if(kind==='category')categoryJob(n,snapshot,fields);
  else{
    if(!old&&base)Object.assign(fields,{baseId,sliceLabel:n.name});
    if(!base&&!old)fields.regionId=region(snapshot,n.up);
    if(['词','关键词','激活词','场内词'].some(k=>Object.hasOwn(row,k)))fields.keywords=keywords(row);
    if(kind==='event')eventJob(n,snapshot,fields,!!base);
    else if(row.预热!==undefined||row.预热天数!==undefined||row.仅预热||row.会期||n.venue)
      throw Error('请只在活动主稿中设置会期、场馆和预热天数');
    const clock=projectClocks(context)(fields.regionId==='@any'?null:fields.regionId);
    Object.assign(fields,nativeConditions(triggerFields(row),clock,{term:true}));
  }
  const term=checkTerm(context,fields,book);
  return {op:kind,name:termTitle(term),term,parentLabel:line(termLocation(context,term)),
    conditionLabel:termSummary(context,term).conditionLabel,...(row.仅建分类===true?{typeOnly:true}:{})};
}

function checkLabels(row,snapshot){
  const marked=v=>typeof v==='string'&&/(?:\[\s*[PERCDTN]\d+\s*\]|【\s*[PERCDTN]\d+\s*】|［\s*[PERCDTN]\d+\s*］)/i.test(v);
  const invalid=v=>marked(v)||!!snapshot.codeBook?.get(cleanCode(v))||/^N\d+$/.test(cleanCode(v));
  if([row.名称,row.表面名,row.标题,row.分类名称].some(invalid))
    throw Error('请在名称中填写实际名字，代号只用于指明对象');
  if(['词','关键词','场内词','激活词'].some(k=>sequence(row[k]).some(invalid)))
    throw Error('请把场内词或激活词换成实际用词');
}
function wantedFields(row,target,level){
  if(row.栏目!=null){
    // HD-LEAD-EDIT-FIELDS · 仅在已建地点的改写栏内接收两个对应简称。
    const fields=distinct(sequence(row.栏目).map(value=>{
      const name=clean(value);
      return name==='介绍'?'一句话介绍':name==='正文'?'常驻正文':name;
    }));
    if(!fields.length||fields.some(k=>!['一句话介绍','常驻正文'].includes(k)))throw Error('请选择一句话介绍或常驻正文');
    return fields;
  }
  return editFields(target,level);
}
function placeTarget(n,snapshot,plan){
  if(n.parent){
    const p=n.parent.job,id=pendingId(p);
    const parts=[p.parentLabel,p.name].filter(Boolean);
    return {id,parts,path:line(parts),built:p,pieces:[],clock:projectClocks(plan.view)(id)};
  }
  if(n.kind==='editSlice'){
    const meta=snapshot.codeBook?.get(n.object);
    const target=snapshot.locations.find(t=>meta?.kind==='E'?t.id===meta.placeId:t.pieces?.some(s=>s.alias===n.object));
    const entry=target?.pieces.find(s=>meta?.kind==='E'?s.entry.id===meta.sliceId:s.alias===n.object)?.entry;
    if(!entry||n.checkPlace&&n.checkPlace!==target.alias)throw Error('原切片与所属地点需要核对');
    return {...target,entry};
  }
  const key=n.object||n.up;
  const board=snapshot.book?.p;
  const top=n.kind==='place'&&board?.boardName&&!board.existingBoard&&(!key||key===board.boardName);
  return snapshot.locations.find(t=>top?t.id==null:t.alias===key);
}
function placeJob(n,snapshot,plan){
  const {row,kind:op}=n,target=placeTarget(n,snapshot,plan);
  if(!target||target.contextOnly)throw Error('请核对所属地区或地点');
  if(op!=='place'&&!target.built)throw Error('要改的地点不在本工程里。自带地点只读，请先在本工程新建对应地点');
  const piece=isSlice({op}),entry=target.entry;
  const raw=triggerFields(row,!!entry);
  if(!piece&&(keywords(row).length||Object.keys(raw).some(k=>k!=='排除天气')||/切片/.test(n.type)))
    throw Error('请先确认要写地点还是专属切片');
  if(!entry&&clean(row.片号))throw Error('原切片与所属地点需要核对');
  const known=entry?.title||(op==='edit'?target.built.name:'');
  const name=n.name||known;
  if(known&&name!==known)throw Error('名称与要修改的对象不一致');
  if(!name)throw Error('还缺名称');
  const level=levels.get(clean(row.档次).replace(/档$/,''))||'regular';
  const parentId=op==='edit'?target.built.parentId||null:target.id;
  const parentLabel=op==='edit'?line(target.parts.slice(0,-1)):target.path;
  const job={op,name,parentId,parentLabel,targetId:op==='place'?'':target.id,sliceId:entry?.id||'',
    kind:op==='place'?n.type:'',level:piece?'regular':level,keywords:[],conditions:{}};
  if(op==='edit')job.wanted=wantedFields(row,target.built,level);
  if(n.category){
    const parent=n.category.job;
    Object.assign(job,{kind:parent.term.typeName||parent.name,typeId:parent.term.typeId||pendingId(parent),typeMode:'manual'});
  }else if(/^[CD]\d+$/.test(job.kind)){
    const type=typeFor(snapshot,job.kind);
    Object.assign(job,{kind:type.name,typeId:type.id,typeMode:'manual'});
  }else if(/^[PERTN][1-9]\d*$/.test(job.kind)||/[\[【［]\s*[PERCDTN]\d+\s*[\]】］]/i.test(job.kind))
    throw Error('点位分类请单独填分类的 C 号，或填写实际分类名');
  if(piece){
    job.keywords=entry&&row.词===undefined?values(entry.activationKeywords):keywords(row);
    job.conditions={...activeConditions(entry?.conditions),...nativeConditions(raw,target.clock)};
    if(!entry&&!job.keywords.length&&!Object.keys(job.conditions).length)
      throw Error('还需确认场内词或适用条件');
    if(Object.keys(job.conditions).length)
      job.conditionLabel=exclusiveEntryConditionText({conditions:job.conditions},{calendarSpec:target.clock.active.calendarSpec});
  }
  return job;
}
function readJob(node,snapshot,plan){
  const {row}=node;
  checkLabels(row,snapshot);
  const job=termRole(node.kind)?termJob(node,snapshot,plan):placeJob(node,snapshot,plan);
  const brief=job.typeOnly?'':text(row.要点||row.写作要点||row.本项要求);
  return {...job,brief,basis:text(row.依据),lengthBrief:job.typeOnly?'':text(row.篇幅),refs:jobReferences(row,snapshot)};
}
export function parseLead(raw,snapshot){
  const o=decodeReply(raw);
  if(!o||typeof o!=='object'||Array.isArray(o)){
    if(!/^\s*(?:\x60{3}|[{｛\[［])/.test(raw))return {text:raw.trim(),jobs:[]};
    throw Error('收到统筹回复，没能读出格式。原清单未变，可在「资料速览 → 转交记录」查看这次回复。');
  }
  if(Object.hasOwn(o,'查询'))return {text:'',jobs:[],queries:o.查询};
  const rows=values(o.本轮工作),check=checkJobCitations(snapshot,rows);
  const nodes=actionRows(rows,snapshot,(node,context,plan)=>{
    const job=readJob(node,context,plan);
    check(o.工作要求,job.basis,job.brief,job.lengthBrief);
    return job;
  });
  const named=namedFields(snapshot,nodes.map(n=>n.job||{...n.row,id:n.id,tempCode:n.tempCode}));
  const jobs=[],issues=[],pending=text(o.待定).split(/\r?\n/).map(clean).filter(Boolean);
  const shared={},decisionMentions={},instruction=named(o.工作要求,shared,'request');
  let decision='';
  try{check(o.定案);decision=named(o.定案,decisionMentions,'text');}
  catch(e){issues.push('定案 · '+e.message);}
  for(const [i,n] of nodes.entries()){
    const job=n.job;
    if(!job){
      issues.push((n.name||clean(n.row.名称||n.row.表面名||n.row.标题)||'第 '+(i+1)+' 项')+' · '+n.error);
      continue;
    }
    const mentions={...shared};
    for(const key of ['basis','brief','lengthBrief'])job[key]=named(job[key],mentions,key);
    if(Object.keys(mentions).length)job.refMentions=mentions;
    jobs.push(job);
  }
  // 程序给出的编号示范须保留原样，只转写山雀交回的文字。
  const open=[named(pending,decisionMentions,'open'),...issues].filter(Boolean).join('\n');
  if(decisionMentions.open)decisionMentions.open.text=open;
  const reply={text:answerText(o.答复),decision,open,pendingCount:pending.length+issues.length,jobs,
    ...(Object.keys(decisionMentions).length?{decisionMentions}:{}),instruction};
  if(!reply.text&&!reply.decision&&!reply.open&&!jobs.length)throw Error('没有读到答复，请让统筹直接回答当前问题。');
  if(!reply.text&&(reply.decision||jobs.length||reply.open))reply.text=reply.decision||(jobs.length?'有一份工作建议等你核对。':'还有待确认的项目。');
  return reply;
}
// HD-LEAD-LOOKUP · 同一次提问只换卷宗和最新查阅摘要，沿用首封预设、作者原话与当轮编号。
async function firstLetter({env,p,current,question,config=promptFor('lead'),limit,signal}){
  await prepareLeadCatalog(env,p);
  signal?.throwIfAborted();
  limit=searchLimit(limit);
  const snapshot=leadData(env,p,current,question,undefined,createCodeBook(),limit);
  const setup=discussionSetup([{role:'system'},...snapshot.data.讨论记录,{role:'user'}],config.setup);
  return {snapshot,config:{...config,setup},limit};
}
export async function leadPreview(options){
  const {snapshot,config,limit}=await firstLetter(options);
  return {messages:leadMessages(snapshot,options.question,config),limit:lookupState(snapshot).allowLookup?limit:0};
}

export async function consult(options){
  const {env,p,current,question,ask,onStage,onReply,onRead,signal}=options;
  onStage?.('正在整理本次资料');
  const first=await firstLetter(options);
  const {config,limit}=first;
  let snapshot=first.snapshot;
  const readings=[];
  for(let round=0;round<=limit;round++){
    const {allowLookup}=lookupState(snapshot);
    const step={kind:allowLookup?'open':'final',round,limit};
    onStage?.(round?'山雀正在核对新资料':'山雀正在读来信');
    signal?.throwIfAborted();
    const raw=await ask(leadMessages(snapshot,question,config),round,step);
    signal?.throwIfAborted();
    let reply;
    try{reply=parseLead(raw,snapshot);}
    catch(e){await onReply?.(null,raw,step);throw e;}
    await onReply?.(reply,raw,step);
    signal?.throwIfAborted();
    if(reply.queries&&!allowLookup)throw Error('查阅已经结束，统筹未交正式答复。查询和原始回复已记录。');
    if(!reply.queries){
      const displayText=answerForDisplay(reply,snapshot),usedSources=answerSources(reply,snapshot.sources,snapshot.locations);
      return {...reply,...(displayText!==reply.text?{displayText}:{}),...(usedSources?{usedSources}:{}),...snapshot.codeBook.snapshot(),readings,
        read:snapshot.sources.map(r=>r.id),titles:snapshot.sources.map(r=>r.title+(r.book?'　·　'+r.book:''))};
    }
    let changed=false,expansion=snapshot.expansion,rows=[];
    if(queryCount(reply.queries)){
      onStage?.('查阅目录 '+(round+1)+'/'+limit);
      const result=runLookup(snapshot,reply.queries);
      ({rows,changed,expansion}=result);
      readings.push(...rows);
      await onRead?.(rows,step);
      signal?.throwIfAborted();
    }
    const more=changed&&round+1<limit;
    snapshot=leadData(env,p,current,question,expansion,snapshot.codeBook,limit);
    snapshot.lookupResult=rows.map(row=>lookupLine(row)+(more&&row.hint?row.hint:'')).join('\n');
    snapshot.lookup.lookupRound=round+1;
    if(!changed)snapshot.lookup.canLookup=false;
  }
}
