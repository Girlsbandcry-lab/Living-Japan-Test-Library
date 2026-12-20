// HD-STUDIO-ATLAS · 示意街区纹理不用于计算距离。地点和父子关系另读本体。
const marks={
  plus:'M12 5v14M5 12h14', close:'M6 6l12 12M18 6 6 18', back:'M19 12H5m6-6-6 6 6 6',
  next:'m9 6 6 6-6 6',down:'m6 9 6 6 6-6',up:'m6 15 6-6 6 6',arrow:'M4 12h16m-6-6 6 6-6 6',
  folder:'M3 19V5h7l2 3h9v11zM3 10h18', reset:'M4 10a8 8 0 1 1 1 7M4 4v6h6',
  book:'M12 6Q7 3 3 5v14q4-2 9 1 5-3 9-1V5q-4-2-9 1v14',
  sun:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5',
  moon:'M20 15.2A8.6 8.6 0 0 1 8.8 4 8.7 8.7 0 1 0 20 15.2Z',
  edit:'M15 5l4 4M4 20l4-1 13-13-3-3L5 16z',pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  train:'M5 15V6q0-3 7-3t7 3v9q0 3-3 3H8q-3 0-3-3ZM5 11h14M8 21l2-3m6 3-2-3M8 14h1m6 0h1M12 4v7',
  school:'M2 9l10-5 10 5-10 5zM6 11v6q6 5 12 0v-6m3 0v6',
  block:'M3 21h18M5 21V5l10-2v18m0-13 5 2v11M9 8h2m-2 4h2m-2 4h2',
  paper:'M6 3h8l5 5v13H6zM14 3v6h5M9 13h7m-7 4h5',
  layers:'m2 8 10-5 10 5-10 5zM2 12l10 5 10-5m-20 4 10 5 10-5',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  send:'m4 4 17 8L4 20l2-8-2-8Zm2 8h8',check:'m4 13 5 5L20 6',
  eye:'M2 12q10-15 20 0Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  note:'M4 4h16v12l-5 5H4zM15 21v-5h5M8 9h8m-8 4h5',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  pause:'M8 5v14m8-14v14', play:'M6 4l14 8-14 8z',tick:'M13 2 5 13h6l-1 9 9-12h-7z',
  flag:'M5 22V4q4-3 8 0t7 0v10q-3 3-7 0t-8 0', batch:'M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1',
};
export const icon=(name,size=18)=>`<svg aria-hidden="true" class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${marks[name]}"/></svg>`;
export const logo=`<svg viewBox="0 0 44 44" class="emblem" fill="none" aria-hidden="true"><circle cx="22" cy="22" r="21.5" fill="currentColor"/><g stroke="var(--on)" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.45">
<path d="M9 15l8-4 10 4 8-4v18l-8 4-10-4-8 4zM17 11v8m0 6v4m10-14v3m0 9v6"/><path d="M11 27q4-9 11-4t11-6" stroke-dasharray="2 3"/><path d="m21 14 .9 4 4 1-4 1-.9 4-1-4-4-1 4-1z" fill="var(--on)" stroke-width=".5"/></g></svg>`;
const rails='M-15 395C100 381 193 315 311 278S465 236 641 152';
const rail2='M-18 583Q119 503 176 401Q195 365 271 322';
const river='M551 -30Q499 105 529 202T529 390Q457 493 512 647';
export function mapArt(area='09PBE',showSite=true){
  const north=area==='09OZ6',large=area==='09OX4';
  const spot=north?[177,189]:large?[425,116]:[354,414];
  const blocks=Array.from({length:14},(_,i)=>Array.from({length:14},(_,j)=>{
    const x=j*59-45,y=i*56-42,n=(i*73+j*37+i*j*31)%29;
    return `<g transform="translate(${x} ${y})"><rect width="54" height="50" rx="3" fill="var(--block)" stroke="var(--curb)" stroke-width=".65"/>
    <path d="M3 24h48M${12+n} 3v20m${6-(n%7)} 2v21" stroke="var(--curb)" stroke-width="1.2"/>
    <path d="M6 6h${5+n}v13H6zM5 31h${7+n}v13H5zM47 29h-6v12h6z" fill="var(--curb)" opacity=".64"/></g>`;
  }).join('')).join('');
  const roads=['M-50 138 250 228 441 286 603 321','M103 -25 135 79 246 303 328 523 331 620','M-20 558 229 425 483 319 670 300','M-30 219Q110 175 236 104L590 -7','M-10 510 271 583 652 471','M399 -20 340 196 440 377 530 650','M37 0 112 125 78 275 140 571','M-60 405 210 354 352 305 640 236'];
  return `<svg class="atlas" role="img" aria-label="金町站一带的选址示意图，非实测街道" viewBox="0 0 600 600" preserveAspectRatio="xMidYMid slice">
  <defs><pattern id="st" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(38)"><rect width="2" height="6" fill="var(--parkEdge)"/></pattern></defs>
  <rect width="600" height="600" fill="var(--road)"/>
  <g transform="rotate(-21 248 304)">${blocks}</g>
  <g fill="var(--park)" stroke="var(--parkEdge)" stroke-width="2"><path d="M42 172 126 151l24 46-68 38zM294 23l81 3-16 70-74 10zM10 458l46-34 31 69-51 41zM313 361l90-32 43 104-104 59zM447 127l42-9 12 71-40 15z"/></g>
  <g stroke="var(--parkEdge)" stroke-width="1.5" fill="none" opacity=".68">${Array.from({length:15},(_,i)=>`<path d="M${442+i*2} -20 Q${422+i*3} 100 ${464+i*2} 193T${432+i*3} 378Q${391+i*3} 456 ${415+i*3} 680"/>`).join('')}</g>
  <path d="${river}" stroke="var(--park)" stroke-width="83" fill="none"/><path d="${river}" stroke="url(#st)" stroke-width="62" fill="none"/><path d="${river}" stroke="var(--water)" stroke-width="36" fill="none"/>
  <g stroke="var(--curb)" stroke-width="13" fill="none">${roads.map(d=>`<path d="${d}"/>`).join('')}</g>
  <g stroke="var(--road)" stroke-width="10" fill="none">${roads.map(d=>`<path d="${d}"/>`).join('')}</g>
  ${[rails,rail2].map((d,i)=>`<g fill="none"><path d="${d}" stroke="var(--road)" stroke-width="14"/><path d="${d}" stroke="var(--rail)" stroke-width="${i?6:8}"/><path d="${d}" stroke="var(--road)" stroke-width="${i?2:3}" stroke-dasharray="10 7"/></g>`).join('')}
  <g stroke="var(--rail)" stroke-width="4" fill="var(--panel)"><circle cx="276" cy="290" r="8"/><circle cx="263" cy="327" r="6"/></g>
  <g class="mapNames" paint-order="stroke" stroke-linejoin="round"><text x="285" y="269" font-size="24" font-weight="400">金町站</text><text x="271" y="343" font-size="16">京成金町站</text><text x="99" y="265" font-size="14" letter-spacing="3" opacity=".9">东金町站前</text>
  <text x="137" y="437" font-size="14" letter-spacing="3">金町站南口</text></g>
  ${showSite?`<g class="mapSite ${north?'north':large?'area':'south'}" transform="translate(${spot.join(' ')})"><circle r="42" fill="var(--pin)" opacity=".1"/><circle r="43" stroke="var(--pin)" fill="none" stroke-dasharray="3 5" stroke-width="1.5"/>
  <path d="M0 4Q-18-13-18-26a18 18 0 0 1 36 0Q18-13 0 4" stroke="var(--panel)" stroke-width="2" fill="var(--pin)"/><circle cy="-26" r="6.5" fill="var(--panel)"/>
  <rect x="-63" y="10" width="126" height="34" rx="4" fill="var(--pin)"/><text x="0" y="33" fill="#fff" text-anchor="middle" font-size="16" letter-spacing="1">学院拟建处</text></g>`:''}
  <g transform="translate(506 80)" fill="var(--ink)" text-anchor="middle"><circle r="24" stroke="var(--ink)" fill="var(--panel)" stroke-width="1"/><path d="M0-19 7 14 0 7-7 14Z"/><path d="M0 -14V6l5 5z" fill="var(--panel)"/><text y="-30" font-size="13" font-weight="700">N</text></g></svg>`;
}
