#!/usr/bin/env python3
"""Round 9: download the expanded Onyang OSM snapshot (4 polite tiles -> data/osm_raw_r9.json)."""
import json, os, sys, time, urllib.request, urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'data', 'osm_raw_r9.json')
S, W, N, E = 36.7460, 126.9800, 36.8015, 127.0450
MLAT, MLON = 36.77375, 127.0125
TILES = [
    (S, W, MLAT, MLON),
    (S, MLON, MLAT, E),
    (MLAT, W, N, MLON),
    (MLAT, MLON, N, E),
]
URLS = ['https://overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
        'https://maps.mail.ru/osm/tools/overpass/api/interpreter']

Q = '''[out:json][timeout:180];
(
  way["highway"]["highway"!~"^(footway|path|steps|cycleway|bridleway|corridor)$"]({b});
  way["highway"]["footway"="crossing"]({b});
  way["name"~"은행나무길|곡교천|온양온천역|아산충무병원|충무병원|금곡초등학교"]({b});
  node["highway"~"^(traffic_signals|bus_stop|street_lamp|crossing|turning_circle)$"]({b});
  way["building"]({b});
  relation["building"]({b});
  way["landuse"]({b});
  relation["landuse"]({b});
  way["leisure"]({b});
  relation["leisure"]({b});
  way["natural"~"^(water|wood|scrub)$"]({b});
  relation["natural"~"^(water|wood|scrub)$"]({b});
  way["waterway"]({b});
  way["railway"~"^(rail|station|platform|level_crossing)$"]({b});
  node["railway"~"^(station|level_crossing|halt|tram_stop)$"]({b});
  way["amenity"~"^(parking|school|hospital|police|bus_station|kindergarten|place_of_worship|townhall|post_office|pharmacy|bank|fuel|university|college|clinic|community_centre|library|marketplace|theatre|cinema|restaurant|cafe|fast_food)$"]({b});
  relation["amenity"~"^(parking|school|hospital|police|bus_station|kindergarten|place_of_worship|townhall|post_office|pharmacy|bank|fuel|university|college|clinic|community_centre|library|marketplace|theatre|cinema|restaurant|cafe|fast_food)$"]({b});
  node["amenity"]({b});
  way["shop"]["name"]({b});
  node["shop"]["name"]({b});
  way["tourism"~"^(attraction|museum|hotel|guest_house|motel|viewpoint|artwork|information)$"]({b});
  node["tourism"]({b});
  way["bridge"="yes"]({b});
  way["man_made"="bridge"]({b});
  node["man_made"="bridge"]({b});
  way["layer"~"^[1-9]"]({b});
  node["place"]({b});
  relation["tourism"]({b});
);
out geom;
'''


def fetch(tile, idx):
    b = '%.5f,%.5f,%.5f,%.5f' % tile
    body = urllib.parse.urlencode({'data': Q.format(b=b)}).encode()
    last = None
    for attempt in range(4):
        url = URLS[(attempt + idx) % len(URLS)]
        try:
            req = urllib.request.Request(url, data=body, headers={
                'User-Agent': 'onyang-drive-3d/round9 (personal learning project; low volume)',
                'Accept': 'application/json'})
            t0 = time.time()
            with urllib.request.urlopen(req, timeout=200) as r:
                raw = r.read()
            d = json.loads(raw)
            print('tile', idx, 'ok from', url, 'elements', len(d['elements']), '%.1fs' % (time.time() - t0), flush=True)
            return d
        except Exception as e:
            last = e
            print('tile', idx, 'attempt', attempt, 'failed:', repr(e), flush=True)
            time.sleep(6 + attempt * 8)
    raise SystemExit('tile %d failed: %r' % (idx, last))


def main():
    merged = {}
    meta = None
    cache_dir = os.path.join(ROOT, 'data', 'tiles')
    os.makedirs(cache_dir, exist_ok=True)
    for i, tile in enumerate(TILES):
        p = os.path.join(cache_dir, 'tile%d.json' % i)
        if os.path.exists(p) and os.path.getsize(p) > 5000:
            d = json.load(open(p, encoding='utf-8'))
            print('tile', i, 'cached', len(d['elements']), flush=True)
        else:
            d = fetch(tile, i)
            json.dump(d, open(p, 'w', encoding='utf-8'), ensure_ascii=False)
        meta = meta or d.get('osm3s')
        for e in d['elements']:
            merged[(e['type'], e['id'])] = e
    out = {'version': 0.6, 'generator': 'Overpass API tiled (4) via r9_fetch_osm.py',
           'osm3s': meta, 'bbox': [S, W, N, E], 'elements': list(merged.values())}
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False)
    print('wrote', OUT, len(out['elements']), 'unique elements', os.path.getsize(OUT), 'bytes')


if __name__ == '__main__':
    main()
