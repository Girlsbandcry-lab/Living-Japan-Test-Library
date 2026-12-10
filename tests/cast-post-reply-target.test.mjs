import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { expandPaceRule, sliceModeOf } from '../src/cast-story-period.js';
import { createSubApiCastExtractor } from '../src/cast-sub-api-runtime.js';
import { computeAssistantFloorSignature, createCastFloorTracker, parseLatestCastFromText, resolveCurrentMainScene, upsertFloorMessageCastTag } from '../src/cast-tag-parser.js';

function fixture(interval = 0, catalog, engine, extraction = {}) {
  const ctx = { chatId: 'test', chat: [], ConnectionManagerRequestService: { getSupportedProfiles: () => [{ id: 'test' }] } };
  const settings = { castSourceMode: 'sub_api', castOffstageInterval: interval, subApiBindings: { postReplyCast: 'st_profile:test' } };
  const calls = [], diagnostics = [], response = {text:'<ljworld_cast>\n葵 | 在场 | 同行\n莉央 | 杉并区·公寓 | 看书\n</ljworld_cast>'};
  const home={id:'home',name:'公寓',adminNodes:[{kind:'ward',name:'杉并区'}]};
  catalog ??= {get:id=>id==='home'?home:null,resolve:async id=>id==='home'?home:null,search:async q=>q.includes('公寓')?[home]:[]};
  const scene = { dateLabel:'12/06', clockLabel:'16:05', hasMainStage:true, mainLocationLabel:'车站' };
  const tracker = {
    getState: () => scene,
    listPreviousFloorRows(index) {
      for (let i = index - 1; i >= 0; i--) {
        const rows = parseLatestCastFromText(ctx.chat[i].mes);
        if (rows.length) return rows;
      }
      return [];
    },
    readActiveCharacters: async () => ({ anchoredCharacters: [{name:'葵'},{ name:'莉央', aliases:['阿莉'], home:{path:'杉并区·公寓'} },{name:'律',aliases:['小律']}] }),
    resolveSceneForChat: async chat => chat.at(-1)?.scene || {},
  };
  const extractor = createSubApiCastExtractor({ ...extraction, getContext: () => ctx, getEngine:()=>engine, getCatalog:() => catalog, getStore: () => ({ read: () => ({ livingJapanSettings:settings }) }), tracker,
    onDiagnostic:row=>diagnostics.push(row),customSender: req => {calls.push(req.messages);return {content:response.text};} });
  function add(text) {
    ctx.chat.push({ is_user:true, mes:'上一条玩家消息不应出现在定位请求' });
    ctx.chat.push({ is_user:false, mes:text, swipe_id:0, swipes:[text], scene:{...scene} });
    return target();
  }
  function target(previousText) {
    const floorIndex = ctx.chat.length - 1, row = ctx.chat[floorIndex];
    return { chatId:ctx.chatId, floorIndex, swipeId:row.swipe_id, text:row.mes, previousText };
  }
  const ended = (replyTarget,requestType = 'normal',worldContext) => extractor.onGenerationEnded({requestType,replyTarget,worldContext});
  return { ctx,scene,calls,extractor,tracker,response,add,target,ended,settings,diagnostics };
}

for (const settlement of ['direct','confirm','next_send','manual']) {
  test('本楼变量写入后按实际发送时刻取材 · '+settlement,async()=>{
    const released = Promise.withResolvers(), entered = Promise.withResolvers();
    const reads = [];
    const f = fixture(0,undefined,undefined,{
      waitForPostReply() { entered.resolve(); return released.promise; },
      readPostReplyWorld:async({ctx,floorIndex,worldContext})=>{
        const phase = ctx.chat[floorIndex].variables[0].stat_data.phase;
        reads.push(phase);
        return {...worldContext,databaseSummary:'当前变量所激活的资料 '+phase};
      },
    });
    const target = f.add('莉央走进书店。'), row = f.ctx.chat[target.floorIndex];
    f.settings.castOffstageSettlement = settlement;
    const meta = {requestType:'normal',replyTarget:target,worldContext:{progressionInput:'保留本轮推进'}};
    const run = settlement === 'manual' ? f.extractor.extractForLatestFloor({force:true}) :
      f.extractor.onGenerationEnded(meta,{interactive:settlement !== 'direct'});
    await entered.promise;
    assert.deepEqual(reads,[]);
    assert.deepEqual(f.calls,[]);
    assert.equal(f.extractor.getSwipeConfirmState(target.floorIndex),'none');
    row.mes += '\n<UpdateVariable><JSONPatch>[]</JSONPatch></UpdateVariable>\n<StatusPlaceHolderImpl/>';
    row.variables = [{stat_data:{phase:'本楼第一次'}}];
    released.resolve();
    const outcome = await run;
    if (settlement === 'confirm' || settlement === 'next_send') {
      assert.equal(outcome.status,settlement === 'confirm' ? 'pending_swipe_confirm' : 'deferred');
      assert.equal(f.calls.length,0);
      row.variables[0].stat_data.phase = '等待后再次写入';
      if (settlement === 'confirm') await f.extractor.confirmSwipeFloor(target.floorIndex);
      else {
        f.ctx.chat.push({is_user:true,mes:'下一条玩家消息'});
        await f.extractor.onNextUserSend();
      }
    } else assert.equal(outcome.status,'updated');
    const body = f.calls[0].map(m=>m.content).join('\n');
    assert.ok(body.includes('当前变量所激活的资料 '+row.variables[0].stat_data.phase));
    if (settlement !== 'manual') assert.ok(body.includes('保留本轮推进'));
    assert.ok(row.mes.includes('<UpdateVariable>'));
  });
}


test('楼后世界书沿用各分支生成时的筛选，续写、稍后确认与手动重读分别取本分支',async()=>{
  const reads = [];
  const f = fixture(0,undefined,undefined,{readPostReplyWorld:async({worldContext})=>{
    reads.push(worldContext.worldInfoTrigger);
    return worldContext;
  }});
  const target = f.add('莉央走进书店。'), row = f.ctx.chat[target.floorIndex];
  const swipe = (index,text) => { row.swipe_id=index; row.mes=text; row.swipes[index]=text; };
  await f.ended(target,'normal');
  const original = row.mes;
  swipe(1,'莉央来到公园。');
  await f.ended(f.target(),'swipe');
  assert.equal((await f.extractor.confirmSwipeFloor(target.floorIndex)).status,'updated');
  assert.equal(reads.at(-1),'swipe');
  swipe(0,original);
  await f.extractor.extractForLatestFloor({force:true});
  assert.equal(reads.at(-1),'normal');
  const before = row.mes;
  swipe(0,before+'\n她走出书店。');
  await f.ended(f.target(before),'continue');
  await f.extractor.extractForLatestFloor({force:true});
  assert.equal(reads.at(-1),'continue');
  swipe(2,'莉央敲响门铃。');
  await f.ended(f.target(),'regenerate',{worldInfoTrigger:'normal'}); // group member regenerated as normal by ST
  await f.extractor.confirmSwipeFloor(target.floorIndex);
  assert.equal(reads.at(-1),'normal');
});

test('同名聊天切卡后晚到的回复不入库，旧世界书回读完成也不能覆盖新诊断',async()=>{
  for (const phase of ['model','tracker']) {
    const f = fixture();
    const original = f.add('葵进了书店。');
    const entered = Promise.withResolvers(), finish = Promise.withResolvers();
    f.ctx.characterId = 0;
    let writes = 0;
    f.tracker.recordSubApiFloorCast = async () => {
      writes++;
      if (phase === 'tracker') {entered.resolve();await finish.promise;}
    };
    const run = f.extractor.extractForLatestFloor({force:true,senderOverride:async()=>{
      if (phase === 'model') {entered.resolve();await finish.promise;}
      return {content:f.response.text};
    }});
    await entered.promise;
    const other = {...f.ctx.chat[original.floorIndex],mes:'另一张卡的正文',swipes:['另一张卡的正文']};
    f.ctx.characterId = 1;
    f.ctx.chat[original.floorIndex] = other;
    finish.resolve();
    assert.equal((await run).status,'stale_floor');
    assert.equal(writes,phase === 'model' ? 0 : 1);
    assert.equal(other.mes,'另一张卡的正文');
    assert.equal(f.extractor.getLastResult(),null);
    assert.equal(f.diagnostics.length,1);
    assert.deepEqual(f.diagnostics[0],{code:'stale_ticket',chatId:'test',owner:'["character",0,""]',message:'已切换聊天或角色'});
  }
});

test('回复后思考占用输出时保留错误类别和来源，副接口状态与原楼分开',async()=>{
  const f = fixture(), floor=f.add('新的回复。');
  const result = await f.extractor.extractForLatestFloor({force:true,senderOverride:()=>{
    throw Object.assign(new Error('思考占满输出上限'),{code:'reasoning_exhausted'});
  }});
  assert.equal(result.status,'fallback');
  assert.equal(result.errorCode,'reasoning_exhausted');
  assert.equal(f.ctx.chat[floor.floorIndex].mes,floor.text);
  assert.equal(f.diagnostics[0].message,'思考占满输出上限');
});


test('角色快照区分同名聊天、同文楼的卡与群，以及等长中段改文',async()=>{
  const text='首'.repeat(100)+'甲'+'尾'.repeat(100);
  const ctx={chatId:'故事',characterId:0,characters:[{avatar:'甲.png'},{avatar:'乙.png'}],chat:[{mes:text,is_user:false}]};
  const tracker=createCastFloorTracker({getContext:()=>ctx,persistSubSnapshots:false});
  const read=()=>tracker.getSubApiFloorSnapshot(0)?.rows[0].name;
  const record=async name=>tracker.recordSubApiFloorCast(0,[{name,rawPlace:'在场'}]);
  await record('小月');
  assert.equal(read(),'小月');
  ctx.characterId=1;
  assert.equal(read(),undefined);
  await record('阿晴');
  ctx.groupId='1';
  assert.equal(read(),undefined);
  await record('合唱社');
  delete ctx.groupId;
  assert.equal(read(),'阿晴');
  ctx.characterId=0;
  assert.equal(read(),'小月');
  ctx.chat[0].mes=text.replace('甲','乙');
  assert.equal(read(),undefined);
  await tracker.recordSubApiFloorCast(0,[{name:'过期'}],{floorSig:computeAssistantFloorSignature({mes:text})});
  assert.equal(read(),undefined);
});

test('老宿主快照可按现楼签名读取，已有角色标签的历史楼保留原名册', async t=>{
  const row={mes:'旧楼正文',is_user:false};
  const oldSig=computeAssistantFloorSignature(row,true);
  const storage={getItem:key=>key.includes('sub_cast_snapshots')
    ? JSON.stringify({故事:{0:{[oldSig]:{rows:[{name:'旧名册',rawPlace:'在场'}]}}}}) : null,setItem(){}};
  const oldWindow=globalThis.window;
  globalThis.window={localStorage:storage};
  t.after(()=>{if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;});
  const ctx={chatId:'故事',chat:[row]};
  const tracker=createCastFloorTracker({getContext:()=>ctx});
  assert.equal(tracker.getSubApiFloorSnapshot(0).rows[0].name,'旧名册');
  ctx.characterId=2;
  assert.equal(tracker.getSubApiFloorSnapshot(0),null);
  row.mes+='\n<ljworld_cast>\n旧名册 | 在场 | 同行\n</ljworld_cast>';
  assert.equal(tracker.listPreviousFloorRows(1)[0].name,'旧名册');
});

test('只有落地的活动分支可触发，继续生成空结束、旧分支与空白续写零调用', async () => {
  const f=fixture(), original=f.add('先前的正文');
  for (const reply of [null,{...original,chatId:'旧聊天'},{...original,swipeId:1},{...original,text:'旧正文'},
    {...original,previousText:original.text}]) await f.ended(reply,'continue');
  assert.equal(f.calls.length,0);
  assert.equal(f.ctx.chat.at(-1).mes,original.text);
});

test('专职从落地正文提取公开感官材料，完整保留普通叙事的段中、首尾和锚点', async () => {
  const f=fixture(), text='  第一段\n\n'+'前'.repeat(1800)+'中段唯一原文'+'后'.repeat(1800)+'\n末段  ';
  assert.equal((await f.ended(f.add(text))).status,'updated');
  const all=f.calls[0].map(m=>m.content).join('\n');
  const visible = all.match(/<public_scene>([\s\S]*?)<\/public_scene>/u)?.[1] || '';
  for (const piece of text.trim().split(/\n+/u)) assert.ok(visible.includes(piece),piece.slice(0,20));
  assert.ok(all.includes('杉并区·公寓'));
  assert.ok(!all.includes('上一条玩家消息不应出现在定位请求'));
});

test('设六楼门槛后，同一切片满六楼也只顺延，沿用上次实际结算的站位', async () => {
  const f=fixture(6);
  f.add('故事开场。');
  await f.extractor.extractForLatestFloor({force:true});
  for(let i=0;i<8;i++) {
    const result=await f.ended(f.add('车厢里播放报站广播。'));
    assert.equal(result.trigger,'local');
    const row=f.ctx.chat.at(-1);
    assert.equal(row.mes,row.swipes[0]);
    assert.deepEqual(parseLatestCastFromText(row.mes).map(r=>[r.name,r.rawPlace]),[['葵','在场'],['莉央','杉并区·公寓']]);
  }
  assert.equal(f.calls.length,1);
});

test('五档按区间末端判断，06、09、12、17、00时换段',async()=>{
  for(const [from,to,day,expect] of [
    ['06:01','08:45','12/06',1],['05:59','05:59—06:00','12/06',2],['08:59','09:00','12/06',2],
    ['11:59','12:00','12/06',2],['16:59','17:00','12/06',2],['21:59','22:00','12/06',1],
    ['23:50','00:10','12/07',2],['23:50','24:15','12/06',2],['午后','15:30','12/06',1],
  ]) {
    const f=fixture(); f.settings.castTimeSliceMode='five_slices'; f.scene.clockLabel=from;
    await f.ended(f.add('车窗外闪过灯光。'));
    Object.assign(f.scene,{dateLabel:day,clockLabel:to});
    await f.ended(f.add('车窗外闪过灯光。'));
    assert.equal(f.calls.length,expect,from+' → '+to+' '+day);
  }
});

test('仅明确入场、实际收发联络与离场立即触发；提名、心念、回忆、意向、否定均顺延',async()=>{
  for(const [line,calls] of [
    ['阿莉推开门，走进了房间。',2],['小律给我发来一条短信。',2],['我接到了莉央的电话。',2],
    ['我收到了小律的短信，约我明天去书店。',2],
    ['葵给阿莉发了消息。',2],['葵告别大家，独自离开。',2],['葵关上门，离开了车站。',2],
    ['阿莉这个名字忽然浮现在脑海。',1],['她想起昨晚莉央给她发来短信。',1],
    ['她打算明天给小律打电话。',1],['葵没有离开。',1],['莉央没有发来短信。',1],
    ['葵留在站台。路人独自离开。',1],['莉央的名字出现在课本里。',1],
    ['葵看着雨幕，路人走进房间。',1],['我想起，阿莉走进房间的那个下午。',1],
    ['葵说：“莉央离开了房间。”',1],['葵心想莉央走进了店里。',1],['葵看着律没有走进店里。',1],
    ['葵没有离开，莉央走进了店里。',2],['阿莉发来一条短信：“你好。”',2],
  ]) {
    const f=fixture();await f.ended(f.add('平静的日常。'));await f.ended(f.add(line));assert.equal(f.calls.length,calls,line);
  }
});

test('两种历法的慢聊均跳过调用，不设楼数门槛时真实联络、到离场与手动重算即时处理', async () => {
  const slow = {preSendPace:{paceSignal:'slow',sliceMode:'five'}};
  for (const workCalendarBase of ['gregorian','free']) {
    const f = fixture(0, undefined, {data:{workCalendarBase}});
    let reads = 0;
    const read = f.tracker.readActiveCharacters;
    f.tracker.readActiveCharacters = (...args) => { reads++; return read(...args); };
    assert.equal((await f.ended(f.add('两人继续聊昨晚的点心。'),'normal',slow)).status,'slow_pace');
    assert.equal(reads,0);
    assert.equal(f.calls.length,0);
    assert.doesNotMatch(f.ctx.chat.at(-1).mes,/ljworld_cast|slow|preSendPace/u);
    assert.equal((await f.ended(f.add('阿莉给我发来一条短信。'),'normal',slow)).trigger,'contact');
    for(let i = 0; i < 7; i++) {
      assert.equal((await f.ended(f.add('两人继续聊天。'),'normal',slow)).trigger,'local');
    }
    assert.equal(f.calls.length,1);
    assert.equal(reads,1);
    assert.doesNotMatch(JSON.stringify(f.ctx.chat),/preSendPace|paceSignal|sliceMode|slow/u);
    assert.equal((await f.ended(f.add('莉央推门而入。'),'normal',slow)).trigger,'arrival');
    assert.equal((await f.ended(f.add('葵起身离开。'),'normal',slow)).trigger,'departure');
    assert.equal((await f.extractor.extractForLatestFloor({force:true})).trigger,'manual');
    assert.equal(f.calls.length,4);
  }
});

test('切片设置、发信前提示和无信号时的场外推进使用同样的分界', async () => {
  const macro = '{{时间切片与场外步频口径}}';
  assert.equal(sliceModeOf({}),'three_slices');
  assert.equal(sliceModeOf({castTimeSliceMode:'旧值'}),'three_slices');
  for (const [mode, sameDayCalls, words] of [
    ['three',1,/3 时间切片.*22:00/su], ['five',2,/5 时间切片.*17:00/su], ['days',1,/06:00 换生活日/u],
  ]) {
    const f = fixture();
    f.settings.castTimeSliceMode = mode;
    const rule = expandPaceRule('前文'+macro+'后文', f.settings);
    assert.match(rule,words);
    assert.doesNotMatch(rule,/\{\{/u);
    f.scene.clockLabel = '08:59';
    await f.ended(f.add('窗外亮起来了。'));
    f.scene.clockLabel = '09:00';
    await f.ended(f.add('窗外依旧明亮。'));
    assert.equal(f.calls.length,sameDayCalls);
    f.scene.dateLabel = '12/07';
    await f.ended(f.add('早餐仍在桌上。'));
    assert.equal(f.calls.length,sameDayCalls+1);
  }
});


test('慢速故事先比较落地时间，三档夜班及 Days 按06:00换日，五档保护午夜短聊',async()=>{
  const normal = (f,clock,day) => f.extractor.onGenerationEnded({
    requestType:'normal',replyTarget:f.add('两人还在聊天。\n<time_loc>Time：'+day+' '+clock+'</time_loc>'),
    worldContext:{preSendPace:{paceSignal:'slow',sliceMode:f.settings.castTimeSliceMode}},
  },{interactive:true});
  for (const [mode,end,day,expect] of [
    ['three_slices','00:30','4月4日',false], ['three_slices','06:00','4月4日',true],
    ['three_slices','01:00','4月5日',true], ['days','00:30','4月4日',false],
    ['days','06:00','4月4日',true], ['five_slices','00:30','4月4日',false],
    ['five_slices','01:01','4月4日',true],
  ]) {
    const f=fixture(); f.settings.castTimeSliceMode=mode;
    f.tracker.getPostReplyCardInfo=f.tracker.readActiveCharacters;
    f.tracker.refresh=()=>assert.fail('已捕获的场景不该重新扫描');
    assert.equal((await normal(f,'23:40','4月3日')).status,'slow_pace');
    const result=await normal(f,end,day);
    assert.equal(result.status,expect?'pending_swipe_confirm':'slow_pace',mode+' '+end);
    assert.equal(f.extractor.getSwipeConfirmState(f.ctx.chat.length-1),expect?'pending':'none');
    assert.equal(f.calls.length,0);
    if (!expect) assert.equal(f.diagnostics.at(-1).message,'慢速剧情推进中 · 场外暂缓更新');
  }
});

test('六个有效 AI 楼层届满再裁决，期间的工具层与重选不计数，前几层事件仍可唤醒',async()=>{
  for (const cause of ['跨段','通联','无变化']) {
    const f=fixture(); f.settings.castOffstageCadenceFloors=6;
    const landed=(text,clock)=>text+'\n<time_loc>Time：4月3日 '+clock+'</time_loc>';
    f.add(landed('安静的书店。','11:30'));
    await f.extractor.extractForLatestFloor({force:true});
    for (let i=1;i<=6;i++) {
      const clock=cause==='跨段' && i>=2 ? '12:05' : '11:45';
      const text=cause==='通联' && i===2 ? '阿莉给我发来一条消息。' : '他们坐在书店里。';
      const replyTarget=f.add(landed(text,clock));
      const meta={requestType:'normal',replyTarget,worldContext:{preSendPace:{paceSignal:'slow',sliceMode:'three_slices'}}};
      const result=await f.extractor.onGenerationEnded(meta,{interactive:true});
      const due=i===6 && cause!=='无变化';
      assert.equal(f.extractor.getSwipeConfirmState(replyTarget.floorIndex),due?'pending':'none',cause+' '+i);
      assert.equal(f.calls.length,1);
      if (due) {
        assert.equal(result.trigger,cause==='通联'?'contact':'period');
        assert.equal((await f.extractor.confirmSwipeFloor(replyTarget.floorIndex)).status,'updated');
        assert.equal(f.calls.length,2);
      }
      if (i===3) {
        const row=f.ctx.chat.at(-1);
        const edited=row.mes.replace('他们坐在书店里','他们依旧坐在书店里');
        row.swipes.push(edited); row.swipe_id=1; row.mes=edited;
        await f.extractor.onGenerationEnded({...meta,requestType:'swipe',replyTarget:f.target()},{interactive:true});
      }
      f.ctx.chat.push({role:'tool',content:'阿莉到了。'});
    }
  }
});

test('慢一步仅在下次发信结算相同已落地分支，平常新生成不会取消，已改文则丢弃',async()=>{
  for (const edit of [false,true]) {
    const f=fixture(); f.settings.castOffstageSettlement='next_send';
    const replyTarget=f.add('阿莉走进了房间。');
    const queued=await f.extractor.onGenerationEnded({requestType:'normal',replyTarget},{interactive:true});
    assert.equal(queued.status,'deferred');
    assert.equal(f.calls.length,0);
    assert.equal(f.extractor.getSwipeConfirmState(replyTarget.floorIndex),'none');
    if (edit) f.ctx.chat.at(-1).mes='另一个版本。';
    f.ctx.chat.push({role:'user',content:'他们留在店里。'});
    const settlement=f.extractor.onNextUserSend();
    f.extractor.cancelForGeneration();
    const result=await settlement;
    assert.equal(f.calls.length,edit?0:1);
    assert.equal(result.status,edit?'none':'updated');
    assert.equal((await f.extractor.onNextUserSend()).status,'none');
    if (edit) assert.equal(f.diagnostics.at(-1).code,'stale_ticket');
  }
});

test('确认栏只属于当前分支，未点便发信会收起并从上次实算合并，更新名单不含静默角色',async()=>{
  const f=fixture(), interactive=async(clock,prose)=>f.extractor.onGenerationEnded({requestType:'normal',
    replyTarget:f.add(prose+'\n<time_loc>Time：4月3日 '+clock+'</time_loc>')},{interactive:true});
  const first=await interactive('11:30','三个人坐在书店。');
  assert.equal(first.trigger,'initial');
  const index=first.floorIndex;
  assert.deepEqual(f.extractor.getSwipeConfirmView(index),{state:'pending',reason:'首次建立角色位置',names:[]});
  const settling=f.extractor.confirmSwipeFloor(index);
  assert.equal(f.extractor.getSwipeConfirmView(index).state,'generating');
  await settling;
  assert.deepEqual(f.extractor.getSwipeConfirmView(index).names,['葵','莉央']);
  const next=await interactive('13:00','几个人仍在聊天。');
  assert.equal(next.trigger,'period');
  f.ctx.chat.push({role:'tool',content:'工具发送通知。'},{role:'user',content:'还在聊。'});
  assert.equal((await f.extractor.onNextUserSend()).status,'merged');
  assert.equal(f.extractor.getSwipeConfirmView(next.floorIndex),null);
  assert.equal(f.calls.length,1);
  const latest=await interactive('11:40','场景回到上午。');
  assert.equal(latest.trigger,'period');
  assert.equal(f.extractor.getSwipeConfirmView(latest.floorIndex).state,'pending');
  assert.equal(f.extractor.getSwipeConfirmView(index),null);
});

test('慢一步只认送出前选中的上一正文分支，旧的其他楼和工具尾巴都不会抢结算',async()=>{
  const f=fixture(); f.settings.castOffstageSettlement='next_send';
  const original = f.add('阿莉走进房间。'), index=original.floorIndex, row=f.ctx.chat[index];
  const schedule=(replyTarget)=>f.extractor.onGenerationEnded({requestType:'swipe',replyTarget},{interactive:true});
  await schedule(original);
  row.mes='阿莉给我打来了电话。'; row.swipes.push(row.mes); row.swipe_id=1;
  await schedule(f.target());
  row.mes=row.swipes[0]; row.swipe_id=0;
  f.ctx.chat.push({role:'tool',content:'工具层'},{role:'user',content:'继续'});
  const outcome=await f.extractor.onNextUserSend();
  assert.equal(outcome.floorIndex,index);
  assert.equal(outcome.trigger,'arrival');
  assert.match(row.swipes[0],/<ljworld_cast>/u);
  assert.doesNotMatch(row.swipes[1],/<ljworld_cast>/u);
  assert.equal(f.extractor.getSwipeConfirmView(index),null);
  const queued=await schedule(f.add('阿莉推门而入。'));
  const newer=f.add('葵给阿莉发来一条短信。');
  await schedule(newer);
  f.ctx.chat.push({role:'user',content:'接着聊'});
  assert.equal((await f.extractor.onNextUserSend()).floorIndex,newer.floorIndex);
  assert.doesNotMatch(f.ctx.chat[queued.floorIndex].mes,/<ljworld_cast>/u);
  assert.equal(f.calls.length,2);
});

test('自由历法按真实叙事与旧跨度判断，三楼备用还要满足玩家N，真实时名和语义慢聊分别处理',async()=>{
  const f=fixture(); f.tracker.getPostReplyCardInfo=f.tracker.readActiveCharacters;
  f.settings.preSendSemanticMode='off';
  const push=(time,text,extra={})=>{
    const replyTarget=f.add('<time_loc>Time：'+time+'</time_loc>'+text);
    return f.extractor.onGenerationEnded({requestType:'normal',replyTarget,worldContext:{calendarMode:'stage',...extra}},{interactive:true});
  };
  const first=await push('红月·第一钟','他们正在读书。');
  await f.extractor.confirmSwipeFloor(first.floorIndex);
  assert.equal((await push('红月·第一钟','她说：“数日后，约在湖边。”')).trigger,'local');
  assert.equal((await push('红月·第二钟','他们依然读书。')).trigger,'period');
  await f.extractor.confirmSwipeFloor(f.ctx.chat.length-1);
  assert.equal((await push('红月·第二钟','入夜，河灯亮起。')).trigger,'period');
  await f.extractor.confirmSwipeFloor(f.ctx.chat.length-1);
  for (const signal of ['cross_period','cross_day','long_skip']) {
    const frame=await push('红月·第二钟','他们抬起头。',{preSendPace:{span_signal:signal}});
    assert.equal(frame.trigger,'period',signal);
    await f.extractor.confirmSwipeFloor(frame.floorIndex);
  }
  f.settings.castOffstageCadenceFloors=4;
  for (let i=1;i<=4;i++) {
    const frame=await push('红月·第二钟','他们翻了一页。');
    assert.equal(frame.trigger,i===4?'free_cadence':'local');
  }
  await f.extractor.confirmSwipeFloor(f.ctx.chat.length-1);
  for (let i=0;i<5;i++) {
    assert.equal((await push('红月·第二钟','他们继续翻页。',{preSendPace:{paceSignal:'slow'}})).trigger,'local');
  }
});

test('自由历法以已落地叙事纠正 slow，未来约定仍安静，未满 N 的跨日留到检查楼',async()=>{
  const f=fixture(); f.tracker.getPostReplyCardInfo=f.tracker.readActiveCharacters;
  f.add('<time_loc>Time：红月·夜钟</time_loc>旗杆立在门边。');
  await f.extractor.extractForLatestFloor({force:true});
  const push=(body,sentUserInput='继续。')=>f.extractor.onGenerationEnded({
    requestType:'normal',replyTarget:f.add('<time_loc>Time：红月·夜钟</time_loc>'+body),
    worldContext:{calendarMode:'stage',sentUserInput,preSendPace:{paceSignal:'slow',sliceMode:'three_slices'}},
  },{interactive:true});
  for (const body of ['她说：“三天后，再来这里吧。”','她想起三天后的约定。','三天后，我们再来取货吧。',
    '三天后，他会在这里吗？','时钟声好像三天后才止息。']) {
    assert.equal((await push(body,'三天后，我们再来。')).trigger,'local',body);
  }
  const next=await push('三天后，守门人换上了新旗。');
  assert.equal(next.trigger,'period');
  await f.extractor.confirmSwipeFloor(next.floorIndex);
  f.settings.castOffstageCadenceFloors=3;
  assert.equal((await push('三日后，钟楼换了旗。')).trigger,'local');
  assert.equal((await push('风吹动旗帜。')).trigger,'local');
  assert.equal((await push('旗帜落下。')).trigger,'period');
});

test('已登记角色的本轮语义会面信号等满 N 再确认，未登记的人名不会触发',async()=>{
  const f=fixture();f.settings.castOffstageCadenceFloors=3;
  f.add('会议开始。'); await f.extractor.extractForLatestFloor({force:true});
  const fill=(i,interactions)=>f.extractor.onGenerationEnded({requestType:'normal',replyTarget:f.add('他们静坐。'),
    worldContext:{preSendPace:{paceSignal:'slow'},castInteractions:interactions}},{interactive:true});
  await fill(1,[{name:'阿莉',kind:'reunion'}]); await fill(2,[]);
  const result=await fill(3,[]);
  assert.equal(result.trigger,'arrival');
  await f.extractor.confirmSwipeFloor(result.floorIndex);
  for (let i=0;i<4;i++) assert.equal((await fill(i,[{name:'陌生路人',kind:'contact'}])).trigger,'local');
});

test('初次建档忘点时可顺延到下一合格楼；重载保留已更新名单，改文与换候选不冒用旧回执',async()=>{
  const f=fixture(), live=async(text,pace)=>f.extractor.onGenerationEnded({replyTarget:f.add(text),requestType:'normal',
    worldContext:{preSendPace:{paceSignal:pace}}},{interactive:true});
  const initial=await live('他们坐在同一张桌边。','');
  assert.equal(initial.trigger,'initial');
  f.ctx.chat.push({role:'user',content:'继续。'});
  await f.extractor.onNextUserSend();
  assert.equal((await live('他们又聊了一句。','slow')).status,'slow_pace');
  const next=await live('两人坐在桌边。','');
  assert.match(f.extractor.getSwipeConfirmView(next.floorIndex).reason,/顺延合并.*首次/u);
  const outcome=await f.extractor.confirmSwipeFloor(next.floorIndex);
  assert.equal(outcome.trigger,'initial'); assert.equal(f.calls.length,1);
  const clone=fixture();clone.ctx.chat=structuredClone(f.ctx.chat);
  const view=clone.extractor.getSwipeConfirmView(next.floorIndex);
  assert.deepEqual(view,{state:'updated',reason:'顺延合并 · 首次建立角色位置',names:['葵','莉央']});
  const row=clone.ctx.chat[next.floorIndex];
  row.swipe_id=1;row.mes=row.swipes[1]='新候选。';
  assert.equal(clone.extractor.getSwipeConfirmView(next.floorIndex),null);
  row.swipe_id=0;row.mes=row.swipes[0];
  assert.deepEqual(clone.extractor.getSwipeConfirmView(next.floorIndex),view);
  row.mes+='改动。';
  assert.equal(clone.extractor.getSwipeConfirmView(next.floorIndex),null);
});

test('用户点击确认后直接发下一楼，已认可的旧楼仍可结算，后续真实楼继续排队判断',async()=>{
  const f=fixture();
  const first=f.add('阿莉走进了店里。');
  await f.extractor.onGenerationEnded({replyTarget:first,requestType:'normal'},{interactive:true});
  const started=Promise.withResolvers(), finish=Promise.withResolvers();
  const paid=f.extractor.confirmSwipeFloor(first.floorIndex,()=>{started.resolve();return finish.promise});
  await started.promise;
  f.ctx.chat.push({role:'user',content:'他们坐下。'});
  f.extractor.cancelForGeneration();
  await f.extractor.onNextUserSend();
  const second=f.add('他们还在闲聊。');
  const later=f.extractor.onGenerationEnded({replyTarget:second,requestType:'normal',
    worldContext:{preSendPace:{paceSignal:'slow'}}},{interactive:true});
  finish.resolve({content:f.response.text});
  assert.equal((await paid).status,'updated');
  assert.equal((await later).trigger,'local');
  assert.match(f.ctx.chat[first.floorIndex].mes,/<ljworld_cast>/u);
});

test('已有待办时切换结算时机立即生效，慢一步重载后只按已选楼原有触发条件补判',async()=>{
  const f=fixture(); f.settings.castOffstageSettlement='next_send';
  const target=f.add('阿莉给我发来短信。');
  await f.extractor.onGenerationEnded({requestType:'normal',replyTarget:target},{interactive:true});
  assert.equal(f.extractor.getSwipeConfirmView(target.floorIndex),null);
  f.settings.castOffstageSettlement='confirm';
  assert.equal(f.extractor.getSwipeConfirmView(target.floorIndex).state,'pending');
  f.settings.castOffstageSettlement='next_send';
  f.ctx.chat.push({role:'user',content:'继续。'});
  assert.equal((await f.extractor.onNextUserSend()).trigger,'contact');
  assert.equal(f.calls.length,1);
  for (const n of [0,6]) {
    const fresh=fixture();
    fresh.settings.castOffstageSettlement='next_send'; fresh.settings.castOffstageCadenceFloors=n;
    fresh.add('阿莉走进房间。'); // Reloaded selected floor has no pending in-memory request.
    fresh.ctx.chat.push({role:'tool',content:'工作中'},{role:'user',content:'刚送出'});
    const result=await fresh.extractor.onNextUserSend();
    assert.equal(result.trigger || result.status,n?'cadence_wait':'arrival');
    assert.equal(fresh.calls.length,n?0:1);
    assert.equal((await fresh.extractor.onNextUserSend()).status,'none');
  }
});

test('自由历法时刻不明时，当轮跨段、跨日与长跳信号也能推进', async () => {
  const f = fixture(0,undefined,{data:{workCalendarBase:'free'}});
  f.scene.clockLabel = '暮鼓初响';
  f.scene.dateLabel = '星历霜月';
  f.settings.preSendSemanticMode = 'light';
  await f.ended(f.add('卫兵守着门。'));
  for(const paceSignal of ['slice_shift','day_jump','long_jump']) {
    const worldContext = {preSendPace:{paceSignal,sliceMode:'three'}};
    assert.equal((await f.ended(f.add('卫兵依然守着门。'),'normal',worldContext)).trigger,'period');
  }
  assert.equal(f.calls.length,4);
});

test('继续同一楼已有定位签时，新增正文仍能更新当前分支且只留一份签',async()=>{
  const f=fixture(0);
  await f.ended(f.add('葵走到门边。'));
  const row=f.ctx.chat.at(-1), before=row.mes;
  row.mes+= '\n莉央推开门，走进了房间。';
  await f.ended(f.target(before),'continue');
  assert.equal(f.calls.length,2);
  assert.equal((row.mes.match(/<ljworld_cast>/gu)||[]).length,1);
  assert.ok(row.mes.includes('莉央推开门，走进了房间。'));
  assert.equal(row.mes,row.swipes[0]);
});

test('续写换签只去标签及原追加的换行，旧楼空格、空行、当前分支和显示文本保真',()=>{
  const old = '<ljworld_cast>\n葵 | 在场\n</ljworld_cast>';
  const next = '<ljworld_cast>\n葵 | 同行\n</ljworld_cast>';
  const before = '  开场  \r\n\n', after = '\n\n第二段  \t';
  const original = before+'\n'+old+after;
  const row = {mes:original, swipe_id:1, swipes:['另一分支',original],extra:{display_text:original}};
  upsertFloorMessageCastTag(row,next);
  assert.equal(row.mes,before+after+'\n'+next);
  assert.deepEqual(row.swipes,['另一分支',row.mes]);
  assert.equal(row.extra.display_text,row.mes);
  upsertFloorMessageCastTag(row,next);
  assert.equal(row.mes,before+after+'\n'+next);
});

test('异步取材时换聊天或把同楼换成同文新分支，不唤醒副AI或改动新目标',async()=>{
  for (const replace of [f=>{f.ctx.chatId='另一个聊天';}, f=>{f.ctx.chat[1]={...f.ctx.chat[1]};}]) {
    const f=fixture(), reply=f.add('原分支正文');
    let release, started;
    const waiting = new Promise(r=>{started=r;});
    f.tracker.readActiveCharacters = () => new Promise(r=>{release=r;started();});
    const job = f.ended(reply);
    await waiting;
    replace(f);
    release({anchoredCharacters:[]});
    assert.equal((await job).status,'stale_floor');
    assert.equal(f.calls.length,0);
    assert.equal(f.ctx.chat[1].mes,'原分支正文');
  }
});

test('唤醒时按人附真实目录、当轮渲染世界书、数据库总结与差分轨迹，公开正文只给一次',async()=>{
  const anchor={id:'home',name:'公寓',parentId:'arcade',kind:'venue'};
  const shop={id:'shop',name:'朝风书店',kind:'venue',type:'书店'};
  const arcade={id:'arcade',name:'南街商店街',kind:'facility'};
  const catalog={get:id=>({home:anchor,shop,arcade}[id]),resolve:async id=>({home:anchor,shop,arcade}[id]),
    search:async q=>q.includes('公寓')?[anchor]:[], browseParent:async e=>e.parentId,
    browseChildren:async id=>id==='arcade'?[anchor,shop]:[],navigationPath:async()=>[]};
  const f=fixture(0,catalog);
  f.ctx.chat.push({is_user:false,mes:'隐藏旧楼',is_system:true,extra:{memory:'隐藏总结'}});
  await f.ended(f.add('上一轮已见叙事。'));
  f.ctx.chat.at(-1).extra={memory:'既有剧情短摘要'};
  const text='莉央走进房间。\n\n独有最新正文\n';
  await f.ended(f.add(text),'normal',{progressionInput:'本轮推进',databaseSummary:'数据库当轮总结',activatedLore:[
    {world:'取材书',uid:42,title:'关系',content:'已经渲染的关系正文'}],targetedStatus:{name:'莉央',location:'南门',status:'关心葵'}});
  const messages=f.calls[1], all=messages.map(m=>m.content).join('\n');
  for (const s of ['<recent_trails>','葵','朝风书店','莉央','取材书','42','已经渲染的关系正文','本轮推进','数据库当轮总结','南门','关心葵']) assert.ok(all.includes(s),s);
  for (const excluded of ['隐藏旧楼','隐藏总结','上一轮已见叙事','既有剧情短摘要']) assert.ok(!all.includes(excluded),excluded);
  assert.equal(all.split('独有最新正文').length,2);
  assert.match(all,/<public_scene>[\s\S]*莉央走进房间[\s\S]*独有最新正文[\s\S]*<\/public_scene>/u);
});

test('右滑确认和手动重算复用对应分支已渲染的资料',async()=>{
  const f=fixture(), one=f.add('第一分支'), row=f.ctx.chat.at(-1);
  await f.ended(one,'swipe',{databaseSummary:'甲分支当轮资料'});
  row.mes='第二分支';row.swipes.push(row.mes);row.swipe_id=1;
  await f.ended(f.target(),'swipe',{databaseSummary:'乙分支当轮资料'});
  row.mes=row.swipes[0];row.swipe_id=0;
  await f.extractor.confirmSwipeFloor(one.floorIndex);
  await f.extractor.extractForLatestFloor({force:true});
  for(const req of f.calls) {
    const body=req.map(m=>m.content).join('\n');
    assert.ok(body.includes('甲分支当轮资料')&&!body.includes('乙分支当轮资料'));
  }
  assert.equal(f.calls.length,2);
});

test('回复后无法重扫时，在副请求中明确世界书和纪要来自主请求',async()=>{
  const f=fixture();
  await f.ended(f.add('葵推开书店的门。'),'normal',{postReplyLoreStatus:'captured',
    activatedLore:[{world:'角色书',uid:2,title:'约定',content:'约在门前'}],databaseSummary:'先前确认的约定'});
  assert.equal(f.calls.length,1);
  const text=f.calls[0].map(message=>message.content).join('\n');
  assert.match(text,/主请求已确认的世界书：角色书/u);
  assert.match(text,/主请求已确认的数据库纪要】\n先前确认的约定/u);
  assert.equal(f.diagnostics.at(-1)?.code,'post_reply_lore');
});

test('正式故事时间读取器按三切片判断区间末端，22:00 换段，午夜继续同一夜班',async()=>{
  const data=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const engine=createBaselineEngine(data), f=fixture();
  const read=chat=>resolveCurrentMainScene({chat,engine});
  f.tracker.resolveSceneForChat=read;
  f.tracker.refresh=async()=>Object.assign(f.scene,await read(f.ctx.chat));
  for(const [clock,endpoint,expected] of [['16:05','16:05',1],['16:10 → 16:40','16:40',1],['16:45 → 17:55','17:55',1],
    ['21:55 → 22:15','22:15',2],['23:55 → 00:15','00:15',2]]) {
    await f.ended(f.add('雨还在下。\n<time_loc>\nTime：2026年12月09日 周三 '+clock+' 小雨\nLocation：东京都·东京站\n</time_loc>'));
    assert.equal(f.scene.clockLabel,endpoint);
    assert.equal(f.calls.length,expected,clock);
  }
});

test('副AI虚构店：只命中真实父街则落在父街；无匹配沿用上次实证位置，否则待定，均去掉虚构活动',async()=>{
  const rows=[
    {id:'street',name:'南街商店街',kind:'facility'},
    {id:'home',name:'公寓',kind:'venue',adminNodes:[{kind:'ward',name:'杉并区'}]},
    {id:'real',name:'朝风书店',kind:'venue',searchAliases:['朝风本屋']},
  ];
  const catalog={get:id=>rows.find(r=>r.id===id),resolve:async id=>rows.find(r=>r.id===id),
    search:async query=>rows.filter(r=>[r.name,...(r.searchAliases||[])].some(n=>query.includes(n)))};
  const f=fixture(0,catalog);
  const cards = await f.tracker.readActiveCharacters();
  f.tracker.readActiveCharacters = async () => ({anchoredCharacters:[...cards.anchoredCharacters,{name:'遥'},{name:'燕'}]});
  await f.ended(f.add('故事开场。'));
  f.response.text='<ljworld_cast>\n葵 | 南街商店街·无敌虚构零食铺 | 正在无敌虚构零食铺买糖\n莉央 | 月球幻影店 | 修太空船\n小律 | 我造的门店 | 买幽灵票\n遥 | 朝风本屋 | 给朋友挑书\n燕 | 同行 | 跟着我\n</ljworld_cast>';
  const result=await f.ended(f.add('小律给我发来一封邮件。'));
  assert.deepEqual(result.rows.map(r=>[r.name,r.rawPlace,r.status]),[
    ['葵','南街商店街',''],['莉央','杉并区·公寓',''],['律','位置未明',''],['遥','朝风书店','给朋友挑书'],['燕','同行','跟着我']]);
  for(const bad of ['无敌虚构零食铺','月球幻影店','修太空船','幽灵票']) assert.ok(!result.tagBlock.includes(bad),bad);
});

test('隐式跨午夜、显式结束日期、24时及跨年均只进一天：实际副AI消息内的日期星期与时钟一致',async()=>{
  const data=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const engine=createBaselineEngine(data);
  for (const [field,expected] of [
    ['2026年12月09日 周三 23:45 → 00:15','12/10 周四 · 00:15'],
    ['2026年12月09日 周三 23:45 → 24:15','12/10 周四 · 00:15'],
    ['2026年12月09日 周三 23:45 → 2026年12月10日 周四 00:15','12/10 周四 · 00:15'],
    ['2026年12月10日 周四 00:15','12/10 周四 · 00:15'],
    ['2026年12月31日 周四 23:45 → 00:15','01/01 周五 · 00:15'],
  ]) {
    const f=fixture(0,undefined,engine),read=chat=>resolveCurrentMainScene({chat,engine});
    f.tracker.resolveSceneForChat=read;f.tracker.refresh=async()=>Object.assign(f.scene,await read(f.ctx.chat));
    await f.ended(f.add('正文。\n<time_loc>\nTime：'+field+' 小雨\nLocation：东京都·东京站\n</time_loc>'));
    assert.ok(f.calls[0].map(m=>m.content).join('\n').includes(expected),field);
  }
});

test('结算途中改选祖先楼，同文同号的后楼也不能接收旧角色资料',async()=>{
  const f=fixture();
  const earlier=f.add('甲分支的开场');
  const target=f.add('后续正文一样');
  f.tracker.timelineKey=()=>String(f.ctx.chat[earlier.floorIndex].swipe_id+1);
  const entered=Promise.withResolvers(),resume=Promise.withResolvers();
  const run=f.extractor.extractForLatestFloor({force:true,senderOverride:async()=>{
    entered.resolve();await resume.promise;return {content:f.response.text};
  }});
  await entered.promise;
  f.ctx.chat[earlier.floorIndex].swipe_id=1;
  resume.resolve();
  assert.equal((await run).status,'stale_floor');
  assert.equal(f.ctx.chat[target.floorIndex].mes,'后续正文一样');
  assert.match(f.diagnostics.at(-1).message,/剧情分支/u);
});

test('真实账本拦下旧祖先的同文后楼，并允许重新生成后的新分支',async()=>{
  const f=fixture();
  const a=f.add('第一种开场'), b=f.add('莉央发来一条短信。');
  const ledger=createCastFloorTracker({getContext:()=>f.ctx,persistSubSnapshots:false});
  for(const field of ['timelineKey','timelineSelection','isTimelineFloor','recordSubApiFloorCast','getSubApiFloorSnapshot'])
    f.tracker[field]=ledger[field];
  const settle=()=>f.extractor.extractForLatestFloor({force:true});
  const first = await settle();
  assert.equal(f.calls.length,1,JSON.stringify(first));
  const parent=f.ctx.chat[a.floorIndex], child=f.ctx.chat[b.floorIndex];
  parent.swipes.push('另一种开场'); parent.swipe_id=1; parent.mes=parent.swipes[1];
  ledger.syncTimeline({mutation:'swipe',index:a.floorIndex});
  assert.equal((await settle()).status,'stale_floor');
  assert.equal(f.calls.length,1);
  assert.equal(ledger.getSubApiFloorSnapshot(b.floorIndex),null);
  child.swipes.push('莉央发来一条短信。'); child.swipe_id=1; child.mes=child.swipes[1];
  ledger.syncTimeline({mutation:'swipe',index:b.floorIndex});
  await settle();
  assert.equal(f.calls.length,2);
  assert.ok(ledger.getSubApiFloorSnapshot(b.floorIndex)?.rows?.length);
});
