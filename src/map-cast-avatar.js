// LJ-R61B-CAST-AVATAR: keep small pin portraits with their account, story and character.
export const AVATAR_SOURCES = new Set(['card', 'upload', 'pin']);
const PNG = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/u;
const blank = value => value && value !== 'none' ? String(value) : '';

function storyIdentity(ctx) {
  if (ctx.groupId != null && ctx.groupId !== '') return ['group', String(ctx.groupId)];
  const card = ctx.characters?.[ctx.characterId];
  if (card?.avatar && card.avatar !== 'none') return ['card', card.avatar];
  return ['chat', String(ctx.chatId || ctx.getCurrentChatId?.() || '')];
}

export function castAvatarScope(context = {}, mapId = 'japan', workKey = '') {
  return JSON.stringify([String(mapId), String(workKey || ''), ...storyIdentity(context)]);
}

function personaFile(ctx, selectedAvatar) {
  const explicit = blank(ctx.chatMetadata?.persona || ctx.userAvatar || selectedAvatar);
  if (explicit) return explicit;
  const matches = Object.entries(ctx.powerUserSettings?.personas || {}).filter(([,name]) => name === ctx.name1);
  return matches.length === 1 ? matches[0][0] : '';
}

export function createCastAvatarLookup(ctx = {}, selectedAvatar = '') {
  const group = ctx.groupId != null && ctx.groupId !== '' ? ctx.groups?.find(g => String(g.id) === String(ctx.groupId)) : null;
  const members = new Set(group?.members || []);
  for (const disabled of group?.disabled_members || []) members.delete(disabled);
  const cards = ctx.groupId != null && ctx.groupId !== ''
    ? (ctx.characters || []).filter(card => members.has(card?.avatar)) : [ctx.characters?.[ctx.characterId]].filter(Boolean);
  const userAvatar = personaFile(ctx, selectedAvatar);
  return (name, anchor) => {
    const isUser = Boolean(anchor?.isPlayerPersona);
    const names = [name, anchor?.name, ...(anchor?.aliases || [])].filter(Boolean);
    const matching = isUser ? [] : cards.filter(card => names.includes(card.name || card.data?.name));
    const file = isUser ? userAvatar : matching.length === 1 ? blank(matching[0].avatar) : '';
    return {
      characterKey: isUser ? ['persona', file || name] : file ? ['card', file] : ['npc', name],
      cardUrl: file ? ctx.getThumbnailUrl?.(isUser ? 'persona' : 'avatar', file) || '' : '',
    };
  };
}

export function createCastAvatarPreferences(ctx = {}, scope) {
  const storage = ctx.accountStorage;
  const key = character => 'livingJapan.castAvatar.v1.' + JSON.stringify([scope, character]);
  function read(character) {
    let row;
    try { row = JSON.parse(storage?.getItem(key(character)) || '{}'); } catch { row = {}; }
    const upload = typeof row?.upload === 'string' && PNG.test(row.upload) ? row.upload : '';
    const source = AVATAR_SOURCES.has(row?.source) && (row.source !== 'upload' || upload) ? row.source : 'card';
    return {visible: row?.visible !== false, source, upload};
  }
  function change(character, patch) {
    if (!storage?.setItem) throw new Error('请在酒馆账号就绪后再保存头像或图钉设置。');
    const row = {...read(character), ...patch};
    if (row.source === 'upload' && !row.upload) row.source = 'card';
    if (!row.upload && row.visible && row.source === 'card') storage.removeItem(key(character));
    else storage.setItem(key(character), JSON.stringify(row));
    return row;
  }
  return {read, change};
}

export async function rasterizeCastAvatar(file, doc) {
  if (!file || (file.type && !file.type.startsWith('image/'))) throw new Error('请选择图片文件。');
  const win = doc.defaultView;
  const url = win.URL.createObjectURL(file);
  try {
    const img = new win.Image();
    await new Promise((resolve,reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('图片无法打开，请换一张图片。'));
      img.src = url;
    });
    const edge = Math.min(img.naturalWidth, img.naturalHeight);
    if (!edge) throw new Error('图片没有可用尺寸。');
    const canvas = doc.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const drawing = canvas.getContext('2d');
    drawing.imageSmoothingQuality = 'high';
    drawing.drawImage(img,(img.naturalWidth-edge)/2,(img.naturalHeight-edge)/2,edge,edge,0,0,64,64);
    return canvas.toDataURL('image/png');
  } finally {
    win.URL.revokeObjectURL(url);
  }
}
