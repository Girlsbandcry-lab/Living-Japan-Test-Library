import {expandPresetRows} from './preset-variables.mjs';
// HD-STUDIO-LAYERS · 山雀六个位置，四岗写手各保留原五项。空栏不发，不生成示范对话。
const craft={lead:'统筹判断',write:'地点写法',category:'分类写法',nature:'环境写法',event:'活动写法'};
export function studioRows(role,edits={}){
  const names={task:'任务确认',source:'通用资料分析',craft:craft[role],...(role==='lead'&&{communication:'沟通策略'}),review:role==='lead'?'派单自检':'文风自检',format:'格式核对'};
  return Object.entries(names).map(([id,name])=>({
    kind:'layer',id,name,role:'system',enabled:true,content:edits?.[id]||''
  }));
}
export function authorContract(role,setup,title,{identity,task,style,format}){
  const rows=studioRows(role,setup.layers).filter(r=>r.content.trim()).map(r=>({...r,kind:'text'}));
  const content=[identity,task,style,...expandPresetRows(rows,title).map(r=>r.content),format].filter(Boolean).join('\n\n');
  return [{role:'system',label:title+' · 职责与交回格式',content}];
}
export function handoff(role,allowLookup=false){
  if(role!=='lead')return '从第一项原序号开始，按〈交稿〉填写。';
  return allowLookup?'按〈交回格式〉选一种交法，不把查阅请求和答复写在一起。':'答复用 <content> 包裹，有操作再按〈交回格式〉另附。';
}
