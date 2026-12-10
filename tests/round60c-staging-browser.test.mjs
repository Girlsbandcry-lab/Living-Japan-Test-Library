import assert from 'node:assert/strict';
import test from 'node:test';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('真实浏览器操作待审台，三种窗口的昼夜原位提示、分类手选、另建及切片/材料归档',systemBrowser,async t=>{
  const helpers="const ok=(x,m)=>{if(!x)throw Error(m)};const click=(h,s)=>{const n=h.querySelector(s);ok(n,s);n.click()};const change=(input,value,kind)=>{input.value=value;input.dispatchEvent(new Event(kind,{bubbles:true}))};";
  const layouts=['desktop','portrait','mobile'];
  assert.deepEqual(await runLayoutCheck(t,layouts,helpers,async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    frameElement.height=layout==='desktop'?760:800;
    const ext=document.createElement('iframe');document.body.append(ext);
    const open=await new Promise((ready,error)=>{
      ext.contentWindow.ready=ready;ext.contentWindow.failed=error;
      const loader=ext.contentDocument.createElement('script');
      loader.textContent="import('/ui/workbench.js').then(m=>window.ready(m.openAuthorWorkbench),window.failed)";
      ext.contentDocument.body.append(loader);
    });
    const api=await open({bridge:{board:{id:'japan'},baseUrl:location.origin+'/',context:{},
      fetcher:async()=>({ok:true,json:async()=>({world_names:[],entries:{}})})}});
    const h=api.shell, st=api.state, draft=st.projects.get(st.activeKey).draft;
    try{
      const css=h.ownerDocument.querySelector('link[data-lj-workbench-css]');
      if(!css.sheet)await new Promise((ready,failed)=>{css.addEventListener('load',ready,{once:true});css.addEventListener('error',failed,{once:true});});
      const id='@work:'+draft.authorId+'/'+draft.workId+'/p0001';draft.packKind='standalone-board';
      draft.workbenchCategories=[{id:'harbour-stall',layer:'IN',name:'港口面摊',nodeRole:'place_type'}];
      draft.places=[{id,name:'港口',type:'旧分类',subMapPos:{u:.22,v:.38},hasSubMap:true,subMapImage:'原图数据',summary:'原文'}];
      st.aiSubMode='workspace';st.manualPasteOpen=true;st.targetNodeForAi=id;click(h,'[data-wb-tab="ai"]');
      const raw=['=== ITEM: PLACE ===','NAME: 港口','TYPE: 州','SUMMARY: 海滨港口','=== BODY ===','堤上可见塔灯。','=== END ===',
        '=== ITEM: SLICE ===','PARENT: 港口','TITLE: 夜灯','TYPE: 港口面摊','=== BODY ===','灯在深夜重新亮起。','=== END ===',
        '=== ITEM: MAT ===','CHANNEL: EV','TITLE: 港区庆典','BRANCH: 港区活动','=== BODY ===','傍晚响起乐声。','=== END ==='].join('\n');
      change(h.querySelector('[data-ai-el="pasteBox"]'),raw,'input');click(h,'[data-ai-act="compile-paste"]');
      if(layout!=='desktop')click(h,'[data-studio-pane="staging"]');
      ok(h.querySelectorAll('[data-stg-type]').length===3,'三种候选都有选择器');
      for(const theme of ['day','night']){
        if(st.theme!==theme)click(h,'[data-wb-act="toggle-theme"]');
        const emphasis=h.querySelector('.wb-staging-destination.is-update');
        ok(emphasis?.textContent.includes(id),'原位目标显示编号');
        ok(parseFloat(getComputedStyle(emphasis).borderInlineStartWidth)>=2,'原位主题可见 '+layout+theme);
        const card=h.querySelector('.wb-staging-card');
        ok(card.clientWidth>0 && card.scrollWidth<=card.clientWidth+1,'待审卡横向溢出 '+[layout,theme,card.clientWidth,card.scrollWidth]);
      }
      click(h,'[data-stg-type]');click(h,'[data-type-section="board"]');
      click(h,'[data-container-group="3"]');click(h,'[data-container-name="扇区"]');
      const summary=h.querySelector('[data-stg-field="summary"]');change(summary,'人工修订的港口简介','input');
      click(h,'[data-ai-act="commit-staging"]');
      ok(draft.places.length===1 && draft.places[0].id===id && draft.places[0].summary==='人工修订的港口简介','确实原位改稿');
      ok(draft.places[0].subMapImage==='原图数据' && draft.places[0].subMapPos.u===.22,'原图原位保留');
      ok(draft.places[0].type==='扇区' && draft.places[0].exclusiveEntries[0].type==='港口面摊','分类分属地点及其切片');
      ok(draft.workbenchMaterials.at(-1).branch==='港区活动','材料归档');
      click(h,'[data-wb-tab="ai"]');
      if(layout!=='desktop')click(h,'[data-studio-pane="discussion"]');
      change(h.querySelector('[data-ai-el="pasteBox"]'),raw.split('=== ITEM: SLICE')[0].replace('TYPE: 州','TYPE: 港口面摊'),'input');
      click(h,'[data-ai-act="compile-paste"]');if(layout!=='desktop')click(h,'[data-studio-pane="staging"]');
      change(h.querySelector('[data-stg-field="destination"]'),'new','change');
      ok(!h.querySelector('.wb-staging-destination.is-update'),'明确另建移除原位高亮');
      click(h,'[data-ai-act="commit-staging"]');ok(draft.places.length===2,'同名另建');
    }finally{api.destroy();ext.remove();}
  },{'/fixture/workbench-layouts.json':{}}),layouts.map(()=>'ok'));
});
