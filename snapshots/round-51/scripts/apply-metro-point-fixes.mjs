#!/usr/bin/env node
// Zero-dependency ESM patcher for Living Japan Capital Region point fixes (SDQ20261130).
// Supports in-memory row maps/arrays, extracted JSON/NDJSON tables, or region-data gzipped canonical chunks.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export function applyMetroPointFixesToRows(rowsInput, patch) {
  const isArray = Array.isArray(rowsInput);
  const byId = new Map(
    isArray ? rowsInput.map((row) => [row.id, row]) : Object.entries(rowsInput),
  );
  const stats = { reclassified: 0, shellsFlattened: 0, childrenReparented: 0, renamed: 0 };

  // 1. Apply V3.1 reclassifications
  for (const [id, fix] of Object.entries(patch.reclassifications || {})) {
    const row = byId.get(id);
    if (!row) continue;
    row.classificationId = fix.to;
    row.materialTypeId = fix.to;
    row.categoryCode = fix.categoryCode;
    row.type = fix.type;
    row.displayType = fix.displayType;
    row.typePathIds = [...fix.typePathIds];
    stats.reclassified++;
  }

  // 2. Flatten single-child nested shells (downgrade shell to poi + reparent child to ultimateParentId)
  const childMoveMap = new Map(); // childId -> { fromShellId, toParentId }
  for (const [shellId, hfix] of Object.entries(patch.hierarchyFixes || {})) {
    const shell = byId.get(shellId);
    if (shell) {
      shell.kind = hfix.downgradeKindTo || 'poi';
      if (Array.isArray(shell.related)) {
        shell.related = shell.related.filter((edge) => edge.kind !== 'contains');
        if (hfix.directParentId !== hfix.ultimateParentId) {
          shell.related = shell.related.map((edge) =>
            edge.kind === 'within' && edge.id === hfix.directParentId
              ? { ...edge, id: hfix.ultimateParentId }
              : edge,
          );
        }
      }
      stats.shellsFlattened++;
    }
    if (hfix.reparentChildId) {
      childMoveMap.set(hfix.reparentChildId, {
        fromShellId: shellId,
        toParentId: hfix.ultimateParentId,
      });
    }
  }

  for (const [childId, move] of childMoveMap.entries()) {
    // If childId itself was also a flattened shell in a 3-layer chain, its within edge was already pointed to ultimateParentId
    const child = byId.get(childId);
    if (child) {
      if (Array.isArray(child.related)) {
        let updated = false;
        child.related = child.related.map((edge) => {
          if (edge.kind === 'within' && edge.id === move.fromShellId) {
            updated = true;
            return { ...edge, id: move.toParentId };
          }
          return edge;
        });
        if (!updated && !child.related.some((e) => e.kind === 'within' && e.id === move.toParentId)) {
          child.related.unshift({ id: move.toParentId, kind: 'within', membershipKind: 'facility_member' });
        }
      }
      if (child.parentId === move.fromShellId) child.parentId = move.toParentId;
      stats.childrenReparented++;
    }
    const outerParent = byId.get(move.toParentId);
    if (outerParent && Array.isArray(outerParent.related)) {
      if (!outerParent.related.some((e) => e.kind === 'contains' && e.id === childId)) {
        outerParent.related.push({ id: childId, kind: 'contains', membershipKind: 'facility_member' });
      }
    }
  }

  // 3. Prepend parent facility prefix to bare generic sub-points while preserving originalName
  for (const [id, rfix] of Object.entries(patch.renames || {})) {
    const row = byId.get(id);
    if (!row) continue;
    if (!row.originalName) row.originalName = rfix.preserveOriginalName || row.name;
    row.name = rfix.toName;
    row.nameSurfaceVersion = 1;
    stats.renamed++;
  }

  return { rows: rowsInput, stats };
}

async function main() {
  const args = process.argv.slice(2);
  const patchArgIdx = args.indexOf('--patch');
  const patchPath = patchArgIdx >= 0 ? args[patchArgIdx + 1] : path.resolve(import.meta.dirname, 'metro-point-fixes-SDQ20261130.json');
  const patch = JSON.parse(fs.readFileSync(patchPath, 'utf8'));

  const taxIdx = args.indexOf('--verify-taxonomy');
  if (taxIdx >= 0) {
    const taxUrl = new URL('file://' + path.resolve(args[taxIdx + 1]));
    const tax = await import(taxUrl.href);
    const allNodes = new Map([...tax.IN_PLACE_TAXONOMY_V3, ...tax.EX_PLACE_TAXONOMY_V3].map((r) => [r.id, r]));
    const parentIds = new Set([...allNodes.values()].map((r) => r.parentId).filter(Boolean));
    let checked = 0;
    for (const [id, fix] of Object.entries(patch.reclassifications)) {
      const node = allNodes.get(fix.to);
      if (!node || parentIds.has(fix.to)) throw new Error(`Invalid or non-leaf target ${fix.to} on ${id}`);
      if (node.prefix !== fix.categoryCode || node.name !== fix.type) {
        throw new Error(`Label/prefix mismatch on ${id}: expected ${node.prefix}/${node.name}, got ${fix.categoryCode}/${fix.type}`);
      }
      checked++;
    }
    console.log(JSON.stringify({ ok: true, verifiedReclassifications: checked, taxonomyNodes: allNodes.size }));
    return;
  }

  const inputIdx = args.indexOf('--input');
  const outputIdx = args.indexOf('--output');
  if (inputIdx >= 0 && outputIdx >= 0) {
    const inFile = path.resolve(args[inputIdx + 1]);
    const outFile = path.resolve(args[outputIdx + 1]);
    const rawBuf = fs.readFileSync(inFile);
    const isGz = inFile.endsWith('.gz');
    const jsonText = (isGz ? zlib.gunzipSync(rawBuf) : rawBuf).toString('utf8');
    const data = JSON.parse(jsonText);
    const targetRows = Array.isArray(data) ? data : data.rows || data.places || data;
    const { stats } = applyMetroPointFixesToRows(targetRows, patch);
    const outText = JSON.stringify(data);
    fs.writeFileSync(outFile, isGz ? zlib.gzipSync(Buffer.from(outText, 'utf8')) : outText);
    console.log(JSON.stringify({ ok: true, inFile, outFile, stats }));
    return;
  }

  console.log('Usage: node apply-metro-point-fixes.mjs --verify-taxonomy ./place-taxonomy-v3.js | --input <in.json[.gz]> --output <out.json[.gz]> [--patch ./metro-point-fixes-SDQ20261130.json]');
}

if (import.meta.url === 'file://' + path.resolve(process.argv[1] || '')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
