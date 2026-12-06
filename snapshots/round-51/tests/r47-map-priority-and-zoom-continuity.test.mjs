import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import curated from './fixtures/round47-capital/capital-map-curated.js';
import {capitalCandidateProfile, capitalModeAllows} from '../src/map-levels.js';
import {capitalQuotaPitch, fillCapitalMapQuota} from '../src/capital-map-quota.js';
import {createRegionService} from '../src/catalog.js';

const scales = [.45,.6,.84999,.85,1.6,2.9,4,5.19999,5.2,5.20001,9.5,18,35];
const site = (id,rank,layer=2,x=0,y=0) => ({id,name:id,rank,layer,x,y});

test('登记地标仅在自己的正文与收藏档内领先，保位、店名和下辖数量不能反转这四级顺序',()=>{
  const base={name:'测试公园',kind:'facility',typeId:'ex.parks-gardens.urban-forest-park.metro-forest-park'};
  const marked={...base,anchorRole:'landmark',mapPriority:'ordinary'};
  const plain={...base,anchorRole:'facility',mapPriority:'landmark',childCount:200};
  const profile=(row,options)=>capitalCandidateProfile(row,{scale:.45,...options});
  assert.equal(profile({...marked,capitalWritten:true,capitalFavorite:true}).rank,620);
  assert.equal(profile({...base,mapPriority:'landmark'},{personalFavorite:true}).rank,520);
  assert.equal(profile({...marked,capitalFavoriteContainer:true,capitalNotableMemberCount:2}).rank,400);
  assert.equal(profile(marked).rank,300);
  assert.equal(profile({...plain,id:'05WC1',name:'浅草寺'},{written:true}).rank,600);
  for(const scale of scales){
    const choices=[[marked,{written:true,favorite:true},620],[plain,{written:true},600],
      [marked,{favorite:true},520],[plain,{personalFavorite:true},500]].map(([row,flags,rank])=>{
        const rated=capitalCandidateProfile(row,{scale,...flags});
        assert.equal(rated.rank,rank);
        return {...site('test-'+rank,rank),...rated};
      });
    for(const [index,first] of choices.slice(0,-1).entries()){
      const lower={...choices[index+1],retainedLayer:2};
      const attempts=[];
      fillCapitalMapQuota([lower,first],scale,2,row=>{attempts.push(row.id);return true;});
      assert.equal(attempts[0],first.id,'实际同子格首次派位 '+scale+' / '+first.rank);
    }
  }
});

test('铁路在四个相邻子格各有枢纽，最远一档仍给地标保留一个位置',()=>{
  const pitch=capitalQuotaPitch(.45);
  const hubs=[[0,0],[1,0],[0,1],[1,1]].map(([x,y],i)=>site('rail'+i,0,2,(x+.1)*pitch,(y+.1)*pitch));
  const locations=hubs.map((hub,i)=>site('written'+i,600,2,hub.x,hub.y));
  const placed=fillCapitalMapQuota(locations,.45,2,()=>true,hubs);
  assert.deepEqual([...placed],[['written0',2]]);
});

test('同子格和同父格的溢出有稿与收藏地点在所有倍率先于普通选材点获得名额',()=>{
  for (const scale of scales) for (const rank of [600,500]) for (const sharedParent of [false,true]) {
    const pitch=capitalQuotaPitch(scale), quota=scale<.85?1:2;
    const stage=[], overflow=[], shops=[];
    for(let i=0;i<quota*(sharedParent?2:1);i++) {
      const x=sharedParent && i>=quota ? pitch : 0;
      stage.push(site('A-stage'+i,600,2,x,0));
      overflow.push(site('B-overflow'+i,rank,2,x,sharedParent?pitch:0));
      shops.push(site('C-shop'+i,300,3,x,sharedParent?pitch:0));
    }
    const placed=fillCapitalMapQuota([...shops,...overflow,...stage],scale,3,()=>true);
    for(const row of stage) assert.equal(placed.get(row.id),2,row.id+' @ '+scale);
    for(const row of overflow) assert.equal(placed.get(row.id),3,row.id+' @ '+scale);
    assert.ok(shops.every(row=>!placed.has(row.id)));
  }
});

test('临时文字避让在 5.2 倍前后均能跨层重试，三次碰撞不能跳过后面的有稿或收藏',()=>{
  for (const scale of scales) {
    const rows=['a','b','c'].map(id=>site(id,600));
    rows.push(site('d-written',600),site('e-star',500),site('f-shop',100,3));
    const calls=[];
    const placed=fillCapitalMapQuota(rows,scale,3,(row,layer)=>{
      calls.push([row.id,layer]);
      if (row.id==='d-written') return layer===2?'reserved':true;
      return row.id==='e-star';
    });
    assert.deepEqual(calls.filter(([id])=>id==='d-written'),[['d-written',2],['d-written',3]]);
    assert.equal(placed.get('e-star'),2);
    assert.equal(placed.get('d-written'),3);
  }
});

test('仅开放第二档时，上帧第二档同分先试，超过当前视图范围的旧赢家按原顺序试排',()=>{
  const old={...site('z-old',500),retainedLayer:2};
  const first=site('a-new',500), written=site('written',600);
  const picks=(rows,place=()=>true)=>[...fillCapitalMapQuota(rows,.45,2,place).keys()];
  assert.deepEqual(picks([first,old]),['z-old']);
  assert.deepEqual(picks([first,old],row=>row!==old),['a-new']);
  assert.deepEqual(picks([first,old,written]),['written']);
  assert.deepEqual(picks([first,{...old,retainedLayer:3}]),['a-new']);
});

test('可见舞台在更细层真实出场后，有机会回到本层；同分新点仍要让位，高分和真实碰撞继续生效',()=>{
  const origin={...site('06IV9',600),retainedLayer:3};
  const newcomer={...site('06IW5',600),childCount:12};
  const landmark=site('higher',620);
  // 两个地点的原位徽章真正相碰，同一帧只能画其中一个。
  function resolve(rows,depth,reject) {
    const calls=[];
    const winners=fillCapitalMapQuota(rows,1.6,depth,(row,layer)=>{
      calls.push([row.id,layer]);
      return row.id!==reject && calls.every(([id])=>id===row.id || id===reject);
    });
    return {calls,winners:[...winners]};
  }
  assert.deepEqual(resolve([newcomer,origin],3).winners,[[origin.id,2]]);
  assert.deepEqual(resolve([newcomer,origin],2).winners,[[newcomer.id,2]]);
  assert.deepEqual(resolve([origin,newcomer,landmark],3).winners,[[landmark.id,2]]);
  const fallback=resolve([origin,newcomer],3,origin.id);
  assert.deepEqual(fallback.calls,[[origin.id,2],[newcomer.id,2]]);
  assert.deepEqual(fallback.winners,[[newcomer.id,2]]);
});

test('相邻子格同分的新地点给上帧地点先试原位，受限调剂只增一个子格名额且三档逐级包含',()=>{
  const stage=site('06IV9',600,2,644,635);
  const prior={...stage,retainedLayer:3};
  const neighbour=site('06IW5',600,2,647,647);
  const higher=['06IJ4','04QIP','06HYJ','06I0K'].map((id,i)=>site(id,620,2,649+10*i,550));
  const others=[site('06JB9',300,2,553,658),site('06JRS',600,3,568,628),site('06J2H',300,3,734,712)];
  const rows=[...higher,neighbour,...others,prior];
  function render(depth,canDrawOld=true) {
    const drawn=new Set(), attempts=[];
    const winners=fillCapitalMapQuota(rows,1.6,depth,(row,layer,pending)=>{
      attempts.push([row.id,layer]);
      if(row===neighbour){
        if([...pending].includes(prior))return 'retention';
        if(drawn.has(prior.id))return false;
      }
      if(row===prior && (!canDrawOld || drawn.has(neighbour.id)))return false;
      drawn.add(row.id);return true;
    });
    assert.deepEqual(new Set(winners.keys()),drawn);
    return {winners,attempts};
  }
  const coarse=render(2),detail=render(3),survey=render(4);
  assert.ok(!coarse.winners.has(neighbour.id) && !coarse.winners.has(prior.id));
  for(const fine of [detail,survey]){
    assert.equal(fine.winners.get(prior.id),3);
    assert.ok(!fine.winners.has(neighbour.id));
    assert.deepEqual(higher.map(row=>fine.winners.has(row.id)),[true,true,true,true]);
    assert.equal([...fine.winners].filter(([id])=>id===prior.id||higher.some(r=>r.id===id)).length,5);
    assert.ok([...fine.winners].filter(([,layer])=>layer<=3).length<=8);
  }
  for(const id of coarse.winners.keys())assert.ok(detail.winners.has(id),id);
  for(const id of detail.winners.keys())assert.ok(survey.winners.has(id),id);
  const rejected=render(3,false);
  assert.equal(rejected.winners.get(neighbour.id),2,'原位实物或文字失败时释放暂缓的同分地点，仍可回到二层');
  assert.ok(!rejected.winners.has(prior.id));
});

test('严格更高分实绘、父格总额及倍率共同约束调剂，铁路、同分、低分或第二次借位均无额外名额',()=>{
  const base=Array.from({length:4},(_,i)=>({...site('winner'+i,600),retainedLayer:3}));
  const prior={...site('old',520),retainedLayer:3};
  const every=()=>true;
  const fill=(occupied,rows=[prior],scale=1.6,depth=3)=>fillCapitalMapQuota(rows,scale,depth,every,occupied);
  const valid=fill(base);
  assert.equal(valid.get(prior.id),3,'普通角色有稿的600分也强于520分');
  assert.equal(fill(base,[prior,{...prior,id:'second'}]).size,5);
  for(const row of [{...prior,retainedLayer:null},{...prior,rank:499}])assert.ok(!fill(base,[row]).has(row.id));
  assert.ok(!fill([{...base[0],rank:520},...base.slice(1)]).has(prior.id));
  assert.ok(!fill([{...base[0],retainedLayer:undefined},...base.slice(1)]).has(prior.id));
  const smaller=base.slice(0,2).map(row=>({...row,retainedLayer:3}));
  assert.ok(!fill(smaller,[prior],.45).has(prior.id),'广域三级两个普通名额不触发调剂');
  const p=capitalQuotaPitch(1.6),siblings=base.map((r,i)=>({...r,id:'sibling'+i,x:p}));
  assert.ok(!fill([...base,...siblings]).has(prior.id),'父格8/8全为高分时保持硬上限');
  const layerFour=Array.from({length:6},(_,i)=>({...site('four'+i,620),retainedLayer:4}));
  const oldFourth={...site('old-fourth',600,4),retainedLayer:4};
  assert.equal(fill(layerFour,[oldFourth],1.6,4).get(oldFourth.id),4,'排摸的第4层也可使用一次调剂');
});

test('同父格的末一个可用选材名额给已显示的高分点，后来高分实际落败则补回低分舞台',()=>{
  const row=(id,rank,layer,x,y)=>site(id,rank,layer,x,y);
  const old={...row('old',600,2,0,0),retainedLayer:3};
  const stage=[row('a',620,2,0,0),row('b',620,2,0,0)];
  const newLow=[row('low-a',300,2,130,0),row('low-b',300,2,0,130)];
  const high=[row('c',620,3,0,0),row('d',620,3,0,0),row('e',620,3,130,0),row('f',620,3,0,130)];
  const rows=[...stage,...high,...newLow,old];
  const draw=(depth,reject)=>fillCapitalMapQuota(rows,1.6,depth,r=>r.id!==reject);
  const stageView=draw(2),detail=draw(3),survey=draw(4);
  assert.equal(detail.size,8);
  assert.equal(detail.get(old.id),3);
  for(const r of [...stage,...high])assert.ok(detail.has(r.id));
  assert.equal(newLow.filter(r=>detail.has(r.id)).length,1);
  for(const id of stageView.keys())assert.ok(detail.has(id));
  for(const id of detail.keys())assert.ok(survey.has(id));
  for(const rejected of ['old','f']) {
    const restored=draw(3,rejected);
    assert.equal(restored.size,8);
    assert.ok(newLow.every(r=>restored.get(r.id)===2),'预估候选实际没画出时，低分地点可以补回原来的舞台额度');
  }
});

test('三次撞字后，有空额的原三档公共舞台仍须真实试排，同分新舞台继续限次',()=>{
  const prior={...site('04GAP',300),retainedLayer:3};
  const other=site('never-drawn',300);
  const blockers=['one','two','three'].map(id=>site(id,600,3));
  const stage=['a','b'].map(id=>({...site(id,600),retainedLayer:2}));
  const calls=[];
  const placed=fillCapitalMapQuota([other,prior,...blockers],5.2,3,(row,layer)=>{
    calls.push([row.id,layer]);return row.id===other.id;
  },stage);
  assert.deepEqual(calls,[['one',3],['three',3],['two',3],['04GAP',3]]);
  assert.ok(!placed.has(prior.id) && !placed.has(other.id));
  assert.equal(fillCapitalMapQuota([other,prior,...blockers],5.2,3,row=>row===prior,stage).get(prior.id),3);
});

test('八个已核实业态在广域精选和近中景分片选材都不出现，住宅有稿或收藏仍按原档显示',async()=>{
  const places=[
    ['00OP1','Fan Art工业','poi','in.living-work.plant-logistics.industrial-plant'],
    ['05AKI','女装沙龙 Leaf Style','poi','in.adult.video-dating.josou-salon'],
    ['05DNW','アールズ&麗','poi','in.adult.video-dating.josou-salon'],
    ['04HLC','Tornare日本桥滨町','facility','ex.residential-district.danchi-newtown-tower.bay-tower-district'],
    ['04LPL','胜哄View Tower','facility','ex.residential-district.danchi-newtown-tower.bay-tower-district'],
    ['04LI9','DEUX TOURS WEST','facility','in.living-work.housing-interior.tower-mansion'],
    ['02F3Z','Zto Auto & ニッコリ広場','poi','in.specialty.outdoor-living-pet.auto-moto-dealer'],
    ['088IH','饭岛石材','poi','in.specialty.outdoor-living-pet.butsudan-incense']
  ];
  const publishedIds=new Set(curated.map(([id])=>id));
  const localRows=[];
  for(const [id,name,kind,classificationId] of places) {
    const row={id,name,kind,classificationId,hasSummary:true};
    localRows.push({...row,coordinates:{x:1,y:2}});
    assert.ok(!publishedIds.has(id),id);
    for(const scale of scales.filter(value=>value<18)) assert.equal(capitalModeAllows(row,'detail',scale,false,false),false,id);
    if(!classificationId.startsWith('in.specialty.')) {
      assert.equal(capitalModeAllows(row,'ultra',34.99,false,false),false,id);
      assert.equal(capitalModeAllows(row,'ultra',35,false,false),true,id);
    }
  }
  localRows.push({id:'featured-cafe',name:'特色咖啡',kind:'poi',classificationId:'in.dining.cafe-sweets.boutique-cafe',hasSummary:true,coordinates:{x:1,y:2}});
  const index={runtimeSource:{kind:'overture'},views:[{code:'metro',regionCodes:['13'],mapPath:'map.json'}],
    canonicalPlaces:{parts:[],spatialIndex:{parts:[{path:'spatial.json',regionCodes:['13'],bounds:[0,0,8,8]}],stationParts:[]}}};
  const resources={'map.json':{mapAnchors:[],transport:{capitalRailVersion:1,railStations:[],railways:[]}},'spatial.json':{rows:localRows}};
  const service=createRegionService({index,baseUrl:'https://test.invalid/',fetcher:async url=>Response.json(resources[new URL(url).pathname.split('/').at(-1)])});
  for(const scale of [2.89,2.9,5.2,9.5,17.99]) {
    const view=await service.viewport('metro',[0,0,8,8],{mode:'detail',scale});
    for(const [id] of places) assert.ok(!view.entities.some(row=>row.id===id),id+' @ '+scale);
    assert.equal(view.entities.some(row=>row.id==='featured-cafe'),scale>=2.9);
  }
  const housing={name:'丰岛五丁目团地',kind:'facility',classificationId:'ex.residential-district.danchi-newtown-tower.kodan-ur-danchi',hasSummary:true};
  for(const [written,favorite,rank] of [[true,true,600],[false,true,500]]) {
    assert.deepEqual(capitalCandidateProfile(housing,{scale:.45,written,favorite}),{layer:2,rank,childCount:0});
  }
});

test('四个小型商户以普通精选出场，公共体育馆保留舞台资格，整表仍覆盖 251 个市区町村',()=>{
  const table=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/round47-capital/capital-map-medium/place-directory.json.gz',import.meta.url))));
  const districts=new Set();
  for (const [id] of curated) {
    const admin=table.places[id]?.[5];
    assert.ok(admin,id); districts.add(admin);
  }
  assert.equal(districts.size,251);
  for(const id of ['08WYJ','06YQI','06J34','0B52C']) {
    const [,name,,,type,classificationId,kind]=curated.find(([key])=>key===id);
    for(const scale of [.45,2.9,9.5]) {
      const row={id,name,type,classificationId,kind,hasSummary:true};
      assert.deepEqual(capitalCandidateProfile(row,{scale}),{layer:3,rank:100,childCount:0},id);
    }
  }
  const gym={name:'市民综合体育馆',kind:'facility',classificationId:'in.culture-leisure.sports-onsen.civic-gym-budokan'};
  assert.deepEqual(capitalCandidateProfile(gym,{scale:.45}),{layer:2,rank:300,childCount:0});
});
