import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  companionWorldbookName, companionWorldbookTitle, downloadCompanionWorldbook, ensureCompanionGlobalWorldbookMounted,
  injectCompanionEntriesIntoBoundCharacterBook, inspectCastEnvironmentReadiness, patchCurrentWorldbookWithCastLocator,
} from '../src/companion-worldbook.js';
import { bookTimeLocState, isManagedTimeRule, stageTimeRule } from '../src/companion-time-loc.js';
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
  assert.equal((await h.inject({})).timeLoc.mode, 'modern');
  assert.equal((await h.inject({timeLocMode:'stage'})).timeLoc.mode, 'stage');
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
  assert.equal(result.timeLoc.mode, 'stage');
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
  assert.equal(r.timeLocTargets.global.mode, 'modern');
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

test('舞台和关闭从实际六条下载原件生成副本，两条题词素材及两个独立宏原样保留', async () => {
  for (const mode of ['stage','off']) {
    let output;
    const link = {remove(){},click(){output = fetch(this.href).then(r => r.json());}};
    const doc={createElement:()=>link,body:{append(){}}};
    await downloadCompanionWorldbook(doc,{timeLocMode:mode,fetcher:async()=>new Response(JSON.stringify(original))});
    const downloaded=await output;
    assert.equal(bookTimeLocState(downloaded).mode,mode);
    assert.deepEqual(active(downloaded).map(e=>e.content),mode === 'stage' ? [stageTimeRule] : []);
    for (const uid of [1,3,4,5]) assert.deepEqual(downloaded.entries[uid],original.entries[uid]);
    for (const uid of [0,2]) assert.equal(downloaded.entries[uid].content,original.entries[uid].content);
  }
});
