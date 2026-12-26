// HD-TERM-ASSIGN · 核对时按实际勾选的分工读取连接和预设，同一单可以有不同写手。
import {writerRole} from './term-work.mjs';
import {selected,receivedAs,outputBudget,roles} from './models.mjs';
import {promptFor} from './prompts.mjs';
export function writerRoutes(rows){
  const writers={},labels=[],missing=[];
  for(const role of new Set(rows.filter(j=>!j.typeOnly).map(writerRole))){
    const profile=selected(role),mode=receivedAs(role);
    if(profile)labels.push(profile);else missing.push(roles[role]);
    writers[role]={profile,mode,limit:outputBudget(role,profile),prompt:promptFor(role)};
  }
  const group=Object.keys(writers);
  const names=[...new Set(labels)];
  return {writers,profile:missing.length?'':names.join('、'),label:missing.length?'未选'+missing.join('、'):group.length>1?group.length+' 位写手 · '+names.join('、'):names[0]||'仅建分类',
    mode:group.length>1?'separate':group.length?writers[group[0]].mode:'stream'};
}
export function syncReceiveMode(p,ui,batch){
  const jobs=batch.jobs.filter(j=>!j.typeOnly);
  if(!jobs.length)return;
  const roles=[...new Set(jobs.map(writerRole))];
  const key=JSON.stringify([jobs.map(j=>j.id),batch.resume,roles.map(r=>[r,receivedAs(r)])]);
  if(ui.receiveKey===key)return;
  const prior=(batch.resume&&p.run?.mode)||jobs[0].receiveMode;
  ui.mode=prior&&(prior!=='separate'||roles.length>1)?prior:roles.length>1?'separate':receivedAs(roles[0]);
  ui.receiveKey=key;
}
export const modeText={stream:'流式 · 逐条接收',whole:'非流式 · 整批等待',separate:'按各写手设置'};
export function modesFor(setup){
  const {stream,whole}=modeText;
  return setup.mode==='separate'?{separate:modeText.separate,stream,whole}:{stream,whole};
}
export const receiveMode=(mode,row)=>mode==='separate'?row.mode:mode;
