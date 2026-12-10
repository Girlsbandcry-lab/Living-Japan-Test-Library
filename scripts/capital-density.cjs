// Read-only hooks for audit-capital-paint.cjs; run capital-density-report.py to collect the full comparison.
const fs = require('fs'),
  path = require('path');
function instrument(s) {
  const add = (from, to) => {
    if (!s.includes(from)) throw Error('missing ' + from);
    s = s.replace(from, from + to);
  };
  add(
    'function paintCapitalScene(mapData, points, view, visible, controls) {',
    "const census=!visible.streetCheck && window.__densityMode ? (window.__density={points:[],labels:[],theme,mode,scale,center:[...center],width,height:viewportHeight}) : null; const addCensus=(kind,e,x,y,selected=false)=>{if(census && e?.id)census.points.push([kind,e.id,e.name||e.n||'',...world([x,y]),x,y,!!selected]);};",
  );
  add(
    'const mark={text:name,x:x-w/2,y:y+fontSize*.35,w,...options},rect=watermarkRect(mark);',
    'if(census)mark.censusArea=[area,x,y];',
  );
  add(
    'for (const label of areaWatermarks) {',
    "if(census && label.censusArea)addCensus('area',...label.censusArea);",
  );
  add(
    'const paintRing = ring => {',
    "if(census)addCensus('station',ring.entity,ring.x,ring.y,ring.selected);",
  );
  add(
    'drawCircleIcon(ctx,icon.entity,icon.x,icon.y,icon.radius,pal,color,typeIndex);',
    "if(census)addCensus('place',icon.entity,icon.x,icon.y,icon.selected);",
  );
  add(
    'ctx.arc(dot.x,dot.y,1.4,0,Math.PI*2);',
    "if(census)addCensus(station?'stationDot':'placeDot',dot.entity,dot.x,dot.y,dot.selected);",
  );
  add(
    'if (!showLabel(label)) return;',
    "if(census && label.entity){const e=label.entity,r=label.rect; if(isLivingArea(e))addCensus('area',e,...(screenPoint(e)||[(r.left+r.right)/2,(r.top+r.bottom)/2])); if(r)census.labels.push([e.id,label.text,(r.left+r.right)/2,(r.top+r.bottom)/2,r.left,r.top,r.right,r.bottom]);}",
  );
  s = s.replace(
    '    labelHits = [...baseLabels, ...ordinaryLabels, ...activeLabels]',
    "    if(census){census.controls=controlRects.map(r=>[r.left,r.top,r.right,r.bottom]);census.sources=[...new Set([...candidateAnchors.keys(),...points.map(p=>p.entity.id),...(visible.anchors||[]).map(e=>e.id),...stations.map(s=>s.entity.id)])];census.quota=quotaActive;census.catalogFeatures={};const censusIds=new Set([...(window.__inspectDensityIds||[]),...census.points.map(p=>p[1])]);for(const e of [...points.map(p=>p.entity),...(visible.anchors||[]),...stations.map(s=>s.entity),...candidateAnchors.values()]){if(!censusIds.has(e.id))continue;const pt=screenPoint(e);census.catalogFeatures[e.id]={stationHub:roleOf(e)==='station'&&capitalBroadHub(e),area:isLivingArea(e),landmark:isCapitalCompassLandmark(e),written:identityHas(prosePlaceIds,e),favorite:!!favoriteOf(e),candidate:candidateAnchors.has(e.id),owner:tenantBuildings[e.id]||null,sourceLayer:sourceLayers[e.id]||null,profile:quotaActive?quotaProfile(e):null,point:pt};}census.pitch=capitalQuotaPitch(scale);census.allocated=[...paintedLayers.keys()];census.core=[...stations.filter(s=>capitalBroadHub(s.entity)).map(s=>s.entity.id),...points.filter(p=>isCapitalCompassLandmark(p.entity)).map(p=>p.entity.id),...(visible.anchors||[]).filter(isCapitalCompassLandmark).map(e=>e.id)];}\n    labelHits = [...baseLabels, ...ordinaryLabels, ...activeLabels]",
  );
  const hide = 'function addNamedIcon(entity, x, y, options, icons, labels, marker) {';
  if (!s.includes(hide)) throw Error('cannot trace named attempts');
  s = s.replace(
    hide,
    "function addNamedIcon(entity,x,y,options,icons,labels,marker){const ok=performNamedIcon(entity,x,y,options,icons,labels,marker); if(census)(census.traces ||= []).push([entity.id, ok?'placed':'collision']);return ok;} function performNamedIcon(entity, x, y, options, icons, labels, marker) {",
  );
  const lbl = 'function addLabel(entity, text, x, y, options = {}, target = baseLabels) {';
  if (!s.includes(lbl)) throw Error('cannot trace names');
  s = s.replace(
    lbl,
    'function addLabel(entity,text,x,y,options={},target=baseLabels){const ok=performLabel(entity,text,x,y,options,target);if(census && entity?.id && (window.__inspectDensityIds||[]).includes(entity.id))(census.labelTraces||=[]).push([entity.id,!!ok]);return ok;} function performLabel(entity, text, x, y, options = {}, target = baseLabels) {',
  );
  return s;
}
function instrumentQuota(source) {
  const hook = (key, code) => {
    if (!source.includes(key)) throw Error('Missing quota check ' + key);
    source = source.replace(key, key + code);
  };
  hook(
    'const waiting = new Set();',
    ' const audit=globalThis.__densityMode && globalThis.__density; const observed=new Set(globalThis.__inspectDensityIds||[]); const mark=(id,step,details)=>{if(audit && observed.has(id))(audit.decisions ||= []).push({id,step,...details});};',
  );
  hook(
    'for (const row of offers) {',
    "mark(row.id,'offered',{layer,rank:row.rank,child: keyOf(row,pitch),parent:keyOf(row,2*pitch)});",
  );
  hook('if (misses.get(key) >= 3) {', "mark(row.id,'three-collisions',{layer});");
  hook(
    'if (!hasRoom(counts,key,layer,1) || !hasRoom(parentCounts,parent,layer,2)) {',
    "mark(row.id,'quota-full',{layer,childSlots:counts.get(key),parentSlots:parentCounts.get(parent),childLimit:quotas[layer],parentLimit:2*quotas[layer]});",
  );
  hook(
    'const result=place(row,layer);',
    "mark(row.id,result===true?'placed':result==='reserved'?'reserved':'collision',{layer});",
  );
  return source;
}

async function measure({ page, f, aim, setFull, modules, layout, errors }) {
  const directory = process.env.R27_DENSITY_WORK;
  fs.mkdirSync(directory, { recursive: true });
  const kind = process.argv.find((a) => a.startsWith('--density=')).split('=')[1],
    center = [613.5365, 457.1977],
    out = path.join(directory, 'round27-density-data-' + layout + '.json');
  const result = { layout, viewport: page.viewportSize(), modules, frames: [], actions: [] };
  const write = () => fs.writeFileSync(out, JSON.stringify(result));
  const outer = await page.locator('#living-japan-viewport').getAttribute('data-layout');
  if (outer !== layout) throw Error('bad layout ' + outer);
  async function shot() {
    return f.evaluate(() => {
      window.__densityMode = true;
      try {
        __paintAgain();
      } finally {
        window.__densityMode = false;
      }
      const a = window.__density;
      if (!a) throw Error('no capital scene');
      const can = document.querySelector('.lj-map-surface canvas'),
        r = can.getBoundingClientRect(),
        frame = window.frameElement?.getBoundingClientRect();
      const el = window.frameElement,
        sx = frame.width / el.offsetWidth,
        sy = frame.height / el.offsetHeight;
      let topBounds = [0, 0, parent.innerWidth, parent.innerHeight];
      for (let n = el.parentElement; n && n !== parent.document.body; n = n.parentElement) {
        const b = n.getBoundingClientRect(),
          p = parent.getComputedStyle(n);
        if (/hidden|clip|scroll|auto/.test(p.overflowX)) {
          topBounds[0] = Math.max(topBounds[0], b.left);
          topBounds[2] = Math.min(topBounds[2], b.right);
        }
        if (/hidden|clip|scroll|auto/.test(p.overflowY)) {
          topBounds[1] = Math.max(topBounds[1], b.top);
          topBounds[3] = Math.min(topBounds[3], b.bottom);
        }
      }
      let l = Math.max(0, -r.left, (topBounds[0] - frame.left) / sx - r.left),
        t = Math.max(0, -r.top, (topBounds[1] - frame.top) / sy - r.top),
        rr = Math.min(r.width, innerWidth - r.left, (topBounds[2] - frame.left) / sx - r.left),
        bb = Math.min(r.height, innerHeight - r.top, (topBounds[3] - frame.top) / sy - r.top);
      a.hostScale = [sx, sy];
      for (let n = can.parentElement; n && n !== document.body; n = n.parentElement) {
        const b = n.getBoundingClientRect(),
          style = getComputedStyle(n);
        if (/hidden|clip|scroll|auto/.test(style.overflowX)) {
          l = Math.max(l, b.left - r.left);
          rr = Math.min(rr, b.right - r.left);
        }
        if (/hidden|clip|scroll|auto/.test(style.overflowY)) {
          t = Math.max(t, b.top - r.top);
          bb = Math.min(bb, b.bottom - r.top);
        }
      }
      a.clip = [l, t, Math.min(a.width, rr), Math.min(a.height, bb)];
      a.frameRect = [r.x, r.y, r.width, r.height];
      return a;
    });
  }

  const mobile = layout === 'mobile',
    modeNames = ['schem', 'map', 'detail', 'ultra'];
  const press = async (btn) =>
    mobile ? await btn.tap({ timeout: 3500 }) : await btn.click({ timeout: 3500 });
  const pause = (ms) => page.waitForTimeout(ms);
  async function switchDisplay(want) {
    const isFull = () =>
      f.evaluate(
        () =>
          document.querySelector('#work7')?.classList.contains('side-off') ||
          !!document.querySelector('#device')?.classList.contains('fullmap'),
      );
    const before = await isFull();
    if (want === before) return false;
    const buttons =
      want || layout === 'desktop' ? '[data-lj-map="full"]:visible' : '[data-lj-map="normal"]:visible';
    const button = f.locator(buttons).first();
    try {
      await press(button);
      await pause(350);
      if ((await isFull()) !== want) throw Error('button state');
      return true;
    } catch (err) {
      console.log(
        'display controls',
        layout,
        want,
        await f
          .locator('[data-lj-map]:visible')
          .evaluateAll((ns) =>
            ns
              .filter((n) => /全图|地图/.test((n.title + ' ' + n.textContent).slice(0, 20)))
              .map((n) => [n.id, n.dataset.ljMap, n.title, n.textContent.trim().slice(0, 20)]),
          ),
      );
      throw err;
    }
  }
  async function pick(full, mode) {
    const initial = mode === 'detail' ? 'map' : 'detail';
    await aim({ mode: initial, scale: 4.5, center });
    let button = f.locator('[data-map-mode="' + mode + '"]:visible').first();
    if (!(await button.count())) {
      await press(f.locator('[data-map-mode="' + initial + '"]:visible').first());
      await pause(75);
    }
    await press(button);
    await f.waitForFunction((m) => __inspectView().view.mode === m && !__inspectView().busy, mode, {
      timeout: 8000,
    });
    await pause(130);
    const frame = await shot();
    const options = await f.evaluate(() => {
      const a = window.__density,
        canvas = document.querySelector('.lj-map-surface canvas'),
        r = canvas.getBoundingClientRect(),
        labels = new Map(a.labels.map((p) => [p[0], p]));
      const visible = (x, y) => document.elementFromPoint(r.left + x, r.top + y) === canvas;
      return a.points
        .filter((p) => p[0] === 'place' || p[0] === 'station')
        .map((p) => {
          const lab = labels.get(p[1]);
          for (const [x, y, part] of [
            [p[5], p[6], '图标'],
            ...(lab ? [[lab[2], lab[3], '名称']] : []),
          ]) {
            if (visible(x, y) && __r27Hit(x, y) === p[1])
              return {
                id: p[1],
                name: p[2],
                label: lab?.[1],
                kind: p[0],
                world: p.slice(3, 5),
                x,
                y,
                part,
              };
          }
          return null;
        })
        .filter(Boolean)
        .sort((a, b) => Number(b.kind === 'place') - Number(a.kind === 'place'));
    });
    if (!options.length) throw Error('no named pick ' + layout + ' ' + mode + ' ' + full);
    const selectedBefore = await f.evaluate(() => __inspectView().selected);
    const opt = options.find((x) => x.id !== selectedBefore) || options[0];
    const bounds = await f.locator('.lj-map-surface canvas:visible').first().boundingBox();
    if (mobile)
      await page.touchscreen.tap(
        bounds.x + opt.x * frame.hostScale[0],
        bounds.y + opt.y * frame.hostScale[1],
      );
    else
      await page.mouse.click(
        bounds.x + opt.x * frame.hostScale[0],
        bounds.y + opt.y * frame.hostScale[1],
      );
    await f
      .waitForFunction((id) => __inspectView().selected === id, opt.id, { timeout: 2200 })
      .catch(() => {});
    const status = () =>
      f.evaluate(() => {
        const a = __inspectView();
        const nodes = [...document.querySelectorAll('[data-map-title]')].filter(
          (n) => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden',
        );
        return {
          id: a.selected,
          center: a.view.center,
          scale: a.view.scale,
          titles: nodes.map((n) => n.textContent.trim()).filter(Boolean),
          visibleButtons: [...document.querySelectorAll('[data-lj-map="locate"]')]
            .filter((n) => !n.disabled && n.getClientRects().length)
            .map((n) => [n.id, n.title]),
        };
      });
    const feedback = await status();
    const rec = {
      full,
      mode,
      scale: 4.5,
      pressedMode: true,
      input: mobile ? 'touch' : 'mouse',
      target: opt,
      feedback,
    };
    const loc = f
      .locator('[data-lj-map="locate"]:not([data-map-entity]):not(:disabled):visible')
      .first();
    if (!(await loc.count()) && full) {
      const exp = f
        .locator(
          '[data-lj-map="collapse-card"][aria-expanded="false"]:visible, #dockToggle[aria-expanded="false"]:visible',
        )
        .first();
      if (await exp.count()) {
        await press(exp);
        await pause(100);
      }
    }
    if (await loc.count()) {
      try {
        await press(loc);
        await pause(350);
        await f.waitForFunction(() => !__inspectView().busy, null, { timeout: 9000 });
        rec.afterLocate = await status();
        const now = await shot();
        const marker = now.points.find((p) => p[1] === opt.id && p[7]);
        rec.highlight = marker ? { kind: marker[0], local: marker.slice(5, 7) } : null;
        const [x, y] = opt.world.map(
          (v, i) => (v - now.center[i]) * now.scale + [now.width, now.height][i] / 2,
        );
        rec.projected = {
          local: [x, y],
          visible:
            x >= now.clip[0] &&
            x <= now.clip[2] &&
            y >= now.clip[1] &&
            y <= now.clip[3] &&
            !now.controls.some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]),
        };
      } catch (e) {
        rec.locateError = String(e).slice(0, 280);
      }
    } else rec.locateError = '未显示只定位按钮';
    return rec;
  }
  if (kind === 'reason') {
    const rec = [];
    const list = JSON.parse(fs.readFileSync(path.join(directory, 'round27-density-observed.json')));
    for (const sample of list) {
      if (sample.large) {
        if (mobile) continue;
        await page.setViewportSize({ width: 2560, height: 1600 });
        await page.locator('#living-japan-resize').press('Home');
        await pause(480);
      }
      await setFull(sample.full);
      await aim({ mode: sample.mode, scale: sample.scale, center });
      await f.evaluate((ids) => (window.__inspectDensityIds = ids), sample.ids);
      const p = await shot();
      rec.push({
        ...sample,
        theme: p.theme,
        width: p.width,
        height: p.height,
        clip: p.clip,
        controls: p.controls,
        pitch: p.pitch,
        labelTraces: p.labelTraces || [],
        features: Object.fromEntries(sample.ids.map((id) => [id, p.catalogFeatures[id] || null])),
        decisions: p.decisions || [],
        painted: p.points.filter((q) => sample.ids.includes(q[1])),
        labels: p.labels.filter((q) => sample.ids.includes(q[0])),
        traces: (p.traces || []).filter((q) => sample.ids.includes(q[0])),
      });
    }
    fs.writeFileSync(
      path.join(directory, 'round27-density-reason-' + layout + '.json'),
      JSON.stringify(rec),
    );
    return;
  }
  if (kind === 'wide') {
    await page.setViewportSize({ width: 2560, height: 1600 });
    await page.locator('#living-japan-resize').press('Home');
    await pause(480);
    await setFull(true);
    const data = [];
    for (const scale of [4.5, 18, 72])
      for (const mode of ['map', 'detail', 'ultra']) {
        await aim({ mode, scale, center });
        const fr = await shot();
        fr.full = true;
        data.push(fr);
        console.log('wide', layout, scale, mode, fr.width, fr.height);
      }
    fs.writeFileSync(
      path.join(directory, 'round27-density-wide-' + layout + '.json'),
      JSON.stringify(data),
    );
    return;
  }
  if (kind === 'trace') {
    const data = [];
    for (const [full, scale, mode] of [
      [true, 1, 'ultra'],
      [false, 18, 'detail'],
      [true, 0.45, 'detail'],
    ]) {
      await setFull(full);
      await aim({ mode, scale, center });
      const f = await shot();
      f.full = full;
      data.push(f);
    }
    fs.writeFileSync(
      path.join(directory, 'round27-density-trace-' + layout + '.json'),
      JSON.stringify(data),
    );
    return;
  }
  if (kind === 'all') {
    for (const full of [false, true]) {
      await setFull(full);
      for (const scale of [0.45, 1, 4.5, 18, 72])
        for (const mode of modeNames) {
          await aim({ mode, scale, center });
          const fr = await shot();
          fr.full = full;
          delete fr.labels;
          result.frames.push(fr);
          if (mode === 'ultra') {
            write();
            console.log(layout, full, scale, 'captured', result.frames.length);
          }
        }
    }
  }
  if (kind === 'all') {
    result.actions = [];
    result.viewButtons = [];
    for (const want of [false, true]) {
      const changed = await switchDisplay(want);
      result.viewButtons.push({ want, changed });
      for (const mode of modeNames.slice(1)) {
        try {
          const rec = await pick(want, mode);
          result.actions.push(rec);
          console.log(
            'pick',
            layout,
            want,
            mode,
            rec.feedback.id,
            rec.target.id,
            rec.locateError ?? 'located',
          );
        } catch (e) {
          result.actions.push({ full: want, mode, error: String(e).slice(0, 500) });
          console.log('pick error', String(e));
        }
        write();
      }
    }
  }
  result.errors = errors;
  write();
}
module.exports = { instrument, measure, instrumentQuota };
