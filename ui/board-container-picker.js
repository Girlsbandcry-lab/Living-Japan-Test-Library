import { BOARD_ADMIN_LEVELS, BOARD_CONTAINER_WORD_GROUPS as groups } from '../src/board-region-containers.js';
import { esc } from './dom.js';

// LJ60B-REGION-CONTAINER-PICKER: each wording belongs to a level, independently of the other four.
const presets = groups.map(([groupLabel,...tiers]) => tiers.flatMap((names,index) => {
  const level = BOARD_ADMIN_LEVELS[index];
  return names.map(name => ({id:level.id, name, groupLabel, middleLabel:level.label, section:'board', selectable:true}));
}));
export const boardContainerChoices = presets.flat();

export function createContainerPicker(currentId, currentLabel, local=false) {
  const group = presets.findIndex(rows => rows.some(row => row.id===currentId && row.name===currentLabel));
  const currentLevel=BOARD_ADMIN_LEVELS.find(level=>level.id===currentId);
  const state = {group:Math.max(0,group), level:currentId || BOARD_ADMIN_LEVELS[0].id,
    text:group<0 && currentLevel && currentLabel!==currentLevel.label ? currentLabel || '' : ''};

  function option(row, path='') {
    const selected = row.id===currentId && row.name===currentLabel;
    return `<button type="button" data-container-id="${esc(row.id)}" data-container-name="${esc(row.name)}" aria-pressed="${selected}"><span>${esc(row.name)}${path ? `<small>${esc(path)}</small>` : ''}</span></button>`;
  }

  function markup() {
    const rows = presets[state.group];
    return `<div class="lj-container-groups" aria-label="称谓分组">${groups.map(([label],index) =>
      `<button type="button" data-container-group="${index}" aria-pressed="${state.group===index}">${label}</button>`).join('')}</div>
      <div class="lj-container-tiers">${BOARD_ADMIN_LEVELS.map(level =>
        `<div class="lj-container-tier">${option({id:level.id,name:level.label})}<div>${rows.filter(row=>row.id===level.id).map(row=>option(row)).join('')}</div></div>`).join('')}</div>
      <div class="lj-container-custom"><label>自定义容器称谓<input type="text" data-container-custom aria-label="自定义容器称谓"${local?' placeholder="自定时必填"':''} value="${esc(state.text)}"></label>
        <div><select data-container-level aria-label="自定义称谓层级">${BOARD_ADMIN_LEVELS.map(level =>
          `<option value="${level.id}" ${state.level===level.id?'selected':''}>${esc(level.label)}</option>`).join('')}</select>
          <button type="button" data-container-use ${state.text.trim()?'':'disabled'}>选用</button></div></div>`;
  }
  return {state, option, markup};
}
