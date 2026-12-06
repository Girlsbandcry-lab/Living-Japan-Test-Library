import assert from 'node:assert/strict';
import { decodePlaceRows } from '../../src/regional-place-codec.js';

const classification = new Set(['categoryCode','classificationId','displayType','kind','materialTypeId','nameSurfaceVersion','subtype','type','typePathIds']);
const relation = new Set(['related','activationParentIds']);
const brand = new Set(['chainBrand','chainBrandAliases']);
function dictionary() {
  const values=[], lookup=new Map();
  function index(value) {
    const key=JSON.stringify(value);
    if (!lookup.has(key)) { lookup.set(key,values.length); values.push(value); }
    return lookup.get(key);
  }
  return {values,index};
}
function sharedDefaults(rows) {
  const defaults={...rows[0]}, encoded=new Map(Object.entries(defaults).map(([key,v])=>[key,JSON.stringify(v)]));
  for(const key of ['id','name','coordinates','originalName']) encoded.delete(key);
  for (const row of rows.slice(1)) {
    for (const [key,value] of encoded) if(JSON.stringify(row[key])!==value) encoded.delete(key);
  }
  return Object.fromEntries([...encoded.keys()].map(key=>[key,defaults[key]]));
}
export function encodeReserveRows(rows) {
  const defaults=sharedDefaults(rows), classes=dictionary(), relations=dictionary(), brands=dictionary(), coordinateTypes=dictionary();
  const first=rows.find(row=>Number.isFinite(row.coordinates?.longitude) && Number.isFinite(row.coordinates?.latitude));
  const origin=[first?.coordinates.longitude||0,first?.coordinates.latitude||0].map(v=>Math.round(v*1e8));
  // Integer offsets are used only if the IEEE-754 input is exactly recovered.
  const coordinate=(value,axis)=>{
    const scaled=Math.round(value*1e8);
    return scaled/1e8===value ? scaled-origin[axis]:value;
  };
  const encoded=rows.map(row=>{
    const cls={},parents={},labels={},extra={};
    let point=false,originalName;
    for (const [key,value] of Object.entries(row)) {
      if (key==='id'||key==='name'||Object.hasOwn(defaults,key)) continue;
      if (classification.has(key)) cls[key]=value;
      else if (relation.has(key)) parents[key]=value;
      else if (brand.has(key)) labels[key]=value;
      else if (key==='originalName' && typeof value==='string') originalName=value;
      else if (key==='coordinates') {
        if(value==null) point=null;
        else if(Number.isFinite(value.longitude)&&Number.isFinite(value.latitude)) {
          const {longitude,latitude,...metadata}=value;
          point=[coordinate(longitude,0),coordinate(latitude,1),coordinateTypes.index(metadata)];
        } else extra.coordinates=value;
      } else extra[key]=value;
    }
    const record=[row.id,row.name,classes.index(cls),relations.index(parents),point];
    if(originalName!==undefined) record[5]=originalName;
    if(Object.keys(labels).length) record[6]=brands.index(labels);
    if(Object.keys(extra).length) record[7]=extra;
    return record;
  });
  const table={encoding:'district-templates-v1',columns:['id','name','classification','relations','coordinates','originalName','brand','extra'],
    defaults,classes:classes.values,relations:relations.values,brands:brands.values,coordinateTypes:coordinateTypes.values,origin,rows:encoded};
  assert.deepEqual(decodePlaceRows(table),rows);
  return table;
}
