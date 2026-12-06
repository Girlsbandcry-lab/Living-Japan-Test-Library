import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import textScript from '../../src/legacy/text-script.js';
import {registeredActivationNames,surfaceContextActivationNames} from '../../src/place-surface-names.js';
import {foldSmartKey} from '../../src/smart-name-folding.js';

const stage=process.argv[2],read=name=>JSON.parse(readFileSync(join(stage,name),'utf8'));
const converter=textScript.createConverter(read('runtime/data/runtime/runtime.json').textConversion);
const variants=word=>[word,converter.toSimplified(word),converter.toTraditional(word)];
const key=word=>word.trim().normalize('NFKC').toLocaleLowerCase().replace(/\s+/gu,' ');
const counts={},examples={};
for(const [id,row] of Object.entries(read('r46-archive-hits.json'))){
  const archived=key(row.originalName);
  const sources={
    surface:variants(row.name),
    registered:registeredActivationNames(row).flatMap(variants),
    context:surfaceContextActivationNames(row).flatMap(variants),
    brand:[row.chainBrand,...(row.chainBrandAliases||[])].filter(Boolean).flatMap(variants),
  };
  let found=Object.entries(sources).find(([,words])=>words.some(word=>key(word)===archived))?.[0];
  if(!found&&foldSmartKey(row.name)===foldSmartKey(row.originalName))found='surfaceFold';
  assert.ok(found,`An archived name has no independent activation source: ${id} ${row.originalName}`);
  counts[found]=(counts[found]||0)+1;
  if(!examples[found])examples[found]={id,surface:row.name,archived:row.originalName};
}
writeFileSync(join(stage,'archive-origins.json'),JSON.stringify({counts,examples}));
