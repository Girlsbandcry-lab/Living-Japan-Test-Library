import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import * as browse from '../ui/browse.js';
import { workshopTargetMarkup } from '../ui/author-drafts.js';

function scrollTrack(width, content) {
  let left = 0, resize, disconnected = false;
  const node = new EventTarget();
  node.clientWidth = width;
  node.scrollWidth = content;
  Object.defineProperty(node, 'scrollLeft', {
    get: () => left,
    set: next => { left = Math.max(0, Math.min(next, node.scrollWidth - node.clientWidth)); },
  });
  node.ownerDocument = { defaultView: { ResizeObserver: class {
    constructor(callback) { resize = callback; }
    observe(target) { assert.equal(target, node); }
    disconnect() { disconnected = true; }
  }}};
  return {
    node,
    move(next, notify = true) {
      node.scrollLeft = next;
      if (notify) node.dispatchEvent(new Event('scroll'));
    },
    resize(width, content = node.scrollWidth) {
      node.clientWidth = width;
      node.scrollWidth = width ? content : 0;
      node.scrollLeft = left;
      resize();
    },
    get disconnected() { return disconnected; },
  };
}

test('三条地区路径独立跟随右端，同路径缩窄、重新显示和抽屉开合保留人工左滑', () => {
  const horizontal = scrollTrack(115, 380), portrait = scrollTrack(150, 380), drawer = scrollTrack(0, 0);
  const tracks = [horizontal, portrait, drawer].map(({node}) => browse.createBreadcrumbScroll(node));
  const [desktopTrail, portraitTrail, drawerTrail] = tracks;
  for (const track of tracks) track.sync('地区/町/设施');
  assert.equal(horizontal.node.scrollLeft, 265);
  assert.equal(portrait.node.scrollLeft, 230);
  assert.equal(drawer.node.scrollLeft, 0);

  horizontal.resize(100);
  assert.equal(horizontal.node.scrollLeft, 280, '右槽到达后继续贴右');
  portrait.move(65, false);
  portraitTrail.remember();
  portrait.resize(85);
  portraitTrail.sync('地区/町/设施');
  assert.equal(portrait.node.scrollLeft, 65, '按钮在滚动事件到达前插入也保留手移');
  portrait.resize(0);
  portrait.resize(120, 380);
  assert.equal(portrait.node.scrollLeft, 65, '同路径隐藏后复现旧偏移');
  portrait.resize(350);
  assert.equal(portrait.node.scrollLeft, 30, '移除右槽后宽栏自然钳位');
  portrait.resize(120);
  assert.equal(portrait.node.scrollLeft, 65, '重新插入右槽时复原临时被钳位的人工偏移');
  drawer.resize(110, 380);
  assert.equal(drawer.node.scrollLeft, 270);
  assert.equal(portrait.node.scrollLeft, 65, '抽屉贴右只滚动抽屉');

  portrait.move(260);
  portrait.resize(105);
  assert.equal(portrait.node.scrollLeft, 275, '手动回到最右后重新跟随');
  horizontal.move(45);
  horizontal.resize(0);
  desktopTrail.sync('地区/县/商场');
  horizontal.resize(120, 440);
  assert.equal(horizontal.node.scrollLeft, 320, '隐藏态收到了新路径后在首次显示时贴右');

  drawer.move(40);
  drawer.resize(0);
  drawer.resize(110, 380);
  assert.equal(drawer.node.scrollLeft, 40, '抽屉自己的手动位置也独立保留');
  for (const track of tracks) track.destroy();
  assert.ok(horizontal.disconnected && portrait.disconnected && drawer.disconnected);
});

test('个人写入无灰胶囊，作品保持切回及对比，用户设置只留下资料入口', async () => {
  assert.equal(workshopTargetMarkup(), '');
  assert.equal(workshopTargetMarkup({type:'personal'}), '');
  const work = {type:'work', title:'街角 & 书店'};
  assert.match(workshopTargetMarkup(work, {shadowed:true,id:'00123'}), /街角 &amp; 书店.*data-workshop-personal.*data-workshop-compare.*00123/);
  assert.doesNotMatch(workshopTargetMarkup(work, {allowPersonalSwitch:false}), /data-workshop-personal/);

  const source = await readFile(new URL('../ui/settings.js', import.meta.url), 'utf8');
  const begin = source.indexOf('  function commonHtml()');
  const end = source.indexOf('  const mapPointVisibility', begin);
  assert.ok(begin > 0 && end > begin);
  for (const mode of ['simple','author']) for (const desktop of [true,false]) {
    const html = runInNewContext(source.slice(begin, end)+'\ncommonHtml()', {
      store:{read:()=>({})}, settings:()=>({}), interfaceMode:()=>mode, keepBirdWithPanel:()=>false,
      desktop, ui:{bridge:{localWorks:true},authorDrafts:true}, toggle:()=>'', select:()=>'', controlButtons:()=>'', readThemePreference:()=>'', CHANNELS:[],
      row:(_label,content)=>content, group:(_label,_note,content)=>content, button:(_action,label)=>label,
    });
    assert.match(html, /载入文件.*选择作品/);
    assert.equal(html.includes('作品草稿箱'), mode === 'author');
  }
});
