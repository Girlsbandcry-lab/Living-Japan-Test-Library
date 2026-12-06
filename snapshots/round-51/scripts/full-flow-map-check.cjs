'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(
  path.join(
    process.env.USERPROFILE,
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'
  )
);
const out = path.resolve('docs/轮次交接/assets/round28/P2');
const file = process.env.LJ_MAP_CHECK_RESULT || path.join(out, '地图地区与新建实操.json');
let browser, context, page, f, gate;
const results = {
  host: '8964',
  storage: '独立浏览器上下文，上传和设置写入在本次会话内单独保存',
  sessions: [],
  checks: [],
};
const writes = new Map(),
  events = [];
function save() {
  fs.mkdirSync(out, {recursive: true});
  fs.writeFileSync(file, JSON.stringify(results, null, 2));
}
async function boot(layout = 'desktop', configureContext) {
  const boardId = process.env.LJ_MAP_PRIVATE_BOARD ? 'modern-korea' : 'japan';
  writes.set('/user/files/living-japan-board-selection.json', Buffer.from(JSON.stringify({boardId})));
  if (process.env.LJ_MAP_PRIVATE_BOARD)
    writes.set(
      '/user/files/living-japan-user-modern-korea.json',
      fs.readFileSync(process.env.LJ_MAP_PRIVATE_BOARD)
    );
  gate ||= await require('./host-readonly-gate.cjs').startHostGate();
  browser ||= await chromium.launch({
    args: gate.chromeArgs,
    executablePath: path.join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'),
    headless: true,
  });
  context = await browser.newContext({
    viewport: layout === 'mobile' ? {width: 390, height: 844} : {width: 1360, height: 850},
    hasTouch: layout === 'mobile',
    isMobile: layout === 'mobile',
    locale: 'zh-CN',
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  });
  await context.route('**/api/files/upload', (r) => {
    const {name, data} = r.request().postDataJSON();
    writes.set('/user/files/' + name, Buffer.from(data, 'base64'));
    return r.fulfill({json: {path: '/user/files/' + name}});
  });
  await context.route('**/api/files/delete', (r) => {
    let data = r.request().postDataJSON();
    writes.set('/' + String(data.path || '').replace(/^\//, ''), null);
    return r.fulfill({json: {ok: true}});
  });
  await context.route('**/user/files/**', (r) => {
    const k = decodeURIComponent(new URL(r.request().url()).pathname);
    return writes.has(k)
      ? r.fulfill(writes.get(k) ? {body: writes.get(k)} : {status: 404, body: ''})
      : r.continue();
  });
  await context.route('**/api/settings/save', (r) => r.fulfill({json: {ok: true}}));
  await context.exposeBinding('__flowRecord', (_, entry) => events.push(entry));
  await configureContext?.(context);
  page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => console.error(e.message));
  const transport = await page.goto('http://127.0.0.1:8964/__lj28_transport_check__');
  if (!(await transport.json()).isolated) throw Error('地图测试未连到隔离的酒馆入口');
  await page.goto('http://127.0.0.1:8964/', {waitUntil: 'domcontentloaded'});
  await page.locator('#living-japan-open').click({timeout: 90000});
  const quit = page.locator('#living-japan-workflow-tour[open] [data-workflow-role-exit]');
  if (await quit.isVisible()) await quit.click();
  await frame();
  console.log('ready', await f.locator('body').getAttribute('data-layout'));
}
async function frame() {
  const n = page.locator('#living-japan-viewport iframe:visible').first();
  await n.waitFor({timeout: 30000});
  f = await (await n.elementHandle()).contentFrame();
  await f.locator('#ljLoading').waitFor({state: 'hidden', timeout: 30000});
  await f.evaluate(() => {
    if (document.documentElement.dataset.mapAuditEvents) return;
    document.documentElement.dataset.mapAuditEvents = 'true';
    for (const type of ['click', 'input', 'change'])
      document.addEventListener(
        type,
        (e) => {
          if (!e.isTrusted) return;
          const n = e.target.closest?.('button,input,select,textarea,summary,label');
          if (!n) return;
          const keep = Object.entries(n.dataset).filter(([k]) =>
            /^(ljMap|mapMode|mapFavorite|travel|action|reader|railAction|placeEdit|typeOption|modeSwitch|modeCycle|go|settingsCommon)$/.test(
              k
            )
          );
          window.__flowRecord({
            type,
            control: n.id || Object.fromEntries(keep),
            caption: (n.getAttribute('aria-label') || n.title || n.innerText || n.placeholder || '')
              .trim()
              .slice(0, 36),
            ...(type === 'input' || type === 'change'
              ? {value: n.type === 'checkbox' ? n.checked : (n.value || '').slice(0, 70)}
              : {}),
          });
        },
        true
      );
  });
}
async function inventory(loc = f) {
  return loc
    .locator(
      'button:visible,input:visible,select:visible,textarea:visible,summary:visible,[role=button]:visible'
    )
    .evaluateAll((nodes) =>
      nodes
        .map((n) => ({
          tag: n.localName,
          t: (n.textContent?.trim() || n.title || n.placeholder || n.getAttribute('aria-label') || '').slice(
            0,
            36
          ),
          id: n.id || undefined,
          d: Object.fromEntries(
            Object.entries(n.dataset).filter(
              ([k]) => !['id', 'legacyClick', 'mapEntity', 'relatedId'].includes(k)
            )
          ),
          disabled: n.disabled || undefined,
        }))
        .filter(
          (v, i, all) =>
            i ===
            all.findIndex((o) => o.t === v.t && o.id === v.id && JSON.stringify(o.d) === JSON.stringify(v.d))
        )
    );
}
async function ctrl(sel, kind = 'click', value) {
  const loc = f.locator(sel).filter({visible: true}).first();
  if (kind === 'click') await loc.click();
  else if (kind === 'fill') await loc.fill(value);
  else if (kind === 'select') await loc.selectOption(value);
  else if (kind === 'press') await loc.press(value);
  await page.waitForTimeout(200);
}
async function record(name, input, work, read) {
  const first = events.length;
  try {
    await work();
    const actual = await read();
    results.checks.push({
      name,
      input,
      layout:
        (await f.locator('body').getAttribute('data-window-layout')) ||
        (await f.locator('body').getAttribute('data-layout')),
      actual,
      actions: events.slice(first),
    });
    save();
    return actual;
  } catch (e) {
    console.log(name, e.message);
    throw e;
  }
}
async function snap(n) {
  await page.screenshot({path: path.join(out, n + '.png')});
}
async function close() {
  try {
    await browser?.close();
  } finally {
    await gate?.close();
  }
}
module.exports = {
  boot,
  frame,
  inventory,
  ctrl,
  record,
  snap,
  results,
  save,
  get f() {
    return f;
  },
  get page() {
    return page;
  },
  get writes() {
    return [...writes.keys()];
  },
  close,
};
