'use strict';
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
async function check({out, page, f, aim, setFull, layout}) {
  const A = '085IB',
    B = '085K2',
    C = '085UC',
    ids = [A, B, C],
    canvas = f.locator('.lj-map-surface canvas:visible').first();
  const rows = () =>
    f.locator('.lj-map-pick-list:visible .lj-map-pick-row').evaluateAll((ns) => ns.map((n) => n.dataset.id));
  const snap = () =>
    f.evaluate((ids) => {
      const s = __memberMap();
      return {
        scale: s.view.scale,
        mode: s.view.mode,
        selected: s.view.selectedId,
        route: s.route,
        markers: s.markers.filter((m) => ids.includes(m.id)),
        labels: (window.__roleLabels || []).filter((l) => ids.includes(l.id)),
        groups: s.groups.filter((g) => g.ids.some((i) => ids.includes(i))),
      };
    }, ids);
  const center = await f.evaluate((id) => __memberXY(id), A);
  const camera = (scale, mode = 'ultra') => aim({scale, mode, center});
  async function tap(p) {
    const b = await canvas.boundingBox(),
      w = await f.evaluate(() => __memberMap().w),
      x = b.x + (p.x * b.width) / w,
      y = b.y + (p.y * b.width) / w;
    if (layout === 'mobile') await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await page.waitForTimeout(170);
  }
  async function close() {
    const b = f.locator('.lj-map-pick-list:visible .lj-map-pick-close');
    if (await b.count()) await b.click();
  }
  async function group(part = 'circle') {
    const s = await snap();
    const a = s.markers.find((m) => m.id === A) || s.markers[0],
      g = s.groups.find((g) => ids.every((id) => g.ids.includes(id)));
    const l = s.labels.find((l) => l.id === (a?.id || A));
    const p =
      part === 'name' ? {x: l.right - 3, y: (l.top + l.bottom) / 2} : part === 'badge' ? a?.badge : a || g;
    assert.ok(p, JSON.stringify(s));
    await tap(p);
    return rows();
  }
  async function choose(id) {
    const n = f.locator('.lj-map-pick-list:visible [data-focus-key="entity-' + id + '"]');
    await n.click();
    await f.waitForFunction((id) => __memberMap().view.selectedId === id, id);
  }
  const dock = '[data-lj-map="collapse-card"]:visible,[data-lj-map="collapse-dock"]:visible';
  async function star() {
    const b = f.locator('[data-lj-map="toggle-favorite"]:visible').first();
    if (!(await b.count())) await f.locator(dock).first().click();
    await b.click();
    await page.waitForTimeout(260);
  }
  const report = {};
  const fixed = process.argv.includes('--role-fixed');
  await setFull(true);
  await camera(620);
  await group();
  await choose(A);
  await star();
  for (const scale of [72, 155]) {
    if ((await snap()).route.some(Boolean)) {
      const clear = f.locator('[data-lj-map="clear-route"]:visible').first();
      if (!(await clear.count())) await f.locator(dock).first().click();
      await clear.click();
    }
    await camera(scale);
    await group();
    await choose(B);
    await camera(scale);
    report['selected' + scale] = await snap();
    for (const role of ['origin', 'destination']) {
      await group();
      await f
        .locator('.lj-map-pick-list:visible [data-row-id="' + B + '"][data-list-endpoint="' + role + '"]')
        .click();
      await close();
      await camera(scale);
      report[role + scale] = await snap();
    }
    if (fixed) {
      await group();
      await choose(A);
      await camera(scale);
      for (const [id, role] of [
        [B, 'origin'],
        [C, 'destination'],
      ]) {
        await group();
        await f
          .locator('.lj-map-pick-list:visible [data-row-id="' + id + '"][data-list-endpoint="' + role + '"]')
          .click();
        await close();
      }
      await camera(scale);
      const state = await snap(),
        hits = {};
      for (const part of ['circle', 'badge', 'name']) {
        hits[part] = await group(part);
        await close();
      }
      for (const label of state.labels) {
        await tap({x: label.right - 3, y: (label.top + label.bottom) / 2});
        hits['末端 ' + label.text] = await rows();
        await close();
      }
      report['splitEndpoints' + scale] = {state, hits};
    }
  }
  await camera(620);
  await group();
  await choose(B);
  await star();
  const clear = f.locator('[data-lj-map="clear-route"]:visible').first();
  if (!(await clear.count())) await f.locator(dock).first().click();
  if (await clear.count()) await clear.click();
  await tap(await f.evaluate(() => __memberBlank()));
  for (const scale of [72, 155]) {
    await camera(scale, 'detail');
    const baseline = await snap();
    const circle = await group();
    await close();
    await camera(scale, 'detail');
    const name = await group('name');
    await close();
    report['twoFavoritesDetail' + scale] = {baseline, circle, name};
  }
  await camera(620);
  await group();
  await choose(B);
  await star();
  await camera(620);
  await group();
  await choose(A);
  await star();
  await camera(620);
  await group();
  await f.locator('.lj-map-pick-list:visible [data-row-id="' + B + '"][data-list-endpoint="origin"]').click();
  await close();
  await camera(620);
  await group();
  await choose(C);
  await camera(620);
  report.neutralActive = await snap();
  fs.mkdirSync(out, {recursive: true});
  fs.writeFileSync(
    path.join(
      out,
      '同址组路线与选材入口-' +
        (fixed ? '修后' : '修前') +
        (layout === 'desktop' ? '' : '-' + layout) +
        '.json'
    ),
    JSON.stringify(report, null, 2)
  );
  if (fixed) {
    for (const scale of [72, 155]) {
      for (const [key, role] of [
        ['origin', '起点'],
        ['destination', '终点'],
      ])
        assert.ok(report[key + scale].labels.some((l) => l.text.includes(role + ' · little 新宿')));
      const detail = report['twoFavoritesDetail' + scale];
      assert.deepEqual(detail.circle, [A, B]);
      assert.deepEqual(detail.name, [A, B]);
      const pair = report['splitEndpoints' + scale];
      assert.deepEqual(pair.state.route, [B, C]);
      assert.equal(pair.state.selected, A);
      for (const rows of Object.values(pair.hits)) assert.deepEqual(rows, [A, B, C]);
      const shown = pair.state.labels.map((l) => l.text).join(' / ');
      assert.ok(
        shown.includes('起点 · little 新宿') && shown.includes('终点 · QB House') && shown.includes('·3处')
      );
    }
    assert.ok(report.neutralActive.groups.some((g) => g.chip && g.count === 3));
    assert.ok(report.neutralActive.labels.some((l) => l.text.includes('起点 · little 新宿')));
  }
}
module.exports = {check};
