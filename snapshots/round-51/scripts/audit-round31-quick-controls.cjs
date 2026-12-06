'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const layout = process.argv[2] || 'desktop';
const cases = {
  desktop: ['横版', '04CL6', '东京都 中央区 银座八丁目 博品馆TOY PARK银座本店'],
  portrait: ['电脑竖版', '07TL8', '东京都 涩谷区 宇田川町一带 涩谷PARCO Nintendo TOKYO'],
  mobile: ['手机', '02XG0', '千叶县 成田市 成田机场场区 成田国际空港 成田国际机场第2航站楼 成田国际机场卫星楼 成田国际机场第2航站楼卫星楼 3F BlueSky Miso Kitchen'],
};
assert.ok(cases[layout], '请选择 desktop / portrait / mobile');
const [layoutName, placeId, address] = cases[layout];
const root = path.resolve(__dirname, '..');
const evidence = path.join(root, 'docs/轮次交接/assets/round31/P1');
const target = path.join(evidence, layoutName + '-档位配额与实发.json');
const formats = ['background', 'brief', 'standard', 'detailed', 'guided'];
const scenes = ['daily', 'shopping', 'band', 'night', 'walk', 'school', 'minimal', 'uniform'];
const promptInput = '2021年11月20日下午5点，大雪。今天来到' + address + '。';
const expectedEvents = ['GENERATION_AFTER_COMMANDS', 'MESSAGE_SENT', 'GENERATE_AFTER_DATA', 'MESSAGE_RECEIVED', 'GENERATION_ENDED'];

async function inspectHost({ page, actions }) {
  if (layout === 'portrait') await page.setViewportSize({ width: 760, height: 1000 });
  await actions.newChat({
    historyDepth: 0, wrapperMode: 'background', peerQuotaScene: 'daily', peerSelectionMode: 'fixed',
    placeExpansion: { peers: true, containerPeers: true, members: 'all', onlyIntroducedOrFavorite: false, memberSceneQuotas: true, peerLimit: 12 },
  });
  const wrappers = JSON.parse(fs.readFileSync(path.join(root, 'data/empty-runtime.json'), 'utf8')).wrappers;
  const record = { layout, address, input: promptInput, method: '8964临时聊天、酒馆生成前事件与宏、本地接收最终发出的文本。四次输入相同，使用固定抽选。', sends: [], screens: [] };
  const persist = () => fs.writeFileSync(target, JSON.stringify(record, null, 2) + '\n');
  let frame = await actions.open();
  const visible = selector => frame.locator(selector).filter({ visible: true }).first();
  const state = () => page.evaluate(async () => {
    const b = await LivingJapanReady;
    return b.session.engine.normalizeSettings(b.store.read().livingJapanSettings);
  });
  const waitSaved = (key, value) => page.waitForFunction(([key, expected]) =>
    window.LivingJapanBridge.store.read().livingJapanSettings?.[key] === expected, [key, value], { timeout: 12000 });
  const header = () => visible('[data-quick-controls-toggle]');
  const select = () => visible('select[aria-label="周边倾向"]');
  async function expectField(selector, value) {
    const began = Date.now();
    await frame.waitForFunction(([selector, value]) => [...document.querySelectorAll(selector)].some(el => el.getClientRects().length && el.value === value), [selector, value], { timeout: 5000 });
    return Date.now() - began;
  }
  async function quick() {
    if (!await select().count()) await header().click();
    await select().waitFor();
  }
  async function dismiss() {
    if (!await select().count()) return;
    await select().press('Escape');
    await frame.locator('select[aria-label="周边倾向"]:visible').waitFor({ state: 'hidden', timeout: 5000 });
  }
  async function scene(id) {
    await quick();
    await select().selectOption(id);
    await waitSaved('peerQuotaScene', id);
    assert.equal(await select().inputValue(), id, '切换方案后菜单仍保持展开');
  }
  async function settings(tab) {
    await dismiss();
    if (!await visible('[data-lj-settings-tab="common"]').count())
      await visible('#settingsButton,.tools7 button[title="设置"]').click();
    await visible('[data-lj-settings-tab="' + tab + '"]').click();
  }
  async function quotaPage() {
    await settings('favorites');
    const card = frame.locator('details[data-settings-card="quotas"]');
    if (!await card.evaluate(node => node.open)) await card.locator('summary').first().click();
  }
  async function send(scenario) {
    await dismiss();
    const saved = await state();
    if (layout === 'mobile') {
      await actions.close();
      await page.locator('#send_textarea').fill(promptInput);
      await page.locator('#send_but').waitFor({state:'visible'});
      const covered = await page.locator('#send_but').evaluate(el => {
        const rect = el.getBoundingClientRect(), x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
        const hit = document.elementFromPoint(x, y);
        return hit?.closest('#living-japan-floating-control') ? {x,y} : null;
      });
      if (covered) {
        const ball = await page.locator('#living-japan-open').boundingBox();
        const x = Math.min(ball.x + ball.width / 2, page.viewportSize().width - 5), y = ball.y + ball.height / 2, to = Math.round(y * 0.42);
        console.log('移开遮住发送键的手机浮球', {covered,ball,x,y,to});
        const touch = await page.context().newCDPSession(page);
        try {
          await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
          for (let step=1;step<=8;step++) await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+(to-y)*step/8}]});
          await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        } finally { await touch.detach(); }
        await page.waitForFunction(() => {
          const el=document.querySelector('#send_but'), b=el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
        }, null, {timeout:4500});
        record.movedLauncher = {covered, from:{x,y}, to:{x,y:to}, note:'手机尺寸浮球占住酒馆发送键，触摸上移后再点击发送。'};
      }
    }
    let sent;
    try {
      sent = await actions.send(promptInput, '记录完成，他们继续散步。');
    } catch (error) {
      console.log('发送前页面', await frame.evaluate(() => ({
        visibleDialogs: [...document.querySelectorAll('dialog[open], [role="dialog"]')].filter(e => e.getClientRects().length).map(e => e.innerText.slice(0,350)),
        closeTargets:[...document.querySelectorAll('[title="关闭"], #closeButton')].filter(e=>e.getClientRects().length).map(e=>e.outerHTML.slice(0,250)),
        savebars:[...document.querySelectorAll('#ljSettingsSaveBar, .lj-settings-float-save')].filter(e=>e.getClientRects().length).map(e=>e.innerText.slice(0,150)),
      })));
      throw error;
    }
    const actual = sent.actual;
    assert.deepEqual(sent.events.map(event => event.name), expectedEvents);
    assert.equal(actual.status, 'expanded');
    assert.deepEqual(actual.diagnostics.placeMatch.directPlaceIds, [placeId]);
    const match = sent.outgoing.match(/<background_element>[\s\S]*?<\/background_element>/);
    assert.equal(match?.[0], actual.prompt, '本地接收的酒馆最终文本与扩展实际记录逐字一致');
    const text = match[0];
    assert.ok(text.startsWith('<background_element>\n\n> ' + wrappers.guided.top + '\n\n<material>'));
    assert.ok(text.endsWith('</material>\n\n> ' + wrappers.guided.bottom + '\n\n</background_element>'));
    const sections = actual.diagnostics.livingAreaExpansion.sections.filter(s => s.sourceId === placeId && ['in','out'].includes(s.layer)).map(s => ({
      layer: s.layer, candidates: s.totalCandidateCount, selectedIds: s.outputIds || [], reason: s.hiddenReason,
    }));
    const nearby = sections.find(s => s.layer === 'out');
    assert.ok(nearby && nearby.candidates > 0, '地点必须有可选附近场所');
    const custom = saved.peerQuotaScene.startsWith('personal-');
    assert.equal(custom, scenario === '个人零名额');
    assert.equal(Boolean(nearby.selectedIds.length), !custom, '个人全零与内置方案应产生不同名单');
    assert.equal(text.includes('- 附近场所：'), !custom);
    const peerGroups = actual.diagnostics.livingAreaExpansion.peerSelections.filter(s => s.parentId.startsWith('out:' + placeId + ':'))
      .flatMap(s => s.groups.map(g => ({ category: g.categoryId, quota: g.quota, candidates: g.candidateIds.length, selected: g.selectedIds.length })));
    const entry = { scenario, peerGroups, scene: saved.peerQuotaScene, mode: saved.wrapperMode, sections, events: sent.events.map(e => e.name),
      elapsedMs: sent.durationMs, intercepted: true, hash: createHash('sha256').update(text).digest('hex'), background: text };
    record.sends.push(entry);
    persist();
    frame = await actions.open();
    return entry;
  }
  async function shot(theme, profileId) {
    await settings('common');
    await visible('[data-settings-common="theme"]').selectOption(theme);
    await frame.waitForFunction(t => document.body.dataset.theme === t, theme);
    await frame.locator('.nav7 button,.top .nav [data-go]').filter({ hasText: '地图', visible: true }).first().click();
    await quick();
    const menu = visible('#lj-panel-quick-controls');
    assert.equal(await select().inputValue(), profileId);
    assert.equal(await visible('[data-wrapper-mode="guided"]').getAttribute('aria-checked'), 'true');
    await frame.locator('#ljRuntimeStatus:visible').waitFor({ state: 'hidden', timeout: 10000 });
    const name = layoutName + '-快捷档位-' + (theme === 'day' ? '日间' : '夜间') + '.png';
    await page.screenshot({ path: path.join(evidence, name) });
    record.screens.push({ name, theme, host: page.viewportSize(), frame: await frame.evaluate(() => [innerWidth, innerHeight]),
      menu: await menu.boundingBox(), header: await header().innerText() });
    persist();
  }

  const initialName = '行程略去附近';
  const newName = '仅写当前场所';
  await settings('reading');
  await quick();
  assert.deepEqual(await frame.locator('[data-wrapper-mode]:visible').evaluateAll(elems => elems.map(el => el.dataset.wrapperMode)), formats);
  assert.deepEqual(await select().locator('optgroup[label="内置场景"] option').evaluateAll(elems => elems.map(el => el.value)), scenes);
  assert.equal(await select().locator('optgroup[label="个人方案"]').count(), 0);
  await visible('[data-wrapper-mode="guided"]').click();
  await waitSaved('wrapperMode', 'guided');
  record.readingSyncMs = await expectField('[data-settings-reading="wrapperMode"]', 'guided');
  const first = await send('内置日常');
  await scene('uniform');
  await quotaPage();
  const uniform = visible('[data-quota-field="peerUniformQuota"]');
  await uniform.fill('0');
  await uniform.press('Tab');
  await waitSaved('peerUniformQuota', 0);
  await visible('[data-quota-manager]').click();
  const dialog = () => frame.locator('dialog.lj-quota-dialog:visible');
  await dialog().getByRole('textbox', { name: '新方案名称' }).fill(initialName);
  await dialog().getByRole('button', { name: '保存', exact: true }).click();
  const row = () => dialog().locator('[data-profile]');
  await row().waitFor({ timeout: 10000 });
  const profileId = await row().getAttribute('data-profile');
  await waitSaved('peerQuotaScene', profileId);
  await row().getByRole('textbox').fill(newName);
  await row().locator('[data-profile-action="rename"]').click();
  await page.waitForFunction(([id,name]) => window.LivingJapanBridge.store.read().livingJapanSettings.peerQuotaProfiles.some(p => p.id===id && p.name===name), [profileId,newName]);
  await dialog().locator('[data-quota-close]').click();
  await quick();
  assert.deepEqual(await select().locator('optgroup[label="个人方案"] option').allTextContents(), [newName]);
  const profile = (await state()).peerQuotaProfiles.find(v => v.id === profileId);
  assert.ok(Object.keys(profile.quotas).length && Object.values(profile.quotas).every(v => v === 0));
  record.profile = { name: newName, id: profileId, quotasCount: Object.keys(profile.quotas).length, initialName };
  await scene('daily');
  await expectField('[data-quota-field="peerQuotaScene"]', 'daily');
  await scene(profileId);
  await expectField('[data-quota-field="peerQuotaScene"]', profileId);
  for (const theme of ['day','night']) await shot(theme, profileId);
  await send('个人零名额');
  await quick();
  assert.equal(await select().inputValue(), profileId, '重开后仍用个人方案');
  await scene('daily');
  const restored = await send('恢复内置日常');
  const ids = receipt => receipt.sections.find(s => s.layer === 'out').selectedIds;
  const quotas = receipt => receipt.peerGroups.map(g => [g.category, g.quota, g.candidates]).sort();
  assert.ok(first.peerGroups.length && restored.peerGroups.length);
  assert.deepEqual(quotas(first), quotas(restored), '切回内置时每一类都恢复原名额和候选数');
  assert.equal(ids(first).length, ids(restored).length);
  const repeated = await send('保持日常再次发送');
  assert.deepEqual(ids(restored), ids(repeated), '没有变动配额时，固定抽选连续两次的名单一致');
  await quotaPage();
  await visible('[data-quota-manager]').click();
  await dialog().locator('[data-profile-action="delete"]').click();
  await row().waitFor({ state: 'hidden', timeout: 10000 });
  await dialog().locator('[data-quota-close]').click();
  await quick();
  assert.equal(await select().locator('optgroup[label="个人方案"]').count(), 0);
  const final = await state();
  assert.equal(final.wrapperMode, 'guided');
  assert.equal(final.peerQuotaScene, 'daily');
  assert.equal(final.peerQuotaProfiles.length, 0);
  record.result = '四次酒馆实发均通过。创建、改名、切换、重开、切回及删除个人方案均已核对。';
  persist();
  return { reportFile: target };
}
module.exports = inspectHost;
if (require.main === module) {
  fs.mkdirSync(evidence, { recursive: true });
  const result = spawnSync(process.execPath, [path.join(__dirname, 'audit-settings-runtime.cjs'), layout, 'round30-host'], {
    cwd: root, stdio: 'inherit', env: { ...process.env, LJ_ROUND30_DRIVER: __filename, LJ_ROUND30_PROOF: target },
  });
  process.exitCode = result.status ?? 1;
}
