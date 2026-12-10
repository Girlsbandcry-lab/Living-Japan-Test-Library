import test from 'node:test';
import assert from 'node:assert/strict';
import {PLACE_EDIT_TYPES,applyPlaceEdit} from '../src/place-edits.js';
import {placeTypeChoices, searchPlaceTypes} from '../src/place-type-choices.js';
import {bindWorkbenchPlaceType} from '../ui/workbench-place-type.js';

const choices=placeTypeChoices(PLACE_EDIT_TYPES);
const home='in.private-home.family-solo-unit.solo-1r-1k-unit';
const flood='in.living-work.plant-logistics.underground-flood-cathedral';
const sewer='in.living-work.plant-logistics.giant-sewer-culvert-pump-station';

test('三组目录保留906细类，大类和中类也可选；查中文、全拼、首字母及带调拼音均走分类树',()=>{
  const roots=choices.filter(c=>c.level===1);
  assert.deepEqual(['IN','EX','private'].map(key=>roots.filter(r=>r.section===key).length),[16,10,4]);
  assert.equal(choices.filter(c=>c.selectable).length,1050);
  assert.equal(choices.filter(c=>c.level===3 && c.selectable).length,906);
  assert.ok(choices.filter(c=>c.level===3).every(c=>c.id.split('.').length===4));
  for(const [q,id] of [['私人住宅',home],['sī rén',home],['srzz',home],['tiaoxu',flood],['蓄水池',flood],['xs d',sewer],['下水道干线涵洞',sewer]]) {
    assert(searchPlaceTypes(choices,q).some(c=>c.id===id),q);
  }
  assert.equal(choices.find(row=>row.id===home).section,'private');
  assert.equal(choices.find(row=>row.id===flood).section,'IN');
  assert(!searchPlaceTypes(choices,'私人住宅').some(c=>!c.selectable));
  const marked=choices.map(c=>({...c,originalName:'分类不采用这个存档原名'}));
  assert.deepEqual(searchPlaceTypes(marked,'这个存档原名'),[]);
  for (const path of [['in.retail'], ['in.retail','in.retail.convenience-super']]) {
    const typeId=path.at(-1);
    const place=applyPlaceEdit({id:'00001',kind:'facility',typeId:home,typePathIds:['layer:IN',home]},
      {placeEdits:{created:{'00001':{typeId}},overrides:{}}});
    assert.equal(place.materialTypeId,typeId);
    assert.deepEqual(place.typePathIds,['layer:IN',...path]);
  }
});

function button(){
  const handlers=new Map();
  return {isConnected:true,disabled:false,hidden:true,handlers,addEventListener(type,fn){handlers.set(type,fn);}};
}
test('制作台按内置基体锁行政区和铁道站；普通官方补丁恢复后同时释放中文和类型覆写',async()=>{
  for (const [original,locked] of [[{isAdministrative:true,type:'行政区'},true],[{kind:'station',type:'车站'},true],[{kind:'facility',type:'旧类型'},false]]) {
    const trigger=button(), restore=button();
    const node={id:'00005',name:'稀疏补丁',type:'覆写名',typeId:home};
    let changes=0;
    const catalog={resolveBuiltin:async id=>{assert.equal(id,node.id);return original;}};
    bindWorkbenchPlaceType({host:{querySelector:s=>s==='[data-wb-type-pick]'?trigger:restore},node,bridge:{catalog},onChange:()=>changes++});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(trigger.disabled,locked);assert.equal(restore.hidden,locked);
    restore.handlers.get('click')();
    assert.equal(changes,locked?0:1);
    assert.equal(Object.hasOwn(node,'type'),locked);
    assert.equal(Object.hasOwn(node,'typeId'),locked);
  }
});
