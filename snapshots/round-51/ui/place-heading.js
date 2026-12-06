import {favoriteStarIcon,placeMarkIcon} from '../src/favorite-star.js';
import {esc} from './dom.js';

// LJ-R8-PLACE-HEADINGS: each surface puts the name, category and mark where they are read.
export function focusHeading(name) {
  return esc(name);
}

// LJ-R9-FOCUS-FAVORITE: the button describes and toggles this place's own favorite.
export function focusFavoriteState(entity, favorite, hasContent) {
  const enabled=Boolean(entity?.id && entity.id!=='admin:jp');
  const starred=enabled && Boolean(favorite), content=enabled && Boolean(hasContent);
  const label=enabled ? `${starred?'取消收藏':'收藏'}「${entity.name || entity.label || entity.id}」${content?(starred?'（含正文）':'（当前有正文）'):''}` : '请先选择地点';
  const state=starred ? (content?'both':'favorite') : (content?'content':'none');
  return {enabled, starred, content, label, state};
}

export function focusFavoriteIcon({starred, content}) {
  return placeMarkIcon(starred, content) || favoriteStarIcon(false);
}

export function updateFocusFavorite(button, entity, favorite, hasContent) {
  const mark = focusFavoriteState(entity, favorite, hasContent);
  const {enabled, starred, content, label, state} = mark;
  if(button.dataset.focusMark!==state) {
    button.innerHTML=focusFavoriteIcon(mark);
    button.dataset.focusMark=state;
  }
  button.classList.toggle('is-favorite',starred);
  button.classList.toggle('has-content',content);
  button.disabled=!enabled;
  button.title=label;
  button.setAttribute('aria-label',label);
  button.setAttribute('aria-pressed',String(starred));
}

export function updateDockCornerMedal(node, collapsed, favorite, hasContent) {
  const kind = collapsed && (favorite || hasContent) ? (favorite ? (hasContent ? 'both' : 'favorite') : 'content') : '';
  node.hidden = !kind;
  if (kind !== (node.firstElementChild?.dataset.placeMark || '')) node.innerHTML = kind ? placeMarkIcon(favorite, hasContent) : '';
}

// LJ-R9-SEARCH-NUMBER: put the mark on the numbered pin in both map searches.
export function searchNumber(rank, favorite, hasContent) {
  const text = String(rank);
  const digits = text.length >= 3 ? ' class="lj-search-three-digits"' : '';
  return '<span' + digits + '>' + esc(text) + '</span>' + placeMarkIcon(favorite, hasContent);
}

export function focusMetadata(entity, trails, links) {
  const type=entity.displayType || entity.type;
  if (!type || entity.isAdministrative && trails.some(trail=>{
    const leaf=trail.at(-1);
    return [leaf?.displayType,leaf?.type,leaf?.name,leaf?.label,leaf?.nameJa].includes(type);
  })) return links;
  const chip=`<span class="lj-place-chip">${esc(type)}</span>`;
  return links ? chip+'<span aria-hidden="true"> · </span>'+links : chip;
}

export function unassignedPlaceLabel(status) {
  if (!status) return '';
  const name = status.parentId ? '原上级 #' + status.parentId.replace(/^#/, '') + ' 暂未载入' : '独立空间 · 未设上级';
  return status.adminName ? name + ' · 位于' + status.adminName : name;
}

export function searchMetadata(type, location) {
  const chip=type ? `<i class="lj-place-chip">${esc(type)}</i>` : '';
  const area=location && location!==type ? `<i class="lj-search-location">${esc(location)}</i>` : '';
  return chip+area;
}

export function listHeading(type, name, favorite, hasContent, nameClass = '') {
  const mark=placeMarkIcon(favorite,hasContent);
  const nameMarkup=`<strong class="lj-place-label ${nameClass}">${esc(name)}</strong>`;
  if(!type)return mark+nameMarkup;
  if(!mark)return `<i class="lj-list-chip lj-place-chip">${esc(type)}</i>`+nameMarkup;
  const letters=Array.from(type),last=letters.pop();
  const tail=`<i class="lj-chip-end">${esc(last)}${mark}</i>`;
  return `<i class="lj-list-chip lj-place-chip is-marked">${esc(letters.join(''))}${tail}</i>`+nameMarkup;
}
