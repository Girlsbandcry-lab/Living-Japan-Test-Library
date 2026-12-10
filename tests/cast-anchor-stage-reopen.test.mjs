import test from 'node:test';
import assert from 'node:assert/strict';
import {createAnchorWorkflow} from '../src/cast-anchor-modal-workflow.js';
import {saveAnchorDraft} from '../src/cast-anchor-draft.js';

test('同聊天重开时剔除停用舞台、勾上新舞台，并记住玩家主动取消的舞台', async () => {
  const stage = (key, title, name) => ({key, title, roots:[{id:key+'-root',name,children:[]}]});
  const retired=stage('port','港区旧篇','退役船坞');
  const unchecked=stage('desert','流沙篇','避风驿馆');
  const fresh=stage('valley','谷地新篇','山谷车站');
  const places=new Map([retired,unchecked,fresh].flatMap(pack=>pack.roots.map(root=>[root.id,root])));
  const catalog={navigationRoot:'navigation:root',browsePage:async()=>({items:[]}),get:id=>places.get(id)};
  const ctx={chatId:'同一聊天',characterId:0,characters:[{name:'小枫',avatar:'maple.png'}]};
  const engine={data:{fictionalStages:[retired,unchecked]}};
  const values=new Map();
  const storage={setItem:(key,value)=>values.set(key,value),getItem:key=>values.get(key)};
  const config={mode:'custom_direct',presetFrame:{mode:'off'},promptPostprocess:'default'};

  function newPanel() {
    const state={extraLoadedBooks:[],selectedWorldKeys:new Set(),selectedCharKeys:new Set(),
      selectedScopeIds:new Set(),knownStageScopeIds:null,perScopeAreaCache:new Map(),activeStep:2};
    const workflow=createAnchorWorkflow({modalState:state,requests:{},dom:{},keyStorage:()=>storage,
      getContext:()=>ctx,getCatalog:()=>catalog,getEngine:()=>engine,currentSettings:()=>({}),
      resolvePlannerApi:()=>({config}),setStatus:(message,tone)=>assert.notEqual(tone,'error',message),render:()=>{}});
    return {state, workflow};
  }
  async function openAndPreview(panel) {
    await panel.workflow.refreshChatCardContext({preserveExistingDraft:true,initialView:'wizard'});
    assert.equal(panel.state.catalogReady,true);
    const preview=await panel.workflow.previewRequest('areas');
    return preview.messages.map(message=>message.content).join('\n');
  }

  const panel=newPanel();
  const first=await openAndPreview(panel);
  assert.match(first,/退役船坞/u);
  assert.match(first,/避风驿馆/u);
  assert.deepEqual(new Set(panel.state.knownStageScopeIds),new Set(['stage:port','stage:desert']));
  panel.state.selectedScopeIds.delete('stage:desert');
  await panel.workflow.refreshScopedLargeAreas();
  saveAnchorDraft(panel.state,storage);

  engine.data.fictionalStages=[unchecked,fresh];
  for (const reopening of [panel,newPanel()]) {
    const next=await openAndPreview(reopening);
    assert.deepEqual([...reopening.state.selectedScopeIds],['stage:valley']);
    assert.deepEqual(new Set(reopening.state.knownStageScopeIds),new Set(['stage:desert','stage:valley']));
    assert.match(next,/谷地新篇/u);
    assert.match(next,/山谷车站/u);
    assert.doesNotMatch(next,/港区旧篇|退役船坞|流沙篇|避风驿馆/u);
  }
});
