import { boardProfileFilename } from './board-profiles.js';
import { upgradeBrowserCaches } from './metro-cache-migration.js';

export const storageUpgradeVersion = 1;
export const storageUpgradeMarker = 'living-japan-storage-upgrade.json';

export async function startStorageUpgrade({root, transportFor, boardIds, maps, headers}) {
  let storage;
  try { storage = globalThis.localStorage; } catch { /* Browser storage is optional. */ }
  await upgradeBrowserCaches(storage,()=>transportFor('living-japan-region-packs.json').read());
  if ((await transportFor(storageUpgradeMarker).read())?.version === storageUpgradeVersion) return;
  const {upgradeAccountStorage} = await import('./storage-upgrade.js');
  const {loadBundledEventTargets,migrateFlattenedEventState} = await import('./flattened-event-migration.js');
  const builtIn = new Set(boardIds);
  const mapIds = [...new Set([...boardIds,...maps.map(map=>map.mapId)])];
  const profileFiles = await Promise.all(mapIds.map(id=>boardProfileFilename(id,builtIn)));
  let targets;
  async function migrateEvents(profile) {
    const identityFields = [profile.livingJapanSettings?.groups,profile.settings?.groups,profile.materialLibrary,
      profile.livingJapanTextOverrides,profile.placeEdits,profile.personalPlaces,profile.customSlots].filter(Boolean);
    if (!identityFields.length) return false;
    const ids = JSON.stringify(identityFields);
    let changed = false;
    if (ids.includes('@shared/') || ids.includes('%40shared%2F')) {
      const before = JSON.stringify(profile);
      const {migratePersonalMaterialIds} = await import('./personal-material-ids.js');
      migratePersonalMaterialIds(profile,{japan:(profile.mapId || profile.boardId || 'japan') === 'japan'});
      changed = before !== JSON.stringify(profile);
    } else if (!/@T[0-9A-Z]{8}|%40T[0-9A-Z]{8}/.test(ids)) return false;
    targets ??= loadBundledEventTargets(async () => {
      const result = await fetch(new URL('data/materials/japan-ev-SDQ20261126.4.json',root));
      if (!result.ok) throw Error('读取旧活动编号失败（' + result.status + '）');
      return result.json();
    });
    return migrateFlattenedEventState(profile,await targets) || changed;
  }
  await upgradeAccountStorage({transportFor,mapIds,profileFiles,headers,migrateEvents});
}
