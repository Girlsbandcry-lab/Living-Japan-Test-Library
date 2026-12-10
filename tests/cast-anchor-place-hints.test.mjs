import assert from 'node:assert/strict';
import test from 'node:test';
import { anchorPlaceHint, fillAnchorPlaceHints } from '../src/cast-anchor-place-hints.js';
import { parseHop2Response } from '../src/cast-anchor-plan.js';
import { materializeCandidateSelection, parseProposedCandidatesResponse } from '../src/cast-anchor-candidates.js';
import { buildAnchorWorldbookEntryText } from '../src/cast-anchor-worldbook.js';
import { parseAnchorWorldbookText } from '../src/cast-character-reader.js';
import { composeMapPlaces } from '../src/map-document-composition.js';

const storeType = 'in.retail.convenience-super.konbini';
const cafeType = 'in.dining.cafe-sweets.kissaten';
const store = {id:'00005', name:'罗森 麻布十番', typePathIds:['in.retail', storeType]};
const cafe = {id:'00006', name:'琥珀', typeId:cafeType};

test('real map hints come from the recorded business type only for opaque names', () => {
  assert.equal(anchorPlaceHint(store), '便利店');
  assert.equal(anchorPlaceHint({...cafe, personalPlace:true, summary:'这家老店坐落在车站前。'}), '复古咖啡馆');
  for (const name of ['旧街书店', '紫苑红茶馆', '青禾高校', '第一医院', '月光纯喫茶']) {
    assert.equal(anchorPlaceHint({...cafe, name}), '');
  }
  assert.equal(anchorPlaceHint({name:'琥珀', type:'地点'}), '');
});

test('fictional and newly created places use the first sentence or a fallback business type', () => {
  const entity = {...cafe, name:'第七温室', fictionalStageBoost:true, introduction:'存放旧学院最后一批火种的培育温室。另一句。'};
  assert.equal(anchorPlaceHint(entity), '存放旧学院最后一批火种的培育温室');
  assert.equal(anchorPlaceHint({...entity, introduction:''}), '复古咖啡馆');
  const edited = {...cafe, id:'U0123', userCreated:true, name:'白鲸亭'};
  assert.equal(anchorPlaceHint(edited, {placeEdits:{created:{U0123:{summary:'夜航船队收信和暂住的小酒馆。接下来是角色的故事。'}}}}), '夜航船队收信和暂住的小酒馆');
  const long = anchorPlaceHint({...edited, summary:'星'.repeat(40)});
  assert.equal(Array.from(long).length, 30);
  assert.ok(long.endsWith('…'));
});

test('both AI selection paths carry a place hint independently of the story name and personal habit', async () => {
  const nodes = new Map([['P001',{entity:cafe, standardPath:'麻布十番·琥珀'}]]);
  const direct = await parseHop2Response('=== ANCHOR ===\n角色全名：小夏\n工作：P001 | 故事称呼=月光 | 靠窗位\n=== END ===',nodes);
  const proposed = await parseProposedCandidatesResponse('=== CANDIDATES ===\n角色全名：小夏\n工作候选1：P001 | 故事称呼=月光 | 靠窗位\n=== END ===',nodes);
  for (const person of [direct[0], materializeCandidateSelection(proposed[0])]) {
    assert.equal(person.work.placeHint,'复古咖啡馆');
    assert.equal(person.work.note,'靠窗位');
    assert.equal(person.work.storyName,'月光');
    const text = buildAnchorWorldbookEntryText([person]);
    assert.match(text,/琥珀（复古咖啡馆｜故事称呼：月光）/u);
    assert.equal(buildAnchorWorldbookEntryText(parseAnchorWorldbookText(text)), text);
  }
});

test('据点提示完整保留作者自定义归纳签，即使店名本身已经写明业态',()=>{
  const tag='不仅有咖啡和蛋糕还会定期举办附近居民的二手唱片交换会';
  const categories={
    parent:{id:'parent',name:'细分餐饮场馆',layer:'IN',expansionTag:tag},
    cafe:{id:'cafe',name:'具有唱片活动的综合性咖啡店',layer:'IN',parentId:'parent'},
  };
  assert.equal(anchorPlaceHint({id:'p',name:'北岸咖啡馆',typeId:'cafe'},{materialLibrary:{categories}}),tag);
  for (const expansionTag of ['其他','设施','地点']) {
    const data={materialLibrary:{categories:{...categories,parent:{...categories.parent,expansionTag}}}};
    assert.equal(anchorPlaceHint({id:'p',name:'北岸咖啡馆',typeId:'cafe'},data),expansionTag);
  }
});

test('a free-calendar work uses its own introductions with boost off alongside a Gregorian work', async () => {
  const source = (workId, calendarBase) => ({
    mapId:'japan', authorId:'author', workId, calendarBase, fictionalStageBoost:false,
    places:[{id:'@work:author/' + workId + '/p0001', name:'第七温室', summary:'存放古代种子的栽培温室。'}],
  });
  const {places, fictionalStages} = await composeMapPlaces({
    works:[source('school','free'), source('city','gregorian')], basePlace:()=>null,
  });
  assert.equal(fictionalStages, undefined);
  assert.deepEqual(places.map(place => anchorPlaceHint(place)), ['存放古代种子的栽培温室', '']);
});

test('legacy path lookup verifies the full chain, shares one lookup, and preserves unavailable places', async () => {
  const correct = {...store, adminNodes:[{id:'ward1', kind:'ward', name:'港区'}]};
  const wrong = {...store, id:'00008', typeId:cafeType, adminNodes:[{id:'ward2', kind:'ward', name:'中区'}]};
  const queries = [];
  const catalog = {search:async q => { queries.push(q); return [wrong,correct]; }};
  const slot = {path:'港区·罗森 麻布十番', note:'夜班'};
  const characters = [{name:'夏', work:slot, hangouts:[{...slot, note:'买牛奶'}]}];
  const result = await fillAnchorPlaceHints(characters, catalog);
  assert.equal(result[0].work.placeHint, '便利店');
  assert.equal(result[0].hangouts[0].placeHint, '便利店');
  assert.deepEqual(queries,['港区 罗森 麻布十番']);
  assert.equal(characters[0].work.placeHint, undefined);
  const text = buildAnchorWorldbookEntryText(result);
  assert.equal(buildAnchorWorldbookEntryText(await fillAnchorPlaceHints(parseAnchorWorldbookText(text), catalog)), text);
  assert.equal(queries.length, 1);

  const dupe = {...correct, id:'00009', typeId:cafeType};
  const ambiguous = await fillAnchorPlaceHints(characters,{search:async () => [dupe,correct]});
  assert.deepEqual(ambiguous[0].work, slot);
  const offline = await fillAnchorPlaceHints(characters,{search:async () => {throw new Error('map offline');}});
  assert.deepEqual(offline[0].work, slot);
});
