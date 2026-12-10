import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {composeMapPlaces} from '../src/map-document-composition.js';
import {applyAuthorPlaces} from '../src/author-place-data.js';
import {createBaselineEngine} from '../src/baseline.js';

const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url)));
const place = (seq, name, parentId) => ({id:'@work:story/school/p' + String(seq).padStart(4,'0'), name, parentId, type:'具名地点'});
const school = place(1,'联合学院',null), hall = place(2,'中央礼堂',school.id);
const shop = {...place(3,'校内小卖部',hall.id), summary:'小店的一句话介绍', originalName:'封存原名'};
const main = {mapId:'japan',authorId:'story',workId:'school',title:'学园篇',calendarBase:'gregorian',
  fictionalStageBoost:true,places:[school,hall,shop]};
const dock = {...main, workId:'port', title:'港口篇',places:[{...place(1,'港口基地',null),id:'@work:story/port/p0001'}]};
const compose = (works, mapFile) => composeMapPlaces({works,mapFile,basePlace:()=>null});
const engineFor = content => createBaselineEngine(applyAuthorPlaces(runtime, content));

test('启用顺序决定骨架顺序，仅输出头两层的公开名称，空场景也能展开', async () => {
  const content = await compose([dock,main]);
  assert.deepEqual(content.fictionalStages.map(s=>s.title), ['港口篇','学园篇']);
  assert.deepEqual(content.fictionalStages[1].placeIds, [school.id,hall.id,shop.id]);
  const engine=engineFor(content);
  const prompt=engine.runEngine([],{},{}).prompt;
  assert.match(prompt,/架空舞台[\s\S]*港口篇[\s\S]*港口基地[\s\S]*学园篇[\s\S]*联合学院[\s\S]*中央礼堂/u);
  assert.doesNotMatch(prompt,/校内小卖部|小店的一句话介绍|封存原名/u);
  const withEvent=engine.assemblePrompt([{id:'ev',layer:'EV',body:'会场活动'}], 'background');
  assert.ok(withEvent.indexOf('架空舞台') < withEvent.indexOf('会场活动'));
  assert.doesNotMatch(engine.assemblePrompt([], 'background', [], {}, null, null, [hall.id]), /中央礼堂/u);
  assert.equal(engine.runEngine([],{masterEnabled:false},{}).prompt, '');
});

test('作品关闭提权或退出后不留骨架；独立底图与同包地点共享一行', async () => {
  const quiet = await compose([{...main,fictionalStageBoost:false,calendarBase:'free'}]);
  assert.ok(!quiet.fictionalStages?.length);
  assert.ok(quiet.places.every(p=>!p.fictionalStageBoost));
  assert.equal(engineFor(quiet).assemblePrompt([],'background'),'');
  const geometry = {mapId:'fiction', authorId:'story',workId:'school',mapName:'地图名',baseBoardId:'standalone',places:[school]};
  const sameWork={...main,mapId:'fiction',places:[hall,shop]};
  const merged=await compose([sameWork],geometry);
  assert.equal(merged.fictionalStages.length,1);
  assert.deepEqual(merged.fictionalStages[0].roots,[{id:school.id,name:school.name,children:[{id:hall.id,name:hall.name}]}]);
  assert.ok(merged.places.every(p=>p.fictionalStageBoost));
});

test('同编号覆盖后采用有效作品，撤下的地点和官方底稿不会混进架空骨架', async () => {
  const official = {...dock,bundled:true,title:'地区资料',fictionalStageBoost:true};
  const revision = {...dock,fictionalStageBoost:false,places:[{...hall,name:'作者替换的礼堂'}],withdrawnPlaceIds:[shop.id]};
  const content = await compose([official,main,revision]);
  assert.deepEqual(content.fictionalStages.map(stage=>stage.placeIds),[[school.id]]);
  assert.deepEqual(content.fictionalStages[0].roots,[{id:school.id,name:school.name,children:[]}]);
  assert.ok(!content.places.some(row=>row.id === shop.id));
});
