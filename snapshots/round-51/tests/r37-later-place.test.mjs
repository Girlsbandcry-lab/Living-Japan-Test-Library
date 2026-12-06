import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';

const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));
const admin = { id: '0BJXM', kind: 'ward', name: '中原区', regionCode: '14' };
const rows = [
  {id:'0BL0X', name:'元住吉一带', kind:'life_area', livingAreaRole:'large'},
  {id:'0BL62', name:'木月北部住宅街', kind:'life_area', livingAreaRole:'small', related:[{id:'0BL0X',kind:'within'}]},
  {id:'#ZZZZZ', name:'东仪宅', searchAliases:['东仪家'], kind:'poi', userCreated:true, related:[{id:'0BL62',kind:'within'}]},
  {id:'0BL0Y', name:'元住吉站', kind:'station', related:[{id:'0BL0X',kind:'within'}]},
  {id:'K0001', name:'木月站', kind:'station'},
].map(row => ({...row, adminNodeId:admin.id, regionCode:'14', nameSurfaceVersion:1, canonicalPlace:true}));
runtime.adminNodes = [admin];
runtime.canonicalPlaceContexts = { rows:Object.fromEntries(rows.map(r=>[r.id,r])), adminNodes:{[admin.id]:admin} };
const engine = createBaselineEngine(runtime);
function match(text) {
  const entries = engine.collectChannelEntries([{is_user:true, mes:text}], 'EX', 4, 'preview', {});
  return engine.resolveCanonicalPlaceMatchDetailed(entries, rows, null, {adminNodes:runtime.canonicalPlaceContexts.adminNodes});
}

test('同一片场让具体地点胜出，另给地址或转场后才落到新的街区', () => {
  for (const [text, id, derived] of [
    ['中原区东仪家（中原区元住吉）', '#ZZZZZ', false],
    ['中原区东仪家就在元住吉的一户建', '#ZZZZZ', false],
    ['中原区东仪宅 → 元住吉的一户建', '0BL0X', true],
    ['中原区元住吉站（元住吉）', '0BL0Y', false],
    ['中原区东仪家，随后去了元住吉的一户建', '0BL0X', true],
    ['中原区东仪家。中原区元住吉一户建', '0BL0X', true],
    ['中原区元住吉站，返回中原区元住吉的一户建', '0BL0X', true],
    ['Location: 中原区东仪宅\nNext Scene: 中原区元住吉的一户建', '0BL0X', true],
  ]) {
    const result = match(text);
    assert.deepEqual(result.directPlaceIds, [id], text);
    assert.equal(Boolean(result.matches[0].derivedAreaFallback), derived, text);
    if (derived && text.includes('东仪宅')) {
      assert.ok(result.displacedPlaces.some(row => row.id === '#ZZZZZ' && row.suppressionReason === 'later_valid_place'), text);
    }
  }
});

test('从车站换到同名街区，保留最终触发证据以决定是否带出检票口', () => {
  const exact = match('Location: 中原区木月\nNext Scene: 中原区木月站');
  assert.deepEqual(exact.directPlaceIds, ['K0001']);
  assert.equal(Boolean(exact.matches[0].derivedAreaFallback), false);
  for (const text of ['Location: 中原区木月站\nNext Scene: 中原区木月的画廊', '中原区木月站，随后去了木月的一户建']) {
    const area = match(text);
    assert.deepEqual(area.directPlaceIds, ['K0001'], text);
    assert.equal(area.matches[0].derivedAreaFallback, true, text);
  }
});
