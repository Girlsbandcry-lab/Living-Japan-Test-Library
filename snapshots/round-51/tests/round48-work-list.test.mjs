import assert from 'node:assert/strict';
import test from 'node:test';

const key = (author, work) => JSON.stringify([author, work]);
const view = () => import('../ui/local-work-list.js');

test('作品选择器将同族变体分组，保留异族同时启用及明确的叠放先后', async () => {
  const { describeInstalledWorks } = await view();
  const original = { authorId: 'lab', workId: 'kawasaki', title: '川崎', version: 1 };
  const derivative = { authorId: 'circle', workId: 'kawasaki-new', title: '川崎改版', lineageId: 'lab/kawasaki', version: 2 };
  const other = { authorId: 'circle', workId: 'uji', title: '宇治', version: 1 };
  const list = describeInstalledWorks({
    works: [original, derivative, other],
    enabledWorks: [key('circle', 'uji'), key('circle', 'kawasaki-new')],
  });
  assert.deepEqual(list.groups.map(group => [group.id, group.rows.map(row => [row.title, row.enabled])]), [
    ['lab/kawasaki', [['川崎', false], ['川崎改版', true]]],
    ['circle/uji', [['宇治', true]]],
  ]);
  assert.deepEqual(list.stack.map(row => row.title), ['川崎改版', '宇治']);
});

test('官方基座无替代时常驻，同族替代退出时自动恢复', async () => {
  const { describeInstalledWorks } = await view();
  const base = { authorId: 'official', workId: 'metro', title: '首都圈舞台', bundled: true };
  const derivative = { authorId: 'circle', workId: 'metro-new', lineageId: 'official/metro', title: '首都圈改版' };
  const other = { authorId: 'circle', workId: 'uji', title: '宇治' };
  const works = [base, derivative, other];
  const isBaseEnabled = map => describeInstalledWorks({ works, ...map }).groups[0].rows[0].enabled;
  assert.equal(isBaseEnabled({ enabledWorks: [key('circle', 'uji')] }), true);
  assert.equal(isBaseEnabled({ enabledWorks: [key('circle', 'metro-new')] }), false);
  assert.equal(isBaseEnabled({ selected: key('circle', 'metro-new') }), false);
});

test('保留同源轻提示，同点冲突在启用前只询问一次且回传所选顺序', async () => {
  const { confirmAddonChange, workChangeNotices } = await view();
  const prompts=[], calls=[];
  const ui={ask:async item=>{prompts.push(item);return 'prefer-existing';}};
  const result=await confirmAddonChange(ui,async options=>{
    calls.push(options);
    return options.decision ? {changed:true,replaced:[{title:'旧川崎'}]}
      : {needsConflict:true,conflictToken:'同一登记',conflicts:[{title:'川崎日常',placeIds:['0BIGL']}]};
  });
  assert.equal(prompts.length,1);
  assert.match(prompts[0].message,/川崎日常.*1 处/);
  assert.deepEqual(prompts[0].choices.map(row=>row.id),['replace','prefer-new','prefer-existing','cancel']);
  assert.deepEqual(calls,[{},{decision:'prefer-existing',conflictToken:'同一登记'}]);
  assert.deepEqual(workChangeNotices(result),['同源改版 · 已自动替代《旧川崎》']);
});


test('本地库曾覆盖官方同编号时仍显示两个可切换版本', async () => {
  const { describeInstalledWorks } = await view();
  const original = {authorId:'official', workId:'metro', title:'官方首都圈', bundled:true};
  const local = {authorId:'official', workId:'metro', title:'本地改稿'};
  const list = describeInstalledWorks({
    works:[local],bundledWork:original,bundledEnabled:false,enabledWorks:[key('official','metro')],
  });
  assert.deepEqual(list.groups[0].rows.map(row=>[row.title,row.enabled]),[['官方首都圈',false],['本地改稿',true]]);
  assert.deepEqual(list.stack.map(row=>row.title),['本地改稿']);
});
