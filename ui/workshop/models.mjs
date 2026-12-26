// HD-STUDIO-MODELS · 作品不携带连接，各分工分别选择。
import {termWriters} from './term-work.mjs';
import {defaultSearches,searchSetting} from './research.mjs';
const key='huodian-studio:connections:2';
const choices=()=>JSON.parse(localStorage.getItem(key)||localStorage.getItem('huodian-studio:connections:1')||'{}');
export const host=parent.huodianStudio;
export const roles={sort:'按标题分拣',lead:'山雀统筹',write:'地点写手',...termWriters};
export const names=()=>host.profiles();
// 连接编号只留在本机。同名重建、旧版仅记名称的选择都等作者重新确认。
export function configured(role){
  const saved=choices()[role];
  return typeof saved==='string'?saved:saved?.name||'';
}
export function selected(role){
  const saved=choices()[role];
  return saved?.id && host.profileId(saved.name)===saved.id?saved.name:'';
}
export function saveChoices(values){
  const result=choices();
  for(const role of Object.keys(roles)){
    if(!Object.hasOwn(values,role))continue;
    const name=values[role],id=host.profileId(name);
    if(name&&id)result[role]={name,id};
    else delete result[role];
  }
  localStorage.setItem(key,JSON.stringify(result));
}
export const defaultOutput=60000;
const limitKey=(role,profile)=>'huodian-studio:limit:'+role+':'+profile;
export const receivedAs=role=>role==='sort'?'whole':localStorage.getItem('huodian-studio:'+role+'-mode')||'stream';
export function outputBudget(role,profile){
  const value=Number(localStorage.getItem(limitKey(role,profile)));
  if(Number.isSafeInteger(value)&&value>0)return value;
  return defaultOutput;
}
const thinkingKey=(role,profile)=>'huodian-studio:thinking:'+role+':'+host.profileId(profile);
export function thinkingMode(role,profile){
  const saved=profile&&globalThis.localStorage?.getItem(thinkingKey(role,profile));
  return host.route?.(profile,role,saved)?.mode||'auto';
}
export function storeModes(fields){
  if(fields.leadSearches!=null){
    const n=Number(fields.leadSearches);
    if(fields.leadSearches===''||n>=defaultSearches)localStorage.removeItem(searchSetting);
    else if(Number.isSafeInteger(n)&&n>=0)localStorage.setItem(searchSetting,String(n));
  }
  for(const role of Object.keys(roles)){
    if(role!=='sort'&&['whole','stream'].includes(fields[role+'Mode']))localStorage.setItem('huodian-studio:'+role+'-mode',fields[role+'Mode']);
    const profile=fields[role];
    const thinking=fields[role+'Thinking'];
    if(profile&&['auto','on','off'].includes(thinking))localStorage.setItem(thinkingKey(role,profile),thinking);
    const value=fields[role+'Limit'],v=Number(value);
    if(!profile||value==null)continue;
    const key=limitKey(role,profile);
    if(value===''||v===defaultOutput)localStorage.removeItem(key);
    else if(Number.isSafeInteger(v)&&v>0)localStorage.setItem(key,String(v));
  }
}
export const thinkingName=info=>info?.forced?(info.mode==='off'?'仅预设拦思考':'开启思考（渠道默认）'):info?.request==='disable'?'请求关闭':
  info?.request==='enable'?'请求开启':info?.request==='return'?'向酒馆请求返回':'按渠道默认';
export function sentAs(role,profile){
  return host.route?.(profile,role,thinkingMode(role,profile))||{};
}
export function model(role){
  const value=selected(role);
  if(!value)throw Error('请先在「模型连接」选择'+roles[role]+'要用的连接。');
  return value;
}
