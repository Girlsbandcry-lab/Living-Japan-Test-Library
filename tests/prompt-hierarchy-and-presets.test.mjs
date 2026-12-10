import assert from 'node:assert/strict';
import test from 'node:test';
import { createLivingAreaExpansion, renderLivingAreaExpansion } from '../src/living-area-expansion.js';
import { createCanonicalContextPreparer } from '../src/place-identities.js';
import { normalizePlaceExpansion } from '../src/place-expansion-options.js';
import { selectPeerPlaces } from '../src/peer-place-selection.js';
import { validateComponentFile } from '../src/portable-components.js';
import { effectivePeerQuota } from '../src/peer-quota-profiles.js';
import { mergePlaceTopology } from '../src/place-topology.js';
import { applyPlaceEdit } from '../src/place-edits.js';
import {introducedPlaceIds} from '../src/peer-place-selection.js';

const food = 'in.retail.convenience-super.konbini';
const books = 'in.specialty.books-craft-music.local-bookstore';
const row = (id, name, extra = {}) => ({ id, name, kind: 'poi', related: [], ...extra });
const settings = (options = {}) => ({ masterEnabled: true, groups: {}, peerQuotaScene: 'uniform', peerUniformQuota: 5, ...options });
function connect(parent, ...children) {
  for (const child of children) {
    parent.related.push({ kind: 'contains', id: child.id });
    child.related.push({ kind: 'within', id: parent.id });
  }
}
function graph(...rows) {
  return { canonicalPlaceContexts: { rows: Object.fromEntries(rows.map(entry => [entry.id, entry])), aliases: {}, adminNodes: {} } };
}
function preview(data, subject, set, packages = [], selected = []) {
  const plan = createLivingAreaExpansion(data, [subject.id], set, { random: () => 0 });
  return { ...renderLivingAreaExpansion(data, plan, packages, { diagnostics: { selected } }), plan };
}
function shoppingStreet() {
  const region = row('10001', '大片区', { livingAreaRole: 'large', summary: '大区简介' });
  const street = row('10002', '周边街圈', { livingAreaRole: 'small', summary: '街圈简介' });
  const outside = row('10003', '无关街圈', { livingAreaRole: 'small' });
  const mall = row('10004', '中野百老汇', { kind: 'facility', summary: '大楼简介' });
  const shop = row('10005', '咖啡店', { summary: '咖啡店简介', displayType: '咖啡店' });
  const neighbor = row('10006', '隔壁书店', { summary: '书店简介', displayType: '书店' });
  const second = row('10007', '站边旧书店', { displayType: '书店' });
  connect(region, street, outside); connect(street, mall); connect(mall, shop, neighbor, second);
  return { region, street, mall, shop, neighbor, second, data: graph(region, street, outside, mall, shop, neighbor, second) };
}

test('a shop shows its own introduction, keeps parent material and respects independent parent and outer-area settings', () => {
  const { data, shop, mall } = shoppingStreet();
  const packages = [{ id: 'body', placeId: shop.id, body: '店铺独立正文' }, { id: 'attachment', placeId: mall.id, materialFragmentId: 'tag', body: '楼内材料' }];
  const bound = [{ attached: true, packageId: 'attachment', entityId: mall.id }];
  const render = options => preview(data, shop, settings({ placeExpansion: options }), packages, bound).text;
  const normal = render({});
  assert.match(normal, /### 【周边街圈】（所属片区）\n街圈简介/);
  assert.match(normal, /### 【中野百老汇】（所在场所）\n大楼简介/);
  assert.match(normal, /### 【咖啡店】（大片区 › 周边街圈 › 中野百老汇）\n店铺独立正文/);
  assert.match(normal, /### 【大片区】（上级区域）\n大区简介/);
  assert.doesNotMatch(normal, /无关街圈/);
  const exclusive = {id:'season', placeId:shop.id, placeExclusive:true, body:'季节专属资料'};
  assert.match(preview(data,shop,settings({placeExpansion:{currentSummary:'withoutBody'}}),[exclusive]).text,/### 【咖啡店】（大片区 › 周边街圈 › 中野百老汇）\n咖啡店简介/);
  const building = render({grandparentEnabled:false});
  assert.match(building, /【中野百老汇】/);
  assert.match(building, /### 【周边街圈】/);
  assert.doesNotMatch(building, /### 【大片区】/);
  const wider = render({ outerAreaEnabled:true, grandparentSummary:false });
  assert.match(wider, /【咖啡店】（大片区 › 周边街圈 › 中野百老汇）/);
  assert.match(wider, /街圈简介/);
  assert.doesNotMatch(wider, /### 【大片区】|大区简介|无关街圈/);
  assert.match(render({parentEnabled:false,grandparentEnabled:false, currentSummary:'withoutBody'}), /楼内材料/);
  assert.doesNotMatch(render({parentEnabled:false,grandparentEnabled:false, currentSummary:'withoutBody'}), /大楼简介|咖啡店简介|### 【周边街圈】/);
  data.placeEdits = { overrides: { [shop.id]: {summary: ''} } };
  assert.match(render({}), /### 【咖啡店】（大片区 › 周边街圈 › 中野百老汇）\n店铺独立正文/);
});

test('a named building prints one heading, its own material first and grouped members immediately below', () => {
  const {data, mall} = shoppingStreet();
  const set = settings({ placeExpansion: {memberSummaries: 1} });
  const {text, plan} = preview(data, mall, set, [{id: 'body', placeId: mall.id, body: '【中野百老汇】\n楼内正文' }]);
  assert.equal(text.match(/【中野百老汇】/g).length, 1);
  assert.equal(plan.entries[0].members.length, 3);
  assert.deepEqual(plan.entries[0].peerLists, []);
  assert.match(text, /### 【中野百老汇】（大片区 › 周边街圈）\n楼内正文\n- 下辖地点：\n  - 咖啡店：咖啡店简介\n  - 书店：隔壁书店、站边旧书店/);
  assert.doesNotMatch(text, /书店简介|内部直属地点/);
  const lines = preview(data, mall, settings({placeExpansion:{memberSummaries:0}})).text;
  assert.match(lines, /书店：隔壁书店、站边旧书店/);
  assert.doesNotMatch(lines, /隔壁书店（书店）/);
  const off = preview(data, mall, settings({placeExpansion:{members:'areas'}}));
  assert.equal(off.plan.entries[0].members.length, 0);
});

test('地点展开采用最近的归纳签，无签则用分类全名，地点资料仍保留正式分类', () => {
  const {data,mall,shop,neighbor,second} = shoppingStreet();
  const tag = '咖啡和蛋糕，也有可以坐下来听的现场演出';
  data.materialLibrary = {categories:{
    hall:{id:'hall',layer:'IN',name:'综合演艺空间',expansionTag:tag},
    room:{id:'room',layer:'IN',parentId:'hall',name:'小型独立咖啡演出场'},
    books:{id:'books',layer:'IN',name:'小型旧书店'},
  }};
  shop.typeId='room'; neighbor.typeId='hall'; second.typeId='books';
  const {text}=preview(data,mall,settings({placeExpansion:{memberSummaries:0}}));
  assert.ok(text.includes(tag+'：咖啡店、隔壁书店'),text);
  assert.ok(text.includes('小型旧书店：站边旧书店'),text);
  assert.equal(data.materialLibrary.categories.room.name,'小型独立咖啡演出场');
});

test('category and total limits protect favorites even against many chain summaries, reranking the fixed pick after edits', () => {
  const items = [
    row('20001','分店甲', {typePathIds:[food],chainBrand:'品牌',summary:'同一段'}),
    row('20002','分店乙', {typePathIds:[food],chainBrand:'品牌',summary:'同一段'}),
    row('20003','独立店', {typePathIds:[food],chainBrand:'品牌',summary:'单店独有'}),
    row('20004','无简介收藏', {typePathIds:[food]}),
    row('20005','有简介收藏', {typePathIds:[books],summary:'收藏简介'}),
    row('20006','普通无简介', {typePathIds:[books]}),
  ];
  const cache = {}, favorites = ['20004','20005'];
  const select = (opts = {}) => selectPeerPlaces(items, {settings: settings(),favoritePlaceIds:favorites,cache,random:()=>0, ...opts}).rows.map(x=>x.id);
  assert.deepEqual(select({internalLimit:1,totalLimit:2}), ['20005','20004']);
  assert.deepEqual(select({internalLimit:5,totalLimit:1}), ['20005']);
  assert.deepEqual(select({internalLimit:5,totalLimit:3}), ['20005','20004','20003']);
  assert.equal(select({introducedOnly:true}).includes('20004'), true);
  assert.equal(select({introducedOnly:true}).includes('20006'), false);
  const before = cache.key;
  items[5].summary = '新写简介';
  assert.equal(select({introducedOnly:true}).includes('20006'), true);
  assert.notEqual(cache.key, before);
});

test('a 54-member fixture keeps declared per-category, description and total limits independent', () => {
  const market = row('06HY5','市场前', {livingAreaRole:'small'}), children = [];
  for (let i=0; i<54; i++) children.push(row((30000+i).toString(), '店名'+i, {displayType:i%2?'书店':'杂货店', typePathIds:[i%2?books:food], ...(i<40?{summary:'介绍'+i}:{})}));
  connect(market,...children);
  const cfg = settings({favoritePlaceIds:[children[50].id],placeExpansion:{memberPerCategory:4,memberSummaries:1,memberLimit:5}});
  const {text,plan} = preview(graph(market,...children),market,cfg);
  const chosen = plan.entries[0].members;
  assert.equal(plan.peerSelections[0].groups.flatMap(g=>g.candidateIds).length,54);
  assert.equal(chosen.length,5);
  assert.ok(chosen.some(r=>r.id===children[50].id));
  assert.equal(text.match(/：介绍\d+/g).length,1);
  for (const r of chosen) assert.ok(text.includes(r.name));
  assert.match(text,/：店名50/);
});

test('adult mask, internal amounts and total zero remain independent of the nearby preset', () => {
  const set = settings({peerPlaceQuotas:{[food]:0,'in.adult':4}});
  assert.equal(effectivePeerQuota(set,food),0);
  assert.equal(effectivePeerQuota(set,food,3),3);
  assert.equal(effectivePeerQuota(set,'in.adult',3),0);
  assert.equal(effectivePeerQuota({...set,adultPlacesMode:'preset'},'in.adult',3),3);
  const area = row('40001','测试街',{typeId:'ex.nightlife-alley.neon-entertainment.fuzoku-district'});
  const hotels = ['40002','40003'].map(id=>row(id,id,{typeId:'in.adult.love-hotel.urban-love-hotel'}));
  assert.deepEqual(selectPeerPlaces([area,...hotels],{settings:set}).rows,[]);
  assert.equal(selectPeerPlaces(hotels,{settings:{peerQuotaScene:'daily',adultPlacesMode:'night_open'}}).rows.length,2);
  const {mall,data} = shoppingStreet();
  assert.deepEqual(preview(data,mall,settings({placeExpansion:{memberLimit:0,peerLimit:0}})).plan.entries[0].members,[]);
  assert.deepEqual(normalizePlaceExpansion().memberLimit,24);
});

test('the real request path resolves a station’s floors once and loads candidate introductions before choosing', async () => {
  const station = row('06I2O','市场前站',{kind:'station'}), floor = row('41001','B1',{kind:'facility_section'});
  const blank = row('41002','空白店',{typePathIds:[food]}), written = row('41003','有简介店',{typePathIds:[food],summary:'当地简介'});
  const cleared = row('41004','清空店',{typePathIds:[food],summary:'旧简介'});
  connect(station,floor); connect(floor,blank,written,cleared);
  const actual = graph(station,floor,blank,written,cleared).canonicalPlaceContexts.rows;
  const data = {placeEdits:{overrides:{[cleared.id]:{summary:''}}}}, fetched = [], detailBatches = [];
  const catalog = {
    activationCandidates: async()=>[station],
    resolveRequestPlace: async id => { fetched.push(id); return actual[id]; },
    requestPeerRows: async (ids,owner,opts = {}) => {
      if (opts.includeSummaries) { detailBatches.push(ids); return ids.map(id=>actual[id]); }
      return ids.map(id=>{const {summary,related,...base}=actual[id];return {...base,canonicalIndexOnly:true,hasSummary:Boolean(summary)};});
    },
  };
  const prepare = await createCanonicalContextPreparer({data,catalog,index:{canonicalPlaces:{},runtimeSource:{kind:'overture'}}});
  const engine = {data, collectChannelEntries:()=>[{text:'市场前站'}], resolveCanonicalPlaceMatches:()=>[station.id]};
  const config = settings({placeExpansion:{memberLimit:1}});
  const result = await prepare.prepareRequest([],config,{engine});
  assert.deepEqual(fetched,[station.id,floor.id]);
  assert.deepEqual(detailBatches,[[written.id]]);
  assert.deepEqual(result.livingExpansion.entries[0].members.map(r=>r.id),[written.id]);
  const output = renderLivingAreaExpansion(data,result.livingExpansion,[],{diagnostics:{selected:[]}});
  assert.match(output.text,/### 【市场前站】\n- 下辖地点：\n  - 有简介店：当地简介/);
  assert.doesNotMatch(output.text,/B1|清空店|旧简介/);
});

test('four independent spatial budgets flatten physical floors and deduplicate shared store relationships', () => {
  const {data,region,street,mall,shop,neighbor,second} = shoppingStreet();
  const floor = row('10101','三层',{kind:'facility_section'});
  const restaurant = row('10102','楼外餐馆',{displayType:'餐馆',summary:'街面营业'});
  const outer = row('10103','围合片区',{livingAreaRole:'large'});
  Object.assign(data.canonicalPlaceContexts.rows,{[floor.id]:floor,[restaurant.id]:restaurant,[outer.id]:outer});
  mall.related = mall.related.filter(e => e.id !== shop.id && e.id !== neighbor.id);
  shop.related=[];neighbor.related=[];
  connect(mall,floor);connect(floor,shop,neighbor);connect(street,restaurant,neighbor);connect(outer,region);
  const cfg={parentPeersEnabled:true,grandparentPeersEnabled:true,outerAreaEnabled:true,peerLimit:2,
    parentPeerLimit:2,grandparentPeerLimit:1,parentPeerSummaries:0,peerSummaries:1};
  const render=extra=>preview(data,shop,settings({placeExpansion:{...cfg,...extra}}));
  const all=render({});
  assert.match(all.text,/### 【中野百老汇】（所在场所）\n大楼简介/);
  assert.doesNotMatch(all.text,/楼外餐馆/);
  assert.match(render({peerLimit:3}).directText,/楼外餐馆/);
  assert.match(all.text,/隔壁书店：书店简介/);
  assert.equal(all.text.split('隔壁书店').length,2);
  assert.match(all.directText,/中野百老汇 › 三层）/);
  assert.doesNotMatch(all.nearbyText,/三层/);
  assert.doesNotMatch(all.text,/### 【三层】|街面营业/);
  const types=all.plan.peerSelections.map(x=>x.parentId.split(':')[0]);
  assert.deepEqual(types,['out','p1','p2','outer']);
  assert.doesNotMatch(render({parentPeersEnabled:false}).text,/无关街圈/);
  assert.doesNotMatch(render({grandparentEnabled:false}).nearbyText,/【大片区】/);
  assert.ok(render({peers:false}).plan.peerSelections.every(x=>!x.parentId.startsWith('out:')));
  const container=preview(data,street,settings({placeExpansion:{members:'off',containerPeers:true}}));
  assert.doesNotMatch(container.directText,/无关街圈/);
  const floorChildren=preview(data,mall,settings()).plan.entries[0].members.map(x=>x.id);
  assert.deepEqual(new Set(floorChildren),new Set([shop.id,neighbor.id,second.id]));
});

test('nearby facility control follows the formal place type, while children are independent', () => {
  const mall = 'in.complex-amenities.mall-building.';
  const types = [
    [{kind:'station'}, true], [{livingAreaRole:'small'}, true],
    [{typeId:'in.transport.rail-station.unmanned-station'}, true],
    [{typeId:'in.transport.rail-station.ticket-gates'}, false], [{typeId:mall+'ekibiru'}, true],
    [{typeId:mall+'zakkyo-biru'}, false], [{typeId:mall+'chikagai'}, false], [{typeId:mall+'under-viaduct-mall'}, false],
    [{materialTypeId:mall+'shopping-mall'}, true], [{classificationId:mall+'department-store'}, true],
    [{typePathIds:['layer:IN',mall+'outlet-mall']}, true], [{typeId:mall+'fashion-building'}, true],
    [{kind:'facility',materialTypeId:'in.subculture.anime-figure.figure-plamo'}, false],
    [{typeId:'in.religion.temple.buddhist-temple'}, false], [{typeId:books}, false],
    [{typeId:'in.living-work.office-mice.highrise-office'}, false],
    [{typeId:books,materialTypeId:mall+'shopping-mall'}, false],
  ];
  for (const [fields,controlled] of types) {
    for (const hasChild of [false,true]) {
      const area=row('10010','片区',{livingAreaRole:'small'});
      const focal=row('10011','场所',fields),sibling=row('10012','邻店'),child=row('10013','下级');
      connect(area,focal,sibling);
      if(hasChild)connect(focal,child);
      const run=opts=>preview(graph(area,focal,sibling,child),focal,settings({placeExpansion:{members:'all',...opts}})).plan.entries[0];
      for(const containerPeers of [false,true]){
        const entry=run({containerPeers});
        assert.equal(entry.nearbySection.enabled,!controlled||containerPeers,JSON.stringify(fields));
        assert.deepEqual(entry.members.map(r=>r.id),hasChild?[child.id]:[]);
      }
      assert.equal(run({containerPeers:true,peers:false}).nearbySection.enabled,false);
    }
  }
});

test('four-level settings export and import only the currently available choices', () => {
  const current=normalizePlaceExpansion({outerAreaEnabled:true, onlyIntroducedOrFavorite:true, grandparentPeersEnabled:true,
    grandparentPeerLimit:120,grandparentPeerSummaries:99,parentPeerLimit:0,parentPeerSummaries:20});
  assert.equal(current.grandparentPeerLimit,30);assert.equal(current.grandparentPeerSummaries,15);
  assert.equal(current.parentPeerSummaries,0);
  const config=placeExpansion=>({format:'living-japan-config',schemaVersion:1,mapId:'metro',authorId:'writer',
    workId:'prefs',title:'地点设置',version:1,settings:{placeExpansion}});
  assert.deepEqual(normalizePlaceExpansion(current),current);
  assert.equal(validateComponentFile(config(current)).valid,true);
  assert.equal(validateComponentFile(config({listStyle:'lines',parentScope:'off'})).valid,false);
  assert.deepEqual(normalizePlaceExpansion({parentScope:'off',listStyle:'introduced'}),normalizePlaceExpansion());
});

test('catalog topology survives sparse author content and personal reparenting still replaces only the direct parents', () => {
  const home = {id:'30001',name:'原楼',kind:'facility',livingAreaRole:'small',adminNodeId:'30090',adminPath:['30090'],
    childCount:2, summary:'原简介', related:[{kind:'contains',id:'30002',order:1}, {kind:'within',id:'30003'}, {kind:'near',id:'30004'}]};
  const author = {name:'作者名',kind:'content_object',related:[
    {kind:'contains', id:'30002', order:9}, {kind:'near',id:'30002'}, {kind:'contains',id:'30005'}]};
  const merged=mergePlaceTopology(home,author);
  for (const key of ['kind','livingAreaRole','adminNodeId','adminPath','summary','childCount']) assert.deepEqual(merged[key],home[key]);
  assert.deepEqual(merged.related,[...home.related,author.related[1],author.related[2]]);
  assert.equal(merged.name,author.name);
  assert.equal(mergePlaceTopology(home,{summary:''}).summary,'');
  const personal=applyPlaceEdit(merged,{placeEdits:{overrides:{'30001':{summary:'',parentId:'30091'}}}});
  assert.equal(personal.summary,'');
  assert.deepEqual(personal.related.filter(e=>e.kind==='within').map(e=>e.id),['30091']);
  assert.deepEqual(personal.related.filter(e=>e.kind!=='within'),merged.related.filter(e=>e.kind!=='within'));
});

test('introduced-only uses actual enabled body slots and exclusive entries independently of introduction budgets', () => {
  const owner=row('31000','楼',{kind:'facility'});
  const children=Array.from({length:14},(_,i)=>row(String(31001+i),'地点'+(i+1)));
  children[0].summary='短介绍';
  connect(owner,...children);
  const data=graph(owner,...children);
  const pkg=(i,content)=>({id:'P'+i,placeId:children[i-1].id,...content});
  data.packages=[pkg(3,{body:'作者正文'}),pkg(4,{authorBodyRef:{hasText:true}}),pkg(5,{body:'原稿'}),pkg(6,{body:'原稿'}),pkg(7,{body:'关闭的稿'}),pkg(11,{body:'仅共用片段',materialFragmentId:'fragment'}),pkg(12,{}),pkg(13,{body:''})];
  data.runtimeTextManifest={bodies:{P12:'legacy-shard'}};
  data.personalTextOverrides={'P/P5':{body:'个人覆写'},'P/P6':{body:' '},'V/season/P13':{packageId:'P13',body:'季节独立稿'}};
  data.placeExclusiveEntries={[children[7].id]:[{enabled:true,body:'专属'}],[children[8].id]:[{enabled:false,body:'暂停'}],
    [children[9].id]:[{enabled:true,body:' '},{withdrawn:true,body:'已撤'}]};
  const set=settings({favoritePlaceIds:[children[1].id],placeSwitches:{[children[6].id]:false},
    placeExpansion:{onlyIntroducedOrFavorite:true,memberPerCategory:20,memberLimit:50,showOmitted:true}});
  const result=preview(data,owner,set), own=result.sections.find(info=>info.layer==='in');
  assert.equal(own.totalCandidateCount,14);assert.equal(own.filteredByIntroducedOnly,6);
  assert.deepEqual(new Set(own.outputIds),new Set([1,2,3,4,5,8,12,13].map(i=>children[i-1].id)));
  assert.deepEqual(own.introductionIds,[children[0].id]);
  assert.doesNotMatch(result.text,/还有未列出的地点。/);
  assert.doesNotMatch(preview(data,owner,{...set,placeExpansion:{...set.placeExpansion,memberLimit:1}}).text,/还有未列出的地点/);
  assert.doesNotMatch(result.text,/季节独立稿|作者正文|个人覆写|仅共用片段|关闭的稿/);
  const withoutSummaries=preview(data,owner,{...set,placeExpansion:{...set.placeExpansion,memberSummaries:0}});
  assert.deepEqual(withoutSummaries.sections[0].introductionIds,[]);
  assert.deepEqual(new Set(withoutSummaries.sections[0].outputIds),new Set(own.outputIds));
});

test('zero quotas and zero introduced survivors keep omission notes local and exclude adult and hidden points from the base', () => {
  const owner=row('32000','母楼',{kind:'facility'}), a=row('32001','白板店'), b=row('32002','已隐藏'),
    adult=row('32003','晚间场所',{materialTypeId:'风'}), only=row('32004','同街另一楼',{kind:'facility',summary:'楼简介'}),
    area=row('32005','片区',{livingAreaRole:'small'}), region=row('32006','上级区域',{livingAreaRole:'large'});
  connect(region,area);connect(area,owner,only);connect(owner,a,b,adult);
  const data=graph(owner,a,b,adult,area,only,region);
  function run(opts={},adultPlacesMode='hidden'){
    return preview(data,owner,settings({adultPlacesMode,hiddenPlaceIds:[b.id],placeExpansion:{
      peers:true,containerPeers:true,showOmitted:true,memberLimit:0,...opts}}));
  }
  const result=run(), own=result.sections.find(r=>r.layer==='in'), peers=result.sections.find(r=>r.layer==='out');
  assert.equal(own.hiddenReason,'zero_limit');
  assert.deepEqual(peers.outputIds,[only.id]);assert.equal(peers.truncatedByLimit,0);
  assert.doesNotMatch(result.directText,/- 下辖地点：|还有未列出的地点。/);
  assert.doesNotMatch(result.nearbyText,/还有未列出的地点/);
  assert.doesNotMatch(result.nearbyText,/【上级区域】（上级区域）/);
  const filtered=run({onlyIntroducedOrFavorite:true,memberLimit:10}).sections[0];
  assert.deepEqual([filtered.linkedCount,filtered.totalCandidateCount,filtered.adultFiltered,filtered.filteredByIntroducedOnly,filtered.hiddenFiltered,filtered.outputIds.length],[3,1,1,1,1,0]);
  assert.doesNotMatch(run({showOmitted:false}).text,/还有未列出的地点/);
  const open=run({memberLimit:10},'night_open').sections[0];
  assert.equal(open.totalCandidateCount,2);assert.ok(open.outputIds.includes(adult.id));
  assert.ok(run({members:'off',peers:false}).sections.filter(info=>['in','out'].includes(info.layer)).every(s=>s.hiddenReason==='disabled'));
});

test('introduced-only promotes tenants through empty buildings without crossing area, hidden, adult, or already qualified buildings', () => {
  const parent=row('33000','区域',{livingAreaRole:'small'}), empty=row('33001','楼甲',{kind:'facility'}),
    inner=row('33002','楼乙',{kind:'facility'}), chosen=row('33003','著述店',{summary:'本店简介'}),
    blank=row('33004','白板店'), qualified=row('33005','星标母楼',{kind:'facility'}),
    hidden=row('33006','隐藏楼',{kind:'facility'}), district=row('33007','相邻带',{livingAreaRole:'small'}),
    blocked=row('33008','成人楼',{kind:'facility',materialTypeId:'风'});
  const forbidden=[qualified,hidden,district,blocked].map((owner,i)=>{const p=row(String(33100+i),'不递补'+i,{summary:'有介绍'});connect(owner,p);return p;});
  connect(parent,empty,qualified,hidden,district,blocked);connect(empty,inner);connect(inner,chosen,blank,empty);
  const data=graph(parent,empty,inner,chosen,blank,qualified,hidden,district,blocked,...forbidden);
  const run=onlyIntroducedOrFavorite=>preview(data,parent,settings({favoritePlaceIds:[qualified.id],hiddenPlaceIds:[hidden.id],
    placeExpansion:{onlyIntroducedOrFavorite,memberPerCategory:20,memberLimit:60}}));
  const plain=run(false).sections[0];
  assert.ok(plain.outputIds.includes(empty.id));assert.ok(!plain.outputIds.includes(chosen.id));
  const promoted=run(true).sections[0];
  assert.deepEqual(new Set(promoted.outputIds),new Set([qualified.id,chosen.id]));assert.equal(promoted.outputIds.length,2);
  delete district.livingAreaRole;
  for (const kind of ['area','life_area']) {
    district.kind=kind;
    assert.ok(!run(true).sections[0].outputIds.includes(forbidden[2].id));
  }
});

test('outer area can sit beyond four nested named buildings; toggling its own setting controls exactly one area label', () => {
  const chain=Array.from({length:8},(_,i)=>row(String(34000+i),'层级'+i,
    i>=6?{livingAreaRole:'large'}:i===5?{livingAreaRole:'small'}:i?{kind:'facility'}:{}));
  for(let i=1;i<chain.length;i++)connect(chain[i],chain[i-1]);
  const data=graph(...chain),run=outerAreaEnabled=>preview(data,chain[0],settings({placeExpansion:{outerAreaEnabled}}));
  assert.ok(!run(true).outputContexts.some(r=>r.id===chain[7].id));
  chain[6].summary='上级有文字';chain[7].summary='外圈有文字';
  assert.equal(run(true).outputContexts.filter(r=>r.id===chain[7].id&&r.role==='周边大圈').length,1);
  assert.ok(!run(false).outputContexts.some(r=>r.id===chain[7].id));
  assert.match(run(false).nearbyText,/上级有文字/);
});

test('an unnamed ordinary container and bare floor pass through unless independently written or favorited; named buildings remain intact', () => {
  const root=row('35000','园区',{livingAreaRole:'small'}), unnamed=row('35001','',{kind:'facility'}),floor=row('35002','B2F',{kind:'facility_section'}),
    shop=row('35003','内店'), building=row('35004','有名字的楼',{kind:'facility'}), tenant=row('35005','另一内店');
  connect(root,unnamed,building);connect(unnamed,floor);connect(floor,shop);connect(building,tenant);
  const data=graph(root,unnamed,floor,shop,building,tenant);
  const names = opts => preview(data,root,settings(opts)).sections[0].outputIds;
  assert.deepEqual(new Set(names({})),new Set([shop.id,building.id]));
  const direct=preview(data,shop,settings());
  assert.match(direct.directText,/【内店】（园区 › B2F）/);
  assert.doesNotMatch(direct.nearbyText,/【B2F】|【】/);
  for(const sentinel of ['无','暂无','無','暫無']) {
    Object.assign(unnamed,{name:sentinel,originalName:'历史原件名',editorTitle:'编辑器独名'});
    assert.deepEqual(new Set(names({})),new Set([shop.id,building.id]));
    const prompt=preview(data,shop,settings()).text;
    assert.doesNotMatch(prompt,/暂无|暫無| › [无無] › |历史原件名|编辑器独名/);
  }
  const side=row('35006','平行楼');connect(side,shop);
  data.canonicalPlaceContexts.rows[side.id]=side;
  shop.floorLabel='B2F';
  assert.match(preview(data,shop,settings()).directText,/【内店】（园区 › B2F）/);
  delete shop.floorLabel;shop.floor='休息层';
  assert.match(preview(data,shop,settings()).directText,/【内店】（园区 › B2F › 休息层）/);
  assert.deepEqual(new Set(names({favoritePlaceIds:[floor.id]})),new Set([floor.id,building.id]));
  data.packages=[{id:'floor-body',placeId:floor.id,body:'仅作验收'}];
  assert.deepEqual(new Set(names({})),new Set([floor.id,building.id]));
});

test('tenant promotion follows personal moves in projected directory rows, including entry into a previously empty building', async () => {
  const oldArea=row('36000','原街区',{livingAreaRole:'small'}),newArea=row('36001','新街区',{livingAreaRole:'small'}),
    oldBuilding=row('36002','老楼',{kind:'facility'}),newBuilding=row('36003','新楼',{kind:'facility'}),
    shop=row('36004','被搬动的店',{summary:'真实短介绍'});
  connect(oldArea,oldBuilding);connect(newArea,newBuilding);connect(oldBuilding,shop);
  const directory=graph(oldArea,newArea,oldBuilding,newBuilding,shop).canonicalPlaceContexts.rows;
  const data={},fetched=[];
  const prepare=await createCanonicalContextPreparer({data,index:{canonicalPlaces:{},runtimeSource:{kind:'overture'}},catalog:{
    resolveRequestPlace:async id=>{fetched.push(id);return directory[id];},
    requestPeerRows:async ids=>ids.map(id=>{
      const {related,...e}=directory[id],members=related.filter(r=>r.kind==='contains').map(r=>r.id);
      return {...e,canonicalIndexOnly:true,hasSummary:!!e.summary,childCount:members.length,listedMemberIds:members};
    })
  }});
  const moved={...shop,related:[{id:newBuilding.id,kind:'within'}]};
  const engine={data:{...data,canonicalPlaceContexts:{...data.canonicalPlaceContexts,rows:{[shop.id]:moved}},
    placeEdits:{overrides:{[shop.id]:{parentId:newBuilding.id}}}}};
  const set=settings({placeExpansion:{onlyIntroducedOrFavorite:true,peers:false}});
  const run=async id=>(await prepare.prepareRequest([],set,{engine,calendarTrial:true,focusPlaceId:id})).livingExpansion.entries[0].members.map(x=>x.id);
  assert.deepEqual(await run(oldArea.id),[]);
  assert.deepEqual(await run(newArea.id),[shop.id]);
  assert.deepEqual(fetched,[oldArea.id,newArea.id]);
});

test('focus owns its nearby stores, with physical siblings first and only real places in the same area used to fill remaining slots', () => {
  const {data,shop,neighbor,mall,street,second}=shoppingStreet();
  const park=row('49001','片区小园',{summary:'花园介绍'}),sub=row('49002','并行小带',{livingAreaRole:'small',summary:'带介绍'});
  connect(street,park,sub);Object.assign(data.canonicalPlaceContexts.rows,{[park.id]:park,[sub.id]:sub});
  const run=(opts={})=>preview(data,shop,settings({placeExpansion:{peers:true,peerLimit:3,onlyIntroducedOrFavorite:true,showOmitted:true,...opts}}));
  const trial=run(),out=trial.sections.find(s=>s.layer==='out');
  assert.deepEqual(out.outputIds,[neighbor.id,park.id]);
  assert.equal(out.ownerId,shop.id); assert.match(trial.directText,/- 附近场所：/);
  assert.doesNotMatch(trial.nearbyText,/片区小园|隔壁书店/);
  assert.ok(!out.outputIds.includes(sub.id) && !out.outputIds.includes(second.id));
  assert.equal(out.sourcePools.find(p=>p.kind==='area').selectedCount,1);
  const none=run({peerLimit:0});
  assert.doesNotMatch(none.text,/- 附近场所：|还有未列出的地点/);
  assert.equal(none.sections.find(s=>s.layer==='out').hiddenReason,'zero_limit');
  assert.equal(run({peers:false}).sections.find(s=>s.layer==='out').hiddenReason,'disabled');
  assert.equal(mall.kind,'facility');
});

test('introduced place membership explicitly combines separate author, personal exclusive and nonempty personal body sources', () => {
  const data={authorPlaceExclusiveEntries:{'49001':[{id:'author',title:'作者专属',body:'作者文'}],
    '49004':[{id:'disable',title:'别项',body:'旧文'}]},placeExclusiveEntries:{}};
  const saved={placeExclusiveEntries:{'49001':[{id:'private',title:'个人专属',body:'对应稿'}],
    '49002':[{id:'user',title:'仅个人',body:'正文'}],'49004':[{id:'disable',enabled:false,stateOnly:true}]},
    placeBodyOverrides:{'49003':{winter:{body:'季节正文'}},'49005':{main:{body:' '}}}};
  assert.deepEqual([...introducedPlaceIds(data,settings(),{},saved)].sort(),['49001','49002','49003']);
  assert.ok(!introducedPlaceIds(data,settings({placeSwitches:{'49003':false}}),{},saved).has('49003'));
  const entry=(id,body)=>({id,title:id,body});
  const threeSources={
    authorPlaceExclusiveEntries:{'49101':[entry('a','作者稿')],'49102':[entry('b','待个人暂停')],'49103':[entry('c','待撤下')]},
    placeExclusiveEntries:{'49103':[entry('c','改稿')],'49104':[entry('d','仅投影稿')]},
    placeBodyOverrides:{'49105':{winter:{body:'冬季文'}},'49106':{main:{body:'将被清空'}}},
  };
  assert.deepEqual([...introducedPlaceIds(threeSources,settings(),{},{placeExclusiveEntries:{},placeBodyOverrides:{}})].sort(),
    ['49101','49102','49103','49104','49105','49106']);
  const edits={placeExclusiveEntries:{'49102':[{id:'b',enabled:false,stateOnly:true}],
    '49103':[{id:'c',withdrawn:true}],'49107':[entry('e','新增')]},
    placeBodyOverrides:{'49105':{main:{body:' '}},'49106':{main:{body:' '}},'49108':{summer:{body:'个人文'}}}};
  assert.deepEqual([...introducedPlaceIds(threeSources,settings(),{},edits)].sort(),['49101','49104','49105','49107','49108']);
});

test('each geographic list uses only peers of its own level, respects its switch and never emits empty headings or empty text', () => {
  const shop=row('49201','店'),mall=row('49202','楼',{kind:'facility'}),small=row('49203','小带',{livingAreaRole:'small'}),
    smallB=row('49204','同级片区',{livingAreaRole:'small',summary:'片区介绍'}),region=row('49205','大带',{livingAreaRole:'large'}),
    regionB=row('49206','同级区域',{livingAreaRole:'large',summary:'区域介绍'}),outer=row('49207','外圈',{livingAreaRole:'large'}),
    outerB=row('49208','同级圈',{livingAreaRole:'large',summary:'外圈介绍'}),wide=row('49209','总圈',{livingAreaRole:'large'}),
    mixed=row('49210','乱入地点'),mixedSmall=row('49211','不同级小带',{livingAreaRole:'small'});
  connect(mall,shop);connect(small,mall);connect(region,small,smallB,mixed);connect(outer,region,regionB,mixedSmall);connect(wide,outer,outerB);
  const data=graph(shop,mall,small,smallB,region,regionB,outer,outerB,wide,mixed,mixedSmall);
  const run=extra=>preview(data,shop,settings({placeExpansion:{peers:false,parentPeersEnabled:true,grandparentPeersEnabled:true,outerAreaEnabled:true,showOmitted:true,...extra}}));
  const all=run({});
  for(const [layer,owner,peer,label] of [['p1',small,smallB,'附近片区'],['p2',region,regionB,'附近区域'],['outer',outer,outerB,'附近大圈']]){
    const scope=all.sections.find(s=>s.layer===layer && s.ownerId===owner.id);
    assert.deepEqual(scope.outputIds,[peer.id]);assert.equal(scope.hiddenReason,null);
    assert.deepEqual(all.outputContexts.find(c=>c.id===owner.id).lists,[{label,count:1}]);
  }
  assert.doesNotMatch(all.text,/乱入地点|不同级小带/);
  for(const [flag,value,layer] of [['parentPeersEnabled',false,'p1'],['parentPeerLimit',0,'p1'],['grandparentPeersEnabled',false,'p2'],
    ['grandparentPeerLimit',0,'p2'],['outerAreaEnabled',false,'outer'],['grandparentPeerLimit',0,'outer']]){
    const filtered=run({[flag]:value}).sections.filter(s=>s.layer===layer);
    assert.ok(filtered.every(s=>!s.outputCount && s.hiddenReason===(value===false?'disabled':'zero_limit')));
    if(value===false)assert.ok(filtered.every(s=>s.disabledControl===flag));
  }
  assert.match(run({outerAreaEnabled:false}).nearbyText,/- 附近区域：/);
  assert.doesNotMatch(run({outerAreaEnabled:false}).nearbyText,/- 附近大圈：/);
});

test('同轮楼宇共享子店时在选名前去重；后一个焦点已列出的店不再算超额',()=>{
  const a=row('49501','甲楼',{kind:'facility'}),b=row('49502','乙楼',{kind:'facility'});
  const shared=row('49503','共用店'),local=row('49504','乙独有店');
  connect(a,shared);connect(b,shared,local);
  const data=graph(a,b,shared,local);
  const opts=settings({placeExpansion:{memberLimit:1,peers:false,showOmitted:true}});
  function run(order,draw) {
    const plan=createLivingAreaExpansion(data,order.map(r=>r.id),opts,{random:()=>draw});
    const out=renderLivingAreaExpansion(data,plan,[],{diagnostics:{selected:[]}});
    return {text:out.directText,lists:out.sections.filter(s=>s.layer==='in').map(s=>[s.ownerId,s.outputIds,s.truncatedByLimit])};
  }
  for(const draw of [0,.999]) {
    const out=run([a,b],draw);
    assert.deepEqual(out.lists,[[a.id,[shared.id],0],[b.id,[local.id],0]]);
    assert.doesNotMatch(out.text,/还有未列出的地点/);
  }
  const reverse=run([b,a],.999);
  assert.deepEqual(reverse.lists,[[b.id,[local.id],0],[a.id,[shared.id],0]]);
  assert.doesNotMatch(reverse.text,/还有未列出的地点/);
  const realLimit=run([b,a],0);
  assert.deepEqual(realLimit.lists,[[b.id,[shared.id],1],[a.id,[],0]]);
  assert.doesNotMatch(realLimit.text,/还有未列出的地点/);
});
test('两处焦点归入同一片区时，实际合并的相邻片区名录共用一次总名额和介绍名额',()=>{
  const region=row('49601','大圈',{livingAreaRole:'large'}), area=row('49602','主片区',{livingAreaRole:'small'});
  const near1=row('49603','邻片甲',{livingAreaRole:'small',summary:'简介甲'});
  const near2=row('49604','邻片乙',{livingAreaRole:'small',summary:'简介乙'});
  const a=row('49605','焦点甲'),b=row('49606','焦点乙');
  connect(region,area,near1,near2);connect(area,a,b);
  const data=graph(region,area,near1,near2,a,b);
  const opts=settings({placeExpansion:{peers:false,parentPeersEnabled:true,parentPeerLimit:1,parentPeerSummaries:1,showOmitted:true}});
  const plan=createLivingAreaExpansion(data,[a.id,b.id],opts,{random:()=>0});
  const result=renderLivingAreaExpansion(data,plan,[],{diagnostics:{selected:[]}});
  const parts=result.sections.filter(x=>x.ownerId===area.id && x.layer==='p1');
  assert.equal(parts.flatMap(x=>x.outputIds).length,1);
  assert.equal(parts.flatMap(x=>x.introductionIds).length,1);
  assert.doesNotMatch(result.nearbyText,/还有未列出的地点/);
  assert.equal(result.outputContexts.find(row=>row.id===area.id).lists[0].count,1);
});
test('具名楼层仅在实际父楼能解释全名前缀时穿透，地址保留航站号与楼层',()=>{
  const terminal=row('49801','南湾第2航站楼',{kind:'facility'}), wing=row('49802','南湾卫星楼',{kind:'facility'});
  const floor=row('49803','南湾第2航站楼卫星楼 3F',{kind:'facility'}),shop=row('49804','食堂');
  const otherTerminal=row('49805','南湾第1航站楼卫星楼 3F',{kind:'facility'}),brand=row('49806','Club 3F');
  const otherShop=row('49807','第一馆店'),brandShop=row('49808','品牌柜台');
  connect(terminal,wing);connect(wing,floor,otherTerminal,brand);connect(floor,shop);connect(otherTerminal,otherShop);connect(brand,brandShop);
  const data=graph(terminal,wing,floor,shop,otherTerminal,brand,otherShop,brandShop);
  const opt=settings({placeExpansion:{peers:false}});
  const renderChild=()=>preview(data,shop,opt);
  assert.match(renderChild().directText,/南湾第2航站楼 › 南湾卫星楼 › 3F/);
  assert.equal(renderChild().plan.entries[0].displayParents[0].id,wing.id);
  assert.deepEqual(preview(data,wing,opt).plan.entries[0].members.map(r=>r.id).sort(),[shop.id,otherTerminal.id,brand.id].sort());
  assert.match(preview(data,otherShop,opt).directText,/南湾第1航站楼卫星楼 3F/);
  assert.match(preview(data,brandShop,opt).directText,/Club 3F/);
  floor.summary='起降区景观介绍';
  assert.equal(renderChild().plan.entries[0].displayParents[0].id,floor.id);
  assert.match(renderChild().nearbyText,/【南湾第2航站楼卫星楼 3F】.*\n起降区景观介绍/);
  floor.summary='';floor.body='本楼层有独立正文。';
  assert.equal(renderChild().plan.entries[0].displayParents[0].id,floor.id);
  floor.body='';floor.name='南湾卫星楼 B2F';
  assert.match(renderChild().directText,/南湾卫星楼 › B2F/);
  wing.name='本馆';floor.name='本馆2阶';brand.name='咖啡屋2阶';
  assert.match(renderChild().directText,/本馆 › 2阶/);
  assert.match(preview(data,brandShop,opt).directText,/咖啡屋2阶/);
  for(const n of ['地下1层','2層','2楼','2樓','2階']){
    floor.name=n;
    assert.equal(renderChild().plan.entries[0].displayParents[0].id,wing.id);
  }
});

test('edited and saved living belts are classified by their actual taxonomy branch on both maps', () => {
  const big='ex.living-belt.large-belt.multi-station-belt',small='ex.living-belt.small-belt.landmark-shuhen';
  const shop='in.specialty.books-craft-music.local-bookstore';
  for(const [typeId,role] of [[big,'large'],[small,'small'],[shop,undefined]]) {
    const original={id:'ZZZZZ',name:'无关的名字',kind:'content_object',typeId};
    assert.equal(applyPlaceEdit(original,{}).livingAreaRole,role);
    assert.equal(applyPlaceEdit({...original,typeId:shop},{placeEdits:{created:{ZZZZZ:{typeId}}}}).livingAreaRole,role);
  }
  assert.equal(applyPlaceEdit({id:'ZZZZZ',name:'原有生活大带',livingAreaRole:'large',typeId:big},{placeEdits:{created:{ZZZZZ:{typeId:shop}}}}).livingAreaRole,undefined);
});
