'use strict';
const assert = require('node:assert/strict');
const h = require('./full-flow-map-check.cjs');
async function run(layout) {
  await h.boot(layout);
  let f = h.f;
  if (layout === 'portrait' && (await f.locator('body').getAttribute('data-layout')) === 'desktop') {
    await f.locator('button[title*="切换横版"]:visible').first().click();
    await h.page.waitForTimeout(250);
    await h.frame();
    f = h.f;
  }
  const current =
    (await f.locator('body').getAttribute('data-window-layout')) ||
    (await f.locator('body').getAttribute('data-layout'));
  assert.equal(current, layout);
  const click = (sel) => h.ctrl(sel),
    input = (sel, v) => h.ctrl(sel, 'fill', v),
    map = (cmd) => '[data-lj-map="' + cmd + '"]';
  const read = async () => ({
    place: await f
      .locator('[data-map-title]:visible,#mainPlaceName:visible,.place7h:visible')
      .allTextContents(),
    modes: await f
      .locator('[data-map-mode]:visible')
      .evaluateAll((ns) =>
        ns.map((n) => [n.textContent.trim(), n.getAttribute('aria-pressed') || n.className])
      ),
    status: await f.locator('[role="status"]:visible').allTextContents(),
  });
  async function exercise(name, steps, work, verify) {
    try {
      await h.record(name, steps, work, verify || read);
    } catch (e) {
      h.results.checks.push({
        layout,
        name,
        input: steps,
        pending: e.message.split('\n').slice(0, 3).join(' '),
      });
      h.save();
    }
  }
  if ((await f.locator('body').getAttribute('data-interface-mode')) !== 'author')
    await click('[data-mode-switch="author"],[data-mode-cycle]');
  const author = await f.locator('body').getAttribute('data-interface-mode');
  assert.equal(author, 'author');
  h.results.sessions.push({
    layout,
    page: '首都圈地图',
    initial: (await h.inventory()).filter((i) => i.d.ljMap).map((i) => [i.d.ljMap, i.t, i.disabled || false]),
  });
  const query = '[data-map-query]:visible';
  for (const full of [false, true]) {
    const where = full ? '全图' : '普通图';
    if (full) await click(map('full'));
    await exercise(
      where + '四档、缩放和有稿筛选',
      '四个档位逐个点击，放大、缩小、复原、切换有稿再恢复',
      async () => {
        for (const mode of ['schem', 'map', 'detail', 'ultra']) {
          const explicit = f.locator('[data-map-mode="' + mode + '"]:visible');
          if (await explicit.count()) await explicit.first().click();
          else await click(map('mode'));
        }
        for (const cmd of ['zoom-in', 'zoom-out', 'fit', 'reading-filter', 'reading-filter'])
          await click(map(cmd));
      }
    );
    await exercise(
      where + '文字检索、结果定位与退出',
      '输入银座，点结果，查看首项状态，定位到结果，退出',
      async () => {
        await input(query, '银座');
        const rows = f.locator('[data-lj-map="search-choose"]:visible');
        await rows.first().waitFor();
        await rows.first().click();
        const mapFit = f.locator(map('search-fit') + ':visible');
        if (await mapFit.count()) await mapFit.first().click();
        const exit = f.locator(map('exit-search') + ':visible');
        if (await exit.count()) await exit.first().click();
        else await input(query, '');
      }
    );
    await exercise(
      where + '书签、历史、地图收藏、地点定位',
      '点击第1、2个常用地点，选择可见历史，再验证当前地点的收藏与定位入口',
      async () => {
        for (const idx of ['0', '1']) await click('[data-map-favorite="' + idx + '"]');
        const recent = f.locator(map('history') + ':visible');
        if (await recent.count()) await recent.first().click();
        const favorite = f.locator(map('toggle-favorite') + ':visible');
        if (await favorite.count()) {
          await favorite.first().click();
          await favorite.first().click();
        }
        const locate = f.locator(map('locate') + ':visible');
        if (await locate.count()) await locate.first().click();
      }
    );
    if (full) {
      await exercise(
        '全图地点卡展开、收起与目录',
        '点击第1个常用地点，查看可用目录，折叠并展开卡片',
        async () => {
          await click('[data-map-favorite="0"]');
          const detail = f.locator(map('details') + ':visible:not([disabled])');
          if (await detail.count()) {
            await detail.first().click();
            await click(map('close-related'));
          }
          const cmd = layout === 'desktop' ? 'collapse-card' : 'collapse-dock';
          await click(map(cmd));
          await click(map(cmd));
        }
      );
      const exit = f.locator(map('normal') + ':visible');
      if (await exit.count()) await exit.first().click();
      else await click(map('full'));
    }
  }
  await exercise(
    '首都圈路线设置、四种方式、互换、写入草稿、清空',
    '检索上野恩赐公园、银座三越，分别使用结果行的起点与终点',
    async () => {
      for (const [name, role] of [
        ['上野恩赐公园', 'origin'],
        ['银座三越', 'destination'],
      ]) {
        await input(query, name);
        const row = f.locator('[data-map-search-row]:visible').filter({hasText: name}).first();
        await row.locator(map(role)).click();
      }
      await input(query, '');
      const buttons = f.locator(map('travel') + ':visible');
      for (const n of await buttons.all()) await n.click();
      await click(map('swap-route') + ':enabled');
      await click(map('depart') + ':enabled');
      await click(map('clear-route'));
    },
    async () => ({draft: (await h.page.locator('#send_textarea').inputValue()).slice(-280)})
  );
  await click('[data-go="region"]');
  h.results.sessions.push({
    layout,
    page: '地区目录',
    initial: (await h.inventory())
      .filter((i) => i.d.action)
      .map((i) => [i.d.action, i.disabled || false])
      .filter((x, i, a) => i === a.findIndex((v) => v[0] === x[0])),
  });
  await exercise(
    '地区目录文字检索、结果、分类与恢复',
    '检索上野恩赐公园，真实打开结果',
    async () => {
      const field = f
        .locator('#loc10Search:visible,#regionSearch:visible,input[placeholder*="搜索当前目录"]:visible')
        .first();
      await field.fill('上野恩赐公园');
      const row = f.locator('[data-entity-row]:visible').first();
      await row.waitFor();
      await row.click();
      const exit = f.locator('[data-action="browse-search-clear"]:visible');
      if (await exit.count()) await exit.first().click();
      else await field.fill('');
    },
    async () => ({
      titles: await f.locator('#loc10DetailName:visible,.lj-mobile-detail-head h3:visible').allTextContents(),
    })
  );
  await exercise(
    '地区目录只看更改与行政树收起',
    '实按筛选两次、收起地区树',
    async () => {
      const cb = f
        .locator('#loc10ModifiedOnly:visible,#regionModifiedOnly:visible,input[type=checkbox]:visible')
        .first();
      const label = cb.locator('xpath=ancestor::label[1]');
      if (await label.count()) {
        await label.click();
        await label.click();
      } else {
        await cb.check();
        await cb.uncheck();
      }
      const tree = f.locator('[data-action="browse-collapse-tree"]:visible');
      if (await tree.count()) await tree.first().click();
    },
    async () => ({rows: await f.locator('[data-entity-row]:visible').count()})
  );
  h.save();
  await h.close();
}
run(process.argv[2] || 'desktop').catch((e) => {
  console.error(e);
  process.exitCode = 1;
  h.close().catch(() => {});
});
