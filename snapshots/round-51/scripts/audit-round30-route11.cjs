'use strict';
const fs=require('node:fs'),path=require('node:path'),h=require('./full-flow-map-check.cjs');
const after=process.argv.includes('--after');
const dir=path.join(__dirname,'../docs/轮次交接/assets/round30/11');
(async()=>{
  await h.boot('desktop');
  const result={};
  const installed=path.resolve(__dirname,'../../测试/8964-空白SillyTavern-1.19.0/data/default-user/extensions/Living-Japan/manifest.json');
  const version=JSON.parse(fs.readFileSync(installed,'utf8')).version;
  if(version!==(after?'20261202.11':'20261202.10'))throw Error('安装版本与所选前后对照不符');
  result.version=version;
  const query='2021年 11月20日 下午5点 大雪\n<!--traffic info： 从 东京都 港区 虎之门之丘周边 虎之门 升本处出发 驾车（或出租），至 东京都 中央区 银座八丁目 博品馆TOY PARK银座本店（目的地），所需时间约7分钟 -->';
  await h.page.locator('#send_textarea').fill(query);
  await h.f.locator('#settingsButton:visible,.tools7 button[title="设置"]:visible').first().click();
  await h.f.locator('[data-lj-settings-tab="favorites"]:visible').first().click();
  const fold=h.f.locator('[data-settings-card="expansion"]');
  if(!await fold.evaluate(n=>n.open))await fold.locator('summary').click();
  for(const key of ['containerPeers','peers','showOmitted','parentPeersEnabled','grandparentPeersEnabled','outerAreaEnabled','onlyIntroducedOrFavorite']){
    const c=fold.locator('[data-place-expansion="'+key+'"]');
    if(!await c.isChecked()){await c.check();await h.f.waitForFunction(k=>LivingJapanView.ui.engine.normalizeSettings(LivingJapanView.ui.bridge.store.read().livingJapanSettings).placeExpansion[k]===true,key);}
  }
  result.sample=await h.page.evaluate(async()=>{
    const b=await window.LivingJapanReady;const r=await b.session.preview();
    return {prompt:r.prompt,focus:r.diagnostics.placeMatch.directPlaceIds,sections:r.diagnostics.livingAreaExpansion.sections,contexts:r.diagnostics.livingAreaExpansion.outputContexts};
  });
  result.issues={emptyTitle:/^- 下辖地点：\s*\n(?:还有|\s*- 还有)/m.test(result.sample.prompt),omissions:(result.sample.prompt.match(/还有未列出的地点。/g)||[]).length,uncollapsedEmptyUpper:/^### 【京桥地域】[^\n]*\n*(?=\n#|$)/m.test(result.sample.prompt)};
  fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,after?'修后-博品馆.json':'修前-博品馆.json'),JSON.stringify(result,null,2)+'\n');
  console.log(result.issues,result.sample.focus);
  if(after && (result.issues.emptyTitle || result.issues.uncollapsedEmptyUpper))throw Error('实际背景中仍有空标题');
})().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>h.close());
