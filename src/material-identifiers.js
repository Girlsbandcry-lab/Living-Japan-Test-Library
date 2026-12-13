// LJ-SHORT-MATERIAL-ID: published works derive the same compact keys in every installation.
const width = 8;
const modulus = 36n ** BigInt(width);
const prefixes = {directory:'D',category:'T',subject:'U',fragment:'F',region:'R'};
const legacyShared = /^@shared\/([0-9a-f]{64})\/(.+)$/;
const legacyCategory = /^(?:dir|leaf)-[0-9a-z]+$/;
const legacyFragment = /^(leaf-[0-9a-z]+|T[0-9A-Z]{8})-(body|[0-9a-z]+)$/;
const encoder = new TextEncoder();

function code(kind, input) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of encoder.encode(JSON.stringify(input))) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return prefixes[kind]+(hash%modulus).toString(36).toUpperCase().padStart(width,'0');
}

export function compactSourceId(id,kind) {
  if (typeof id!=='string') return id;
  if (kind==='category' && legacyCategory.test(id)) {
    const type=id.startsWith('dir-')?'directory':'category';
    return code(type,['folder-source',id]);
  }
  const variant=kind==='fragment' && legacyFragment.exec(id);
  return variant ? code('fragment',['folder-source',compactSourceId(variant[1],'category'),variant[2]]) : id;
}

export function sharedMaterialId(workKey,localId,kind) {
  return '@'+code(kind,['shared',workKey,compactSourceId(localId,kind)]);
}

export function compactLegacySharedId(value,kind) {
  const matched=typeof value==='string'&&legacyShared.exec(value);
  return matched ? sharedMaterialId(matched[1],matched[2],kind) : value;
}

export function isSharedMaterialId(id) {
  return typeof id==='string' && (/^@[TUFR][0-9A-Z]{8}$/.test(id)||legacyShared.test(id));
}

export function compactWorkSourceIds(work) {
  if (!work) return work;
  // User-supplied publication identifiers remain local to the source work.
  const unique=(rows,kind)=>{
    const original=new Map();
    return rows.map(row=>{
      const id=compactSourceId(row.id,kind);
      if (original.has(id) && original.get(id)!==row.id) throw Error('作品中的两个来源编号对应同一短号 '+id+'，请为其中一项指定独立编号。');
      original.set(id,row.id);
      return id===row.id?row:{...row,id};
    });
  };
  const categories=unique(work.categories||[],'category').map(c=>c.parentId?{...c,parentId:compactSourceId(c.parentId,'category')}:c);
  const fragments=unique(work.fragments||[],'fragment').map(f=>({...f,categoryId:compactSourceId(f.categoryId,'category')}));
  if (!work.bindings?.length) return {...work,categories,fragments};
  const spatial=new Set((work.categories || []).filter(c=>c.layer==='IN' || c.layer==='EX').map(c=>c.id));
  const slices=new Set((work.fragments || []).filter(f=>spatial.has(f.categoryId) && !f.ownBody).map(f=>f.id));
  const bindings=work.bindings.map(b=>({...b,categoryId:compactSourceId(b.categoryId,slices.has(b.categoryId)?'fragment':'category')}));
  return {...work,categories,fragments,bindings};
}

// Check every edition, including inactive ones, before a new identity can be published.
export function verifySharedIds(works) {
  const owners=new Map();
  function claim(workKey,local,kind) {
    const id=sharedMaterialId(workKey,local,kind), owner=JSON.stringify([workKey,compactSourceId(local,kind)]);
    if (owners.has(id)&&owners.get(id)!==owner) throw Error('词条作品的短编号冲突 '+id+'，请为新来的条目指定另一个来源编号。');
    owners.set(id,owner);
  }
  for(const work of works) for(const v of work.versions) {
    const owner=work.lineageKey || work.key;
    const dirs = new Set(v.categories.map(c=>compactSourceId(c.id,'category')));
    for(const c of v.categories) claim(owner,c.id,'category');
    for(const f of v.fragments) {
      claim(owner,f.id,'fragment');
      if (f.subjectId) claim(owner,f.subjectId,dirs.has(compactSourceId(f.subjectId,'category')) ? 'subject' : 'category');
    }
    for(const r of v.regions||[]) claim(owner,r.id,'region');
  }
}
