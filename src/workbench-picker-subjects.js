import {environmentSliceTitle,environmentSubjectName,isEnvironmentBase} from './environment-material-subjects.js';
import {prepareSearchFields} from './search-text.js';

export function materialPickerIdentity(category,fragment) {
  if (!category) return null;
  const spatial=category.layer==='IN' || category.layer==='EX';
  return JSON.stringify([category.layer,category.id,spatial?'':fragment.regionId || '@any',
    spatial?'':fragment.subjectId || environmentSubjectName(category,fragment)]);
}

// LJ-WB52-SUBJECT: paginate whole subjects; their original fragments stay individually addressable for copying.
export function workbenchPickerSubjects(entries) {
  const rows=[],byKey=new Map();
  for (const entry of entries) {
    const source=entry.environment || entry.spatial;
    if (entry.itemType!=='material' || !source?.categoryId) {rows.push(entry);continue;}
    const category=source.categoryPath?.at(-1);
    if (!category) {rows.push(entry);continue;}
    const fragment={...source.metadata,title:entry.title,conditions:entry.conditions,regionId:source.regionId};
    const name=entry.spatial ? category.name : environmentSubjectName(category,fragment);
    const groupKey=JSON.stringify([entry.sourcePackId,materialPickerIdentity(category,fragment)]);
    let subject=byKey.get(groupKey);
    if (!subject) {
      subject={id:'subject:'+groupKey,itemType:'material-subject',ch:entry.ch,title:name,kind:'词条主体',
        sourcePackId:entry.sourcePackId,sourceCredit:entry.sourceCredit,branch:entry.branch,
        region:source.regionPath?.find(r=>r.id===source.regionId)?.name || (source.regionId==='@any'?'通用':''),
        base:null,slices:[],members:[]};
      byKey.set(groupKey,subject);rows.push(subject);
    }
    subject.members.push(entry);
    const isBase=entry.spatial ? source.ownBody : fragment.standingBody || isEnvironmentBase(fragment);
    if (isBase && (!subject.base || fragment.standingBody && !subject.base.environment?.metadata?.standingBody)) {
      if (subject.base) subject.slices.push({name:subject.base.title,entry:subject.base});
      subject.base=entry;
    }
    else {
      const label=fragment.sliceLabel ?? (entry.spatial?entry.title:environmentSliceTitle(fragment,name));
      subject.slices.push({name:label.trim() || '切片 '+(subject.slices.length+1),entry});
    }
  }
  for (const group of byKey.values()) {
    group.summary=[group.region,group.base && '常设正文',group.slices.length+' 个条件切片'].filter(Boolean).join(' · ');
    group.searchFields=prepareSearchFields([group.title,group.branch,group.region,...group.slices.map(part=>part.name),...group.members.flatMap(entry=>[entry.title,entry.summary])]);
  }
  return rows;
}
