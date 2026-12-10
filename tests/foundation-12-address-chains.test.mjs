import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createBaselineEngine} from '../src/baseline.js';

const read = async name => JSON.parse(await readFile(new URL('../data/' + name, import.meta.url),'utf8'));
const runtime = await read('empty-runtime.json');
const adminNodes = (await read('region-framework.json')).nationalManifest.adminNodes;
const admin = Object.fromEntries(adminNodes.map(node => [node.id,node]));
const ward = '0BJXM', osaka = '0EGN7';
const place = (id,name,adminNodeId,kind='poi') => ({id,name,kind,adminNodeId,regionCode:admin[adminNodeId].regionCode,
  nameSurfaceVersion:1,...(kind === 'life_area' ? {livingAreaRole:'large'} : {})});
const belt = place('0BL0X','元住吉一带',ward,'life_area');
const home = place('#ZZZZZ','东仪宅',ward);
const station = place('0BL0Y','元住吉站',ward,'station');
const osakaHome = place('OS001','东仪宅',osaka);
const engine = createBaselineEngine({...runtime,adminNodes});
function match(rows, ...floors) {
  const chat = floors.map(mes => ({is_user:false,mes}));
  const entries = engine.collectChannelEntries(chat,'EX',4,'preview',{});
  return engine.resolveCanonicalPlaceMatchDetailed(entries,rows,null,{adminNodes:admin});
}

test('全国行政目录中的川崎地址：点分、无分隔、末端在前及前一楼的上级均排除大阪同名点', () => {
  const rows = [osakaHome,belt,station,home];
  for (const text of ['神奈川县·川崎市·中原区·元住吉·东仪宅','神奈川县川崎市中原区元住吉东仪宅',
    '神奈川县·川崎市·元住吉·东仪宅','神奈川县·元住吉·东仪宅','神奈川·川崎·元住吉·东仪宅','东仪宅（神奈川县·川崎市·元住吉）']) {
    assert.deepEqual(match(rows,'<time_loc>Location：'+text+'</time_loc>').directPlaceIds,[home.id],text);
  }
  assert.deepEqual(match(rows,'一行人此时在神奈川县川崎市。','穿过元住吉，抵达东仪宅。').directPlaceIds,[home.id]);
  assert.deepEqual(match(rows,'<time_loc>Location：川崎市</time_loc>','<time_loc>Location：东仪宅</time_loc>').directPlaceIds,[home.id]);
  assert.deepEqual(match(rows,'神奈川县·川崎市·中原区·元住吉·东仪宅，随后去了大阪府·大阪市·住吉区·东仪宅').directPlaceIds,[osakaHome.id]);
});

test('自建末端尚未建档则落回自然名，独立区名及已建车站各自保留', () => {
  const rows = [belt,station];
  for (const text of ['神奈川县·川崎市·中原区·元住吉·东仪宅','神奈川县·元住吉·东仪宅','元住吉']) {
    const result = match(rows,text);
    assert.deepEqual(result.directPlaceIds,[belt.id],text);
    assert.equal(result.matches[0].derivedAreaFallback,true);
  }
  assert.deepEqual(match(rows,'川崎市·元住吉站').directPlaceIds,[station.id]);
  assert.deepEqual(match([...rows,place('KT003','住吉',ward)],'中原区·元住吉·未建宅').directPlaceIds,[belt.id]);
  for (const text of ['大阪府·大阪市·住吉区','大阪府·大阪市·住吉','大阪市住吉']) {
    const result = match(rows,text);
    assert.deepEqual(result.directPlaceIds,[]);
    assert.equal(result.activeAdministrativeContext?.id,osaka,text);
  }
});

test('相容上级允许省略中间层级，同一上级下的同名点和同名生活带保持歧义',() => {
  const other = place('KT001','东仪宅','0BI6G');
  const result = match([other,home],'神奈川县·川崎市·东仪宅');
  assert.deepEqual(result.directPlaceIds,[]);
  assert.deepEqual(new Set(result.ambiguousPlaceIds),new Set([other.id, home.id]));
  assert.deepEqual(match([other,home],'川崎市·中原区·东仪宅').directPlaceIds,[home.id]);
  const sameBelts = [belt,place('OS002','元住吉周边',osaka,'life_area')];
  assert.deepEqual(match(sameBelts,'元住吉').directPlaceIds,[]);
  assert.deepEqual(match(sameBelts,'<time_loc>Location：川崎市</time_loc>','<time_loc>Location：元住吉</time_loc>').directPlaceIds,[belt.id]);
  assert.deepEqual(match([home,osakaHome],'神奈川县·川崎市·住吉区·东仪宅').directPlaceIds,[home.id]);
  assert.deepEqual(match([home,osakaHome],'神奈川县·川崎市·中原区·住吉·东仪宅').directPlaceIds,[home.id]);
  const adminNamesake = place('KT002','中原区',ward);
  assert.deepEqual(match([adminNamesake,home],'东仪宅（神奈川县·川崎市·中原区）').directPlaceIds,[home.id]);
  assert.deepEqual(match([adminNamesake,home],'神奈川县·川崎市·中原区').directPlaceIds,[]);
});

test('上楼的地点栏仅限辨认本楼已写的同名点，旧场馆与活动不会成为本楼命中',()=>{
  const rows=[home,osakaHome];
  const old='<time_loc>Location：神奈川县·川崎市·东仪宅\nActivity：大阪市咖啡馆聚餐</time_loc>';
  const previous=[old,'他们又谈起了大阪市的主题公园。'];
  assert.deepEqual(match(rows,...previous,'<time_loc>Location：东仪宅</time_loc>').directPlaceIds,[home.id]);
  for(const card of ['Location：无名走廊','Time：09:00']) {
    const floors=[...previous,'<time_loc>'+card+'</time_loc>'];
    const result=match(rows,...floors);
    assert.deepEqual(result.directPlaceIds,[]);
    assert.equal(result.activeAdministrativeContext,null);
    const chat=floors.map(mes=>({is_user:false,mes}));
    for(const layer of ['EX','IN','EV']) {
      const visible=engine.collectChannelEntries(chat,layer,4,'preview',{}).map(entry=>entry.text).join('\n');
      assert.doesNotMatch(visible,/川崎市|东仪宅|大阪市|咖啡馆|聚餐|主题公园/u);
    }
  }
  const wrongField='<time_loc>Location：无名走廊\nActivity：川崎市咖啡馆聚餐</time_loc>';
  assert.deepEqual(match(rows,wrongField,'<time_loc>Location：东仪宅</time_loc>').directPlaceIds,[]);
});
