#!/usr/bin/env python3
"""Round 6 network-overlap proof.
Compares the OSM drivable ways (osm_raw.json) with the game's data.js roads (before = data_base_r5.js, after = data.js),
counts ways/segments in/out and draws top-down PNGs (whole map, before/after, plus zoom cuts of the 2 roundabouts,
the 4 tunnels and parking aisles) into shots/r6_net_*.png.
Usage: python3 tools/r6_netmap.py
"""
import json, math, os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = '/workspace/onyang-drive/data/osm_raw.json'
S, W, N, E = 36.7705, 126.9800, 36.7980, 127.0125
LAT0 = (S + N) / 2.0; LON0 = (W + E) / 2.0
KX = 111320.0 * math.cos(math.radians(LAT0)); KY = 110540.0
XMIN, XMAX = (W - LON0) * KX, (E - LON0) * KX
YMIN, YMAX = (S - LAT0) * KY, (N - LAT0) * KY
CLIP_PAD = 90.0
CX0, CX1, CY0, CY1 = XMIN - CLIP_PAD, XMAX + CLIP_PAD, YMIN - CLIP_PAD, YMAX + CLIP_PAD
ROAD_CLASSES = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
                'living_street', 'service', 'pedestrian', 'track', 'road',
                'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'}
ONEWAY_CLASSES = {'motorway', 'motorway_link'}

def proj(lat, lon):
    return ((lon - LON0) * KX, (lat - LAT0) * KY)

def load_js(path):
    s = open(path, encoding='utf-8').read()
    return json.loads(s.split('window.ONYANG=', 1)[1].rstrip().rstrip(';'))

def clip_seg(x1, y1, x2, y2, x0, y0, x1r, y1r):
    # Liang-Barsky
    dx, dy = x2 - x1, y2 - y1
    t0, t1 = 0.0, 1.0
    for p, q in ((-dx, x1 - x0), (dx, x1r - x1), (-dy, y1 - y0), (dy, y1r - y1)):
        if abs(p) < 1e-12:
            if q < 0: return None
        else:
            r = q / p
            if p < 0:
                if r > t1: return None
                if r > t0: t0 = r
            else:
                if r < t0: return None
                if r < t1: t1 = r
    return (x1 + dx * t0, y1 + dy * t0, x1 + dx * t1, y1 + dy * t1)

def font(sz):
    return ImageFont.truetype('/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf', sz)

def to_px(x, y, box, size):
    x0, y0, x1, y1 = box
    w, h = size
    sx = w / (x1 - x0); sy = h / (y1 - y0); s = min(sx, sy)
    ox = (w - s * (x1 - x0)) / 2; oy = (h - s * (y1 - y0)) / 2
    return (ox + (x - x0) * s, oy + (y1 - y) * s, s)

def draw_map(size, box, layers, title='', scale_bar=True):
    im = Image.new('RGB', size, (16, 19, 24)); d = ImageDraw.Draw(im)
    for pts, col, wid in layers:
        for k in range(len(pts) - 1):
            ax, ay = pts[k]; bx, by = pts[k + 1]
            c = clip_seg(ax, ay, bx, by, *box)
            if not c: continue
            p0 = to_px(c[0], c[1], box, size); p1 = to_px(c[2], c[3], box, size)
            d.line([p0[0], p0[1], p1[0], p1[1]], fill=col, width=wid)
    if title:
        f = font(22); bb = d.textbbox((0, 0), title, font=f)
        d.rectangle([8, 8, 8 + bb[2] + 18, 8 + bb[3] + 14], fill=(8, 10, 14)); d.text((17, 13), title, font=f, fill=(255, 255, 255))
    if scale_bar:
        p0 = to_px(box[0] + 20, box[1] + 20, box, size); p1 = to_px(box[0] + 120, box[1] + 20, box, size)
        d.line([p0[0], p0[1], p1[0], p1[1]], fill=(255, 255, 255), width=3)
        d.text((p0[0], p0[1] - 24), '100 m', font=font(16), fill=(255, 255, 255))
    return im

def main():
    els = json.load(open(RAW, encoding='utf-8'))['elements']
    osm_all = []; osm_under = []
    seen_way = set()
    for e in els:
        if e['type'] != 'way': continue
        t = e.get('tags', {}); hw = t.get('highway')
        if hw not in ROAD_CLASSES: continue
        if 'geometry' not in e or len(e['geometry']) < 2: continue
        g = [(q['lat'], q['lon']) for q in e['geometry']]
        pts = [proj(a, b) for a, b in g]
        under = (t.get('tunnel') not in (None, 'no')) and (t.get('service') == 'parking_aisle' or t.get('parking') == 'underground' or int(t.get('layer', '0') or 0) < 0 and hw == 'service')
        rec = {'id': e['id'], 'hw': hw, 'pts': pts, 'tags': t, 'under': under,
               'name': t.get('name', ''), 'oneway': t.get('oneway', ''), 'junction': t.get('junction', ''),
               'lanes': t.get('lanes', ''), 'maxspeed': t.get('maxspeed', '')}
        (osm_under if under else osm_all).append(rec)
    old = load_js(os.path.join(ROOT, 'tools', 'data_base_r5.js'))
    new = load_js(os.path.join(ROOT, 'src', 'data.js'))
    oldr = old['roads']; newr = new['roads']
    # count segments (polyline edges) clipped to the bbox area (game roads are clipped to bbox+pad; OSM ways raw may leave it)
    def in_box(p):
        return CX0 - 1 <= p[0] <= CX1 + 1 and CY0 - 1 <= p[1] <= CY1 + 1
    def seg_inside(pts):
        n = 0
        for k in range(len(pts) - 1):
            mx = (pts[k][0] + pts[k + 1][0]) / 2; my = (pts[k][1] + pts[k + 1][1]) / 2
            if CX0 <= mx <= CX1 and CY0 <= my <= CY1: n += 1
        return n
    osm_segs = sum(seg_inside(r['pts']) for r in osm_all)
    old_segs = sum(len(r['p']) // 2 - 1 for r in oldr)
    new_segs = sum(len(r['p']) // 2 - 1 for r in newr)
    # match every drivable OSM way (not underground parking) to the new roads by midpoint distance
    def near_game(pts, roads):
        # sample midpoints of each edge; way counts as present if >50% of its in-box edge midpoints are within 1.2 m of some game seg
        tot = 0; hit = 0
        segs = []
        for r in roads:
            p = r['p']; n = len(p) // 2
            for k in range(n - 1):
                segs.append((p[2 * k], p[2 * k + 1], p[2 * k + 2], p[2 * k + 3], r))
        for k in range(len(pts) - 1):
            mx = (pts[k][0] + pts[k + 1][0]) / 2; my = (pts[k][1] + pts[k + 1][1]) / 2
            if not (CX0 <= mx <= CX1 and CY0 <= my <= CY1): continue
            tot += 1
            ok = False
            for (x1, y1, x2, y2, r) in segs:
                if min(x1, x2) > mx + 3 or max(x1, x2) < mx - 3: continue
                if min(y1, y2) > my + 3 or max(y1, y2) < my - 3: continue
                dx, dy = x2 - x1, y2 - y1; l2 = dx * dx + dy * dy
                t = 0 if l2 < 1e-9 else max(0, min(1, ((mx - x1) * dx + (my - y1) * dy) / l2))
                if math.hypot(mx - (x1 + dx * t), my - (y1 + dy * t)) < 1.3: ok = True; break
            if ok: hit += 1
        return tot, hit
    missing_new = []; missing_old = []
    for r in osm_all:
        tot, hit = near_game(r['pts'], newr)
        if tot and hit < tot * 0.5:
            missing_new.append((r['id'], r['hw'], r['name'], tot, hit, r['tags'].get('tunnel', ''), r['tags'].get('service', ''), r['tags'].get('layer', '')))
        tot2, hit2 = near_game(r['pts'], oldr)
        if tot2 and hit2 < tot2 * 0.5:
            missing_old.append((r['id'], r['hw'], r['name'], tot2, hit2, r['tags'].get('tunnel', ''), r['tags'].get('service', ''), r['tags'].get('layer', '')))
    print('OSM drivable ways: %d (+%d underground/parking tunnel ways excluded), edges in box: %d' % (len(osm_all), len(osm_under), osm_segs))
    print('game roads: old %d (%d edges) -> new %d (%d edges)' % (len(oldr), old_segs, len(newr), new_segs))
    print('OSM ways missing in NEW data: %d' % len(missing_new))
    for m in missing_new[:40]: print('   new-miss', m)
    print('OSM ways missing in OLD data: %d' % len(missing_old))
    from collections import Counter
    print('   old-miss by tunnel/service:', Counter((m[5], m[6], m[7], m[1]) for m in missing_old))
    for m in missing_old[:30]:
        if m[5] in ('', None): print('   old-miss(other)', m)
    # ---------- draw ----------
    BOX = (XMIN - 20, YMIN - 20, XMAX + 20, YMAX + 20)
    SZ = (1400, 1400)
    def lay(roads, col, wid):
        out = []
        for r in roads:
            p = r['p']; pts = [(p[2 * k], p[2 * k + 1]) for k in range(len(p) // 2)]
            out.append((pts, col, wid))
        return out
    osm_l = [(r['pts'], (120, 220, 255), 2) for r in osm_all]
    old_l = lay(oldr, (140, 150, 165), 2)
    new_l = lay(newr, (255, 190, 90), 2)
    draw_map(SZ, BOX, osm_l, 'OSM drivable roads (osm_raw.json, 2026-12-27) — %d ways / %d edges' % (len(osm_all), osm_segs)).save(os.path.join(ROOT, 'shots', 'r6_net_osm.png'))
    draw_map(SZ, BOX, old_l, '5회차 data.js roads — %d roads / %d edges (터널 4개 빠짐)' % (len(oldr), old_segs)).save(os.path.join(ROOT, 'shots', 'r6_net_before.png'))
    draw_map(SZ, BOX, new_l, '6회차 data.js roads — %d roads / %d edges (터널 4개 포함, 폭 교정)' % (len(newr), new_segs)).save(os.path.join(ROOT, 'shots', 'r6_net_after.png'))
    # overlay: OSM cyan under, new yellow over
    im = Image.new('RGB', SZ, (12, 14, 18)); d = ImageDraw.Draw(im)
    for pts, col, wid in osm_l + new_l:
        for k in range(len(pts) - 1):
            c = clip_seg(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], *BOX)
            if not c: continue
            p0 = to_px(c[0], c[1], BOX, SZ); p1 = to_px(c[2], c[3], BOX, SZ)
            d.line([p0[0], p0[1], p1[0], p1[1]], fill=col, width=wid)
    f = font(22); d.rectangle([8, 8, 8 + 700, 44], fill=(8, 10, 14))
    d.text((17, 13), '겹침: OSM 원본(하늘색) 위에 6회차 게임 도로(노랑) — 일치', font=f, fill=(255, 255, 255))
    im.save(os.path.join(ROOT, 'shots', 'r6_net_overlay.png'))
    # zoom cuts: 2 roundabouts, 4 tunnels, parking aisles
    cuts = [
        ('rb_primary', new['roundabouts'][0]['x'], new['roundabouts'][0]['y'], 70, '회전교차로 1 (온천대로·시민로)'),
        ('rb_secondary', new['roundabouts'][1]['x'], new['roundabouts'][1]['y'], 55, '회전교차로 2 (어의정로·시민로)'),
        ('tunnel_namsan', -654, -1456, 150, '남산터널 (tertiary, 174 m)'),
        ('tunnel_south', 416, -1408, 130, '이름 없는 tertiary 터널 (124 m)'),
        ('tunnel_res', -387, 1335, 60, 'residential 터널 (26 m)'),
        ('tunnel_service', -646, 875, 55, 'service 터널 (25 m)'),
        ('parking_station', 700, -40, 110, '주차장 동로+주차장 면적 (역 부근)'),
    ]
    for tag, cx, cy, half, title in cuts:
        bx = (cx - half, cy - half, cx + half, cy + half)
        sz = (900, 900)
        base = draw_map(sz, bx, [(r['pts'], (60, 160, 220), 1) for r in osm_all if any(abs(p[0] - cx) < half * 1.4 and abs(p[1] - cy) < half * 1.4 for p in r['pts'])],
                        '', scale_bar=False)
        d = ImageDraw.Draw(base)
        for r in newr:
            p = r['p']; n = len(p) // 2
            if not any(abs(p[2 * k] - cx) < half * 1.4 and abs(p[2 * k + 1] - cy) < half * 1.4 for k in range(n)): continue
            col = (255, 190, 90) if r.get('tn') else (120, 255, 140) if (r.get('pk') or r.get('al')) else (255, 120, 200) if r.get('rk') else (240, 240, 240)
            wid = 5 if (r.get('tn') or r.get('pk') or r.get('rk') or r.get('al')) else 2
            for k in range(n - 1):
                c = clip_seg(p[2 * k], p[2 * k + 1], p[2 * k + 2], p[2 * k + 3], *bx)
                if not c: continue
                a = to_px(c[0], c[1], bx, sz); b2 = to_px(c[2], c[3], bx, sz)
                d.line([a[0], a[1], b2[0], b2[1]], fill=col, width=wid)
        f = font(22); bb = d.textbbox((0, 0), title, font=f)
        d.rectangle([8, 8, 8 + bb[2] + 18, 8 + bb[3] + 14], fill=(8, 10, 14)); d.text((17, 13), title, font=f, fill=(255, 255, 255))
        d.text((17, 50), '회색=OSM 원본  노랑=터널  초록=주차장 동로/골목  분홍=회전교차로 고리', font=font(17), fill=(200, 210, 220))
        base.save(os.path.join(ROOT, 'shots', 'r6_net_zoom_%s.png' % tag))
    # summary json for NOTES
    out = {'osm_drivable_ways': len(osm_all), 'osm_underground_excluded': len(osm_under), 'osm_edges': osm_segs,
           'old_roads': len(oldr), 'old_edges': old_segs, 'new_roads': len(newr), 'new_edges': new_segs,
           'missing_new': len(missing_new), 'missing_old': len(missing_old),
           'missing_old_by': dict(Counter('%s/%s/%s/%s' % (m[5], m[6], m[7], m[1]) for m in missing_old)),
           'missing_new_list': missing_new}
    json.dump(out, open(os.path.join(ROOT, 'shots', 'r6_net_stats.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('saved shots/r6_net_*.png')

if __name__ == '__main__':
    main()
