import assert from 'node:assert/strict';
import test from 'node:test';

import { createGeographicDirectory } from '../src/geographic-directory.js';
const admin=(id,parentId,childCount)=>({id,name:id,regionCode:'13',isAdministrative:true,parentId,childCount});
const place=(id,adminNodeId,parents)=>({id,name:id,regionCode:'13',adminNodeId,...(parents===undefined?{}:{parents})});
const part=(path,adminNodeIds,adminCounts,adminDirectIds)=>({path,adminNodeIds,adminCounts,...(adminDirectIds?{adminDirectIds}:{})});
const admins=[admin('A','navigation:root',5),admin('B','navigation:root',2),admin('A-ward','A',0)];
const sections=[
 part('A1',['A'],{A:3},{A:['public','move','station']}),
 part('A2',['A'],{A:1},{A:['closed','public']}),
 part('B1',['B'],{B:2},{B:['b-1','b-2']}),
];
const payloads={
 A1:[place('public','A'),place('move','A',['A']),place('station','A',['A']),place('nested','A',['station'])],
 A2:[place('closed','A',['A'])],
 B1:[place('b-1','B',['B']),place('b-2','B',['B'])],
};
function fixture({parts=sections,extras=[],withdrawn=[],read}={}) {
 const reads=[];
 const directory=createGeographicDirectory({
  index:{runtimeSource:{kind:'overture'},canonicalPlaces:{geographicIndex:{parts}}},
  read:async name=>{reads.push(name);return {nodes:read?await read(name):payloads[name]};},
  supplements:()=>[...admins,...extras],
  normalizeNode:row=>withdrawn.includes(row.id)&&!row.personalPlace?null:row,
 });
 return {directory,reads};
}
const ids=async (d,id)=>(await d.page(id,{limit:20})).items.map(i=>i.id).sort();

test('cold count joins the base IDs with new author, personal and administrative children without a shard load',async()=>{
 const extras=[place('writer','A',['A']),{...place('private','A'),personalPlace:true},place('writer','A',['A'])];
 const {directory:d,reads}=fixture({extras});
 assert.equal((await d.node('A')).childCount,7);
 assert.equal(await d.node('station'),null);
 assert.deepEqual(reads,[]);
 assert.deepEqual(await ids(d,'A'),['A-ward','closed','move','private','public','station','writer']);
 assert.equal((await d.node('A')).childCount,7);
});

test('body-only overrides preserve a base fallback and never bring a nested child or another district into A',async()=>{
 const {directory:d}=fixture({extras:[
  {id:'public',name:'正文覆盖'},
  place('nested','A'),
  place('b-1','A'),
 ]});
 assert.equal((await d.node('A')).childCount,5);
 assert.equal((await d.node('B')).childCount,2);
 assert.deepEqual(await ids(d,'A'),['A-ward','closed','move','public','station']);
 assert.deepEqual(await ids(d,'B'),['b-1','b-2']);
 assert.deepEqual((await d.parents('nested')).map(row=>row.id),['station']);
 assert.equal((await d.node('public')).name,'正文覆盖');
});

test('explicit reparenting, empty list fallback, withdrawal and duplicate IDs match the expanded graph',async()=>{
 const {directory:d}=fixture({withdrawn:['closed'],extras:[
  place('move','A',['B']),
  place('b-1','A',['A']),
  place('nested','A',[]),
  place('new','B',['B']),
  place('new','B',['B']),
 ]});
 assert.equal((await d.node('A')).childCount,5);
 assert.equal((await d.node('B')).childCount,3);
 assert.deepEqual(await ids(d,'A'),['A-ward','b-1','nested','public','station']);
 assert.deepEqual(await ids(d,'B'),['b-2','move','new']);
 assert.equal(await d.node('closed'),null);
});

test('withdrawal can retain a true separately saved personal branch',async()=>{
 const {directory:d}=fixture({withdrawn:['closed'],extras:[{...place('closed','B',['B']),personalPlace:true}]});
 assert.equal((await d.node('A')).childCount,4);
 assert.equal((await d.node('B')).childCount,3);
 assert.deepEqual(await ids(d,'B'),['b-1','b-2','closed']);
});

test('an in-flight scope uses the cold union until every shared read completes',async()=>{
 let release;
 const gate=new Promise(done=>{release=done;});
 const {directory:d,reads}=fixture({extras:[place('writer','A',['A'])],read:async name=>{
  if(name==='A2') await gate;
  return payloads[name];
 }});
 const opening=d.page('A');
 try{
  await new Promise(done=>setImmediate(done));
  assert.deepEqual(reads,['A1','A2']);
  assert.equal((await d.node('A')).childCount,6);
 }finally{release();}
 assert.equal((await opening).total,6);
 assert.equal((await d.node('A')).childCount,6);
});

test('old and partially indexed admin scopes preserve their original estimates and confirmed expansion',async()=>{
 const without=sections.map(({adminDirectIds,...rest})=>rest);
 const mixed=[sections[0],without[1],sections[2]];
 const extras=[place('writer','A',['A']),place('other','B',['B'])];
 for(const parts of [without,mixed]){
  const {directory:d,reads}=fixture({parts,extras});
  assert.equal((await d.node('A')).childCount,5);
  assert.equal((await d.node('B')).childCount,parts===mixed?3:2);
  assert.deepEqual(reads,[]);
  assert.equal((await d.page('A')).total,6);
 }
});
