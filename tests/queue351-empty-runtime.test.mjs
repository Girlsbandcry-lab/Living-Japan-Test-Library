import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createRuntimeFetcher} from '../src/region-pack-runtime.js';
import {createBoardRuntime} from '../src/board-runtime.js';
import {presentCatalogEntity} from '../src/place-metadata.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const runtimeBytes=await readFile(new URL('../data/empty-runtime.json',import.meta.url));
const runtime=JSON.parse(runtimeBytes);

test('空板块不带废组或繁体大词表，公历各旬保留实际使用的日照锚点',()=>{
  assert.ok(runtimeBytes.length < 150_000);
  assert.deepEqual(runtime.controlGroups,[]);
  assert.deepEqual(runtime.groupLabels,{});
  assert.deepEqual(runtime.defaultSettings.groups,{});
  assert.equal(runtime.calendarSegments.length,36);
  for (const row of runtime.calendarSegments) {
    assert.ok(row.anchors.sunset && row.anchors.dawn && row.id);
    assert.equal(row.daylightRanges,undefined);
  }
  assert.equal(runtime.textConversion.s2t,undefined);
  const board=createBoardRuntime(runtime,{id:'cloud'});
  assert.equal(board.textConversion.t2s,runtime.textConversion.t2s);
  assert.equal(board.textConversion.s2t,undefined);
});

test('安装旧地区包后读入时剥去同号空组，保留有效成员与地区专用字形保护',async()=>{
  const empty='TN_BIO', populated='LJ_STATIONS', custom='作者空夹';
  const saved={defaultSettings:{groups:{[empty]:false,[populated]:true,[custom]:false}},groupLabels:{[empty]:'空壳',[populated]:'站',[custom]:'自建'},
    controlGroups:[{controlGroupId:empty,memberPackageIds:[]},{controlGroupId:populated,memberPackageIds:['station-1']},{controlGroupId:custom,memberPackageIds:[]}],
    textConversion:{protectedNames:['国道'],s2t:{'头':'頭'}}};
  const fetch=createRuntimeFetcher({baseUrl:'https://example.test/',emptyRuntime:runtime,hasRuntime:true,resourceFetcher:async()=>Response.json(saved)});
  const built=await (await fetch('data/runtime/runtime.json')).json();
  assert.deepEqual(built.controlGroups.map(row=>row.controlGroupId),[populated,custom]);
  assert.deepEqual(built.defaultSettings.groups,{[populated]:true,[custom]:false});
  assert.deepEqual(built.groupLabels,{[populated]:'站',[custom]:'自建'});
  assert.deepEqual(built.textConversion.protectedNames,['国道']);
  assert.equal(built.textConversion.s2t,undefined);
});

test('精修点的类别在展示时取当前板块的改名',()=>{
  const typeId='in.dining.noodles.soba';
  const row={id:'051XQ',name:'地方餐馆',typeId};
  const data={materialLibrary:{categories:{[typeId]:{id:typeId,layer:'IN',name:'手作面食'}}}};
  assert.equal(presentCatalogEntity(row,data).type,'手作面食');
});

test('简体零词表请求、零整树读取和监听，繁体异步转换且切回恢复现场原字',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,['mobile'],`import textScript from '../src/legacy/text-script.js';`,async()=>{
    const check=(value,msg)=>{if(!value)throw new Error(msg);};
    const root=document.createElement('div'), label=document.createElement('span');
    label.textContent='头发';
    root.append(label);
    document.body.append(root);
    const children=root.childNodes;
    let traversals=0, observes=0, disconnects=0;
    Object.defineProperty(root,'childNodes',{get(){traversals++;return children;}});
    const Observer=window.MutationObserver;
    window.MutationObserver=class extends Observer {
      observe(...args){observes++;return super.observe(...args);}
      disconnect(){disconnects++;return super.disconnect();}
    };
    const dictLoads=()=>performance.getEntriesByType('resource').filter(entry=>entry.name.endsWith('/data/text-conversion-s2t.js')).length;
    const converter=textScript.createConverter({});
    const binding=converter.bindRoot(root,'simplified');
    binding.refresh();
    check(!observes && !traversals && dictLoads()===0,'简体空转或读取了大词典');
    await binding.setScript('traditional');
    check(label.textContent==='頭髮' && observes===1 && dictLoads()===1,'繁体未加载或未转换');
    label.textContent='天气';
    await Promise.resolve();
    check(label.textContent==='天氣','新增界面文字未跟随繁体');
    await binding.setScript('simplified');
    check(label.textContent==='天气' && disconnects===1,'没有还原源文字或断开监听');
    const count=traversals;
    binding.refresh();
    check(traversals===count,'简体仍遍历');
    await binding.setScript('traditional');
    check(dictLoads()===1 && observes===2,'第二次切换重复下载');
    binding.disconnect();
  },{},{waitForFrames:true});
  assert.deepEqual(result,['ok']);
});
