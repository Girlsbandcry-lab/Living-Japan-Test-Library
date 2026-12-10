export function flattenEventPublication(file, subjectIds) {
  const leaves = new Map(file.categories.filter(c=>subjectIds.has(c.id)).map(c=>[c.id,c]));
  if (!leaves.size) return file;
  const categories = file.categories.filter(c=>!leaves.has(c.id));
  const fragments = file.fragments.map(f=>{
    const leaf = leaves.get(f.categoryId);
    if (!leaf) return f;
    return {...f,categoryId:leaf.parentId,subjectId:leaf.id,subjectName:leaf.name,
      ...(leaf.activationKeywords?.length && {activationKeywords:leaf.activationKeywords}),...(leaf.adultOnly && {adultOnly:true})};
  });
  return {...file,categories,fragments};
}

export function officialFragmentFields(fragment) {
  const {sourcePath,displayTitle,...fields} = fragment;
  if (displayTitle && displayTitle !== fragment.title) fields.displayTitle = displayTitle;
  return fields;
}
