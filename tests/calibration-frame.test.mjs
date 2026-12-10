import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalibrationFrame} from '../src/calibration-frame.js';
import {createSession} from '../src/session.js';

test('只提取最终消息中获准并渲染的角色资料及数据库纪要，不重复展开背景', () => {
  const frame=createCalibrationFrame();
  const row=(world,uid,comment,content)=>({world,uid,comment,content});
  const a=row('人物',7,'近况','EJS_SAMPLE'), b=row('资料',7,'总结条目1','DB_SAMPLE');
  const c=row('人物',8,'未激活','PRIVATE'), d=row('其他',9,'无关','UNRELATED');
  frame.rememberSources({characterLore:[a,c],globalLore:[b,d]});
  const entries=new Map([[0,a],[1,b],[2,d]]);
  frame.markFinalScan({state:{next:0},activated:{entries}});
  const saved=[...entries.values()].map(r=>r.content);
  assert.equal(a.content,'EJS_SAMPLE');
  assert.equal(saved[2],d.content);
  frame.confirm([...entries.values()]);
  assert.equal(entries.get(0).content,'EJS_SAMPLE');
  const payload={messages:[{role:'system',content:saved[0].replace('EJS_SAMPLE','42')+'\n'+saved[1]+'\n'+frame.anchor},
    {role:'user',content:[{type:'text',text:frame.anchor},{type:'image_url',image_url:{url:'test'}}]}]};
  const captured=frame.inspect(payload);
  assert.deepEqual(captured.activatedLore,[{world:'人物',uid:7,title:'近况',content:'42'}]);
  assert.equal(captured.databaseSummary,'[总结条目1]\nDB_SAMPLE');
  frame.fill(payload,'书店内景');
  const wire=JSON.stringify(payload);
  assert.equal(wire.split('书店内景').length-1,1);
  assert.doesNotMatch(wire,/⟦LJ|PRIVATE|UNRELATED/u);
});

test('正文出站前只校准一次，角色书资料留给同轮回复后的角色定位',async()=>{
  const target=testHost('global','sub_api');
  const {emit,ctx,session,book,seen}=target;
  await session.start();
  await emit('GENERATION_STARTED','normal',{},false);
  await emit('GENERATION_AFTER_COMMANDS','normal',{},false);
  ctx.chat.push({is_user:true,mes:'数据库推进后的玩家输入'});
  await emit('MESSAGE_SENT',ctx.chat.length-1);
  const placeholder=target.macro();
  const text=await book('已渲染42');
  const prompt=[{role:'system',content:placeholder+text},{role:'user',content:'数据库推进后的玩家输入'}];
  await emit('GENERATE_AFTER_DATA',{prompt},false);
  assert.equal(seen.calls.length,0);
  const payload={messages:structuredClone(prompt)};
  await emit('CHAT_COMPLETION_SETTINGS_READY',payload);
  assert.equal(seen.calls.length,1);
  assert.equal(seen.calls[0].originalInput,'玩家原话');
  assert.equal(seen.calls[0].progressionInput,'数据库推进后的玩家输入');
  assert.equal(seen.calls[0].activatedLore,undefined);
  assert.equal(seen.calls[0].databaseSummary,undefined);
  assert.match(payload.messages[0].content,/背景/u);
  assert.doesNotMatch(payload.messages[0].content,/本轮查访对象|排练室/u);
  assert.doesNotMatch(JSON.stringify(payload),/⟦LJ/u);
  assert.doesNotMatch(JSON.stringify(payload),/preSendPace|paceSignal|slow|sliceMode/u);
  ctx.chat.push({is_user:false,swipe_id:0,mes:'新回复'});
  await emit('MESSAGE_RECEIVED',ctx.chat.length-1,'normal');
  await emit('GENERATION_ENDED');
  await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(seen.meta.replyTarget.text,'新回复');
  assert.equal(seen.meta.replyTarget.swipeId,0);
  assert.deepEqual(seen.meta.worldContext.activatedLore.map(x=>x.content),['已渲染42']);
  assert.deepEqual(seen.meta.worldContext.preSendPace,{paceSignal:'slow',sliceMode:'three'});
  assert.doesNotMatch(JSON.stringify(ctx.chat),/preSendPace|paceSignal|slow|sliceMode/u);
  assert.equal(seen.meta.worldContext.targetedStatus,undefined);
  session.stop();
});

test('同一份推进若附在原句前后，校准与回复后资料都只收到单独的推进', async () => {
  for (const full of ['玩家原话\r\n本轮推进', '本轮推进\n\n玩家原话']) {
    const {emit,ctx,session,seen,macro}=testHost('global','sub_api');
    await session.start();
    await emit('GENERATION_STARTED','normal',{},false);
    await emit('GENERATION_AFTER_COMMANDS','normal',{},false);
    ctx.chat.push({is_user:true,mes:full});
    await emit('MESSAGE_SENT',ctx.chat.length-1);
    const messages=[{role:'system',content:macro()}];
    await emit('GENERATE_AFTER_DATA',{prompt:messages},false);
    await emit('CHAT_COMPLETION_SETTINGS_READY',{messages});
    await emit('GENERATION_ENDED');
    await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(seen.calls[0].originalInput,'玩家原话');
    assert.equal(seen.calls[0].progressionInput,'本轮推进');
    assert.equal(seen.meta.worldContext.progressionInput,'本轮推进');
    session.stop();
  }
});

test('楼后沿用宿主扫描类型：单人重生成和群聊整批重刷虽同样渲染成 normal，触发条目各自正确',async()=>{
  for (const group of [false,true]) {
    const {emit,ctx,session,seen} = testHost('off','sub_api');
    if (group) {
      ctx.groupId = '群';
      ctx.chat.push({is_user:false,mes:'上一批回复',extra:{gen_id:1}});
    }
    await session.start();
    try {
      if (group) {
        ctx.chat.pop();
        await emit('MESSAGE_DELETED',ctx.chat.length);
        await emit('GROUP_WRAPPER_STARTED',{selected_group:ctx.groupId,type:'normal'});
      }
      const hostType = group ? 'normal' : 'regenerate';
      await emit('GENERATION_AFTER_COMMANDS',hostType,{},false);
      const row = {is_user:false,mes:'新回复',swipe_id:0};
      ctx.chat.push(row);
      await emit('MESSAGE_RECEIVED',ctx.chat.length-1,'normal');
      assert.equal(session.runtime.pendingPostReplyWorld(row).worldInfoTrigger,hostType);
      assert.equal(session.runtime.pendingPostReplyWorld(ctx.chat[0]),undefined);
      await emit('GENERATION_ENDED');
      await new Promise(resolve=>setTimeout(resolve,5));
      assert.equal(seen.meta.requestType,'regenerate');
      assert.equal(seen.meta.worldContext.worldInfoTrigger,hostType);
      assert.equal(session.runtime.pendingPostReplyWorld(row),undefined);
    } finally { session.stop(); }
  }
});

test('关发信前校准仍把本轮激活成品交给回复后专职，旧回复通知不成为新目标',async()=>{
  const target=testHost('off','sub_api');
  const {emit,ctx,session,book,seen}=target;
  await session.start();
  ctx.chat.push({is_user:false,mes:'旧回复'});
  await emit('GENERATION_AFTER_COMMANDS','normal',{},false);
  const material=await book('成品');
  const payload={messages:[{role:'system',content:material}]};
  await emit('GENERATE_AFTER_DATA',{prompt:payload.messages},false);
  await emit('CHAT_COMPLETION_SETTINGS_READY',payload);
  await emit('MESSAGE_RECEIVED',ctx.chat.length-1,'normal');
  await emit('GENERATION_ENDED');
  await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(seen.meta.replyTarget,null);
  assert.equal(seen.meta.worldContext.activatedLore[0].content,'成品');
  assert.equal(seen.calls.length,0);
  assert.doesNotMatch(JSON.stringify(payload),/⟦LJ/u);
  session.stop();
});


test('准备背景资料期间改楼，过期宏、场外步频与山雀均不会落进新分支',async()=>{
  const started = Promise.withResolvers(), release = Promise.withResolvers(), notes = [];
  const prepareUserData = async () => false;
  prepareUserData.prepareRequest = async () => {started.resolve();await release.promise;return {directPlaceIds:[]};};
  const target = testHost('light','sub_api',{onDiagnostic:e=>notes.push(e),prepareUserData});
  const {emit,ctx,session,seen,macro} = target;
  await session.start();
  try {
    await emit('GENERATION_AFTER_COMMANDS','normal',{},false);
    ctx.chat.push({is_user:true,mes:'本轮原文'});
    await emit('MESSAGE_SENT',ctx.chat.length-1);
    const messages = [{role:'system',content:macro()}];
    await emit('GENERATE_AFTER_DATA',{prompt:messages},false);
    const final = emit('CHAT_COMPLETION_SETTINGS_READY',{messages});
    await started.promise;
    ctx.chat[1].mes='新的分支';
    release.resolve();
    await final;
    assert.equal(messages[0].content,'');
    ctx.chat.push({is_user:false,mes:'真实回复'});
    await emit('MESSAGE_RECEIVED',2,'normal');
    await emit('GENERATION_ENDED');
    await new Promise(r=>setTimeout(r,5));
    assert.equal(seen.meta.worldContext,null);
    assert.equal(seen.meta.replyTarget,null);
    assert.equal(session.runtime.getGuardKind(),'none');
    assert.equal(notes.length,1);
    assert.equal(notes[0].code,'stale_ticket');
  } finally {session.stop();}
});

test('慢一步写回上一楼时，本轮校准正常带出分层背景和玩家原句；披露仅记在成功落地的 swipe',async()=>{
  const {upsertFloorMessageCastTag}=await import('../src/cast-tag-parser.js');
  const pending=Promise.withResolvers(),finish=Promise.withResolvers(),turns=[];
  const interaction={name:'春禾',kind:'contact'};
  const target=testHost('light','sub_api',{
    preSendHook:async()=>{pending.resolve();await finish.promise;return {status:'no_change',castInteractions:[interaction]};},
    getCastMainContext:turn=>{turns.push(turn);return {b1:'春禾｜书店｜正在收银',b2:'本次通联：已从便利店到书店',disclosures:{春禾:{throughFloor:0}}};},
  });
  const {emit,ctx,session,seen,macro}=target;
  const old={is_user:false,swipe_id:0,mes:'春禾给我回了电话。<time_loc>Location：书店</time_loc>\n<ljworld_cast>春禾 | 书店 | 暗中筹划秘密礼物</ljworld_cast>'};
  const original='读她的消息。原样引用 <ljworld_cast>玩家举例</ljworld_cast>';
  ctx.chat=[old];
  await session.start();
  try {
    await emit('GENERATION_AFTER_COMMANDS','normal',{},false);
    ctx.chat.push({is_user:true,mes:original});
    await emit('MESSAGE_SENT',1);
    const messages=[{role:'system',content:macro()},{role:'assistant',content:old.mes},{role:'user',content:original}];
    await emit('GENERATE_AFTER_DATA',{prompt:messages},false);
    const final=emit('CHAT_COMPLETION_SETTINGS_READY',{messages});
    await pending.promise;
    upsertFloorMessageCastTag(old,'<ljworld_cast>春禾 | 书店 | 悄悄准备礼物</ljworld_cast>');
    finish.resolve();
    await final;
    assert.match(messages[0].content,/背景[\s\S]*正在收银[\s\S]*本次通联/u);
    assert.equal(messages[2].content,original);
    assert.doesNotMatch(messages[1].content,/ljworld_cast|礼物/u);
    assert.match(old.mes,/悄悄准备礼物/u);
    assert.equal(turns.at(-1).playerInput,original);
    assert.deepEqual(turns.at(-1).interactions,[interaction]);
    assert.equal(turns.at(-1).narrative,'春禾给我回了电话。');
    ctx.chat.push({is_user:false,swipe_id:1,mes:'春禾放下电话。'});
    await emit('MESSAGE_RECEIVED',2,'normal');
    await emit('GENERATION_ENDED');
    await new Promise(r=>setTimeout(r,5));
    assert.deepEqual(seen.meta.worldContext.castInteractions,[interaction]);
    assert.equal(ctx.chat[2].extra.livingJapanCastDisclosure[1].markers.春禾.throughFloor,0);
    assert.equal(ctx.chat[2].extra.livingJapanCastDisclosure[0],undefined);
  } finally {finish.resolve();session.stop();}
});

test('后台尾签保存失败还原原文时继续正常发信，手改尾签仍触发过期检查',async()=>{
  const {upsertFloorMessageCastTag}=await import('../src/cast-tag-parser.js');
  const {capturePreSendFloorTicket,floorTicketReason}=await import('../src/sub-api-floor-ticket.js');
  const row={is_user:false,mes:'已选中正文。'},ctx={chatId:'sample',chat:[row,{is_user:true,mes:'下一句'}]};
  const ticket=capturePreSendFloorTicket(ctx,1);
  const original=row.mes;
  upsertFloorMessageCastTag(row,'<ljworld_cast>春禾 | 书店 | 收银</ljworld_cast>');
  assert.equal(floorTicketReason(ticket,ctx),'');
  row.mes=original;
  assert.equal(floorTicketReason(ticket,ctx),'');
  row.mes=original+'<ljworld_cast>手工修改</ljworld_cast>';
  assert.match(floorTicketReason(ticket,ctx),/改变/u);
});

test('发信前同一玩家楼只移除 EJS 后仍是本轮，改玩家正文、上一楼或更早分支都失效',async()=>{
  const {captureFloorTicket,capturePreSendFloorTicket,floorTicketReason}=await import('../src/sub-api-floor-ticket.js');
  const {createCastTimeline}=await import('../src/cast-timeline.js');
  const original='我们坐下。<% "明天下雨" %>灯亮了。';
  const cleaned='我们坐下。灯亮了。';
  const chat=[{is_user:true,mes:'我推开门。'},{is_user:false,mes:'他听见脚步声。'},{is_user:true,mes:original}];
  const ctx={chatId:'本轮 EJS',characterId:0,chat};
  const timeline=createCastTimeline();
  const timelineKey=index=>timeline.select(chat,'chat').steps[index]?.key;
  const options={timelineKey,sequence:12};
  const ticket=capturePreSendFloorTicket(ctx,2,options),strict=captureFloorTicket(ctx,2,options);
  const beforePlayer=timelineKey(2), beforeParent=timelineKey(1);
  chat[2].mes=cleaned;
  assert.notEqual(timelineKey(2),beforePlayer);
  assert.equal(timelineKey(1),beforeParent);
  assert.equal(floorTicketReason(ticket,ctx,{sequence:12}),'');
  assert.ok(floorTicketReason(strict,ctx,{sequence:12}),'通用票据继续核对整个玩家楼');
  assert.ok(floorTicketReason(ticket,{...ctx,characterId:1},{sequence:12}),'切换角色');
  for (const text of [cleaned+'我走了。',original.replace('明天下雨','明天放晴')]) {
    chat[2].mes=text;
    assert.ok(floorTicketReason(ticket,ctx,{sequence:12}),'改玩家正文或替换原模板');
  }
  chat[2].mes=cleaned;
  chat[2].is_user=false;
  assert.ok(floorTicketReason(ticket,ctx,{sequence:12}),'本楼角色已改变');
  chat[2].is_user=true;
  chat[1].mes+='他改了主意。';
  assert.ok(floorTicketReason(ticket,ctx,{sequence:12}),'改前一条 AI 正文');
  chat[1].mes='他听见脚步声。';
  chat[0].mes='另一条开场。';
  assert.ok(floorTicketReason(ticket,ctx,{sequence:12}),'上一条 AI 正文相同，更早的剧情分支已切换');
  chat[2].mes=[{type:'text',text:original}];
  const structured=capturePreSendFloorTicket(ctx,2,options);
  chat[2].mes[0].text=cleaned;
  assert.ok(floorTicketReason(structured,ctx,{sequence:12}),'结构化楼层仍需完整内容相符');
});

test('文本补全展开背景只清掉历史角色尾签，玩家引用保持原样',async()=>{
  const {stripSubApiCastText}=await import('../src/cast-prompt-rule.js');
  const assistant='前一楼\n<ljworld_cast>幕后秘密</ljworld_cast>', player='我写 <ljworld_cast>新例子</ljworld_cast>。';
  assert.equal(stripSubApiCastText(assistant+'\n'+player,[{is_user:false,mes:assistant},{is_user:true,mes:player}]),'前一楼\n'+player);
});

function testHost(mode,castSourceMode,overrides = {}) {
  const events=new Map(),types=['GENERATION_STARTED','GENERATION_AFTER_COMMANDS','MESSAGE_SENT','GENERATE_AFTER_DATA','CHAT_COMPLETION_SETTINGS_READY','CHAT_COMPLETION_PROMPT_READY','MESSAGE_RECEIVED','GENERATION_ENDED'];
  const ctx={chatId:'sample',chat:[{is_user:true,mes:'玩家原话'}],eventTypes:Object.fromEntries(types.map(v=>[v,v])),mainApi:'openai',
    macros:{register(name,def){if(name==='livingjapan') macro=def.handler;},registry:{unregisterMacro(){}}},
    eventSource:{on:(n,fn)=>events.set(n,fn),makeFirst:(n,fn)=>events.set(n,fn),makeLast:(n,fn)=>events.set(n,fn),removeListener:n=>events.delete(n)}};
  let macro;const seen={calls:[],meta:null};
  const engine={data:{macroName:'livingjapan',settingsKey:'config',packages:[]},requestGate:()=>({allowed:true}),
    normalizeSettings:()=>({masterEnabled:true,castSourceMode,preSendSemanticMode:mode}),normalizeTextOverrides:()=>({}),normalizeUIPreferences:()=>({}),
    runEngine:()=>({prompt:'背景',diagnostics:{},packageIds:[]})};
  const session=createSession({context:()=>ctx,store:{read:()=>({})},engine,
    preSendHook:async args=>{seen.calls.push(args);return {status:'no_change',preSendPace:{paceSignal:'slow',sliceMode:'three'},targetedStatus:{name:'春禾',location:'排练室',status:'不在书店'}};},
    onChange:notice=>{if(notice.type==='generation-ended')seen.meta=notice.generationMeta;},...overrides});
  const emit=(type,...args)=>events.get(type)?.(...args);
  async function book(rendered){
    const row={world:'人物',uid:1,comment:'设定',content:'template'};
    await emit('WORLDINFO_ENTRIES_LOADED',{characterLore:[row]});
    const entries=new Map([[1,row]]);
    await emit('WORLDINFO_SCAN_DONE',{state:{next:0},activated:{entries}});
    const text=entries.get(1).content.replace('template',rendered);
    await emit('WORLD_INFO_ACTIVATED',[...entries.values()]);
    return text;
  }
  return {emit,ctx,session,seen,book,macro:()=>macro()};
}
