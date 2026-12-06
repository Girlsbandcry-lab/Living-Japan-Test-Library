'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {assertDialogRecord} = require('./audit-round30-host-rounds.cjs');
const dir = path.resolve(__dirname,'../docs/轮次交接/assets/round33');
const reportFile = path.join(dir,'8964-聊天诊断与小山雀.json');
const toy = '东京都 中央区 银座八丁目 博品馆TOY PARK银座本店';
const mitsukoshi = '东京都 中央区 银座四丁目交叉口周边 银座三越';
const timeLoc = (...lines) => '<time_loc>\n'+lines.join('\n')+'\n</time_loc>';
const first = timeLoc('Date: 2017/04/08(土)','Time: 午前9時半 -> 10:30 AM','Location: '+toy,'Weather: 晴朗');
const change = timeLoc('Time: 04/08/2017 (土) 4:15 AM','Location: '+mitsukoshi,
  'Next Location: '+toy,'Weather: 大雪')+'\n她回忆起昨晚十点的大雨，以及离开前的银座三越。';
const interval = timeLoc('Time: 2017-04-08 ｜ 土 23:40 -> 2017-04-09 ｜ 日 00:25',
  'Location: '+toy,'Weather: 大雨');
const oldRain = timeLoc('Date: 2017/04/09 (日)','Time: 晚上11點三刻','Location: '+toy,'Weather: 大雨');
const newDay = timeLoc('日期: 2017-04-10（月）','地点: '+toy);
const variable = '他们记得先前的深夜和大雨。\n<UpdateVariable>\n'+
  JSON.stringify({Time:'Apr 11, 2017 12:15 PM',Location:toy,Weather:'晴朗'})+'\n</UpdateVariable>\n回忆中的大雪吹进屋。';
const events = ['GENERATION_AFTER_COMMANDS','MESSAGE_SENT','GENERATE_AFTER_DATA','MESSAGE_RECEIVED','GENERATION_ENDED'];

async function inspect({page,actions}) {
  fs.mkdirSync(dir,{recursive:true});
  await actions.newChat({historyDepth:2,masterEnabled:true});
  const cases = [];
  async function bird(daypart,weather) {
    await page.evaluate(async () => {
      if (window.round33Shape) return;
      const {buildShimaEnagaSvg}=await import(new URL('shima-enaga-svg.js',document.querySelector('#living-japan-entry-styles').href));
      const canonical=s=>s.replace(/ljg\d+/g,'ljg_');
      const shapes=new Map();
      window.round33Shape=(wanted)=>{
        const control=document.querySelector('#living-japan-floating-control'), svg=control.querySelector('.lj-shima-svg');
        const opts={...wanted,season:'spring',edge:control.dataset.edgeHidden||'none',
          uiTheme:control.dataset.theme,enabled:true,showBadge:true};
        const key=JSON.stringify(opts);
        if(!shapes.has(key)){
          const template=document.createElement('div');
          template.innerHTML=buildShimaEnagaSvg(opts);
          shapes.set(key,canonical(template.firstElementChild.outerHTML));
        }
        return !!svg && control.dataset.weather===wanted.weather && canonical(svg.outerHTML)===shapes.get(key);
      };
    });
    await page.waitForFunction(expected=>window.round33Shape(expected),{daypart,weather},{timeout:8000});
  }
  async function run(name,input,reply,{day,minutes,weather,shape,source,displaced=false}) {
    console.log('实际发送',name);
    await actions.close();
    await page.locator('#send_textarea').fill(input);
    await bird(...shape);
    const sent=await actions.send(input,reply);
    const a=sent.actual, d=a.diagnostics, story=d.restoredStoryState, place=d.placeMatch;
    assert.deepEqual(sent.events.map(e=>e.name),events);
    assert.equal(a.status,'expanded');
    const transmitted=sent.outgoing.match(/<background_element>[\s\S]*?<\/background_element>/)?.[0];
    assert.equal(transmitted,a.prompt);
    assert.deepEqual([story.date.year,story.date.month,story.date.day],[2017,4,day]);
    assert.equal(story.effectiveWeekday,new Date(Date.UTC(2017,3,day)).getUTCDay());
    assert.equal(story.clockEndpoint?.minutes??null,minutes);
    assert.equal(story.weather?.type??null,weather);
    assert.deepEqual(place.directPlaceIds,['04CL6']);
    const winner=place.matches[0], old=place.displacedPlaces.find(p=>p.displayName?.includes('银座三越'));
    if(displaced){
      assert(old && old.keptId==='04CL6' && old.suppressionReason==='later_valid_place','前片场应在同层被取代');
      assert.notEqual(winner.cascadedChain?.containerId,old.id);
      assert(!(d.livingAreaExpansion?.sections||[]).some(s=>s.sourceId===old.id||s.ownerId===old.id),'原楼进入了终点的展开来源');
    }
    if(source){
      const ex=place.selectedEntry; assert.equal(ex.source,'assistant_history');
      assert.equal(ex.path,source);
      if(source==='priority') assert(ex.tagNames.includes('time_loc'));
    }
    const f=await actions.open(), ui=await assertDialogRecord(f,'actual',a.prompt);
    assert.equal(ui.prompt,a.prompt);
    assert(ui.rows.some(r=>r.id==='04CL6'||r.name?.includes('博品馆')),'诊断已带出列表未显示终点');
    if(displaced){
      await f.locator('[data-lj-diag-tab="channels"]:visible').first().click();
      await bird(...shape);
      await page.screenshot({path:path.join(dir,'8964-跨片场实发诊断.png')});
    }
    cases.push({name,input,reply,events:sent.events.map(e=>e.name),sendMs:sent.durationMs,
      date:story.date,weekday:story.effectiveWeekday,minutes:story.clockEndpoint?.minutes??null,weather:story.weather?.type??null,
      bird:{season:'spring',daypart:shape[0],weather:shape[1],actualSvgMatched:true},
      focus:place.directPlaceIds,source:place.selectedEntry,displaced:old||null,cascade:winner.cascadedChain||null,
      expandedFrom:[...new Set((d.livingAreaExpansion?.sections||[]).map(s=>s.sourceId).filter(Boolean))],
      outgoingPromptEqualsActual:true,visiblePromptEqualsActual:true,visibleFocus:true,promptCharacters:a.prompt.length});
  }
  await run('当前输入四行，同日钟点范围',first,change,{day:8,minutes:630,weather:'clear',shape:['day','clear']});
  const stillSnowing=timeLoc('Date: 2017-04-08(土)','Time: 04:15','Location: '+toy,'Weather: 大雪');
  await run('上一层优先标签换楼，屏蔽同层标签外干扰','他们推门走进去。',stillSnowing,
    {day:8,minutes:255,weather:'heavy_snow',shape:['night','snow'],source:'priority',displaced:true});
  await run('同一行跨天，锁定右端日期与星期',interval,oldRain,
    {day:9,minutes:25,weather:'heavy_rain',shape:['night','rain']});
  await run('新日没有钟点与天气，隔离昨天夜雨',newDay,variable,
    {day:10,minutes:null,weather:null,shape:['none','none']});
  await run('历史层无优先标签，读取变量区正式字段','她望向玻璃窗。','他们走过街角。',
    {day:11,minutes:735,weather:'clear',shape:['day','clear'],source:'visible'});
  fs.writeFileSync(reportFile,JSON.stringify({host:'http://127.0.0.1:8964',method:'隔离多楼层真实酒馆，本地拦截模型回复，逐字核对模型输入及诊断，SVG 逐节点核对',cases},null,2)+'\n');
  return {reportFile};
}
module.exports=inspect;
if(require.main===module){
  fs.mkdirSync(dir,{recursive:true});
  const result=spawnSync(process.execPath,[path.join(__dirname,'audit-settings-runtime.cjs'),'desktop','round30-host'],
    {stdio:'inherit',env:{...process.env,LJ_ROUND30_DRIVER:__filename,LJ_ROUND30_PROOF:reportFile}});
  process.exitCode=result.status??1;
}
