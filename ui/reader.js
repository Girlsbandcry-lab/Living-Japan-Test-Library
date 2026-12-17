import { readPlaceState } from '../src/personal-place-aliases.js';
import { jumpLabel } from './jump-label.js';
import { $, $$, esc, confirmTextDraftExit, pulseCue } from './dom.js';
import { ancestorLinks } from './ancestor-links.js';
import { userPackageId } from '../src/baseline.js';
import { buildMaterialsModel, materialState, placeBodyState, fragmentBodyState } from './materials.js';
import { readingSliceName, readingData, readingPackageIds, spatialReadingSubject, environmentReadingSubject, bindingsByCategory } from '../src/reading-data.js';
import {playerAdultVisibility} from '../src/player-adult-visibility.js';
import {createAdultMaterialAccess} from '../src/material-adult-access.js';
import { isPlaceBodyPackage } from '../src/material-library.js';
import { isSelfCreatedMaterial } from '../src/material-numbers.js';
import { packageDisplayName, placeIdentityInfo, placeIntroduction } from '../src/place-metadata.js';
import { fragmentConditionText } from './material-editor.js';
import { canonicalPlaceContext, placeStorageId } from '../src/place-identities.js';
import {isHiddenPlace} from '../src/place-hidden.js';
import {placeEditPermissions} from '../src/place-edits.js';
import { completePlaceNames, usesSurfaceNames } from '../src/place-surface-names.js';
import { metroEntityTitle } from '../src/metro-names.js';
import { placeBodyTarget, primaryPlacePackage } from '../src/personal-place-data.js';
import {placeReaderSections} from './place-reader-sections.js';
import {toggleExclusiveProse} from '../src/place-exclusive-entries.js';
import { interfaceMode } from './interface-mode.js';


// Floating reader for the map and diagnostics.
export function createReader(ui) {
  let active = null, overlay = null, mode = 'read', compareReturn = 'read', base = '', buffer = '', busy = false, model, modelData;
  let openRequest = 0, parentHistory = [];
  const buffers = ui.state.readerBuffers ||= new Map(), positions = ui.state.readerPositions ||= new Map();
  const resolvedByData = new WeakMap();
  const engine = () => ui.bridge.session.engine;
  const lookup = () => readingData(engine().data);
  const packageById = id => lookup().packages.get(id);
  function resolvedFor(data) {
    if(!resolvedByData.has(data))resolvedByData.set(data,new Map());
    return resolvedByData.get(data);
  }
  const overrides = () => engine().normalizeTextOverrides(ui.bridge.store.read().livingJapanTextOverrides);
  const saved = v => v ? (v.workshopBody ? v.body : v.virtualPlacePrimary ? '' : overrides().records[v.slotKey]?.body ?? v.body ?? '') : '';

  let fragmentData, allowedFragment;
  function fillReadingFragment(item) {
    const variant=engine().editableVariantsForPackage(item.dataset.readingFragment)[0];
    item.querySelector('p').textContent=saved(variant);
  }
  function readablePackage(id,visibility) {
    if (visibility.showPlaces) return true;
    const data = engine().data, fragment = data.materialLibrary?.fragments?.[packageById(id)?.materialFragmentId];
    if (!fragment) return true;
    if (fragmentData !== data) {
      fragmentData = data;
      allowedFragment = createAdultMaterialAccess(data,{adultPlacesMode:'hidden'});
    }
    return visibility.acceptsPlace({typeId:fragment.categoryId}) && allowedFragment(fragment,data.materialLibrary.categories[fragment.categoryId]);
  }
  function packageIds(entity) {
    const visibility = playerAdultVisibility(ui);
    return readingPackageIds(engine().data,entity).filter(id=>readablePackage(id,visibility));
  }

  function variantsFor(entity) {
    return packageIds(entity).flatMap(id => {
      const data = engine().data, pkg = packageById(id);
      const fragment = entity.spatialCategoryId && data.materialLibrary.fragments[pkg.materialFragmentId];
      const title = entity.environmentTitles?.[id] || (fragment ? (fragment.ownBody ? '常设基底' : readingSliceName(data.materialLibrary,fragment,fragment.title)) : metroEntityTitle(entity, packageDisplayName(pkg, data)) || entity.name);
      return engine().editableVariantsForPackage(pkg).map(v => ({ ...v, title }));
    });
  }

  function proseStats(entity) {
    return ui.bridge.placeReadingIndex.stats(entity);
  }

  function boundPlacesForCategory(categoryId) {
    if (!categoryId) return [];
    const data = engine().data, library = data.materialLibrary;
    const bindings=bindingsByCategory(data).get(categoryId);
    if (!bindings?.size) return [];
    const storeData = readPlaceState(ui.bridge);
    const visibility=playerAdultVisibility(ui);
    const rows = [], resolved=resolvedFor(data), {placesById}=lookup();
    for (const [id,enabled] of bindings) {
      const canon = canonicalPlaceContext(id,data);
      const cached = resolved.get(id) || ui.bridge.catalog.get?.(id) || library.places?.[id] || storeData.personalPlaces?.[id] || storeData.placeEdits?.created?.[id] || canon || null;
      const basePlace = placesById.get(id);
      if (!visibility.acceptsPlace(cached || basePlace)) continue;
      const name = cached?.name || cached?.label || basePlace?.label || id;
      const type = cached?.displayType || cached?.type || basePlace?.kind || '';
      const admin = cached?.adminNodes?.at?.(-1)?.name || cached?.adminPath?.at?.(-1) || '';
      const regionCode = cached?.regionCode || basePlace?.regionCode || null;
      rows.push({
        id,
        name,
        meta: [type, admin && admin !== name ? admin : ''].filter(Boolean).join(' · '),
        enabled,
        regionCode,
        needsResolve: !cached?.name && !basePlace?.label,
      });
    }
    return rows.sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name, 'zh-CN'));
  }

  function isDirty() { return Boolean(active?.variant && buffer !== base); }
  const introDirty = () => Boolean(active?.introOpen && active.introDraft !== active.introBase);

  function rememberPosition() {
    if (!active || !overlay) return;
    const node = mode === 'edit' ? $('textarea', overlay) : $('article', overlay);
    if (node) positions.set((active.variant?.slotKey || active.entity.id) + ':' + mode, {
      top: node.scrollTop, start: node.selectionStart, end: node.selectionEnd, focused: document.activeElement === node,
      expanded: [...node.querySelectorAll('[data-reading-fragment][open]')].map(item=>item.dataset.readingFragment),
    });
  }

  function bindVariant(v) {
    active.variant = v;
    base = saved(v);
    buffer = v ? (buffers.get(v.slotKey) ?? base) : '';
  }

  async function save() {
    if (!active?.variant || busy) return false;
    rememberPosition();
    const target = active.variant, body = buffer;
    busy = true; render();
    try {
      if (target.workshopBody) {
        const result = await ui.bridge.session.runtime.savePlaceEdit(target.placeId,
          {writeTarget:target.writeTarget,bodies:{[target.slotKey]:body}});
        buffers.delete(target.slotKey);
        const variant = {...target,...result.bodyVariants[0]};
        active.variants = [variant];
        bindVariant(variant);
        await ui.refresh();
        ui.notify('作品草稿正文已保存');
        return true;
      }
      if (target.virtualPlacePrimary) {
        const snap = await ui.bridge.session.runtime.readPlaceEdit(active.entity.id);
        const v0 = snap.bodyVariants[0];
        if (!v0) throw new Error('无法为当前点位建立主正文槽位');
        await ui.bridge.session.runtime.savePlaceEdit(snap.id, { writeTarget:active.writeTarget,bodies: { [v0.slotKey]: body } });
        buffers.delete(target.slotKey);
        await ui.refresh();
        active.variants = variantsFor(active.entity);
        bindVariant(active.variants[0] || null);
        ui.notify('点位正文已保存');
        return true;
      }
      await ui.bridge.session.runtime.saveTextOverride(target.packageId, target.calendarSegmentId, body,{writeTarget:active.writeTarget});
      base = saved(target); buffer = base; buffers.delete(target.slotKey);
      ui.notify('正文已保存');
      await ui.refresh();
      return true;
    } catch (error) {
      ui.notify(error.message, 'error');
      return false;
    } finally {
      busy = false;
      render();
    }
  }

  async function saveInlineIntro() {
    if (!active?.entity || busy) return false;
    const input = overlay?.querySelector('[data-reader-intro-input]');
    if (!input) return false;
    const nextSummary = input.value.trim();
    busy = true; render();
    try {
      const storageId = placeStorageId(active.entity, engine().data) || active.entity.id;
      await ui.bridge.session.runtime.savePlaceEdit(storageId, { writeTarget:active.introTarget,fields: { summary: nextSummary } });
      active.introOpen = false;
      delete active.introDraft;
      await ui.refresh();
      ui.notify('一句话介绍已保存');
      return true;
    } catch (error) {
      ui.notify(error.message, 'error');
      return false;
    } finally {
      busy = false;
      render();
    }
  }

  async function leave(ask = ui.ask) {
    if (busy) { ui.notify('正在保存并读回，请稍候'); return false; }
    rememberPosition();
    if (!isDirty() && !introDirty()) return true;
    const owner = active, request = openRequest;
    const result = await confirmTextDraftExit(ui, 0, ask);
    if (request !== openRequest || active !== owner) return false;
    if (result === 'save') {
      if (introDirty() && !await saveInlineIntro()) return false;
      return !isDirty() || save();
    }
    if (result === 'discard') {
      if (active.variant) buffers.delete(active.variant.slotKey);
      active.introDraft = active.introBase; buffer = base;
      return true;
    }
    return false;
  }

  function suspend() { ++openRequest; rememberPosition(); parentHistory = []; overlay?.remove(); overlay = null; active = null; }
  async function close(ask = ui.ask) {
    const request = ++openRequest;
    if (!(await leave(ask)) || request !== openRequest) return false;
    parentHistory = [];
    suspend();
    return true;
  }
  async function navigateBackOrClose() {
    if (parentHistory.length) {
      const request = ++openRequest;
      if (!(await leave()) || request !== openRequest) return false;
      const prev = parentHistory.pop();
      return open(prev.entity, prev.packageId, false, { ...prev.view, preserveHistory: true });
    }
    return close();
  }

  async function newSlot(entity) {
    const result = await ui.ask({
      title: `新增正文空位 · ${entity.name}`,
      message: `为“${entity.name}”保存一份额外独立正文槽位。`,
      fields: [
        { id: 'title', label: '正文名称', value: `${entity.name} · 补充正文` },
        { id: 'layer', label: '所属资料通道', options: [{ value: 'EX', label: '街区与户外' }, { value: 'IN', label: '场馆与店铺' }] },
      ],
      choices: [{ id: 'cancel', label: '取消' }, { id: 'create', label: '建立空位', primary: true }],
    });
    if (result.id !== 'create') return null;
    const id = crypto.randomUUID();
    const definition = {
      id,
      entityId: placeStorageId(entity, engine().data),
      name: entity.name,
      title: result.values.title.trim() || entity.name,
      layer: result.values.layer,
      adminPath: entity.adminPath || [],
      adminNodes: entity.adminNodes || [],
      aliases: entity.aliases || [],
      ...(usesSurfaceNames(entity)
        ? { nameSurfaceVersion: 1, originalName: entity.originalName, searchAliases: entity.searchAliases, originalNeedsContext: entity.originalNeedsContext, surfaceNeedsContext: entity.surfaceNeedsContext, fullNames: completePlaceNames(entity) }
        : { fullNames: entity.fullNames?.length ? entity.fullNames : [entity.activationName || entity.name] }),
      type: entity.type,
      coordinates: entity.coordinates || null,
      regionCode: entity.regionCode || ui.state.regionCode,
    };
    await ui.bridge.store.update(data => { data.customSlots[id] = definition; return data; });
    await ui.bridge.refresh();
    return userPackageId(id);
  }

  async function open(entity, packageId = null, editing = false, view = null) {
    const simple = interfaceMode(ui) === 'simple';
    if (simple) {
      editing = false;
      const visibility = playerAdultVisibility(ui);
      if (!visibility.acceptsPlace(entity) || !readablePackage(packageId,visibility)) return false;
    }
    entity = environmentReadingSubject(engine().data, spatialReadingSubject(engine().data, entity, simple));
    if (entity.materialFragmentId) editing = false;
    if (entity.spatialCategoryId && !entity.packageIds.includes(packageId)) packageId = entity.packageIds[0];
    const request = ++openRequest;
    if (active?.entity.id === entity.id && (!packageId || packageId === active.variant?.packageId) && !view) {
      if (editing) return edit();
      render(); return true;
    }
    if (!(await leave()) || request !== openRequest) return false;
    if (!view?.preserveHistory) parentHistory = [];
    try {
      await ui.bridge.session.ensureBodies?.(packageId ? [packageId] : packageIds(entity));
      if (request !== openRequest) return false;
      await ui.bridge.session.ensureSummaries?.([entity]);
    } catch (error) {
      if (request !== openRequest) return false;
      throw error;
    }
    if (request !== openRequest) return false;
    const variants = variantsFor(entity), filtered = packageId ? variants.filter(v => v.packageId === packageId) : variants;
    // Note: infoOpen defaults to false (collapsed) on Map & Diagnostics unless explicitly requested in view!
    active = { entity, variants, pathIds: view?.pathIds || [], infoOpen: Boolean(view?.infoOpen), introOpen: false };
    if (view?.pointSwitch) {
      const primary = primaryPlacePackage(engine().data,entity.id,lookup());
      bindVariant(variants.find(v => v.packageId === primary?.id) || null);
    } else bindVariant(filtered.find(v => v.slotKey === view?.slotKey) || filtered[0] || variants[0] || null);
    mode = simple && view?.mode === 'edit' ? 'read' : (view?.mode || 'read');
    compareReturn = view?.compareReturn || 'read';
    mount();
    if (!simple && (editing || mode === 'edit')) return edit();
    render();
    return true;
  }

  function returnContext() {
    if (!active) return null;
    return ui.readerReturnContext(active.entity, active.variant?.packageId,
      { slotKey: active.variant?.slotKey, mode, compareReturn, infoOpen: active.infoOpen, pathIds: active.pathIds });
  }

  async function openPlaceTab(tab) {
    if (interfaceMode(ui) === 'simple') return false;
    const sourcePage = ui.state.page;
    const targetName = active.entity?.name || active.entity?.label || '';
    const readerReturn = returnContext();
    if (readerReturn.view.mode === 'edit') readerReturn.view.mode = 'read';
    const opened = await ui.placeEditor.open(active.entity, { tab, bodyKey: active.variant?.slotKey, readerReturn });
    if (opened && sourcePage !== 'region') {
      ui.pushContextReturn?.({
        sourcePage,
        activeOnPage: 'region',
        targetName,
        note: sourcePage === 'diagnostic' ? '保存或取消后可返回重跑预览' : '在地区页编辑点位资料',
        onReturn: async () => sourcePage === 'diagnostic' ? ui.returnToDiagnosticPreview?.() : ui.showPage(sourcePage),
      });
    }
    return opened;
  }

  async function edit() {
    if (interfaceMode(ui) === 'simple') return false;
    const data = engine().data;
    const fragment = data.materialLibrary?.fragments[packageById(active.variant?.packageId)?.materialFragmentId];
    if (fragment) return ui.locateMaterial(active.entity,active.variant.packageId,true);
    active.writeTarget = { type: 'personal' };
    if (!active.variant) {
      const entity = active.entity;
      if (!entity.materialFragmentId && (placeStorageId(entity, engine().data) || entity.id)) {
        const virtual = {
          slotKey: '__virtual_place__:' + entity.id,
          packageId: null,
          calendarSegmentId: null,
          title: entity.name || '点位正文',
          body: '',
          virtualPlacePrimary: true,
        };
        active.variants = [virtual];
        bindVariant(virtual);
      } else {
        const id = await newSlot(entity);
        if (!id) return false;
        active.variants = variantsFor(entity);
        bindVariant(active.variants.find(v => v.packageId === id));
      }
    }
    mode = 'edit';
    render();
    overlay?.querySelector('textarea')?.focus({ preventScroll: true });
    return true;
  }

  async function toggleBody() {
    const raw = readPlaceState(ui.bridge).livingJapanSettings || {};
    const settings = engine().normalizeSettings(raw), packageId = active.variant?.packageId;
    if (packageId) {
      settings.packages[packageId] = settings.packages[packageId] === false;
      await ui.bridge.session.runtime.saveSettings(settings,[{kind:'package',id:packageId}]);
    } else {
      const id = placeStorageId(active.entity);
      if (!id || !Object.hasOwn(raw.placeSwitches || {},id)) return;
      settings.placeSwitches[id] = raw.placeSwitches[id] === false;
      await ui.bridge.session.runtime.saveSettings(settings,[{kind:'place',id}]);
    }
    await ui.refresh(); render();
  }

  async function restoreBodySwitch() {
    if (!active?.variant?.packageId) return;
    const item = packageById(active.variant.packageId);
    await ui.bridge.session.runtime.restoreSetting(['packages', active.variant.packageId]);
    await ui.refresh(); render();
    ui.notify(item?.userSlotId ? '正文开关已恢复默认' : '正文开关已恢复作者默认');
  }

  function parentLink(node, ids) {
    return `<button type="button" class="lj-reader-parent" data-reader="parent" data-parent-id="${esc(node.id)}" data-parent-path="${esc(JSON.stringify(ids))}">${esc(node.label || node.name || node.nameJa)}</button>`;
  }

  async function loadSpatialParents(owner) {
    const slot = overlay?.querySelector('[data-reader-spatial]');
    if (!slot || !owner) return;
    try {
      owner.trails ||= ui.bridge.catalog.ancestorPaths(owner.entity.id, { pathIds: owner.pathIds });
      const trails = await owner.trails;
      if (active !== owner || !slot.isConnected) return;
      const administrative = new Set((owner.entity.adminNodes || []).map(n => n.id));
      const links = ancestorLinks(trails, (node, ids) => node.isAdministrative || administrative.has(node.id) ? '' : parentLink(node, ids));
      const dd = slot.querySelector('[data-reader-spatial-links]');
      if (dd) dd.innerHTML = links || '';
      else slot.innerHTML = links ? '空间上级：' + links : '';
      slot.hidden = !links;
    } catch (error) {
      if (active !== owner) return;
      owner.trails = null;
      ui.notify(error.message || String(error), 'error');
    }
  }

  async function revealPlaceChildren(owner) {
    const shortcut = overlay?.querySelector('[data-reader="children"]');
    if (!shortcut) return;
    const catalog = ui.bridge.catalog;
    try {
      owner.directoryNode ||= catalog.browseNode(catalog.browseEntryId(owner.entity));
      const node = await owner.directoryNode;
      if (active === owner && shortcut.isConnected && node?.hasChildren) shortcut.hidden = false;
    } catch (error) { if (active === owner) ui.notify(error.message, 'error'); }
  }

  function mount() {
    if (!$('#ljReaderStyle')) {
      const link = document.createElement('link');
      link.id = 'ljReaderStyle'; link.rel = 'stylesheet'; link.href = new URL('./reader.css', import.meta.url).href;
      document.head.append(link);
    }
    overlay?.remove();
    overlay = document.createElement('section');
    overlay.className = 'lj-reader-overlay';
    overlay.setAttribute('aria-label', '正文阅读与编辑');
    const desktopRoot = $$('.work7').find(n => !n.closest('[hidden]'));
    (ui.layout === 'desktop' ? desktopRoot || document.body : $('#device') || document.body).append(overlay);

    overlay.addEventListener('click', async event => {
      if (toggleExclusiveProse(ui,event)) return;
      const openInfo = $('[data-reader-info][open]', overlay);
      if (openInfo && !event.target.closest('[data-reader-info]')) {
        openInfo.open = false;
        if (active) { active.infoOpen = false; openInfo.querySelector('.lj-reader-identity')?.replaceChildren(); }
      }
      const target = event.target.closest('[data-reader]');
      if (!target || busy) return;
      const action = target.dataset.reader;
      rememberPosition();
      try {
        if (action.startsWith('exclusive-') || action==='place-bindings') {
          if (interfaceMode(ui)==='simple') return;
          const owner=active, runtime=ui.bridge.session.runtime, entity=owner.entity;
          if(action==='place-bindings'){
            await openPlaceTab('bindings');
            return;
          }
          const refresh = async () => {
            await ui.refreshExclusivePlace(entity);
            if(active===owner)render();
          };
          if(action==='exclusive-up' || action==='exclusive-down'){
            const id = placeStorageId(entity,engine().data) || entity.id;
            await runtime.movePlaceExclusiveEntry(id,target.dataset.entryId,action==='exclusive-up' ? -1 : 1);
          } else if(action==='exclusive-toggle'){
            const id = placeStorageId(entity,engine().data) || entity.id;
            if (runtime.togglePlaceExclusive) await runtime.togglePlaceExclusive(id,target.dataset.entryId);
            else await runtime.savePlaceExclusiveEntries(id,proseStats(entity).entries.map(e=>e.id===target.dataset.entryId?{...e,enabled:e.enabled===false}:e));
          } else {
            const id = placeStorageId(entity,engine().data) || entity.id;
            const updated=await runtime.openPlaceExclusiveEditor({...entity,id},action==='exclusive-edit'?target.dataset.entryId:null,
              target.ownerDocument,{ask:ui.ask,onAfterSave:refresh,writeTarget:{type:'personal'},duplicateFromId:action==='exclusive-duplicate'?target.dataset.entryId:null});
            if(!updated)return;
          }
          await refresh();
          return;
        }
        if (action === 'parent') {
          const owner = active, request = ++openRequest;
          const parent = await ui.bridge.catalog.resolve(target.dataset.parentId, { regionCode: owner.entity.regionCode });
          if (request !== openRequest || active !== owner) return;
          if (!parent) { ui.notify('找不到该上级点位'); return; }
          parentHistory = [...parentHistory.slice(-5), {
            entity: owner.entity,
            packageId: owner.variant?.packageId || null,
            view: { slotKey: owner.variant?.slotKey, mode, compareReturn, infoOpen: false, pathIds: owner.pathIds },
          }];
          await open(parent, null, false, { infoOpen: false, pathIds: JSON.parse(target.dataset.parentPath), preserveHistory: true });
        }
        if (action === 'close') await navigateBackOrClose();
        if (action === 'return-place') await ui.returnToPlace();
        if (action === 'place-data') await openPlaceTab('data');
        if (action === 'place-materials') await openPlaceTab('bindings');
        if (action === 'toggle-intro' || action === 'introduction') {
          active.introOpen = !active.introOpen;
          if (active.introOpen) {
            active.introTarget = { type: 'personal' };
            active.introBase = placeIntroduction(active.entity, engine().data) || '';
            active.introDraft = active.introBase; active.personalShadowed = false;
          }
          $('[data-reader-info]', overlay)?.removeAttribute('open');
          active.infoOpen = false;
          render();
          if (active.introOpen) overlay.querySelector('[data-reader-intro-input]')?.focus();
        }
        if (action === 'save-intro') await saveInlineIntro();
        if (['read', 'original'].includes(action)) { mode = action; render(); }
        if (action === 'compare') { if (mode === 'original') mode = compareReturn; else { compareReturn = mode; mode = 'original'; } render(); }
        if (action === 'info-close') { const inf = $('[data-reader-info]', overlay); if (inf) inf.open = false; }
        if (action === 'edit') await edit();
        if (action === 'save') await save();
        if (action === 'place-visibility') {
          const owner=active;
          target.disabled=true;
          try {
            await ui.setPlaceHidden(owner.entity,target.getAttribute('aria-checked')==='true');
            if (active===owner) render();
          } finally {target.disabled=false;}
        }
        if (action === 'toggle') await toggleBody();
        if (action === 'restore-switch') await restoreBodySwitch();
        if (action === 'material' && active.variant?.packageId) await ui.locateMaterial(active.entity, active.variant.packageId, mode === 'edit');
        if (action === 'region') await ui.locateRegion(active.entity);
        if (action === 'children') await ui.locateRegion(active.entity, { children: true, pathIds: active.pathIds.length ? active.pathIds : undefined });
        if (action === 'new') {
          if (!(await leave())) return;
          const entity = active.entity, id = await newSlot(entity);
          if (id) await open(entity, id, true);
        }
        if (action === 'restore' && (active.variant?.packageId || active.variant?.workshopBody)) {
          const confirmed = await ui.ask({
            title: '恢复当前正文的内置原文',
            message: '只移除当前这份修改稿，恢复为内置原文；其他正文与空位保持不变。',
            choices: [{ id: 'cancel', label: '取消' }, { id: 'restore', label: '恢复原文', primary: true }],
          });
          if (confirmed === 'restore') {
            const variant = active.variant;
            if (variant.workshopBody) {
              const result = await ui.bridge.session.runtime.savePlaceEdit(variant.placeId,{writeTarget:variant.writeTarget,restoreBodies:[variant.slotKey]});
              Object.assign(variant,result.bodyVariants[0]);
            } else await ui.bridge.session.runtime.removeTextOverride(variant.packageId,variant.calendarSegmentId,{writeTarget:active.writeTarget});
            base = saved(variant); buffer = base; buffers.delete(variant.slotKey);
            ui.notify('当前正文已恢复原文'); await ui.refresh(); render();
          }
        }
      } catch (error) { ui.notify(error.message, 'error'); }
    });

    overlay.addEventListener('toggle', async event => {
      const details=event.target;
      if(details.matches?.('[data-reading-fragment]') && details.open){
        const id=details.dataset.readingFragment,owner=active;
        try {
          await ui.bridge.session.ensureBodies?.([id]);
          if(active===owner && details.open && details.isConnected)fillReadingFragment(details);
        }catch(error){ui.notify(error.message,'error');}
        return;
      }
      if (!event.target.matches?.('[data-reader-info]') || !active || !overlay?.contains(event.target)) return;
      // LJ-R75-READER-RETURN: 查看资料只更新浮层，已展开的条件片与阅读位置留在原处。
      if (active.infoOpen===details.open) return;
      active.infoOpen = details.open;
      const slot = details.querySelector('.lj-reader-identity');
      slot.innerHTML = details.open ? active.infoMarkup() : '';
      if (details.open) void loadSpatialParents(active);
    }, true);

    overlay.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault(); event.stopPropagation();
        if (busy || interfaceMode(ui) === 'simple') return;
        if (event.target.matches?.('[data-reader-intro-input]')) { void saveInlineIntro(); return; }
        if (mode === 'edit') {
          if (isDirty()) void save();
          else ui.notify('当前正文已是最新保存状态');
        }
        return;
      }
      if (event.key === 'Enter' && event.target.matches?.('[data-reader-intro-input]')) {
        event.preventDefault(); void saveInlineIntro(); return;
      }
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
        const openInfo = $('[data-reader-info][open]', overlay);
        if (openInfo) { event.preventDefault(); event.stopPropagation(); openInfo.open = false; if (active) active.infoOpen = false; return; }
        if (active?.introOpen) { event.preventDefault(); event.stopPropagation(); active.introOpen = false; render(); return; }
        event.preventDefault(); event.stopPropagation(); void navigateBackOrClose();
      }
    });

    overlay.addEventListener('input', event => {
      if (event.target.matches('[data-reader-intro-input]') && active) {
        active.introDraft = event.target.value;
        return;
      }
      if (event.target.matches('textarea') && active.variant) {
        const wasDirty = isDirty();
        buffer = event.target.value;
        buffers.set(active.variant.slotKey, buffer);
        const dirtyNow = isDirty();
        const st = $('[data-reader-state]', overlay);
        if (st) st.textContent = dirtyNow ? '● 有未保存修改（Ctrl+S 保存）' : '与已保存内容一致';
        const cnt = $('[data-reader-count]', overlay);
        if (cnt) cnt.textContent = `${buffer.length}字`;
        const sv = $('[data-reader="save"]', overlay);
        if (sv) {
          sv.disabled = busy || !dirtyNow;
          sv.classList.toggle('is-dirty-ready', dirtyNow && !busy);
          sv.textContent = dirtyNow ? '● 保存正文' : '保存正文';
          if (!wasDirty && dirtyNow) pulseCue(sv, 'is-cue-pulse', 620);
        }
      }
    });

    overlay.addEventListener('change', async event => {
      if (!event.target.matches('select[data-reader-variant]') || !active) return;
      // LJ-045: only the latest selection of the still-open entity may change the variant.
      const key = event.target.value, owner = active, request = ++openRequest;
      const current = () => request === openRequest && active === owner;
      const allowed = await leave();
      if (!current()) return;
      if (!allowed) { event.target.value = owner.variant?.slotKey || ''; return; }
      const target = owner.variants.find(v => v.slotKey === key);
      try {
        if (target?.packageId) await ui.bridge.session.ensureBodies?.([target.packageId]);
      } catch (error) {
        if (current()) { event.target.value = owner.variant?.slotKey || ''; ui.notify(error.message || String(error), 'error'); }
        return;
      }
      if (!current()) return;
      owner.variants = variantsFor(owner.entity);
      bindVariant(owner.variants.find(v => v.slotKey === key) || target);
      render();
    });
  }

  function render() {
    if (!overlay || !active) return;
    const visibility = playerAdultVisibility(ui);
    if (!visibility.acceptsPlace(active.entity) || !readablePackage(active.variant?.packageId,visibility)) { suspend(); return; }
    if (active.visibility !== visibility && (active.entity.environmentTitles || active.entity.spatialCategoryId)) {
      active.variants = variantsFor(active.entity);
      active.visibility = visibility;
    }
    const focusPick = Boolean(ui.state.castPlacePick || ui.state.castScopePick);
    const simple = focusPick || interfaceMode(ui) === 'simple';
    if (simple) {
      if (mode === 'edit') mode = 'read';
      active.introOpen = false;
    }
    const v = active.variant, entity = active.entity;
    const p = v?.packageId ? packageById(v.packageId) : null;
    const targetObj = p ? placeBodyTarget(engine().data, p.id, v?.calendarSegmentId,lookup()) : null;
    const placeState = readPlaceState(ui.bridge);
    const placeOverrideRec = targetObj && !p?.usePublishedProse ? placeState.placeBodyOverrides?.[targetObj.id]?.[targetObj.branch] : null;
    const textOverrideRec = v && !v.virtualPlacePrimary ? overrides().records[v.slotKey] : null;
    const record = v?.workshopBody ? (v.custom ? v : null) : textOverrideRec || placeOverrideRec || null;
    const changed = textOverrideRec && textOverrideRec.baseBuiltinSha256 !== v.bodySha256;

    const fragment = p?.materialFragmentId && engine().data.materialLibrary?.fragments[p.materialFragmentId];
    const hasPlaceIdentity = isPlaceBodyPackage(p) || (!p && !entity.materialFragmentId);
    const createdPlace = hasPlaceIdentity && (entity.userCreated || Object.hasOwn(ui.bridge.store.read()?.placeEdits?.created || {},entity.id));
    const selfCreated = createdPlace || p?.userSlotId || (fragment && isSelfCreatedMaterial(engine().data.materialLibrary,fragment));
    const original = selfCreated ? '' : (v?.workshopBody ? v.builtinBody : v?.body) || '';
    const hasOriginal = Boolean(original.trim());
    if (mode === 'original' && !hasOriginal) mode = 'read';
    const identity = placeIdentityInfo(entity, p, engine().data);

    const rawSettings = placeState.livingJapanSettings || {};
    const mapPlace = hasPlaceIdentity && ui.state.page==='map' && !entity.browseOnly && !entity.materialFragmentId;
    const hidden = mapPlace && isHiddenPlace(entity,rawSettings.hiddenPlaceIds,engine().data);
    overlay.classList.toggle('lj-map-reading',mapPlace);
    overlay.classList.toggle('is-place-hidden',hidden);
    const placeKey = !v?.packageId && hasPlaceIdentity && placeStorageId(entity);
    const savedPointSwitch = placeKey && Object.hasOwn(rawSettings.placeSwitches || {},placeKey);
    let state = { own: !savedPointSwitch || rawSettings.placeSwitches[placeKey] !== false, reasons: [] };
    if (p && isPlaceBodyPackage(p)) {
      state=placeBodyState(engine().data,p,engine().normalizeSettings(rawSettings));
    } else if (fragment) {
      state=fragmentBodyState(engine().data.materialLibrary,fragment,p,engine().normalizeSettings(rawSettings));
    } else if (p) {
      if (modelData !== engine().data) { modelData = engine().data; model = buildMaterialsModel(engine()); }
      const node = model.packageNodes.get(p.id);
      if (node) state = materialState(node, engine().normalizeSettings(rawSettings), model, 'body');
    }

    const adminTrail = (entity.adminNodes || []).filter(n => n.id !== entity.id && (ui.bridge.board?.id && ui.bridge.board.id !== 'japan' || n.kind !== 'country'));
    const adminLinks = ancestorLinks([adminTrail], parentLink);
    const actualBody = mode === 'edit' ? buffer : mode === 'original' ? original : saved(v);
    const charCount = v ? String(actualBody || '').length : 0;

    const desktop = ui.layout === 'desktop';
    const introVal = placeIntroduction(entity, engine().data) || '';
    const kvRow = (k, val, cls = '') => `<div class="lj-kv-row${cls ? ' ' + cls : ''}"><dt>${k}</dt><dd>${val}</dd></div>`;
    active.infoMarkup = () => `<dl class="lj-reader-kv">` +
        kvRow('点位类型', esc(entity.displayType || entity.type || '点位')) +
        (adminLinks ? kvRow('行政归属', adminLinks) : '') +
        (hasPlaceIdentity ? '<div class="lj-kv-row" data-reader-spatial hidden><dt>空间上级</dt><dd data-reader-spatial-links></dd></div>' : '') +
        (identity.originalName && identity.originalName !== entity.name ? kvRow('原名', esc(identity.originalName)) : '') +
        (identity.aliases.length ? kvRow('著名中文别名', esc(identity.aliases.join('、'))) : '') +
        (identity.fullTriggers.length ? kvRow('完整激活', esc(identity.fullTriggers.join('、'))) : '') +
        (hasPlaceIdentity ? kvRow('一句话简介', esc(introVal || '暂无')) : '') +
        (state.reasons.length ? kvRow('暂停原因', esc(state.reasons.join('；')), 'is-warn') : '') +
        `</dl>`;

    const identityMarkup = active.infoOpen ? active.infoMarkup() : '';
    const infoActionBtns = mapPlace ? '' : [
      !simple && hasPlaceIdentity ? `<button type="button" class="lj-button" data-reader="introduction">编辑简介</button>` : '',
      !simple && hasPlaceIdentity ? '<button type="button" class="lj-button is-accent" data-reader="new">新增正文空位</button>' : '',
    ].filter(Boolean).join('');
    const info = fragment ? '' : `<details class="lj-reader-info-pop" data-reader-info ${active.infoOpen ? 'open' : ''}><summary>资料信息</summary><section class="lj-reader-info-panel"><header class="lj-reader-info-head"><b>资料信息</b><button type="button" data-reader="info-close" aria-label="关闭资料信息">×</button></header><div class="lj-reader-identity">${identityMarkup}</div>${infoActionBtns ? `<div class="lj-reader-info-actions">${infoActionBtns}</div>` : ''}</section></details>`;

    const switchOwner = targetObj;
    const manualSwitch = isPlaceBodyPackage(p) && !p.administrativeReferenceOnly && (Object.hasOwn(rawSettings.packages || {}, p.id) || Boolean(switchOwner && Object.hasOwn(rawSettings.placeSwitches || {}, switchOwner.id)));
    const restoreSwitch = !simple && manualSwitch ? `<button type="button" class="lj-reader-chip-btn" data-reader="restore-switch" title="恢复默认开关状态">恢复默认</button>` : '';
    const isAllowed = state.own && !state.reasons.length;
    const hasSwitchableContent = charCount > 0 || Boolean(record) || manualSwitch;
    const switchable = ((v?.packageId && !p?.administrativeReferenceOnly) && hasSwitchableContent) || savedPointSwitch;
    const ownControl = switchable && !mapPlace
      ? `<span class="lj-reader-head-switch"><span class="lj-reader-switch-badge ${isAllowed ? 'is-on' : 'is-off'}">${isAllowed ? '生效' : '暂停'}</span><button type="button" class="${desktop ? 'lj-switch' : 'switch' + (state.own ? ' on' : '')}" data-reader="toggle" aria-label="本篇正文开关" aria-pressed="${state.own}"></button>${restoreSwitch}</span>`
      : '';

    const placeControl = mapPlace && !focusPick ? `<span class="lj-reader-head-switch">
      ${record && !createdPlace?'<span class="lj-reader-seal is-edited" title="含本地修改稿">改</span>':''}
      ${hidden?'<span class="lj-reader-seal">隐</span>':''}<span class="lj-reader-place-state">${hidden?'隐藏':'启用'}</span>
      <button type="button" role="switch" class="lj-paper-switch" data-reader="place-visibility" aria-label="启用此地点" title="隐藏后，本处的常驻正文、专属切片和通用词条一并停止带出" aria-checked="${!hidden}"></button></span>` : '';
    const cause = state.own && state.reasons.length && !hidden
      ? `<small class="lj-reading-off" title="${esc(state.reasons.join('；'))}">随上级停</small>` : '';
    const bodyControl = mapPlace && switchable && !focusPick
      ? `${cause}${restoreSwitch}<button type="button" class="lj-reader-chip-btn" data-reader="toggle" aria-label="${state.own?'暂停':'启用'}本篇正文" aria-pressed="${state.own}">${state.own?'暂停':'启用'}</button>` : '';
    const baseModes = [['read','阅读'],...(hasOriginal ? [['original','原文']] : []),['edit',mapPlace?'编辑':hasOriginal ? '编辑修改稿' : '编辑正文']];
    const modes = simple || fragment ? (record && hasOriginal ? [['read','当前'],['original','原文']] : []) : baseModes;
    const modeSeg = modes.length
      ? `<nav class="lj-reader-mode-seg" aria-label="正文与修改稿">${modes.map(([id, label]) => `<button type="button" class="${mode === id ? 'on' : ''}" data-reader="${id}" aria-pressed="${mode === id}">${label}</button>`).join('')}</nav>`
      : (!simple && fragment ? `<span class="lj-reader-readonly-tag">${selfCreated ? '自建' : changed ? '修改稿（内置已更新）' : record ? '个人正文' : '内置正文'}</span>` : '');

    const variantsSelect = active.variants.length > 1
      ? `<select class="lj-reader-variant-select" data-reader-variant aria-label="正文分支">${active.variants.map(variant => `<option value="${esc(variant.slotKey)}" ${variant.slotKey === v?.slotKey ? 'selected' : ''}>${esc(variant.title + (variant.calendarSegmentId ? ' · ' + variant.label : ''))}</option>`).join('')}</select>`
      : (entity.environmentTitles || entity.spatialCategoryId && fragment && !fragment.ownBody) ? `<span class="lj-reader-readonly-tag">${esc(v.title)}</span>` : '';

    const primaryJump = hasPlaceIdentity
      ? (ui.state.page !== 'region' ? `<button type="button" class="lj-reader-chip-btn is-accent lj-cross-jump-btn" data-reader="region" title="跳转到「地区」页定位此点位">${jumpLabel(ui.state.page,'region','查看地点')}</button>` : '')
      : (ui.state.page !== 'package' ? `<button type="button" class="lj-reader-chip-btn is-accent lj-cross-jump-btn" data-reader="material" ${v?.packageId ? '' : 'disabled'} title="跳转到「词条」页定位此词条">${jumpLabel(ui.state.page,'package','查看词条')}</button>` : '');
    const bindingsLink = mapPlace || !hasPlaceIdentity || !placeEditPermissions(entity,createdPlace).structure ? '' : `<button type="button" class="lj-reader-chip-btn lj-cross-jump-btn" data-reader="place-materials" title="跳转到地区页挂接词条">${jumpLabel(ui.state.page,'region','管理挂接')}</button>`;
    const surfaceActions = hasPlaceIdentity
      ? `<button type="button" class="lj-reader-chip-btn" data-reader="children" hidden title="跳转至地区页下辖列表">${jumpLabel(ui.state.page,'region','查看下辖')}</button>` +
        (!simple ? `<button type="button" class="lj-reader-chip-btn${active.introOpen ? ' on' : ''}" data-reader="toggle-intro" title="原地修改一句话介绍">编辑简介</button>${bindingsLink}<button type="button" class="lj-reader-chip-btn lj-cross-jump-btn" data-reader="place-data" title="跳转到地区页编辑点位资料">${jumpLabel(ui.state.page,'region','编辑地点')}</button>` : '')
      : '';

    const introDrawer = !simple && hasPlaceIdentity && active.introOpen
      ? `<div class="lj-reader-intro-drawer"><label>一句话介绍</label><input type="text" data-reader-intro-input value="${esc(active.introDraft ?? introVal)}" placeholder="简短概括点位特征（留空清除）"><button type="button" class="lj-reader-chip-btn is-primary" data-reader="save-intro">保存</button><button type="button" class="lj-reader-chip-btn" data-reader="toggle-intro">取消</button></div>`
      : '';

    const canRestore = !simple && !fragment && hasOriginal && Boolean(record && (v?.packageId || v?.workshopBody));
    const showFooter = mode === 'edit' || canRestore;
    const footerHTML = showFooter
      ? `<footer class="lj-reader-footer"><span class="lj-status" data-reader-state>${busy ? '正在保存并确认…' : isDirty() ? '● 有未保存修改' : record && hasOriginal ? '当前使用本地修改稿' : '地点正文'}</span>${canRestore ? `<button type="button" class="${desktop ? 'loc10-button' : 'btn'}" data-reader="restore">恢复原厂</button>` : ''}${mode === 'edit' && !simple ? `<button type="button" class="${desktop ? 'loc10-button primary' : 'btn primary'}${isDirty() && !busy ? ' is-dirty-ready' : ''}" data-reader="save" ${busy || !isDirty() ? 'disabled' : ''}>${isDirty() ? '● 保存正文' : '保存正文'}</button>` : ''}</footer>`
      : '';

    const placeStats = hasPlaceIdentity ? proseStats(entity) : null;
    const timedEntries = (placeStats?.entries || []).filter(item => item?.enabled !== false && item?.conditions?.startTime && item?.conditions?.endTime);
    const compactPlace = simple && hasPlaceIdentity && mode === 'read' && !modeSeg && !variantsSelect;
    const readerPaperTag = hasPlaceIdentity && mode === 'read' && (introVal || timedEntries.length || record || createdPlace || compactPlace)
      ? `<section class="lj-reader-paper-tag" aria-label="一句话介绍与标签"><div class="lj-paper-tag-head"><span class="lj-cat-tag">${esc(entity.displayType || entity.type || '点位')}</span>${createdPlace ? '<span class="lj-row-badge is-created">自建</span>' : record && !placeControl ? '<span class="lj-row-badge is-draft" title="含本地修改">改</span>' : ''}${timedEntries.slice(0, 2).map(item => `<span class="lj-paper-time-pill">⏱ ${esc(item.conditions.startTime + '–' + item.conditions.endTime)}</span>`).join('')}${compactPlace ? `<div class="lj-reader-links">${surfaceActions}${primaryJump}</div>` : ''}</div>${introVal ? `<p>${esc(introVal)}</p>` : ''}</section>`
      : '';
    const readerTitle = entity.spatialCategoryId ? entity.name : v?.title || entity.name;
    const bodyLabel = mode === 'original' ? '内置原文' : record && hasOriginal ? '本地修改稿'
      : hasPlaceIdentity ? '地点正文' : '正文';
    const conditionStrip = hasPlaceIdentity && mode==='read' && (!charCount || mapPlace) ? '' : fragment
      ? `<div class="lj-reader-cond-strip"><span>${esc(fragmentConditionText(engine().data.materialLibrary, fragment, { compact: false,data:engine().data }))}</span><span class="lj-reader-char-pill" data-reader-count>${charCount}字</span></div>`
      : `<div class="lj-reader-cond-strip"><span>${esc(bodyLabel)}</span><span class="lj-reader-char-pill" data-reader-count>${charCount}字</span></div>`;
    const prevChildName = parentHistory.at(-1)?.entity?.name || parentHistory.at(-1)?.entity?.label || '';
    const backLabel = parentHistory.length ? `← 返回${prevChildName ? ' ' + prevChildName : ''}` : '← 返回';
    const focusReadonlyNote = focusPick && charCount > 0
      ? '<div class="lj-focus-readonly-prose-banner">📌 只读独立长正文：仅供你挑点参考，不会发给选址 AI；日常聊天走到此处时才会激活</div>'
      : '';

    const hiddenNote = hidden && mode==='read' ? '<div class="lj-reader-hidden-note" role="status">本处已隐藏，仍可按已有坐标定位。常驻正文、专属切片和通用词条都不会由本处带出。</div>' : '';
    overlay.innerHTML =
      `<header class="lj-reader-head"><button type="button" class="lj-reader-back lj-nav-back-accent" data-reader="close" title="${esc(backLabel)}" aria-label="${esc(backLabel)}">${esc(backLabel)}</button><strong title="${esc(readerTitle)}">${esc(readerTitle)}</strong>${placeControl}${ownControl}${info}</header>` +
      (compactPlace ? '' : `<div class="lj-reader-subbar"><div class="lj-reader-subbar-left">${modeSeg}${variantsSelect}${desktop ? '' : primaryJump}</div><div class="lj-reader-subbar-right">${surfaceActions}${desktop ? primaryJump : ''}</div></div>`) +
      `${introDrawer}${readerPaperTag}${conditionStrip}${hiddenNote}` +
      `<div class="lj-reader-main">${focusReadonlyNote}${hasPlaceIdentity && mode==='read' ? placeReaderSections(entity,placeStats,String(actualBody||''),!simple,ui,{bodyControl,hidden,paused:mapPlace && !isAllowed}) : mode === 'edit' && v && !simple ? `<textarea class="text-editor" aria-label="编辑正文" spellcheck="false" placeholder="可留空，填写此处的独立正文">${esc(buffer)}</textarea>` : (!actualBody && mode === 'read') ? `<article class="text-view is-empty-body" tabindex="0"><div class="lj-reader-empty-box"><strong>${esc(v ? '此空位尚未保存正文' : '此点位尚无独立正文')}</strong><p>${esc(simple ? '当前条目暂无独立正文，仅按分类开关或名称参与联动。' : '词条分类与点位正文均可保持为空；需要补充风貌描写时，可原地撰写保存。')}</p>${!simple ? '<button type="button" class="lj-button is-accent" data-reader="edit">✎ 撰写正文</button>' : ''}</div></article>` : `<article class="text-view" tabindex="0">${esc(actualBody)}</article>`}</div>` +
      `${footerHTML}`;

    const position = positions.get((v?.slotKey || entity.id) + ':' + mode), node = mode === 'edit' && !simple ? $('textarea', overlay) : $('article', overlay);
    if (position && node) {
      if (position.expanded?.length) for (const item of node.querySelectorAll('[data-reading-fragment]')) {
        if (position.expanded.includes(item.dataset.readingFragment)) {
          item.open = true;
          fillReadingFragment(item);
        }
      }
      node.scrollTop = position.top || 0;
      if (mode === 'edit' && !simple) {
        node.setSelectionRange(position.start || 0, position.end || 0);
        if (position.focused) node.focus({ preventScroll: true });
      }
    }
    if (busy) overlay.querySelectorAll('button,textarea,select,input').forEach(n => { n.disabled = true; });
    void revealPlaceChildren(active);
    if (active.infoOpen) void loadSpatialParents(active);
  }

  window.addEventListener('beforeunload', event => { if (isDirty() || introDirty()) { event.preventDefault(); event.returnValue = ''; } });

  async function refreshActive() {
    if (!active) return;
    const entity = active.entity, packageId = active.variant?.packageId, view = { slotKey: active.variant?.slotKey, mode, compareReturn };
    await open(ui.getEntityForPackage?.(packageId) || entity, packageId, mode === 'edit', view);
  }

  return {
    open, close, leave, suspend, isDirty,
    isOpen: () => Boolean(active),
    returnContext, packageIds, variantsFor, proseStats, boundPlacesForCategory, newSlot, render, refreshActive,
    viewState: () => ({ slotKey: active?.variant?.slotKey, mode, ...(mode === 'original' && compareReturn === 'edit' ? { compareReturn } : {}) }),
  };
}
