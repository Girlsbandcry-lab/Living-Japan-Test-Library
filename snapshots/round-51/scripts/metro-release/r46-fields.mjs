import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {IN_PLACE_TAXONOMY_V3,EX_PLACE_TAXONOMY_V3} from '../../src/place-taxonomy-v3.js';
import textScript from '../../src/legacy/text-script.js';

const stage=process.argv[2];
const read=name=>JSON.parse(readFileSync(join(stage,name),'utf8'));
const write=(name,data)=>writeFileSync(join(stage,name),JSON.stringify(data));
const {items,classes,authorOnly}=read('inputs.json'), oldRows=read('target-rows.json');
const nodes=new Map([...IN_PLACE_TAXONOMY_V3,...EX_PLACE_TAXONOMY_V3].map(n=>[n.id,n]));
const parents=new Set([...nodes.values()].map(n=>n.parentId));
const convert=textScript.createConverter(read('runtime/data/runtime/runtime.json').textConversion);
const variants=text=>[...new Set([text,convert.toSimplified(text),convert.toTraditional(text)].filter(Boolean))];
const key=value=>String(value||'').trim().normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu,' ');
const usable=value=>!['','无','無','暂无'].includes(key(value));
const fields={},forms={},mismatched=[];
for(const [id,item] of Object.entries(items)){
  const old=oldRows[id],name=item.surfaceName.replace(/〔(?:大带|小带)〕$/u,'').trim();
  assert.ok(old&&name&&item.summary.trim()&&!/[〔〕]/u.test(name),id);
  const original=[old.originalName,item.originalName,old.name].find(s=>usable(s)&&key(s)!==key(name));
  const row={name,originalName:original===old.originalName&&original?original:original?.trim()||null,
    summary:item.summary.trim(),hasSummary:true};
  if(name!==old.name){
    row.nameSurfaceVersion=1;
    const kept=new Set([...(old.searchAliases||[]),...(old.fullNames||[]),...(old.activationAliases||[]),
      ...(old.conditionalTriggers||[])].flatMap(s=>typeof s==='string'?variants(s):[]));
    if(!authorOnly.includes(id))forms[id]={add:variants(name),remove:variants(old.name).filter(s=>!kept.has(s))};
  }
  if(classes[id]){
    const node=nodes.get(classes[id].typeId);
    assert.ok(node&&!parents.has(node.id),id);
    const ancestry=[];
    for(let n=node;n;n=nodes.get(n.parentId))ancestry.unshift(n.id);
    Object.assign(row,{classificationId:node.id,materialTypeId:node.id,type:node.name,displayType:node.name,
      categoryCode:node.prefix,typePathIds:['layer:'+node.layer,...ancestry]});
    if(classes[id].type!==node.name||classes[id].displayType!==node.name)mismatched.push(id);
  }
  fields[id]=row;
}
assert.equal(Object.keys(fields).length,16597);
assert.equal(mismatched.length,23);
assert.ok(mismatched.every(id=>fields[id].type==='跨河桥梁与高架桥'));
write('r46-fields.json',fields);
write('name-forms.json',forms);
write('bridge-ids.json',mismatched.sort());
