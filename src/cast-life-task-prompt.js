// LJ-5.2-CAST-LIFE: derived floor facts and optional material share the visible six-section prompt.
const floorSlots = ['scene_context','active_cast','resting_cast','public_scene','private_scene','recent_trails',
  'nearby_places','world_lore','story_progress'];

export const CAST_LIFE_TASK = {
  label:'回复后角色定位与场外生活',
  slots:['user_override','stage_mapping','leave_snapshots',...floorSlots],
  groups:{stage_mapping:['fictional_stage']},
  legacySlots:{character_profiles:['active_cast'],cast_trail:['recent_trails'],spatial_catalog:['nearby_places'],
    story_excerpt:['public_scene','private_scene'],reply_text:['public_scene','private_scene']},
  floorSlots, required:['active_cast'], inlineRequired:['时间切片与场外步频口径'],
  text:`你负责在本楼正文落定后，推演 \`<active_cast>\` 中各位角色在当前时间跨度内的真实生活动向与位置流转。

【五条生活真实感与防全知准则】
1. 跨度匹配定力：同日几分钟到半小时的短对话内，角色保持手头节奏与定力，不刷同义词凑字数，更不无故跨区跑图；跨时段或跨日时，结合住处、学校职场与 \`<nearby_places>\` 自然流转。
2. 作息让位于真实处境：课表、班表与常驻据点只是外部常规预期，优先服从角色手头未完事项、体力疲惫度，以及非人类/特殊体质角色的固有习性（标记豁免日常通勤的角色不套用普通上班上学作息）。
3. 物理隔绝防全知：不在场且未收到远程消息的角色，对主角侧无人目击的私密行动与心理活动一无所知；远程发讯与当面撞见严格区分，远距角色只能收到消息或未读，不能瞬移到场。
4. 轨迹连贯不鬼畜：对照 \`<recent_trails>\` 中的箭头轨迹，避免无理由在两地间来回折返；带有个人未完事项的角色可顺着时间推进，条件成熟时以 \`[幕后完成]\` 收束该事项，并保留具体店名、物件等专有名词不泛化。
5. 下一步只是待定方向：填写的「下一步打算」仅代表角色此刻的个人意向，不是已经发生的事实，留给后续正文自然决定是否成行。

{{玩家最高指令与偏好}}
{{架空舞台与现世地理映射}}
{{时间切片与场外步频口径}}
{{重逢与离场快照对比}}

【三招填空思维链（先在 \`<thinking>\` 内简短填空核对，不在 \`<thinking>\` 内提前输出定界块）】
<thinking>
1. [跨度与轮换短路]
   - 本楼时间跨度档位（短聊 <=30m / 同日跨时段 <=6h / 跨夜中跳 6~48h / 多日长跳 >48h / 叙事跨度词）: ____
   - IF 短聊 <=30m -> 幕后远距角色维持原位原事，仅微调本楼同场/通联角色: [是/否]
   - 本轮精细更新名单（最多 6~8 人）: ____ | 静默维持名单: ____
2. [四级空间距离 × 时间跨度核对]
   - 逐人核验（零距同场 / 短距邻街需步行通勤 / 远距异区仅限远程传讯 / 隔绝域零交互）：
   - 角色: ____ | 上轮位置→拟定位置: ____ | 距离与耗时是否合理（无瞬移、无往返鬼畜）: [合理/修正为 ____] | 作息/未完事/特殊习性优先级: ____
3. [去主角中心化审问]
   - 因未见未闻的主角私密异动而改变行动的角色配额 = 0（实测为: ____，若非 0 立即剔除）
   - 个人私事自然推进或 \`[幕后完成]\` 专有名词保留检查: [已核对]
</thinking>`,
  format:`完成 \`<thinking>\` 后，严格按以下定界块输出（仅输出本轮更新的最多 6～8 人；无变化的静默角色合成一行列在 \`RESTING:\`，无个人未完事项变化时可省略最后一段）：
[CAST_STATE_UPDATE]
角色名 | 当前位置（优先用地理树或邻近表真实地名） | 在场关系（同场/邻近/远距/隔绝） | 此刻外显状态与手头正在做的事（35字内，不写内心暗算） | 下一步打算（待发生意向，25字内） | 个人事项进展（选填，完结标[幕后完成]，无则填-）
RESTING: 维持原状的角色名列表（无则填无）
[/CAST_STATE_UPDATE]`,
};
