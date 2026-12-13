import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('日照和时间停滞分开解释，共用、沿用、另设月份时历法标记只在可填写处出现',systemBrowser,async t=>{
  const results=await runLayoutCheck(t,['desktop','portrait','mobile'],
    "import {openRealmCalendarDialog} from './realm-calendar-editor.js';",async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    frameElement.width=({desktop:1240,portrait:448,mobile:320})[layout];
    frameElement.height=({desktop:760,portrait:850,mobile:568})[layout];
    const check=(ok,msg)=>{if(!ok)throw Error(layout+' '+msg);};
    const raw={regions:{a:{id:'a',name:'王都'},b:{id:'b',name:'银月城',realmOverride:{
      realmId:'dark',worldCalendar:{cycleMode:'months',months:[{id:'m',index:1,name:'红月',days:27}],daylightProfile:'sunless',timeStasis:true}}}}};
    const data={materialLibrary:raw,worldCalendar:{cycleMode:'gregorian',daylightProfile:'reversed_season'}};
    for(const theme of ['day','night']){
      const pending=openRealmCalendarDialog({doc:document,data:()=>data,raw:()=>raw,theme,commit:()=>{throw Error('不保存试读');}});
      const q=s=>document.querySelector('[data-realm-editor] '+s),field=k=>q('[name='+k+']');
      const set=(k,value)=>{
        field(k).value=value;check(field(k).value===value,'选择 '+k);
        field(k).dispatchEvent(new Event('change',{bubbles:true}));
      };
      const sheet=document.querySelector('#lj-realm-calendar-style');
      if(!sheet.sheet)await new Promise(r=>sheet.addEventListener('load',r,{once:true}));
      const effect=()=>q('[data-light-effect]').innerText;
      const extra=()=>q('.lj-realm-extra summary').innerText;
      const marker=visible=>{
        check(extra().includes('历法标记')===visible,'折叠标题与实际不符 '+extra());
        q('.lj-realm-extra').open=true;
        check(!!field('realmId').getClientRects().length===visible,'标记多出或丢失');
      };
      check(field('daylightProfile').options.length===5 && effect().includes('半年'),'沿用的反季日照未解释 '+effect());
      marker(false);
      set('calendarMode','gregorian');
      check(effect().includes('时刻') && effect().includes('日期'),'公历日照');
      marker(false);
      set('daylightProfile','sunless');check(effect().includes('深夜') && effect().includes('钟点'),'永夜');
      set('daylightProfile','endless_day');check(effect().includes('正午') && effect().includes('钟点'),'永昼');
      set('daylightProfile','reversed_season');check(effect().includes('半年') && effect().includes('节日'),'反季');
      set('daylightProfile','');
      set('calendarMode','seasonal');marker(true);
      check(effect().includes('季节'),'四季历日照');
      set('timeStasis','true');
      check(q('[data-clock-effect]').innerText.includes('季节') && q('[data-clock-effect]').innerText.includes('天气'),'只记四季的时停');
      set('timeStasis','');
      set('calendarMode','custom');marker(true);
      check(effect().includes('月序') && field('realmId').placeholder.includes('自动'),'自定月表的日照和标记');
      set('monthName','风月');
      set('scope','a');marker(false);
      check(extra().includes('上级'),'本地与上级资料');
      set('calendarMode','bound:dark');marker(false);
      check(effect().includes('深夜') && q('[data-clock-effect]').innerText.includes('进入'),'共用历法的日照与时停');
      set('calendarMode','custom');marker(true);
      check(q('[data-marker-effect]').innerText.includes('共用'),'标记用途');
      for(const el of [q('.lj-realm-scroll'),q('[data-light-effect]'),q('.lj-realm-extra'),q('[data-clock-effect]')])
        check(el.clientWidth>0 && el.scrollWidth<=el.clientWidth+1,'内容被裁 '+el.outerHTML.slice(0,38));
      q('[data-realm-cancel]').click();check(!await pending,'取消写入');
    }
    const pending=openRealmCalendarDialog({doc:document,data:()=>({workCalendarBase:'free',materialLibrary:raw}),raw:()=>raw});
    const form=document.querySelector('[data-realm-editor] form');
    form.elements.timeStasis.value='true';form.elements.timeStasis.dispatchEvent(new Event('change',{bubbles:true}));
    check(form.querySelector('[data-clock-effect]').textContent.includes('不生效'),'没有日历时不应承诺时间停滞');
    form.querySelector('[data-realm-cancel]').click();await pending;
  },{},{waitForFrames:true});
  assert.deepEqual(results,['ok','ok','ok']);
});
