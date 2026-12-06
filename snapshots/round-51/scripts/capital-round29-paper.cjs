// node scripts/capital-round29-paper.cjs before|after <transient output folder>
// The reference is the actual host canvas immediately before labels and points are drawn.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const phase=process.argv[2],out=path.resolve(process.argv[3]);
async function compareImages(folder,final){
  const png=require(require.resolve('pngjs',{paths:[process.cwd(),path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')]})).PNG;
  const read=key=>png.sync.read(fs.readFileSync(path.join(folder,key+'.png')));
  const loadReport=phase=>JSON.parse(fs.readFileSync(path.join(folder,phase+'.json'),'utf8'));
  const before=loadReport('before'),after=final?loadReport('after'):before,stages=[];
  const delta=(im,other,i)=>Math.max(...[0,1,2].map(k=>Math.abs(im.data[i+k]-other.data[i+k])));
  const contain=(x,y,r,pad=0)=>x>=r.x+pad&&x<r.x+r.width-pad&&y>=r.y+pad&&y<r.y+r.height-pad;
  const roundInside=(x,y,r,radius,pad)=>contain(x,y,r,pad)&&Math.hypot(Math.max(r.x+radius-x,0,x-r.x-r.width+radius),Math.max(r.y+radius-y,0,y-r.y-r.height+radius))<=radius-pad;
  const diffStats=(a,b,scope)=>{let total=0,mismatch=0,strong=0,max=0;for(let y=0;y<a.height;y++)for(let x=0;x<a.width;x++)if(scope(x+.5,y+.5)){total++;const d=delta(a,b,(x+y*a.width)*4);mismatch+=+(d>0);strong+=+(d>=3);max=Math.max(max,d);}return{total,mismatch,strong,max};};
  const subtract=(a,b)=>Object.fromEntries(Object.keys(a).map(k=>[k,a[k]-b[k]]));
  for(const pre of before.cases){
    const post=after.cases.find(r=>r.kind===pre.kind&&r.theme===pre.theme);assert.ok(pre.ok&&post?.ok);
    const group=[pre.theme,pre.kind].join('-');
    const result={theme:pre.theme,kind:pre.kind,scale:pre.scale,camera:pre.center,frames:[],beforeOps:[],afterOps:[]};
    for(let j=1;j<pre.frames.length;j++){
      const a=pre.frames[j],b=post.frames[j],tag=group+'-'+a.name;
      assert.equal(a.name,b.name);assert.deepEqual(a.rect,b.rect);assert.deepEqual(a.plot,b.plot);
      result.beforeOps.push([a.name,subtract(a.stats,pre.frames[j-1].stats)]);
      result.afterOps.push([b.name,subtract(b.stats,post.frames[j-1].stats)]);
      if(a.rect){
        const aImg=read('before-'+tag),aRef=read('before-'+tag+'-oracle'),postPhase=final?'after':'before',bImg=read(postPhase+'-'+tag),bRef=read(postPhase+'-'+tag+'-oracle');
        const inside=(x,y)=>contain(x,y,a.rect,12),outside=(x,y)=>contain(x,y,a.plot,3)&&!contain(x,y,a.rect,-14);
        const edge=(x,y)=>roundInside(x,y,a.rect,parseFloat(a.meta.radius),2)&&!inside(x,y);
        const outsideNear=(x,y)=>contain(x,y,a.plot,2)&&contain(x,y,a.rect,-14)&&!roundInside(x,y,a.rect,parseFloat(a.meta.radius),-1.5);
        const prior=diffStats(aImg,aRef,inside),now=diffStats(bImg,bRef,inside),other=diffStats(aImg,bImg,outside);
        const sample={stage:a.name,rect:a.rect,title:b.meta.title,scroll:b.meta.scroll,paper:b.meta.paper,before:prior,after:now,edgeBefore:diffStats(aImg,aRef,edge),edgeAfter:diffStats(bImg,bRef,edge),immediateOutside:diffStats(aImg,bImg,outsideNear),outsideOldNew:other};
        result.frames.push(sample);
      }else{
        const phase=final?'after':'before',frame=read(phase+'-'+tag),closed=read(phase+'-'+group+'-closed');
        const oldFrame=read('before-'+tag),oldClosed=read('before-'+group+'-closed');
        result.returnedPlot={after:diffStats(frame,closed,(x,y)=>contain(x,y,b.plot,4)),before:diffStats(oldFrame,oldClosed,(x,y)=>contain(x,y,b.plot,4))};
      }
    }
    stages.push(result);
  }
  const summary={host:'8964，390×844桌面Chrome手机触控模拟。两种主题与实际用户操作，工程探针仅读。',reference:'在正式画布海陆、铁道、道路完成后，进入点位字与图标绘制之前，同分辨率复制地理参考像素。名单已实开且稳态，再把此参考临时置于纸面下，保留实际面板、文字、阴影及遮罩，得到同一帧理想无字显示；另存原本真实合成画面作为比较。',regions:'inner矩形四边内收12px以排除圆角边界。outsideOldNew取同一地图范围内、离名单外缘14px以上的屏幕像素；修前后使用相同相机、布局、目录行、滚动位置。strong表示任一颜色分量相差至少3/255。计数按每个动作的完整资本地图排布、后台视口请求与实际重算分别记录。',before:before.modules,after:after.modules,stages};
  summary.referenceCommit='01b28c9f6911ef12237bccef72ba52f59a96b573';
  summary.regions+=' edge为圆角轮廓内2px起、至矩形内缩12px之间的实绘边带。immediateOutside为圆角外约1.5～14px。逐镜另计地图空间切片、中景切片实际读取和正式目录扫描。';
  summary.visualReview='逐张检查丰洲两行的 Tower、母楼标题、27家下级及银座近邻两行。旧图可见第二套地名笔画和圆标，新图在相同海陆路网保留背景下可直接辨读。两图配色的纸面透明度均为0.88。';
  summary.controls='修前通过8964隔离窗口读原提交（源码标准换行后与修前8964实装相同）；修后直接读8964候选。只为像素取样把混用滚轮/触摸后的鼠标移至地图外，排除夜间浏览按钮的悬停色。';
  fs.writeFileSync(path.join(folder,final?'实测对照.json':'pre-pixels.json'),JSON.stringify(summary,null,1)+'\n');
  for(const c of stages)console.log(c.theme,c.kind,c.frames.map(f=>[f.stage,f.before.strong,f.after.strong,f.outsideOldNew.strong]),c.returnedPlot);
  if(final)for(const c of stages){
    assert.deepEqual(c.afterOps,c.beforeOps,'两版后台和完整排布次数不同');
    assert.equal(c.returnedPlot.after.strong,0,'关单未还原地图');
    for(const s of c.frames){
      assert.ok(s.before.strong>0,'旧版未复现');
      for(const region of [s.after,s.edgeAfter,s.immediateOutside,s.outsideOldNew])assert.equal(region.strong,0,'地图与参照像素不同 '+c.theme+' '+c.kind+' '+s.stage);
    }
  }
}
if(phase==='report' || phase==='baseline'){
  compareImages(out,phase==='report').catch(e=>{console.error(e);process.exitCode=1;});
}else{
assert.ok(['before','after'].includes(phase));
const reference='01b28c9f6911ef12237bccef72ba52f59a96b573';
process.argv=[process.execPath,path.resolve('scripts/audit-capital-paint.cjs'),phase,out,'--matrix=mobile','--map-members','--round29-matrix'];
process.env.LJ_PAINT_BASELINE_REF=reference;
const probe=require('./capital-member-picks.cjs'),base=probe.instrument;
probe.instrument=source=>base(source).replace('function paintCapitalScene(mapData, points, view, visible, controls) {',`function paintCapitalScene(mapData, points, view, visible, controls) {
  window.__paperDraws=(window.__paperDraws||0)+1;
  const base=window.__paperBase ||= document.createElement('canvas');
  if(base.width!==canvas.width)base.width=canvas.width;if(base.height!==canvas.height)base.height=canvas.height;
  base.getContext('2d').drawImage(canvas,0,0);
  window.__paperTarget=(id,badge)=>{const m=capitalMarkers.find(r=>badge?r.number&&r.group?.some(e=>e.id===id):r.named&&r.entity.id===id);
    const v=badge?m?.number:m;return v&&{x:v.x,y:v.y,w:width,h:viewportHeight,hit:hit([v.x,v.y])?.id};};
`);
probe.measure=async({page,f,aim,setFull,modules})=>{
  const canvas=f.locator('.lj-map-surface canvas[role="img"]:visible').first(),list=f.locator('.lj-map-pick-list:visible').first(),close=list.locator('.lj-map-pick-close'),report={phase,modules,cases:[]};
  const stats=()=>f.evaluate(async()=>{const stat=await(await parent.LivingJapanReady).catalog.workerStats();return {draw:window.__paperDraws,req:stat.viewportRequests,recalc:stat.viewportRecalculations,spatialReads:stat.viewportSpatialFileReads,mediumTileReads:stat.viewportMediumTileReads,canonicalScans:stat.viewportCanonicalScans};});
  const save=()=>fs.writeFileSync(path.join(out,phase+'.json'),JSON.stringify(report,null,2));let c;
  async function shot(name){
    const file=c.theme+'-'+c.kind+'-'+name;
    // Touch taps and wheel scrolling coexist in this test. Keep incidental mouse hover identical in both snapshots.
    await page.mouse.move(2,2);await page.waitForTimeout(55);
    await page.screenshot({path:path.join(out,phase+'-'+file+'.png')});
    const rect=await list.isVisible()?await list.boundingBox():null,plot=await canvas.boundingBox();
    const meta=await f.evaluate(()=>{const pane=document.querySelector('.lj-map-pick-list'),field=pane?.querySelector('.lj-map-pick-items'),mask=document.querySelector('.lj-map-pick-geography');
      const css=pane&&getComputedStyle(pane);return {title:pane?.querySelector('.lj-map-pick-title')?.textContent,rows:field?.children.length,scroll:field?.scrollTop,mask:!!mask&&!!mask.getClientRects().length,paper:css?.backgroundColor,second:getComputedStyle(document.body).getPropertyValue('--lj-map-paper'),radius:css?.borderTopLeftRadius};});
    c.frames.push({name,rect,plot,meta,stats:await stats()});
    if(!rect)return;
    // Cover the map only. Keep the original live drawer, tint, typography, shadow and placement.
    await canvas.evaluate(n=>{const o=window.__paperBase;Object.assign(o.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:'6'});n.parentElement.appendChild(o);const r=n.getBoundingClientRect(),b=o.getBoundingClientRect();if(Math.abs(r.width-b.width)>.1||Math.abs(r.top-b.top)>.1)throw Error('reference canvas not aligned');const m=n.parentElement.querySelector('.lj-map-pick-geography');if(m)m.style.visibility='hidden';});
    try{await page.screenshot({path:path.join(out,phase+'-'+file+'-oracle.png')});}finally{await canvas.evaluate(n=>{window.__paperBase.remove();const m=n.parentElement.querySelector('.lj-map-pick-geography');if(m)m.style.removeProperty('visibility');});}
  }
  await setFull(true);
  for(const theme of ['day','night']){
    if((await f.evaluate(()=>document.body.dataset.theme))!==theme){await f.locator('#themeButton:visible').tap();await f.waitForFunction(v=>document.body.dataset.theme===v,theme);}
    for(const [kind,id,scale] of [['facility','06HNE',155],['generic','04DV7',620]]){
      c={theme,kind,id,scale,frames:[]};report.cases.push(c);
      try{
        if(await list.isVisible())await close.tap();
        const center=await f.evaluate(id=>__memberXY(id),id);
        await aim({center,mode:'ultra',scale,viewHistory:[]});c.center=center;
        const tap=async()=>{const b=await canvas.boundingBox(),mark=await f.evaluate(([i,g])=>__paperTarget(i,g),[id,kind==='generic']);assert.ok(mark,'no marker '+id);
          await page.touchscreen.tap(b.x+mark.x*b.width/mark.w,b.y+mark.y*b.width/mark.w);await list.locator('.lj-map-pick-choice').first().waitFor({timeout:5500});await page.waitForTimeout(160);};
        if(kind==='facility'){await tap();await close.tap();await page.waitForTimeout(460);}
        await shot('closed');await tap();await shot('open');
        if(kind==='facility'){
          await list.locator('[data-focus-key="members-06HNI"]').tap();await list.locator('.lj-map-pick-title-name').filter({hasText:'LaLaport'}).waitFor({timeout:6500});await page.waitForTimeout(180);await shot('browse');
          const body=list.locator('.lj-map-pick-items');const bb=await body.boundingBox();await page.mouse.move(bb.x+bb.width*.4,bb.y+bb.height*.55);await page.mouse.wheel(0,196);
          await f.waitForFunction(()=>document.querySelector('.lj-map-pick-items')?.scrollTop>0,null,{timeout:5000});await page.waitForTimeout(120);await shot('scroll');
          await list.locator('[data-focus-key="back"]').tap();await list.locator('[data-focus-key="members-06HNI"]').waitFor({timeout:4500});await shot('back');
        }
        await close.tap();await page.waitForTimeout(220);await shot('returned');c.ok=true;
      }catch(e){c.error=e.message.slice(0,450);}
      save();console.log(phase,c.theme,c.kind,c.ok||c.error);
    }
  }if(report.cases.some(c=>!c.ok))process.exitCode=1;
};
require('./audit-capital-paint.cjs');
}
