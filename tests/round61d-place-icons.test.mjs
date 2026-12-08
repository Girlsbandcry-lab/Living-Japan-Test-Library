import test from 'node:test';
import assert from 'node:assert/strict';
import {MAP_POINT_ICONS,MAP_POINT_ICON_TYPES,mapPointIconId} from '../src/map-point-icons.js';
import {canonicalPlaceTypeNode} from '../src/place-taxonomy-v3.js';
import {V32_PLACE_ICONS} from '../src/map-point-icon-v32.js';
import {V32_LEAF_ICON_OVERRIDES} from '../src/place-icon-overrides-v32.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('定稿78图与127枚有效叶在地图、分类树和目录中共用同一编号',()=>{
 const icons=Object.keys(V32_PLACE_ICONS), entries=Object.entries(V32_LEAF_ICON_OVERRIDES);
 assert.equal(icons.length,78);assert.equal(entries.length,127);
 const types=new Map(MAP_POINT_ICON_TYPES.map(x=>[x.id,x]));
 for(const [id,iconId] of entries){
   assert.ok(canonicalPlaceTypeNode(id).isLeaf,id);
   assert.equal(canonicalPlaceTypeNode(id).iconId,iconId);
   assert.equal(types.get(id)?.iconId,iconId);
   assert.equal(mapPointIconId({typeId:id}),iconId);
   assert.deepEqual(MAP_POINT_ICONS[iconId],V32_PLACE_ICONS[iconId]);
 }
 assert.deepEqual(new Set(entries.map(([,key])=>key)),new Set(icons));
});

test('真实Chrome中78种图形均能绘出，分类选择器真实搜索显示并选中同一图标',systemBrowser,async t=>{
 const imports="import {MAP_POINT_ICONS,drawMapPointIcon} from '/src/map-point-icons.js';import {V32_PLACE_ICONS} from '/src/map-point-icon-v32.js';import {openPlaceTypePicker} from '/ui/place-type-picker.js';import {placeTypeChoices} from '/src/place-type-choices.js';import {METRO_POINT_CATEGORIES} from '/src/metro-point-categories.js';";
 assert.deepEqual(await runLayoutCheck(t,['mobile'],imports,async()=>{
   const canvas=document.createElement('canvas');canvas.width=canvas.height=64;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});
   for(const icon of Object.keys(V32_PLACE_ICONS)){
     ctx.clearRect(0,0,64,64);drawMapPointIcon(ctx,icon,32,32,48,'black');
     if(!ctx.getImageData(0,0,64,64).data.some((value,i)=>i%4===3&&value))throw Error('空图形 '+icon);
   }
   const choices=placeTypeChoices(METRO_POINT_CATEGORIES);
   const id='in.medical-life.hospital-closed.er-trauma-resuscitation-bay', row=choices.find(r=>r.id===id);
   const trigger=document.createElement('button');document.body.append(trigger);
   let selected;
   openPlaceTypePicker({host:document.body,trigger,choices,currentId:id,onPick:r=>{selected=r.id;}});
   const search=document.querySelector('[data-type-query]');search.value=row.name;search.dispatchEvent(new Event('input'));
   const result=document.querySelector('[data-type-option="'+id+'"]');
   if(!result.querySelector('[data-type-icon="er_emergency"]'))throw Error('真实筛选结果缺失图形');
   result.click();if(selected!==id)throw Error('点击未落分类');
 }),['ok']);
});
