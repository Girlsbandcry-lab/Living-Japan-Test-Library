import { japanLandGroups } from '../data/japan-land-seams/index.js';

const resources = new Map();
const intersects = (a, b) => a[0] <= b[2] && a[1] <= b[3] && b[0] <= a[2] && b[1] <= a[3];

function readGroup(name) {
  if (!resources.has(name)) {
    const url = new URL('../data/japan-land-seams/' + name + '.json.gz', import.meta.url);
    const pending = fetch(url).then(async response => {
      if (!response.ok) throw new Error('日本陆面资料读取失败（' + response.status + '）');
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        return new Response(stream).json();
      }
      return JSON.parse(new TextDecoder().decode(bytes));
    }).catch(error => { resources.delete(name); throw error; });
    resources.set(name, pending);
  }
  return resources.get(name);
}

// LJ-R51-JAPAN-VISUAL: independent boards borrow the land and water with the same geographic coordinates.
export function japanReferenceSheet(projection) {
  const extent = japanLandGroups.reduce(([west,north,east,south],{b})=>
    [Math.min(west,b[0]),Math.min(north,b[1]),Math.max(east,b[2]),Math.max(south,b[3])],
    [Infinity,Infinity,-Infinity,-Infinity]);
  const margin = 1500;
  const [left,top,right,bottom] = [extent[0]-margin,extent[1]-margin,extent[2]+margin,extent[3]+margin];
  const width = right-left, height = bottom-top;
  return {id:'japan:reference',name:'日本陆面',japanLandBounds:[left,top,width,height],
    geoReference:{width,height,lon0:0,lat0:0,kx:projection.xScale,ky:-projection.yScale,
      cx:projection.xOffset-left,cy:projection.yOffset-top}};
}

export async function createJapanReferenceLayer({sheet, document}) {
  const rows = await readGroup('overview');
  const svg = 'http://www.w3.org/2000/svg';
  const element = document.createElementNS(svg,'svg');
  const [,,width,height] = sheet.japanLandBounds;
  element.setAttribute('viewBox',sheet.japanLandBounds.join(' '));
  element.setAttribute('aria-hidden','true');
  element.classList.add('lj-japan-land-reference');
  Object.assign(element.style,{position:'absolute',background:'#dcebf0'});
  for (const water of [false,true]) {
    const path = document.createElementNS(svg,'path');
    path.setAttribute('d',rows.filter(row=>Boolean(row.water)===water).map(row=>row.d).join(''));
    path.setAttribute('fill',water ? '#dcebf0' : '#e6ead8');
    element.append(path);
  }
  return {element,width,height,render(frame) {
    Object.assign(element.style,{left:frame.left+'px',top:frame.top+'px',
      width:frame.sheetWidth+'px',height:frame.sheetHeight+'px'});
  }};
}

// LJ-JAPAN-LAND-SEAMS: paint only verified physical surfaces behind the existing administrative map.
export function createJapanLandSeamPainter(redraw, onError) {
  const loaded = new Map();
  let visible = [], land = null, water = null;
  function acquire(name) {
    if (!loaded.has(name)) {
      loaded.set(name, []);
      readGroup(name).then(rows => { loaded.set(name, rows); redraw(); }, onError);
    }
    return loaded.get(name);
  }
  return (ctx, bounds, scale, colors) => {
    const groups = scale < 0.06 ? ['nationwide'] : scale < 0.3 ? ['overview'] : japanLandGroups.filter(group => intersects(group.b, bounds)).map(group => group.name);
    const next = groups.flatMap(acquire).filter(row => intersects(row.b, bounds));
    if (next.length !== visible.length || next.some((row, i) => row !== visible[i])) {
      visible = next;
      const dry = next.filter(row => !row.water).map(row => row.d);
      const wet = next.filter(row => row.water).map(row => row.d);
      land = dry.length ? new Path2D(dry.join('')) : null;
      water = wet.length ? new Path2D(wet.join('')) : null;
    }
    if (land) { ctx.fillStyle = colors.land; ctx.fill(land); }
    if (water && colors.river) { ctx.fillStyle = colors.river; ctx.fill(water); }
  };
}

