import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {createCanonicalContextPreparer} from '../src/place-identities.js';

const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const wards = [
  {id:'00101',name:'品川区',kind:'special_ward'},
  {id:'00102',name:'丰岛区',kind:'special_ward'},
];
const place = (id,name,ward) => ({id,name,adminNodeId:ward.id,regionCode:'13',kind:'poi',nameSurfaceVersion:1,canonicalPlace:true,related:[]});
const track = place('06RK9','大井竞马场',wards[0]), cinema = place('08M8K','新文艺坐',wards[1]);
const attachment = (id,title,keywords,weekdays) => ({id,title,enabled:true,body:title,activationKeywords:keywords,conditions:{weekdays}});
const exclusive = {
  [track.id]:[attachment('market','跳蚤市场参考',['跳蚤市场'],[0]),attachment('race','夜赛参考',['夜赛'],[3])],
  [cinema.id]:[attachment('screen','通宵放映参考',['通宵放映'],[6])],
};

async function setup(rows=[track,cinema]) {
  const data = {...structuredClone(runtime),adminNodes:wards,authorPlaceExclusiveEntries:exclusive};
  const catalog = {
    activationCandidates:async () => rows,
    resolveRequestPlace:async id => rows.find(r=>r.id===id),
  };
  const prepare = await createCanonicalContextPreparer({data,catalog,index:{canonicalPlaces:{},runtimeSource:{kind:'overture'},adminNodes:wards}});
  const engine=createBaselineEngine(data), settings=engine.normalizeSettings({skipUserLocationInput:false});
  return async (text,history='2026年5月2日（周六）上午10:00。') => {
    const chat=[{is_user:false,mes:history},{is_user:true,mes:text}];
    const req=await prepare.prepareRequest(chat,settings,{engine,requestType:'preview'});
    const timeline=engine.plannedStoryTime(engine.collectChannelEntries(chat,'TN',4,'preview',settings));
    const result=engine.runEngine(chat,settings,{...req,requestType:'preview',placeExclusiveEntries:exclusive});
    return {timeline,nodes:result.diagnostics.timeNodes||[],result,req};
  };
}

test('the common venue reaches both timed clauses, while an explicitly different destination takes precedence',async()=>{
  const preview=await setup();
  const shared=await preview('这周都在品川区大井竞马场：周日白天逛跳蚤市场，周三晚上看夜赛。');
  assert.deepEqual(shared.nodes.map(n=>n.placeIds),[[track.id],[track.id]]);
  assert.ok(shared.result.packageIds.includes('LJ_PEX_06RK9_market'));
  assert.ok(shared.nodes[1].addedPackageIds.includes('LJ_PEX_06RK9_race'));
  const commaIntro=await preview('这周都在品川区大井竞马场，周日逛跳蚤市场，周三晚上看夜赛。');
  assert.deepEqual(commaIntro.nodes.map(n=>n.placeIds),[[track.id],[track.id]]);
  const change=await preview('这周都在品川区大井竞马场。周日白天逛跳蚤市场；周六深夜去新文艺坐看通宵放映。');
  assert.deepEqual(change.nodes.map(n=>n.placeIds),[[track.id],[cinema.id]]);
});

test('postposed weekdays keep the venue and its activity together; clock colons survive',async()=>{
  const preview=await setup();
  const original=await preview('去大井竞马场逛跳蚤市场是在周日白天；去新文艺坐看通宵放映是在周六深夜。');
  assert.deepEqual(original.nodes.map(n=>n.placeIds),[[track.id],[cinema.id]]);
  assert.deepEqual(original.nodes.map(n=>n.addedPackageIds.filter(id=>id.startsWith('LJ_PEX_'))),[['LJ_PEX_06RK9_market'],['LJ_PEX_08M8K_screen']]);
  const withClock=await preview('去大井竞马场逛跳蚤市场，是在周日12:10；去新文艺坐看通宵放映，是在周六22:30。');
  assert.deepEqual(withClock.nodes.map(n=>n.clockEndpoint.minutes),[730,1350]);
  assert.deepEqual(withClock.nodes.map(n=>n.placeIds),[[track.id],[cinema.id]]);
});

test('explicit next week advances the same weekday by seven days',async()=>{
  const preview=await setup();
  for(const prefix of ['下周','下一周','下星期','下礼拜']){
    const scene=await preview('周六去秋叶原，'+prefix+'六去池袋');
    assert.deepEqual(scene.nodes.map(n=>n.date.day),[2,9]);
    assert.deepEqual(scene.nodes.map(n=>n.weekday),[6,6]);
  }
  const undated=await preview('周六去秋叶原，下周六去池袋','从周六开始。');
  assert.deepEqual(undated.nodes.map(n=>n.weekday),[6,6]);
  assert.deepEqual(undated.nodes.map(n=>n.date),[null,null]);
});

test('a missing ward can only be supplied by a unique explicit itinerary destination',async()=>{
  const preview=await setup();
  const ordinary=await preview('去新文艺坐看通宵放映。');
  assert.deepEqual(ordinary.req.directPlaceIds,[]);
  const conflict=await preview('周日去新文艺坐看通宵放映，周六去新文艺坐看通宵放映。','2026年5月2日，在品川区。');
  assert.deepEqual(conflict.nodes.map(n=>n.placeIds),[[],[]]);
  const ambiguous=await (await setup([track,cinema,place('10009','新文艺坐',wards[0])]))('周日去新文艺坐看通宵放映，周六去新文艺坐看通宵放映。');
  assert.deepEqual(ambiguous.nodes.map(n=>n.placeIds),[[],[]]);
});
