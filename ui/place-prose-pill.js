import {readingData} from '../src/reading-data.js';
import {localProse,officialProse,proseEditions} from '../src/place-prose-sources.js';
import {esc} from './dom.js';

const editionName = row => row.key===officialProse || row.key===localProse ? row.title : '《'+row.title+'》';

export function placeProsePill(data,packageId,text,{draft=false,original=false,pending=false,localBody}={}) {
  const count = String(text ?? '').trim().length;
  if (pending && !original) return `<span class="lj-inline-char-pill is-draft" data-place-body-count>待保存 · ${count}字</span>`;
  const item = readingData(data).packages.get(packageId);
  const {rows,stacked} = proseEditions(item,localBody);
  const published = rows.find(source=>source.key===item?.proseSourceKey);
  let title = published ? editionName(published) : '默认收录', state = original ? ' is-orig' : published && published.key!==officialProse ? ' is-edition' : '';
  if (!original && (draft || item?.userSlotId && count)) {
    title = item?.userSlotId ? '自建' : '改稿';
    state = ' is-draft';
  } else if (!count && !(original && item && !item.userSlotId)) {
    return '<span class="lj-inline-char-pill is-empty" data-place-body-count>0 字</span>';
  }
  return `<span class="lj-inline-char-pill${state}${stacked && !original ? ' is-stacked' : ''}" data-place-body-count>${esc(title)}${stacked && !original ? '生效' : ''} · ${count}字</span>`;
}

export function placeProseDrawer(data,packageId,localBody) {
  const item = readingData(data).packages.get(packageId);
  const {active,rows,stacked} = proseEditions(item,localBody);
  if (!stacked) return '';
  const choices = rows.map(row=>`<button type="button" class="lj-button lj-mini-act" data-prose-preview="${esc(row.key)}" aria-pressed="false">${esc(editionName(row))}${active===row.key ? ' · 生效中' : ''}</button>`).join('');
  return `<details class="lj-prose-editions" data-prose-package="${esc(packageId)}" data-prose-active="${esc(active)}"><summary>另有 ${rows.length-1} 包叠加 ▾</summary><div class="lj-edition-choices">${choices}</div><div data-prose-preview-pane hidden><small data-prose-preview-count></small><div class="lj-inline-prose-body" tabindex="0" data-prose-preview-text></div><button type="button" class="lj-button lj-mini-act" data-prose-use>在此地点使用</button></div></details>`;
}

export async function handleProseEdition(ui,button,apply) {
  const drawer = button.closest('[data-prose-package]');
  if (!drawer) return;
  const {prosePackage,proseActive} = drawer.dataset;
  if (button.hasAttribute('data-prose-use')) return apply(prosePackage,drawer.dataset.previewKey);
  const key = button.dataset.prosePreview;
  drawer.dataset.previewKey = key;
  const pane = drawer.querySelector('[data-prose-preview-pane]');
  pane.hidden = true;
  const body = await ui.bridge.session.runtime.readPlaceProseSource(prosePackage,key);
  if (drawer.dataset.previewKey!==key || !drawer.isConnected) return;
  for (const other of drawer.querySelectorAll('[data-prose-preview]')) other.setAttribute('aria-pressed',String(other===button));
  drawer.querySelector('[data-prose-preview-text]').textContent = body;
  drawer.querySelector('[data-prose-preview-count]').textContent = body.trim().length+'字';
  drawer.querySelector('[data-prose-use]').hidden = key===proseActive;
  pane.hidden = false;
}
