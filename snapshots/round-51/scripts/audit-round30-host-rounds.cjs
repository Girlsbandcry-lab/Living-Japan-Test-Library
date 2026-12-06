'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const out = path.resolve(__dirname, '../docs/轮次交接/assets/round30/11');
const macroEvents = ['GENERATION_AFTER_COMMANDS','MESSAGE_SENT','GENERATE_AFTER_DATA','MESSAGE_RECEIVED','GENERATION_ENDED'];

function createHostActions({page, endpoint, setReply}) {
  const composer = page.locator('#send_textarea');
  const panel = page.locator('#living-japan-viewport iframe:visible').first();
  async function open() {
    if (!await panel.count()) await page.locator('#living-japan-open').click();
    await panel.waitFor({timeout:45000});
    const f = await (await panel.elementHandle()).contentFrame();
    await f.waitForFunction(()=>Boolean(window.LivingJapanView?.ui),null,{timeout:45000});
    await f.locator('#ljLoading:visible').waitFor({state:'hidden',timeout:45000});
    return f;
  }
  async function close() {
    if (!await panel.count()) return;
    const f=await open();
    await f.locator('[title="关闭"]:visible,#closeButton:visible').first().click();
    await panel.waitFor({state:'hidden'});
  }
  async function newChat(settings={}) {
    await close();
    return page.evaluate(async ({settings,names})=>{
      const st=await import('/script.js'), b=await LivingJapanReady;
      await st.newAssistantChat({temporary:true});
      const opts=b.session.engine.normalizeSettings(settings);
      await b.session.runtime.saveSettings(opts);
      if(!window.__round30Events){
        window.__round30Events=[];
        for(const name of names){
          st.eventSource.on(st.event_types[name],(...args)=>{
            const summary={name,at:performance.now(),floor:typeof args[0]==='number'?args[0]:null};
            if(name==='GENERATION_AFTER_COMMANDS')summary.type=args[0];
            if(name==='GENERATE_AFTER_DATA'){
              summary.dryRun=Boolean(args[1]);
              const p=args[0]?.prompt;
              summary.hasBackground=typeof p==='string' && p.includes('<background_element>');
            }
            window.__round30Events.push(summary);
          });
        }
      }
      return {floors:st.chat.length,settingsVersion:b.store.read().revision,macro:b.session.runtime.isMacroRegistered()};
    },{settings,names:macroEvents});
  }
  async function send(userText,aiReply='他们继续往前走去。') {
    await close();setReply(aiReply);
    const first=endpoint.length, start=Date.now();
    const before=await page.evaluate(async()=>({events:window.__round30Events.length,floors:(await import('/script.js')).chat.length}));
    if(await composer.inputValue()!==userText) await composer.fill(userText);
    await page.locator('#send_but').click();
    await page.waitForFunction(({start,expected})=>
      window.__round30Events.slice(start).some(e=>e.name==='GENERATION_ENDED') &&
      SillyTavern.getContext().chat.some(row=>!row.is_user && row.mes===expected),
      {start:before.events,expected:aiReply},{timeout:60000});
    const r=await page.evaluate(async n=>{
      const st=await import('/script.js'), b=await LivingJapanReady;
      return {actual:b.session.runtime.getLastActualInjection(),events:window.__round30Events.slice(n),
        floors:st.chat.map((v,i)=>({index:i,role:v.is_system?'system':v.is_user?'user':'assistant',text:v.mes}))};
    },before.events);
    assert.equal(endpoint.length,first+1,'每次物理发送应该被本地接收端恰好接收一次');
    assert.equal(r.floors[before.floors].role,'user');
    assert.equal(r.floors[before.floors].text,userText);
    assert.equal(r.floors[before.floors+1].text,aiReply);
    return {...r,outgoing:endpoint[first],startMs:start,durationMs:Date.now()-start};
  }
  return {open,close,newChat,send};
}
module.exports={createHostActions};

const routeText='<!--traffic info： 从 东京都 港区 虎之门之丘周边 虎之门 升本处出发 驾车（或出租），至 东京都 中央区 银座八丁目 博品馆TOY PARK银座本店（目的地），所需时间约7分钟 -->';
const userDate='2021年 11月20日 下午5点 大雪';
const toy='东京都 中央区 银座八丁目 博品馆TOY PARK银座本店', asakusa='东京都 台东区 浅草寺', park='神奈川县 横滨市 中区 山下公园';
const mapNames={'04CL6':'博品馆TOY PARK银座本店','0F081':'虎之门 升本','00XXL':'姆明谷公园','00XXM':'POSTI'};
const familyExpansion={placeExpansion:{peers:true,containerPeers:true,members:'all',onlyIntroducedOrFavorite:false}};
const priorTags=Object.fromEntries(['TN','EV','EX','IN'].map(layer=>[layer,{priority:['正文'],excluded:['幕后']}]));
function testCases() {
  const tests=[
    {id:'route',title:'原交通注释与现场出发',map:['route'],day:20,date:userDate,input:userDate+'\n'+routeText,focus:'04CL6'},
    {id:'append',title:'地图单点追加',map:['04CL6'],day:20,date:userDate,focus:'04CL6'},
    ...[['multi',['0F081','04CL6']],['multi-reverse',['04CL6','0F081']],['parent-first',['00XXL','00XXM']],['child-first',['00XXM','00XXL']]].map(([id,map])=>({
      id,title:'实点追加两处，后点唯一胜出 '+id,map,focus:map[1],previous:map[0],single:true,settings:familyExpansion,day:20,date:userDate
    })),
    {id:'typed-two',title:'手打两处完整地址，后点覆盖前点',input:userDate+' 先经过东京都 港区 虎之门之丘周边 虎之门 升本，后来到了'+toy,focus:'04CL6',previous:'0F081',single:true,day:20},
    {id:'history-winner',title:'本轮B覆盖上一AI层A',settings:{historyDepth:2,channelTags:priorTags},history:['<正文>2021年11月20日 下午5点 东京都 港区 虎之门之丘周边 虎之门 升本。</正文>'],input:'现在来到'+toy+'，外面下着大雪。',focus:'04CL6',previous:'0F081',single:true,day:20},
    {id:'typed-return-parent',title:'先去园内店，随后明确回到母园',input:userDate+' 埼玉县 饭能市 宫泽湖周边 姆明谷公园 POSTI。然后回到埼玉县 饭能市 宫泽湖周边 姆明谷公园。',focus:'00XXL',previous:'00XXM',single:true,day:20},
    {id:'return-parent-short',title:'同一行政区，口语明确回到母园',input:userDate+' 埼玉县 饭能市 宫泽湖周边 姆明谷公园 POSTI。然后回到姆明谷公园。',focus:'00XXL',previous:'00XXM',single:true,day:20},
    {id:'unmatched-tail',title:'末尾仅有未入库的约定代号，原有效地点保留',input:userDate+' '+toy+'。下一处只写了临时约定代号 R30-XYZ-731。',focus:'04CL6',single:true,day:20},
    {id:'typed-child',title:'手打母园及店名只定位店铺',input:userDate+' 埼玉县 饭能市 宫泽湖周边 姆明谷公园 POSTI',focus:'00XXM',single:true,day:20},
    {id:'removed-append',title:'实际追加两地后删除第一行地址',map:['0F081','04CL6'],remove:'0F081',focus:'04CL6',single:true,day:20,date:userDate},
    {id:'history',title:'真实AI一至四轮、优先标签和排除标签',settings:{historyDepth:4,channelTags:priorTags},history:[
      '<正文>2021年11月20日，两人收起了纸条。</正文><幕后>2019年5月3日。</幕后>',
      '<正文>他们从街口转去东京都 中央区 银座八丁目 博品馆TOY PARK银座本店。</正文><幕后>千叶县 浦安市 东京迪士尼海洋。</幕后>',
      '<正文>现在已经是傍晚了。</正文><幕后>凌晨三点。</幕后>',
      '<正文>窗外开始下大雪。</正文><幕后>台风来袭。</幕后>',
    ],input:'他们继续聊起来。',day:20,focus:'04CL6',weather:'heavy_snow'},
    {id:'limited-history',title:'回读两轮时更早的日期和地点不可用',settings:{historyDepth:2,channelTags:priorTags},
      history:['<正文>2021年11月20日 东京都 中央区 博品馆TOY PARK银座本店。</正文>','<正文>看钟是下午5点。</正文>','<正文>外面正在下大雪。</正文>'],
      input:'他们继续聊起来。',weather:'heavy_snow',unknownDate:true},
    {id:'turn',title:'历史地点切换到用户的新地点',history:['2021年11月20日 下午5点 晴朗，东京都 中央区 博品馆TOY PARK银座本店。'],
      input:'后来两人去了神奈川县 横滨市 中区 山下公园，外面雨停了。',day:20,weather:'not_raining'},
    {id:'ordinary',title:'普通日没有指定节庆',input:'2021年3月8日 午后 晴朗 '+toy,day:8,focus:'04CL6',festival:['F22W6J4C9',null]},
    {id:'notice',title:'有节前内容的女儿节预告',input:'2021年3月2日 午后 放晴 '+toy,day:2,focus:'04CL6',festival:['F22W6J4C9','before']},
    {id:'event',title:'全国女儿节正日全文',input:'2021年3月3日 下午3点 晴朗 '+toy,day:3,focus:'04CL6',festival:['F22W6J4C9','during']},
    {id:'no-notice',title:'浅草羽子板市没有节前段',input:'2021年12月15日 午后 晴朗 '+asakusa,day:15,festival:['FTHULYVL5',null]},
    {id:'event-venue',title:'浅草羽子板市在场正日',input:'2021年12月18日 午后 晴朗 '+asakusa,day:18,festival:['FTHULYVL5',null],exclusive:'pex_05wc1_04'},
    {id:'early',title:'同日清晨、未到会场时段',input:'2021年12月18日 清晨 晴朗 '+asakusa,day:18,festival:['FTHULYVL5',null]},
    {id:'rain',title:'会场雨天',input:'2021年5月3日 午后 下雨 '+park,day:3,weather:'rain',festival:['FH4W14F1N',null]},
    {id:'typhoon',title:'台风来袭的在场时间',input:'2021年5月3日 午后 台风来袭 '+park,day:3,weather:'typhoon',festival:['FH4W14F1N',null]},
    {id:'weather-options',title:'日历全部天气控件逐项选择',input:'2021年5月3日 午后 台风来袭 '+park,day:3,weather:'typhoon',weatherMenu:true},
    {id:'unspecified',title:'没有指定天气的会场',input:'2021年5月3日 午后 '+park,day:3,festival:['FH4W14F1N','during']},
    {id:'outdoor',title:'跨河大桥的室外类别与时令生活',input:'2021年11月20日 下午5点 大雪 东京都 中央区 朝潮大桥',day:20,requiredLayer:'EX',focus:'04LJ0'},
    {id:'indoor',title:'商业场馆室内类别与时令生活',input:'2021年11月20日 下午5点 大雪 东京都 江东区 丰洲站·LaLaport周边 丰洲Bayside Cross Urban Dock LaLaport丰洲3',day:20,requiredLayer:'IN'},
    {id:'key',title:'人在银座提到浅草三社祭',input:'2013年5月18日 下午2点 晴朗 '+toy+'。她提起浅草三社祭。',day:18},
    {id:'key-fuji-before',title:'银座独立提到富士山之日的真实预热段',input:'2021年2月22日 午后 晴朗 '+toy+'。她提起富士山之日。',day:22,keywordCase:{text:'富士山之日',source:'FT0JA4Q5V'},festival:['FT0JA4Q5V','before']},
    {id:'key-excluded',title:'历史被排除的节庆词不进入聊天和日历',settings:{historyDepth:3,channelTags:priorTags},history:['<正文>他们停在门口。</正文> 围观浅草三社祭。<幕后>浅草三社祭</幕后>'],input:'2013年5月18日 下午2点 晴朗 '+toy+'。<幕后>浅草三社祭</幕后>',day:18,excludedKeyword:true},
    {id:'key-history',title:'历史优先标签内的场外节庆词只在普通聊天中生效',settings:{historyDepth:3,channelTags:priorTags},history:['<正文>她在银座谈起浅草三社祭。</正文><幕后>横滨游行</幕后>'],input:'2013年5月18日 下午2点 晴朗 '+toy,day:18},
    {id:'local-key',title:'人在浅草神社提到浅草三社祭',input:'2013年5月18日 下午2点 晴朗 东京都 台东区 浅草寺。她提起三社祭。',day:18,festival:['FJPZ47KFM',null],exclusive:'pex_05wc1_02'},
  ];
  for(const [id,place,requiredLayer,focus] of [['outdoor','东京都 中央区 朝潮大桥','EX','04LJ0'],['indoor','东京都 江东区 丰洲站·LaLaport周边 丰洲Bayside Cross Urban Dock LaLaport丰洲3','IN','06HNI']]){
    for(const [phase,day] of [['before',2],['during',3]])tests.push({id:id+'-'+phase,title:place+'与女儿节'+(day===2?'预告':'正日'),input:'2021年3月'+day+'日 午后 晴朗 '+place,day,focus,requiredLayer,festival:['F22W6J4C9',phase]});
  }
  for(const mode of ['urban_daily','nature_full','all','bound_only','custom']){
    tests.push({id:'region-'+mode,title:'地区自动带出 '+mode,settings:{tnAutoRegional:{mode,customEnabledIds:['tn.light.daylength']}},
      input:'2021年7月15日 午后 晴朗 '+park,day:15});
  }
  return tests;
}

async function buildPhysicalInput(f,page,c) {
  const button=selector=>f.locator(selector).filter({visible:true}).first();
  if (await button('[data-go="map"]').count())await button('[data-go="map"]').click();
  const query=button('[data-map-query]'),composer=page.locator('#send_textarea');
  const names=mapNames;
  const actions=[];
  async function pick(id,cmd){
    const before=await composer.inputValue();
    await query.fill(names[id]);
    const row=f.locator('[data-map-search-row="'+id+'"]:visible').first();await row.waitFor({timeout:45000});
    await row.locator('[data-lj-map="'+cmd+'"]').click();
    if(cmd==='append')await page.waitForFunction(({before,name})=>{
      const current=document.querySelector('#send_textarea').value;
      return current.startsWith(before) && current.slice(before.length).includes(name);
    },{before,name:names[id]},{timeout:18000});
    actions.push({id,clicked:cmd,...(cmd==='append'?{address:(await composer.inputValue()).slice(before.length).trim()}: {})});
  }
  await composer.fill(c.date+'\n');
  if(c.map[0]==='route'){
    await pick('0F081','origin');await pick('04CL6','destination');await query.fill('');
    const drive=button('[data-lj-map="travel"][data-map-travel="driving"]');
    await f.waitForFunction(()=>[...document.querySelectorAll('[data-map-travel="driving"]')].some(n=>n.offsetWidth && /约\s*7\s*分/.test(n.innerText)),null,{timeout:30000});
    await drive.click();await button('[data-lj-map="depart"]:enabled').click();actions.push({clicked:'driving+depart',display:await drive.innerText()});
  }else{
    for(const id of c.map)await pick(id,'append');
    if(c.remove){
      const selection=actions.find(item=>item.id===c.remove);
      await composer.fill((await composer.inputValue()).split('\n').filter(line=>line.trim()!==selection.address).join('\n'));
    }
  }
  await page.waitForFunction(n=>document.querySelector('#send_textarea').value.length>n,c.date.length+2);
  return {text:await composer.inputValue(),actions};
}
function evidence(r){
  const d=r.diagnostics,story=d.restoredStoryState||{},pipeline=d.materialPipeline||{};
  const src=s=>s?{from:s.source,h:s.historyIndex,message:s.messageIndex,path:s.path,tags:s.tagNames,seen:s.textPreview}:null;
  return {ids:r.packageIds,focus:d.placeMatch?.directPlaceIds||[],placeHits:(d.placeMatch?.matches||[]).map(x=>({id:x.id,source:src(x.source)})),
    channels:Object.fromEntries(Object.entries(d.channels||{}).map(([id,v])=>[id,{read:v.entries.map(src),sources:Object.fromEntries(Object.entries(v.stateSources||{}).map(([k,s])=>[k,src(s)]))}])),
    story:{date:story.date,clock:story.clockEndpoint,weather:story.weather?.type||null},expansion:(d.livingAreaExpansion?.sections||[]).map(v=>({owner:v.ownerId,layer:v.layer,ids:v.outputIds})),
    applied:(pipeline.selected||[]).map(v=>({id:v.id,pkg:v.packageId,place:v.entityId,region:v.regional,attached:v.attached,keyword:v.keyword,event:v.calendar,phase:v.phaseStage})),
    lookups:(pipeline.keywordMatches||[]).map(v=>({keyword:v.trigger,category:v.categoryId,source:src(v.source)})),
    exclusive:(d.placeExclusiveEntries?.selected||[]).map(v=>({id:v.id,title:v.title||v.name,source:v.source})),excludedExclusive:(d.placeExclusiveEntries?.blocked||[]).map(v=>({id:v.id,reason:v.reason})),
    emitted:d.emittedPlaces||[],characters:r.prompt?.length||0};
}
async function diagnosticRows(f) {
  const v=s=>f.locator(s).filter({visible:true}).first();
  await v('[data-lj-diag-tab="results"]').click();
  await v('[data-lj-diag-filter="injected"]').click();
  for(let i=0;i<30 && await v('[data-lj-diag-action="more"]').count();i++)await v('[data-lj-diag-action="more"]').click();
  return f.locator('.check11-row-v4:visible,.lj-diag-row-v4:visible').evaluateAll(nodes=>nodes.map(n=>{
    const row=n.querySelector('button'),name=n.querySelector('.check11-name strong,.lj-diag-title-line .name')?.textContent;
    return {name,id:row?.dataset.ljDiagPackage||row?.dataset.ljDiagPlace||row?.dataset.packageId||'',layer:n.querySelector('[data-layer]')?.dataset.layer};
  }));
}
async function assertDialogRecord(f,kind,expected) {
  const v=s=>f.locator(s).filter({visible:true}).first();
  await v('[data-go="diagnostic"]').click();
  if(kind==='preview')await v('[data-lj-diag-action="preview"]').click();
  await v('[data-lj-diag-record="'+kind+'"]').click();
  await v('[data-lj-diag-tab="prompt"]').click();
  await v('.is-prompt pre').waitFor({timeout:20000});
  if(expected)await f.waitForFunction(text=>document.querySelector('.is-prompt pre')?.textContent===text,expected,{timeout:12000}).catch(()=>{});
  const prompt=await v('.is-prompt pre').textContent();
  return {prompt,rows:await diagnosticRows(f)};
}
async function checkWeatherMenu(f) {
  const box=f.locator('[data-cal-weather]:visible');
  const options=await box.locator('option').evaluateAll(list=>list.map(n=>[n.value,n.textContent]));
  const initial=await box.inputValue(), rows=[];
  for(const [id,label] of options) {
    await box.selectOption(id);
    await f.waitForFunction(value=>{
      const cal=LivingJapanView.ui.storyCalendar;
      return cal.result && (cal.params?.weather?.type||'')===value;
    },id,{timeout:20000});
    const full=f.locator('.lj-cal-output>summary:visible');
    if(await full.count()) {
      await full.click();
      await f.waitForFunction(()=>LivingJapanView.ui.storyCalendar.params?.includeBodies && LivingJapanView.ui.storyCalendar.result?.prompt && !document.querySelector('.lj-cal-output pre')?.innerText.includes('正在提取'),null,{timeout:30000});
    }
    const r=await f.evaluate(()=>{
      const result=LivingJapanView.ui.storyCalendar.result;
      return {weather:result.diagnostics.restoredStoryState?.weather?.type||'',ids:result.packageIds,length:result.prompt?.length||0};
    });
    rows.push({id,label,...r});
    const opened=f.locator('.lj-cal-output[open]>summary:visible');
    if(await opened.count())await opened.click();
  }
  await box.selectOption(initial);
  await f.waitForFunction(v=>LivingJapanView.ui.storyCalendar.result && (LivingJapanView.ui.storyCalendar.params.weather?.type||'')===v,initial);
  return rows;
}

async function readCalendar(f,day,weatherMenu=false) {
  const v=s=>f.locator(s).filter({visible:true}).first();
  await v('[data-story-peek-toggle]').click();
  await f.waitForFunction(()=>document.querySelector('.lj-calendar')?.inert===false);
  if(await v('[data-cal-return]').count())await v('[data-cal-return]').click();
  await v('[data-cal-day="'+day+'"]').click();
  await f.waitForFunction(()=>LivingJapanView.ui.storyCalendar.result?.packageIds,null,{timeout:45000});
  const weatherOptions=weatherMenu?await checkWeatherMenu(f):undefined;
  const grid=await v('[data-cal-day="'+day+'"]').evaluate(n=>({ids:JSON.parse(n.dataset.calEventIds),labels:n.ariaLabel}));
  const params=await f.evaluate(()=>LivingJapanView.ui.storyCalendar.params);
  const pre=v('.lj-cal-output>summary');
  if(!await pre.count()){
    await v('[data-story-peek-action="close"]').click();
    return {params,grid,empty:true,quick:'',full:null,rows:[]};
  }
  await pre.click();
  await f.waitForFunction(()=>LivingJapanView.ui.storyCalendar.result?.prompt && !document.querySelector('.lj-cal-output pre')?.innerText.includes('正在提取'),null,{timeout:45000});
  const quick=await v('.lj-cal-output pre').textContent();
  const full=await f.evaluate(()=>LivingJapanView.ui.storyCalendar.result);
  await v('[data-story-peek-action="diagnostic"]').click();
  await v('[data-lj-diag-tab="prompt"]').click();
  await v('.is-prompt pre').waitFor();const prompt=await v('.is-prompt pre').textContent();
  return {params,grid,quick,prompt,full,weatherOptions,rows:await diagnosticRows(f)};
}



function coverageIndex(cases,library) {
  const phaseIds={
    ordinary:['ordinary','route','indoor','outdoor','turn','region-urban_daily','region-bound_only','key','key-history'],
    before:['notice','outdoor-before','indoor-before','no-notice','key-fuji-before'],
    during:['event','outdoor-during','indoor-during','local-key','event-venue','typhoon','unspecified'],
  };
  const groups=['TN时令气候','LC生活文化','SE节庆活动','EX室外','IN室内'];
  const layers={TN:groups[0],EV:groups[2],EX:groups[3],IN:groups[4]};
  const nationalEvents=new Map(require('../data/materials/japan-ev-SDQ20261126.4.json').fragments.map(v=>[v.id,v]));
  const index={};
  for(const [phase,ids] of Object.entries(phaseIds)){
    index[phase]={};
    for(const group of groups)index[phase][group]={regional:[],conditional:[]};
    for(const r of cases.filter(x=>ids.includes(x.id) && x.actual)){
      function keep(group,scope,row){
        const list=index[phase][group][scope];
        if(list.some(x=>x.place===row.place && x.id===row.id && x.rule===row.rule))return;
        if(list.length<5)list.push(row);
      }
      for(const m of r.actual.applied){
        const info=r.catalog.rows[m.id];
        if(!info)continue;
        const group=info.layer==='TN' && info.category?.startsWith('tn.seasonal.')?groups[1]:layers[info.layer];
        if(!group)continue;
        const source=nationalEvents.get(info.source);
        const nationalDate=m.event && source?.dateTrigger && !(source.eventPreview?.placeNames||[]).length;
        const scope=m.region||nationalDate?'regional':'conditional';
        const rule=m.region?'地区自动档':nationalDate?'全国日期活动（独立于地区自动档）':m.attached?'地点/类型绑定':m.keyword?'当前/历史聊天触发词':m.event?'指定区域或会场的日期活动':'其他';
        keep(group,scope,{id:m.id,title:info.name,place:m.place,rule,case:r.id,ownPhase:m.phase});
      }
      for(const v of r.actual.exclusive)keep(groups[2],'conditional',{id:v.id,title:v.title,place:r.actual.focus[0],rule:'该地点专属',case:r.id});
    }
  }
  return {phase:'ordinary为工单指定的普通场景，含同日异地人在银座提到浅草活动；before/during以女儿节或各场所的指定活动为参照。同一画面的TN/LC/EX/IN不必具备节庆日期段。',
    source:'LC不是新的引擎层，此处仅列TN/tn.seasonal下有实际季节习俗、生活起居或食用主题的不同正式资料。SE用EV及地点专属ID标识。每格最多展示五条去重例证；无样本用空数组表示，单列成因。',
    empty:'EX与IN没有地区自动池，正式目的是依地点/类别带出。TN/LC走地区自动池时仍有天气/时刻等条件，单一条目按其实际入选路径仅计一次。仅按地点关联与自定义模式的正反例在原场景内另列。阶段无符合活动时，活动单元可合法为零。',library,index};
}

async function audit({page,actions,hash}) {
  const zlib=require('node:zlib');
  fs.mkdirSync(out,{recursive:true});
  const file=path.join(out,'真实对话与三端结果.json'),shots=path.join(out,'实发背景与试算全文.json.gz');
  const partial=process.env.LJ_ROUND30_CASES?.split(',').filter(Boolean);
  const previous=partial && fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
  const records=new Map((previous?.cases||[]).map(s=>[s.id,s]));
  const prompts=partial && fs.existsSync(shots)?JSON.parse(zlib.gunzipSync(fs.readFileSync(shots))):{};
  function capture(s){if(s===undefined||s===null)return null;const digest=hash(s);prompts[digest]=s;return digest;}
  const bundle=await page.evaluate(async()=>{
    const b=await LivingJapanReady;
    return Object.fromEntries(await Promise.all(['manifest.json','ui/diagnostics.js','ui/story-calendar.js','src/legacy/engine.js','src/session.js'].map(async p=>{
      const bytes=await (await fetch(new URL(p,b.baseUrl))).arrayBuffer();
      const sha=await crypto.subtle.digest('SHA-256',bytes);
      return [p,Array.from(new Uint8Array(sha),n=>n.toString(16).padStart(2,'0')).join('')];
    })));
  });
  const stats={
    method:'通过8964真实搜索与地图按钮、酒馆发送与可控本地模拟AI逐轮建楼。记录宿主发起、消息入楼、宏展开后的真实发送载荷、收取回复、结束五类事件。日期、地点均在当前聊天或宿主楼层中。',
    scope:'所有写入仅在只读代理后的浏览器影子档，模拟AI在本机接收已展开宏，未向外部模型发送。正文档按SHA256去重，只保留扩展背景。',
    host:'http://127.0.0.1:8964', cases:[]};
  const library=await page.evaluate(async()=>{
    const m=(await LivingJapanReady).session.engine.data.materialLibrary;
    const liveGroup=c=>c?.id.startsWith('tn.seasonal.')?'LC':c?.layer;
    const totals={TN:{keywords:0,bindings:0},LC:{keywords:0,bindings:0}};
    for(const c of Object.values(m.categories))if(totals[liveGroup(c)] && c.activationKeywords?.length)totals[liveGroup(c)].keywords++;
    for(const b of Object.values(m.bindings||{}))if(totals[liveGroup(m.categories[b.categoryId])] && b.enabled!==false)totals[liveGroup(m.categories[b.categoryId])].bindings++;
    return {TN与LC全加载目录中的限定入口:totals};
  });
  function save(){
    stats.cases=Array.from(records.values());
    stats.coverage=coverageIndex(stats.cases,library);
    stats.totals={cases:stats.cases.length,checks:stats.cases.flatMap(s=>s.assertions).length,failed:stats.cases.filter(s=>s.error||s.assertions.some(a=>!a.ok)).map(s=>s.id)};
    fs.writeFileSync(file,JSON.stringify(stats,null,2)+'\n');
    fs.writeFileSync(shots,zlib.gzipSync(JSON.stringify(prompts)));
  }
  for(const c of testCases().filter(v=>!partial||partial.includes(v.id))){
    const row={id:c.id,title:c.title,settings:c.settings||{},bundle,events:[],assertions:[]};
    records.set(c.id,row);
    function check(name,value,detail){row.assertions.push({name,ok:Boolean(value),...(detail?{detail}:{})});}
    try{
      row.initial=await actions.newChat(c.settings||{});
      if(c.history)for(const [i,reply] of c.history.entries()){
        const turn=await actions.send('接着讲第'+(i+1)+'段吧。',reply);
        row.events.push({role:'建楼',user:turn.floors.at(-2),assistant:turn.floors.at(-1),events:turn.events,ms:turn.durationMs});
      }
      const f=await actions.open();
      let input=c.input;
      if(c.map){
        const m=await buildPhysicalInput(f,page,c);
        input=m.text;row.map=m;
        if(c.map[0]==='route')check('真实出发注释逐字等于工单原句',input.slice(c.date.length).trim()===routeText);
        else {
          check('追加后保留的地址与用户草稿对应',m.actions.every(a=>a.address && input.includes(a.address)===(a.id!==c.remove)));
          if(c.map.length>1 && !c.remove)check('连续两处地址分别占一行',m.actions.every(a=>input.split('\n').map(s=>s.trim()).includes(a.address)));
        }
      }
      if(!c.map)await page.locator('#send_textarea').fill(input);
      const preview=await page.evaluate(async()=>LivingJapanBridge.session.preview());
      const previewUI=await assertDialogRecord(f,'preview',preview.prompt);
      const cal=c.day?await readCalendar(f,c.day,c.weatherMenu):null;
      const turn=await actions.send(input,'他们记下这一页，继续往前走。');
      const f2=await actions.open(),actualUI=await assertDialogRecord(f2,'actual',turn.actual?.prompt);
      const act=turn.actual;
      row.floors=turn.floors.map(x=>x.role==='system'?{index:x.index,role:x.role}:x);
      row.events.push({role:'交检',events:turn.events,ms:turn.durationMs,macro:act.diagnostics?.macro,method:act.diagnostics?.route,status:act.status});
      row.preview=evidence(preview);row.actual=evidence(act);
      row.localReceiver={status:act.status,payloadCharacters:turn.outgoing.length,bodyCharacters:act.prompt.length,bodyOffset:act.prompt?turn.outgoing.indexOf(act.prompt):null,receiverHasTaggedBackground:turn.outgoing.includes('<background_element>'),hostSignal:turn.events.find(e=>e.name==='GENERATE_AFTER_DATA')};
      row.display={actual:actualUI.rows,preview:previewUI.rows,calendar:cal?.rows};
      row.texts={actual:capture(act.prompt),actualPanel:capture(actualUI.prompt),preview:capture(preview.prompt),previewPanel:capture(previewUI.prompt)};
      if(cal){
        row.calendar=cal.full?evidence(cal.full):null;row.day={grid:cal.grid,params:cal.params,empty:cal.empty};
        row.texts.quick=capture(cal.quick);row.texts.calendarPanel=capture(cal.prompt);row.texts.calendar=capture(cal.full?.prompt);
      }
      const e=act.diagnostics,refIds=[...new Set([...row.actual.applied,...(row.calendar?.applied||[])].map(m=>m.id))];
      row.catalog=await f2.evaluate(({ids,source})=>{
        const l=LivingJapanView.ui.engine.data.materialLibrary;
        const rows=Object.fromEntries(ids.map(id=>{const f=l.fragments[id],k=l.categories[f?.categoryId];return [id,{category:f?.categoryId,name:f?.title,layer:k?.layer,source:f?.officialEventSourceId}];}));
        const key=source && Object.values(l.fragments).find(v=>v.officialEventSourceId===source)?.id;
        return {rows,eventId:key};
      },{ids:refIds,source:c.festival?.[0]});
      const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
      check('实际宏、出站事件与本地接收一致',(act.prompt ? row.localReceiver.bodyOffset>=0 : !row.localReceiver.receiverHasTaggedBackground) && act.status==='expanded' && Boolean(row.localReceiver.hostSignal?.hasBackground)===Boolean(act.prompt) && turn.events.map(v=>v.name).join('/')===macroEvents.join('/'));
      check('当前预览与上一轮实际入选ID相同',same(row.actual.ids,row.preview.ids));
      check('当前预览与上一轮实际正文逐字相同',act.prompt ? [row.texts.actualPanel,row.texts.preview,row.texts.previewPanel].every(v=>v===row.texts.actual) : !preview.prompt && actualUI.prompt==='本记录没有提示词正文。' && previewUI.prompt===actualUI.prompt);
      check('当前预览与上一轮实际可见行相同',same(row.display.actual,row.display.preview));
      if(c.focus)check('命中指定地点',row.actual.focus.includes(c.focus),row.actual.focus);
      if(c.single)check('只命中保留或手动输入的一个地点',same(row.actual.focus,[c.focus]),row.actual.focus);
      if(c.previous){
        const focusBlocks=(e.livingAreaExpansion?.outputContexts||[]).filter(b=>b.isFocus).map(b=>b.id);
        check('焦点标题只属于最后有效地点',same(focusBlocks,[c.focus]),focusBlocks);
        const directPart=act.prompt.split('## 地点详情')[1]?.split('## 关联街区与周边')[0]||'';
        check('前一个地点不占焦点标题',!directPart.includes('### 【'+mapNames[c.previous]+'】') && directPart.includes('### 【'+mapNames[c.focus]+'】'));
        row.displacedPlaces=e.placeMatch?.displacedPlaces||[];
        row.addressPrefixes=e.placeMatch?.addressPrefixes||[];
        const reason=c.id==='history-winner'?'older_floor_place':'later_valid_place';
        check('诊断区分同条替代和旧楼替代',row.displacedPlaces.some(x=>x.id===c.previous && x.keptId===c.focus && x.suppressionReason===reason),row.displacedPlaces);
      }
      if(c.weather)check('天气解析',row.actual.story.weather===c.weather,[c.weather,row.actual.story.weather]);
      if(c.unknownDate)check('超过深度的日期和地点未入选',!row.actual.story.date && !row.actual.focus.includes('04CL6'));
      if(c.id==='history'){
        const s=row.actual.channels.TN.sources;
        check('天气、时刻、地点、日期来自倒数1/2/3/4个AI楼',s.weather?.h===1 && s.timeRange?.h===2 && row.actual.placeHits.find(v=>v.id==='04CL6')?.source?.h===3 && s.date?.h===4);
        check('实际读优先标签并排除幕后干扰',Object.values(s).every(v=>v.tags?.includes('正文') && !v.seen.includes('台风来袭')) && row.actual.focus.length===1);
      }
      if(c.id==='region-bound_only')check('仅按地点关联不输出地区自动词条',row.actual.applied.every(v=>!v.region));
      if(c.id==='region-custom')check('自定义只带出日长类地区词条',row.actual.applied.filter(m=>m.region).length>0 && row.actual.applied.filter(m=>m.region).every(m=>row.catalog.rows[m.id]?.category==='tn.light.daylength'));
      if(c.requiredLayer)check('正式绑定的场所层 '+c.requiredLayer,row.actual.applied.some(v=>v.attached && row.catalog.rows[v.id]?.layer===c.requiredLayer));
      if(c.exclusive)check('仅出现专属现场稿',row.actual.exclusive.some(v=>v.id===c.exclusive));
      if(c.id==='route')check('时令气候与生活文化均真实入文',row.actual.applied.some(v=>row.catalog.rows[v.id]?.category==='tn.light.daylength') && row.actual.applied.some(v=>row.catalog.rows[v.id]?.category==='tn.seasonal.winter-heating'));
      if(c.weatherMenu){
        row.weatherOptions=cal.weatherOptions;
        check('天气菜单所有选项与实算状态一致',row.weatherOptions.every(v=>v.id===v.weather) && row.weatherOptions.some(v=>v.id===''));
        const five=['builtin:tn.surface.puddles:02','builtin:tn.seasonal.seasonal-street-use:07','builtin:tn.clothing.rainwear:04','builtin:tn.wildlife.birds:12','builtin:tn.plants.grass:04'];
        const typhoon=row.weatherOptions.find(v=>v.id==='typhoon');
        check('选择台风后补齐此前消失的五项正式资料',five.every(id=>typhoon.ids.includes(row.actual.applied.find(x=>x.id===id)?.pkg)),five);
      }
      if(c.festival){
        const [source,phase]=c.festival,id=row.catalog.eventId;
        const matches=row.actual.applied.filter(v=>v.id===id);
        check('正式活动 '+source+' 的日期阶段',id && (phase?matches.some(v=>v.phase===phase):!matches.length),matches);
        const formal=require('../data/materials/japan-ev-SDQ20261126.4.json').fragments.find(v=>v.id===source);
        const paragraphs=formal.body.trim().split(/\r?\n\s*\r?\n/).map(s=>s.trim());
        const appeared=paragraphs.flatMap((s,i)=>act.prompt.includes(s)?[i]:[]);
        const expected=phase==='during'?paragraphs.map((_,i)=>i):phase==='before'?formal.calendar.phaseParagraphs.before:[];
        check('背景中正式正文段落与阶段对应',same(appeared,expected),{appeared,expected,paragraphs:paragraphs.length});
      }
      if(c.excludedKeyword)check('被排除和优先标签外的词没有命中',!row.actual.lookups.some(x=>x.keyword?.includes('三社祭')) && !row.actual.applied.some(x=>row.catalog.rows[x.id]?.source==='FJPZ47KFM'));
      if(cal && (['key','key-history'].includes(c.id) || c.keywordCase)){
        const match=c.keywordCase||{text:'三社祭',source:'FJPZ47KFM'};
        const term=row.actual.applied.find(v=>row.catalog.rows[v.id]?.source===match.source);
        const delta=row.actual.ids.filter(id=>!row.calendar.ids.includes(id));
        check('聊天实读场外节庆关键词',term?.keyword && row.actual.lookups.some(v=>v.source?.from===(c.id==='key-history'?'assistant_history':'current_user') && v.keyword.includes(match.text)));
        check('沙盘仅按当前选定的四项条件，场外口语不混入',term && same(delta,[term.pkg]) && row.calendar.ids.every(id=>row.actual.ids.includes(id)) && !row.calendar.lookups.some(v=>v.keyword?.includes(match.text)));
        check('两边地点与拓扑仍一致、沙盘快读与其诊断仍一致',same(row.actual.focus,row.calendar.focus) && same(row.actual.expansion,row.calendar.expansion) && row.texts.quick===row.texts.calendarPanel);
      }else if(cal){
        check('日历快览与其诊断正文逐字相同',row.texts.calendar===row.texts.quick && row.texts.quick===row.texts.calendarPanel);
        check('日历和实际入选ID逐项一致',same(row.calendar?.ids,row.actual.ids));
        check('日历和实际展开下辖与周边逐项一致',same(row.calendar?.expansion,row.actual.expansion));
        check('日历和实际正文逐字相同',row.texts.quick===row.texts.actual);
        check('日历和实际屏内可见行相同',same(row.display.calendar,row.display.actual));
      }
    }catch(err){row.error=String(err.stack||err).slice(0,2200);}
    save();console.log(c.id,row.error||'',row.actual?.ids.length,JSON.stringify(row.assertions.filter(s=>!s.ok)));
  }
  if(process.env.LJ_ROUND30_PROOF===undefined)process.env.LJ_ROUND30_PROOF=file;
  const bad=stats.cases.filter(v=>(!partial||partial.includes(v.id)) && (v.error||v.assertions.some(a=>!a.ok)));
  assert.equal(bad.length,0,'未通过的实测场景：'+bad.map(v=>v.id).join(','));
  return {reportFile:file};
}
Object.assign(module.exports,{audit,assertDialogRecord,readCalendar});
