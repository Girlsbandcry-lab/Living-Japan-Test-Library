// HD-STUDIO-BUILTIN · 内置与可下载的酒馆预设共用一份原稿，编辑只改本岗副本。
import lead from '../../assets/workshop/山雀统筹（制作台内置）.json' with {type:'json'};
import write from '../../assets/workshop/无头地点写手（制作台内置）.json' with {type:'json'};
import {presetRows} from './envelope.mjs';
import {nativePreset} from './native-request.mjs';

export const builtinNames={lead:'山雀统筹',write:'无头地点写手'};
export function builtinPreset(role){
  const name=builtinNames[role];
  if(!name)return;
  const source=role==='lead'?lead:write;
  const byId=new Map(source.prompts.map(p=>[p.identifier,p]));
  const rows=source.prompt_order.find(p=>p.character_id===100001).order.map(({identifier:id,enabled})=>{
    const p=byId.get(id);
    return {id,enabled,name:p.name,role:p.role,content:p.content,marker:p.marker,
      absolute:p.injection_position===1,depth:p.injection_depth,order:p.injection_order};
  });
  return {...presetRows({name,rows,native:nativePreset(name,source)}),builtin:role};
}
