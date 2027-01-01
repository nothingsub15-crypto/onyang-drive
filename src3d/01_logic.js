/* [01_logic] world data + simulation logic, inherited from the 6-round Canvas version (rendering removed) */
var M = window.ONYANG;
if (!M) { return; }

/* ================= basics ================= */
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function lerp(a, b, t) { return a + (b - a) * t; }
function hsh(x, y, s) { var v = Math.sin(x * 12.9898 + y * 78.233 + (s || 0) * 37.719) * 43758.5453; return v - Math.floor(v); }
function hexToRgb(h) {
  if (h.charAt(0) === '#') { h = h.slice(1); }
  if (h.length === 3) { h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2); }
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function rgbHex(r, g, b) {
  r = r < 0 ? 0 : (r > 255 ? 255 : Math.round(r));
  g = g < 0 ? 0 : (g > 255 ? 255 : Math.round(g));
  b = b < 0 ? 0 : (b > 255 ? 255 : Math.round(b));
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}
function mixHex(a, b, t) {
  var A = hexToRgb(a), B = hexToRgb(b);
  return rgbHex(lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t));
}
var DEG = Math.PI / 180;
var RAD2DEG = 180 / Math.PI;
/* ================= round 10: reAL terrain — baked DEM grid (AWS Terrain Tiles z14), decimetres relative to the start elevation ================= */
var TERR = M.terrain || null;
/* TER(x, y): height of the ground in metres relative to the start point (0 = 온천대로 start, ~-17 at 곡교천 water, +18 at 금곡초, +239 on the far ridge).
   Piecewise-linear over the same diagonals as the terrain mesh triangles, so roads/buildings displaced with TER sit exactly on the ground mesh. */
function TER(x, y) {
  if (!TERR || !TERR.hn) { return 0; }
  var w = TERR.w, hn = TERR.hn;
  var fx = (x - TERR.x0) / TERR.cw, fy = (y - TERR.y0) / TERR.ch;
  if (fx < 0) { fx = 0; } else if (fx > w - 1.001) { fx = w - 1.001; }
  if (fy < 0) { fy = 0; } else if (fy > hn - 1.001) { fy = hn - 1.001; }
  var i = fx | 0, j = fy | 0, ax = fx - i, ay = fy - j;
  var H = TERR.h, k = j * w + i;
  var h00 = H[k], h10 = H[k + 1], h01 = H[k + w], h11 = H[k + w + 1];
  var v;
  if (ax >= ay) { v = h00 + ax * (h10 - h00) + ay * (h11 - h10); }
  else { v = h00 + ay * (h01 - h00) + ax * (h11 - h01); }
  return v * 0.1;          // decimetres -> metres
}
/* forward grade (rise / run) along heading a over ±d metres: + uphill, − downhill */
function TER_slope(x, y, a, d) {
  d = d || 2.4;
  var sx = Math.sin(a), sy = Math.cos(a);
  return (TER(x + sx * d, y + sy * d) - TER(x - sx * d, y - sy * d)) / (2 * d);
}
/* ================= state ================= */
var S = {
  state: 'start', mode: 'free', view: 0, night: false, dusk: false, sound: true, minimap: true, touch: false,
  t: 0, shake: 0, notice: '', noticeT: 0, collCd: 0,
  car: { x: 0, y: 0, a: 0, v: 0, vl: 0, steer: 0, steerMax: 0.55, slip: 0, prevYaw: 0, accel: 0, yawRate: 0, onRoad: true, offroad: false, road: '', carY: 0, onBridge: false, slopePitch: 0, slopeSin: 0,
    gear: 1, shiftT: 0, rpmN: 0.22, latAcc: 0, gripUse: 0 },   // round 11: lateral velocity vl, 6-speed auto gear, shift torque-dip timer, flywheel rpm
  lastRoad: { x: 0, y: 0, a: 0 }, keys: {},
  best: 0, mission: null, score: 0, touchBtns: [], resultTime: 0, fillOn: true, camYaw: 0, camLag: 0,
  noticeQ: [], newBest: false,
  // ---- round 11: ETS2-style cabin systems ----
  rain: false, radio: false, odo: 12458.0, trip: 0, fuel: 58, fuelWarnCd: 0, fuelEmptyCd: 0,
  sigL: false, sigR: false, haz: false, blinkT: 0, blinkOn: false, sigArmed: false, sigYaw: 0,
  cruise: { on: false, target: 0 }, wiperPhase: 0, cabinKick: 0, _surfKey: '',
  // ---- round 14: headlight switch (0 auto / 1 low beam on / 2 high beam on / 3 off) + horn ----
  headMode: 0, horn: false, hornT: 0, hornCount: 0
};
var kbdHold = {}, touchPtrs = {};
var cam = { x: 0, y: 0, z: 1.5, yaw: 0, pitch: 0.03, fov: 70 * DEG, f: 385, rx: 1, ry: 0, ux: 0, uy: 0, uz: 1, fx: 0, fy: 1, fz: 0, horizon: 270, DD: 420, fogA: 120, fogB: 400, narrow: false, short: false };
var NEAR = 0.28, W_ = 960, H_ = 540;

/* ================= world data ================= */
var roads = [], buildings = [], areas = [], streams = [], pois = [], platfs = [], rails = [], ovRoads = [];
var OV_MAX_Y = 9.5;
var bldGrid = {}, segGrid = {}, areaGrid = {}, miniSegs = [], miniGrid = {}, miniBlds = [], miniAreas = [];
var onewaySigns = [], noEntrySigns = [], yieldSigns = [], rbSigns = [], yieldLocs = [];
var trees = [], poles = [], wires = [], lampsF = [], sigF = [], parked = [], busF = [], guards = [], sleepers = [], ripples = [], roadLabels = [], railRuns = [];
var walls = [], fences = [], bollards = [], groundCells = [], plazaProps = [], landmarkPads = [], landmarkStructs = [];
var roadSigns = [], speedSigns = [], landmarkSigns = [], drains = [], arches = [];
var stationB = null;
var pedPaths = [], pedestrians = [], pedStats = {}, pedSeed = 20261229, pedFrameNo = 0, pedDrawn = 0;
var CELL = 16, ACELL = 32, GOFF = 1024, MCELL = 100;
var SUN_AZ = 248 * DEG, SUN_EL = 17 * DEG;   // round 13: lower afternoon sun (was 23 deg) for low-angle backlight / long shadows
var SUNX = Math.sin(SUN_AZ) * Math.cos(SUN_EL), SUNY = Math.cos(SUN_AZ) * Math.cos(SUN_EL), SUNZ = Math.sin(SUN_EL);
var SH_TAN = SUNZ / Math.cos(SUN_EL); // tan(elevation)
/* round 13: real gear-ratio steering — one physical state (front road-wheel steer angle c.steer, rad) and the steering
   wheel angle is exactly wheelAngle × STEER_RATIO (degrees). 15:1 class (14~16:1 real passenger car / SUV).
   Parked lock 0.56 rad (32.1 deg road wheel) -> 481 deg at the steering wheel (~2.7 turns lock to lock). */
var STEER_RATIO = 15.0;          // steering wheel deg per road wheel deg
var STEER_LOCK_MAX = 0.56;       // rad, full lock at standstill
var STEER_GRIP_A = 7.4;          // m/s^2 cornering budget used to size the speed-sensitive lock
var STEER_WHEEL_RATE_TURN = 720;    // deg/s at the steering wheel (turning into the lock)
var STEER_WHEEL_RATE_RETURN = 840;  // deg/s (releasing / counter-steering back)
var STEER_WHEEL_RATE_CASTER = 420;  // deg/s hands-off caster self-centering
var initialized = false;

var WALLC = ['#e7e0d3', '#dccfba', '#d5c8b1', '#cbc8c2', '#e4d9c5', '#bed3c8', '#d9b9a4', '#c8a58f', '#bd8d76', '#d8dad7', '#e1d3b1', '#c4cbd3', '#efe9dc', '#d0b9a3'];
var ROOFC = ['#7b7975', '#6e6d6a', '#84827d', '#67737e', '#766f68', '#7f7c76'];
var ROOFP = ['#4b4642', '#3f3d3b', '#56514b', '#3a4652', '#4f4439', '#5c4f45'];   // Korean dark slate / tile roofs
var SIGNS = ['#f4f1ea', '#d9483b', '#2e7d4f', '#1f5fa6', '#f2b632', '#33383d', '#e8e3d3', '#c9482e', '#25708c'];
var GEN_SIGN = ['상가', '식당', '분식', '카페', '마트', '약국', '미용실', '부동산', '세탁', '안경', '통신', '학원', '치킨', '호프', '꽃집', '철물', '수리', '의원', '한의원', '제과', '문구', '과일', '정육', '반찬', '이발', '사진관'];   // generic category words only (never brand names)
var CARC = ['#c9cdd2', '#2f3338', '#e8e6e1', '#6b7c93', '#8f3b32', '#3c5a42', '#b9b3a4', '#1f3c66', '#9aa0a6', '#d8d3c8'];
var CAR_HL = 2.315, CAR_HW = 0.935;   // SUV size 4.63 m x 1.87 m x 1.66 m (1:1 world metres)
var CAR_H = 1.66;
var FLOOR_H = 3.0, WIN_W = 1.2, WIN_H = 1.5, WIN_SILL = 0.95;  // storey 3 m, window 1.2 x 1.5 m
var HAZE_D = '#c9d6de', HAZE_N = '#141f33';   // horizon haze shared by sky bottom, fog and distant hills

function gkey(ix, iy) { return (ix + GOFF) * 4096 + (iy + GOFF); }
/* ---- round 6 helpers: roundabout zones, speed limit of a segment, shared signal cycle ---- */
function rbAt(x, y, pad) {
  var rbs = M.roundabouts || [];
  for (var i = 0; i < rbs.length; i++) { var rb = rbs[i]; var d = Math.hypot(x - rb.x, y - rb.y); if (d <= rb.ro + (pad || 0) + 1.5 && d >= rb.ri - (pad || 0) - 1.5) { return rb; } }
  return null;
}
function rbOnRing(x, y, pad) {
  var rbs = M.roundabouts || [];
  for (var i = 0; i < rbs.length; i++) { var rb = rbs[i]; var d = Math.hypot(x - rb.x, y - rb.y); if (Math.abs(d - rb.rc) <= rb.w / 2 + (pad || 0) + 1.0) { return rb; } }
  return null;
}
function rbSeg(r) { return r.rk === 1; }
function roadLimit(seg) {
  if (!seg) { return 0; }
  if (seg.ms) { return seg.ms; }
  var c = seg.c;
  if (c === 'primary' || c === 'secondary' || c === 'tertiary' || c === 'primary_link' || c === 'secondary_link' || c === 'tertiary_link') { if (c === 'primary' && seg.w >= 16) { return 60; } return 50; }
  if (c === 'residential' || c === 'living_street' || c === 'unclassified') { return 30; }
  return 0;
}
function sigState(ph, t) {
  // one shared cycle for signal heads and AI cars: 24 s = 11 green, 3 amber, 10 red
  var c = (t + ph) % 24; if (c < 0) { c += 24; }
  return c < 11 ? 0 : (c < 14 ? 1 : 2);
}
function addGrid(g, ix, iy, v) { var k = gkey(ix, iy); var a = g[k]; if (!a) { a = g[k] = []; } a.push(v); }
function getGrid(g, ix, iy) { return g[gkey(ix, iy)]; }

function makeStrip(flat, offL, offR) {
  var n = flat.length >> 1, L = [], R = [], i;
  for (i = 0; i < n; i++) {
    var i0 = i > 0 ? i - 1 : 0, i1 = i < n - 1 ? i + 1 : n - 1;
    var tx = flat[i1 * 2] - flat[i0 * 2], ty = flat[i1 * 2 + 1] - flat[i0 * 2 + 1];
    var l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    var px = flat[i * 2], py = flat[i * 2 + 1];
    L.push(px - ty * offL, py + tx * offL);
    R.push(px - ty * offR, py + tx * offR);
  }
  var out = L.slice();
  for (i = n - 1; i >= 0; i--) { out.push(R[i * 2], R[i * 2 + 1]); }
  return out;
}
function pointInPoly(x, y, flat) {
  var n = flat.length >> 1, inside = false;
  for (var i = 0, j = n - 1; i < n; j = i++) {
    var xi = flat[2 * i], yi = flat[2 * i + 1], xj = flat[2 * j], yj = flat[2 * j + 1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) { inside = !inside; }
  }
  return inside;
}
function convexHull(pts) {
  var p = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
  var cr = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
  var lo = [], up = [], i;
  for (i = 0; i < p.length; i++) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p[i]) <= 0) { lo.pop(); } lo.push(p[i]); }
  for (i = p.length - 1; i >= 0; i--) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p[i]) <= 0) { up.pop(); } up.push(p[i]); }
  lo.pop(); up.pop();
  return lo.concat(up);
}
function flatPolyArea(flat) {
  var s = 0, n = flat.length >> 1;
  for (var i = 0; i < n; i++) { var j = (i + 1) % n; s += flat[2 * i] * flat[2 * j + 1] - flat[2 * j] * flat[2 * i + 1]; }
  return s / 2;
}
function polyCentroidFlat(flat) {
  var a = flatPolyArea(flat), n = flat.length >> 1, cx = 0, cy = 0;
  if (Math.abs(a) < 1e-6) { for (var i = 0; i < n; i++) { cx += flat[2 * i]; cy += flat[2 * i + 1]; } return [cx / n, cy / n]; }
  for (var j = 0; j < n; j++) {
    var k = (j + 1) % n, x1 = flat[2 * j], y1 = flat[2 * j + 1], x2 = flat[2 * k], y2 = flat[2 * k + 1];
    var f = x1 * y2 - x2 * y1; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

function initWorld() {
  var i, j, k;
  /* ---- roads ---- */
  for (i = 0; i < M.roads.length; i++) {
    var r = M.roads[i];
    var pts = r.p, n = pts.length >> 1;
    var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    for (j = 0; j < n; j++) { var x = pts[2 * j], y = pts[2 * j + 1]; if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y; }
    var cx = (minx + maxx) / 2, cy = (miny + maxy) / 2;
    var rad = Math.hypot(maxx - minx, maxy - miny) / 2;
    var rd = {
      n: r.n, c: r.c, w: r.w, o: r.o, b: r.b, sw: r.sw, pts: pts, minx: minx, maxx: maxx, miny: miny, maxy: maxy,
      cx: cx, cy: cy, rad: rad, seed: hsh(i, 3, 1), i: i, ln: r.ln || 0, rk: r.rk || 0, ms: r.ms || 0, pk: r.pk || 0, al: r.al || 0, tn: r.tn || 0,
      br: r.br || 0, ly: r.ly || 0, bh: r.bh || 0, ov: null,
      roadPoly: makeStrip(pts, r.w / 2, -r.w / 2),
      swPolyL: r.sw > 0.05 ? makeStrip(pts, r.w / 2 + r.sw, r.w / 2) : null,
      swPolyR: r.sw > 0.05 ? makeStrip(pts, -r.w / 2, -r.w / 2 - r.sw) : null,
      curbL: r.sw > 0.05 ? makeStrip(pts, r.w / 2 + 0.32, r.w / 2) : null,
      curbR: r.sw > 0.05 ? makeStrip(pts, -r.w / 2, -r.w / 2 - 0.32) : null,
      edgeL: makeStrip(pts, r.w / 2 - 0.38, r.w / 2 - 0.16),
      edgeR: makeStrip(pts, -r.w / 2 + 0.16, -r.w / 2 + 0.38)
    };
    // surface variation: gutter bands along the kerb and worn patches (deterministic)
    if (r.c !== 'service' && r.c !== 'track' && r.c !== 'pedestrian' && !r.b) {
      rd.gutL = makeStrip(pts, r.w / 2 - 0.12, r.w / 2 - 0.72);
      rd.gutR = makeStrip(pts, -r.w / 2 + 0.72, -r.w / 2 + 0.12);
      // wheel-track wear bands (slightly polished asphalt where tyres run)
      rd.wearL = makeStrip(pts, -r.w * 0.13, -r.w * 0.27);
      rd.wearR = makeStrip(pts, r.w * 0.13, r.w * 0.27);
    }
    // round 9: elevated road overpass profile — smooth ramps (smoothstep) at both ends, flat deck in between
    if (r.br) {
      var Lv = 0; for (j = 0; j < n - 1; j++) { Lv += Math.hypot(pts[2 * j + 2] - pts[2 * j], pts[2 * j + 3] - pts[2 * j + 1]); }
      var bhv = r.bh || 6.4;
      var rmp = Math.min(Math.max(40, bhv * 10), Math.max(8, Lv * 0.42));
      rd.ov = { bh: bhv, L: Lv, ramp: Math.max(1, rmp), heff: Math.min(bhv, rmp * 0.11) };
      ovRoads.push(rd);
    }
    rd.patches = [];
    for (j = 0; j < n - 1; j++) {
      var pxa = pts[2 * j], pya = pts[2 * j + 1], pxb = pts[2 * j + 2], pyb = pts[2 * j + 3];
      var pdx = pxb - pxa, pdy = pyb - pya, pdl = Math.hypot(pdx, pdy);
      if (pdl < 5) { continue; }
      var ph1 = hsh(pxa, pya, 131), ph2 = hsh(pxa, pya, 133), ph3 = hsh(pxa, pya, 135);
      if (ph1 > 0.42) { continue; }
      var ptx = pdx / pdl, pty = pdy / pdl, pnx = -pty, pny = ptx;
      var plen = pdl * (0.35 + ph2 * 0.45), pw = r.w * (0.25 + ph3 * 0.35);
      var mxx = (pxa + pxb) / 2 + ptx * (ph2 - 0.5) * pdl * 0.2, myy = (pya + pyb) / 2 + pty * (ph2 - 0.5) * pdl * 0.2;
      var poff = (ph3 - 0.5) * (r.w * 0.5 - pw * 0.5 - 0.9) * 2;
      var pcx = mxx + pnx * poff, pcy = myy + pny * poff;
      rd.patches.push([pcx - ptx * plen / 2 - pnx * pw / 2, pcy - pty * plen / 2 - pny * pw / 2,
        pcx + ptx * plen / 2 - pnx * pw / 2, pcy + pty * plen / 2 - pny * pw / 2,
        pcx + ptx * plen / 2 + pnx * pw / 2, pcy + pty * plen / 2 + pny * pw / 2,
        pcx - ptx * plen / 2 + pnx * pw / 2, pcy - pty * plen / 2 + pny * pw / 2, ph1 < 0.2 ? 0 : 1]);
    }
    roads.push(rd);
    // segments + grids
    var sAcc = 0;
    for (j = 0; j < n - 1; j++) {
      var x1 = pts[2 * j], y1 = pts[2 * j + 1], x2 = pts[2 * j + 2], y2 = pts[2 * j + 3];
      var seg = { x1: x1, y1: y1, x2: x2, y2: y2, w: r.w, sw: r.sw, o: r.o, b: r.b, ri: i, n: r.n, c: r.c, len: Math.hypot(x2 - x1, y2 - y1),
        ln: r.ln || 0, rk: r.rk || 0, ms: r.ms || 0, pk: r.pk || 0, al: r.al || 0, tn: r.tn || 0, br: r.br || 0, ov: rd.ov || null, s0: sAcc };
      sAcc += seg.len;
      var ix0 = Math.floor((Math.min(x1, x2) - r.w - 2) / CELL), ix1 = Math.floor((Math.max(x1, x2) + r.w + 2) / CELL);
      var iy0 = Math.floor((Math.min(y1, y2) - r.w - 2) / CELL), iy1 = Math.floor((Math.max(y1, y2) + r.w + 2) / CELL);
      if ((ix1 - ix0) * (iy1 - iy0) > 400) continue;
      for (var gx = ix0; gx <= ix1; gx++) { for (var gy = iy0; gy <= iy1; gy++) { addGrid(segGrid, gx, gy, seg); } }
      // minimap (round 6: every drivable road with class/name/width; track excluded)
      if (r.c !== 'track') {
        var ms = { x1: x1, y1: y1, x2: x2, y2: y2, major: (r.c === 'primary' || r.c === 'secondary' || r.c === 'tertiary' || r.c === 'primary_link' || r.c === 'secondary_link' || r.c === 'tertiary_link') ? 1 : 0, c: r.c, n: r.n || '', w: r.w, rk: r.rk || 0, o: r.o };
        miniSegs.push(ms);
      }
    }
  }
  for (i = 0; i < miniSegs.length; i++) {
    var m = miniSegs[i];
    var ax = Math.floor(Math.min(m.x1, m.x2) / MCELL), bx = Math.floor(Math.max(m.x1, m.x2) / MCELL);
    var ay = Math.floor(Math.min(m.y1, m.y2) / MCELL), by = Math.floor(Math.max(m.y1, m.y2) / MCELL);
    if ((bx - ax) > 4 || (by - ay) > 4) continue;
    for (var qx = ax; qx <= bx; qx++) { for (var qy = ay; qy <= by; qy++) { addGrid(miniGrid, qx, qy, m); } }
  }

  /* ---- buildings (real OSM + approximate infill) ---- */
  var srcB = M.buildings.slice();
  if (M.fill) { for (i = 0; i < M.fill.length; i++) { var ff = M.fill[i]; srcB.push({ k: ff.t === 2 ? 'apartments' : (ff.t ? 'commercial' : 'house'), h: ff.h, p: ff.p, x: ff.x, y: ff.y, fill: 1 }); } }
  for (i = 0; i < srcB.length; i++) {
    var s = srcB[i];
    var p = s.p, np = p.length >> 1;
    var bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9;
    for (j = 0; j < np; j++) { var px = p[2 * j], py = p[2 * j + 1]; if (px < bx0) bx0 = px; if (px > bx1) bx1 = px; if (py < by0) by0 = py; if (py > by1) by1 = py; }
    var area = Math.abs(flatPolyArea(p));
    var ctr = polyCentroidFlat(p);
    var kind = s.k || 'yes', nm = s.n || '';
    var a = flatPolyArea(p);
    var ccw = a > 0;
    var floors = Math.max(1, Math.round(s.h / 3));
    var house = (floors <= 2 && area < 260 && (kind === 'house' || kind === 'detached' || kind === 'yes' || kind === 'residential' || kind === 'roof' || kind === 'garage' || kind === 'shed' || kind === 'bungalow'));
    var apt = kind === 'apartments' || kind === 'dormitory' || nm.indexOf('아파트') >= 0;
    var villa = !apt && (kind === 'terrace' || kind === 'residential' || nm.indexOf('빌라') >= 0 || nm.indexOf('맨션') >= 0 || nm.indexOf('빌라트') >= 0);
    var hasShop = !house && !apt && !villa && s.h > 4.5 && (kind === 'commercial' || kind === 'retail' || kind === 'yes' || !!s.sign) && !s.fill;
    var pal;
    var hv = hsh(s.x, s.y, 7);
    if (apt) { pal = 12; }
    else if (kind === 'school' || kind === 'university' || kind === 'college' || kind === 'kindergarten') { pal = 2; }
    else if (kind === 'hospital' || kind === 'train_station') { pal = 11; }
    else if (kind === 'commercial' || kind === 'retail' || kind === 'office' || kind === 'industrial' || kind === 'warehouse') { pal = hv < 0.5 ? 9 : 11; }
    else if (kind === 'hotel' || kind === 'church' || kind === 'civic' || kind === 'public' || kind === 'government') { pal = 0; }
    else { pal = Math.floor(hv * WALLC.length); if (pal === 12) { pal = 3; } }
    var roofCol = ROOFC[Math.floor(hsh(s.x, s.y, 11) * ROOFC.length)];
    var houseRoof = ROOFP[Math.floor(hsh(s.x, s.y, 13) * ROOFP.length)];
    var b = {
      pts: p, n: nm, h: s.h, k: kind, cx: ctr[0], cy: ctr[1], x: s.x, y: s.y, minx: bx0, maxx: bx1, miny: by0, maxy: by1,
      rad: Math.hypot(bx1 - bx0, by1 - by0) / 2, area: area, floors: floors, ccw: ccw, house: house, pal: pal, roofCol: roofCol, houseRoof: houseRoof,
      sign: s.fill ? '' : nm, seed: hsh(s.x * 0.13, s.y * 0.17, 3), signCol: SIGNS[Math.floor(hsh(s.x, s.y, 17) * SIGNS.length)],
      shop: !!(s.a || s.s), i: i, sh: null, f: s.fill ? 1 : 0, av: hsh(s.x, s.y, 19), villa: villa, hasShop: hasShop
    };
    if (s.fill) { b.pal = kind === 'apartments' ? 12 : (house ? Math.floor(hv * WALLC.length) % WALLC.length : (hv < 0.5 ? 9 : 11)); b.hasShop = !house && kind !== 'apartments'; b.villa = kind === 'house' && s.h >= 12; }
    // shadow hull (precomputed, sun fixed)
    var sl = s.h / SH_TAN;
    var sx = -SUNX * sl, sy = -SUNY * sl;
    var hpts = [];
    for (j = 0; j < np; j++) { hpts.push([p[2 * j], p[2 * j + 1]]); hpts.push([p[2 * j] + sx, p[2 * j + 1] + sy]); }
    var hull = convexHull(hpts);
    b.sh = [];
    for (j = 0; j < hull.length; j++) { b.sh.push(hull[j][0], hull[j][1]); }
    buildings.push(b);
    var gx0 = Math.floor(bx0 / CELL), gx1 = Math.floor(bx1 / CELL), gy0 = Math.floor(by0 / CELL), gy1 = Math.floor(by1 / CELL);
    if ((gx1 - gx0 + 1) * (gy1 - gy0 + 1) <= 400) {
      for (var gx2 = gx0; gx2 <= gx1; gx2++) { for (var gy2 = gy0; gy2 <= gy1; gy2++) { addGrid(bldGrid, gx2, gy2, b); } }
    }
  }

  /* ---- parcels: lawns/yards around houses, aprons around other buildings, driveways to the road ---- */
  for (i = 0; i < buildings.length; i++) {
    var pb = buildings[i];
    var isHouse = pb.house;
    var pm = isHouse ? (pb.f ? 2.8 : 2.3) : 1.5;
    var psc = 1 + pm / Math.sqrt(pb.area / Math.PI);
    var ppts = [];
    for (j = 0; j < pb.pts.length; j += 2) { ppts.push(pb.cx + (pb.pts[j] - pb.cx) * psc, pb.cy + (pb.pts[j + 1] - pb.cy) * psc); }
    var phv = hsh(pb.x * 0.31, pb.y * 0.29, 211);
    if (isHouse) {
      var yardCol = phv < 0.14 ? (phv < 0.07 ? '#9a947a' : '#928c73')
        : (phv < 0.5 ? (phv < 0.33 ? '#85986e' : '#7d9068')
        : (phv < 0.8 ? (phv < 0.66 ? '#8c9c74' : '#84936d') : (phv < 0.9 ? '#98a07b' : '#8f9874')));
      pb.parcel = { pts: ppts, col: yardCol, hedge: phv < 0.72 };
    } else {
      pb.parcel = { pts: ppts, col: pb.pal === 12 ? '#8a936f' : (phv < 0.5 ? '#8f8c84' : '#98948a'), hedge: false };
    }
    pb.drv = null;
    if (isHouse) {
      var nbH = nearestSeg(pb.cx, pb.cy, 2);
      if (nbH && nbH.d > nbH.s.w / 2 + 0.5 && nbH.d < nbH.s.w / 2 + nbH.s.sw + 17) {
        var rdx = nbH.qx - pb.cx, rdy = nbH.qy - pb.cy, rdl = Math.hypot(rdx, rdy) || 1;
        rdx /= rdl; rdy /= rdl;
        var tStart = 0, kt;
        for (kt = 0; kt < rdl; kt += 0.4) { if (!pointInPoly(pb.cx + rdx * kt, pb.cy + rdy * kt, pb.pts)) { tStart = kt; break; } }
        var tEnd = rdl - (nbH.s.w / 2 + nbH.s.sw + 0.25);
        if (tStart > 0 && tEnd - tStart > 1.4) {
          var dwid = 1.15, dnxx = -rdy, dnyy = rdx;
          var sx0 = pb.cx + rdx * tStart, sy0 = pb.cy + rdy * tStart, ex0 = pb.cx + rdx * tEnd, ey0 = pb.cy + rdy * tEnd;
          pb.drv = [sx0 - dnxx * dwid, sy0 - dnyy * dwid, ex0 - dnxx * dwid, ey0 - dnyy * dwid,
            ex0 + dnxx * dwid, ey0 + dnyy * dwid, sx0 + dnxx * dwid, sy0 + dnyy * dwid];
        }
      }
    }
  }
  /* ---- coarse ground cells: deterministic patchwork of muted lawn greens (town) and farm earth (rural edge) ---- */
  var GC = 64;
  var bxG = M.bbox, oxG = M.origin, kxG = 111320 * Math.cos(oxG[0] * Math.PI / 180), kyG = 110540;
  var gcx0 = Math.floor(((bxG[1] - oxG[1]) * kxG) / GC) * GC - GC, gcx1 = Math.ceil(((bxG[3] - oxG[1]) * kxG) / GC) * GC + GC;
  var gcy0 = Math.floor(((bxG[0] - oxG[0]) * kyG) / GC) * GC - GC, gcy1 = Math.ceil(((bxG[2] - oxG[0]) * kyG) / GC) * GC + GC;
  for (var gcx = gcx0; gcx < gcx1; gcx += GC) {
    for (var gcy = gcy0; gcy < gcy1; gcy += GC) {
      var gh = hsh(gcx * 0.013, gcy * 0.017, 223);
      var dc = Math.hypot(gcx + GC / 2 - 560, gcy + GC / 2 + 100);
      var rural = clamp((dc - 780) / 220, 0, 1);
      var coreCols = ['#8a9474', '#848f6e', '#909a79', '#878e73', '#8d9878'];
      var farmCols = ['#9b9072', '#938969', '#a39877', '#8e8566'];
      var ccol = rural > 0.5 ? farmCols[Math.floor(gh * farmCols.length) % farmCols.length] : coreCols[Math.floor(gh * coreCols.length) % coreCols.length];
      if (rural > 0.25 && rural < 0.75) { ccol = mixHex(coreCols[Math.floor(gh * 5) % 5], farmCols[Math.floor(gh * 4) % 4], rural); }
      groundCells.push({ x: gcx, y: gcy, w: GC, h: GC, col: ccol, mx: gcx + GC / 2, my: gcy + GC / 2 });
    }
  }

  /* ---- mark junction crossings so minor roads' centre lines do not run across bigger roads ---- */
  for (i = 0; i < roads.length; i++) {
    var rs = roads[i];
    var sk = [];
    if (rs.w >= 5.6) {
      var ps = rs.pts, ns = ps.length >> 1;
      for (j = 0; j < ns - 1; j++) {
        var mjx = (ps[2 * j] + ps[2 * j + 2]) / 2, mjy = (ps[2 * j + 1] + ps[2 * j + 3]) / 2;
        var ci2 = Math.floor(mjx / CELL), cj2 = Math.floor(mjy / CELL), cross = false;
        for (var ggx = ci2 - 1; ggx <= ci2 + 1 && !cross; ggx++) {
          for (var ggy = cj2 - 1; ggy <= cj2 + 1 && !cross; ggy++) {
            var arr2 = getGrid(segGrid, ggx, ggy); if (!arr2) { continue; }
            for (var ai = 0; ai < arr2.length; ai++) {
              var sg2 = arr2[ai]; if (sg2.ri === i) { continue; }
              var ddx2 = sg2.x2 - sg2.x1, ddy2 = sg2.y2 - sg2.y1, ll2 = ddx2 * ddx2 + ddy2 * ddy2;
              var tt2 = ll2 > 1e-6 ? clamp(((mjx - sg2.x1) * ddx2 + (mjy - sg2.y1) * ddy2) / ll2, 0, 1) : 0;
              var dd2 = Math.hypot(mjx - (sg2.x1 + ddx2 * tt2), mjy - (sg2.y1 + ddy2 * tt2));
              if (dd2 < sg2.w * 0.5 * 0.85 + 0.4) { cross = true; break; }
            }
          }
        }
        sk.push(cross);
      }
    }
    rs.skipC = sk;
  }

  /* ---- POIs (named places) ---- */
  for (i = 0; i < M.pois.length; i++) { var po = M.pois[i]; pois.push({ c: po.c, k: po.k, n: po.n, x: po.x, y: po.y }); }

  /* ---- plazas (closed pedestrian areas) ---- */
  function addAreaRec(t, nm, fp, ax, ay, aa) {
    var nf = fp.length >> 1, ax0 = 1e9, ax1 = -1e9, ay0 = 1e9, ay1 = -1e9;
    for (var jj = 0; jj < nf; jj++) { var fx = fp[2 * jj], fy = fp[2 * jj + 1]; if (fx < ax0) ax0 = fx; if (fx > ax1) ax1 = fx; if (fy < ay0) ay0 = fy; if (fy > ay1) ay1 = fy; }
    var a2 = { t: t, n: nm || '', pts: fp, minx: ax0, maxx: ax1, miny: ay0, maxy: ay1, x: ax, y: ay, a: aa, i: areas.length };
    areas.push(a2);
    var qx0 = Math.floor(ax0 / ACELL), qx1 = Math.floor(ax1 / ACELL), qy0 = Math.floor(ay0 / ACELL), qy1 = Math.floor(ay1 / ACELL);
    if ((qx1 - qx0 + 1) * (qy1 - qy0 + 1) <= 900) {
      for (var qx2 = qx0; qx2 <= qx1; qx2++) { for (var qy2 = qy0; qy2 <= qy1; qy2++) { addGrid(areaGrid, qx2, qy2, a2); } }
    }
  }
  if (M.plazas) { for (i = 0; i < M.plazas.length; i++) { var pl = M.plazas[i]; addAreaRec('ped', pl.n, pl.p, pl.x, pl.y, pl.a); } }

  /* ---- areas ---- */
  for (i = 0; i < M.areas.length; i++) {
    var ar = M.areas[i];
    if (ar.t.indexOf('lu:') === 0 && ar.t !== 'lu:residential' && ar.t !== 'lu:commercial' && ar.t !== 'lu:retail' && ar.t !== 'lu:construction' && ar.t !== 'lu:industrial') { continue; }
    // drop areas that duplicate building footprints or are tiny
    if (ar.a > 60000) { continue; }
    var fp = ar.p, nf = fp.length >> 1;
    addAreaRec(ar.t, ar.n, fp, ar.x, ar.y, ar.a);
  }

  /* ---- pedestrian plazas: precomputed paving (2.5 m tile grid, 8 m tone blocks), painted bus / taxi boxes,
     kerb outline, tactile strip and a few benches / planters. Generic words only ("버스", "택시"). ---- */
  for (i = 0; i < areas.length; i++) {
    var qz = areas[i];
    if (qz.t !== 'ped') { continue; }
    var qp = qz.pts, qn = qp.length >> 1, ee;
    var pIn = function (x, y) { return pointInPoly(x, y, qp); };
    var TILE = 2.5, tls = [], gv;
    for (gv = Math.ceil(qz.miny / TILE) * TILE; gv < qz.maxy; gv += TILE) {
      var xi = [];
      for (ee = 0; ee < qn; ee++) {
        var eo = (ee + 1) % qn, ya = qp[2 * ee + 1], yb = qp[2 * eo + 1];
        if ((ya > gv) !== (yb > gv)) { var tt = (gv - ya) / (yb - ya); xi.push(qp[2 * ee] + (qp[2 * eo] - qp[2 * ee]) * tt); }
      }
      xi.sort(function (a, b) { return a - b; });
      for (ee = 0; ee + 1 < xi.length; ee += 2) { if (xi[ee + 1] - xi[ee] > 1.2) { tls.push([xi[ee], gv, xi[ee + 1], gv]); } }
    }
    for (gv = Math.ceil(qz.minx / TILE) * TILE; gv < qz.maxx; gv += TILE) {
      var yi = [];
      for (ee = 0; ee < qn; ee++) {
        var eo2 = (ee + 1) % qn, xa = qp[2 * ee], xb = qp[2 * eo2];
        if ((xa > gv) !== (xb > gv)) { var tt2 = (gv - xa) / (xb - xa); yi.push(qp[2 * ee + 1] + (qp[2 * eo2 + 1] - qp[2 * ee + 1]) * tt2); }
      }
      yi.sort(function (a, b) { return a - b; });
      for (ee = 0; ee + 1 < yi.length; ee += 2) { if (yi[ee + 1] - yi[ee] > 1.2) { tls.push([gv, yi[ee], gv, yi[ee + 1]]); } }
    }
    qz.tiles = tls;
    var P8 = 8, ptc = [];
    for (var pyv = Math.floor(qz.miny / P8) * P8; pyv < qz.maxy; pyv += P8) {
      for (var pxv = Math.floor(qz.minx / P8) * P8; pxv < qz.maxx; pxv += P8) {
        if (pIn(pxv + 4, pyv + 4) && pIn(pxv + 0.5, pyv + 0.5) && pIn(pxv + P8 - 0.5, pyv + 0.5) && pIn(pxv + P8 - 0.5, pyv + P8 - 0.5) && pIn(pxv + 0.5, pyv + P8 - 0.5)) {
          var ph = hsh(pxv * 0.37, pyv * 0.41, 311);
          ptc.push([pxv + 0.12, pyv + 0.12, pxv + P8 - 0.12, pyv + 0.12, pxv + P8 - 0.12, pyv + P8 - 0.12, pxv + 0.12, pyv + P8 - 0.12, ph < 0.34 ? 1 : (ph < 0.67 ? 0 : 2)]);
        }
      }
    }
    qz.patches = ptc;
    // street edge = the long plaza edge facing a road; a primary road (온천대로) is preferred
    var bE = -1, bD = 1e9;
    for (ee = 0; ee < qn; ee++) {
      var eo3 = (ee + 1) % qn, emx0 = (qp[2 * ee] + qp[2 * eo3]) / 2, emy0 = (qp[2 * ee + 1] + qp[2 * eo3 + 1]) / 2;
      var elen0 = Math.hypot(qp[2 * eo3] - qp[2 * ee], qp[2 * eo3 + 1] - qp[2 * ee + 1]);
      if (elen0 < 20) { continue; }
      var nbs = nearestSeg(emx0, emy0, 2);
      if (!nbs) { continue; }
      var scE = nbs.d * (nbs.s.c === 'primary' ? 0.5 : 1);
      if (scE < bD) { bD = scE; bE = ee; }
    }
    qz.marks = []; qz.tactile = []; qz.kerb = qp; qz.edge = null;
    var props = [];
    var propHit = function (x, y, pad) {
      for (var q = 0; q < props.length; q++) { if (Math.hypot(props[q].x - x, props[q].y - y) < (pad || 6.5)) { return true; } }
      for (var m2 = 0; m2 < qz.marks.length; m2++) { var mk = qz.marks[m2]; if (Math.abs((x - mk.cx) * mk.nx + (y - mk.cy) * mk.ny) < mk.W * 0.5 + 1.2 && Math.abs((x - mk.cx) * mk.tx + (y - mk.cy) * mk.ty) < mk.L * 0.5 + 1.2) { return true; } }
      return false;
    };
    if (bE >= 0) {
      var ea = [qp[2 * bE], qp[2 * bE + 1]], ebI = (bE + 1) % qn, eb = [qp[2 * ebI], qp[2 * ebI + 1]];
      var elen = Math.hypot(eb[0] - ea[0], eb[1] - ea[1]);
      var etx = (eb[0] - ea[0]) / elen, ety = (eb[1] - ea[1]) / elen;
      var emx = (ea[0] + eb[0]) / 2, emy = (ea[1] + eb[1]) / 2;
      var inx = qz.x - emx, iny = qz.y - emy, inl = Math.hypot(inx, iny) || 1; inx /= inl; iny /= inl;
      // round 7: the road-facing kerb edge shared with the 3D plaza builder (border band, kerb curb, bollards)
      qz.edge = { ax: ea[0], ay: ea[1], bx: eb[0], by: eb[1], tx: etx, ty: ety, nx: inx, ny: iny, len: elen };
      // a painted box parallel to the kerb edge: s = shift along the edge (m), inset = distance into the plaza
      var tryMark = function (label, L, Wd, s0s) {
        for (var si = 0; si < s0s.length; si++) {
          var s = s0s[si];
          var ccx = emx + etx * s + inx * (2.0 + Wd * 0.5), ccy = emy + ety * s + iny * (2.0 + Wd * 0.5);
          var ok = true;
          for (var q1 = -1; q1 <= 1 && ok; q1++) { for (var q2 = -1; q2 <= 1 && ok; q2++) {
            if (!pIn(ccx + etx * L * 0.5 * q1 + inx * Wd * 0.5 * q2, ccy + ety * L * 0.5 * q1 + iny * Wd * 0.5 * q2)) { ok = false; }
            if (Math.hypot(ccx + etx * L * 0.5 * q1 + inx * Wd * 0.5 * q2 - emx, ccy + ety * L * 0.5 * q1 + iny * Wd * 0.5 * q2 - emy) < 5.5) { ok = false; }   // keep clear of the corner road
          } }
          if (ok && !propHit(ccx, ccy, 1.5)) { qz.marks.push({ label: label, cx: ccx, cy: ccy, tx: etx, ty: ety, nx: inx, ny: iny, L: L, W: Wd, kind: qz.marks.length }); return true; }
        }
        return false;
      };
      tryMark('버스', 13, 3.2, [0, 6, -6, 10, -10, 3, -3, 14, -14]);
      tryMark('택시', 6.4, 3.0, [-11, 11, -15, 15, 0, -8, 8]);
    }
    // tactile paving strip (yellow braille blocks) from the plaza side facing the station to the kerb edge
    if (qz.marks.length) {
      var bm = qz.marks[0];
      var tEnd = [bm.cx - bm.nx * (bm.W * 0.5 + 0.4), bm.cy - bm.ny * (bm.W * 0.5 + 0.4)];
      var tStart = [qz.x + (tEnd[0] - qz.x) * -0.85, qz.y + (tEnd[1] - qz.y) * -0.85];
      // pull the far end back until the whole strip is inside the plaza
      var frac = 1.0; while (frac > 0.15 && !pIn(qz.x + (tStart[0] - qz.x) * frac, qz.y + (tStart[1] - qz.y) * frac)) { frac -= 0.05; }
      var tA = [qz.x + (tStart[0] - qz.x) * frac, qz.y + (tStart[1] - qz.y) * frac];
      var tLen = Math.hypot(tEnd[0] - tA[0], tEnd[1] - tA[1]);
      var ttx = (tEnd[0] - tA[0]) / (tLen || 1), tty = (tEnd[1] - tA[1]) / (tLen || 1), tnx = -tty, tny = ttx;
      var segs = Math.ceil(tLen / 6);
      for (var ts = 0; ts < segs; ts++) {
        var a0s = ts / segs, a1s = (ts + 1) / segs;
        var xa2 = tA[0] + (tEnd[0] - tA[0]) * a0s, ya2 = tA[1] + (tEnd[1] - tA[1]) * a0s;
        var xb2 = tA[0] + (tEnd[0] - tA[0]) * a1s, yb2 = tA[1] + (tEnd[1] - tA[1]) * a1s;
        qz.tactile.push([xa2 + tnx * 0.3, ya2 + tny * 0.3, xb2 + tnx * 0.3, yb2 + tny * 0.3, xb2 - tnx * 0.3, yb2 - tny * 0.3, xa2 - tnx * 0.3, ya2 - tny * 0.3]);
      }
    }
    // benches and planters on a 5 m lattice inside the plaza, kept off the marks, the tactile strip and the edges
    var nearTact = function (x, y) {
      for (var q = 0; q < qz.tactile.length; q++) {
        var tq = qz.tactile[q]; var tmx = (tq[0] + tq[4]) * 0.5, tmy = (tq[1] + tq[5]) * 0.5;
        if (Math.hypot(x - tmx, y - tmy) < 7) { return true; }
      }
      return false;
    };
    var edgeClear = function (x, y, r) { return pIn(x + r, y) && pIn(x - r, y) && pIn(x, y + r) && pIn(x, y - r) && pIn(x + r * 0.7, y + r * 0.7) && pIn(x - r * 0.7, y - r * 0.7) && pIn(x + r * 0.7, y - r * 0.7) && pIn(x - r * 0.7, y + r * 0.7); };
    var wantProps = qz.a > 1500 ? 12 : 0;
    for (var py2 = Math.floor(qz.miny / 5) * 5 + 2.5; py2 < qz.maxy && props.length < wantProps; py2 += 5) {
      for (var px2 = Math.floor(qz.minx / 5) * 5 + 2.5; px2 < qz.maxx && props.length < wantProps; px2 += 5) {
        var ph2 = hsh(px2 * 0.73, py2 * 0.59, 313);
        if (ph2 > 0.16) { continue; }
        if (!edgeClear(px2, py2, 2.2)) { continue; }
        if (nearTact(px2, py2) || propHit(px2, py2, 6.5)) { continue; }
        if (bldAt(px2, py2, 1.5).length) { continue; }
        var isPlanter = (props.length % 2 === 0);
        var pr = { x: px2, y: py2, a: (hsh(px2, py2, 317) - 0.5) * 0.6, planter: isPlanter, seed: hsh(px2, py2, 319) };
        props.push(pr); plazaProps.push(pr);
      }
    }
  }

  /* ---- streams ---- */
  for (i = 0; i < M.streams.length; i++) {
    var st = M.streams[i];
    var sp = makeStrip(st.p, st.w / 2, -st.w / 2);
    var st2 = { n: st.n, w: st.w, pts: st.p, poly: sp, i: i, eL: offsetLine(st.p, st.w / 2 - 0.2), eR: offsetLine(st.p, -st.w / 2 + 0.2) };
    streams.push(st2);
    // ripples
    var tot = 0, len = st.p.length >> 1;
    for (j = 0; j < len - 1; j++) {
      var rx1 = st.p[2 * j], ry1 = st.p[2 * j + 1], rx2 = st.p[2 * j + 2], ry2 = st.p[2 * j + 3];
      var dl = Math.hypot(rx2 - rx1, ry2 - ry1); tot += dl;
      var tx2 = (rx2 - rx1) / (dl || 1), ty2 = (ry2 - ry1) / (dl || 1);
      // parallel ripple lines at offsets
      for (var oi = -2; oi <= 2; oi++) {
        var off = oi * st.w * 0.17;
        ripples.push([rx1 - ty2 * off, ry1 + tx2 * off, rx2 - ty2 * off, ry2 + tx2 * off, hsh(j, oi, i)]);
      }
    }
  }

  /* ---- platforms, rail ---- */
  for (i = 0; i < M.platforms.length; i++) { platfs.push(M.platforms[i].p); }
  for (i = 0; i < M.rails.length; i++) {
    var rr = M.rails[i];
    railRuns.push(rr);
    rr.L = 0; for (j = 0; j < rr.p.length / 2 - 1; j++) { rr.L += Math.hypot(rr.p[2 * j + 2] - rr.p[2 * j], rr.p[2 * j + 3] - rr.p[2 * j + 1]); }
    // sleepers every 2.6m (quads, per rail run)
    var p3 = rr.p, tot3 = 0, slp = [];
    for (j = 0; j < p3.length / 2 - 1; j++) {
      var sxx1 = p3[2 * j], syy1 = p3[2 * j + 1], sxx2 = p3[2 * j + 2], syy2 = p3[2 * j + 3];
      var dl2 = Math.hypot(sxx2 - sxx1, syy2 - syy1);
      var txx = (sxx2 - sxx1) / (dl2 || 1), tyy = (syy2 - syy1) / (dl2 || 1);
      var nx3 = -tyy, ny3 = txx;
      var step = 2.6, d = (2.6 - (tot3 % 2.6)) % 2.6;
      for (; d < dl2; d += step) {
        var mx = sxx1 + txx * d, my = syy1 + tyy * d;
        slp.push([mx + nx3 * 1.25 - txx * 0.13, my + ny3 * 1.25 - tyy * 0.13,
          mx - nx3 * 1.25 - txx * 0.13, my - ny3 * 1.25 - tyy * 0.13,
          mx - nx3 * 1.25 + txx * 0.13, my - ny3 * 1.25 + tyy * 0.13,
          mx + nx3 * 1.25 + txx * 0.13, my + ny3 * 1.25 + tyy * 0.13]);
      }
      tot3 += dl2;
    }
    rr.sleepers = slp;
    rr.railL = offsetLine(rr.p, 0.72);
    rr.railR = offsetLine(rr.p, -0.72);
  }

  /* ---- compact footprint lists for the realistic minimap / nav (round 6) ---- */
  miniBlds.length = 0;
  for (i = 0; i < buildings.length; i++) { var mb = buildings[i]; miniBlds.push({ p: mb.pts, minx: mb.minx, maxx: mb.maxx, miny: mb.miny, maxy: mb.maxy, cx: mb.cx, cy: mb.cy, f: mb.f }); }
  miniAreas.length = 0;
  for (i = 0; i < areas.length; i++) { var ma = areas[i]; if (ma.t === 'water' || ma.t === 'park' || ma.t === 'green' || ma.t === 'wood' || ma.t === 'pitch' || ma.t === 'ped' || ma.t === 'parking' || ma.t === 'inst') { miniAreas.push({ t: ma.t, p: ma.pts, minx: ma.minx, maxx: ma.maxx, miny: ma.miny, maxy: ma.maxy }); } }

  initTrainPath();
  initFeatures();
  initLandmarks();
  initTraffic();
  initPedestrians();
}
/* ================= round 10: EVERY real OSM name -> sign plan =================
   One wall/rooftop/standing signboard for every named OSM building, restaurant, shop, clinic, school, apartment,
   hotel, office, bank, pharmacy, cafe, convenience store ... (zero invented names: the text is the OSM name verbatim).
   Building name signs go on the building itself; POI names attach to the building that contains them (or the nearest
   real building within 45 m) on the wall facing the POI; POIs out in the outskirts and named parks get a standing
   post signboard. A POI whose name is already the name of a building right there is merged into that building sign. */
var SIGN_PLAN = null;
var SGN_PAL = {
  rest: ['#b23a2c', '#ffffff'], fast: ['#d9791b', '#ffffff'], cafe: ['#4b3526', '#ffeed4'], bake: ['#d8a63e', '#2b2317'],
  conv: ['#1e7a4c', '#ffffff'], mart: ['#2e6b3f', '#ffffff'], bank: ['#1f4f8f', '#ffffff'], pharm: ['#1b8a55', '#ffffff'],
  med: ['#f6f4ef', '#1f58a6'], school: ['#1f5fa6', '#ffffff'], apt: ['#f2eee2', '#333c47'], hotel: ['#2f343a', '#f4e3bd'],
  pub: ['#274a7c', '#ffffff'], fuel: ['#c03a24', '#ffffff'], park: ['#2f6b3a', '#ffffff'], public: ['#2c5d8f', '#ffffff'],
  shop: ['#343b44', '#ffffff'], bld: ['#f4f1ea', '#26303a'], fountain: ['#2b6f8f', '#ffffff'], sport: ['#2e6b3f', '#ffffff'],
  attraction: ['#6b4a2b', '#ffffff'], etc: ['#3d4a57', '#ffffff']
};
function poiSignClass(p) {
  var k = p.k;
  if (p.c === 'a') {
    if (k === 'restaurant') { return 'rest'; }
    if (k === 'fast_food' || k === 'food_court') { return 'fast'; }
    if (k === 'cafe') { return 'cafe'; }
    if (k === 'pub' || k === 'bar' || k === 'biergarten') { return 'pub'; }
    if (k === 'pharmacy' || k === 'chemist') { return 'pharm'; }
    if (k === 'hospital' || k === 'clinic' || k === 'doctors' || k === 'dentist') { return 'med'; }
    if (k === 'bank') { return 'bank'; }
    if (k === 'fuel') { return 'fuel'; }
    if (k === 'school' || k === 'kindergarten' || k === 'college' || k === 'university' || k === 'prep_school' || k === 'library' || k === 'childcare') { return 'school'; }
    return 'public';
  }
  if (p.c === 's') {
    if (k === 'bakery') { return 'bake'; }
    if (k === 'convenience') { return 'conv'; }
    if (k === 'supermarket' || k === 'greengrocer' || k === 'butcher' || k === 'seafood') { return 'mart'; }
    return 'shop';
  }
  if (p.c === 't') {
    if (k === 'hotel' || k === 'motel' || k === 'guest_house') { return 'hotel'; }
    if (k === 'attraction' || k === 'museum' || k === 'viewpoint') { return 'attraction'; }
    return 'public';
  }
  return 'etc';
}
function bldSignClass(b) {
  var k = b.k;
  if (k === 'apartments' || k === 'dormitory') { return 'apt'; }
  if (k === 'school' || k === 'kindergarten' || k === 'college' || k === 'university') { return 'school'; }
  if (k === 'hospital') { return 'med'; }
  if (k === 'hotel') { return 'hotel'; }
  if (k === 'commercial' || k === 'retail' || k === 'yes') {
    // lively shop-sign palette for commercial buildings (deterministic per building)
    var arr = ['bld', 'rest', 'cafe', 'mart', 'pub', 'shop'];
    return arr[Math.floor(hsh(b.x, b.y, 17) * arr.length) % arr.length];
  }
  if (k === 'train_station' || k === 'public' || k === 'civic' || k === 'government' || k === 'public_bath') { return 'public'; }
  if (k === 'bank' || k === 'police' || k === 'post_office') { return 'public'; }
  return 'bld';
}
function polyEdgeDist(x, y, pts) {
  var n = pts.length >> 1, best = 1e9;
  for (var i = 0; i < n; i++) {
    var j = (i + 1) % n;
    var x1 = pts[2 * i], y1 = pts[2 * i + 1], x2 = pts[2 * j], y2 = pts[2 * j + 1];
    var dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    var t = l2 > 1e-9 ? clamp(((x - x1) * dx + (y - y1) * dy) / l2, 0, 1) : 0;
    var d = Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t));
    if (d < best) { best = d; }
  }
  return best;
}
function getSignPlan() {
  if (SIGN_PLAN) { return SIGN_PLAN; }
  var items = [], posts = [], bldItems = {}, byName = {}, i, j;
  var stats = { osmNamedBuildings: 0, osmNamedPois: 0, osmNamedPlaces: 0, dupSameName: 0, attachedToBuilding: 0, posts: 0 };
  for (i = 0; i < buildings.length; i++) {
    var b0 = buildings[i];
    if (b0.f || !b0.n) { continue; }
    stats.osmNamedBuildings++;
    if (!byName[b0.n]) { byName[b0.n] = []; }
    byName[b0.n].push(i);
  }
  function addItem(it, bi) {
    it.id = items.length;
    it.placed = false;
    items.push(it);
    if (bi >= 0) { if (!bldItems[bi]) { bldItems[bi] = []; } bldItems[bi].push(it); }
    return it;
  }
  // 1) named buildings: one sign each (the OSM name verbatim)
  for (i = 0; i < buildings.length; i++) {
    var bb = buildings[i];
    if (bb.f || !bb.n) { continue; }
    var cls = bldSignClass(bb), pal = SGN_PAL[cls] || SGN_PAL.bld;
    addItem({ t: bb.n, cls: cls, bg: pal[0], fg: pal[1], kind: 'bld', bi: i, ax: bb.cx, ay: bb.cy }, i);
  }
  // 2) named POIs
  for (i = 0; i < pois.length; i++) {
    var p = pois[i];
    if (!p.n) { continue; }
    stats.osmNamedPois++;
    var same = byName[p.n], dup = false;
    if (same && same.length) {
      for (j = 0; j < same.length; j++) { var sb = buildings[same[j]]; if (Math.hypot(sb.cx - p.x, sb.cy - p.y) < 14) { dup = true; break; } }
    }
    if (dup) { stats.dupSameName++; continue; }
    // attach to the building that contains the POI (smallest), otherwise the nearest real building within 45 m
    var target = -1, bestContain = 1e9, bestD = 45.0;
    for (j = 0; j < buildings.length; j++) {
      var tb = buildings[j];
      if (tb.f || tb.k === 'train_station') { continue; }     // the elevated station is built by buildStation(), not buildBuildings()
      if (Math.abs(tb.cx - p.x) > tb.rad + 45 || Math.abs(tb.cy - p.y) > tb.rad + 45) { continue; }
      var inside = (p.x >= tb.minx && p.x <= tb.maxx && p.y >= tb.miny && p.y <= tb.maxy) && pointInPoly(p.x, p.y, tb.pts);
      if (inside) { if (tb.area < bestContain) { bestContain = tb.area; target = j; } }
      else if (target < 0) {
        var dd = polyEdgeDist(p.x, p.y, tb.pts);
        if (dd < bestD) { bestD = dd; target = j; }
      }
    }
    var pcls = poiSignClass(p), ppal = SGN_PAL[pcls] || SGN_PAL.etc;
    if (target >= 0) {
      stats.attachedToBuilding++;
      addItem({ t: p.n, cls: pcls, bg: ppal[0], fg: ppal[1], kind: 'poi', bi: target, ax: p.x, ay: p.y, pk: p.k }, target);
    } else {
      stats.posts++;
      addItem({ t: p.n, cls: pcls, bg: ppal[0], fg: ppal[1], kind: 'post', bi: -1, ax: p.x, ay: p.y, pk: p.k }, -1);
      posts.push(items[items.length - 1]);
    }
  }
  // 3) extra named places (parks, sports grounds, fountains, ... that are not POIs / buildings)
  var ex = M.placeSigns || [];
  for (i = 0; i < ex.length; i++) {
    var e = ex[i];
    if (!e || !e.n) { continue; }
    if (byName[e.n] && byName[e.n].length) { continue; }          // already shown as a building sign
    var ehit = false;
    for (j = 0; j < pois.length; j++) { if (pois[j].n === e.n) { ehit = true; break; } }
    if (ehit) { continue; }
    stats.osmNamedPlaces++;
    var ecls = e.cls || 'park', epal = SGN_PAL[ecls] || SGN_PAL.park;
    stats.posts++;
    addItem({ t: e.n, cls: ecls, bg: epal[0], fg: epal[1], kind: 'place', bi: -1, ax: e.x, ay: e.y }, -1);
    posts.push(items[items.length - 1]);
  }
  // 4) generic shop words for unnamed shop-type buildings (not OSM names; kept from round 4-9)
  var genItems = [];
  var genCls = ['rest', 'mart', 'cafe', 'shop'];
  for (i = 0; i < buildings.length; i++) {
    var gb = buildings[i];
    if (gb.f || !gb.hasShop || bldItems[i]) { continue; }
    var word = GEN_SIGN[Math.floor(gb.av * 1000) % GEN_SIGN.length];
    var gcls = genCls[Math.floor(hsh(gb.x, gb.y, 19) * genCls.length) % genCls.length];
    var gpal = SGN_PAL[gcls];
    var gi = { id: items.length + genItems.length, t: word, cls: gcls, bg: gpal[0], fg: gpal[1], kind: 'gen', bi: i, ax: gb.cx, ay: gb.cy, generic: true };
    genItems.push(gi);
    if (!bldItems[i]) { bldItems[i] = []; }
    bldItems[i].push(gi);
  }
  // unique tile keys
  var keys = {}, keyList = [];
  for (i = 0; i < items.length; i++) {
    var kk = items[i].cls + '|' + items[i].t;
    items[i].key = kk;
    if (!keys[kk]) { keys[kk] = 1; keyList.push(kk); }
  }
  for (i = 0; i < genItems.length; i++) {
    var gk = genItems[i].cls + '|' + genItems[i].t;
    genItems[i].key = gk;
    if (!keys[gk]) { keys[gk] = 1; keyList.push(gk); }
  }
  stats.planned = items.length;
  stats.generic = genItems.length;
  stats.uniqueTiles = keyList.length;
  SIGN_PLAN = { items: items, posts: posts, bldItems: bldItems, genItems: genItems, uniqueKeys: keyList, stats: stats };
  return SIGN_PLAN;
}
/* ---- occasional commuter train (전동차) on the Janghang line (round 6, optional) ---- */
var train = { run: null, cum: null, total: 0, s: 0, active: false, timer: 18, dir: 1, speed: 13.5, dur: 0 };
function pathLen(pts, cum) {
  var L = 0; cum.length = 0; cum.push(0);
  for (var i = 0; i + 3 < pts.length; i += 2) { L += Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]); cum.push(L); }
  return L;
}
function trainAt(s) {
  var pts = train.run, cum = train.cum, n = pts.length >> 1;
  if (s <= 0) { s = 0; } if (s >= train.total) { s = train.total; }
  for (var i = 0; i < n - 1; i++) {
    if (s <= cum[i + 1] || i === n - 2) {
      var seg = (cum[i + 1] - cum[i]) || 1, t = clamp((s - cum[i]) / seg, 0, 1);
      var x = pts[2 * i] + (pts[2 * i + 2] - pts[2 * i]) * t, y = pts[2 * i + 1] + (pts[2 * i + 3] - pts[2 * i + 1]) * t;
      var tx = (pts[2 * i + 2] - pts[2 * i]) / seg, ty = (pts[2 * i + 3] - pts[2 * i + 1]) / seg;
      if (train.dir < 0) { tx = -tx; ty = -ty; }
      return [x, y, Math.atan2(tx, ty), tx, ty];
    }
  }
  return [pts[0], pts[1], 0, 0, 1];
}
function trainDirAt(p, atEnd) {
  var n = p.length;
  var i0, i1;
  if (atEnd) { i0 = n >= 8 ? n - 8 : 0; i1 = n - 2; } else { i0 = 0; i1 = n >= 8 ? 6 : n - 2; }
  var dx = p[i1] - p[i0], dy = p[i1 + 1] - p[i0 + 1], l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}
function initTrainPath() {
  // round 9: chain main-line rail runs into one continuous track; a join needs BOTH a close endpoint (< 16 m)
  // AND matching travel direction (dot > 0.8) so the two parallel tracks (A/B, 4-8 m apart) are never spliced together.
  var runs = [], i, j;
  for (i = 0; i < railRuns.length; i++) { if (!railRuns[i].sd) { runs.push(railRuns[i]); } }
  var used = [], bestChain = null, bestL = 0;
  function revP(arr) { var o = []; for (var z = arr.length - 2; z >= 0; z -= 2) { o.push(arr[z], arr[z + 1]); } return o; }
  for (i = 0; i < runs.length; i++) {
    if (used[i]) { continue; }
    var chain = [{ p: runs[i].p, L: runs[i].L || 0 }]; used[i] = 1;
    var changed = true;
    while (changed) {
      changed = false;
      var a0 = chain[0].p, a1 = chain[chain.length - 1].p;
      var s0x = a0[0], s0y = a0[1], e1x = a1[a1.length - 2], e1y = a1[a1.length - 1];
      var dEnd = trainDirAt(a1, true), dStart = trainDirAt(a0, false);
      for (var k = 0; k < runs.length && !changed; k++) {
        if (used[k]) { continue; }
        var q = runs[k].p, qsx = q[0], qsy = q[1], qex = q[q.length - 2], qey = q[q.length - 1];
        var qdS = trainDirAt(q, false), qdE = trainDirAt(q, true);
        var dotS = qdS[0] * dEnd[0] + qdS[1] * dEnd[1];
        var dotE = qdE[0] * dEnd[0] + qdE[1] * dEnd[1];
        var dotQS = qdE[0] * dStart[0] + qdE[1] * dStart[1];          // q forward arrives at chain start
        var dotQE = qdS[0] * dStart[0] + qdS[1] * dStart[1];          // reversed q arrives at chain start
        if (Math.hypot(e1x - qsx, e1y - qsy) < 16 && dotS > 0.8) { chain.push({ p: q, L: runs[k].L || 0 }); used[k] = 1; changed = true; }
        else if (Math.hypot(e1x - qex, e1y - qey) < 16 && dotE < -0.8) { chain.push({ p: revP(q), L: runs[k].L || 0 }); used[k] = 1; changed = true; }
        else if (Math.hypot(s0x - qex, s0y - qey) < 16 && dotQS > 0.8) { chain.unshift({ p: q, L: runs[k].L || 0 }); used[k] = 1; changed = true; }
        else if (Math.hypot(s0x - qsx, s0y - qsy) < 16 && dotQE < -0.8) { chain.unshift({ p: revP(q), L: runs[k].L || 0 }); used[k] = 1; changed = true; }
      }
    }
    var Lsum = 0; for (j = 0; j < chain.length; j++) { Lsum += chain[j].L || 0; }
    if (Lsum > bestL) { bestL = Lsum; bestChain = chain; }
  }
  if (!bestChain || bestL < 120) { train.active = false; return; }
  var merged = [];
  for (i = 0; i < bestChain.length; i++) {
    var p = bestChain[i].p;
    for (j = (i === 0 ? 0 : 2); j < p.length; j += 2) { merged.push(p[j], p[j + 1]); }
  }
  var c2 = [];
  train.total = pathLen(merged, c2);
  train.run = merged; train.cum = c2;
  // S coordinate of the station along the chain: the train spawns ~520 m before it so it passes 온양온천역 soon
  var stx = M.landmarks.station ? M.landmarks.station[0] : 615.7, sty = M.landmarks.station ? M.landmarks.station[1] : -408.7;
  var bd = 1e9, bs = 0;
  for (i = 0; i < merged.length / 2 - 1; i++) {
    var ax = merged[2 * i], ay = merged[2 * i + 1], bx2 = merged[2 * i + 2], by2 = merged[2 * i + 3];
    var ddx = bx2 - ax, ddy = by2 - ay, l2 = ddx * ddx + ddy * ddy;
    var tt = l2 > 1e-9 ? clamp(((stx - ax) * ddx + (sty - ay) * ddy) / l2, 0, 1) : 0;
    var dd = Math.hypot(stx - (ax + ddx * tt), sty - (ay + ddy * tt));
    if (dd < bd) { bd = dd; bs = c2[i] + Math.sqrt(l2) * tt; }
  }
  train.stationS = bs;
}
function updateTrain(dt) {
  if (!train.run) { return; }
  if (!train.active) {
    train.timer -= dt;
    if (train.timer <= 0) {
      train.active = true;
      var ss = train.stationS !== undefined ? train.stationS : (train.dir > 0 ? 0 : train.total);
      train.s = clamp(ss - train.dir * 520, 0, train.total);
    }
    return;
  }
  train.s += train.speed * dt * train.dir;
  if (train.s >= train.total || train.s <= 0) {
    train.active = false; train.dir = -train.dir; train.timer = 95;   // passes by every ~95 s
  }
}

/* ---- helpers on the world ---- */
function nearestSeg(x, y, r) {
  var ci = Math.floor(x / CELL), cj = Math.floor(y / CELL), best = null, bd = 1e9;
  var onS = null, onD = 1e9;   // round 16 fix: nearest segment whose road SURFACE contains (x, y)
  for (var gx = ci - r; gx <= ci + r; gx++) {
    for (var gy = cj - r; gy <= cj + r; gy++) {
      var arr = getGrid(segGrid, gx, gy); if (!arr) { continue; }
      for (var i = 0; i < arr.length; i++) {
        var s = arr[i];
        var dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy;
        var t = l2 > 1e-6 ? clamp(((x - s.x1) * dx + (y - s.y1) * dy) / l2, 0, 1) : 0;
        var qx = s.x1 + dx * t, qy = s.y1 + dy * t;
        var d = Math.hypot(x - qx, y - qy);
        if (d < bd) { bd = d; best = { s: s, d: d, qx: qx, qy: qy, tx: dx / (Math.sqrt(l2) || 1), ty: dy / (Math.sqrt(l2) || 1), t: t }; }
        // round 16 fix: on the outer lane of a wide road (trunk 20 m, primary 20.6 m) the nearest CENTRE LINE can be a
        // narrow service/track beside it (sw=0), which used to flip onRoad to false -> '도로 밖 · 서행'.  A point is on
        // road when ANY segment's surface contains it (same width + 0.75*sidewalk + 0.4 margin as before); `road` is
        // the nearest such segment (identical to best.s whenever the nearest segment itself is on road).
        if (d <= s.w / 2 + s.sw * 0.75 + 0.4 && d < onD) { onD = d; onS = s; }
      }
    }
  }
  if (!best) { return null; }
  best.onRoad = !!onS;
  best.road = onS;   // road segment whose surface the point is on (null when off road): name / limit / one-way
  return best;
}
function roadAt(x, y) {
  var b = nearestSeg(x, y, 1);
  if (b && b.onRoad) { return b; }
  return null;
}
function inBuilding(x, y) {
  var ci = Math.floor(x / CELL), cj = Math.floor(y / CELL);
  var arr = getGrid(bldGrid, ci, cj); if (!arr) { return false; }
  for (var i = 0; i < arr.length; i++) {
    var b = arr[i];
    if (x >= b.minx && x <= b.maxx && y >= b.miny && y <= b.maxy && pointInPoly(x, y, b.pts)) { return true; }
  }
  return false;
}
function inDrivableArea(x, y) {
  var ci = Math.floor(x / ACELL), cj = Math.floor(y / ACELL);
  for (var gx = ci - 1; gx <= ci + 1; gx++) {
    for (var gy = cj - 1; gy <= cj + 1; gy++) {
      var arr = getGrid(areaGrid, gx, gy); if (!arr) { continue; }
      for (var i = 0; i < arr.length; i++) {
        var a = arr[i];
        if (x < a.minx || x > a.maxx || y < a.miny || y > a.maxy) { continue; }
        if (a.t === 'parking' || a.t === 'park' || a.t === 'pitch' || a.t === 'green' || a.t === 'inst' || a.t === 'ped' || a.t === 'lu:residential' || a.t === 'lu:commercial' || a.t === 'lu:retail') {
          if (pointInPoly(x, y, a.pts)) { return a.t; }
        }
      }
    }
  }
  return null;
}
function inWater(x, y) {
  // a bridge deck carries the road over the water: the road surface on a bridge is not water
  // round 16 fix: any nearby bridge road whose deck contains the point (not only the single nearest segment, which can
  // be a narrow road beside the bridge on its outer lane)
  var ciB = Math.floor(x / CELL), cjB = Math.floor(y / CELL);
  for (var gxB = ciB - 1; gxB <= ciB + 1; gxB++) {
    for (var gyB = cjB - 1; gyB <= cjB + 1; gyB++) {
      var arrB = getGrid(segGrid, gxB, gyB); if (!arrB) { continue; }
      for (var iB = 0; iB < arrB.length; iB++) {
        var sb = arrB[iB]; if (!sb.b) { continue; }
        var dxb = sb.x2 - sb.x1, dyb = sb.y2 - sb.y1, l2b = dxb * dxb + dyb * dyb;
        var tb = l2b > 1e-6 ? clamp(((x - sb.x1) * dxb + (y - sb.y1) * dyb) / l2b, 0, 1) : 0;
        if (Math.hypot(x - (sb.x1 + dxb * tb), y - (sb.y1 + dyb * tb)) <= sb.w / 2 + 0.25) { return false; }
      }
    }
  }
  var ci = Math.floor(x / ACELL), cj = Math.floor(y / ACELL);
  for (var gx = ci - 1; gx <= ci + 1; gx++) {
    for (var gy = cj - 1; gy <= cj + 1; gy++) {
      var arr = getGrid(areaGrid, gx, gy); if (!arr) { continue; }
      for (var i = 0; i < arr.length; i++) {
        var a = arr[i];
        if (a.t === 'water' && x >= a.minx && x <= a.maxx && y >= a.miny && y <= a.maxy && pointInPoly(x, y, a.pts)) { return true; }
      }
    }
  }
  // streams: distance to centerline < w/2 - 0.5
  for (var k = 0; k < streams.length; k++) {
    var st = streams[k], p = st.pts;
    for (var j = 0; j < p.length / 2 - 1; j++) {
      var x1 = p[2 * j], y1 = p[2 * j + 1], x2 = p[2 * j + 2], y2 = p[2 * j + 3];
      if (x < Math.min(x1, x2) - 8 || x > Math.max(x1, x2) + 8 || y < Math.min(y1, y2) - 8 || y > Math.max(y1, y2) + 8) { continue; }
      var dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
      var t = l2 > 1e-6 ? clamp(((x - x1) * dx + (y - y1) * dy) / l2, 0, 1) : 0;
      if (Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t)) < st.w * 0.5 - 0.5) { return true; }
    }
  }
  return false;
}
function onRoadSurface(x, y, pad) {
  // round 16 fix: true when ANY nearby segment's carriageway contains the point (the nearest-centre-line-only test
  // missed the outer lane of a wide road beside a narrow service/track) — used for tree/lamp/pole/sign placement
  var p = pad || 0.3, ci = Math.floor(x / CELL), cj = Math.floor(y / CELL);
  for (var gx = ci - 1; gx <= ci + 1; gx++) {
    for (var gy = cj - 1; gy <= cj + 1; gy++) {
      var arr = getGrid(segGrid, gx, gy); if (!arr) { continue; }
      for (var i = 0; i < arr.length; i++) {
        var s = arr[i], dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy;
        var t = l2 > 1e-6 ? clamp(((x - s.x1) * dx + (y - s.y1) * dy) / l2, 0, 1) : 0;
        if (Math.hypot(x - (s.x1 + dx * t), y - (s.y1 + dy * t)) < s.w / 2 + p) { return true; }
      }
    }
  }
  return false;
}
/* ---- round 9: elevated road overpass height ----
   ovElevS: smoothstep ramps (length ov.ramp) at both ends, flat deck (ov.heff) in between.
   ovElevAtPoint: height of the elevated deck under (x, y) when the car is travelling along that overpass road;
   a car on the ground road crossing underneath has a perpendicular heading (align check) and stays at y = 0. */
function ovElevS(ov, s) {
  var t;
  if (s <= 0 || s >= ov.L) { return 0; }
  if (s < ov.ramp) { t = s / ov.ramp; }
  else if (s > ov.L - ov.ramp) { t = (ov.L - s) / ov.ramp; }
  else { t = 1; }
  if (t <= 0) { return 0; }
  if (t >= 1) { return ov.heff; }
  return ov.heff * (t * t * (3 - 2 * t));
}
function ovElevAtPoint(x, y, heading, wasOn) {
  var res = { y: 0, h: 0, ri: -1, align: 0 };
  if (!ovRoads.length) { return res; }
  var ci = Math.floor(x / CELL), cj = Math.floor(y / CELL);
  var best = 0;
  var hx = Math.sin(heading), hy = Math.cos(heading);
  for (var gx = ci - 1; gx <= ci + 1; gx++) {
    for (var gy = cj - 1; gy <= cj + 1; gy++) {
      var arr = getGrid(segGrid, gx, gy); if (!arr) { continue; }
      for (var i = 0; i < arr.length; i++) {
        var s = arr[i]; if (!s.ov) { continue; }
        var dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy; if (l2 < 1e-6) { continue; }
        var t = clamp(((x - s.x1) * dx + (y - s.y1) * dy) / l2, 0, 1);
        var qx = s.x1 + dx * t, qy = s.y1 + dy * t;
        if (Math.hypot(x - qx, y - qy) > s.w / 2 + 0.35) { continue; }
        var l = Math.sqrt(l2);
        var align = Math.abs((hx * dx + hy * dy) / l);
        if (!wasOn && align < 0.68) { continue; }
        var e = ovElevS(s.ov, s.s0 + l * t);
        if (e > best) { best = e; res.y = e; res.h = s.ov.bh; res.ri = s.ri; res.align = align; }
      }
    }
  }
  return res;
}
/* round 9: street-feature density (1.0 = the round 1-8 downtown core, lower in the newly added outer districts) */
function densAt(x, y) {
  if (x >= -1470 && x <= 1480 && y >= -1540 && y <= 1550) { return 1.0; }
  var ks = ['cgv', 'chungmu', 'gokgyo', 'geumgok'];
  for (var i = 0; i < ks.length; i++) { var L = M.landmarks[ks[i]]; if (L && Math.hypot(x - L[0], y - L[1]) < 900) { return 0.28; } }
  return 0.11;
}
function strictGround(x, y, pad) {
  // true only when the point is off every road's drivable zone (same threshold as OD.groundAt)
  var ci = Math.floor(x / CELL), cj = Math.floor(y / CELL), p0 = pad || 0;
  for (var gx = ci - 1; gx <= ci + 1; gx++) {
    for (var gy = cj - 1; gy <= cj + 1; gy++) {
      var arr = getGrid(segGrid, gx, gy); if (!arr) { continue; }
      for (var i = 0; i < arr.length; i++) {
        var s = arr[i];
        var dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy;
        var t = l2 > 1e-6 ? clamp(((x - s.x1) * dx + (y - s.y1) * dy) / l2, 0, 1) : 0;
        var d = Math.hypot(x - (s.x1 + dx * t), y - (s.y1 + dy * t));
        if (d <= s.w / 2 + s.sw * 0.75 + 0.4 + p0) { return false; }
      }
    }
  }
  return true;
}
function bldAt(x, y, margin) {
  var ci = Math.floor(x / CELL), cj = Math.floor(y / CELL), out = [];
  var m = margin || 0;
  for (var gx = ci - 1; gx <= ci + 1; gx++) {
    for (var gy = cj - 1; gy <= cj + 1; gy++) {
      var arr = getGrid(bldGrid, gx, gy); if (!arr) { continue; }
      for (var i = 0; i < arr.length; i++) {
        var b = arr[i];
        if (x >= b.minx - m && x <= b.maxx + m && y >= b.miny - m && y <= b.maxy + m) {
          if (out.indexOf(b) < 0) { out.push(b); }
        }
      }
    }
  }
  return out;
}

/* ---- procedural street features ---- */
function addTree(x, y, h, r, s) {
  // Korean late-December street trees: about one in five is bare, the rest muted evergreens
  var bare = s < 0.20;
  var t = { x: x, y: y, h: h, r: r, s: s, bare: bare, leaf: Math.floor(s * 97) % 3, blobs: null, br: null };
  if (bare) {
    var br = [];
    var nb = 5;
    for (var k = 0; k < nb; k++) {
      var an = k * 1.2566 + s * 6.0, ln = r * (0.55 + 0.5 * hsh(x, y, 81 + k));
      br.push([x + Math.cos(an) * ln, y + Math.sin(an) * ln, h * (0.58 + 0.36 * hsh(x, y, 91 + k))]);
      br.push([x + Math.cos(an + 0.5) * ln * 0.55, y + Math.sin(an + 0.5) * ln * 0.55, h * (0.72 + 0.25 * hsh(x, y, 95 + k))]);
    }
    t.br = br;
  } else {
    var bl = [];
    var n = 9;
    for (var j = 0; j < n; j++) {
      var ring = j < 5 ? 0 : 1;
      var a2 = j * 0.8976 + s * 11.0;
      var rd = ring === 0 ? (0.34 + 0.30 * hsh(x, y, 101 + j)) : (0.15 + 0.20 * hsh(x, y, 101 + j));
      var zz = ring === 0 ? ((hsh(x, y, 111 + j) - 0.45) * r * 0.70) : (r * 0.42 + hsh(x, y, 111 + j) * r * 0.22);
      bl.push([Math.cos(a2) * rd * r, Math.sin(a2) * rd * r, zz, r * (ring === 0 ? (0.46 + 0.24 * hsh(x, y, 121 + j)) : (0.38 + 0.20 * hsh(x, y, 121 + j)))]);
    }
    t.blobs = bl;
  }
  trees.push(t);
}
function walkPolyline(pts, step, cb) {
  var n = pts.length >> 1, acc = 0, next = step * 0.5;
  for (var i = 0; i < n - 1; i++) {
    var x1 = pts[2 * i], y1 = pts[2 * i + 1], x2 = pts[2 * i + 2], y2 = pts[2 * i + 3];
    var dl = Math.hypot(x2 - x1, y2 - y1); if (dl < 0.01) { continue; }
    var tx = (x2 - x1) / dl, ty = (y2 - y1) / dl;
    while (next <= acc + dl) {
      var d = next - acc, x = x1 + tx * d, y = y1 + ty * d;
      if (cb(x, y, tx, ty, next, i) === false) { return false; }
      next += step;
    }
    acc += dl;
  }
  return true;
}
function initFeatures() {
  var i, j;
  /* trees along roads */
  for (i = 0; i < roads.length; i++) {
    var r = roads[i];
    if (!r.n || r.tn || r.pk || r.al || r.rk || r.br) { continue; }
    var isMain = (r.c === 'primary' || r.c === 'secondary' || r.c === 'tertiary' || r.c === 'primary_link' || r.c === 'secondary_link' || r.c === 'tertiary_link');
    var isSub = (r.c === 'residential' || r.c === 'unclassified' || r.c === 'living_street');
    if (!isMain && !(isSub && r.seed < 0.45)) { continue; }
    var step = (isMain ? 17 : 30) / Math.max(0.45, Math.sqrt(densAt(r.cx, r.cy)));
    var side = r.seed < 0.5 ? 1 : -1;
    walkPolyline(r.pts, step, (function (rr, sd, isM) {
      return function (x, y, tx, ty) {
        var off = rr.w / 2 + rr.sw + (isM ? 1.25 : 1.0);
        var px = x - ty * off * sd, py = y + tx * off * sd;
        if (hsh(px, py, 27) > densAt(px, py)) { return; }
        if (bldAt(px, py, 0.3).length) { return; }
        if (inWater(px, py) || onRoadSurface(px, py, 0.4)) { return; }
        var h = hsh(px, py, 21), h2 = hsh(px, py, 23);
        addTree(px, py, 5.6 + h * 2.6, isM ? 1.7 + h2 * 0.7 : 1.3 + h2 * 0.6, h2);
        return true;
      };
    })(r, side, isMain));
  }
  /* trees in parks / woods / green */
  for (i = 0; i < areas.length; i++) {
    var a = areas[i];
    if (a.t !== 'park' && a.t !== 'wood' && a.t !== 'green' && a.t !== 'pitch') { continue; }
    if (a.a < 200) { continue; }
    var da = densAt(a.x, a.y);
    var sp = (a.t === 'pitch' ? 30 : 16) / Math.max(0.45, Math.sqrt(da));
    var cnt = 0, maxc = Math.round((a.t === 'pitch' ? 3 : 36) * da);
    for (var yy = a.miny + 4; yy < a.maxy && cnt < maxc; yy += sp) {
      for (var xx = a.minx + 4; xx < a.maxx && cnt < maxc; xx += sp) {
        var jx = xx + (hsh(xx, yy, 31) - 0.5) * sp * 0.7, jy = yy + (hsh(xx, yy, 33) - 0.5) * sp * 0.7;
        if (!pointInPoly(jx, jy, a.pts)) { continue; }
        if (bldAt(jx, jy, 0.5).length || inWater(jx, jy)) { continue; }
        var hh = hsh(jx, jy, 35), h2 = hsh(jx, jy, 37);
        addTree(jx, jy, a.t === 'pitch' ? 4.5 + hh * 1.5 : 6.2 + hh * 3.4, a.t === 'wood' ? 2.2 + h2 * 1.0 : 1.7 + h2 * 0.8, h2);
        cnt++;
      }
    }
  }
  /* round 9: 은행나무길 ginkgo avenue along the Gokgyocheon bank (pedestrian promenade + the road of the same name) */
  for (i = 0; i < roads.length; i++) {
    var rgk = roads[i];
    if (rgk.n !== '은행나무길' || !(rgk.c === 'pedestrian' || rgk.c === 'tertiary')) { continue; }
    walkPolyline(rgk.pts, rgk.c === 'pedestrian' ? 11 : 15, (function (rr) {
      return function (x, y, tx, ty) {
        for (var sd2 = -1; sd2 <= 1; sd2 += 2) {
          var off2 = rr.c === 'pedestrian' ? (rr.w / 2 + 0.9) : (rr.w / 2 + rr.sw + 2.4);
          var px2 = x - ty * off2 * sd2, py2 = y + tx * off2 * sd2;
          if (bldAt(px2, py2, 0.4).length || inWater(px2, py2) || onRoadSurface(px2, py2, 0.5)) { continue; }
          if (hsh(px2, py2, 29) < 0.22) { continue; }
          addTree(px2, py2, 8.4 + hsh(px2, py2, 21) * 2.4, 1.5 + hsh(px2, py2, 23) * 0.5, hsh(px2, py2, 25));
          trees[trees.length - 1].gk = 1;
        }
        return true;
      };
    })(rgk));
  }
  /* utility poles + wires + street lamps */
  for (i = 0; i < roads.length; i++) {
    var rd = roads[i];
    if (!rd.n || rd.b || rd.tn || rd.pk || rd.al || rd.rk) { continue; }
    var c = rd.c;
    var isMain = (c === 'primary' || c === 'secondary' || c === 'tertiary' || c === 'primary_link' || c === 'secondary_link' || c === 'tertiary_link');
    var isSub2 = (c === 'residential' || c === 'unclassified' || c === 'living_street');
    if (!isMain && !isSub2) { continue; }
    var sideP = rd.seed < 0.5 ? -1 : 1;
    var lastPole = null;
    var pStep = 36 / Math.max(0.5, densAt(rd.cx, rd.cy));
    walkPolyline(rd.pts, pStep, (function (rr, sd, isM) {
      return function (x, y, tx, ty) {
        var off = rr.w / 2 + rr.sw + 0.35;
        var px = x - ty * off * sd, py = y + tx * off * sd;
        if (hsh(px, py, 45) > densAt(px, py)) { lastPole = null; return; }
        if (bldAt(px, py, 0.2).length || onRoadSurface(px, py, 0.2)) { lastPole = null; return; }
        var pole = { x: px, y: py, h: 8.8 + hsh(px, py, 41) * 0.8, tx: tx, ty: ty, arm: 1.5, main: isM ? 1 : 0, seed: hsh(px, py, 43) };
        poles.push(pole);
        if (lastPole && Math.hypot(lastPole.x - px, lastPole.y - py) < 52) {
          wires.push({ a: lastPole, b: pole, z: 8.15, sag: 0.95 });
          wires.push({ a: lastPole, b: pole, z: 7.45, sag: 0.8 });
        }
        lastPole = pole;
        if (isM) {
          var off2 = rr.w / 2 + rr.sw + 0.3;
          var lx = x + ty * off2 * sd, ly = y - tx * off2 * sd;
          if (hsh(lx, ly, 47) < densAt(lx, ly) && !bldAt(lx, ly, 0.2).length && !onRoadSurface(lx, ly, 0.2)) { lampsF.push({ x: lx, y: ly, tx: tx, ty: ty, side: sd, h: 8.2 }); }
        }
        return true;
      };
    })(rd, sideP, isMain));
  }
  /* traffic signals: poles stand at the kerb/corner beside the crossing (never on the carriageway),
     with the arm reaching over the road toward the crossing. Junction nodes get four poles (one per corner side). */
  function addSigPole(sx, sy, w, dist, dirx, diry, ph) {
    var arm = dist + w * 0.34;         // from the pole past the centre line over the near lanes
    sigF.push({ x: sx, y: sy, ax: dirx * arm, ay: diry * arm, w: w, ph: ph, tx: dirx, ty: diry });
  }
  function placeSigSide(nodeX, nodeY, w, sw, nx, ny, sgn, ph) {
    // n = perpendicular across the road; sgn chooses side; search outward for a clear spot
    var base = w / 2 + sw + 0.55;
    for (var k2 = 0; k2 < 16; k2++) {
      var dist = base + k2 * 0.7;
      var px = nodeX + nx * sgn * dist, py = nodeY + ny * sgn * dist;
      if (!strictGround(px, py, 0.12)) { continue; }
      if (bldAt(px, py, 0.35).length) { continue; }
      if (inWater(px, py)) { continue; }
      addSigPole(px, py, w, dist, -nx * sgn, -ny * sgn, ph);
      return true;
    }
    return false;
  }
  for (i = 0; i < M.signals.length; i++) {
    var sg = M.signals[i];
    if (rbOnRing(sg[0], sg[1], 2.5)) { continue; }      // round 6: no signals on a roundabout ring
    var nb = nearestSeg(sg[0], sg[1], 1);
    if (!nb) { continue; }
    var ph = hsh(sg[0], sg[1], 51) * 22;
    var n1x = -nb.ty, n1y = nb.tx;
    // is this node a junction with another road? (another road's centre line passes through it)
    var crossSeg = null, bestCross = 1e9;
    var ciS = Math.floor(sg[0] / CELL), cjS = Math.floor(sg[1] / CELL);
    for (var gxS = ciS - 1; gxS <= ciS + 1; gxS++) {
      for (var gyS = cjS - 1; gyS <= cjS + 1; gyS++) {
        var arrS = getGrid(segGrid, gxS, gyS); if (!arrS) { continue; }
        for (var aiS = 0; aiS < arrS.length; aiS++) {
          var s2 = arrS[aiS]; if (s2.ri === nb.s.ri) { continue; }
          var dxS = s2.x2 - s2.x1, dyS = s2.y2 - s2.y1, l2S = dxS * dxS + dyS * dyS;
          var tS = l2S > 1e-6 ? clamp(((sg[0] - s2.x1) * dxS + (sg[1] - s2.y1) * dyS) / l2S, 0, 1) : 0;
          var dS = Math.hypot(sg[0] - (s2.x1 + dxS * tS), sg[1] - (s2.y1 + dyS * tS));
          if (dS < 1.6 + s2.w * 0.15 && dS < bestCross && s2.c !== 'pedestrian' && s2.c !== 'service' && s2.c !== 'track') { bestCross = dS; crossSeg = s2; }
        }
      }
    }
    var sideHit = 0;
    for (var sgn1 = -1; sgn1 <= 1; sgn1 += 2) { if (placeSigSide(sg[0], sg[1], nb.s.w, nb.s.sw, n1x, n1y, sgn1, ph)) { sideHit++; } }
    if (!sideHit) {
      // last resort: other side first clear spot (keeps at least one pole beside the carriageway)
      for (var sgn2 = 1; sgn2 >= -1; sgn2 -= 2) { if (placeSigSide(sg[0], sg[1], nb.s.w, nb.s.sw, n1x, n1y, sgn2, ph)) { break; } }
    }
    if (crossSeg) {
      var cdx = crossSeg.x2 - crossSeg.x1, cdy = crossSeg.y2 - crossSeg.y1, cdl = Math.hypot(cdx, cdy) || 1;
      var n2x = -cdy / cdl, n2y = cdx / cdl;
      for (var sgn3 = -1; sgn3 <= 1; sgn3 += 2) { placeSigSide(sg[0], sg[1], crossSeg.w, crossSeg.sw, n2x, n2y, sgn3, ph); }
    }
  }
  /* bus stops */
  for (i = 0; i < M.busstops.length; i++) {
    var bs = M.busstops[i];
    var nbs = nearestSeg(bs[0], bs[1], 1);
    if (nbs && onRoadSurface(bs[0], bs[1], -0.2)) {
      // move the stop to the kerb side
      var crb = (bs[0] - nbs.qx) * nbs.ty - (bs[1] - nbs.qy) * nbs.tx;
      var sb = crb >= 0 ? 1 : -1;
      var boff = nbs.s.w / 2 + nbs.s.sw * 0.6 + 0.5;
      bs = [nbs.qx - nbs.ty * boff * sb, nbs.qy + nbs.tx * boff * sb, bs[2] || ''];
      M.busstops[i] = bs;
    }
    busF.push({ x: bs[0], y: bs[1], n: bs[2] || '', a: nbs ? Math.atan2(nbs.tx, nbs.ty) : 0, seed: hsh(bs[0], bs[1], 141) });
  }
  /* parked cars along narrow side streets — round 9 SOLO DRIVE: none (only the player's white SUV) */
  /* (the old parked-car loop is intentionally removed; parked stays empty) */
  /* guardrails along bridge roads */
  for (i = 0; i < roads.length; i++) {
    var rb = roads[i];
    if (!rb.b) { continue; }
    guards.push(rb); // draw rails from edge strips
  }
  /* road name labels: only at junction entries on main roads, in one lane, small and faint */
  for (i = 0; i < roads.length; i++) {
    var rl = roads[i];
    if (!rl.n || rl.c === 'service' || rl.c === 'track' || rl.c === 'pedestrian' || rl.tn || rl.pk || rl.al || rl.rk) { continue; }
    var isM2 = (rl.c === 'primary' || rl.c === 'secondary' || rl.c === 'tertiary' || rl.c === 'primary_link' || rl.c === 'secondary_link' || rl.c === 'tertiary_link');
    if (!isM2 || !rl.skipC) { continue; }
    var pL = rl.pts, nL = pL.length >> 1;
    for (j = 0; j < nL - 1; j++) {
      if (!rl.skipC[j]) { continue; }
      var xa = pL[2 * j], ya = pL[2 * j + 1], xb2 = pL[2 * j + 2], yb2 = pL[2 * j + 3];
      var dlL = Math.hypot(xb2 - xa, yb2 - ya); if (dlL < 9) { continue; }
      var txL = (xb2 - xa) / dlL, tyL = (yb2 - ya) / dlL;
      var uu = dlL * 0.5 - 9; if (uu < 2.5) { uu = dlL * 0.5; }
      var lx = xa + txL * uu, ly = ya + tyL * uu;
      var offL = rl.o ? 0.0 : -rl.w * 0.22;
      roadLabels.push({ x: lx - tyL * offL, y: ly + txL * offL, tx: txL, ty: tyL, n: rl.n, m: 1 });
    }
  }

  /* Korean road-name signs (white plate, blue border, road name) at junction entries of named major roads */
  for (i = 0; i < roads.length; i++) {
    var rsg = roads[i];
    if (!rsg.n || rsg.c === 'service' || rsg.c === 'track' || rsg.c === 'pedestrian' || rsg.tn || rsg.pk || rsg.al || rsg.rk) { continue; }
    var isM3 = (rsg.c === 'primary' || rsg.c === 'secondary' || rsg.c === 'tertiary' || rsg.c === 'primary_link' || rsg.c === 'secondary_link' || rsg.c === 'tertiary_link');
    if (!isM3 || !rsg.skipC) { continue; }
    var pS = rsg.pts, nS = pS.length >> 1;
    for (j = 0; j < nS - 1; j++) {
      if (!rsg.skipC[j]) { continue; }
      var xa = pS[2 * j], ya = pS[2 * j + 1], xb3 = pS[2 * j + 2], yb3 = pS[2 * j + 3];
      var dlS = Math.hypot(xb3 - xa, yb3 - ya); if (dlS < 8) { continue; }
      var txS = (xb3 - xa) / dlS, tyS = (yb3 - ya) / dlS;
      // just before the junction, on the kerb side (right-hand side of travel direction, then the opposite side)
      var uS = dlS - 5.0; if (uS < 2.0) { uS = 2.0; }
      var bxS = xa + txS * uS, byS = ya + tyS * uS;
      var placedS = false;
      for (var sside = -1; sside <= 1 && !placedS; sside += 2) {
        for (var kS = 0; kS < 6 && !placedS; kS++) {
          var soff = rsg.w / 2 + rsg.sw + 0.65 + kS * 0.5;
          var sxS = bxS - tyS * soff * sside, syS = byS + txS * soff * sside;
          if (!strictGround(sxS, syS, 0.1) || bldAt(sxS, syS, 0.3).length || inWater(sxS, syS)) { continue; }
          var dup = false;
          for (var qS = 0; qS < roadSigns.length; qS++) { if (Math.hypot(roadSigns[qS].x - sxS, roadSigns[qS].y - syS) < 16) { dup = true; break; } }
          if (dup) { continue; }
          roadSigns.push({ x: sxS, y: syS, n: rsg.n, tx: txS, ty: tyS, h: 2.95, side: sside });
          placedS = true;
        }
      }
    }
  }
  /* speed-limit signs along main and residential roads (round 6: OSM maxspeed tag wins; otherwise Korean urban defaults) */
  for (i = 0; i < roads.length; i++) {
    var rsp = roads[i];
    if (rsp.b || !rsp.n || rsp.tn || rsp.pk || rsp.al || rsp.rk) { continue; }
    var spLim = roadLimit(rsp);
    if (!spLim) { continue; }
    var stepSp = (spLim === 30 ? 260 : 190) / Math.max(0.45, densAt(rsp.cx, rsp.cy));
    walkPolyline(rsp.pts, stepSp, (function (rr, lim) {
      return function (x, y, tx, ty) {
        for (var sside2 = 1; sside2 >= -1; sside2 -= 2) {
          var off2 = rr.w / 2 + rr.sw + 0.55;
          var px2 = x - ty * off2 * sside2, py2 = y + tx * off2 * sside2;
          if (!strictGround(px2, py2, 0.1) || bldAt(px2, py2, 0.3).length || inWater(px2, py2)) { continue; }
          var dup2 = false;
          for (var q2 = 0; q2 < speedSigns.length; q2++) { var dd2 = Math.hypot(speedSigns[q2].x - px2, speedSigns[q2].y - py2); if (dd2 < 12 || (dd2 < 55 && speedSigns[q2].lim === lim)) { dup2 = true; break; } }
          if (dup2) { continue; }
          speedSigns.push({ x: px2, y: py2, lim: lim, h: 2.55, tx: tx, ty: ty, rx: rr.i });
          return true;
        }
        return true;
      };
    })(rsp, spLim));
    if (rsp.ms) {
      // short tagged segments (e.g. the 80 km/h 충무로 section) are shorter than the walk step: still post one sign
      var had = false;
      for (var q4 = 0; q4 < speedSigns.length; q4++) { if (speedSigns[q4].rx === rsp.i) { had = true; break; } }
      if (!had) {
        var nS5 = rsp.pts.length >> 1, jS5 = Math.max(0, Math.floor((nS5 - 1) / 2));
        var mxS5 = (rsp.pts[2 * jS5] + rsp.pts[2 * jS5 + 2]) / 2, myS5 = (rsp.pts[2 * jS5 + 1] + rsp.pts[2 * jS5 + 3]) / 2;
        var txS5 = rsp.pts[2 * jS5 + 2] - rsp.pts[2 * jS5], tyS5 = rsp.pts[2 * jS5 + 3] - rsp.pts[2 * jS5 + 1], lS5 = Math.hypot(txS5, tyS5) || 1;
        txS5 /= lS5; tyS5 /= lS5;
        for (var s5 = 1; s5 >= -1 && !had; s5 -= 2) {
          for (var k5 = 0; k5 < 7 && !had; k5++) {
            var off5 = rsp.w / 2 + rsp.sw + 0.55 + k5 * 0.5, px5 = mxS5 - tyS5 * off5 * s5, py5 = myS5 + txS5 * off5 * s5;
            if (!strictGround(px5, py5, 0.1) || bldAt(px5, py5, 0.3).length || inWater(px5, py5)) { continue; }
            var dup5 = false;
            for (var q5 = 0; q5 < speedSigns.length; q5++) { var d5 = Math.hypot(speedSigns[q5].x - px5, speedSigns[q5].y - py5); if (d5 < 12 || (d5 < 55 && speedSigns[q5].lim === spLim)) { dup5 = true; break; } }
            if (dup5) { continue; }
            speedSigns.push({ x: px5, y: py5, lim: spLim, h: 2.55, tx: txS5, ty: tyS5, rx: rsp.i });
            had = true;
          }
        }
      }
    }
  }
  /* landmark name plates at the road-side reach point of each real landmark (OSM names only) */
  for (i = 0; i < LANDMARKS.length; i++) {
    var lmK = LANDMARKS[i][0], lmN = LANDMARKS[i][1], lmL = M.landmarks[lmK];
    if (!lmL || lmK === 'station') { continue; }
    var rxL = lmL.length > 3 ? lmL[3] : lmL[0], ryL = lmL.length > 3 ? lmL[4] : lmL[1];
    var nbL = nearestSeg(rxL, ryL, 1);
    if (!nbL) { continue; }
    for (var lside = 1; lside >= -1; lside -= 2) {
      var offL2 = nbL.s.w / 2 + nbL.s.sw + 0.9;
      var lxL = nbL.qx - nbL.ty * offL2 * lside, lyL = nbL.qy + nbL.tx * offL2 * lside;
      if (!strictGround(lxL, lyL, 0.1) || bldAt(lxL, lyL, 0.3).length || inWater(lxL, lyL)) { continue; }
      landmarkSigns.push({ x: lxL, y: lyL, n: lmN, h: 3.0, tx: nbL.tx, ty: nbL.ty });
      break;
    }
  }
  /* brown tourist guide plates (stacked under road-name plates) and blue junction guide boards (real names, straight-line metres) */
  var tourLm = [['museum', '온양민속박물관'], ['oncheonjang', '온양온천장'], ['eouijeong', '어의정'], ['station', '온양온천역'], ['cityhall', '아산시청']];
  for (var ti = 0; ti < tourLm.length; ti++) {
    var tL = M.landmarks[tourLm[ti][0]]; if (!tL) { continue; }
    var cands = [];
    for (var rsi = 0; rsi < roadSigns.length; rsi++) {
      var rsg3 = roadSigns[rsi];
      if (rsg3.tour || rsg3.guide) { continue; }
      var dlm = Math.hypot(rsg3.x - tL[0], rsg3.y - tL[1]);
      if (dlm >= 75 && dlm <= 620) { cands.push([dlm, rsi]); }
    }
    cands.sort(function (a, b2) { return a[0] - b2[0]; });
    for (var ck2 = 0; ck2 < cands.length && ck2 < 2; ck2++) {
      var rr0 = roadSigns[cands[ck2][1]];
      rr0.tour = { n: tourLm[ti][1], d: Math.max(10, Math.round(cands[ck2][0] / 10) * 10) };
    }
  }
  var guideCount = 0;
  for (var gi2 = 0; gi2 < roadSigns.length && guideCount < 10; gi2++) {
    var rg = roadSigns[gi2];
    if (rg.tour) { continue; }
    if (!(rg.n === '온천대로' || rg.n === '시민로' || rg.n === '충무로' || rg.n === '번영로' || rg.n === '문화로')) { continue; }
    if (hsh(rg.x, rg.y, 173) > 0.45) { continue; }
    var lines2 = [];
    var all2 = [];
    for (var lj2 = 0; lj2 < LANDMARKS.length; lj2++) {
      var LL = M.landmarks[LANDMARKS[lj2][0]]; if (!LL || LANDMARKS[lj2][0] === 'plaza') { continue; }
      all2.push([Math.hypot(LL[0] - rg.x, LL[1] - rg.y), LANDMARKS[lj2][1]]);
    }
    all2.sort(function (a, b2) { return a[0] - b2[0]; });
    for (var kk2 = 0; kk2 < 3 && kk2 < all2.length; kk2++) { lines2.push({ n: all2[kk2][1], d: Math.max(10, Math.round(all2[kk2][0] / 10) * 10) }); }
    rg.guide = lines2; guideCount++;
  }
  /* '온양' banner arch over 온천대로 near the station (1-2 spots) */
  for (i = 0; i < roads.length && arches.length < 2; i++) {
    var ra2 = roads[i];
    if (ra2.n !== '온천대로' || ra2.c !== 'primary' || ra2.b) { continue; }
    var ppA = ra2.pts, nA = ppA.length >> 1;
    var bestI = 0, bestD2 = 1e9;
    for (j = 0; j < nA; j++) { var ddA = Math.hypot(ppA[2 * j] - M.start.x, ppA[2 * j + 1] - M.start.y); if (ddA < bestD2) { bestD2 = ddA; bestI = j; } }
    var targets = [55, 300];
    for (var tk = 0; tk < targets.length && arches.length < 2; tk++) {
      var accA = 0, placedA = false;
      for (j = bestI; j < nA - 1 && !placedA; j++) {
        var axA = ppA[2 * j], ayA = ppA[2 * j + 1], bxA = ppA[2 * j + 2], byA = ppA[2 * j + 3];
        var dlA = Math.hypot(bxA - axA, byA - ayA);
        if (accA + dlA >= targets[tk]) {
          var tA2 = (targets[tk] - accA) / (dlA || 1), qxA = axA + (bxA - axA) * tA2, qyA = ayA + (byA - ayA) * tA2;
          var txA = (bxA - axA) / (dlA || 1), tyA = (byA - ayA) / (dlA || 1);
          if (txA * Math.sin(M.start.a) + tyA * Math.cos(M.start.a) < 0) { txA = -txA; tyA = -tyA; }
          var dupA = false;
          for (var ai2 = 0; ai2 < arches.length; ai2++) { if (Math.hypot(arches[ai2].x - qxA, arches[ai2].y - qyA) < 50) { dupA = true; } }
          if (!dupA) { arches.push({ x: qxA, y: qyA, tx: txA, ty: tyA, w: ra2.w, sw: ra2.sw }); placedA = true; }
        }
        accA += dlA;
      }
    }
  }
  /* kerb drain grates along non-bridge roads (near only, drawn on the ground layer) */
  for (i = 0; i < roads.length; i++) {
    var rdg = roads[i];
    if (rdg.b || rdg.c === 'service' || rdg.c === 'track' || rdg.c === 'pedestrian' || rdg.w < 5.6 || rdg.tn || rdg.pk || rdg.al || rdg.rk) { continue; }
    walkPolyline(rdg.pts, 21, (function (rr) {
      return function (x, y, tx, ty) {
        if (hsh(x, y, 89) > densAt(x, y)) { return true; }
        var sdg = hsh(x, y, 87) < 0.5 ? 1 : -1;
        var offg = rr.w / 2 - 0.32;
        drains.push({ x: x - ty * offg * sdg, y: y + tx * offg * sdg, tx: tx, ty: ty });
        return true;
      };
    })(rdg));
  }

  /* neighbourhood block walls along house frontages (0.55 m outside the sidewalk edge, gate gap aligned to the house) */
  var wallPal = ['#d9d4c8', '#cfc8bb', '#d6cec0', '#c9c4ba', '#ddd6c7', '#c8c2b4', '#e0d8c6'];
  var pubKinds = { school: 1, university: 1, college: 1, kindergarten: 1, hospital: 1, train_station: 1, civic: 1, public: 1, government: 1, office: 1, commercial: 1, retail: 1, hotel: 1, industrial: 1, warehouse: 1, church: 1, apartments: 1, dormitory: 1 };
  for (i = 0; i < buildings.length; i++) {
    var hb = buildings[i];
    if (!hb.house || hb.area > 360) { continue; }
    if (hsh(hb.x, hb.y, 241) > densAt(hb.cx, hb.cy)) { continue; }
    var nbw = nearestSeg(hb.cx, hb.cy, 1);
    if (!nbw) { continue; }
    var rwf2 = nbw.s;
    if (rwf2.b || rwf2.c === 'pedestrian' || rwf2.c === 'track') { continue; }
    if (rwf2.c === 'service' && rwf2.w < 3.2) { continue; }
    var fw = rwf2.w / 2 + rwf2.sw + 0.55;
    if (nbw.d < fw + 1.3 || nbw.d > fw + 15) { continue; }
    var txw2 = nbw.tx, tyw2 = nbw.ty, nxw2 = -tyw2, nyw2 = txw2;
    var dotS = (hb.cx - nbw.qx) * nxw2 + (hb.cy - nbw.qy) * nyw2;
    if (Math.abs(dotS) < 0.5) { continue; }
    var sgnw = dotS >= 0 ? 1 : -1;
    var umin = 1e9, umax = -1e9;
    for (j = 0; j < hb.pts.length; j += 2) {
      var uu2 = (hb.pts[j] - nbw.qx) * txw2 + (hb.pts[j + 1] - nbw.qy) * tyw2;
      if (uu2 < umin) { umin = uu2; } if (uu2 > umax) { umax = uu2; }
    }
    var uC = (hb.cx - nbw.qx) * txw2 + (hb.cy - nbw.qy) * tyw2;
    var halfW = Math.min((umax - umin) / 2 + 0.4, 6.5);
    if (halfW < 2.0) { continue; }
    var gwid = 1.6, gU = uC + (hsh(hb.x, hb.y, 231) - 0.5) * halfW * 0.5;
    var wsegs = [[uC - halfW, gU - gwid / 2], [gU + gwid / 2, uC + halfW]];
    var wcol2 = wallPal[Math.floor(hsh(hb.x, hb.y, 233) * wallPal.length)];
    var wh2 = 1.32 + hsh(hb.x, hb.y, 235) * 0.48;
    var wx1c = nbw.qx + nxw2 * fw * sgnw, wy1c = nbw.qy + nyw2 * fw * sgnw;
    for (var wsi = 0; wsi < 2; wsi++) {
      var wa = wsegs[wsi][0], wb = wsegs[wsi][1];
      if (wb - wa < 1.3) { continue; }
      var okw = true;
      for (var smp = 0; smp <= 3 && okw; smp++) {
        var usw = wa + (wb - wa) * smp / 3;
        var pxw = wx1c + txw2 * usw, pyw = wy1c + tyw2 * usw;
        if (!strictGround(pxw, pyw, 0.12)) { okw = false; break; }
        if (inWater(pxw, pyw)) { okw = false; break; }
        if (inBuilding(pxw, pyw)) { okw = false; break; }
        var nearB0 = bldAt(pxw, pyw, 0.8);
        for (var nb0i = 0; nb0i < nearB0.length; nb0i++) { if (nearB0[nb0i] !== hb) { okw = false; break; } }
        if (!okw) { break; }
        var nearB = bldAt(pxw, pyw, 5.5);
        for (var nbi = 0; nbi < nearB.length; nbi++) {
          var nbB = nearB[nbi];
          if (nbB === hb) { continue; }
          if (nbB.sign || nbB.k === 'train_station' || nbB.k === 'hospital' || nbB.k === 'school' || nbB.k === 'public' || nbB.k === 'civic' || nbB.k === 'government') { okw = false; break; }
        }
        if (!okw) { break; }
        if (Math.hypot(pxw - M.landmarks.station[0], pyw - M.landmarks.station[1]) < 26) { okw = false; break; }
        for (var ck = 0; ck < M.crossings.length; ck++) {
          var crc = M.crossings[ck];
          if (Math.abs(crc[0] - pxw) < 8 && Math.abs(crc[1] - pyw) < 8 && Math.hypot(crc[0] - pxw, crc[1] - pyw) < 4.3) { okw = false; break; }
        }
        for (var ak = 0; ak < areas.length && okw; ak++) {
          var aped = areas[ak];
          if (aped.t !== 'ped') { continue; }
          if (pxw > aped.minx - 2 && pxw < aped.maxx + 2 && pyw > aped.miny - 2 && pyw < aped.maxy + 2 && pointInPoly(pxw, pyw, aped.pts)) { okw = false; break; }
        }
      }
      if (!okw) { continue; }
      var wmx3 = wx1c + txw2 * (wa + wb) / 2, wmy3 = wy1c + tyw2 * (wa + wb) / 2;
      var stoneW = 0;
      if (Math.hypot(wmx3 - M.landmarks.station[0], wmy3 - M.landmarks.station[1]) < 150) { stoneW = 1; }
      if (M.landmarks.oncheonjang && Math.hypot(wmx3 - M.landmarks.oncheonjang[0], wmy3 - M.landmarks.oncheonjang[1]) < 90) { stoneW = 1; }
      if (M.landmarks.eouijeong && Math.hypot(wmx3 - M.landmarks.eouijeong[0], wmy3 - M.landmarks.eouijeong[1]) < 90) { stoneW = 1; }
      if (!stoneW) {
        for (var stw = 0; stw < streams.length && !stoneW; stw++) {
          var spw = streams[stw].pts;
          for (var swi = 0; swi + 3 < spw.length; swi += 4) {
            if (ptSegDist(wmx3, wmy3, spw[swi], spw[swi + 1], spw[swi + 2], spw[swi + 3]) < 42) { stoneW = 1; break; }
          }
        }
      }
      walls.push({ x1: wx1c + txw2 * wa, y1: wy1c + tyw2 * wa, x2: wx1c + txw2 * wb, y2: wy1c + tyw2 * wb, h: wh2, col: stoneW ? ['#9c968b', '#918b80', '#a39d92'][Math.floor(hsh(hb.x, hb.y, 239) * 3) % 3] : wcol2, seed: hsh(hb.x + wsi, hb.y, 237), f: hb.f, stone: stoneW });
    }
  }
  /* yellow pedestrian guard fences near signalised crossings on major roads, bollards at the corners */
  for (i = 0; i < M.crossings.length; i++) {
    var crf = M.crossings[i];
    if (!crf[2]) { continue; }
    var nbf = nearestSeg(crf[0], crf[1], 1);
    if (!nbf || nbf.s.w < 7.5 || nbf.s.b) { continue; }
    var rcf = nbf.s;
    var offf = rcf.w / 2 + 0.55;
    for (var sf = -1; sf <= 1; sf += 2) {
      for (var dirf = -1; dirf <= 1; dirf += 2) {
        var uA = dirf > 0 ? 4.3 : -16.0, uB = dirf > 0 ? 16.0 : -4.3;
        var afx = nbf.qx + nbf.tx * uA - nbf.ty * offf * sf, afy = nbf.qy + nbf.ty * uA + nbf.tx * offf * sf;
        var bfx = nbf.qx + nbf.tx * uB - nbf.ty * offf * sf, bfy = nbf.qy + nbf.ty * uB + nbf.tx * offf * sf;
        var okf = true;
        for (var qf = 0; qf <= 2 && okf; qf++) {
          var fpx = afx + (bfx - afx) * qf / 2, fpy = afy + (bfy - afy) * qf / 2;
          if (bldAt(fpx, fpy, 0.2).length || inWater(fpx, fpy)) { okf = false; break; }
          var nbf2 = nearestSeg(fpx, fpy, 1);
          if (nbf2 && nbf2.s.ri !== rcf.ri && nbf2.d < nbf2.s.w / 2 + 1.0) { okf = false; break; }
          if (Math.hypot(fpx - M.landmarks.station[0], fpy - M.landmarks.station[1]) < 24) { okf = false; break; }
        }
        if (!okf) { continue; }
        fences.push({ x1: afx, y1: afy, x2: bfx, y2: bfy, h: 1.0 });
      }
    }
    var ob = rcf.w / 2 + rcf.sw + 0.35;
    for (var b1s = -1; b1s <= 1; b1s += 2) {
      for (var b2s = -1; b2s <= 1; b2s += 2) {
        var bpx = nbf.qx + nbf.tx * 3.0 * b2s - nbf.ty * ob * b1s, bpy = nbf.qy + nbf.ty * 3.0 * b2s + nbf.tx * ob * b1s;
        if (strictGround(bpx, bpy, 0.1) && !bldAt(bpx, bpy, 0.2).length && !inWater(bpx, bpy)) { bollards.push({ x: bpx, y: bpy, h: 0.78 }); }
      }
    }
  }

  /* round 6: one-way entry signs ('일방통행') + wrong-way prohibition signs ('진입 금지') */
  var OW_CL = { primary: 1, secondary: 1, tertiary: 1, unclassified: 1, residential: 1, living_street: 1 };
  function otherRoadAt(px, py, ri) {
    var ci = Math.floor(px / CELL), cj = Math.floor(py / CELL), res = null, bd = 1e9;
    for (var gx = ci - 1; gx <= ci + 1; gx++) {
      for (var gy = cj - 1; gy <= cj + 1; gy++) {
        var arr = getGrid(segGrid, gx, gy); if (!arr) { continue; }
        for (var ai = 0; ai < arr.length; ai++) {
          var s2 = arr[ai]; if (s2.ri === ri || s2.rk || s2.pk || s2.al || s2.c === 'track' || s2.c === 'pedestrian') { continue; }
          var dd = ptSegDist(px, py, s2.x1, s2.y1, s2.x2, s2.y2);
          if (dd < bd) { bd = dd; res = s2; }
        }
      }
    }
    return bd < 12 ? res : null;
  }
  for (i = 0; i < roads.length; i++) {
    var rw1 = roads[i];
    if (!rw1.o || rw1.rk || rw1.pk || rw1.al || rw1.tn || !OW_CL[rw1.c]) { continue; }
    // only segments whose entry (travel start) is at a junction: the whole way as one entry
    var np1 = rw1.pts.length >> 1;
    var ex1, ey1, xx1, xy1, tx1, ty1, ux1, uy1;
    if (rw1.o > 0) {
      ex1 = rw1.pts[0]; ey1 = rw1.pts[1]; xx1 = rw1.pts[2 * np1 - 2]; xy1 = rw1.pts[2 * np1 - 1];
      tx1 = rw1.pts[2] - rw1.pts[0]; ty1 = rw1.pts[3] - rw1.pts[1];
      ux1 = rw1.pts[2 * np1 - 2] - rw1.pts[2 * np1 - 4]; uy1 = rw1.pts[2 * np1 - 1] - rw1.pts[2 * np1 - 3];
    } else {
      ex1 = rw1.pts[2 * np1 - 2]; ey1 = rw1.pts[2 * np1 - 1]; xx1 = rw1.pts[0]; xy1 = rw1.pts[1];
      tx1 = rw1.pts[2 * np1 - 4] - rw1.pts[2 * np1 - 2]; ty1 = rw1.pts[2 * np1 - 3] - rw1.pts[2 * np1 - 1];
      ux1 = rw1.pts[0] - rw1.pts[2]; uy1 = rw1.pts[1] - rw1.pts[3];
    }
    var tl1 = Math.hypot(tx1, ty1) || 1; tx1 /= tl1; ty1 /= tl1;
    var ul1 = Math.hypot(ux1, uy1) || 1; ux1 /= ul1; uy1 /= ul1;
    if (rbAt(ex1, ey1, 10) || rbAt(xx1, xy1, 10)) { continue; }   // roundabout approaches have yield/roundabout signs instead
    var feed = otherRoadAt(ex1, ey1, i);
    function signNear(x, y, r) {
      var arrs = [roadSigns, speedSigns, landmarkSigns, onewaySigns, noEntrySigns, yieldSigns, rbSigns];
      for (var ai = 0; ai < arrs.length; ai++) { var ar = arrs[ai]; for (var q = 0; q < ar.length; q++) { if (Math.hypot(ar[q].x - x, ar[q].y - y) < r) { return true; } } }
      return false;
    }
    if (feed) {
      var placedO = false;
      for (var inO = 0; inO <= 4 && !placedO; inO += 2) {
        var bxO = ex1 - tx1 * inO, byO = ey1 - ty1 * inO;
        for (var sdo = 1; sdo >= -1 && !placedO; sdo -= 2) {
          for (var ko2 = 0; ko2 < 8 && !placedO; ko2++) {
            var so = rw1.w / 2 + rw1.sw + 0.55 + ko2 * 0.45;
            var pxo = bxO + ty1 * so * sdo, pyo = byO - tx1 * so * sdo;
            if (!strictGround(pxo, pyo, 0.1) || bldAt(pxo, pyo, 0.3).length || inWater(pxo, pyo)) { continue; }
            if (signNear(pxo, pyo, 8.0)) { continue; }
            // faces a driver travelling INTO the one-way (normal = -travel)
            onewaySigns.push({ x: pxo, y: pyo, tx: -tx1, ty: -ty1, h: 2.9 });
            placedO = true;
          }
        }
      }
    }
    var back = otherRoadAt(xx1, xy1, i);
    if (back) {
      var placedN = false;
      for (var inN = 0; inN <= 4 && !placedN; inN += 2) {
        var bxN = xx1 + ux1 * inN, byN = xy1 + uy1 * inN;
        for (var sdn = 1; sdn >= -1 && !placedN; sdn -= 2) {
          for (var kn2 = 0; kn2 < 8 && !placedN; kn2++) {
            var sn = rw1.w / 2 + rw1.sw + 0.55 + kn2 * 0.45;
            var pxn = bxN + uy1 * sn * sdn, pyn = byN - ux1 * sn * sdn;
            if (!strictGround(pxn, pyn, 0.1) || bldAt(pxn, pyn, 0.3).length || inWater(pxn, pyn)) { continue; }
            if (signNear(pxn, pyn, 8.0)) { continue; }
            // faces a driver approaching the EXIT from outside (wrong-way): normal = travel direction
            noEntrySigns.push({ x: pxn, y: pyn, tx: ux1, ty: uy1, h: 2.75 });
            placedN = true;
          }
        }
      }
    }
  }

  /* round 6: roundabout entries — yield line location + yield sign + roundabout direction sign */
  var rbsF = M.roundabouts || [];
  for (var rbi = 0; rbi < rbsF.length; rbi++) {
    var rbF = rbsF[rbi];
    for (i = 0; i < roads.length; i++) {
      var re = roads[i];
      if (re.rk || re.pk || re.al || re.tn) { continue; }
      var npe = re.pts.length >> 1;
      var d0 = Math.hypot(re.pts[0] - rbF.x, re.pts[1] - rbF.y), d1 = Math.hypot(re.pts[2 * npe - 2] - rbF.x, re.pts[2 * npe - 1] - rbF.y);
      var endI = d0 < d1 ? 0 : 1, dm = Math.min(d0, d1), dxm = Math.max(d0, d1);
      if (dm > rbF.ro + 14 || dm < rbF.ri - 2 || dxm < dm + 3) { continue; }
      var epx, epy, ux2, uy2;
      if (endI === 0) { epx = re.pts[0]; epy = re.pts[1]; ux2 = re.pts[0] - re.pts[2]; uy2 = re.pts[1] - re.pts[3]; }
      else { epx = re.pts[2 * npe - 2]; epy = re.pts[2 * npe - 1]; ux2 = re.pts[2 * npe - 2] - re.pts[2 * npe - 4]; uy2 = re.pts[2 * npe - 1] - re.pts[2 * npe - 3]; }
      var ul2 = Math.hypot(ux2, uy2) || 1; ux2 /= ul2; uy2 /= ul2;
      var ox2 = (epx - rbF.x), oy2 = (epy - rbF.y), ol2 = Math.hypot(ox2, oy2) || 1; ox2 /= ol2; oy2 /= ol2;
      if (ux2 * ox2 + uy2 * oy2 > 0) { ux2 = -ux2; uy2 = -uy2; }   // inbound = toward the ring centre
      var ylx = rbF.x + ox2 * (rbF.ro - 0.2), yly = rbF.y + oy2 * (rbF.ro - 0.2);
      yieldLocs.push({ x: ylx, y: yly, ux: ux2, uy: uy2, w: re.w, rb: rbi });
      // signs at the kerb, right of the inbound direction, just outside the yield line
      var rvx = uy2, rvy = -ux2;
      var placedY = false;
      for (var sd = 1; sd >= -1 && !placedY; sd -= 2) {
        for (var ky = 0; ky < 12 && !placedY; ky++) {
          var sy2 = re.w / 2 + re.sw + 0.55 + ky * 0.45;
          var px2 = ylx + rvx * sy2 * sd, py2 = yly + rvy * sy2 * sd;
          if (!strictGround(px2, py2, 0.1) || bldAt(px2, py2, 0.3).length || inWater(px2, py2)) { continue; }
          if (Math.hypot(px2 - rbF.x, py2 - rbF.y) < rbF.ro + 0.5) { continue; }
          var dupY = false;
          for (var qy2 = 0; qy2 < yieldSigns.length; qy2++) { if (Math.hypot(yieldSigns[qy2].x - px2, yieldSigns[qy2].y - py2) < 4.5) { dupY = true; break; } }
          for (var qy3 = 0; qy3 < roadSigns.length; qy3++) { if (Math.hypot(roadSigns[qy3].x - px2, roadSigns[qy3].y - py2) < 6.0) { dupY = true; break; } }
          for (var qy4 = 0; qy4 < onewaySigns.length; qy4++) { if (Math.hypot(onewaySigns[qy4].x - px2, onewaySigns[qy4].y - py2) < 2.5) { dupY = true; break; } }
          for (var qy5 = 0; qy5 < noEntrySigns.length; qy5++) { if (Math.hypot(noEntrySigns[qy5].x - px2, noEntrySigns[qy5].y - py2) < 2.5) { dupY = true; break; } }
          if (dupY) { continue; }
          yieldSigns.push({ x: px2, y: py2, tx: ox2, ty: oy2, h: 3.05 });
          rbSigns.push({ x: px2, y: py2, tx: ox2, ty: oy2, h: 2.05 });
          placedY = true;
        }
      }
    }
  }
}

/* ================= landmark identity (round 3): approximations at real landmark coordinates only ================= */
function freeRect(cx0, cy0, hw, hd, step, maxOff, allowPark) {
  // nearest spot around (cx0, cy0) where every sample of a hw x hd rectangle is clear ground (no road / building / water / plaza)
  var st = step || 3, mo = maxOff || 45;
  for (var ring = 0; ring <= mo; ring += st) {
    for (var ox = -ring; ox <= ring; ox += st) {
      for (var oy = -ring; oy <= ring; oy += st) {
        if (ring > 0 && Math.abs(ox) < ring && Math.abs(oy) < ring) { continue; }
        var x = cx0 + ox, y = cy0 + oy, ok = true;
        var sx = Math.min(hw, 2.6), sy = Math.min(hd, 2.6);
        for (var a = -hw; a <= hw + 0.01 && ok; a += sx) {
          for (var b = -hd; b <= hd + 0.01 && ok; b += sy) {
            var px = x + a, py = y + b;
            if (roadAt(px, py) || inBuilding(px, py) || inWater(px, py)) { ok = false; break; }
            var da = inDrivableArea(px, py);
            if (da === 'ped' || da === 'parking' || da === 'pitch' || da === 'water' || (!allowPark && (da === 'park' || da === 'green'))) { ok = false; break; }
          }
        }
        if (ok) { return [x, y]; }
      }
    }
  }
  return null;
}
function treeClear(x, y) {
  if (roadAt(x, y) || inBuilding(x, y) || inWater(x, y)) { return false; }
  for (var i = 0; i < trees.length; i++) { if (Math.hypot(trees[i].x - x, trees[i].y - y) < 3.2) { return false; } }
  return true;
}
function initLandmarks() {
  var i, j, k;
  // ---- 온양온천역: station name on the building, canopy roofs over the real platform strips, entrance porch on the plaza side ----
  var station = null;
  for (i = 0; i < buildings.length; i++) { if (buildings[i].k === 'train_station') { station = buildings[i]; break; } }
  if (station) {
    stationB = station;
    station.sign = '온양온천역'; station.signCol = '#2f6fbf'; station.station = 2;   // round 9: elevated viaduct station (custom 3D builder in 03_world)
    station.h = 7.15 + 6.4;   // top of the elevated station hall (the rooftop name board sits at station.h + 0.30)
    for (i = 0; i < platfs.length; i++) {
      var pp = platfs[i], n = pp.length >> 1;
      if (n < 3) { continue; }
      var cxs = 0, cys = 0; for (j = 0; j < n; j++) { cxs += pp[2 * j]; cys += pp[2 * j + 1]; } cxs /= n; cys /= n;
      var dx = pp[2] - pp[0], dy = pp[3] - pp[1], L = Math.hypot(dx, dy);
      var w = Math.hypot(pp[4] - pp[2], pp[5] - pp[3]);
      if (L < 1) { dx = pp[4] - pp[2]; dy = pp[5] - pp[3]; L = Math.hypot(dx, dy); }
      if (L < 4) { continue; }
      // platform canopies stand on the platform axis, above the station roof line so they read from the street
      // (round 9: the elevated station builder draws its own platform canopies on the viaduct)
      if (station.station !== 2) { landmarkStructs.push({ type: 'canopy', x: cxs, y: cys, a: Math.atan2(dx / L, dy / L), hl: L * 0.40, hw: Math.max(1.5, Math.min(w, 9) * 0.38), z0: station.h + 0.25, z1: station.h + 0.85 }); }
    }
    var pl = null; for (i = 0; i < areas.length; i++) { if (areas[i].t === 'ped') { pl = areas[i]; break; } }
    var px0 = pl ? pl.x : station.cx, py0 = pl ? pl.y : station.cy - 40;
    var sp2 = station.pts, sn = sp2.length >> 1, bE = -1, bD = 1e9;
    for (i = 0; i < sn; i++) {
      k = (i + 1) % sn; var mx2 = (sp2[2 * i] + sp2[2 * k]) / 2, my2 = (sp2[2 * i + 1] + sp2[2 * k + 1]) / 2;
      var dd2 = Math.hypot(mx2 - px0, my2 - py0);
      if (dd2 < bD) { bD = dd2; bE = i; }
    }
    if (bE >= 0 && station.station !== 2) {
      k = (bE + 1) % sn;
      var ax2 = sp2[2 * bE], ay2 = sp2[2 * bE + 1], bx2 = sp2[2 * k], by2 = sp2[2 * k + 1];
      var el2 = Math.hypot(bx2 - ax2, by2 - ay2) || 1, ex2 = (bx2 - ax2) / el2, ey2 = (by2 - ay2) / el2;
      var onx = -ey2, ony = ex2;
      if (onx * (px0 - (ax2 + bx2) / 2) + ony * (py0 - (ay2 + by2) / 2) < 0) { onx = -onx; ony = -ony; }
      var porchDepth = 4.4;
      landmarkStructs.push({ type: 'porch', x: (ax2 + bx2) / 2 + onx * porchDepth * 0.5, y: (ay2 + by2) / 2 + ony * porchDepth * 0.5, a: Math.atan2(onx, ony), hl: Math.min(10, el2 * 0.3), hw: porchDepth * 0.5, z0: 4.4, z1: 4.85 });
    }
  }
  // ---- 온양온천장: small welcoming square (approximation) with a generic gate shape ----
  var lj = M.landmarks.oncheonjang;
  if (lj) {
    var spot = freeRect(lj[0], lj[1], 11, 7, 3, 48);
    if (spot) {
      var sq = { x: spot[0], y: spot[1], hw: 11, hd: 7 };
      landmarkPads.push(sq);
      var tpos = [[-8.6, -4.9, 6.4, 2.0, 0.45], [8.6, -4.9, 6.2, 1.9, 0.55], [-8.6, 4.9, 6.0, 1.8, 0.35], [8.6, 4.9, 6.5, 2.0, 0.6]];
      for (i = 0; i < tpos.length; i++) { if (treeClear(sq.x + tpos[i][0], sq.y + tpos[i][1])) { addTree(sq.x + tpos[i][0], sq.y + tpos[i][1], tpos[i][2], tpos[i][3], tpos[i][4]); } }
      landmarkStructs.push({ type: 'gate', x: sq.x, y: sq.y - 4.6, a: 0, span: 3.8, h: 3.5 });
      plazaProps.push({ x: sq.x - 5.2, y: sq.y + 4.4, a: 0, planter: false, seed: 0.11 });
      plazaProps.push({ x: sq.x + 5.2, y: sq.y + 4.4, a: 0, planter: false, seed: 0.12 });
      plazaProps.push({ x: sq.x - 2.4, y: sq.y + 1.4, a: 0.3, planter: true, seed: 0.13 });
      plazaProps.push({ x: sq.x + 2.4, y: sq.y + 1.4, a: -0.3, planter: true, seed: 0.14 });
    }
  }
  // ---- 어의정: small pavilion shape beside the stream (approximation, no name on it) ----
  var eu = M.landmarks.eouijeong;
  if (eu) {
    var spot2 = freeRect(eu[0], eu[1], 6.5, 6.5, 2.5, 30, 1);
    if (spot2) {
      landmarkPads.push({ x: spot2[0], y: spot2[1], hw: 6.5, hd: 6.5, stone: 1 });
      landmarkStructs.push({ type: 'pavilion', x: spot2[0], y: spot2[1], r: 2.5, h: 2.9, sides: 6, a: 0.3 });
      plazaProps.push({ x: spot2[0] - 4.9, y: spot2[1] + 1.4, a: 1.57, planter: false, seed: 0.51 });
      plazaProps.push({ x: spot2[0] + 4.9, y: spot2[1] - 1.4, a: 1.57, planter: false, seed: 0.52 });
      plazaProps.push({ x: spot2[0] + 1.4, y: spot2[1] + 4.9, a: 3.14, planter: true, seed: 0.53 });
      if (treeClear(spot2[0] - 8.2, spot2[1] - 2.5)) { addTree(spot2[0] - 8.2, spot2[1] - 2.5, 7.0, 2.3, 0.42); }
      if (treeClear(spot2[0] + 8.0, spot2[1] + 3.0)) { addTree(spot2[0] + 8.0, spot2[1] + 3.0, 6.6, 2.1, 0.58); }
    }
  }
}
/* ================= moving traffic (round 3): simple cars on primary / secondary roads, right-hand lanes ================= */
var traffic = [], trafficSeed = 20261228, trafficTotal = 0;   // round 9 SOLO DRIVE: 0 AI traffic cars
function trRand() { trafficSeed = (trafficSeed * 1664525 + 1013904223) >>> 0; return trafficSeed / 4294967296; }
function laneOff(r) {
  // round 6: centre of the right-most lane of the travel direction, from the real lane count
  var lanes = r.ln || Math.max(1, Math.round((r.w - (r.o ? 0.8 : 1.4)) / 3.2));
  var lw, off;
  if (r.o) { lw = (r.w - 0.8) / lanes; off = r.w * 0.5 - 0.4 - lw * 0.5; }
  else { var per = Math.max(1, Math.floor(lanes / 2)); lw = (r.w - 1.4) / (per * 2); off = 0.7 + lw * (per - 0.5); }
  var mx = r.w * 0.5 - 1.05;
  if (off > mx) { off = mx; }
  if (off < 1.15) { off = Math.min(1.15, mx); }
  return off;
}
function roadAtDist(r, dir, s) {
  // point at distance s along the road polygon, travelling with dir (+1 from pts[0], -1 from the last point)
  var p = r.pts, n = p.length >> 1, j;
  if (dir > 0) {
    var acc = 0;
    for (j = 0; j < n - 1; j++) {
      var x1 = p[2 * j], y1 = p[2 * j + 1], x2 = p[2 * j + 2], y2 = p[2 * j + 3];
      var dl = Math.hypot(x2 - x1, y2 - y1);
      if (s <= acc + dl || j === n - 2) { var t = dl > 1e-6 ? clamp((s - acc) / dl, 0, 1) : 0; return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, (x2 - x1) / (dl || 1), (y2 - y1) / (dl || 1)]; }
      acc += dl;
    }
  } else {
    var acc2 = 0;
    for (j = n - 2; j >= 0; j--) {
      var ex2 = p[2 * j + 2], ey2 = p[2 * j + 3], sx3 = p[2 * j], sy3 = p[2 * j + 1];
      var dl2 = Math.hypot(sx3 - ex2, sy3 - ey2);
      if (s <= acc2 + dl2 || j === 0) { var t2 = dl2 > 1e-6 ? clamp((s - acc2) / dl2, 0, 1) : 0; return [ex2 + (sx3 - ex2) * t2, ey2 + (sy3 - ey2) * t2, (sx3 - ex2) / (dl2 || 1), (sy3 - ey2) / (dl2 || 1)]; }
      acc2 += dl2;
    }
  }
  return [p[0], p[1], 0, 1];
}
function roadDistAlong(r, dir, x, y) {
  // distance along the road (in travel direction dir) of the point on the centre line nearest to (x, y)
  var p = r.pts, n = p.length >> 1, acc = 0, best = 1e9, bd = 0;
  for (var j = 0; j < n - 1; j++) {
    var x1 = p[2 * j], y1 = p[2 * j + 1], x2 = p[2 * j + 2], y2 = p[2 * j + 3];
    var dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    var t = l2 > 1e-9 ? clamp(((x - x1) * dx + (y - y1) * dy) / l2, 0, 1) : 0;
    var d = Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t));
    if (d < best) { best = d; bd = acc + Math.sqrt(l2) * t; }
    acc += Math.sqrt(l2);
  }
  return dir > 0 ? bd : (acc - bd);
}
function roadTangent(r, dir, s) {
  // smoothed travel direction (chord over ±1.5 m) so the lane offset does not jump at polyline corners
  var a = roadAtDist(r, dir, Math.max(0, s - 1.5)), b = roadAtDist(r, dir, Math.min(r.trLen, s + 1.5));
  var dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
  if (l < 0.05) { return null; }
  return [dx / l, dy / l];
}
function trafficPlace(tc) {
  var r = tc.r, q = roadAtDist(r, tc.dir, tc.s), off = laneOff(r);
  var tng = roadTangent(r, tc.dir, tc.s);
  var tx = tng ? tng[0] : q[2], ty = tng ? tng[1] : q[3];
  // right-hand traffic: the lane sits to the right of the direction of travel
  tc.x = q[0] + ty * off; tc.y = q[1] - tx * off;
  tc.tx = tx; tc.ty = ty;
  tc.a = Math.atan2(tx, ty);
  tc.centerD = off; tc.roadW = r.w; tc.roadName = r.n;
}
function initTraffic() {
  traffic.length = 0; trafficSeed = 20261228;
  var elig = [];
  for (var i = 0; i < roads.length; i++) {
    var r = roads[i];
    if (r.c !== 'primary' && r.c !== 'secondary') { continue; }
    if (r.rk || r.pk || r.al || r.tn) { continue; }
    if (!r.trLen) { var L = 0; for (var j = 0; j + 3 < r.pts.length; j += 2) { L += Math.hypot(r.pts[j + 2] - r.pts[j], r.pts[j + 3] - r.pts[j + 1]); } r.trLen = L; }
    if (r.trLen > 30) { elig.push(r); }
    // endpoint adjacency (junction nodes): other eligible roads with an endpoint within 16 m
    r.trEnds = [null, null];
  }
  function dirAllowed(road, dir) {
    // round 6: a one-way road only allows travel along its 'o' direction
    if (road.o === 1) { return dir === 1; }
    if (road.o === -1) { return dir === -1; }
    return true;
  }
  for (var a = 0; a < elig.length; a++) {
    var ra = elig[a], na = ra.pts.length;
    var ends = [[ra.pts[0], ra.pts[1]], [ra.pts[na - 2], ra.pts[na - 1]]];
    for (var e = 0; e < 2; e++) {
      var list = [];
      for (var b = 0; b < elig.length; b++) {
        if (elig[b] === ra) { continue; }
        var rb = elig[b], nb = rb.pts.length;
        var d0 = Math.hypot(rb.pts[0] - ends[e][0], rb.pts[1] - ends[e][1]);
        var d1 = Math.hypot(rb.pts[nb - 2] - ends[e][0], rb.pts[nb - 1] - ends[e][1]);
        if (d0 < 8.5 && d0 <= d1) { if (dirAllowed(rb, 1)) { list.push([rb, 1, d0]); } }
        else if (d1 < 8.5) { if (dirAllowed(rb, -1)) { list.push([rb, -1, d1]); } }
      }
      ra.trEnds[e] = list;
    }
  }
  // spawn trafficTotal cars spread over the network (min 30 m apart), respecting one-way direction
  var tries = 0;
  while (traffic.length < trafficTotal && tries < 4000) {
    tries++;
    var rr = elig[Math.floor(trRand() * elig.length)];
    var dir = rr.o === 1 ? 1 : (rr.o === -1 ? -1 : (trRand() < 0.5 ? 1 : -1));
    if (!dirAllowed(rr, dir)) { continue; }
    var s = trRand() * rr.trLen;
    var q = roadAtDist(rr, dir, s);
    var off = laneOff(rr);
    var px = q[0] + q[3] * off, py = q[1] - q[2] * off;
    var ok = true;
    for (var k = 0; k < traffic.length; k++) { if (Math.hypot(traffic[k].x - px, traffic[k].y - py) < 30) { ok = false; break; } }
    if (!ok) { continue; }
    var tc = { r: rr, dir: dir, s: s, base: 7.2 + trRand() * 3.8, v: 0, c: Math.floor(trRand() * CARC.length), turn: 0, turnFrom: 0, turnTo: 0, x: px, y: py, a: 0, tx: 0, ty: 1, i: traffic.length };
    tc.v = tc.base;
    trafficPlace(tc);
    traffic.push(tc);
  }
}
function updateTraffic(dt) {
  var i, k, tc;
  for (i = 0; i < traffic.length; i++) {
    tc = traffic[i];
    if (tc.turn > 0) {
      // U-turn at a dead end: heading turns around while the car swings from its lane through the centre line to the opposite lane
      tc.turn -= dt;
      var u = clamp(1 - tc.turn / tc.turnDur, 0, 1);
      var su = u * u * (3 - 2 * u);
      tc.a = tc.turnFrom + Math.PI * su;
      var qq = roadAtDist(tc.r, tc.dir, tc.s);
      var tngT = roadTangent(tc.r, tc.dir, tc.s) || [qq[2], qq[3]];
      var offT = laneOff(tc.r) * (1 - 2 * su);
      tc.x = qq[0] + tngT[1] * offT; tc.y = qq[1] - tngT[0] * offT;
      if (tc.turn <= 0) {
        tc.dir = -tc.dir; tc.s = 0; tc.turn = 0;
        trafficPlace(tc);
      }
      continue;
    }
    // car-following: keep a safe gap behind the nearest car ahead in the same direction
    var leadD = 1e9, sn = Math.sin(tc.a), cs = Math.cos(tc.a);
    for (k = 0; k < traffic.length; k++) {
      if (k === i) { continue; }
      var ot = traffic[k];
      var dx = ot.x - tc.x, dy = ot.y - tc.y;
      var ahead = dx * sn + dy * cs;
      if (ahead < 0.5 || ahead > 24) { continue; }
      var side = Math.abs(dx * cs - dy * sn);
      if (side > 1.7) { continue; }
      if (Math.sin(ot.a) * sn + Math.cos(ot.a) * cs < -0.2) { continue; }   // oncoming car, not a leader
      if (ahead < leadD) { leadD = ahead; }
    }
    // the player's car is an obstacle too: slow down and stop behind it with a safe gap while it blocks the lane
    var pdx = S.car.x - tc.x, pdy = S.car.y - tc.y;
    var pAhead = pdx * sn + pdy * cs;
    if (pAhead > 0.5 && pAhead < 25.5 && Math.abs(pdx * cs - pdy * sn) < 2.0 && pAhead < leadD) { leadD = pAhead; }
    // round 6: obey a signalised crossing ahead — stop at the stop line on red, go on green
    var sigGap = 1e9, sigRed = 0, sigPh = 0;
    var crossN = M.crossings || [];
    for (var cj = 0; cj < crossN.length; cj++) {
      var crN = crossN[cj];
      if (!crN[2]) { continue; }
      if (Math.abs(crN[0] - tc.x) > 44 || Math.abs(crN[1] - tc.y) > 44) { continue; }
      var scN = roadDistAlong(tc.r, tc.dir, crN[0], crN[1]);      // distance along travel direction from the road start
      if (scN <= tc.s + 0.5 || scN > tc.s + 34) { continue; }
      var qN = roadAtDist(tc.r, tc.dir, scN);
      if (Math.hypot(qN[0] - crN[0], qN[1] - crN[1]) > tc.r.w * 0.5 + 2.2) { continue; }
      var phN = hsh(crN[0], crN[1], 51) * 22;
      var stN = sigState(phN, S.t);
      var gapN = (scN - 5.3 - CAR_HL - 0.4) - tc.s;            // car front at the stop line
      if (gapN < sigGap) { sigGap = gapN; sigPh = phN; sigRed = (stN === 2 || (stN === 1 && gapN > 5)) ? 1 : 0; }
    }
    tc.sigRed = sigRed; tc.sigGap = sigGap < 1e8 ? sigGap : -1; tc.sigPh = sigPh;
    var want = tc.base;
    if (leadD < 7.5) { want = 0; }
    else if (leadD < 22) { want = tc.base * (leadD - 7.5) / 14.5; }
    if (sigRed && sigGap > -3) {
      var wantS = sigGap < 1.0 ? 0 : tc.base * Math.min(1, (sigGap - 1.0) / 11) * 0.92;
      if (wantS < want) { want = wantS; }
    }
    // brake a little harder when the gap is already short (e.g. the player cut in close ahead)
    tc.v += (want - tc.v) * Math.min(1, dt * ((want < tc.v && (leadD < 9 || (sigRed && sigGap < 9))) ? 4.2 : 2.2));
    if (tc.v < 0.02) { tc.v = 0; }
    // do not creep past the stop line while red (creeping acceleration around v~0)
    if (sigRed && sigGap < 1.0 && sigGap > -0.8) { tc.v = 0; }
    tc.s += tc.v * dt;
    if (tc.s >= tc.r.trLen) {
      // junction: pick a random onward road from the roads that meet at this end; dead end → U-turn
      var endIdx = tc.dir > 0 ? 1 : 0;
      var list = tc.r.trEnds[endIdx];
      if (list && list.length && tc.v > 0.5) {
        // prefer the road whose endpoint is closest to this junction (smallest positional step)
        var minG = 1e9, cand = [];
        for (k = 0; k < list.length; k++) { if (list[k][2] < minG) { minG = list[k][2]; } }
        for (k = 0; k < list.length; k++) { if (list[k][2] <= minG + 2.5) { cand.push(list[k]); } }
        var pick = cand[Math.floor(trRand() * cand.length)];
        var endP = roadAtDist(tc.r, tc.dir, tc.r.trLen);
        tc.bx = tc.x; tc.by = tc.y; tc.ba = tc.a; tc.bcx = endP[0]; tc.bcy = endP[1]; tc.blend = 0.6;   // curve into the new road's lane through the junction
        tc.r = pick[0]; tc.dir = pick[1];
        tc.s = roadDistAlong(tc.r, tc.dir, endP[0], endP[1]);   // continue from the point on the new road nearest the junction
        trafficPlace(tc);
        tc.blendT = 0.6;
      } else {
        if (tc.r.o) {
          // one-way dead end: never U-turn against the arrow — wrap to the allowed start point
          tc.dir = tc.r.o > 0 ? 1 : -1; tc.s = 0; tc.turn = 0; tc.v = Math.max(tc.v, 2); trafficPlace(tc);
        } else {
          tc.s = tc.r.trLen; tc.turn = 1.6; tc.turnDur = 1.6; tc.turnFrom = tc.a; tc.v = 0;
        }
      }
    }
    if (tc.turn <= 0) { trafficPlace(tc); }
    if (tc.blend > 0) {
      tc.blend -= dt;
      var bk = clamp(1 - tc.blend / (tc.blendT || 0.6), 0, 1); bk = bk * bk * (3 - 2 * bk);
      var ttx = tc.x, tty = tc.y;
      var om = 1 - bk;
      tc.x = om * om * tc.bx + 2 * bk * om * tc.bcx + bk * bk * ttx;
      tc.y = om * om * tc.by + 2 * bk * om * tc.bcy + bk * bk * tty;
      var da = tc.ba - tc.a; while (da > Math.PI) { da -= 2 * Math.PI; } while (da < -Math.PI) { da += 2 * Math.PI; }
      tc.a += da * om;
    }
  }
}
/* ================= pedestrians (round 5): people on sidewalks, the station plaza, park paths and the landmark squares ================= */
var PED_H = 1.70, PED_DD = 170, PED_FULL = 80;
var PED_JACKET = ['#b8463b', '#2e5f8a', '#3d6b4f', '#d6c9ae', '#5a4a6e', '#33373d', '#b5822f', '#7b8fa3', '#a34d6b', '#4d7a78', '#dfe0dc', '#3b4a5e'];
var PED_PANTS = ['#2b3038', '#3a3f4a', '#4a5568', '#514a3f', '#33363b', '#5c6470'];
var PED_SKIN = ['#e0b494', '#d4a17f', '#c99470', '#e8c0a2'];
var PED_HAIR = ['#1f1a17', '#2a221d', '#3a2c22', '#4a3a2e', '#151515'];
var PED_BAG = ['#2f3338', '#7a3b32', '#3d5a78', '#5a5040'];
var PED_SHOPK = { restaurant: 1, cafe: 1, fast_food: 1, convenience: 1, bakery: 1, pub: 1, bar: 1, ice_cream: 1, hairdresser: 1, beauty: 1, clothes: 1, mobile_phone: 1, electronics: 1, variety_store: 1, furniture: 1, florist: 1, laundry: 1, butcher: 1, pharmacy: 1, supermarket: 1 };
function pedRand() { pedSeed = (pedSeed * 1664525 + 1013904223) >>> 0; return pedSeed / 4294967296; }

function pedPropClear(x, y) {
  // clearance (m) from plaza furniture and ground-level landmark structures; overhead porch/canopy do not block walking
  var m = 1e9, i, d;
  for (i = 0; i < plazaProps.length; i++) { var pp = plazaProps[i]; d = Math.hypot(x - pp.x, y - pp.y) - 1.05; if (d < m) { m = d; } }
  for (i = 0; i < landmarkStructs.length; i++) {
    var s = landmarkStructs[i];
    if (s.type === 'pavilion') { d = Math.hypot(x - s.x, y - s.y) - (s.r + 0.85); if (d < m) { m = d; } }
    else if (s.type === 'gate') { d = Math.hypot(x - s.x, y - s.y) - (s.span * 0.5 + 0.75); if (d < m) { m = d; } }
  }
  return m;
}
function pedNearBuilding(x, y, r) {
  var ci = Math.floor(x / CELL), cj = Math.floor(y / CELL), rr = r + 0.2;
  for (var gx = ci - 1; gx <= ci + 1; gx++) {
    for (var gy = cj - 1; gy <= cj + 1; gy++) {
      var arr = getGrid(bldGrid, gx, gy); if (!arr) { continue; }
      for (var i = 0; i < arr.length; i++) {
        var b = arr[i];
        if (x < b.minx - rr || x > b.maxx + rr || y < b.miny - rr || y > b.maxy + rr) { continue; }
        if (x >= b.minx && x <= b.maxx && y >= b.miny && y <= b.maxy && pointInPoly(x, y, b.pts)) { return true; }
        for (var k = 0; k < 4; k++) { var a = k * 1.5708 + 0.785; if (pointInPoly(x + Math.cos(a) * r, y + Math.sin(a) * r, b.pts)) { return true; } }
        var p = b.pts, n = p.length >> 1;
        for (var j = 0; j < n; j++) { var ex = Math.abs(x - p[2 * j]), ey = Math.abs(y - p[2 * j + 1]); if (ex < r && ey < r && Math.hypot(ex, ey) < r) { return true; } }
      }
    }
  }
  return false;
}
var pedWaterInfo = null;
function pedInWater(x, y) {
  // light water test for pedestrian path building (no bridge special-case: bridge roads are never used for sidewalks)
  if (!pedWaterInfo) {
    var wa = [], sb = [];
    for (var i = 0; i < areas.length; i++) { if (areas[i].t === 'water') { wa.push(areas[i]); } }
    for (var k = 0; k < streams.length; k++) {
      var p = streams[k].pts, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (var j = 0; j < p.length; j += 2) { if (p[j] < x0) { x0 = p[j]; } if (p[j] > x1) { x1 = p[j]; } if (p[j + 1] < y0) { y0 = p[j + 1]; } if (p[j + 1] > y1) { y1 = p[j + 1]; } }
      sb.push([x0 - streams[k].w, x1 + streams[k].w, y0 - streams[k].w, y1 + streams[k].w]);
    }
    pedWaterInfo = { wa: wa, sb: sb };
  }
  var w = pedWaterInfo, m, ii;
  for (ii = 0; ii < w.wa.length; ii++) {
    var a = w.wa[ii];
    if (x >= a.minx && x <= a.maxx && y >= a.miny && y <= a.maxy && pointInPoly(x, y, a.pts)) { return true; }
  }
  for (m = 0; m < streams.length; m++) {
    var b = w.sb[m];
    if (x < b[0] || x > b[1] || y < b[2] || y > b[3]) { continue; }
    var st = streams[m], sp = st.pts;
    for (var q = 0; q < sp.length / 2 - 1; q++) {
      var sx1 = sp[2 * q], sy1 = sp[2 * q + 1], sx2 = sp[2 * q + 2], sy2 = sp[2 * q + 3];
      if (x < Math.min(sx1, sx2) - 8 || x > Math.max(sx1, sx2) + 8 || y < Math.min(sy1, sy2) - 8 || y > Math.max(sy1, sy2) + 8) { continue; }
      var dx = sx2 - sx1, dy = sy2 - sy1, l2 = dx * dx + dy * dy;
      var t = l2 > 1e-6 ? clamp(((x - sx1) * dx + (y - sy1) * dy) / l2, 0, 1) : 0;
      if (Math.hypot(x - (sx1 + dx * t), y - (sy1 + dy * t)) < st.w * 0.5 - 0.5) { return true; }
    }
  }
  return false;
}
function pedOnCarriageway(x, y, pad) {
  var ci = Math.floor(x / CELL), cj = Math.floor(y / CELL), p0 = pad === undefined ? 0.32 : pad;
  for (var gx = ci - 1; gx <= ci + 1; gx++) {
    for (var gy = cj - 1; gy <= cj + 1; gy++) {
      var arr = getGrid(segGrid, gx, gy); if (!arr) { continue; }
      for (var k = 0; k < arr.length; k++) {
        var s = arr[k], dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy;
        var t = l2 > 1e-6 ? clamp(((x - s.x1) * dx + (y - s.y1) * dy) / l2, 0, 1) : 0;
        if (Math.hypot(x - (s.x1 + dx * t), y - (s.y1 + dy * t)) <= s.w / 2 + p0) { return true; }
      }
    }
  }
  return false;
}
function pedClearGround(x, y) {
  // walkable ground: off every carriageway, outside buildings, water, plaza furniture
  if (pedOnCarriageway(x, y, 0.32)) { return false; }
  if (pedInWater(x, y)) { return false; }
  if (pedNearBuilding(x, y, 0.45)) { return false; }
  if (pedPropClear(x, y) < 0.72) { return false; }
  return true;
}
function pedAddRawPath(pts, zone, closed, name) {
  var n = pts.length >> 1; if (n < 3) { return; }
  var cum = [0], L = 0, i;
  for (i = 1; i < n; i++) { L += Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]); cum.push(L); }
  if (closed) { L += Math.hypot(pts[0] - pts[2 * (n - 1)], pts[1] - pts[2 * (n - 1) + 1]); cum.push(L); }
  if (L < 9) { return; }
  pedPaths.push({ pts: pts, cum: cum, len: L, zone: zone, closed: !!closed, name: name || '', lk0: -1, lk0e: 0, lk1: -1, lk1e: 0, w: 1 });
}
function pedAddPath(pts, zone, closed, name) {
  // split into runs whose straight segments stay on clear ground (the segment midpoints are validated too,
  // so a chord between two valid samples cannot cut across a carriageway corner)
  var n0 = pts.length >> 1, runs = [], cur = [pts[0], pts[1]], i, q;
  for (i = 1; i < n0; i++) {
    var ax = pts[2 * (i - 1)], ay = pts[2 * (i - 1) + 1], bx = pts[2 * i], by = pts[2 * i + 1];
    var ok = pedClearGround((ax + bx) * 0.5, (ay + by) * 0.5);
    if (ok) { cur.push(bx, by); }
    else { if (cur.length >= 6) { runs.push([cur, false]); } cur = [bx, by]; }
  }
  if (closed && n0 >= 3) {
    var cx0 = pts[2 * (n0 - 1)], cy0 = pts[2 * (n0 - 1) + 1];
    if (pedClearGround((cx0 + pts[0]) * 0.5, (cy0 + pts[1]) * 0.5) && cur.length >= 6) { runs.push([cur, true]); cur = null; }
  }
  if (cur && cur.length >= 6) { runs.push([cur, false]); }
  for (q = 0; q < runs.length; q++) { pedAddRawPath(runs[q][0], zone, runs[q][1], name); }
}
function pedScanLine(ax, ay, bx, by, step, ok, zone, name) {
  var L = Math.hypot(bx - ax, by - ay), n = Math.max(2, Math.round(L / step) + 1), run = [];
  for (var i = 0; i <= n; i++) {
    var t = i / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
    if (ok(x, y)) { run.push(x, y); }
    else { if (run.length >= 10) { pedAddPath(run, zone, false, name); } run = []; }
  }
  if (run.length >= 10) { pedAddPath(run, zone, false, name); }
}
function pedPos(pth, s) {
  var c = pth.cum, n = c.length, pts = pth.pts;
  if (s <= 0) { return [pts[0], pts[1]]; }
  if (s >= pth.len) { s = pth.len; }
  for (var i = 1; i < n; i++) {
    if (c[i] >= s) {
      var t = (s - c[i - 1]) / ((c[i] - c[i - 1]) || 1);
      var x0 = pts[2 * (i - 1)], y0 = pts[2 * (i - 1) + 1];
      var x1 = (i === n - 1 && pth.closed) ? pts[0] : pts[2 * i];
      var y1 = (i === n - 1 && pth.closed) ? pts[1] : pts[2 * i + 1];
      return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
    }
  }
  var m = pts.length;
  return [pts[m - 2], pts[m - 1]];
}
function initPedestrians() {
  var i, j, k;
  pedPaths.length = 0; pedestrians.length = 0;
  /* 1. sidewalk runs: every road that has a sidewalk, both sides, sampled every 3 m and trimmed to clear stretches */
  for (i = 0; i < roads.length; i++) {
    var r = roads[i];
    if (r.sw < 0.45 || r.c === 'pedestrian' || r.c === 'track' || r.b) { continue; }
    for (var side = -1; side <= 1; side += 2) {
      var off = r.w / 2 + r.sw * 0.52;
      var run = [];
      walkPolyline(r.pts, 4.0, (function (rr, sd, of) {
        return function (x, y, tx, ty) {
          var px = x - ty * of * sd, py = y + tx * of * sd;
          if (pedClearGround(px, py)) { run.push(px, py); }
          else { if (run.length >= 10) { pedAddPath(run, 'sidewalk', false, rr.n || ''); } run = []; }
          return true;
        };
      })(r, side, off));
      if (run.length >= 10) { pedAddPath(run, 'sidewalk', false, r.n || ''); }
    }
  }
  /* 2. station plaza (closed pedestrian area): scan-line paths in both directions inside the polygon */
  for (i = 0; i < areas.length; i++) {
    var pa0 = areas[i];
    if (pa0.t !== 'ped') { continue; }
    var okPl = (function (q) { return function (x, y) { return pointInPoly(x, y, q.pts) && pedClearGround(x, y); }; })(pa0);
    var cnt = 0;
    for (var yy = pa0.miny + 1.6; yy < pa0.maxy - 1.6 && cnt < 16; yy += 3.0, cnt++) { pedScanLine(pa0.minx + 0.5, yy, pa0.maxx - 0.5, yy, 2.5, okPl, 'plaza', pa0.n || ''); }
    cnt = 0;
    for (var xx = pa0.minx + 1.6; xx < pa0.maxx - 1.6 && cnt < 16; xx += 3.0, cnt++) { pedScanLine(xx, pa0.miny + 0.5, xx, pa0.maxy - 0.5, 2.5, okPl, 'plaza', pa0.n || ''); }
  }
  /* 3. landmark squares (온양온천장 square, 어의정 stone pad): scan-lines inside the pad, clear of the gate, pavilion, benches and planters */
  for (i = 0; i < landmarkPads.length; i++) {
    var pd = landmarkPads[i];
    var okSq = (function (q) {
      return function (x, y) {
        if (Math.abs(x - q.x) > q.hw - 0.7 || Math.abs(y - q.y) > q.hd - 0.7) { return false; }
        return pedClearGround(x, y);
      };
    })(pd);
    for (var dyy = -(pd.hd - 1.6); dyy <= pd.hd - 1.6 + 0.01; dyy += 2.3) { pedScanLine(pd.x - (pd.hw - 1.0), pd.y + dyy, pd.x + (pd.hw - 1.0), pd.y + dyy, 2.2, okSq, 'square', ''); }
    for (var dxx = -(pd.hw - 1.6); dxx <= pd.hw - 1.6 + 0.01; dxx += 2.3) { pedScanLine(pd.x + dxx, pd.y - (pd.hd - 1.0), pd.x + dxx, pd.y + (pd.hd - 1.0), 2.2, okSq, 'square', ''); }
  }
  /* 4. park paths: an oval loop inside the park polygon when it fits, else scan-lines; nearest 10 parks to the town core */
  var parkCount = 0;
  for (i = 0; i < areas.length && parkCount < 10; i++) {
    var pk = areas[i];
    if (pk.t !== 'park' || pk.a < 900) { continue; }
    if (Math.hypot(pk.x - 660, pk.y + 360) > 950) { continue; }
    var okPk = (function (q) { return function (x, y) { return pointInPoly(x, y, q.pts) && pedClearGround(x, y); }; })(pk);
    var bw = pk.maxx - pk.minx, bh = pk.maxy - pk.miny, loop = null;
    var fr = [0.32, 0.25, 0.18];
    for (var fi = 0; fi < fr.length && !loop; fi++) {
      var erx = bw * fr[fi], ery = bh * fr[fi]; if (erx < 5 || ery < 5) { continue; }
      var ptsE = [], okE = true;
      for (var ea = 0; ea < 20; ea++) {
        var an = ea * Math.PI * 2 / 20, ex = pk.x + Math.cos(an) * erx, ey = pk.y + Math.sin(an) * ery;
        if (!okPk(ex, ey)) { okE = false; break; }
        ptsE.push(ex, ey);
      }
      if (okE) { loop = ptsE; }
    }
    if (loop) { pedAddPath(loop, 'park', true, pk.n || ''); }
    else {
      pedScanLine(pk.minx + 2, pk.miny + bh * 0.35, pk.maxx - 2, pk.miny + bh * 0.35, 3.0, okPk, 'park', pk.n || '');
      pedScanLine(pk.minx + 2, pk.miny + bh * 0.65, pk.maxx - 2, pk.miny + bh * 0.65, 3.0, okPk, 'park', pk.n || '');
      pedScanLine(pk.minx + bw * 0.35, pk.miny + 2, pk.minx + bw * 0.35, pk.maxy - 2, 3.0, okPk, 'park', pk.n || '');
    }
    parkCount++;
  }
  /* link open sidewalk ends that meet at a corner (within 2.2 m, connector clear) so walkers can turn the corner */
  var buckets = {}, ends = [];
  for (i = 0; i < pedPaths.length; i++) {
    var pt = pedPaths[i]; if (pt.closed || pt.zone !== 'sidewalk') { continue; }
    var e0 = ends.length; ends.push({ p: i, e: 0, x: pt.pts[0], y: pt.pts[1] });
    ends.push({ p: i, e: 1, x: pt.pts[pt.pts.length - 2], y: pt.pts[pt.pts.length - 1] });
    for (var q2 = 0; q2 < 2; q2++) { var kx = Math.floor(ends[e0 + q2].x / 4), ky = Math.floor(ends[e0 + q2].y / 4), kk = kx * 4096 + ky; if (!buckets[kk]) { buckets[kk] = []; } buckets[kk].push(e0 + q2); }
  }
  var cands = [];
  for (i = 0; i < ends.length; i++) {
    var E = ends[i], bx0 = Math.floor(E.x / 4), by0 = Math.floor(E.y / 4);
    for (var gx = bx0 - 1; gx <= bx0 + 1; gx++) {
      for (var gy = by0 - 1; gy <= by0 + 1; gy++) {
        var arr = buckets[gx * 4096 + gy]; if (!arr) { continue; }
        for (var ai = 0; ai < arr.length; ai++) {
          var j2 = arr[ai]; if (j2 <= i) { continue; }
          var F = ends[j2]; if (F.p === E.p) { continue; }
          var dd = Math.hypot(E.x - F.x, E.y - F.y);
          if (dd > 2.2) { continue; }
          // connector must stay on clear walkable ground
          var okC = true;
          for (var q3 = 0; q3 <= 4 && okC; q3++) { var tt = q3 / 4; if (!pedClearGround(E.x + (F.x - E.x) * tt, E.y + (F.y - E.y) * tt)) { okC = false; } }
          if (okC) { cands.push([dd, i, j2]); }
        }
      }
    }
  }
  cands.sort(function (a, b) { return a[0] - b[0]; });
  var links = 0;
  for (i = 0; i < cands.length; i++) {
    var ea2 = ends[cands[i][1]], eb2 = ends[cands[i][2]];
    var pa2 = pedPaths[ea2.p], pb2 = pedPaths[eb2.p];
    if ((ea2.e === 0 ? pa2.lk0 : pa2.lk1) >= 0 || (eb2.e === 0 ? pb2.lk0 : pb2.lk1) >= 0) { continue; }
    if (ea2.e === 0) { pa2.lk0 = eb2.p; pa2.lk0e = eb2.e; } else { pa2.lk1 = eb2.p; pa2.lk1e = eb2.e; }
    if (eb2.e === 0) { pb2.lk0 = ea2.p; pb2.lk0e = ea2.e; } else { pb2.lk1 = ea2.p; pb2.lk1e = ea2.e; }
    links++;
  }
  /* path weights: denser near the station, the hot-spring area (온양온천장, 포장마차골목) and shops */
  var totalW = 0;
  for (i = 0; i < pedPaths.length; i++) {
    var pw = pedPaths[i], m = pw.pts.length >> 1;
    var mx = pw.pts[2 * (m >> 1)], my = pw.pts[2 * (m >> 1) + 1];
    var dSt = Math.hypot(mx - 645, my + 400), dHo = Math.hypot(mx - 802, my + 366), dPo = Math.hypot(mx - 1024, my + 319);
    var shops = 0;
    for (k = 0; k < pois.length; k++) {
      var po = pois[k];
      if (Math.hypot(po.x - mx, po.y - my) > 22) { continue; }
      if (po.c === 's' || PED_SHOPK[po.k]) { shops++; }
    }
    var prox = 10.0 * Math.exp(-dSt / 260) + 6.0 * Math.exp(-dHo / 220) + 2.5 * Math.exp(-dPo / 180) + Math.min(4.0, shops * 0.7);
    var w = 1;
    if (pw.zone === 'plaza') { w = 8.0 + prox; }
    else if (pw.zone === 'square') { w = 3.4 + 0.5 * prox; }
    else if (pw.zone === 'park') { w = 1.2; }
    else {
      w = 0.22 + prox;
      var nbw = nearestSeg(mx, my, 1);
      if (nbw && (nbw.s.c === 'primary' || nbw.s.c === 'secondary' || nbw.s.c === 'tertiary')) { w *= 1.25; }
    }
    w *= clamp(pw.len / 26, 0.45, 2.2);
    pw.w = w; totalW += w;
  }
  /* deterministic placement: 60 people in the world; 30 of them are out at night (exact half by hashed order).
     Zone quotas keep the station plaza, the two landmark squares and the park paths populated; sidewalk people are
     drawn by weight, densest near the station, the hot springs and shops. */
  var TOTAL = 60, quotas = [['plaza', 12], ['square', 5], ['park', 6], ['sidewalk', 37]];
  for (var qi = 0; qi < quotas.length; qi++) {
    var zname = quotas[qi][0], pool = [], poolW = 0;
    for (j = 0; j < pedPaths.length; j++) { if (pedPaths[j].zone === zname) { pool.push(j); poolW += pedPaths[j].w; } }
    if (!pool.length) { continue; }
    for (var qn = 0; qn < quotas[qi][1] && pedestrians.length < TOTAL; qn++) {
      var pick = null;
      for (var attempt = 0; attempt < 16 && !pick; attempt++) {
        var target = pedRand() * poolW, acc = 0, pi = pool[0];
        for (j = 0; j < pool.length; j++) { acc += pedPaths[pool[j]].w; if (acc >= target) { pi = pool[j]; break; } }
        var pp2 = pedPaths[pi];
        var s0 = pedRand() * pp2.len, dir0 = pedRand() < 0.5 ? 1 : -1;
        var xy0 = pedPos(pp2, s0), okp = true;
        for (k = 0; k < pedestrians.length; k++) {
          var o = pedestrians[k];
          if (Math.hypot(o.x - xy0[0], o.y - xy0[1]) < 3.2) { okp = false; break; }
        }
        if (okp) { pick = [pi, s0, dir0, xy0[0], xy0[1]]; }
      }
      if (!pick) {
        var pi2 = pool[pedestrians.length % pool.length], ppi = pedPaths[pi2], s1 = pedRand() * ppi.len, xy1 = pedPos(ppi, s1);
        pick = [pi2, s1, 1, xy1[0], xy1[1]];
      }
      var ph2 = pedPaths[pick[0]];
      var v = 0.85 + pedRand() * 0.60;
      var h = 1.60 + pedRand() * 0.15;
      var jacket = PED_JACKET[Math.floor(pedRand() * PED_JACKET.length) % PED_JACKET.length];
      var pants = PED_PANTS[Math.floor(pedRand() * PED_PANTS.length) % PED_PANTS.length];
      var skin = PED_SKIN[Math.floor(pedRand() * PED_SKIN.length) % PED_SKIN.length];
      var hair = PED_HAIR[Math.floor(pedRand() * PED_HAIR.length) % PED_HAIR.length];
      var bagR = pedRand();
      pedestrians.push({
        i: pedestrians.length, path: pick[0], s: pick[1], dir: pick[2], x: pick[3], y: pick[4], s0: pick[1], dir0: pick[2], sx: pick[3], sy: pick[4], v: v, h: h, zone: ph2.zone,
        ph0: pedRand() * 6.2831853, ph: 0, walk: 0, stride: 1.12 + v * 0.36, hops: 0, tr: null,
        jacket: jacket, pants: pants, skin: skin, hair: hair, farHead: mixHex(skin, hair, 0.45),
        bag: bagR < 0.28 ? (bagR < 0.14 ? 1 : -1) : 0, bagCol: PED_BAG[Math.floor(pedRand() * PED_BAG.length) % PED_BAG.length],
        night: false, _f: -1
      });
    }
  }
  for (i = 0; i < pedestrians.length; i++) { pedestrians[i].ph = pedestrians[i].ph0; }
  // exact half active at night: rank by a deterministic hash
  var order = pedestrians.slice().sort(function (a, b) {
    var ha = hsh(a.i, 7, 601), hb = hsh(b.i, 7, 601);
    return ha - hb || a.i - b.i;
  });
  for (i = 0; i < order.length; i++) { order[i].night = i < Math.floor(order.length / 2); }
  var zc = { sidewalk: 0, plaza: 0, park: 0, square: 0 }, zpc = { sidewalk: 0, plaza: 0, park: 0, square: 0 }, plen = { sidewalk: 0, plaza: 0, park: 0, square: 0 };
  for (i = 0; i < pedPaths.length; i++) { zpc[pedPaths[i].zone]++; plen[pedPaths[i].zone] += pedPaths[i].len; }
  for (i = 0; i < pedestrians.length; i++) { zc[pedestrians[i].zone]++; }
  pedStats = {
    people: pedestrians.length, day: pedestrians.length, night: 0, paths: pedPaths.length, links: links,
    pathsByZone: zpc, peopleByZone: zc, lenByZone: plen,
    fullDistance: PED_FULL, drawDistance: PED_DD, drawn: 0
  };
  for (i = 0; i < pedestrians.length; i++) { if (pedestrians[i].night) { pedStats.night++; } }
  pedStats.day = pedStats.people - pedStats.night;
}
function updatePedestrians(dt) {
  for (var i = 0; i < pedestrians.length; i++) {
    var p = pedestrians[i];
    if (p.tr) {
      var t = p.tr; t.t += dt;
      var u = t.dur > 0 ? Math.min(1, t.t / t.dur) : 1;
      p.x = t.x0 + (t.x1 - t.x0) * u; p.y = t.y0 + (t.y1 - t.y0) * u;
      p.walk += p.v * dt; p.ph = p.ph0 + p.walk / p.stride * 6.2831853;
      if (u >= 1) { p.path = t.np; p.s = t.ns; p.dir = t.nd; p.tr = null; }
      continue;
    }
    var pth = pedPaths[p.path];
    var ns = p.s + p.dir * p.v * dt;
    if (pth.closed) {
      if (ns >= pth.len) { ns -= pth.len; } else if (ns < 0) { ns += pth.len; }
      p.s = ns;
    } else if (ns >= pth.len || ns <= 0) {
      var atEnd = ns >= pth.len ? 1 : 0;
      var lk = atEnd === 1 ? pth.lk1 : pth.lk0;
      p.hops++;
      if (lk >= 0 && hsh(p.i, p.hops, 411) > 0.28) {
        var lke = atEnd === 1 ? pth.lk1e : pth.lk0e, op = pedPaths[lk];
        var mx0 = atEnd === 1 ? pth.pts[pth.pts.length - 2] : pth.pts[0], my0 = atEnd === 1 ? pth.pts[pth.pts.length - 1] : pth.pts[1];
        var mx1 = lke === 0 ? op.pts[0] : op.pts[op.pts.length - 2], my1 = lke === 0 ? op.pts[1] : op.pts[op.pts.length - 1];
        var gap = Math.hypot(mx1 - mx0, my1 - my0);
        p.tr = { t: 0, dur: Math.max(0.05, gap / p.v), x0: mx0, y0: my0, x1: mx1, y1: my1, np: lk, ns: lke === 0 ? 0 : op.len, nd: lke === 0 ? 1 : -1 };
        p.x = mx0; p.y = my0;
        p.walk += p.v * dt; p.ph = p.ph0 + p.walk / p.stride * 6.2831853;
        continue;
      }
      if (atEnd === 1) { p.s = pth.len; p.dir = -1; } else { p.s = 0; p.dir = 1; }
      p.walk += p.v * dt; p.ph = p.ph0 + p.walk / p.stride * 6.2831853;
      continue;
    } else { p.s = ns; }
    var xy = pedPos(pth, p.s); p.x = xy[0]; p.y = xy[1];
    p.walk += p.v * dt; p.ph = p.ph0 + p.walk / p.stride * 6.2831853;
  }
}
function resetPedestrians() {
  // restore the canonical starting layout (used by screenshot/verification scripts; the game itself never rewinds people mid-run)
  for (var i = 0; i < pedestrians.length; i++) {
    var p = pedestrians[i];
    p.s = p.s0; p.dir = p.dir0; p.x = p.sx; p.y = p.sy; p.ph = p.ph0; p.walk = 0; p.hops = 0; p.tr = null; p._f = -1;
  }
}
function pedClassify(x, y) {
  // geometric ground classification used by the tests: what kind of walkable ground is (x,y) on?
  if (inBuilding(x, y)) { return 'building'; }
  if (inWater(x, y)) { return 'water'; }
  var i;
  for (i = 0; i < areas.length; i++) { var a = areas[i]; if (a.t === 'ped' && x >= a.minx && x <= a.maxx && y >= a.miny && y <= a.maxy && pointInPoly(x, y, a.pts)) { return 'plaza'; } }
  for (i = 0; i < landmarkPads.length; i++) { var pd = landmarkPads[i]; if (Math.abs(x - pd.x) <= pd.hw && Math.abs(y - pd.y) <= pd.hd) { return 'square'; } }
  for (i = 0; i < areas.length; i++) { var pk = areas[i]; if (pk.t === 'park' && x >= pk.minx && x <= pk.maxx && y >= pk.miny && y <= pk.maxy && pointInPoly(x, y, pk.pts)) { return 'park'; } }
  var ci = Math.floor(x / CELL), cj = Math.floor(y / CELL), isSw = false;
  for (var gx = ci - 1; gx <= ci + 1; gx++) {
    for (var gy = cj - 1; gy <= cj + 1; gy++) {
      var arr = getGrid(segGrid, gx, gy); if (!arr) { continue; }
      for (var k = 0; k < arr.length; k++) {
        var s = arr[k], dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy;
        var t = l2 > 1e-6 ? clamp(((x - s.x1) * dx + (y - s.y1) * dy) / l2, 0, 1) : 0;
        var d = Math.hypot(x - (s.x1 + dx * t), y - (s.y1 + dy * t));
        if (d <= s.w / 2 + 0.18) { return 'carriageway'; }
        if (s.sw > 0.4 && d <= s.w / 2 + s.sw + 0.05) { isSw = true; }
      }
    }
  }
  return isSw ? 'sidewalk' : 'other';
}
/* ================= game logic ================= */
var LANDMARKS = [
  ['station', '온양온천역'], ['pocha', '포장마차골목'], ['eouijeong', '어의정'], ['museum', '온양민속박물관'],
  ['cityhall', '아산시청'], ['oncheonjang', '온양온천장'], ['hyeondae', '현대병원'], ['jeil', '온양제일호텔'],
  ['market', '온양온천시장'], ['d2', '온양2동 행정복지센터'],
  ['cgv', 'CGV'], ['chungmu', '아산충무병원'], ['gokgyo', '곡교천·은행나무길'], ['geumgok', '금곡초등학교']
];
function notice(msg, dur) {
  dur = dur || 2.2;
  if (S.noticeT > 0 && S.notice) {
    if (!S.noticeQ) { S.noticeQ = []; }
    S.noticeQ.push([msg, dur]);
    if (S.noticeQ.length > 4) { S.noticeQ.shift(); }
    return;
  }
  S.notice = msg; S.noticeT = dur;
}

function placeCarAtStart() {
  var st = M.start;
  S.car.x = st.x; S.car.y = st.y; S.car.a = st.a; S.car.v = 0; S.car.steer = 0; S.car.slip = 0; S.car.prevYaw = 0; S.car.accel = 0; S.car.yawRate = 0;
  S.car.vl = 0; S.car.gear = 1; S.car.shiftT = 0; S.car.rpmN = 0.22; S.car.latAcc = 0; S.car.gripUse = 0;
  S.car.carY = TER(st.x, st.y); S.car.onBridge = false; S.car.slopePitch = Math.atan(TER_slope(st.x, st.y, st.a, 2.4)); S.car.slopeSin = Math.sin(S.car.slopePitch);
  S.camYaw = st.a;
  S.lastRoad = { x: st.x, y: st.y, a: st.a };
  S.shake = 0; S.shakeDrive = 0; S.shakeLevel = 0; S._prevSlopePitch = undefined; S._prevOffroad = undefined; S._prevOnBridge = undefined;
  cancelSignals(); if (S.cruise) { S.cruise.on = false; }
}
function OD_startGame(mode) {
  S.mode = mode; S.state = 'drive'; S.t = 0; S.shake = 0; S.shakeDrive = 0; S.shakeLevel = 0; S.noticeT = 0; S.notice = ''; S.noticeQ = []; S.collCd = 0; S.newBest = false;
  S.keys = {};
  for (var kk in kbdHold) { if (kbdHold[kk]) { S.keys[kk] = true; } }   // keys held while clicking start carry over
  placeCarAtStart();
  S.car.onRoad = true; S.car.road = M.start.road || '';
  S.notice = ''; S.score = 0;
  if (mode === 'mission') {
    // 5 real places in random order (station can appear; start nearby)
    var pool = LANDMARKS.filter(function (lm) { return M.landmarks[lm[0]]; });
    for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    var picks = pool.slice(0, 5).map(function (lm) {
      var L = M.landmarks[lm[0]];
      var rx = L.length > 3 ? L[3] : L[0], ry = L.length > 3 ? L[4] : L[1];
      return { key: lm[0], name: lm[1], x: rx, y: ry, lx: L[0], ly: L[1], dist: 0 };
    });
    S.mission = { targets: picks, idx: 0, timeLeft: 0, legLimit: 1, score: 0, collisions: 0, order: picks.map(function (p) { return p.key; }) };
    S.score = 0;
    setupLeg();
  } else { S.mission = null; }
  syncUI();
}
function setupLeg() {
  var ms = S.mission, tgt = ms.targets[ms.idx];
  var d = Math.hypot(tgt.x - S.car.x, tgt.y - S.car.y);
  tgt.dist = d;
  ms.legLimit = Math.max(20, Math.round(d / 7.0 + 15));
  ms.timeLeft = ms.legLimit;
  notice('목적지: ' + tgt.name + ' (약 ' + Math.round(d) + 'm)', 2.6);
}
function endMission() {
  S.state = 'result'; S.resultTime = S.t;
  // the last arrival notice belongs to driving: clear it and its queue so it does not stay under the result screen
  S.notice = ''; S.noticeT = 0; S.noticeQ = [];
  var prevBest = S.best;
  if (S.score > S.best) { S.best = S.score; lsSet('onyang_best', S.score); }
  S.newBest = (S.score > prevBest && S.score > 0);
  syncUI();
}
function updateMission(dt) {
  var ms = S.mission; if (!ms) { return; }
  var tgt = ms.targets[ms.idx];
  if (!tgt) { return; }
  tgt.dist = Math.hypot(tgt.x - S.car.x, tgt.y - S.car.y);
  ms.timeLeft -= dt;
  if (tgt.dist < 22) {
    var pts = 100 + Math.max(0, Math.round(ms.timeLeft)) * 3;
    ms.score += pts; S.score = ms.score;
    notice('도착! ' + tgt.name + ' +' + pts + '점', 2.4);
    ms.idx++;
    if (ms.idx >= ms.targets.length) { endMission(); } else { setupLeg(); }
  } else if (ms.timeLeft <= 0) {
    notice('시간 초과! 다음 장소로', 2.4);
    ms.idx++;
    if (ms.idx >= ms.targets.length) { endMission(); } else { setupLeg(); }
  }
}

function resetCar(msg) {
  var lr = S.lastRoad;
  S.car.x = lr.x; S.car.y = lr.y; S.car.a = lr.a; S.car.v = 0; S.car.steer = 0; S.car.slip = 0; S.car.prevYaw = 0; S.car.accel = 0; S.car.yawRate = 0;
  S.car.vl = 0; S.car.gear = 1; S.car.shiftT = 0; S.car.latAcc = 0;
  S.car.carY = TER(lr.x, lr.y); S.car.onBridge = false; S.car.slopePitch = Math.atan(TER_slope(lr.x, lr.y, lr.a, 2.4)); S.car.slopeSin = Math.sin(S.car.slopePitch);
  S.camYaw = lr.a;
  S.shake = 0; S.shakeDrive = 0; S.shakeLevel = 0; S._prevSlopePitch = undefined; S._prevOffroad = undefined; S._prevOnBridge = undefined;
  if (S.cruise) { S.cruise.on = false; }
  notice(msg || '도로로 복귀했습니다', 2.0);
}

function OD_step(dt) {
  S.t += dt;
  if (S.noticeT > 0) {
    S.noticeT -= dt;
    if (S.noticeT <= 0 && S.noticeQ && S.noticeQ.length) { var nq = S.noticeQ.shift(); S.notice = nq[0]; S.noticeT = nq[1]; }
  }
  if (S.shake > 0) { S.shake = Math.max(0, S.shake - dt * 1.8); }
  if (S.hornT > 0) { S.hornT = Math.max(0, S.hornT - dt); }
  updateTraffic(dt);
  updatePedestrians(dt);
  updateTrain(dt);
  if (S.state !== 'drive') { return; }
  var c = S.car, k = S.keys;
  var thr = (k.ArrowUp || k.KeyW) ? 1 : 0;
  var brk = (k.ArrowDown || k.KeyS) ? 1 : 0;
  var st = ((k.ArrowRight || k.KeyD) ? 1 : 0) - ((k.ArrowLeft || k.KeyA) ? 1 : 0);
  var hand = k.Space ? 1 : 0;
  if (S.collCd > 0) { S.collCd -= dt; }

  // ---- surface state ----
  var nb = nearestSeg(c.x, c.y, 1);
  var onRoad = !!(nb && nb.onRoad);
  var areaType = null;
  if (!onRoad) { areaType = inDrivableArea(c.x, c.y); }
  var drivableSurface = onRoad || !!areaType;
  var offroad = !drivableSurface;
  c.onRoad = drivableSurface;
  // round 16 fix: name / speed limit / one-way come from the road whose surface the car is on (nb.road is the
  // nearest segment that satisfies the onRoad test, so it is the nearest segment itself in the normal case)
  var onS = onRoad ? nb.road : null;
  c.road = (onS && onS.n) ? onS.n : '';
  c.limit = onS ? roadLimit(onS) : 0;
  // round 6: wrong-way warning when driving against a one-way street for 3+ s
  var wwv = 0;
  if (onS && onS.o && Math.abs(c.v) > 1.5) {
    var wdx = onS.x2 - onS.x1, wdy = onS.y2 - onS.y1, wdl = Math.hypot(wdx, wdy) || 1;
    var wdot = (Math.sin(c.a) * wdx + Math.cos(c.a) * wdy) / wdl * onS.o;
    if (wdot < -0.25) { wwv = 1; }
  }
  if (wwv) { S.wrongT = (S.wrongT || 0) + dt; } else { S.wrongT = Math.max(0, (S.wrongT || 0) - dt * 2.5); }
  if (S.wrongCd > 0) { S.wrongCd -= dt; }
  if (S.wrongT >= 3 && !(S.wrongCd > 0)) { notice('일방통행 역주행입니다 · 돌아가세요', 2.2); S.wrongCd = 6; S.wrongT = 0; }

  // round 11: brake / handbrake cancel cruise control
  if ((brk || hand) && S.cruise && S.cruise.on) { cancelCruise('크루즈 해제'); }
  // round 11: out of fuel — the engine cuts out (coast only)
  var fuelEmpty = S.fuel <= 0.001;
  if (fuelEmpty) {
    if (S.fuelEmptyCd <= 0) { notice('연료가 떨어졌습니다 · 주유소에서 정차 후 주유', 2.4); S.fuelEmptyCd = 10; }
    thr = 0;
  }
  if (S.fuelEmptyCd > 0) { S.fuelEmptyCd -= dt; }
  if (S.fuelWarnCd > 0) { S.fuelWarnCd -= dt; }
  // signal relay pulse (~1.3 Hz: 0.40 s on / 0.36 s off) for the amber lamps + cockpit arrows + relay click
  if (S.sigL || S.sigR || S.haz) { S.blinkT += dt; S.blinkOn = (S.blinkT % 0.76) < 0.40; }
  else { S.blinkOn = false; S.blinkT = 0; }

  // ---- physics (round 11: weighty ETS2-style driving — 6-speed auto + flywheel, lateral velocity + friction ellipse) ----
  var v = c.v, v0 = v;
  var maxV = offroad ? 8.3 : 34;
  var wetGrip = S.rain ? 0.72 : 1.0;                   // rain: tire grip drops to 0.72x (longer braking, gentler slides)
  // 6-speed automatic gearbox: shift points with hysteresis + torque dip after each shift
  var gU = GEAR_UP, gD = GEAR_DN;
  if (c.shiftT > 0) { c.shiftT = Math.max(0, c.shiftT - dt); }
  if (v < -0.3) { if (c.gear > 0) { c.gear = -1; c.shiftT = 0.25; } }
  else if (c.gear < 0 && v > -0.12) { c.gear = 1; c.shiftT = 0.25; }
  if (c.gear > 0) {
    while (c.gear < 6 && v > gU[c.gear] && (thr || v > gU[c.gear] + 1.5)) { c.gear++; c.shiftT = 0.34; S.shiftCount = (S.shiftCount || 0) + 1; S.lastShift = c.gear; }
    while (c.gear > 1 && v < gD[c.gear]) { c.gear--; c.shiftT = 0.24; S.shiftDownCount = (S.shiftDownCount || 0) + 1; }
  }
  var gearN = c.gear > 0 ? c.gear : 1;
  var gLo = GEAR_LO[gearN], gHi = GEAR_HI[gearN];
  var inGear = clamp((Math.abs(v) - gLo) / (gHi - gLo), 0, 1);
  var rpmTarget = c.gear < 0 ? 0.38 : (0.16 + inGear * 0.70 + (thr ? 0.09 : 0));
  c.rpmN += (clamp(rpmTarget, 0, 1) - c.rpmN) * (1 - Math.exp(-dt * 7.5));   // flywheel inertia (~0.13 s lag)
  var dipK = c.shiftT > 0 ? (1 - 0.62 * Math.sin(Math.PI * clamp(c.shiftT / 0.34, 0, 1))) : 1;
  var gearPull = gearN === 1 ? 1.0 : (gearN === 2 ? 0.95 : (gearN === 3 ? 0.88 : (gearN === 4 ? 0.80 : (gearN === 5 ? 0.73 : 0.66))));
  var crz = !!(S.cruise && S.cruise.on && !thr && !brk && !hand);
  var crzErr = 0;
  if (thr) {
    if (v < 0) { v += 12 * dt; }
    else { v += (offroad ? 2.4 : 5.4 * (1 - 0.55 * Math.abs(v) / maxV)) * gearPull * dipK * dt; }
  }
  if (brk) {
    if (v > 0.4) { v -= 11.5 * wetGrip * dt; }
    else { v -= (offroad ? 2.2 : 4.2) * dt; }
  }
  if (!thr && !brk && !hand) {
    if (crz) {
      // cruise control: proportional throttle / gentle auto-brake to hold the target speed
      var tv = S.cruise.target / 3.6, errv = tv - v; crzErr = errv;
      if (errv > 0) { v += (offroad ? 2.4 : 5.4 * (1 - 0.55 * Math.abs(v) / maxV)) * clamp(errv * 1.1, 0, 1) * dipK * dt; }
      else { v += 11.5 * wetGrip * 0.5 * clamp(errv * 0.55, -1, 0) * dt; }
      if (v * 3.6 < S.cruise.target * 0.5) { cancelCruise('크루즈 해제'); }
    } else {
      // lifting off: drag + engine braking (compression braking is stronger in the lower gears / higher rpm)
      var eb = offroad ? 3.6 : (0.92 + 0.62 * inGear * (gearN <= 3 ? 1.15 : 0.9));
      var dec = eb * dt + Math.abs(v) * 0.022 * dt;
      if (Math.abs(v) <= dec) { v = 0; } else { v -= Math.sign(v) * dec; }
    }
  }
  if (hand) {
    var hdec = 9 * wetGrip * dt;
    if (Math.abs(v) <= hdec) { v = 0; } else { v -= Math.sign(v) * hdec; }
  }
  if (Math.abs(v) > maxV) { if (offroad) { v = Math.sign(v) * maxV; } else { v -= Math.sign(v) * (Math.abs(v) - maxV) * 2.2 * dt; } }
  if (v < -9) { v = -9; }
  // round 10: real uphill / downhill — forward grade along the heading (terrain + any overpass ramp), pitch for the body, and a
  // gravity pull scaled to 0.55 so uphill slows and downhill lets the car coast (still arcade-friendly)
  var fsx = Math.sin(c.a), fsy = Math.cos(c.a);
  var hAhead = TER(c.x + fsx * 2.2, c.y + fsy * 2.2), hBehind = TER(c.x - fsx * 2.2, c.y - fsy * 2.2);
  var ovAhead = ovElevAtPoint(c.x + fsx * 2.2, c.y + fsy * 2.2, c.a, !!c.onBridge).y, ovBehind = ovElevAtPoint(c.x - fsx * 2.2, c.y - fsy * 2.2, c.a, !!c.onBridge).y;
  var slopeRaw = ((hAhead + ovAhead) - (hBehind + ovBehind)) / 4.4;
  var slopePitch = Math.atan(slopeRaw);
  var slopeSin = Math.sin(slopePitch);
  c.slopeSin = slopeSin; c.slopePitch = slopePitch;
  var gradeAcc = -9.81 * slopeSin * 0.55;
  if (thr || brk || hand || crz || Math.abs(v) > 0.05) {
    v += gradeAcc * dt;
    // a car at rest on a slope holds unless the engine or brake is pressed (no creep)
    if (v0 === 0 && !thr && !brk && !hand && !crz && Math.abs(v) < 0.30) { v = 0; }
  }
  // round 13 steering: bicycle model — yaw rate = v * tan(steer) / wheelbase (2.78 m = 1.42 + 1.36 m axles).
  // Speed-sensitive lock is now sized to the available grip (corner at ~STEER_GRIP_A m/s^2), so the old 0.56/(1+0.125v+0.024v^2)
  // curve that made 20-50 km/h feel dull (only 8.7 deg / 4.4 deg of road wheel) is replaced by a livelier, grip-shaped lock:
  //   standstill 32.1 deg -> 16.4 deg @ 30 km/h -> 6.1 deg @ 50 km/h -> 3.1 deg @ 70 km/h -> 1.5 deg @ 100 km/h
  var av = Math.abs(v);
  var gripLock = Math.atan((2.78 * STEER_GRIP_A) / (av * av + 0.45));
  var steerMax = Math.min(STEER_LOCK_MAX, gripLock);
  c.steerMax = steerMax;
  var targetSteer = st * steerMax;
  // Round 13 rack: a real gear-ratio steering. The rack rate is limited at the STEERING WHEEL in deg/s (540 turn / 640 return /
  // 300 caster) and converted to road-wheel rad/s through the 15:1 ratio -> 0.63 / 0.74 / 0.35 rad/s at the front wheels.
  // An ease-out taper over the last ~0.05 rad (11 deg at the wheel) lets the wheel settle into the lock without a hard stop.
  // Caster self-centering (hands off above 4 m/s) still aligns the front wheels with the front axle's travel direction.
  var prevSteer = c.steer;
  var towards = (st !== 0) && (c.steer * st >= -1e-6);
  var STUNE = S.steerTune || null;
  var wheelRateDeg = towards ? (STUNE && STUNE.turnDeg !== undefined ? STUNE.turnDeg : STEER_WHEEL_RATE_TURN)
    : (STUNE && STUNE.retDeg !== undefined ? STUNE.retDeg : STEER_WHEEL_RATE_RETURN);
  var steerRate = (wheelRateDeg * DEG) / STEER_RATIO;   // rad/s at the road wheel
  if (st === 0 && av > 4.0 && !hand) {
    // round 11: caster trail toward the front axle's actual travel direction (body slip + yaw arm) instead of the old scripted slip
    var fslip = Math.atan2((c.vl || 0) + (c.yawRate || 0) * 1.42, Math.max(av, 0.6));
    var casterTarget = (STUNE && STUNE.casterK !== undefined ? STUNE.casterK : 0.8) * clamp(fslip, -0.30, 0.30);
    targetSteer = casterTarget;
    steerRate = ((STUNE && STUNE.casterDeg !== undefined ? STUNE.casterDeg : STEER_WHEEL_RATE_CASTER) * DEG) / STEER_RATIO;
  }
  var dSteer = targetSteer - c.steer;
  var maxStep = steerRate * dt;
  var adS = Math.abs(dSteer);
  if (adS < 0.05) { maxStep *= Math.max(0.25, adS / 0.05); }   // smooth ease-out into the target (no snap stop)
  if (adS <= maxStep) { c.steer = targetSteer; } else { c.steer += (dSteer > 0 ? maxStep : -maxStep); }
  if (st === 0 && Math.abs(targetSteer) < 2e-4 && Math.abs(c.steer) < 4e-4) { c.steer = 0; }
  // one physical state -> exact gear-ratio linkage: steering wheel deg = road wheel deg × STEER_RATIO
  c.wheelAngle = c.steer;
  c.wheelAngleDeg = c.steer * RAD2DEG;
  c.steerRatio = STEER_RATIO;
  c.steerWheelDeg = c.steer * STEER_RATIO * RAD2DEG;
  c.steerWheelVel = dt > 0 ? ((c.steer - prevSteer) * STEER_RATIO * RAD2DEG) / dt : 0;   // deg/s at the steering wheel
  c.steerWheelMaxDeg = steerMax * STEER_RATIO * RAD2DEG;
  var scrub = 1 - 0.24 * Math.min(1, av / 34);        // subtle high-speed understeer curve
  var yawRate = (v / 2.78) * Math.tan(c.steer) * scrub;
  if (hand) { yawRate *= 1.55; }
  c.yawRate = yawRate;
  c.a += yawRate * dt;
  if (c.a > Math.PI) { c.a -= 2 * Math.PI; } else if (c.a < -Math.PI) { c.a += 2 * Math.PI; }
  // chase-camera heading follows the body on a damped spring (shortest angle): the car visibly swings into the corner,
  // then the camera glides around behind it (rate rises a little with speed so the road ahead stays in view)
  var dyaw = c.a - S.camYaw; if (dyaw > Math.PI) { dyaw -= 2 * Math.PI; } else if (dyaw < -Math.PI) { dyaw += 2 * Math.PI; }
  var camRate = 4.3 + Math.min(2.4, av * 0.09);
  S.camYaw += dyaw * (1 - Math.exp(-dt * camRate));
  if (S.camYaw > Math.PI) { S.camYaw -= 2 * Math.PI; } else if (S.camYaw < -Math.PI) { S.camYaw += 2 * Math.PI; }
  // round 11: lateral velocity (body frame, +right) with a progressive Pacejka-like tire curve (linear cornering stiffness
  // that saturates at the grip limit) and a friction-ellipse blend under combined braking + steering.
  //   d(vl)/dt = a_lat - yawRate * v          (road pulls the body sideways as it yaws)
  //   a_lat    = -vl * C, saturated at ±a_lat_max   (dry 0.82 g, wet ×0.72)
  var longUse = brk ? 0.92 : (hand ? 0.55 : (crz && crzErr < -0.2 ? 0.5 : (thr ? 0.22 : 0)));
  var aLatMax = 9.81 * 0.82 * wetGrip * (hand ? 0.40 : 1.0) * Math.sqrt(Math.max(0.18, 1 - longUse * longUse));
  var Cgrip = (S.rain ? 5.8 : 8.6) * (offroad ? 0.55 : 1.0);          // cornering stiffness (1/s)
  var aLat = -(c.vl || 0) * Cgrip;
  if (aLat > aLatMax) { aLat = aLatMax; } else if (aLat < -aLatMax) { aLat = -aLatMax; }
  c.vl = (c.vl || 0) + (aLat - yawRate * v) * dt;
  if (av < 2.0) { c.vl *= Math.max(0, 1 - dt * (4.0 + (2.0 - av) * 4.0)); }
  c.vl = clamp(c.vl, -4.5, 4.5);
  c.gripUse = Math.abs(aLat) / Math.max(0.01, aLatMax);   // 1 = at the grip limit (slide feel)
  c.latAcc = yawRate * v;
  c.slip = av > 0.6 ? Math.atan2(c.vl, Math.max(av, 0.6)) : 0;       // body slip angle (diagnostics + caster)
  c.prevYaw = yawRate;
  // world velocity = forward*v + right*vl  (forward = (sin a, cos a), right = (cos a, -sin a))
  var cwa = Math.cos(c.a), swa = Math.sin(c.a);
  var wxv = swa * v + cwa * c.vl, wyv = cwa * v - swa * c.vl;
  var nx = c.x + wxv * dt, ny = c.y + wyv * dt;
  c.accel += ((v - v0) / dt - c.accel) * Math.min(1, dt * 8);

  // ---- round 11: turn-signal auto-cancel after the turn straightens out ----
  if (S.sigL || S.sigR) {
    var sd = S.sigL ? -1 : 1;
    if (!S.sigArmed && c.steer * sd > 0.05 && av > 1.2) { S.sigArmed = true; S.sigYaw = 0; }
    if (S.sigArmed) {
      S.sigYaw += yawRate * dt;
      if (av > 0.5 && Math.abs(c.steer) < 0.035 && Math.abs(yawRate) < 0.07) {
        if (S.sigYaw * sd > 0.22) {
          if (S.sigL) { S.sigL = false; } else { S.sigR = false; }
          S.blinkT = 0; S.blinkOn = false; notice('깜빡이 자동 해제', 1.3);
        }
        S.sigArmed = false; S.sigYaw = 0;
      }
    }
  }

  // ---- round 11: odometer / trip / fuel ----
  var stepDist = av * dt;                       // metres this step
  S.odo += stepDist / 1000; S.trip += stepDist / 1000;
  S._odoSaveT = (S._odoSaveT || 0) + dt;
  if (S._odoSaveT > 4) { S._odoSaveT = 0; lsSet('onyang3d_odo', S.odo.toFixed(3)); lsSet('onyang3d_trip', S.trip.toFixed(3)); lsSet('onyang3d_fuel', S.fuel.toFixed(3)); }
  var kmhNow = av * 3.6;
  var engineLoad = (thr ? (0.55 + 0.45 * clamp(kmhNow / 100, 0, 1)) : 0.06) + Math.max(0, slopeSin) * 1.5 + Math.max(0, c.accel) * 0.06;
  var lPer100 = 5.6 + 9.5 * engineLoad + 0.016 * kmhNow;               // ~6 L/100km cruising, ~13-16 L/100km uphill at full throttle
  var flowLph = (fuelEmpty ? 0 : 0.65) + lPer100 * kmhNow / 100;       // litres per hour (idle 0.65 L/h)
  var prevFuel = S.fuel;
  S.fuel = Math.max(0, S.fuel - flowLph * dt / 3600);
  if (prevFuel > 0 && S.fuel <= 0) { notice('연료가 떨어졌습니다 · 주유소에서 정차 후 주유', 2.4); S.fuelEmptyCd = 0; }
  if (S.fuel / FUEL_TANK < 0.15 && S.fuel > 0 && S.fuelWarnCd <= 0) { notice('연료 부족 (' + Math.round(S.fuel / FUEL_TANK * 100) + '%) · 주유소에서 정차 후 R', 2.4); S.fuelWarnCd = 40; }

  // ---- boundaries / water ----
  var bx = M.bbox, ox = M.origin;
  var kx = 111320 * Math.cos(ox[0] * Math.PI / 180), ky = 110540;
  var XMIN = (bx[1] - ox[1]) * kx - 40, XMAX = (bx[3] - ox[1]) * kx + 40, YMIN = (bx[0] - ox[0]) * ky - 40, YMAX = (bx[2] - ox[0]) * ky + 40;
  if (inWater(nx, ny)) { resetCar('물에 빠졌습니다! 도로로 복귀합니다'); return; }
  if (nx < XMIN || nx > XMAX || ny < YMIN || ny > YMAX) { resetCar('맵 밖입니다. 도로로 복귀합니다'); return; }

  // ---- building collision (circle r=1.15 vs AABB) ----
  var R = 1.15, hit = false;
  var cand = bldAt(nx, ny, R + 0.3);
  for (var i = 0; i < cand.length; i++) {
    var b = cand[i];
    if (b.f && !S.fillOn) { continue; }
    // quick AABB reject then polygon test for precision
    var qx = clamp(nx, b.minx, b.maxx), qy = clamp(ny, b.miny, b.maxy);
    var dx = nx - qx, dy = ny - qy, d2 = dx * dx + dy * dy;
    if (d2 >= R * R) { continue; }
    if (!pointInPoly(nx, ny, b.pts) && !pointInPoly(qx, qy, b.pts) && !pointInPoly((nx + qx) / 2, (ny + qy) / 2, b.pts)) {
      // closest AABB point might be outside the footprint polygon itself; skip unless really close
      // use polygon edge distance approximation by sampling 8 points on circle
      var inside = false;
      for (var a8 = 0; a8 < 8; a8++) {
        if (pointInPoly(nx + Math.cos(a8 * 0.785) * R, ny + Math.sin(a8 * 0.785) * R, b.pts)) { inside = true; break; }
      }
      if (!inside) { continue; }
    }
    // push out
    if (d2 > 1e-6) {
      var dist2 = Math.sqrt(d2);
      var push = (R - dist2) + 0.02;
      nx += dx / dist2 * push; ny += dy / dist2 * push;
    } else {
      // centre inside box: push to nearest edge
      var l1 = nx - b.minx, r1 = b.maxx - nx, b1 = ny - b.miny, t1 = b.maxy - ny;
      var mn = Math.min(l1, r1, b1, t1);
      if (mn === l1) { nx = b.minx - R; } else if (mn === r1) { nx = b.maxx + R; } else if (mn === b1) { ny = b.miny - R; } else { ny = b.maxy + R; }
    }
    hit = true;
  }
  if (hit) {
    var impact = Math.abs(v);
    if (S.collCd <= 0) {
      v *= -0.12; if (Math.abs(v) < 0.3) { v = 0; }
      if (impact > 2.5) {
        S.shake = Math.min(1, 0.35 + impact / 25);
        notice('쿵! 건물과 충돌', 1.2);
        if (S.mode === 'mission' && S.mission) { S.mission.score = Math.max(0, S.mission.score - 15); S.mission.collisions++; S.score = S.mission.score; }
      }
      S.collCd = 0.5;
    } else { v *= 0.5; }
  }

  // ---- soft collision with moving traffic: push the player's circle out of the traffic car's oriented box ----
  // (the moving cars slow and stop behind the player, so this only resolves contact: side swipes, reversing into one,
  //  or a car turning into the player). It never leaves the two cars overlapping beyond the contact frame.
  var carHit = 0;
  for (var ti = 0; ti < traffic.length; ti++) {
    var tc = traffic[ti];
    var tdx = nx - tc.x, tdy = ny - tc.y;
    if (tdx > 4.6 || tdx < -4.6 || tdy > 4.6 || tdy < -4.6) { continue; }
    var tsn = Math.sin(tc.a), tcs = Math.cos(tc.a);
    var lv = tdx * tsn + tdy * tcs;      // along the traffic car's forward axis
    var lu = tdx * tcs - tdy * tsn;      // to its right
    var hlT = CAR_HL, hwT = CAR_HW;
    var cu = clamp(lu, -hwT, hwT), cv = clamp(lv, -hlT, hlT);
    var du = lu - cu, dv = lv - cv, ddT = Math.hypot(du, dv);
    if (ddT >= R) { continue; }
    var pu, pv;
    if (ddT > 1e-4) { var pushC = (R - ddT) + 0.02; pu = du / ddT * pushC; pv = dv / ddT * pushC; }
    else {
      // centre inside the traffic car's box: leave through the nearest side
      var dlT = lu + hwT, drT = hwT - lu, dbT = lv + hlT, dfT = hlT - lv;
      var mnT = Math.min(dlT, drT, dbT, dfT);
      if (mnT === dlT) { pu = -(dlT + R); pv = 0; }
      else if (mnT === drT) { pu = drT + R; pv = 0; }
      else if (mnT === dbT) { pu = 0; pv = -(dbT + R); }
      else { pu = 0; pv = dfT + R; }
    }
    nx += pu * tcs + pv * tsn; ny += -pu * tsn + pv * tcs;
    if (Math.abs(v) > carHit) { carHit = Math.abs(v); }
  }
  if (carHit > 0) {
    if (S.collCd <= 0) {
      v *= 0.30; if (Math.abs(v) < 0.3) { v = 0; }
      if (carHit > 1.2) { S.shake = Math.max(S.shake, Math.min(0.6, 0.25 + carHit / 30)); notice('쿵! 차와 충돌', 1.2); }
      S.collCd = 0.45;
    } else { v *= 0.7; }
  }

  c.x = nx; c.y = ny; c.v = v;
  // round 9/10: elevated road overpasses + real terrain — the car rides the ground height TER(x,y) and the overpass ramps on top of it
  var elv = ovElevAtPoint(nx, ny, c.a, !!c.onBridge);
  c.terrainY = TER(nx, ny);
  c.carY = c.terrainY + elv.y; c.onBridge = elv.y > 0.08; c.bridgeH = elv.h;
  if (offroad) { S.shake = Math.max(S.shake, Math.min(0.35, Math.abs(v) / 30)); }
  if (!offroad && nb) {
    var lr = S.lastRoad;
    if (Math.hypot(c.x - lr.x, c.y - lr.y) > 9) {
      // record a point slightly behind the car along the road, keeping current heading
      S.lastRoad = { x: c.x, y: c.y, a: c.a };
    }
  }
  // ---- round 11: cabin bump cues — crosswalks, surface / ramp joins, rough off-road (consumed by A3.cabinDyn in the renderer) ----
  if (S._bumpCd > 0) { S._bumpCd -= dt; }
  var sKey = (offroad ? 'g' : 'r') + (c.onBridge ? 'b' : '') + Math.round((c.terrainY || 0) * 0.6);
  if (S._surfKey && sKey !== S._surfKey && Math.abs(v) > 1.5) { S.cabinKick = Math.min(0.4, (S.cabinKick || 0) + 0.07 + Math.min(0.12, Math.abs(v) * 0.008)); }
  S._surfKey = sKey;
  if (Math.abs(v) > 2 && S._bumpCd <= 0 && M.crossings && M.crossings.length) {
    var cg = M.crossings;
    for (var ci3 = 0; ci3 < cg.length; ci3++) {
      var ddx = cg[ci3][0] - c.x, ddy = cg[ci3][1] - c.y;
      if (ddx * ddx + ddy * ddy < 5.3) { S.cabinKick = Math.min(0.4, (S.cabinKick || 0) + 0.05 + Math.min(0.07, Math.abs(v) * 0.005)); S._bumpCd = 0.3; break; }
    }
  }
  if (offroad && Math.abs(v) > 2.5 && S._bumpCd <= 0) { S.cabinKick = Math.min(0.4, (S.cabinKick || 0) + 0.03 + Math.min(0.05, Math.abs(v) * 0.004)); S._bumpCd = 0.18; }
  // ---- round 13: cinematic camera shake (continuous road/speed/off-road micro-vibration + decaying transition kicks) ----
  // 0 while stationary or creeping; high-speed (45+ km/h) adds a faint rumble, off-road a rougher coarse shake,
  // ramp/slope joins, bridge deck joins and curb/off-road transitions throw a decaying impulse (consumed by setupCameraForView).
  var kmhS = av * 3.6;
  var spdK = clamp((kmhS - 45) / 75, 0, 1);
  var sBass = Math.sin(c.x * 1.9 + c.y * 2.7) * 0.5 + Math.sin(c.x * 4.3 - c.y * 3.7 + 1.3) * 0.35 + Math.sin(c.x * 9.1 + c.y * 7.9 + 0.4) * 0.15;
  var driveAmp = spdK * spdK * (0.72 + 0.28 * sBass) * 0.24;
  driveAmp += Math.min(0.08, Math.abs(c.latAcc || 0) * 0.006) * spdK;
  if (offroad) { driveAmp = Math.max(driveAmp, clamp(kmhS / 10, 0, 1) * (0.18 + 0.50 * clamp(kmhS / 45, 0, 1)) * (0.60 + 0.40 * sBass)); }
  if (Math.abs(v) < 0.3) { driveAmp = 0; }
  S.shakeDrive = driveAmp;
  var spNow = c.slopePitch || 0;
  if (S._prevSlopePitch !== undefined && Math.abs(v) > 3) {
    var dsp = Math.abs(spNow - S._prevSlopePitch) / Math.max(dt, 1e-3);
    if (dsp > 0.55) { S.shake = Math.max(S.shake, Math.min(0.5, 0.12 + dsp * 0.12)); }
  }
  S._prevSlopePitch = spNow;
  if (S._prevOffroad !== undefined && S._prevOffroad !== offroad && Math.abs(v) > 2.5) { S.shake = Math.max(S.shake, Math.min(0.45, 0.14 + Math.abs(v) * 0.012)); }
  S._prevOffroad = offroad;
  if (S._prevOnBridge !== undefined && S._prevOnBridge !== !!c.onBridge && Math.abs(v) > 2.5) { S.shake = Math.max(S.shake, 0.16 + Math.min(0.18, Math.abs(v) * 0.006)); }
  S._prevOnBridge = !!c.onBridge;
  S.shakeLevel = Math.min(1.5, (S.shake || 0) + (S.shakeDrive || 0));
  if (S.mode === 'mission') { updateMission(dt); }
}

/* ---- engine sound (round 10, NEONBAY / barcelona-inspired synthesis): dual detuned sawtooth + ignition AM pulse +
   soft wave shaper + low-pass that opens with rpm/throttle + an exhaust rumble noise band; still pure Web Audio (0 files) ---- */
var AC = null, audio = null;
function initAudio() {
  if (audio) { return; }
  try {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) { return; }
    AC = new Ctx();
    if (AC.resume) { try { AC.resume(); } catch (e0) { } }
    var osc1 = AC.createOscillator(); osc1.type = 'sawtooth'; osc1.frequency.value = 52;
    var osc2 = AC.createOscillator(); osc2.type = 'sawtooth'; osc2.frequency.value = 52 * 1.011;   // slightly detuned twin
    var g1 = AC.createGain(); g1.gain.value = 0.55;
    var am = AC.createGain(); am.gain.value = 0.75;                 // AM depth 0.25 around 0.75
    var lfo = AC.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 26;   // ignition pulse
    var lfoG = AC.createGain(); lfoG.gain.value = 0.25;
    lfo.connect(lfoG); lfoG.connect(am.gain);
    var shaper = AC.createWaveShaper();
    var curve = new Float32Array(256);
    for (var ci = 0; ci < 256; ci++) { var cx = ci / 128 - 1; curve[ci] = Math.tanh(cx * 1.8) / Math.tanh(1.8); }
    shaper.curve = curve;
    var f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320; f.Q.value = 0.7;
    var gn = AC.createGain(); gn.gain.value = 0;
    osc1.connect(g1); osc2.connect(g1); g1.connect(am); am.connect(shaper); shaper.connect(f); f.connect(gn); gn.connect(AC.destination);
    osc1.start(); osc2.start(); lfo.start();
    // exhaust rumble: filtered noise band whose gain and pitch follow rpm + throttle
    var nb = null;
    if (AC.createBuffer) {
      var buf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
      var dd = buf.getChannelData(0);
      for (var dj = 0; dj < dd.length; dj++) { dd[dj] = Math.random() * 2 - 1; }
      var ns = AC.createBufferSource(); ns.buffer = buf; ns.loop = true;
      var nf = AC.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 70; nf.Q.value = 0.8;
      var ng = AC.createGain(); ng.gain.value = 0;
      ns.connect(nf); nf.connect(ng); ng.connect(AC.destination); ns.start();
      nb = { src: ns, f: nf, g: ng };
    }
    audio = { o: osc1, o2: osc2, am: am, lfo: lfo, f: f, g: gn, noise: nb };
    // round 11: rain ambience (looped band-passed noise), radio chord pad + lo-fi beat, blinker relay click buffers
    try {
      var rbuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
      var rd = rbuf.getChannelData(0);
      for (var rj = 0; rj < rd.length; rj++) { rd[rj] = Math.random() * 2 - 1; }
      var rsrc = AC.createBufferSource(); rsrc.buffer = rbuf; rsrc.loop = true;
      var rf = AC.createBiquadFilter(); rf.type = 'bandpass'; rf.frequency.value = 1500; rf.Q.value = 0.45;
      var rf2 = AC.createBiquadFilter(); rf2.type = 'highpass'; rf2.frequency.value = 500;
      var rg = AC.createGain(); rg.gain.value = 0;
      rsrc.connect(rf); rf.connect(rf2); rf2.connect(rg); rg.connect(AC.destination); rsrc.start();
      audio.rain = { g: rg, f: rf };
      // radio: 4 detuned triangle voices + sine bass through a low-pass into a master gain (kept very low under the engine)
      var rLP = AC.createBiquadFilter(); rLP.type = 'lowpass'; rLP.frequency.value = 1050; rLP.Q.value = 0.5;
      var rGain = AC.createGain(); rGain.gain.value = 0;
      var rOsc = [], rOG = [];
      for (var ro = 0; ro < 4; ro++) { var oo = AC.createOscillator(); oo.type = 'triangle'; oo.frequency.value = 220; var og = AC.createGain(); og.gain.value = 0.20; oo.connect(og); og.connect(rLP); oo.start(); rOsc.push(oo); rOG.push(og); }
      var bassO = AC.createOscillator(); bassO.type = 'sine'; bassO.frequency.value = 87; var bassG = AC.createGain(); bassG.gain.value = 0.34; bassO.connect(bassG); bassG.connect(rLP); bassO.start();
      rLP.connect(rGain); rGain.connect(AC.destination);
      audio.radio = { osc: rOsc, og: rOG, bass: bassO, bassG: bassG, g: rGain, lp: rLP, nextBeat: 0, chord: -1, beatN: 0 };
      // short noise buffers for the relay click and the brushed hat
      var cbuf = AC.createBuffer(1, Math.floor(AC.sampleRate * 0.05), AC.sampleRate);
      var cd = cbuf.getChannelData(0);
      for (var cj = 0; cj < cd.length; cj++) { cd[cj] = (Math.random() * 2 - 1) * (1 - cj / cd.length); }
      audio.clickBuf = cbuf;
      // round 14: dual-tone car horn (two detuned sawtooths ~415 + 523 Hz, wave-shaped, band-passed)
      var hO1 = AC.createOscillator(), hO2 = AC.createOscillator();
      hO1.type = 'sawtooth'; hO2.type = 'sawtooth'; hO1.frequency.value = 415; hO2.frequency.value = 523;
      var hGain = AC.createGain(); hGain.gain.value = 0;
      var hShape = AC.createWaveShaper();
      var hCurve = new Float32Array(256);
      for (var hci = 0; hci < 256; hci++) { var hx = hci / 128 - 1; hCurve[hci] = Math.tanh(hx * 2.6) / Math.tanh(2.6); }
      hShape.curve = hCurve;
      var hBand = AC.createBiquadFilter(); hBand.type = 'bandpass'; hBand.frequency.value = 1250; hBand.Q.value = 0.6;
      var hLP = AC.createBiquadFilter(); hLP.type = 'lowpass'; hLP.frequency.value = 3400;
      hO1.connect(hGain); hO2.connect(hGain); hGain.connect(hShape); hShape.connect(hBand); hBand.connect(hLP); hLP.connect(AC.destination);
      hO1.start(); hO2.start();
      audio.horn = { o1: hO1, o2: hO2, g: hGain, f: hBand, lp: hLP };
    } catch (e1) { }
  } catch (e) { audio = null; }
}
var RADIO_PROG = [
  { ch: [53, 57, 60, 64], bass: 41 },   // Fmaj7
  { ch: [52, 55, 59, 62], bass: 40 },   // Em7
  { ch: [50, 53, 57, 60], bass: 38 },   // Dm7
  { ch: [48, 52, 55, 59], bass: 36 }    // Cmaj7
];
function playRelayClick(hi) {
  if (!AC || !audio || !S.sound) { return; }
  try {
    var t = AC.currentTime;
    var o = AC.createOscillator(), g = AC.createGain();
    o.type = 'square'; o.frequency.setValueAtTime(hi ? 1480 : 1120, t);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.045, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.024);
    o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + 0.03);
    if (audio.clickBuf) {
      var ns = AC.createBufferSource(); ns.buffer = audio.clickBuf;
      var nf = AC.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = hi ? 2600 : 1900; nf.Q.value = 2.4;
      var ng = AC.createGain(); ng.gain.setValueAtTime(0.07, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
      ns.connect(nf); nf.connect(ng); ng.connect(AC.destination); ns.start(t); ns.stop(t + 0.03);
    }
  } catch (e) { }
}
function updateRadio(t) {
  if (!audio || !audio.radio) { return; }
  var RD = audio.radio;
  RD.g.gain.setTargetAtTime(S.radio ? 0.040 : 0, t, 0.35);
  if (!S.radio) { RD.nextBeat = 0; return; }
  var chordIdx = Math.floor(t / 3.6) % 4;
  if (chordIdx !== RD.chord) {
    RD.chord = chordIdx;
    var pr = RADIO_PROG[chordIdx];
    for (var i = 0; i < 4; i++) { RD.osc[i].frequency.setTargetAtTime(440 * Math.pow(2, (pr.ch[i] - 69) / 12), t, 0.18); }
    RD.bass.frequency.setTargetAtTime(440 * Math.pow(2, (pr.bass - 69) / 12), t, 0.16);
  }
  // lo-fi beat: soft kick on even pulses, brushed hat on odd (0.42 s pulse ~ 71 bpm half-time feel)
  if (RD.nextBeat < t - 0.5) { RD.nextBeat = t + 0.04; }
  while (RD.nextBeat < t + 0.10) {
    var bt = RD.nextBeat, bn = RD.beatN++;
    if (bn % 2 === 0) {
      var ko = AC.createOscillator(), kg = AC.createGain(); ko.type = 'sine';
      ko.frequency.setValueAtTime(112, bt); ko.frequency.exponentialRampToValueAtTime(46, bt + 0.10);
      kg.gain.setValueAtTime(0.0001, bt); kg.gain.exponentialRampToValueAtTime(0.055, bt + 0.008); kg.gain.exponentialRampToValueAtTime(0.0001, bt + 0.22);
      ko.connect(kg); kg.connect(AC.destination); ko.start(bt); ko.stop(bt + 0.24);
    } else if (audio.clickBuf) {
      var hs = AC.createBufferSource(); hs.buffer = audio.clickBuf;
      var hf = AC.createBiquadFilter(); hf.type = 'highpass'; hf.frequency.value = 5200;
      var hg = AC.createGain(); hg.gain.setValueAtTime(0.010, bt); hg.gain.exponentialRampToValueAtTime(0.0001, bt + 0.045);
      hs.connect(hf); hf.connect(hg); hg.connect(AC.destination); hs.start(bt); hs.stop(bt + 0.06);
    }
    RD.nextBeat += 0.42;
  }
}
function updateAudio() {
  if (!audio || !AC) { return; }
  try {
    if (!S.sound) {
      audio.g.gain.setTargetAtTime(0, AC.currentTime, 0.05);
      if (audio.noise) { audio.noise.g.gain.setTargetAtTime(0, AC.currentTime, 0.05); }
      if (audio.rain) { audio.rain.g.gain.setTargetAtTime(0, AC.currentTime, 0.05); }
      if (audio.radio) { audio.radio.g.gain.setTargetAtTime(0, AC.currentTime, 0.08); }
      return;
    }
    var v = Math.abs(S.car.v), thr = (S.keys.ArrowUp || S.keys.KeyW) ? 1 : 0;
    var t = AC.currentTime;
    // round 11: 6-speed automatic + flywheel — the pitch follows the smoothed engine rpm (c.rpmN) and drops on each upshift
    var rpmNUse = (S.car.rpmN !== undefined ? S.car.rpmN : 0.3);
    var baseFreq = 36 + rpmNUse * 100 + thr * 6 - (S.car.gear < 0 ? 8 : 0);
    audio.o.frequency.setTargetAtTime(baseFreq, t, 0.05);
    audio.o2.frequency.setTargetAtTime(baseFreq * 1.011, t, 0.05);
    audio.lfo.frequency.setTargetAtTime(Math.max(20, baseFreq * 0.5), t, 0.07);
    audio.f.frequency.setTargetAtTime(300 + rpmNUse * 620 + thr * 260, t, 0.08);
    var vol = S.state === 'drive' ? (0.016 + thr * 0.022 + Math.min(0.026, v * 0.0016)) : 0;
    audio.g.gain.setTargetAtTime(vol, t, 0.09);
    if (audio.noise) {
      audio.noise.f.frequency.setTargetAtTime(60 + rpmNUse * 90 + thr * 30, t, 0.08);
      audio.noise.g.gain.setTargetAtTime(S.state === 'drive' ? (0.004 + thr * 0.012 + Math.min(0.014, v * 0.0006)) : 0, t, 0.10);
    }
    // round 11: rain ambience mixed gently under the engine; cozy radio pad; relay tick-tock on each blink edge
    if (audio.rain) { audio.rain.g.gain.setTargetAtTime(S.rain ? (S.state === 'drive' ? 0.030 : 0.014) : 0, t, 0.25); }
    updateRadio(t);
    // round 14: horn — sounds while H is held (or for the minimum pulse from a click / tap); silent when S.sound is off
    if (audio.horn) { var hOn = !!S.horn || (S.hornT || 0) > 0; audio.horn.g.gain.setTargetAtTime(hOn ? 0.085 : 0.0001, t, hOn ? 0.012 : 0.045); }
    if (S.blinkOn !== S._blinkPrevAudio) {
      S._blinkPrevAudio = S.blinkOn;
      if (S.sigL || S.sigR || S.haz) { playRelayClick(S.blinkOn); }
    }
  } catch (e) { }
}

/* ---- round 11: 6-speed automatic gearbox tables + cabin convenience systems (signals, hazards, cruise, weather, radio, fuel) ---- */
var GEAR_UP = [0, 6.5, 12.2, 17.8, 23.4, 29.0, 99];   // road speed (m/s) to upshift FROM gear i
var GEAR_DN = [0, 0, 4.8, 9.8, 14.8, 19.8, 24.8];     // road speed (m/s) to downshift from gear i to i-1
var GEAR_LO = [0, 0, 5.2, 10.8, 16.2, 21.8, 27.4];    // rpm-band lower bound per gear (for the in-gear rpm sweep)
var GEAR_HI = [0, 7.0, 12.8, 18.4, 24.0, 29.6, 40.0]; // rpm-band upper bound per gear
var FUEL_TANK = 58;                                    // litres
var FUEL_STATIONS = null;
function setSignal(dir) {
  if (dir === 'L') { if (S.sigL && !S.haz) { S.sigL = false; } else { S.sigL = true; S.sigR = false; S.haz = false; } }
  else if (dir === 'R') { if (S.sigR && !S.haz) { S.sigR = false; } else { S.sigR = true; S.sigL = false; S.haz = false; } }
  S.sigArmed = false; S.sigYaw = 0; S.blinkT = 0;
}
function toggleHazard() {
  S.haz = !S.haz; if (S.haz) { S.sigL = false; S.sigR = false; }
  S.sigArmed = false; S.sigYaw = 0; S.blinkT = 0;
}
function cancelSignals() { S.sigL = false; S.sigR = false; S.haz = false; S.blinkOn = false; S.blinkT = 0; S.sigArmed = false; S.sigYaw = 0; }
function toggleCruise() {
  if (!S.cruise) { S.cruise = { on: false, target: 0 }; }
  if (S.cruise.on) { S.cruise.on = false; notice('크루즈 컨트롤 해제', 1.6); return false; }
  var kmh = Math.abs(S.car.v) * 3.6;
  if (kmh < 20) { notice('크루즈: 20 km/h 이상에서 켜기', 1.8); return false; }
  S.cruise.on = true; S.cruise.target = Math.max(20, Math.round(kmh));
  notice('크루즈 ' + S.cruise.target + ' km/h', 1.6);
  return true;
}
function cruiseAdjust(d) {
  if (!S.cruise || !S.cruise.on) { return; }
  S.cruise.target = clamp(S.cruise.target + d, 20, 120);
  notice('크루즈 ' + S.cruise.target + ' km/h', 1.2);
}
function cancelCruise(msg) { if (S.cruise && S.cruise.on) { S.cruise.on = false; if (msg) { notice(msg, 1.6); } } }
function setRain(on) {
  S.rain = !!on; lsSet('onyang3d_rain', S.rain ? '1' : '0');
  if (typeof applySky === 'function') { applySky(); }
  if (typeof syncUI === 'function') { syncUI(); }
}
function toggleRain() { setRain(!S.rain); notice(S.rain ? '날씨: 비 · 노면 미끄럼' : '날씨: 맑음', 1.8); }
function toggleRadio() { S.radio = !S.radio; lsSet('onyang3d_radio', S.radio ? '1' : '0'); notice(S.radio ? '라디오 켜짐' : '라디오 꺼짐', 1.4); if (typeof syncUI === 'function') { syncUI(); } }
function fuelPct() { return clamp(S.fuel / FUEL_TANK, 0, 1); }
function fuelStationNear() {
  if (!FUEL_STATIONS) { var ps = M.pois || []; FUEL_STATIONS = []; for (var i = 0; i < ps.length; i++) { if (ps[i].k === 'fuel') { FUEL_STATIONS.push(ps[i]); } } }
  var best = null, bd = 34;
  for (var j = 0; j < FUEL_STATIONS.length; j++) { var d = Math.hypot(FUEL_STATIONS[j].x - S.car.x, FUEL_STATIONS[j].y - S.car.y); if (d < bd) { bd = d; best = FUEL_STATIONS[j]; } }
  return best;
}
function refuelFuel() {
  if (S.fuel >= FUEL_TANK - 0.05) { notice('연료가 이미 가득 찼습니다', 1.6); return false; }
  S.fuel = FUEL_TANK; lsSet('onyang3d_fuel', S.fuel.toFixed(3));
  notice('주유 완료 · 가득 참', 1.8); return true;
}

/* ---- keys & prefs ---- */
function lsGet(key) { try { return window.localStorage.getItem(key); } catch (e) { return null; } }
function lsSet(key, val) { try { window.localStorage.setItem(key, String(val)); } catch (e) { } }
// camera modes: 0 = hood (bonnet), 1 = chase, 2 = cockpit (driver's seat). Saved in onyang_view ('0' / '1' / '2').
function setView(v) { var nv = v === 2 ? 2 : (v ? 1 : 0); if (nv !== S.view) { S.view = nv; lsSet('onyang_view', S.view); } }
function cycleView() { setView(S.view === 0 ? 2 : (S.view === 2 ? 1 : 0)); }
// time of day: 0 day, 1 dusk (evening), 2 night. Saved as onyang_night ('1' only for night, same key as round 6)
// plus the new onyang3d_dusk for the evening phase, so older saved night state still loads as night.
function setTimePhase(phase) {
  phase = phase === 2 ? 2 : (phase === 1 ? 1 : 0);
  S.night = phase === 2; S.dusk = phase === 1;
  lsSet('onyang_night', S.night ? '1' : '0');
  lsSet('onyang3d_dusk', S.dusk ? '1' : '0');
  if (typeof syncUI === 'function') { syncUI(); }
}
function toggleNight() {
  // N key: day -> dusk -> night -> day (three-stage cycle)
  var phase = S.night ? 2 : (S.dusk ? 1 : 0);
  setTimePhase((phase + 1) % 3);
}
/* round 14: real cabin functions — headlight switch (L: auto -> low -> high -> off) + horn (H / click) */
function headlightOn() {
  if (S.headMode === 3) { return false; }
  if (S.headMode === 1 || S.headMode === 2) { return true; }
  return !!(S.night || S.dusk);          // auto: comes on at dusk / night (round 11 behaviour)
}
function highBeamOn() { return S.headMode === 2; }
function headModeName(m) {
  m = (m === undefined) ? S.headMode : m;
  return m === 0 ? '자동' : (m === 1 ? '전조등' : (m === 2 ? '하이빔' : '꺼짐'));
}
function cycleHeadlight() {
  S.headMode = ((S.headMode || 0) + 1) % 4;
  if (typeof applySky === 'function') { applySky(); }
  notice('전조등: ' + headModeName(), 1.6);
  return S.headMode;
}
function pressHorn(down, holdSec) {
  if (down) {
    S.horn = true; S.hornT = Math.max(S.hornT || 0, holdSec || 0.24); S.hornCount = (S.hornCount || 0) + 1;
  } else { S.horn = false; }
}
function hornActive() { return !!(S.horn || (S.hornT || 0) > 0); }
function toggleSound() { S.sound = !S.sound; lsSet('onyang3d_sound', S.sound ? '1' : '0'); syncUI(); }
function toggleFill() { S.fillOn = !S.fillOn; lsSet('onyang_fill', S.fillOn ? '1' : '0'); syncUI(); }
function OD_setKey(code, down) {
  if (down) {
    if (S.keys[code] && (code === 'KeyC' || code === 'KeyM' || code === 'KeyN' || code === 'KeyR' || code === 'KeyP' || code === 'Escape' || code === 'KeyB' || code === 'KeyV' || code === 'KeyQ' || code === 'KeyE' || code === 'KeyF' || code === 'KeyU' || code === 'KeyT' || code === 'KeyG' || code === 'KeyL' || code === 'KeyH' || code === 'BracketLeft' || code === 'BracketRight')) { return; }
    if (code === 'KeyV') { toggleCarType(); }
    else if (code === 'KeyC' && S.state === 'drive') { cycleView(); }
    else if (code === 'KeyM') { S.minimap = !S.minimap; }
    else if (code === 'KeyN') { toggleNight(); }
    else if (code === 'KeyB') { toggleSound(); }
    else if (code === 'KeyQ' && S.state === 'drive') { setSignal('L'); }
    else if (code === 'KeyE' && S.state === 'drive') { setSignal('R'); }
    else if (code === 'KeyF' && S.state === 'drive') { toggleHazard(); }
    else if (code === 'KeyU' && S.state === 'drive') { toggleCruise(); }
    else if (code === 'BracketRight' && S.state === 'drive') { cruiseAdjust(5); }
    else if (code === 'BracketLeft' && S.state === 'drive') { cruiseAdjust(-5); }
    else if (code === 'KeyT') { toggleRain(); }
    else if (code === 'KeyL') { cycleHeadlight(); }
    else if (code === 'KeyH') { pressHorn(true); }
    else if (code === 'KeyG') { toggleRadio(); }
    else if (code === 'KeyR' && S.state === 'drive') {
      var stn = fuelStationNear();
      if (stn && Math.abs(S.car.v) < 2.0) { refuelFuel(); }
      else if (stn) { notice(stn.n + ' · 정차 후 R 로 주유', 1.8); }
      else { resetCar('도로로 복귀했습니다'); }
    }
    else if ((code === 'KeyP' || code === 'Escape') && (S.state === 'drive' || S.state === 'paused')) { togglePause(); }
  } else if (code === 'KeyH') {
    pressHorn(false);
  }
  S.keys[code] = !!down;
}
function togglePause() {
  if (S.state === 'drive') { S.state = 'paused'; }
  else if (S.state === 'paused') { S.state = 'drive'; }
  syncUI();
}
function OD_blur() {
  kbdHold = {}; touchPtrs = {}; S.keys = {};
  if (S.state === 'drive') { S.state = 'paused'; syncUI(); }
}

function offsetLine(pts, d) {
  var n = pts.length >> 1, out = new Array(pts.length);
  for (var i = 0; i < n; i++) {
    var i0 = i > 0 ? i - 1 : 0, i1 = i < n - 1 ? i + 1 : n - 1;
    var tx = pts[i1 * 2] - pts[i0 * 2], ty = pts[i1 * 2 + 1] - pts[i0 * 2 + 1];
    var l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    out[2 * i] = pts[2 * i] - ty * d; out[2 * i + 1] = pts[2 * i + 1] + tx * d;
  }
  return out;
}

function ptSegDist(px, py, x1, y1, x2, y2) {
  var dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
  var t = l2 > 1e-9 ? clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1) : 0;
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

function roadGaps(r) {
  if (r._gaps) { return r._gaps; }
  var pts = r.pts, n = pts.length >> 1, gaps = [];
  for (var j = 0; j < n - 1; j++) {
    var x1 = pts[2 * j], y1 = pts[2 * j + 1], x2 = pts[2 * j + 2], y2 = pts[2 * j + 3];
    var dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    var g = [];
    if (len > 0.5) {
      var seen = [];
      var steps = Math.max(1, Math.ceil(len / 14));
      for (var s = 0; s <= steps; s++) {
        var mx = x1 + dx * s / steps, my = y1 + dy * s / steps;
        var ci = Math.floor(mx / CELL), cj = Math.floor(my / CELL);
        for (var gx = ci - 1; gx <= ci + 1; gx++) {
          for (var gy = cj - 1; gy <= cj + 1; gy++) {
            var arr = getGrid(segGrid, gx, gy); if (!arr) { continue; }
            for (var ai = 0; ai < arr.length; ai++) {
              var o = arr[ai];
              if (o.ri === r.i) { continue; }
              if (o.w < 4.2 || o.c === 'service' || o.c === 'track' || o.c === 'pedestrian') { continue; }
              if (seen.indexOf(o) >= 0) { continue; }
              seen.push(o);
              var odx = o.x2 - o.x1, ody = o.y2 - o.y1, olen = Math.hypot(odx, ody);
              if (olen < 0.3) { continue; }
              var den = dx * ody - dy * odx;
              var sinA = Math.abs(den) / (len * olen);
              if (sinA < 0.02) { continue; }   // parallel / nearly parallel road, not a crossing
              var tt = null, ax = o.x1 - x1, ay = o.y1 - y1;
              if (Math.abs(den) > 1e-9) {
                var tc = (ax * ody - ay * odx) / den, uc = (ax * dy - ay * dx) / den;
                if (tc >= -0.02 && tc <= 1.02 && uc >= -0.02 && uc <= 1.02) { tt = clamp(tc, 0, 1); }
              }
              if (tt === null) {
                // T junction where an endpoint of the crossing road meets this segment
                for (var e = 0; e < 2 && tt === null; e++) {
                  var ex = e ? o.x2 : o.x1, ey = e ? o.y2 : o.y1;
                  var te = ((ex - x1) * dx + (ey - y1) * dy) / (len * len);
                  if (te < -0.05 || te > 1.05) { continue; }
                  var qx = x1 + dx * te, qy = y1 + dy * te;
                  if (Math.hypot(ex - qx, ey - qy) < 1.2) { tt = clamp(te, 0, 1); }
                }
              }
              if (tt === null) { continue; }
              var hg = (o.w * 0.5 + 0.55) / len / Math.max(sinA, 0.30);
              if (hg > 22 / len) { hg = 22 / len; }
              var a0 = tt - hg, a1 = tt + hg;
              if (a0 < 0) { a0 = 0; } if (a1 > 1) { a1 = 1; }
              if (a1 - a0 > 1e-4) { g.push([a0, a1]); }
            }
          }
        }
      }
    }
    g.sort(function (a, b) { return a[0] - b[0]; });
    var merged = [];
    for (var k = 0; k < g.length; k++) {
      if (merged.length && g[k][0] <= merged[merged.length - 1][1] + 1e-4) {
        if (g[k][1] > merged[merged.length - 1][1]) { merged[merged.length - 1][1] = g[k][1]; }
      } else { merged.push([g[k][0], g[k][1]]); }
    }
    gaps.push(merged);
  }
  r._gaps = gaps;
  return gaps;
}
function segVisible(g, cb) {
  if (!g || !g.length) { cb(0, 1); return; }
  var a = 0;
  for (var k = 0; k < g.length; k++) {
    if (g[k][0] > a + 1e-4) { cb(a, Math.min(1, g[k][0])); }
    if (g[k][1] > a) { a = g[k][1]; }
    if (a >= 1) { break; }
  }
  if (a < 1 - 1e-4) { cb(a, 1); }
}
function edgeRuns(r, side) {
  // the offset edge polyline split into runs at junction gaps, using the same node offsets as edgePts()
  var key = side > 0 ? '_erL' : '_erR';
  if (r[key]) { return r[key]; }
  var gaps = roadGaps(r), ep = edgePts(r, side), pts = r.pts, n = pts.length >> 1, runs = [], cur = null;
  for (var j = 0; j < n - 1; j++) {
    var ex1 = ep[2 * j], ey1 = ep[2 * j + 1], ex2 = ep[2 * j + 2], ey2 = ep[2 * j + 3];
    segVisible(gaps[j], (function (ex1, ey1, ex2, ey2) {
      return function (ta, tb) {
        var ax = ex1 + (ex2 - ex1) * ta, ay = ey1 + (ey2 - ey1) * ta, bx = ex1 + (ex2 - ex1) * tb, by = ey1 + (ey2 - ey1) * tb;
        if (!cur || ta > 1e-4) { cur = []; runs.push(cur); }
        cur.push(ax, ay, bx, by);
        if (tb < 1 - 1e-4) { cur = null; }
      };
    })(ex1, ey1, ex2, ey2));
  }
  r[key] = runs;
  return runs;
}
function edgePts(r, side) {
  // offset polyline for road edges (cached lazily on road)
  var key = side > 0 ? '_eL' : '_eR';
  if (!r[key]) { r[key] = makeStrip(r.pts, 0, 0); /* placeholder replaced below */ r[key] = offsetLine(r.pts, side * (r.w / 2 - 0.27)); }
  return r[key];
}
