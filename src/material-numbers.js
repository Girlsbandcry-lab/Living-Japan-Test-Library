import {JAPAN_SPATIAL_DIRECTORY} from '../data/materials/japan-spatial-directory.js';
import {officialMaterialNumbers} from './material-number-register.js';

// LJ-R73-NUMBER: the public number follows an object, never a name, directory path or display position.
const official = new Map();
for (const {layer,id} of JAPAN_SPATIAL_DIRECTORY) official.set(layer+'_C/'+id,id);
const prefixFor = (layer,role) => layer+'_'+role;
const code = (prefix,n) => prefix+String(n).padStart(6,'0');
const entry = (prefix,id) => prefix+'/'+id;
for (const [prefix,ids] of Object.entries(officialMaterialNumbers)) {
  ids.forEach((id,i)=>{if(id) official.set(entry(prefix,id),code(prefix,i+1));});
}
const environmental = layer => layer==='TN'||layer==='EV';
export const isOfficialTerm = (layer,id) => official.has(entry(prefixFor(layer,'T'),id));
export const isMaterialNumber = id => /^(?:TN|EV)_[DTS]\d{6}$|^(?:IN|EX)_[CS]\d{6}$/.test(id);
export function parseMaterialNumberQuery(query) {
  const value=String(query ?? '').normalize('NFKC').trim().toUpperCase().replace(/^#/,'');
  return isMaterialNumber(value) ? value : null;
}
export function publishedAddress(number) {
  if (!isMaterialNumber(number)) return;
  if (number[3]==='C') return official.get(entry(number.slice(0,4),number));
  return officialMaterialNumbers[number.slice(0,4)]?.[Number(number.slice(4))-1];
}
export function nextPersonalNumber(lib,layer,role,offset=1) {
  const prefix=prefixFor(layer,role);
  const n=Math.max(699999,lib?.numberBook?.[prefix] || 0)+offset;
  if(n>999999) throw Error('本库的 '+prefix+' 编号已用完。');
  return code(prefix,n);
}

function hashNumber(key) {
  let hash=2166136261;
  for (const ch of key) hash=Math.imul(hash^ch.charCodeAt(0),16777619);
  return hash>>>0;
}

// The receipt number is unique in this library. Its portable reference belongs to the original work.
export function materialReference(book,number) {
  return publishedAddress(number) ? number : book?.['address/'+number];
}
export function referenceTarget(book,reference) {
  return publishedAddress(reference) || book?.['ref/'+reference];
}
function claim(store,layer,role,id,personal,edition,declared) {
  if (!id) return;
  const prefix=prefixFor(layer,role), key=entry(prefix,id);
  if (official.has(key) || store.numberBook?.[key]) return;
  const book=store.numberBook ||= {};
  // Keep the high-water mark after withdrawals. Receipts and local creations have disjoint ranges.
  const issued=personal && isMaterialNumber(id) && id.startsWith(prefix) && Number(id.slice(4))>=700000;
  let n=issued ? Number(id.slice(4)) : (book[prefix] ?? 699999)+1;
  if (!personal) {
    const stable=100000+hashNumber(key)%600000;
    n=stable;
    while (book['address/'+code(prefix,n)]) {
      n=n===699999 ? 100000 : n+1;
      if (n===stable) throw Error('本库的 '+prefix+' 编号已用完。');
    }
    const explicit=isMaterialNumber(declared) && declared.startsWith(prefix);
    let slot=stable,ref=edition.lineageId+'/'+(explicit ? declared : code(prefix,slot));
    while (book['ref/'+ref] && book['ref/'+ref]!==id) {
      if (explicit) throw Error('同一作品内的两个对象使用了 '+ref+'，请为新对象指定不同编号。');
      slot=slot===699999 ? 100000 : slot+1;
      if (slot===stable) throw Error('这部作品的 '+prefix+' 编号已用完。');
      ref=edition.lineageId+'/'+code(prefix,slot);
    }
    book['ref/'+ref]=id;
    book['address/'+code(prefix,n)]=ref;
  }
  if (n>(personal ? 999999 : 699999)) throw Error('本库的 '+prefix+' 编号已用完。');
  book[prefix]=Math.max(book[prefix] || 0,n);
  if (personal) book['origin/'+code(prefix,n)] ||= crypto.randomUUID();
  if (!issued) book[key]=code(prefix,n);
}

export function recordEditionNumbers(index,works,identity) {
  for (const work of works) for (const version of work.versions) {
    const edition=identity(work,version);
    if (edition.bundled && work.authorId==='living-japan' && version.version===1 && version.mapId==='japan' &&
        work.workId==='jp-events-1005') continue;
    const layers=new Map();
    for (const c of version.categories) {
      const id=edition.category(c.id);
      layers.set(c.id,c.layer);
      if (!environmental(c.layer)) claim(index,c.layer,'C',id,false,edition,c.id);
      else if (!edition.targets.has(id)) claim(index,c.layer,'D',id,false,edition,c.id);
    }
    for (const f of version.fragments) {
      const piece=edition.pieces.get(f.id),layer=layers.get(f.categoryId);
      if (environmental(layer)) claim(index,layer,'T',piece.targetId,false,edition,f.subjectId || f.categoryId);
      if (!f.ownBody && !f.standingBody && f.environmentRole!=='base') claim(index,layer,'S',piece.id,false,edition,f.id);
    }
  }
}

export function recordPersonalNumbers(raw,live,layer,category,fragments) {
  const env=environmental(layer);
  if (category && !live.categories[category.id] && (!env || category.environmentKind==='folder'))
    claim(raw,layer,env?'D':'C',category.id,true);
  for (const f of fragments) {
    const previous=live.fragments[f.id];
    if (env && (!previous || f.subjectId && f.subjectId!==previous.subjectId)) {
      const id=f.subjectId || f.categoryId;
      if (!live.numberBook?.[entry(prefixFor(layer,'T'),id)]) claim(raw,layer,'T',id,true);
    }
    if (!previous && !f.ownBody && f.environmentRole!=='base') claim(raw,layer,'S',f.id,true);
  }
}

// Old board files without a receipt use a separate range. Resolve any ties for the whole board at once.
const boardBooks=new WeakMap();
function boardBook(lib) {
  if (boardBooks.has(lib)) return boardBooks.get(lib);
  const ids=new Set(),taken=new Set(),table=new Map();
  const add=(layer,role,id)=>{
    const key=entry(prefixFor(layer,role),id);
    if (!official.has(key) && !lib.numberBook?.[key]) ids.add(key);
  };
  for (const c of Object.values(lib.categories || {})) add(c.layer,environmental(c.layer)?'D':'C',c.id);
  for (const f of Object.values(lib.fragments || {})) {
    const layer=lib.categories?.[f.categoryId]?.layer;
    if (!layer) continue;
    if (environmental(layer)) add(layer,'T',f.subjectId || f.categoryId);
    if (!f.ownBody) add(layer,'S',f.id);
  }
  for (const key of [...ids].sort()) {
    const prefix=key.slice(0,4);
    let n=hashNumber(key)%90000;
    const start=n;
    while(taken.has(code(prefix,10000+n))) {
      n=(n+1)%90000;
      if(n===start) throw Error('地区包的 '+prefix+' 编号已用完。');
    }
    const value=code(prefix,10000+n);
    table.set(key,value);taken.add(value);
  }
  boardBooks.set(lib,table);
  return table;
}
export function materialNumber(lib,row,role) {
  if (!lib || !row) return '';
  const category=row.categoryId ? lib.categories?.[row.categoryId] : row;
  const layer=category?.layer;
  if (!layer) return '';
  if (!role) {
    if (row.spatialSlice) role='S';
    else if (row.categoryId && !row.ownBody && !row.standingBody && row.environmentRole!=='base') role='S';
    else if (!environmental(layer)) role='C';
    else if (row.categoryId || row.fragmentIds || row.environmentKind==='subject' || isOfficialTerm(layer,row.id)) role='T';
    else role='D';
  }
  const id=role==='T' ? row.subjectId || row.categoryId || row.id : role==='C' ? category.id : row.id;
  if (isMaterialNumber(id) && id.startsWith(prefixFor(layer,role))) return id;
  const key=entry(prefixFor(layer,role),id);
  return official.get(key) || lib.numberBook?.[key] || boardBook(lib).get(key) || '';
}

// LJ-R75-AUTHORSHIP: 本地改稿只替换文字，自建对象另有自己的来源编号。
export function isSelfCreatedMaterial(lib, fragment) {
  if (!lib?.numberBook || !fragment || fragment.materialSource || fragment.builtin) return false;
  const number = materialNumber(lib,fragment);
  return Boolean(number && lib.numberBook['origin/'+number]);
}
