"""Build the small offline overview from the sealed Round59B distribution (Python stdlib)."""
import argparse
from collections import defaultdict
from functools import lru_cache
import gzip
import hashlib
import heapq
import json
import math
from pathlib import Path

# Prefecture, railway-source group names, accepted current display-name variants, zoom rank.
GATEWAYS = [
    ('01','札幌','札幌',1),('02','青森','青森',2),('03','盛岡','盛冈',2),('04','仙台','仙台',1),
    ('05','秋田','秋田',2),('06','山形','山形',2),('07','福島','福岛',2),('08','水戸','水户',2),
    ('09','宇都宮','宇都宫',2),('10','高崎','高崎',2),('11','大宮','大宫',2),('12','千葉','千叶',3),
    ('13','東京','东京',1),('14','横浜','横滨',2),('15','新潟','新潟',2),('16','富山','富山',2),
    ('17','金沢','金泽',1),('18','福井','福井',2),('19','甲府','甲府',2),('20','長野','长野',2),
    ('21','岐阜','岐阜',2),('22','静岡','静冈',2),('23','名古屋','名古屋',1),('24','津','津',2),
    ('25','大津','大津',3),('26','京都','京都',2),('27','大阪','大阪',1),('28','神戸三宮','神户三宫',2),
    ('29','奈良','奈良',2),('30','和歌山','和歌山',2),('31','鳥取','鸟取',2),('32','松江','松江',2),
    ('33','岡山','冈山',2),('34','広島','广岛',1),('35','新山口','新山口',2),('36','徳島','德岛',2),
    ('37','高松','高松',1),('38','松山','松山',2),('39','高知','高知',2),('40','博多','博多',1),
    ('41','佐賀','佐贺',2),('42','長崎','长崎',2),('43','熊本','熊本',2),('44','大分','大分',2),
    ('45','宮崎','宫崎',2),('46','鹿児島中央','鹿儿岛中央',2),('47','那覇空港','那霸空港',1),
]
HUBS = [
    ('01','函館','函馆',2),('01','新函館北斗','新函馆北斗',3),('02','新青森','新青森',3),
    ('02','八戸','八户',3),('07','郡山','郡山',3),('10','前橋','前桥',3),
    ('13','品川','品川',3),('13','新宿','新宿',3),('14','新横浜','新横滨',3),
    ('18','敦賀','敦贺',3),('22','浜松','滨松',3),('25','米原','米原',3),
    ('27','新大阪','新大阪',3),('28','新神戸','新神户',3),('28','姫路','姬路',3),
    ('40','小倉','小仓',2),('41','武雄温泉','武雄温泉',3),('47','首里','首里',3),
]
# Only these passenger lines supplement the published inter-regional corridors.
SUPPLEMENT = {
    '東日本旅客鉄道':['両毛線','仙山線'],
    '北海道旅客鉄道':[],
    '西日本旅客鉄道':['伯備線','山陰線','因美線','山口線','阪和線'],
    '四国旅客鉄道':['高徳線','土讃線','予讃線'],
    '九州旅客鉄道':['日豊線'],
}
# Published adjacent-station arcs bind these individual gateway stations to their actual corridors.
SPANS = [
    ('函馆至新函馆北斗','北海道旅客鉄道','函館線','000455','000429'),
    ('青森至新青森','東日本旅客鉄道','奥羽線','000527','000531'),
    ('东京至千叶','東日本旅客鉄道','総武線','003766','004173'),
    ('大阪梅田至神户三宫','阪急電鉄','神戸線','007048','007120'),
    ('天王寺至奈良','西日本旅客鉄道','関西線','007439','007210'),
]
CORRIDORS = {
    '山手环线','大阪环状线','京阪神东西主轴','大阪与京都至奈良','近铁名阪・伊势',
    '东海道沿线','中央本线','东京至宇都宫・高崎','常磐线・筑波快线','那霸机场',
    '北陆至京阪神与米原','新函馆北斗至札幌','博多至武雄温泉','冈山至四国门户',
}
NAMES = dict(zip('九州 西九州 北海道 上越 北陸 東北 東海道 山陽'.split(),
                 '九州 西九州 北海道 上越 北陆 东北 东海道 山阳'.split()))


def rounded(points):
    return [[round(x,5),round(y,5)] for x,y in points]


def simplify(points, tolerance=0.003):
    """RDP in local degrees; retain both ends (up to about 333 m off the source line)."""
    if len(points) <= 2:
        return points
    ax,ay = points[0]
    bx,by = points[-1]
    stretch = math.cos(math.radians((ay+by)/2))
    dx,dy = (bx-ax)*stretch,by-ay
    length = dx*dx+dy*dy
    index,farthest=0,0
    for i,(x,y) in enumerate(points[1:-1],1):
        px,py=(x-ax)*stretch,y-ay
        t=max(0,min(1,(px*dx+py*dy)/length)) if length else 0
        delta=(px-t*dx)**2+(py-t*dy)**2
        if delta>farthest:
            index,farthest=i,delta
    if farthest <= tolerance**2:
        return [points[0],points[-1]]
    return simplify(points[:index+1],tolerance)[:-1]+simplify(points[index:],tolerance)


def continuous_paths(track_ids, tracks):
    """Join only exactly matching source endpoints; branches and gaps start a fresh stroke."""
    incident=defaultdict(list)
    for tid in sorted(track_ids):
        xy=tracks[tid]['xy']
        for end in (xy[0],xy[-1]):
            incident[tuple(end)].append(tid)
    remaining=set(track_ids)
    paths=[]
    def walk(tid,point):
        path=[]
        while tid in remaining:
            remaining.remove(tid)
            xy=tracks[tid]['xy']
            part=xy if tuple(xy[0])==point else list(reversed(xy))
            path.extend(part[1:] if path else part)
            point=tuple(part[-1])
            choices=incident[point]
            if len(choices)!=2: break
            tid=next((t for t in choices if t in remaining),None)
        simplified=rounded(simplify(path))
        if len(simplified)>1 and len({tuple(p)for p in simplified})>1:
            paths.append(simplified)
    for point,ids in sorted(incident.items()):
        if len(ids)!=2:
            for tid in ids:
                if tid in remaining:walk(tid,point)
    while remaining:
        tid=min(remaining);walk(tid,tuple(tracks[tid]['xy'][0]))
    return paths


def span_tracks(line_id, start_group, end_group, arcs, platforms):
    network=defaultdict(list)
    for arc in arcs:
        for a,b in [(arc['a'],arc['b']),(arc['b'],arc['a'])]:
            network[a].append((b,arc))
    origins=sorted(p['id'] for p in platforms.values() if p['line']==line_id and p['group']==start_group)
    queue=[(0,p) for p in origins]
    best={p:0 for p in origins}
    previous={}
    while queue:
        distance, pid=heapq.heappop(queue)
        if best.get(pid)!=distance:continue
        if platforms[pid]['group']==end_group:
            tracks=set()
            while pid in previous:
                pid,arc=previous[pid]
                tracks.update(t.lstrip('-')for t in arc['tracks'])
            return tracks
        for other,arc in network[pid]:
            proposed=distance+arc['metres']
            if proposed<best.get(other,math.inf):
                best[other]=proposed
                previous[other]=(pid,arc)
                heapq.heappush(queue,(proposed,other))
    raise ValueError(f'No published rail path {line_id}: {start_group} to {end_group}')


def build(packdir):
    catalog_path=packdir/'catalog-reserve-delta.json'
    catalog=json.loads(catalog_path.read_bytes())
    @lru_cache(maxsize=16)
    def chunk(sha):
        raw=(packdir/'chunks'/(sha+'.gz')).read_bytes()
        if hashlib.sha256(raw).hexdigest()!=sha: raise ValueError('Invalid chunk '+sha)
        return json.loads(gzip.decompress(raw))
    def content(ref):
        raw=chunk(ref['chunkId'])
        return raw[ref['member']] if ref.get('member') else raw
    tracks,groups,lines,platforms,arcs={}, {}, {}, {}, {}
    row_candidates=defaultdict(list)
    pref_groups=defaultdict(set)
    matching=defaultdict(set)
    for pref,ja,cn,rank in GATEWAYS+HUBS:
        matching[pref].update([ja,cn])
    policy=None
    for mf in sorted((packdir/'manifests').glob('*.json')):
        data=json.loads(mf.read_bytes())
        if data['id'].endswith('-reserve'):continue
        for path,ref in data['files'].items():
            parts=path.split('/')
            if '/place-tables/official/' in path:
                pref=parts[-1][:2]
                for row in content(ref).get('rows',[]):
                    if row.get('kind')=='station' and row['name'].removesuffix('站').removesuffix('駅') in matching[pref]:
                        row_candidates[pref].append(row)
            elif '/geo2/' in path and parts[-2] in ('rail-groups','rail-lines','rail-platforms','rail-tracks','rail-arcs','visibility'):
                rows=content(ref)['records']
                if parts[-2]=='visibility':policy=rows[0]
                elif parts[-2]=='rail-lines':
                    for row in rows:
                        existing=lines.setdefault(row['id'],{**row,'tracks':set()})
                        existing['tracks'].update(t.lstrip('-') for t in row['tracks'])
                else:
                    table={'rail-groups':groups,'rail-platforms':platforms,'rail-tracks':tracks,'rail-arcs':arcs}[parts[-2]]
                    for row in rows:
                        table[row['id']]=row
                        if parts[-2]=='rail-platforms' and row.get('pref'):pref_groups[row['group']].add(str(row['pref']))
    framework = json.loads((Path(__file__).resolve().parents[1]/'data'/'region-framework.json').read_bytes())
    admin_nodes = {n['id']:n for n in framework['nationalManifest']['adminNodes']}
    stations=[]
    for i,(pref,ja,cn,rank) in enumerate(GATEWAYS+HUBS):
        candidates=[]
        for row in row_candidates[pref]:
            if row['name'].removesuffix('站').removesuffix('駅') not in [cn,ja]:continue
            geo=row.get('coordinates') or {}; x,y=geo.get('longitude'),geo.get('latitude')
            if x is None or y is None:continue
            for group in groups.values():
                if group['name']!=ja or (pref_groups[group['id']] and pref not in pref_groups[group['id']]):continue
                gx,gy=group['xy']
                d=math.hypot((gx-x)*math.cos(math.radians(y)),gy-y)*111195
                known=group['id'] in row.get('officialRail',{}).get('sourceGroupCodes',[])
                if known or d<=450:candidates.append((not known,d,row['id'],group['id'],row,x,y))
        if not candidates: raise ValueError('Missing official gate '+pref+' '+ja+' '+cn)
        _,dist,_,gid,row,x,y=min(candidates,key=lambda a:a[:4])
        admin = [admin_nodes[k]['name'] for k in row['adminPath'] if admin_nodes[k]['kind'] != 'country']
        name = ('那霸机场' if ja == '那覇空港' else cn) + '站'
        station={'id':row['id'],'group':gid,'name':name,'railAlias':ja,'admin':admin,'pref':pref,'rank':rank,'gateway':i<len(GATEWAYS),'xy':[round(x,5),round(y,5)]}
        aliases=sorted(set(row.get('officialRail',{}).get('sourceGroupCodes',[]))-{gid})
        if aliases:station['otherGroups']=aliases
        stations.append(station)
    by_line=defaultdict(list)
    for arc in arcs.values():by_line[arc['line']].append(arc)
    assigned=set()
    definitions=[]
    for r in policy['corridors']:
        if r['role']=='bullet' or r['name'] in CORRIDORS:
            label=r['name']
            if label.endswith('新幹線'):label=NAMES[label[:-3]]+'新干线'
            definitions.append((label,'shinkansen' if r['role']=='bullet' else 'trunk',set(r['tracks'])))
    for line in lines.values():
        if line['name'] in SUPPLEMENT.get(line['operator'],[]):
            definitions.append((line['name'],'trunk',line['tracks']))
    for name,op,ja,start,end in SPANS:
        lid=next(l['id']for l in lines.values() if l['operator']==op and l['name']==ja)
        definitions.append((name,'trunk',span_tracks(lid,start,end,by_line[lid],platforms)))
    corridors=[]
    blocked=set(policy['routeOnlyTracks'])
    group_ids={g:s['id']for s in stations for g in [s['group'],*s.get('otherGroups',[])]}
    for index,(name,kind,track_set) in enumerate(definitions):
        pending={t.lstrip('-')for t in track_set}-assigned-blocked
        # A corridor may contain several operators. Keep their native identities separable for personal edits.
        for line in sorted(lines.values(),key=lambda l:(-len(l['tracks'] & pending),l['id'])):
            used=line['tracks'] & pending
            if not used:continue
            paths=continuous_paths(used,tracks)
            pending-=used;assigned.update(used)
            if not paths:continue
            ids=sorted({group_ids[group] for arc in by_line[line['id']]
                if arc['tracks'] and all(t.lstrip('-') in used for t in arc['tracks'])
                for group in (platforms[arc['a']]['group'],platforms[arc['b']]['group']) if group in group_ids})
            corridors.append({'id':f'{index+1}-{line["id"]}','name':name,'kind':kind,'operator':line['operator'],'sourceLine':line['name'],'paths':paths,'stationIds':ids})
        if pending:raise ValueError('Unowned official geometry: '+str(sorted(pending)[:4]))
    return {'version':catalog['version'],'source':{'catalogSha256':hashlib.sha256(catalog_path.read_bytes()).hexdigest(),
        'tracks':len(assigned),'reference':'国土数值信息 N02 铁路（2025）与封版 geo2 可见走廊，站名及地点 ID 取同版正式地点表。'},'stations':stations,'corridors':corridors}


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('packdir',type=Path)
    parser.add_argument('output',type=Path)
    args=parser.parse_args()
    data=build(args.packdir)
    with args.output.open('w',encoding='utf-8',newline='\n') as output:
        output.write('// Generated by scripts/build-national-rail-skeleton.py from the sealed regional catalog.\nexport default {\n')
        for k in ('version','source','stations','corridors'):
            v=data[k]
            encode=lambda row:json.dumps(row,ensure_ascii=False,separators=(',',':'))
            text='[\n'+',\n'.join(encode(row)for row in v)+'\n]' if isinstance(v,list) else encode(v)
            output.write('  '+k+': '+text+',\n')
        output.write('};\n')
    print(f'{len(data["stations"])} stations, {len(data["corridors"])} corridor pieces, {args.output.stat().st_size} bytes')
