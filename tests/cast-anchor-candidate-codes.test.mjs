import assert from 'node:assert/strict';
import test from 'node:test';
import {parseProposedCandidatesResponse,prepareCandidateBatch,proposeCharacterAnchorCandidates} from '../src/cast-anchor-candidates.js';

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

test('一人补跑漏写姓名时仅接收一份有真实目录编号的四槽，不替错名或多人代填',async()=>{
  const nodeByCode=directory([['S01','花街'],['P001','旧书屋'],['P004','花街学院'],['P003','花街店'],['P007','海湾'],['P017','河堤']]);
  const selectedAreas=[{areaKey:'near',label:'花街'}];
  const slots=['住处候选1: S01','学校候选1: 无','工作候选1: P001','常去候选1: P001'].join('\n');
  const run=(output,names=['林希'])=>proposeCharacterAnchorCandidates({
    targetCharacters:names.map(name=>({name})),selectedAreas,
    prepareBatch:async()=>({batchAreas:selectedAreas,drilldown:{nodeByCode,stats:{}},messages:[{role:'user',content:'本批目录'}]}),
    customSender:async()=>output,
  });
  for(const raw of [slots,'=== CANDIDATES ===\n'+slots+'\n=== END ===']) {
    const result=await run(raw);
    assert.deepEqual(result.missingCharacterNames,[]);
    assert.equal(result.candidateSets[0].name,'林希');
    assert.equal(result.candidateSets[0].workCandidates[0].code,'P001');
  }
  const liveLayout=['林希','住处候选1: S01','学校候选1: P004','工作候选1: P003','常去候选1: P003',
    '常去候选2: P007','常去候选3: P017','备注：沿街步行。'].join('\n');
  const [person]=(await run(liveLayout)).candidateSets;
  assert.equal(person.name,'林希');
  assert.deepEqual([person.homeCandidates[0].code,person.schoolCandidates[0].code,person.workCandidates[0].code],['S01','P004','P003']);
  assert.deepEqual(person.hangoutCandidates.map(item=>item.code),['P003','P007','P017']);
  await assert.rejects(run(liveLayout.replace('林希','另一人')),/未返回有效/u);
  await assert.rejects(run(slots,['甲','乙']),/未返回有效/u);
  for(const raw of ['角色全名: 另一人\n'+slots,'另一人\n'+slots,'角色: 另一人\n'+slots,
    slots+'\n=== END ===\n'+slots,slots+'\n'+slots,slots.replaceAll('S01','S90').replaceAll('P001','P090'),
    slots.split('\n')[0]]) {
    await assert.rejects(run(raw),/未返回有效/u);
  }
});

test('短协议按人物和用途还原四槽，商住点位楼上不提升为街区，目录外短号不产生候选',async()=>{
  const selectedAreas=[{areaKey:'port',label:'海港'}];
  const nodes=directory([['S01','旧街'],['P001','唱片屋'],['P003','海港综合学园'],['P004','河岸']]);
  const shop=nodes.get('P001');
  shop.entity={id:'shop',name:'唱片屋',kind:'poi',materialTypeId:'in.store'};
  shop.parentSubzone=nodes.get('S01').entity;
  nodes.get('P003').entity.materialTypeId='in.education.school';
  const lines=['<thinking>','[CAST_PLACE_CANDIDATES]','角色：阿海','住处候选1: S01',
    '[/CAST_PLACE_CANDIDATES]','</thinking>','[CAST_PLACE_CANDIDATES]','角色：阿海',
    '住处候选1: [P001] | 住在自家唱片屋楼上','住处候选2: S01 | 与同学合租',
    '学校或工作候选1: P001 | 放学后打工的唱片行店员','学校或工作候选2: P003 | 就读高二部',
    '常去据点候选1: P004 | 傍晚沿河散步','常去据点候选2: A01 | 大区不能作门店',
    '常去据点候选3: P999 | 目录外','角色: 寻子','学校或工作候选1: P003 | 在学园任教',
    '[/CAST_PLACE_CANDIDATES]','角色：阿海','住处候选1: S01'].join('\n');
  const result=await proposeCharacterAnchorCandidates({targetCharacters:[{name:'阿海'},{name:'寻子'}],selectedAreas,
    prepareBatch:async()=>({batchAreas:selectedAreas,drilldown:{nodeByCode:nodes,stats:{}},messages:[{role:'user',content:'本批目录'}]}),
    customSender:async()=>lines});
  assert.equal(result.truncated,false);
  const [student,teacher]=result.candidateSets;
  assert.deepEqual(student.homeCandidates.map(item=>item.path),['海城·唱片屋','海城·旧街']);
  assert.equal(student.schoolCandidates[0].note,'就读高二部');
  assert.equal(student.workCandidates[0].code,'P001');
  assert.deepEqual(student.hangoutCandidates.map(item=>item.code),['P004']);
  assert.equal(teacher.workCandidates[0].code,'P003');
  assert.deepEqual(teacher.schoolCandidates,[]);
  assert.deepEqual(await parseProposedCandidatesResponse('[CAST_PLACE_CANDIDATES]\n角色：阿海\n学校或工作候选1: S01\n住处候选1: P999\n[/CAST_PLACE_CANDIDATES]',nodes),[]);
});

test('二跳只送确认后的共同理由和活动片区；玩家清空理由后不会从旧推荐恢复',async()=>{
  const options={selectedAreas:[{code:'A01',areaKey:'port',label:'海港',entity:{id:'port',name:'海港',livingAreaRole:'large'},kind:'flat_bucket',directLeaves:[]},
    {code:'A02',areaKey:'town',label:'山城',entity:{id:'town',name:'山城',livingAreaRole:'large'},kind:'flat_bucket',directLeaves:[]}],catalog:{browsePage:async()=>({items:[]})}};
  const person={name:'阿海',sharedAreaKeys:['port'],profile:'夜班人',areaReason:'能走路上下班',
    recommendations:[{areaKey:'port',reason:'过期理由'}]};
  const first=await prepareCandidateBatch({...options,targetCharacters:[person]});
  assert.deepEqual(first.batchAreas.map(x=>x.areaKey),['port']);
  const packet = first.messages.map(x=>x.content).join('\n');
  assert.equal(packet.split('能走路上下班').length,2);
  assert.ok(packet.includes('活动片区：海港'));
  assert.doesNotMatch(packet,/过期理由|工作／兼职片区：无/);
  const empty=await prepareCandidateBatch({...options,targetCharacters:[{...person,areaReason:''}]});
  assert.doesNotMatch(empty.messages.map(x=>x.content).join('\n'),/过期理由|能走路上下班/);
  const minimal=await prepareCandidateBatch({...options,targetCharacters:[person],
    settings:{taskSystemPrompts:{castPlaces:'只按目录挑选。\n{{片区与场所地理树}}'}}});
  const reduced=minimal.messages.map(x=>x.content).join('\n');
  assert.ok(reduced.includes('阿海'));
  assert.doesNotMatch(reduced,/夜班人|<character_profiles>/);
});
