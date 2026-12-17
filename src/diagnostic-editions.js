import {isSelfCreatedMaterial,materialNumber} from './material-numbers.js';
import {getPlaceEditionSources} from './place-prose-sources.js';

// LJ-R73-DIAGNOSTIC-EDITIONS: retain only the references used in this run, never resolve past editions from today's library.
function sourceSnapshot(source) {
  if (!source) return;
  const {key,title,authorId,workId,version,sourceId,bundled} = source;
  return {key,title,authorId,workId,version,sourceId,bundled,...(source.origin && {origin:{...source.origin}})};
}

// LJ-DIAG-SLICE · 记录展开当时的短名，不能借后来改过的名或制作原题。
export function diagnosticSliceName(category,f) {
  if (!category || !Object.hasOwn(f,'sliceLabel') || f.ownBody || f.standingBody || f.environmentRole==='base') return {};
  const label=String(f.sliceLabel ?? '').trim(), subject=f.subjectName || category.name;
  if (!label) return {subjectName:subject};
  const env=category.layer==='TN' || category.layer==='EV';
  return {sliceName:env && subject && label!==subject ? subject+' · '+label : label};
}

function materialEvidence(library,f) {
  const category=library.categories[f.categoryId];
  const env=category?.layer==='TN' || category?.layer==='EV';
  const subject=env ? materialNumber(library,f,'T') : materialNumber(library,category,'C');
  const piece=materialNumber(library,f);
  const numbers=[...new Set([subject,piece].filter(Boolean))];
  const ancestors=[];
  let parent=Object.hasOwn(f,'subjectParentId') ? library.categories[f.subjectParentId] :
    env && f.subjectId && category?.environmentKind!=='subject' && f.subjectId!==category?.id ? category : library.categories[category?.parentId];
  while (parent) {
    const number=materialNumber(library,parent,env?'D':'C');
    if (ancestors.includes(number)) break;
    ancestors.push(number);
    parent=library.categories[parent.parentId];
  }
  return {numbers,ancestors:ancestors.filter(Boolean),...diagnosticSliceName(category,f)};
}

// LJ-R75-MATCH-RULE: snapshot the applied limits, never the author's prose or event reference notes.
function matchedRule(category,f,hit) {
  const subject=category.layer==='TN' || category.layer==='EV' ? f : category;
  const rule={};
  const notice=category.layer==='EV' && hit.phaseStage==='before' && !f.environmentRole && !f.eventPreview?.leadOnly;
  for (const [key,calendarKey,owner] of [['subjectConditions','subjectCalendar',subject],['conditions','calendar',f]]) {
    if (notice && key==='conditions') continue;
    const entries=Object.entries(owner[key] || {}).filter(([,value])=>value?.length);
    if (entries.length) rule[key]=Object.fromEntries(entries);
    const calendar=owner[calendarKey];
    if (calendar?.dayPart || calendar?.timeWindows?.length)
      rule[calendarKey]={dayPart:calendar.dayPart,timeWindows:calendar.timeWindows};
  }
  return Object.keys(rule).length ? structuredClone(rule) : undefined;
}

export function captureDiagnosticEditions(d,data,packages,exclusiveEntries) {
  const library=data.materialLibrary, editions=Object.create(null);
  const custom=new Set(d.injectedPackages?.filter(row=>row.customText).map(row=>row.id));
  const matches=new Map((d.materialPipeline?.selected || []).filter(hit=>!hit.tnRule && !hit.directKeyword).map(hit=>[hit.packageId,hit]));
  const places=exclusiveEntries ? {placeExclusiveEntries:exclusiveEntries,placeEditionSources:data.placeEditionSources,placeEdits:data.placeEdits} : data;
  const local={key:'local',title:'本地改稿'};
  for (const item of packages) {
    if (item.materialAnchor) continue;
    const edited=item.textOverride?.custom || custom.has(item.id);
    const f=library?.fragments?.[item.materialFragmentId];
    if (f) {
      const source=item.userSlotId || isSelfCreatedMaterial(library,f) ? {key:'local',title:'自建'} :
        edited ? local : f.materialSource || (f.builtin && {key:'official',title:'默认收录'});
      const category=library.categories[f.categoryId], hit=matches.get(item.id);
      const entry={...materialEvidence(library,f),source:sourceSnapshot(source),name:item.displayName || f.title};
      if (category && hit) {
        const rule=matchedRule(category,f,hit);
        if (rule) entry.rule=rule;
      }
      if (entry.name==='依条件显示' && !entry.sliceName)
        entry.subjectName=f.subjectName || category?.name;
      editions[item.id]=entry;
      continue;
    }
    const placeId=item.canonicalPlaceId || item.placeId;
    if (!placeId) continue;
    const meta=getPlaceEditionSources(places,placeId,item,edited?'':undefined);
    const source=item.placeExclusive ? meta.exclusive[item.id.slice(('LJ_PEX_'+placeId+'_').length)] : meta.body;
    if (source) editions[item.id]={source:sourceSnapshot(source),name:item.displayName};
  }
  for (const row of d.livingAreaExpansion?.outputContexts || []) {
    const source=row.hasIntroduction && data.placeEditionSources?.[row.id]?.fields?.summary;
    if (source) editions['structure:'+row.id]={source:sourceSnapshot(source)};
  }
  for (const hit of d.materialPipeline?.evaluated || []) {
    if (!hit.conditionsMatched || hit.reason==='alternate_version' || (!hit.blocker && hit.reason!=='empty_body') || editions[hit.packageId]) continue;
    const f=library?.fragments?.[hit.id];
    if (f) editions[hit.packageId]=materialEvidence(library,f);
  }
  if (Object.keys(editions).length) d.proseEditions=editions;
}
