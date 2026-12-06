import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {expansionDefaults, normalizePlaceExpansion} from '../src/place-expansion-options.js';
import {normalizePeerScenes, sceneQuota, configuredQuota, effectivePeerQuota} from '../src/peer-quota-profiles.js';
import {normalizePeerPlaceQuotas} from '../src/peer-place-selection.js';
import {placeExpansionCard, syncExpansionCount} from '../ui/place-expansion-settings.js';
import {quotaGroupControls,quotaSceneControls} from '../ui/peer-quota-controls.js';
import {createLivingAreaExpansion,renderLivingAreaExpansion} from '../src/living-area-expansion.js';
import {calendarForecast,enabledCalendarEvents} from '../ui/story-calendar.js';

test('旧设置、个人方案和分组名额读取时截断，并使摘要不超过总数',()=>{
  const normalized=normalizePlaceExpansion({parentPeerSummaries:120,parentPeerLimit:40,memberPerCategory:-3,memberLimit:3.9,memberSummaries:30,peerLimit:Infinity,peerSummaries:NaN});
  assert.deepEqual([normalized.parentPeerSummaries,normalized.memberPerCategory,normalized.memberLimit,normalized.memberSummaries,normalized.peerLimit,normalized.peerSummaries],[20,0,3,3,60,6]);
  assert.deepEqual(normalizePeerPlaceQuotas({a:-3,b:2.9,c:1e30,d:NaN}),{a:0,b:2,c:20,d:0});
  const scene=normalizePeerScenes({peerUniformQuota:200,peerQuotaProfiles:[{id:'mine',name:'我的方案',quotas:{coffee:70}}],peerQuotaScene:'mine',peerSceneOverrides:{mine:{coffee:99}}});
  assert.equal(scene.peerUniformQuota,20);assert.equal(sceneQuota(scene,'coffee'),20);assert.equal(scene.peerSceneOverrides.mine.coffee,20);
  const edited={...scene,peerPlaceQuotas:{coffee:2},placeExpansion:{memberSceneQuotas:true}};
  assert.equal(configuredQuota(edited,'coffee'),2);assert.equal(effectivePeerQuota(edited,'coffee',5),2);
  assert.equal(effectivePeerQuota(edited,'coffee',0),2);
  assert.equal(effectivePeerQuota({...edited,placeExpansion:{}},'coffee',5),5);
});

test('所有名额框都有整数范围，调低任一总数当场回显关联摘要',async()=>{
  const settings={placeExpansion:expansionDefaults, ...normalizePeerScenes({peerQuotaScene:'uniform'}),peerPlaceQuotas:{}};
  const html=placeExpansionCard(settings,(_label,body)=>body,true)+quotaSceneControls(settings,String)+quotaGroupControls({id:'shops',categoryIds:['coffee']},settings,String);
  for(const [input] of html.matchAll(/<input[^>]+type="number"[^>]*>/g)){assert.match(input,/min="0"/);assert.match(input,/max="\d+"/);assert.match(input,/step="1"/);}
  assert.match(await readFile(new URL('../ui/settings.js',import.meta.url),'utf8'),/min="0" max="20" step="1" inputmode="numeric" data-peer-place-quota/);
  for(const prefix of ['member','peer']){
    const linked={};const input={dataset:{placeExpansion:prefix+'Limit'},value:'2.7'};
    const got=syncExpansionCount(input,{querySelector(selector){assert.ok(selector.includes(prefix+'Summaries'));return linked}},expansionDefaults);
    assert.equal(input.value,'2');assert.equal(linked.max,'2');assert.equal(linked.value,'2');assert.equal(got[prefix+'Summaries'],2);
  }
});

test('跨月预告和正式节庆只列一行，按真实节前段绘预告点、正日另绘节庆点',()=>{
  const event={id:'fair',title:'跨月集市',body:'节前准备摊位。',location:'关东',dateWindow:{start:{month:2,day:1},end:{month:2,day:3},event:true,leadDays:21},dayConditions:{}};
  const cal=day=>calendarForecast({month:{year:2026,month:2},anchor:{year:2026,month:1,day},events:[event]});
  const early=cal(15);assert.equal(early.list.length,1);assert.deepEqual(early.list[0].start,{year:2026,month:2,day:1});assert.equal(early.list[0].kind,'节前预告');assert.deepEqual(early.marks.get('2026-1-15'),['notice']);
  const during=cal(30);assert.deepEqual([...during.dots].sort(),['2026-2-1','2026-2-2','2026-2-3']);assert.equal(during.list.length,1);assert.equal(during.list[0].kind,'节前预告');assert.deepEqual(during.marks.get('2026-2-1'),['festival']);assert.equal(during.list[0].end.day,3);
});

test('行政路径只有字符串时也能识别当地活动',()=>{
  const frag={id:'e',title:'本地祭',dateTrigger:true,calendar:{start:{month:2,day:2}},eventPreview:{venueScopes:[{area:['东京都','港区']}]}};
  const engine={data:{packages:[{layer:'EV',materialFragmentId:'e'}],materialLibrary:{fragments:{e:frag}}},packageEnabled:()=>true};
  assert.equal(enabledCalendarEvents(engine,{}, {name:'示例',adminPath:['东京都','港区']})[0].location,'港区');
});

test('名额确实截短时才将可选提醒交给正文，退出后恢复原输出',()=>{
  const shops=['一号文具店','二号文具店','三号文具店'].map((name,i)=>({name,id:'1100'+i,kind:'poi',related:[{kind:'within',id:'10000'}]}));
  const mall={id:'10000',kind:'facility',name:'测试商场',related:shops.map(shop=>({kind:'contains',id:shop.id}))};
  const data={canonicalPlaceContexts:{rows:Object.fromEntries([mall,...shops].map(row=>[row.id,row])),aliases:{},adminNodes:{}}};
  const output=(showOmitted,memberLimit)=>{
    const plan=createLivingAreaExpansion(data,[mall.id],{masterEnabled:true,placeExpansion:{showOmitted,memberLimit}},{random:()=>0});
    return renderLivingAreaExpansion(data,plan,[],{diagnostics:{selected:[]}}).text;
  };
  const base=output(false,1);
  assert.ok(!base.includes('还有未列出的地点'));assert.equal(output(true,1),base+'\n还有未列出的地点。');
  assert.ok(!output(true,3).includes('还有未列出的地点'));
});

test('跨季活动只在指定星期举行，列表列出七日内实际符合条件的日期',()=>{
  const month={year:2026,month:3},anchor={...month,day:11};
  const event={id:'weekday',title:'周日例大祭',dateWindow:{start:{month:3,day:11},end:{month:5,day:31},event:true,leadDays:21},dayConditions:{weekdays:[0]}};
  const {list,dots}=calendarForecast({month,anchor,events:[event]});
  assert.equal(list.length,1);assert.deepEqual(list[0].dates,[{...month,day:15}]);assert.equal(list[0].specific,true);
  assert.ok(dots.has('2026-3-15'));assert.ok(!dots.has('2026-3-14'));
});
