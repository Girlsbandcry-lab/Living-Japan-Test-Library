import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';
import {createMaterialEditor} from '../ui/material-editor.js';

test('有个人改稿的共享分类和共享切片仍然属于作品',()=>{
  const rows={categories:{'guild-inn':{},'my-inn':{}},fragments:{'guild-night':{},'my-night':{}}};
  const editor=createMaterialEditor({engine:{data:{materialLibrary:rows,sharedMaterials:{categories:{'guild-inn':{}},fragments:{'guild-night':{}}}}},
    bridge:{store:{read:()=>({materialLibrary:rows})}}});
  assert.equal(editor.isUserCategory('guild-inn'),false);
  assert.equal(editor.isUserFragment('guild-night'),false);
  assert.equal(editor.isUserCategory('my-inn'),true);
  assert.equal(editor.isUserFragment('my-night'),true);
});

test('室内与户外阅读器的取用设置只改选中正文标题和分类有效词，可单独恢复默认值',async()=>{
  for(const [layer,ownBody] of [['IN',true],['EX',false]]){
    const category={id:'subject',name:'夜市',layer,activationKeywords:['夜场']};
    const fragment={id:'chosen',title:'周末傍晚',categoryId:'subject',regionId:'@any',ownBody,conditions:{weekdays:[6,0]}};
    const sibling={id:'sibling',categoryId:'subject',title:'凌晨',headingMode:'none'};
    const library={categories:{subject:category},fragments:{chosen:fragment,sibling}};
    let data={categories:{subject:{id:'subject',name:'夜市',expansionTag:'有好吃的'}},fragments:{chosen:{id:'chosen',categoryId:'subject',conditions:{weekdays:[6,0]}},sibling}};
    let operation='save';
    const ask=async({title,fields,choices})=>{
      assert.equal(title,'取用设置');
      assert.deepEqual(fields.map(row=>row.id),['headingMode','displayTitle','activationKeywords']);
      if(operation==='restore') {
        assert.ok(choices.some(choice=>choice.id==='restore'));
        assert.equal(fields[0].value,'formal');assert.equal(fields[1].value,'黄昏夜市');
        assert.equal(fields[2].value,'黄昏\n灯棚');
        return {id:'restore'};
      }
      assert.equal(fields[0].value,'category');assert.equal(fields[2].value,'夜场');
      return {id:'save',values:{headingMode:'formal',displayTitle:'黄昏夜市',activationKeywords:'黄昏\n灯棚\n灯棚'}};
    };
    const editor=createMaterialEditor({engine:{data:{materialLibrary:library}},bridge:{store:{read:()=>({materialLibrary:data})},
      session:{runtime:{saveMaterialLibrary:async value=>{
        data=value;library.categories.subject={...category,...data.categories.subject};
        library.fragments.chosen={...fragment,...data.fragments.chosen};
      }}}},async refresh(){},notify(){},ask});
    await editor.editFragment('chosen');
    assert.deepEqual(data.categories.subject.activationKeywords,['黄昏','灯棚']);
    assert.equal(data.fragments.chosen.displayTitle,'黄昏夜市');assert.deepEqual(data.fragments.sibling,sibling);
    operation='restore';await editor.editFragment('chosen');
    assert.deepEqual(library.categories.subject.activationKeywords,['夜场']);
    assert.equal(library.fragments.chosen.headingMode,undefined);
    assert.equal(library.fragments.chosen.displayTitle,undefined);
    assert.equal(data.categories.subject.expansionTag,'有好吃的');
    assert.deepEqual(data.fragments.chosen.conditions,{weekdays:[6,0]});
    assert.deepEqual(data.fragments.sibling,sibling);
  }
});

test('右区专属表单可留空或使用长归纳签，同屏增删切片并一次保存，取消不写入',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,['desktop','portrait','mobile'],
    "import {createMaterialEditor} from './material-editor.js';",async()=>{
      const check=(yes,message)=>{if (!yes) throw Error(message);};
      const cat={id:'bakery',name:'面包店',layer:'IN',spatialKind:'folder'};
      const lib={categories:{bakery:cat},fragments:{},regions:{}};
      let stored=null, writes=0;
      const editor=createMaterialEditor({engine:{data:{materialLibrary:lib}},bridge:{store:{read:()=>({})},session:{runtime:{
        async readSpatialSubject(){return structuredClone(stored);},
        async saveSpatialSubject(draft,orig){
          check(stored ? JSON.stringify(orig)===JSON.stringify(stored) : !orig,'原草稿');
          stored={...draft,id:'child'};lib.categories.child={...stored,spatialKind:stored.kind};writes++;
          return {id:'child'};
        },
      }}},async refresh(){},async locateMaterialNode(){},notify(){}});
      const find=selector=>document.querySelector('[data-spatial-editor] '+selector);
      const dialog=()=>document.querySelector('dialog[data-spatial-editor]');
      async function ready(){for(let i=0;i<8&&!dialog();i++) await Promise.resolve();check(dialog()?.open,'对话框打开');}
      let pending=editor.add({layer:'IN',categoryId:'bakery'});
      await ready();
      check(find('[name=parentId]').value==='bakery','所在父夹');
      check(!/气候|预热|会期|适用地域/.test(dialog().innerText),'右区专属');
      const fill=(selector,value)=>{const field=find(selector);field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));};
      fill('[name=name]','晨间面包小铺');
      fill('[name=expansionTag]','清晨可以吃到刚出炉的欧包和蛋糕、也有街角常客一起聊天');
      check(find('[name=expansionTag]').maxLength===-1,'不限制长签');
      const kind=find('[name=kind]');kind.value='folder';kind.dispatchEvent(new Event('change'));
      check(find('[data-base-label]').textContent==='泛类兜底正文','空文件夹有独立含义');
      find('[data-spatial-save]').click();await pending;
      check(writes===1&&!stored.body&&!stored.slices.length&&stored.kind==='folder','允许保存空分类');
      pending=editor.editSpatialCategory('child');await ready();
      fill('[name=body]','作者写下的常设稿。');
      find('[data-slice-add]').click();fill('[data-slice-title]','深夜');fill('[data-slice-body]','深夜稿。');
      fill('[name=startTime]','22:00');fill('[name=endTime]','02:00');find('[name=weekdays][value="6"]').click();
      find('[data-slice-add]').click();dialog().querySelectorAll('[data-slice-remove]')[1].click();
      check(writes===1,'保存前无分步写入');
      find('[data-spatial-save]').click();await pending;
      check(writes===2&&stored.body==='作者写下的常设稿。'&&stored.slices.length===1,'基底和切片合并保存');
      check(stored.slices[0].conditions.endTime==='02:00'&&stored.slices[0].conditions.weekdays[0]===6,'跨夜与星期');
      pending=editor.editSpatialCategory('child');await ready();
      check(find('[name=expansionTag]').value.endsWith('一起聊天'),'长签回显完整');
      find('[data-slice-row]').open=true;find('[data-slice-remove]').click();fill('[name=name]','未保存的新名');
      find('[data-spatial-cancel]').click();await pending;
      check(writes===2&&stored.name==='晨间面包小铺'&&stored.slices[0].body==='深夜稿。','取消整份草稿');
      const originalBody='\r\n手写稿\r\n包含空行\r\n';
      stored.body=originalBody;stored.slices[0].body=originalBody;
      pending=editor.editSpatialCategory('child');await ready();
      fill('[name=expansionTag]','新归纳签');find('[data-spatial-save]').click();await pending;
      check(stored.body===originalBody&&stored.slices[0].body===originalBody,'只编辑归纳签时保留原稿首行及换行符');
    });
  assert.deepEqual(result,['ok','ok','ok']);
});
