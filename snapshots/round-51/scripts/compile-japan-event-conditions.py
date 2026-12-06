"""Regenerate the published Japanese festival condition data from its reviewed inputs."""

import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MATERIALS = ROOT / 'data' / 'materials'
RELEASE = MATERIALS / 'japan-ev-SDQ20261126.4.json'
REVIEW = Path(__file__).with_name('japan-event-review.json')


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def clean_words(values):
    return list(dict.fromkeys(value.strip() for value in values if value.strip()))


def compile_conditions(release, articles):
    categories = {row['id']: row for row in release['categories']}
    regions = {row['id'] for row in release['regions']} | {'jp', '@any'}
    groups = defaultdict(list)
    for fragment in release['fragments']:
        groups[categories[fragment['categoryId']]['name']].append(fragment)

    names = [row['name'] for row in articles]
    if len(articles) != 1005 or len(release['fragments']) != 1006 or set(names) != groups.keys() or len(names) != len(set(names)):
        raise ValueError('The review must match all 1,005 articles and 1,006 official fragments.')

    output = dict(schemaVersion=1, authorId=release['authorId'], workId=release['workId'],
                  version=release['version'], categories={}, fragments={})
    for item in articles:
        name = item['name']
        fragments = groups[name]
        terms, places = (clean_words(item[key]) for key in ('terms', 'places'))
        lead_days = item['lead']
        plan = item.get('planning') if not lead_days else None
        output['categories'][fragments[0]['categoryId']] = {'activationKeywords': terms}
        for fragment in fragments:
            body_digest = hashlib.sha256(fragment['body'].encode('utf-8')).hexdigest()
            if body_digest != item['bodySha256']:
                raise ValueError(f'{name}: the body has changed since the review.')
            change = {}
            region = item.get('regionFix')
            if region and region != fragment['regionId']:
                if region not in regions:
                    raise ValueError(f'{name}: unknown region {region}.')
                change['regionId'] = region
            dates = item.get('calendarFix', {})
            calendar = {**(fragment.get('calendar') or {}), **dates}
            if lead_days and not calendar.get('start'):
                raise ValueError(f'{name}: advance notice needs a calendar start.')
            if calendar.get('start'):
                change['calendar'] = {**dates, 'leadDays': lead_days, 'tailDays': 0}
                if fragment['id'] in ('FE3066SG2','FBGEI9UBB','F2M2OLQAM','F8V9XQ0GW'):
                    change['calendar']['additionalDates'] = []
                if fragment['id'] == 'FOSHD90XE':
                    change['calendar'].update(start=calendar['start'], end=calendar['end'])
                if lead_days:
                    change['eventPreview'] = {'placeNames': places}
                if item.get('timingNote'):
                    change.setdefault('eventPreview', {'placeNames': []})['timingNote'] = item['timingNote']
                if name.startswith('天皇诞生日') and name.endswith(('（平成版）', '（令和版）')):
                    change.setdefault('eventPreview', {'placeNames': []})['requiresYear'] = True
            if fragment['id'] in item.get('onsite', {}):
                change['conditions'] = item['onsite'][fragment['id']]
            if plan:
                change['eventPreview'] = {
                    'placeNames': plan['places'],
                    'planning': {key: value for key, value in plan.items() if key not in ('venueScopes', 'places')},
                }
                if plan.get('venueScopes'):
                    change['eventPreview']['venueScopes'] = plan['venueScopes']
            if item.get('venueScopes') and lead_days:
                scopes = item['venueScopes']
                if {anchor for scope in scopes for anchor in scope['anchors']} != set(places):
                    raise ValueError(f'{name}: the venue scope does not match the reviewed list of venues.')
                change['eventPreview']['venueScopes'] = scopes
            output['fragments'][fragment['id']] = change
    return output


def merge_review(release, articles):
    rules = compile_conditions(release, articles)
    categories = {c['id']: c for c in release['categories']}
    for key, change in rules['categories'].items():
        categories[key].update(change)
    cleared = 0
    for f in release['fragments']:
        for key, value in rules['fragments'][f['id']].items():
            if key in ('calendar', 'conditions'):
                f[key] = {**(f.get(key) or {}), **value}
            else:
                f[key] = value
        c = categories[f['categoryId']]
        while c.get('parentId'):
            c = categories[c['parentId']]
        if conversational_clock(f, c['name']) and f.get('conditions', {}).get('startTime'):
            f['conditions'].pop('startTime', None)
            f['conditions'].pop('endTime', None)
            cleared += 1
    return cleared


def conversational_clock(f, root):
    # Only independent chat topics. A season range or a graduation month is still enforced.
    if f.get('dateTrigger') or f.get('eventPreview', {}).get('placeNames'):
        return False
    name = f['title']
    if root.startswith('人生仪礼'):
        return not any(t in name for t in ('秀场', '成人歌舞秀', '生诞祭香槟塔'))
    if root.startswith('社会人职场'):
        return not any(t in name for t in ('商贸展', '工作始'))
    if root == '教育与校园生活':
        return any(t in name for t in ('引退式', '送别', '谢恩会', '聚餐', '恳亲', '交流聚会', '闲聊局', '聚会', '章鱼烧派对', '火锅局', '制服主题乐园出游', '毕业典礼', '入学式', '入园式', '卒园式', '迎新会', '新生对面式', '面谈', '入部', '新欢体验', '部室日常', '考前自习', '同室夜谈', '校外远足', '委员例会'))
    return name in ('推活本人不在生诞祭祭坛聚会', '剧本杀线下推理聚会', '网络社区同好线下聚会', 'TRPG线下跑团聚会',
                    '海滩蒙眼打西瓜聚会', '户外日归烧烤聚会', '胶片相机街拍交流会', '经典车友聚会', '散客五人制足球拼场局')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='Apply the reviewed conditions to the official material release.')
    args = parser.parse_args()
    release = read_json(RELEASE)
    cleared = merge_review(release, read_json(REVIEW))
    if args.write:
        RELEASE.write_text(json.dumps(release, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    elif release != read_json(RELEASE):
        parser.exit(1, 'Official event entries differ from the reviewed conditions.\n')
    print(f"{len(release['fragments'])} verified fragments, {cleared} social clock windows cleared")


if __name__ == '__main__':
    main()
