import { clampPlaceCount, expansionCountLimits, normalizePlaceExpansion, summaryLimits } from '../src/place-expansion-options.js';

const choices = {
  currentSummary: [['withoutBody','仅无常驻正文时显示（默认）'],['always','始终显示'],['off','不显示']],
  members: [['all','列出全部下辖场所与点位（默认）'],['areas','仅街区与园区展开，楼宇车站商场不列'],['off','不列出下辖地点']],
};
// LJ-R30-SCOPE-CONTROLS: use the same scopes and limits in settings and the generated lists.
const hints = {
  outerAreaEnabled: '同时带出更外一层的大商圈或广域生活圈',
  grandparentPeersEnabled: '列出与上级区域相邻的同层生活圈',
  parentPeersEnabled: '列出与所属片区相邻的同层街区',
  peers: '列出当前焦点同楼或同片区周边的其他场所',
  containerPeers: '普通店铺默认列附近。开启后，直接命中街区、车站或商场时也列出其同级周边',
  memberSceneQuotas: '开启后，按下方「附近与下辖地点分类名额」的场景设置分配各类数量，「每类最多」停用',
  memberPerCategory: '已改由「按当前场景分配名额」控制。关闭该开关后恢复每类上限',
  onlyIntroducedOrFavorite: '包含带一句话介绍、常驻正文、有效专属词条或 ★ 收藏的地点。筛后为 0 处时收起该栏',
  showOmitted: '该栏已列出至少 1 处地点，还有合格候选因名额未列完时才提示',
  includeAdultPlaces: '关闭即不出现。开启后可在下方「附近与下辖地点分类名额」选择按当前方案或夜场多出',
};
export function syncExpansionCount(input, content, current, commit = false) {
  const field = input.dataset.placeExpansion;
  if (!(field in expansionCountLimits)) return;
  if (!commit && input.value === '') return;
  const values = normalizePlaceExpansion({...current, [field]: clampPlaceCount(input.value, expansionCountLimits[field], current[field])});
  input.value = String(values[field]);
  for (const [summary, limit] of Object.entries(summaryLimits)) {
    if (field !== limit) continue;
    const linked = content.querySelector('[data-place-expansion="' + summary + '"]');
    linked.max = String(Math.min(expansionCountLimits[summary],values[limit]));
    linked.value = String(values[summary]);
  }
  return values;
}

export function placeExpansionCard(settings,row,open) {
  const v=normalizePlaceExpansion(settings.placeExpansion);
  const select=(key,title)=>`<select data-place-expansion="${key}" aria-label="${title}">${choices[key].map(([id,label])=>`<option value="${id}" ${id===v[key]?'selected':''}>${label}</option>`).join('')}</select>`;
  const num=(key,title)=>{
    const limit=v[summaryLimits[key]] ?? Infinity;
    const label=title==='附近最多'?'<span class="lj-expand-wide-word">附近</span>最多':
      title==='其中附介绍'?'<span class="lj-expand-wide-word">其中</span>附介绍':title;
    const locked = key === 'memberPerCategory' && v.memberSceneQuotas;
    return `<label${locked ? ` title="${hints.memberPerCategory}"` : ''}><span>${label}</span><input${locked ? ' disabled' : ''} type="number" aria-label="${title}" min="0" max="${Math.min(expansionCountLimits[key],limit)}" step="1" inputmode="numeric" data-place-expansion="${key}" value="${v[key]}">处</label>`;
  };
  const check=(key,title,checked,tone='scope')=>`<label class="lj-expand-toggle"${hints[key] ? ` title="${hints[key]}"` : ''} data-expansion-tone="${tone}"><input type="checkbox" role="switch" data-place-expansion="${key}" ${checked?'checked':''}><span>${title}</span></label>`;
  const line=(title,...groups)=>row(title,`<div class="lj-expand-fields">${groups.map(group=>`<div>${group}</div>`).join('')}</div>`,'');
  const upper=(key,title,peerTitle,extra='')=>line(title,
    check(key+'Enabled','显示本层',v[key+'Enabled'])+check(key+'Summary','附本层介绍',v[key+'Summary'],'intro')+extra,
    check(key+'PeersEnabled',peerTitle,v[key+'PeersEnabled'],'peers')+
      num(key+'PeerLimit','附近最多')+num(key+'PeerSummaries','其中附介绍'));
  return `<details class="lj-settings-fold-card lj-expansion-card" data-settings-card="expansion" ${open?'open':''}><summary class="lj-settings-fold-summary"><span class="lj-fold-title"><strong>周边与下辖地点展开</strong></span><span class="lj-fold-badge">附近 ${v.peers?v.peerLimit:0}·下辖 ${v.members==='off'?0:v.memberLimit}</span></summary>`+
    upper('grandparent','上级区域与附近区域','列出附近区域',check('outerAreaEnabled','附周边大圈',v.outerAreaEnabled))+
    upper('parent','所属片区与附近片区','列出附近片区')+
    line('命中地点及其附近场所','<label>本处介绍'+select('currentSummary','本处一句话介绍')+'</label>',
      check('peers','列出附近场所',v.peers,'peers')+num('peerLimit','附近最多')+num('peerSummaries','其中附介绍')+
      check('containerPeers','街区、车站与商场也列附近',v.containerPeers,'peers'))+
    line('下辖地点',select('members','列出下辖地点')+check('memberSceneQuotas','按当前场景分配名额',v.memberSceneQuotas,'peers'),
      num('memberPerCategory','每类最多')+num('memberLimit','总数')+num('memberSummaries','其中附介绍'))+
    line('名录筛选范围',check('onlyIntroducedOrFavorite','只列有介绍或已收藏的对象',v.onlyIntroducedOrFavorite,'intro')+
      check('showOmitted','名额未列全时附省略提示',v.showOmitted,'peers')+check('includeAdultPlaces','允许出现成人场所',settings.adultPlacesMode!=='hidden'))+
    '<div class="lj-expand-preview"><button type="button" class="lj-quota-quiet" data-expansion-preview>查看当前聊天预览 →</button></div></details>';
}
