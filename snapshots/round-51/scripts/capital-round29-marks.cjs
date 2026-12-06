'use strict';
// Reuse the protected 8964 session, view lifecycle and real pointer coordinates of the map audit.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const phase=process.argv[2] || 'after',layout=process.argv[3] || 'desktop';
const out=path.resolve(process.argv[4] || 'docs/轮次交接/assets/round29');
process.env.LJ_PAINT_BASELINE_REF='9854e2e';
process.argv=[process.execPath,path.resolve('scripts/audit-capital-paint.cjs'),phase,out,'--matrix='+layout,'--map-members'];
const probe=require('./capital-member-picks.cjs'),base=probe.instrument;
probe.instrument=source=>{
  let code=base(source);
  const attach=(at,extra)=>{
    assert.ok(code.includes(at),'缺少画布实绘观测点 '+at);
    code=code.replace(at,at+extra);
  };
  attach('function render() {',`const started29=performance.now();
    const marks29=window.__drawnMarks29=[];window.__miniCost29=null;window.__marks29=()=>({marks:marks29,view:getView(),w:width,h:viewportHeight,
      controls:getPickObstacles(width,height),theme,ms:window.__markTime29,miniCost:window.__miniCost29,held:!!drag?.moved});
    window.__extraPaint29=()=>render();`);
  const record=(kind,e)=>` if (${e}.badge) window.__drawnMarks29.push({kind:'${kind}',id:${e}.entity.id,name:${e}.entity.name,
    radius:${e}.radius,x:${e}.x,y:${e}.y,badge:${e}.badge,group:${e}.group?.map(r=>r.id)}); `;
  // These call sites run only when the finished frame really paints that type of mark.
  attach('paintBadge(icon.badge);',record('icon','icon'));
  attach('paintBadge(ring.badge);',record('ring','ring'));
  if(code.includes('paintBadge(marker.badge);')) {
    const begin='const miniCells=new Set()',end='for (const {entity,point} of nearMisses.values())';
    assert.ok(code.includes(begin) && code.includes(end));
    code=code.replace(begin,'const miniStart29=performance.now();'+begin).replace(end,'window.__miniCost29={candidates:smallShops.length,placed:compactMarks.length,layoutMs:performance.now()-miniStart29,inkMs:0};'+end);
    code=code.replace('paintBadge(marker.badge);','const miniInk29=performance.now();paintBadge(marker.badge);if(window.__miniCost29)window.__miniCost29.inkMs+=performance.now()-miniInk29;'+record('mini','marker'));
  }
  attach('paintedView = { center: [...center], scale };','window.__markTime29=performance.now()-started29;');
  return code;
};
probe.measure=async({page,f,aim,setFull,modules})=>{
  const mobile=layout==='mobile';
  const canvas=f.locator('.lj-map-surface canvas:visible').first();
  const report={layout,phase,modules,viewport:page.viewportSize(),scenes:[],taps:[]};
  const obj=()=>f.evaluate(()=>__marks29());
  async function clickAt(b) {
    const [size,rect]=await Promise.all([obj(),canvas.boundingBox()]);
    const pos=await canvas.evaluate((node,q)=>{const r=node.getBoundingClientRect(), x=r.left+q.x/q.w*r.width,y=r.top+q.y/q.h*r.height;
      return document.elementFromPoint(x,y)===node;},{x:b.x,y:b.y,w:size.w,h:size.h});
    assert.ok(pos,'所点位置必须是画布');
    const x=rect.x+b.x*rect.width/size.w,y=rect.y+b.y*rect.width/size.w;
    if(mobile)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);
    await page.waitForTimeout(320);
  }
  async function tapMini(scene) {
    const choice=scene.marks.find(m=>m.kind==='mini');
    if(!choice)return false;
    await clickAt(choice.badge);
    const selected=await f.evaluate(()=>__inspectView().view.selectedId);
    assert.equal(selected,choice.id,'迷你章点选应回到本店');
    report.taps.push({theme:scene.theme,id:choice.id,selected,at:[choice.x,choice.y],scale:scene.view.scale});
    const blank=await f.evaluate(()=>__memberBlank());
    assert.ok(blank,'应能点回空白以便下一个取景从同一状态开始');
    await clickAt(blank);
    await f.waitForFunction(()=>!__inspectView().view.selectedId,null,{timeout:5000});
    return true;
  }
  for(const theme of ['day','night']){
    if(await f.evaluate(()=>document.body.dataset.theme)!==theme)
      await f.locator('button[title="切换明暗配色"]:visible,#themeButton:visible').first().click();
    await setFull(true);
    let clicked=false;
    for(const [site,center,scale] of [['东京广域',[613.53,457.19],.85],['东京中景',[613.53,457.19],2.9],['银座近景',[601.03,467.68],18],['饭能',[-631,-211],2.9]]) {
      await aim({center,scale,mode:'detail',viewHistory:[]});
      const times=await f.evaluate(async()=>{
        const samples=[];
        for(let i=0;i<5;i++){await new Promise(requestAnimationFrame);__extraPaint29();const s=__marks29();samples.push({ms:s.ms,cost:s.miniCost});}
        return samples;
      });
      const scene=await obj(),mini=scene.marks.filter(m=>m.kind==='mini');
      for(const m of mini){
        const b=m.badge;assert.ok(b.left>=0 && b.right<=scene.w && b.top>=0 && b.bottom<=scene.h);
        assert.ok(!scene.controls.some(o=>b.left<o.right&&b.right>o.left&&b.top<o.bottom&&b.bottom>o.top));
      }
      const samples=[...mini.slice(0,3),...scene.marks.filter(m=>['05F7B','00XAW','009Y8','0BSB7','04A5R'].includes(m.id))];
      report.scenes.push({site,theme,scale,mini:mini.length,markedCircles:scene.marks.length-mini.length,
        canvas:[scene.w,scene.h],controls:scene.controls,selected:scene.view.selectedId,ms:times.map(t=>t.ms),miniCost:times.map(t=>t.cost),
        samples:samples.map(m=>({kind:m.kind,id:m.id,name:m.name,x:m.x,y:m.y,r:m.radius,badge:m.badge}))});
      if(phase==='after' && !clicked && mini.length) {
        if(theme==='day' && layout==='desktop' || theme==='night' && mobile)
          await page.screenshot({path:path.join(out,'收藏迷你章-'+layout+'-'+theme+'.png')});
        clicked=await tapMini(scene);
      }
    }
    if(phase==='after')assert.ok(clicked,'应实际点击此布局和主题的独立迷你章');
  }
  fs.writeFileSync(path.join(out,'收藏迷你章-'+phase+'-'+layout+'.json'),JSON.stringify(report,null,2)+'\n');
};
require('./audit-capital-paint.cjs');
