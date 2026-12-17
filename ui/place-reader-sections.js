import { jumpLabel } from './jump-label.js';
import {placeEditPermissions} from '../src/place-edits.js';
import {exclusiveBodyChars, exclusiveCountMarkup, exclusivePausedBadge, exclusiveProseView} from '../src/place-exclusive-entries.js';
import {materialPackageId} from '../src/material-library.js';
import {readingLabels} from './material-reading-labels.js';
import {esc} from './dom.js';

function genericSubject(rows,data){
  const pieces=rows.map(f=>({id:f.id,...readingLabels(data,f)})).sort((a,b)=>b.own-a.own);
  const {name,region,common}=pieces[0];
  const title='<div class="lj-reading-subject-title"><span>'+esc(name)+'</span>'+
    (region?'<small>'+esc(region)+'</small>':'')+common+'</div>';
  return '<div class="lj-reading-group">'+title+pieces.map(({id,caption,badges})=>
    '<details class="lj-reading-generic" data-reading-fragment="'+esc(materialPackageId(id))+'"><summary>'+
    (caption?'<span>'+esc(caption)+'</span>':'')+badges+'</summary><p></p></details>').join('')+'</div>';
}

export function placeReaderSections(entity,stats,body,author,ui,{bodyControl='',hidden=false,paused=false}={}) {
  const command=(id,text,entry='',label='',disabled=false)=>`<button type="button" class="lj-reader-chip-btn" data-reader="${id}" data-entry-id="${esc(entry)}"${label ? ' aria-label="'+label+'" title="'+label+'"' : ''}${disabled?' disabled':''}>${text}</button>`;
  const inMap = ui.state?.page === 'map';
  const note = hidden ? '<small class="lj-reading-off">不带出</small>' : '';
  const card=(id,title,action,content)=>`<section data-place-reading-section="${id}"><header><h3>${title}</h3>${note}${action}</header>${content}</section>`;
  const sections=[];
  if(body.trim() || author || bodyControl) {
    const edit=author?command('edit',body.trim()?'编辑':'撰写正文'):'';
    const slot=inMap && author ? command('new','＋空位','','新增正文空位') : '';
    const controls=slot+edit+bodyControl;
    const content=body.trim()?`<p${paused?' class="is-body-off"':''}>${esc(body)}</p>`:
      inMap?'<div class="lj-reading-empty">暂无常驻正文</div>':'';
    const count=inMap && body.length ? `<small data-reader-count>${body.length}字</small>` : '';
    sections.push(card('body',inMap?'常驻正文':'地点正文',count+(controls?`<span class="lj-reader-exclusive-actions">${controls}</span>`:''),content));
  }
  if(stats.entries.length || author){
    const view=exclusiveProseView(ui,entity,'reader',stats.entries);
    const editingOrder = author && stats.entries.length > 1 && ui.bridge?.session?.runtime?.movePlaceExclusiveEntry;
    const rows=stats.entries.map((item,index)=>{
      const paused=item.enabled===false;
      const order = editingOrder ? command('exclusive-up','↑',item.id,'上移词条',index===0)
        + command('exclusive-down','↓',item.id,'下移词条',index===stats.entries.length-1) : '';
      if(inMap){
        const preview=String(item.body||'').trim().slice(0,110);
        const tools=author?order+command('exclusive-toggle',paused?'启用':'暂停',item.id):'';
        const edits=author?command('exclusive-edit','编辑',item.id)+command('exclusive-duplicate','复制',item.id):'';
        return `<div class="lj-reading-entry${view.rowClass(item)}${paused?' is-paused':''}" data-exclusive-entry="${esc(item.id)}">
          <div class="lj-reader-slice-head">
            <div class="lj-reader-slice-main">
              <div class="lj-reading-title"><small>#${index+1}</small>${view.title(item)}${exclusivePausedBadge(item)}${view.conditions(item)}</div>
              <span class="lj-reader-slice-preview" aria-hidden="true">${esc(preview)}</span>
            </div>
            ${author?`<span class="lj-reader-exclusive-actions">${tools}</span>`:''}
          </div>
          <p class="lj-exclusive-prose">${esc(item.body||'')}</p>
          ${edits?`<div class="lj-reader-slice-edits">${edits}</div>`:''}
        </div>`;
      }
      const actions=author?order+command('exclusive-edit','编辑',item.id)+command('exclusive-duplicate','复制',item.id)+command('exclusive-toggle',paused?'▶ 恢复':'暂停',item.id):'';
      return `<div class="lj-reading-entry${view.rowClass(item)}${paused?' is-paused':''}" data-exclusive-entry="${esc(item.id)}"><div><span class="lj-reading-title">${view.title(item)}${exclusivePausedBadge(item)}</span><span class="lj-reader-exclusive-actions">${actions}</span></div>${view.conditions(item)}<p class="lj-exclusive-prose">${esc(item.body||'')}</p></div>`;
    }).join('');
    const activeChars=stats.entries.reduce((n,item)=>n+(item.enabled===false?0:exclusiveBodyChars(item)),0);
    const count=inMap?'<small>'+stats.entries.length+' 条 · '+(hidden?'随地点隐藏':'启用 '+activeChars+' 字')+'</small>':`<span class="lj-exclusive-char-tag">${exclusiveCountMarkup(stats.entries)}</span>`;
    const actions=`<span class="lj-reader-exclusive-actions">${view.toggleAll}${author?command('exclusive-new','＋新增'):''}</span>`;
    sections.push(`<section data-place-reading-section="exclusive" data-exclusive-prose-scope="${esc(view.viewKey)}"><header><h3>${inMap?'专属条件切片':'本地点专属词条'}</h3>${note}${count}${actions}</header>${inMap && rows ? `<div class="lj-reader-slices">${rows}</div>`:rows}</section>`);
  }
  if(stats.fragments.length || author || stats.boundCount){
    const groups=stats.genericSubjects || [];
    const rows=groups.map(group=>genericSubject(group,ui.engine.data)).join('');
    const title='通用词条'+(groups.length?' '+groups.length+' · '+stats.fragments.length+' 段':'');
    const bindingLabel=placeEditPermissions(entity,entity.userCreated).structure ? '管理挂接' : '查看来源';
    const section=card('generic',title,author?command('place-bindings',jumpLabel(ui.state?.page,'region',bindingLabel)):'',rows);
    if(groups.length && !body.trim() && !stats.entries.length)sections.unshift(section);
    else sections.push(section);
  }
  return `<article class="lj-place-reading" tabindex="0" aria-label="${esc(entity.name||'地点资料')}">${sections.join('') || '<p>暂无可读正文。</p>'}</article>`;
}
