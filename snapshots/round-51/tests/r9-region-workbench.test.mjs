import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../ui/runtime.css', import.meta.url), 'utf8');
const properties = selector => {
  const start = css.indexOf(selector + ' {');
  assert.notEqual(start, -1, selector);
  const block = css.slice(start + selector.length + 2, css.indexOf('}', start));
  return Object.fromEntries(block.trim().split(';').filter(pair => pair.trim())
    .map(pair => pair.trim().split(/:\s*/)));
};
const page = ':is(#ljLocationsPage, [data-page-root="region"])';
const list = ':is(#ljLocationsPage #loc10List, [data-page-root="region"] #regionList) > .lj-row';

test('地区页目录行收藏与分支计数同高，详情六项使用同一高度', () => {
  const button = properties(page + ' .lj-place-favorite.compact');
  for (const key of ['width', 'min-width']) assert.equal(button[key], '30px');
  for (const key of ['height', 'min-height']) assert.equal(button[key], '28px');
  const icon = properties(page + ' .lj-place-favorite > svg');
  assert.equal(icon.width, '17px'); assert.equal(icon.height, '17px');
  const count = properties('body[data-layout] :is(#ljLocationsPage, #pkg10Window, [data-page-root="region"], [data-page-root="package"]) button.lj-drill-count-button');
  assert.equal(count.height, '28px !important'); assert.equal(count.width, '54px');
  assert.equal(count.padding, '0 5px !important');
  const actions = properties(page + ' .lj-detail-actions > .lj-button');
  assert.equal(actions.height, '34px !important');
  assert.equal(actions['min-height'], '34px !important');
  assert.deepEqual(properties(page + ' .lj-detail-actions .lj-favorite-star'), { width: '17px', height: '17px' });
});

test('地区页两档桌面栏宽和两窄版目录行使用各自的阅读尺度', () => {
  const columns = /body\[data-layout="desktop"\] #ljLocationsPage \.loc10-columns\s*\{([^}]+)\}/g;
  const widths = [...css.matchAll(columns)].map(match => match[1].match(/grid-template-columns:\s*([^;]+)/)?.[1]);
  assert.deepEqual(widths, ['224px minmax(300px, 0.96fr) minmax(390px, 1.12fr) !important',
    '204px minmax(256px, 0.94fr) minmax(340px, 1.08fr) !important']);
  assert.equal(properties(list)['min-height'], '56px');
  assert.equal(properties(list + ' .lj-name')['font-size'], '14.2px');
  assert.equal(properties(list + ' .lj-name')['-webkit-line-clamp'], '2');
  assert.equal(properties(list + ' .lj-place-subline > .lj-place-chip')['max-width'], '132px');
  assert.equal(properties(list + ' .lj-place-summary')['text-overflow'], 'ellipsis');
});
