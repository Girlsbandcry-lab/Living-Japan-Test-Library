import { withFileWriteLock } from './file-write-lock.js';
import { retireProfileScaffolds } from './upgrade-profile.js';
import { storageUpgradeMarker, storageUpgradeVersion } from './storage-upgrade-entry.js';
const regionRegistry = 'living-japan-region-packs.json';
const authorCatalog = 'living-japan-author-catalog.json';
const materialLock = 'living-japan-shared-material-bodies';
const profileName = /^living-japan-(?:user-[\w.-]+|map-user-[a-f0-9]{64})\.json$/;
const receiptName = /^living-japan-material-receipts-([\w.-]+)\.json$/;
const bodyName = /^living-japan-material-body-([a-f0-9]{64})\.json$/;
const packName = /^living-japan-pack-([a-f0-9]{64})\.json\.gz$/;
const authorName = /^living-japan-(author-release|content-block)-([a-f0-9]{64})\.json$/;
const validHash = /^[a-f0-9]{64}$/;

async function verifiedWrite(store, data) {
  await store.write(data);
  if (JSON.stringify(await store.read()) !== JSON.stringify(data)) throw Error('升级资料写后核对失败：' + store.filename);
}

function readInventory(fetcher, headers) {
  const request = (path, data) => fetcher(path,{method:'POST',credentials:'same-origin',headers,body:JSON.stringify(data)});
  return {
    async list() {
      const response = await request('/api/data-maid/report',{});
      if (!response.ok) throw Error('酒馆文件清单暂不可用（' + response.status + '）');
      const {report,token} = await response.json();
      try {
        if (!Array.isArray(report?.files) || !token) throw Error('酒馆未返回文件清单');
        return new Set(report.files.map(item=>item.name));
      } finally {
        if (token) await request('/api/data-maid/finalize',{token});
      }
    },
    async existing(names) {
      if (!names.length) return [];
      const urls = names.map(name=>'user/files/' + name);
      const response = await request('/api/files/verify',{urls});
      if (!response.ok) throw Error('酒馆未能确认存档清单（' + response.status + '）');
      const found = await response.json();
      return names.filter((name,i)=>found[urls[i]] === true);
    },
    async remove(name) {
      const response = await request('/api/files/delete',{path:'user/files/' + name});
      if (!response.ok && response.status !== 404) throw Error('无法移除退役文件：' + name + '（' + response.status + '）');
    },
  };
}

async function migrateProfiles(names, transportFor, migrateEvents) {
  const bodyHashes = new Set();
  for (const name of names) {
    if (!profileName.test(name)) continue;
    await withFileWriteLock(name,async () => {
      const store = transportFor(name), profile = await store.read();
      if (profile == null) return;
      if (profile.productId && profile.productId !== 'living-japan' || Number(profile.storageVersion || 1) > 1) throw Error('无法识别个人存档版本：' + name);
      for (const row of Object.values(profile.materialLibrary?.fragments || {})) {
        if (validHash.test(row.sharedBodyRef?.hash)) bodyHashes.add(row.sharedBodyRef.hash);
        if (validHash.test(row.bodyRef?.hash)) bodyHashes.add(row.bodyRef.hash);
      }
      const eventsChanged = await migrateEvents(profile);
      if (retireProfileScaffolds(profile) || eventsChanged) {
        profile.revision = (profile.revision ?? 0) + 1;
        await verifiedWrite(store,profile);
      }
    });
  }
  return bodyHashes;
}

async function collectPacks(names, transportFor, remove) {
  await withFileWriteLock(regionRegistry,async () => {
    const store = transportFor(regionRegistry), registry = await store.read();
    if (registry && (![1,2].includes(registry.schemaVersion) || !registry.packages || !registry.chunks)) throw Error('无法识别地区安装目录');
    const retained = new Set();
    for (const item of Object.values(registry?.packages || {})) {
      for (const hash of item.retainedPending || []) retained.add(hash);
      for (const version of [item.installed,item.pending].filter(Boolean)) {
        for (const row of version.manifest.chunks) {
          if (!validHash.test(row.sha256)) throw Error('地区版本的内容摘要无效');
          retained.add(row.sha256);
        }
      }
    }
    for (const name of names) {
      const match = packName.exec(name);
      if (match && !retained.has(match[1])) await remove(name);
    }
    if (!registry) return;
    let changed = false;
    for (const hash of Object.keys(registry.chunks)) {
      if (!retained.has(hash)) { delete registry.chunks[hash]; changed = true; }
    }
    for (const field of ['cleanup','legacyMetroCleanup']) {
      if (Object.hasOwn(registry,field)) { delete registry[field]; changed = true; }
    }
    if (changed) await verifiedWrite(store,registry);
  });
}

async function collectMaterialBodies(names, retained, transportFor, remove) {
  const candidates = [...names].filter(name=>bodyName.test(name));
  const receipts = new Set([...names].filter(name=>receiptName.test(name)));
  // Finish v1 receipts on every board before collecting their former redirect blobs.
  for (const name of receipts) {
    const store = transportFor(name);
    let receipt = await store.read();
    if (receipt == null) continue;
    if (receipt.version === 1) {
      const {createSharedMaterials} = await import('./shared-materials.js');
      await createSharedMaterials({mapId:receiptName.exec(name)[1],transportFor}).load();
      receipt = await store.read();
    }
    if (receipt.version !== 2 || !Array.isArray(receipt.works)) throw Error('无法识别词条收稿目录：' + name);
    for (const work of receipt.works) for (const edition of work.versions) for (const row of edition.fragments) {
      if (!validHash.test(row.bodyRef?.hash)) throw Error('词条收稿目录的正文摘要无效');
      retained.add(row.bodyRef.hash);
    }
  }
  for (const name of candidates) if (!retained.has(bodyName.exec(name)[1])) await remove(name);
}

async function collectRetiredAuthorData(names,transportFor,remove) {
  const candidates = [...names].filter(name=>authorName.test(name));
  if (!candidates.length) return;
  await withFileWriteLock(authorCatalog,async () => {
    const catalog = await transportFor(authorCatalog).read();
    if (catalog && (!Array.isArray(catalog.maps) || ![1,2].includes(catalog.schemaVersion))) throw Error('无法识别作者文件目录');
    const releases = new Set();
    function remember(edition) {
      if (edition?.hash) releases.add(edition.hash);
      if (edition?.mapSnapshot?.release) remember(edition.mapSnapshot.release);
      for (const previous of edition?.previous || []) remember(previous);
    }
    for (const map of catalog?.maps || []) {
      remember(map.release);
      remember(map.mapSelection?.snapshot?.release);
      for (const geometry of map.geometries || []) remember(geometry.release);
      for (const work of map.works || []) remember(work);
    }
    const blocks = new Set();
    const {createContentReleases} = await import('./content-releases.js');
    const publications = createContentReleases(transportFor);
    for (const hash of releases) for (const ref of await publications.storageRefs({hash})) blocks.add(ref);
    // clearRetired only marks a block after all editions release it. Preserve unindexed drafts with real prose.
    for (const name of candidates) {
      const [,kind,hash] = authorName.exec(name);
      if ((kind === 'author-release' ? releases : blocks).has(hash)) continue;
      const record = await transportFor(name).read();
      if (record?.format === 'living-japan-retired-author-data' && Object.keys(record).length === 1) await remove(name);
    }
  });
}

// LJ-QUEUE-3.5.4: sweep one account against all its edition references before publishing the completion mark.
export async function upgradeAccountStorage({transportFor, mapIds, profileFiles = [], fetcher=globalThis.fetch,
  headers={}, inventory=readInventory(fetcher,{'Content-Type':'application/json',...headers}), migrateEvents}) {
  const marker = transportFor(storageUpgradeMarker);
  return withFileWriteLock(storageUpgradeMarker,async () => {
    if ((await marker.read())?.version === storageUpgradeVersion) return;
    const names = await withFileWriteLock(materialLock,async () => {
      const found = await inventory.list();
      // The Tavern excludes actual chat attachments from its loose-file report. Known
      // board profiles and receipt catalogs still count as live roots in that case.
      const known = [...profileFiles,...mapIds.map(id=>'living-japan-material-receipts-' + id + '.json')];
      const unlisted = known.filter(name=>!found.has(name));
      const existing = inventory.existing ? await inventory.existing(unlisted) : unlisted;
      const roots = new Set([...found, ...existing]);
      const bodyHashes = await migrateProfiles(roots,transportFor,migrateEvents);
      await collectMaterialBodies(roots,bodyHashes,transportFor,inventory.remove);
      return found;
    });
    await collectPacks(names,transportFor,inventory.remove);
    await collectRetiredAuthorData(names,transportFor,inventory.remove);
    await verifiedWrite(marker,{version:storageUpgradeVersion});
  });
}
