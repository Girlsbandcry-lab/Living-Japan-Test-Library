import assert from 'node:assert/strict';
import test from 'node:test';
import {buildAreaSuggestionMessages,suggestCharacterLargeAreas} from '../src/cast-anchor-area-suggestion.js';
import {prepareCandidateBatch,proposeCharacterAnchorCandidates} from '../src/cast-anchor-candidates.js';
import {createAnchorBudgetSource, createAnchorBudgetDisplay, anchorBudgetButton} from '../src/cast-anchor-request-budget.js';
import {prepareSubApiMessages} from '../src/sub-api-client.js';
import {estimateEntryTokens} from '../src/cast-character-reader.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('为角色估算实际预设排列后的整条请求，重复发送复用目录，单人要求变化后重新取材',async()=>{
  const api={presetFrame:{mode:'off'},promptPostprocess:'strict'};
  const area={areaKey:'A',code:'A01',label:'测试区域',kind:'flat_bucket',
    entity:{id:'A',name:'测试区域',livingAreaRole:'small'},directLeaves:[]};
  const catalog={browsePage:async()=>({items:[]})};
  const opts={settings:{},cards:[],worldEntries:[{title:'共同设定',content:'送达的世界资料'}],characterEntries:[],
    selectedAreas:[area],catalog,targetCharacters:[{name:'学生',profile:'上学打工',boundAreaKeys:['A']}],userFeedback:'书店'};
  let builds=0;
  const source=createAnchorBudgetSource({areaRequestInput:()=>opts,candidateRequestInput:()=>opts,buildAreaSuggestionMessages,
    prepareCandidateBatch:async input=>{builds++;return prepareCandidateBatch(input);},context:()=>null,config:()=>api});
  const step2=await source.previewRequest('areas');
  assert.deepEqual(step2.messages,prepareSubApiMessages(buildAreaSuggestionMessages(opts),null,api));
  assert.match(step2.messages.map(x=>x.content).join(' '),/送达的世界资料/);
  assert.equal(step2.tokens,step2.messages.reduce((n,m)=>n+estimateEntryTokens(m.content)+4,0));
  const step3=await source.previewRequest('places');
  const reused=await source.candidateBatch(opts);
  assert.deepEqual(step3.messages,prepareSubApiMessages(reused.messages,null,api));assert.equal(builds,1);
  opts.userFeedback='酒店';const changed=await source.previewRequest('places');assert.equal(builds,2);
  assert.match(changed.messages.map(x=>x.content).join(' '),/酒店/);
  opts.selectedAreas=[{...area,directLeaves:[{id:'new-shop',name:'桔灯书屋'}]}];
  const updated=await source.previewRequest('places');
  assert.match(updated.messages.map(x=>x.content).join(' '),/桔灯书屋/u);
  assert.equal(builds,3,'同名片区的地点清单刷新后须按最新目录重新估算');
  opts.selectedAreas=[];assert.deepEqual(await source.previewRequest('places'),{messages:[],tokens:0});
});

test('两步选址按来源发资料，保留世界书原文；可选摘录和玩家偏好各只发送一次',async()=>{
  const raw=' \t{{user}}\r\n' + '留'.repeat(7001) + '\u00a0 ';
  const sample={bookName:'来源书',uid:0,title:'日程',content:raw};
  const ctx={chat:[{is_user:true,mes:'主聊只读原文 {{user}}'}], substituteParams(){throw Error('正文不得展开宏');}};
  const area={areaKey:'a',code:'A01',label:'测试地区',kind:'flat_bucket',entity:{id:'a',name:'地区'},directLeaves:[]};
  const first={includeStory:true,worldEntries:[sample],characterEntries:[],cards:[{name:'测试人',description:raw}],
    includeCardBio:true, selectedAreas:[area],userHint:'只为这名人物安排'};
  const api={presetFrame:{mode:'off'},promptPostprocess:'default'};
  const msgs=prepareSubApiMessages(buildAreaSuggestionMessages(first),ctx,api);
  const source = msgs.find(m=>m.content.includes('\n</area_catalog>')).content;
  const part = (text,tag) => text.split('<'+tag+'>')[1]?.split('</'+tag+'>')[0]?.trim();
  assert.ok(source.split('</world_lore>')[0].includes('来源书 · UID 0）\n'+raw));
  assert.ok(source.split('<character_profiles>')[1].split('</character_profiles>')[0].includes('角色描述：\n'+raw));
  assert.equal(part(source,'story_excerpt'),'[用户] 主聊只读原文 {{user}}');
  assert.equal(part(source,'user_override'),first.userHint);
  assert.equal(msgs.map(m=>m.content).join('').split(first.userHint).length,2);
  assert.equal(part(source,'fictional_stage'),undefined);
  const batch=await prepareCandidateBatch({catalog:{browsePage:async()=>({items:[]})},selectedAreas:[area],
    targetCharacters:[{name:'甲',preference:'办公室',boundAreaKeys:['a']}],dossierSlots:{world_lore:raw,character_profiles:'勾选人物原设'},
    userFeedback:'全局要求'});
  const candidates=prepareSubApiMessages(batch.messages,ctx,api);
  const selected = candidates.find(m=>m.content.includes('<user_override>')).content;
  assert.equal(part(selected,'world_lore'),undefined);
  assert.ok(!selected.includes(raw));
  assert.doesNotMatch(candidates.map(m=>m.content).join(''),/勾选人物原设|主聊只读原文/u);
  assert.equal(part(selected,'user_override'),'甲：办公室\n全局要求');
});

test('确认后的第二步预估、发送与分人重试沿用编辑结果，旧一行画像也不重发原书',async()=>{
  const api={mode:'custom_direct',presetFrame:{mode:'live'},promptPostprocess:'strict'};
  const context={chat:[{is_user:true,mes:'可选摘录指纹'}],chatCompletionSettings:{prompts:[
    {identifier:'main',role:'system',content:'已启用预设指纹'},
    {identifier:'jailbreak',role:'user',content:'已启用预设尾指纹'},
  ]}};
  const makeArea=(id,code,name)=>({areaKey:id,code,label:name,kind:'flat_bucket',entity:{id,name,livingAreaRole:'small'},directLeaves:[]});
  const [wharf,town]=[makeArea('pier','A01','海港码头'),makeArea('town','A02','北镇')];
  const character={name:'海音',aliases:['小音'],identity:'大学生',livingStandard:'和室友合租',workAttitude:'只做夜班',
    hobbies:'收集船票',preference:'在水边',boundAreaKeys:['pier','town'],homeAreaKeys:['pier'],schoolAreaKeys:[],workAreaKeys:['town'],leisureAreaKeys:['pier'],
    homeRecommendations:[{areaKey:'pier',code:'A01',reason:'靠近渡轮'},{areaKey:'town',code:'A02',reason:'未接受的住处'}],
    workRecommendations:[{areaKey:'town',code:'A02',reason:'夜班市场'}],leisureRecommendations:[{areaKey:'pier',code:'A01',reason:'码头收票'}]};
  const opts={data:{},userFeedback:'按已确认资格找店',stageTone:'雨港仍靠渡船联络',targetCharacters:[character],dossierSlots:{world_lore:'旧世界书全文指纹',character_profiles:'旧人物原料指纹'},
    characterDossierText:'旧拼接原料指纹',catalog:{browsePage:async()=>({items:[]})},selectedAreas:[wharf,town],includeStory:true};
  let builds=0;
  const budget=createAnchorBudgetSource({areaRequestInput:()=>opts,candidateRequestInput:()=>opts,buildAreaSuggestionMessages,
    prepareCandidateBatch:async input=>{builds++;return prepareCandidateBatch(input);},context:()=>context,config:()=>api});
  const messageText=messages=>messages.map(m=>m.content).join('\n');
  const previous=messageText((await budget.previewRequest('places')).messages);
  for(const text of ['<world_lore>\n雨港仍靠渡船联络\n</world_lore>','海音','小音','大学生','和室友合租','只做夜班','收集船票',
    '海港码头（靠近渡轮）','A02 北镇（夜班市场）','海港码头（码头收票）','已启用预设指纹','已启用预设尾指纹','在水边'])assert.ok(previous.includes(text),text);
  assert.doesNotMatch(previous,/可选摘录指纹|旧世界书全文指纹|旧人物原料指纹|旧拼接原料指纹|未接受的住处/u);
  opts.characterDossierParts=['改过的原卡长文'];opts.dossierSlots.world_lore='改过的原书长文';opts.includeStory=false;
  await budget.previewRequest('places');
  assert.equal(builds,1,'废弃的大材料与首跳摘录开关不应让下一跳目录重建');
  opts.stageTone='寒潮中的渡口'; character.livingStandard='攒钱买船'; character.homeAreaKeys=['town']; character.homeRecommendations=[];
  const revised=await budget.previewRequest('places');
  assert.equal(builds,2);
  const latest=messageText(revised.messages);
  for(const text of ['寒潮中的渡口','攒钱买船','住处片区：A02 北镇']) assert.ok(latest.includes(text),text);
  assert.doesNotMatch(latest,/雨港仍靠渡船联络|和室友合租|靠近渡轮/u);
  let sent;
  await proposeCharacterAnchorCandidates({...opts,context,prepareBatch:budget.candidateBatch,subApiConfig:api,customSender:packet=>{
    sent=packet.messages;
    return '=== CANDIDATES ===\n角色全名: 海音\n住处候选: 无\n学校候选: 无\n工作候选: 无\n常去候选: 无\n=== END ===';
  }});
  assert.equal(builds,2);
  assert.deepEqual(sent,revised.messages);
  assert.equal(revised.tokens,sent.reduce((total,msg)=>total+estimateEntryTokens(msg.content)+4,0));
  opts.stageTone='';opts.includeStory=false;opts.targetCharacters=[{name:'晚春',profile:'旧档一句画像',boundAreaKeys:['town']}];
  const old=messageText((await budget.previewRequest('missing')).messages);
  assert.ok(old.includes('旧档一句画像'));
  assert.doesNotMatch(old,/<world_lore>|旧世界书全文指纹|旧人物原料指纹|海音|可选摘录指纹/u);

  const legacy=opts.targetCharacters[0];
  Object.assign(legacy,{hobbies:'放学去码头拍照',homeAreaKeys:['town'],workAreaKeys:['town'],
    recommendations:[{areaKey:'town',reason:'旧推荐说明'}],workRecommendations:[]});
  const mixed=messageText((await budget.previewRequest('places')).messages);
  for(const value of ['旧档一句画像','空间爱好：放学去码头拍照','住处片区：A02 北镇（旧推荐说明）','工作／兼职片区：A02 北镇'])
    assert.ok(mixed.includes(value),value);
  assert.doesNotMatch(mixed,/工作／兼职片区：A02 北镇（旧推荐说明）/u);

  legacy.identity=legacy.profile;
  const deduped=messageText((await budget.previewRequest('places')).messages);
  assert.equal(deduped.split('旧档一句画像').length-1,1);
});

test('第二步目录保留确认画像及玩家点名的店，原卡、世界书、角色姓氏和主聊摘录不参加保送', async () => {
  const names=['漫灯杂货','青岩栗铺','灰桥乐器行','蓝湾票亭','春浅书屋','浅港金铺','旧岩茶坊','蓝鲸食堂'];
  const area={areaKey:'bay',code:'A01',label:'湾岸',kind:'flat_bucket',entity:{id:'bay',name:'湾岸',livingAreaRole:'large'},
    directLeaves:names.map((name,i)=>({id:'shop'+i,name,materialTypeId:'in.retail.bookstore'}))};
  const ctx={chat:[{is_user:true,mes:'蓝鲸食堂'}]};
  const batch=await prepareCandidateBatch({catalog:{browsePage:async()=>({items:[]})},selectedAreas:[area],maxTokenBudget:1,
    targetCharacters:[{name:'春浅书屋',hobbies:'每周去灰桥乐器行',boundAreaKeys:['bay']}],userFeedback:'请安排蓝湾票亭',
    stageTone:'浅港金铺只是传说。',includeStory:true,dossierSlots:{world_lore:'旧岩茶坊',character_profiles:'青岩栗铺'}});
  const venues=[...batch.drilldown.nodeByCode.values()].filter(node=>node.kind==='venue').map(node=>node.entity.name);
  assert.deepEqual(venues.sort(),['灰桥乐器行','蓝湾票亭'].sort());
  const sent=prepareSubApiMessages(batch.messages,ctx,{presetFrame:{mode:'off'}});
  assert.doesNotMatch(sent.map(m=>m.content).join('\n'),/蓝鲸食堂|旧岩茶坊|青岩栗铺/u);
});

test('旧选址规则保留原文、按默认顺序附资料及单份格式；新规则漏掉必要目录时补回',()=>{
  const first={selectedAreas:[{code:'A01',label:'城东书店街'}],customSummaryText:'小青是人类学者。',userHint:'仅选东岸'};
  for (const [rules,order] of [
    ['尽量采用我写的设定。',['user_override','character_profiles','area_catalog']],
    ['我的规则\n{{角色侧写档案}}\n{{玩家最高指令与偏好}}',['character_profiles','user_override','area_catalog']],
  ]) {
    const messages=buildAreaSuggestionMessages({...first,settings:{taskSystemPrompts:{castAreas:rules}}});
    const packet=messages.map(m=>m.content).join('\n');
    assert.equal(packet.split('[CAST_AREA_PLAN]').length,2);
    assert.equal(packet.split('小青是人类学者。').length,2);
    assert.ok(packet.includes('· [A01] 城东书店街'));
    const materials=messages.find(message=>message.content.includes('\n</area_catalog>')).content;
    assert.deepEqual([...materials.matchAll(/<(\w+)>/gu)].map(hit=>hit[1]),order);
  }
});

test('选址勾选了空正文条目时，提示补入人物资料，未向副接口发请求',async()=>{
  let sent=0;
  await assert.rejects(suggestCharacterLargeAreas({selectedAreas:[{code:'A01',label:'小城'}],
    characterEntries:[{uid:0,title:'人物空条目',content:' \n '}],
    customSender:async()=>{sent++;return '';}}),/请先勾选想分析的角色条目/);
  assert.equal(sent,0);
});

test('红字胶囊使用紧凑万位数，点击显示完整待发材料并按原文展示特殊字符',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,['desktop','portrait','mobile'],
    "import {createAnchorBudgetDisplay,anchorBudgetButton} from '/src/cast-anchor-request-budget.js';",async()=>{
      const dialog=document.createElement('dialog');document.body.append(dialog);dialog.showModal();
      dialog.innerHTML=anchorBudgetButton('areas');const button=dialog.querySelector('button');
      const display=createAnchorBudgetDisplay({dialog},async()=>({messages:[{role:'user',content:'<试读本次目录>'}],tokens:32013}));
      dialog.addEventListener('click',display.click);display.refresh();
      await new Promise(done=>setTimeout(done,300));if(button.textContent!=='3.2w tokens')throw Error(button.textContent);
      button.click();const popup=dialog.querySelector('dialog[open]');if(popup.querySelector('pre').textContent!=='<试读本次目录>')throw Error('预览与请求不一致');
      popup.querySelector('button').click();display.stop();dialog.remove();return 'ok';
    });
  assert.deepEqual(result,['ok','ok','ok']);
});
