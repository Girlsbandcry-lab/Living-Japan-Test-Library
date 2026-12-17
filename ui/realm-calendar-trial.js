import {esc} from './dom.js';
import {weatherTypeIds} from '../src/material-conditions.js';
import {calendarPresetTitle} from './realm-calendar-name.js';
import {calendarPlaceLabel} from '../src/calendar-scopes.js';
import {daylightLabel} from '../src/realm-daylight.js';
import {calendarSeasonLabel} from '../src/calendar-seasons.js';
import {semanticCalendarRule} from '../src/pre-send-semantic.js';
import {fitsLocalCalendar} from '../src/world-calendar.js';
import {calendarWeatherLabels,gregorianPreset,calendarWeather,builtinWeather,weatherCalendar} from '../src/gregorian-preset.js';
import {storyTimePeriod} from '../src/peer-time-weights.js';
import {evaluateMaterialWindow} from '../src/material-leaf-import.js';
import {trialTransitionMinutes} from './material-trial-conditions.js';
import {administrativePlaceReasons,diagnosticWording} from './diagnostic-reasons.js';

import {exampleSlices} from './realm-calendar-examples.js';
import {fragmentConditionText} from './environment-condition-editor.js';

import {showChange} from './guide-feedback.js';

// LJ-PILOT-TRIAL · 只比较同一地区的同一句，去向只认本次试算给出的原因。
const fieldByReason={
  month_mismatch:'date',day_mismatch:'date',month_part_mismatch:'date',season_mismatch:'date',date_window_mismatch:'date',
  weekday_mismatch:'week',time_window_mismatch:'clock',period_mismatch:'clock',weather_mismatch:'weather',weather_excluded:'weather',daylight_mismatch:'daylight'
};
function reasonLink(reason,fragment,words,spec){
  const key=fieldByReason[reason];
  const plain='<small>'+esc(words)+'</small>';
  if(!key || reason==='time_window_mismatch')return plain;
  const options=fragment.conditions?.[{
    weather_mismatch:'weatherTypes',weather_excluded:'excludedWeatherTypes',period_mismatch:'periodIds',month_mismatch:'months',weekday_mismatch:'weekdays'
  }[reason]];
  let rowId='';
  if(!fragment.subjectConditions && options?.length===1){
    const value=options[0];
    if(key==='date')rowId=spec?.months?.find(m=>m.index===value)?.id || '';
    else if(key==='week')rowId=spec?.weekMode==='custom_cycle' && spec.weekNames?.[value]?String(value):'';
    else if(key==='weather' && spec?.customWeathers?.some(w=>w.id===value))rowId=value;
    else if(key==='clock' && spec?.customPeriods?.some(p=>p.id===value))rowId=value;
  }
  if(!rowId && key!=='daylight' && !(reason==='season_mismatch' && spec?.cycleMode==='seasonal'))return plain;
  return '<button type="button" data-trial-field="'+key+'" data-trial-row="'+esc(rowId)+'" title="查看对应的历法设置">'+esc(words)+'</button>';
}

function conditionPreview({data,scopeId,example,awaitingGroup,group},state){
  const library=data.materialLibrary,hit=[],miss=[];
  if(awaitingGroup)return {title:'还没选地区组合',body:'<small>选好组合后，再核对当地的时令词条。</small>'};
  const items=example?exampleSlices[scopeId]:Object.values(library?.fragments || {});
  for(const [index,fragment] of items.entries()){
    if(!example && fragment.regionId!==scopeId)continue;
    const category=example?{layer:'TN'}:library.categories[fragment.categoryId];
    if(category?.layer!=='TN')continue;
    const name=esc(fragment.title || category.name),key=esc(fragment.id || scopeId+'/'+index);
    const test=example || fitsLocalCalendar(state,fragment,category)?
      evaluateMaterialWindow(fragment,state,{calendarSegments:data.calendarSegments,
        transitionMinutes:example?0:trialTransitionMinutes(category.layer,fragment,library)}):
      {matched:false,reason:'realm_mismatch'};
    if(!test.matched){
      const reason=diagnosticWording({kind:'material',status:'unmet',layer:category.layer,evidence:test,storyState:state,fragment}).reason;
      miss.push('<li data-miss="'+key+'"><span>'+name+'</span>'+reasonLink(test.reason,fragment,reason,state.calendarSpec)+'</li>');
    }else if(example){
      const label=fragmentConditionText(library,fragment,{calendarSpec:state.calendarSpec,asParts:true,compact:true}).slice(1).join(' · ');
      hit.push('<details data-hit="'+key+'" class="lj-scene-slice" open><summary>'+name+'</summary>'+
        (label?'<small>'+esc(label)+'</small>':'')+'<p>'+esc(fragment.body)+'</p></details>');
    }else hit.push('<li data-hit="'+key+'">'+name+'</li>');
  }
  const total=hit.length+miss.length;
  const context=group?esc(group)+' · ':'';
  const title=total?(example?'示例切片':'时令词条')+' · 符合 '+hit.length+' / '+total:'时令条件试算';
  const scope='<small>'+context+(example?'只核对这组的时令条件。':'仅核对直接挂接的天气与环境，不代表实际发送。')+'</small>';
  if(!total)return {title,body:'<small>'+context+'没有直接挂接的时令词条。</small>'};
  const body=scope+(example?hit.join(''):hit.length?'<ul class="lj-scene-hits">'+hit.join('')+'</ul>':'')+
    (miss.length?'<div class="lj-scene-misses"><small>条件未合 '+miss.length+'</small><ul>'+miss.join('')+'</ul></div>':'');
  return {title,body,tally:hit.length+' / '+total};
}

// LJ-PILOT-TRIAL-ADDRESS · 只提示这句话确实读到的地点与上级，不替作者选同名对象。
function trialPlaceReason(data,match){
  if(!match)return '';
  const reason=match.stopReason;
  const ambiguous=match.ambiguousAdministrativeContext;
  if(reason==='administrative_context_ambiguous' && ambiguous?.trigger && ambiguous.candidates?.length)
    return '「'+ambiguous.trigger+'」有多处。请补上级，如「'+ambiguous.candidates.slice(0,2).join('」或「')+'」。';
  const missing=reason==='administrative_context_missing';
  if(missing || reason==='administrative_context_mismatch'){
    const rows=match.administrativeRejections || [];
    if(rows.length===1 && rows[0].reason===reason){
      const {administrativeId,trigger,displayName}=rows[0];
      const area=data.canonicalPlaceContexts?.adminNodes?.[administrativeId];
      const name=trigger || displayName,region=area && calendarPlaceLabel(data,area).replaceAll(' › ','');
      if(name && region)return missing?'读到「'+name+'」，还差地区。可在前后补「'+region+'」。':
        '「'+name+'」在「'+region+'」，与这句里的地区不符。';
    }
    if(missing)return '读到了地点，请在同一句补上对应地区。';
  }
  return administrativePlaceReasons[reason] || '';
}

function livePreview({data,realm:editor},plan,state,realm,readTrialBody){
  const {diagnostics:report,packageIds}=plan,lib=data.materialLibrary;
  const results=report.materialPipeline || {},included=new Set(packageIds),picked=new Set();
  const hits={EV:[],TN:[]},accepted=new Map();
  const context=(results.contexts || []).find(row=>!row.attachedOnly && !row.hidden);
  const place=context?.name || report.placeMatch?.activeAdministrativeContext?.name;
  const nameOf=f=>esc(f.subjectName && f.subjectName!==f.title && !f.title.startsWith(f.subjectName) ?
    f.subjectName+' · '+f.title : f.title);
  for(const row of results.selected || []){
    const f=lib.fragments[row.id],layer=lib.categories[f?.categoryId]?.layer;
    if(!hits[layer] || !included.has(row.packageId))continue;
    if(!accepted.has(row.id) || row.directKeyword)accepted.set(row.id,row);
  }
  for(const [id,row] of accepted){
    const f=lib.fragments[id],layer=lib.categories[f.categoryId].layer;
    picked.add(id);
    const phase=row.daysUntil>0?'提前 '+row.daysUntil+' 天':row.phase || (row.directKeyword?'直接提及':'');
    hits[layer].push('<details class="lj-scene-slice" data-hit="'+esc(id)+'"'+(accepted.size<=2?' open':'')+'><summary>'+
      nameOf(f)+(phase?'<small>'+esc(phase)+'</small>':'')+'</summary><p></p></details>');
  }
  const disabled=report.switchSnapshot?.layers || {};
  const list=(rows,title)=>!rows.length?'':'<div class="lj-trial-count">'+title+' · '+rows.length+' 片</div>'+
    rows.slice(0,3).join('')+
    (rows.length>3?'<details data-part="'+title+'"><summary>另 '+(rows.length-3)+' 片</summary>'+rows.slice(3).join('')+'</details>':'');
  const misses=new Map(),seen=new Set(picked);
  const mentions=[...new Set((results.evaluated || []).filter(row=>row.directKeyword && row.trigger && hits[row.layer]).map(row=>row.trigger))];
  const causes={date:'月日',clock:'时刻与时段',week:'循环日',daylight:'昼夜',weather:'天气',calendar_mismatch:'会期',region_mismatch:'地区',
    venue_mismatch:'举办地点',venue_type_mismatch:'地点分类',realm_mismatch:'历法',off:'已暂停'};
  for(const row of results.evaluated || []){
    if(!hits[row.layer] || seen.has(row.id))continue;
    const reason=row.conditionReason || (row.blocker?'off':row.reason);
    if(!reason)continue;
    const f=lib.fragments[row.id];
    if(!f)continue;
    seen.add(row.id);
    const key=fieldByReason[reason] || reason;
    if(!misses.has(key))misses.set(key,[]);
    misses.get(key).push({id:row.id,f,reason,row});
  }
  const same=editor.realmId===realm.realmId;
  const conflict=(realm.calendarConflicts || []).map(id=>lib.regions[id]?.name).filter(Boolean);
  const local=conflict.length?'「'+conflict.join('」「')+'」历法不同，沿用上级。':
    !same?'这里用「'+calendarPresetTitle(realm)+'」。':'';
  const notice=local+(trialPlaceReason(data,report.placeMatch) ||
    (!local && !place && !mentions.length?'没认到地点。仅「不限地区」的节庆能单凭日期带出。':''));
  const summary=report.reason==='master_off'?'总开关已关。':
    ['TN','EV'].filter(layer=>disabled[layer]===false).map(layer=>layer==='TN'?'天气与环境已关。':'节庆与活动已关。').join('');
  let body=(notice?'<small class="lj-trial-note">'+esc(notice)+'</small>':'')+(summary?'<small>'+summary+'</small>':'')+
    list(hits.EV,'节庆与活动')+list(hits.TN,'天气与环境');
  const rejected=[...misses].map(([key,items])=>'<details data-part="'+esc(key)+'"><summary>'+esc(causes[key] || '其他条件')+' · '+items.length+' 片</summary><ul></ul></details>');
  if(rejected.length)body+='<div class="lj-scene-misses"><small>未带出原因</small>'+rejected.join('')+'</div>';
  const render=({id,f,reason,row})=>{
    const words=reason==='off'?'这片或它的上级已暂停':diagnosticWording({kind:'material',status:'unmet',layer:row.layer,evidence:row,storyState:state,fragment:f}).reason;
    return '<li data-miss="'+esc(id)+'"><span>'+nameOf(f)+'</span>'+(same?reasonLink(reason,f,words,state.calendarSpec):'<small>'+esc(words)+'</small>')+'</li>';
  };
  return {title:picked.size?'本地带出 · '+picked.size+' 片':'本地未带出环境或节庆',body,place,mentions:mentions.join('、'),tally:picked.size+' 片',
    expand(section,previous){
      if(section.dataset.hit){
        const row=accepted.get(section.dataset.hit),body=section.querySelector('p');
        const load=async()=>{
          if(!section.open || body.textContent || !section.isConnected)return;
          body.textContent='正在读取…';
          try{
            const text=await readTrialBody(row,state);
            if(body.isConnected)body.textContent=text || '未读到这段正文。';
          }catch(error){
            if(body.isConnected)body.textContent='读取失败。'+error.message;
          }
        };
        section.ontoggle=load;
        void load();
        return;
      }
      const items=misses.get(section.dataset.part);
      if(!items)return;
      const ul=section.querySelector('ul');
      const recent=previous && items.filter(x=>previous.has(x.id));
      if(recent?.length)section.open=true;
      const order=recent?.length?[...recent,...items.filter(x=>!previous.has(x.id))]:items;
      const fill=()=>{
        if(!section.open || ul.childElementCount || section.querySelector('.lj-trial-pages'))return;
        const size=8;
        if(order.length<=size){ul.innerHTML=order.map(render).join('');return;}
        const bar=section.ownerDocument.createElement('div');
        bar.className='lj-trial-pages';
        bar.innerHTML='<input type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="查找未带出的词条或切片" placeholder="查找词条或切片"><small></small>'+
          '<button type="button">上一页</button><button type="button">下一页</button>';
        const input=bar.firstElementChild,[prev,next]=bar.querySelectorAll('button');
        let start=0,rows=order;
        function draw(){
          ul.innerHTML=rows.slice(start,start+size).map(render).join('');
          bar.querySelector('small').textContent=rows.length?(start+1)+'–'+Math.min(start+size,rows.length)+' / '+rows.length:'没有匹配';
          prev.disabled=!start;
          next.disabled=start+size>=rows.length;
        }
        input.oninput=()=>{
          const term=input.value.trim().toLocaleLowerCase();
          rows=order.filter(({f})=>[f.subjectName,f.title,f.sliceLabel,lib.categories[f.categoryId]?.name].some(text=>text?.toLocaleLowerCase().includes(term)));
          start=0;draw();
        };
        input.onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};
        prev.onclick=()=>{start-=size;draw();};
        next.onclick=()=>{start+=size;draw();};
        ul.before(bar);
        draw();
      };
      section.ontoggle=fill;
      fill();
    }};
}

export function mountCalendarTrial({form,readScene,readRealm,focusCondition,runTrial,readTrialBody}){
  const sample=form.querySelector('#lj-realm-sample'),button=form.querySelector('[data-try-scene]');
  const result=form.querySelector('[data-scene-result]');
  const toggle=form.querySelector('[data-trial-expand]');
  if(!sample)return;
  const pane=sample.closest('aside');
  const small=form.ownerDocument.defaultView.matchMedia('(max-width:880px)');
  let timer,previousScope=null,previousSentence=null,count='',revision=0;
  function markPreset(period,weatherIds=[],spec){
    const civil=period?.realmId===gregorianPreset.realmId;
    for(const tag of form.querySelectorAll('[data-period-tag]'))tag.toggleAttribute('data-hit',civil && tag.dataset.periodTag===period.id);
    for(const tag of form.querySelectorAll('[data-weather-tag]')){
      const id=tag.dataset.weatherTag;
      tag.toggleAttribute('data-hit',weatherIds.includes(id) && !!builtinWeather(id,spec));
    }
    for(const row of form.querySelectorAll('[data-period-row]'))row.toggleAttribute('data-hit',!civil && row.dataset.key===period?.id);
    for(const row of form.querySelectorAll('[data-weather-row]'))row.toggleAttribute('data-hit',weatherIds.includes(row.dataset.key));
  }
  result.addEventListener('click',event=>{
    const link=event.target.closest('[data-trial-field]');
    if(!link || result.hasAttribute('aria-busy'))return;
    if(small.matches)expand(false);
    focusCondition(link.dataset.trialField,link.dataset.trialRow);
  });
  function label(){
    toggle.textContent=toggle.getAttribute('aria-expanded')==='true'?'收回试读':'试一句'+(count?' · '+count:'');
  }
  function expand(open){
    toggle.setAttribute('aria-expanded',String(open));
    label();
    pane.scrollTop=0;
  }
  function paint(scope,steps){
    const same=previousScope===scope,compare=same && previousSentence===sample.value;
    const top=pane.scrollTop;
    if(!same){
      result.innerHTML=['扫','识','给'].map(mark=>'<section class="lj-scene-step"><span>'+mark+'</span><div><h4></h4><div data-scene-body></div></div></section>').join('');
    }
    const parts=result.querySelectorAll('.lj-scene-step');
    steps.forEach(({title,body,expand},i)=>{
      const heading=parts[i].querySelector('h4'),content=parts[i].querySelector('[data-scene-body]');
      const changed=heading.textContent!==title;
      if(changed)heading.textContent=title;
      if(content.lastPaint===body && !expand && (i!==2 || compare))return;
      const oldTags=new Map([...content.querySelectorAll('[data-tag]')].map(el=>[el.dataset.tag,el.textContent]));
      const oldHits=new Set([...content.querySelectorAll('[data-hit]')].map(el=>el.dataset.hit));
      const recent=new Set([...content.querySelectorAll('[data-just-missed]')].map(el=>el.dataset.miss));
      const opened=new Map([...content.querySelectorAll('details')].map(el=>[el.dataset.hit || el.dataset.part || 'instruction',el.open]));
      content.innerHTML=body;
      content.lastPaint=body;
      for(const row of content.querySelectorAll('details')){
        const key=row.dataset.hit || row.dataset.part || 'instruction';
        if(opened.has(key) && (compare || !row.dataset.part))row.open=opened.get(key);
        expand?.(row,compare?oldHits:null);
      }
      if(!same)return;
      if(i===0){
        for(const tag of content.querySelectorAll('[data-tag]')){
          if(oldTags.get(tag.dataset.tag)!==tag.textContent)showChange(tag);
        }
      }else if(i===2 && compare){
        const hits=[...content.querySelectorAll('[data-hit]')];
        const added=hits.find(el=>!oldHits.has(el.dataset.hit));
        const missing=[...content.querySelectorAll('[data-miss]')];
        const removed=missing.filter(el=>oldHits.has(el.dataset.miss));
        const show=removed.length || added ? removed : missing.filter(el=>recent.has(el.dataset.miss));
        if(show.length){
          if(!expand)show[0].parentElement.prepend(...show);
          for(const row of show){
            row.setAttribute('data-just-missed','');
            const tag=row.ownerDocument.createElement('small');
            tag.textContent='刚才符合';
            row.firstElementChild.prepend(tag);
          }
        }
        if(changed)showChange(heading);
        if(added)showChange(added);
        if(removed.length)showChange(removed[0]);
      }
    });
    const oldCount=count;
    count=steps[2].tally || '';
    label();
    if(small.matches && oldCount!==count && toggle.getAttribute('aria-expanded')==='false')showChange(toggle);
    pane.scrollTop=same?top:0;
    previousScope=scope;
    previousSentence=sample.value;
  }
  async function run(){
    clearTimeout(timer);
    if(!sample.value.trim() || !form.isConnected)return;
    const job=++revision;
    result.setAttribute('aria-busy','true');
    try{
      const preview=readRealm({preview:true});
      if(preview.conflict)throw Error(preview.conflict);
      const plan=runTrial && !preview.example && !preview.awaitingGroup ? await runTrial(sample.value,preview) : null;
      if(job!==revision || !form.isConnected)return;
      const realm=plan?.trialRealm || preview.realm;
      if(plan?.trialInputSkipped){
        markPreset();
        paint('skipped',[
          {title:'已跳过用户输入',body:'<small>当前读取设置下，这句不参与本地取用。</small>'},
          {title:'副 AI · 未调用',body:''},
          {title:'未试算',body:''}
        ]);
        return;
      }
      const parsed=readScene([{text:sample.value,source:'current_user'}],realm);
      const state=plan?.diagnostics?.restoredStoryState || parsed.state,spans=parsed.spans;
      const outcome=plan?livePreview(preview,plan,state,realm,readTrialBody):conditionPreview(preview,state);
      const date=state.date,point=state.clockEndpoint || state.timeRange?.endPoint;
      const time=point?.hour!=null ? String(point.hour).padStart(2,'0')+':'+String(point.minute??0).padStart(2,'0') : '';
      const month=realm.calendarSpec?.months?.find(m=>m.index===date?.month);
      const when=date?.month ? (date.year?date.year+'年':'')+(month?.name || date.month+'月')+(date.day?date.day+'日':'') :
        date?.season ? calendarSeasonLabel(date.season,realm.calendarSpec) : date?.raw;
      const named=(word,canonical)=>word && canonical && word!==canonical ? word+'＝'+canonical : canonical || word;
      const monthWord=month && [month.name,...(month.aliases || [])].find(val=>sample.value.slice(spans.date?.index,spans.date?.end).includes(val));
      const sky=weatherCalendar(realm),labels=calendarWeatherLabels(sky);
      const weatherIds=weatherTypeIds(state.weather,sky);
      const rawWeather=calendarWeather(weatherIds[0],sky)?.name;
      const weatherLabel=weatherIds.map(id=>labels.get(id)).join(' · ');
      const resolved={...state,realmId:realm.realmId,calendarSpec:realm.calendarSpec,calendarBase:realm.calendarBase};
      const period=storyTimePeriod(resolved);
      markPreset(period,weatherIds,sky);
      const found=[['地点',outcome.place],['日期',named(monthWord!==month?.name?monthWord:null,when || state.stageTimeLabel)],
        [realm.calendarSpec?.weekMode==='custom_cycle'?'循环日':'星期',state.weekday?.label],
        ['时刻',time],['时段',period?.name || (!time && point?.period)],
        ['天气',weatherIds.length===1?named(state.weather?.trigger===rawWeather?null:state.weather?.trigger,weatherLabel):weatherLabel],['提及',outcome.mentions]].filter(([,v])=>v);
      const light=daylightLabel(state);
      const rule=semanticCalendarRule(realm,realm.calendarBase==='free');
      const instruction=rule?'<details class="lj-scene-rule"><summary>预览历法指示</summary><p>'+esc(rule)+'</p></details>':'<small>没有额外的历法指示。</small>';
      paint((preview.example?'example:':'author:')+preview.scopeId,[
        {title:'本地识别 · '+calendarPresetTitle(realm),
          body:(found.length?'<div class="lj-scene-tags">'+found.map(([key,val])=>'<span data-tag="'+key+'">'+key+' '+esc(val)+'</span>').join('')+'</div>':
            '<small>这句没读到日期、时刻或天气。</small>')+(light?'<small>当地日照 · '+esc(light)+'</small>':'')},
        {title:'副 AI · 未调用',body:instruction},
        outcome
      ]);
    }catch(error){
      if(job!==revision)return;
      markPreset();
      previousScope=null;
      count='待补全';
      label();
      result.textContent=error.message;
    }finally{if(job===revision)result.removeAttribute('aria-busy');}
  }
  function reset(clear=false){
    revision++;
    clearTimeout(timer);
    button.disabled=!sample.value.trim();
    if(clear || button.disabled){
      markPreset();
      result.replaceChildren();
      result.removeAttribute('aria-busy');
      previousScope=null;
      count='';
      label();
    }
    if(!button.disabled){
      result.setAttribute('aria-busy','true');
      timer=setTimeout(run,230);
    }
  }
  sample.oninput=()=>{previousSentence=null;reset(true);};
  toggle.onclick=()=>expand(toggle.getAttribute('aria-expanded')!=='true');
  button.onclick=()=>{run();if(small.matches)expand(true);};
  sample.addEventListener('focus',()=>{if(small.matches)expand(true);});
  expand(false);reset();
  return {
    reset,collapse(){expand(false);},
    setSample(text){
      previousSentence=null;
      sample.value=text;
      sample.scrollTop=0;
      pane.scrollTop=0;
      reset(true);
      if(!button.disabled)run();
    }
  };
}
