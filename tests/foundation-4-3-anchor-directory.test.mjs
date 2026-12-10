import test from 'node:test';
import assert from 'node:assert/strict';
import {buildHybridAreaDrilldownDirectory} from '../src/cast-anchor-region-directory.js';

const area=(id,code,kind='large_area')=>({areaKey:id,code,label:id,kind,entity:{id,name:id,livingAreaRole:'large'}});
function catalog(children,hidden=new Set()) {
  const calls=[];
  return {calls,isPlaceHidden:id=>hidden.has(id),
    async browsePage(id,{limit,offset=0}) {
      const rows=children.get(id)||[];
      calls.push([id,offset]);
      return {items:rows.slice(offset,offset+limit),total:rows.length,hasMore:offset+limit<rows.length};
    }};
}
const nodes=directory=>[...directory.nodeByCode.values()];
function checkCodes(directory) {
  const printed=[...directory.text.matchAll(/\[([ASP]\d+)\]/gu)].map(m=>m[1]);
  assert.equal(printed.length,new Set(printed).size,'一个编号只显示一次');
  assert.deepEqual(new Set(printed),new Set(directory.nodeByCode.keys()),'显示与回填双向匹配');
  assert.equal(nodes(directory).length,new Set(nodes(directory).map(node=>node.entity.id)).size,'每个实体只登记一次');
  for (const code of directory.legacyAreaCodes.values()) assert.ok(directory.nodeByCode.has(code));
}

test('即使超过五千个正式点，三个片区仍精钻分页、楼层和学校，不受旧字数上限约束',async()=>{
  const picks=[area('甲区','A08'),area('乙区','A12'),area('丙区','A19')];
  const sub={id:'大街',name:'西口一带',livingAreaRole:'small',hasChildren:true};
  const large=Array.from({length:5002},(_,i)=>({id:'市集'+i,name:'市集'+i,displayType:'集市商店'}));
  const building={id:'楼',name:'大厦',kind:'facility'}, floor={id:'层',name:'三楼',kind:'floor'};
  const school={id:'夜校',name:'联合专门学校',displayType:'职业学校',summary:'夜班下工可以就读。'};
  const hidden={id:'隐藏',name:'暗藏的点位'}, reserve={id:'储备',name:'储备门面',isReserve:true};
  const cat=catalog(new Map([['甲区',[sub]],['大街',[...large,building,hidden,reserve]],['楼',[floor]],['层',[school]]]),new Set(['隐藏']));
  const result=await buildHybridAreaDrilldownDirectory(cat,picks);
  checkCodes(result);
  assert.ok(cat.calls.some(([id,offset])=>id==='大街' && offset>4900));
  assert.equal(result.stats.compactVenueCount+result.stats.summaryVenueCount,5005);
  assert.ok(result.stats.estTokens>22000);
  assert.match(result.text,/\[A08\][\s\S]*?  \[S01\] 西口一带[\s\S]*?    \[P\d+\] 大厦[^\n]*\n      \[P\d+\] 三楼[^\n]*\n        \[P\d+\] 联合专门学校 \| 职业学校 \| 夜班下工可以就读。/u);
  assert.doesNotMatch(result.text,/暗藏的点位|储备门面/u);
  assert.equal(nodes(result).find(n=>n.entity===school).standardPath,'西口一带·大厦·三楼·联合专门学校');
  assert.equal(result.legacyAreaCodes.get('B01'),'S01');
  assert.equal(result.legacyAreaCodes.get('B02'),'A12');
});

test('广域送出的首批样本在同一父级内轮换业态，有简介与无简介均可出现，点名优先',async()=>{
  const picks=['甲','乙','丙','丁'].map((id,i)=>area(id,'A0'+(i+1),'flat_bucket'));
  for (const pick of picks) {
    const types=['家常料理','服饰店','学校','运动场','戏院'];
    pick.directLeaves=types.flatMap((type,t)=>Array.from({length:25},(_,n)=>({
      id:pick.areaKey+'-'+t+'-'+n,name:pick.areaKey+type+n,displayType:type,summary:t%2?'':'临街可步行。',originalName:'仅备查原名',
    })));
  }
  const result=await buildHybridAreaDrilldownDirectory(catalog(new Map()),picks);
  checkCodes(result);
  const displayed=result.text.split(/\n\n/u)[0].split('\n').slice(1,6).join('\n');
  for(const type of ['家常料理','服饰店','学校','运动场','戏院']) assert.ok(displayed.includes(type),'首批可见'+type);
  assert.match(displayed,/【服饰店】\[P\d+\] 甲服饰店0/u);
  assert.match(displayed,/甲学校0 \| 学校 \| 临街可步行。/u);
  assert.ok(result.stats.compactVenueCount+result.stats.summaryVenueCount<500);
  const pinned=await buildHybridAreaDrilldownDirectory(catalog(new Map()),picks,{maxTokenBudget:1,hintText:'去丁戏院24看一场。'});
  checkCodes(pinned);
  assert.ok(nodes(pinned).some(n=>n.entity.id==='丁-4-24'));
  assert.doesNotMatch(pinned.text,/仅备查原名/u);
  for(const pick of picks) assert.ok(nodes(pinned).some(n=>n.kind==='venue'&&n.entity.id.startsWith(pick.areaKey+'-')));
});

test('大区既列出小带又单独关联正式场馆时，直属场馆不会被小带目录掩去',async()=>{
  const root=area('总区','A05');
  const sub={id:'街区',name:'北侧街区',livingAreaRole:'small'};
  const shop={id:'书房',name:'街边书房',kind:'poi'};
  root.entity.related=[{kind:'contains',id:'街区'},{kind:'contains',id:'书房'}];
  const cat=catalog(new Map([['总区',[sub]]]));
  cat.get=id=>id==='书房'?shop:sub;
  const result=await buildHybridAreaDrilldownDirectory(cat,[root]);
  checkCodes(result);
  assert.equal(result.text.split('街边书房').length,2);
  assert.deepEqual([...result.legacyAreaCodes],[['B01','S01']]);
});

test('重复归属择实际楼内与已知小带，选区顺序相反仍各显示一次、还原同一路径',async()=>{
  const region=area('大片区','A03');
  const sub={id:'街区',name:'海滨一带',livingAreaRole:'small'};
  const mall={id:'商场',name:'海华百货',kind:'facility'};
  const tea={id:'茶社',name:'月影茶社',parentId:'商场'};
  const clinic={id:'诊所',name:'北岸诊所',parentId:'街区'};
  const extra={...area('海城市区','A07','municipality_supplement'),directLeaves:[tea,clinic],directSubzones:[]};
  const cat=catalog(new Map([['大片区',[sub]],['街区',[mall,clinic]],['商场',[tea]]]));
  for(const order of [[extra,region],[region,extra]]) {
    const result=await buildHybridAreaDrilldownDirectory(cat,order);
    checkCodes(result);
    assert.equal(nodes(result).find(n=>n.entity.id==='茶社').standardPath,'海滨一带·海华百货·月影茶社');
    assert.equal(nodes(result).find(n=>n.entity.id==='诊所').standardPath,'海滨一带·北岸诊所');
    assert.equal(result.text.split('月影茶社').length,2);
    assert.equal(result.text.split('北岸诊所').length,2);
    assert.equal(result.legacyAreaCodes.get(extra===order[0]?'B01':'B02'),'A07');
  }
});
