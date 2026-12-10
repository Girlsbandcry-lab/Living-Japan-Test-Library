import test from 'node:test';
import assert from 'node:assert/strict';
import {stripLegacyTaskFormat} from '../src/task-prompt-legacy-formats.js';

test('旧格式样例可改例值和行尾空白，保留前后作者自订规则及不完整的引用',()=>{
  const blocks = {
    worldbookCatalog:'书号|分类名|UID列表\n例如 B2|春潮传说|2,7-19',
    workbenchSurvey:[
      '## 请严格按以下零转义纯文本标签格式返回（不要输出 JSON 或代码块外壳）：','=== EVAL ===',
      'PACK_KIND: standalone-board','SUMMARY: 只做外港','PICK_PACK: author-work | 北湾 | 海风',
      '=== CHECKLIST ===','- [ ] PLACE | 望潮楼 | 港口 | 看潮位','=== END_EVAL ===',
    ].join('\n'),
    workbenchChecklist:['=== ITEM: PLACE ===','NAME: 售票厅','PARENT: 候船楼','=== BODY ===','窗沿留着涨潮的水迹。','=== END ==='].join('\n'),
    workbenchDiscussion:['=== CHECKLIST ===','- [ ] SLICE | 大潮 | 码头 | 潮线'].join('\n'),
    workbenchSummary:['输出格式：TITLE: 港口通行新规','=== BODY ===','东岸只用渡船。','=== END ==='].join('\n'),
  };
  for (const [key,block] of Object.entries(blocks)) {
    const sample=block.split('\n').map(line=>line+'  ').join('\r\n');
    const saved='两句之间留换气。\r\n'+sample+'\r\n保留此处我补写的 `=== END ===` 说明。';
    assert.equal(stripLegacyTaskFormat(key,saved),'两句之间留换气。\r\n保留此处我补写的 `=== END ===` 说明。',key);
  }
  const authorText='我讲解如何在文字里提及 === BODY ===。\n=== ITEM: PLACE ===\n测试故事中的资料格式。\n=== END ===';
  assert.equal(stripLegacyTaskFormat('workbenchChecklist',authorText),authorText);
  const copy='- 当作者与你商量架构或排期时：用简明自然中文回答；若需新增待写排期，可在回复末尾附上 `=== CHECKLIST ===` 与 `- [ ] PLACE|SLICE|MAT | 名称 | 上级归属 | 一句话切入点` 行。';
  assert.match(stripLegacyTaskFormat('workbenchDiscussion',copy),/简明自然中文/u);
  assert.doesNotMatch(stripLegacyTaskFormat('workbenchDiscussion',copy),/CHECKLIST/u);
  assert.equal(stripLegacyTaskFormat('workbenchDiscussion',copy+'另附我自定的排版。'),copy+'另附我自定的排版。');
  const manualBooks='B2|作者自建科目|2-19';
  assert.equal(stripLegacyTaskFormat('worldbookCatalog',manualBooks),manualBooks);
});
