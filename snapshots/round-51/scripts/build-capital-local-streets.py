"""Build the offline street layer from a local Overture release and an installed metro pack.

Python 3.10+, DuckDB with its matching spatial extension. Example:
  python scripts/build-capital-local-streets.py --state LIVING_PACKS.json --segments RAW_PARQUET_DIRECTORY
The state is the real living-japan-region-packs.json with its adjacent compressed content blocks.
EPSG:32654 defines distances in metres. The extraction cells only select real road segments.
"""
import argparse
import base64
import gzip
import json
import math
import re
import struct
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parents[1]
CLASSES = ('residential', 'unclassified', 'living_street', 'pedestrian')
# Authored area IDs reviewed in Round 25, including three point-only records.
APPROVED_AREAS = frozenset((
    '002B2 00A3V 00AH9 00MQD 00SBH 00TM0 011DI 012OG 01YIJ 01Z0B 02C37 02C9U 02CBT 02L87 '
    '02OKF 02OTS 02PQA 02S3H 02Y5X 0301N 033LB 0349K 03668 0391D 0394K 03CEM 03GQA 03GVJ '
    '03LB3 03N7R 03QFR 03QRQ 03UIP 03VFL 03X1F 046ML 0484Y 04FVS 04INI 04K2J 04ME1 04WFX '
    '051WW 052PL 058PG 058UL 05FW5 05J2Z 05PVE 060M8 065NV 06BX7 06CF5 06I38 06N45 06SPM '
    '06WEF 06ZZD 071SZ 07B3X 07DF2 07HPX 07NUB 07S7R 07TC9 08G2H 08JER 08VHX 09855 099SG '
    '09IQQ 09QTH 09TV2 0A1TI 0A95W 0B0YQ 0B7BO 0BDCV 0BEUB 0BF5Q 0BH2A 0BHMH 0BIGB 0BIGP '
    '0BISK 0BIWZ 0BKB9 0BKEU 0BKPN 0BL13 0BLE3 0BNY9 0BPKL 0BQQ8 0C7X4 0CBUV 0CCHY 0CCMH '
    '0CEKG 0CEY1 0CH2V 0CI5B 0CNA3 0D5IB 0DAW5 0DDCL 0DDF2 0DHNR 0DJ6A 0DJ6Q 0DLND 0DNIS '
    '0DSGN 0DTDB 0DY8H 0DYUR 0DZQB 0DZVC 0E7W9 0EBOS 0EBVX 0EEB4 0EEE1 0EEN9 0EETI 0EEWE '
    '0EF4D 0EFNT 0EFW2 '
).split())
# Existing living-area polygons for the approved central and tourist streets.
# Small core polygons keep collection near the street even where a larger parent also exists.
HOTSPOTS = {
    '银座一至八丁目': '049UK 0484Y 04B4A 04CK4',
    '新宿东口和歌舞伎町': '0EHHE 058PG 058UL 057V9',
    '涩谷和表参道': '07NUB 07R2C 07S7R 081ZP',
    '上野、浅草和谷中': '0620I 063VQ 05WBX 05WV6 05YHK 065NV 065TW',
    '秋叶原和神保町': '03VFL 042QM',
    '下北泽': '07DF2', '吉祥寺': '0A95W 0AAYL',
    '高圆寺': '08GDW 08H1Q', '自由之丘': '06SPM 06T6U',
    '镰仓小町通': '0DKSU', '箱根汤本和强罗': '0EF7G 0EEE1',
}
CELL = 32
PATH = re.compile(r'([ML])(-?[\d.]+),(-?[\d.]+)')


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf8')


def open_package(state_path):
    state = json.loads(state_path.read_text(encoding='utf8'))
    manifest = state['packages']['metro']['installed']['manifest']

    @lru_cache(5)
    def bundle(chunk):
        p = state_path.parent / f'living-japan-pack-{chunk}.json.gz'
        return json.loads(gzip.decompress(p.read_bytes()))['files']

    def read(path):
        name = 'data/national/' + path
        data = base64.b64decode(bundle(manifest['files'][name]['chunkId'])[name])
        return json.loads(gzip.decompress(data) if data[:2] == b'\x1f\x8b' else data)

    return manifest['nationalManifestFragment'], read


def collect_polygons(index, read, works):
    authored = {row['id'] for row in works['places'] if row.get('body')} & APPROVED_AREAS
    if authored != APPROVED_AREAS:
        raise ValueError(f'Approved places missing official prose: {sorted(APPROVED_AREAS-authored)}')
    hotspots = {id for ids in HOTSPOTS.values() for id in ids.split()}
    polygons, authored_areas = {}, set()
    for spec in index['canonicalPlaces']['livingAreaIndex']['parts']:
        authored_areas.update(row['id'] for row in read(spec['path'])['rows'] if row['id'] in authored)
    for spec in index['canonicalPlaces']['livingAreaGeometryIndex']['parts']:
        for feature in read(spec['path'])['features']:
            id, geo = feature['id'], feature['geometry']
            if id in authored_areas | hotspots and geo and geo['type'] in ('Polygon','MultiPolygon'):
                polygons[id] = geo
    missing = hotspots - polygons.keys()
    if missing:
        raise ValueError(f'Hotspot polygons missing: {sorted(missing)}')
    return polygons, authored_areas, hotspots


def select_segments(db, polygons, hotspots, files):
    db.execute('create temp table areas(id varchar, cell integer, metres integer, g geometry)')
    db.executemany("""insert into areas values (?,?,?, ST_Transform(st_makevalid(st_geomfromgeojson(?)),
                       'EPSG:4326','EPSG:32654',always_xy:=true))""",
                   [(id,250 if id in hotspots else 100,175 if id in hotspots else 0,compact(g).decode())
                    for id,g in sorted(polygons.items())])
    db.execute("""create temp table harvest as
      with areas_bound as (select *,st_extent(g) b from areas), candidates as
      (select ix,iy,cell,metres,g,st_makeenvelope(ix*cell,iy*cell,(ix+1)*cell,(iy+1)*cell) square
       from areas_bound, lateral unnest(range(floor((st_xmin(b)-metres)/cell)::integer,1+floor((st_xmax(b)+metres)/cell)::integer)) x(ix),
       lateral unnest(range(floor((st_ymin(b)-metres)/cell)::integer,1+floor((st_ymax(b)+metres)/cell)::integer)) y(iy))
      select distinct ix,iy,cell,square from candidates where st_dwithin(g,square,metres)""")
    boxes = db.execute("""with a as (select st_extent(st_transform(st_envelope(st_buffer(g,metres+cell*1.5+2)),
      'EPSG:32654','EPSG:4326',always_xy:=true)) b from areas)
      select st_xmin(b),st_xmax(b),st_ymin(b),st_ymax(b) from a""").fetchall()
    db.execute('create temp table raw(id UUID primary key,k varchar,geo geometry)')
    for box in boxes:
        db.execute("""insert or ignore into raw select id::UUID,class,geometry from read_parquet(?)
          where subtype='road' and class in (select unnest(?))
            and bbox.xmax>=? and bbox.xmin<=? and bbox.ymax>=? and bbox.ymin<=?""", [files,CLASSES,*box])
    db.execute("""create temp table metric as select id,st_transform(geo,'EPSG:4326','EPSG:32654',always_xy:=true) line from raw""")
    db.execute("""create temp table wanted as select distinct id from metric join harvest on st_intersects(line,square)""")
    return db.execute('select id::varchar,k,st_aswkb(geo) from raw join wanted using(id) order by id')


def line_key(a,b):
    dx,dy=b[0]-a[0],b[1]-a[1]
    divisor=math.gcd(dx,dy)
    ux,uy=dx//divisor,dy//divisor
    if ux<0 or (ux==0 and uy<0):
        ux,uy=-ux,-uy
    return (ux,uy,ux*a[1]-uy*a[0]), a[0]*ux+a[1]*uy, b[0]*ux+b[1]*uy


def existing_major_lines(read, road_index):
    spans=defaultdict(list)
    for part in road_index['parts']:
        for road in read(part['path'])['roads']:
            last=None
            for cmd,x,y in PATH.findall(road['d']):
                point=(round(float(x)*100),round(float(y)*100))
                if cmd=='L' and last is not None and point!=last:
                    key,start,end=line_key(last,point)
                    spans[key].append((min(start,end),max(start,end)))
                last=point
    for key,intervals in spans.items():
        merged=[]
        for lo,hi in sorted(intervals):
            if merged and lo<=merged[-1][1]:
                merged[-1]=(merged[-1][0],max(hi,merged[-1][1]))
            else:
                merged.append((lo,hi))
        spans[key]=merged
    return spans


def subtract_major(a,b,major):
    key,start,end=line_key(a,b)
    low,high=sorted((start,end))
    keep=[]; now=low
    for lo,hi in major.get(key,()):
        if hi<=now: continue
        if lo>=high: break
        if lo>now: keep.append((now,lo))
        now=max(now,hi)
        if now>=high: break
    if now<high: keep.append((now,high))
    if keep==[(low,high)]: return [(a,b)]
    def at(v):
        t=(v-start)/(end-start)
        return (round(a[0]+(b[0]-a[0])*t),round(a[1]+(b[1]-a[1])*t))
    if start>end: keep=[(r,l) for l,r in reversed(keep)]
    return [(at(l),at(r)) for l,r in keep]


def clip(a,b,box):
    dx,dy=b[0]-a[0],b[1]-a[1]; lo,hi=0.0,1.0
    for rate,offset in ((-dx,a[0]-box[0]),(dx,box[2]-a[0]),(-dy,a[1]-box[1]),(dy,box[3]-a[1])):
        if not rate:
            if offset<0: return None
        elif rate<0: lo=max(lo,offset/rate)
        else: hi=min(hi,offset/rate)
    if hi<=lo: return None
    return [(round(a[0]+t*dx),round(a[1]+t*dy)) for t in (lo,hi)]


def token(p):
    def number(v):
        return f'{v/100:.2f}'.rstrip('0').rstrip('.')
    return number(p[0])+','+number(p[1])


def make_tiles(rows, projection, major):
    tiles=defaultdict(lambda:defaultdict(list)); counts=Counter(); removed=0
    step=CELL*100
    def project(x,y):
        return (round((x*projection['xScale']+projection['xOffset'])*100),
                round((y*projection['yScale']+projection['yOffset'])*100))
    while batch:=rows.fetchmany(4096):
        for id,kind,wkb in batch:
            kind_pieces=defaultdict(list); ends={}
            count=struct.unpack_from('<I',wkb,5)[0]
            if len(wkb)!=9+16*count:
                raise ValueError(f'Expected a 2D LineString for {id}')
            points=[project(x,y) for x,y in struct.iter_unpack('<dd',wkb[9:])]
            for a,b in zip(points,points[1:]):
                if a==b: continue
                parts=subtract_major(a,b,major)
                if parts!=[(a,b)]: removed+=1
                for start,end in parts:
                    for ix in range(min(start[0],end[0])//step,1+max(start[0],end[0])//step):
                        for iy in range(min(start[1],end[1])//step,1+max(start[1],end[1])//step):
                            seg=clip(start,end,(ix*step,iy*step,(ix+1)*step,(iy+1)*step))
                            if not seg or seg[0]==seg[1]:continue
                            cell=(ix,iy); target=kind_pieces[cell]; left,right=seg
                            if ends.get(cell)!=left:target.append('M'+token(left))
                            target.append('L'+token(right)); ends[cell]=right
            if kind_pieces: counts[kind]+=1
            for cell,commands in kind_pieces.items():tiles[cell][kind].append(''.join(commands))
    return tiles,dict(counts),removed


def write_tiles(tiles,destination,release):
    destination.mkdir(parents=True,exist_ok=True)
    index=destination/'index.json'
    previous=json.loads(index.read_bytes())['parts'] if index.exists() else []
    packs=defaultdict(list)
    for (x,y),roads in sorted(tiles.items()):
        bounds=[x*CELL,y*CELL,(x+1)*CELL,(y+1)*CELL]
        rows=[{'id':f'local:{x}:{y}:{k}','k':k,'b':bounds,'d':''.join(segments)} for k,segments in sorted(roads.items())]
        packs[(x//2,y//2)].append((x,y,rows))
    parts=[]; sizes=[]
    for (gx,gy),cells in sorted(packs.items()):
        name=f'{gx}_{gy}.json.gz'
        raw=compact({'roads':[r for _,_,roads in cells for r in roads]})
        compressed=gzip.compress(raw,compresslevel=9,mtime=0)
        (destination/name).write_bytes(compressed)
        mask=sum(1<<((x%2)+2*(y%2)) for x,y,_ in cells)
        parts.append([gx,gy,mask,len(raw)]);sizes.append(len(compressed))
    source={'dataset':'Overture Maps Foundation transportation/segment','release':release,
            'attribution':'© OpenStreetMap contributors, Overture Maps Foundation. Data from TomTom.',
            'license':'ODbL 1.0','licenseUrl':'https://opendatacommons.org/licenses/odbl/1-0/',
            'attributionUrl':'https://docs.overturemaps.org/attribution/#transportation'}
    index.write_bytes(compact({'cellSize':CELL,'source':source,'parts':parts}))
    for gx,gy,mask,size in previous:
        if (gx,gy) not in packs:
            (destination/f'{int(gx)}_{int(gy)}.json.gz').unlink(missing_ok=True)
    return {'tiles':len(tiles),'gzipFiles':len(parts),'largestGzipBytes':max(sizes),
            'totalBytes':sum(sizes)+(destination/'index.json').stat().st_size}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state',type=Path,required=True)
    parser.add_argument('--segments',type=Path,required=True)
    parser.add_argument('--spatial-extension',type=Path)
    parser.add_argument('--output',type=Path,default=ROOT/'data/capital-local-streets')
    args=parser.parse_args()
    index,read=open_package(args.state)
    works=json.loads((ROOT/'data/materials/japan-metro-places-SDQ20261130-v4.json').read_text(encoding='utf8'))
    polygons,authored,hotspots=collect_polygons(index,read,works)
    roads=read(index['metroRoadsPath'])
    db=duckdb.connect(config={'threads':'2','memory_limit':'850MB','preserve_insertion_order':'false'})
    db.execute("LOAD '"+str(args.spatial_extension).replace("'","''")+"'" if args.spatial_extension else 'LOAD spatial')
    major=existing_major_lines(read,roads)
    rows=select_segments(db,polygons,hotspots,str(args.segments/'*.parquet'))
    tiles,classes,removed=make_tiles(rows,roads['projection'],major)
    stats=write_tiles(tiles,args.output,index['runtimeSource']['release'])
    print(json.dumps({'release':index['runtimeSource']['release'],'authoredPolygons':len(authored & polygons.keys()),
          'pointOnly':sorted(authored-polygons.keys()),'corePolygons':len(hotspots),'classes':classes,
          'nativeRoadOverlapsSubtracted':removed,**stats},ensure_ascii=False,indent=2))


if __name__=='__main__':
    main()
