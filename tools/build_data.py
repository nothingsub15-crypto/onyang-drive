#!/usr/bin/env python3
"""Process data/osm_raw.json (OpenStreetMap, ODbL) into src/data.js (window.ONYANG = {...}).
Local equirectangular projection, x east / y north in metres, origin at bbox centre."""
import json, math, os, re, sys, hashlib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RAW = os.path.join(ROOT, 'data', 'osm_raw.json')
OUT = os.path.join(ROOT, 'src', 'data.js')

S, W, N, E = 36.7705, 126.9800, 36.7980, 127.0125
LAT0 = (S + N) / 2.0
LON0 = (W + E) / 2.0
KX = 111320.0 * math.cos(math.radians(LAT0))   # metres per deg lon
KY = 110540.0                                   # metres per deg lat
XMIN, XMAX = (W - LON0) * KX, (E - LON0) * KX
YMIN, YMAX = (S - LAT0) * KY, (N - LAT0) * KY
CLIP_PAD = 90.0
CX0, CX1, CY0, CY1 = XMIN - CLIP_PAD, XMAX + CLIP_PAD, YMIN - CLIP_PAD, YMAX + CLIP_PAD


def proj(lat, lon):
    return ((lon - LON0) * KX, (lat - LAT0) * KY)


def r1(v):
    return round(v * 10) / 10.0


# ---------- geometry helpers ----------
def poly_area(pts):
    s = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        s += x1 * y2 - x2 * y1
    return s / 2.0


def poly_centroid(pts):
    a = poly_area(pts)
    if abs(a) < 1e-6:
        return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
    cx = cy = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        f = x1 * y2 - x2 * y1
        cx += (x1 + x2) * f
        cy += (y1 + y2) * f
    return (cx / (6 * a), cy / (6 * a))


def clip_poly_rect(pts, x0, y0, x1, y1):
    """Sutherland-Hodgman clip of polygon against axis-aligned rect."""
    def clip_edge(poly, inside, inter):
        out = []
        n = len(poly)
        if n == 0:
            return out
        for i in range(n):
            cur = poly[i]
            prev = poly[i - 1]
            ci, pi = inside(cur), inside(prev)
            if ci:
                if not pi:
                    out.append(inter(prev, cur))
                out.append(cur)
            elif pi:
                out.append(inter(prev, cur))
        return out
    def ix(xc):
        return lambda a, b: (xc, a[1] + (b[1] - a[1]) * (xc - a[0]) / (b[0] - a[0]) if b[0] != a[0] else a[1])
    def iy(yc):
        return lambda a, b: (a[0] + (b[0] - a[0]) * (yc - a[1]) / (b[1] - a[1]) if b[1] != a[1] else a[0], yc)
    p = pts
    p = clip_edge(p, lambda q: q[0] >= x0, ix(x0))
    p = clip_edge(p, lambda q: q[0] <= x1, ix(x1))
    p = clip_edge(p, lambda q: q[1] >= y0, iy(y0))
    p = clip_edge(p, lambda q: q[1] <= y1, iy(y1))
    return p


def clip_line_rect(pts, x0, y0, x1, y1):
    """Split polyline into runs inside rect (no interpolation at the crossing; the
    cut ends are dropped, padding covers it)."""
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


def dp(pts, tol):
    """Douglas-Peucker simplification."""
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


def clean_ring(pts, tol, dedupe=0.4, prec=1):
    # drop closing duplicate
    if len(pts) > 1 and abs(pts[0][0] - pts[-1][0]) < 1e-6 and abs(pts[0][1] - pts[-1][1]) < 1e-6:
        pts = pts[:-1]
    out = []
    for p in pts:
        if not out or (p[0] - out[-1][0]) ** 2 + (p[1] - out[-1][1]) ** 2 > dedupe * dedupe:
            out.append(p)
    if len(out) > 1 and (out[0][0] - out[-1][0]) ** 2 + (out[0][1] - out[-1][1]) ** 2 <= dedupe * dedupe:
        out.pop()
    if len(out) < 3:
        return None
    # simplify closed ring: split at farthest pair roughly -> DP on open list then close again
    simp = dp(out + [out[0]], tol)[:-1]
    if len(simp) < 3:
        return None
    # round & dedupe after rounding
    rr = []
    def rp(v):
        if prec <= 1:
            return r1(v)
        return round(v * 100) / 100.0
    for p in simp:
        q = (rp(p[0]), rp(p[1]))
        if not rr or q != rr[-1]:
            rr.append(q)
    if len(rr) > 1 and rr[0] == rr[-1]:
        rr.pop()
    if len(rr) < 3:
        return None
    return rr


def clean_line(pts, tol, maxlen=24.0):
    out = []
    for p in pts:
        if not out or (p[0] - out[-1][0]) ** 2 + (p[1] - out[-1][1]) ** 2 > 0.16:
            out.append(p)
    if len(out) < 2:
        return None
    simp = dp(out, tol)
    # densify long segments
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
    rr = [(r1(p[0]), r1(p[1])) for p in dense]
    return rr


def flat(pts):
    out = []
    for x, y in pts:
        out.append(x)
        out.append(y)
    return out


def h01(s):
    return int(hashlib.md5(str(s).encode()).hexdigest()[:8], 16) / 0xFFFFFFFF


def num(v):
    try:
        return float(str(v).replace('m', '').split(';')[0].strip())
    except Exception:
        return None


# ---------- load ----------
data = json.load(open(RAW, encoding='utf-8'))
els = data['elements']
by_id = {(e['type'], e['id']): e for e in els}


def way_pts(e):
    g = e.get('geometry') or []
    return [proj(p['lat'], p['lon']) for p in g]


def member_pts(m):
    g = m.get('geometry') or []
    return [proj(p['lat'], p['lon']) for p in g]


# ---------- relations multipolygon -> rings ----------
def relation_rings(rel):
    """Return list of (outer_pts, [inner_pts...]) grouped crudely: every outer member is one ring,
    inner members attach to nearest outer."""
    outers, inners = [], []
    for m in rel.get('members', []):
        if m.get('type') != 'way':
            continue
        g = member_pts(m)
        if len(g) < 2:
            continue
        role = m.get('role', 'outer')
        if role == 'inner':
            inners.append(g)
        else:
            outers.append(g)
    # join connected outers (endpoints equal)
    def join(segs):
        segs = [list(s) for s in segs]
        changed = True
        while changed and len(segs) > 1:
            changed = False
            for i in range(len(segs)):
                for j in range(len(segs)):
                    if i == j:
                        continue
                    a, b = segs[i], segs[j]
                    link = None
                    if math.hypot(a[-1][0] - b[0][0], a[-1][1] - b[0][1]) < 1.5:
                        link = (a + b[1:])
                    elif math.hypot(a[-1][0] - b[-1][0], a[-1][1] - b[-1][1]) < 1.5:
                        link = (a + b[::-1][1:])
                    elif math.hypot(a[0][0] - b[-1][0], a[0][1] - b[-1][1]) < 1.5:
                        link = (b + a[1:])
                    elif math.hypot(a[0][0] - b[0][0], a[0][1] - b[0][1]) < 1.5:
                        link = (b[::-1] + a[1:])
                    if link is not None:
                        segs[i] = link
                        segs.pop(j)
                        changed = True
                        break
                if changed:
                    break
        return segs
    outers = join(outers)
    inners = join(inners)
    res = []
    for o in outers:
        inn = []
        oc = poly_centroid(o[:-1] if len(o) > 2 else o)
        for innr in inners:
            ic = poly_centroid(innr[:-1] if len(innr) > 2 else innr)
            if math.hypot(oc[0] - ic[0], oc[1] - ic[1]) < 400:
                inn.append(innr)
        res.append((o, inn))
    return res


# ---------- roads ----------
ROAD_CLASSES = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
                'living_street', 'service', 'pedestrian', 'track', 'motorway_link', 'trunk_link',
                'primary_link', 'secondary_link', 'tertiary_link', 'road'}
WIDTHS = {'motorway': 20.0, 'trunk': 20.0, 'primary': 20.0, 'primary_link': 7.0, 'trunk_link': 8.0,
          'motorway_link': 7.0, 'secondary': 11.0, 'secondary_link': 6.5, 'tertiary': 10.0, 'tertiary_link': 6.0,
          'unclassified': 7.0, 'residential': 6.5, 'living_street': 6.0, 'service': 3.6, 'pedestrian': 6.5,
          'track': 3.2, 'road': 6.0}
SIDEWALK = {'primary': 2.6, 'primary_link': 1.5, 'secondary': 2.3, 'secondary_link': 1.4, 'tertiary': 2.1,
            'tertiary_link': 1.3, 'unclassified': 1.3, 'residential': 1.3, 'living_street': 0.9,
            'service': 0.0, 'pedestrian': 0.0, 'track': 0.0, 'road': 1.2}
ONEWAY_CLASSES = {'motorway', 'motorway_link'}

roads = []
plazas = []
road_names = {}
for e in els:
    if e['type'] != 'way':
        continue
    t = e.get('tags', {})
    hw = t.get('highway')
    if hw not in ROAD_CLASSES:
        continue
    pts = way_pts(e)
    if len(pts) < 2:
        continue
    # closed pedestrian / plaza ways are areas, not strips
    if len(pts) >= 4 and abs(pts[0][0] - pts[-1][0]) < 1.0 and abs(pts[0][1] - pts[-1][1]) < 1.0 and (hw in ('pedestrian',) or t.get('area') == 'yes'):
        ring = clean_ring(clip_poly_rect(pts, CX0, CY0, CX1, CY1), 0.8)
        if ring and abs(poly_area(ring)) > 20:
            cx, cy = poly_centroid(ring)
            plazas.append({'n': t.get('name', ''), 'p': flat(ring), 'x': r1(cx), 'y': r1(cy), 'a': round(abs(poly_area(ring)))})
        continue
    if len(pts) >= 4 and abs(pts[0][0] - pts[-1][0]) < 1.0 and abs(pts[0][1] - pts[-1][1]) < 1.0:
        pts = pts[:-1]  # closed loop like a roundabout: treat as loop line
    runs = clip_line_rect(pts, CX0, CY0, CX1, CY1)
    if not runs:
        continue
    width = None
    if t.get('width'):
        w = num(t['width'])
        if w and 1.5 <= w <= 40:
            width = w
    oneway = 0
    if t.get('oneway') in ('yes', '1', 'true'):
        oneway = 1
    elif t.get('oneway') == '-1':
        oneway = -1
    if t.get('junction') == 'roundabout':
        oneway = 1
    if oneway == 0 and hw in ONEWAY_CLASSES:
        oneway = 1
    lanes = num(t.get('lanes')) if t.get('lanes') else None
    if width is None:
        if lanes and 1 <= lanes <= 8:
            width = lanes * 3.2 + (0.8 if oneway else 1.4)
        else:
            width = WIDTHS[hw]
            if hw in ('primary', 'secondary', 'tertiary') and not oneway:
                width = max(width, 10.0)
    width = max(2.6, min(width, 30.0))
    sw = SIDEWALK.get(hw, 1.0)
    if hw == 'service' or hw == 'track':
        sw = 0.0
    bridge = 1 if (t.get('bridge') not in (None, 'no') or t.get('man_made') == 'bridge') else 0
    if bridge:
        sw = min(sw, 0.9)
    tunnel = 1 if t.get('tunnel') not in (None, 'no') else 0
    if tunnel:
        continue
    name = t.get('name', '')
    for run in runs:
        cl = clean_line(run, 0.8)
        if not cl or len(cl) < 2:
            continue
        roads.append({'n': name, 'c': hw, 'w': r1(width), 'o': oneway, 'b': bridge, 'sw': r1(sw),
                      's': 1 if t.get('sidewalk') not in (None, 'no', 'none') else 0,
                      'p': flat(cl)})
print('roads', len(roads), 'pts', sum(len(r['p']) // 2 for r in roads), 'plazas', len(plazas))

# ---------- buildings ----------
def b_kind(t):
    b = t.get('building', 'yes')
    return b


DEFAULT_H = {  # let floor-based default (metres) for kinds where no better rule applies
    'retail': 9.0, 'commercial': 9.0, 'office': 15.0, 'hotel': 18.0, 'school': 10.5, 'university': 13.5,
    'college': 12.0, 'hospital': 21.0, 'train_station': 9.0, 'industrial': 7.5, 'church': 7.5,
    'chapel': 7.5, 'cathedral': 10.0, 'temple': 6.0, 'garage': 3.0, 'garages': 3.0, 'shed': 2.8,
    'roof': 3.0, 'kiosk': 3.0, 'hut': 3.0, 'greenhouse': 3.2, 'warehouse': 7.0, 'civic': 10.5,
    'public': 10.5, 'government': 12.0, 'kindergarten': 7.5, 'police': 9.0, 'dormitory': 18.0,
}


def pick_floors(lo, hi, h):
    """Deterministic integer floor count in [lo, hi] from a 0..1 hash."""
    k = lo + int(h * (hi - lo + 0.9999))
    return lo if k < lo else (hi if k > hi else k)


def building_height(t, area, seed):
    """Return (metres, source): source 0 = height tag, 1 = building:levels tag (3 m/floor), 2 = Korean default estimate.
    Priority: height tag -> building:levels x 3 m -> realistic Korean building type / name / footprint defaults.
    All random choices are seeded by the OSM element id so rebuilding gives the same city."""
    hh = num(t.get('height')) if t.get('height') else None
    if hh and 2 <= hh <= 120:
        return hh, 0
    lv = num(t.get('building:levels')) if t.get('building:levels') else None
    if lv and 1 <= lv <= 45:
        return lv * 3.0, 1
    k = b_kind(t)
    name = t.get('name', '')
    r = h01(seed)
    # --- villas / row houses (빌라·다세대·연립): 4-5 floors ---
    if '빌라' in name or '맨션' in name or '빌라트' in name or k in ('terrace', 'residential'):
        return pick_floors(4, 5, h01(seed + 'v')) * 3.0, 2
    # --- apartments: 15-25 floors ---
    if '아파트' in name or k == 'apartments':
        return pick_floors(15, 25, h01(seed + 'ap')) * 3.0, 2
    # --- detached / multi-household houses: 1-2 floors, rarely 3 (with rooftop room) ---
    if k in ('house', 'detached', 'bungalow'):
        if r < 0.44:
            return 3.0, 2
        if r < 0.92:
            return 6.0, 2
        return 9.0, 2
    # --- name hints on building=yes and other kinds ---
    if '호텔' in name or k == 'hotel':
        return pick_floors(5, 10, h01(seed + 'ho')) * 3.0, 2
    if '병원' in name or '의원' in name or k == 'hospital':
        return pick_floors(5, 10, h01(seed + 'hp')) * 3.0, 2
    if '주차타워' in name:
        return pick_floors(4, 6, h01(seed + 'pt')) * 3.0, 2
    if '상가동' in name:
        return pick_floors(2, 3, h01(seed + 'sg')) * 3.0, 2
    if '교회' in name or k in ('church', 'chapel'):
        return pick_floors(2, 3, h01(seed + 'ch')) * 3.0, 2
    if '학교' in name or '초등' in name or '중학' in name or '고등' in name or k in ('school', 'kindergarten'):
        return pick_floors(3, 4, h01(seed + 'sc')) * 3.0, 2
    if k in ('university', 'college'):
        return pick_floors(3, 5, h01(seed + 'un')) * 3.0, 2
    if '도서관' in name:
        return pick_floors(2, 4, h01(seed + 'lb')) * 3.0, 2
    if '빌딩' in name or '타워' in name:
        return pick_floors(5, 9, h01(seed + 'bd')) * 3.0, 2
    # --- kind defaults ---
    if k in ('commercial', 'retail'):
        base = pick_floors(2, 4, h01(seed + 'cm'))
        if area > 1800:
            base = pick_floors(4, 6, h01(seed + 'cmb'))
        return base * 3.0, 2
    if k == 'office':
        return pick_floors(4, 8, h01(seed + 'of')) * 3.0, 2
    if k in ('public', 'government', 'civic', 'police', 'train_station'):
        return pick_floors(2, 4, h01(seed + 'pb')) * 3.0, 2
    if k == 'dormitory':
        return pick_floors(5, 8, h01(seed + 'dm')) * 3.0, 2
    if k in DEFAULT_H:
        return DEFAULT_H[k], 2
    # --- building=yes and anything else: by footprint area ---
    if area < 120:
        return pick_floors(1, 2, h01(seed + 'ya')) * 3.0, 2
    if area < 300:
        return 2.0 * 3.0, 2
    if area < 600:
        return pick_floors(2, 3, h01(seed + 'yb')) * 3.0, 2
    if area < 1200:
        return pick_floors(3, 4, h01(seed + 'yc')) * 3.0, 2
    if area < 2500:
        return pick_floors(3, 4, h01(seed + 'yd')) * 3.0, 2
    return pick_floors(4, 5, h01(seed + 'ye')) * 3.0, 2


buildings = []
b_seen = set()


def add_building(t, ring_w, seed):
    ring = clip_poly_rect(ring_w, CX0, CY0, CX1, CY1)
    if len(ring) < 3:
        return
    cr = clean_ring(ring, 0.5, prec=2)
    if not cr:
        return
    a = abs(poly_area(cr))
    if a < 4.0:
        return
    t2 = dict(t)
    t2['building'] = t.get('building') or 'yes'
    h, hsrc = building_height(t2, a, seed)
    cx, cy = poly_centroid(cr)
    rec = {'k': t2['building'], 'h': r1(h), 'ht': hsrc, 'p': flat(cr)}
    if t.get('name'):
        rec['n'] = t['name']
    for kk in ('amenity', 'shop', 'tourism'):
        if t.get(kk):
            rec[kk[0]] = t[kk]
    rec['x'] = r1(cx)
    rec['y'] = r1(cy)
    buildings.append(rec)


for e in els:
    if e['type'] == 'way':
        t = e.get('tags', {})
        if 'building' in t:
            g = e.get('geometry') or []
            if len(g) < 3:
                continue
            if e['id'] in b_seen:
                continue
            b_seen.add(e['id'])
            add_building(t, way_pts(e), str(e['id']))
    elif e['type'] == 'relation':
        t = e.get('tags', {})
        if 'building' in t:
            for o, inn in relation_rings(e):
                add_building(t, o, str(e['id']))
print('buildings', len(buildings), 'named', sum(1 for b in buildings if 'n' in b))

# ---------- areas ----------
areas = []
def area_type(t):
    if t.get('natural') == 'water' or t.get('waterway') == 'riverbank':
        return 'water'
    if t.get('amenity') == 'parking':
        return 'parking'
    if t.get('leisure') in ('park', 'garden', 'recreation_ground'):
        return 'park'
    if t.get('leisure') in ('pitch', 'sports_centre', 'stadium', 'track'):
        return 'pitch'
    if t.get('landuse') in ('grass', 'meadow', 'village_green', 'cemetery'):
        return 'green'
    if t.get('natural') in ('wood', 'scrub') or t.get('landuse') == 'forest':
        return 'wood'
    if t.get('leisure') == 'playground':
        return 'park'
    if t.get('landuse'):
        return 'lu:' + t['landuse']
    if t.get('amenity') in ('school', 'hospital', 'university', 'college', 'kindergarten', 'townhall',
                            'police', 'bus_station', 'place_of_worship', 'library', 'community_centre',
                            'courthouse', 'public_bath'):
        return 'inst'
    if t.get('tourism') in ('attraction', 'museum', 'hotel', 'motel'):
        return 'inst'
    if t.get('leisure'):
        return 'lu:leisure'
    return None


def add_area(t, rings, seed):
    ty = area_type(t)
    if not ty:
        return
    for ring_w in rings:
        ring = clip_poly_rect(ring_w, CX0, CY0, CX1, CY1)
        if len(ring) < 3:
            continue
        cr = clean_ring(ring, 0.8)
        if not cr:
            continue
        a = abs(poly_area(cr))
        if a < 25.0:
            continue
        rec = {'t': ty, 'p': flat(cr)}
        if t.get('name'):
            rec['n'] = t['name']
        cx, cy = poly_centroid(cr)
        rec['x'] = r1(cx)
        rec['y'] = r1(cy)
        rec['a'] = round(a)
        areas.append(rec)


for e in els:
    if e['type'] == 'way':
        t = e.get('tags', {})
        if 'building' in t:
            continue
        if area_type(t):
            g = e.get('geometry') or []
            if len(g) >= 3:
                add_area(t, [way_pts(e)], str(e['id']))
    elif e['type'] == 'relation':
        t = e.get('tags', {})
        if 'building' in t:
            continue
        if area_type(t):
            rings = [o for o, inn in relation_rings(e)]
            add_area(t, rings, str(e['id']))

# dedupe: area polygons that are essentially the same as a building? none
import collections
print('areas', len(areas), collections.Counter(a['t'] for a in areas).most_common())

# ---------- waterways (streams) ----------
streams = []
for e in els:
    if e['type'] == 'way':
        t = e.get('tags', {})
        ww = t.get('waterway')
        if ww in ('stream', 'river', 'ditch'):
            pts = way_pts(e)
            runs = clip_line_rect(pts, CX0, CY0, CX1, CY1)
            for run in runs:
                cl = clean_line(run, 1.0)
                if not cl or len(cl) < 2:
                    continue
                sd = h01(str(e['id']) + 'w')
                width = 9.0 if ww in ('stream', 'river') else 2.0
                if t.get('name') == '온천천':
                    width = 9.0
                if t.get('width'):
                    width = num(t['width']) or width
                streams.append({'n': t.get('name', ''), 'w': width, 'p': flat(cl)})
print('streams', len(streams), sum(len(s['p']) // 2 for s in streams))

# ---------- rail ----------
rails = []
platforms = []
for e in els:
    if e['type'] == 'way':
        t = e.get('tags', {})
        if t.get('railway') == 'rail':
            for run in clip_line_rect(way_pts(e), CX0, CY0, CX1, CY1):
                cl = clean_line(run, 0.8)
                if cl and len(cl) >= 2:
                    rails.append({'b': 1 if t.get('bridge') not in (None, 'no') else 0, 'p': flat(cl)})
        elif t.get('railway') == 'platform':
            add_a = None
            ring = clean_ring(clip_poly_rect(way_pts(e), CX0, CY0, CX1, CY1), 0.5)
            if ring:
                platforms.append({'p': flat(ring)})
print('rails', len(rails), 'platforms', len(platforms))

# ---------- nodes ----------
signals, crossings, busstops, lamps = [], [], [], []
for e in els:
    if e['type'] != 'node':
        continue
    t = e.get('tags', {})
    hw = t.get('highway')
    if hw == 'traffic_signals':
        signals.append([r1(proj(e['lat'], e['lon'])[0]), r1(proj(e['lat'], e['lon'])[1])])
    elif hw == 'crossing':
        x, y = proj(e['lat'], e['lon'])
        sig = 1 if t.get('crossing') == 'traffic_signals' else 0
        crossings.append([r1(x), r1(y), sig])
        if sig:
            signals.append([r1(x), r1(y)])
    elif hw == 'bus_stop':
        x, y = proj(e['lat'], e['lon'])
        busstops.append([r1(x), r1(y), t.get('name', '')])
    elif hw == 'street_lamp':
        x, y = proj(e['lat'], e['lon'])
        lamps.append([r1(x), r1(y)])
print('signals', len(signals), 'crossings', len(crossings), 'busstops', len(busstops), 'lamps', len(lamps))

# ---------- POIs ----------
pois = []
poi_seen = set()
for e in els:
    t = e.get('tags', {})
    n = t.get('name')
    if not n:
        continue
    cat = None
    kind = None
    for kk, tag in (('a', 'amenity'), ('s', 'shop'), ('t', 'tourism')):
        if t.get(tag):
            cat, kind = kk, t[tag]
            break
    if not cat:
        continue
    if cat == 'a' and kind in ('toilets', 'shelter', 'atm', 'charging_station', 'parking', 'bench', 'fountain',
                               'bus_station', 'drinking_water', 'waste_basket', 'bicycle_parking', 'shelter'):
        if kind in ('toilets', 'atm', 'parking'):
            pass
        else:
            continue
    key = (n, cat)
    if key in poi_seen:
        continue
    if e['type'] == 'node':
        x, y = proj(e['lat'], e['lon'])
    elif e['type'] == 'way':
        g = e.get('geometry') or []
        if len(g) < 3:
            continue
        pts = way_pts(e)
        x, y = poly_centroid(pts)
    else:
        b = e.get('bounds')
        if not b:
            continue
        x, y = proj((b['minlat'] + b['maxlat']) / 2, (b['minlon'] + b['maxlon']) / 2)
    if not (XMIN <= x <= XMAX and YMIN <= y <= YMAX):
        continue
    poi_seen.add(key)
    pois.append({'c': cat, 'k': kind, 'n': n, 'x': r1(x), 'y': r1(y)})
print('pois', len(pois))

# ---------- landmarks ----------
landmarks = {}
def find_node(cond):
    for e in els:
        if e['type'] == 'node':
            t = e.get('tags', {})
            if cond(t):
                x, y = proj(e['lat'], e['lon'])
                return [r1(x), r1(y), t.get('name', '')]
    return None

l = find_node(lambda t: t.get('railway') == 'station')
if l: landmarks['station'] = l
for key, nm in (('eouijeong', '어의정'), ('pocha', '포장마차골목'), ('oncheonjang', '온양온천장'),
                ('cityhall', '아산시청'), ('hyeondae', '현대병원'), ('jeil', '온양제일호텔'),
                ('museum', '온양민속박물관'), ('d2', '온양2동 행정복지센터')):
    l = find_node(lambda t, nm=nm: t.get('name') == nm)
    if l: landmarks[key] = l
# museum may be way
for e in els:
    if e['type'] == 'way':
        t = e.get('tags', {})
        if t.get('name') == '온양민속박물관' and 'building' in t:
            pts = way_pts(e); cx, cy = poly_centroid(pts)
            landmarks['museum'] = [r1(cx), r1(cy), '온양민속박물관']
        if t.get('name') == '온양전통시장' or t.get('name') == '온양온천시장':
            g = e.get('geometry')
            if g:
                cx, cy = poly_centroid(way_pts(e))
                landmarks.setdefault('market', [r1(cx), r1(cy), t['name']])
        if t.get('name') == '온양온천역광장':
            pts = way_pts(e); cx, cy = poly_centroid(pts)
            landmarks['plaza'] = [r1(cx), r1(cy), '온양온천역광장']
# road-side reach point for each landmark (nearest drivable road centre line)
for k, lm in list(landmarks.items()):
    bestr = None
    for r in roads:
        if r['c'] in ('service', 'track', 'pedestrian'):
            continue
        p = r['p']
        for i in range(0, len(p) - 2, 2):
            ax, ay, bx, by = p[i], p[i + 1], p[i + 2], p[i + 3]
            dx, dy = bx - ax, by - ay
            l2 = dx * dx + dy * dy
            if l2 < 1e-6:
                continue
            tt = max(0.0, min(1.0, ((lm[0] - ax) * dx + (lm[1] - ay) * dy) / l2))
            qx, qy = ax + tt * dx, ay + tt * dy
            d = math.hypot(qx - lm[0], qy - lm[1])
            if bestr is None or d < bestr[0]:
                bestr = (d, qx, qy)
    if bestr:
        landmarks[k] = [lm[0], lm[1], lm[2], r1(bestr[1]), r1(bestr[2])]
print('landmarks', landmarks)

# ---------- start point: nearest primary road point to station, facing east toward hot spring ----------
st = landmarks.get('station', [616, -409])
best = None
for r in roads:
    if r['c'] not in ('primary', 'secondary') or not r['n']:
        continue
    p = r['p']
    for i in range(0, len(p) - 2, 2):
        ax, ay, bx, by = p[i], p[i + 1], p[i + 2], p[i + 3]
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy
        if l2 < 1e-6:
            continue
        tt = ((st[0] - ax) * dx + (st[1] - ay) * dy) / l2
        tt = max(0.0, min(1.0, tt))
        qx, qy = ax + tt * dx, ay + tt * dy
        d = math.hypot(qx - st[0], qy - st[1])
        if best is None or d < best[0]:
            # direction: choose the travel direction that heads east (+x)
            sgn = 1.0 if dx >= 0 else -1.0
            if r['o'] == -1:
                sgn = -sgn
            hx, hy = dx * sgn, dy * sgn
            best = (d, qx, qy, hx, hy, r['n'])
d, qx, qy, hx, hy, rn = best
hl = math.hypot(hx, hy) or 1.0
hx, hy = hx / hl, hy / hl
yaw = math.atan2(hx, hy)  # heading angle clockwise from north
# offset slightly to the right-hand lane
rx, ry = hy, -hx   # right vector for heading (hx,hy): (hy,-hx)
start = {'x': r1(qx + rx * 1.8), 'y': r1(qy + ry * 1.8), 'a': round(yaw, 4), 'road': rn}
print('start', start, 'dist to station', round(d, 1))

# ---------- approximate infill buildings (지도에 없는 집 채우기) ----------
def point_in_poly_pts(x, y, pts):
    inside = False
    n = len(pts)
    j = n - 1
    for i in range(n):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


def pairs(flat):
    return [(flat[i], flat[i + 1]) for i in range(0, len(flat), 2)]


class SGrid:
    def __init__(self, cell):
        self.cell = cell
        self.d = {}

    def _k(self, x, y):
        return (math.floor(x / self.cell), math.floor(y / self.cell))

    def add_box(self, item, x0, y0, x1, y1):
        for ix in range(math.floor(x0 / self.cell), math.floor(x1 / self.cell) + 1):
            for iy in range(math.floor(y0 / self.cell), math.floor(y1 / self.cell) + 1):
                self.d.setdefault((ix, iy), []).append(item)

    def at(self, x, y):
        return self.d.get(self._k(x, y), [])


def dist_seg(px, py, x1, y1, x2, y2):
    dx, dy = x2 - x1, y2 - y1
    l2 = dx * dx + dy * dy
    t = 0.0 if l2 < 1e-9 else max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / l2))
    return math.hypot(px - (x1 + dx * t), py - (y1 + dy * t))


def h1(x, y, seed):
    return h01('%.1f,%.1f,%s' % (x, y, seed))


EX_TYPES = ('park', 'wood', 'green', 'pitch', 'parking', 'water', 'inst', 'ped')
ex_grid = SGrid(80.0)
for ar in areas:
    if ar['t'] in EX_TYPES:
        pts = pairs(ar['p'])
        xs = [q[0] for q in pts]
        ys = [q[1] for q in pts]
        ex_grid.add_box(('area', pts), min(xs), min(ys), max(xs), max(ys))
for pl in plazas:
    pts = pairs(pl['p'])
    xs = [q[0] for q in pts]
    ys = [q[1] for q in pts]
    ex_grid.add_box(('area', pts), min(xs), min(ys), max(xs), max(ys))

rseg_grid = SGrid(40.0)   # road segments with clearance limit (for validation)
rseg_all = []
for ri, r in enumerate(roads):
    lim = r['w'] / 2 + r['sw'] + (1.5 if r['c'] == 'track' else 3.0)   # tracks are drivable in the game too: keep fill off them
    p = r['p']
    for i in range(0, len(p) - 2, 2):
        seg = (p[i], p[i + 1], p[i + 2], p[i + 3], lim, ri)
        rseg_all.append(seg)
        rseg_grid.add_box(seg, min(seg[0], seg[2]) - lim, min(seg[1], seg[3]) - lim, max(seg[0], seg[2]) + lim, max(seg[1], seg[3]) + lim)

realb_grid = SGrid(60.0)
realb_list = []
for b in buildings:
    pts = pairs(b['p'])
    xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
    box = (min(xs), min(ys), max(xs), max(ys))
    realb_list.append(box)
    realb_grid.add_box(box, box[0] - 140, box[1] - 140, box[2] + 140, box[3] + 140)

water_segs = []
wseg_grid = SGrid(60.0)
for st in streams:
    p = st['p']
    lim = st['w'] / 2 + 6.0
    for i in range(0, len(p) - 2, 2):
        seg = (p[i], p[i + 1], p[i + 2], p[i + 3], lim)
        water_segs.append(seg)
        wseg_grid.add_box(seg, min(seg[0], seg[2]) - lim, min(seg[1], seg[3]) - lim, max(seg[0], seg[2]) + lim, max(seg[1], seg[3]) + lim)
for ar in areas:
    if ar['t'] == 'water':
        pts = pairs(ar['p'])
        xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
        wseg_grid.add_box(('wpoly', pts), min(xs) - 6, min(ys) - 6, max(xs) + 6, max(ys) + 6)
rail_segs = []
rrail_grid = SGrid(60.0)
for rr in rails:
    p = rr['p']
    for i in range(0, len(p) - 2, 2):
        seg = (p[i], p[i + 1], p[i + 2], p[i + 3], 9.0)
        rail_segs.append(seg)
        rrail_grid.add_box(seg, min(seg[0], seg[2]) - 9, min(seg[1], seg[3]) - 9, max(seg[0], seg[2]) + 9, max(seg[1], seg[3]) + 9)

fill = []
fill_boxes = []
fill_grid = SGrid(40.0)
station_xy = (landmarks['station'][0], landmarks['station'][1])


def rect_pts(cx, cy, ang, hw, hd):
    ca, sa = math.cos(ang), math.sin(ang)
    out = []
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        out.append((cx + ca * hw * sx - sa * hd * sy, cy + sa * hw * sx + ca * hd * sy))
    return out


def valid_fill(pts, used_rules=True):
    xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    samples = pts + [((x0 + x1) / 2, (y0 + y1) / 2)]
    # exclusion polygons (parks, green, pitch, parking, water, schools, plazas)
    seen = set()
    for (sx, sy) in samples:
        for it in ex_grid.at(sx, sy):
            if id(it) in seen:
                continue
            seen.add(id(it))
            if point_in_poly_pts(sx, sy, it[1]):
                return False
    # roads: all corners and centre must be >= clearing limit from every nearby segment
    for (sx, sy) in samples:
        for seg in rseg_grid.at(sx, sy):
            if dist_seg(sx, sy, seg[0], seg[1], seg[2], seg[3]) < seg[4] + 0.05:
                return False
    # real buildings: >= 3 m from AABB
    for (sx, sy) in samples[:1]:
        pass
    for box in realb_grid.at((x0 + x1) / 2, (y0 + y1) / 2):
        # bbox expansion 3 m overlap test
        if not (x1 + 3.0 < box[0] or x0 - 3.0 > box[2] or y1 + 3.0 < box[1] or y0 - 3.0 > box[3]):
            # ensure the candidate is within 140m (grid box) — test against every sample cell too
            return False
    # streams / water polygons
    for (sx, sy) in samples:
        for seg in wseg_grid.at(sx, sy):
            if seg[0] == 'wpoly':
                if point_in_poly_pts(sx, sy, seg[1]):
                    return False
            elif dist_seg(sx, sy, seg[0], seg[1], seg[2], seg[3]) < seg[4]:
                return False
        for seg in rrail_grid.at(sx, sy):
            if dist_seg(sx, sy, seg[0], seg[1], seg[2], seg[3]) < seg[4]:
                return False
    # other approximate buildings: gap >= 1.8 m
    for box in fill_grid.at((x0 + x1) / 2, (y0 + y1) / 2):
        if not (x1 + 1.8 < box[0] or x0 - 1.8 > box[2] or y1 + 1.8 < box[1] or y0 - 1.8 > box[3]):
            return False
    # inside the map bbox with margin
    if x0 < XMIN + 10 or x1 > XMAX - 10 or y0 < YMIN + 10 or y1 > YMAX - 10:
        return False
    return True


def add_fill(cx, cy, ang, w, d, floors, typ):
    pts = rect_pts(cx, cy, ang, w / 2, d / 2)
    if not valid_fill(pts):
        return False
    xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
    box = (min(xs), min(ys), max(xs), max(ys))
    fill_boxes.append(box)
    fill_grid.add_box(box, box[0], box[1], box[2], box[3])
    fill.append({'p': flat([(r1(q[0]), r1(q[1])) for q in pts]), 'h': r1(floors * 3.0 + 0.6), 't': typ, 'x': r1(cx), 'y': r1(cy)})
    return True


def in_core(x, y):
    if math.hypot(x - station_xy[0], y - station_xy[1]) < 720:
        return True
    for box in realb_grid.at(x, y):
        if x > box[0] - 140 and x < box[2] + 140 and y > box[1] - 140 and y < box[3] + 140:
            return True
    return False


# (a) street-front infill along roads inside the built-up core
FRONT_CLASSES = ('primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'primary_link', 'secondary_link', 'tertiary_link')
for ri, r in enumerate(roads):
    if r['c'] not in FRONT_CLASSES:
        continue
    pts = pairs(r['p'])
    if len(pts) < 2:
        continue
    # walk along
    acc = 0.0
    nxt = 4.0
    for i in range(len(pts) - 1):
        x1, y1 = pts[i]
        x2, y2 = pts[i + 1]
        dl = math.hypot(x2 - x1, y2 - y1)
        if dl < 0.5:
            continue
        tx, ty = (x2 - x1) / dl, (y2 - y1) / dl
        while nxt <= acc + dl:
            dd = nxt - acc
            px, py = x1 + tx * dd, y1 + ty * dd
            nxt += 11.5
            for side in (1, -1):
                hv = h1(px + side * 31.7, py - side * 17.3, 'front')
                if not in_core(px, py):
                    continue
                is_comm = r['c'] in ('primary', 'secondary', 'tertiary') and math.hypot(px - station_xy[0], py - station_xy[1]) < 330
                if is_comm:
                    w = 7.2 + hv * 3.8
                    d = 7.0 + h1(px, py, 'd') * 3.6
                    floors = 2 + int(h1(px, py, 'f') * 3.0)   # 2..4
                    if floors > 4:
                        floors = 4
                    typ = 1
                else:
                    w = 6.3 + hv * 4.5                            # 6.3..10.8 m
                    d = 6.2 + h1(px, py, 'd') * 3.6               # 6.2..9.8 m
                    rf = h1(px, py, 'f')
                    floors = 1 if rf < 0.42 else (2 if rf < 0.90 else 3)   # 1-2 floors, 3 rare
                    typ = 0
                setback = 2.6 + h1(px, py, 's') * 2.6
                off = r['w'] / 2 + r['sw'] + setback + d / 2
                ang = math.atan2(ty, tx) + (h1(px, py, 'a') - 0.5) * 0.12
                cx = px + (-ty) * off * side
                cy = py + tx * off * side
                add_fill(cx, cy, ang, w, d, floors, typ)
                # occasionally a second row behind
                if hv > 0.62 and not is_comm and len(fill) < 2400:
                    cx2 = px + (-ty) * (off + d * 0.5 + 2.6 + d / 2) * side
                    cy2 = py + tx * (off + d * 0.5 + 2.6 + d / 2) * side
                    add_fill(cx2, cy2, ang, max(6.2, w * 0.92), max(6.1, d * 0.92), 1 if h1(px, py, 'f2') < 0.62 else 2, 0)
        acc += dl
        if len(fill) >= 2600:
            break
    if len(fill) >= 2600:
        break

n_front = len(fill)

# (c) round 3: a few mid-rise apartment slabs (6-15 floors) inside residential landuse, away from the historic core.
#     Same approximation list as the infill (toggled by "지도에 없는 집 채우기"); placed with the same valid_fill spacing rules.
n_before_apt = len(fill)   # apartments are added first; the landuse houses below fill around them
apt_pos = []
apt_dbg = {'cand':0,'poly':0,'dist':0,'hv':0}
hist_cx, hist_cy = 709.0, -387.0   # mid-point of station / 온양온천장: the historic hot-spring core
for ar in areas:
    if ar['t'] != 'lu:residential':
        continue
    pts = pairs(ar['p'])
    xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    if (x1 - x0) * (y1 - y0) < 2500:
        continue
    yy = y0 + 12.0
    while yy < y1 - 12.0 and len(fill) < n_before_apt + 18:
        xx = x0 + 14.0
        while xx < x1 - 14.0 and len(fill) < n_before_apt + 18:
            jx = xx + (h1(xx, yy, 'ajx') - 0.5) * 12.0
            jy = yy + (h1(xx, yy, 'ajy') - 0.5) * 12.0
            xx += 46.0
            apt_dbg['cand']+=1
            if not point_in_poly_pts(jx, jy, pts):
                continue
            apt_dbg['poly']+=1
            if math.hypot(jx - hist_cx, jy - hist_cy) < 560.0:
                continue   # keep the historic hot-spring core free of new mid-rise slabs
            if any(math.hypot(jx - qx, jy - qy) < 44.0 for qx, qy in apt_pos):
                continue
            hv = h1(jx, jy, 'apt')
            apt_dbg['dist']+=1
            if hv < 0.32:
                continue
            apt_dbg['hv']+=1
            floors = 15 + int(h1(jx, jy, 'aptf') * 11.0)         # 15..25 floors
            if floors > 25:
                floors = 25
            w = 26.0 + h1(jx, jy, 'aptw') * 14.0                 # slab length 26..40 m
            d = 11.0 + h1(jx, jy, 'aptd') * 2.0                  # slab depth 11..13 m
            # orient along the nearest road when one is near, otherwise a slight deterministic angle
            bestseg = None
            for seg in rseg_grid.at(jx, jy):
                d0 = dist_seg(jx, jy, seg[0], seg[1], seg[2], seg[3])
                if d0 < 160.0 and (bestseg is None or d0 < bestseg[0]):
                    bestseg = (d0, seg)
            if bestseg is not None:
                ang = math.atan2(bestseg[1][3] - bestseg[1][1], bestseg[1][2] - bestseg[1][0]) + math.pi / 2.0
            else:
                ang = h1(jx, jy, 'apta') * math.pi
            placed = add_fill(jx, jy, ang, w, d, floors, 2)
            if not placed:
                # try a shorter slab, then one turned 90 degrees
                if add_fill(jx, jy, ang, w * 0.72, d, floors, 2):
                    placed = True
                elif add_fill(jx, jy, ang + math.pi / 2.0, w * 0.72, d, floors, 2):
                    placed = True
            if placed:
                apt_pos.append((jx, jy))
        yy += 46.0
print('mid-rise apartment blocks added:', len(fill) - n_before_apt, '| total fill:', len(fill), apt_dbg)

# (b) inside residential / commercial / retail landuse polygons (beyond street fronts)
for ar in areas:
    if ar['t'] not in ('lu:residential', 'lu:commercial', 'lu:retail'):
        continue
    pts = pairs(ar['p'])
    xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    if (x1 - x0) * (y1 - y0) < 350:
        continue
    comm = ar['t'] in ('lu:commercial', 'lu:retail')
    yy = y0 + 6.0
    while yy < y1 - 6.0 and len(fill) < 3200:
        xx = x0 + 6.0
        while xx < x1 - 6.0 and len(fill) < 3200:
            jx = xx + (h1(xx, yy, 'jx') - 0.5) * 5.0
            jy = yy + (h1(xx, yy, 'jy') - 0.5) * 5.0
            if point_in_poly_pts(jx, jy, pts):
                hv = h1(jx, jy, 'lu')
                # skip where a real building already sits
                occupied = False
                for box in realb_grid.at(jx, jy):
                    if jx > box[0] - 7 and jx < box[2] + 7 and jy > box[1] - 7 and jy < box[3] + 7:
                        occupied = True
                        break
                if not occupied:
                    # nearest road for orientation
                    bestseg = None
                    for seg in rseg_grid.at(jx, jy):
                        d0 = dist_seg(jx, jy, seg[0], seg[1], seg[2], seg[3])
                        if bestseg is None or d0 < bestseg[0]:
                            bestseg = (d0, seg)
                    ang = math.atan2(bestseg[1][3] - bestseg[1][1], bestseg[1][2] - bestseg[1][0]) if bestseg else 0.0
                    w = (7.2 if comm else 6.3) + hv * 3.8
                    d = (7.0 if comm else 6.2) + h1(jx, jy, 'lu2') * 3.6
                    if comm:
                        floors = 2 + int(h1(jx, jy, 'luf') * 3.0)
                        if floors > 4:
                            floors = 4
                    else:
                        rl2 = h1(jx, jy, 'luf')
                        floors = 1 if rl2 < 0.42 else (2 if rl2 < 0.90 else 3)
                    add_fill(jx, jy, ang, w, d, floors, 1 if comm else 0)
            xx += 12.5
        yy += 12.5

print('fill buildings:', len(fill), '(street front:', n_front, ', landuse:', len(fill) - n_front, ')')


# ---------- output ----------
out = {
    'bbox': [S, W, N, E], 'origin': [LAT0, LON0],
    'start': start, 'landmarks': landmarks,
    'roads': roads, 'plazas': plazas, 'buildings': buildings, 'areas': areas, 'streams': streams,
    'rails': rails, 'platforms': platforms,
    'signals': signals, 'crossings': crossings, 'busstops': busstops, 'lamps': lamps,
    'pois': pois, 'fill': fill,
}
js = '/* OpenStreetMap data (c) OpenStreetMap contributors, ODbL. Area: Onyang-dong, Asan-si. */\n'
js += 'window.ONYANG=' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n'
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w', encoding='utf-8') as f:
    f.write(js)
print('data.js bytes', len(js.encode('utf-8')))
