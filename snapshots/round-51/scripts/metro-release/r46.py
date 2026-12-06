"""Build SDQ20261206.1 in a checkout of the published SDQ20261130.1 metro pack."""
import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile

sys.dont_write_bytecode = True
from rebuild import Build, HERE, NATIONAL, encode, load, payload, save, sha

VERSION = 'SDQ20261206.1'
OLD = '802ff6af1214efbd84c577acf1a71d5b4bc243a0'
SOURCE_BASE = '174222a2bbf603b9d9f0f0ce5ccf985affbd2a89'
WORK = 'data/materials/japan-metro-places-SDQ20261130-v4.json'
ZIP_HASH = 'e19e391bfe1a81b5e45511f4eb0aec61a5409a50c073fdea2c9c43f62dff1932'
SOURCES = {
    '首都圈独立特色店_全20册8000条_精修定稿_v4_2.json':
        (5945468, '7e3acee2b600ada4b03b4fab481c1da80ffa25600651af5d445978d25054a507', 'items', 8000),
    '首都圈骨架与特色点位_全22册8597条_精修定稿_v4_2.json':
        (7088602, '25f2c078a2cde964a347d0f83f192ff3b635016a1bd40e5d1004910ce57d3884', 'items', 8597),
    '首都圈双轨点位底表分类校准补丁_唯一ID映射V3_1_全量净校准4963条_纯字段版_v4_2.json':
        (2173644, 'c8ab502f2609170b6108fcaed32f57e500c9ab97a7ec6e4aa2c9cf3f7356c9cc', 'pointPatches', 4963),
}
CLASS_FIELDS = ('classificationId', 'materialTypeId', 'type', 'displayType', 'categoryCode', 'typePathIds')

def read_zip(path):
    assert path.stat().st_size == 4932822 and sha(path.read_bytes()) == ZIP_HASH
    by_file = []
    with ZipFile(path) as bundle:
        for name,(size,digest,field,count) in SOURCES.items():
            raw = bundle.read(name)
            assert len(raw) == size and sha(raw) == digest, name
            data = json.loads(raw)[field]
            rows = {item['id']:item for item in data}
            assert len(rows) == len(data) == count, name
            by_file.append(rows)
    shops, places, classes = by_file
    assert shops.keys().isdisjoint(places) and classes.keys() <= shops.keys() | places.keys()
    return shops, places, classes

class Metro46(Build):
    def __init__(self, base, stage):
        self.base, self.stage = base, stage
        self.catalog = load(base/'catalog.json')
        self.metro = load(base/'manifests/metro.json')
        self.common = load(base/'manifests/common.json')
        self.files = self.metro['files']
        self.available = {**self.common['files'], **self.files}
        self.fragment = self.metro['nationalManifestFragment']
        self.spec = self.fragment['canonicalPlaces']
        self.modified, self.dropped = set(), set()
        self.counts = Counter()

    def prepare(self, bundle):
        assert self.metro['version'] == 'SDQ20261130.1'
        shops, places, classes = read_zip(bundle)
        items = shops | places
        self.original = {}
        for part in self.ordered(self.spec['parts']):
            for row in self.part(part)['rows']:
                self.counts['mainRows'] += 1
                if row['id'] in items:
                    assert row['id'] not in self.original
                    self.original[row['id']] = row
        # These 35 numbered places are introduced by the bundled work, not the regional catalog.
        bundled = json.loads(subprocess.check_output(['git','show',SOURCE_BASE+':'+WORK],cwd=HERE))
        author_only = {p['id']:p for p in bundled['places'] if p['id'] not in self.original}
        assert self.counts['mainRows'] == 536034 and len(self.original) == 16562
        assert len(author_only) == 35 and set(author_only) == items.keys()-self.original.keys()
        assert author_only.keys() & shops.keys() == {'0F0FE','0F0FH'}
        assert author_only.keys() & classes.keys() == {'0F0FH'}
        save(self.stage/'inputs.json',encode({'items':items,'classes':classes,'authorOnly':sorted(author_only)}))
        save(self.stage/'target-rows.json',encode(self.original | author_only))
        save(self.stage/'runtime/data/runtime/runtime.json',self.read('data/runtime/runtime.json'))
        save(self.stage/'search-input/metro-names.json',self.read('data/metro-names.json'))
        subprocess.run(['node',str(HERE/'r46-fields.mjs'),str(self.stage)],check=True)
        self.fields = load(self.stage/'r46-fields.json')
        # The activation compiler uses the original trigger and location metadata when it creates a new prefix.
        self.updated = {i:{**r,**self.fields[i]} for i,r in self.original.items()}
        self.counts.update(targets=len(items), classes=len(classes), authorOnly=len(author_only),
                           regionalClasses=len(self.original.keys()&classes.keys()), renamed=len(load(self.stage/'name-forms.json')))
        print('Prepared', dict(self.counts),flush=True)

    def patch_fields(self,row,fields):
        changed = False
        for key,value in fields.items():
            if value is None:
                if key in row:
                    del row[key]
                    changed = True
            elif row.get(key) != value:
                row[key] = value
                changed = True
        return changed

    def patch_copy(self,row):
        # Compact activation rows only contain matchable name fields. Archive names and prose stay out.
        body = self.fields.get(row['id'],{})
        fields = {k:body[k] for k in ('name','nameSurfaceVersion',*CLASS_FIELDS) if k in body and k in row}
        fields['originalName'] = None
        return self.patch_fields(row,fields)

    def patch_rows(self,parts,label):
        for desc in self.ordered(parts):
            doc = self.part(desc)
            dirty = False
            for row in doc['rows']:
                fields = self.fields.get(row['id'])
                if fields:
                    dirty = self.patch_fields(row,fields) or dirty
                    self.counts[label] += 1
            if dirty:
                self.write_doc(desc,doc,'rows')

    def geography(self):
        for desc in self.ordered(self.spec['geographicIndex']['parts']):
            doc = self.part(desc)
            dirty = False
            for node in doc['nodes']:
                fields = self.fields.get(node['id'])
                if not fields:
                    continue
                dirty = self.patch_fields(node,{k:v for k,v in fields.items() if k not in CLASS_FIELDS}) or dirty
                if 'peer' in node and 'type' in fields:
                    dirty = self.patch_fields(node['peer'],{k:fields[k] for k in CLASS_FIELDS if k in node['peer']}) or dirty
                self.counts['geographic'] += 1
            if dirty:
                self.write_doc(desc,doc,'nodes')

    def maps(self):
        for desc in self.fragment['regions'] + self.fragment['views']:
            path = NATIONAL + desc['mapPath']
            doc = payload(self.read(path))
            dirty = False
            for row in [*doc['mapAnchors'],*doc.get('transport',{}).get('railStations',[])]:
                if row['id'] in self.fields:
                    dirty = self.patch_fields(row,self.fields[row['id']]) or dirty
                    self.counts['anchorsAndStations'] += 1
                elif row.get('summary') and row.get('hasSummary') is not True:
                    row['hasSummary'] = dirty = True
            if dirty:
                raw = encode(doc)
                zipped = gzip.compress(raw,compresslevel=5,mtime=0)
                self.replacement(path,zipped)
                desc.update(bytes=len(zipped),jsonBytes=len(raw),sha256=sha(zipped))
        geoms = {NATIONAL+d['path']:d for d in self.spec['livingAreaGeometryIndex']['parts']}
        sites = {path:None for path in self.files if '/facility-site-geometries/' in path}
        for path,desc in {**geoms,**sites}.items():
            doc = payload(self.read(path))
            dirty = False
            for feature in doc['features']:
                fields = self.fields.get(feature['id'])
                if fields:
                    dirty = self.patch_fields(feature['properties'],{k:fields[k] for k in ('name','originalName','nameSurfaceVersion',*CLASS_FIELDS) if k in fields}) or dirty
                    self.counts['geometry'] += 1
            if dirty:
                if desc is None:
                    self.replacement(path,gzip.compress(encode(doc),compresslevel=5,mtime=0))
                else:
                    self.write_doc(desc,doc,'features')

    def release_metadata(self):
        notice = '首都圈更新 16,597 处地点的一句话介绍与译名，校准 4,963 处地点分类。'
        entry = {'version':VERSION,'title':'首都圈地点介绍、译名与分类更新','details':notice}
        return VERSION,'v20261206.1',self.metro['coverage'],notice,[entry,*self.metro['changelog']]

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('region_packs','bundle','scratch'):
        parser.add_argument(name,type=Path)
    args = parser.parse_args()
    if args.scratch.exists() and any(args.scratch.iterdir()):
        raise SystemExit('Choose an empty scratch directory.')
    build = Metro46(args.region_packs.resolve(),args.scratch.resolve())
    build.prepare(args.bundle)
    build.patch_rows(build.spec['parts'],'canonical')
    build.patch_rows(build.spec['catalogIndex']['parts'],'catalog')
    build.geography()
    for key in ('parts','stationParts'):
        build.patch_rows(build.spec['spatialIndex'][key],'spatial-'+key)
    build.patch_rows(build.spec['livingAreaIndex']['parts'],'livingAreas')
    build.maps()
    print('All place and map copies patched',dict(build.counts),flush=True)
    build.activation()
    build.search()
    report = build.publish()
    save(build.stage/'built-r46.json',encode({'counts':build.counts,**report}))
    print('Published local pack',report['contentSha256'],flush=True)

if __name__=='__main__':
    main()
