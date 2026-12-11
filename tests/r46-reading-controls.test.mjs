import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {exclusiveProseView} from '../src/place-exclusive-entries.js';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

test('地点详情有两条起折叠，一条长文展开，编辑和独立阅读维持全文', () => {
  const ui = {}, entity = {id:'08AKP'};
  const view = (entries,context,compact) => exclusiveProseView(ui,entity,context,entries,compact);
  const one = [{id:'a',body:'文'.repeat(1200)}];
  assert.equal(view(one,'detail',true).rowClass(one[0]),'');
  assert.equal(view(one,'detail',true).toggleAll,'');
  one[0].body += '字';
  assert.equal(view(one,'detail',true).rowClass(one[0]),'');
  const two=[...one,{id:'b',body:'文'}];
  assert.match(view(two,'detail',false).rowClass(two[0]),/collapsed/);
  const four = Array.from({length:4},(_,i)=>({id:String(i),body:'短文'}));
  assert.match(view(four,'detail',true).rowClass(four[0]),/collapsed/);
  for(const context of ['editor','reader']) assert.equal(view(four,context,false).rowClass(four[0]),'');
});

test('点击收展只切换正文显示，条件、暂停提示与编辑操作留在原位', systemBrowser, async t=>{
  const imports="import {renderPlaceExclusiveSection,toggleExclusiveProse} from '/src/place-exclusive-entries.js'; import {placeReaderSections} from '/ui/place-reader-sections.js';";
  const layouts=['desktop','portrait','mobile'];
  const results=await runLayoutCheck(t,layouts,imports,async()=>{
    const check=(ok,message)=>{if(!ok) throw Error(message)};
    const ui={engine:{placeExclusiveEntriesFor:()=>entries},bridge:{store:{read:()=>({})},session:{runtime:{savePlaceExclusiveEntries(){}}}}};
    const entries=Array.from({length:4},(_,i)=>({id:'r'+i,title:'章节'+i,body:'正文'+i,enabled:i!==1,conditions:{weekdays:[5],startTime:'23:30',endTime:'01:00'}}));
    const entity={id:'08AKP'}, layout=new URL(location.href).searchParams.get('layout');
    const container=document.createElement('div');document.body.append(container);
    container.addEventListener('click',e=>toggleExclusiveProse(ui,e));
    for (const context of ['detail','editor','reader']) {
      const render=()=>{container.innerHTML=context==='reader'?placeReaderSections(entity,{entries,fragments:[]},'常驻',true,ui):renderPlaceExclusiveSection(ui,entity,{context,compact:context==='detail'&&layout!=='desktop',entries})};
      render();
      const sections=()=>[...container.querySelectorAll('[data-exclusive-entry]')];
      const hasBody=row=>getComputedStyle(row.querySelector('.lj-exclusive-prose')).display!=='none';
      const toggle=()=>container.querySelector('[data-exclusive-prose="all"]');
      if (context!=='detail') toggle().click();
      check(sections().every(row=>!hasBody(row)),context+' all folded');
      for(const row of sections()) {
        check(row.querySelector('.lj-paper-time-pill')?.textContent==='⏱ 23:30–01:00',context+' time in each heading');
        check(row.querySelector('.lj-exclusive-conditions .lj-exclusive-char-tag'),context+' word count beside conditions');
        check(!row.querySelector('.lj-exclusive-conditions').textContent.includes('23:30'),context+' time shown once');
      }
      check(sections().every(row=>row.querySelector('.lj-exclusive-prose').textContent && row.querySelector('.lj-exclusive-cond') && row.querySelector('.lj-exclusive-char-tag')),context+' content remains in DOM');
      sections()[1].querySelector('[data-exclusive-prose="one"]').click();
      check(sections().filter(hasBody).length===1 && hasBody(sections()[1]),context+' individual choice');
      render();check(sections().filter(hasBody).length===1 && hasBody(sections()[1]),context+' preserve choice on repaint');
      const paused=sections()[1];
      for(const [theme, fill] of [['day','rgb(212, 80, 26)'],['night','rgb(245, 158, 11)']]){
        document.body.dataset.theme=theme;
        check(getComputedStyle(paused.querySelector('.lj-paused-badge')).backgroundColor===fill,context+' '+theme+' badge');
        check(getComputedStyle(paused.querySelector('.lj-exclusive-prose')).opacity==='0.58',context+' paused prose');
        check(container.querySelector('.lj-paused-count').textContent==='1 暂停',context+' paused count');
      }
      toggle().click();toggle().click();check(sections().every(hasBody),context+' expand all');
    }
  });
  assert.deepEqual(results,layouts.map(()=>'ok'));
});

test('只看更改保留个人迁入片段，徽标按修改稿、个人、收稿、内置的顺序显示',async()=>{
  const source=await readFile(new URL('../ui/materials.js',import.meta.url),'utf8');
  const definitions=source.slice(source.indexOf('  function personalFragment('),source.indexOf('  // LJ-MATERIAL-ROW-FOCUS'));
  const list=source.slice(source.indexOf('  function rows('),source.indexOf('  const button = (text, action, attributes'));
  const frag=(id,shared=false)=>({id,fragmentId:id,packageId:id,canOwnBody:true,children:[],package:{body:'稿件',sharedBodyRef:shared?{hasText:true}:undefined}});
  const nodes=[frag('tower',true),frag('override'),frag('receipt',true),frag('built'),{...frag('user-slot'),package:{body:'稿件',userSlotId:'personal'}}];
  const nodeMap=new Map(nodes.map(n=>[n.id,n]));
  const model={packageNodes:nodeMap,nodes:nodeMap,termNodes:new Set(nodeMap.keys())};
  const saved=new Set(['override']),personal={tower:{},override:{}};
  const api=runInNewContext(definitions+list+'\n;({rows,nodeProseBadge})',{ui:{engine:{editableVariantsForPackage:()=>[]},bridge:{store:{read:()=>({})}}},model,mode:()=>'modified',esc:String});
  assert.deepEqual(Array.from(api.rows(saved,personal),n=>n.id),['tower','override','user-slot']);
  assert.deepEqual(nodes.map(n=>api.nodeProseBadge(n,true,saved,{},personal).match(/data-prose-src="([^"]+)"/)[1]),['personal','override','shared','builtin','personal']);
});
