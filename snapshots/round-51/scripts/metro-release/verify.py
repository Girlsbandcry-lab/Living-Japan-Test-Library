"""Verify the finalized regional checkout, including every referenced chunk and all metro indexes."""
import argparse
import base64
from collections import Counter, defaultdict
from functools import lru_cache
import gzip
import json
from pathlib import Path
import subprocess
import sys
sys.dont_write_bytecode=True
from rebuild import HERE, NATIONAL, PATCH_HASH, SECTION_HASHES, VERSION, encode, load, payload, save, sha

def check_manifests(root,catalog,manifests):
    import copy
    for p in catalog['packages']:
        m=manifests[p['id']]
        own={c['sha256']:c['bytes'] for c in m['chunks']}
        assert all((root/'chunks'/(k+'.json.gz')).stat().st_size==n for k,n in own.items())
        combined=dict(own)
        for dep in m['dependencies']:combined.update({c['sha256']:c['bytes'] for c in manifests[dep]['chunks']})
        assert sum(own.values())==p['ownDownloadBytes'] and sum(combined.values())==p['downloadBytes']
    m=manifests['metro']
    identities={k:{f:e[f] for f in ('bytes','sha256')} for k,e in sorted(m['files'].items())}
    functional=copy.deepcopy(m['nationalManifestFragment']);spec=functional['canonicalPlaces']
    spec.pop('version',None);spec['geographicIndex'].pop('sourceVersion',None)
    assert sha(encode({'files':identities,'fragment':functional,'dependencies':m['dependencies']}))==m['contentSha256']
    details={k:v for k,v in identities.items() if k.startswith((NATIONAL+'canonical/rows/',NATIONAL+'canonical/points/'))}
    for key,section,meta in [('places',details,{}),('indexes',{k:v for k,v in identities.items() if k not in details},{k:v for k,v in spec.items() if k!='parts'})]:
        expected=m['components'][key]
        assert (len(section),sum(v['bytes'] for v in section.values()),sha(encode({'files':section,'metadata':meta})))==(expected['fileCount'],expected['bytes'],expected['sha256'])
    assert sha(encode({p['id']:p['contentSha256'] for p in sorted(catalog['packages'],key=lambda p:p['id'])}))==catalog['contentSha256']

def verify(root,patch_file,work):
    catalog=load(root/'catalog.json')
    manifests={p['id']:load(root/p['manifestUrl']) for p in catalog['packages']}
    check_manifests(root,catalog,manifests)
    m=manifests['metro'];f=m['files'];spec=m['nationalManifestFragment']['canonicalPlaces']
    assert sha(patch_file.read_bytes())==PATCH_HASH;patch=load(patch_file)
    assert {k:sha(encode(patch[k],True)) for k in SECTION_HASHES}==SECTION_HASHES
    assert m['version']==VERSION and catalog['version']=='v20261130.1'
    expected=defaultdict(dict);count=0
    for p in catalog['packages']:
        man=manifests[p['id']];assert p['contentSha256']==man['contentSha256'] and p['version']==man['version']
        for path,entry in man['files'].items():
            expected[entry['chunkId']][path]=(entry['bytes'],entry['sha256']);count+=1
        assert {r['sha256']:r['bytes'] for r in p['chunks']}=={r['id']:r['bytes'] for r in man['chunks']}
        assert {c['id'] for c in man['chunks']}=={e['chunkId'] for e in man['files'].values()}
        if p['id']!='metro':
            prior=subprocess.check_output(['git','-C',str(root.parent),'show','a5027916:region-packs/'+p['manifestUrl']])
            assert prior==(root/p['manifestUrl']).read_bytes(),p['id']
    assert set(expected)=={p.name.split('.')[0] for p in (root/'chunks').glob('*.json.gz')}
    @lru_cache(maxsize=6)
    def chunk(cid):
        b=(root/'chunks'/(cid+'.json.gz')).read_bytes();assert sha(b)==cid,cid
        return payload(b)['files']
    for cid,entries in expected.items():
        actual=chunk(cid)
        assert set(entries)==set(actual),(cid,len(entries),len(actual))
        for path,expected_value in entries.items():
            raw=base64.b64decode(actual[path],validate=True)
            assert (len(raw),sha(raw))==expected_value,path
    def read(path,desc=None):
        key=NATIONAL+path;entry=f[key]
        if desc:
            assert entry['bytes']==desc['bytes'] and entry['sha256']==desc['sha256'],path
        return payload(base64.b64decode(chunk(entry['chunkId'])[key]))
    def parts(descs,field):
        for d in sorted(descs,key=lambda v:f[NATIONAL+v['path']]['chunkId']):
            data=read(d['path'],d)[field]
            if 'count' in d:assert len(data)==d['count'],d['path']
            yield d,data
    old=load(work/'target-rows.json')
    checked={};kinds=Counter();coverage=Counter();regions=set();n=0;related=0
    track=set(old)|{'051XQ'}
    for _,rows in parts(spec['parts'],'rows'):
        for r in rows:
            id=r['id'];n+=1;kinds[r['kind']]+=1;regions.add(r['adminNodeId']);related+=len(r.get('related',[]))
            coverage['sourcePlaces' if r.get('source',{}).get('namespace')=='overture' else 'structurePlaces']+=1
            if id in track:checked[id]=r
    assert not track-set(checked) and n==536034 and len(regions)==251
    assert spec['counts']['relatedEdges']==related
    assert all(m['coverage'][k]==v for k,v in coverage.items())
    assert kinds['facility']==m['coverage']['facilityPlaces']==17796 and kinds['poi']==m['coverage']['poiPlaces']==508855
    for id,fix in patch['reclassifications'].items():
        r=checked[id];assert old[id]['classificationId']==fix['from']
        assert r['classificationId']==r['materialTypeId']==fix['to'] and r['type']==fix['type'] and r['typePathIds']==fix['typePathIds'],id
    for id,fix in patch['renames'].items():
        assert checked[id]['name']==fix['toName'] and old[id]['name']==fix['fromName'],id
        assert checked[id]['originalName']==(old[id].get('originalName') or fix['preserveOriginalName']),id
    for id,fix in patch['hierarchyFixes'].items():
        child=fix['reparentChildId'];outer=fix['ultimateParentId']
        assert old[id]['kind']=='facility' and checked[id]['kind']=='poi'
        assert not any(e['kind']=='contains' for e in checked[id]['related']),id
        assert sum(e['kind']=='within' and e['id']==outer for e in checked[child]['related'])==1
        assert not any(e['kind']=='within' and e['id']==id for e in checked[child]['related'])
        assert sum(e['kind']=='contains' and e['id']==child for e in checked[outer]['related'])==1
    compared=Counter()
    for family,desc in [('catalog',spec['catalogIndex']['parts']),('viewport',spec['spatialIndex']['parts']),
                        ('stations',spec['spatialIndex']['stationParts']),('livingAreas',spec['livingAreaIndex']['parts'])]:
        for _,rows in parts(desc,'rows'):
            compared[family]+=len(rows)
            for r in rows:
                if r['id'] not in checked:continue
                full=checked[r['id']]
                for k in ['kind','name','classificationId','materialTypeId','displayType','typePathIds','activationParentIds']:
                    if k in r:assert r[k]==full.get(k),(family,r['id'],k)
    for _,rows in parts(spec['geographicIndex']['parts'],'nodes'):
        compared['geographic']+=len(rows)
        for r in rows:
            id=r['id'];full=checked.get(id)
            if not full:continue
            assert r['name']==full['name'],('geographic',id)
            if 'peer' in r:
                for k in ['kind','materialTypeId','typePathIds']:
                    if k in r['peer']:assert r['peer'][k]==full.get(k),('peer',id,k)
            if id in patch['hierarchyFixes']:assert r['childCount']==0,id
            if id in old and full['related']!=old[id]['related']:
                assert {e['id'] for e in r['parents']}=={e['id'] for e in full['related'] if e['kind']=='within'},id
    found=set();actual_names=0
    for d,rows in parts(spec['activationIndex']['parts'],'rows'):
        compared['activationRows']+=len(rows)
        for r in rows:
            id=r['id'];actual_names+=len(r['lookupTerms'])
            if id in patch['renames']:
                assert r['name']==checked[id]['name']
                if r['name'] in r['lookupTerms']:found.add(id)
            if id in patch['hierarchyFixes']:assert r['kind']=='poi'
    assert found==set(patch['renames'])
    assert actual_names==spec['activationIndex']['counts']['lookupTerms'],(actual_names,spec['activationIndex']['counts'])
    assert compared['activationRows']==spec['activationIndex']['counts']['names']
    samples={i:{k:checked[i].get(k) for k in ['name','originalName','kind','materialTypeId','type']} for i in ['05ECR','05ECS','05ECT','0ABIK','051XQ']}
    assert samples['05ECS']['name']=='新宿御苑 日本庭园' and samples['0ABIK']['materialTypeId']=='in.complex-amenities.mall-building.shopping-mall'
    assert samples['051XQ']['type']=='高塔与摩天楼展望台',samples['051XQ']
    # Verify lookup payloads actually delivered in the candidate with an independent second pass through the owning search compiler.
    for group in ['searchIndex','categorySearchIndex']:
        for desc in spec[group]['parts']:
            path=desc['path'];raw=base64.b64decode(chunk(f[NATIONAL+path]['chunkId'])[NATIONAL+path])
            assert sha(raw)==desc['sha256'] and raw==(work/'search-fragments'/path).read_bytes(),path
    subprocess.run(['node','--max-old-space-size=6144',str(HERE/'build-search-index.mjs'),str(work),'--verify'],check=True)
    report={'baseline':'a5027916','version':VERSION,'inputSha256':PATCH_HASH,'sectionSha256':SECTION_HASHES,
        'manifestsVerified':len(manifests),'allReferencedChunks':len(expected),'manifestFileReferences':count,
        'metroFiles':len(f),'canonicalRows':n,'spatialAndLookupRowsRead':dict(compared),'coverage':m['coverage'],
        'checkedReclassifications':len(patch['reclassifications']),'checkedSingleChildShells':len(patch['hierarchyFixes']),
        'checkedRenames':len(patch['renames']),'lookupTerms':actual_names,'samples':samples}
    save(work/'verified-release.json',encode(report))
    return report

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('region_packs',type=Path);parser.add_argument('patch',type=Path);parser.add_argument('build_scratch',type=Path)
    args=parser.parse_args();print(json.dumps(verify(args.region_packs.resolve(),args.patch.resolve(),args.build_scratch.resolve()),ensure_ascii=False))
