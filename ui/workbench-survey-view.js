const defaultThemes = ['现实街区扩充与原作巡礼','大型多层建筑庄园与室内基地'];

export function surveyFormValues(draft, form = {}) {
  return {
    title:form.title ?? draft.title, authorId:form.authorId ?? draft.authorId, workId:form.workId ?? draft.workId,
    themes:new Set(form.themes ?? defaultThemes), kindChoice:form.kindChoice ?? (draft.packKind || 'auto'),
  };
}
