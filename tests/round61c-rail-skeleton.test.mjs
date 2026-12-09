import assert from 'node:assert/strict';
import test from 'node:test';
import {getNationalRailSkeleton, resolveNationalRailStation} from '../src/national-rail-skeleton.js';

const network = getNationalRailSkeleton();

test('47府县的离线门户直接归入实际车站弧，已有地点编号和N02站群两种入口一致',()=>{
  const portals = network.stations.filter(s=>s.gateway);
  const prefs=Array.from({length:47},(_,i)=>String(i+1).padStart(2,'0'));
  assert.deepEqual(portals.map(s=>s.prefCode).sort(),prefs);
  const ids = new Set(network.stations.map(s=>s.id));
  assert.equal(ids.size,network.stations.length);
  const served = new Set(network.corridors.flatMap(c=>c.stationIds));
  assert.deepEqual(served,ids);
  for (const s of network.stations) {
    assert.match(s.id,/^[0-9A-Z]{5}$/u);assert.ok([1,2,3].includes(s.rank));
    assert.ok(s.coordinates.every(Number.isFinite));assert.equal(s.prefCode,s.regionCode);
    assert.equal(resolveNationalRailStation(s.stationId),s);assert.equal(resolveNationalRailStation(s.id),s);
  }
  for (const [id,name] of [['03YE5','东京站'],['05DK2','新宿站'],['0F8MU','神户三宫站'],['127UB','那霸机场站']]) {
    assert.equal(resolveNationalRailStation(id).name,name);
  }
  assert.equal(resolveNationalRailStation('n02_station_003785').id,'03YE5');
  assert.deepEqual(resolveNationalRailStation('0F8MU').aliases,['神戸三宮','神戸三宮駅']);
  for (const station of network.stations) assert.ok(station.routeLabel.endsWith(' '+station.name));
  assert.equal(resolveNationalRailStation('不存在'),null);
});

function metresFromSegment(x,y,a,b) {
  const lonScale=Math.cos(y*Math.PI/180);
  const dx=(b[0]-a[0])*lonScale,dy=b[1]-a[1],px=(x-a[0])*lonScale,py=y-a[1];
  const fraction=Math.max(0,Math.min(1,(px*dx+py*dy)/(dx*dx+dy*dy || 1)));
  return 111195*Math.hypot(px-fraction*dx,py-fraction*dy);
}

test('全国主线只画源轨上的独立笔画，沖绳和四岛之间无跨海虚接，每个门户实际位于其归属走廊旁',()=>{
  assert.match(network.source.catalogSha256,/^[a-f0-9]{64}$/u);
  for (const kind of ['shinkansen','trunk'])assert.ok(network.corridors.some(c=>c.kind===kind));
  for (const c of network.corridors) {
    for (const points of c.paths) {
      assert.ok(points.length>=2);
      for (const [lon,lat] of points) assert.ok(lon>122&&lon<148&&lat>24&&lat<46);
      const island = points[0][1]<28;
      assert.ok(points.every(p=>(p[1]<28)===island),'那霸只接本岛轨道 '+c.name);
    }
  }
  for (const station of network.stations) {
    const [x,y]=station.coordinates;
    const owning=network.corridors.filter(c=>c.stationIds.includes(station.id));
    const closest=Math.min(...owning.flatMap(c=>c.paths.flatMap(path=>path.slice(1).map((b,i)=>metresFromSegment(x,y,path[i],b)))));
    assert.ok(closest<800,station.name+' 距最近已关联实际轨道 '+Math.round(closest)+'m');
  }
});

test('个人改线只移除同运营商同线路逐点相同的整笔轨道；局部绕线保留同名全国背景',()=>{
  const sample=network.corridors.find(c=>c.name==='函馆至新函馆北斗');
  const edit={id:'test',operator:sample.operator,originalName:sample.sourceLine,paths:[{schematic:true,points:[[140.7,41.8],[140.66,41.9]]}]};
  const unknown={...edit,operator:'另一个运营商'};
  assert.deepEqual(network.corridorsFor([unknown]),network.corridors);
  assert.deepEqual(network.corridorsFor([{id:'user-new',name:'我的线路',paths:[]}]),network.corridors);
  assert.deepEqual(network.corridorsFor([edit]),network.corridors);
  const identicalPath=sample.paths[0], exact={...edit,paths:[{points:[...identicalPath].reverse()}]};
  const list=[exact], selected=network.corridorsFor(list);
  assert.equal(network.corridorsFor(list),selected);
  const strokes=rows=>rows.flatMap(c=>c.paths);
  assert.equal(strokes(selected).length,strokes(network.corridors).length-1);
  assert.ok(!strokes(selected).includes(identicalPath));
  assert.ok(selected.some(c=>c.name==='北海道新干线'));
  assert.deepEqual(network.corridorsFor([{...exact,operator:'另一个运营商'}]),network.corridors);
  assert.deepEqual(network.corridorsFor([{...exact,paths:[{points:identicalPath.slice(0,1)}]}]),network.corridors);
  assert.equal(network.corridorsFor([]),network.corridors);
});
