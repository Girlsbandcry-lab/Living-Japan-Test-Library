// HD-STUDIO-TERM-FIELDS · 词条手填与核对派发共用取用范围、条件和归属。
import {draftOf,projectClocks} from './calendars.mjs';
import {projectMaterials,supportsTerms} from './materials.mjs';
import {esc,opt} from './layout.mjs';
import {eventReading,termCalendar} from './term-work.mjs';
import {boardContainerLevel} from '../../src/board-region-containers.js';

const all='@any';
const layers={IN:'场馆与店铺',EX:'街区与户外'};
const planned=id=>id?.startsWith('@job:');
const marked=(id,title)=>planned(id)?'待建 · '+title:title;
const txt=v=>String(v??'').trim();
const words=v=>[...new Set(v.split(/[、,，；;\n]/).map(txt).filter(Boolean))];
const check=on=>on?' checked':'';
const mark=k=>'data-term-field="'+k+'" name="term-'+k+'"';
const action=(key,text)=>'<button type="button" class="bare mini" data-term-action="'+key+'">'+text+'</button>';
const label=(title,control,note='')=>'<label><span>'+title+(note?' <small>'+esc(note)+'</small>':'')+'</span>'+control+'</label>';
const input=(key,text,hint='',attrs='')=>'<input '+mark(key)+' value="'+esc(text)+'" placeholder="'+esc(hint)+'" '+attrs+'>';
const pair=(...parts)=>'<div class="tcPair">'+parts.join('')+'</div>';
function select(key,value,options,missing='',fixed=false){
  const orphan=missing&&value&&!options.some(([id])=>id===value);
  return '<select '+mark(key)+(fixed?' disabled':'')+'>'+(orphan?opt(value,missing,value):'')+options.map(([id,s])=>opt(id,s,value)).join('')+'</select>';
}
const formatRegion=(source,id)=>!id||id===all?'不限地区':source.regions.find(r=>r.id===id)?.path.join(' / ')||'原地区已变化';
const typeLabel=t=>[layers[t.layer],...t.pathNames].filter(Boolean).join(' / ');
const linkedLabel=r=>r.venueId||r.keywords?.length?eventReading({...r,eventAccess:'linked'}):'到场或提及激活词时带出';
const typeOf=(source,r)=>source.typeById.get(r.typeId);
function prepare(source,clocks,t){
  const r={regionId:all,weatherTypes:[],keywords:[],startTime:'',endTime:'',...t};
  if(r.baseId&&r.kind!=='category'){
    const base=source.terms.find(b=>b.id===r.baseId&&b.kind===r.kind&&!b.baseId);
    if(base){
      r.regionId=base.regionId||all;
      r.keywords=[...base.keywords||[]];
      if(r.kind==='event'){
        for(const key of ['venueId','schedule','leadDays','eventAccess'])r[key]=base[key];
      }
    }
    r.sliceLabel=r.sliceLabel||r.title||'';
    r.title=r.sliceLabel;
  }else if(r.kind==='category'){
    if(r.typeId){
      r.title=r.title||typeOf(source,r)?.name||'';
      delete r.typeName;delete r.layer;delete r.parentId;
    }else{
      r.typeName=r.typeName??r.title??'';r.title=r.typeName;r.layer=source.parentById.get(r.parentId)?.layer||r.layer||'IN';
    }
  }else if(r.kind==='event'){
    r.eventAccess||=r.venueId?'linked':'automatic';
  }
  if(r.weatherTypes.length)r.weatherRealmId||=clocks(r.regionId===all?null:r.regionId).id;
  return r;
}
function placesOf(project){
  const rows=draftOf(project)?.places||[],byId=new Map(rows.map(place=>[place.id,place]));
  return rows.filter(place=>!boardContainerLevel(place.typeId)).map(row=>{
    const path=[row.name],seen=new Set([row.id]);
    for(let x=byId.get(row.parentId);x&&!seen.has(x.id);x=byId.get(x.parentId)){
      path.unshift(x.name);seen.add(x.id);
    }
    return {...row,path:path.join(' / ')};
  });
}
function typePlaces(r,places){
  const picks=new Set(r.placeIds||[]);
  const assigned=places.filter(p=>r.typeId&&p.typeId===r.typeId);
  const items=places.filter(p=>!p.typeId||picks.has(p.id));
  if(!items.length&&!assigned.length&&!picks.size)return '';
  const rows=items.map(p=>'<label class="check"><input type="checkbox" '+mark('placeIds')+' value="'+esc(p.id)+'"'+check(picks.has(p.id))+'><span>'+esc(p.path)+'</span></label>');
  for(const id of picks)if(!items.some(p=>p.id===id))rows.push('<label class="check tcMismatch"><input type="checkbox" '+mark('placeIds')+' value="'+esc(id)+'" checked>原地点已变化，请取消</label>');
  return '<details class="tcAssign"><summary>归入此分类 <small data-term-count>'+esc(countLabel(picks.size))+'</small>'+
    (assigned.length?'<small>已有 '+assigned.length+' 处</small>':'')+'</summary>'+
    (assigned.length?'<p class="meta">'+esc(assigned.map(p=>p.name).join('、'))+'</p>':'')+
    (rows.length?'<div class="tcTools"><input type="search" data-term-field="find" aria-label="筛选未分类地点" placeholder="查未分类地点或所属地区">'+
    action('all','全选')+action('invert','反选')+action('none','取消勾选')+'</div><div class="tcPlaces">'+rows.join('')+
    '<p class="meta" hidden>没有匹配的地点</p></div>':'')+'</details>';
}
const countLabel=n=>n?'本次添加 '+n+' 处':'选填';
function typePick(source,r,{ownerId,typeOnly}){
  const used=new Set(source.terms.filter(b=>b.kind==='category'&&!b.baseId&&b.id!==r.id).map(b=>b.typeId));
  const options=source.types.filter(t=>!planned(t.id)&&(!used.has(t.id)||t.id===r.typeId)).map(t=>[t.id,typeLabel(t)]);
  const choices=typeOnly?'':label('所属分类',select('typeId',r.typeId||'',[['','同时新建分类'],...options],'原分类已变化，请重选'));
  if(r.typeId)return choices;
  const parents=source.parentTypes.filter(t=>!t.pathIds.includes(ownerId)).map(t=>[t.id,marked(t.id,typeLabel(t))]);
  const name=label('分类名称',input('typeName',r.typeName,'例如 藏书室','aria-label="分类名称"'),'必填');
  const upper=label('上级分类',select('parentId',r.parentId||r.layer,[...Object.entries(layers),...parents],'上级已变化，请重选'));
  return typeOnly?pair(name,upper):'<div class="tcNew">'+choices+name+upper+'</div>';
}
function eventNote(r,clock){
  if(r.venueId||r.keywords?.length)return '';
  if(clock.active.calendarSpec?.cycleMode==='seasonal'||r.eventAccess==='linked')return '选场馆或填激活词';
  return r.schedule?.trim()?'':'会期、场馆、激活词至少填一项';
}
function accessFields(r,places,clock){
  const venueId=r.venueId||'';
  const venue=label('举办场馆',select('venueId',venueId,[['','不指定场馆'],...places.map(p=>[p.id,marked(p.id,p.path)])],'原场馆已变化，请重选'));
  const access=label('有会期时的取用方式',select('eventAccess',r.eventAccess,[['automatic','适用范围内到期自动带出'],['linked',linkedLabel(r)]]));
  const first=clock.active.calendarSpec?.months?.[0],month=first?.name||'5月';
  const sample=month+'1日'+(first?.days<3?'':' 至 '+month+'3日');
  const schedule=label('会期','<textarea '+mark('schedule')+' rows="2" placeholder="'+esc(sample)+'">'+esc(r.schedule)+'</textarea>','每年重复，每行一段');
  const days=label('节前预热天数',input('leadDays',r.leadDays,'留空或填 0 不预热','type="number" step="1" min="0" max="15"'),'0～15');
  const seasonal=clock.active.calendarSpec?.cycleMode==='seasonal';
  return (seasonal&&!r.schedule?venue:pair(venue,access)+pair(schedule,days));
}
function slicePick(source,r,places){
  const bases=source.terms.filter(b=>b.kind!=='category'&&b.kind===r.kind&&!b.baseId);
  const options=bases.map(b=>[b.id,marked(b.id,b.title+' · '+formatRegion(source,b.regionId))]);
  const base=label('所属词条',select('baseId',r.baseId,options,'原词条已变化，请重选',!!r.id));
  const name=label('切片名',input('sliceLabel',r.sliceLabel,'例如 雨后','aria-label="切片名"'),'必填');
  const links=[];
  if(r.kind==='event'){
    if(r.venueId)links.push(places.find(p=>p.id===r.venueId)?.path||'举办场馆待核对');
    if(r.schedule)links.push(r.schedule.replaceAll('\n','、'));
    links.push(eventReading(r));
    if(+r.leadDays>0)links.push('预热 '+r.leadDays+' 天');
  }
  if(r.keywords.length)links.push('激活词 '+r.keywords.join('、'));
  return pair(base,name)+(links.length?'<small class="tcInherited">'+links.map(line=>'<span>'+esc(line)+'</span>').join(' · ')+'</small>':'');
}
function timeSummary(source,r,clock){
  if(r.weatherTypes.length&&r.weatherRealmId!==clock.id)return '天气待重选';
  const keys=new Map(source.weatherFor(r.regionId).map(w=>[w.id,w.name])),conditions=[];
  if(r.startTime||r.endTime)conditions.push((r.startTime||'…')+' 至 '+(r.endTime||'…'));
  if(r.weatherTypes.length)conditions.push(r.weatherTypes.map(k=>keys.get(k)||'待重选').join('、'));
  if(!conditions.length&&r.baseId&&!r.leadOnly){
    if(r.kind==='event'&&+r.leadDays>0)return '请选择时段、天气或仅预热';
    return '时段或天气至少选一项';
  }
  return conditions.join(' · ')||'不限';
}
function timeFields(source,r,clock){
  const labels=source.weatherFor(r.regionId);
  const selected=r.weatherTypes;
  const moved=selected.length&&r.weatherRealmId!==clock.id;
  const missing=selected.filter(k=>!labels.some(l=>l.id===k));
  const weather=labels.map(w=>'<label class="check"><input type="checkbox" '+mark('weatherTypes')+' value="'+esc(w.id)+'"'+check(!moved&&selected.includes(w.id))+'>'+esc(w.name)+'</label>').join('');
  return '<details class="tcTiming"'+(moved||missing.length?' open':'')+'><summary>生效时段与天气 <small data-term-when>'+esc(timeSummary(source,r,clock))+'</small></summary>'+
    pair(label('开始时刻',input('startTime',r.startTime,'','type="time"')),label('结束时刻',input('endTime',r.endTime,'','type="time"')))+
    '<div class="tcTools"><span>天气 <small>可多选，留空不限</small></span>'+action('clear','清空时段与天气')+'</div>'+
    (moved||missing.length?'<p class="tcMismatch" role="alert">原来的天气与当前历法不符，请重选天气或清空条件。</p>':'')+
    '<div class="tcSky">'+(weather||'<small>当前历法没有可选天气</small>')+'</div></details>';
}
function fields(project,source,clocks,r,opts){
  const category=r.kind==='category',event=r.kind==='event';
  const places=category||event?placesOf(project):[];
  const clock=clocks(r.regionId===all?null:r.regionId);
  const region=label('适用地区',select('regionId',r.regionId,source.regions.map(t=>[t.id,formatRegion(source,t.id)]),'原地区已变化，请重选'));
  if(category){
    const type=typePick(source,r,opts);
    const links=typePlaces(r,places.filter(p=>!planned(p.id)));
    if(opts.typeOnly)return type+links;
    const reach=(r.regionId===all?'本历法适用范围':'所选地区及下辖')+' · '+termCalendar(clock);
    return (r.typeId?pair(type,region):type+region)+'<div class="tcReach"><small>'+esc(reach)+'</small></div>'+links;
  }
  const name=label(event?'活动名称':'词条标题',input('title',r.title,event?'例如 河灯会':'例如 河岸夜雾','aria-label="'+(event?'活动名称':'词条标题')+'"'),'必填');
  const area=esc((r.baseId?'沿用整条 · '+formatRegion(source,r.regionId):r.regionId===all?'本历法适用范围':'所选地区及下辖')+' · '+termCalendar(clock));
  const intro=r.baseId?slicePick(source,r,places):pair(name,region);
  const notes=event&&!r.baseId?eventNote(r,clock):'';
  const keywords=label('激活词',input('keywords',r.keywords.join('、'),'多个词用顿号隔开'),event?'要点名触发，请填活动名或别称，仍受地区和条件限制':'可留空，仍按地区和条件带出');
  const lead=event&&r.baseId&&(+r.leadDays>0||r.leadOnly)?
    '<label class="check"><input type="checkbox" '+mark('leadOnly')+check(r.leadOnly)+'>仅在预热期带出</label>':'';
  return intro+'<div class="tcReach"><small>'+area+'</small>'+(event&&!r.baseId?'<small data-term-note'+(notes?'':' hidden')+'>'+notes+'</small>':'')+'</div>'+
    (event&&!r.baseId?accessFields(r,places,clock):'')+
    (r.baseId?'':keywords)+lead+timeFields(source,r,clock);
}
export function termFields(p,term,opts={}){
  if(!supportsTerms(p))return '';
  const source=projectMaterials(p),clocks=projectClocks(p);
  return fields(p,source,clocks,prepare(source,clocks,term),opts);
}
export function mountTermFields(root,p,term,onChange,opts={}){
  if(!supportsTerms(p))return;
  const source=projectMaterials(p),clocks=projectClocks(p);
  let row=prepare(source,clocks,term);
  let accessChosen=!!term.id||!!term.eventAccess;
  const choices=field=>[...root.querySelectorAll('[data-term-field="'+field+'"]:checked')].map(el=>el.value);
  function filter(value){
    const query=value.trim().toLowerCase();
    const list=root.querySelector('.tcPlaces');
    for(const el of list.querySelectorAll('label'))el.hidden=!el.textContent.toLowerCase().includes(query);
    list.querySelector('p').hidden=!!list.querySelector('label:not([hidden])');
  }
  function repaint(key){
    const open=[...root.querySelectorAll('details[open]')].map(el=>el.className);
    const query=root.querySelector('[data-term-field="find"]')?.value;
    const top=root.querySelector('.tcPlaces')?.scrollTop;
    root.innerHTML=fields(p,source,clocks,row,opts);
    for(const el of root.querySelectorAll('details'))if(open.includes(el.className))el.open=true;
    const finder=root.querySelector('[data-term-field="find"]');
    if(finder&&query){finder.value=query;filter(query);}
    if(top&&finder)root.querySelector('.tcPlaces').scrollTop=top;
    root.querySelector('[data-term-field="'+key+'"]')?.focus({preventScroll:true});
  }
  function changed(update,key=''){
    row=prepare(source,clocks,{...row,...update});
    if(key)repaint(key);
    const when=root.querySelector('[data-term-when]'),count=root.querySelector('[data-term-count]');
    const note=root.querySelector('[data-term-note]'),clock=clocks(row.regionId===all?null:row.regionId);
    if(when)when.textContent=timeSummary(source,row,clock);
    if(note){note.textContent=eventNote(row,clock);note.hidden=!note.textContent;}
    if(count)count.textContent=countLabel(row.placeIds?.length||0);
    onChange({...row});
  }
  root.oninput=root.onchange=e=>{
    const el=e.target,key=el.dataset.termField;
    if(!key)return;
    e.stopPropagation();
    if((e.type==='change')!==(el.tagName==='SELECT'))return;
    const value=el.value;
    if(key==='find'){filter(value);return;}
    if(key==='sliceLabel'){changed({sliceLabel:value,title:value});return;}
    if(key==='placeIds'){changed({placeIds:choices(key)});return;}
    if(key==='weatherTypes'){
      changed({weatherTypes:choices(key),weatherRealmId:''});
      root.querySelector('.tcTiming .tcMismatch')?.remove();
      return;
    }
    if(key==='parentId'){
      const rootLayer=Object.hasOwn(layers,value);
      changed({parentId:rootLayer?null:value,layer:rootLayer?value:source.parentById.get(value)?.layer});return;
    }
    if(key==='typeId'){changed({typeId:value,typeName:'',title:'',parentId:null},key);return;}
    if(key==='baseId'||key==='regionId'){changed({[key]:value},key);return;}
    if(key==='eventAccess')accessChosen=true;
    const update={[key]:key==='keywords'?words(value):el.type==='checkbox'?el.checked:value};
    if(row.kind==='event'&&(key==='venueId'||key==='keywords')){
      const next={...row,...update};
      if(!accessChosen)update.eventAccess=next.venueId||next.keywords.length?'linked':'automatic';
      const mode=root.querySelector('[data-term-field="eventAccess"]');
      if(mode){
        mode.querySelector('option[value="linked"]').textContent=linkedLabel(next);
        if(update.eventAccess)mode.value=update.eventAccess;
      }
    }
    changed(update);
  };
  root.onclick=e=>{
    const key=e.target.closest('[data-term-action]')?.dataset.termAction;
    if(!key)return;
    e.stopPropagation();
    if(key==='clear'){
      for(const el of root.querySelectorAll('.tcTiming input'))if(el.type==='checkbox')el.checked=false;else el.value='';
      root.querySelector('.tcTiming .tcMismatch')?.remove();
      changed({startTime:'',endTime:'',weatherTypes:[],weatherRealmId:''});
    }else{
      for(const el of root.querySelectorAll('.tcPlaces label:not([hidden]) input'))el.checked=key==='all'||key==='invert'&&!el.checked;
      changed({placeIds:choices('placeIds')});
    }
  };
  return ()=>({...row});
}
