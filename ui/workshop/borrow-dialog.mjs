// HD-BORROW-DESK · 来源只读，选好后由当前岗位接入。
import {borrowSource,borrowNotices} from './borrow.mjs';
import {esc} from './delivery.mjs';

const labels={system:'系统',user:'用户',assistant:'助手'};
export function chooseBlocks(host,job,signal,apply,view,role){
  const dialog=document.createElement('dialog');
  dialog.className='borrowDesk';
  dialog.setAttribute('aria-labelledby','borrowTitle');
  dialog.innerHTML='<div class="sheetHead"><h2 id="borrowTitle">借入头尾（合体变身）</h2><span>'+esc(job)+'</span>'+
    '<button class="bare" type="button" data-dismiss>取消</button></div>'+
    '<div class="borrowSource"><label for="borrowPreset">来源</label><select id="borrowPreset"><option value="">选择酒馆预设</option></select>'+
      '<input id="borrowFile" type="file" accept=".json,application/json" hidden><button type="button" class="outline" data-file>从本地 JSON 选择…</button></div>'+
    '<div class="borrowSplit"><div class="borrowPick"><div class="borrowBar">'+
      '<input type="search" placeholder="查找名称或文字" aria-label="查找来源里的文字"><label><input type="checkbox" id="borrowHidden">显示未启用块</label></div>'+
      '<div id="borrowList" aria-label="可借用的文字块"></div></div>'+
      '<div class="borrowRead"><div class="borrowBar"><strong>原文预览</strong><small></small></div><div id="borrowText" tabindex="0"></div></div></div>'+
    '<div class="sheetFoot"><span role="status"></span>'+
      '<button type="button" class="outline" data-end="head" disabled>借入到头部（规则与资料前）</button>'+
      '<button type="button" class="outline" data-end="tail" disabled>借入到尾部（对话历史后）</button></div>';
  const $=s=>dialog.querySelector(s),pick=$('#borrowPreset'),file=$('#borrowFile'),all=$('#borrowHidden'),filter=$('[type="search"]');
  const list=$('#borrowList'),text=$('#borrowText'),status=$('[role="status"]'),checked=new Set();
  let source,local,focus,revision=0;
  const dismiss=()=>dialog.close();
  dialog.addEventListener('close',()=>{
    revision++;
    signal.removeEventListener('abort',dismiss);
    dialog.remove();
  },{once:true});
  signal.addEventListener('abort',dismiss,{once:true});
  const notice=message=>{status.textContent=message;status.classList.add('warning');};
  function preview(row){
    if(focus!==row)text.scrollTop=0;
    focus=row;
    $('.borrowRead strong').textContent=row?.name||'原文预览';
    $('.borrowRead small').textContent=row?labels[row.role]+' · '+row.content.length+' 字符':'';
    text.textContent=row?.content||'';
    list.querySelectorAll('button').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.preview===row?.key)));
  }
  function render(reset=false,keep){
    const top=list.scrollTop,q=filter.value.trim().toLocaleLowerCase();
    const shown=source?.rows.filter(r=>(r.enabled||all.checked)&&(!q||[r.name,r.content].some(s=>s.toLocaleLowerCase().includes(q))))||[];
    const warnings=checked.size?borrowNotices(source,checked,view,role):new Map();
    const outside=checked.size-shown.filter(r=>checked.has(r.key)).length;
    const empty=!source?'选择酒馆预设，或打开一份本地预设。':q?'没有找到匹配的文字。':
      !all.checked&&source.rows.length?'这份预设没有启用的文字块，可勾选「显示未启用块」。':'这份预设没有可借用的文字。';
    list.innerHTML=shown.map(row=>{
      const id=esc(row.key),note=warnings.get(row.key);
      return '<div class="borrowRow"><input type="checkbox" data-source-key="'+id+'" aria-label="借入 '+esc(row.name)+'" '+(checked.has(row.key)?'checked':'')+'>'+
        '<button type="button" data-preview="'+id+'"><span>'+esc(row.name)+'</span><small>'+labels[row.role]+(row.enabled?'':' · 未启用')+'</small>'+
        (note?'<span class="borrowHint" title="'+esc(note)+'">'+esc(note)+'</span>':'')+'</button></div>';
    }).join('')||'<p class="pieceEmpty">'+empty+'</p>';
    list.scrollTop=reset?0:top;
    if(keep!=null)Array.from(list.querySelectorAll('input')).find(el=>el.dataset.sourceKey===keep)?.focus({preventScroll:true});
    preview(shown.includes(focus)?focus:shown[0]);
    const assistant=source?.rows.some(r=>checked.has(r.key)&&r.role==='assistant');
    status.classList.remove('warning');
    status.textContent='已选 '+checked.size+' 块'+(outside?'（列表外 '+outside+' 块）':'')+(assistant?' · 借尾时，有正文的助手块排在最后':'');
    dialog.querySelectorAll('[data-end]').forEach(b=>b.disabled=!checked.size);
  }
  function load(next){
    source=next;
    filter.value='';all.checked=false;checked.clear();
    render(true);
  }
  try{
    const {names,current}=host.list();
    pick.add(new Option('当前开关'+(current?' · '+current:''),'snapshot'));
    for(const name of names)pick.add(new Option(name,'saved:'+name));
  }catch{pick.options[0].text='可从本地选择预设';}
  pick.addEventListener('change',()=>{
    revision++;
    try{
      const key=pick.value;
      load(key==='file'?local:!key?null:borrowSource(key==='snapshot'?host.snapshot():host.saved(key.slice(6))));
    }catch(e){load(null);notice(e.message);}
  });
  $('[data-file]').addEventListener('click',()=>file.click());
  file.addEventListener('change',async()=>{
    const item=file.files[0];if(!item)return;
    const request=++revision;file.value='';
    try{
      const raw=await item.text();if(revision!==request)return;
      local=borrowSource(JSON.parse(raw.replace(/^\uFEFF/,'')),item.name.replace(/\.json$/i,''));
      pick.querySelector('[value=file]')?.remove();
      pick.add(new Option('本地 · '+local.name,'file'));pick.value='file';
      load(local);
    }catch(e){
      if(request!==revision)return;
      notice(e instanceof SyntaxError?'这份文件无法读成 JSON，请选择酒馆聊天补全预设。':e.message);
    }
  });
  all.addEventListener('change',()=>render(true));
  filter.addEventListener('input',()=>render(true));
  list.addEventListener('click',e=>{
    const btn=e.target.closest('[data-preview]');
    if(btn)preview(source.rows.find(r=>r.key===btn.dataset.preview));
  });
  list.addEventListener('change',e=>{
    const id=e.target.dataset.sourceKey;
    if(e.target.checked)checked.add(id);else checked.delete(id);
    preview(source.rows.find(r=>r.key===id));render(false,id);
  });
  dialog.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(b?.hasAttribute('data-dismiss'))dismiss();
    if(!b?.dataset.end||!checked.size)return;
    try{apply(source,checked,b.dataset.end);dismiss();}
    catch(error){notice(error.message);}
  });
  document.body.append(dialog);render();dialog.showModal();pick.focus();
}
