'use strict';
const assert = require('node:assert/strict');
module.exports = async function inspect(
  {
    page,
    f,
    frame,
    open,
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
    endpoint,
    checkpoint,
    limitWrites,
  },
  {layout, part, report, draft, hash}
) {
  const nav = (s) => '[data-lj-diag-' + s + ']',
    val = (key, id) => '[data-lj-diag-' + key + '="' + id + '"]';
  const text = async (s) => ((await loc(s).count()) ? await loc(s).innerText() : '');
  if (part === 'calendar') {
    const cal = () => press('[data-story-peek-toggle]');
    const ready = () =>
      f.waitForFunction(
        () => {
          const n = document.querySelector('.lj-calendar');
          return n && !n.inert;
        },
        null,
        {timeout: 18000}
      );
    const overview = async () => ({
      tiles: await text('.lj-peek-grid'),
      month: await text('.lj-cal-month strong'),
      forecast: await text('.lj-cal-list'),
      season: await text('.lj-cal-season>summary'),
      marked: await f.locator('[data-cal-day].has-event:visible').count(),
    });
    await check('聊天故事日期与日历、七天预告', async () => {
      await cal();
      await ready();
      const o = await overview();
      assert(o.tiles.includes('18'));
      return o;
    });
    await check('月末和跨年、选择日期与地点', async () => {
      const months = [];
      for (const step of [1, -1, -1, 1]) {
        await press('[data-cal-month="' + step + '"]');
        months.push(await text('.lj-cal-month strong'));
      }
      await press('[data-cal-day="17"]');
      await pause();
      const result = await overview();
      if (await loc('[data-cal-place-switch]').count()) {
        await press('[data-cal-place-switch]');
        result.swapped = await text('.lj-peek-grid');
        await press('[data-cal-place-switch]');
      }
      return {months, result};
    });
    await check('全部时段、跨午夜与天气', async () => {
      const r = [];
      for (const t of await f
        .locator('[data-cal-time]')
        .evaluateAll((ns) => ns.map((n) => n.dataset.calTime))) {
        await press('[data-cal-time="' + t + '"]');
        r.push([t, await loc('[data-cal-clock]').inputValue()]);
      }
      for (const t of ['00:00', '03:14', '23:59']) {
        await input('[data-cal-clock]', t);
        r.push([t, await loc('[data-cal-clock]').inputValue(), await text('[data-calendar-overnight]')]);
      }
      for (const w of await opts('[data-cal-weather]')) {
        await change('[data-cal-weather]', w);
        r.push([w, await text('.lj-peek-grid')]);
      }
      return r;
    });
    await check('当地节庆、四季与沙盘全文', async () => {
      await press('[data-cal-day="18"]');
      await press('[data-cal-time="18:00"]');
      await pause(350);
      const o = await overview();
      const sum = loc('.lj-cal-season>summary');
      if (await sum.count()) {
        await sum.click();
        o.seasonDetails = await text('.lj-cal-season');
      }
      if (layout === 'desktop') await scr('故事日期与节庆沙盘-横版.png');
      const article = loc('.lj-cal-output>summary');
      if (await article.count()) {
        await article.click();
        await f.waitForFunction(
          () => {
            const t = document.querySelector('.lj-cal-output pre')?.textContent;
            return t && !t.includes('正在提取');
          },
          {},
          {timeout: 12000}
        );
        const prompt = await text('.lj-cal-output pre');
        o.trial = {len: prompt.length, hash: hash(prompt)};
        await press('[data-story-peek-action="copy-trial"]');
        const copied = await f.evaluate(() => navigator.clipboard.readText());
        assert.equal(copied, prompt);
        o.trial.clipboardMatch = true;
      }
      await press('[data-story-peek-action="diagnostic"]');
      await pause(400);
      o.diagnostic = await text('[data-lj-diag-record][aria-pressed="true"]');
      await press(val('tab', 'prompt'));
      const s = await text('.is-prompt pre');
      assert(s.length && o.trial);
      o.diagText = {len: s.length, hash: hash(s)};
      assert.equal(o.diagText.hash, o.trial.hash);
      return o;
    });
    await check('退出沙盘与真实聊天时间恢复', async () => {
      await cal();
      await ready();
      if (!(await loc('[data-cal-return]').count())) await press('[data-cal-day="23"]');
      await press('[data-cal-return]');
      await ready();
      const o = await overview();
      await press('[data-story-peek-action="refresh"]');
      await ready();
      await press('[data-story-peek-action="close"]');
      assert(!(await loc('.lj-calendar').count()));
      return o;
    });
    await check('四季各取一日，核实当地预告和月份跟随', async () => {
      const rows = [];
      for (const steps of [3, 6, 9, 0]) {
        await cal();
        await ready();
        for (let i = 0; i < steps; i++) await press('[data-cal-month="1"]');
        await press('[data-cal-day="18"]');
        await ready();
        await pause(260);
        rows.push(await overview());
        await press('[data-story-peek-action="close"]');
      }
      assert.equal(new Set(rows.map((r) => r.month)).size, 4);
      return rows;
    });
  }
  if (part === 'diagnostic') {
    await check('发送到本地接收端并读取上一轮实际', async () => {
      await press('[title="关闭"],#closeButton');
      await page.locator('#send_but').click();
      await page.waitForFunction(
        () => LivingJapanBridge.session.runtime.getLastActualInjection()?.completedAt,
        null,
        {timeout: 25000}
      );
      await page.waitForTimeout(450);
      await page.locator('#send_textarea').fill(draft);
      await open();
      await frame();
      await press('[data-go="diagnostic"]');
      await press(val('record', 'actual'));
      await press(val('tab', 'prompt'));
      const actual = await f.evaluate(() =>
        LivingJapanView.ui.bridge.session.runtime.getLastActualInjection()
      );
      const shown = await f
        .locator('.check11-reading:visible pre,.lj-diag-reading:visible pre,.is-prompt:visible pre')
        .first()
        .textContent();
      assert(actual.prompt?.length);
      assert.equal(shown, actual.prompt);
      const outgoing = endpoint.find((prompt) => prompt.includes(shown));
      assert(outgoing);
      if (process.env.LJ_AUDIT_PROMPT_FILE) {
        const offset = outgoing.indexOf(shown);
        require('node:fs').writeFileSync(
          process.env.LJ_AUDIT_PROMPT_FILE,
          outgoing.slice(offset, offset + shown.length),
          'utf8'
        );
      }
      return {
        length: shown.length,
        hash: hash(shown),
        localReceiver: true,
        packages: actual.packageIds.length,
      };
    });
    await check('预览、当前记录、四种筛选、名称与原因', async () => {
      const r = await preview();
      await press(val('record', 'preview'));
      await press(val('tab', 'results'));
      const result = {len: r.length, filters: [], metrics: []};
      for (const s of ['injected', 'closed', 'empty', 'all']) {
        await press(val('filter', s));
        result.filters.push([
          s,
          await text(val('filter', s)),
          await f.locator('.check11-row-v4:visible,.lj-diag-row-v4:visible').count(),
        ]);
      }
      for (const s of await f
        .locator('[data-lj-diag-metric]:visible')
        .evaluateAll((ns) => ns.map((n) => n.dataset.ljDiagMetric))) {
        await press(val('metric', s));
        result.metrics.push([s, await text('[data-lj-diag-filter].on')]);
      }
      await press(val('filter', 'all'));
      const query = loc('[data-lj-diag-query]');
      for (const s of ['故事', '不存在的测试项8964']) {
        await query.fill(s);
        result[s] = await f.locator('.check11-row-v4:visible,.lj-diag-row-v4:visible').count();
      }
      assert.equal(result['不存在的测试项8964'], 0);
      await press('[data-lj-diag-clear]');
      result.examples = await f
        .locator('.check11-reason:visible,.lj-diag-row-v4 .reason:visible')
        .allTextContents()
        .then((a) => a.filter(Boolean).slice(0, 4));
      if (layout === 'portrait') await scr('诊断真实筛选与原因-电脑竖版.png');
      return result;
    });
    await check('全文、读取通道、原始 JSON 与复制', async () => {
      const r = {};
      for (const t of ['prompt', 'channels', 'raw', 'results']) {
        await press(val('tab', t));
        const box = f
          .locator('#check11Content:visible,#diagnosticScroll:visible,[data-page-root="diagnostic"]:visible')
          .first();
        r[t] = (await box.innerText()).slice(0, 140);
        if (t === 'raw' && (await loc(val('action', 'expand-raw')).count())) {
          await press(val('action', 'expand-raw'));
          r.rawExpanded = true;
          await press(val('action', 'collapse-raw'));
        }
      }
      await press(val('tab', 'prompt'));
      const shown = await f.locator('.is-prompt:visible pre').textContent();
      await press(val('action', 'copy-prompt'));
      const copied = await f.evaluate(() => navigator.clipboard.readText());
      assert.equal(copied, shown);
      await press(val('action', 'copy'));
      const json = JSON.parse(await f.evaluate(() => navigator.clipboard.readText()));
      r.copy = [json.kind, json.status, json.packageIds?.length];
      return r;
    });
    await check('关闭开关的原因直接跳回对应设置，顶栏重入重置筛选', async () => {
      await settings('common');
      const b = loc('[data-settings-common="layer:EX"]');
      if ((await b.getAttribute('aria-pressed')) === 'true') {
        await b.click();
        await pause();
      }
      await preview();
      await press(val('filter', 'closed'));
      const off = loc('[data-lj-diag-settings][data-diag-control="layer:EX"]');
      await off.click();
      const key = loc('[data-settings-common="layer:EX"]');
      assert.equal(await key.getAttribute('aria-pressed'), 'false');
      await key.click();
      await pause();
      await press('[data-go="diagnostic"]');
      return {
        available: true,
        filter: await text('[data-lj-diag-filter].on'),
        record: await text('[data-lj-diag-record][aria-pressed="true"]'),
      };
    });
  }
  if (part === 'chapters') {
    await check('设置内全部单章演示与页面讲解章节可选、显示正确并返回', async () => {
      await settings('backup');
      const groups = {workflow: [], page: []};
      for (const chapter of await opts('[data-workflow-chapter]')) {
        await loc('[data-workflow-chapter]').selectOption(chapter);
        await press('[data-settings-action="workflow-chapter"]');
        await page
          .locator('#living-japan-workflow-tour .lj-workflow-loading')
          .waitFor({state: 'hidden', timeout: 48000});
        const wf = page.frames().find((x) => x.url().includes('workflow-tour.html'));
        const head = await wf.locator('#workflowTitle').textContent();
        const position = await wf.locator('#workflowPosition').textContent();
        assert(head && position);
        groups.workflow.push({chapter, head, position});
        await wf.locator('#workflowExit').click();
        await page.locator('#living-japan-workflow-tour[open]').waitFor({state: 'hidden'});
      }
      for (const chapter of await opts('[data-page-guide-chapter]')) {
        await settings('backup');
        await loc('[data-page-guide-chapter]').selectOption(chapter);
        await press('[data-settings-action="guide-page"]');
        let guide;
        for (let i = 0; i < 40 && !guide; i++) {
          for (const fr of page.frames()) {
            if (await fr.locator('[data-guide="close"]:visible').count()) {
              guide = fr;
              break;
            }
          }
          if (!guide) await pause(50);
        }
        assert(guide);
        const dir = guide.locator('[data-guide-directory]:visible');
        const steps = await dir.locator('option').count();
        assert(steps > 0);
        const last = await dir.locator('option').last().getAttribute('value');
        await dir.selectOption(last);
        groups.page.push({chapter, steps, last});
        await guide.locator('[data-guide="close"]:visible').click();
      }
      return groups;
    });
  }
  if (part === 'tour-focus') {
    await check('同一次演示里实点正确地点，错误选择不能过关，无匹配搜索行仍定位正确', async () => {
      await settings('backup');
      await press('[data-settings-action="workflow-all"]');
      await page.locator('[data-workflow-role="user"]').click();
      await page
        .locator('#living-japan-workflow-tour .lj-workflow-loading')
        .waitFor({state: 'hidden', timeout: 48000});
      const wf = page.frames().find((x) => x.url().includes('workflow-tour.html'));
      await wf.locator('#workflowChapterSelect').selectOption('intro-map');
      await wf.waitForFunction(
        () =>
          window.workflowDemo?.progress.practice &&
          document.querySelector('#workflowNext')?.textContent !== '下一步',
        null,
        {timeout: 18000}
      );
      const demo = await (
        await wf.locator('#living-japan-shell iframe:not([hidden])').elementHandle()
      ).contentFrame();
      const query = demo.locator('[data-map-query]:visible').first();
      await query.fill('咖啡');
      const seek = (id) =>
        demo.locator('[data-lj-map="search-choose"][data-map-entity="' + id + '"]:visible').first();
      await seek('U0001').waitFor();
      await seek('U0002').waitFor();
      await wf.waitForFunction(() => window.workflowDemo.progress.completed);
      await wf.locator('#workflowNext').click();
      await wf.waitForFunction(
        () => window.workflowDemo.progress.practice && window.workflowDemo.progress.stepIndex === 1
      );
      const wrong = await wf.evaluate(async () => {
        const a = window.workflowDemo;
        await a.driver.perform({action: 'map.select', params: {entity: 'peer'}});
        const f = document.querySelector('#living-japan-shell iframe:not([hidden])').contentWindow;
        return {actual: f.LivingJapanView.ui.state.selectedId, done: a.progress.completed};
      });
      await pause(350);
      assert.equal(wrong.actual, 'U0002');
      assert.equal(await wf.evaluate(() => workflowDemo.progress.completed), false);
      if (layout === 'mobile') await seek('U0001').tap();
      else await seek('U0001').click();
      await wf.waitForFunction(() => workflowDemo.progress.completed, null, {timeout: 10000});
      const correct = await demo.evaluate(() => ({
        actual: LivingJapanView.ui.state.selectedId,
        row: [...document.querySelectorAll('.is-active-search-row[data-map-search-row]')]
          .filter((n) => n.offsetWidth)
          .map((n) => n.dataset.mapSearchRow),
        title: [...document.querySelectorAll('[data-map-title]')]
          .filter((n) => n.offsetWidth)
          .map((n) => n.textContent),
      }));
      assert.equal(correct.actual, 'U0001');
      assert(correct.row.includes(correct.actual) || correct.title.includes('木窗咖啡店'));
      assert(!(await seek('U0003').count()));
      const noRow = await wf.evaluate(async () => {
        const anchor = await window.workflowDemo.driver.perform({
          action: 'map.select',
          params: {entity: 'court'},
        });
        const f = document.querySelector('#living-japan-shell iframe:not([hidden])').contentWindow;
        return {
          actual: f.LivingJapanView.ui.state.selectedId,
          title: anchor?.textContent || f.LivingJapanView.ui.state.selected?.name,
        };
      });
      assert.equal(noRow.actual, 'U0003');
      await wf.locator('#workflowExit').click();
      return {
        wrong,
        correct,
        noRow,
        method:
          '正确咖啡店由真实鼠标或触摸选择。错误同类店与无结果行，使用同一份演示资料的正式演示操作构造前置状态。',
      };
    });
  }
  const singleChapter = part.startsWith('single-') ? part.slice(7) : null;
  if (part === 'tour' || part === 'tourtrace' || part === 'map-chapter' || singleChapter) {
    await check('完整演示逐次真实按键，从第一步到最后一章', async () => {
      const role = layout === 'mobile' ? 'user' : 'author';
      await settings('backup');
      if (part === 'map-chapter' || singleChapter) {
        await loc('[data-workflow-chapter]').selectOption(singleChapter || 'map');
        await press('[data-settings-action="workflow-chapter"]');
      } else {
        await press('[data-settings-action="workflow-all"]');
        await page.locator('[data-workflow-role="' + role + '"]:visible').click();
      }
      await page
        .locator('#living-japan-workflow-tour .lj-workflow-loading')
        .waitFor({state: 'hidden', timeout: 48000});
      const wf = page.frames().find((x) => x.url().includes('workflow-tour.html'));
      await page.evaluate(() => {
        top.__tourErrors = [];
        document
          .querySelector('#living-japan-workflow-tour iframe')
          .addEventListener('lj-workflow-error', (e) => top.__tourErrors.push(e.detail));
      });
      const selector = '#workflowNote button.primary:visible:enabled';
      const log = [];
      report.tour = {
        role: await wf.evaluate(() => window.workflowDemo.progress.role),
        chapter: singleChapter,
        log,
      };
      let failedAt = '',
        previous = false,
        replayed = false;
      report.tour.blocked = [];
      for (let i = 0; i < 320; i++) {
        const b = wf.locator(selector).first();
        try {
          await b.waitFor({timeout: singleChapter ? 15000 : 12000});
        } catch (error) {
          if (singleChapter) {
            report.tour.waiting = await wf.evaluate(() => {
              const f = document.querySelector('#living-japan-shell iframe:not([hidden])').contentDocument;
              return {
                position: document.querySelector('#workflowPosition').innerText,
                status: document.querySelector('#workflowStatus').textContent,
                progress: workflowDemo.progress,
                dialogs: [...f.querySelectorAll('dialog[open]')].map((n) => n.innerText.slice(0, 250)),
              };
            });
            checkpoint();
          }
          throw error;
        }
        const id = await b.getAttribute('id');
        const position = await wf.locator('#workflowPosition').innerText(),
          title = await wf.locator('#workflowTitle').innerText();
        const step = {position, title, id, action: await b.innerText()};
        if (
          log.slice(-4).length === 4 &&
          log.slice(-4).every((e) => e.position === step.position && e.action === step.action)
        ) {
          const live = await wf.evaluate(() => {
            const b = document.querySelector('#workflowNote button.primary:not([hidden])'),
              r = b.getBoundingClientRect();
            return {
              status: document.querySelector('#workflowStatus').textContent,
              events: window.__lastTourInputs,
              progress: window.workflowDemo?.progress,
              top: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.outerHTML?.slice(0, 180),
              r: r.toJSON(),
            };
          });
          log.push({...step, live});
          throw Error(
            '同一操作在未改变步骤时收到四次输入 ' +
              position +
              ' ' +
              step.action +
              ' ' +
              JSON.stringify(live).slice(0, 265)
          );
        }
        if (!i)
          await wf.evaluate(() => {
            window.__lastTourInputs = [];
            for (const t of ['click', 'pointerdown', 'pointerup'])
              window.addEventListener(
                t,
                (e) => {
                  window.__lastTourInputs.push([e.type, e.target?.id, e.detail, e.isTrusted]);
                  window.__lastTourInputs = window.__lastTourInputs.slice(-10);
                },
                true
              );
          });
        log.push(step);
        if (i % 10 === 0) checkpoint();
        if (id === 'workflowRetry') {
          step.reason = await page.evaluate(() => top.__tourErrors.at(-1));
          step.fixture = await wf.evaluate(() => {
            const f = document.querySelector('#living-japan-shell iframe:not([hidden])');
            const ui = f?.contentWindow?.LivingJapanView?.ui;
            const results = [...f.contentDocument.querySelectorAll('[data-lj-map="search-choose"]')].filter(
              (n) => n.offsetWidth
            );
            return {
              page: ui?.state.page,
              returnable: ui?.canReturnToPlace?.(),
              returnButtons: [
                ...f.contentDocument.querySelectorAll(
                  '[data-reader="return-place"],[data-material-action="return-place"]'
                ),
              ].map((n) => {
                const r = n.getBoundingClientRect(),
                  top = f.contentDocument.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                return {which: n.outerHTML.slice(0, 160), box: r.toJSON(), top: top?.outerHTML.slice(0, 120)};
              }),
              focused: ui?.state.selectedId,
              names: results.slice(0, 4).map((n) => [n.dataset.mapEntity, n.textContent.trim()]),
              current: ui?.state.selected?.name,
            };
          });
          if (failedAt === position) {
            report.tour.blocked.push(step);
            if (singleChapter) {
              await wf.locator('#workflowExit').click();
              break;
            }
            const select = wf.locator('#workflowChapterSelect');
            const picks = await select.locator('option').evaluateAll((ns) => ns.map((n) => n.value));
            const next = picks[picks.indexOf(await select.inputValue()) + 1];
            if (!next) {
              await wf.locator('#workflowExit').click();
              break;
            }
            await select.selectOption(next);
            continue;
          }
          failedAt = position;
        }
        if (singleChapter && ['conditions', 'packages', 'places'].includes(singleChapter)) {
          const demo = await (
            await wf.locator('#living-japan-shell iframe:not([hidden])').elementHandle()
          ).contentFrame();
          const state = await demo.evaluate(() => {
            const ui = LivingJapanView.ui,
              library = ui.engine.data.materialLibrary;
            const fixture = ui.bridge.store.read();
            return {
              page: ui.state.page,
              rainWords: library.categories['demo.rain']?.activationKeywords || [],
              rainBody: Object.values(fixture.livingJapanTextOverrides?.records || {}).find((r) =>
                r.body?.startsWith('下小雨时，')
              )?.body,
              rainConditions: library.fragments['@own/demo.rain/']?.conditions,
              quota: fixture.livingJapanSettings?.peerPlaceQuotas?.['in.dining.cafe-sweets.boutique-cafe'],
              returnable: ui.canReturnToPlace(),
              returnedSameDraft: Boolean(window.__r28Draft) && ui.state.placeEditor === window.__r28Draft,
              preview: document.querySelector('.lj-material-preview-body')?.innerText?.slice(0, 120),
            };
          });
          step.observed = state;
          if (
            singleChapter === 'packages' &&
            position.endsWith('· 6 / 7') &&
            state.returnable &&
            !report.tour.manualReturn
          ) {
            await demo.evaluate(() => {
              window.__r28Draft = LivingJapanView.ui.state.placeEditor;
            });
            step.id = 'data-context-return=back';
            step.action = '顶栏返回地点编辑';
            const back = demo.locator('[data-context-return="back"]:visible').first();
            if (layout === 'mobile') await back.tap();
            else await back.click();
            await wf.waitForFunction(() => workflowDemo.progress.completed, null, {timeout: 9000});
            report.tour.manualReturn = await demo.evaluate(() => ({
              sameDraft: LivingJapanView.ui.state.placeEditor === window.__r28Draft,
              page: LivingJapanView.ui.state.page,
              preview: document.querySelector('.lj-material-preview-body')?.innerText,
            }));
            assert(report.tour.manualReturn.sameDraft);
            await pause(150);
            continue;
          }
          if (
            singleChapter === 'places' &&
            position.endsWith('· 3 / 10') &&
            state.quota === 0 &&
            !report.tour.sameQuota
          ) {
            const input = demo
              .locator('[data-peer-place-quota="in.dining.cafe-sweets.boutique-cafe"]:visible')
              .first();
            await wf.evaluate(() =>
              workflowDemo.driver.perform({
                action: 'settings.set',
                params: {scope: 'quota', key: 'in.dining.cafe-sweets.boutique-cafe', value: 0},
              })
            );
            report.tour.sameQuota = {
              shown: await input.inputValue(),
              saved: await demo.evaluate(
                () =>
                  LivingJapanView.ui.bridge.store.read().livingJapanSettings.peerPlaceQuotas[
                    'in.dining.cafe-sweets.boutique-cafe'
                  ]
              ),
            };
            assert.equal(report.tour.sameQuota.saved, 0);
          }
        }
        if (!singleChapter && !previous && (await wf.locator('#workflowPrevious:visible:enabled').count())) {
          await wf.locator('#workflowPrevious').click();
          previous = true;
          continue;
        }
        if (!singleChapter && !replayed && (await wf.locator('#workflowReplay:visible:enabled').count())) {
          await wf.locator('#workflowReplay').click();
          replayed = true;
          continue;
        }
        if (singleChapter && layout === 'mobile') await b.tap();
        else await b.click();
        if (id === 'workflowFinish') {
          await page.locator('#living-japan-workflow-tour[open]').waitFor({state: 'hidden', timeout: 15000});
          if (report.tour.blocked.length)
            throw Error(
              '已实测其他章节；' +
                report.tour.blocked.map((r) => r.position + ' ' + r.title).join('，') +
                ' 重试未通过'
            );
          return {role: report.tour.role, steps: log.length, previous, replayed, closed: true};
        }
        await pause(160);
      }
      throw Error('演示未完成：' + JSON.stringify(report.tour.blocked.map((r) => r.reason)));
    });
  }
  if (part === 'quota-commit') {
    await check('真实设置里用回车提交名额，离开后重开检查0', async () => {
      await settings('favorites');
      const fold = loc('details[data-settings-card="quotas"]');
      if (!(await fold.evaluate((n) => n.open))) await press('details[data-settings-card="quotas"]>summary');
      await loc('[data-quota-card-search]').fill('咖啡');
      const id = 'in.dining.cafe-sweets.boutique-cafe',
        sel = '[data-peer-place-quota="' + id + '"]';
      await loc(sel).waitFor();
      const sample = () =>
        f.evaluate((id) => {
          const u = LivingJapanView.ui,
            v = u.bridge.store.read();
          return {
            page: u.state.page,
            shown: document.querySelector('[data-peer-place-quota="' + id + '"]')?.value,
            saved: v.livingJapanSettings.peerPlaceQuotas?.[id],
            rev: v.revision,
            dirty: !!document.querySelector('[data-settings-action="save-all"]')?.offsetWidth,
            dialog: document.querySelector('dialog[open]')?.innerText,
          };
        }, id);
      const rows = [];
      for (const v of ['2', '0', '0']) {
        await loc(sel).fill(v);
        await loc(sel).press('Enter');
        await pause(700);
        rows.push(await sample());
        if (rows.length === 1) {
          await press('[data-go="diagnostic"]');
          await pause(450);
          report.firstLeave = await sample();
          const stay = loc('dialog[open] [data-choice="cancel"]');
          if (await stay.count()) await stay.click();
          else if (report.firstLeave.dialog) {
            const dialog = loc('dialog[open]');
            await dialog.getByRole('button', {name: '留在设置'}).click();
          } else {
            await settings('favorites');
            await loc('[data-quota-card-search]').fill('咖啡');
          }
        }
      }
      await press('[data-go="diagnostic"]');
      await pause(450);
      const after = await sample();
      report.realQuota = {rows, after};
      assert(rows.every((row, index) => row.saved === [2, 0, 0][index] && !row.dirty));
      assert.equal(after.page, 'diagnostic');
      await settings('favorites');
      if (!(await fold.evaluate((n) => n.open))) await press('details[data-settings-card="quotas"]>summary');
      await loc('[data-quota-card-search]').fill('咖啡');
      assert.equal(await loc(sel).inputValue(), '0');
      return report.realQuota;
    });
  }
  if (part === 'quota-commit') {
    await check('分类名额提交期间继续编辑、保留其他类别与两类跨页草稿、拒绝一次及重试', async () => {
      const id = 'in.dining.cafe-sweets.boutique-cafe',
        sel = '[data-peer-place-quota="' + id + '"]',
        input = loc(sel);
      const stored = () =>
        f.evaluate(
          (id) => LivingJapanView.ui.bridge.store.read().livingJapanSettings.peerPlaceQuotas?.[id],
          id
        );
      await settings('reading');
      const boundary = loc('[data-settings-boundary="start"]');
      const oldBoundary = await boundary.inputValue();
      await boundary.fill('《保留阅读草稿》');
      await settings('favorites');
      const fav = loc('[data-favorite-index="0"][data-favorite-field="displayName"]');
      const oldFav = await fav.inputValue();
      await fav.fill('常用位置草稿');
      await loc('[data-quota-card-search]').fill('');
      let other = await f
        .locator('[data-peer-place-quota]:visible')
        .evaluateAll((ns, id) => ns.find((n) => n.dataset.peerPlaceQuota !== id)?.dataset.peerPlaceQuota, id);
      const otherBox = loc('[data-peer-place-quota="' + other + '"]');
      const otherBefore = await otherBox.inputValue(),
        otherDraft = otherBefore === '9' ? '8' : '9';
      await otherBox.fill(otherDraft);
      await loc('[data-quota-card-search]').fill('咖啡');
      limitWrites(450);
      await input.fill('3');
      await input.press('Enter');
      await input.fill('0');
      await pause(1250);
      const later = {saved: await stored(), shown: await input.inputValue()};
      (report.peerBoundary ||= {}).later = later;
      assert.equal(later.saved, 3);
      assert.equal(later.shown, '0');
      limitWrites(0);
      await f.waitForFunction(
        (id) =>
          !document.querySelector('[data-peer-place-quota="' + id + '"]')?.disabled &&
          document.querySelector('#lj-settings-status')?.textContent.includes('已保存'),
        id,
        {timeout: 10000}
      );
      await input.press('Enter');
      await pause(700);
      report.peerBoundary.confirm = {
        saved: await stored(),
        shown: await input.inputValue(),
        status: await f.locator('#lj-settings-status').textContent(),
      };
      assert.equal(await stored(), 0);
      limitWrites(0, 17);
      await input.fill('17');
      await input.press('Enter');
      await pause(850);
      const failure = {
        saved: await stored(),
        shown: await input.inputValue(),
        status: await f.locator('#lj-settings-status').textContent(),
      };
      report.peerBoundary.failure = failure;
      assert.equal(failure.saved, 0);
      assert.equal(failure.shown, '17');
      assert.match(failure.status, /失败|503/);
      await input.press('Enter');
      await pause(850);
      assert.equal(await stored(), 17);
      await loc('[data-quota-card-search]').fill('');
      const otherStill = await otherBox.inputValue(),
        favStill = await fav.inputValue();
      await settings('reading');
      const textStill = await boundary.inputValue();
      assert.equal(otherStill, otherDraft);
      assert.equal(favStill, '常用位置草稿');
      assert.equal(textStill, '《保留阅读草稿》');
      await press('[data-settings-action="discard-all"]');
      assert.equal(await boundary.inputValue(), oldBoundary);
      await settings('favorites');
      assert.equal(await fav.inputValue(), oldFav);
      assert.equal(await otherBox.inputValue(), otherBefore);
      return {
        later,
        failure,
        retriedSaved: 17,
        otherDraft: {other, otherStill},
        favStill,
        textStill,
        discardRestoredOtherDrafts: true,
      };
    });
  }
  if (part === 'guide-words') {
    await check('讲解页实开正式词条的关键词表，保存关键词再打开确认原条件和正文保留', async () => {
      await settings();
      await change('[data-settings-common="interfaceMode"]', 'author');
      await settings('backup');
      await loc('[data-page-guide-chapter]').selectOption('conditions');
      await press('[data-settings-action="guide-page"]');
      const guide = page.locator('[data-guide-directory]:visible');
      await guide.waitFor();
      await guide.selectOption({label: '独立有效词'});
      await press('[data-material-enter="layer:EX"]');
      const query = await f.evaluate(() => {
        const d = LivingJapanView.ui.engine.data,
          lib = d.materialLibrary;
        for (const p of d.packages) {
          const frag = lib.fragments[p.materialFragmentId],
            cat = lib.categories[frag?.categoryId];
          if (
            frag &&
            cat?.layer === 'EX' &&
            cat.name.length > 1 &&
            (p.hasBody || p.body || p.sharedBodyRef?.hasText)
          )
            return cat.name;
        }
        for (const frag of Object.values(lib.fragments)) {
          const cat = lib.categories[frag.categoryId];
          if (cat?.layer === 'EX' && cat.name.length > 1) return cat.name;
        }
        throw Error(
          '室外词条未载入 ' +
            JSON.stringify({
              packages: d.packages?.length,
              categories: Object.values(lib.categories)
                .slice(0, 5)
                .map((c) => [c.name, c.layer]),
              fragments: Object.keys(lib.fragments).length,
            })
        );
      });
      report.guideQuery = query;
      await loc('.lj-material-search input').fill(query);
      const readable =
        '.lj-material-row:has([data-prose-src]:not([data-prose-src="empty"])) [data-material-read]';
      await loc('[data-material-read]').waitFor();
      if (!(await loc(readable).count()))
        await press('.lj-material-row:has([data-material-read]) [data-material-enter]');
      await loc(readable).waitFor({timeout: 12000});
      const selected = await loc(readable).innerText();
      report.guideRow = selected;
      const row = loc(readable);
      await row.scrollIntoViewIfNeeded();
      const hit = await row.evaluate((node) => {
        const d = node.ownerDocument,
          win = d.defaultView,
          frame = win.frameElement,
          r = node.getBoundingClientRect(),
          box = frame.getBoundingClientRect();
        for (const ay of [0.5, 0.25, 0.75])
          for (const ax of [0.1, 0.3, 0.5, 0.7, 0.9]) {
            const x = r.x + ax * r.width,
              y = r.y + ay * r.height,
              px = box.x + (x * box.width) / frame.offsetWidth,
              py = box.y + (y * box.height) / frame.offsetHeight;
            if (
              node.contains(d.elementFromPoint(x, y)) &&
              frame.ownerDocument.elementFromPoint(px, py) === frame
            )
              return {x: px, y: py};
          }
        return null;
      });
      if (hit) await page.mouse.click(hit.x, hit.y);
      else await row.press('Enter');
      await loc('.lj-reader-overlay').waitFor({timeout: 16000});
      const summary = loc('[data-reader-info] > summary');
      const opener = page.locator('[data-guide="open"]:visible');
      if (!(await opener.count())) await summary.click();
      await opener.click();
      const dlg = loc('dialog[open].lj-condition-dialog');
      await dlg.waitFor();
      const key = loc('dialog[open] [name="activationKeywords"]');
      if (!(await key.count())) await press('dialog[open] .lj-condition-advanced > summary');
      const original = await key.inputValue(),
        word = '导览现场核验有效词';
      const preserved = async () =>
        f.evaluate(() => {
          const d = document.querySelector('dialog[open].lj-condition-dialog');
          return [...d.querySelectorAll('input[name],select[name],textarea[name]')]
            .filter((n) => n.name !== 'activationKeywords')
            .map((n) => [n.name, n.type === 'checkbox' ? n.checked : n.value]);
        });
      const before = await preserved(),
        body = await loc('.lj-reader-main .text-view:not(.is-empty-body)').innerText();
      await key.fill([original, word].filter(Boolean).join('\n'));
      await press('dialog[open] [data-choice="save"]');
      await dlg.waitFor({state: 'hidden'});
      await opener.click();
      await dlg.waitFor();
      if (!(await key.count())) await press('dialog[open] .lj-condition-advanced > summary');
      const after = await preserved(),
        saved = await key.inputValue(),
        bodyAfter = await loc('.lj-reader-main .text-view:not(.is-empty-body)').innerText();
      assert(saved.split('\n').includes(word));
      assert.deepEqual(after, before);
      assert.equal(bodyAfter, body);
      await press('dialog[open] [data-choice="cancel"]');
      await guide.selectOption({label: '按需要填写适用条件'});
      await opener.click();
      await dlg.waitFor();
      assert(await loc('dialog[open] [data-month-picker="months"]').count());
      await press('dialog[open] [data-choice="cancel"]');
      await page.locator('[data-guide="close"]:visible').click();
      return {
        selected,
        keyword: saved,
        realFields: before.length,
        allOtherFieldsUnchanged: true,
        bodyChars: body.length,
        bodyUnchanged: true,
        conditionsDialog: true,
      };
    });
  }
  if (part === 'guide') {
    const accessible = async (s) => {
      for (let i = 0; i < 35; i++) {
        for (const fr of page.frames()) {
          const node = fr.locator(s + ':visible').first();
          if (await node.count()) return {node, fr};
        }
        await pause(100);
      }
      throw Error('找不到可见导览控件 ' + s);
    };
    await check('页面讲解的章节入口、目录、前后翻、原理说明与关闭', async () => {
      await settings('backup');
      const ch = loc('[data-page-guide-chapter]'),
        chapters = await opts('[data-page-guide-chapter]');
      await ch.selectOption(chapters.at(-1));
      await press('[data-settings-action="guide-page"]');
      const {fr} = await accessible('[data-guide="next"]');
      const get = (s) => fr.locator(s + ':visible').first();
      const steps = await get('[data-guide-directory]')
        .locator('option')
        .evaluateAll((ns) => ns.map((x) => x.value));
      await get('[data-guide-mechanism]>summary').click();
      const first = await get('.lj-guide-copy').innerText();
      await get('[data-guide="next"]').click();
      await get('[data-guide="previous"]').click();
      await get('[data-guide-directory]').selectOption(steps.at(-1));
      if (layout === 'mobile') await scr('页面讲解与目录-手机触控.png');
      await get('[data-guide="close"]').click();
      return {chapters, stepCount: steps.length, first: first.slice(0, 150)};
    });
    await check('流程演示的用户、作者身份与开始、播放、退出', async () => {
      const runs = [];
      for (const role of ['user', 'author']) {
        await settings('backup');
        await press('[data-settings-action="workflow-all"]');
        const {node} = await accessible('[data-workflow-role="' + role + '"]');
        await node.click();
        await page.waitForTimeout(550);
        const wf = page.frames().find((x) => x.url().includes('workflow-tour.html'));
        assert(wf);
        await page
          .locator('#living-japan-workflow-tour .lj-workflow-loading')
          .waitFor({state: 'hidden', timeout: 48000});
        await wf.locator('#workflowTitle').waitFor({timeout: 15000});
        const before = await wf.locator('#workflowTitle').innerText();
        await wf.evaluate(() => {
          top.__guideTrace = [];
          const root = top.document.querySelector('#living-japan-workflow-tour iframe');
          root?.addEventListener('lj-workflow-exit', () => top.__guideTrace.push('host exit event'));
          for (const k of ['pointerdown', 'pointerup', 'click'])
            document.addEventListener(
              k,
              (e) => top.__guideTrace.push([k, e.target?.id, e.isTrusted, e.clientX, e.clientY]),
              true
            );
        });
        const play = wf.locator('#workflowPlay');
        await play.click();
        const on = await play.getAttribute('aria-pressed');
        await play.click();
        await wf.locator('#workflowExit').click();
        await pause(350);
        (report.workflowClicks ||= []).push({
          role,
          on,
          events: await page.evaluate(() => window.__guideTrace),
        });
        await page.locator('#living-japan-workflow-tour[open]').waitFor({state: 'hidden', timeout: 11000});
        await pause(250);
        runs.push({role, before, auto: on});
      }
      return runs;
    });
    await check('单章流程及全部页面讲解入口', async () => {
      await settings('backup');
      const q = loc('[data-workflow-chapter]'),
        chapters = await opts('[data-workflow-chapter]');
      await q.selectOption(chapters[1]);
      await press('[data-settings-action="workflow-chapter"]');
      await pause(500);
      const chooser = page.locator('[data-workflow-role="user"]:visible');
      if (await chooser.count()) await chooser.click();
      const wf = page.frames().find((x) => x.url().includes('workflow-tour.html'));
      assert(wf);
      await page
        .locator('#living-japan-workflow-tour .lj-workflow-loading')
        .waitFor({state: 'hidden', timeout: 48000});
      await wf.locator('#workflowExit').click();
      await settings('backup');
      await press('[data-settings-action="guide-all"]');
      const {node} = await accessible('[data-guide="close"]');
      await node.click();
      return {chapters};
    });
  }
};
