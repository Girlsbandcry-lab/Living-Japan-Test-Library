import test from 'node:test';
import assert from 'node:assert/strict';
import {createUpdateManager} from '../src/updates.js';

test('程序更新把清单和旧版带前缀日期统一显示为当前版本', () => {
  for (const [input, expected] of [
    ['20261204.1','v20261204.1'], ['v20261204.1','v20261204.1'],
    ['V20261204.1','v20261204.1'], ['20261204','v20261204'],
    [null,null], ['v1.2.3',null], ['d1eecdb6a1f66bab9939f51e07ba008e7a52ffb5',null],
  ]) {
    assert.equal(createUpdateManager({version:input}).getState().version,expected,input);
  }
});
