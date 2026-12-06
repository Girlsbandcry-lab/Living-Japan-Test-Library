import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlaceRank} from '../src/place-ranking.js';
import {createTextSearchSession} from '../src/text-search-session.js';
import {createMapSearchSession} from '../src/map-search-session.js';

test('全国搜索的首页、中段、末页与完整排序逐项相同；移动地图后重分页仍不重扫',async()=>{
  const values=Array.from({length:2201},(_,i)=>({id:'p'+i,name:i%4===0?'甲店'+(2201-i):'Cafe '+(i%53),coordinates:{x:i%80,y:i%17}})).reverse();
  const context={version:4,favorites:['p2','p500']},query='咖啡';
  const rank=createPlaceRank(context,query);
  const scan=async(q,o)=>{for(let i=0;i<values.length;i+=53)o.onBatch(values.slice(i,i+53),{phase:'remainder',scanned:i});return {scanned:values.length}};
  for(const [kind,create,size] of [['text',createTextSearchSession,48],['map',createMapSearchSession,40]]){
    let resolve;const session=create({scan,onUpdate:e=>{if(e.type==='complete')resolve(e.result)}});
    async function run(bounds) {
      const done=new Promise(r=>{resolve=r});const {queryId}=session.start(query,{requestScope:'scope',pageSize:size,rankContext:context,priorityBounds:bounds});return {queryId,result:await done};
    }
    const get=(id,p)=>session.page(id,{page:p,pageSize:size}).items.map(r=>r.id);
    const plain=rank.sort(values).map(r=>r.id);
    const first=await run(null);
    for(const p of [first.result.pages-1,0,12,1])assert.deepEqual(get(first.queryId,p),plain.slice(p*size,(p+1)*size),kind+' page '+p);
    if(kind==='map'){
      const bounds=[0,0,4,5], inView=e=>e.coordinates.x<=4&&e.coordinates.y<=5;
      const distance=e=>(e.coordinates.x-2)**2+(e.coordinates.y-2.5)**2;
      const wanted=[...values].sort((a,b)=>Number(inView(b))-Number(inView(a))||rank.compare(rank.prepare(a),rank.prepare(b))||
        (inView(a)?distance(a)-distance(b):0)||rank.natural(rank.prepare(a),rank.prepare(b))).map(r=>r.id);
      const moved=await run(bounds);assert.equal(moved.result.reusedCache,true);
      for(const p of [0,5,moved.result.pages-1])assert.deepEqual(get(moved.queryId,p),wanted.slice(p*size,(p+1)*size));
      assert.equal(session.stats().scanStarts,1);
    }
  }
});

test('精确行政区或其登记别名在跨视野时仍可直接定位，附近计数只数实际命中',async()=>{
  const district={id:'city',name:'三鹰市',type:'行政区',kind:'city',searchAliases:['三鹰市辖区']};
  const near={id:'shop',name:'三鹰市公会堂',coordinates:{x:1,y:1}};
  for (const query of ['三鹰市','三鹰市辖区']) {
    let done;
    const complete=new Promise(resolve=>{done=resolve});
    const session=createMapSearchSession({scan:async(_,o)=>{o.onBatch([near,district],{scanned:2});return {scanned:2}},
      onUpdate:e=>{if(e.type==='complete')done(e.result)}});
    session.start(query,{rankContext:{version:1},priorityBounds:[0,0,10,10]});
    const result=await complete; assert.equal(result.near,1); assert.deepEqual(result.items.map(row=>row.id),['city','shop']);
  }
});
