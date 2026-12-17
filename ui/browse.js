import { readPlaceState, editPlaceMarks } from '../src/personal-place-aliases.js';
import {availableRegionPacks} from '../src/region-pack-labels.js';
import { canonicalPlaceTypePath } from '../src/place-taxonomy-v3.js';
import {readRegionBranch,treeDisclosure} from './region-tree.js';
import {jumpLabel} from './jump-label.js';
import { scopeBulkControls, categoryScopeIds } from './scope-selection.js';
import {classifiedPlaces, linkedPlaces, linkedPlacePage, relationLabel} from './material-place-links.js';
import { administrativePlaceGroupId } from '../src/living-area-expansion.js';
import { positionOnSheet } from '../src/board-coordinates.js';
import { boardContainerLabel, boardContainerLevel } from '../src/board-region-containers.js';
import {focusFavoriteIcon, focusFavoriteState, unassignedPlaceLabel} from './place-heading.js';
import {renderPlaceCategoryStrip, updateCategoryOverflow} from './search-category-strip.js';
import {drillButtonInnerHTML, renderDrillButton} from './drill-button.js';
import { $, $$, esc, button, flashActionFeedback } from './dom.js';
import { createBrowseHistory } from '../src/browse-history.js';
import { ancestorLinks } from './ancestor-links.js';
import { createPlaceSummary } from './place-summary.js';
import { createRelatedPanel } from './related-panel.js';
import { isLivingArea, navigationCoordinates } from '../src/living-area-map.js';
import { isLivingAreaDistrict } from '../src/living-area-draw.js';
import { effectiveFavoritePlaceIds, isFavoritePlace, toggleFavoriteInSettings } from '../src/place-favorites.js';
import { isHiddenPlace } from '../src/place-hidden.js';
import { playerAdultVisibility } from '../src/player-adult-visibility.js';
import { placeIdentityIds } from '../src/place-identities.js';
import { isPlaceNumber } from '../src/place-numbers.js';
import { placeEditPermissions } from '../src/place-edits.js';
import { placeIdentityInfo } from '../src/place-metadata.js';
import { autoTypeReplaced, categoryPath, defaultMaterialRegion } from '../src/material-library.js';
import {placeMaterialDestination} from './place-material-navigation.js';
import {mountRegionGroups,regionGroupLinks} from './region-groups.js';
import {regionMember} from '../src/region-groups.js';
import {paintMemberPaths} from './region-member-picker.js';
import {areaWeather,weatherSummary} from './area-weather.js';
import {placeBindingPlan,placeBindingStatus,previewRegionIds} from './material-preview.js';
import {showChange} from './guide-feedback.js';
import {chooseCreation} from './creation-menu.js';
import {bindingDisplayName} from './material-reading-labels.js';
import { materialBindingTarget } from '../src/material-subject-targets.js';
import { renderPlaceExclusiveSection, handlePlaceExclusiveAction, listPlaceExclusiveEntries, toggleExclusiveProse } from '../src/place-exclusive-entries.js';
import {placeProsePill,placeProseDrawer,handleProseEdition} from './place-prose-pill.js';
import { createBulkPlaceMaterial } from './bulk-place-material.js';
import { interfaceMode } from './interface-mode.js';
import { canDeletePersonalPlace, confirmPersonalPlaceDeletion } from './place-editor.js';
import { comparePhoneticHeadNames } from '../src/cast-character-reader.js';

const CHANNEL_SHORT = { TN: '时', EX: '街', IN: '场', EV: '事' };
// LJ-R51-CRUMB-FOLLOW: layout changes and manual scrolling have separate effects.
export function createBreadcrumbScroll(node) {
  let path, measured = null, followEnd = true, offset = 0;
  function signalEdges(){
    if(!node.classList?.contains('lj-mat-path'))return;
    node.classList.toggle('lj-trail-left',measured.left>1);
    node.classList.toggle('lj-trail-right',measured.content-measured.width-measured.left>1);
  }
  function remember() {
    if (!measured || node.clientWidth !== measured.width || node.scrollWidth !== measured.content ||
        node.scrollLeft === measured.left) return;
    offset = measured.left = node.scrollLeft;
    followEnd = measured.content - measured.width - offset <= 1;
    signalEdges();
  }
  function sync(nextPath = path) {
    if (nextPath !== path) {
      path = nextPath;
      followEnd = true;
    }
    const width = node.clientWidth;
    if (!width) {
      measured = null;
      return;
    }
    const content = node.scrollWidth, end = Math.max(0, content - width);
    if (followEnd && end - node.scrollLeft > 1) node.scrollLeft = node.scrollWidth;
    else if (!followEnd) {
      const target = Math.max(0, Math.min(end, offset));
      if (target !== node.scrollLeft) node.scrollLeft = target;
    }
    measured = { width, content, left: node.scrollLeft };
    signalEdges();
  }
  const observer = new node.ownerDocument.defaultView.ResizeObserver(() => sync());
  observer.observe(node);
  node.addEventListener('scroll', remember);
  return { remember, sync, destroy() {
    observer.disconnect();
    node.removeEventListener('scroll', remember);
  } };
}

// LJ-REGION-BROWSER-BATCH13:
// 1. Left administrative tree strictly caps at administrative districts (行政区); spatial containers drill down in middle column + breadcrumbs.
// 2. Eliminates standalone floating reader overlay inside Region; renders 100% solid-washi inline direct-read prose + bound public materials + reserved exclusive-entry slot.
// 3. Separates downward drill-down (下辖 N ›) from cross-page jump (去地图定位 ↗ / 去词条 ↗).
// 4. Light exit guardrail: switching places/folders exits clean placeEditor with 0 modal, prompts 3-choice dialog only when dirty.
export function mountBrowser(ui) {
  const catalog = ui.bridge.catalog, desktop = ui.layout === 'desktop';
  const summarize = createPlaceSummary(ui);
  const list = $(desktop ? '#loc10List' : '#regionList'), tree = $(desktop ? '.loc10-tree' : '#regionTree'), search = $(desktop ? '#loc10Search' : '#regionSearch');
  const categoryStrip = $(desktop ? '#ljLocationsPage .lj-browse-category-strip' : '[data-page-root="region"] .lj-browse-category-strip');
  const bulk = createBulkPlaceMaterial(ui, list, () => render({ cachedSearch: true }));
  const top = catalog.navigationRoot;
  const board = ui.bridge.board?.id && ui.bridge.board.id !== 'japan' ? ui.bridge.board : null;
  const rootName = board?.name || '地区';
  const state = { current: top, offset: 0, query: '', selectedId: null, expanded: [], proseFilter: 'all', packFilter: '', pathIds: [], ...ui.state.browser };
  let history = createBrowseHistory(state.searchHistory);
  let linkedRows, pageSubjects=[];
  ui.currentBrowseSubjects=()=>pageSubjects;
  const scroll = desktop ? list : list?.closest('.region-list-scroll');
  let restoreScroll = state.scrollTop || 0;
  const expanded = new Set(state.expanded), treeOffsets = new Map(), nodes = new Map();
  let firstBranch = !ui.state.browser?.expanded;
  let { current, offset, query, selectedId, pathIds } = state;
  let proseFilter = state.modified ? 'modified' : state.proseFilter || 'all', packFilter = state.packFilter || '';
  let regionOrder = state.regionOrder || ui.bridge.store.read().livingJapanUIPreferences?.regionOrder || 'heat';
  let lastTopTreeIds = [];
  const directoryPositions = new Map();
  let categoryId = state.categoryId || '';
  let request = 0, locateRequest = 0, treeRequest = 0, modifiedPackages = new Set(), completedSearch = null, initialization;
  let detailVariantKey = '', detailCompareOriginal = false, lastDetailEntityId = null;
  let lastLedger;
  const foldedCards = new Set(), crumbBars = new Map();
  // LJ-REGION-TREE-COLLAPSE: each layout's header follows the tree it controls.
  const collapseTreeButton = $('[data-action="browse-collapse-tree"]');
  const clearSearchButton = search.parentElement.querySelector('[data-action="browse-input-clear"]');
  function syncInputClear() { clearSearchButton.hidden = !search.value; }
  if (categoryStrip) new ResizeObserver(() => updateCategoryOverflow(categoryStrip)).observe(categoryStrip);
  search.value = query;
  syncInputClear();

  function setDesktopDetailContent(html) {
    const body = $('#loc10DetailBody');
    if (!body) return;
    body.querySelectorAll(':scope > :not(.lj-place-editor,[data-lj-exclusive-draft])').forEach(node => node.remove());
    body.insertAdjacentHTML('afterbegin', html);
    body.parentElement.toggleAttribute('data-browse-detail',!ui.state.regionGroupView && Boolean(body.querySelector(':scope > .lj-detail')));
  }

  function emptyDetail() {
    if (desktop) {
      $('#loc10DetailName').textContent = '选择点位或地区';
      $('#loc10DetailKind').textContent = '';
      $('#loc10DetailHead .lj-detail-path').replaceChildren();
      $('#loc10DetailHead [data-browse-scope-toggle]')?.remove();
      setDesktopLedger('');
      setDesktopDetailContent('<div class="lj-empty">'+(ui.state.regionGroupView?'选择组合成员，查看地区或地点详情。':'点中栏名称看详情，点行末的数量进入下辖。')+'</div>');
    }
  }
  emptyDetail();

  async function initialize() {
    if (!initialization) initialization = catalog.normalizeBrowseState(state).then(saved => {
      ({ current = top, offset = 0, query = '', selectedId = null, pathIds = [] } = saved);
      expanded.clear(); for (const id of saved.expanded || []) expanded.add(id);
      history = createBrowseHistory(saved.searchHistory); restoreScroll = saved.scrollTop || 0;
      if (search.value === state.query) search.value = query;
    });
    await initialization;
  }

  const known = id => nodes.get(id) || catalog.get(id);
  async function resolveNode(id) { const entity = await catalog.browseNode(id); if (entity) nodes.set(entity.id, entity); return entity; }
  const snapshot = () => ({ current, offset, query, categoryId, selectedId, proseFilter, packFilter, regionOrder, pathIds: [...pathIds], scrollTop: scroll?.scrollTop || 0, regionCode: ui.state.regionCode });
  let activeLayout = true;
  const remember = () => {
    if (!activeLayout) return;
    if (ui.state.regionGroupView) {
      const group=ui.state.regionGroupView;
      group.selectedId=selectedId;
      if(!group.only)group.directory=snapshot();
      return;
    }
    ui.state.browser = { ...snapshot(), expanded:[...expanded], foldedCards:[...foldedCards], searchHistory:history.read() };
    if (ui.state.castScopePick || ui.state.castPlacePick) ui.renderContextReturn?.();
  };
  const rememberScroll = () => {
    if (activeLayout && ui.state.page === 'region' && ui.state.browser && !ui.state.regionGroupView) ui.state.browser.scrollTop = scroll.scrollTop;
  };
  scroll?.addEventListener('scroll', rememberScroll, { passive: true });
  function collectModifiedEntityIdList() {
    const storeData = readPlaceState(ui.bridge) || {};
    return [...new Set([
      ...ui.engine.data.packages.filter(p => modifiedPackages.has(p.id)).map(p => p.placeId).filter(Boolean),
      ...(catalog.personalIds?.() || []),
      ...Object.keys(storeData.placeBodyOverrides || {}),
      ...Object.keys(storeData.placeEdits?.created || {}),
      ...Object.keys(storeData.placeEdits?.overrides || {}),
      ...Object.keys(storeData.placeExclusiveEntries || {}).filter(pid => (storeData.placeExclusiveEntries[pid] || []).length > 0),
    ])];
  }
  function activeEntityFilterIds() {
    if (proseFilter === 'modified') return collectModifiedEntityIdList();
    if (proseFilter === 'unclassified') {
      const edits=readPlaceState(ui.bridge)?.placeEdits;
      return [edits?.created,edits?.overrides].flatMap(table=>Object.entries(table || {})
        .filter(([,row])=>row.typeId==='' && row.type==='未分类').map(([id])=>id));
    }
    if (proseFilter === 'prose') return [...(ui.bridge.placeReadingIndex?.bodyIds || [])];
    return undefined;
  }
  const admin = e => Boolean(e?.isAdministrative || e?.type === '行政区' || e?.browseOnly);
  const favoriteIds = () => effectiveFavoritePlaceIds(readPlaceState(ui.bridge).livingJapanSettings, ui.engine.data);

  function mountedRegionPacks() {
    if (board) return [{ id: board.id, name: board.name, codes: new Set([String(board.id)]) }];
    return availableRegionPacks(catalog.regions?.() || []);
  }

  function regionFilter(visibility = playerAdultVisibility(ui)) {
    const pack = packFilter && mountedRegionPacks().find(row => row.id === packFilter);
    if (!pack && proseFilter !== 'oneliner') return visibility.regionFilter;
    return {...visibility.regionFilter, oneLiner: proseFilter === 'oneliner', packCodes: pack ? [...pack.codes] : undefined};
  }

  function filterTools() {
    const modes = [['all','全部'], ['prose','仅含正文'], ['oneliner','仅一句话'], ['modified','自建与修改'], ['unclassified','未分类']];
    const options = modes.map(([id,label]) => `<button type="button" data-region-option="${id}" aria-pressed="${id===proseFilter}">${label}</button>`).join('');
    const packs = packBarMarkup();
    const pack = packFilter && mountedRegionPacks().find(row=>row.id===packFilter);
    const label = [pack?.name, proseFilter==='all' && pack ? '' : modes.find(([id])=>id===proseFilter)?.[1]].filter(Boolean).join(' · ');
    const filter = `<button type="button" class="lj-region-filter lj-list-filter${pack || proseFilter!=='all'?' is-filtered':''}" data-region-filter value="${esc(proseFilter)}" data-open-region-filter popovertarget="lj-region-filters" title="${esc(label)}" aria-label="筛选地区列表 · ${esc(label)}"><span>${esc(label)}</span></button>
      <div id="lj-region-filters" class="lj-list-menu${packs?' has-packs':''}" popover="auto" role="group" aria-label="筛选地区列表">
        ${packs?'<small>内容</small>':''}${options}${packs}
      </div>`;
    return filter +
      (query || linkedRows ? '' : `<button type="button" class="lj-button lj-region-sort" data-action="browse-sort" title="切换热度与音序排列">${regionOrder === 'heat' ? '按热度' : '按音序'}</button>`);
  }

  function packBarMarkup() {
    if (linkedRows || (current !== top || query) && !packFilter) return '';
    const packs = mountedRegionPacks();
    if (!packs.length && !ui.bridge.packages) return '';
    const canFilterPacks = !board && packs.length > 1;
    const packBadges = packs.map(p => {
      const active = packFilter === p.id;
      return canFilterPacks
        ? `<button type="button" class="lj-pack-badge-btn${active ? ' is-active' : ''}" data-pack-filter="${esc(p.id)}" aria-pressed="${active}" title="按地区包「${esc(p.name)}」过滤列表">${esc(p.name)}</button>`
        : `<span class="lj-pack-badge-static" title="当前已挂载地区包：${esc(p.name)}">${esc(p.name)}</span>`;
    }).join('');
    const clearPackBtn = canFilterPacks && packFilter
      ? `<button type="button" class="lj-pack-badge-btn" data-pack-filter="" title="显示全部已挂载地区包">全部地区</button>`
      : '';
    const managePackBtn = ui.bridge.packages
      ? `<button type="button" class="lj-pack-manage-link" data-region-package="${esc(board ? '' : packFilter || packs[0]?.id || '')}" title="打开地区资料包管理">管理包</button>`
      : '';
    return `<div class="lj-browse-pack-bar" aria-label="已挂载地区包"><span class="lj-browse-pack-label">地区包</span>${clearPackBtn}${packBadges}${managePackBtn}</div>`;
  }

  // LJ-R24-BROWSE-RELATED: keep the region list on the same directory and peer rules as the map.
  let relatedOpen = false;
  const related = createRelatedPanel({
    catalog, preferOwnChildren: true, favoriteIds, escape: esc,
    getRegionFilter: () => playerAdultVisibility(ui).regionFilter,
    summary: entity => summarize(entity).text,
    mapListType: entity => entity.displayType || entity.type || '',
    summaries: rows => ui.bridge.session.ensureSummaries?.(rows),
    redraw: () => related.render(root.querySelector('[data-browse-related][open] .lj-related-panel')),
    onError: error => ui.notify(error.message, 'error'),
  });

  function mountRelated(entity) {
    const card = root.querySelector('[data-browse-related]');
    if (!card) return;
    const show = () => {
      relatedOpen = card.open;
      if (!card.open) return;
      related.select(entity, catalog.relatedDisplayRevision());
      related.render(card.querySelector('.lj-related-panel'));
    };
    card.addEventListener('toggle', show);
    if (card.open) show();
  }

  async function leaveEditorIfOpen(targetId = null) {
    if (!ui.state.placeEditor) return true;
    if (targetId && ui.state.placeEditor.id === targetId) return true;
    return ui.placeEditor.requestLeave();
  }

  function favoriteButton(entity, compact = false, stats = ui.reader.proseStats(entity)) {
    if (!entity?.id || entity.id === top) return '';
    const content = stats?.hasProse || stats?.indepCount > 0 || ui.bridge.placeReadingIndex?.hasIndependentContent?.(entity);
    const mark = focusFavoriteState(entity, isFavoritePlace(entity, favoriteIds(), ui.engine.data), content);
    return `<button type="button" class="lj-button lj-place-favorite${compact ? ' compact' : ''}${mark.starred ? ' is-favorite' : ''}${mark.content ? ' has-content' : ''}" data-action="browse-favorite" data-id="${esc(entity.id)}" aria-pressed="${mark.starred}" aria-label="${esc(mark.label)}" title="${esc(mark.label)}">${focusFavoriteIcon(mark)}${compact ? '' : mark.starred ? '已收藏' : '收藏'}</button>`;
  }

  function hiddenButton(entity, compact = false) {
    if (!entity?.id || entity.id === top || entity.browseOnly) return '';
    const hidden = isHiddenPlace(entity, readPlaceState(ui.bridge).livingJapanSettings?.hiddenPlaceIds, ui.engine.data);
    if (compact) return `<button type="button" class="lj-row-badge lj-place-hidden is-hidden" data-action="browse-hidden" data-id="${esc(entity.id)}" aria-label="恢复此地点" title="已隐藏，点此恢复">隐</button>`;
    const label = hidden ? '隐藏' : '启用';
    return `<span class="lj-place-master"><span>${label}</span><button type="button" role="switch" class="lj-paper-switch lj-place-hidden${hidden ? ' is-hidden' : ''}" data-action="browse-hidden" data-id="${esc(entity.id)}" aria-checked="${!hidden}" aria-label="${esc(entity.name || entity.label)} · ${hidden ? '恢复地点' : '隐藏地点'}" title="${hidden ? '恢复此地点' : '隐藏地点，同时停止从本处带出资料'}"></button></span>`;
  }

  async function toggleFavorite(entity) {
    if (!entity?.id || entity.id === top) return;
    await editPlaceMarks(ui.bridge,entity.id,'favorite',draft => {
      toggleFavoriteInSettings(draft.livingJapanSettings, entity, ui.engine.data);
    });
    await ui.bridge.session.refresh?.();
    restoreScroll = scroll?.scrollTop ?? 0;
    const starred = isFavoritePlace(entity, favoriteIds(), ui.engine.data);
    if (!query && !linkedRows && starred && offset > 0) {
      const position = await catalog.browseLocation(entity,{pageSize:48,pathIds,entityIds:activeEntityFilterIds(),
        favoriteIds:favoriteIds(),regionOrder,regionFilter:regionFilter()});
      if (position.status === 'found' && position.parentId === current && position.offset !== offset) {
        offset = position.offset; restoreScroll = 0;
      }
    }
    await render({ cachedSearch: true, preserveList: true });
    if (!query && starred) revealRow(entity.id);
  }

  function isPersonalPlace(e) {
    return e.userCreated || Object.hasOwn(ui.bridge.store.read()?.placeEdits?.created || {},e.id);
  }
  function hasDraft(e) {
    if (!e) return false;
    const storeData = readPlaceState(ui.bridge) || {};
    const ids = [...new Set([e.id, ...placeIdentityIds(e, ui.engine.data)].filter(Boolean))];
    return ui.reader.packageIds(e).some(id => modifiedPackages.has(id)) || ids.some(pid =>
      Object.keys(storeData.placeBodyOverrides?.[pid] || {}).length > 0 ||
      Object.hasOwn(storeData.placeEdits?.overrides || {}, pid) ||
      (storeData.placeExclusiveEntries?.[pid]?.length > 0)
    );
  }

  function pathLabel(node) {
    const name = node.name || node.label || node.nameJa || '';
    if (!board || !boardContainerLevel(node.typeId)) return name;
    const title = boardContainerLabel(node);
    return title === name ? name : name + '（' + title + '）';
  }

  function adminPauseKey(entity) {
    if (board) return boardContainerLevel(entity.typeId) ? administrativePlaceGroupId(entity.id) : '';
    return entity.isAdministrative || entity.type === '行政区' ? administrativePlaceGroupId(entity.adminNodeId || entity.id) : '';
  }

  function searchLocation(entity) {
    const declared = new Map((entity.adminNodes || []).map(node => [node.id, node])), seen = new Set();
    const path = entity.adminPath?.length ? entity.adminPath : [...declared.values()];
    return path.map(node => typeof node === 'string' ? declared.get(node) || catalog.get(node) : node).filter(node => {
      if (!node || node.id === 'admin:jp' || node.id === entity.id || seen.has(node.id)) return false;
      if (board && boardContainerLevel(node.typeId)) { seen.add(node.id); return true; }
      if (node.kind === 'country') return false;
      if (node.kind && !['prefecture', 'city', 'ward', 'special_ward', 'town', 'village', 'county', 'municipality', 'administrative'].includes(node.kind)) return false;
      if (node.browseOnly && node.type !== '行政区') return false;
      seen.add(node.id); return true;
    }).map(node => board ? pathLabel(node) : node.label || node.name || node.nameJa || '').filter(Boolean).join(' › ');
  }

  const proseTitle = s => '独立常驻正文 ' + s.proseCount + ' 篇' +
    (s.proseLengthKnown ? ' · 共' + s.proseChars + '字' : ' · 字数待读取');
  const exclusiveTitle = s => '专属条件词条 ' + s.indepCount + ' 条 · 共' + s.exclusiveChars + '字';
  function originBadge(e,created) {
    if (created) return '<span class="lj-row-badge is-created">自建</span>';
    return hasDraft(e)?'<span class="lj-row-badge is-draft" title="有本地修改">改</span>':'';
  }
  function rowBadgesHTML(subject, stats, created) {
    return [
      originBadge(subject,created),
      stats?.proseCount ? `<span class="lj-row-badge is-prose" title="${proseTitle(stats)}">独${stats.proseCount}</span>` : '',
      stats?.indepCount ? `<span class="lj-row-badge is-exclusive" title="${exclusiveTitle(stats)}">专${stats.indepCount}</span>` : '',
      stats?.boundCount ? `<span class="lj-row-badge is-bound" title="通用词条 ${stats.boundCount} 条">通${stats.boundCount}</span>` : '',
    ].join('');
  }

  function cleanSummaryText(entity, rawText) {
    const raw = String(rawText || '').trim();
    if (!raw || raw === '暂无独立简介') return '';
    const kind = String(entity?.displayType || entity?.type || '').trim();
    if (kind && raw === kind) return '';
    if (kind && raw.startsWith(kind + ' · ')) return raw.slice((kind + ' · ').length).trim();
    if (kind && raw.startsWith(kind + '·')) return raw.slice((kind + '·').length).trim();
    return raw;
  }

  function row(e) {
    const inGroup=Boolean(ui.state.regionGroupView);
    const isAdmin = admin(e), action = query && !linkedRows && !inGroup ? 'data-result' : 'data-select';
    const meta = e.displayType || e.type || '地区';
    const subject = query ? e.entity || e : e;
    const preview = summarize(subject, { selected: isAdmin });
    const stats = e.browseOnly ? null : inGroup ? ui.bridge.placeReadingIndex?.stats(subject) : ui.reader.proseStats(subject);
    const placement = unassignedPlaceLabel(subject.unassigned);
    const coordNote = !isAdmin && !subject.coordinates && !navigationCoordinates(subject) ? (placement ? '无地图落点' : '坐标待收录') : '';
    const adminIntro = isAdmin ? cleanSummaryText(subject, preview?.text) : '';
    const subParts = !inGroup && (query || linkedRows)
      ? [relationLabel(linkedRows?.get(e.id)), placement ? '未分区 · ' + placement : searchLocation(subject), cleanSummaryText(subject,summarize(subject, { selected: true }).text), coordNote].filter(Boolean)
      : isAdmin
        ? [adminIntro || (board && boardContainerLevel(subject.typeId) ? '' : e.kind === 'navigation-region' ? '地理分区' : e.kind === 'browse-unassigned' ? '独立地点和暂缺上级的地点' : '行政区划')]
        : [placement, cleanSummaryText(subject, preview?.text), coordNote].filter(Boolean);
    const subtitle = subParts.join(' · ');
    const type = subject?.displayType || subject?.type || meta;
    const hasChildren = e.hasChildren ?? subject.hasChildren;
    const count = e.childCount ?? subject.childCount;
    const pending = Boolean(query && count == null && hasChildren !== false);
    const children = renderDrillButton(pending ? null : count, `data-enter="${esc(e.id)}"${pending ? ' hidden' : ''}`, '下辖');
    if (bulk.active && !inGroup) {
      const info=[type,subtitle].filter(Boolean).join(' · ');
      const bulkSummary = [info, stats?.chars ? `正文 ${stats.chars}字` : stats?.hasProse ? '有正文' : '', stats?.boundCount ? `词条×${stats.boundCount}` : ''].filter(Boolean).join(' · ');
      const label = bulk.selection(subject,bulkSummary) || `<span class="grow"><b class="lj-name">${esc(e.name || e.label)}</b><small class="lj-meta">${esc(info)} · 不可批量挂接</small></span>`;
      return `<li class="lj-row" data-entity-row="${esc(e.id)}">${label}${children}</li>`;
    }
    const isHid = Boolean(subject?.id && subject.id !== top && !subject.browseOnly && isHiddenPlace(subject, readPlaceState(ui.bridge).livingJapanSettings?.hiddenPlaceIds, ui.engine.data));
    const rowFav = ui.state.regionGroupView?.borrowed ? '' : favoriteButton(subject, true, stats);
    const rowHid = isHid && !ui.state.regionGroupView?.borrowed ? hiddenButton(subject, true) : '';
    const weather = isAdmin && areaWeather(ui.engine.data,subject);
    const badges = rowBadgesHTML(subject, stats, isPersonalPlace(subject))+(weather?.local ? '<span class="lj-row-badge is-bound" title="本地设有天气与环境词条">环境</span>' : '');
    const name = e.name || e.label;
    const focusPickBtn = (!isAdmin && !subject.browseOnly && ui.state.castPlacePick)
      ? `<button type="button" class="lj-button is-accent lj-mini-act lj-focus-row-pick" data-action="browse-cast-pick-place" data-id="${esc(e.id)}">${e.id === selectedId ? '✓ 已选' : '＋ 选入'}</button>`
      : '';
    const favCell = scopeToggleMarkup(subject) || focusPickBtn || rowFav || '<span class="lj-fav-slot-spacer" aria-hidden="true"></span>';
    const member=ui.state.regionGroupView?.only && regionMember(ui.engine.data,e.id);
    // LJ-PILOT-ROW · 勾选、行首操作与副行方印分槽，隐印独立可点。
    const tools=member ? `<button type="button" class="lj-button lj-rg-jump" data-rg="member" data-rg-id="${esc(e.id)}" aria-label="去地区 · ${esc(member.path)}">去地区 →</button>`
      : ui.state.regionGroupView?.borrowed ? children : children+favCell;
    const trail=member || inGroup && query ? `<span class="lj-rg-path" data-region-trail="${esc(e.id)}">${esc(member?member.path:searchLocation(subject))}</span>` : '';
    const pathOnly=trail && !member && (!subtitle || subtitle==='行政区划');
    const marks=badges+(isHid && !rowHid ? '<span class="lj-row-badge lj-place-hidden" title="已隐藏">隐</span>' : '');
    return `<li class="lj-row lj-place-line ${e.id === selectedId ? 'selected' : ''}${isAdmin ? ' is-admin-row' : ''}${inGroup?' lj-rg-member':''}${isHid?' is-place-hidden':''}" data-entity-row="${esc(e.id)}">${groups.checkbox(subject)}<button class="lj-namebutton" ${action}="${esc(e.id)}" title="${esc(name + (subtitle ? ' — ' + subtitle : ''))}"><span class="lj-name">${esc(name)}</span><span class="lj-place-subline"><i class="lj-place-chip" title="${esc(type)}">${esc(type)}</i>${pathOnly?trail:`<span class="lj-place-summary">${esc(subtitle)}</span>`}${marks ? '<span class="lj-row-badges-tail">' + marks + '</span>' : ''}</span></button><span class="lj-place-line-tools">${tools}</span>${rowHid}${pathOnly?'':trail}</li>`;
  }

  const pathAttribute = ids => `data-path="${esc(JSON.stringify(ids))}"`;

  function isTreeAdminEntry(e, depth = 0) {
    if (!e) return false;
    if (board) return Boolean(e.isAdministrative || e.type === '行政区' || e.isNavigation || e.browseOnly || depth === 0);
    return Boolean(e.isNavigation || e.browseOnly || e.isAdministrative || e.type === '行政区');
  }

  function hasTreeAdminSublevel(e) {
    if (!e) return false;
    if (board) return Boolean(e.hasChildren && (e.isAdministrative || e.type === '行政区' || e.isNavigation || e.browseOnly));
    if (e.kind === 'browse-unassigned') return false;
    if (e.isNavigation || e.kind === 'navigation-region') return Boolean(e.hasChildren);
    if (e.isAdministrative || e.type === '行政区') {
      return typeof catalog.adminChildren === 'function' ? catalog.adminChildren(e.id).length > 0 : false;
    }
    return false;
  }

  function currentTreeMajorBranchId() {
    const candidate = pathIds[0] || (current && current !== top ? current : '');
    if (!candidate) return '';
    const node = known(candidate);
    return node && hasTreeAdminSublevel(node) ? candidate : '';
  }

  function collectTreeBranchIds(branchId) {
    if (!branchId) return [];
    const out = new Set([branchId]);
    const queue = [branchId];
    while (queue.length && out.size < 48) {
      const id = queue.shift();
      for (const child of catalog.adminChildren?.(id) || []) {
        const cid = typeof child === 'string' ? child : child?.id;
        if (cid && !out.has(cid)) { out.add(cid); queue.push(cid); }
      }
    }
    return [...out];
  }

  function syncCollapseTreeButton() {
    if (!collapseTreeButton) return;
    const branchId = currentTreeMajorBranchId();
    if (branchId && !expanded.has(branchId)) {
      collapseTreeButton.disabled = false;
      collapseTreeButton.hidden = false;
      collapseTreeButton.textContent = '展开本类';
      collapseTreeButton.title = '一键展开当前所在大类的行政层级';
      return;
    }
    if (!expanded.size && lastTopTreeIds.length) {
      collapseTreeButton.disabled = false;
      collapseTreeButton.hidden = false;
      collapseTreeButton.textContent = '展开大类';
      collapseTreeButton.title = '一键展开顶层地区大类';
      return;
    }
    collapseTreeButton.disabled = !expanded.size;
    collapseTreeButton.hidden = desktop && !expanded.size;
    const onlyCurrentBranch = branchId && expanded.has(branchId);
    collapseTreeButton.textContent = onlyCurrentBranch ? '收起本类' : '收起全部';
    collapseTreeButton.title = onlyCurrentBranch ? '一键收起当前大类的已展开层级' : '收起所有已展开的行政层级';
  }

  // Left tree strictly caps at administrative districts (行政区); spatial containers drill down in the middle column!
  async function renderTree(ticket = request, listPage = null) {
    if (!tree || linkedRows || (!desktop && $('#regionDrawer')?.hidden)) return;
    const treeTicket = ++treeRequest, entityIds = activeEntityFilterIds();
    const valid = () => ticket === request && treeTicket === treeRequest && (desktop || !$('#regionDrawer')?.hidden);
    const trailChain = [...pathIds.filter(Boolean), ...(current && current !== top ? [current] : [])];
    const activeAdminId = [...trailChain].reverse().find(id => {
      const node = known(id);
      return node ? isTreeAdminEntry(node, 0) : false;
    }) || current;
    const inSubSpatial = Boolean(activeAdminId && current !== top && current !== activeAdminId);

    const walk = async (parentId, parentPath, depth) => {
      if (!valid()) return '';
      const key = JSON.stringify(parentPath), pageOffset = treeOffsets.get(key) || 0;
      const adminOnly = !board && parentId !== top;
      const canReuse = !adminOnly && listPage?.parentId === parentId && listPage.pathKey === key && listPage.page.offset === pageOffset;
      const page = canReuse
        ? listPage.page
        : await readRegionBranch(catalog,parentId,parentPath,{offset:pageOffset,entityIds,regionOrder,
          regionFilter:regionFilter(),favoriteIds:favoriteIds(),administrativeOnly:adminOnly});
      if (!valid()) return '';
      const items = page.items.filter(item => isTreeAdminEntry(item, depth));
      if (depth === 0) {
        lastTopTreeIds = items.filter(hasTreeAdminSublevel).map(item => item.id);
        if (firstBranch) {
          for (const id of lastTopTreeIds) expanded.add(id);
          firstBranch = false;
        }
      }
      let html = '';
      for (const e of items) {
        nodes.set(e.id, e);
        const childPath = [...parentPath, e.id], attrs = pathAttribute(childPath);
        const canExpand = hasTreeAdminSublevel(e);
        const open = canExpand && expanded.has(e.id);
        const isCurrentAdmin = e.id === current || (inSubSpatial && e.id === activeAdminId);
        const subTag = (inSubSpatial && e.id === activeAdminId && current !== e.id) ? '<small class="lj-tree-subtag" title="中栏正在浏览此行政区下辖空间层级">浏览下辖</small>' : '';
        const countBadge = e.childCount > 0 ? `<small class="lj-tree-count">${e.childCount}</small>` : '';
        const navAttr = (e.hasChildren || isTreeAdminEntry(e, depth)) ? `data-tree-enter="${esc(e.id)}"` : `data-tree-select="${esc(e.id)}"`;
        const badges=desktop && subTag ? `<span class="lj-tree-badges">${subTag}${countBadge}</span>` : subTag+countBadge;
        html += `<div class="lj-row${isCurrentAdmin ? ' selected' : ''}${inSubSpatial && e.id === activeAdminId ? ' is-sub-browsing' : ''}" data-tree-depth="${depth}" style="--depth:${Math.min(4,depth)}">${treeDisclosure(e,canExpand,open,`data-expand="${esc(e.id)}" ${attrs}`)}${groups.checkbox(e,true)}<button type="button" class="lj-namebutton" ${navAttr} ${attrs}><span class="lj-name">${esc(e.name || e.label)}</span></button>${badges}</div>`;
        if (canExpand && open && !parentPath.includes(e.id)) html += await walk(e.id, childPath, depth + 1);
      }
      if (page.offset || page.hasMore) html += `<div class="lj-inline" style="padding-left:calc(6px + ${depth} * var(--lj-tree-indent,12px))">${page.offset ? `<button type="button" class="lj-button" data-tree-prev="${esc(parentId)}" ${pathAttribute(parentPath)}>上一组</button>` : ''}${page.hasMore ? `<button type="button" class="lj-button" data-tree-next="${esc(parentId)}" ${pathAttribute(parentPath)}>更多 ›</button>` : ''}</div>`;
      return html;
    };
    const html = await walk(top, [], 0);
    if (valid()) {
      tree.innerHTML = html;
      syncCollapseTreeButton();
      remember();
    }
  }

  function crumbLink(name, attributes, isCurrent = false) {
    return `<button type="button" class="lj-crumb-link${isCurrent ? ' is-current' : ''}" ${attributes} title="${esc(name)}"${isCurrent ? ' aria-current="location"' : ''}>${esc(name)}</button>`;
  }
  function detailPathMarkup(trails) {
    const visibility = playerAdultVisibility(ui);
    return ancestorLinks(trails, (node, ids) => visibility.acceptsPlace(node) &&
      (ui.state.regionGroupView ? '<span>'+esc(pathLabel(node))+'</span>' :
      `<button type="button" class="lj-detail-ancestor" data-enter="${esc(node.id)}" ${pathAttribute(ids)}>${esc(pathLabel(node))}</button>`));
  }
  function refreshBreadcrumbs() {
    for (const bar of crumbBars.values()) {
      bar.scroll.remember();
      bar.scroll.sync();
    }
  }
  function renderCrumbBar(id, pathKey, html, hasTools, path) {
    const head = $('#'+id);
    if (!head) return;
    let bar = crumbBars.get(id);
    if (!bar) {
      // LJ-PILOT-SEARCH-RETURN · 结果、原目录、当前目录分别可回，空框不放清空键。
      const capsule = `<span class="lj-search-return-capsule" hidden>
        <button type="button" class="lj-nav-back-accent" data-action="browse-search-back" title="返回刚才的搜索结果">← 搜索结果</button>
        <button type="button" data-action="browse-search-origin" title="结束搜索，回到搜索前的目录">回原目录</button>
        <button type="button" data-action="browse-search-clear" title="结束搜索并留在当前目录">留在这里</button>
      </span>`;
      head.innerHTML = `${capsule}<div class="lj-crumb-strip">${html}</div>${hasTools ? '<span class="lj-region-head-tools" data-region-head-tools></span>' : ''}`;
      const strip = head.querySelector('.lj-crumb-strip');
      bar = { strip, html, capsule:head.firstElementChild, tools:head.querySelector('[data-region-head-tools]'),
        scroll:createBreadcrumbScroll(strip) };
      if (desktop && bar.tools) {
        bar.filters=document.createElement('span');
        bar.filters.className='lj-region-head-tools lj-rg-filter-tools';
        search.parentElement.after(bar.filters,bar.tools);
      }
      crumbBars.set(id, bar);
    } else {
      bar.scroll.remember();
      if (bar.html !== html) {
        bar.strip.innerHTML = html;
        bar.html = html;
      }
      bar.tools?.replaceChildren();
    }
    bar.capsule.hidden = !history.hasReturn();
    if (hasTools) {
      if (!bar.up) {
        bar.up = document.createElement('button');
        bar.up.type = 'button';
        bar.up.className = 'lj-browse-up';
        bar.up.textContent = '← 上一级';
        bar.strip.before(bar.up);
      }
      const parent = path?.slice(0, -1) || [];
      bar.up.hidden = !path;
      bar.up.disabled = current === top;
      bar.up.dataset.enter = parent.at(-1)?.id || top;
      bar.up.dataset.path = JSON.stringify(parent.map(node=>node.id));
      bar.up.title = '返回' + (parent.at(-1)?.name || rootName);
    }
    bar.scroll.sync(pathKey);
  }
  function areaDrawButton(entity, compact = false) {
    return !board && !bulk.active && interfaceMode(ui)!=='simple' && isLivingAreaDistrict(entity)
      ? button(compact ? '框选分流' : '地图框选分流','browse-area-draw','data-id="'+esc(entity.id)+'" class="is-accent" aria-label="地图框选分流" title="地图框选分流"') : '';
  }
  function syncHeaderBulkTrigger() {
    const bar = crumbBars.get(desktop ? 'loc10ListHead' : 'regionCrumb');
    if (!bar?.tools) return;
    bar.scroll.remember();
    const filters=filterTools();
    if(bar.filters)bar.filters.innerHTML=filters;
    bar.tools.innerHTML = (linkedRows?button('退出筛选','browse-clear-linked','class="lj-nav-back-accent"'):'') +
      (bar.filters?'':filters) + (ui.state.regionGroupView?'':bulk.headerTrigger() + (!query && !linkedRows ? areaDrawButton(known(current), !desktop) : ''));
    bar.scroll.sync();
  }
  async function crumbs(ticket, resolvedPath, visibility) {
    let path = resolvedPath || await catalog.navigationPath(current, { pathIds }); if (ticket !== request) return;
    if (!visibility.showPlaces) {
      const directoryHidden = path.length && !visibility.acceptsPlace(path.at(-1));
      path = path.filter(visibility.acceptsPlace);
      if (directoryHidden) {
        pathIds = path.map(node => node.id);
        current = pathIds.at(-1) || top;
        selectedId = null;
        offset = 0;
      }
    }
    if (linkedRows) {
      const relation=ui.state.linkedMaterial.typeIds?'用作分类':'手动挂接';
      renderCrumbBar(desktop?'loc10ListHead':'regionCrumb',relation,
        '<span class="lj-linked-places">'+relation+' · '+esc(ui.state.linkedMaterial.name)+' · '+linkedRows.size+' 处</span>',true);
      return;
    }
    const parts = [
      crumbLink(rootName, `data-enter="${esc(top)}" ${pathAttribute([])}`, current === top),
      ...path.map((n, i) => crumbLink(pathLabel(n), `data-enter="${esc(n.id)}" ${pathAttribute(path.slice(0, i + 1).map(e => e.id))}`, n.id === current)),
    ];
    const html = parts.join('<span class="lj-crumb-sep" aria-hidden="true">›</span>');
    const pathKey = JSON.stringify([current, ...path.map(node => node.id)]);
    renderCrumbBar(desktop ? 'loc10ListHead' : 'regionCrumb', pathKey, html, true, path);
    if (!desktop) renderCrumbBar('regionDrawerCrumb', pathKey, html, false);
  }
  const searchRegion = () => current === top ? null : known(current);
  const searchRegionName = () => { const region = searchRegion(); return region?.name || region?.label || rootName; };
  function renderCategories(visibility) {
    if (categoryId && !visibility.acceptsPlace({typeId:categoryId})) categoryId = '';
    // LJ-PILOT-CATEGORY-QUERY · 已选择的分类按当前名称回显，保留用户正在手输的内容。
    const label=categoryId && catalog.searchCategoryName?.(categoryId);
    if (label && label!==query) {
      if (search.value===query) search.value=label;
      query=label;
    }
    const choices = !query ? [] : categoryId ? [{id: '', name: query}] :
      (catalog.searchCategories?.(query) || []).filter(choice => visibility.acceptsPlace({typeId:choice.id}));
    renderPlaceCategoryStrip(categoryStrip, choices, categoryId, (item,label) => `<button type="button" class="lj-button" data-browse-category="${esc(item.id)}" data-category-name="${esc(item.name)}">${esc(label)}</button>`);
  }
  let castFocusKindFilter = 'all';
  const CAST_FOCUS_FILTER_CHIPS = [
    ['all', '全部'],
    ['large_area', '大生活带'],
    ['small_home', '小生活带·住宅'],
    ['school_work', '学校·办公'],
    ['leisure_shop', '餐饮·商业·休闲'],
    ['station', '车站'],
  ];
  function matchesCastFocusKind(item, isSearchResult = false) {
    if (!ui.state.castPlacePick || castFocusKindFilter === 'all') return true;
    const s = item?.entity || item;
    if (!s) return false;
    if (!isSearchResult && admin(s) && (item.hasChildren ?? s.hasChildren)) return true;
    const typeStr = `${s.displayType || ''} ${s.type || ''}`;
    const path = canonicalPlaceTypePath(s.materialTypeId);
    const nameStr = String(s.name || s.label || '');
    if (castFocusKindFilter === 'large_area') {
      return s.livingAreaRole === 'large' || (s.kind === 'life_area' && s.livingAreaRole !== 'small' && Boolean(s.hasChildren || item.hasChildren));
    }
    if (castFocusKindFilter === 'small_home') {
      return s.livingAreaRole === 'small' || (s.kind === 'life_area' && s.livingAreaRole !== 'large') || /住宅|公寓|团地|街区|一带|周边|生活带/u.test(`${typeStr} ${nameStr}`);
    }
    if (castFocusKindFilter === 'school_work') {
      return path.includes('IN_C000505') || ['IN_C000330', 'IN_C000462', 'IN_C000473', 'IN_C000499', 'IN_C000550', 'IN_C000598', 'IN_C000756', 'IN_C000822', 'IN_C000851', 'IN_C000854', 'IN_C000855', 'IN_C000856', 'IN_C000870', 'EX_C000037'].some(key => path.includes(key)) || /学|校|办公|写字楼|商务|医院|役所|公署|图书馆/u.test(`${typeStr} ${nameStr}`);
    }
    if (castFocusKindFilter === 'station') {
      return s.kind === 'station' || String(s.id || '').includes(':station:') || /车站|电车站|地铁站|换乘站/u.test(typeStr) || /[站駅]$/u.test(nameStr);
    }
    if (castFocusKindFilter === 'leisure_shop') {
      if (admin(s) || s.kind === 'life_area' || s.kind === 'station') return false;
      return ['IN_C000001','IN_C000164','IN_C000653','IN_C000274'].includes(path[0]) || path[0]?.startsWith('EX_C') || /餐饮|食|咖啡|茶|酒|书店|百货|商|店|公园|美术|博物|剧场|影|游|神社|寺|休闲|娱乐/u.test(typeStr);
    }
    return true;
  }
  function renderCastFocusFilterStripMarkup() {
    if (!ui.state.castPlacePick) return '';
    return (
      `<div class="lj-focus-hybrid-filter-strip" role="group" aria-label="选点功能快筛">` +
        CAST_FOCUS_FILTER_CHIPS.map(([fid, flbl]) =>
          `<button type="button" class="lj-focus-filter-chip${castFocusKindFilter === fid ? ' is-on' : ''}" data-action="browse-cast-focus-filter" data-focus-kind="${fid}" aria-pressed="${castFocusKindFilter === fid}">${esc(flbl)}</button>`
        ).join('') +
      `</div>`
    );
  }

  let browseScopePinnedSet = null;
  let browseScopeContextKey = '';
  let browseScopePickRef = null;
  let browseScopeSortMode = 'default';

  // LJ-R57-SCOPE-IN-PLACE: the directory and open detail share the picker's selection.
  function scopeToggleMarkup(entity) {
    const pick = ui.state.castScopePick;
    if (!pick?.scopeIndex?.scopeById?.has(entity.id)) return '';
    const on = pick.selectedIds.has(entity.id);
    return `<button type="button" class="lj-button lj-mini-act lj-scope-toggle" data-browse-scope-toggle="${esc(entity.id)}" aria-label="勾选${esc(entity.name || entity.label)}" aria-pressed="${on}">${on ? '✓ 已勾选' : '＋ 勾选此区'}</button>`;
  }

  function syncCastScopeControls() {
    const pick = ui.state.castScopePick;
    if (!root || !pick) return;
    const selectedSet = pick.selectedIds;
    for (const box of root.querySelectorAll('input[data-cast-scope-checkbox]')) {
      const sid = box.dataset.castScopeCheckbox;
      const on = Boolean(sid && selectedSet.has(sid));
      if (box.checked !== on) box.checked = on;
      box.closest('.lj-browse-scope-item')?.classList.toggle('is-on', on);
    }
    for (const toggle of root.querySelectorAll('[data-browse-scope-toggle]')) {
      const on = selectedSet.has(toggle.dataset.browseScopeToggle);
      if (toggle.getAttribute('aria-pressed') === String(on)) continue;
      toggle.setAttribute('aria-pressed', String(on));
      toggle.textContent = on ? '✓ 已勾选' : '＋ 勾选此区';
    }
    const clear = root.querySelector('[data-scope-batch="remove"]');
    if (clear) clear.dataset.clearReady = String(Boolean(root.querySelector('[data-cast-scope-checkbox]:checked')));
    const cntEl = root.querySelector('[data-browse-scope-count]');
    if (cntEl) cntEl.textContent = `已选 ${selectedSet.size} 区`;
  }

  function renderCastScopeQuickChecklistMarkup() {
    const pick = ui.state.castScopePick;
    const groups = pick?.scopeIndex?.groups;
    if (!groups?.length) {
      browseScopePinnedSet = null;
      browseScopeContextKey = '';
      browseScopePickRef = null;
      return '';
    }
    const selectedSet = pick.selectedIds instanceof Set ? pick.selectedIds : new Set(pick.selectedIds || []);
    const curNode = current && current !== top ? known(current) : null;
    const curGroup = curNode ? groups.find(g => g.id === current || pathIds.includes(g.id)) : null;
    const visibleGroups = curGroup ? [curGroup] : curNode && groups.some(g => g.regionName === (curNode?.name || curNode?.label))
      ? groups.filter(g => g.regionName === (curNode.name || curNode.label)) : groups;
    const ctxKey = `${curGroup?.id || 'all'}::${groups.length}`;
    if (!(browseScopePinnedSet instanceof Set) || browseScopeContextKey !== ctxKey || browseScopePickRef !== pick) {
      browseScopeContextKey = ctxKey;
      browseScopePickRef = pick;
      browseScopePinnedSet = new Set(selectedSet);
    }
    const activeScopes = visibleGroups
      .flatMap(g => g.scopes.map(s => ({ ...s, groupName: g.name })));
    const q = String(query || '').trim().toLowerCase();
    const childScopes = activeScopes.filter(s => s.id === current || (s.cityName && s.cityName === (curNode?.name || curNode?.label)));
    const filtered = (childScopes.length ? childScopes : activeScopes)
      .filter(s => !q || `${s.name} ${s.groupName} ${s.summary || ''}`.toLowerCase().includes(q))
      .sort((a, b) => {
        const pinDiff = Number(browseScopePinnedSet.has(b.id)) - Number(browseScopePinnedSet.has(a.id));
        if (pinDiff !== 0) return pinDiff;
        if (browseScopeSortMode === 'phonetic_asc') return comparePhoneticHeadNames(a.name, b.name, 'asc');
        if (browseScopeSortMode === 'phonetic_desc') return comparePhoneticHeadNames(a.name, b.name, 'desc');
        return 0;
      });
    if (!filtered.length) return '';
    const rowsHtml = filtered.map(s => {
      const on = selectedSet.has(s.id);
      const dispName = curGroup ? s.name : `${s.groupName} · ${s.name}`;
      const sum = String(s.summary || known(s.id)?.summary || '').trim();
      return (
        `<label class="lj-browse-scope-item${on ? ' is-on' : ''}" title="${esc(sum ? `${dispName} — ${sum}` : dispName)}">` +
          `<input type="checkbox" data-cast-scope-checkbox="${esc(s.id)}" ${on ? 'checked' : ''} />` +
          `<span class="lj-browse-scope-copy"><strong>${esc(dispName)}</strong>${sum ? `<small>${esc(sum)}</small>` : ''}</span>` +
        `</label>`
      );
    }).join('');
    return (
      `<div class="lj-browse-scope-checklist" data-browse-scope-checklist>` +
        `<div class="lj-browse-scope-head">` +
          `<strong>${esc(curGroup ? `${curGroup.name} · 紧凑单行勾选列表` : '全部行政区 · 紧凑单行勾选列表')}</strong>` +
          `<div class="lj-browse-scope-tools">` + scopeBulkControls(visibleGroups, filtered.some(s=>selectedSet.has(s.id))) +
            `<span data-browse-scope-count>已选 ${selectedSet.size} 区</span>` +
            `<select class="lj-scope-sort-select" data-browse-scope-sort aria-label="行政区列表排序">` +
              `<option value="default"${browseScopeSortMode === 'default' ? ' selected' : ''}>默认顺序</option>` +
              `<option value="phonetic_asc"${browseScopeSortMode === 'phonetic_asc' ? ' selected' : ''}>音序正序</option>` +
              `<option value="phonetic_desc"${browseScopeSortMode === 'phonetic_desc' ? ' selected' : ''}>音序倒序</option>` +
            `</select>` +
            `<button type="button" class="lj-button lj-mini-act" data-action="browse-repin-cast-scopes" title="将刚勾选的行政区统一移到列表顶部">↑ 已勾置顶</button>` +
          `</div>` +
        `</div>` +
        `<div class="lj-browse-scope-grid">${rowsHtml}</div>` +
      `</div>`
    );
  }

  function mapSelectionBridgeMarkup() {
    if (query || bulk.active) return '';
    const sel = ui.state.selected;
    if (!sel?.id || sel.browseOnly || sel.id === selectedId || sel.id === current) return '';
    const label = sel.name || sel.label || sel.id;
    const tag = desktop ? 'li' : 'div';
    return `<${tag} class="lj-map-sync-bar" data-map-sync-bar><span>地图正选中：<b>${esc(label)}</b></span><button type="button" class="lj-button" data-action="browse-sync-map">定位到此 ▾</button></${tag}>`;
  }
  function showError(error, ticket) { if (ticket === request) list.innerHTML = `<div class="lj-empty">${esc(error.message)} ${button('重试', 'browse-retry')}</div>`; }
  async function revealSearchChildren(ticket) {
    const links = $$('li[data-entity-row] button[data-enter][hidden]', list);
    try {
      await Promise.all(links.map(async link => {
        const node = await catalog.browseNode(link.dataset.enter);
        if (ticket === request && link.isConnected && node?.childCount > 0) {
          link.innerHTML = drillButtonInnerHTML(node.childCount, '下辖');
          link.classList.toggle('is-wide', node.childCount >= 1000);
          link.title = `进入下辖（${node.childCount}）`;
          link.setAttribute('aria-label', link.title);
          link.hidden = false;
        }
      }));
    } catch (error) { if (ticket === request) ui.notify(error.message, 'error'); }
  }
  function keepPlacePosition(){
    if(restoreScroll!==null || !scroll || !selectedId || lastDetailEntityId!==selectedId)return;
    if(list.querySelector('[data-entity-row].selected'))restoreScroll=scroll.scrollTop;
  }
  async function showRows(found, ticket, result = null, page = null) {
    if (ticket !== request) return;

    const concreteSubjects = found.map(item => item.entity || item).filter(s => s && !admin(s));
    if (concreteSubjects.length && (proseFilter === 'oneliner' || concreteSubjects.some(s => s.hasSummary && s.summary === undefined))) {
      await ui.bridge.session.ensureSummaries?.(concreteSubjects);
      if (ticket !== request) return;
    }
    if (ui.state.castPlacePick && castFocusKindFilter !== 'all') {
      found = found.filter(item => matchesCastFocusKind(item, Boolean(result)));
    }
    pageSubjects=found.map(item=>item.entity || item);
    for (const e of found) nodes.set(e.id, e.entity ? { ...e.entity, hasChildren: e.hasChildren ?? e.entity.hasChildren } : e);
    if (page) offset = page.offset;
    let emptyMarkup;
    if(!found.length && linkedRows && !query && !packFilter && proseFilter==='all') {
      emptyMarkup = ui.state.linkedMaterial?.typeIds ? '<div class="lj-empty">暂无使用此分类的地点。</div>' : '<div class="lj-empty">暂无可显示的挂接地点。</div>';
    } else if (!found.length && proseFilter === 'modified' && !result) {
      emptyMarkup = `<div class="lj-empty lj-modified-empty"><strong>当前目录下暂无自建或修改的地点</strong><button type="button" class="lj-button primary" data-action="browse-clear-modified" data-clear-ready="true">显示全部地点</button></div>`;
    } else if (!found.length && (proseFilter !== 'all' || packFilter)) {
      const filterDesc = proseFilter === 'prose' ? '含常驻或专属长文' : proseFilter === 'oneliner' ? '仅含一句话介绍' :
        proseFilter === 'unclassified'?'未分类':proseFilter === 'modified'?'自建与修改':'所选地区包';
      emptyMarkup = `<div class="lj-empty"><strong>当前范围暂无「${filterDesc}」点位</strong><p>可切换顶部过滤开关查看全部条目。</p><button type="button" class="lj-button primary" data-action="browse-reset-filters" data-clear-ready="true">显示全部点位</button></div>`;
    } else {
      const emptyText = result ? (categoryId ? '这个地区没有该分类的点位。' : '没有匹配的地点。') : board && current === top && proseFilter !== 'modified' ? '本板块尚未添加地区或点位。' : '本层没有符合筛选的点位。';
      emptyMarkup = `<div class="lj-empty">${emptyText}</div>`;
    }
    const prevScopeGridScroll = list.querySelector('[data-browse-scope-checklist] .lj-browse-scope-grid')?.scrollTop ?? null;
    keepPlacePosition();
    list.toggleAttribute('data-search-results',Boolean(result));
    list.innerHTML = found.map(row).join('') || emptyMarkup;
    // LJ-PILOT-MEMBER-PATH · 只对本页命中项补上级，勾选同名地区前可直接分辨。
    if(query && ui.state.regionGroupView)paintMemberPaths(list,ui,async id=>(await catalog.navigationPath(id,{directory:true})).slice(0,-1));
    if(ui.state.regionGroupView)groups.updateStatus();
    if (result) void revealSearchChildren(ticket);
    const node = result ? searchRegion() : known(current), codes = (node?.regionCodes || [node?.regionCode]).filter(Boolean);
    const availStates = codes.map(code => catalog.availability?.(code)).filter(Boolean);
    const missing = [...new Set(availStates.filter(value => value.available === false).map(value => value.packageId || 'metro'))];
    const someLoaded = availStates.some(value => value.available !== false);
    if (missing.length) {
      const msg = someLoaded ? '本区含部分尚未载入的下辖地区资料包' : '此地区的点位与地图资料尚未载入';
      const btnLabel = someLoaded ? '资料包管理' : '下载／载入资料';
      list.insertAdjacentHTML('afterbegin', `<div class="lj-pack-missing-bar"><span>${msg}</span><button type="button" class="lj-button ${someLoaded ? 'is-accent' : 'primary'}" data-region-package="${esc(missing[0])}">${btnLabel}</button></div>`);
    }
    if (result?.complete === false) {
      list.insertAdjacentHTML('afterbegin', `<div class="lj-page-note">${esc(searchRegionName())} · 正在继续搜索 ${button('退出搜索', 'browse-search-clear', 'class="lj-nav-back-accent" data-clear-ready="true"')}</div>`);
    } else if (result) {
      offset = result.page * 48;
      list.insertAdjacentHTML('afterbegin', `<div class="lj-page-note">${esc(searchRegionName())} · ${categoryId ? '分类 · ' + esc(query) : '名称、分类与地理位置'} · ${result.total} 项匹配 ${button('退出搜索', 'browse-search-clear', 'class="lj-nav-back-accent" data-clear-ready="true"')}</div>`);
      list.insertAdjacentHTML('beforeend', `<div class="lj-inline lj-browse-pages"><span>${result.total ? offset + 1 : 0}–${Math.min(offset + 48, result.total)} / ${result.total}</span>${button('上一页', 'browse-search-prev', result.page > 0 ? '' : 'disabled')}${button('下一页', 'browse-search-next', result.page + 1 < result.pages ? '' : 'disabled')}</div>`);
    } else if (found.length || offset || page?.hasMore) {
      list.insertAdjacentHTML('beforeend', `<div class="lj-inline lj-browse-pages"><span>${page.total ? offset + 1 : 0}–${Math.min(offset + found.length, page.total)} / ${page.total}</span>${button('上一页', 'browse-prev', offset ? '' : 'disabled')}${button('下一页', 'browse-next', page.hasMore ? '' : 'disabled')}</div>`);
    }
    if (linkedRows && page?.missing) list.insertAdjacentHTML('afterbegin','<div class="lj-page-note">本页 '+page.missing+' 处地点暂未载入</div>');
    const bulkBar = bulk.toolbar(found);
    syncHeaderBulkTrigger();
    if (bulkBar) list.insertAdjacentHTML('afterbegin', bulkBar);
    const mapBridge = mapSelectionBridgeMarkup();
    if (mapBridge) list.insertAdjacentHTML('afterbegin', mapBridge);
    const scopeChecklist = renderCastScopeQuickChecklistMarkup();
    if (scopeChecklist) {
      list.insertAdjacentHTML('afterbegin', scopeChecklist);
      if (prevScopeGridScroll !== null) {
        const nextScopeGrid = list.querySelector('[data-browse-scope-checklist] .lj-browse-scope-grid');
        if (nextScopeGrid) nextScopeGrid.scrollTop = prevScopeGridScroll;
      }
    }
    const focusFilterStrip = renderCastFocusFilterStripMarkup();
    if (focusFilterStrip) list.insertAdjacentHTML('afterbegin', focusFilterStrip);
    if (selectedId && (!bulk.active || desktop)) await showSelectedDetail(ticket); else emptyDetail();
    if (ticket !== request) return;
    if (restoreScroll !== null && scroll) { scroll.scrollTop = restoreScroll; restoreScroll = null; }
    await renderTree(ticket, page && !linkedRows ? { parentId: current, pathKey: JSON.stringify(pathIds), page } : null);
    if (ticket === request) remember();
  }
  async function showSearchPage(result, ticket) {
    try {
      const page = Math.floor(offset / 48);
      if (result.complete !== false && page !== result.page) result = await catalog.textSearchPage(result.queryId, { page, pageSize: 48 });
      await showRows(result.items, ticket, result);
    } catch (error) { showError(error, ticket); }
  }
  async function render({ cachedSearch = false, path = null, preserveList = false } = {}) {
    if (!list) return;
    let ticket;
    try {
      if (groups.render()) return;
      ticket=++request;
      await initialize(); if (ticket !== request) return;
      if (packFilter && (board || !mountedRegionPacks().some(pack=>pack.id===packFilter))) packFilter='';
      const visibility = playerAdultVisibility(ui);
      const linked=ui.state.linkedMaterial;
      root.classList.toggle('lj-linked-mode',Boolean(linked));
      linkedRows=linked?.typeIds ? classifiedPlaces(ui.engine.data,linked.typeIds,visibility) : linked ? linkedPlaces(ui.reader,linked.targets,linked.sliceId).rows : null;
      const linkedSearch=linked?.typeIds?'在使用该分类的地点中搜索':'在已挂地点中搜索';
      const searchHint=linked ? linkedSearch+'名称或分类' : ui.state.regionGroupView?'搜索要勾进组合的地区、地点、别名':'搜索当前目录下的名称或分类';
      search?.setAttribute('placeholder', desktop || linked ? searchHint : ui.state.regionGroupView?'搜地区或地点':'搜名称或分类');
      search?.setAttribute('aria-label', linked ? linkedSearch : '搜索点位、地区或分类');
      search.title=searchHint;
      modifiedPackages = new Set(Object.values(ui.engine.normalizeTextOverrides(ui.bridge.store.read().livingJapanTextOverrides).records).map(r => r.packageId));
      syncInputClear();
      renderCategories(visibility);
      keepPlacePosition();
      if (!preserveList) list.innerHTML = '<div class="lj-empty">正在读取本层资料…</div>';
      await crumbs(ticket, path, visibility); if (ticket !== request) return;
      let entityIds = activeEntityFilterIds();
      if(linkedRows)entityIds=entityIds ? entityIds.filter(id=>linkedRows.has(id)) : [...linkedRows.keys()];
      const filter = regionFilter(visibility);
      if (query) {
        const key = JSON.stringify([query, categoryId, current, entityIds, proseFilter, filter, catalog.rankingRevision?.()]);
        if (cachedSearch && completedSearch?.key === key) { await showSearchPage(completedSearch.result, ticket); return; }
        completedSearch = null;
        list.innerHTML = `<div class="lj-empty">正在搜索${esc(searchRegionName())}…</div>`;
        await catalog.startTextSearch(query, { categoryId, directoryId: current, entityIds, regionFilter:filter, requestScope: 'browse-search', pageSize: 48, onUpdate(event) {
          if (ticket !== request) return;
          if (event.type === 'first') { void showSearchPage(event.result, ticket); }
          else if (event.type === 'complete') { completedSearch = { key, result: event.result }; void showSearchPage(event.result, ticket); }
          else if (event.type === 'error') showError(new Error(event.result.message), ticket);
        } });
        if (ticket === request) await renderTree(ticket);
      } else {
        catalog.cancelSearch?.('browse-search');
        const page = linkedRows
          ? await linkedPlacePage(catalog,entityIds.map(id=>linkedRows.get(id)),offset,filter,ui.bridge.placeReadingIndex?.bodyIds)
          : await catalog.browsePage(current, {offset, limit:48, entityIds, pathIds, favoriteIds:favoriteIds(), regionOrder, regionFilter:filter});
        await showRows(page.items, ticket, null, page);
      }
    } catch (error) { showError(error, ticket); }
  }

  // LJ-PILOT-PLACE-SOURCES · 用详情同一行的停用结果更新跳转，不把开启数当作本次带出数。
  function bindingsCardMarkup(e, simple, hasIndependent, {regionIds=[],reading}, plan) {
    const library = ui.engine.data.materialLibrary;
    if (!library) return '';
    const settings = ui.engine.normalizeSettings(readPlaceState(ui.bridge).livingJapanSettings);
    const {typeId:autoId,sourceId,manual,override,extraOverrides=[]}=plan;
    const canBind=!simple && placeEditPermissions(e,isPersonalPlace(e)).structure;
    const manageBtn = !simple
      ? `<button type="button" class="lj-button is-accent lj-mini-act" data-action="browse-properties" data-id="${esc(e.id)}">${!canBind ? '查看来源' : manual.length ? `管理挂接 (${manual.length})` : '＋挂接词条'}</button>` : '';
    const rows = [];
    function bindingRow(binding, automatic, former=false) {
      const id = automatic && !former ? autoId : binding.categoryId;
      const cat = materialBindingTarget(library,id), ch = cat?.layer || 'IN';
      const regionId = ch === 'TN' ? cat?.regionId || regionIds.at(-1) || defaultMaterialRegion(library) : '';
      const inherited=automatic && !former && sourceId!==id && library.categories[sourceId];
      const nodeId = cat && placeMaterialDestination(library,inherited || cat,regionId);
      const status=placeBindingStatus(cat,manual,library,settings,regionIds);
      const parentOff=status.localOff || (automatic && !former && plan.manualOff);
      const inactive=status.globalOff, reason=parentOff ? '本处主体已停' : status.reason;
      const replaced = automatic && !former && autoTypeReplaced(id, manual, library);
      const off = binding.enabled === false;
      const muted=off || parentOff || replaced || inactive;
      if(reading && muted && (!automatic || sourceId && !former))reading.pausedBindings++;
      const state = off ? (automatic ? (former ? '原分类 · 自动已停' : '⏸ 默认 · 本处已停用') : '⏸ 手挂已停') :
        replaced ? '已改用手挂分类' : reason ? '⏸ '+esc(reason) : inherited ? '沿用「'+esc(inherited.name)+'」正文' : automatic ? '同类 · 符合条件时补充' : '手动挂接';
      const name = automatic && cat && typeof categoryPath === 'function' ? categoryPath(library,id).slice(-2).map(part=>part.name).join(' › ') :
        cat?.spatialSlice ? library.categories[cat.parentId].name+' › '+bindingDisplayName(cat,library) : cat?.name || binding.name || id;
      const toggle = simple || replaced ? '' : `<button type="button" class="lj-button lj-mini-act" data-action="browse-toggle-${automatic ? 'auto' : 'manual'}-bind" data-category-id="${esc(binding.categoryId)}" aria-pressed="${!off}">${automatic ? (off ? '恢复启用' : '本处停用') : (off ? '启用' : '暂停')}</button>`;
      const jump = nodeId ? `<button type="button" class="lj-button lj-cross-jump-btn lj-mini-act" data-action="browse-jump-material" data-node-id="${esc(nodeId)}" data-preferred-region="${esc(regionId)}" data-place-name="${esc(e.name || e.label || '')}">${jumpLabel('region','package','查看词条')}</button>` : '';
      const pauseClass = off || parentOff || (!replaced && inactive) ? ' lj-paused-badge' : '';
      return `<li class="lj-detail-bind-item${automatic ? ' is-auto-bind' : ''}${muted ? ' is-muted' : ''}" data-binding-category="${esc(id)}" tabindex="-1"><span class="lj-ch-tag" data-ch="${esc(ch)}">${esc(CHANNEL_SHORT[ch] || '词')}</span><span class="lj-detail-bind-name">${esc(name)}</span><span class="lj-detail-bind-tail"><span class="lj-bind-state${pauseClass} ${off || parentOff ? 'is-local-off' : !inactive && !replaced ? 'is-on' : 'is-branch-off'}">${state}</span>${toggle}${jump}</span></li>`;
    }
    if (sourceId || override) rows.push(bindingRow(override || {categoryId:autoId}, true));
    for (const binding of extraOverrides) rows.push(bindingRow(binding,true,true));
    for (const binding of manual) rows.push(bindingRow(binding,false));
    const type = library.categories?.[e.materialTypeId || e.typeId];
    const empty = hasIndependent ? '已有独立正文，未自动补充同类词条。' : type ? '此分类暂无可自动补充的正文。' : '未挂接通用词条。';
    const itemsHTML = rows.length ? `<ul class="lj-detail-bind-list">${rows.join('')}</ul>` : `<p class="lj-detail-card-empty">${empty}</p>`;
    return `<section class="lj-detail-card lj-detail-bindings-card"><header class="lj-detail-card-head"><div class="lj-detail-card-title"><strong>通用词条</strong></div>${manageBtn}</header>${itemsHTML}</section>`;
  }

  function currentProse(e) {
    const variants = ui.reader.variantsFor(e);
    const activeVar = variants.find(v => v.slotKey === detailVariantKey) || variants[0] || null;
    if (activeVar) detailVariantKey = activeVar.slotKey;
    const overrideRecords = ui.engine.normalizeTextOverrides(ui.bridge.store.read().livingJapanTextOverrides).records || {};
    const overrideRec = activeVar ? overrideRecords[activeVar.slotKey] : null;
    const savedBody = activeVar ? String(overrideRec?.body ?? activeVar.body ?? '') : '';
    const origBody = activeVar ? String(activeVar.body ?? '') : '';
    const hasDiffOrig = Boolean(overrideRec && overrideRec.body !== origBody);
    const shownBody = (detailCompareOriginal && hasDiffOrig) ? origBody : savedBody;
    const charLen = shownBody.trim().length;

    return {variants, activeVar, overrideRec, hasDiffOrig, shownBody, charLen, savedChars: savedBody.trim().length};
  }

  function cardTitle(key, label) {
    if (desktop) return '<strong>'+label+'</strong>';
    return '<button class="lj-detail-disclosure" type="button" data-browse-fold="'+key+'" aria-expanded="'+!foldedCards.has(key)+'">'+label+'</button>';
  }

  function inlineProseCardMarkup(e, isAdminNode, simple, prose) {
    const {variants, activeVar, overrideRec, hasDiffOrig, shownBody, charLen} = prose;
    if (isAdminNode && simple && !charLen) return '';

    const variantSelect = variants.length > 1
      ? `<select class="lj-inline-variant-select" data-browse-variant aria-label="切换正文槽位">${variants.map(v => `<option value="${esc(v.slotKey)}" ${v.slotKey === activeVar?.slotKey ? 'selected' : ''}>${esc(v.title + (v.calendarSegmentId ? ' · ' + v.label : ''))}</option>`).join('')}</select>`
      : '';

    const proseEnabled = readPlaceState(ui.bridge).livingJapanSettings?.placeSwitches?.[e.id] !== false;
    const toggle = !isAdminNode && (prose.savedChars || !proseEnabled)
      ? `<button type="button" class="lj-button lj-mini-act" data-action="browse-own-body-switch" data-id="${esc(e.id)}" aria-label="${proseEnabled ? '暂停' : '恢复'}常驻正文">${proseEnabled ? '暂停' : '恢复'}</button>` : '';

    const compareBtn = hasDiffOrig
      ? `<button type="button" class="lj-button lj-mini-act${detailCompareOriginal ? ' lj-nav-back-accent' : ''}" data-action="browse-compare-orig" aria-pressed="${detailCompareOriginal}">${detailCompareOriginal ? '返回当前稿' : '对照原文'}</button>`
      : '';
    const restoreOrigBtn = hasDiffOrig && activeVar && !ui.state.castPlacePick && !ui.state.castScopePick
      ? `<button type="button" class="lj-button lj-mini-act" data-action="browse-restore-prose" data-id="${esc(e.id)}" data-slot-key="${esc(activeVar.slotKey)}" title="移除本地修改稿，一键恢复地区包原厂正文">恢复原厂</button>`
      : '';
    const editProseBtn = !simple && !e.browseOnly
      ? `<button type="button" class="lj-button is-accent lj-mini-act" data-action="browse-edit-prose" data-id="${esc(e.id)}" data-slot-key="${esc(activeVar?.slotKey || '')}">${isAdminNode ? (charLen ? '✎ 编辑备注' : '＋写备注') : (charLen ? '✎ 编辑正文' : '＋撰写正文')}</button>`
      : '';
    const newSlotBtn = !simple && !isAdminNode && !e.browseOnly && charLen > 0
      ? `<button type="button" class="lj-button lj-mini-act" data-action="browse-new" data-id="${esc(e.id)}" title="为本地点增加一份额外独立正文空位">＋空位</button>`
      : '';

    const localBody = ui.bridge.session.runtime.readPlaceData?.().placeBodyOverrides?.[e.id]?.main?.body;
    const statusPill = placeProsePill(ui.engine.data, activeVar?.packageId, shownBody, {
      draft: Boolean(overrideRec), original: detailCompareOriginal && hasDiffOrig, localBody,
    }) + placeProseDrawer(ui.engine.data,activeVar?.packageId,localBody,e.id);

    const readonlyBanner = (ui.state.castPlacePick || ui.state.castScopePick) && charLen
      ? `<div class="lj-focus-readonly-prose-banner">📌 只读独立长正文：仅供你挑点参考，不会发给选址 AI；日常聊天走到此处时才会激活</div>`
      : '';

    // LJ-R75-PLACE-READING: 保留零项卡头与操作，优先给已有资料留空间。
    const bodyHTML = charLen
      ? `${readonlyBanner}<div class="lj-inline-prose-body" tabindex="0">${esc(shownBody)}</div>`
      : '';

    return `<section class="lj-detail-card lj-inline-prose-card${foldedCards.has('body') ? ' is-browse-folded' : ''}${proseEnabled ? '' : ' is-paused'}"><header class="lj-detail-card-head"><div class="lj-detail-card-title">${cardTitle('body',isAdminNode ? '地区备注（仅供自查，不发给 AI）' : '常驻正文')}${statusPill}${variantSelect}</div><div class="lj-detail-card-tools">${toggle}${compareBtn}${restoreOrigBtn}${editProseBtn}${newSlotBtn}</div></header>${bodyHTML}</section>`;
  }

  function detailIdentity(e) {
    const {originalName, aliases, fullTriggers} = placeIdentityInfo(e, null, ui.engine.data);
    const shown = new Set([e.name || e.label, ...aliases]);
    const extra = [...new Set(fullTriggers)].filter(term => !shown.has(term));
    const fields = [['别名', aliases.join('、')], ['额外触发', extra.join('、')], ['原名', originalName]].filter(([, value]) => value);
    return fields.length ? '<dl class="lj-detail-ident-grid">' + fields.map(([key, value]) => `<dt>${key}</dt><dd>${esc(value)}${key==='原名'?' <small>仅供对照</small>':''}</dd>`).join('') + '</dl>' : '';
  }

  function setDesktopLedger(markup) {
    if (!desktop) return;
    const strip = $('#loc10DetailHead .lj-detail-ledger-strip');
    $('#loc10DetailHead .lj-heading-tools')?.remove();
    strip.innerHTML = markup;
    strip.hidden = !markup;
  }

  // Unified solid-washi direct-read detail (replaces floating reader popup inside Region).
  function detail(e, trails, deletable, canMap) {
    const inGroup=Boolean(ui.state.regionGroupView);
    const inlineDetail = desktop && !inGroup ? '' : ' data-browse-detail';
    const isAdminNode = e?.isAdministrative || e?.type === '行政区' || Boolean(e?.browseOnly);
    const links = detailPathMarkup(trails);
    if (desktop) $('#loc10DetailHead .lj-detail-path').innerHTML = links;
    const location = !desktop && links ? `<nav class="lj-detail-path" aria-label="上级路径">${links}</nav>` : '';
    const placeLabel = esc(e.name || e.label || e.id);
    const heading = (jumps = '') => desktop ? '' : `<header class="lj-mobile-detail-head"><h3 title="${placeLabel}">${placeLabel}</h3>${scopeToggleMarkup(e)}<nav class="lj-detail-quick-nav" aria-label="跳到详情分区">${jumps}</nav><button type="button" class="lj-detail-close-top" data-action="browse-collapse-detail">收起 ▴</button></header>`;
    const closeBottom = desktop ? '' : `<button type="button" class="lj-detail-close-bottom" data-action="browse-collapse-detail">▴ 收起详情</button>`;

    const relatedCard = inGroup?'':`<details class="lj-detail-card lj-browse-related" data-browse-related ${relatedOpen ? 'open' : ''}><summary>相关地点</summary><div class="lj-related-panel"></div></details>`;

    if (e.browseOnly) {
      setDesktopLedger('');
      const browseIntro = cleanSummaryText(e, summarize(e, { selected: true }).text)
        || (e.kind === 'browse-unassigned' ? '独立地点和原上级暂未载入的地点。' : '按地理分区与行政归属逐层浏览。');
      return `<article class="lj-detail"${inlineDetail}>${heading()}${location}<p class="lj-meta">${esc(browseIntro)}</p><div class="lj-inline lj-detail-actions">${favoriteButton(e)}</div>${relatedCard}${closeBottom}</article>`;
    }

    const simple = interfaceMode(ui) === 'simple';
    const editLabel = isAdminNode && !boardContainerLevel(e.typeId) ? '✎ 地区资料' : '✎ 编辑资料';
    const editBtn = (!simple || e.unassigned) ? button(editLabel, 'browse-edit',
      `data-id="${esc(e.id)}"${e.unassigned ? ' data-unassigned-edit' : ''}`) : '';
    const deleteBtn = !simple && deletable ? button('删除点位', 'browse-delete', `data-id="${esc(e.id)}" class="is-danger" title="永久删除此自建点位"`) : '';
    const mapJumpBtn = `<button type="button" class="lj-button lj-cross-jump-btn" data-action="browse-map" data-id="${esc(e.id)}" aria-disabled="${!canMap}" title="${canMap ? '在地图上查看此处' : '暂无地图位置'}">${jumpLabel('region','map','地图定位')}${canMap ? '' : ' <span aria-hidden="true">?</span>'}</button>`;

    const prose = currentProse(e);
    const entries = listPlaceExclusiveEntries(ui, e);
    const localSettings = readPlaceState(ui.bridge).livingJapanSettings;
    const reading = {...ui.reader.proseStats(e), pausedBindings:0, hidden:isHiddenPlace(e,localSettings?.hiddenPlaceIds,ui.engine.data),
      bodyPaused:localSettings?.placeSwitches?.[e.id]===false};
    const hasIndependent = Boolean(prose.savedChars || reading?.hasProse) &&
      localSettings?.placeSwitches?.[e.id]!==false;
    const placeInfo=!isAdminNode && ui.materialEditor.placeInfo(e);
    const plan=placeInfo && placeBindingPlan(e,ui.engine.data,placeInfo.bindings,hasIndependent,ui.engine.normalizeSettings(localSettings));
    const commonCount=plan ? plan.manual.length+Number(Boolean(plan.sourceId)) : 0;

    const placement = e.unassigned ? '<p class="lj-meta">' + esc(unassignedPlaceLabel(e.unassigned)) + '</p>' : '';
    const summaryText = cleanSummaryText(e, summarize(e, { selected: isAdminNode }).text);
    const draftSeal = originBadge(e,isPersonalPlace(e));
    const typeTag = esc(e.displayType || e.type || '地点');
    const selecting=Boolean(ui.state.regionGroupView?.borrowed);
    const master = selecting ? '' : hiddenButton(e);
    const placeTools = !selecting && !isAdminNode ? `<div class="lj-heading-tools">${favoriteButton(e,true,reading)}${editBtn}${master}</div>` : '';
    const paperTagHtml = !isAdminNode
      ? `<section class="lj-detail-paper-tag" data-detail-summary-card aria-label="一句话介绍与标签">` +
        `<div class="lj-paper-tag-head"><span class="lj-cat-tag">${typeTag}</span>${draftSeal}${desktop?'':placeTools}</div>` +
        (summaryText
          ? `<p class="lj-detail-summary">${esc(summaryText)}</p>`
          : '') +
        `</section>`
      : (isAdminNode && summaryText
        ? `<section class="lj-detail-paper-tag" data-detail-summary-card aria-label="行政区概况">` +
          `<div class="lj-paper-tag-head"><span class="lj-cat-tag">${typeTag}</span>${draftSeal}</div>` +
          `<p class="lj-detail-summary">${esc(summaryText)}</p>` +
          `</section>`
        : (summaryText ? `<p class="lj-detail-summary">${esc(summaryText)}</p>` : ''));

    const focusConfirmBtn = (!isAdminNode && !e.browseOnly && ui.state.castPlacePick)
      ? `<button type="button" class="lj-button primary" data-action="browse-cast-confirm-place" data-id="${esc(e.id)}">✓ 选定此地点并带回原步骤</button>`
      : '';
    const actionsBar = inGroup ? (!selecting && isAdminNode && editBtn?'<div class="lj-inline lj-detail-actions">'+editBtn+'</div>':'') :
      `<div class="lj-inline lj-detail-actions">${focusConfirmBtn}${button('＋追加名称', 'browse-append', `data-id="${esc(e.id)}" class="lj-button is-accent"`)}${mapJumpBtn}${areaDrawButton(e)}${isAdminNode ? editBtn+favoriteButton(e)+(desktop?'':master) : ''}${deleteBtn}</div>`;
    const bindingsCard = !isAdminNode ? bindingsCardMarkup(e, simple, hasIndependent,{regionIds:previewRegionIds(e,ui.engine.data),reading},plan) : '';
    const weatherInfo=(isAdminNode ? weatherSummary(areaWeather(ui.engine.data,e)) : '')+(inGroup?'':regionGroupLinks(ui.engine.data,e));
    const adminKey = adminPauseKey(e);
    const adminEnabled = adminKey && ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings).groups[adminKey] !== false;
    const adminSwitch = adminKey ? `<button type="button" class="lj-button" data-action="browse-admin-switch" data-id="${esc(e.id)}" aria-pressed="${adminEnabled}">${board ? '本区域' : '本行政区'}地点正文与专属词条 · ${adminEnabled ? '已开启' : '已暂停'}</button>` : '';
    const proseCard = inlineProseCardMarkup(e, isAdminNode, simple, prose);
    const exclusiveCard = renderPlaceExclusiveSection(ui, e, {context:'detail', simple, entries, compact:!desktop,
  heading:cardTitle('exclusive','专属切片'), cardFolded:foldedCards.has('exclusive')});
    const jump = (target, label, count, title, card, paused=false) => card
      ? `<button type="button" data-ledger-target="${target}" class="${reading.hidden||paused?'is-inactive':count?'has-content':''}" title="${esc(title)}">${label} ${count}</button>`
      : `<span>${label} ${count}</span>`;
    const offCount = entries.filter(entry => entry.enabled === false).length;
    const offBindings=reading.pausedBindings || 0;
    const commonOn=commonCount-offBindings;
    const jumps = (reading.hidden ? '<span class="lj-hidden-hint">已隐藏 · 仍可定位，本处不带出</span>' : '') + [
      jump('lj-inline-prose-card', '常驻', reading.proseCount || 0, proseTitle(reading), proseCard,reading.bodyPaused),
      jump('lj-exclusive-card', '专属', offCount ? (entries.length-offCount)+'/'+entries.length : entries.length, exclusiveTitle(reading), exclusiveCard,offCount>0 && offCount===entries.length),
      jump('lj-detail-bindings-card', '通用词条', offBindings ? commonOn+'/'+commonCount : commonCount,
        offBindings?'通用词条 · 开启 '+commonOn+' 项，共 '+commonCount+' 项':'查看通用词条', bindingsCard,offBindings>0 && !commonOn),
    ].join('');
    setDesktopLedger(jumps);
    if (desktop && (placeTools || master)) {
      $('#loc10DetailHead .lj-detail-ledger-strip').insertAdjacentHTML('beforebegin',placeTools || '<div class="lj-heading-tools">'+master+'</div>');
    }

    return `<article class="lj-detail lj-solid-washi-detail${reading.hidden?' is-place-hidden':''}"${inlineDetail}>${heading(jumps)}${location}${paperTagHtml}${detailIdentity(e)}${placement}${weatherInfo}${actionsBar}${adminSwitch}${proseCard}${exclusiveCard}${bindingsCard}${relatedCard}${closeBottom}</article>`;
  }

  async function showSelectedDetail(ticket = request, context = pathIds) {
    const id = selectedId;
    const resolved = await resolveNode(id);
    if (ticket !== request || id !== selectedId) return;
    let e = resolved || known(id);
    if ((!resolved && e?.userCreated && !Object.hasOwn(ui.bridge.store.read().placeEdits?.created || {}, id)) ||
        (e && !playerAdultVisibility(ui).acceptsPlace(e))) {
      nodes.delete(id);
      selectedId = null;
      if (ui.state.selectedId === id) { ui.state.selected = null; ui.state.selectedId = null; }
      if (!desktop) list?.querySelectorAll('[data-browse-detail]').forEach(node => node.remove());
      emptyDetail();
      return;
    }
    if (!e) return;
    if (lastDetailEntityId !== e.id) {
      foldedCards.clear();
      lastDetailEntityId = e.id;
      detailVariantKey = '';
      detailCompareOriginal = false;
    }
    const trailsPromise = catalog.ancestorPaths(id, { pathIds: context, directory: true });
    if (!e.browseOnly) {
      const pkgIds = ui.reader.packageIds(e);
      await Promise.all([
        pkgIds.length ? ui.bridge.session.ensureBodies?.(pkgIds) : null,
        ui.bridge.session.ensureSummaries?.([e]),
      ]);
      e = await resolveNode(id) || known(id) || e;
    }
    // LJ-4.3-PLACE-LOCATE: only a usable anchor or boundary enables the map jump.
    const mapped = board ? (board.maps?.length ? board.maps : [{id:board.id+'/blank'}]).some(sheet => positionOnSheet(e.coordinates, sheet))
      : navigationCoordinates(e) || e.adminReferenceBounds ||
      isLivingArea(e) && catalog.hasLivingAreaBoundaryPart?.(e) || catalog.district?.(e.id);
    const [trails, deletable, boundary] = await Promise.all([trailsPromise, canDeletePersonalPlace(ui, id),
      !board && !mapped && e.isAdministrative ? catalog.adminBoundary?.(e.id) : null]);
    const canMap = Boolean(mapped || boundary);
    if (ticket !== request || id !== selectedId) return;
    if (desktop) {
      $('#loc10DetailName').textContent = e.name || e.label;
      $('#loc10DetailHead [data-browse-scope-toggle]')?.remove();
      $('#loc10DetailName').insertAdjacentHTML('afterend', scopeToggleMarkup(e));
      const numBadge = interfaceMode(ui) !== 'simple' && !e.browseOnly && isPlaceNumber(e.id) ? `#${e.id}` : '';
      $('#loc10DetailKind').textContent = numBadge;
      setDesktopDetailContent(detail(e, trails, deletable, canMap));
      const rowNode = list.querySelector(`[data-entity-row="${CSS.escape(id)}"]`);
      if (rowNode && !bulk.active && !ui.state.regionGroupView) {
        const updatedHTML = row(e);
        const temp = document.createElement('ul');
        temp.innerHTML = updatedHTML;
        if (temp.firstElementChild) rowNode.replaceWith(temp.firstElementChild);
      }
    } else {
      const scrollTop = scroll?.scrollTop, rowNode = $(`[data-entity-row="${CSS.escape(id)}"]`, list);
      list.querySelectorAll('[data-browse-detail]').forEach(node => node.remove());
      if (rowNode) {
        if (!bulk.active && !ui.state.regionGroupView) {
          const temp = document.createElement('ul');
          temp.innerHTML = row(e);
          if (temp.firstElementChild) {
            rowNode.replaceWith(temp.firstElementChild);
          }
        }
        const liveRow = $(`[data-entity-row="${CSS.escape(id)}"]`, list);
        if (liveRow) liveRow.insertAdjacentHTML('afterend', detail(e, trails, deletable, canMap));
      }
      if (scroll) scroll.scrollTop = scrollTop;
    }
    const marks=new Map();
    for(const btn of root.querySelectorAll('[data-ledger-target]')){
      const key=btn.dataset.ledgerTarget,value=btn.className+btn.textContent;
      const previous=lastLedger?.id===e.id && lastLedger.marks.get(key);
      if(previous && previous!==value)showChange(btn);
      marks.set(key,value);
    }
    lastLedger={id:e.id,marks};
    mountRelated(e);
    list.querySelectorAll('[data-entity-row]').forEach(n => n.classList.toggle('selected', n.dataset.entityRow === id));
    const syncBar = list.querySelector('[data-map-sync-bar]');
    if (syncBar && ui.state.selected?.id === id) syncBar.remove();
  }

  function revealRow(id) {
    if (!scroll?.clientHeight) return;
    const rowEl = list.querySelector(`[data-entity-row="${CSS.escape(id)}"]`);
    if (!rowEl) return;
    const box = scroll.getBoundingClientRect(), item = rowEl.getBoundingClientRect();
    const scale = box.height / scroll.offsetHeight;
    if (!scale) return;
    const topPos = (item.top - box.top) / scale - scroll.clientTop;
    // LJ-R75-PLACE-REVEAL: 竖版让选中行和第一组操作一起入屏，放不下时保留行首。
    const detail = !desktop && rowEl.nextElementSibling?.matches('[data-browse-detail]') ? rowEl.nextElementSibling : null;
    const actions = detail?.querySelector('.lj-detail-actions') ?? detail?.querySelector('.lj-detail-paper-tag') ?? detail?.querySelector('.lj-mobile-detail-head');
    const end = actions?.getBoundingClientRect().bottom ?? item.bottom;
    const bottomPos = (end - box.top) / scale - scroll.clientTop - scroll.clientHeight;
    if (topPos < 0) scroll.scrollTop += topPos;
    else if (bottomPos > 0) scroll.scrollTop += Math.min(topPos, bottomPos);
    if (detail) rememberScroll();
  }

  async function select(id, context = pathIds, { reveal = false, skipEditorGuard = false } = {}) {
    if (!skipEditorGuard && !(await leaveEditorIfOpen(id))) return false;
    await initialize(); const ticket = ++locateRequest;
    const e = await resolveNode(id); if (!e || ticket !== locateRequest || !playerAdultVisibility(ui).acceptsPlace(e)) return false;
    if (ui.state.regionGroupView && id!==selectedId && desktop) $('#loc10DetailBody').scrollTop=0;
    selectedId = e.id; remember(); if (!e.browseOnly && !ui.state.regionGroupView) { ui.state.selected = e; ui.state.selectedId = e.id; }
    if (ticket !== locateRequest) return false;
    await showSelectedDetail(request, ui.state.regionGroupView ? [] : context);
    if (reveal && ticket === locateRequest && selectedId === id) {
      if (desktop) revealRow(id);
      else requestAnimationFrame(() => {
        // 跨页返回条在定位成功后才加入，按最终列表高度滚动。
        if (activeLayout && ui.state.page === 'region' && ticket === locateRequest && selectedId === id && !ui.state.placeEditor) revealRow(id);
      });
    }
    return ticket === locateRequest && selectedId === e.id;
  }

  async function enter(id, startOffset = 0, { closeReader = true, pathIds: context = pathIds, keepSearch = false, skipEditorGuard = false } = {}) {
    if (!skipEditorGuard && closeReader && !(await leaveEditorIfOpen(null))) return false;
    await initialize(); const ticket = ++locateRequest;
    if (closeReader && !(await ui.reader.close())) return false;
    if (ticket !== locateRequest) return false;
    stopPending();
    const e = await resolveNode(id); if (!e && id !== top) return false;
    const path = await catalog.navigationPath(e?.id || id, { pathIds: context });
    if (ticket !== locateRequest) return false;
    if (ui.state.regionGroupView?.only) await groups.only(false);
    if (linkedRows) ui.clearLinkedPlaces();
    const nextPath = path.map(node => node.id);
    const ascending = closeReader && !query && nextPath.length <= pathIds.length && nextPath.every((part, i) => part === pathIds[i]);
    const positionKey = ids => JSON.stringify([regionOrder, proseFilter, packFilter, ids]);
    const previous = ascending ? (current === (e?.id || id) ? snapshot() : directoryPositions.get(positionKey(nextPath))) : null;
    if (closeReader && !query) directoryPositions.set(positionKey(pathIds), snapshot());
    if (keepSearch && query) history.follow(snapshot());
    if (e?.regionCode) ui.state.regionCode = e.regionCode;
    current = e?.id || id; pathIds = nextPath; offset = previous?.offset ?? startOffset; categoryId = ''; query = ''; search.value = ''; restoreScroll = previous?.scrollTop ?? 0; selectedId = previous?.selectedId ?? null;
    for (const a of path) if (hasTreeAdminSublevel(a) || isTreeAdminEntry(a)) expanded.add(a.id);
    $('#regionDrawer')?.setAttribute('hidden', ''); await render({ path }); return ticket === locateRequest;
  }

  async function restore(snap) {
    await initialize(); ++locateRequest;
    stopPending();
    if (!snap) snap = { ...ui.state.browser, query: '', scrollTop: 0 };
    ({ current, offset, selectedId } = snap);
    proseFilter = snap.modified ? 'modified' : snap.proseFilter || 'all';
    regionOrder = snap.regionOrder || regionOrder;
    packFilter = snap.packFilter || '';
    pathIds = snap.pathIds || []; query = snap.query || ''; categoryId = query ? snap.categoryId || '' : ''; search.value = query; restoreScroll = snap.scrollTop || 0;
    if (snap.regionCode) ui.state.regionCode = snap.regionCode;
    await render({ cachedSearch: true }); if (selectedId) await select(selectedId, pathIds, { skipEditorGuard: true });
  }

  async function followLocation(id, context = pathIds) {
    if (!(await leaveEditorIfOpen(id))) return;
    await initialize(); const ticket = ++locateRequest;
    if (!(await ui.reader.close()) || ticket !== locateRequest) return;
    stopPending();
    const results = query ? { ...snapshot(), selectedId: id } : null;
    const entity = await resolveNode(id); if (!entity || ticket !== locateRequest) return;
    const location = await catalog.browseLocation(entity, { pageSize: 48, entityIds: activeEntityFilterIds(), pathIds: context, favoriteIds: favoriteIds(), regionOrder, regionFilter:regionFilter() });
    if (ticket !== locateRequest || !locationFound(location)) return;
    if (results) history.follow(results);
    if (await enter(location.parentId, location.offset, { closeReader: false, pathIds: location.pathIds, skipEditorGuard: true })) {
      await select(location.entryId, location.pathIds, { reveal: true, skipEditorGuard: true });
    }
  }

  function locationFound(location, silentNotFound = false) { if (location.status === 'found') return true; if (!silentNotFound) ui.notify(location.status === 'filtered' ? '此点位不在当前筛选结果中。' : '此点位的目录归属尚未确认。'); return false; }

  const root = $(desktop ? '#ljLocationsPage' : '[data-page-root="region"]');
  const groups=ui.regionGroups=mountRegionGroups(ui,root,{
    readDirectory:snapshot,
    // LJ-PILOT-BORROW · 临时管理组合，收好原目录、筛选、折叠和阅读位置。
    async keepDirectory(){
      await initialize();
      stopPending();
      const origin=snapshot();
      const opened=[...expanded],folded=[...foldedCards],offsets=[...treeOffsets],positions=[...directoryPositions];
      const original={history,detailVariantKey,detailCompareOriginal,lastDetailEntityId,firstBranch,treeTop:tree.scrollTop};
      const drawer=$('#regionDrawer'),drawerOpen=drawer && !drawer.hidden;
      if(drawer)drawer.hidden=true;
      history=createBrowseHistory();
      return {origin,restore(){
        stopPending();
        ({history,detailVariantKey,detailCompareOriginal,lastDetailEntityId,firstBranch}=original);
        for(const [set,values] of [[expanded,opened],[foldedCards,folded]]){set.clear();for(const v of values)set.add(v);}
        for(const [map,entries] of [[treeOffsets,offsets],[directoryPositions,positions]]){map.clear();for(const [k,v] of entries)map.set(k,v);}
        if(drawer)drawer.hidden=!drawerOpen;
        return ()=>{tree.scrollTop=original.treeTop;};
      }};
    },
    showDirectory:restore,
    async beforeOpen(){
      if (bulk.active || !await leaveEditorIfOpen() || !await ui.reader.close()) return false;
      await initialize();
      remember();
      stopPending();
      $('#regionDrawer')?.setAttribute('hidden','');
      return true;
    },
    leaveMember:()=>leaveEditorIfOpen(),
    async showMembers(group,view,{reveal=false}={}){
      const ticket=++request, visibility=playerAdultVisibility(ui);
      const ids=group.memberIds, limit=48;
      view.offset=Math.max(0,Math.min(view.offset || 0,Math.floor((ids.length-1)/limit)*limit));
      const batch=ids.slice(view.offset,view.offset+limit);
      selectedId=view.selectedId=batch.includes(view.selectedId)?view.selectedId:null;
      list.removeAttribute('data-search-results');
      list.replaceChildren();
      if(!selectedId)emptyDetail();
      renderCrumbBar(desktop?'loc10ListHead':'regionCrumb','members:'+view.id,
        '<button type="button" class="lj-button lj-nav-back-accent" data-rg="only">← 返回目录</button><span>已勾成员 · '+ids.length+' 处</span>',true);
      const head=crumbBars.get(desktop?'loc10ListHead':'regionCrumb');
      head.filters?.replaceChildren();
      head.capsule.hidden=true;
      if(categoryStrip)categoryStrip.hidden=true;
      void renderTree(ticket);
      const live=()=>ticket===request && activeLayout && ui.state.regionGroupView===view && view.only;
      const members=await Promise.all(batch.map(resolveNode));
      if(!live())return;
      const loaded=members.filter(e=>e && visibility.acceptsPlace(e));
      await ui.bridge.session.ensureSummaries?.(loaded);
      if(!live())return;
      const html=members.map((entity,index)=>{
        if(entity && visibility.acceptsPlace(entity))return row(entity);
        const label=entity?'该成员不可见':regionMember(ui.engine.data,batch[index]).path;
        return '<li class="lj-rg-missing">'+(entity?'':groups.checkbox(regionMember(ui.engine.data,batch[index])))+'<span>'+esc(label)+'</span>'+(entity?'':'<small>未载入</small>')+'</li>';
      }).join('');
      list.insertAdjacentHTML('beforeend',html || '<li class="lj-empty">缺少成员，暂不按地区自动带出</li>');
      if (ids.length>limit) list.insertAdjacentHTML('beforeend',
        `<li class="lj-inline lj-browse-pages"><span>${view.offset+1}–${view.offset+batch.length} / ${ids.length}</span>
          <button type="button" class="lj-button" data-rg="prev" ${view.offset?'':'disabled'}>上一页</button>
          <button type="button" class="lj-button" data-rg="next" ${view.offset+limit<ids.length?'':'disabled'}>下一页</button></li>`);
      paintMemberPaths(list,ui);
      if (selectedId) await showSelectedDetail(ticket,[]);
      if (!live()) return;
      scroll.scrollTop=view.detailTop || 0;
      if (desktop) $('#loc10DetailBody').scrollTop=view.readTop || 0;
      // LJ-PILOT-MEMBER-REVEAL · 只在主动点「只看已勾」时带入原选中行，重绘与返回沿用阅读位置。
      if (reveal && selectedId) {
        const target = selectedId;
        requestAnimationFrame(() => {
          if (live() && selectedId === target) revealRow(target);
        });
      }
    },
    async returnToTree(memberId){
      const saved=ui.state.browser;
      await restore(memberId?{...saved,selectedId:memberId}:saved);
    },
    async locateMember(id,name,inside=false){
      if(inside)return followLocation(id,[]);
      const view=ui.state.regionGroupView, browser=ui.state.browser, linked=ui.state.linkedMaterial;
      const focus=ui.state.selected, focusId=ui.state.selectedId;
      const node=await resolveNode(id);
      if (!node) {ui.notify('此地区尚未载入');return false;}
      if (view!==ui.state.regionGroupView || !await locate(node,{pathIds:[],exitGroup:true})) return false;
      ui.state.regionGroupReturn={id:view.id,label:'← 返回地区组合 · '+name,view,browser,linked,focus,focusId};
      ui.renderContextReturn?.();
      return true;
    }
  });
  // LJ-R79-GROUP-CALENDAR
  groups.selectedPlace=()=>{
    const id=ui.state.page==='region' && ui.state.regionGroupView?.selectedId;
    const place=id && id===selectedId && known(id);
    return place && !place.browseOnly && playerAdultVisibility(ui).acceptsPlace(place) ? place : null;
  };
  groups.returnFromMember=async()=>{
    const {view,browser,linked,focus,focusId}=ui.state.regionGroupReturn;
    if (!await leaveEditorIfOpen() || !await ui.reader.close()) return false;
    stopPending();
    ui.state.browser=browser;
    ui.state.selected=focus;ui.state.selectedId=focusId;
    if (linked) ui.state.linkedMaterial=linked;
    if (browser?.regionCode) ui.state.regionCode=browser.regionCode;
    await activateLayout();
    delete ui.state.regionGroupReturn;
    ui.state.regionGroupView=view;
    groups.render(true);
    if(!view.only)await restore(view.directory);
    return true;
  };
  ui.openRegionGroups=groups.open;
  // LJ-R72-REFERENCE-RETURN: reuse the region list and the material scope filter.
  ui.showPlaceReferences=async (id,kind)=>{
    const entity=known(id) || await resolveNode(id);
    if (!entity) return false;
    const name=entity.name || entity.label || id;
    if (kind==='groups') return groups.open('',{id,name});
    const draft=ui.state.placeEditor, returnSnap=snapshot();
    if (draft) ui.state.placeMaterialReturn={draft};
    const ok=await ui.locateMaterialNode('layer:TN',{keepPlaceDraft:!!draft,weatherArea:{memberId:id,name,role:kind==='folders'?'folder':'subject'}});
    if (draft) {
      if (!ok) delete ui.state.placeMaterialReturn;
    } else if (ok) ui.pushContextReturn?.({
      sourcePage:'region',activeOnPage:'package',label:'返回地点「'+name+'」',targetName:name,
      onReturn:async()=>{if(!await ui.showPage('region'))return false;await restore(returnSnap);return true;}
    });
    return ok;
  };
  // LJ-R45-EXCLUSIVE-CARDS: update the directory badge and detail without replacing a place draft.
  ui.refreshExclusivePlace = async entity => {
    if (!entity?.id) return;
    const id = catalog.browseEntryId(entity) || entity.id;
    if (selectedId === entity.id || selectedId === id) {
      await showSelectedDetail(request, pathIds);
    } else if (!bulk.active) {
      for (const visibleId of new Set([id, entity.id])) {
        const item = list.querySelector(`[data-entity-row="${CSS.escape(visibleId)}"]`);
        if (item) item.outerHTML = row(known(visibleId) || entity);
      }
    }
  };
  root?.addEventListener('change', async event => {
    if (event.target.matches('[data-scope-category]')) {
      const wrap = event.target.closest('[data-browse-scope-checklist]');
      const visible = new Set([...wrap.querySelectorAll('[data-cast-scope-checkbox]')].map(box => box.dataset.castScopeCheckbox));
      const ids = categoryScopeIds(ui.state.castScopePick?.scopeIndex?.groups || [], visible, event.target.value);
      event.target.value = '';
      ui.bridge?.toggleCastScopePickIds?.(ids, 'add');
      return;
    }
    const scopeBox = event.target.closest('input[data-cast-scope-checkbox]');
    if (scopeBox) {
      const sid = scopeBox.dataset.castScopeCheckbox;
      if (sid) ui.bridge?.toggleCastScopePickIds?.([sid], scopeBox.checked ? 'add' : 'remove');
      return;
    }
    const scopeSortSel = event.target.closest('select[data-browse-scope-sort]');
    if (scopeSortSel) {
      browseScopeSortMode = scopeSortSel.value || 'default';
      const wrap = list?.querySelector('[data-browse-scope-checklist]');
      if (wrap) wrap.outerHTML = renderCastScopeQuickChecklistMarkup();
      return;
    }
    const sel = event.target.closest('select[data-browse-variant]');
    if (!sel) return;
    detailVariantKey = sel.value;
    detailCompareOriginal = false;
    await showSelectedDetail(request, pathIds);
  });

  async function collapseDetail() {
    const id = selectedId;
    if (!id || !(await leaveEditorIfOpen(null)) || selectedId !== id) return;
    selectedId = null;
    list.querySelector('[data-browse-detail]')?.remove();
    const row = list.querySelector(`[data-entity-row="${CSS.escape(id)}"]`);
    row?.classList.remove('selected');
    row?.querySelector('.lj-namebutton')?.focus({preventScroll:true});
    row?.scrollIntoView({block:'nearest',behavior:'smooth'});
    remember();
  }

  root?.addEventListener('click', async event => {
    const edition = event.target.closest('[data-prose-preview],[data-prose-use]');
    if (edition) {
      try {
        await handleProseEdition(ui,edition,async (id,key)=>{
          await ui.bridge.session.runtime.choosePlaceProseSource(id,key);
          detailCompareOriginal = false;
          await showSelectedDetail(request,pathIds);
        });
      } catch(error) { ui.notify(error.message,'error'); }
      return;
    }
    if (toggleExclusiveProse(ui,event)) return;
    const exBtn = event.target.closest('[data-exclusive-action]');
    if (exBtn) {
      const targetEntity = selectedId ? (await resolveNode(selectedId) || known(selectedId)) : null;
      try {
        const refresh = () => ui.refreshExclusivePlace(targetEntity);
        const updated = await handlePlaceExclusiveAction(ui, exBtn, targetEntity, {onAfterSave: refresh});
        if (updated) await refresh();
      } catch (error) { ui.notify(error.message || String(error), 'error'); }
      return;
    }
    const n = event.target.closest('button'); if (!n || n.closest('.lj-rg-edit,[data-rg]')) return;
    try {
      if (n.disabled) return;
      if (n.dataset.scopeBatch) {
        const wrap = n.closest('[data-browse-scope-checklist]');
        ui.bridge?.toggleCastScopePickIds?.([...wrap.querySelectorAll('[data-cast-scope-checkbox]')].map(box => box.dataset.castScopeCheckbox), n.dataset.scopeBatch);
        return;
      }
      if (n.dataset.browseScopeToggle) {
        ui.bridge?.toggleCastScopePickIds?.([n.dataset.browseScopeToggle], 'toggle');
        return;
      }
      if (n.dataset.browseFold) {
        const folded = n.closest('section').classList.toggle('is-browse-folded');
        if (folded) foldedCards.add(n.dataset.browseFold); else foldedCards.delete(n.dataset.browseFold);
        n.setAttribute('aria-expanded',String(!folded));
        return;
      }
      if (n.dataset.action === 'browse-collapse-detail') { await collapseDetail(); return; }
      if (n.dataset.relatedAction) {
        await related.act(n, row => followLocation(row.id), row => ui.append(row, n));
        return;
      }
      if (n.dataset.ledgerTarget) {
        const card = root.querySelector('[data-browse-detail] .' + n.dataset.ledgerTarget);
        card?.querySelector('[data-browse-fold][aria-expanded="false"]')?.click();
        if (card) {
          const viewport = desktop ? $('#loc10DetailBody') : scroll;
          const box = viewport.getBoundingClientRect(), item = card.getBoundingClientRect();
          const scale = box.height / viewport.offsetHeight || 1;
          const pinned = root.querySelector('.lj-mobile-detail-head')?.offsetHeight || 0;
          const inset = pinned + Math.max(8, (viewport.clientHeight - pinned) * 0.16);
          const quiet = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          viewport.scrollBy({top:(item.top - box.top) / scale - inset, behavior:quiet?'instant':'smooth'});
          if (!quiet) card.animate([{outline:'2px solid var(--accent)'},{outline:'2px solid transparent'}],{duration:750});
        }
        return;
      }
      if (n.dataset.bulkAction) { await bulk.act(n.dataset.bulkAction, n.dataset.id); return; }
      if (n.dataset.browseCategory !== undefined) {
        stopPending(); categoryId = n.dataset.browseCategory; query = n.dataset.categoryName; search.value = query;
        offset = 0; restoreScroll = 0; await render(); return;
      }
      if (n.dataset.action === 'browse-sort') {
        regionOrder = regionOrder === 'heat' ? 'name' : 'heat';
        await ui.bridge.store.update(draft => { (draft.livingJapanUIPreferences ||= {}).regionOrder = regionOrder; });
        offset = 0; restoreScroll = 0; treeOffsets.clear();
        await render(); return;
      }
      if(n.dataset.regionOption){
        proseFilter=n.dataset.regionOption;
        offset=0;restoreScroll=0;treeOffsets.clear();
        await render();
        root.querySelector('[data-open-region-filter]')?.focus({preventScroll:true});
        return;
      }
      if (n.hasAttribute('data-open-region-filter')) {
        const menu = $('#lj-region-filters');
        const box = n.getBoundingClientRect();
        menu.style.right = Math.max(6,Math.min(innerWidth-box.right,innerWidth-(menu.classList.contains('has-packs')?308:166)-6)) + 'px';
        menu.style.top = (box.bottom + 4) + 'px';
        menu.style.maxHeight = Math.max(80,innerHeight-box.bottom-10)+'px';
        return;
      }
      if (n.dataset.packFilter !== undefined) {
        const nextPack = n.dataset.packFilter;
        packFilter = packFilter === nextPack ? '' : nextPack;
        offset = 0; restoreScroll = 0;
        await render();
        return;
      }
      const context = n.dataset.path ? JSON.parse(n.dataset.path) : pathIds;
      if (n.dataset.action === 'browse-collapse-tree') {
        const branchId = currentTreeMajorBranchId();
        if (branchId && !expanded.has(branchId)) {
          for (const id of collectTreeBranchIds(branchId)) expanded.add(id);
        } else if (!expanded.size && lastTopTreeIds.length) {
          for (const id of lastTopTreeIds) expanded.add(id);
        } else if (branchId && expanded.has(branchId)) {
          for (const id of collectTreeBranchIds(branchId)) expanded.delete(id);
        } else {
          expanded.clear();
          treeOffsets.clear();
        }
        await renderTree();
        return;
      }
      if (n.dataset.expand) { const id = n.dataset.expand; if (expanded.has(id)) expanded.delete(id); else expanded.add(id); await renderTree(); }
      else if (n.dataset.treeNext || n.dataset.treePrev) { const key = JSON.stringify(context); treeOffsets.set(key, Math.max(0, (treeOffsets.get(key) || 0) + (n.dataset.treeNext ? 64 : -64))); await renderTree(); }
      else if (n.dataset.treeEnter) {
        const id = n.dataset.treeEnter;
        if (!(await leaveEditorIfOpen(null))) return;
        const node = await resolveNode(id) || known(id);
        if (current === id && hasTreeAdminSublevel(node) && expanded.has(id)) {
          expanded.delete(id);
          await renderTree();
          return;
        }
        if (hasTreeAdminSublevel(node)) expanded.add(id);
        if (await enter(id, 0, { pathIds: context, skipEditorGuard: true })) {
          if (desktop) await select(id, context, { skipEditorGuard: true });
        }
      }
      else if (n.dataset.enter) await enter(n.dataset.enter, 0, { pathIds: context, keepSearch: Boolean(n.closest('[data-entity-row]')) });
      else if (n.dataset.result || n.dataset.treeSelect) await followLocation(n.dataset.result || n.dataset.treeSelect, context);
      else if (n.dataset.browseRelatedId) await locate(await resolveNode(n.dataset.browseRelatedId));
      else if (n.dataset.select) {
        if (!desktop && selectedId === n.dataset.select && list.querySelector('[data-browse-detail]')) {
          await collapseDetail();
        } else {
          await select(n.dataset.select, context, { reveal: !desktop });
        }
      }
      else if (n.id === 'openRegionDrawer') {
        $('#regionDrawer').hidden = false;
        crumbBars.get('regionDrawerCrumb')?.scroll.sync();
        await renderTree();
      } else if (n.id === 'closeRegionDrawer') {
        crumbBars.get('regionDrawerCrumb')?.scroll.remember();
        $('#regionDrawer').hidden = true;
      }
      else if (n.dataset.action?.startsWith('browse-')) {
        const action = n.dataset.action, e = n.dataset.id ? await resolveNode(n.dataset.id) : null;
        if (action === 'browse-repin-cast-scopes') {
          const rawSel = ui.state.castScopePick?.selectedIds;
          browseScopePinnedSet = rawSel instanceof Set ? new Set(rawSel) : new Set(rawSel || []);
          const wrap = list?.querySelector('[data-browse-scope-checklist]');
          if (wrap) wrap.outerHTML = renderCastScopeQuickChecklistMarkup();
          return;
        }
        if (action === 'browse-cast-focus-filter') {
          castFocusKindFilter = n.dataset.focusKind || 'all';
          offset = 0;
          restoreScroll = 0;
          await render({ cachedSearch: Boolean(query) });
          return;
        }
        if (action === 'browse-cast-pick-place' && e) {
          if (selectedId === e.id && !e.browseOnly && !admin(e)) {
            await ui.bridge?.completeCastMapPick?.(e);
          } else {
            await select(e.id, context);
            ui.renderContextReturn?.();
          }
          return;
        }
        if (action === 'browse-cast-confirm-place' && e && !e.browseOnly && !admin(e)) {
          await ui.bridge?.completeCastMapPick?.(e);
          return;
        }
        if (action === 'browse-own-body-switch' && e) {
          const settings = ui.engine.normalizeSettings(readPlaceState(ui.bridge).livingJapanSettings);
          settings.placeSwitches[e.id] = settings.placeSwitches[e.id] === false;
          await ui.bridge.session.runtime.saveSettings(settings,[{kind:'place',id:e.id}]);
          if (selectedId === e.id) await showSelectedDetail(request, pathIds);
          return;
        }
        if (action === 'browse-admin-switch' && e) {
          const key = adminPauseKey(e);
          if (!key) return;
          const settings = ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings);
          settings.groups[key] = settings.groups[key] === false;
          await ui.bridge.session.runtime.saveSettings(settings);
          await ui.bridge.session.refresh();
          if (selectedId === e.id) await showSelectedDetail(request, pathIds);
          return;
        }
        if (action === 'browse-clear-linked') {
          if(!await leaveEditorIfOpen(null))return;
          ui.clearLinkedPlaces();
          await render(); return;
        }
        if (action === 'browse-sync-map' && ui.state.selected) { await locate(ui.state.selected); return; }
        if (action === 'browse-clear-modified') { proseFilter = 'all'; offset = 0; restoreScroll = 0; treeOffsets.clear(); await render(); return; }
        if (action === 'browse-reset-filters') { proseFilter = 'all'; packFilter = ''; offset = 0; restoreScroll = 0; await render(); return; }
        if (action === 'browse-restore-prose' && e && !ui.state.castPlacePick && !ui.state.castScopePick) {
          const variants = ui.reader.variantsFor(e);
          const targetVar = variants.find(v => v.slotKey === n.dataset.slotKey) || variants[0];
          if (!targetVar?.packageId) return;
          const confirmed = await ui.ask({
            title: '恢复原厂正文',
            message: `将移除「${e.name || e.label || e.id}」的本地正文修改稿，还原为地区包原厂正文。`,
            choices: [{ id: 'cancel', label: '取消' }, { id: 'restore', label: '恢复原厂', primary: true }],
          });
          if (confirmed === 'restore') {
            await ui.bridge.session.runtime.removeTextOverride(targetVar.packageId, targetVar.calendarSegmentId, { writeTarget: { type: 'personal' } });
            detailCompareOriginal = false;
            await ui.refresh();
            await showSelectedDetail(request, pathIds);
            ui.notify('已恢复地区包原厂正文');
          }
          return;
        }
        if (action === 'browse-area-draw' && e) { await ui.beginLivingAreaDraw({district:e}); return; }
        if (action === 'browse-add') {
          const d=ui.state.placeEditor;
          await ui.addRegionPlace(d?.active && !d.isNew ? d : null,n);
          return;
        }
        if (action === 'browse-edit') await ui.placeEditor.open(e, { tab: 'data' });
        if (action === 'browse-delete' && e) {
          if (!await confirmPersonalPlaceDeletion(ui, e.id)) return;
          n.disabled = true;
          try {
            const deleted = await ui.bridge.session.runtime.deletePlaceEdit(e.id,{writeTarget:{type:'personal'}});
            await ui.returnAfterPlaceDeletion(deleted);
          } finally { n.disabled = false; }
          return;
        }
        if (action === 'browse-edit-prose') await ui.placeEditor.open(e, { tab: 'text', ...(n.dataset.slotKey ? { bodyKey: n.dataset.slotKey } : {}) });
        if (action === 'browse-compare-orig') { detailCompareOriginal = !detailCompareOriginal; await showSelectedDetail(request, pathIds); return; }
        if (action === 'browse-toggle-auto-bind' || action === 'browse-toggle-manual-bind') {
          const entity = selectedId && (await resolveNode(selectedId) || known(selectedId));
          if (entity && await ui.materialEditor.togglePlaceBinding(entity, n.dataset.categoryId, action === 'browse-toggle-auto-bind')) {
            if(linkedRows)await render({cachedSearch:true,preserveList:true});
            else await showSelectedDetail(request,pathIds);
          }
          return;
        }
        if (action === 'browse-jump-material') {
          const nodeId = n.dataset.nodeId, placeName = n.dataset.placeName || '';
          if (nodeId) {
            const returnSnap = snapshot();
            const area=n.hasAttribute('data-weather-area') && (known(selectedId) || await resolveNode(selectedId));
            const ok = await ui.locateMaterialNode(nodeId,area ? {weatherArea:areaWeather(ui.engine.data,area)} :
              n.dataset.preferredRegion ? {preferredRegionId:n.dataset.preferredRegion} : undefined);
            if (ok && ui.state.page === 'package') {
              ui.pushContextReturn?.({
                sourcePage: 'region',
                activeOnPage: 'package',
                label: `返回地区${placeName ? `：${placeName}` : ''}`,
                targetName: placeName,
                note: area ? '查看适用本地区的天气与环境' : '从点位关联词条跳转至此',
                onReturn: async () => { if (!(await ui.showPage('region'))) return false; await restore(returnSnap); return true; },
              });
            }
          }
          return;
        }
        if (action === 'browse-hidden') { n.disabled = true; try { await ui.setPlaceHidden(e, !isHiddenPlace(e, readPlaceState(ui.bridge).livingJapanSettings?.hiddenPlaceIds, ui.engine.data)); } finally { n.disabled = false; } }
        if (action === 'browse-favorite') {
          const compact = n.classList.contains('compact');
          const panel = n.closest('[data-browse-detail]') ? '[data-browse-detail] ' : '.lj-row ';
          const restoreFocus = document.activeElement === n;
          n.disabled = true;
          try { await toggleFavorite(e); } finally { n.disabled = false; }
          const freshBtn = $(`${panel}[data-action="browse-favorite"][data-id="${CSS.escape(e.id)}"]${compact ? '.compact' : ':not(.compact)'}`, root);
          if (freshBtn) flashActionFeedback(freshBtn);
          if (restoreFocus && document.activeElement === document.body) freshBtn?.focus({ preventScroll: true });
        }
        if (action === 'browse-next') { offset += 48; restoreScroll = 0; await render(); }
        if (action === 'browse-prev') { offset = Math.max(0, offset - 48); restoreScroll = 0; await render(); }
        if (action === 'browse-search-next') { offset += 48; restoreScroll = 0; await render({ cachedSearch: true }); }
        if (action === 'browse-search-prev') { offset = Math.max(0, offset - 48); restoreScroll = 0; await render({ cachedSearch: true }); }
        if (action === 'browse-search-back' && await leaveEditorIfOpen(null) && await ui.reader.close()) await restore(history.back());
        if (action === 'browse-input-clear' || action === 'browse-search-origin') await exitSearch();
        if (action === 'browse-search-clear' && await leaveEditorIfOpen(null) && await ui.reader.close()) {
          if (history.hasReturn() && !query) { history.clear(); await restore(snapshot()); }
          else await restore(history.clear());
        }
        if (action === 'browse-retry') await render();
        if (action === 'browse-map') {
          if (n.getAttribute('aria-disabled') === 'true') { ui.notify('暂无地图位置'); return; }
          const returnSnap = snapshot();
          const targetName = e?.name || e?.label || '';
          await ui.selectEntity(e, { showMap: true, locate: true });
          if (ui.state.page === 'map') {
            ui.pushContextReturn?.({
              sourcePage: 'region',
              activeOnPage: 'map',
              label: `返回地区目录：${targetName}`,
              targetName,
              note: '从地区目录定位至此',
              onReturn: async () => { if (!(await ui.showPage('region'))) return false; await restore(returnSnap); return true; },
            });
          }
        }
        if (action === 'browse-read') {
          if (e) await select(e.id, pathIds, { reveal: true });
        }
        if (action === 'browse-body') {
          if (e) {
            const variants = ui.reader.variantsFor(e);
            const targetVar = variants.find(v => v.packageId === n.dataset.package);
            if (targetVar) detailVariantKey = targetVar.slotKey;
            await select(e.id, pathIds);
          }
        }
        if (action === 'browse-append') await ui.append(e, n);
        if (action === 'browse-properties') await ui.placeEditor.open(e, { tab: 'bindings' });
        if (action === 'browse-new') {
          const pkgId = await ui.reader.newSlot(e);
          if (pkgId) {
            await showSelectedDetail(request, pathIds);
            const createdVar = ui.reader.variantsFor(e).find(v => v.packageId === pkgId);
            await ui.placeEditor.open(e, { tab: 'text', ...(createdVar ? { bodyKey: createdVar.slotKey } : {}) });
          }
        }
      }
    } catch (error) { ui.notify(error.message, 'error'); }
  });

  async function exitSearch() {
    if (!(await leaveEditorIfOpen(null)) || !(await ui.reader.close())) return;
    const origin = history.clear();
    search.value = ''; query = ''; categoryId = '';
    await restore(origin || snapshot());
  }

  let timer, composing = false;
  const stopPending = () => { ++request; catalog.cancelSearch?.('browse-search'); clearTimeout(timer); };
  const queryChanged = () => { stopPending(); timer = setTimeout(async () => {
    try {
      await initialize(); const next = search.value.trim();
      if(ui.state.regionGroupView?.only){await groups.only(false);search.value=next;}
      if (!next && query) { await restore(history.clear()); return; }
      if (next && !query) history.begin(snapshot());
      query = next; categoryId = ''; offset = 0; restoreScroll = 0; await render();
    } catch (error) { ui.notify(error.message, 'error'); }
  }, 400); };
  search?.addEventListener('compositionstart', () => { composing = true; stopPending(); });
  search?.addEventListener('compositionend', () => { composing = false; queryChanged(); });
  search?.addEventListener('input', event => { syncInputClear(); if (!composing && !event.isComposing) queryChanged(); });
  search?.addEventListener('keydown', event => {
    if (composing || event.isComposing) return;
    if (event.key === 'ArrowDown') {
      const first = list?.querySelector('li[data-entity-row] .lj-namebutton');
      if (first) { event.preventDefault(); first.focus(); }
    } else if (event.key === 'Escape' && (!clearSearchButton.hidden || history.hasReturn())) {
      event.preventDefault(); void exitSearch();
    }
  });
  list?.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const btn = event.target.closest('li[data-entity-row] .lj-namebutton');
    if (!btn) return;
    const items = [...list.querySelectorAll('li[data-entity-row] .lj-namebutton')];
    const idx = items.indexOf(btn);
    if (idx < 0) return;
    event.preventDefault();
    if (event.key === 'ArrowDown' && idx + 1 < items.length) items[idx + 1].focus();
    else if (event.key === 'ArrowUp') { if (idx > 0) items[idx - 1].focus(); else search?.focus(); }
  });

  async function locate(entity, { openPage = false, children = false, silentNotFound = false, pathIds: context = pathIds, exitGroup = false } = {}) {
    await initialize(); const ticket = ++locateRequest;
    const visibility = playerAdultVisibility(ui);
    if (!entity || ticket !== locateRequest || !visibility.acceptsPlace(entity)) return false;
    if (!exitGroup && !openPage && !children && ui.state.regionGroupView?.selectedId===entity.id) {
      return select(entity.id,[],{reveal:true});
    }
    const container = children ? await resolveNode(catalog.browseEntryId(entity)) : null;
    if (children && !container?.hasChildren) return false;
    const location = children ? null : await catalog.browseLocation(entity, { pageSize: 48, pathIds: context, favoriteIds: favoriteIds(), regionOrder, regionFilter:visibility.regionFilter });
    if (ticket !== locateRequest || location && !locationFound(location, silentNotFound)) return false;
    if (!await groups.close()) return false;
    if (!(openPage ? await ui.showPage('region',{locating:true}) : await ui.reader.close()) || ticket !== locateRequest) return false;
    if (!openPage && !(await leaveEditorIfOpen(children ? null : location?.entryId))) return false;
    stopPending();
    if (children && query) history.follow(snapshot());
    proseFilter = 'all'; packFilter = '';
    if (children) return enter(container.id, 0, { closeReader: false, pathIds: context, skipEditorGuard: true });
    if (!(await enter(location.parentId, location.offset, { closeReader: false, pathIds: location.pathIds, skipEditorGuard: true }))) return false;
    return select(location.entryId, location.pathIds, { reveal: true, skipEditorGuard: true });
  }
  ui.openLinkedPlaces = async scope => {
    if(!await groups.close())return false;
    await initialize();
    if(!await ui.showPage('region',{locating:true}))return false;
    stopPending();
    const previous=ui.state.linkedMaterial?.previous || {...snapshot(),searchHistory:history.read(),focus:ui.state.selected,focusId:ui.state.selectedId};
    ui.state.linkedMaterial={...scope,previous};
    history=createBrowseHistory();
    query=categoryId=packFilter=search.value=''; proseFilter='all';
    current=top; pathIds=[]; offset=restoreScroll=0; selectedId=null;
    await render();
    return true;
  };
  ui.clearLinkedPlaces = () => {
    const previous=ui.state.linkedMaterial?.previous;
    if(!previous)return;
    stopPending();
    delete ui.state.linkedMaterial;
    linkedRows=null;
    root.classList.remove('lj-linked-mode');
    ({current,offset,selectedId,query,categoryId,proseFilter,packFilter,pathIds}=previous);
    ui.state.selected=previous.focus; ui.state.selectedId=previous.focusId; ui.state.regionCode=previous.regionCode;
    history=createBrowseHistory(previous.searchHistory);
    restoreScroll=previous.scrollTop; search.value=query;
    remember();
    if(ui.state.browser)ui.state.browser.scrollTop=restoreScroll;
  };
  ui.addRegionPlace = async (draft,opener=root.querySelector('[data-place-edit="add-place"]') || root.querySelector('[data-action="browse-add"]')) => {
    const focusId = draft?.id || selectedId;
    const focus = focusId && (await resolveNode(focusId) || known(focusId));
    const upstreamId = draft ? draft.values.parentId : focusId === current
      ? pathIds.filter(id => id !== current).at(-1) : current;
    const upstream = upstreamId && upstreamId !== top && (await resolveNode(upstreamId) || known(upstreamId));
    const parentId = upstream?.id === catalog.unassignedId ? null : upstream?.id || null;
    let target = parentId;
    if (focus && focus.id !== top && focus.id !== catalog.unassignedId && focus.id !== parentId) {
      const parentName = parentId ? upstream.name || upstream.label : '独立空间 · 未设上级';
      const focusName = draft?.values.name?.trim() || focus.name || focus.label;
      const picked=await chooseCreation(opener,{title:'新增地点',
        parent:{id:parentId,name:parentName},child:{id:focus.id,name:focusName}});
      if (!picked) return;
      target=picked.host.id;
    }
    return ui.placeEditor.open(null, {isNew:true,parentId:target});
  };

  ui.returnAfterPlaceDeletion = async ({id, parentId}) => {
    stopPending();
    history.clear();
    completedSearch = null;
    nodes.delete(id);
    expanded.delete(id);
    for (const [key, value] of directoryPositions) {
      if (value.current === id || value.selectedId === id || value.pathIds.includes(id)) directoryPositions.delete(key);
    }
    selectedId = null;
    if (ui.state.selectedId === id || ui.state.selected?.id === id) {
      ui.state.selected = null;
      ui.state.selectedId = null;
    }
    await enter(parentId || top, 0, {skipEditorGuard:true});
    ui.notify('已删除自建点位');
  };
  function suspendLayout() {
    if (ui.state.page === 'region') {
      if (ui.state.regionGroupView) groups.readPosition();
      else remember();
    }
    activeLayout = false;
    ++request; ++treeRequest; ++locateRequest;
  }
  async function activateLayout() {
    const saved = ui.state.regionGroupView?.directory || ui.state.browser;
    activeLayout = true;
    if (!saved?.current) return;
    await initialize();
    current = saved.current || top; offset = saved.offset || 0; query = saved.query || ''; selectedId = saved.selectedId || null;
    if(ui.state.regionGroupView?.only)selectedId=ui.state.regionGroupView.selectedId;
    pathIds = [...(saved.pathIds || [])]; categoryId = saved.categoryId || ''; search.value = query;
    proseFilter = saved.proseFilter || 'all'; packFilter = saved.packFilter || ''; regionOrder = saved.regionOrder || regionOrder;
    history = createBrowseHistory(saved.searchHistory); restoreScroll = saved.scrollTop || 0;
    expanded.clear(); for (const id of saved.expanded || []) expanded.add(id);
    foldedCards.clear(); for (const id of saved.foldedCards || []) foldedCards.add(id);
    lastDetailEntityId = selectedId;
  }
  return { render, locate, refreshBreadcrumbs, syncCastScopeControls, activateLayout, suspendLayout, destroy() {
    groups.destroy();
    scroll?.removeEventListener('scroll', rememberScroll);
    for (const {scroll,tools,filters} of crumbBars.values()) {
      filters?.remove();
      scroll.destroy();
      tools?.remove();
    }
    crumbBars.clear();
  } };
}
