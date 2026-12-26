import {JAPAN_WEATHER_CATEGORIES} from '../data/materials/japan-weather-seasons.js';

const byCategory = new Map(JAPAN_WEATHER_CATEGORIES.map(row=>[row.id,row]));
export const natureKeywords = categoryId => [...(byCategory.get(categoryId)?.activationKeywords || [])];
export function natureKeywordSlices(categoryId) {
  const links = byCategory.get(categoryId)?.keywordSliceIds || {};
  return Object.fromEntries(Object.entries(links).map(([word,ids])=>[word,[...ids]]));
}

// 旧表单同时写词条和每片的词单。只处理仍带旧归属或跨条片号的稿。
const insectId='tn.wildlife.insects', callsId='tn.wildlife.insect-sounds';
const callLinks=natureKeywordSlices(callsId);
const callSlices=new Set(Object.values(callLinks).flat());
const moved=id=>callSlices.has(id);
function splitInsectWords(words,links,calls) {
  // 仅在对照表上有编号时跟随编号。空列表保持未指定，没设对应的个人词仍属原条。
  const belong=word=>links[word]?.length ? links[word].some(id=>moved(id)===calls)
    : Object.hasOwn(callLinks,word)===calls;
  return {
    activationKeywords:words.filter(belong),
    keywordSliceIds:Object.fromEntries(Object.entries(links).filter(([word])=>belong(word))
      .map(([word,ids])=>[word,ids.filter(id=>moved(id)===calls)])),
  };
}
export function moveInsectSelections({categories,fragments}) {
  const old=categories[insectId];
  const prior=[...callSlices].some(id=>fragments[id]?.categoryId===insectId);
  const into=()=>categories[callsId] ||= {id:callsId};
  const hidden=old?.hiddenSliceIds?.filter(moved);
  if (hidden?.length) {
    const dest=into();
    dest.hiddenSliceIds=[...new Set([...(dest.hiddenSliceIds || []),...hidden])];
    old.hiddenSliceIds=old.hiddenSliceIds.filter(id=>!moved(id));
    if (!old.hiddenSliceIds.length) delete old.hiddenSliceIds;
  }
  if (!prior && !Object.values(old?.keywordSliceIds || {}).some(ids=>Array.isArray(ids) && ids.some(moved))) return;
  const words=old?.activationKeywords ?? [...natureKeywords(insectId),...natureKeywords(callsId)];
  const links=old?.keywordSliceIds ?? {...natureKeywordSlices(insectId),...callLinks};
  for (const row of Object.values(fragments)) {
    if (row.categoryId!==insectId || !row.id.startsWith('builtin:tn.wildlife.insects:')) continue;
    const calls=moved(row.id);
    if (calls) {
      row.categoryId=callsId;
      if (row.subjectName && (row.subjectName==='昆虫' || row.subjectName===old?.name)) delete row.subjectName;
    }
    if (row.keywordSliceIds) Object.assign(row,splitInsectWords(row.activationKeywords ?? words,row.keywordSliceIds,calls));
    else if (row.activationKeywords) {
      if (old?.activationKeywords && row.activationKeywords.length===words.length &&
          row.activationKeywords.every((word,i)=>word===words[i])) delete row.activationKeywords;
      else row.activationKeywords=splitInsectWords(row.activationKeywords,links,calls).activationKeywords;
    }
  }
  if (!old || !(old.activationKeywords || old.keywordSliceIds)) return;
  Object.assign(old,splitInsectWords(words,links,false));
  const dest=into(), part=splitInsectWords(words,links,true);
  dest.activationKeywords ??= part.activationKeywords;
  dest.keywordSliceIds ??= part.keywordSliceIds;
}
// LJ-PILOT-NATURE-PREFILL · 旧填写表只存了改动后的词单。已撤的预填词留在个人旧稿时仍需作者指定，不能因缺键改为整条。
const retiredDefaults = {
  'tn.wildlife.birds': '白鹭 苍鹭 黑尾鸥 银鸥',
  'tn.wildlife.insects': '凤蝶',
  'tn.wildlife.mammals': '鹿群 小鹿 野鹿 梅花鹿 奈良鹿 蝦夷鹿 虾夷鹿 松鼠 飞鼠 鼯鼠 狐狸 赤狐 北狐 野狐',
  'tn.wildlife.amphibians-reptiles': '壁虎 守宫 乌龟 水龟 草龟 红耳龟 龟群',
  'tn.wildlife.marine': '海鸥 鸥群 红嘴鸥 黑尾鸥 银鸥 蛏子',
};

export function keepPersonalNatureLinks(defaults, saved) {
  const prior=retiredDefaults[defaults.id];
  if (!prior || !saved?.activationKeywords?.length || saved.keywordSliceIds!==undefined) return;
  const pending=prior.split(' ').filter(word=>saved.activationKeywords.includes(word));
  if (!pending.length) return;
  return {...defaults.keywordSliceIds,...Object.fromEntries(pending.map(word=>[word,[]]))};
}

// These everyday compound words contain the name of a different object or animal.
const excludedSuffix = {
  梅花: /^(?:鹿|桩|樁|扳手|螺丝|螺絲|形|状|狀|印章)/,
  桃花: /^(?:运|運|债|債|劫|眼)/,
  杜鹃: /^(?:[鸟鳥啼鸣鳴叫])/,
  蝴蝶: /^(?:花|结|結|刀|泳)/,
  粉蝶: /^花/,
  燕子: /^花/,
  葵花: /^(?:宝典|寶典)/,
};

function natureKeywordOccurrenceAllowed(keyword, text, start, end) {
  if (excludedSuffix[keyword]?.test(text.slice(end))) return false;
  if (keyword === '昆虫' && /[趋趨]光$/u.test(text.slice(0,start))) return false;
  if (keyword === '知了' && /[通告得获獲感预預熟察认認]/u.test(text[start - 1] || '')) return false;
  return true;
}

// LJ-NATURE-WHOLE · 同一处只认完整的登记词。分属不同词条时也不把里面的短词再算一遍。
export function natureOccurrenceFor(words, scanner) {
  let spans;
  return (word,text,start,end)=>{
    if (!natureKeywordOccurrenceAllowed(word,text,start,end)) return false;
    if (!spans) {
      spans=[];
      for (const term of words) for (const raw of scanner.matchedRawSpans(term)) {
        if (!raw) continue;
        for (let i=text.indexOf(raw);i>=0;i=text.indexOf(raw,i+1)) {
          if (natureKeywordOccurrenceAllowed(term,text,i,i+raw.length)) spans.push([i,i+raw.length]);
        }
      }
    }
    return !spans.some(([a,b])=>a<=start && end<=b && (a<start || end<b));
  };
}
