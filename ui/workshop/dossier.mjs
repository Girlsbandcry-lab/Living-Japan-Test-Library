// HD-STUDIO-DOSSIER · 卷宗与补查按同一份已载入目录取数，编号只属于当前提问。
import {projectClocks} from './calendars.mjs';
import {leadReceipts} from './ledger.mjs';
import {sitesOf} from './sites.mjs';
import {eventReading} from './term-work.mjs';
import {placeDirectory} from './research-places.mjs';
import {materialDirectory,materialLetter,materialChildren,materialBody} from './research-materials.mjs';
import {lines,brief,mark,belongs,note,section,sourceTitle,workTitle,mailDrafts,conditions,draftMark,copies,builtInDetail} from './lead-directory.mjs';

export function orderState(p,jobs,awaiting=[]){
  const runs=new Map(),pending=new Set([...jobs.map(j=>j.id),...awaiting]);
  for(const run of [...(p.history||[]).filter(r=>r.entries?.some(e=>e.pending)),p.run]){
    for(const entry of run?.entries||[])runs.set(entry.job,{entry,run});
  }
  return job=>{
    if(job.held)return '暂不派';
    const {entry,run}=runs.get(job.id)||{};
    if(!entry)return '待派单';
    if(entry.waiting)return '已收待上级';
    const sent=run.requested?.includes(entry.code);
    if(!sent&&entry.requires?.some(id=>pending.has(id)))return '待上级';
    if(run.issues?.[entry.code])return sent?'已派待核':'未派待核';
    if(run.state!=='running')return '待续做';
    return sent?'已派待收':'待派单';
  };
}
const layers={IN:'场馆与店铺',EX:'街区与户外',TN:'天气与环境',EV:'节庆与活动'};

// HD-CATALOG-FIRST-LETTER · 先给原有地点和顶层目录编号，再补与选址、提问最相关的支路。
function nearSites(dir,sites,visible){
  const focus=new Set();
  for(const {parent,anchor} of sites){
    if(parent)focus.add(parent);
    for(const row of dir.chain(dir.get(anchor))){
      if(row.isAdministrative||row.kind==='life_area'&&row.livingAreaRole==='large')focus.add(row.id);
    }
  }
  const groups=[];
  for(const id of focus){
    if(!visible.has(id))continue;
    const children=dir.below(id);
    groups.push(children.filter(r=>!visible.has(r.id)&&(children.length<=80||r.kind==='life_area'||dir.below(r.id).length)));
  }
  // 多处选址轮流补，不能让第一片区占完预览。
  let left=6000;
  for(let i=0;groups.some(list=>i<list.length);i++)for(const list of groups){
    const row=list[i];
    if(!row)continue;
    const size=row.name.length+dir.intro(row.id).length+dir.nature(row).length+24;
    if(size>left)return;
    visible.add(row.id);left-=size;
  }
}
function placeBook(p,codes,dir,{listed,first},expansion){
  const clocks=projectClocks(p),calendars=new Map(),coverage=[],locations=[],byId=new Map();
  const sites=sitesOf(p);
  const selected=new Set([...(dir.board?[null]:[]),...listed,...sites.flatMap(s=>[s.parent,s.anchor]).filter(Boolean),...dir.project.keys()]);
  const {places:visible,placeFull}=expansion;
  for(const id of selected){
    for(const row of dir.chain(dir.get(id)))if(!dir.ancestors.has(row.id))visible.add(row.id);
  }
  if(first&&!p.amends)nearSites(dir,sites,visible);
  function add(id){
    if(!visible.has(id)||byId.has(id))return;
    const row=dir.get(id);
    const built=dir.project.get(id),base=built?undefined:row;
    const alias=codes.issue('P',id,row.name,{builtin:id!=null&&!built});
    const parts=dir.chain(row).map(n=>n.name);
    const clock=clocks(id);
    if(!calendars.has(clock.id))calendars.set(clock.id,{title:'历法 '+(calendars.size+1),clock});
    const pieces=(built?.exclusiveEntries||[]).filter(e=>e.id&&!e.withdrawn&&!e.stateOnly).map(entry=>({
      entry,alias:codes.issue('E',entry.id,entry.title,{placeId:id,sliceId:entry.id})
    }));
    const item={id,alias,parts,path:parts.join(' / '),built,base,clock,calendar:calendars.get(clock.id).title,
      kind:dir.nature(row),pieces,full:placeFull.has(id),contextOnly:dir.ancestors.has(id)||dir.contextOnly.has(id)};
    locations.push(item);byId.set(id,item);
  }
  selected.forEach(add);
  visible.forEach(add);
  if(!calendars.size)calendars.set('board',{title:'板块历法',clock:clocks(null)});
  return {locations,calendars,coverage,byId};
}

function placeExample(byId,dir){
  const label=item=>mark(item.alias)+' '+item.parts.at(-1);
  const children=item=>dir.below(item.id).map(r=>byId.get(r.id)).filter(Boolean);
  const shared=[...byId.values()].find(item=>item.pieces.length&&children(item).length);
  if(shared){
    const child=children(shared)[0],piece=shared.pieces[0];
    return '本封的 '+label(child)+' 和 '+mark(piece.alias)+' '+piece.entry.title+' 都标 (属'+shared.alias+')。'+
      label(shared)+' 的直属地点只数 P，'+piece.entry.title+' 是本处的专属切片。';
  }
  const rows=[...byId.values()].sort((a,b)=>Number(!!b.built)-Number(!!a.built));
  for(const item of rows){
    if(item.id==null)continue;
    const parent=byId.get(dir.parent(dir.get(item.id)));
    const upper=parent&&byId.get(dir.parent(dir.get(parent.id)));
    if(upper)return '看本封的 '+label(item)+'。它标 (属'+parent.alias+')，直属 '+label(parent)+'。再看 '+
      mark(parent.alias)+' 的 (属'+upper.alias+')，就能往上找到 '+label(upper)+'。';
  }
}

function placeLines(p,codes,dir,{byId,calendars,coverage},expansion,labels){
  const {drafts}=expansion.context(),{places:visible,branches,order,placeFull}=expansion;
  const directory=[],texts=[],sites=sitesOf(p);
  const built=[...byId.values()].filter(t=>t.built);
  const hasBase=[...byId.values()].some(t=>t.base&&t.id!==null);
  const slices=built.some(t=>t.pieces.length);
  const board=sourceTitle(p),work=workTitle(p);
  const what=slices?'地点和专属切片':'地点';
  if(p.amends)directory.push(note('这里只列本次增补可处理的地点和专属切片，沿用原归属。'));
  else if(hasBase)directory.push(note(built.length?
    work+'已建的'+what+'都标有「本工程」。其余地点由'+board+'自带，可作上级。只有本工程的内容可以交办改写。':
    '以下地点均由'+board+'自带，可作新地点的上级，不能直接改写。'+work+'在本封所列范围内还没有自建地点。'));
  else if(built.length)directory.push(note(work+'已建的'+what+'标有「本工程」。'));
  let comparing=false;
  function render(item,depth,parent='',common=''){
    const {id,alias,path,parts,built,kind,clock,pieces,contextOnly}=item;
    const prefix='  '.repeat(depth),kids=dir.below(id),shown=kids.filter(r=>visible.has(r.id));
    const ranked=order.get(id);
    if(ranked){
      const positions=new Map(ranked.map((id,i)=>[id,i]));
      shown.sort((a,b)=>(positions.get(a.id)??Infinity)-(positions.get(b.id)??Infinity));
    }
    const row=dir.get(id),state=drafts.place(id),review=state?.pending;
    const full=item.full=placeFull.has(id),reading=full?dir.reading(row):{};
    const left=kids.length-shown.length,branch=left&&branches.get(id);
    const counts=kids.length&&(contextOnly?'当前范围直属 '+kids.length+' 处，仅供定位':
      left&&shown.length?'已列 '+shown.length+' 处，另 '+left+' 处未展开':!left?'直属 '+kids.length+' 处':'');
    const scope=dir.unloaded.has(id)?(contextOnly?'仅有行政目录，仅供定位':'区内地点表未载入'):'';
    const category=!p.amends&&codes.find('C',row.typeId||row.materialTypeId);
    const type=kind&&kind!==common?(category?mark(category)+' ':'')+kind:'';
    const status=built&&'本工程·'+draftMark(state,!!reading.body,built.body?'已写(未展开)':'待写常驻');
    const changed=review&&[review.summary&&'一句话介绍',review.body&&'常驻正文'].filter(Boolean).join('、');
    const name=mark(alias)+' '+belongs(parent)+(depth?parts.at(-1):path)+(kids.length?'/':'')+(left&&!shown.length?' (+'+left+')':'');
    const info=brief([name,id===p.parent&&id&&'默认上级',sites.some(s=>s.anchor&&s.anchor===id)&&'附近地标参考',
      type,scope,status,changed&&changed+'有回稿待确认',reading.notice,calendars.size>1&&item.calendar,!branch&&counts]);
    const intro=dir.intro(id);
    labels.set(alias,info+(intro?'｜'+intro:''));
    directory.push(prefix+labels.get(alias));
    coverage.push({id:'p:'+(id??''),place:id,path,total:kids.length,shown:shown.length,stat:kids.length?'直属 '+kids.length+' 处':''});
    if(full){
      const attrs={对象:alias,上级:parent,路径:path,分类:category,来源:!built&&'自带'};
      if(review?.summary)copies(texts,'一句话介绍',attrs,built.summary,state,'summary');
      copies(texts,'常驻正文',attrs,reading.body,state,'body');
      if(review)comparing=true;
    }
    for(const {entry,alias:code} of pieces){
      const piece=drafts.piece(id,entry.id),condition=conditions(entry,clock.active.calendarSpec);
      labels.set(code,brief([mark(code)+' '+belongs(alias)+entry.title,condition,
        '本工程·'+draftMark(piece,full&&entry.body,entry.body?'已写(未展开)':'待写'),piece?.pending&&'有回稿待确认']));
      directory.push(prefix+'  '+labels.get(code));
      if(full){
        copies(texts,'专属切片',{对象:code,上级:alias,路径:path+' / '+entry.title,条件:condition},entry.body,piece,'sliceBody');
        if(piece?.pending)comparing=true;
      }
    }
    if(branch)directory.push(prefix+'  （'+branch+'，另 '+left+' 处未展开）');
    const kinds=new Map();
    for(const r of shown){
      const child=byId.get(r.id);
      if(!child.built&&child.kind&&!codes.find('C',r.typeId||r.materialTypeId))kinds.set(child.kind,(kinds.get(child.kind)||0)+1);
    }
    const repeated=[...kinds].find(([,n])=>n>=5&&n>shown.length/2)?.[0];
    if(repeated)directory.push(prefix+'  '+note(alias+' 直属地点中，未另列类型的均为「'+repeated+'」。'));
    for(const row of shown){
      const sub=byId.get(row.id);
      render(sub,depth+1,alias,sub.built?'':repeated);
    }
  }
  for(const id of visible)if(!visible.has(dir.parent(dir.get(id))))render(byId.get(id),0);
  return lines(['# 地点说明',
    p.amends?'P 是本次可增补的地点编号。同名请核对本轮编号与路径。':
      'P 是地点编号，可以指片区、街区、车站这样的单点，也可以指室内空间。一间教室能独立成景，就可以单列为校舍的下级地点。',
    'E 是附在某个 P 上的专属切片，写同一地点在特定情形下的变化，不另占一处地点。',
    !p.amends&&lines(['## 上级与下辖',
      '缩进一层就是下一级，括号里「属」后面的编号指向直属上级。同一上级下的地点是同级，彼此未必相通。同名时逐级核对路径，再用本轮编号区分。',
      placeExample(byId,dir),
      '名称末尾的 / 表示还有下级地点。「直属」只数下一层 P，不计更深的地点和 E。(+N) 表示还有 N 处直属地点未列出。']),
    '## 焦点与专属切片',
    '常驻正文写平时的样子。扩展根据剧情线索投票，一次至多选出一处焦点地点，也可能只认到片区或没有选中地点。地点并列不会让它们的正文一起出现。',
    '只有所属 P 成为焦点，才逐一判断它的 E。有场内词时，本次停留中读到其中任意一个即可。另设的时段、天气等条件也要同时满足。只设条件的切片无需提词，多片可以同时生效。',
    section('地点目录',visible.size?lines(directory):'（暂无地点）'),
    texts.length&&section('地点已展开正文',lines([note('与地点目录同序，先上级后下级，先常驻后专属切片。'+
      (comparing?'同一对象同一栏有待审回稿时，先列现稿，再列待审回稿。未改动的栏目只列现稿。':'')),...texts]))]);
}
function leadOnlyLabel(t,main){
  if(!t.leadOnly)return '';
  const days=Number(main.leadDays),date=main.schedule?.trim();
  if(main===t||main.kind!=='event'||!date||!Number.isInteger(days)||days<1||days>15)return '仅预热时使用';
  const start=/^\d{1,2}月\d{1,2}日$/.test(date)?date:'每段会期开始';
  return '仅预热，限'+start+'前的 '+days+' 天，不含会期';
}
function termDetail(row,source,locations){
  const t=row.article;
  if(!t)return '';
  const main=t.baseId?source.terms.find(x=>x.id===t.baseId)||t:t;
  const region=source.regions.find(x=>x.id===main.regionId);
  const area=region?.path.join(' / ')||'不限地区';
  if(row.category)return main.regionId&&main.regionId!=='@any'?area:'';
  const venue=main.venueId&&locations.find(x=>x.id===main.venueId);
  const event=main.kind==='event';
  const weather=t.weatherTypes?.length&&source.weatherFor(main.regionId);
  return brief([!row.slice&&area,!row.slice&&venue&&'会场 '+mark(venue.alias)+' '+venue.parts.at(-1),
    !row.slice&&event&&main.schedule&&'会期 '+main.schedule.replaceAll('\n','、'),
    !row.slice&&event&&main.schedule&&(+main.leadDays>0?'提前 '+main.leadDays+' 天预热':'不预热'),
    !row.slice&&event&&eventReading(main),leadOnlyLabel(t,main),
    t.keywords?.length&&'激活词：'+t.keywords.join('、'),
    (t.startTime||t.endTime)&&(t.startTime||'不限')+' 至 '+(t.endTime||'不限'),
    weather&&'天气：'+t.weatherTypes.map(k=>weather.find(w=>w.id===k)?.name||'待核对').join('、')]);
}

function totals(row){
  const children=materialChildren(row);
  if(!children.length||row.entry)return {folders:0,entries:Number(!!(row.entry||row.category))};
  let folders=0,entries=0;
  for(const child of children){
    const sub=totals(child);
    folders+=sub.folders;
    if(!child.entry&&(!child.category||materialChildren(child).length))folders++;
    entries+=sub.entries;
  }
  return {folders,entries};
}
function folded(row){
  if(row.entry||!materialChildren(row).length)return '';
  const {folders,entries}=totals(row);
  return '/ (+'+[folders&&folders+'夹',entries&&entries+'条'].filter(Boolean).join(', ')+')';
}

function relevantFolders(p,question,materials){
  const roots=materials.roots.filter(row=>row.builtin&&materialChildren(row).length);
  if(!roots.length)return [];
  const normalize=s=>String(s||'').normalize('NFKC').toLowerCase();
  const ask=normalize(question);
  const related=/(?:地点|地区|片区|地标|目录|场所|设施|归属|分类|词条|天气|活动|周边|选址|布局|动线|位置|路线|场景|构想|规划)/.test(ask);
  const intent=related?normalize([p.goal,p.title].filter(Boolean).join('\n')):'';
  const counts=new Map(),direct=new Map(),fallback=new Map();
  const number=/[\d一二三四五六七八九十百千万〇零两]/;
  for(const root of roots){
    const visit=row=>{
      const name=normalize(row.name),seen=new Set();
      if(name.length>=2&&ask.includes(name))direct.set(root,1000+name.length);
      // 从目录实际名称取片段，每个名称只计一次，不从「二十一点」截出「一点」。
      for(const part of name.match(/[\p{L}\p{N}]+/gu)||[])for(let i=0;i<part.length-1;i++){
        if(i&&number.test(part[i-1])&&number.test(part[i]))continue;
        for(let n=2;n<=5&&i+n<=part.length;n++){
          const word=part.slice(i,i+n);
          if(!ask.includes(word)&&!intent.includes(word))break;
          if(seen.has(word))continue;
          seen.add(word);
          if(!counts.has(word))counts.set(word,new Map());
          const hits=counts.get(word);
          hits.set(root,(hits.get(root)||0)+1);
        }
      }
      for(const child of materialChildren(row))visit(child);
    };
    visit(root);
  }
  for(const [word,hits] of counts){
    const total=[...hits.values()].reduce((n,m)=>n+m,0);
    for(const [root,n] of hits){
      const top=normalize(root.name).includes(word);
      if(word.length===2&&!top&&(n<3||n===3&&hits.size>1))continue;
      if(hits.size>3&&n*2<total&&!(top&&n>=5&&hits.size<=6))continue;
      const scores=ask.includes(word)?direct:fallback;
      const score=(word.length-1)*(n+(top?6:0))/hits.size;
      scores.set(root,Math.max(scores.get(root)||0,score));
    }
  }
  return [...(direct.size?direct:fallback)].sort((a,b)=>b[1]-a[1]).slice(0,2).map(([root])=>root);
}
function termBook(env,p,codes,materials,locations,expansion,question,labels){
  if(!materials)return null;
  const {source,terms,roots}=materials;
  const shown=new Set(),types=[],articles=[];
  const regions=source.regions.map(r=>({...r,location:locations.find(x=>(x.id||'@any')===r.id)}));
  function issue(r){
    expansion.materials.add(r.id);
    const kind=materialLetter(r),alias=codes.issue(kind,r.entityId,r.name,{builtin:r.builtin});
    if(shown.has(alias))return alias;
    shown.add(alias);
    if(r.builtin&&r.category){
      const type=env.typeById?.get(r.typeId);
      types.push({alias,id:r.typeId,name:r.name,layer:r.layer,builtin:true,
        selectable:!!type&&type.selectable!==false&&r.selectable!==false});
    }else if(r.builtin&&r.entry)articles.push({alias,id:r.entityId,title:r.name,builtin:true,kind:r.layer==='TN'?'nature':'event'});
    return alias;
  }
  // 工程分类、正文和条件片沿用作者保存的次序，树的显示顺序不改变同轮编号。
  for(const t of p.materials?.types||[])codes.issue('C',t.id,t.name);
  for(const t of terms)if(t.kind!=='category')codes.issue('T',t.id,t.sliceLabel||t.title);
  for(const t of source.types)types.push({...t,alias:codes.find('C',t.id)});
  for(const t of terms)articles.push({...t,alias:t.kind==='category'?codes.find('C',t.typeId):codes.find('T',t.id)});
  if(question){
    const focus=relevantFolders(p,question,materials);
    if(focus.length){
      for(const key of Object.keys(layers))for(const r of roots)if(r.builtin&&r.layer===key)issue(r);
      const queue=focus.flatMap(materialChildren);
      let budget=6000;
      for(const row of queue){
        budget-=row.name.length+24;
        if(budget<0)break;
        expansion.materials.add(row.id);
        queue.push(...materialChildren(row));
      }
    }
  }
  const {drafts}=expansion.context();
  const japan=p.mapId==='japan',board=sourceTitle(p),work=workTitle(p);
  const output=['# 四大词条系统说明',
    '- 场馆与店铺归纳同类设施的格局和用法，例如学校的图书室、车站的候车厅。',
    '- 街区与户外归纳一类街区或露天空间的共同面貌，例如商店街、河岸和公园。',
    '- 天气与环境写在某个地区、季节或时段，天光、气候和周围景象怎样变化。',
    '- 节庆与活动写特定事件何时、何地举行，准备期间和正式活动各有什么场面。',
    '前两套用 C 标记分类，分类可有通用正文。后两套用 D 标记目录夹，夹本身没有正文。T 标记主词条或它的条件切片。',
    '名称末尾的 / 表示还有下级或切片。括号内的 + 表示尚未展开的数量。'+(roots.some(r=>r.builtin)?'板块包自带的内容可以沿用，不能直接改写。':''),
    '具体位置和上下级归属见〈地点〉。分类说明同类场所的共性，无法据此判定某处的规模或布局。'];
  const guide={
    IN:'可为同类场馆或店铺共写一篇通用正文。地点有自己的常驻正文时，优先用本处的稿。缺常驻时，先找所属分类的通用正文。没有适用的，再沿上级分类逐层找。',
    EX:'街区与户外也按本类、上级分类的顺序查找通用正文。归类不会改变地点的上级。分类的通用正文可与该地点的一句话介绍一起出现。',
    TN:lines(['查阅主词条时，已有的切片正文一起展开，便于对照。实际取用时，切片沿用主条的地区和激活词，时刻和天气按各片分别判断。',
      japan?'适用范围看条目所列地区。一个气候区可能跨越多个区县，不能按工程落点缩小范围，也不能自行限定为室外。':'适用范围看条目所列地区和当地历法。']),
    EV:lines(['设计活动时，分开考虑“何时举办”和“怎样带出正文”。会期标明举办日期。要不要按日期自动带出、是否需要指定场馆或激活词，另看该活动的设置。',
      '活动切片沿用主条的地区、场馆、会期和取用方式。跨夜时核对时段归属哪天。预热期优先取适用的准备稿，没有时仍可能带出主稿。',
      japan&&roots.some(r=>r.builtin&&r.layer==='EV')&&board+'自带的活动未另标地区时适用全国。按会期判断时，还要核对星期和场次。标为「参考」的时段和天气只供写作。'])
  };
  const subjects={IN:'场馆与店铺分类',EX:'街区与户外分类',TN:'环境词条',EV:'活动'};
  const spec=projectClocks(p)(null).active.calendarSpec;
  // 自建分类单独列在工程组中。上级的官方编号须实际出现在本封目录中。
  if(materials.attached.size){
    for(const r of roots)if(r.builtin)issue(r);
    for(const upper of materials.attached.keys())for(let r=upper;r;r=r.parent)issue(r);
  }
  for(const [key,label] of Object.entries(layers)){
    const top=roots.filter(r=>r.layer===key),own=top.filter(r=>!r.builtin),base=top.filter(r=>r.builtin);
    const directory=[],texts=[];
    function render(row,depth){
      const number=issue(row),parent=row.parent&&codes.find(materialLetter(row.parent),row.parent.entityId);
      const prefix='  '.repeat(depth),name=mark(number)+' '+belongs(parent)+row.name;
      const children=materialChildren(row),visible=children.filter(r=>!r.builtin||expansion.materials.has(r.id));
      const marker=visible.length?'/'+(visible.length<children.length?'（另 '+(children.length-visible.length)+' 项未展开）':''):folded(row);
      const state=drafts.term(row),body=expansion.materialFull.has(row.id)&&materialBody(row);
      const detail=row.builtin?row.entry&&builtInDetail(row,materials.library,spec):termDetail(row,source,locations);
      const origin=!row.builtin&&row.parent?.builtin&&'上级为自带 '+mark(parent)+' '+row.parent.full;
      const status=row.builtin?body&&'已展开':draftMark(state,body,row.body?'已写(未展开)':row.category?'仅分类':'待写');
      const school=japan&&row.builtin&&key==='EV'&&!row.entry&&row.name==='教育与校园生活';
      const childrenInProject=materials.attached.get(row);
      labels.set(number,brief([name+marker,origin,row.slice&&'条件切片',detail,status,state?.pending&&'有回稿待确认',
        childrenInProject&&'本工程另设下级 '+childrenInProject.map(r=>mark(codes.find('C',r.entityId))).join('、'),
        school&&!visible.length&&'单凭会期或学校分类不会自动带出']));
      directory.push(prefix+labels.get(number));
      if(school&&visible.length){
        directory.push(prefix+'  '+note('这组活动不会仅因到了会期或地点属于学校分类就自动带出。校内的场所切片另按各自条件判断。'),
          prefix+'  '+note('在本体中，活动启用后，用户当次发言提到标题或所列别称，就能直接带出正文。'),
          prefix+'  '+note('另列「相关地点」的活动，还可由本体识别到的具体地点触发，要同时符合会期和场次安排。'));
      }
      if(body||state?.pending&&expansion.materialFull.has(row.id)){
        const type=row.category?'通用正文':row.slice?'条件切片':'词条正文';
        copies(texts,type,{对象:number,上级:parent,路径:row.full,来源:row.builtin?'自带':'本工程'},body,state,'termBody',detail);
      }
      for(const child of visible)render(child,depth+1);
    }
    const reviewing=materials.rows.some(r=>r.layer===key&&drafts.term(r)?.pending);
    directory.push(note(work+(own.length?'已写入以下':'尚未写入')+subjects[key]+'。'+(reviewing?'待审回稿尚未替换现稿。':'')));
    for(const row of own)render(row,0);
    if(base.length){
      const opened=materials.rows.some(r=>r.layer===key&&r.entry&&r.builtin&&expansion.materials.has(r.id));
      const explain={IN:'',EX:'',TN:opened?'按地区、月份、时段和天气核对已列出的条目。':'本封只列目录夹，未展开夹内词条。',
        EV:'相关地点可能包括场馆附近的车站和街区。'};
      const advice=japan?'先核对已有分类的用途和下级。能沿用就沿用，确需细分时可在合适的自带分类下新建本工程子类。':'';
      directory.push(note(board+'自带以下'+(key==='TN'?'环境资料':key==='EV'?label:subjects[key])+'。'+(explain[key]||advice)));
      for(const row of base)render(row,0);
    }
    output.push(section(label,lines(['## '+label+'说明',guide[key],section(label+'目录',lines(directory)),
      section(label+'已展开正文',lines(texts))])));
  }
  return {p,basePlace:env.basePlace,types,terms:articles,regions,shown,lines:lines(output)};
}

// 自动随附只选完整稿。作者明确点读沿用查阅本身的额度，同题换拍不重新挑选。
function firstDrafts(expansion,focus,question){
  const {dir,materials,drafts}=expansion.context();
  const rows=[],preferred=new Set(focus);
  for(const id of focus){
    const row=dir.project.get(id),owner=row&&dir.parent(row);
    if(dir.project.has(owner))preferred.add(owner);
  }
  const piecesByPlace=new Map(),titles=new Map();
  for(const row of dir.project.values()){
    const pieces=(row.exclusiveEntries||[]).filter(r=>r.id&&!r.withdrawn&&!r.stateOnly);
    piecesByPlace.set(row,pieces);
    for(const piece of pieces)if(piece.title&&question.includes(piece.title))titles.set(piece.title,(titles.get(piece.title)||0)+1);
  }
  for(const [row,pieces] of piecesByPlace){
    const states=[drafts.place(row.id),...pieces.map(r=>drafts.piece(row.id,r.id))];
    const named=pieces.some(r=>titles.get(r.title)===1);
    const rank=states.some(r=>r?.pending)?0:focus.has(row.id)||named?1:preferred.has(row.id)?2:states.some(r=>r?.fresh)?3:4;
    if(rank===4)continue;
    const size=[row,...pieces].reduce((n,r)=>n+(r.body?.length||0),0);
    const changes=states.reduce((n,s)=>n+Object.values(s?.pending||{}).join('').length,0);
    if(size||changes)rows.push({rank,size:size+changes,open:()=>expansion.placeFull.add(row.id)});
  }
  const articles=materials?.rows.filter(r=>!r.builtin&&r.article)||[];
  const matches=articles.filter(r=>r.name&&question.includes(r.name));
  const named=new Set(matches.filter(r=>matches.filter(t=>t.name===r.name).length===1));
  for(const row of articles){
    const state=drafts.term(row);
    const direct=named.has(row);
    const near=named.has(row.parent)||row.children.some(t=>named.has(t));
    const rank=state?.pending?0:direct?1:near?2:state?.fresh?3:4;
    if(rank===4)continue;
    const size=(row.body?.length||0)+(state?.pending?.termBody?.length||0);
    if(size)rows.push({rank,size,open:()=>expansion.materialFull.add(row.id)});
  }
  let room=6000,total=20000;
  for(const {rank,size,open} of rows.sort((a,b)=>a.rank-b.rank)){
    if(size>total||rank>1&&size>room)continue;
    open();total-=size;
    if(rank>1)room-=size;
  }
}

function fresh(env,p,codes,receipts){
  const dir=placeDirectory(env,p),materials=materialDirectory(env,p),drafts=mailDrafts(p,receipts);
  return {
    context:()=>({dir,materials,codes,p,drafts,receipts}),
    places:new Set(),placeFull:new Set(),materials:new Set(),materialFull:new Set(),readRefs:new Set(),
    branches:new Map(),order:new Map(),hitRefs:new Set(),pages:new Set()
  };
}

export function createDossier(env,p,codes,{listed=[],focus=[],question='',expansion,receipts}={}){
  const first=!expansion;
  expansion??=fresh(env,p,codes,receipts||leadReceipts(p,env));
  const {dir,materials}=expansion.context();
  const places=placeBook(p,codes,dir,{listed,first},expansion);
  if(first)firstDrafts(expansion,new Set(focus),question);
  const {locations,calendars,coverage}=places,labels=new Map();
  const book=termBook(env,p,codes,materials,locations,expansion,first&&question,labels);
  const text=placeLines(p,codes,dir,places,expansion,labels);
  const hasChildren=[...dir.all.values()].some(row=>dir.below(row.id).length>0)||!!(dir.board&&dir.below(null).length);
  return {locations,calendars,coverage,placeLines:text,book,ctx:()=>({...expansion.context(),labels}),expansion,
    hasPlaces:!!dir.all.size,hasChildren,hasTerms:!!materials?.roots.length};
}
