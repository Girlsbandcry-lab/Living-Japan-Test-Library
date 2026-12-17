/** Expand one district. Templates contain the original fields shared by rows in this district. */
export function decodePlaceRows(table) {
  if (!table.columns) return table.rows;
  if (table.encoding !== 'district-templates-v1') return table.rows.map(row =>
    Object.fromEntries(table.columns.flatMap((key,index)=> row[index]==null?[]:[[key,row[index]]])));
  return table.rows.map(districtRowDecoder(table));
}

export function districtRowDecoder({defaults,classes,relations,coordinateTypes,brands,origin}) {
  const coordinate = (value,axis) => Number.isInteger(value) ? (value+origin[axis])/1e8 : value;
  return ([id,name,type,parents,point,originalName,brand,extra])=>{
    const row = {...defaults,id,name,...classes[type],...relations[parents]};
    if (point === null) row.coordinates=null;
    else if (point !== false) {
      const [longitude,latitude,metadata]=point;
      row.coordinates={...coordinateTypes[metadata],longitude:coordinate(longitude,0),latitude:coordinate(latitude,1)};
    }
    if (originalName!=null) row.originalName=originalName;
    if (brand!=null) Object.assign(row,brands[brand]);
    return Object.assign(row,extra);
  };
}

// LJ-R50-PLACE-DELTA: the base package routes numbers; only the optional package carries reserve rows.
export function placeRevisions(values) {
  const byId=new Map(), byDistrict=new Map(), activated=new Map(), searchFields=new Map();
  for(const value of values) {
    for(const [district,ids] of Object.entries(value.reserveIds || {}))
      for(const id of ids) byId.set(id,{district,lane:1});
  }
  for(const value of values) {
    for(const [district,table] of Object.entries(value.reserveDistricts || {}))
      for(const row of decodePlaceRows(table)) byId.set(row.id,{district,lane:1,row});
  }
  for(const value of values) {
    for(const id of value.removed || []) byId.set(id,null);
    for(const [district,rows] of Object.entries(value.districts || {}))
      for(const row of rows) byId.set(row.id,{district,lane:0,row});
    for(const row of value.activationRows || []) {
      if(!activated.has(row.id)) activated.set(row.id,[]);
      activated.get(row.id).push(row);
    }
    for(const [id,fields] of Object.entries(value.searchFields || {})) searchFields.set(id,fields);
  }
  for(const item of byId.values()) if(item?.row) {
    const key=item.district+':'+item.lane;
    if(!byDistrict.has(key)) byDistrict.set(key,[]);
    byDistrict.get(key).push(item.row);
  }
  return {byId,byDistrict,activated,searchFields};
}

export function revisedTableRows(value,desc,updates) {
  const original=decodePlaceRows(value).filter(row=>!updates.byId.has(row.id));
  return original.concat(updates.byDistrict.get(desc.districtCode+':'+Number(!!desc.reserve)) || []);
}
