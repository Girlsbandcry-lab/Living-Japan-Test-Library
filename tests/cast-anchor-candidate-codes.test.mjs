import assert from 'node:assert/strict';
import test from 'node:test';
import {parseProposedCandidatesResponse,proposeCharacterAnchorCandidates} from '../src/cast-anchor-candidates.js';

function directory(entries) {
  return new Map(entries.map(([code,name])=>[code,{code,entity:{id:code,name,livingAreaRole:'small'},standardPath:'海城·'+name}]));
}
const response=lines=>['=== CANDIDATES ===','角色全名: 阿海',...lines,'=== END ==='].join('\n');

test('方括号和裸编号兼容补零，旧 B 按实际目录映射，在混合大区和小带中不串行', async () => {
  const nodes=directory([['A09','港区'],['S01','花街'],['P005','银杏书屋'],['P008','水产市场']]);
  const legacyAreaCodes=new Map([['B01','A09'],['B02','S01']]);
  const raw=response(['住处候选1: [b1] | 近海合租','学校候选1: S1','工作候选1: [p5] | 故事称呼=学院书店',
    '常去候选1: B002','常去候选2: [A9]','常去候选3: P8','常去候选4: P99','常去候选5: B09']);
  const [person]=await parseProposedCandidatesResponse(raw,nodes,{legacyAreaCodes});
  assert.equal(person.homeCandidates[0].code,'A09');
  assert.equal(person.schoolCandidates[0].code,'S01');
  assert.equal(person.workCandidates[0].storyName,'学院书店');
  assert.equal(person.workCandidates[0].code,'P005');
  assert.deepEqual(person.hangoutCandidates.map(p=>p.code),['S01','A09','P008']);

  const legacyReply=response(['住处候选1: B01']);
  const [compat]=await parseProposedCandidatesResponse(legacyReply,nodes);
  assert.equal(compat.homeCandidates[0].code,'S01');
  const [unlisted]=await parseProposedCandidatesResponse(legacyReply,nodes,{legacyAreaCodes:new Map()});
  assert.deepEqual(unlisted.homeCandidates,[]);
  const older=directory([['B01','旧城'],['S01','新区']]);
  const [original]=await parseProposedCandidatesResponse(legacyReply,older,{legacyAreaCodes});
  assert.equal(original.homeCandidates[0].code,'B01');
});

test('实际发送后的候选回填采用本批目录记下的旧编号映射',async()=>{
  const nodeByCode=directory([['A23','新区'],['S01','堤岸']]);
  const areas=[{areaKey:'dock',label:'港区'}];
  const drilldown={nodeByCode,legacyAreaCodes:new Map([['B01','A23']]),stats:{}};
  const result=await proposeCharacterAnchorCandidates({targetCharacters:[{name:'阿海'}],selectedAreas:areas,
    prepareBatch:async()=>({batchAreas:areas,drilldown,messages:[{role:'user',content:'本批目录'}]}),
    customSender:async()=>response(['住处候选1: B01','常去候选1: [S1]'])});
  assert.equal(result.candidateSets[0].homeCandidates[0].code,'A23');
  assert.equal(result.candidateSets[0].hangoutCandidates[0].code,'S01');
});
