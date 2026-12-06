import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

test('编辑弹窗字号、方向锁与高度记忆覆盖重绘、窄屏、隐藏和小幅变化',systemBrowser,async t=>{
  const layouts=['desktop','portrait','mobile'];
  const imports="import {mountTextareaHeights} from '/ui/textarea-heights.js'; import {openPlaceExclusiveModal} from '/src/place-exclusive-entries.js';";
  const results=await runLayoutCheck(t,layouts,imports,async()=>{
    const check=(ok,message)=>{if(!ok) throw Error(message);};
    const layout=new URL(location.href).searchParams.get('layout');
    const width={desktop:1000,portrait:640,mobile:360}[layout];
    frameElement.style.width=width+'px';frameElement.style.height='844px';
    const preferences={textareaHeights:{exclusiveBody:510,exclusiveKw:130,'condition:localTerms':120,placeSummary:110,placeBody:340}};
    const state={livingJapanUIPreferences:preferences}; let writes=0;
    const store={async update(change){change(state); writes++;}};
    const stop=mountTextareaHeights(document,store,preferences);
    const tick=()=>new Promise(done=>setTimeout(done,0));
    const place={id:'08AKP',name:'验收地点'};
    const entries=['a','b'].map(id=>({id,placeId:place.id,title:id,body:'测试正文'}));
    const open=()=>openPlaceExclusiveModal({doc:document,entity:place,existingEntries:entries,entryId:'a',onSave:()=>entries});
    const css=e=>getComputedStyle(e);
    const modal=()=>document.querySelector('.lj-ex-dialog');
    const get=selector=>modal().querySelector(selector);
    const body=()=>get('[data-ex-body]');
    function pointer(node,event,atHandle=true){
      const r=node.getBoundingClientRect();
      node.dispatchEvent(new PointerEvent(event,{bubbles:true,button:0,pointerId:1,clientX:r.right-(atHandle?3:30),clientY:r.bottom-3}));
    }
    let pending=open();await tick();
    for(const theme of ['day','night']){
      document.body.dataset.theme=theme;
      check(css(body()).fontSize==='15px' && css(body()).lineHeight==='27px' && css(body()).minHeight==='180px','正文字号、行距和下限');
      check(css(body().parentElement).fontSize==='12.5px' && css(get('[data-ex-kw]')).fontSize==='14px' && css(get('[data-ex-title]')).fontSize==='14px','说明与输入分级');
      check(modal().offsetWidth===Math.min(640,innerWidth-20) && body().offsetWidth<=modal().clientWidth,'窗口响应宽度 '+modal().offsetWidth+' / '+innerWidth);
      check(css(body()).resize==='vertical' && body().offsetHeight===510 && get('[data-ex-kw]').offsetHeight===130,'初挂从各自槽恢复高度');
    }
    check(writes===0,'初挂没有写入');
    pointer(body(),'pointerdown');body().style.height='513px';pointer(body(),'pointerup');await tick();
    check(writes===0,'不足六像素不保存');
    pointer(body(),'pointerdown',false);body().style.height='505px';pointer(body(),'pointerup');await tick();
    check(writes===0,'不是拖手柄不保存');
    pointer(body(),'pointerdown');body().style.height='406px';pointer(body(),'pointerup');await tick();
    check(writes===1 && preferences.textareaHeights.exclusiveBody===406,'拖手柄记住真实高度');
    get('[data-ex-nav="next"]').click();await tick();
    check(body().offsetHeight===406 && get('[data-ex-kw]').offsetHeight===130,'翻页恢复不同高度');
    get('[data-ex-cancel]').click();await pending;
    pending=open();await tick();check(body().offsetHeight===406,'重新开窗恢复');
    frameElement.style.height='450px';await tick();window.dispatchEvent(new Event('resize'));
    check(body().offsetHeight===279 && preferences.textareaHeights.exclusiveBody===406,'小窗钳制不改大窗记忆');
    get('[data-ex-cancel]').click();await pending;
    const fixture=document.createElement('div');
    fixture.innerHTML='<section class="lj-condition-dialog"><textarea name="localTerms"></textarea></section><textarea data-place-field="summary"></textarea><textarea data-place-body="slot-1"></textarea>';
    document.body.append(fixture);await tick();
    const [condition,summary,main]=fixture.querySelectorAll('textarea');
    check(condition.offsetHeight===120 && summary.offsetHeight===110 && main.offsetHeight===279,'高级条件、简介、地点正文独立恢复');
    check(css(condition).resize==='vertical' && css(summary).boxSizing==='border-box','通用字段样式一致');
    pointer(condition,'pointerdown');condition.hidden=true;pointer(condition,'pointerup');await tick();
    check(writes===1 && preferences.textareaHeights['condition:localTerms']===120,'隐藏不误写');
    fixture.innerHTML='<div class="lj-reader-main" style="height:240px"><textarea class="text-editor"></textarea></div>';await tick();
    const reader=fixture.querySelector('textarea');
    pointer(reader,'pointerdown');pointer(reader,'pointerup');await tick();
    check(!reader.classList.contains('lj-textarea-sized') && writes===1,'轻点手柄仍随阅读器自然伸缩');
    pointer(reader,'pointerdown');reader.style.height='153px';pointer(reader,'pointerup');await tick();
    check(reader.offsetHeight===153 && preferences.textareaHeights.readerBody===153,'弹性阅读器能缩短并记住高度');
    fixture.remove();stop();
  });
  assert.deepEqual(results,layouts.map(()=>'ok'));
});

test('独立阅读器日夜分片栏头、微卡片与地区页来源和触发胶囊一致',systemBrowser,async t=>{
  const imports="import {placeReaderSections} from '/ui/place-reader-sections.js'; import {exclusiveCharTag,exclusiveConditionPills} from '/src/place-exclusive-entries.js';";
  const layouts=['desktop','portrait','mobile'];
  const results=await runLayoutCheck(t,layouts,imports,async()=>{
    const check=(ok,message)=>{if(!ok)throw Error(message);};
    const entries=[{id:'a',title:'自带',source:'author',body:'两行\n正文',conditions:{weatherTypes:['rain']}},
      {id:'b',title:'改稿',source:'author',customized:true,body:'新内容',conditions:{months:[9]}},
      {id:'c',title:'写手稿',body:'原创',conditions:{startDate:'01-01',endDate:'02-15'}}];
    const fixture=document.createElement('div');document.body.append(fixture);
    for(const author of [false,true]){
      fixture.innerHTML=placeReaderSections({id:'08AKP',name:'地点'},{entries,fragments:[]},'常驻正文',author,{});
      const rows=fixture.querySelectorAll('.lj-reading-entry');
      check(rows.length===3 && Boolean(fixture.querySelector('[data-reader="exclusive-edit"]'))===author,'两种阅读模式');
      const local=selector=>fixture.querySelector(selector);
      check(local('[data-place-reading-section="exclusive"] > header').textContent.includes('3 条'),'栏头总数');
      for(const theme of ['day','night']){
        document.body.dataset.theme=theme;
        const head=type=>getComputedStyle(local('[data-place-reading-section="'+type+'"]>header'));
        check(head('body').borderInlineStartWidth==='3px' && head('exclusive').borderInlineStartColor!==head('body').borderInlineStartColor,'常驻与专属的栏头有不同色标');
        for(const [i,row] of [...rows].entries()){
          const tag=row.querySelector('.lj-exclusive-char-tag'), cond=row.querySelector('.lj-exclusive-conditions');
          check(tag.outerHTML===exclusiveCharTag(entries[i]) && cond.outerHTML===exclusiveConditionPills(entries[i]),'与地区/地点编辑共用字数来源和完整条件');
          const card=getComputedStyle(row);
          check(card.borderTopWidth==='1px' && card.borderRadius==='7px' && card.paddingInlineStart==='10px','每条分片微卡片');
        }
      }
    }
  });
  assert.deepEqual(results,layouts.map(()=>'ok'));
});
