import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('真实全国地点画布在增删移动 1～12 枚 DOM 图钉前后保留可见标记、文字坐标与像素',systemBrowser,async t=>{
  const imports = `import {createNationalMap} from '/src/national-map.js';
    import {createMapCastPins} from '/ui/map-cast-pins.js';`;
  const result=await runLayoutCheck(t,['desktop'],imports,async()=>{
    const check=(ok,msg)=>{if (!ok) throw new Error(msg);};
    const surface=document.createElement('div');
    surface.style.cssText='position:fixed;inset:0 auto auto 0;width:800px;height:500px';
    document.body.append(surface);
    const coords=(x,y)=>({x,y});
    const garden={id:'04EH3',name:'滨离宫恩赐庭园',kind:'facility',type:'公园',materialTypeId:'ex.parks-gardens.urban-forest-park.metro-forest-park',coordinates:coords(430,380),anchorRole:'landmark',regionCode:'13'};
    const station={id:'03YE5',name:'东京站',kind:'station',type:'车站',coordinates:coords(790,550),regionCode:'13',railLineCount:8};
    const catalog={loadRegion:async()=>({map:{bounds:[0,0,1200,900],capitalRailVersion:1,land:[],labels:[],railways:[]}}),
      projection:()=>({}),landOverview:async()=>[],viewport:async()=>({entities:[garden,station],anchors:[garden]})};
    const view={regionCode:'metro',mode:'detail',center:[600,450],scale:1};
    const map=createNationalMap(surface,{catalog});
    try {
      await map.setView(view);
      const canvas=surface.querySelector('canvas'), context=canvas.getContext('2d');
      let labels=[],clears=0;
      const write=context.fillText.bind(context), clear=context.clearRect.bind(context);
      context.fillText=(...args)=>{labels.push(args.slice(0,3));return write(...args);};
      context.clearRect=(...args)=>{clears++;return clear(...args);};
      const points=()=>[garden,station].map(place=>[place.id,map.projectEntity(place)]);
      const repaint=()=>{labels=[];map.paintLayout();return JSON.stringify(labels);};
      for (const theme of ['day','night']){
        map.setTheme(theme);await map.setView(view);
        const baseline=repaint(),pixel=canvas.toDataURL(),initialPoints=JSON.stringify(points()),before=clears;
        const printed=labels.map(label=>label[0]).join('');
        check(printed.includes(garden.name)&&printed.includes(station.name),'两处底图标注须真实可见 '+baseline);
        const pins=createMapCastPins({surface,project:entity=>map.projectEntity(entity),getCameraFrame:()=>map.getCameraFrame(),onSelect(){}});
        try {
          for(const count of [1,2,3,4,5,6,7,8,9,10,11,12,11,10,9,8,7,6,5,4,3,2,1,0]){
            const rows=Array.from({length:count},(_,i)=>({id:'r'+i,name:'演员'+i,placeLabel:station.name,entity:{...station,coordinates:coords(620+i*8,400+count)}}));
            pins.setPoints(rows);pins.syncCamera(map.getCameraFrame());
            check(surface.querySelectorAll('[data-cast-pin-id]').length===count,'增减角色数 '+count);
            check(clears===before && JSON.stringify(points())===initialPoints,'底图重绘或地点位移 '+count);
          }
          check(canvas.toDataURL()===pixel,'更新图钉污染实际画布像素');
          pins.setPoints([{id:'a',name:'同站角色',entity:station},{id:'b',name:'同址同伴',entity:station}]);
          check(repaint()===baseline && canvas.toDataURL()===pixel,'带钉重画时，地点标注与像素必须逐项相同');
        } finally {pins.destroy();}
      }
    } finally {map.destroy();surface.remove();}
  });
  assert.deepEqual(result,['ok']);
});

test('实际地图普通与全屏共用一份名录，三种布局日夜均可从图钉定位到抽屉',systemBrowser,async t=>{
  const imports=`import {mountMap} from '/ui/map.js';
    import {createBoardCatalog} from '/src/board-catalog.js';
    import {createUserStore} from '/src/storage.js';`;
  const result=await runLayoutCheck(t,['desktop','portrait','mobile'],imports,async()=>{
    const check=(ok,msg)=>{if(!ok) throw new Error(msg);};
    const layout=new URLSearchParams(location.search).get('layout');
    frameElement.width={desktop:1100,portrait:620,mobile:390}[layout];
    frameElement.height=layout==='desktop'?720:760;
    document.body.dataset.layout=layout;
    document.getElementById('ljLoading')?.remove();
    document.querySelectorAll('[data-page-root]').forEach(node=>{node.hidden=node.dataset.pageRoot!=='map';node.classList.toggle('active',!node.hidden);});
    const page=document.querySelector(layout==='desktop'?'#ljMapPage':'[data-page-root="map"]');
    if(page)page.hidden=false;
    const sheet='board/sheet';
    const place={id:'ABCDE',name:'风见广场',type:'广场',coordinates:{mapId:sheet,mapX:.5,mapY:.5}};
    const img='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"></svg>');
    const board={id:'board',mapId:'board',name:'测试板块',maps:[{id:sheet,name:'全图',image:img,geoReference:{width:800,height:600}}],groups:[],places:[place]};
    const store=createUserStore({transport:{filename:'map-cast-test.json',read:async()=>null,write:async()=>({})},boardId:board.id,mapId:board.id});
    await store.load();
    const catalog=createBoardCatalog(board,{data:{places:[]}});await catalog.prepare(store.read());
    let snapshot={characters:[],chatId:'A'};
    const ui={layout,esc:String,state:{page:'map',regionCode:sheet},engine:{data:{places:[]},normalizeSettings:v=>v||{}},
      notify(){},reader:{close:async()=>true},placeEditor:{render(){}},selectEntity:async()=>{},showPage:async()=>true,
      bridge:{board,store,catalog,castTracker:{getState:()=>snapshot},context:{chatId:'A'},baseUrl:location.origin+'/',fetcher:fetch,
        placeReadingIndex:{hasIndependentContent:()=>false},session:{engine:{data:{places:[]}},ensureSummaries:async()=>false}}};
    const map=mountMap(ui);
    try{
      await map.render();
      const buttons=[...document.querySelectorAll('.lj-map-cast-overview')];
      check(!document.querySelector('.lj-map-cast-drawer:not([hidden])')&&buttons.length&&buttons.every(b=>b.disabled),'空位置鸟瞰应置灰');
      snapshot={chatId:'A',characters:[{id:'r',name:'测试演员',isPresent:true,placeEntity:place,shortLabel:'广场',status:'排练'}]};
      map.renderCastPositions();
      for(const theme of ['day','night']){
        document.body.dataset.theme=theme;
        for(const full of [true,false]){
          await map.setFullMap(full);
          const toggle=[...document.querySelectorAll('.lj-map-cast-toggle')].find(n=>n.offsetWidth && n.offsetHeight);
          check(toggle.querySelector('span').textContent==='1','按钮在场人数');
          const card=document.querySelector('[data-map-title]'),search=document.querySelector('[data-map-query]');
          const coord=n=>JSON.stringify(n.getBoundingClientRect().toJSON());
          const before=[coord(card),coord(search)];
          if(toggle.getAttribute('aria-expanded')==='true')toggle.click();
          toggle.click();
          const panel=document.querySelector('.lj-map-cast-drawer');
          check(panel.previousElementSibling===toggle.parentElement&&document.querySelectorAll('.lj-map-cast-drawer').length===1,'普通与全屏共享工具条名录 '+layout+full);
          check(coord(card)===before[0]&&coord(search)===before[1],'工具浮层零挤压');
          const cached=panel.querySelector('[data-roster-id]');
          panel.querySelector('[data-cast-close]').click();toggle.click();
          check(cached===panel.querySelector('[data-roster-id]'),'开启名录不重建已缓存行');
          panel.querySelector('[data-cast-close]').click();
          check(buttons.every(b=>!b.disabled),'已定位角色可鸟瞰 '+full);
          buttons.find(b=>b.offsetWidth&&b.offsetHeight).click();
          const pin=document.querySelector('[data-cast-pin-id="r"]');
          check(pin,'地图角色图钉应存在');
          for(let i=0;pin.hidden && i<70;i++)await new Promise(resolve=>setTimeout(resolve,20));
          const caption=pin.querySelector('.lj-cast-pin-name');
          check(caption.clientWidth>0&&caption.scrollWidth<=caption.clientWidth+1&&caption.textContent==='测试演员','图钉名牌有宽度且完整 '+[full,pin.hidden,caption.clientWidth,caption.scrollWidth,caption.textContent,getComputedStyle(caption.parentElement).width]);
          check(pin.querySelector('.lj-cast-pin-symbol').textContent==='测','头像缺失采用首字');
          pin.click();
          const selected=panel.querySelector('[data-roster-id="r"][data-current="true"]');
          check(selected,'地图钉联动抽屉选中');
          const rect=selected.getBoundingClientRect();
          check(rect.width>0 && rect.height>0,'展开名录须在页面实际排版 '+layout+full);
          check(buttons.some(b=>b.getBoundingClientRect().width>0),'当前视野有可见鸟瞰控件 '+layout+full);
        }
      }
      snapshot={chatId:'B',characters:[]};ui.bridge.context.chatId='B';map.renderCastPositions();
      check(!document.querySelector('.lj-map-cast-drawer [data-roster-id]')&&!document.querySelector('[data-cast-pin-id]')&&buttons.every(b=>b.disabled),'切聊天后移除旧角色');
    } finally {map.destroy();}
    check(!document.querySelector('.lj-map-cast-drawer,.lj-cast-pin-overlay,.lj-map-cast-overview,.lj-map-cast-toggle'),'卸载应移除名录、图层和按钮');
  });
  assert.deepEqual(result,['ok','ok','ok']);
});
