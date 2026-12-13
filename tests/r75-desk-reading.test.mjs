import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const layouts=['desktop','portrait','mobile'];
const imports=`
import {mountMaterials} from '/ui/materials.js';
import {materialPackageId} from '/src/material-library.js';
import {renderDrillButton} from '/ui/drill-button.js';
import {renderCategoryStrip} from '/ui/search-category-strip.js';`;

test('PC 的词条目录、翻页、路径和返回条字号统一，保留手机字号、开关和输入区',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,layouts,imports,async()=>{
    const $=s=>document.querySelector(s), layout=document.body.dataset.layout, desktop=layout==='desktop';
    const mobile=new URLSearchParams(location.search).get('layout')==='mobile';
    document.body.dataset.windowLayout=mobile?'mobile':layout;
    const page=$(desktop?'#ljPackagesPage':'[data-page-root="package"]');
    page.hidden=false;
    if(desktop)page.style.cssText='display:flex;flex-direction:column';
    else $('#device').style.cssText='width:100%;height:860px';
    const categories={store:{id:'store',layer:'IN',name:'含长标题的场馆与店铺目录',spatialKind:'folder'},child:{id:'child',name:'下级',parentId:'store',layer:'IN'}};
    const fragments={f:{id:'f',title:'夜',body:'文',categoryId:'child',regionId:'@any',conditions:{months:[2]}}};
    const packages=[{id:materialPackageId('f'),materialFragmentId:'f',layer:'IN',body:'文',hasBody:true}];
    const data={layerOrder:['IN'],places:[],adminNodes:[],controlGroups:[],packages,materialLibrary:{regions:{},categories,fragments}};
    const engine={data,normalizeSettings:s=>s,normalizeTextOverrides:()=>({records:{}}),editableVariantsForPackage:()=>[{body:'文'}]};
    const settings={masterEnabled:true,layers:{},groups:{},packages:{}};
    const ui={layout,state:{page:'package'},engine,bridge:{store:{read:()=>({extensionUi:{interfaceMode:'author'},livingJapanSettings:settings})},session:{}}};
    mountMaterials(ui).render();
    const sheet=$('#ljMaterialsStyle');
    if(!sheet.sheet)await new Promise(resolve=>sheet.addEventListener('load',resolve,{once:true}));
    const link=document.createElement('link');link.rel='stylesheet';link.href='./place-editor.css';
    await new Promise(resolve=>{link.onload=resolve;document.head.append(link);});
    document.body.insertAdjacentHTML('beforeend','<div class="lj-context-return-bar"><button class="lj-context-return-back lj-nav-back-accent">返回地点编辑</button><span class="lj-context-return-note">'+'临时保留中的地点草稿'.repeat(12)+'</span><button class="lj-context-return-dismiss">×</button></div>');
    for(const mode of ['lj-place-editor','lj-bulk-picker-dialog']){
      const view=document.createElement('div');view.className=mode;
      view.style.cssText='position:absolute;display:block;width:265px;min-width:0';
      view.innerHTML='<small class="lj-material-path">'+'场馆与店铺 › 目录 › '.repeat(10)+'夜间</small>';
      document.body.append(view);
    }
    const failures=[];
    const check=(ok,msg)=>{if(!ok)failures.push(msg);};
    const size=(s,old)=>{const n=parseFloat(getComputedStyle($(s)).fontSize);check(mobile?n===old:n>=13,s+' '+n);};
    for(const theme of ['day','night']){
      document.body.dataset.theme=theme;
      const filter='.lj-modified-filter,.modified-filter';
      size(filter,12);size('.pkg10-current b,.lj-material-current-branch b',13);size('.lj-material-pages>span',12);
      size('.lj-context-return-back',12);size('.lj-context-return-note',11.5);
      size('.lj-place-editor>.lj-material-path',11);size('.lj-bulk-picker-dialog>.lj-material-path',11);
      if(mobile)continue;
      for(const s of [filter,'.lj-effective-pill','.lj-context-return-back','.lj-material-switch-cell>span']){
        const style=getComputedStyle($(s));
        check(parseFloat(style.fontWeight)<=500 && parseFloat(style.borderRadius)<=5,'控件过重或过圆 '+s);
      }
      const toggle=$(desktop?'#pkg10CurrentSwitch':'#packageCurrentSwitch');
      check(parseFloat(getComputedStyle(toggle).borderRadius)>5,'圆形开关');
      check($('.lj-context-return-bar').offsetHeight===28,'返回条高度');
      check($('.lj-context-return-note').getBoundingClientRect().right<=$('.lj-context-return-dismiss').getBoundingClientRect().left,'关闭被覆盖');
      for(const s of ['.lj-place-editor>.lj-material-path','.lj-bulk-picker-dialog>.lj-material-path','.lj-material-pages','.lj-context-return-bar']){
        check($(s).scrollWidth<=$(s).clientWidth+1,'超宽 '+s);
      }
      for(const checked of [false,true]){
        $(filter).querySelector('input').checked=checked;
        check($(filter).scrollWidth<=$(filter).clientWidth+1 && $('.lj-material-search input').offsetWidth>110,'只看更改挤压搜索');
      }
    }
    if(failures.length)throw Error([...new Set(failures)].join('；'));
  },{},{waitForFrames:true});
  assert.deepEqual(result,layouts.map(()=>'ok'));
});

test('PC 行政树、筛选、地区包、搜索返回和下辖计数不挤长名，三位和五位数字保留等宽',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,layouts,imports,async()=>{
    const $=s=>document.querySelector(s), desktop=document.body.dataset.layout==='desktop';
    const mobile=new URLSearchParams(location.search).get('layout')==='mobile';
    document.body.dataset.windowLayout=mobile?'mobile':document.body.dataset.layout;
    const region=$(desktop?'#ljLocationsPage':'[data-page-root="region"]');
    region.hidden=false;
    if(desktop)region.style.display='block';
    else {$('#device').style.cssText='width:100%;height:860px';$('#regionDrawer').hidden=false;}
    const tree=$(desktop?'.loc10-tree':'#regionTree');
    const badges='<small class="lj-tree-subtag">浏览下辖</small><small class="lj-tree-count">12345</small>';
    tree.innerHTML='<div class="lj-row selected is-sub-browsing" style="padding-left:26px"><button class="lj-arrow">›</button><button class="lj-namebutton"><span class="lj-name">北海道札幌市中央区大通一带</span></button>'+
      (desktop?'<span class="lj-tree-badges">'+badges+'</span>':badges)+'</div>'+
      '<div class="lj-row" style="padding-left:26px"><button class="lj-arrow">›</button><button class="lj-namebutton"><span class="lj-name">港区</span></button><small class="lj-tree-count">12345</small></div>';
    const head=$(desktop?'#loc10ListHead':'#regionCrumb');
    head.innerHTML='<span class="lj-search-return-capsule"><button class="lj-nav-back-accent">← 搜索</button><button class="lj-nav-back-accent">×</button></span><div class="lj-crumb-strip"><button class="lj-crumb-link">北海道札幌市中央区大通一带</button></div><span class="lj-region-head-tools"><select class="lj-region-filter"><option>自建与修改</option></select><button class="lj-button lj-region-sort">按热度</button></span>';
    const area=$(desktop?'#loc10List':'#regionList');
    area.innerHTML='<div class="lj-browse-pack-bar"><span class="lj-browse-pack-label">地区包</span><button class="lj-pack-badge-btn is-active">首都城市圈</button><span class="lj-pack-badge-static">北海道</span><button class="lj-pack-manage-link">管理包</button></div><div class="lj-page-note">当前目录 · 12345 项匹配</div><div class="lj-inline lj-browse-pages"><span>1–48 / 12345</span></div>';
    renderCategoryStrip($('.lj-browse-category-strip'),[{name:'分类'}],'分类',()=>'<button class="lj-button">街区与户外</button>');
    for(const n of [null,111,999,11111,99999])
      area.insertAdjacentHTML('beforeend','<div class="lj-row"><button class="lj-namebutton"><span class="lj-name">很长的街区名称与下辖活动地点</span></button>'+renderDrillButton(n,'','下辖')+'</div>');
    const failures=[];
    const check=(ok,msg)=>{if(!ok)failures.push(msg);};
    const size=(s,old)=>{const n=parseFloat(getComputedStyle($(s)).fontSize);check(mobile?n===old:n>=13,s+' '+n);};
    for(const theme of ['day','night']){
      document.body.dataset.theme=theme;
      size('.lj-tree-count',11);size('.lj-tree-subtag',10);
      size('.lj-region-sort',12);size('.lj-region-filter',12);size('.lj-drill-count',12);
      size('.lj-pack-badge-btn',12.5);size('.lj-pack-badge-static',12.5);size('.lj-pack-manage-link',12.5);
      size('.lj-search-return-capsule button',12);size('.lj-browse-category-strip>small',11.5);size('.lj-browse-category-strip button',11);
      if(mobile)continue;
      size('.lj-browse-pages span');size('.lj-page-note');
      for(const s of ['.lj-tree-subtag','.lj-pack-badge-btn','.lj-pack-badge-static','.lj-pack-manage-link','.lj-search-return-capsule','.lj-browse-category-strip button','.lj-drill-count-button']){
        const style=getComputedStyle($(s));
        check(parseFloat(style.fontWeight)<=500 && parseFloat(style.borderRadius)<=5,'过重或过圆 '+s);
      }
      for(const s of ['.lj-region-sort','.lj-region-filter','.lj-pack-badge-btn','.lj-tree-count','.lj-tree-subtag']){
        const node=$(s);
        check(node.clientWidth>0 && node.scrollWidth<=node.clientWidth+1 && node.scrollHeight<=node.clientHeight+1,'挤压 '+s);
      }
      check(tree.querySelector('.lj-namebutton').offsetWidth>=28,'地名没有空间');
      check(tree.querySelector('.lj-row').scrollWidth<=tree.clientWidth+1,'树越界');
      if(desktop){
        const name=tree.querySelector('.lj-name'),tag=tree.querySelector('.lj-tree-subtag'),count=tree.querySelector('.lj-tree-count');
        const mid=node=>node.getBoundingClientRect().top+node.offsetHeight/2;
        const normal=tree.querySelector('.lj-row:not(.is-sub-browsing)');
        check(Math.abs(mid(normal.querySelector('.lj-name'))-mid(normal.querySelector('.lj-tree-count')))<3,'无标签行改变');
        check(getComputedStyle(normal).flexWrap==='nowrap','无标签行不应参与换行');
        for(const [title,amount,mustWrap] of [['港区','8',false],['札幌市中央区','12345',true],['北海道札幌市中央区大通一带','12345',true]]){
          name.textContent=title;count.textContent=amount;
          check(Math.abs(mid(tag)-mid(count))<3,'下辖标记和数字拆行 '+title);
          if(mustWrap){
            check(tag.getBoundingClientRect().top>=name.getBoundingClientRect().bottom-1,'主名与下辖未分行 '+title);
            check(name.getBoundingClientRect().width>=98,'地名只剩两字宽 '+title);
          }else check(Math.abs(mid(name)-mid(tag))<3,'短名额外换行');
          check(tree.querySelector('.lj-row').scrollWidth<=tree.clientWidth+1,'地名与下辖越界 '+title);
        }
      }
      check(head.scrollWidth<=head.clientWidth+1,'筛选与路径越界');
      check($('.lj-region-sort').offsetHeight===28 && $('.lj-pack-badge-btn').offsetHeight===24,'按钮增高');
      for(const tag of area.querySelectorAll('.lj-drill-count')){
        const btn=tag.closest('button'),wide=tag.textContent.length===5;
        check(btn.offsetWidth===(wide?62:54) && btn.offsetHeight===28,'下辖尺寸');
        const range=document.createRange();range.selectNodeContents(tag);
        const rect=range.getBoundingClientRect();
        check(rect.left>=btn.querySelector('svg').getBoundingClientRect().right-.25 && rect.right<=btn.lastElementChild.getBoundingClientRect().left+.25,'下辖挤压 '+tag.textContent);
        check(getComputedStyle(tag).fontVariantNumeric.includes('tabular-nums'),'下辖非等宽');
      }
    }
    if(failures.length)throw Error([...new Set(failures)].join('；'));
  },{},{waitForFrames:true});
  assert.deepEqual(result,layouts.map(()=>'ok'));
});
