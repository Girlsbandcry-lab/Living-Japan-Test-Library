/* Real input and read-only DOM sampling inside the isolated 8964 host session. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const tmp = path.join(os.tmpdir(), 'living-japan-r27-p3-frames');
const saved = process.argv.includes('--panel-baseline');
const queries = {
  mode: '[data-lj-map="mode"].selected,[data-lj-map="mode"].is-active,[data-lj-map="mode"][aria-pressed="true"],[data-map-mode="ultra"]',
  endpoint: '[data-map-search-row] [data-lj-map="origin"],.lj-related-item [data-list-endpoint="origin"]',
  chip: '.lj-map-pick-meta .lj-place-chip,.lj-place-subline .lj-place-chip',
  count: '.lj-map-pick-title-count,.lj-tree-count,.lj-related-toolbar small',
  history: '[data-map-history] button,.map-search-history7 button,[data-lj-map="history"] .lj-quick-label',
  nav: 'button[data-go],button[data-page],button[data-nav],button[title="切换明暗配色"],#themeButton',
  searchName: '[data-map-search-row] .lj-search-copy>b',
  searchDescription: '[data-map-search-row] .lj-place-summary',
  related: '.lj-related-page-list .lj-map-pick-name,.lj-related-page-list .lj-map-list-name',
  relatedDescription: '.lj-related-page-list .lj-map-row-secondary',
  owner: '.lj-directory-owner-name',
  button: '.lj-related-item [data-related-action="append"],.lj-map-pick-close',
  tree: '.loc10-tree .lj-name,#regionTree .lj-name',
  directory: '#loc10List [data-select] .lj-name,#regionList [data-select] .lj-name',
  directorySearch: '#loc10List [data-result] .lj-name,#regionList [data-result] .lj-name',
  directoryDescription: '#loc10List .lj-place-summary,#regionList .lj-place-summary',
  material: '.pkg10-name,.lj-material-title-line>.lj-name',
  diagnostic: '[data-diagnostic-place-name]',
  body: '.lj-inline-prose-body',
  mapTitle: '.place7h [data-map-title],.place7h,#mainPlaceName',
  compactMapTitle: '#dockPlaceName,#mapCompact7 .map-compact-title strong',
  directoryTitle:
    '#loc10DetailName,.lj-mobile-detail-head>h3,.lj-solid-washi-detail .lj-object-title,.lj-solid-washi-detail h2',
  pick: '.lj-map-pick-list .lj-map-pick-name',
  pickDescription: '.lj-map-pick-list .lj-map-row-secondary',
  pickTitle: '.lj-map-pick-title-name'
};
function inspect(selectors) {
  const out = {};
  const fields = [
    'fontFamily',
    'fontWeight',
    'fontSize',
    'letterSpacing',
    'lineHeight',
    'color',
    'backgroundColor',
    'whiteSpace',
    'textOverflow',
    'overflowX',
    'overflowY'
  ];
  for (const [kind, selector] of Object.entries(selectors)) {
    const items = [];
    for (const el of document.querySelectorAll(selector)) {
      const box = el.getBoundingClientRect(),
        text = el.textContent.trim(),
        style = getComputedStyle(el);
      if (!text || !box.width || !box.height || style.visibility === 'hidden') continue;
      let l = Math.max(0, box.left),
        r = Math.min(innerWidth, box.right),
        t = Math.max(0, box.top),
        b = Math.min(innerHeight, box.bottom);
      for (let p = el.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p),
          q = p.getBoundingClientRect();
        if (s.overflowY !== 'visible') {
          t = Math.max(t, q.top);
          b = Math.min(b, q.bottom);
        }
        if (s.overflowX !== 'visible') {
          l = Math.max(l, q.left);
          r = Math.min(r, q.right);
        }
      }
      if (b <= t || r <= l) continue;
      const hit = document.elementFromPoint((l + r) / 2, (t + b) / 2),
        owner = el.closest('button') || el;
      if (hit !== owner && !owner.contains(hit) && !el.contains(hit)) continue;
      const row = el.closest('[data-entity-row],[data-map-search-row],.lj-map-list-row,.lj-row'),
        rb = row?.getBoundingClientRect();
      const cv = document.createElement('canvas').getContext('2d');
      cv.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      const glyph = cv.measureText(text.slice(0, 100)),
        emHeight = (glyph.actualBoundingBoxAscent || 0) + (glyph.actualBoundingBoxDescent || 0);
      const range = document.createRange();
      range.selectNodeContents(el);
      const textRects = Array.from(range.getClientRects());
      const firstText = textRects[0];
      const round = x => Math.round(x * 100) / 100;
      items.push({
        text: text.slice(0, 95),
        characters: text.length,
        selector:
          el.tagName.toLowerCase() +
          (el.id ? '#' + el.id : '') +
          (el.classList.length ? '.' + [...el.classList].join('.') : ''),
        css: Object.fromEntries(fields.map(f => [f, style[f]])),
        width: round(box.width),
        height: round(box.height),
        rowHeight: rb && round(rb.height),
        glyphInkHeight: round(emHeight),
        textFitsHeight: emHeight <= Math.max(box.height, parseFloat(style.lineHeight) || 0) + 1,
        verticalRowSpace:
          rb && firstText ? [round(firstText.top - rb.top), round(rb.bottom - firstText.bottom)] : null,
        ellipsized: el.scrollWidth > el.clientWidth + 1 && style.textOverflow === 'ellipsis',
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        centerExposed: true,
        hover: el.matches(':hover'),
        selection: row?.className || null
      });
    }
    if (items.length)
      out[kind] = {
        total: items.length,
        examples: [
          items[0],
          items.find(x => x.ellipsized),
          items.reduce((a, b) => (a.characters > b.characters ? a : b))
        ].filter((v, i, a) => v && a.indexOf(v) === i)
      };
  }
  return out;
}
async function measure({ out, page, f, aim, setFull, modules, layout, errors, sharp }) {
  fs.mkdirSync(out, { recursive: true });
  fs.mkdirSync(tmp, { recursive: true });
  const proof = { layout, viewport: page.viewportSize(), modules, scenes: [], actions: [], issues: [] };
  const selector = s =>
    f
      .locator(
        s
          .split(',')
          .map(s => s.trim() + ':visible')
          .join(',')
      )
      .first();
  const take = async (name, mode, theme, shot = false) => {
    await f.evaluate(async () => await document.fonts.ready);
    const styles = await f.evaluate(inspect, queries);
    const feedback = await f.evaluate(() =>
      [
        ...document.querySelectorAll(
          '[data-map-search-row].is-active-search-row,[data-map-search-row]:hover,.lj-row.selected,.lj-map-list-row:hover'
        )
      ]
        .filter(n => n.offsetWidth)
        .slice(0, 4)
        .map(n => ({
          tag: n.className,
          text: n.textContent.trim().slice(0, 36),
          color: getComputedStyle(n).color,
          bg: getComputedStyle(n).backgroundColor,
          shadow: getComputedStyle(n).boxShadow,
          outline: getComputedStyle(n).outline
        }))
    );
    const modes=process.argv.includes('--open-levels')?await f.evaluate(()=>[...document.querySelectorAll('[data-map-mode],[data-lj-map="reading-filter"]')].filter(n=>{const r=n.getBoundingClientRect(),p=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.width&&r.height&&(p===n||n.contains(p));}).map(n=>n.innerText.trim())):undefined;
    proof.scenes.push({ name, mode, theme, styles, feedback, modes });
    if (shot && !saved)
      await page.screenshot({ path: path.join(tmp, [layout, name, mode, theme].join('-') + '.png') });
  };
  const click = async e =>
    layout === 'mobile' || process.argv.includes('--touch-desktop')
      ? e.tap({ timeout: 4500 })
      : e.click({ timeout: 4500 });
  const active = async s => {
    const a = selector(s);
    if (await a.isVisible()) await click(a);
    else throw Error('不可见 ' + s);
  };
  const theme = async v => {
    if ((await f.evaluate(() => document.body.dataset.theme)) !== v)
      await active('button[title="切换明暗配色"],#themeButton');
    await f.waitForFunction(t => document.body.dataset.theme === t, v);
  };
  const waitVisible = async s => await selector(s).waitFor({ state: 'visible', timeout: 9500 });
  const wait = async () => await page.waitForTimeout(190);
  const run = async (name, action) => {
    try {
      await action();
    } catch (e) {
      proof.issues.push([name, String(e.message).slice(0, 450)]);
      console.error(name, String(e.message).slice(0, 180));
    }
  };
  const search = async word => {
    const input = selector('[data-map-query]');
    await click(input);
    await input.fill(word);
    await waitVisible('[data-map-search-row] .lj-search-copy>b');
    await wait();
    return input;
  };
  const store = () =>
    fs.writeFileSync(
      path.join(saved ? tmp : out, '界面实测-' + layout + (saved ? '-旧版' : '') + '.json'),
      JSON.stringify({ ...proof, errors }, null, 2)
    );
  const inputState = async () =>
    await f.evaluate(() => ({
      selected: LivingJapanView.ui.state.selected?.id || LivingJapanView.ui.state.selectedId || null,
      title: [...document.querySelectorAll('[data-map-title]')]
        .filter(n => n.offsetWidth)
        .map(n => n.textContent.trim()),
      fonts: [...document.fonts].filter(x => x.status === 'loaded').map(x => [x.family, x.weight])
    }));
  if(process.argv.includes('--mode-captions') || process.argv.includes('--open-levels')){
    const url=f.url(),pathname=decodeURIComponent(new URL(url).pathname);
    if(pathname.includes('/Living-Japan/')){
      const response=await page.request.get(url);
      if(!response.ok())throw Error('读取布局原件失败 '+response.status());
      modules[pathname.split('/Living-Japan/').at(-1)]=require('node:crypto').createHash('sha256').update(await response.body()).digest('hex');
    }
  }
  if (process.argv.includes('--mode-captions')) {
    const before=process.argv.includes('--old-mode-controls');
    const result=await controls({f,page,layout,theme,setFull,aim,click,before});
    fs.writeFileSync(path.join(tmp,'档名-'+layout+'-'+(before?'before':'after')+'.json'),JSON.stringify({layout,modules,result}));
    return;
  }
  const gallery = process.argv.find(a => a.startsWith('--panel-gallery='))?.split('=')[1];
  if (gallery) {
    await theme(gallery);
    await setFull(false);
    await aim({ center: [613.5365, 457.1977], scale: 2.5, mode: 'detail' });
    if (layout !== 'mobile') {
      await search(layout === 'desktop' ? '银座走廊街' : '银座三越');
      await f.waitForFunction(
        () =>
          [...document.querySelectorAll('[data-search-audit]')].some(
            n =>
              n.offsetWidth && n.getAttribute('aria-busy') === 'false' && n.querySelector('[data-map-search-row]')
          ),
        {},
        { timeout: 25000 }
      );
      if (layout === 'desktop') {
        await active('[data-map-search-row] [data-lj-map="search-children"]');
        await waitVisible('.lj-related-page-list .lj-related-open');
        await wait();
        await take('容器', '普通', gallery, true);
      } else {
        const level=f.locator('[data-map-level-control][data-expanded="false"] [aria-pressed="true"]:visible').first();
        if(process.argv.includes('--open-levels') && await level.isVisible())await click(level);
        await take('地图搜索', '普通', gallery, true);
      }
    }
    await directory({
      f,
      page,
      selector,
      click,
      run,
      take,
      proof,
      wait,
      waitVisible,
      active,
      layout,
      dark: gallery,
      saved: false
    });
    await page.waitForTimeout(150);
    const directorySearch = proof.scenes.find(s => s.name === '地区搜索');
    const v = directorySearch?.styles.directorySearch?.examples[0];
    if (!v || Math.abs(parseFloat(v.css.lineHeight) - 13.6 * 1.28) > 0.02)
      throw Error('地区搜索实窗行高 ' + v?.css.lineHeight);
    const file = path.join(tmp, '签收-' + layout + '-' + gallery + '.json');
    fs.writeFileSync(
      file,
      JSON.stringify({ layout, theme: gallery, modules, scenes: proof.scenes, actions: proof.actions })
    );
    return;
  }
  if (process.argv.includes('--panel-peers')) {
    await setFull(false);
    for (const dark of ['day', 'night']) {
      await theme(dark);
      await f.evaluate(async () => await LivingJapanView.ui.showPage('map'));
      await search('银座走廊街');
      const child = selector('[data-map-search-row] [data-lj-map="search-children"]');
      await click(child);
      await waitVisible('[data-related-action="peers"]');
      await take('容器下级', '普通', dark);
      await active('[data-related-action="peers"]');
      await waitVisible('.lj-related-page-list[aria-label*="同级"] .lj-related-open');
      await take('同级', '普通', dark);
      await active('[data-related-action="own"]');
      await waitVisible('.lj-related-page-list[aria-label*="下级"] .lj-related-open');
      const member = selector('.lj-related-page-list .lj-related-open');
      const id = await member.getAttribute('data-related-id');
      await click(member);
      await wait();
      proof.actions.push({ scene: '同级切回下级并选择', theme: dark, target: id, ...(await inputState()) });
      const route = selector('[data-lj-map="locate-region"]');
      if ((await route.isVisible()) && (await clickable(route))) {
        await click(route);
        await waitVisible('#loc10List,#regionList');
        await wait();
        await take('从地图进入地点所属目录', '地区', dark);
        const name = await f.evaluate(() =>
          [...document.querySelectorAll('[data-entity-row] .lj-name')]
            .filter(n => n.offsetWidth)
            .slice(0, 4)
            .map(n => n.textContent)
        );
        proof.actions.push({ scene: '地图到地区目录', theme: dark, visibleNames: name });
      }
    }
    const file = path.join(out, '同级与下级-' + layout + '.json');
    fs.writeFileSync(
      file,
      JSON.stringify(
        {
          modules,
          actions: proof.actions,
          selection: proof.scenes.map(s => ({
            name: s.name,
            theme: s.theme,
            examples: Object.fromEntries(
              Object.entries(s.styles)
                .filter(([k]) =>
                  ['related', 'chip', 'directory', 'relatedDescription', 'directoryTitle'].includes(k)
                )
                .map(([k, v]) => [k, v.examples[0]])
            )
          }))
        },
        null,
        2
      )
    );
    return;
  }
  if (process.argv.includes('--facility-touch')) {
    const list = await facility({ page, f, aim, setFull, layout, selector, search, click, wait, waitVisible });
    fs.writeFileSync(
      path.join(out, '母设施触摸-' + layout + '.json'),
      JSON.stringify({ modules, ...list }, null, 2)
    );
    if (list.issues.length) throw Error(list.issues.join(' / '));
    return;
  }
  if (process.argv.includes('--panel-touch')) {
    const trials = [];
    for (const setup of process.argv.includes('--panel-work')
      ? ['刚清空搜索']
      : ['无搜索停稳', '刚清空搜索', '清空后停稳']) {
      await f.evaluate(async () => await LivingJapanView.ui.showPage('map'));
      await setFull(true);
      if (setup !== '无搜索停稳') {
        await search('银座');
        await active('[data-map-search-row] [data-lj-map="search-choose"]');
        await wait();
      }
      await f.evaluate(() => {
        window.__sheetTrace = [];
        for (const type of ['pointerdown', 'pointerup', 'click', 'dblclick', 'focusin'])
          document.addEventListener(
            type,
            e =>
              window.__sheetTrace.push({
                action: type,
                t: performance.now(),
                target: e.target.id || e.target.className,
                xy: [e.clientX, e.clientY],
                detail: e.detail
              }),
            { capture: true, once: false, signal: (window.__sheetAbort ||= new AbortController()).signal }
          );
      });
      await extraMap({
        f,
        page,
        aim,
        layout,
        mode: setup,
        dark: 'day',
        selector,
        click,
        run,
        take,
        proof,
        wait,
        waitVisible,
        inputState
      });
      const trace = await f.evaluate(() => {
        window.__sheetAbort.abort();
        window.__sheetAbort = null;
        return window.__sheetTrace;
      });
      trials.push({ setup, trace: trace.filter(x => x.action !== 'focusin' || typeof x.target === 'string') });
    }
    const after = process.argv.includes('--panel-p2-control')
      ? 'P2'
      : process.argv.includes('--touch-fixed')
        ? 'P3修后'
        : 'P3';
    const device = process.argv.includes('--panel-work')
      ? '单镜计时'
      : process.argv.includes('--touch-desktop')
        ? '电脑触屏'
        : { desktop: '横版', portrait: '电脑竖版', mobile: '手机' }[layout];
    fs.writeFileSync(
      path.join(out, device + '全图实点-' + after + '.json'),
      JSON.stringify({ modules, trials, actions: proof.actions, issues: proof.issues }, null, 2)
    );
    if (process.argv.includes('--touch-fixed') && proof.issues.length) throw Error(JSON.stringify(proof.issues));
    return;
  }
  if (process.argv.includes('--font-actual')) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    await cdp.send('DOM.getDocument', { depth: 2, pierce: true });
    const trace = [];
    const platform = async (key, selectorText) => {
      const expr = `[...document.querySelectorAll('#living-japan-viewport iframe')].find(n=>n.offsetWidth).contentDocument.querySelectorAll(${JSON.stringify(selectorText)})`;
      const res = await cdp.send('Runtime.evaluate', {
        expression: `[...${expr}].find(n=>n.offsetWidth&&n.textContent.trim())`
      });
      if (!res.result.objectId) return;
      const { nodeId } = await cdp.send('DOM.requestNode', { objectId: res.result.objectId });
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      trace.push({ role: key, fonts });
    };
    await setFull(false);
    await search('银座');
    const first = selector('[data-map-search-row] [data-lj-map="search-choose"]');
    const state = () =>
      first.evaluate(n => {
        const row = n.closest('[data-map-search-row]'),
          badge = row.querySelector('.lj-search-number'),
          s = getComputedStyle(badge);
        return {
          id: row.dataset.mapSearchRow,
          hover: row.matches(':hover'),
          selected: row.classList.contains('is-active-search-row'),
          ink: s.color,
          bg: s.backgroundColor,
          transform: s.transform,
          shadow: getComputedStyle(row).boxShadow
        };
      });
    const feedback = [];
    await page.mouse.move(0, 0);
    feedback.push(await state());
    await first.hover();
    await wait();
    feedback.push(await state());
    await click(first);
    await wait();
    feedback.push(await state());
    await platform('地图搜索店名', queries.searchName);
    await platform('分类说明', queries.searchDescription);
    await platform('操作按钮', queries.endpoint);
    const child = selector('[data-map-search-row] [data-lj-map="search-children"]');
    await click(child);
    await waitVisible('.lj-related-open');
    await platform('容器成员', queries.related);
    await setFull(true);
    await f.evaluate(async () => await LivingJapanView.modules.map.render());
    await wait();
    await platform('紧凑标题', queries.compactMapTitle);
    await setFull(false);
    await directory({
      f,
      page,
      selector,
      click,
      run,
      take,
      proof,
      wait,
      waitVisible,
      active,
      layout,
      dark: await f.evaluate(() => document.body.dataset.theme),
      saved: false
    });
    await platform('长文段落', queries.body);
    await cdp.detach();
    if (trace.length < 5 || trace.some(r => !r.fonts.some(f => f.glyphCount > 0)))
      throw Error('实际字形不足 ' + JSON.stringify(trace));
    fs.writeFileSync(
      path.join(out, '实际字体-' + layout + '.json'),
      JSON.stringify({ modules, trace, feedback }, null, 2)
    );
    return;
  }
  if (process.argv.includes('--history-control')) {
    await setFull(false);
    for (const dark of ['day', 'night']) {
      await theme(dark);
      await search('银座');
      await active('[data-map-search-row] [data-lj-map="search-choose"]');
      await wait();
      await selector('[data-map-query]').fill('');
      await waitVisible('[data-lj-map="history"]');
      await take('搜索历史', '普通', dark);
    }
    const ref = process.argv.includes('--panel-p2-control');
    const file = path.join(tmp, '历史-' + layout + '-' + (ref ? 'P2' : 'P3') + '.json');
    fs.writeFileSync(file, JSON.stringify({ modules, scenes: proof.scenes }));
    console.log(file);
    return;
  }
  for (const dark of ['day', 'night']) {
    await run('主题 ' + dark, () => theme(dark));
    for (const full of saved ? [false] : [false, true]) {
      const mode = full ? '全图' : '普通';
      await f.evaluate(async () => await LivingJapanView.ui.showPage('map'));
      await setFull(full);
      await run('地图搜索 ' + mode + dark, async () => {
        await search('银座');
        if (layout !== 'mobile' && !saved) {
          const n = selector('[data-map-search-row] [data-lj-map="search-choose"]');
          await n.hover();
          await wait();
        }
        await take('地图搜索', mode, dark, layout === 'portrait' && !full);
        const first = selector('[data-map-search-row] [data-lj-map="search-choose"]');
        await click(first);
        await wait();
        proof.actions.push({ scene: '点击搜索地点', mode, theme: dark, ...(await inputState()) });
        await take('已选地点', mode, dark);
      });
      await run('容器 ' + mode + dark, async () => {
        await search('银座');
        const child = selector('[data-map-search-row] [data-lj-map="search-children"]');
        await child.waitFor({ timeout: 12000 });
        await click(child);
        await waitVisible('.lj-related-page-list .lj-related-open');
        await wait();
        await take('容器', mode, dark, layout === 'desktop' && !full);
        const n = selector('.lj-related-open');
        const id = await n.getAttribute('data-related-id');
        await click(n);
        await wait();
        proof.actions.push({ scene: '打开下级', mode, theme: dark, target: id, ...(await inputState()) });
        const resume = selector(
          '[data-lj-map="resume-search"],[data-lj-map="close-related"],[data-related-action="back"]'
        );
        if (!full && (await resume.isVisible()) && (await clickable(resume))) {
          await click(resume);
          proof.actions.push({ scene: '从清单返回', mode, theme: dark });
        } else if (full) {
          await page.waitForTimeout(300);
          const again = selector('[data-lj-map="close-related"]');
          if ((await again.isVisible()) && (await clickable(again))) {
            await click(again);
            proof.actions.push({ scene: '合起全图目录', mode, theme: dark });
          }
        }
      });
      if (!saved)
        await extraMap({
          f,
          page,
          aim,
          setFull,
          full,
          layout,
          mode,
          dark,
          selector,
          click,
          run,
          take,
          proof,
          wait,
          waitVisible,
          active,
          inputState
        });
      store();
    }
    if (await f.evaluate(() => LivingJapanView.ui.state.page === 'map')) await setFull(false);
    await run('地区与正文 ' + dark, () =>
      directory({ f, page, selector, click, run, take, proof, wait, waitVisible, active, layout, dark, saved })
    );
    if (!saved)
      for (const [pageId, name] of [
        ['package', '素材目录'],
        ['diagnostic', '诊断']
      ])
        await run(name + dark, async () => {
          await f.evaluate(async p => await LivingJapanView.ui.showPage(p), pageId);
          await wait();
          await take(name, '独立页面', dark);
        });
    store();
  }
  if (!saved) {
    const baseline = path.join(tmp, '界面实测-' + layout + '-旧版.json');
    if (fs.existsSync(baseline))
      proof.originalControls = compare(JSON.parse(fs.readFileSync(baseline, 'utf8')), proof);
  }
  store();
  console.log(JSON.stringify({ layout, baseline: saved, scenes: proof.scenes.length, issues: proof.issues }));
}
function compare(before, after) {
  const list = [];
  for (const a of before.scenes) {
    const b = after.scenes.find(x => x.name === a.name && x.theme === a.theme && x.mode === a.mode);
    if (!b) continue;
    for (const key of ['mode', 'endpoint', 'button', 'chip', 'count', 'history', 'nav']) {
      const old = a.styles[key]?.examples[0],
        now = b.styles[key]?.examples[0];
      if (!old || !now) continue;
      const keys = ['fontFamily', 'color', 'backgroundColor'];
      list.push({
        scene: a.name,
        theme: a.theme,
        kind: key,
        before: keys.map(k => old.css[k]),
        after: keys.map(k => now.css[k]),
        same: keys.every(k => old.css[k] === now.css[k])
      });
    }
  }
  return list;
}
module.exports = { measure };
async function directory({
  f,
  page,
  selector,
  click,
  take,
  proof,
  wait,
  waitVisible,
  active,
  layout,
  dark,
  saved
}) {
  await f.evaluate(async () => await LivingJapanView.ui.showPage('region'));
  const search = selector('#loc10Search,#regionSearch');
  await search.waitFor({ state: 'visible', timeout: 8000 });
  if (await search.inputValue()) {
    await search.fill('');
    await wait();
  }
  const drawer = selector('#openRegionDrawer');
  if ((await drawer.isVisible()) && !(await selector('#closeRegionDrawer').isVisible())) await click(drawer);
  const branch = f
    .locator('[data-tree-enter]:visible')
    .filter({ hasText: /关东|首都圈/ })
    .first();
  await branch.waitFor({ timeout: 9000 });
  await click(branch);
  await wait();
  if (layout !== 'desktop' && !(await selector('#closeRegionDrawer').isVisible())) await click(drawer);
  await waitVisible(queries.tree);
  await take('地区树', '地区', dark, layout === 'desktop');
  const close = selector('#closeRegionDrawer');
  if (await close.isVisible()) await click(close);
  await waitVisible(queries.directory);
  await take('地区目录', '地区', dark);
  if (saved) return;
  await search.fill('东京站');
  const row = selector('[data-result]');
  await row.waitFor({ timeout: 15000 });
  await wait();
  await take('地区搜索', '地区', dark);
  const target = await f.locator('[data-result]:visible').evaluateAll(nodes => {
    const pick = nodes.find(n => n.querySelector('.lj-name')?.textContent.trim() === '东京站') || nodes[0];
    return pick.getAttribute('data-result');
  });
  await click(selector('[data-result="' + target + '"]'));
  const prose = selector('.lj-inline-prose-body');
  await prose.waitFor({ state: 'attached', timeout: 9500 });
  await prose.evaluate(n => n.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await wait();
  await take('长文', '地区', dark, layout === 'mobile');
  proof.actions.push({
    scene: '从地区结果打开正文',
    target,
    theme: dark,
    characters: (await prose.textContent()).trim().length
  });
}
async function extraMap({
  f,
  page,
  aim,
  layout,
  mode,
  dark,
  selector,
  click,
  run,
  take,
  proof,
  wait,
  waitVisible,
  inputState
}) {
  await run('实点同址图标 ' + mode + dark, async () => {
    const input = selector('[data-map-query]');
    await input.fill('');
    await wait();
    const exit = selector('[data-lj-map="close-related"],[data-lj-map="close-full-search"]');
    if ((await exit.isVisible()) && (await clickable(exit))) await click(exit);
    await take('搜索历史', mode, dark);
    let found;
    const locations = [
      [613.5365, 457.1977],
      [613.5365, 455.2],
      [613.5365, 459.2],
      [611.5, 457.2],
      [615.5, 457.2]
    ];
    for (const center of locations) {
      await aim({ center, scale: 72, mode: 'ultra' });
      found = await f.evaluate(() => {
        const canvas = [...document.querySelectorAll('.lj-map-surface canvas')].find(c => c.offsetWidth),
          r = canvas.getBoundingClientRect(),
          { w, h } = __inspectView();
        const rows = [...__panelPoints().groups, ...(__paintProbe.records.at(-1)?.targets || [])]
          .map(p => ({ ...p, ...__panelHit(p.x, p.y) }))
          .filter(p =>
            [-9, 0, 9].every(dx =>
              [-9, 0, 9].every(dy => document.elementFromPoint(r.x + p.x + dx, r.y + p.y + dy) === canvas)
            )
          )
          .sort((a, b) => Math.hypot(a.x - w * 0.5, a.y - h * 0.4) - Math.hypot(b.x - w * 0.5, b.y - h * 0.4));
        const target = rows.find(x => x.group > 1);
        return {
          target,
          w: r.width,
          h: r.height,
          groups: rows.filter(x => x.group > 1).length,
          facilities: rows.filter(x => x.kind === 'facility').length
        };
      });
      if (found.target) break;
    }
    if (mode === '无搜索停稳' || mode === '清空后停稳') await page.waitForTimeout(900);
    proof.actions.push({ scene: '同址命中候选', mode, theme: dark, ...found });
    if (!found.target) throw Error('可点重叠或设施候选 ' + JSON.stringify(found));
    await f.evaluate(() => {
      window.__panelEvent = null;
      const cv = document.querySelector('.lj-map-surface canvas');
      cv.addEventListener(
        'pointerdown',
        e => {
          const q = cv.getBoundingClientRect();
          window.__panelEvent = {
            point: [e.clientX - q.x, e.clientY - q.y],
            type: e.pointerType,
            hit: __panelHit(e.clientX - q.x, e.clientY - q.y)
          };
        },
        { once: true }
      );
    });
    const can = selector('.lj-map-surface canvas'),
      box = await can.boundingBox(),
      x = box.x + (found.target.x * box.width) / found.w,
      y = box.y + (found.target.y * box.height) / found.h;
    const work = process.argv.includes('--panel-work');
    const span = async action => {
      const data = await f.evaluate(async () => {
        const worker = __matrix.worker || parent.__matrix.worker;
        const id = crypto.randomUUID();
        const stats = await new Promise(ok => {
          const got = e => {
            if (e.data.id === id) {
              worker.removeEventListener('message', got);
              ok(e.data.result);
            }
          };
          worker.addEventListener('message', got);
          worker.postMessage({ id, method: 'stats', args: [] });
        });
        const since = window.__workAt || performance.now();
        const frames = __paintProbe.records
          .filter(x => x.startAt >= since)
          .map(x => ({ start: x.startAt - since, end: x.endAt - since, duration: x.ms }));
        window.__workAt = performance.now();
        return {
          now: window.__workAt,
          elapsed: window.__workAt - since,
          frames,
          queries: stats.viewportRequests,
          recalculations: stats.viewportRecalculations,
          open: !!document.querySelector('.lj-map-pick-list'),
          selected: __inspectView().selected
        };
      });
      proof.actions.push({ scene: '单次实绘/后台', stage: action, ...data });
      return data;
    };
    if (work) await span('首次触摸前');
    if (layout === 'mobile' || process.argv.includes('--touch-desktop')) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    if (work) {
      await page.waitForTimeout(360);
      const shot = await span('首触后等待360ms');
      if (!shot.open) return;
      const option = f.locator('.lj-map-pick-row .lj-map-pick-choice:visible').nth(1);
      const wanted = await option.evaluate(n => n.parentElement.dataset.id);
      await click(option);
      await page.waitForTimeout(850);
      const last = await span('实点第二行后观察850ms');
      if (last.selected !== wanted) throw Error('二次选择错误');
      return;
    }
    const observed = await f.evaluate(() => window.__panelEvent);
    proof.actions.push({ scene: '同址输入落点', mode, theme: dark, observed });
    const button = '.lj-map-pick-row .lj-map-pick-choice';
    await waitVisible(button);
    if (process.argv.includes('--touch-fixed')) {
      await page.waitForTimeout(360);
      await waitVisible(button);
      const untouched = await f.evaluate(() => ({
        menu: Boolean(document.querySelector('.lj-map-pick-list')),
        events: window.__sheetTrace.filter(e => e.action === 'close').length,
        chosen: LivingJapanView.ui.state.selected?.id || null
      }));
      proof.actions.push({ scene: '一次触摸后等360毫秒', mode, theme: dark, untouched });
      if (!untouched.menu || untouched.events) throw Error('点开后自行关闭 ' + JSON.stringify(untouched));
      if (mode === '无搜索停稳') {
        await click(selector('.lj-map-pick-close'));
        await f.waitForFunction(() => !document.querySelector('.lj-map-pick-list'));
        if (layout === 'mobile' || process.argv.includes('--touch-desktop')) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        await waitVisible(button);
        await page.waitForTimeout(360);
        await waitVisible(button);
        proof.actions.push({ scene: '真实关单后原位重新打开', mode, theme: dark });
      }
    }
    await take('同址抽屉', mode, dark);
    const row = process.argv.includes('--touch-fixed') ? f.locator(button + ':visible').nth(1) : selector(button);
    await row.waitFor({ timeout: 3500 });
    const target = await row.evaluate(n => n.closest('[data-id]').dataset.id);
    await click(row);
    await f.waitForFunction(
      id => LivingJapanView.ui.state.selected?.id === id || LivingJapanView.ui.state.selectedId === id,
      target,
      { timeout: 4800 }
    );
    proof.actions.push({
      scene: '同址列表实点后卡片',
      mode,
      theme: dark,
      group: found,
      target,
      ...(await inputState())
    });
    await take('地图卡片', mode, dark);
  });
}

async function clickable(locator) {
  return locator.evaluate(n => {
    const r = n.getBoundingClientRect(),
      p = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return n === p || n.contains(p);
  });
}
async function report(out) {
  const sharp = require(
    path.join(
      process.env.USERPROFILE,
      '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp'
    )
  );
  const crypto = require('node:crypto'),
    hash = x => crypto.createHash('sha256').update(x).digest('hex');
  const docs = ['desktop', 'portrait', 'mobile'].map(l =>
    JSON.parse(fs.readFileSync(path.join(out, '界面实测-' + l + '.json'), 'utf8'))
  );
  const pics = [
    ['01-容器下级与地区目录-昼夜原窗.png', ['desktop-容器-普通', 'desktop-地区树-地区']],
    ['02-竖版搜索与手机长文-昼夜原窗.png', ['portrait-地图搜索-普通', 'mobile-长文-地区']]
  ];
  const output = [];
  for (const [file, stems] of pics) {
    const windows = [];
    for (const [row, theme] of ['day', 'night'].entries()) {
      let left = 0;
      for (const stem of stems) {
        const data = fs.readFileSync(path.join(tmp, stem + '-' + theme + '.png'));
        const { width, height } = await sharp(data).metadata();
        windows.push({
          input: data,
          left,
          top: row * 850,
          width,
          height,
          source: stem + '-' + theme,
          sha: hash(data)
        });
        left += width;
      }
    }
    const w = windows.slice(0, 2).reduce((v, p) => v + p.width, 0);
    const dest = path.join(out, file);
    await sharp({ create: { width: w, height: 1700, channels: 3, background: '#e7e4dc' } })
      .composite(windows.map(({ input, left, top }) => ({ input, left, top })))
      .png()
      .toFile(dest);
    for (const p of windows) {
      const source = await sharp(p.input).removeAlpha().raw().toBuffer(),
        cut = await sharp(dest)
          .extract({ left: p.left, top: p.top, width: p.width, height: p.height })
          .removeAlpha()
          .raw()
          .toBuffer();
      if (!source.equals(cut)) throw Error('原窗像素差 ' + p.source);
    }
    output.push({ file, width: w, height: 1700, windows: windows.map(({ input, ...rest }) => rest) });
  }
  if(process.argv.includes('--captions-report')){
    const file=path.join(out,'实窗汇总.json'),summary=JSON.parse(fs.readFileSync(file,'utf8'));
    const perLayout={},evidence=[];
    for(const layout of ['desktop','portrait','mobile']){
      const pair=['before','after'].map(v=>JSON.parse(fs.readFileSync(path.join(tmp,'档名-'+layout+'-'+v+'.json'),'utf8')));
      if(pair[0].result.length!==20||pair[1].result.length!==20)throw Error('Incomplete controls '+layout);
      perLayout[layout]={before:pair[0].modules['ui/map.js'],after:pair[1].modules['ui/map.js'],buttons:pair[1].result.map((b,i)=>{
        const a=pair[0].result[i];
        const same=(state)=>JSON.stringify(a[state].style)===JSON.stringify(b[state].style);
        if(!same('active')||!same('inactive'))throw Error('实际按钮样式变动 '+JSON.stringify([layout,a,b]));
        const help={schem:'看电车线路和换乘',map:'挑街区、公园和场馆作为舞台',detail:'找有稿地点、收藏名店与特色去处',ultra:'逐街逐楼查看所有地点'};
        if(b.code!=='written'&&b.active.help!==help[b.code])throw Error('帮助文本变动 '+JSON.stringify(b));
        if(b.code==='written'&&a.active.help!==b.active.help)throw Error('有稿说明变动');
        return {...b,unchangedFontAndColor:true};
      })};
      for(const theme of ['day','night']){
        const d=JSON.parse(fs.readFileSync(path.join(tmp,'签收-'+layout+'-'+theme+'.json'),'utf8'));
        evidence.push({layout,theme,modules:d.modules,scenes:d.scenes.map(x=>({name:x.name,modes:x.modes}))});
      }
    }
    summary.previousImages ||= summary.images;summary.images=output;
    summary.modeNames={perLayout,evidence};fs.writeFileSync(file,JSON.stringify(summary,null,2));return;
  }
  const hist = ['P2', 'P3'].map(r =>
    JSON.parse(fs.readFileSync(path.join(tmp, '历史-desktop-' + r + '.json'), 'utf8'))
  );
  const history = compare(...hist).filter(r => r.kind === 'history');
  if (history.length !== 2 || history.some(x => !x.same)) throw Error('历史旧新差异 ' + JSON.stringify(history));
  const roles = {
    searchName: ['地图搜索店名', 'Serif', 400, 13.6],
    related: ['相关清单店名', 'Serif', 400, 14.2],
    pick: ['同址清单店名', 'Serif', 400, 14.2],
    tree: ['地区树地名', 'Serif', 400, 14],
    directory: ['地区目录名', 'Serif', 400, 14.2],
    directorySearch: ['地区搜索店名', 'Serif', 400, 13.6],
    searchDescription: ['搜索第二行', 'Sans', 400, 11.5],
    pickDescription: ['同址第二行', 'Sans', 400, 11.5],
    body: ['地点长正文', 'Sans', 400, null],
    material: ['素材目录名', 'Serif', 400, 14.2],
    diagnostic: ['诊断具名地点', 'Serif', 400, 13.6]
  };
  const result = [];
  for (const doc of docs) {
    for (const [key, [role, family, weight, size]] of Object.entries(roles)) {
      const used = doc.scenes.flatMap(s => (s.styles[key]?.examples || []).map(v => ({ s, v })));
      if (!used.length) continue;
      const names = [...new Set(used.map(x => x.v.css.fontFamily.split(',')[0]))];
      const bad = used.filter(
        ({ v }) =>
          !v.css.fontFamily.split(',')[0].includes(family) ||
          Number(v.css.fontWeight) !== weight ||
          (size !== null && parseFloat(v.css.fontSize) !== size)
      );
      result.push({
        layout: doc.layout,
        role,
        key,
        verifiedRows: used.length,
        sizes: [...new Set(used.map(x => x.v.css.fontSize))],
        families: names,
        weights: [...new Set(used.map(x => x.v.css.fontWeight))],
        incorrect: bad.map(({ s, v }) => [
          s.name,
          s.mode,
          s.theme,
          v.text,
          v.css.fontFamily,
          v.css.fontSize,
          v.css.fontWeight
        ]),
        ellipses: used.filter(({ v }) => v.ellipsized).length,
        rowHeights: [...new Set(used.map(x => x.v.rowHeight).filter(Boolean))],
        inkFits: used.every(x => x.v.textFitsHeight)
      });
    }
  }
  const signatures = [];
  for (const layout of ['desktop', 'portrait', 'mobile'])
    for (const theme of ['day', 'night']) {
      const gallery = JSON.parse(
        fs.readFileSync(path.join(tmp, '签收-' + layout + '-' + theme + '.json'), 'utf8')
      );
      const stages = Object.fromEntries(
        gallery.scenes.map(s => [
          s.name,
          Object.fromEntries(
            Object.entries(s.styles)
              .filter(([k]) => Object.hasOwn(roles, k) || k === 'directoryTitle')
              .map(([k, d]) => [
                k,
                {
                  rows: d.total,
                  first: d.examples[0].text,
                  css: d.examples[0].css,
                  exposed: d.examples.every(v => v.centerExposed)
                }
              ])
          )
        ])
      );
      signatures.push({ layout, theme, modules: gallery.modules,
        css: gallery.modules['ui/runtime.css'], stages, actions: gallery.actions });
    }
  const supplementNames = [
    '实际字体-desktop',
    '同级与下级-desktop',
    '同级与下级-portrait',
    '同级与下级-mobile',
    '手机全图实点-P2',
    '手机全图实点-P3',
    '手机全图实点-P3修后',
    '横版全图实点-P3修后',
    '电脑竖版全图实点-P3修后',
    '电脑触屏全图实点-P3修后',
    '单镜计时全图实点-P2',
    '单镜计时全图实点-P3修后',
    '母设施触摸-desktop',
    '母设施触摸-mobile'
  ];
  const supplementPath = path.join(out, '专项原始记录.json'),
    payload = fs.existsSync(supplementPath) ? JSON.parse(fs.readFileSync(supplementPath, 'utf8')) : {};
  for (const key of supplementNames) {
    const file = path.join(out, key + '.json');
    if (fs.existsSync(file)) payload[key] = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!payload[key]) throw Error('尚缺专项证据 ' + key);
  }
  const overlap = path.join(tmp, '底栏遮挡修前-desktop.json');
  if (fs.existsSync(overlap)) payload['底栏遮挡修前-desktop'] = JSON.parse(fs.readFileSync(overlap, 'utf8'));
  fs.writeFileSync(supplementPath, JSON.stringify(payload, null, 2));
  if (process.argv.includes('--pack')) {
    const sealed = JSON.parse(fs.readFileSync(supplementPath, 'utf8'));
    for (const key of supplementNames) {
      const file = path.join(out, key + '.json');
      if (
        fs.existsSync(file) &&
        JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8'))) === JSON.stringify(sealed[key])
      )
        fs.unlinkSync(file);
    }
  }
  fs.writeFileSync(
    path.join(out, '实窗汇总.json'),
    JSON.stringify({ images: output, history, roles: result, signatures }, null, 2)
  );
  if (result.some(r => r.incorrect.length || !r.inkFits)) throw Error('字型或文字槽验收不符');
  console.log(
    JSON.stringify(
      result
        .filter(x => x.incorrect.length || !x.inkFits)
        .map(x => ({ layout: x.layout, role: x.role, examples: x.incorrect.slice(0, 1), inkFits: x.inkFits }))
    )
  );
}
if (require.main === module && process.argv[2] === 'report')
  report(path.resolve(process.argv[3])).catch(e => {
    console.error(e);
    process.exitCode = 1;
  });
async function facility({ page, f, aim, setFull, layout, selector, search, click, wait, waitVisible }) {
  const result = { layout, actions: [], issues: [] },
    cdp = await page.context().newCDPSession(page);
  await setFull(true);
  await search('银座三越');
  const top = selector('[data-map-search-row][data-child-count] [data-lj-map="search-children"]');
  await top.waitFor({ timeout: 10000 });
  const id = await top.getAttribute('data-map-entity'),
    parent = await f.evaluate(id => __panelEntity(id), id);
  result.parent = parent;
  await selector('[data-map-query]').fill('');
  await wait();
  const close = selector('[data-lj-map="close-full-search"]');
  if ((await close.isVisible()) && (await clickable(close))) await click(close);
  const canvas = selector('.lj-map-surface canvas'),
    external = async p => {
      const box = await canvas.boundingBox(),
        size = await canvas.evaluate(n => [n.getBoundingClientRect().width, n.getBoundingClientRect().height]);
      return [box.x + (p[0] * box.width) / size[0], box.y + (p[1] * box.height) / size[1]];
    };
  const start = async scale => {
    for (const gap of [0.78, 0, 1.45, -0.75]) {
      await aim({ center: [parent.xy[0], parent.xy[1] + gap], scale, mode: 'ultra' });
      const data = await f.evaluate(async id => {
        const ctx = await __panelEntity(id),
          cv = document.querySelector('.lj-map-surface canvas'),
          r = cv.getBoundingClientRect(),
          found = (__paintProbe.records.at(-1).targets || []).filter(t => t.id === id);
        const points = [ctx.p, ...found.map(t => [t.x, t.y])];
        const p = points.find(
          ([x, y]) =>
            __panelHit(x, y).id === id &&
            [-6, 0, 6].every(dx =>
              [-6, 0, 6].every(dy => document.elementFromPoint(r.x + x + dx, r.y + y + dy) === cv)
            )
        );
        return { p, found, loc: ctx.p };
      }, id);
      if (data.p) return external(data.p);
    }
    return null;
  };
  try {
    const p = await start(155);
    if (!p) throw Error('母楼没有可点圆标或名称');
    await page.touchscreen.tap(...p);
    await f.waitForFunction(id => __panelFans().some(x => x.id === id), id, { timeout: 7000 });
    const more = await f.evaluate(id => __panelFans().find(x => x.id === id), id);
    result.fan = more;
    const raw = await external([more.x, more.y]);
    await page.touchscreen.tap(...raw);
    const list = selector('.lj-map-pick-list[data-kind="facility"]');
    await list.waitFor({ timeout: 6500 });
    await page.waitForTimeout(400);
    const items = selector('.lj-map-pick-items');
    await items.waitFor({ timeout: 6500 });
    const box = await items.boundingBox();
    if (!box) throw Error('设施清单未保持');
    const y = box.y + box.height * 0.75,
      x = box.x + box.width * 0.6;
    const before = await items.evaluate(n => ({
      scroll: n.scrollTop,
      height: n.scrollHeight,
      view: n.clientHeight
    }));
    await f.evaluate(() => {
      window.__facilitySwipe = [];
      for (const k of ['pointerdown', 'pointerup', 'pointercancel', 'click'])
        document.addEventListener(
          k,
          e =>
            window.__facilitySwipe.push([
              k,
              e.target.tagName,
              e.target.className,
              e.target.closest?.('[data-id]')?.dataset.id
            ]),
          { capture: true }
        );
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 11 }] });
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: y - (box.height * 0.52 * i) / 8, id: 11 }]
      });
      await page.waitForTimeout(24);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400);
    const after = await items.evaluate(n => ({
      scroll: n.scrollTop,
      height: n.scrollHeight,
      view: n.clientHeight
    }));
    result.actions.push({
      action: '滑动成员清单',
      before,
      after,
      events: await f.evaluate(() => __facilitySwipe)
    });
    const next = selector('.lj-map-pick-list [data-page-step="1"]');
    if ((await next.isVisible()) && (await next.isEnabled())) {
      const sample = () => items.locator('[data-id]').evaluateAll(n => n.map(x => x.dataset.id));
      const first = await sample();
      await page.waitForTimeout(400);
      const pagerState = () =>
        next.evaluate(n => {
          const r = n.getBoundingClientRect(),
            cx = r.x + r.width / 2,
            cy = r.y + r.height / 2,
            p = document.elementFromPoint(cx, cy);
          return {
            button: [r.x, r.y, r.width, r.height],
            window: [innerWidth, innerHeight],
            hit: p?.outerHTML.slice(0, 140),
            menu: n.parentElement.textContent,
            clip: n.closest('.lj-map-pick-list').getBoundingClientRect().toJSON()
          };
        });
      const before = await pagerState();
      result.actions.push({ action: '翻页之前的按键位置', before });
      try {
        await click(next);
      } catch (e) {
        result.actions.push({ action: '翻页没有投递', message: String(e.message).slice(-600) });
        throw e;
      }
      await page.waitForTimeout(600);
      const second = await sample();
      result.actions.push({
        action: '翻页后的清单状态',
        first: first[0],
        second: second[0],
        events: await f.evaluate(() => __facilitySwipe.slice(-5)),
        pager: await pagerState()
      });
      if (!second.length || first.join() === second.join()) throw Error('翻页未更换成员');
      result.actions.push({
        action: '真实翻到第二页',
        first: first[0],
        second: second[0],
        pageRows: second.length
      });
      const previous = selector('.lj-map-pick-list [data-page-step="-1"]');
      await click(previous);
      await page.waitForTimeout(160);
      const again = await sample();
      if (again[0] !== first[0]) throw Error('原页没有恢复');
      result.actions.push({ action: '上一页恢复首个成员', id: again[0] });
      await click(next);
      await page.waitForTimeout(200);
    }
    const row = items.locator('[data-id]').nth(1);
    const target = await row.getAttribute('data-id');
    await click(row.locator('.lj-map-pick-choice'));
    await f.waitForFunction(
      id => LivingJapanView.ui.state.selected?.id === id || LivingJapanView.ui.state.selectedId === id,
      target,
      { timeout: 5000 }
    );
    result.actions.push({ action: '滑动后实点第二行', target });
    if (layout === 'desktop') {
      const toggle = selector('#mapCompact7 [data-lj-map="collapse-card"]');
      const initial = await toggle.getAttribute('aria-expanded');
      if (!(await clickable(toggle))) throw Error('清单关闭后地点卡入口被遮挡');
      await click(toggle);
      await wait();
      const changed = await toggle.getAttribute('aria-expanded');
      await click(toggle);
      await wait();
      const final = await toggle.getAttribute('aria-expanded');
      result.actions.push({ action: '返回地点卡并恢复原折叠状态', initial, changed, final });
      if (initial === changed || initial !== final) throw Error('地点卡展开或收回失败');
    }
  } catch (e) {
    result.issues.push(String(e.message).slice(0, 260));
  }
  try {
    const old = selector('.lj-map-pick-close');
    if (await old.isVisible()) await click(old);
    await wait();
    const p = await start(155);
    if (!p) throw Error('母楼不可见');
    await page.touchscreen.tap(...p);
    await f.waitForFunction(id => __panelFans().some(x => x.id === id), id, { timeout: 7000 });
    const more = await f.evaluate(id => __panelFans().find(x => x.id === id), id),
      point = await external([more.x, more.y]);
    await f.evaluate(() => {
      window.__parentTap = [];
      for (const event of ['pointerdown', 'pointerup', 'click'])
        document.addEventListener(
          event,
          e =>
            window.__parentTap.push([
              e.type,
              performance.now(),
              e.target.className,
              e.pointerType,
              e.clientX,
              e.clientY
            ]),
          { capture: true }
        );
    });
    await page.touchscreen.tap(...point);
    await page.waitForTimeout(42);
    await page.touchscreen.tap(...point);
    await page.waitForTimeout(1050);
    const now = await f.evaluate(() => ({
      scale: __inspectView().view.scale,
      selected: __inspectView().selected,
      trace: __parentTap
    }));
    result.actions.push({ action: '有母体的扇面更多在原点再触', from: 155, ...now, expected: id });
    if (now.scale <= 155 || now.selected !== id) throw Error('再触母楼未正确放大');
  } catch (e) {
    result.issues.push(String(e.message).slice(0, 260));
  }
  await cdp.detach();
  return result;
}

async function controls({f,page,layout,theme,setFull,aim,click,before}){
  const actual=[],names=before?['1 动线档','2 舞台档','3 选材档','4 排摸档']:['电车档','舞台档','选材档','全览档'];
  const codes=['schem','map','detail','ultra'];
  async function metrics(button){
    return button.evaluate(el=>{
      const style=getComputedStyle(el),rect=el.getBoundingClientRect(),range=document.createRange();
      range.selectNodeContents(el);const t=range.getBoundingClientRect(),round=n=>Math.round(n*100)/100;
      return {name:el.textContent.trim(),help:el.title,pressed:el.getAttribute('aria-pressed'),expanded:el.closest('[data-map-level-control]')?.dataset.expanded,style:[style.fontFamily,style.fontSize,style.fontWeight,style.color,style.backgroundColor,style.borderColor],box:[round(rect.width),round(rect.height)],text:[round(t.width),round(t.height)],padding:[round(t.x-rect.x),round(rect.right-t.right)],fits:t.left>=rect.left-.5&&t.right<=rect.right+.5&&t.top>=rect.top-1&&t.bottom<=rect.bottom+1,visible:el===document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)||el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))};
    });
  }
  for(const palette of ['day','night']){
    await setFull(false);await theme(palette);
    for(const full of [false,true]){
      await setFull(full);await aim({center:[613.5365,457.1977],scale:2.5,mode:'detail'});
      for(const [i,code] of codes.entries()){
        const select='[data-map-mode="'+code+'"]';
        const button=f.locator(select+':visible').first();
        if(!await button.isVisible()){
          const expand=f.locator('[data-map-level-control] [data-map-mode][aria-pressed="true"]:visible').first();
          await click(expand);
        }
        const inactive=await metrics(button);
        await click(button);
        await f.waitForFunction(code=>__inspectView().view.mode===code&&[...document.querySelectorAll('[data-map-mode="'+code+'"]')].some(n=>n.offsetWidth&&n.getAttribute('aria-pressed')==='true'),code,{timeout:9000});
        if(layout!=='mobile')await page.mouse.move(0,0);await page.waitForTimeout(480);
        const active=await metrics(button);
        if(active.name!==names[i]||active.pressed!=='true'||!active.help||!active.visible||!active.fits)throw Error(JSON.stringify({layout,palette,full,code,active}));
        actual.push({palette,full,code,inactive,active});
      }
      const b=f.locator('[data-lj-map="reading-filter"]:visible').first();const idle=await metrics(b);
      await click(b);const on=await metrics(b);await click(b);const off=await metrics(b);
      if(idle.name!=='有稿'||on.pressed!=='true'||off.pressed!=='false'||!off.fits||!off.visible)throw Error(JSON.stringify({layout,palette,full,off}));
      actual.push({palette,full,code:'written',inactive:idle,active:on,restored:off});
    }
  }return actual;
}
