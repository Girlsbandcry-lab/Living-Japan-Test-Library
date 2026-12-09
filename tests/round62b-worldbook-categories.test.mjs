import assert from 'node:assert/strict';
import test from 'node:test';
import {aiQuickClassifyWorldbookEntries,cachedWorldbookCategories} from '../src/worldbook-categories.js';
import {worldbookPickerEntries} from '../src/cast-character-reader.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('1640 条目录与重号附书各有明确归属，漏号/重号/陌生号不进缓存，正文从未进入请求',async()=>{
  const data=Object.fromEntries(Array.from({length:1640},(_,uid)=>[uid,{uid,disable:uid<918,constant:uid%2===0,
    comment:uid===20?'小雪的放学后打工事件':'目录'+uid,key:['小雪'],content:'绝不可发送的正文',position:uid%2}]));
  const original=JSON.stringify(data);
  const entries=[...worldbookPickerEntries('小说本体',{entries:data}),...worldbookPickerEntries('附书',{entries:{20:{uid:20,comment:'另一条目',content:'电影原作全文'}}})];
  assert.equal(entries.filter(e=>e.light==='grey').length,918);
  const store=new Map(),storage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
  let calls=0;
  const send=async({messages,frameSources})=>{
    calls++;
    const text=messages[1].content;
    assert.deepEqual(frameSources,{directoryOnly:true});
    assert.match(text,/\[B1\] 小说本体/);assert.match(text,/\[B2\] 附书/);
    assert.match(text,/20\|小雪的放学后打工事件\|灰\|小雪/);
    assert.equal(text.split('\n').filter(line=>/^\d+\|/u.test(line)).length,1641);
    assert.doesNotMatch(text,/绝不可发送|电影原作全文/);
    return 'B1|日常打工事件|20\nB1|学院生活|0-19,21-1639\nB2|影视资料|20';
  };
  const tags=await aiQuickClassifyWorldbookEntries({entries,send,storage});
  assert.equal(calls,1);assert.equal(tags.size,1641);assert.equal(tags.get('附书::20'),'影视资料');
  assert.equal(tags.get('小说本体::20'),'日常打工事件');assert.equal(JSON.stringify(data),original);
  assert.equal(cachedWorldbookCategories(entries,{},storage).size,1641);
  for(const [reply,error] of [['B1|旧题材|0-1638\nB2|附书|20',/漏 1/],['B1|甲|0-1639\nB1|乙|43\nB2|附书|20',/重复 UID 43/],['B1|甲|0-1639,8000\nB2|附书|20',/未知 UID 8000/]]){
    await assert.rejects(aiQuickClassifyWorldbookEntries({entries,storage,forceRefresh:true,send:async()=>reply}),error);
    assert.deepEqual(cachedWorldbookCategories(entries,{},storage),tags);
  }
  assert.equal(cachedWorldbookCategories([{...entries[0],light:'blue'},...entries.slice(1)],{},storage),null);
});

test('共享选择器三端日夜灯态、全量正反选、清空及悬浮抽屉零位移',systemBrowser,async t=>{
  const layouts=['desktop','portrait','mobile'];
  const results=await runLayoutCheck(t,layouts,"import {mountWorldbookPicker} from '/ui/worldbook-picker.js';",async()=>{
    frameElement.height=700;
    const css=document.createElement('link');css.rel='stylesheet';css.href='/ui/worldbook-picker.css';document.head.append(css);
    await new Promise(resolve=>css.onload=resolve);
    const host=document.createElement('div');document.body.prepend(host);
    const check=(ok,msg)=>{if(!ok)throw Error(msg);};
    const entries=Array.from({length:200},(_,i)=>({bookName:'书',uid:i,entryKey:'书::'+i,title:'词'+i,keys:['触发'],light:['blue','green','grey'][i%3]}));
    const tags=new Map(entries.map((e,i)=>[e.entryKey,i<160?'学院人物':'深夜送货事件']));
    for(const theme of ['day','night']){
      document.body.dataset.theme=theme;
      const selected=new Set();
      mountWorldbookPicker(host,{entries,tags,state:{},getPurpose:e=>selected.has(e.entryKey)?'selected':'',
        setPurpose:(e,v)=>{if(v)selected.add(e.entryKey);else selected.delete(e.entryKey);},onClassify:()=>{}});
      const button=act=>host.querySelector('[data-wbp-act="'+act+'"]');
      check(host.querySelector('[data-wbp-filter="ai:学院人物"]').textContent.includes('(160)'),'分类计数');
      check(host.querySelector('summary').textContent.includes('160'),'分组头计数');
      const adjacent=host.querySelector('[data-wbp-list]');
      const rect=adjacent.getBoundingClientRect().toJSON();
      button('batch').click();check(host.querySelector('[popover]').matches(':popover-open'),'打开抽屉');
      check(JSON.stringify(rect)===JSON.stringify(adjacent.getBoundingClientRect().toJSON()),'列表移动');
      button('all').click();check(selected.size===200,'全选跨出第一页');
      host.querySelector('[data-wbp-filter="grey"]').click();button('batch').click();button('invert').click();check(selected.size===134,'灰灯反选');
      host.querySelector('[data-wbp-filter="grey"]').click();host.querySelector('[data-wbp-check]').click();check(selected.size===135,'手选灰灯');
      button('batch').click();button('clear').click();check(!selected.size,'全清');
      button('batch').click();button('blue').click();check(selected.size===67,'蓝灯快选');
      const manyTags=new Map(entries.map((e,i)=>[e.entryKey,'校园支线角色与事件'+(i%135)]));
      mountWorldbookPicker(host,{entries,tags:manyTags,state:{},getPurpose:()=>'',setPurpose:()=>{}});
      const filters=host.querySelector('[data-wbp-filters]'), last=filters.lastElementChild;
      const bounds=filters.getBoundingClientRect(), listTop=host.querySelector('[data-wbp-list]').getBoundingClientRect().top;
      check(filters.scrollHeight>filters.clientHeight && bounds.height<=92,'135类应限制在三行左右');
      last.focus();
      check(filters.scrollTop>0 && document.activeElement===last,'键盘聚焦末个分类会自动滚到可见位置');
      last.click();
      check(host.querySelector('[data-wbp-list]').getBoundingClientRect().top===listTop,'切换末个分类不能推走条目');

    }
  },{'/fixture/directory-check.json':{}});
  assert.deepEqual(results,layouts.map(()=>'ok'));
});
