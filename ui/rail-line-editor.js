import { esc, ask } from './dom.js';
import { stopPair, stationFromPlace, roughRailSeconds } from '../src/rail-line-edits.js';
import { isPlaceNumber } from '../src/place-numbers.js';
import { isRailStation } from '../src/station-presentation.js';
import { interfaceMode } from './interface-mode.js';

export async function openRailLineEditor({ ui, service, afterSave }) {
  // Strictly hidden & blocked in User Mode (`simple`)
  if (interfaceMode(ui) === 'simple') return;
  if (document.querySelector('[data-rail-editor]')) return;

  const { railModel: model } = service,
    catalog = ui.bridge.catalog,
    store = ui.bridge.store;
  const source = store.read().railLineEdits || {};
  const dialog = document.createElement('dialog');
  dialog.className = 'lj-rail-editor';
  dialog.dataset.railEditor = '';
  dialog.setAttribute('aria-label', '电车线编辑');

  const stops = new Map(model.stations);
  const list = model.lines
    .map((l) => ({ id: l.lineId, label: l.label || l.nameJa }))
    .sort((a, b) => a.label.localeCompare(b.label, 'zh'));

  let record = null,
    selected = '',
    sections = [],
    originalSections = [],
    selectedSection = 0,
    changed = false,
    saving = false,
    searchTicket = 0,
    stopFilter = '',
    found = [];

  const status = (text) => {
    const node = dialog.querySelector('[role=status]');
    if (node) node.textContent = text || '';
  };
  const button = (action, text, opts = '') =>
    '<button type="button" data-rail-action="' + action + '" ' + opts + '>' + esc(text) + '</button>';
  const stopName = (id) => stops.get(id)?.label || id;
  const sectionName = (s) =>
    s.stops.length
      ? stopName(s.stops[0]) + ' → ' + stopName(s.stops.at(-1)) + (s.closed ? '（环线）' : '')
      : '新站段';
  const current = () => sections[selectedSection];

  function legEstimateMinutes(id, next, section) {
    if (!next) return 0;
    const custom = section.minutes?.[stopPair(id, next)];
    if (custom != null && custom !== '' && Number.isFinite(Number(custom))) return Number(custom);
    const existing = model.sourceEdge(selected, id, next);
    if (existing) return Number((existing.referenceTravelSeconds / 60).toFixed(1));
    return Number((roughRailSeconds(stops.get(id), stops.get(next)) / 60).toFixed(1));
  }

  function sectionTotalMinutes(section) {
    if (!section || section.stops.length < 2) return 0;
    let total = 0;
    for (let i = 0; i < section.stops.length; i++) {
      const next = section.stops[i + 1] || (section.closed && section.stops.length > 2 ? section.stops[0] : null);
      if (next) total += legEstimateMinutes(section.stops[i], next, section);
    }
    return Number(total.toFixed(1));
  }

  function edit(id) {
    selected = id;
    const previous = source[id],
      base = model.lines.find((l) => l.lineId === id);
    record = previous ? structuredClone(previous) : { id, name: base?.label || '', sections: [], stations: {} };
    sections = model.sectionsFor(id).map((s) => structuredClone(s));
    if (!sections.length) sections = [{ id: 'main', stops: [], closed: false, removedEdges: [], minutes: {} }];
    originalSections = structuredClone(sections);
    selectedSection = 0;
    stopFilter = '';
    found = [];
    changed = false;
    ++searchTicket;
    render();
    if (!base) dialog.querySelector('[data-rail-name]')?.focus();
  }

  function renderStopsOnly() {
    const section = current();
    const host = dialog.querySelector('[data-rail-stops-host]');
    const sumNode = dialog.querySelector('[data-rail-summary]');
    if (!section || !host) return;
    if (sumNode) {
      sumNode.textContent = `${section.stops.length} 站 · 全程约 ${sectionTotalMinutes(section)} 分${section.closed ? ' · 环线' : ''}`;
    }
    const q = stopFilter.trim().toLowerCase();
    const rows = section.stops
      .map((id, i) => ({ id, i, name: stopName(id) }))
      .filter(({ id, name }) => !q || name.toLowerCase().includes(q) || String(id).toLowerCase().includes(q));

    if (!rows.length) {
      host.innerHTML = `<p class="lj-rail-empty">${section.stops.length ? '没有匹配筛选词的沿途车站。' : '当前站段尚无车站，请在上方搜索添加。'}</p>`;
      return;
    }

    host.innerHTML = rows.map(({ id, i, name }) => {
      const next = section.stops[i + 1] || (section.closed && section.stops.length > 2 ? section.stops[0] : null);
      const minutes = next ? section.minutes?.[stopPair(id, next)] : null;
      const existing = next && model.sourceEdge(selected, id, next);
      const hint = next
        ? (existing
          ? Number((existing.referenceTravelSeconds / 60).toFixed(1)) + ''
          : '≈' + Number((roughRailSeconds(stops.get(id), stops.get(next)) / 60).toFixed(1)))
        : '';
      const timeCell = next
        ? `<label class="lj-rail-time-cell" title="至下一站「${esc(stopName(next))}」耗时（分钟）"><span class="lj-rail-next-arrow">↓${esc(stopName(next))}</span><input type="number" min="0.01" step="any" data-rail-minutes="${esc(stopPair(id, next))}" value="${esc(minutes ?? '')}" aria-label="至${esc(stopName(next))}的分钟数" placeholder="${esc(hint)}"><em>分</em></label>`
        : `<span class="lj-rail-terminus">终点站</span>`;
      const reorderDisabled = Boolean(q);
      return `<div class="lj-rail-stop lj-rail-stop-row">` +
        `<span class="lj-rail-idx">${i + 1}</span>` +
        `<b class="lj-rail-stop-name" title="${esc(name)}">${esc(name)}</b>` +
        `${timeCell}` +
        `<span class="lj-rail-actions">` +
        button('up', '↑', `data-index="${i}" title="${reorderDisabled ? '清空筛选后可调整站序' : '上移'}" aria-label="上移${esc(name)}" ${!i || reorderDisabled ? 'disabled' : ''}`) +
        button('down', '↓', `data-index="${i}" title="${reorderDisabled ? '清空筛选后可调整站序' : '下移'}" aria-label="下移${esc(name)}" ${i === section.stops.length - 1 || reorderDisabled ? 'disabled' : ''}`) +
        button('remove', '×', `data-clear-ready="true" data-index="${i}" title="从本段移出${esc(name)}" aria-label="移出${esc(name)}"`) +
        `</span></div>`;
    }).join('');
  }

  function render() {
    const section = current();
    const options = list
      .map((l) => `<option value="${esc(l.id)}"${l.id === selected ? ' selected' : ''}>${esc(l.label)}</option>`)
      .join('');
    const options2 = sections
      .map((s, i) => `<option value="${i}"${i === selectedSection ? ' selected' : ''}>${esc(sectionName(s))}</option>`)
      .join('');

    dialog.innerHTML =
      `<header><h2>电车线编辑</h2>${button('cancel', '关闭', 'aria-label="关闭线路窗口"')}</header>` +
      `<div class="lj-rail-body">` +
      `<div class="lj-rail-choose"><label><span>选择线路</span><select data-rail-line><option value="">选择已有线路…</option>${options}</select></label>${button('new', '＋新建线路')}</div>` +
      (!section
        ? '<p class="lj-rail-readonly-hint">选择上方已有电车线可增删站点、微调站间分钟数，或点击「＋新建线路」自建路线。</p>'
        : `<div class="lj-rail-meta-grid">` +
          `<label><span>线路名称</span><input data-rail-name value="${esc(record.name)}" placeholder="输入线路显示名称"></label>` +
          (sections.length > 1 ? `<label><span>运行站段</span><select data-rail-section>${options2}</select></label>` : '') +
          `</div>` +
          `<div class="lj-rail-add-box"><label><span>添加车站到末尾</span><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-rail-query type="search" placeholder="输入站名或 5 位地点编号搜索添加…"></label><div data-rail-results></div></div>` +
          `<div class="lj-rail-stops-bar">` +
          `<span class="lj-rail-summary-badge" data-rail-summary>${section.stops.length} 站 · 全程约 ${sectionTotalMinutes(section)} 分${section.closed ? ' · 环线' : ''}</span>` +
          (section.stops.length >= 6 ? `<input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" class="lj-rail-stop-filter" data-rail-filter value="${esc(stopFilter)}" placeholder="筛选本站段站名…" aria-label="筛选本站段车站">` : '') +
          `</div>` +
          `<div class="lj-rail-stops" data-rail-stops-host></div>`) +
      `</div>` +
      `<footer><span role="status"></span>${button('cancel', '取消')}${button('save', '保存线路', !record || saving ? 'disabled' : '')}</footer>`;

    if (section) renderStopsOnly();
  }

  async function discard(choose = ask) {
    if (!changed) return true;
    const answer = await choose({
      title: '放弃未保存的线路修改？',
      message: '已保存的线路保持原状。',
      choices: [
        { id: 'keep', label: '继续编辑', primary: true },
        { id: 'discard', label: '放弃修改' },
      ],
    });
    return answer?.id === 'discard' || answer?.choice === 'discard' || answer === 'discard';
  }

  async function close(choose = ask) {
    if (saving || !(await discard(choose))) return false;
    ++searchTicket;
    dialog.close();
    dialog.remove();
    delete ui.leaveRailLineEditor;
    return true;
  }

  async function search(query) {
    const ticket = ++searchTicket;
    const paint = (rows) => {
      if (ticket !== searchTicket || !dialog.open) return;
      found = rows;
      const box = dialog.querySelector('[data-rail-results]');
      if (!box) return;
      box.innerHTML = rows
        .map((s, i) => `<button type="button" data-rail-add="${i}"><span>${esc(s.label)}</span><small>${esc(s.placeId || s.stationId)}</small></button>`)
        .join('');
    };
    query = query.trim();
    if (!query) { paint([]); return; }
    const matches = [...stops.values()].filter((s) =>
      [s.label, s.nameJa, s.stationId, s.placeId, ...(s.aliases || [])].some((n) => String(n || '').includes(query)),
    );
    paint(matches.slice(0, 16));
    let results;
    try {
      if (isPlaceNumber(query.toUpperCase())) {
        const exact = await catalog.resolve(query.toUpperCase());
        results = exact ? [exact] : [];
      } else {
        const [stations, places] = await Promise.all([
          catalog.searchMapStations(query),
          catalog.search(query, { regionCode: '00', limit: 32, requestScope: 'rail-editor-stations' }),
        ]);
        const stationPlaces = places.filter((r) => isRailStation(r) || r.officialRail || r.railGroup || r.mapRole === 'station' || r.type === '铁路车站');
        results = [...new Map([...stations.map((row) => ({ ...row, mapRole: 'station' })), ...stationPlaces].map((row) => [row.id, row])).values()].slice(0, 24);
      }
    } catch { return; }
    if (ticket !== searchTicket) return;
    const rows = await Promise.all(
      results
        .filter((r) => isRailStation(r) || r.officialRail || r.railGroup || r.mapRole === 'station' || r.type === '铁路车站')
        .map(async (r) => {
          const full = (await catalog.resolve(r.id, { regionCode: r.regionCode })) || r;
          const target = full.mapStationId ? (await catalog.resolve(full.mapStationId)) || full : full;
          const stop = model.canonicalStop(stationFromPlace(target));
          if (!stop) return null;
          const known = stops.get(stop.stationId);
          return {
            ...known,
            ...stop,
            label: full.name || stop.label,
            placeId: full.id,
            aliases: [...new Set([...(known?.aliases || []), full.id])],
          };
        }),
    );
    if (ticket !== searchTicket) return;
    const dedup = new Map();
    for (const s of [...rows.filter(Boolean), ...matches]) if (!dedup.has(s.stationId)) dedup.set(s.stationId, s);
    paint([...dedup.values()].slice(0, 20));
  }

  async function save() {
    if (saving || !record) return;
    if (!changed && list.some((line) => line.id === selected)) { await close(); return; }
    if (!record.name.trim() || (!source[selected] && !list.some((l) => l.id === selected) && current().stops.length < 2)) {
      status('请填写线路名称并添加至少两站');
      return;
    }
    const invalid = dialog.querySelector('input:invalid,select:invalid');
    if (invalid) { invalid.reportValidity(); return; }
    const modified = sections.filter(
      (s, i) => JSON.stringify(s) !== JSON.stringify(originalSections[i]) || record.sections.some((old) => old.id === s.id),
    );
    const isNew = !list.some((l) => l.id === selected);
    record.sections = isNew ? sections : modified;
    if (!record.sections.length && !source[selected] && record.name === list.find((line) => line.id === selected)?.label) {
      changed = false;
      await close();
      return;
    }
    const needed = new Set(record.sections.flatMap((s) => s.stops));
    record.stations = Object.fromEntries([...needed].map((id) => [id, stops.get(id)]).filter(([, s]) => s));
    record.name = record.name.trim();
    saving = true;
    try {
      await store.update((d) => {
        d.railLineEdits ||= {};
        if (JSON.stringify(d.railLineEdits[selected]) !== JSON.stringify(source[selected]))
          throw new Error('此线路另有修改，请重新打开。');
        d.railLineEdits[selected] = structuredClone(record);
      });
      changed = false;
      dialog.close();
      dialog.remove();
      delete ui.leaveRailLineEditor;
      await afterSave();
      ui.notify('电车线已保存');
    } catch (e) {
      if (dialog.open) status(e.message);
      else ui.notify(e.message, 'error');
    } finally {
      saving = false;
    }
  }

  dialog.addEventListener('input', (e) => {
    if (e.target.hasAttribute('data-rail-name')) {
      record.name = e.target.value;
      changed = true;
    }
    if (e.target.hasAttribute('data-rail-filter')) {
      stopFilter = e.target.value;
      renderStopsOnly();
      return;
    }
    if (e.target.hasAttribute('data-rail-query'))
      search(e.target.value).catch((err) => {
        if (dialog.open) status(err.message);
      });
    if (e.target.hasAttribute('data-rail-minutes')) {
      const key = e.target.dataset.railMinutes;
      current().minutes ||= {};
      if (e.target.value) current().minutes[key] = Number(e.target.value);
      else delete current().minutes[key];
      changed = true;
      const sumNode = dialog.querySelector('[data-rail-summary]');
      const sec = current();
      if (sumNode && sec) sumNode.textContent = `${sec.stops.length} 站 · 全程约 ${sectionTotalMinutes(sec)} 分${sec.closed ? ' · 环线' : ''}`;
    }
  });

  dialog.addEventListener('change', async (e) => {
    if (e.target.hasAttribute('data-rail-line')) {
      const id = e.target.value;
      if (id && (await discard())) edit(id);
      else e.target.value = selected;
    }
    if (e.target.hasAttribute('data-rail-section')) {
      selectedSection = Number(e.target.value);
      stopFilter = '';
      ++searchTicket;
      render();
    }
  });

  dialog.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b || saving) return;
    if (b.dataset.railAction === 'cancel') {
      await close();
      return;
    }
    if (b.hasAttribute('data-rail-add')) {
      const s = found[Number(b.dataset.railAdd)];
      if (!s) return;
      if (current().stops.includes(s.stationId)) {
        status('这座车站已在当前站段');
        return;
      }
      stops.set(s.stationId, s);
      current().stops.push(s.stationId);
      stopFilter = '';
      changed = true;
      ++searchTicket;
      render();
      dialog.querySelector('[data-rail-query]')?.focus();
      return;
    }
    const action = b.dataset.railAction;
    if (action === 'new') {
      if (await discard()) edit('personal-line-' + crypto.randomUUID());
      return;
    }
    if (action === 'save') {
      await save();
      return;
    }
    const i = Number(b.dataset.index),
      ids = current().stops;
    if (action === 'remove') ids.splice(i, 1);
    else if (action === 'up' || action === 'down') {
      const j = i + (action === 'up' ? -1 : 1);
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    changed = true;
    ++searchTicket;
    renderStopsOnly();
  });

  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.isComposing) {
      if (e.target.hasAttribute?.('data-rail-query') && e.target.value) {
        e.preventDefault(); e.stopPropagation();
        e.target.value = ''; void search(''); return;
      }
      if (e.target.hasAttribute?.('data-rail-filter') && e.target.value) {
        e.preventDefault(); e.stopPropagation();
        e.target.value = ''; stopFilter = ''; renderStopsOnly(); return;
      }
    }
  });
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    void close();
  });

  ui.leaveRailLineEditor = close;
  render();
  document.body.append(dialog);
  dialog.showModal();
}
