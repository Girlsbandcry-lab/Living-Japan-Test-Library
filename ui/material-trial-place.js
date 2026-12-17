import {trialAttachments,trialVenues} from './material-trial.js';
import {suggestedScene,trialTransitionMinutes} from './material-trial-conditions.js';
import {bindingsByCategory,bindingsByPlace} from '../src/reading-data.js';
import {catalogRows,pendingVenueNames} from '../src/venue-link-storage.js';
import {regionIdsForPlace,regionSelection,regionalWakePath} from '../src/region-groups.js';
import {categoryPath,fragmentConditionConflict,spatialBodyApplies,materialCategoryControls,materialFragmentPath,materialHasDateTrigger,MATERIAL_ANY_REGION_ID} from '../src/material-library.js';
import {environmentBindingState} from '../src/material-subject-targets.js';
import {tnWakeMode,tnNeedsKeyword} from '../src/tn-auto-regional.js';
import {playerAdultVisibility} from '../src/player-adult-visibility.js';
import {isHiddenPlace} from '../src/place-hidden.js';
import {isPausedBoardRegion} from '../src/board-region-containers.js';
import {hasWorldCalendar,realmMaterialVisible,resolveWorldCalendar} from '../src/world-calendar.js';
import {calendarBranchRoots,calendarMemberFocus} from '../src/calendar-scopes.js';
import {createEventVenueIndex,requiresEventVenue,matchesVenueType,matchSceneEventVenues} from '../src/event-venues.js';

function venueRegions(preview,data){
  const scopes=preview?.venueScopes;
  if(!scopes?.length || preview.placeNames?.some(name=>!scopes.some(s=>s.anchors?.includes(name) || s.names?.includes(name))))return;
  const prefectures=Object.values(data.canonicalPlaceContexts?.adminNodes || {}).filter(n=>n.kind==='prefecture');
  const codes=scopes.map(s=>prefectures.find(n=>s.area?.includes(n.name))?.regionCode);
  if(codes.every(Boolean))return [...new Set(codes)];
}

async function findByCategory(ui,categoryIds,regionFilter,eligible,regions){
  const catalog=ui.bridge.catalog;
  if(!catalog?.startTextSearch)return;
  const scope='material-trial',region=ui.state.regionCode || '00';
  const match=result=>result.items?.map(row=>row.entity || row).find(eligible);
  for(const regionCode of regions || (region==='00'?['00']:[region,'00']))for(const categoryId of categoryIds){
    try{
      const {found,result}=await new Promise((resolve,reject)=>{
        catalog.startTextSearch('',{categoryId,regionCode,requestScope:scope,pageSize:48,regionFilter,
          onUpdate({type,result}){
            if(type==='error')return reject(new Error(result.message));
            const found=match(result);
            if(found || type==='complete')resolve({found,result});
          }}).then(job=>{if(job?.cancelled)resolve({});},reject);
      });
      if(found || !result)return found;
      for(let page=1;page<result.pages;page++){
        const place=match(await catalog.textSearchPage(result.queryId,{page,pageSize:result.pageSize}));
        if(place)return place;
      }
    }finally{await catalog.cancelSearch(scope);}
  }
}

// LJ-R62-TRIAL-PLACE: choose from the live directory, never grant a temporary binding.
export async function chooseTrialPlace(ui,target,settings,current,live={}){
  await locateTrialPlace(ui,target,settings,current,live);
  if(!target.fragment || target.error)return;
  const data=ui.engine.data,f=target.fragment,cat=data.materialLibrary.categories[f.categoryId];
  const point=target.withoutPlace?null:target.place || current;
  const local=resolveWorldCalendar(data,point?.trialVenue?point.adminNodeId:point);
  target.spec=local.calendarSpec;
  target.realmId=local.realmId;
  target.daylightProfile=local.daylightProfile;
  target.daylightRules=local.daylightRules;
  if(!cat)return;
  const error=fragmentConditionConflict(f,cat,target.spec,trialTransitionMinutes(cat.layer,f,data.materialLibrary));
  if(error)Object.assign(target,{error,repair:true});
}

async function locateTrialPlace(ui,target,settings,current,live){
  const f=target.fragment;
  if(!f || target.error)return;
  const data=ui.engine.data,lib=data.materialLibrary,cat=lib.categories[f.categoryId];
  if(!cat)return;
  const catalog=ui.bridge.catalog,visibility=playerAdultVisibility(ui);
  if(target.venues && data.regionPackageMode && !data.isolatedBoardRuntime && !data.boardFolderRegions && catalog?.activationCandidates){
    const names=pendingVenueNames([f]);
    if(names.length){
      try{
        const venueLinkRows=await catalogRows(catalog,names);
        target.venues=trialVenues({...data,venueLinkRows},f);
      }catch{
        target.error='地点资料尚未读全，请稍后重新试算';
        return;
      }
    }
  }
  const visible=p=>p?.id && !p.isNavigation && visibility.acceptsPlace(p) && !isPausedBoardRegion(p,settings) &&
    !isHiddenPlace(p,settings.hiddenPlaceIds,data);
  const regions=p=>regionIdsForPlace(data,p,lib);
  const available=p=>visible(p) && (!f.regionId || f.regionId===MATERIAL_ANY_REGION_ID || regions(p).includes(f.regionId));
  const nearby=[current,ui.state.selected].filter(Boolean);
  const environment=cat.layer==='TN' || cat.layer==='EV';
  const bound=trialAttachments(ui,f,f.categoryId,!environment,target.byRequest,settings);
  const resolved=new Map();
  const resolve=async row=>{
    if(!resolved.has(row.id))resolved.set(row.id,await catalog?.resolve?.(row.id) || catalog?.get?.(row.id) ||
      data.canonicalPlaceContexts?.rows?.[row.id] || (!catalog?.resolve && row.name?row:undefined));
    return resolved.get(row.id);
  };
  if(environment){
    const preview=f.eventPreview;
    const typed=Boolean(f.venueTypeIds?.length);
    const required=requiresEventVenue(f,cat.layer);
    const venues=(required || target.venues) && createEventVenueIndex({fragments:{[f.id]:f}});
    const byPlace=bindingsByPlace(data);
    const date=cat.layer==='EV' && materialHasDateTrigger(f,cat.layer);
    const attached=p=>{
      const state=environmentBindingState(byPlace.get(p.id),f,lib);
      return state.attached && !state.paused;
    };
    const hits=new WeakMap();
    const atVenue=p=>{
      if(!venues)return false;
      if(!hits.has(p))hits.set(p,matchSceneEventVenues(venues,data,[],{},[{entity:p}]).has(f.id));
      return hits.get(p);
    };
    const path=p=>regionalWakePath(lib,f.regionId,regions(p));
    const automatic=p=>cat.layer==='EV'?date || typed || atVenue(p):
      tnWakeMode(cat,f.regionId,path(p))==='auto_regional';
    const conditional=cat.layer==='TN' && target.conditionWord!==undefined;
    const needsWord=p=>conditional && tnNeedsKeyword(cat,f,path(p));
    const noWord=()=>Object.assign(target,{error:'这片没有可用的激活词',repair:true});
    if(conditional && !target.conditionWord && tnNeedsKeyword(cat,f) &&
        !Object.values(cat.regionWakeModes || {}).includes('auto_regional')){
      noWord();return;
    }
    let missingWord=false;
    const eligible=p=>{
      if(!p || p.trialVenue || typed && p.isAdministrative || !matchesVenueType(f,p,lib) || !available(p) ||
        settings.groups?.['LJ_ADMIN_PLACE_'+p.id]===false)return false;
      if(required && !atVenue(p))return false;
      if(settings.groups && materialCategoryControls(lib,cat,cat.layer==='TN'?f.regionId:'',materialFragmentPath(lib,f)).some(id=>settings.groups[id]===false))return false;
      if(needsWord(p) && !target.conditionWord){missingWord=true;return false;}
      if(!conditional && (target.linkedOnly || cat.regionWakeModes || cat.wakeMode) &&
        !attached(p) && !automatic(p) && !target.simulatedWord && !target.word)return false;
      return realmMaterialVisible(resolveWorldCalendar(data,p),f,cat);
    };
    const use=p=>{
      target.place=p;
      target.attached=attached(p);
      target.venueOrAttached=target.attached || atVenue(p);
      if(conditional){
        target.simulatedWord=needsWord(p)?target.conditionWord:'';
        return;
      }
      if(target.attached && !preview?.planning?.floatingSession)target.simulatedWord='';
      if(!target.attached && !automatic(p) && target.word)target.simulatedWord=target.word;
    };
    const currentBound=nearby.find(p=>attached(p) && eligible(p));
    if(currentBound){use(currentBound);return;}
    for(const row of bound){
      const p=await resolve(row);
      if(eligible(p)){use(p);return;}
    }
    target.place=undefined;
    if(typed || venues){
      if(target.venues){
        const {sites,text,search,problem}=target.venues;
        if(search && eligible(current)){use(current);return;}
        for(const {id,row} of sites){
          const place=await resolve({id}) || row;
          if(eligible(place)){use(place);return;}
        }
        if(!search && (text || required || !date)){
          target.place=text;
          if(!text)target.error=problem || '关联地点已失效、已停用或不符合当前范围，请检查地点设置';
          return;
        }
      }
      if(typed || required){
        let chosen=nearby.find(eligible) || Object.values(data.canonicalPlaceContexts?.rows || {}).find(eligible);
        if(!chosen && typed)chosen=await findByCategory(ui,f.venueTypeIds,visibility.regionFilter,eligible,required && venueRegions(preview,data));
        if(chosen)use(chosen);
        else target.error=!typed?'未找到符合指定范围的可用地点':required?'未找到同时符合场所类别和指定范围的可用地点':'未找到符合场所类别和适用地区的可用地点';
        return;
      }
    }
    const requiresLink=cat.layer==='EV'?!date:target.linkedOnly && !Object.values(cat.regionWakeModes || {}).includes('auto_regional');
    if(requiresLink && !target.simulatedWord){
      target.error='未找到能带出此资料的挂接地点';
      return;
    }
    const selected=nearby.find(eligible);
    if(selected){use(selected);return;}
    // LJ-PILOT-TRIAL-BRANCH · 同历的第一个地点可能已停用，其余各处仍按本条范围与条件筛选。
    const alternateCalendarPlace=tried=>{
      if(!hasWorldCalendar(data))return;
      for(const id of calendarBranchRoots(data)){
        if(tried.includes(id))continue;
        const place=calendarMemberFocus(data,id);
        if(eligible(place))return place;
      }
    };
    if(target.calendarView && (!f.regionId || f.regionId===MATERIAL_ANY_REGION_ID)){
      const view=target.calendarView;
      if(eligible(view.place)){use(view.place);return;}
      if(view.isDefault && realmMaterialVisible(view,f,cat)){target.withoutPlace=true;return;}
      const other=alternateCalendarPlace([view.place?.id]);
      if(other){use(other);return;}
      target.error='没有找到使用这套历法的可用地点';
      return;
    }
    if(!f.regionId || f.regionId===MATERIAL_ANY_REGION_ID && cat.layer==='EV')return;
    const contexts=data.canonicalPlaceContexts;
    const members=regionSelection(data,f.regionId).memberIds;
    const areas=members.map(id=>contexts?.rows?.[id] || contexts?.adminNodes?.[id] || data.boardFolderRegions?.[id]).filter(Boolean);
    if(!areas.length)areas.push(...Object.values(contexts?.adminNodes || {}).filter(p=>p.kind==='prefecture'));
    const area=areas.find(p=>p.regionCode===ui.state.regionCode && eligible(p)) || areas.find(eligible);
    let chosen=area;
    if(!chosen && catalog?.resolve)for(const id of members){
      if(contexts?.rows?.[id] || contexts?.adminNodes?.[id] || data.boardFolderRegions?.[id])continue;
      const member=await resolve({id});
      if(eligible(member)){chosen=member;break;}
    }
    if(!chosen && f.regionId!==MATERIAL_ANY_REGION_ID)chosen=alternateCalendarPlace(members);
    chosen ||= Object.values(contexts?.rows || {}).find(p=>!p.isAdministrative && eligible(p));
    if(chosen)use(chosen);
    else if(cat.layer==='TN' && f.regionId===MATERIAL_ANY_REGION_ID && (automatic(null) || conditional && target.conditionWord) &&
      realmMaterialVisible(resolveWorldCalendar(data,null),f,cat))target.withoutPlace=true;
    else if(missingWord)noWord();
    else if(target.conditionWord!==undefined || !target.simulatedWord)target.error='这个地区还没有可用于试算的地点';
    return;
  }
  const fallback=f.ownBody && !target.byRequest && cat.nodeRole!=='material_tag';
  const scenes=new Map();
  const eligible=p=>{
    if(!available(p) || target.byRequest && !bound.some(b=>b.id===p.id))return false;
    const local=resolveWorldCalendar(data,p);
    if(!realmMaterialVisible(local,f,cat))return false;
    const key=JSON.stringify([local.realmId,local.daylightProfile,local.daylightRules]);
    if(fallback && !scenes.has(key))scenes.set(key,suggestedScene(f,live,local.calendarSpec,data.calendarSegments,false,
      {preferCurrent:true,realmId:local.realmId,daylightProfile:local.daylightProfile,daylightRules:local.daylightRules}).state);
    const scene=scenes.get(key);
    const ids=scene && regions(p);
    const options=scene?{applicable:piece=>spatialBodyApplies(piece,data,scene,ids)}:undefined;
    return ui.bridge.placeReadingIndex.stats(p,options).fragments.some(row=>row.id===f.id);
  };
  target.place=nearby.find(eligible);
  if(!target.place)for(const row of bound) {
    const place=await resolve(row);
    if(eligible(place)){target.place=place;break;}
  }
  if (target.place) return;
  if(target.byRequest || cat.nodeRole==='material_tag'){
    target.error='这条切片尚未挂到可用地点';
    return;
  }
  // A shop of another type can borrow this text through a manually attached child category.
  if(fallback)for(const [id,places] of bindingsByCategory(data)){
    const child=lib.categories[id];
    if(!child?.parentId || child.layer!==cat.layer || child.nodeRole==='material_tag' || id===cat.id ||
      !categoryPath(lib,id).some(row=>row.id===cat.id))continue;
    for(const [placeId,enabled] of places){
      if(!enabled)continue;
      const place=await resolve({id:placeId});
      if(eligible(place)){target.place=place;return;}
    }
  }
  target.place=await findByCategory(ui,[f.categoryId],visibility.regionFilter,eligible);
  if(!target.place)target.error='未找到能使用此片段的地点';
}
