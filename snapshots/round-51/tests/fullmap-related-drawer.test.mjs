import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createRelatedPanel} from '../ui/related-panel.js';
import {esc} from '../ui/dom.js';

test('独立目录追加不选中，父级原地展开并可返回，末级才选中',async()=>{
  const child={id:'shop',name:'小店'}, floor={id:'floor',name:'商场',hasChildren:true}, peer={id:'peer',name:'同级'};
  const chosen=[],appended=[],requests=[];
  let ready, notify;
  const panel=createRelatedPanel({
    catalog:{async browsePage(id){requests.push(id);return id==='root'?{items:[floor],total:25}:{items:[child],total:1}},
      async relatedPage(){return {items:[peer],total:1}}},favoriteIds:()=>[],escape:String,summary:()=>'',
    preferOwnChildren:true,selectOnChildren:true,redraw(){notify?.()},onError:e=>{throw e},
  });
  ready=new Promise(resolve=>{notify=resolve});panel.select({id:'root',name:'地点'},1);await ready;
  assert.deepEqual(panel.directory(),{total:25,own:true});
  const act=(action,id,drawer=true)=>panel.act({dataset:{relatedAction:action,relatedId:id},closest:()=>null},
    row=>chosen.push(row.id),row=>appended.push(row.id),{drillContainers:drawer});
  await act('append','floor');assert.deepEqual(appended,['floor']);assert.deepEqual(chosen,[]);
  await act('choose','floor');assert.equal(requests.at(-1),'floor');assert.deepEqual(chosen,[]);
  assert.deepEqual(panel.directory(),{total:25,own:true});
  await act('choose','shop');assert.deepEqual(chosen,['shop']);
  await act('back');assert.equal(requests.at(-1),'root');await act('children','floor');assert.equal(requests.at(-1),'floor');
  await act('back');await act('peers');assert.deepEqual(panel.directory(true),{total:1,own:false});await act('choose','peer');assert.deepEqual(chosen,['shop','peer']);
  await act('own');await act('children','floor',false);assert.equal(chosen.at(-1),'floor');
  panel.select(null,1);assert.equal(panel.directory(),null);panel.destroy();
});

test('横版目录显示当前真实数量，搜索与地点目录页签反映左下槽所选的一项',async()=>{
  const text=await readFile(new URL('../ui/map.js',import.meta.url),'utf8'),start=text.indexOf('  function renderRelated()');
  const method=text.slice(start,text.indexOf('\n  }',start)+4);
  const button=slot=>({dataset:{mapSlot:slot},setAttribute(k,v){this[k]=v;},focus(){this.focused=true;}});
  const tabPairs=Array.from({length:2},()=>({buttons:[button('search'),button('related')],querySelectorAll(){return this.buttons;}}));
  const title={get textContent(){return (this.innerHTML || '').replace(/<[^>]*>/g,'');}},heading={},detail=button(''),list={replaceChildren(){}},content={};
  const drawer={hidden:true,contains:()=>false,querySelector:s=>s==='.map-compact-title'?title:content};
  const nodes={'.related-list7':list,'#mapFullRelated7':drawer,'#mapCompact7 [data-lj-map="details"]':detail,'#mapFullSearch7 .map-compact-title':heading};
  const local={full:true,fullRelatedOpen:false,query:'中野'}, scopes=[];
  let nested=false;
  const render=runInNewContext('('+method+')',{desktop:true,esc,local,state:{},document:{activeElement:null},
    current:()=>({name:'中野百老汇'}),$:s=>nodes[s],$$:()=>tabPairs,relatedSelection:{
      directory:opened=>opened?{own:false,total:28,nested}:{own:true,total:128},render:host=>scopes.push(host),
    }});
  render();assert.equal(drawer.hidden,true);assert.equal(detail.textContent,'下辖 128');assert.equal(tabPairs[0].buttons[0]['aria-pressed'],'true');
  local.fullRelatedOpen=true;render();assert.equal(drawer.hidden,false);assert.equal(detail['aria-expanded'],'true');
  assert.equal(detail.textContent,'附近 28');assert.equal(title.textContent,'中野百老汇 · 目录');assert.deepEqual(scopes,[content]);
  for(const tabs of tabPairs){assert.equal(tabs.hidden,false);assert.equal(tabs.buttons[0]['aria-pressed'],'false');assert.equal(tabs.buttons[1]['aria-pressed'],'true');}
  nested=true;render();assert.equal(title.textContent,'当前 · 中野百老汇');
  nested=false;render();assert.equal(title.textContent,'中野百老汇 · 目录');
  local.query='';local.fullRelatedOpen=false;render();assert.ok(tabPairs.every(tabs=>tabs.hidden));assert.equal(drawer.hidden,true);
});
test('全图收起的地点卡用本地点数量直接开合目录，浏览其他目录不会改动方钮的归属',async()=>{
  const source=await readFile(new URL('../ui/map.js',import.meta.url),'utf8');
  const start=source.indexOf('  function renderRelated()');
  const method=source.slice(start,source.indexOf('\n  }',start)+4);
  const button=()=>({dataset:{},setAttribute(key,value){this[key]=value;}});
  const count=button(),detail=button(),list={replaceChildren(){}},drawer={contains:()=>false};
  const nodes={'#mapRelated':list,'#fullMapRelated':drawer,'#placeDock [data-lj-map="details"]':detail,'#placeDock [data-lj-map="dock-count"]':count};
  const local={full:true,fullRelatedOpen:false};
  let collapsed=true,selected={id:'owner'},subject={own:true,total:27};
  const render=runInNewContext('('+method+')',{desktop:false,local,state:{},bottomSheet:null,document:{activeElement:null},
    dockCollapsed:()=>collapsed,current:()=>selected,$:s=>nodes[s],relatedSelection:{
      directory:opened=>opened?{own:false,total:51,nested:true}:subject,render(){},
    }});
  render(); assert.equal(count.hidden,false); assert.equal(count.textContent,'27'); assert.equal(count.title,'查看下辖 27 处');
  assert.equal(count['aria-label'],count.title); assert.equal(count['aria-expanded'],'false'); assert.equal(detail.textContent,'下辖 27 ▾');
  local.fullRelatedOpen=true; render(); assert.equal(drawer.hidden,false); assert.equal(count['aria-expanded'],'true');
  assert.equal(count.textContent,'27'); assert.equal(count.title,'查看下辖 27 处'); assert.equal(detail.textContent,'附近 51 ▾');
  local.fullRelatedOpen=false;subject={own:false,total:16};render();assert.equal(drawer.hidden,true);
  assert.equal(count.title,'查看附近 16 处');assert.equal(count.textContent,'16');
  collapsed=false;render();assert.equal(count.hidden,true);assert.equal(detail.textContent,'附近 16 ▾');
  collapsed=true;local.full=false;render();assert.equal(count.hidden,true);
  local.full=true;selected=null;render();assert.equal(count.hidden,true);
  selected={id:'owner'};
  for (const [total,digits] of [[2,'1'],[27,'2'],[147,'3'],[992,'3'],[1347,'4']]) {
    subject={own:true,total};render();
    assert.equal(count.textContent,String(total));
    assert.equal(count.dataset.digits,digits);
  }
  selected={id:'empty'};subject={own:false,total:0};render();assert.equal(count.hidden,true);assert.equal(count.textContent,'');
});
test('进入另一份下级目录仅给当前本尊标记，同名另一个ID不获标；返回撤回嵌套状态',async()=>{
  let ready;const done=new Promise(r=>{ready=r;});
  const subject={id:'A',name:'一店'},owner={id:'B',name:'母楼',childCount:2},twin={id:'C',name:'一店'};
  const panel=createRelatedPanel({catalog:{async browsePage(id){return id==='A'?{items:[],total:0}:{items:[subject,twin],total:2};},async relatedPage(){return {items:[owner],total:1};}},favoriteIds:()=>[],escape:esc,summary:()=>'',mapUnifiedRows:true,preferOwnChildren:true,redraw:ready,onError:e=>{throw e}});
  const host={ownerDocument:{body:{dataset:{}}},classList:{add(){}},matches:()=>false,closest:()=>null,querySelector:()=>null,querySelectorAll:()=>[]};
  const act=(action,id)=>panel.act({dataset:{relatedAction:action,relatedId:id},closest:()=>null},()=>{},()=>{});
  panel.select(subject,1);await done;panel.render(host);assert.doesNotMatch(host.innerHTML,/aria-current="true"/);
  await act('children','B');assert.equal(panel.directory(true).nested,true);panel.render(host);
  assert.equal((host.innerHTML.match(/aria-current="true"/g)||[]).length,1);
  assert.match(host.innerHTML,/<button[^>]*data-related-id="A"[^>]*aria-current="true"[^>]*>[\s\S]*?✓ 当前/);
  assert.doesNotMatch(host.innerHTML,/<button[^>]*data-related-id="C"[^>]*aria-current="true"/);
  await act('back');panel.render(host);assert.ok(!panel.directory(true).nested);assert.doesNotMatch(host.innerHTML,/aria-current="true"/);
});

test('普通图目录书签恢复原地点、第二页和滚动，无选点的书签能清掉大图第三页', async () => {
  const ordinary = { id: 'ordinary', name: '原先选中的商店街' };
  const hatagaya = { id: 'hatagaya', name: '幡谷商店街' };
  const merchants = root => Array.from({length:50}, (_,index) => ({
    id: root.id + '-' + index,
    name: root === hatagaya && index >= 48 ? ['Roca Spes','RocaSpes Eye'][index-48] : root.name + '下属' + (index+1),
  }));
  const inventory = new Map([[ordinary.id,merchants(ordinary)],[hatagaya.id,merchants(hatagaya)]]);
  const ownerDocument = {defaultView:{getComputedStyle:()=>({overflowY:'auto'})}};
  let list, markup, page;
  const host = {
    matches:()=>false, querySelector:selector=>selector==='.lj-related-page-list' ? list : null,
    get firstElementChild(){ return list; },
    set innerHTML(html){
      markup=html;
      list=html ? {ownerDocument,clientHeight:200,scrollHeight:900,scrollTop:0,closest:()=>null} : null;
    },
  };
  const panel=createRelatedPanel({
    catalog:{async browsePage(id,{offset,limit}){
      const rows=inventory.get(id);
      page=rows.slice(offset,offset+limit);
      return {items:page,total:rows.length};
    }},
    preferOwnChildren:true, favoriteIds:()=>[], summary:()=>'', escape:String,
    redraw:()=>panel.render(host), onError:error=>{throw error;},
  });
  const redraw = ()=>new Promise(resolve=>setImmediate(resolve));
  const next = ()=>panel.act({dataset:{relatedAction:'next'},closest:()=>null});
  async function select(subject){panel.select(subject,1);panel.render(host);await redraw();}
  async function restore(saved,subject){
    await panel.restoreBookmark(saved,subject,1);
    await redraw();
    panel.render(host);
  }
  try{
    await select(null);
    const empty=panel.bookmark(host);
    await select(ordinary);
    await next();
    assert.equal(page[0].id,'ordinary-24');
    list.scrollTop=91;
    const saved=panel.bookmark(host);
    await select(hatagaya);
    await next(); await next();
    assert.deepEqual(page.map(row=>row.name),['Roca Spes','RocaSpes Eye']);
    await restore(saved,ordinary);
    assert.equal(page[0].id,'ordinary-24');
    assert.equal(page.length,24);
    assert.equal(list.scrollTop,91);
    assert.ok(markup.includes(ordinary.name+'下属25'));
    assert.ok(!markup.includes('Roca Spes'));
    await restore(empty,null);
    assert.equal(markup,'');
    assert.equal(panel.directory(),null);
  }finally{panel.destroy();}
});
