import { clampPlaceCount } from '../src/place-expansion-options.js';
import { defaultAdultModeQuota, editQuotaProfile, isAdultPeerCategory, isPeerQuotaLocked, peerScenes, quotaDifferences } from '../src/peer-quota-profiles.js';

export function quotaSceneControls(value,esc) {
  const options = [...peerScenes,...value.peerQuotaProfiles.map(p=>[p.id,p.name])];
  const select = (field,items,label) => '<label>' + label + '<select data-quota-field="' + field + '">' +
    items.map(([key,title])=>'<option value="' + esc(key) + '"' + (value[field]===key?' selected':'') + '>' + esc(title) + '</option>').join('') + '</select></label>';
  const uniform = value.peerQuotaScene === 'uniform' ? '<label>每类<input type="number" min="0" max="20" step="1" data-quota-field="peerUniformQuota" value="'+value.peerUniformQuota+'"></label>' : '';
  const chips=options.map(([key,title],i)=> (i===peerScenes.length?'<small>自建</small>':'') +
    `<button type="button" data-quota-scene="${esc(key)}" aria-pressed="${value.peerQuotaScene===key}" title="${esc(title)}">${esc(key==='auto'?'自动随剧情':title)}</button>`).join('');
  return `<div class="lj-quota-tools"><div class="lj-quota-scenes" role="group" aria-label="场景倾向">${chips}</div>${select('peerQuotaScene',options,'场景倾向')}${uniform}<button type="button" class="lj-button" data-quota-manager>另存与管理方案</button></div>`;
}
export function editableGroupCategoryIds(categoryIds, value,index) {
  const adultLocked = !value?.adultPlacesMode || value.adultPlacesMode === 'hidden';
  return categoryIds.filter(id => !isPeerQuotaLocked(id,index) && !(adultLocked && isAdultPeerCategory(id,index)));
}
export function quotaGroupControls(group,value,esc,index) {
  const editableIds = editableGroupCategoryIds(group.categoryIds,value,index);
  if (!editableIds.length) return '';
  const changed = editableIds.some(id => value.peerPlaceQuotas[id] !== undefined && (value.peerQuotaScene === 'auto' || value.peerPlaceQuotas[id] !== defaultAdultModeQuota(value,id,index)));
  const gid=esc(group.id);
  return '<div class="lj-quota-batch">'+(changed?'<button type="button" class="lj-quota-quiet" data-quota-restore="'+gid+'">恢复默认</button>':'')+
    '<label>本组设为<input type="number" min="0" max="20" step="1" data-quota-group="'+gid+'" aria-label="本组名额"></label><button type="button" class="lj-button" data-quota-apply="'+gid+'">应用</button></div>';
}
export function mountQuotaActions({content,settings,groups,getTypeIndex=()=>undefined,esc,save,changeField,notify}) {
  let dialog;
  const currentGroups = () => typeof groups==='function' ? groups() : groups;
  async function applyGroup(id,restore) {
    const input=content.querySelector('[data-quota-group="'+CSS.escape(id)+'"]');
    if (!restore && !input?.value) return notify('请先填写本组名额','error');
    const amount=clampPlaceCount(input?.value,20);
    if (!restore) input.value=amount;
    const rawIds=currentGroups().find(group=>group.id===id)?.categoryIds || [];
    const index=getTypeIndex();
    await save(current=>{
      const ids = editableGroupCategoryIds(rawIds,current,index);
      if (restore) {
        const quotas={...current.peerPlaceQuotas};
        for (const key of ids) delete quotas[key];
        return {...current,peerPlaceQuotas:quotas};
      }
      return {...current,peerPlaceQuotas:quotaDifferences(current,Object.fromEntries(ids.map(key=>[key,amount])),index)};
    },
      restore?'本组已恢复方案默认名额':'本组名额已保存');
  }
  async function showManager() {
    if (dialog?.open) return;
    dialog=document.createElement('dialog');
    dialog.className='lj-dialog lj-quota-dialog';dialog.setAttribute('aria-label','附近与下辖名额方案管理');
    const draw=() => {
      const s=settings();
      dialog.innerHTML='<header><h3>附近与下辖名额方案管理</h3><button type="button" class="lj-button" data-quota-close>关闭</button></header>'+
        '<form><label>将当前名额另存为新方案<input required autocomplete="off" aria-label="新方案名称" name="name" placeholder="方案名称"></label><button class="lj-button primary">保存</button></form>'+
        s.peerQuotaProfiles.map(p=>'<section data-profile="'+esc(p.id)+'"><label>个人方案<input aria-label="个人方案名称" value="'+esc(p.name)+'"></label><div>'+
          (p.id===s.peerQuotaScene?'<span>正在使用</span>':'<button class="lj-button" data-profile-action="use">切换使用</button>')+
          '<button class="lj-button" data-profile-action="overwrite">用当前修改覆盖</button><button class="lj-quota-quiet" data-profile-action="rename">重命名</button><button class="lj-quota-delete" data-profile-action="delete">删除</button></div></section>').join('');
    };
    draw();document.body.append(dialog);dialog.showModal();
    dialog.addEventListener('close',()=>{dialog.remove();dialog=null;content.querySelector('[data-quota-manager]')?.focus({preventScroll:true});},{once:true});
    async function edit(action,id,name) {
      if ((action==='create'||action==='rename') && !name?.trim()) return notify('请填写方案名称','error');
      if (await save(current=>editQuotaProfile(current,action,id,name,getTypeIndex(),currentGroups().flatMap(group=>group.categoryIds)),'个人方案已更新')) {
        const top=dialog.scrollTop;draw();dialog.scrollTop=top;
        const row=[...dialog.querySelectorAll('[data-profile]')].find(n=>n.dataset.profile===id);
        (row?.querySelector('input') || dialog.querySelector('[name=name]')).focus({preventScroll:true});
      }
    }
    dialog.addEventListener('submit',e=>{e.preventDefault();void edit('create','personal-'+Array.from(crypto.getRandomValues(new Uint32Array(3)),n=>n.toString(36)).join('-'),new FormData(e.target).get('name'));});
    dialog.addEventListener('click',e=>{
      if(e.target.closest('[data-quota-close]')) return dialog.close();
      const btn=e.target.closest('[data-profile-action]');if(!btn)return;
      const row=btn.closest('[data-profile]');void edit(btn.dataset.profileAction,row.dataset.profile,row.querySelector('input').value);
    });
  }
  content.addEventListener('click',e=>{
    const scene=e.target.closest('[data-quota-scene]');
    if (scene) {
      if (scene.getAttribute('aria-pressed')!=='true') changeField('peerQuotaScene',scene.dataset.quotaScene);
      return;
    }
    const btn=e.target.closest('[data-quota-apply],[data-quota-restore],[data-quota-manager]');
    if(!btn)return;
    if(btn.hasAttribute('data-quota-manager')) {void showManager();return;}
    void applyGroup(btn.dataset.quotaApply || btn.dataset.quotaRestore,btn.hasAttribute('data-quota-restore'));
  });
  let uniformTimer = null, pendingUniformInput = null;
  function flushUniformInput(input) {
    clearTimeout(uniformTimer);
    uniformTimer = null;
    pendingUniformInput = null;
    if (!input) return;
    const value = clampPlaceCount(input.value, 20, settings().peerUniformQuota);
    if (String(value) !== input.value) input.value = value;
    changeField('peerUniformQuota', value);
  }
  content.addEventListener('keydown',e=>{
    if(e.key==='Enter' && e.target.hasAttribute('data-quota-group')) {e.preventDefault();void applyGroup(e.target.dataset.quotaGroup,false);}
    if(e.key==='Enter' && e.target.dataset?.quotaField==='peerUniformQuota') {e.preventDefault();flushUniformInput(e.target);}
  });
  content.addEventListener('input',e=>{
    const input=e.target;
    if (input.value!=='' && input.matches('[data-quota-group], [data-quota-field="peerUniformQuota"]')) {
      const clamped = clampPlaceCount(input.value, 20);
      if (String(clamped) !== input.value.trim()) input.value = clamped;
    }
    if (input.dataset?.quotaField === 'peerUniformQuota') {
      clearTimeout(uniformTimer);
      uniformTimer = null;
      if (input.value.trim() === '') {
        pendingUniformInput = input;
        return;
      }
      pendingUniformInput = input;
      uniformTimer = setTimeout(() => flushUniformInput(input), 420);
    }
  });
  content.addEventListener('focusout',e=>{
    const input = e.target;
    if (input?.dataset?.quotaField === 'peerUniformQuota' && (uniformTimer || input.value.trim() === '')) {
      flushUniformInput(input);
    }
  });
  content.addEventListener('change',e=>{
    const input=e.target,field=input.dataset.quotaField;
    if(!field)return;
    if (field === 'peerUniformQuota') {
      if (document.activeElement === input) {
        clearTimeout(uniformTimer);
        uniformTimer = null;
        pendingUniformInput = input;
        if (input.value.trim() !== '') uniformTimer = setTimeout(() => flushUniformInput(input), 420);
        return;
      }
      flushUniformInput(input);
      return;
    }
    changeField(field, input.value);
  });
  return {
    flush() {
      const target = pendingUniformInput?.isConnected ? pendingUniformInput : content.querySelector('[data-quota-field="peerUniformQuota"]');
      if (uniformTimer || (target && target.value.trim() === '')) flushUniformInput(target);
    },
    destroy() {
      clearTimeout(uniformTimer);
      uniformTimer = null;
      pendingUniformInput = null;
    },
  };
}
