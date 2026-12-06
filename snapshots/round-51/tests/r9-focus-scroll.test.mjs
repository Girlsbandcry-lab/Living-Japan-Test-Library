import test from 'node:test';
import assert from 'node:assert/strict';
import {createRelatedPanel} from '../ui/related-panel.js';

test('refreshing favorites keeps the current directory scroll, while selecting a different place starts at the top',async()=>{
  let list,done,version=0;
  const document={defaultView:{getComputedStyle:()=>({overflowY:'auto'})}};
  const feed={ownerDocument:document,clientHeight:460,scrollHeight:460,scrollTop:0};
  const host={
    matches:()=>false,
    querySelector:()=>list,
    get firstElementChild(){return list},
    set innerHTML(html){list=html?{ownerDocument:document,scrollTop:0,scrollHeight:980,clientHeight:220,closest:()=>feed}:null},
  };
  const panel=createRelatedPanel({
    catalog:{relatedPage:async(entity)=>({items:[{id:'child',name:entity.name+'下属'}],total:1})},
    favoriteIds:()=>[],escape:String,summary:()=>'',marksRevision:()=>version,
    redraw(){panel.render(host);done()},
  });
  async function reload(id){
    const ready=new Promise(resolve=>{done=resolve});
    panel.select({id,name:id},++version);
    panel.render(host);
    await ready;
  }
  await reload('同一地点');
  list.scrollTop=91;
  await reload('同一地点');
  assert.equal(list.scrollTop,91);
  await reload('另一地点');
  assert.equal(list.scrollTop,0);
  panel.destroy();
});
