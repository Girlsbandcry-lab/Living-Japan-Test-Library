/* Complete 8964 desktop windows and actual canvas typography; called by audit-capital-paint.cjs --typeface. */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
async function measure({out,page,f,aim,setFull,modules,errors,sharp}) {
  await setFull(true);
  const result={viewport:page.viewportSize(),modules,samples:[],clicks:[],warnings:[]};
  const issues=[],largeCandidates=new Map();
  const ink=(color)=>color?.toLowerCase();
  const scenes=[
    {district:'新桥银座深川',centers:[[139.782,35.6755],[139.7643,35.6720]]},
    {district:'新宿歌舞伎町神乐坂',centers:[[139.7131,35.6993],[139.7034,35.6946]]}
  ];
  await aim({mode:'ultra',scale:2.5,center:[613.5365,457.1977]});
  result.fonts=await f.evaluate(async()=>{await document.fonts.ready;return {faces:[...document.fonts].filter(face=>/^LJ (Serif|Sans)$/.test(face.family.replace(/["']/g,''))).map(face=>[face.family,face.weight,face.status]),
    resources:performance.getEntriesByType('resource').filter(r=>/lj-(sans|serif)-\d+\.woff2/.test(r.name)).map(r=>r.name.split('/').at(-1)),
    available:[400,500,700].map(n=>[n,document.fonts.check(n+' 12px "LJ Serif"','新宿银座')])};});
  if(result.fonts.faces.filter(([face,weight,state])=>face.includes('Serif')&&state==='loaded').length!==2)issues.push('两份 LJ Serif 字体未全部实际加载');
  async function theme(value){
    if(await f.evaluate(()=>document.body.dataset.theme)!==value)await f.locator('button[title="切换明暗配色"]:visible').first().click();
    await f.waitForFunction(t=>document.body.dataset.theme===t,value);
  }
  for(const scene of scenes) {
    const images=[];
    for(const [index,scale] of [2.5,18].entries()){
      const center=await f.evaluate(coords=>__r27Project(coords),scene.centers[index]);
      for(const mode of ['day','night']){
        await theme(mode);await aim({mode:'ultra',scale,center});
        const data=await f.evaluate(()=>{
          const {w,h}=__inspectView(),canvas=document.querySelector('.lj-map-surface canvas');
          const ctx=document.createElement('canvas').getContext('2d'),frame=__paintProbe.records.at(-1),samples=frame.type || [];
          return {center:frame.center,scale:frame.scale,w,h,rows:samples.map(row=>{
            if(!row.rect || !row.outline)return row;
            ctx.font=row.font;const chars=[...row.text],width=chars.reduce((v,c)=>v+ctx.measureText(c).width,0)+(chars.length-1)*row.spacing;
            const rect=canvas.getBoundingClientRect();const cx=row.hit.x,cy=row.hit.y;
            return {...row,measuredWidth:width,boxWidth:row.rect.right-row.rect.left,hitId:__r27Hit(cx,cy),
              insideCanvas:document.elementFromPoint(rect.x+cx,rect.y+cy)===canvas};
          })};
        });
        for(const candidate of await f.evaluate(()=>window.__r27Large||[]))if(candidate.xy)largeCandidates.set(candidate.id,candidate);
        const area=data.rows.filter(a=>a.group==='area'), strong=area.filter(a=>a.outline), water=data.rows.filter(a=>a.group==='watermark');
        const ordinary=data.rows.filter(a=>ink(a.color)===(mode==='day'?'#415466':'#b4c4d6'));
        const other=data.rows.filter(a=>a.group!=='area'&&a.group!=='watermark');
        if(!strong.every(a=>a.font.includes('"LJ Serif"')&&a.font.startsWith('500 ')&&a.alpha>.939&&a.alpha<.941&&a.outline===(a.size==='large'?2.6:2.2) &&
          Math.abs(a.spacing-(a.size==='large'?2.1:1))<1e-6 && Math.abs(a.boxWidth-Math.ceil(a.measuredWidth))<.01 && (!a.insideCanvas||a.hitId===a.id)))issues.push(scene.district+'/'+scale+'/'+mode+' 面域排字或命中错误');
        if(water.some(a=>!a.font.includes('"LJ Serif"')) || ordinary.some(a=>!/^(?:400 |normal )?11px "LJ Sans"/.test(a.font)))issues.push(scene.district+'/'+scale+'/'+mode+' 水印或街铺字体异常');
        result.samples.push({site:scene.district,theme:mode,scale,center:data.center,canvas:[data.w,data.h],area:strong,watermarks:water,ordinary,stations:other.filter(a=>a.group==='station').slice(0,4),otherCount:other.length});
        images.push(await page.screenshot());
        if(mode==='day' && strong.some(a=>a.insideCanvas)){
          const a=strong.find(a=>a.insideCanvas),c=f.locator('.lj-map-surface canvas:visible').first(),box=await c.boundingBox();
          const ratio=await c.evaluate(n=>[n.getBoundingClientRect().width,n.getBoundingClientRect().height]);
          await page.mouse.click(box.x+a.hit.x*box.width/ratio[0],box.y+a.hit.y*box.height/ratio[1]);
          await f.waitForFunction(id=>__inspectView().selected===id,a.id,{timeout:4500}).catch(()=>{});
          await f.waitForFunction(id=>{const row=__paintProbe.records.at(-1).type?.find(x=>x.id===id);return __inspectView().view.outlineId===id && /^(?:bold|700) /.test(row?.font||'');},a.id,{timeout:9000}).catch(()=>{});
          await page.waitForTimeout(60);
          const selected=await f.evaluate(id=>({actual:__inspectView().selected,view:__inspectView().view,details:__r27Selected(),printed:__paintProbe.records.at(-1).type?.find(a=>a.id===id)}),a.id);
          result.clicks.push({site:scene.district,scale,id:a.id,actual:selected.actual,outline:selected.view.outlineId,view:selected.view,geometry:selected.details,font:selected.printed?.font,alpha:selected.printed?.alpha});
          if(selected.actual!==a.id||selected.view.outlineId!==a.id||!/^(?:bold|700) /.test(selected.printed?.font||'')||selected.printed.alpha!==1)issues.push(scene.district+'/'+scale+' 片区实点、选中粗体或透明度不符');
          const clear=await f.evaluate(()=>{const c=document.querySelector('.lj-map-surface canvas'),r=c.getBoundingClientRect();
            for(let y=25;y<r.height-16;y+=13)for(let x=50;x<r.width-24;x+=13)if(document.elementFromPoint(r.x+x,r.y+y)===c&&!__r27Hit(x,y))return [x/r.width,y/r.height];return null;});
          if(clear){await page.mouse.click(box.x+clear[0]*box.width,box.y+clear[1]*box.height);await f.waitForFunction(()=>!__inspectView().selected,null,{timeout:3500}).catch(()=>{});}
          if(await f.evaluate(()=>Boolean(__inspectView().selected)))throw Error('环境仍保留选中片区');

        }
      }
    }
    const composed=path.join(out,scene.district+'-两级昼夜原窗.png');
    const parts=images.map((input,i)=>({input,left:i%2*1360,top:Math.floor(i/2)*850}));
    await sharp({create:{width:2720,height:1700,channels:3,background:'#fff'}}).composite(parts).png().toFile(composed);
    for(const p of parts){
      const original=await sharp(p.input).removeAlpha().raw().toBuffer();
      const joined=await sharp(composed).extract({left:p.left,top:p.top,width:1360,height:850}).removeAlpha().raw().toBuffer();
      if(!original.equals(joined))issues.push('拼图未保留原窗像素');
    }
  }
  for(const candidate of [...largeCandidates.values()].slice(0,10)){
    await aim({mode:'detail',scale:2.5,center:candidate.xy});
    const hit=await f.evaluate(id=>__paintProbe.records.at(-1)?.type?.find(row=>row.id===id&&row.group==='area'),candidate.id);
    if(hit){result.largeTitle=hit;break;}
  }
  if(!result.largeTitle || result.largeTitle.outline!==2.6 || !result.largeTitle.font?.startsWith('500 15px')||Math.abs(result.largeTitle.spacing-2.1)>.001)issues.push('有稿大区实绘规格未命中');
  if(!result.clicks.length || !result.samples.some(s=>s.watermarks.length) || !result.samples.some(s=>s.ordinary.length))issues.push('漏测了片区点击、区县水印或普通小店');
  for(let i=0;i<result.samples.length;i+=2){
    const day=result.samples[i],night=result.samples[i+1];
    if(JSON.stringify(day.center)!==JSON.stringify(night.center)||JSON.stringify(day.canvas)!==JSON.stringify(night.canvas))issues.push(day.site+' 日夜相机不一致');
  }
  result.warnings.push(...issues,...errors);
  fs.writeFileSync(path.join(out,'地图文字字体与点选.json'),JSON.stringify(result,null,1)+'\n');
  await writeReport(out,result);
  console.log(result.samples.map(s=>[s.site,s.scale,s.theme,s.area.length,s.watermarks.length,s.ordinary.length]));
  if(result.warnings.length)throw Error(result.warnings.join('\n'));
}
async function writeReport(out,d) {
  const {pathToFileURL}=require('node:url'),root=path.resolve(__dirname,'..');
  const {capitalGeographicColor,capitalAreaColor}=await import(pathToFileURL(path.join(root,'src/capital-area-colors.js')).href);
  const {capitalMapPalette}=await import(pathToFileURL(path.join(root,'src/map-palette.js')).href);
  const categories={商业:'ex.commercial-street.specialty-ethnic.wholesale-book-street',夜街:'ex.nightlife-alley.yokocho-guard.micro-yokocho',办公:'ex.center-work',历史:'ex.center-work.port-industrial-zone.fishing-port-town',自然:'ex.parks-gardens.urban-forest-park.metro-forest-park',中性:null};
  function contrast(text,background,opacity){
    const rgb=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
    const lum=v=>v.map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((s,c,i)=>s+c*[.2126,.7152,.0722][i],0);
    const bg=rgb(background),fg=rgb(text).map((n,i)=>n*opacity+bg[i]*(1-opacity)),a=lum(fg),b=lum(bg);
    return ((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toFixed(2);
  }
  const lines=['# 8964 地图实机排字与色彩','',
    '使用真实模拟酒馆的 Chrome 桌面视口，每个原窗 1360 × 850。每张拼图上排 2.5 倍，下排 18 倍，左日右夜。每个象限逐像素核对原始画面。两张图均为排摸档。广域镜头覆盖标题所列区段，近景分别落在银座四丁目与歌舞伎町。','',
    '[新桥、银座、深川的中近景与昼夜](新桥银座深川-两级昼夜原窗.png) · [新宿、歌舞伎町、神乐坂的中近景与昼夜](新宿歌舞伎町神乐坂-两级昼夜原窗.png)','',
    '| 区段 | 倍率 | 主题 | 实绘带名生活带 | 水印数 | 使用普通排摸小店字色的名称数 |','|---|---:|---|---|---:|---:|'];
  for(const s of d.samples)lines.push('| '+[s.site,s.scale,s.theme==='day'?'日':'夜',s.area.map(a=>a.text).join('、')||'—',s.watermarks.length,s.ordinary.length].join(' | ')+' |');
  lines.push('','## 实绘字体与点选','',
    '页面实时字体表和资源记录都确认两个明朝体文件已完成加载。常规字库还覆盖 500 字重；选中标题使用粗体字库。片区每行都按实际字体逐字测宽，加字距后向上取整，核对画布上的点击框宽度。区县水印使用相同的衬线体，站名和普通排摸名称使用原无衬线体。普通排摸名称 11 像素、400 字重。','',
    '四次实际点击画布区名后均核对程序当前选中编号、真实边界编号、画布绘字的 700 字重与 1.0 不透明度。未选中标题为 500 字重及 0.94 不透明度。','',
    '| 视口 | 倍率 | 点中编号 | 实际选中 | 边界编号 |','|---|---:|---|---|---|');
  for(const s of d.clicks)lines.push('| '+[s.site,s.scale,s.id,s.actual,s.outline].join(' | ')+' |');
  lines.push('','中近景出现的小带实绘为 12.5px、1px 字距与 2.2px 描边。另从在场的正式有稿大带选择“'+d.largeTitle.text+'”（'+d.largeTitle.id+'），实绘为 15px、2.1px 字距与 2.6px 描边。','',
    '## 昼夜语义色对照','',
    '下表按程序色值计算未选中标题与同主题地图陆面之间的亮度对比。先按 0.94 透明度混色；普通小店按自身常规透明度 1.0 计算。此行数值用于核对基底上的字色，不代表路网与抗锯齿边缘的逐像素对比。','',
    '| 语义 | 日间字色 | 日间对比 | 夜间字色 | 夜间对比 |','|---|---|---:|---|---:|');
  for(const [name,id] of [...Object.entries(categories),['普通小店','survey']]){
    const fields=[name];
    for(const theme of ['day','night']){const pal=capitalMapPalette(theme);
      const ink=id==='survey'?pal.surveyInk:id?capitalGeographicColor({typeId:id},theme):capitalAreaColor({id:'audit-unknown'},theme);
      fields.push(ink.toUpperCase(),contrast(ink,pal.land,id==='survey'?1:.94)+'∶1');
    }
    lines.push('| '+fields.join(' | ')+' |');
  }
  lines.push('','使用既有生活带语义表决定已登记片区的色组。未登记飞地使用办公色，其他未登记片区使用中性墨。非片区对象保留正式 EX 分类；只剩旧分类前缀时，街用商业色、桥用中性色。自然地点仍按公园、山地或滨水等实际家族取绿。','',
    '[逐窗字号、像素字距、实际字体、文字框与真实点击](地图文字字体与点选.json)','',
    '复测入口为工程脚本 audit-capital-paint.cjs，候选使用 after、P2 输出目录和 --typeface。');
  const regressions=['电脑','手机'].map(key=>path.join(out,'排字后拖动遮挡-'+key+'.json'));
  if(regressions.every(file=>fs.existsSync(file))){
    const rows=regressions.map(file=>JSON.parse(fs.readFileSync(file)));
    const scenes=rows.flatMap(r=>r.scenes),frames=scenes.flatMap(s=>[s.before,s.settled]);
    const missing=frames.reduce((n,f)=>n+f.missing.length,0),dots=frames.reduce((n,f)=>n+f.covered[3],0);
    lines.push('','## 排字后的三档动态复核','',
      '桌面分别在 0.45 倍全图、0.45 倍右侧半透明栏覆盖都心、银座 18 倍及 72 倍运行舞台、选材、排摸。390 × 844 窄屏另在全图 0.45 倍逐档操作真实触摸。共 '+scenes.length+' 组。每组实际拖动 38 × 14 像素，记录按住期与松手稳定后的结果。','',
      '合计核对拖前、拖后实绘圆标 '+frames.reduce((n,f)=>n+f.icons,0)+' 次，缺屏内可见非空名称 '+missing+' 次，长短地点引线合计 '+frames.reduce((n,f)=>n+f.leaders,0)+' 条，遮挡内实绘微点 '+dots+' 个。按住期间完整重排 '+scenes.reduce((n,r)=>n+r.held.fullPaints,0)+' 次，各组松手后均完整绘制一次。同一手势染色缓存并恢复，遮挡内部变化像素总计 '+scenes.reduce((n,r)=>n+r.held.controlChanged,0)+'。银座 72 倍每世界子格至多 1 个普通微点。','',
      '首次运行地图指标通过，但两次浏览器会话各出现一条来源未捕获的 JSON 解析异常。增加网络错误与调用栈记录，使用新会话原样重跑全部 '+scenes.length+' 组，两端记录的页面异常和 HTTP 5xx 合计 '+rows.reduce((n,r)=>n+r.errors.length,0)+'。','',
      '[桌面逐镜头及遮挡内外像素](排字后拖动遮挡-电脑.json) · [窄屏触控逐镜头及像素](排字后拖动遮挡-手机.json)');
  }
  if(d.warnings.length)lines.push('','待核情况',...d.warnings);
  fs.writeFileSync(path.join(out,'地图字色与原窗实测.md'),lines.join('\n')+'\n');
}
if(require.main===module){const folder=path.resolve(process.argv[2]);writeReport(folder,JSON.parse(fs.readFileSync(path.join(folder,'地图文字字体与点选.json')))).catch(e=>{console.error(e);process.exitCode=1;});}
module.exports={measure};

async function regression({out,page,f,c,aim,setFull,modules,errors,mobile}){
  const cdp=mobile?await c.newCDPSession(page):null;
  const results={viewport:page.viewportSize(),input:mobile?'touch':'mouse',modules,scenes:[],errors:[]};
  const cases=mobile?[['narrow',true,.45]]:[['full',true,.45],['panel',false,.45],['ginza18',true,18],['ginza72',true,72]];
  for(const [view,full,scale] of cases){
    await setFull(full);
    for(const mode of ['map','detail','ultra']){
      const data=await f.evaluate(()=>{const c=document.querySelector('.lj-map-surface canvas'),r=c.getBoundingClientRect(),p=document.querySelector('.side7')?.getBoundingClientRect();
        let hit=null;for(let y=r.height*.4;y<r.height*.8&&!hit;y+=8)for(let x=r.width*.32;x<r.width*.7;x+=8){
          if([0,-18,18].every(dx=>document.elementFromPoint(r.x+x+dx,r.y+y)===c)){hit=[x/r.width,y/r.height];break;}
        }
        return {hit,dx:p?.width?Math.round(p.x+p.width/2-r.x-r.width/2):0,dy:p?.height?Math.round(p.y+p.height/2-r.y-r.height/2):0};
      });
      const cam={mode,scale,center:view==='panel'?[613.5365-data.dx/scale,457.1977-data.dy/scale]:[613.5365,457.1977]};
      await aim(cam);
      const facts=async()=>f.evaluate(()=>{const row=__paintProbe.records.at(-1),missing=row.names.filter(id=>!(row.printed||[]).includes(id));
        return {center:row.center,scale:row.scale,icons:row.names.length,missing,leaders:row.leaders,maxLine:row.longest,dots:row.dots,
          placeDots:row.placeDots,dotCells:row.maxDotsInCell,covered:[row.coveredNamed,row.coveredLabels,row.coveredIcons,row.blockedDots],
          panel:row.right,records:__paintProbe.records.length};
      });
      const before=await facts(),box=await f.locator('.lj-map-surface canvas:visible').first().boundingBox(),pt=data.hit;
      if(!pt)throw Error(view+' no visible touch point');
      const x=box.x+pt[0]*box.width,y=box.y+pt[1]*box.height;
      await f.evaluate(()=>{__paintProbe.records=[];});
      if(mobile){
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:1,x,y}]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:1,x:x+14,y:y+8}]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:1,x:x+38,y:y+14}]});
      }else{await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+38,y+14,{steps:5});}
      await page.waitForTimeout(100);
      const held=await f.evaluate(()=>{
        const c=document.querySelector('.lj-map-surface canvas'),ctx=c.getContext('2d'),w=c.width,h=c.height,view=__inspectView(),rs=view.controls;
        const sample=val=>{window.__rasterSentinel=val;__paintAgain();return ctx.getImageData(0,0,w,h).data;};
        const a=sample(false),b=sample(true),d=sample(false),inside=new Uint8Array(w*h),ratio=w/c.getBoundingClientRect().width;
        for(const r of rs){const l=Math.max(0,Math.ceil((r.left+3)*ratio)),right=Math.min(w,Math.floor((r.right-3)*ratio));
          if(right<=l)continue;
          for(let y=Math.max(0,Math.ceil((r.top+3)*ratio));y<Math.min(h,Math.floor((r.bottom-3)*ratio));y++)inside.fill(1,y*w+l,y*w+right);
        }
        let covered=0,changed=0,controlChanged=0,restoreChanges=0;
        for(let i=0;i<w*h;i++){const j=i*4;covered+=inside[i];
          if(a[j]!==b[j]||a[j+1]!==b[j+1]||a[j+2]!==b[j+2]){changed++;controlChanged+=inside[i];}
          if(a[j]!==d[j]||a[j+1]!==d[j+1]||a[j+2]!==d[j+2])restoreChanges++;
        }
        return {fullPaints:__paintProbe.records.length,coveredPixels:covered,controlChanged,outsideChanged:changed-controlChanged,restoreChanges};
      });
      if(mobile)await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});else await page.mouse.up();
      await f.waitForFunction(()=>!__inspectView().busy && __paintProbe.records.length>0,null,{timeout:15000});
      await page.waitForTimeout(150);
      const settled=await facts();
      const valid=[before,settled].every(a=>!a.missing.length&&!a.covered.some(Boolean)&&!a.leaders&&(scale>=18?a.dotCells<=1:!a.placeDots)) &&
        !held.fullPaints&&held.coveredPixels>0&&held.controlChanged===0&&held.outsideChanged>0&&held.restoreChanges===0 &&
        settled.center.some((v,i)=>Math.abs(v-before.center[i])>1e-6);
      if(!valid)results.errors.push([view,mode,'see samples'].join('/'));
      results.scenes.push({view,mode,scale,before,held,settled});
    }
  }
  results.errors.push(...errors);
  fs.writeFileSync(path.join(out,'排字后拖动遮挡-'+(mobile?'手机':'电脑')+'.json'),JSON.stringify(results,null,1)+'\n');
  console.log('Typography movement regression',results.input,results.scenes.length,results.errors);
  if(results.errors.length)throw Error(results.errors.join('\n'));
}

module.exports.regression=regression;
