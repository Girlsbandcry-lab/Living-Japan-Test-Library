const SVG = 'http://www.w3.org/2000/svg';
const atlasFiles = new Map();
const regionNames = new Intl.DisplayNames(['zh-Hans'], {type: 'region', fallback: 'none'});
const localNames = {
  CN:'中国', TW:'台湾', HK:'香港', MO:'澳门', KR:'韩国', KP:'朝鲜',
  XW:'约旦河西岸', XG:'加沙地带', XK:'科索沃', AX:'奥兰群岛',
};
const fontFamily = '"Microsoft YaHei UI", "Noto Sans CJK SC", Arial, sans-serif';

export function isModernBoardSheet(sheet) {
  return Boolean(sheet?.geoReference && !sheet.image && /^data\/boards\/modern-[^/]+\/[^/]+\.svg$/i.test(sheet.path));
}

function readAtlas(baseUrl) {
  const url = new URL('data/boards/modern-atlas.json', baseUrl).href;
  if (!atlasFiles.has(url)) {
    const loading = fetch(url).then(response => {
      if (!response.ok) throw new Error('无法读取现代底图地理资料');
      return response.json();
    }).catch(error => {
      if (atlasFiles.get(url) === loading) atlasFiles.delete(url);
      throw error;
    });
    atlasFiles.set(url, loading);
  }
  return atlasFiles.get(url);
}

export function releaseModernGeography(baseUrl) {
  atlasFiles.delete(new URL('data/boards/modern-geography.json.gz', baseUrl).href);
}

function readGeography(baseUrl) {
  const url = new URL('data/boards/modern-geography.json.gz', baseUrl).href;
  if (!atlasFiles.has(url)) {
    const loading = fetch(url).then(async response => {
      if (!response.ok) throw new Error('无法读取现代底图边界与海岸');
      const reader = response.body.getReader();
      let first = await reader.read();
      while (!first.done && !first.value.length) first = await reader.read();
      const stream = new ReadableStream({
        start(controller) { if (!first.done) controller.enqueue(first.value); },
        async pull(controller) { const part = await reader.read(); if (part.done) controller.close(); else controller.enqueue(part.value); },
        cancel(reason) { return reader.cancel(reason); },
      });
      const gzip = first.value?.[0] === 0x1f;
      return new Response(gzip ? stream.pipeThrough(new DecompressionStream('gzip')) : stream).json();
    }).catch(error => {
      if (atlasFiles.get(url) === loading) atlasFiles.delete(url);
      throw error;
    });
    atlasFiles.set(url, loading);
  }
  return atlasFiles.get(url);
}

function svgNode(doc, tag, attributes = {}) {
  const node = doc.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function intersects(a, b) {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

function within(box, frame) {
  return box[0] >= frame[0] && box[1] >= frame[1] && box[2] <= frame[2] && box[3] <= frame[3];
}

function nearestLongitude(lon, middle) {
  return lon + 360 * Math.round((middle - lon) / 360);
}

function geographicPaths(doc, clip, geography) {
  const groups = new Map();
  const styles = {city:['#9ba89e',0.55],region:['#83938a',0.72],country:['#657d71',1.0],
    coast:['#7099a8',0.8],river:['#4487a0',1.1]};
  for (const kind of ['land', ...Object.keys(styles)]) {
    const attrs = kind === 'land' ? {stroke:'none', 'fill-rule':'evenodd'} :
      {fill:'none',stroke:styles[kind][0],'stroke-width':styles[kind][1],'stroke-linejoin':'round','stroke-linecap':'round'};
    const group = svgNode(doc,'g',{'data-geography':kind,...attrs});
    groups.set(kind,group);
    clip.append(group);
  }
  const nodes = new Map();
  return ({west,south,east,north,scaleX,scaleY,originX,originY,lon0}) => {
    const visible = new Set();
    for (let index = 0; index < geography.features.length; index++) {
      const [x,y,X,Y,kind,color,d] = geography.features[index];
      if (Y<south || y>north || (kind==='city' && scaleX<12)) continue;
      const middle=(x+X)/2, shift=nearestLongitude(middle,lon0)-middle;
      if (X+shift<west || x+shift>east) continue;
      visible.add(index);
      let path = nodes.get(index);
      if (!path) {
        path = svgNode(doc,'path',{d,'vector-effect':'non-scaling-stroke'});
        if (kind==='land') path.setAttribute('fill',geography.palette[color]);
        groups.get(kind).append(path);
        nodes.set(index,path);
      }
      const tx=originX+(Math.floor(x)+shift)*scaleX, ty=originY-Math.floor(y)*scaleY;
      path.setAttribute('transform',`matrix(${scaleX/geography.scale} 0 0 ${-scaleY/geography.scale} ${tx} ${ty})`);
    }
    for (const [index,path] of nodes) if (!visible.has(index)) {
      path.remove();
      nodes.delete(index);
    }
  };
}

// LJ-BOARD-DYNAMIC-MODERN: geography follows the original sheet projection; type and symbols use screen pixels.
export async function createModernBoardLayer({sheet, baseUrl, document:doc}) {
  const [atlas,geography] = await Promise.all([readAtlas(baseUrl),readGeography(baseUrl)]);
  const geo = sheet.geoReference;
  const element = svgNode(doc, 'svg', {'aria-hidden':'true',class:'lj-modern-geography'});
  Object.assign(element.style, {position:'absolute', inset:'0', width:'100%', height:'100%', pointerEvents:'none', overflow:'hidden'});
  const description = svgNode(doc, 'desc');
  description.textContent = atlas.attribution;
  const clip = svgNode(doc, 'svg', {overflow:'hidden'});
  const sea = svgNode(doc,'rect',{fill:'#dcebf0','data-geography':'sea'});
  clip.append(sea);
  const drawGeography = geographicPaths(doc,clip,geography);
  const labels = svgNode(doc, 'g', {'font-family':fontFamily, 'paint-order':'stroke', 'stroke-linejoin':'round'});
  clip.append(labels);
  element.append(description, clip);
  const widths = new Map();
  const context = doc.createElement('canvas').getContext('2d');

  function textWidth(name, size, bold) {
    const key = size + '/' + Number(bold) + '/' + name;
    if (!widths.has(key)) {
      context.font = (bold ? '700 ' : '400 ') + size + 'px ' + fontFamily;
      widths.set(key, context.measureText(name).width);
    }
    return widths.get(key);
  }

  function render({width, height, left, top, sheetWidth, sheetHeight, zoom}) {
    const sx = sheetWidth / geo.width, sy = sheetHeight / geo.height;
    const [fx, fy, fw, fh] = geo.mapFrame;
    const frame = [Math.max(0,left+fx*sx), Math.max(0,top+fy*sy),
      Math.min(width,left+(fx+fw)*sx), Math.min(height,top+(fy+fh)*sy)];
    const [x0, y0, x1, y1] = frame;
    if (x1 <= x0 || y1 <= y0) {
      clip.setAttribute('display', 'none');
      return;
    }
    clip.removeAttribute('display');
    clip.setAttribute('x', x0); clip.setAttribute('y', y0);
    clip.setAttribute('width', x1-x0); clip.setAttribute('height', y1-y0);
    clip.setAttribute('viewBox', [x0,y0,x1-x0,y1-y0].join(' '));
    sea.setAttribute('x',x0); sea.setAttribute('y',y0);
    sea.setAttribute('width',x1-x0); sea.setAttribute('height',y1-y0);
    const scaleX = geo.kx*sx, scaleY = geo.ky*sy;
    const originX = left + geo.cx*sx - geo.lon0*scaleX;
    const originY = top + geo.cy*sy + geo.lat0*scaleY;
    const west = (x0-originX)/scaleX, east = (x1-originX)/scaleX;
    const south = (originY-y1)/scaleY, north = (originY-y0)/scaleY;
    const projectX = lon => originX + nearestLongitude(lon,geo.lon0)*scaleX;
    const projectY = lat => originY - lat*scaleY;
    drawGeography({west,south,east,north,scaleX,scaleY,originX,originY,lon0:geo.lon0});

    const occupied = [], fragment = doc.createDocumentFragment();
    const area = (x1-x0)*(y1-y0);
    const maxCities = Math.ceil(area / 8500);
    const largeNames = new Set();
    function placeLabel(name, x, y, size, {city = false, capital = false, color, opacity = 1, bold = false}) {
      const textLength = textWidth(name, size, bold);
      const offsets = city ? [[6,-4],[-textLength-6,-4],[6,size+1],[-textLength-6,size+1]] : [[-textLength/2,0]];
      const dot = [x-3.5, y-3.5, x+3.5, y+3.5];
      if (city && (!within(dot,frame) || occupied.some(r => intersects(r,dot)))) return false;
      for (const [dx,dy] of offsets) {
        const tx = x+dx, ty = y+dy;
        const box = [tx-3, ty-size-2, tx+textLength+3, ty+3.5];
        if (!within(box,frame) || occupied.some(r => intersects(r,box))) continue;
        if (city) {
          occupied.push(dot);
          fragment.append(svgNode(doc, 'circle', {cx:x, cy:y, r:capital?2.8:2.1,
            fill:capital?'#784536':'#415c58', stroke:'#fff', 'stroke-width':0.85}));
        }
        const text = svgNode(doc, 'text', {x:tx, y:ty, fill:color, opacity, stroke:'#f6f4e7',
          'stroke-width':city?2.2:2.8, 'font-size':size, 'font-weight':bold?700:400});
        text.textContent = name;
        fragment.append(text);
        occupied.push(box);
        return true;
      }
      return false;
    }

    if (zoom < 7) {
      const countries = new Set();
      for (const [code,raw,landArea,anchors] of atlas.countries) {
        if (countries.has(code) || landArea*scaleX*scaleY < 260) continue;
        const name = localNames[code] || regionNames.of(code) || raw;
        for (let i=0; i<anchors.length; i+=2) {
          const x=projectX(anchors[i]), y=projectY(anchors[i+1]);
          if (x<x0 || x>x1 || y<y0 || y>y1) continue;
          if (placeLabel(name,x,y,15,{color:'#263e36',bold:true,opacity:Math.min(1,(7-zoom)/3)})) {
            countries.add(code); largeNames.add(name);
            break;
          }
        }
      }
    }

    const cities = [];
    for (const [name,lon,lat,role] of atlas.cities) {
      if (lat<south || lat>north) continue;
      const x=projectX(lon);
      if (x>=x0 && x<=x1) cities.push([name,x,projectY(lat),role==='country']);
    }
    let cityCount=0;
    const visibleCityNames = new Set();
    function addCity([name,x,y,capital]) {
      if (largeNames.has(name)) return;
      if (placeLabel(name,x,y,capital?13:12,{city:true,capital,color:'#223936'})) {
        cityCount++;
        visibleCityNames.add(name);
      }
    }
    const firstCities=Math.min(cities.length,Math.max(4,Math.ceil(maxCities/3)));
    for (let i=0; i<firstCities && cityCount<maxCities; i++) addCity(cities[i]);
    if (zoom < 25) {
      for (const [name,landArea,lon,lat] of atlas.regions) {
        if (landArea*scaleX*scaleY < 4200) break;
        if (lat<south || lat>north || largeNames.has(name) || visibleCityNames.has(name)) continue;
        const x=projectX(lon);
        if (x<x0 || x>x1) continue;
        if (placeLabel(name,x,projectY(lat),11,{color:'#617065',opacity:Math.min(1,(25-zoom)/8)})) largeNames.add(name);
      }
    }
    for (let i=firstCities; i<cities.length && cityCount<maxCities; i++) addCity(cities[i]);
    labels.replaceChildren(fragment);
  }

  return {element, render};
}
