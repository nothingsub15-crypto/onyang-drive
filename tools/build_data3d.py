#!/usr/bin/env python3
"""Round 6 rebuild of src/data.js roads/crossings for the 3D build.

Reads the frozen base map (src/data.js before this round -> tools/data_base_r5.js) for buildings, areas,
streams, rails, platforms, signals, busstops, pois, fill, plazas, landmarks, start (kept 1:1, unchanged),
and reads ../onyang-drive/data/osm_raw.json (OSM, ODbL) to rebuild ONLY `roads` (+ `roundabouts`,
`crossingLines`) with:
  - real width rules: width tag > lanes tag > adjacent same-name lanes (mode) > class/direction default
  - one-way / roundabout / tunnel / parking_aisle / alley / maxspeed / lanes fields
  - the 4 drivable tunnels (parking-aisle tunnels stay omitted)
  - footway=crossing line geometry (140)
Run: python3 tools/build_data3d.py
"""
import json, math, os, sys, collections, hashlib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RAW = os.path.join(ROOT, '..', 'onyang-drive', 'data', 'osm_raw.json')
OUT = os.path.join(ROOT, 'src', 'data.js')
BASE = os.path.join(HERE, 'data_base_r5.js')

S, W, N, E = 36.7705, 126.9800, 36.7980, 127.0125
LAT0 = (S + N) / 2.0
LON0 = (W + E) / 2.0
KX = 111320.0 * math.cos(math.radians(LAT0))
KY = 110540.0
XMIN, XMAX = (W - LON0) * KX, (E - LON0) * KX
YMIN, YMAX = (S - LAT0) * KY, (N - LAT0) * KY
CLIP_PAD = 90.0
CX0, CX1, CY0, CY1 = XMIN - CLIP_PAD, XMAX + CLIP_PAD, YMIN - CLIP_PAD, YMAX + CLIP_PAD


def proj(lat, lon):
    return ((lon - LON0) * KX, (lat - LAT0) * KY)


def r1(v):
    return round(v * 10) / 10.0


def dp(pts, tol):
    if len(pts) < 3:
        return pts[:]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    t2 = tol * tol
    while stack:
        i, j = stack.pop()
        ax, ay = pts[i]
        bx, by = pts[j]
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy
        md = -1.0
        mi = -1
        for k in range(i + 1, j):
            px, py = pts[k]
            if l2 < 1e-9:
                d2 = (px - ax) ** 2 + (py - ay) ** 2
            else:
                t = ((px - ax) * dx + (py - ay) * dy) / l2
                t = 0.0 if t < 0 else (1.0 if t > 1 else t)
                qx, qy = ax + t * dx, ay + t * dy
                d2 = (px - qx) ** 2 + (py - qy) ** 2
            if d2 > md:
                md, mi = d2, k
        if md > t2 and mi > 0:
            keep[mi] = True
            stack.append((i, mi))
            stack.append((mi, j))
    return [p for k, p in enumerate(pts) if keep[k]]


def clip_line_rect(pts, x0, y0, x1, y1):
    runs, cur = [], []
    for p in pts:
        if x0 <= p[0] <= x1 and y0 <= p[1] <= y1:
            cur.append(p)
        else:
            if len(cur) >= 2:
                runs.append(cur)
            cur = []
    if len(cur) >= 2:
        runs.append(cur)
    return runs


def clean_line(pts, tol, maxlen=24.0):
    out = []
    for p in pts:
        if not out or (p[0] - out[-1][0]) ** 2 + (p[1] - out[-1][1]) ** 2 > 0.16:
            out.append(p)
    if len(out) < 2:
        return None
    simp = dp(out, tol)
    dense = [simp[0]]
    for i in range(1, len(simp)):
        ax, ay = simp[i - 1]
        bx, by = simp[i]
        d = math.hypot(bx - ax, by - ay)
        if d > maxlen:
            k = int(math.ceil(d / maxlen))
            for j in range(1, k):
                dense.append((ax + (bx - ax) * j / k, ay + (by - ay) * j / k))
        dense.append(simp[i])
    return [(r1(p[0]), r1(p[1])) for p in dense]


def flat(pts):
    out = []
    for x, y in pts:
        out.append(x); out.append(y)
    return out


def num(v):
    try:
        return float(str(v).replace('m', '').split(';')[0].strip())
    except Exception:
        return None


ROAD_CLASSES = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
                'living_street', 'service', 'pedestrian', 'track', 'motorway_link', 'trunk_link',
                'primary_link', 'secondary_link', 'tertiary_link', 'road'}
SIDEWALK = {'primary': 2.6, 'primary_link': 1.5, 'secondary': 2.3, 'secondary_link': 1.4, 'tertiary': 2.1,
            'tertiary_link': 1.3, 'unclassified': 1.3, 'residential': 1.3, 'living_street': 0.9,
            'service': 0.0, 'pedestrian': 0.0, 'track': 0.0, 'road': 1.2}
ONEWAY_CLASSES = {'motorway', 'motorway_link'}

# round 6 defaults (metres). Two-way secondary/tertiary trimmed from 11.0/10.0 to realistic Onyang 2-lane streets;
# one-way defaults are 2 lanes (primary/secondary 7.2) and 1-2 lanes (tertiary 6.4); roundabout ring 7.0.
DEF_2W = {'motorway': 20.0, 'trunk': 20.0, 'primary': 20.0, 'primary_link': 7.0, 'trunk_link': 8.0,
          'motorway_link': 7.0, 'secondary': 8.0, 'secondary_link': 6.5, 'tertiary': 7.2, 'tertiary_link': 6.0,
          'unclassified': 6.5, 'residential': 6.5, 'living_street': 6.0, 'service': 3.6, 'pedestrian': 6.5,
          'track': 3.2, 'road': 6.0}
DEF_OW = {'motorway': 20.0, 'trunk': 20.0, 'primary': 7.2, 'primary_link': 7.0, 'trunk_link': 8.0,
          'motorway_link': 7.0, 'secondary': 7.2, 'secondary_link': 6.5, 'tertiary': 6.4, 'tertiary_link': 6.0,
          'unclassified': 6.0, 'residential': 5.4, 'living_street': 5.0, 'service': 3.2, 'pedestrian': 6.5,
          'track': 3.0, 'road': 5.5}
DEF_RING = 7.0
WIDTH_PK = 5.0       # parking aisle (two-way) — room for a stall row on both sides
WIDTH_ALLEY = 3.0
LANE_W = 3.2


def lane_width(lanes, oneway):
    return lanes * LANE_W + (0.8 if oneway else 1.4)


def main():
    base = json.loads(open(BASE, encoding='utf-8').read().split('window.ONYANG=', 1)[1].rstrip().rstrip(';'))
    raw = json.load(open(RAW, encoding='utf-8'))
    els = raw['elements']

    # ---------------- pass 1: road records from OSM ----------------
    recs = []
    for e in els:
        if e['type'] != 'way':
            continue
        t = e.get('tags', {})
        hw = t.get('highway')
        if hw not in ROAD_CLASSES:
            continue
        g = e.get('geometry') or []
        if len(g) < 2:
            continue
        pts = [proj(p['lat'], p['lon']) for p in g]
        # closed pedestrian / plaza areas are not roads (same rule as before -> left in base.plazas)
        if len(pts) >= 4 and abs(pts[0][0] - pts[-1][0]) < 1.0 and abs(pts[0][1] - pts[-1][1]) < 1.0 and (hw in ('pedestrian',) or t.get('area') == 'yes'):
            continue
        closed = len(pts) >= 4 and abs(pts[0][0] - pts[-1][0]) < 1.0 and abs(pts[0][1] - pts[-1][1]) < 1.0
        rk = t.get('junction') == 'roundabout'
        svc = t.get('service')
        pk = (hw == 'service' and svc == 'parking_aisle')
        al = (hw == 'service' and svc == 'alley')
        tunnel_tag = t.get('tunnel') not in (None, 'no')
        if tunnel_tag and pk:
            continue                      # underground parking aisles stay omitted (not a driving road)
        oneway = 0
        if t.get('oneway') in ('yes', '1', 'true'):
            oneway = 1
        elif t.get('oneway') == '-1':
            oneway = -1
        if rk:
            oneway = 1
        if oneway == 0 and hw in ONEWAY_CLASSES:
            oneway = 1
        lanes = num(t.get('lanes')) if t.get('lanes') else None
        if lanes is not None and not (1 <= lanes <= 8):
            lanes = None
        wt = None
        if t.get('width'):
            wv = num(t['width'])
            if wv and 1.5 <= wv <= 40:
                wt = wv
        ms = None
        if t.get('maxspeed'):
            mv = num(t['maxspeed'])
            if mv and 10 <= mv <= 130:
                ms = int(round(mv))
        recs.append({
            'id': e['id'], 'name': t.get('name', ''), 'hw': hw, 'oneway': oneway, 'lanes': lanes,
            'lanes_src': 'tag' if lanes else None, 'wt': wt, 'rk': rk, 'pk': pk, 'al': al, 'tn': tunnel_tag,
            'ms': ms, 'pts': pts, 'closed': closed, 'bridge': (t.get('bridge') not in (None, 'no') or t.get('man_made') == 'bridge'),
            'sidewalk': t.get('sidewalk'), 'raw': pts,
        })

    # ---------------- pass 2: adjacent same-name lanes (mode) ----------------
    def ends(r):
        return (r['pts'][0], r['pts'][-1])

    for r in recs:
        if r['lanes'] is not None or not r['name'] or r['hw'] in ('service', 'track', 'pedestrian', 'motorway', 'trunk'):
            continue
        e0, e1 = ends(r)
        same_dir, any_adj = [], []
        for o in recs:
            if o is r or o['name'] != r['name'] or o['lanes'] is None:
                continue
            o0, o1 = ends(o)
            d = min(math.hypot(e0[0] - o0[0], e0[1] - o0[1]), math.hypot(e0[0] - o1[0], e0[1] - o1[1]),
                    math.hypot(e1[0] - o0[0], e1[1] - o0[1]), math.hypot(e1[0] - o1[0], e1[1] - o1[1]))
            if d < 9.0:
                any_adj.append(int(o['lanes']))
                if (o['oneway'] != 0) == (r['oneway'] != 0):
                    same_dir.append(int(o['lanes']))
        pool = same_dir if same_dir else any_adj
        if pool:
            cnt = collections.Counter(pool)
            best = max(cnt.items(), key=lambda kv: (kv[1], -kv[0]))[0]
            r['lanes'] = float(best)
            r['lanes_src'] = 'adj'

    # ---------------- pass 3: widths, lanes, geometry ----------------
    roads = []
    ways_to_roads = {}
    for r in recs:
        hw = r['hw']; ow = r['oneway']
        if r['rk']:
            width = DEF_RING
        elif r['wt'] is not None:
            width = r['wt']
        elif r['lanes'] is not None:
            width = lane_width(r['lanes'], ow != 0)
        elif r['pk']:
            width = WIDTH_PK
        elif r['al']:
            width = WIDTH_ALLEY
        elif hw == 'service':
            width = DEF_OW['service'] if ow else DEF_2W['service']
        else:
            width = (DEF_OW if ow else DEF_2W).get(hw, 6.0)
        width = max(2.6, min(width, 30.0))
        # effective lane count for markings / traffic
        if r['lanes'] is not None:
            ln = int(round(r['lanes']))
        else:
            ln = max(1, int(round((width - (0.8 if ow else 1.4)) / LANE_W)))
        if ow == 0:
            ln = max(2, ln - (ln % 2)) if ln >= 2 else 2       # two-way: even total, at least 1 per direction
        sw = SIDEWALK.get(hw, 1.0)
        if hw == 'service' or hw == 'track' or r['tn'] or r['pk'] or r['al'] or r['rk']:
            sw = 0.0
        if r['bridge']:
            sw = min(sw, 0.9)
        pts = r['pts']
        if r['closed']:
            if r['rk']:
                pass                      # keep the closing point so the ring strip closes (roundabout loop)
            else:
                pts = pts[:-1]
        runs = clip_line_rect(pts, CX0, CY0, CX1, CY1)
        if not runs:
            continue
        for run in runs:
            cl = clean_line(run, 0.8)
            if not cl or len(cl) < 2:
                continue
            rec = {'n': r['name'], 'c': hw, 'w': r1(width), 'o': ow, 'b': 1 if r['bridge'] else 0, 'sw': r1(sw),
                   's': 1 if r['sidewalk'] not in (None, 'no', 'none') else 0, 'p': flat(cl), 'ln': ln}
            if r['rk']:
                rec['rk'] = 1
            if r['ms']:
                rec['ms'] = r['ms']
            if r['pk']:
                rec['pk'] = 1
            if r['al']:
                rec['al'] = 1
            if r['tn']:
                rec['tn'] = 1
            idx = len(roads)
            roads.append(rec)
            ways_to_roads.setdefault(r['id'], []).append(idx)

    # ---------------- roundabouts: group ring ways by centre, build ordered closed ring ----------------
    rb_ways = [r for r in recs if r['rk']]
    clusters = []
    for r in rb_ways:
        ps = r['raw'][:-1] if r['closed'] else r['raw']
        cx = sum(p[0] for p in ps) / len(ps); cy = sum(p[1] for p in ps) / len(ps)
        placed = False
        for c in clusters:
            if math.hypot(c['cx'] - cx, c['cy'] - cy) < 60:
                c['ways'].append(r); placed = True; break
        if not placed:
            clusters.append({'cx': cx, 'cy': cy, 'ways': [r]})
    roundabouts = []
    for c in clusters:
        allpts = []
        for r in c['ways']:
            ps = r['raw'][:-1] if r['closed'] else r['raw']
            allpts.extend(ps)
        # centre: mean of ring samples (dense equal spacing -> fair)
        cx = sum(p[0] for p in allpts) / len(allpts); cy = sum(p[1] for p in allpts) / len(allpts)
        radii = [math.hypot(p[0] - cx, p[1] - cy) for p in allpts]
        rc = sum(radii) / len(radii)
        ri = min(radii) - DEF_RING / 2 - 0.35
        ro = min(radii) + DEF_RING / 2 - 0.25
        # closed ring ordered by angle
        ordered = sorted(allpts, key=lambda p: math.atan2(p[1] - cy, p[0] - cx))
        # re-sample evenly around the circle at the measured radius (the 8 arcs are separate ways)
        ring = []
        for k in range(40):
            a = 2 * math.pi * k / 40
            ring.append(r1(cx + math.cos(a) * rc)); ring.append(r1(cy + math.sin(a) * rc))
        segs = []
        for r in c['ways']:
            segs.extend(ways_to_roads.get(r['id'], []))
        wtags = [s for s in segs]
        roundabouts.append({'x': r1(cx), 'y': r1(cy), 'rc': r1(rc), 'w': r1(DEF_RING), 'c': c['ways'][0]['hw'],
                            'ri': r1(ri), 'ro': r1(ro), 'segs': wtags, 'ring': ring})
    print('roundabouts:', [(rb['x'], rb['y'], rb['rc'], len(rb['segs'])) for rb in roundabouts])

    # ---------------- crossings (footway=crossing ways) ----------------
    crossing_lines = []
    for e in els:
        if e['type'] != 'way':
            continue
        t = e.get('tags', {})
        if not (t.get('highway') == 'footway' and t.get('footway') == 'crossing'):
            continue
        g = e.get('geometry') or []
        if len(g) < 2:
            continue
        pts = [proj(p['lat'], p['lon']) for p in g]
        runs = clip_line_rect(pts, CX0, CY0, CX1, CY1)
        for run in runs:
            cl = clean_line(run, 0.5)
            if not cl or len(cl) < 2:
                continue
            rec = {'p': flat(cl), 's': 1 if t.get('crossing') == 'traffic_signals' else 0}
            if t.get('crossing') == 'unmarked':
                rec['u'] = 1
            crossing_lines.append(rec)
    print('roads', len(roads), 'crossings lines', len(crossing_lines))

    # ---------------- stats ----------------
    def total_len(rs):
        L = 0.0
        for r in rs:
            p = r['p']
            for i in range(0, len(p) - 2, 2):
                L += math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1])
        return L
    print('total road length %.1f m' % total_len(roads), 'tunnel ways', sum(1 for r in roads if r.get('tn')),
          'parking aisles', sum(1 for r in roads if r.get('pk')), 'alleys', sum(1 for r in roads if r.get('al')),
          'roundabout segs', sum(1 for r in roads if r.get('rk')))

    out = dict(base)
    out['roads'] = roads
    out['roundabouts'] = roundabouts
    out['crossingLines'] = crossing_lines
    js = '/* OpenStreetMap data (c) OpenStreetMap contributors, ODbL. Area: Onyang-dong, Asan-si. */\n'
    js += 'window.ONYANG=' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n'
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(js)
    print('data.js bytes', len(js.encode('utf-8')))


if __name__ == '__main__':
    main()
