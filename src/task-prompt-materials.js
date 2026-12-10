// LJ-4.1-MATERIALS: editable slots order the separate user-material message.
import {stripEjsTemplates} from './sub-api-text.js';
const names = {
  stage_mapping:'架空舞台与现世地理映射', supplement_context:'补充世界书与角色上下文',
  area_catalog:'大区地理树', place_catalog:'片区与场所地理树',
  user_override:'玩家最高指令与偏好', fictional_stage:'架空包舞台树', world_lore:'世界观与阶段共识',
  character_profiles:'角色侧写档案', spatial_catalog:'候选空间目录', story_excerpt:'可选近期剧情摘录',
  stage_prose_style:'舞台文风与白描约束', worldbook_catalog:'世界书条目目录',
  project_survey:'作者开局问卷', pack_catalog:'本机资料包目录', batch_targets:'本批待写目标',
  discussion_record:'作者讨论记录', project_draft:'当前工程草稿',
  world_setting:'核心世界观总纲', season_weather:'作品天气与时令树', event_list:'情境活动目录',
  world_loc_info:'局部空间目录', scene_context:'当前与近期时空基准', cast_anchors:'角色据点与上次位置',
  calendar_rule:'作品自由历法说明', story_progress:'本轮数据库剧情推进', cast_trail:'近期角色位置轨迹',
  reply_text:'本轮落地正文原文', active_cast:'本轮更新角色', resting_cast:'静默角色名单',
  recent_trails:'近六层角色轨迹', nearby_places:'角色生活圈地点', leave_snapshots:'重逢与离场快照对比',
  public_scene:'现场与通联见闻', private_scene:'仅主角知晓的细节',
};
export const slotName = tag => names[tag];
const slotToken = tag => '{{' + slotName(tag) + '}}';

// A named macro can select several independent sources. Old single-source macros still select just that source.
function sourcesFor(spec, tag) {
  return spec.groups?.[tag] || spec.legacySlots?.[tag] || [tag];
}
export function declaredTaskSlots(spec, rule) {
  const tags = [...(spec.slots || []),...Object.values(spec.groups || {}).flat(),...Object.keys(spec.legacySlots || {})];
  return [...new Set(tags)].filter(tag => rule.includes(slotToken(tag)))
    .sort((a,b) => rule.indexOf(slotToken(a)) - rule.indexOf(slotToken(b)));
}
export function missingTaskSlots(spec, rule) {
  const referenced = new Set(declaredTaskSlots(spec,rule).flatMap(tag => sourcesFor(spec,tag)));
  return (spec.required || []).filter(tag => !referenced.has(tag) && !(spec.floorSlots?.includes(tag) && rule.includes('<'+tag+'>')));
}
export function orderedTaskMacros(spec, rule) {
  const referenced = declaredTaskSlots(spec,rule);
  const selected = referenced.length ? [...referenced,...missingTaskSlots(spec,rule)] : spec.slots || [];
  return spec.floorSlots ? [...new Set([...selected,...spec.floorSlots])] : selected;
}
export function orderedTaskSlots(spec, rule) {
  return [...new Set(orderedTaskMacros(spec,rule).flatMap(tag => sourcesFor(spec,tag)))];
}

export function compileTaskPrompt(spec, rule, values = {}) {
  const ordered = orderedTaskSlots(spec,rule);
  const cleaned = new Map(ordered.map(tag => {
    const source = values[tag] ?? (spec.legacySlots?.spatial_catalog?.includes(tag) ? values.spatial_catalog : undefined);
    return [tag, typeof source === 'string' ? stripEjsTemplates(source) : ''];
  }));
  const filled = tag => Boolean(cleaned.get(tag)?.trim());
  const materials = ordered.filter(filled)
    .map(tag => '<' + tag + '>\n' + cleaned.get(tag) + '\n</' + tag + '>').join('\n\n');
  // Drop stand-alone declarations; inline references stay readable without repeating their data.
  const declared = declaredTaskSlots(spec,rule);
  const instructions = declared.length ? rule.split(/\r?\n/u).flatMap(line => {
    let visible = line;
    let declaration = line;
    for (const tag of declared) {
      const token = slotToken(tag);
      declaration = declaration.replaceAll(token,'');
      visible = visible.replaceAll(token,sourcesFor(spec,tag).some(filled) ? '【' + slotName(tag) + '】' : '');
    }
    return !declaration.trim() && line.trim() ? [] : [visible];
  }).join('\n').trimEnd() : rule;
  return {instructions:[instructions,spec.format].filter(Boolean).join('\n\n'),materials};
}
