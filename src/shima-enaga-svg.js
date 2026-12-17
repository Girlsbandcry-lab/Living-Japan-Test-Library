// LJ-SHIMA-ENAGA-20261204: 1:1 rotoscoped Shima-enaga (雪见团子·岛长尾山雀) floating mascot & 5D ambient HUD.
// Dimensions: enabled (awake/sleeping) × edge (none/right/left/bottom/top) × season (none/spring/summer/autumn/winter)
//           × daypart (none/dawn/day/dusk/night) × weather (none/clear/cloudy/rain/snow/wind).

import {daylightFor,fixedDaylightPeriods,fixedSolarPhase} from './realm-daylight.js';

const SEASON_TEXT_PATTERNS = [
  ['spring', /(?:初春|早春|仲春|暮春|晚春|春季|春日|春天)/],
  ['summer', /(?:初夏|仲夏|盛夏|暮夏|梅雨|夏季|夏日|夏天)/],
  ['autumn', /(?:初秋|仲秋|深秋|暮秋|晚秋|金秋|秋季|秋日|秋天)/],
  ['winter', /(?:初冬|仲冬|严冬|寒冬|隆冬|暮冬|冬季|冬日|冬天)/],
];

// Proper names and dishes may contain a season glyph without dating the scene.
const seasonNames = /春日(?:部|町|通|大社|神社|车站|車站|站|駅|先生|女士|小姐|同学|同學|君|さん|野)|秋刀[鱼魚]|冬瓜|春[卷捲]|月[见見](?:乌冬|烏冬|荞麦|蕎麦|拉面|拉麵|汉堡|漢堡|丼)/gu;
const DAWN_WORDS_RE = /(?:黎明|拂晓|破晓|清晨|清早|一大早|一早|早朝|早晨|早上|朝方)/;
const DAY_WORDS_RE = /(?:上午|午前(?!\s*[\d０-９〇零一二三四五六七八九十])|白昼|白天|日间|正午|中午|午间|下午(?!茶)|午后)/;
const DUSK_WORDS_RE = /(?:傍晚|黄昏|夕暮|夕阳|日暮|暮色|逢魔时刻|薄暮)/;
const NIGHT_WORDS_RE = /(?:入夜|夜晚|夜间|晚上|夜里|深夜|半夜|午夜|夜半|凌晨|未明)/;

export function resolveSeasonFromState(timeState, entries = []) {
  const month = Number(timeState?.date?.month);
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  if (month === 12 || month === 1 || month === 2) return 'winter';
  for (const entry of entries) {
    const text = String(entry?.text || '').replace(seasonNames, ' ');
    if (!text) continue;
    for (const [season, pattern] of SEASON_TEXT_PATTERNS) {
      if (pattern.test(text)) return season;
    }
  }
  return 'none';
}

export function resolveDaypartFromState(timeState, focusPhase = null, daylight = null) {
  const light=daylightFor(timeState);
  if (light.profile === 'sunless') return 'night';
  if (light.profile === 'endless_day') return 'day';
  if (light.profile === 'unknown') return 'none';
  const minutes = Number(timeState?.clockEndpoint?.minutes);
  if (light.profile === 'fixed' && Number.isFinite(minutes)) {
    const phase=fixedSolarPhase(fixedDaylightPeriods(light),minutes);
    if (phase==='dawn') return 'dawn';
    if (phase==='pre_sunset' || phase==='twilight') return 'dusk';
    return ['morning','midday','afternoon'].includes(phase) ? 'day' : 'night';
  }
  const range = timeState?.timeRange;
  const raw = String(range?.endpointRaw ?? range?.raw ?? '');
  if (raw) {
    if (DUSK_WORDS_RE.test(raw)) return 'dusk';
    if (DAWN_WORDS_RE.test(raw)) return 'dawn';
    if (NIGHT_WORDS_RE.test(raw)) return 'night';
    if (DAY_WORDS_RE.test(raw)) return 'day';
  }
  if (Number.isFinite(minutes)) {
    if (focusPhase === 'pre_sunset' || focusPhase === 'twilight') return 'dusk';
    if (focusPhase === 'dawn') return 'dawn';
    if (focusPhase === 'midday' || focusPhase === 'afternoon') return 'day';
    if (focusPhase === 'morning') return minutes < 510 ? 'dawn' : 'day';
    if (focusPhase === 'early_night' || focusPhase === 'late_night') return 'night';
    if (focusPhase === 'predawn') return minutes >= 270 ? 'dawn' : 'night';
    if (minutes >= 270 && minutes < 510) return 'dawn';
    if (minutes >= 510 && minutes < 990) return 'day';
    if (minutes >= 990 && minutes < 1140) return 'dusk';
    return 'night';
  }
  if (daylight?.type === 'daylight') return 'day';
  if (daylight?.type === 'night') return 'night';
  return 'none';
}

export function resolveWeatherVisual(weatherType) {
  switch (weatherType) {
    case 'clear':
    case 'post_typhoon':
      return 'clear';
    case 'cloudy':
    case 'overcast':
    case 'fog':
    case 'dense_fog':
      return 'cloudy';
    case 'light_rain':
    case 'steady_rain':
    case 'heavy_rain':
    case 'rainstorm':
    case 'rain':
      return 'rain';
    case 'sleet':
    case 'light_snow':
    case 'heavy_snow':
    case 'snow_cover':
    case 'snow':
      return 'snow';
    case 'dust_storm':
    case 'strong_wind':
    case 'typhoon_approach':
    case 'typhoon':
      return 'wind';
    default:
      return 'none';
  }
}

import {builtinWeather,weatherCalendar} from './gregorian-preset.js';

export function resolveAmbientVisualState(engine, chat = [], settings = {}) {
  if (!engine?.collectChannelEntries || !engine?.resolveTimeStateDetailed) {
    return { season: 'none', daypart: 'none', weather: 'none' };
  }
  const entries = engine
    .collectChannelEntries(chat, 'TN', settings.historyDepth, 'preview', settings)
    .map(entry => ({ ...entry, text: engine.maskTrafficDurationForTimeChannel ? engine.maskTrafficDurationForTimeChannel(entry.text) : entry.text }));
  if (!entries.length) return { season: 'none', daypart: 'none', weather: 'none' };
  const timeline = entries[0]?.source === 'current_user' ? engine.plannedStoryTime?.(entries) : null;
  const resolved = timeline?.anchor || engine.resolveTimeStateDetailed(entries);
  const timeState = resolved?.state || null;
  const dayEntries = resolved?.dayEntries ?? (timeline ? entries.slice(1) : entries);
  const focusPhase = timeState ? engine.resolveLocationTimeFocusState?.(timeState)?.internal_phase : null;
  let daylight = null;
  if (!timeState?.timeRange && !timeState?.clockEndpoint && engine.parseDaylightState) {
    for (const entry of dayEntries) {
      daylight = engine.parseDaylightState(entry.text);
      if (daylight) break;
    }
  }
  return {
    season: resolveSeasonFromState(timeState, dayEntries),
    daypart: resolveDaypartFromState(timeState, focusPhase, daylight),
    weather: resolveWeatherVisual(builtinWeather(timeState?.weather?.type,weatherCalendar(timeState))?.id),
  };
}

  let uidCounter = 0;

  // Sky Medallion Palettes (with subtle weather mood tinting!)
  function skyPalette(daypart, weather, enabled, uiTheme) {
    if (!enabled) {
      // Exact Panel #3 Slate-Blue-Gray Medallion (#959da6 outer, #818a95 inner)!
      return uiTheme === 'night'
        ? { outer: '#323f50', c1: '#243142', c2: '#1d2736' }
        : { outer: '#97a0a9', c1: '#838c97', c2: '#7a838e' };
    }
    const overcast = weather === 'rain' || weather === 'cloudy';
    switch (daypart) {
      case 'dawn':
        return overcast
          ? { outer: '#d6dde8', c1: '#a8bfd6', c2: '#dfc8c6' }
          : { outer: '#f6dcd4', c1: '#bde0f9', c2: '#ffd3c4' };
      case 'day':
        return overcast
          ? { outer: '#c6d6e4', c1: '#8baac4', c2: '#bfd2e2' }
          : { outer: '#cde9fb', c1: '#8ad0fb', c2: '#dff3ff' };
      case 'dusk':
        return overcast
          ? { outer: '#c8b4bc', c1: '#6c5a78', c2: '#c78366' }
          : { outer: '#f6cfa6', c1: '#9b628b', c2: '#f3984e' };
      case 'night':
        return { outer: '#4a648f', c1: '#1e355c', c2: '#335384' };
      default:
        // Exact Panel #1 Warm Cream-Gold Medallion (#f6dfb4 outer, #f7dcab -> #f1ca89 inner)!
        return overcast
          ? { outer: '#dfd9cc', c1: '#d4d0c5', c2: '#c5bfb2' }
          : { outer: '#f6dfb4', c1: '#f8dfaf', c2: '#f0c785' };
    }
  }

  // Helper: Plump Big Round Sun + Short Stubby Rays ("日大线短，画得圆一些")
  // Always wrapped in outer <g transform="translate(cx,cy)"> so CSS @keyframes NEVER collide with SVG coordinates!
  function drawKinderSun(cx, cy, r, coreFill, rayStroke, opacity) {
    const op = opacity !== undefined ? opacity : 1;
    let rays = '';
    const r1 = r + 1.20;
    const r2 = r + 1.82; // Short, cute stubby rays (~0.9px long around a plump round sun!)
    for (let i = 0; i < 8; i++) {
      const ang = (i * 45) * Math.PI / 180;
      const x1 = (Math.cos(ang) * r1).toFixed(2);
      const y1 = (Math.sin(ang) * r1).toFixed(2);
      const x2 = (Math.cos(ang) * r2).toFixed(2);
      const y2 = (Math.sin(ang) * r2).toFixed(2);
      rays += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/>';
    }
    return (
      '<g transform="translate(' + cx + ',' + cy + ')" opacity="' + op + '">' +
        '<g class="wx-kinder-sun">' +
          '<circle cx="0" cy="0" r="' + (r + 1.8).toFixed(2) + '" fill="#fff4b8" opacity="0.46"/>' +
          '<g stroke="' + rayStroke + '" stroke-width="1.55" stroke-linecap="round">' + rays + '</g>' +
          '<circle cx="0" cy="0" r="' + r.toFixed(2) + '" fill="' + coreFill + '" stroke="' + rayStroke + '" stroke-width="1.05"/>' +
          '<circle cx="' + (-r * 0.30).toFixed(2) + '" cy="' + (-r * 0.30).toFixed(2) + '" r="' + (r * 0.28).toFixed(2) + '" fill="#fff9de" opacity="0.78"/>' +
        '</g>' +
      '</g>'
    );
  }

  // Helper: Plump, Chubby Rounded Crescent Moon ("月亮画得圆一些，不要太细")
  // Outer R=4.55, inner cutout shifted so belly is ~3.3px thick with soft rounded horn tips!
  function drawCrescentMoon(cx, cy, scale, fill, strokeColor, opacity, withStars) {
    const op = opacity !== undefined ? opacity : 1;
    const s = scale || 1;
    const st = strokeColor || '#d49a2a';
    let stars = '';
    if (withStars) {
      stars =
        '<path d="M-6.8 -1.8 L-6.1 -0.4 L-4.7 0.3 L-6.1 1.0 L-6.8 2.4 L-7.5 1.0 L-8.9 0.3 L-7.5 -0.4 Z" fill="#fff7c2"/>' +
        '<circle cx="4.8" cy="-4.8" r="1.05" fill="#fff7c2" opacity="0.92"/>';
    }
    // Chubby rounded crescent: outer arc R=4.55 from (-0.6, -4.5) around left/bottom to (4.1, 1.95),
    // inner arc R=3.55 bowing shallowly so the crescent body is fat, round, and cute!
    return (
      '<g transform="translate(' + cx + ',' + cy + ') scale(' + s + ')" opacity="' + op + '">' +
        stars +
        '<path d="M 0.2 -4.55 A 4.60 4.60 0 1 0 4.25 1.80 A 5.60 5.60 0 0 1 0.2 -4.55 Z" fill="' + fill + '" stroke="' + fill + '" stroke-width="1.15" stroke-linejoin="round" stroke-linecap="round"/>' +
        '<path d="M 0.2 -4.55 A 4.60 4.60 0 1 0 4.25 1.80 A 5.60 5.60 0 0 1 0.2 -4.55 Z" fill="none" stroke="' + st + '" stroke-width="0.75" stroke-linejoin="round" stroke-linecap="round"/>' +
      '</g>'
    );
  }

  // Helper: Unified 2-in-1 ⛅ (Sun+Cloud) or 🌙☁️ (Moon+Cloud) Badge!
  // Outer <g> holds position/scale; inner <g class="wx-cloud"> glides gently so it NEVER flies away to (0,0)!
  function drawCloudyCombo(cx, cy, scale, daypart) {
    const s = scale || 1;
    const isNight = daypart === 'night';
    const cloudFill = isNight ? '#e3eefc' : '#ffffff';
    const cloudStroke = isNight ? '#6883a6' : '#8eaac4';

    let backCelestial = '';
    if (isNight) {
      // Plump golden moon nestled on the upper-right shoulder of the cloud (☁️+🌙)
      backCelestial =
        '<circle cx="-5.8" cy="-4.5" r="0.95" fill="#fff7c2" opacity="0.92"/>' +
        '<g transform="translate(3.0, -2.6) scale(0.86)">' +
          '<path d="M 0.2 -4.55 A 4.60 4.60 0 1 0 4.25 1.80 A 5.60 5.60 0 0 1 0.2 -4.55 Z" fill="#ffd966" stroke="#ffd966" stroke-width="1.15" stroke-linejoin="round"/>' +
          '<path d="M 0.2 -4.55 A 4.60 4.60 0 1 0 4.25 1.80 A 5.60 5.60 0 0 1 0.2 -4.55 Z" fill="none" stroke="#cf9526" stroke-width="0.75" stroke-linejoin="round"/>' +
        '</g>';
    } else {
      // Plump 日大线短 sun nestled on the upper-right shoulder of the cloud (⛅)
      const core = daypart === 'dusk' ? '#ff7d38' : daypart === 'dawn' ? '#ff9d45' : '#ffc22e';
      const ray = daypart === 'dusk' ? '#d44d1c' : '#df8614';
      let rays = '';
      const r = 4.10, r1 = 5.20, r2 = 5.80;
      for (let i = 0; i < 8; i++) {
        const ang = (i * 45) * Math.PI / 180;
        rays += '<line x1="' + (Math.cos(ang) * r1).toFixed(2) + '" y1="' + (Math.sin(ang) * r1).toFixed(2) +
                '" x2="' + (Math.cos(ang) * r2).toFixed(2) + '" y2="' + (Math.sin(ang) * r2).toFixed(2) + '"/>';
      }
      backCelestial =
        '<g transform="translate(2.6, -2.2)">' +
          '<g stroke="' + ray + '" stroke-width="1.45" stroke-linecap="round">' + rays + '</g>' +
          '<circle cx="0" cy="0" r="' + r + '" fill="' + core + '" stroke="' + ray + '" stroke-width="0.95"/>' +
        '</g>';
    }

    return (
      '<g transform="translate(' + cx + ',' + cy + ') scale(' + s + ')">' +
        '<g class="wx-cloud">' +
          backCelestial +
          // Round, fluffy cloud overlapping the lower-left of the sun/moon!
          '<path d="M -6.8 3.6 C -8.8 3.6 -9.4 1.0 -7.3 0.1 C -6.8 -2.5 -3.6 -3.2 -1.9 -1.5 C -0.2 -3.7 3.6 -3.4 4.6 -0.9 C 7.0 -0.8 7.8 2.6 5.2 3.6 Z" fill="' + cloudFill + '" stroke="' + cloudStroke + '" stroke-width="1.0" stroke-linejoin="round"/>' +
          '<path d="M -5.8 2.6 L 4.4 2.6" stroke="' + (isNight ? '#c5d8f0' : '#dce9f5') + '" stroke-width="1.2" stroke-linecap="round"/>' +
        '</g>' +
      '</g>'
    );
  }

  // Helper: 6-spoke visible snowflake crystal (Outer <g> holds coordinates, inner <g> animates!)
  function drawSnowCrystal(cx, cy, r, cls) {
    const d = (r * 0.72).toFixed(2);
    return (
      '<g transform="translate(' + cx + ',' + cy + ')">' +
        '<g class="' + cls + '">' +
          '<circle cx="0" cy="0" r="' + (r + 0.65).toFixed(2) + '" fill="#7aaad4" opacity="0.32"/>' +
          '<g stroke="#ffffff" stroke-width="1.25" stroke-linecap="round">' +
            '<line x1="0" y1="-' + r + '" x2="0" y2="' + r + '"/>' +
            '<line x1="-' + r + '" y1="0" x2="' + r + '" y2="0"/>' +
            '<line x1="-' + d + '" y1="-' + d + '" x2="' + d + '" y2="' + d + '"/>' +
            '<line x1="-' + d + '" y1="' + d + '" x2="' + d + '" y2="-' + d + '"/>' +
          '</g>' +
          '<circle cx="0" cy="0" r="0.9" fill="#eef8ff" stroke="#5b90bf" stroke-width="0.45"/>' +
        '</g>' +
      '</g>'
    );
  }

  // Compute Celestial Anchor Coordinates for BOTH Normal Floating & 4-Edge Peeking!
  function getCelestialAnchors(daypart, isEdge, edgeDir) {
    if (!isEdge) {
      if (daypart === 'dawn') return { x: 12.6, y: 27.2, moonX: 47.5, moonY: 15.2 };
      if (daypart === 'dusk') return { x: 50.6, y: 28.2, moonX: 15.6, moonY: 16.2 };
      if (daypart === 'night') return { x: 47.4, y: 15.8, moonX: 47.4, moonY: 15.8 };
      return { x: 47.4, y: 15.8, moonX: 15.6, moonY: 16.2 };
    }
    if (edgeDir === 'right') {
      if (daypart === 'dawn') return { x: 32.5, y: 44.0, moonX: 33.2, moonY: 15.5 };
      if (daypart === 'dusk') return { x: 32.5, y: 43.2, moonX: 33.5, moonY: 15.2 };
      return { x: 32.2, y: 17.0, moonX: 32.5, moonY: 16.5 };
    }
    if (edgeDir === 'left') {
      if (daypart === 'dawn') return { x: 31.5, y: 44.0, moonX: 30.8, moonY: 15.5 };
      if (daypart === 'dusk') return { x: 31.5, y: 43.2, moonX: 30.5, moonY: 15.2 };
      return { x: 31.8, y: 17.0, moonX: 31.5, moonY: 16.5 };
    }
    if (edgeDir === 'bottom') {
      if (daypart === 'dawn') return { x: 14.0, y: 46.5, moonX: 48.5, moonY: 31.5 };
      if (daypart === 'dusk') return { x: 50.0, y: 46.5, moonX: 15.8, moonY: 31.0 };
      return { x: 47.2, y: 32.0, moonX: 47.2, moonY: 32.0 };
    }
    // top
    if (daypart === 'dawn') return { x: 14.5, y: 17.0, moonX: 48.5, moonY: 28.5 };
    if (daypart === 'dusk') return { x: 49.5, y: 17.0, moonX: 15.8, moonY: 28.5 };
    return { x: 47.2, y: 27.5, moonX: 47.2, moonY: 27.5 };
  }

  // LAYER A (Behind Bird): Plump Sun / Dusk Sun+Faint Moon / Chubby Night Moon+Stars / Unified ⛅ & 🌙☁️
  function renderSkyCelestialLayer(daypart, weather, enabled, isEdge, edgeDir) {
    if (!enabled) return '';
    const pos = getCelestialAnchors(daypart, isEdge, edgeDir);
    const sunR = isEdge ? 4.35 : 4.50;
    const isHeavyPrecip = weather === 'rain' || weather === 'snow';
    const dimOp = isHeavyPrecip ? 0.62 : 1.0;
    let out = '';

    // 1. CLOUDY: Unified ⛅ 2-in-1 or ☁️+🌙 2-in-1 right at the snug sky anchor!
    if (weather === 'cloudy') {
      if (daypart === 'dusk') {
        // Dusk cloudy: keep faint plump moon on the opposite side + sunset ⛅!
        out += drawCrescentMoon(pos.moonX, pos.moonY, isEdge ? 0.80 : 0.86, '#fff2cf', '#dec387', 0.58, false);
      }
      const comboX = daypart === 'night' ? pos.moonX - 1.0 : pos.x - 0.8;
      const comboY = daypart === 'night' ? pos.moonY + 1.2 : pos.y + 1.0;
      out += drawCloudyCombo(comboX, comboY, isEdge ? 0.90 : 0.94, daypart);
      return out;
    }

    // 2. NON-CLOUDY: Plump Sun / Dusk Sun+Faint Moon / Chubby Night Moon+Stars
    if (daypart === 'night') {
      const withStars = weather === 'clear' || weather === 'none' || weather === 'wind';
      out += drawCrescentMoon(pos.moonX, pos.moonY, isEdge ? 0.94 : 1.0, '#ffd966', '#cf9526', isHeavyPrecip ? 0.78 : 1.0, withStars);
      if (weather === 'clear' && !isEdge) {
        out += '<circle cx="14.5" cy="19.5" r="1.1" fill="#fff7c2" opacity="0.92"/>';
      }
    } else if (daypart === 'dusk') {
      out += drawCrescentMoon(pos.moonX, pos.moonY, isEdge ? 0.80 : 0.86, '#fff3d1', '#dec387', isHeavyPrecip ? 0.45 : 0.65, false);
      out += drawKinderSun(pos.x, pos.y, sunR, '#ff7d38', '#d44d1c', dimOp);
    } else if (daypart === 'dawn') {
      out += drawKinderSun(pos.x, pos.y, sunR, '#ffa044', '#de721f', dimOp);
    } else if (daypart === 'day' || weather === 'clear') {
      out += drawKinderSun(pos.x, pos.y, sunR, '#ffc22e', '#df8614', dimOp);
    }

    return out;
  }

  // LAYER B (Foreground Weather FX — Rain, Unoccluded Snow, Spiral Wind Gust)
  function renderForegroundWeatherFX(daypart, weather, enabled, isEdge, edgeDir) {
    if (!enabled || weather === 'none' || weather === 'clear' || weather === 'cloudy') return '';
    const isNight = daypart === 'night';

    if (weather === 'rain') {
      const rainStroke = isNight ? '#8ec5ff' : '#4389d6';
      if (isEdge) {
        const rx = edgeDir === 'right' ? 37 : edgeDir === 'left' ? 25 : 18;
        const ry = edgeDir === 'bottom' ? 35 : edgeDir === 'top' ? 24 : 18;
        return (
          '<g stroke="' + rainStroke + '" stroke-width="1.45" stroke-linecap="round">' +
            '<line class="wx-rain-1" x1="' + rx + '" y1="' + ry + '" x2="' + (rx - 2.5) + '" y2="' + (ry + 7.0) + '"/>' +
            '<line class="wx-rain-2" x1="' + (rx + 6.5) + '" y1="' + (ry + 9.5) + '" x2="' + (rx + 4.0) + '" y2="' + (ry + 16.5) + '"/>' +
            '<line class="wx-rain-3" x1="' + (rx - 4.0) + '" y1="' + (ry + 13.0) + '" x2="' + (rx - 6.5) + '" y2="' + (ry + 20.0) + '"/>' +
          '</g>'
        );
      }
      return (
        '<g stroke="' + rainStroke + '" stroke-width="1.42" stroke-linecap="round">' +
          '<line class="wx-rain-1" x1="14.5" y1="14.5" x2="12.0" y2="21.2"/>' +
          '<line class="wx-rain-2" x1="45.5" y1="11.5" x2="43.0" y2="18.2"/>' +
          '<line class="wx-rain-3" x1="51.8" y1="21.0" x2="49.3" y2="27.7"/>' +
          '<line class="wx-rain-2" x1="11.5" y1="26.0" x2="9.0" y2="32.7"/>' +
        '</g>'
      );
    }

    if (weather === 'snow') {
      if (isEdge) {
        if (edgeDir === 'right') {
          return (
            drawSnowCrystal(38.0, 26.5, 2.3, 'wx-snow-1') +
            drawSnowCrystal(28.5, 34.5, 2.1, 'wx-snow-2') +
            drawSnowCrystal(36.8, 46.5, 1.9, 'wx-snow-3') +
            '<g transform="translate(41.8, 10.8)"><circle class="wx-snow-2" cx="0" cy="0" r="1.55" fill="#ffffff" stroke="#6fa3d2" stroke-width="0.6"/></g>'
          );
        }
        if (edgeDir === 'left') {
          return (
            drawSnowCrystal(26.0, 26.5, 2.3, 'wx-snow-1') +
            drawSnowCrystal(35.5, 34.5, 2.1, 'wx-snow-2') +
            drawSnowCrystal(27.2, 46.5, 1.9, 'wx-snow-3') +
            '<g transform="translate(22.2, 10.8)"><circle class="wx-snow-2" cx="0" cy="0" r="1.55" fill="#ffffff" stroke="#6fa3d2" stroke-width="0.6"/></g>'
          );
        }
        if (edgeDir === 'bottom') {
          return (
            drawSnowCrystal(15.5, 36.5, 2.25, 'wx-snow-1') +
            drawSnowCrystal(32.0, 27.5, 2.35, 'wx-snow-2') +
            drawSnowCrystal(48.5, 37.5, 2.15, 'wx-snow-3') +
            '<g transform="translate(22.0, 29.5)"><circle class="wx-snow-1" cx="0" cy="0" r="1.55" fill="#ffffff" stroke="#6fa3d2" stroke-width="0.6"/></g>'
          );
        }
        return (
          drawSnowCrystal(15.5, 25.5, 2.25, 'wx-snow-1') +
          drawSnowCrystal(32.0, 34.5, 2.35, 'wx-snow-2') +
          drawSnowCrystal(48.5, 24.5, 2.15, 'wx-snow-3') +
          '<g transform="translate(22.5, 32.5)"><circle class="wx-snow-1" cx="0" cy="0" r="1.55" fill="#ffffff" stroke="#6fa3d2" stroke-width="0.6"/></g>'
        );
      }
      return (
        drawSnowCrystal(13.2, 19.0, 2.25, 'wx-snow-1') +
        drawSnowCrystal(48.2, 18.2, 2.35, 'wx-snow-2') +
        drawSnowCrystal(12.2, 34.0, 1.95, 'wx-snow-3') +
        drawSnowCrystal(51.2, 33.5, 1.95, 'wx-snow-1') +
        '<g transform="translate(39.5, 11.2)"><circle class="wx-snow-2" cx="0" cy="0" r="1.5" fill="#ffffff" stroke="#6fa3d2" stroke-width="0.55"/></g>'
      );
    }

    if (weather === 'wind') {
      const gustStroke = isNight ? '#b6d8ff' : '#5889b0';
      const gustSoft = isNight ? '#8ab8eb' : '#7ba6c7';
      const leafFill = daypart === 'autumn' ? '#ee6b36' : '#7eb85e';
      const buildGustWidget = (tx, ty, sc, flipX) => {
        const sx = flipX ? -sc : sc;
        return (
          '<g transform="translate(' + tx + ',' + ty + ') scale(' + sx + ',' + sc + ')">' +
            '<path class="wx-wind-1" d="M 11.5 -1.5 C 6.5 -1.5, 3.5 -1.8, 0.5 -3.6 C -2.2 -5.2, -5.0 -3.2, -3.6 -0.8 C -2.2 1.2, 1.0 0.2, -0.8 -2.2 C -2.5 -4.2, -6.8 -3.0, -11.5 -1.2" fill="none" stroke="' + gustStroke + '" stroke-width="1.55" stroke-linecap="round"/>' +
            '<path class="wx-wind-2" d="M 9.5 3.2 Q 1.5 1.2 -8.5 3.6" fill="none" stroke="' + gustSoft + '" stroke-width="1.3" stroke-linecap="round"/>' +
            '<path class="wx-wind-leaf" d="M -5.8 1.2 C -4.2 -0.8, -1.5 -0.8, -0.8 1.0 C -2.2 2.5, -4.6 2.4, -5.8 1.2 Z" fill="' + leafFill + '" stroke="#51392c" stroke-width="0.75"/>' +
          '</g>'
        );
      };

      if (isEdge) {
        if (edgeDir === 'right') return buildGustWidget(33.5, 27.5, 0.95, false);
        if (edgeDir === 'left') return buildGustWidget(30.5, 27.5, 0.95, true);
        if (edgeDir === 'bottom') return buildGustWidget(32.0, 29.5, 0.98, false);
        return buildGustWidget(32.0, 33.5, 0.98, false);
      }
      return buildGustWidget(46.8, 14.2, 0.78, false) +
             '<g transform="translate(12.5, 22.5) scale(0.82)">' +
               '<path class="wx-wind-2" d="M 5.2 -1.0 Q -0.5 -2.6 -6.2 0.2" fill="none" stroke="' + gustSoft + '" stroke-width="1.45" stroke-linecap="round"/>' +
               '<path class="wx-wind-leaf" d="M -3.8 2.4 C -2.2 0.5, 0.4 0.5, 1.0 2.2 C -0.3 3.6, -2.6 3.5, -3.8 2.4 Z" fill="' + leafFill + '" stroke="#51392c" stroke-width="0.75"/>' +
             '</g>';
    }

    return '';
  }

  // Seasonal Head Ornaments — Custom-fitted to BOTH Panel #1 (-20° Awake Head) & Panel #3 (Sleeping Loaf Head)!
  function renderRotoscopedCrown(season, enabled, weather, isRightPeekSleep) {
    const outline = '#51392c';
    const rainDrop = weather === 'rain' && enabled
      ? '<path d="M16.2 17.8 C15.2 19.5 15.6 21.1 16.8 21.1 C18.0 21.1 18.4 19.5 17.4 17.8 Z" fill="#6ec0ff" stroke="#356fa8" stroke-width="0.7"/>'
      : '';

    if (season === 'none') return rainDrop;

    if (season === 'summer') {
      if (enabled) {
        return (
          '<g class="shima-crown-anim">' +
            '<path d="M17.5 15.5 C 20.2 9.6, 24.6 7.8, 29.4 9.8 C 30.2 15.0, 25.0 18.4, 17.5 15.5 Z" fill="#89b868" stroke="' + outline + '" stroke-width="1.45" stroke-linejoin="round"/>' +
            '<path d="M17.8 15.5 C 22.8 13.8, 26.8 12.0, 29.3 9.9 C 30.0 14.8, 25.0 18.1, 17.8 15.5 Z" fill="#6d9f4f"/>' +
            '<path d="M18.0 15.4 Q 24.2 13.2 29.3 9.8" fill="none" stroke="#5a8540" stroke-width="1.05" stroke-linecap="round"/>' +
            '<path d="M29.2 9.9 Q 30.2 8.0 30.4 6.5" fill="none" stroke="#5d8344" stroke-width="1.55" stroke-linecap="round"/>' +
            rainDrop +
          '</g>'
        );
      } else {
        const sleepShift = isRightPeekSleep ? 'translate(59, 0) scale(-1, 1)' : '';
        return (
          '<g transform="' + sleepShift + '">' +
            '<path d="M42.4 16.6 C 39.8 10.8, 35.6 9.0, 31.0 10.8 C 30.2 15.8, 35.2 19.2, 42.4 16.6 Z" fill="#8fb86e" stroke="' + outline + '" stroke-width="1.45" stroke-linejoin="round"/>' +
            '<path d="M42.1 16.5 C 37.2 14.8, 33.4 13.0, 31.1 10.9 C 30.4 15.6, 35.2 18.9, 42.1 16.5 Z" fill="#739f54"/>' +
            '<path d="M41.8 16.4 Q 35.8 14.2 31.1 10.9" fill="none" stroke="#5e8743" stroke-width="1.05" stroke-linecap="round"/>' +
            '<path d="M31.2 10.9 Q 30.2 9.2 29.8 7.8" fill="none" stroke="#628748" stroke-width="1.55" stroke-linecap="round"/>' +
          '</g>'
        );
      }
    }

    if (season === 'spring') {
      const pos = enabled
        ? 'translate(23.8, 12.8) rotate(-18)'
        : (isRightPeekSleep ? 'translate(23.5, 14.5) rotate(-16)' : 'translate(36.2, 13.8) rotate(16)');
      return (
        '<g class="shima-crown-anim">' +
          '<g transform="' + pos + '">' +
            '<path d="M3.8,1.0 C7.6,-1.0 9.6,2.0 6.2,4.0 C3.8,4.6 2.6,2.8 3.8,1.0 Z" fill="#85b865" stroke="' + outline + '" stroke-width="1.1"/>' +
            '<g fill="#ffc1cc" stroke="' + outline + '" stroke-width="1.15" stroke-linejoin="round">' +
              '<path d="M0,0 C-2.5,-2.7 -3.2,-6.8 -0.9,-7.9 L0,-6.4 L0.9,-7.9 C3.2,-6.8 2.5,-2.7 0,0 Z"/>' +
              '<path d="M0,0 C-2.5,-2.7 -3.2,-6.8 -0.9,-7.9 L0,-6.4 L0.9,-7.9 C3.2,-6.8 2.5,-2.7 0,0 Z" transform="rotate(72)"/>' +
              '<path d="M0,0 C-2.5,-2.7 -3.2,-6.8 -0.9,-7.9 L0,-6.4 L0.9,-7.9 C3.2,-6.8 2.5,-2.7 0,0 Z" transform="rotate(144)"/>' +
              '<path d="M0,0 C-2.5,-2.7 -3.2,-6.8 -0.9,-7.9 L0,-6.4 L0.9,-7.9 C3.2,-6.8 2.5,-2.7 0,0 Z" transform="rotate(216)"/>' +
              '<path d="M0,0 C-2.5,-2.7 -3.2,-6.8 -0.9,-7.9 L0,-6.4 L0.9,-7.9 C3.2,-6.8 2.5,-2.7 0,0 Z" transform="rotate(288)"/>' +
            '</g>' +
            '<circle cx="0" cy="0" r="2.1" fill="#ff899e"/>' +
            '<circle cx="-0.7" cy="-1.0" r="0.52" fill="#fff9fa"/>' +
            '<circle cx="0.9" cy="-0.9" r="0.52" fill="#fff9fa"/>' +
            '<circle cx="1.1" cy="0.7" r="0.52" fill="#fff9fa"/>' +
            '<circle cx="-0.5" cy="1.1" r="0.52" fill="#fff9fa"/>' +
          '</g>' +
          rainDrop +
        '</g>'
      );
    }

    if (season === 'autumn') {
      const pos = enabled
        ? 'translate(24.0, 12.8) rotate(-18)'
        : (isRightPeekSleep ? 'translate(23.5, 14.8) rotate(-16)' : 'translate(36.2, 14.2) rotate(16)');
      return (
        '<g class="shima-crown-anim">' +
          '<g transform="' + pos + '">' +
            '<path d="M1.1,2.0 Q 2.4,4.2 3.2,5.1" fill="none" stroke="' + outline + '" stroke-width="1.3" stroke-linecap="round"/>' +
            '<path d="M0,1.6 C-2.0,2.0 -5.4,2.0 -6.2,1.0 C-4.8,-0.2 -3.9,-1.1 -3.9,-1.5 C-6.0,-2.2 -8.0,-3.5 -8.2,-4.5 C-6.0,-4.9 -3.9,-4.5 -3.1,-4.3 C-3.9,-6.4 -4.3,-8.6 -3.5,-9.2 C-1.8,-7.9 -0.5,-6.2 0,-5.6 C0.5,-6.2 1.8,-7.9 3.5,-9.2 C4.3,-8.6 3.9,-6.4 3.1,-4.3 C3.9,-4.5 6.0,-4.9 8.2,-4.5 C8.0,-3.5 6.0,-2.2 3.9,-1.5 C3.9,-1.1 4.8,-0.2 6.2,1.0 C5.4,2.0 2.0,2.0 0,1.6 Z" fill="#ee6230" stroke="' + outline + '" stroke-width="1.2" stroke-linejoin="round"/>' +
            '<path d="M0,1.6 C2.0,2.0 5.4,2.0 6.2,1.0 C4.8,-0.2 3.9,-1.1 3.9,-1.5 C6.0,-2.2 8.0,-3.5 8.2,-4.5 C6.0,-4.9 3.9,-4.5 3.1,-4.3 C3.9,-6.4 4.3,-8.6 3.5,-9.2 L0,-5.6 Z" fill="#d9461f"/>' +
            '<path d="M0,1.4 L0,-5.0 M0,-1.3 L-4.0,-3.1 M0,-1.3 L4.0,-3.1" fill="none" stroke="#ffbe6b" stroke-width="0.9" stroke-linecap="round"/>' +
          '</g>' +
          rainDrop +
        '</g>'
      );
    }

    if (season === 'winter') {
      if (enabled) {
        // CUSTOM-SCULPTED FOR PANEL #1'S EXACT -20° HEAD CONTOUR!
        // Hugs left temple (15.4, 23.0) -> crown (20.8, 13.8) -> (29.8, 10.9) -> right temple (40.4, 15.6) seamlessly with ZERO bald gap,
        // and drapes a soft fluffy snow brim cleanly ABOVE both eyes (22.7,26.9 & 36.0,21.9) + cute yukimi snowball on top!
        return (
          '<g class="shima-crown-anim">' +
            // Fluffy fresh snow blanket custom-molded to -20° head dome
            '<path d="M 15.3 23.0 C 16.4 17.8, 19.6 13.6, 24.8 11.6 C 30.2 9.8, 36.4 11.4, 40.5 15.6 C 41.2 16.4, 40.4 17.6, 38.8 17.4 C 36.5 17.1, 34.4 18.6, 31.8 18.6 C 29.0 18.6, 26.8 20.6, 23.8 20.6 C 20.8 20.6, 18.2 23.8, 15.9 23.6 C 15.3 23.5, 15.1 23.3, 15.3 23.0 Z" fill="#ffffff" stroke="' + outline + '" stroke-width="1.5" stroke-linejoin="round"/>' +
            // Soft ice-blue snow shadow along scalloped lower brim
            '<path d="M 16.8 22.3 C 19.2 22.0, 21.2 19.6, 24.0 19.7 C 26.8 19.8, 29.0 17.7, 31.8 17.7 C 34.4 17.7, 36.6 16.4, 39.2 16.6" fill="none" stroke="#cbe3f6" stroke-width="1.55" stroke-linecap="round"/>' +
            // Plump little Yukimi Snowball perched naturally on the -20° crown!
            '<circle cx="25.2" cy="9.5" r="3.75" fill="#ffffff" stroke="' + outline + '" stroke-width="1.45"/>' +
            '<path d="M 23.1 10.7 A 2.6 2.6 0 0 0 27.4 10.5" fill="none" stroke="#cbe3f6" stroke-width="1.25" stroke-linecap="round"/>' +
            rainDrop +
          '</g>'
        );
      } else {
        // CUSTOM-SCULPTED FOR PANEL #3'S SLEEPING LOAF HEAD CONTOUR!
        // Hugs (18.2, 21.6) -> (25.0, 13.5) -> (32.0, 11.9) -> (39.5, 13.8) -> (45.8, 20.6), cleanly above closed eyes (y=26.3..28.1)!
        const ballX = isRightPeekSleep ? 26.5 : 33.5;
        return (
          '<g>' +
            '<path d="M 18.2 21.4 C 20.6 15.6, 25.8 11.9, 32.2 11.9 C 38.6 11.9, 43.6 15.4, 46.0 20.8 C 46.3 21.6, 45.3 22.3, 43.6 21.8 C 40.8 21.0, 38.2 22.4, 35.0 21.8 C 31.8 21.2, 28.8 22.5, 25.4 21.8 C 22.4 21.2, 19.8 22.6, 18.4 21.9 Z" fill="#ffffff" stroke="' + outline + '" stroke-width="1.5" stroke-linejoin="round"/>' +
            '<path d="M 19.8 21.0 C 22.4 20.4, 25.4 21.4, 28.8 20.9 C 32.2 20.4, 35.4 21.3, 38.8 20.8 C 41.2 20.4, 43.0 20.6, 44.5 21.0" fill="none" stroke="#cbe3f6" stroke-width="1.55" stroke-linecap="round"/>' +
            '<circle cx="' + ballX + '" cy="9.6" r="3.75" fill="#ffffff" stroke="' + outline + '" stroke-width="1.45"/>' +
            '<path d="M ' + (ballX - 2.1) + ' 10.9 A 2.6 2.6 0 0 0 ' + (ballX + 2.1) + ' 10.9" fill="none" stroke="#cbe3f6" stroke-width="1.25" stroke-linecap="round"/>' +
          '</g>'
        );
      }
    }
    return '';
  }

  // =========================================================================
  // EXACT 0..64 ROTOSCOPED PANEL #1 BIRD (Awake, -20° lively tilt, smooth diagonal feather bands, lineless wing-to-belly join!)
  // =========================================================================
  function renderRotoscopedAwakeBird(idPrefix, season, weather, hideStandingFeet) {
    const outline = '#51392c';
    const bodyClipId = idPrefix + '-awake-body';
    const bodyPath =
      'M 30.0 12.0 ' +
      'C 36.8 11.8, 42.6 16.2, 45.6 23.4 ' +
      'C 50.4 26.8, 53.4 32.8, 52.8 39.2 ' +
      'C 52.2 45.2, 47.6 50.4, 41.6 52.4 ' +
      'C 35.2 54.5, 26.8 54.4, 20.6 51.4 ' +
      'C 14.4 48.2, 11.8 41.8, 13.0 36.2 ' +
      'C 13.4 34.4, 14.0 33.2, 14.8 32.4 ' +
      'C 13.8 26.8, 15.6 19.2, 21.2 14.6 ' +
      'C 24.0 12.6, 27.0 12.0, 30.0 12.0 Z';

    const feetSvg = hideStandingFeet ? '' :
      '<g fill="#4d3427" stroke="' + outline + '" stroke-width="0.9" stroke-linejoin="round">' +
        '<path d="M25.8 52.8 L26.2 56.3 L27.3 56.1 L27.3 53.0 Z"/>' +
        '<path d="M27.6 53.0 L28.3 56.4 L29.4 56.0 L29.0 53.0 Z"/>' +
        '<path d="M29.3 52.9 L30.5 55.8 L31.4 55.2 L30.5 52.7 Z"/>' +
        '<path d="M38.0 51.8 L39.0 55.1 L40.0 54.6 L39.4 51.4 Z"/>' +
        '<path d="M39.7 51.2 L41.1 54.4 L42.0 53.8 L41.0 50.7 Z"/>' +
        '<path d="M41.2 50.5 L42.9 53.2 L43.7 52.5 L42.3 49.9 Z"/>' +
      '</g>';

    return (
      '<g class="shima-awake-wrap">' +
        '<defs><clipPath id="' + bodyClipId + '"><path d="' + bodyPath + '"/></clipPath></defs>' +
        feetSvg +
        '<path d="' + bodyPath + '" fill="#ffffff"/>' +

        '<g clip-path="url(#' + bodyClipId + ')">' +
          '<path d="M15.0 36.0 C 17.8 42.0, 21.8 45.2, 25.4 46.5 L 26.2 44.6 C 28.8 46.5, 31.8 47.2, 34.8 47.0 L 35.4 44.9 C 38.4 46.2, 41.4 45.2, 43.5 43.2 L 44.8 44.6 C 47.6 41.8, 49.2 37.5, 49.0 31.8 L 55 32 L 55 56 L 11 56 Z" fill="#f5efe4"/>' +
          '<path d="M16.5 44.2 C 20.8 49.8, 27.0 51.6, 34.0 51.2 C 41.0 50.8, 46.4 47.5, 49.2 41.2 L 55 42 L 55 56 L 11 56 Z" fill="#eae0d2"/>' +

          '<path d="M14.8 32.2 C 15.6 38.2, 16.8 44.5, 19.2 50.4 L 11.0 50.4 L 11.0 32.2 Z" fill="#dfd5c8"/>' +
          '<path d="M15.8 37.8 C 16.5 42.2, 17.6 46.5, 19.2 50.4 L 11.0 50.4 L 11.0 40.2 C 13.0 39.6, 14.6 38.8, 15.8 37.8 Z" fill="#8b7768"/>' +
          '<path d="M16.8 42.2 C 17.5 45.2, 18.3 48.0, 19.2 50.4 L 11.0 50.4 L 11.0 44.8 C 13.4 44.2, 15.2 43.2, 16.8 42.2 Z" fill="#594437"/>' +

          '<path d="M45.5 23.2 C 49.4 30.8, 49.8 39.8, 47.2 48.8 L 54.5 48.8 L 54.5 23.2 Z" fill="#dfd5c8"/>' +
          '<path d="M48.2 29.5 C 49.6 35.8, 49.4 42.4, 47.2 48.8 L 54.5 48.8 L 54.5 27.6 C 52.2 28.6, 50.0 29.2, 48.2 29.5 Z" fill="#8b7768"/>' +
          '<path d="M49.0 35.2 C 49.5 39.8, 48.9 44.4, 47.2 48.8 L 54.5 48.8 L 54.5 33.4 C 52.6 34.4, 50.8 35.0, 49.0 35.2 Z" fill="#594437"/>' +
        '</g>' +

        '<path d="' + bodyPath + '" fill="none" stroke="' + outline + '" stroke-width="1.85" stroke-linejoin="round"/>' +
        '<path d="M14.8 32.2 Q 15.3 34.5 15.9 35.8" fill="none" stroke="' + outline + '" stroke-width="1.55" stroke-linecap="round"/>' +
        '<path d="M45.5 23.2 Q 46.8 25.4 47.5 26.8" fill="none" stroke="' + outline + '" stroke-width="1.55" stroke-linecap="round"/>' +

        '<ellipse cx="20.4" cy="30.8" rx="3.2" ry="1.85" transform="rotate(-20 20.4 30.8)" fill="#f8b8be" opacity="0.86"/>' +
        '<ellipse cx="40.3" cy="23.6" rx="3.2" ry="1.85" transform="rotate(-20 40.3 23.6)" fill="#f8b8be" opacity="0.86"/>' +

        '<g class="shima-eyes-open">' +
          '<circle cx="22.7" cy="26.9" r="2.42" fill="#43281c"/>' +
          '<circle cx="21.95" cy="26.85" r="0.92" fill="#ffffff"/>' +
          '<circle cx="36.0" cy="21.9" r="2.42" fill="#43281c"/>' +
          '<circle cx="35.25" cy="21.85" r="0.92" fill="#ffffff"/>' +
        '</g>' +

        '<path d="M27.8 27.0 L31.5 29.5 L33.5 25.4 Z" fill="#e2d5c6"/>' +
        '<path d="M27.3 26.7 L29.7 23.5 L33.4 24.8 L30.5 26.5 Z" fill="#ee892f" stroke="#bd5d18" stroke-width="0.45" stroke-linejoin="round"/>' +
        '<path d="M27.5 26.8 L30.5 26.4 L33.3 24.9 L31.2 28.7 Z" fill="#d8691d" stroke="#bd5d18" stroke-width="0.45" stroke-linejoin="round"/>' +

        '<path d="M18.0 35.6 C 25.5 36.8, 37.5 33.4, 44.2 27.2 C 39.8 34.8, 27.2 39.2, 18.0 35.6 Z" fill="#da4e29"/>' +
        '<g transform="translate(33.2, 37.8) rotate(-19)">' +
          '<circle cx="0" cy="0" r="3.95" fill="#dc6023" stroke="' + outline + '" stroke-width="1.4"/>' +
          '<path d="M-3.75 -0.3 A 3.75 3.75 0 0 1 3.75 -0.3 Z" fill="#ef8633"/>' +
          '<path d="M-3.8 -0.2 Q 0 0.85 3.8 -0.2" fill="none" stroke="#f8be62" stroke-width="1.3"/>' +
          '<circle cx="0" cy="1.7" r="0.95" fill="' + outline + '"/>' +
          '<path d="M0 2.2 V3.75" stroke="' + outline + '" stroke-width="1.15" stroke-linecap="round"/>' +
        '</g>' +

        renderRotoscopedCrown(season, true, weather, false) +
      '</g>'
    );
  }

  // =========================================================================
  // EXACT 0..64 ROTOSCOPED PANEL #3 BIRD (Sleeping Loaf)
  // =========================================================================
  function renderRotoscopedSleepingBird(idPrefix, season, zzzMode, isWallPeek) {
    const outline = '#51392c';
    const bodyClipId = idPrefix + '-loaf-body';
    const loafPath =
      'M 32.0 13.0 ' +
      'C 39.5 13.2, 46.6 18.5, 49.0 26.8 ' +
      'C 52.6 31.8, 53.6 39.2, 50.8 45.4 ' +
      'C 48.2 50.4, 41.8 52.4, 32.8 52.5 ' +
      'C 23.2 52.5, 16.2 49.6, 12.6 44.2 ' +
      'C 9.8 39.6, 11.2 31.8, 16.8 25.6 ' +
      'C 19.8 17.8, 25.4 12.8, 32.0 13.0 Z';

    let zzz = '';
    if (zzzMode === 'float') {
      zzz =
        '<g fill="#eef3f8" stroke="#536170" stroke-width="0.4" font-family="Inter, sans-serif" font-weight="800">' +
          '<text class="shima-zzz-a" x="45.5" y="19.5" font-size="7.2">z</text>' +
          '<text class="shima-zzz-b" x="49.5" y="14.0" font-size="9.0">Z</text>' +
        '</g>';
    }

    return (
      '<g class="shima-loaf-wrap">' +
        '<defs><clipPath id="' + bodyClipId + '"><path d="' + loafPath + '"/></clipPath></defs>' +
        '<path d="' + loafPath + '" fill="#ffffff"/>' +

        '<g clip-path="url(#' + bodyClipId + ')">' +
          '<path d="M14.2 37.5 C 17.2 43.2, 21.8 46.2, 25.6 47.4 L 26.6 45.5 C 29.4 47.4, 32.4 48.0, 35.4 47.8 L 36.2 45.8 C 39.2 47.0, 42.4 46.2, 44.6 44.4 L 45.8 45.8 C 48.2 43.4, 49.6 39.5, 49.8 35.0 L 55 35 L 55 55 L 9 55 Z" fill="#f4eee3"/>' +
          '<path d="M15.8 44.8 C 20.2 49.8, 26.5 51.2, 33.2 51.2 C 40.0 51.2, 45.8 49.2, 49.2 44.2 L 55 44 L 55 55 L 9 55 Z" fill="#e6ddd0"/>' +

          '<path d="M16.8 25.6 C 14.8 32.8, 14.6 40.0, 16.5 47.2 L 9.5 47.2 L 9.5 25.6 Z" fill="#dfd5c8"/>' +
          '<path d="M15.4 31.8 C 14.8 36.8, 15.2 42.0, 16.5 47.2 L 9.5 47.2 L 9.5 34.4 C 11.8 33.8, 13.8 32.8, 15.4 31.8 Z" fill="#8b7768"/>' +
          '<path d="M15.2 36.2 C 15.2 40.0, 15.6 43.8, 16.5 47.2 L 9.5 47.2 L 9.5 38.6 C 11.8 38.0, 13.6 37.2, 15.2 36.2 Z" fill="#594437"/>' +

          '<path d="M49.0 26.8 C 50.6 33.8, 50.4 40.8, 47.8 47.8 L 54.5 47.8 L 54.5 26.8 Z" fill="#dfd5c8"/>' +
          '<path d="M50.0 34.8 C 50.3 39.2, 49.6 43.6, 47.8 47.8 L 54.5 47.8 L 54.5 36.4 C 52.8 36.0, 51.2 35.4, 50.0 34.8 Z" fill="#8b7768"/>' +
          '<path d="M50.0 39.4 C 49.8 42.4, 49.0 45.2, 47.8 47.8 L 54.5 47.8 L 54.5 40.8 C 52.8 40.4, 51.2 40.0, 50.0 39.4 Z" fill="#594437"/>' +
        '</g>' +

        '<path d="' + loafPath + '" fill="none" stroke="' + outline + '" stroke-width="1.85" stroke-linejoin="round"/>' +
        '<path d="M16.8 25.6 Q 16.0 27.8 15.6 29.2" fill="none" stroke="' + outline + '" stroke-width="1.55" stroke-linecap="round"/>' +
        '<path d="M49.0 26.8 Q 49.5 29.0 49.7 30.4" fill="none" stroke="' + outline + '" stroke-width="1.55" stroke-linecap="round"/>' +

        '<ellipse cx="23.8" cy="29.4" rx="3.1" ry="1.75" transform="rotate(6 23.8 29.4)" fill="#f8b8be" opacity="0.82"/>' +
        '<ellipse cx="44.2" cy="31.6" rx="3.1" ry="1.75" transform="rotate(6 44.2 31.6)" fill="#f8b8be" opacity="0.82"/>' +
        '<g fill="none" stroke="' + outline + '" stroke-width="2.15" stroke-linecap="round">' +
          '<path d="M25.4 26.3 Q 27.6 28.9 30.3 27.3"/>' +
          '<path d="M39.0 27.7 Q 41.5 30.1 44.1 28.1"/>' +
        '</g>' +

        '<path d="M32.1 29.8 L34.9 27.6 L37.6 29.9 L34.8 30.6 Z" fill="#ee892f" stroke="#bd5d18" stroke-width="0.45" stroke-linejoin="round"/>' +
        '<path d="M32.3 29.9 L34.8 30.5 L37.4 30.0 L34.7 32.4 Z" fill="#d8691d" stroke="#bd5d18" stroke-width="0.45" stroke-linejoin="round"/>' +

        '<path d="M20.4 32.4 C 26.8 37.2, 39.2 38.2, 45.8 34.8 C 40.4 40.2, 26.5 39.2, 20.4 32.4 Z" fill="#da4e29"/>' +
        '<g transform="translate(34.0, 40.4) rotate(4)">' +
          '<circle cx="0" cy="0" r="3.95" fill="#dc6023" stroke="' + outline + '" stroke-width="1.4"/>' +
          '<path d="M-3.75 -0.3 A 3.75 3.75 0 0 1 3.75 -0.3 Z" fill="#ef8633"/>' +
          '<path d="M-3.8 -0.2 Q 0 0.85 3.8 -0.2" fill="none" stroke="#f8be62" stroke-width="1.3"/>' +
          '<circle cx="0" cy="1.7" r="0.95" fill="' + outline + '"/>' +
          '<path d="M0 2.2 V3.75" stroke="' + outline + '" stroke-width="1.15" stroke-linecap="round"/>' +
        '</g>' +

        renderRotoscopedCrown(season, false, 'none', isWallPeek) +
        zzz +
      '</g>'
    );
  }

  // Gripping Claws on the Screen Edge — Positioned at Collar/Chest (y=34.2) & Lower Belly (y=47.8) so Beak (y=26..30) is 100% UNOBSTRUCTED!
  function renderEdgeClaws(edge, enabled) {
    const outline = '#4b3327';
    const fill = '#593e30';
    if (edge === 'right') {
      const yTop = enabled ? 34.4 : 36.2;
      const yBot = enabled ? 47.8 : 48.2;
      return (
        '<g fill="' + fill + '" stroke="' + outline + '" stroke-width="1.0" stroke-linejoin="round">' +
          '<path d="M64 ' + yTop + ' C60.8 ' + (yTop - 0.8) + ', 59.5 ' + yTop + ', 60.0 ' + (yTop + 1.1) + ' C60.9 ' + (yTop + 1.4) + ', 62.3 ' + (yTop + 1.2) + ', 64 ' + (yTop + 1.2) + ' Z"/>' +
          '<path d="M64 ' + (yTop + 1.4) + ' C60.4 ' + (yTop + 1.2) + ', 59.3 ' + (yTop + 2.3) + ', 60.0 ' + (yTop + 3.3) + ' C61.0 ' + (yTop + 3.5) + ', 62.5 ' + (yTop + 3.1) + ', 64 ' + (yTop + 2.8) + ' Z"/>' +
          '<path d="M64 ' + (yTop + 2.9) + ' C61.1 ' + (yTop + 3.1) + ', 60.2 ' + (yTop + 4.1) + ', 61.0 ' + (yTop + 4.9) + ' C62.0 ' + (yTop + 4.9) + ', 63.0 ' + (yTop + 4.4) + ', 64 ' + (yTop + 3.9) + ' Z"/>' +
          '<path d="M64 ' + yBot + ' C60.8 ' + (yBot - 0.8) + ', 59.6 ' + yBot + ', 60.2 ' + (yBot + 1.1) + ' C61.1 ' + (yBot + 1.4) + ', 62.5 ' + (yBot + 1.2) + ', 64 ' + (yBot + 1.2) + ' Z"/>' +
          '<path d="M64 ' + (yBot + 1.4) + ' C60.5 ' + (yBot + 1.2) + ', 59.4 ' + (yBot + 2.3) + ', 60.2 ' + (yBot + 3.2) + ' C61.2 ' + (yBot + 3.4) + ', 62.7 ' + (yBot + 3.0) + ', 64 ' + (yBot + 2.6) + ' Z"/>' +
        '</g>'
      );
    }
    if (edge === 'left') {
      return '<g transform="translate(64, 0) scale(-1, 1)">' + renderEdgeClaws('right', enabled) + '</g>';
    }
    if (edge === 'bottom') {
      return (
        '<g fill="' + fill + '" stroke="' + outline + '" stroke-width="1.0" stroke-linejoin="round">' +
          '<path d="M18.8 64 C18.0 60.8, 18.9 59.6, 20.0 60.0 C20.3 61.0, 20.2 62.5, 20.2 64 Z"/>' +
          '<path d="M20.4 64 C20.2 60.4, 21.2 59.4, 22.2 60.0 C22.4 61.0, 22.1 62.6, 21.8 64 Z"/>' +
          '<path d="M45.2 64 C46.0 60.8, 45.1 59.6, 44.0 60.0 C43.7 61.0, 43.8 62.5, 43.8 64 Z"/>' +
          '<path d="M43.6 64 C43.8 60.4, 42.8 59.4, 41.8 60.0 C41.6 61.0, 41.9 62.6, 42.2 64 Z"/>' +
        '</g>'
      );
    }
    if (edge === 'top') {
      return (
        '<g fill="' + fill + '" stroke="' + outline + '" stroke-width="1.0" stroke-linejoin="round">' +
          '<path d="M16.2 0 C15.4 3.2, 16.3 4.4, 17.4 4.0 C17.7 3.0, 17.6 1.5, 17.6 0 Z"/>' +
          '<path d="M17.8 0 C17.6 3.6, 18.6 4.6, 19.6 4.0 C19.8 3.0, 19.5 1.4, 19.2 0 Z"/>' +
          '<path d="M47.8 0 C48.6 3.2, 47.7 4.4, 46.6 4.0 C46.3 3.0, 46.4 1.5, 46.4 0 Z"/>' +
          '<path d="M46.2 0 C46.4 3.6, 45.4 4.6, 44.4 4.0 C44.2 3.0, 44.5 1.4, 44.8 0 Z"/>' +
        '</g>'
      );
    }
    return '';
  }

  function buildShimaSvg(opts) {
    const enabled = opts.enabled !== false;
    const showBadge = opts.showBadge !== false;
    const edge = opts.edge || 'none';
    const season = opts.season || 'none';
    const daypart = opts.daypart || 'none';
    const weather = opts.weather || 'none';
    const uiTheme = opts.uiTheme || 'day';
    const topPose = opts.topPose || 'hang';
    const id = 'ljg' + (++uidCounter);
    const sky = skyPalette(daypart, weather, enabled, uiTheme);

    // 1. FULL FLOATING OR PERCHED-ON-PAPER-RIM STATE
    if (edge === 'none') {
      if (opts.perched) {
        const perchKind = opts.perched === 'top' || opts.perched === 'bottom' ? opts.perched : 'side';
        const skyDefs =
          '<defs><radialGradient id="' + id + '-skyhalo" cx="50%" cy="46%" r="48%">' +
            '<stop offset="0%" stop-color="' + sky.c1 + '" stop-opacity="0.92"/>' +
            '<stop offset="58%" stop-color="' + sky.c2 + '" stop-opacity="0.62"/>' +
            '<stop offset="86%" stop-color="' + sky.c2 + '" stop-opacity="0.18"/>' +
            '<stop offset="100%" stop-color="' + sky.c2 + '" stop-opacity="0"/>' +
          '</radialGradient></defs>' +
          '<circle cx="32" cy="30" r="30" fill="url(#' + id + '-skyhalo)"/>';

        if (perchKind === 'top') {
          // Top-docked hanging scroll: upside-down trapeze snowball gripping the bottom horizontal roller with top claws!
          const topClaws =
            '<g fill="#5c3e2e" stroke="#382318" stroke-width="0.95" stroke-linejoin="round">' +
              '<path d="M21.2 10.6 C20.6 7.6, 21.1 4.4, 22.3 4.2 C23.2 4.5, 23.4 7.4, 23.0 10.4 Z"/>' +
              '<path d="M23.8 10.3 C23.5 7.1, 24.0 3.9, 25.2 3.8 C26.1 4.2, 26.2 7.2, 25.7 10.2 Z"/>' +
              '<path d="M26.4 10.5 C26.4 7.6, 27.0 4.8, 28.0 4.9 C28.7 5.3, 28.6 7.9, 28.0 10.6 Z"/>' +
              '<path d="M35.8 10.5 C35.5 7.6, 36.1 4.8, 37.2 4.7 C38.0 5.1, 38.0 7.8, 37.5 10.6 Z"/>' +
              '<path d="M38.4 10.3 C38.4 7.1, 39.0 3.9, 40.2 4.0 C41.0 4.4, 40.8 7.3, 40.1 10.4 Z"/>' +
              '<path d="M40.9 10.7 C41.1 7.8, 41.8 5.1, 42.8 5.3 C43.4 5.8, 43.0 8.3, 42.2 10.8 Z"/>' +
            '</g>';
          const upsideDownBody = enabled
            ? '<g transform="translate(-1.4, 2.4) rotate(192 32 31)">' + renderRotoscopedAwakeBird(id, season, weather, true) + '</g>'
            : '<g transform="translate(1.2, 1.8) rotate(180 32 31)">' + renderRotoscopedSleepingBird(id, season, 'none', true) + '</g>' +
              '<g fill="#eef3f8" stroke="#536170" stroke-width="0.4" font-family="Inter, sans-serif" font-weight="800">' +
                '<text class="shima-zzz-a" x="46.5" y="23.5" font-size="7.2">z</text>' +
                '<text class="shima-zzz-b" x="50.5" y="17.5" font-size="9.0">Z</text>' +
              '</g>';
          return (
            '<svg class="lj-shima-svg" viewBox="0 0 64 64" aria-hidden="true">' +
              skyDefs +
              renderSkyCelestialLayer(daypart, weather, enabled, false, 'none') +
              '<g class="shima-top-swing-wrap">' + upsideDownBody + topClaws + '</g>' +
              renderForegroundWeatherFX(daypart, weather, enabled, false, 'none') +
            '</svg>'
          );
        }

        if (perchKind === 'bottom') {
          // Bottom-docked rising scroll: circus snowball standing & tippy-tap balancing on top of the upper horizontal roller!
          const balanceGroup = enabled
            ? '<g class="shima-bottom-balance-wrap">' +
                renderRotoscopedAwakeBird(id, season, weather, true) +
                '<g class="shima-tread-l" fill="#5c3e2e" stroke="#382318" stroke-width="0.95" stroke-linejoin="round">' +
                  '<path d="M23.8 51.8 C23.2 54.4, 23.6 56.9, 24.8 57.1 C25.7 56.8, 25.9 54.5, 25.5 52.0 Z"/>' +
                  '<path d="M26.3 52.1 C26.0 54.8, 26.5 57.3, 27.6 57.4 C28.5 57.1, 28.6 54.7, 28.2 52.2 Z"/>' +
                  '<path d="M28.8 52.0 C28.8 54.4, 29.4 56.7, 30.4 56.6 C31.1 56.2, 31.0 54.1, 30.3 51.9 Z"/>' +
                '</g>' +
                '<g class="shima-tread-r" fill="#5c3e2e" stroke="#382318" stroke-width="0.95" stroke-linejoin="round">' +
                  '<path d="M36.6 51.2 C36.3 53.7, 36.8 56.2, 37.9 56.3 C38.7 56.0, 38.7 53.7, 38.2 51.0 Z"/>' +
                  '<path d="M39.1 50.8 C39.1 53.5, 39.7 56.0, 40.8 55.9 C41.6 55.5, 41.4 53.2, 40.7 50.6 Z"/>' +
                  '<path d="M41.4 50.2 C41.6 52.7, 42.3 54.9, 43.3 54.7 C43.9 54.3, 43.5 52.1, 42.7 49.9 Z"/>' +
                '</g>' +
              '</g>'
            : renderRotoscopedSleepingBird(id, season, 'float', true) +
              '<g fill="#5c3e2e" stroke="#382318" stroke-width="0.9"><ellipse cx="26.5" cy="52.8" rx="2.4" ry="1.4"/><ellipse cx="39.5" cy="52.8" rx="2.4" ry="1.4"/></g>';
          return (
            '<svg class="lj-shima-svg" viewBox="0 0 64 64" aria-hidden="true">' +
              skyDefs +
              renderSkyCelestialLayer(daypart, weather, enabled, false, 'none') +
              balanceGroup +
              renderForegroundWeatherFX(daypart, weather, enabled, false, 'none') +
            '</svg>'
          );
        }

        const coreSvg = enabled
          ? renderRotoscopedAwakeBird(id, season, weather, true)
          : renderRotoscopedSleepingBird(id, season, 'float', true);
        const grippingClaws = enabled
          ? '<g fill="#5c3e2e" stroke="#382318" stroke-width="0.95" stroke-linejoin="round">' +
              '<path d="M24.2 52.0 C23.6 54.4, 24.0 56.8, 25.1 57.0 C26.0 56.8, 26.2 54.5, 25.9 52.2 Z"/>' +
              '<path d="M26.6 52.3 C26.3 54.9, 26.7 57.3, 27.8 57.4 C28.7 57.1, 28.8 54.8, 28.4 52.4 Z"/>' +
              '<path d="M29.0 52.2 C29.0 54.5, 29.5 56.7, 30.5 56.6 C31.2 56.3, 31.1 54.2, 30.5 52.1 Z"/>' +
              '<path d="M36.6 51.4 C36.3 53.8, 36.8 56.2, 37.9 56.3 C38.7 56.0, 38.7 53.8, 38.2 51.2 Z"/>' +
              '<path d="M39.0 51.0 C39.0 53.6, 39.6 56.0, 40.7 55.9 C41.5 55.6, 41.3 53.3, 40.6 50.8 Z"/>' +
              '<path d="M41.3 50.4 C41.5 52.8, 42.2 54.9, 43.2 54.7 C43.8 54.3, 43.4 52.2, 42.6 50.1 Z"/>' +
            '</g>'
          : '<g fill="#5c3e2e" stroke="#382318" stroke-width="0.9"><ellipse cx="26.5" cy="52.8" rx="2.4" ry="1.4"/><ellipse cx="39.5" cy="52.8" rx="2.4" ry="1.4"/></g>';
        return (
          '<svg class="lj-shima-svg" viewBox="0 0 64 64" aria-hidden="true">' +
            skyDefs +
            renderSkyCelestialLayer(daypart, weather, enabled, false, 'none') +
            coreSvg +
            grippingClaws +
            renderForegroundWeatherFX(daypart, weather, enabled, false, 'none') +
          '</svg>'
        );
      }

      const birdSvg = enabled
        ? renderRotoscopedAwakeBird(id, season, weather, false)
        : renderRotoscopedSleepingBird(id, season, 'float', false);

      if (!showBadge) {
        return (
          '<svg class="lj-shima-svg" viewBox="0 0 64 64" aria-hidden="true">' +
            renderSkyCelestialLayer(daypart, weather, enabled, false, 'none') +
            birdSvg +
            renderForegroundWeatherFX(daypart, weather, enabled, false, 'none') +
          '</svg>'
        );
      }

      return (
        '<svg class="lj-shima-svg" viewBox="0 0 64 64" aria-hidden="true">' +
          '<defs>' +
            '<linearGradient id="' + id + '" x1="0.15" y1="0.08" x2="0.85" y2="0.92">' +
              '<stop offset="0%" stop-color="' + sky.c1 + '"/>' +
              '<stop offset="100%" stop-color="' + sky.c2 + '"/>' +
            '</linearGradient>' +
            '<clipPath id="' + id + '-medallion"><circle cx="32" cy="32" r="27.2"/></clipPath>' +
          '</defs>' +
          '<circle cx="32" cy="32" r="30.4" fill="' + sky.outer + '"/>' +
          '<circle cx="32" cy="32" r="27.2" fill="url(#' + id + ')"/>' +
          '<g clip-path="url(#' + id + '-medallion)">' +
            renderSkyCelestialLayer(daypart, weather, enabled, false, 'none') +
          '</g>' +
          birdSvg +
          '<g clip-path="url(#' + id + '-medallion)">' +
            renderForegroundWeatherFX(daypart, weather, enabled, false, 'none') +
          '</g>' +
        '</svg>'
      );
    }

    // 2. FOUR-EDGE SNEAKY PEEKING STATE
    // Beak sits cleanly at x≈58..61.8, y≈26..30 (100% visible, never covered by claws at y=34.4 & 47.8!)
    let birdPlaced = '';
    let auraCx = 64, auraCy = 34;
    let edgeSleepZ = '';

    const awakeNoFeet = renderRotoscopedAwakeBird(id, season, weather, true);
    const sleepWall = renderRotoscopedSleepingBird(id, season, 'none', true);

    if (edge === 'right') {
      auraCx = 64; auraCy = 33;
      const rightPose = enabled
        ? '<g transform="translate(28.8, 2.4) rotate(-10 30 28)">' + awakeNoFeet + '</g>'
        : '<g transform="translate(28.4, 3.8) rotate(-14 32 32)">' + sleepWall + '</g>';
      birdPlaced = rightPose + renderEdgeClaws('right', enabled);
      if (!enabled) {
        edgeSleepZ = '<g fill="#6d7d8e" font-family="Inter, sans-serif" font-weight="800"><text class="shima-zzz-a" x="41.5" y="21" font-size="7.2">z</text><text class="shima-zzz-b" x="36.8" y="15.5" font-size="9.0">Z</text></g>';
      }
    } else if (edge === 'left') {
      auraCx = 0; auraCy = 33;
      const rightInner = enabled
        ? '<g transform="translate(28.8, 2.4) rotate(-10 30 28)">' + awakeNoFeet + '</g>'
        : '<g transform="translate(28.4, 3.8) rotate(-14 32 32)">' + sleepWall + '</g>';
      birdPlaced =
        '<g transform="translate(64, 0) scale(-1, 1)">' + rightInner + '</g>' +
        renderEdgeClaws('left', enabled);
      if (!enabled) {
        edgeSleepZ = '<g fill="#6d7d8e" font-family="Inter, sans-serif" font-weight="800"><text class="shima-zzz-a" x="18.0" y="21" font-size="7.2">z</text><text class="shima-zzz-b" x="22.8" y="15.5" font-size="9.0">Z</text></g>';
      }
    } else if (edge === 'bottom') {
      auraCx = 32; auraCy = 64;
      const botPose = enabled
        ? '<g transform="translate(2.2, 33.4) rotate(16 30 26)">' + awakeNoFeet + '</g>'
        : '<g transform="translate(-1.8, 33.0)">' + renderRotoscopedSleepingBird(id, season, 'none', false) + '</g>';
      birdPlaced = botPose + renderEdgeClaws('bottom', enabled);
      if (!enabled) {
        edgeSleepZ = '<g fill="#6d7d8e" font-family="Inter, sans-serif" font-weight="800"><text class="shima-zzz-a" x="45.5" y="48" font-size="7.2">z</text><text class="shima-zzz-b" x="49.5" y="42.5" font-size="9.0">Z</text></g>';
      }
    } else if (edge === 'top') {
      auraCx = 32; auraCy = 0;
      let topInner = '';
      if (topPose === 'hang') {
        topInner = enabled
          ? '<g transform="translate(-2.2, -33.2) rotate(196 32 32)">' + awakeNoFeet + '</g>'
          : '<g transform="translate(1.8, -32.8) rotate(180 32 32)">' + renderRotoscopedSleepingBird(id, season, 'none', false) + '</g>';
      } else {
        const hangInner = enabled
          ? '<g transform="translate(-2.2, -33.2) rotate(196 32 32)">' + awakeNoFeet + '</g>'
          : '<g transform="translate(1.8, -32.8) rotate(180 32 32)">' + renderRotoscopedSleepingBird(id, season, 'none', false) + '</g>';
        topInner = '<g transform="translate(64, 0) scale(-1, 1)">' + hangInner + '</g>';
      }
      birdPlaced = topInner + renderEdgeClaws('top', enabled);
      if (!enabled) {
        edgeSleepZ = '<g fill="#6d7d8e" font-family="Inter, sans-serif" font-weight="800"><text class="shima-zzz-a" x="46.5" y="21" font-size="7.2">z</text><text class="shima-zzz-b" x="50.5" y="15.5" font-size="9.0">Z</text></g>';
      }
    }

    // Expanded soft radial sky halo (r="42") when peeking so Time-of-Day / Weather / Sleep sky mood wraps generously around the bird & sun/moon!
    const showSoftHalo = !enabled || daypart !== 'none' || weather !== 'none';
    const haloSvg = showSoftHalo
      ? '<circle cx="' + auraCx + '" cy="' + auraCy + '" r="42" fill="url(#' + id + '-halo)"/>'
      : '';

    return (
      '<svg class="lj-shima-svg" viewBox="0 0 64 64" aria-hidden="true">' +
        '<defs>' +
          '<radialGradient id="' + id + '-halo" cx="50%" cy="50%" r="50%">' +
            '<stop offset="0%" stop-color="' + sky.c1 + '" stop-opacity="' + (enabled ? '0.88' : '0.85') + '"/>' +
            '<stop offset="52%" stop-color="' + sky.c2 + '" stop-opacity="' + (enabled ? '0.62' : '0.52') + '"/>' +
            '<stop offset="82%" stop-color="' + sky.c2 + '" stop-opacity="' + (enabled ? '0.22' : '0.18') + '"/>' +
            '<stop offset="100%" stop-color="' + sky.c2 + '" stop-opacity="0"/>' +
          '</radialGradient>' +
          '<clipPath id="' + id + '-edge">' +
            (edge === 'right' ? '<rect x="-32" y="-32" width="96" height="128"/>' :
             edge === 'left'  ? '<rect x="0" y="-32" width="96" height="128"/>' :
             edge === 'bottom'? '<rect x="-32" y="-32" width="128" height="96"/>' :
                                '<rect x="-32" y="0" width="128" height="96"/>') +
          '</clipPath>' +
        '</defs>' +
        '<g clip-path="url(#' + id + '-edge)">' +
          haloSvg +
          renderSkyCelestialLayer(daypart, weather, enabled, true, edge) +
          birdPlaced +
          renderForegroundWeatherFX(daypart, weather, enabled, true, edge) +
          edgeSleepZ +
        '</g>' +
      '</svg>'
    );
  }



export function buildShimaEnagaSvg(opts = {}) {
  return buildShimaSvg(opts);
}

export { drawKinderSun, drawCrescentMoon, drawCloudyCombo, drawSnowCrystal, renderRotoscopedCrown };
