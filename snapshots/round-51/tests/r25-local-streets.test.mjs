import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { createRegionService } from '../src/catalog.js';
import { capitalMapPalette } from '../src/map-palette.js';
import { paintCapitalStreets } from '../src/capital-road-paint.js';
import { deferred } from './helpers/deferred.mjs';

const directory = new URL('./fixtures/round47-capital/capital-local-streets/', import.meta.url);
const ginza = [598.59, 448.38, 628.48, 466.02];
const asakusa = [673.24, 306.03, 703.12, 323.68];
const niiza = [-2.61, -43.59, 12.55, -29.00];
const local = road => road.id.startsWith('local:');
const major = { id: 'major', k: 'pr', d: 'M600,450L620,460', b: ginza };

function installed(reads, before) {
  const baseUrl = 'https://example.test/extensions/living/';
  return createRegionService({
    baseUrl, index: { regions: [{code:'13',mapPath:'map.json'}], metroRoadsPath:'major.json' },
    mapAssets:{streets:{folder:'data/capital-local-streets/',index:'data/capital-local-streets/index.json',bundled:true}},
    fetcher: async url => {
      const key = new URL(url).pathname.split('/').at(-1);
      const files = {
        'map.json': {transport:{capitalRailVersion:1,railStations:[],railways:[]},mapAnchors:[]},
        'major.json': {parts:[{path:'roads.json',bounds:ginza,jsonBytes:64}]},
        'roads.json': {roads:[major]},
      };
      return Response.json(files[key]);
    },
    staticFetcher: async url => {
      assert.ok(url.href.startsWith(baseUrl+'data/capital-local-streets/'));
      const name = url.pathname.split('/').at(-1);
      reads.push(name);
      await before?.(name);
      return new Response(await readFile(new URL(name,directory)));
    },
  });
}

test('首都圈支路只在非动线的18倍起读本地重合格，并复用缓存', async () => {
  const reads = [], service = installed(reads);
  const view = (bounds,mode,scale) => service.viewport('13',bounds,{mode,scale,includeOverlays:false});
  for (const [mode,scale] of [['map',5.2],['detail',17.99],['schem',45]]) {
    assert.ok(!(await view(ginza,mode,scale)).roads.some(local));
  }
  assert.deepEqual(reads,[]);
  const [one,two] = await Promise.all([view(ginza,'map',18),view(ginza,'ultra',45)]);
  for (const window of [one,two]) {
    assert.ok(window.roads.some(local)); assert.ok(window.roads.some(row=>row.id==='major'));
  }
  assert.equal(new Set(reads).size,reads.length);
  assert.equal(reads.filter(n=>n==='index.json').length,1);
  const before = reads.length;
  assert.ok((await view(ginza,'detail',45)).roads.some(local));
  assert.equal(reads.length,before);
  assert.ok((await view(asakusa,'ultra',45)).roads.some(local));
  assert.ok(reads.length>before);
  assert.ok(!(await view(niiza,'ultra',45)).roads.some(local));
});

test('快速移至另一视口时旧支路读取不能覆盖当前视野', async () => {
  const entered = deferred(), allow = deferred(), reads = [];
  const service=installed(reads,async name => {
    if (name==='index.json') { entered.resolve(); await allow.promise; }
  });
  const request = (bounds,version) => service.viewport('13',bounds,{mode:'detail',scale:45,requestScope:'map',requestVersion:version});
  const first=request(ginza,1);
  await entered.promise;
  const current=request(niiza,2);
  allow.resolve();
  assert.deepEqual((await first).roads,[]);
  assert.deepEqual((await current).roads,[]);
  assert.deepEqual(reads,['index.json']);
});

test('完整数据包保持四种正式小路分类，每条折线都限于自己的地图格', async () => {
  const bytes=await readFile(new URL('index.json',directory));
  const {parts,cellSize}=JSON.parse(bytes);
  const classes=new Set(), ids=new Set(), names=new Set(['index.json']);
  let total=bytes.length;
  for (const [gx,gy,mask,rawBytes] of parts) {
    const name=gx+'_'+gy+'.json.gz'; names.add(name);
    const compressed=await readFile(new URL(name,directory)); total+=compressed.length;
    const raw=gunzipSync(compressed); assert.equal(raw.length,rawBytes);
    let foundMask=0;
    for (const road of JSON.parse(raw).roads) {
      assert.ok(!ids.has(road.id)); ids.add(road.id); classes.add(road.k);
      const [left,top,right,bottom]=road.b;
      assert.equal(right-left,cellSize); assert.equal(bottom-top,cellSize);
      const x=left/cellSize-gx*2,y=top/cellSize-gy*2;
      assert.ok((x===0||x===1)&&(y===0||y===1)); foundMask|=1<<(x+2*y);
      assert.ok(road.d.startsWith('M')); assert.ok(road.d.includes('L'));
      for (const [,px,py] of road.d.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)) {
        assert.ok(+px>=left && +px<=right && +py>=top && +py<=bottom);
      }
    }
    assert.equal(mask,foundMask);
  }
  assert.deepEqual(new Set(await readdir(directory)),names);
  assert.deepEqual(classes,new Set(['residential','unclassified','pedestrian','living_street']));
  assert.ok(total>=600_000 && total<=1_500_000);
});

test('昼夜支路都有轻路缘，45倍为3与2像素，低倍率提前到达的数据不会现形', () => {
  const side={id:'local:1:1:residential',k:'residential'};
  for (const theme of ['day','night']) {
    const pal=capitalMapPalette(theme);
    function paint(scale) {
      const drawn=[];
      paintCapitalStreets([major,side],scale,pal,(r,_,color,width)=>drawn.push([r.id,color,Number(width.toFixed(6))]));
      return drawn;
    }
    assert.deepEqual(paint(17.99).filter(row=>row[0]===side.id),[]);
    assert.deepEqual(paint(18)[0],[side.id,pal.localStreetEdge,0.9]);
    assert.deepEqual(paint(45),[[side.id,pal.localStreetEdge,3],[major.id,pal.streetEdge,5],
      [side.id,pal.streetCore,2],[major.id,pal.streetCore,3.4]]);
    assert.notEqual(pal.localStreetEdge,pal.streetEdge);
  }
});
