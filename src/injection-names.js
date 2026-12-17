import { canonicalPlaceContext, placeIdentityIds } from './place-identities.js';
import { placeDetailPackageIds } from './place-metadata.js';
import { chainPlaceIdentity } from './chain-place-names.js';
import { isRailStation, presentStation } from './station-presentation.js';
import { calendarFocusPlace, isSpatialPlace, placeAdministrativeIdentity } from './place-admin-context.js';
import { boardContainerLevel } from './board-region-containers.js';
import { directSpaceParentIds, resolveSpatialParentChain, surfaceNameOf, usesSurfaceNames } from './place-surface-names.js';
import { isLivingArea } from './living-area-map.js';

// LJ-INJECTION-NAME-Q09: UI activation text shares identity-aware names without registering new macro triggers.
const unique = values => [...new Set(values.filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()))];
const key = value => String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/gu, '');

export function injectionName(entity, data = {}) {
  if (typeof entity === 'string') return entity;
  if (!entity) return '';
  if (usesSurfaceNames(entity)) return surfaceNameOf(entity);
  const canonical = canonicalPlaceContext(entity, data), identity = { ...canonical, ...entity };
  if (isRailStation(identity)) return presentStation(identity, data).name;
  const chain = chainPlaceIdentity(entity, data);
  if (chain?.name) return chain.name;

  const ids = new Set(placeIdentityIds(entity, data));
  const packageIds = new Set([...(entity.packageIds || []), ...(canonical?.packageIds || []), ...placeDetailPackageIds(entity, data)]);
  const packages = (data.packages || []).filter(item => !item.materialFragmentId && (ids.has(item.placeId) || packageIds.has(item.id)));
  const activation = unique([entity.activationName, canonical?.activationName]);
  const fullNames = unique([...(entity.fullNames || []), ...(canonical?.fullNames || [])]);
  const registered = unique(packages.flatMap(item => item.fullTriggers || []));
  const full = unique([...activation, ...fullNames, ...registered]);
  const preferred = unique([...activation, ...packages.map(item => item.displayName)]).filter(value => full.some(name => key(name) === key(value)));
  const short = new Set(unique([entity.shortName, canonical?.shortName]).filter(value => preferred.some(name => key(name) !== key(value) && key(name).includes(key(value)))).map(key));
  const complete = full.filter(value => !short.has(key(value)));
  const isFull = value => value && complete.some(name => key(name) === key(value));
  const preservesFull = value => value && !short.has(key(value)) && complete.some(name => key(value).includes(key(name)));
  const selected = unique([
    preservesFull(entity.name) && entity.name,
    ...activation.filter(isFull),
    preservesFull(canonical?.name) && canonical.name,
    ...packages.map(item => item.displayName).filter(isFull),
    ...fullNames.filter(isFull), ...registered.filter(isFull),
  ])[0];
  if (selected) return selected;

  const fallback = unique([entity.name, entity.label, canonical?.name, canonical?.label])[0] || '';
  for (const item of packages) {
    const combination = item.locationComposite;
    if (!combination?.cores?.some(core => key(core) === key(fallback))) continue;
    const qualifier = unique(combination.qualifiers || [])[0];
    if (qualifier) return qualifier + ' ' + fallback;
  }
  return fallback;
}

export function qualifiedInjectionName(entity, data = {}, name = injectionName(entity, data)) {
  if (!usesSurfaceNames(entity) && entity?.routeLabel && entity.mapRole === 'station') return entity.routeLabel;
  if (!name) return name;
  const nodes = data.canonicalPlaceContexts?.adminNodes;
  const administrative = !isSpatialPlace(entity, nodes);
  const boardPath = entity?.adminNodes?.filter(row => boardContainerLevel(row.typeId)).map(surfaceNameOf).filter(Boolean).join(' ');
  const admin = !boardPath && placeAdministrativeIdentity(administrative ? calendarFocusPlace(entity, nodes) : entity, data);
  if (administrative) return boardPath || (admin?.id === entity.id && admin.label) || name;
  const address = boardPath || admin?.label;
  if (usesSurfaceNames(entity)) {
    const parents = entity.injectionParents || [];
    if (!entity.injectionParents) {
      const seen = new Set([entity.id]);
      let current = entity;
      while (current) {
        current = directSpaceParentIds(current).filter(id => !seen.has(id)).map(id => canonicalPlaceContext(id, data))
          .find(row => isSpatialPlace(row, data.canonicalPlaceContexts?.adminNodes) && !row.browseOnly && !seen.has(row.id));
        if (!current) break;
        seen.add(current.id);
        parents.push(current);
        if (isLivingArea(current)) break;
      }
    }
    // LJ-R30-ADDRESS · 真实父子按编号逐层写出。只略过技术壳、子名已含的母楼和重复行政前缀。
    const labels = [name];
    let child = entity;
    for (const parent of parents) {
      const label = surfaceNameOf(parent);
      if (!label || parent.technicalShell || ['technical_shell', 'wrapper'].includes(parent.kind)) continue;
      const childName = surfaceNameOf(child).normalize('NFKC').toLowerCase();
      const parentName = label.normalize('NFKC').toLowerCase();
      const included = !isLivingArea(parent) && !child.surfaceNeedsContext &&
        childName.startsWith(parentName) && /^\s/u.test(childName.slice(parentName.length));
      const repeatedContainer = labels.length>1 && parent.kind==='facility' && child.kind==='facility' &&
        childName===parentName && labels.at(-1)===surfaceNameOf(child) && key(label)!==key(name);
      if (!included && !repeatedContainer) labels.push(label);
      child = parent;
    }
    if (address && !labels.some(label=>key(label)===key(address))) labels.push(address);
    return labels.reverse().join(' ');
  }
  return address ? address + ' ' + name : name;
}

export async function prepareInjectionPlace(entity, catalog) {
  // LJ-PILOT-STATION-ADDRESS · 全国图只给未下载的站提供路线名，两种追加都认当前地点。
  if (!catalog || (!usesSurfaceNames(entity) && entity?.mapRole !== 'station')) return entity;
  const selected = await catalog.resolve(entity.id) || entity;
  if (!usesSurfaceNames(selected)) return entity;
  const injectionParents = await resolveSpatialParentChain(selected, catalog, isLivingArea);
  return injectionParents.length ? { ...selected, injectionParents } : selected;
}

export async function prepareInjectionEndpoints(endpoints, selection, data, catalog) {
  const [origin, destination] = await Promise.all([selection.origin, selection.destination].map(entity => prepareInjectionPlace(entity,catalog)));
  const route = injectionEndpoints(endpoints, {origin,destination}, data);
  if (usesSurfaceNames(origin) && route.origin) route.origin.preservePlaceName = true;
  if (usesSurfaceNames(destination) && route.destination) route.destination.preservePlaceName = true;
  return route;
}

export function injectionEndpoints(endpoints, selection, data = {}) {
  return Object.fromEntries(Object.entries(endpoints).map(([key, value]) => {
    if (!['origin', 'destination'].includes(key) || !value) return [key, value];
    return [key, { ...value, label: qualifiedInjectionName(selection[key], data) || value.label }];
  }));
}
