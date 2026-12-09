// LJ-R62-BOOK-TIME-LOC: the choice belongs to this operation on this book only.
const templates = [
  {value:'modern', label:'现代'},
  {value:'stage', label:'架空／古代／西幻'},
  {value:'off', label:'不启用'},
];

export function bookTimeLocField(target) {
  const existing = target?.exists !== false;
  return {
    id:'timeLocMode', label:'本书正文时间栏', value:existing ? '' : 'modern',
    options:existing ? [{value:'', label:'沿用本书'}, ...templates] : templates,
  };
}

export function bookTimeLocOptions(value) {
  return templates.some(t => t.value === value) ? {timeLocMode:value} : {};
}

export function bookTimeLocDescription(target) {
  if (!target) return '';
  const state = {modern:'现代',stage:'架空／古代／西幻',off:'已停用',custom:'自定义',absent:'尚无内置时间栏'}[target.mode];
  const current = target.exists && state ? '当前：' + state + '。' : '';
  return current + (target.customActive ? '已改写的内置条目保留原文。' : '') +
    (target.externalActive ? '另有自建时间栏，沿用原设置。' : '');
}

export function bookTimeLocReceipt(result) {
  if (result?.timeLocConflict) return '已应用本次内置时间栏选择。本书另有自建时间栏，仍按原设置启用。';
  return bookTimeLocDescription(result?.timeLoc);
}
