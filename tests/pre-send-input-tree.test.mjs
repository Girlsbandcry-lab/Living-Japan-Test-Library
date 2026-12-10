import assert from 'node:assert/strict';
import test from 'node:test';
import {foldSemanticTree} from '../src/semantic-place-tree.js';
import {buildPreSendMessages,semanticFloorContext} from '../src/pre-send-semantic.js';
import {buildLocalSemanticCandidates,selectSemanticPlace} from '../src/pre-send-local-places.js';
import {createGeographicDirectory} from '../src/geographic-directory.js';

const leaf = (path,placeId,description) => ({segments:path.split('·'),placeId,description});

test('发信前只取少量可见直属地点，普通目录仍可读回所有成员', async () => {
  const places = Array.from({length:100},(_,i)=>({id:'s'+i,name:'场所'+i,parentId:'area'}));
  const graph = createGeographicDirectory({index:{}, supplements:async()=>[{id:'area',name:'灰港'},...places]});
  const sample = await graph.directMembers('area',{limit:6,include:row=>row.id!=='s0'});
  assert.deepEqual(sample.map(row=>row.id),['s1','s2','s3','s4','s5','s6']);
  assert.equal((await graph.directMembers('area')).length,100);
});

test('四块资料依次发送，一支共享上级、无介绍叶同列；缺资料连同标签省略', () => {
  const rows = [leaf('灰港·东岸·书店','book'), leaf('灰港·东岸·灯塔','tower','旧船靠岸时亮灯'), leaf('灰港·东岸·茶铺','tea')];
  const space = foldSemanticTree(rows);
  assert.equal(space,'灰港\n  东岸\n    灯塔（旧船靠岸时亮灯）\n    书店｜茶铺');
  const send = world => buildPreSendMessages({settings:{},originalInput:'去她打工的书店',castState:{},floors:{texts:[]},
    world,castNotes:'小青｜工作：灰港·东岸·书店'}).map(m=>m.content).join('\n');
  const all = send({setting:'城中共用潮钟',seasonWeather:'红月\n  暴风期',eventList:'节庆\n  夜渡｜港灯巡游',space});
  const tags = ['world_setting','season_weather','event_list','world_loc_info'];
  assert.deepEqual([...all.matchAll(/<([a-z_]+)>/gu)].map(hit=>hit[1]).filter(tag=>tags.includes(tag)),tags);
  assert.match(all,/小青｜工作：灰港·东岸·书店/);
  assert.doesNotMatch(all,/\bP\d{2,3}\b|候选编号/);
  assert.doesNotMatch(send({}),/<(?:world_setting|season_weather|event_list|world_loc_info)>/);
});

test('同名不同地点须给可区分的路径；显示过的简称和故事称呼能回填，乱写的地点忽略', async () => {
  const choices = [leaf('灰港·东岸·书店','east'),leaf('灰港·西岸·书店','west'),
    {...leaf('石城·南门','gate'),storyName:'老地方'}];
  for (const name of ['书店','P01','路过的店','另一城·南门']) assert.equal(await selectSemanticPlace(name,choices),null);
  assert.deepEqual(await selectSemanticPlace('西岸 > 书店',choices),{id:'west',path:'灰港·西岸·书店'});
  assert.deepEqual(await selectSemanticPlace('老地方',choices),{id:'gate',path:'石城·南门'});
  assert.equal(await selectSemanticPlace('灰港·西岸·书店',[...choices,leaf('灰港·西岸·书店','other')]),null);
});

test('三张近期正文栏独立于散文楼数，题词、玩家自写与工具伪造栏不参与地点召回', () => {
  const card = n => '<time_loc>Epigraph：异地假线索\nLocation：码头'+n+'\nWeather：晴</time_loc>';
  const chat = [0,1,2,3].map(n=>({role:'assistant',content:card(n)+'正文'+n}));
  chat.push({role:'user',content:card(4)}, {role:'tool',content:card(5)}, {role:'user',content:'明早'});
  const floors = semanticFloorContext({settings:{preSendRecentFloors:0},chat,userIdx:6});
  assert.deepEqual(floors.texts,[]);
  assert.equal(floors.lastLocation,'码头3');
  assert.deepEqual(floors.cards.map(c=>c.split('\n')[0]),['Location：码头1','Location：码头2','Location：码头3']);
  assert.doesNotMatch(floors.cards.join(''),/异地假线索/);
});

test('旧片区和本轮点名片区各保留周边，纯行政名允许沿下辖目录取样', async () => {
  const observed = [];
  const node = (id,name,parentId) => ({id,name,parentId});
  const east=node('east','东街'), city={...node('city','港城市'),kind:'city',isAdministrative:true};
  const stock = [city,east,node('gate','东门','east'),node('hall','大会堂','city')];
  const catalog = {activationCandidates:async ([text])=>text==='东街' ? [east] : [],loadIndex:async()=>({adminNodes:[city]}),
    browsePage:async (id,{limit})=>{observed.push([id,limit]);return {items:stock.filter(row=>row.parentId===id)};},
    navigationPath:async id=>{const row=stock.find(row=>row.id===id);return [...stock.filter(p=>p.id===row.parentId),row];}};
  const rows = await buildLocalSemanticCandidates({lastLocation:'东街',userText:'出发去港城市',catalog});
  assert.deepEqual(new Set(observed.map(p=>p[0])),new Set(['east','city']));
  assert.ok(rows.some(row=>row.segments.join('·')==='东街·东门'));
  assert.ok(rows.some(row=>row.segments.join('·')==='港城市·大会堂'));
});
