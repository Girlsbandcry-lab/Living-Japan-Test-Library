import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as settle} from 'node:timers/promises';
import {createSession} from '../src/session.js';
import {mountDiagnostics} from '../ui/diagnostics.js';
import {diagnosticTargetReasons} from '../ui/diagnostic-target.js';

async function fixture(t) {
  const previous=globalThis.document,fields=new Map(),events=new Map(),notices=[],reads=[];
  const box={value:'草稿甲'},chat=[{is_user:false,mes:'旧楼'}];
  const field=id=>{
    if(!fields.has(id))fields.set(id,{innerHTML:'',querySelector:()=>null,classList:{toggle(){}},
      addEventListener(name,fn){this[name]=fn;}});
    return fields.get(id);
  };
  globalThis.document={querySelector:()=>null,getElementById:id=>id==='send_textarea'?box:field(id)};
  t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;});
  const settings={historyDepth:2}, store={read:()=>({revision:1,settings})};
  let macro,hold;
  const context={chat,eventSource:{on:(k,f)=>events.set(k,f)},registerMacro:(_,handler)=>{macro=handler;}};
  const engine={
    data:{macroName:'livingjapan',settingsKey:'settings',packages:[]},normalizeSettings:s=>s,
    normalizeTextOverrides:()=>({}),normalizeUIPreferences:()=>({}),requestGate:()=>({allowed:true}),
    runEngine(input){
      const name=input.at(-1)?.mes || '无';
      return {prompt:'测试提示',packageIds:[],diagnostics:{placeMatch:{directPlaceIds:['site'],matches:[{id:'site',displayName:name}]}}};
    },
  };
  const prepareUserData=Object.assign(()=>false,{async prepareRequest(input,_,opts){
    if(opts.requestType==='preview'){
      reads.push(input.at(-1)?.mes);
      if(hold){const gate=hold;hold=null;await gate;}
    }
    return {};
  }});
  const session=createSession({context,store,engine,prepareUserData});
  await session.start();
  t.after(()=>session.stop());
  const state={},ui={layout:'desktop',esc:String,engine,state,notify:m=>notices.push(m),bridge:{catalog:{},store,state,session}};
  const diagnostic=mountDiagnostics(ui);
  const show=()=>{diagnostic.render();diagnostic.onShow();};
  const click=dataset=>field('ljDiagnosticsPage').click({target:{closest:selector=>selector.includes('data-lj-diag-record')?{dataset}:null}});
  return {box,chat,settings,session,diagnostic,reads,notices,click,show,
    top(){diagnostic.prepareTopNavResults();show();},
    reopen(){diagnostic.activateLayout();show();},
    pause(){let release;hold=new Promise(resolve=>{release=resolve;});return {release};},
    async capture(){await events.get('GENERATION_AFTER_COMMANDS')('normal');macro();return session.runtime.getLastActualInjection();},
    content:()=>field('check11Content').innerHTML,kind:()=>state.diagnosticUi.recordKind};
}

test('重开只更新已改变的草稿或聊天，同楼等长改字可见，筛选留在原处，顶栏恢复会带出',async t=>{
  const f=await fixture(t);
  f.top();await settle();
  assert.deepEqual(f.reads,['草稿甲']);
  await f.click({ljDiagFilter:'all'});
  f.diagnostic.suspendLayout();f.box.value='草稿乙';f.reopen();await settle();
  assert.deepEqual(f.reads,['草稿甲','草稿乙']);
  assert.match(f.content(),/草稿乙/);
  assert.match(f.content(),/data-lj-diag-filter="all" class="on"/);
  f.diagnostic.suspendLayout();f.reopen();f.top();await f.click({ljDiagRecord:'preview'});await settle();
  assert.equal(f.reads.length,2);
  assert.match(f.content(),/data-lj-diag-filter="injected" class="on"/);
  f.diagnostic.suspendLayout();f.box.value='';f.reopen();await settle();
  f.chat[0].mes='新楼';f.top();await settle();
  assert.deepEqual(f.reads.slice(2),['旧楼','新楼']);
  f.chat[0].mes='改楼';await f.click({ljDiagRecord:'preview'});await settle();
  assert.match(f.content(),/改楼/);
  f.box.readOnly=true;f.box.value='只读输入';f.top();await settle();
  assert.equal(f.reads.length,5);
  assert.equal(await f.diagnostic.refreshPreviewOnReturn(),true);
  assert.equal(f.reads.length,6);
});

test('关窗换输入并实际展开后重开仍在当前预览，不覆盖上轮或日历，快速连续进入只重算一次',async t=>{
  const f=await fixture(t);
  f.top();await settle();
  f.diagnostic.suspendLayout();f.box.value='新草稿';f.chat.push({is_user:true,mes:'实发楼'});
  const actual=await f.capture();
  assert.equal(actual.status,'expanded');
  f.reopen();f.show();await f.click({ljDiagRecord:'preview'});await settle();
  assert.equal(f.kind(),'preview');assert.match(f.content(),/新草稿/);
  assert.deepEqual(f.reads,['草稿甲','新草稿']);
  f.diagnostic.suspendLayout();f.box.value='';f.reopen();await settle();
  assert.match(f.content(),/实发楼/);
  f.top();assert.equal(f.kind(),'actual');
  f.diagnostic.suspendLayout();f.box.value='再换';f.reopen();await settle();
  assert.equal(f.kind(),'actual');assert.equal(f.reads.length,3);
  f.diagnostic.openCalendarTrial({diagnostics:{placeMatch:{directPlaceIds:['a'],matches:[{id:'a',displayName:'沙盘地点'}]}}});
  f.diagnostic.suspendLayout();f.box.value='另一个草稿';f.reopen();await settle();
  assert.equal(f.kind(),'calendar');assert.match(f.content(),/沙盘地点/);
  assert.equal(f.reads.length,3);
  f.top();await settle();
  assert.equal(f.kind(),'preview');assert.match(f.content(),/另一个草稿/);
  assert.deepEqual(f.session.runtime.getLastActualInjection(),actual);
});

test('旧试算未返回时重开并切换记录，过时结果不发布，不把日历或上轮切回预览',async t=>{
  const f=await fixture(t),gate=f.pause();
  f.top();f.diagnostic.suspendLayout();f.box.value='新草稿';f.reopen();
  await f.click({ljDiagRecord:'actual'});gate.release();await settle();
  assert.equal(f.kind(),'actual');
  assert.equal(f.session.runtime.getLastPreview(),null);
  assert.deepEqual(f.notices,[]);
  await f.click({ljDiagRecord:'preview'});await settle();
  assert.match(f.content(),/新草稿/);
  const second=f.pause();
  f.box.value='另一个草稿';f.top();f.show();
  f.diagnostic.openCalendarTrial({diagnostics:{}});second.release();await settle();
  assert.equal(f.kind(),'calendar');assert.equal(f.reads.length,3);
});

test('旧试算未完时两度重开只补最后一次，略过禁读草稿，快览转入诊断不重复试算',async t=>{
  const f=await fixture(t),gate=f.pause();
  f.top();
  for(const value of ['待换草稿','最后草稿']){
    f.diagnostic.suspendLayout();f.box.value=value;f.reopen();
  }
  gate.release();await settle();
  assert.deepEqual(f.reads,['草稿甲','最后草稿']);
  assert.match(f.content(),/最后草稿/);
  f.settings.skipUserLocationInput=true;
  f.diagnostic.settingsChanged(true);await settle();
  f.box.value='不要读取';f.diagnostic.suspendLayout();f.reopen();await settle();
  assert.deepEqual(f.reads,['草稿甲','最后草稿','旧楼']);
  f.settings.skipUserLocationInput=false;f.box.value='聊天速览';
  await f.session.preview();
  f.diagnostic.openChatPreview();f.show();await settle();
  assert.equal(f.reads.length,4);assert.match(f.content(),/聊天速览/);
  f.box.value='设置里静默查看';
  await f.session.preview(undefined,{silent:true});
  assert.equal(f.session.runtime.getLastPreview().diagnostics.placeMatch.matches[0].displayName,'聊天速览');
  f.show();await settle();
  assert.equal(f.reads.length,6);assert.match(f.content(),/设置里静默查看/);
});

test('查指定地点只使用自己的拒绝证据，已定位、上级、同名和无证据分开说',()=>{
  const id='10001',place={id,name:'晒星台'};
  const why=(match,kind='preview')=>diagnosticTargetReasons({place},{diagnostics:{placeMatch:{directPlaceIds:[],...match}}},kind,[]).flat().join(' ');
  const rejection=(reason='administrative_context_missing')=>({id,reason,trigger:'晒星台'});
  const rejected={administrativeRejections:[rejection()]};
  assert.match(why(rejected),/晒星台.*行政区/);
  assert.match(why({...rejected,directPlaceIds:['20002']} ,'actual'),/晒星台.*行政区/);
  assert.match(why({administrativeRejections:[rejection('administrative_context_mismatch')],activeAdministrativeContext:{name:'别区'}}),/不符|不一致/);
  assert.match(why({suppressedMatches:[{id,suppressionReason:'place_administration_missing'}]}),/未登记|没有登记/);
  assert.match(why({ambiguousPlaceIds:[id,'20002']}),/同名/);
  assert.match(why({ambiguousPlaceIds:[id,'20002'],boardFolders:true}),/地域名|上级名/);
  assert.doesNotMatch(why({...rejected,directPlaceIds:[id]}),/未带出|行政区|没有识别/);
  assert.match(why({...rejected,addressPrefixes:[{id}]}),/定位到了下级/);
  assert.doesNotMatch(why({stopReason:'administrative_context_missing',administrativeRejections:[{...rejection(),id:'20002'}]}),/晒星台|行政区/);
});
