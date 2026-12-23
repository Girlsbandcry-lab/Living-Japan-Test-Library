// HD-WORKSHOP-LEAD · 讨论、工作建议和生效的拍板各自记录。
import {decodeReply,answerText,savedAnswer} from './lead-reply.mjs';
import {pathOf,referenceCard,todo,authorRequest,priorityText,visibleScope,sharedDiscussion,opLabels,isSlice,categoryName} from './ledger.mjs';
import {sitesOf,directoryRows} from './sites.mjs';
import {supportsTerms,projectMaterials,checkTerm,archivedCategory,categoryFields} from './materials.mjs';
import {termPlan,termNames,termRole,termLocation,termTitle,termSummary,eventReading,termCalendar,isTerm} from './term-work.mjs';
import {projectClocks} from './calendars.mjs';
import {materialText} from './preset-variables.mjs';
import {buildMessages,promptFor,block,indent} from './prompts.mjs';
import {assemble,discussionSetup} from './envelope.mjs';
import {activeConditions,calendarWeekChoices,validateConditions} from '../../src/material-conditions.js';
import {weatherCalendar,calendarWeatherLabels,builtinWeather} from '../../src/gregorian-preset.js';
import {calendarSeasons} from '../../src/calendar-seasons.js';
import {exclusiveEntryConditionText} from '../../src/place-exclusive-entries.js';

const clean=v=>typeof v==='string'?v.trim():'';
const values=v=>Array.isArray(v)?v:[];
const line=path=>path.join(' / ');
const distinct=rows=>[...new Set(rows)];
const text=v=>Array.isArray(v)?v.map(clean).filter(Boolean).join('\n'):clean(v);
const parentOf=(env,r)=>r.parentId||env.parentOf(r);
export const selectedSources=p=>p.refs.filter(r=>r.selected);
const labelFor=(env,p,id)=>line(pathOf(env,p,id));
const pieces=row=>values(row?.exclusiveEntries).filter(s=>s.id&&!s.withdrawn&&!s.stateOnly);
export function siteSummary(env,p){
  if(p.boardName)return [{位置:'默认位置',直接上级:labelFor(env,p,p.parent),附近地标:'未选'}];
  const describe=id=>id?labelFor(env,p,id):'未选';
  return sitesOf(p).map(({parent,anchor},i)=>({位置:i?'位置 '+(i+1):'默认位置',直接上级:describe(parent),附近地标:describe(anchor)}));
}

// HD-STUDIO-ROUND-CODES · 每轮按当前工程取号。讨论和工作单仍以实际对象编号互认。
function aliasTable(p,rows){
  return {
    places:[],
    sources:selectedSources(p).map(r=>r.id),
    types:values(p.materials?.types).map(t=>t.id),
    terms:values(p.materials?.terms).map(t=>t.id),
    slices:rows.flatMap(r=>pieces(r).map(s=>s.id))
  };
}
const numbered=(ids,letter)=>new Map(ids.map((id,i)=>[id,letter+(i+1)]));
const sourceOf=(r,alias,scope)=>({id:r.id,alias,title:r.title,text:r.text,book:r.origin?.book,uid:r.origin?.uid,scope,
  ...referenceCard(r.origin),
  modified:r.origin?.sourceText!==undefined&&(r.origin.sourceText!==r.text||r.origin.sourceTitle!==r.title)});

// HD-STUDIO-PROSE-CODES · 五个文字栏和旧讨论共用。仅在有指代依据时认号，不改设施编号和专名。
const realPrefix=/(?:地下|地上|负|第|国道|省道|县道|都道|维生素|停车场|车库|车位|航站楼|候机楼|展区|出入口|出口|入口|站台|月台|分级|等级|线路|型号|编号)[ \t]*$/u;
const realSuffix=/^[ \t]*(?:[-.+－—]|[a-zA-Z]|层|楼|栋|座|号|区|馆|室|厅|口|出口|入口|出入口|航站楼|候机楼|站台|月台|车库|停车场|车位|展厅|展区|看台|通道|连廊|线|路|大道|国道|省道|分级|级|禁)/u;
const referenceBefore=/(?:挂在|挂到|挂入|挂靠|归入|归到|位于|所属|上级|目标|原稿|片号|参考|资料|依据|沿用|保留|核对|引用|查阅|补写|修改|选用|取用|绑定|代号|分类|地点|词条|切片|照|按|参见|详见|(?:^|[，。；、：\s（(])见|以|对照|根据|来自|使用|查)[：:为是用]?[ \t]*$/u;
const referenceAfter=/^[ \t]*(?:下(?:[，。,.、\s]|$|面|辖)|分类|词条|切片|作为|的(?:下辖|下级|资料|内容|常驻|切片|正文|要求|原稿)|所辖)/u;
const groupsByLetter=new Map(Array.from('PERCT',letter=>{
  const gap='(?:[ \\t]*[/／、和与及至-][ \\t]*|[ \\t]+)',token=letter+'[1-9]\\d*';
  return [letter,[new RegExp('(?:\\b'+token+gap+')+$'),new RegExp('^(?:'+gap+token+'\\b)+')]];
}));
function* proseCodes(source,labels,nameFor){
  const protectedNames=labels.filter(v=>/\b[PERCT][1-9]\d*\b/.test(v));
  const tokens=/（([PERCT][1-9]\d*)）|\(([PERCT][1-9]\d*)\)|\b([PERCT][1-9]\d*)\b(?:[（(]([^()（）\n]+)[）)])?/g;
  for(const match of source.matchAll(tokens)){
    const [tag,wide,half,bare,label]=match,code=wide||half||bare,at=match.index;
    const pos=at+tag.indexOf(code);
    if(protectedNames.some(s=>s.includes(code)&&source.startsWith(s,pos-s.indexOf(code))))continue;
    const left=source.slice(0,at),right=source.slice(at+tag.length);
    const name=nameFor(code);
    const adjacent=name&&(left.trimEnd().endsWith(name)||right.trimStart().startsWith(name));
    if(label&&name!==label)continue;
    if(!label&&(bare||!adjacent)){
      // 将「地下 P1 / P2」「T1、T2 航站楼」作为一组看前后文。
      const [previous,next]=groupsByLetter.get(code[0]);
      const before=left.replace(previous,''),after=right.replace(next,'');
      const list=/(?:^|\n)[ \t]*(?:[PERCT][1-9]\d*[ \t]+)*$/.test(before)
        &&/^(?:[ \t]+[PERCT][1-9]\d*)*[ \t]*(?:$|\n|[，。；,;])/.test(after);
      if(!list&&(realPrefix.test(before)||realSuffix.test(after)||/^R(?:15|16|18|21)$/.test(code)&&/^[ \t]*内容/.test(after)))continue;
      if(bare&&!list&&!adjacent&&!referenceBefore.test(before)&&!referenceAfter.test(after))continue;
    }
    yield {code,tag,at,name,adjacent};
  }
}
function mentionedCodes(source,labels,nameFor){
  return distinct(Array.from(proseCodes(source,labels,nameFor),m=>m.code));
}

function historyMessages(p,sources,locations,question,book){
  const pending=new Map();
  for(const j of todo(p))if(j.adviceId){
    if(!pending.has(j.adviceId))pending.set(j.adviceId,new Set());
    pending.get(j.adviceId).add(j.adviceIndex);
  }
  const currentById={
    R:new Map(sources.map(r=>[r.id,[r.alias,r.title]])),
    P:new Map(locations.map(r=>[r.id,[r.alias,r.path]])),
    E:new Map(locations.flatMap(r=>r.pieces.map(s=>[s.entry.id,[s.alias,s.entry.title]]))),
    C:new Map((book?.types||[]).map(r=>[r.id,[r.alias,r.name]])),
    T:new Map((book?.terms||[]).map(r=>[r.id,[r.alias,r.title]]))
  };
  const names=roundNames({sources,locations,book}),labels=[...names.values()];
  const rows=[],ref=id=>sources.find(r=>r.id===id),place=id=>locations.find(r=>r.id===id);
  const decisions=new Map(p.notes.filter(n=>n.status==='decision').map(n=>[n.id,n]));
  const discussion=sharedDiscussion(p),current=clean(question);
  const suppressed=new Set(),questions=new Map();
  for(const a of discussion){
    if(a.status!=='lead')continue;
    const q=discussion.find(n=>n.status==='question'&&(a.questionId?a.questionId===n.id:a.receipt&&a.receipt===n.receipt));
    if(q)questions.set(a,q.text);
    if(a.confirmed||current&&q&&clean(q.text)===current){
      suppressed.add(a);
      if(q)suppressed.add(q);
    }
  }
  for(const n of discussion){
    if(n.status==='memo'){rows.push({role:'system',label:'作者手记 · 供讨论',content:n.text});continue;}
    if(n.status==='question'){
      rows.push(suppressed.has(n)?{role:'system',label:'旧问备查',content:block('旧问备查',n.text)}:
        {role:'user',label:'此前提问',content:n.text});
      continue;
    }
    // HD-STUDIO-REVIEWED · 已核对的回复保留原记录；提问时只取作者保留的待定，空串表示已清空。
    const decision=decisions.get(n.confirmed);
    const open=n.confirmed?(decision?decision.open??n.open:''):n.open;
    // 同一句重问时不把原回答再当范文。历史、待定和具体建议仍在，换个问题可照旧回看。
    const answer=suppressed.has(n)?'':savedAnswer(n,p.outgoing);
    if(answer)rows.push({role:'assistant',label:'统筹答复',content:answer});
    const parts=[];
    if(n.decision&&!n.confirmed)parts.push('尚未拍板的总结\n'+indent(n.decision));
    if(open)parts.push((decision&&Object.hasOwn(decision,'open')?'作者保留的待定':'当时待定')+'\n'+indent(open));
    if(n.instruction&&!n.confirmed&&!n.queued&&values(n.jobs).some((_,i)=>!n.added?.includes(i)))parts.push('未采用项目当时建议的共同写法\n'+indent(n.instruction));
    const prose=[questions.get(n),answer,...parts,...values(n.jobs).flatMap(j=>[j.brief,j.basis,j.kind])].join('\n');
    for(const [i,j] of values(n.jobs).entries()){
      if(pending.get(n.id)?.has(i))continue;
      const where=!isTerm(j)&&place(j.targetId||j.parentId);
      const status=n.queued||n.added?.includes(i)?'曾加入工作单':'仅建议';
      const info=[status,termNames[j.op]||opLabels[j.op]||'旧单未区分地点和片',j.name,
        where?where.alias+' '+where.path:j.parentLabel,
        j.op!=='category'&&j.keywords?.length?'场内词 '+j.keywords.join('、'):'',j.conditionLabel,j.kind].filter(Boolean);
      const refs=values(j.refs).map(id=>ref(id)?.alias).filter(Boolean);
      const details=[j.basis&&'依据  '+j.basis,j.brief&&'要点  '+j.brief,j.lengthBrief&&'篇幅  '+j.lengthBrief,
        refs.length?'本轮仍选用的参考  '+refs.join('、'):''].filter(Boolean);
      parts.push(info.join('  ')+(details.length?'\n'+indent(details.join('\n')):''));
    }
    const priorId=code=>n.aliases?n.aliases[code]:code[0]==='R'?n.read?.[Number(code.slice(1))-1]:undefined;
    const priorName=code=>{
      const id=priorId(code);
      const title=code[0]==='R'&&n.titles?.[n.read?.indexOf(id)];
      return title?title.split('　·　')[0]:names.get(currentById[code[0]].get(id)?.[0]);
    };
    for(const code of mentionedCodes(prose,[...labels,...values(n.jobs).map(j=>j.name)],priorName)){
      const id=priorId(code);
      if(id===undefined)continue;
      const now=currentById[code[0]].get(id);
      if(!now||now[0]!==code)parts.push('当时的 '+code+'  '+(now?'本轮为 '+now.join(' '):'本轮未选或无对照，不要套用同号资料'));
    }
    const label=n.confirmed?(decision?'已核对的记录':'已撤回的拍板'):'统筹当时的建议';
    if(parts.length||n.confirmed)rows.push({role:'system',label,content:block('讨论记录',
      [label+(n.jobs?.length?' · 旧清单只供指代':''),...parts].join('\n'))});
  }
  return rows;
}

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
    const ids=[...names.get(name)],before=question.slice(0,at),after=question.slice(at+name.length);
    const upper=/(?:上级|所属(?:地区|地点)?)(?:为|是|选|设为|改成|改为|：|:)?[「『“\s]*$/.test(before)||
      /^[」』”\s]*(?:的?下辖|下面|作为(?:直接上级|上级|所属地点))/.test(after);
    if(upper)parents.push(...ids);
    if(!paths.some(t=>t.查询===name))paths.push({查询:name,地点:ids.map(id=>({id,路径:labelFor(env,p,id),下辖:[]}))});
    at+=name.length-1;
  }
  return {paths,parents};
}

function calendarLines(clock,book){
  const spec=clock.active.calendarSpec,sky=weatherCalendar(clock.active);
  const names=rows=>rows?.map(r=>r.name).join('、');
  const items=[['季节',names(calendarSeasons(spec))],['作品时段',names(spec?.customPeriods)],
    ['循环日',spec?.weekNames?.join('、')],['天气',[...calendarWeatherLabels(sky).values()].join('、')]];
  return [book?termCalendar(clock,true):clock.clock,...items.filter(([,value])=>value).map(([label,value])=>'  '+label+'  '+value)].join('\n');
}
function sliceLines(s,clock,full){
  const {entry,alias}=s;
  const extras=[entry.enabled===false?'已停用':'',entry.activationKeywords?.length?'场内词 '+entry.activationKeywords.join('、'):''];
  if(Object.keys(activeConditions(entry.conditions)||{}).length)
    extras.push(exclusiveEntryConditionText({conditions:entry.conditions},{calendarSpec:clock.active.calendarSpec}));
  return ['片名  '+entry.title,'派单代号  '+alias,...extras].filter(Boolean).join('  ')+(full&&entry.body?'\n'+indent(entry.body):'');
}
function branchLines(row,full=false){
  const lines=[];
  if(!row.built)return lines;
  lines.push('点位分类  '+row.kind);
  lines.push('一句话介绍  '+(row.built.summary||'未写'));
  lines.push('常驻正文'+(!row.built.body?'  未写':full?'\n'+indent(row.built.body):'  已有，可查目录展开'));
  lines.push('专属切片  '+row.pieces.length+' 条');
  for(const s of row.pieces)lines.push(indent(sliceLines(s,row.clock,full)));
  return lines;
}
// 已在工程中的地点按真实归属缩进，重名的不同对象保留各自代号。
function treeLines(rows){
  const root={children:new Map()},nodes=new Map();
  const byId=new Map(rows.map(r=>[r.id,r]));
  function add(row){
    if(nodes.has(row.id))return nodes.get(row.id);
    let parent=root;
    if(row.built?.parentId&&byId.has(row.built.parentId))parent=add(byId.get(row.built.parentId));
    else if(row.built&&!row.built.parentId&&byId.has(null))parent=add(byId.get(null));
    else for(const name of row.parts.slice(0,-1)){
      if(!parent.children.has(name))parent.children.set(name,{name,children:new Map()});
      parent=parent.children.get(name);
    }
    const name=row.parts.at(-1),key=row.built||parent.children.get(name)?.row?row.id:name;
    const node=parent.children.get(key)||{name,children:new Map()};
    node.row=row;parent.children.set(key,node);nodes.set(row.id,node);
    return node;
  }
  rows.forEach(add);
  function render(node){
    const {name,row}=node;
    const title=row?[row.alias,name,row.built?'工程已建':row.id?'地图原有 · 只作归属':'板块顶层',row.calendar].join('  '):name;
    const detail=row?branchLines(row,row.full):[];
    return [title,...detail.map(t=>indent(t)),...[...node.children.values()].map(n=>indent(render(n)))].join('\n');
  }
  return [...root.children.values()].map(render).join('\n');
}
function lookupLines(results,locations,expand=false){
  return results.map(group=>{
    const rows=group.地点.map(t=>{
      const match=locations.find(r=>r.id===t.id);
      const name=[match?.alias,t.路径,expand&&match?.clock.clock,t.下辖.length?'下辖  '+t.下辖.join('、'):''].filter(Boolean).join('  ');
      return expand&&match?.built&&!match.full?name+'\n'+indent(branchLines(match,true).join('\n')):name;
    });
    if(group.点位分类候选?.length)rows.push('分类候选  '+group.点位分类候选.join('、'));
    if(group.词条?.length)rows.push(group.词条.join('\n'));
    return group.查询+'\n'+indent(rows.join('\n')||'未找到');
  }).join('\n');
}
// HD-TERM-DIRECTORY · 工程自有分类、词条和每片按编号回指。只展开问题点到或已主动查过的正文。
function termDirectory(p,aliases,locations,question,lookups){
  if(!supportsTerms(p))return null;
  const source=projectMaterials(p),c=numbered(aliases.types,'C'),t=numbered(aliases.terms,'T');
  const types=source.types.map(row=>({...row,alias:c.get(row.id)}));
  const terms=source.terms.filter(row=>!archivedCategory(row)).map(row=>({...row,alias:t.get(row.id)}));
  const regions=source.regions.map(row=>({...row,location:locations.find(x=>(x.id||'@any')===row.id)}));
  const matches=title=>title&&(question.includes(title)||lookups.some(row=>title.includes(row.查询)));
  const areaNames=regions.filter(r=>r.id!=='@any'&&r.location).map(r=>r.location.alias+' '+line(r.path));
  const kindInfo=r=>[r.alias,r.layer==='EX'?'街区与户外':'场馆与店铺',line(r.pathNames),
    terms.some(v=>v.typeId===r.id&&!v.baseId)?'已写常驻':'仅分类'].join('  ');
  const mentioned=new Set(),labels=[...types.map(t=>t.name),...terms.map(t=>t.title),...locations.map(r=>r.parts.at(-1))];
  for(const n of sharedDiscussion(p))if(n.aliases){
    const priorName=code=>source.typeById.get(n.aliases[code])?.name;
    for(const code of mentionedCodes(n.text||'',[...labels,...values(n.jobs).map(j=>j.name)],priorName)){
      if(code[0]==='C')mentioned.add(n.aliases[code]);
    }
  }
  const typeList=types.filter(r=>matches(r.name)||/列出.*分类|所有分类|分类目录/.test(question)||
    mentioned.has(r.id)||terms.some(v=>v.typeId===r.id));
  const shown=new Set(typeList.map(t=>t.alias));
  const includeLookup=results=>{
    for(const row of results)for(const choice of row.点位分类候选||[])shown.add(choice.split(' ')[0]);
  };
  includeLookup(lookups);
  const termInfo=(r,full)=>{
    const scope=r.regionId==='@any'?'不限地区':regions.find(a=>a.id===r.regionId)?.location?.alias;
    const venue=r.venueId&&locations.find(a=>a.id===r.venueId);
    const label=[r.alias,termNames[r.kind],r.title,r.baseId&&'所属词条 '+t.get(r.baseId),r.kind==='category'&&c.get(r.typeId),scope,venue&&'会场 '+venue.alias,
      r.schedule,r.leadOnly?'仅预热':r.schedule&&(+r.leadDays>0?'预热 '+r.leadDays+' 天':'不预热'),
      r.kind==='event'&&eventReading(r),r.kind!=='category'&&r.keywords?.length&&'激活词 '+r.keywords.join('、'),
      (r.startTime||r.endTime)&&[r.startTime,r.endTime].join(' 至 '),r.weatherTypes?.length&&
      r.weatherTypes.map(k=>source.weatherFor(r.regionId).find(v=>v.id===k)?.name||'需核对').join('、')].filter(Boolean).join('  ');
    return full&&r.body?label+'\n'+indent(r.body):label;
  };
  const lines=['适用地区  不限地区（当前板块默认历法）'+(areaNames.length?'、'+areaNames.join('、'):''),
    '点位分类 '+types.length+' 项。按需查名称，未列出不等于不存在。',...typeList.map(r=>indent(kindInfo(r))),
    '已收词条及切片 '+terms.length+' 项',...terms.map(r=>indent(termInfo(r,matches(r.title))))];
  return {p,types,terms,regions,shown,includeLookup,lines:lines.join('\n'),kindInfo,termInfo};
}
// HD-CURRENT-ORDER · 讨论以已核对的工作单为准，保留原回复供追溯。
function pendingWork(env,p){
  const orders=new Map();
  return todo(p).map(j=>{
    const request=authorRequest(j.request??p.instruction);
    const key=JSON.stringify([j.orderId,request]);
    const first=!orders.has(key);
    if(first)orders.set(key,orders.size+1);
    const line=['第'+orders.get(key)+'单',j.held?'暂不派':'待完成',termNames[j.op]||opLabels[j.op||'place'],
      isTerm(j)?j.parentLabel:labelFor(env,p,j.parentId),j.name].filter(Boolean).join('  ');
    const details=[first&&request&&'本单工作要求  '+request,j.basis&&'依据  '+j.basis,
      j.brief&&'本项要点  '+j.brief,j.lengthBrief&&'篇幅  '+j.lengthBrief,priorityText(j,request)].filter(Boolean);
    return line+(details.length?'\n'+indent(details.join('\n')):'');
  });
}
export function leadData(env,p,current,question=''){
  const built=env.current(p),area=directoryRows(env,p),clocks=projectClocks(p);
  const aliases=aliasTable(p,built);
  const refs=numbered(aliases.sources,'R'),entries=numbered(aliases.slices,'E');
  const {paths,parents}=mentionedPlaces(env,p,question,[...area,...built]);
  const lookups=currentLookups(env,p,aliases);
  const previous=sharedDiscussion(p).findLast(n=>n.status==='lead');
  const focus=new Set([current,...paths.flatMap(t=>t.地点.map(r=>r.id)),...values(previous?.jobs).map(j=>j.targetId||j.parentId)]);
  const looked=lookups.flatMap(t=>t.地点.map(r=>r.id));
  const ids=distinct([...(p.boardName?[null]:[]),...sitesOf(p).map(s=>s.parent),...built.map(r=>r.id),
    ...todo(p).map(j=>j.parentId),...parents,...looked].filter(id=>id||p.boardName&&id===null));
  const calendars=new Map(),locations=[],project=new Map(built.map(r=>[r.id,r]));
  function addLocation(id){
    const parts=pathOf(env,p,id);
    if(!parts.length)return;
    const alias='P'+aliases.places.push(id);
    const row=project.get(id),clock=clocks(id);
    if(!calendars.has(clock.id))calendars.set(clock.id,{title:'历法 '+(calendars.size+1),clock});
    const calendar=calendars.get(clock.id).title;
    const list=pieces(row).map(entry=>({entry,alias:entries.get(entry.id)}));
    const full=built.length===1||focus.has(id)||looked.includes(id)||list.some(s=>question.includes(s.entry.title));
    const kind=row?categoryName(env,p,row):'';
    const location={id,alias,path:line(parts),parts,built:row,clock,calendar,kind,pieces:list,full};
    locations.push(location);
    return location;
  }
  ids.forEach(addLocation);
  if(!calendars.size)calendars.set('board',{title:'板块历法',clock:clocks(null)});
  const sources=selectedSources(p).map(r=>sourceOf(r,refs.get(r.id),visibleScope(env,p,r.scope)));
  const book=termDirectory(p,aliases,locations,question,lookups);
  const data={
    工程:p.title,创作意向:p.goal||'',增补:!!p.amends,板块:p.amends?(p.boardName||'日本'):p.existingBoard?p.boardName+'（已有板块）':p.boardName?p.boardName+'（独立架空板块，顶层可直接建地点）':'日本（原有地区资料）',
    位置:siteSummary(env,p),默认直接上级:locations.find(x=>x.id===(p.parent||null))?.alias||'未选',
    正在查看的地点:current&&(project.has(current)||env.basePlace(current))?labelFor(env,p,current):'',
    有效决定:p.notes.filter(n=>n.status==='decision').map(n=>({适用:visibleScope(env,p,n.scope),决定:n.text})),
    讨论记录:historyMessages(p,sources,locations,question,book),查过的目录:lookups,
    工作单:pendingWork(env,p)
  };
  const areas=area.filter(r=>env.districtById?.has(r.id)).map(r=>labelFor(env,p,r.id));
  return {data,locations,sources,paths,calendars,addLocation,areas,book,aliases,canLookup:!!(area.length||built.length||book?.types.length||book?.terms.length)};
}
function replyStyle(setup){
  return (setup?.tone?'答复按本轮〈说话人格〉表达。':'')+'答复用一对 <content> 与 </content> 包裹。作者本轮原话优先，待做工作以当前工作单为准，旧建议仅供追溯。';
}
function leadFinish(canLookup,canAssign,setup,book){
  if(book&&canAssign)return [
    '先看〈作者本次原话〉。已明确交办就按原顺序逐项填单，工作单待核对，尚未派发。只讨论就直接答复。',
    '地点看归属与 P 号。分类、环境、活动各用〈词条分工〉里的一个操作。已有资料直接使用。需要核实已建内容或匹配分类时，合并名称补查一次。',
    replyStyle(setup),'核对目标与字段。只有需要交给制作台的操作才按〈交回格式〉另附操作块。'
  ].join('\n');
  const check=canLookup?'只在所需资料缺失且位于〈可查范围〉时，合并查询词交一次查询，到此暂停。':'没有地点可补查。点位分类按需查一次。';
  return [check,'讨论时回答作者本次提问。'+
    (canAssign?'只有明确交办才按〈明确交办时〉列出本轮工作。':'本轮不列工作单。'),
    replyStyle(setup),'按〈交回格式〉交付，答复之外的操作与查询各用专用标签。'].join('\n');
}
export function leadMessages(snapshot,question,config=promptFor('lead'),unwrapped=false){
  const {data:d,locations,sources,paths,calendars,canLookup=true,areas=[],book}=snapshot;
  const canAssign=d.增补?locations.some(r=>r.built):canLookup||!!locations.length;
  const codes=[(canLookup||locations.length)&&'P 对应地区、地点或板块顶层',locations.some(r=>r.pieces?.length)&&'E 对应已有专属切片',sources.length&&'R 对应参考资料',book?.types.length&&'C 对应工程分类',book?.terms.length&&'T 对应本条或其中一片'].filter(Boolean);
  const keys=codes.length?'派单代号  '+codes.join('，')+'。仅使用本轮实际列出或补查返回的代号，旧讨论的号不沿用。总结、待定、工作要求、依据、写作要点都写实际名称。':'';
  const covered=[areas.length&&areas.join('、')+'的地图目录',locations.some(r=>r.built)&&'本工程已建地点'].filter(Boolean).join('和');
  const range=[canLookup?'地点限于'+(covered||'当前工程目录')+'。':
    '本轮没有可查的地区或已建地点。'+(d.增补?'':canAssign?'在板块顶层建地点时，目标直接用板块顶层的 P 号。':'地图位置尚未核实，可在「工程设置」选所属地区。'),
    (book?'工程分类和词条':'点位分类')+'可以按名称查。范围外只说明未核实，不断言地点不存在。'].join('\n');
  const siting=d.位置.map((s,i)=>s.位置+'  所属地区或地点  '+(!i&&d.默认直接上级!=='未选'?d.默认直接上级+'  ':'')+s.直接上级+
    (s.附近地标==='未选'?'':'\n  附近地标 · 仅供定位  '+s.附近地标));
  const clocks=[...calendars.values()].map(c=>c.title+'  '+calendarLines(c.clock,book));
  const consulted=[d.正在查看的地点&&'正在浏览  '+d.正在查看的地点,
    d.查过的目录.length?'已查目录\n'+indent(lookupLines(d.查过的目录,locations)):'',
    paths.length?'问题提及的地点\n'+indent(lookupLines(paths,locations)):''].filter(Boolean);
  const built=locations.filter(r=>r.built);
  const totals='工程已建地点 '+built.length+' 处，专属切片 '+built.reduce((sum,r)=>sum+r.pieces.length,0)+' 条';
  const directory=[consulted.length?block('查阅记录',consulted.join('\n')):'',
    d.工作单.length?block('待做工作',d.工作单.join('\n')):'',
    block('选址',siting.join('\n')),block('当前历法',clocks.join('\n')),
    block('当前归属与已建内容',[totals,treeLines(locations)].filter(Boolean).join('\n')),book&&block('工程词条目录',book.lines)];
  return buildMessages('lead',{
    工程:d.工程+'  ·  '+d.板块+(d.增补?'\n本工程为原作增补。只能补写工程内已有地点、添加或修改其专属切片。新地点、整部作品的历法和通用词条仅讨论，不排入工作单。':'')+(d.创作意向?'\n创作意向\n'+indent(materialText(d.创作意向)):''),
    参考资料:sources,
    目录:directory.filter(Boolean).join('\n\n'),
    拍板:d.有效决定.length?d.有效决定.map(r=>r.适用+'\n'+indent(r.决定)).join('\n'):'',
    讨论:d.讨论记录.map(row=>row.label==='作者手记 · 供讨论'?{...row,content:block('作者手记',materialText(row.content))}:row),本次提问:question
  },config,{finish:leadFinish(canLookup,canAssign,config.setup,book),unwrapped,canAssign,range,keys,withTerms:!!book});
}
// HD-STUDIO-LOOKUP · 仅移除明确的查询类型。地点自身的括号和拆词保留。
export function keyword(value){
  const plain=typeof value==='string'?value:value?.关键词;
  const q=clean(plain).replace(/^(?:点位分类|地点分类|分类|分类正文|环境词条|活动词条|词条|地点名称|地点|所属地区|所属地点|直接上级|下辖|上级)\s*[:：]\s*/,'')
    .replace(/\s*[（(]\s*(?:点位分类|地点分类|分类|分类正文|环境词条|活动词条|词条|地点名称|地点|所属地区|所属地点|直接上级|下辖|上级)\s*[)）]\s*$/,'').trim();
  return /^(?:「.*」|“.*”|『.*』|".*")$/.test(q)?q.slice(1,-1).trim():q;
}
export function currentLookups(env,p,aliases){
  return lookupLocal(env,p,(p.lookups||[]).map(x=>x.result.查询),(p.lookups||[]).map(x=>x.result),aliases);
}
export function lookupLocal(env,p,queries,previous=[],round){
  if(!queries.length)return [];
  const all=new Map([...directoryRows(env,p),...env.current(p)].map(x=>[x.id,x]));
  const look=[];
  const aliases=supportsTerms(p)&&(round||aliasTable(p,env.current(p)));
  for(const q of distinct(queries.map(keyword).filter(Boolean))){
    const ids=previous.findLast(x=>x.查询===q)?.地点?.map(r=>r.id).filter(Boolean);
    const rows=ids?.length?ids.map(id=>all.get(id)).filter(Boolean):[...all.values()].filter(r=>r.name.includes(q));
    const exact=rows.filter(r=>r.name===q);
    const matches=ids?.length||!exact.length?rows:exact;
    const result={查询:q,地点:matches.map(r=>({
      id:r.id,路径:labelFor(env,p,r.id),下辖:[...all.values()].filter(n=>parentOf(env,n)===r.id).map(n=>n.name)
    }))};
    const types=env.searchTypes(q).filter(t=>!aliases||aliases.types.includes(t.id));
    if(types.length)result.点位分类候选=types.map(t=>aliases?'C'+(aliases.types.indexOf(t.id)+1)+' '+(t.layer==='EX'?'街区与户外':'场馆与店铺')+' '+line(t.pathNames):t.name);
    if(aliases){
      const terms=(p.materials?.terms||[]).filter(r=>r.title.includes(q));
      if(terms.length)result.词条=terms.map(r=>'T'+(aliases.terms.indexOf(r.id)+1)+' '+line(termLocation(p,r))+' '+r.title+'\n'+indent(r.body));
    }
    look.push(result);
  }
  return look;
}
const conditionNames={
  月份:'months',上中下旬:'monthParts',每月日期:'daysOfMonth',星期:'weekdays',循环日:'weekdays',
  开始月日:'startDate',结束月日:'endDate',开始时刻:'startTime',结束时刻:'endTime',
  天气:'weatherTypes',作品时段:'periodIds',季节:'seasons'
};
function nativeConditions(raw,clock,{term=false}={}){
  if(raw==null||raw==='')return {};
  if(typeof raw!=='object'||Array.isArray(raw))throw Error('请逐项确认切片条件');
  const active=clock.active,spec=active.calendarSpec,sky=weatherCalendar(active);
  const weather=[...calendarWeatherLabels(sky)].map(([id,name])=>{
    const row=spec?.customWeathers?.find(w=>w.id===id)||builtinWeather(id,sky);
    return {id,name,aliases:row?.aliases};
  });
  const options={
    weatherTypes:weather,periodIds:spec?.customPeriods||[],
    seasons:calendarSeasons(spec),monthParts:['上旬','中旬','下旬'].map((name,id)=>({id,name})),
    weekdays:calendarWeekChoices(spec).map(([id,name])=>({id,name}))
  };
  const result={};
  for(const [label,value] of Object.entries(activeConditions(raw))){
    if(label==='排除天气'||value===''||Array.isArray(value)&&!value.length)continue;
    const key=Object.hasOwn(conditionNames,label)?conditionNames[label]:Object.values(conditionNames).includes(label)?label:'';
    if(!key||Object.hasOwn(result,key))throw Error('请核对条件「'+label+'」');
    if(active.missingCalendar||active.calendarConflicts||(!term&&active.calendarBase==='free'&&!spec))
      throw Error('所属地点的历法还需确认');
    if(spec?.cycleMode==='seasonal'&&['months','daysOfMonth','monthParts','startDate','endDate'].includes(key))
      throw Error('季节历不能指定月日');
    if(['startDate','endDate','startTime','endTime'].includes(key)){
      if(!clean(value))throw Error('请核对「'+label+'」');
      result[key]=clean(value);continue;
    }
    if(!Array.isArray(value))throw Error('请逐项列出「'+label+'」');
    result[key]=distinct(value.map(v=>{
      if(!options[key])return v;
      const choices=options[key].filter(row=>row.name===v||row.id===v||row.aliases?.includes(v));
      if(choices.length!==1)throw Error('本地历法中无法确定「'+v+'」');
      return choices[0].id;
    }));
  }
  validateConditions(result,spec);
  return result;
}

const operations=new Map([...Object.entries({...opLabels,...termNames}).flatMap(([id,name])=>[[id,id],[name,id]]),
  ['分类词条','category'],['天气与环境','nature'],['节庆与活动','event'],['新增地点','place'],['补充地点','edit'],['新增专属切片','slice'],['专属切片','slice'],['改写专属切片','editSlice']]);
const levels=new Map([['路过','pass'],['常去','regular'],['主舞台','main'],['pass','pass'],['regular','regular'],['main','main']]);
function jobReferences(row,snapshot){
  return distinct(values(row.参考).map(s=>{
    const v=typeof s==='number'?String(s):clean(s).toUpperCase();
    const code=/^\d+$/.test(v)?'R'+v:v;
    const ref=snapshot.sources.find(r=>r.alias===code);
    if(!ref)throw Error('有参考资料未在本轮选用，请核对出处');
    return ref.id;
  }));
}
function termJob(kind,row,snapshot,plan){
  const book=snapshot.book;
  if(!book)throw Error('本工程暂不支持派发通用词条');
  const get=(list,key)=>list.find(x=>x.alias===clean(key).toUpperCase());
  if(kind==='category')categoryFields(row,true);
  const old=get(book.terms,row.原稿),base=get(book.terms,row.所属词条);
  if(row.原稿&&(!old||old.kind!==kind)||row.所属词条&&(!base||base.kind!==kind||base.baseId)||old&&base)
    throw Error('请核对原稿或所属词条的代号');
  const hasDays=Object.hasOwn(row,'预热天数')||Object.hasOwn(row,'预热');
  const days=Object.hasOwn(row,'预热天数')?row.预热天数:row.预热;
  if(hasDays){
    if(kind!=='event'||base||old?.baseId)throw Error('请在活动主稿中设置预热天数');
    if(!['string','number'].includes(typeof days)||!/^\d+$/.test(String(days).trim())||+days>15)
      throw Error('预热天数请填 0 至 15 的整数');
    if(Object.hasOwn(row,'预热天数')&&Object.hasOwn(row,'预热')&&String(row.预热)!==String(days))
      throw Error('请核对同一活动的预热天数');
  }
  const title=clean(row.名称||row.标题)||old?.title;
  if(old&&title!==old.title)throw Error('原稿名称与代号不同，请核对');
  const code=clean(row.目标||row.适用地区);
  const loc=(key,label)=>{
    const r=get(snapshot.locations,key);
    if(!r?.built)throw Error(label+'还没有对应的工程地点');
    return r.id;
  };
  const region=code=>{
    const r=book.regions.find(t=>t.location?.alias===code.toUpperCase());
    if(!r&&code!=='不限地区')throw Error('请从适用地区中确认范围');
    return r?.id||'@any';
  };
  let fields={kind,title,regionId:base?.regionId||'@any'};
  if(old){
    const {alias,...prior}=old;
    fields=prior;
  }else{
    const keys=row.关键词??row.激活词??row.场内词;
    if(keys!=null){
      if(!Array.isArray(keys)||keys.some(k=>!clean(k)))throw Error('请按项列出关键词');
      fields.keywords=distinct(keys.map(clean));
    }
    if(base)Object.assign(fields,{baseId:base.id,sliceLabel:title});
    else if(kind==='category'){
      if(row.适用地区)fields.regionId=region(clean(row.适用地区));
      const type=book.shown.has(code.toUpperCase())&&get(book.types,code);
      if(type)fields.typeId=type.id;
      else if(code==='新建分类'){
        const layer=clean(row.分类归属);
        fields.typeName=clean(row.分类名称)||title;
        fields.layer=layer==='场馆与店铺'?'IN':layer==='街区与户外'?'EX':'';
      }else throw Error('请说明已有分类的代号，或明确新建分类');
      if(row.归入地点!=null){
        if(!Array.isArray(row.归入地点))throw Error('请逐一列出要归类的工程地点');
        fields.placeIds=distinct(row.归入地点.map(id=>loc(id,'归入分类的地点')));
      }
    }else{
      fields.regionId=region(code);
      if(kind==='event'){
        const venue=row.举办地点||row.举办场馆;
        fields.venueId=venue?loc(venue,'举办地点'):'';
        const mode=clean(row.取用方式);
        if(mode&&!['到期自动','场馆或激活词'].includes(mode))throw Error('请核对活动是到期自动带出，还是按场馆或激活词带出');
        fields.eventAccess=mode?(mode==='到期自动'?'automatic':'linked'):
          fields.venueId||fields.keywords?.length?'linked':'automatic';
        fields.schedule=text(row.会期);
      }
    }
    if(row.仅预热===true)fields.leadOnly=true;
    if(row.天气||row.开始时刻||row.结束时刻)throw Error('天气和时刻请填入这一项的条件');
    const clock=projectClocks(book.p)(fields.regionId==='@any'?null:fields.regionId);
    const limits=nativeConditions(row.条件,clock,{term:true});
    if(Object.keys(limits).some(k=>!['weatherTypes','startTime','endTime'].includes(k)))throw Error('词条条件只接收天气和起止时刻，活动日期请填会期');
    Object.assign(fields,limits);
  }
  if(hasDays)fields.leadDays=Number(days);
  const context=plan?.view||book.p;
  const term=checkTerm(context,plan?plan.inherit(fields):fields);
  return {op:kind,name:termTitle(term),term,parentLabel:line(termLocation(context,term)),conditionLabel:termSummary(context,term).conditionLabel,
    brief:text(row.写作要点||row.本项要求),basis:text(row.依据),lengthBrief:text(row.篇幅),refs:jobReferences(row,snapshot)};
}
function readJob(row,snapshot,plan){
  const op=operations.get(clean(row.操作||row.类型));
  if(!op)throw Error('尚无对应操作，先留待讨论');
  if(snapshot.data.增补&&op==='place')throw Error('这份增补只改已有地点。新建地点需要整套改编');
  if(row.待定||row.稍后||/待定|下轮|以后|建议|暂缓|暂不/.test(clean(row.状态)))throw Error('先留待讨论');
  if(termRole(op))return termJob(op,row,snapshot,plan);
  const code=clean(row.目标||row.所属地点||row.所属地区||row.直接上级).toUpperCase();
  const target=snapshot.locations.find(r=>r.alias===code);
  if(!target)throw Error('请核对所属地区或地点');
  if(op!=='place'&&!target.built)throw Error('要改的地点不在本工程里');
  const piece=isSlice({op});
  if(!piece&&(row.场内词?.length||Object.keys(activeConditions(row.条件)||{}).some(k=>k!=='排除天气')||/切片/.test(clean(row.点位分类))))
    throw Error('请先确认要写地点还是专属切片');
  const entry=op==='editSlice'?target.pieces.find(s=>s.alias===clean(row.片号).toUpperCase())?.entry:null;
  if(op==='editSlice'&&!entry||op!=='editSlice'&&clean(row.片号))throw Error('原切片与所属地点需要核对');
  const known=entry?.title||(op==='edit'?target.built.name:'');
  const name=clean(row.名称||row.表面名)||known;
  if(known&&name!==known)throw Error('名称与要修改的对象不一致');
  if(!name)throw Error('还缺名称');
  const level=levels.get(clean(row.档次).replace(/档$/,''))||'regular';
  if(op==='edit'&&clean(target.built.summary)&&(level==='pass'||clean(target.built.body)))
    throw Error('要补的栏位已有内容');
  const parentId=op==='edit'?target.built.parentId||null:target.id;
  const parentLabel=op==='edit'?line(target.parts.slice(0,-1)):target.path;
  const job={op,name,parentId,parentLabel,targetId:op==='place'?'':target.id,sliceId:entry?.id||'',
    kind:op==='place'?clean(row.点位分类):'',level:piece?'regular':level,keywords:[],conditions:{},
    brief:text(row.写作要点||row.本项要求),basis:text(row.依据),lengthBrief:text(row.篇幅)};
  if(/^C\d+$/i.test(job.kind)){
    const type=snapshot.book?.types.find(t=>t.alias===job.kind.toUpperCase()&&snapshot.book.shown.has(t.alias));
    if(!type)throw Error('点位分类不在本轮目录，请重新核对');
    Object.assign(job,{kind:type.name,typeId:type.id,typeMode:'manual'});
  }
  if(piece){
    if(row.场内词!=null&&(!Array.isArray(row.场内词)||row.场内词.some(v=>!clean(v))))throw Error('请逐个核对场内词');
    job.keywords=entry?values(entry.activationKeywords):distinct(values(row.场内词).map(clean));
    job.conditions=entry?activeConditions(entry.conditions)||{}:nativeConditions(row.条件,target.clock);
    if(!entry&&!job.keywords.length&&!Object.keys(job.conditions).length)
      throw Error('还需确认场内词或适用条件');
    if(Object.keys(job.conditions).length)
      job.conditionLabel=exclusiveEntryConditionText({conditions:job.conditions},{calendarSpec:target.clock.active.calendarSpec});
  }
  job.refs=jobReferences(row,snapshot);
  return job;
}
function roundNames(snapshot){
  const names=new Map(snapshot.sources.map(r=>[r.alias,r.title]));
  for(const row of snapshot.locations){
    names.set(row.alias,row.parts?.at(-1)||row.path);
    for(const piece of values(row.pieces))names.set(piece.alias,piece.entry.title);
  }
  if(snapshot.book)for(const r of [...snapshot.book.types.filter(t=>snapshot.book.shown.has(t.alias)),...snapshot.book.terms])names.set(r.alias,r.name||r.title);
  return names;
}
// 只给操作中的文字栏换回当轮名称。作者输入、原始回件与真正的专名保持原样。
function namedFields(snapshot,rows){
  const names=roundNames(snapshot);
  const labels=[...names.values(),...rows.flatMap(r=>[r?.名称,r?.表面名,r?.标题,r?.分类名称].map(clean))];
  return value=>{
    const source=text(value);
    let result='',start=0;
    for(const {tag,at,name,adjacent} of proseCodes(source,labels,code=>names.get(code))){
      if(!name)continue;
      const end=at+tag.length;
      result+=source.slice(start,at)+(adjacent?'':name);
      start=end;
    }
    return result+source.slice(start);
  };
}
export function parseLead(raw,snapshot){
  const o=decodeReply(raw);
  if(!o||typeof o!=='object'||Array.isArray(o)){
    if(!/^\s*(?:\x60{3}|\{|\[)/.test(raw))return {text:raw.trim(),jobs:[],queries:[]};
    throw Error('收到统筹回复，没能读出格式。原清单未变，可在「资料速览 → 转交记录」查看这次回复。');
  }
  const rows=values(o.本轮工作??o.拟建),named=namedFields(snapshot,rows);
  const jobs=[],pending=[];
  const decision=named(o.总结),instruction=named(o.工作要求);
  pending.push(named(o.待定));
  // 同轮操作允许先列预热片。先核对实际存在的活动主稿，再按作者原序交回。
  const parents=new Map(),edits=new Map(),failed=new Set();
  if(snapshot.book)for(const [index,row] of rows.entries()){
    if(operations.get(clean(row?.操作||row?.类型))!=='event'||!row.原稿)continue;
    const base=snapshot.book.terms.find(t=>t.alias===clean(row.原稿).toUpperCase()&&t.kind==='event'&&!t.baseId);
    if(!base)continue;
    if(edits.has(base.id)){
      failed.add(base.alias);
      const error=Error('同一活动主稿有多份修改，请合为一项');
      parents.set(edits.get(base.id),error);parents.set(index,error);
      continue;
    }
    edits.set(base.id,index);
    try{parents.set(index,readJob(row,snapshot));}
    catch(error){failed.add(base.alias);parents.set(index,error);}
  }
  const plan=parents.size?termPlan(snapshot.book.p,[...parents.values()].filter(j=>j.op==='event')):null;
  for(const [index,row] of rows.entries()){
    try{
      if(failed.has(clean(row?.所属词条).toUpperCase()))throw Error('请先核对所属活动的修改');
      const job=parents.get(index)??readJob(row||{},snapshot,plan);
      if(job instanceof Error)throw job;
      job.basis=named(job.basis);
      job.brief=named(job.brief);
      jobs.push(job);
    }
    catch(e){pending.push((clean(row?.名称||row?.表面名)||'第 '+(index+1)+' 项')+' · '+e.message);}
  }
  const reply={text:answerText(o.答复),decision,open:pending.filter(Boolean).join('\n'),jobs,
    instruction,queries:values(o.查目录).map(keyword).filter(Boolean)};
  if(!reply.text&&!reply.decision&&!reply.open&&!jobs.length&&!reply.queries.length)throw Error('没有读到答复，请让统筹直接回答当前问题。');
  if(!reply.text&&(reply.decision||jobs.length||reply.open))reply.text=reply.decision||(jobs.length?'有一份工作建议等你核对。':'还有待确认的项目。');
  return reply;
}
// HD-STUDIO-LEAD-DISPLAY · 只隐藏这次答复里名称紧跟的同对象编号，原回复和工作单不改。
function answerForDisplay(reply,snapshot){
  const names=roundNames(snapshot);
  const fullNames=new Set([...names.values(),...reply.jobs.map(j=>j.name)]);
  return reply.text.replace(/（([PERCT][1-9]\d*)）|\(([PERCT][1-9]\d*)\)/g,(tag,wide,half,index,source)=>{
    const name=names.get(wide||half);
    return name&&source.endsWith(name,index)&&!fullNames.has(name+tag)?'':tag;
  });
}
export async function consult({env,p,current,question,ask,onStage,onReply}){
  const snapshot=leadData(env,p,current,question);
  const config=promptFor('lead');
  const core=leadMessages(snapshot,question,config,true);
  const setup=discussionSetup(core,config.setup);
  async function turn(lookup=false){
    const messages=assemble('lead',core,setup,undefined,lookup);
    const raw=await ask(messages,lookup);
    let reply;
    try{reply=parseLead(raw,snapshot);}
    catch(e){await onReply?.(null,raw);throw e;}
    await onReply?.(reply,raw);
    return {raw,reply};
  }
  let {raw,reply}=await turn();
  const readings=[];
  if(reply.queries.length){
    const done=new Set(snapshot.data.查过的目录.filter(r=>r.地点?.length||r.点位分类候选?.length||r.词条?.length).map(r=>r.查询));
    const extra=lookupLocal(env,p,reply.queries.filter(t=>!done.has(t)),[],snapshot.aliases);
    if(extra.length||!reply.text){
      snapshot.book?.includeLookup(extra);
      readings.push(...extra);
      onStage?.('已查目录，正在整理');
      for(const id of distinct(extra.flatMap(g=>g.地点.map(t=>t.id)))){
        if(!snapshot.locations.some(r=>r.id===id))snapshot.addLocation(id);
      }
      const result=extra.length?lookupLines(extra,snapshot.locations,true):'请用已查过的目录回答。';
      const finish=['补查已经结束。把本次结果并入〈工程现状〉，无匹配时指出缺口。回看〈作者本次原话〉，只交要求的数量和内容，不照抄下辖名单，不再查目录。',
        replyStyle(config.setup),
        '按原话区分讨论和交办。先答复，确有操作再按〈交回格式〉另附一份操作。'].filter(Boolean).join('\n');
      const slots=core[0].studioSlots;
      const delivery=block('本次交付',finish);
      if(slots)slots.本次交付={raw:finish,block:delivery};
      const content=block('补查目录',result)+(slots?'':'\n\n'+delivery);
      core.push({role:'assistant',label:'统筹的查询',content:raw},
        {role:'user',label:slots?'补查目录':'补查结果与交付',content});
      ({reply}=await turn(true));
      if(!reply.text)throw Error('统筹只交回了查阅要求，没有给出答复。可指定一个地点再问。');
    }
  }
  const ids=snapshot.sources.map(r=>r.id);
  const aliases=Object.fromEntries([...snapshot.sources,...snapshot.locations].map(r=>[r.alias,r.id]));
  for(const r of snapshot.locations)for(const s of r.pieces)aliases[s.alias]=s.entry.id;
  if(snapshot.book)for(const r of [...snapshot.book.types.filter(t=>snapshot.book.shown.has(t.alias)),...snapshot.book.terms])aliases[r.alias]=r.id;
  const displayText=answerForDisplay(reply,snapshot);
  return {...reply,...(displayText!==reply.text?{displayText}:{}),aliases,readings,paths:snapshot.paths,read:ids,titles:snapshot.sources.map(r=>r.title+(r.book?'　·　'+r.book:''))};
}
