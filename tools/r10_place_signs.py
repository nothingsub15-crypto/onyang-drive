#!/usr/bin/env python3
"""Round 10 — extra named OSM places (parks / sports / fountains / clinics not caught by the POI filter) that get
their own standalone signboards in the 3D scene.  Reads data/osm_raw_r9.json and injects "placeSigns" into src/data.js.
Skips: roads, bus stops, platforms, place/district names, landuse, waterways, natural, barriers, man_made bridges,
shelters and pitches (not building/shop/place signage).
"""
import json, math, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAT0, LON0 = 36.78425, 126.99625
KX = 111320.0 * math.cos(math.radians(LAT0))
KY = 110540.0
S, W, N, E = 36.7460, 126.9800, 36.8015, 127.0450
XMIN, XMAX = (W - LON0) * KX, (E - LON0) * KX
YMIN, YMAX = (S - LAT0) * KY, (N - LAT0) * KY


def proj(lat, lon):
    return (lon - LON0) * KX, (lat - LAT0) * KY


def centroid(geom):
    pts = [proj(p['lat'], p['lon']) for p in geom]
    if len(pts) >= 4 and abs(pts[0][0] - pts[-1][0]) < 1e-6 and abs(pts[0][1] - pts[-1][1]) < 1e-6:
        pts = pts[:-1]
    a = 0.0
    cx = cy = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        f = x1 * y2 - x2 * y1
        cx += (x1 + x2) * f
        cy += (y1 + y2) * f
        a += f
    if abs(a) < 1e-6:
        return sum(p[0] for p in pts) / n, sum(p[1] for p in pts) / n
    return cx / (3 * a), cy / (3 * a)


def main():
    raw = json.load(open(os.path.join(ROOT, 'data', 'osm_raw_r9.json'), encoding='utf-8'))['elements']
    s = open(os.path.join(ROOT, 'src', 'data.js'), encoding='utf-8').read()
    m = re.search(r'window\.ONYANG\s*=\s*(\{.*\});?\s*$', s, re.S)
    d = json.loads(m.group(1))
    poi_names = set(p['n'] for p in d['pois'])
    bld_names = set(b['n'] for b in d['buildings'] if b.get('n'))
    out = []
    seen = set()
    skip_amenity = {'toilets', 'atm', 'parking', 'bench', 'bus_station', 'drinking_water', 'waste_basket', 'bicycle_parking', 'shelter'}
    for e in raw:
        t = e.get('tags', {})
        n = t.get('name') or t.get('name:ko')
        if not n:
            continue
        if 'highway' in t or 'railway' in t or 'place' in t or 'landuse' in t or 'natural' in t or 'waterway' in t or 'barrier' in t or 'public_transport' in t:
            continue
        if 'building' in t or 'man_made' in t:
            continue
        if t.get('amenity') == 'shelter' or t.get('leisure') == 'pitch':
            continue
        if t.get('amenity') in skip_amenity and t.get('amenity') != 'fountain':
            continue
        if not any(k in t for k in ('amenity', 'shop', 'tourism', 'office', 'healthcare', 'leisure', 'sport', 'craft', 'historic')):
            continue
        if n in poi_names or n in bld_names or n in seen:
            continue
        if e['type'] == 'node':
            x, y = proj(e['lat'], e['lon'])
        elif e['type'] == 'way':
            g = e.get('geometry') or []
            if len(g) < 3:
                continue
            x, y = centroid(g)
        else:
            b = e.get('bounds')
            if not b:
                continue
            x, y = proj((b['minlat'] + b['maxlat']) / 2, (b['minlon'] + b['maxlon']) / 2)
        if not (XMIN <= x <= XMAX and YMIN <= y <= YMAX):
            continue
        cls = 'park'
        if t.get('leisure') == 'yes':
            cls = 'shop'
        elif t.get('leisure') == 'sports_centre' or t.get('sport'):
            cls = 'sport'
        elif t.get('amenity') == 'fountain':
            cls = 'fountain'
        elif t.get('amenity') in ('cafe',):
            cls = 'cafe'
        elif t.get('amenity') in ('doctors', 'clinic', 'dentist', 'hospital'):
            cls = 'med'
        elif t.get('leisure') == 'park' or t.get('leisure') == 'garden':
            cls = 'park'
        elif t.get('shop'):
            cls = 'shop'
        elif t.get('tourism'):
            cls = 'attraction'
        seen.add(n)
        out.append({'n': n, 'x': round(x, 1), 'y': round(y, 1), 'cls': cls})
    print('placeSigns', len(out))
    for p in out[:60]:
        print('  ', p['cls'], p['n'], p['x'], p['y'])
    ps_s = '"placeSigns":' + json.dumps(out, ensure_ascii=False, separators=(',', ':'))
    if '"placeSigns":' in s:
        s2 = re.sub(r'"placeSigns":\[[^\]]*\]', lambda mm: ps_s, s, count=1)
    else:
        k = s.rfind('}')
        s2 = s[:k] + ',' + ps_s + s[k:]
    with open(os.path.join(ROOT, 'src', 'data.js'), 'w', encoding='utf-8') as f:
        f.write(s2)
    print('data.js size', len(s), '->', len(s2))


if __name__ == '__main__':
    main()
