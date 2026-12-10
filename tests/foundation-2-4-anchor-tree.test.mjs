import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAnchorWorldbookEntryText as write } from '../src/cast-anchor-worldbook.js';
import { ANCHOR_ENTRY_COMMENT, isOwnedAnchorWorldbookEntry, parseAnchorWorldbookText as read } from '../src/cast-character-reader.js';

const empty = name => ({name, home: null, school: null, work: null, hangouts: []});
const place = (path, note = '', placeHint = '', storyName) => ({
  path, note, placeHint, ...(storyName ? {storyName} : {}),
});

test('共用的省市、分叉生活带和营业场所各写一次，习惯和故事称呼各归原主', () => {
  const common = '神奈川县·川崎市·中原区·元住吉一带';
  const campus = common + '·联合高校';
  const amber = common + '·琥珀';
  const shop = common + '·罗森 麻布十番';
  const base = common + '·第七温室';
  const hall = '木窗朝海，玻璃屋内种着花草、药材和菜苗';
  const input = [
    {...empty('小林葵'), aliases: ['葵', '小葵'], isPlayerPersona: true,
      home: place(base, '夜班：开木窗，抄表、浇水', hall, '白鲸亭'), school: place(campus, '学生会室'),
      work: place(shop, '夜班', '便利店'), hangouts: [place(amber, '靠窗位', '纯喫茶'), place(shop, '', '便利店')]},
    {...empty('高桥莲'), home: place(base, '看植物', hall, '旧庭院'), school: place(campus),
      hangouts: [place(shop, '买饭团', '便利店'), place(amber, '二楼', '纯喫茶'), place(shop, '等末班车', '便利店')]},
    {...empty('青叶'), home: place(base, '', hall)},
  ];
  const text = write(input);
  assert.equal(text.split('\n')[0], '角色名册：小林葵（简称：葵，小葵｜玩家角色）、高桥莲、青叶');
  for (const name of [common, '联合高校', '琥珀（纯喫茶）', '罗森 麻布十番（便利店）', '第七温室', hall]) {
    assert.equal(text.split(name).length - 1, 1, name);
  }
  assert.ok(text.includes('  · 联合高校 —— 小林葵［学校：学生会室］；高桥莲［学校］'));
  assert.ok(text.includes('第七温室（' + hall + '｜故事称呼1：白鲸亭'));
  assert.ok(text.includes('小林葵［住处：夜班：开木窗，抄表、浇水］'));
  assert.deepEqual(read(text), input);
  assert.equal(write(read(text)), text);
  assert.ok(isOwnedAnchorWorldbookEntry({comment: ANCHOR_ENTRY_COMMENT, content: text}));
});

test('手写分隔符、长注、同名人物、换行、空角色与没有分叉的上下级可反复保存', () => {
  const path = ' 青叶镇·广场（旧称）·白鲸亭 ';
  const note = '想起“旧书”——值班前要先去角落把书从头读一遍。｜原字保留；\n［习惯］。';
  const storyName = '白鲸亭；又名“夜色”';
  const input = [
    {...empty('岚、晴'), aliases: ['岚｜晴', '旧名（两字）', '岛\\海'], home: place(path, note, '', storyName)},
    {...empty('岚、晴'), work: place(path + '·书架', '手写「：」，备注。', '', '书架')},
    empty('空白角色'),
  ];
  const text = write(input);
  assert.deepEqual(read(text), input);
  assert.equal(write(read(text)), text);
});

test('旧平铺档兼容行内简称与带项目符号的简称行，保存后不会把旧习惯拼进地点说明', () => {
  const input = '[角色常驻活动据点]\n- 青叶（简称：阿青｜玩家角色）\n  • 简称：叶子\n  - 学校：川崎市·联合高校（故事称呼：联合学院｜学园祭）\n  · 常去：川崎市·琥珀（靠窗位）';
  const [person] = read(input);
  assert.deepEqual(person.aliases, ['阿青', '叶子']);
  assert.equal(person.school.note, '学园祭');
  assert.equal(person.school.storyName, '联合学院');
  assert.equal(Object.hasOwn(person.school, 'placeHint'), false);
  const text = write([person]);
  const [back] = read(text);
  assert.equal(back.school.placeHint, '');
  assert.equal(back.hangouts[0].note, '靠窗位');
  assert.equal(write([back]), text);
});
