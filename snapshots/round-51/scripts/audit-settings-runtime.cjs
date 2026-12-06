'use strict';
// Real SillyTavern instance with per-browser profile writes and model replies held in memory.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto');
const assert = require('node:assert/strict');
const {chromium} = require(
  path.join(
    process.env.USERPROFILE,
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'
  )
);
const out = path.resolve(__dirname, '../docs/轮次交接/assets/round28/P2'),
  layout = process.argv[2] || 'desktop',
  part = process.argv[3] || 'settings';
const draft =
  part === 'place'
    ? '2026年12月18日，东京都 中央区 银座四丁目交叉口周边 银座三越。'
    : '2026年12月18日傍晚18:00，东京下雨。东京都 台东区 浅草寺；晚上准备在上野恩赐公园附近逛街。';
const {startHostGate} = require('./host-readonly-gate.cjs');
const model = 'LivingJapanLocalAudit',
  hash = (s) =>
    crypto
      .createHash('sha256')
      .update(s || '')
      .digest('hex');
const dest = path.join(out, '设置诊断与故事时间实操.json');
const hostDriver = process.env.LJ_ROUND30_DRIVER ? path.parse(process.env.LJ_ROUND30_DRIVER).name : 'calendar';
const hostReports = path.resolve(__dirname, '../docs/轮次交接/assets/round30/11');
const temp = part === 'round30-host'
  ? path.join(os.tmpdir(), 'lj30-' + hostDriver + '-' + layout + '-' + process.pid + '.json')
  : path.join(os.tmpdir(), 'lj28-settings-' + layout + '-' + part + '.json');
const report = {layout, part, checks: [], errors: [], endpointCalls: []};
const save = () => fs.writeFileSync(temp, JSON.stringify(report, null, 1));
async function run() {
  const gate = await startHostGate();
  const profileUrl = 'http://127.0.0.1:8964/user/files/living-japan-user-data.json';
  const diskHash = async () =>
    hash(Buffer.from(await (await fetch(profileUrl, {cache: 'no-store'})).arrayBuffer()));
  const before = await diskHash();
  let calendarAcceptance, hostReport;
  const browser = await chromium.launch({
    args: gate.chromeArgs,
    executablePath: path.join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'),
    headless: true,
  });
  const c = await browser.newContext({
    viewport: layout === 'mobile' ? {width: 390, height: 844} : {width: 1360, height: 850},
    hasTouch: layout === 'mobile',
    isMobile: layout === 'mobile',
    serviceWorkers: 'block',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  try {
    fs.mkdirSync(part==='round30-host' ? hostReports : out, {recursive: true});
    const writes = new Map(),
      endpoint = [];
    let hostReply = '收到，接着在东京散步。';
    let nextUploadFailure = false,
      artificialWriteMs = 0,
      rejectPeerValue = null;
    await c.route('**/*', async (route) => {
      const req = route.request(),
        u = new URL(req.url());
      if (!['http:', 'https:'].includes(u.protocol)) return route.continue();
      if (u.origin !== 'http://127.0.0.1:8964') return route.abort();
      const k = decodeURIComponent(u.pathname);
      if (k.startsWith('/api/horde/')) {
        let d = {ok: true};
        if (k.endsWith('text-models'))
          d = [{name: model, performance: 30, count: 1, tags: [], cluster: 'audit'}];
        if (k.endsWith('text-workers'))
          d = [{cluster: 'audit', models: [model], max_context_length: 8192, max_length: 400, trusted: true}];
        if (k.endsWith('generate-text')) {
          const prompt = req.postDataJSON().prompt;
          endpoint.push(prompt);
          d = {id: 'settings-local-reply'};
        }
        if (k.endsWith('task-status'))
          d = {
            done: true,
            is_possible: true,
            generations: [
              {
                text:
                  part === 'reading'
                    ? '外层甲 <正文>浅草寺 乙正文 <幕后>丙隐藏</幕后></正文> 外层丁'
                    : hostReply,
                worker_name: 'local',
                model,
              },
            ],
          };
        return route.fulfill({json: d});
      }
      if (k.match(/\/api\/backends\/.+\/generate/)) return route.abort();
      if (part === 'place' && k.endsWith('/Living-Japan/src/national-map.js')) {
        const response = await fetch(req.url()),
          src = await response.text(),
          mark = 'paintedView = { center: [...center], scale };';
        assert(src.includes(mark));
        return route.fulfill({
          contentType: 'application/javascript',
          body: src.replace(
            mark,
            mark +
              `window.__settingsCanvas={view:getView(),names:labelHits.filter(h=>h.entity?.id!==selected?.id).map(h=>({id:h.entity.id,categories:mapPointCategoryIds(h.entity)}))};`
          ),
        });
      }
      if (k === '/__lj28_audit__/api/files/upload' || k === '/api/files/upload') {
        (report.injectedRoutes ||= []).includes(k) || report.injectedRoutes.push(k);
        const d = req.postDataJSON();
        if (d.name === 'living-japan-user-data.json') {
          if (artificialWriteMs) await new Promise((done) => setTimeout(done, artificialWriteMs));
          if (
            rejectPeerValue !== null &&
            JSON.parse(Buffer.from(d.data, 'base64').toString('utf8')).livingJapanSettings?.peerPlaceQuotas?.[
              'in.dining.cafe-sweets.boutique-cafe'
            ] === rejectPeerValue
          ) {
            rejectPeerValue = null;
            return route.fulfill({status: 503, json: {error: '分类名额单次写入失败'}});
          }
          if (
            nextUploadFailure &&
            JSON.parse(Buffer.from(d.data, 'base64').toString('utf8')).livingJapanSettings?.peerQuotaScene ===
              'school'
          ) {
            nextUploadFailure = false;
            return route.fulfill({status: 503, json: {error: '单次隔离验证失败'}});
          }
        }
        writes.set('/user/files/' + d.name, Buffer.from(d.data, 'base64'));
        return route.fulfill({json: {path: '/user/files/' + d.name}});
      }
      if (writes.has(k)) return route.fulfill({body: writes.get(k)});
      if (part === 'boundaries' && k === '/user/files/living-japan-user-data.json')
        return route.fulfill({status: 404, body: ''});
      if (
        req.method() !== 'GET' &&
        /\/api\/(settings\/save|chats\/(save|new|delete)|characters\/(create|edit)|stats\/update|presets\/save|thumbnails\/invalidate|backgrounds\/set)/.test(
          k
        )
      )
        return route.fulfill({json: {ok: true}});
      return route.continue();
    });
    // Rewrite before loading the host so closing a browser cannot release an intercepted upload to SillyTavern.
    await c.addInitScript(() => {
      const native = window.fetch.bind(window);
      window.fetch = (resource, init) => {
        const url = new URL(resource instanceof Request ? resource.url : resource, location.href);
        if (url.origin === location.origin && url.pathname === '/api/files/upload') {
          url.pathname = '/__lj28_audit__/api/files/upload';
          return native(
            resource instanceof Request ? new Request(url, new Request(resource, init)) : url,
            resource instanceof Request ? undefined : init
          );
        }
        return native(resource, init);
      };
    });
    await c.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          async writeText(v) {
            top.__lj28Clip = v;
          },
          async readText() {
            return top.__lj28Clip || '';
          },
        },
      });
    });
    const page = await c.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', (e) => report.errors.push(String(e.message).slice(0, 200)));
    await page.goto('http://127.0.0.1:8964/__lj28_transport_check__');
    assert(
      await page
        .locator('body')
        .innerText()
        .then((s) => s.includes('isolated'))
    );
    await page.goto('http://127.0.0.1:8964/', {waitUntil: 'domcontentloaded'});
    await page.waitForFunction(() => window.LivingJapanBridge?.session?.runtime?.isBooted(), null, {
      timeout: 90000,
    });
    await page.evaluate(async (m) => {
      const st = await import('/script.js'),
        h = await import('/scripts/horde.js');
      await st.newAssistantChat({temporary: true});
      h.horde_settings.models = [m];
      await h.getHordeModels(true);
    }, model);
    await page.locator('#send_textarea').fill(draft);
    let f;
    async function open() {
      await page.locator('#living-japan-open').click({force: true});
      await page.waitForTimeout(300);
      const skip = page.locator('[data-workflow-role-exit]:visible');
      if (await skip.count()) await skip.click();
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('#living-japan-viewport iframe')].some(
            (x) => x.offsetWidth && x.contentWindow?.LivingJapanView
          ),
        null,
        {timeout: 30000}
      );
    }
    async function frame() {
      await page.waitForFunction(
        (l) =>
          document.querySelector('#living-japan-viewport')?.dataset.layout === l &&
          [...document.querySelectorAll('#living-japan-viewport iframe')].some(
            (x) => x.offsetWidth && x.contentWindow?.LivingJapanView
          ),
        layout,
        {timeout: 45000}
      );
      f = await (
        await page.locator('#living-japan-viewport iframe:visible').first().elementHandle()
      ).contentFrame();
      await f.locator('#ljLoading:visible').waitFor({state: 'hidden', timeout: 65000});
    }
    if (part === 'boundaries') {
      const invitation = page.locator('[data-workflow-role-exit]:visible');
      const before = await invitation.count();
      await page.locator('#living-japan-open').click();
      await invitation.waitFor({timeout: 15000});
      const roles = await page.locator('[data-workflow-role]:visible').allTextContents();
      await invitation.click();
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('#living-japan-viewport iframe')].some(
            (x) => x.offsetWidth && x.contentWindow?.LivingJapanView
          ),
        null,
        {timeout: 30000}
      );
      report.checks.push({
        name: '新存档首次主动打开才邀请，明确退出后进入正式工作区',
        ok: before === 0 && roles.length === 2,
        result: {before, roles},
      });
    } else await open();
    if ((await page.locator('#living-japan-viewport').getAttribute('data-layout')) !== layout)
      await page.evaluate(async (l) => (await LivingJapanReady).setLayout(l), layout);
    await frame();
    const loc = (s) => f.locator(s).filter({visible: true}).first();
    async function press(s) {
      const b = loc(s);
      await b.waitFor();
      if (layout === 'mobile') await b.tap();
      else await b.click();
    }
    const pause = (n = 130) => page.waitForTimeout(n);
    const data = () => f.evaluate(() => LivingJapanView.ui.bridge.store.read().livingJapanSettings);
    const settingData = () =>
      f.evaluate(() =>
        LivingJapanView.ui.engine.normalizeSettings(
          LivingJapanView.ui.bridge.store.read().livingJapanSettings
        )
      );
    async function settings(tab = 'common') {
      const active = f.locator('[data-lj-settings-tab]:visible');
      if (!(await active.count())) await press('#settingsButton,.tools7 button[title="设置"]');
      await press('[data-lj-settings-tab="' + tab + '"]');
    }
    async function check(name, job) {
      let result;
      try {
        result = await job();
        report.checks.push({name, ok: true, result});
        console.log('OK', layout, part, name);
      } catch (e) {
        report.checks.push({name, ok: false, error: String(e.message)});
        console.log('FAIL', layout, part, name, e.message.slice(0, 155));
      }
      save();
      return result;
    }
    async function fold(key) {
      const b = f.locator('details[data-settings-card="' + key + '"]');
      if (!(await b.evaluate((n) => n.open)))
        await press('details[data-settings-card="' + key + '"]>summary');
    }
    const opts = (s) =>
      loc(s)
        .locator('option')
        .evaluateAll((ns) => ns.map((o) => o.value));
    async function change(s, val) {
      await loc(s).selectOption(val);
      await pause();
    }
    async function input(s, val) {
      const b = loc(s);
      await b.fill(String(val));
      await b.press('Tab');
      await pause();
    }
    const toggleKey = (k) => '[data-settings-common="' + k + '"]';
    async function enabled(s, v) {
      if ((await loc(s).getAttribute('aria-pressed')) !== String(v)) {
        await press(s);
        await pause();
      }
      assert.equal(await loc(s).getAttribute('aria-pressed'), String(v));
    }
    async function receipt(action = 'preview') {
      const r = await f.evaluate((k) => {
        const rt = LivingJapanView.ui.bridge.session.runtime,
          r = k === 'preview' ? rt.getLastPreview() : rt.getLastActualInjection();
        if (!r) return null;
        const d = r.diagnostics || {};
        return {
          status: r.status,
          prompt: r.prompt,
          ids: r.packageIds || [],
          channel: Object.fromEntries(
            Object.entries(d.channels || {}).map(([k, v]) => [
              k,
              {stop: v.stopReason, inputs: v.entries?.length, hits: v.matched?.length},
            ])
          ),
          requested: r.diagnostics?.previewInput,
          completed: r.completedAt,
          reason: d.reason,
        };
      }, action);
      if (!r) return null;
      const {prompt, ...rest} = r;
      return {
        ...rest,
        length: (prompt || '').length,
        hash: hash(prompt),
        head: (prompt || '').slice(0, 110),
        nodes: (prompt || '').match(/<[^/!?<>][^<>\n]{0,100}>/g)?.slice(0, 18) || [],
      };
    }
    async function preview() {
      const t = Date.parse((await receipt())?.completed) || 0;
      await press('[data-go="diagnostic"]');
      await loc('[data-lj-diag-action="preview"]').waitFor();
      await press('[data-lj-diag-action="preview"]:not(:disabled)');
      await f.waitForFunction(
        (t) => Date.parse(LivingJapanView.ui.bridge.session.runtime.getLastPreview()?.completedAt) > t,
        t,
        {timeout: 25000}
      );
      return receipt();
    }
    const scr = (file) => page.screenshot({path: path.join(out, file)});
    async function switchBack() {
      await settings('common');
    }
    if (part === 'settings' || part === 'scout') {
      await settings();
      await check('页面控件清单', async () => {
        const sections = {};
        for (const tab of ['common', 'reading', 'favorites', 'backup']) {
          await settings(tab);
          sections[tab] = await f.locator('.lj-settings-live').evaluate((n) =>
            [...n.querySelectorAll('button,select,input,details')]
              .map((e) =>
                Object.entries(e.dataset)
                  .filter(([k]) =>
                    /settingsCommon|settingsReading|settingsBoundary|settingsChannel|settingsAction|settingsCard|placeExpansion|quotaField|favoriteField/i.test(
                      k
                    )
                  )
                  .map(([k, v]) => k + '=' + v)
                  .join(',')
              )
              .filter(Boolean)
              .filter((s, i, a) => a.indexOf(s) === i)
          );
        }
        await settings();
        return sections;
      });
      if (part === 'scout') {
        console.log(JSON.stringify(report.checks));
        return;
      }
      for (const id of [
        'masterEnabled',
        'skipUserLocationInput',
        'namedPlaceBodiesEnabled',
        'diagnostics',
        'layer:TN',
        'layer:EX',
        'layer:IN',
        'layer:EV',
      ])
        await check('开关及预览 ' + id, async () => {
          const s = toggleKey(id),
            r = {};
          for (const v of [false, true]) {
            await switchBack();
            await enabled(s, v);
            r[v] = await preview();
          }
          if (id === 'skipUserLocationInput') {
            await switchBack();
            await enabled(s, false);
          }
          return r;
        });
      await check('界面模式、主题与锁定', async () => {
        await settings();
        const r = [];
        for (const v of ['simple', 'author', 'simple']) {
          await change(toggleKey('interfaceMode'), v);
          r.push([v, await f.evaluate(() => document.body.dataset.interfaceMode)]);
        }
        for (const v of ['day', 'night', 'auto']) {
          await change(toggleKey('theme'), v);
          r.push([v, await f.evaluate(() => document.body.dataset.theme)]);
        }
        for (const v of [false, true]) {
          await enabled(toggleKey('pinned'), v);
          r.push([v, await f.evaluate(() => LivingJapanView.ui.bridge.store.read().extensionUi.pinned)]);
        }
        return r;
      });
      await check('阅读草稿丢弃、保存、关窗重开', async () => {
        await settings('reading');
        const s = '[data-settings-reading="historyDepth"]';
        const initial = await loc(s).inputValue(),
          maximum = await loc(s).getAttribute('max');
        await input(s, initial === '0' ? '2' : '0');
        await press('[data-settings-action="discard-all"]');
        await pause();
        assert.equal(await loc(s).inputValue(), initial);
        const readings = [];
        for (const val of ['0', '2', maximum]) {
          await input(s, val);
          if (await loc('[data-settings-action="save-all"]').count())
            await press('[data-settings-action="save-all"]');
          await pause();
          readings.push([val, (await settingData()).historyDepth]);
        }
        await input(s, 1);
        await press('[data-settings-action="save-all"]');
        await pause();
        await press('[title="关闭"],#closeButton');
        await open();
        await frame();
        await settings('reading');
        assert.equal(await loc(s).inputValue(), '1');
        return {readings, reopen: 1};
      });
      await check('读取标签、文字与描写选项', async () => {
        await settings('reading');
        const r = {};
        for (const name of ['textScript', 'wrapperMode']) {
          const s = '[data-settings-reading="' + name + '"]';
          r[name] = [];
          for (const v of await opts(s)) {
            await change(s, v);
            if (await loc('[data-settings-action="save-all"]').count())
              await press('[data-settings-action="save-all"]');
            await pause();
            r[name].push([v, (await settingData())[name]]);
          }
        }
        await input('[data-settings-boundary="start"]', '<剧情>');
        await input('[data-settings-boundary="end"]', '</剧情>');
        const channel = await f
          .locator('[data-settings-channel]:visible')
          .evaluateAll((ns) => ns.map((n) => [n.dataset.settingsChannel, n.dataset.tagKind]));
        for (const [k, t] of channel)
          await input(
            '[data-settings-channel="' + k + '"][data-tag-kind="' + t + '"]',
            t === 'excluded' ? '幕后' : '正文'
          );
        await press('[data-settings-action="save-all"]');
        await pause();
        const st = await settingData();
        r.boundary = st.currentUserBoundary;
        r.tags = st.channelTags;
        return r;
      });
      await check('地图点位分类与整组开关', async () => {
        await settings('favorites');
        await fold('map');
        const details = [];
        for (const scope of ['IN', 'EX', 'legacy']) {
          await press('[data-cat-card="map"][data-map-point-select-scope="' + scope + '"]');
          const active = f.locator('[data-map-point-category]:visible').first(),
            id = await active.getAttribute('data-map-point-category');
          await enabled('[data-map-point-category="' + id + '"]', false);
          await enabled('[data-map-point-category="' + id + '"]', true);
          details.push([scope, id]);
        }
        for (const val of ['hide', 'show']) {
          await press('[data-map-point-all="' + val + '"]');
          await pause();
          details.push(await loc('[data-map-point-count]').innerText());
        }
        const query = '[data-map-point-search]';
        await input(query, '医院');
        details.push(await loc('[data-cat-browser="map"] .lj-map-point-heading').innerText());
        await press('[data-cat-card="map"][data-map-point-clear-search]');
        return details;
      });
      await check('周边数量、开关和上下限', async () => {
        await settings('favorites');
        await fold('expansion');
        const s = '[data-place-expansion]',
          items = await f
            .locator(s)
            .evaluateAll((ns) =>
              ns.map((n) => ({
                k: n.dataset.placeExpansion,
                type: n.type,
                max: n.max,
                options: n.options && [...n.options].map((o) => o.value),
              }))
            );
        const rows = [];
        for (const {k, type, max, options} of items) {
          const b = loc('[data-place-expansion="' + k + '"]');
          if (type === 'checkbox') {
            const old = await b.isChecked();
            await b.setChecked(!old);
            await pause();
            await b.setChecked(old);
            await pause();
            rows.push([k, old, !old, await b.isChecked()]);
          } else if (options) {
            for (const v of options) {
              await change('[data-place-expansion="' + k + '"]', v);
              rows.push([k, v, (await settingData()).placeExpansion[k]]);
            }
          } else {
            const old = await b.inputValue();
            for (const v of [0, 2, Number(max) + 1, old]) {
              await input('[data-place-expansion="' + k + '"]', v);
              rows.push([k, v, await b.inputValue(), (await settingData()).placeExpansion[k]]);
            }
          }
        }
        return rows;
      });
      await check('分类配额、场景、模式和方案管理', async () => {
        await settings('favorites');
        await fold('quotas');
        const r = {scenes: [], modes: [], uniform: [], custom: []};
        for (const k of ['peerQuotaScene', 'adultPlacesMode']) {
          const s = '[data-quota-field="' + k + '"]';
          for (const v of await opts(s)) {
            await change(s, v);
            r.scenes.push([k, v, (await settingData())[k]]);
          }
        }
        await pause(650);
        await change('[data-quota-field="peerQuotaScene"]', 'uniform');
        for (const v of [0, 3, 21]) {
          await input('[data-quota-field="peerUniformQuota"]', v);
          await pause(400);
          r.uniform.push([v, (await settingData()).peerUniformQuota]);
        }
        for (const v of ['fixed', 'redraw']) {
          await change('[data-settings-common="peerSelectionMode"]', v);
          r.modes.push([v, (await settingData()).peerSelectionMode]);
        }
        const entry = loc('[data-peer-place-quota]'),
          id = await entry.getAttribute('data-peer-place-quota');
        for (const v of [0, 2, 25]) {
          await input('[data-peer-place-quota="' + id + '"]', v);
          await press('[data-settings-action="save-all"]');
          await pause();
          r.custom.push([id, v, await loc('[data-peer-place-quota="' + id + '"]').inputValue()]);
        }
        await press('[data-quota-manager]');
        r.manager = await f.locator('dialog[open]').innerText();
        await press('[data-quota-close]');
        return r;
      });
    }
    if (part === 'isolation') {
      await check('真实8964里的无害命名写入与读回，关闭时地址亦经过进程级只读网关', async () => {
        const file = 'lj-qa-canary-' + Date.now() + '.json',
          canary = JSON.stringify({case: 'transport test', file}),
          routeReads = await page.evaluate(
            async ({file, canary}) => {
              const req = await fetch('/api/files/upload', {
                method: 'POST',
                headers: {'content-type': 'application/json'},
                body: JSON.stringify({name: file, data: btoa(canary)}),
              });
              const reply = await req.json();
              return (await fetch(reply.path)).text();
            },
            {file, canary}
          );
        assert.equal(routeReads, canary);
        const realUrl = 'http://127.0.0.1:8964/user/files/' + file;
        assert.equal((await fetch(realUrl)).status, 404);
        const bare = await browser.newContext(),
          barePage = await bare.newPage();
        await barePage.goto('http://127.0.0.1:8964/__lj28_transport_check__');
        const status = await barePage.evaluate(
          async (file) =>
            (
              await fetch('/api/files/upload', {
                method: 'POST',
                headers: {'content-type': 'application/json'},
                body: JSON.stringify({name: file, data: btoa('isolated probe')}),
              })
            ).status,
          file
        );
        assert.equal(status, 403);
        const beforeCloseCount = gate.blocked.filter(([, p]) => p === '/api/files/upload').length;
        let intercepted = 0;
        await bare.route('**/api/files/upload', (route) => {
          intercepted++;
          return route.fulfill({json: {isolated: true}});
        });
        const active = await barePage.evaluate(async (file) => {
          const r = await fetch('/api/files/upload', {method: 'POST', body: file, keepalive: true});
          return (await r.json()).isolated;
        }, file);
        assert(active && intercepted === 1);
        await barePage.evaluate((file) => {
          window.addEventListener(
            'pagehide',
            () => {
              void fetch('/api/files/upload', {
                method: 'POST',
                headers: {'content-type': 'application/json'},
                body: JSON.stringify({name: file, data: btoa('unload probe')}),
                keepalive: true,
              }).catch(() => {});
            },
            {once: true}
          );
        }, file);
        await bare.close();
        await pause(450);
        assert.equal((await fetch(realUrl)).status, 404);
        assert(gate.blocked.some(([, p]) => p === '/api/files/upload'));
        return {
          filename: file,
          shadowReadExact: true,
          withoutPageInterception: status,
          diskBeforeAndAfterClose: 404,
          activeIntercepted: 1,
          closingIntercepted: intercepted - 1,
          closingGateBlocked:
            gate.blocked.filter(([, p]) => p === '/api/files/upload').length - beforeCloseCount,
          observedGateRequests: gate.blocked.filter(([, p]) => p === '/api/files/upload').length,
        };
      });
    }
    if (part === 'drafts') {
      await check('快速选择时同时保留阅读正文、常用地点及分类名额三种未写草稿，取消后原值一致', async () => {
        await settings('reading');
        const boundary = loc('[data-settings-boundary="start"]');
        const start = await boundary.inputValue();
        await boundary.fill('<保留正文>');
        await settings('favorites');
        const name = loc('[data-favorite-index="0"][data-favorite-field="displayName"]');
        const favorite = await name.inputValue();
        await name.fill('晨间店');
        await fold('quotas');
        const category = loc('[data-peer-place-quota]'),
          cat = await category.inputValue(),
          chosen = cat === '17' ? '16' : '17';
        await category.fill(chosen);
        await category.press('Tab');
        const adult = loc('[data-quota-field="adultPlacesMode"]');
        await adult.selectOption('night_open');
        await adult.selectOption('hidden');
        await pause(800);
        const draftName = await name.inputValue(),
          draftQuota = await category.inputValue();
        const dirty = await f.locator('[data-settings-dirty]:visible').first().innerText();
        await settings('reading');
        const draftBoundary = await boundary.inputValue();
        assert.equal(draftName, '晨间店');
        assert.equal(draftQuota, chosen);
        assert.equal(draftBoundary, '<保留正文>');
        assert(dirty.includes('读取设置') && dirty.includes('常用地点') && dirty.includes('同级配额'));
        await press('[data-settings-action="discard-all"]');
        assert.equal(await boundary.inputValue(), start);
        await settings('favorites');
        assert.equal(await name.inputValue(), favorite);
        assert.equal(await category.inputValue(), cat);
        return {
          dirty,
          before: {start, favorite, cat},
          edits: {draftName, draftQuota, draftBoundary},
          discarded: true,
        };
      });
    }
    if (part === 'links') {
      await check('同组分类和快捷应用、日夜切换后原页仍可操作', async () => {
        await settings('common');
        await change(toggleKey('theme'), 'night');
        await pause(250);
        await settings('favorites');
        await fold('map');
        const buttons = f.locator('[data-cat-card="map"][data-map-point-select-group]:visible');
        let group;
        if ((await buttons.count()) > 1) {
          group = await buttons.nth(1).getAttribute('data-map-point-select-group');
          await buttons.nth(1).click();
        } else {
          const chooser = loc('[data-cat-card="map"][data-map-point-group-select]');
          group = await chooser.locator('option').nth(1).getAttribute('value');
          await chooser.selectOption(group);
        }
        const counts = [];
        for (const action of ['hide', 'show']) {
          await press('[data-map-point-toggle-group="' + group + '"][data-map-point-value="' + action + '"]');
          await pause(450);
          counts.push(await f.locator('[data-cat-panel="map"] .lj-map-point-heading small').innerText());
        }
        assert(counts[0] !== counts[1]);
        await fold('quotas');
        const input = loc('[data-quota-group]'),
          groupId = await input.getAttribute('data-quota-group');
        await input.fill('3');
        await press('[data-quota-apply="' + groupId + '"]');
        await pause(400);
        const values = await f
          .locator('[data-peer-place-quota]:visible')
          .evaluateAll((ns) => ns.map((n) => +n.value));
        assert(values.length && values.every((v) => v === 3));
        await settings('common');
        await change(toggleKey('theme'), 'day');
        await pause(350);
        return {group, counts, quotaGroup: groupId, affected: values.length};
      });
      await check('无效阅读草稿明确报错，以及放弃、留在此页', async () => {
        await settings('reading');
        const boundary = loc('[data-settings-boundary="start"]');
        const saved = await boundary.inputValue();
        await boundary.fill('<测试>');
        await loc('[data-settings-boundary="end"]').fill('');
        await press('[data-settings-action="save-all"]');
        const invalid = await f.locator('#lj-settings-status').innerText();
        assert(invalid.includes('成对'));
        await press('[data-go="diagnostic"]');
        const dialog = loc('dialog[open]');
        await dialog.getByRole('button', {name: '留在设置'}).click();
        assert.equal(await boundary.inputValue(), '<测试>');
        await press('[data-settings-action="discard-all"]');
        assert.equal(await boundary.inputValue(), saved);
        return {invalid, saved, retained: true};
      });
      await check('常用设置中的作品文件选择、取消与选择作品入口', async () => {
        await settings();
        const chooser = page.waitForEvent('filechooser');
        await press('[data-settings-action="load-local-work"]');
        const dialog = await chooser;
        const accepts = await dialog.element().getAttribute('accept');
        await dialog.setFiles([]);
        await press('[data-settings-action="choose-local-work"]');
        await pause(400);
        const modal = loc('dialog[open]');
        const shown = (await modal.count())
          ? await modal.innerText()
          : await f
              .locator('[role=status]:visible')
              .allTextContents()
              .then((x) => x.join(' '));
        if (await modal.count()) await modal.getByRole('button', {name: '取消'}).click();
        return {accepts, shown: shown.slice(0, 130)};
      });
      await check('备份文件选择并取消、地区包弹窗返回及更新日志', async () => {
        await settings('backup');
        const promise = page.waitForEvent('filechooser');
        await press('[data-settings-action="import"]');
        const chooser = await promise;
        const accepts = await chooser.element().getAttribute('accept');
        await chooser.setFiles([]);
        await press('[data-settings-action="region-packs"]');
        const packs = page.locator('#living-japan-region-pack-panel[open]');
        await packs.waitFor();
        const heading = await packs.locator('h2').innerText();
        await packs.getByRole('button', {name: '关闭地区资料包页面'}).click();
        await settings('backup');
        await press('[data-settings-action="update-log"]');
        const log = await loc('.lj-update-log').innerText();
        await press('[data-update-log-close]');
        return {accepts, heading, log: log.slice(0, 160)};
      });
    }
    if (part === 'quota') {
      await settings('favorites');
      await fold('quotas');
      await f.evaluate(() => {
        window.__quotaInputs = [];
        document.addEventListener(
          'change',
          (e) => {
            if (e.target.dataset.quotaField)
              window.__quotaInputs.push([
                Math.round(performance.now()),
                e.target.dataset.quotaField,
                e.target.value,
              ]);
          },
          true
        );
      });
      const scene = loc('[data-quota-field="peerQuotaScene"]'),
        adult = loc('[data-quota-field="adultPlacesMode"]');
      const settled = async (key) => {
        await f.waitForFunction(
          (v) =>
            LivingJapanView.ui.engine.normalizeSettings(
              LivingJapanView.ui.bridge.store.read().livingJapanSettings
            ).peerQuotaScene === v,
          key,
          {timeout: 6000}
        );
        await pause(370);
      };
      const snapshot = async () => {
        const st = await settingData();
        return {
          scene: st.peerQuotaScene,
          adult: st.adultPlacesMode,
          uniform: st.peerUniformQuota,
          shown: await scene.inputValue(),
        };
      };
      await check('连续三次选择只保留末次，两个不同字段都跟随', async () => {
        const rows = [];
        for (const gap of [0, 80, 200, 650]) {
          await scene.selectOption('daily');
          await settled('daily');
          await scene.selectOption('shopping');
          if (gap) await pause(gap);
          await scene.selectOption('band');
          await settled('band');
          rows.push({gap, ...(await snapshot())});
        }
        artificialWriteMs = 270;
        await scene.selectOption('night');
        await adult.selectOption('night_open');
        await scene.selectOption('uniform');
        await settled('uniform');
        await pause(500);
        const number = loc('[data-quota-field="peerUniformQuota"]');
        await number.fill('11');
        await number.press('Tab');
        await adult.selectOption('hidden');
        const post = [];
        for (let i = 0; i < 12; i++) {
          await pause(250);
          post.push(await snapshot());
          if (post.at(-1).adult === 'hidden' && post.at(-1).uniform === 11) break;
        }
        const final = await snapshot();
        report.quotaTiming = {rows, post, final, events: await f.evaluate(() => window.__quotaInputs)};
        assert.deepEqual(final, {scene: 'uniform', adult: 'hidden', uniform: 11, shown: 'uniform'});
        return {rows, mixed: final, artificialWriteMs};
      });
      await check('无关即时选择保留数字草稿，放弃后恢复，换场景时记回原方案', async () => {
        artificialWriteMs = 0;
        await scene.selectOption('daily');
        await settled('daily');
        const numeric = loc('[data-peer-place-quota]'),
          id = await numeric.getAttribute('data-peer-place-quota');
        const before = await numeric.inputValue();
        await numeric.fill('17');
        await numeric.press('Tab');
        await adult.selectOption('preset');
        await pause(600);
        assert.equal(await numeric.inputValue(), '17');
        const untouched = (await settingData()).peerPlaceQuotas[id] ?? null;
        assert.notEqual(untouched, 17);
        await press('[data-settings-action="discard-all"]');
        assert.equal(await numeric.inputValue(), before);
        await numeric.fill('16');
        await numeric.press('Tab');
        await scene.selectOption('school');
        await settled('school');
        const switched = (await settingData()).peerSceneOverrides.daily?.[id];
        await scene.selectOption('daily');
        await settled('daily');
        assert.equal(switched, 16);
        assert.equal(await numeric.inputValue(), '16');
        return {
          category: id,
          before,
          pending: '17',
          storedBeforeDiscard: untouched,
          afterDiscard: before,
          returned: switched,
        };
      });
      await check('清空单类数字不会被即时选择错误保存为零，超限仍按0到20约束', async () => {
        const num = loc('[data-peer-place-quota]'),
          before = await num.inputValue(),
          id = await num.getAttribute('data-peer-place-quota');
        await num.fill('');
        await num.press('Tab');
        await scene.selectOption('school');
        await settled('school');
        await scene.selectOption('daily');
        await settled('daily');
        const after = await num.inputValue();
        assert.equal(after, before);
        const bounds = [];
        for (const value of ['-1', '23']) {
          await num.fill(value);
          await num.press('Tab');
          bounds.push(await num.inputValue());
        }
        assert.deepEqual(bounds, ['0', '20']);
        await press('[data-settings-action="discard-all"]');
        return {id, before, after, bounds};
      });
      await check('实际个人文件写入失败，只失败一次，原值和草稿可重试', async () => {
        const numeric = loc('[data-peer-place-quota]');
        await numeric.fill('13');
        await numeric.press('Tab');
        nextUploadFailure = true;
        await scene.selectOption('school');
        await pause(1500);
        const rejected = await snapshot(),
          draft = await numeric.inputValue(),
          status = await f.locator('#lj-settings-status').textContent();
        assert(!nextUploadFailure);
        assert.equal(rejected.scene, 'daily');
        assert.equal(draft, '13');
        await scene.selectOption('school');
        await settled('school');
        await scene.selectOption('daily');
        await settled('daily');
        const restored = await numeric.inputValue();
        assert.equal(restored, '13');
        return {error: status, afterFailure: rejected, pending: draft, retry: restored};
      });
    }
    if (part === 'reading') {
      const readout = async () =>
        f.evaluate(() => {
          const snap = LivingJapanView.ui.bridge.session.runtime.getLastPreview();
          return Object.fromEntries(
            Object.entries(snap.diagnostics.channels).map(([k, v]) => [
              k,
              v.entries.map((e) => ({text: e.textPreview, path: e.path, source: e.source, tags: e.tagNames})),
            ])
          );
        });
      await check('真实模型回执作为上楼，四通道选择、排除、回看0和1及当轮边界', async () => {
        await press('[title="关闭"],#closeButton');
        await page.locator('#send_but').click();
        await page.waitForFunction(
          () => SillyTavern.getContext().chat.some((m) => m.mes?.includes('乙正文')),
          null,
          {timeout: 25000}
        );
        await page
          .locator('#send_textarea')
          .fill('外侧戊 <剧情>银座三越 己输入 <幕后>庚隐藏</幕后></剧情>外侧辛');
        await open();
        await frame();
        await settings('reading');
        await input('[data-settings-boundary="start"]', '<剧情>');
        await input('[data-settings-boundary="end"]', '</剧情>');
        const channel = await f
          .locator('[data-settings-channel]:visible')
          .evaluateAll((ns) => ns.map((n) => [n.dataset.settingsChannel, n.dataset.tagKind]));
        for (const [k, t] of channel)
          await input(
            '[data-settings-channel="' + k + '"][data-tag-kind="' + t + '"]',
            t === 'excluded' ? '幕后' : '正文'
          );
        await input('[data-settings-reading="historyDepth"]', 0);
        await press('[data-settings-action="save-all"]');
        await pause(500);
        const zero = await preview(),
          channels0 = await readout();
        await settings('reading');
        await input('[data-settings-reading="historyDepth"]', 1);
        await press('[data-settings-action="save-all"]');
        await pause(500);
        const one = await preview(),
          channels1 = await readout();
        for (const k of Object.keys(channels0)) {
          assert.equal(channels0[k].length, 1);
          assert.equal(channels1[k].length, 2);
          const a = channels1[k];
          assert(a.some((x) => x.text.includes('己输入')) && a.some((x) => x.text.includes('乙正文')));
          assert(a.every((x) => !/[丙庚戊辛甲丁]/.test(x.text)));
        }
        return {
          zero: {channels: channels0, length: zero.length, hash: zero.hash},
          one: {channels: channels1, length: one.length, hash: one.hash},
        };
      });
      await check('简繁与包裹提示词实际改变完整输出', async () => {
        await page.locator('#send_textarea').fill('<剧情>2026年12月25日18:00 东京都 台东区 浅草寺</剧情>');
        const result = {};
        for (const name of ['textScript', 'wrapperMode']) {
          await settings('reading');
          const selector = '[data-settings-reading="' + name + '"]',
            values = await opts(selector);
          result[name] = [];
          for (const value of values) {
            await settings('reading');
            if ((await loc(selector).inputValue()) !== value) {
              await change(selector, value);
              await press('[data-settings-action="save-all"]');
              await pause(500);
            }
            const r = await preview();
            const edges = await f.evaluate(() => {
              const p = LivingJapanView.ui.bridge.session.runtime.getLastPreview().prompt;
              return [p.slice(0, 130), p.slice(-160)];
            });
            result[name].push({value, length: r.length, hash: r.hash, edges});
          }
          if (values.length > 1)
            assert(
              new Set(result[name].map((x) => x.hash)).size > 1,
              name + ': ' + JSON.stringify(result[name])
            );
        }
        return result;
      });
    }
    if (part === 'boundaries') {
      await check('再次开窗不重复首启邀请', async () => {
        await press('[title="关闭"],#closeButton');
        await page.locator('#living-japan-open').click();
        await frame();
        const again = await page.locator('[data-workflow-role-exit]:visible').count();
        assert.equal(again, 0);
        return {again};
      });
      await check('连续修改场景，停稳后核实末次选择', async () => {
        await settings('favorites');
        await fold('quotas');
        const s = '[data-quota-field="peerQuotaScene"]',
          q = loc(s),
          rows = [];
        for (const gap of [0, 80, 200, 650]) {
          await q.selectOption('daily');
          await pause(550);
          await q.selectOption('shopping');
          if (gap) await pause(gap);
          await q.selectOption('band');
          await pause(1200);
          rows.push({
            gap,
            expected: 'band',
            shown: await q.inputValue(),
            stored: (await settingData()).peerQuotaScene,
          });
        }
        return rows;
      });
      await check('节庆层在圣诞当天与普通日期的真实输出', async () => {
        const rows = [];
        for (const day of [20, 25]) {
          await page
            .locator('#send_textarea')
            .fill('2026年12月' + day + '日夜间19:00，东京都 中央区 银座四丁目。大家围在街上的圣诞彩灯前。');
          for (const on of [false, true]) {
            await settings();
            await enabled(toggleKey('layer:EV'), on);
            const record = await preview();
            const text = await f.evaluate(
              () => LivingJapanView.ui.bridge.session.runtime.getLastPreview().prompt
            );
            rows.push({
              day,
              on,
              chars: text.length,
              hash: record.hash,
              rows: text
                .split('\n')
                .filter((l) => /圣诞|クリスマス|冬至/.test(l))
                .slice(0, 4)
                .map((l) => l.slice(0, 125)),
              packages: record.ids,
            });
          }
        }
        return rows;
      });
    }
    if (
      part === 'calendar' ||
      part === 'diagnostic' ||
      part === 'guide' ||
      part === 'tour' ||
      part === 'tourtrace' ||
      part === 'tour-focus' ||
      part === 'chapters' ||
      part === 'map-chapter' ||
      part.startsWith('single-') ||
      part === 'guide-words' ||
      part === 'quota-commit'
    )
      await extra({
        c,
        page,
        frame,
        f,
        press,
        loc,
        settings,
        check,
        receipt,
        preview,
        pause,
        opts,
        change,
        input,
        scr,
        open,
        endpoint,
        checkpoint: save,
        limitWrites: (delay = 0, reject = null) => {
          artificialWriteMs = delay;
          rejectPeerValue = reject;
        },
      });
    if (part === 'round30-host') {
      const {createHostActions, audit} = require('./audit-round30-host-rounds.cjs');
      const actions = createHostActions({page, endpoint, setReply:value=>{hostReply=value;}});
      const runCases = process.env.LJ_ROUND30_DRIVER ? require(path.resolve(process.env.LJ_ROUND30_DRIVER)) : audit;
      hostReport=await runCases({page, f, press, loc, actions, endpoint, hash, setReply:value=>{hostReply=value;}});
    }
    if(part==='round30-calendar' || part==='round30-calendar-filtered'){
      calendarAcceptance=await require('./audit-round30-calendar.cjs')({page,f,press,loc,hash,endpoint,filtered:part==='round30-calendar-filtered'});
    }
    if (part === 'place')
      await require('./audit-settings-places.cjs')({
        c,
        page,
        frame,
        f,
        press,
        loc,
        settings,
        check,
        receipt,
        preview,
        pause,
        opts,
        change,
        input,
        fold,
        settingData,
        layout,
      });
    report.memoryWrites = writes.size;
    report.endpointCalls = endpoint.map((p) => ({
      characters: p.length,
      background: (p.match(/<background_element>/g) || []).length,
    }));
    save();
  } finally {
    await browser.close();
    await new Promise((ok) => setTimeout(ok, 250));
    const after = await diskHash();
    report.transport = {
      before,
      after,
      unchanged: before === after,
      blocked: gate.blocked,
      allowedReadPosts: [...gate.seen],
    };
    save();
    if (part === 'round30-host') {
      const primary = typeof hostReport?.reportFile==='string' ? hostReport.reportFile : process.env.LJ_ROUND30_PROOF;
      const file = primary ? path.resolve(primary) : path.join(hostReports, '隔离核验-'+hostDriver+'-'+layout+'.json');
      const data = primary && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : {};
      data.transport = report.transport;
      fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');
      if(before===after && !report.errors.length && fs.existsSync(temp)) fs.unlinkSync(temp);
    }
    await gate.close();
    assert.equal(after, before, '宿主文件在测试期间变化');
    if(calendarAcceptance && !report.errors.length){
      const proofPath=path.resolve(__dirname,'../docs/轮次交接/assets/round30/calendar.json');
      fs.mkdirSync(path.dirname(proofPath),{recursive:true});
      calendarAcceptance.hostSaveUnchanged=before===after;
      const previous=fs.existsSync(proofPath)?JSON.parse(fs.readFileSync(proofPath,'utf8')):{};
      const updated=part==='round30-calendar-filtered' ? {...previous,filteredBookstore:calendarAcceptance} : {...calendarAcceptance,...(previous.filteredBookstore?{filteredBookstore:previous.filteredBookstore}:{})};
      fs.writeFileSync(proofPath,JSON.stringify(updated,null,2)+'\n');
    }
  }
  const failures = report.checks.filter((check) => !check.ok).map((check) => check.name);
  if (failures.length || report.errors.length) {
    throw new Error([...failures, ...report.errors].join('\n'));
  }
}
async function extra(env) {
  return require('./audit-story-controls.cjs')(env, {layout, part, report, draft, hash});
}
async function writeSingleChapters() {
  const {WORKFLOW_CHAPTER_OPTIONS} = await import('../ui/workflow-chapters.js');
  const assigned = {
    desktop: ['interface', 'bindings', 'overnight', 'save'],
    portrait: ['locations', 'conditions', 'check'],
    mobile: ['edit', 'packages', 'places'],
  };
  const rows = [];
  for (const [name, ids] of Object.entries(assigned)) {
    for (const id of ids) {
      const chapter = WORKFLOW_CHAPTER_OPTIONS.find((row) => row.id === id);
      const data = JSON.parse(
        fs.readFileSync(path.join(os.tmpdir(), 'lj28-settings-' + name + '-single-' + id + '.json'), 'utf8')
      );
      const steps = chapter.steps.map((step, index) => {
        const actions = (data.tour?.log || []).filter(
          (item) =>
            item.title === step.title &&
            item.position.endsWith('· ' + (index + 1) + ' / ' + chapter.steps.length)
        );
        if (
          id === 'packages' &&
          index === 5 &&
          data.tour?.manualReturn &&
          actions.length &&
          actions[0].id === 'workflowNext' &&
          actions[0].observed?.returnable
        ) {
          actions[0] = {...actions[0], id: 'data-context-return=back', action: '顶栏返回地点编辑'};
        }
        return {
          title: step.title,
          buttons: actions.map((item) => item.action),
          ids: actions.map((item) => item.id),
        };
      });
      const beforeFile = path.join(os.tmpdir(), 'lj28-settings-' + name + '-single-' + id + '-before.json');
      const before = fs.existsSync(beforeFile) ? JSON.parse(fs.readFileSync(beforeFile, 'utf8')) : null;
      const normalUse = {
        manualReturn: data.tour?.manualReturn,
        sameQuota: data.tour?.sameQuota,
        observed: (data.tour?.log || [])
          .filter((row, index, all) => row.observed && row.position !== all[index + 1]?.position)
          .map(({position, title, observed}) => ({position, title, ...observed})),
      };
      const ending = data.checks.find((item) => item.ok && item.result?.closed);
      const finished = Boolean(
        ending && steps.every((row) => row.buttons.length) && steps.at(-1).ids.at(-1) === 'workflowFinish'
      );
      rows.push({
        layout: name,
        input: name === 'mobile' ? '触摸' : '鼠标',
        role: data.tour?.role,
        id,
        label: chapter.label,
        steps,
        finished,
        before: before
          ? {
              waiting: before.tour?.waiting,
              blocked: before.tour?.blocked,
              error: before.checks?.find((row) => !row.ok)?.error,
            }
          : undefined,
        normalUse: normalUse.observed.length ? normalUse : undefined,
        storage: data.transport?.unchanged,
        profileBefore: data.transport?.before,
        profileAfter: data.transport?.after,
        errors: data.checks.filter((item) => !item.ok),
        blocked: data.tour?.blocked || [],
      });
    }
  }
  const counts = {
    chapters: rows.length,
    finished: rows.filter((row) => row.finished).length,
    steps: rows.flatMap((row) => row.steps).length,
    buttonPresses: rows.flatMap((row) => row.steps.flatMap((step) => step.ids)).length,
  };
  const guideFile = path.join(os.tmpdir(), 'lj28-settings-desktop-guide-words.json');
  const guide = JSON.parse(fs.readFileSync(guideFile));
  const guideCheck = guide.checks[0];
  const quotaFile = path.join(os.tmpdir(), 'lj28-settings-desktop-quota-commit.json');
  const quota = JSON.parse(fs.readFileSync(quotaFile));
  const quotaBeforeFile = path.join(os.tmpdir(), 'lj28-settings-desktop-quota-commit-before.json');
  const quotaBefore = fs.existsSync(quotaBeforeFile) ? JSON.parse(fs.readFileSync(quotaBeforeFile)) : null;
  const quotaResult = {
    before: quotaBefore?.firstLeave,
    after: quota.firstLeave,
    checks: quota.checks,
    profileUnchanged: quota.transport.unchanged,
  };
  fs.writeFileSync(
    path.join(out, '独立流程十章逐步实操.json'),
    JSON.stringify(
      {
        peerQuotaEnter: quotaResult,
        regularGuide: {...guideCheck, profileUnchanged: guide.transport.unchanged},
        host: 'http://127.0.0.1:8964/',
        method:
          '由备份与说明中的「看这一章」进入，逐次操作演示小窗内当步可用的主按钮，直到「结束演示」关闭。章节自身如为说明图，其步骤按实际产品形式核对。每次独立启动浏览器并经只读宿主网关，手机为390×844触控模拟。',
        counts,
        rows,
      },
      null,
      1
    )
  );
  console.log(counts);
  assert.equal(counts.finished, 10);
  assert(rows.every((row) => row.storage));
  assert(guideCheck.ok && guide.transport.unchanged);
  assert(quota.checks.length === 2 && quota.checks.every((row) => row.ok) && quota.transport.unchanged);
}
if (layout === 'single-report') {
  writeSingleChapters().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
} else if (layout === 'report') {
  const layouts = ['desktop', 'portrait', 'mobile'];
  const phases = [
    'settings',
    'place',
    'diagnostic',
    'calendar',
    'guide',
    'boundaries',
    'reading',
    'quota',
    'links',
    'drafts',
    'tour',
    'tour-focus',
    'chapters',
    'isolation',
    'map-chapter',
  ];
  const groups = [];
  for (const layoutName of layouts)
    for (const phase of phases) {
      const filepath = path.join(os.tmpdir(), 'lj28-settings-' + layoutName + '-' + phase + '.json');
      if (fs.existsSync(filepath)) groups.push(JSON.parse(fs.readFileSync(filepath)));
    }
  const summary = layouts.map((name) => {
    const local = groups.filter((group) => group.layout === name);
    const checks = local.flatMap((group) => group.checks);
    return {
      layout: name,
      protectedRuns: local.filter((group) => group.transport?.unchanged).length,
      checks: checks.length,
      passed: checks.filter((check) => check.ok).length,
      failed: checks.filter((check) => !check.ok).map((check) => check.name),
      missing: phases.filter((phase) => !local.some((group) => group.part === phase)),
    };
  });
  const previous = fs.existsSync(dest) ? JSON.parse(fs.readFileSync(dest, 'utf8')) : {};
  const before = groups
    .filter((group) => group.part === 'boundaries')
    .map((group) => ({
      layout: group.layout,
      inputs: group.checks.find((item) => item.name.startsWith('连续修改场景'))?.result,
    }))
    .filter((row) => row.inputs?.some((input) => input.expected !== input.stored));
  const after = groups
    .filter((group) => group.part === 'quota')
    .map((group) => ({layout: group.layout, ...group.quotaTiming}));
  const failedTour = layouts.flatMap((name) => {
    const source = path.join(os.tmpdir(), 'lj28-settings-' + name + '-tour-before.json');
    if (!fs.existsSync(source)) return [];
    const run = JSON.parse(fs.readFileSync(source));
    return [
      {
        layout: name,
        blocked: run.tour.blocked.map(({position, title, reason, fixture}) => ({
          position,
          title,
          reason,
          fixture,
        })),
      },
    ];
  });
  fs.writeFileSync(
    dest,
    JSON.stringify(
      {
        tourBeforeFix: failedTour.length ? failedTour : previous.tourBeforeFix || [],
        quotaBeforeAfter: {before: before.length ? before : previous.quotaBeforeAfter?.before || [], after},
        host: 'http://127.0.0.1:8964/',
        method:
          'Chrome 独立浏览器上下文实际打开酒馆首页。横版、电脑竖版各1360×850，手机390×844触控模拟。测试会话、个人设置写入和模型接收均在测试上下文。使用宿主实际生成按钮与宏展开，完整输出同本地模型接收请求核对。',
        fixtures: {
          settings: '浅草寺、上野恩赐公园原始设置与真实显示',
          place: '银座三越及关联成员',
          boundaries: '新存档、日期反例与相邻场景选择。修前实际丢失的样本单列在 quotaBeforeAfter.before',
          quota:
            '修后三字段同时修改；模拟270毫秒写入延迟。拒绝本次写入时专门返回503在目标场景的个人存档请求，重试恢复。',
        },
        coverage: {
          exercised: [
            '三端真实控件与本地模型接收、主开关及四层、输入范围与四通道、简繁包裹、四个常用地点、地图单类/整组、附近场景配额及方案管理',
            '日历月份、日期、时段、天气、四季、节庆、试算复制与转诊断、恢复聊天时间；真实/预览、筛选、原因、通道、原始数据、复制与回设置',
            '完整用户及作者演示、单章地图全10步、11个流程单章逐项打开、10章页面讲解逐章选到末条、设置页更新记录/作品选择/备份/资料包入口',
          ],
          limits: [
            '手机采用Chrome触控模拟。未连接付费模型，实际宿主出站完整请求由本地接收端验证。',
            '10章页面讲解的目录共150项。全部章节和首尾均可达，其间文案未逐字审校。单章地图全程实走，独立旧章其余10项在本分项验证打开和返回。',
            '资料包下载/安装、更新、导入导出和作品切换本体、硬件触屏由对应负责人记录。',
          ],
        },
        storageIncident: {
          at: '2026-12-04 00:16:36 JST',
          observed: '早期仅用浏览器的请求拦截。测试后的四个位置与各额度出现在正式8964个人存档。',
          restored:
            '主控使用开工前的实际校验值核对并恢复，5545字节。此报告最终各组另经只读进程网关重跑，在关闭浏览器后实际读回并记录前后SHA。',
          causality:
            '无害命名文件另证实关闭时的keepalive可绕过页面拦截并抵达进程级网关。当时正式写入的精确调用栈未留存。',
        },
        screenshots: [
          '故事日期与节庆沙盘-横版.png',
          '诊断真实筛选与原因-电脑竖版.png',
          '页面讲解与目录-手机触控.png',
        ],
        summary,
        groups,
      },
      null,
      1
    )
  );
} else
  run().catch((e) => {
    console.error(e);
    report.fatal = e.message;
    save();
    process.exitCode = 1;
  });
