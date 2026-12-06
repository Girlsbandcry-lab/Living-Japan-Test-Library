import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const map = await readFile(new URL('../ui/map.js',import.meta.url),'utf8');
function method(name, scope) {
  const start = map.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));
  assert.ok(start>=0,name);
  return runInNewContext('('+map.slice(start,map.indexOf('\n  }',start)+4)+')',scope);
}

test('重排按钮在展开的搜索统计行内，折叠、清空或回普通地图时归还对应画布', () => {
  const button = {hidden:false,style:{}};
  const box = {getBoundingClientRect(){return {top:10,bottom:54};}};
  const makeHost = () => ({
    append(node){node.parentElement=this;},getBoundingClientRect(){return {top:10};},
    querySelector(sel){return sel.startsWith('[data-map-results]') ? this.status : box;}
  });
  const normal=makeHost(), full=makeHost(), status=makeHost();
  const local={full:true};full.status=status;
  const place=method('positionRecenterButton',{local,hosts:[normal,full],desktop:false,recenterButton:button,surface:{querySelector(){return null;}}});
  place();assert.equal(button.parentElement,status);
  full.status=null;place();assert.equal(button.parentElement,full);assert.equal(button.style.top,'47px');
  full.status=status;place();button.hidden=true;place();assert.equal(button.parentElement,full);
  local.full=false;place();assert.equal(button.parentElement,normal);
});

test('切入窄版大地图用新尺寸避开控件，正在切换时改选、退出或进入选点模式即止', async () => {
  for(const change of ['none','selected','exit','picker','query']){
    let selected={id:'市',type:'行政区'},positioned=0;
    const frames=[],calls=[],local={full:true,query:'三鹰'},state={page:'map'};
    const scope={desktop:false,local,state,layoutActive:true,board:false,focusRequest:3,focusCurrent:t=>t===3,current:()=>selected,
      requestAnimationFrame:fn=>frames.push(fn),positionRecenterButton(){positioned++;},
      map:{hasAnchor:()=>false,async locate(e,opts){calls.push([e.id,opts.avoidControls,opts.showAreaOutline,opts.isCurrent()]);}}};
    const run=method('refreshFullSearchViewport',scope)();
    assert.equal(frames.length,1);frames.shift()();
    if(change==='selected')selected={id:'站'};
    if(change==='exit')local.full=false;
    if(change==='picker')state.placeEditor={picker:{}};
    if(change==='query')local.query='中原';
    frames.shift()();await run;
    assert.deepEqual(calls,change==='none'?[['市',true,true,true]]:[]);
    assert.equal(positioned,change==='none'?1:0);
  }
});
