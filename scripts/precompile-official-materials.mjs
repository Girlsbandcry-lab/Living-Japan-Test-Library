import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { cleanMaterialFragment } from '../src/material-leaf-import.js';
import { validateComponentFile } from '../src/portable-components.js';
import {flattenEventPublication,officialFragmentFields} from '../src/official-material-publication.js';

const files = ['japan-ev-SDQ20261126.4', 'japan-venues-gemini-v2', 'japan-outdoor-gemini-v2'];
const check = process.argv.includes('--check');
for (const file of files) {
  const url = new URL('../data/materials/' + file + '.json', import.meta.url);
  let release = JSON.parse(await readFile(url, 'utf8'));
  const layer = release.layer || 'EV';
  if (layer === 'EV' && !release.fragments.every(f => f.subjectId)) {
    release = flattenEventPublication(release,new Set(release.fragments.map(f => f.categoryId)));
    assert.equal(release.categories.length,85);
  }
  const pieces = release.fragments || Object.values(release.subjects).flatMap(s => [s.base,...s.slices].filter(Boolean));
  for (const f of pieces) {
    const cleaned = officialFragmentFields(cleanMaterialFragment(f,layer));
    assert.equal(cleaned.body, f.body, '请先核对有原稿变化的 ' + f.id);
    for (const key of Object.keys(f)) delete f[key];
    delete cleaned.bodyRef;
    Object.assign(f,cleaned);
    f.bodyRef = {hash:createHash('sha256').update(f.body).digest('hex'),hasText:Boolean(f.body.trim()),charCount:[...f.body.trim()].length};
  }
  release.precompiled = 1;
  const validation = validateComponentFile(release);
  assert.deepEqual(validation.errors,[]);
  const output = JSON.stringify(release) + '\n';
  if (check) assert.ok(await readFile(url, 'utf8') === output, file+' 的预编译信息已过期');
  else await writeFile(url,output);
  console.log(file, pieces.length, pieces.reduce((n,f) => n+[...f.body].length,0));
}
