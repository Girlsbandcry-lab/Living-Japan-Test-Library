import {publishedAddress} from './material-numbers.js';

// LJ-SCENE-PACK: official venue slices reuse the article's body and their published numbers.
export function sceneTargets(article) {
  return article.bundledSource && article.officialJapanEvent && article.officialEventArticle
    ? article.placeScene?.destinations ?? [] : [];
}

// LJ-SCENE-CHOICE · 场所片只读本片的设置，原活动的会期和整条条件留给原稿。
export function placeSceneWindow({conditions={},calendar}) {
  return {conditions,...(calendar && {calendar})};
}

export function placeSlices(article) {
  const {title,regionId,sharedBodyRef,officialEventSourceId,placeScene}=article;
  return sceneTargets(article).map(({categoryId,shortNumber})=>({
    id:publishedAddress(shortNumber), categoryId, title, sliceLabel:placeScene.sliceLabel, regionId,
    builtin:true, bundledSource:true, sceneSourceId:officialEventSourceId, sharedBodyRef,
    ...(article.materialSource && {materialSource:article.materialSource}),
    activationKeywords:[...placeScene.activationKeywords], ...structuredClone(placeSceneWindow(placeScene)),
  }));
}
