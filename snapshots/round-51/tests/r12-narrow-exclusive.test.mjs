import test from 'node:test';
import assert from 'node:assert/strict';
import { createLayoutFrames } from '../src/app.js';
import { handlePlaceExclusiveAction, openPlaceExclusiveModal, renderPlaceExclusiveSection } from '../src/place-exclusive-entries.js';

test('竖窗和手机有独立外壳与框架状态，内部载入同一份窄页面', () => {
  const shell={ownerDocument:{createElement:()=>({dataset:{},remove(){}})},append(){}};
  const frames=createLayoutFrames(shell,'https://example.invalid/extension/');
  const vertical=frames.preload('portrait'), phone=frames.preload('mobile');
  assert.notEqual(vertical,phone);
  assert.equal(vertical.dataset.layout,'portrait');assert.equal(phone.dataset.layout,'mobile');
  assert.equal(vertical.src,phone.src);assert.match(phone.src,/\/ui\/portrait\.html$/);
});

const place={id:'08AKP',name:'中野百老汇'};
const sample={id:'sample',placeId:place.id,title:'雨夜',enabled:true,body:'第一行\n第二行 <原样显示>',conditions:{weatherTypes:['rain'],weekdays:[6]}};
function fixture(){
  const state={entries:[structuredClone(sample)]};
  const runtime={savePlaceExclusiveEntries(pid,entries){assert.equal(pid,place.id);state.entries=entries;},openPlaceExclusiveEditor(...args){state.editor=args;return true;}};
  return {state,ui:{engine:{placeExclusiveEntriesFor:()=>state.entries},bridge:{session:{runtime},store:{read:()=>({})}}}};
}

test('地区详情与编辑器完整直读，作者可以编辑、复制和暂停，无损恢复', async()=>{
  const {ui,state}=fixture();
  for(const simple of [false,true]){
    const html=renderPlaceExclusiveSection(ui,place,{context:'detail',simple});
    assert.match(html,/第一行\n第二行 &lt;原样显示&gt;/);
    assert.match(html,/lj-exclusive-cond[^>]*>周六/);assert.match(html,/lj-exclusive-cond[^>]*>下雨/);
    assert.equal(html.includes('data-exclusive-action="edit"'),!simple);
    assert.equal(html.includes('data-exclusive-action="duplicate"'),!simple);
    assert.equal(html.includes('data-exclusive-action="toggle"'),!simple);
  }
  const editor=renderPlaceExclusiveSection(ui,place,{context:'editor'});
  assert.match(editor,/第一行\n第二行 &lt;原样显示&gt;/);
  for(const action of ['edit','duplicate','toggle']) assert.ok(editor.includes(`data-exclusive-action="${action}"`));
  const button={dataset:{exclusiveAction:'toggle',entryId:sample.id}};
  await handlePlaceExclusiveAction(ui,button,place);assert.equal(state.entries[0].enabled,false);
  await handlePlaceExclusiveAction(ui,button,place);assert.equal(state.entries[0].enabled,true);
  assert.equal(state.entries[0].body,sample.body);
  const owner={}, onAfterSave=()=>{}; ui.ask=()=>{};
  await handlePlaceExclusiveAction(ui,{ownerDocument:owner,dataset:{exclusiveAction:'edit',entryId:'sample'}},place,{onAfterSave});
  assert.deepEqual(state.editor.slice(0,3),[place,'sample',owner]);
  assert.equal(state.editor[3].ask,ui.ask);assert.equal(state.editor[3].onAfterSave,onAfterSave);
  await handlePlaceExclusiveAction(ui,{ownerDocument:owner,dataset:{exclusiveAction:'duplicate',entryId:'sample'}},place);
  assert.equal(state.editor[1],null);assert.equal(state.editor[3].duplicateFromId,'sample');
});

test('专属编辑器在指定文档生成月份、旬、星期与中文天气胶囊，取消不写数据', async()=>{
  let root,onKey,removed=false,saves=0;
  const doc={activeElement:null,body:{append(node){root=node;}},addEventListener(type,fn){if(type==='keydown')onKey=fn;},removeEventListener(){},
    createElement(){return {innerHTML:'',setAttribute(){},querySelector(){return {focus(){}};},addEventListener(){},remove(){removed=true;}};}};
  const pending=openPlaceExclusiveModal({doc,entity:place,entryId:'sample',existingEntries:[sample],onSave:()=>saves++});
  assert.match(root.innerHTML,/id="lj-ex-heading"/);
  for(const [group,n] of Object.entries({months:12,monthParts:3,weekdays:7,weatherTypes:15})){
    const section=root.innerHTML.split('data-ex-group="'+group+'"')[1].split('</fieldset>')[0];assert.equal(section.match(/data-ex-choice=/g).length,n);
  }
  assert.match(root.innerHTML,/data-ex-choice="rain" aria-pressed="true">下雨/);
  assert.match(root.innerHTML,/data-ex-time="跨夜"/);assert.match(root.innerHTML,/data-ex-start-date/);
  onKey({key:'Escape',preventDefault(){},stopPropagation(){}});assert.equal(await pending,false);
  assert.equal(removed,true);assert.equal(saves,0);
});
