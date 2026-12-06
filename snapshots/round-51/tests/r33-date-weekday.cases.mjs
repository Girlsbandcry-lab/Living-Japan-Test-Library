import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {dateCandidates, latestExplicitYear} from '../src/story-calendar-tokens.js';
import {storyDatesIn} from '../src/story-time-nodes.js';

const engine=createBaselineEngine(JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8')));
const parts=(text,field=false)=>{const date=engine.parseDateState(text,field);return date && [date.year,date.month,date.day];};

test('年月日共用同一批原文位置，倒装年、英文月份及数字排列均命中',()=>{
  for(const text of ['1999年04月04日','一九九九年四月四日','04月04日1999年','4月4日，1999年','4月4日 1999年',
    '04月04日（日）1999年','1999-04-04','1999/04/04','1999.04.04','04/04/1999','04-04-1999','04.04.1999',
    '04/04/99','04-04-99','99/04/04','99-04-04','Apr 4, 1999','April 4, 1999','4 April 1999']) {
    assert.deepEqual(parts(text),[1999,4,4],text);
    assert.deepEqual(storyDatesIn(text)[0].slice(1,4),['1999','4','4'],text);
    assert.equal(latestExplicitYear(text),1999,text);
    assert.equal(dateCandidates(text).length,1,text);
  }
  for(const [text,desired] of [
    ['2017年4月3号',[2017,4,3]],['25/12/1999',[1999,12,25]],['04/03/49',[2049,4,3]],['50/12/25',[1950,12,25]],
    ['04/03/00',[2000,4,3]],['32/04/03',[2032,4,3]],['Apr 4',[null,4,4]],['１月１５日',[null,1,15]],
  ]) assert.deepEqual(parts(text),desired,text);
  for(const [i,name] of ['January','February','March','April','May','June','July','August','September','October','November','December'].entries()) {
    assert.deepEqual(parts(name+' 4'),[null,i+1,4]);
    assert.deepEqual(parts(name.slice(0,3)+' 4, 1999'),[1999,i+1,4]);
  }
  const mixed='在４月４日（日）１９９９年休息，4/5(月)继续。';
  assert.deepEqual(dateCandidates(mixed).map(d=>mixed.slice(d.index,d.end)),['４月４日（日）１９９９年','4/5']);
  assert.equal(parts('02/29/2023'),null);
});

test('无年数字月日限结构化字段或相邻星期／时刻，读回旧年份不会误认版本比分',()=>{
  for(const text of ['Time: 04/03','Time:04/03','時間：04/03','Time: 04/03 (月) 16:15','4/3 土 16:15','4/3・土','4/3 Monday','4/3(月)','04-03 周一','4.3 16:15','周一 4/3','16:15 04-03']) {
    assert.deepEqual(parts(text),[null,4,3],text);
  }
  assert.deepEqual(parts('04/03',true),[null,4,3]);
  assert.deepEqual(parts('Time:2017-04-03'),[2017,4,3]);
  for(const text of ['1/2','24/7','1-2丁目','比分 3-2','比例 1/2','12:30:00','v1.2.3','v11.12.25','1.2.3.4','3.14','3.14159','版本号 2026.12.04','Version: 02/02/20','版本 1.2 16:15',
    '比分3-2 16:15','16:15 1-2丁目','比例1/2，16:15','小数 3.14 16:15','気温3.14 16:15',
    'Weather: 04/03','Date: 04/03 | Location: 05/06']) {
    assert.deepEqual(parts(text),text.startsWith('Date:')?[null,4,3]:null,text);
  }
  const {date}=engine.resolveTimeState([{source:'current_user',text:'Time: 04/03'},{source:'assistant_history',text:'上一回是1999年。'}]);
  assert.deepEqual([date?.year,date?.month,date?.day],[1999,4,3]);
});

test('星期扫描与故事节点共用日式曜日、括号及日期后裸字，泛周末不伪装成周六',()=>{
  const days='日月火水木金土';
  for(const [n,day] of [...days].entries()) {
    for(const text of [day+'曜日',day+'曜','（'+day+'）','('+day+')','【'+day+'】','('+day+'・祝)','（'+day+'/祝）',
      '2017-04-08 ｜ '+day+' 16:15','4月8日・'+day]) {
      assert.equal(engine.parseWeekdayState(text)?.exact,n,text);
      assert.equal(storyDatesIn(text).length,1,text);
      assert.equal(storyDatesIn(text)[0].weekday,n,text);
    }
  }
  for(const text of ['土日','土日祝','周末','週末','双休日']) assert.deepEqual(engine.parseWeekdayState(text)?.weekdays,[6,0],text);
  for(const text of ['土地','水着','火事','月見','金魚','4月8日 土地','4月8日 月見','2017-04-08日 16:15','不是周一']) assert.equal(engine.parseWeekdayState(text),null,text);
  for(const text of ['土曜日逛市场，日曜去公园','4月3日 (月・祝) 16:15 出发，4月4日（火）上午抵达']) {
    const timeline=engine.plannedStoryTime([{source:'current_user',text}]);
    assert.deepEqual(timeline?.nodes.map(node=>node.state.weekday.exact),text.startsWith('土')?[6,0]:[1,2]);
  }
});

test('多日故事计划仅同日补上一楼的天气，跨日可写自己的天气与时刻',()=>{
  const history={source:'assistant_history',text:'2023年4月3日 14:00 下着大雨。'};
  const plan=text=>engine.plannedStoryTime([{source:'current_user',text},history]).nodes;
  const future=plan('4月4日8:00去公园，4月5日9:00坐船');
  assert.deepEqual(future.map(n=>[n.state.date.day,n.state.clockEndpoint.minutes,n.state.weather]),[[4,480,null],[5,540,null]]);
  const mixed=plan('4月3日17:00逛街，4月4日20:00坐船，4月5日08:00大雪，4月6日09:00参观，4月7日10:00去公园');
  assert.equal(mixed.length,4);
  assert.deepEqual(mixed.map(n=>[n.state.date.day,n.state.weather?.type]),[[3,'heavy_rain'],[4,undefined],[5,'heavy_snow'],[6,undefined]]);
  const weekdays=plan('月曜日上午出门，火曜午后采购');
  assert.deepEqual(weekdays.map(n=>n.state.weather?.type),['heavy_rain',undefined]);
});
