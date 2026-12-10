import assert from 'node:assert/strict';
import {canonicalPlaceTypeNode} from '../../src/place-taxonomy-v3.js';

const typeLabel = row => canonicalPlaceTypeNode(row.typeId)?.name || row.displayType || row.type;
import {applyCapitalPlaceDirectory} from '../../src/capital-map-directory.js';

export function rebuildCapitalDirectory(directory,officialRows,authorRows) {
  const next={...directory,places:{...directory.places}},updated=[],added=[];
  const authors=new Map(authorRows.map(row=>[row.id,row]));
  for(const row of officialRows) {
    const work=authors.get(row.id),id=directory.redirects[row.id]||row.id;
    const prior=next.places[id];if(!prior && !work)continue;
    const typeId=row.typeId || row.materialTypeId || row.classificationId || row.typePathIds?.at(-1);
    if(!typeId)continue;
    const label=typeLabel(work || row);
    const parts=typeId.split('.');
    const levels=row.typePathIds?.at(-1)===typeId?row.typePathIds.filter(x=>!x.startsWith('layer:')):parts.slice(1).map((_,i)=>parts.slice(0,i+2).join('.'));
    const path=['layer:'+parts[0].toUpperCase(),...levels];
    if(prior) {
      const effective=applyCapitalPlaceDirectory({id:row.id},next);
      if(effective?.typeId===typeId && (!work || effective.type===label) && prior[2]===typeId)continue;
      const facts=prior.slice();facts[2]=typeId;facts[3]=label;facts[6]=path;facts[7]=true;next.places[id]=facts;updated.push(id);
    }else{
      next.places[id]=[row.name,row.kind,typeId,label,row.childCount ?? directory.counts[id] ?? 0,row.adminNodeId,path,true];added.push(id);
    }
  }
  for(const work of authorRows) {
    const actual=applyCapitalPlaceDirectory({id:work.id},next);
    assert.equal(actual?.typeId,work.typeId,work.id);assert.equal(actual?.type,typeLabel(work),work.id);
  }
  return {directory:next,updated,added};
}
