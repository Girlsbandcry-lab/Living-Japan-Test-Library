# 查阅、输出与模式设置

[查阅机制](../mechanism.md)　[复审入口](../README.md)

取自本机 v20261224.4 的 `ui/workshop/models.mjs`。以下是供审阅的文字副本，行号按当日安装文件。只包含程序定义，不含运行时的个人设置。

## 第 28 至 49 行

~~~~text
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
    if(fields.leadSearches===''||n===defaultSearches)localStorage.removeItem(searchSetting);
    else if(Number.isSafeInteger(n)&&n>=0)localStorage.setItem(searchSetting,String(n));
  }
  for(const role of Object.keys(roles)){
    if(role!=='sort'&&['whole','stream'].includes(fields[role+'Mode']))localStorage.setItem('huodian-studio:'+role+'-mode',fields[role+'Mode']);
    const profile=fields[role];
~~~~
