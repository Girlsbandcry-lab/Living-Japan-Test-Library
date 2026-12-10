import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  cleanInjectedEntriesFromBoundCharacterBook, companionWorldbookName, companionWorldbookTitle, downloadCompanionWorldbook, ensureCompanionGlobalWorldbookMounted,
  injectCompanionEntriesIntoBoundCharacterBook, inspectCastEnvironmentReadiness, patchCurrentWorldbookWithCastLocator,
} from '../src/companion-worldbook.js';
import { bookTimeLocState, isManagedTimeRule, stageTimeRule, timeLocTemplates } from '../src/companion-time-loc.js';
import { saveAnchorsToCharacterPrimaryWorldbook } from '../src/cast-anchor-worldbook.js';
import { livingJapanMacroKind } from '../src/sub-api-worldbook-sources.js';

const original = JSON.parse(await readFile(new URL('../data/' + companionWorldbookName, import.meta.url), 'utf8'));
const copy = structuredClone;
function host(initial, bound = '角色测试本') {
  const books = new Map(Object.entries(copy(initial)));
  const ctx = {
    characterId: 0, characters: [{ avatar:'test.png', data:{extensions:{world:bound}} }],
    extensionSettings:{world_info:{globalSelect:[]}}, getWorldInfoNames:() => [...books.keys()],
    loadWorldInfo:async name => copy(books.get(name)), saveWorldInfo:async (name, book) => books.set(name, copy(book)),
  };
  return {ctx, books, inject:opts => injectCompanionEntriesIntoBoundCharacterBook(ctx, {doc:null, ...opts}),
    patch:opts => patchCurrentWorldbookWithCastLocator(ctx, {doc:null, bookName:bound, ...opts}),
    inspect:() => inspectCastEnvironmentReadiness(ctx,{doc:null}),
    mount:opts => ensureCompanionGlobalWorldbookMounted(ctx,{doc:null, fetcher:async()=>new Response(JSON.stringify(original)), ...opts})};
}
const active = book => Object.values(book.entries).filter(row => isManagedTimeRule(row) && !row.disable);

test('角色书的现代、舞台与关闭原位切换，两个独立宏仍启用，关闭后修复与检测均沿用', async () => {
  const h = host({'角色测试本':{entries:{}}});
  assert.equal((await h.inject({})).timeLoc.mode, 'modern_minimal');
  assert.equal((await h.inject({timeLocMode:'stage'})).timeLoc.mode, 'stage_minimal');
  const stage = h.books.get('角色测试本');
  assert.equal(active(stage).length, 1);
  assert.equal(active(stage)[0].content, stageTimeRule);
  assert.match(stageTimeRule, /Time：.*\nLocation：.*\nWeather：/);
  assert.match(stageTimeRule, /Next Location/);
  assert.doesNotMatch(stageTimeRule, /公历|日本|市区町村|车站|星期|24小时|严禁古风/);
  assert.equal((await h.patch({timeLocMode:'off'})).timeLoc.mode, 'off');
  const before = copy(h.books.get('角色测试本'));
  await h.inject({});
  assert.deepEqual(h.books.get('角色测试本'), before);
  assert.deepEqual(Object.values(before.entries).filter(e=>!e.disable).map(livingJapanMacroKind).sort(), ['locator','macro']);
  const readiness = await h.inspect();
  assert.equal(readiness.hasTimeLoc, false);
  assert.equal(readiness.timeLocTemplateOff, true);
  assert.equal(readiness.companionReady, true);
  assert.equal(readiness.timeLocTargets.bound.mode, 'off');
});

test('改写过的正式条目只切开关，普通作者条目与独立自写时间栏逐字逐字段保留', async () => {
  const edited = {...copy(original.entries[0]), content:'作者对正式时间栏的改写。春历的日期沿用上轮。', order:237};
  const note = {uid:10,comment:'作者资料',content:'每轮必须输出 <time_loc>；Location：旧城。这是当年记录。',constant:true, disable:false};
  const custom = {uid:11,comment:'我的时间地点栏',content:'<time_loc>自己的栏位</time_loc>',constant:true, disable:false};
  const h = host({'角色测试本':{entries:{0:edited, 10:note, 11:custom}}});
  assert.equal((await h.inject({})).timeLoc.mode, 'custom');
  assert.deepEqual(h.books.get('角色测试本').entries[0], edited);
  const result = await h.patch({timeLocMode:'stage'});
  assert.equal(result.timeLoc.mode, 'stage_minimal');
  assert.equal(result.timeLocConflict, true);
  assert.deepEqual(h.books.get('角色测试本').entries[0], {...edited, disable:true});
  assert.deepEqual(active(h.books.get('角色测试本')).map(row=>row.content),[stageTimeRule]);
  await h.patch({timeLocMode:'off'});
  const end = h.books.get('角色测试本');
  assert.equal(active(end).length, 0);
  assert.deepEqual(end.entries[0], {...edited,disable:true});
  assert.deepEqual(end.entries[10],note);
  assert.deepEqual(end.entries[11],custom);
  assert.equal(bookTimeLocState({entries:{10:note}}).mode,'absent');
});

test('全局旧 B 与角色书分别生效，近似书名和正文引用宏不能拿去挂全局', async () => {
  const oldB = copy(original);
  oldB.entries[0].disable = true;
  oldB.entries[2].disable = false;
  const h = host({'角色测试本':{entries:{}},[companionWorldbookTitle]:oldB});
  await h.mount({});
  assert.equal(active(h.books.get(companionWorldbookTitle))[0].uid, 2);
  await h.inject({timeLocMode:'stage'});
  await h.patch({timeLocMode:'off'});
  const r = await h.inspect();
  assert.equal(r.timeLocTargets.bound.mode, 'off');
  assert.equal(r.timeLocTargets.global.mode, 'modern_epigraph');
  assert.equal(r.hasTimeLoc,true);
  const privateBook = {entries:{0:{comment:'传记',content:'作者曾用 {{livingjapan}} 写作',constant:false,disable:true}}};
  const before = copy(privateBook);
  const other = host({'Living Japan 作者资料':privateBook, '角色测试本':{entries:{}}});
  assert.equal((await other.inspect()).timeLocTargets.global.exists, false);
  const {bookName} = await other.mount({timeLocMode:'off'});
  assert.equal(bookName,companionWorldbookTitle);
  assert.deepEqual(other.books.get('Living Japan 作者资料'), before);
  assert.equal(active(other.books.get(bookName)).length, 0);
  await assert.rejects(other.inject({bookName:'已切换的另一本书',timeLocMode:'stage'}),/角色书已更换/);
});

test('四套和关闭均从原件生成副本，旧版 A/B 替换为单个自家条目，两个池和两种宏原样保留', async () => {
  for (const mode of [...Object.keys(timeLocTemplates), 'off']) {
    let output;
    const link = {remove(){},click(){output = fetch(this.href).then(r => r.json());}};
    const doc={createElement:()=>link,body:{append(){}}};
    await downloadCompanionWorldbook(doc,{timeLocMode:mode,fetcher:async()=>new Response(JSON.stringify(original))});
    const downloaded=await output;
    assert.equal(bookTimeLocState(downloaded).mode,mode);
    const rules = Object.values(downloaded.entries).filter(isManagedTimeRule);
    assert.equal(rules.length,1);
    assert.equal(rules[0].content,timeLocTemplates[mode === 'off' ? 'modern_minimal' : mode].content);
    assert.equal(rules[0].disable,mode === 'off');
    for (const uid of [1,3,4,5]) assert.deepEqual(downloaded.entries[uid],original.entries[uid]);
  }
});

test('四套模板任意互换沿用同一 UID，关闭后也能清理，作者手改稿和普通条目保留', async () => {
  const modes = Object.keys(timeLocTemplates);
  const savedNote = {uid:9,comment:'旅人手记',content:'记录出行遇到的小雪。'};
  for (const from of modes) for (const to of modes) {
    const h = host({'角色测试本':{entries:{9:copy(savedNote)}}});
    await h.inject({timeLocMode:from});
    const firstUid = active(h.books.get('角色测试本'))[0].uid;
    const book = h.books.get('角色测试本');
    const extraRule = {...active(book)[0],uid:22,disable:true};
    book.entries[22] = extraRule;
    const edited = {...extraRule,uid:23,content:'玩家手改时间栏正文'};
    book.entries[23] = edited;
    await h.patch({timeLocMode:to});
    const changed = h.books.get('角色测试本');
    assert.deepEqual(active(changed).map(e=>[e.uid,e.livingJapanOwned,e.content]),
      [[firstUid,to,timeLocTemplates[to].content]]);
    assert.equal(changed.entries[22],undefined);
    assert.deepEqual(changed.entries[23],edited);
    await h.patch({timeLocMode:'off'});
    await assert.rejects(cleanInjectedEntriesFromBoundCharacterBook(h.ctx,{bookName:'已换书',doc:null}),/角色书已更换/);
    await cleanInjectedEntriesFromBoundCharacterBook(h.ctx,{bookName:'角色测试本',doc:null});
    assert.deepEqual(h.books.get('角色测试本').entries,{9:savedNote,23:edited});
  }
});

test('新增全局书默认新极简，改名副本仍能识别，角色书自行复制素材池不会被认作配套书', async () => {
  const h = host({'角色测试本':{entries:{}}});
  await h.mount({});
  const generated = h.books.get(companionWorldbookTitle);
  assert.equal(bookTimeLocState(generated).mode,'modern_minimal');
  assert.deepEqual(active(generated).map(e=>e.content),[timeLocTemplates.modern_minimal.content]);
  assert.equal(Object.values(generated.entries).filter(isManagedTimeRule).length,1);

  const renamed = '我改名的配套书';
  const other = host({[renamed]:generated},renamed);
  const anchors = await saveAnchorsToCharacterPrimaryWorldbook({context:other.ctx,doc:null,characterAnchors:[{name:'小森',home:{path:'广场'}}]});
  assert.equal(anchors.createdNewBook,true);
  assert.deepEqual(other.books.get(renamed),generated);
  other.ctx.extensionSettings.world_info.globalSelect.push(renamed);
  assert.equal((await other.mount({timeLocMode:'stage_epigraph'})).bookName,renamed);
  assert.equal(bookTimeLocState(other.books.get(renamed)).mode,'stage_epigraph');

  const personal = host({'角色测试本':{entries:{}}});
  await personal.inject({timeLocMode:'modern_epigraph'});
  personal.books.get('角色测试本').entries[12] = {...copy(original.entries[3]),uid:12};
  personal.ctx.extensionSettings.world_info.globalSelect.push('角色测试本');
  assert.equal((await personal.mount({})).bookName,companionWorldbookTitle);
});

test('清理同时识别改过标题与丢掉标记的自家模板；空书、读取失败及读书间换卡能分清', async () => {
  const h = host({'角色测试本':{entries:{}}});
  const clean = () => cleanInjectedEntriesFromBoundCharacterBook(h.ctx,{bookName:'角色测试本',doc:null});
  assert.equal((await clean()).removedCount,0);
  await h.inject({timeLocMode:'stage_epigraph'});
  const book = h.books.get('角色测试本');
  const owned = active(book)[0];
  book.entries[17] = {...owned,uid:17,disable:true};
  delete book.entries[17].livingJapanOwned;
  owned.comment = '我给模板起的简称';
  assert.equal((await clean()).removedCount,4);
  assert.deepEqual(h.books.get('角色测试本').entries,{});
  h.ctx.loadWorldInfo = async () => {throw new Error('断线');};
  await assert.rejects(clean(),/未能完整读取/);
  const before = copy(book);
  h.ctx.loadWorldInfo = async () => {
    h.ctx.characters[0].data.extensions.world = '另一角色书';
    return book;
  };
  await assert.rejects(clean(),/角色书已更换/);
  assert.deepEqual(book,before);
});

test('用默认文件名回导并绑定新配套书，换型后清理只移除生成的模板', async () => {
  let download;
  const doc = {body:{append(){}},createElement:() => ({remove(){},click(){download=fetch(this.href).then(r=>r.json());}})};
  await downloadCompanionWorldbook(doc,{timeLocMode:'stage_epigraph',fetcher:async()=>new Response(JSON.stringify(original))});
  const h = host({[companionWorldbookTitle]:await download},companionWorldbookTitle);
  await h.inject({timeLocMode:'modern_epigraph'});
  assert.equal(bookTimeLocState(h.books.get(companionWorldbookTitle)).mode,'modern_epigraph');
  const clean = await cleanInjectedEntriesFromBoundCharacterBook(h.ctx,{bookName:companionWorldbookTitle,doc:null});
  assert.equal(clean.removedCount,1);
  const remaining = h.books.get(companionWorldbookTitle).entries;
  assert.deepEqual(Object.keys(remaining),['1','3','4','5']);
  for (const uid of [1,3,4,5]) assert.deepEqual(remaining[uid],original.entries[uid]);
});

test('旧配套书改名后直接清理保留原六条，再选新模板仍只清除新增条目', async () => {
  const name='随手改名的旧配套书';
  const h=host({[name]:original},name);
  const clean=()=>cleanInjectedEntriesFromBoundCharacterBook(h.ctx,{bookName:name,doc:null});
  assert.equal((await clean()).removedCount,0);
  assert.deepEqual(h.books.get(name),original);
  await h.patch({timeLocMode:'stage_epigraph'});
  assert.deepEqual(active(h.books.get(name)).map(e=>e.livingJapanOwned),['stage_epigraph']);
  assert.equal((await clean()).removedCount,1);
  const remaining=h.books.get(name).entries;
  assert.deepEqual(remaining,{...original.entries,0:{...original.entries[0],disable:true}});
});
