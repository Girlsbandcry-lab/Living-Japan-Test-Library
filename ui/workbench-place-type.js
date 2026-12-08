import { PLACE_EDIT_TYPES, placeEditPermissions } from '../src/place-edits.js';
import { isOfficialPlaceNumber } from '../src/place-numbers.js';
import { placeTypeChoices } from '../src/place-type-choices.js';
import { openPlaceTypePicker } from './place-type-picker.js';
import { esc } from './dom.js';

const choices = placeTypeChoices(PLACE_EDIT_TYPES);
export function workbenchPlaceTypeMarkup(node) {
  const official=isOfficialPlaceNumber(node.id);
  return `<div><span class="wb-label">V3.2 地点细分类</span>
    <button type="button" class="wb-btn" data-wb-type-pick aria-haspopup="dialog" ${official?'disabled':''}>${esc(node.type || '选择细分类')} ▾</button>
    ${official ? '<button type="button" class="wb-btn" data-wb-type-restore hidden>恢复内置默认</button>' : ''}</div>`;
}

export function bindWorkbenchPlaceType({host,node,bridge,onChange}) {
  const trigger=host.querySelector('[data-wb-type-pick]');
  if(!trigger)return;
  const restore=host.querySelector('[data-wb-type-restore]');
  let builtin=null;
  if(restore) {
    Promise.resolve().then(()=>bridge.catalog.resolveBuiltin(node.id)).then(row=>{
      if(!trigger.isConnected)return;
      builtin=row;
      const locked=!row || !placeEditPermissions(row).structure;
      trigger.disabled=locked;
      trigger.textContent=(node.type || row?.displayType || row?.type || '官方地点未找到')+(locked?'':' ▾');
      restore.hidden=locked || !(Object.hasOwn(node,'type') || Object.hasOwn(node,'typeId'));
    }).catch(()=>{if(trigger.isConnected)trigger.title='读取官方地点失败，重新打开此点可重试';});
    restore.addEventListener('click',()=>{
      if(trigger.disabled)return;
      delete node.type;
      delete node.typeId;
      onChange();
    });
  }
  trigger.addEventListener('click',()=>{
    if(trigger.disabled)return;
    const currentId=node.typeId || (!Object.hasOwn(node,'type') && (builtin?.typeId || builtin?.typePathIds?.at(-1)));
    openPlaceTypePicker({host,trigger,choices,currentId,currentLabel:node.type || builtin?.type,onPick(row) {
      node.typeId=row.id;
      node.type=row.name;
      onChange();
    }});
  });
}
