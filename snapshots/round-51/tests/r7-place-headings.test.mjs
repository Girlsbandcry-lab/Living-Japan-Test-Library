import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createSearchResultItem} from '../src/search-result.js';
import {searchNumber,searchMetadata} from '../ui/place-heading.js';
import {createRelatedPanel} from '../ui/related-panel.js';

const shop={id:'test-cafe',name:'店名很长的机场点心铺',displayType:'甜甜圈与华夫饼连锁店',adminNodes:[{id:'admin:jp',name:'日本'},{id:'ward',name:'大田区'}]};
test('a search row displays the whole category once and keeps its administrative subtitle',()=>{
  const item=createSearchResultItem(shop),title=item.name,meta=searchMetadata(item.type,item.metaText);
  assert.equal(item.metaText,'大田区');
  assert.equal(createSearchResultItem({...shop,adminNodes:[]}).metaText,'');
  assert.equal((title+meta).split(item.type).length,2);
  assert.ok(meta.indexOf(item.type)<meta.indexOf('大田区'));
  assert.equal(title, shop.name);
  assert.match(searchNumber(12,true,true), /^<span>12<\/span><svg[^>]*data-place-mark="both"/);
});
test('the related list correctly projects all three marks while keeping its navigation and append actions',async()=>{
  const rows=['favorite','content','both','none'].map((type,i)=>({...shop,id:type,name:shop.name+i}));
  const host={firstElementChild:null,querySelector:()=>null};
  let done,fail;const painted=new Promise((resolve,reject)=>{done=resolve;fail=reject});
  const panel=createRelatedPanel({catalog:{relatedDisplay:async()=>rows},favoriteIds:()=>[],summary:()=>'',escape:String,
    mapListType:r=>r.displayType,placeMarks:()=>r=>({favorite:['favorite','both'].includes(r.id),hasContent:['content','both'].includes(r.id)}),
    redraw(){panel.render(host);done()},onError:fail});
  panel.select({id:'parent'},0);await painted;
  for(const kind of ['favorite','content','both'])assert.equal(host.innerHTML.split('data-place-mark="'+kind+'"').length,2);
  assert.equal(host.innerHTML.replace(/<[^>]+>/g,'').split(shop.displayType).length,5);
  assert.equal(host.innerHTML.split('data-related-action="choose"').length,5);
  assert.equal(host.innerHTML.split('data-related-action="append"').length,5);
  panel.destroy();
});
test('search and list surfaces retain complete category text; directory corner medals remain out of flow',async()=>{
  const modules=await Promise.all(['map.js','browse.js','related-panel.js','place-reading.css'].map(name=>readFile(new URL('../ui/'+name,import.meta.url),'utf8')));
  const [map,browse,related,css]=modules;
  assert.match(map,/searchMetadata\(item.type,/);
  assert.match(browse,/class="lj-name">\$\{esc\(name\)\}<\/span><span class="lj-place-subline">/);
  assert.match(browse,/focusFavoriteIcon\(mark\)/);assert.doesNotMatch(browse,/listHeading\(/);
  assert.match(related,/listHeading\(typeTag,/);
  assert.doesNotMatch(css,/\.lj-reading-type/);
  assert.doesNotMatch(css.match(/\.lj-place-chip\s*\{[^}]+/)[0],/ellipsis|max-width:\s*[47]/);
  assert.match(css,/\.lj-chip-end>\.lj-place-medal\s*\{\s*position:\s*absolute/);
});
