import test from 'node:test';
import assert from 'node:assert/strict';
import {sendSubApiRequest,fetchSubApiModels} from '../src/sub-api-client.js';
import {publicDiagnosticValue} from '../src/sub-api-text.js';
import {diagnosticJson} from '../ui/diagnostics.js';
import {portableSubApiSettings,publicSubApiUrl} from '../src/sub-api-options-backup.js';
import {buildWorkZipBundle,readWorkZipBundle,extractZipEntries,createZipBytes} from '../src/workbench-zip.js';

const primary='fixture-opaque-pass-8457', proxy='fixture-header-pass-4618', nested='fixture-nested-pass-8776';
const vendor='sk-fixture-ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const message='只读凭证回显测试';
const config={mode:'custom_direct',format:'openai_chat',viaTavern:false,model:'fixture',stream:false,
  url:'https://fixture-user:fixture-uri-password@unit.invalid/v1?p='+primary+'&mode=test&%74oken='+nested,
  extraHeaders:JSON.stringify({'X-Account-Token':'Bearer '+proxy}),extraBody:JSON.stringify({vendor:{api_key:nested}})};
function clean(value,more=[]) {
  const out=typeof value==='string'?value:JSON.stringify(value);
  for(const marker of [primary,proxy,nested,vendor,'fixture-uri-password',...more]) assert.equal(out.includes(marker),false);
}

test('副接口仅向选定端点发凭证，流式状态、成功结果及异常均不保留凭证副本',async()=>{
  const options={config,apiKey:primary,messages:[{role:'user',content:message}],requireEndMarker:false};
  const echo=[primary,proxy,nested,vendor].join(' / '), seen=[];
  const result=await sendSubApiRequest({...options,onProgress:row=>seen.push(row),customSender:async request=>{
    assert.equal(request.apiKey,primary);
    request.onProgress(echo,echo);
    return {choices:[{message:{content:'成功 '+echo,reasoning_content:echo},finish_reason:'stop'}]};
  }});
  clean(result); clean(seen); assert.match(result.text,/成功/);
  await assert.rejects(sendSubApiRequest({...options,customSender:async ()=>{
    throw Object.assign(new Error('测试错误 '+echo),{status:418,headers:{authorization:primary},response:{echo},rawText:echo,cause:new Error(echo)});
  }}),err=>{assert.equal(err.status,418); assert.equal(err.cause,undefined); assert.equal(err.response,undefined);
    clean(String(err));clean(err);return true;});
});

test('模型清单、公开端点、备份与诊断 JSON 对已知密钥、供应商令牌及鉴权字段回显脱敏',async()=>{
  const url=publicSubApiUrl(config.url,primary);clean(url);assert.deepEqual([...new URL(url).searchParams],[['mode','test']]);
  const response=await fetchSubApiModels({config:{...config,url:'https://unit.invalid/v1?token='+nested},apiKey:primary,fetcher:async()=>{
    return new Response(JSON.stringify({data:[{id:primary},{id:nested},{id:'model-public'}]}));
  }});
  clean(response);assert.ok(response.models.includes('model-public'));
  const record={key:'mainLocation',headers:{'X-Account-Token':'Bearer '+proxy},nested:{apiKey:nested},detail:'回显 '+proxy+' '+nested,
    session:{token:'fixture-bare-bearer',label:'server echoed fixture-bare-bearer'},progress:{token:3},
    url:'https://fixture-user:fixture-uri-password@unit.invalid/v1?%74oken='+nested,answer:vendor};
  clean(diagnosticJson(record),['fixture-bare-bearer']);assert.equal(publicDiagnosticValue(record).key,'mainLocation');
  assert.equal(publicDiagnosticValue(record).progress.token,3);
  const share=portableSubApiSettings({livingJapanSettings:{subApiPresets:[{...config,name:'副接口 '+primary,id:'sample',apiKey:primary}],
    lastTask:{apiKey:proxy,detail:'回显 '+proxy}},extensionUi:{story:'普通角色文本'}});
  clean(share);assert.equal(share.extensionUi.story,'普通角色文本');
});

test('分享作品打包和读入含旧私有附加字段时，保留地点资料并隔离凭证',async()=>{
  const work={authorId:'proof',workId:'sample',version:1,title:'测试作品',mapId:'japan',packKind:'board-addon',apiKey:primary,
    places:[{id:'03K9A',summary:'站台与站房',body:'正文 '+primary+' '+vendor}]};
  const zip=await buildWorkZipBundle(work);const entries=await extractZipEntries(zip.zipBytes);
  for(const [name,bytes] of entries) if(name.endsWith('.json')) clean(new TextDecoder().decode(bytes));
  const old=JSON.parse(new TextDecoder().decode(entries.get('places.json')));
  old.legacy={apiKey:nested,note:'回显 '+nested};
  const imported=await readWorkZipBundle(await createZipBytes([{name:'places.json',data:JSON.stringify(old)}]));
  clean(imported);assert.equal(imported.placesFile.places[0].summary,'站台与站房');
});

