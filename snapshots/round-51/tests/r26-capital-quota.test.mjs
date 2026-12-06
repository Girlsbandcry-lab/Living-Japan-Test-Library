import assert from 'node:assert/strict';
import test from 'node:test';
import {capitalQuotaPitch, fillCapitalMapQuota} from '../src/capital-map-quota.js';

const candidate = (id, rank, x=12, y=16, layer=2, childCount=0) => ({id, name:id, x, y, layer, rank, childCount});
const always = () => true;

test('overview uses one, two and three slots until the 0.85 step restores the regional capacity', () => {
  const rows = [2,3,4].flatMap(layer =>
    Array.from({length:8}, (_,i) => candidate(layer+'-'+i, 10-i, 12, 16, layer)));
  for (const [scale, counts] of [[.45,[1,2,3]],[.84,[1,2,3]],[.85,[2,4,6]]]) {
    let previous = [];
    for (const layer of [2,3,4]) {
      const placed = [...fillCapitalMapQuota(rows,scale,layer,always).keys()];
      assert.equal(placed.length,counts[layer-2]);
      assert.deepEqual(placed.slice(0,previous.length),previous);
      previous=placed;
    }
  }
});

test('three consecutive collisions saturate only the current world cell and layer', () => {
  const rows = Array.from({length:500},(_,i)=>candidate('blocked-'+i,500-i));
  rows.push(candidate('far',1,1000,16), candidate('local-shop',990,12,16,3));
  const tried = [];
  const placed = fillCapitalMapQuota(rows,1.6,3,(row, layer)=>{
    tried.push([row.id,layer]);
    return !row.id.startsWith('blocked-');
  });
  assert.equal(tried.filter(([id,layer])=>id.startsWith('blocked-') && layer===2).length,3);
  assert.ok(placed.has('far') && placed.has('local-shop'));
});

test('a finer layer tries untested neighbours after the earlier layer exhausted its collision budget', () => {
  const rows=Array.from({length:7},(_,i)=>candidate('site'+i,10-i));
  const trials=[];
  const placed=fillCapitalMapQuota(rows,2.9,3,(row,layer)=>{
    trials.push([row.id,layer]);
    return row.id==='site3';
  });
  assert.equal(placed.get('site3'),3);
  for(const id of ['site0','site1','site2']) assert.deepEqual(trials.filter(([n])=>n===id),[[id,2]]);
});

test('geographic cells subdivide on powers of two on both sides of the world origin', () => {
  const scales = [0.45, 0.85, 1.6, 2.5, 2.9, 4, 5.2, 9.5, 18, 35, 45, 72, 155, 320, 620];
  const coords = [-395.25, -127, -0.5, 0, 18, 496.3];
  let previous = capitalQuotaPitch(scales[0]);
  for (const scale of scales) {
    const width = capitalQuotaPitch(scale);
    assert.equal(Number.isInteger(Math.log2(width)), true);
    assert.ok(width <= previous);
    for (const x of coords) {
      assert.equal(Math.floor(Math.floor(x/width)/(previous/width)), Math.floor(x/previous));
    }
    previous = width;
  }
});

test('rank, facility size and stable identity break ties independently of input order', () => {
  const rows = [candidate('a',2), candidate('z',3), candidate('b',2,12,16,2,7), candidate('c',2,12,16,2,7)];
  const first = fillCapitalMapQuota(rows, 2.9, 2, always);
  assert.deepEqual([...first], [['z',2], ['b',2]]);
  assert.deepEqual([...fillCapitalMapQuota([...rows].reverse(), 2.9, 2, always)], [...first]);
});

test('a rejected name consumes no quota and a quiet cell can show its lowest eligible destination', () => {
  const rows = [candidate('clipped',5), candidate('usable',4), candidate('next',3), candidate('far',1,-28,16)];
  assert.deepEqual([...fillCapitalMapQuota(rows, 2.5, 2, r => r.id !== 'clipped')], [['usable',2],['next',2],['far',2]]);
});

test('each finer mode retains the same stage winners before filling its remaining slots with shops', () => {
  const rows = [candidate('stage-a',4),candidate('stage-b',3),candidate('stage-c',1),
    candidate('shop-a',7,12,16,3),candidate('shop-b',5,12,16,3),candidate('shop-c',1,12,16,3)];
  const stage = fillCapitalMapQuota(rows, 2.5, 2, always);
  const detail = fillCapitalMapQuota(rows, 2.5, 3, always);
  assert.deepEqual([...detail], [...stage, ['shop-a',3], ['shop-b',3]]);
});

test('an inherited transport cluster leaves room for a destination and never selects its own ID again', () => {
  const rails = [candidate('gateway',9),candidate('second-gateway',8)];
  const rows = [...rails,candidate('stage',4),candidate('reserve',3),candidate('shop',6,12,16,3)];
  assert.deepEqual([...fillCapitalMapQuota(rows, 2.5, 3, always, rails)], [['stage',2],['shop',3],['reserve',3]]);
});

test('zooming into child cells keeps previous winners and opens space for lower-ranked neighbours', () => {
  const rows = [candidate('A',5,8),candidate('B',4,40),candidate('C',3,72),candidate('D',2,100)];
  const before = fillCapitalMapQuota(rows, 1.6, 2, always);
  const after = fillCapitalMapQuota(rows, 4, 2, always);
  assert.equal(before.size,2);
  for (const id of before.keys()) assert.ok(after.has(id));
  assert.equal(after.size,4);
});

test('a busy parent cell leaves lower-ranked neighbours for its finer zoom without starving an isolated town', () => {
  const p = capitalQuotaPitch(1.6);
  const rows = [];
  for (let i=0;i<16;i++) {
    const x=(i % 2 + 0.3)*p, y=(Math.floor(i/2) % 2 + 0.3)*p;
    rows.push(candidate('candidate-'+i,20-i,x,y));
    rows.push(candidate('shop-'+i,20-i,x,y,3));
  }
  rows.push(candidate('other-town',1,4.3*p,0.3*p));
  const stage=fillCapitalMapQuota(rows,1.6,2,always), detail=fillCapitalMapQuota(rows,1.6,3,always);
  assert.ok(stage.has('other-town'));
  assert.equal(stage.size,5);
  assert.equal(detail.size,9);
  const zoomed=fillCapitalMapQuota(rows,2.9,3,always);
  for(const id of detail.keys()) assert.ok(zoomed.has(id));
  assert.ok(zoomed.size>detail.size);
});

test('every real one-line shop enters selection at the broadest detail threshold without a star or personal manuscript', async () => {
  const {default:stores}=await import('./fixtures/round47-capital/capital-map-curated.js');
  const {capitalCandidateProfile}=await import('../src/map-levels.js');
  assert.equal(stores.length,7666);
  for(const [id,name,longitude,latitude,type,classificationId,kind] of stores) {
    const row={id,name,type,classificationId,kind,coordinates:{longitude,latitude},hasSummary:true};
    assert.ok([2,3].includes(capitalCandidateProfile(row,{scale:0.45})?.layer),id);
  }
});

test('a region served by four separate rail hubs can still name a destination', () => {
  const pitch=capitalQuotaPitch(1.6);
  const rail=[0,1,2,3].map(i=>candidate('rail'+i,9,((i%2)+.2)*pitch,(Math.floor(i/2)+.2)*pitch));
  const row=candidate('destination',6,.35*pitch,.35*pitch);
  assert.ok(fillCapitalMapQuota([row],1.6,2,always,rail).has(row.id));
});

test('中远景排摸只在原有名额之外递补未获位置的舞台、选材和区域设施',() => {
  const rows=[candidate('舞台甲',600),candidate('舞台乙',500),candidate('舞台余项',300),
    candidate('选材甲',500,12,16,3),candidate('选材乙',480,12,16,3),candidate('选材余项',400,12,16,3),
    candidate('公共设施',200,12,16,4),candidate('空格里的公共设施',200,-80,16,4)];
  for(const scale of [.45,1.6,2.9,4,5.19]) {
    const show=level=>[...fillCapitalMapQuota(rows,scale,level,always)];
    const stage=show(2),detail=show(3),ultra=show(4);
    assert.deepEqual(ultra.slice(0,detail.length),detail);
    assert.deepEqual(detail.slice(0,stage.length),stage);
    assert.deepEqual(ultra.slice(detail.length),scale<.85 ? [['选材甲',4],['空格里的公共设施',4]] : [['选材余项',4],['舞台余项',4],['空格里的公共设施',4]]);
  }
  assert.deepEqual([...fillCapitalMapQuota(rows,5.2,4,always)],[...fillCapitalMapQuota(rows,5.2,3,always)]);
});

test('第四档每个父格有共同上限；无名、只有处数、实际放不下的地点均不占额',() => {
  const pitch=capitalQuotaPitch(2.9), rows=[];
  for(let i=0;i<16;i++) rows.push(candidate('日常'+i,120-i,((i%2)+.3)*pitch,((Math.floor(i/2)%2)+.3)*pitch,4));
  const missing=['','　',' · 2处 ','・３處','· N处'].map((name,i)=>({...candidate('缺名'+i,900),name}));
  const good={...candidate('有别名',850),name:'  ',n:'另一个真实名称'};
  const accepted=[];
  const result=fillCapitalMapQuota([...missing,good,...rows],2.9,4,row=>{accepted.push(row.id);return row.id!=='日常0';});
  assert.equal(result.size,12);
  assert.ok(result.has(good.id));
  assert.ok(!result.has('日常0'));
  assert.ok(missing.every(row=>!accepted.includes(row.id)));
});

test('选材按名次接收同父格的溢出舞台，公共休旅只向空父格补位，排摸再接其余地点',()=>{
  const p=capitalQuotaPitch(2.9);
  const at=(id,rank,parent,layer=2,extra={})=>({...candidate(id,rank,(2*parent+.2)*p,.2*p,layer),...extra});
  const rows=[
    at('左一',60,0),at('左二',50,0),at('左三',40,0),at('左四',30,0),
    at('中一',60,1),at('中二',50,1),at('中三',40,1),at('中选材',70,1,3),at('中休旅',20,1,3,{detailReserve:true}),
    at('空格温泉',20,2,3,{detailReserve:true}),at('空格露天球场',10,2,3,{detailReserve:true}),
    at('右一',50,3),at('右二',40,3),at('右三',30,3),at('无法安放',70,3,3)
  ];
  const show=(level)=>fillCapitalMapQuota(rows,2.9,level,row=>row.id!=='无法安放');
  const stage=show(2), detail=show(3), ultra=show(4);
  assert.deepEqual([...detail].slice(0,stage.size),[...stage]);
  assert.deepEqual([...ultra].slice(0,detail.size),[...detail]);
  for(const id of ['左三','左四','中三','中选材','空格温泉','右三'])assert.equal(detail.get(id),3);
  for(const id of ['中休旅','空格露天球场'])assert.equal(ultra.get(id),4);
  assert.ok(!detail.has('中休旅')&&!detail.has('无法安放'));
});

test('平移保住每个旧地点实际出场档，新增舞台不能抢走子格内留给选材、排摸的位置',()=>{
  const hold=(id,layer)=>({...candidate(id,10),retainedLayer:layer});
  const held=[hold('旧舞台',2),hold('旧选材',3),hold('旧排摸甲',4),hold('旧排摸乙',4),hold('旧排摸丙',4)];
  const rows=[candidate('高分新舞台',100),candidate('新选材',120,12,16,3),candidate('新排摸',90,12,16,4)];
  const drawn=[];
  const result=fillCapitalMapQuota(rows,2.9,4,row=>{drawn.push(row.id);return true;},[...held,held[0]]);
  assert.deepEqual([...result].slice(0,5),held.map(row=>[row.id,row.retainedLayer]));
  assert.deepEqual(drawn,['高分新舞台']);
  assert.equal(result.size,6);
  const detail=fillCapitalMapQuota(rows,2.9,3,always,held);
  assert.ok(!detail.has('旧排摸甲')&&!detail.has('旧排摸乙')&&!detail.has('旧排摸丙'));
  assert.ok(detail.has('新选材'));
});

test('相邻子格共享父格上限；同格主枢纽只占一次，已有选材的父格优先给其它地区递补',()=>{
  const p=capitalQuotaPitch(2.9);
  const group=(id,cell,layer)=>({...candidate(id,1,(cell%2+.2)*p,(Math.floor(cell/2)+.2)*p),retainedLayer:layer});
  const rails=[group('主站一',0),group('主站二',0),group('主站三',1),group('主站四',2)];
  const held=Array.from({length:8},(_,i)=>group('旧地点'+i,Math.floor(i/2),i===0?3:4));
  const rows=Array.from({length:12},(_,i)=>group('新地点'+i,i%4));
  const result=fillCapitalMapQuota(rows,2.9,4,always,[...rails,...held]);
  assert.equal(result.size,10); // Two shared transport slots and ten real places; twelve total.
  const waiting={...candidate('其它待选',10,.2*p,.2*p,3),detailReserve:true};
  assert.ok(!fillCapitalMapQuota([waiting],2.9,3,always,[held[0]]).has(waiting.id));
});
