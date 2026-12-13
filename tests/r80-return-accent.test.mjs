import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ask} from '../ui/dom.js';
import {hostDraftChoice, runExtensionUpdateAndReload} from '../src/extension-update-flow.js';

function dialogs() {
  class Element extends EventTarget {
    dataset = {};
    children = [];
    append(...nodes) { this.children.push(...nodes); }
    setAttribute() {}
    querySelectorAll() { return []; }
    showModal() {}
    close(answer) { this.returnValue = answer; this.dispatchEvent(new Event('close')); }
    remove() {}
  }
  return {body:new Element(), createElement:()=>new Element(), getElementById:()=>null};
}

test('取消或返回与继续编辑、关闭、恢复、保存并返回各用自己的按钮样式', async t => {
  const doc=dialogs();
  globalThis.document=doc;
  t.after(()=>{delete globalThis.document;});
  for (const [id,label,expected,primary=false] of [
    ['cancel','取消',true], ['cancel','返回重选',true], ['cancel','返回',true],
    ['discard','放弃修改',true], ['cancel','继续编辑',false], ['cancel','继续选择',false,true],
    ['cancel','关闭',false], ['restore','恢复内置',false], ['delete','删除',false],
    ['save','保存并返回',false,true], ['unstar','取消收藏',false],
  ]) {
    const result=ask({title:'示例',choices:[{id,label,primary}]});
    const dialog=doc.body.children.at(-1);
    const classes=dialog.innerHTML.match(/<button type="button" class="([^"]+)"/)[1].split(' ');
    assert.equal(classes.includes('lj-nav-back-accent'),expected,label);
    assert.equal(classes.includes('primary'),primary,label);
    dialog.dispatchEvent(new Event('cancel',{cancelable:true}));
    assert.equal(await result,'cancel');
  }
});

test('宿主取消更新仍仅结束本次询问，放弃草稿与继续编辑区分', async () => {
  const doc=dialogs(),win={matchMedia:()=>({matches:true})};
  const update=runExtensionUpdateAndReload({document:doc,window:win});
  await Promise.resolve();
  const dialog=doc.body.children.at(-1);
  const [cancel,apply]=dialog.children.at(-1).children;
  assert.equal(dialog.dataset.theme,'night');
  assert.equal(cancel.className,'lj-nav-back-accent');
  assert.notEqual(apply.className,cancel.className);
  cancel.dispatchEvent(new Event('click'));
  assert.equal(await update,false);
  const choice=hostDraftChoice(doc,win,{title:'离开',choices:[
    {id:'cancel',label:'继续编辑'}, {id:'discard',label:'放弃修改'}, {id:'save',label:'保存并返回'},
  ]});
  const [stay,discard,save]=doc.body.children.at(-1).children.at(-1).children;
  assert.equal(discard.className,'lj-nav-back-accent');
  assert.notEqual(stay.className,discard.className);
  assert.notEqual(save.className,discard.className);
  stay.dispatchEvent(new Event('click'));
  assert.equal(await choice,'cancel');
});

test('日夜退回字色在常态和悬停底色上均有足够对比度', async () => {
  const css=await readFile(new URL('../ui/clear-actions.css',import.meta.url),'utf8');
  const luminance=hex=>hex.match(/../g).reduce((sum,part,index)=>{
    const value=parseInt(part,16)/255;
    return sum+[.2126,.7152,.0722][index]*(value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
  },0);
  for (const theme of ['day','night']) {
    const block=css.split('[data-theme="'+theme+'"]')[1].split('}')[0];
    const colors=Object.fromEntries([...block.matchAll(/--lj-return-(\w+):\s*#([a-f0-9]{6})/gi)]
      .map(([,key,value])=>[key,luminance(value)]));
    for (const paper of [colors.fill,colors.hover]) {
      const ratio=(Math.max(colors.ink,paper)+.05)/(Math.min(colors.ink,paper)+.05);
      assert.ok(ratio>=4.5,theme+' '+ratio);
    }
  }
});
