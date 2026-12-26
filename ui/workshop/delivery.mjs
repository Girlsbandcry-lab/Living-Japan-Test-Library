import {disposition} from './review-inbox.mjs';
import {writerChecklist} from './host.mjs';
import {lookupText} from './research.mjs';
import {receivedAnswer,displayAnswer,leadBoundary} from './lead-reply.mjs';
import {answerCopy,sourceNumbers} from './round-codes.mjs';
import {readReply} from './writer.mjs';
import {isSlice,workLabel,accompanies,receiptStatus} from './ledger.mjs';
import {isTerm,termWriters,isWriter,writerRole} from './term-work.mjs';
// HD-STUDIO-DELIVERY · 确认稿看当时的清单，转交记录只读当次提交的消息。
const entities = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;', '\r':'&#13;'};
export const esc = value => String(value ?? '').replace(/[&<>"'\r]/g, c => entities[c]);
// HD-STUDIO-DIALOGUE · 只排版聊天正文，保留回件与历史原文。
export const dialogue=value=>paragraphs(value,esc);
function paragraphs(value,render){
  const rows=String(value??'').replace(/\r\n?/g,'\n').split('\n');
  return '<div class="dialogue">'+rows.map(row=>row?'<p class="copy">'+render(row)+'</p>':'<div class="talkSpace" aria-hidden="true"></div>').join('')+'</div>';
}
// HD-LEAD-SOURCE-LABEL · 短标只在阅读时显示，正文只保留原有编号。
const sourceLabels={
  R:{label:'资料',prior:/(?:资料|出处|来源|世界书|条目)(?:编号|号)?[ \t:：·\[［【（(]*$/},
  P:{label:'地点',prior:/(?:地点|点位|地图)(?:编号|号)?[ \t:：·\[［【（(]*$/}
};
export function answerDialogue(entry,records=[]){
  const {text,usedSources}=answerCopy(entry,records);
  const value=displayAnswer({...entry,displayText:text},records);
  if(!usedSources)return dialogue(value);
  const names=Object.values(usedSources).flatMap(r=>[r.title,r.book])
    .concat(Object.values(entry.codeMeta||{}).map(r=>r?.name));
  return paragraphs(value,row=>{
    let html='',pos=0;
    for(const {code,at,end} of sourceNumbers(row,usedSources,names)){
      const {title,book,view,path,originKind}=usedSources[code],kind=sourceLabels[code[0]];
      const origin=originKind==='book'?'世界书':originKind==='chat'?'聊天记录':originKind==='card'?'角色卡':'';
      const label=[kind.label+' '+code,book&&origin+'《'+book+'》',path||title,view].filter(Boolean).join(' · ');
      const prefix=kind.prior.test(row.slice(0,at))?'':' data-prefix="'+kind.label+'"';
      html+=esc(row.slice(pos,at))+'<button type="button" class="sourceNumber"'+prefix+' aria-label="'+esc(label)+'">'+esc(row.slice(at,end))+'</button>';
      pos=end;
    }
    return html+esc(row.slice(pos));
  });
}
const fold = id => ' data-fold="' + esc(id) + '"';
function charCount(text) {
  let length=0;
  for(const char of text||'')length++;
  return length;
}
const size=text=>charCount(text).toLocaleString('zh-CN')+' 字';
// HD-STUDIO-FLOW · 只数渠道独立交回的文字。未回传用量时不猜 token 或剩余时间。
export function responseFlow(previous,content,at=Date.now()){
  if(!content.stream||content.ended)return null;
  const reply=content.reply?.trim()?content.reply:'';
  const value=reply||content.checklist||content.thought;
  if(!value)return previous;
  const kind=reply?'答复':content.checklist?'核对':'思考',count=charCount(value);
  return previous?.kind===kind&&previous.count===count?previous:{kind,count,at};
}
export function flowText(flow,at=Date.now()){
  if(!flow)return '';
  const idle=Math.max(0,Math.floor((at-flow.at)/1000));
  const text=flow.kind+'已收 '+flow.count.toLocaleString('zh-CN')+' 字';
  return idle>=15?text+' · '+idle+' 秒无新增':text;
}
const subtitle = text => '<div class="dl-caption">' + esc(text) + '</div>';
const prose = (text, label) => '<div class="dl-text" role="group" aria-label="' + esc(label) + '">' + esc(text) + '</div>';

function referenceView(ref, {open, asSource}, key) {
  const {title, text = '', origin} = ref;
  const book = origin?.book ?? ref.book;
  const uid = origin?.uid ?? ref.uid;
  const number = origin?.kind !== 'chat' && uid != null && uid !== '' ? '#' + uid : '';
  const source = [book, number].filter(Boolean).join(' ');
  const known = typeof origin?.sourceText === 'string';
  const changed = known && (origin.sourceText !== text || (origin.sourceTitle && origin.sourceTitle !== title));
  const label = changed ? '工程副本' : known ? '导入原文' : asSource || origin ? '工程留存' : '原文';
  const attr = asSource ? ' data-ref-view="' + esc(ref.id) + '"' : fold(key);
  const heading = asSource ? '查看' + (changed ? '副本与原文' : label) : title || '无标题';
  return '<details class="dl-ref' + (asSource ? ' origin' : '') + '"' + attr + (open ? ' open' : '') + '>' +
    '<summary><span class="dl-name">' + esc(heading) + '</span>' +
    (source ? '<span class="dl-book">' + esc(source) + '</span>' : '') +
    '<span class="dl-length">' + (asSource ? '' : label + ' · ') + size(text) + '</span></summary>' +
    (changed ? subtitle('工程副本 · 选用时发送这份') : '') +
    (text ? prose(text, label) : subtitle('这条没有正文。')) +
    (changed ? subtitle('导入原文' + (origin.sourceTitle ? ' · ' + origin.sourceTitle : '')) +
      prose(origin.sourceText, '导入原文') : '') + '</details>';
}

export function textPreview(ref, {open = false, asSource = false} = {}) {
  return referenceView(ref, {open, asSource}, 'd-ref-' + (ref.id ?? [ref.book, ref.uid, ref.title].join('/')));
}

const roles = {lead:'山雀统筹', write:'地点写手', sort:'按标题分拣', ...termWriters};
const speakers = {system:'系统', user:'用户', assistant:'助手', tool:'工具'};
export function messageList(messages, key='lead', post='', processed) {
  if (!messages?.length) return subtitle('没有留存这次的消息全文。');
  const arrangement=key.startsWith('try-')?'':messages.find(m=>m.arrangement)?.arrangement;
  const changed=processed?.length&&(processed.length!==messages.length||
    processed.some((m,i)=>m.role!==messages[i].role||m.content!==messages[i].content));
  if(!changed){
    const info=[arrangement,messages.length+' 条消息',post,processed?.length?'整理前后一致':''].filter(Boolean).join(' · ');
    return subtitle(info)+messageRows(messages,key);
  }
  const name=esc('stage-'+key);
  const systems=list=>list.filter(m=>m.role==='system').length;
  const before=systems(messages),after=systems(processed);
  const change=before===after?'':'系统消息 '+before+' → '+after+' 条';
  return (arrangement?subtitle(arrangement):'')+
    '<div class="dl-stages"><div class="dl-switch" role="group" aria-label="预览消息">'+
    '<label><input type="radio" name="'+name+'" value="before" checked><span>交给酒馆 '+messages.length+' 条</span></label>'+
    '<label><input type="radio" class="dl-after" name="'+name+'" value="after"><span>'+esc(post)+'后 '+processed.length+' 条</span></label>'+
    (change?'<small>'+change+'</small>':'')+'</div>'+
    '<div class="dl-original">'+messageRows(messages,key)+'</div>'+
    '<div class="dl-processed">'+messageRows(processed,key+'-processed')+'</div></div>';
}
function messageRows(messages,key){
  const short=messages.length<=2;
  return messages.map(({role, content, label}, i) => {
    const name = (i + 1) + '　' + (speakers[role] || role) + ' · ' + role + (label?'　'+label:'');
    return '<details class="dl-full dl-message"'+fold(key+'-part-'+i)+(short?' open':'')+'><summary><span class="dl-name">'+esc(name)+'</span>'+
      '<span class="dl-length">'+size(content)+'</span></summary>'+prose(content,name)+'</details>';
  }).join('');
}

export function closeReceipt(record,run,interrupted='',reply=''){
  if(!isWriter(record.role)||!record.codes?.length||run?.id!==record.runId){
    record.status=interrupted||'已收到回复';
    return;
  }
  record.status=receiptStatus(record,run,interrupted);
  if(reply&&!record.reply&&record.codes.some(c=>!run.committed.includes(c)))record.unread=reply;
}
export function receiptBody(record){
  const {id,role,profile,stream,maxTokens,at,ended,thought,reason,finish,usage,model}=record;
  const raw=record.unread||record.reply||'';
  const saved=isWriter(role)&&!record.checklist&&writerChecklist(raw);
  const reply=saved?.reply??raw,checklist=record.checklist||saved?.checklist;
  const format=n=>Number(n).toLocaleString('zh-CN');
  const title=[profile,model&&model!==profile?model:'',typeof stream==='boolean'?(stream?'流式':'非流式'):'',
    maxTokens?'上限 '+format(maxTokens)+' token':'',ended&&at?Math.max(0,Math.round((ended-at)/1000))+' 秒':''].filter(Boolean).join(' · ');
  const cost=[['输入',usage?.input],['输出',usage?.output],['其中思考',usage?.thinking]].filter(x=>Number.isFinite(x[1])).map(([k,v])=>k+' '+format(v)).join(' · ');
  const endedAs=({length:'达到输出上限',stop:'正常结束',content_filter:'未返回可用内容'})[finish]||finish||(ended&&stream?'酒馆未提供结束原因':'');
  const detail=(label,value,type)=>value?'<details class="dl-full"'+fold('d-'+type+'-'+id)+'><summary>'+esc(label)+' · '+size(value)+'</summary>'+prose(value,label)+'</details>':'';
  const hasParams=typeof stream==='boolean';
  const returned=thought?.trim()?'已收到思考内容':ended?usage?.thinking>0?'仅收到思考用量':'未收到独立思考内容':'';
  const thinking=hasParams?['思考',record.thinkingMode||'按渠道默认',returned].filter(Boolean).join(' · '):'';
  const answer=role==='lead'&&reply&&!record.unread?receivedAnswer(thought?leadBoundary(reply,stream&&!ended):reply,stream&&!ended):'';
  const preview=answer?'<details open class="dl-full"'+fold('d-answer-'+id)+'><summary>统筹答复</summary>'+
    '<div class="dl-text dl-answer" role="group" aria-label="统筹答复">'+answerDialogue({text:answer,preserve:true,usedSources:record.usedSources,codeMeta:record.codeMeta})+'</div></details>':'';
  const noun=checklist?(role==='lead'?'统筹正式回复':'写手正式回复'):role==='lead'?'统筹原回复':isWriter(role)?'写手原回复':'分拣原回复';
  const history=(record.rechecks||[]).map(t=>subtitle(t.name+' · 已从原回复补收。首次未收原因是'+t.reason.replace(/，请核对后续做/, ''))).join('');
  return subtitle(title)+[thinking,cost?cost+' token':'',reason||endedAs].filter(Boolean).map(subtitle).join('')+history+
    detail(record.phaseBoundary==='unfinished'?'核对未结束的回件':record.phaseBoundary?'思考与制作核对':'渠道返回的思考',thought,'thought')+detail('普通回复中的工作记录',record.workRecord,'work')+detail('制作核对',checklist,'checklist')+preview+
    detail((record.rechecks?.length?noun:record.unread||reason?'未收完或未识别的回复':noun),reply,'response')+
    (ended&&!reply&&!record.phaseBoundary?subtitle('没有收到答复正文'):'');
}
export function recordView(record) {
  const {id, at, role, profile, title, messages, status} = record;
  const date = new Date(at);
  const when = date.toLocaleString('zh-CN', {month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false});
  const current = status || '已请求';
  const tone = /失败|中断|停止|未收到|出错|未识别|上限|未存|待核/.test(current) ? ' dl-warn' : /^已收到|^已读出|^已保存/.test(current) ? ' dl-done' : '';
  return '<details class="dl-record"' + fold('d-record-' + id) + '><summary>' +
    '<span class="dl-name">' + esc(roles[role] || role) + '</span>' +
    '<time title="' + esc(date.toLocaleString('zh-CN')) + '">' + esc(when) + '</time>' +
    '<span class="dl-state' + tone + '">' + esc(current) + '</span>' +
    (title ? '<span class="dl-subject">' + esc(title) + '</span>' : '') +
    '</summary><div class="dl-return">'+receiptBody(record)+'</div>' +
    (record.findings?.length?'<details class="dl-full"'+fold('d-findings-'+id)+'><summary>制作台查到的内容</summary><div class="dl-text">'+esc(lookupText(record.findings))+'</div></details>':'')+
    '<details class="dl-full"'+fold('d-messages-'+id)+(record.reply||record.unread||record.thought||record.checklist||role==='lead'&&!record.ended?'':' open')+'><summary>交给酒馆的消息全文</summary>'+messageList(messages,'out-'+id,record.post)+'</details></details>';
}

function statusOf(run, code) {
  if (!run) return '';
  const label=disposition(run,code);
  if(label)return '<span class="dl-state '+(label==='待审回稿'?'dl-warn':'dl-done')+'">'+label+'</span>';
  const issue = run.issues?.[code];
  const state = !run.requested || code == null ? '未收存' :
    run.requested.includes(code) ? '已请求，未收存' : '尚未发送';
  return '<span class="dl-state' + (issue ? ' dl-warn' : '') + '">' + state + '</span>';
}

// HD-DESK-REVIEW · 只在展示时对照本项随单原文，提醒不写入作品或交稿状态。
const abbreviations=new Set('ic wi-fi wifi line app pc tv led usb cd dvd qr gps atm'.split(' '));
const reviewReference=/^(?:的|中|里|已|曾|提|写|说|设定|正文|说明|内容|回[复答]|答复|记录|要求|条目|命令|编辑|交代|继续|原文|往下|指令|所(?:述|写|说|提|示)|续写|展开|补充|再写|改写|重写|接着|进行)/u;
const latin=text=>text.match(/[_/]*\p{Script=Latin}+(?:[-_]\p{Script=Latin}+)*/gu)||[];
export function reviewHints(draft,sources=[]){
  if(!draft)return [];
  const text=[draft.summary,draft.body,draft.sliceBody,draft.termBody].filter(Boolean).join('\n');
  const refs=new Set(sources.flatMap(s=>latin([s.title,s.text].join('\n'))).map(k=>k.toLowerCase()));
  const words=latin(text).filter(k=>k.length>1&&!abbreviations.has(k.toLowerCase())&&!refs.has(k.toLowerCase()));
  // HD-REVIEW-QUANTITY · 逐处辨别“焊上＋一条腿”，同稿中的“详见上一条”仍提醒。
  for(const hit of text.matchAll(/本页|上一页|那一页|上一条|本片/g)){
    if(hit[0]==='上一条'&&/[焊钉挂缝铺贴扣绑系拴缠嵌画刻刷拉搭架接墙桌柜台地窗板门梁路顶岸]/u.test(text[hit.index-1])){
      const next=text.slice(hit.index+hit[0].length);
      if(/^\p{Script=Han}/u.test(next)&&!reviewReference.test(next)&&!/(?:承|紧|衔|续)接$/u.test(text.slice(0,hit.index)))continue;
    }
    words.push(hit[0]);
  }
  return [...new Set(words)];
}
function reviewBadge(draft,sources){
  const words=reviewHints(draft,sources);
  if(!words.length)return '';
  const brief=words.slice(0,2).map(w=>w.length>15?w.slice(0,14)+'…':w).join('、');
  return '<mark class="draftHint" title="'+esc(words.join('、'))+'">请看一眼 · '+esc(brief)+(words.length>2?' 等':'')+'</mark>';
}
export function progressReviews(p,places){
  const inputs=new Map(),current=new Map(),badges=new Map();
  for(const run of [...p.history,p.run])for(const item of run?.inputs?.items||[]){
    if(run.committed?.includes(item.code)&&disposition(run,item.code)!=='已保留现稿')inputs.set(item.job,item);
  }
  for(const j of p.jobs){
    const row=isTerm(j)?p.materials?.terms.find(t=>t.id===j.materialId):places.get(j.placeId);
    const draft=isSlice(j)?row?.exclusiveEntries?.find(e=>e.id===j.savedSliceId):row;
    if(draft)current.set(draft,{j,draft});
  }
  for(const {j,draft} of current.values()){
    const sources=inputs.get(j.id)?.sources||p.refs.filter(r=>r.selected&&accompanies(r.scope,j.id));
    const badge=reviewBadge(draft,sources);
    if(badge)badges.set(j.id,badge);
  }
  return badges;
}
function deliveredItems(run,records){
  const parts=new Map();
  if(run)for(const record of records){
    if(record.runId!==run.id||!record.reply)continue;
    for(const item of readReply(record.reply).complete){
      if(!item.issue&&run.committed?.includes(item.code)&&disposition(run,item.code)!=='已保留现稿'&&record.codes?.includes(item.code))parts.set(item.code,item);
    }
  }
  return parts;
}

function placeView(item, run, key, delivered) {
  const {code, name, path, kind, summary, body} = item;
  const fields = [['一句话介绍', summary], ['常驻正文', body]];
  const keep = fields.filter(([label, text]) => text&&!item.wanted?.includes(label));
  const fill = item.wanted || fields.filter(([, text]) => !text).map(([label]) => label);
  const parent = path?.length ? path.join(' › ') : '未指定';
  return '<section class="dl-place"><div class="dl-row">' +
    (code ? '<span class="dl-code">' + esc(code) + '</span>' : '') +
    '<span class="dl-name">' + esc(name) + '</span>' + statusOf(run, code) + reviewBadge(delivered,item.sources) + '</div>' +
    (isTerm(item)?subtitle(item.action+'　·　'+parent):subtitle(workLabel(item) + '　·　' + (isSlice(item)?'所属地点':'所属地区或地点')+'　'+parent)) +
    (!isSlice(item)&&!isTerm(item)?subtitle('点位分类　' + (kind || '未分类')):'') +
    (item.placeNames?.length?subtitle('归入分类　'+item.placeNames.join('、')):'') +
    (item.op!=='category'&&item.keywords?.length?subtitle((isTerm(item)?'激活词　':'场内词　')+item.keywords.join('、')):'')+
    (item.conditionLabel?subtitle((item.op==='category'?'分类与地区　':'限定　')+item.conditionLabel):'')+
    (item.brief?subtitle('写作要点　'+item.brief):'')+
    (item.lengthBrief?subtitle('篇幅　'+item.lengthBrief):'')+
    (item.basis?subtitle('沿用的设定　'+item.basis):'')+
    (item.existing?'<details'+fold(key+'-existing')+'><summary>已有内容</summary>'+prose(item.existing,'已有内容')+'</details>':'')+
    (item.categoryParent?'<details'+fold(key+'-parent')+'><summary>上级分类通用正文</summary>'+prose(item.categoryParent,'上级分类通用正文')+'</details>':'')+
    (fill.length ? '<div class="dl-fill">'+(item.op==='edit'&&item.existing?'改写':'待填')+'　' + fill.join('、') + '</div>' : '') +
    (keep.length ? '<details class="dl-kept"' + fold(key + '-kept') + '><summary>保留　' +
      keep.map(([label]) => label).join('、') + '</summary>' +
      keep.map(([label, text]) => (keep.length > 1 ? subtitle(label) : '') + prose(text, label)).join('') + '</details>' : '') +
    (run?.issues?.[code] ? '<div class="dl-warn">' + esc(run.issues[code]) + '</div>' : '') + '</section>';
}

export function deliveryView(inputs, {profile, run = null, records=[], config, mode, editable=false, authorInstruction} = {}) {
  const sheet = run?.inputs || inputs, delivered=deliveredItems(run,records);
  const items = sheet.items || [];
  if (!items.length) return subtitle(run ? '本单没有留存项目。' : '没有待派项目。');
  const planned = sheet.groups?.length > 0;
  // 没有分组记录的旧工作单仅逐项显示，不倒推请求次数。
  const groups = planned ? sheet.groups.map(codes => items.filter(item => codes.includes(item.code))).filter(group => group.length)
    : items.map(item => [item]);
  const key = run ? 'd-run-' + run.id : 'd-preview-' + (items[0].job || items[0].code);
  const who = run ? run.profile : profile;
  const instructions = new Set(items.map(j => j.instruction ?? sheet.instruction));
  const title = [run ? '确认时的工作单' : '写手', who, items.length + ' 项',
    planned ? (run ? '计划分 ' : '分 ') + groups.length + ' 次发送' : ''].filter(Boolean).join(' · ');
  const parts = groups.map((group, i) => {
    const prefix = key + '-' + (i + 1);
    const {facts = [], sources = [], realm} = group[0];
    const requirement = group[0].instruction ?? sheet.instruction;
    const role=writerRole(group[0]),assignment=(run||config)?.writers?.[role];
    const receive=mode&&mode!=='separate'?mode:assignment?.mode;
    const name=assignment?[roles[role],assignment.profile||'未选连接',receive==='stream'?'流式':'非流式'].join(' · '):'';
    const [clock, ...rules] = (realm || '').split('　');
    const names = group.slice(0, 3).map(item => item.name).join('、') + (group.length > 3 ? '等 ' + group.length + ' 项' : '');
    return '<details class="dl-group"' + fold(prefix) + (groups.length === 1 && !run ? ' open' : '') + '><summary>' +
      (planned ? '<span class="dl-count">第 ' + (i + 1) + ' 次</span>' : '') +
      '<span class="dl-name">' + esc((name?roles[role]+' · ':'')+names) + '</span>' +
      '<span class="dl-length" title="另附的完整条目。转述的设定和写作要点列在各项下。">拍板 ' + facts.length + ' · 另附原文 ' + sources.length + ' 条</span>' +
      (clock ? '<span class="dl-clock">历法　' + esc(clock) + '</span>' : '') + '</summary>' +
      (name?subtitle(name):'') +
      (instructions.size > 1 && requirement ? subtitle('工作要求') + prose(requirement, '工作要求') : '') +
      (rules.length ? prose(rules.join('　'), '历法规则') : '') +
      group.map((item, j) => placeView(item, run, prefix + '-' + j, delivered.get(item.code))).join('') +
      (facts.length ? subtitle('已拍板') + facts.map(t => prose(t, '已拍板')).join('') : '') +
      (sources.length ? subtitle('随单原文') + sources.map((r, j) => referenceView(r, {}, prefix + '-ref-' + j)).join('') : '') +
      (editable && !run && planned ? '<details class="dl-full" data-send-group="'+i+'"' + fold(prefix + '-messages') +
        '><summary>查看这次发送的全文</summary><div class="dl-request"></div></details>' : '') + '</details>';
  });
  return '<section class="dl-paper"><div class="dl-title">' + esc(title) + '</div>' +
    (instructions.size === 1 && sheet.instruction && (!editable || authorInstruction != null && authorInstruction !== sheet.instruction)
      ? subtitle('工作要求') + prose(sheet.instruction, '工作要求') : '') + parts.join('') + '</section>';
}
