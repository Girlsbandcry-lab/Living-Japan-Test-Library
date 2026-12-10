import {educationAndWorkAnchors} from '../src/cast-character-reader.js';
import {foldSmartKey} from '../src/smart-name-folding.js';
import {navigationCoordinates} from '../src/living-area-map.js';
import {castAvatarScope, createCastAvatarLookup, createCastAvatarPreferences} from '../src/map-cast-avatar.js';
import {placeReferenceCategory,placeReferenceType} from '../src/place-metadata.js';

const compact = name => foldSmartKey(String(name || ''), {compactSpaces:true});
function hasCoordinates(entity) {
  const point = navigationCoordinates(entity);
  return Array.isArray(point) ? point.length >= 2 && point.slice(0,2).every(Number.isFinite)
    : (Number.isFinite(point?.longitude) && Number.isFinite(point?.latitude)) ||
      (Number.isFinite(point?.mapX) && Number.isFinite(point?.mapY));
}

export function collectCastAnchors(snapshot = {}) {
  const anchors = [];
  for (const person of snapshot.anchoredCharacters || []) {
    const {school,work} = educationAndWorkAnchors(person);
    const places = [['住处',person.home],['学校',school],['工作',work]];
    for (const place of person.hangouts || []) places.push(['常去',place]);
    for (const [kind,place] of places) {
      if (!place?.path && !place?.entityId) continue;
      const title = place.placeName || String(place.path || '').split(/[·›]/u).at(-1).trim();
      anchors.push({name:person.name,kind,placeLabel:place.storyName || title,entityId:place.entityId || '',path:place.path || '',query:title});
    }
  }
  return anchors;
}

export function buildMapCastRows(snapshot = {}, options = {}) {
  const {context = {}, mapId = 'japan', workKey = '', selectedAvatar} = options;
  const scope = castAvatarScope(context,mapId,workKey);
  const preferences = options.preferences || createCastAvatarPreferences(context,scope);
  const identity = createCastAvatarLookup(context,selectedAvatar);
  const byName = new Map();
  for (const anchor of snapshot.anchoredCharacters || []) {
    for (const name of [anchor.name,...(anchor.aliases || [])]) if (name && !byName.has(compact(name))) byName.set(compact(name),anchor);
  }
  const anchors = options.anchors || collectCastAnchors(snapshot);
  const rows = [];
  for (const character of snapshot.characters || []) {
    const name = String(character?.name || '').trim();
    if (!name) continue;
    const id = String(character.id || compact(name));
    const ac = byName.get(compact(name));
    const {characterKey,cardUrl} = identity(ac?.name || name,ac);
    const pref = preferences.read(characterKey);
    const attached = ac ? anchors.filter(p => p.name === ac.name) : [];
    const guessed = snapshot.sourceKind === 'local_fallback' && !character.isManuallyBound && !character.isPresent &&
      !String(character.matchedLevel || '').startsWith('manual') && attached.some(p => p.path === character.rawPath);
    const livePlace = !guessed && !character.isUnknown ? character.placeEntity || (character.isPresent ? snapshot.mainPlace : null) : null;
    const entity = livePlace || null;
    const nickname = ac?.aliases?.[0] || name;
    const placeLabel = entity?.name || entity?.label || (!guessed && !character.isUnknown ? character.shortLabel : '') || '位置待确认';
    const placeType = entity ? placeReferenceCategory(entity,options.data)?.name || entity.displayType || entity.type || placeReferenceType(entity,options.data) : '';
    const activity = character.status || (!guessed ? character.remark : '') || '';
    let intro = '';
    for (const text of [entity?.shortIntro, entity?.summary, activity]) {
      if (typeof text !== 'string') continue;
      const sentence = text.trim().split(/(?<=[。！？!?])|\r?\n/u,1)[0].trim();
      if (sentence && ![name,nickname,placeLabel,placeType].includes(sentence)) { intro=sentence; break; }
    }
    const kinds = [...new Set(attached.map(anchor => anchor.kind))];
    const stamp = kinds.includes('学校') && kinds.includes('工作') ? '学校+工' :
      kinds.find(kind => kind === '学校' || kind === '工作') || kinds[0] || '';
    const tone = Array.from(name).reduce((sum, char) => sum + char.codePointAt(0), 0) % 4;
    rows.push({
      id, name, nickname, alias:nickname === name ? '' : nickname, characterKey, entity, visible:pref.visible,
      isPresent:Boolean(character.isPresent), isManuallyBound:Boolean(character.isManuallyBound),
      activity, placeLabel, placeType, intro,
      cardUrl, hasUpload:Boolean(pref.upload), avatarSource:pref.source,
      avatarUrl:pref.source === 'upload' ? pref.upload : pref.source === 'card' ? cardUrl : '',
      canFocus:Boolean(entity && (options.canFocus || hasCoordinates)(entity)),
      canDestination:Boolean(entity && (options.canDestination || hasCoordinates)(entity)),
      anchors:attached, stamp, tone,
    });
  }
  return rows;
}
