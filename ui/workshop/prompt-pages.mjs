import {modes,voices,bird,activeEnvelope,defaultMode,preference,savePreference,presetHost,presetRows,livePreset,addonRow,nativeSlots,materialMacros,taskMacros} from './envelope.mjs';
import {builtinNames,builtinPreset} from './builtin-presets.mjs';
import {canApplyRole,applyRole} from './role-preset.mjs';
import {studioRows} from './preset-layers.mjs';
import {icon} from './map.mjs';
import {esc,messageList} from './delivery.mjs';
import {postName} from './native-request.mjs';

import {termWriters} from './term-work.mjs';
const groupNames={lead:'问卷与统筹',write:'地点写手',...termWriters},sections={preset:'预设拼装',voice:'说话人格'};
const rowRole={user:'用户',system:'系统',assistant:'助手'};
const voiceHint={plain:'沿用当前预设的语气',neutral:'直接回答，不用角色口癖',bird:'来自人类黄金理想时代的小山雀',custom:'自己写一份说话方式'};
const isTask=row=>row.kind==='rules'||row.kind==='input';
const slotContents={
  lead:{worldInfoBefore:'参考资料',charDescription:'统筹职责和规则',charPersonality:'说话人格',scenario:'工程',worldInfoAfter:'拍板和目录'},
  writer:{worldInfoBefore:'世界与历法、随单资料',charDescription:'写手职责和规则',worldInfoAfter:'已拍板、工作要求'}
};
const rowKey=row=>row.kind+':'+(row.id||'');
function markPrefill(shown,original){
  if(!shown?.length)return shown;
  let i=shown.length;
  while(i>0&&shown[i-1].role==='assistant'){
    const source=shown.length===original?.length?original[i-1]:i===shown.length?original?.at(-1):null;
    if(!shown[i-1].studioPrefill&&!source?.studioPrefill)break;
    i--;
  }
  return shown.map((m,n)=>n<i||m.label?.endsWith('预填')?m:{...m,label:[m.label,'预填'].filter(Boolean).join(' · ')});
}
function trialRows(box){
  const count=new Map();
  return [...box.querySelectorAll('.dl-message')].map(el=>{
    const name=el.querySelector('.dl-name').textContent.replace(/^\d+\s+/,'');
    const i=count.get(name)||0;
    count.set(name,i+1);
    return [(el.closest('.dl-processed')?'after:':'before:')+name+'\n'+i,el];
  });
}
const toggle=(action,label,pressed,attr='')=>'<button type="button" data-piece="'+action+'" aria-pressed="'+pressed+'" '+attr+'>'+esc(label)+'</button>';
const bare=(action,label,disabled=false)=>'<button type="button" class="bare" data-piece="'+action+'"'+(disabled?' disabled':'')+'>'+label+'</button>';

export function promptPages({root,preview,preparePreview,changed,signal}){
  const states=new Map(),pane=root.querySelector('#promptExtras');
  const $=sel=>pane.querySelector(sel);
  let task,section,active,view,rows,shown,chosen,library,trialId=0;
  const rowName=row=>row.kind==='slot'?nativeSlots[row.id]:view?.native&&row.kind==='rules'?'默认资料位置':row.name;
  const slotText=row=>slotContents[task==='lead'?'lead':'writer'][row.id];
  const usable=row=>row.triggered!==false&&(row.kind==='text'||row.kind==='slot'&&!!slotText(row));
  const movable=row=>isTask(row)||usable(row);
  const copyKey=p=>p?.builtin?'builtin':'file:'+(p?.name||'');
  const editing=()=>!active.personal&&['builtin','picked'].includes(active.value.mode);
  const viewKey=()=>active.personal?'personal':active.value.mode==='picked'||active.value.mode==='live'?active.value.mode+':'+copyKey(view):active.value.mode;
  const selected=()=>active.value.mode==='builtin'?active.value.builtin:active.value.picked;
  const query=()=>active.filters.get(viewKey())?.trim().toLocaleLowerCase()||'';
  function visible(){
    const q=query();
    return rows.map((r,i)=>i).filter(i=>{
      const r=rows[i];
      if(!active.all&&(['empty','external'].includes(r.kind)||r.kind==='slot'&&!slotText(r)))return false;
      return !q||[rowName(r),r.name,r.content,r.kind==='slot'?slotText(r):''].some(v=>v?.toLocaleLowerCase().includes(q));
    });
  }
  const data=(role,kind)=>{
    const key=role+'-'+kind;
    if(!states.has(key)){
      const value=preference(role,kind);
      states.set(key,{key,role,kind,value,saved:JSON.stringify(value),index:-1,all:false,preview:false,
        positions:new Map(),trials:new Map(),layerPositions:new Map(),copies:new Map((value.savedCopies||[]).map(p=>[p.name,p])),filters:new Map(),beforeApply:new Map()});
    }
    return states.get(key);
  };
  const dirty=s=>s.saved!==JSON.stringify(s.value);
  const pending=()=>[...states.values()].filter(dirty);
  const label=s=>groupNames[s.role]+'的'+sections[s.kind];
  function summary(role){
    if(role==='sort')return '只发送标题目录';
    if(section==='preset')return role==='lead'?voices[data(role,'voice').value.voice]:'';
    const v=data(role,'preset').value;
    return [modes[v.mode],v.mode==='builtin'?v.builtin?.name:v.mode==='picked'&&v.picked?.name,role==='lead'&&voices[data(role,'voice').value.voice]].filter(Boolean).join(' · ');
  }
  function report(message='',warn=false){
    const v=active.value;
    const error=section==='voice'&&['bird','custom'].includes(v.voice)&&!v[v.voice].trim()?'请填写说话方式，或选跟随预设。':
      section==='preset'&&v.mode!=='none'&&!view?'还没有可用的预设。':'';
    const edited=dirty(active),birdEdit=section==='voice'&&v.voice==='bird'&&v.bird!==bird;
    const presetReset=section==='preset'&&!edited&&v.mode!==defaultMode(task);
    const status=message||error||(edited?label(active)+'未保存':label(active));
    changed({dirty:edited,canSave:!error,canReset:edited||birdEdit||presetReset,
      save:section==='voice'?'保存说话人格':'保存'+groupNames[task]+'预设',
      reset:birdEdit?'还原小山雀原文':presetReset?'恢复默认预设用法':'撤销本项修改',
      message:'本机各工程共用 · '+status,warn:warn||!!error||edited});
  }
  function readTrial(box){
    if(!box?.querySelector('.dl-message'))return;
    return {top:box.scrollTop,after:box.querySelector('.dl-after')?.checked,open:new Map(trialRows(box).map(([key,el])=>[key,el.open]))};
  }
  function restoreTrial(box,state){
    if(!state)return;
    const after=box.querySelector('.dl-after');
    if(after&&state.after)after.checked=true;
    for(const [key,el] of trialRows(box)){
      const open=state.open.get(key);
      if(open!=null)el.open=open;
    }
    box.scrollTop=state.top;
  }
  function savePosition(){
    if(section!=='preset'||!$('#pieceRows'))return;
    const box=$('#pieceDetails');
    const trial=readTrial(box);
    if(trial)active.trials.set(viewKey(),trial);
    active.positions.set(viewKey(),{name:view.name,top:$('#pieceRows').scrollTop,right:box.scrollTop,
      row:rowKey(rows[chosen]),preview:active.preview});
  }
  function show(role,kind){
    trialId++;
    savePosition();
    task=role;section=kind;
    pane.hidden=kind==='rules';
    if(pane.hidden)return;
    active=data(task,kind);library=null;
    render();
  }
  function render(message='',warn=false){
    trialId++;
    if(section==='voice')renderVoice();
    else renderPreset();
    report(message,warn);
  }
  function refreshLive(){
    if(section!=='preset'||active.value.mode!=='live'||pane.hidden)return;
    savePosition();
    render();
  }
  if(signal)window.addEventListener('focus',refreshLive,{signal});
  function renderVoice(){
    const {value:v}=active,key=v.voice,plain=key==='plain'||key==='neutral';
    pane.innerHTML='<div class="voicePanel"><div class="voiceList" role="group" aria-label="选择统筹说话人格">'+
      Object.entries(voices).map(([id,name])=>'<button type="button" data-voice="'+id+'" aria-pressed="'+(key===id)+'"><span>'+name+
        '</span><small>'+voiceHint[id]+'</small></button>').join('')+
      '</div><div class="voiceField"><div class="promptLabel"><label for="talkText">'+voices[key]+
      '</label><small>'+(plain?'固定选项':key==='bird'&&v.bird===bird?'旧版原文 · 可以修改':'可编辑')+'</small></div>'+
      (plain?'<div class="voicePlain">'+(key==='neutral'?'统筹直接回答，不用自称、口癖或拟声词。':'沿用当前预设的语气。不用预设时按任务回答。')+'</div>':
        '<textarea id="talkText" spellcheck="false" placeholder="比如怎样称呼你、怎样指出问题，或写两句例子。">'+esc(v[key])+'</textarea>')+
      '<small>只影响统筹给你的答复。总结、工作单和写手正文保持原来的写法。</small></div></div>';
    $('#talkText')?.addEventListener('input',e=>{
      v[key]=e.target.value;
      $('.voiceField .promptLabel small').textContent=key==='bird'&&v.bird===bird?'旧版原文 · 可以修改':'可编辑';
      report();
    });
  }
  function getLibrary(){
    if(!presetHost())throw Error('请刷新酒馆，再打开制作台。');
    return library??=presetHost().list();
  }
  function selectCopy(found){
    const v=active.value;
    if(found.builtin)v.builtin=found;
    else{
      if(v.picked&&v.picked.name!==found.name)active.copies.set(v.picked.name,v.picked);
      v.picked=found;
      active.copies.delete(found.name);
      if(active.copies.size)v.savedCopies=[...active.copies.values()];
      else delete v.savedCopies;
    }
    active.index=-1;
  }
  function readSaved(key,reload=false,replace=false){
    const built=key==='builtin';
    let found;
    if(built)found=builtinPreset(task);
    else{
      let name=key?.slice(5);
      if(!name){
        const {current,names}=getLibrary();
        name=names.includes(current)?current:names[0];
      }
      if(!name)throw Error('酒馆还没有聊天补全预设。');
      found=(!reload&&active.copies.get(name))||presetRows(presetHost().saved(name));
    }
    if(reload&&!replace&&view&&JSON.stringify(view)!==JSON.stringify(found)){
      confirmReplace('replaceSaved',(built?'重读内置原稿':'重读酒馆存档')+'会替换本岗内容、顺序和开关。');
      return false;
    }
    selectCopy(found);
    if(reload){
      active.beforeApply.delete(copyKey(found));
      active.positions.delete(viewKey());active.trials.delete(viewKey());
      active.layerPositions.delete(viewKey());
    }
    return true;
  }
  // HD-STUDIO-SNAPSHOT · 完整的当前开关独立于跟随页的岗位勾选。用条目编号接回原位置。
  function copyCurrent(replace=false){
    const source=presetHost().snapshot(),copy=presetRows(source);
    if(copy.name!==view.name){render('酒馆已切换预设，请核对后再复制。',true);return;}
    const prior=active.value.picked?.name===copy.name?active.value.picked:active.copies.get(copy.name);
    if(prior&&!replace&&JSON.stringify(prior)!==JSON.stringify(copy))
      return confirmReplace('replaceCurrent','本岗已有同名副本，替换会放弃这份副本的修改。');
    savePosition();
    const from=viewKey(),to='picked:'+copyKey(copy);
    const pos=active.positions.get(from);
    active.positions.set(to,{...pos,right:0,preview:false});
    active.filters.set(to,active.filters.get(from)||'');
    active.layerPositions.delete(to);active.trials.delete(to);active.beforeApply.delete(copyKey(copy));
    selectCopy({...copy,copiedCount:source.rows.filter(row=>row.enabled).length});
    active.preview=false;active.value.mode='picked';library=null;
    render('已复制酒馆当前开关和顺序，保存后本岗使用副本。');
  }
  function confirmReplace(action,note){
    if($('.replaceCopy'))return;
    const hint=$('.pickNote');
    hint.hidden=true;
    hint.insertAdjacentHTML('afterend','<div class="replaceCopy" role="alert">'+note+
      bare(action,'替换本岗副本')+bare('cancelCopy','取消')+'</div>');
  }
  function fillRole(){
    const key=viewKey(),prior=active.beforeApply.get(copyKey(view));
    if(prior){
      for(const row of view.rows){
        const change=prior.changes.get(row.id);
        if(change&&row.content===change.after)row.content=change.before;
      }
      active.beforeApply.delete(copyKey(view));
      active.filters.set(key,prior.filter);
      active.positions.set(key,prior.position);
      active.preview=prior.position.preview;
      render('已撤销套入，保留你手改的条目。');
      return;
    }
    const {preset,firstId,count}=applyRole(structuredClone(view),task);
    if(!count)return report('没有可套入的条目，已保留本岗修改。');
    savePosition();
    const changes=new Map();
    preset.rows.forEach((row,i)=>{
      const before=view.rows[i].content;
      if(row.content!==before)changes.set(row.id,{before,after:row.content});
    });
    active.beforeApply.set(copyKey(view),{changes,filter:active.filters.get(key)||'',position:active.positions.get(key)});
    selectCopy(preset);
    active.positions.delete(key);active.filters.delete(key);
    active.index=preset.rows.findIndex(row=>row.id===firstId);
    active.preview=false;
    render('已套入 '+count+' 块，保存后生效。');
  }
  function renderPreset(){
    const v=active.value,edit=editing(),follow=v.mode==='live'&&!active.personal;
    let controls='',error='';
    view=null;
    try{
      if(active.personal){
        view={name:'我的分项',rows:studioRows(task,v.layers).filter(r=>active.personal.includes(r.id))};
        controls=bare('personal','返回预设');
      }else if(edit){
        if(v.mode==='picked'&&!v.picked)readSaved();
        view=selected();
        let saved=true;
        if(!view.builtin){
          let names=[];
          try{names=getLibrary().names;}catch(e){error='正在用本岗已存副本。'+e.message;}
          saved=names.includes(view.name);
          const choices=new Set([view.name,...names,...active.copies.keys()]);
          controls='<select id="presetFile" aria-label="选择本岗酒馆预设">'+[...choices].map(n=>{
            const copy=n===view.name?view:active.copies.get(n);
            const tag=copy?(copy.native?'本岗副本':'旧版副本'):'';
            return '<option value="file:'+esc(n)+'"'+(n===view.name?' selected':'')+'>'+esc(n)+(tag?' · '+tag:'')+'</option>';
          }).join('')+'</select>';
        }
        const post=view.native?.settings.custom_prompt_post_processing;
        if(post&&post!=='none')controls+='<select id="pickPost" aria-label="本岗消息整理" title="只改本岗副本。需要保留中途的系统消息时，选不额外整理。">'+
          '<option value="preset">预设 · '+esc(postName(post))+'</option><option value="keep"'+(view.keepRoles?' selected':'')+'>不额外整理</option></select>';
        controls+=bare('reload',icon('reset',15)+(view.builtin?'重读内置原稿':view.copiedCount!=null?'重读存档':'重新读取'),!saved);
      }else if(follow){
        view=livePreset(v.followDisabled);
        controls='<span class="followName" title="'+esc(view.name)+'">'+esc(view.name)+'</span>'+bare('reload',icon('reset',15)+'刷新')+
          bare('copyCurrent',icon('edit',15)+'复制到本岗');
      }else view=presetRows({name:'',rows:[]});
    }catch(e){error=e.message;controls=bare('reload','重新读取');}
    if(!active.personal&&v.layers&&Object.values(v.layers).some(text=>text?.trim()))controls+=bare('personal','我的分项');
    pane.innerHTML='<div class="pickHeader"><div class="pickModes" role="group" aria-label="选择预设用法">'+
      Object.entries(modes).filter(([id])=>id!=='builtin'||builtinNames[task])
        .map(([id,name])=>toggle(id,id==='builtin'?name+' · '+builtinNames[task]:name,v.mode===id)).join('')+'</div>'+controls+'</div>';
    if(!view){
      pane.insertAdjacentHTML('beforeend','<div class="pickProblem" role="alert">'+esc(error)+'</div>');
      return;
    }
    if(edit)$('#presetFile')?.addEventListener('change',e=>{
      savePosition();
      try{readSaved(e.target.value);render('保存后本岗改用这个副本。');}
      catch(err){render(err.message,true);}
    });
    $('#pickPost')?.addEventListener('change',e=>{
      savePosition();
      if(e.target.value==='keep')view.keepRoles=true;
      else delete view.keepRoles;
      render();
      $('#pickPost')?.focus({preventScroll:true});
    });
    rows=edit?view.rows:view.rows.filter(r=>r.enabled||follow&&r.initial&&usable(r));
    shown=visible();
    const prior=active.positions.get(viewKey()),pos=prior?.name===view.name?prior:null;
    const index=pos?rows.findIndex(r=>rowKey(r)===pos.row):active.index;
    chosen=(index<0?shown.find(i=>addonRow(rows[i]))??shown[0]:shown.find(i=>i>=index)??shown.at(-1))??0;
    active.index=chosen;
    const wrap=follow?view.input:null;
    const inputNotes=[wrap?.applied.length?'输入包裹 · '+wrap.applied.join('、'):'',
      wrap?.skipped.length?'未套用 · '+wrap.skipped.join('、'):''].filter(Boolean);
    const inputSummary=inputNotes.join('　');
    const noteInput=inputSummary.length>38?'输入包裹 '+wrap.applied.length+' 项'+(wrap.skipped.length?'，另有 '+wrap.skipped.length+' 项未套用':''):inputSummary;
    const note=active.personal?'以前保存的自定分项。清空后保存就不再发送。':
      edit&&!view.native?'旧版副本沿用原排法。重新读取可使用酒馆槽位和资料宏，会替换本岗副本。':
      edit?(view.builtin?'原稿随制作台更新，保留你的修改。':'本岗单独保存副本。')+'相对位置可拖动，绝对深度 0 在对话末尾。':
      follow?'勾选只影响本岗跟发。复制取酒馆当前全部开关。'+(noteInput?' '+noteInput+'。':''):
        '只发本次资料、自定要求和交回格式。';
    pane.insertAdjacentHTML('beforeend','<div class="pickNote" title="'+esc(inputSummary)+'">'+esc(error||note)+'<span id="macroNote"></span></div>'+
      '<div class="pickColumns'+(active.personal?' personalLayers':'')+'"><div class="pickSide"><div class="pickTools"><span id="pickCount"></span>'+
      (edit||follow?bare('checked','全选文字')+bare('unchecked','取消文字'):'')+
      (edit?'<label><input type="checkbox" id="showSkipped" '+(active.all?'checked':'')+'>显示空块与未用槽</label>':'')+
      (follow?bare('followDefault','按酒馆当前开关'):'')+'</div>'+
      (edit||follow?'<div class="pieceSearch"><input type="search" id="pieceSearch" aria-label="搜索本岗预设" placeholder="搜索名称或文字" value="'+esc(active.filters.get(viewKey()))+'"></div>':'')+
      '<div id="pieceRows" aria-label="预设内容"></div></div>'+
      '<div class="pickSide"><div class="pickTools" id="pickActions"></div><div id="pieceDetails"></div></div></div>');
    $('#showSkipped')?.addEventListener('change',e=>{savePosition();active.all=e.target.checked;render();});
    $('#pieceSearch')?.addEventListener('input',e=>{
      active.filters.set(viewKey(),e.target.value);
      shown=visible();
      if(shown.length&&!shown.includes(chosen))chosen=active.index=shown[0];
      renderRows(false,!active.preview);
      $('#pieceRows').scrollTop=0;
    });
    renderRows();
    if(pos){
      $('#pieceRows').scrollTop=pos.top;
      if(!active.preview&&!pos.preview&&index===chosen)$('#pieceDetails').scrollTop=pos.right;
    }
    bringToView();
    prepareDrag();
  }
  function refreshCount(){
    if(active.value.mode==='picked'&&view.native){
      const button=$('[data-piece="fillRole"]'),undo=active.beforeApply.has(copyKey(view));
      if(undo||canApplyRole(view,task)){
        const name=undo?'撤销套入':'套入本岗';
        if(!button)$('.pickHeader').insertAdjacentHTML('beforeend',bare('fillRole',name));
        else button.textContent=name;
      }else button?.remove();
    }
    const included=rows.filter(r=>addonRow(r)&&r.content?.trim()),count=included.length;
    const other=task==='lead'?'write':'lead';
    const wrong=view.native?[...materialMacros(other),...taskMacros(other).filter(name=>!taskMacros(task).includes(name))].filter(name=>{
      const macro=new RegExp('\\{\\{\\s*'+name+'\\s*\\}\\}');
      return included.some(r=>macro.test(r.content));
    }):[];
    $('#macroNote').textContent=wrong.length?' 本岗不使用「'+wrong.join('、')+'」。':'';
    const filtering=!!query(),text=shown.map(i=>rows[i]).filter(r=>r.kind==='text'&&usable(r));
    if($('#pieceSearch')){
      const all=$('[data-piece="checked"]'),none=$('[data-piece="unchecked"]');
      all.textContent=filtering?'全选匹配文字':'全选文字';
      none.textContent=filtering?'取消匹配文字':'取消文字';
      all.disabled=!text.some(r=>!r.enabled);none.disabled=!text.some(r=>r.enabled);
    }
    $('#pickCount').textContent=active.personal?groupNames[task]+' · '+rows.length+' 块':
      active.value.mode==='none'?'发送顺序':filtering?'匹配 '+shown.length:'启用文字 '+count+' 块';
  }
  function renderRows(bring=false,details=true){
    const edit=editing(),box=$('#pieceRows'),top=box.scrollTop;
    refreshCount();
    box.innerHTML=shown.map(i=>{
      const row=rows[i],name=rowName(row),taskRow=isTask(row),canPick=(edit||active.value.mode==='live'&&!active.personal)&&usable(row),canMove=edit&&movable(row);
      const unused=row.triggered===false||row.kind==='slot'&&!slotText(row);
      const pencil=edit&&row.kind==='text'?icon('edit',14):'';
      return '<div class="pieceRow'+(taskRow?' fixed':'')+(!row.enabled||unused?' muted':'')+'" data-row="'+i+'"'+(canMove?' data-movable':'')+'>'+
        (canPick?'<input type="checkbox" aria-label="使用 '+esc(name)+'" data-include="'+i+'" '+(row.enabled?'checked':'')+'>':
        edit&&row.triggered===false?'<input type="checkbox" disabled aria-label="'+esc(name)+'，普通对话不触发" '+(row.enabled?'checked':'')+'>':
        '<span aria-hidden="true">'+(taskRow?icon('book',16):row.enabled&&!unused?icon('next',14):'')+'</span>')+
        '<button type="button" data-inspect="'+i+'" aria-pressed="'+(chosen===i)+'" title="'+(pencil?'编辑 · ':'')+esc(name)+'"><span>'+esc(name)+'</span><small>'+esc(rowTip(row))+'</small>'+pencil+'</button></div>';
    }).join('')||'<p class="pieceEmpty">没有找到匹配的内容。</p>';
    box.scrollTop=top;
    if(bring)bringToView();
    if(details)renderDetails();
  }
  function rowTip(row){
    if(isTask(row))return '制作台';
    if(row.triggered===false)return '普通对话不触发';
    if(row.kind==='slot')return !slotText(row)?'本岗不用':row.enabled?slotText(row)+' · '+positionText(row):'资料仍发';
    if(row.kind==='empty')return '空块';
    if(row.kind==='external')return '本岗不用';
    const role=rowRole[row.role]||row.role;
    if(row.kind==='layer')return role+(active.value.layers?.[row.id]!=null?' · 已改':'');
    if(!row.content?.trim())return '空块';
    return positionText(row);
  }
  function positionText(row){
    return (rowRole[row.role]||row.role)+(row.depth!=null?' · 深度 '+row.depth:' · 相对');
  }
  function refreshTip(row){
    const tip=$('[data-inspect="'+chosen+'"] small');
    if(tip)tip.textContent=rowTip(row);
  }
  function bringToView(){
    const row=$('[data-row="'+chosen+'"]');
    row?.scrollIntoView({block:'nearest'});
  }
  function neighbor(delta){
    const list=shown.filter(i=>movable(rows[i]));
    return list[list.indexOf(chosen)+delta];
  }
  function canMoveTo(from,to){
    if(to==null||from===to||from<0||!rows[from])return false;
    if(rows[from].kind==='rules')return to<rows.findIndex(r=>r.kind==='input');
    if(rows[from].kind==='input')return to>rows.findIndex(r=>r.kind==='rules');
    return usable(rows[from]);
  }
  function move(from,to,action){
    if(!canMoveTo(from,to))return;
    const top=chosen===from&&!active.preview?$('#pieceDetails').scrollTop:0;
    const [piece]=rows.splice(from,1);rows.splice(to,0,piece);
    active.index=chosen=to;
    shown=visible();
    renderRows(true);report();
    if(!active.preview)$('#pieceDetails').scrollTop=top;
    const focus=action&&$('[data-piece="'+action+'"]:not(:disabled)');
    (focus||$('[data-inspect="'+chosen+'"]'))?.focus({preventScroll:true});
  }
  // HD-STUDIO-PRESET-TRIAL · 只更新当前岗位、当前副本最后一次试拼。
  async function renderTrial(box,id){
    try{
      const setup=activeEnvelope(task,{preset:active.value,voice:task==='lead'?data('lead','voice').value:null,current:active.personal?undefined:view});
      const {messages,note,unsaved}=preview(task,setup);
      const draft=unsaved?'<div class="pickUnsaved">试拼含未保存的'+esc(unsaved)+'。'+(unsaved==='预设'?'':'请到对应页分别保存。')+'</div>':'';
      box.innerHTML=draft+'<small role="status">正在组装消息…</small>';
      const result=messages?.length&&preparePreview?await preparePreview(task,messages):{messages};
      if(id!==trialId||signal?.aborted)return;
      const text=[note,result.note].filter(Boolean).join('　');
      const listed=markPrefill(result.messages,messages);
      box.innerHTML=draft+'<small>'+esc(text)+'</small>'+(listed?.length?messageList(listed,'try-'+task,result.post,result.processed):'');
      restoreTrial(box,active.trials.get(viewKey()));
    }catch(e){
      if(id===trialId&&!signal?.aborted)box.innerHTML='<p class="pickProblem" role="alert">'+esc(e.message)+'</p>';
    }
  }
  function renderDetails(){
    trialId++;
    const row=rows[chosen],edit=editing(),box=$('#pieceDetails');
    const trial=readTrial(box);
    if(trial)active.trials.set(viewKey(),trial);
    const tools=$('#pickActions');
    tools.innerHTML=toggle('inspect','当前块',!active.preview)+toggle('preview','试拼消息',active.preview)+
      (!active.preview&&row.kind==='layer'?bare('resetLayer','清空本项',active.value.layers?.[row.id]==null):'')+
      (edit&&shown.length&&!active.preview&&movable(row)?'<span class="moves">'+
        bare('up',icon('up',15)+'上移',!canMoveTo(chosen,neighbor(-1)))+
        bare('down',icon('down',15)+'下移',!canMoveTo(chosen,neighbor(1)))+'</span>':'');
    box.scrollTop=0;
    box.classList.toggle('layerEditor',!active.preview&&row.kind==='layer');
    box.classList.toggle('copyEditor',!!shown.length&&!active.preview&&edit&&row.kind==='text');
    if(active.preview)return renderTrial(box,trialId);
    if(!shown.length){box.replaceChildren();return;}
    if(row.kind==='layer')return renderLayer(box,row);
    if(edit&&row.kind==='text')return renderCopy(box,row);
    if(row.kind==='slot'){
      const slot=slotText(row);
      const desc=!slot?'本岗不使用这个槽位。':'已用宏插入的内容不在这里重复。关闭槽位后，其余资料仍在对话前发送。';
      box.innerHTML='<div class="pieceTitle">'+esc(rowName(row))+'</div>'+
        (slot?'<small>'+esc(slot)+'</small>'+(edit?'<div class="pieceOptions"></div>':'<small> · '+esc(positionText(row))+(row.depth!=null?' · 同层优先级 '+row.order:'')+'</small>'):'')+
        '<div class="pieceText">'+desc+'</div>';
      if(slot&&edit)renderOptions(box.querySelector('.pieceOptions'),row);
      return;
    }
    const summary={rules:view.native?'没有单独安排位置的资料槽在这里补入。任务规则随角色描述或对应的宏发送。':
        '按当前分工放入任务规则和交回格式。'+(task==='lead'?'如果选了说话人格，它只随统筹发出。':'只附本单用到的自定写法。'),
      input:task==='lead'?'这里放本次讨论的历史问答和最后的提问。补查时再附结果。':'这里放写手这一单的清单和交稿样式。',
      external:'这个位置属于主聊天。制作台只使用本次选定的资料。',empty:'这个块没有文字。'}[row.kind];
    const label=[row.kind==='text'&&rowTip(row),row.depth!=null&&'同层优先级 '+(row.order??100),
      row.enabled?'本次使用':'本次不发'].filter(Boolean).join(' · ');
    box.innerHTML='<div class="pieceTitle">'+esc(rowName(row))+'</div><small>'+esc(label)+'</small>'+
      '<div class="pieceText">'+esc(summary||row.content)+'</div>';
  }
  function fillEditor(field,row){
    const key=viewKey();
    if(!active.layerPositions.has(key))active.layerPositions.set(key,new Map());
    const positions=active.layerPositions.get(key),pos=positions.get(row.id);
    field.value=row.content;
    if(pos){
      field.setSelectionRange(pos.start,pos.end);
      field.scrollTop=pos.top;
    }
    const remember=()=>positions.set(row.id,{start:field.selectionStart,end:field.selectionEnd,top:field.scrollTop});
    field.addEventListener('scroll',remember);
    field.addEventListener('blur',remember);
  }
  function renderCopy(box,row){
    const macros=view.native?materialMacros(task):[];
    const buttons=macros.map(name=>'<button type="button" data-piece="insertMaterial" data-material="'+esc(name)+'" title="插入 {{'+esc(name)+'}}，同份资料只发送一次">'+esc(name)+'</button>').join('');
    const names=taskMacros(task);
    const group=(title,list)=>'<optgroup label="'+title+'">'+list.map(name=>'<option value="'+esc(name)+'">'+esc(name)+'</option>').join('')+'</optgroup>';
    const more='<select id="taskMacro" aria-label="插入核对分项或交付说明"><option value="">分项与交付</option>'+
      group('核对分项',names.filter(name=>name.startsWith('核对')))+
      group('任务与交付',names.filter(name=>!name.startsWith('核对')))+'</select>';
    box.innerHTML='<div class="promptLabel"><label for="pieceContent" title="'+esc(row.name)+'">'+esc(row.name)+'</label>'+
      '<small id="copyState"></small>'+(row.originalContent!=null?bare('resetText','恢复原文'):'')+'</div>'+
      '<div class="pieceOptions"></div><textarea id="pieceContent" spellcheck="false" placeholder="留空不发送"></textarea>'+
      (buttons?'<div class="pieceMacros" role="group" aria-label="插入本岗资料宏"><span>插入</span>'+buttons+more+'</div>':'');
    renderOptions(box.querySelector('.pieceOptions'),row);
    const field=$('#pieceContent');
    fillEditor(field,row);
    $('#taskMacro')?.addEventListener('change',e=>{
      if(e.target.value)insertMacro(e.target.value);
      e.target.value='';
    });
    function status(){
      const edited=row.originalContent!=null&&row.content!==row.originalContent;
      const reset=$('[data-piece="resetText"]');
      if(reset)reset.disabled=!edited;
      $('#copyState').textContent=[edited?'已改':'',row.triggered===false?'普通对话不触发':!row.enabled?'未勾选':!row.content.trim()?'空块':''].filter(Boolean).join(' · ');
    }
    status();
    field.addEventListener('input',()=>{
      row.content=field.value;
      status();refreshTip(row);refreshCount();report();
    });
  }
  function insertMacro(name){
    const field=$('#pieceContent');
    field.setRangeText('{{'+name+'}}',field.selectionStart,field.selectionEnd,'end');
    field.dispatchEvent(new Event('input'));
    field.focus({preventScroll:true});
  }
  // HD-STUDIO-LAYER-EDIT · 只留本分工改过的块，试拼与保存共用同一份草稿。
  function renderLayer(box,row){
    const original=studioRows(task).find(r=>r.id===row.id).content;
    box.innerHTML='<div class="promptLabel"><label for="layerText">'+esc(row.name)+'</label>'+
      '<small>留空不发送</small></div><textarea id="layerText" spellcheck="false"></textarea>';
    const field=box.querySelector('textarea');
    fillEditor(field,row);
    field.addEventListener('input',()=>changeLayer(row,field.value.trim()?field.value:original,original));
    field.addEventListener('blur',()=>{if(!field.value.trim())field.value=original;});
  }
  function changeLayer(row,content,original){
    const value=active.value;
    row.content=content;
    if(content!==original)(value.layers??={})[row.id]=content;
    else if(value.layers){
      delete value.layers[row.id];
      if(!Object.keys(value.layers).length)delete value.layers;
    }
    $('[data-piece="resetLayer"]').disabled=content===original;
    refreshTip(row);
    report();
  }
  function renderOptions(box,row){
    box.innerHTML='<label>角色<select name="pieceRole">'+Object.entries(rowRole).map(([id,name])=>
      '<option value="'+id+'"'+(row.role===id?' selected':'')+'>'+name+'</option>').join('')+'</select></label>'+
      '<label>绝对深度<input name="pieceDepth" type="number" min="0" step="1" placeholder="相对位置"></label>'+
      '<label>同层优先级<input name="pieceOrder" type="number" step="1"></label>';
    const role=box.querySelector('select'),[depth,order]=box.querySelectorAll('input');
    const sync=()=>{
      depth.value=row.depth??'';
      order.disabled=row.depth==null;
      order.value=order.disabled?'':row.order??100;
    };
    sync();
    role.addEventListener('change',()=>{
      row.role=role.value;
      refreshTip(row);
      report();
    });
    for(const field of [depth,order]){
      field.addEventListener('input',()=>{
        if(!field.validity.valid||field.value&&!Number.isSafeInteger(field.valueAsNumber))return;
        if(field===depth){
          if(depth.value===''){
            delete row.depth;delete row.order;
          }else{
            row.depth=depth.valueAsNumber;row.order??=100;
          }
          order.disabled=row.depth==null;
          order.value=row.order??'';
          refreshTip(row);
        }else row.order=field.value===''?100:field.valueAsNumber;
        report();
      });
      field.addEventListener('change',()=>{
        const invalid=!field.validity.valid||field.value&&!Number.isSafeInteger(field.valueAsNumber);
        sync();
        if(invalid)report(field===depth?'深度请填非负整数或留空。':'同层优先级请填整数。',true);
      });
    }
  }
  function inspect(i){
    chosen=active.index=i;active.preview=false;
    for(const b of pane.querySelectorAll('[data-inspect]'))b.setAttribute('aria-pressed',String(+b.dataset.inspect===i));
    renderDetails();
  }
  function setFollow(ids){
    const v=active.value;
    if(ids.size)v.followDisabled={...v.followDisabled,[view.name]:[...ids].sort()};
    else if(v.followDisabled){
      delete v.followDisabled[view.name];
      if(!Object.keys(v.followDisabled).length)delete v.followDisabled;
    }
  }
  function checkRows(list,on){
    const v=active.value;
    const skip=new Set(v.followDisabled&&Object.hasOwn(v.followDisabled,view.name)?v.followDisabled[view.name]:[]);
    for(const r of list){
      r.enabled=on;
      if(on)skip.delete(r.id);else skip.add(r.id);
    }
    if(v.mode==='live')setFollow(skip);
  }
  function prepareDrag(){
    const box=$('#pieceRows');
    if(!editing()&&(active.personal||active.value.mode!=='live'))return;
    box.addEventListener('change',e=>{
      if(!e.target.hasAttribute('data-include'))return;
      const i=+e.target.dataset.include;
      checkRows([rows[i]],e.target.checked);
      active.index=chosen=i;
      renderRows();report();
      $('[data-include="'+i+'"]')?.focus({preventScroll:true});
    });
    if(!editing())return;
    let start=null,frame=0,line;
    function clear(){
      cancelAnimationFrame(frame);frame=0;
      if(line)line.classList.remove('dropTop','dropBottom');
      line=null;
    }
    function end(){
      clear();
      start?.row.classList.remove('moving');
      start=null;
    }
    function aim(){
      clear();
      if(!start||!box.isConnected||!box.clientHeight)return end();
      start.to=null;
      const b=box.getBoundingClientRect(),{x,y,from}=start;
      if(x<b.left||x>b.right||y<b.top-16||y>b.bottom+16)return;
      const step=y<b.top+24?-7:y>b.bottom-24?7:0;
      if(step){
        const top=box.scrollTop;
        box.scrollTop+=step;
        if(top!==box.scrollTop)frame=requestAnimationFrame(aim);
      }
      const targets=Array.from(box.querySelectorAll('[data-movable]'));
      const next=targets.find(row=>{
        const r=row.getBoundingClientRect();return y<r.top+r.height/2;
      });
      const slot=next?+next.dataset.row:+targets.at(-1).dataset.row+1;
      const to=slot-(from<slot?1:0);
      if(!canMoveTo(from,to))return;
      start.to=to;
      line=next||targets.at(-1);
      line.classList.add(next?'dropTop':'dropBottom');
    }
    box.addEventListener('pointerdown',e=>{
      if(e.button!==0||!e.isPrimary)return;
      const row=e.target.closest('button[data-inspect]')?.closest('[data-movable]');
      if(!row)return;
      end();start={id:e.pointerId,from:+row.dataset.row,row,x:e.clientX,y:e.clientY};
    });
    box.addEventListener('pointermove',e=>{
      if(!start||start.id!==e.pointerId)return;
      if(!(e.buttons&1))return end();
      if(!start.active){
        if(Math.hypot(e.clientX-start.x,e.clientY-start.y)<4)return;
        start.active=true;start.row.classList.add('moving');
        box.setPointerCapture(e.pointerId);
      }
      start.x=e.clientX;start.y=e.clientY;aim();
    });
    box.addEventListener('pointerup',e=>{
      if(!start||e.pointerId!==start.id)return;
      if(!start.active)return end();
      start.x=e.clientX;start.y=e.clientY;aim();
      if(!start)return;
      const {from,to}=start;
      end();if(to!=null)move(from,to);
    });
    box.addEventListener('pointercancel',end);
    box.addEventListener('lostpointercapture',end);
    box.addEventListener('pointerleave',()=>{if(!start?.active)end();});
  }
  function click(target){
    const {voice,piece,inspect:id}=target.dataset;
    if(voice){
      active.value.voice=voice;
      render();if(voice==='custom')$('#talkText')?.focus();
    }else if(id!=null)inspect(+id);
    else if(piece==='personal'){
      savePosition();
      active.personal=active.personal?null:Object.keys(active.value.layers);
      active.index=-1;active.preview=false;render();
    }else if(Object.hasOwn(modes,piece)){
      if(active.value.mode===piece&&!active.personal)return;
      savePosition();
      active.personal=null;
      active.value.mode=piece;active.index=-1;
      active.preview=active.positions.get(piece==='picked'?piece+':'+copyKey(active.value.picked):piece)?.preview||false;
      library=null;render();
    }else if(piece==='copyCurrent'||piece==='replaceCurrent'||piece==='fillRole'){
      try{
        if(piece==='fillRole')fillRole();
        else copyCurrent(piece==='replaceCurrent');
      }catch(e){report(e.message,true);}
    }else if(piece==='cancelCopy'){
      $('.replaceCopy').remove();$('.pickNote').hidden=false;
    }else if(piece==='insertMaterial')insertMacro(target.dataset.material);
    else if(piece==='resetText'){
      const field=$('#pieceContent');
      field.value=rows[chosen].originalContent;field.setSelectionRange(0,0);field.scrollTop=0;
      field.dispatchEvent(new Event('input'));
      field.focus({preventScroll:true});
    }else if(piece==='resetLayer'){
      const row=rows[chosen],original=studioRows(task).find(r=>r.id===row.id).content;
      changeLayer(row,original,original);
      const field=$('#layerText');
      field.value=original;field.setSelectionRange(0,0);field.scrollTop=0;field.focus({preventScroll:true});
    }else if(piece==='reload'||piece==='replaceSaved'){
      try{
        savePosition();
        library=null;
        if(editing()&&selected()&&!readSaved(copyKey(selected()),true,piece==='replaceSaved'))return;
        render(editing()?'已按原顺序重读，保存后生效。':'已重新读取当前预设。');
      }catch(e){report(e.message,true);}
    }else if(piece==='followDefault'){
      setFollow(new Set());
      refreshLive();
    }else if(piece==='checked'||piece==='unchecked'){
      checkRows(shown.map(i=>rows[i]).filter(r=>r.kind==='text'&&usable(r)),piece==='checked');
      renderRows();report();
    }else if(piece==='up'||piece==='down')move(chosen,neighbor(piece==='up'?-1:1),piece);
    else if(piece==='inspect'||piece==='preview'){
      active.preview=piece==='preview';
      if(active.preview&&active.value.mode==='live')refreshLive();
      else renderDetails();
    }
  }
  function save(){
    try{
      const {value:v}=active;
      if(section==='preset'&&v.mode!=='none')activeEnvelope(task,{preset:v,voice:{voice:'plain'}});
      if(section==='voice'&&['bird','custom'].includes(v.voice)&&!v[v.voice].trim())return report();
      savePreference(task,section,v);
      active.saved=JSON.stringify(v);
      if(section==='preset'&&v.mode==='picked'&&active.beforeApply.delete(copyKey(v.picked)))refreshCount();
      if(section==='preset'&&active.personal){
        active.personal=null;active.index=-1;active.preview=false;render();
      }else if(section==='preset'&&active.preview)renderDetails();
      report('已保存'+label(active)+'，下次发送生效。');
    }catch(e){report(e.name==='QuotaExceededError'?'浏览器剩余空间不足，这次没有保存。':e.message,true);}
  }
  function reset(){
    const v=active.value;
    if(section==='voice'&&v.voice==='bird'&&v.bird!==bird){
      v.bird=bird;
      render('已还原小山雀原文'+(dirty(active)?'，保存后生效。':'。'));
    }else if(section==='preset'&&!dirty(active)){
      savePosition();
      active.value.mode=defaultMode(task);active.index=-1;active.preview=false;active.personal=null;
      render('保存后切回'+(builtinNames[task]||'不用预设')+'，保留原有修改。');
    }else{
      savePosition();
      active.value=JSON.parse(active.saved);active.index=-1;active.preview=false;
      active.personal=null;
      active.copies=new Map((active.value.savedCopies||[]).map(p=>[p.name,p]));
      active.beforeApply.clear();
      render('已撤销本项修改。');
    }
  }
  return {show,click,save,reset,summary,pending,label,report};
}
