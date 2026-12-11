import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const imports = "import {mountMaterials} from './materials.js'; import {createMaterialEditor} from './material-editor.js'; import {readSpatialDraft} from '../src/spatial-material-subject.js'; import {materialCategoryNodeId,materialPackageId,materialOwnFragmentId} from '../src/material-library.js';";
const layouts=['desktop','portrait','mobile'];

test('目录兜底、纯切片总字数、上级停用和单总开关同步到直读卡片，原位保存回到主体',systemBrowser,async t=>{
  const results=await runLayoutCheck(t,layouts,imports,async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    document.body.dataset.layout=layout;
    const desktop=layout==='desktop', page=document.querySelector(desktop?'#ljPackagesPage':'[data-page-root="package"]');
    page.hidden=false;
    if(desktop)page.style.cssText='display:flex;flex-direction:column';
    const check=(ok,why)=>{if(!ok)throw Error(why);};
    const find=s=>page.querySelector(s),all=s=>[...page.querySelectorAll(s)];
    const row=id=>find('[data-material-node="'+materialCategoryNodeId(id)+'"]');
    const errors=[];
    async function click(el){
      if(typeof el==='string')el=find(el);
      check(el && !el.disabled,'未找到可用入口 '+el);
      el.click();await new Promise(resolve=>setTimeout(resolve,0));
      check(!errors.length,errors.join('、'));
    }
    const categories={
      parent:{id:'parent',name:'父层餐馆',layer:'IN',spatialKind:'folder',parentId:null,expansionTag:'餐馆'},
      leaf:{id:'leaf',name:'分店',layer:'IN',parentId:'parent',activationKeywords:['到店']},
    };
    const fragments={},packages=[];
    function add(id,categoryId,title,body,extra={}){
      fragments[id]={id,categoryId,title,body,regionId:'@any',...extra};
      packages.push({id:materialPackageId(id),materialFragmentId:id,layer:'IN',body,hasBody:true});
    }
    add(materialOwnFragmentId('parent'),'parent','通用','𠮷野家',{ownBody:true});
    add('m1','leaf','停电','灯灭',{activationKeywords:['跳闸'],sharedBodyRef:{hasText:true},bundledSource:true});
    add('m2','leaf','关店','即将关门',{sharedBodyRef:{hasText:true}});
    const config={extensionUi:{interfaceMode:'author'},livingJapanSettings:{masterEnabled:true,layers:{},groups:{},packages:{}}};
    const data={layerOrder:['IN','TN','EV','EX'],places:[],adminNodes:[],controlGroups:[],packages,materialLibrary:{regions:{},categories,fragments}};
    const engine={data,normalizeSettings:s=>s,normalizeTextOverrides:()=>({records:{}}),
      editableVariantsForPackage:id=>[{slotKey:'P/'+id,body:packages.find(p=>p.id===id)?.body}]};
    const runtime={
      saveSettings:async next=>{config.livingJapanSettings=next;},
      readSpatialSubject:async id=>readSpatialDraft(engine,id,null,config.livingJapanSettings),
      saveSpatialSubject:async edit=>{
        for(const part of edit.slices)packages.find(p=>p.id===materialPackageId(part.id)).body=part.body;
        return {id:edit.id};
      },
    };
    const ui={layout,state:{page:'package'},engine,bridge:{store:{read:()=>config},session:{runtime,refresh:async()=>{}}},
      showPage:async()=>true,refresh:async()=>manager.render(),notify:(msg,type)=>{if(type==='error')errors.push(msg);}};
    ui.materialEditor=createMaterialEditor(ui);
    const manager=mountMaterials(ui);
    manager.render();
    await click('[data-material-enter="layer:IN"]');
    check(!find('[data-material-detail]'),'未点选时不应自动展示首条');
    const control='[data-material-toggle]';
    check(row('parent').querySelectorAll(control).length===1 && row('parent').innerText.includes('泛类兜底·3字'),'父夹仅一个整组开关');
    await click(row('parent').querySelector('[data-material-read]'));
    await click('[data-base-card] '+control);
    check(row('parent').textContent.includes('兜底已停') && find('.lj-mat-head').textContent.includes('兜底已停'),'兜底签双显');
    await click('.lj-mat-head '+control);
    check(row('parent').textContent.includes('已停用'),'上层整组停用');
    if(!desktop)await click('[data-detail-action=back]');
    await click(row('parent').querySelector('[data-material-enter]'));
    const leaf=()=>row('leaf');
    check(!find('[data-material-detail]') && !leaf().querySelector('[data-material-enter]'),'末梢无下辖');
    check(leaf().querySelectorAll(control).length===1 && leaf().textContent.includes('6字') && leaf().textContent.includes('2 条条件切片'),'纯切片总字数与开关');
    check(leaf().textContent.includes('上级已停用'),'列表上级状态');
    await click(leaf().querySelector('[data-material-read]'));
    check(find('.lj-mat-head').textContent.includes('停用来源 · 父层餐馆') && all('[data-slice-card] button[disabled][data-material-toggle]').length===2,'详情停用来源');
    if(!desktop)await click('[data-detail-action=back]');
    await click(desktop?'#pkg10CurrentSwitch':'#packageCurrentSwitch');
    await click(leaf().querySelector('[data-material-read]'));
    const head=()=>find('.lj-mat-head');
    check(head().querySelector('h2').textContent==='分店' && head().textContent.includes('独立词 · 到店') && !head().textContent.includes('跳闸'),'标题与主体词');
    check(find('[data-slice-card="m1"]').textContent.includes('场内词 · 跳闸') && find('[data-slice-card="m1"]').textContent.includes('官方内置') && find('[data-slice-card="m2"]').textContent.includes('作者包'),'场内词与来源');
    check(all('[data-slice-card] .lj-mat-body').length===2 && !find('.lj-mat-detail select'),'直铺全部切片');
    await click('.lj-mat-head '+control);
    check(leaf().textContent.includes('已停用') && head().textContent.includes('已停用') && all('[data-slice-card] button[disabled][data-material-toggle]').length===2,'关主体后全部随停');
    await click('.lj-mat-head '+control);
    for(const key of ['m1','m2'])await click('[data-slice-card="'+key+'"] '+control);
    check(leaf().textContent.includes('切片全停') && head().textContent.includes('切片全停'),'切片全停双显');
    await click('[data-slice-card="m1"] [data-detail-action=edit-slice]');
    const field=find('[data-slice-row][open] [data-slice-body]');
    check(field && field.value==='灯灭' && !find('[data-material-detail]'),'定位到点选切片');
    field.value='切片已改';field.dispatchEvent(new Event('input',{bubbles:true}));
    await click('header [data-me-save]');
    check(find('[data-slice-card="m1"] .lj-mat-body').textContent==='切片已改' && leaf().textContent.includes('8字'),'保存后回到同一词条并更新字数');
    if(!desktop)await click('[data-detail-action=back]');
    await click('[data-material-action=add]');
    check(find('form[data-material-editor] header').textContent.includes('在「父层餐馆」中新增'),'新增定位到当前目录');
  },{},{waitForFrames:true});
  assert.deepEqual(results,layouts.map(()=>'ok'));
});
