import test from 'node:test';
import assert from 'node:assert/strict';
import {createGeographicDirectory} from '../src/geographic-directory.js';

test('目录翻页与定位复用当前顺序，收藏或目录补充变动后依新顺序定位',async()=>{
  let values=[{id:'a',name:'甲',parentId:'navigation:root'},{id:'b',name:'乙',parentId:'navigation:root'}];
  const directory=createGeographicDirectory({index:{},read:async()=>({nodes:[]}),supplements:async()=>values});
  const root='navigation:root', opts={limit:1,rankContext:{version:1,favorites:['b']}};
  const first=await directory.page(root,opts);
  assert.equal(first.items[0].id,'b');
  first.items[0].name='客户修改返回对象';
  assert.equal((await directory.page(root,opts)).items[0].name,'乙');
  assert.equal((await directory.page(root,{...opts,offset:1})).items[0].id,'a');
  assert.equal((await directory.locate('a',{rankContext:opts.rankContext,pageSize:1})).offset,1);
  assert.equal((await directory.page(root,{limit:1,rankContext:{version:2,favorites:['a']}})).items[0].id,'a');
  values=[values[1]];await directory.refreshSupplements();
  const next=await directory.page(root,opts);assert.equal(next.total,1);assert.equal(next.items[0].id,'b');
});

test('地图可穿透无稿小片区显示车站、有稿与收藏，地区树及下辖关系仍准确',async()=>{
  const values=[{id:'large',name:'国立站·大学通',parentId:'navigation:root'},
    {id:'east',name:'大学通东侧',peer:{livingAreaRole:'small'},parentId:'large'},
    {id:'west',name:'大学通西侧',livingAreaRole:'small',parentId:'large'},
    {id:'station',name:'国立站',peer:{kind:'station'},parentId:'east'},
    {id:'written',name:'旧书店',kind:'poi',parentId:'west'},
    {id:'star',name:'咖啡店',kind:'poi',parentId:'east'},
    {id:'plain',name:'普通办公楼',kind:'facility',parentId:'west'}];
  const directory=createGeographicDirectory({index:{},read:async()=>({nodes:[]}),supplements:async()=>values});
  const options={mapChildren:true,rankContext:{version:1,bodies:['written'],favorites:['star']}};
  const rows=(await directory.page('large',options)).items;
  assert.deepEqual(new Set(rows.slice(0,3).map(row=>row.id)),new Set(['station','written','star']));
  assert.deepEqual(new Set(rows.slice(3).map(row=>row.id)),new Set(['east','west']));
  assert.deepEqual(new Set((await directory.page('large')).items.map(row=>row.id)),new Set(['east','west']));
  assert.equal((await directory.path('station')).at(-2).id,'east');
});
