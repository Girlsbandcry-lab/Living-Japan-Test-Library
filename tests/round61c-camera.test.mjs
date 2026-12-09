import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('电车图唯一地理投影；切四档站点和图钉不动，缩到全国，站牌触摸与鼠标可进入详览',systemBrowser,async t=>{
  const layouts=['desktop','portrait','mobile'];
  const imports="import {createNationalMap} from '/src/national-map.js';import {getNationalRailSkeleton} from '/src/national-rail-skeleton.js';import {railPaperPalette} from '/src/rail-paper-palette.js';";
  const result=await runLayoutCheck(t,layouts,imports,async()=>{
    const check=(value,label)=>{if(!value)throw new Error(label);};
    const layout=new URL(location.href).searchParams.get('layout');
    document.body.replaceChildren();
    const root=document.createElement('div');
    root.style.cssText='position:relative;width:100%;height:490px';document.body.append(root);
    const network=getNationalRailSkeleton(),station=network.stations.find(s=>s.name==='东京站');
    const p={xScale:2777.777778,xOffset:-387625,yScale:-3418.8,yOffset:122413.4};
    const world=([lon,lat])=>[lon*p.xScale+p.xOffset,lat*p.yScale+p.yOffset];
    const center=world(station.coordinates);
    const poi={id:'ordinary',name:'仅属旧街区配额的地标',kind:'poi',coordinates:{x:center[0]+2,y:center[1]+2},mapPriority:'landmark'};
    let ordinaryReads=0,labels=[],styles=[],selected=[],frames=0;
    const catalog={projection:()=>p,landOverview:async()=>[],viewport:async(_code,_rect,options)=>{
      check(options.mode!=='schem','电车档不应读取街区房屋和地理配额');ordinaryReads++;return {entities:[poi],anchors:[poi]};
    },loadRegion:async()=>({map:{capitalRailVersion:1,bounds:[-1960,-1650,3740,3120],land:[],railways:[],labels:[],
      schematic:{coordinateSystem:'old-artboard',stations:[{...station,x:99000,y:-99000}],lines:[]}}})};
    const baseFetch=window.fetch;window.fetch=(u,...args)=>String(u).includes('/japan-land-seams/')?Promise.resolve(new Response('[]')):baseFetch(u,...args);
    const proto=CanvasRenderingContext2D.prototype,originalText=proto.fillText,originalStroke=proto.stroke;
    proto.fillText=function(s,...args){labels.push(s);return originalText.call(this,s,...args);};
    proto.stroke=function(...args){styles.push([this.strokeStyle,this.lineWidth,this.getLineDash(),this.lineCap]);return originalStroke.apply(this,args);};
    const map=createNationalMap(root,{catalog,onSelect:row=>{selected.push(row.id);},onCameraFrame:()=>frames++});
    const canvas=root.querySelector('canvas');canvas.setPointerCapture=canvas.releasePointerCapture=()=>{};
    function tap(x,y,pointerType='mouse') {
      for(const type of ['pointerdown','pointerup']) canvas.dispatchEvent(new PointerEvent(type,{clientX:x+root.getBoundingClientRect().left,
        clientY:y+root.getBoundingClientRect().top,pointerId:1,pointerType,button:0,bubbles:true}));
    }
    try{
      await map.setView({regionCode:'metro',mode:'detail',scale:2.9,center});map.paintLayout();
      const initial=map.projectEntity(station), before=map.getView(), previousReads=ordinaryReads;
      await map.setMode('schem');labels=[];map.paintLayout();
      const paper=map.projectEntity(station);
      check(JSON.stringify(initial)===JSON.stringify(paper) && JSON.stringify(before.center)===JSON.stringify(map.getView().center) && map.getView().scale===before.scale,'东京站和角色图钉在同一屏幕像素');
      check(ordinaryReads===previousReads,'切入动线没有读街区索引');
      check(labels.includes('东京站') && !labels.includes(poi.name),'只有铁路站牌');
      const pinUpdates=frames, reads=ordinaryReads, strokeCount=styles.length;
      for(let i=0;i<32;i++)map.projectEntity(station);
      check(pinUpdates===frames && reads===ordinaryReads && strokeCount===styles.length,'图钉单刷');
      const [lon,lat]=station.coordinates;
      const a={id:'exit-a',name:'本次起点',coordinates:[lon-.006,lat+.012]};
      const b={id:'exit-b',name:'本次终点',coordinates:[lon+.006,lat+.012]};
      const points=[a.coordinates,b.coordinates];
      const estimate={ok:true,mode:'public_transit',minutes:3,railPath:{routeSteps:[{
        kind:'rail',lineId:'fixture',label:'试乘',seconds:180,from:{point:points[0]},to:{point:points[1]},paths:[{points}]
      }]}};
      const line=(color,width)=>styles.some(([ink,weight])=>ink===color && Math.abs(weight*map.getView().scale-width)<.00001);
      map.setPersonalRailways([{id:'edited',name:'个人线',paths:[{points,schematic:true}]}]);
      for(const theme of ['day','night']){
        map.setTheme(theme);const colors=railPaperPalette(theme);
        map.setRoute(a,b,estimate);styles=[];map.paintLayout();
        check(line(colors.route,4.2) && line(colors.personal,2.7),'日夜旅程及个人线真实落笔');
      }
      map.setRoute(null,null);styles=[];map.paintLayout();
      check(!line(railPaperPalette('night').route,4.2),'清空旅程');
      map.setRoute(a,{...b,id:'new'},estimate);styles=[];map.paintLayout();
      check(!line(railPaperPalette('night').route,4.2),'新端点拒收旧旅程');
      map.setRoute(a,b,estimate);styles=[];map.paintLayout();
      check(line(railPaperPalette('night').route,4.2),'重新选择原起终点可以复用同一旅程');
      const entry={point:[lon-.004,lat]},exit={point:[lon+.004,lat]};
      const mid=[lon,lat];
      const track={points:[entry.point,mid]}, schematicTrack={points:[mid,exit.point],schematic:true};
      const shopRoute={ok:true,mode:'public_transit',railPath:{displayPaths:[track,schematicTrack],routeSteps:[
        {kind:'access',label:'末端接驳',from:{point:a.coordinates},to:entry,seconds:null},
        {kind:'rail',label:'试乘',from:entry,to:exit,paths:[track,schematicTrack],seconds:180},
        {kind:'access',label:'末端接驳',from:exit,to:{point:b.coordinates},seconds:null},
      ]}};
      map.setRoute(a,b,shopRoute);
      for(const mode of ['map','detail','ultra']){
        await map.setMode(mode);styles=[];map.paintLayout();
        const lines=styles.filter(([color])=>color==='#b28cff').map(([, ,dash,cap])=>[dash.join(','),cap]);
        const expected=[['6,4','butt'],['','round'],['6,4','round'],['6,4','butt']];
        check(JSON.stringify(lines)===JSON.stringify(expected),mode+' 两端接驳须留下清楚间隙，实轨和其他示意线保留原线头，实际 '+JSON.stringify(lines));
      }
      await map.setMode('schem');
      map.setPersonalRailways([]);map.setRoute(null,null);
      styles=[];map.paintLayout();check(!line(railPaperPalette('night').personal,2.7),'撤销个人线');
      // Use the painted label, away from the central station dot.
      tap(paper.x+13,paper.y);
      check(selected.at(-1)===station.id && map.getView().mode==='schem','点击站牌保留本档并选择真实铁路地点');
      canvas.dispatchEvent(new MouseEvent('dblclick',{clientX:paper.x+13+root.getBoundingClientRect().left,clientY:paper.y+root.getBoundingClientRect().top,bubbles:true}));
      await new Promise(r=>setTimeout(r,60));map.paintLayout();
      check(map.getView().mode==='detail' && map.getView().selectedId===station.id,'双击站名进入详览');
      await map.setMode('schem');map.paintLayout();
      const pt=map.projectEntity(station);
      tap(pt.x,pt.y,'touch');tap(pt.x,pt.y,'touch');await new Promise(r=>setTimeout(r,30));
      check(map.getView().mode==='detail','双触站点进入详览');
      await map.setMode('schem');
      for(let i=0;i<30;i++)map.zoom(-1);
      map.paintLayout();const country=map.getView();
      check(country.scale<.02 && map.projectEntity(network.stations.find(s=>s.name==='札幌站')).visible,'按钮连续缩小后全国同屏');
      for(const mode of ['map','ultra','detail','schem']) {
        await map.setMode(mode);map.paintLayout();
        check(map.getView().scale===country.scale && map.getView().center.every((n,i)=>n===country.center[i]), '全国切换 '+mode+' 保原中心和缩放');
      }
      await map.setMode('detail');map.fit();
      await new Promise(r=>setTimeout(r,260));map.paintLayout();
      check(map.getView().scale===.45 && !map.getView().retainRailCamera,'主动归位恢复首都圈规则');
      check(layout==='desktop' || root.clientWidth<=560,'窄屏实际宽度');
    }finally{map.destroy();window.fetch=baseFetch;proto.fillText=originalText;proto.stroke=originalStroke;}
  },{'/fixture/camera-check.json':{}});
  assert.deepEqual(result,layouts.map(()=>'ok'));
});
