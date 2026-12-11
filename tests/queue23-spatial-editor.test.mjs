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

test('室内与户外改用主体取用设置，标题和独立词可恢复，保留归纳签、条件与切片',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,['desktop','portrait','mobile'],
    "import {createMaterialEditor} from './material-editor.js';",async()=>{
      const check=(yes,message)=>{if(!yes) throw Error(message);};
      for (const layer of ['IN','EX']) {
        const subject={id:'subject',layer,kind:'leaf',name:'夜市',expansionTag:'有好吃的',headingMode:'category',
          displayTitle:'',activationKeywords:['夜场'],body:'基底',slices:[
            {id:'chosen',title:'周末傍晚',conditions:{weekdays:[6,0]},body:'黄昏'},
            {id:'sibling',title:'凌晨',conditions:{},body:'凌晨'},
          ]};
        const lib={categories:{subject},fragments:{},regions:{}};
        let stored=structuredClone(subject);
        const runtime={readSpatialSubject:async()=>stored,saveSpatialSubject:async draft=>(stored=draft)};
        const editor=createMaterialEditor({engine:{data:{materialLibrary:lib}},bridge:{store:{read:()=>({})},session:{runtime}},async refresh(){}});
        const host=document.createElement('div');document.body.append(host);
        const node={layer,categoryId:'subject'};
        await editor.open(host,node);
        const fields=host.querySelector('form').elements;
        check(fields.headingMode.value==='category' && fields.activationKeywords.value==='夜场','主体默认取用方式');
        fields.headingMode.value='formal';fields.displayTitle.value='黄昏夜市';fields.activationKeywords.value='黄昏\n灯棚\n灯棚';
        check(await editor.save(),'未保存');
        check(stored.displayTitle==='黄昏夜市' && stored.activationKeywords.join('、')==='黄昏、灯棚','标题和独立词未保存');
        check(stored.slices.every(s=>!s.headingMode && !s.displayTitle),'主体标题不应写进切片');
        await editor.open(host,node,{canRestore:true,onRestore:async()=>{stored=structuredClone(subject);return true;}});
        const next=host.querySelector('form').elements;
        check(next.headingMode.value==='formal' && next.displayTitle.value==='黄昏夜市' && next.activationKeywords.value==='黄昏\n灯棚','未回显');
        check(stored.expansionTag==='有好吃的' && stored.slices[0].conditions.weekdays.join(',')==='6,0' && stored.slices[1].body==='凌晨','未编辑字段应保留');
        host.querySelector('[data-restore-all]').click();await Promise.resolve();
        check(stored.headingMode==='category' && stored.activationKeywords[0]==='夜场','恢复取用设置');
        host.remove();
      }
    });
  assert.deepEqual(result,['ok','ok','ok']);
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
      const host=document.createElement('div');document.body.append(host);
      const find=selector=>host.querySelector(selector);
      const reopen=()=>editor.open(host,{layer:'IN',categoryId:'child'});
      await editor.open(host,{layer:'IN',categoryId:'bakery'},{creating:true});
      check(editor.isOpen() && find('form[data-material-editor]') && !document.querySelector('dialog[open]'),'原位编辑');
      check(find('[name=parentId]').value==='bakery','所在父夹');
      check(!/气候|预热|会期|适用地域/.test(host.innerText),'右区专属');
      const fill=(selector,value)=>{const field=find(selector);field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));};
      fill('[name=name]','晨间面包小铺');
      fill('[name=expansionTag]','清晨可以吃到刚出炉的欧包和蛋糕、也有街角常客一起聊天');
      check(find('[name=expansionTag]').maxLength===-1,'不限制长签');
      const kind=find('[name=kind]');kind.value='folder';kind.dispatchEvent(new Event('change'));
      check(find('[data-base-label]').textContent==='泛类兜底正文','空文件夹有独立含义');
      check(await editor.save(),'保存失败');
      check(writes===1&&!stored.body&&!stored.slices.length&&stored.kind==='folder','允许保存空分类');
      await reopen();
      fill('[name=body]','作者写下的常设稿。');
      find('[data-slice-add]').click();fill('[data-slice-title]','深夜');fill('[data-slice-body]','深夜稿。');
      fill('[name=startTime]','22:00');fill('[name=endTime]','02:00');find('[name=weekdays][value="6"]').click();
      find('[data-slice-add]').click();host.querySelectorAll('[data-slice-remove]')[1].click();
      check(writes===1,'保存前无分步写入');
      check(await editor.save(),'保存失败');
      check(writes===2&&stored.body==='作者写下的常设稿。'&&stored.slices.length===1,'基底和切片合并保存');
      check(stored.slices[0].conditions.endTime==='02:00'&&stored.slices[0].conditions.weekdays[0]===6,'跨夜与星期');
      await reopen();
      check(find('[name=expansionTag]').value.endsWith('一起聊天'),'长签回显完整');
      find('[data-slice-row]').open=true;find('[data-slice-remove]').click();fill('[name=name]','未保存的新名');
      find('[data-me-discard]').click();check(!editor.isOpen(),'已放弃修改');
      check(writes===2&&stored.name==='晨间面包小铺'&&stored.slices[0].body==='深夜稿。','取消整份草稿');
      const originalBody='\r\n手写稿\r\n包含空行\r\n';
      stored.body=originalBody;stored.slices[0].body=originalBody;
      await reopen();
      fill('[name=expansionTag]','新归纳签');check(await editor.save(),'保存失败');
      check(stored.body===originalBody&&stored.slices[0].body===originalBody,'只编辑归纳签时保留原稿首行及换行符');
    });
  assert.deepEqual(result,['ok','ok','ok']);
});
