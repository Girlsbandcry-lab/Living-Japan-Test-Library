import {isInternalLivingJapanEntry, resolveCharacterPrimaryWorldbookName} from './cast-character-reader.js';
import {companionSetupKey} from './companion-worldbook.js';

// LJ-3.2-WORLD-SETTING: remember one book UID per active work selection; read its live text only on demand.
export function semanticWorldScope(board = {}, ctx = {}) {
  const mapId = board?.mapId || board?.id || 'japan';
  const works = board?.works || (board?.work ? [board.work] : []);
  const sources = [board?.mapFile, ...works].filter(file => file && !file.bundled && file.authorId)
    .map(file => JSON.stringify([file.authorId, file.workId || '']));
  if (sources.length) return JSON.stringify([mapId, 'works', ...new Set(sources.sort())]);
  const book = ctx.groupId != null && ctx.groupId !== '' ? ctx.chatMetadata?.world_info :
    resolveCharacterPrimaryWorldbookName(ctx.characters?.[ctx.characterId]);
  const source = book ? ['book', book] : ['card', companionSetupKey(ctx)];
  return source[1] ? JSON.stringify([mapId, ...source]) : '';
}

export function semanticWorldChoice(data, scope) {
  return data?.extensionUi?.semanticWorldSettings?.[scope] || null;
}

export function setSemanticWorldChoice(data, scope, choice) {
  if (!scope) return;
  if (choice) {
    const ui = data.extensionUi ||= {};
    (ui.semanticWorldSettings ||= {})[scope] = {bookName:choice.bookName, uid:choice.uid, title:choice.title};
  } else if (data.extensionUi?.semanticWorldSettings) {
    delete data.extensionUi.semanticWorldSettings[scope];
    if (!Object.keys(data.extensionUi.semanticWorldSettings).length) delete data.extensionUi.semanticWorldSettings;
  }
}

export async function readSemanticWorldSetting(data, board, ctx = {}) {
  if (!data?.extensionUi?.semanticWorldSettings) return '';
  const choice = semanticWorldChoice(data, semanticWorldScope(board, ctx));
  if (!choice?.bookName || choice.uid == null || typeof ctx.loadWorldInfo !== 'function') return '';
  try {
    const entries = (await ctx.loadWorldInfo(choice.bookName))?.entries;
    if (!entries) return '';
    const uid = String(choice.uid);
    let entry = entries[uid];
    if (!entry || String(entry.uid ?? uid) !== uid) {
      entry = Object.values(entries).find(row => row && String(row.uid) === uid);
    }
    if (isInternalLivingJapanEntry(entry, choice.bookName)) return '';
    const content = String(entry?.content || '').trim();
    const title = String(entry?.comment || '').trim();
    return content && title ? title + '\n' + content : content;
  } catch {
    return '';
  }
}
