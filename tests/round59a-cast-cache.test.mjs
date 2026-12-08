import test from 'node:test';
import assert from 'node:assert/strict';
import { createCastBookCache, readActiveCastCharacters } from '../src/cast-character-reader.js';
import { createCastFloorTracker } from '../src/cast-tag-parser.js';

const entry = name => ({entries:{0:{uid:0, constant:true, comment:'人物', content:name}}});
function context(load) {
  return {characterId:0, chatId:'A', characters:[{name:'小林',avatar:'林.png',data:{extensions:{world:'校园'}}}], chat:[], loadWorldInfo:load};
}
const floor = names => ({is_user:false,mes:'<ljworld_cast>\n'+names.map(([n,p])=>n+' | '+p+' | 散步').join('\n')+'\n</ljworld_cast>'});

test('角色书同版本只读一次，迟到的旧书不覆盖新内容，手动和换身份能重新读取', async () => {
  const books = createCastBookCache();
  let finish, reads = 0;
  const ctx = context(() => ++reads===1 ? new Promise(resolve=>{finish=resolve;}) : Promise.resolve(entry('新版')));
  const first = books.read('校园', ctx);
  const same = books.read('校园', ctx);
  assert.equal(first,same);
  await Promise.resolve();
  assert.equal(books.invalidate('别册'), false);
  assert.equal(books.invalidate('校园'), true);
  const fresh=await readActiveCastCharacters(ctx,{books});
  finish(entry('旧版')); await first;
  assert.equal(fresh.cards[0].constantEntries[0].content,'新版');
  assert.equal((await readActiveCastCharacters(ctx,{books})).cards[0].constantEntries[0].content,'新版');
  assert.equal(reads,2);
  const tracker=createCastFloorTracker({getContext:()=>ctx,persistSubSnapshots:false});
  await tracker.refresh();await tracker.refresh();assert.equal(reads,3);
  ctx.chatId='B';await tracker.refresh();assert.equal(reads,4);
  await tracker.refresh({force:true});assert.equal(reads,5);
});

test('不同地点并发，同址共享，结果保持原顺序，目录变化与手动刷新重算，旧账本至多256处',async()=>{
  let calls=0,version=0,slow=false;
  const waiting=new Map();
  const catalog={castPathRevision:()=>version, search:async name=>{
    calls++;
    if(slow)await new Promise(done=>waiting.set(name,done));
    return [{id:name,name}];
  }};
  const ctx={chatId:'A',chat:[floor([['甲子','西站'],['乙子','东站'],['丙子','西站']])]};
  const tracker=createCastFloorTracker({getContext:()=>ctx,getCatalog:()=>catalog,persistSubSnapshots:false});
  slow=true;
  const run=tracker.refresh();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual([...waiting.keys()],['西站','东站']);
  waiting.get('东站')();waiting.get('西站')();
  assert.deepEqual((await run).characters.map(c=>[c.name,c.placeEntity.id]),[['甲子','西站'],['乙子','东站'],['丙子','西站']]);
  slow=false;
  await tracker.refresh();assert.equal(calls,2);
  version++;await tracker.refresh();assert.equal(calls,4);
  await tracker.refresh({force:true});assert.equal(calls,6);
  for(let i=0;i<256;i++){
    ctx.chat[0]=floor([['甲子','站点'+i]]);
    await tracker.refresh();
  }
  const before=calls;ctx.chat[0]=floor([['甲子','西站']]);
  await tracker.refresh();assert.equal(calls,before+1);
});
