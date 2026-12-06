'use strict';

const {run} = require('./audit-round48-host.cjs');
const {orderCases} = require('./audit-round51-order.cjs');
const {dailyCases} = require('./audit-round51-daily.cjs');
const regionCatalog = require('../data/region-pack-source.json').catalogUrl.split('/').at(-1);

const [layout='desktop',theme='day',suite='all'] = process.argv.slice(2);
async function runCases(api) {
  if (suite==='all' || suite==='order') api.frame=await orderCases(api);
  if (suite==='all' || suite==='daily') api.frame=await dailyCases(api);
  if (suite==='all' || suite==='works') await require('./audit-round51-works.cjs').workCases(api);
}
const usesReserve = suite==='works' || suite==='all';
run({layout,theme,kind:'round51-'+suite,runCases,expectedVersion:'20261206.4',
  expectedMetroVersion:'SDQ20261206.4',candidateCatalog:regionCatalog,
  packIds:usesReserve ? ['common','metro','metro-reserve'] : ['common','metro'],
  preparePackIO:usesReserve ? ()=>({remote:new Map(),writeChunks:new Set()}) : undefined})
  .catch(error=>{console.error(error.stack || error);process.exitCode=1;});
