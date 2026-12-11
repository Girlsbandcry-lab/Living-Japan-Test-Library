import { materialFragmentHasContent } from './material-library.js';

// LJ-QUEUE32-SUBJECTS: keep one address per article while grouping the original, editable prose records.
export function environmentSubjectName(category, fragment) {
  if (fragment.subjectName) return fragment.subjectName;
  if (category.layer === 'TN') return category.name;
  if (fragment.standingBody) return fragment.title.trim() || category.name;
  if (fragment.title === category.name || fragment.title.startsWith(category.name + '·')) return category.name;
  return fragment.displayTitle?.trim() || fragment.title.split('·')[0].trim() || category.name;
}

export function environmentSliceTitle(fragment, name) {
  const title = fragment.title.trim();
  if (title.startsWith(name + '·')) return title.slice(name.length + 1).trim() || title;
  const delimiter = title.indexOf('·');
  if (delimiter < 0) return title;
  const prefix = title.slice(0, delimiter).trim();
  const detail = title.slice(delimiter + 1).trim();
  if (prefix === name && detail) return detail;
  if (prefix.endsWith(name) && detail) {
    const month = prefix.slice(0, -name.length);
    if (/^\d{1,2}月$/u.test(month)) return month + '·' + detail;
  }
  return title;
}

export function isEnvironmentBase(fragment) {
  if (fragment.environmentRole) return fragment.environmentRole === 'base';
  return !fragment.pendingCondition && !fragment.calendar && !fragment.scopeNote &&
    !Object.values(fragment.conditions || {}).some(value => Array.isArray(value) ? value.length > 0 : value != null && value !== '' && value !== false);
}

export function buildEnvironmentSubjects(data,{includeDrafts = false, acceptsFragment} = {}) {
  const library = data.materialLibrary;
  if (!library) return [];
  const packages = new Map((data.packages || []).filter(pkg => pkg.materialFragmentId).map(pkg => [pkg.materialFragmentId, pkg]));
  const subjects = new Map();
  for (const fragment of Object.values(library.fragments)) {
    const category = library.categories[fragment.categoryId];
    if (!category || (category.layer !== 'TN' && category.layer !== 'EV')) continue;
    if (acceptsFragment && !acceptsFragment(fragment,category)) continue;
    if (!(includeDrafts && fragment.environmentRole) && !materialFragmentHasContent(fragment, packages.get(fragment.id), data)) continue;
    const {layer, id: categoryId} = category;
    const regionId = fragment.regionId;
    const name = environmentSubjectName(category, fragment);
    const id = JSON.stringify([layer, categoryId, regionId, layer === 'EV' && name !== category.name ? name : '']);
    let subject = subjects.get(id);
    if (!subject) {
      subject = {id, layer, categoryId, regionId, name, base: null, slices: []};
      subjects.set(id, subject);
    }
    if (isEnvironmentBase(fragment) && (!subject.base || (fragment.standingBody && !subject.base.standingBody))) {
      if (subject.base) subject.slices.push({fragment:subject.base, title:environmentSliceTitle(subject.base, name)});
      subject.base = fragment;
    } else {
      subject.slices.push({fragment, title:environmentSliceTitle(fragment, name)});
    }
  }
  return [...subjects.values()];
}
