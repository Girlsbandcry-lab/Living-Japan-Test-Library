"""Collect the three real layouts on 8964 and report identities, density and selection.
Run: python scripts/capital-density-report.py
Use --input PATH to reanalyze existing scratch observations, --out PATH for a separate result.
"""

import argparse, os, subprocess, tempfile
import itertools, json, math
from pathlib import Path

root = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--input", type=Path)
parser.add_argument("--out", type=Path, default=root / "docs/轮次交接/assets/round27/P1")
args = parser.parse_args()
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=True)
collect = args.input is None
temporary = tempfile.TemporaryDirectory(prefix="living-japan-density-") if collect else None
tmp = Path(temporary.name) if temporary else args.input


def run_browser(layout, phase):
    env = dict(os.environ, R27_DENSITY_WORK=str(tmp))
    subprocess.run(
        [
            "node",
            str(root / "scripts/audit-capital-paint.cjs"),
            "after",
            str(out),
            "--matrix=" + layout,
            "--density=" + phase,
        ],
        cwd=root,
        env=env,
        check=True,
    )


if collect:
    for phase in ["all", "trace", "wide"]:
        for layout in ["desktop", "portrait", "mobile"]:
            if layout == "mobile" and phase == "wide":
                continue
            run_browser(layout, phase)
layouts = ["desktop", "portrait", "mobile"]
modes = ["schem", "map", "detail", "ultra"]
kinds = ["station", "area", "place", "stationDot", "placeDot"]
L = ["横版", "电脑竖版", "手机"]
M = ["1 动线", "2 舞台", "3 选材", "4 排摸"]
raw = {l: json.loads((tmp / f"round27-density-data-{l}.json").read_text("utf8")) for l in layouts}
assert all(len(x["frames"]) == 40 for x in raw.values())


def rectcut(a, b):
    c = (max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3]))
    return c if c[0] < c[2] and c[1] < c[3] else None


def subtract(a, b):
    c = rectcut(a, b)
    if not c:
        return [a]
    return [
        v
        for v in [
            (a[0], a[1], a[2], c[1]),
            (a[0], c[3], a[2], a[3]),
            (a[0], c[1], c[0], c[3]),
            (c[2], c[1], a[2], c[3]),
        ]
        if v[0] < v[2] and v[1] < v[3]
    ]


def amap(ff, buffer=(0, 0)):
    x, y = buffer

    def refs(r):
        return [
            r[0] - ff["width"] / 2,
            r[1] - ff["height"] / 2,
            r[2] - ff["width"] / 2,
            r[3] - ff["height"] / 2,
        ]

    r = refs(ff["clip"])
    r = [r[0] + x, r[1] + y, r[2] - x, r[3] - y]
    pieces = [r] if r[2] > r[0] and r[3] > r[1] else []
    for c in ff["controls"]:
        c = refs(c)
        c = [c[0] - x, c[1] - y, c[2] + x, c[3] + y]
        pieces = [v for a in pieces for v in subtract(a, c)]
    return pieces


def surface(pieces):
    return sum((p[2] - p[0]) * (p[3] - p[1]) for p in pieces)


def contains(pieces, x, y):
    return any(a - 1e-6 <= x <= c + 1e-6 and b - 1e-6 <= y <= d + 1e-6 for a, b, c, d in pieces)


def intersect_many(sets):
    pieces = sets[0]
    for group in sets[1:]:
        pieces = [c for a in pieces for b in group if (c := rectcut(a, b))]
    return pieces


def bytype(fr, sp):
    groups = [set() for _ in kinds]
    for k, id, n, wx, wy, x, y, sel in fr["points"]:
        if contains(sp, x - fr["width"] / 2, y - fr["height"] / 2):
            groups[kinds.index(k)].add(id)
    return groups


def metric(sets, show=False):
    u = set.union(*sets)
    i = set.intersection(*sets)
    return dict(
        n=[len(x) for x in sets],
        union=len(u),
        common=len(i),
        IoU=round(len(i) / len(u), 4) if u else None,
        retained=[round(len(i) / len(p), 4) if p else None for p in sets],
        **({"diff": sorted(u - i)} if show else {}),
    )


def fullcells(fr, pieces):
    if not pieces:
        return [], []
    xs = [v for r in pieces for v in (r[0], r[2])]
    ys = [v for r in pieces for v in (r[1], r[3])]
    s = fr["scale"]
    cx, cy = fr["center"]
    pitch = 2 * fr["pitch"]
    px = pitch * s
    boxes = []
    keys = []
    for i in range(math.floor((cx + min(xs) / s) / pitch), math.floor((cx + max(xs) / s) / pitch) + 1):
        for j in range(math.floor((cy + min(ys) / s) / pitch), math.floor((cy + max(ys) / s) / pitch) + 1):
            x = (i * pitch - cx) * s
            y = (j * pitch - cy) * s
            cell = [x, y, x + px, y + px]
            if abs(surface(intersect_many([[cell], pieces])) - px**2) < 0.0001:
                keys.append([i, j])
                boxes.append(cell)
    return boxes, keys


registry = {}
frames = []
comparisons = []
action = []
for l in layouts:
    x = raw[l]
    action += [dict(layout=l, **a) for a in x["actions"]]
    for fr in x["frames"]:
        sp = amap(fr)
        groups = bytype(fr, sp)
        area = surface(sp)
        for k, id, n, wx, wy, *_ in fr["points"]:
            if id not in registry:
                registry[id] = [n, round(wx, 5), round(wy, 5)]
        names = set.union(*groups[:3])
        frames.append(
            dict(
                layout=l,
                full=fr["full"],
                mode=fr["mode"],
                scale=fr["scale"],
                center=fr["center"],
                theme=fr["theme"],
                canvas=[fr["width"], fr["height"]],
                clip=fr["clip"],
                controls=fr["controls"],
                cssToHost=fr.get("hostScale"),
                areaPx2=round(area, 1),
                count=[len(s) for s in groups],
                named=len(names),
                per100k=round(100000 * len(names) / area, 2) if area else None,
                visibleIds=[sorted(s) for s in groups],
            )
        )
for idx in range(40):
    allfr = [raw[l]["frames"][idx] for l in layouts]
    fr = allfr[0]
    assert all(
        (v["full"], v["mode"], v["scale"]) == (fr["full"], fr["mode"], fr["scale"])
        and abs(v["center"][0] - fr["center"][0]) + abs(v["center"][1] - fr["center"][1]) < 1e-6
        for v in allfr
    )
    for axes in [[0, 1, 2], [0, 1], [0, 2], [1, 2]]:
        selected = [allfr[i] for i in axes]
        sp = intersect_many([amap(f) for f in selected])
        inside = [bytype(f, sp) for f in selected]
        named = [set.union(*g[:3]) for g in inside]
        un = set.union(*named)
        it = set.intersection(*named)
        groups = [metric([g[j] for g in inside]) for j in range(5)]
        buf = intersect_many([amap(f, (140, 36)) for f in selected])
        cells, coords = fullcells(fr, buf)
        strict = [bytype(f, cells) for f in selected]
        coreids = set.union(*(set(f["core"]) for f in selected))
        quotaids = set.union(*(set(f["allocated"]) for f in selected))
        strictCore = metric([(g[0] | g[2]) & coreids for g in strict], True)
        strictQuota = metric([g[2] & quotaids for g in strict], True) if fr["quota"] else None
        loose = intersect_many([amap(f, (20, 12)) for f in selected])
        inner = [bytype(f, loose) for f in selected]
        nin = [set.union(*g[:3]) for g in inner]
        sources = [set(f["sources"]) for f in selected]
        namedMissing = {
            id: [layouts[axes[j]] for j, g in enumerate(named) if id not in g] for id in sorted(un - it)
        }
        absent = {
            id: [layouts[axes[j]] for j, g in enumerate(named) if id not in g and id not in sources[j]]
            for id in namedMissing
        }
        absent = {id: v for id, v in absent.items() if v}
        comparisons.append(
            dict(
                layouts=[layouts[i] for i in axes],
                full=fr["full"],
                scale=fr["scale"],
                mode=fr["mode"],
                commonAreaPx2=round(surface(sp), 1),
                byType=groups,
                named=metric(named),
                interior20x12=metric(nin),
                strict=dict(
                    safeAreaPx2=round(surface(buf), 1),
                    parentCellWorld=2 * fr["pitch"],
                    cells=coords,
                    core=strictCore,
                    quotaNamed=strictQuota,
                ),
                missing=namedMissing,
                candidateSourceAbsent=absent,
            )
        )
v = {
    "host": "http://127.0.0.1:8964/",
    "outer": {l: raw[l]["viewport"] for l in layouts},
    "modules": {l: raw[l]["modules"] for l in layouts},
    "kinds": kinds,
    "registryFormat": ["目录名", "首次绘制的世界坐标X", "世界坐标Y"],
    "registry": dict(sorted(registry.items())),
    "frames": frames,
    "compare": comparisons,
    "realActions": action,
}

tri = [r for r in comparisons if len(r["layouts"]) == 3]


def fmt(c, n):
    return f"{c}/{n}（{100 * c / n:.1f}%）" if n else "无样本"


def frac(rows):
    return fmt(sum(r["named"]["common"] for r in rows), sum(r["named"]["union"] for r in rows))


def panel(v):
    return "全图" if v else "普通"


def checkact(a):
    if "target" not in a:
        return False
    t = a["target"]
    p = a.get("highlight") or {}
    return (
        a["feedback"]["id"] == t["id"]
        and t["name"] in a["feedback"]["titles"]
        and a.get("afterLocate", {}).get("id") == t["id"]
        and p.get("kind")
        and a.get("projected", {}).get("visible")
        and math.dist(p["local"], a["projected"]["local"]) <= 0.02
    )


lines = [
    "# 三种布局在同一地图中心实际显示了什么",
    "",
    "8964 实际宿主使用日间配色，在银座同一世界坐标 [613.5365, 457.1977] 完成 120 次画面采样。横版和电脑竖版使用 1360×850 浏览器，手机使用 390×844 触屏浏览器模拟。另做 18 次真实点选与地点卡定位。详见[逐镜编号及计数](三端同镜点位编号.json)。",
    "",
    "## 可见面积与内容比例",
    "",
    "以地图逻辑像素计量，扣除右栏、档位、书签、搜索框及其他地图避让矩形的并集，再按画面裁切范围计算。分类以实际绘制的图标或片区标题为准。每十万像素带名数包含车站、生活带和分类正圆。另附两种微点的数量。底图地名、线路文字和聚合数字牌不计入这项统计。",
    "",
    "|地图形态|布局|画布|无遮挡像素²最小～最大|带名数范围（四档、五倍率）|每十万像素带名数范围|",
    "|---|---|---:|---:|---:|---:|",
]
for full in [False, True]:
    for l in layouts:
        ff = [f for f in frames if f["layout"] == l and f["full"] == full]
        e = ff[0]
        lohi = lambda k: f"{min(f[k] for f in ff):,.0f}～{max(f[k] for f in ff):,.0f}"
        lines.append(
            f"|{panel(full)}|{L[layouts.index(l)]}|{e['canvas'][0]}×{e['canvas'][1]}|{lohi('areaPx2')}|{lohi('named')}|{min(f['per100k'] for f in ff):.1f}～{max(f['per100k'] for f in ff):.1f}|"
        )
lines += [
    "",
    "## 同一块无遮挡地面逐编号核对",
    "",
    "每格为三端均画出的具名对象数 / 至少一端画出的具名对象数。先把三端画布及控件换算到同一世界坐标，再逐点核对。分母仅纳入锚点落在三端无遮挡交集的对象。每个编号在每镜头各计一次。",
    "",
    "|地图形态|倍率|1 动线|2 舞台|3 选材|4 排摸|",
    "|---|---:|---:|---:|---:|---:|",
]
for full, scale in itertools.product([False, True], [0.45, 1, 4.5, 18, 72]):
    g = [r for r in tri if r["full"] == full and r["scale"] == scale]
    lines.append(
        "|"
        + panel(full)
        + "|"
        + str(scale)
        + "×|"
        + "|".join(f"{r['named']['common']}/{r['named']['union']}" for r in g)
        + "|"
    )
lines += [
    "",
    f"普通地图四档合计为 {frac([r for r in tri if not r['full']])}，全图为 {frac([r for r in tri if r['full']])}。同一编号在不同倍率和模式属于不同观察。逐镜数据也包含两两交集、分种类重合率及相对每一端的留存率。",
    "",
    "### 完整父格的严格复核",
    "",
    "按主审建议，把每张画布向内缩 140px（左右）和 36px（上下），把每个控件向外扩同样的距离，取共同可用空间。只采用完整落在其内的世界父格，边长为当前配额子格的两倍。核心含广域枢纽与程序定义的方位地标。四叉树地点按成功分配且实际带名的编号，普通街铺与聚合另计。",
    "",
    "|比较|有完整父格的镜头数 / 40|核心对象共同数 / 并集|配额带名共同数 / 并集|",
    "|---|---:|---:|---:|",
]
for ax in [layouts, layouts[:2], [layouts[0], layouts[2]], layouts[1:]]:
    rec = [r for r in comparisons if r["layouts"] == ax]
    c = [e["strict"]["core"] for e in rec]
    q = [e["strict"]["quotaNamed"] for e in rec if e["strict"]["quotaNamed"]]
    rr = lambda v: fmt(sum(e["common"] for e in v), sum(e["union"] for e in v))
    lines.append(
        "|"
        + "、".join(L[layouts.index(s)] for s in ax)
        + f"|{sum(bool(e['strict']['cells']) for e in rec)}/40|{rr(c)}|{rr(q)}|"
    )
lines += [
    "",
    "完整父格数为零时，该尺寸组合无法判定主审的 100% 核心与 95% 配额目标。逐编号数据列出普通无遮挡交集每一处差异所在的窗口，以及完整父格的位置。",
    "",
    "## 实际点选与卡片定位",
    "",
    "在 4.5×，点击或轻点模式按钮，再点击一个带名地点，读取当前地点卡片可见标题，然后点卡片定位，核对重绘后的高亮图标和投影坐标。手机使用触摸事件。普通地图和全图之间使用界面按钮切换。",
    "",
    "|布局|地图形态|模式|实际点到的对象|卡片标题|定位后高亮与编号|",
    "|---|---|---|---|---|---|",
]
for a in action:
    t = a.get("target", {})
    lines.append(
        f"|{L[layouts.index(a['layout'])]}|{panel(a['full'])}|{M[modes.index(a['mode'])]}|{t.get('name', '—')} {t.get('id', '')}|{'、'.join(a.get('feedback', {}).get('titles', [])) or '—'}|{'一致，在可视区' if checkact(a) else a.get('error') or a.get('locateError') or '待核'}|"
    )
lines += [
    "",
    f"点选、卡片标题、定位后编号和可见高亮四项同时符合 {sum(bool(checkact(a)) for a in action)}/{len(action)}。手机结论来自 Chrome 移动触屏模拟，未使用实体手机。",
    "",
]


lines += [
    "",
    "## 三个地点档单独看",
    "",
    "下表用五个倍率的带名数之和除以五个倍率无遮挡面积之和，单位为每十万地图逻辑像素；最后一列是三个布局在实际共同区域的相同编号数 / 并集。",
    "",
    "|地图|档位|横版密度|电脑竖版密度|手机密度|共同编号|",
    "|---|---|---:|---:|---:|---:|",
]
for full, mode in itertools.product([False, True], modes[1:]):
    aa = []
    for l in layouts:
        rows = [r for r in frames if r["layout"] == l and r["full"] == full and r["mode"] == mode]
        aa.append(round(100000 * sum(r["named"] for r in rows) / sum(r["areaPx2"] for r in rows), 1))
    rs = [r for r in tri if r["mode"] == mode and r["full"] == full]
    lines.append(
        "|" + panel(full) + "|" + M[modes.index(mode)] + "|" + "|".join(map(str, aa)) + "|" + frac(rs) + "|"
    )
td = {l: json.loads((tmp / f"round27-density-trace-{l}.json").read_text("utf8")) for l in layouts}
traces = []
evidence = []
for idx in range(3):
    ff = [td[l][idx] for l in layouts]
    fr = ff[0]
    area = intersect_many([amap(s) for s in ff])
    gg = [bytype(s, area) for s in ff]
    named = [g[2] for g in gg]
    diff = set.union(*named) - set.intersection(*named)
    eid = []
    for id in sorted(diff):
        values = []
        for l, g, s in zip(layouts, named, ff):
            calls = [r for i, r in s.get("traces", []) if i == id]
            values.append(
                "已画"
                if id in g
                else "贴字/图标试排失败"
                if "collision" in calls
                else "进入候选，未送试排"
                if id in s["sources"]
                else "候选无此编号"
            )
        where = next(p for f in ff for p in f["points"] if p[1] == id)
        eid.append(dict(id=id, name=where[2], statuses=values))
        if "贴字/图标试排失败" in values or "进入候选，未送试排" in values:
            evidence.append((fr["scale"], fr["mode"], where[2], id, *values))
    traces.append(dict(scale=fr["scale"], full=fr["full"], mode=fr["mode"], classifiedDifferences=eid))
allabs = sum(len(r["candidateSourceAbsent"]) for r in tri)
alldiff = sum(len(r["missing"]) for r in tri)
lines += [
    "",
    "## 为什么共同区域仍会换地点",
    "",
    f"逐镜把落选带名编号与该端实际收到的地点、地图锚点和车站候选复查。{alldiff} 次“某端已显示、另一端未显示”的不同编号观察中，缺图端找不到底层候选编号的有 {allabs} 次。普通窗口和全图各用相同的地点池规则和世界网格。某个地点有可能在不同窗口与不同的车站文字、片区标题、控件或先排入的同格地点竞争。再向内缩 20×12px，三端可核对的带名结果为 "
    + fmt(sum(r["interior20x12"]["common"] for r in tri), sum(r["interior20x12"]["union"] for r in tri))
    + "。",
    "",
    "在三组代表镜头逐个记录了分类圆图标是否送进摆字、摆字是否成功。下表为实际对象，其中“未送试排”只表达进入过底层候选但没走到分类圆标摆字；统计无法单独断定是同格排满、预留或其他前置环节。全部逐编号试排结果保存在证据文件。",
    "",
    "|倍率|档位|对象|横版|电脑竖版|手机|",
    "|---:|---|---|---|---|---|",
]
for scale in [1, 18, 0.45]:
    matches = [row for row in evidence if row[0] == scale]
    chosen = []
    for phrase in ["贴字/图标试排失败", "进入候选，未送试排"]:
        matched = next((row for row in matches if phrase in row and row not in chosen), None)
        if matched:
            chosen.append(matched)
    for row in chosen:
        lines.append(
            "|"
            + str(row[0])
            + "×|"
            + M[modes.index(row[1])]
            + "|"
            + row[2]
            + " "
            + row[3]
            + "|"
            + "|".join(row[4:])
            + "|"
        )
large = []
widesex = [tmp / f"round27-density-wide-{l}.json" for l in layouts[:2]]
if all(f.exists() for f in widesex):
    sets = [json.loads(p.read_text("utf8")) for p in widesex]
    lines += [
        "",
        "## 扩大工作窗后的正对照",
        "",
        "浏览器扩大至 2560×1600，使用酒馆工作窗自身的尺寸复原按钮恢复到可用最大尺寸。两端都开全图，继续比较银座同一中心。此项检验横版与电脑竖版，手机仍采用上表的实际尺寸。",
        "",
        "|倍率|档位|横版与电脑竖版画布|共同完整父格数|核心编号共同 / 并集|配额编号共同 / 并集|",
        "|---:|---|---|---:|---:|---:|",
    ]
    for aa, bb in zip(*sets):
        assert aa["mode"] == bb["mode"] and aa["center"] == bb["center"]
        safe = intersect_many([amap(f, (140, 36)) for f in [aa, bb]])
        cells, coords = fullcells(aa, safe)
        strict = [bytype(f, cells) for f in [aa, bb]]
        cores = set(aa["core"]) | set(bb["core"])
        qset = set(aa["allocated"]) | set(bb["allocated"])
        gc = metric([(g[2] | g[0]) & cores for g in strict], True)
        gq = metric([g[2] & qset for g in strict], True)
        examples = []
        for id in sorted(set(gc["diff"]) | set(gq["diff"])):
            p = next((p for f in [aa, bb] for p in f["points"] if p[1] == id), None)
            status = []
            for f, g in zip([aa, bb], strict):
                calls = [r for i, r in f.get("traces", []) if i == id]
                status.append(
                    "已画"
                    if id in g[2] | g[0]
                    else "试排失败"
                    if "collision" in calls
                    else "候选未送试排"
                    if id in f["sources"]
                    else "候选缺失"
                )
            examples.append(dict(id=id, name=p[2] if p else None, status=status))
        dims = "/".join(f"{f['width']}×{f['height']}" for f in [aa, bb])
        large.append(
            dict(
                scale=aa["scale"],
                mode=aa["mode"],
                sizes=dims,
                commonParents=coords,
                core=gc,
                quota=gq,
                mismatches=examples,
            )
        )
        lines.append(
            f"|{aa['scale']}×|{M[modes.index(aa['mode'])]}|{dims}|{len(coords)}|{fmt(gc['common'], gc['union'])}|{fmt(gq['common'], gq['union'])}|"
        )
    lines += [
        "",
        "各档分母均独立计算；未分配给四叉树的街巷普通店、聚合牌和无名微点均不进配额。大窗中每个不一致编号及该端的实排结果另存于编号文件的 largeWindow 段。",
        "",
    ]
v["traceCases"] = traces
v["largeWindow"] = large

obs = []
for full in [False, True]:
    for mode in modes[1:]:
        ff = [
            next(f for f in raw[l]["frames"] if f["full"] == full and f["mode"] == mode and f["scale"] == 1)
            for l in layouts
        ]
        sp = intersect_many([amap(f) for f in ff])
        gg = [bytype(f, sp) for f in ff]
        ids = sorted(set.union(*[set.union(*g[:3]) for g in gg]))
        obs.append(dict(full=full, scale=1, mode=mode, ids=ids))
obs.append(
    dict(
        large=True,
        full=True,
        scale=18,
        mode="detail",
        ids=sorted(set(k["id"] for e in large for k in e["mismatches"])),
    )
)
(tmp / "round27-density-observed.json").write_text(json.dumps(obs), "utf8")
if collect:
    for name in layouts:
        run_browser(name, "reason")

reason = {l: json.loads((tmp / f"round27-density-reason-{l}.json").read_text("utf8")) for l in layouts}
priority = []
detail = []
tables = []
for i in range(6):
    recs = [reason[l][i] for l in layouts]
    r = recs[0]
    keys = r["ids"]
    data = []
    sets = {k: [set(), set(), set()] for k in ["stationHub", "landmark", "area", "written", "favorite"]}
    allseen = [{} for _ in layouts]
    for id in keys:
        entries = []
        classes = set()
        labelBoxes = []
        for j, sample in enumerate(recs):
            feature = sample["features"].get(id) or {}
            classes.update(k for k in sets if feature.get(k))
            p = next((q for q in sample["painted"] if q[1] == id and q[0] in kinds[:3]), None)
            label = next((q for q in sample["labels"] if q[0] == id), None)
            if p and p[0] == "area":
                classes.add("area")
            src = next((p for p in sample["painted"] if p[1] == id), None)
            tr = [a["step"] for a in sample["decisions"] if a["id"] == id]
            mark = [b for a, b in sample["traces"] if a == id]
            textTrial = [b for a, b in sample["labelTraces"] if a == id]
            status = (
                "已画"
                if p
                else "单格连续三次拥挤"
                if "three-collisions" in tr
                else "子格或父格配额满"
                if "quota-full" in tr
                else "标签或圆标碰撞"
                if "collision" in mark or "collision" in tr or False in textTrial
                else "后档预留"
                if "reserved" in tr
                else "本端未送摆字"
            )
            if p:
                allseen[j][id] = p
            entries.append(
                dict(
                    painted=bool(p),
                    status=status,
                    features=feature,
                    quota=[a for a in sample["decisions"] if a["id"] == id],
                    labelTrials=textTrial,
                )
            )
            if label:
                labelBoxes.append(
                    [
                        label[k] - sample["width"] / 2 if k in [4, 6] else label[k] - sample["height"] / 2
                        for k in [4, 5, 6, 7]
                    ]
                )
        if not classes:
            continue
        for j, entry in enumerate(entries):
            if entry["painted"]:
                for k in classes:
                    sets[k][j].add(id)
        same = all(x["painted"] for x in entries)
        common = intersect_many([amap(x) for x in recs])
        allLabelsFit = bool(labelBoxes) and all(
            abs(surface(intersect_many([common, [box]])) - surface([box])) < 0.0001 for box in labelBoxes
        )
        rec = dict(
            id=id,
            name=registry[id][0],
            classes=sorted(classes),
            same=same,
            allObservedLabelBoxesFit=allLabelsFit,
            results=entries,
        )
        data.append(rec)
        if not same:
            detail.append((panel(r["full"]), r["mode"], rec))
    counts = {k: metric(g, True) for k, g in sets.items()}
    priority.append(dict(full=r["full"], scale=1, mode=r["mode"], kinds=counts, points=data))
    tables.append((r, counts))
v["priorityInNarrowCommonArea"] = priority
v["largeWindowRepeat"] = {l: reason[l][-1] for l in layouts[:2]}
lines += [
    "",
    "## 窄窗真实共同区域的重点对象",
    "",
    "在 1× 普通和全图实跑三个地点档。以下为横版、电脑竖版和手机共同显示的编号数 / 至少一端显示的编号数，圆心须在三端真实无遮挡交集内。车站使用广域枢纽规则，方位地标使用程序自身定义，另核生活带、实有独立正文和实有收藏。一个对象可同时计入多类。片区文字包括低透明度标题。",
    "",
    "|地图|档位|枢纽|方位地标|生活带|有稿|收藏|",
    "|---|---|---:|---:|---:|---:|---:|",
]
for r, c in tables:
    lines.append(
        "|"
        + panel(r["full"])
        + "|"
        + M[modes.index(r["mode"])]
        + "|"
        + "|".join(f"{v['common']}/{v['union']}" for v in c.values())
        + "|"
    )
lines += [
    "",
    "把所有已实绘的完整文字框也投到三端真实无遮挡交集，只保留这些实绘文字框在三端均有落字空间的重点对象。以下结果仍允许同格其他标记或文字碰撞。",
    "",
    "|地图形态|地点档|重点对象共同 / 并集|",
    "|---|---|---:|",
]
for r in priority:
    candidates = [p for p in r["points"] if p["allObservedLabelBoxesFit"]]
    lines.append(
        "|"
        + panel(r["full"])
        + "|"
        + M[modes.index(r["mode"])]
        + "|"
        + fmt(sum(p["same"] for p in candidates), len(candidates))
        + "|"
    )
lines += [
    "",
    "带名对象已出现却在另一端退位的全部重点编号、类别、世界网格编号、尝试过程和原始文字框是否完整适用于三端，见逐镜数据的 priorityInNarrowCommonArea。以下每种实测结果各列一个地点。",
    "",
    "|地图与模式|编号与名称|类型|横版|电脑竖版|手机|",
    "|---|---|---|---|---|---|",
]
seen = set()
names = {
    "stationHub": "枢纽",
    "landmark": "方位地标",
    "area": "生活带",
    "written": "有稿",
    "favorite": "收藏",
}
for panelName, mode, r in detail:
    sig = (tuple(r["classes"]), tuple(x["status"] for x in r["results"]))
    if sig in seen or len(seen) >= 10 and "stationHub" not in r["classes"]:
        continue
    seen.add(sig)
    lines.append(
        "|"
        + panelName
        + " "
        + M[modes.index(mode)]
        + "|"
        + r["name"]
        + " "
        + r["id"]
        + "|"
        + "、".join(names[c] for c in r["classes"])
        + "|"
        + "|".join(x["status"] for x in r["results"])
        + "|"
    )
lines += [
    "",
    "1× 配额子格的世界边长为 128，舞台 / 选材 / 排摸的每子格上限依次为 2 / 4 / 6；父格上限依次为 4 / 8 / 12。碰撞或空间不足会先使实际数量低于上限。三端各自的工作区、控件、最外圈候选和排字次序决定哪些对象占满这些位置。",
    "",
    "完整父格大窗样本中出现过的差异已另走一次相同中心和倍率。以下列出两个布局的真实筛选步骤。",
    "",
]
for l in layouts[:2]:
    for record in reason[l]:
        if not record.get("large"):
            continue
        for id in record["ids"]:
            decisions = [q for q in record["decisions"] if q["id"] == id]
            if not decisions:
                continue
            entry = next((q for q in decisions if q["step"] == "offered"), {})
            finished = decisions[-1]["step"]
            score = entry.get("rank", "—")
            child = entry.get("child", "—")
            parent = entry.get("parent", "—")
            lines.append(
                f"- {L[layouts.index(l)]}的 {registry.get(id, [id])[0]}（{id}）在 {record['scale']}× 最后记录为 {finished}，评分 {score}，子格 {child}，父格 {parent}。"
            )
lines += [
    "",
    "逐镜采样、追加路径及点选已分开记录；不同进入路径可能形成不同的先后排布。按工程内 scripts/capital-density-report.py 可在 8964 重新采集并生成这两份文件。",
    "",
]
(out / "三端同镜点位编号.json").write_text(
    json.dumps(v, ensure_ascii=False, separators=(",", ":")) + "\n", "utf8"
)
(out / "三端同镜点位密度与点选.md").write_text("\n".join(lines), "utf8")
