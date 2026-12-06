import test from 'node:test';
import assert from 'node:assert/strict';
import { favoriteStarPoints, favoriteStarIcon } from '../src/favorite-star.js';

test('收藏与未收藏按钮共用画布的十个顶点，切换内容不改变大小', () => {
  assert.equal(favoriteStarPoints.length, 10);
  const geometry = favoriteStarPoints.map(point => point.join(',')).join(' ');
  for (const marked of [false, true]) {
    const svg = favoriteStarIcon(marked);
    assert.ok(svg.includes('points="' + geometry + '"'));
    assert.ok(svg.includes('viewBox="-1.15 -1.12 2.30 2.24"'));
    assert.equal(svg.includes('lj-map-pick-favorite'), marked);
    assert.ok(svg.includes('aria-hidden="true"'));
  }
});
