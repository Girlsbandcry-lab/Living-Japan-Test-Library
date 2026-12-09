import assert from 'node:assert/strict';
import {readFile, readdir, stat} from 'node:fs/promises';
import path from 'node:path';
import {extractZipEntries} from '../../src/workbench-zip.js';
import {canonicalPlaceTypeNode} from '../../src/place-taxonomy-v3.js';
import {classifiedPackages, runtimePackage} from './national-place-packs.mjs';

const isHistory = name => name.split(/[\\/]/u).some(part => part.includes('_分批过程备份') || /[[【［]旧/u.test(part));
const formal = name => /成品_v4_2\.json$/iu.test(name);
const patches = name => /纯字段版_v4_2\.json$/iu.test(name);
const regions = new Set(classifiedPackages.map(runtimePackage));
const validId = (id,source) => assert.match(id,/^[0-9A-T][0-9A-Z]{4}$/u,source+' 无效地点编号 '+id);
const utf8 = new TextDecoder('utf-8',{fatal:true});

async function collect(input, documents) {
  if (isHistory(input)) return;
  if ((await stat(input)).isDirectory()) {
    const entries = await readdir(input,{withFileTypes:true});
    for (const e of entries.sort((a,b)=>a.name.localeCompare(b.name))) {
      if (e.isDirectory() || e.isFile() && (formal(e.name) || patches(e.name) || /_v4_2\.zip$/iu.test(e.name)))
        await collect(path.join(input,e.name),documents);
    }
    return;
  }
  function add(name,bytes) {
    if (!isHistory(name) && (formal(name) || patches(name))) {
      const label=path.basename(input)===name ? name : path.basename(input)+' / '+name;
      documents.push({label,formal:formal(name),data:JSON.parse(utf8.decode(bytes))});
    }
  }
  if (/\.zip$/iu.test(input)) {
    for(const [name,bytes] of await extractZipEntries(await readFile(input))) add(name,bytes);
  } else add(path.basename(input),await readFile(input));
}

function verifiedLeaf(id,label) {
  const node=canonicalPlaceTypeNode(id);
  assert.ok(node?.id===id && node.isLeaf && id.split('.').length===4,label+' 未命中 V3.2 四段细叶 '+id);
  return node;
}

function insert(map,id,value,source) {
  const prior=map.get(id);
  if(prior) assert.deepEqual(value,prior.value,id+' 两份回货内容冲突：'+prior.source+' / '+source);
  else map.set(id,{value,source});
}

function registeredAliases(item,label) {
  const aliases = [item.searchAliases,item.famousAlias].flatMap(value => value == null ? [] : [].concat(value));
  assert.ok(aliases.every(v=>typeof v==='string'),label+' 别名须为文字');
  return [...new Set(aliases.map(v=>v.trim()).filter(v=>v && v!=='无' && v!=='無'))].sort();
}

// LJ-R59B-VOLUMES: the approved item alone owns the surface name, original name and summary.
export async function readApprovedVolumes(inputs) {
  const documents=[];
  for(const input of inputs) await collect(input,documents);
  const items=new Map(), corrections=new Map();
  for(const {data,label} of documents.filter(d=>d.formal)) {
    assert.ok(typeof data.regionPack==='string',label+' 缺少 regionPack');
    const regionPack=runtimePackage(data.regionPack);
    assert.ok(regions.has(regionPack),label+' 未知地区 '+data.regionPack);
    assert.ok(Array.isArray(data.items),label+' 缺少 items');
    if(data.count!==undefined) assert.equal(data.count,data.items.length,label);
    const ids=new Set();
    for(const item of data.items) {
      const {id,typeId,baseV32TypeId}=item;
      validId(id,label);assert.ok(!ids.has(id),label+' 重复编号 '+id);ids.add(id);
      const source=label+' '+id, node=verifiedLeaf(typeId,source);
      verifiedLeaf(baseV32TypeId,source);
      const name=item.surfaceName?.trim().replace(/〔(?:大带|小带)〕$/u,'').trim(), summary=item.summary?.trim();
      assert.ok(name && !/[〔〕]/u.test(name) && summary,source+' 表面名、后缀或一句话不完整');
      assert.ok(item.originalName===null || typeof item.originalName==='string' && item.originalName.trim(),source+' 缺少成品原名或明确的 null');
      const archive=item.originalName?.trim();
      const originalName=archive && archive!==name ? archive : null;
      if (item.subcategory!=null) assert.equal(item.subcategory,node.name,source+' 细类中文名');
      if (item.categoryCode!=null) assert.equal(item.categoryCode,node.prefix,source+' 分类字头');
      if(item.fullNames!==undefined) assert.ok(Array.isArray(item.fullNames) && item.fullNames.every(n=>typeof n==='string'),source+' 完整激活名须为文字列表');
      insert(items,id,{id,regionPack,name,summary,originalName,typeId,baseV32TypeId,searchAliases:registeredAliases(item,source),
        ...(item.fullNames!==undefined && {fullNames:item.fullNames})},label);
    }
  }
  assert.ok(items.size,'输入中没有有效的成品分册');
  for(const {data,label} of documents.filter(d=>!d.formal)) {
    assert.ok(Array.isArray(data.pointPatches) && data.typeIdMap && typeof data.typeIdMap==='object',label+' 缺少补丁双表');
    const block=new Map(), owners=new Set();
    for(const patch of data.pointPatches) {
      const {id,typeId}=patch; validId(id,label);
      const node=verifiedLeaf(typeId,label+' '+id), item=items.get(id)?.value;
      assert.ok(item,label+' 补丁编号在成品中不存在 '+id);
      owners.add(item.regionPack);
      if(data.regionPack!=null) assert.equal(runtimePackage(data.regionPack),item.regionPack,label+' 地区不符 '+id);
      assert.ok(!block.has(id),label+' 重复补丁 '+id);block.set(id,typeId);
      for(const [key,want] of Object.entries({classificationId:typeId,materialTypeId:typeId,type:node.name,displayType:node.name,categoryCode:node.prefix}))
        if (patch[key]!=null) assert.equal(patch[key],want,label+' '+id+' '+key);
      insert(corrections,id,typeId,label);
    }
    assert.ok(owners.size<=1,label+' 补丁涉及多个地区');
    assert.deepEqual(Object.fromEntries(block),data.typeIdMap,label+' 补丁映射与逐点表不一致');
    if(data.calibratedCount!==undefined) assert.equal(data.calibratedCount,block.size,label);
  }
  for(const [id,{value,source}] of items) {
    const patch=corrections.get(id);
    if(value.typeId===value.baseV32TypeId) assert.ok(!patch,source+' 多余校准 '+id);
    else assert.equal(patch?.value,value.typeId,source+' 成品与纯字段补丁不一致 '+id);
  }
  return [...items.values()].map(({value,source})=>({...value,source}));
}
