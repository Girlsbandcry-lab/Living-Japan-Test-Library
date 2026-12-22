// HD-STUDIO-WORK-ID · 工程只在本机使用，作品的作者、编号和上游随作品走。
export const freshId=()=>crypto.randomUUID().replaceAll('-','');
export const workIdentity=p=>({authorId:p.authorId||'trial',workId:p.workId||p.id});
export const ownsDraft=(p,f)=>{
  const {authorId,workId}=workIdentity(p);
  return f?.authorId===authorId&&f.workId===workId;
};
export const workKey=p=>{
  const {authorId,workId}=workIdentity(p);
  return authorId+'/'+workId;
};
const profileKey='huodian-studio:creator:1';
export function localAuthor(storage=globalThis.localStorage){
  const cached=storage?.getItem(profileKey);
  return cached?JSON.parse(cached):null;
}
function unusedId(used){
  let id;
  do{id=freshId();}while(used.has(id));
  return id;
}
export function newNumbers(list=[],author=''){
  const used=new Set(list.flatMap(p=>[p.id,p.authorId,p.workId]));
  used.add(author);
  const id=unusedId(used);
  used.add(id);
  return {id,workId:unusedId(used)};
}
export async function authorForCreation(list=[]){
  const create=()=>{
    const profile=localAuthor();
    if(profile)return profile;
    const next={id:unusedId(new Set(list.flatMap(p=>[p.authorId,p.workId,p.id]))),name:''};
    globalThis.localStorage?.setItem(profileKey,JSON.stringify(next));
    return next;
  };
  return globalThis.navigator?.locks?navigator.locks.request(profileKey,create):create();
}
export function storeAuthor(profile){
  if(!/^[0-9a-f]{32}$/.test(profile.id)||typeof profile.name!=='string')throw Error('请选择从制作台保存的作者身份文件。');
  localStorage.setItem(profileKey,JSON.stringify({id:profile.id,name:profile.name.trim()}));
}
export function declaredBy(file){
  return {authorId:file.authorId,workId:file.workId,title:file.title,version:file.version};
}

// HD-STUDIO-PLACE-ORIGIN · 直接在公开地点上改稿只交差异。旧整套作品和指定增补沿用原有关系。
export function withPlaceOrigins(file,board,project){
  if(!project || project.amends || project.continuedFrom || file.basedOn || file.placeDependencies?.length)return file;
  const official=board.works?.find(work=>work.bundled && work.mapId===file.mapId);
  if(!official || workKey(file)===workKey(official))return file;
  const publicIds=new Set(official.places.map(row=>row.id));
  const origins=file.places.filter(row=>publicIds.has(row.id)).map(row=>({placeId:row.id,...declaredBy(official)}));
  return origins.length?{...file,placeOrigins:origins}:file;
}

function stable(value){
  if(Array.isArray(value))return value.map(stable);
  if(!value||typeof value!=='object')return value;
  return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]));
}
export async function releaseStamp(components){
  const parts=components.filter(Boolean).map(({version,...content})=>stable(content));
  const bytes=new TextEncoder().encode(JSON.stringify(parts));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
export function issueNumber(p,file,stamp){
  const prior=p?.issued;
  if(prior?.stamp===stamp)return prior.version;
  const base=prior?.version??(p&&!p.workId?file.version:0);
  const next=Math.max(file.version,base+1);
  if(!Number.isSafeInteger(next))throw Error('作品版本号已到上限。');
  return next;
}
