import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

test('左右通道两组、玩家空分类开关、父夹与单切片正文、作者编辑及模式切换', systemBrowser, async t => {
  const layouts = ['desktop','portrait','mobile'];
  const imports = "import {mountMaterials} from './materials.js'; import {materialCategoryNodeId,materialPackageId} from '../src/material-library.js';";
  const results = await runLayoutCheck(t, layouts, imports, async () => {
    const layout = new URL(location.href).searchParams.get('layout');
    document.body.dataset.layout = layout;
    frameElement.height = 800;
    const page = document.querySelector(layout === 'desktop' ? '#ljPackagesPage' : '[data-page-root="package"]');
    page.hidden = false;
    if (layout === 'desktop') { page.style.display = 'flex'; page.style.flexDirection = 'column'; }
    const categories = {}, fragments = {}, packages = [];
    function category(id, name, parentId, layer = 'IN') {
      categories[id] = {id, name, layer, parentId};
    }
    function fragment(id, categoryId, body, ownBody = true) {
      fragments[id] = {id,categoryId,body,ownBody,title:id,regionId:'@any'};
      packages.push({id:materialPackageId(id),materialFragmentId:id,layer:categories[categoryId].layer,hasBody:Boolean(body),body});
    }
    category('ghost','整枝无稿'); category('empty','空子类','ghost');
    category('shelf','只有下级有稿'); category('pot','只写时段切片','shelf'); fragment('傍晚','pot','傍晚收摊',false);
    category('base','写了兜底的外层分类'); category('blank','尚未补稿','base'); fragment('base-body','base','  𠮷野家  ');
    category('cold','已收早期文件的父夹'); category('cold-child','空细类','cold'); fragment('cold-body','cold','');
    const cold = packages.at(-1);
    cold.sharedBodyRef = {hash:'old',hasText:true};
    category('erased','刚清空的分类'); fragment('erased-body','erased','以前存在的正文');
    category('event','空活动',null,'EV');
    const settings = {masterEnabled:true,layers:{},groups:{},packages:{[materialPackageId('base-body')]:false}};
    const records = {['P/'+materialPackageId('erased-body')]:{packageId:materialPackageId('erased-body'),body:''}};
    const data = {layerOrder:['TN','EX','IN','EV'],places:[],adminNodes:[],controlGroups:[],packages,
      materialLibrary:{regions:{},categories,fragments},materialTextRecords:records};
    const config = {extensionUi:{interfaceMode:'simple'}}, calls = [];
    const store = {read:()=>config};
    const ui = {layout,state:{page:'package'},engine:{data,normalizeSettings:()=>settings,normalizeTextOverrides:()=>({records}),
      editableVariantsForPackage:id=>[{slotKey:'P/'+id,body:packages.find(p=>p.id===id)?.body}]},
      bridge:{store,session:{ensureBodies:async ids=>{if (ids.includes(cold.id)) cold.body='有𠮷字';}}},
      materialEditor:{open:(host,node)=>calls.push(node.categoryId)},notify:msg=>{throw Error(msg);}};
    const materials = mountMaterials(ui);
    materials.render();
    const ok = (value, message) => {if (!value) throw Error(message);};
    const row = id => page.querySelector('[data-material-node="'+materialCategoryNodeId(id)+'"]');
    const tabs = [...page.querySelectorAll('.lj-material-tab-group')];
    ok(tabs.map(group => group.textContent).join('|') === '天气与环境节庆与活动|场馆与店铺街区与户外','两个导航分组');
    const styles = document.querySelector('#ljMaterialsStyle');
    if (!styles.sheet) await new Promise(resolve => styles.addEventListener('load',resolve,{once:true}));
    for (const theme of ['day','night']) {
      document.body.dataset.theme = theme;
      const buttons = tabs.flatMap(group=>[...group.querySelectorAll('button')]);
      const boxes = buttons.map(button=>button.getBoundingClientRect());
      ok(boxes.every(box=>box.width > 0 && box.height > 0 && Math.abs(box.top-boxes[0].top)<1),layout+' '+theme+' 顶栏应有四个平齐可见入口');
      const gap = boxes[2].left-boxes[1].right;
      const widths = buttons.map(button=>[button.clientWidth,button.querySelector('span').getBoundingClientRect().width]);
      ok(gap>=8 && widths.every(([box,text])=> text<=box+1),layout+' '+theme+' 组间隔和完整标题 '+JSON.stringify({gap,widths,columns:getComputedStyle(tabs[0].parentElement).gridTemplateColumns}));
    }
    const open = async id => {
      page.querySelector('[data-material-enter="'+id+'"]').click();
      await Promise.resolve(); await Promise.resolve();
    };
    await open('layer:IN');
    if (layout !== 'desktop') {
      const list = page.querySelector('#packageList'), first = list.querySelector('[data-material-node]');
      const box = list.getBoundingClientRect(), item = first?.getBoundingClientRect();
      ok(box.height > 40 && item && item.bottom > box.top && item.top < box.bottom,'词条行实际可见 '+JSON.stringify({height:box.height,itemTop:item?.top,listTop:box.top,tracks:getComputedStyle(page).gridTemplateRows}));
    }
    ok(row('base') && row('shelf') && !row('ghost') && !row('erased'),'默认按自身与后代的有效正文筛选');
    ok(row('base').querySelector('[data-fallback-body]').textContent === '[泛类兜底·3字]','父夹独立字数，扩展汉字算一个字');
    ok(row('cold').querySelector('[data-fallback-body]').textContent === '[泛类兜底·3字]','历史无字数的收稿按需读取');
    ok(!row('base').querySelector('[data-material-reason],.lj-material-seal,[data-material-action="edit-spatial"]'),'用户行无编辑或重复徽章');
    await open(materialCategoryNodeId('shelf'));
    ok(page.querySelectorAll('[data-material-node]').length === 1 && row('pot'),'切片只显示一个主体');
    await open('layer:IN');
    const empty = () => page.querySelector('[data-show-empty-spatial]');
    empty().click(); ok(row('ghost') && row('erased'), '打开开关能浏览空分类');
    await open('layer:EV');
    ok(!page.querySelector('[data-show-empty-spatial]') && !row('event'),'左半区维持原过滤');
    await open('layer:IN');
    empty().click(); ok(!row('ghost'),'再次关闭恢复过滤');
    config.extensionUi.interfaceMode='author'; materials.render();
    ok(!empty() && row('ghost'), '作者完整目录');
    ok(!row('ghost').querySelector('[data-material-action="edit-spatial"]'),'左侧没有重复编辑入口');
    row('ghost').querySelector('[data-material-read]').click();
    await Promise.resolve();
    page.querySelector('[data-detail-action="edit"]').click();
    ok(calls.join() === 'ghost','空分类可直接编辑');
    config.extensionUi.interfaceMode='simple'; materials.render();
    ok(empty() && !empty().checked && !row('ghost'),'回到用户模式恢复原浏览选择');
  }, {}, {waitForFrames:true});
  assert.deepEqual(results, layouts.map(()=>'ok'));
});
