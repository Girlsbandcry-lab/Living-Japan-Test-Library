import { educationAndWorkAnchors } from './cast-character-reader.js';
import { isPresentPathKeyword, isUnknownPathKeyword, stripTrailingPlaceRemark } from './cast-place-path.js';
import { surfaceNameOf } from './place-surface-names.js';
import { maskTimeLocChapters } from './structured-scene-fields.js';

const oneLine = value => String(value ?? '').replace(/\s+/gu, ' ').trim();
const namesOf = person => [person.name, ...(person.aliases || [])].map(oneLine).filter(Boolean);
const personIntent = /找|(?:去|想|要)见|探望|探班|会合|碰面|会面|当班|值班|打工|常去|老地方|平时.{0,15}(?:店|学校|公司|住处)|(?:等|堵)[他她]|[他她](?:们)?(?:家|的(?:家|店|学校|公司|住处)|在哪)/u;
const visibleInput = input => maskTimeLocChapters(String(input || '').replace(/<!--[\s\S]*?(?:-->|$)/gu, ''));

function mentionsIn(text, roster) {
  const occurrences = [];
  for (const person of roster) {
    for (const name of namesOf(person)) {
      for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + name.length)) {
        occurrences.push({person, start:at, end:at+name.length});
      }
    }
  }
  occurrences.sort((a,b) => a.start - b.start || b.end - a.end);
  const mentioned = new Set();
  let longest;
  for (const hit of occurrences) {
    if (longest && longest.end >= hit.end && (hit.start !== longest.start || hit.end !== longest.end)) continue;
    mentioned.add(hit.person);
    longest = hit;
  }
  return roster.filter(person => mentioned.has(person));
}

export function semanticAnchorPeople(input, state, recent = []) {
  const text = visibleInput(input);
  if (!personIntent.test(text)) return [];
  const roster = state?.anchoredCharacters || [];
  const explicit = mentionsIn(text, roster);
  if (explicit.length || !/[她他]|对方|老地方/u.test(text)) return explicit;
  if (roster.length === 1) return roster;
  for (let i = recent.length - 1; i >= 0; i--) {
    const people = mentionsIn(recent[i], roster);
    if (people.length) return people;
  }
  return [];
}

function lastPlace(character, state) {
  if (!character || character.isUnknown || (state.sourceKind === 'local_fallback' && !character.isManuallyBound)) return null;
  const raw = oneLine(stripTrailingPlaceRemark(character.rawPath).path);
  const entity = character.placeEntity || (character.isPresent ? state.mainPlace : null);
  const path = raw && !isPresentPathKeyword(raw) && !isUnknownPathKeyword(raw) ? raw :
    oneLine(surfaceNameOf(entity) || character.shortLabel);
  if (!path || isPresentPathKeyword(path) || isUnknownPathKeyword(path)) return null;
  return {path, entity: character.matchedLevel === 'fallback_parent' ? null : entity || null};
}

// LJ-3.2-CAST-FACTS: one public line per person, shared by the prompt and its place lookup.
export function semanticCastFacts({settings = {}, state = {}, input = '', recent = []} = {}) {
  if (settings.castTrackingEnabled === false) return {text:'', places:[]};
  const byName = new Map();
  const aliasOwners = new Map();
  for (const anchor of state.anchoredCharacters || []) {
    const name = oneLine(anchor.name);
    if (!name) continue;
    byName.set(name, {anchor});
    for (const alias of namesOf(anchor).slice(1)) {
      if (aliasOwners.has(alias) && aliasOwners.get(alias) !== name) aliasOwners.set(alias, null);
      else aliasOwners.set(alias, name);
    }
  }
  for (const character of state.characters || []) {
    const location = lastPlace(character, state);
    const name = oneLine(character.name);
    if (!name || !location) continue;
    const owner = byName.has(name) ? name : aliasOwners.has(name) ? aliasOwners.get(name) : name;
    if (!owner) continue;
    const entry = byName.get(owner) || {anchor:{name:owner, aliases:character.aliases || []}};
    entry.last = location;
    byName.set(owner, entry);
  }
  const roster = Array.from(byName.values(), entry => entry.anchor);
  const directlyNamed = mentionsIn(visibleInput(input), roster);
  const preferred = directlyNamed.length ? directlyNamed : semanticAnchorPeople(input,{anchoredCharacters:roster},recent);
  const lines = [], places = [];
  for (const anchor of new Set([...preferred, ...roster])) {
    const {school,work} = educationAndWorkAnchors(anchor);
    const slots = [['住处',anchor.home],['学校',school],['工作',work],...(anchor.hangouts || []).map(slot => ['常去',slot])];
    const parts = [];
    for (const [label,slot] of slots) {
      const path = oneLine(slot?.path);
      if (!path) continue;
      const storyName = oneLine(slot.storyName);
      parts.push(label+'：'+path+(storyName ? '（'+storyName+'）' : ''));
      places.push({path, ...(storyName ? {storyName} : {})});
    }
    const last = byName.get(oneLine(anchor.name)).last;
    if (last) {
      parts.push('上次位置：'+last.path);
      places.push(last);
    }
    if (!parts.length) continue;
    const [name,...aliases] = [...new Set(namesOf(anchor))];
    const displayName = name+(aliases.length ? '（'+aliases.join('、')+'）' : '');
    lines.push([displayName,...parts].join('｜'));
    if (lines.length === 20) break;
  }
  return {text:lines.join('\n'), places};
}
