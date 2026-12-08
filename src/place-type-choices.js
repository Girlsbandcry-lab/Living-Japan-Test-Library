import { canonicalPlaceTypeNode, resolveCanonicalTypeId } from './place-taxonomy-v3.js';
import { syllables, phraseReadings } from './place-type-pronunciations.js';

export const typeSections = {IN:'公开室内', EX:'公开户外', private:'私人与特殊非开放空间', board:'地域与行政容器'};
export const typeBadges = {IN:'室内', EX:'户外', private:'私人与特殊', board:'行政'};
const sounds = new Map(Object.entries(syllables).flatMap(([reading, chars]) => Array.from(chars, char => [char,reading])));
const phrases = {...phraseReadings, '银行':'yin hang', '支行':'zhi hang', '投行':'tou hang', '器行':'qi hang', '车行':'che hang',
  '音乐':'yin yue', '乐器':'yue qi', '乐团':'yue tuan', '管乐':'guan yue', '奏乐':'zou yue',
  '调蓄':'tiao xu', '调音':'tiao yin', '调整':'tiao zheng', '调停':'tiao ting', '空调':'kong tiao',
  '长期':'chang qi', '长途':'chang tu', '长廊':'chang lang', '长距':'chang ju', '长屋':'chang wu', '超长':'chao chang',
  '王都':'wang du', '都市':'du shi'};
const phrasePattern = new RegExp('('+Object.keys(phrases).sort((a,b)=>b.length-a.length).join('|')+')','g');
const tokensByLabel = new Map();
function searchForms(label) {
  if (tokensByLabel.has(label)) return tokensByLabel.get(label);
  const tokens = label.split(phrasePattern).flatMap(segment => phrases[segment]?.split(' ') || Array.from(segment,c => sounds.get(c) || c))
    .map(token=>token.toLowerCase()).filter(token=>/[\da-z]/.test(token));
  const forms = [label.toLowerCase(),tokens.join(''),tokens.map(token=>token[0]).join('')];
  tokensByLabel.set(label,forms);
  return forms;
}

// LJ59B-PLACE-TYPE-PICKER: catalog paths alone supply the selectable leaves and their search names.
export function placeTypeChoices(types) {
  const byId = new Map(types.map(row => [row.id,row]));
  return Array.from(byId.values(),row => {
    const raw = canonicalPlaceTypeNode(row.id), node = raw || canonicalPlaceTypeNode(resolveCanonicalTypeId(row.id));
    const admin = row.id.startsWith('board-admin:');
    const middle = raw && canonicalPlaceTypeNode(raw.parentId);
    const root = middle ? canonicalPlaceTypeNode(middle.parentId) || middle : raw;
    const level = !raw ? 0 : !middle ? 1 : root===middle ? 2 : 3;
    const section = admin ? 'board' : node?.isPrivatePlace ? 'private' : node?.layer || row.layer;
    return {id:row.id,name:row.label || row.name,section,groupId:root?.id,groupLabel:root?.name,
      middleId:level===3 ? middle.id : null,middleLabel:level===3 ? middle.name : null,level,
      selectable:level===3 && raw.id.split('.').length===4 && raw.isLeaf!==false};
  });
}

export function searchPlaceTypes(choices, query) {
  const terms = String(query || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').normalize('NFC').split(/\s+/).filter(Boolean);
  return choices.filter(row => {
    if (!row.selectable) return false;
    const forms = [row.name,row.middleLabel,row.groupLabel,typeSections[row.section]].filter(Boolean).flatMap(searchForms);
    return terms.every(term=>forms.some(form=>form.includes(term)));
  });
}
