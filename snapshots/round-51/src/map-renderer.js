import { createBoardMap } from './board-map.js';
import { createNationalMap } from './national-map.js';

// LJ-MAP-RENDERER-ENTRY: the surface draws places; the host owns selection, routes and edits.
/**
 * Mount one renderer in the supplied surface. The host moves this same surface
 * between normal and full map. interactionViewport bounds the interactive area
 * when the portrait map also paints beneath the details panel.
 *
 * The host supplies catalog, map data and getLivingAreaFrame for fitting.
 * Renderers notify it via onSelect, onAppend, onEmptyClick, onPickPosition,
 * onViewChange and onError. Entity events carry the selected catalog entity;
 * position picks are draft candidates until the host confirms them.
 *
 * The returned controller supports view/zoom/fit, region and mode changes,
 * selection/locating, search results and bounds, route and point overlays,
 * draft picking, theme and destroy. Image boards also expose showSheet.
 */
export function createMapRenderer(surface, options) {
  return options.board ? createBoardMap(surface, options) : createNationalMap(surface, options);
}
