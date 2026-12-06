"""Read the candidate region files, compare every canonical row with Git and the 42-volume delivery."""
from base64 import b64decode
from collections import Counter, defaultdict
from functools import lru_cache
import gzip
import json
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

sys.dont_write_bytecode = True
from r46 import CLASS_FIELDS, HERE, NATIONAL, OLD, SOURCE_BASE, WORK, VERSION, read_zip
from rebuild import encode, load, payload, save, sha
from verify import check_manifests

def check_files(root, catalog, manifests):
    check_manifests(root,catalog,manifests)
    chunks = defaultdict(dict)
    for entry in catalog['packages']:
        manifest = manifests[entry['id']]
        assert entry['version'] == manifest['version']
        if entry['id'] != 'metro':
            prior = subprocess.check_output(['git','show',OLD+':region-packs/'+entry['manifestUrl']],cwd=root.parent)
            assert prior == (root/entry['manifestUrl']).read_bytes()
        assert {c['id']:c['bytes'] for c in manifest['chunks']} == {c['sha256']:c['bytes'] for c in entry['chunks']}
        assert {c['id'] for c in manifest['chunks']} == {f['chunkId'] for f in manifest['files'].values()}
        for path,reference in manifest['files'].items():
            chunks[reference['chunkId']][path] = (reference['bytes'],reference['sha256'])
    assert set(chunks) == {f.stem.removesuffix('.json') for f in (root/'chunks').glob('*.json.gz')}
    for cid,items in chunks.items():
        packed = (root/'chunks'/(cid+'.json.gz')).read_bytes()
        assert sha(packed) == cid
        real = payload(packed)['files']
        assert items.keys() == real.keys(),cid
        for name,want in items.items():
            raw = b64decode(real[name],validate=True)
            assert want == (len(raw),sha(raw)),name
    return len(chunks),sum(len(files) for files in chunks.values())

class Pack:
    def __init__(self,root,manifest,baseline=False):
        self.root,self.baseline = root,baseline
        self.files = manifest['files']
    @lru_cache(maxsize=8)
    def chunk(self,cid):
        file = self.root/'chunks'/(cid+'.json.gz')
        data = file.read_bytes() if file.exists() else subprocess.check_output(
            ['git','show',OLD+':region-packs/chunks/'+file.name],cwd=self.root.parent)
        assert sha(data)==cid
        return payload(data)['files']
    def read(self,path):
        entry = self.files[path]
        return b64decode(self.chunk(entry['chunkId'])[path])
    def parts(self,descs,field):
        for d in sorted(descs,key=lambda d:self.files[NATIONAL+d['path']]['chunkId']):
            raw = self.read(NATIONAL+d['path'])
            assert len(raw)==d['bytes'] and sha(raw)==d['sha256']
            rows = payload(raw)[field]
            if 'count' in d:
                assert len(rows)==d['count'],d['path']
            yield d['path'],rows

def norm(value):
    return ' '.join(unicodedata.normalize('NFKC',str(value or '').strip()).lower().split())

def expected_row(old,item,patch,nodes):
    result = dict(old)
    name = re.sub(r'〔(?:大带|小带)〕$','',item['surfaceName']).strip()
    result.update(name=name,summary=item['summary'].strip(),hasSummary=True)
    if old['name'] != name:
        result['nameSurfaceVersion'] = 1
    for candidate in (old.get('originalName'),item['originalName'],old['name']):
        if norm(candidate) not in ('','无','無','暂无',norm(name)):
            result['originalName'] = candidate if candidate==old.get('originalName') else candidate.strip()
            break
    else:
        result.pop('originalName',None)
    if patch:
        node=nodes[patch['typeId']]
        ancestry=[node['id']]
        while nodes[ancestry[0]].get('parentId'):
            ancestry.insert(0,nodes[ancestry[0]]['parentId'])
        result.update(classificationId=node['id'],materialTypeId=node['id'],type=node['name'],displayType=node['name'],
                      categoryCode=node['prefix'],typePathIds=['layer:'+node['layer'],*ancestry])
    return result

def verify(root,bundle,work):
    catalog=load(root/'catalog.json')
    manifests={f.stem:load(f) for f in (root/'manifests').glob('*.json')}
    metro=manifests['metro']
    assert catalog['version']=='v20261206.1' and metro['version']==VERSION and len(manifests)==10
    nchunks,nfiles=check_files(root,catalog,manifests)
    print('All 10 manifests, hashes and payloads verified',nchunks,nfiles,flush=True)
    baseline=json.loads(subprocess.check_output(['git','show',OLD+':region-packs/manifests/metro.json'],cwd=root.parent))
    old,new=Pack(root,baseline,True),Pack(root,metro)
    shops,points,patches=read_zip(bundle);items=shops|points
    nodes_json=subprocess.check_output(['node','--input-type=module','-e',
        "import {IN_PLACE_TAXONOMY_V3 as a,EX_PLACE_TAXONOMY_V3 as b} from './src/place-taxonomy-v3.js';console.log(JSON.stringify([...a,...b]))"],cwd=HERE.parent.parent)
    nodes={n['id']:n for n in json.loads(nodes_json)}
    spec=metro['nationalManifestFragment']['canonicalPlaces'];base_spec=baseline['nationalManifestFragment']['canonicalPlaces']
    masters={};seen=Counter();changed_names=set();mismatches=[];read_rows=0
    archive_keys={};archive_sources={}
    matching_fields=('name','originalName','searchAliases','conditionalTriggers','activationName','activationAliases',
                     'fullNames','chainBrand','chainBrandAliases','surfaceNeedsContext','originalNeedsContext','livingAreaRole','kind')
    assert [(d['path'],d['count']) for d in spec['parts']]==[(d['path'],d['count']) for d in base_spec['parts']]
    for path,rows in new.parts(spec['parts'],'rows'):
        originals=payload(old.read(NATIONAL+path))['rows']
        for a,b in zip(originals,rows,strict=True):
            i=a['id'];read_rows+=1
            if b.get('originalName'):
                archive_keys[i]=norm(b['originalName'])
                archive_sources[i]={key:b[key] for key in matching_fields if key in b}
            if i not in items:
                assert a==b,(i,'non-target record')
                continue
            assert i not in masters
            expected=expected_row(a,items[i],patches.get(i),nodes)
            assert expected==b,(i,'canonical',set(k for k in a.keys()|b.keys()|expected.keys() if expected.get(k)!=b.get(k)))
            masters[i]=b
            if a['name']!=b['name']:changed_names.add(i)
            if i in patches and patches[i]['type']!=b['type']:mismatches.append(i)
    assert read_rows==536034 and len(masters)==16562
    assert len(mismatches)==23 and all(masters[i]['type']=='跨河桥梁与高架桥' for i in mismatches)
    author_only=sorted(items.keys()-masters.keys())
    assert len(author_only)==35 and set(author_only)&patches.keys()=={'0F0FH'}
    baseline_work=json.loads(subprocess.check_output(['git','show',SOURCE_BASE+':'+WORK],cwd=HERE))
    assert set(author_only)<={r['id'] for r in baseline_work['places']}
    spatial_by_id=set()
    for name,parts in [('catalog',spec['catalogIndex']['parts']),('spatial',spec['spatialIndex']['parts']),
                       ('stations',spec['spatialIndex']['stationParts']),('livingAreas',spec['livingAreaIndex']['parts'])]:
        unique=set()
        for _,rows in new.parts(parts,'rows'):
            for row in rows:
                i=row['id']
                if i not in masters:continue
                canonical=masters[i]
                keys=['name','summary','hasSummary','originalName']
                if i in patches:keys.extend(CLASS_FIELDS)
                if i in changed_names:keys.append('nameSurfaceVersion')
                assert all(row.get(k)==canonical.get(k) and (k in row)==(k in canonical) for k in keys),(name,i)
                unique.add(i);seen[name]+=1
        if name=='catalog':assert unique==masters.keys()
        if name in ('spatial','stations'):spatial_by_id.update(unique)
    for _,rows in new.parts(spec['geographicIndex']['parts'],'nodes'):
        for row in rows:
            i=row['id']
            if i not in masters:continue
            master=masters[i]
            assert all(row.get(k)==master.get(k) for k in ('name','summary','hasSummary','originalName'))
            for k,v in row.get('peer',{}).items():
                if k in CLASS_FIELDS:assert v==master[k],('peer',i,k)
            seen['geographic']+=1
    assert seen['geographic']==len(masters)
    for desc in metro['nationalManifestFragment']['regions']+metro['nationalManifestFragment']['views']:
        doc=payload(new.read(NATIONAL+desc['mapPath']))
        for row in [*doc['mapAnchors'],*doc['transport'].get('railStations',[])]:
            i=row['id']
            if row.get('summary'):assert row['hasSummary'] is True
            if i in masters:
                keys=['name','summary','originalName']+list(CLASS_FIELDS if i in patches else ())
                assert all(row.get(k)==masters[i].get(k) for k in keys),(desc['mapPath'],i)
                seen['anchorsAndStations']+=1
    for path in new.files:
        if '/living-area-geometries/' not in path and '/facility-site-geometries/' not in path:continue
        for f in payload(new.read(path))['features']:
            i=f['id']
            if i in masters:
                keys=['name','originalName']+list(CLASS_FIELDS if i in patches else ())
                assert all(f['properties'].get(k)==masters[i].get(k) for k in keys),(path,i)
                seen['geometry']+=1
    print('Canonical and all data projections verified',dict(seen),flush=True)
    # Compare the delivered activation index to the previous independent term lists with only the
    # approved name substitutions. Fields which match a separately registered alias remain searchable.
    forms=load(work/'name-forms.json')
    assert set(forms)==changed_names
    old_terms=defaultdict(set);new_terms=defaultdict(set);archive_hits={}
    for pack,index,terms in [(old,base_spec,old_terms),(new,spec,new_terms)]:
        for _,rows in pack.parts(index['activationIndex']['parts'],'rows'):
            for row in rows:
                i=row['id']
                if pack is new:
                    assert 'originalName' not in row,('archived-name field',i)
                    if i in archive_keys and i not in archive_hits:
                        words=(word for field in ('lookupTerms','fullNames','activationAliases','conditionalTriggers','searchAliases')
                               for word in row.get(field,[]) if isinstance(word,str))
                        if any(norm(word)==archive_keys[i] for word in words):
                            archive_hits[i]=archive_sources[i]
                if i not in masters:continue
                terms[i].update(row['lookupTerms'])
                if pack is new:
                    assert row['name']==masters[i]['name'],('activation',i)
    for i in masters:
        expected=old_terms[i]
        if i in forms:expected=expected-set(forms[i]['remove'])|set(forms[i]['add'])
        assert expected==new_terms[i],('activation terms',i)
    save(work/'r46-archive-hits.json',encode(archive_hits))
    subprocess.run(['node',str(HERE/'r46-activation-origins.mjs'),str(work)],check=True)
    category_seen=set()
    for desc in spec['categorySearchIndex']['parts']:
        for item in payload(new.read(NATIONAL+desc['path']))['rows']:
            i,name,kind=item[:3]
            if i not in masters:continue
            row=masters[i]
            assert name==row['name'] and kind==(row.get('displayType') or row['type']),(i,'category')
            if i in patches:assert desc['typePathIds']==row['typePathIds']
            category_seen.add(i)
    assert category_seen==masters.keys()
    for idx in ('searchIndex','categorySearchIndex'):
        for desc in spec[idx]['parts']:
            data=new.read(NATIONAL+desc['path'])
            assert sha(data)==desc['sha256'] and data==(work/'search-fragments'/desc['path']).read_bytes()
    subprocess.run(['node','--max-old-space-size=6144',str(HERE/'build-search-index.mjs'),str(work),'--verify','--without-archive'],check=True)
    report={'version':VERSION,'base':OLD,'regionsVerified':10,'unchangedPacks':9,'chunks':nchunks,'filesWithinChunks':nfiles,
        'canonicalCount':read_rows,'v42Targets':len(items),'regionalTargets':len(masters),'regionalClasses':len(patches.keys()&masters.keys()),
        'worksOnly':author_only,'workOnlyShopIds':sorted(set(author_only)&shops.keys()),'workOnlyClassIds':sorted(set(author_only)&patches.keys()),
        'regionalNamesChanged':len(changed_names),'bridgeIds':sorted(mismatches),'views':dict(seen),'spatialUniqueIds':len(spatial_by_id),
        'activationTermSetsCompared':len(masters),'activationPublishedIds':sum(bool(terms) for terms in new_terms.values()),
        'categoryLookupIds':len(category_seen),'searchRecompiledWithoutArchivesAndMatched':True,
        'activationArchiveMetadataFields':0,'coincidentActivationKeys':load(work/'archive-origins.json'),
        'contentSha256':metro['contentSha256']}
    save(work/'verified-r46.json',encode(report))
    return report

if __name__=='__main__':
    if len(sys.argv)!=4:raise SystemExit('r46_verify.py REGION_PACKS V42_ZIP BUILD_SCRATCH')
    print(json.dumps(verify(*(Path(p).resolve() for p in sys.argv[1:])),ensure_ascii=False))
