import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const root = new URL('../', import.meta.url);
const baseline = '6ab4be6e4ca03773b9888768a8bf84f958775563';
const files = {IN:'japan-venues-gemini-v2.json', EX:'japan-outdoor-gemini-v2.json'};
const directoryPath = 'data/materials/japan-spatial-directory.js';
const writing = process.argv.includes('--write');

// Replay the saved source of the migration, without requiring the old files in a checkout.
function previous(path) {
  return execFileSync('git',['show',baseline+':'+path],{cwd:fileURLToPath(root),encoding:'utf8',maxBuffer:16*1024*1024});
}
const asModule = source => 'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const taxonomy = previous('src/place-taxonomy-v3.js').replace(/from '\.\/([^']+)'/gu, (_,file) =>
  'from "'+asModule(previous('src/'+file))+'"');
const {IN_PLACE_TAXONOMY_V3,EX_PLACE_TAXONOMY_V3} = await import(asModule(taxonomy));
const directory = [...IN_PLACE_TAXONOMY_V3,...EX_PLACE_TAXONOMY_V3];
const originals = Object.fromEntries(Object.entries(files).map(([layer,file]) =>
  [layer, JSON.parse(previous('data/materials/'+file))]));
const outdoor = originals.EX.categories;
const canonicalId = new Map(outdoor.map(row=>[row.id,row.canonicalId]));
for (const {id,name,layer,nodeRole,parentId,activationKeywords} of outdoor.filter(row=>row.nodeRole === 'material_tag')) {
  directory.push({id:canonicalId.get(id),name,parentId:parentId ? canonicalId.get(parentId) : null,layer,nodeRole,
    ...(activationKeywords ? {activationKeywords} : {})});
}

function isBase(fragment) {
  return !Object.keys(fragment.conditions || {}).length && fragment.defaultEnabled !== false && !fragment.scopeNote;
}
function shortTitle(title, name, fallback) {
  if (title === name) return fallback;
  return title.startsWith(name+'·') ? title.slice(name.length+1) : title;
}
function migrate(book,layer,conditionText) {
  const {categories,fragments,regions,bindings,...release} = book;
  assert.equal(regions.length+bindings.length,0);
  const catalogue = new Map(categories.map(row=>[row.id,row]));
  const subjects = {};
  for (const {categoryId,...row} of fragments) {
    const category = catalogue.get(categoryId);
    const subject = subjects[category.canonicalId] ??= {base:null,slices:[]};
    const base = isBase(row);
    const fallback = base ? '常设' : conditionText(row);
    row.title = shortTitle(row.title,category.name,fallback);
    if (row.displayTitle) row.displayTitle = shortTitle(row.displayTitle,category.name,row.title);
    if (base) {
      assert.equal(subject.base,null,'同一分类不能有两篇常设基底：'+category.canonicalId);
      subject.base = row;
    } else subject.slices.push(row);
  }
  return {...release,format:'living-japan-spatial-materials',version:book.version+1,layer,subjects};
}

// The live directory now owns hand-edited expansion tags. Replay only the original books.
const {JAPAN_SPATIAL_DIRECTORY:actualDirectory} = await import(new URL(directoryPath,root));
assert.deepEqual(actualDirectory.map(({defaultExpansionTag,...original}) => {
  if (original.nodeRole === 'place_type') assert.ok(defaultExpansionTag?.trim(),original.id);
  else assert.equal(defaultExpansionTag,undefined,original.id);
  return original;
}),directory);
if (writing) {
  const {exclusiveEntryConditionText} = await import('../src/place-exclusive-entries.js');
  for (const [layer,file] of Object.entries(files)) {
    await writeFile(new URL('data/materials/'+file,root),JSON.stringify(migrate(originals[layer],layer,exclusiveEntryConditionText),null,2)+'\n');
  }
}

// Validate the delivered files by original fragment ID and original category ownership.
const nodes = new Map(actualDirectory.map(row=>[row.id,row]));
assert.equal(nodes.size,actualDirectory.length);
for (const row of nodes.values()) if (row.parentId) assert.equal(nodes.get(row.parentId)?.layer,row.layer,row.id);
const ids = new Set();
let baseCount = 0, sliceCount = 0, bytes = 0;
for (const [layer,file] of Object.entries(files)) {
  const previousBook = originals[layer];
  const book = JSON.parse(await readFile(new URL('data/materials/'+file,root),'utf8'));
  assert.equal(book.format,'living-japan-spatial-materials');
  assert.equal(book.version,previousBook.version+1);
  assert.equal(book.layer,layer);
  for (const field of ['mapId','authorId','workId','title','schemaVersion']) assert.equal(book[field],previousBook[field]);
  assert.ok(!('fragments' in book) && !('categories' in book));
  const categories = new Map(previousBook.categories.map(row=>[row.id,row]));
  const remaining = new Map(previousBook.fragments.map(row=>[row.id,row]));
  for (const [id,subject] of Object.entries(book.subjects)) {
    assert.equal(nodes.get(id)?.layer,layer,id);
    for (const row of [subject.base,...subject.slices].filter(Boolean)) {
      assert.ok(!ids.has(row.id),'重复的原文编号：'+row.id);
      ids.add(row.id);
      const original = remaining.get(row.id);
      assert.ok(original,'未能对应原文：'+row.id);
      remaining.delete(row.id);
      const category = categories.get(original.categoryId);
      assert.equal(category.canonicalId,id,row.id);
      assert.equal(row === subject.base,isBase(original),row.id);
      assert.ok(row.title && row.title !== category.name && !row.title.startsWith(category.name+'·'),row.id);
      // Titles and location within the tree are the only changed fields.
      const {categoryId,title:oldTitle,displayTitle:oldDisplay,...before} = original;
      const {title,displayTitle,...after} = row;
      assert.deepEqual(after,before,row.id);
      bytes += Buffer.byteLength(row.body);
      if (row === subject.base) baseCount++; else sliceCount++;
    }
  }
  assert.equal(remaining.size,0,'有原文未迁移：'+[...remaining.keys()].join(', '));
}
console.log('已逐条核对 '+nodes.size+' 个目录节点，'+baseCount+' 篇常设基底、'+sliceCount+' 个切片，'+bytes+' 字节正文及全部触发条件一致。');
