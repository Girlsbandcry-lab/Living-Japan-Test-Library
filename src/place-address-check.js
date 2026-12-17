import {isSpatialPlace} from './place-admin-context.js';
import {boardContainerLevel} from './board-region-containers.js';
import {foldSmartKey} from './smart-name-folding.js';
import {completePlaceNames,declaredPlaceNames,directSpaceParentIds,guardPersonalActivationNames,surfaceNameOf} from './place-surface-names.js';

// LJ-PILOT-THREE-NAMES · 新地址须能靠实际层级区分，不能只靠同一地名的不同字形。
const key=name=>foldSmartKey(name,{stripHanKanaConnector:true,compactSpaces:true});
const success=example=>({ok:true,example,conflicts:[],message:''});
const idOf=node=>typeof node==='string'?node:node?.id;
const usable=node=>boardContainerLevel(node.typeId) || !node.isNavigation && !node.technicalShell && !['country','technical_shell','wrapper'].includes(node.kind);

function addresses({parents,row}){
  const name=surfaceNameOf(row),parts=[...new Set(parents.filter(usable).map(surfaceNameOf).filter(Boolean))];
  const one=[],two=[];
  for(let i=0;i<parts.length;i++){
    one.push(parts[i]+' '+name);
    for(let j=i+1;j<parts.length;j++)two.push(parts[i]+' '+parts[j]+' '+name);
  }
  const shortest=(a,b)=>a.length-b.length;
  return [name,...one.reverse().sort(shortest),...two.reverse().sort(shortest)];
}

// 换上级时还要复查随之移动的下辖。同一批召回，不遍历全国资料。
function branchRows(root,rows){
  const children=new Map(),found=new Map([[root.id,root]]);
  for(const row of Object.values(rows)){
    const parentId=row.parentId || directSpaceParentIds(row)[0];
    if(!parentId)continue;
    if(!children.has(parentId))children.set(parentId,[]);
    children.get(parentId).push(row);
  }
  for(const id of found.keys())for(const child of children.get(id) || []){
    if(!found.has(child.id))found.set(child.id,child);
  }
  return found;
}

function lineage(engine,catalog,projection){
  const {rows={},adminNodes={}}=engine.data.canonicalPlaceContexts || {};
  const known=new Map(projection);
  const lookup=async ref=>{
    if(!known.has(ref))known.set(ref,adminNodes[ref] || rows[ref] || await catalog?.resolve?.(ref));
    return known.get(ref);
  };
  return async source=>{
    const row={...source},seen=new Set([row.id]),spatial=[];
    let current=row,broken=false;
    for(;;){
      const parent=directSpaceParentIds(current)[0];
      if(!parent || adminNodes[parent])break;
      if(seen.has(parent)){broken=true;break;}
      seen.add(parent);
      const upper=await lookup(parent);
      if(!upper){broken=true;break;}
      if(!isSpatialPlace(upper,adminNodes))break;
      spatial.unshift(upper);
      current=upper;
    }
    const directory=new Map([...(row.adminNodes || []),...(current.adminNodes || [])].map(n=>[n.id,n]));
    const admin=[],ids=new Set();
    let parent=current.adminNodeId || row.adminNodeId || idOf(row.adminPath?.at(-1));
    while(parent && !ids.has(parent)){
      ids.add(parent);
      const node=directory.get(parent) || adminNodes[parent];
      if(!node)break;
      admin.unshift(node);
      parent=node.parentId;
    }
    if(!admin.length && !broken && !row.adminNodeId && !row.parentIsNavigation && !engine.data.isolatedBoardRuntime){
      row.independentAncestors=spatial.map(p=>p.id).reverse();
      // 聊天从根到末端逐层认上级。中间父级也可能重名。
      for(let i=0;i<spatial.length;i++)spatial[i]={...spatial[i],independentAncestors:row.independentAncestors.slice(spatial.length-i)};
    }else{
      delete row.independentAncestors;
      delete row.unassigned;
    }
    const parents=[...admin,...spatial];
    return {row,parents,path:[...parents.map(surfaceNameOf),surfaceNameOf(row)].filter(Boolean).join(' › ')};
  };
}

// 保留远处同名点参与聊天匹配。只为可能争用同一地址的点另查完整上级。
function canOverlap(a,b,adminNodes){
  const left=adminNodes[a.adminNodeId],right=adminNodes[b.adminNodeId];
  return !left || !right || left.id===right.id || key(surfaceNameOf(left))===key(surfaceNameOf(right)) ||
    left.adminPath?.includes(right.id) || right.adminPath?.includes(left.id);
}

async function examples(engine,branches,rest,contextBrands){
  const data=engine.data,adminNodes=data.canonicalPlaceContexts?.adminNodes || {};
  const known=new Map(rest.map(row=>[row.id,row]));
  for(const {row,parents} of branches){
    for(const parent of parents)if(!known.has(parent.id) || parent.independentAncestors)known.set(parent.id,parent);
    known.set(row.id,row);
  }
  const pool=guardPersonalActivationNames([...known.values()],contextBrands);
  // 独立板块有自己的文件夹消歧规则，在临时目录里只放本次候选和上级。
  const board=data.isolatedBoardRuntime && (await import('./board-catalog.js')).createBoardCatalog({id:data.boardId,places:pool});
  const results=new Map();
  const byPath=new Map(), ambiguous=new Set();
  for(const {parents,row} of branches){
    const path=JSON.stringify([...parents.filter(usable),row].map(place=>key(surfaceNameOf(place))).filter(Boolean));
    const other=byPath.get(path);
    if(other && other!==row.id){ ambiguous.add(other); ambiguous.add(row.id); }
    else byPath.set(path,row.id);
  }
  try{
    for(const place of branches){
      if(ambiguous.has(place.row.id))continue;
      for(const text of addresses(place)){
        const messages=[{is_user:true,mes:text}];
        const result=board ? await board.prepare.prepareRequest(messages,{masterEnabled:true},{engine,requestType:'normal'}) :
          engine.resolveCanonicalPlaceMatchDetailed(engine.collectChannelEntries(messages,'EX',undefined,'normal',{}),pool,undefined,{adminNodes});
        if(result.directPlaceIds.length===1 && result.directPlaceIds[0]===place.row.id){
          results.set(place.row.id,text);
          break;
        }
      }
    }
    return results;
  }finally{board?.destroy?.();}
}

export async function checkPlaceAddress({id,entity,engine,beforeEngine=engine,catalog,contextBrands}){
  const {rows={},adminNodes={}}=engine.data.canonicalPlaceContexts || {};
  const name=surfaceNameOf(entity);
  if(!name || !isSpatialPlace(entity,adminNodes) && !boardContainerLevel(entity.typeId))return success('');
  const target={...entity,id,name,nameSurfaceVersion:1,personalActivationNames:[name]};
  const branch=branchRows(target,rows);
  const labels=new Set([...branch.values()].flatMap(row=>[surfaceNameOf(row),...declaredPlaceNames(row)]).filter(Boolean));
  const recalled=catalog?.activationCandidates ? await catalog.activationCandidates([...labels]) : Object.values(rows);
  const current=new Map(recalled.map(row=>[row.id,row]));
  for(const [ref,row] of branch)current.set(ref,row);
  const before=beforeEngine.data.canonicalPlaceContexts?.rows || {};
  const oldPath=lineage(beforeEngine,catalog,[]),newPath=lineage(engine,catalog,branch);
  let example='';
  for(const source of branch.values()){
    if(!surfaceNameOf(source) || !isSpatialPlace(source,adminNodes) || boardContainerLevel(source.typeId))continue;
    const label=key(surfaceNameOf(source));
    const declared=new Set(declaredPlaceNames(source).map(key));
    const others=[...current.values()].filter(row=>row.id!==source.id &&
      (declared.has(key(surfaceNameOf(row))) || completePlaceNames(row).some(term=>label.includes(key(term)))));
    // 额外完整激活名可以跨行政区命中。普通别名仍由聊天按表面名优先判定。
    const competes=row=>declared.has(key(surfaceNameOf(row))) || declaredPlaceNames(row).some(term=>key(term)===label) ||
      completePlaceNames(row).some(term=>key(term)===label) && (engine.data.isolatedBoardRuntime || canOverlap(row,source,adminNodes));
    const peers=others.filter(competes);
    if(source!==target && !peers.length)continue;
    const focus=await newPath(source),related=[];
    for(const peer of peers){
      const full=peer.parentId || peer.related || peer.activationParentIds ? peer : await catalog?.resolve?.(peer.id);
      related.push(await newPath({...full,...peer}));
    }
    const trial=await examples(engine,[focus,...related],others,contextBrands);
    if(source===target)example=trial.get(id) || '';
    if(!related.length)continue;
    const missing=[focus,...related].filter(item=>!trial.has(item.row.id));
    if(!missing.length)continue;
    let failed=source===target && !trial.has(id) && key(surfaceNameOf(before[id]))!==label;
    if(!failed){
      const oldRows=others.filter(row=>row.id!==id).map(row=>before[row.id] || row);
      const previous=before[source.id] || recalled.find(row=>row.id===source.id);
      if(previous && key(surfaceNameOf(previous))===label)oldRows.push(previous);
      const oldBranches=await Promise.all(oldRows.filter(competes).map(oldPath));
      const prior=await examples(beforeEngine,oldBranches,oldRows,contextBrands);
      failed=missing.some(item=>prior.has(item.row.id));
    }
    if(!failed)continue;
    const unresolved=related.filter(item=>missing.includes(item));
    const collisions=unresolved.length?unresolved:related;
    const conflicts=collisions.map(({row,path})=>({id:row.id,name:surfaceNameOf(row),path}));
    const conflict=conflicts[0],where=conflict.path.split(' › ').slice(-2).join(' › ');
    const subject=source===target?'':'下辖「'+surfaceNameOf(source)+'」';
    const other='「'+where+'」';
    const claimed=declared.has(key(conflict.name));
    const registered=declaredPlaceNames(collisions[0].row).some(term=>key(term)===label);
    const hint=focus.parents.some(usable)?'加上上级地名也分不清，':'';
    const message=claimed?subject+(subject?'的':'')+'完整激活名占用了'+other+'的表面名，请换个激活名。':
      registered?(subject || '这个表面名')+'与'+other+'的完整激活名重复，请换个表面名。':
      subject?subject+'与'+other+'重名。'+hint+'请先改下辖地点的表面名。':
      '已有'+other+'。'+hint+'请换个表面名。';
    return {ok:false,example:'',conflicts,field:claimed && source===target?'fullNames':'name',message};
  }
  return success(example);
}
