'use strict';
const assert = require('node:assert/strict');
async function build(h, from = 0) {
  const q = h.f,
    click = (sel) => h.ctrl(sel),
    put = (sel, v) => h.ctrl(sel, 'fill', v);
  const rows = [
    ['巡验国', '国家', 'board-admin:country', '', 0.518, 0.476],
    ['巡验道', '州', 'board-admin:prefecture', '巡验国', 0.51, 0.5],
    ['巡验市', '市', 'board-admin:city', '巡验道', 0.5, 0.48],
    ['巡验县', '郡', 'board-admin:county', '巡验市', 0.48, 0.48],
    ['巡验区', '区', 'board-admin:ward', '巡验县', 0.49, 0.49],
    ['巡验大带', '跨站连片', 'ex.living-belt.large-belt.multi-station-belt', '巡验区', 0.503, 0.476],
    ['巡验小带', '双核连片', 'ex.living-belt.small-belt.dual-core-ittai', '巡验大带', 0.512, 0.485],
    ['巡验楼', '都市百货', 'in.complex-amenities.mall-building.department-store', '巡验小带', 0.516, 0.492],
    ['巡验店', '日式拉面', 'in.dining.noodles.ramen', '巡验楼', 0.524, 0.506],
  ];
  for (const [name, facet, type, parent, x, y] of rows.slice(from)) {
    await h.record(
      '韩国板块新建' + name,
      {name, type, parent},
      async () => {
        await click('[data-action="browse-add"]');
        await put('[data-place-field="name"]', name);
        await click('[data-place-edit="open-type-sheet"]');
        if (type.startsWith('board-admin')) await click('[data-type-section="board"]');
        else await put('[data-type-query]', facet);
        await click('[data-type-option="' + type + '"]');
        if (parent) {
          await put('[data-place-parent-query]', parent);
          await click('[data-place-edit="parent-search"]');
          await q.locator('[data-parent-options] button').filter({hasText: parent}).first().click();
        }
        if (name === '巡验店') {
          await put('[data-place-field="originalName"]', 'Original audit name');
          await put('[data-place-field="searchAliases"]', '巡验别称');
          await put('[data-place-field="fullNames"]', '巡验完整触发名');
          await click('[data-place-edit="tab"][data-tab="text"]');
          await put('[data-place-body]', '这是隔离测试使用的地点记录，用于验证保存和重开。');
          await click('[data-place-edit="tab"][data-tab="data"]');
        }
        await click('[data-place-edit="pick"]');
        const board = q.locator('.lj-board-viewport:visible').first();
        const size = await board.evaluate((n) => ({w: n.clientWidth, h: n.clientHeight}));
        await board.click({position: {x: size.w * x, y: size.h * y}});
        await click('[data-lj-map="pick-confirm"]');
        await click('[data-place-edit="save"]');
        await q.locator('.lj-place-editor:visible').waitFor({state: 'hidden'});
      },
      async () => {
        const title = await q
          .locator('#loc10DetailName:visible,.lj-mobile-detail-head h3:visible')
          .first()
          .innerText();
        assert.equal(title, name);
        await click('[data-action="browse-edit"]');
        const draft = q.locator('.lj-place-editor');
        const actual = {
          name: await draft.locator('[data-place-field="name"]').inputValue(),
          type: await draft.locator('[data-place-type]').inputValue(),
          details: (await draft.innerText())
            .split('直接上级（行政区或所属空间容器）')
            .at(-1)
            .split('查找')[0]
            .trim()
            .slice(0, 100),
          map: await draft.locator('.lj-place-coord-box').innerText(),
        };
        assert.equal(actual.name, name);
        assert.equal(actual.type, type);
        if (parent) assert.ok(actual.details.includes(parent), JSON.stringify(actual));
        await click('[data-place-edit="cancel"]');
        return actual;
      }
    );
  }
}
async function boards(h, layout) {
  let f = h.f;
  const tap = (sel) => h.ctrl(sel);
  async function manager() {
    await f.getByRole('button', {name: '设置', exact: true}).first().click();
    await tap('[data-lj-settings-tab="backup"]');
    await tap('[data-settings-action="region-packs"]');
    return h.page.locator('#living-japan-active-board:visible');
  }
  let select = await manager();
  const options = await select
    .locator('option')
    .evaluateAll((ns) => ns.map((n) => ({value: n.value, name: n.textContent})));
  for (const board of options
    .filter((n) => n.value.startsWith('modern-') || n.value.startsWith('history-'))
    .slice(0, process.argv.includes('--one-sheet') ? 1 : undefined)) {
    try {
      await select.selectOption(board.value);
      const apply = h.page.locator('[data-pack-action="switch-board"]:visible');
      if (await apply.isEnabled()) {
        await apply.click();
        await h.page.waitForTimeout(400);
      }
      await h.page.locator('[data-pack-action="close"]:visible').click();
      await h.frame();
      f = h.f;
      await tap('[data-go="map"]');
      const layer = f.locator('.lj-board-viewport:visible').first(),
        sheet = f.locator('[data-map-region]:visible').first();
      await layer.waitFor();
      const sheets = await sheet
        .locator('option')
        .evaluateAll((ns) => ns.map((n) => ({name: n.label, value: n.value})));
      const images = [];
      for (const item of sheets) {
        await sheet.selectOption(item.value);
        await layer.locator('canvas,svg,img').first().waitFor({state: 'attached'});
        await h.page.waitForTimeout(200);
        const image = await layer
          .locator('canvas,svg,img')
          .evaluateAll((ns) => ({
            nodes: ns
              .map((el) => ({kind: el.localName, width: Math.round(el.getBoundingClientRect().width)}))
              .filter((el) => el.width > 0),
          }));
        assert.ok(image.nodes.length, '可见底图为空 ' + item.name);
        async function openSource() {
          const link = layer.locator('a[href]'),
            target = await link.evaluate((n) => {
              const r = n.getBoundingClientRect();
              if (n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)))
                return {x: r.width / 2, y: r.height / 2};
              const centerNode = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              for (let x = 2; x < r.width; x += 5)
                for (let y = 2; y < r.height; y += 4)
                  if (n.contains(document.elementFromPoint(r.left + x, r.top + y)))
                    return {
                      x,
                      y,
                      centerCovered: centerNode?.outerHTML.slice(0, 165),
                      rect: [r.left, r.top, r.width, r.height],
                    };
              const covered = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              return {covered: covered?.outerHTML.slice(0, 140) || '窗口外'};
            });
          const result = {link: target};
          if (!target.covered) {
            const loaded = h.page
              .context()
              .waitForEvent('page', {timeout: 3000})
              .catch(() => null);
            if (layout === 'mobile') await link.tap({position: target});
            else await link.click({position: target});
            const original = await loaded;
            if (original) {
              await original.waitForLoadState('domcontentloaded');
              result.original = await original.evaluate(() => ({
                path: decodeURIComponent(location.pathname).split('/').slice(-2).join('/'),
                element: document.documentElement.localName,
                width:
                  document.querySelector('img')?.naturalWidth ||
                  document.documentElement.viewBox?.baseVal?.width ||
                  0,
              }));
              await original.close();
            } else result.original = {opened: false};
          }
          return result;
        }
        image.normal = await openSource();
        if (
          layout === 'mobile' &&
          board.value === 'modern-china-taiwan' &&
          process.argv.includes('--one-sheet')
        )
          await h.snap('手机-板块原图与下沿分隔条');
        await tap('[data-lj-map="full"]');
        image.full = await openSource();
        const exit = f.locator('[data-lj-map="normal"]:visible');
        if (await exit.count()) await exit.first().click();
        else await tap('[data-lj-map="full"]');
        await tap('[data-lj-map="zoom-in"]');
        await tap('[data-lj-map="fit"]');
        images.push({...item, ...image});
      }
      await tap('[data-go="region"]');
      const empty = await f.locator('[data-entity-row]:visible').count();
      h.results.checks.push({
        name: '板块原图、缩放复原与地区目录',
        layout,
        board: board.name,
        images,
        visibleDirectoryRows: empty,
      });
      h.save();
      select = await manager();
    } catch (e) {
      h.results.checks.push({name: '板块原图核查', board: board.name, error: e.message.slice(0, 270)});
      h.save();
      throw e;
    }
  }
}
async function editors(h, layout) {
  let f = h.f;
  const click = (sel) => h.ctrl(sel),
    rail = (key) => '[data-rail-' + key + ']',
    reader = (key) => '[data-reader="' + key + '"]';
  if (layout === 'portrait' && (await f.locator('body').getAttribute('data-layout')) === 'desktop') {
    await f.locator('button[title*="切换横版"]:visible').first().click();
    await h.page.waitForTimeout(350);
    await h.frame();
    f = h.f;
  }
  if ((await f.locator('body').getAttribute('data-interface-mode')) !== 'author')
    await click('[data-mode-switch="author"],[data-mode-cycle]');
  await h
    .record(
      '既有铁路线实选站段、检索站序、移除站点、取消并重开',
      {},
      async () => {
        await click('[data-lj-map="edit-rail-lines"]');
        const list = f.locator(rail('line'));
        await list.locator('option').nth(1).waitFor({state: 'attached', timeout: 25000});
        const choice = await list
          .locator('option')
          .evaluateAll(
            (ns) => ns.find((n) => /京急本线|山手线|中央线/.test(n.textContent))?.value || ns[1].value
          );
        await list.selectOption(choice);
        const sections = f.locator(rail('section'));
        if (await sections.count()) await sections.selectOption({index: 1});
        const stop = f.locator('.lj-rail-stop-name'),
          first = await stop.first().innerText(),
          total = await stop.count();
        if (await f.locator(rail('filter')).count()) {
          await h.ctrl(rail('filter'), 'fill', first);
          assert.ok((await stop.count()) < total);
          await h.ctrl(rail('filter'), 'fill', '');
        }
        await click('[data-rail-action="remove"][data-index="1"]');
        const dialog = f.getByRole('button', {name: '移除', exact: true});
        if (await dialog.count()) await dialog.click();
        assert.equal(await stop.count(), total - 1);
        await click('[data-rail-action="cancel"]');
        await click('[data-choice="keep"]');
        await click('[data-rail-action="cancel"]');
        await click('[data-choice="discard"]');
        await click('[data-lj-map="edit-rail-lines"]');
        await list.selectOption(choice);
        if (await sections.count()) await sections.selectOption({index: 1});
        assert.equal(await stop.count(), total);
        h.results.sessions.push({
          layout,
          page: '原有线路',
          line: await list.locator('option:checked').innerText(),
          first,
          total,
          reopened: await stop.count(),
        });
        if (layout === 'mobile') await h.snap('手机-铁路筛选站序与逐段分钟');
        await click('[data-rail-action="cancel"]');
      },
      async () => ({closed: (await f.locator('[data-rail-editor]:visible').count()) === 0})
    )
    .catch((e) => {
      h.results.checks.push({layout, name: '铁路巡检中断', error: e.message.slice(0, 350)});
      h.save();
    });
  if (await f.locator('[data-rail-editor]:visible').count()) {
    await click('[data-rail-action="cancel"]');
    const discard = f.locator('[data-choice="discard"]:visible');
    if (await discard.count()) await discard.click();
  }
  await h
    .record(
      '检索真实公园并从地图进入阅读、编辑、对照与返回',
      {},
      async () => {
        const name = '上野恩赐公园',
          input = f.locator('[data-map-query]:visible').first();
        await input.fill(name);
        const row = f.locator('[data-map-search-row]:visible').filter({hasText: name}).first();
        await row.locator('[data-lj-map="search-choose"]').click();
        await input.fill('');
        const read = f.locator('[data-lj-map="read"]:visible:not([disabled])').first();
        await read.click();
        const info = f.locator('[data-reader-info] > summary:visible');
        if (await info.count()) {
          await info.click();
          await info.click();
        }
        await click(reader('edit'));
        const field = f.locator('textarea.text-editor:visible'),
          original = await field.inputValue();
        const note = '本次浏览器实操' + layout;
        await field.fill(original + '\n' + note);
        await click(reader('save'));
        const originalBtn = f
          .locator('[data-reader="original"]:visible,[data-reader="compare"]:visible')
          .first();
        await originalBtn.click();
        const body = f.locator('.lj-reader-main:visible').first();
        assert.ok(!(await body.innerText()).includes(note));
        await click(reader('read'));
        assert.ok((await body.innerText()).includes(note));
        await click(reader('close'));
      },
      async () => ({readerClosed: !(await f.locator('.lj-reader-main:visible').count())})
    )
    .catch((e) => {
      h.results.checks.push({layout, name: '阅读巡检中断', error: e.message.slice(0, 350)});
      h.save();
    });
}
async function bindings(h) {
  const f = h.f,
    click = (s) => h.ctrl(s),
    fill = (s, v) => h.ctrl(s, 'fill', v);
  if ((await f.locator('body').getAttribute('data-interface-mode')) !== 'author')
    await click('[data-mode-switch="author"],[data-mode-cycle]');
  await click('[data-go="region"]');
  const search = '#loc10Search:visible,#regionSearch:visible,input[placeholder*="搜索当前目录"]:visible';
  await fill(search, '寿司');
  await f.locator('[data-entity-row]:visible').nth(2).waitFor();
  const bulk = (k) => '[data-bulk-action="' + k + '"]',
    picker = (k) => '[data-bp-action="' + k + '"]';
  let ids = [],
    category,
    info = [],
    names = {};
  for (const operation of ['add', 'remove']) {
    if (operation === 'remove') {
      await click('.lj-crumb-link[data-path="[]"]');
      await fill(search, names[ids[0]]);
      await f.locator('[data-entity-row="' + ids[0] + '"]').waitFor();
    }
    if (!(await f.locator(bulk('review') + ':visible').count())) await click(bulk('start'));
    const points = f.locator(bulk('point') + ':visible');
    if (operation === 'add') {
      await click(bulk('page'));
      await click(bulk('page'));
      await points.nth(1).waitFor({timeout: 15000});
      ids = await points.evaluateAll((ns) => ns.slice(0, 2).map((n) => n.dataset.id));
      names = await points.evaluateAll((ns) =>
        Object.fromEntries(ns.slice(0, 2).map((n) => [n.dataset.id, n.querySelector('.lj-name').innerText]))
      );
      assert.equal(ids.length, 2);
    }
    for (const id of ids) {
      if (operation === 'remove') await fill(search, names[id]);
      const point = f.locator(bulk('point') + '[data-id="' + id + '"]');
      if ((await point.getAttribute('aria-pressed')) !== 'true') await point.click();
    }
    await click(bulk('list'));
    await click(bulk('review'));
    await click(picker('mode-' + operation));
    await fill('[data-bp-query]', '书店');
    const first = f.locator('[data-bp-choice]:visible').first();
    await first.waitFor();
    if (operation === 'add') {
      category = await first.getAttribute('data-bp-choice');
      const preview = f.locator(picker('preview') + '[data-id="' + category + '"]');
      await preview.click();
      await click(picker('back-preview'));
    }
    const check = f.locator('[data-bp-choice="' + category + '"]');
    await check.locator('xpath=ancestor::label').click();
    await click(picker('tab-pending'));
    await click(picker('confirm'));
    const confirm = f.locator('[data-choice="apply"]:visible');
    await confirm.waitFor();
    const receipt = await f.locator('dialog:visible').last().innerText();
    await confirm.click();
    await h.page.waitForTimeout(600);
    await f.locator('[data-choice="apply"]:visible').waitFor({state: 'hidden'});
    const exit = f.locator(bulk('exit') + ':visible');
    if (await exit.count())
      await exit
        .first()
        .click({timeout: 1200})
        .catch(async (e) => {
          if (await exit.isVisible()) throw e;
        });
    const read = [];
    for (const id of ids) {
      await click('.lj-crumb-link[data-path="[]"]');
      await fill(search, names[id]);
      await f.locator('[data-entity-row="' + id + '"]:visible').click();
      const disclosure = f.locator('[data-browse-detail] details:has([data-action="browse-properties"])');
      if (
        (await disclosure.count()) &&
        !(await disclosure.getAttribute('open')) &&
        !(await f.locator('[data-action="browse-properties"]:visible').count())
      )
        await disclosure.locator('summary').click();
      await click('[data-action="browse-properties"]');
      const binding = f.locator('[data-pm-action="toggle"][data-id="' + category + '"]');
      if (operation === 'add') {
        await binding.waitFor({state: 'visible'});
        if (read.length === 0) {
          await binding.click();
          await binding.click();
        }
      }
      read.push({id, listed: (await binding.count()) > 0});
      await click('[data-place-edit="cancel"]');
      const discard = f.locator('[data-choice="discard"]:visible');
      if (await discard.count()) await discard.click();
    }
    assert.ok(
      read.every((r) => r.listed === (operation === 'add')),
      JSON.stringify(read)
    );
    info.push({operation, category, receipt, read});
    h.results.checks.push({
      name: '地区批量词条' + (operation === 'add' ? '添加' : '移除') + '与逐店重开',
      actual: info.at(-1),
    });
    h.save();
  }
}
async function singleBinding(h) {
  const f = h.f,
    click = (s) => h.ctrl(s),
    fill = (s, v) => h.ctrl(s, 'fill', v),
    category = 'ex.center-work.station-campus-tech.gakuseigai',
    id = '04GA9';
  if ((await f.locator('body').getAttribute('data-interface-mode')) !== 'author')
    await click('[data-mode-switch="author"],[data-mode-cycle]');
  await click('[data-go="region"]');
  await click('.lj-crumb-link[data-path="[]"]');
  await fill(
    '#loc10Search:visible,#regionSearch:visible,input[placeholder*="搜索当前目录"]:visible',
    '築地玉寿司 築地本店'
  );
  await f.locator('[data-entity-row="' + id + '"]:visible .lj-namebutton').click();
  const pm = (key) => '[data-pm-action="' + key + '"]',
    sel = pm('toggle') + '[data-id="' + category + '"]';
  let single;
  await h.record(
    '单地点从地区侧添加、预览、暂停、恢复及移除词条',
    {place: id, category},
    async () => {
      const properties = f.locator('[data-action="browse-properties"][data-id="' + id + '"]');
      await properties.waitFor({state: 'attached'});
      if (!(await properties.isVisible()))
        await properties.locator('xpath=ancestor::details[1]/summary').click();
      await click('[data-action="browse-properties"]');
      await click(pm('add'));
      await fill('[data-pm-query]', '书店');
      const ck = f.locator('[data-pm-choice="' + category + '"]');
      await ck.locator('xpath=ancestor::label').click();
      await click(pm('pending'));
      await click(pm('preview') + '[data-id="' + category + '"]');
      await click(pm('back-preview'));
      await click(pm('complete'));
      await click('[data-place-edit="save"]');
      await click('[data-action="browse-properties"]');
      await click(sel);
      await click('[data-place-edit="save"]');
      await click('[data-action="browse-properties"]');
      const paused = await f.locator(sel).innerText();
      await click(sel);
      await click('[data-place-edit="save"]');
      await click('[data-action="browse-properties"]');
      const restored = await f.locator(sel).innerText();
      await click(pm('remove') + '[data-id="' + category + '"]');
      const confirm = f.locator('[data-choice="remove"]:visible');
      if (await confirm.count()) await confirm.click();
      await click('[data-place-edit="save"]');
      await click('[data-action="browse-properties"]');
      single = {paused, restored, removed: (await f.locator(sel).count()) === 0};
      assert.ok(single.removed);
      await click('[data-place-edit="cancel"]');
    },
    async () => single
  );
}
async function reopenTop(h) {
  const f = h.f,
    click = (s) => h.ctrl(s),
    field = '#loc10Search:visible,#regionSearch:visible,input[placeholder*="搜索当前目录"]:visible';
  const nav = f.locator('[data-go="region"]:visible');
  if (!(await nav.count())) await click('[data-lj-map="full"],[data-lj-map="normal"]');
  await click('[data-go="region"]');
  for (const [name, type, parent] of [
    ['巡验国', 'board-admin:country', ''],
    ['巡验道', 'board-admin:prefecture', '巡验国'],
  ]) {
    let actual;
    await h.record(
      '重载后逐层核对' + name,
      {name, type, parent},
      async () => {
        await click('.lj-crumb-link[data-path="[]"]');
        await h.ctrl(field, 'fill', name);
        const row = f.locator('[data-entity-row]:visible').filter({hasText: name}).first();
        await row.click();
        await click('[data-action="browse-edit"]');
        await click('[data-place-edit="tab"][data-tab="data"]');
        const record = f.locator('.lj-place-editor:visible');
        actual = {
          name: await record.locator('[data-place-field="name"]').inputValue(),
          type: await record.locator('[data-place-type]').inputValue(),
          coordinates: await record.locator('.lj-place-coord-box').innerText(),
          parentShown: parent ? (await record.innerText()).includes(parent) : null,
        };
        assert.equal(actual.name, name);
        assert.equal(actual.type, type);
        if (parent) assert.equal(actual.parentShown, true);
        await click('[data-place-edit="cancel"]');
      },
      async () => actual
    );
  }
}
function boardReceipts(reports) {
  const rows = new Map();
  for (const [layout, report] of Object.entries(reports)) {
    assert.equal(report.checks.length, 19);
    for (const board of report.checks)
      for (const image of board.images) {
        const source = image.normal.original.path;
        if (!rows.has(source))
          rows.set(source, {
            board: board.board,
            sheet: image.name,
            original: source,
            width: image.normal.original.width,
            checks: {},
          });
        const states = {};
        for (const mode of ['normal', 'full']) {
          const result = image[mode];
          assert.equal(result.original.path, source);
          assert.ok(result.original.width > 0);
          assert.ok(
            result.link.x > 2 && !result.link.covered && !result.link.centerCovered,
            JSON.stringify(result)
          );
          states[mode] = [Number(result.link.x.toFixed(2)), Number(result.link.y.toFixed(2))];
        }
        rows.get(source).checks[layout] = states;
      }
  }
  assert.equal(rows.size, 27);
  return {
    name: '19个板块全部27图幅、三端两种地图实际点击原图',
    source:
      '从地区资料包切换板块，在每一幅程序地图缩放、复原，进入普通图与全图；命中文字中心后读取新窗口原文件地址、SVG或图片宽度，再转地区页核对空目录。',
    coords: '每端普通图及全图记录文字链接内实际点击坐标，单位为CSS像素。手机使用触屏，桌面使用鼠标。',
    boards: 19,
    artworks: 27,
    taps: 162,
    rows: [...rows.values()],
  };
}
async function boardLimits(h) {
  const f = h.f,
    s = '#loc10Search:visible,#regionSearch:visible,input[placeholder*="搜索当前目录"]:visible';
  await h.ctrl('.lj-crumb-link[data-path="[]"]');
  await h.ctrl(s, 'fill', '巡验店改名');
  await f.locator('[data-entity-row="ZZZZR"]:visible .lj-namebutton').click();
  await h.ctrl('[data-action="browse-map"]');
  const selected = f.locator('.lj-board-marker[title="巡验店改名"]:visible');
  await selected.click();
  let actual;
  await h.record(
    '非日本板块的地点卡追加与路线、铁路入口状态',
    '点击亲建的巡验店改名，再点追加到草稿',
    async () => {
      await h.ctrl('[data-lj-map="append"]');
      actual = {draft: (await h.page.locator('#send_textarea').inputValue()).slice(-140)};
      const states = {};
      for (const cmd of ['origin', 'destination', 'edit-rail-lines']) {
        const button = f.locator('[data-lj-map="' + cmd + '"]:visible');
        states[cmd] = (await button.count())
          ? (await button.first().isEnabled())
            ? '启用'
            : '禁用'
          : '未提供';
      }
      actual.controls = states;
      assert.ok(actual.draft.includes('巡验店改名'));
      assert.ok(states.origin !== '启用' && states.destination !== '启用');
    },
    async () => actual
  );
}
async function boardPanel(h) {
  const page = h.page;
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('#living-japan-open').click();
  await h.frame();
  let f = h.f;
  const click = (sel) => h.ctrl(sel);
  if ((await f.locator('body').getAttribute('data-layout')) !== 'desktop') {
    await f.locator('button[data-horizontal-link]:visible').first().click();
    await page.waitForTimeout(350);
    await h.frame();
    f = h.f;
  }
  await click('[data-go="region"]');
  await click('.lj-crumb-link[data-path="[]"]');
  await h.ctrl(
    '#loc10Search:visible,#regionSearch:visible,input[placeholder*="搜索当前目录"]:visible',
    'fill',
    '巡验楼'
  );
  await f.locator('[data-entity-row="ZZZZS"]:visible .lj-namebutton').click();
  await click('[data-action="browse-map"]');
  await f.locator('.lj-board-marker[title="巡验楼"]:visible').click();
  await click('[data-lj-map="full"]');
  const link = f.locator('.lj-board-viewport:visible a[href]'),
    results = [];
  async function openAtCenter(link) {
    const geometry = await link.evaluate((n) => {
      const r = n.getBoundingClientRect();
      return {
        center: [r.left + r.width / 2, r.top + r.height / 2],
        hit: n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)),
      };
    });
    assert.ok(geometry.hit, JSON.stringify(geometry));
    const loaded = page.context().waitForEvent('page');
    await link.click();
    const original = await loaded;
    await original.waitForLoadState('domcontentloaded');
    const file = decodeURIComponent(original.url()).split('/').at(-1);
    await original.close();
    return {...geometry, file};
  }
  for (const night of [false, true]) {
    if (night) await f.locator('[aria-label="切换明暗配色"]:visible').click();
    for (const folded of [false, true]) {
      const fold = f.locator('[data-lj-map="collapse-card"]:visible').first();
      const initial = await fold.getAttribute('aria-expanded');
      if ((initial === 'false') !== folded) await fold.click();
      await page.waitForTimeout(200);
      const expanded = await fold.getAttribute('aria-expanded');
      const before = await f.locator('[data-map-title]:visible').first().innerText(),
        test = await openAtCenter(link);
      const selected = await f.locator('[data-map-title]:visible').first().innerText();
      assert.equal(selected, before);
      results.push({
        theme: await f.locator('body').getAttribute('data-theme'),
        before,
        selected,
        expanded,
        after: await fold.getAttribute('aria-expanded'),
        ...test,
      });
    }
  }
  assert.equal(new Set(results.map((r) => r.expanded)).size, 2);
  h.results.checks.push({name: '已选自建母楼的全图地点卡展开与收起、日夜点原图', actual: results});
  h.save();
  const query = f.locator('[data-map-query]:visible').first();
  await query.fill('巡验');
  await f.locator('[data-map-search-row]:visible').first().waitFor();
  h.results.checks.push({
    name: '全图打开检索、原图入口避让',
    actual: {rows: await f.locator('[data-map-search-row]:visible').count(), ...(await openAtCenter(link))},
  });
  h.save();
  await query.fill('');
  await click('[data-lj-map="full"]');
  await f.locator('button[title*="切换横版"]:visible').first().click();
  await page.waitForTimeout(450);
  await h.frame();
  f = h.f;
}
async function boardSplit(h) {
  const page = h.page;
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('#living-japan-open').click();
  await h.frame();
  let f = h.f;
  if ((await f.locator('body').getAttribute('data-layout')) === 'desktop') {
    await f.locator('button[title*="切换横版"]:visible').first().click();
    await page.waitForTimeout(350);
    await h.frame();
    f = h.f;
  }
  await h.ctrl('[data-go="map"]');
  const board = (await f.locator('.lj-board-viewport:visible').count()) > 0;
  const splitter = f.locator('.lj-map-splitter:visible'),
    portraitLink = f.locator('.lj-board-viewport:visible a[href]').first(),
    moves = [],
    errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  for (const dy of [75, -130, 55]) {
    const box = await splitter.boundingBox(),
      x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + dy, {steps: 8});
    await page.mouse.up();
    await page.waitForTimeout(300);
    const after = await splitter.boundingBox();
    const hit = board
      ? await portraitLink.evaluate((n) => {
          const r = n.getBoundingClientRect();
          return n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        })
      : null;
    let file;
    if (hit) {
      const popup = page.context().waitForEvent('page');
      await portraitLink.click();
      const original = await popup;
      await original.waitForLoadState('domcontentloaded');
      file = decodeURIComponent(original.url()).split('/').at(-1);
      await original.close();
    }
    moves.push({dy, splitterY: after.y, heightMoved: Math.round(after.y - box.y), hit, file});
  }
  h.results.checks.push({
    name: board ? '电脑竖版普通板块拖动下沿分隔三次、重新点击文字中心' : '电脑竖版首都圈地图拖动下沿分隔三次',
    transport: '隔离写入且通过只读代理验证',
    actual: moves,
    errors,
  });
  h.save();
  assert.ok(moves.every((m) => Math.abs(m.heightMoved) > 10 && (!board || (m.hit && m.file))));
  assert.equal(errors.length, 0);
}
module.exports = {
  build,
  boards,
  boardReceipts,
  editors,
  bindings,
  reopenTop,
  boardLimits,
  boardPanel,
  boardSplit,
};
if (require.main === module && process.argv.includes('--panel')) {
  const h = require('./full-flow-map-check.cjs');
  (async () => {
    await h.boot();
    await boardPanel(h);
  })()
    .catch((error) => {
      console.error(error.stack);
      process.exitCode = 1;
    })
    .finally(() => h.close());
}
if (require.main === module && process.argv.includes('--split')) {
  const h = require('./full-flow-map-check.cjs');
  (async () => {
    await h.boot();
    await boardSplit(h);
  })()
    .catch((error) => {
      console.error(error.stack);
      process.exitCode = 1;
    })
    .finally(() => h.close());
}
if (require.main === module && process.argv.includes('--single-binding')) {
  const h = require('./full-flow-map-check.cjs');
  (async () => {
    await h.boot();
    await singleBinding(h);
  })()
    .catch((error) => {
      console.error(error.stack);
      h.results.checks.push({name: '单点挂接记录', error: error.message.slice(0, 500)});
      h.save();
      process.exitCode = 1;
    })
    .finally(() => h.close());
}
if (require.main === module && process.argv.includes('--bindings')) {
  const h = require('./full-flow-map-check.cjs');
  (async () => {
    await h.boot();
    await bindings(h);
  })()
    .catch((error) => {
      console.error(error.stack);
      h.results.checks.push({name: '批量挂接实测待核', error: error.message.slice(0, 500)});
      h.save();
      process.exitCode = 1;
    })
    .finally(() => h.close());
}
if (require.main === module && process.argv.includes('--editors')) {
  const h = require('./full-flow-map-check.cjs'),
    layout = process.argv.at(-1);
  (async () => {
    await h.boot(layout);
    await editors(h, layout);
  })()
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    })
    .finally(() => h.close());
}
if (require.main === module && process.argv.includes('--boards')) {
  const h = require('./full-flow-map-check.cjs'),
    layout = process.argv.at(-1) === '--boards' ? 'desktop' : process.argv.at(-1);
  (async () => {
    await h.boot(layout);
    if (layout === 'portrait' && (await h.f.locator('body').getAttribute('data-layout')) === 'desktop') {
      await h.f.locator('button[title*="切换横版"]:visible').first().click();
      await h.page.waitForTimeout(250);
      await h.frame();
    }
    if ((await h.f.locator('body').getAttribute('data-interface-mode')) !== 'author')
      await h.ctrl('[data-mode-switch="author"],[data-mode-cycle]');
    await boards(h, layout);
  })()
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    })
    .finally(() => h.close());
}
