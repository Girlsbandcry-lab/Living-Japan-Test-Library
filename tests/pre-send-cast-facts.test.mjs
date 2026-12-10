import test from 'node:test';
import assert from 'node:assert/strict';
import { semanticCastFacts } from '../src/pre-send-cast-facts.js';

const bookshop = {id:'bookshop', name:'南町书店', originalName:'存档原名'};
const state = {
  sourceKind:'cast_tag',
  anchoredCharacters:[
    {name:'竹野春禾', aliases:['小春'], home:{path:'川崎·春禾家',note:'隐私备注'},
      school:{path:'川崎·联合高校'}, work:{path:'川崎·南町书店',storyName:'旧书房'}, hangouts:[{path:'川崎·旧月台'}]},
    {name:'长谷林',workKind:'学校',workOrSchool:{path:'川崎·实验中学'}},
  ],
  characters:[
    {name:'小春', rawPath:'川崎·南町书店（门口交接班）',placeEntity:bookshop,status:'私人动态'},
    {name:'遥',rawPath:'在场',isPresent:true}, {name:'秋',isUnknown:true,rawPath:'位置未明'},
  ],
  mainPlace:{id:'stage',name:'北町公园'},
};

test('定位开启后一人一行，四槽、旧槽、简称和上次地点可用于同轮解析', () => {
  const {text,places} = semanticCastFacts({state,input:'现在是下午'});
  assert.deepEqual(text.split('\n'),[
    '竹野春禾（小春）｜住处：川崎·春禾家｜学校：川崎·联合高校｜工作：川崎·南町书店（旧书房）｜常去：川崎·旧月台｜上次位置：川崎·南町书店',
    '长谷林｜学校：川崎·实验中学', '遥｜上次位置：北町公园',
  ]);
  assert.deepEqual(places.find(p=>p.storyName === '旧书房'),{path:'川崎·南町书店',storyName:'旧书房'});
  assert.equal(places.find(p=>p.entity?.id === 'bookshop')?.path,'川崎·南町书店');
  assert.doesNotMatch(text,/隐私备注|私人动态|存档原名|门口交接班|位置未明/);
  assert.deepEqual(semanticCastFacts({settings:{castTrackingEnabled:false},state}),{text:'',places:[]});
});

test('最多二十行，点名和联系上文的代词优先，名单只包含实际提供的行', () => {
  const many = {anchoredCharacters:Array.from({length:25},(_,i)=>({name:'角色甲'+i,aliases:['小禾'+i],work:{path:'某区·书店'+i}}))};
  const direct=semanticCastFacts({state:many,input:'去她打工的书店堵角色甲24'});
  const inferred=semanticCastFacts({state:many,input:'回老地方等她',recent:['遇到小禾3。','小禾24刚下班。']});
  for (const {text,places} of [direct,inferred]) {
    const lines = text.split('\n');
    assert.equal(lines.length,20);
    assert.equal(lines[0],'角色甲24（小禾24）｜工作：某区·书店24');
    assert.equal(places.length,20);
    assert.doesNotMatch(text,/角色甲23/);
  }
});

test('同简称不误绑；手动绑定可用，默认推测、未知或只剩备注时不冒充上次位置', () => {
  const shared = {anchoredCharacters:[
    {name:'林青',aliases:['小青'],work:{path:'甲区·青书店'}},
    {name:'方青',aliases:['小青'],work:{path:'乙区·青书店'}},
  ],characters:[{name:'小青',rawPath:'北町影院'}, {name:'林青',shortLabel:'北町车站'}]};
  assert.match(semanticCastFacts({state:shared}).text,/上次位置：北町车站/);
  assert.doesNotMatch(semanticCastFacts({state:shared}).text,/北町影院/);
  shared.sourceKind='local_fallback';
  assert.doesNotMatch(semanticCastFacts({state:shared}).text,/上次位置/);
  shared.characters[1].isManuallyBound=true;
  assert.match(semanticCastFacts({state:shared}).text,/上次位置：北町车站/);
});
