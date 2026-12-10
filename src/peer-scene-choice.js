import { automaticPeerScenes } from './peer-quota-profiles.js';
import { stripEjsTemplates } from './sub-api-text.js';

// LJ-QUEUE-2.5-LIGHT: only the current automatic scene menu can authorize a per-turn choice.
export function peerSceneChoices(settings) {
  if (settings?.peerQuotaScene !== 'auto') return [];
  let personalCount = 0;
  return automaticPeerScenes(settings).map(([id,name,shortName],i) => ({
    id, name:stripEjsTemplates(shortName || name).replace(/\s+/gu,' ').trim(),
    code:shortName ? String(i+1) : 'P'+(++personalCount),
  }));
}

export function peerSceneMenu(choices) {
  return choices.map(({code,name}) => (code.startsWith('P') ? ' ' : '')+code+name).join('');
}

export function peerSceneFromCode(choices,value) {
  return choices.find(choice=>choice.code === value.toUpperCase())?.id ||
    choices.find(choice=>choice.id === value)?.id;
}
