import {materialRegionPath,materialRegionRows} from '../src/material-library.js';
import {regionGroups} from '../src/region-groups.js';
import {resolveWorldCalendar} from '../src/world-calendar.js';
import { parseMaterialLeaves } from '../src/material-leaf-import.js';
import { fragmentConditionText } from './material-editor.js';
import { MATERIAL_LAYER_LABELS } from '../src/material-catalog.js';

export function materialReceiptDialog(ui) {
  const library = ui.bridge.sharedMaterials, doc = document;
  const cancel = { id:'cancel', label:'返回' };
  const files = (mode) => new Promise(resolve => {
    const input = doc.createElement('input');
    input.type = 'file';
    input.accept = mode === 'file' ? '.json' : '.md,.txt';
    if (mode === 'folder') { input.webkitdirectory = true; input.multiple = true; }
    else if (mode === 'md') { input.multiple = true; }
    input.hidden = true; doc.body.append(input);
    const finish = result => { input.remove(); resolve(result); };
    input.oncancel = () => finish([]);
    input.onchange = () => finish([...input.files]);
    input.click();
  });
  function changeText(row) {
    return [['新增',row.added],['更新',row.updated],['撤下',row.removed]].map(([name, ids]) =>
      name+'·'+ids.length).join('　');
  }
  const ask = async options => { const result = await ui.ask(options); return typeof result === 'string' ? {id:result,values:{}} : result; };
  async function receiveLeaves(picked, defaults = {}) {
    const firstPath = picked[0].webkitRelativePath || '';
    const defaultTitle = defaults.title || (firstPath ? firstPath.split('/')[0] : picked[0].name.replace(/\.(?:md|txt)$/i, ''));
    const data=ui.engine.data, materialLibrary=data.materialLibrary;
    const numbers=new Map(regionGroups(data).map(g=>[g.id,g.shortNumber]));
    const regions=Object.values(materialLibrary.regions).map(item=>{
      const row=numbers.has(item.id)?{...item,shortNumber:numbers.get(item.id)}:item;
      const rule=row.realmOverride;
      if (!rule?.realmId || rule.worldCalendar || rule.realmId==='gregorian') return row;
      const spec=resolveWorldCalendar(data,row.id).calendarSpec;
      return spec ? {...row,realmOverride:{...rule,worldCalendar:spec}} : row;
    });
    const regionChoices=[{value:'',label:'按文件夹或文内地域识别'},...materialRegionRows(materialLibrary).map(row=>({
      value:row.id,label:materialRegionPath(materialLibrary,row.id).map(part=>part.name).join(' › ')+(numbers.has(row.id)?' · '+numbers.get(row.id):''),
    }))];
    if(defaults.regionId && !regionChoices.some(row=>row.value===defaults.regionId))
      regionChoices.push({value:defaults.regionId,label:'原地区未匹配 · '+defaults.regionId});
    const boardRealm=resolveWorldCalendar(data);
    const meta = await ui.ask({
      title: defaults.append ? '补入叶稿至「' + defaultTitle + '」' : '收取叶稿',
      message: '本批只补入所选叶稿。沿用同一作者编号与作品编号并递增版本号时，之前收过的其他叶稿自动保留合并。',
      fields: [
        { id: 'title', label: '作品名称', value: defaultTitle },
        { id: 'authorId', label: '作者编号（字母或数字开头）', value: defaults.authorId || 'local' },
        { id: 'workId', label: '作品编号', value: defaults.workId || '' },
        { id: 'version', label: '作品版本', value: String(defaults.version || '1') },
        { id: 'layer', label: '路径未注明时所属资料', value: defaults.layer || '', options: [{ value: '', label: '按文件夹识别' }, ...Object.entries(MATERIAL_LAYER_LABELS).map(([value, label]) => ({ value, label:value==='TN'?'天气与环境':label }))] },
        { id: 'regionId', label: '默认适用地区（天气与环境、节庆与活动）', value: defaults.regionId || '', options: regionChoices },
      ],
      choices: [cancel, { id: 'receive', label: '收取', primary: true }],
    });
    if (meta.id !== 'receive') return null;
    const version = Number(meta.values.version);
    const previousFragments = await library.previousFragments(meta.values.authorId, meta.values.workId, version);
    const publication = await parseMaterialLeaves(picked, {
      ...meta.values,
      version,
      previousFragments,
      regions,isolatedBoard:materialLibrary.isolatedBoard,
      calendarBase:boardRealm.calendarBase,calendarSpec:boardRealm.calendarSpec && {...boardRealm.calendarSpec,realmId:boardRealm.realmId},
      mapId: ui.bridge.board?.mapId || ui.bridge.board?.id || 'japan',
    });
    return library.receive(publication, { incremental: true, localData:data });
  }
  const editionLabel=row=>[row.title,'作者 '+row.authorId,'作品 '+row.workId,'第 '+row.version+' 版'].filter(Boolean).join(' · ');
  const numberLine=f=>f.destinations?.map(d=>'分类 '+d.termNumber+'　切片 '+d.shortNumber).join('\n') ||
    [f.termNumber && (f.layer==='IN' || f.layer==='EX'?'分类 ':'词条 ')+f.termNumber,
      f.shortNumber && f.shortNumber!==f.termNumber && '切片 '+f.shortNumber].filter(Boolean).join('　');
  async function view(row) {
    const pending = row.fragments.filter(f => f.pending);
    const added=new Set(row.added),updated=new Set(row.updated);
    const details = [...row.fragments,...row.withdrawn.map(f=>({...f,withdrawn:true}))];
    const supplements=row.fragments.filter(f=>f.supplement);
    const derived=row.lineageId && row.lineageId!==row.authorId+'/'+row.workId;
    const older=row.version<row.installedVersion;
    const original=row.active && (derived || row.installedVersion && !row.bundled) &&
      library.list().filter(r=>r.authorId+'/'+r.workId===row.lineageId).sort((a,b)=>Number(b.bundled)-Number(a.bundled) || b.version-a.version)[0];
    const result = await ask({ title:row.title + ' · 第 ' + row.version + ' 版',
      message:[(row.bundled?'官方内置 · ':'')+'作者 '+row.authorId+' · 作品 '+row.workId,
        row.basedOn?'改编自　'+editionLabel(row.basedOn):derived?'同源作品　'+row.lineageId:'',
        older?'本版早于内置第 '+row.installedVersion+' 版，仅供查阅。':
          row.replacing?'采用后整套替换「'+editionLabel(row.replacing)+'」。':'',
        row.overlaps?(row.active?'本版采用 '+row.selectedCount+' / '+row.targetCount+' 条。':'已有来源的词条保留原选择。')+
          row.overlaps+' 条有多个来源，可在词条详情切换。':'',
        supplements.length?'增补切片 '+supplements.length+' 条'+(row.active?' · 已接入 '+supplements.filter(f=>f.selected).length+' 条':''):'',
        changeText(row),
        pending.length ? pending.length + ' 段条件待核，采用后跳过这些段落。' : '',
        details.length ? '可按编号查看当前条件及变动，也可继续逐篇补入新叶稿。' : '本版没有词条。'].filter(Boolean).join('\n'),
      fields:details.length ? [{id:'leaf',label:'词条',value:'0',
        options:details.map((f,i) => ({value:String(i),label:[f.withdrawn?'撤下':added.has(f.id)?'新增':updated.has(f.id)?'更新':'',
          f.shortNumber,f.title,f.destinations?.length>1 && '共'+f.destinations.length+'片'].filter(Boolean).join(' · ')}))}] : [],
      choices:[cancel,...(details.length?[{id:'details',label:'查看所选词条'}]:[]),
        {id:'append',label:'补入叶稿(.md)'},
        ...(original?[{id:'original',label:original.bundled?'恢复内置版':'恢复原作'}]:[]),
        ...(older?[]:[row.active?{id:'off',label:'停用此作品'}:
          {id:'adopt',label:row.replacing?'整套采用本版':'采用本版',primary:true}])] });
    if (result.id === 'details') {
      const f = details[Number(result.values.leaf)];
      await ui.ask({title:f.title,message:[editionLabel(f.materialSource),numberLine(f),
        f.termReference?.includes('/') && '词条引用　'+f.termReference,
        f.sliceReference?.includes('/') && '切片引用　'+f.sliceReference,
        f.materialSource?.origin && '原稿　'+editionLabel(f.materialSource.origin),
        ...(f.materialSource?.upstream || []).map(from=>'上游　'+editionLabel(from)),
        f.withdrawn?'第 '+row.version+' 版撤下':f.supplement?'增补切片'+(row.active && !f.selected?' · 原词条未启用':''):row.active && !f.selected?'本条正在使用其他来源':'',
        f.categoryId && fragmentConditionText(ui.engine.data.materialLibrary,{...f,regionId:f.regionId||'@any',pendingCondition:f.pending})].filter(Boolean).join('\n'),choices:[cancel]});
      return view(row);
    }
    if (result.id === 'append') {
      const picked = await files('md');
      if (!picked.length) return view(row);
      const allVersions = library.list().filter(r => r.key === row.key).map(r => r.version);
      const nextVer = Math.max(row.version, ...allVersions) + 1;
      const sampleFrag = row.fragments[0];
      const inferredLayer = sampleFrag?.layer || '';
      const inferredRegion = sampleFrag?.regionId && sampleFrag.regionId !== '@any' ? sampleFrag.regionId : '';
      const receipt = await receiveLeaves(picked, {
        append: true,
        title: row.title,
        authorId: row.authorId,
        workId: row.workId,
        version: nextVer,
        layer: inferredLayer,
        regionId: inferredRegion,
      });
      if (!receipt) return view(row);
      ui.notify(receipt.duplicate ? '此前已收过同一版本' : '已补入并生成第 ' + receipt.version + ' 版，待采用');
      return view(library.list().find(r => r.key === receipt.key && r.version === receipt.version));
    }
    if (result.id==='original' && original) {
      await library.adopt(original.key,original.version);
      ui.notify('已恢复「'+editionLabel(original)+'」');
    } else if (result.id === 'adopt' || result.id === 'off') {
      await library.adopt(row.key,result.id === 'adopt' ? row.version : null);
      ui.notify(result.id === 'adopt' ? '已采用本版词条' : '已停用此作品');
    }
  }
  return async function open() {
    if (!library) return;
    let selected;
    while (true) {
      const rows = library.list();
      const choices = rows.map(r => ({value:JSON.stringify([r.key,r.version]),label:editionLabel(r)+(r.bundled?' · 内置':'')+(r.active?' · 已采用':'')}));
      const result = await ask({title:'本地词条收稿',message:'收取后可先查看编号、条件和更新范围，再决定是否采用。支持整夹收取或逐篇选入 .md 叶稿。',
        fields:choices.length?[{id:'receipt',label:'已收作品',value:selected || choices[0].value,options:choices}]:[],
        choices:[{id:'cancel',label:'关闭'},{id:'file',label:'选词条 JSON'},{id:'md',label:'选单篇/多篇 .md'},{id:'folder',label:'选叶稿文件夹'},...(choices.length?[{id:'view',label:'查看所选版本',primary:true}]:[])]});
      if (result.id === 'cancel' || !['view','file','md','folder'].includes(result.id)) return;
      if (result.id === 'view') {
        selected=result.values.receipt;
        const [key,version]=JSON.parse(selected);
        await view(rows.find(r => r.key===key && r.version===version));
        continue;
      }
      const picked = await files(result.id); if (!picked.length) continue;
      let receipt;
      if (result.id==='file') {
        const publication=JSON.parse((await picked[0].text()).replace(/^\uFEFF/,''));
        receipt=await library.receive(publication,{incremental:false});
      } else {
        receipt=await receiveLeaves(picked);
        if (!receipt) continue;
      }
      selected=JSON.stringify([receipt.key,receipt.version]);
      ui.notify(receipt.duplicate?'此前已收过同一版本':'已收取，待采用');
      await view(library.list().find(r=>r.key===receipt.key && r.version===receipt.version));
    }
  };
}
