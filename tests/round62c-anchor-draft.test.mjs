import test from 'node:test';
import assert from 'node:assert/strict';
import {anchorDraftId, readAnchorDraft, saveAnchorDraft, restoreAnchorDraft} from '../src/cast-anchor-draft.js';
import {applyScopeSelection, categoryScopeIds} from '../ui/scope-selection.js';

test('相同聊天名的两张卡和同一卡不同会话独立，主动清空的选择和人物可回读', () => {
  const files = new Map();
  const store = {setItem:(k,v)=>files.set(k,v),getItem:k=>files.get(k)};
  const id = (avatar,chatId)=>anchorDraftId({characters:[{avatar}],characterId:0,chatId});
  const state = {chatSignature:id('a','第一章'), selectedWorldKeys:new Set(['a:12']), selectedCharKeys:new Set(),
    selectedScopeIds:new Set(['13']), draftCharacters:[{name:'大学生'}], activeStep:2, extraLoadedBooks:['角色附书']};
  saveAnchorDraft(state, store);
  assert.equal(readAnchorDraft(id('b','第一章'),store),null);
  assert.equal(readAnchorDraft(id('a','第二章'),store),null);
  const restored = {};
  restoreAnchorDraft(restored,readAnchorDraft(id('a','第一章'),store),{});
  assert.deepEqual([...restored.selectedWorldKeys],['a:12']);
  assert.deepEqual(restored.extraLoadedBooks,['角色附书']);
  assert.equal(restored.activeStep,2);
  state.selectedScopeIds.clear();
  state.draftCharacters=[];
  saveAnchorDraft(state,store);
  const saved=readAnchorDraft(state.chatSignature,store);
  assert.deepEqual(saved.selectedScopeIds,[]);
  assert.deepEqual(saved.draftCharacters,[]);
});
test('按片区或类型勾选只作用于当前层，反选逐个翻转', () => {
  const groups=[{name:'东京都',regionName:'关东',scopes:[{id:'1',name:'千代田区'},{id:'2',name:'府中市'}]}];
  const visible=new Set(['1','2']), selected=new Set(['1','other']);
  assert.deepEqual(categoryScopeIds(groups,visible,'市'),['2']);
  assert.deepEqual(categoryScopeIds(groups,visible,'关东'),['1','2']);
  applyScopeSelection(selected,[...visible],'invert');
  assert.deepEqual([...selected],['other','2']);
  applyScopeSelection(selected,[...visible],'remove');
  assert.deepEqual([...selected],['other']);
});

test('修改首位人物保留名册位置、原简称和地点题注，可清除个人习惯', async () => {
  const {createAnchorEvents} = await import('../src/cast-anchor-modal-events.js');
  const original = {name:'明', aliases:['小明', 'A/B'], isPlayerPersona:true,
    work:{path:'港区·琥珀',placeHint:'纯喫茶',note:'吧台'}};
  const state = {draftCharacters:[original, {name:'铃'}], manualDraft:{
    ...original, editingKey:'明', name:'明子', aliasesText:'小明, A/B', work:{...original.work,note:''},
  }};
  let saved;
  const events = createAnchorEvents({modalState:state, views:{}, workflow:{savePanelCharacters:list=>saved=list}});
  await events.handleClick({target:{closest:selector=>selector==='[data-anchor-action]' ?
    {dataset:{anchorAction:'save-manual-char'}} : null}});
  assert.deepEqual(saved.map(c=>c.name), ['明子','铃']);
  assert.deepEqual(saved[0].aliases, original.aliases);
  assert.equal(saved[0].isPlayerPersona,true);
  assert.deepEqual(saved[0].work, {...original.work,note:''});
});
