import {stripReasoningBlocks} from './sub-api-client.js';
import {parseCastLines,parseLatestCastFromText} from './cast-tag-parser.js';
import {foldSmartKey} from './smart-name-folding.js';

const relations = new Set(['同场','邻近','远距','隔绝']);
const keyOf = name => foldSmartKey(name,{compactSpaces:true});
const optional = text => !text || /^(?:无|[-—])$/u.test(text) ? '' : text;

function activeRoster(names, aliases) {
  if (!names) return null;
  const roster = new Map(), nicknames = new Map();
  function nickname(alias, name) {
    const key = keyOf(alias);
    if (key) nicknames.set(key,!nicknames.has(key) || nicknames.get(key) === name ? name : '');
  }
  for (const person of names) {
    const name = typeof person === 'string' ? person : person?.name;
    if (!name) continue;
    roster.set(keyOf(name),name);
    for (const alias of person.aliases || []) nickname(alias,name);
  }
  for (const [alias,full] of aliases || []) {
    const name = roster.get(keyOf(full));
    if (name) nickname(alias,name);
  }
  for (const [key,name] of nicknames) if (name && !roster.has(key)) roster.set(key,name);
  return roster;
}

function updateRow(line) {
  const cells = line.split(/\s*[|｜丨]\s*/u);
  if (cells.length < 5 || cells.length > 6 || !relations.has(cells[2])) return null;
  const [character,place,relation,status,nextPlan,task] = cells;
  const [row] = parseCastLines([character,place,status].join(' | '));
  if (!row || !place) return null;
  if (relation !== '同场' && row.isPresent) {
    Object.assign(row,{rawPlace:'位置未明',placePath:'位置未明',isUnknown:true});
  }
  const personalTask = optional(task);
  return {...row,isPresent:relation === '同场',isUnknown:relation !== '同场' && row.isUnknown,
    relation,nextPlan:optional(nextPlan),personalTask,taskCompleted:personalTask.includes('[幕后完成]')};
}

function legacyRows(text) {
  if (!/<\/ljworld_cast\s*>/iu.test(text) && !/===\s*END\s*===/iu.test(text)) {
    throw new Error('副接口角色定位回复未完整收尾');
  }
  const rows = parseLatestCastFromText(text);
  if (rows.length) return rows;
  return parseCastLines(text.replace(/===\s*(?:CAST|LJWORLD_CAST)\s*===/giu,'').split(/===\s*END\s*===/iu)[0]);
}

export function parseCastStateUpdate(rawText, {activeNames, aliases} = {}) {
  const text = stripReasoningBlocks(rawText);
  if (!text) throw new Error('副接口返回了空内容');
  const roster = activeRoster(activeNames,aliases);
  const rowsByName = new Map(), resting = new Set();
  let rows, restLine = false;
  if (text.includes('[CAST_STATE_UPDATE]')) {
    const body = /\[CAST_STATE_UPDATE\]([\s\S]*?)\[\/CAST_STATE_UPDATE\]/u.exec(text)?.[1];
    if (body === undefined) throw new Error('副接口角色定位回复未完整收尾');
    rows = [];
    for (const raw of body.split(/\r?\n/u)) {
      const line = raw.trim();
      const list = /^RESTING\s*[:：]\s*(.*)$/iu.exec(line);
      if (list) {
        restLine = true;
        for (const name of list[1].split(/\s*[,，、;；|｜]\s*/u).map(s=>s.trim()).filter(optional)) {
          resting.add(roster?.get(keyOf(name)) || name);
        }
      } else {
        const row = updateRow(line);
        if (row) rows.push(row);
      }
    }
  } else {
    rows = legacyRows(text);
  }
  for (const row of rows) {
    const name = roster ? roster.get(keyOf(row.name)) : row.name;
    if (!name) continue;
    const key = keyOf(name);
    if (rowsByName.size < 8 || rowsByName.has(key)) rowsByName.set(key,{...row,name});
    resting.delete(name);
  }
  if (!rowsByName.size && !restLine) throw new Error('副接口未提取出有效的角色位置记录');
  return {rows:[...rowsByName.values()],restingNames:[...resting]};
}

export function parseSubApiCastReply(rawText, options) {
  return parseCastStateUpdate(rawText,options).rows;
}
