import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {listCrossesDock} from '../ui/map-bottom-sheet.js';

test('第18轮：比较自然列表底边与展开卡，能区分短列表、仅接触和裁过的长列表',()=>{
  const items={scrollHeight:80,clientHeight:80};
  const panel={offsetHeight:112,scrollHeight:110,clientHeight:110,
    getBoundingClientRect:()=>({top:50}),querySelector:()=>items};
  assert.equal(listCrossesDock(panel,220),false);
  assert.equal(listCrossesDock(panel,162),false);
  items.scrollHeight=230;
  assert.equal(listCrossesDock(panel,220),true);
  assert.equal(listCrossesDock(panel,182,0.5),false);
  items.scrollHeight=900;
  assert.equal(listCrossesDock(panel,500),true);
  assert.equal(listCrossesDock(panel,692),true);
  assert.equal(listCrossesDock(panel,985),false);
  items.scrollHeight=80;
  assert.equal(listCrossesDock(panel,220),false);
  assert.equal(listCrossesDock(null,220),false);
});

test('第18轮：横版手动收纳可保存，显式查看详情临时展开，再选本尊恢复手动偏好',async()=>{
  const source=await readFile(new URL('../ui/map.js',import.meta.url),'utf8');
  const local={full:true,details:true},saved={},ui={layout:'desktop'}, writes=[];
  const scope={local,ui,desktop:true,state:{},renderSelection(){},renderSearch(){},focusIntent:()=>1,
    choose:async()=>true,$:()=>null,setFullMapOverlay(){},bridge:{store:{update:async fn=>{fn(saved);writes.push(1);}}}};
  const method=name=>{
    const start=source.search(new RegExp('  (?:async )?function '+name+'\\('));
    return runInNewContext('('+source.slice(start,source.indexOf('\n  }',start)+4)+')',scope);
  };
  const set=method('setDockCollapsed'),get=method('dockCollapsed'),open=method('openEntityFocusCard');
  set(true); assert.equal(get(),true); assert.equal(local.details,false);
  await open({id:'a'},true);assert.equal(get(),false);
  await open({id:'b'});assert.equal(get(),true);
  assert.equal(saved.livingJapanUIPreferences.fullMapDock.desktop.collapsed,true);
  assert.equal(writes.length,1);
  set(false);await open({id:'c'});assert.equal(get(),false);assert.equal(local.details,true);
  assert.equal(writes.length,2);
});
