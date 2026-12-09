import assert from 'node:assert/strict';
import test from 'node:test';
import {createGeo2Transit} from '../src/geo2-transit.js';
import {createTransitService} from '../src/transit-service.js';
import {stopPair} from '../src/rail-line-edits.js';
import {buildTransitRouteOverlay as overlay} from '../src/transit-route-overlay.js';
import {resolveRouteEntity} from '../ui/map.js';
import {buildTrafficComment,inputChannelPlaceText} from '../src/traffic-comment.js';
import {computeCastTravelOptions} from '../src/cast-drama-actions.js';
import {compactTravelLabel} from '../ui/narrow-route-details.js';
import {resolveNationalRailStation} from '../src/national-rail-skeleton.js';

test('京都与山科的正式地点各自进入正确站群，同名歧义和店铺不扩大接驳范围',()=>{
  const groups = [
    {id:'006079',name:'京都',xy:[135.75984,34.98692]},
    {id:'006043',name:'山科',xy:[135.81736,34.99179]},
    {id:'006046',name:'京阪山科',xy:[135.8168,34.9924]},
  ];
  const network = rows => createGeo2Transit([
    ['groups',rows],['platforms',rows.map(row=>({id:'p'+row.id,group:row.id,xy:row.xy}))],
  ],resolveNationalRailStation);
  const rail=network(groups), station={kind:'station',type:'车站'};
  const kyoto={longitude:135.75932,latitude:34.98517};
  const yamashina={longitude:135.81658,latitude:34.9926};
  assert.equal(rail.stopFor({...station,id:'0F2WX',name:'京都站'},kyoto)?.id,'006079');
  assert.equal(rail.stopFor({...station,id:'0F39Y',name:'山科站'},yamashina)?.id,'006043');
  assert.equal(rail.stopFor({...station,id:'0F39Z',name:'京阪山科站'},yamashina)?.id,'006046');
  assert.equal(rail.stopFor({id:'shop',name:'京都站',type:'商场'},kyoto),null);
  const ambiguity=network([...groups,{...groups[1],id:'separate-same-name'}]);
  assert.equal(ambiguity.stopFor({...station,id:'0F39Y',name:'山科站'},yamashina),null);
  assert.equal(ambiguity.stopFor({...station,id:'0F39Y',name:'山科站',stationId:'006043'},yamashina)?.id,'006043');
});

function nationalFixture() {
  const coords = {A:[138,35],B:[139,35],C:[140,35],D:[139,36],F:[140.01,35],G:[135,34],H:[130,31]};
  const stations = ['A','B','C','D'].map(id => ({id,name:id+'站',xy:coords[id]}));
  const platforms = stations.map(s => ({id:s.id+'p',group:s.id,xy:s.xy}));
  const bend = [138.4,35.3];
  const network = createGeo2Transit([
    ['groups',stations],['platforms',platforms],
    ['tracks',[{id:'west',xy:[coords.B,bend,coords.A]}, {id:'east',xy:[coords.B,coords.C]},
      {id:'branch',xy:[coords.D,coords.B]}]],
    ['arcs',[{id:'ab',tracks:['-west']},{id:'bc',tracks:['east']},{id:'bd',tracks:['-branch']}]],
    ['services',[{id:'L',name:'干线',kind:'local',direction:'both',legs:[
      {a:'Ap',b:'Bp',arcs:['ab'],seconds:60},{a:'Bp',b:'Cp',arcs:['bc'],seconds:120},
      {a:'Bp',b:'Dp',arcs:['bd'],seconds:180},
    ]}]],
    ['airports',['F','G','H'].map(id=>({id,name:id+'机场',xy:coords[id]}))],
    ['transferLinks',[{id:'cx',a:'Cp',b:'F',seconds:300,direction:'both'}]],
    ['flights',[{id:'g1',name:'一程',a:'F',b:'G',seconds:3600,direction:'forward'},
      {id:'g2',name:'二程',a:'G',b:'H',seconds:5400,direction:'forward'}]],
  ]);
  const estimate = (a,b) => network.route(network.stopFor({id:a,kind:'station'}),network.stopFor({id:b,kind:'station'}));
  return {estimate,coords,bend,network};
}

test('全国实算只取本次所经支线；反向弯折、换目的地、缓存和清除各自独立',()=>{
  const {estimate,coords,bend} = nationalFixture();
  const first = estimate('A','C'), a = overlay(first);
  assert.strictEqual(overlay(first),a);
  assert.deepEqual(a.paths.map(p=>p.points),[[coords.A,bend,coords.B],[coords.B,coords.C]]);
  assert.deepEqual(a.segments.map(s=>[s.label,s.minutes]),[['干线',3]]);
  assert.equal(a.minutes,3);
  assert.deepEqual(overlay(estimate('D','A')).paths.map(p=>p.points),[[coords.D,coords.B],[coords.B,bend,coords.A]]);
  for (const empty of [null,estimate('H','A'),{ok:false,railPath:first.railPath},{...first,mode:'walking'}]) {
    const cleared = overlay(empty);
    assert.deepEqual([cleared.paths,cleared.transfers,cleared.segments],[[],[],[]]);
    assert.equal(cleared.labelPoint,null);
  }
});

test('铁路换机场与同机场换航班都有落点，国内航段和显式接驳携带示意线及计算用时',()=>{
  const {estimate,coords} = nationalFixture(), e = estimate('A','H'), r = overlay(e);
  assert.deepEqual(r.paths.map(p=>[p.kind,p.schematic]),[['rail',false],['rail',false],['transfer',true],['flight',true],['flight',true]]);
  assert.deepEqual(r.transfers.map(s=>s.point),[coords.C,coords.G]);
  assert.deepEqual(r.transfers.map(s=>s.stationId),['C','G']);
  assert.deepEqual(r.segments.map(s=>s.minutes),[3,5,60,90]);
  assert.equal(r.minutes,158);
  assert.deepEqual(r.paths.at(-1).points,[coords.G,coords.H]);
  assert.ok(r.segments.every(s=>s.point.every(Number.isFinite)));
});

function metroFixture({personal=false,noTrack=false}={}) {
  const base = [15583000,4238000];
  const pos = {A:[0,0],B:[800,0],C:[850,80],D:[1600,80],E:[2850,240],X:[0,1820]};
  const degrees = ([x,y]) => [(base[0]+x)/6378137*180/Math.PI,
    (2*Math.atan(Math.exp((base[1]+y)/6378137))-Math.PI/2)*180/Math.PI];
  const anchor = Object.entries(pos).map(([stationId,p]) => {
    const [longitude,latitude] = degrees(p);
    return {stationId,regionId:'tokyo',label:stationId+'站',longitude,latitude};
  });
  const track = (id,lineId,a,b,seconds) => ({edgeId:id,lineId,fromStationId:a,toStationId:b,referenceTravelSeconds:seconds,
    trackDistanceKm:1,trackPointPath:noTrack && a==='A' ? [] : [pos[a],[(pos[a][0]+pos[b][0])/2,pos[b][1]+120],pos[b]]});
  const edges = [track('ab','L','A','B',120),track('cd','M','C','D',180),track('cx','M','C','X',120)];
  const transferLinks = [{edgeId:'inside',kind:'station_internal_transfer',fromStationId:'B',toStationId:'C',referenceTravelSeconds:240}];
  const data = {projection:{originEpsg3857Metres:base},stationAnchors:anchor,model:{rail:{initialWaitMinutes:3}},
    railNetwork:{lines:['L','M'].map(lineId=>({lineId,label:lineId+'线'})),edges,transferLinks}};
  const railLineEdits = personal ? {P:{id:'P',name:'自建线',stations:{},
    sections:[{id:'p',stops:['D','E'],removedEdges:[],minutes:{[stopPair('D','E')]:7}}]}} : {};
  const service = createTransitService({fields:{transitTime:data},railLineEdits});
  const station = id => ({id,type:'station',mapStationId:id});
  const near = (id,p) => ({id:'door'+id,regionCode:'13',name:id+'出口',coordinates:degrees(p),railAccessStation:station(id)});
  const estimate = (a,b) => service.estimateAll({origin:a,destination:b}).estimates.public_transit;
  return {estimate,station,near,pos,degrees};
}

test('首都圈换乘、两端步行、个人示意线均来自所经边；未采用的官线支线不进结果',()=>{
  const {estimate,station,near,pos,degrees} = metroFixture({personal:true});
  const start = near('A',[-200,0]), end = near('E',[3000,240]);
  const e = estimate(start,end), r = overlay(e);
  assert.deepEqual(r.paths.map(p=>[p.kind,p.schematic]),[
    ['access',true],['rail',false],['transfer',true],['rail',false],['rail',true],['access',true]]);
  assert.deepEqual(r.transfers.map(t=>t.point),[degrees(pos.B),degrees(pos.D)]);
  assert.deepEqual(r.segments.map(s=>s.label),['步行接驳','L线','站内换乘','M线','换乘','自建线','步行接驳']);
  assert.equal(r.segments[1].minutes,5,'始发候车三分钟加乘车两分钟');
  assert.equal(r.segments[2].minutes,4);
  assert.equal(r.segments[4].minutes,5,'同站换个人线路的原始换乘耗时');
  assert.equal(r.segments[5].minutes,7,'个人保存的站间时间');
  assert.deepEqual(r.paths[4].points,[degrees(pos.D),degrees(pos.E)]);
  assert.deepEqual(r.paths.at(-1).points.at(-1),end.coordinates);
  assert.equal(r.minutes,e.minutes);
  const back = overlay(estimate(station('E'),station('A')));
  assert.deepEqual(back.paths[0].points,[degrees(pos.E),degrees(pos.D)]);
  assert.equal(back.paths.filter(p=>p.kind==='rail' && !p.schematic).length,2);
  assert.deepEqual(overlay(estimate(station('C'),station('D'))).paths.map(p=>p.kind),['rail']);
});

test('官方站间只有时刻而缺轨迹时保留经过时间，不能补两站直线覆盖真实支线',()=>{
  const {estimate,station} = metroFixture({noTrack:true});
  const r = overlay(estimate(station('A'),station('B')));
  assert.equal(r.minutes,5);
  assert.deepEqual(r.paths,[]);
  assert.equal(r.segments[0].label,'L线');
  assert.ok(r.segments[0].point.every(Number.isFinite));
});

test('全国近站角色、绑定上级车站的店面与机场末端接驳，来回都只画确有坐标的短示意线',async()=>{
  const {network,coords} = nationalFixture();
  const station = id => ({id,kind:'station',coordinates:coords[id],regionCode:'13'});
  const origin = {id:'cast',name:'在车站旁的角色',coordinates:[138.00035,35],regionCode:'13'};
  const shop = {id:'shop',name:'站前商店',coordinates:[140,35.00035],regionCode:'13',parentId:'C',personalParentEdited:true};
  const store = await resolveRouteEntity(shop,{resolve:async id=>station(id)});
  assert.equal(store.railAccessStation.id,'C');
  for (const fields of [undefined,{transitTime:{railNetwork:{lines:[],edges:[]}}}]) {
    const service = createTransitService({fields,geo2:network});
    const plan = (a,b) => service.estimateAll({origin:a,destination:b}).estimates.public_transit;
    for (const [a,b,start,end] of [[origin,store,coords.A,coords.C],[store,origin,coords.C,coords.A]]) {
      const e = plan(a,b), r = overlay(e);
      assert.equal(e.referenceSeconds,180);
      assert.equal(e.hasUntimedAccess,true);
      assert.deepEqual(r.paths.map(p=>p.kind),['access','rail','rail','access']);
      assert.deepEqual(r.paths[0],{kind:'access',schematic:true,points:[a.coordinates,start]});
      assert.deepEqual(r.paths.at(-1),{kind:'access',schematic:true,points:[end,b.coordinates]});
      assert.deepEqual(r.segments.map(s=>[s.label,s.minutes]),[['末端接驳',null],['干线',3],['末端接驳',null]]);
      assert.equal(r.durationLabel,'站间约 3 分钟');
      const trip = {origin:{label:a.name},destination:{label:b.name},mode:'public_transit',estimate:e};
      const comment = buildTrafficComment(trip);
      assert.ok(comment.includes('站间约3分钟，未计入末端接驳时间'));
      assert.equal(inputChannelPlaceText(comment,'EX',true),b.name+'。');
      const travel = computeCastTravelOptions({originPlace:a,destinationPlace:b,transitResult:{estimates:{public_transit:e}}});
      assert.equal(travel.modes[0].label,'电车 站间约3分');
      assert.equal(compactTravelLabel('public_transit',e,true),'公交 站间3分');
    }
    const airportShop = {id:'terminal-shop',name:'机场商店',coordinates:[130.0003,31],regionCode:'13'};
    const air = overlay(plan(station('A'),airportShop));
    assert.deepEqual(air.paths.at(-1),{kind:'access',points:[coords.H,airportShop.coordinates],schematic:true});
    assert.equal(air.minutes,158);
    for (const entity of [{...store,coordinates:[128,31]}, {...store,coordinates:undefined},
      {...station('C'),coordinates:[140.0002,35]}]) {
      const e = plan(station('A'),entity);
      assert.equal(e.ok,true,'已明确的站到站行程仍可用');
      assert.equal(e.hasUntimedAccess,entity.kind === 'station' ? undefined : true);
      assert.equal(overlay(e).durationLabel,entity.kind === 'station' ? '全程约 3 分钟' : '站间约 3 分钟');
      assert.ok(overlay(e).paths.every(p=>p.kind !== 'access'));
    }
    assert.equal(plan(origin,{id:'offshore',regionCode:'13',coordinates:[128,31]}).ok,false);
  }
});
