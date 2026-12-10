import test from 'node:test';
import assert from 'node:assert/strict';
import {pointTypeIndex} from '../src/metro-point-categories.js';
import {placeReferenceType} from '../src/place-metadata.js';
import {materialPromptHeading} from '../src/material-library.js';

const catalog = {
  group:{id:'group',layer:'IN',name:'咖啡茶点餐饮设施',defaultExpansionTag:'咖啡茶点'},
  leaf:{id:'leaf',parentId:'group',layer:'IN',name:'社区精品与自家烘焙咖啡馆',defaultExpansionTag:'咖啡馆'},
  custom:{id:'custom',parentId:'leaf',layer:'IN',name:'靠站台的试营业甜点柜'},
};
const board = categories=>({materialLibrary:{categories,isolatedBoard:true},isolatedBoardRuntime:true});

test('地点有编号、分类路径或仅存全名时使用同一归纳签，管理目录保留全名',()=>{
  const data=board(catalog);
  for (const row of [{typeId:'leaf'}, {classificationId:'leaf'}, {peer:{materialTypeId:'leaf'}},
    {typeId:'group',typePathIds:['group','leaf']}, {displayType:catalog.leaf.name}]) {
    assert.equal(placeReferenceType(row,data),'咖啡馆');
  }
  assert.equal(placeReferenceType({typeId:'custom'},data),'咖啡馆');
  assert.equal(pointTypeIndex(data).byId.get('leaf').label,catalog.leaf.name);
  assert.equal(placeReferenceType({typeId:'leaf'},board({})),'地点');
});

test('父夹作者签优先于官方默认，子类自填优先于父夹且自由长签逐字输出',()=>{
  const text='咖啡和蛋糕，也可以带书来坐一整个下雨的午后';
  const categories={...catalog,group:{...catalog.group,expansionTag:text}};
  const data=board(categories);
  assert.equal(placeReferenceType({typeId:'leaf'},data),text);
  assert.deepEqual(materialPromptHeading({},catalog.leaf,categories),{mode:'category',title:text});
  const custom=board({...categories,leaf:{...catalog.leaf,expansionTag:'有live可以看'}});
  assert.equal(placeReferenceType({typeId:'leaf'},custom),'有live可以看');
  assert.equal(materialPromptHeading({headingMode:'formal',displayTitle:'作者的正式标题'},catalog.leaf,categories).title,'作者的正式标题');
  assert.equal(materialPromptHeading({headingMode:'none'},catalog.leaf,categories).title,'');
});
