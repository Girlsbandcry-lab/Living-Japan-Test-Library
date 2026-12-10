import {drawMapPointIcon,mapPointIconId} from '../src/map-point-icons.js';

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
    if (!seen.has(id)) {
      ctx.clearRect(0,0,48,48);
      drawMapPointIcon(ctx,id,24,24,48,'black');
      host.style.setProperty('--lj-type-icon-'+id,'url("'+canvas.toDataURL('image/png')+'")');
      seen.add(id);
    }
    return '<span aria-hidden="true" class="lj-type-option-icon" data-type-icon="'+id+'" style="--lj-type-icon:var(--lj-type-icon-'+id+')"></span>';
  };
}
