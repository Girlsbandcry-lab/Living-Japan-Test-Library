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

test('名录只用已有地点类型和一句话，省略重复内容，不用推测据点补位置',()=>{
  const characters=[
    {name:'琴音',placeEntity:{...place,displayType:'练习室',shortIntro:'午后开放。周末预约。'},status:'正在排练'},
    {name:'千代',placeEntity:{...place,type:'剧场',summary:'舞台'},status:'收拾道具'},
    {name:'晴',isUnknown:true,shortLabel:'旧家'},
  ];
  const [first,second,unknown]=buildMapCastRows({characters});
  assert.equal(first.placeType,'练习室');assert.equal(first.intro,'午后开放。');
  assert.equal(second.placeType,'剧场');assert.equal(second.intro,'收拾道具');
  assert.equal(unknown.placeLabel,'位置待确认');assert.equal(unknown.placeType,'');assert.equal(unknown.intro,'');
});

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

test('名单切人同步地点卡与指派目标；迟到的旧选择和多人鸟瞰保持当前地点',systemBrowser,async t=>{
  const imports=`import {mountMap} from '/ui/map.js';
    import {createBoardCatalog} from '/src/board-catalog.js';
    import {createUserStore} from '/src/storage.js';`;
  const result=await runLayoutCheck(t,['desktop'],imports,async()=>{
    const check=(condition,message)=>{if(!condition)throw Error(message);};
    const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
    const mapId='roster/sheet';
    const places=['东京站','松本城','京都站'].map((name,i)=>({id:'P000'+i,name,type:'地点',coordinates:{mapId,mapX:.2+i*.3,mapY:.5}}));
    const board={id:'roster',mapId:'roster',name:'测试板块',groups:[],places,maps:[{id:mapId,name:'全图',
      image:'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"></svg>'),geoReference:{width:800,height:600}}]};
    const store=createUserStore({transport:{filename:'roster.json',read:async()=>null,write:async()=>({})},boardId:board.id,mapId:board.id});
    await store.load();
    const engine={data:{places:[]},normalizeSettings:v=>v||{}}, catalog=createBoardCatalog(board,engine);
    await catalog.prepare(store.read());
    const characters=places.map((p,i)=>({id:String(i),name:'演员'+i,placeEntity:catalog.get(p.id)}));
    const snap={chatId:'A',characters}, assignments=[], selections=[];
    const state={page:'map',regionCode:mapId,selected:characters[0].placeEntity};
    const ui={layout:'desktop',esc:String,state,engine,reader:{close:async()=>true},placeEditor:{render(){}},notify(){},
      bridge:{board,store,catalog,baseUrl:location.origin+'/',fetcher:fetch,context:{chatId:'A'},
        session:{engine,ensureSummaries:async()=>false},placeReadingIndex:{hasIndependentContent:()=>false,stats:()=>({chars:0,indepCount:0,genCount:0,hasProse:false})},
        castTracker:{getState:()=>snap,bindCharacterPlace:(id,{placeEntity})=>assignments.push([id,placeEntity.id])}},
      async selectEntity(entity,options,ticket){
        selections.push({id:entity.id,locate:options.locate});
        state.selected=entity;state.selectedId=entity.id;await map.select(entity,{...options,focusTicket:ticket});
      }};
    document.querySelectorAll('[data-page-root]').forEach(n=>{n.hidden=n.dataset.pageRoot!=='map';n.classList.toggle('active',!n.hidden);});
    const map=mountMap(ui);
    try{
      await map.render();
      document.querySelector('.lj-map-cast-toggle').click();
      const drawer=document.querySelector('.lj-map-cast-drawer');
      const action=(index,name)=>drawer.querySelector('[data-roster-id="'+index+'"] [data-roster-act="'+name+'"]');
      const at=index=>document.querySelector('.side7 [data-map-title]').textContent===places[index].name &&
        drawer.querySelector('[data-roster-focus]').textContent==='当前焦点：'+places[index].name && action(index,'assign').disabled;
      check(at(0),'初始地点应为东京');
      action(1,'focus').click();await tick();
      check(at(1)&&!action(0,'assign').disabled,'从东京点击松本，应同步更换地点卡、名录焦点与同地标记');
      action(1,'assign').click();action(0,'assign').click();await tick();
      check(JSON.stringify(assignments)===JSON.stringify([['0',places[1].id]]),'松本角色不能被移回东京，东京角色可移到松本');
      let release;
      ui.reader.close=()=>new Promise(resolve=>{release=resolve;});
      action(0,'focus').click();await tick();
      check(typeof release==='function','第一笔选择必须真的处于等待中');
      ui.reader.close=async()=>true;action(2,'focus').click();await tick();release(true);await tick();
      check(at(2)&&drawer.querySelector('[data-current]').dataset.rosterId==='2','旧东京请求返回后仍须选中京都');
      document.querySelector('.lj-map-cast-overview').click();await tick();
      check(at(2)&&JSON.stringify(selections)===JSON.stringify([1,2].map(i=>({id:places[i].id,locate:false}))),
        '单人各选择一次地点，由名录负责飞镜；多人鸟瞰保留京都地点卡');
    }finally{map.destroy();}
  });
  assert.deepEqual(result,['ok']);
});

test('手机大图地点卡变高：两行缩为一行时保留正在看的角色、末尾或列表中段',systemBrowser,async t=>{
  const imports="import {createMapCastRosterLayout} from './map-cast-roster-layout.js';";
  const result=await runLayoutCheck(t,['mobile'],imports,async()=>{
    const check=(x,message)=>{if(!x)throw Error(message);};
    document.body.dataset.layout='mobile';
    frameElement.width=390;frameElement.height=700;
    const surface=document.createElement('section');
    surface.style.cssText='position:fixed;inset:0 auto auto 0;width:390px;height:600px';
    surface.innerHTML='<div style="position:absolute;right:0;top:60px;width:36px"><button>名录</button></div>'+
      '<section class="lj-map-cast-drawer"><header>角色名录</header><div class="lj-map-cast-roster"><div class="lj-cast-roster-list"><ul class="lj-roster-list"></ul></div></div><footer style="height:38px"></footer></section>'+
      '<aside id="placeDock" style="position:absolute!important;inset:auto 0 0!important;width:100%;max-height:none!important"></aside>';
    document.body.replaceChildren(surface);
    const drawer=surface.querySelector('.lj-map-cast-drawer'), list=drawer.querySelector('.lj-cast-roster-list');
    const rows=Array.from({length:20},(_,i)=>{
      const li=document.createElement('li');li.textContent='测试角色'+i;
      li.style.cssText='height:64px;box-sizing:border-box';list.firstElementChild.append(li);return li;
    });
    const layout=createMapCastRosterLayout(drawer,()=>true),button=surface.querySelector('button');
    function size(height){surface.querySelector('#placeDock').style.setProperty('height',height+'px','important');layout.place(button);}
    function fullyVisible(row){const r=row.getBoundingClientRect(),v=list.getBoundingClientRect();return r.top>=v.top-1 && r.bottom<=v.bottom+1;}
    size(160);check(list.clientHeight===128,'需要恰好两行，实际 '+list.clientHeight);
    const modes=document.createElement('aside');
    modes.className='level';modes.style.cssText='position:absolute;right:0;top:0;width:64px;height:135px';
    surface.append(modes);size(160);
    check(list.clientHeight===128 && drawer.getBoundingClientRect().top>=modes.getBoundingClientRect().bottom,
      '右上档位应保持可点，地图下半部仍有空间显示两行');
    list.scrollTop=list.scrollHeight;size(280);
    check(list.clientHeight>=128 && fullyVisible(rows[19]),'普通详情仍可容纳两人时应保住两行');
    size(440);
    check(list.clientHeight===64&&fullyVisible(rows[19]),'贴底收窄后须显示末行，实测 '+[list.scrollTop,list.clientHeight,list.scrollHeight]);
    size(160);rows[18].dataset.current='true';size(440);
    check(fullyVisible(rows[18]),'即使已经到底，也优先保留用户刚选中的倒数第二行');
    delete rows[18].dataset.current;
    size(160);list.scrollTop=8*64;rows[9].dataset.current='true';
    check(fullyVisible(rows[8])&&fullyVisible(rows[9]),'选的是中段两行里的下一行');
    size(440);
    check(fullyVisible(rows[9])&&list.scrollTop===9*64,'只滚动所需的一行，保持当前角色完整可见');
    size(160);list.scrollTop=3*64+7;size(440);
    check(list.scrollTop===3*64+7,'当前角色原来在屏外，不应把读到一半的名单拉走');
  });
  assert.deepEqual(result,['ok']);
});

test('三种窗口昼夜点选、修改图钉和头像、照片中心裁为64方图、切故事、收起常驻据点',systemBrowser,async t=>{
  const imports="import {createMapCastRoster} from './map-cast-roster.js'; const ok=(v,m)=>{if(!v)throw Error(m)};";
  assert.deepEqual(await runLayoutCheck(t,['desktop','portrait','mobile'],imports,async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    document.body.dataset.layout=layout;frameElement.height=640;
    const link=document.createElement('link');link.rel='stylesheet';link.href='/ui/map-cast-roster.css';document.head.append(link);
    await new Promise((resolve,reject)=>{link.onload=resolve;link.onerror=reject});
    const root=document.createElement('section');root.style.cssText='height:350px;width:'+(layout==='desktop'?'290px':'220px');
    const shell=document.createElement('div'), drawer=document.createElement('aside');
    if(layout==='desktop')shell.className='work7';
    drawer.className='lj-map-cast-drawer';drawer.dataset.rosterLayout=layout;
    drawer.append(root);shell.append(drawer);document.body.replaceChildren(shell);
    const path=document.createElement('div');path.className='lj-map-breadcrumb';path.textContent='东京站';
    shell.prepend(path);
    for(const page of ['map','fullmap']) {
      shell.dataset.pageRoot=page;
      ok((getComputedStyle(path).display==='none')===(layout==='mobile'),'打开名录时的地图路径 '+layout+page);
      drawer.hidden=true;ok(getComputedStyle(path).display!=='none','收起后恢复当前地图路径');
      path.hidden=true;drawer.hidden=false;drawer.hidden=true;ok(path.hidden,'地图原本隐藏的路径继续隐藏');
      path.hidden=false;drawer.hidden=false;
    }
    const values=new Map(), storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
    const context={characterId:0,characters:[{name:'主角',avatar:'a.png'}],chatId:'A',accountStorage:storage};
    const snap={chatId:'A',anchoredCharacters:[{name:'主角',home:{path:'东京·旧居',entityId:'fixed'}}],
      characters:Array.from({length:18},(_,i)=>({id:String(i),name:i?'第'+i+'名角色':'主角',status:'排练进行中',placeEntity:{id:'p'+i,name:'很长的排练活动地点名称',type:'大型复合楼宇内的排练活动与器材储存设施',coordinates:[139,35]}}))};
    const events=[];
    const api=createMapCastRoster({root,bridge:{context},onFocus:r=>events.push('focus'+r.id),onEndpoint:(kind,r)=>events.push(kind+r.id),
      onJump:p=>events.push('jump'+p.entityId),onOverview:()=>events.push('overview'),onChange:rows=>events.push('change'+rows[0].visible)});
    const query=s=>root.querySelector(s);
    const act=k=>query('[data-roster-act="'+k+'"]').click();
    const source=value=>{const sel=query('[data-roster-option=source]');sel.value=value;sel.dispatchEvent(new Event('change',{bubbles:true}));};
    try {
      api.update(snap);
      ok(query('[data-roster-body]')&&!query('[data-roster-act=fold]'),'名录由地图按钮控制');
      if(layout==='mobile') {
        const area=query('[data-roster-body]'), all=[...query('ul').children];
        const rowHeight=all[5].offsetHeight;
        area.style.flex='none';area.style.height=(rowHeight*2)+'px';
        const complete=()=>all.filter(li=>{
          const r=li.getBoundingClientRect(),v=area.getBoundingClientRect();
          return r.top>=v.top-1 && r.bottom<=v.bottom+1;
        }).length;
        area.scrollTop=5*rowHeight+17;
        ok(complete()===1,'测试应从只露一整行开始');
        for(const kind of ['origin','destination']) {
          all[6].querySelector('[data-roster-act="'+kind+'"]').click();
          await new Promise(done=>requestAnimationFrame(done));
          ok(complete()>=2,'手机点起终后邻近两整行可读 '+kind);
          area.scrollTop=5*rowHeight+17;
          await new Promise(done=>setTimeout(done,30));
          ok(complete()===1,'自行滚动未触发吸附');
        }
        area.style.flex='';area.style.height='';area.scrollTop=0;
        await Promise.all(drawer.getAnimations().map(animation=>animation.finished));
      }
      for (const theme of ['day','night']) {
        document.body.dataset.theme=theme;
        ok(root.scrollWidth<=root.clientWidth+1,'横溢 '+layout+theme);
        const face=query('.lj-roster-face'), avatar=getComputedStyle(face), faceBox=face.getBoundingClientRect();
        ok(avatar.backgroundColor!=='rgba(0, 0, 0, 0)'&&avatar.borderTopWidth==='1px'&&avatar.borderRadius==='50%'&&faceBox.width===faceBox.height,'首字头像圆底 '+layout+theme);
        const type=query('.lj-roster-type'), place=query('.lj-roster-place'), intro=query('.lj-roster-intro');
        ok(!type.classList.contains('lj-place-chip')&&type.scrollWidth>type.clientWidth&&type.clientHeight<22&&place.clientWidth>=40,'过长类型单行并为地点留宽 '+layout+theme);
        ok((intro.offsetHeight===0)===(layout==='mobile'),'一句话仅在有空间的电脑布局出现 '+layout+theme);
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
      const origin=first.querySelector('[data-roster-act=origin]'), top=first.querySelector('.lj-roster-identity');
      ok(origin.textContent==='起'&&origin.getAttribute('aria-pressed')==='true'&&first.querySelector('.lj-roster-here').disabled,'起点简写、高亮且同地指派安静');
      ok(top.contains(origin)&&top.contains(first.querySelector('[data-roster-act=destination]'))&&top.contains(first.querySelector('.lj-roster-quick-focus')),'头像、姓名、起终和定位同排');
      ok(!first.querySelector('[data-roster-act=go]')&&!first.textContent.includes('⋯'),'行内无需重复出发按钮及头像菜单按钮');
      ok(first.querySelector('.lj-roster-location').contains(first.querySelector('.lj-roster-place'))&&first.querySelector('.lj-roster-intro').textContent==='排练进行中','第二行为真实地点，第三行为已知的一句话');
      first.querySelector('.lj-roster-quick-focus').click();ok(events.at(-1)==='focus0'&&first.querySelector('.lj-roster-quick-focus').getAttribute('aria-label').includes('定位'),'独立快速定位同步选中角色');
      ok(nextButton.hasAttribute('data-guide')&&nextButton===another.querySelector('[data-roster-act=destination]'),'终点引导保留原按钮');
      api.setContext(null,{});ok(nextButton===another.querySelector('[data-roster-act=destination]')&&first===query('[data-roster-id="0"]')&&scroll.scrollTop===120,'清空后原行、控件与滚动位置保留');
      ok(!query('[data-roster-act=visible]'),'单人图钉收在头像设置里');
      const focusEvents=events.filter(e=>e==='focus0').length;act('avatar');
      ok(events.filter(e=>e==='focus0').length===focusEvents,'编辑头像不触发快速定位');
      act('visible');ok(!api.getRows()[0].visible && query('[data-roster-act=visible]').getAttribute('aria-pressed')==='false','图钉关闭仍保留名录');
      act('avatar');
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
      const ch=snap.characters[0],sameName={...ch.placeEntity,id:'另一个同名地点'};
      api.setContext(sameName,{});ok(!query('[data-roster-act=assign]').disabled,'同名地点不能当作在此');
      const target=query('[data-roster-id="0"]');
      api.update({...snap,chatId:'B',characters:[{...ch,placeEntity:sameName}]},{mapId:'side'});
      ok(query('[data-roster-id="0"]')===target&&query('[data-roster-act=assign]').disabled,'同名同类型的地点改派按实体编号刷新在此');
    }finally{api.destroy();}
  },{'/unused-fixture':{}}),['ok','ok','ok']);
});
