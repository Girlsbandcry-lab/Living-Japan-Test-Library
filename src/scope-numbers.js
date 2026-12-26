// LJ-SCOPE-NUMBER · 预设和组合各自登记。官方号固定，个人号只往后发，名称和排列顺序不参与。
const officialGroups=new Map(Object.entries({
  jp:1,hokkaido:2,tohoku:3,kanto:4,hokuriku:5,tokai:6,kinki:7,chugoku:8,shikoku:9,
  'kyushu-n':10,'kyushu-s':11,okinawa:12,metro:13,'kitakanto-koshin':14,
  'tohoku-nihonkai':15,'tohoku-pacific':16,'tokai-coast':17,'tokai-gifu':18,
  'kinki-central':19,'kinki-wakayama':20,sanin:21,sanyo:22,'shikoku-seto':23,
  'shikoku-pacific':24,'kyushu-s-main':25,
  'hokkaido-sw':26,'hokkaido-nw':27,'hokkaido-east':28,'kinki-north':29,
  amami:30,'okinawa-main':31,sakishima:32,
}));
const code=(prefix,n)=>prefix+String(n).padStart(6,'0');
const localCivil=/^@(CL_P[789]\d{5})\/civil$/;

// 同一作品的地图和词条用同一来源。作品内的历法号不占用个人库的号。
export function workCalendarOwner(file){
  const {authorId,mapId,workId}=file;
  if(!authorId)return '';
  let work=workId || (mapId?.startsWith(authorId+'-') && mapId.slice(authorId.length+1));
  if(file.format==='living-japan-materials' && file.calendarWorkId && work===file.calendarWorkId+'-materials')work=file.calendarWorkId;
  return work?'@work:'+authorId+'/'+work:'';
}
export function workRealm(file,id){
  if(scopeNumberQuery(id)==='CL_P000001')return 'gregorian';
  const owner=workCalendarOwner(file);
  if(!owner || id==='gregorian' || id===owner || id?.startsWith(owner+'/calendar/'))return id;
  if(!id)return owner;
  return owner+'/calendar/'+encodeURIComponent(id)+(id.startsWith('@') && id.endsWith('/civil')?'/civil':'');
}

export function workCalendarSpec(file,spec,id=spec?.realmId) {
  if(!spec || typeof spec!=='object')return spec;
  if(calendarNumberConflict(id,spec))throw Error('历法编号和内附定义不符，请核对 '+id+' 与 '+(spec.realmId || spec.name || '历法')+'。');
  const realmId=workRealm(file,id);
  if(!realmId || realmId===spec.realmId)return spec;
  const name=spec.name || (id && !numberedScopeId(id) && !id.startsWith('@') && !id.includes('/') && id);
  return {...spec,realmId,...(name && {name})};
}

export function workRealmRule(file,rule){
  if(!rule)return rule;
  const id=rule.realmId || rule.worldCalendar?.realmId;
  if(!id || id==='gregorian' || id==='CL_P000001' || calendarNumberConflict(id,rule.worldCalendar))return rule;
  const reference=!rule.worldCalendar && (!rule.daylightProfile && !rule.timeStasis && !rule.isolateParentUniversal ||
    [...(file.places || []),...(file.regions || [])].some(row=>{
      const other=row.realmOverride;
      return typeof other?.worldCalendar==='object' && (other.realmId || other.worldCalendar.realmId)===id;
    }));
  if(!reference && !numberedScopeId(id) && file.worldCalendar?.realmId!==id &&
    !rule.worldCalendar?.cycleMode && !rule.worldCalendar?.months && !rule.worldCalendar?.customWeathers)return rule;
  const realmId=workRealm(file,id);
  return {...rule,realmId,...(rule.worldCalendar && {worldCalendar:workCalendarSpec(file,rule.worldCalendar,id)})};
}

export function scopeNumberQuery(text){
  const key=String(text || '').normalize('NFKC').trim().toUpperCase().replace(/^#/,'');
  return /^(?:CL_P|RG_G)\d{6}$/.test(key)?key:'';
}
export function numberedScopeId(id){
  return localCivil.exec(id)?.[1] || scopeNumberQuery(id);
}
export function calendarNumberConflict(id,spec){
  const declared=spec?.realmId;
  const a=numberedScopeId(id),b=numberedScopeId(declared);
  if(!a && !b)return false;
  return a.startsWith('RG_G') || b.startsWith('RG_G') || !!(id && declared && id!==declared) ||
    spec==='gregorian' && a!=='CL_P000001';
}
export function personalScopeNumber(id){
  const value=numberedScopeId(id);
  return value && Number(value.slice(4))>=700000 ? value : '';
}
export function nextScopeNumber(raw,prefix,ids=[],placeEntries) {
  let last=Math.max(699999,raw?.numberBook?.[prefix] || 0);
  for(const id of ids){
    const number=personalScopeNumber(id);
    if(number.startsWith(prefix))last=Math.max(last,Number(number.slice(4)));
  }
  // 一时找不到定义的引用也占号。不能让下一件同号新建的对象接走原稿。
  const used=new Set();
  const mark=id=>{if(id)used.add(personalScopeNumber(id))};
  if(prefix==='CL_P'){
    mark(raw?.boardRealmOverride?.realmId);
    for(const list of Object.values(placeEntries || {}))for(const entry of list)if(!entry.withdrawn)mark(entry.realmId);
    for(const id of Object.keys(raw?.calendarByRealm || {}))mark(id);
    for(const row of Object.values(raw?.regions || {}))mark(row.realmOverride?.realmId);
  }
  for(const row of Object.values(raw?.fragments || {}))mark(prefix==='CL_P'?row.realmId:row.regionId);
  for(const row of Object.values(raw?.categories || {})){
    mark(prefix==='CL_P'?row.realmId:row.authorRegionId);
    for(const sub of Object.values(row.subjectRules || {}))mark(prefix==='CL_P'?sub.realmId:sub.regionId);
  }
  while(used.has(code(prefix,last+1)))last++;
  if(last>=999999)throw Error('本库的 '+prefix+' 编号已用完。');
  return code(prefix,last+1);
}
export function recordScopeNumber(raw,id) {
  const number=personalScopeNumber(id);
  if(!number)return;
  const prefix=number.slice(0,4), book=raw.numberBook ||= {};
  book[prefix]=Math.max(book[prefix] || 0,Number(number.slice(4)));
  book['origin/'+number] ||= crypto.randomUUID();
}

// 保留原稿的内部编号。已有对象和作品以原身份排入独立号段，未选历法和指定地点不占号。
export function scopeNumbers(prefix,ids,japan=false,book={}) {
  const table=new Map(),taken=new Map();
  const put=(id,number)=>{
    if(taken.has(number) && taken.get(number)!==id)throw Error('编号 '+number+' 对应多个对象，请先核对来源。');
    taken.set(number,id);
    table.set(id,number);
  };
  const older=[];
  for(const id of new Set(ids)){
    if(!id)continue;
    if(prefix==='RG_G' && japan && officialGroups.has(id))put(id,code(prefix,officialGroups.get(id)));
    else if(prefix==='CL_P' && id==='gregorian')put(id,'CL_P000001');
    else if(personalScopeNumber(id).startsWith(prefix))put(id,personalScopeNumber(id));
    else if(book[prefix+'/'+id])put(id,book[prefix+'/'+id]);
    else older.push(id);
  }
  for(const id of older.sort()){
    let hash=2166136261;
    for(const ch of prefix+'/'+id)hash=Math.imul(hash^ch.charCodeAt(0),16777619);
    const start=100000+(hash>>>0)%600000;
    let n=start;
    while(taken.has(code(prefix,n)) || book['owner/'+code(prefix,n)] && book['owner/'+code(prefix,n)]!==id){
      n=n===699999?100000:n+1;
      if(n===start)throw Error('本库的 '+prefix+' 编号已用完。');
    }
    put(id,code(prefix,n));
  }
  return table;
}

export function rememberScopeNumbers(raw,table) {
  for(const [id,number] of table){
    const n=Number(number.slice(4));
    if(n<100000 || n>=700000)continue;
    const book=raw.numberBook ||= {};
    book[number.slice(0,4)+'/'+id]=number;
    book['owner/'+number]=id;
  }
}
