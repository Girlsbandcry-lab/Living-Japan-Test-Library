import test from 'node:test';
import assert from 'node:assert/strict';
import {paintRailPaper,paintRailPaperBase,railPaperPalette} from '../src/rail-paper-map.js';

function recordingContext() {
  const strokes=[],texts=[],circles=[];
  let path=[],dash=[],stack=[];
  return {
    circles,strokes,texts,globalAlpha:1,
    save(){stack.push([this.strokeStyle,this.fillStyle,this.lineWidth,this.globalAlpha,dash]);},
    restore(){[this.strokeStyle,this.fillStyle,this.lineWidth,this.globalAlpha,dash]=stack.pop();},
    setLineDash(value){dash=[...value];},translate(){},scale(){},
    measureText(text){return {width:text.length*11};},
    beginPath(){path=[];},moveTo(...args){path.push(['M',...args]);},lineTo(...args){path.push(['L',...args]);},
    quadraticCurveTo(...args){path.push(['Q',...args]);},closePath(){path.push(['Z']);},
    fill(){},arc(x,y,r){circles.push([x,y,r]);},
    stroke(){strokes.push({path:[...path],dash:[...dash],ink:this.strokeStyle,width:this.lineWidth});},
    fillText(text,x,y){texts.push({text,x,y});}
  };
}
const project=p=>p, screen=p=>p;
const station=(id,name,x,y,rank)=>({id,name,rank,kind:'station',coordinates:[x,y]});
const publicLine={id:'bullet',kind:'shinkansen',paths:[[[20,35],[325,35],[590,35]]]};
const branch={kind:'rail',points:[[40,250],[95,295],[150,205]]};
const flight={kind:'flight',points:[[150,205],[570,220]]};
const network={stations:[station('a','中央站',55,35,1),station('b','北站',345,35,2),station('c','南站',550,35,3)],corridors:[publicLine]};
const personal=[{id:'authored',name:'山里轻轨',paths:[{points:[[28,157],[320,170]],schematic:true}]}];

test('日夜铁路纸图分开处理公共干线、作者示意线、当前支线与跨海航段，清除立即恢复',()=>{
  for (const theme of ['day','night']) {
    const palette=railPaperPalette(theme);
    const draw=(journey,scale=1)=>{
      const ctx=recordingContext();
      const hits=paintRailPaper({ctx,scale,theme,network,journey,personal,width:620,height:360,project,screen,
        selected:station('minor','上次街区的小站',300,180,3)});
      return {ctx,hits};
    };
    const idle=draw(null);
    assert.ok(idle.ctx.strokes.some(s=>s.ink===palette.railInlay && s.dash.length),'新干线双层节段线');
    assert.ok(idle.ctx.strokes.some(s=>s.ink===palette.personal && s.dash.length),'作者专属线型');
    assert.ok(!idle.ctx.strokes.some(s=>s.ink===palette.route));
    assert.deepEqual(idle.hits.map(h=>h.entity.id),['a','b','c']);
    assert.deepEqual(draw(null,.016).hits.map(h=>h.entity.id),['a'],'远景只展示最高级门户');
    for (const [i,a] of idle.hits.entries()) for (const b of idle.hits.slice(i+1)) {
      assert.ok(a.right<=b.left || b.right<=a.left || a.bottom<=b.top || b.bottom<=a.top,'门户站牌边框不重叠');
    }
    const transfer={point:[150,205],label:'山间换乘',stationId:'T01',stationName:'山间站'};
    const journey={paths:[branch,flight],transfers:[transfer],segments:[{point:[97,268],label:'山线',minutes:14}]};
    const lit=draw(journey);
    const transferHit=lit.hits.find(hit=>hit.entity.stationId==='T01');
    assert.ok(transferHit && transferHit.x===150 && transferHit.y===205 && transferHit.right>transferHit.left);
    assert.equal(transferHit.entity.name,'山间站');
    assert.ok(!draw(null).hits.some(hit=>hit.entity.stationId==='T01'),'清空后撤去换乘站热区');
    const ink=lit.ctx.strokes.filter(s=>s.ink===palette.route && s.width>2.5);
    assert.ok(ink.some(s=>s.path.some(p=>p[0]==='L' && p[1]===95 && p[2]===295) && !s.dash.length),'只沿弯折支线实际轨迹落笔');
    assert.ok(ink.some(s=>s.path.some(p=>p[0]==='Q') && s.dash.length>0),'跨海画虚线弧');
    assert.ok(lit.ctx.texts.some(row=>row.text==='山间换乘') && lit.ctx.texts.some(row=>row.text==='山线 14分'));
    assert.deepEqual(draw(null).ctx.strokes,idle.ctx.strokes);
  }
});

test('铁路纸图的都道府县边界使用浅色虚线，轮廓画笔不接收河流和道路',()=>{
  for (const theme of ['day','night']){
    const ctx=recordingContext(),colors=railPaperPalette(theme),called=[];
    paintRailPaperBase({ctx,theme,scale:.1,bounds:[0,0,100,100],
      land:[{code:'13',d:'M1,1L2,2'},{water:true,d:'M2,2L1,1'}],
      paintLandSeams(_ctx,bounds,scale,pal){assert.deepEqual(bounds,[0,0,100,100]);assert.equal(scale,.1);assert.equal(pal.land,colors.land);assert.equal(pal.river,undefined);},
      drawPath(...args){called.push(args);}});
    assert.ok(called.every(([shape])=>shape.code==='13'));
    assert.deepEqual(called.map(([,fill,stroke])=>fill || stroke),[colors.haloOuter,colors.haloGap,colors.haloInner,colors.land,colors.boundary]);
    assert.equal(colors.river,undefined);assert.notEqual(colors.haloOuter,colors.haloInner);
  }
});
