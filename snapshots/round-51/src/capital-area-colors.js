import { resolveCanonicalTypeId } from './place-taxonomy-v3.js';

// LJ-R25-AREA-INK: the capital pack's generic living belts retain their geographic taxonomy.
// Map ink only, reviewed against the original map types and the 129 official authored area summaries.
const authoredAreas = {
  nature: [
    '02C9U', '02OTS', '03GVJ', '03UIP', '06WEF', '0BDCV', '0C7X4', '0DNIS', '0DZVC', '0EBOS',
    '0EBVX', '0EETI', '0EEWE',
  ],
  market: [
    '00MQD', '00SBH', '011DI', '01Z0B', '02L87', '02OKF', '0349K', '03668', '0391D', '03GQA',
    '03VFL', '03X1F', '0484Y', '04FVS', '04INI', '04K2J', '052PL', '05J2Z', '060M8', '065NV',
    '06N45', '06SPM', '071SZ', '07DF2', '07HPX', '07NUB', '07S7R', '08G2H', '08VHX', '09IQQ',
    '0A95W', '0BF5Q', '0BKPN', '0CBUV', '0CCMH', '0CEY1', '0DDF2', '0DSGN', '0DYUR', '0EFW2',
  ],
  nightlife: [
    '058PG', '058UL', '0BNY9', '0CEKG',
  ],
  urban: [
    '002B2', '00A3V', '00AH9', '00TM0', '012OG', '01YIJ', '02C37', '02S3H', '0301N', '03LB3',
    '046ML', '04ME1', '04WFX', '05PVE', '06I38', '06ZZD', '07B3X', '07TC9', '08JER', '09855',
    '099SG', '0A1TI', '0B0YQ', '0B7BO', '0BH2A', '0BIGB', '0BIGP', '0BISK', '0BKB9', '0BKEU',
    '0BL13', '0BLE3', '0BPKL', '0BQQ8', '0CCHY', '0CI5B', '0CNA3', '0DY8H',
  ],
  historic: [
    '02CBT', '02Y5X', '0394K', '03QFR', '06CF5', '09QTH', '0BHMH', '0CH2V', '0DHNR', '0DJ6A',
    '0DJ6Q', '0DLND', '0DTDB', '0DZQB', '0E7W9', '0EEB4',
  ],
};
const inkById = new Map(Object.entries(authoredAreas).flatMap(([ink, ids]) => ids.map(id => [id, ink])));
const familyInks = {
  'commercial-street': 'market', 'nightlife-alley': 'nightlife', 'center-work': 'urban',
  'residential-district': 'urban', 'historic-sando': 'historic', 'parks-gardens': 'nature',
  'waterfront-coast': 'nature', 'mountains-rural': 'nature', 'streets-bridges': 'neutral',
};
const tones = {
  day: { nature: '#35684c', market: '#9a4e1c', nightlife: '#9e354a', urban: '#3e5673', historic: '#7a4b3a', neutral: '#665e57' },
  night: { nature: '#8ed9b2', market: '#f8cc65', nightlife: '#f3a6cc', urban: '#b5beed', historic: '#e2a68b', neutral: '#a3b6c1' },
};

export function capitalGeographicColor(area, theme, livingArea = false) {
  const raw = area.typeId || area.materialTypeId || area.classificationId || area.typePathIds?.at(-1);
  const id = resolveCanonicalTypeId(raw) || (typeof raw === 'string' && raw.startsWith('ex.living-belt.') ? raw : null);
  if (!livingArea && !id?.startsWith('ex.')) return null;
  let ink;
  // LJ-R27-AREA-TYPE: authored belts keep their own ink even when an underlying type looks natural.
  if (livingArea || id?.startsWith('ex.living-belt.')) {
    ink = inkById.get(area.id) || (id === 'ex.living-belt.small-belt.enclave-belt' ? 'urban' : 'neutral');
  } else if (id === 'ex.center-work.port-industrial-zone.fishing-port-town') ink = 'historic';
  else if (id?.startsWith('ex.')) ink = familyInks[id.split('.')[1]];
  return tones[theme === 'night' ? 'night' : 'day'][ink || 'neutral'];
}

export const capitalAreaColor = (area,theme) => capitalGeographicColor(area,theme,true);

export function capitalPrefixColor(prefix,theme) {
  const palette=tones[theme === 'night' ? 'night' : 'day'];
  return prefix === '街' ? palette.market : prefix === '桥' ? palette.neutral : null;
}
