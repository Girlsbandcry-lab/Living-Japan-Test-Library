import {tnDirectoryCompare,tnWakeModes} from './material-catalog.js';
import {flattenPromptProse,promptItemLine} from './prompt-prose.js';
import {materialPromptHeading} from './material-library.js';
import {environmentSubjectKey} from './material-subject-targets.js';
import {isEnvironmentBase} from './environment-material-subjects.js';
import { JAPAN_WEATHER_CATEGORIES } from '../data/materials/japan-weather-seasons.js';
const defaultWake = new Map(JAPAN_WEATHER_CATEGORIES.map(row=>[row.id,row.wakeMode]));
// LJ-QUEUE-3.2-WAKE: a regional subject shares its wake mode across all of its condition slices.
export {tnWakeModes};

export function tnWakeMode(category,sourceRegionId,focusRegionPath) {
  const overrides = category?.regionWakeModes;
  const closest = overrides && focusRegionPath?.findLast(id=>Object.hasOwn(overrides,id));
  const override = overrides?.[closest ?? sourceRegionId] ?? category?.wakeMode;
  if (tnWakeModes.includes(override)) return override;
  const id = category?.canonicalId || category?.id;
  return defaultWake.get(id) || 'keyword_or_bound';
}

export function tnNeedsKeyword(category,fragment,focusRegionPath) {
  return !!(fragment.keywordGate ?? category?.keywordGate) &&
    tnWakeMode(category,fragment.regionId,focusRegionPath)!=='auto_regional';
}

export function tnWordTargetsSlice(category,fragment,word) {
  const assignments=fragment.keywordSliceIds ?? category?.keywordSliceIds;
  return !assignments || !Object.hasOwn(assignments,word) || assignments[word].includes(fragment.id);
}

export function tnActivationWords(category,fragment) {
  const words=fragment.activationKeywords ?? category?.activationKeywords ?? [];
  if (!(fragment.keywordGate ?? category?.keywordGate)) return words;
  return words.filter(word=>tnWordTargetsSlice(category,fragment,word));
}

export function tnLeafChoices(library) {
  const rows = Object.values(library?.categories || {}).filter(row=>row.layer==='TN');
  const parents = new Set(rows.map(row=>row.parentId));
  return rows.filter(row=>row.environmentKind!=='folder' && !parents.has(row.id));
}

// LJ-PILOT-TYPE-REFERENCE · 供稿分类决定标题，归纳签只供名单使用。
export function addPlaceMaterial(target,item,referenceCategoryId) {
  if (referenceCategoryId==null) target.attachments.push(item);
  else {
    if (!target.types.has(referenceCategoryId)) target.types.set(referenceCategoryId,[]);
    target.types.get(referenceCategoryId).push(item);
  }
}

export function renderPlaceMaterials(target,library) {
  const lines=[];
  if (!target.own?.length) for (const [id,items] of target.types) lines.push(renderTypeReference(id,items,library));
  const linked=[], exclusive=[];
  for (const item of target.attachments) (item.placeExclusive ? exclusive : linked).push(item);
  lines.push(...renderMaterialLines(linked,library,{attached:true}), ...renderMaterialLines(exclusive,library,{attached:true}));
  return lines;
}

function renderTypeReference(id, items, library) {
  const name = library?.categories?.[id]?.name;
  if (!name) return items.map(item => flattenPromptProse(item.body)).join('\n');
  const base = [], slices = [];
  for (const item of items) {
    const fragment = library.fragments[item.materialFragmentId];
    const body = flattenPromptProse(item.body);
    if (fragment.ownBody) {
      base.push(body);
      continue;
    }
    const label = (fragment.sliceLabel ?? '').trim();
    slices.push('  - ' + (label ? '[' + label + ']：' : '') + body.replace(/\n/g, '\n    '));
  }
  return ['- [同类参考·' + name + ']：' + base.join('\n').replace(/\n/g, '\n  '), ...slices].join('\n');
}

// LJ-PILOT-TN-HEADING · 同一出处内，按独立词条编号归拢，短名不借用标题或条件。
export function renderMaterialLines(items,library,{regional=false,attached=false,placements}={}) {
  const blocks=[],subjects=new Map();
  for (const item of items) {
    const fragment=library?.fragments?.[item.materialFragmentId];
    const category=library?.categories?.[fragment?.categoryId || item.categoryId];
    const placement=placements?.get(item.id);
    if (placement && (category?.layer==='IN'||category?.layer==='EX')) {
      const key=JSON.stringify(['place',placement.entityId]);
      if (!subjects.has(key)) {
        const group={attachments:[],types:new Map()};
        subjects.set(key,group);
        blocks.push(group);
      }
      addPlaceMaterial(subjects.get(key),item,placement.referenceCategoryId);
      continue;
    }
    const spatial=attached && (category?.layer==='IN'||category?.layer==='EX') &&
      (category.headingMode || (item.promptHeading?.mode || fragment?.headingMode || 'category')==='category');
    if (!fragment || (category?.layer!=='TN' && !spatial) || item.placeExclusive) {
      blocks.push(regional ? '- '+flattenPromptProse(item.body).replace(/\n/g,' ') : promptItemLine(item,library));
      continue;
    }
    const body=flattenPromptProse(item.body);
    if (!body) continue;
    const heading=item.promptHeading || materialPromptHeading(fragment,category,library.categories);
    if (heading.mode==='none' || !heading.title) {
      blocks.push('- '+(regional ? body.replace(/\n/g,' ') : body.replace(/\n/g,'\n  ')));
      continue;
    }
    // LJ-BOUND-HEADING · 手挂只在同一地点、同一层内按所选标题归拢，展示全名时各条仍独立。
    const key=spatial ? JSON.stringify([category.layer,heading.mode,heading.mode==='category'?heading.title:category.id])
      : environmentSubjectKey(category,fragment);
    if (!subjects.has(key)) {
      const group={title:heading.title,base:[],slices:[]};
      subjects.set(key,group);
      blocks.push(group);
    }
    const group=subjects.get(key);
    if (spatial ? fragment.ownBody : isEnvironmentBase(fragment)) group.base.push(body.replace(/\n/g,'\n  '));
    else {
      const label=fragment.sliceLabel?.trim();
      group.slices.push('  - '+(label?'['+label+']：':'')+body.replace(/\n/g,'\n    '));
    }
  }
  return blocks.map(block=>{
    if (typeof block==='string') return block;
    if (block.types) return renderPlaceMaterials(block,library).join('\n');
    return ['- ['+block.title+']'+(block.base.length?'：'+block.base.join('\n  '):''),...block.slices].join('\n');
  });
}

function orderedTn(items,library) {
  const order=tnDirectoryCompare(library,item=>({categoryId:item.categoryId,fragment:library?.fragments?.[item.materialFragmentId]}));
  return items.sort(order);
}

export function renderRegionalTn(items,library) {
  return renderMaterialLines(orderedTn([...items],library),library,{regional:true}).join('\n');
}

export function renderDateReferenceLines(items,library,placedMaterials=[]) {
  const weather=items.filter(item=>item.layer==='TN');
  if (weather.length>1) {
    orderedTn(weather,library);
    let i=0;
    items=items.map(item=>item.layer==='TN' ? weather[i++] : item);
  }
  const placements=new Map(placedMaterials.map(row=>[row.packageId,row]));
  return renderMaterialLines(items,library,{placements});
}
