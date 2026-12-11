import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';

test('地图、地区、词条、设置、分类器及制作台搜索框停用浏览器填写提示',async()=>{
  const seen=new Set();
  for(const dir of ['ui','src']){
    for(const name of await readdir(new URL('../'+dir+'/',import.meta.url))){
      if(!/\.(?:html|js)$/.test(name)) continue;
      const source=await readFile(new URL('../'+dir+'/'+name,import.meta.url),'utf8');
      for(const [tag] of source.matchAll(/<input\b[^>]*>/g)){
        if(!/type="search"|id="search7"|data-(?:pk|mat)-el="search"|data-map-el="treeSearch"|placeholder="搜索已有地点全名"/.test(tag))continue;
        for(const attr of ['autocomplete="off"','autocorrect="off"','autocapitalize="off"','spellcheck="false"'])
          assert.ok(tag.includes(attr),name+' 缺 '+attr);
        assert.doesNotMatch(tag,/\bname="search"/);seen.add(name);
      }
    }
  }
  for(const file of ['desktop.html','portrait.html','map.js','place-type-picker.js','diagnostics.js','settings.js','materials.js','workbench-library-panels.js','cast-interaction-ui.js','place-exclusive-entries.js'])
    assert.ok(seen.has(file),file);
});
