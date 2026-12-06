// LJ-AUTHOR-PROSE: only imported place works use this boundary. Personal writing and geometry stay with their existing owners.
const heading = line => line.trim().replace(/^(?:#{1,6}\s*|[*-]\s+)/,'').replace(/^\*\*(.*?)\*\*$/,'$1').trim();
const bibliography = /^(?:参考资料(?:来源|清单)?|参考来源|参考文献|资料来源|来源清单|书目与来源|来源链接|引用来源)\s*(?:[：:].*|https?:\/\/\S+)?$/u;
const bodyHeading = /^(?:详细介绍正文|详细正文|详细介绍|正文)\s*[：:]?$/u;
const summaryHeading = /^一句话介绍\s*(?:[：:]\s*(.*))?$/u;
const metadata = /^(?:对象ID|地点ID|地点编号|地点名称|行政归属|所属地区|地区分类|原始编号|更新日期|属性名称|详细信息|限定前置|激活条件|取用条件|适用前置)\s*(?:[：:]|$)/iu;
const footnote = /^\s*\[(?:\^?[0-9]{1,3})\]\s*:\s*(?:https?:\/\/|\[)/u;

export function cleanAuthorText(text, part) {
  if (typeof text !== 'string' || !text) return text;
  const lines = text.split(/\r\n?|\n/);
  const labels = lines.map(heading);
  const ref = labels.findIndex((line,i) => bibliography.test(line) || footnote.test(lines[i]));
  const end = ref < 0 ? lines.length : ref;
  const body = labels.slice(0,end).findIndex(line => bodyHeading.test(line));
  const summary = labels.slice(0,end).findIndex(line => summaryHeading.test(line));
  let start = 0, finish = end, inline;
  const hasHeader = body >= 0 && (body === 0 || summary >= 0 && summary < body || labels.slice(0,body).some(line => metadata.test(line)));
  if (part === 'body' && hasHeader) start = body + 1;
  if (part === 'summary' && summary >= 0 && (summary === 0 || hasHeader)) {
    start = summary + 1;
    inline = summaryHeading.exec(labels[summary])[1];
    if (body > summary) finish = body;
    if (!inline) {
      while (start < finish && !lines[start].trim()) start++;
      finish = Math.min(start+1,finish);
    }
  }
  if (ref < 0 && start === 0 && finish === lines.length && inline === undefined) return text;
  return (inline || lines.slice(start,finish).join('\n')).trim();
}

export function cleanAuthorFile(file) {
  if (file?.format !== 'living-japan-author-places') return file;
  let changed=false;
  const places=file.places.map(row=>{
    const body=cleanAuthorText(row.body,'body'),summary=cleanAuthorText(row.summary,'summary');
    let exclusiveEntries=row.exclusiveEntries, exclusiveChanged=false;
    if(Array.isArray(row.exclusiveEntries)){
      exclusiveEntries=row.exclusiveEntries.map(entry=>{
        if(!entry||typeof entry.body!=='string')return entry;
        const nextBody=cleanAuthorText(entry.body,'body');
        if(nextBody===entry.body)return entry;
        exclusiveChanged=true;
        return {...entry,body:nextBody};
      });
    }
    if(body===row.body&&summary===row.summary&&!exclusiveChanged)return row;
    changed=true;
    return {
      ...row,
      ...(body===row.body?{}:{body}),
      ...(summary===row.summary?{}:{summary}),
      ...(exclusiveChanged?{exclusiveEntries}:{}),
    };
  });
  return changed ? {...file,places} : file;
}
