import { isDatabaseRecap } from './calibration-frame.js';
import { isMainStoryTimeRule } from './sub-api-worldbook-sources.js';
import { readStoryFloor, semanticFloorText } from './chat-story-floor.js';
import { scanPostReplyBooks } from './post-reply-world-scan.js';
import { floorTemplateRenderer } from './post-reply-template.js';

// LJ-QUEUE13-POST-LORE: evaluate the target swipe after its variable update, against independent scan state.
function floorSnapshot(ctx,floorIndex,settings,api) {
  const floors = ctx.chat.slice(0,floorIndex+1);
  const chat = floors.map(row=>{
    const story = readStoryFloor(row), swipe = Number(row?.swipe_id || 0);
    const vars = Array.isArray(row?.variables) ? row.variables[swipe] : row?.variables;
    return {name:row?.name,swipe_id:swipe,is_user:story?.role === 'user',is_system:!!row?.is_system,visible:!!story,
      mes:story ? semanticFloorText(story.text,settings) : '',variables:vars};
  });
  const target = chat[floorIndex], source = floors[floorIndex];
  const previous = source?.variables_initialized?.[target.swipe_id] ? {} :
    chat.slice(0,-1).findLast(row=>row.variables)?.variables;
  const message = {...previous,...target.variables};
  target.variables = message;
  const card = ctx.characters?.[ctx.characterId];
  return structuredClone({floorIndex,chat,userName:ctx.name1,charName:card?.name || ctx.name2,
    characterId:ctx.characterId,character:card ? {name:card.name,avatar:card.avatar,data:{name:card.data?.name,extensions:{world:card.data?.extensions?.world}}} : {},
    scopes:{global:ctx.extensionSettings?.variables?.global || {},initial:api?.initialVariables || {},
      local:ctx.chatMetadata?.variables || {},message}});
}

const controlEntry = /\[(?:InitialVariables\]|(?:GENERATE|RENDER):)|@INJECT/u;
const controlDecorator = /^@@(?:initial_variables|only_preload|generate_after|generate_before|render_after|render_before)\b/u;
const mvuUpdate = /\[mvu_update\]/iu, mvuPlot = /\[mvu_plot\]/iu;
async function filterMvuStoryEntries(ctx,groups) {
  if (!(ctx.Mvu || globalThis.Mvu)) return;
  const settings = ctx.extensionSettings?.mvu_settings || {};
  const primary = ctx.characters?.[ctx.characterId]?.data?.extensions?.world;
  const primaryRows = Object.values(groups).flat().filter(row=>row.world === primary);
  const configuration = primaryRows.filter(row=>row.disable === true && row.comment?.trim().toLowerCase() === '[config_override]')
    .sort((a,b)=>(a.displayIndex ?? Infinity)-(b.displayIndex ?? Infinity))[0];
  let method = settings.更新方式;
  if (configuration) {
    try {
      const override = JSON.parse(configuration.content).更新方式;
      if (['随AI输出','额外模型解析'].includes(override)) method = override;
    } catch { /* MVU ignores invalid character overrides. */ }
  }
  if (method !== '额外模型解析') return;
  const extra = settings.额外模型解析配置;
  if (extra?.应答格式 === '工具调用' && extra.模型来源 !== '更多') {
    if (!ctx.ToolManager?.isToolCallingSupported?.()) return;
    const version = await globalThis.TavernHelper?.getTavernHelperVersion?.();
    if (version && String(version).localeCompare('4.8.4','en',{numeric:true}) < 0) return;
  }
  const supportsExtra = primaryRows.some(entry=>mvuPlot.test(entry.comment) || mvuUpdate.test(entry.comment));
  for (const [source,entries] of Object.entries(groups)) {
    if (source !== 'characterLore' && !supportsExtra) continue;
    for (let i=entries.length-1;i>=0;i--) {
      if (mvuUpdate.test(entries[i].comment) && !mvuPlot.test(entries[i].comment)) entries.splice(i,1);
    }
  }
}
function splitEntry(entry) {
  const lines = String(entry.content || '').split(/\r?\n/u), decorators = [];
  while (lines[0]?.startsWith('@@')) decorators.push(lines.shift());
  return {decorators,body:lines.join('\n')};
}

async function scanWorldContext({ctx,floorIndex,worldContext={},settings,signal,
  api=globalThis.EjsTemplate,scan=scanPostReplyBooks,createRenderer=floorTemplateRenderer}) {
  const ejs = api && api.getFeatures?.()?.enabled !== false ? api : null;
  if (!ejs && !ctx.Mvu && !globalThis.Mvu && (Array.isArray(worldContext.activatedLore) || !ctx.loadWorldInfo)) return worldContext;
  signal?.throwIfAborted();
  const snapshot = floorSnapshot(ctx,floorIndex,settings,ejs);
  const renderer = createRenderer(ejs,snapshot,signal);
  const permitted = new Set();
  const skipped = new Set();
  const identity = row=>JSON.stringify([row.world,row.uid]);
  const render = async(text,entry)=>{
    try { return await renderer.render(text,entry); }
    catch(error) {
      signal?.throwIfAborted();
      skipped.add(identity(entry));
      console.warn('[Living Japan] 本楼世界书条目求值失败',entry.world,entry.uid,String(error?.message || error));
      return '';
    }
  };
  const substitute = text=>String(text ?? '').replace(/\{\{(user|char|getvar::[^{}]+|getglobalvar::[^{}]+)\}\}/giu,(_,key)=>{
    if (key.toLowerCase() === 'user') return snapshot.userName || '';
    if (key.toLowerCase() === 'char') return snapshot.charName || '';
    const [kind,path] = key.split('::');
    const store = kind.toLowerCase() === 'getglobalvar' ? snapshot.scopes.global : snapshot.scopes.local;
    return store[path] ?? '';
  });
  try {
    const activated = await scan({ctx,chat:snapshot.chat.filter(row=>row.visible),worldInfoTrigger:worldContext.worldInfoTrigger,signal,substitute,
      async prepare(groups,bound) {
        await filterMvuStoryEntries(ctx,groups);
        const all = Object.values(groups).flat();
        snapshot.worldEntries = all.map(({world,uid,comment})=>({world,uid,comment}));
        const features = ejs?.getFeatures?.() || {};
        if (ejs && features.generate_loader_enabled !== false) {
          for (const entry of all) {
            if (!entry.comment?.startsWith('[GENERATE:BEFORE]') && !/^@@generate_before\s*$/mu.test(entry.content)) continue;
            const {decorators,body} = splitEntry(entry);
            const enabled = decorators.includes('@@always_enabled') || (features.invert_enabled ? entry.disable : !entry.disable);
            if (!enabled || entry.vectorized || !(entry.constant || decorators.includes('@@activate'))) continue;
            if (entry.group) { skipped.add(identity(entry)); continue; }
            if (entry.useProbability && Math.random()*100 >= entry.probability) continue;
            const condition = decorators.find(line=>line.startsWith('@@if '));
            if (!condition || await render('<%- !!('+condition.slice(5)+') %>',entry) === 'true') await render(substitute(body),entry);
          }
        }
        for (const [group,entries] of Object.entries(groups)) {
          for (let i=entries.length-1;i>=0;i--) {
            const entry = entries[i], {decorators,body} = splitEntry(entry);
            const activated = renderer.activated?.get(identity(entry));
            if (activated) {
              entry.disable = false;
              if (activated.force) Object.assign(entry,{constant:true,delay:0,cooldown:0,delayUntilRecursion:false,
                vectorized:false,triggers:[],ignoreBudget:true,group:''});
            }
            if (entry.disable || (ejs && (controlEntry.test(entry.comment) || decorators.some(line=>controlDecorator.test(line))))) {
              entries.splice(i,1); continue;
            }
            const condition = decorators.find(line=>line.startsWith('@@if '));
            if (!activated && condition && await render('<%- !!('+condition.slice(5)+') %>',entry) !== 'true') {
              entries.splice(i,1); continue;
            }
            const pre = decorators.includes('@@preprocessing') || entry.comment?.includes('[Preprocessing]');
            if (pre) {
              entry.key = await Promise.all((entry.key || []).map(key=>render(substitute(key),entry)));
              entry.keysecondary = await Promise.all((entry.keysecondary || []).map(key=>render(substitute(key),entry)));
            }
            const directives = decorators.filter(line=>line === '@@activate' || line === '@@dont_activate' && !activated?.force);
            entry.content = [...directives,pre ? await render(substitute(body),entry) : body].join('\n');
            if (skipped.has(identity(entry))) { entries.splice(i,1); continue; }
            if (!isMainStoryTimeRule(entry) && (group === 'characterLore' || bound.has(entry.world) || isDatabaseRecap(entry))) {
              permitted.add(identity(entry));
            }
          }
        }
      }});
    const activatedLore = [], summaries = [];
    for (const entry of activated) {
      if (!permitted.has(identity(entry))) continue;
      const content = (await render(entry.content,entry)).trim();
      if (!content) continue;
      if (isDatabaseRecap(entry)) summaries.push('['+entry.comment+']\n'+content);
      else activatedLore.push({world:entry.world,uid:entry.uid,title:entry.comment || '',content});
    }
    return {...worldContext,activatedLore,databaseSummary:summaries.join('\n\n'),
      postReplyLoreStatus:skipped.size ? 'partial' : 'fresh', skippedLoreEntries:[...skipped]};
  } finally { await renderer.close(); }
}

export async function resolvePostReplyWorldContext(options) {
  try { return await scanWorldContext(options); }
  catch(error) {
    const {signal,worldContext={}} = options;
    signal?.throwIfAborted();
    const status = Array.isArray(worldContext.activatedLore) ? 'captured' : 'unavailable';
    console.warn('[Living Japan] 本楼世界书刷新失败',status,error);
    return {...worldContext,postReplyLoreStatus:status,postReplyLoreError:String(error?.message || error)};
  }
}
