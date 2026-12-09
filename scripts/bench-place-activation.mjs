// Run with the sealed region-packs-v2 directory. All 19 local manifests are enabled in memory.
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {composeRegionIndex} from '../src/region-pack-runtime.js';
import {createPackResourceFetcher} from '../src/region-pack-resources.js';
import {createRegionalPlaceStore} from '../src/regional-place-store.js';
import {createCanonicalPlaces} from '../src/canonical-places.js';
import {createBaselineEngine} from '../src/baseline.js';

const directory = process.argv[2];
if (!directory) throw Error('请指定九区封版 region-packs-v2 的目录');
const readJSON = async file => JSON.parse(await readFile(file, 'utf8'));
const listing = await readJSON(path.join(directory, 'catalog-reserve-delta.json'));
const manifests = await Promise.all(listing.packages.map(pack => readJSON(path.join(directory, pack.manifestUrl))));
const snapshot = {schemaVersion:2, manifests, chunks:{}, files:{}};
for (const manifest of manifests) {
  for (const chunk of manifest.chunks) snapshot.chunks[chunk.id] = {...chunk, url:path.resolve(directory,'manifests',chunk.url)};
  Object.assign(snapshot.files, manifest.files);
}
const index = composeRegionIndex(await readJSON(new URL('../data/region-framework.json', import.meta.url)), snapshot);
const resource = createPackResourceFetcher({snapshot,baseUrl:'http://local.invalid/',fetcher:async file=>new Response(await readFile(file))});
const read = file => resource.readJson('data/national/'+file);
const spec = index.canonicalPlaces;
const project = point=>[point?.x,point?.y];
const districtStore = createRegionalPlaceStore({spec,read,project});
const catalog = createCanonicalPlaces({index,read,project,districtStore});
const adminNodes = Object.fromEntries(index.adminNodes.map(node=>[node.id,node]));
const runtime = await readJSON(new URL('../data/empty-runtime.json', import.meta.url));
runtime.canonicalPlaceContexts = {rows:{},aliases:{},adminNodes};
const engine = createBaselineEngine(runtime);
const queries = ['神奈川县·川崎市·中原区·元住吉·东仪宅','大阪府·大阪市·住吉区','新宿区神乐坂','现在去北海道札幌站','仙台市青叶区','京都府京都市京都站','神保町·御茶之水','爱媛县松山市道后温泉','长崎市新地中华街','屋里的两个人相视一笑',
  '神奈川县川崎市中原区，元住吉一带。\n她看见商店街的灯一盏接一盏亮起来，想起早上从车站经过时，看见有人正撑开店门前那把退了色的大伞。她把纸袋换到另一只手上，沿着街道慢慢往前走去。',
  '她说要去附近的麦当劳。'];
let preloadMs;
if (process.argv.includes('--prewarm')) {
  const start = performance.now();
  await catalog.activationCandidates([]);
  preloadMs = performance.now()-start;
}
const observations = [], firstQueries = [];
for (let i = 0; i < queries.length * 12; ++i) {
  const input = 'Location：'+queries[i%queries.length]+'\n她翻过第'+(i+1)+'页。';
  const entry = {text:input,source:'current_user',messageIndex:0,historyIndex:0};
  const start = performance.now();
  const rows = await catalog.activationCandidates([input]);
  const recalled = performance.now();
  const result = engine.resolveCanonicalPlaceMatchDetailed([entry],rows,null,{adminNodes});
  const end = performance.now();
  const observation = {recall:recalled-start,match:end-recalled,total:end-start,candidates:rows.length};
  if (i < queries.length) firstQueries.push({...observation,place:queries[i],chosen:result.directPlaceIds});
  else observations.push(observation);
}
function distribution(key) {
  const times = observations.map(o=>o[key]).sort((a,b)=>a-b);
  const at = p=>Number(times[Math.ceil(p*times.length)-1].toFixed(2));
  return {p50:at(0.5),p95:at(0.95),max:at(1)};
}
console.log(JSON.stringify({places:spec.placeTables.reduce((n,t)=>n+t.count,0),admin:index.adminNodes.length,preloadMs,
  firstQueries,runs:observations.length,recall:distribution('recall'),match:distribution('match'),total:distribution('total')},null,2));
