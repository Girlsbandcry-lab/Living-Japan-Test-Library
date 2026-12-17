import { createSmartTextScanner, foldSmartKey } from './smart-name-folding.js';
import { readingDetails } from './diagnostic-reading.js';
import { isPlaceEntityId } from './place-numbers.js';
import { withoutChainBrands } from './chain-place-names.js';

// LJ-ADMIN-PLACE-PAIR-20261103: named places and appended routes share the same saved administrative identity.
const idsOf = entity => [entity?.placeId, entity?.id, entity?.legacyPlaceId, ...(entity?.sourceIds || []), ...(entity?.allSourceIds || [])].filter(Boolean);
const rowsOf = value => Array.isArray(value) ? value : Object.values(value || {});
const displayName = node => node?.name || node?.label || node?.nameJa || '';
const administrativeKinds = new Set(['prefecture', 'city', 'ward', 'special_ward', 'town', 'village']);
// LJ-R43-GREETING: these standalone salutations need evidence that the writer means a venue.
const greetingWords = new Set(['你好','您好','再见','再見','谢谢','謝謝','早安','晚安']);
export const isGreetingPlaceName = word => greetingWords.has(word);
const visitPrefix = /(?:去[了往]?|到(?:了|达|達)?|前往|抵[达達]|逛[了逛]?|[进進](?:了|入)?|拜[访訪]|路[过過]|[这這那]家|店名(?:叫|是))\s*$/u;
const visitTail = /^\s*的?\s*(?:[买買吃喝]|用餐|[点點]餐|消[费費]|[购購]物|[门門]口|店[里裡内內]|招牌|排[队隊]|生煎|[饺餃]子)/u;
const addressWord = '(?:老师|老師|同学|同學|先生|女士|小姐|老板|老闆|警官|摊主|攤主|朋友|大家|各位)';
const speechBefore = new RegExp(String.raw`(?:(?:说|說|讲|講|喊|道|问|問|回|招呼)(?:了|道|着|著)?(?:一?[句声聲])?|` + addressWord + String.raw`)[\s，,、：:“‘"'「『]*$`, 'u');
const addressAfter = new RegExp(String.raw`^[\s”’"'」』]*(?:[，,、]\s*)?(?:` + addressWord + String.raw`|[请請][问問])`, 'u');
const greetingParticle = /^\s*[呀啊哟喲啦嘛嗎吗]/u;
function visitsGreetingPlace(before, after) {
  const openQuote = /[“‘"'「『]\s*$/u.exec(before), closeQuote = /^\s*[”’"'」』]/u.exec(after);
  const lead = openQuote ? before.slice(0,openQuote.index) : before;
  const tail = closeQuote ? after.slice(closeQuote[0].length) : after;
  if (/在\s*$/u.test(lead)) return visitTail.test(tail);
  if (!visitPrefix.test(lead)) return false;
  if (openQuote && closeQuote) return true;
  return !greetingParticle.test(tail) && !/^好/u.test(tail);
}

export function spokenPlaceGreeting(text, start, end) {
  const before = text.slice(0,start), after = text.slice(end);
  return !visitsGreetingPlace(before, after) &&
    (speechBefore.test(before) || greetingParticle.test(after) || /^\s*[！!？?]/u.test(after) || addressAfter.test(after));
}

const addressJoin = /^[\t ・·/／｜|的]*$/u;
function pairsWithPlace(text,from,to,end,areaFollows){
  const gap=text.slice(from,to);
  return addressJoin.test(gap) || /^[\t ]*[,、:›>〉][\t ]*$/u.test(gap) ||
    /^[\t ]*\([\t ]*$/u.test(gap) && /^[\t ]*\)/u.test(text.slice(end)) ||
    (areaFollows || gap.includes(',')) && /^[\t ]*(?:,[\t ]*)?(?:位[于於]|就在|在)[\t ]*$/u.test(gap);
}
// LJ-R64-ADMIN-PATH: the directory's › separates levels within one address, not a change of scene.
export const administrativePathJoin = /^[\t ]*[›>〉→・·/／｜|][\t ]*$/u;
export const addressLink = gap => /^[^\S\r\n]*$/u.test(gap) || administrativePathJoin.test(gap);

export function narrowByEarlierBranch(choices,owners,ancestors) {
  if (!owners?.length || choices.length<2) return choices;
  const branch=new Set(owners);
  const scores=choices.map(choice=>ancestors(choice).filter(id=>branch.has(id)).length);
  const best=Math.max(...scores);
  return best ? choices.filter((_,index)=>scores[index]===best) : choices;
}

// LJ-PILOT-WHOLE-WORDS · 从尾端认完整词，重名留给上级区分。跨进末词的前半截不能再占住上级。
export function wholeAddressWords(spans, endOf=span=>span.end) {
  if (spans.length<2) return spans;
  const boundary=new Map();
  return [...spans].sort((a,b)=>endOf(b)-endOf(a) || a.position-b.position).filter(span=>{
    const next=boundary.get(span.entry);
    if (next && endOf(span)>next.position)
      return span.position===next.position && endOf(span)===endOf(next);
    boundary.set(span.entry,span);
    return true;
  });
}

// LJ-TREE-ADDRESS · Each written name is one piece of evidence. Its aliases and embedded words cannot vote twice.
export function writtenBranches(hits, connected, evidence=hits) {
  const key=hit=>hit.start+':'+hit.end;
  const groups=new Map();
  for (const hit of evidence) {
    if (!groups.has(key(hit))) groups.set(key(hit),[]);
    groups.get(key(hit)).push(hit);
  }
  const words=[...groups.values()].sort(([a],[b])=>b.end-a.end || a.start-b.start);
  const strongest=(rows,rank)=>{
    if (rows.length<2) return rows;
    const ranks=rows.map(rank), best=Math.max(...ranks);
    return rows.filter((_,i)=>ranks[i]===best);
  };
  const available=new Set(hits);
  // LJ-PILOT-NAME-ORDER · 已圈定的范围内，完整激活名、表面名、普通别名依次辨认，再比较同级的所属。
  const readings=words.map(group=>{
    const local=group.filter(hit=>available.has(hit));
    const named=strongest(local.length ? local : group,hit=>hit.declared ? 2 : hit.primary ? 1 : 0);
    return strongest(named,hit=>Number(!!hit.stage));
  });
  const branches=[];
  for (const group of readings) {
    let choices=group.filter(hit=>available.has(hit));
    if (!choices.length) continue;
    if (choices.length>1) {
      choices=strongest(choices,hit=>{
        const owners=new Set();
        for (const supports of readings) {
          if (supports===group) continue;
          const [word]=supports;
          if (word.start<hit.end && word.end>hit.start || !connected(hit,word)) continue;
          const owner=hit.parents.find(id=>supports.some(candidate=>candidate.id===id));
          if (owner) owners.add(owner);
        }
        return owners.size;
      });
      choices=strongest(choices,hit=>Number(!!hit.adjacent));
    }
    branches.push(...choices);
  }
  // Resolve every homonym first. A later parent can qualify its child without replacing it.
  return branches.filter(parent=>!branches.some(child=>(child.start>=parent.end || parent.start>=child.end) &&
    child.parents.includes(parent.id) && !parent.parents.includes(child.id) && connected(child,parent)));
}
const addressSeparator = /[\s\p{P}\p{S}]/u;
function startsAddress(text,position){
  if(!position || addressSeparator.test(text[position-1]))return true;
  const before=text.slice(0,position);
  return visitPrefix.test(before) || /(?:[在从從]|位[于於]|身[处處])$/u.test(before);
}

const localKinds = new Set(['city', 'ward', 'special_ward', 'town', 'village']);
// LJ-PILOT-CALENDAR-AREA · 目录的 adminPath 只存祖先，日历直接选区时还要算上本区。
export function calendarFocusPlace(place, adminNodes) {
  const node = adminNodes?.[place?.id];
  if (!node || !administrativeKinds.has(node.kind) || (place.isAdministrative && place.adminNodeId === node.id)) return place;
  return {...node, ...place, isAdministrative:true, adminNodeId:node.id};
}

const directoryKinds = new Set([...administrativeKinds, 'district', 'administrative', 'navigation-region', 'country', 'county']);

// LJ-METRO-ACTIVATION-CEILING: directories qualify places but cannot supply place content.
export function isSpatialPlace(entity, adminNodes = {}) {
  return Boolean(entity && !entity.isAdministrative && !entity.isNavigation && entity.type !== '行政区'
    && !directoryKinds.has(entity.kind) && !(entity.adminNodeId && entity.id === entity.adminNodeId) && !Object.hasOwn(adminNodes, entity.id));
}

function administrativeNodes(data, entities = []) {
  const nodes = new Map();
  for (const node of [...entities.flatMap(entity => [...(entity?.adminNodes || []), ...(entity?.adminPath || []).filter(value => typeof value === 'object')]),
    ...rowsOf(data.adminNodes), ...rowsOf(data.canonicalPlaceContexts?.adminNodes)]) {
    if (node?.id) nodes.set(node.id, { ...nodes.get(node.id), ...node });
  }
  return nodes;
}

export function placeAdministrativeIdentity(entity, data = {}, knownNodes) {
  if (!entity) return null;
  if (typeof entity === 'string') entity = { id: entity };
  const exact = isPlaceEntityId(entity.placeId || entity.id), ids = exact ? [entity.placeId || entity.id] : idsOf(entity), contexts = data.canonicalPlaceContexts || {};
  const canonical = exact ? contexts.rows?.[ids[0]] : ids.map(id => contexts.rows?.[contexts.aliases?.[id] || id]).find(Boolean);
  const place = (data.places || []).find(row => ids.includes(row.placeId));
  const allIds = exact ? ids : [...ids, ...idsOf(canonical)];
  const editedId = allIds.find(id => Object.hasOwn(data.placeEdits?.created || {}, id) || Object.hasOwn(data.placeEdits?.overrides || {}, id));
  const edit = data.placeEdits?.created?.[editedId] || data.placeEdits?.overrides?.[editedId];
  const source = { ...place, ...canonical, ...entity, ...edit };
  const nodes = knownNodes || administrativeNodes(data, [place, canonical, entity, edit]);
  // A local override may attach its own parent or label even when the shared directory already knows this ID.
  let local;
  if (knownNodes) for (const row of [place,canonical,entity,edit]) {
    for (const node of [...(row?.adminNodes || []),...(row?.adminPath || [])]) {
      if (!node?.id) continue;
      local ||= new Map();
      local.set(node.id,{...(local.get(node.id) || nodes.get(node.id)),...node});
    }
  }
  const nodeFor = id => local?.get(id) || nodes.get(id);
  const pathIds = (source.adminPath || []).map(value => typeof value === 'string' ? value : value?.id).filter(Boolean);
  const personalAssignment = edit && (Object.hasOwn(edit, 'adminNodeId') || Object.hasOwn(edit, 'adminPath'));
  const id = personalAssignment ? edit.adminNodeId || (edit.adminPath || []).map(value => typeof value === 'string' ? value : value?.id).filter(Boolean).at(-1)
    : source.adminNodeId || source.administrativeNodeId || pathIds.at(-1) || (nodes.has(source.id) ? source.id : null);
  const node = nodeFor(id);
  if (!node || !displayName(node) || !localKinds.has(node.kind)) return null;
  const path = [], seen = new Set();
  let current = node;
  while (current && !seen.has(current.id)) { seen.add(current.id); path.unshift(current); current = nodeFor(current.parentId); }
  if (pathIds.length) {
    const explicit = pathIds.map(nodeFor).filter(Boolean);
    if (explicit.at(-1)?.id === id && explicit.length > path.length) path.splice(0, path.length, ...explicit);
  }
  const label = path.filter(value => administrativeKinds.has(value.kind)).map(displayName).filter(Boolean).filter((value, index, names) => !index || value !== names[index - 1]).join(' ');
  return { id, node, path, label };
}

export function createAdministrativePlaceMatcher(entries, candidates, data = {}, nameOccurrences = [], vocabulary) {
  const fullNameSpans=wholeAddressWords(nameOccurrences);
  const nodes = vocabulary?.nodes || administrativeNodes(data, [...candidates, ...(data.places || [])]), identities = vocabulary?.identities || new WeakMap();
  const normalize = value => String(value || '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').toLocaleLowerCase();
  const names = new Map(), ancestry = vocabulary?.ancestry || new Map();
  const pathFor = id => {
    if (ancestry.has(id)) return ancestry.get(id);
    const path = [], seen = new Set(); let node = nodes.get(id);
    while (node && !seen.has(node.id)) { seen.add(node.id); path.unshift(node.id); node = nodes.get(node.parentId); }
    ancestry.set(id, path); return path;
  };
  let records = vocabulary?.records, byPrefix = vocabulary?.byPrefix;
  if (!records) {
    records = []; byPrefix = new Map();
    const keys = new Map();
    for (const node of nodes.values()) {
      if (!administrativeKinds.has(node.kind)) continue;
      const aliases = [node.name, node.label, ...(node.searchAliases ?? node.aliases ?? [])].filter(Boolean);
      // LJ-REGISTERED-AREA · 只读地区本名和登记别名，简称仍须在完整词组之外。
      const surface = new Set(aliases.map(normalize));
      const shortForms = new Set([...surface].filter(name => name!==normalize(node.name) && name!==normalize(node.label)));
      const record = {id:node.id, aliases:[...new Set(aliases)], surface, shortForms};
      records.push(record);
      if (vocabulary) {
        const possible = new Set(surface);
        for (const alias of record.aliases) {
          const key = foldSmartKey(alias.trim());
          keys.set(alias.trim(),key);
          possible.add(key);
        }
        for (const name of possible) {
          const prefix = [...name].slice(0,2).join('');
          if (!byPrefix.has(prefix)) byPrefix.set(prefix,new Set());
          byPrefix.get(prefix).add(record);
        }
      }
    }
    if (vocabulary) Object.assign(vocabulary,{nodes,records,keys,byPrefix,ancestry,identities});
  }
  const previousLocation = entries.at(-1)?.previousTaggedLocation;
  const areaEntries = previousLocation ? [...entries, previousLocation] : entries;
  const adminScanner = createSmartTextScanner(areaEntries.map(e => e?.text || ''),vocabulary?.keys);
  let possible;
  if (vocabulary) {
    possible = new Set();
    for (const prefix of adminScanner.dictionaryPrefixes()) for (const record of byPrefix.get(prefix) || []) possible.add(record);
  }
  const shortIds = new Map();
  for (const record of possible || records) {
    const register = (name, alias = name) => {
      if (!name) return;
      if (!names.has(name)) names.set(name, new Set());
      names.get(name).add(record.id);
      if (record.shortForms?.has(alias)) {
        if (!shortIds.has(name)) shortIds.set(name,new Set());
        shortIds.get(name).add(record.id);
      }
    };
    for (const name of record.surface) register(name);
    for (const alias of record.aliases) for (const raw of adminScanner.matchedRawSpans(alias)) register(normalize(raw),normalize(alias));
  }
  // 同一个词在别处恰好是正式地区名时，登记别名不抢票。
  for (const [word, weak] of shortIds) {
    const ids = names.get(word);
    if (ids.size === weak.size) continue;
    for (const id of weak) ids.delete(id);
    shortIds.delete(word);
  }
  const allOccurrenceLists = [];
  const surfaceCandidates = candidates.some(row => row.nameSurfaceVersion === 1);
  const explicitPath = (event, text) => surfaceCandidates && /\s/u.test(text.charAt(event.end)) && event.ids.some(id => {
    const path = pathFor(id).map(key => nodes.get(key)).filter(node => administrativeKinds.has(node.kind)).map(displayName).filter(Boolean);
    if (path.length < 2) return false;
    const label = normalize(path.join(' ')), start = event.end - label.length;
    return start >= 0 && text.slice(start,event.end) === label && (!start || /[\s：:，,。；;（(]/u.test(text[start-1]));
  });
  const occurrenceLists = areaEntries.map(entry => {
    const text = normalize(entry.text), found = [], nameSpans = fullNameSpans.filter(span => span.entry === entry);
    for (const [name, ids] of names) {
      let index = text.indexOf(name);
      while (index >= 0) {
        found.push({ position: index, end: index + name.length, trigger: name, ids: [...ids], entry });
        index = text.indexOf(name, index + Math.max(1, name.length));
      }
    }
    // LJ-CHAT-SPACE · 空格可分隔独立的地址层级。前面是未成词的一段时，后半截不能单独给行政别名投票。
    for (const event of found) {
      const short=shortIds.get(event.trigger);
      if (!short || !/[ \t]/u.test(text[event.position-1])) continue;
      const before=text.slice(0,event.position).replace(/[ \t]+$/u,''), end=before.length;
      const left=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+$/u.exec(before);
      if (!left || startsAddress(text,end) || !startsAddress(text,left.index) && !found.some(h=>h.end===left.index)) continue;
      const upper=found.filter(h=>h.end===end && (h.position===left.index || startsAddress(text,h.position) ||
        found.some(p=>p.end===h.position))).flatMap(h=>h.ids);
      const owner=nameSpans.filter(h=>h.end===end && (h.position<=left.index || startsAddress(text,h.position)))
        .map(h=>h.item?.adminNodeId).filter(Boolean);
      event.ids=event.ids.filter(id=>!short.has(id) ||
        upper.some(pid=>pathFor(id).includes(pid) || pathFor(pid).includes(id)) ||
        owner.some(pid=>pathFor(pid).includes(id)) ||
        found.some(h=>h.position>=event.end && addressLink(text.slice(event.end,h.position)) &&
          h.ids.some(next=>pathFor(next).includes(id))) ||
        nameSpans.some(h=>h.position>=event.end && addressLink(text.slice(event.end,h.position)) &&
          pathFor(h.item?.adminNodeId).includes(id)));
    }
    // LJ-PILOT-AREA-PAIR · 都府县市的简称可以紧接下辖地点，不能从别的地名内部截取。
    const insideName=part=>nameSpans.some(span=>span.position<=part.position && span.end>=part.end &&
      (span.position<part.position || span.end>part.end));
    const adjoiningNames=event=>nameSpans.filter(span=>{
      const local=span.item?.adminNodeId;
      if(!local || span.item.chainBrand || !pathFor(local).length)return false;
      if(event.end<=span.position){
        if(!startsAddress(text,event.position))return false;
        if(!pairsWithPlace(text,event.end,span.position,span.end,false))return false;
      }else if(span.end<=event.position){
        if(event.end<text.length && !addressSeparator.test(text[event.end]))return false;
        if(!pairsWithPlace(text,span.end,event.position,event.end,true))return false;
      }else return false;
      return !insideName(span);
    });
    // 两个相接的行政名须沿真实下辖关系读，不能从它们交界处再拼一个外地行政名。
    const boundaries=[];
    for(const parent of found){
      if(insideName(parent) || !startsAddress(text,parent.position) && shortIds.has(parent.trigger))continue;
      for(const child of found){
        if(child.position!==parent.end || insideName(child))continue;
        if(shortIds.has(child.trigger) && child.end<text.length && !addressSeparator.test(text[child.end]) &&
          !nameSpans.some(s=>s.position===child.end && child.ids.some(id=>pathFor(s.item?.adminNodeId).includes(id))))continue;
        if(!child.ids.some(id=>parent.ids.some(pid=>pid!==id && pathFor(id).includes(pid))))continue;
        parent.inAddress=child.inAddress=true;
        boundaries.push({start:parent.position,split:parent.end,end:child.end});
      }
    }
    // LJ-BASE12-ADMIN: a shortened district cannot be taken from inside a neighborhood (e.g. 元住吉).
    for (const event of found) {
      const shortened = shortIds.get(event.trigger);
      event.fullAdminName = /[都道府県县縣市区區町村]$/u.test(event.trigger) && event.ids.some(id => !shortened?.has(id));
      if (!shortened) continue;
      event.shortIds = shortened;
      const next=insideName(event)?[]:adjoiningNames(event);
      if(next.length){
        const paths=next.map(span=>pathFor(span.item.adminNodeId));
        event.adjacentAncestors=new Set(paths.flatMap(path=>path.slice(0,-1)));
        event.conflictingAddress=!paths.some(path=>event.ids.some(id=>path.includes(id)));
      }
      const startsWord=startsAddress(text,event.position);
      if (event.inAddress || startsWord && (event.end === text.length || addressSeparator.test(text[event.end]) ||
        /^(?:的|到|去|前往)/u.test(text.slice(event.end)))) continue;
      event.ids = event.ids.filter(id => !shortened.has(id) || event.conflictingAddress || event.adjacentAncestors?.has(id) ||
        startsWord && nameSpans.some(span => span.item?.adminNodeId === id && !span.item.chainBrand &&
          (span.end <= event.position || span.position >= event.end)) || found.some(parent =>
        parent.end === event.position && parent.ids.some(pid => pid !== id && pathFor(id).includes(pid) && !shortIds.get(parent.trigger)?.has(pid))));
    }
    const valid = found.filter(event => event.ids.length && !boundaries.some(b=>event.position>b.start &&
      event.position<b.split && event.end>b.split && event.end<=b.end));
    const complete = valid.filter(value => !valid.some(other => other !== value && other.position <= value.position && other.end >= value.end && other.end - other.position > value.end - value.position))
      .sort((left, right) => left.position - right.position || right.end - left.end);
    allOccurrenceLists.push(complete);
    return complete.filter(event => {
      const spans = nameSpans.filter(span => span.position <= event.position && span.end >= event.end);
      if (!spans.length || explicitPath(event,text)) return true;
      const wholeNameOverlap = spans.every(span => span.position === event.position && span.end === event.end);
      // LJ-AREA-HOMONYM · 登记的父子整名一起出现时，外地行政简称也不能抢走其中一段。
      if (wholeNameOverlap && (event.fullAdminName || event.shortIds?.size) && spans.some(({item})=>{
        if (normalize(item?.name)!==event.trigger) return false;
        const prior=complete.filter(upper=>upper.end<=event.position && addressLink(text.slice(upper.end,event.position)));
        if (prior.some(upper=>upper.ids.some(id=>event.ids.some(child=>id!==child && pathFor(child).includes(id)) &&
            (event.fullAdminName || !pathFor(item.adminNodeId).includes(id))))) return false;
        const children=nameSpans.filter(child=>child.position>event.end && addressLink(text.slice(event.end,child.position)) &&
          normalize(child.item.name)===text.slice(child.position,child.end));
        if (children.some(child=>child.item.adminNodeId===item.adminNodeId && child.item.activationParentIds?.includes(item.id)) &&
            !children.some(child=>event.ids.some(id=>pathFor(child.item.adminNodeId).includes(id)))) return true;
        if (item.activationParentIds?.length && !event.ids.some(id=>pathFor(item.adminNodeId).includes(id)) &&
            nameSpans.some(parent=>parent.end<event.position && addressLink(text.slice(parent.end,event.position)) &&
            item.activationParentIds.includes(parent.item.id) && parent.item.adminNodeId===item.adminNodeId &&
            normalize(parent.item.name)===text.slice(parent.position,parent.end))) return true;
        if (!event.fullAdminName) return false;
        let start=event.position;
        for (const parent of nameSpans)
          if (parent.end<start && (item.activationParentIds?.includes(parent.item.id) ||
              item.id===parent.item.id && text.slice(parent.position,parent.end)===event.trigger) &&
              addressLink(text.slice(parent.end,start))) start=parent.position;
        return complete.some(upper=>upper.end<start && addressLink(text.slice(upper.end,start)) &&
          !upper.ids.some(id=>event.ids.some(child=>pathFor(child).includes(id))) &&
          upper.ids.some(id=>pathFor(item.adminNodeId).includes(id)));
      })) return false;
      if (wholeNameOverlap && !event.fullAdminName && event.shortIds?.size) {
        event.placeAdminIds = new Set(spans.map(span=>span.item?.adminNodeId).filter(Boolean));
      }
      if (wholeNameOverlap && (event.inAddress || event.fullAdminName || event.conflictingAddress ||
        event.ids.some(id=>event.shortIds?.has(id) && event.adjacentAncestors?.has(id)))) return true;
      if (wholeNameOverlap && nameSpans.some(span => (span.end <= event.position || span.position >= event.end) &&
        event.ids.includes(span.item?.adminNodeId) && !span.item?.chainBrand)) return true;
      const standalone = (surfaceCandidates || event.shortIds?.size) && wholeNameOverlap
        && (!event.position || /[\s：:，,。；;（(]/u.test(text[event.position-1]))
        && (event.end === text.length || /[\s，,。；;）)]/u.test(text[event.end]));
      if (standalone && !event.placeAdminIds) event.placeAdminIds = new Set(spans.map(span => span.item?.adminNodeId).filter(Boolean));
      return standalone;
    });
  });
  const travelBoundaries = entries.map((entry,index) => {
    const text = normalize(entry.text);
    const destinations = [...text.matchAll(/(?:离开了?[^。！？;；\n]{1,40}?|(?:随后|然后|接着|转而)(?:乘[^。！？;；\n]{0,12}?)?|(?:乘坐?|搭乘?)(?:地铁|电车|列车|公交|巴士|出租车|火车|新干线))(?:来到了?|到达|到了?|去了|抵达|前往|转到)/gu)];
    if (!destinations.length) return entry.locationSceneStart || 0;
    const known = [...occurrenceLists[index], ...fullNameSpans.filter(span => span.entry === entry)];
    const proseStart = destinations.map(match => match.index + match[0].length).filter(start => known.some(hit => hit.position >= start)).at(-1) || 0;
    return Math.max(entry.locationSceneStart || 0, proseStart);
  });
  function movedToIncompatiblePlace(index, entity) {
    const start = travelBoundaries[index];
    if (!start) return false;
    const related = (a,b) => a.id === b.id || a.activationParentIds?.includes(b.id) || b.activationParentIds?.includes(a.id);
    const destinations = fullNameSpans.filter(hit => hit.entry === entries[index] && hit.position >= start && hit.item);
    if (destinations.some(hit => related(entity,hit.item))) return false;
    const areas = occurrenceLists[index].filter(hit => hit.position >= start);
    if (areas.some(hit => !hit.ids.some(id => pathFor(entity.adminNodeId).includes(id)))) return true;
    return destinations.some(hit => !hit.item.isAdministrative && !hit.item.isNavigation);
  }
  // LJ-AREA-PATH · 地址中间可隔着写全的下辖地点。由后向前逐层核对真实父子关系。
  function throughPlaces(owner, start, event, text) {
    const joined = [];
    for (const span of fullNameSpans) {
      if (span.entry !== event.entry || span.position <= start || span.end >= event.position) continue;
      if (!administrativePathJoin.test(text.slice(span.end,event.position)) &&
          !joined.some(child => child.item.activationParentIds?.includes(span.item.id) &&
            administrativePathJoin.test(text.slice(span.end,child.position)))) continue;
      if (!pathFor(span.item.adminNodeId).includes(owner) ||
          normalize(span.item.name) !== text.slice(span.position,span.end)) continue;
      if (administrativePathJoin.test(text.slice(start,span.position))) return true;
      joined.push(span);
    }
    return false;
  }
  const advance = (context, event) => {
    let ids = event.ids;
    if (context?.ids.length === 1 && event.placeAdminIds?.has(context.ids[0]) && !ids.includes(context.ids[0])) return context;
    if (context && context.evidence.entry === event.entry) {
      const start = context.stoppedAt ?? context.evidence.end;
      const text=normalize(event.entry.text);
      const gap=text.slice(start,event.position);
      const insideBranch=event.fullAdminName && !startsAddress(text,event.position) &&
        /^[\p{L}\p{N}]/u.test(text.slice(event.end)) && /^(?:[\t ]*[›〉>]|[\t ])[^，,。；;！!？?\r\n]*$/u.test(gap);
      const inLevel=event.conflictingAddress && fullNameSpans.some(span=>span.entry===event.entry &&
        span.end===event.position && addressLink(text.slice(start,span.position)) && span.position>=start);
      if (inLevel || insideBranch || administrativePathJoin.test(gap) ||
          context.ids.length === 1 && throughPlaces(context.ids[0],start,event,text)) {
        const compatible = ids.filter(id => context.ids.some(parent => pathFor(id).includes(parent) || pathFor(parent).includes(id)));
        if (context.stoppedAt != null || !compatible.length) return {...context,stoppedAt:event.end};
        ids = compatible;
      }
    }
    if (context?.ids.length === 1 && context.evidence.entry === event.entry) {
      const upper = nodes.get(context.ids[0]), previous = context.evidence;
      const withinAddress = previous.end <= event.position && addressJoin.test(normalize(event.entry.text).slice(previous.end,event.position));
      const lowerKind = id => upper?.kind === 'prefecture' ? localKinds.has(nodes.get(id)?.kind)
        : upper?.kind === 'city' && nodes.get(id)?.kind === 'ward';
      if (withinAddress && (ids.every(lowerKind) || previous.fullAdminName && ids.every(id => event.shortIds?.has(id))) &&
          !ids.some(id => pathFor(id).includes(upper.id) || pathFor(upper.id).includes(id))) return context;
    }
    if (context && ids.length === 1) {
      const narrower = context.ids.filter(id => id !== ids[0] && pathFor(id).includes(ids[0]));
      if (narrower.length) return { ids: narrower, evidence: context.evidence };
    }
    if (ids.length > 1 && context?.ids.length === 1) {
      for (const ancestor of [...pathFor(context.ids[0])].reverse()) {
        if (!administrativeKinds.has(nodes.get(ancestor)?.kind)) continue;
        const compatible = ids.filter(id => pathFor(id).includes(ancestor));
        if (compatible.length) { ids = compatible; break; }
      }
    }
    ids = ids.filter(id => !ids.some(other => {
      if (other === id) return false;
      // 川崎 can mean its city or its ward. Leave the wider city available until the address names a ward.
      if (event.shortIds?.has(id) && event.shortIds.has(other)) return pathFor(id).includes(other);
      return pathFor(other).includes(id);
    }));
    return { ids, evidence: event };
  };
  const ends = [];
  // The previous card qualifies a leaf written in the new card without becoming the current area.
  if (previousLocation) ends[entries.length] = occurrenceLists.at(-1).reduce(advance,null);
  const isLocationBoundary = entry => entry.locationBoundary != null;
  const addressNumber = /(?:\d{1,4}|[一二三四五六七八九十百〇零]{1,5})\s*(?:丁目|番(?:地|号)?|[-‐−]\s*\d)/u;
  let context = null;
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index];
    if (isLocationBoundary(entry)) context = null;
    const start=travelBoundaries[index];
    const destination=start ? occurrenceLists[index].filter(e=>e.position>=start) : [];
    if(destination.length)context=null;
    for (const event of destination.length ? destination : occurrenceLists[index]) {
      context = advance(context, event);
    }
    // LJ-R23-D1: only a complete named place in this scene can resolve a shared ward.
    if (context?.ids.length > 1 && context.evidence.entry === entry) {
      const evidence = context.evidence;
      const namedAreas = new Map();
      const written=normalize(entry.text);
      const fold=word=>foldSmartKey(word || '',{stripHanKanaConnector:true,compactSpaces:true});
      const sceneNames = fullNameSpans.filter(span => span.entry === entry && span.position >= travelBoundaries[index]);
      for (const span of sceneNames) {
        if (!isSpatialPlace(span.item)) continue;
        if (span.position >= evidence.position && span.end <= evidence.end) continue;
        const term=fold(written.slice(span.position,span.end));
        const item=span.item;
        if (item.chainBrand && !withoutChainBrands(item,[item.name,...(item.searchAliases || []),...(item.inputDeclaredForms || [])])
            .some(label=>fold(label)===term)) continue;
        if (!identities.has(span.item)) identities.set(span.item, placeAdministrativeIdentity(span.item, data, nodes));
        const identity = identities.get(span.item);
        const area=identity?.path.find(node=>context.ids.includes(node.id));
        if (!area) continue;
        const key=span.position+':'+span.end;
        const rank=item.inputDeclaredForms?.some(label=>fold(label)===term) ? 2 : Number(fold(item.name)===term);
        const current=namedAreas.get(key);
        if (!current || rank>current.rank) namedAreas.set(key,{rank,areas:new Set([area.id])});
        else if (rank===current.rank) current.areas.add(area.id);
      }
      const compatible=new Set([...namedAreas.values()].flatMap(row=>[...row.areas]));
      if (compatible.size === 1) context = { ids:[...compatible], evidence, disambiguatedByPlace:true };
    }
    ends[index] = context;
  }
  const hardBoundaries = new Set(entries.filter(isLocationBoundary));
  return {
    fullNameSpans,
    isHardLocationBoundary: entry => hardBoundaries.has(entry),
    writtenParentStart(entry, start, parentId) {
      if (!parentId) return;
      const text=normalize(entry.text);
      return fullNameSpans.find(span=>span.entry===entry && span.item.id===parentId && span.end<=start &&
        addressLink(text.slice(span.end,start)))?.position;
    },
    // Read only administrative evidence already available at this position, including earlier floors.
    hasLocalAddress(index, position, item) {
      const prior = occurrenceLists[index].filter(event => event.end <= position);
      const earlier = isLocationBoundary(entries[index]) ? null : ends[index+1];
      const state = prior.reduce(advance, earlier);
      return state?.ids.length === 1 && state.ids[0] === item.adminNodeId;
    },
    sceneStart: index => travelBoundaries[index] || 0,
    startsNewAddress(entry, previousEnd, nextStart, previousFull) {
      if(nextStart<previousEnd)return false;
      const index=entries.indexOf(entry);
      const between=normalize(entry.text).slice(previousEnd,nextStart), inQualifier=/\([^()]*$/u;
      if(inQualifier.test(between))return false;
      const travel=travelBoundaries[index];
      if(travel>previousEnd && travel<=nextStart || /^\s*(?:→|->)\s*$/u.test(between) || /(?:回到|返回|走回)了?\s*$/u.test(between))return true;
      if(previousFull && /^[\s。！？!?；;]*[\n。！？!?；;][\s。！？!?；;]*$/u.test(between))return true;
      return occurrenceLists[index]?.some(e=>e.position>=previousEnd && e.end<=nextStart &&
        !inQualifier.test(between.slice(0,e.position-previousEnd)));
    },
    hasIncompatibleArea(index,id) {
      return occurrenceLists[index].length && !ends[index]?.ids.some(area => pathFor(id).includes(area) || pathFor(area).includes(id));
    },
    isAdministrativeFragment(entry, start, end) {
      return occurrenceLists[entries.indexOf(entry)]?.some(event =>
        event.position <= start && event.end >= end && (event.position < start || event.end > end || event.fullAdminName));
    },
    isAddressFragment(entry, start, end) {
      const text = normalize(entry.text);
      const clauseStart = text.slice(0, start).search(/[^。！？!?；;\n]*$/u);
      const clauseEnd = text.slice(end).search(/[。！？!?；;\n]/u);
      const tail = text.slice(end, clauseEnd < 0 ? undefined : end + clauseEnd);
      if (tail.trimStart().search(addressNumber) !== 0) return false;
      return occurrenceLists[entries.indexOf(entry)]?.some(event => event.position >= clauseStart && event.end <= start);
    },
    ambiguousContext() {
      if (!context || context.ids.length < 2) return null;
      return { trigger:context.evidence.trigger, candidateIds:[...context.ids], candidates:context.ids.map(id =>
        pathFor(id).map(key => nodes.get(key)).filter(node => administrativeKinds.has(node?.kind)).map(displayName).join('')) };
    },
    activeContext(winner) {
      if (!context || context.ids.length !== 1) return null;
      const written=context.ids[0],actual=winner?.administrativePair?.administrativeId;
      const disagrees=winner && !pathFor(actual).includes(written);
      const node=nodes.get(disagrees ? actual : written);
      if (!node) return null;
      const pathNodes = pathFor(node.id).map(key => nodes.get(key)).filter(Boolean);
      const label = pathNodes.filter(value => administrativeKinds.has(value.kind)).map(displayName).filter(Boolean).filter((value, index, list) => !index || value !== list[index - 1]).join(' ');
      const regionCode = node.regionCode || pathNodes.map(n => n.regionCode || String(n.id).match(/^admin:(\d{2})(?:\d{3})?$/)?.[1]).find(Boolean) || null;
      return {
        id: node.id,
        name: label || displayName(node),
        kind: node.kind,
        type: '行政区',
        isAdministrative: true,
        regionCode,
        adminNodeId: node.id,
        adminPath: pathNodes.map(n => n.id),
        evidence: !disagrees && context.evidence ? { trigger:context.evidence.trigger, source:context.evidence.entry?.source,
          ...(context.evidence.shortIds?.has(node.id) ? {registeredAlias:true} : {}),
          historyIndex:context.evidence.entry?.historyIndex || 0,
          path:context.evidence.entry?.path,tagNames:context.evidence.entry?.tagNames,
          ...readingDetails(context.evidence.entry,context.evidence.position,context.evidence.end) } : null,
      };
    },
    pair(entity, entry, position, end, match = {}) {
      if (!identities.has(entity)) identities.set(entity, placeAdministrativeIdentity(entity, data, nodes));
      const identity = identities.get(entity), index = entries.indexOf(entry);
      if (match.allowDeclaredName && (!match.registeredAlias || match.matchedSpatialParent) && position >= travelBoundaries[index] &&
          !entries.slice(0,index).some((newer,i) => hardBoundaries.has(newer) || travelBoundaries[i] ||
            ends[i] && ends[i].evidence?.entry === newer)) {
        return {matched:true, reason:'declared_full_name', administrativeId:identity?.id || null, administrativeLabel:identity?.label};
      }
      if ((entity.unassigned || entity.independentAncestors) && match.reason === 'direct' && match.triggerTier === 'full' &&
          !ends[index] && !entries.slice(0,index).some((newer,i) => ends[i] || hardBoundaries.has(newer))) {
        const text = normalize(entry.text), term = text.slice(position,end);
        const exactNames = [entity.name, ...(entity.searchAliases || []), ...(entity.fullNames || []), ...(entity.personalActivationAliases || [])];
        const matchesName = exactNames.filter(Boolean).some(name => normalize(name) === term || adminScanner.matchedRawSpans(name).includes(term));
        if (matchesName && (!isGreetingPlaceName(term) || entry.locationBoundary != null ||
            visitsGreetingPlace(text.slice(0,position),text.slice(end)))) {
          const competingAddress = fullNameSpans.some(span => span.entry === entry && span.position === position &&
            span.end === end && span.item.id !== entity.id && !span.item.unassigned && !span.item.independentAncestors);
          if (competingAddress) return {matched:false,reason:'administrative_context_ambiguous',administrativeId:null};
          return {matched:true,reason:'unassigned_place_name',administrativeId:null};
        }
      }
      if (!identity && entity.independentAncestors && (ends[index] || ends.slice(0,index).some(Boolean)))
        return {matched:false,reason:'independent_address_mismatch',administrativeId:null};
      if (!identity) return { matched: false, reason: 'place_administration_missing', administrativeId: null };
      if (position < travelBoundaries[index] && movedToIncompatiblePlace(index,entity) ||
        travelBoundaries.slice(0,index).some((start,i) => start && movedToIncompatiblePlace(i,entity))) {
        return {matched:false,reason:'newer_administrative_context',administrativeId:identity.id};
      }
      const text = normalize(entry.text), pathIds = new Set(identity.path.map(node => node.id));
      const inside = match.triggerTier === 'full' && !match.registeredAlias ? (allOccurrenceLists[index] || []).filter(event => event.position >= position && event.end <= end) : [];
      const locatedLeaf = inside.find(event => {
        if (event.trigger.length < 2 || !event.ids.includes(identity.id)) return false;
        if (event.position===position && event.end===end) return false;
        const before = text.slice(position, event.position), after = text.slice(event.end, end);
        const branchSuffix = /^\s*(?:分店|支店|店)(?:$|[\s（）()·・-])/u.test(after);
        const separated = (!before || /[\s（）()·・/：:]$/u.test(before)) && (!after || /^[\s（）()·・/：:]/u.test(after));
        const registered = (entity.locationComposite?.qualifiers || []).some(value => normalize(value).includes(event.trigger));
        const parent = inside.some(other => other.end <= event.position && other.ids.some(id => id !== identity.id && pathIds.has(id)));
        return branchSuffix || separated || registered || parent;
      });
      // LJ-AUTO-LOCATION-WORDS: accept administrative evidence on either side of a registered place name.
      let selected = ends[index];
      const proof=selected?.evidence;
      if (proof?.entry===entry && proof.position===position && proof.end===end && !match.matchedSpatialParent) {
        const outside=occurrenceLists[index].filter(event=>event.end<=position || event.position>=end);
        const prefix=outside.reduce(advance,null);
        selected=prefix?.ids.includes(identity.id) || proof.shortIds?.size && !match.registeredAlias &&
          prefix?.ids.some(id=>pathIds.has(id)) ? prefix : null;
      }
      if (!selected && isLocationBoundary(entry) && !travelBoundaries[index] && ends[index+1]?.ids.length === 1 &&
          match.triggerTier === 'full') {
        const previous = ends[index+1], area = previous.ids[0];
        // A repeated Location bar may omit the city. Reuse it only when a candidate in the new bar belongs there.
        const localSpan = fullNameSpans.some(span => span.entry === entry && span.position === position &&
          span.end === end && pathFor(span.item?.adminNodeId).includes(area));
        if (localSpan) selected = previous;
      }
      if (locatedLeaf) {
        const embedded = inside.reduce((state, event) => advance(state, event), null);
        const lastIndependent = occurrenceLists[index].at(-1);
        if (embedded.ids.length === 1 && embedded.ids[0] === identity.id && (!lastIndependent || lastIndependent.position < end)) selected = embedded;
      }
      for (let newer = index - 1; newer >= 0; newer--) {
        const latest = ends[newer];
        if (hardBoundaries.has(entries[newer])) {
          return { matched: false, reason: 'newer_administrative_context', administrativeId: identity.id, evidence: latest?.evidence || null };
        }
        if (!occurrenceLists[newer].length) continue;
        if (latest.ids.length !== 1 || !pathIds.has(latest.ids[0]) ||
          (selected && !selected.ids.some(id => pathIds.has(id)))) {
          return { matched: false, reason: 'newer_administrative_context', administrativeId: identity.id, evidence: latest.evidence };
        }
        if (latest.ids[0] === identity.id) selected = latest;
      }
      if (!selected && match.matchedSpatialParent && !match.cascadedChain && match.triggerTier==='full' &&
          fullNameSpans.some(span=>span.entry===entry && span.end<=position && span.position>=travelBoundaries[index] &&
            entity.activationParentIds?.includes(span.item.id) && addressLink(text.slice(span.end,position)))) {
        return {matched:true,reason:'spatial_parent_pair',administrativeId:identity.id,administrativeLabel:identity.label};
      }
      if (!selected && entry.scopedReserveEvidence?.some(proof=>proof.id===entity.id &&
          proof.start===position && proof.end===end && proof.term===text.slice(position,end))) {
        return {matched:true,reason:'scoped_reserve_selection',administrativeId:identity.id,administrativeLabel:identity.label};
      }
      if (isGreetingPlaceName(text.slice(position,end))) {
        const inLocation = entry.locationBoundary != null;
        const before = text.slice(0,position), after = text.slice(end);
        const visit = visitsGreetingPlace(before,after);
        const local = selected?.ids.length === 1 && selected.ids[0] === identity.id;
        const area = selected?.evidence;
        const localAddress = local && area?.entry === entry && (area.end <= position && addressJoin.test(text.slice(area.end,position)) ||
          area.position >= end && addressJoin.test(text.slice(end,area.position)));
        const parentAddress = match.matchedSpatialParent && entity.inputParentNames?.some(name => {
          const left = before.lastIndexOf(name), right = after.indexOf(name);
          return left >= 0 && addressJoin.test(before.slice(left + name.length)) || right >= 0 && addressJoin.test(after.slice(0,right));
        });
        if (!inLocation && !visit && !localAddress && !parentAddress) return {matched:false, ignored:true};
        // Only the current address or an explicit venue visit can resolve this name. Incompatible cities still reject it.
        const compatible = selected?.ids.length === 1 && pathIds.has(selected.ids[0]);
        if ((!selected || compatible) && !local) {
          const same = fullNameSpans.filter(span => span.entry === entry && span.position === position && span.end === end &&
            (!selected || pathFor(span.item.adminNodeId).includes(selected.ids[0])));
          if (same.length && same.every(span => span.item.id === entity.id)) {
            return {matched:true,reason:'greeting_place_context',administrativeId:identity.id,administrativeLabel:identity.label,evidence:selected?.evidence};
          }
        }
      }
      if (!selected && entry.itineraryDestination && !match.registeredAlias && match.triggerTier === 'full' &&
          !entity.chainBrand && !entity.surfaceNeedsContext &&
          /(?:去|去往|前往|到|来到|抵达)\s*$/u.test(text.slice(0,position)) &&
          /^(?:$|[\s，,。！？!?；;：（(]|逛|看|参观|参加|欣赏|游览|游玩|吃|买|购物|集合|散步|过夜|是在|是(?:周|星期|礼拜))/u.test(text.slice(end))) {
        const sameSpan = fullNameSpans.filter(span => span.entry === entry && span.position === position && span.end === end);
        if (sameSpan.length && sameSpan.every(span => span.item.id === entity.id)) {
          return {matched:true,reason:'itinerary_destination',administrativeId:identity.id,administrativeLabel:identity.label};
        }
      }
      if (!selected) return { matched: false, reason: 'administrative_context_missing', administrativeId: identity.id };
      if (selected.ids.length !== 1) return { matched: false, reason: 'administrative_context_ambiguous', administrativeId: identity.id, evidence: selected.evidence };
      const concrete = match.triggerTier === 'full' && !match.cascadedChain;
      const paired = selected.ids[0] === identity.id || concrete && pathIds.has(selected.ids[0]);
      return { matched: Boolean(paired), reason: paired ? 'administrative_pair' : 'administrative_context_mismatch',
        administrativeId: identity.id, administrativeLabel: identity.label, evidence: selected.evidence };
    },
  };
}
