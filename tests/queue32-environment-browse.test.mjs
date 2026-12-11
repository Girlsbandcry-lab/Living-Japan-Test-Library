import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('天气大类内按有稿地域浏览，单主体切片直达；活动摘要、逐项方式和全国本地开关可用',systemBrowser,async t=>{
  const layouts=['desktop','portrait','mobile'];
  const imports=`
    import {mountMaterials} from './materials.js';
    import {materialCategoryNodeId,materialPackageId,materialGroupId,environmentSubjectControlId} from '../src/material-library.js';
    import {createMaterialEditor} from './material-editor.js';`;
  const results=await runLayoutCheck(t,layouts,imports,async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    document.body.dataset.layout=layout;
    frameElement.height=800;
    const page=document.querySelector(layout==='desktop'?'#ljPackagesPage':'[data-page-root="package"]');
    page.hidden=false;page.style.display='flex';page.style.flexDirection='column';
    const categories={},fragments={},packages=[];
    function category(id,name,parentId=null,layer='TN') {categories[id]={id,name,layer,parentId};}
    function piece(id,categoryId,regionId,title,body,conditions={}) {
      fragments[id]={id,categoryId,regionId,title,body,conditions};
      packages.push({id:materialPackageId(id),layer:categories[categoryId].layer,materialFragmentId:id,body,hasBody:!!body});
    }
    category('mist','雾的变化');category('snow','雪雾','mist');category('fest','祭礼',null,'EV');category('march','夏季巡游','fest','EV');
    piece('day','snow','lower','雪雾·白昼','白昼正文',{startTime:'06:00',endTime:'18:00'});
    piece('night','snow','lower','雪雾·黄昏','晚间正文',{startTime:'18:00',endTime:'22:00'});
    piece('every','snow','@any','雪雾','常设正文');
    piece('erased','snow','empty','已清空的稿件','原稿');
    const cleared=materialPackageId('erased'),records={['P/'+cleared]:{packageId:cleared,body:''}};
    piece('east','march','@any','夏季巡游·东场','东场正文',{weekdays:[2]});
    piece('west','march','@any','夏季巡游·西场','西场正文',{weekdays:[4]});
    fragments.east.calendar={start:{month:7,day:23},end:{month:7,day:24}};
    fragments.east.dateTrigger=true;
    category('archive','夜间活动',null,'EV');
    for(const [cat,parent] of [['market-root',null],['market-in','archive']]) {
      category(cat,'夜市',parent,'EV');categories[cat].environmentKind='subject';
      for(const region of ['upper','lower']){
        const key=cat+'-'+region;
        piece(key,cat,region,'夜市','对应'+region+'原文');
        Object.assign(fragments[key],{subjectName:'夜市',environmentRole:'base'});
      }
    }
    categories.snow.regionWakeModes={upper:'auto_regional'};
    const settings={masterEnabled:true,layers:{},packages:{},groups:{}};
    const config={livingJapanTextOverrides:{records},extensionUi:{interfaceMode:'author'},materialLibrary:{categories:{},fragments:{}}};
    const regions={upper:{id:'upper',name:'雾森'},lower:{id:'lower',name:'内湾',parentId:'upper'},empty:{id:'empty',name:'无人区'}};
    const data={boardMaterials:{categories,fragments},layerOrder:['TN','EV'],places:[],controlGroups:[],adminNodes:[],packages,materialTextRecords:records,materialLibrary:{categories,regions,fragments,isolatedBoard:true}};
    const engine={data,normalizeSettings:()=>settings,normalizeTextOverrides:()=>({records}),editableVariantsForPackage:id=>{
      const pkg=packages.find(p=>p.id===id);return pkg?[{slotKey:'P/'+id,body:pkg.body}]:[];
    }};
    const ui={layout,state:{page:'package'},engine,showPage:async()=>true,notify:()=>{},getEntityForPackage:()=>null,
      async refresh(){Object.assign(categories.snow,config.materialLibrary.categories.snow);materials.render();},
      bridge:{store:{read:()=>config},session:{runtime:{saveSettings:async next=>Object.assign(settings,next),
        saveEnvironmentEdit:async({category})=>{
          const previous=config.materialLibrary.categories.snow;
          config.materialLibrary.categories.snow={...category,regionWakeModes:{...categories.snow.regionWakeModes,...previous?.regionWakeModes,...category.regionWakeModes}};
        }},refresh:async()=>{}}}};
    ui.materialEditor=createMaterialEditor(ui);
    const materials=mountMaterials(ui);materials.render();
    const ok=(value,message)=>{if(!value)throw Error(message);};
    const rows=()=>[...page.querySelectorAll('[data-material-node]')];
    const id=materialCategoryNodeId;
    async function advance(){await new Promise(r=>setTimeout(r,8));}
    async function enter(nodeId){page.querySelector('[data-material-enter="'+CSS.escape(nodeId)+'"]').click();await advance();}
    const box=(row,scope)=>row.querySelector('[data-material-scope="'+scope+'"]');
    ok(rows().length===1 && rows()[0].dataset.materialNode===id('mist'),'架空根只展示自建天气类');
    await enter(id('mist'));
    ok(rows().length===2 && rows().some(row=>row.textContent.includes('通用·不限地域')) && !page.textContent.includes('无人区'),'天气只列有稿地域与祖先');
    await enter(id('mist','upper'));await enter(id('mist','lower'));
    const find=()=>rows().find(row=>row.dataset.materialNode===id('snow','lower'));
    ok(rows().length===1 && find() && !page.textContent.includes('挑选自动项'),'两篇切片在同一主体，旧全局入口消失');
    const detail=()=>page.querySelector('[data-material-detail]');
    async function backToList(){
      const back=detail()?.querySelector('[data-detail-action=back]');if(back){back.click();await advance();}
    }
    const wake=()=>page.querySelector('form[data-material-editor] [name=wakeMode]');
    const localKey=environmentSubjectControlId(categories.snow,fragments.day);
    for (const [initial,next] of [['auto_regional','keyword_or_bound'],['keyword_or_bound','auto_regional']]) {
      find().querySelector('[data-material-read]').click();await advance();
      detail().querySelector('[data-detail-action=edit]').click();await advance();
      ok(wake().value===initial,'编辑器显示继承或已保存的唤醒方式');
      wake().value=next;wake().dispatchEvent(new Event('change',{bubbles:true}));
      ok(await ui.materialEditor.save(),'保存唤醒方式');
      ok(categories.snow.regionWakeModes.lower===next && categories.snow.regionWakeModes.upper==='auto_regional' && !categories.snow.regionWakeModes['@any'],'唤醒方式按地区写入');
      await backToList();
    }
    ok(!box(find(),'national') && find().querySelectorAll('[data-material-toggle]').length===1,'末梢只留一枚本地开关');
    box(find(),'branch').click();await advance();
    ok(settings.groups[localKey]===false && settings.groups[materialGroupId('mist')]!==false,'本地开关独立');
    await enter('layer:TN');
    box(rows()[0],'branch').click();await advance();
    ok(settings.groups[materialGroupId('mist')]===false,'外层全域开关');
    await enter(id('mist'));await enter(id('mist','upper'));await enter(id('mist','lower'));
    ok(find().textContent.includes('上级已停用') && find().textContent.includes('已停用'),'全域和本地停用同步标记');
    const css=document.querySelector('#ljMaterialsStyle');if(!css.sheet)await new Promise(r=>css.addEventListener('load',r,{once:true}));
    for(const theme of ['day','night']) {
      document.body.dataset.theme=theme;
      const row=find(), title=row.querySelector('[data-material-read]').getBoundingClientRect();
      const tools=row.querySelector('.lj-material-actions').getBoundingClientRect();
      ok(title.width>30 && tools.width>0 && title.right<=tools.left+2 && tools.right<=row.getBoundingClientRect().right+1,'标题/方式/开关避开碰撞 '+layout+' '+theme);
    }
    config.extensionUi.interfaceMode='simple';materials.render();
    ok(!wake() && find().textContent.includes('随地区时令'),'玩家逐项读当前唤醒方式');
    const input=page.querySelector('.lj-material-search input');input.value='黄昏';input.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,155));
    const found=rows().find(row=>row.dataset.materialNode===id('snow','lower'));ok(found,'搜切片只列所属主体');
    found.querySelector('[data-material-read]').click();await advance();
    const cards=[...detail().querySelectorAll('[data-slice-card]')];
    ok(cards.length===2 && cards[1].dataset.packageId===materialPackageId('night') && cards.map(card=>card.querySelector('strong').textContent).join('/')==='白昼/黄昏','搜索直开对应切片且可读全部短标题');
    await backToList();
    input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));await advance();
    await enter('layer:EV');await enter(id('fest'));
    ok(rows().length===1 && rows()[0].textContent.includes('夏季巡游') && rows()[0].textContent.includes('按日期') && rows()[0].textContent.includes('7月23日'),'活动仅一行，日期与触发可读');
    ok(await materials.locate(materialPackageId('west')) && rows()[0].classList.contains('selected'),'旧片段包号可直接定位主体');
    await backToList();config.extensionUi.interfaceMode='author';materials.render();
    const modified=page.querySelector(layout==='desktop'?'#pkg10ModifiedOnly':'#packageModifiedOnly');
    modified.checked=true;modified.dispatchEvent(new Event('change',{bubbles:true}));await advance();
    const blank=rows().find(row=>row.dataset.materialNode==='package:'+cleared);
    ok(blank,'被清空的作者正文仍在只看更改');
    blank.querySelector('[data-material-read]').click();await advance();ok(detail()?.querySelector('[data-base-card]')?.dataset.packageId===cleared && detail().querySelector('[data-detail-action=restore-body]'),'打开空稿原包可恢复正文');
    detail().querySelector('[data-detail-action=edit]').click();await advance();
    ok(page.querySelector('form[data-material-editor] [name=body]')?.value==='' && wake(),'空稿应在原主体编辑器中回显空白，不能当成目录');
    page.querySelector('[data-me-back]').click();await advance();
    await backToList();
    ok(await materials.locate(cleared),'隐藏空区域的正文包从外部可定位最近分类');
    await backToList();modified.checked=false;modified.dispatchEvent(new Event('change',{bubbles:true}));await advance();
    for(const view of ['simple','author']){
      config.extensionUi.interfaceMode=view;materials.render();
      for(const [cat,parent] of [['market-root',null],['market-in','archive']]){
        await enter('layer:EV');if(parent)await enter(id(parent));await enter(id(cat));
        ok(rows().length===2,'顶层与嵌套活动均可进入两个地区');
        for(const [region,label] of [['lower','内湾'],['upper','雾森']]){
          const key=cat+'-'+region,pkg=materialPackageId(key);
          ok(await materials.locate(pkg),'引用原片段编号定位地区活动');
          const row=rows().find(r=>r.classList.contains('selected'));
          ok(row?.querySelector('.lj-material-region-pill')?.textContent===label,'只定位选中的地区 '+label);
          row.querySelector('[data-material-read]').click();await advance();
          const body=detail().querySelector('[data-base-card]');
          ok(body?.dataset.packageId===pkg && body.textContent.includes('对应'+region+'原文') && detail().querySelectorAll('[data-package-id]').length===1,'阅读只打开本地区原稿');
          const edit=detail().querySelector('[data-detail-action=edit]');
          if(view==='author'){
            edit.click();await advance();
            ok(page.querySelector('[name=regionId]').value===region && page.querySelector('[name=body]').value==='对应'+region+'原文','编辑按钮指向本地区原稿');
            page.querySelector('[data-me-back]').click();await advance();
          } else ok(!edit,'日常模式仅阅读');
          await backToList();
        }
      }
    }
  },{},{waitForFrames:true});
  assert.deepEqual(results,layouts.map(()=>'ok'));
});
