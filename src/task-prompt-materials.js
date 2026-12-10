// LJ-4.1-MATERIALS: editable slots order the separate user-material message.
const names = {
  user_override:'玩家最高指令与偏好', fictional_stage:'架空包舞台树', world_lore:'世界观与阶段共识',
  character_profiles:'角色侧写档案', spatial_catalog:'候选空间目录', story_excerpt:'可选近期剧情摘录',
  stage_prose_style:'舞台文风与白描约束', worldbook_catalog:'世界书条目目录',
  project_survey:'作者开局问卷', pack_catalog:'本机资料包目录', batch_targets:'本批待写目标',
  discussion_record:'作者讨论记录', project_draft:'当前工程草稿',
  world_setting:'核心世界观总纲', season_weather:'作品天气与时令树', event_list:'情境活动目录',
  world_loc_info:'局部空间目录', scene_context:'当前与近期时空基准', cast_anchors:'角色据点与上次位置',
  calendar_rule:'作品自由历法说明', story_progress:'本轮数据库剧情推进', cast_trail:'近期角色位置轨迹',
  reply_text:'本轮落地正文原文',
};
export const slotName = tag => names[tag];
const slotToken = tag => '{{' + slotName(tag) + '}}';

export function missingTaskSlots(spec, text) {
  return (spec.required || []).filter(tag => !text.includes(slotToken(tag)));
}

export function orderedTaskSlots(spec, rule) {
  const slots = spec.slots || [];
  const referenced = slots.filter(tag => rule.includes(slotToken(tag)))
    .sort((a,b) => rule.indexOf(slotToken(a)) - rule.indexOf(slotToken(b)));
  return referenced.length ? [...referenced,...missingTaskSlots(spec,rule)] : slots;
}

export function compileTaskPrompt(spec, rule, values = {}) {
  const ordered = orderedTaskSlots(spec,rule);
  const filled = tag => typeof values[tag] === 'string' && values[tag].trim();
  const materials = [...new Set(ordered)].filter(filled)
    .map(tag => '<' + tag + '>\n' + values[tag] + '\n</' + tag + '>').join('\n\n');
  // Drop stand-alone declarations; inline references stay readable without repeating their data.
  const declared = (spec.slots || []).filter(tag => rule.includes(slotToken(tag)));
  const instructions = declared.length ? rule.split(/\r?\n/u).flatMap(line => {
    let visible = line;
    let declaration = line;
    for (const tag of declared) {
      const token = slotToken(tag);
      declaration = declaration.replaceAll(token,'');
      visible = visible.replaceAll(token,filled(tag) ? '【' + slotName(tag) + '】' : '');
    }
    return !declaration.trim() && line.trim() ? [] : [visible];
  }).join('\n').trimEnd() : rule;
  return {instructions:[instructions,spec.format].filter(Boolean).join('\n\n'),materials};
}
