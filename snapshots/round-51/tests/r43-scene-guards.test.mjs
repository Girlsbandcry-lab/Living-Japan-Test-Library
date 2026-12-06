import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {structuredSceneFields,placeScanText} from '../src/structured-scene-fields.js';
import {injectionGuardKind} from '../src/guard-diagnostics.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const data=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const adminNodes=[
  {id:'00010',name:'东京都',kind:'prefecture'},
  {id:'06ZHD',name:'大田区',kind:'special_ward',parentId:'00010'},
  {id:'00140',name:'神奈川县',kind:'prefecture'},
  {id:'00141',name:'横滨市',kind:'city',parentId:'00140'},
  {id:'0CB71',name:'中区',kind:'ward',parentId:'00141'},
  {id:'00021',name:'中央区',kind:'special_ward',parentId:'00010'},
  {id:'00022',name:'中央区',kind:'ward',parentId:'00031'},
  {id:'00031',name:'千叶市',kind:'city'},
  {id:'00012',name:'世田谷区',kind:'special_ward',parentId:'00010'},
];
const engine=createBaselineEngine({...data,adminNodes});
const settings=engine.normalizeSettings({historyDepth:4});
function site(id,name,adminNodeId,extra={}) {
  return {id,name,fullNames:[name],nameSurfaceVersion:1,kind:'poi',adminNodeId,regionCode:'13',...extra};
}
const shop=site('0CF3R','你好','0CB71',{activationParentIds:['0CEY1']});
const area=site('0CEY1','横滨中华街','0CB71',{kind:'life_area',livingAreaRole:'small',searchAliases:['中华街']});
const mainBranch=site('072WH','你好 ニーハオ 本店','06ZHD');
const annex=site('072YR','你好 蒲田別館','06ZHD');
const clock=site('07C46','TIME','00012');
function match(text,history,places=[shop,area,clock,mainBranch,annex]) {
  const chat=[...(history?[{is_user:false,mes:history}]:[]),{is_user:true,mes:text}];
  const entries=layer=>engine.collectChannelEntries(chat,layer,4,'normal',settings);
  const placeMatch=engine.resolveCanonicalPlaceMatchDetailed(entries('EX'),places);
  const {state}=engine.resolveTimeStateDetailed(entries('TN'));
  const kind=injectionGuardKind({status:'expanded',diagnostics:{placeMatch,restoredStoryState:state}});
  return {placeMatch,kind,state};
}
const block=text=>'<time_loc>'+text+'</time_loc>';

test('同一行的分号、逗号与强调符分出真正的 TIME 地点，时间地点保持原文位置',()=>{
  for (const sep of ['; ','；',', ','，',' | ']) {
    for(const key of ['Location','*Location*','**Location**','__Location__','**[Location]**']) {
      const raw='Time: 2021-11-20 17:00'+sep+key+': 东京都·世田谷区·TIME';
      const fields=structuredSceneFields(block(raw));
      assert.deepEqual(fields.map(x=>x.kind),['time','location'],raw);
      assert.equal(fields[1].value,'东京都·世田谷区·TIME',raw);
      const {placeMatch,kind}=match(block(raw));
      assert.deepEqual(placeMatch.directPlaceIds,[clock.id],raw);
      assert.equal(placeMatch.matches[0].position,raw.lastIndexOf('TIME'));
      assert.equal(kind,'none',raw);
    }
  }
});

test('字段包裹不触发真店，合法店名括号与日期内部逗号不被截断',()=>{
  for (const [open,close] of [['[',']'],['【','】'],['(',')'],['（','）'],['','']]) {
    for(const key of ['Time','**Time**','_Time_','**[Time]**','“Time”']) {
      const raw=open+key+': 2021-11-20 17:00 | Weather: 小雨'+close;
      const fields=structuredSceneFields(raw);
      assert.deepEqual(fields.map(x=>x.value),['2021-11-20 17:00','小雨'],raw);
      const {placeMatch,kind}=match(block(raw));
      assert.deepEqual(placeMatch.administrativeRejections,[],raw);
      assert.deepEqual(placeMatch.directPlaceIds,[],raw);
      assert.equal(kind,'missing-place',raw);
      assert.doesNotMatch(placeScanText(raw),/time|weather|小雨/i);
    }
    const name='松本平太郎美容室 銀座店(3-5-4)';
    const raw=open+'Location: '+name+close;
    assert.equal(structuredSceneFields(raw)[0].value,name,raw);
  }
  for (const raw of ['Time: Apr 4, 1999; Weather: 小雨','{"Time":"Apr 4, 1999","Weather":"小雨"}']) {
    assert.deepEqual(structuredSceneFields(raw).map(f=>f.value),['Apr 4, 1999','小雨']);
  }
  assert.deepEqual(structuredSceneFields('Location: "A, Scene: B"; Weather: 晴').map(f=>f.value),['A, Scene: B','晴']);
});

test('普通问候无拒收记录，明确店面、相容行政或有效历史能确认横滨店，大田区须匹配真实分店',()=>{
  for(const input of ['你好呀，今天下午打算做点什么呢？','老师你好！','你好吗？','你好啊','你好！','你好']) {
    const {placeMatch,kind}=match(input);
    assert.deepEqual(placeMatch.directPlaceIds,[],input);
    assert.deepEqual(placeMatch.administrativeRejections,[],input);
    assert.equal(kind,'missing-both',input);
    assert.ok(!placeMatch.suppressedMatches.some(x=>x.id===shop.id),input);
  }
  for(const input of ['2021-11-20 18:00 神奈川县横滨市中区 你好','Location: 你好','Next Location: 你好',
    '今天在神奈川县去你好','去你好买饺子','横滨中华街 你好','中华街 你好','在你好门口等你']) {
    assert.deepEqual(match(input).placeMatch.directPlaceIds,[shop.id],input);
  }
  const mixed='先去你好买饺子，到学校再说老师你好！';
  const visited=match(mixed).placeMatch;
  assert.deepEqual(visited.directPlaceIds,[shop.id]);
  assert.equal(visited.matches[0].position,mixed.indexOf('你好'));
  assert.ok(!match('你好','我们留在横滨市中区。').placeMatch.directPlaceIds.includes(shop.id));
  assert.ok(!match('2021-11-20 18:00 东京都大田区蒲田 你好').placeMatch.directPlaceIds.includes(shop.id));
  for(const branch of [mainBranch,annex]) {
    assert.deepEqual(match('东京都大田区蒲田 '+branch.name).placeMatch.directPlaceIds,[branch.id]);
  }
  assert.equal(match('在中央区逛街').kind,'ambiguous-place');
  assert.deepEqual(match('世田谷区 去你好买饺子').placeMatch.directPlaceIds,[]);
  assert.deepEqual(match('你好',null,[shop,{...shop,id:'00014',adminNodeId:'00012'}]).placeMatch.directPlaceIds,[]);
  assert.deepEqual(match('Location: 你好',null,[shop,{...shop,id:'00014',adminNodeId:'00012'}]).placeMatch.directPlaceIds,[]);
});

test('横滨已有真实地点时，招呼和转场按每一次出现的语境区分',()=>{
  const park=site('0CFYY','山下公园','0CB71');
  const places=[park,shop,area];
  const address='神奈川县横滨市中区 山下公园';
  for(const words of ['对老师说你好','向老师说了声“你好”','老师，你好！','到了，你好呀','一到你好呀','你好先生','你好，请问邮局在哪？','你好呀，请问往海边怎么走？','你好呀','你好，老师！','他问：“你好吗？”']) {
    const same=match(address+'。'+words,null,places).placeMatch;
    const next=match(words,address,places).placeMatch;
    for(const r of [same,next]) {
      assert.deepEqual(r.directPlaceIds,[park.id],words);
      assert.ok(![...r.displacedPlaces,...r.administrativeRejections,...r.suppressedMatches].some(hit=>hit.id===shop.id),words);
    }
    assert.ok(!match('在神奈川县。'+words,null,places).placeMatch.directPlaceIds.includes(shop.id),words);
  }
  for(const words of ['在神奈川县 你好','在横滨市 你好','横滨中华街 你好先生','横滨中华街 你好，请问…','横滨市，问路：“你好，请问往海边怎么走？”','横滨中华街，向摊主说你好','在你好，想问路']) {
    assert.ok(!match(words,null,places).placeMatch.directPlaceIds.includes(shop.id),words);
  }
  const formal=site('00024','您好','0CB71',{activationParentIds:[area.id]});
  assert.ok(!match('横滨中华街 您好警官',null,[park,formal,area]).placeMatch.directPlaceIds.includes(formal.id));
  assert.deepEqual(match('你好',address,places).placeMatch.directPlaceIds,[park.id]);
  const before='神奈川县横滨市中区，老师你好！我们随后到了山下公园。';
  assert.deepEqual(match(before,null,places).placeMatch.displacedPlaces,[]);
  for(const input of [address+'，随后前往你好买饺子。',address+'；随后改去「你好」买饺子。','神奈川县横滨市中区 横滨中华街 你好','逛「你好」','我们走进“你好”。','在“你好”门口等你','这家「你好」','这家「你好」好吃','我去「你好」呀','进了「你好」','到「你好」排队','在「你好」店内','在「你好」的招牌旁','在「你好」生煎出锅时','在「你好」饺子已经卖完了',
    'Location: 山下公园\nNext Location: 你好','<time_loc>Location: 横滨中华街 你好</time_loc>']) {
    assert.deepEqual(match(input,null,places).placeMatch.directPlaceIds,[shop.id],input);
  }
  const mixed=address+'，后来去你好买饺子，进门对老板说了声“你好”。';
  const hit=match(mixed,null,places).placeMatch;
  assert.deepEqual(hit.directPlaceIds,[shop.id]);
  assert.equal(hit.matches[0].position,mixed.indexOf('你好'));
});

test('缺区的裸词与真正重名区别提醒，有同轮日期时继续指引选择地图',()=>{
  const inspect=(reasons,dated)=>injectionGuardKind({status:'expanded',diagnostics:{
    restoredStoryState:dated?{date:{month:5,day:1}}:{},
    placeMatch:{directPlaceIds:[],stopReason:reasons[0],administrativeRejections:reasons.map(reason=>({reason}))},
  }});
  assert.equal(inspect(['administrative_context_missing'],false),'missing-both');
  assert.equal(inspect(['administrative_context_missing'],true),'ambiguous-place');
  for(const r of ['administrative_context_ambiguous','administrative_context_mismatch','ambiguous_named_place']) {
    assert.equal(inspect(['administrative_context_missing',r],false),'ambiguous-place');
  }
});

test('山雀重名小抄仅在本轮缺日期时提供日历，横竖手机均可点击',systemBrowser,async t=>{
  const results = await runLayoutCheck(t,['desktop','portrait','mobile'],"import {createFloatingEntry} from '/src/floating-entry.js';",async()=>{
    const fired=[];
    const bird=createFloatingEntry({store:{read:()=>({}),update:async()=>{}},onGuardAction:id=>fired.push(id)});
    for(const hasDate of [true,false,true]) {
      bird.setGuardSummary({kind:'ambiguous-place',hasDate});
      bird.control.dispatchEvent(new PointerEvent('pointerenter'));
      bird.control.querySelector('.lj-shima-speech-action').click();
      const card=bird.control.querySelector('[role="dialog"]');
      const buttons=[...card.querySelectorAll('[data-guard-action]')];
      const ids=buttons.map(b=>b.dataset.guardAction);
      if(card.hidden||!ids.includes('map')||ids.includes('calendar')===hasDate) throw Error('重名小抄入口 '+ids);
      const id=hasDate?'map':'calendar';
      buttons.find(b=>b.dataset.guardAction===id).click();
      if(fired.at(-1)!==id) throw Error('按钮未抵达入口 '+id);
    }
    bird.destroy();
  });
  assert.deepEqual(results,['ok','ok','ok']);
});
