// HD-STUDIO-READ-LOG · 当前问题的查阅存在回件上。旧版查阅只供作者回看。
import {preparePlaceIndex} from './research-places.mjs';
import {prepareMaterialIndex} from './research-materials.mjs';
import {directoryRows} from './sites.mjs';

export const defaultSearches=2;
export const searchSetting='huodian-studio:lead-searches';
export function searchLimit(raw=globalThis.localStorage?.getItem?.(searchSetting)){
  const n=Number(raw);
  return raw!=null&&raw!==''&&Number.isSafeInteger(n)&&n>=0?Math.min(n,defaultSearches):defaultSearches;
}
export async function prepareLeadCatalog(env,p){
  await Promise.all([preparePlaceIndex(env,p),prepareMaterialIndex(env,p)]);
}
export function overview(env,p){
  if(p.amends)return '';
  const rows=directoryRows(env,p);
  if(!rows.length)return '';
  const own=new Set(env.current(p).map(r=>r.id));
  const count=rows.filter(r=>!own.has(r.id)).length;
  return count?'本次选址范围另有 '+count+' 处底图地点可按需查阅。':'';
}

const array=v=>Array.isArray(v)?v.filter(Boolean):[];
export function directHit(row){
  if(row.提及||row.请求?.类型==='周边'||row.地点?.length!==1)return;
  const place=row.地点[0];
  if(place&&place.直属数==null&&place.距离米==null&&Array.isArray(place.下辖))return place;
}
export function readLogRows({paths,readings}={}){
  const records=array(readings);
  if(!paths?.length)return records;
  const hits=records.map(directHit).filter(Boolean);
  const mentioned=array(paths).flatMap(row=>{
    const left=array(row.地点).filter(p=>!hits.some(t=>
      t.id!=null&&p.id!=null?t.id===p.id:t.路径&&p.路径===t.路径));
    return left.length?[{...row,地点:left,提及:true}]:[];
  });
  return [...mentioned,...records];
}
export const readingCount=rows=>array(rows).filter(r=>r.status!=='limited').length;
export function lookupLine(row){
  const item=[row.action,row.target].filter(Boolean).join(' ');
  return [item,row.summary].filter(Boolean).join(' · ');
}

function oldPlace(t){
  const items=array(t.下辖).map((name,i)=>t.下辖统计?.[i]>0?name+'（'+t.下辖统计[i]+'）':name);
  const count=t.直属数??(Array.isArray(t.下辖)?items.length:null);
  return [t.路径,t.性质&&'〔'+t.性质+'〕',t.距离米!=null&&'直线约 '+Math.round(t.距离米)+' 米',
    count!=null&&'直属 '+count+' 处',items.join('、')].filter(Boolean).join('  ');
}
export function oldFinding(row){
  const places=array(row.地点),types=array(row.点位分类候选),terms=array(row.词条);
  const hit=directHit(row),directory=array(row.目录),groups=array(row.圈层);
  const counts=[row.提及?'提问中提及':hit?'直属 '+hit.下辖.length+' 处':places.length?'地点 '+places.length+' 处':'',
    !hit&&directory.length&&(directory[0].stat||directory[0].kind||'目录'),
    groups.length&&'同级片区 '+groups.reduce((n,g)=>n+array(g.items).length,0)+' 个',
    types.length&&'分类候选 '+types.length+' 项',terms.length&&'词条 '+terms.length+' 项',
    row.参考?.length&&'已选参考 '+row.参考.length+' 条'].filter(Boolean);
  const label=(row.查询||'以往查阅')+' · '+(counts.join(' · ')||(row.说明?'查看说明':'未找到'));
  const lines=[row.说明,...(directory.length&&hit?[]:places).map(t=>row.提及?t.路径:oldPlace(t)),
    ...directory.map(n=>[n.code,n.path||n.name,n.kind,n.stat,n.detail,n.body].filter(Boolean).join('  ')),
    ...groups.flatMap(g=>[g.owner+' 下与「'+g.focus+'」同级的片区',
      ...array(g.items).map(x=>[x.name,'直属 '+x.count+' 处',x.intro].filter(Boolean).join('  '))]),
    row.参考?.length&&'已按本轮选用的参考调取，原文见转交记录。',
    types.length&&'点位分类　'+types.join('、'),...terms].filter(Boolean);
  return {label,lines};
}
export function lookupText(rows){
  return array(rows).map(row=>{
    if(row.action||row.summary)return lookupLine(row);
    const {label,lines}=oldFinding(row);
    return [label,...lines].join('\n');
  }).join('\n');
}
