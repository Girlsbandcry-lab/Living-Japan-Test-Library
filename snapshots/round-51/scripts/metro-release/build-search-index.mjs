import { placeCategoryPath, packCategoryItem } from '../../src/place-category-search.js';
import { surfaceNameOf } from '../../src/place-surface-names.js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createCanonicalPlaces } from '../../src/canonical-places.js';
import { composeRegionIndex } from '../../src/region-pack-runtime.js';
import { buildStationNameRules, createStationPresenter } from '../../src/station-presentation.js';
import { presentCatalogEntity } from '../../src/place-metadata.js';
import { installMetroNames } from '../../src/metro-names.js';
import { packSearchFields, searchPresentationKey, searchVocabularyKey } from '../../src/search-candidate-index.js';

const here = resolve(process.argv[2]);
const runtime = join(here, 'runtime');
const source = join(runtime, 'data/national');
const output = join(here, 'search-fragments');
const verify = process.argv.includes('--verify');
const omitArchive = verify && process.argv.includes('--without-archive');
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const core = json(resolve(here, 'region-framework.json'));
const fragments = ['common', 'metro'].map(id => json(join(here, 'search-input', id + '.json')));
const index = composeRegionIndex(core, {manifests:fragments});
const read = async path => {
  const bytes = readFileSync(join(source, path));
  const doc = JSON.parse(path.endsWith('.gz') ? gunzipSync(bytes) : bytes);
  if (omitArchive) for (const row of doc.rows || doc.nodes || []) delete row.originalName;
  return doc;
};
const baseData = json(join(runtime,'data/runtime/runtime.json'));
const metroNames = json(join(here,'search-input/metro-names.json'));
installMetroNames(metroNames);
const stationNames = buildStationNameRules(baseData);
const metadata = {placeMetadata:baseData.placeMetadata};
const presentStation = createStationPresenter(stationNames);
const present = row => {
  const shown = presentStation(row);
  return shown?.displayType === '铁路车站' ? shown : presentCatalogEntity(shown, metadata);
};
const canonical = createCanonicalPlaces({index, read, project:p=>[p?.x,p?.y], present});
const spec = {version:1,presentationKey:await searchPresentationKey({stationNames, ...metadata, metroNames}),parts:[]};
const light = index.canonicalPlaces.catalogIndex.parts;
const categoryGroups = new Map();
const categoryLabels = new Map(index.canonicalPlaces.categories.map(row => [row.id,row.name]));
const typeNames = new Map();
function indexCategory(row) {
  const keys = placeCategoryPath(row);
  if (!keys.length) return;
  const region = row.regionCode || '00', groupKey = JSON.stringify([keys,region]), leaf = keys.at(-1);
  if (!categoryGroups.has(groupKey)) categoryGroups.set(groupKey, {keys,region,path:row.typePathIds || [],rows:[]});
  categoryGroups.get(groupKey).rows.push(packCategoryItem(row,surfaceNameOf(row)));
  for (const id of keys) if (!typeNames.has(id)) typeNames.set(id,new Set());
  if (row.displayType || row.type) typeNames.get(leaf).add(row.displayType || row.type);
}
spec.vocabularyKey = await searchVocabularyKey(index, light);
let partCount = 0, rowCount = 0, byteCount = 0, parts = [], contexts = new Map();
mkdirSync(join(output, 'canonical/search-v1'), {recursive:true});
function flush() {
  const path = 'canonical/search-v1/' + String(spec.parts.length).padStart(3,'0') + '.json.gz';
  const data = Buffer.from(JSON.stringify({version:1,parts,contexts:[...contexts.keys()]}));
  const zipped = gzipSync(data,{level:6});
  spec.parts.push({path,bytes:zipped.length,sha256:sha(zipped),jsonBytes:data.length,
    catalogs:light.slice(partCount-parts.length,partCount).map(({path,sha256,count})=>({path,sha256,count}))});
  if (verify) {
    if (!gunzipSync(readFileSync(join(output,path))).equals(data)) throw Error('检索字段回读不一致 ' + path);
  } else {
    writeFileSync(join(output,path),zipped);
  }
  byteCount += zipped.length;
  parts = []; contexts = new Map();
  console.log(new Date().toISOString(), partCount, '/', light.length, rowCount, 'rows');
}
for(const part of light) {
  const bytes = readFileSync(join(source, part.path));
  if (sha(bytes) !== part.sha256) throw Error('轻目录与打包版本不同 ' + part.path);
  const { rows } = JSON.parse(gunzipSync(bytes));
  if (omitArchive) for (const row of rows) delete row.originalName;
  if (rows.length !== part.count) throw Error('轻目录行数变化 ' + part.path);
  const document = {path:part.path,own:[],contextIds:[]};
  for (const row of rows) {
    indexCategory(row);
    const fields = await canonical.searchIndexFields(row);
    if (fields.own.some(field => field.includes('\t')) || fields.context.some(field => field.includes('\t'))) throw Error('归一字段中存在未转义的分隔符 ' + row.id);
    const context = packSearchFields(fields.context);
    if (!contexts.has(context)) contexts.set(context, contexts.size);
    document.own.push(packSearchFields(fields.own));
    document.contextIds.push(contexts.get(context));
  }
  parts.push(document); partCount++; rowCount += rows.length;
  if (parts.length === 16 || partCount === light.length) flush();
}
const categorySpec = {version:1, vocabularyKey:spec.vocabularyKey, categories:[...typeNames].sort(([a],[b])=>a.localeCompare(b)).map(([id, names])=>({
  id,name:categoryLabels.get(id) || [...names][0] || id.replace(/^type:/,''),typeNames:[...names].sort()
})),parts:[]};
mkdirSync(join(output,'canonical/category-v1'),{recursive:true});
for (const [,group] of [...categoryGroups].sort(([a],[b])=>a.localeCompare(b))) {
  for (let i=0;i<group.rows.length;i+=4096) {
    const rows = group.rows.slice(i,i+4096);
    const path = 'canonical/category-v1/'+String(categorySpec.parts.length).padStart(5,'0')+'.json.gz';
    const raw = Buffer.from(JSON.stringify({rows})), bytes = gzipSync(raw,{level:6});
    categorySpec.parts.push({path, categoryIds:group.keys, regionCodes:[group.region], typePathIds:group.path,
      count:rows.length, jsonBytes:raw.length, bytes:bytes.length, sha256:sha(bytes)});
    if (verify) {
      if (!gunzipSync(readFileSync(join(output,path))).equals(raw)) throw Error('分类清单回读不一致 '+path);
    } else writeFileSync(join(output,path),bytes);
  }
}
if (verify) {
  if (JSON.stringify(json(join(here,'category-index.json'))) !== JSON.stringify(categorySpec)) throw Error('分类索引描述与成品不符');
  const actual = json(join(here,'search-index.json'));
  if (JSON.stringify(actual.parts) !== JSON.stringify(spec.parts) || actual.vocabularyKey !== spec.vocabularyKey ||
      actual.presentationKey !== spec.presentationKey) throw Error('清单复读不一致');
} else {
  writeFileSync(join(here,'search-index.json'),JSON.stringify(spec));
  writeFileSync(join(here,'category-index.json'),JSON.stringify(categorySpec));
}
console.log({verify,partCount,rowCount,byteCount,shards:spec.parts.length,presentationKey:spec.presentationKey,vocabularyKey:spec.vocabularyKey});
