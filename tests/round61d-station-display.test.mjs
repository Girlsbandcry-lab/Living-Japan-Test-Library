import assert from 'node:assert/strict';
import test from 'node:test';
import {createStationPresenter} from '../src/station-presentation.js';
import {completePlaceNames} from '../src/place-surface-names.js';
import {matchesSearchFields} from '../src/search-text.js';
import {normalizeSubApiConfig,SUB_API_FORMATS} from '../src/sub-api-config.js';

test('翻译后的旧车站保留备查原名，搜索和聊天均不接收它的派生词',()=>{
  const present=createStationPresenter();
  for (const suffix of ['', '駅']) {
    const archive='白樺の隠し里'+suffix;
    const row=present({id:'old',kind:'station',name:'青林站',originalName:archive,fullNames:['青林中央站']});
    assert.equal(row.name,'青林站');
    assert.equal(row.originalName,archive);
    const terms=completePlaceNames(row);
    for(const q of [archive,'白樺の隠し里駅','白樺の隠し里站']) {
      assert.equal(matchesSearchFields([row.name,...terms,...row.searchAliases],q),false);
      assert.ok(!terms.some(name=>q.includes(name)));
    }
    assert.ok(terms.includes('青林站') && terms.includes('青林中央站'));
  }
});

test('Google 原生协议的新旧预设名统一显示和发送',()=>{
  for (const id of ['gemini','gemini_interactions','gemini_generate_content']) {
    const {format}=normalizeSubApiConfig({format:id});
    assert.equal(SUB_API_FORMATS[format],'兼容 Gemini（generateContent）');
  }
});
