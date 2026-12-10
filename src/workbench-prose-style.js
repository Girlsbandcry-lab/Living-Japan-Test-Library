// LJ-4.4-STAGE-PROSE: the writing module and the author's setting notes are independent project inputs.
export const DEFAULT_STAGE_PROSE_STYLE = [
  '先写空间轮廓、尺度和进出动线，再写材质、光线层次和现场声音。',
  '用平实的现代日常中文写短句，少用多层“的”字结构。',
  '避开旅游宣传式空赞、结尾升华、生僻半文言和浓重方言。',
  '只搭空舞台，留出人物行动的空间。省去固定对话和一次性事件。',
].join('\n');

const oldDefaultNotes = '自然中文白描空间格局、材质细节、照明与动线，禁写空洞抒情套话与人物台词。';

export function projectWritingSettings(config = {}) {
  const legacy = config.stageProseText === undefined && config.stageProseEnabled === undefined;
  return {
    worldNotes: legacy && config.worldNotes === oldDefaultNotes ? '' : String(config.worldNotes ?? ''),
    stageProseEnabled: config.stageProseEnabled !== false,
    stageProseText: config.stageProseText ?? DEFAULT_STAGE_PROSE_STYLE,
  };
}

export function activeStageProseStyle(state) {
  return state.stageProseEnabled === false ? '' : (state.stageProseText ?? DEFAULT_STAGE_PROSE_STYLE);
}
