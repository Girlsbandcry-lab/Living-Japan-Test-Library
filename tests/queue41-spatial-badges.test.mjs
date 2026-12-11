import test from 'node:test';
import assert from 'node:assert/strict';
import {badgeLetters,checkedBadgeText,spatialBadgeGraphic} from '../src/spatial-category-badge.js';
import {spatialPlaceTypeIndex} from '../src/spatial-place-types.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('空白、编号与前置标签先剥掉，拉丁数码最多三字，汉字和假名最多两字',()=>{
  for (const [name,want] of [
    ['　01 【里界】 （特区） RPG 装备','RPG'],['【旧】B2 地下层','B2'],['LABORATORY','LAB'],
    ['１２、アトリエ','アト'],[' 05. ひみつの通路','ひみ'],['【城塞】','城塞'],['（特区）月','月'],
    ['第十二、霜月森林','霜月'],['202','202'],['【里界】 【王城】','王城'],['𠮷野山','𠮷野']
  ]) assert.equal(badgeLetters(name),want,name);
  assert.equal(checkedBadgeText(' 三字印 '),'三字印');
  assert.equal(checkedBadgeText('𠮷B2'),'𠮷B2');
  assert.throws(()=>checkedBadgeText('四个汉字'),/1～3/);
});

test('同一根分类改名及重载仍保留印色，任意深度子类复用顶层印字',()=>{
  const root={id:'castle',name:'RPG 场所',layer:'IN',badgeText:'符文印'};
  const child={id:'sub',name:'侧厅',parentId:'castle',layer:'IN'};
  const third={id:'wing',name:'内室',parentId:'sub',layer:'IN',badgeText:'忽略'};
  const index=spatialPlaceTypeIndex([third,child,root]);
  const icon=index.byId.get('castle').iconId,badge=spatialBadgeGraphic(icon);
  assert.equal(badge.glyph,'符文印');
  assert.equal(index.byId.get('wing').iconId,icon);
  assert.equal(index.byId.get('sub').iconId,icon);
  const reloaded=spatialPlaceTypeIndex([{...root,name:'LAB 实验室',badgeText:''}]);
  assert.deepEqual(spatialBadgeGraphic(reloaded.byId.get('castle').iconId),{ink:badge.ink,glyph:'LAB'});
});

test('选择器快速建类和词条编辑器只在顶层显示手填框，国家地图、选项与印色实际绘出',systemBrowser,async t=>{
  const imports=`import {openPlaceTypePicker} from '/ui/place-type-picker.js';
    import {createMaterialEditor} from '/ui/material-editor.js';
    import {paintEntityCircleIcon} from '/src/national-map.js';
    import {placeTypeChoices} from '/src/place-type-choices.js';
    import {spatialPlaceTypeIndex} from '/src/spatial-place-types.js';`;
  const results=await runLayoutCheck(t,['desktop','portrait','mobile'],imports,async()=>{
    const assert=(value,why)=>{if(!value)throw Error(why);};
    const root={id:'sample',layer:'IN',name:'01 【里界】RPG 场所',spatialKind:'folder',badgeText:'RPG'};
    const child={id:'sub',layer:'IN',name:'子分类',parentId:root.id};
    const categories={sample:root,sub:child};
    const index=spatialPlaceTypeIndex(categories),id=index.byId.get(root.id).iconId;
    const trigger=document.createElement('button');document.body.append(trigger);
    let created;
    openPlaceTypePicker({host:document.body,trigger,choices:placeTypeChoices(categories),currentId:root.id,
      onCreate:async row=>(created=row),onPick(){}});
    const find=s=>document.querySelector(s);
    assert(find('[data-type-option="sub"] img')?.getAttribute('data-type-icon')===id,'子类选项未画顶层压字');
    for(const theme of ['day','night']){
      const canvas=document.createElement('canvas');
      paintEntityCircleIcon(canvas,{typeId:child.id},theme,index);
      const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      let ink=0,light=0;
      for(let i=0;i<pixels.length;i+=4) {
        if(pixels[i+3]>220 && pixels[i]<155 && pixels[i+1]<130) ink++;
        if(pixels[i+3]>220 && pixels[i]>230 && pixels[i+1]>225) light++;
      }
      assert(ink>30 && light>8,'全国图标缺笔画或底色 '+theme);
    }
    find('[data-type-new]').click();
    const q=find('[data-type-form]').elements;
    assert(q.badgeText.disabled,'挂到既有父夹时应继承');
    q.parent.value='';q.parent.dispatchEvent(new Event('change',{bubbles:true}));
    q.name.value='01 【异界】月光馆';q.name.dispatchEvent(new Event('input'));
    assert(!q.badgeText.disabled && q.badgeText.placeholder==='月光','顶层没有显示自动取字');
    q.badgeText.value='MO';find('[data-type-form]').requestSubmit();await Promise.resolve();
    assert(created?.badgeText==='MO','选用时未传入手填缩略字');
    let saved;
    const runtime={readSpatialSubject:async()=>({...root,slices:[],kind:'folder'}),saveSpatialSubject:async row=>(saved=row)};
    const editor=createMaterialEditor({engine:{data:{materialLibrary:{categories}}},bridge:{store:{read:()=>({})},session:{runtime}},async refresh(){}});
    const host=document.createElement('div');document.body.append(host);
    await editor.open(host,{layer:'IN',categoryId:'sample'});
    const form=host.querySelector('form[data-material-editor]'),field=form.elements.badgeText;
    assert(!field.disabled && field.value==='RPG','编辑时原字未回显');
    field.value='四字太长';form.requestSubmit();
    assert(!saved && form.querySelector('[role=alert]').textContent.includes('1～3'),'过长输入应保留草稿');
    field.value='三字印';assert(await editor.save(),'保存失败');
    assert(saved.badgeText==='三字印','词条编辑器未保存缩略字');
  });
  assert.deepEqual(results,['ok','ok','ok']);
});
