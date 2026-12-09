import assert from 'node:assert/strict';
import test from 'node:test';
import {throughShinkansenServices} from '../data/shinkansen-through-services.js';
import {createGeo2Transit} from '../src/geo2-transit.js';

function timetableNetwork(service, removedArc) {
  const groups = service.stops.map((id,i)=>({id:'station-'+i,name:'station-'+i,xy:[130+i/10,34]}));
  const platforms = groups.map((g,i)=>({id:service.stops[i],group:g.id,xy:g.xy}));
  const ids = new Set(service.legs.flatMap(leg=>leg.arcs).map(id=>id.replace(/^-/u,'')));
  if (removedArc) ids.delete(removedArc);
  const arcs = [...ids].map(id=>({id,tracks:[id]}));
  const tracks = [...ids].map(id=>({id,xy:[[130,34],[131,34]]}));
  const network = createGeo2Transit([['groups',groups],['platforms',platforms],['arcs',arcs],['tracks',tracks]]);
  return (start,end)=>network.route(
    network.stopFor({kind:'station',id:groups[start].id}),network.stopFor({kind:'station',id:groups[end].id}));
}

test('JR 直通示例保留列车方向、真实停站停时与既有轨迹；首站等车不进各层展示',()=>{
  for (const [id,first,last,total,group] of [
    ['jr-nozomi17',0,9,237,'のぞみ'],['jr-nozomi18',0,11,297,'のぞみ'],
    ['jr-hikari703','p006129_l53b4a141dcc7b','p006511_l7e30575640424',146,'ひかり'],
    ['jr-hikari702','p006511_l7e30575640424','p006129_l53b4a141dcc7b',146,'ひかり'],
    ['jr-sakura741','p006511_l7e30575640424','p009331_l5bb69a351bbcb',145,'さくら'],
    ['jr-sakura744','p009385_l5bb69a351bbcb',16,175,'さくら'],
  ]) {
    const service=throughShinkansenServices.find(s=>s.id===id);
    const stopIndex=key=>typeof key==='number' ? key : service.stops.indexOf(key);
    const route=timetableNetwork(service)(stopIndex(first),stopIndex(last));
    assert.equal(route.minutes,total,id);
    assert.equal(route.railPath.transferCount,0,id);
    assert.deepEqual(route.railPath.lineSegments.map(s=>s.lineLabel),[group],id);
    assert.equal(route.railPath.lineSegments[0].referenceTravelSeconds,route.referenceSeconds,id);
    assert.equal(route.railPath.routeSteps[0].waitSeconds,0,id);
    assert.ok(route.railPath.routeSteps.every(step=>step.paths.length>0 && step.paths.every(p=>p.kind==='rail' && !p.schematic)),id);
  }
});

test('中途上车按实发到达差；缺一段轨迹时不新造同名直通捷径',()=>{
  const nozomi=throughShinkansenServices.find(s=>s.id==='jr-nozomi17');
  const route=timetableNetwork(nozomi)(5,9); // 新大阪 11:02 → 广岛 12:27
  assert.equal(route.minutes,85);
  const missing=nozomi.legs[8].arcs[0].replace(/^-/u,'');
  const result=timetableNetwork(nozomi,missing)(0,9);
  // An independently evidenced alternative direction or service may still be available.
  assert.ok(!result || !result.railPath.lineSegments.some(s=>s.lineId===nozomi.id));
});
