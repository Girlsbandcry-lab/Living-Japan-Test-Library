// Synchronize the committed installer with an engineering checkout. Run tests there before publishing.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const [installer, engineering, previous, action = 'prepare'] = process.argv.slice(2);
if (!installer || !engineering || !previous || !['prepare', 'prepare-main', 'verify', 'publish'].includes(action)) {
  throw Error('Usage: node sync-release.mjs INSTALLER ENGINEERING PREVIOUS_MAIN [prepare|prepare-main|verify|publish]');
}
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { maxBuffer: 32 * 1024 * 1024 });
const line = (cwd,...args) => git(cwd,...args).toString().trim();
const names = (cwd,...args) => git(cwd,...args).toString().split('\0').filter(Boolean);
const roots = ['README.md', 'assets', 'data', 'index.js', 'manifest.json', 'src', 'style.css', 'ui'];
const runtime = cwd => new Map(names(cwd,'ls-tree','-r','-z','HEAD','--',...roots).map(record => {
  const [meta,path] = record.split('\t'); return [path,meta];
}));
if (names(installer, 'ls-tree','-z','--name-only','HEAD').sort().join('|') !== roots.join('|')) throw Error('Installer root differs from whitelist');
git(installer, 'merge-base','--is-ancestor', previous, 'HEAD');
const version = JSON.parse(git(action === 'prepare-main' ? engineering : installer,'show','HEAD:manifest.json')).version;
const board = git(installer, 'show', 'HEAD:src/boards.js');
if (board.length !== 15002 || createHash('sha256').update(board).digest('hex') !== '692cd2c76a688dd5af1de3c583a15ba87873b58a73914b1a9a36da198fc9fc6d') throw Error('boards.js fingerprint mismatch');
const region = JSON.parse(git(installer,'show','HEAD:data/region-pack-source.json')).catalogUrl;
if (!region?.startsWith('https://') || !region.includes('/region-data/')) throw Error('Region catalog must use the public region-data branch');
const changes = names(installer,'diff','--no-renames','--name-only','-z',previous,'HEAD');
let installerPathCount = changes.length;
const files = new Set(names(installer,'ls-tree','-r','-z','--name-only','HEAD'));
if (action === 'prepare-main') {
  // LJ-SOURCE-TO-INSTALLER: copy only committed runtime differences into the installer worktree.
  const main = runtime(installer), source = runtime(engineering);
  const changed = [...new Set([...main.keys(), ...source.keys()])].filter(path => main.get(path) !== source.get(path));
  if (changed.length && (git(installer,'status','--porcelain','-z','--',...changed).length ||
      changed.some(path => !main.has(path) && existsSync(resolve(installer,path))))) {
    throw Error('Installer has local changes on a path required by this release');
  }
  for (const path of changed) {
    const target = resolve(installer,path);
    if (!source.has(path)) { unlinkSync(target); continue; }
    mkdirSync(dirname(target),{recursive:true});
    writeFileSync(target,git(engineering,'show','HEAD:'+path));
  }
  installerPathCount = changed.length;
} else if (action === 'prepare') {
  for (const path of changes) {
    const target = resolve(engineering,path);
    if (!files.has(path)) { if (existsSync(target)) unlinkSync(target); continue; }
    const bytes = git(installer,'show','HEAD:' + path);
    if (/\.(?:md|js|json|css|html)$/i.test(path) && bytes.includes(13)) throw Error('Expected LF: ' + path);
    mkdirSync(dirname(target),{ recursive:true });
    writeFileSync(target,bytes);
  }
} else {
  const main = runtime(installer), source = runtime(engineering);
  if (main.size !== source.size || [...main].some(([path,blob]) => source.get(path) !== blob)) throw Error('Runtime trees differ');
  for (const cwd of [engineering, installer]) if (!/^\- 扩展 v.*$/m.exec(git(cwd,'show','HEAD:README.md').toString())?.[0].includes(version)) throw Error('README version differs');
  if (action === 'publish') {
    for (const [cwd,branch] of [[installer,'main'],[engineering,'source']]) {
      if (line(cwd,'branch','--show-current') !== branch) throw Error('Unexpected branch');
      git(cwd,'fetch','origin',branch);
      git(cwd,'merge-base','--is-ancestor','FETCH_HEAD','HEAD');
    }
    for (const [cwd,branch] of [[installer,'main'],[engineering,'source']]) git(cwd,'push','origin','HEAD:refs/heads/'+branch);
  }
}
console.log(version,action,installerPathCount,'installer paths');
