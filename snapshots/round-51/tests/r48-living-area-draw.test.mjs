import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

import { createGeographicDirectory } from '../src/geographic-directory.js';
import { createLivingAreaBoundaryReader } from '../src/living-area-map.js';
import { applyPlaceEdit, normalizePlaceEdits, placeEditValues } from '../src/place-edits.js';
import { createLivingAreaBoundary, livingAreaAnchor, livingAreaContains, selectLivingAreaMembers,
  livingAreaMembershipChanges, releasedLivingAreaMembers, isLivingAreaDistrict } from '../src/living-area-draw.js';
import { removeCreatedPlaceData } from '../src/personal-place-data.js';
import { createPlaceDraft, placeDraftPayload, restorePlaceDraftField } from '../ui/place-editor.js';
import { isPlaceNumber, isWorkPlaceId } from '../src/place-numbers.js';

const district = '00012';
const otherDistrict = '00013';
const belt = 'U0001';
const shape = { type: 'Polygon', coordinates: [[[139,35],[139.06,35],[139.06,35.06],[139,35.06],[139,35]]] };
const place = (id, adminNodeId, parents, extra = {}) => ({
  id, name:id, regionCode:'13', adminNodeId, parents:parents.map(id => ({id})),
  coordinates:{longitude:139.03,latitude:35.03}, ...extra,
});

test('作品和个人的内联生活带轮廓不依赖地区边界分片，并采用清透圆弧渲染', async () => {
  const reader = createLivingAreaBoundaryReader({
    parts:[], read:() => assert.fail('内联轮廓不读地区分片'),
    project:({longitude,latitude}) => [longitude,latitude],
  });
  const area = {id:belt,userCreated:true,livingAreaRole:'small',boundaryGeometry:shape};
  assert.match((await reader.get(area,{purpose:'display'}))?.d || '', /^M.*Q.*Z$/);
  assert.deepEqual((await reader.get(area))?.b,[139,35,139.06,35.06]);
});

test('个人生活带范围和归属来源跟随地点修改、保存与重新打开', () => {
  const edits = normalizePlaceEdits({
    created:{[belt]:{name:'生活带',typeId:'ex.living-belt.small-belt',boundaryGeometry:shape}},
    overrides:{'00021':{parentId:belt,livingAreaSourceAdminId:district}},
  });
  assert.deepEqual(placeEditValues(applyPlaceEdit({id:belt},{placeEdits:edits})).boundaryGeometry,shape);
  assert.equal(applyPlaceEdit({id:'00021'},{placeEdits:edits}).livingAreaSourceAdminId,district);
});

test('框选读取目录的全部直接边，并保留跨区、设施与多上级的事实供筛选', async () => {
  const rows = [
    place('00020',district,[district]),
    place('00021',district,[district],{kind:'facility'}),
    place('00022',district,['00021']),
    place('00023',otherDistrict,[district]),
    place('00024',district,[district,'00021']),
  ];
  const graph = createGeographicDirectory({
    index:{}, read:() => assert.fail('模拟目录没有分片'),
    supplements:() => [{id:district,name:'本区',isAdministrative:true,regionCode:'13'},...rows],
  });
  const direct = await graph.directMembers?.(district);
  assert.deepEqual(direct?.map(row => [row.id,row.adminNodeId,row.parents.map(parent => parent.id)]),[
    ['00020',district,[district]], ['00021',district,[district]],
    ['00023',otherDistrict,[district]], ['00024',district,[district,'00021']],
  ]);
});

test('拖拉框和套索都会首尾闭合，轻微折返整理为单环且顶点受限', () => {
  const translate = ([x,y]) => [139+x/10000, 35+y/10000];
  const box = createLivingAreaBoundary([[100,100],[10,5]],'box',translate);
  const many = Array.from({length:180},(_,i)=>[120+70*Math.cos(i/90*Math.PI),120+60*Math.sin(i/90*Math.PI)]);
  const lasso = createLivingAreaBoundary(many,'lasso',translate);
  const crossing = createLivingAreaBoundary([[0,0],[100,100],[0,100],[100,0]],'lasso',translate);
  for (const area of [box,lasso,crossing]) {
    assert.equal(area.type,'Polygon');
    assert.ok(area.coordinates[0].length >= 4 && area.coordinates[0].length <= 41);
    assert.deepEqual(area.coordinates[0][0],area.coordinates[0].at(-1));
  }
  assert.equal(createLivingAreaBoundary([[0,0],[1,1]],'box',translate),null);
});

test('凹形范围的视觉落点留在实际圈内，邻近缺口与圈外地点不计入', () => {
  const concave = {type:'Polygon',coordinates:[[[139,35],[139.08,35],[139.08,35.08],[139.06,35.08],[139.06,35.02],
    [139.02,35.02],[139.02,35.08],[139,35.08],[139,35]]]};
  const anchor = livingAreaAnchor(concave);
  assert.ok(anchor.longitude < 139.02 || anchor.longitude > 139.06 || anchor.latitude < 35.02);
  assert.equal(livingAreaContains(concave,anchor),true);
  assert.equal(livingAreaContains(concave,[139.04,35.04]),false);
  assert.equal(livingAreaContains(concave,[139.00,35.04]),true);
});

test('仅本区直属散点参与收编，设施只列母体，枢纽及既有生活带默认单列', () => {
  const rows = [
    place('00020',district,[district]),
    place('00021',district,[district],{kind:'facility',childCount:150}),
    place('00022',district,['00021']),
    place('00023',otherDistrict,[district]),
    place('00024',district,[district,'00021']),
    place('00025',district,[district],{kind:'station',typeId:'in.transport.rail-station.mega-terminal'}),
    place('00026',district,[district],{livingAreaRole:'small'}),
    place(belt,district,[district],{livingAreaRole:'large'}),
    place('00027',district,[district],{coordinates:{longitude:138,latitude:35}}),
  ];
  const result = selectLivingAreaMembers(rows,{adminNodeId:district,geometry:shape,targetId:belt});
  assert.deepEqual(result.candidates.map(row=>row.id),['00020','00021']);
  assert.deepEqual(result.special.map(row=>row.id),['00025','00026']);
  assert.equal(result.total,6);
});

test('缩圈只建议退回原先框选收编且已掉出新圈的直属成员', () => {
  const outside = {longitude:138,latitude:35};
  const old = {livingAreaSourceAdminId:district};
  const rows = [
    place('00020',district,[belt],old),
    place('00021',district,[belt],{...old,coordinates:outside}),
    place('00022',district,[belt],{coordinates:outside}),
    place('00023',district,['00021'],{...old,coordinates:outside}),
  ];
  const releaseIds = releasedLivingAreaMembers(rows,{geometry:shape,areaId:belt,adminNodeId:district}).map(row=>row.id);
  assert.deepEqual(releaseIds,['00021']);
  assert.deepEqual(livingAreaMembershipChanges({adminNodeId:district,adoptIds:['00025'],releaseIds},belt),[
    {id:'00025',parentId:belt,livingAreaSourceAdminId:district},
    {id:'00021',parentId:district,livingAreaSourceAdminId:null},
  ]);
});

test('目录入口能用于东京特别区与指定市辖区，也能用普通市町村', () => {
  for (const kind of ['city','ward','special_ward','town','village'])
    assert.equal(isLivingAreaDistrict({isAdministrative:true,kind}),true);
  assert.equal(isLivingAreaDistrict({isAdministrative:true,kind:'prefecture'}),false);
  assert.equal(isLivingAreaDistrict({kind:'ward'}),false);
});

test('移除嵌套自建生活带时，收编点退回原市区町村，设施子店保持原样', () => {
  const data={boardId:'japan',settingsKey:'settings',textOverrideKey:'texts'};
  const full={placeEdits:{created:{[belt]:{parentId:'00080',adminNodeId:district}},
    overrides:{'00021':{parentId:belt,livingAreaSourceAdminId:district,summary:'母楼说明',adminNodeId:district},
      '00022':{parentId:'00021',summary:'店铺说明'}}}};
  removeCreatedPlaceData(data,full,belt,key=>'unused-'+key);
  assert.equal(full.placeEdits.overrides['00021'].parentId,district);
  assert.equal(full.placeEdits.overrides['00021'].summary,'母楼说明');
  assert.deepEqual(full.placeEdits.overrides['00022'],{parentId:'00021',summary:'店铺说明'});
});

test('停用作品生活带会让收编的个人覆盖点回原区，重新启用可回到生活带', () => {
  const workArea='@work:sample/a/p0001';
  const placeEdits=normalizePlaceEdits({overrides:{'00021':{parentId:workArea,
    adminNodeId:district,livingAreaSourceAdminId:district,name:'个人原稿'}}});
  const row={id:'00021',adminNodeId:district,related:[]};
  assert.equal(applyPlaceEdit(row,{placeEdits,activeWorkPlaces:new Set([workArea])}).parentId,workArea);
  const detached=applyPlaceEdit(row,{placeEdits,activeWorkPlaces:new Set()});
  assert.equal(detached.parentId,district);
  assert.equal(detached.name,'个人原稿');
  assert.equal(placeEdits.overrides['00021'].parentId,workArea);
});

test('在地点表单恢复范围字段时同时撤销尚未保存的收编与退回选择', () => {
  const base={id:belt,isNew:false,values:{boundaryGeometry:shape},builtin:{boundaryGeometry:shape},bodyVariants:[],bindings:[]};
  const draft=createPlaceDraft(base);
  draft.values.boundaryGeometry={type:'Polygon',coordinates:[[[139,35],[139.01,35],[139,35.01],[139,35]]]};
  draft.livingAreaMembership={adminNodeId:district,adoptIds:['00021'],releaseIds:['00024']};
  restorePlaceDraftField(draft,'boundaryGeometry');
  assert.equal(placeDraftPayload(draft).livingAreaMembership,undefined);
  assert.deepEqual(draft.values.boundaryGeometry,shape);
});

test('地点表单上级搜索保留作品长号大小写并照旧接受小写短号', async () => {
  const source=await readFile(new URL('../ui/place-editor.js',import.meta.url),'utf8');
  const start=source.indexOf('  async function findParents(');
  const end=source.indexOf('\n  }',start);
  const d={id:belt,values:{regionCode:'13'}}, resolved=[];
  const scope={current:()=>d,isPlaceNumber,isWorkPlaceId,host:null,parentResults:[],render() {},
    ui:{state:{regionCode:'13'},bridge:{catalog:{async resolve(id){resolved.push(id);return {id,name:id};},
      async search(){return [];}}}}};
  const find=runInNewContext('('+source.slice(start,end+4)+')',scope);
  await find(' @work:atelier/yoko/p0023 ');
  await find('04b85');
  assert.deepEqual(resolved,['@work:atelier/yoko/p0023','04B85']);
});
