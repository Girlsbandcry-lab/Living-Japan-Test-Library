import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePostReplyWorldContext} from '../src/post-reply-world-context.js';

const ctx = {chat:[{is_user:false,mes:'本楼',variables:[{stat_data:{phase:'新'}}]}]};
const prior = {activatedLore:[{title:'旧'}],databaseSummary:'旧纪要',progressionInput:'推进'};
const stubCompiler = {getFeatures:()=>({enabled:true})};

test('普通角色卡沿用宿主已激活材料', async()=>{
  assert.equal(await resolvePostReplyWorldContext({ctx,floorIndex:0,worldContext:prior,api:null}),prior);
});

test('普通角色重开聊天后缺少快照，使用可用的宿主扫描；初始化失败可诊断',async()=>{
  const options = {ctx:{...ctx,loadWorldInfo() {}},floorIndex:0,api:null};
  const scan = async({prepare})=>{
    const row={world:'书',uid:2,comment:'普通条目',content:'重读结果'};
    await prepare({characterLore:[row]},new Set());return [row];
  };
  assert.equal((await resolvePostReplyWorldContext({...options,scan})).activatedLore[0].content,'重读结果');
  const broken = await resolvePostReplyWorldContext({...options,createRenderer:()=>{throw Error('无法初始化');}});
  assert.equal(broken.postReplyLoreStatus,'unavailable');
  assert.match(broken.postReplyLoreError,/无法初始化/u);
});

test('当前卡只有 MVU 时也重新扫描普通条目和本楼新纪要，空结果清除旧条目', async()=>{
  let empty = false;
  const scan = async({prepare})=>{
    const entries = empty ? [] : [{world:'角色书',uid:1,comment:'本楼',content:'新条目'},
      {world:'纪要书',uid:1,comment:'小总结条目1',content:'新纪要'}];
    await prepare({globalLore:entries},new Set(['角色书']));
    return entries;
  };
  const options = {ctx:{...ctx,Mvu:{}},api:null,worldContext:prior,floorIndex:0,scan};
  const fresh = await resolvePostReplyWorldContext(options);
  assert.deepEqual(fresh.activatedLore.map(row=>row.content),['新条目']);
  assert.match(fresh.databaseSummary,/新纪要/u);
  empty = true;
  const none = await resolvePostReplyWorldContext(options);
  assert.deepEqual([none.activatedLore,none.databaseSummary,none.progressionInput],[[],'','推进']);
});

test('单条求值失败只排除那一条，客户端扫描失败能区分回退与新鲜结果',async()=>{
  const entries = [{world:'角色书',uid:0,comment:'好',content:'好条目'},
    {world:'角色书',uid:1,comment:'坏',content:'坏模板'}];
  const createRenderer = ()=>({render:text=>{if(text==='坏模板') throw new Error('模板异常');return text;},close(){}});
  const options = {ctx,api:stubCompiler,floorIndex:0,worldContext:prior,createRenderer};
  const fresh = await resolvePostReplyWorldContext({...options,scan:async({prepare})=>{
    await prepare({characterLore:entries},new Set());return entries;
  }});
  assert.deepEqual(fresh.activatedLore.map(row=>row.content),['好条目']);
  assert.equal(fresh.postReplyLoreStatus,'partial');
  const fallback = await resolvePostReplyWorldContext({...options,scan:async()=>{throw new Error('接口缺失');}});
  assert.equal(fallback.activatedLore,prior.activatedLore);
  assert.equal(fallback.postReplyLoreStatus,'captured');
  assert.match(fallback.postReplyLoreError,/接口缺失/u);
});

test('MVU 普通剧情按全局与角色覆写区分二次解析，主书支持决定附属来源的适用范围',async()=>{
  const check = async({method='额外模型解析',override,mainMarked=true})=>{
    const book = '角色主书';
    let selected;
    const row = (world,uid,comment)=>({world,uid,comment,content:comment});
    const mainRows = mainMarked ? [row(book,1,'[mvu_update]更新'),row(book,2,'[mvu_plot]叙事'),
      row(book,3,'[MVU_UPDATE][mvu_plot]共用')] : [row(book,4,'普通')];
    if (override) mainRows.push({...row(book,5,'[config_override]'),disable:true,content:JSON.stringify({更新方式:override})});
    const scan = async({prepare})=>{
      const groups = {characterLore:mainRows,globalLore:[row('全局纪要',1,'[mvu_update]小总结条目1')]};
      await prepare(groups,new Set([book]));
      selected = Object.values(groups).flat().map(row=>row.comment);
      return [];
    };
    await resolvePostReplyWorldContext({ctx:{...ctx,characterId:0,characters:[{data:{extensions:{world:book}}}],
      Mvu:{},extensionSettings:{mvu_settings:{更新方式:method}}},floorIndex:0,api:null,scan});
    return selected;
  };
  assert.deepEqual(await check({}),['[mvu_plot]叙事','[MVU_UPDATE][mvu_plot]共用']);
  assert.deepEqual(await check({mainMarked:false}),['普通','[mvu_update]小总结条目1']);
  assert.ok((await check({override:'随AI输出'})).includes('[mvu_update]更新'));
  assert.ok(!(await check({method:'随AI输出',override:'额外模型解析'})).includes('[mvu_update]更新'));
});
