import { readingData } from '../src/reading-data.js';

export function placeProsePill(data, packageId, text, { draft = false, original = false } = {}) {
  const count = String(text ?? '').trim().length;
  const pkg = readingData(data).packages.get(packageId);
  const personal = Boolean(pkg?.userSlotId);
  const source = personal ? '个人' : pkg?.sharedBodyRef || pkg?.authorBodyRef ? '收稿' : '内置';
  let label = '0 字', state = ' is-empty';
  if (original && (count || (pkg && !personal))) {
    label = `${source}原文 · ${count}字`; state = ' is-orig';
  } else if (!original && (draft || (count && personal))) {
    label = `修改稿 · ${count}字`; state = ' is-draft';
  } else if (count) {
    label = `${source} · ${count}字`; state = '';
  }
  return `<span class="lj-inline-char-pill${state}" data-place-body-count>${label}</span>`;
}
