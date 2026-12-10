import test from 'node:test';
import assert from 'node:assert/strict';
import {semanticWorldScope, setSemanticWorldChoice, readSemanticWorldSetting} from '../src/semantic-world-setting.js';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

test('核心总纲只引用当前作品组合的一条，跟随书中修改，取消和空选择不读取任何书', async () => {
  const a = {authorId:'甲', workId:'学院'}, b = {authorId:'乙', workId:'学院'};
  const board = {mapId:'japan', works:[a,b]}, data = {};
  const book = {entries:{'2':{uid:2, comment:'总纲', content:'启用灯塔'}, '3':{uid:3,content:'另一条不应发出'}}};
  const loads = [], ctx = {loadWorldInfo:async name => {loads.push(name); return book;}};
  const scope = semanticWorldScope(board, ctx);
  assert.equal(await readSemanticWorldSetting(data, board, ctx), '');
  setSemanticWorldChoice(data, scope, {bookName:'舞台',uid:2,title:'初稿',content:'不要复制进配置'});
  assert.doesNotMatch(JSON.stringify(data), /不要复制/);
  assert.equal(await readSemanticWorldSetting(data, {works:[b]}, ctx), '');
  assert.equal(await readSemanticWorldSetting(data, {...board, works:[b,a]}, ctx), '总纲\n启用灯塔');
  book.entries['2'].content = '天空港开港';
  assert.equal(await readSemanticWorldSetting(data, board, ctx), '总纲\n天空港开港');
  book.entries['2'].content = '{{livingjapan}}';
  assert.equal(await readSemanticWorldSetting(data, board, ctx), '');
  delete book.entries['2'];
  assert.equal(await readSemanticWorldSetting(data, board, ctx), '');
  setSemanticWorldChoice(data, scope, null);
  assert.equal(await readSemanticWorldSetting(data, board, ctx), '');
  assert.deepEqual(loads, ['舞台','舞台','舞台','舞台']);
  const card = {characterId:0, characters:[{world:'五月'},{world:'六月'}]};
  assert.notEqual(semanticWorldScope({},card),semanticWorldScope({}, {...card,characterId:1}));
  assert.equal(semanticWorldScope({},card),semanticWorldScope({works:[{bundled:true,...a}]},card));
});

test('裸卡、群聊与无角色上下文分开；一组内轮换发言仍用同一条，删书后直接放行', async () => {
  const characters = [{avatar:'a.png'}, {avatar:'b.png'}], card = {characters,characterId:0};
  const group = {...card,groupId:'群一'}, data = {};
  assert.notEqual(semanticWorldScope({},card),semanticWorldScope({}, {...card,characterId:1}));
  assert.equal(semanticWorldScope({},{}), '');
  assert.equal(semanticWorldScope({},group),semanticWorldScope({}, {...group,characterId:1}));
  assert.notEqual(semanticWorldScope({},group),semanticWorldScope({}, {...group,groupId:'群二'}));
  assert.notEqual(semanticWorldScope({},group),semanticWorldScope({}, card));
  setSemanticWorldChoice(data,semanticWorldScope({},group), {bookName:'设定',uid:0,title:'总纲'});
  assert.equal(await readSemanticWorldSetting(data,{}, {...group,loadWorldInfo(){throw Error('书已删除');}}),'');
  let reads = 0;
  assert.equal(await readSemanticWorldSetting(data,{}, {...card,loadWorldInfo(){reads++;}}),'');
  assert.equal(reads, 0);
});

test('三端总纲选择器单选、换书、取消与清空，并可选择同题不同 UID 的条目', systemBrowser, async t => {
  const result = await runLayoutCheck(t, ['desktop','portrait','mobile'],
    "import {pickSemanticWorldSetting} from '/ui/semantic-world-setting-choice.js';", async () => {
      frameElement.height=680;
      const books = {甲:{entries:{0:{uid:0,comment:'总纲',content:'甲总纲'}}},
        乙:{entries:{1:{uid:1,comment:'总纲',content:'条目一'},2:{uid:2,comment:'总纲',content:'条目二'}}}};
      const ctx = {characterId:0,characters:[{world:'甲'}],getWorldInfoNames:()=>Object.keys(books),loadWorldInfo:async name=>books[name]};
      const find = q => document.querySelector('dialog.lj-world-setting-dialog '+q);
      const change = () => new Event('change',{bubbles:true});
      const check = (yes, name) => { if (!yes) throw Error(name); };
      const select = (q, value) => {find(q).value=value;find(q).dispatchEvent(change());};
      const next = () => new Promise(r=>setTimeout(r,15));
      const picked = pickSemanticWorldSetting(document,ctx,null);await next();
      check(find('[data-book]').value==='甲','默认当前卡主书');
      select('[data-book]','乙');await next();
      select('[data-entry]','乙::2');
      check(!find('[data-entry]').multiple && !find('[data-save]').disabled, '只选一条');
      for (const theme of ['day','night']) {
        document.body.dataset.theme = theme;
        const dialog=document.querySelector('dialog.lj-world-setting-dialog');
        check(dialog.scrollWidth<=dialog.clientWidth+1, '弹窗横向溢出');
      }
      find('[data-save]').click();
      const saved = await picked;check(saved.bookName==='乙' && saved.uid===2,'保留 UID');
      const cancelled=pickSemanticWorldSetting(document,ctx,saved);await next();
      check(find('[data-entry]').value==='乙::2','再次打开恢复选择');
      find('[data-close]').click();check(await cancelled===undefined,'取消不动原值');
      const cleared=pickSemanticWorldSetting(document,ctx,saved);
      find('[data-none]').click();check(await cleared===null,'取消附带');
    }, {'/fixture/semantic-world-setting.json':{}});
  assert.deepEqual(result,['ok','ok','ok']);
});
