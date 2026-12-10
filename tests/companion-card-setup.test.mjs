import test from 'node:test';
import assert from 'node:assert/strict';
import {
  companionSetupKey, companionWorldbookTitle, inspectCompanionSetup, injectCompanionEntriesIntoBoundCharacterBook,
  inspectCastEnvironmentReadiness, unselectLegacyCompanionBooks,
} from '../src/companion-worldbook.js';

const card = (avatar, world = '') => ({avatar, name:avatar.split('.')[0], data:{extensions:{world}}});
const macro = {uid:1, content:'{{livingjapan}}', constant:true};
const book = (...rows) => ({entries:Object.fromEntries(rows.map(row => [row.uid,{...row}]))});
const clone = structuredClone;
function host(names = {}) {
  const books = new Map(Object.entries(clone(names)));
  const writes = [], bindings = [];
  const ctx = {
    characterId:0, characters:[card('A.png','书甲'),card('B.png','书乙'),card('C.png','书丙')],
    groups:[{id:'G', members:['A.png','B.png','C.png'], disabled_members:['C.png']}],
    extensionSettings:{world_info:{globalSelect:[]}}, chatMetadata:{}, powerUserSettings:{},
    getWorldInfoNames:() => [...books.keys()], loadWorldInfo:async name => clone(books.get(name)),
    saveWorldInfo:async (name,data) => { writes.push(name); books.set(name,clone(data)); },
    async writeExtensionFieldBulk(avatars,key,value) {
      bindings.push(avatars);
      for (const avatar of avatars) ctx.characters.find(row=>row.avatar===avatar).data.extensions[key]=value;
      return {updated:avatars, skipped:[], failed:[]};
    },
  };
  return {ctx, books, writes, bindings,
    inspect:() => inspectCompanionSetup(()=>ctx,{doc:null}),
    inject:(options) => injectCompanionEntriesIntoBoundCharacterBook(()=>ctx,{doc:null,...options})};
}

test('启用或停用的手写纯宏都原位复用；多余纯宏停用，正文引用保留', async () => {
  for (const disable of [false,true]) {
    const pure = {...macro, comment:'我的宏', position:4, order:99, ignoreBudget:false, disable, constant:!disable};
    const reference = {uid:5, comment:'写作规则', content:'这里提到 {{livingjapan}}，接着写故事。', disable:false};
    const rows = disable ? [pure,reference] : [pure,{...pure,uid:2},reference];
    const h = host({'书甲':book(...rows)});
    assert.equal((await h.inject({timeLocMode:'modern_minimal'})).addedMacro,false);
    const {entries} = h.books.get('书甲');
    assert.deepEqual(entries[1],{...pure,position:0,order:1,ignoreBudget:true,disable:false,constant:true});
    assert.deepEqual(entries[5],reference);
    if (!disable) assert.deepEqual(entries[2],{...pure,uid:2,disable:true});
  }
});

test('带作者正文的启用宏优先于纯宏，同书其他作者稿不动，回读核对选中条目', async () => {
  const pure = {...macro,disable:false};
  const author = {uid:2, comment:'【固定】Living Japan 宏展开位置',content:'作者开头\n{{livingjapan}}\n作者结尾',
    constant:false,disable:false,position:4,order:21};
  const other = {...author,uid:3,content:'另一份作者稿 {{livingjapan}}',position:0,order:1,ignoreBudget:true,constant:true};
  const h = host({'书甲':book(pure,author,other)});
  await h.inject({timeLocMode:'modern_minimal'});
  const {entries} = h.books.get('书甲');
  assert.deepEqual(entries[1],{...pure,disable:true});
  assert.deepEqual(entries[2],{...author,position:0,order:1,ignoreBudget:true,constant:true});
  assert.deepEqual(entries[3],other);
  const save = h.ctx.saveWorldInfo;
  h.ctx.saveWorldInfo = (name,data) => { data.entries[2].position=4; return save(name,data); };
  await assert.rejects(h.inject({timeLocMode:'modern_minimal'}),/回读/);
});

test('单卡提示只看主书，群聊提示看群书和在场成员，发言人切换不改变群提示身份', async () => {
  const h=host({'书甲':book({...macro,disable:true}), '书乙':book(macro), '书丙':book(macro), '群书':book(macro), [companionWorldbookTitle]:book(macro)});
  h.ctx.extensionSettings.world_info.globalSelect=[companionWorldbookTitle];
  h.ctx.chatMetadata.world_info='群书';
  h.ctx.powerUserSettings.persona_description_lorebook='书乙';
  const single=await h.inspect();
  assert.equal(single.ready,false); assert.equal(single.cardId,0); assert.equal(single.bookName,'书甲');
  assert.deepEqual(single.legacyGlobalBooks,[companionWorldbookTitle]);
  assert.equal((await inspectCastEnvironmentReadiness(h.ctx,{doc:null})).characterBookMacroReady,false);
  h.ctx.characterId=1;
  assert.equal((await h.inspect()).ready,true);
  h.ctx.groupId='G';
  h.ctx.characterId=undefined;
  const group=await h.inspect();
  assert.equal(group.ready,true); assert.equal(group.cardId,null);
  assert.deepEqual(group.members.map(m=>[m.cardId,m.bookName]),[[0,'书甲'],[1,'书乙']]);
  h.ctx.characterId=0;
  assert.equal(companionSetupKey(h.ctx),group.key);
  h.ctx.chatMetadata={};
  assert.equal((await h.inspect()).ready,true); // 书乙是另一人在场成员的主书。
  assert.equal((await inspectCastEnvironmentReadiness(h.ctx,{doc:null})).characterBookMacroReady,true);
  h.ctx.groups[0].disabled_members=['B.png','C.png'];
  assert.equal((await h.inspect()).ready,false);
  h.ctx.chatMetadata.world_info='群书';
  assert.equal((await h.inspect()).ready,true);
  h.ctx.groupId=undefined;h.ctx.characterId=undefined;
  assert.equal((await h.inspect()).key,'');
});

test('裸卡只能选已有书；绑定成功只补一次三条，正式背景宏恢复角色定义前排序与预算', async () => {
  const h=host({'作者书':book({uid:3,comment:'作者笔记',content:'手工条目'})});
  h.ctx.characters[0]=card('A.png');
  const before=await h.inspect();
  assert.deepEqual(before.books,['作者书']); assert.equal(before.bookName,'');
  await assert.rejects(h.inject({cardId:0,bindBookName:'不存在'}),/已有的世界书/);
  assert.deepEqual(h.bindings,[]);assert.deepEqual(h.writes,[]);
  await h.inject({targetKey:before.key,cardId:0,groupId:'',bindBookName:'作者书',timeLocMode:'stage_epigraph'});
  assert.deepEqual(h.bindings,[['A.png']]); assert.deepEqual(h.writes,['作者书']);
  const written=h.books.get('作者书').entries;
  const row = Object.values(written).find(e=>e.livingJapanOwned==='macro');
  assert.deepEqual([row.position,row.order,row.ignoreBudget,row.constant,row.disable],[0,1,true,true,false]);
  const locator = Object.values(written).find(e=>e.livingJapanOwned==='locator');
  assert.deepEqual([locator.content,locator.depth],['{{ljworldcast}}',4]);
  assert.equal(Object.values(written).filter(e=>e.livingJapanOwned==='stage_epigraph').length,1);
  Object.assign(row,{position:4,order:99,ignoreBudget:false});
  await h.inject({bookName:'作者书',timeLocMode:'modern_minimal'});
  const fixed=h.books.get('作者书').entries[row.uid];
  assert.deepEqual([fixed.position,fixed.order,fixed.ignoreBudget],[0,1,true]);
  assert.equal(Object.keys(h.books.get('作者书').entries).length,4);
  assert.equal(h.books.get('作者书').entries[3].content,'手工条目');
});

test('群内无发言人可明确选择目标成员；切群、被停用及读书期间切到共用同一本书的卡均停止写入',async()=>{
  const h=host({'书甲':book(),'书乙':book()});
  h.ctx.groupId='G';h.ctx.characterId=undefined;
  await h.inject({cardId:1,groupId:'G',targetKey:companionSetupKey(h.ctx),bookName:'书乙',timeLocMode:'modern_epigraph'});
  assert.deepEqual(h.writes,['书乙']);
  await assert.rejects(h.inject({cardId:2,groupId:'G'}),/角色或群聊已更换/);
  await assert.rejects(h.inject({cardId:1,groupId:'另一群'}),/角色或群聊已更换/);
  h.ctx.groupId=undefined;h.ctx.characterId=0;h.ctx.characters[1].data.extensions.world='书甲';
  const load=h.ctx.loadWorldInfo;
  h.ctx.loadWorldInfo=async name => {h.ctx.characterId=1;return load(name);};
  await assert.rejects(h.inject({cardId:0,bookName:'书甲'}),/角色或群聊已更换/);
  assert.deepEqual(h.writes,['书乙']);
});

test('旧全局取消勾选保留同列表其他选项及原书，重复执行不再写设置', async () => {
  const h=host({[companionWorldbookTitle]:book(macro),'全局设定':book(macro),'书甲':book()});
  const selection=h.ctx.extensionSettings.world_info;
  selection.globalSelect=[companionWorldbookTitle,'全局设定'];
  let saves=0;h.ctx.saveSettingsDebounced=()=>saves++;
  const options={doc:null,names:[companionWorldbookTitle,'全局设定']};
  assert.deepEqual((await unselectLegacyCompanionBooks(()=>h.ctx,options)).removed,[companionWorldbookTitle]);
  assert.deepEqual((await unselectLegacyCompanionBooks(()=>h.ctx,options)).removed,[]);
  assert.deepEqual(selection.globalSelect,['全局设定']);assert.equal(saves,1);
  assert.deepEqual(h.books.get(companionWorldbookTitle),book(macro));assert.deepEqual(h.writes,[]);
});
