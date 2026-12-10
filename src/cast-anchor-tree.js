import {stripEjsTemplates} from './sub-api-text.js';
// LJ-2.4: The roster and its place tree are the editable, round-trippable anchor entry.
export const ANCHOR_ROSTER_PREFIX = '角色名册：';

// Quote only values that would otherwise become part of the tree's punctuation.
function field(value, reserved) {
  const text = stripEjsTemplates(value);
  return /["\\\r\n]|^\s|\s$/u.test(text) || reserved.test(text) ? JSON.stringify(text) : text;
}

function readField(value) {
  const text = value.trim();
  if (text.startsWith('"')) {
    try { return JSON.parse(text); } catch { /* Keep manually typed text intact. */ }
  }
  return text;
}

function splitFields(text, delimiter, maxCuts = Infinity) {
  const result = [];
  let start = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    if (quoted && text[i] === '\\') { i++; continue; }
    if (text[i] === '"') quoted = !quoted;
    if (!quoted && text.startsWith(delimiter, i)) {
      result.push(text.slice(start, i));
      i += delimiter.length - 1;
      start = i + 1;
      if (result.length === maxCuts) break;
    }
  }
  result.push(text.slice(start));
  return result;
}

function splitMeta(text) {
  const [label, meta] = splitFields(text.trim(), '（', 1);
  return [label, meta?.endsWith('）') ? splitFields(meta.slice(0, -1), '｜') : []];
}

function rosterLabel(person) {
  const aliases = Array.isArray(person.aliases) ? person.aliases : String(person.aliases || '').split(/\s*[,，、/／]\s*/u);
  const notes = [];
  const names = aliases.filter(alias => String(alias ?? '').trim());
  if (names.length) notes.push('简称：' + names.map(alias => field(alias, /[、，｜]/u)).join('，'));
  if (person.isPlayerPersona) notes.push('玩家角色');
  return field(person.name, /[、（]/u) + (notes.length ? '（' + notes.join('｜') + '）' : '');
}

function rosterRefs(people) {
  const counts = new Map();
  for (const {name} of people) counts.set(name, (counts.get(name) || 0) + 1);
  return people.map(({name}, i) => field(name, /[〔［；]/u) + (counts.get(name) > 1 ? '〔' + (i + 1) + '〕' : ''));
}

function addSlot(root, person, label, slot) {
  const path = stripEjsTemplates(slot?.path);
  if (!path.trim()) return;
  let node = root;
  for (const part of path.split('·')) {
    if (!node.children.has(part)) node.children.set(part, {children: new Map(), entries: []});
    node = node.children.get(part);
  }
  if (slot.placeHint && !node.placeHint) node.placeHint = slot.placeHint;
  node.entries.push({person, label, note: slot.note || '', storyName: slot.storyName || ''});
}

function nodeCaption(node) {
  const {entries} = node;
  const info = node.placeHint ? [field(node.placeHint, /｜|——|^故事称呼\d*：/u)] : [];
  const stories = new Set(entries.map(e => e.storyName));
  if (stories.size === 1 && entries[0].storyName) {
    info.push('故事称呼：' + field(entries[0].storyName, /｜|——/u));
  } else if (stories.size > 1) {
    entries.forEach(({storyName}, i) => {
      if (storyName) info.push('故事称呼' + (i + 1) + '：' + field(storyName, /｜|——/u));
    });
  }
  const meta = info.length ? '（' + info.join('｜') + '）' : '';
  const assignments = entries.map(({person, label, note}) => person + '［' + label + (note ? '：' + field(note, /；/u) : '') + '］');
  return meta + (assignments.length ? ' —— ' + assignments.join('；') : '');
}

function writeBranches(lines, children, depth) {
  for (const [firstName, firstNode] of children) {
    const names = [field(firstName, /（|——/u)];
    let node = firstNode;
    while (!node.entries.length && node.children.size === 1) {
      const [name, child] = node.children.entries().next().value;
      names.push(field(name, /（|——/u));
      node = child;
    }
    lines.push('  '.repeat(depth) + '· ' + names.join('·') + nodeCaption(node));
    writeBranches(lines, node.children, depth + 1);
  }
}

export function writeAnchorTree(people) {
  if (!people.length) return '';
  const lines = [ANCHOR_ROSTER_PREFIX + people.map(rosterLabel).join('、')];
  const root = {children: new Map()};
  const refs = rosterRefs(people);
  people.forEach((person, index) => {
    for (const [key, label] of [['home', '住处'], ['school', '学校'], ['work', '工作']]) {
      addSlot(root, refs[index], label, person[key]);
    }
    const hangouts = (person.hangouts || []).filter(slot => String(slot?.path ?? '').trim());
    hangouts.forEach((slot, i) => addSlot(root, refs[index], hangouts.length > 1 ? '常去' + (i + 1) : '常去', slot));
  });
  writeBranches(lines, root.children, 0);
  return lines.join('\n');
}

function readPerson(text) {
  const [name, meta] = splitMeta(text);
  const person = {name: readField(name), home: null, school: null, work: null, hangouts: []};
  for (const part of meta) {
    if (part === '玩家角色') person.isPlayerPersona = true;
    else if (part.startsWith('简称：')) person.aliases = splitFields(part.slice(3), '，').map(readField);
  }
  return person;
}

function readNodeMeta(parts) {
  let placeHint = '';
  const stories = new Map();
  for (const part of parts) {
    const story = /^故事称呼(\d*)：(.*)$/u.exec(part);
    if (story) stories.set(Number(story[1]), readField(story[2]));
    else if (part) placeHint = readField(part);
  }
  return {placeHint, stories};
}

export function readAnchorTree(lines) {
  const people = splitFields(lines[0].slice(ANCHOR_ROSTER_PREFIX.length), '、').filter(Boolean).map(readPerson);
  const refs = new Map(rosterRefs(people).map((ref, i) => [ref, people[i]]));
  const parents = [];
  for (const line of lines.slice(1)) {
    const row = /^( *)·\s(.*)$/u.exec(line);
    if (!row) continue;
    const depth = row[1].length / 2;
    if (!Number.isInteger(depth) || depth > parents.length) continue;
    const [left, right = ''] = splitFields(row[2], '——', 1);
    const [names, meta] = splitMeta(left);
    const segments = splitFields(names, '·').map(readField);
    parents.length = depth;
    const path = [...parents.slice(-1), ...segments].join('·');
    parents.push(path);
    const {placeHint, stories} = readNodeMeta(meta);
    splitFields(right, '；').forEach((assignment, i) => {
      const [ref, bracket] = splitFields(assignment.trim(), '［', 1);
      const person = refs.get(ref);
      if (!person || !bracket?.endsWith('］')) return;
      const [label, rawNote = ''] = splitFields(bracket.slice(0, -1), '：', 1);
      const storyName = stories.get(i + 1) ?? stories.get(0);
      const slot = {path, note: readField(rawNote), placeHint, ...(storyName ? {storyName} : {})};
      const kind = {'住处': 'home', '学校': 'school', '工作': 'work', '兼职': 'work'}[label];
      if (kind) person[kind] = slot;
      else if (/^常去\d*$/u.test(label)) {
        const index = Number(label.slice(2));
        if (index > 0) person.hangouts[index - 1] = slot;
        else person.hangouts.push(slot);
      }
    });
  }
  for (const person of people) person.hangouts = person.hangouts.filter(Boolean);
  return people;
}
