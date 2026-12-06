'use strict';
const assert=require('node:assert/strict');
module.exports=async function({page,f,press,loc,hash,endpoint,filtered=false}){
  const cases=filtered ? [['丰洲未署名子楼内递补个人收藏书店',11,20,'17:00','大雪','丰洲Bayside Cross']] : [
    ['广域普通日',11,16,'17:00','大雪','博品馆TOY PARK银座本店'],
    ['工单指定日期',11,20,'17:00','大雪','博品馆TOY PARK银座本店'],
    ['一般日期变化',11,22,'17:00','大雪','博品馆TOY PARK银座本店'],
    ['有节前段的女儿节提前一天',3,2,'15:00','晴朗','博品馆TOY PARK银座本店'],
    ['全国女儿节正日',3,3,'15:00','晴朗','博品馆TOY PARK银座本店'],
    ['没有节前段的羽子板市提前两天',12,15,'15:00','晴朗','浅草寺'],
    ['会场时段天气匹配',12,18,'15:00','晴朗','浅草寺'],
    ['会场时段不符',12,18,'06:00','晴朗','浅草寺'],
    ['会场天气不符',12,18,'15:00','下雨','浅草寺'],
    ['会场未指定天气',12,18,'15:00','','浅草寺'],
    ['川越祭会场晴天时段',10,16,'15:00','晴朗','川越冰川神社'],
    ['川越祭会场不符天气',10,16,'15:00','大雪','川越冰川神社'],
    ['横滨游行正日·晴朗15时',5,3,'15:00','晴朗','山下公园'],
    ['横滨游行正日·晴朗清晨',5,3,'06:00','晴朗','山下公园'],
    ['横滨游行正日·大雪15时',5,3,'15:00','大雪','山下公园'],
    ['横滨游行正日·未指定天气',5,3,'15:00','','山下公园'],
    ['同日存在真实端午预告、无节前段的横滨游行',5,2,'15:00','晴朗','山下公园'],
    ['前楼已落定地区，用户只重复店名',11,20,'17:00','大雪','博品馆TOY PARK银座本店','short'],
    ['前楼已落定地点，用户只续写动作',11,20,'17:00','大雪','博品馆TOY PARK银座本店','backscan'],
  ];
  const proof={host:'8964',layout:page.viewportSize(),method:'实际开启日历、选日、展开快览、跳转诊断，与同一临时聊天楼层和输入比较。所有宿主写入隔离。',cases:[]};
  proof.servedSHA256=await f.evaluate(async()=>{
    const path=new URL('../',location.href), names=['ui/story-calendar.js','src/legacy/engine.js','src/material-library.js','src/material-leaf-import.js','src/place-identities.js'];
    return Object.fromEntries(await Promise.all(names.map(async name=>{
      const response=await fetch(new URL(name,path));if(!response.ok)throw Error(name+': '+response.status);
      const bin=await response.arrayBuffer();
      const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',bin));
      return [name,[...bytes].map(b=>b.toString(16).padStart(2,'0')).join('')];
    })));
  });
  if(filtered){
    await f.evaluate(async()=>{
      const {engine,bridge}=LivingJapanView.ui;
      const settings=engine.normalizeSettings({favoritePlaceIds:['06HNJ'],placeExpansion:{onlyIntroducedOrFavorite:true,members:'all',showOmitted:true}});
      await bridge.session.runtime.saveSettings(settings);
    });
  }
  for(const [name,month,day,time,weather,place,context] of cases){
    const qualifier=filtered?'东京都 江东区 丰洲站·LaLaport周边 丰洲Bayside Cross':(place==='山下公园'?'神奈川县 横滨市 中区':place==='川越冰川神社'?'埼玉县 川越市':'东京都 '+(place==='浅草寺'?'台东区':'中央区'))+' '+place;
    const floor='2021年'+month+'月'+day+'日 '+time+' '+weather+(context?' '+qualifier:'');
    if(await loc('[data-story-peek-action="close"]').count())await press('[data-story-peek-action="close"]');
    await page.evaluate(async text=>{
      const st=await import('/script.js');st.chat.splice(0,st.chat.length,{name:'故事',is_user:false,mes:text});
    },floor);
    const input=context==='short'?place:context==='backscan'?'我们继续走吧。':qualifier;
    await page.locator('#send_textarea').fill(input);
    const summarize=r=>({ids:r.packageIds,prompt:r.prompt,focus:r.diagnostics.placeMatch?.directPlaceIds,
      selection:r.diagnostics.livingAreaExpansion?.peerSelections,
      exclusive:(r.diagnostics.placeExclusiveEntries?.selected||[]).map(e=>e.id),events:(r.diagnostics.materialPipeline?.selected||[]).filter(e=>e.calendar).map(e=>[e.id,e.phaseStage])});
    const daily=await f.evaluate(async()=>LivingJapanView.ui.bridge.session.preview());
    await press('[data-story-peek-toggle]');
    await loc('.lj-calendar').waitFor();
    await f.waitForFunction(()=>document.querySelector('.lj-calendar')?.inert===false);
    if(await loc('[data-cal-return]').count())await press('[data-cal-return]');
    await press('[data-cal-day="'+day+'"]');
    await f.waitForFunction(()=>LivingJapanView.ui.storyCalendar.result?.packageIds,null,{timeout:45000});
    if(!await loc('.lj-cal-output>summary').count()){
      const debug=await f.evaluate(()=>({params:LivingJapanView.ui.storyCalendar.params,res:LivingJapanView.ui.storyCalendar.result?.packageIds,tiles:document.querySelector('.lj-peek-grid')?.textContent,source:document.querySelector('.lj-cal-forecast')?.textContent,active:document.querySelector('.lj-cal-trial-info')?.textContent}));
      throw Error(JSON.stringify({name,daily:daily.packageIds,place:daily.diagnostics.placeMatch,time:daily.diagnostics.restoredStoryState,debug}).slice(0,5000));
    }
    const plan=await f.evaluate(()=>LivingJapanView.ui.storyCalendar.result);
    const params=await f.evaluate(()=>LivingJapanView.ui.storyCalendar.params);
    const grid=await loc('[data-cal-day="'+day+'"]').evaluate(n=>({label:n.ariaLabel,ids:JSON.parse(n.dataset.calEventIds),tones:[...n.querySelectorAll('i')].map(mark=>mark.dataset.tone)}));
    const seven=await loc('.lj-cal-list').innerText();
    const nearby=await f.locator('.lj-cal-list [data-cal-event-id],.lj-cal-season [data-cal-event-id]').evaluateAll(ns=>ns.map(n=>({id:n.dataset.calEventId,tone:n.querySelector('[data-tone]')?.dataset.tone,display:n.textContent})));
    await press('.lj-cal-output>summary');
    await f.waitForFunction(()=>LivingJapanView.ui.storyCalendar.result?.prompt && !document.querySelector('.lj-cal-output pre').innerText.includes('正在提取'));
    const full=await f.evaluate(()=>LivingJapanView.ui.storyCalendar.result);
    const quick=await loc('.lj-cal-output pre').textContent();
    await press('[data-story-peek-action="diagnostic"]');
    await press('[data-lj-diag-tab="prompt"]');
    await f.waitForFunction(()=>document.querySelector('.is-prompt pre')?.textContent?.includes('background_element'),null,{timeout:12000});
    const shown=await loc('.is-prompt pre').textContent();
    const clean=s=>s?.replace(/\r\n/g,'\n') || '';
    const plain=summarize(daily),trial=summarize(full),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const sample={name,floor,input,params:params.text,grid,seven,nearby,focus:[plain.focus,trial.focus],
      ids:{daily:plain.ids,plan:plan.packageIds,full:trial.ids},events:[plain.events,trial.events],
      hashes:[plain.prompt,quick,trial.prompt,shown].map(s=>hash(clean(s))),lengths:[plain.prompt,quick,trial.prompt,shown].map(s=>clean(s).length),
      expansionEqual:same(plain.selection,trial.selection),idsEqual:same(plain.ids,plan.packageIds)&&same(plan.packageIds,full.packageIds)};
    sample.fullTextExact=[quick,trial.prompt,shown].every(value=>value===plain.prompt);
    sample.selectedDayAgreement=grid.ids.every(id=>plain.events.some(e=>e[0]===id)||plain.exclusive.includes(id)) && plain.events.every(([id])=>grid.ids.includes(id));
    sample.nearbyContainsSelected=grid.ids.every(id=>nearby.some(row=>row.id===id));
    sample.equal=sample.fullTextExact&&sample.expansionEqual&&sample.idsEqual&&sample.selectedDayAgreement&&sample.nearbyContainsSelected;
    if(filtered){
      const names=await f.evaluate(async()=>{
        const {catalog}=LivingJapanView.ui.bridge;
        return Promise.all(['06HNE','06HNI','06HNJ'].map(async id=>[id,(await catalog.resolve(id)).name]));
      });
      const section=r=>r.diagnostics.livingAreaExpansion.sections.find(row=>row.ownerId==='06HNE' && row.layer==='in');
      const own=section(daily),calendar=section(full);
      assert.ok(own && calendar,JSON.stringify(daily.diagnostics.livingAreaExpansion.sections));
      assert.deepEqual(plain.focus,['06HNE']);assert.deepEqual(plain.focus,trial.focus);
      assert.deepEqual(own.outputIds,['06HNJ']);assert.deepEqual(own.outputIds,calendar.outputIds);
      assert(quick.includes(names[2][1]));
      sample.filteredBookstore={settings:{favoritePlaceIds:['06HNJ'],onlyIntroducedOrFavorite:true,members:'all',showOmitted:true},names,daily:own,calendar,promptContainsBookstore:true};
    }
    if(name.includes('女儿节')){
      const isNotice=day===2;
      assert(grid.tones.includes(isNotice?'notice':'annual'));
      assert(nearby.some(row=>row.display.includes('女儿节')&&row.tone===(isNotice?'notice':'annual')));
      assert(plain.events.some(([,stage])=>stage===(isNotice?'before':'during')));
      assert.equal(quick.includes('节前街景参考'),isNotice);
    }
    if(name.startsWith('横滨游行正日')){
      const match=weather!=='大雪' && time==='15:00';
      const id=await f.evaluate(()=>Object.values(LivingJapanView.ui.engine.data.materialLibrary.fragments).find(v=>v.officialEventSourceId==='FH4W14F1N').id);
      assert.equal(grid.ids.includes(id),match,name);assert.equal(plain.events.some(([key])=>key===id),match,name);
    }
    if(name==='工单指定日期')sample.prompt=trial.prompt;
    if(name.includes('羽子板市提前'))assert(!grid.tones.includes('notice'));
    assert.ok(sample.equal,name+': '+JSON.stringify({grid,nearby,evt:plain.events,exclusive:plain.exclusive,ids:sample.idsEqual,text:sample.fullTextExact,focus:sample.focus}));
    if(!sample.equal){
      const lines=s=>clean(s).split('\n');const a=lines(plain.prompt),b=lines(quick);
      sample.differences={dailyLines:a.filter(s=>!b.includes(s)),trialLines:b.filter(s=>!a.includes(s))};
    }
    console.log(name,sample.equal,sample.focus,sample.ids.daily.length,sample.ids.full.length,sample.hashes.map(h=>h.slice(0,8)));
    proof.cases.push(sample);
    require('node:fs').writeFileSync(require('node:path').join(require('node:os').tmpdir(),'lj-round30-samples.json'),JSON.stringify(proof,null,2));
  }
  // Send the actual draft through the isolated SillyTavern/Horde endpoint.
  await press('[title="关闭"],#closeButton');
  await page.locator('#send_but').click();
  await page.waitForFunction(()=>LivingJapanBridge.session.runtime.getLastActualInjection()?.completedAt,null,{timeout:30000});
  const actual=await page.evaluate(()=>LivingJapanBridge.session.runtime.getLastActualInjection());
  const prior=proof.cases.at(-1);
  const outgoing=endpoint.find(s=>s.includes(actual.prompt || '\u0000'));
  proof.outbound={case:prior.name,ids:actual.packageIds,promptHash:hash(actual.prompt),characters:actual.prompt.length,receiverIncludesActual:Boolean(outgoing),sameAsCalendar:hash(actual.prompt)===prior.hashes[2] && JSON.stringify(actual.packageIds)===JSON.stringify(prior.ids.full)};
  assert.ok(outgoing && proof.outbound.sameAsCalendar,JSON.stringify(proof.outbound));
  return proof;
};
