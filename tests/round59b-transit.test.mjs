import assert from 'node:assert/strict';
import test from 'node:test';
import {geo2TransitVersion,loadTransitService} from '../src/transit-service.js';
import {computeCastTravelOptions} from '../src/cast-drama-actions.js';

function installedPacks() {
  const files = new Map(), reads = [];
  const common = {resources:[]}, region = {resources:[]};
  const point = i=>[140+i*0.02,43];
  function put(pack,name,kind,records) {
    const path = 'data/national/geo2/'+name+'.json';
    files.set(path,{records});
    pack.resources.push({path,layer:'rail-'+kind});
  }
  const groups = ['A','B','C','D','E'].map((id,i)=>({id,name:'同名车站',xy:point(i)}));
  put(common,'groups-common','groups',groups.slice(0,2));
  put(region,'groups-region','groups',groups.slice(2));
  put(common,'platforms-first','platforms',groups.slice(0,3).map(g=>({id:'p'+g.id,group:g.id,xy:g.xy})));
  put(region,'platforms-second','platforms',groups.slice(3).map(g=>({id:'p'+g.id,group:g.id,xy:g.xy})));
  const track = (id,a,b)=>({id,xy:[point(a),point(b)]});
  put(common,'tracks','tracks',[track('ab',0,1),track('bc',1,2)]);
  put(region,'tracks-more','tracks',[track('de',3,4)]);
  put(common,'arcs','arcs',[{id:'r1',tracks:['ab']},{id:'r2',tracks:['bc']}]);
  put(region,'arcs-more','arcs',[{id:'r3',tracks:['de']}]);
  const leg = (a,b,seconds,...arcs)=>({a:'p'+a,b:'p'+b,seconds,arcs});
  put(common,'services-first','services',[{id:'express',name:'快车',kind:'express',direction:'both',stops:['pA','pC'],
    legs:[leg('A','C',120,'r1','r2'),leg('A','B',1,'r1')] }]);
  put(region,'services-second','services',[{id:'island',name:'当地电车',kind:'local',direction:'forward',legs:[leg('D','E',60,'r3')]}]);
  put(region,'confirmed-connections','transferLinks',[{id:'one-bridge',a:'pC',b:'pD',seconds:240,direction:'both'}]);
  put(common,'airports','airports',[{id:'air:F1',name:'岛上机场',xy:[129,31]},{id:'air:F2',name:'大陆机场',xy:[137,34]}]);
  put(common,'flights','flights',[{id:'F01',a:'air:F1',b:'air:F2',direction:'forward',seconds:6000}]);
  const fetcher = Object.assign(() => {throw Error('当前安装没有首都圈数据');},{
    regionIndex:{packageMode:true,activeRegionCodes:['01'],geo2Offline:{common,region}},
    async readJson(path) { reads.push(path); return files.get(path); },
  });
  const entity = id=>({id,kind:'station',name:'任意显示名'});
  return {fetcher,reads,common,region,entity,point,files};
}

test('正常交通入口合并同层分片；快车按停站顺序、正反轨迹、跨包换乘及单行方向计算', async()=>{
  const {fetcher,reads,files,entity,point} = installedPacks();
  const [a,b] = await Promise.all([loadTransitService({fetcher}),loadTransitService({fetcher})]);
  assert.equal(reads.length,files.size);
  assert.equal(new Set(reads).size,files.size);
  const estimate=(from,to,service=a)=>service.estimateAll({origin:entity(from),destination:entity(to)}).estimates;
  assert.equal(estimate('A','E',b).public_transit.referenceSeconds,1080);
  assert.deepEqual(estimate('A','E').public_transit.railPath.lineSegments.map(s=>s.lineLabel),['快车','当地电车']);
  assert.equal(estimate('A','B').public_transit.ok,false,'没有列为经停就不能上车');
  assert.equal(estimate('E','A').public_transit.ok,false,'区域内的单向车不可逆行');
  assert.deepEqual(estimate('C','A').public_transit.railPath.geometryPaths.map(s=>s.points),[
    [point(2),point(1)],[point(1),point(0)],
  ]);
  assert.equal(estimate('A','E').driving.ok,false);
  assert.equal(estimate('A','E').bicycle.ok,false);
  assert.equal(estimate('A','E').walking.ok,false);
});

test('已验证近距或车站编号可作端点；重名文字、远处岛屿及反向航班不会造出路线',async()=>{
  const {fetcher,entity,point} = installedPacks();
  const service = await loadTransitService({fetcher});
  const estimate=(origin,destination)=>service.estimateAll({origin,destination}).estimates;
  const near = {id:'map-pin',coordinates:[point(0)[0]+0.0003,43],name:'自由名称'};
  assert.equal(estimate(near,entity('C')).public_transit.ok,true);
  const named = {id:'unmatched',name:'同名车站',originalName:'A',coordinates:[141,42]};
  assert.equal(estimate(named,entity('C')).public_transit.ok,false);
  assert.equal(estimate(named,entity('C')).driving.ok,false);
  const flight=estimate(entity('air:F1'),entity('air:F2'));
  assert.equal(flight.public_transit.modeLabel,'航班');
  assert.equal(flight.public_transit.minutes,100);
  assert.equal(flight.walking.ok,false);
  assert.equal(estimate(entity('air:F2'),entity('air:F1')).public_transit.ok,false);
  const opts=computeCastTravelOptions({originPlace:entity('air:F1'),destinationPlace:entity('air:F2'),
    transitResult:{estimates:flight}});
  assert.ok(opts.modes.some(mode=>mode.id==='public_transit' && mode.label.includes('航班')));
});

test('切换已安装资料使网络缓存失效；撤掉区域包就失去跨包线路',async()=>{
  const {fetcher,common,entity,reads}=installedPacks();
  const initial=geo2TransitVersion(fetcher);
  const service=await loadTransitService({fetcher});
  assert.ok(service.estimateAll({origin:entity('A'),destination:entity('D')}).estimates.public_transit.ok);
  const before=reads.length;
  fetcher.regionIndex={...fetcher.regionIndex,geo2Offline:{common}};
  assert.notEqual(geo2TransitVersion(fetcher),initial);
  const unloaded=await loadTransitService({fetcher});
  assert.equal(unloaded.estimateAll({origin:entity('A'),destination:entity('D')}).estimates.public_transit.ok,false);
  assert.deepEqual(reads.slice(before),common.resources.map(r=>r.path));
});

test('安装覆盖东京的 GEO2 首都圈补包时，按文件目录判断首都圈旧铁路是否在场',async()=>{
  const {fetcher,entity}=installedPacks();
  fetcher.regionIndex.activeRegionCodes = ['13'];
  fetcher.chunkFor = () => undefined;
  const baseline = {transitTime:{load(){throw Error('该资料未安装');}}};
  const service = await loadTransitService({baseline,fetcher});
  assert.equal(service.estimateAll({origin:entity('A'),destination:entity('E')}).estimates.public_transit.minutes,18);
});
