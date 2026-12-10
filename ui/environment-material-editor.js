import { materialCategoryNodeId, materialPackageId, materialRegionRows, materialRegionPath, environmentEditRealm, MATERIAL_ANY_REGION_ID } from '../src/material-library.js';
import { buildEnvironmentSubjects } from '../src/environment-material-subjects.js';
import { tnWakeMode } from '../src/tn-auto-regional.js';
import { environmentConditionForm } from './environment-condition-editor.js';
import { openRealmCalendarEditor } from './realm-calendar-editor.js';

const cancel={id:'cancel',label:'取消'}, save={id:'save',label:'保存',primary:true};
const emissionOptions=[
  ['auto','智能自动判定'],['skip','自动随时间天气免发'],['flatten','纯整理夹（发轻语义时跳过本层夹名）'],['subject_only','需轻语义识别主体'],
].map(([value,label])=>({value,label}));
const wakeOptions=[{value:'auto_regional',label:'随地区时令自动带出'},{value:'keyword_or_bound',label:'提词或关联场所唤醒'}];
const valuesOf=fields=>Object.fromEntries(fields.map(field=>[field.id,field.value ?? '']));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const lines=text=>[...new Set(String(text || '').split(/\r?\n/u).map(line=>line.trim()).filter(Boolean))];
function shortName(value,subject) {
  const title=String(value || '').trim();
  return subject && title.startsWith(subject+'·') ? title.slice(subject.length+1).trim() : title;
}

function regionOptions(library) {
  return materialRegionRows(library).map(row=>({value:row.id,label:row.id===MATERIAL_ANY_REGION_ID ? '通用·不限地域' :
    materialRegionPath(library,row.id).filter(r=>library.isolatedBoard || r.id!=='jp' || row.id==='jp').map(r=>r.name).join(' › ')}));
}

const copyFields=['title','subjectName','environmentRole','regionId','headingMode','displayTitle','conditions','calendar','clearCalendar','dateTrigger','eventPreview','clearPending'];
function changedFragment(before,next) {
  const patch={id:next.id,categoryId:next.categoryId};
  for(const key of copyFields) if (Object.hasOwn(next,key) && !same(before?.[key],next[key])) patch[key]=next[key];
  if(before?.calendar && !next.calendar) patch.clearCalendar=true;
  if(before?.pendingCondition && !next.pendingCondition) patch.clearPending=true;
  return Object.keys(patch).length>2 ? patch : null;
}

// LJ-QUEUE34-ENV-EDITOR: preserve source identities and save the selected subject plus its changed pieces together.
export function createEnvironmentEditor(ui) {
  const library=()=>ui.engine.data.materialLibrary;
  const runtime=()=>ui.bridge.session.runtime;
  const subjects=()=>buildEnvironmentSubjects(ui.engine.data,{includeDrafts:true});
  async function bodyOf(id) {
    if(!id) return '';
    const pid=materialPackageId(id);
    await ui.bridge.session.ensureBodies?.([pid]);
    const variant=ui.engine.editableVariantsForPackage(pid)[0];
    return ui.bridge.store.read().livingJapanTextOverrides?.records?.[variant?.slotKey]?.body ?? variant?.body ?? '';
  }
  async function persist(edit) {
    await runtime().saveEnvironmentEdit(edit);
    await ui.refresh();
    await ui.reader?.refreshActive?.();
  }
  async function locateSubject(id) {
    const entity=ui.getEntityForPackage?.(materialPackageId(id));
    if(entity) await ui.locateMaterialNode(materialPackageId(id));
  }

  async function editFolder(node,canRename) {
    const cat=library().categories[node.categoryId];
    let values={name:cat.name,semanticEmission:cat.semanticEmission || 'auto'};
    while(true){
      const result=await ui.ask({title:'编辑整理目录夹',message:'目录夹只整理下级词条，自身不带正文。',layout:'conditions',
        fields:[...(canRename ? [{id:'name',label:'目录夹名称',value:values.name}] : []),
          {id:'semanticEmission',label:'轻语义发树方式',options:emissionOptions,value:values.semanticEmission}],choices:[cancel,save],confirmDiscard:true});
      if(result.id!=='save') return;
      values={...values,...result.values};
      if(!values.name.trim()){ui.notify('请填写目录夹名称','error');continue;}
      await persist({layer:cat.layer,category:{id:cat.id,...(canRename && {name:values.name.trim()}),semanticEmission:values.semanticEmission}});
      ui.notify('目录夹已保存');return;
    }
  }

  async function subjectDialog(node,creating=false) {
    const parentId=creating ? node.categoryId || null : null, layer=node.layer;
    const category=creating ? {id:crypto.randomUUID(),layer,parentId,environmentKind:'subject'} : library().categories[node.categoryId];
    const subject=creating ? null : node.environmentSubject;
    const base=subject?.base, slices=subject?.slices || [];
    const source=[base,...slices.map(s=>s.fragment)].filter(Boolean);
    const previousBody=await bodyOf(base?.id);
    const region=node.regionId || MATERIAL_ANY_REGION_ID;
    const pieceChoices=slices.map(s=>({value:s.fragment.id,label:s.title}));
    const initialWake=tnWakeMode(category,region,materialRegionPath(library(),region).map(row=>row.id));
    const subjectName=subject?.name || '';
    let draft={folderName:'',semanticEmission:'auto',subjectName,regionId:region,wakeMode:initialWake,
      activationKeywords:(category.activationKeywords || []).join('\n'),baseBody:previousBody,pieceId:pieceChoices[0]?.value || ''};
    let activeTab=creating?'folder':'subject';
    let eventChanges={};
    const setRegionRule=async regionId=>openRealmCalendarEditor(ui,regionId);
    while(true){
      const subjectFields=[
        {id:'subjectName',label:'主体名称',value:draft.subjectName},
        {id:'regionId',label:'适用地区',value:draft.regionId,options:regionOptions(library()),actions:[{id:'realm',label:'设置地区历法'}]},
        ...(layer==='TN' ? [{id:'wakeMode',label:'唤醒方式',value:draft.wakeMode,options:wakeOptions},
          {id:'activationKeywords',label:'独立有效词（每行一个）',multiline:true,rows:2,value:draft.activationKeywords}] : []),
        {id:'baseBody',label:'常设基底正文（可留空）',value:draft.baseBody,multiline:true,rows:4,
          actions:[...(layer==='EV' ? [{id:'event',label:'会期与场馆'}] : []),...(!pieceChoices.length ? [{id:'add-slice',label:'添加条件切片'}] : [])]},
        ...(pieceChoices.length ? [{id:'pieceId',label:'条件切片',value:draft.pieceId,options:pieceChoices,
          actions:[{id:'edit-slice',label:'编辑所选切片'},{id:'add-slice',label:'添加条件切片'}]}] : []),
      ];
      const fields=creating ? [
        {id:'folderName',tab:'folder',label:'目录夹名称',value:draft.folderName},
        {id:'semanticEmission',tab:'folder',label:'轻语义发树方式',value:draft.semanticEmission,options:emissionOptions},
        ...subjectFields.map(f=>({...f,tab:'subject'})),
      ] : subjectFields;
      const result=await ui.ask({title:creating?'在「'+node.name+'」中新增':'编辑'+(layer==='TN'?'环境词条':'节庆活动'),
        layout:'conditions',fields,activeTab,confirmDiscard:true,
        tabs:creating?[{id:'folder',label:'整理目录夹',message:'目录夹只整理下级词条，自身不带正文。',saveLabel:'建立目录夹'},
          {id:'subject',label:layer==='TN'?'环境词条主体':'活动主体',saveLabel:'保存主体'}]:[],
        choices:[cancel,save]});
      if(!result || result.id==='cancel') return;
      draft={...draft,...result.values};
      activeTab=result.tab || activeTab;
      try{
        if(creating && activeTab==='folder'){
          const name=draft.folderName.trim();if(!name) throw Error('请填写目录夹名称');
          const id=crypto.randomUUID(), folder={id,name,layer,parentId,environmentKind:'folder',semanticEmission:draft.semanticEmission};
          if(layer==='TN' && parentId) folder.authorRegionId=region;
          await persist({layer,category:folder});
          await ui.locateMaterialNode(materialCategoryNodeId(id,folder.authorRegionId || ''));
          ui.notify('整理目录夹已建立');return;
        }
        if(result.id==='realm'){await setRegionRule(draft.regionId);continue;}
        const spec=environmentEditRealm(ui.engine.data,{...(base || source[0]),regionId:draft.regionId},category).calendarSpec;
        const sample=base || source[0] || {id:'',categoryId:category.id,title:draft.subjectName,conditions:{}};
        if(result.id==='event'){
          const form=environmentConditionForm(sample,'EV',spec,{part:'event'});
          const edited=await ui.ask({title:'会期与场馆',layout:'conditions',confirmDiscard:true,
            fields:form.fields.map(f=>Object.hasOwn(eventChanges,f.id)?{...f,value:eventChanges[f.id]}:f),onFieldChange:form.onFieldChange,choices:[cancel,save]});
          if(edited?.id==='save'){
            const old=valuesOf(form.fields);
            eventChanges=Object.fromEntries(Object.entries(edited.values).filter(([k,v])=>!same(v,old[k])));
            form.apply({...old,...eventChanges});
          }
          continue;
        }
        const name=draft.subjectName.trim();
        if(!name) throw Error('请填写词条主体名称');
        const fields=creating ? {...category,name} : {id:category.id};
        if(!creating && category.environmentKind==='subject' && category.name!==name &&
          !subjects().some(other=>other.categoryId===category.id && other.id!==subject.id)) fields.name=name;
        const words=lines(draft.activationKeywords);
        if(layer==='TN' && !same(words,category.activationKeywords || [])) fields.activationKeywords=words;
        if(layer==='TN' && (creating || draft.wakeMode!==initialWake || draft.regionId!==region)){
          fields.regionWakeModes={[draft.regionId]:draft.wakeMode};
          if(creating) fields.wakeMode=draft.wakeMode;
        }
        const fragments=[],bodies=[],nextRows=new Map();
        let baseId=base?.id;
        if(!base && (creating || draft.baseBody)){
          baseId=crypto.randomUUID();
          nextRows.set(baseId,{id:baseId,title:name,categoryId:category.id,environmentRole:'base',subjectName:name,regionId:draft.regionId,conditions:{}});
        }
        for(const row of source){
          const next={...row,regionId:draft.regionId};
          if(name!==subjectName){next.subjectName=name;if(row===base && row.environmentRole==='base')next.title=name;}
          nextRows.set(row.id,next);
        }
        if(baseId && draft.baseBody!==previousBody) bodies.push([baseId,draft.baseBody]);
        if(result.id==='add-slice' || result.id==='edit-slice'){
          const slice=result.id==='edit-slice' && slices.find(s=>s.fragment.id===draft.pieceId);
          const prev=slice?.fragment;
          const initial=prev || {id:crypto.randomUUID(),categoryId:category.id,title:'',subjectName:name,environmentRole:'slice',
            conditions:{},...(sample.calendar && {calendar:sample.calendar}),...(sample.eventPreview && {eventPreview:sample.eventPreview}),...(sample.calendar?.start && sample.dateTrigger && {dateTrigger:true})};
          const edited=await sliceDialog({...initial,regionId:draft.regionId},category,slice?.title || '',name,false);
          if(edited?.deleted) return;
          if(!edited) continue;
          nextRows.set(initial.id,{...edited.fragment,regionId:draft.regionId,subjectName:name,environmentRole:'slice'});
          if(edited.body!==edited.oldBody) bodies.push([initial.id,edited.body]);
        }
        for(const [id,row] of nextRows){
          const before=source.find(f=>f.id===id);
          let next=row;
          if(layer==='EV' && Object.keys(eventChanges).length){
            const form=environmentConditionForm(row,layer,spec,{part:'event'});
            next=form.apply({...valuesOf(form.fields),...eventChanges});
          }
          const patch=changedFragment(before,next);
          if(patch) fragments.push(patch);
        }
        if(Object.keys(fields).length>1 || fragments.length || bodies.length) await persist({layer,category:fields,fragments,bodies});
        await locateSubject(baseId || source[0]?.id);
        ui.notify('词条已保存');return;
      }catch(error){ui.notify(error.message,'error');}
    }
  }

  async function sliceDialog(fragment,category,label,subjectName,resource) {
    const spec=environmentEditRealm(ui.engine.data,fragment,category).calendarSpec;
    const form=environmentConditionForm(fragment,category.layer,spec,{part:resource?'all':'slice'});
    const oldBody=library().fragments[fragment.id] ? await bodyOf(fragment.id) : '';
    let draft={};
    const source=fragment.builtin || ui.engine.data.sharedMaterials?.fragments?.[fragment.id] || ui.engine.data.boardMaterials?.fragments?.[fragment.id];
    const restored=source && ui.bridge.store.read().materialLibrary?.fragments?.[fragment.id];
    while(true){
      const fields=[{id:'sliceTitle',label:'情况短名',value:label},
        {id:'body',label:'正文',multiline:true,rows:5,value:oldBody},...form.fields,
        ...(resource ? [{id:'headingMode',label:'提示词标题',value:fragment.headingMode || category.headingMode || (category.layer==='TN'?'none':'formal'),advanced:true,
          options:[{value:'none',label:'隐藏标题'},{value:'formal',label:'正式名称'},{value:'category',label:'分类名称'}]},
          {id:'displayTitle',label:'提示词展示名称',value:fragment.displayTitle || '',advanced:true}] : [])];
      const result=await ui.ask({title:label?'编辑条件与正文':'添加条件切片',message:subjectName,layout:'conditions',
        fields:fields.map(f=>Object.hasOwn(draft,f.id)?{...f,value:draft[f.id]}:f),onFieldChange:form.onFieldChange,
        confirmDiscard:true,choices:[...(resource && restored?[{id:'restore',label:'恢复来源条件'}]:[]),
          ...(!resource && ui.materialEditor?.isUserFragment?.(fragment.id)?[{id:'delete-piece',label:'删除切片'}]:[]),cancel,save]});
      if(result?.id==='restore'){await persist({layer:category.layer,restoreFragment:fragment.id});return null;}
      if(result?.id==='delete-piece') return await ui.materialEditor.deleteFragment(fragment.id)?{deleted:true}:null;
      if(result?.id!=='save') return null;
      draft=result.values;
      try{
        const title=shortName(draft.sliceTitle,subjectName);if(!title) throw Error('请填写情况短名');
        const next=form.apply(draft);
        if(title!==label || !fragment.title) next.title=title;
        if(resource){next.headingMode=draft.headingMode;next.displayTitle=draft.displayTitle.trim();}
        return {fragment:next,body:draft.body,oldBody};
      }catch(error){ui.notify(error.message,'error');}
    }
  }

  async function readerPiece(id) {
    const fragment=library().fragments[id];
    const subject=subjects().find(s=>s.base?.id===id || s.slices.some(piece=>piece.fragment.id===id));
    if(!fragment) return;
    const category=library().categories[fragment.categoryId], name=subject?.name || category.name;
    const slice=subject?.slices.find(piece=>piece.fragment.id===id);
    const edited=await sliceDialog(fragment,category,slice?.title || fragment.title,name,true);
    if(!edited) return;
    if(edited.fragment.title!==fragment.title) edited.fragment.subjectName=name;
    const patch=changedFragment(fragment,edited.fragment);
    await persist({layer:category.layer,fragments:patch?[patch]:[],bodies:edited.body===edited.oldBody?[]:[[id,edited.body]]});
    ui.notify('条件与正文已保存');
  }
  return {add:node=>subjectDialog(node,true),subject:node=>subjectDialog(node),folder:editFolder,readerPiece};
}
