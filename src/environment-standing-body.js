const textPrefix='P/LJ_FRAGMENT_';
export const isEnvironmentLayer = layer => layer==='TN' || layer==='EV';
export const isStandingBody = row => Boolean(row && (row.standingBody || row.ownBody || row.id?.startsWith('@own/')));

function ownSlot(id) {
  if (!id?.startsWith('@own/')) return null;
  const parts=id.split('/');
  if (parts.length!==3) return null;
  try { return {categoryId:decodeURIComponent(parts[1]),regionId:decodeURIComponent(parts[2])}; }
  catch { return null; }
}

export function standingTextSlots(overrides) {
  const slots=new Map();
  for (const table of [overrides?.orphans,overrides?.records]) {
    for (const [key,row] of Object.entries(table || {})) {
      if (!key.startsWith(textPrefix+'%40own%2F') || typeof row?.body!=='string') continue;
      try {
        const id=decodeURIComponent(key.slice(textPrefix.length));
        if (!row.packageId || 'P/'+row.packageId===key) slots.set(id,row);
      } catch { /* Unrelated legacy text record with an invalid escape. */ }
    }
  }
  return slots;
}

// LJ-QUEUE-3.2-STANDING: keep genuine legacy text at its stable package address, under a real directory.
export function projectStandingBodies(library,overrides,defaultRegion,redirects) {
  const slots=standingTextSlots(overrides);
  let records=overrides?.records || {};
  const categoryFor=id=>library.categories[id] || library.categories[redirects[id]];
  for (const [id,row] of slots) {
    if (library.fragments[id] || !row.body.trim()) continue;
    const slot=ownSlot(id), category=categoryFor(slot?.categoryId);
    if (isEnvironmentLayer(category?.layer)) library.fragments[id]={id,categoryId:category.id,regionId:slot.regionId || defaultRegion};
  }
  for (const [id,row] of Object.entries(library.fragments)) {
    if (!isStandingBody(row)) continue;
    const slot=ownSlot(id), category=categoryFor(row.categoryId || slot?.categoryId);
    if (!isEnvironmentLayer(category?.layer)) continue;
    const key=textPrefix+encodeURIComponent(id);
    const custom=overrides?.records?.[key] || overrides?.orphans?.[key];
    if (!(row.body?.trim() || row.sharedBodyRef?.hasText || custom?.body?.trim())) {
      delete library.fragments[id];
      continue;
    }
    if (custom && !records[key]) {
      if (records===overrides?.records) records={...records};
      records[key]=custom;
    }
    const {ownBody,...fragment}=row;
    library.fragments[id]={...fragment,categoryId:category.id,standingBody:true,
      familyId:row.familyId || '@own',title:row.title || category.name,regionId:row.regionId || slot?.regionId || defaultRegion};
  }
  return records;
}
