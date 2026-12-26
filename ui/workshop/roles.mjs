// HD-STUDIO-WRITERS · 各岗共用同一组预设标识和回件题头，不依赖工程资料。
export const termNames={category:'分类正文',nature:'环境词条',event:'活动词条'};
export const termRole=role=>Object.hasOwn(termNames,role);
export const isWriter=role=>role==='write'||termRole(role);

const writerTitles={
  writer:'【地点写手构思】',category:'【分类写手构思】',nature:'【环境写手构思】',event:'【活动写手构思】'
};
export const leadTitle='【山雀统筹推演】';
export const thoughtTitles=[leadTitle,...Object.values(writerTitles),'【造景师空间构思】','【分类造景构思】','【天象物候构思】','【节俗现场构思】'];
const writerIds=suffix=>new Set(Object.keys(writerTitles).map(k=>'hd-'+k+'-'+suffix));
const locks=writerIds('cot-lock'),archives=writerIds('archived-host');
export const writerLock=id=>locks.has(id);
const leadLocks=new Set(['hd-lead-cot-lock','1f1070d0-8eeb-4e74-88c2-7ab1e77356fb']);
export const studioLock=id=>leadLocks.has(id)||writerLock(id);
export const writerArchive=id=>archives.has(id);
