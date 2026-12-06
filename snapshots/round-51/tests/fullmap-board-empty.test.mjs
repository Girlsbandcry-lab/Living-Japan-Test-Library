import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoardMap,boardSourcePosition} from '../src/board-map.js';

test('板块原图在侧栏和底部焦点卡以外找位置，全部被盖住时不截断链接',()=>{
  const side={left:550,top:10,right:800,bottom:500},dock={left:0,top:400,right:800,bottom:500};
  assert.deepEqual(boardSourcePosition(800,500,190,16,[]),{right:796,bottom:498});
  assert.deepEqual(boardSourcePosition(800,500,190,16,[side]),{right:546,bottom:498});
  assert.deepEqual(boardSourcePosition(800,500,190,16,[side,dock]),{right:546,bottom:396});
  assert.equal(boardSourcePosition(300,100,190,16,[{left:0,top:0,right:300,bottom:100}]),null);
});

test('自建作品两幅自带图片不提供内置图源链接',()=>{
  const {surface,children}=boardHost(),map=createBoardMap(surface,{
    board:{id:'mine',maps:[{id:'first',image:'first.png'},{id:'second',image:'second.png'}]},
    catalog:{mapPlaces:()=>[]}
  });
  const [layer]=children.get(surface),source=children.get(layer)[2];
  assert.equal(source.hidden,true);map.showSheet('second');assert.equal(source.hidden,true);map.destroy();
});

function boardHost() {
  const children = new Map();
  let pendingFrame;
  const doc = {
    defaultView:{ResizeObserver:class {observe(){} disconnect(){}},
      requestAnimationFrame(fn){pendingFrame=fn;return 1},cancelAnimationFrame(id){if(id===1)pendingFrame=null}},
    createElement(tag) {
      return {
        ownerDocument:doc, style:{}, tag, parentElement:null, clientWidth:500, clientHeight:350,
        append(...items){children.set(this,[...(children.get(this)||[]),...items]);for(const child of items)child.parentElement=this;},
        contains(el){return el===this || !!el?.parentElement && this.contains(el.parentElement);},
        closest(){return ['button','a'].includes(this.tag)?this:this.parentElement?.closest()||null;},
        getBoundingClientRect:()=>({width:500,height:350,left:0,top:0}),
        setAttribute(){},setPointerCapture(){},addEventListener(){},replaceChildren(){children.set(this,[]);},remove(){}
      };
    }
  };
  const surface=doc.createElement('div');
  return {surface,children,get pendingFrame(){return pendingFrame;}};
}

test('板块图只在一次真实空白点击时通知目录；点标记、拖动、取消和选坐标互不干扰', () => {
  const host=boardHost(), {surface,children}=host;
  let releasedOn, emptyClicks=0, picked;
  surface.ownerDocument.elementFromPoint=()=>releasedOn;
  const map=createBoardMap(surface,{
    board:{id:'example',maps:[{id:'sheet'}]},catalog:{mapPlaces:()=>[{id:'pin',coordinates:{mapId:'sheet',mapX:.5,mapY:.5}}]},
    onEmptyClick:()=>++emptyClicks,onPickPosition:value=>{picked=value;}
  });
  const [layer]=children.get(surface), [,marks,link]=children.get(layer), [marker]=children.get(marks);
  const event=(target,x=250,y=175)=>({button:0,pointerId:1,clientX:x,clientY:y,target});
  function tap(start, end) {
    releasedOn=end;
    layer.onpointerdown(event(start));layer.onpointerup(event(layer));
  }
  tap(layer,layer);
  assert.equal(emptyClicks,1);
  tap(marker,marker);tap(link,link);tap(layer,marker);tap(layer,link);tap(layer,surface);
  assert.equal(emptyClicks,1);
  releasedOn=layer;layer.onpointerdown(event(layer));layer.onpointermove(event(layer,260));layer.onpointerup(event(layer,260));
  layer.onpointerdown(event(layer));layer.onpointercancel();layer.onpointerup(event(layer));
  layer.onpointerdown({...event(layer),button:2});layer.onpointerup(event(layer));
  assert.equal(emptyClicks,1);
  map.setPositionPick(true);tap(layer,layer);
  assert.equal(picked.mapId,'sheet');assert.equal(emptyClicks,1);
  for (const height of [580,240]) {
    layer.clientHeight=height;
    map.setView({zoom:1,centerX:.5,centerY:.5});
    assert.equal(typeof host.pendingFrame,'function');
    map.paintLayout({measure:true});
    assert.equal(children.get(marks)[0].style.top,`${height/2}px`,'板块图钉在切换当下已落在目标窗口的中心');
    assert.equal(host.pendingFrame,null,'切换时同步画过的旧队列已取消');
  }
  map.destroy();
});

test('板块点定位沿用指定的可见横向比例，原图稍后读取或用户改变视角均有正确落点', () => {
  const {surface,children}=boardHost();
  const place=id=>({id,name:id,coordinates:{mapId:id,mapX:.72,mapY:.47}});
  const first=place('old'), second=place('new'), selected=[];
  const map=createBoardMap(surface,{
    board:{id:'example',maps:[{id:first.id,image:'old.svg'},{id:second.id,image:'new.svg'}]},
    catalog:{mapPlaces:()=>[first,second]},onSelect:entity=>selected.push(entity.id),
  });
  const [layer]=children.get(surface), [artwork,marks]=children.get(layer);
  function imageLoaded(width,height) {
    const [img]=children.get(artwork);
    img.naturalWidth=width; img.naturalHeight=height; img.onload();
  }
  function checkPin(x) {
    map.paintLayout({measure:true});
    const [pin]=children.get(marks);
    assert.ok(Math.abs(parseFloat(pin.style.left)-x)<.01,`横坐标应为 ${x}，实际为 ${pin.style.left}`);
    assert.ok(Math.abs(parseFloat(pin.style.top)-175)<.01);
    return pin;
  }
  try {
    imageLoaded(1400,500);
    map.locate(first,{pointViewportRatio:.33});
    const pin=checkPin(165), view=map.getView();
    pin.onclick();
    assert.deepEqual(selected,[first.id]);
    assert.deepEqual(map.getView(),view);
    map.locate(first);
    checkPin(250);
    map.locate(second,{pointViewportRatio:.36});
    checkPin(180);
    imageLoaded(400,1000);
    checkPin(180);
    assert.equal(map.getView().zoom,1.5);
    map.locate(first,{pointViewportRatio:.33});
    map.zoom(1);
    const zoomed=map.getView();
    imageLoaded(400,1000);
    assert.equal(map.getView().centerX,zoomed.centerX);
    assert.equal(map.getView().centerY,zoomed.centerY);
    map.locate(second,{pointViewportRatio:.30});
    const pointer=x=>({target:layer,button:0,pointerId:1,clientX:x,clientY:175});
    layer.onpointerdown(pointer(200));layer.onpointermove(pointer(230));layer.onpointerup(pointer(230));
    const dragged=map.getView();
    imageLoaded(400,1000);
    assert.equal(map.getView().centerX,dragged.centerX);
    map.locate(first,{pointViewportRatio:.30});
    map.locate(first,{pointViewportRatio:.43});
    imageLoaded(400,1000);
    checkPin(215);
  } finally {map.destroy();}
});
