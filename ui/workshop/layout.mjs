import {disposition,awaitingReview,pendingRows} from './review-inbox.mjs';
import {boardDetails} from '../../src/board-presentation.js';
import {logo,icon} from './map.mjs';
import {exchange,keptTopics} from './discussion.mjs';
import {summaryWindow,summaryLabel} from './discussion-summary.mjs';
import {displayAnswer} from './lead-reply.mjs';
import {flowText,dialogue,answerDialogue} from './delivery.mjs';
import {sitePanel,projectFields,blankPanel,sitesOf} from './sites.mjs';
import {projectClocks} from './calendars.mjs';
import {pendingId,orderPlan} from './order-plan.mjs';
import {selected,receivedAs} from './models.mjs';
import {delivered,isTerm,writerRole,termLocation,termWriters} from './term-work.mjs';
import {supportsTerms,projectMaterials} from './materials.mjs';
import {modeText,modesFor} from './writer-routes.mjs';
import {siteSummary} from './planning.mjs';
import {overview,lookupLine,oldFinding,readLogRows,readingCount} from './research.mjs';
import {workLabel,isSlice,todo,nextBatch,active,pathOf,packet,categoryName,coordinator,sharedDiscussion,scopeTargets} from './ledger.mjs';
export const esc=x=>String(x??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export const when=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
export const clock=t=>new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
export const btn=(action,content,cls='',id='',extra='')=>`<button type="button" class="${cls}" data-do="${action}" ${id?'data-key="'+esc(id)+'"':''} ${extra}>${content}</button>`;
export const opt=(value,label,selected)=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(label)}</option>`;
export const pill=(label,cls='')=>`<span class="tag ${cls}">${esc(label)}</span>`;
const headHome=()=>`<div class="identity">${btn('exit',icon('back',17)+' 返回本体','ghost mini')}${logo}<strong>批量制作台</strong></div>`;
const themeBtn=()=>btn('theme',icon(document.documentElement.dataset.theme==='night'?'sun':'moon',18),'square ghost','','title="切换日夜" aria-label="切换日夜"');
export function projectCaption(p){
  const suffix=p.comparison?' · 本机对照':p.amends?' · 增补':'';
  return p.title.endsWith(suffix)||p.comparison&&p.title.endsWith(' · 对照')?p.title:p.title+suffix;
}
export const header=(p=null)=>`<header class="top">${headHome()}${p?`<div class="projectName">${btn('projects',icon('folder',17)+'<b>'+esc(projectCaption(p))+'</b>'+icon('down',14),'muted compact','','title="'+esc(p.title)+'"')}${btn('settings','工程设置','ghost mini')}${supportsTerms(p)?btn('materials','分类与词条','ghost mini'):''}</div>
  <div class="mobileTabs">${[['places','本体'],['desk','手记与统筹']].map(([k,t])=>btn('page',t,'',k)).join('')}</div>`:''}
<div class="righthead">${p?btn('trial','试用','ghost mini')+(p.comparison?'':btn('pack','打包','outline mini')):''}${btn('prompts','提示词','ghost mini')+btn('models','模型连接','ghost mini')}${themeBtn()}</div></header>`;
export const projects=(list,env)=>list.map(p=>btn('open',`${icon('folder',21)}<span><strong>${esc(p.title)}</strong><small>${p.comparison?'对照 · ':p.amends?'增补 · ':''}${when(p.at)} · ${esc(boardDetails(p).name)} · 已建 ${env.current(p).length} · 待做 ${todo(p).length} · ${esc(p.id.slice(-4))}</small></span>${icon('next')}`,'projRow',p.id)).join('');
export const defaultGoal='想在金町站附近建一所联合学院，几部作品的角色共用一个校园。';
export function entryChoices(sample,hasGoal,needsParent=false){
  const skip=sample?'不带示例和意向新建':'不带意向新建';
  const start=needsParent?'先选默认所属':sample?'用示例新建':'新建并进入';
  return (sample||hasGoal?btn('skip',skip,'ghost','','title="保留工程名称和自己选择的位置"'):'<span class="meta">问卷都可跳过</span>')+
    '<button class="primary wide" type="submit">'+start+' '+icon('arrow')+'</button>';
}
export function home(env,list,{sample,sites,fiction,boardName,boardIntroduction,choice}){
  const mode=fiction?'fiction':sample?'sample':'existing';
  return header()+`<section class="lobby"><div class="booklet">
  ${fiction?blankPanel(boardName,'',false,false,boardIntroduction):sitePanel(env,sites,false,null,choice)}
  <div class="question"><div class="qTitle"><h1>新建工程</h1>${btn('projects',icon('folder')+' 工程簿'+(list.length?' · '+list.length:''),'ghost')}</div>
  <div class="segmented">${[['existing','已有板块'],['fiction','空白架空板块'],['sample','联合学院示例']].map(([key,label])=>btn('template',label,'',key,'aria-pressed="'+(mode===key)+'"')).join('')}</div>
  <form id="create">
    ${projectFields(sample?'金町联合学院':'',sample?defaultGoal:'')}
    ${sample?'<p class="sampleNote">带入 4 个示例地点、4 个拟建地点和演练资料。</p>':''}
    <div class="actions" id="entryActions">${entryChoices(sample,false)}</div>
  </form>
  ${list.length?`<div class="latest"><span>最近保存</span>${projects(list.slice(0,1),env)}</div>`:''}
  </div></div></section>`;
}
export const trail=(names,cls='')=>`<span class="trail ${cls}">${names.map(n=>'<span>'+esc(n)+'</span>').join(icon('next',12))}</span>`;
function groupPlaces(rows,jobs){
  const children=new Map(), roots=new Set(), ids=new Set(rows.map(r=>r.id));
  const planned=new Set(jobs.filter(j=>!j.op||j.op==='place').map(pendingId));
  for(const r of [...rows,...jobs]){
    const parent=r.parentId||null;
    if(!children.has(parent))children.set(parent,[]);
    children.get(parent).push(r);
    if(!ids.has(parent)&&!planned.has(parent))roots.add(parent);
  }
  return {children,roots,ids};
}
// HD-STUDIO-PLACE-READ · 名称回本体看详情，铅笔进入同一地点的编辑页。
function editSaved(row){
  const text='编辑「'+esc(row.name)+'」';
  return btn('edit',icon('edit',15),'editSaved',row.id,'aria-label="'+text+'" title="'+text+'"');
}
export function placeTree(env,p,state){
  const rows=env.current(p),jobs=todo(p).filter(j=>!isTerm(j)),{children,roots,ids}=groupPlaces(rows,jobs);
  const plan=orderPlan(p,todo(p));
  const clocks=projectClocks(plan.view),places=new Map(rows.map(r=>[r.id,r]));
  const pending=new Set(p.conflicts.filter(c=>!c.seen).map(c=>c.job));
  const related=new Set(p.jobs.filter(j=>pending.has(j.id)&&!isSlice(j)).map(j=>j.placeId||j.targetId));
  function branch(id){
    const list=children.get(id)||[];
    if(!list.length)return '';
    return '<ul>'+list.map(r=>{
      const proposed=!ids.has(r.id),branchId=proposed?pendingId(r):r.id,child=children.get(branchId)?.length,collapsed=state.fold.has(r.id),
        j=proposed?r:null,place=j?.op==='edit'?places.get(j.targetId)||r:r,
        conflict=proposed?pending.has(j.id):related.has(r.id),
        slot=j&&active(p)&&p.run.entries.find(t=>t.job===j.id);
      const phase=slot?(p.run.requested.includes(slot.code)?'已派发':'待派发'):'';
      const label=proposed?((j.held||phase?workLabel(j)+' · ':'')+(j.held?'暂不派':phase||workLabel(j))):r.body?'常驻 '+Array.from(r.body).length+' 字':r.summary?'有介绍':'';
      const category=proposed&&isSlice(j)?'':categoryName(env,plan.view,place);
      const date=clocks(proposed?j.targetId||j.parentId:r.id).label;
      return `<li><div class="treeRow ${proposed?'prop':''} ${r.id===state.spot?'spot':''}">
        ${child?btn('fold',icon(collapsed?'next':'down',15),'fold',r.id,'aria-label="折叠或展开'+esc(r.name)+'" aria-expanded="'+!collapsed+'"'):'<span class="twig"></span>'}
        ${btn(proposed?'proposal':'details',`${icon(proposed&&isSlice(j)?'paper':place.typeId?.startsWith('board-admin:')?'layers':'pin',17)}<span class="locName">${esc(r.name)}${category?'<small>'+esc(category)+'</small>':''}</span>${!proposed&&r.exclusiveEntries?.length?pill('专属 '+r.exclusiveEntries.length):''}${conflict?pill('待比对','orange'):label?pill(label,proposed?'orange':'green'):''}${proposed?icon('edit',15):''}`,'rowOpen',r.id,proposed?'':'title="查看「'+esc(r.name)+'」详情"')}${proposed?'':editSaved(r)}
        ${proposed?'<span class="calendarLink">'+esc(date)+'</span>':btn('calendar',icon('clock',15)+' '+esc(date),'bare calendarLink',r.id,'aria-label="'+esc(r.name)+'的地区与历法" title="地区与历法"')}
        ${!p.amends&&!proposed&&p.boardName?btn('under','＋下辖','bare addUnder',r.id,'aria-label="在'+esc(r.name)+'下新增地点"'):''}
      </div>${!collapsed&&child?branch(branchId):''}</li>`;
    }).join('')+'</ul>';
  }
  const content=[...roots].map(id=>`<section class="area"><div class="areaTitle">${icon('layers',16)} ${trail(p.boardName?[p.boardName]:env.geoPath(id).slice(1).length?env.geoPath(id).slice(1):[env.basePlace(id)?.name||'独立地点'])}</div>${branch(id)}</section>`).join('');
  return `<section class="dirPane">
   <div class="dirTitle"><strong>已存 ${rows.length} 处</strong><span>待做 ${jobs.length} 项</span>${p.amends||p.boardName?'':btn('browse',icon('search',15)+' 查本体目录','bare')}</div>
   <div class="tree scroller" data-scroll="places">${content||`<div class="empty">${icon('layers',30)}<h3>这里还没有地点</h3>${p.amends?'':btn('new','新增地点','outline')}</div>`}</div>
   </section>`;
}
const textBlock=(label,html,cls='')=>`<section class="passage ${cls}"><h3>${esc(label)}</h3>${html}</section>`;
const line=t=>`<p class="copy">${esc(t)}</p>`;
const refsView=a=>a.map(r=>`<div class="citation"><b>${esc(r.title)}</b>${r.scope?'<small>　'+esc(r.scope)+'</small>':''}${r.book?'<small>　'+esc(r.book)+'</small>':''}${line(r.text)}</div>`).join('');
// HD-LAB-LEAD · 只重排原有路径，按直属上级编号分支，同名地点各占一行。
function leadTree(env,p,view){
  const bind=(rows,paths,planned)=>rows.map(({id,parentId,op,exclusiveEntries},i)=>({id,parentId,op,exclusiveEntries,path:paths[i],planned}));
  const rows=bind(env.current(p),view.built,false),jobs=bind(todo(p),view.proposed,true).filter(j=>!isTerm(j));
  const {children,roots}=groupPlaces(rows,jobs);
  function branch(id){
    const list=children.get(id);
    if(!list)return '';
    const counts=new Map(),used=new Map();
    for(const {path} of list)counts.set(path.at(-1),(counts.get(path.at(-1))||0)+1);
    return '<ul>'+list.map(node=>{
      const name=node.path.at(-1),index=(used.get(name)||0)+1;
      used.set(name,index);
      const suffix=counts.get(name)>1?' · '+index:'';
      return `<li><div class="${node.planned?'planned':''}"><span>${esc(name)}${suffix}</span><small>${node.planned?workLabel(node):'已建'+(node.exclusiveEntries?.length?' · 专属 '+node.exclusiveEntries.length:'')}</small></div>${branch(node.planned?pendingId(node):node.id)}</li>`;
    }).join('')+'</ul>';
  }
  return [...roots].map(id=>{
    const path=children.get(id)[0].path.slice(0,-1);
    return `<div class="outlineGroup">${path.length?trail(path):''}${branch(id)}</div>`;
  }).join('')||line('还没有地点');
}
export function lookupView(results){
  if(!Array.isArray(results))return '';
  return results.filter(Boolean).map(row=>{
    if(row.action||row.summary)return line(lookupLine(row));
    const {label,lines}=oldFinding(row);
    return '<details><summary>'+esc(label)+'</summary>'+(lines.length?lines.map(line).join(''):line('在本次范围内未找到。'))+'</details>';
  }).join('');
}
// HD-LEAD-MAIL-LIST · 按这一封保存的资料身份对号，旧件缺证时保留原行。
export function readItems({titles,read,codeMeta,aliases}){
  if(!titles?.length)return '';
  const ids=Array.isArray(read)&&read.length===titles.length?read:[];
  const byId=new Map(),seen=new Set(),groups=[],sep='　·　';
  for(const [code,row] of Object.entries(codeMeta||{})){
    if(!/^R[1-9]\d*$/.test(code)||row?.kind!=='R'||!row.id)continue;
    const conflict=byId.has(row.id)||aliases?.[code]!=null&&aliases[code]!==row.id;
    byId.set(row.id,conflict?null:{code,title:row.name});
  }
  for(const id of ids){
    if(seen.has(id))byId.delete(id);
    seen.add(id);
  }
  for(const [i,line] of titles.entries()){
    const ref=byId.get(ids[i]),title=ref?.title;
    const matched=title&&(line===title||line.startsWith(title+sep));
    const source=matched?line.slice(title.length+sep.length):'';
    const book=/(?:^|　·　)仅(?:节选|目录)$/.test(source)?'':source;
    if(groups.at(-1)?.book!==book)groups.push({book,items:[]});
    const code=matched?'<span>'+ref.code+'</span>':'';
    groups.at(-1).items.push('<li>'+code+'<span>'+esc(book?title:line)+'</span></li>');
  }
  return '<div class="readItems">'+groups.map(({book,items})=>
    (book?'<h4>'+esc(book)+'</h4>':'')+'<ul>'+items.join('')+'</ul>').join('')+'</div>';
}
function leadTerms(p){
  if(!supportsTerms(p))return '';
  const {types,terms}=projectMaterials(p),jobs=todo(p).filter(isTerm);
  const lines=[...types.map(row=>line('点位分类　'+row.pathNames.join(' / '))),
    ...terms.map(t=>line(termLocation(p,t).slice(1).join(' / ')+'　'+t.title)),
    ...jobs.map(j=>line('待做　'+j.parentLabel+'　'+j.name))];
  return lines.length?textBlock('工程分类与词条',lines.join('')):'';
}
export function leadView(env,p,state={}){
  const guide=overview(env,p);
  const {summary,notes}=summaryWindow(p);
  const discussion=sharedDiscussion({...p,notes}).map(n=>n.status==='lead'?'统筹 · '+displayAnswer(n,p.outgoing):n.text);
  const topics=keptTopics(p);
  const past=p.notes.findLast(n=>n.status==='lead')?.readings;
  const v=coordinator(env,p,n=>displayAnswer(n,p.outgoing)),locations=siteSummary(env,p),clockFor=projectClocks(p);
  return `<div class="labelLine"><div class="roleTitle">${icon('eye')} 统筹可见</div>${btn('leadPreview','查看要发的消息','bare')}</div>`+
    textBlock('当前任务',line('分清已定、待定和本轮要做的工作，交给作者确认。'))+
    textBlock(v.title,line(v.goal||'尚未填写构想'))+
    (v.decisions.length?textBlock('已确认',v.decisions.map(line).join('')):'')+
    (summary?textBlock('此前讨论摘要',line(summary.text)):'')+
    (topics.length?textBlock('留待讨论',topics.map(row=>line(row.open)).join('')):'')+
    (discussion.length?textBlock('讨论中',discussion.map(dialogue).join('')):'')+
    textBlock('工程地点',leadTree(env,p,v)+env.current(p).filter(r=>r.realmOverride).map(r=>line(r.name+' · '+clockFor(r.id).label)).join(''))+
    leadTerms(p)+textBlock('选址',locations.map(r=>line(r.位置+' · 所属地区或地点　'+r.直接上级+(r.附近地标==='未选'?'':'\n附近地标　'+r.附近地标))).join(''))+
    (guide?'<details><summary>地图与资料概览</summary>'+line(guide)+'</details>':'')+
    (past?.length?'<details><summary>上次答复查阅</summary>'+lookupView(past)+'</details>':'')+
    textBlock('可读资料 · '+v.refs.length,refsView(v.refs)||line('尚未勾选资料'));
}
export function sourceName(ref,refs){
  if(!refs.some(r=>r.id!==ref.id&&r.title===ref.title))return ref.title;
  const o=ref.origin;
  return ref.title+'　·　'+(o?.book?o.book+(o.uid?' #'+o.uid:''):'资料 '+(refs.indexOf(ref)+1));
}
export function workerView(inputs,single='',title='写手将收到',run=null){
  const items=inputs.items.filter(i=>!single||i.job===single);
  const shared=items.length>1&&inputs.groups&&items.every(j=>j.group===items[0].group)?items[0].sources:[];
  const common=items.length?items[0].facts.filter(t=>items.every(j=>j.facts.includes(t))):[];
  const instructions=new Set(items.map(j=>j.instruction??inputs.instruction));
  return `<div class="roleTitle">${icon('eye')} ${esc(title)} · ${items.length} 项</div>`+
    (instructions.size===1?textBlock('这次只做',line(items[0].instruction??inputs.instruction)):'')+
    (items.length&&inputs.goal?'<details><summary>作者创作意向</summary>'+line(inputs.goal)+'</details>':'')+
    (inputs.parents||[]).map(row=>{
      const matched=items.filter(j=>row.codes.includes(j.code));
      const codes=event=>matched.filter(j=>(j.op==='event')===event).map(j=>j.code).join('、');
      const upper=codes(false),venue=codes(true);
      const label=upper&&venue?row.name+'　直属上级 '+upper+' / 举办地点 '+venue:
        (venue?'举办地点':'直属上级')+' · '+row.name+'　'+(venue||upper);
      return matched.length?'<details><summary>'+esc(label)+'</summary>'+
        [row.summary,row.body].filter(Boolean).map(line).join('')+'</details>':'';
    }).join('')+
    (common.length?textBlock('共同决定',common.map(line).join('')):'')+
    (shared.length?textBlock('共同原文',refsView(shared)):'')+
    items.map((j,i)=>textBlock((j.code||String(i+1).padStart(2,'0'))+'　'+j.name,
      trail(j.path)+line((isTerm(j)?termWriters[j.op]+' · '+j.action:workLabel(j)+(isSlice(j)?'':'　·　'+j.kind))+(j.realm?'　·　'+j.realm:''))+
      (j.wanted?.length?line('待填　'+j.wanted.join('、')):'')+(j.op!=='category'&&j.keywords?.length?line((isTerm(j)?'激活词　':'场内词　')+j.keywords.join('、')):'')+
      (j.placeNames?.length?line('归入分类　'+j.placeNames.join('、')):'')+
      [instructions.size>1&&(j.instruction??inputs.instruction),j.conditionLabel,j.brief,j.basis,j.lengthBrief].filter(Boolean).map(line).join('')+
      (j.existing?'<details><summary>已有内容</summary>'+line(j.existing)+'</details>':'')+(run?line(disposition(run,j.code)||(!run.requested?'未收存':run.requested.includes(j.code)?'已请求，未收存':'尚未请求')):
        inputs.groups?.length>1?line('第 '+j.group+' 次送出'):'')+
      j.facts.filter(f=>!common.includes(f)).map(line).join('')+
      (j.summary&&!j.wanted?.includes('一句话介绍')?line('保留介绍　'+j.summary):'')+(j.body&&!j.wanted?.includes('常驻正文')?line('保留正文　'+j.body):'')+
      (j.categoryParent?'<details><summary>上级分类通用正文</summary>'+line(j.categoryParent)+'</details>':'')+
      (shared.length?'':j.sources.length?refsView(j.sources):line('本项没有附带原文')))).join('')+
    (items.length?textBlock('交回',line('按本项待填栏交稿，缺料单列，其他内容保留。')):line('没有待派内容。'));
}
export const remainingAdvice=n=>n.queued?0:(n.jobs||[]).filter((_,i)=>!n.added?.includes(i)).length;
export function adviceCounts(jobs,pending=0,amends=false){
  const direct=jobs.filter(j=>j.typeOnly).length;
  return [!amends&&'分类直存 '+direct+' 项','派发写手 '+(jobs.length-direct)+' 项','待定 '+pending+' 项'].filter(Boolean).join(' · ');
}
function adviceStatus(p,n,i){
  if(!n.added?.includes(i))return '待核对';
  const j=p.jobs.find(item=>item.adviceId===n.id&&item.adviceIndex===i);
  if(!j)return n.jobs[i].typeOnly?'已保存':'已入单';
  if(delivered(j))return '已保存';
  const task=p.run?.entries.find(t=>t.job===j.id);
  if(task&&p.run.issues?.[task.code])return '待核';
  if(task&&active(p))return p.run.requested?.includes(task.code)?'已派发':'待派发';
  if(task)return '待续做';
  return j.held?'暂不派':'已存未派';
}
function adviceLine(p,n,j,i){
  const actual=p.jobs.find(item=>item.adviceId===n.id&&item.adviceIndex===i)??j;
  const scope=actual.parentLabel?.split(' / ').at(-1);
  return '<div><b>'+esc(workLabel(actual))+'</b>　'+esc(actual.name)+(scope&&scope!==actual.name?'　·　'+esc(scope):'')+'　'+adviceStatus(p,n,i)+'</div>';
}
function questionView(p,n,time,state){
  const {a,lock,linked}=exchange(p,n.id);
  const edit=state.edit?.id===n.id&&(!lock||linked)?state.edit:null;
  const changing=n.change?.pending;
  const removing=state.removing===n.id&&!lock;
  const action=(name,label,cls='bare mini')=>btn(name,label,cls,n.id);
  const prior=n.versions?.length?action('versions','旧版'):'';
  const tools=changing?'<span>正在重答</span>':edit||removing?'':lock?
    '<span class="meta">'+esc(lock)+'</span>'+(linked?action('editQuestion','重问'):''):
    action('editQuestion','编辑')+action('removeQuestion','删除');
  const head='<div class="noteLabel"><strong>你'+(n.follows?' · 重问':'')+'</strong>'+time+'<div class="questionTools">'+prior+tools+'</div></div>';
  const draft=edit?.text??n.change?.text??n.text;
  const editor='<textarea name="rewrite" aria-label="编辑提问" rows="4">'+esc(draft)+'</textarea>'+
    '<div class="questionActions">'+action('redoQuestion','重新回复','primary mini')+action('previewQuestion','发送预览')+action('cancelQuestion','取消')+'</div>'+
    '<div class="meta">重新回复会把这条提问后的讨论和手记移到旧版。已存拍板、工作单和查阅记录保留。</div>';
  const confirm=removing?'<div class="leadQuestion">'+(a?'删掉这组问答和未采用的建议？':'删掉这次提问？')+' 转交记录仍可查。</div><div class="questionActions">'+action('deleteQuestion','确认删除','outline mini')+action('keepQuestion','取消')+'</div>':'';
  const failed=n.change?.failed||n.failed;
  const receipt=n.change?n.change.receipt:n.receipt;
  const later=failed&&!edit&&!n.change&&p.notes.slice(p.notes.indexOf(n)+1).some(r=>['question','lead','memo'].includes(r.status));
  const notice=failed&&!changing&&!removing?'<div class="leadQuestion">'+esc(typeof failed==='string'?failed:'这次没有收到完整答复。')+'</div>'+
    (later?'<div class="meta">重新提问会把后续讨论和手记移到旧版。</div>':'')+
    (!edit&&!lock?(n.change?action('editQuestion','查看修改稿'):action('retryQuestion','重新提问')):'')+(receipt?btn('receipt','查看回件','bare mini',receipt):''):'';
  return '<article class="note questionLine" data-question="'+esc(n.id)+'">'+head+
    (changing?dialogue(n.change.text):edit?editor:dialogue(n.text))+confirm+notice+'</article>';
}
function memoView(n,time,state){
  const enabled=n.enabled!==false;
  const edit=state.memoEdit?.id===n.id?state.memoEdit:null;
  const removing=state.memoRemoving===n.id;
  const action=(name,label,cls='bare mini',extra='')=>btn(name,label,cls,n.id,extra);
  const status=enabled?'随讨论发送':'暂不发送';
  const toggle=edit||removing?'<span>'+status+'</span>':action('toggleMemo',icon(enabled?'check':'pause',14)+status,'bare mini',
    'role="switch" aria-checked="'+enabled+'" aria-label="随讨论发送这条手记" title="'+(enabled?'暂停发送这条手记':'下次问统筹时带上这条手记')+'"');
  const tools=edit||removing?'':'<div class="questionTools">'+action('editMemo','编辑')+action('removeMemo','删除')+
    action('decide',icon('flag',14)+'拍板','bare mini','title="将这条手记确认为决定"')+'</div>';
  const editor=edit?'<textarea name="memoEdit" aria-label="编辑手记" rows="4">'+esc(edit.text)+'</textarea>'+
    '<div class="questionActions">'+action('saveMemo','保存手记','primary mini')+action('cancelMemo','取消')+'</div>':'';
  const confirm=removing?'<div class="leadQuestion">删除这条手记？过去的转交记录仍可查。</div><div class="questionActions">'+
    action('deleteMemo','确认删除','outline mini')+action('keepMemo','取消')+'</div>':'';
  return '<article class="note memo" data-memo="'+esc(n.id)+'"><div class="noteLabel"><strong>手记</strong>'+time+toggle+tools+'</div>'+
    (edit?editor:confirm+dialogue(n.text))+'</article>';
}
export function journalView(p,state={},current=summaryWindow(p)){
  const boundary=current.turns[current.end-1]?.a;
  const notes=p.notes.map(n=>{
    const time=`<time title="${when(n.time)}">${clock(n.time)}</time>`;
    if(n.status==='question')return questionView(p,n,time,state);
    if(n.status==='lead'){
      const summary=!n.confirmed?btn('reviewDecision',n.decision?'核对拍板':'补充拍板','outline mini',n.id):'';
      const linked=n.confirmed&&p.notes.some(t=>t.id===n.confirmed&&t.status==='decision');
      const jobs=!linked&&remainingAdvice(n)?btn('reviewJobs','核对并派发 · '+remainingAdvice(n),'primary mini',n.id):'';
      const count=readingCount(readLogRows(n)),total=n.titles?.length||0;
      const readLabel=count?(total?'资料 '+total+' · ':'')+'目录 '+count:total?'资料 '+total+' 条':'';
      const pending=n.pendingCount??n.open?.split('\n').filter(Boolean).length??0;
      const summaryJobs=n.jobs?.map((j,i)=>p.jobs.find(x=>x.adviceId===n.id&&x.adviceIndex===i)||j)||[];
      const revising=p.notes.some(q=>(q.change?.pending||state.edit?.id===q.id)&&(n.questionId?n.questionId===q.id:n.receipt&&n.receipt===q.receipt));
      return `<article class="note leadReply" data-answer="${esc(n.id)}"><div class="noteLabel"><strong>${remainingAdvice(n)?'统筹建议 · 待核对':'统筹'}</strong>${time}${n.receipt?btn('receipt','回件','bare mini',n.receipt):''}${readLabel?btn('readLog',readLabel,'bare',n.id):''}</div>
      ${revising?'<div class="meta">重新回复后可在旧版查看</div>':''}${answerDialogue(n,p.outgoing)}${n.open?(n.confirmed?'<details><summary>当时的待定事项</summary><p class="copy">'+esc(n.open)+'</p></details>':'<p class="leadQuestion">待定　'+esc(n.open)+'</p>'):''}
      ${summaryJobs.length||pending?'<div class="rvAdvice"><strong>'+adviceCounts(summaryJobs,pending,p.amends)+'</strong>'+summaryJobs.map((j,i)=>adviceLine(p,n,j,i)).join('')+'</div>':''}
      ${!revising&&(summary||jobs)?'<div class="tools">'+summary+jobs+'</div>':''}</article>`+
        (n===boundary?'<details class="summaryBoundary"><summary>到这里已总结 · '+current.end+' 轮</summary>'+
          line(current.summary.text)+(p.summaryReview?'':btn('editSummary','修改摘要','bare mini'))+'</details>':'');
    }
    if(n.status==='memo')return memoView(n,time,state);
    const agreed=n.status==='decision',original=agreed&&p.notes.find(x=>x.confirmed===n.id);
    const outstanding=original&&remainingAdvice(original);
    return `<article class="note ${n.status}">
      <div class="noteLabel"><strong>${agreed?'已拍板':'已撤回'}</strong>${time}
      ${agreed?`<select class="decisionScope" data-decision="${n.id}" aria-label="决定的使用范围">${jobOptions(p,n.scope)}</select>${btn('retire','撤回决定','bare',n.id)}`:''}</div>
      ${dialogue(n.text)}
      ${n.open&&agreed?'<p class="leadQuestion">留待讨论　'+esc(n.open)+'</p>':''}
      ${agreed&&(original||n.from)?'<div class="tools">'+btn('reviewDecision','修改拍板','bare mini',original?.id||n.id)+
        (outstanding?btn('reviewJobs','核对并派发 · '+outstanding,'primary mini',original.id):
          n.from&&n===p.notes.at(-1)?btn('afterDecision','拟下一步问题','outline mini',n.id):'')+'</div>':''}</article>`;
  }).join('');
  return `<div class="noteWrap">${p.goal?`<section class="goal"><div>${icon('flag',15)} 创作意向 ${btn('goal','编辑','bare')}</div>${line(p.goal)}</section>`:btn('goal',icon('plus')+' 补充构想','bare')}
    ${notes}${!p.notes.length?'<div class="startOptions">'+(p.refs.some(t=>t.selected)?btn('guideText','填入示例','outline mini'):btn('pickSource',icon('book',16)+' 挑选资料','outline mini')+btn('guideText','填入示例','bare mini'))+'</div>':''}</div>`;
}
export function rightPane(env,p,state){
  const view=state.tab,run=p.run,inputs=active(p)||(!todo(p).length&&run)?run.inputs:packet(env,p);
  const discussion=view==='notes'?summaryWindow(p):null;
  const summary=discussion&&summaryLabel(p,discussion);
  const list=inputs.items;
  const key=list.some(j=>j.job===state.peek)?state.peek:'';
  return `<section class="rightPane" data-page="desk">
  <div class="paneTitle" id="rightTitle"><div class="subtabs">
  ${[['notes','讨论与手记'],['lead','统筹视角'],['work','工作视角']].map(([k,t])=>btn('tab',t,'',k,'aria-pressed="'+(view===k)+'"')).join('')}</div>
  ${discussion?btn('summarize',summary||'总结讨论','bare mini summaryLaunch','',summary?'':'disabled'):''}
  </div>
  ${view==='work'&&list.length?`<div class="viewTools"><select aria-label="查看指定工作" id="peek">${opt('','本单全部',key)}${list.map((j,i)=>opt(j.job,(i+1)+' · '+j.name+' / '+j.path.at(-1),key)).join('')}</select></div>`:''}
  <div class="scroller reading" data-scroll="${view}">${view==='notes'?journalView(p,state,discussion):view==='lead'?leadView(env,p,state):workerView(inputs,key,inputs===run?.inputs?'确认的工作单':'写手将收到',inputs===run?.inputs?run:null)}</div>
  ${view==='notes'?`<div id="leadStatus" role="status" hidden><span></span>${btn('receipt','查看接收','bare mini','','hidden')}</div><form id="memo" class="composer"><textarea aria-label="提问或手记" name="memo" rows="2" placeholder="写下问题或手记…" required>${esc(state.memo)}</textarea><div class="actions"><div>${btn('decision',icon('flag',15)+' 拍板','ghost mini')}<button class="ghost mini" type="submit" title="保存为手记，下次提问时随讨论发送">${icon('note',15)} 加入讨论</button></div>${btn('models',receivedAs('lead')==='stream'?'流式':'非流式','bare mini leadMode','lead','title="设置统筹接收方式"')}${btn('consult',icon('send',15)+' 问统筹','primary mini','','title="'+esc(selected('lead')||'先选择统筹连接')+'"')}</div></form>`:''}
  </section>`;
}

export const modeName=modeText;
export function receiving(p){
  const run=p.run;
  if(!active(p))return null;
  return run.entries.find(e=>e.code===run.partial)||run.entries.find(e=>!e.pending&&!run.committed.includes(e.code)&&!run.issues?.[e.code]&&!p.conflicts.some(c=>c.job===e.job&&c.runId===run.id));
}
export function writerPhase(p,r){
  if(r?.saving)return '保存中';
  if(r&&!r.receipt)return '准备派发';
  if(r&&!r.code)return '本批收尾';
  if(r?.words||r?.flow?.kind==='答复')return r.partial?'接收中':'待收齐';
  if(r?.thinking||r?.flow?.kind==='思考')return '思考中';
  return (r?.currentMode||p.run.mode)==='whole'?'整批等待':'等待回复';
}
export function liveStatus(p,r){
  const n=todo(p).length,run=p.run;
  if(active(p)){
    const entry=r?run.entries.find(e=>e.code===r.code):receiving(p);
    const elapsed=Math.max(0,Math.floor((Date.now()-(r?.since??run.started))/1000));
    const flow=r?.receipt&&r.code&&!r.saving&&flowText(r.flow);
    const label=flow||writerPhase(p,r);
    return (entry?entry.name+' · ':'')+label+' · '+elapsed+' 秒';
  }
  const waiting=awaitingReview(p).size;
  if(waiting)return '回稿待审 '+waiting+' 项';
  if(!n)return p.jobs.length?'全部完成':'';
  const {resume,jobs}=nextBatch(p);
  if(!jobs.length)return '暂不派 '+n+' 项';
  if(resume&&run?.state==='paused'){
    const why=run.pauseReason?.split(/[。，]/)[0]||'';
    return '已暂停 · '+(why&&why!=='已暂停'?why+' · ':'')+(jobs.find(j=>j.id===run.entries.find(e=>e.code===run.partial)?.job)?.name||jobs[0].name);
  }
  if(resume&&run?.state==='partial')return jobs.length+' 项未收齐';
  return '已存 '+jobs.length+' 项，尚未派发';
}
export function progressCount(env,p){
  return p.jobs.length?(p.jobs.length-todo(p).length)+' / '+p.jobs.length:'已建 '+env.current(p).length+' 处';
}
function jobRows(env,p,rows,places,proposed){
  const parents=new Map(places.map(r=>[r.id,r.name]));
  return `<ol class="orderItems" data-scroll="${proposed?'assignment':'results'}" aria-label="${proposed?'待确认的工作':'本工程已存地点'}">${rows.map((j,i)=>{
    const parent=isTerm(j)?termLocation(p,j.term).slice(2).join(' / '):parents.get(j.parentId)||env.basePlace(j.parentId)?.name||p.boardName||'未设归属';
    const type=proposed?workLabel(j):categoryName(env,p,j)+(j.exclusiveEntries?.length?' · 专属 '+j.exclusiveEntries.length:'');
    const cells=`<span>${String(i+1).padStart(2,'0')}</span><b>${proposed?'<span class="shortJobKind">'+(isTerm(j)?workLabel(j):isSlice(j)?'切片':'地点')+' · </span>':''}${esc(j.name)}</b><span>${esc(parent)}</span><span>${esc(type)}</span>${proposed?icon('edit',14):''}`;
    return '<li>'+btn(proposed?'proposal':'details',cells,'orderItem',j.id,'title="'+esc(j.name+' · '+parent+' · '+type)+'"')+(proposed?'':editSaved(j))+'</li>';
  }).join('')}</ol>`;
}
export function dock(env,p,state,writer){
  const {resume,jobs,instruction}=nextBatch(p),n=jobs.length,total=p.jobs.length,done=total-todo(p).length,unread=p.conflicts.filter(c=>!c.seen).length;
  const run=active(p),pending=n&&!run,places=env.current(p),retry=pending&&state.recovery;
  const status=`<strong>工程进度</strong><span class="count" title="${total?'已完成的工作数 / 工程全部工作数':'本工程已存的地点数'}">${progressCount(env,p)}</span>
    ${total?`<span class="meter"><i style="width:${100*done/total}%"></i></span>`:''}
    <span class="what" data-status>${retry?'可补收 '+retry.count+' 项':esc(liveStatus(p,writer))}</span>${unread?pill(unread+' 待比对','orange'):''}${icon('up',14)}`;
  const mode=state.mode;
  const compact=matchMedia('(max-width:912px), (max-height:540px)').matches;
  const check=`<div class="orderHead"><span></span><span>${pending?'名称':'表面名'}</span><span>${pending&&jobs.some(isTerm)?'写入位置':'所属地区或地点'}</span><span>${pending?'工作类型':'点位分类'}</span></div>`;
  let action;
  if(retry){
    action=btn(retry.id?'receipt':'progress',icon('paper',15)+(retry.id?'核对原稿':'分次核对原稿')+' · '+retry.count+' 项','orderLink confirmLink',retry.id);
  }else if(pending&&compact){
    action=btn('order',(resume?'续做':'工作指令')+' '+n+icon('up',14),'orderLink confirmLink');
  }else if(pending){
    action=`<div class="approval">
      <div class="orderTools">
        <strong>${icon('paper',16)}${resume?'只续未完':'工作指令'}<span>${n} 项</span></strong>
        <span class="taskText" title="${esc(instruction)}">${esc(instruction)}</span>
        <select id="mode" aria-label="收稿方式" title="${esc(modeName[mode])}">${Object.entries(modesFor({mode:new Set(jobs.map(writerRole)).size>1?'separate':'stream'})).map(([m,v])=>opt(m,v.split(' · ')[0],mode)).join('')}</select>
        ${btn('order',icon('paper',15)+(resume?'核对续做':'核对派发')+' · '+n+' 项','primary mini')}
      </div>
      <div class="orderPreview">${check}${jobRows(env,p,jobs,places,true)}</div>
    </div>`;
  }else if(run){
    action=btn('order',icon('paper',16)+'本单 '+p.run.entries.length+' 项'+icon('up',14),'orderLink')+
      btn('pause',icon('pause',14)+'暂停','pauseLink');
  }else if(awaitingReview(p).size){
    const {run,entry}=pendingRows(p)[0];
    action=btn('viewRevision','核对改稿'+icon('up',14),'orderLink confirmLink',run.id+'/'+entry.code);
  }else if(todo(p).length){
    action=btn('order','恢复派发'+icon('up',14),'orderLink');
  }else if(p.run){
    action=btn('order',icon('paper',16)+'查看本单'+icon('up',14),'orderLink');
  }else action='';
  const results=!pending&&places.length?`<div class="results"><div class="resultHead">工程地点 <span>${places.length} 处</span></div>
    ${check}${jobRows(env,p,places.slice().reverse(),places,false)}</div>`:'';
  return `<footer class="dock${total?' hasJobs':''}${pending?' pending':''}${run?' running':''}${run&&(writer?.currentMode||p.run.mode)!=='whole'?' streaming':''}${unread||resume&&!run?' attention':''}">
    <div class="footLeft">${results}${btn('progress',status,'progress')}${action}</div>
    ${btn('sources',icon('book',17)+'<b>资料速览</b><small>已选 '+p.refs.filter(r=>r.selected).length+' 条　拍板 '+p.notes.filter(n=>n.status==='decision').length+' 条</small>'+icon('up',15),'refsLink')}
  </footer>`;
}
export function projectTools(env,p,state){
  const back=state.directory;
  return btn('directory',icon(back?'back':'layers',17)+(back?' 收起目录':' 工程目录<span class="toolCount">'+env.current(p).length+'</span>'),'ghost mini','','aria-expanded="'+back+'"')+
   (p.amends?'':'<div class="tools">'+btn('batch',icon('batch',16)+' 批量建点','outline mini')+(back&&env.current(p).length+todo(p).length>0?btn('new',icon('plus',16)+' 新增地点','primary mini'):'')+'</div>');
}
export function workspace(env,p,state,writer){
  return header(p)+`<div class="workspace" data-panel="${state.page}">
    <div class="duo">
     <section class="placePane" data-page="places">
       <div id="projectTools" class="paneTitle" hidden>${projectTools(env,p,state)}</div>
       <div class="nativePane">
         <iframe id="work" title="本工程的地点与地图"></iframe>
         <div id="directory" hidden></div>
       </div>
     </section>
     ${rightPane(env,p,state)}
    </div>${dock(env,p,state,writer)}
  </div>`;
}
export function paths(env,p,selected,except=''){
  const local=env.current(p).filter(row=>row.id!==except);
  const label=(r,from)=>r.id.startsWith('@job:')?'待建 · '+r.name:pathOf(env,p,r.id).slice(from).join(' / ');
  if(p.boardName){
    const value=selected===null?'@root':selected;
    return (!value?'<option value="" selected>请选择所属地区或地点</option>':'')+opt('@root','板块顶层 · '+p.boardName,value)
      +local.map(r=>opt(r.id,label(r,1),value)).join('');
  }
  const geo=[...new Set([...sitesOf(p).map(r=>r.parent),...todo(p).map(r=>r.parentId),selected])].filter(id=>id&&env.basePlace(id)&&!local.some(r=>r.id===id));
  return (!selected?'<option value="" selected>请选择所属地区或地点</option>':'')+
    (local.length?'<optgroup label="本工程">'+local.map(r=>opt(r.id,label(r,-4),selected)).join('')+'</optgroup>':'')+
    (geo.length?'<optgroup label="本体地点">'+geo.map(id=>opt(id,env.geoPath(id).join(' / '),selected)).join('')+'</optgroup>':'')+
    '<option value="_search">查找其他地区或地点…</option>';
}
export const tags={lead:'仅统筹',all:'统筹与全部工作'};
export function jobOptions(p,val,{allowAuto=false}={}){
  const {auto,ids}=scopeTargets(val);
  const pending=todo(p);
  const count=pending.filter(j=>ids.includes(j.id)).length;
  if(auto&&(!allowAuto||!count))val=allowAuto?'auto':'lead';
  const choices=p.jobs.map((j,i)=>({j,i})).filter(({j})=>!delivered(j)||j.id===val);
  const automatic=allowAuto?opt('auto','按单随附',val)+(auto&&count?opt(val,'按单随附 · 已随 '+count+' 项',val):''):'';
  const multi=!auto&&ids.length>1?opt(val,count?'另随指定的 '+count+' 项':'指定项目均已存',val):'';
  const pick=pending.length?opt('_choose','指定项目…',val):'';
  return automatic+multi+Object.entries(tags).map(([k,v])=>opt(k,v,val)).join('')+pick+choices.map(({j,i})=>opt(j.id,'另随 '+(i+1)+' · '+j.name+(delivered(j)?'（已存）':''),val)).join('');
}
