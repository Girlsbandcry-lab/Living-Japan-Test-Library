import assert from 'node:assert/strict';
import test from 'node:test';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

test('片区确认逐人编辑舞台、侧写和偏好，四槽理由独立，三种尺寸与日夜可读',systemBrowser,async t=>{
  const imports = "import {createAnchorViews} from '/src/cast-anchor-modal-views.js';import {createAnchorEvents} from '/src/cast-anchor-modal-events.js';";
  const results = await runLayoutCheck(t,['desktop','portrait','mobile'],imports,async()=>{
    const css = document.createElement('link');
    css.rel='stylesheet'; css.href='/src/cast-interaction-ui.css';
    await new Promise(resolve=>{css.onload=resolve; document.head.append(css);});
    frameElement.height=760;
    const dialog=document.createElement('dialog');
    dialog.id='living-japan-anchor-dialog'; dialog.className='lj-anchor-dialog';
    dialog.innerHTML='<div class="lj-cmodal-shell"><div class="lj-cmodal-body"></div><div class="lj-cmodal-foot"></div></div>';
    document.body.append(dialog); dialog.showModal();
    const body=dialog.querySelector('.lj-cmodal-body'), foot=dialog.querySelector('.lj-cmodal-foot');
    const area={areaKey:'A',label:'沿河商学混合片区',summary:'地区简介'};
    const other={areaKey:'B',label:'站东生活区',summary:'另一地区简介'};
    const old={name:'南方',profile:'旧存档单段画像',homeAreaKeys:['A'],workAreaKeys:['A','B'],
      recommendations:[{areaKey:'A',reason:'旧分配理由'},{areaKey:'B',reason:'旧工作地点理由'}]};
    const state={selectedScopeIds:new Set(),scopedAreas:[area,other],scopedAreaByKey:new Map([['A',area],['B',other]]),step2Phase:'slots',
      stageTone:'学校和车站之间保留成片民居，早班商店比学生更早开门。'.repeat(5),step2PreferenceText:'均可步行上下学',batchCandidates:[{name:'晓'}],
      suggestedCharacters:[{name:'晓',homeAreaKeys:['A'],workAreaKeys:['A'],identity:'毕业生',livingStandard:'节俭',
        workAttitude:'重视准时',hobbies:'慢跑',homeRecommendations:[{areaKey:'A',reason:'回家步行路短'}],
        workRecommendations:[{areaKey:'A',reason:'营业至深夜方便交班，遇上大雨仍可步行通勤'}]},old]};
    const views=createAnchorViews({modalState:state,getBackNavigation:()=>({action:'back',label:'返回'})});
    function render(){const out=views.renderWizardStep2BodyAndFoot();body.innerHTML=out.body;foot.innerHTML=out.foot;}
    let retried=false;
    const events=createAnchorEvents({modalState:state,views,dom:{bodyScroll:body},render,
      workflow:{runStep3CandidatesPropose:async options=>{retried=options.onlyMissing===false;}}});
    dialog.addEventListener('input', events.handleInput);dialog.addEventListener('change',events.handleChange);
    dialog.addEventListener('click',events.handleClick);
    render();
    function check(value,message){if(!value) throw Error(message);}
    function fill(selector,value){const field=body.querySelector(selector);field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));}
    function person(name){const select=body.querySelector('[data-step2-review-character]');select.value=name;select.dispatchEvent(new Event('change',{bubbles:true}));}
    const reason=(slot,key)=>'[data-step2-area-reason][data-slot-field="'+slot+'AreaKeys"][data-area-key="'+key+'"]';
    for(const theme of ['day','night']){
      dialog.dataset.theme=theme;
      check(body.querySelectorAll('[data-step2-char]').length===1 && body.querySelectorAll('[data-add-char-area]').length===4,'一次仅展开一人四槽');
      const rows=Array.from(body.querySelectorAll('.lj-cmodal-area-slot-row'),e=>e.textContent);
      check(rows[0].includes('回家步行路短') && !rows[0].includes('方便交班') && rows[2].includes('仍可步行通勤'),'同一片区的居住和工作理由应各自完整');
      const bounds=dialog.getBoundingClientRect();
      check([...dialog.querySelectorAll('input,textarea,select,button,.lj-cmodal-area-choice')].every(e=>{
        const rect=e.getBoundingClientRect();return rect.width>0 && rect.left>=bounds.left-1 && rect.right<=bounds.right+1;
      }),'长理由或控件越界');
      const stage=body.querySelector('[data-step2-stage-tone]');
      check(stage.scrollHeight<=stage.clientHeight+1,'标准长度的舞台基调无需在框内滚动');
      const detail=body.querySelector(reason('work','A'));
      check(detail.scrollHeight<=detail.clientHeight+1 && detail.getAttribute('aria-label').includes('沿河商学混合片区'),'长理由换行完整、有可访问名称');
      const colors=getComputedStyle(stage);
      check(colors.backgroundColor===(theme==='day'?'rgb(255, 255, 255)':'rgb(27, 47, 71)'),'日夜主题');
    }
    fill('[data-step2-stage-tone]','改为夜间河港');fill('[data-step2-pref]','须沿河步行');
    for(const key of ['identity','livingStandard','workAttitude','hobbies']) fill('[data-step2-profile="'+key+'"]','改过的'+key);
    fill('[data-step2-char-pref]','靠近车站');fill('[data-step2-alias]','阿晓');
    fill(reason('home','A'),'方便照顾家人');fill(reason('work','A'),'');
    person('南方');
    check(body.querySelector('[data-step2-profile="profile"]').value==='旧存档单段画像' && body.textContent.includes('旧分配理由'),'旧画像和理由');
    fill(reason('home','A'),'');check(body.querySelector(reason('work','A')).value==='旧分配理由','旧共享理由只改所选槽');
    const add=body.querySelector('[data-add-char-area="1:homeAreaKeys"]');
    add.value='B';add.dispatchEvent(new Event('change',{bubbles:true}));
    check(body.querySelector(reason('home','B')).value==='' && body.querySelector(reason('work','B')).value==='旧工作地点理由','手动追加同名片区不串用旧理由');
    fill(reason('home','B'),'步行回家');fill('[data-step2-profile="profile"]','旧画像修改');person('晓');
    check(body.querySelector(reason('home','A')).value==='方便照顾家人' && body.querySelector(reason('work','A')).value==='','新槽理由可独立编辑和清空');
    person('南方');
    check(body.querySelector(reason('home','A')).value==='' && body.querySelector(reason('home','B')).value==='步行回家' && old.recommendations[0].reason==='旧分配理由','手动理由和旧槽清空均可回读');
    body.querySelector('[data-anchor-action="remove-char-area"][data-slot-field="homeAreaKeys"][data-area-key="B"]').click();
    check(!body.querySelector(reason('home','B')) && body.querySelector(reason('work','B')).value==='旧工作地点理由','删除该片区单槽，不影响其他槽');
    person('晓');
    check(old.profile==='旧画像修改' && !old.hobbies,'修改只属于对应角色');
    check(body.querySelector('[data-step2-stage-tone]').value==='改为夜间河港' && body.querySelector('[data-step2-pref]').value==='须沿河步行','切人后全局编辑保留');
    check([...body.querySelectorAll('[data-step2-profile]')].every(e=>e.value==='改过的'+e.dataset.step2Profile),'切人后四项侧写保留');
    check(body.querySelector('[data-step2-char-pref]').value==='靠近车站' && body.querySelector('[data-step2-alias]').value==='阿晓','个人偏好与简称保留');
    const compact={name:'雾枝',profile:'高中生，晚间兼职',areaReason:'靠近学校',sharedAreaKeys:['A'],
      recommendations:[{areaKey:'A',reason:'靠近学校'}]};
    state.suggestedCharacters.push(compact);render();person('雾枝');
    check(body.querySelectorAll('[data-add-char-area]').length===1,'新协议只确认共用的活动大区');
    fill('[data-step2-profile="areaReason"]','课后步行打工');
    fill('[data-step2-profile="profile"]','喜爱唱片的高中生');
    const shared=body.querySelector('[data-add-char-area="2:sharedAreaKeys"]');
    shared.value='B';shared.dispatchEvent(new Event('change',{bubbles:true}));
    check(body.querySelector('[data-add-char-area="2:sharedAreaKeys"]').disabled && compact.sharedAreaKeys.length===2,'两大区可以确认');
    body.querySelector('[data-anchor-action="remove-char-area"][data-slot-field="sharedAreaKeys"][data-area-key="A"]').click();
    person('晓');person('雾枝');
    check(compact.sharedAreaKeys.join()==='B' && compact.areaReason==='课后步行打工' &&
      body.querySelector('[data-step2-profile="profile"]').value==='喜爱唱片的高中生','换区和换人物后保留一份理由与侧写');
    foot.querySelector('[data-anchor-action="run-step3-propose"]').click();
    check(retried && foot.querySelector('[data-anchor-action="goto-step"]'),'先前候选和重新生成都有入口');
  });
  assert.deepEqual(results,['ok','ok','ok']);
});
