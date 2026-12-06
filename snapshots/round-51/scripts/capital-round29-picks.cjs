// Click real map hit targets for the two cases that lost their group at 620x.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const views=process.argv.includes('--views');
const layout=process.argv.find(arg=>arg.startsWith('--layout='))?.slice(9) || 'desktop';
const out=path.resolve(process.env.LJ_PICK_REPORT_DIR || 'docs/轮次交接/assets/round29');
process.argv=[process.execPath,path.resolve('scripts/audit-capital-paint.cjs'),'after',out,'--matrix='+layout,'--map-members','--round29-matrix'];
process.env.LJ_PAINT_BASELINE_REF='9854e2e';
const probe=require('./capital-member-picks.cjs'),base=probe.instrument;
probe.instrument=source=>base(source).replace('window.__memberXY=', 'window.__badges29=()=>capitalMarkers.filter(m=>m.named&&m.number).map(m=>({id:m.entity.id,group:m.group.map(e=>e.id),x:m.number.x,y:m.number.y}));window.__memberXY=');
probe.measure=async({page,f,aim,setFull})=>{
 await setFull(true);const canvas=f.locator('.lj-map-surface canvas:visible').first(),box=await canvas.boundingBox();const rows=[];
 for(const ids of [['04DV7','04H1C'],['04D1G','04D4J'],['085IB','085K2','085UC']]){
  const center=await f.evaluate(id=>__memberXY(id),ids[0]);
  for(const scale of [310,620]){
   await aim({mode:'ultra',center,scale,viewHistory:[]});
   const target=await f.evaluate(ids=>__badges29().find(m=>ids.every(id=>m.group.includes(id))),ids);
   assert.ok(target,ids.join('/')+' missing at '+scale);
   const w=await f.evaluate(()=>__memberMap().w),z=box.width/w;
   await page.mouse.click(box.x+target.x*z,box.y+target.y*z);
   const list=f.locator('.lj-map-pick-list:visible');
   const title=await list.locator('.lj-map-pick-title').innerText({timeout:4500});
   const actual=await list.locator('.lj-map-pick-row').evaluateAll(ns=>ns.map(n=>n.dataset.id));
   assert.deepEqual([...actual].sort(),[...target.group].sort());assert.ok(title.includes('此处可选'));
   await list.locator('[data-focus-key="entity-'+ids[1]+'"]').click();
   await f.waitForFunction(id=>__memberMap().view.selectedId===id,ids[1],{timeout:6000});
   rows.push({ids,scale,title,actual,chosen:ids[1]});
  }
 }
 fs.writeFileSync(path.join(out,'近邻角牌逐店点击.json'),JSON.stringify(rows,null,2)+'\n');console.log('Confirmed',rows.length,'pick lists');
};
// Input goes through the visible canvas. The probe only identifies drawn hit areas and reads their results.
if (views) {
  const addBadgeProbe = probe.instrument;
  probe.instrument = source => addBadgeProbe(source).replace('window.__memberXY=', `window.__pickScene29=(preferred,wantGroup)=>{
    const rect=canvas.getBoundingClientRect();
    const slots=[
      ...capitalMarkers.filter(m=>m.number).map(m=>({entity:m.entity,x:m.number.x,y:m.number.y})),
      ...labelHits.map(l=>({entity:l.entity,x:(l.left+l.right)/2,y:(l.top+l.bottom)/2})),
      ...capitalMarkers.filter(m=>m.standalone||m.named)
    ];
    const valid=slots.filter(s=>s.x>8&&s.x<width-8&&s.y>8&&s.y<viewportHeight-8&&
      document.elementFromPoint(rect.left+s.x*rect.width/width,rect.top+s.y*rect.height/height)===canvas);
    const options=valid.map(({x,y,entity})=>{
      const actual=hit([x,y]), group=actual?.capitalPickList, row=group?.[0] || actual;
      return row?.id && {x:x/width,y:y/height,id:row.id,name:row.name||row.n,kind:row.kind,type:row.type,
        group:group?.map(m=>m.id) || [],contains:(group || [row]).some(m=>m.id===preferred)};
    }).filter(Boolean);
    return options.find(v=>v.contains && !!v.group.length===wantGroup)
      || options.find(v=>v.contains) || options.find(v=>!!v.group.length===wantGroup) || options[0];
  };window.__memberXY=`);
  probe.measure=async({page,f,aim,setFull,errors})=>{
    const scenarios=[
      ['电车远景','schem',1.6,'05F7B'],['电车中景','schem',6.5,'05F7B'],
      ['郊区公园','map',1.6,'00XXL'],['郊区自然','map',2.9,'01ULV'],
      ['舞台街区','map',9.5,'07TJH'],['特色地标','detail',2.9,'00XXL'],
      ['选材母楼','detail',35,'07TJH'],['街区排摸','ultra',72,'07TJH'],
      ['细看同址','ultra',620,'04H1C',true]
    ];
    const rows=[];
    const report=path.join(out,'逐档实点与对象-'+layout+'.json');
    const act=async locator=>locator[layout==='mobile'?'tap':'click']();
    for (const full of [false,true]) {
      await setFull(full);
      for(const [scene,mode,scale,id,wantGroup=false] of scenarios) {
        const previousList=f.locator('.lj-map-pick-close:visible');
        if(await previousList.count())await act(previousList);
        await f.evaluate(async()=>{const {ui,modules}=LivingJapanView;await ui.selectEntity(null);await modules.map.select(null);});
        const control=f.locator('[data-lj-map="mode"][data-map-mode="'+mode+'"]:visible').first();
        if (!await control.count()) {
          const closed=f.locator('[data-map-level-control][data-expanded="false"]:visible [data-map-mode]:visible').first();
          await act(closed);
        }
        await act(control);
        const center=await f.evaluate(id=>__memberXY(id),id);
        assert.ok(center,scene+' center');
        await aim({mode,scale,center,viewHistory:[]});
        const selectedBefore=await f.evaluate(()=>__memberMap().view.selectedId || null);
        const hit=await f.evaluate(([id,g])=>__pickScene29(id,g),[id,wantGroup]);
        assert.ok(hit,layout+': '+scene+' empty');
        const canvas=f.locator('.lj-map-surface canvas:visible').first(),bounds=await canvas.boundingBox();
        const x=bounds.x+hit.x*bounds.width, y=bounds.y+hit.y*bounds.height;
        if(layout==='mobile')await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);
        const list=f.locator('.lj-map-pick-list:visible');
        let chosen=hit.id, members=[], pickType=null, selectedAtOpen=null;
        if(hit.group.length) {
          await list.waitFor({state:'visible',timeout:4000});
          members=await list.locator('.lj-map-pick-row').evaluateAll(nodes=>nodes.map(n=>n.dataset.id));
          assert.deepEqual([...members].sort(),[...hit.group].sort(),scene+' members');
          selectedAtOpen=await f.evaluate(()=>__memberMap().view.selectedId || null);
          assert.equal(selectedAtOpen,selectedBefore,scene+' opening a group must preserve the current place');
          pickType=await list.getAttribute('data-kind');
          chosen=members.includes(id)?id:members[Math.min(1,members.length-1)];
          await act(list.locator('[data-focus-key="entity-'+chosen+'"]'));
        }
        await f.waitForFunction(id=>__memberMap().view.selectedId===id,chosen,{timeout:6500});
        const snapshot=await f.evaluate(()=>{
          const {view,pick}=__memberMap(), node=document.activeElement;
          const headings=[...document.querySelectorAll('.side7 [data-map-title],#mainPlaceName,#mapCompact7 [data-map-title],#dockPlaceName')];
          const visible=headings.filter(n=>n.getClientRects().length && getComputedStyle(n).visibility==='visible');
          return {selected:view.selectedId,mode:view.mode,scale:view.scale,open:pick||null,
            titles:visible.map(n=>n.textContent.trim()),focus:node?.dataset?.focusKey || node?.id || node?.tagName};
        });
        assert.equal(snapshot.mode,mode);
        rows.push({layout,full,scene,mode,scale,requested:id,hitName:hit.name,kind:hit.kind,hitId:hit.id,
          matchedRequested:hit.contains,pickType,selectedBefore,selectedAtOpen,members,chosen,...snapshot});
        fs.writeFileSync(report,JSON.stringify({layout,viewport:page.viewportSize(),rows},null,2)+'\n');
      }
    }
    if(errors?.length)throw Error(errors.join('\n'));
    console.log(layout,rows.length,'visible map choices verified');
  };
}
require('./audit-capital-paint.cjs');
