import {placeMarkColors} from './favorite-star.js';

export const palettes = {
  day: {
    sea: '#c5e0f3', land: '#f5f2eb', border: '#8c9eae', road: '#d2cfc5',
    river: '#9fcbe8', park: '#dcead9', route: '#1b6cb8', selected: '#c43b2b',
    searchPin: '#234B82', searchPinText: '#FFFFFF', searchPinRim: '#FBF9F4', searchPinInnerRim: 'rgba(255, 255, 255, 0.26)',
    searchPinActive: '#C84B31', searchPinActiveRim: '#FFFDF8', searchClusterAura: 'rgba(35, 75, 130, 0.14)',
    clusterBg: '#e6eff8', clusterBorder: '#3a6289',
    text: '#22364a', textStrong: '#192a3b', textSoft: '#5c7084', station: '#1e3650',
    ink: '#1f3347', secondaryInk: '#596d80', subtle: '#98aab8', accent: '#c43b2b',
    rail: '#7d98b3', region: '#738ca1', smallArea: '#7c92a4', landmark: '#b04476', facility: '#1f6da6',
    halo: '#fbf9f4', boundary: '#8ea4b8', minorBoundary: '#BCC9D4', parkText: '#496e54', point: '#64798c', selectedText: '#9c291c', selectedSurface: '#fffaf6', endpoint: '#147a74', subway: '#8e6f9e', lightRail: '#4b7b9e', tram: '#94745c', branch: '#a5bdd1',
    ordinary: '#64798c', shop: '#2662a8', restaurant: '#b86228', cafe: '#b86228',
    bar: '#7d54a8', konbini: '#2662a8', shopping: '#2662a8', 'food-drink': '#b86228',
    entertainment: '#7d54a8', sights: '#b04476', religion: '#b04476', culture: '#1f6da6',
    education: '#1f6da6', 'parks-nature': '#3d8552', sports: '#3d8552', other: '#64798c',
  },
  night: {
    sea: '#070e18', land: '#0c1624', border: '#3d5672', road: '#1e3046',
    river: '#10243b', park: '#0e2023', route: '#6eb6f5', selected: '#f29d52',
    searchPin: '#3B78C8', searchPinText: '#FFFFFF', searchPinRim: '#0B1421', searchPinInnerRim: 'rgba(195, 224, 255, 0.38)',
    searchPinActive: '#E05A3F', searchPinActiveRim: '#0B1421', searchClusterAura: 'rgba(59, 120, 200, 0.22)',
    clusterBg: '#15263b', clusterBorder: '#6d9cd0',
    text: '#cbd8e6', textStrong: '#ebe5d9', textSoft: '#889fb8', station: '#dce7f3',
    ink: '#e5e0d5', secondaryInk: '#93a9c2', subtle: '#536b85', accent: '#f29d52',
    rail: '#5d88b8', region: '#7498be', smallArea: '#6d8fb4', landmark: '#e58ec0', facility: '#6db2eb',
    halo: '#0b1523', boundary: '#466484', minorBoundary: '#2b435c', parkText: '#8ec09c', point: '#8ea4bc', selectedText: '#ffd29d', selectedSurface: '#241811', endpoint: '#62d6c4', subway: '#b392dc', lightRail: '#78b4e6', tram: '#cfa47e', branch: '#3d5875',
    ordinary: '#8ea4bc', shop: '#7cb4f2', restaurant: '#eba465', cafe: '#eba465',
    bar: '#be9be8', konbini: '#7cb4f2', shopping: '#7cb4f2', 'food-drink': '#eba465',
    entertainment: '#be9be8', sights: '#e58ec0', religion: '#e58ec0', culture: '#6db2eb',
    education: '#6db2eb', 'parks-nature': '#7ac48a', sports: '#7ac48a', other: '#8ea4bc',
  },
};

// Capital-map colors are scoped so older regional maps retain their original rendering.
const capitalOverrides = {
  day: {
    road: '#fffefb', street: '#d5cdc0', streetEdge: '#cbc2b2', streetCore: '#fbfaf6', localStreetEdge: '#d6cec1',
    boundary: '#88a0b5', minorBoundary: '#c3cfd9', rail: '#7996b2',
    ...placeMarkColors.day,
    surveyInk: '#415466', station: '#1f354d', text: '#213549', textStrong: '#192a3b', textSoft: '#596e82',
    ordinary: '#64798c', shop: '#3464b0', restaurant: '#b8681f', cafe: '#b8681f',
    bar: '#825ab5', konbini: '#3464b0', shopping: '#3464b0', 'food-drink': '#b8681f',
    entertainment: '#825ab5', sights: '#a84c86', religion: '#a84c86', culture: '#1e6fa8',
    education: '#1e6fa8', 'parks-nature': '#459153', sports: '#459153', other: '#64798c',
  },
  night: {
    road: '#243850', street: '#253a52', streetEdge: '#2d4561', streetCore: '#142336', localStreetEdge: '#273c55',
    boundary: '#547596', minorBoundary: '#314963', rail: '#6ca6df',
    ...placeMarkColors.night,
    surveyInk: '#b4c4d6', station: '#e4dfd4', text: '#d8e2ee', textStrong: '#ebe5d9', textSoft: '#91a8c2',
    ordinary: '#98aec6', shop: '#86b6f6', restaurant: '#ebb064', cafe: '#ebb064',
    bar: '#c29ced', konbini: '#86b6f6', shopping: '#86b6f6', 'food-drink': '#ebb064',
    entertainment: '#c29ced', sights: '#e492c8', religion: '#e492c8', culture: '#70b8f0',
    education: '#70b8f0', 'parks-nature': '#80cb90', sports: '#80cb90', other: '#98aec6',
  },
};

const CATEGORY_KEYS = {
  'food-drink': 'food-drink',
  shopping: 'shopping',
  entertainment: 'entertainment',
  'culture-sports': 'culture',
  religion: 'sights',
  transport: 'other',
  'public-medical': 'culture',
  education: 'culture',
  'lodging-building': 'other',
  'outdoor-ex': 'parks-nature',
  sights: 'sights',
  culture: 'culture',
  'parks-nature': 'parks-nature',
  sports: 'parks-nature',
  other: 'other',
};
export const mapPalette = theme => palettes[theme === 'night' ? 'night' : 'day'];
export const capitalMapPalette = theme => {
  const key = theme === 'night' ? 'night' : 'day';
  return { ...palettes[key], ...capitalOverrides[key] };
};
export function capitalCategoryColor(group, palette) {
  return palette[CATEGORY_KEYS[group] || 'other'] || palette.other;
}
const hexChannels = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
function luminance(hex) {
  const [r, g, b] = hexChannels(hex).map(value => { const v = value / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
export function legibleLineText(color, background, ink) {
  const from = hexChannels(color), to = hexChannels(ink);
  for (let share = 0; share < 0.7; share += 0.2) {
    const mixed = '#' + from.map((value, index) => Math.round(value + (to[index] - value) * share).toString(16).padStart(2, '0')).join('');
    if (contrast(mixed, background) >= 3) return mixed;
  }
  return ink;
}
export const plateTextColor = (plate, first, second) => contrast(plate, first) >= contrast(plate, second) ? first : second;
export function schematicLineColor(hex, mode) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return mapPalette(mode).rail;
  if (mode !== 'night') return hex;
  const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
  return '#' + channels.map(value => Math.round(value + (255 - value) * 0.32).toString(16).padStart(2, '0')).join('');
}
