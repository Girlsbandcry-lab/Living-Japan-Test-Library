import {drawMapPointIcon,mapPointIconId} from '../src/map-point-icons.js';
import {badgeLetters,checkedBadgeText,spatialBadgeGraphic} from '../src/spatial-category-badge.js';

const images = new Map();
export function spatialBadgeImage(doc,iconId) {
  if (!spatialBadgeGraphic(iconId)) return '';
  if (!images.has(iconId)) {
    const canvas=doc.createElement('canvas');
    canvas.width=canvas.height=64;
    const ctx=canvas.getContext('2d');
    if (!ctx) return '';
    drawMapPointIcon(ctx,iconId,32,32,64);
    images.set(iconId,canvas.toDataURL('image/png'));
  }
  return '<img width="20" height="20" aria-hidden="true" alt="" data-type-icon="'+iconId+'" src="'+images.get(iconId)+'">';
}

export function bindSpatialBadgeField(form,canEdit) {
  const {badgeText,name}=form.elements;
  function update() {
    badgeText.disabled = !canEdit();
    badgeText.closest('label').hidden = badgeText.disabled;
    badgeText.placeholder = badgeLetters(name.value,'自动取字');
  }
  form.addEventListener('change',update);
  name.addEventListener('input',update);
  update();
  return () => badgeText.disabled ? undefined : checkedBadgeText(badgeText.value);
}

// LJ-R61D-ICONS: paint each shared map symbol once and tint it with the picker theme.
export function createPlaceTypeIcon(doc, host, choices = []) {
  const canvas=doc.createElement('canvas');
  canvas.width=canvas.height=48;
  const ctx=canvas.getContext?.('2d');
  const seen=new Set();
  const index={byId:new Map(choices.map(row=>[row.id,row]))};
  return typeId=>{
    if (!ctx) return '';
    const id=mapPointIconId({typeId},index);
    const stamp=spatialBadgeImage(doc,id);
    if(stamp) return stamp;
    if (!seen.has(id)) {
      ctx.clearRect(0,0,48,48);
      drawMapPointIcon(ctx,id,24,24,48,'black');
      host.style.setProperty('--lj-type-icon-'+id,'url("'+canvas.toDataURL('image/png')+'")');
      seen.add(id);
    }
    return '<span aria-hidden="true" class="lj-type-option-icon" data-type-icon="'+id+'" style="--lj-type-icon:var(--lj-type-icon-'+id+')"></span>';
  };
}
