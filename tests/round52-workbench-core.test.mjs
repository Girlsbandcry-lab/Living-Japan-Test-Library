import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseDelimitedBlocks,
  serializeDelimitedBlocks,
  SAMPLE_DELIMITED_TEMPLATE,
} from '../src/workbench-protocol.js';
import {
  runWorkbenchPreflight,
  buildWorkZipBundle,
  readWorkZipBundle,
  buildFlatWebpFilename,
  createZipBytes,
  extractZipEntries,
} from '../src/workbench-zip.js';

test('Node 有压缩流但不支持原始 DEFLATE 时，工作台仍能往返压缩 ZIP', async t => {
  const unsupported = () => { throw new TypeError('unsupported deflate-raw'); };
  for (const api of ['CompressionStream', 'DecompressionStream']) t.mock.method(globalThis, api, unsupported);
  const content = '学院北区的春日'.repeat(100);
  const bytes = await createZipBytes([{name:'sample.txt', data:content}]);
  assert.equal(new DataView(bytes.buffer, bytes.byteOffset).getUint16(8, true), 8);
  const files = await extractZipEntries(bytes);
  assert.equal(new TextDecoder().decode(files.get('sample.txt')), content);
});

test('=== ITEM === 零转义纯文本块双向编译：保留单双引号多段正文、清洗占位词并分离原名', () => {
  const { items, warnings } = parseDelimitedBlocks(SAMPLE_DELIMITED_TEMPLATE);
  assert.equal(warnings.length, 0);
  assert.equal(items.length, 3);

  const [place, slice, mat] = items;
  assert.equal(place.kind, 'PLACE');
  assert.equal(place.name, '西侧应急医疗室');
  assert.equal(place.origName, '第一救護室');
  assert.match(place.body, /"双引号"、'单引号'/);

  assert.equal(slice.kind, 'SLICE');
  assert.equal(slice.parentRef, '西侧应急医疗室');
  assert.equal(slice.title || slice.name, '停电蓄电池冷光·后台备注');

  assert.equal(mat.kind, 'MAT');
  assert.equal(mat.channel, 'EV');
  assert.deepEqual(mat.venues, ['西侧应急医疗室']);

  const roundTrip = parseDelimitedBlocks(serializeDelimitedBlocks(items));
  assert.equal(roundTrip.items.length, 3);
  assert.equal(roundTrip.items[0].name, '西侧应急医疗室');
  assert.equal(roundTrip.items[0].origName, '第一救護室');
  assert.match(roundTrip.items[0].body, /"双引号"、'单引号'/);
});

test('打包四项核验区分新建空壳与官方稀疏补丁，阻断私域编号，并打通 ZIP 打包与解包往返', async () => {
  // 1. Flat ASCII WebP filename check
  const fakeWebp = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x14, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x20, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
  const asciiName = await buildFlatWebpFilename({ authorId: 'aki', workId: 'villa', bytes: fakeWebp });
  assert.match(asciiName, /^[a-zA-Z0-9_\-.]+\.webp$/);

  // 2. Empty shell + private ID gate check
  const badDraft = {
    authorId: 'aki',
    workId: 'villa',
    title: '测试别邸',
    version: 1,
    mapId: 'japan',
    packKind: 'board-addon',
    places: [
      { id: '@work:aki/villa/p0001', name: '空壳房间', summary: '', body: '' },
      { id: 'U0012', name: '私域残留点', summary: '简介' },
    ],
  };
  const badPreflight = runWorkbenchPreflight(badDraft);
  assert.equal(badPreflight.ok, false);
  assert.equal(badPreflight.gates[0].ok, false, '新建空壳被拦截');
  assert.equal(badPreflight.gates[1].ok, false, 'U0012 私域编号被拦截');

  // 3. Valid board-addon with sparse official patch + indoor sub-map WebP + EV material -> ZIP round-trip
  const webpDataUrl = `data:image/webp;base64,${Buffer.from(fakeWebp).toString('base64')}`;
  const validAddon = {
    authorId: 'aki',
    workId: 'villa',
    title: '箱根山林别邸',
    version: 1,
    mapId: 'japan',
    packKind: 'board-addon',
    credits: ['官方公共词条库 · 天气与四季(1篇)'],
    places: [
      // Sparse official patch (only overrides summary — must PASS Gate 1 without body!)
      { id: '03K9A', summary: '通往山林别邸的登山电车起点站' },
      // Outdoor root container with real geographic coordinates + custom indoor WebP sub-map
      {
        id: '@work:aki/villa/p0001',
        name: '山林别邸总区',
        originalName: '箱根別邸',
        type: '建筑园区',
        coordinates: { latitude: 35.2324, longitude: 139.1069 },
        hasSubMap: true,
        subMapTitle: '地下二层环形平面图',
        subMapImage: webpDataUrl,
        summary: '针叶林山脊上的白色悬挑庄园',
        body: '私家盘山道尽头被杉木林环抱的现代建筑群。',
        exclusiveEntries: [
          {
            id: '@work:aki/villa/ex_0001',
            title: '山谷夜雾·后台备注',
            conditions: { startTime: '18:00', endTime: '23:00' },
            body: '夜雾漫过露台玻璃栏杆。',
          },
        ],
      },
      // Indoor child node with 0~1 proportional subMapPos and null mother-map coordinates
      {
        id: '@work:aki/villa/p0002',
        parentId: '@work:aki/villa/p0001',
        name: '西侧应急医疗室',
        type: '室内节点',
        coordinates: null,
        subMapPos: { u: 0.25, v: 0.44 },
        summary: '地下二层无窗应急处置间',
      },
    ],
    workbenchMaterials: [
      {
        id: 'mat_1',
        ch: 'EV',
        branch: '节庆与活动 / 山林特例',
        title: '山庄夏夜观星会·活动',
        cond: '8月15日 · 20:00-23:00',
        eventVenueNames: ['山林别邸总区'],
        body: '关闭庭院外部照明后，露台架起折射望远镜观测夏夜银河。',
      },
    ],
  };

  const addonBundle = await buildWorkZipBundle({...validAddon,calendarBase:'gregorian',fictionalStageBoost:true});
  assert.equal(addonBundle.preflight.ok, true);
  assert.ok(addonBundle.zipBytes.byteLength > 100);

  const unpackedAddon = await readWorkZipBundle(addonBundle.zipBytes);
  assert.equal(unpackedAddon.collection.format, 'living-japan-collection');
  assert.equal(unpackedAddon.placesFile.calendarBase,'gregorian');
  assert.equal(unpackedAddon.placesFile.fictionalStageBoost,true);
  assert.equal(unpackedAddon.placesFile.places.length, 3);
  assert.equal(unpackedAddon.materialsFile.fragments.length, 1);
  assert.equal(unpackedAddon.submapFiles.size, 1);
  for (const relPath of unpackedAddon.submapFiles.keys()) {
    assert.match(relPath, /^submaps\/[a-zA-Z0-9_\-.]+\.webp$/);
  }

  // 4. Standalone-board ZIP round-trip (generates map.json + places.json + submaps/*.webp)
  const standaloneDraft = {
    ...validAddon,
    calendarBase:'free',
    fictionalStageBoost:false,
    workId: 'tokyo-1985',
    title: '1985泡沫东京',
    packKind: 'standalone-board',
    places: validAddon.places.slice(1).map(p => ({
      ...p,
      id: p.id.replace('/villa/', '/tokyo-1985/'),
      ...(p.parentId ? { parentId: p.parentId.replace('/villa/', '/tokyo-1985/') } : {}),
      ...(p.exclusiveEntries ? {
        exclusiveEntries: p.exclusiveEntries.map(e => ({ ...e, id: e.id.replace('/villa/', '/tokyo-1985/') })),
      } : {}),
    })),
  };
  const standaloneBundle = await buildWorkZipBundle(standaloneDraft);
  const unpackedStandalone = await readWorkZipBundle(standaloneBundle.zipBytes);
  assert.equal(unpackedStandalone.mapFile?.format, 'living-japan-map');
  for (const part of [unpackedStandalone.mapFile,unpackedStandalone.placesFile]) {
    assert.deepEqual([part.workId,part.calendarBase,part.fictionalStageBoost],['tokyo-1985','free',false]);
  }
  assert.equal(unpackedStandalone.mapFile?.baseBoardId, 'standalone');
  assert.ok(unpackedStandalone.mapFile?.sheets?.length >= 1);
  assert.equal(unpackedStandalone.placesFile?.mapId, unpackedStandalone.mapFile?.mapId);
});
