import { BOARD_ADMIN_LEVELS } from '../src/board-region-containers.js';
import { esc } from './dom.js';

const groups = [
  ['现代跨国', ['国家','地区'], ['省','州','一级区'], ['市','都市圈'], ['县','郡','自治领'], ['区','镇','学区']],
  ['古典历史', ['王朝','帝国','汗国'], ['行省','道','路'], ['府','州','藩'], ['郡','县','卫所'], ['坊','乡','市镇']],
  ['奇幻／异界', ['大陆','位面','界域'], ['王国','公国','教国','宗门'], ['领地','伯爵领','封地'], ['城邦','王都','要塞城'], ['城区','聚落','魔法学区']],
  ['科幻／赛博', ['星域','星系','联邦'], ['行星','轨道殖民地'], ['巨型都市','穹顶城'], ['扇区','环区','企业特区'], ['下层区','居住模块']],
];

// LJ60B-REGION-CONTAINER-PICKER: each wording belongs to a level, independently of the other four.
const presets = groups.map(([groupLabel,...tiers]) => tiers.flatMap((names,index) => {
  const level = BOARD_ADMIN_LEVELS[index];
  return names.map(name => ({id:level.id, name, groupLabel, middleLabel:level.label, section:'board', selectable:true}));
}));
export const boardContainerChoices = presets.flat();

export function createContainerPicker(currentId, currentLabel) {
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
      <div class="lj-container-custom"><label>自定义容器称谓<input type="text" data-container-custom aria-label="自定义容器称谓" value="${esc(state.text)}"></label>
        <div><select data-container-level aria-label="自定义称谓层级">${BOARD_ADMIN_LEVELS.map(level =>
          `<option value="${level.id}" ${state.level===level.id?'selected':''}>${esc(level.label)}</option>`).join('')}</select>
          <button type="button" data-container-use ${state.text.trim()?'':'disabled'}>选用</button></div></div>`;
  }
  return {state, option, markup};
}
