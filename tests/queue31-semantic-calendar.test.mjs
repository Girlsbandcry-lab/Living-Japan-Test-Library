import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {boardCalendarContext} from '../src/world-calendar.js';
import {dateCandidates,structuredDateCandidates,structuredWeather} from '../src/story-calendar-tokens.js';
import {structuredClock} from '../src/story-time-nodes.js';
import {createPreSendFastSemanticController} from '../src/cast-sub-api-runtime.js';
import {semanticCalendarRule} from '../src/pre-send-semantic.js';
import {semanticWorkDirectory,buildSemanticWorldTrees} from '../src/pre-send-world-trees.js';
import {calibrateSemanticClock,confirmedRealmDate} from '../src/pre-send-scene-facts.js';

const months=Array.from({length:13},(_,i)=>({id:'m'+(i+1),index:i+1,name:i===12?'雾之月':(i+1)+'月',
  aliases:i===12?['雾环','M.13']:[],days:i===12?34:20,season:i>=11?'冬季':'夏季'}));
const calendar={realmId:'fog',months,clockMode:'twelve_shichen',weekMode:'custom_cycle',weekNames:['叶日','花日'],
  daylightProfile:'sunless',customWeathers:[{id:'ember',name:'焰雨',aliases:['红烬','E+rain']}]};

test('别名和正则标点按原字匹配，十三个月按作品日数识别，单给月份或季节保留精度',()=>{
  const read=s=>structuredDateCandidates(s,calendar).at(-1);
  const date=read('永徽三年 M.13 三十四日');
  assert.deepEqual([date.year,date.month,date.day,date.monthPart],[3,13,34,2]);
  assert.equal(read('雾环三十五日'),undefined);
  assert.equal(read('十四月二日'),undefined);
  assert.equal(read('雾之月').precision,'month');
  assert.equal(read('雾之月').day,null);
  const season=read('冬季');
  assert.deepEqual([season.precision,season.month,season.day,season.months],['season',null,null,[12,13]]);
  assert.equal(read('13月二十日').month,13);
  assert.equal(structuredWeather('天象：E+rain',calendar).type,'ember');
  assert.equal(structuredWeather('天象：Ｅ＋ｒａｉｎ',calendar).trigger,'Ｅ＋ｒａｉｎ');
  assert.equal(structuredWeather('没有 E.rain',calendar),null);
});

test('普通历法及无独立闰月的自定历均折到下旬，显式闰月按自身月序和旬数',()=>{
  for(const mark of [dateCandidates('2025年闰四月初三')[0],structuredDateCandidates('2025年閏四月初三',calendar)[0]]){
    assert.deepEqual([mark.year,mark.month,mark.day,mark.monthPart,mark.foldedLeap],[2025,4,3,2,true]);
  }
  assert.equal(dateCandidates('閏４月')[0].monthPart,2);
  assert.equal(dateCandidates('永徽三年閏四月初三')[0].year,3);
  const leap={...calendar,months:[...months,{id:'leap4',index:14,name:'閏四月',aliases:['青龙月'],days:12}]};
  for(const value of ['闰4月初三','閏四月初三','青龙月初三']){
    const mark=structuredDateCandidates(value,leap)[0];
    assert.deepEqual([mark.month,mark.day,mark.monthPart,mark.foldedLeap],[14,3,0,undefined]);
  }
  const calibrated=calibrateSemanticClock('2024年闰四月初三',{chat:[],userIdx:0,input:'',realmAnchor:{year:2026,month:4}});
  assert.match(calibrated.time,/2026年闰4月3日/u);
});

test('未独立声明历法的配套草稿沿用所属板块月表，并隔离其他自由历作品目录',()=>{
  const file={mapId:'writer-fog',authorId:'writer',workId:'fog',workbenchMaterials:[{ch:'TN',branch:'雾时',title:'烬云'}]};
  const other={authorId:'writer',workId:'port',calendarBase:'free',workbenchMaterials:[{ch:'TN',branch:'潮汐',title:'涨潮'}]};
  const board={mapId:'writer-fog',mapFile:{authorId:'writer',mapId:'writer-fog',worldCalendar:calendar},works:[file,other]};
  const dir=semanticWorkDirectory(board);
  const entries=[file,other].map((work,index)=>({id:'t'+index,name:work.workbenchMaterials[0].title,layer:'TN',
    semanticWorkKey:JSON.stringify([work.authorId,work.workId+'-materials'])}));
  const lib={categories:Object.fromEntries(entries.map(c=>[c.id,c])),fragments:Object.fromEntries(entries.map((c,i)=>['f'+i,
    {id:'f'+i,categoryId:c.id,title:c.name+'·夜间',regionId:'@any',body:'已收稿正文'}]))};
  const tree=buildSemanticWorldTrees({materialLibrary:lib,semanticWorkDirectory:dir},{},{calendarBase:'free',calendarSpec:calendar,realmId:'fog'});
  assert.match(tree.seasonWeather,/烬云/u);
  assert.doesNotMatch(tree.seasonWeather,/涨潮/u);
});

test('十二时辰与八个自然时段各归其位，明确分钟原样保留，单行规则沿用当前界域',()=>{
  [...'子丑寅卯辰巳午未申酉戌亥'].forEach((branch,i)=>{
    const {minutes,periodStart,periodEnd}=structuredClock(branch+'时',calendar).endPoint;
    const start=(23+i*2)%24*60;
    assert.deepEqual([minutes,periodStart,periodEnd],[start,start,(start+119)%1440]);
  });
  const range=structuredClock('子时至丑时',calendar);
  assert.deepEqual([range.kind,range.start.minutes,range.endPoint.minutes],['range',1380,60]);
  for(const [i,word] of ['凌晨','晨','朝','昼','晡','昏','夜','深夜'].entries()){
    const p=structuredClock(word,{clockMode:'eight_natural'}).endPoint;
    const bounds=[0,5,9,12,14,17,19,22,24];
    assert.deepEqual([p.hour,p.periodStart,p.periodEnd],[[2,6,9,12,15,18,20,23][i],bounds[i]*60,bounds[i+1]*60-1]);
  }
  assert.equal(structuredClock('子时 00:48',calendar).endPoint.minutes,48);
  assert.equal(structuredClock('子时 00:48',calendar).endPoint.periodStart,undefined);
  const rule=semanticCalendarRule({calendarSpec:calendar,daylightProfile:'sunless'},true);
  assert.match(rule,/12月\(20天\)→雾之月\(34天\).*十二时辰.*叶日、花日.*无日照.*焰雨/u);
  assert.ok(!rule.includes('\n'));
  assert.ok(!semanticCalendarRule(null,false));
  assert.match(semanticCalendarRule(null,true),/沿用故事自己的纪年/u);
  assert.match(semanticCalendarRule({calendarSpec:{weekMode:'ten_day_xun'}},true),/沿用故事自己的纪年.*每月均分上中下旬/u);
  const realm={calendarSpec:calendar};
  assert.equal(confirmedRealmDate({year:6,month:13,day:24,raw:'次日'},realm),'6年雾之月24日');
  assert.equal(confirmedRealmDate({year:null,month:13,day:1,raw:'12月20日'},realm),'雾之月1日');
  assert.equal(confirmedRealmDate({year:5,month:4,day:null,raw:'闰四月'},realm),'5年闰四月');
});

const base=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
const places=[{id:'01001',name:'表层城镇'},{id:'01002',name:'迷雾城门',realmOverride:{worldCalendar:calendar,isolateParentUniversal:true}}];
function runtime(t) {
  const data=structuredClone(base);
  data.worldCalendarContext=boardCalendarContext({id:'japan',calendarBase:'gregorian',places});
  data.canonicalPlaceContexts={rows:Object.fromEntries(places.map(p=>[p.id,p]))};
  const categories={ev:{id:'ev',name:'会期',layer:'EV'},tn:{id:'tn',name:'烬云行空',layer:'TN'}};
  const fragments=Object.fromEntries([['a','tn','烬云行空','fog'],['b','ev','灰灯长街','fog'],['c','ev','表层烟花','gregorian']].map(
    ([id,categoryId,title,realmId])=>[id,{id,categoryId,title,realmId,regionId:'@any',body:'测试篇目',defaultEnabled:true}]));
  const engine=createBaselineEngine(data,{materialLibrary:{categories,fragments}});
  const settings=engine.normalizeSettings({preSendSemanticMode:'light',preSendSemanticTrigger:'always',historyDepth:2,
    skipUserLocationInput:true,subApiBindings:{fuzzyTimePlace:'st_profile:sem'}});
  const packets=[];
  const ctx={chatId:'realm',ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
  const controller=createPreSendFastSemanticController({document:null,getContext:()=>ctx,getEngine:()=>engine});
  t.after(()=>controller.destroy());
  return {engine,packets,run:(chat,lines,cfg=settings)=>controller.runPreSend({chat,settings:cfg,requestType:'normal',userMessageConfirmed:true,
    senderOverride:({messages})=>{packets.push(messages.map(m=>m.content).join('\n'));
      return {content:['=== FAST_SEMANTIC ===',...lines,'=== END ==='].join('\n')};}}),settings};
}
const card=(time,place)=>({role:'assistant',content:'<time_loc>Time：'+time+(place?'\nLocation：'+place:'')+'</time_loc>门开了。'});
const user=content=>({role:'user',content});

test('玩家进入异界即在同一请求取得其月表与天气活动目录，跨越旧楼接回当地日期',async t=>{
  const {engine,packets,run,settings}=runtime(t);
  const chat=[user('很久前。'),card('雾之月33日 亥时','迷雾城门'),card('2026年4月15日 09:00','表层城镇'),
    card('2026年4月16日 10:00','表层城镇'),user('我又回到迷雾城门。')];
  const answer=await run(chat,['时间：子时','天气：红烬','活动：灰灯长街']);
  assert.equal(answer.status,'applied');
  assert.equal(packets.length,1);
  assert.match(packets[0],/雾之月\(34天\)/u);
  assert.match(packets[0],/烬云行空/u);
  assert.match(packets[0],/灰灯长街/u);
  assert.doesNotMatch(packets[0],/表层烟花|2026年4月/u);
  assert.match(packets[0],/雾之月33日/u);
  assert.equal(answer.augmentedChat.at(-1).ljPreSendScene.realm.realmId,'fog');
  const state=engine.runEngine(answer.augmentedChat,settings).diagnostics.restoredStoryState;
  assert.deepEqual([state.realmId,state.date?.month,state.date?.day,state.clockEndpoint?.hour,state.weather?.type],['fog',13,33,23,'ember']);
  assert.deepEqual(answer.augmentedChat.at(-1).ljPreSendScene.eventIds,['b']);
  await run(chat,['时间：雾环','天气：无'],{...settings,taskSystemPrompts:{timePlaceLight:'自写故事规则，{{story_progress}}'}});
  assert.match(packets.at(-1),/自写故事规则/u);
  assert.match(packets.at(-1),/雾之月\(34天\)/u);
});
