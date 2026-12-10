// Run the installed host's scanner with its own event bus, book cache, timed effects and prompt storage.
const scannerPath = '/scripts/world-info.js';
let importBindings;

async function scannerImports() {
  const response = await fetch(scannerPath);
  if (!response.ok) throw new Error('酒馆世界书扫描模块读取失败');
  const source = await response.text();
  const imports = [];
  for (const match of source.matchAll(/^import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/gmu)) {
    const names = match[1].split(',').map(s => s.trim().split(/\s+as\s+/)[0]).filter(Boolean);
    if (!names.every(name => /^[$\w]+$/u.test(name))) throw new Error('酒馆世界书依赖格式已变化');
    imports.push({url:new URL(match[2], new URL(scannerPath,location.href)).href, names});
  }
  if (!imports.length) throw new Error('无法识别酒馆世界书依赖');
  return imports;
}

async function makeScanner(frame, bindings, urls) {
  importBindings ??= scannerImports().catch(error => { importBindings = null; throw error; });
  const imports = {};
  const child = frame.contentWindow;
  child.readBindings = bindings;
  child.$ = () => [];
  child.toastr = {warning() {}};
  for (const {url,names} of await importBindings) {
    const source = names.map(name => 'export const '+name+' = window.readBindings.'+name+';').join('\n');
    imports[url] = URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
    urls.push(imports[url]);
  }
  const map = child.document.createElement('script');
  map.type = 'importmap';
  map.textContent = JSON.stringify({imports});
  child.document.head.append(map);
  return child.Function('url','return import(url)')(new URL(scannerPath,location.href).href);
}

export async function scanPostReplyBooks({ctx,chat,worldInfoTrigger,prepare,substitute,signal}) {
  const [host,utils,{StructuredCloneMap},{GENERATION_TYPE_TRIGGERS}] = await Promise.all([import('/scripts/world-info.js'),
    import('/scripts/utils.js'),import('/scripts/util/StructuredCloneMap.js'),import('/scripts/constants.js')]);
  const config = structuredClone(host.getWorldInfoSettings());
  const card = ctx.characters?.[ctx.characterId];
  const avatar = card?.avatar?.replace(/\.[^.]+$/u,'') || '';
  const extras = config.world_info?.charLore?.find(row=>row.name === avatar)?.extraBooks || [];
  const bound = new Set([card?.data?.extensions?.world,...extras].filter(Boolean));
  const metadata = structuredClone(ctx.chatMetadata || {});
  const persona = ctx.powerUserSettings?.persona_description_lorebook;
  const names = new Set([...bound,...host.selected_world_info,metadata.world_info,persona].filter(Boolean));
  const books = await Promise.all([...names].map(async name=>[name, await host.loadWorldInfo(name)]));
  signal?.throwIfAborted();
  let prepared = false, preparationError;
  const events = {WORLDINFO_ENTRIES_LOADED:'loaded',WORLDINFO_SCAN_DONE:'scanned'};
  const extensionPrompts = {};
  for (const [name, row] of Object.entries(ctx.extensionPrompts || {})) {
    if (row?.scan) extensionPrompts[name] = {scan:true,value:row.value};
  }
  const context = {extensionPrompts,tagMap:ctx.tagMap || {}};
  const bindings = {
    this_chid:ctx.characterId, characters:ctx.characters || [], chat_metadata:metadata,
    power_user:{persona_description_lorebook:persona}, getContext:()=>context,
    getCharaFilename:()=>avatar, getTagKeyForEntity:()=>card?.avatar,
    getExtensionPromptByName:key=>substitute(extensionPrompts[key]?.value || ''),
    event_types:events, eventSource:{async emit(type, data) {
      if (type === events.WORLDINFO_ENTRIES_LOADED) {
        try { await prepare(data,bound); prepared = true; } catch (error) { preparationError = error; throw error; }
      }
    }},
    substituteParams:substitute,
    getTokenCountAsync:ctx.getTokenCountAsync, getStringHash:utils.getStringHash, escapeRegex:utils.escapeRegex,
    getRegexedString:text=>text, regex_placement:{WORLD_INFO:0}, shouldWIAddPrompt:false,
    FilterHelper:class {}, StructuredCloneMap,
    debounce:()=>()=>{}, debounce_timeout:{}, GENERATION_TYPE_TRIGGERS,
  };
  const frame = document.createElement('iframe'), urls = [];
  frame.hidden = true;
  document.body.append(frame);
  try {
    const scanner = await makeScanner(frame,bindings,urls);
    Object.assign(scanner.world_info,config.world_info);
    scanner.updateWorldInfoSettings({...config,world_info_overflow_alert:false},[...host.selected_world_info]);
    for (const [name,book] of books) scanner.worldInfoCache.set(name,book || {entries:{}});
    // Use the same trigger and fallback as the host's original world-info scan.
    const trigger = GENERATION_TYPE_TRIGGERS.includes(worldInfoTrigger) ? worldInfoTrigger : 'normal';
    const scanData = {trigger,personaDescription:substitute(ctx.powerUserSettings?.persona_description),
      characterDescription:substitute(card?.description ?? card?.data?.description),
      characterPersonality:substitute(card?.personality ?? card?.data?.personality),
      characterDepthPrompt:substitute(card?.data?.extensions?.depth_prompt?.prompt),
      scenario:substitute(metadata.scenario || card?.scenario || card?.data?.scenario),creatorNotes:substitute(card?.data?.creator_notes)};
    const messages = chat.map(row=>config.world_info_include_names && row.name ? row.name+': '+row.mes : row.mes).reverse();
    signal?.throwIfAborted();
    const {allActivatedEntries} = await scanner.checkWorldInfo(messages,ctx.maxContext || 4096,false,scanData);
    if (preparationError) throw preparationError;
    if (!prepared) throw new Error('酒馆未向本次扫描提供已绑定世界书');
    signal?.throwIfAborted();
    return [...allActivatedEntries];
  } finally {
    frame.remove();
    urls.forEach(url=>URL.revokeObjectURL(url));
  }
}
