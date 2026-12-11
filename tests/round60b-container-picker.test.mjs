import test from 'node:test';
import assert from 'node:assert/strict';
import {boardContainerChoices} from '../ui/board-container-picker.js';
import {searchPlaceTypes} from '../src/place-type-choices.js';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

const tierIds=['country','prefecture','city','county','ward'].map(kind=>'board-admin:'+kind);
test('四套称谓的每个选项都有唯一的组内层级，同名异级可以分别选中',()=>{
  const expected=[
    ['现代跨国','国家 地区','省 州 一级区','市 都市圈','县 郡 自治领','区 镇 学区'],
    ['古典历史','王朝 帝国 汗国','行省 道 路','府 州 藩','郡 县 卫所','坊 乡 市镇'],
    ['奇幻／异界','大陆 位面 界域','王国 公国 教国 宗门','领地 伯爵领 封地','城邦 王都 要塞城','城区 聚落 魔法学区'],
    ['科幻／赛博','星域 星系 联邦','行星 轨道殖民地','巨型都市 穹顶城','扇区 环区 企业特区','下层区 居住模块'],
  ];
  assert.equal(new Set(boardContainerChoices.map(row=>row.groupLabel)).size,4);
  for (const [group,...rows] of expected) {
    rows.forEach((row,i)=>assert.deepEqual(boardContainerChoices.filter(item=>item.groupLabel===group && item.id===tierIds[i]).map(item=>item.name),row.split(' ')));
  }
  for (const [query,name] of [['zongmen','宗门'],['bjl','伯爵领'],['qiongdingcheng','穹顶城'],['wangdu','王都'],['dsq','都市圈']]) {
    assert.ok(searchPlaceTypes(boardContainerChoices,query).some(row=>row.name===name),query);
  }
});

const imports=`
  import {createPlaceEditor} from '/ui/place-editor.js';
  import {bindWorkbenchPlaceType,workbenchPlaceTypeMarkup} from '/ui/workbench-place-type.js';
  import {applyTheme} from '/ui/dom.js';
  const ok=(value,message)=>{if(!value)throw new Error(message)};
  const click=(host,selector)=>{const node=host.querySelector(selector);ok(node,selector);node.click()};
  const change=(node,type,value)=>{node.value=value;node.dispatchEvent(new Event(type,{bubbles:true}))};
  const tick=()=>new Promise(done=>setTimeout(done,0));
`;

test('本体地点编辑、保存、原地重开、改回普通分类；横竖屏与手机昼夜均可见四组及自定义称谓',systemBrowser,async t=>{
  for (const layout of ['desktop','portrait','mobile']) {
    assert.deepEqual(await runLayoutCheck(t,[layout],imports,async ()=>{
      const layout=new URL(location.href).searchParams.get('layout');
      frameElement.height=layout==='desktop' ? 760 : 800;
      document.body.dataset.layout=layout;
      const page=document.querySelector(layout==='desktop' ? '#ljLocationsPage' : '[data-page-root="region"]');
      page.hidden=false;page.style.display='grid';
      const state={page:'region'},board={id:'japan'};
      let model={id:'08AKP',isNew:false,values:{name:'试验地点',type:'具名地点',fullNames:[]},allowRegionContainers:false,
        permissions:{structure:true},bindings:[],overriddenFields:[],bodyVariants:[{slotKey:'fixture',body:''}]};
      const writes=[];
      const runtime={readPlaceEdit:async()=>structuredClone(model),savePlaceEdit:async(id,update)=>{
        writes.push(update.fields);Object.assign(model.values,update.fields);return structuredClone(model);
      }};
      const categories={root:{id:'root',name:'王都',layer:'IN'},middle:{id:'middle',name:'工匠坊',layer:'IN',parentId:'root'},
        workshop:{id:'workshop',name:'武具铺',layer:'IN',parentId:'middle'}};
      const ui={state,layout,bridge:{board,session:{runtime},store:{read:()=>({})},catalog:{get:()=>null}},
        engine:{data:{packages:[],materialLibrary:{categories:{}}}},reader:{leave:()=>true},showPage:()=>true,refresh:async()=>{},notify(){}};
      runtime.createSpatialCategory=async({name,layer,parentId})=>{
        const row={id:'smithy',name,layer,parentId};
        ui.engine.data.materialLibrary.categories={...ui.engine.data.materialLibrary.categories,smithy:row};
        return row;
      };
      const editor=createPlaceEditor(ui);
      const host=()=>document.querySelector('.lj-place-editor');
      const openSheet=()=>click(host(),'[data-place-edit="open-type-sheet"]');
      const boardTab='[data-type-section="board"]';
      await editor.open({id:model.id});
      openSheet();ok(!host().querySelector(boardTab),'日本本体隐藏第四组');
      click(host(),'[data-type-close]');await editor.requestLeave();
      model.allowRegionContainers=true;board.id='sky';ui.engine.data.materialLibrary.categories=categories;
      await editor.open({id:model.id});
      for (const theme of ['day','night']) {
        applyTheme(theme);
        const hadContainer=state.placeEditor.values.typeId?.startsWith('board-admin:');
        openSheet();if(!hadContainer)click(host(),boardTab);
        await tick();
        const sheet=host().querySelector('.lj-type-sheet');
        const scroll=sheet.querySelector('.lj-type-sheet-leaves');
        ok(sheet.getBoundingClientRect().width>0 && scroll.clientWidth>0 && scroll.scrollWidth<=scroll.clientWidth+1,'称谓列尺寸 '+[layout,sheet.offsetWidth,scroll.clientWidth,scroll.scrollWidth]);
        const style=getComputedStyle(sheet);
        ok(style.color!==style.backgroundColor,'文字与背景颜色相同 '+theme);
        click(host(),'[data-container-name="顶域"]');
        ok(state.placeEditor.values.type==='顶域' && state.placeEditor.values.typeId==='board-admin:country','直接选中性层级');
        openSheet();click(host(),'[data-container-group="2"]');click(host(),'[data-container-name="宗门"]');
        const value=state.placeEditor.values;
        ok(value.typeId==='board-admin:prefecture' && value.displayType==='宗门' && value.type==='宗门','同层选择');
        ok(host().querySelector('[data-type-name]').textContent==='宗门','编辑页当前称谓');
        openSheet();ok(host().querySelector('[data-container-name="宗门"]').getAttribute('aria-pressed')==='true','重开选中');
        change(host().querySelector('[data-container-custom]'),'input','暂不采用');
        click(host(),'[data-type-close]');ok(value.type==='宗门','取消保留原值');
        openSheet();change(host().querySelector('[data-container-level]'),'change','board-admin:county');
        change(host().querySelector('[data-container-custom]'),'input','星门 "内区" <甲>');
        click(host(),'[data-container-use]');
        ok(value.typeId==='board-admin:county' && value.displayType==='星门 "内区" <甲>','独立层级及自定义');
        ok(host().querySelector('[data-type-name]').textContent===value.displayType,'自定义按文本显示');
      }
      click(host(),'[data-place-edit="save-stay"]');await tick();
      ok(writes.length===1 && writes[0].type===model.values.displayType && writes[0].typeId==='board-admin:county','保存并读回');
      openSheet();ok(host().querySelector('[data-container-custom]').value===model.values.type,'自定义可续改');
      change(host().querySelector('[data-type-query]'),'input','爵领');
      click(host(),'[data-container-name="伯爵领"]');
      ok(state.placeEditor.values.typeId==='board-admin:city','搜索具体称谓');
      openSheet();change(host().querySelector('[data-type-query]'),'input','便利店');
      ok(!host().querySelector('[data-type-option]'),'该板块不展示现代日本分类');
      change(host().querySelector('[data-type-query]'),'input','武具铺');
      click(host(),'[data-type-option="workshop"]');
      const final=state.placeEditor.values;
      ok(final.typeId==='workshop' && final.type===final.displayType,'切回板块末级');
      openSheet();click(host(),'[data-type-new]');
      const form=host().querySelector('[data-type-form]');
      ok(form.elements.parent.value==='workshop','在当前分类下新建');
      form.elements.name.value='钟表铺';form.requestSubmit();await tick();
      ok(state.placeEditor.values.typeId==='smithy' && ui.engine.data.materialLibrary.categories.smithy.parentId==='workshop','新建空分类并分配给地点');
      openSheet();ok(host().querySelector('[data-type-option="smithy"]'),'第四层分类也能直接浏览');
      change(host().querySelector('[data-type-query]'),'input','zhongbiao');
      ok(host().querySelector('[data-type-option="smithy"]'),'自建名称可拼音搜索');click(host(),'[data-type-close]');
      for (const id of ['root', 'middle']) {
        openSheet();
        if (!host().querySelector('[data-type-group="root"]')) click(host(),'[data-type-section="IN"]');
        click(host(),'[data-type-group="root"]');
        click(host(),'[data-type-option="'+id+'"]');
        click(host(),'[data-place-edit="save-stay"]');await tick();
        ok(model.values.typeId===id && model.values.type===model.values.displayType,'上层分类保存并读回');
        openSheet();
        ok(host().querySelector('[data-type-option="'+id+'"]').getAttribute('aria-pressed')==='true','重开标记已保存的上层分类');
        click(host(),'[data-type-close]');
      }
    }),['ok']);
  }
});

test('制作台按当前工程判断准入、日本宿主可制作独立板块、旧地图包和选中节点保留自己的写入范围',systemBrowser,async t=>{
  assert.deepEqual(await runLayoutCheck(t,['desktop'],imports,async()=>{
    const node={id:'p_demo',name:'旧节点',type:'早期自定义层',displayType:'早期自定义层',typeId:'board-admin:ward'};
    const bridge={board:{id:'japan'}};
    const host=document.createElement('section');
    host.style.cssText='position:fixed;inset:0';document.body.append(host);
    let changes=0;
    for(const [draft,allowed] of [[{packKind:'board-addon',mapId:'japan'},false],[{packKind:'standalone-board',mapId:'japan'},true],
      [{packKind:'board-addon',targetBoardId:'fantasy'},true],[{mapId:'space'},true],[{},false]]) {
      host.innerHTML=workbenchPlaceTypeMarkup(node);
      bindWorkbenchPlaceType({host,node,draft,bridge,onChange:()=>changes++});
      click(host,'[data-wb-type-pick]');
      ok(Boolean(host.querySelector('[data-type-section="board"]'))===allowed,'与实际工程相符');
      if(allowed) {
        const previous=node.type;
        const custom=host.querySelector('[data-container-custom]');
        ok(custom?.value===previous,'打开旧称谓');
        change(custom,'input',previous+'甲');
        click(host,'[data-container-use]');
        ok(node.typeId==='board-admin:ward' && node.type===node.displayType && node.type===previous+'甲','三字段一致');
      } else click(host,'[data-type-close]');
    }
    ok(changes===3,'只在选用时改变工程');
    const bind=()=>{
      host.innerHTML=workbenchPlaceTypeMarkup(node);
      bindWorkbenchPlaceType({host,node,draft:{packKind:'board-addon',mapId:'japan'},bridge,onChange:()=>changes++});
      click(host,'[data-wb-type-pick]');
    };
    bind();
    click(host,'[data-type-section="EX"]');click(host,'[data-type-group="ex.streets-bridges"]');
    click(host,'[data-type-option="ex.streets-bridges.bridge-fumikiri"]');
    ok(node.typeId==='ex.streets-bridges.bridge-fumikiri' && node.type===node.displayType,'制作台写回户外中类');
    bind();
    ok(host.querySelector('[data-type-option="ex.streets-bridges.bridge-fumikiri"]').getAttribute('aria-pressed')==='true','重开制作台显示上层分类');
    click(host,'[data-type-close]');
    const project={mapId:'japan',packKind:'standalone-board',authorId:'mage',workId:'island'};
    host.innerHTML=workbenchPlaceTypeMarkup(node);
    bindWorkbenchPlaceType({host,node,draft:project,bridge,onChange:()=>changes++});
    click(host,'[data-wb-type-pick]');
    ok(!host.querySelector('[data-type-group="in.retail"]'),'日本宿主上的架空工程不读日本目录');
    click(host,'[data-type-new]');
    const form=host.querySelector('[data-type-form]');form.elements.layer.value='EX';
    form.elements.layer.dispatchEvent(new Event('change'));form.elements.name.value='星港';
    form.requestSubmit();await tick();
    ok(project.workbenchCategories.length===1 && project.workbenchCategories[0].id===node.typeId && node.displayType==='星港','新建的户外顶层直接成为节点类型');
    click(host,'[data-wb-type-pick]');
    ok(host.querySelector('[data-type-option="'+node.typeId+'"]').getAttribute('aria-pressed')==='true','空顶层原地重开显示');
  }),['ok']);
});

test('独立作者制作台公共入口在日本宿主画布上实际选用容器，切回普通补充包关闭入口',systemBrowser,async t=>{
  const layouts=['desktop','portrait','mobile'];
  assert.deepEqual(await runLayoutCheck(t,layouts,imports,async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    frameElement.height=layout==='desktop' ? 760 : 800;
    // The extension normally runs in a frame and mounts its workbench in the parent host.
    const extension=document.createElement('iframe');
    document.body.append(extension);
    const ready=new Promise((resolve,reject)=>{
      const script=extension.contentDocument.createElement('script');
      extension.contentWindow.modulesReady=resolve;
      extension.contentWindow.moduleFailed=reject;
      script.textContent="import('/ui/workbench.js').then(m=>window.modulesReady(m.openAuthorWorkbench),window.moduleFailed)";
      extension.contentDocument.body.append(script);
    });
    const openWorkbench=await ready;
    const bridge={board:{id:'japan'},baseUrl:location.origin+'/',context:{accountStorage:{getItem:()=>layout}},fetcher:async()=>({ok:true,json:async()=>({world_names:[],entries:{}})})};
    const api=await openWorkbench({bridge});
    try {
      const draft=api.state.projects.get(api.state.activeKey).draft;
      draft.packKind='standalone-board';
      click(api.shell,'[data-wb-tab="map"]');
      click(api.shell,'[data-map-act="create-root-node"]');
      const node=draft.places.find(row=>row.id===api.state.selectedNodeId);
      for(const theme of ['day','night']){
        if(api.state.theme!==theme)click(api.shell,'[data-wb-act="toggle-theme"]');
        click(api.shell,'[data-wb-type-pick]');
        const boardTab=api.shell.querySelector('[data-type-section="board"]');
        if(boardTab.getAttribute('aria-expanded')!=='true')boardTab.click();
        await tick();
        const leaves=api.shell.querySelector('.lj-type-sheet-leaves');
        ok(leaves.clientWidth>0 && leaves.scrollWidth<=leaves.clientWidth+1,'制作台称谓列 '+[layout,theme,leaves.clientWidth,leaves.scrollWidth]);
        click(api.shell,'[data-container-group="3"]');
        click(api.shell,'[data-container-name="环区"]');
      }
      ok(node?.typeId==='board-admin:county' && node.type==='环区' && node.displayType==='环区','完整画布回写');
      ok(api.shell.querySelector('[data-wb-type-pick]').textContent.includes('环区') && api.state.dirty,'画布标记待保存');
      draft.packKind='board-addon';
      click(api.shell,'[data-wb-type-pick]');
      ok(!api.shell.querySelector('[data-type-section="board"]'),'同一张日本画布实时按作品类别判断');
      click(api.shell,'[data-type-close]');
      ok(node.type==='环区','取消不动旧称谓');
      draft.packKind='standalone-board';
      click(api.shell,'[data-wb-type-pick]');click(api.shell,'[data-type-new]');
      const form=api.shell.querySelector('[data-type-form]');form.elements.name.value='浮岛驿站';
      form.requestSubmit();await tick();
      ok(node.type==='浮岛驿站','架空分类写回地点');
      click(api.shell,'[data-wb-tab="materials"]');
      click(api.shell,'[data-mat-select="'+node.typeId+'"]');
      const editor=api.shell.querySelector('[data-empty-category-body]');
      ok(editor && !editor.value,'空分类在本包词条中可补稿');
      change(editor,'input','本包驿站通稿。');
      ok(draft.workbenchMaterials.some(m=>m.categoryId===node.typeId && m.body==='本包驿站通稿。'),'词条稿使用地点刚选的分类');
    } finally {api.destroy();extension.remove();}
  },{'/fixture/workbench-layouts.json':{}}),layouts.map(()=>'ok'));
});
