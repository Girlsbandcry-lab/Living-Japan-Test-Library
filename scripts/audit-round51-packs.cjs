'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { run, workFrame, candidatePackFixture } = require('./audit-round48-host.cjs');
const { catalogUrl } = require('../data/region-pack-source.json');

const catalogFile = new URL(catalogUrl).pathname.split('/').at(-1);
const downloads = ['hokkaido', 'kinki', 'metro-reserve'];
const partial = ['tohoku', 'shikoku'];
const withBaseline = process.argv.includes('--baseline');
const parentOff = process.argv.includes('--parent-off');
const basePacks = parentOff ? ['common','metro','kanto'] : ['common','metro'];
const digest = data => createHash('sha256').update(data).digest('hex');

function preparePackIO(fixture, root) {
  assert(root, '请提供实际地区分支的 v2 包目录');
  const ids = withBaseline ? downloads : [...downloads, ...partial];
  const verified = candidatePackFixture(root, [...basePacks,...ids], catalogFile);
  const registry = JSON.parse(verified.registry);
  const catalogPath = path.join(root, catalogFile);
  const published = JSON.parse(fs.readFileSync(catalogPath));
  const remote = new Map([[catalogUrl,{path:catalogPath}]]);
  const writeChunks = new Set();
  for (const id of basePacks) {
    const installed = registry.packages[id].installed;
    const slot = published.packages.find(entry => entry.id === id);
    installed.manifestUrl = new URL(slot.manifestUrl,catalogUrl).href;
  }
  // The first download is a resume. All but one immutable block per selected package
  // are present as the real published bytes and only the missing blocks visit 8964's native write path.
  const shared = new Set(Object.values(registry.packages).flatMap((item,index,all)=>
    item.installed.manifest.chunks.map(c=>c.sha256).filter(hash=>all.some((other,i)=>i!==index && other.installed.manifest.chunks.some(c=>c.sha256===hash)))));
  for (const id of ids) {
    const installed = registry.packages[id].installed;
    const slot = published.packages.find(entry => entry.id === id);
    const manifestUrl = new URL(slot.manifestUrl,catalogUrl).href;
    remote.set(manifestUrl,{path:path.join(root,slot.manifestUrl)});
    const block = installed.manifest.chunks.filter(c=>!shared.has(c.sha256))
      .sort((a,b)=>a.bytes-b.bytes)[0];
    assert(block, id + ' 缺少独立测试块');
    const localName = 'living-japan-pack-'+block.sha256+'.json.gz', file = verified.entries.get(localName);
    assert.equal(digest(fs.readFileSync(file)),block.sha256);
    verified.entries.delete(localName);
    delete registry.chunks[block.sha256];
    writeChunks.add(block.sha256);
    remote.set(new URL(block.url,manifestUrl).href,{path:file,chunk:true,pack:id,bytes:block.bytes,
      ...(id === 'tohoku' && {status:503})});
    delete registry.packages[id];
  }
  fixture.registry = JSON.stringify(registry);
  fixture.entries = verified.entries;
  return {remote,writeChunks};
}

const action = (page,key) => page.locator('[data-pack-action="'+key+'"]');
const panel = page => page.locator('#living-japan-region-pack-panel');
const enable = (page,id) => action(page,'enable:'+id);
const state = page => page.evaluate(async () => (await LivingJapanReady).packManager.getState());

async function openPacks(page, focusId='metro') {
  await page.evaluate(async id => (await LivingJapanReady).openPackages({focusId:id}), focusId);
  await panel(page).waitFor({state:'visible'});
}

async function startBatch(page, click, ids) {
  for (const id of ids) await page.locator('[data-pack-select="'+id+'"]').check();
  await click(action(page,'download-selected'));
}

async function waited(page, layout, previous, expected) {
  if (expected) {
    await page.waitForFunction(target => window.round51PackMounts >= target, previous+expected, {timeout:60000});
    await workFrame(page,layout);
  }
  const observed = await page.evaluate(() => window.round51PackMounts) - previous;
  assert.equal(observed,expected,'Living Japan 重建次数超出预期');
  return observed;
}

async function awaitPackages(page, ids, active) {
  await page.waitForFunction(async ({ids,active}) => {
    const manager = (await LivingJapanReady).packManager;
    return ids.every(id=>{
      const item = manager.getState().packages[id];
      return item?.installed && (active === undefined || item.active === active);
    });
  }, {ids,active}, {timeout:90000});
}

async function runCases({page,layout,click,scene,report}) {
  await page.evaluate(() => {
    window.round51PackMounts = 0;
    new MutationObserver(entries => {
      for (const entry of entries) for (const node of entry.addedNodes)
        if (node.id === 'living-japan-viewport') window.round51PackMounts++;
    }).observe(document.body,{childList:true});
  });
  const mounts = () => page.evaluate(() => window.round51PackMounts);
  await openPacks(page);
  if (parentOff) {
    const before = await mounts();
    await click(enable(page,'metro'));
    if (!withBaseline) await click(action(page,'apply-enabled'));
    await awaitPackages(page,['metro'],false);
    await waited(page,layout,before,1);
    if (!withBaseline) await action(page,'apply-enabled').waitFor({state:'hidden'});
    assert.equal((await state(page)).packages.kanto.active,true);
  }
  if (withBaseline) {
    await scene('旧版批量下载后逐包点击才能启用', async () => {
      let before = await mounts();
      await startBatch(page,click,downloads);
      await awaitPackages(page,downloads,false);
      await action(page,'refresh').waitFor({state:'visible'});
      const downloadMounts = await waited(page,layout,before,0);
      before = await mounts();
      const manual = parentOff ? ['metro',...downloads] : downloads;
      for (const [index,id] of manual.entries()) {
        await click(enable(page,id));
        await awaitPackages(page,[id],true);
        await waited(page,layout,before,index+1);
      }
      return {downloadMounts,manualActivationMounts:await mounts()-before,targets:downloads.length,metroWasDisabled:parentOff};
    });
    return;
  }
  await scene('批量下载三包一次启用，含明确选择的街角储备', async () => {
    const before = await mounts();
    await startBatch(page,click,downloads);
    await awaitPackages(page,['metro',...downloads],true);
    const mountCount = await waited(page,layout,before,1);
    const blocks = report.packDownloads.filter(entry=>entry.status===200).map(entry=>entry.pack).sort();
    assert.deepEqual(blocks, [...downloads].sort());
    return {mountCount,active:downloads,downloadedBlocks:blocks.length,metroWasDisabled:parentOff};
  });
  await scene('多张已装卡片先暂选，点应用重建一次', async () => {
    const before = await mounts();
    await click(enable(page,'hokkaido'));
    await click(enable(page,'kinki'));
    assert.equal(await mounts(),before);
    assert.equal((await state(page)).packages.hokkaido.enabled,true);
    const apply = action(page,'apply-enabled');
    assert.equal(await apply.isVisible(),true);
    await click(apply);
    await awaitPackages(page,['hokkaido','kinki'],false);
    const mountCount = await waited(page,layout,before,1);
    await apply.waitFor({state:'hidden'});
    return {mountCount,toggles:2};
  });
  await scene('连续暂选后直接关闭，新的设置正常提交一次', async () => {
    const before = await mounts();
    await click(enable(page,'hokkaido'));
    await click(enable(page,'kinki'));
    await click(enable(page,'metro-reserve'));
    assert.equal(await mounts(),before);
    await click(action(page,'close'));
    await panel(page).waitFor({state:'hidden'});
    await awaitPackages(page,['hokkaido','kinki'],true);
    await awaitPackages(page,['metro-reserve'],false);
    return {mountCount:await waited(page,layout,before,1),toggles:3};
  });
  await scene('真实未保存地点编辑拒绝离开，保留待选开关',async () => {
    const before = await mounts();
    const frame = await workFrame(page,layout);
    const opened = await frame.evaluate(async ()=>{
      const {ui} = LivingJapanView;
      await ui.bridge.interfacePreferences?.setMode('author');
      return ui.placeEditor.open(await ui.bridge.catalog.browseNode('0BIGL'));
    });
    assert.equal(opened,true);
    const field = frame.locator('.lj-place-editor #lj-place-name:visible');
    await field.fill('Round 51 地区资料合批保护样例');
    assert.equal(await frame.evaluate(()=>LivingJapanView.ui.placeEditor.dirty()),true);
    await openPacks(page,'metro-reserve');
    await click(enable(page,'metro-reserve'));
    await click(action(page,'close'));
    const keep = frame.getByRole('button',{name:'继续编辑',exact:true}).last();
    await click(keep);
    await panel(page).waitFor({state:'visible'});
    await action(page,'apply-enabled').waitFor({state:'visible'});
    assert.equal((await state(page)).packages['metro-reserve'].enabled,false);
    const blockedMounts = await waited(page,layout,before,0);
    await click(action(page,'apply-enabled'));
    await click(frame.getByRole('button',{name:'放弃修改并离开',exact:true}).last());
    await awaitPackages(page,['metro-reserve'],true);
    const acceptedMounts = await waited(page,layout,before,1);
    return {blockedMounts,acceptedMounts,keptDraftUntilChoice:true};
  });
  await scene('一项下载失败，成功项单次生效且失败项可继续', async () => {
    const before = await mounts();
    await startBatch(page,click,partial);
    await awaitPackages(page,['shikoku'],true);
    const mountCount = await waited(page,layout,before,1);
    assert.equal((await state(page)).packages.tohoku.installed,undefined);
    const failedCard = page.locator('[data-pack-id="tohoku"] [data-pack-phase="tohoku"]');
    assert.match(await failedCard.innerText(),/503|未完成|重试/);
    assert.equal(await action(page,'install:tohoku').isEnabled(),true);
    assert(report.packDownloads.some(entry=>entry.pack==='tohoku' && entry.status===503));
    return {mountCount,completed:'shikoku',failed:'tohoku',retryVisible:true};
  });
}

run({layout:process.argv[2] || 'desktop',theme:process.argv[3] || 'day',
  kind:['round51-packs',withBaseline && 'baseline',parentOff && 'parent-off'].filter(Boolean).join('-'),
  runCases,expectedVersion:'20261206.4',expectedMetroVersion:'SDQ20261206.4',
  candidateCatalog:catalogFile,packIds:basePacks,preparePackIO})
  .catch(error=>{console.error(error);process.exitCode=1;});
