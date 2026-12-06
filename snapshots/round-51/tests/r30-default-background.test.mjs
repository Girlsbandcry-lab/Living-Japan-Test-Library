import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRuntimeFetcher} from '../src/region-pack-runtime.js';
import {createBaselineEngine} from '../src/baseline.js';

const defaults = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const old = structuredClone(defaults);
old.wrappers = Object.fromEntries(['background','brief','standard','detailed','regionExtra'].map(id => [
  id, {label:id, top:'旧资料包的开头', bottom:'旧资料包的结尾'},
]));
const url = 'https://framework.test/';
const fetcher = createRuntimeFetcher({baseUrl:url,index:{},emptyRuntime:defaults,hasRuntime:true,
  resourceFetcher:async()=>Response.json(old)});

test('旧地区包的框架内置档全部更新，保留另行提供的地区外框', async()=>{
  const merged = await (await fetcher(new URL('data/runtime/runtime.json',url))).json();
  assert.deepEqual(merged.wrappers,{...old.wrappers,...defaults.wrappers});
  assert.equal(merged.wrappers.background.label,'背景（默认）');
  assert.match(merged.wrappers.background.top,/^下面是相关的时令、地点与周边环境资料，.*用不上的部分直接忽略。$/);
  assert.match(merged.wrappers.background.bottom,/^这些资料只是背景备查：.*也不要为了用上资料而拖慢剧情节奏或替人物决定行动。$/);
});

test('同一份真实输出先用默认外框，个人外框优先，移除个人设置即恢复', async()=>{
  const runtime=await (await fetcher(new URL('data/runtime/runtime.json',url))).json();
  const registration={categories:{test:{id:'test',name:'检测',layer:'IN',activationKeywords:['五月花展']}},regions:{},fragments:{
    test:{id:'test',categoryId:'test',title:'五月花展',body:'展览如期举行。',regionId:'@any'}
  }};
  const engine=createBaselineEngine(runtime,{materialLibrary:registration});
  const input=[{is_user:true,mes:'今天去了五月花展。'}];
  const read=settings=>engine.runEngine(input,settings,{requestType:'preview'}).prompt;
  const bare=read({});assert.ok(bare.includes('展览如期举行。'),bare);
  const personal={top:'我保存的开头',bottom:'我保存的结尾'};
  const saved=engine.normalizeSettings({wrappers:{background:personal}});
  assert.deepEqual(saved.wrappers.background,personal);
  assert.equal(read(JSON.parse(JSON.stringify(saved))),bare.replace(runtime.wrappers.background.top,personal.top).replace(runtime.wrappers.background.bottom,personal.bottom));
  assert.equal(read({}),bare);
});
