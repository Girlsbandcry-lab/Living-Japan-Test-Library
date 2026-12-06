'use strict';
const assert = require('node:assert/strict');
module.exports = async ({
  f,
  press,
  loc,
  settings,
  check,
  preview,
  pause,
  opts,
  change,
  input,
  fold,
  settingData,
  layout,
}) => {
  const favorite = () => settings('favorites');
  const num = (k, v) => input('[data-place-expansion="' + k + '"]', v);
  const field = (k) => loc('[data-place-expansion="' + k + '"]');
  const bool = async (k, v) => {
    await field(k).setChecked(v);
    await pause(150);
  };
  const newSave = async () => {
    const b = loc('[data-settings-action="save-all"]');
    if (await b.count()) {
      await b.click();
      await pause(250);
    }
  };
  const expanded = async () => {
    await favorite();
    await fold('expansion');
  };
  const quotas = async () => {
    await favorite();
    await fold('quotas');
  };
  const lastOutput = async () => {
    const probe = await preview(),
      d = await f.evaluate(() => {
        const r = LivingJapanView.ui.bridge.session.runtime.getLastPreview();
        return {
          lines: r.prompt
            .split('\n')
            .filter((l) => /下属|同级|邻近|未列|银座|三越/.test(l))
            .slice(0, 12)
            .map((x) => x.slice(0, 185)),
          layers: Object.keys(r.diagnostics?.channels || {}),
          matched: r.diagnostics?.placeMatch?.primary?.name || r.diagnostics?.focusPlace?.name || null,
        };
      });
    return {hash: probe.hash, chars: probe.length, packages: probe.ids.length, ...d};
  };
  await check('实设四个常用槽、从地图点击使用、清空', async () => {
    await favorite();
    const target = '银座三越',
      rows = [];
    for (let i = 0; i < 4; i++) {
      const name = loc('[data-favorite-index="' + i + '"][data-favorite-field="name"]');
      await name.fill(target);
      const hit = f
        .locator('[data-favorite-choice]')
        .filter({has: f.getByText(target, {exact: true})})
        .first();
      await hit.click({timeout: 18000});
      await input('[data-favorite-index="' + i + '"][data-favorite-field="displayName"]', '测试' + (i + 1));
      rows.push(await loc('#lj-favorite-hint-' + i).innerText());
    }
    await newSave();
    const saved = await f.evaluate(() =>
      LivingJapanView.ui.bridge.store
        .read()
        .extensionUi.favorites.map(({displayName, name, entityId}) => ({displayName, name, entityId}))
    );
    assert(saved.every((x) => x.entityId === '0484Z'));
    await press('[data-go="map"]');
    const slots = await f.locator('.fav7 button:visible,.fav button:visible').allTextContents();
    let btn = f.locator('.fav7 button:visible,.fav button:visible').filter({hasText: '测试1'}).first();
    await btn.click();
    await pause(500);
    const selected = await f.evaluate(() => LivingJapanView.ui.state.selectedId);
    assert.equal(selected, '0484Z');
    await favorite();
    await press('[data-settings-action="favorite-clear"][data-index="1"]');
    await newSave();
    await press('[data-settings-action="favorite-current"][data-index="1"]');
    await newSave();
    const restored = await f.evaluate(
      () => LivingJapanView.ui.bridge.store.read().extensionUi.favorites[1].entityId
    );
    assert.equal(restored, '0484Z');
    return {rows, saved, slots, selected, restored};
  });
  await check('全部隐藏与恢复时的真实画布和读词输出', async () => {
    const result = [];
    for (const action of ['show', 'hide', 'show']) {
      await favorite();
      await fold('map');
      await press('[data-map-point-all="' + action + '"]');
      await pause(500);
      await press('[data-go="map"]');
      await pause(800);
      const snapshot = await f.evaluate(() => {
        const fr = window.__settingsCanvas;
        return (
          fr && {
            center: fr.view.center,
            scale: fr.view.scale,
            mode: fr.view.mode,
            ids: fr.names.map((x) => x.id),
            classes: [...new Set(fr.names.flatMap((x) => x.categories))],
          }
        );
      });
      assert(snapshot);
      const output = await lastOutput();
      result.push({
        action,
        count: snapshot.ids.length,
        examples: snapshot.ids.slice(0, 6),
        center: snapshot.center,
        scale: snapshot.scale,
        classes: snapshot.classes,
        output: output.hash,
      });
    }
    assert(result[0].count >= result[1].count && result[2].count >= result[1].count);
    return result;
  });
  await check('按名额改变实际注入的楼内清单', async () => {
    await expanded();
    await change('[data-place-expansion="members"]', 'all');
    await bool('onlyIntroducedOrFavorite', false);
    await bool('memberSceneQuotas', false);
    await bool('showOmitted', true);
    await num('memberPerCategory', 12);
    const rows = [];
    for (const v of [0, 1, 3, 9]) {
      await expanded();
      await num('memberLimit', v);
      await num('memberSummaries', Math.min(v, 2));
      rows.push({limit: v, ...(await lastOutput())});
    }
    assert(rows[0].hash !== rows.at(-1).hash, '楼内名额0和9在此镜未产出不同结果');
    return rows;
  });
  await check('关闭同级、均匀名额与抽样方式在实际名单的区别', async () => {
    const rows = [];
    await expanded();
    await bool('onlyIntroducedOrFavorite', false);
    await bool('containerPeers', true);
    await bool('memberSceneQuotas', true);
    for (const quota of [0, 1, 4]) {
      await quotas();
      await change('[data-quota-field="peerQuotaScene"]', 'uniform');
      await input('[data-quota-field="peerUniformQuota"]', quota);
      await expanded();
      await bool('peers', true);
      await num('peerLimit', 10);
      rows.push({quota, ...(await lastOutput())});
    }
    await expanded();
    await bool('peers', false);
    rows.push({peers: false, ...(await lastOutput())});
    return rows;
  });
  await check('分类检索、整组批量名额、恢复默认以及个人方案生命周期', async () => {
    await quotas();
    const group = loc('[data-quota-group]'),
      gid = await group.getAttribute('data-quota-group');
    await group.fill('3');
    await group.press('Enter');
    await f.waitForFunction(
      () => {
        const nums = [...document.querySelectorAll('[data-peer-place-quota]')].filter((n) => n.offsetWidth);
        return nums.length && nums.every((n) => Number(n.value) === 3);
      },
      null,
      {timeout: 6000}
    );
    const q = await f.locator('[data-peer-place-quota]:visible').evaluateAll((ns) => ns.map((n) => +n.value));
    assert(q.every((x) => x === 3));
    const reset = loc('[data-quota-restore="' + gid + '"]');
    if (await reset.count()) await reset.click();
    const search = loc('[data-quota-card-search]');
    await search.fill('医院');
    const matches = await f.locator('[data-peer-place-quota]:visible').count();
    await press('[data-cat-card="quotas"][data-map-point-clear-search]');
    await press('[data-quota-manager]');
    const dialog = loc('dialog[open]');
    await dialog.locator('[name=name]').fill('测试雨天');
    await dialog.locator('form button').click();
    let row = dialog
      .locator('[data-profile]')
      .filter({has: f.locator('input[value="测试雨天"]')})
      .first();
    await row.waitFor({timeout: 7000});
    const id = await row.getAttribute('data-profile');
    row = dialog.locator('[data-profile="' + id + '"]');
    await row.locator('input').fill('测试夜晚');
    await row.locator('[data-profile-action="rename"]').click();
    await pause();
    await row.locator('[data-profile-action="overwrite"]').click();
    await pause();
    if (await row.locator('[data-profile-action="use"]').count())
      await row.locator('[data-profile-action="use"]').click();
    const st = await settingData();
    const name = st.peerQuotaProfiles.find((p) => p.id === id)?.name;
    await row.locator('[data-profile-action="delete"]').click();
    await pause();
    const gone = !(await settingData()).peerQuotaProfiles.some((p) => p.id === id);
    await press('[data-quota-close]');
    assert(name === '测试夜晚' && gone);
    return {group: gid, changed: q.length, queryMatches: matches, profile: {id, name, removed: gone}};
  });
};
