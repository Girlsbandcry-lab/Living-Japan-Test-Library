import { esc } from './workbench-shell.js';
import { stagingDestination } from '../src/workbench-staging.js';
import { resolveStagingType } from '../src/workbench-staging-types.js';
import { workbenchTypeChoices } from '../src/workbench-spatial-categories.js';
import { openWorkbenchTypePicker } from './workbench-place-type.js';
import {findWorkbenchReferences,inspectWorkbenchParent} from '../src/workbench-parents.js';
import {isWorkbenchMaterialSlice,workbenchMaterialSubjects} from '../src/workbench-material-staging.js';

const field=(item,key,title,value,attrs='')=>'<label><span class="wb-label">'+title+'</span><input data-stg-id="'+esc(item.id)+'" data-stg-field="'+key+'" value="'+esc(value || '')+'" '+attrs+'></label>';
function options(rows,value) {
  return rows.map(row=>'<option value="'+esc(row.id)+'" '+(value===row.id?'selected':'')+'>'+esc(row.name || row.id)+' · '+esc(row.id)+'</option>').join('');
}
export function stagingCard(item,draft,choices,parents=draft.places || []) {
  const place=item.kind==='PLACE', slice=item.kind==='SLICE', mat=item.kind==='MAT';
  const id=esc(item.id);
  const select=(key,inner)=>'<select data-stg-id="'+id+'" data-stg-field="'+key+'">'+inner+'</select>';
  let target='';
  if(place) {
    const destination=stagingDestination(draft,item,parents);
    const update=destination.existing;
    const status=destination.error || (update?'原位更新既有节点 · '+(update.name || '')+' '+update.id:'另建新节点');
    target='<label class="wb-staging-destination'+(update?' is-update':'')+'"><span class="wb-label">导入方式</span>'+select('destination',
      '<option value="">自动匹配</option>'+
      '<option value="new" '+(item.destination==='new'?'selected':'')+'>另建新节点</option>'+
      (draft.places?.length?'<optgroup label="指定原位更新地点">'+options(draft.places,item.destination)+'</optgroup>':''))+
      '<span class="wb-staging-status" aria-live="polite">'+esc(status)+'</span></label>';
  } else if(slice) {
    target='<label><span class="wb-label">切片归属</span>'+select('scope',['PLACE','TN','EV','IN','EX'].map(ch=>
      '<option value="'+ch+'" '+(ch===(isWorkbenchMaterialSlice(item) ? item.channel : 'PLACE')?'selected':'')+'>'+
      ({PLACE:'地点',TN:'天气与环境',EV:'节庆与活动',IN:'场馆与店铺',EX:'街区与户外'})[ch]+'</option>').join(''))+'</label>';
  } else {
    target='<label><span class="wb-label">所属通道</span>'+select('channel',['TN','IN','EX','EV'].map(ch=>'<option '+(ch===item.channel?'selected':'')+'>'+ch+'</option>').join(''))+'</label>';
  }
  const resolved=resolveStagingType(item,draft,choices);
  const typeName=resolved.type?.name || item.category || item.newTypeName || '选择分类';
  const type='<label><span class="wb-label">地点分类</span><button type="button" class="wb-btn" data-stg-type="'+id+'" aria-haspopup="dialog">'+esc(typeName)+' ▾</button>'+
    (resolved.error?'<span class="wb-help">'+esc(resolved.error)+'</span>':'')+'</label>';
  return '<div class="wb-card wb-staging-card"><div class="wb-staging-heading"><label><input type="checkbox" data-stg-chk="'+id+'" '+(item.checked?'checked':'')+'> '+({PLACE:'地点',SLICE:'专属切片',MAT:'通用词条'})[item.kind]+'</label>'+
    '<button type="button" class="wb-btn wb-btn-danger" data-clear-ready="true" data-stg-del="'+id+'">移除</button></div>'+
    '<div class="wb-grid-2">'+field(item,'name',place?'表面名称':'标题',item.name)+target+'</div>'+
    '<div class="wb-grid-2">'+type+(place?field(item,'parentRef','上级归属',item.parentRef,'list="wb-staging-place-ids"'):field(item,'summary','一句话简介',item.summary))+'</div>'+
    (slice ? (isWorkbenchMaterialSlice(item) ?
      field(item,'subjectRef','所属词条主体',item.subjectRef,'list="wb-staging-subjects-'+esc(item.channel)+'"') :
      field(item,'parentRef','所属地点',item.parentRef || item.targetRef || item.focusId,'list="wb-staging-place-ids"')) : '')+
    (place?
      '<div class="wb-grid-2">'+field(item,'alias','著名别名',item.alias)+field(item,'fullNames','完整激活名',item.fullNames)+'</div>'+
      '<div class="wb-grid-2">'+field(item,'origName','留档原名',item.origName)+field(item,'summary','一句话简介',item.summary)+'</div>':'')+
    (item.newTypeName && !item.chosenType ? '<details class="wb-staging-type-proposal" open><summary>建议分类 · '+esc(item.newTypeName)+'</summary><div class="wb-grid-2">'+
      field(item,'newTypeName','分类名称',item.newTypeName)+'<label><span class="wb-label">分类通道</span>'+select('typeLayer',['IN','EX'].map(ch=>'<option '+(ch===(item.typeLayer || item.channel)?'selected':'')+'>'+ch+'</option>').join(''))+'</label>'+
      field(item,'typeParent','上级分类编号（顶层留空）',item.typeParent)+field(item,'expansionTag','展开归纳签',item.expansionTag)+
      (!item.typeParent ? field(item,'badgeText','图标缩略字（1～3 字）',item.badgeText) : '')+'</div></details>' : '')+
    (mat?'<div class="wb-grid-2">'+field(item,'branch','所属分类目录',item.branch,'list="wb-staging-branches"')+
      field(item,'regionId','适用地区',item.regionId || '@any','list="wb-staging-regions"')+'</div>'+
      (item.channel==='EV' ? field(item,'venues','活动场地',(item.venues || []).join('、')) : '') : '')+
    field(item,'cond',place?'附加切片的触发条件':'触发条件',item.cond)+
    '<label><span class="wb-label">'+(place?'常驻正文':'正文')+'</span><textarea rows="3" data-stg-id="'+id+'" data-stg-field="body">'+esc(item.body || '')+'</textarea></label></div>';
}

export function stagingHints(draft,parents=draft.places || [],pending=[],regionRows=[]) {
  const branches=[...new Set((draft.workbenchMaterials || []).map(item=>item.branch).filter(Boolean))];
  const suggestions=(id,rows)=>'<datalist id="'+id+'">'+rows.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.path || p.name || p.id)+'</option>').join('')+'</datalist>';
  const offered=pending.filter(row=>row.kind==='PLACE' && row.name && !findWorkbenchReferences(parents,row.name).length)
    .map(row=>({id:row.name,name:row.name+'（本批新建）'}));
  const subjects=workbenchMaterialSubjects(draft);
  return suggestions('wb-staging-place-ids',[...parents,...offered])+
    suggestions('wb-staging-slice-hosts',[...parents,...offered,...subjects,...pending.filter(row=>row.kind==='MAT').map(row=>({id:row.name,name:row.name}))])+
    suggestions('wb-staging-regions',[{id:'@any',name:'通用·不限地域'},...regionRows])+
    ['TN','EV','IN','EX'].map(ch=>suggestions('wb-staging-subjects-'+ch,[...subjects.filter(s=>s.ch===ch),
      ...pending.filter(row=>row.kind==='MAT' && row.channel===ch).map(row=>({id:row.name,name:'本批新建'}))])).join('')+
    suggestions('wb-staging-branches',branches.map(id=>({id})));
}

export function bindWorkbenchParentReview(input,owner,key,parents,pending,onChange) {
  function review(commit) {
    const {value,error}=inspectWorkbenchParent(input.value.trim(),parents,pending.filter(row=>row!==owner));
    input.setCustomValidity(error || '');
    input.setAttribute('aria-invalid',String(Boolean(error)));
    input.title=error || '';
    if (commit && error) input.reportValidity();
    if (commit && !error && input.value!==value) {
      owner[key]=input.value=value;
      onChange();
    }
  }
  review(false);
  input.addEventListener('input',()=>review(false));
  input.addEventListener('change',()=>review(true));
}
export function bindStagingTypePicker(host,trigger,item,draft,refresh,bridge) {
  const current=resolveStagingType(item,draft,workbenchTypeChoices(draft,bridge)).type;
  openWorkbenchTypePicker({host,trigger,draft,bridge,
    currentId:current?.id,currentLabel:current?.name || item.category,
    onPick(row){item.chosenType={id:row.id,name:row.name};item.category=row.name;refresh();}});
}
