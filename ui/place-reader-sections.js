import { jumpLabel } from './jump-label.js';
import {exclusiveCountMarkup, exclusivePausedBadge, exclusiveProseView} from '../src/place-exclusive-entries.js';
import {materialPackageId} from '../src/material-library.js';
import {readingLabels} from './material-reading-labels.js';
import {esc} from './dom.js';

function genericSubject(rows,data){
  const pieces=rows.map(f=>({id:f.id,...readingLabels(data,f)})).sort((a,b)=>b.own-a.own);
  const {name,region,common}=pieces[0];
  const title='<div class="lj-reading-subject-title"><span>'+esc(name)+'</span>'+
    (region?'<small>'+esc(region)+'</small>':'')+common+'</div>';
  return title+pieces.map(({id,caption,badges})=>
    '<details class="lj-reading-generic" data-reading-fragment="'+esc(materialPackageId(id))+'"><summary>'+
    (caption?'<span>'+esc(caption)+'</span>':'')+badges+'</summary><p></p></details>').join('');
}

export function placeReaderSections(entity,stats,body,author,ui) {
  const command=(id,text,entry='',label='',disabled=false)=>`<button type="button" class="lj-reader-chip-btn" data-reader="${id}" data-entry-id="${esc(entry)}"${label ? ' aria-label="'+label+'" title="'+label+'"' : ''}${disabled?' disabled':''}>${text}</button>`;
  const card=(id,title,action,content)=>`<section data-place-reading-section="${id}"><header><h3>${title}</h3>${action}</header>${content}</section>`;
  const sections=[];
  if(body.trim() || author)sections.push(card('body','地点正文',author?command('edit',body.trim()?'编辑':'撰写正文'):'',body.trim()?`<p>${esc(body)}</p>`:''));
  if(stats.entries.length || author){
    const view=exclusiveProseView(ui,entity,'reader',stats.entries);
    const editingOrder = author && stats.entries.length > 1 && ui.bridge?.session?.runtime?.movePlaceExclusiveEntry;
    const rows=stats.entries.map((item,index)=>{
      const paused=item.enabled===false;
      const order = editingOrder ? command('exclusive-up','↑',item.id,'上移词条',index===0)
        + command('exclusive-down','↓',item.id,'下移词条',index===stats.entries.length-1) : '';
      const actions=author?order+command('exclusive-edit','编辑',item.id)+command('exclusive-duplicate','复制',item.id)+command('exclusive-toggle',paused?'▶ 恢复':'暂停',item.id):'';
      return `<div class="lj-reading-entry${view.rowClass(item)}${paused?' is-paused':''}" data-exclusive-entry="${esc(item.id)}"><div>${view.title(item)}${exclusivePausedBadge(item)}<span class="lj-reader-exclusive-actions">${actions}</span></div>${view.conditions(item)}<p class="lj-exclusive-prose">${esc(item.body||'')}</p></div>`;
    }).join('');
    const count=`<span class="lj-exclusive-char-tag">${exclusiveCountMarkup(stats.entries)}</span>`;
    const actions=`<span class="lj-reader-exclusive-actions">${author?command('exclusive-new','＋新增'):''}${view.toggleAll}</span>`;
    sections.push(`<section data-place-reading-section="exclusive" data-exclusive-prose-scope="reader"><header><h3>本地点专属词条</h3>${count}${actions}</header>${rows}</section>`);
  }
  if(stats.fragments.length || author || stats.boundCount){
    const groups=stats.genericSubjects || [];
    const rows=groups.map(group=>genericSubject(group,ui.engine.data)).join('');
    const title='通用词条'+(groups.length?' '+groups.length+' · '+stats.fragments.length+' 段':'');
    const section=card('generic',title,author?command('place-bindings',jumpLabel(ui.state?.page,'region','管理挂接')):'',rows);
    if(groups.length && !body.trim() && !stats.entries.length)sections.unshift(section);
    else sections.push(section);
  }
  return `<article class="lj-place-reading" tabindex="0" aria-label="${esc(entity.name||'地点资料')}">${sections.join('') || '<p>暂无可读正文。</p>'}</article>`;
}
