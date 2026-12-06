'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {createHash} = require('node:crypto');
const {assertDialogRecord} = require('./audit-round30-host-rounds.cjs');
const layout = process.argv[2] || 'desktop';
const file = process.env.LJ_ROUND30_PROOF || path.join(os.tmpdir(), 'lj37-engine-' + layout + '.json');
const addr = '神奈川县川崎市中原区元住吉';
const ramen = 'in.dining.noodles.ramen', bath = 'in.culture-leisure.sports-onsen.sento';
const streets = ['0BL6D','0BLF5'];
const streetSettings = {favoritePlaceIds:streets};
const scope = place => '地点：' + place + '\n天气：晴朗\ntime:2024.06.11.星期二☆17:40-18:20';
const around = scope(addr + '一户建·一楼起居室') + '\n晚饭想去附近的拉面店，顺便找家钱汤泡澡。';
const cases = [
  ['venues',around,{}],
  ['limited',around,{placeExpansion:{members:'all',memberLimit:6,memberPerCategory:1,memberSceneQuotas:true},peerPlaceQuotas:{[ramen]:0,[bath]:0}}],
  ...['all','areas','off'].map(mode=>[mode,scope(addr+'一带'),{...streetSettings,
    placeExpansion:{members:mode,memberLimit:25,memberPerCategory:15,onlyIntroducedOrFavorite:false,peers:false}}]),
  ['chain',scope(addr+'的罗森'),{}],
  ['parenthetical',scope('东仪家（'+addr+'）'),{}],
];
const hash=text=>createHash('sha256').update(text).digest('hex');
async function freeMobileSendButton(page,text) {
  await page.locator('#send_textarea').fill(text);
  const target = await page.evaluate(() => {
    const rect=document.querySelector('#send_but').getBoundingClientRect();
    const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
    if(!document.elementFromPoint(x,y)?.closest('#living-japan-open'))return null;
    return {x,y,toX:innerWidth-28,toY:Math.round(innerHeight*.35)};
  });
  if(!target)return null;
  const {x,y,toX,toY}=target;
  const client=await page.context().newCDPSession(page);
  try{
    await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    for(let i=1;i<=8;i++)await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(toX-x)*i/8,y:y+(toY-y)*i/8}]});
    await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }finally{await client.detach();}
  await page.waitForFunction(()=>{const r=document.querySelector('#send_but').getBoundingClientRect();return !!document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('#send_but');},undefined,{timeout:6000});
  return {from:[x,y],to:[toX,toY]};
}
module.exports=async ({page,actions})=>{
 if(layout==='portrait')await page.setViewportSize({width:760,height:1000});
 const version=(await(await fetch('http://127.0.0.1:8964/scripts/extensions/third-party/Living-Japan/manifest.json')).json()).version;
 const report={version,layout,viewport:page.viewportSize(),themes:[],errors:[]};
 const save=()=>fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n');
 const alias=await page.evaluate(async()=>{
   const b=await LivingJapanReady,r=b.session.runtime,d=await r.readPlaceEdit(null,{isNew:true,parentId:'0BLE3'});
   await r.savePlaceEdit(d.id,{isNew:true,fields:{name:'东仪宅',searchAliases:['东仪家'],type:'一户建',typeId:'in.living-work.housing-interior.ikkodate',
     parentId:'0BLE3',coordinates:{longitude:139.655,latitude:35.563},summary:'元住吉住宅街的家。'}});
   return d.id;
 });
 for(const theme of ['day','night']){
  await actions.close();await page.evaluate(async theme=>{const b=await LivingJapanReady;await b.store.update(d=>{(d.extensionUi||={}).theme=theme;return d;});},theme);
  const frame=await actions.open();
  await frame.waitForFunction(t=>document.body.dataset.theme===t,theme,{timeout:10000});
  const block={theme,rows:[]};report.themes.push(block);
  for(const [name,text,settings] of cases){
    try{
      await actions.newChat({historyDepth:2,masterEnabled:true,...settings});
      if(layout==='mobile'){
        const drag=await freeMobileSendButton(page,text);
        if(drag)(block.birdDrags||=[]).push({beforeCase:name,...drag});
      }
      const {actual,events,outgoing,durationMs}=await actions.send(text,'他们记下眼前的街景。');
      const d=actual.diagnostics,pipe=d.materialPipeline||{},section=d.livingAreaExpansion?.sections?.find(r=>r.layer==='in');
      const f=await actions.open(),visible=await assertDialogRecord(f,'actual',actual.prompt);
      const focus=d.placeMatch?.directPlaceIds||[],selected=section?.outputIds||[];
      const entities=await f.evaluate(async ids=>Promise.all(ids.map(async id=>{const e=await LivingJapanView.ui.bridge.catalog.resolve(id);
        return [id,e?.name,e?.materialTypeId||e?.typeId||'',e?.chainBrand||''];})),[...new Set([...focus,...selected])]);
      const byId=new Map(entities.map(r=>[r[0],r])), categories=selected.map(id=>byId.get(id)[2]),names=focus.map(id=>byId.get(id));
      const fallback=(pipe.selected||[]).filter(e=>e.genericFallback).map(e=>({id:e.packageId,category:e.categoryId,layer:e.layer}));
      const triggers=[...new Set((pipe.keywordMatches||[]).map(e=>e.trigger))];
      const observed=await f.evaluate(()=>({layout:document.body.dataset.layout,theme:document.body.dataset.theme}));
      const rec={name,text,focus:names,rendered:observed,selected:selected.length,eligible:section?.eligibleCount||0,linked:section?.linkedCount||0,
        streets:streets.map(id=>selected.includes(id)),ramen:categories.filter(x=>x===ramen).length,baths:categories.filter(x=>x===bath).length,
        triggers,fallback,diagnosticRows:visible.rows.length,transmittedMatches:outgoing.match(/<background_element>[\s\S]*?<\/background_element>/)?.[0]===actual.prompt,
        visiblePromptMatches:actual.prompt===visible.prompt,promptChars:actual.prompt.length,promptSha256:hash(actual.prompt),sendMs:durationMs,events:events.map(e=>e.name)};
      block.rows.push(rec);save();
      assert.equal(observed.theme,theme);assert(rec.transmittedMatches && rec.visiblePromptMatches);
      assert(rec.events.includes('GENERATE_AFTER_DATA') && rec.events.includes('MESSAGE_RECEIVED'));
      if(name==='parenthetical'){assert.deepEqual(focus,[alias]);assert.equal(fallback.length,0);}
      else if(name==='chain'){assert.equal(focus.length,1);assert.notEqual(focus[0],'0BL0X');assert.match(names[0].slice(1).join('/'),/罗森|lawson|ローソン/i);}
      else assert.deepEqual(focus,['0BL0X']);
      if(name==='venues'){assert.deepEqual(new Set(triggers),new Set(['一户建','钱汤','拉面店']));assert(rec.ramen>0 && rec.baths>0);
        assert.equal(fallback.length,2);assert(fallback.every(e=>visible.rows.some(row=>row.id===e.id)));}
      if(name==='limited')assert(selected.length<=6 && rec.ramen===0 && rec.baths===0);
      if(name==='all'){assert.deepEqual(rec.streets,[true,true]);assert(rec.linked>8 && selected.length<=25);}
      if(name==='areas'){assert.deepEqual(rec.streets,[false,false]);assert.equal(rec.linked,8);}
      if(name==='off'){assert.deepEqual(selected,[]);assert.equal(rec.linked,0);}
      console.log(layout,theme,name,focus,selected.length);
    }catch(error){report.errors.push({theme,name,detail:error.message});save();console.error(layout,theme,name,error.message);}
  }
 }
 assert.deepEqual(report.errors,[]);return {reportFile:file};
};
