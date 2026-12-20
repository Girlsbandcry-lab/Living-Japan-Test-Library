import {modes,voices,bird,activeEnvelope,newPreference,preference,savePreference,presetHost,presetRows,livePreset,sequence,addonRow,validatePreset} from './envelope.mjs';
import {icon} from './map.mjs';
import {esc,messageList} from './delivery.mjs';

import {termWriters} from './term-work.mjs';
const groupNames={lead:'问卷与统筹',write:'地点写手',...termWriters},sections={preset:'预设拼装',voice:'说话人格'};
const rowRole={user:'用户',system:'系统',assistant:'助手'};
const voiceHint={plain:'按任务直接回答',bird:'来自人类黄金理想时代的小山雀',custom:'自己写一份说话方式'};
const isTask=row=>row.kind==='rules'||row.kind==='input';
const rowKey=row=>row?.id||row?.kind;
const trialKey=item=>item.querySelector('.dl-name').textContent.replace(/^\d+\s+/,'');
const toggle=(action,label,pressed,attr='')=>'<button type="button" data-piece="'+action+'" aria-pressed="'+pressed+'" '+attr+'>'+esc(label)+'</button>';
const bare=(action,label,disabled=false)=>'<button type="button" class="bare" data-piece="'+action+'"'+(disabled?' disabled':'')+'>'+label+'</button>';

export function promptPages({root,preview,changed}){
  const states=new Map(),pane=root.querySelector('#promptExtras');
  const $=sel=>pane.querySelector(sel);
  let task,section,active,view,rows,shown,chosen,live,library;
  const data=(role,kind)=>{
    const key=role+'-'+kind;
    if(!states.has(key)){
      const value=preference(role,kind);
      states.set(key,{key,role,kind,value,saved:JSON.stringify(value),index:-1,all:false,preview:false,positions:new Map()});
    }
    return states.get(key);
  };
  const dirty=s=>s.saved!==JSON.stringify(s.value);
  const pending=()=>[...states.values()].filter(dirty);
  const label=s=>groupNames[s.role]+'的'+sections[s.kind];
  function summary(role){
    if(role==='sort')return '只发送标题目录';
    const v=data(role,'preset').value;
    return [modes[v.mode],v.mode==='picked'&&v.picked?.name,role==='lead'&&voices[data(role,'voice').value.voice]].filter(Boolean).join(' · ');
  }
  function report(message='',warn=false){
    const v=active.value;
    const error=section==='voice'&&v.voice!=='plain'&&!v[v.voice].trim()?'请填写说话方式，或选普通。':
      section==='preset'&&v.mode!=='none'&&!view?'还没有可用的预设。':'';
    const edited=dirty(active),birdEdit=section==='voice'&&v.voice==='bird'&&v.bird!==bird;
    const presetReset=section==='preset'&&!edited&&(v.mode!=='none'||!!v.picked);
    const status=message||error||(edited?label(active)+'未保存':label(active));
    changed({dirty:edited,canSave:!error,canReset:edited||birdEdit||presetReset,
      save:section==='voice'?'保存说话人格':'保存'+groupNames[task]+'预设',
      reset:birdEdit?'还原小山雀原文':presetReset?'恢复默认预设用法':'撤销本项修改',
      message:'本机各工程共用 · '+status,warn:warn||!!error||edited});
  }
  function readTrial(box){
    if(!box?.querySelector('.dl-message'))return;
    return {top:box.scrollTop,open:new Map([...box.querySelectorAll('.dl-message')].map(el=>[trialKey(el),el.open]))};
  }
  function restoreTrial(box,state){
    if(!state)return;
    for(const el of box.querySelectorAll('.dl-message')){
      const open=state.open.get(trialKey(el));
      if(open!=null)el.open=open;
    }
    box.scrollTop=state.top;
  }
  function savePosition(){
    if(section!=='preset'||!$('#pieceRows'))return;
    const box=$('#pieceDetails');
    active.positions.set(active.value.mode,{name:view.name,top:$('#pieceRows').scrollTop,right:box.scrollTop,
      row:rowKey(rows[chosen]),trial:readTrial(box)});
  }
  function show(role,kind){
    savePosition();
    task=role;section=kind;
    pane.hidden=kind==='rules';
    if(pane.hidden)return;
    active=data(task,kind);live=library=null;
    render();
  }
  function render(message='',warn=false){
    if(section==='voice')renderVoice();
    else renderPreset();
    report(message,warn);
  }
  function renderVoice(){
    const {value:v}=active,key=v.voice,plain=key==='plain';
    pane.innerHTML='<div class="voicePanel"><div class="voiceList" role="group" aria-label="选择统筹说话人格">'+
      Object.entries(voices).map(([id,name])=>'<button type="button" data-voice="'+id+'" aria-pressed="'+(key===id)+'"><span>'+name+
        '</span><small>'+voiceHint[id]+'</small></button>').join('')+
      '</div><div class="voiceField"><div class="promptLabel"><label for="talkText">'+voices[key]+
      '</label><small>'+(plain?'不附加说话人格':key==='bird'&&v.bird===bird?'旧版原文 · 可以修改':'可编辑')+'</small></div>'+
      (plain?'<div class="voicePlain">统筹沿用任务规则的语气。切回小山雀或自定义时，会保留你写的内容。</div>':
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
  function readSaved(name){
    const {current,names}=getLibrary();
    const chosenName=name||(names.includes(current)?current:names[0]);
    if(!chosenName)throw Error('酒馆还没有聊天补全预设。');
    const found=presetRows(presetHost().saved(chosenName));
    active.value.picked=found;
    active.index=-1;active.positions.delete('picked');
  }
  function renderPreset(){
    const v=active.value,edit=v.mode==='picked',follow=v.mode==='live';
    let controls='',error='';
    view=null;
    try{
      if(edit){
        if(!v.picked)readSaved();
        view=v.picked;
        const {names}=getLibrary(),saved=names.includes(view.name);
        controls='<select id="presetFile" aria-label="选择酒馆预设">'+(saved?'':'<option selected disabled>'+esc(view.name)+' · 本机副本</option>')+
          names.map(n=>'<option value="'+esc(n)+'"'+(n===view.name?' selected':'')+'>'+esc(n)+'</option>').join('')+'</select>'+
          bare('reload',icon('reset',15)+'重新读取',!saved);
      }else if(follow){
        view=live??=livePreset();
        controls='<span class="followName" title="'+esc(view.name)+'">'+esc(view.name)+'</span>'+bare('reload',icon('reset',15)+'刷新');
      }else view=presetRows({name:'',rows:[]});
    }catch(e){error=e.message;controls=bare('reload','重新读取');}
    pane.innerHTML='<div class="pickHeader"><div class="pickModes" role="group" aria-label="选择预设用法">'+
      Object.entries(modes).map(([id,name])=>toggle(id,name,v.mode===id)).join('')+'</div>'+controls+'</div>';
    if(!view){
      pane.insertAdjacentHTML('beforeend','<div class="pickProblem" role="alert">'+esc(error)+'</div>');
      return;
    }
    if(edit)$('#presetFile')?.addEventListener('change',e=>{
      try{readSaved(e.target.value);render('已换预设，保存后才生效。');}
      catch(err){render(err.message,true);}
    });
    rows=edit?view.rows:sequence(view,follow);
    shown=rows.map((r,i)=>i).filter(i=>active.all||isTask(rows[i])||rows[i].kind==='text');
    const prior=active.positions.get(v.mode),pos=prior?.name===view.name?prior:null;
    const index=pos?rows.findIndex(r=>rowKey(r)===pos.row):active.index;
    chosen=index<0?shown.find(i=>addonRow(rows[i]))??shown[0]:shown.find(i=>i>=index)??shown.at(-1);
    active.index=chosen;
    const wrap=follow?view.input:null;
    const inputNotes=[wrap?.applied.length?'输入包裹 · '+wrap.applied.join('、'):'',
      wrap?.skipped.length?'未套用 · '+wrap.skipped.join('、'):''].filter(Boolean);
    const inputSummary=inputNotes.join('　');
    const noteInput=inputSummary.length>38?'输入包裹 '+wrap.applied.length+' 项'+(wrap.skipped.length?'，另有 '+wrap.skipped.length+' 项未套用':''):inputSummary;
    const note=edit?'拖动排顺序，点名称查看内容。只用勾选的文字块，保存后独立于酒馆。':
      follow?'按酒馆当前开关、顺序和深度拼装。只用制作台资料，不运行主聊天脚本。 '+noteInput:
        '直接发送任务规则和本次资料。';
    pane.insertAdjacentHTML('beforeend','<div class="pickNote" title="'+esc(inputSummary)+'">'+esc(error||note)+'<span id="macroNote"></span></div>'+
      '<div class="pickColumns"><div class="pickSide"><div class="pickTools"><span id="pickCount"></span>'+
      (edit?bare('checked','全选')+bare('unchecked','全不选')+
        '<label><input type="checkbox" id="showSkipped" '+(active.all?'checked':'')+'>显示空块与主聊插槽</label>':'')+
      '</div><div id="pieceRows" aria-label="发送顺序"></div></div>'+
      '<div class="pickSide"><div class="pickTools" id="pickActions"></div><div id="pieceDetails"></div></div></div>');
    $('#showSkipped')?.addEventListener('change',e=>{savePosition();active.all=e.target.checked;render();});
    renderRows();
    if(pos){
      $('#pieceRows').scrollTop=pos.top;
      if(active.preview)restoreTrial($('#pieceDetails'),pos.trial);
      else if(!pos.trial&&index===chosen)$('#pieceDetails').scrollTop=pos.right;
    }
    bringToView();
    prepareDrag();
  }
  function renderRows(bring=false){
    const edit=active.value.mode==='picked',box=$('#pieceRows'),top=box.scrollTop;
    const included=rows.filter(addonRow),count=included.length;
    const macros=included.some(r=>/\{\{|<%/.test(r.content));
    $('#macroNote').textContent=macros?' {{user}} 换成作者，{{char}} 换成当前分工。其余宏与脚本文本按原文发送。':'';
    $('#pickCount').textContent=active.value.mode==='none'?'发送顺序':'预设文字 '+count+' 块';
    box.innerHTML=shown.map(i=>{
      const row=rows[i],taskRow=isTask(row),canPick=edit&&row.kind==='text',canMove=edit&&(taskRow||canPick);
      const tip=taskRow?'制作台':row.kind==='empty'?'空块':row.kind==='external'?'主聊插槽':
        !row.enabled&&!row.initial&&edit?'原预设停用':rowRole[row.role]+(row.depth!=null&&!edit?' · 深度 '+row.depth:'');
      return '<div class="pieceRow'+(taskRow?' fixed':'')+(!row.enabled?' muted':'')+'" data-row="'+i+'"'+(canMove?' data-movable':'')+'>'+
        (canPick?'<input type="checkbox" aria-label="使用 '+esc(row.name)+'" data-include="'+i+'" '+(row.enabled?'checked':'')+'>':
        '<span aria-hidden="true">'+(taskRow?icon('book',16):row.enabled?icon('next',14):'')+'</span>')+
        '<button type="button" data-inspect="'+i+'" aria-pressed="'+(chosen===i)+'" title="'+esc(row.name)+'"><span>'+esc(row.name)+'</span><small>'+tip+'</small></button></div>';
    }).join('');
    box.scrollTop=top;
    if(bring)bringToView();
    renderDetails();
  }
  function bringToView(){
    const row=$('[data-row="'+chosen+'"]');
    row?.scrollIntoView({block:'nearest'});
  }
  function neighbor(delta){
    const list=shown.filter(i=>isTask(rows[i])||rows[i].kind==='text');
    return list[list.indexOf(chosen)+delta];
  }
  function canMoveTo(from,to){
    if(to==null||from===to||from<0||!rows[from])return false;
    if(rows[from].kind==='rules')return to<rows.findIndex(r=>r.kind==='input');
    if(rows[from].kind==='input')return to>rows.findIndex(r=>r.kind==='rules');
    return rows[from].kind==='text';
  }
  function move(from,to,action){
    if(!canMoveTo(from,to))return;
    const top=chosen===from&&!active.preview?$('#pieceDetails').scrollTop:0;
    const [piece]=rows.splice(from,1);rows.splice(to,0,piece);
    active.index=chosen=to;
    shown=rows.map((r,i)=>i).filter(i=>active.all||isTask(rows[i])||rows[i].kind==='text');
    renderRows(true);report();
    if(!active.preview)$('#pieceDetails').scrollTop=top;
    const focus=action&&$('[data-piece="'+action+'"]:not(:disabled)');
    (focus||$('[data-inspect="'+chosen+'"]'))?.focus({preventScroll:true});
  }
  function renderDetails(){
    const row=rows[chosen],edit=active.value.mode==='picked',box=$('#pieceDetails');
    const trial=active.preview&&readTrial(box);
    const tools=$('#pickActions');
    tools.innerHTML=toggle('inspect','当前块',!active.preview)+toggle('preview','试拼消息',active.preview)+
      (edit&&!active.preview&&(isTask(row)||row.kind==='text')?'<span class="moves">'+
        bare('up',icon('up',15)+'上移',!canMoveTo(chosen,neighbor(-1)))+
        bare('down',icon('down',15)+'下移',!canMoveTo(chosen,neighbor(1)))+'</span>':'');
    box.scrollTop=0;
    if(active.preview){
      try{
        const setup=activeEnvelope(task,{preset:active.value,voice:task==='lead'?data('lead','voice').value:null,current:live});
        const {messages,note,unsaved}=preview(task,setup);
        box.innerHTML=(unsaved?'<div class="pickUnsaved">试拼含未保存的'+esc(unsaved)+'。'+(unsaved==='预设'?'':'请到对应页分别保存。')+'</div>':'')+
          '<small>'+esc(note)+'</small>'+(messages?messageList(messages,'try-'+task):'');
        restoreTrial(box,trial);
      }catch(e){box.innerHTML='<p class="pickProblem">'+esc(e.message)+'</p>';}
      return;
    }
    const summary={rules:'按当前分工放入任务规则和交回格式。'+(task==='lead'?'如果选了说话人格，它只随统筹发出。':'按每单实际要填的栏位加入对应写法。'),
      input:task==='lead'?'这里放工程现状、拍板、选用的资料和本次提问。要补查时，结果也放在这里。':'这里放写手这一单的资料、要求和待填清单。',
      external:'这个位置属于主聊天。制作台只使用本次选定的资料。',empty:'这个块没有文字。'}[row.kind];
    const label=[row.kind==='text'&&rowRole[row.role],!row.initial&&row.kind==='text'&&edit?'原预设停用':'',row.enabled?'本次使用':'本次不发'].filter(Boolean).join(' · ');
    box.innerHTML='<div class="pieceTitle">'+esc(row.name)+'</div><small>'+esc(label)+'</small>'+
      '<div class="pieceText">'+esc(summary||row.content)+'</div>';
  }
  function inspect(i){
    chosen=active.index=i;active.preview=false;
    for(const b of pane.querySelectorAll('[data-inspect]'))b.setAttribute('aria-pressed',String(+b.dataset.inspect===i));
    renderDetails();
  }
  function prepareDrag(){
    const box=$('#pieceRows');
    if(active.value.mode!=='picked')return;
    box.addEventListener('change',e=>{
      if(!e.target.hasAttribute('data-include'))return;
      const i=+e.target.dataset.include;
      rows[i].enabled=e.target.checked;
      active.index=chosen=i;
      renderRows();report();
      $('[data-include="'+i+'"]')?.focus({preventScroll:true});
    });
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
    else if(Object.hasOwn(modes,piece)){
      if(active.value.mode===piece)return;
      savePosition();
      active.value.mode=piece;active.index=-1;live=null;render();
    }else if(piece==='reload'){
      try{
        savePosition();
        library=live=null;
        if(active.value.mode==='picked')readSaved(active.value.picked?.name);
        render(active.value.mode==='picked'?'已按酒馆原顺序重读，保存后生效。':'已重新读取当前预设。');
      }catch(e){report(e.message,true);}
    }else if(piece==='checked'||piece==='unchecked'){
      for(const r of rows)if(r.kind==='text')r.enabled=piece==='checked';
      renderRows();report();
    }else if(piece==='up'||piece==='down')move(chosen,neighbor(piece==='up'?-1:1),piece);
    else if(piece==='inspect'||piece==='preview'){active.preview=piece==='preview';renderDetails();}
  }
  function save(){
    try{
      const {value:v}=active;
      if(section==='preset'&&v.mode!=='none')validatePreset(view);
      if(section==='voice'&&v.voice!=='plain'&&!v[v.voice].trim())return report();
      savePreference(task,section,v);
      active.saved=JSON.stringify(v);
      if(section==='preset'&&active.preview)renderDetails();
      report('已保存'+label(active)+'，下次发送生效。');
    }catch(e){report(e.name==='QuotaExceededError'?'浏览器剩余空间不足，这次没有保存。':e.message,true);}
  }
  function reset(){
    const v=active.value;
    if(section==='voice'&&v.voice==='bird'&&v.bird!==bird){
      v.bird=bird;
      render('已还原小山雀原文'+(dirty(active)?'，保存后生效。':'。'));
    }else if(section==='preset'&&!dirty(active)){
      active.value=newPreference('preset');active.index=-1;active.preview=false;active.positions.clear();
      render('保存后将停用预设并清除本分工的精选副本。');
    }else{
      active.value=JSON.parse(active.saved);active.index=-1;active.preview=false;active.positions.clear();
      render('已撤销本项修改。');
    }
  }
  return {show,click,save,reset,summary,pending,label,report};
}
