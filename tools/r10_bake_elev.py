#!/usr/bin/env python3
"""Round 10 — bake REAL elevation for the Onyang map bbox from AWS Terrain Tiles (terrarium, zoom 14).

  tiles: data/elev/{x}_{y}.png (downloaded once from https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/x/y.png)
  out:   data/elev_r10.json  { w, h, x0, y0, cw, ch, base, min, max, h:[decimetres relative to base ...] }
         src/data.js  <- injects "terrain":{...} into window.ONYANG (idempotent)
  plot:  shots/r10_elevation_map.png (height map + roads)
Runtime uses only the baked grid -> 0 external URLs.
"""
import json, math, os, re, sys
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
Z = 14
TX0, TX1 = 13971, 13973
TY0, TY1 = 6388, 6391
N = 80                      # grid nodes per side
LAT0, LON0 = 36.78425, 126.99625
KX = 111320 * math.cos(math.radians(LAT0))
KY = 110540
BOX = (36.7460, 126.9800, 36.8015, 127.0450)


def load_tiles():
    W = (TX1 - TX0 + 1) * 256
    H = (TY1 - TY0 + 1) * 256
    arr = np.full((H, W), np.nan, dtype=np.float64)
    for tx in range(TX0, TX1 + 1):
        for ty in range(TY0, TY1 + 1):
            p = os.path.join(ROOT, 'data', 'elev', f'{tx}_{ty}.png')
            im = np.asarray(Image.open(p).convert('RGB')).astype(np.float64)
            h = (im[:, :, 0] * 256.0 + im[:, :, 1] + im[:, :, 2] / 256.0) - 32768.0
            h[h < -100] = np.nan            # sensor dropouts (e.g. -1879 m in the SW corner)
            arr[(ty - TY0) * 256:(ty - TY0 + 1) * 256, (tx - TX0) * 256:(tx - TX0 + 1) * 256] = h
    return arr


def w2px(x, y):
    lon = LON0 + x / KX
    lat = LAT0 + y / KY
    n = 2 ** Z
    px = ((lon + 180) / 360 * n - TX0) * 256
    py = ((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n - TY0) * 256
    return px, py


def sample_bilinear(arr, px, py):
    H, W = arr.shape
    px = min(max(px, 0), W - 1.001)
    py = min(max(py, 0), H - 1.001)
    x0 = int(px); y0 = int(py); fx = px - x0; fy = py - y0
    v = np.array([arr[y0, x0], arr[y0, x0 + 1], arr[y0 + 1, x0], arr[y0 + 1, x0 + 1]])
    w = np.array([(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy])
    ok = ~np.isnan(v)
    if not ok.any():
        return np.nan
    return float((v[ok] * w[ok]).sum() / w[ok].sum())


def gauss(grid, sigma=1.0):
    r = max(1, int(math.ceil(sigma * 3)))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    out = grid.copy()
    for ax in (0, 1):
        pad = np.pad(out, [(r, r) if a == ax else (0, 0) for a in (0, 1)], mode='edge')
        o = np.zeros_like(out)
        for i, kv in enumerate(k):
            sl = [slice(None), slice(None)]
            sl[ax] = slice(i, i + out.shape[ax])
            o += kv * pad[tuple(sl)]
        out = o
    return out


def point_in_poly(x, y, pts):
    n = len(pts) // 2
    inside = False
    for i in range(n):
        j = (i + 1) % n
        xi, yi = pts[2 * i], pts[2 * i + 1]
        xj, yj = pts[2 * j], pts[2 * j + 1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
    return inside


def dist_to_water(xs, ys, water):
    """xs, ys: 1-D arrays of node coords. water: list of ('poly', pts, level) or ('line', pts, w, level).
    returns (dist array [0 inside], level array of nearest feature)."""
    D = np.full(xs.shape if xs.ndim == 2 else (len(xs), len(ys)), 1e9)
    L = np.zeros_like(D) if D.ndim == 2 else np.zeros(D.shape)
    X, Y = np.meshgrid(xs, ys) if xs.ndim == 1 else (xs, ys)
    for feat in water:
        kind = feat[0]
        if kind == 'poly':
            pts, lvl = feat[1], feat[2]
            pp = np.array(pts).reshape(-1, 2)
            minx, maxx = pp[:, 0].min() - 60, pp[:, 0].max() + 60
            miny, maxy = pp[:, 1].min() - 60, pp[:, 1].max() + 60
            m = (X >= minx) & (X <= maxx) & (Y >= miny) & (Y <= maxy)
            if not m.any():
                continue
            px, py = X[m], Y[m]
            dmin = np.full(px.shape, 1e9)
            for i in range(len(pp)):
                ax, ay = pp[i]
                bx, by = pp[(i + 1) % len(pp)]
                dx, dy = bx - ax, by - ay
                l2 = dx * dx + dy * dy
                if l2 < 1e-9:
                    continue
                t = np.clip(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1)
                d = np.hypot(px - (ax + dx * t), py - (ay + dy * t))
                dmin = np.minimum(dmin, d)
            # inside test (vectorised ray casting loop over edges)
            ins = np.zeros(px.shape, dtype=bool)
            for i in range(len(pp)):
                xi, yi = pp[i]
                xj, yj = pp[(i + 1) % len(pp)]
                if yi == yj:
                    continue
                cond = ((yi > py) != (yj > py)) & (px < (xj - xi) * (py - yi) / (yj - yi) + xi)
                ins ^= cond
            dist = np.where(ins, 0.0, dmin)
            subD = D[m]; subL = L[m]
            upd = dist < subD
            subD[upd] = dist[upd]; subL[upd] = lvl
            D[m] = subD; L[m] = subL
        else:  # stream polyline with width
            pts, w, lvl = feat[1], feat[2], feat[3]
            pp = np.array(pts).reshape(-1, 2)
            hw = w * 0.5
            minx, maxx = pp[:, 0].min() - 60, pp[:, 0].max() + 60
            miny, maxy = pp[:, 1].min() - 60, pp[:, 1].max() + 60
            m = (X >= minx) & (X <= maxx) & (Y >= miny) & (Y <= maxy)
            if not m.any():
                continue
            px, py = X[m], Y[m]
            dmin = np.full(px.shape, 1e9)
            for i in range(len(pp) - 1):
                ax, ay = pp[i]; bx, by = pp[i + 1]
                dx, dy = bx - ax, by - ay
                l2 = dx * dx + dy * dy
                if l2 < 1e-9:
                    continue
                t = np.clip(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1)
                d = np.hypot(px - (ax + dx * t), py - (ay + dy * t))
                dmin = np.minimum(dmin, d)
            dist = np.maximum(0.0, dmin - hw)
            subD = D[m]; subL = L[m]
            upd = dist < subD
            subD[upd] = dist[upd]; subL[upd] = lvl
            D[m] = subD; L[m] = subL
    return D, L


def main():
    arr = load_tiles()
    # world extents slightly beyond the map bbox (same margins the game uses + a ring)
    bx = BOX
    xmin = (bx[1] - LON0) * KX - 40 - 80
    xmax = (bx[3] - LON0) * KX + 40 + 80
    ymin = (bx[0] - LAT0) * KY - 40 - 80
    ymax = (bx[2] - LAT0) * KY + 40 + 80
    xs = np.linspace(xmin, xmax, N)
    ys = np.linspace(ymin, ymax, N)
    X, Y = np.meshgrid(xs, ys)     # shape (N,N), row = y
    raw = np.zeros((N, N))
    for j in range(N):
        for i in range(N):
            px, py = w2px(X[j, i], Y[j, i])
            raw[j, i] = sample_bilinear(arr, px, py)
    # fill any remaining NaN by iterative neighbour mean
    for _ in range(30):
        if not np.isnan(raw).any():
            break
        g = raw.copy()
        num = np.zeros_like(g); den = np.zeros_like(g)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            sh = np.roll(g, (dy, dx), (0, 1))
            ok = ~np.isnan(sh)
            num[ok] += sh[ok]; den[ok] += 1
        fillmask = np.isnan(raw) & (den > 0)
        raw[fillmask] = (num / np.maximum(den, 1))[fillmask]

    base = float(sample_bilinear(arr, *w2px(641.7, -314.4)))   # start point on 온천대로
    print('start elevation (DEM):', round(base, 2), 'm')

    grid = gauss(raw, 1.15)

    # ---- water bodies + streams: level per feature, flatten corridor ----
    s = open(os.path.join(ROOT, 'src', 'data.js'), encoding='utf-8').read()
    m = re.search(r'window\.ONYANG\s*=\s*(\{.*\});?\s*$', s, re.S)
    D = json.loads(m.group(1))
    water = []
    for a in D['areas']:
        if a['t'] != 'water':
            continue
        pts = a['p']
        pp = np.array(pts).reshape(-1, 2)
        cx, cy = pp[:, 0].mean(), pp[:, 1].mean()
        # median DEM over a coarse interior grid of the polygon bbox
        vals = []
        for fy in np.linspace(0.15, 0.85, 7):
            for fx in np.linspace(0.15, 0.85, 7):
                qx = pp[:, 0].min() + (pp[:, 0].max() - pp[:, 0].min()) * fx
                qy = pp[:, 1].min() + (pp[:, 1].max() - pp[:, 1].min()) * fy
                if point_in_poly(qx, qy, pts):
                    vals.append(sample_bilinear(arr, *w2px(qx, qy)))
        vals = [v for v in vals if not np.isnan(v)]
        lvl = float(np.median(vals)) if vals else float(np.median(arr[~np.isnan(arr)]))
        water.append(('poly', pts, lvl))
    for st in D['streams']:
        pts = st['p']; w = st['w']
        pp = np.array(pts).reshape(-1, 2)
        vals = []
        for i in range(0, len(pp) - 1):
            ax, ay = pp[i]; bx2, by2 = pp[i + 1]
            seg = math.hypot(bx2 - ax, by2 - ay)
            k = max(1, int(seg / 30))
            for t in range(k + 1):
                qx = ax + (bx2 - ax) * t / k; qy = ay + (by2 - ay) * t / k
                vals.append(sample_bilinear(arr, *w2px(qx, qy)))
        vals = [v for v in vals if not np.isnan(v)]
        lvl = float(np.median(vals)) if vals else 20.0
        water.append(('line', pts, w, lvl))
    dist, lvl = dist_to_water(X, Y, water)
    # smooth the water level field a little within the corridor so adjacent bodies meet gently
    flatw = np.zeros_like(dist)
    zone = dist < 55
    flatw[zone] = 1.0
    # blend: inside..10 m -> water level; 10..55 m -> smoothstep to terrain
    t = np.clip((dist - 8.0) / 47.0, 0, 1)
    sm = t * t * (3 - 2 * t)
    gridF = grid * sm + lvl * (1 - sm)
    # very light smoothing after the blend to avoid a hard crease at the corridor edge
    gridF = gauss(gridF, 0.55)

    rel = gridF - base
    print('elevation range (m): min %.2f max %.2f (range %.1f)' % (base + rel.min(), base + rel.max(), rel.max() - rel.min()))
    print('relative to start: min %.1f max %.1f' % (rel.min(), rel.max()))

    hq = np.round(rel * 10.0).astype(int)   # decimetres relative to the start elevation
    out = {
        'w': N, 'hn': N, 'x0': round(xmin, 2), 'y0': round(ymin, 2),
        'cw': round((xmax - xmin) / (N - 1), 4), 'ch': round((ymax - ymin) / (N - 1), 4),
        'base': round(base, 3), 'min': round(float(base + rel.min()), 2), 'max': round(float(base + rel.max()), 2),
        'h': hq.reshape(-1).tolist(),
        'waterFlattened': True,
    }
    with open(os.path.join(ROOT, 'data', 'elev_r10.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, separators=(',', ':'))

    # ---- inject into src/data.js (idempotent) ----
    terr = {'w': N, 'hn': N, 'x0': out['x0'], 'y0': out['y0'], 'cw': out['cw'], 'ch': out['ch'], 'base': out['base'], 'min': out['min'], 'max': out['max'], 'h': out['h']}
    terr_s = '"terrain":' + json.dumps(terr, separators=(',', ':'))
    if '"terrain":' in s:
        s2 = re.sub(r'"terrain":\{[^}]*\}', lambda mm: terr_s, s, count=1)
    else:
        k = s.rfind('}')
        s2 = s[:k] + ',' + terr_s + s[k:]
    with open(os.path.join(ROOT, 'src', 'data.js'), 'w', encoding='utf-8') as f:
        f.write(s2)
    print('data.js terrain injected:', len(s2), 'bytes (was', len(s), ')')

    # ---- roads grade check (using the same bilinear interpolation the game will use) ----
    def h_at(x, y):
        fx = (x - xmin) / ((xmax - xmin) / (N - 1)); fy = (y - ymin) / ((ymax - ymin) / (N - 1))
        fx = min(max(fx, 0), N - 1.001); fy = min(max(fy, 0), N - 1.001)
        i = int(fx); j = int(fy); ax = fx - i; ay = fy - j
        v = (rel[j, i] * (1 - ax) * (1 - ay) + rel[j, i + 1] * ax * (1 - ay) + rel[j + 1, i] * (1 - ax) * ay + rel[j + 1, i + 1] * ax * ay)
        return float(v)

    steep = {}
    allmax = 0
    for r in D['roads']:
        if r.get('br') or r.get('tn'):
            continue
        p = r['p']
        n = len(p) // 2
        mx = 0
        for j in range(n - 1):
            x1, y1, x2, y2 = p[2 * j], p[2 * j + 1], p[2 * j + 2], p[2 * j + 3]
            L = math.hypot(x2 - x1, y2 - y1)
            if L < 3:
                continue
            steps = max(1, int(L / 4))
            hs = [h_at(x1 + (x2 - x1) * t / steps, y1 + (y2 - y1) * t / steps) for t in range(steps + 1)]
            for t in range(steps):
                g = abs(hs[t + 1] - hs[t]) / (L / steps) * 100.0
                if g > mx:
                    mx = g
        if mx > 0:
            nm = r.get('n') or '(이름 없음)'
            steep[nm] = max(steep.get(nm, 0), mx)
        allmax = max(allmax, mx)
    top = sorted(steep.items(), key=lambda kv: -kv[1])[:12]
    print('max road grade: %.1f%%' % allmax)
    print('steepest named roads:')
    for nm, g in top:
        print('   %-18s %.1f%%' % (nm, g))

    # ---- PLOT ----
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from matplotlib import font_manager
    try:
        font_manager.fontManager.addfont('/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf')
        plt.rcParams['font.family'] = 'Noto Sans CJK KR'
        plt.rcParams['axes.unicode_minus'] = False
    except Exception:
        pass
    fig, ax = plt.subplots(figsize=(10, 10.5), dpi=110)
    ext = [xmin, xmax, ymin, ymax]
    imh = ax.imshow(rel, origin='lower', extent=ext, cmap='terrain', aspect='equal')
    cb = fig.colorbar(imh, ax=ax, shrink=0.8)
    cb.set_label('elevation relative to start (m)  —  Onyang start = %.1f m ASL' % base)
    for r in D['roads']:
        if r.get('c') in ('primary', 'secondary', 'tertiary', 'trunk', 'motorway', 'primary_link', 'secondary_link', 'tertiary_link') or r.get('n') in ('온천대로', '충무로', '문화로', '시민로'):
            p = r['p']; ax.plot(p[0::2], p[1::2], color='#ffffff', lw=0.5, alpha=0.45)
    for st in D['streams']:
        p = st['p']; ax.plot(p[0::2], p[1::2], color='#1e5f9e', lw=max(0.6, st['w'] / 14), alpha=0.7)
    for a in D['areas']:
        if a['t'] == 'water':
            p = a['p']; ax.fill(p[0::2], p[1::2], color='#1e5f9e', alpha=0.6)
    lm = D['landmarks']
    for key, col in (('station', '#ff2d2d'), ('cgv', '#ff2d2d'), ('chungmu', '#ff2d2d'), ('gokgyo', '#0b6b3a'), ('geumgok', '#ff2d2d'), ('cityhall', '#8a2be2')):
        L = lm.get(key)
        if not L: continue
        ax.plot(L[0], L[1], 'o', color=col, ms=5)
        ax.text(L[0] + 40, L[1] + 40, L[2], color='#111111', fontsize=8, fontweight='bold',
                bbox=dict(boxstyle='round,pad=0.15', fc='white', ec=col, alpha=0.85))
    # start marker
    ax.plot(641.7, -314.4, '*', color='gold', ms=14, mec='black')
    ax.text(680, -360, 'START (%.1f m)' % base, fontsize=8, fontweight='bold', bbox=dict(fc='white', alpha=0.8))
    ax.set_title('Round 10 — baked real elevation grid %dx%d (AWS Terrarium z14) ± start, m' % (N, N))
    ax.set_xlabel('world x (m, east)'); ax.set_ylabel('world y (m, north)')
    fig.tight_layout()
    fig.savefig(os.path.join(ROOT, 'shots', 'r10_elevation_map.png'))
    print('saved shots/r10_elevation_map.png')


if __name__ == '__main__':
    main()
