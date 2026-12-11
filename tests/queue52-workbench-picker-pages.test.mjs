import test from 'node:test';
import assert from 'node:assert/strict';
import {copyPickedEntriesToDraft,createWorkbenchSourcePicker} from '../src/workbench-picker.js';
import {indexedWorkbenchPlaces} from '../src/workbench-region-pages.js';
import {readFile} from 'node:fs/promises';

test('首都圈精修从模块位置读取605处，末页与第一项均可选',async()=>{
  const picker=createWorkbenchSourcePicker({sharedMaterialTransportFor:()=>({read:async()=>({})}),
    fetcher:async url=>Response.json(JSON.parse(await readFile(url,'utf8')))});
  const page=await picker.readPage('reg-bundled-metro-places',{page:11});
  assert.equal(page.total,605);
  assert.equal(page.page,11);
  assert.equal(page.entries.length,5);
  assert.ok(page.entries.every(row=>row.fields.typeId && row.sourcePlaceId));
});

test('下载包全部分片均可搜索；翻页和按区下钻只读命中页，原名不入索引',async()=>{
  const tables=[], districts=[], spans=[], words=[], records=new Map(), reads=[];
  for(let d=0;d<20;d++){
    const path='ward'+d,start=10000+50*d,rows=[];
    districts.push(path); spans.push([start,start+49,d,0]);
    tables.push({path,districtCode:path,adminNodeIds:[path],count:50});
    for(let n=0;n<50;n++){
      const id=(start+n).toString(36).toUpperCase().padStart(5,'0'), name='商店'+d+'号'+n;
      rows.push({id,name,originalName:'只作备查',adminNodeId:path});
      words.push([id,[name],'店',path]);
    }
    records.set(path,{rows});
  }
  records.set('index',{rows:words,normalized:true});
  records.set('locator',{districts,spans});
  const fetchPage=indexedWorkbenchPlaces({placeTables:tables,placeSearchPaths:['index'],placeLocatorPaths:['locator']},
    async path=>{reads.push(path);return records.get(path);},row=>row,async()=>[]);
  const last=await fetchPage({page:17});
  assert.equal(last.total,1000);assert.equal(last.entries.at(-1).name,'商店19号49');
  assert.deepEqual(reads.filter(p=>p.startsWith('ward')),['ward19']);
  const deep=await fetchPage({query:'商店18号49',adminId:'ward18'});
  assert.deepEqual(deep.entries.map(row=>row.name),['商店18号49']);
  assert.equal((await fetchPage({query:'只作备查'})).total,0);
  assert.equal((await fetchPage({adminId:'ward17'})).total,50);
});

test('异界地区与无坐标子地点逆序挑入，保持所属、精确分类、条件及正文原字',()=>{
  const draft={authorId:'demo',workId:'school',mapId:'japan',places:[]};
  const sourceCategories={hall:{id:'hall',name:'暗厅',layer:'IN',expansionTag:'夜校场地',badgeText:'夜'}};
  const child={itemType:'place',sourcePlaceId:'old-child',sourcePackId:'source',title:'教室',parentId:'old-parent',
    fields:{typeId:'hall'},body:'原文\n\n\n保留',exclusiveEntries:[{title:'夜班',body:'  留白  ',conditions:{months:[13]}}]};
  const parent={itemType:'place',sourcePlaceId:'old-parent',sourcePackId:'source',title:'里界',parentId:'00010',
    fields:{realmOverride:{daylightProfile:'sunless',isolateParentUniversal:true}}};
  copyPickedEntriesToDraft(draft,[child,parent],{sourceCategories});
  const [room,campus]=draft.places;
  assert.equal(room.parentId,campus.id);assert.equal(campus.parentId,'00010');assert.equal(room.coordinates,null);
  assert.equal(room.body,child.body);assert.equal(room.exclusiveEntries[0].body,'  留白  ');
  assert.deepEqual(room.exclusiveEntries[0].conditions,{months:[13]});
  assert.equal(campus.realmOverride.isolateParentUniversal,true);
  assert.equal(draft.workbenchCategories[0].badgeText,'夜');
});
