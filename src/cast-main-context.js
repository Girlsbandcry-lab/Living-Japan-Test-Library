import { stripEjsTemplates } from './sub-api-text.js';
import { castNarrative } from './cast-offstage-schedule.js';
import { foldSmartKey } from './smart-name-folding.js';

const intentNote = '注：角色的下一步打算仅为其原本的待定意向，并非既成事实，请根据当场互动自然决定是否发生或被打断。';
const privateStatus = /\[幕后完成\]|个人事项|下一步|心(?:里|中|底|想|说|声|知|事)|内心|暗(?:地|自|想|中|藏|忖)|默(?:想|念)|脑海|思忖|腹诽|盘算|谋划|密谋|秘密|瞒着|私下|不为人知|无人知晓|没.{0,4}告诉|不敢说|猜测|觉得|相信|担心|害怕|惦记|暗恋|揣测|渴望|琢磨|思考|思索|忐忑|准备着|不想让|希望|决定|打算|准备(?:明|次|去|找|等|把|动身)|计划|想(?:要|着|起|去)|明天要|下次要/u;
const unrealized = /心想|心里|想象|打算|如果|要是|假如|假设|幻想|梦见|回忆|记得|想起|忆起|昨天|昨日|上次|从前|据说|听说|提起|提到|说起|没(?:有|碰|见|接|收|遇|联|找)|并未|尚未|还未|不会|也许|或许|可能|明天|下周|希望|将要|准备|想要|想去|想给|想和|想着|要不要|会不会|未接|未读|草稿|未发送|没发出|未送达|没有送达|无人接听|尚未接通|发不出去|稍后/u;
const remoteWords = /电话|短信|消息|通话|邮件|来信|私信|联络|微信|来电|讯息|回信|回音|通讯器/u;
const key = s => foldSmartKey(String(s || ''),{compactSpaces:true});
const quotePattern = /“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|"[^"\n]*(?:"|$)/gu;
const escapeRegex = s => s.replace(/[.*+?^$\[\]{}()|\\]/gu,'\\$&');

function inline(value) {
  return stripEjsTemplates(value).split(/<\/?[\p{L}_!]|\{\{|\[(?:CAST_|\/?B[12]\b)/u,1)[0]
    .replace(/[<>{}|\r\n]/gu,' ').replace(/\s+/gu,' ').trim();
}

function outwardStatus(value) {
  const clauses = [];
  for (const sentence of inline(value).split(/[。；;]/u)) {
    for (const part of sentence.split(/[，,]/u)) {
      if (privateStatus.test(part)) break;
      if (part.trim()) clauses.push(part.trim());
    }
  }
  return clauses.join('，');
}

function placeOf(row, scene) {
  if (!row) return '';
  if (row.isPresent || row.relation === '同场') return inline(scene?.location || row.lastSeenPlace || '同场');
  if (row.isUnknown) return '';
  return inline(row.placePath || row.rawPath || row.rawPlace);
}

function rosterIndex(rows, roster, perspectiveNames, includePlayerPerspective) {
  const people = new Map(), aliases = new Map();
  const perspective = new Set(['我','主角','主视角人物',...perspectiveNames].filter(Boolean));
  for (const person of roster) if (includePlayerPerspective && person.isPlayerPersona) {
    for (const name of [person.name,...(person.aliases || [])]) perspective.add(name);
  }
  const canonical = new Set(rows.map(row=>key(row.name)));
  const profiles = new Map(roster.map(p=>[key(p.name),p]));
  for (const row of rows) {
    const name = key(row.name);
    if (!name || people.has(name)) continue;
    const role = profiles.get(name);
    const nicknames = [...new Set([...(row.aliases || []),...(role?.aliases || [])])];
    const token = '@'+people.size+'@';
    const person = {row,name:row.name,token,perspective:perspective.has(row.name)};
    people.set(name,person);
    aliases.set(row.name,person);
    for (const alias of nicknames) {
      if (!alias || canonical.has(key(alias))) continue;
      const other = aliases.get(alias);
      aliases.set(alias,other === undefined || other === person ? person : null);
    }
  }
  const words = new Map();
  for (const member of roster) for (const name of [member.name,...(member.aliases || [])]) {
    if (name) words.set(name,'@其他@');
  }
  for (const [name,person] of aliases) words.set(name,person ? person.token : '@其他@');
  for (const person of people.values()) {
    person.perspective ||= [...perspective].some(name=>aliases.get(name)===person);
    if (person.perspective) {
      for (const [name,owner] of aliases) if (owner===person) words.set(name,'@主@');
    }
  }
  for (const name of perspective) if (aliases.get(name)!==null) words.set(name,'@主@');
  const pattern = new RegExp([...words.keys()].filter(Boolean).sort((a,b)=>b.length-a.length).map(escapeRegex).join('|'),'gu');
  const label = text => castNarrative(stripEjsTemplates(text)).replace(quotePattern,' ').replace(/@/gu,'＠').replace(pattern,name=>words.get(name));
  return {people,aliases,label};
}

const perspective = '@主@';
const gap = '[^@，。；！？,;!?\\n]{0,10}';
const meet = '(?:相遇|重逢|见了面|碰了面|碰面|会合|遇见|遇到了?|撞见|碰见|碰到了?|见到了?|面对面)';
const remotelyMet = '(?:接通(?:了)?|拨通(?:了)?|接听(?:了)?|接起(?:了)?|接到(?:了)?|收到了?|读到了?|看到了?|读完(?:了)?|听到了?|回复了?|回了)';
const appeared = '(?:赶到|走进|回到|来到|出现在|站到|走到)';
const mutual = '(?:通(?:了|上|过)(?:一次|一通|一会儿)?电话|正在通话|开始通话|接通了视频|交换了消息|互发了消息|取得了联系)';

const beforeAction = '(?:(?:刚刚|正好|刚|正|才|也|又|终于|当场|已经|真的|亲自|确实|后来|随后|亲眼|在[^@，。；！？,;!?\\n]{1,9})){0,3}';
const subjectlessAction = /^(?:(?:刚刚|刚|终于|已经|随后|确实|亲自|亲眼|又)){0,3}(?:遇见|遇到|碰到|碰见|见到|看见|看到了|撞见|接通|接听|拨通|接起|接到|收到了?|读到|回复|(?:和|与|跟|同)@\d+@)/u;
const question = /[？?]|是否|是不是|有没有|能不能|要不要|会不会|可否|能否|(?:吗|么)(?:[呢呀啊吧…！!。.\s])*$/u;

function interactionWith(person, clause, fromPlayer) {
  const other = person.token;
  if (!clause.includes(other) || unrealized.test(clause) || question.test(clause)) return '';
  if (fromPlayer && subjectlessAction.test(clause)) clause=perspective+clause;
  const prefix = perspective;
  const direct = (first,second) => new RegExp(first+beforeAction+meet+gap+second+'(?!的|家人|家长)|'+
    first+'(?:与|和|跟|同)'+second+'(?!的)'+gap+meet+'|'+first+beforeAction+'(?:看见|看到了?)'+second+
    '(?:了?$|(?:正|迎面|站|走|坐|推门|朝我|抬手))','u').test(clause);
  if (remoteWords.test(clause)) {
    const pair = (a,b) => new RegExp(a+beforeAction+remotelyMet+gap+b+gap+'(?:的|发来|打来|寄来|来电|回信|消息|电话)|'+
      a+'(?:和|与|跟|同)'+b+gap+mutual+'|'+a+gap+mutual+'(?:的)?'+b+'|'+
      a+gap+'(?:给|向)'+b+gap+'(?:发来|回了|寄来|打通|送达|回拨)'+gap+'(?:消息|短信|电话|来信|邮件|微信|私信|讯息)','u').test(clause);
    // 发来/寄来 is directed at the current viewpoint even when the recipient was omitted.
    const incoming = new RegExp('^'+other+'(?:刚刚|刚|又|也|随后)?(?:发来|寄来)(?:了)?(?:一条|这条|一封)?(?:消息|来信|短信|邮件|私信|讯息)','u');
    const viewpointOnly = !/@(?:\d+|其他)@/u.test(clause.replace(other,'')) && !/(?:给|转给|送给)(?!@主@)/u.test(clause);
    if (pair(prefix,other) || pair(other,perspective) || (viewpointOnly && incoming.test(clause))) return 'contact';
    return '';
  }
  if (direct(prefix,other) || direct(other,perspective) ||
      new RegExp(other+gap+appeared+gap+perspective+'(?:身边|面前|跟前|眼前)','u').test(clause)) return 'meet';
  if (!fromPlayer && person.row.isPresent && !clause.includes(perspective) &&
      new RegExp('^\\s*'+other+'(?:终于|这时|随后|也|刚刚|恰好)?(?:推门而入|走了进来|出现在眼前|走到眼前)','u').test(clause)) return 'meet';
  return '';
}

function statements(text) {
  return text.split(/(?:但(?:是)?|不过|至于|随后|后来|然而|接着)/u)
    .flatMap(part=>part.match(/[^。！？!?\n；;]+[。！？!?；;]?/gu) || []);
}

function currentInteractions(index, narrative, playerInput, interactions) {
  const kinds = new Map();
  const userSentences = statements(index.label(playerInput));
  for (const entry of interactions) {
    const person = index.aliases.get(entry.name) || index.people.get(key(entry.name));
    if (!person || person.perspective || !['meet','contact','reunion'].includes(entry.kind) ||
        entry.received === false || entry.unread === true || entry.withPerspective === false) continue;
    const contradicts = userSentences.some(line=>{
      if (!line.includes(person.token)) return false;
      if (unrealized.test(line) || question.test(line)) return true;
      const others = line.replaceAll(person.token,'');
      return !line.includes(perspective) && /@(?:\d+|其他)@/u.test(others) && remoteWords.test(line);
    });
    if (!contradicts) kinds.set(person.name,entry.kind);
  }
  for (const [text,isPlayer] of [[narrative,false],[playerInput,true]]) {
    for (const sentence of statements(index.label(text))) {
      if (unrealized.test(sentence) || question.test(sentence)) continue;
      for (const clause of sentence.replace(/[。！!；;]$/u,'').split(/[，,]/u)) for (const person of index.people.values()) {
        if (person.perspective) continue;
        const kind = interactionWith(person,clause.trim(),isPlayer);
        if (kind && (kind !== 'contact' || !kinds.has(person.name))) kinds.set(person.name,kind);
      }
    }
  }
  return kinds;
}

function completed(row) {
  const task = String(row?.personalTask || '').trim();
  return task.includes('[幕后完成]') ? task : '';
}

function digest(value) {
  let hash = 2166136261;
  for (let i=0;i<value.length;i++) hash=Math.imul(hash^value.charCodeAt(i),16777619);
  return value ? (hash>>>0).toString(36) : '';
}

function detailOf(person,history,seen) {
  const row = person.row, leave = row.leaveSnapshot;
  const end = history.at(-1)?.floorIndex ?? row.lastUpdatedFloor ?? -1;
  const since = Math.max(leave?.floorIndex ?? -1,seen?.throughFloor ?? -1);
  const trail = [];
  function addPlace(place) { if (place && place !== trail.at(-1)) trail.push(place); }
  const priorDisclosure = Boolean(seen && (seen.throughFloor ?? -1) >= (leave?.floorIndex ?? -1));
  addPlace(priorDisclosure ? seen.trailEnd : inline(leave?.place));
  let last = leave, finished = '';
  for (const floor of history) {
    const observed = floor.rows?.find(r=>key(r.name)===key(person.name));
    if (!observed) continue;
    if (floor.floorIndex > since) {
      addPlace(placeOf(observed,floor.scene));
      if (last && completed(observed) && completed(last)!==completed(observed)) finished = completed(observed);
    }
    if (floor.floorIndex >= (leave?.floorIndex ?? -1)) last = observed;
  }
  const currentPlace = placeOf(row,history.at(-1)?.scene);
  addPlace(currentPlace);
  const done = completed(row);
  const leaveKnowsTask = leave && Object.hasOwn(leave,'personalTask') && completed(leave)!==done;
  if (done && digest(done) !== seen?.completedTask && (leaveKnowsTask || finished===done)) finished=done;
  else finished='';
  const nextPlan = inline(row.nextPlan);
  const parts = [];
  if (trail.length > 1) parts.push('轨迹 '+trail.join('→'));
  if (finished) parts.push(inline(finished));
  if (nextPlan && (!priorDisclosure || digest(nextPlan) !== seen.nextPlan)) parts.push('原打算 '+nextPlan);
  return {parts,receipt:{throughFloor:end,trailEnd:trail.at(-1) || '',completedTask:digest(done),nextPlan:digest(nextPlan)}};
}

// LJ-5.3-CAST-CONTEXT: build both main-story sections exclusively from the supplied branch's settled rows.
export function buildCastMainContext({rows=[],history=[],roster=[],perspectiveNames=[],includePlayerPerspective=false,narrative='',playerInput='',interactions=[],disclosed={}}={}) {
  const index = rosterIndex(rows,roster,perspectiveNames,includePlayerPerspective);
  const kinds = currentInteractions(index,narrative,playerInput,interactions);
  const publicRows=[], detailRows=[], disclosures=Object.create(null);
  for (const person of index.people.values()) {
    const row = person.row, name = inline(person.name), place = placeOf(row,history.at(-1)?.scene), status = outwardStatus(row.status);
    if (name && (place || status)) publicRows.push(name+'｜'+[place || '位置未明',status].filter(Boolean).join('｜'));
    const kind = kinds.get(person.name);
    if (!name || !kind) continue;
    const seen = Object.hasOwn(disclosed,person.name) ? disclosed[person.name] : null;
    const {parts,receipt} = detailOf(person,history,seen);
    if (!parts.length) continue;
    const label = kind==='contact' ? '实际通联' : kind==='reunion' || row.leaveSnapshot && (!seen || seen.throughFloor < row.leaveSnapshot.floorIndex) ? '重逢' : '碰面';
    detailRows.push(name+'（'+label+'）｜'+parts.join('｜'));
    disclosures[person.name]=receipt;
  }
  return {b1:publicRows.length ? '角色当前位置与外显状态（供叙述参考，故事人物只知道亲见或收到的消息）\n'+publicRows.join('\n') : '',
    b2:detailRows.length ? '本轮碰面与通联（幕后经历供叙述参考。碰面只可亲见当场外显状态，通联只知实际传达的内容。）\n'+detailRows.join('\n')+'\n'+intentNote : '',disclosures};
}

