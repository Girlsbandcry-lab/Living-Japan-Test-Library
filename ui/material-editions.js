import {esc} from './dom.js';
import {materialReference} from '../src/material-numbers.js';

export function numberBadge(value,cls='') {
  return value ? `<button type="button" class="lj-mat-chip lj-mat-number ${cls}" data-detail-action="copy-number" data-number="${esc(value)}" title="复制编号" aria-label="复制编号 ${esc(value)}">${esc(value)}</button>` : '';
}

const label=row=>[row.bundled?'官方内置':row.authorId,row.title || row.workId,row.version && 'V'+row.version].filter(Boolean).join(' · ');
const origin=row=>[row.basedOn,...(row.upstream || [])].filter(Boolean).map(label).join('、');
const author=row=>row?.origin ? '<small>原稿 '+esc(label(row.origin))+'</small>' : '';
const sourceOf=part=>part.fragment.materialSource;
export function sourceLabel(part) {
  const source=sourceOf(part);
  if (part.source==='本地改稿' || !source || source.bundled) return part.source;
  return '作者包·'+source.authorId+(source.origin && source.origin.authorId!==source.authorId?' · 原稿 '+source.origin.authorId:'');
}
export function materialEditions(ui,node,parts,cat) {
  const published=parts.find(p=>p.fragment.materialTargetId)?.fragment;
  const id=published?.materialTargetId || cat?.id;
  const options=id ? ui.bridge?.sharedMaterials?.sources?.(id) || [] : [];
  const used=new Map();
  for (const part of parts) {
    if (!part.hasText) continue;
    const source=sourceOf(part);
    const local=part.source==='本地改稿';
    const name=local ? part.source : source ? label(source) : part.source;
    const parent=local && source ? label(source) : source ? origin(source) : '';
    const key=JSON.stringify([local,source?.key,name,parent,source?.origin]);
    if (!used.has(key)) used.set(key,{name,parent,credit:author(source),body:false,count:0});
    const record=used.get(key);
    if(part.entry.shortNumber?.includes('_S')) record.count++;
    else record.body=true;
  }
  if(!used.size && cat?.materialSource && !cat.materialSource.bundled)
    used.set(cat.id,{name:label(cat.materialSource),parent:origin(cat.materialSource)});
  const mixed=used.size>1,choices=options.length>1;
  const active=options.find(r=>r.selected);
  if (!choices && !mixed && ![...used.values()].some(r=>r.parent) &&
      !parts.some(p=>sourceOf(p) && !sourceOf(p).bundled) && !(!parts.length && cat?.materialSource && !cat.materialSource.bundled)) return '';
  const title=[mixed?'混合来源·'+used.size:'资料来源',choices?'另有'+(options.length-1)+'版':''].filter(Boolean).join(' · ');
  const select=(key,text)=>`<button type="button" class="lj-button" data-detail-action="source" data-target="${esc(id)}" data-key="${esc(key)}">${esc(text)}</button>`;
  const usedRows=[...used.values()].map(r=>{
    const kind=[r.body && '正文',r.count && '切片·'+r.count].filter(Boolean).join('、');
    return `<div><span>${esc(kind)}</span><span>${esc(r.name)}${r.credit || ''}${r.parent?'<small>改编自 '+esc(r.parent)+'</small>':''}</span></div>`;
  }).join('');
  const selection=choices ? options.map(o=>`<div><span>${o.selected?'当前版本':'可选版本'}</span><span>${esc(label(o))}${author(o)}${origin(o)?'<small>改编自 '+esc(origin(o))+'</small>':''}</span>${o.selected?'':select(o.key,'采用此版')}</div>`).join('')+
    (active?'<div><span>整条采用</span><span>正文与配套切片一起切换，保留本地改稿。</span>'+select('','跟随作品')+'</div>':'') : '';
  const ref=materialReference(ui.engine.data.materialLibrary?.numberBook,node.shortNumber);
  const address=ref && ref!==node.shortNumber ? '<div><span>跨作品引用</span><span>'+numberBadge(ref)+'</span></div>' : '';
  return `<details class="lj-mat-editions" data-overview="editions"><summary>${esc(title)}</summary><div>${address}${mixed || !choices || parts.some(p=>p.record)?usedRows:''}${selection}</div></details>`;
}
