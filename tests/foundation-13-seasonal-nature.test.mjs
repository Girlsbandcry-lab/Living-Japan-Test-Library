import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createBaselineEngine} from '../src/baseline.js';

const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const parks = {
  '000A1': {id:'000A1', name:'河边步道', kind:'poi', prefectureCode:'14'},
  '000A2': {id:'000A2', name:'北边步道', kind:'poi', climateRegionId:'hokkaido-east'},
  '000A3': {id:'000A3', name:'河湾步道', kind:'poi', climateRegionId:'river-basin'},
};
runtime.canonicalPlaceContexts = {rows:parks, aliases:{}, adminNodes:{}};
const engine = createBaselineEngine(runtime);
const insects = 'tn.wildlife.insects', hydrangea = 'tn.plants.hydrangea';
const nature = id => /^tn\.(plants|wildlife)\./u.test(id);
const assistant = mes => ({role:'assistant',mes});
function scene({time='2026-07-25 13:00', weather='晴天', location='河边步道', chapter='', prose=''} = {}) {
  return assistant(`<time_loc>\n${chapter}Time：${time}\nLocation：${location}\nWeather：${weather}\n</time_loc>\n${prose}`);
}
function bareScene(prose,time='2026-07-25 13:00') {
  return assistant('Time：'+time+'\nWeather：晴天\n'+prose);
}
function run(messages, {place='000A1', settings={}, reader=engine}={}) {
  return reader.runEngine(messages, {masterEnabled:true,...settings},
    {requestType:'normal',directPlaceIds:place ? [place] : []});
}
function slices(result, category) {
  const prefix = 'builtin:'+category+':';
  return result.diagnostics.materialPipeline.selected.filter(row=>row.id.startsWith(prefix)).map(row=>row.id.slice(prefix.length)).sort();
}
function natureHits(result) {
  return result.diagnostics.materialPipeline.keywordMatches.filter(hit=>nature(hit.categoryId));
}

test('26 类植物与 6 类生物都有独立有效词，普通单字不构成关键词', () => {
  const categories = Object.values(engine.data.materialLibrary.categories).filter(row=>nature(row.id));
  assert.equal(categories.filter(row=>row.parentId==='tn.plants').length,26);
  assert.equal(categories.filter(row=>row.parentId==='tn.wildlife').length,6);
  for(const row of categories) {
    assert.ok(row.activationKeywords?.length,row.id);
    assert.ok(row.activationKeywords.every(word=>[...word.trim()].length>=2),row.id);
  }
  const list = categories.map(row=>row.activationKeywords[0]).join('、');
  const all = natureHits(run([scene({weather:'晴天，'+list})]));
  assert.deepEqual(new Set(all.map(hit=>hit.categoryId)),new Set(categories.map(row=>row.id)));
  const ordinary = run([scene({prose:'她写下花、草、树、木、虫、鱼、鸟，又合上字帖。'})]);
  assert.deepEqual(natureHits(ordinary),[]);
  assert.deepEqual(slices(ordinary,insects),[]);
});

test('同字的动植物与日常物件分别读取，同楼较早的真词仍然生效', () => {
  const ids = prose => natureHits(run([bareScene(prose)])).map(hit=>hit.categoryId).sort();
  assert.deepEqual(ids('他通知了她，抽屉里有一把梅花扳手和一个蝴蝶结。'),[]);
  assert.deepEqual(ids('林边走过一群梅花鹿。'),['tn.wildlife.mammals']);
  assert.deepEqual(ids('先看梅花，再去林边看梅花鹿。'),['tn.plants.ume','tn.wildlife.mammals']);
  assert.deepEqual(ids('池畔的燕子花旁传来杜鹃鸟的叫声。'),['tn.plants.iris','tn.wildlife.birds']);
  assert.deepEqual(ids('花圃里种了粉蝶花。'),['tn.plants.garden-flowers']);
});

test('城市日常按最近有效栏选风物，全无标签才回退可见正文，明确比喻不激活昆虫', () => {
  for(const message of [scene({weather:'晴天，远处传来蝉鸣'}), bareScene('蝉鸣从窗外透进来。')]) {
    const result = run([message]);
    assert.deepEqual(slices(result,insects),['08']);
    const row = result.diagnostics.materialPipeline.selected.find(item=>item.id==='builtin:'+insects+':08');
    assert.ok(row.keyword && !row.attached && !row.regional);
    assert.ok(result.prompt.includes(engine.data.materialLibrary.fragments[row.id].body));
  }
  const bounded = run([scene({weather:'晴天，蝉鸣'}),bareScene('听见蝉鸣。'),scene({prose:'窗外传来蝉鸣。'})]);
  assert.deepEqual(natureHits(bounded),[]);
  for (const time of ['2026-01-25 13:00','2026-07-25 13:00']) {
    assert.deepEqual(natureHits(run([bareScene('她的耳鸣仿佛夏天的蝉鸣。',time)])),[]);
  }
  const actual = natureHits(run([bareScene('风声宛如远处的蝉鸣但窗边真的有紫阳花，摄影师拍下花坛。')]));
  assert.ok(actual.some(hit=>hit.categoryId===hydrangea));
  assert.ok(!actual.some(hit=>hit.categoryId===insects));
});

test('同一小类里可同时提及两种生物，按旬期、昼夜和天气选各自正文', () => {
  for(const prose of ['溪边有流萤，岸上传来蝉鸣。','岸上传来蝉鸣，溪边有流萤。']) {
    const both = run([scene({time:'2026-06-25 19:00', weather:'晴天，'+prose})]);
    assert.deepEqual(slices(both,insects),['02','06']);
  }
  for(const [time,weather,expected] of [
    ['2026-06-25 12:00','晴天',[]], ['2026-06-25 21:00','小雨',[]],
    ['2026-07-10 21:00','晴天',['02']], ['2026-07-11 21:00','晴天',[]],
  ]) assert.deepEqual(slices(run([scene({time,weather:weather+'，水面有流萤。'})]),insects),expected,time+' '+weather);
});

test('植物别称使用现有气候归属和天气分支，别的地区和无定位聊天不借用首都圈素材', () => {
  const text = scene({time:'2026-06-25 13:00',weather:'小雨，紫阳花上有水珠'});
  const local = run([text]);
  assert.deepEqual(slices(local,hydrangea),['03']);
  assert.equal(local.diagnostics.materialPipeline.contexts[0].climateRegionId,'metro');
  const childRegion = engine.withUserData({materialLibrary:{regions:{
    'river-basin':{id:'river-basin',name:'河湾气候区',parentId:'metro'},
  }}});
  const inherited = run([text],{place:'000A3',reader:childRegion});
  assert.deepEqual(slices(inherited,hydrangea),['03']);
  for(const place of ['000A2',null]) {
    const result = run([text],{place});
    assert.deepEqual(slices(result,hydrangea),[],String(place));
  }
  assert.deepEqual(slices(run([text],{settings:{layers:{TN:false}}}),hydrangea),[]);
});

test('可见正文的自然词补读继续排除题记、原生工具楼和自定义隐藏标签', () => {
  const text = scene({chapter:'Title：蝉鸣\nEpigraph：像夏日的蝉鸣。\n', location:'蝉鸣桥',
    prose:'<notes>蝉鸣</notes>她抬起头。'});
  const messages = [text,{role:'tool',content:'蝉鸣'},assistant('<tool_call>蝉鸣</tool_call>')];
  const excluded = [...engine.normalizeSettings({}).channelTags.TN.excluded,'notes'];
  const result = run(messages,{settings:{channelTags:{TN:{excluded}}}});
  assert.ok(!natureHits(result).some(hit=>hit.categoryId===insects));
  assert.deepEqual(slices(result,insects),[]);
  const restricted = run([scene({prose:'<only_scene>她坐在长椅上。</only_scene>窗外传来蝉鸣。'})],
    {settings:{channelTags:{TN:{priority:['only_scene']}}}});
  assert.ok(!natureHits(restricted).some(hit=>hit.categoryId===insects));
});

test('玩家改过的独立有效词保持生效，也可清除内置词', () => {
  const cat = engine.data.materialLibrary.categories[insects];
  const custom = engine.withUserData({materialLibrary:{categories:{[insects]:{...cat,activationKeywords:['纸灯暗号']}}}});
  const text = scene({weather:'晴天，纸灯暗号'});
  assert.ok(slices(run([text],{reader:custom,place:null}),insects).includes('08'));
  assert.deepEqual(slices(run([scene({weather:'晴天，蝉鸣'})],{reader:custom}),insects),[]);
});

test('新旧时地栏与章节标题同时存在时，只读天气里的风物，排除标题、站名和栏外正文', () => {
  const old = scene({weather:'晴天，树梢蝉鸣',chapter:'Epigraph：她曾说，Weather：流萤。\n',prose:'<span title="流萤">流萤。</span>'}).mes.replaceAll('time_loc','time_format');
  const mixed = '<title>河畔的流萤</title>'+scene({weather:'晴天，树梢蝉鸣',location:'流萤桥',prose:'流萤。'}).mes+
    '<time_format>Location：流萤桥</time_format>';
  for (const text of [old,mixed]) {
    const result = run([assistant(text)]);
    assert.deepEqual(natureHits(result).find(h=>h.categoryId===insects)?.natureKeywords,['蝉鸣']);
    assert.deepEqual(slices(result,insects),['08']);
  }
});

test('共享词库只有标题时先读取符合气候与季节的正文，再选出写到该物种的段落', () => {
  const ids = ['@F00000001','@F00000002','@F00000003'];
  const bodies = ['树梢的蝉鸣渐响。','枝叶间有红蜻蜓。','枝上有冬蝉。'];
  const fragments = Object.fromEntries(ids.map((id,i)=>[id,{id, title:'河岸的昆虫', categoryId:insects,
    regionId:'metro', conditions:{months:[i===2 ? 1 : 7]}, sharedBodyRef:{hasText:true,hash:id}}]));
  const reader = sharedMaterialBodies=>createBaselineEngine({...runtime,sharedMaterialBodies},{materialLibrary:{fragments}});
  const msgs=[scene({weather:'晴天，树梢蝉鸣。'})], options={directPlaceIds:['000A1'],requestType:'normal'};
  const cold=reader({}), packages=ids.map(id=>cold.data.packages.find(p=>p.materialFragmentId===id).id);
  const plan=cold.runEngine(msgs,{}, {...options,planBodies:true});
  assert.deepEqual(plan.packageIds.filter(id=>packages.includes(id)),packages.slice(0,2));
  const calendar=cold.runEngine(msgs,{}, {...options,planBodies:true,calendarPlan:true});
  assert.deepEqual(calendar.phaseBodyIds.filter(id=>packages.includes(id)),packages.slice(0,2));
  const hot=reader(Object.fromEntries(ids.map((id,i)=>[id,bodies[i]]))).runEngine(msgs,{},options);
  assert.deepEqual(hot.packageIds.filter(id=>packages.includes(id)),[packages[0]]);
  assert.ok(hot.prompt.includes(bodies[0]));
});
