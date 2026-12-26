import {isTerm,termSummary,termColumns} from './term-work.mjs';
import {btn,esc,pill} from './layout.mjs';
import {exclusiveEntryConditionText} from '../../src/place-exclusive-entries.js';

function context(env,p,j){
  if(!j)return [];
  if(isTerm(j)){
    const before=p.materials?.terms?.find(t=>t.id===j.term.id);
    if(!before)return [];
    return [before,j.term].map(t=>{
      const row=termSummary(p,t);
      return [row.conditionLabel,...row.keywords,...row.placeNames].filter(Boolean).join(' · ');
    });
  }
  if(j.op!=='editSlice')return [];
  const before=env.current(p).find(r=>r.id===j.targetId)?.exclusiveEntries?.find(t=>t.id===j.sliceId);
  if(!before)return [];
  return [before,{title:j.name,conditions:j.conditions,activationKeywords:j.keywords}].map(t=>
    [t.title,exclusiveEntryConditionText(t)].filter(Boolean).join(' · '));
}

export function revisionView(env,p,row){
  const j=p.jobs.find(t=>t.id===row.job);
  const labels={summary:'一句话介绍',body:'常驻正文',sliceBody:'专属切片',termBody:termColumns[j?.op]||'词条正文'};
  const compare=(name,before,after)=>'<section class="revisionField"><h3>'+esc(name)+'</h3>'+
    '<div class="revisionCols"><div><b>现稿</b><p>'+esc(before||'（空栏）')+'</p></div>'+
    '<div><b>待审回稿</b><p>'+esc(after||'（空栏）')+'</p></div></div></section>';
  const [before,after]=row.changed?[]:context(env,p,j);
  const body='<div class="revisionPath">'+esc([...(row.path||[]),row.name].filter((n,i,all)=>n&&n!==all[i-1]).join(' / '))+'</div>'+
    (row.changed?'<p class="revisionNotice">收到回稿后，工程内容或要求已有变化。请以当前工程为准，需要改写时可重新交办。</p>':'')+
    (before!==after?compare('适用范围与条件',before,after):'')+
    Object.entries(row.fields).map(([key,text])=>compare(labels[key],row.current?.[key],text)).join('');
  const key=row.runId+'/'+row.code;
  const foot=btn('progress','返回进度','bare')+btn('keepRevision','保留现稿','outline',key)+
    (row.changed?'':btn('adoptRevision','确认替换','primary',key));
  return {body,foot};
}

export function revisionRows(rows){
  if(!rows.length)return '';
  return '<h3>回稿待审 · '+rows.length+'</h3>'+rows.map(row=>btn('viewRevision',
    '<span>'+esc(row.name)+'<small>'+esc((row.path||[]).slice(-2).join(' / '))+'</small></span>'+
    pill(row.changed?'现稿有变':'核对改稿','orange'),'progressRow',row.runId+'/'+row.code)).join('');
}
