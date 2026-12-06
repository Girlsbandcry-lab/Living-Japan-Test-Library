import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdministrativePlaceMatcher } from '../src/place-admin-context.js';

const regions = ['东京都', '大阪市', '千叶市'];
const wards = regions.map((_, i) => ({ id:'c'+i, name:'中央区', kind:'ward', parentId:'p'+i }));
const data = {adminNodes:[...regions.map((name,i)=>({id:'p'+i,name,kind:i?'city':'prefecture'})),...wards]};
const named = (name, i, extra={}) => ({id:'place-'+name+i, name, kind:'poi', adminNodeId:wards[i].id, ...extra});
function run(text, points) {
  const entry = {text,source:'current_user'};
  const spans = points.map(item=>({entry,item,position:text.indexOf(item.name),end:text.indexOf(item.name)+item.name.length}));
  const matcher = createAdministrativePlaceMatcher([entry],points,data,spans);
  return { context:matcher.activeContext(), ambiguous:matcher.ambiguousContext(), pairs:spans.map(s=>matcher.pair(s.item,entry,s.position,s.end,{triggerTier:'full'})) };
}

test('complete place names narrow cross-city wards on either side, using the actual municipality',()=>{
  for (const [i,name] of ['东京正方公园','道顿堀','千叶港塔'].entries()) {
    for (const text of ['中央区 '+name,name+' 中央区']) {
      const state=run(text,[named(name,i)]);
      assert.equal(state.context.id,wards[i].id);
      assert.equal(state.pairs[0].matched,true);
    }
  }
  const names=['东京正方公园','博多もつ鍋 幸 とりもつえん'];
  const state=run('中央区 '+names.join(' '),names.map(n=>named(n,0)));
  assert.ok(state.pairs.every(pair=>pair.matched));
  const suffix=run('中央区 东京正方公园 博多もつ鍋 幸 とりもつえん',[named('东京正方公园',0),named('博多もつ鍋 幸 とりもつえん',0),named('えん',1)]);
  assert.equal(suffix.context.id,wards[0].id);
});

test('bare, chain-only and shared proper names leave the ward ambiguous; a scene change discards earlier names',()=>{
  for (const [text,places] of [['中央区',[]],['中央区 星巴克',[named('星巴克',0,{chainBrand:'星巴克'})]],['中央区 中央剧院',[named('中央剧院',0),named('中央剧院',1)]]]) {
    const state=run(text,places);
    assert.equal(state.context,null);
    assert.equal(state.ambiguous.trigger,'中央区');
    assert.equal(state.ambiguous.candidates.length,3);
    assert.ok(state.pairs.every(pair=>!pair.matched));
  }
  const state=run('在中央区 东京正方公园，随后到了中央区 千叶港塔',[named('东京正方公园',0),named('千叶港塔',2)]);
  assert.equal(state.context.id,'c2');
  assert.equal(state.pairs[0].matched,false);
});
