"""Rebuild SDQ20261130.1 from the published region-packs and the approved SDQ20261130 patch."""
import argparse
import base64
import copy
from collections import Counter, defaultdict
from functools import lru_cache
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import unicodedata

HERE = Path(__file__).resolve().parent
NATIONAL = 'data/national/'
VERSION = 'SDQ20261130.1'
PATCH_HASH = '898ba9443dced46248defe819ff1b63b934ab0f9870e8a83cc071ab77ae93e90'
SECTION_HASHES = {'reclassifications':'e54ff31184ca6f10da8785cfaaab5524ae8a34eaf45c8375b10d9f4cd0fdfcac',
    'hierarchyFixes':'a7dceded6e78bbf3a4fab97bc30be08ad225fff670cfc3bc73e61e360494598d',
    'renames':'5e2e6ab8d4671cf113d2f8bb2306f1d8cd5856e3ad66eff683ec98972b7d4d61'}
def encode(data,sort=False):
    return json.dumps(data,ensure_ascii=False,separators=(',',':'),sort_keys=sort).encode()
def sha(raw):
    return hashlib.sha256(raw).hexdigest()
def load(file):
    return json.loads(file.read_bytes())
def save(file,data):
    file.parent.mkdir(parents=True,exist_ok=True)
    file.write_bytes(data)
def payload(raw):
    return json.loads(gzip.decompress(raw) if raw.startswith(b'\x1f\x8b') else raw)
def unique(items):
    return list(dict.fromkeys(items))

class Build:
    def __init__(self,base,stage,patch_file):
        self.base,self.stage,self.patch_file=base,stage,patch_file
        self.catalog=load(base/'catalog.json')
        self.metro=load(base/'manifests/metro.json')
        self.common=load(base/'manifests/common.json')
        assert self.metro['version']=='SDQ20261126.3' and self.catalog['version']=='v20261126.3'
        assert sha(patch_file.read_bytes())==PATCH_HASH
        self.patch=load(patch_file)
        assert {k:sha(encode(self.patch[k],True)) for k in SECTION_HASHES}==SECTION_HASHES
        self.files=self.metro['files'];self.available={**self.common['files'],**self.files}
        self.fragment=self.metro['nationalManifestFragment'];self.spec=self.fragment['canonicalPlaces']
        self.modified=set();self.dropped=set()

    @lru_cache(maxsize=10)
    def chunk(self,identity):
        content=(self.base/'chunks'/(identity+'.json.gz')).read_bytes()
        assert sha(content)==identity,identity
        return payload(content)['files']

    def read(self,path):
        if path in self.modified:return (self.stage/'changed'/path).read_bytes()
        f=self.available[path]
        return base64.b64decode(self.chunk(f['chunkId'])[path])

    def ordered(self,parts):
        return sorted(parts,key=lambda d:self.available[NATIONAL+d['path']]['chunkId'])

    def part(self,d):
        return payload(self.read(NATIONAL+d['path']))

    def replacement(self,path,content):
        if self.available.get(path,{}).get('sha256')!=sha(content):
            save(self.stage/'changed'/path,content);self.modified.add(path)

    def write_doc(self,d,doc,field=None):
        raw=encode(doc); packed=gzip.compress(raw,compresslevel=5,mtime=0)
        self.replacement(NATIONAL+d['path'],packed)
        d.update(bytes=len(packed),jsonBytes=len(raw),sha256=sha(packed))
        if field and 'count' in d:d['count']=len(doc[field])

    def prepare(self):
        self.stage.mkdir(parents=True,exist_ok=True)
        patch=self.patch;hier=patch['hierarchyFixes']
        wanted=set(patch['reclassifications'])|set(patch['renames'])|set(hier)
        for v in hier.values():wanted.update([v['directParentId'],v['ultimateParentId'],v['reparentChildId']])
        rows={};coverage=Counter();kinds=Counter();admins=set();n=0
        shells=set(hier)
        for d in self.ordered(self.spec['parts']):
            for row in self.part(d)['rows']:
                n+=1;admins.add(row['adminNodeId']);kinds[row['kind']]+=1
                coverage['sourcePlaces' if row.get('source',{}).get('namespace')=='overture' else 'structurePlaces']+=1
                if row['id'] in wanted or shells.intersection(row.get('activationParentIds',[])):
                    rows[row['id']]=row
        assert n==536034 and not (wanted-set(rows)),(n,wanted-set(rows))
        save(self.stage/'target-rows.json',encode(rows))
        save(self.stage/'runtime/data/runtime/runtime.json',self.read('data/runtime/runtime.json'))
        save(self.stage/'search-input/metro-names.json',self.read('data/metro-names.json'))
        save(self.stage/'baseline-stats.json',encode({'rows':n,'kinds':kinds,'provenance':coverage,'admins':len(admins)}))
        subprocess.run(['node',str(HERE/'apply-rows.mjs'),str(self.stage),str(self.patch_file)],check=True)
        print('Prepared',n,'canonical rows and',len(rows),'affected row records.',flush=True)

    def build_rows(self):
        hierarchy=self.patch['hierarchyFixes'];self.original=load(self.stage/'target-rows.json')
        self.updated=load(self.stage/'patched-rows.json')
        taxonomy=load(self.stage/'taxonomy.json');new={v['id']:v for v in taxonomy}
        self.labels={c['id']:(c['name'],new[c['id']]['name']) for c in self.spec['categories']
                     if c['id'] in new and c['name']!=new[c['id']]['name']}
        self.spec['categories']=[c for c in self.spec['categories'] if c['id'].startswith('layer:')]+taxonomy
        # Nested shells and children can share an outer parent. Reconcile both endpoints once after applying every move.
        moved={**{k:v['ultimateParentId'] for k,v in hierarchy.items() if v['directParentId']!=v['ultimateParentId']},
               **{v['reparentChildId']:v['ultimateParentId'] for v in hierarchy.values()}}
        self.parents={}; self.added_parents={}
        for member,parent in moved.items():
            row=self.updated[member];old=self.original[member]
            before=[e['id'] for e in old.get('related',[]) if e['kind']=='within']
            after=[e['id'] for e in row.get('related',[]) if e['kind']=='within']
            assert parent in after,(member,parent,after)
            for prev in set(before)-set(after):
                oldparent=self.updated[prev]
                oldparent['related']=[e for e in oldparent['related'] if not(e['kind']=='contains' and e['id']==member)]
            outer=self.updated[parent]
            if not any(e['kind']=='contains' and e['id']==member for e in outer['related']):
                outer['related'].append({'id':member,'kind':'contains','membershipKind':'facility_member'})
        for id,row in self.updated.items():
            if row.get('activationParentIds'):
                row['activationParentIds']=unique(hierarchy[k]['ultimateParentId'] if k in hierarchy else k for k in row['activationParentIds'])
                row['activationParentIds']=[k for k in row['activationParentIds'] if k!=id]
        self.changed_fields={}
        for id,row in self.updated.items():
            self.relabel(row)
            old=self.original[id]
            diff={k:v for k,v in row.items() if v!=old.get(k)}
            if diff:self.changed_fields[id]=diff
        self.edge_delta=0;self.geo_edges=0; self.stats=Counter()
        self.child_delta={}
        for d in self.ordered(self.spec['parts']):
            doc=self.part(d);dirty=False
            for i,r in enumerate(doc['rows']):
                old=copy.copy(r)
                if r['id'] in self.updated:r=self.updated[r['id']]
                self.relabel(r)
                if r!=old:
                    dirty=True;doc['rows'][i]=r
                    self.changed_fields[r['id']]={k:v for k,v in r.items() if v!=old.get(k)}
                    self.edge_delta+=len(r.get('related',[]))-len(old.get('related',[]))
                    self.child_delta[r['id']]=sum(e['kind']=='contains' for e in r.get('related',[]))-sum(e['kind']=='contains' for e in old.get('related',[]))
                self.stats[r['kind']]+=1
            if dirty:self.write_doc(d,doc,'rows')
        self.spec['counts']['relatedEdges']+=self.edge_delta
        assert self.stats['facility']==17796 and self.stats['poi']==508855,self.stats
        for id,fix in hierarchy.items():
            child=fix['reparentChildId'];outer=fix['ultimateParentId']
            assert not any(e['kind']=='contains' for e in self.updated[id]['related'])
            assert sum(e['id']==child and e['kind']=='contains' for e in self.updated[outer]['related'])==1
            assert sum(e['id']==outer and e['kind']=='within' for e in self.updated[child]['related'])==1
            assert not any(e['id']==id and e['kind']=='within' for e in self.updated[child]['related'])
        print('Reconciled all detail files;',len(self.changed_fields),'effective row changes.',flush=True)

    def relabel(self,row):
        names=self.labels.get(row.get('classificationId') or row.get('materialTypeId'))
        if names:
            for k in ['type','displayType','subtype']:
                if row.get(k)==names[0]:row[k]=names[1]

    def patch_copy(self,row):
        fields=self.changed_fields.get(row.get('id'))
        if not fields:return False
        dirty=False
        for k,v in fields.items():
            if k!='related' and (k in row or k=='originalName' and row['id'] in self.patch['renames']) and row.get(k)!=v:
                row[k]=v;dirty=True
        return dirty

    def index_rows(self,section,field):
        for d in self.ordered(section):
            doc=self.part(d);dirty=False
            for r in doc[field]:dirty=self.patch_copy(r) or dirty
            if dirty:self.write_doc(d,doc,field)

    def geography(self):
        section=self.spec['geographicIndex']
        for d in self.ordered(section['parts']):
            doc=self.part(d);dirty=False
            for r in doc['nodes']:
                id=r['id'];fields=self.changed_fields.get(id,{})
                dirty=self.patch_copy(r) or dirty
                peer=r.get('peer')
                if peer:
                    for k in ('kind','type','typePathIds','materialTypeId'):
                        if k in fields and peer.get(k)!=fields[k]:peer[k]=fields[k];dirty=True
                if 'related' in fields:
                    master=self.updated[id]
                    prior={e['id']:e for e in r['parents']}
                    parents=[prior.get(e['id'],{'id':e['id'],'regionCode':self.updated[e['id']]['regionCode']}) if e['id'] not in prior else prior[e['id']]
                             for e in master['related'] if e['kind']=='within']
                    if parents!=r['parents']:
                        self.geo_edges+=len(parents)-len(r['parents']);r['parents']=parents;dirty=True
                    delta=self.child_delta[id]
                    if delta:r['childCount']+=delta;dirty=True
            if dirty:self.write_doc(d,doc,'nodes')
        section['counts']['directEdges']+=self.geo_edges

    def search(self):
        for d in [*self.spec['catalogIndex']['parts'],*self.spec['geographicIndex']['parts']]:
            path=NATIONAL+d['path'];save(self.stage/'runtime'/path,self.read(path))
        save(self.stage/'region-framework.json',(HERE.parent.parent/'data/region-framework.json').read_bytes())
        for m in [self.common,self.metro]:
            save(self.stage/'search-input'/(m['id']+'.json'),encode({k:m[k] for k in ['regionCodes','nationalManifestFragment']}))
        subprocess.run(['node','--max-old-space-size=6144',str(HERE/'build-search-index.mjs'),str(self.stage)],check=True)
        for key,file in [('searchIndex','search-index.json'),('categorySearchIndex','category-index.json')]:
            replacement=load(self.stage/file);new_paths={d['path'] for d in replacement['parts']}
            self.dropped.update(NATIONAL+d['path'] for d in self.spec[key]['parts'] if d['path'] not in new_paths)
            for d in replacement['parts']:
                self.replacement(NATIONAL+d['path'],(self.stage/'search-fragments'/d['path']).read_bytes())
            self.spec[key]=replacement

    def activation(self):
        group=self.spec['activationIndex'];forms=load(self.stage/'name-forms.json')
        desired=defaultdict(dict);templates={};stored=defaultdict(lambda:defaultdict(list))
        descriptors={d['prefix']:d for d in group['parts']}
        counts=Counter()
        for d in self.ordered(group['parts']):
            doc=self.part(d);rows=[];dirty=False
            for r in doc['rows']:
                id=r['id']
                counts['previousTerms']+=len(r['lookupTerms'])
                if id in forms:
                    templates.setdefault(id,copy.deepcopy(r))
                    stored[id][d['prefix']].extend(t for t in r['lookupTerms'] if t not in forms[id]['remove'])
                    counts['removedRows']+=1;counts['removedTerms']+=len(r['lookupTerms'])
                    dirty=True
                else:
                    dirty=self.patch_copy(r) or dirty;rows.append(r)
            if dirty:
                doc['rows']=rows;self.write_doc(d,doc,'rows')
        for id,vals in forms.items():
            src=self.updated[id]
            base=templates.get(id,{k:src[k] for k in ['id','name','nameSurfaceVersion','regionCode','adminNodeId','kind','activationParentIds'] if k in src})
            self.patch_copy(base);base['name']=src['name']
            base['fullNames']=unique([src['name'],*(t for t in base.get('fullNames',[]) if t not in vals['remove'])])
            for field in ['conditionalTriggers','activationAliases']:
                if field in base:base[field]=[t for t in base[field] if t not in vals['remove']]
            for term in vals['add']:
                prefix=unicodedata.normalize('NFKC',term).lower().translate({0x200b:None,0x200c:None,0x200d:None,0xfeff:None})[:2]
                stored[id][prefix].append(term)
            for prefix,terms in stored[id].items():
                if terms:desired[prefix][id]={**base,'lookupTerms':unique(terms)}
        for prefix,added in desired.items():
            d=descriptors.get(prefix)
            if d is None:
                d={'path':'canonical/activation/'+prefix.encode().hex()+'.json.gz','prefix':prefix,'count':0}
                assert NATIONAL+d['path'] not in self.files
                descriptors[prefix]=d;doc={'rows':[]}
            else:doc=self.part(d)
            doc['rows'].extend(added.values());doc['rows'].sort(key=lambda r:r['id'])
            counts['newTerms']+=sum(len(r['lookupTerms']) for r in added.values());counts['newRows']+=len(added)
            self.write_doc(d,doc,'rows')
        group['parts']=[d for key,d in sorted(descriptors.items()) if d['count']]
        self.dropped.update(NATIONAL+d['path'] for d in descriptors.values() if not d['count'])
        # The released SDQ20261126.3 names count is the sum of per-prefix record counts.
        group['counts'].update(names=sum(d['count'] for d in group['parts']),prefixes=len(group['parts']),
            lookupTerms=counts['previousTerms']+counts['newTerms']-counts['removedTerms'])
        print('Recomputed activation directory:',dict(counts),group['counts'],flush=True)

    def maps(self):
        def walk(obj):
            if isinstance(obj,list):
                dirty=False
                for val in obj:dirty=walk(val) or dirty
                return dirty
            if not isinstance(obj,dict):return False
            dirty=self.patch_copy(obj)
            for val in obj.values():
                if isinstance(val,(dict,list)):dirty=walk(val) or dirty
            return dirty
        for m in self.fragment['regions']+self.fragment['views']:
            path=NATIONAL+m['mapPath'];doc=payload(self.read(path))
            if walk(doc):
                raw=encode(doc);z=gzip.compress(raw,compresslevel=5,mtime=0)
                self.replacement(path,z);m.update(bytes=len(z),jsonBytes=len(raw),sha256=sha(z))
        for key in ['livingAreaGeometryIndex']:
            for d in self.ordered(self.spec[key]['parts']):
                doc=self.part(d);dirty=False
                for f in doc['features']:
                    id=f['id'];fields=self.changed_fields.get(id,{})
                    for k in ('name','originalName'):
                        if k in fields and f['properties'].get(k)!=fields[k]:f['properties'][k]=fields[k];dirty=True
                if dirty:self.write_doc(d,doc,'features')
        hierarchy=self.patch['hierarchyFixes']
        for path in self.files:
            if '/facility-site-geometries/' not in path:continue
            doc=payload(self.read(path));features=[];dirty=False
            for f in doc['features']:
                if f['id'] in hierarchy:dirty=True;continue
                diff=self.changed_fields.get(f['id'],{})
                for k in ['name','originalName']:
                    if k in diff and f['properties'].get(k)!=diff[k]:f['properties'][k]=diff[k];dirty=True
                features.append(f)
            if dirty:
                doc['features']=features
                self.replacement(path,gzip.compress(encode(doc),compresslevel=5,mtime=0))

    def release_metadata(self):
        stats=load(self.stage/'baseline-stats.json')
        coverage={**self.metro['coverage'],**stats['provenance'],'adminUnitCount':stats['admins'],
                  'facilityPlaces':17796,'poiPlaces':508855}
        coverage['description']='251 个行政区，共 536,034 个点位。527,362 个来源地点、8,672 个工程结构对象。现有设施 17,796 个，普通点位 508,855 个。'
        notice='首都圈点位分类与楼内归属更新，覆盖 251 个行政区。'
        log=[{'version':VERSION,'title':'首都圈分类与楼内归属','details':'18,623 个点位重新分类，596 处单子容器改为普通点位，84 个子点位名称补全所属场所。'}]
        return VERSION,'v20261130.1',coverage,notice,log

    def publish(self):
        from datetime import datetime, timezone
        stamp=datetime.now(timezone.utc).isoformat(timespec='seconds')
        version,catalog_version,coverage,notice,log=self.release_metadata()
        self.spec['version']=version
        previous=self.files
        groups=defaultdict(list)
        for path,f in previous.items():
            if path not in self.dropped:groups[f['chunkId']].append(path)
        changed_chunks={previous[p]['chunkId'] for p in self.modified|self.dropped if p in previous}
        files={k:v for k,v in previous.items() if k not in self.dropped}
        chunks={c['id']:c for c in self.metro['chunks'] if c['id'] not in changed_chunks}
        def write_group(paths):
            if not paths:return
            values={p:self.read(p) for p in sorted(paths)}
            blob=gzip.compress(encode({'schemaVersion':1,'files':{p:base64.b64encode(v).decode() for p,v in values.items()}}),compresslevel=6,mtime=0)
            cid=sha(blob);target=self.base/'chunks'/(cid+'.json.gz')
            if not target.exists():save(target,blob)
            chunks[cid]={'id':cid,'url':'../chunks/'+cid+'.json.gz','bytes':len(blob),'sha256':cid}
            for p,v in values.items():files[p]={'chunkId':cid,'bytes':len(v),'sha256':sha(v)}
        for group in sorted(changed_chunks):write_group(groups[group])
        pending=[];size=0
        for p in sorted(self.modified-set(previous)-self.dropped):
            n=(self.stage/'changed'/p).stat().st_size
            if pending and size+n>512*1024:write_group(pending);pending=[];size=0
            pending.append(p);size+=n
        write_group(pending)
        identities={k:{field:v[field] for field in ('bytes','sha256')} for k,v in sorted(files.items())}
        detail={k:v for k,v in identities.items() if k.startswith((NATIONAL+'canonical/rows/',NATIONAL+'canonical/points/'))}
        indexes={k:v for k,v in identities.items() if k not in detail}
        functional=copy.deepcopy(self.fragment);cs=functional['canonicalPlaces'];cs.pop('version',None);cs['geographicIndex'].pop('sourceVersion',None)
        idx_meta={k:v for k,v in cs.items() if k!='parts'}
        comps={k:{'version':version,'sha256':sha(encode({'files':entries,'metadata':meta})),
              'bytes':sum(f['bytes'] for f in entries.values()),'fileCount':len(entries)} for k,entries,meta in [('places',detail,{}),('indexes',indexes,idx_meta)]}
        contents=sha(encode({'files':identities,'fragment':functional,'dependencies':self.metro['dependencies']}))
        shared=dict(version=version,components=comps,contentSha256=contents,coverage=coverage,updatedAt=stamp,notice=notice,changelog=log)
        self.metro.update(shared,files=files,chunks=[chunks[k] for k in sorted(chunks)],nationalManifestFragment=self.fragment)
        save(self.base/'manifests/metro.json',encode(self.metro))
        entry=next(r for r in self.catalog['packages'] if r['id']=='metro')
        entry.update(shared,chunks=[{'sha256':c['sha256'],'bytes':c['bytes']} for c in self.metro['chunks']])
        own={c['sha256']:c['bytes'] for c in self.metro['chunks']}
        combined={c['sha256']:c['bytes'] for c in self.common['chunks']}|own
        entry.update(ownDownloadBytes=sum(own.values()),downloadBytes=sum(combined.values()))
        self.catalog.update(version=catalog_version,updatedAt=stamp,notice=notice,changelog=log,
               contentSha256=sha(encode({r['id']:r['contentSha256'] for r in sorted(self.catalog['packages'],key=lambda r:r['id'])})))
        save(self.base/'catalog.json',encode(self.catalog))
        referenced={c['sha256'] for man in (self.base/'manifests').glob('*.json') for c in load(man)['chunks']}
        for cid in changed_chunks-referenced:
            (self.base/'chunks'/(cid+'.json.gz')).unlink()
        return {'files':len(files),'metroChunks':len(chunks),'totalChunks':len(referenced),'changedFiles':len(self.modified),
           'obsoleteInternalFiles':len(self.dropped),'removedUnsharedChunks':len(changed_chunks-referenced),'coverage':coverage,'components':comps,'contentSha256':contents}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('region_packs',type=Path,help='Clean, disposable checkout of a5027916 region-packs')
    parser.add_argument('patch',type=Path)
    parser.add_argument('scratch',type=Path,help='An empty staging directory outside the checkout')
    args=parser.parse_args()
    if args.scratch.exists() and any(args.scratch.iterdir()):raise SystemExit('Choose an empty staging directory')
    b=Build(args.region_packs.resolve(),args.scratch.resolve(),args.patch.resolve())
    b.prepare();b.build_rows();b.index_rows(b.spec['catalogIndex']['parts'],'rows');b.geography();b.search()
    for k in ['parts','stationParts']:b.index_rows(b.spec['spatialIndex'][k],'rows')
    b.index_rows(b.spec['livingAreaIndex']['parts'],'rows');b.maps();b.activation()
    report=b.publish();save(b.stage/'build-report.json',encode(report))
    print(json.dumps(report,ensure_ascii=False))

if __name__=='__main__':main()
