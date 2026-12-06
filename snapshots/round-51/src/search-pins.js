// LJ-SEARCH-PINS-20261130: screen-space groups retain each result's page number and geographic point.
const pinRadius = 10.8;
const numberFont = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const clamp = (value, lo, hi) => hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, value));
const baselineByContext = new WeakMap();

function groupsOf(rows) {
  const remaining = new Set(rows), groups = [];
  for (const first of rows) {
    if (!remaining.delete(first)) continue;
    const group = [first];
    for (let i = 0; i < group.length; i++) {
      for (const candidate of remaining) {
        if (Math.hypot(candidate.x - group[i].x, candidate.y - group[i].y) >= 25) continue;
        remaining.delete(candidate);
        group.push(candidate);
      }
    }
    groups.push(group.sort((a, b) => a.number - b.number));
  }
  return groups;
}

function expandedHeads(rows, frame, pin) {
  if (!rows.length) return [];
  const inset = Math.min(16,frame.width/4,frame.height/4);
  const w=frame.width-2*inset, h=frame.height-2*inset;
  let cols=Math.floor(w/27)+1, lines=Math.floor(h/27)+1;
  if (cols*lines < rows.length) {
    cols=Math.min(rows.length,Math.max(1,Math.round(Math.sqrt(rows.length*(w+1)/(h+1)))));
    lines=Math.ceil(rows.length/cols);
  }
  const stepX=cols>1 ? w/(cols-1) : 0, stepY=lines>1 ? h/(lines-1) : 0;
  const slots=[];
  for(let j=0;j<lines;j++) for(let i=0;i<cols;i++) {
    slots.push([frame.x+(i-(cols-1)/2)*stepX,frame.y+(j-(lines-1)/2)*stepY]);
  }
  return rows.map(row=>{
    const preferredY=row.y < frame.y-frame.height/2+35 ? row.y+17.5 : row.y-17.5;
    let best=0, distance=Infinity;
    for(let i=0;i<slots.length;i++){
      const d=(slots[i][0]-row.x)**2+(slots[i][1]-preferredY)**2;
      if(d<distance){best=i; distance=d;}
    }
    const [[x,y]]=slots.splice(best,1);
    return {...pin(row,x,y,row.x,row.y), x, y, expanded:true};
  });
}

export function layoutSearchPins(rows, width, height, selectedId, hoveredId, expanded=null) {
  const visuals = [];
  const rank = row => row.entity.id === hoveredId ? 2 : row.entity.id === selectedId ? 1 : 0;
  const pin = (row, x, y, tipX, tipY) => ({
    kind: 'pin', entity: row.entity, number: row.number, active: Boolean(rank(row)), rank: rank(row),
    x: clamp(x, 15, width - 15), y: clamp(y, 15, height - 15), tipX, tipY, radius: pinRadius
  });
  const regular = expanded ? rows.filter(row=>!expanded.ids.has(row.entity.id)) : rows;
  for (const group of groupsOf(regular)) {
    const n = group.length;
    const cx = group.reduce((x, row) => x + row.x, 0) / n;
    const cy = group.reduce((y, row) => y + row.y, 0) / n;
    const direction = cy < 35 ? 1 : -1;
    if (n === 1) {
      visuals.push(pin(group[0], cx, cy + direction * 17.5, cx, cy));
    } else if (n <= 3) {
      const slots = [...group].sort((a,b) => a.x - b.x || a.y - b.y || a.number - b.number);
      const fan = slots.map((row, index) => {
        const slot = index - (n - 1) / 2, angle = slot * (n === 2 ? 0.68 : 0.56);
        const tipX = row.x * 0.7 + cx * 0.3, tipY = row.y * 0.7 + cy * 0.3;
        // Leave enough space for a two-digit label even when all tips coincide.
        const x = tipX + 19.5 * Math.sin(angle) + slot * (n === 2 ? 6.5 : 8.8);
        const y = tipY + direction * (19.5 * Math.cos(angle) + (n === 3 && index === 1 ? 3.5 : 0));
        return {...pin(row, x, y, tipX, tipY), x};
      });
      const left = fan[0].x, right = fan.at(-1).x;
      const shift = clamp(0, 16 - left, width - 16 - right);
      for (const member of fan) member.x += shift;
      visuals.push(...fan.sort((a, b) => a.rank - b.rank || b.number - a.number));
    } else {
      const label = '#' + group[0].number + ' · ' + n + '处';
      const w = label.length * 6.8 + 14, h = 23;
      const active = group.find(row => rank(row) === 2) || group.find(row => rank(row) === 1);
      const x = clamp(cx - (active ? 12 : 0), w / 2 + 6, width - w / 2 - (active ? 28 : 5));
      const y = clamp(cy + direction * 20, h / 2 + 6, height - h / 2 - 5);
      visuals.push({kind:'cluster', members:group, label, x, y, tipX:cx, tipY:cy, w, h});
      if (active) visuals.push(pin(active, x + w / 2 + 12, y - 3, active.x, active.y));
    }
  }
  if (expanded) visuals.push(...expandedHeads(rows.filter(row=>expanded.ids.has(row.entity.id)),expanded.frame,pin));
  // A highlighted head remains on top when two neighbouring groups nearly touch.
  return [...visuals.filter(v => !v.rank), ...visuals.filter(v => v.rank === 1), ...visuals.filter(v => v.rank === 2)];
}

function tangent(pin) {
  const {x,y,tipX,tipY} = pin, r = pin.radius + (pin.active ? 1.2 : 0);
  const dx = tipX - x, dy = tipY - y, angle = Math.atan2(dy,dx);
  const spread = Math.acos(Math.min(0.96, r / Math.max(r + 2.5, Math.hypot(dx,dy))));
  return {r, start:angle + spread, end:angle + Math.PI * 2 - spread};
}

function inTriangle(x, y, ax, ay, bx, by, cx, cy) {
  const side = (a,b,c,d) => (x-c)*(b-d) - (a-c)*(y-d);
  const ab=side(ax,ay,bx,by), bc=side(bx,by,cx,cy), ca=side(cx,cy,ax,ay);
  return (ab >= 0 && bc >= 0 && ca >= 0 || ab <= 0 && bc <= 0 && ca <= 0) &&
    x>=Math.min(ax,bx,cx)-.01 && x<=Math.max(ax,bx,cx)+.01 && y>=Math.min(ay,by,cy)-.01 && y<=Math.max(ay,by,cy)+.01;
}

export function hitSearchPin(v, x, y) {
  if (v.kind === 'cluster') {
    const r = v.h / 2, dx = Math.max(0, Math.abs(v.x - x) - (v.w / 2 - r));
    const baseY = v.y + Math.sign(v.tipY - v.y) * (r - 2);
    return Math.hypot(dx, v.y - y) <= r + 1.5 || inTriangle(x,y,v.x-6,baseY,v.tipX,v.tipY,v.x+6,baseY);
  }
  const {r,start,end} = tangent(v);
  return Math.hypot(v.x-x,v.y-y) <= r+1.5 || inTriangle(x,y,
    v.x+r*Math.cos(start),v.y+r*Math.sin(start),v.tipX,v.tipY,v.x+r*Math.cos(end),v.y+r*Math.sin(end));
}

function centeredText(ctx, text, x, y, color, size) {
  let half = baselineByContext.get(ctx);
  if (half === undefined) {
    ctx.font = '700 11.8px ' + numberFont;
    const m = ctx.measureText('8');
    half = ((m.actualBoundingBoxAscent || 11.8 * 0.72) - (m.actualBoundingBoxDescent || 0)) / 2;
    baselineByContext.set(ctx,half);
  }
  ctx.font = '700 ' + size + 'px ' + numberFont;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = color;
  ctx.fillText(text,x,y+half);
}

export function drawSearchPin(ctx, v, pal, theme, roundedBox, tailOnly=false) {
  const {x,y,tipX,tipY} = v;
  ctx.save(); ctx.lineJoin = 'round';
  if (v.kind === 'cluster') {
    ctx.beginPath(); ctx.arc(tipX,tipY,11,0,Math.PI*2); ctx.fillStyle=pal.searchClusterAura; ctx.fill();
    const {w,h} = v;
    roundedBox(ctx,x-(w-2)/2+2.5,y-(h-1)/2-2.2,x+(w-2)/2+2.5,y+(h-1)/2-2.2,(h-1)/2);
    ctx.fillStyle=pal.searchPinRim; ctx.fill(); ctx.strokeStyle=pal.searchPin; ctx.lineWidth=1.3; ctx.stroke();
    const baseY=y+Math.sign(tipY-y)*(h/2-2);
    ctx.beginPath(); ctx.moveTo(x-6,baseY); ctx.lineTo(tipX,tipY); ctx.lineTo(x+6,baseY); ctx.closePath();
    ctx.strokeStyle=pal.searchPinRim; ctx.lineWidth=3.2; ctx.stroke(); ctx.fillStyle=pal.searchPin; ctx.fill();
    roundedBox(ctx,x-w/2,y-h/2,x+w/2,y+h/2,h/2);
    ctx.lineWidth=3; ctx.stroke(); ctx.fill();
    roundedBox(ctx,x-(w-2.4)/2,y-(h-2.4)/2,x+(w-2.4)/2,y+(h-2.4)/2,(h-2.4)/2);
    ctx.strokeStyle=pal.searchPinInnerRim; ctx.lineWidth=.9; ctx.stroke();
    centeredText(ctx,v.label,x,y,pal.searchPinText,11);
  } else {
    const {r,start,end} = tangent(v);
    const fill=v.active?pal.searchPinActive:pal.searchPin, rim=v.active?pal.searchPinActiveRim:pal.searchPinRim;
    if (!v.expanded || tailOnly) {
      ctx.beginPath(); ctx.ellipse(tipX,tipY+1,2.5,1.2,0,0,Math.PI*2);
      ctx.fillStyle=theme==='night'?'rgba(0,0,0,0.52)':'rgba(20,35,45,0.20)'; ctx.fill();
      ctx.beginPath(); ctx.arc(x,y,r,start,end,false); ctx.lineTo(tipX,tipY); ctx.closePath();
      ctx.strokeStyle=rim; ctx.lineWidth=3; ctx.stroke(); ctx.fillStyle=fill; ctx.fill();
      if(tailOnly){ctx.restore();return;}
    } else {
      ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2);
      ctx.strokeStyle=rim; ctx.lineWidth=3; ctx.stroke(); ctx.fillStyle=fill; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(x,y,r-1.2,0,Math.PI*2); ctx.strokeStyle=pal.searchPinInnerRim; ctx.lineWidth=.9; ctx.stroke();
    const text=String(v.number); centeredText(ctx,text,x,y,pal.searchPinText,text.length>=3?9.8:text.length===2?10.8:11.8);
  }
  ctx.restore();
}
