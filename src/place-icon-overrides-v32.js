import { JAPAN_SPATIAL_DIRECTORY } from '../data/materials/japan-spatial-directory.js';
import { V32_PLACE_ICONS } from './map-point-icon-v32.js';

export const V32_LEAF_ICON_OVERRIDES = Object.freeze(Object.fromEntries(JAPAN_SPATIAL_DIRECTORY
  .filter(row => row.isLeaf && Object.hasOwn(V32_PLACE_ICONS, row.iconId))
  .map(row => [row.id, row.iconId])));
