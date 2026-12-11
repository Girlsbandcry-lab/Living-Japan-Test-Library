import assert from 'node:assert/strict';
import test from 'node:test';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('作者底图能从 SVG、PNG 或 WebP 打开并随工程携带相同像素',systemBrowser,async t=>{
  const imports="import {convertAndUploadSubmapWebp} from '/src/workbench-zip.js';";
  const results=await runLayoutCheck(t,['desktop'],imports,async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=12;canvas.height=8;
    const ctx=canvas.getContext('2d');ctx.fillStyle='navy';ctx.fillRect(0,0,12,8);
    const image=(type)=>new Promise(resolve=>canvas.toBlob(resolve,type));
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="12" height="8"><rect width="12" height="8" fill="navy"/></svg>';
    const files=[new Blob([svg],{type:'image/svg+xml'}),await image('image/png'),await image('image/webp')];
    for(const file of files){
      const output=await convertAndUploadSubmapWebp(file,{authorId:'writer',workId:'room'});
      const bitmap=await createImageBitmap(new Blob([output.bytes],{type:'image/webp'}));
      if(bitmap.width!==12 || bitmap.height!==8 || !output.dataUrl.startsWith('data:image/webp;base64,'))
        throw Error('子图在转换后丢失尺寸或像素：'+file.type);
      ctx.drawImage(bitmap,0,0);bitmap.close();
      const [r,,b,a]=ctx.getImageData(5,5,1,1).data;
      if(r>20||b<90||a!==255)throw Error('子图像素未保留');
    }
  },{},{waitForFrames:true});
  assert.deepEqual(results,['ok']);
});

test('框选两枚图钉一键交给参谋，批准后原位写回各自基底和切片，第三枚保持原稿',systemBrowser,async t=>{
  const results=await runLayoutCheck(t,['desktop'],'',async()=>{
    const frame=document.createElement('iframe');document.body.append(frame);
    const open=await new Promise((resolve,reject)=>{
      frame.contentWindow.ready=resolve;frame.contentWindow.fail=reject;
      const script=frame.contentDocument.createElement('script');
      script.textContent="import('/ui/workbench.js').then(m=>window.ready(m.openAuthorWorkbench),window.fail)";
      frame.contentDocument.body.append(script);
    });
    const sent=[];
    const bridge={board:{id:'japan'},baseUrl:location.href,context:{},fetcher:async()=>Response.json({}),
      store:{read:()=>({livingJapanSettings:{subApiPresets:[{id:'demo',name:'匿名参谋'}],subApiBindings:{authorWorkbench:'custom:demo'}}})},
      copilotSendRequest:async req=>{
        sent.push(req.messages);
        const blocks=[];
        for(const row of api.state.checklist.filter(r=>r.targetRef)){
          blocks.push('=== ITEM: PLACE ===\nTASK_ID: '+row.id+'\nNAME: '+row.name+'\n=== BODY ===\n基底'+row.name+'\n=== END ===',
            '=== ITEM: SLICE ===\nTASK_ID: '+row.id+'\nNAME: 雨后\nCOND: 雨天\n=== BODY ===\n切片'+row.name+'\n=== END ===');
        }
        return {content:blocks.join('\n')};
      }};
    const api=await open({bridge});
    try{
      const draft=api.state.projects.get(api.state.activeKey).draft;
      const rows=['上层','甲室','乙室','丙室'].map((name,i)=>({id:'@work:tester/room/P000'+i,name,
        parentId:null,hasSubMap:i===0,body:'原稿',subMapPos:{u:.2*i,v:.2*i}}));
      rows.slice(1).forEach(p=>p.parentId=rows[0].id);
      draft.places=structuredClone(rows);
      api.state.checklist.push({id:'unrelated',kind:'PLACE',name:'另外的清单目标',brief:'',done:false});
      api.state.selectedContainerId=rows[0].id;api.state.selectedNodeId=rows[1].id;api.state.canvasTool='select';
      api.state.boxSelection={container:rows[0].id,focus:rows[1].id,ids:[rows[1].id,rows[2].id]};
      api.shell.querySelector('[data-wb-tab=map]').click();
      const button=api.shell.querySelector('[data-map-act=write-selection]');
      if(button.disabled||!button.textContent.includes('2'))throw Error('两枚图钉尚未就绪');
      button.click();
      for(let i=0;i<200&&!api.state.stagingItems.length;i++)await new Promise(resolve=>setTimeout(resolve,10));
      if(sent.length!==1||api.state.checklist[0].done||sent[0].some(m=>m.content.includes('TASK_ID: unrelated'))||
        api.state.stagingItems.length!==4)throw Error('定向请求或四张待审卡有误');
      api.shell.querySelector('[data-ai-act=commit-staging]').click();
      if(draft.places.length!==4||draft.places.some((p,i)=>p.id!==rows[i].id||p.parentId!==rows[i].parentId
        ||p.subMapPos.u!==rows[i].subMapPos.u||p.subMapPos.v!==rows[i].subMapPos.v))throw Error('归属或图钉被改变');
      if(draft.places[3].body!=='原稿'||draft.places.slice(1,3).some(p=>p.body!=='基底'+p.name||p.exclusiveEntries?.[0]?.body!=='切片'+p.name))
        throw Error('批准后正文与切片未归至原点');
    }finally{api.destroy();frame.remove();}
  },{},{waitForFrames:true});
  assert.deepEqual(results,['ok']);
});
