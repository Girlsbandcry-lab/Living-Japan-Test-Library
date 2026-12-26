// HD-STUDIO-ORDER-REFERENCES · 先登记本次建议，按上级关系核对，最后按原顺序交给作者。
import {freshId} from './identity.mjs';
import {orderPlan} from './order-plan.mjs';
import {cleanCode} from './round-codes.mjs';

const clean=s=>typeof s==='string'?s.trim():'';
const temporary=key=>/^N[1-9]\d*$/.test(key);
const verbs=new Map([
  ['place','新建地点'],['新增地点','新建地点'],['edit','改写'],['补写地点','改写'],['补充地点','改写'],['改写地点','改写'],
  ['slice','加切片'],['添加专属切片','加切片'],['新增专属切片','加切片'],['专属切片','加切片'],
  ['editSlice','改写'],['修改专属切片','改写'],['改写专属切片','改写']
]);
const kinds=new Map([['新建地点','place'],['新建分类','category'],['新建环境','nature'],['新建活动','event']]);
const previous=new Map([['分类正文','category'],['分类词条','category'],['category','category'],['环境词条','nature'],
  ['天气与环境','nature'],['nature','nature'],['活动词条','event'],['节庆与活动','event'],['event','event']]);
const folderNotice='该代号是纯归类目录夹（本身无正文且不能作为点位分类），请展开选择具体条目或新建本工程条目';
const noCategorySlice='分类通用正文固定为单篇常驻，不设分类切片。局部空间变化请挂在具体地点下加切片，区域气候变化请新建环境词条';
const readonly='自带分类与词条为只读内容。如需补充作品专属设定，请新建本工程分类或词条';
export function visibleItem(snapshot,list,code){
  return snapshot.book?.shown.has(code)&&snapshot.book[list].find(t=>t.alias===code);
}
export {folderNotice};

function identify(node,snapshot){
  const r=node.row,raw=clean(r.动作||r.操作||r.类型);
  const former=/^(环境|活动)(?:词条)?(切片|改稿)$/.exec(raw);
  const legacy=previous.get(raw)||(former&&(former[1]==='环境'?'nature':'event'));
  let action=verbs.get(raw)||raw;
  const oldSlice=raw==='修改专属切片'||raw==='改写专属切片'||raw==='editSlice';
  if(legacy){
    if(legacy==='category'&&r.所属词条)throw Error(noCategorySlice);
    if(r.原稿&&r.所属词条)throw Error('请核对原稿或所属词条的代号');
    action=r.原稿||former?.[2]==='改稿'?'改写':r.所属词条||former?.[2]==='切片'?'加切片':
      legacy==='category'?'新建分类':legacy==='nature'?'新建环境':'新建活动';
  }
  node.action=action;
  let kind=kinds.get(action);
  if(!kind&&!['加切片','改写'].includes(action))throw Error('尚无对应操作，先留待讨论');
  if(r.待定||r.稍后||/待定|下轮|以后|建议|暂缓|暂不/.test(clean(r.状态)))throw Error('先留待讨论');
  if(node.tempCode&&(!temporary(node.tempCode)||!kind))throw Error('请只给新建项填写有效的同单代号');
  if(snapshot.data.增补&&kind)throw Error('这份增补只改已有地点和专属切片。新建地点需要整套改编');
  const id=cleanCode(r.对象||r.原稿||r.片号||r.目标),up=cleanCode(r.上级||r.所属词条||r.目标||r.所属地点||r.所属地区||r.直接上级||r.适用地区);
  if(kind==='category'){
    if(legacy&&r.目标&&r.目标!=='新建分类')node.existingType=cleanCode(r.目标);
    node.up=cleanCode(r.上级||r.分类归属);
  }else if(kind){
    node.up=up;
  }else if(action==='改写'){
    node.object=id;
    if(raw==='改写'&&!/^[PECTD][1-9]\d*$/.test(id))throw Error('改写请在“对象”里填本轮编号，如地点 P2');
    // HD-STUDIO-EDIT-TARGET · 旧片号旁的地点是所属地，旧词条的目标还可能是地区。
    const target=cleanCode(r.目标),piece=/^E[1-9]\d*$/.test(id),parent=piece&&/^P[1-9]\d*$/.test(target);
    const sameDomain=/^[TC][1-9]\d*$/.test(id)&&target[0]===id[0];
    const objects=[r.对象,r.原稿,r.片号,...(!parent&&(!legacy||sameDomain)?[r.目标]:[])].map(cleanCode)
      .filter(code=>/^[PECTD][1-9]\d*$/.test(code));
    if(new Set(objects).size>1)throw Error('改写对象的代号不一致，请核对原稿');
    if(piece){
      const owners=[r.上级,r.所属地点,r.直接上级].map(cleanCode).filter(code=>/^P[1-9]\d*$/.test(code));
      if(parent||oldSlice&&r.片号&&r.目标&&target!==id)owners.push(target);
      if(new Set(owners).size>1)throw Error('原切片与所属地点需要核对');
      node.checkPlace=owners[0];
    }
    if(/^P\d+$/.test(id))kind='edit';
    else if(/^E\d+$/.test(id))kind='editSlice';
    else if(!snapshot.data.增补){
      if(/^D\d+$/.test(id))throw Error(folderNotice);
      const term=visibleItem(snapshot,'terms',id);
      if(term?.builtin||snapshot.codeBook?.get(id)?.builtin)throw Error(readonly);
      if(/^C\d+$/.test(id)){
        kind='category';node.existingType=id;
      }else if(term)kind=term.kind;
      if(term)node.old=term;
      if(!kind)throw Error('请核对原稿或所属词条的代号');
    }
    if(oldSlice&&kind!=='editSlice'||kind==='edit'&&r.片号)throw Error('原切片与所属地点需要核对');
  }else{
    node.up=up;
    if(/^P\d+$/.test(up))kind='slice';
    else if(!snapshot.data.增补&&!temporary(up)){
      if(/^D\d+$/.test(up))throw Error(folderNotice);
      if(/^C\d+$/.test(up))throw Error(noCategorySlice);
      const base=visibleItem(snapshot,'terms',up);
      if(base?.builtin||snapshot.codeBook?.get(up)?.builtin)throw Error(readonly);
      if(!base||base.baseId)throw Error('请核对原稿或所属词条的代号');
      if(base.kind==='category')throw Error(noCategorySlice);
      node.base=base;
      kind=base.kind;
    }
  }
  if(snapshot.data.增补&&!['slice','edit','editSlice'].includes(kind))throw Error('这份增补只改已有地点和专属切片');
  if(legacy&&kind&&legacy!==kind)throw Error('原稿或所属词条与工作种类不同');
  if(r.仅建分类!==undefined&&(action!=='新建分类'||node.existingType||typeof r.仅建分类!=='boolean'))throw Error('仅建分类只用于新建分类，请填写 true 或 false');
  node.kind=kind;
  node.legacy=legacy;
  node.type=cleanCode(r.分类||r.点位分类);
  node.venue=cleanCode(r.场馆??r.举办地点??r.举办场馆);
  node.name=clean(r.名称||r.表面名||r.标题||r.分类名称);
}

// “归入地点”指向新地点时，只让地点依赖分类，不能再让分类等待新地点。
function connect(nodes){
  const declared=new Map(),amended=new Map();
  for(const n of nodes){
    if(n.tempCode){
      const prior=declared.get(n.tempCode);
      if(prior)prior.error=n.error='同单代号重复，请为每个新建项分别编号';
      declared.set(n.tempCode,n);
    }
    if(n.old&&!n.old.baseId&&['event','nature'].includes(n.kind)){
      const prior=amended.get(n.old.id);
      if(prior)prior.error=n.error='同一'+(n.kind==='event'?'活动':'环境')+'主稿有多份修改，请合为一项';
      amended.set(n.old.id,n);
    }
  }
  const resolve=code=>{
    const parent=declared.get(code);
    if(!parent)throw Error('同单没有对应的新建项，请核对代号');
    return parent;
  };
  for(const n of nodes){
    if(n.error)continue;
    try{
      if(temporary(n.up)){
        const parent=resolve(n.up);
        if(n.action==='加切片'){
          if(parent.kind==='category')throw Error(noCategorySlice);
          if(!['place','nature','event'].includes(parent.kind))throw Error('请核对切片所属的地点或主稿');
          n.kind=parent.kind==='place'?'slice':parent.kind;
          if(n.legacy&&n.legacy!==n.kind)throw Error('所属词条与工作种类不同');
        }else if(!['place','category'].includes(n.kind)||n.kind!==parent.kind)throw Error('请核对同单上级的种类');
        n.parent=parent;n.needs.add(parent);
      }
      if(n.kind==='place'&&temporary(n.type)){
        const type=resolve(n.type);
        if(type.kind!=='category')throw Error('地点分类请填写同单新分类或已列出的分类');
        n.category=type;n.needs.add(type);
      }
      if(n.kind==='event'&&temporary(n.venue)){
        const venue=resolve(n.venue);
        if(venue.kind!=='place')throw Error('举办场馆需为本工程地点或同单新建地点');
        n.hall=venue;n.needs.add(venue);
      }
      const main=amended.get(n.base?.id||n.old?.baseId);
      if(main)n.needs.add(main);
      if(n.kind==='category'&&n.row.归入地点!=null){
        if(!Array.isArray(n.row.归入地点))throw Error('请逐一列出要归类的工程地点');
        n.places=[];
        for(const raw of n.row.归入地点){
          const code=cleanCode(raw);
          if(!temporary(code)){n.places.push(code);continue;}
          const place=resolve(code);
          if(place.kind!=='place')throw Error('归入分类的对象需为工程地点或同单新建地点');
          if(place.category&&place.category!==n||place.type&&place.type!==n.tempCode&&place.type!==n.existingType)
            place.error='同一地点指定了不同分类，请确认归属';
          place.category=n;place.needs.add(n);
        }
      }
    }catch(e){n.error=e.message;}
  }
}

export function actionRows(rows,snapshot,readJob){
  const nodes=rows.map(raw=>{
    const row=raw||{},node={row,id:freshId(),tempCode:cleanCode(row.暂代号),needs:new Set()};
    try{identify(node,snapshot);}catch(e){node.error=e.message;}
    return node;
  });
  connect(nodes);
  const p=snapshot.book?.p;
  let waiting=nodes.filter(n=>!n.error);
  const resolved=[];
  while(waiting.length){
    const ready=waiting.filter(n=>[...n.needs].every(t=>t.job||t.error));
    if(!ready.length){
      for(const n of waiting)n.error='同单上级形成循环，请调整归属后重试';
      break;
    }
    const plan=p?orderPlan(p,resolved):null;
    for(const n of ready){
      try{
        const problem=[...n.needs].find(t=>t.error);
        if(problem)throw Error('请先核对'+(problem.name?'「'+problem.name+'」':'所属上级')+'的修改');
        const job=readJob(n,snapshot,plan);
        job.id=n.id;
        if(n.tempCode)job.tempCode=n.tempCode;
        n.job=job;
        resolved.push(job);
      }catch(e){n.error=e.message;}
    }
    waiting=waiting.filter(n=>!n.error&&!n.job);
  }
  return nodes;
}
