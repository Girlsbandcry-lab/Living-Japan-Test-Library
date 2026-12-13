import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const layouts=['desktop','portrait','mobile'];
const files={'/data/empty-runtime.json':JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'))};
const setup=`
  import {createSession} from '/src/session.js';
  import {createBaselineEngine} from '/src/baseline.js';
  import {createBoardRuntime} from '/src/board-runtime.js';
  import {createUserStore} from '/src/storage.js';
  import {createMaterialEditor} from './material-editor.js';
  import {mountMaterials} from './materials.js';
  import {mountRegionGroups} from './region-groups.js';
  import {openPlaceTypePicker} from './place-type-picker.js';
  import {applyTheme} from './dom.js';
  const layout=new URL(location.href).searchParams.get('layout');
  document.body.dataset.layout=layout;
  frameElement.height=layout==='portrait'?1000:740;
  if(layout==='mobile')frameElement.width=320;
  const q=s=>document.querySelector(s),click=s=>{check(q(s),'找不到 '+s);q(s).click()};
  const fill=(s,value)=>{const el=q(s);el.value=value;for(const name of ['input','change'])el.dispatchEvent(new Event(name,{bubbles:true}));};
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  const until=async (done,name)=>{for(let tick=0;tick<100;tick++){if(done())return;await new Promise(resolve=>setTimeout(resolve,15));}
    throw Error(name+' '+q('[data-rg-status]')?.textContent+' '+q('[role=alert]')?.textContent)};
  const host=document.createElement('div');
  host.style.cssText='position:fixed;inset:0;width:min(720px,100vw);height:90vh';
  document.body.append(host);
  async function workspace(){
    const board=createBoardRuntime(await (await fetch('/data/empty-runtime.json')).json(),
      {id:'dune',name:'两地',activationRule:'folder',places:[],materials:[]});
    const folders={rain:{id:'rain',name:'雨林'},mist:{id:'mist',name:'雾城'}};
    board.boardFolderRegions=folders;
    board.boardMaterials={fragments:{},categories:{},regions:{...folders}};
    let saved=null;
    const store=createUserStore({mapId:'dune',transport:{read:async()=>structuredClone(saved),write:async value=>{saved=structuredClone(value)}}});
    await store.load();
    const session=createSession({store,engine:createBaselineEngine(board)});
    const ui={layout,state:{page:'package'},get engine(){return session.engine;},bridge:{session,store},
       refresh:async()=>{},ask:async()=>'apply',notify(){}};
    ui.materialEditor=createMaterialEditor(ui);
    mountRegionGroups(ui,q(layout==='desktop'?'#ljLocationsPage':'[data-page-root=region]'),{});
    mountMaterials(ui);
    return ui;
  }
`;
test('三端在填写环境时新建、返回、修改组合，保留词条草稿与手选唤醒方式',systemBrowser,async t=>{
  assert.deepEqual(await runLayoutCheck(t,layouts,setup,async()=>{
    const ui=await workspace(),editor=ui.materialEditor;
    await editor.open(host,{layer:'TN'},{creating:true});
    const field=n=>host.querySelector('[name='+n+']');
    check(field('parentId').value==='' && field('parentId').selectedOptions[0].text.includes('不设上级'),'误设上级');
    check(field('wakeMode').value==='keyword_or_bound','不限范围不应主动给所有地区');
    fill('.lj-material-editor [name=name]','云上水汽');
    fill('.lj-material-editor [name=body]','雾中滴水');
    click('[data-region-mode=group]');
    click('[data-group-new]');
    await until(()=>q('dialog[data-rg-editor]'),'没有新建窗');
    fill('[data-rg-name]','山顶和山脚');
    click('[data-region-choice=rain]');
    for(const theme of ['night','day']) {
      applyTheme(theme);
      for(const s of ['dialog[data-rg-editor]','.lj-rg-edit','.lj-rg-main','.lj-rg-picker']) {
        const el=q(s.startsWith('dialog')?s:'[data-rg-editor] '+s);
        check(el.clientWidth>0 && el.clientHeight>0 && el.scrollWidth<=el.clientWidth+1,theme+' 组合不可用或横溢 '+s+' '+el.clientWidth+' '+el.scrollWidth);
      }
    }
    click('[data-rg=done]');
    await until(()=>!q('[data-rg-editor]') && field('regionId').value,'组合没选中');
    const id=field('regionId').value;
    check(field('name').value==='云上水汽' && field('body').value==='雾中滴水','新建丢稿');
    check(field('wakeMode').value==='auto_regional' && q('[data-me-keywords]').hidden,'已选范围未按地区自动');
    click('[data-set-conditions]');
    check(q('[data-rule-block=subject]').open,'无法直接设置主体条件');
    click('[data-keyword-open]');
    check(document.activeElement===field('activationKeywords'),'没有引导输入激活词');
    check(!q('[data-group-pick]').hidden && field('regionId').hidden,'选择组合仍只给下拉框');
    for(const action of ['discard','use']){
      click('[data-group-pick]');
      const sheet=q('dialog[data-rg-editor=pick]');
      check(sheet && !sheet.querySelector('[data-rg=add],[data-rg=delete],[data-rg=edit],[data-rg=calendar],[data-rg=member],[data-rg=restore]'),'临选露出无关管理操作');
      fill('dialog[data-rg-editor] input[type=search]','没有这一组');
      check(sheet.querySelector('[data-rg=use]').disabled && !sheet.querySelector('[data-region-trail]'),'不应误用筛掉的旧组合');
      click('dialog[data-rg-editor] [data-rg-clear]');
      check(!sheet.querySelector('[data-rg=use]').disabled && sheet.querySelector('[aria-pressed=true]')?.dataset.rgId===id,'清空搜索应恢复原选组合');
      fill('dialog[data-rg-editor] input[type=search]','雨林');
      click('dialog[data-rg-editor] [data-rg=select]');
      check(sheet.querySelector('.lj-rg-main').innerText.includes('雨林'),'临选未列出当前成员');
      for(const el of sheet.querySelectorAll('.lj-rg-side,.lj-rg-main,.lj-rg-head'))
        check(el.clientWidth>0 && el.clientHeight>0 && el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1,'临选布局遮挡 '+el.className);
      click('dialog[data-rg-editor] [data-rg='+action+']');
      await until(()=>!q('[data-rg-editor]'),'临选后没有回来');
      check(field('name').value==='云上水汽' && field('body').value==='雾中滴水' && field('regionId').value===id,'选组合丢失填写内容');
    }
    click('[data-group-manage]');
    fill('[data-rg-name]','误填');
    click('[data-rg=discard]');
    check(field('regionId').selectedOptions[0].text==='山顶和山脚','取消串改');
    click('[data-group-manage]');
    fill('[data-rg-name]','山中两地');
    await until(()=>q('[data-region-choice=mist]'),'成员目录未加载');
    click('[data-region-choice=mist]');
    click('[data-rg=done]');
    await until(()=>!q('[data-rg-editor]') && field('regionId').selectedOptions[0].text==='山中两地','改名未回填');
    check(field('regionId').value===id && q('[data-group-members]').innerText.includes('雾城'),'换了组合或未刷新成员');
    click('[data-wake-mode=keyword_or_bound]');
    click('[data-region-mode=any]');
    click('[data-region-mode=group]');
    check(field('wakeMode').value==='keyword_or_bound','手选后被改回');
    fill('.lj-material-editor [name=activationKeywords]','云海');
    const control=field('name');
    click('[data-me-stay]');
    await until(()=>field('name') && !control.isConnected && !editor.isDirty(),'未能保存并重开环境');
    check(field('regionId').value===id && field('wakeMode').value==='keyword_or_bound' && field('activationKeywords').value==='云海','重开丢失选择');
  },files),layouts.map(()=>'ok'));
});

test('三端地点中新建分类，首次展开与明确选过的上级分开',systemBrowser,async t=>{
  assert.deepEqual(await runLayoutCheck(t,layouts,setup,async()=>{
    host.className='lj-place-editor';
    const trigger=document.createElement('button');
    host.append(trigger);
    const choices=['茶馆','菜场'].map((name,i)=>({id:'r'+i,name,layer:'IN',section:'IN',level:1,selectable:true,groupId:'r'+i}));
    openPlaceTypePicker({host,trigger,choices,currentLabel:'未分类',onPick(){},onCreate(){}});
    click('[data-type-new]');
    check(q('[data-type-form] [name=parent]').value==='','强制归入第一项');
    click('[data-type-cancel]');
    click('[data-type-group=r1]');
    click('[data-type-new]');
    check(q('[data-type-form] [name=parent]').value==='r1','未记住所选上级');
  },files),layouts.map(()=>'ok'));
});
