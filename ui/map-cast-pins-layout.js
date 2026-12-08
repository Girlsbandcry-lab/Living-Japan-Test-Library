const clusterRadius = 24;

// Group only the cast. Projection and all map-label decisions belong to the renderer.
export function clusterCastPoints(positions) {
  const cells = new Map(), parents = positions.map((_,i)=>i);
  function root(i) {
    while (parents[i]!==i) { parents[i]=parents[parents[i]]; i=parents[i]; }
    return i;
  }
  positions.forEach(({x,y},i)=>{
    const cx=Math.floor(x/clusterRadius), cy=Math.floor(y/clusterRadius);
    for (let px=cx-1;px<=cx+1;px++) for (let py=cy-1;py<=cy+1;py++) {
      for (const j of cells.get(px+','+py) || []) {
        const dx=x-positions[j].x, dy=y-positions[j].y;
        if(dx*dx+dy*dy<clusterRadius*clusterRadius) parents[root(j)]=root(i);
      }
    }
    const key=cx+','+cy;
    if (!cells.has(key)) cells.set(key,[]);
    cells.get(key).push(i);
  });
  const groups=new Map();
  positions.forEach((point,i)=>{
    const key=root(i);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(point);
  });
  return [...groups.values()];
}

export function castFanOffsets(count,x,y,width,height) {
  // An inward-facing fan at the edges keeps the individual touch targets on the map.
  const margin=17, spread=2*Math.PI/3;
  let best,lowest=Infinity;
  for (const angle of [-Math.PI/2,Math.PI/2,0,Math.PI,-Math.PI/4,Math.PI/4,-3*Math.PI/4,3*Math.PI/4]) {
    const points=[];
    let penalty=0;
    for(let ring=0;points.length<count;ring++) {
      const number=Math.min(3+ring*2,count-points.length),radius=38+ring*38;
      for(let i=0;i<number;i++) {
        const a=angle+(number===1?0:(i/(number-1)-.5)*spread);
        const dx=Math.round(Math.cos(a)*radius),dy=Math.round(Math.sin(a)*radius);
        const sx=x+dx,sy=y+dy;
        penalty+=Math.max(0,margin-sx,sx-width+margin)**2+Math.max(0,margin-sy,sy-height+margin)**2;
        points.push({x:dx,y:dy});
      }
    }
    if(penalty<lowest){best=points;lowest=penalty;}
    if(!penalty)break;
  }
  // Translate the fan as a unit so near-edge members retain their separation.
  const minX=Math.min(...best.map(p=>p.x))+x,maxX=Math.max(...best.map(p=>p.x))+x;
  const minY=Math.min(...best.map(p=>p.y))+y,maxY=Math.max(...best.map(p=>p.y))+y;
  const tx=Math.max(0,margin-minX)+Math.min(0,width-margin-maxX);
  const ty=Math.max(0,margin-minY)+Math.min(0,height-margin-maxY);
  return best.map(p=>({x:p.x+tx,y:p.y+ty}));
}
