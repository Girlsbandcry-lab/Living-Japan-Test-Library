import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMapCastRows} from '../ui/map-cast-roster.js';
import {castAvatarScope,createCastAvatarPreferences} from '../src/map-cast-avatar.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

function account(){
  const values=new Map();
  return {getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
}
const cards=[{name:'柚子',avatar:'yuzu.png'},{name:'其他卡',avatar:'other.png'},{name:'故事舞台',avatar:'stage.png'}];
const ctx={characterId:0,characters:cards,getThumbnailUrl:(type,file)=>type+'/'+file};
const place={id:'P1',name:'舞台',coordinates:[139.7,35.6]};
const snapshot={characters:[{id:'yuzu',name:'柚子',placeEntity:place,status:'正收拾琴盒'},{id:'npc',name:'其他卡',isUnknown:true}],
  anchoredCharacters:[{name:'柚子',aliases:['小柚'],home:{path:'东京·家',entityId:'HOME'}}]};

test('头像只取当前卡/群成员及明确玩家人格；头像与显隐按账号、角色、故事、板块及显式作品隔离',()=>{
  const userStore=account(), otherStore=account();
  const context={...ctx,accountStorage:userStore};
  const rows=(c,workKey='',mapId='japan')=>buildMapCastRows(snapshot,{context:c,workKey,mapId});
  const [a,b]=rows(context);
  assert.equal(a.nickname,'小柚');assert.equal(a.avatarUrl,'avatar/yuzu.png');
  assert.equal(b.avatarUrl,'');assert.equal(b.entity,null);assert.equal(a.activity,'正收拾琴盒');
  const pref=createCastAvatarPreferences(context,castAvatarScope(context,'japan',''));
  pref.change(a.characterKey,{visible:false,source:'upload',upload:'data:image/png;base64,AQ=='});
  assert.equal(rows(context)[0].visible,false);assert.equal(rows(context)[0].avatarSource,'upload');
  assert.ok(rows(context)[1].visible);
  for(const r of [rows({...context,characterId:2}),rows({...context,accountStorage:otherStore}),rows(context,'a/work'),rows(context,'','board')])
    assert.equal(r[0].visible,true);
  const group={...context,groupId:'g',groups:[{id:'g',members:['yuzu.png','other.png'],disabled_members:['other.png']}]};
  assert.equal(rows(group)[0].avatarUrl,'avatar/yuzu.png');assert.equal(rows(group)[1].avatarUrl,'');
  const user={...context,chatMetadata:{persona:'my.png'}};
  const anchoredCharacters=[{name:'柚子',isPlayerPersona:true}];
  assert.equal(buildMapCastRows({...snapshot,anchoredCharacters},{context:user})[0].avatarUrl,'persona/my.png');
  pref.change(a.characterKey,{visible:true,source:'pin'});assert.equal(rows(context)[0].avatarUrl,'');
  pref.change(a.characterKey,{source:'upload'});assert.equal(rows(context)[0].avatarUrl,'data:image/png;base64,AQ==');
  pref.change(a.characterKey,{upload:''});assert.equal(rows(context)[0].avatarUrl,'avatar/yuzu.png');
});

test('住处推测和失踪记录无当前坐标，确有在场/手动绑定可定位，画布上下文谓词决定具体按钮',()=>{
  const rows=buildMapCastRows({sourceKind:'local_fallback',mainPlace:place,anchoredCharacters:snapshot.anchoredCharacters,
    characters:[{id:'y',name:'柚子',rawPath:'东京·家',placeEntity:place},{id:'n',name:'小余',isPresent:true},
      {id:'m',name:'柚子',rawPath:'东京·家',placeEntity:place,isManuallyBound:true}]},{context:ctx,canDestination:()=>false});
  assert.deepEqual(rows.map(r=>r.canFocus),[false,true,true]);assert.deepEqual(rows.map(r=>r.canDestination),[false,false,false]);
  assert.equal(rows[0].placeLabel,'位置待确认');assert.equal(rows[0].anchors[0].entityId,'HOME');
  assert.equal(buildMapCastRows(snapshot,{context:ctx,canFocus:()=>false})[0].canFocus,false);
});

test('三种窗口昼夜点选、修改图钉和头像、照片中心裁为64方图、切故事、收起常驻据点',systemBrowser,async t=>{
  const imports="import {createMapCastRoster} from './map-cast-roster.js'; const ok=(v,m)=>{if(!v)throw Error(m)};";
  assert.deepEqual(await runLayoutCheck(t,['desktop','portrait','mobile'],imports,async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    document.body.dataset.layout=layout;frameElement.height=640;
    const link=document.createElement('link');link.rel='stylesheet';link.href='/ui/map-cast-roster.css';document.head.append(link);
    await new Promise((resolve,reject)=>{link.onload=resolve;link.onerror=reject});
    const root=document.createElement('section');root.style.cssText='height:350px;width:'+(layout==='desktop'?'290px':'220px');
    document.body.replaceChildren(root);
    const values=new Map(), storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
    const context={characterId:0,characters:[{name:'主角',avatar:'a.png'}],chatId:'A',accountStorage:storage};
    const snap={chatId:'A',anchoredCharacters:[{name:'主角',home:{path:'东京·旧居',entityId:'fixed'}}],
      characters:Array.from({length:18},(_,i)=>({id:String(i),name:i?'第'+i+'名角色':'主角',status:'排练进行中',placeEntity:{id:'p'+i,name:'很长的排练活动地点名称',coordinates:[139,35]}}))};
    const events=[];
    const api=createMapCastRoster({root,bridge:{context},onFocus:r=>events.push('focus'+r.id),onEndpoint:(kind,r)=>events.push(kind+r.id),
      onJump:p=>events.push('jump'+p.entityId),onOverview:()=>events.push('overview'),onChange:rows=>events.push('change'+rows[0].visible)});
    const query=s=>root.querySelector(s);
    const act=k=>query('[data-roster-act="'+k+'"]').click();
    const source=value=>{const sel=query('[data-roster-option=source]');sel.value=value;sel.dispatchEvent(new Event('change',{bubbles:true}));};
    try {
      api.update(snap);
      ok(query('[data-roster-body]')&&!query('[data-roster-act=fold]'),'名录由地图按钮控制');
      for (const theme of ['day','night']) {
        document.body.dataset.theme=theme;
        ok(root.scrollWidth<=root.clientWidth+1,'横溢 '+layout+theme);
        api.select('17',{reveal:true});
        const selected=query('[data-current]'),list=query('.lj-cast-roster-list');
        ok(selected.dataset.rosterId==='17'&&list.scrollTop>0,'长名录能定焦末行 '+layout+theme);
        ok(selected.getBoundingClientRect().bottom<=list.getBoundingClientRect().bottom+1,'末行遮盖');
        const scroll=list.scrollTop;
        root.hidden=true;root.hidden=false;
        ok(list.scrollTop===scroll&&selected.dataset.current==='true','重开名录保留滚动和选角');
        api.select('0',{reveal:true});act('focus');act('origin');act('destination');
      }
      ok(events.includes('focus0')&&events.includes('origin0')&&events.includes('destination0'),'点击角色定焦并独立设起终点');
      const first=query('[data-roster-id="0"]'), another=query('[data-roster-id="1"]');
      const nextButton=another.querySelector('[data-roster-act=destination]'), scroll=query('.lj-cast-roster-list');
      scroll.scrollTop=120;
      api.setContext(snap.characters[0].placeEntity,{origin:snap.characters[0].placeEntity,originActor:{id:'0'}});
      ok(first.querySelector('[data-roster-act=origin]').textContent==='✓ 起点'&&first.querySelector('.lj-roster-here').disabled,'现有起点勾选且同地指派安静');
      ok(nextButton.hasAttribute('data-guide')&&nextButton===another.querySelector('[data-roster-act=destination]'),'终点引导保留原按钮');
      api.setContext(null,{});ok(nextButton===another.querySelector('[data-roster-act=destination]')&&first===query('[data-roster-id="0"]')&&scroll.scrollTop===120,'清空后原行、控件与滚动位置保留');
      act('visible');ok(!api.getRows()[0].visible && query('[data-roster-act=visible]').getAttribute('aria-pressed')==='false','图钉关闭仍保留名录');
      api.toggleAll();ok(api.getRows().every(r=>r.visible),'部分时总控恢复全显');
      api.toggleAll();ok(api.getRows().every(r=>!r.visible),'再次总控隐藏全员');
      api.update({...snap,characters:[snap.characters[0]]});
      ok(api.getRows()[0].canFocus,'所有人物均隐钉，仍可鸟瞰被追踪者');
      api.update(snap);
      act('avatar');source('pin');ok(api.getRows()[0].avatarSource==='pin','纯图钉');
      const img=document.createElement('canvas');img.width=128;img.height=64;
      const draw=img.getContext('2d');draw.fillStyle='red';draw.fillRect(0,0,128,64);draw.fillStyle='lime';draw.fillRect(32,0,64,64);
      const picture=await new Promise(r=>img.toBlob(r,'image/png'));
      function putFile(){
        const input=query('[data-roster-file]');const transfer=new DataTransfer();
        transfer.items.add(new File([picture],'test.png',{type:'image/png'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
      }
      putFile();
      for(let i=0;i<100&&!api.getRows()[0].hasUpload;i++) await new Promise(r=>setTimeout(r,10));
      const saved=api.getRows()[0].avatarUrl;
      const photo=new Image();photo.src=saved;await photo.decode();
      ok(photo.naturalWidth===64&&photo.naturalHeight===64,'实际头像像素');
      const probe=document.createElement('canvas').getContext('2d');probe.drawImage(photo,0,0);ok(probe.getImageData(0,32,1,1).data[1]===255,'中心正方形裁切');
      source('pin');source('upload');ok(api.getRows()[0].avatarUrl===saved,'切回已存头像');
      ok(query('[data-roster-act=upload]').textContent==='替换头像','同一入口替换图片');
      putFile();for(let i=0;i<15;i++)await new Promise(r=>setTimeout(r,5));
      ok(api.getRows()[0].hasUpload,'替换后仍可用');
      act('clear');ok(!api.getRows()[0].hasUpload,'清除');
      putFile();context.chatId='B';api.update({...snap,chatId:'B'},{workKey:'B'});await new Promise(r=>setTimeout(r,20));
      ok(api.getRows()[0].visible&&!api.getRows()[0].hasUpload,'迟到上传不能写到B');
      query('.lj-roster-anchors summary').click();query('[data-roster-anchor]').click();ok(events.includes('jumpfixed'),'常驻点仍可跳');
      api.update({...snap,chatId:'B'},{mapId:'side',canFocus:()=>false,canDestination:()=>false});
      ok(query('[data-roster-act=destination]').disabled&&query('[data-roster-act=origin]').disabled&&query('[data-roster-act=focus]').disabled,'无有效端点时禁用');
      api.update({...snap,chatId:'B'},{mapId:'side',canDestination:entity=>Boolean(entity)});
      ok(!query('[data-roster-act=destination]').disabled,'有真实地点的独立板块也可以出发');
    }finally{api.destroy();}
  },{'/unused-fixture':{}}),['ok','ok','ok']);
});
