import { esc } from './workbench-shell.js';
import { stagingDestination } from '../src/workbench-staging.js';
import { resolveStagingType, stagingPlaceChoices, stagingContainerChoices } from '../src/workbench-staging-types.js';
import { allowsBoardRegionContainers } from '../src/board-region-containers.js';
import { openPlaceTypePicker } from './place-type-picker.js';

const field=(item,key,title,value,attrs='')=>'<label><span class="wb-label">'+title+'</span><input data-stg-id="'+esc(item.id)+'" data-stg-field="'+key+'" value="'+esc(value || '')+'" '+attrs+'></label>';
function options(rows,value) {
  return rows.map(row=>'<option value="'+esc(row.id)+'" '+(value===row.id?'selected':'')+'>'+esc(row.name || row.id)+' · '+esc(row.id)+'</option>').join('');
}
export function stagingCard(item,draft) {
  const place=item.kind==='PLACE', slice=item.kind==='SLICE', mat=item.kind==='MAT';
  const id=esc(item.id);
  const select=(key,inner)=>'<select data-stg-id="'+id+'" data-stg-field="'+key+'">'+inner+'</select>';
  let target='';
  if(place) {
    const destination=stagingDestination(draft,item);
    const update=destination.existing;
    const status=destination.error || (update?'原位更新既有节点 · '+(update.name || '')+' '+update.id:'另建新节点');
    target='<label class="wb-staging-destination'+(update?' is-update':'')+'"><span class="wb-label">导入方式</span>'+select('destination',
      '<option value="">自动匹配</option>'+
      '<option value="new" '+(item.destination==='new'?'selected':'')+'>另建新节点</option>'+
      (draft.places?.length?'<optgroup label="指定原位更新地点">'+options(draft.places,item.destination)+'</optgroup>':''))+
      '<span class="wb-staging-status" aria-live="polite">'+esc(status)+'</span></label>';
  } else if(slice) {
    target=field(item,'parentRef','追加到地点',item.parentRef || item.targetRef || item.focusId,'list="wb-staging-place-ids"');
  } else {
    target='<label><span class="wb-label">所属通道</span>'+select('channel',['TN','IN','EX','EV'].map(ch=>'<option '+(ch===item.channel?'selected':'')+'>'+ch+'</option>').join(''))+'</label>';
  }
  const resolved=resolveStagingType(item,draft);
  const typeName=resolved.type?.name || item.category || '选择细分类';
  const type='<label><span class="wb-label">地点分类</span><button type="button" class="wb-btn" data-stg-type="'+id+'" aria-haspopup="dialog">'+esc(typeName)+' ▾</button>'+
    (resolved.error?'<span class="wb-help">'+esc(resolved.error)+'</span>':'')+'</label>';
  return '<div class="wb-card wb-staging-card"><div class="wb-staging-heading"><label><input type="checkbox" data-stg-chk="'+id+'" '+(item.checked?'checked':'')+'> '+({PLACE:'地点',SLICE:'专属切片',MAT:'通用词条'})[item.kind]+'</label>'+
    '<button type="button" class="wb-btn wb-btn-danger" data-clear-ready="true" data-stg-del="'+id+'">移除</button></div>'+
    '<div class="wb-grid-2">'+field(item,'name',place?'表面名称':'标题',item.name)+target+'</div>'+
    '<div class="wb-grid-2">'+type+(place?field(item,'parentRef','上级归属',item.parentRef,'list="wb-staging-place-ids"'):field(item,'summary','一句话简介',item.summary))+'</div>'+
    (place?
      '<div class="wb-grid-2">'+field(item,'alias','著名别名',item.alias)+field(item,'fullNames','完整激活名',item.fullNames)+'</div>'+
      '<div class="wb-grid-2">'+field(item,'origName','留档原名',item.origName)+field(item,'summary','一句话简介',item.summary)+'</div>':'')+
    (mat?'<div class="wb-grid-2">'+field(item,'branch','支系归档名',item.branch,'list="wb-staging-branches"')+
      field(item,'venues','活动场地',(item.venues || []).join('、'))+'</div>':'')+
    field(item,'cond',place?'附加切片的触发条件':'触发条件',item.cond)+
    '<label><span class="wb-label">'+(place?'常驻正文':'正文')+'</span><textarea rows="3" data-stg-id="'+id+'" data-stg-field="body">'+esc(item.body || '')+'</textarea></label></div>';
}

export function stagingHints(draft) {
  const branches=[...new Set((draft.workbenchMaterials || []).map(item=>item.branch).filter(Boolean))];
  return '<datalist id="wb-staging-place-ids">'+(draft.places || []).map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name || p.id)+'</option>').join('')+'</datalist>'+
    '<datalist id="wb-staging-branches">'+branches.map(name=>'<option value="'+esc(name)+'"></option>').join('')+'</datalist>';
}
export function bindStagingTypePicker(host,trigger,item,draft,refresh) {
  const current=resolveStagingType(item,draft).type;
  openPlaceTypePicker({host,trigger,choices:allowsBoardRegionContainers(draft)?stagingContainerChoices:stagingPlaceChoices,
    currentId:current?.id,currentLabel:current?.name || item.category,
    onPick(row){item.chosenType={id:row.id,name:row.name};item.category=row.name;refresh();}});
}
