# 内置原稿选择

[查阅机制](../mechanism.md)　[复审入口](../README.md)

取自本机 v20261224.4 的 `ui/workshop/builtin-source.mjs`。以下是供审阅的文字副本，行号按当日安装文件。只包含程序定义，不含运行时的个人设置。

## 第 1 至 43 行

~~~~text
import lead from '../../assets/workshop/山雀统筹（制作台内置）.json' with {type:'json'};
import write from '../../assets/workshop/无头地点写手（制作台内置）.json' with {type:'json'};
import category from '../../assets/workshop/无头分类写手（制作台内置）.json' with {type:'json'};
import nature from '../../assets/workshop/无头环境写手（制作台内置）.json' with {type:'json'};
import event from '../../assets/workshop/无头活动写手（制作台内置）.json' with {type:'json'};

import {nativeSlots} from './native-slots.mjs';

export const builtinSources={
  lead:{name:'山雀统筹',source:lead},
  write:{name:'无头地点写手',source:write},
  category:{name:'无头分类写手',source:category},
  nature:{name:'无头环境写手',source:nature},
  event:{name:'无头活动写手',source:event}
};

const rulesRow=()=>({kind:'rules',name:'任务规则与交回格式',role:'system',enabled:true});
const inputRow=()=>({kind:'input',name:'本次资料与任务',role:'user',enabled:true});
const external=new Set(['worldInfoBefore','worldInfoAfter','personaDescription','charDescription','charPersonality','scenario','dialogueExamples','agentTask','agentResults']);
export function presetRows(source){
  const rows=[];
  let rules=false,input=false;
  for(const r of source.rows){
    if(r.id==='agentSystemPrompt'){
      if(!rules&&!input){rows.push(rulesRow());rules=true;}
      continue;
    }
    if(r.id==='chatHistory'){
      if(!input){rows.push(inputRow());input=true;}
      continue;
    }
    const slot=source.native&&Object.hasOwn(nativeSlots,r.id);
    const kind=slot?'slot':r.marker||external.has(r.id)?'external':r.content?.trim()?'text':'empty';
    rows.push({kind,id:r.id,name:slot?nativeSlots[r.id]:r.name,role:r.role||'system',content:kind==='text'?r.content:'',
      initial:!!r.enabled,enabled:!!r.enabled&&(kind==='slot'||kind==='text'),
      ...(r.triggered===false?{triggered:false}:{}),
      ...(source.native&&kind==='text'?{originalContent:r.content}:{}),
      ...(r.absolute&&(slot||kind==='text')?{depth:r.depth??4,order:r.order??100}:{})});
  }
  if(!rules)rows.unshift(rulesRow());
  if(!input)rows.push(inputRow());
  return {name:source.name,rows,...(source.native?{native:source.native}:{})};
}
~~~~
