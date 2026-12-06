// LJ-FAVORITE-STAR-R9-20261130: 1:1 composite vermilion-book + gold-star emblem with far-zoom micro LOD.
export const favoriteStarInnerRadius = 0.46;

export function makeStarPoints(cx = 0, cy = 0, rOuter = 1, rInner = favoriteStarInnerRadius) {
  return Array.from({ length: 10 }, (_, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI) / 5;
    const radius = index % 2 ? rInner : rOuter;
    return [+(cx + Math.cos(angle) * radius).toFixed(4), +(cy + Math.sin(angle) * radius).toFixed(4)];
  });
}

export function makeBookmarkPoints(cx = 0, cy = 0, hw = 0.64, hh = 0.92, notch = 0.40, tiltDeg = 0) {
  const bevel = Math.min(hw * 0.22, 0.09);
  const raw = [
    [-hw + bevel, -hh],
    [hw - bevel, -hh],
    [hw, -hh + bevel],
    [hw, hh],
    [0, hh - notch],
    [-hw, hh],
    [-hw, -hh + bevel],
  ];
  const rad = (tiltDeg * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  return raw.map(([dx, dy]) => [
    +(cx + dx * cos - dy * sin).toFixed(4),
    +(cy + dx * sin + dy * cos).toFixed(4),
  ]);
}

function makeFoldSegment(cx, cy, hw, hh, tiltDeg = 0) {
  const y = -hh + hh * 0.42, w = hw * 0.66;
  const rad = (tiltDeg * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  return [
    [+(cx - w * cos - y * sin).toFixed(4), +(cy - w * sin + y * cos).toFixed(4)],
    [+(cx + w * cos - y * sin).toFixed(4), +(cy + w * sin + y * cos).toFixed(4)],
  ];
}

export const favoriteStarPoints = makeStarPoints(0, 0.03, 0.98, favoriteStarInnerRadius);
export const bookmarkPoints = makeBookmarkPoints(0, 0.02, 0.64, 0.92, 0.40, 0);
const starAttr = favoriteStarPoints.map(p => p.join(',')).join(' ');
const ptsToAttr = pts => pts.map(p => p.join(',')).join(' ');

export const placeMarkColors = {
  day: {
    favoriteFill: '#F7B928',
    favoriteStroke: '#9A5B08',
    bookFill: '#D4382D',
    bookStroke: '#7A1710',
    bookFold: '#FFE5E0',
    markSep: '#FFFDF8',
    markHalo: '#FBF9F4',
  },
  night: {
    favoriteFill: '#FFD84D',
    favoriteStroke: '#C87D12',
    bookFill: '#FF5A4E',
    bookStroke: '#9E1E16',
    bookFold: '#FFF0EE',
    markSep: '#5C2208',
    markHalo: '',
  },
};

export function placeMarkLayers(favorite, content, micro = false) {
  if (!favorite && !content) return [];
  if (favorite && !content) {
    return [{ kind: 'star', sep: false, pts: makeStarPoints(0, 0.03, 0.98, micro ? 0.49 : 0.46) }];
  }
  if (!favorite && content) {
    return [{
      kind: 'book',
      sep: false,
      pts: makeBookmarkPoints(0, 0.02, micro ? 0.68 : 0.64, 0.92, micro ? 0.34 : 0.40, 0),
      fold: micro ? null : makeFoldSegment(0, 0.02, 0.64, 0.92, 0),
    }];
  }
  if (micro) {
    return [
      { kind: 'book', sep: false, pts: makeBookmarkPoints(-0.54, -0.38, 0.46, 0.60, 0.22, -16), fold: null },
      { kind: 'star', sep: true, pts: makeStarPoints(0.12, 0.10, 0.92, 0.48) },
    ];
  }
  return [
    {
      kind: 'book',
      sep: false,
      pts: makeBookmarkPoints(-0.48, -0.32, 0.40, 0.56, 0.26, -16),
      fold: makeFoldSegment(-0.48, -0.32, 0.40, 0.56, -16),
    },
    { kind: 'star', sep: true, pts: makeStarPoints(0.11, 0.09, 0.91, 0.44) },
  ];
}

export function placeMarkGeometry(favorite, content, x, y, markerR, { centered = false, standalone = false } = {}) {
  if (!favorite && !content) return null;
  centered ||= standalone;
  // LJ-R29-MAP-MEDAL: the small rim scales its ink; a standalone favourite keeps a readable silhouette.
  const radius = standalone ? 3.3 : centered ? 4.35 : Math.min(6.05, markerR * .46);
  const micro = radius < 4.8;
  const stroke = micro ? Math.min(1.15,radius*.30) : 1.45;
  const bx = centered ? x : x - markerR * 0.74;
  const by = centered ? y : y - markerR * 0.74;
  const reach = radius * 1.16 + stroke * 0.65;
  return {
    favorite: Boolean(favorite),
    content: Boolean(content),
    centered,
    micro,
    x: bx,
    y: by,
    bookX: bx,
    radius,
    stroke,
    reach,
    left: bx - reach,
    top: by - reach,
    right: bx + reach,
    bottom: by + reach,
  };
}

export function placeMarkIcon(favorite, content, { micro = false } = {}) {
  if (!favorite && !content) return '';
  const kind = favorite ? (content ? 'both' : 'favorite') : 'content';
  const layers = placeMarkLayers(favorite, content, micro);
  const viewBox = kind === 'both'
    ? (micro ? '-1.22 -1.18 2.36 2.30' : '-1.18 -1.14 2.32 2.26')
    : '-1.14 -1.12 2.28 2.24';
  const halos = layers.map(layer => `<polygon class="lj-mark-halo" points="${ptsToAttr(layer.pts)}"/>`).join('');
  const shapes = layers.map(layer => {
    const coords = ptsToAttr(layer.pts);
    const sep = layer.sep ? `<polygon class="lj-mark-sep" points="${coords}"/>` : '';
    const main = `<polygon class="lj-mark-${layer.kind}" points="${coords}"/>`;
    const fold = layer.fold
      ? `<line class="lj-mark-fold" x1="${layer.fold[0][0]}" y1="${layer.fold[0][1]}" x2="${layer.fold[1][0]}" y2="${layer.fold[1][1]}"/>`
      : '';
    return sep + main + fold;
  }).join('');
  return `<svg class="lj-place-medal" data-place-mark="${kind}" viewBox="${viewBox}" aria-hidden="true" focusable="false" stroke-linejoin="round">${halos}${shapes}</svg>`;
}

export function favoriteStarIcon(marked) {
  return `<svg class="lj-favorite-star${marked ? ' lj-map-pick-favorite' : ''}" viewBox="-1.15 -1.12 2.30 2.24" aria-hidden="true" focusable="false" stroke-linejoin="round"><polygon points="${starAttr}"/></svg>`;
}
