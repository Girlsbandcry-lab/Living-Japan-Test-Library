// LJ-BOARD-VECTOR: the printed sheet and the editor share the original coordinate frame.
const SVG = 'http://www.w3.org/2000/svg';
const YUAN_REFERENCE = '元朝行省与主要城市_1330年.png';
const YUAN_VECTOR = '元朝行省与主要城市_1330年_编辑图.svg';
const historicalEditions = new Set([
  '约前350年_战国与东亚周边.svg', '前195年_西汉与东亚周边.svg',
  '三国_262年_三国州域与主要城邑.svg', '262年_魏蜀吴与东亚周边.svg',
  '742年_唐与周边诸国.svg', '元朝疆域与城市_约1294年.svg',
  '日本战国与东亚邻国_约1570年.svg', '明代周边形势_1580年.svg', '民国周边形势_1936年.svg',
]);
const marginalClasses = /^(?:title|year|sub|note|credit|caption|head|foot|legend|soft|minor)$/;

function svgNode(document, name, attributes = {}) {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function originalSheetSize(source) {
  const box = source.viewBox.baseVal;
  return [parseFloat(source.getAttribute('width')) || box.width,
    parseFloat(source.getAttribute('height')) || box.height];
}

function readAnnotations(source, camera, file, window) {
  const points = [], labels = [];
  const pairedPoints = new Map();
  const [width,height] = originalSheetSize(source);
  const cameraMatrix = camera.getScreenCTM();
  const inverse = cameraMatrix.inverse();
  const paths = [];
  if (file.includes('诸侯与主要城邑')) {
    source.querySelector('#layer16')?.remove(); // Original print legend.
    for (const path of source.querySelectorAll('path[style*="#986601"]')) {
      if (path.style.fill && path.style.fill !== 'none') paths.push(path);
    }
  }
  if (file.includes('三国州域')) paths.push(...source.querySelectorAll('#cities-and-capitals path'));
  if (file.includes('西汉_前')) paths.push(...source.querySelectorAll('path[style*="fill:rgb(242,94,13)"]'));
  function position(node, x, y) {
    const matrix = node.getScreenCTM();
    if (!matrix) return null;
    const point = new window.DOMPoint(x, y).matrixTransform(inverse.multiply(matrix));
    return point.x>=0 && point.x<=width && point.y>=0 && point.y<=height ? point : null;
  }
  for (const node of [...source.querySelectorAll('circle,ellipse'), ...paths]) {
    const box = node.getBBox();
    const p = position(node, box.x + box.width / 2, box.y + box.height / 2);
    if (p && box.width > 0 && box.height > 0) {
      const same = points.find(q => Math.hypot(q.x-p.x,q.y-p.y) < 0.7);
      const point = same || {x:p.x, y:p.y};
      if (!same) points.push(point);
      const next = node.nextElementSibling;
      if (next?.localName === 'text') pairedPoints.set(next,point);
    }
    node.remove();
  }
  for (const node of source.querySelectorAll('text')) {
    const name = node.textContent.trim();
    const kind = node.getAttribute('class') || '';
    if (file.includes('西汉_前') && node.nextElementSibling?.matches('rect[height="0.889"]')) {
      node.nextElementSibling.remove(); // Underline belonging to this city name.
    }
    if (kind==='legend' && node.previousElementSibling?.matches('rect[width="12"][height="11"]')) {
      node.previousElementSibling.remove();
    }
    const marginal = marginalClasses.test(kind) ||
      (!kind && node.parentNode === source && !file.includes('诸侯与主要城邑'));
    if (!marginal && name && node.getNumberOfChars()) {
      const box = node.getBBox();
      // Native SVG resolves nested viewports, matrices, px units, and tspan coordinates.
      const p = position(node, box.x + box.width / 2, box.y + box.height / 2);
      if (p && box.width > 0 && box.height > 0) {
        const city = /\b(city|seat|capital|place|halo)\b/.test(kind);
        const broad = /\b(state|province|country|vague|other|st35)\b/.test(kind);
        const first = node.getStartPositionOfChar(0);
        const anchor = position(node, first.x, first.y);
        let nearest, distance = Infinity;
        if (!broad && !/water|river|sea/.test(kind) && anchor) {
          for (const q of points) {
            const gap = Math.min(Math.hypot(q.x-p.x,q.y-p.y), Math.hypot(q.x-anchor.x,q.y-anchor.y));
            if (gap < distance) { nearest=q; distance=gap; }
          }
        }
        const pair = pairedPoints.get(node);
        if (city && pair && anchor && Math.hypot(pair.x-anchor.x,pair.y-anchor.y)<34) {
          nearest=pair;
          distance=0;
        }
        const attach = nearest && distance < (city ? 31 : 13);
        labels.push({name, x:attach ? nearest.x : p.x, y:attach ? nearest.y : p.y,
          side:attach ? (p.x < nearest.x ? -1 : 1) : 0, broad, water:/water|river|sea/.test(kind)});
      }
    }
    node.remove();
  }
  return {points, labels:labels.sort((a,b)=>Number(b.broad)-Number(a.broad))};
}

function drawAnnotations(group, context, annotations, view, sheet) {
  const {width,height,left,top,sheetWidth,sheetHeight} = view;
  const project = entry => [left+entry.x/sheet.width*sheetWidth, top+entry.y/sheet.height*sheetHeight];
  const visible = (x,y,pad) => x>=-pad && x<=width+pad && y>=-pad && y<=height+pad;
  const doc = group.ownerDocument, fragment = doc.createDocumentFragment(), boxes = [];
  for (const point of annotations.points) {
    const [x,y] = project(point);
    if (visible(x,y,4)) fragment.append(svgNode(doc,'circle',{cx:x,cy:y,r:2.5,fill:'#4a5a51',stroke:'#fffaf0','stroke-width':1}));
  }
  for (const label of annotations.labels) {
    if (label.broad && view.zoom >= 8 && annotations.points.length) continue;
    const [px,y] = project(label);
    const x = px + label.side*5;
    if (!visible(x,y,24)) continue;
    const font = label.broad ? 14 : 12;
    context.font = (label.broad ? '600 ' : '')+font+'px "Microsoft YaHei",sans-serif';
    const length = context.measureText(label.name).width;
    const x1 = label.side>0 ? x : label.side<0 ? x-length : x-length/2;
    const box = [x1-2, y-font*.65-2, x1+length+2, y+font*.65+2];
    if (boxes.some(b=>box[0]<b[2] && b[0]<box[2] && box[1]<b[3] && b[1]<box[3])) continue;
    boxes.push(box);
    const text = svgNode(doc,'text',{x,y,'font-family':'"Microsoft YaHei",sans-serif',
      'font-size':font,'font-weight':label.broad?'600':'400','dominant-baseline':'central',
      'text-anchor':label.side>0?'start':label.side<0?'end':'middle',
      fill:label.water?'#416779':'#334139',stroke:'#fcf9ec','stroke-width':2.6,
      'stroke-linejoin':'round','paint-order':'stroke'});
    text.textContent=label.name;
    fragment.append(text);
  }
  group.replaceChildren(fragment);
}

export async function createBoardVectorLayer({sheet,url,document,modern=false}) {
  const window = document.defaultView;
  const resource = new URL(url,document.baseURI);
  const file = decodeURIComponent(resource.pathname.split('/').pop());
  // LJ-HISTORY-SHARED-BOUNDARY: edit in the original sheet's coordinate frame.
  const edition = file === YUAN_REFERENCE ? YUAN_VECTOR : historicalEditions.has(file) ? file.replace(/\.svg$/, '_编辑图.svg') : null;
  if (edition) resource.pathname = resource.pathname.slice(0,resource.pathname.lastIndexOf('/')+1)+edition;
  const response = await window.fetch(resource.href);
  if (!response.ok) throw new Error('未能读取板块图幅（'+response.status+'）');
  const xml = new window.DOMParser().parseFromString(await response.text(),'image/svg+xml');
  if (xml.documentElement.localName !== 'svg') throw new Error('板块图幅格式错误');
  const source = document.importNode(xml.documentElement,true);
  const [width,height] = originalSheetSize(source);
  const element = document.createElement('div');
  element.className='lj-board-vector-layer';
  Object.assign(element.style,{position:'absolute',inset:'0',pointerEvents:'none',overflow:'hidden'});
  element.setAttribute('role','img');
  element.setAttribute('aria-label',sheet.name || '板块地图');
  // Original sheets contain document-wide CSS selectors and sometimes reuse the same SVG IDs.
  const shadow = element.attachShadow({mode:'open'});
  const camera=svgNode(document,'svg',{viewBox:'0 0 '+width+' '+height,preserveAspectRatio:'none'});
  const overlay=svgNode(document,'svg',{'aria-hidden':'true'});
  for (const node of [camera,overlay]) {
    Object.assign(node.style,{position:'absolute',inset:'0',width:'100%',height:'100%',overflow:'hidden'});
  }
  source.setAttribute('width',width);
  source.setAttribute('height',height);
  camera.append(source);
  shadow.append(camera);
  // Separate shadow scoping keeps source type styles away from fixed-size map lettering.
  const wrapper=document.createElement('div');
  Object.assign(wrapper.style,{position:'absolute',inset:'0',pointerEvents:'none'});
  if (!modern) {
    wrapper.attachShadow({mode:'open'}).append(overlay);
    shadow.append(wrapper);
  }
  if (modern) source.querySelectorAll('text,circle,ellipse,g.cityarea').forEach(node=>node.remove());
  const style=svgNode(document,'style');
  style.textContent='path,polyline,polygon,line,rect{vector-effect:non-scaling-stroke}';
  source.append(style);
  const context=modern ? null : document.createElement('canvas').getContext('2d');
  let annotations=null;
  return {element,width,height,render(view) {
    if (!element.isConnected || !view.sheetWidth || !view.sheetHeight || !view.width || !view.height) return;
    if (!modern && !annotations) {
      const matrix=camera.getScreenCTM();
      if (!matrix || !matrix.a || !matrix.d || !element.getBoundingClientRect().width) return;
      annotations=readAnnotations(source,camera,file,window);
    }
    const sx=width/view.sheetWidth, sy=height/view.sheetHeight;
    camera.setAttribute('viewBox',[-view.left*sx,-view.top*sy,view.width*sx,view.height*sy].join(' '));
    if (annotations) {
      overlay.setAttribute('viewBox','0 0 '+view.width+' '+view.height);
      overlay.setAttribute('preserveAspectRatio','none');
      drawAnnotations(overlay,context,annotations,view,{width,height});
    }
  }};
}
