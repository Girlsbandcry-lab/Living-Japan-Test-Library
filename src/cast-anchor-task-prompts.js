// LJ-CAST-SHORT-CODES: each wizard step has its own selectable tree and fixed answer format.
export const ANCHOR_PROFILE_FIELDS = [
  ['identity','身份主轴'], ['livingStandard','收入消费与居住层次'],
  ['workAttitude','学业或工作态度'], ['hobbies','空间爱好'],
];

function anchorMaterials(catalog, context) {
  return {
    slots:['user_override','stage_mapping','supplement_context',catalog],
    required:[catalog],
    groups:{stage_mapping:['fictional_stage'],supplement_context:context},
    legacySlots:{spatial_catalog:[catalog]},
  };
}

export const CAST_ANCHOR_TASKS = {
  castAreas: {
    label:'角色常驻据点 · 大生活带规划',
    ...anchorMaterials('area_catalog',['world_lore','character_profiles','story_excerpt']),
    text:`你负责在开局或新角色入场前，结合舞台设定与人物画像，为每位角色从 \`<area_catalog>\` 地理树中挑选最贴合日常动线的 1～2 个活动大区（填写树上对应的 \`[Axx]\` 短选号）。

【判断顺序与五维画像标尺】
1. 先定舞台基准：优先服从玩家本局指定的舞台与架空世界映射；若无特别指定，再看角色当下就读、就职或暂住的城市，不要被角色原籍老家带偏。
2. 再推人物五维落位：综合考量角色的 ① 经济与家境档位（租住单间、老街祖宅或高档公寓）、② 年龄职业与昼夜作息、③ 兴趣偏好与消费习惯、④ 性格社交边界（喜闹市还是偏僻静街）、⑤ 人际圈层（同校、同乐队、同职场角色宜保持合理通勤半径，既可同片区也可邻区通联）。
3. 资料未写明的细节，请顺着上述五维做合乎生活常识的推演，不要机械留空。

{{玩家最高指令与偏好}}
{{架空舞台与现世地理映射}}
{{补充世界书与角色上下文}}
{{大区地理树}}

【思维链与防抢答引导】
请先在 \`<thinking>\` 内按下列填空清单简短推演，不要在 \`<thinking>\` 内提前写出最终定界块：
<thinking>
1. [舞台基准锚定]
   - IF 存在玩家指定舞台或架空映射 -> 锁定核心城市/片区基准: ____（忽略原设异地老家）
   - ELSE -> 按角色当前日常活动城市定调: ____
2. [逐角色五维速写与通勤圈核对]
   - 角色名: ____ | 家境/职业/作息: ____ | 社交与兴趣倾向: ____ | 关联角色通勤呼应: ____ -> 拟选大区短号: ____
   （按需逐人重复，简明扼要，不写长篇散文）
3. [目录核验] 所选 \`[Axx]\` 均真实存在于 \`<area_catalog>\`: [是/修正为 ____]
</thinking>`,
    format:`完成 \`<thinking>\` 后，严格按以下定界块输出，每名角色一行，大区只填 \`Axx\` 短选号（最多 2 个，逗号分隔）：
[CAST_AREA_PLAN]
角色名 | A01, A03 | 一句话说明落位理由（25字内）
[/CAST_AREA_PLAN]`,
  },
  castPlaces: {
    label:'角色常驻据点 · 具体地点落位',
    ...anchorMaterials('place_catalog',['world_lore','character_profiles']),
    text:`你负责在已锁定的区域地理树 \`<place_catalog>\` 中，为每位角色挑选可直接落地的「住处片区 \`[Sxx]\`」与「工作/上学/常去据点 \`[Pxxx]\`」候选。

【选点与业态匹配标尺】
1. 住处优先选树上的居住街区/生活片区 \`[Sxx]\`（不必硬绑进某家商用店铺）；若角色设定明确住在自家经营店铺楼上、宿舍或特定设施内，也可直接选对应 \`[Pxxx]\`。
2. 上学、打工、排练或常去据点从具体点位 \`[Pxxx]\` 中挑选，留意括号内的业态标签与人物五维画像吻合（例如高中生选高校而非大学，夜猫子乐手选 Livehouse、录音棚或深夜餐饮，讲究家境的角色避开违和廉价场所）。
3. 每类据点给出 2～3 个梯度候选（首选最贴脸，备选留出同圈层微调空间），回复时只需填 \`Sxx\` 或 \`Pxxx\` 短选号加简短身份/用途说明，无需手抄完整行政长路径。

{{玩家最高指令与偏好}}
{{架空舞台与现世地理映射}}
{{补充世界书与角色上下文}}
{{片区与场所地理树}}

【思维链与防抢答引导】
请先在 \`<thinking>\` 内按填空清单完成核对，不要在 \`<thinking>\` 内提前输出定界块：
<thinking>
1. [舞台与人际距离复核] 核心活动圈: ____ | 需保持同校/同店/邻街呼应的角色组: ____
2. [逐角色五维落点 Check_List]
   - 角色: ____ | 经济与作息标签: ____
   - 住处筛选（匹配安静度/租金感）: 首选 ____，备选 ____
   - 主业/学业筛选（匹配年龄与身份标签）: 首选 ____，备选 ____
   - 常去第三空间（匹配爱好与性格）: 首选 ____，备选 ____
3. [编码复核] 所有 \`Sxx / Pxxx\` 均来自 \`<place_catalog>\` 真实节点，无自造编号: [已确认]
</thinking>`,
    format:`完成 \`<thinking>\` 后，严格按以下定界块输出（每项填 \`短选号 | 贴合角色的简短用途或身份\`，无该项可省略对应候选行）：
[CAST_PLACE_CANDIDATES]
角色: 角色名
住处候选1: S02 | 老街木造公寓二楼单间
住处候选2: S05 | 近车站通勤合租房
学校或工作候选1: P014 | 放学后打工的唱片行店员
学校或工作候选2: P003 | 就读高二部
常去据点候选1: P028 | 周末固定排练的地下演出空间
常去据点候选2: P041 | 深夜常坐角落席的家庭餐厅
[/CAST_PLACE_CANDIDATES]`,
  },
};
