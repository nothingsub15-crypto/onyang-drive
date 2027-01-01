(function () {
'use strict';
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

/* [02_textures] procedural canvas textures: asphalt, pavements, facades (day + lit windows), rooftops, signs, sky, glow, people */

var FONT_KR = '"Pretendard","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif';
var FONT_KR_B = '"Black Han Sans","Jua","Malgun Gothic","Noto Sans KR",sans-serif';

function mkCv(w, h) {
  var c = document.createElement('canvas'); c.width = w; c.height = h;
  return { c: c, g: c.getContext('2d') };
}
function cvTex(c, srgb, repeat) {
  var t = new THREE.CanvasTexture(c);
  if (srgb !== false) { t.colorSpace = THREE.SRGBColorSpace; }
  if (repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  return t;
}
function rnd1(n) { var v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }
function hexA(hex, a) {
  var c = hexToRgb(hex);
  return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
}

/* ---------- ground textures ---------- */
var _TEX_ASPHALT = null, _ASPHALT_NR = null;
function texAsphalt() {
  if (_TEX_ASPHALT) { return _TEX_ASPHALT; }
  // round 15: 512 px tile = 6 m — coarse aggregate + sand grain, branching cracks, tar-sealed seams, oil stains,
  // rectangular resurfacing patch joints; a normal + roughness map is baked from it by texAsphaltMaps()
  var S = 512, k = mkCv(S, S), g = k.g;
  g.fillStyle = '#d4d4d8'; g.fillRect(0, 0, S, S);
  function wrap(x, y, r, fn) {
    for (var wx = -S; wx <= S; wx += S) { for (var wy = -S; wy <= S; wy += S) { if (x + wx + r > 0 && x + wx - r < S && y + wy + r > 0 && y + wy - r < S) { fn(x + wx, y + wy); } } }
  }
  // broad tonal patches (worn pale areas / oil-dark patches) — wrapped so the 6 m tile stays seamless
  for (var p2 = 0; p2 < 22; p2++) {
    var px = rnd1(p2 * 4.31 + 0.7) * S, py = rnd1(p2 * 6.77 + 2.1) * S;
    var pr = 36 + rnd1(p2 * 2.9) * 78, pv = rnd1(p2 * 8.1) < 0.55 ? 255 : 14;
    var pa = 0.03 + rnd1(p2 * 3.7) * 0.05;
    wrap(px, py, pr, function (cx, cy) {
      var rgp = g.createRadialGradient(cx, cy, 0, cx, cy, pr);
      rgp.addColorStop(0, 'rgba(' + pv + ',' + pv + ',' + pv + ',' + pa.toFixed(3) + ')');
      rgp.addColorStop(1, 'rgba(' + pv + ',' + pv + ',' + pv + ',0)');
      g.fillStyle = rgp; g.fillRect(cx - pr, cy - pr, pr * 2, pr * 2);
    });
  }
  // rectangular resurfacing patch joints (subtle darker rectangle with sealed edge)
  for (var rp = 0; rp < 3; rp++) {
    var rw = 90 + rnd1(rp * 3.1 + 5) * 130, rh = 60 + rnd1(rp * 7.3 + 2) * 90;
    var rx = rnd1(rp * 5.7 + 1) * (S - rw), ry = rnd1(rp * 2.9 + 8) * (S - rh);
    g.fillStyle = rnd1(rp * 4.1) < 0.5 ? 'rgba(20,20,24,0.055)' : 'rgba(255,255,255,0.045)';
    g.fillRect(rx, ry, rw, rh);
    g.strokeStyle = 'rgba(18,18,22,0.18)'; g.lineWidth = 2;
    g.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2);
    g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1;
    g.strokeRect(rx + 3, ry + 3, rw - 4, rh - 4);
  }
  // coarse aggregate chips (visible near the camera, blur into grain with distance mips)
  for (var i = 0; i < 9500; i++) {
    var x = rnd1(i * 3.1) * S, y = rnd1(i * 7.7 + 5) * S, s = 1.2 + rnd1(i * 1.3) * 2.6;
    var v = rnd1(i * 9.9);
    var c = v < 0.50 ? 255 : (v < 0.86 ? 16 : 205);
    g.fillStyle = 'rgba(' + c + ',' + c + ',' + c + ',' + (0.025 + rnd1(i) * 0.075).toFixed(3) + ')';
    g.fillRect(x, y, s, s * (0.7 + rnd1(i * 2.2) * 0.6));
  }
  // fine sand grain
  for (var i2 = 0; i2 < 24000; i2++) {
    var x2 = rnd1(i2 * 3.7 + 1.1) * S, y2 = rnd1(i2 * 7.3 + 9) * S, s2 = 0.7 + rnd1(i2 * 1.7) * 1.4;
    var c2 = rnd1(i2 * 9.1) < 0.5 ? 255 : 22;
    g.fillStyle = 'rgba(' + c2 + ',' + c2 + ',' + c2 + ',' + (0.025 + rnd1(i2) * 0.065).toFixed(3) + ')';
    g.fillRect(x2, y2, s2, s2);
  }
  // branching cracks
  function crack(x0, y0, len, seed, lw, alpha) {
    g.strokeStyle = 'rgba(22,22,26,' + alpha.toFixed(3) + ')'; g.lineWidth = lw;
    g.beginPath(); g.moveTo(x0, y0);
    var x = x0, y = y0, ang = rnd1(seed * 1.7) * 6.283;
    for (var q = 0; q < 14; q++) {
      ang += (rnd1(seed + q * 2.3) - 0.5) * 1.1;
      x += Math.cos(ang) * len / 14; y += Math.sin(ang) * len / 14;
      g.lineTo(x, y);
      if (q === 5 || q === 9) {
        var ba = ang + (rnd1(seed + q) < 0.5 ? 0.9 : -0.9), bx = x, by = y;
        g.lineTo(bx + Math.cos(ba) * len * 0.28, by + Math.sin(ba) * len * 0.28);
        g.moveTo(x, y);
      }
    }
    g.stroke();
  }
  for (var j = 0; j < 9; j++) { crack(rnd1(j * 5.3) * S, rnd1(j * 2.9 + 4) * S, 70 + rnd1(j * 3.1) * 110, j * 7.9 + 1.3, 1.1 + rnd1(j) * 0.8, 0.09 + rnd1(j * 1.3) * 0.07); }
  // tar-sealed seams (wide dark ribbon with a faint glossy highlight along one edge)
  for (var ts = 0; ts < 2; ts++) {
    g.strokeStyle = 'rgba(14,14,18,0.22)'; g.lineWidth = 4.5; g.lineCap = 'round';
    g.beginPath(); var tx = rnd1(ts * 4.7 + 2) * S, ty = rnd1(ts * 6.1 + 7) * S; g.moveTo(tx, ty);
    for (var q2 = 0; q2 < 7; q2++) { tx += (rnd1(ts + q2 * 1.7) - 0.35) * 60; ty += (rnd1(ts * 3 + q2 * 2.1) - 0.3) * 58; g.lineTo(tx, ty); }
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 1.1; g.stroke();
  }
  var t = cvTex(k.c, true, true); t.anisotropy = 16; _TEX_ASPHALT = t; return t;
}
/* normal + roughness maps baked from the asphalt canvas (aggregate bumps + cracks), 512 px wrapped */
function texAsphaltMaps(canvas) {
  if (_ASPHALT_NR) { return _ASPHALT_NR; }
  var S = 512, tmp = mkCv(S, S), tg = tmp.g;
  tg.drawImage(canvas, 0, 0, S, S);
  var img = tg.getImageData(0, 0, S, S).data;
  var lum = new Float32Array(S * S), lumAvg = 0;
  for (var i = 0; i < S * S; i++) {
    lum[i] = (0.299 * img[i * 4] + 0.587 * img[i * 4 + 1] + 0.114 * img[i * 4 + 2]) / 255;
    lumAvg += lum[i];
  }
  lumAvg /= S * S;
  // fine aggregate height field (tileable value noise, independent from the broad tonal patches so the relief stays a
  // fine grain instead of lifting cracks / patches into cobblestones)
  function hshb(ix, iy, seed) { var v = Math.sin((ix * 127.1 + iy * 311.7 + seed * 74.7) * 1.37) * 43758.5453; return v - Math.floor(v); }
  function vnT(x, y, per, seed) {
    var xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    function h(a, b) { a = ((a % per) + per) % per; b = ((b % per) + per) % per; return hshb(a, b, seed); }
    var n00 = h(xi, yi), n10 = h(xi + 1, yi), n01 = h(xi, yi + 1), n11 = h(xi + 1, yi + 1);
    return (n00 + (n10 - n00) * sx) * (1 - sy) + (n01 + (n11 - n01) * sx) * sy;
  }
  var hgt = new Float32Array(S * S);
  for (var yh = 0; yh < S; yh++) {
    for (var xh = 0; xh < S; xh++) {
      var uh = xh / S, vh = yh / S;
      hgt[yh * S + xh] = 0.55 * vnT(uh * 230, vh * 230, 230, 1.3) + 0.30 * vnT(uh * 86, vh * 86, 86, 5.7) + 0.15 * vnT(uh * 24, vh * 24, 24, 9.1);
    }
  }
  var nk = mkCv(S, S), ng = nk.g, nimg = ng.createImageData(S, S), nd = nimg.data;
  var rk = mkCv(S, S), rg = rk.g, rimg = rg.createImageData(S, S), rd = rimg.data;
  function H(x, y) { x = (x + S) % S; y = (y + S) % S; return hgt[y * S + x]; }
  for (var y = 0; y < S; y++) {
    for (var x = 0; x < S; x++) {
      var i2 = y * S + x;
      var gx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x - 1, y) + H(x - 1, y + 1));
      var gy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x, y - 1) + H(x + 1, y - 1));
      var nx = -gx * 1.1, ny = gy * 1.1, nz = 1;
      var il = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nd[i2 * 4] = Math.round((nx * il * 0.5 + 0.5) * 255); nd[i2 * 4 + 1] = Math.round((ny * il * 0.5 + 0.5) * 255); nd[i2 * 4 + 2] = Math.round((nz * il * 0.5 + 0.5) * 255); nd[i2 * 4 + 3] = 255;
      // roughness: aggregate high points slightly smoother than dark pores -> 0.94 .. 0.72, with a little local noise
      var rv = 0.86 + (lum[i2] - lumAvg) * 0.55 + (rnd1(i2 * 0.37 + 3.1) - 0.5) * 0.05;
      var r8 = Math.round(Math.max(0.62, Math.min(0.97, rv)) * 255);
      rd[i2 * 4] = r8; rd[i2 * 4 + 1] = r8; rd[i2 * 4 + 2] = r8; rd[i2 * 4 + 3] = 255;
    }
  }
  ng.putImageData(nimg, 0, 0); rg.putImageData(rimg, 0, 0);
  var nt = new THREE.CanvasTexture(nk.c); nt.wrapS = nt.wrapT = THREE.RepeatWrapping; nt.anisotropy = 8;
  var rt = new THREE.CanvasTexture(rk.c); rt.wrapS = rt.wrapT = THREE.RepeatWrapping; rt.anisotropy = 8;
  _ASPHALT_NR = { nrm: nt, rgh: rt };
  return _ASPHALT_NR;
}
/* cast-iron manhole cover, round (alpha outside the disc) — used as an InstancedMesh on the carriageway */
var _TEX_MANHOLE = null;
function texManhole() {
  if (_TEX_MANHOLE) { return _TEX_MANHOLE; }
  var S = 128, k = mkCv(S, S), g = k.g, c = S / 2;
  g.clearRect(0, 0, S, S);
  g.beginPath(); g.arc(c, c, 60, 0, 6.283); g.fillStyle = '#4a4c4e'; g.fill();
  g.lineWidth = 5; g.strokeStyle = '#2f3133'; g.beginPath(); g.arc(c, c, 57, 0, 6.283); g.stroke();
  g.lineWidth = 2; g.strokeStyle = '#6a6d70'; g.beginPath(); g.arc(c, c, 48, 0, 6.283); g.stroke();
  // raised grid pattern
  g.save(); g.beginPath(); g.arc(c, c, 47, 0, 6.283); g.clip();
  for (var i = -6; i <= 6; i++) {
    g.fillStyle = i % 2 === 0 ? 'rgba(120,124,128,0.40)' : 'rgba(30,32,34,0.45)';
    g.fillRect(c + i * 9 - 2, 0, 4, S);
    g.fillRect(0, c + i * 9 - 2, S, 4);
  }
  g.restore();
  g.fillStyle = 'rgba(150,155,160,0.30)'; g.beginPath(); g.arc(c - 14, c - 16, 26, 0, 6.283); g.fill();
  g.fillStyle = 'rgba(20,20,22,0.55)'; g.beginPath(); g.arc(c, c, 9, 0, 6.283); g.fill();
  g.strokeStyle = '#1f2123'; g.lineWidth = 2; g.beginPath(); g.arc(c, c, 60, 0, 6.283); g.stroke();
  var t = cvTex(k.c, true, false); _TEX_MANHOLE = t; return t;
}
var _TEX_SIDEWALK = null, _TEX_PLAZA = null;
function texSidewalk() {
  // 256 px = 2 m, 4x4 pavement slabs of 0.5 m. Tile-to-tile brightness contrast is kept tiny on purpose:
  // a strong per-tile brightness checker (r1 had up to 14 %) aliases into dense moire stripes on the ground at grazing angles.
  if (_TEX_SIDEWALK) { return _TEX_SIDEWALK; }
  var k = mkCv(256, 256), g = k.g;
  g.fillStyle = '#eeebe3'; g.fillRect(0, 0, 256, 256);
  for (var ty = 0; ty < 4; ty++) {
    for (var tx = 0; tx < 4; tx++) {
      var h = rnd1(ty * 7 + tx * 3.3);
      var v = 0.993 + h * 0.007;
      g.fillStyle = 'rgb(' + Math.round(236 * v) + ',' + Math.round(231 * v) + ',' + Math.round(220 * v) + ')';
      g.fillRect(tx * 64 + 1, ty * 64 + 1, 62, 62);
      for (var d = 0; d < 10; d++) {
        g.fillStyle = 'rgba(' + (h > 0.5 ? '255,255,255' : '60,55,50') + ',' + (0.02 + rnd1(d + tx * 9 + ty * 17) * 0.025) + ')';
        g.fillRect(tx * 64 + rnd1(d * 3 + tx) * 62, ty * 64 + rnd1(d * 5 + ty) * 62, 2, 2);
      }
    }
  }
  g.strokeStyle = 'rgba(104,100,92,0.30)'; g.lineWidth = 2;
  for (var i = 0; i <= 4; i++) {
    g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, 256); g.stroke();
    g.beginPath(); g.moveTo(0, i * 64); g.lineTo(256, i * 64); g.stroke();
  }
  var t = cvTex(k.c, true, true); t.anisotropy = 16; _TEX_SIDEWALK = t; return t;
}
function texPlaza() {
  // pedestrian squares (station forecourt): 1 m granite slabs — 256 px = 2 m, 2x2 tiles, very low contrast like the sidewalk
  if (_TEX_PLAZA) { return _TEX_PLAZA; }
  var k = mkCv(256, 256), g = k.g;
  g.fillStyle = '#eeebe3'; g.fillRect(0, 0, 256, 256);
  for (var ty = 0; ty < 2; ty++) {
    for (var tx = 0; tx < 2; tx++) {
      var h = rnd1(ty * 9 + tx * 4.1 + 2.3);
      var v = 0.994 + h * 0.006;
      g.fillStyle = 'rgb(' + Math.round(232 * v) + ',' + Math.round(228 * v) + ',' + Math.round(218 * v) + ')';
      g.fillRect(tx * 128 + 1, ty * 128 + 1, 126, 126);
      for (var d = 0; d < 30; d++) {
        g.fillStyle = 'rgba(' + (rnd1(d * 2.7 + tx) > 0.5 ? '255,255,255' : '70,66,60') + ',' + (0.016 + rnd1(d * 3.1 + ty * 5) * 0.02) + ')';
        g.fillRect(tx * 128 + rnd1(d * 3 + tx * 7) * 126, ty * 128 + rnd1(d * 5 + ty * 3) * 126, 2, 2);
      }
    }
  }
  g.strokeStyle = 'rgba(112,107,99,0.30)'; g.lineWidth = 2;
  for (var i = 0; i <= 2; i++) {
    g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, 256); g.stroke();
    g.beginPath(); g.moveTo(0, i * 128); g.lineTo(256, i * 128); g.stroke();
  }
  var t = cvTex(k.c, true, true); t.anisotropy = 16; _TEX_PLAZA = t; return t;
}
/* storm-drain grate (small dark slot with slats) */
function texDrain() {
  var k = mkCv(64, 48), g = k.g;
  g.fillStyle = '#4b4d50'; g.fillRect(0, 0, 64, 48);
  g.fillStyle = '#1c1e21'; g.fillRect(3, 3, 58, 42);
  g.fillStyle = '#5a5e62';
  for (var i = 0; i < 7; i++) { g.fillRect(6 + i * 8, 5, 3, 38); }
  g.strokeStyle = '#6c7074'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, 61, 45);
  return cvTex(k.c, true, false);
}
/* ROUND 15 — species leaf/blossom/needle cluster atlas (1024x1024 = 4 species rows x 4 variants, 256 px tiles).
   Everything is painted in bright grey/white so the per-vertex colour tints it. Row 0 = broadleaf clump,
   row 1 = ginkgo fan-leaf spray, row 2 = cherry blossom spray, row 3 = pine needle tuft. Alpha-cut keeps the
   ragged leafy silhouette so clumps hug the branch tips instead of reading as floating squares. */
var _TEX_LEAF = null;
function texLeafAtlas() {
  if (_TEX_LEAF) { return _TEX_LEAF; }
  var S = 1024, k = mkCv(S, S), g = k.g;
  g.clearRect(0, 0, S, S);

  function twigs(cx, cy, seed, n, len0, len1) {
    g.strokeStyle = 'rgb(96,96,96)'; g.lineCap = 'round';
    for (var tw = 0; tw < n; tw++) {
      var ta = tw * 6.283 / n + rnd1(seed * 7.7 + tw * 2.1) * 1.1, tl = len0 + rnd1(seed * 3.1 + tw) * (len1 - len0);
      g.lineWidth = 3.2 + rnd1(seed + tw * 1.3) * 1.8;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(ta) * tl, cy + Math.sin(ta) * tl); g.stroke();
      // one side twig
      var ba = ta + (rnd1(seed * 5.3 + tw) - 0.5) * 1.2, bl = tl * 0.55;
      g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(cx + Math.cos(ta) * tl * 0.55, cy + Math.sin(ta) * tl * 0.55); g.lineTo(cx + Math.cos(ta) * tl * 0.55 + Math.cos(ba) * bl, cy + Math.sin(ta) * tl * 0.55 + Math.sin(ba) * bl); g.stroke();
    }
  }
  function gv(v) { v = Math.round(v); if (v < 0) { v = 0; } if (v > 255) { v = 255; } return 'rgb(' + v + ',' + v + ',' + v + ')'; }

  for (var sp = 0; sp < 4; sp++) {
    for (var vq = 0; vq < 4; vq++) {
      var ox = vq * 256, oy = sp * 256, cx = ox + 128, cy = oy + 128;
      var seed = sp * 17.3 + vq * 5.7 + 2.1;
      g.save();
      g.beginPath(); g.rect(ox, oy, 256, 256); g.clip();
      g.translate(cx, cy);

      if (sp === 0) {
        /* ---- broadleaf clump: dense overlapping pointed oval leaves, ragged rim ---- */
        twigs(0, 0, seed, 4, 55, 92);
        for (var i = 0; i < 150; i++) {
          var an = rnd1(seed * 31.7 + i * 3.13) * 6.283;
          var rd = Math.pow(rnd1(seed * 17.3 + i * 5.7), 0.52) * 96;
          var lx = Math.cos(an) * rd, ly = Math.sin(an) * rd * 0.96;
          var rot = an + (rnd1(seed * 7.1 + i * 2.7) - 0.5) * 1.5;
          var lw = 11 + rnd1(seed * 3.3 + i * 8.1) * 9, lh = 4.6 + rnd1(seed * 9.9 + i) * 3.0;
          var br = 172 + rnd1(seed * 5.5 + i * 1.9) * 78 - ly * 0.30;
          g.save(); g.translate(lx, ly); g.rotate(rot);
          g.fillStyle = gv(br);
          g.beginPath(); g.moveTo(-lw, 0); g.quadraticCurveTo(0, -lh * 1.9, lw, 0); g.quadraticCurveTo(0, lh * 1.9, -lw, 0); g.fill();
          // midrib
          g.strokeStyle = gv(br * 0.72); g.lineWidth = 1.0; g.beginPath(); g.moveTo(-lw * 0.85, 0); g.lineTo(lw * 0.85, 0); g.stroke();
          g.restore();
        }
        // outer ragged ring
        for (var r2 = 0; r2 < 62; r2++) {
          var ra = rnd1(seed * 23.1 + r2 * 4.71) * 6.283;
          var rr2 = 84 + rnd1(seed * 13.3 + r2 * 2.9) * 34;
          var rlx = Math.cos(ra) * rr2, rly = Math.sin(ra) * rr2 * 0.96;
          var rot2 = ra + (rnd1(seed * 5.9 + r2 * 3.3) - 0.5) * 1.6;
          var rw = 10 + rnd1(seed * 4.1 + r2 * 6.7) * 8, rh = 4.2 + rnd1(seed * 8.3 + r2 * 1.7) * 2.6;
          g.save(); g.translate(rlx, rly); g.rotate(rot2);
          g.fillStyle = gv(206 + rnd1(seed * 6.7 + r2 * 2.3) * 49);
          g.beginPath(); g.moveTo(-rw, 0); g.quadraticCurveTo(0, -rh * 1.9, rw, 0); g.quadraticCurveTo(0, rh * 1.9, -rw, 0); g.fill();
          g.restore();
        }
      } else if (sp === 1) {
        /* ---- ginkgo spray: fan-shaped leaves in two lobes with a central cleft ---- */
        twigs(0, 0, seed, 5, 52, 96);
        for (var gi = 0; gi < 86; gi++) {
          var gan = rnd1(seed * 19.1 + gi * 3.7) * 6.283;
          var grd = Math.pow(rnd1(seed * 11.3 + gi * 4.9), 0.55) * 100;
          var gx = Math.cos(gan) * grd, gy = Math.sin(gan) * grd * 0.94;
          var grot = gan + (rnd1(seed * 6.1 + gi * 2.3) - 0.5) * 1.7;
          var fr = 15 + rnd1(seed * 3.9 + gi * 5.1) * 11;
          var gbri = 204 + rnd1(seed * 8.7 + gi * 1.7) * 51 - gy * 0.22;
          g.save(); g.translate(gx, gy); g.rotate(grot);
          // stem
          g.strokeStyle = gv(gbri * 0.72); g.lineWidth = 1.8; g.beginPath(); g.moveTo(-fr * 0.9, 0); g.lineTo(0, 0); g.stroke();
          // two fan lobes with a narrow cleft
          g.fillStyle = gv(gbri);
          for (var side = -1; side <= 1; side += 2) {
            var a0 = side * 0.07, a1 = side * 0.78;
            g.beginPath(); g.moveTo(0, 0);
            g.arc(0, 0, fr, Math.min(a0, a1), Math.max(a0, a1)); g.closePath(); g.fill();
          }
          // radial veins
          g.strokeStyle = gv(gbri * 0.76); g.lineWidth = 0.9;
          for (var vv = -3; vv <= 3; vv++) { if (vv === 0) { continue; } var va = vv * 0.20; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(va) * fr * 0.9, Math.sin(va) * fr * 0.9); g.stroke(); }
          g.restore();
        }
        for (var gr2 = 0; gr2 < 34; gr2++) {
          var ga2 = rnd1(seed * 27.1 + gr2 * 4.3) * 6.283, gd2 = 86 + rnd1(seed * 12.7 + gr2 * 2.7) * 34;
          var gx2 = Math.cos(ga2) * gd2, gy2 = Math.sin(ga2) * gd2 * 0.94, grot2 = ga2 + (rnd1(seed * 7.7 + gr2) - 0.5) * 1.5;
          var fr2 = 14 + rnd1(seed * 4.7 + gr2 * 3.1) * 10, gb2 = 224 + rnd1(seed * 9.1 + gr2 * 2.3) * 31;
          g.save(); g.translate(gx2, gy2); g.rotate(grot2); g.fillStyle = gv(gb2);
          for (var sd2 = -1; sd2 <= 1; sd2 += 2) { var b0 = sd2 * 0.07, b1 = sd2 * 0.78; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, fr2, Math.min(b0, b1), Math.max(b0, b1)); g.closePath(); g.fill(); }
          g.restore();
        }
      } else if (sp === 2) {
        /* ---- cherry blossom spray: 5-petal flowers + buds + a few bronze-tinged leaves ---- */
        twigs(0, 0, seed, 5, 58, 98);
        // sparse leaves underneath
        for (var li = 0; li < 26; li++) {
          var lan = rnd1(seed * 13.7 + li * 3.1) * 6.283, lrd = Math.pow(rnd1(seed * 7.9 + li * 5.3), 0.6) * 96;
          var llx = Math.cos(lan) * lrd, lly = Math.sin(lan) * lrd * 0.94;
          g.save(); g.translate(llx, lly); g.rotate(lan + (rnd1(seed * 2.7 + li) - 0.5) * 1.4);
          g.fillStyle = gv(120 + rnd1(seed * 5.1 + li * 1.9) * 44);
          g.beginPath(); g.moveTo(-10, 0); g.quadraticCurveTo(0, -5.5, 10, 0); g.quadraticCurveTo(0, 5.5, -10, 0); g.fill();
          g.restore();
        }
        function blossom(bx, by, br, bri, ang0) {
          // five round petals
          for (var p = 0; p < 5; p++) {
            var pa = ang0 + p * 1.2566;
            var px2 = bx + Math.cos(pa) * br * 0.58, py2 = by + Math.sin(pa) * br * 0.58;
            g.fillStyle = gv(bri * (0.86 + 0.14 * Math.cos(pa + 1.2)));
            g.beginPath(); g.ellipse(px2, py2, br * 0.56, br * 0.46, pa, 0, 6.283); g.fill();
          }
          // dark centre + stamen dots
          g.fillStyle = gv(bri * 0.62); g.beginPath(); g.arc(bx, by, br * 0.22, 0, 6.283); g.fill();
          g.fillStyle = gv(110); g.beginPath(); g.arc(bx, by, br * 0.10, 0, 6.283); g.fill();
        }
        var nB = 46 + vq * 4;
        for (var bi = 0; bi < nB; bi++) {
          var ban = rnd1(seed * 21.3 + bi * 3.9) * 6.283, brd = Math.pow(rnd1(seed * 9.7 + bi * 4.7), 0.55) * 94;
          var bx2 = Math.cos(ban) * brd, by2 = Math.sin(ban) * brd * 0.94;
          var brr = 9 + rnd1(seed * 4.1 + bi * 2.3) * 6.5;
          blossom(bx2, by2, brr, 214 + rnd1(seed * 6.3 + bi * 1.1) * 41, rnd1(seed + bi * 7.7) * 6.283);
          if (rnd1(seed * 3.7 + bi * 5.9) < 0.45) {
            var oa = rnd1(seed * 8.1 + bi) * 6.283, od = brr * 1.5;
            blossom(bx2 + Math.cos(oa) * od, by2 + Math.sin(oa) * od, brr * 0.72, 200 + rnd1(seed * 2.9 + bi) * 44, rnd1(seed + bi) * 6.283);
          }
        }
        // rim blossoms: bright fringe
        for (var ci = 0; ci < 22; ci++) {
          var can = rnd1(seed * 25.3 + ci * 4.1) * 6.283, crd = 86 + rnd1(seed * 11.3 + ci * 2.9) * 32;
          blossom(Math.cos(can) * crd, Math.sin(can) * crd * 0.94, 8 + rnd1(seed * 3.3 + ci) * 5.5, 232 + rnd1(seed * 5.7 + ci) * 23, rnd1(seed + ci * 3.1) * 6.283);
        }
      } else {
        /* ---- pine needle tuft: radiating long thin needles in several overlapping tufts ---- */
        g.lineCap = 'round';
        var tufts = 7;
        for (var tu = 0; tu < tufts; tu++) {
          var ta = rnd1(seed * 11.7 + tu * 3.3) * 6.283, tdist = (tu === 0 ? 0 : rnd1(seed * 5.9 + tu * 2.1) * 62);
          var tx = Math.cos(ta) * tdist, ty = Math.sin(ta) * tdist;
          var nN = 44;
          for (var ni = 0; ni < nN; ni++) {
            var na = ni * 6.283 / nN + rnd1(seed + tu * 7.1 + ni) * 0.16;
            var nlen = 36 + rnd1(seed * 4.3 + tu * 2.7 + ni * 1.9) * 30;
            var bend = (rnd1(seed * 8.9 + tu + ni * 3.1) - 0.5) * 0.5;
            var nbri = 150 + rnd1(seed * 6.7 + tu * 1.7 + ni * 2.3) * 86;
            g.strokeStyle = gv(nbri); g.lineWidth = 1.6 + rnd1(seed + ni * 1.3) * 1.1;
            var mx2 = tx + Math.cos(na) * nlen * 0.55 + Math.cos(na + 1.57) * bend * 12;
            var my2 = ty + Math.sin(na) * nlen * 0.55 + Math.sin(na + 1.57) * bend * 12;
            g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo(mx2, my2, tx + Math.cos(na + bend) * nlen, ty + Math.sin(na + bend) * nlen); g.stroke();
          }
          g.fillStyle = gv(104); g.beginPath(); g.arc(tx, ty, 3.6, 0, 6.283); g.fill();
        }
      }
      g.restore();
    }
  }
  var t = cvTex(k.c, true, false);
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  _TEX_LEAF = t; return t;
}
/* dense foliage tile (round 5): opaque overlapping leaves in grey levels, tinted by the canopy vertex colour and
   mapped onto the shrunken interior core blobs so any gap between the leaf cards reads as leafy mass, not a smooth blob */
var _TEX_FOLIAGE = null;
function texFoliage() {
  if (_TEX_FOLIAGE) { return _TEX_FOLIAGE; }
  var S = 128, k = mkCv(S, S), g = k.g;
  g.fillStyle = 'rgb(172,172,172)'; g.fillRect(0, 0, S, S);
  for (var i = 0; i < 520; i++) {
    var lx = rnd1(i * 3.71 + 1.3) * S, ly = rnd1(i * 5.17 + 2.9) * S, rot = rnd1(i * 2.33) * 3.14;
    var lw = 3.8 + rnd1(i * 7.31) * 4.2, lh = 2.2 + rnd1(i * 4.91) * 2.4;
    var br = 186 + Math.floor(rnd1(i * 6.13 + 0.7) * 69);
    if (br > 253) { br = 253; }
    g.fillStyle = 'rgb(' + br + ',' + br + ',' + br + ')';
    for (var ox = -1; ox <= 1; ox++) {
      for (var oy = -1; oy <= 1; oy++) {
        g.save(); g.translate(lx + ox * S, ly + oy * S); g.rotate(rot);
        g.beginPath(); g.ellipse(0, 0, lw, lh, 0, 0, 6.283); g.fill(); g.restore();
      }
    }
  }
  // small dark pockets between leaves for depth
  for (var d = 0; d < 90; d++) {
    g.fillStyle = 'rgba(110,110,110,0.55)';
    g.beginPath(); g.ellipse(rnd1(d * 4.3 + 2) * S, rnd1(d * 6.7 + 5) * S, 1.8, 1.1, rnd1(d * 3.1) * 3.14, 0, 6.283); g.fill();
  }
  var t = cvTex(k.c, true, true); t.anisotropy = 4; _TEX_FOLIAGE = t; return t;
}
function texRoofTile() {
  var k = mkCv(256, 256), g = k.g;
  g.fillStyle = '#d7d7d7'; g.fillRect(0, 0, 256, 256);
  for (var r = 0; r < 8; r++) {
    var y = r * 32;
    g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(0, y, 256, 14);
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, y + 27, 256, 5);
    for (var c2 = 0; c2 < 8; c2++) {
      g.fillStyle = 'rgba(0,0,0,' + (0.06 + rnd1(r * 13 + c2) * 0.12) + ')';
      g.fillRect(c2 * 32 + (r % 2) * 16, y, 30, 27 - 0);
      g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(c2 * 32 + (r % 2) * 16, y, 2, 28);
    }
  }
  return cvTex(k.c, true, true);
}
function texRoofFlat() {
  var k = mkCv(128, 128), g = k.g;
  g.fillStyle = '#cfcfcf'; g.fillRect(0, 0, 128, 128);
  for (var i = 0; i < 1500; i++) {
    var v = rnd1(i * 1.7) < 0.5 ? 255 : 0;
    g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.05 + rnd1(i * 2.3) * 0.08) + ')';
    g.fillRect(rnd1(i * 4.1) * 128, rnd1(i * 6.3) * 128, 1.5, 1.5);
  }
  g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1.5;
  g.strokeRect(0, 0, 128, 128);
  return cvTex(k.c, true, true);
}
function texStone() {
  var k = mkCv(256, 128), g = k.g;
  g.fillStyle = '#d9d4ca'; g.fillRect(0, 0, 256, 128);
  var rows = 4, cols = 8;
  for (var r = 0; r < rows; r++) {
    for (var c2 = 0; c2 < cols; c2++) {
      var h = rnd1(r * 17 + c2 * 3.1);
      var bx = c2 * 32 + (r % 2) * 16 - 8, by = r * 32;
      var v = 214 + h * 38;
      g.fillStyle = 'rgb(' + Math.round(v + 4) + ',' + Math.round(v) + ',' + Math.round(v - 10) + ')';
      g.beginPath();
      var rr = 10 + h * 4;
      g.moveTo(bx + rr, by + 3); g.lineTo(bx + 30 - rr, by + 2 + h * 2);
      g.quadraticCurveTo(bx + 32, by + 15, bx + 29, by + 28); g.lineTo(bx + rr, by + 30);
      g.quadraticCurveTo(bx - 1, by + 16, bx + rr, by + 3); g.fill();
      g.fillStyle = 'rgba(0,0,0,' + (0.04 + h * 0.06) + ')';
      g.fillRect(bx + 4, by + 22, 22, 6);
      g.fillStyle = 'rgba(255,255,255,' + (0.15 + h * 0.12) + ')';
      g.fillRect(bx + 6, by + 5, 16, 3);
    }
  }
  return cvTex(k.c, true, true);
}

/* ---------- round 7: Korean neighbourhood wall materials + plaza / shelter ground details ---------- */
/* painted concrete block wall (256 px = 1.6 m x 1.6 m): 0.8 x 0.4 m blocks, panel joints, rain streaks, splash grime */
var _TEX_WALLC = null;
function texWallConc() {
  if (_TEX_WALLC) { return _TEX_WALLC; }
  var k = mkCv(256, 256), g = k.g;
  g.fillStyle = '#f0ece3'; g.fillRect(0, 0, 256, 256);
  for (var r = 0; r < 4; r++) {
    for (var c = 0; c < 2; c++) {
      var h = rnd1(r * 7.3 + c * 3.1 + 5);
      var v = 232 + Math.round(h * 16);
      g.fillStyle = 'rgb(' + v + ',' + (v - 4) + ',' + (v - 12) + ')';
      g.fillRect(c * 128 + 1, r * 64 + 1, 126, 62);
    }
  }
  // block joints: dark groove + light lip below
  for (var y = 0; y <= 4; y++) {
    g.fillStyle = 'rgba(70,64,54,0.20)'; g.fillRect(0, y * 64 - 1, 256, 2.5);
    g.fillStyle = 'rgba(255,255,255,0.30)'; g.fillRect(0, y * 64 + 2, 256, 1.5);
  }
  for (var x = 0; x <= 2; x++) {
    g.fillStyle = 'rgba(70,64,54,0.17)'; g.fillRect(x * 128 - 1, 0, 2.5, 256);
    g.fillStyle = 'rgba(255,255,255,0.24)'; g.fillRect(x * 128 + 2, 0, 1.5, 256);
  }
  // aggregate grain
  for (var i = 0; i < 1400; i++) {
    var gv = rnd1(i * 1.7 + 11) < 0.5 ? 255 : 30;
    g.fillStyle = 'rgba(' + gv + ',' + gv + ',' + gv + ',' + (0.025 + rnd1(i * 5.3) * 0.05).toFixed(3) + ')';
    var s = 1 + rnd1(i * 3.3) * 2;
    g.fillRect(rnd1(i * 2.1 + 3) * 256, rnd1(i * 6.3 + 7) * 256, s, s * 0.8);
  }
  // rain streaks running down from the top and the joints
  for (var st = 0; st < 9; st++) {
    var sx = rnd1(st * 3.7 + 21) * 256, sw = 5 + rnd1(st * 7.9) * 12, sy = rnd1(st * 2.3) * 60, sl = 90 + rnd1(st * 4.1) * 130;
    var sg = g.createLinearGradient(0, sy, 0, sy + sl);
    sg.addColorStop(0, 'rgba(64,60,52,' + (0.07 + rnd1(st) * 0.06).toFixed(3) + ')');
    sg.addColorStop(0.6, 'rgba(70,66,58,' + (0.035 + rnd1(st * 1.9) * 0.03).toFixed(3) + ')');
    sg.addColorStop(1, 'rgba(72,68,60,0)');
    g.fillStyle = sg; g.fillRect(sx, sy, sw, sl);
  }
  // splash specks and mossy damp dots low on the wall
  for (var sp = 0; sp < 70; sp++) {
    var ey = 190 + rnd1(sp * 4.7) * 66;
    g.fillStyle = 'rgba(56,52,42,' + (0.05 + rnd1(sp * 2.9) * 0.08).toFixed(3) + ')';
    g.beginPath(); g.ellipse(rnd1(sp * 6.1) * 256, ey, 2 + rnd1(sp) * 5, 1.2 + rnd1(sp * 3.3) * 2, 0, 0, 6.283); g.fill();
  }
  var t = cvTex(k.c, true, true); t.anisotropy = 8; _TEX_WALLC = t; return t;
}
/* brick wall (256 px = 1.6 m x 1.6 m): running bond 0.2 x 0.067 m bricks, light neutral so the vertex colour tints them */
var _TEX_WALLB = null;
function texWallBrick() {
  if (_TEX_WALLB) { return _TEX_WALLB; }
  var k = mkCv(256, 256), g = k.g;
  g.fillStyle = '#c4bcb0'; g.fillRect(0, 0, 256, 256);      // mortar
  var rows = 24, cols = 8, bh = 256 / rows, bw = 256 / cols;
  for (var r = 0; r < rows; r++) {
    var off = (r % 2) * bw * 0.5;
    for (var c = -1; c < cols; c++) {
      var h = rnd1(r * 11.7 + c * 4.3 + 7);
      var v = 228 + Math.round(h * 22), w2 = 206 + Math.round(rnd1(r + c * 3.1) * 26);
      g.fillStyle = 'rgb(' + v + ',' + (w2 - 6) + ',' + (w2 - 22) + ')';
      g.fillRect(c * bw + off + 1.4, r * bh + 1.2, bw - 2.8, bh - 2.4);
      if (h > 0.86) { g.fillStyle = 'rgba(90,64,48,0.20)'; g.fillRect(c * bw + off + 1.4, r * bh + 1.2, bw - 2.8, bh - 2.4); }
      g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(c * bw + off + 1.4, r * bh + 1.2, bw - 2.8, 1.6);
    }
  }
  for (var i = 0; i < 900; i++) {
    var gv = rnd1(i * 2.3 + 9) < 0.5 ? 255 : 26;
    g.fillStyle = 'rgba(' + gv + ',' + gv + ',' + gv + ',' + (0.02 + rnd1(i * 4.9) * 0.05).toFixed(3) + ')';
    g.fillRect(rnd1(i * 3.1) * 256, rnd1(i * 7.1) * 256, 1.6, 1.6);
  }
  // a few damp streaks low down
  for (var st = 0; st < 6; st++) {
    var sx = rnd1(st * 5.1 + 31) * 256, sl = 70 + rnd1(st * 2.9) * 90;
    var sg = g.createLinearGradient(0, 256 - sl, 0, 256);
    sg.addColorStop(0, 'rgba(50,42,36,0)'); sg.addColorStop(1, 'rgba(50,42,36,' + (0.10 + rnd1(st) * 0.08).toFixed(3) + ')');
    g.fillStyle = sg; g.fillRect(sx, 256 - sl, 8 + rnd1(st * 3.3) * 10, sl);
  }
  var t = cvTex(k.c, true, true); t.anisotropy = 8; _TEX_WALLB = t; return t;
}
/* soft ground-contact ambient-occlusion strip: solid at u=0 (the wall), transparent at u=1 (alpha ramp) */
var _TEX_AO = null;
function texAO() {
  if (_TEX_AO) { return _TEX_AO; }
  var k = mkCv(16, 16), g = k.g;
  var gr = g.createLinearGradient(0, 0, 16, 0);
  gr.addColorStop(0, 'rgba(0,0,0,0.52)'); gr.addColorStop(0.30, 'rgba(0,0,0,0.30)'); gr.addColorStop(0.68, 'rgba(0,0,0,0.10)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.clearRect(0, 0, 16, 16); g.fillStyle = gr; g.fillRect(0, 0, 16, 16);
  var t = cvTex(k.c, true, false); _TEX_AO = t; return t;
}
/* soft elliptical contact shadow for props, benches, shelters, bus bays */
var _TEX_AOE = null;
function texAOEllipse() {
  if (_TEX_AOE) { return _TEX_AOE; }
  var k = mkCv(64, 64), g = k.g;
  var gr = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.46)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.26)'); gr.addColorStop(0.82, 'rgba(0,0,0,0.08)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.clearRect(0, 0, 64, 64); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  var t = cvTex(k.c, true, false); _TEX_AOE = t; return t;
}
/* plaza granite border band (256x128 px = 2.0 m x 0.5 m): alternating dark / pale setts with joints */
var _TEX_PBAND = null;
function texPlazaBand() {
  if (_TEX_PBAND) { return _TEX_PBAND; }
  var k = mkCv(256, 128), g = k.g;
  for (var c = 0; c < 4; c++) {
    var dark = c % 2 === 0;
    var h = rnd1(c * 7.1 + 3);
    g.fillStyle = dark ? 'rgb(' + (128 + Math.round(h * 10)) + ',' + (124 + Math.round(h * 10)) + ',' + (116 + Math.round(h * 10)) + ')'
      : 'rgb(' + (190 + Math.round(h * 10)) + ',' + (186 + Math.round(h * 10)) + ',' + (176 + Math.round(h * 10)) + ')';
    g.fillRect(c * 64 + 1.5, 1.5, 61, 125);
  }
  g.strokeStyle = 'rgba(52,48,42,0.42)'; g.lineWidth = 3;
  for (var i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, 128); g.stroke(); }
  g.beginPath(); g.moveTo(0, 1); g.lineTo(256, 1); g.moveTo(0, 127); g.lineTo(256, 127); g.stroke();
  for (var d = 0; d < 500; d++) {
    var v = rnd1(d * 1.7 + 5) < 0.5 ? 255 : 30;
    g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.03 + rnd1(d * 3.3) * 0.05).toFixed(3) + ')';
    g.fillRect(rnd1(d * 2.9) * 256, rnd1(d * 6.1) * 128, 2, 2);
  }
  var t = cvTex(k.c, true, true); t.anisotropy = 16; _TEX_PBAND = t; return t;
}
/* yellow tactile paving block (64 px = 0.3 m): 4x4 raised dots */
var _TEX_TACT = null;
function texTactile() {
  if (_TEX_TACT) { return _TEX_TACT; }
  var k = mkCv(64, 64), g = k.g;
  g.fillStyle = '#d9b42a'; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(120,92,16,0.40)'; g.lineWidth = 2; g.strokeRect(1, 1, 62, 62);
  for (var r = 0; r < 4; r++) {
    for (var c = 0; c < 4; c++) {
      var x = 8 + c * 16, y = 8 + r * 16;
      g.fillStyle = 'rgba(120,92,16,0.55)'; g.beginPath(); g.arc(x + 1, y + 1.5, 4.4, 0, 6.283); g.fill();
      g.fillStyle = '#efd05a'; g.beginPath(); g.arc(x, y, 4.0, 0, 6.283); g.fill();
    }
  }
  var t = cvTex(k.c, true, true); _TEX_TACT = t; return t;
}
/* painted bus / taxi bay box for the station forecourt (512x128, transparent background; label = '버스' / '택시') */
var _TEX_BAY = {};
function texBayMark(label) {
  if (_TEX_BAY[label]) { return _TEX_BAY[label]; }
  var k = mkCv(512, 128), g = k.g;
  g.clearRect(0, 0, 512, 128);
  g.strokeStyle = 'rgba(224,198,96,0.92)'; g.lineWidth = 9;
  g.strokeRect(7, 7, 498, 114);
  g.fillStyle = 'rgba(232,208,110,0.95)'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 86px ' + FONT_KR_B;
  g.fillText(label, 256, 68);
  var t = cvTex(k.c, true, false); t.anisotropy = 8; _TEX_BAY[label] = t; return t;
}
/* bus shelter route board (256x384): blue header + generic route-category rows (no invented route numbers) */
var _TEX_RBOARD = null;
function texRouteBoard() {
  if (_TEX_RBOARD) { return _TEX_RBOARD; }
  var k = mkCv(256, 384), g = k.g;
  g.fillStyle = '#eef1f4'; g.fillRect(0, 0, 256, 384);
  g.fillStyle = '#1f5fa6'; g.fillRect(0, 0, 256, 92);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '800 40px ' + FONT_KR_B; g.fillText('버스정류장', 128, 38);
  g.font = '600 18px ' + FONT_KR; g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillText('BUS STOP', 128, 72);
  var cats = [['간선', '#2f6fbf'], ['지선', '#2e8b57'], ['마을', '#d98a2b'], ['급행', '#c9482e']];
  for (var i = 0; i < 4; i++) {
    var y = 110 + i * 66;
    g.fillStyle = '#ffffff'; g.fillRect(14, y, 228, 54);
    g.strokeStyle = '#c8d0da'; g.lineWidth = 2; g.strokeRect(14, y, 228, 54);
    g.fillStyle = cats[i][1]; g.fillRect(22, y + 10, 64, 34);
    g.fillStyle = '#ffffff'; g.font = '800 20px ' + FONT_KR_B; g.fillText(cats[i][0], 54, y + 29);
    g.fillStyle = '#8b96a3';
    for (var l = 0; l < 3; l++) { g.fillRect(96, y + 16 + l * 11, 130 - l * 22, 4); }
  }
  g.fillStyle = '#5d6772'; g.font = '600 15px ' + FONT_KR; g.fillText('아산시 버스 안내', 128, 366);
  var t = cvTex(k.c, true, false); t.anisotropy = 4; _TEX_RBOARD = t; return t;
}

/* ---------- building facades: [kind] = {day, emi, tileW, tileH(m), floors} ---------- */
/* fine wall material grain (stucco / concrete / tile speckle) shared by every facade, drawn in the canvas's sRGB space */
function wallGrain(g, w, h, seed, n) {
  n = n || 1500;
  for (var i = 0; i < n; i++) {
    var v = rnd1(seed + i * 1.7) < 0.5 ? 255 : 26;
    g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.016 + rnd1(seed + i * 5.1) * 0.048).toFixed(3) + ')';
    var s = 1 + rnd1(seed + i * 3.3) * 2.2;
    g.fillRect(rnd1(seed + i * 2.1) * w, rnd1(seed + i * 6.3) * h, s, s * (0.6 + rnd1(seed + i * 7.7) * 0.7));
  }
}
/* weathering: rain streaks running down, ground grime at the bottom edge (canvas bottom = ground level) */
function wallWeather(g, w, h, seed, opt) {
  opt = opt || {};
  var ns = opt.streaks === undefined ? 12 : opt.streaks;
  for (var i = 0; i < ns; i++) {
    var x = rnd1(seed + i * 3.7) * w, sw = (opt.sw || 9) * (0.35 + rnd1(seed + i * 7.9) * 0.9);
    var y0 = rnd1(seed + i * 2.3) * h * 0.45, len = h * (0.2 + rnd1(seed + i * 4.1) * 0.45);
    var gr = g.createLinearGradient(0, y0, 0, y0 + len);
    gr.addColorStop(0, 'rgba(44,46,48,' + (0.07 + rnd1(seed + i) * 0.07).toFixed(3) + ')');
    gr.addColorStop(0.5, 'rgba(58,60,60,' + (0.035 + rnd1(seed + i * 1.9) * 0.03).toFixed(3) + ')');
    gr.addColorStop(1, 'rgba(70,70,70,0)');
    g.fillStyle = gr; g.fillRect(x, y0, sw, len);
  }
  var bh = opt.baseH || Math.round(h * 0.10), grime = opt.grime || 0.13;
  var bg = g.createLinearGradient(0, h - bh, 0, h);
  bg.addColorStop(0, 'rgba(52,48,42,0)');
  bg.addColorStop(0.65, 'rgba(52,48,42,' + grime + ')');
  bg.addColorStop(1, 'rgba(36,34,28,' + (grime + 0.10).toFixed(2) + ')');
  g.fillStyle = bg; g.fillRect(0, h - bh, w, bh);
  for (var s2 = 0; s2 < 90; s2++) {
    g.fillStyle = 'rgba(40,36,30,' + (0.05 + rnd1(seed + s2 * 1.3) * 0.08).toFixed(3) + ')';
    g.fillRect(rnd1(seed + s2 * 3.3) * w, h - bh * (0.15 + rnd1(seed + s2 * 5.7) * 0.95), 2 + rnd1(s2) * 3, 1.5);
  }
}
/* ---------- ROUND 15: 1024 px procedural facades with layered window interiors (glass + back wall + ceiling
   light + curtains / blinds / furniture silhouettes + frame depth) and a matching per-window night interior light
   map; buildFacadeTextures() also bakes tangent-space normal + roughness maps from the day texture so windows are
   glossy sky-reflecting glass and walls stay rough under the standard PBR material. ---------- */

/* day pane: sky reflection glass + depth layers behind it (drawn inside a clip, the caller adds frames on top) */
function facadePaneDay(g, x, y, w, h, seed, pal) {
  var r1 = rnd1(seed * 3.1 + 1.7), r2 = rnd1(seed * 5.3 + 2.9), r3 = rnd1(seed * 7.7 + 0.3), r4 = rnd1(seed * 9.1 + 5.5);
  var gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, pal.g0); gr.addColorStop(0.5, pal.g1); gr.addColorStop(1, pal.g2);
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  // faint interior depth: back wall darker inset, ceiling glow, furniture / curtains / blinds
  var inset = Math.max(1.5, Math.min(w, h) * 0.06);
  g.fillStyle = 'rgba(24,34,46,' + (0.10 + r1 * 0.14).toFixed(3) + ')';
  g.fillRect(x + inset, y + inset, w - inset * 2, h - inset * 2);
  if (r2 < 0.5) {
    var lg = g.createRadialGradient(x + w * (0.28 + r3 * 0.44), y + h * 0.30, 1, x + w * (0.28 + r3 * 0.44), y + h * 0.46, h * 0.85);
    lg.addColorStop(0, 'rgba(255,238,204,' + (0.20 + r1 * 0.20).toFixed(3) + ')'); lg.addColorStop(1, 'rgba(255,238,204,0)');
    g.fillStyle = lg; g.fillRect(x, y, w, h);
  }
  var mode = Math.floor(r4 * 4);
  if (mode === 0) {           // side curtains
    var cw = w * (0.16 + r1 * 0.16);
    g.fillStyle = 'rgba(232,226,214,' + (0.26 + r2 * 0.24).toFixed(3) + ')';
    g.fillRect(x, y, cw, h); g.fillRect(x + w - cw, y, cw, h);
    g.fillStyle = 'rgba(40,44,50,0.16)';
    for (var k = 1; k < 4; k++) { g.fillRect(x + cw * k / 4, y, 1.2, h); g.fillRect(x + w - cw + cw * k / 4, y, 1.2, h); }
  } else if (mode === 1) {    // partially lowered blinds
    var bh = h * (0.26 + r1 * 0.36);
    g.fillStyle = 'rgba(236,232,224,' + (0.30 + r2 * 0.22).toFixed(3) + ')';
    g.fillRect(x, y, w, bh);
    g.fillStyle = 'rgba(70,72,76,0.28)';
    for (var yy = y + 2; yy < y + bh; yy += 3.6) { g.fillRect(x, yy, w, 1.1); }
  } else if (mode === 2) {    // vertical blinds
    g.fillStyle = 'rgba(224,222,216,' + (0.26 + r2 * 0.20).toFixed(3) + ')';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(64,72,82,0.22)';
    for (var xx = x + 3; xx < x + w; xx += 6.5) { g.fillRect(xx, y, 1.5, h); }
  }
  if (mode === 3 || r1 > 0.55) {   // furniture / plant silhouettes along the bottom
    g.fillStyle = 'rgba(16,22,30,' + (0.20 + r2 * 0.20).toFixed(3) + ')';
    var fw = w * (0.26 + r3 * 0.30), fh = h * (0.14 + r1 * 0.20);
    g.fillRect(x + w * (r2 < 0.5 ? 0.08 : 0.92) - fw * (r2 < 0.5 ? 0 : 1), y + h - fh, fw, fh);
    if (r4 > 0.6) { g.fillRect(x + w * 0.55, y + h - fh * 1.5, 1.6, fh * 1.5); g.beginPath(); g.arc(x + w * 0.55, y + h - fh * 1.6, fh * 0.42, 0, 6.283); g.fill(); }
  }
  // recessed reveal: inner shadow along the top and one side, light bounce at the bottom, diagonal sky streak
  g.fillStyle = 'rgba(8,14,22,0.40)'; g.fillRect(x, y, w, Math.max(2.5, h * 0.10));
  g.fillStyle = 'rgba(8,14,22,0.20)'; g.fillRect(x, y, Math.max(1.5, w * 0.06), h);
  g.fillStyle = 'rgba(210,228,244,0.16)'; g.fillRect(x, y + h - Math.max(1.5, h * 0.04), w, Math.max(1.5, h * 0.04));
  g.fillStyle = 'rgba(230,242,255,' + (0.12 + r1 * 0.11).toFixed(3) + ')';
  g.beginPath(); g.moveTo(x + w * 0.10, y + h); g.lineTo(x + w * 0.40, y); g.lineTo(x + w * 0.58, y); g.lineTo(x + w * 0.28, y + h); g.closePath(); g.fill();
  g.restore();
}

/* night pane: warm / cool / TV-blue interior glow with curtain, blind, sill and figure silhouettes */
function facadePaneNight(g, x, y, w, h, seed, litP) {
  var r1 = rnd1(seed * 3.7 + 0.9), r2 = rnd1(seed * 5.9 + 2.1), r3 = rnd1(seed * 8.3 + 4.7), r4 = rnd1(seed * 4.3 + 7.9);
  if (r4 > litP) { return; }
  var col, col2;
  if (r3 < 0.58) { col = [255, 212, 148]; col2 = [255, 184, 108]; }
  else if (r3 < 0.82) { col = [255, 240, 214]; col2 = [250, 222, 176]; }
  else { col = [148, 190, 255]; col2 = [84, 122, 214]; }
  var br = 0.62 + r2 * 0.38;
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  var gg = g.createLinearGradient(0, y, 0, y + h);
  gg.addColorStop(0, 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',' + br.toFixed(3) + ')');
  gg.addColorStop(1, 'rgba(' + col2[0] + ',' + col2[1] + ',' + col2[2] + ',' + (br * 0.70).toFixed(3) + ')');
  g.fillStyle = gg; g.fillRect(x, y, w, h);
  var mode = Math.floor(r2 * 4);
  if (mode === 0) {
    var cw = w * (0.18 + r3 * 0.20);
    g.fillStyle = 'rgba(18,12,6,0.66)'; g.fillRect(x, y, cw, h); g.fillRect(x + w - cw, y, cw, h);
  } else if (mode === 1) {
    var bh = h * (0.24 + r1 * 0.36);
    g.fillStyle = 'rgba(14,9,4,0.58)'; g.fillRect(x, y, w, bh);
    g.fillStyle = 'rgba(14,9,4,0.24)';
    for (var yy = y + 2; yy < y + bh; yy += 3.6) { g.fillRect(x, yy, w, 1.2); }
  } else if (mode === 2) {
    g.fillStyle = 'rgba(10,7,3,0.42)';
    g.fillRect(x + w * (0.22 + r1 * 0.4), y + h * 0.34, w * 0.13, h * 0.66);
  } else if (mode === 3) {
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + w * 0.14, y + h * 0.12, w * 0.72, h * 0.30);   // ceiling panel / lamp glow
  }
  g.fillStyle = 'rgba(0,0,0,0.44)'; g.fillRect(x, y + h * 0.86, w, h * 0.14);
  g.restore();
}

function facadeOffice(night, v) {
  // 1024x1024 = 12 m x 12 m (4 storeys): precast panel curtain wall, ribbon windows split into 8 panes per bay
  v = v | 0;
  var k = mkCv(1024, 1024), g = k.g; g.scale(2, 2);
  if (!night) {
    g.fillStyle = v === 0 ? '#f1f0ed' : '#e7e4df'; g.fillRect(0, 0, 512, 512);
    wallGrain(g, 512, 512, 11 + v * 7, 2100);
    // precast panel joints (vertical every 4 m, horizontal at each floor slab)
    g.fillStyle = 'rgba(0,0,0,0.075)';
    for (var pj = 1; pj < 4; pj++) { g.fillRect(pj * 128 - 1, 0, 2, 512); }
    for (var pj2 = 0; pj2 < 4; pj2++) { g.fillRect(0, pj2 * 128, 512, 2); }
    g.fillStyle = 'rgba(255,255,255,0.30)';
    for (var pj3 = 0; pj3 < 4; pj3++) { g.fillRect(0, pj3 * 128 + 2, 512, 1); }
    var palT = v === 0 ? { g0: '#a9bdd1', g1: '#7e94ac', g2: '#5d7188' } : { g0: '#9db3c9', g1: '#728aa2', g2: '#52687e' };
    for (var fl = 0; fl < 4; fl++) {
      var y0 = 512 - (fl + 1) * 128;
      g.fillStyle = v === 0 ? 'rgba(0,0,0,0.05)' : 'rgba(0,0,0,0.09)'; g.fillRect(0, y0 + 96, 512, 32);
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, y0 + 95, 512, 3);
      // 8 panes per 12 m bay (1.5 m each)
      for (var p = 0; p < 8; p++) {
        var px = p * 64 + 3, pw = 58;
        facadePaneDay(g, px, y0 + 31, pw, 65, fl * 31.7 + p * 7.3 + v * 19.1, palT);
      }
      // mullions + rails over the panes
      g.fillStyle = v === 0 ? '#3d454f' : '#343b44';
      for (var mx = 0; mx <= 8; mx++) { g.fillRect(mx * 64 - 2.5, y0 + 29, 5.5, 70); }
      g.fillRect(0, y0 + 28, 512, 4.5); g.fillRect(0, y0 + 94, 512, 4.5);
      // projecting sill + shadows
      g.fillStyle = v === 0 ? '#f8f7f4' : '#efede8'; g.fillRect(0, y0 + 94, 512, 6);
      g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(0, y0 + 100, 512, 6);
      g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, y0 + 24, 512, 5);
    }
    wallWeather(g, 512, 512, 29 + v * 5, { streaks: 16, baseH: 52, grime: 0.11 });
  } else {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
    for (var fl2 = 0; fl2 < 4; fl2++) {
      var y1 = 512 - (fl2 + 1) * 128;
      for (var p2 = 0; p2 < 8; p2++) {
        facadePaneNight(g, p2 * 64 + 3, y1 + 31, 58, 65, fl2 * 13.7 + p2 * 5.1 + 3 + v * 23.1, v === 0 ? 0.52 : 0.42);
      }
    }
  }
  return k.c;
}
function facadeApt(night, v) {
  // 1024x1024 = 12 m x 12 m: Korean slab apartment — balcony glazing + railing band
  v = v | 0;
  var k = mkCv(1024, 1024), g = k.g; g.scale(2, 2);
  if (!night) {
    g.fillStyle = v === 0 ? '#f2f0eb' : '#ebe8e2'; g.fillRect(0, 0, 512, 512);
    wallGrain(g, 512, 512, 41 + v * 9, 1900);
    // small balcony-wall tiles: fine 32 px courses
    g.fillStyle = 'rgba(0,0,0,0.035)';
    for (var tl = 0; tl < 16; tl++) { g.fillRect(0, tl * 32, 512, 1.5); }
    for (var tlv = 0; tlv < 8; tlv++) { g.fillRect(tlv * 64, 0, 1.5, 512); }
    var palT = v === 0 ? { g0: '#abc0d2', g1: '#8299ae', g2: '#65798f' } : { g0: '#b8c8d6', g1: '#8ea3b6', g2: '#708497' };
    for (var fl = 0; fl < 4; fl++) {
      var y0 = 512 - (fl + 1) * 128;
      if (v === 0) { g.fillStyle = 'rgba(0,0,0,0.07)'; g.fillRect(0, y0, 256, 128); }
      else { g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(0, y0, 170, 128); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(342, y0, 170, 128); }
      // two wide balcony glazing units, each split into 3 sliding panes
      for (var u = 0; u < 2; u++) {
        var ux0 = u === 0 ? 18 : 274;
        for (var sp = 0; sp < 3; sp++) {
          var pw2 = 72;
          facadePaneDay(g, ux0 + sp * 74 + (sp ? 1 : 0), y0 + 24, 72, 62, fl * 17.3 + u * 31.1 + sp * 6.7 + v * 13.3, palT);
        }
        // sliding door frames
        g.fillStyle = '#5c6672';
        g.fillRect(ux0, y0 + 22, 220, 4); g.fillRect(ux0, y0 + 84, 220, 5);
        for (var b = 0; b < 4; b++) { g.fillRect(ux0 + b * 73 - 1.5, y0 + 24, 4, 62); }
      }
      // balcony rail + bars in front of the glass
      g.fillStyle = 'rgba(232,236,240,0.50)';
      g.fillRect(18, y0 + 56, 220, 3.5); g.fillRect(274, y0 + 56, 220, 3.5);
      g.fillStyle = '#c7ccd2';
      for (var b2 = 0; b2 < 10; b2++) { g.fillRect(24 + b2 * 23, y0 + 24, 3, 62); g.fillRect(280 + b2 * 23, y0 + 24, 3, 62); }
      g.fillStyle = '#717985'; g.fillRect(16, y0 + 22, 224, 4); g.fillRect(16, y0 + 84, 224, 5); g.fillRect(272, y0 + 22, 224, 4); g.fillRect(272, y0 + 84, 224, 5);
      // balcony slab shadow under the rail + outer slab lip highlight
      g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(14, y0 + 89, 228, 7); g.fillRect(270, y0 + 89, 228, 7);
      g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(16, y0 + 84, 224, 2); g.fillRect(272, y0 + 84, 224, 2);
      g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(0, y0, 512, 6);
      g.fillRect(124, y0 + 22, 5, 64); g.fillRect(380, y0 + 22, 5, 64);
      g.fillStyle = 'rgba(0,0,0,0.05)'; g.fillRect(0, y0 + 122, 512, 4);
      // dirt / rain wash running down from the slab lip
      for (var ws = 0; ws < 3; ws++) {
        var wxs = rnd1(fl * 7.3 + ws * 3.1 + v * 5.7) * 460 + 16;
        var wg = g.createLinearGradient(0, y0 + 96, 0, y0 + 128);
        wg.addColorStop(0, 'rgba(40,42,44,0.16)'); wg.addColorStop(1, 'rgba(40,42,44,0)');
        g.fillStyle = wg; g.fillRect(wxs, y0 + 96, 6 + rnd1(ws + fl) * 10, 32);
      }
    }
    wallWeather(g, 512, 512, 57 + v * 5, { streaks: 10, baseH: 48, grime: 0.12 });
  } else {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
    for (var fl2 = 0; fl2 < 4; fl2++) {
      var y1 = 512 - (fl2 + 1) * 128;
      for (var u2 = 0; u2 < 2; u2++) {
        var ux1 = u2 === 0 ? 18 : 274;
        for (var sp2 = 0; sp2 < 3; sp2++) {
          facadePaneNight(g, ux1 + sp2 * 74, y1 + 24, 72, 62, fl2 * 7.1 + u2 * 19.3 + sp2 * 4.7 + 1 + v * 9.7, v === 0 ? 0.40 : 0.48);
        }
        // rail bars silhouette over the lit glass
        g.fillStyle = 'rgba(0,0,0,0.72)';
        g.fillRect(ux1, y1 + 86, 220, 12);
        for (var b3 = 0; b3 < 10; b3++) { g.fillRect(ux1 + 6 + b3 * 23, y1 + 24, 3, 64); }
      }
    }
  }
  return k.c;
}
function facadeHouse(night, v) {
  // 1024x1024 = 8 m wide x 6 m tall (2 storeys): stucco or brick wall, two windows per storey
  v = v | 0;
  var k = mkCv(1024, 1024), g = k.g; g.scale(2, 2);
  if (!night) {
    g.fillStyle = v === 0 ? '#f6f4ef' : '#efece5'; g.fillRect(0, 0, 512, 512);
    if (v === 1) {
      // brick courses (16 px rows, staggered joints, per-brick tone)
      for (var brw = 0; brw < 32; brw++) {
        g.fillStyle = 'rgba(0,0,0,0.055)'; g.fillRect(0, brw * 16, 512, 1.5);
        for (var bc = 0; bc < 16; bc++) {
          var bh2 = rnd1(brw * 13.1 + bc * 3.7 + 5.1);
          g.fillStyle = bh2 < 0.52 ? 'rgba(120,78,56,' + (0.05 + bh2 * 0.10).toFixed(3) + ')' : 'rgba(255,250,240,' + (0.02 + bh2 * 0.08).toFixed(3) + ')';
          g.fillRect(bc * 32 + (brw % 2) * 16, brw * 16, 30, 14.5);
          g.fillStyle = 'rgba(0,0,0,0.05)'; g.fillRect(bc * 32 + (brw % 2) * 16, brw * 16, 1.5, 16);
        }
      }
    } else {
      // stucco trowel marks
      for (var tm = 0; tm < 90; tm++) {
        g.strokeStyle = 'rgba(' + (rnd1(tm * 2.1) < 0.5 ? '255,255,255' : '40,38,34') + ',' + (0.02 + rnd1(tm * 3.3) * 0.03).toFixed(3) + ')';
        g.lineWidth = 1 + rnd1(tm) * 2;
        var sx0 = rnd1(tm * 5.1) * 512, sy0 = rnd1(tm * 7.3) * 512;
        g.beginPath(); g.moveTo(sx0, sy0); g.lineTo(sx0 + 14 + rnd1(tm * 1.7) * 26, sy0 + (rnd1(tm * 2.9) - 0.5) * 10); g.stroke();
      }
    }
    for (var i = 0; i < 1700; i++) { g.fillStyle = 'rgba(0,0,0,' + (0.015 + rnd1(i + v * 77) * 0.03) + ')'; g.fillRect(rnd1(i * 2.1 + v * 9) * 512, rnd1(i * 5.7 + v * 3) * 512, 3, 2); }
    var palT = v === 0 ? { g0: '#a7bacb', g1: '#7d92a9', g2: '#5c7087' } : { g0: '#b0c0aa', g1: '#83987e', g2: '#62786a' };
    for (var fl = 0; fl < 2; fl++) {
      var y0 = 512 - (fl + 1) * 256;
      g.fillStyle = 'rgba(0,0,0,0.028)'; g.fillRect(0, y0 + 248, 512, 4);
      // eave shadow across the top of the wall storey
      var eg = g.createLinearGradient(0, y0, 0, y0 + 34); eg.addColorStop(0, 'rgba(0,0,0,0.20)'); eg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = eg; g.fillRect(0, y0, 512, 34);
      for (var w = 0; w < 2; w++) {
        var wx = 70 + w * 256 + (v === 1 ? (w === 0 ? 16 : -16) : 0), wy = y0 + 76;
        g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(wx - 12, wy - 8, 144, 125);
        g.fillStyle = v === 0 ? '#d9d6cf' : '#c9c3b8'; g.fillRect(wx - 10, wy + 104, 140, 12);
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(wx - 10, wy + 116, 140, 8);
        g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(wx - 10, wy + 104, 140, 3);
        // two sliding sashes as separate panes with their own interior
        facadePaneDay(g, wx + 2, wy + 2, 57, 106, fl * 11.3 + w * 17.7 + v * 5.1 + 1, palT);
        facadePaneDay(g, wx + 61, wy + 2, 57, 106, fl * 13.7 + w * 23.1 + v * 7.9 + 4, palT);
        g.fillStyle = '#e9e7e2'; g.fillRect(wx + 57, wy, 6, 110); g.fillRect(wx, wy + 52, 120, 5);
        g.strokeStyle = v === 0 ? '#c8c6c0' : '#b3aea4'; g.lineWidth = 5; g.strokeRect(wx, wy, 120, 110);
      }
    }
    wallWeather(g, 512, 512, 71 + v * 5, { streaks: 10, baseH: 56, grime: 0.13 });
  } else {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
    for (var fl2 = 0; fl2 < 2; fl2++) {
      var y1 = 512 - (fl2 + 1) * 256;
      for (var w2 = 0; w2 < 2; w2++) {
        var wx2 = 70 + w2 * 256 + (v === 1 ? (w2 === 0 ? 16 : -16) : 0);
        facadePaneNight(g, wx2 + 2, y1 + 78, 57, 106, fl2 * 5.3 + w2 * 8.9 + 4 + v * 11.1, 0.44);
        facadePaneNight(g, wx2 + 61, y1 + 78, 57, 106, fl2 * 6.7 + w2 * 8.3 + 9 + v * 11.1, 0.44);
      }
    }
  }
  return k.c;
}
function facadePlain(night, v) {
  // 1024x1024 = 12 m x 12 m: exposed-concrete panels with plain square windows (3 vs 4 per bay)
  v = v | 0;
  var k = mkCv(1024, 1024), g = k.g; g.scale(2, 2);
  if (!night) {
    g.fillStyle = v === 0 ? '#f0efec' : '#e7e4df'; g.fillRect(0, 0, 512, 512);
    wallGrain(g, 512, 512, 83 + v * 9, 2100);
    // board-marked concrete tie holes + subtle formwork lines
    for (var th = 0; th < 24; th++) {
      g.fillStyle = 'rgba(0,0,0,0.10)';
      g.beginPath(); g.arc(16 + (th % 6) * 96, 20 + Math.floor(th / 6) * 122, 2.2, 0, 6.283); g.fill();
    }
    g.strokeStyle = 'rgba(0,0,0,0.07)'; g.lineWidth = 2;
    for (var l = 0; l <= 4; l++) { g.beginPath(); g.moveTo(l * 128, 0); g.lineTo(l * 128, 512); g.stroke(); }
    for (var l2 = 0; l2 <= 4; l2++) { g.beginPath(); g.moveTo(0, l2 * 128); g.lineTo(512, l2 * 128); g.stroke(); }
    var palT = v === 0 ? { g0: '#afc0d0', g1: '#7f93a8', g2: '#5f7389' } : { g0: '#a3b6ae', g1: '#75897f', g2: '#586c64' };
    var nW = v === 0 ? 3 : 4, wW = v === 0 ? 92 : 68, step = 512 / nW;
    for (var fl = 0; fl < 4; fl++) {
      var y0 = 512 - (fl + 1) * 128;
      g.fillStyle = 'rgba(0,0,0,0.03)'; g.fillRect(0, y0 + 124, 512, 3);
      for (var w = 0; w < nW; w++) {
        var wx = (step - wW) / 2 + w * step, wy = y0 + 42;
        facadePaneDay(g, wx + 1, wy + 1, wW - 2, 60, fl * 23.3 + w * 13.1 + v * 7.3 + 2, palT);
        g.fillStyle = '#dfe0e1'; g.fillRect(wx + wW / 2 - 2, wy, 4, 62);
        g.strokeStyle = '#dfe0e1'; g.lineWidth = 4; g.strokeRect(wx, wy, wW, 62);
        g.fillStyle = v === 0 ? '#f6f5f2' : '#efede8'; g.fillRect(wx - 6, wy + 62, wW + 12, 6);
        g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(wx - 6, wy + 68, wW + 12, 6);
        g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(wx, wy - 4, wW, 4);
      }
    }
    wallWeather(g, 512, 512, 97 + v * 5, { streaks: 15, baseH: 50, grime: 0.12 });
  } else {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
    var nW2 = v === 0 ? 3 : 4, wW2 = v === 0 ? 92 : 68, step2 = 512 / nW2;
    for (var fl2 = 0; fl2 < 4; fl2++) {
      var y1 = 512 - (fl2 + 1) * 128;
      for (var w2 = 0; w2 < nW2; w2++) {
        facadePaneNight(g, (step2 - wW2) / 2 + w2 * step2 + 1, y1 + 43, wW2 - 2, 60, fl2 * 3.7 + w2 * 6.1 + 2 + v * 8.9, 0.48);
      }
    }
  }
  return k.c;
}
function facadeShop(night, v) {
  // 1024x512 = 12 m wide x 3.4 m tall: ground-floor glass curtain wall shopfronts (4 bays) with layered interiors
  v = v | 0;
  var k = mkCv(1024, 512), g = k.g; g.scale(2, 2);
  if (!night) {
    g.fillStyle = v === 0 ? '#efede8' : '#e7e3dc'; g.fillRect(0, 0, 512, 256);
    var palT = v === 0 ? { g0: '#b6c8d8', g1: '#8fa5ba', g2: '#6a7f95' } : { g0: '#bfcdc4', g1: '#93a698', g2: '#6c7f72' };
    for (var bay = 0; bay < 4; bay++) {
      var x0 = bay * 128;
      g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(x0, 0, 10, 256);
      var gy0 = 256 - 2.55 * 75.3, gy1 = 256 - 0.35 * 75.3;
      // three glass panes per bay, each with interior layers (warm shop interior + shelves)
      for (var sp = 0; sp < 3; sp++) {
        facadePaneDay(g, x0 + 14 + sp * 34, gy0 + 2, 33, gy1 - gy0 - 3, bay * 31.7 + sp * 9.3 + v * 17.3 + 1, palT);
      }
      // shop interior depth: shelves + counter silhouettes + warm glow
      var hv = rnd1(bay * 7.7 + 1 + v * 17.3);
      g.save(); g.beginPath(); g.rect(x0 + 14, gy0 + 4, 100, gy1 - gy0 - 8); g.clip();
      g.fillStyle = 'rgba(20,14,8,0.30)';
      for (var sh = 0; sh < 3; sh++) { g.fillRect(x0 + 30, gy0 + 34 + sh * 22, 70, 4); }
      for (var it = 0; it < 12; it++) {
        g.fillStyle = 'rgba(30,24,18,' + (0.18 + rnd1(bay * 3.1 + it * 2.7 + v) * 0.22).toFixed(3) + ')';
        var iw = 4 + rnd1(bay + it * 5.3) * 8;
        g.fillRect(x0 + 32 + (it % 6) * 11, gy0 + 34 + Math.floor(it / 6) * 22 - iw * 0.6, iw, iw * 0.6);
      }
      g.fillStyle = 'rgba(255,238,206,' + (0.16 + hv * 0.18).toFixed(3) + ')'; g.fillRect(x0 + 20, gy0 + 12, 88, 26);
      g.restore();
      // top frame shadow under the fascia
      g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x0 + 12, gy0, 104, 7);
      g.fillStyle = 'rgba(40,32,28,0.25)'; g.fillRect(x0 + 16, gy1 - 24, 96, 24);
      // door leaf (glass door with dark frame + handle) in every bay, side varies by variant
      var doorLeft = v === 0 ? (bay % 2 === 0) : (bay % 2 === 1);
      var dx0 = doorLeft ? x0 + 14 : x0 + 78, dw = 32;
      g.fillStyle = 'rgba(30,36,42,0.55)'; g.fillRect(dx0, gy0 + 8, dw, gy1 - gy0 - 8);
      g.fillStyle = 'rgba(180,200,215,0.35)'; g.fillRect(dx0 + 3, gy0 + 14, dw - 6, gy1 - gy0 - 30);
      g.fillStyle = '#d8dde2'; g.fillRect(dx0 + (doorLeft ? dw - 6 : 3), gy0 + 92, 3, 16);
      g.fillStyle = '#4c535c';
      g.fillRect(x0 + 12, gy0, 104, 4); g.fillRect(x0 + 60, gy0, 4, gy1 - gy0); g.fillRect(x0 + 12, gy0, 4, gy1 - gy0); g.fillRect(x0 + 112, gy0, 4, gy1 - gy0);
      g.fillStyle = '#8c8a86'; g.fillRect(x0 + 10, gy1, 110, 256 - gy1);
      // awning strip above glass (variant 1 leaves every other bay without an awning)
      if (v === 0 || bay % 2 === 0) {
        g.fillStyle = ['#b23b32', '#2e6a4b', '#2b5a8c', '#b7872c'][Math.floor(hv * 4) % 4];
        g.fillRect(x0 + 12, gy0 - 14, 104, 10);
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x0 + 12, gy0 - 4, 104, 5);
      }
    }
    // pavement splash + grime along the shop plinth
    wallWeather(g, 512, 256, 113 + v * 5, { streaks: 12, baseH: 26, grime: 0.12 });
  } else {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 256);
    for (var bay2 = 0; bay2 < 4; bay2++) {
      var x1 = bay2 * 128;
      var gy0b = 256 - 2.55 * 75.3, gy1b = 256 - 0.35 * 75.3;
      for (var sp2 = 0; sp2 < 3; sp2++) {
        facadePaneNight(g, x1 + 14 + sp2 * 34, gy0b + 2, 33, gy1b - gy0b - 3, bay2 * 3.3 + sp2 * 5.7 + 9 + v * 5.3, v === 0 ? 0.74 : 0.62);
      }
      // shelves silhouette over lit interior + dark centre divider
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(x1 + 60, gy0b, 4, gy1b - gy0b);
      for (var sh2 = 0; sh2 < 3; sh2++) { g.fillRect(x1 + 28, gy0b + 40 + sh2 * 22, 76, 3); }
    }
  }
  return k.c;
}

var FACADES = null;
var FACADE_VARIANTS = 2;
/* bake 256px tangent-space normal + roughness maps from the day facade canvas (glass = smooth, wall = rough) */
function facadeNormalRough(dayCanvas) {
  var S = 256, tmp = mkCv(S, S), tg = tmp.g;
  tg.drawImage(dayCanvas, 0, 0, S, S);
  var img = tg.getImageData(0, 0, S, S).data;
  var hgt = new Float32Array(S * S), glass = new Float32Array(S * S);
  for (var i = 0; i < S * S; i++) {
    var r = img[i * 4], gg = img[i * 4 + 1], b = img[i * 4 + 2];
    var lum = (0.299 * r + 0.587 * gg + 0.114 * b) / 255;
    hgt[i] = lum;
    glass[i] = (b - r > 8 && b > 90 && lum < 0.84) ? 1 : 0;   // bluish glass panes
  }
  var nk = mkCv(S, S), ng = nk.g, nimg = ng.createImageData(S, S), nd = nimg.data;
  var rk = mkCv(S, S), rg = rk.g, rimg = rg.createImageData(S, S), rd = rimg.data;
  function H(x, y) { x = (x + S) % S; y = (y + S) % S; return hgt[y * S + x]; }
  function G(x, y) { x = (x + S) % S; y = (y + S) % S; return glass[y * S + x]; }
  for (var y = 0; y < S; y++) {
    for (var x = 0; x < S; x++) {
      var i2 = y * S + x;
      var gx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x - 1, y) + H(x - 1, y + 1));
      var gy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x, y - 1) + H(x + 1, y - 1));
      var nx = -gx * 2.0, ny = gy * 2.0, nz = 1;
      var il = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nd[i2 * 4] = Math.round((nx * il * 0.5 + 0.5) * 255); nd[i2 * 4 + 1] = Math.round((ny * il * 0.5 + 0.5) * 255); nd[i2 * 4 + 2] = Math.round((nz * il * 0.5 + 0.5) * 255); nd[i2 * 4 + 3] = 255;
      var gf = 0;
      for (var dy = -1; dy <= 1; dy++) { for (var dx = -1; dx <= 1; dx++) { gf += G(x + dx, y + dy); } }
      gf /= 9;
      var rv = 0.90 * (1 - gf) + 0.10 * gf;
      var r8 = Math.round(Math.max(0, Math.min(1, rv)) * 255);
      rd[i2 * 4] = r8; rd[i2 * 4 + 1] = r8; rd[i2 * 4 + 2] = r8; rd[i2 * 4 + 3] = 255;
    }
  }
  ng.putImageData(nimg, 0, 0); rg.putImageData(rimg, 0, 0);
  var nt = new THREE.CanvasTexture(nk.c); nt.wrapS = nt.wrapT = THREE.RepeatWrapping; nt.anisotropy = 4;
  var rt = new THREE.CanvasTexture(rk.c); rt.wrapS = rt.wrapT = THREE.RepeatWrapping; rt.anisotropy = 4;
  return { nrm: nt, rgh: rt };
}
function buildFacadeTextures() {
  if (FACADES) { return FACADES; }
  var defs = [
    ['office', facadeOffice, 12, 12, 4],
    ['apt', facadeApt, 12, 12, 4],
    ['house', facadeHouse, 8, 6, 2],
    ['plain', facadePlain, 12, 12, 4],
    ['shop', facadeShop, 12, 3.4, 1]
  ];
  FACADES = {};
  for (var i = 0; i < defs.length; i++) {
    var d = defs[i];
    var day = [], emi = [], nrm = [], rgh = [];
    for (var v = 0; v < FACADE_VARIANTS; v++) {
      var dc = d[1](false, v), ec = d[1](true, v);
      var dt = cvTex(dc, true, true); dt.anisotropy = 8;
      day.push(dt);
      emi.push(cvTex(ec, true, true));
      var nr = facadeNormalRough(dc);
      nrm.push(nr.nrm); rgh.push(nr.rgh);
    }
    FACADES[d[0]] = { day: day, emi: emi, nrm: nrm, rgh: rgh, tileW: d[2], tileH: d[3], floors: d[4] };
  }
  return FACADES;
}

/* ---------- generic effect textures ---------- */
function texGlow() {
  var k = mkCv(128, 128), g = k.g;
  var gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.10, 'rgba(255,252,240,0.96)');
  gr.addColorStop(0.22, 'rgba(255,246,224,0.66)'); gr.addColorStop(0.42, 'rgba(255,240,210,0.22)');
  gr.addColorStop(0.7, 'rgba(255,236,204,0.06)'); gr.addColorStop(1, 'rgba(255,235,200,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return cvTex(k.c, true, false);
}
function texSunRays() {
  // sun burst billboard: soft halo plus angular rays that only reach a short distance from the sun (no sky-crossing bands)
  var S = 256, k = mkCv(S, S), g = k.g, c = S / 2;
  g.save(); g.translate(c, c);
  for (var i = 0; i < 44; i++) {
    var a0 = (i / 44) * Math.PI * 2 + rnd1(i * 3.3) * 0.09;
    var wdt = 0.010 + rnd1(i * 1.7) * 0.030;
    var len = 0.35 + rnd1(i * 5.1) * 0.55;
    var al = 0.04 + rnd1(i * 7.7) * 0.11;
    var rg = g.createRadialGradient(0, 0, 0, 0, 0, c * len);
    rg.addColorStop(0, 'rgba(255,248,228,' + al + ')');
    rg.addColorStop(0.5, 'rgba(255,244,218,' + (al * 0.55) + ')');
    rg.addColorStop(1, 'rgba(255,240,210,0)');
    g.fillStyle = rg;
    g.beginPath(); g.moveTo(0, 0);
    g.lineTo(Math.cos(a0 - wdt) * c * len, Math.sin(a0 - wdt) * c * len);
    g.lineTo(Math.cos(a0 + wdt) * c * len, Math.sin(a0 + wdt) * c * len);
    g.closePath(); g.fill();
  }
  g.restore();
  var gr = g.createRadialGradient(c, c, 0, c, c, c);
  gr.addColorStop(0, 'rgba(255,252,242,1)'); gr.addColorStop(0.08, 'rgba(255,246,224,0.88)');
  gr.addColorStop(0.24, 'rgba(255,240,206,0.26)'); gr.addColorStop(0.55, 'rgba(255,236,200,0.07)'); gr.addColorStop(1, 'rgba(255,235,200,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  return cvTex(k.c, true, false);
}
function texStationSign() {
  // big rooftop name board of 온양온천역 (blue panel, white Hangul — same convention as the 6-round label)
  var k = mkCv(1024, 256), g = k.g;
  g.fillStyle = '#2f6fbf'; g.fillRect(0, 0, 1024, 256);
  g.strokeStyle = '#ffffff'; g.lineWidth = 10; g.strokeRect(10, 10, 1004, 236);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '800 152px ' + FONT_KR_B; g.fillText('온양온천역', 512, 102);
  g.font = '700 44px ' + FONT_KR; g.fillStyle = '#dbe8fb'; g.fillText('ONYANG STATION', 512, 208);
  return cvTex(k.c, true, false);
}
/* ---------- round 9: landmark sign faces (real Onyang places, text only) ---------- */
function texCgvSign() {
  // bright red cinema sign, white bold CGV letters
  var k = mkCv(1024, 256), g = k.g;
  g.fillStyle = '#d61f2c'; g.fillRect(0, 0, 1024, 256);
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 8; g.strokeRect(14, 14, 996, 228);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 150px Arial, Helvetica, sans-serif';
  g.fillText('CGV', 512, 118);
  g.font = '700 34px ' + FONT_KR; g.fillStyle = '#ffe9e9';
  g.fillText('아산 · 온천대로', 512, 218);
  return cvTex(k.c, true, false);
}
function texChungmuSign() {
  // 아산충무병원 name board: clean white panel, navy Hangul + blue accent bar
  var k = mkCv(1024, 224), g = k.g;
  g.fillStyle = '#f5f7fa'; g.fillRect(0, 0, 1024, 224);
  g.fillStyle = '#1c5aa6'; g.fillRect(0, 0, 26, 224); g.fillRect(998, 0, 26, 224);
  g.fillStyle = '#123c78'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '800 108px ' + FONT_KR_B; g.fillText('아산충무병원', 512, 92);
  g.font = '700 30px ' + FONT_KR; g.fillStyle = '#3a6ea8';
  g.fillText('ASAN CHUNGMU HOSPITAL', 512, 178);
  return cvTex(k.c, true, false);
}
function texChungmuEmergency() {
  // red emergency-bay canopy fascia: white cross + 응급의료센터
  var k = mkCv(1024, 192), g = k.g;
  g.fillStyle = '#c62828'; g.fillRect(0, 0, 1024, 192);
  g.fillStyle = '#ffffff';
  g.fillRect(84, 36, 36, 120); g.fillRect(42, 78, 120, 36);
  g.textAlign = 'left'; g.textBaseline = 'middle';
  g.font = '800 92px ' + FONT_KR_B; g.fillText('응급의료센터', 190, 84);
  g.font = '700 26px ' + FONT_KR; g.fillStyle = '#ffdede'; g.fillText('EMERGENCY · 24H', 192, 152);
  return cvTex(k.c, true, false);
}
function texGeumgokSign() {
  // 금곡초등학교 name board: school-green panel, white Hangul
  var k = mkCv(1024, 256), g = k.g;
  g.fillStyle = '#1f6a4a'; g.fillRect(0, 0, 1024, 256);
  g.strokeStyle = '#ffffff'; g.lineWidth = 9; g.strokeRect(12, 12, 1000, 232);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '800 124px ' + FONT_KR_B; g.fillText('금곡초등학교', 512, 104);
  g.font = '700 34px ' + FONT_KR; g.fillStyle = '#d5f0e0';
  g.fillText('GEUMGOK ELEMENTARY SCHOOL', 512, 208);
  return cvTex(k.c, true, false);
}
function texSchoolZone() {
  // red-tinted children-protection-zone road paint decal: "어린이보호구역" + 30
  var k = mkCv(1024, 384), g = k.g;
  g.clearRect(0, 0, 1024, 384);
  g.fillStyle = 'rgba(176,52,46,0.80)'; g.fillRect(0, 0, 1024, 384);
  g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 12; g.strokeRect(14, 14, 996, 356);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '800 150px ' + FONT_KR_B; g.fillText('어린이보호구역', 430, 140);
  g.font = '700 62px ' + FONT_KR; g.fillText('SCHOOL ZONE', 430, 290);
  g.beginPath(); g.arc(880, 192, 105, 0, 6.2832); g.fillStyle = '#ffffff'; g.fill();
  g.fillStyle = '#c62828'; g.font = '800 120px Arial, Helvetica, sans-serif'; g.fillText('30', 880, 198);
  return cvTex(k.c, true, false);
}
function texBeam() {
  // one soft sun shaft: u (x) runs along the beam from the sun (bright, u=0) fading out; v (y) is across the beam, soft edges
  var k = mkCv(128, 64), g = k.g;
  var gu = g.createLinearGradient(0, 0, 128, 0);
  gu.addColorStop(0, 'rgba(255,248,228,0.95)'); gu.addColorStop(0.35, 'rgba(255,244,215,0.50)'); gu.addColorStop(1, 'rgba(255,240,210,0)');
  g.fillStyle = gu; g.fillRect(0, 0, 128, 64);
  g.globalCompositeOperation = 'destination-in';
  var gv = g.createLinearGradient(0, 0, 0, 64);
  gv.addColorStop(0, 'rgba(255,255,255,0)'); gv.addColorStop(0.5, 'rgba(255,255,255,1)'); gv.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gv; g.fillRect(0, 0, 128, 64);
  return cvTex(k.c, true, false);
}
function texCone() {
  // headlight cone: bright near the lamp (v small), fading with distance
  var k = mkCv(64, 128), g = k.g;
  var gv = g.createLinearGradient(0, 0, 0, 128);
  gv.addColorStop(0, 'rgba(255,247,225,0.0)'); gv.addColorStop(0.08, 'rgba(255,247,225,0.5)');
  gv.addColorStop(0.45, 'rgba(255,243,215,0.20)'); gv.addColorStop(1, 'rgba(255,240,210,0)');
  g.fillStyle = gv; g.fillRect(0, 0, 64, 128);
  g.globalCompositeOperation = 'destination-in';
  var gh = g.createLinearGradient(0, 0, 64, 0);
  gh.addColorStop(0, 'rgba(255,255,255,0.25)'); gh.addColorStop(0.14, 'rgba(255,255,255,1)'); gh.addColorStop(0.86, 'rgba(255,255,255,1)'); gh.addColorStop(1, 'rgba(255,255,255,0.25)');
  g.fillStyle = gh; g.fillRect(0, 0, 64, 128);
  return cvTex(k.c, true, false);
}
function texGlassStreak() {
  // soft diagonal sky-reflection bands for the side windows (alpha only, additive)
  var k = mkCv(128, 64), g = k.g;
  g.clearRect(0, 0, 128, 64);
  function band(x0, w, a) {
    var gr = g.createLinearGradient(x0, 0, x0 + w, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,' + a + ')'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(x0, 64); g.lineTo(x0 + w * 0.7, 0); g.lineTo(x0 + w * 1.5, 0); g.lineTo(x0 + w * 0.8, 64); g.fill();
  }
  band(18, 22, 0.55); band(58, 10, 0.35); band(86, 16, 0.42);
  return cvTex(k.c, true, false);
}
function texGrille() {
  var k = mkCv(128, 64), g = k.g;
  g.fillStyle = '#0d0e10'; g.fillRect(0, 0, 128, 64);
  g.strokeStyle = '#2a2d33'; g.lineWidth = 2;
  for (var x = 6; x < 128; x += 12) { g.beginPath(); g.moveTo(x, 4); g.lineTo(x + 6, 60); g.stroke(); }
  g.strokeStyle = '#3b3f47'; g.lineWidth = 1;
  for (var y = 8; y < 64; y += 12) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke(); }
  return cvTex(k.c, true, false);
}

/* ---------- round 8: player SUV textures (parametric jewel grille, fictional plate, tire, contact shadow) ---------- */
function texSuvGrille() {
  // dark "parametric jewel" grille: staggered rows of beveled parallelogram cells with cool edge highlights (no logo)
  var W = 512, H = 256, k = mkCv(W, H), g = k.g;
  var bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#1a1c21'); bg.addColorStop(0.45, '#0b0c0f'); bg.addColorStop(1, '#17191d');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  var rows = 6, cols = 11, rh = H / rows, cw = W / cols;
  for (var r = 0; r < rows; r++) {
    var off = (r % 2) * 0.5;
    for (var c = -1; c <= cols; c++) {
      var cx = (c + off + 0.5) * cw, cy = (r + 0.5) * rh;
      var hw2 = cw * 0.43, hh2 = rh * 0.37, skew = rh * 0.22;
      g.beginPath();
      g.moveTo(cx - hw2 + skew, cy - hh2);
      g.lineTo(cx + hw2 + skew, cy - hh2);
      g.lineTo(cx + hw2 - skew, cy + hh2);
      g.lineTo(cx - hw2 - skew, cy + hh2);
      g.closePath();
      var gr = g.createLinearGradient(cx - hw2, cy - hh2, cx + hw2, cy + hh2);
      gr.addColorStop(0, '#454b55'); gr.addColorStop(0.42, '#191c21'); gr.addColorStop(1, '#07080a');
      g.fillStyle = gr; g.fill();
      g.strokeStyle = 'rgba(158,172,190,0.55)'; g.lineWidth = 1.5; g.stroke();
    }
  }
  g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, 0, W, 6); g.fillRect(0, H - 7, W, 7);
  var t = cvTex(k.c, true, false); return t;
}
var _TEX_SUV_PLATE = null;
function texSuvPlate() {
  // generic Korean-style white plate with fictional text (not a real registration)
  if (_TEX_SUV_PLATE) { return _TEX_SUV_PLATE; }
  var W = 512, H = 112, k = mkCv(W, H), g = k.g;
  g.fillStyle = '#f2f4f6'; g.fillRect(0, 0, W, H);
  var gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(188,196,205,0.45)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#1b1e22'; g.lineWidth = 7; g.strokeRect(5, 5, W - 10, H - 10);
  g.fillStyle = '#15181c'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '800 72px ' + FONT_KR_B;
  g.fillText('01가 0000', W / 2, H / 2 + 4);
  _TEX_SUV_PLATE = cvTex(k.c, true, false);
  return _TEX_SUV_PLATE;
}
function texSuvTire() {
  // tire strip: canvas bottom = inner bead (v=0), middle = tread, top = outer sidewall (v=1)
  var W = 1024, H = 256, k = mkCv(W, H), g = k.g;
  g.fillStyle = '#15161a'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#181a1e'; g.fillRect(0, 190, W, 66);
  g.fillStyle = '#0d0e11'; g.fillRect(0, 186, W, 5);
  g.fillStyle = '#1b1d21'; g.fillRect(0, 78, W, 106);
  for (var i = 0; i < 28; i++) {
    var x = i * (W / 28);
    g.strokeStyle = '#08090b'; g.lineWidth = 7;
    g.beginPath(); g.moveTo(x + 8, 82); g.lineTo(x, 180); g.stroke();
    g.strokeStyle = '#272b31'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x + 15, 82); g.lineTo(x + 7, 180); g.stroke();
  }
  g.fillStyle = '#0a0b0d'; g.fillRect(0, 104, W, 7); g.fillRect(0, 148, W, 7);
  g.fillStyle = '#2a2e34'; g.fillRect(0, 96, W, 2); g.fillRect(0, 162, W, 2);
  g.fillStyle = '#181a1e'; g.fillRect(0, 0, W, 76);
  g.fillStyle = '#0d0e11'; g.fillRect(0, 70, W, 5);
  g.strokeStyle = '#24272c'; g.lineWidth = 3;
  for (var r2 = 0; r2 < 3; r2++) { g.beginPath(); g.moveTo(0, 14 + r2 * 17); g.lineTo(W, 14 + r2 * 17); g.stroke(); }
  g.fillStyle = 'rgba(126,134,146,0.30)';
  for (var j = 0; j < 20; j++) { g.fillRect(j * (W / 20) + 14, 30, 18, 5); }
  g.fillStyle = 'rgba(126,134,146,0.22)';
  for (var j2 = 0; j2 < 10; j2++) { g.fillRect(j2 * (W / 10) + 30, 50, 40, 4); }
  var t = cvTex(k.c, true, true); t.anisotropy = 4; return t;
}
var _TEX_SUV_SHADOW = null;
function texSuvShadow() {
  // soft elongated contact shadow under the SUV (alpha only)
  if (_TEX_SUV_SHADOW) { return _TEX_SUV_SHADOW; }
  var W = 256, H = 512, k = mkCv(W, H), g = k.g;
  g.clearRect(0, 0, W, H);
  for (var i = 0; i < 22; i++) {
    var t = i / 21;
    var padX = 46 * (1 - t) + 8, padY = 34 * (1 - t) + 6;
    var a = 0.030 + t * t * 0.070;
    var r = 62 - 16 * t;
    var x = padX, y = padY, w = W - padX * 2, h = H - padY * 2;
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
    g.fillStyle = 'rgba(6,8,12,' + a.toFixed(3) + ')';
    g.fill();
  }
  _TEX_SUV_SHADOW = cvTex(k.c, true, false);
  return _TEX_SUV_SHADOW;
}
function texHangulBanner(sub, big, navy) {
  var k = mkCv(1024, 192), g = k.g;
  if (navy) {
    var gr = g.createLinearGradient(0, 0, 0, 192);
    gr.addColorStop(0, '#1b2c4c'); gr.addColorStop(1, '#13213b');
    g.fillStyle = gr; g.fillRect(0, 0, 1024, 192);
    // floral side motifs (abstract)
    for (var i = 0; i < 70; i++) {
      var side = i % 2 === 0;
      var fx = side ? rnd1(i * 3.1) * 230 : 1024 - rnd1(i * 5.7) * 230, fy = rnd1(i * 7.3) * 192;
      var col = ['#e78aa8', '#f2b8c8', '#e9d296', '#8fb0e0', '#f0f0f6'][i % 5];
      g.fillStyle = hexA(col, 0.75);
      g.beginPath(); g.arc(fx, fy, 5 + rnd1(i) * 9, 0, 6.283); g.fill();
    }
  } else {
    g.fillStyle = '#f1ece0'; g.fillRect(0, 0, 1024, 192);
    g.strokeStyle = '#5d5a55'; g.lineWidth = 8; g.strokeRect(4, 4, 1016, 184);
  }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (sub) {
    g.fillStyle = '#ffffff'; g.font = '700 92px ' + FONT_KR_B;
    g.fillText(sub, 512, 78);
    g.font = '600 34px ' + FONT_KR;
    g.fillStyle = '#dfe6f2'; g.fillText(big || '', 512, 152);
  } else {
    g.fillStyle = '#26323f'; g.font = '700 84px ' + FONT_KR_B;
    g.fillText(big || '', 512, 98);
  }
  return cvTex(k.c, true, false);
}

/* ---------- sign atlas (shelf packer) ---------- */
function Atlas(size) {
  this.size = size; this.k = mkCv(size, size); this.x = 2; this.y = 2; this.rowH = 0; this.items = {}; this.tex = null;
}
Atlas.prototype.add = function (key, w, h, fn) {
  if (this.items[key]) { return this.items[key]; }
  if (this.x + w + 2 > this.size) { this.x = 2; this.y += this.rowH + 2; this.rowH = 0; }
  if (this.y + h + 2 > this.size) { throw new Error('atlas full: ' + key); }
  var rx = this.x, ry = this.y;
  this.k.g.save(); this.k.g.translate(rx, ry); fn(this.k.g, w, h); this.k.g.restore();
  this.x += w + 2; if (h > this.rowH) { this.rowH = h; }
  var s = this.size;
  var it = { u0: rx / s, u1: (rx + w) / s, v0: 1 - (ry + h) / s, v1: 1 - ry / s, w: w, h: h };
  this.items[key] = it; return it;
};
Atlas.prototype.done = function () { this.tex = cvTex(this.k.c, true, false); return this.tex; };

var ATLAS = null;          // road / traffic signs
var ATLAS2 = null;         // bus stop plates
var ATLAS3 = null, W3_SHOP_ATLAS_PAGES = 0;   // round 9/10: shop sign atlases (SHOP_ATLASES multi-page)
/* round 10: multi-page shop/name sign atlases — 200x56 tiles, 350 per 2048² page; one page is added whenever one fills up */
var SHOP_ATLASES = [], SIGN_TILES = {};
function drawSignTile(g, w, h, bg, fg, text) {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  // lit-signboard shading: soft top highlight, bottom shade
  var gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, 'rgba(255,255,255,0.20)'); gr.addColorStop(0.45, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.20)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  // crisp inner border in the text colour
  g.strokeStyle = fg; g.globalAlpha = 0.62; g.lineWidth = 3; g.strokeRect(4, 4, w - 8, h - 8); g.globalAlpha = 1;
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  var t = text;
  if (t.length <= 11) {
    var fs = t.length > 9 ? 20 : (t.length > 7 ? 25 : (t.length > 5 ? 29 : 33));
    g.font = '800 ' + fs + 'px ' + FONT_KR_B;
    g.fillText(t, w / 2, h / 2 + 2, w - 20);
  } else {
    // long OSM names: two centred lines, split near the middle (prefer a space / middle dot / hyphen)
    var mid = t.length >> 1, sp = mid;
    for (var d = 0; d <= 4; d++) {
      if (mid - d > 0 && /[\s·\-\/(]/.test(t.charAt(mid - d))) { sp = mid - d; break; }
      if (mid + d < t.length && /[\s·\-\/(]/.test(t.charAt(mid + d))) { sp = mid + d; break; }
    }
    var l1 = t.slice(0, sp).trim(), l2 = t.slice(sp).trim();
    if (!l2) { l2 = l1; l1 = ''; }
    var ml = Math.max(l1.length, l2.length, 1);
    var fs2 = Math.max(13, Math.min(22, Math.floor((w - 20) / (ml * 0.92))));
    g.font = '800 ' + fs2 + 'px ' + FONT_KR_B;
    if (l1) { g.fillText(l1, w / 2, h * 0.30, w - 20); }
    g.fillText(l2, w / 2, h * 0.72, w - 20);
  }
}
function shopAtlasAdd(key, bg, fg, text) {
  if (SIGN_TILES[key]) { return SIGN_TILES[key]; }
  if (!SHOP_ATLASES.length) { SHOP_ATLASES.push(new Atlas(2048)); }
  var pg = SHOP_ATLASES[SHOP_ATLASES.length - 1];
  if (pg.x + 202 > pg.size) { pg.x = 2; pg.y += pg.rowH + 2; pg.rowH = 0; }
  if (pg.y + 58 > pg.size) { pg = new Atlas(2048); SHOP_ATLASES.push(pg); }
  var pageIdx = SHOP_ATLASES.length - 1;
  var bgc = bg, fgc = fg, txt = text;
  var it = pg.add('shop:' + key, 200, 56, function (g, w, h) { drawSignTile(g, w, h, bgc, fgc, txt); });
  it.page = pageIdx;
  SIGN_TILES[key] = it;
  return it;
}
function buildSignAtlases() {
  if (ATLAS) { return; }
  ATLAS = new Atlas(2048); ATLAS2 = new Atlas(2048);
  var A = ATLAS, A2 = ATLAS2;
  // road name plates (blue with white border and name)
  var names = {}, i;
  for (i = 0; i < roadSigns.length; i++) { names[roadSigns[i].n] = 1; }
  for (var nm in names) {
    (function (n) {
      A.add('road:' + n, 320, 96, function (g, w, h) {
        g.fillStyle = '#1e56a8'; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10);
        g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
        var fs = n.length > 6 ? 44 : 54;
        g.font = '700 ' + fs + 'px ' + FONT_KR;
        g.fillText(n, w / 2, h * 0.44);
        g.font = '600 15px ' + FONT_KR; g.fillStyle = '#c9dcfa';
        g.fillText('ONYANG', w / 2, h * 0.82);
      });
    })(nm);
  }
  // brown tourist plates
  for (i = 0; i < roadSigns.length; i++) {
    var sg = roadSigns[i];
    if (sg.tour) {
      (function (t) {
        A.add('tour:' + t.n + ':' + t.d, 320, 96, function (g, w, h) {
          g.fillStyle = '#6b4a2b'; g.fillRect(0, 0, w, h);
          g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.strokeRect(4, 4, w - 8, h - 8);
          g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.font = '700 34px ' + FONT_KR; g.fillText(t.n, w / 2, h * 0.36);
          g.font = '700 36px ' + FONT_KR; g.fillText((t.d >= 1000 ? (t.d / 1000).toFixed(1) + 'km' : t.d + 'm'), w / 2, h * 0.73);
        });
      })(sg.tour);
      A.add('tourIcon', 48, 48, function (g, w, h) {
        g.fillStyle = '#6b4a2b'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#ffffff'; g.beginPath(); g.arc(24, 24, 16, 0, 6.283); g.fill();
        g.fillStyle = '#2e8b57'; g.beginPath(); g.arc(24, 22, 10, 0, 6.283); g.fill();
      });
    }
  }
  // blue junction guide boards: 3 lines
  for (i = 0; i < roadSigns.length; i++) {
    var gd = roadSigns[i];
    if (gd.guide) {
      (function (lines, key) {
        A.add('guide:' + key, 384, 200, function (g, w, h) {
          g.fillStyle = '#1e56a8'; g.fillRect(0, 0, w, h);
          g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.strokeRect(3, 3, w - 6, h - 6);
          g.fillStyle = '#ffffff'; g.textAlign = 'left'; g.textBaseline = 'middle';
          g.font = '700 34px ' + FONT_KR;
          for (var k = 0; k < lines.length; k++) {
            var L = lines[k];
            g.fillText(L.n, 82, 46 + k * 56);
            g.textAlign = 'right'; g.font = '600 26px ' + FONT_KR;
            g.fillText(L.d >= 1000 ? (L.d / 1000).toFixed(1) + 'km' : L.d + 'm', w - 16, 48 + k * 56);
            g.textAlign = 'left'; g.font = '700 34px ' + FONT_KR;
          }
          // up arrow
          g.strokeStyle = '#ffffff'; g.lineWidth = 12; g.beginPath();
          g.moveTo(42, 162); g.lineTo(42, 46); g.moveTo(22, 70); g.lineTo(42, 40); g.lineTo(62, 70); g.stroke();
        });
      })(gd.guide, i);
    }
  }
  // speed limit circles (transparent bg)
  var lims = {};
  for (i = 0; i < speedSigns.length; i++) { lims[speedSigns[i].lim] = 1; }
  for (var lk in lims) {
    (function (lim) {
      A.add('speed:' + lim, 128, 128, function (g, w, h) {
        g.fillStyle = '#eceae4'; g.fillRect(0, 0, w, h);
        g.beginPath(); g.arc(64, 64, 62, 0, 6.283); g.fillStyle = '#ffffff'; g.fill();
        g.lineWidth = 16; g.strokeStyle = '#d42a24'; g.beginPath(); g.arc(64, 64, 52, 0, 6.283); g.stroke();
        g.fillStyle = '#16181c'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = '800 60px ' + FONT_KR; g.fillText(String(lim), 64, 68);
      });
    })(lk);
  }
  // round 6: one-way / no-entry / yield / roundabout direction sign faces (square plate with light metal border, like the speed circles)
  A.add('oneway', 128, 112, function (g, w, h) {
    g.fillStyle = '#eceae4'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1e56a8'; g.fillRect(8, 8, w - 16, h - 16);
    g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.strokeRect(12, 12, w - 24, h - 24);
    // white arrow pointing right (travel direction of the one-way)
    g.fillStyle = '#ffffff';
    g.fillRect(24, 48, 52, 16);
    g.beginPath(); g.moveTo(70, 34); g.lineTo(104, 56); g.lineTo(70, 78); g.closePath(); g.fill();
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '700 22px ' + FONT_KR; g.fillText('일방통행', w / 2, 24);
  });
  A.add('noentry', 128, 128, function (g, w, h) {
    g.fillStyle = '#eceae4'; g.fillRect(0, 0, w, h);
    g.beginPath(); g.arc(64, 64, 52, 0, 6.283); g.fillStyle = '#d42a24'; g.fill();
    g.fillStyle = '#ffffff'; g.fillRect(22, 54, 84, 20);
    g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.beginPath(); g.arc(64, 64, 52, 0, 6.283); g.stroke();
  });
  A.add('yield', 128, 128, function (g, w, h) {
    g.fillStyle = '#eceae4'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#d42a24'; g.beginPath(); g.moveTo(10, 16); g.lineTo(118, 16); g.lineTo(64, 116); g.closePath(); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(34, 30); g.lineTo(94, 30); g.lineTo(64, 88); g.closePath(); g.fill();
    g.fillStyle = '#d42a24'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 22px ' + FONT_KR; g.fillText('양보', 64, 44);
  });
  A.add('roundabout', 128, 128, function (g, w, h) {
    g.fillStyle = '#eceae4'; g.fillRect(0, 0, w, h);
    g.beginPath(); g.arc(64, 64, 52, 0, 6.283); g.fillStyle = '#1e56a8'; g.fill();
    g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.beginPath(); g.arc(64, 64, 52, 0, 6.283); g.stroke();
    // three curved arrows turning counter-clockwise around the centre
    g.strokeStyle = '#ffffff'; g.lineWidth = 9; g.lineCap = 'round';
    for (var q3 = 0; q3 < 3; q3++) {
      var a01 = q3 * 2.094 - 0.5, a11 = a01 + 1.35;
      g.beginPath(); g.arc(64, 64, 30, a01, a11); g.stroke();
      var hx3 = 64 + Math.cos(a11) * 30, hy3 = 64 + Math.sin(a11) * 30;
      var tgx = -Math.sin(a11), tgy = Math.cos(a11), nrx = Math.cos(a11), nry = Math.sin(a11);
      g.fillStyle = '#ffffff'; g.beginPath();
      g.moveTo(hx3 + tgx * 16, hy3 + tgy * 16);
      g.lineTo(hx3 + nrx * 13, hy3 + nry * 13);
      g.lineTo(hx3 - nrx * 13, hy3 - nry * 13);
      g.closePath(); g.fill();
    }
  });
  // landmark plates: blue panel white name
  var lms = {};
  for (i = 0; i < landmarkSigns.length; i++) { lms[landmarkSigns[i].n] = 1; }
  for (var ln in lms) {
    (function (n) {
      A.add('lm:' + n, 320, 88, function (g, w, h) {
        g.fillStyle = '#15488f'; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.strokeRect(4, 4, w - 8, h - 8);
        g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = '700 40px ' + FONT_KR; g.fillText('◆ ' + n, w / 2, h / 2 + 2);
      });
    })(ln);
  }
  // bus stop plates
  var bsn = {};
  for (i = 0; i < busF.length; i++) { if (busF[i].n) { bsn[busF[i].n] = 1; } }
  for (var bn in bsn) {
    (function (n) {
      A2.add('bus:' + n, 192, 56, function (g, w, h) {
        g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#1f63b8'; g.fillRect(0, 0, 36, h);
        g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = '700 22px ' + FONT_KR; g.fillText('버', 18, h / 2 + 1);
        g.fillStyle = '#20242a'; g.textAlign = 'left'; g.font = '700 24px ' + FONT_KR;
        var fs = n.length > 10 ? 15 : 18; g.font = '700 ' + fs + 'px ' + FONT_KR;
        g.fillText(n, 42, h / 2 + 1, w - 48);
      });
    })(bn);
  }
  // round 10 shop / building / POI sign faces: EVERY real OSM name (building names + POIs + place names + generic shop words)
  var plan = getSignPlan();
  for (i = 0; i < plan.uniqueKeys.length; i++) {
    var kk = plan.uniqueKeys[i];
    var sep = kk.indexOf('|');
    var kcls = kk.slice(0, sep), ktext = kk.slice(sep + 1);
    var pal = SGN_PAL[kcls] || SGN_PAL.etc;
    shopAtlasAdd(kk, pal[0], pal[1], ktext);
  }
  for (i = 0; i < SHOP_ATLASES.length; i++) { SHOP_ATLASES[i].done(); }
  ATLAS3 = SHOP_ATLASES[0] || null;
  W3_SHOP_ATLAS_PAGES = SHOP_ATLASES.length;
  // station name board (big blue)
  A.add('station', 512, 128, function (g, w, h) {
    g.fillStyle = '#2f6fbf'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '800 84px ' + FONT_KR_B; g.fillText('온양온천역', w / 2, h / 2 + 4);
  });
  ATLAS.done(); ATLAS2.done();
}

/* ---------- pedestrian sprites: 12 variants x 3 walk poses ---------- */
var PED_TEX = null;
function drawPedFigure(g, w, h, vc, pose) {
  // canvas 64 x 128: stylised walking person, feet at y=126, head top ~ y=10. pose 0/1 = stride extremes, 2 = passing
  g.clearRect(0, 0, w, h);
  var spread = pose === 0 ? 1 : (pose === 1 ? -1 : 0);
  var lx1 = 32 - 8 + spread * 5, lx2 = 32 + 2 - spread * 5;
  // legs (pants)
  g.fillStyle = vc.pants;
  g.fillRect(lx1, 72, 9, 48); g.fillRect(lx2, 72, 9, 48);
  // shoes
  g.fillStyle = '#1b1c20'; g.fillRect(lx1 - 2, 119, 12, 6); g.fillRect(lx2 - 2, 119, 12, 6);
  // coat / torso (rounded shoulders)
  g.fillStyle = vc.jacket;
  g.beginPath();
  g.moveTo(21, 38); g.quadraticCurveTo(32, 33, 43, 38);
  g.lineTo(46, 80); g.quadraticCurveTo(32, 84, 18, 80); g.closePath(); g.fill();
  // arms + hands
  var sw = spread * 0.32;
  g.fillStyle = vc.jacket;
  g.save(); g.translate(20, 41); g.rotate(sw); g.fillRect(-4, 0, 8, 38); g.restore();
  g.save(); g.translate(44, 41); g.rotate(-sw); g.fillRect(-4, 0, 8, 38); g.restore();
  g.fillStyle = vc.skin;
  g.save(); g.translate(20, 41); g.rotate(sw); g.fillRect(-3, 36, 6, 6); g.restore();
  g.save(); g.translate(44, 41); g.rotate(-sw); g.fillRect(-3, 36, 6, 6); g.restore();
  // scarf
  if (vc.scarf) { g.fillStyle = vc.scarfCol; g.fillRect(23, 35, 18, 6); g.fillRect(36, 39, 5, 15); }
  // bag
  if (vc.bag) { g.fillStyle = vc.bagCol; g.fillRect(45, 70, 10, 18); g.fillRect(44, 60, 2, 12); }
  // neck & head
  g.fillStyle = vc.skin; g.fillRect(28, 29, 8, 10);
  g.beginPath(); g.arc(32, 23, 10.5, 0, 6.283); g.fill();
  // hair
  g.fillStyle = vc.hair;
  if (vc.longHair) {
    g.beginPath(); g.arc(32, 21, 11.2, Math.PI * 0.92, Math.PI * 2.08); g.fill();
    g.fillRect(21, 20, 6, 20); g.fillRect(37, 20, 6, 20);
  } else {
    g.beginPath(); g.arc(32, 20.5, 11.0, Math.PI * 0.95, Math.PI * 2.05); g.fill();
  }
  // cap
  if (vc.cap) { g.fillStyle = vc.capCol; g.beginPath(); g.arc(32, 19, 11.4, Math.PI, Math.PI * 2); g.fill(); g.fillRect(31, 15, 20, 4); }
  // side shading
  g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(38, 12, 7, 110);
}
function buildPedTextures() {
  if (PED_TEX) { return PED_TEX; }
  PED_TEX = [];
  for (var v = 0; v < 12; v++) {
    var vc = {
      jacket: PED_JACKET[v % PED_JACKET.length], pants: PED_PANTS[(v * 3 + Math.floor(v / 4)) % PED_PANTS.length],
      skin: PED_SKIN[v % PED_SKIN.length], hair: PED_HAIR[v % PED_HAIR.length],
      bag: v % 3 === 0 ? 1 : 0, bagCol: PED_BAG[v % PED_BAG.length],
      scarf: v % 4 === 1 ? 1 : 0, scarfCol: ['#c94f3d', '#e0c36a', '#5b7fa6', '#d7d2c4'][v % 4],
      longHair: v % 2 === 1 ? 1 : 0, cap: v % 5 === 2 ? 1 : 0, capCol: ['#2c3e58', '#7c2f2a', '#3c4a3a'][v % 3]
    };
    var arr = [];
    for (var p = 0; p < 3; p++) {
      var kk = mkCv(64, 128); drawPedFigure(kk.g, 64, 128, vc, p);
      arr.push(cvTex(kk.c, true, false));
    }
    PED_TEX.push(arr);
  }
  return PED_TEX;
}
function texPedShadow() {
  var k = mkCv(64, 64), g = k.g;
  var gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(0,0,0,0.62)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.30)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return cvTex(k.c, true, false);
}

/* ---------- sky (equirectangular, HDR-style: sun, glowing horizon, gradient zenith, clouds) — phase 0 day, 1 dusk, 2 night ---------- */
var SKY = { day: null, dusk: null, night: null };
var DUSK_EL = 6 * DEG;   // round 13: lower evening sun (was 8 deg) — longer shadows, stronger low-angle backlight
/* round 7: painterly cumulus sprite (448x224) — soft layered lobes (wide gaussian-like falloff so overlapping
   billows melt together instead of showing hard cartoon circle rims), sun-lit crowns, cool shade underside,
   dry-brush dabs inside and a feathered ragged rim. mode: 0 day / 1 dusk / 2 night; warm = lit by the low sun */
function cloudSpriteCanvas(variant, mode, warm) {
  var W = 448, H = 224, k = mkCv(W, H), g = k.g, sd = variant * 13.7 + 3.1;
  var cHi = mode === 2 ? [96, 110, 144] : (warm ? [255, 247, 232] : (mode === 1 ? [255, 243, 233] : [255, 255, 255]));
  var cMid = mode === 2 ? [58, 70, 100] : (warm ? [244, 214, 190] : (mode === 1 ? [236, 208, 200] : [238, 245, 253]));
  var cLow = mode === 2 ? [24, 32, 54] : (warm ? [190, 146, 134] : (mode === 1 ? [186, 160, 172] : [172, 192, 218]));
  var aBase = mode === 2 ? 0.42 : 0.92;
  function col(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + Math.max(0, Math.min(1, a)).toFixed(3) + ')'; }
  // one soft lobe: broad falloff, slightly flattened ellipse
  function lobe(px, py, rx, ry, c, a) {
    g.save(); g.translate(px, py); g.scale(1, ry / rx);
    var rg = g.createRadialGradient(0, -rx * 0.10, rx * 0.02, 0, 0, rx);
    rg.addColorStop(0, col(c, a));
    rg.addColorStop(0.34, col(c, a * 0.86));
    rg.addColorStop(0.62, col(c, a * 0.42));
    rg.addColorStop(0.84, col(c, a * 0.14));
    rg.addColorStop(1, col(c, 0));
    g.fillStyle = rg; g.beginPath(); g.arc(0, 0, rx, 0, 6.283); g.fill();
    g.restore();
  }
  // billows: a low base row plus a crown dome, one bigger hero lobe off centre
  var lobes = [], i;
  var nb = 5 + Math.floor(rnd1(sd * 1.7) * 3);
  for (i = 0; i < nb; i++) {
    var t = (i + 0.5) / nb;
    lobes.push([W * (0.12 + 0.76 * t + (rnd1(sd + i * 2.3) - 0.5) * 0.10), H * (0.60 + (rnd1(sd + i * 3.3) - 0.5) * 0.10), H * (0.19 + 0.09 * Math.sin(Math.PI * t) + rnd1(sd + i * 5.1) * 0.07)]);
  }
  var nt = 4 + Math.floor(rnd1(sd * 2.9) * 4);
  var hero = Math.floor(rnd1(sd * 4.3) * 3) - 1;
  for (i = 0; i < nt; i++) {
    var t2 = (i + 0.5) / nt, dome = Math.sin(Math.PI * t2);
    var pr2 = H * (0.18 + 0.13 * dome + rnd1(sd + i * 6.7) * 0.08);
    var py2 = H * (0.56 - 0.26 * dome * (0.35 + 0.65 * rnd1(sd + i * 3.9)));
    var px2 = W * (0.22 + 0.56 * t2 + (rnd1(sd + i * 4.1) - 0.5) * 0.14);
    if (i === nt - 2 && hero !== 0) { px2 = W * (0.42 + hero * 0.13); pr2 *= 1.34; py2 = H * 0.36; }
    lobes.push([px2, py2, pr2]);
  }
  // pass 1: shade body, pass 2: mid body, pass 3: sun-lit crowns shifted toward the light (upper left)
  for (i = 0; i < lobes.length; i++) { lobe(lobes[i][0], lobes[i][1] + lobes[i][2] * 0.10, lobes[i][2] * 1.02, lobes[i][2] * 0.86, cLow, aBase * 0.62); }
  for (i = 0; i < lobes.length; i++) { lobe(lobes[i][0], lobes[i][1] - lobes[i][2] * 0.06, lobes[i][2] * 0.88, lobes[i][2] * 0.72, cMid, aBase * 0.66); }
  var lx = warm ? -0.16 : -0.20, ly = -0.26;
  for (i = 0; i < lobes.length; i++) { lobe(lobes[i][0] + lobes[i][2] * lx, lobes[i][1] + lobes[i][2] * ly, lobes[i][2] * 0.62, lobes[i][2] * 0.52, cHi, aBase * 0.78); }
  // painterly brush dabs inside the cloud: bright dabs up top, muted dabs in the shade
  g.globalCompositeOperation = 'source-atop';
  for (var d2 = 0; d2 < 56; d2++) {
    var bx = W * (0.10 + rnd1(sd + d2 * 3.17) * 0.80), by = H * (0.16 + rnd1(sd + d2 * 5.31) * 0.56);
    var brx = H * (0.05 + rnd1(sd + d2 * 7.9) * 0.10), bry = brx * (0.36 + rnd1(sd + d2 * 2.7) * 0.30);
    var upper = by < H * 0.42;
    var dc = upper ? (warm ? [255, 240, 220] : [255, 255, 255]) : (warm ? [150, 104, 110] : [120, 136, 162]);
    lobe(bx, by, brx, bry, dc, upper ? 0.12 : 0.075);
  }
  // feather the silhouette: soft eraser dabs along both sides so the rim breaks up like dry brush
  g.globalCompositeOperation = 'destination-out';
  for (var e2 = 0; e2 < 44; e2++) {
    var ex = (e2 % 2) ? W * (0.015 + rnd1(sd + e2 * 4.3) * 0.06) : W * (0.925 + rnd1(sd + e2 * 4.3) * 0.06);
    var ey = H * (0.18 + rnd1(sd + e2 * 6.1) * 0.66), er = H * (0.09 + rnd1(sd + e2 * 2.3) * 0.10);
    lobe(ex, ey, er, er * 0.70, [0, 0, 0], 0.35);
  }
  // soft irregular flat base (cumulus bottoms sit on a condensation level — erased gently, not clipped)
  var fg = g.createLinearGradient(0, H * 0.70, 0, H * 0.93);
  fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(0.55, 'rgba(0,0,0,0.34)'); fg.addColorStop(1, 'rgba(0,0,0,0.97)');
  g.fillStyle = fg; g.fillRect(0, H * 0.70, W, H * 0.34);
  for (var u2 = 0; u2 < 24; u2++) { lobe(W * (0.08 + rnd1(sd + u2 * 9.7) * 0.84), H * 0.885, H * 0.16, H * 0.055, [0, 0, 0], 0.50); }
  // overall underside shading: top stays bright, bottom turns cool grey-blue (warm rose-violet at dusk)
  g.globalCompositeOperation = 'source-atop';
  var sg = g.createLinearGradient(0, H * 0.26, 0, H * 0.84);
  if (mode === 2) { sg.addColorStop(0, 'rgba(20,28,48,0)'); sg.addColorStop(1, 'rgba(10,16,32,0.62)'); }
  else if (mode === 1) { sg.addColorStop(0, 'rgba(96,74,110,0)'); sg.addColorStop(1, warm ? 'rgba(126,66,74,0.44)' : 'rgba(82,70,112,0.46)'); }
  else { sg.addColorStop(0, 'rgba(150,164,186,0)'); sg.addColorStop(1, 'rgba(116,136,168,0.42)'); }
  g.fillStyle = sg; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  return k.c;
}
/* scatter cumulus sprites across the sky dome: angular sizes keep them round on the equirect (stretched near the zenith) */
function stampClouds(g, W, H, phase, su) {
  var night = phase === 2, dusk = phase === 1;
  if (night) { return; }   // clear starry night sky (no cloud banks)
  if (typeof W3 !== 'undefined') { W3.stats.cloudSpriteW = 448; W3.stats.cloudCount = 36; W3.stats.cloudStyle = 'painterly-lobes'; }
  var PX = W / 360;
  var sprites = [];
  for (var s0 = 0; s0 < 6; s0++) { sprites.push([cloudSpriteCanvas(s0, phase, false), cloudSpriteCanvas(s0, phase, true)]); }
  var nC = night ? 12 : (dusk ? 26 : 36);
  for (var c2 = 0; c2 < nC; c2++) {
    var u = rnd1(c2 * 3.3 + 1.1 + phase * 0.37);
    var e = 3.5 + Math.pow(rnd1(c2 * 7.9 + 2.3 + phase * 0.71), 1.35) * (night ? 44 : 56);
    var angW = (night ? 8 : 5) + rnd1(c2 * 2.1 + 4.2) * (night ? 13 : 15);
    var angH = angW * (0.36 + rnd1(c2 * 4.7 + 1.7) * 0.16);
    var du = Math.min(Math.abs(u - su), 1 - Math.abs(u - su)) * 360;
    var warm = (dusk && du < 48) || (!dusk && !night && du < 32);
    var spr = sprites[Math.floor(rnd1(c2 * 5.3 + 6.1) * 6) % 6][warm ? 1 : 0];
    var wpx = angW * PX / Math.max(0.26, Math.cos(e * DEG));
    var hpx = angH * PX;
    var cx = u * W;
    var cy = H * (0.5 - e / 180);
    if (cy - hpx * 0.58 < H * 0.02) { cy = H * 0.02 + hpx * 0.58; }
    if (cy > H * 0.486) { cy = H * 0.486; }
    for (var ox = -W; ox <= W; ox += W) {
      g.drawImage(spr, cx + ox - wpx / 2, cy - hpx * 0.58, wpx, hpx);
    }
  }
  // round 7: thin high cirrus wisps (not at night) — long feathered brush strokes along a gently bent path
  var nCi = night ? 0 : 9;
  for (var ci = 0; ci < nCi; ci++) {
    var cu = rnd1(ci * 4.7 + 21) * W, ce = 22 + rnd1(ci * 6.1 + 3) * 34;
    var cyc = H * (0.5 - ce / 180), cw = (18 + rnd1(ci * 2.9) * 26) * PX / Math.cos(ce * DEG), ch = (1.4 + rnd1(ci * 3.3) * 1.6) * PX;
    var ca = 0.05 + rnd1(ci * 5.9) * 0.065, crot = (rnd1(ci * 8.7) - 0.5) * 0.20, cbend = (rnd1(ci * 6.3) - 0.5) * 0.6;
    for (var ox2 = -W; ox2 <= W; ox2 += W) {
      for (var si = 0; si < 7; si++) {
        var st2 = si / 6 - 0.5;
        var wx2 = cu + ox2 + Math.cos(crot) * st2 * cw * 1.5;
        var wy2 = cyc + Math.sin(crot) * st2 * cw * 1.5 + cbend * st2 * st2 * ch * 2.2;
        var ts = 0.55 + 0.45 * Math.cos(st2 * 3.1);
        var rw = cw * ts, rh = ch * ts;
        var wg = g.createRadialGradient(0, 0, 0, 0, 0, rw);
        wg.addColorStop(0, dusk ? 'rgba(255,206,164,' + (ca * 0.9).toFixed(3) + ')' : 'rgba(255,255,255,' + (ca + 0.03).toFixed(3) + ')');
        wg.addColorStop(0.55, dusk ? 'rgba(255,190,150,' + (ca * 0.35).toFixed(3) + ')' : 'rgba(255,255,255,' + (ca * 0.4).toFixed(3) + ')');
        wg.addColorStop(1, 'rgba(255,255,255,0)');
        g.save(); g.translate(wx2, wy2); g.rotate(crot); g.scale(1, rh / rw); g.fillStyle = wg; g.beginPath(); g.arc(0, 0, rw, 0, 6.283); g.fill(); g.restore();
      }
    }
  }
}
function buildSkyCanvas(phase) {
  var W = 2560, H = 1280, k = mkCv(W, H), g = k.g;
  var KS = W / 1024;   // pixel scale relative to the 1024x512 design
  var night = phase === 2, dusk = phase === 1;
  // sky vertical gradient
  var gr = g.createLinearGradient(0, 0, 0, H);
  if (!night && !dusk) {
    gr.addColorStop(0.00, '#0c3b88');
    gr.addColorStop(0.16, '#1752a6');
    gr.addColorStop(0.32, '#3576be');
    gr.addColorStop(0.43, '#7aa9d6');
    gr.addColorStop(0.485, '#b9d5e8');
    gr.addColorStop(0.5, '#cfdde4');
    gr.addColorStop(0.505, '#8e9490');
    gr.addColorStop(1, '#5e625e');
  } else if (dusk) {
    gr.addColorStop(0.00, '#16264a');
    gr.addColorStop(0.16, '#243a6b');
    gr.addColorStop(0.30, '#45507f');
    gr.addColorStop(0.39, '#8a5f7b');
    gr.addColorStop(0.445, '#d4795c');
    gr.addColorStop(0.482, '#f0a056');
    gr.addColorStop(0.50, '#eeae6e');
    gr.addColorStop(0.505, '#4d3e38');
    gr.addColorStop(1, '#27221f');
  } else {
    gr.addColorStop(0.00, '#03050c');
    gr.addColorStop(0.30, '#081022');
    gr.addColorStop(0.46, '#16243f');
    gr.addColorStop(0.495, '#28344e');
    gr.addColorStop(0.505, '#161a22');
    gr.addColorStop(1, '#0b0d12');
  }
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  // sun / moon direction -> equirect uv (three equirectUv: u = atan2(dir.z, dir.x)/2pi + 0.5, v = asin(dir.y)/pi + 0.5)
  var az = night ? 300 * DEG : SUN_AZ, el = night ? 38 * DEG : (dusk ? DUSK_EL : SUN_EL);
  var dx = Math.sin(az) * Math.cos(el), dy = Math.sin(el), dz = -Math.cos(az) * Math.cos(el);
  var su = Math.atan2(dz, dx) / (2 * Math.PI) + 0.5, sv = Math.asin(dy) / Math.PI + 0.5;
  var sx = su * W, sy = (1 - sv) * H;
  function bigGlow(cx, cy, r, col0, col1) {
    for (var ox = -W; ox <= W; ox += W) {
      var rg = g.createRadialGradient(cx + ox, cy, 0, cx + ox, cy, r);
      rg.addColorStop(0, col0); rg.addColorStop(0.25, col1); rg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = rg; g.beginPath(); g.arc(cx + ox, cy, r, 0, 6.283); g.fill();
    }
  }
  if (!night && !dusk) {
    // warm haze around the sun + bright horizon band under it (drawn under the clouds)
    bigGlow(sx, sy, 300 * KS, 'rgba(255,244,214,0.80)', 'rgba(255,232,190,0.30)');
    for (var oxh = -W; oxh <= W; oxh += W) {
      var hg = g.createRadialGradient(sx + oxh, H * 0.5, 0, sx + oxh, H * 0.5, 320 * KS);
      hg.addColorStop(0, 'rgba(255,244,220,0.55)'); hg.addColorStop(0.5, 'rgba(240,236,224,0.18)'); hg.addColorStop(1, 'rgba(240,236,224,0)');
      g.save(); g.beginPath(); g.rect(0, H * 0.34, W, H * 0.18); g.clip(); g.fillStyle = hg; g.fillRect(0, H * 0.34, W, H * 0.18); g.restore();
    }
    stampClouds(g, W, H, 0, su);
    // sun-side glow over the clouds (cloud edges brighten toward the sun)
    g.globalCompositeOperation = 'lighter';
    bigGlow(sx, sy, 200 * KS, 'rgba(255,244,214,0.30)', 'rgba(255,236,200,0.09)');
    g.globalCompositeOperation = 'source-over';
    bigGlow(sx, sy, 62 * KS, 'rgba(255,255,250,1)', 'rgba(255,250,235,0.85)');
    g.fillStyle = '#fffdf6'; g.beginPath(); g.arc(sx, sy, 12 * KS, 0, 6.283); g.fill();
  } else if (dusk) {
    // low orange sun: big warm halo under the clouds, bright band along the horizon, lit cloud undersides
    bigGlow(sx, sy, 520 * KS, 'rgba(255,168,88,0.94)', 'rgba(255,132,62,0.34)');
    for (var oxh2 = -W; oxh2 <= W; oxh2 += W) {
      var hg2 = g.createRadialGradient(sx + oxh2, H * 0.5, 0, sx + oxh2, H * 0.5, 390 * KS);
      hg2.addColorStop(0, 'rgba(255,196,120,0.62)'); hg2.addColorStop(0.45, 'rgba(240,150,110,0.22)'); hg2.addColorStop(1, 'rgba(240,150,110,0)');
      g.save(); g.beginPath(); g.rect(0, H * 0.30, W, H * 0.22); g.clip(); g.fillStyle = hg2; g.fillRect(0, H * 0.30, W, H * 0.22); g.restore();
    }
    // 40 faint early stars high up
    for (var st = 0; st < 40; st++) {
      g.fillStyle = 'rgba(230,235,250,' + (0.12 + rnd1(st * 3.1) * 0.25) + ')';
      g.fillRect(rnd1(st * 2.3 + 4) * W, rnd1(st * 5.1 + 7) * H * 0.22, 1.5, 1.5);
    }
    stampClouds(g, W, H, 1, su);
    // warm bloom spreading over the clouds around the low sun
    g.globalCompositeOperation = 'lighter';
    bigGlow(sx, sy, 320 * KS, 'rgba(255,150,76,0.30)', 'rgba(255,120,60,0.08)');
    g.globalCompositeOperation = 'source-over';
    bigGlow(sx, sy, 84 * KS, 'rgba(255,230,176,1)', 'rgba(255,206,136,0.85)');
    g.fillStyle = '#fff4d2'; g.beginPath(); g.arc(sx, sy, 14 * KS, 0, 6.283); g.fill();
  } else {
    // stars
    for (var s2 = 0; s2 < 300; s2++) {
      var sx2 = rnd1(s2 * 2.3 + 4) * W, sy2 = rnd1(s2 * 5.1 + 7) * H * 0.45;
      var br = 0.25 + rnd1(s2 * 7.7) * 0.55;
      g.fillStyle = 'rgba(220,230,250,' + br + ')'; g.fillRect(sx2, sy2, 1.5, 1.5);
    }
    // dim night cloud banks near the horizon
    stampClouds(g, W, H, 2, su);
    // moon with halo
    bigGlow(sx, sy, 140 * KS, 'rgba(200,220,255,0.45)', 'rgba(140,170,220,0.12)');
    g.fillStyle = '#f2f4f8'; g.beginPath(); g.arc(sx, sy, 16 * KS, 0, 6.283); g.fill();
    g.fillStyle = 'rgba(190,198,215,0.6)'; g.beginPath(); g.arc(sx - 5 * KS, sy - 4 * KS, 4 * KS, 0, 6.283); g.arc(sx + 6 * KS, sy + 5 * KS, 3 * KS, 0, 6.283); g.fill();
    // city glow at horizon
    var cg = g.createLinearGradient(0, H * 0.44, 0, H * 0.51);
    cg.addColorStop(0, 'rgba(255,170,90,0)'); cg.addColorStop(1, 'rgba(255,160,80,0.30)');
    g.fillStyle = cg; g.fillRect(0, H * 0.44, W, H * 0.07);
  }
  return k.c;
}
function getSkyTexture(phase, renderer, pmrem) {
  var key = phase === 2 ? 'night' : (phase === 1 ? 'dusk' : 'day');
  if (!SKY[key]) {
    var tex = cvTex(buildSkyCanvas(phase), true, false);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
    SKY[key] = { bg: tex, env: null };
  }
  if (!SKY[key].env && pmrem) {
    try {
      var rt = pmrem.fromEquirectangular(SKY[key].bg);
      SKY[key].env = rt.texture;
    } catch (e) { SKY[key].env = null; }
  }
  return SKY[key];
}

/* ================= round 13: procedural surface noise + aerial-perspective fog scatter (shader hooks) =================
   Both are pure procedural GLSL injected through onBeforeCompile: no textures, no external files, no extra draw calls.
   The surface noise is a world-space (or object-space for the car) hash value-noise fbm that fades dust / grime /
   fine grit into diffuseColor and — on standard/physical materials — varies roughnessFactor.
   The fog scatter replaces <fog_fragment> so distant geometry takes a warm Mie-like tint toward the sun direction. */
var PROC_NOISE_GLSL = [
  'float pnHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }',
  'float pnVal(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
  '  float a = pnHash(i), b = pnHash(i + vec2(1.0, 0.0)), c = pnHash(i + vec2(0.0, 1.0)), d = pnHash(i + vec2(1.0, 1.0));',
  '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }',
  'float pnFbm(vec2 p){ return 0.62 * pnVal(p) + 0.38 * pnVal(p * 2.31 + 4.7); }'
].join('\n');

function installProcNoise(mat, opt) {
  if (!mat || mat.userData.procNoise) { return mat; }
  opt = opt || {};
  var sc = (opt.scale === undefined ? 0.35 : opt.scale);
  var dust = (opt.dust === undefined ? 0.10 : opt.dust);
  var grit = (opt.grit === undefined ? 0.045 : opt.grit);
  var rgh = (opt.rough === undefined ? 0.0 : opt.rough);
  var lift = (opt.lift === undefined ? 0.0 : opt.lift);
  var local = !!opt.local;
  var tag = '|pn' + sc + '_' + dust + '_' + grit + '_' + rgh + '_' + lift + '_' + (local ? 1 : 0);
  mat.userData.procNoise = { scale: sc, dust: dust, grit: grit, rough: rgh, lift: lift, local: local };
  var prevOBC = mat.onBeforeCompile;
  var prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (shader) {
    if (prevOBC && prevOBC !== THREE.Material.prototype.onBeforeCompile) { prevOBC.call(mat, shader); }
    shader.vertexShader = 'varying vec3 vPNPos;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n  vPNPos = ' + (local ? 'position' : '(modelMatrix * vec4(transformed, 1.0)).xyz') + ';');
    var inj = '#include <color_fragment>\n  {\n' +
      '    vec2 pnP = (vPNPos.xz + vec2(vPNPos.y * 0.37, vPNPos.y * 0.53)) * ' + sc.toFixed(3) + ';\n' +
      '    float pnA = pnFbm(pnP);\n' +
      '    float pnB = pnVal(pnP * 3.7 + 17.3);\n' +
      '    float pnDirt = smoothstep(0.40, 0.86, pnA);\n' +
      '    diffuseColor.rgb *= (1.0 + ' + grit.toFixed(3) + ' * (pnB - 0.5) * 2.0) * (1.0 - ' + dust.toFixed(3) + ' * pnDirt + ' + lift.toFixed(3) + ' * pnDirt * pnB);\n' +
      '  }';
    shader.fragmentShader = 'varying vec3 vPNPos;\n' + PROC_NOISE_GLSL + '\n' + shader.fragmentShader.replace('#include <color_fragment>', inj);
    if (rgh > 0) {
      var injR = '#include <roughnessmap_fragment>\n  {\n' +
        '    vec2 pnR = (vPNPos.xz + vec2(vPNPos.y * 0.31, 3.0)) * ' + (sc * 0.83).toFixed(3) + ';\n' +
        '    float pnRn = pnFbm(pnR);\n' +
        '    roughnessFactor = clamp(roughnessFactor * (' + (1 - rgh).toFixed(3) + ' + ' + (2 * rgh).toFixed(3) + ' * pnRn), 0.02, 1.0);\n' +
        '  }';
      shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', injR);
    }
  };
  mat.customProgramCacheKey = function () {
    var base = (prevKey && prevKey !== THREE.Material.prototype.customProgramCacheKey) ? prevKey.call(mat) : '';
    return base + tag;
  };
  return mat;
}

function installFogScatter(mat) {
  if (!mat || mat.userData.fogScatter) { return mat; }
  mat.userData.fogScatter = true;
  var prevOBC = mat.onBeforeCompile;
  var prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (shader) {
    if (prevOBC && prevOBC !== THREE.Material.prototype.onBeforeCompile) { prevOBC.call(mat, shader); }
    if (RND && RND.fogSun) {
      shader.uniforms.fogSunDir = RND.fogSun.dir;
      shader.uniforms.fogSunColor = RND.fogSun.color;
      shader.uniforms.fogSunMix = RND.fogSun.mix;
    }
    shader.vertexShader = 'varying vec3 vFogRay;\n' + shader.vertexShader.replace('#include <fog_vertex>',
      '#include <fog_vertex>\n  {\n    vec4 frw = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n    frw = instanceMatrix * frw;\n#endif\n    frw = modelMatrix * frw;\n    vFogRay = frw.xyz - cameraPosition;\n  }');
    var fogInj = '#ifdef USE_FOG\n  {\n' +
      '    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );\n' +
      '    float fogSunD = max( dot( normalize( vFogRay ), fogSunDir ), 0.0 );\n' +
      '    float fogSunAmt = ( pow( fogSunD, 3.0 ) * 0.60 + pow( fogSunD, 1.25 ) * 0.40 ) * fogSunMix;\n' +
      '    vec3 fogCol = mix( fogColor, fogSunColor, clamp( fogSunAmt, 0.0, 1.0 ) );\n' +
      '    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );\n' +
      '  }\n#endif';
    shader.fragmentShader = 'varying vec3 vFogRay;\nuniform vec3 fogSunDir;\nuniform vec3 fogSunColor;\nuniform float fogSunMix;\n' +
      shader.fragmentShader.replace('#include <fog_fragment>', fogInj);
  };
  mat.customProgramCacheKey = function () {
    var base = (prevKey && prevKey !== THREE.Material.prototype.customProgramCacheKey) ? prevKey.call(mat) : '';
    return base + '|fogscat';
  };
  return mat;
}

/* [03_world] builds the three.js scene from the map data: ground, roads, markings, buildings, roofs, signs, trees, poles, signals, walls, rails */

var W3 = {
  scene: null, meshes: {}, mats: {}, fillMeshes: [], signTiles: {},
  pedestal: 0.0, shadowCasters: [], stats: {}
};
var COLOR_CACHE = {};
function C3(hex) {
  var c = COLOR_CACHE[hex];
  if (!c) { var col = new THREE.Color(hex); c = COLOR_CACHE[hex] = [col.r, col.g, col.b]; }
  return c;
}
function tint3(hex, f) { var c = C3(hex); return [c[0] * f, c[1] * f, c[2] * f]; }
function mixC3(hexA, hexB, t) { var a = C3(hexA), b = C3(hexB); return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }

function Geo() { this.pos = []; this.nrm = []; this.uv = []; this.col = []; this.idx = []; this.nv = 0; }
Geo.prototype.quad = function (a, b, c, d, uvs, cols, nrm) {
  var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  var l = Math.hypot(nx, ny, nz) || 1;
  if (nrm) {
    // keep the triangle winding consistent with the explicit normal (DoubleSide flips lighting on back faces)
    if (nx * nrm[0] + ny * nrm[1] + nz * nrm[2] < 0) {
      var tb = b; b = d; d = tb;
      if (uvs) { var tu = uvs[1]; uvs[1] = uvs[3]; uvs[3] = tu; }
      if (cols && Array.isArray(cols[0])) { var tc = cols[1]; cols[1] = cols[3]; cols[3] = tc; }
    }
    nx = nrm[0]; ny = nrm[1]; nz = nrm[2];
  } else { nx /= l; ny /= l; nz /= l; }
  var pts = [a, b, c, d];
  var perCol = cols && Array.isArray(cols[0]);
  for (var k = 0; k < 4; k++) {
    this.pos.push(pts[k][0], pts[k][1], pts[k][2]);
    this.nrm.push(nx, ny, nz);
    if (uvs) { this.uv.push(uvs[k][0], uvs[k][1]); } else { this.uv.push(0, 0); }
    var cc = perCol ? cols[k] : cols; this.col.push(cc[0], cc[1], cc[2]);
  }
  this.idx.push(this.nv, this.nv + 1, this.nv + 2, this.nv, this.nv + 2, this.nv + 3);
  this.nv += 4;
};
Geo.prototype.tri = function (a, b, c, uvs, cols, nrm) {
  var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  var l = Math.hypot(nx, ny, nz) || 1;
  if (nrm) { nx = nrm[0]; ny = nrm[1]; nz = nrm[2]; } else { nx /= l; ny /= l; nz /= l; }
  var pts = [a, b, c];
  var perCol = cols && Array.isArray(cols[0]);
  for (var k = 0; k < 3; k++) {
    this.pos.push(pts[k][0], pts[k][1], pts[k][2]);
    this.nrm.push(nx, ny, nz);
    if (uvs) { this.uv.push(uvs[k][0], uvs[k][1]); } else { this.uv.push(0, 0); }
    var cc = perCol ? cols[k] : cols; this.col.push(cc[0], cc[1], cc[2]);
  }
  this.idx.push(this.nv, this.nv + 1, this.nv + 2);
  this.nv += 3;
};
Geo.prototype.box = function (cx, cy, cz, hx, hy, hz, col, rot) {
  // axis-aligned box centre (cx, cy, cz), half sizes; optional rot = rotation about Y (radians, three Y)
  var cs = rot ? Math.cos(rot) : 1, sn = rot ? Math.sin(rot) : 0;
  function P(dx, dy, dz) { return [cx + dx * cs + dz * sn, cy + dy, cz - dx * sn + dz * cs]; }
  var a = P(-hx, -hy, -hz), b = P(hx, -hy, -hz), c = P(hx, hy, -hz), d = P(-hx, hy, -hz);
  var e = P(-hx, -hy, hz), f = P(hx, -hy, hz), g = P(hx, hy, hz), h = P(-hx, hy, hz);
  var top = col[0] > 0.2 ? tint3Arr(col, 1.08) : col;
  this.quad(e, f, g, h, null, col);            // +z
  this.quad(b, a, d, c, null, col);            // -z
  this.quad(f, b, c, g, null, col);            // +x
  this.quad(a, e, h, d, null, col);            // -x
  this.quad(h, g, c, d, null, top);            // +y
};
function tint3Arr(c, f) { return [c[0] * f, c[1] * f, c[2] * f]; }
Geo.prototype.toMesh = function (mat, cast, recv, raw) {
  // round 10: every world mesh built while W3.conform is on is dropped onto the real terrain — each vertex column
  // rises by TER(x, y) (map y = -three z). Vertical columns share x,z so walls stay vertical; bases touch the ground exactly.
  if (W3.conform && !raw) {
    var pp = this.pos;
    for (var ti = 0; ti < pp.length; ti += 3) { pp[ti + 1] += TER(pp[ti], -pp[ti + 2]); }
  }
  var g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
  g.setIndex(this.nv > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
  g.computeBoundingSphere();
  var m = new THREE.Mesh(g, mat);
  m.castShadow = !!cast; m.receiveShadow = !!recv;
  return m;
};

/* ribbon along a map polyline between offsets offA (left normal n=(-ty,tx)) and offB */
function ribbon(g, pts, offA, offB, y, uScale, vScale, col, skipFn) {
  var n = pts.length >> 1; if (n < 2) { return; }
  var acc = 0, prev = null, uW = Math.abs(offA - offB) * uScale;
  for (var i = 0; i < n; i++) {
    var i0 = i > 0 ? i - 1 : 0, i1 = i < n - 1 ? i + 1 : n - 1;
    var tx = pts[i1 * 2] - pts[i0 * 2], ty = pts[i1 * 2 + 1] - pts[i0 * 2 + 1];
    var l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    var px = pts[i * 2], py = pts[i * 2 + 1];
    var ax = px - ty * offA, ay = py + tx * offA, bx = px - ty * offB, by = py + tx * offB;
    if (prev) { acc += Math.hypot(px - prev.px, py - prev.py); }
    var cur = { ax: ax, ay: ay, bx: bx, by: by, acc: acc, px: px, py: py };
    if (prev && (!skipFn || !skipFn(i - 1))) {
      g.quad([prev.ax, y, -prev.ay], [prev.bx, y, -prev.by], [cur.bx, y, -cur.by], [cur.ax, y, -cur.ay],
        [[0, prev.acc * vScale], [uW, prev.acc * vScale], [uW, cur.acc * vScale], [0, cur.acc * vScale]], col);
    }
    prev = cur;
  }
}
/* vertical kerb/curb face along offset off from y0 to y1 */
function curbFace(g, pts, off, y0, y1, col) {
  var n = pts.length >> 1;
  for (var i = 0; i < n - 1; i++) {
    var i0 = i > 0 ? i - 1 : 0, i1 = i < n - 1 ? i + 1 : n - 1;
    var tx = pts[i1 * 2] - pts[i0 * 2], ty = pts[i1 * 2 + 1] - pts[i0 * 2 + 1];
    var l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    var ax = pts[i * 2] - ty * off, ay = pts[i * 2 + 1] + tx * off;
    var bx = pts[i * 2 + 2] - ty * off, by = pts[i * 2 + 3] + tx * off;
    g.quad([ax, y0, -ay], [bx, y0, -by], [bx, y1, -by], [ax, y1, -ay], null, col);
  }
}
function polyFan(g, flat, y, col, uvScale) {
  var n = flat.length >> 1; if (n < 3) { return; }
  var cx = 0, cy = 0;
  for (var i = 0; i < n; i++) { cx += flat[2 * i]; cy += flat[2 * i + 1]; }
  cx /= n; cy /= n;
  var cc = [cx, y, -cy];
  for (var j = 0; j < n; j++) {
    var k = (j + 1) % n;
    var a = [flat[2 * j], y, -flat[2 * j + 1]], b = [flat[2 * k], y, -flat[2 * k + 1]];
    // orient every fan triangle upward (normal +Y)
    var cr = (a[2] - cc[2]) * (b[0] - cc[0]) - (a[0] - cc[0]) * (b[2] - cc[2]);   // ny of (a-cc) x (b-cc) = az*bx - ax*bz
    if (cr < 0) { var t = a; a = b; b = t; }
    if (uvScale) {
      g.tri(cc, a, b, [[cx * uvScale, -cy * uvScale], [a[0] * uvScale, -a[2] * uvScale], [b[0] * uvScale, -b[2] * uvScale]], col, [0, 1, 0]);
    } else { g.tri(cc, a, b, null, col, [0, 1, 0]); }
  }
}
/* box aligned to heading a (map heading: forward = (sin a, cos a)); hx = half length, hz = half width */
function obbBox(g, x, y, z0, a, hl, hw, h0, h1, col, topCol) {
  // local forward = (sin a, 0, -cos a), right = (cos a, 0, sin a)
  var fx = Math.sin(a), fz = -Math.cos(a), rx = Math.cos(a), rz = Math.sin(a);
  function P(l, r, h) { return [x + fx * l + rx * r, z0 + h, -y + fz * l + rz * r]; }
  var A = P(-hl, -hw, h0), B = P(hl, -hw, h0), C = P(hl, hw, h0), D = P(-hl, hw, h0);
  var E = P(-hl, -hw, h1), F = P(hl, -hw, h1), G = P(hl, hw, h1), Hh = P(-hl, hw, h1);
  g.quad(A, B, F, E, null, col); g.quad(B, C, G, F, null, col); g.quad(C, D, Hh, G, null, col); g.quad(D, A, E, Hh, null, col);
  g.quad(Hh, G, F, E, [[0, 0], [1, 0], [1, 1], [0, 1]], topCol || col);
}

/* vertical n-gon cylinder (pole transformers, shelter posts, bollards): map centre (px,py), base yb, radius rad, height hh */
function cylGeo(g, px, py, yb, rad, hh, seg, col) {
  var q, a0, a1;
  for (q = 0; q < seg; q++) {
    a0 = 2 * Math.PI * q / seg; a1 = 2 * Math.PI * (q + 1) / seg;
    var p0 = [px + Math.cos(a0) * rad, yb, -py - Math.sin(a0) * rad];
    var p1 = [px + Math.cos(a1) * rad, yb, -py - Math.sin(a1) * rad];
    var p2 = [px + Math.cos(a1) * rad, yb + hh, -py - Math.sin(a1) * rad];
    var p3 = [px + Math.cos(a0) * rad, yb + hh, -py - Math.sin(a0) * rad];
    var nx = Math.cos((a0 + a1) / 2), nz = -Math.sin((a0 + a1) / 2);
    g.quad(p0, p1, p2, p3, null, tint3Arr(col, 0.84 + 0.22 * Math.max(0, nx * 0.7 + nz * 0.25)), [nx, 0, nz]);
  }
  var top = tint3Arr(col, 1.06);
  for (q = 0; q < seg; q++) {
    a0 = 2 * Math.PI * q / seg; a1 = 2 * Math.PI * (q + 1) / seg;
    g.tri([px, yb + hh, -py], [px + Math.cos(a0) * rad, yb + hh, -py - Math.sin(a0) * rad], [px + Math.cos(a1) * rad, yb + hh, -py - Math.sin(a1) * rad], null, top, [0, 1, 0]);
  }
}
/* round 7: clip a non-ring road polyline where it enters a roundabout's outer asphalt edge, so its ribbon and wheel
   wear stop cleanly at the ring instead of crossing the ring band (OSM ways end on the ring centreline) */
function trimRbPts(r) {
  var rbs = M.roundabouts || [];
  var pts = r.pts || r;
  if (!rbs.length) { return pts; }
  var hwR = r.w ? r.w / 2 : 0;
  for (var k = 0; k < rbs.length; k++) {
    var rb = rbs[k], R = rb.rc + rb.w / 2 - 0.05, n = pts.length >> 1;
    var d0 = Math.hypot(pts[0] - rb.x, pts[1] - rb.y), d1 = Math.hypot(pts[2 * n - 2] - rb.x, pts[2 * n - 1] - rb.y);
    if (d0 > R + 0.6 && d1 > R + 0.6) { continue; }
    // round 7: cut at the centreline distance where the ribbon's far corner meets the ring's outer edge — for an
    // oblique entry (c = |right·radial|) that distance shrinks:  d = −hw·c + sqrt(hw²c² + R² − hw²)
    var cutDist = function (px, py, ux, uy) {
      var rx = uy, ry = -ux, dx = px - rb.x, dy = py - rb.y, dl = Math.hypot(dx, dy) || 1;
      var c = Math.abs((rx * dx + ry * dy) / dl);
      return -hwR * c + Math.sqrt(Math.max(0.01, hwR * hwR * c * c + R * R - hwR * hwR));
    };
    var res = pts.slice();
    var m0 = res.length >> 1;
    // start end: if the endpoint sits near the ring and pokes past the safe radius, cut back to where the polyline crosses it
    if (d0 <= R + 0.6 && d0 > cutDist(res[0], res[1], res[0] - res[2], res[1] - res[3]) - 1e-6) {
      var u1x = res[0] - res[2], u1y = res[1] - res[3], ul1 = Math.hypot(u1x, u1y) || 1; u1x /= ul1; u1y /= ul1;
      var dCut0 = cutDist(res[0], res[1], u1x, u1y);
      for (var j = 1; j < m0; j++) {
        var xa0 = res[2 * (j - 1)], ya0 = res[2 * (j - 1) + 1], xb0 = res[2 * j], yb0 = res[2 * j + 1];
        var da0 = Math.hypot(xa0 - rb.x, ya0 - rb.y), db0 = Math.hypot(xb0 - rb.x, yb0 - rb.y);
        if (db0 <= dCut0) {
          var tt0 = (db0 === da0) ? 0 : clamp((dCut0 - da0) / (db0 - da0), 0, 1);
          var nres0 = [xa0 + (xb0 - xa0) * tt0, ya0 + (yb0 - ya0) * tt0];
          for (var jj0 = j; jj0 < m0; jj0++) { nres0.push(res[2 * jj0], res[2 * jj0 + 1]); }
          res = nres0;
          break;
        }
      }
    }
    var m = res.length >> 1;
    if (m < 2) { continue; }
    // far end (symmetric)
    var dEnd = Math.hypot(res[2 * m - 2] - rb.x, res[2 * m - 1] - rb.y);
    if (dEnd <= R + 0.6 && dEnd > cutDist(res[2 * m - 2], res[2 * m - 1], res[2 * m - 2] - res[2 * m - 4], res[2 * m - 1] - res[2 * m - 3]) - 1e-6) {
      var u2x = res[2 * m - 2] - res[2 * m - 4], u2y = res[2 * m - 1] - res[2 * m - 3], ul2 = Math.hypot(u2x, u2y) || 1; u2x /= ul2; u2y /= ul2;
      var dCut1 = cutDist(res[2 * m - 2], res[2 * m - 1], u2x, u2y);
      for (var j2 = m - 2; j2 >= 0; j2--) {
        var xa2 = res[2 * j2], ya2 = res[2 * j2 + 1], xb2 = res[2 * j2 + 2], yb2 = res[2 * j2 + 3];
        var da2 = Math.hypot(xa2 - rb.x, ya2 - rb.y), db2 = Math.hypot(xb2 - rb.x, yb2 - rb.y);
        if (da2 <= dCut1) {
          var tt2 = (db2 === da2) ? 0 : clamp((dCut1 - da2) / (db2 - da2), 0, 1);
          res[2 * j2 + 2] = xa2 + (xb2 - xa2) * tt2; res[2 * j2 + 3] = ya2 + (yb2 - ya2) * tt2;
          res = res.slice(0, 2 * (j2 + 2));
          break;
        }
      }
    }
    if (res.length >= 4) { return res; }
  }
  return pts;
}
function inRbOuter(x, y, pad) {
  var rbs = M.roundabouts || [];
  for (var k = 0; k < rbs.length; k++) {
    var rb = rbs[k];
    if (Math.hypot(x - rb.x, y - rb.y) < rb.ro + (pad || 0.15)) { return true; }
  }
  return false;
}

/* ---------- sky/lights state holder ---------- */
function addToScene(mesh, opts) {
  opts = opts || {};
  mesh.userData.mirror = opts.mirror !== false;
  if (opts.mirror !== false) { mesh.layers.enable(2); }
  if (opts.fill) { W3.fillMeshes.push(mesh); }
  W3.scene.add(mesh);
  return mesh;
}

/* =========================================================================================
   GROUND
   ========================================================================================= */
function buildGround() {
  W3.conform = true;          // round 10: from here until buildLandmarksR9() the world meshes are conformed to TER(x, y)
  if (TERR) {
    // real terrain surface: an 80x80 grid mesh on the baked DEM (same diagonal triangulation as TER(), so roads,
    // sidewalks, buildings and signs displaced by TER sit exactly on the ground). Vertex colours reuse the 64 m
    // lawn/farm patchwork the flat ground had.
    var tw = TERR.w, th = TERR.hn, tp = [], tc = [], tn = [], ti = [];
    var coreCols = ['#8a9474', '#848f6e', '#909a79', '#878e73', '#8d9878'];
    var farmCols = ['#9b9072', '#938969', '#a39877', '#8e8566'];
    for (var tj = 0; tj < th; tj++) {
      for (var tix = 0; tix < tw; tix++) {
        var gx = TERR.x0 + tix * TERR.cw, gy = TERR.y0 + tj * TERR.ch;
        var ghh = TERR.h[tj * tw + tix] * 0.1;
        tp.push(gx, ghh, -gy);
        var cgx = Math.floor(gx / 64) * 64, cgy = Math.floor(gy / 64) * 64;
        var gh = hsh(cgx * 0.013, cgy * 0.017, 223);
        var dc = Math.hypot(cgx + 32 - 560, cgy + 32 + 100);
        var rural = clamp((dc - 780) / 220, 0, 1);
        var ccol = rural > 0.5 ? farmCols[Math.floor(gh * farmCols.length) % farmCols.length] : coreCols[Math.floor(gh * coreCols.length) % coreCols.length];
        if (rural > 0.25 && rural < 0.75) { ccol = mixHex(coreCols[Math.floor(gh * 5) % 5], farmCols[Math.floor(gh * 4) % 4], rural); }
        var cc = C3(ccol);
        // slight darkening in the hollows / river corridor, lighter on the hill tops
        var hk = 0.94 + clamp(ghh * 0.0012, -0.05, 0.10);
        tc.push(cc[0] * hk, cc[1] * hk, cc[2] * hk);
        var iL = tix > 0 ? tix - 1 : tix, iR = tix < tw - 1 ? tix + 1 : tix;
        var jD = tj > 0 ? tj - 1 : tj, jU = tj < th - 1 ? tj + 1 : tj;
        var hx = (TERR.h[tj * tw + iR] - TERR.h[tj * tw + iL]) * 0.1 / ((iR - iL) * TERR.cw);
        var hy = (TERR.h[jU * tw + tix] - TERR.h[jD * tw + tix]) * 0.1 / ((jU - jD) * TERR.ch);
        var nl = Math.hypot(hx, 1, hy);
        tn.push(-hx / nl, 1 / nl, hy / nl);
      }
    }
    for (var tj2 = 0; tj2 < th - 1; tj2++) {
      for (var ti2 = 0; ti2 < tw - 1; ti2++) {
        var va = tj2 * tw + ti2, vb = va + 1, vc = va + tw + 1, vd = va + tw;
        ti.push(va, vb, vc, va, vc, vd);
      }
    }
    // thin skirt around the patchwork so its edge drops to the outer base plane instead of floating
    var skirtY = (TERR.min - TERR.base) - 3.0;
    function skirtV(x, y, h) { tp.push(x, h, -y); var scc = C3('#7a816a'); tc.push(scc[0] * 0.9, scc[1] * 0.9, scc[2] * 0.9); tn.push(0, 0.2, 0); return tp.length / 3 - 1; }
    for (var si = 0; si < tw - 1; si++) {
      // south (j=0) and north (j=th-1) edges
      var x0s = TERR.x0 + si * TERR.cw, x1s = x0s + TERR.cw;
      var yS = TERR.y0, yN = TERR.y0 + (th - 1) * TERR.ch;
      var hS0 = TERR.h[0 * tw + si] * 0.1, hS1 = TERR.h[0 * tw + si + 1] * 0.1;
      var hN0 = TERR.h[(th - 1) * tw + si] * 0.1, hN1 = TERR.h[(th - 1) * tw + si + 1] * 0.1;
      var a1 = skirtV(x0s, yS, hS0), b1 = skirtV(x1s, yS, hS1), c1 = skirtV(x1s, yS, skirtY), d1 = skirtV(x0s, yS, skirtY);
      ti.push(a1, d1, c1, a1, c1, b1);
      var a2 = skirtV(x0s, yN, hN0), b2 = skirtV(x1s, yN, hN1), c2 = skirtV(x1s, yN, skirtY), d2 = skirtV(x0s, yN, skirtY);
      ti.push(a2, c2, d2, a2, b2, c2);
    }
    for (var sj = 0; sj < th - 1; sj++) {
      var y0s = TERR.y0 + sj * TERR.ch, y1s = y0s + TERR.ch;
      var xW = TERR.x0, xE = TERR.x0 + (tw - 1) * TERR.cw;
      var hW0 = TERR.h[sj * tw + 0] * 0.1, hW1 = TERR.h[(sj + 1) * tw + 0] * 0.1;
      var hE0 = TERR.h[sj * tw + tw - 1] * 0.1, hE1 = TERR.h[(sj + 1) * tw + tw - 1] * 0.1;
      var a3 = skirtV(xW, y0s, hW0), b3 = skirtV(xW, y1s, hW1), c3 = skirtV(xW, y1s, skirtY), d3 = skirtV(xW, y0s, skirtY);
      ti.push(a3, c3, d3, a3, b3, c3);
      var a4 = skirtV(xE, y0s, hE0), b4 = skirtV(xE, y1s, hE1), c4 = skirtV(xE, y1s, skirtY), d4 = skirtV(xE, y0s, skirtY);
      ti.push(a4, d4, c4, a4, c4, b4);
    }
    var tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
    tg.setAttribute('normal', new THREE.Float32BufferAttribute(tn, 3));
    tg.setAttribute('color', new THREE.Float32BufferAttribute(tc, 3));
    tg.setIndex(new THREE.Uint32BufferAttribute(ti, 1));
    tg.computeBoundingSphere();
    var tmat = new THREE.MeshLambertMaterial({ vertexColors: true });
    W3.mats.terrain = tmat;
    var tmesh = new THREE.Mesh(tg, tmat);
    tmesh.receiveShadow = true;
    addToScene(tmesh);
    W3.stats.terrain = { w: tw, h: th, tris: (tw - 1) * (th - 1) * 2 };
  } else {
    var g = new Geo();
    for (var i = 0; i < groundCells.length; i++) {
      var c = groundCells[i], x0 = c.x, x1 = c.x + c.w, y0 = c.y, y1 = c.y + c.h;
      var col = C3(c.col);
      g.quad([x0, 0, -y0], [x0, 0, -y1], [x1, 0, -y1], [x1, 0, -y0], null, col, [0, 1, 0]);
    }
    var mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    var m = g.toMesh(mat, false, true, true);
    addToScene(m);
  }

  // base plane far outside the patchwork (round 10: sunk below the lowest baked terrain)
  var bg = mkCv(64, 64), bgx = bg.g;
  bgx.fillStyle = '#7e866c'; bgx.fillRect(0, 0, 64, 64);
  for (var q = 0; q < 300; q++) { bgx.fillStyle = 'rgba(0,0,0,' + (rnd1(q) * 0.10) + ')'; bgx.fillRect(rnd1(q * 3.3) * 64, rnd1(q * 5.1) * 64, 4, 4); }
  var bt = cvTex(bg.c, true, true); bt.repeat.set(90, 90);
  var base = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000), new THREE.MeshLambertMaterial({ map: bt }));
  base.rotation.x = -Math.PI / 2;
  base.position.y = TERR ? ((TERR.min - TERR.base) - 3.05) : -0.08;
  base.position.x = TERR ? (TERR.x0 + (TERR.w - 1) * TERR.cw / 2) : 0;
  base.position.z = TERR ? -(TERR.y0 + (TERR.h - 1) * TERR.ch / 2) : 0;
  addToScene(base, { mirror: false });
}

function areaColor(t) {
  if (t === 'water') { return null; }
  if (t === 'ped') { return '#b7b1a4'; }
  if (t === 'park' || t === 'wood' || t === 'green') { return '#6d8759'; }
  if (t === 'pitch') { return '#7b8a62'; }
  if (t === 'parking') { return '#86878a'; }
  if (t === 'lu:residential') { return '#8b9474'; }
  if (t === 'lu:commercial') { return '#8f8a82'; }
  if (t === 'lu:retail') { return '#8f8a82'; }
  if (t === 'lu:construction' || t === 'construction') { return '#9a9078'; }
  if (t === 'lu:industrial' || t === 'industrial') { return '#7e7c78'; }
  if (t === 'inst') { return '#9a968c'; }
  return '#8c9078';
}
function buildAreas() {
  var g = new Geo(), gw = new Geo(), gp = new Geo();
  for (var i = 0; i < areas.length; i++) {
    var a = areas[i];
    if (a.t === 'water') {
      polyFan(gw, a.pts, 0.035, C3('#2f4f66'), 0.06);
    } else if (a.t === 'ped') {
      polyFan(gp, a.pts, 0.10, C3('#dcd6ca'), 1 / 2);
    } else {
      var col = areaColor(a.t);
      if (!col) { continue; }
      polyFan(g, a.pts, 0.03 + (i % 4) * 0.003, C3(col));
    }
  }
  var mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  W3.mats.area = mat;
  addToScene(g.toMesh(mat, false, true));
  var matP = new THREE.MeshLambertMaterial({ map: texPlaza(), vertexColors: true, side: THREE.DoubleSide });
  W3.mats.plaza = matP;
  applyGroundFade(matP, 12, 40, 0.80);
  addToScene(gp.toMesh(matP, false, true));
  var matW = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.35, envMapIntensity: 1.3, side: THREE.DoubleSide });
  addToScene(gw.toMesh(matW, false, true));
  W3.mats.water = matW;
  // streams
  var gs = new Geo();
  var swMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.10, metalness: 0.35, envMapIntensity: 1.4, side: THREE.DoubleSide });
  var gBank = new Geo();
  for (var s = 0; s < streams.length; s++) {
    var st = streams[s];
    ribbon(gs, st.pts, st.w / 2, -st.w / 2, 0.05, 1, 1, C3('#2e4d63'));
    if (st.w >= 20) {         // round 9: wide rivers get a pale stone embankment band along both banks
      ribbon(gBank, st.pts, st.w / 2 + 3.0, st.w / 2, 0.085, 1 / 4, 1 / 4, C3('#b6b0a2'));
      ribbon(gBank, st.pts, -st.w / 2, -st.w / 2 - 3.0, 0.085, 1 / 4, 1 / 4, C3('#b6b0a2'));
    }
  }
  addToScene(gs.toMesh(swMat, false, true));
  if (gBank.nv) { addToScene(gBank.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), false, true)); }
}

/* =========================================================================================
   ROADS, SIDEWALKS, MARKINGS
   ========================================================================================= */
function roadBaseColor(r) {
  if (r.pk) { return r.seed < 0.5 ? '#8e8f92' : '#929396'; }     // parking aisle: bright asphalt / concrete
  if (r.al) { return '#6c6d70'; }                                // alley: plain darker asphalt
  if (r.tn) { return '#55575b'; }                                // tunnel interior roadway
  if (r.b) { return '#5a5b5f'; }
  if (r.c === 'service' || r.c === 'track') { return '#636468'; }
  if (r.c === 'pedestrian') { return '#8f8b82'; }
  if (r.c === 'primary' || r.c === 'secondary' || r.c === 'tertiary' || r.c === 'primary_link' || r.c === 'secondary_link' || r.c === 'tertiary_link' || r.c === 'trunk' || r.c === 'motorway') { return r.seed < 0.5 ? '#7c7e84' : '#82848a'; }
  return r.seed < 0.33 ? '#88898e' : (r.seed < 0.66 ? '#8d8e93' : '#84858a');
}
function roadY(r) {
  var y = 0.06;
  if (r.pk) { y = 0.052; }
  else if (r.al) { y = 0.048; }
  else if (r.tn) { y = 0.058; }
  else if (r.b) { y = 0.074; }
  else if (r.c === 'service' || r.c === 'track') { y = 0.050; }
  else if (r.c === 'pedestrian' || r.c === 'living_street') { y = 0.054; }
  else if (r.c === 'primary' || r.c === 'primary_link' || r.c === 'trunk') { y = 0.070; }
  else if (r.c === 'secondary' || r.c === 'secondary_link') { y = 0.066; }
  else if (r.c === 'tertiary' || r.c === 'tertiary_link') { y = 0.062; }
  // round 12: per-road height stagger widened (5 steps x 0.7 mm -> 17 steps x 0.42 mm, up to 6.7 mm) so crossing / overlapping
  // ribbons never z-fight against each other once the road swaps to the glossy wet standard material
  return y + ((r.i || 0) % 17) * 0.00042;
}
function buildRoads() {
  var texA = texAsphalt();
  W3.texAsphalt = texA;
  // single asphalt texture shared across road classes: repeat unit = 6 m across / along
  var g = new Geo();
  for (var i = 0; i < roads.length; i++) {
    var r = roads[i];
    if (r.br) { continue; }        // round 9: elevated overpass roads are built by buildOverpasses()
    var rpts = r.rk ? r.pts : trimRbPts(r);   // round 7: entry ribbons stop at the ring's outer edge
    ribbon(g, rpts, r.w / 2, -r.w / 2, roadY(r), 1 / 6, 1 / 6, C3(roadBaseColor(r)));
  }
  var roadNR = texAsphaltMaps(texA.image);
  var matA = new THREE.MeshStandardMaterial({ map: texA, vertexColors: true, side: THREE.DoubleSide, roughness: 1.0, metalness: 0.02, normalMap: roadNR.nrm, normalScale: new THREE.Vector2(0.12, 0.12), roughnessMap: roadNR.rgh, envMapIntensity: 0.22 });
  applyGroundFade(matA, 55, 160, 0.70);   // far asphalt drops its grain (mips flattened) while wear patches/tracks remain
  var m = g.toMesh(matA, false, true);
  addToScene(m); W3.mats.road = matA; W3.roadMesh = m;
  // round 11: wet asphalt — a low-roughness standard material over the same road mesh, swapped in when it rains
  // (the overcast sky PMREM environment gives the long specular sheen on the wet surface)
  var matWet = new THREE.MeshStandardMaterial({ map: texA, vertexColors: true, side: THREE.DoubleSide, roughness: 0.07, metalness: 0.68, envMapIntensity: 2.4 });
  applyGroundFade(matWet, 55, 160, 0.70);
  W3.mats.roadWet = matWet;

  // sidewalks + kerbs (round 6: any sidewalk/kerb quad touching a roundabout zone is dropped, so sidewalks never cross the ring)
  var texS = texSidewalk();
  var gs = new Geo(), gk = new Geo();
  var rbsW = M.roundabouts || [];
  for (var j = 0; j < roads.length; j++) {
    var rd = roads[j];
    if (rd.br) { continue; }
    if (!(rd.sw > 0.05)) { continue; }
    var y = 0.145;
    var col = tint3('#d6d1c6', 0.94 + (rd.seed || 0) * 0.1);
    var pS = rd.pts, nS = pS.length >> 1;
    var blocked = new Array(Math.max(0, nS - 1));
    var offA = rd.w / 2 + rd.sw, offB = rd.w / 2;
    var cornerAt = function (ii, off) {
      var i0 = ii > 0 ? ii - 1 : 0, i1 = ii < nS - 1 ? ii + 1 : nS - 1;
      var tx = pS[i1 * 2] - pS[i0 * 2], ty = pS[i1 * 2 + 1] - pS[i0 * 2 + 1], l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      return [pS[ii * 2] - ty * off, pS[ii * 2 + 1] + tx * off];
    };
    for (var i2 = 0; i2 < nS - 1; i2++) {
      blocked[i2] = false;
      var cs = [cornerAt(i2, offA), cornerAt(i2, offB), cornerAt(i2, -offA), cornerAt(i2, -offB), cornerAt(i2 + 1, offA), cornerAt(i2 + 1, offB), cornerAt(i2 + 1, -offA), cornerAt(i2 + 1, -offB)];
      // 1) never inside a roundabout zone (sidewalks must not cross the ring)
      for (var q = 0; q < rbsW.length && !blocked[i2]; q++) {
        for (var c2 = 0; c2 < 8; c2++) {
          if (Math.hypot(cs[c2][0] - rbsW[q].x, cs[c2][1] - rbsW[q].y) < rbsW[q].ro + 0.6) { blocked[i2] = true; break; }
        }
      }
      // 2) never on another road's carriageway (e.g. the sidewalk between the two carriageways of a divided avenue)
      for (var c3 = 0; c3 < 8 && !blocked[i2]; c3++) {
        var qx = cs[c3][0], qy = cs[c3][1];
        var ci2 = Math.floor(qx / CELL), cj2 = Math.floor(qy / CELL);
        for (var gx2 = ci2 - 1; gx2 <= ci2 + 1 && !blocked[i2]; gx2++) {
          for (var gy2 = cj2 - 1; gy2 <= cj2 + 1 && !blocked[i2]; gy2++) {
            var arr2 = getGrid(segGrid, gx2, gy2); if (!arr2) { continue; }
            for (var ai2 = 0; ai2 < arr2.length; ai2++) {
              var sg2 = arr2[ai2]; if (sg2.ri === rd.i) { continue; }
              if (sg2.c === 'service' || sg2.c === 'track' || sg2.c === 'pedestrian' || sg2.pk || sg2.al) { continue; }
              var dx2 = sg2.x2 - sg2.x1, dy2 = sg2.y2 - sg2.y1, l22 = dx2 * dx2 + dy2 * dy2;
              var t2 = l22 > 1e-6 ? clamp(((qx - sg2.x1) * dx2 + (qy - sg2.y1) * dy2) / l22, 0, 1) : 0;
              if (Math.hypot(qx - (sg2.x1 + dx2 * t2), qy - (sg2.y1 + dy2 * t2)) < sg2.w / 2 + 0.15) { blocked[i2] = true; break; }
            }
          }
        }
      }
    }
    var sk = blocked ? function (k) { return blocked[k]; } : null;
    ribbon(gs, rd.pts, rd.w / 2 + rd.sw, rd.w / 2, y, 1 / 2, 1 / 2, col, sk);
    ribbon(gs, rd.pts, -rd.w / 2, -rd.w / 2 - rd.sw, y, 1 / 2, 1 / 2, col, sk);
    var yk0 = roadY(rd), kerbCol = C3('#a9a49a');
    var doKerb = densAt(rd.cx, rd.cy) >= 0.5;      // round 9: kerb faces only in the dense downtown core (triangle budget)
    for (var sideK = -1; sideK <= 1; sideK += 2) {
      if (!doKerb) { break; }
      var offK = sideK * rd.w / 2;
      for (var i3 = 0; i3 < nS - 1; i3++) {
        if (blocked && blocked[i3]) { continue; }
        var k0 = i3 > 0 ? i3 - 1 : 0, k1 = i3 < nS - 1 ? i3 + 1 : nS - 1;
        var ktx = pS[k1 * 2] - pS[k0 * 2], kty = pS[k1 * 2 + 1] - pS[k0 * 2 + 1], kl = Math.hypot(ktx, kty) || 1; ktx /= kl; kty /= kl;
        var kax = pS[i3 * 2] - kty * offK, kay = pS[i3 * 2 + 1] + ktx * offK;
        var kbx = pS[(i3 + 1) * 2] - kty * offK, kby = pS[(i3 + 1) * 2 + 1] + ktx * offK;
        gk.quad([kax, yk0, -kay], [kbx, yk0, -kby], [kbx, y, -kby], [kax, y, -kay], null, kerbCol);
      }
    }
  }
  var matS = new THREE.MeshLambertMaterial({ map: texS, vertexColors: true, side: THREE.DoubleSide });
  applyGroundFade(matS, 11, 34, 0.80);
  addToScene(gs.toMesh(matS, false, true));
  var matK = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  addToScene(gk.toMesh(matK, false, false));
  W3.mats.sidewalk = matS;
  W3.mats.kerb = matK;       // round 13: kerb faces get procedural dirt noise
}

/* sidewalk / plaza slab pattern is a near-field detail: blend to the flat average colour with distance
   (defeats grazing-angle tiling patterns far down the street) */
function applyGroundFade(mat, f0, f1, avg) {
  mat.onBeforeCompile = function (shader) {
    shader.vertexShader = 'varying vec3 vWPosGF;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n  vWPosGF = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = 'varying vec3 vWPosGF;\n' + shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n  {\n    float dGF = length(vWPosGF - cameraPosition);\n    float kGF = smoothstep(' + f0.toFixed(1) + ', ' + f1.toFixed(1) + ', dGF);\n    diffuseColor.rgb = mix(diffuseColor.rgb, vColor.rgb * ' + avg.toFixed(3) + ', kGF);\n  }');
  };
  mat.customProgramCacheKey = function () { return 'gfade_' + f0 + '_' + f1 + '_' + avg; };
  return mat;
}

/* carriageway wear: worn wheel tracks, asphalt repair patches and cast-iron manhole covers */
function buildRoadDetails(texA) {
  var gWear = new Geo();
  var MAN = [];
  var gDrain = new Geo(), drainN = 0;
  var cross = M.crossings || [];
  function nearCrossing(x, y, r) {
    for (var c = 0; c < cross.length; c++) {
      var dx = cross[c][0] - x, dy = cross[c][1] - y;
      if (dx * dx + dy * dy < r * r) { return true; }
    }
    return false;
  }
  // round 12: wear bands / patches / drains stop at another road's carriageway (same rule the lane paint follows) —
  // at junctions the two roads' wear layers used to overlap each other and z-fight into light dashes on the glossy wet road
  function onOtherRoadW(x, y, ri) {
    var ci = Math.floor(x / CELL), cj = Math.floor(y / CELL);
    for (var gx = ci - 1; gx <= ci + 1; gx++) {
      for (var gy = cj - 1; gy <= cj + 1; gy++) {
        var arr = getGrid(segGrid, gx, gy); if (!arr) { continue; }
        for (var ai = 0; ai < arr.length; ai++) {
          var s = arr[ai]; if (s.ri === ri) { continue; }
          var dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy;
          var t = l2 > 1e-6 ? clamp(((x - s.x1) * dx + (y - s.y1) * dy) / l2, 0, 1) : 0;
          if (Math.hypot(x - (s.x1 + dx * t), y - (s.y1 + dy * t)) <= s.w / 2 + 0.25) { return true; }
        }
      }
    }
    return false;
  }
  for (var i = 0; i < roads.length; i++) {
    var r = roads[i];
    if (r.b || r.pk || r.al || r.c === 'service' || r.c === 'track' || r.c === 'pedestrian' || r.w < 5.5) { continue; }
    if (densAt(r.cx, r.cy) < 0.5 && !(r.c === 'primary' || r.c === 'secondary' || r.c === 'tertiary' || r.c === 'trunk' || r.c === 'motorway')) { continue; }
    var y0 = roadY(r);
    var base = C3(roadBaseColor(r));
    var pts = r.rk ? r.pts : trimRbPts(r);   // round 7: no wheel wear / patches bleeding across a roundabout ring
    var n = pts.length >> 1;
    var inIdx = i;
    var skipW = function (seg) {
      var mx = (pts[2 * seg] + pts[2 * seg + 2]) * 0.5, my = (pts[2 * seg + 1] + pts[2 * seg + 3]) * 0.5;
      return onOtherRoadW(mx, my, inIdx);
    };
    // 1) wheel tracks: two slightly darker bands per lane (round 6: real lane count)
    var lanes = r.ln || Math.max(1, Math.round((r.w - (r.o ? 0.8 : 1.4)) / 3.2));
    var trA = tint3Arr(base, 0.86), trB = tint3Arr(base, 0.82);
    for (var ln = 0; ln < lanes; ln++) {
      var off = -r.w / 2 + (ln + 0.5) * r.w / lanes;
      ribbon(gWear, pts, off + 0.56, off + 0.96, y0 + 0.0075, 1 / 6, 1 /6, trA, skipW);
      ribbon(gWear, pts, off - 0.96, off - 0.56, y0 + 0.0075, 1 / 6, 1 / 6, trB, skipW);
    }
    // 1b) kerb shadow: darker band running along both carriageway edges under the sidewalk kerb
    // round 12: the wear layer sits 7-9 mm above the road (was 3-4 mm) so it never z-fights with the wet road at distance
    if (r.sw > 0.05) {
      var shA = tint3Arr(base, 0.62), shB = tint3Arr(base, 0.76);
      ribbon(gWear, pts, r.w / 2, r.w / 2 - 0.24, y0 + 0.0072, 1 / 6, 1 / 6, shA, skipW);
      ribbon(gWear, pts, r.w / 2 - 0.24, r.w / 2 - 0.60, y0 + 0.0072, 1 / 6, 1 / 6, shB, skipW);
      ribbon(gWear, pts, -r.w / 2 + 0.24, -r.w / 2, y0 + 0.0072, 1 / 6, 1 / 6, shA, skipW);
      ribbon(gWear, pts, -r.w / 2 + 0.60, -r.w / 2 + 0.24, y0 + 0.0072, 1 / 6, 1 / 6, shB, skipW);
    }
    // 2) repair patches + manholes along the polyline (deterministic per road)
    var acc = 0;
    for (var j = 0; j < n - 1; j++) {
      var x1 = pts[2 * j], y1 = pts[2 * j + 1], x2 = pts[2 * j + 2], y2 = pts[2 * j + 3];
      var dl = Math.hypot(x2 - x1, y2 - y1); if (dl < 1.0) { continue; }
      var tx = (x2 - x1) / dl, ty = (y2 - y1) / dl;
      var step = 34;
      for (var s = 6; s < dl; s += step) {
        var k = (i * 131 + j * 17 + Math.round(s)) | 0;
        var h1 = rnd1(k * 1.37), h2 = rnd1(k * 2.91 + 3.3), h3 = rnd1(k * 4.73 + 7.1);
        var px = x1 + tx * s, py = y1 + ty * s;
        // patch
        if (h1 < 0.55 && !onOtherRoadW(px, py, inIdx)) {
          var pl = 2.4 + h2 * 4.2, pw = Math.min(1.2 + h3 * 1.8, r.w - 1.2);
          if (pw > 0.8) {
            var po = (rnd1(k * 6.1) - 0.5) * (r.w - pw - 1.0);
            var pcx = px - ty * po + tx * (pl * 0.2), pcy = py + tx * po + ty * (pl * 0.2);
            var pa = [pcx - tx * pl / 2 - ty * pw / 2, pcy - ty * pl / 2 + tx * pw / 2];
            var pb = [pcx + tx * pl / 2 - ty * pw / 2, pcy + ty * pl / 2 + tx * pw / 2];
            var pc2 = [pcx + tx * pl / 2 + ty * pw / 2, pcy + ty * pl / 2 - tx * pw / 2];
            var pd = [pcx - tx * pl / 2 + ty * pw / 2, pcy - ty * pl / 2 - tx * pw / 2];
            var pcol = tint3Arr(base, h3 < 0.5 ? 0.82 : 1.07);
            var yP = y0 + 0.0088;
            gWear.quad([pa[0], yP, -pa[1]], [pb[0], yP, -pb[1]], [pc2[0], yP, -pc2[1]], [pd[0], yP, -pd[1]],
              [[pa[0] / 6, pa[1] / 6], [pb[0] / 6, pb[1] / 6], [pc2[0] / 6, pc2[1] / 6], [pd[0] / 6, pd[1] / 6]], pcol, [0, 1, 0]);
          }
        }
        // manhole
        if (h2 < 0.55 && MAN.length < 320 && !nearCrossing(px, py, 9)) {
          var mo = (rnd1(k * 8.9) - 0.5) * (r.w - 2.4);
          MAN.push([px - ty * mo, y0 + 0.018, -(py + tx * mo), h3 * 6.283]);
        }
        // storm drain grate tucked against the kerb (alternating sides), away from crossings
        if (r.sw > 0.05 && !nearCrossing(px, py, 7) && !onOtherRoadW(px, py, inIdx)) {
          var dside = rnd1(k * 5.7 + 2.3) < 0.5 ? 1 : -1;
          var doff = dside * (r.w / 2 - 0.24);
          var dcx = px - ty * doff, dcy = py + tx * doff, dl2 = 0.58, dw2 = 0.36;
          var dnx = ty, dny = -tx;
          var dq = [
            [dcx - tx * dl2 / 2 - dnx * dw2 / 2, y0 + 0.0125, -(dcy - ty * dl2 / 2 - dny * dw2 / 2)],
            [dcx + tx * dl2 / 2 - dnx * dw2 / 2, y0 + 0.0125, -(dcy + ty * dl2 / 2 - dny * dw2 / 2)],
            [dcx + tx * dl2 / 2 + dnx * dw2 / 2, y0 + 0.0125, -(dcy + ty * dl2 / 2 + dny * dw2 / 2)],
            [dcx - tx * dl2 / 2 + dnx * dw2 / 2, y0 + 0.0125, -(dcy - ty * dl2 / 2 + dny * dw2 / 2)]
          ];
          gDrain.quad(dq[0], dq[1], dq[2], dq[3], [[0, 1], [0, 0], [1, 0], [1, 1]], [1, 1, 1], [0, 1, 0]);
          drainN++;
        }
      }
      acc += dl;
    }
  }
  if (gWear.nv) {
    var matWear = new THREE.MeshLambertMaterial({ map: texA, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: THREE.DoubleSide });
    var wearMesh = addToScene(gWear.toMesh(matWear, false, true));
    W3.mats.roadWear = matWear; W3.wearMesh = wearMesh;
    // round 12: wet counterpart of the wear layer — same low-roughness overcast-sky sheen as the wet road, so the tire
    // tracks / kerb bands / repair patches read as subtle tonal wet bands instead of dark dry stripes once the road turns glossy
    var matWearWet = new THREE.MeshStandardMaterial({ map: texA, vertexColors: true, roughness: 0.16, metalness: 0.62, envMapIntensity: 2.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
    applyGroundFade(matWearWet, 55, 160, 0.70);
    W3.mats.roadWearWet = matWearWet;
  }
  if (MAN.length) {
    var mg = new THREE.CircleGeometry(0.38, 16); mg.rotateX(-Math.PI / 2);
    var mm = new THREE.MeshLambertMaterial({ map: texManhole(), transparent: true, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    var mesh = new THREE.InstancedMesh(mg, mm, MAN.length);
    var mat4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3(1, 1, 1), yAxis = new THREE.Vector3(0, 1, 0);
    for (var m = 0; m < MAN.length; m++) {
      var mh = MAN[m];
      q4.setFromAxisAngle(yAxis, mh[3]);
      v3.set(mh[0], mh[1], mh[2]);
      mat4.compose(v3, q4, s3);
      mesh.setMatrixAt(m, mat4);
    }
    mesh.instanceMatrix.needsUpdate = true; mesh.receiveShadow = true;
    scene_addDetail(mesh);
    W3.stats.manholes = MAN.length;
  }
  if (gDrain.nv) {
    var matDrain = new THREE.MeshLambertMaterial({ map: texDrain(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
    addToScene(gDrain.toMesh(matDrain, false, true));
    W3.mats.drain = matDrain;
  }
  W3.stats.drainsPlaced = drainN;
  W3.stats.roadWearVerts = gWear.nv;
}
function scene_addDetail(mesh) { mesh.layers.enable(2); W3.scene.add(mesh); return mesh; }

function buildMarkings() {
  var g = new Geo();       // white / yellow paint, vertex colours
  var colY = C3('#dcb73a'), colW = C3('#cbc8be'), colD = C3('#c3c0b6');
  var i, j;
  W3.stats.laneArrows = 0; W3.stats.crossingBars = 0; W3.stats.crossingLines = 0; W3.stats.parkingStalls = 0;
  function paintTape(ax, ay, bx, by, w, y, col) {
    if (!isFinite(ax + ay + bx + by)) { return; }
    var dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy); if (l < 1e-3) { return; }
    var nx = -dy / l * w / 2, ny = dx / l * w / 2;
    // three coords; order for upward normal: A(left at a) -> B(right at a)?? build CCW from above
    var a = [ax + nx, y, -(ay + ny)], b = [ax - nx, y, -(ay - ny)], c = [bx - nx, y, -(by - ny)], d = [bx + nx, y, -(by + ny)];
    // worn paint: per-segment brightness from a spatial hash, a few badly scuffed segments
    var hv = rnd1(Math.round(ax * 0.37 + ay * 0.71) * 1.31 + Math.round(bx * 0.53 + by * 0.29) * 0.77);
    var f0 = 0.78 + rnd1(hv * 7.3 + 1.1) * 0.22, f1 = 0.78 + rnd1(hv * 3.7 + 5.3) * 0.22;
    if (hv < 0.08) { f0 *= 0.60; f1 *= 0.64; }
    var c0 = [col[0] * f0, col[1] * f0, col[2] * f0], c1 = [col[0] * f1, col[1] * f1, col[2] * f1];
    g.quad(a, b, c, d, null, [c0, c0, c1, c1], [0, 1, 0]);
  }
  function polyQuad(p, y) {
    // p: [x0,y0, x1,y1, x2,y2, x3,y3] map coords
    var yy = y === undefined ? 0.094 : y;
    var pts = [[p[0], yy, -p[1]], [p[2], yy, -p[3]], [p[4], yy, -p[5]], [p[6], yy, -p[7]]];
    g.quad(pts[0], pts[1], pts[2], pts[3], null, colW, [0, 1, 0]);
  }
  function segNear(x, y, maxD, allowRk) {
    var ci = Math.floor(x / CELL), cj = Math.floor(y / CELL), best = null, bd = 1e9;
    for (var gx = ci - 1; gx <= ci + 1; gx++) {
      for (var gy = cj - 1; gy <= cj + 1; gy++) {
        var arr = getGrid(segGrid, gx, gy); if (!arr) { continue; }
        for (var ai = 0; ai < arr.length; ai++) {
          var s = arr[ai];
          if (s.c === 'track' || s.c === 'pedestrian' || s.pk || s.al) { continue; }
          if (s.rk && !allowRk) { continue; }
          var dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy;
          var t = l2 > 1e-6 ? clamp(((x - s.x1) * dx + (y - s.y1) * dy) / l2, 0, 1) : 0;
          var qx = s.x1 + dx * t, qy = s.y1 + dy * t, d = Math.hypot(x - qx, y - qy);
          if (d < bd) { bd = d; best = { d: d, s: s, qx: qx, qy: qy, tx: dx / (Math.sqrt(l2) || 1), ty: dy / (Math.sqrt(l2) || 1) }; }
        }
      }
    }
    return (best && bd <= maxD) ? best : null;
  }
  function onOtherRoad(x, y, ri) {
    var ci = Math.floor(x / CELL), cj = Math.floor(y / CELL);
    for (var gx = ci - 1; gx <= ci + 1; gx++) {
      for (var gy = cj - 1; gy <= cj + 1; gy++) {
        var arr = getGrid(segGrid, gx, gy); if (!arr) { continue; }
        for (var ai = 0; ai < arr.length; ai++) {
          var s = arr[ai]; if (s.ri === ri) { continue; }
          var dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy;
          var t = l2 > 1e-6 ? clamp(((x - s.x1) * dx + (y - s.y1) * dy) / l2, 0, 1) : 0;
          if (Math.hypot(x - (s.x1 + dx * t), y - (s.y1 + dy * t)) <= s.w / 2 + 0.25) { return true; }
        }
      }
    }
    return false;
  }

  /* ---- road paint: edge lines; centre line (1 lane/dir = dashed yellow, 2+ = double solid); white lane dividers ---- */
  for (i = 0; i < roads.length; i++) {
    var r = roads[i];
    if (r.rk) { continue; }                     // roundabout ring: circles drawn below
    if (r.pk || r.al) { continue; }             // parking aisles / alleys: no road markings
    var pts = r.pts, n = pts.length >> 1;
    // edge lines
    if (r.c !== 'service' && r.c !== 'track' && r.c !== 'pedestrian' && !r.b && !r.tn && r.w >= 5) {
      for (var side = -1; side <= 1; side += 2) {
        var runs = edgeRuns(r, side);
        for (var ri2 = 0; ri2 < runs.length; ri2++) {
          var run = runs[ri2];
          for (var k = 0; k + 3 < run.length; k += 4) { paintTape(run[k], run[k + 1], run[k + 2], run[k + 3], 0.16, 0.092, colD); }
        }
      }
    }
    // centre / lane lines
    var isMajM = (r.c === 'primary' || r.c === 'secondary' || r.c === 'tertiary' || r.c === 'primary_link' || r.c === 'secondary_link' || r.c === 'tertiary_link' || r.c === 'trunk' || r.c === 'motorway');
    if (r.w >= 5.6 && r.c !== 'pedestrian' && r.c !== 'service' && r.c !== 'track' && !r.b && (isMajM || densAt(r.cx, r.cy) >= 0.5)) {
      var lanes = r.ln || Math.max(1, Math.round((r.w - (r.o ? 0.8 : 1.4)) / 3.2));
      var gaps = roadGaps(r);
      var perDir = r.o ? lanes : Math.max(1, Math.floor(lanes / 2));
      var laneW = r.o ? (r.w - 0.8) / lanes : (r.w - 1.4) / (perDir * 2);
      var divOffs = [], kk;
      if (r.o) { for (kk = 1; kk < lanes; kk++) { divOffs.push(-r.w / 2 + 0.4 + kk * laneW); } }
      else if (perDir >= 2) { for (kk = 1; kk < perDir; kk++) { divOffs.push(0.7 + kk * laneW); divOffs.push(-(0.7 + kk * laneW)); } }
      for (j = 0; j < n - 1; j++) {
        if (r.skipC && r.skipC[j]) { continue; }
        var x1 = pts[2 * j], y1 = pts[2 * j + 1], x2 = pts[2 * j + 2], y2 = pts[2 * j + 3];
        var dl = Math.hypot(x2 - x1, y2 - y1); if (dl < 0.5) { continue; }
        var tx = (x2 - x1) / dl, ty = (y2 - y1) / dl;
        (function (x1, y1, tx, ty, dl, r, lanes, perDir, divOffs) {
          segVisible(gaps[j], function (ta, tb) {
            var ax = x1 + tx * dl * ta, ay = y1 + ty * dl * ta, bx = x1 + tx * dl * tb, by = y1 + ty * dl * tb;
            var runLen = dl * (tb - ta);
            if (!r.o) {
              if (perDir <= 1) {
                // 1 lane each way: dashed yellow centre line (3 m dash / 3 m gap)
                var s = 0;
                while (s < runLen) {
                  var e = Math.min(runLen, s + 3.0);
                  var mxq = ax + (bx - ax) * ((s + e) * 0.5 / runLen), myq = ay + (by - ay) * ((s + e) * 0.5 / runLen);
                  if (!inRbOuter(mxq, myq)) { paintTape(ax + (bx - ax) * (s / runLen), ay + (by - ay) * (s / runLen), ax + (bx - ax) * (e / runLen), ay + (by - ay) * (e / runLen), 0.13, 0.094, colY); }
                  s += 6.0;
                }
              } else {
                for (var sgn = -1; sgn <= 1; sgn += 2) {
                  var ox = -ty * 0.13 * sgn, oy = tx * 0.13 * sgn;
                  if (inRbOuter((ax + bx) / 2 + ox, (ay + by) / 2 + oy)) { continue; }
                  paintTape(ax + ox, ay + oy, bx + ox, by + oy, 0.12, 0.094, colY);
                }
              }
            }
            // white dashed lane dividers (3 m dash / 5 m gap)
            for (var di = 0; di < divOffs.length; di++) {
              var off = divOffs[di], ox2 = -ty * off, oy2 = tx * off;
              var s2 = 0;
              while (s2 < runLen) {
                var e2 = Math.min(runLen, s2 + 3.0);
                var mxw = ax + (bx - ax) * ((s2 + e2) * 0.5 / runLen) + ox2, myw = ay + (by - ay) * ((s2 + e2) * 0.5 / runLen) + oy2;
                if (!inRbOuter(mxw, myw)) { paintTape(ax + (bx - ax) * (s2 / runLen) + ox2, ay + (by - ay) * (s2 / runLen) + oy2, ax + (bx - ax) * (e2 / runLen) + ox2, ay + (by - ay) * (e2 / runLen) + oy2, 0.13, 0.093, colW); }
                s2 += 8.0;
              }
            }
          });
        })(x1, y1, tx, ty, dl, r, lanes, perDir, divOffs);
      }
    }
  }

  /* ---- zebra crossings from the real footway=crossing lines (140) ---- */
  var drawnCross = [];
  function zebra(cx0, cy0, bdx, bdy, wdx, wdy, span, yC, seedI) {
    var barLen = 4.0, barW = 0.5, pitch = 1.0;
    var nbars = Math.max(2, Math.floor((span - 0.1) / pitch));
    var startU = -(nbars * pitch - (pitch - barW)) / 2;
    for (var bj = 0; bj < nbars; bj++) {
      var u0 = startU + bj * pitch, u1 = u0 + barW, hl = barLen / 2;
      var ax = cx0 + wdx * u0 - bdx * hl, ay = cy0 + wdy * u0 - bdy * hl;
      var bx = cx0 + wdx * u0 + bdx * hl, by = cy0 + wdy * u0 + bdy * hl;
      var cx2 = cx0 + wdx * u1 + bdx * hl, cy2 = cy0 + wdy * u1 + bdy * hl;
      var dx2 = cx0 + wdx * u1 - bdx * hl, dy2 = cy0 + wdy * u1 - bdy * hl;
      var cwf = 0.80 + rnd1(seedI * 7.1 + bj * 3.3) * 0.20;
      if (rnd1(seedI * 2.9 + bj * 5.7) < 0.12) { cwf *= 0.72; }
      var cwC = [colW[0] * cwf, colW[1] * cwf, colW[2] * cwf];
      g.quad([ax, yC, -ay], [bx, yC, -by], [cx2, yC, -cy2], [dx2, yC, -dy2], null, cwC, [0, 1, 0]);
    }
    W3.stats.crossingBars += nbars;
  }
  var cLines = M.crossingLines || [];
  for (var cli = 0; cli < cLines.length; cli++) {
    var cl = cLines[cli];
    if (cl.u) { continue; }                      // unmarked crossing: no zebra paint
    var cp = cl.p, cn = cp.length >> 1;
    if (cn < 2) { continue; }
    var mx = 0, my = 0;
    for (j = 0; j < cn; j++) { mx += cp[2 * j]; my += cp[2 * j + 1]; }
    mx /= cn; my /= cn;
    var nb = segNear(mx, my, 12, false);
    if (!nb) { continue; }
    var wdx = cp[2 * cn - 2] - cp[0], wdy = cp[2 * cn - 1] - cp[1];
    var wl = Math.hypot(wdx, wdy) || 1; wdx /= wl; wdy /= wl;
    // clip the walking line to the carriageway strip (across offset within ±w/2)
    var nx0 = nb.ty, ny0 = -nb.tx;
    var clip = [], span = 0;
    for (j = 0; j < cn; j++) {
      var px = cp[2 * j], py = cp[2 * j + 1];
      var u = (px - nb.qx) * nx0 + (py - nb.qy) * ny0;
      if (Math.abs(u) <= nb.s.w / 2 - 0.25) { clip.push([px, py]); }
    }
    if (clip.length < 2) {
      var p0x = cp[0], p0y = cp[1], p1x = cp[2 * cn - 2], p1y = cp[2 * cn - 1];
      var uA = (p0x - nb.qx) * nx0 + (p0y - nb.qy) * ny0, uB = (p1x - nb.qx) * nx0 + (p1y - nb.qy) * ny0;
      var lim = nb.s.w / 2 - 0.3;
      if ((uA > lim && uB > lim) || (uA < -lim && uB < -lim)) { continue; }
      var t0 = 0, t1 = 1;
      if (uA < -lim) { t0 = (-lim - uA) / (uB - uA); } else if (uA > lim) { t0 = (lim - uA) / (uB - uA); }
      if (uB < -lim) { t1 = (-lim - uA) / (uB - uA); } else if (uB > lim) { t1 = (lim - uA) / (uB - uA); }
      if (t1 < t0) { var tt0 = t0; t0 = t1; t1 = tt0; }
      clip = [[p0x + (p1x - p0x) * t0, p0y + (p1y - p0y) * t0], [p0x + (p1x - p0x) * t1, p0y + (p1y - p0y) * t1]];
    }
    var cxm = 0, cym = 0;
    for (j = 0; j < clip.length; j++) { cxm += clip[j][0]; cym += clip[j][1]; }
    cxm /= clip.length; cym /= clip.length;
    for (j = 0; j + 1 < clip.length; j++) { span += Math.hypot(clip[j + 1][0] - clip[j][0], clip[j + 1][1] - clip[j][1]); }
    span = Math.min(span, nb.s.w - 0.5);
    // bar axis = road tangent made perpendicular to the walking direction
    var bdx = nb.tx - (nb.tx * wdx + nb.ty * wdy) * wdx, bdy = nb.ty - (nb.tx * wdx + nb.ty * wdy) * wdy;
    var bl = Math.hypot(bdx, bdy);
    if (bl < 0.4) { bdx = nb.tx; bdy = nb.ty; bl = 1; }
    bdx /= bl; bdy /= bl;
    var cwdx = clip[clip.length - 1][0] - clip[0][0], cwdy = clip[clip.length - 1][1] - clip[0][1];
    var cwl = Math.hypot(cwdx, cwdy) || 1; wdx = cwdx / cwl; wdy = cwdy / cwl;
    if (span >= 1.2) {
      zebra(cxm, cym, bdx, bdy, wdx, wdy, span, roadY(nb.s) + 0.014, cli + 3);
      drawnCross.push([cxm, cym]);
      W3.stats.crossingLines++;
    }
  }
  /* node crossings with no crossing line nearby keep the round-6 rule (clipped to the carriageway) */
  for (i = 0; i < M.crossings.length; i++) {
    var cr = M.crossings[i];
    var covered = false;
    for (var dc = 0; dc < drawnCross.length; dc++) { if (Math.hypot(drawnCross[dc][0] - cr[0], drawnCross[dc][1] - cr[1]) < 7.5) { covered = true; break; } }
    if (covered) { continue; }
    var nb2 = segNear(cr[0], cr[1], 16, false);
    if (!nb2) { continue; }
    var w2 = Math.min(nb2.s.w, 22);
    var tpx = cr[0] - nb2.qx, tpy = cr[1] - nb2.qy;
    var along = clamp(tpx * nb2.tx + tpy * nb2.ty, -(w2 / 2), (w2 / 2));
    var ccx = nb2.qx + nb2.tx * along, ccy = nb2.qy + nb2.ty * along;
    var nbx = nb2.ty, nby = -nb2.tx;
    zebra(ccx, ccy, nb2.tx, nb2.ty, nbx, nby, w2 - 0.6, roadY(nb2.s) + 0.014, i + 1);
  }
  /* stop lines at signalised crossings + lane arrows (2+ lanes per direction; positions approximated) */
  function paintArrow(bx0, by0, hx, hy, rx, ry, kind, y) {
    function P(u, v) { return [bx0 + hx * u + rx * v, y, -(by0 + hy * u + ry * v)]; }
    function Q(u0, v0, u1, v1, u2, v2, u3, v3) { g.quad(P(u0, v0), P(u1, v1), P(u2, v2), P(u3, v3), null, colW, [0, 1, 0]); }
    function T(u0, v0, u1, v1, u2, v2) { g.tri(P(u0, v0), P(u1, v1), P(u2, v2), null, colW, [0, 1, 0]); }
    // round 7: wider stroke + larger head so the arrow reads from 25–40 m away in hood / cockpit view
    var hl = 1.70, sw = 0.15, hw = 0.60;
    if (kind === 'straight') {
      Q(-hl, -sw, -hl, sw, 0.62, sw, 0.62, -sw);
      T(0.62, -hw, 0.62, hw, hl, 0);
    } else {
      Q(-hl, -sw, -hl, sw, 0.06, sw, 0.06, -sw);
      Q(0.06, sw, 0.06, -sw, 0.66, -0.62, 0.92, -0.44);
      T(0.50, -1.08, 1.26, -1.16, 0.68, -0.32);
    }
  }
  for (i = 0; i < M.crossings.length; i++) {
    var crs = M.crossings[i];
    if (!crs[2]) { continue; }
    var nbS = segNear(crs[0], crs[1], 16, false);
    if (!nbS) { continue; }
    var txS = nbS.tx, tyS = nbS.ty, nxS = tyS, nyS = -txS;
    var wS = Math.min(nbS.s.w, 22);
    var colX = nbS.qx, colY = nbS.qy;
    var slOff = 4.0 + 1.3;
    for (var sds = -1; sds <= 1; sds += 2) {
      // round 6: on a one-way carriageway only the allowed approach side gets a stop line / arrows
      if (nbS.s.o && (-sds) !== nbS.s.o) { continue; }
      polyQuad([colX + txS * slOff * sds + nxS * (-wS / 2), colY + tyS * slOff * sds + nyS * (-wS / 2),
        colX + txS * (slOff - 0.45) * sds + nxS * (-wS / 2), colY + tyS * (slOff - 0.45) * sds + nyS * (-wS / 2),
        colX + txS * (slOff - 0.45) * sds + nxS * (wS / 2), colY + tyS * (slOff - 0.45) * sds + nyS * (wS / 2),
        colX + txS * slOff * sds + nxS * (wS / 2), colY + tyS * slOff * sds + nyS * (wS / 2)]);
    }
    var lnS = nbS.s.ln || 2;
    var perS = nbS.s.o ? lnS : Math.max(1, Math.floor(lnS / 2));
    if (perS >= 2 && nbS.s.w >= 10.0 && nbS.s.c !== 'service') {
      var laneWS = nbS.s.o ? (nbS.s.w - 0.8) / lnS : (nbS.s.w - 1.4) / (perS * 2);
      for (var sda = -1; sda <= 1; sda += 2) {
        if (nbS.s.o && (-sda) !== nbS.s.o) { continue; }
        var hxa = -sda * txS, hya = -sda * tyS, rxa = hya, rya = -hxa;
        var dCA = slOff + 4.3, ax0 = colX + txS * dCA * sda, ay0 = colY + tyS * dCA * sda;
        for (var la = 0; la < perS; la++) {
          // two-way: lane 0 nearest the centre line (left-turn lane); one-way: lanes span the full width, lane 0 at the left edge
          var loffa = nbS.s.o ? -((nbS.s.w - 0.8) / 2 - laneWS * (la + 0.5)) : (0.7 + laneWS * (la + 0.5));
          var axa = ax0 + rxa * loffa, aya = ay0 + rya * loffa;
          paintArrow(axa, aya, hxa, hya, rxa, rya, la === 0 ? 'left' : 'straight', roadY(nbS.s) + 0.016);
          W3.stats.laneArrows++;
        }
      }
    }
  }

  /* ---- roundabout ring paint: dashed lane divider circle + edge circles + entry yield dashes ---- */
  var rbsP = M.roundabouts || [];
  for (var rbp = 0; rbp < rbsP.length; rbp++) {
    var rb = rbsP[rbp];
    var nDash = Math.max(12, Math.round(2 * Math.PI * rb.rc / 4.0));
    for (var kd = 0; kd < nDash; kd++) {
      var a0 = 2 * Math.PI * kd / nDash, a1 = a0 + (2 * Math.PI / nDash) * 0.5;
      paintTape(rb.x + Math.cos(a0) * rb.rc, rb.y + Math.sin(a0) * rb.rc, rb.x + Math.cos(a1) * rb.rc, rb.y + Math.sin(a1) * rb.rc, 0.13, 0.094, colW);
    }
    var nEdge = 40;
    for (var ke = 0; ke < nEdge; ke++) {
      var b0 = 2 * Math.PI * ke / nEdge, b1 = 2 * Math.PI * (ke + 1) / nEdge;
      paintTape(rb.x + Math.cos(b0) * rb.ro, rb.y + Math.sin(b0) * rb.ro, rb.x + Math.cos(b1) * rb.ro, rb.y + Math.sin(b1) * rb.ro, 0.15, 0.092, colD);
      var rinE = rb.ri + 0.28;
      paintTape(rb.x + Math.cos(b0) * rinE, rb.y + Math.sin(b0) * rinE, rb.x + Math.cos(b1) * rinE, rb.y + Math.sin(b1) * rinE, 0.15, 0.092, colD);
    }
  }
  for (var yi = 0; yi < yieldLocs.length; yi++) {
    var yl = yieldLocs[yi];
    var rvx = yl.uy, rvy = -yl.ux;
    for (var od = 0.4; od < yl.w / 2 - 0.1; od += 0.85) {
      var qx = yl.x + rvx * od, qy = yl.y + rvy * od;
      paintTape(qx - rvx * 0.2, qy - rvy * 0.2, qx + rvx * 0.2, qy + rvy * 0.2, 0.45, 0.094, colW);
    }
  }

  /* ---- parking aisles: white stall dividers (approx 2.5 x 5.0 m) on both sides where the ground is clear ---- */
  for (i = 0; i < roads.length; i++) {
    var rpk = roads[i];
    if (!rpk.pk) { continue; }
    if (densAt(rpk.cx, rpk.cy) < 0.5 && rpk.cy < -1540) { continue; }   // round 9: outer parking-aisle stall paint skipped (budget)
    var pp = rpk.pts, np = pp.length >> 1, acc = 0;
    for (j = 0; j < np - 1; j++) {
      var axp = pp[2 * j], ayp = pp[2 * j + 1], bxp = pp[2 * j + 2], byp = pp[2 * j + 3];
      var dlp = Math.hypot(bxp - axp, byp - ayp); if (dlp < 0.5) { continue; }
      var txp = (bxp - axp) / dlp, typ = (byp - ayp) / dlp, nxp = -typ, nyp = txp;
      var dstart = (2.5 - (acc % 2.5)) % 2.5;
      for (var dp = dstart; dp <= dlp + 0.01; dp += 2.5) {
        var sx = axp + txp * dp, sy = ayp + typ * dp;
        for (var sdP = -1; sdP <= 1; sdP += 2) {
          var e0x = sx + nxp * sdP * (rpk.w / 2 + 0.12), e0y = sy + nyp * sdP * (rpk.w / 2 + 0.12);
          var e1x = sx + nxp * sdP * (rpk.w / 2 + 5.0), e1y = sy + nyp * sdP * (rpk.w / 2 + 5.0);
          var okP = true;
          for (var sp3 = 0; sp3 <= 2; sp3++) {
            var tq = sp3 / 2, qxp = e0x + (e1x - e0x) * tq, qyp = e0y + (e1y - e0y) * tq;
            if (onOtherRoad(qxp, qyp, rpk.i) || inBuilding(qxp, qyp) || inWater(qxp, qyp) || bldAt(qxp, qyp, 0.1).length) { okP = false; break; }
            if (sp3 === 2 && inDrivableArea(qxp, qyp) !== 'parking') { okP = false; break; }
          }
          if (!okP) { continue; }
          paintTape(e0x, e0y, e1x, e1y, 0.10, 0.088, colW);
          paintTape(e1x - txp * 0.55, e1y - typ * 0.55, e1x + txp * 0.55, e1y + typ * 0.55, 0.10, 0.088, colW);
          W3.stats.parkingStalls++;
        }
      }
      acc += dlp;
    }
  }

  var mat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
  addToScene(g.toMesh(mat, false, true));
  W3.mats.mark = mat;
}

/* ---- round 6: roundabout central island (kerb + concrete apron + grass/planting) ---- */
function buildRoundabouts() {
  var rbs = M.roundabouts || [];
  if (!rbs.length) { return; }
  var gK = new Geo(), gA = new Geo(), gI = new Geo(), gS = new Geo();
  var N = 48;
  W3.stats.roundabouts = [];
  for (var ri = 0; ri < rbs.length; ri++) {
    var rb = rbs[ri], cx = rb.x, cy = rb.y;
    var rIn = rb.ri, rOut = rb.rc - rb.w / 2 + 0.18, rG = rIn - 0.32;
    for (var k = 0; k < N; k++) {
      var a0 = 2 * Math.PI * k / N, a1 = 2 * Math.PI * (k + 1) / N;
      var c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      // concrete apron between kerb and carriageway (top at 0.150, same as sidewalk)
      gA.quad([cx + c0 * rIn, 0.150, -(cy + s0 * rIn)], [cx + c0 * rOut, 0.150, -(cy + s0 * rOut)],
        [cx + c1 * rOut, 0.150, -(cy + s1 * rOut)], [cx + c1 * rIn, 0.150, -(cy + s1 * rIn)], null, C3('#b6b1a5'), [0, 1, 0]);
      // kerb ring: outer vertical face (0.06..0.16) + top ring (rIn-0.26..rIn at 0.165)
      gK.quad([cx + c0 * rIn, 0.058, -(cy + s0 * rIn)], [cx + c1 * rIn, 0.058, -(cy + s1 * rIn)],
        [cx + c1 * rIn, 0.160, -(cy + s1 * rIn)], [cx + c0 * rIn, 0.160, -(cy + s0 * rIn)], null, C3('#a9a49a'));
      gK.quad([cx + c0 * (rIn - 0.26), 0.165, -(cy + s0 * (rIn - 0.26))], [cx + c0 * rIn, 0.165, -(cy + s0 * rIn)],
        [cx + c1 * rIn, 0.165, -(cy + s1 * rIn)], [cx + c1 * (rIn - 0.26), 0.165, -(cy + s1 * (rIn - 0.26))], null, C3('#c2bdb1'), [0, 1, 0]);
      // grass / planting bed inside the kerb
      gI.tri([cx, 0.172, -cy], [cx + c1 * rG, 0.172, -(cy + s1 * rG)], [cx + c0 * rG, 0.172, -(cy + s0 * rG)], null, C3('#5f7d49'), [0, 1, 0]);
    }
    // low shrubs / planting mounds on the island (low-poly domes)
    for (var sb = 0; sb < 6; sb++) {
      var ang = sb * 1.05 + ri * 0.9, rr = Math.max(1.5, rG * (0.28 + 0.26 * Math.abs(Math.sin(sb * 2.3 + ri * 1.7))));
      var bx = cx + Math.cos(ang) * rr, by = cy + Math.sin(ang) * rr;
      var br = Math.min(1.5, rG * 0.24) * (0.8 + 0.4 * Math.abs(Math.sin(sb * 1.3 + ri)));
      var bh = br * 0.75;
      for (var kk = 0; kk < 8; kk++) {
        var t0 = 2 * Math.PI * kk / 8, t1 = 2 * Math.PI * (kk + 1) / 8;
        gS.tri([bx + Math.cos(t0) * br, 0.20, -(by + Math.sin(t0) * br)], [bx + Math.cos(t1) * br, 0.20, -(by + Math.sin(t1) * br)], [bx, 0.20 + bh, -by], null, C3(kk % 2 ? '#3f5e35' : '#48693b'), null);
      }
    }
    W3.stats.roundabouts.push({ x: cx, y: cy, rc: rb.rc, ri: rb.ri, ro: rb.ro, w: rb.w });
  }
  var matK = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  addToScene(gK.toMesh(matK, true, true));
  var matA = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  addToScene(gA.toMesh(matA, false, true));
  var matI = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  addToScene(gI.toMesh(matI, false, true));
  var matS = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  addToScene(gS.toMesh(matS, true, false));
}

/* ---- round 6: tunnels (walls, ceiling, portals, interior lights) ---- */
function buildTunnels() {
  var gW = new Geo(), gC = new Geo(), gL = new Geo(), gP = new Geo();
  var H = 4.6, TH = 0.35, nT = 0, minY = 1e9, maxY = -1e9, nLight = 0;
  for (var i = 0; i < roads.length; i++) {
    var r = roads[i];
    if (!r.tn) { continue; }
    nT++;
    var p = r.pts, n = p.length >> 1, hw = r.w / 2;
    var y0 = roadY(r);
    var colW = C3('#8f9192'), colC = C3('#9a9fa2'), colP = C3('#9a9992');
    function addBox(x, y, z0, a, hl, hwc, h0, h1, col) { obbBox(gP, x, y, z0, a, hl, hwc, h0, h1, col); }
    // round 7: miter normals at every polyline point so the wall faces and ceiling slab stay watertight around bends
    var segN = function (jj) { var dx = p[2 * jj + 2] - p[2 * jj], dy = p[2 * jj + 3] - p[2 * jj + 1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; };
    var mit = [];
    for (var mj = 0; mj < n; mj++) {
      var nA = mj > 0 ? segN(mj - 1) : segN(0), nB = mj < n - 1 ? segN(mj) : segN(n - 2);
      var sxm = nA[0] + nB[0], sym = nA[1] + nB[1], slm = Math.hypot(sxm, sym) || 1;
      var uxm = sxm / slm, uym = sym / slm, dtm = uxm * nA[0] + uym * nA[1];
      var scm = 1 / Math.max(0.5, dtm);
      mit.push([uxm * scm, uym * scm]);
    }
    var cw2 = hw + TH + 0.55;
    // walls: inner faces along both carriageway edges + ceiling slab between the matched miter edges
    for (var j = 0; j < n - 1; j++) {
      var ax = p[2 * j], ay = p[2 * j + 1], bx = p[2 * j + 2], by = p[2 * j + 3];
      var dl = Math.hypot(bx - ax, by - ay); if (dl < 0.2) { continue; }
      var nn = segN(j), nx = nn[0], ny = nn[1];
      for (var side = -1; side <= 1; side += 2) {
        var o = hw + 0.12;
        var a0x = ax + mit[j][0] * o * side, a0y = ay + mit[j][1] * o * side;
        var b0x = bx + mit[j + 1][0] * o * side, b0y = by + mit[j + 1][1] * o * side;
        // inner wall face (normal toward the road centre)
        gW.quad([a0x, y0, -a0y], [b0x, y0, -b0y], [b0x, H, -b0y], [a0x, H, -a0y], null, colW, [-nx * side, 0, ny * side]);
      }
      var cA = [ax - mit[j][0] * cw2, H + 0.02, -(ay - mit[j][1] * cw2)], cB = [ax + mit[j][0] * cw2, H + 0.02, -(ay + mit[j][1] * cw2)];
      var cC = [bx + mit[j + 1][0] * cw2, H + 0.02, -(by + mit[j + 1][1] * cw2)], cD = [bx - mit[j + 1][0] * cw2, H + 0.02, -(by - mit[j + 1][1] * cw2)];
      gC.quad(cA, cB, cC, cD, null, colC, [0, -1, 0]);
    }
    // portals: header wall + two side pillars at both ends + name plate strip
    for (var e = 0; e < 2; e++) {
      var idx = e === 0 ? 0 : n - 1, pdx = e === 0 ? 1 : -1;
      var qx = p[2 * idx], qy = p[2 * idx + 1];
      var q2 = p[2 * (e === 0 ? 1 : Math.max(0, n - 2))], q2y = p[2 * (e === 0 ? 1 : Math.max(0, n - 2)) + 1];
      var dtx = (q2 - qx) * pdx, dty = (q2y - qy) * pdx, dtl = Math.hypot(dtx, dty) || 1;
      var ntx = dtx / dtl, nty = dty / dtl;           // pointing into the tunnel
      var pnx = -nty, pny = ntx;
      var ang = Math.atan2(ntx, nty);
      // header wall above the opening (from H to H+2.2)
      obbBox(gP, qx, qy, H + 0.02, ang, 0.35, hw + TH + 0.6, 0, 2.1, colP);
      // side pillars
      for (var ps = -1; ps <= 1; ps += 2) {
        var px3 = qx + pnx * (hw + TH * 0.5 + 0.25) * ps, py3 = qy + pny * (hw + TH * 0.5 + 0.25) * ps;
        obbBox(gP, px3, py3, y0, ang, 0.38, 0.42, 0, H + 0.5, colP);
      }
    }
    // interior ceiling lights: small warm boxes every ~9 m along the centre line
    var acc = 0;
    for (var jl = 0; jl < n - 1; jl++) {
      var lx1 = p[2 * jl], ly1 = p[2 * jl + 1], lx2 = p[2 * jl + 2], ly2 = p[2 * jl + 3];
      var len = Math.hypot(lx2 - lx1, ly2 - ly1);
      var stepL = 9.0, d0 = (stepL - (acc % stepL)) % stepL;
      for (var dl2 = d0; dl2 <= len; dl2 += stepL) {
        var t = dl2 / (len || 1), mx = lx1 + (lx2 - lx1) * t, my = ly1 + (ly2 - ly1) * t;
        var la = Math.atan2(lx2 - lx1, ly2 - ly1);
        // round 7: long slim strip lights — mostly cool white, every third one warm, like a real Korean road tunnel
        obbBox(gL, mx, my, H - 0.15, la, 0.70, 0.13, 0, 0.07, (nLight % 3 === 0) ? C3('#ffe6b2') : C3('#e8f2ff'));
        nLight++;
      }
      acc += len;
    }
    minY = Math.min(minY, y0); maxY = Math.max(maxY, H + 2.2);
  }
  if (!nT) { return; }
  var matW = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  addToScene(gW.toMesh(matW, true, true));
  // round 7: cool self-lit concrete ceiling so the under-side reads as pale tunnel concrete instead of warm brown
  var matC = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x414a4e, emissiveIntensity: 1.0 });
  var meshC = gC.toMesh(matC, true, true);
  addToScene(meshC);
  W3.mats.tunnelCeil = matC;
  var matP = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  addToScene(gP.toMesh(matP, true, true));
  var matL = new THREE.MeshBasicMaterial({ vertexColors: true });
  addToScene(gL.toMesh(matL, false, false));
  // stats for the browser verification: ceiling slab height and tunnel count
  var bbC = new THREE.Box3().setFromBufferAttribute(meshC.geometry.attributes.position);
  W3.stats.tunnels = nT;
  W3.stats.tunnelCeilY = [Math.round(bbC.min.y * 100) / 100, Math.round(bbC.max.y * 100) / 100];
  W3.stats.tunnelLightCount = gL.nv / 20;
}

/* =========================================================================================
   BUILDINGS
   ========================================================================================= */
function bldVariant(b) {
  if (b.pal === 12) { return 'apt'; }
  if (b.house) { return 'house'; }
  if (b.villa) { return 'plain'; }
  if (b.k === 'school' || b.k === 'university' || b.k === 'college' || b.k === 'hospital' || b.k === 'office' || b.k === 'commercial' || b.k === 'retail' || b.k === 'hotel' || b.k === 'public' || b.k === 'government' || b.k === 'civic' || b.k === 'warehouse' || b.k === 'industrial' || b.k === 'church') { return 'office'; }
  return 'plain';
}
function obb2D(pts) {
  // min-area oriented bounding box: returns {cx, cy, ux, uy, L, D}
  var n = pts.length >> 1, best = null, bestA = 1e18;
  for (var i = 0; i < n; i++) {
    var x1 = pts[2 * i], y1 = pts[2 * i + 1], j = (i + 1) % n;
    var dx = pts[2 * j] - x1, dy = pts[2 * j + 1] - y1, l = Math.hypot(dx, dy);
    if (l < 0.5) { continue; }
    var ux = dx / l, uy = dy / l, vx = -uy, vy = ux;
    var minU = 1e9, maxU = -1e9, minV = 1e9, maxV = -1e9;
    for (var k = 0; k < n; k++) {
      var px = pts[2 * k], py = pts[2 * k + 1];
      var u = px * ux + py * uy, v = px * vx + py * vy;
      if (u < minU) { minU = u; } if (u > maxU) { maxU = u; } if (v < minV) { minV = v; } if (v > maxV) { maxV = v; }
    }
    var a = (maxU - minU) * (maxV - minV);
    if (a < bestA) {
      bestA = a;
      var cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
      var L = (maxU - minU) / 2, D = (maxV - minV) / 2;
      var sol = { cx: cu * ux + cv * vx, cy: cu * uy + cv * vy, ux: ux, uy: uy, L: L, D: D };
      if (L < D) { sol.ux = vx; sol.uy = vy; sol.L = D; sol.D = L; }
      best = sol;
    }
  }
  return best;
}
function buildBuildings() {
  var F = buildFacadeTextures();
  // per-material geometries: keys variant for real & fill
  var geos = {}, roofTile = new Geo(), roofFlat = new Geo(), signG = null;
  var i, k;
  // lightweight apartment balcony strip: slab top + slab lip + rail face + rail cap (4 quads = 8 tris per storey)
  function balconyRun(g, wx, wy, a, hl, z0, colSlab, colRail) {
    var ux = Math.sin(a), uy = Math.cos(a), ox = Math.cos(a), oy = -Math.sin(a);
    function P(l, r, hh) { return [wx + ux * l + ox * r, hh, -(wy + uy * l + oy * r)]; }
    g.quad(P(-hl, -0.02, z0 + 0.15), P(-hl, 0.62, z0 + 0.15), P(hl, 0.62, z0 + 0.15), P(hl, -0.02, z0 + 0.15), null, colSlab, [0, 1, 0]);
    g.quad(P(-hl, 0.62, z0), P(hl, 0.62, z0), P(hl, 0.62, z0 + 0.15), P(-hl, 0.62, z0 + 0.15), null, tint3Arr(colSlab, 0.82), [ox, 0, -oy]);
    g.quad(P(-hl, 0.62, z0 + 0.15), P(hl, 0.62, z0 + 0.15), P(hl, 0.62, z0 + 1.12), P(-hl, 0.62, z0 + 1.12), null, colRail, [ox, 0, -oy]);
    g.quad(P(-hl, 0.54, z0 + 1.12), P(-hl, 0.62, z0 + 1.12), P(hl, 0.62, z0 + 1.12), P(hl, 0.54, z0 + 1.12), null, tint3Arr(colRail, 1.25), [0, 1, 0]);
  }
  // house eave fascia board along one roof edge (map points a->b, outward normal n, top at yTop)
  function eaveStrip(g, ax, ay, bx, by, nx, ny, yTop, col) {
    g.quad([ax, yTop - 0.16, -ay], [bx, yTop - 0.16, -by], [bx, yTop + 0.01, -by], [ax, yTop + 0.01, -ay], null, col, [nx, 0, -ny]);
  }
  function getG(variant, vi, fill) { var key = variant + vi + (fill ? '_f' : ''); if (!geos[key]) { geos[key] = new Geo(); } return geos[key]; }
  var roofTiles = new Geo();     // houses (tile texture)
  var roofSlabs = new Geo();     // flat roofs (gravel texture)
  var signQuads = [];            // (round 9, unused from round 10) collect [cx, cz, nx, nz, w, h, y, uvRect]
  var signQuadsPages = [];       // round 10: per shop-atlas page quads of every real OSM name signboard
  W3.nameSignStats = { placedWall: 0, placedPost: 0, atlasPages: 0 };
  W3.signIndex = [];
  var SPLAN = getSignPlan();
  var eaveReal = new Geo(), eaveFill = new Geo();      // house eave fascia boards
  var balcReal = new Geo(), balcFill = new Geo();      // apartment balcony slabs + rails
  var shopTrim = new Geo();                             // shop pilasters / lintel / awnings
  var signFrame = new Geo();                            // sign box sides
  var entrG = new Geo();                               // ground-floor entrances (steps, door, canopy, posts)
  // ground-floor entrance facing the nearest road: two treads, door surround, glass door leaves, canopy slab on two posts
  function entranceFor(b, pts, n, wallC, vUp) {
    var nb0 = nearestSeg(b.cx, b.cy, 1);
    if (!nb0 || nb0.d > 28) { return; }
    var bi0 = -1, bd0 = 1e9, bLong = -1, bLongLen = 0;
    for (var k = 0; k < n; k++) {
      var k5 = (k + 1) % n;
      var mx = (pts[2 * k] + pts[2 * k5]) / 2, my = (pts[2 * k + 1] + pts[2 * k5 + 1]) / 2;
      var sl0 = Math.hypot(pts[2 * k5] - pts[2 * k], pts[2 * k5 + 1] - pts[2 * k + 1]);
      if (sl0 > bLongLen) { bLongLen = sl0; bLong = k; }
      if (sl0 < 4.0) { continue; }
      var d0 = Math.hypot(mx - nb0.qx, my - nb0.qy);
      if (d0 < bd0) { bd0 = d0; bi0 = k; }
    }
    if (bi0 < 0) { bi0 = bLong; }
    if (bi0 < 0) { return; }
    var k6 = (bi0 + 1) % n;
    var sx1 = pts[2 * bi0], sy1 = pts[2 * bi0 + 1], sx2 = pts[2 * k6], sy2 = pts[2 * k6 + 1];
    var sl = Math.hypot(sx2 - sx1, sy2 - sy1);
    if (sl < 3.6) { return; }
    if (ew > sl * 0.8) { ew = sl * 0.8; }
    var ux = (sx2 - sx1) / sl, uy = (sy2 - sy1) / sl, onx = uy, ony = -ux;   // outward normal (CCW)
    var ecx = (sx1 + sx2) / 2, ecy = (sy1 + sy2) / 2;
    // slide the entrance along the edge toward the road snap point (projection, clamped)
    var along = clamp(((nb0.qx - ecx) * ux + (nb0.qy - ecy) * uy), -sl * 0.30, sl * 0.30);
    var ecx2 = ecx + ux * along, ecy2 = ecy + uy * along;
    var edgeA = Math.atan2(ux, uy);
    var isApt = vUp === 'apt', isShop = !!b.hasShop;
    var ew = isApt ? Math.min(3.4, sl * 0.42) : (isShop ? 2.1 : 2.5);
    if (ew < 1.5) { ew = 1.5; }
    var plant = tint3Arr(wallC, 0.78);
    var step1 = tint3Arr(C3('#b3aea2'), 0.93 + 0.12 * hsh(b.x, b.y, 71));
    var step2 = tint3Arr(C3('#c2bdb1'), 0.93 + 0.12 * hsh(b.x, b.y, 73));
    // two treads + landing
    obbBox(entrG, ecx2 + onx * 0.62, ecy2 + ony * 0.62, 0, edgeA, ew / 2 + 0.55, 0.62, 0, 0.14, tint3Arr(step1, 0.84), step1);
    obbBox(entrG, ecx2 + onx * 0.34, ecy2 + ony * 0.34, 0, edgeA, ew / 2 + 0.30, 0.42, 0, 0.28, tint3Arr(step2, 0.84), step2);
    // door surround + glass door leaves + centre mullion
    var doorC = C3('#33414f');
    obbBox(entrG, ecx2 + onx * 0.035, ecy2 + ony * 0.035, 0.28, edgeA, ew / 2 + 0.14, 0.06, 0, 2.42, plant);
    obbBox(entrG, ecx2 + onx * 0.075, ecy2 + ony * 0.075, 0.30, edgeA, ew / 2 - 0.08, 0.04, 0, 2.18, doorC);
    obbBox(entrG, ecx2 + onx * 0.105, ecy2 + ony * 0.105, 0.30, edgeA, 0.035, 0.02, 0, 2.18, tint3Arr(C3('#9aa3ac'), 0.95));
    // canopy slab + two posts (apartments get a deeper canopy)
    var dep = isApt ? 1.35 : 0.95, cw = ew / 2 + (isApt ? 0.6 : 0.45);
    var canC = isApt ? tint3Arr(wallC, 0.72) : C3('#3c434c');
    obbBox(entrG, ecx2 + onx * dep * 0.5, ecy2 + ony * dep * 0.5, 2.78, edgeA, cw, dep * 0.5, 0, 0.15, canC, tint3Arr(canC, 1.22));
    var postC = tint3Arr(C3('#4a5159'), 0.9);
    obbBox(entrG, ecx2 + onx * (dep - 0.08) - ux * (cw - 0.09), ecy2 + ony * (dep - 0.08) - uy * (cw - 0.09), 0, edgeA, 0.055, 0.055, 0, 2.78, postC);
    obbBox(entrG, ecx2 + onx * (dep - 0.08) + ux * (cw - 0.09), ecy2 + ony * (dep - 0.08) + uy * (cw - 0.09), 0, edgeA, 0.055, 0.055, 0, 2.78, postC);
    entrG.n = (entrG.n || 0) + 1;
  }
  W3.signGlowList = [];
  for (i = 0; i < buildings.length; i++) {
    var b = buildings[i];
    var fill = !!b.f;
    if (b.k === 'train_station') { continue; }   // round 9: the elevated 온양온천역 is built by buildStation()
    var pts = b.pts, n = pts.length >> 1;
    if (n < 3) { continue; }
    var area = flatPolyArea(pts);
    if (area < 0) { // make CCW
      var rev = [];
      for (k = n - 1; k >= 0; k--) { rev.push(pts[2 * k], pts[2 * k + 1]); }
      pts = rev;
    }
    var h = Math.max(2.4, b.h);
    var wbase = C3(WALLC[b.pal] || '#d8d2c6');
    var wbri = 0.86 + hsh(b.x, b.y, 31) * 0.22;            // per-building brightness (0.86 .. 1.08)
    var wsh = (hsh(b.x, b.y, 43) - 0.5) * 0.09;            // slight warm/cool shift so neighbouring walls never match exactly
    var wallC = [wbase[0] * wbri * (1 + wsh), wbase[1] * wbri * (1 + wsh * 0.25), wbase[2] * wbri * (1 - wsh)];
    var vUp = bldVariant(b);
    var shopBand = !!b.hasShop && h > 3.6;
    // per-building texture variant + horizontal phase so the same window pattern never repeats wall after wall
    var vi = hsh(b.x, b.y, 29) < 0.5 ? 0 : 1;
    var svi = hsh(b.x, b.y, 37) < 0.5 ? 0 : 1;
    var uOff = hsh(b.x, b.y, 23) * 4;
    // tall apartment towers (h >= 24 m) get their own mesh + a haze-reduced material so distant high-rises keep a
    // faint silhouette (and their lit windows at night) instead of dissolving completely into the fog
    var tallT = (!fill && vUp === 'apt' && h >= 24);
    var gUp = getG(tallT ? 'aptT' : vUp, vi, fill);
    var gSh = shopBand ? getG('shop', svi, fill) : null;
    var fu = F[vUp], fsu = F.shop;
    // walls
    var acc = 0;
    for (k = 0; k < n; k++) {
      var k2 = (k + 1) % n;
      var x1 = pts[2 * k], y1 = pts[2 * k + 1], x2 = pts[2 * k2], y2 = pts[2 * k2 + 1];
      var dx = x2 - x1, dy = y2 - y1, el = Math.hypot(dx, dy);
      if (el < 0.15) { continue; }
      var nx = dy / el, ny = -dx / el;          // outward normal (map) for CCW
      var yTop = h;
      if (shopBand) {
        var bandH = Math.min(3.4, h);
        var u0 = (acc + uOff) / fsu.tileW, u1 = (acc + uOff + el) / fsu.tileW;
        // shopfront band 0..3.4
        gSh.quad([x1, 0.02, -y1], [x2, 0.02, -y2], [x2, bandH, -y2], [x1, bandH, -y1],
          [[u0, 0], [u1, 0], [u1, 1], [u0, 1]], wallC);
        // upper storeys with the building's variant
        var uvk = vUp === 'house' ? 'plain' : vUp;
        var g0 = getG(uvk, vUp === 'house' ? (vi ^ 1) : vi, fill), f2 = F[uvk];
        var ua = (acc + uOff) / f2.tileW, ub = (acc + uOff + el) / f2.tileW;
        g0.quad([x1, bandH, -y1], [x2, bandH, -y2], [x2, yTop, -y2], [x1, yTop, -y1],
          [[ua, 0], [ub, 0], [ub, (yTop - bandH) / f2.tileH], [ua, (yTop - bandH) / f2.tileH]], wallC);
      } else {
        var vv = (acc + uOff) / fu.tileW, vw = (acc + uOff + el) / fu.tileW;
        gUp.quad([x1, 0.02, -y1], [x2, 0.02, -y2], [x2, yTop, -y2], [x1, yTop, -y1],
          [[vv, 0], [vw, 0], [vw, yTop / fu.tileH], [vv, yTop / fu.tileH]], wallC);
      }
      acc += el;
    }
    // roof
    if (b.house && h < 11 && area < 420) {
      var ob = obb2D(pts);
      if (ob) {
        var eave = 0.46, L = ob.L + eave, D = ob.D + eave, rise = Math.min(2.6, Math.max(0.9, ob.D * 0.42));
        var ux = ob.ux, uy = ob.uy, vx = -uy, vy = ux, ccx = ob.cx, ccy = ob.cy;
        var R = Math.max(0, L - D * 0.9);
        var topY = h + rise;
        var P1 = [ccx + ux * L + vx * D, ccy + uy * L + vy * D], P2 = [ccx + ux * L - vx * D, ccy + uy * L - vy * D];
        var P3 = [ccx - ux * L - vx * D, ccy - uy * L - vy * D], P4 = [ccx - ux * L + vx * D, ccy - uy * L + vy * D];
        var R1 = [ccx + ux * R, ccy + uy * R], R2 = [ccx - ux * R, ccy - uy * R];
        var rc = C3(b.houseRoof || '#4b4642');
        var uvq = function (w, hh) { var s = 1 / 2.2; return [[0, 0], [w * s, 0], [w * s, hh * s], [0, hh * s]]; };
        var slL = Math.hypot(D, rise);
        roofTiles.quad([P1[0], h, -P1[1]], [P4[0], h, -P4[1]], [R2[0], topY, -R2[1]], [R1[0], topY, -R1[1]], uvq(2 * L, slL), rc);
        roofTiles.quad([P3[0], h, -P3[1]], [P2[0], h, -P2[1]], [R1[0], topY, -R1[1]], [R2[0], topY, -R2[1]], uvq(2 * L, slL), rc);
        roofTiles.tri([P2[0], h, -P2[1]], [P1[0], h, -P1[1]], [R1[0], topY, -R1[1]], [[0, 0], [2 * D / 2.2, 0], [D / 2.2, slL / 2.2]], rc);
        roofTiles.tri([P4[0], h, -P4[1]], [P3[0], h, -P3[1]], [R2[0], topY, -R2[1]], [[0, 0], [2 * D / 2.2, 0], [D / 2.2, slL / 2.2]], rc);
        // eave fascia boards around the overhang + ridge cap
        var gE = fill ? eaveFill : eaveReal;
        var eaveC = tint3Arr(rc, 0.66);
        eaveStrip(gE, P1[0], P1[1], P2[0], P2[1], ux, uy, h, eaveC);
        eaveStrip(gE, P2[0], P2[1], P3[0], P3[1], -vx, -vy, h, eaveC);
        eaveStrip(gE, P3[0], P3[1], P4[0], P4[1], -ux, -uy, h, eaveC);
        eaveStrip(gE, P4[0], P4[1], P1[0], P1[1], vx, vy, h, eaveC);
        var rc2 = tint3Arr(rc, 0.72), rcw = 0.14;
        var R1a = [R1[0] - vx * rcw, R1[1] - vy * rcw], R1b = [R1[0] + vx * rcw, R1[1] + vy * rcw];
        var R2a = [R2[0] - vx * rcw, R2[1] - vy * rcw], R2b = [R2[0] + vx * rcw, R2[1] + vy * rcw];
        roofTiles.quad([R1a[0], topY + 0.05, -R1a[1]], [R2a[0], topY + 0.05, -R2a[1]], [R2b[0], topY + 0.05, -R2b[1]], [R1b[0], topY + 0.05, -R1b[1]], null, rc2, [0, 1, 0]);
      }
    } else {
      // flat roof slab + parapet
      polyFan(roofSlabs, pts, h + 0.06, C3(b.roofCol || '#75736f'), 1 / 4);
      var pc = tint3(b.roofCol || '#75736f', 0.82);
      for (k = 0; k < n; k++) {
        var kk = (k + 1) % n;
        var ax = pts[2 * k], ay = pts[2 * k + 1], bx = pts[2 * kk], by = pts[2 * kk + 1];
        var ex = bx - ax, ey = by - ay, el2 = Math.hypot(ex, ey); if (el2 < 0.2) { continue; }
        var ox = ey / el2 * 0.14, oy = -ex / el2 * 0.14;
        // parapet outer+top (thin)
        var pcol = pc;
        roofSlabs.quad([ax + ox, h, -(ay + oy)], [bx + ox, h, -(by + oy)], [bx + ox, h + 0.55, -(by + oy)], [ax + ox, h + 0.55, -(ay + oy)], null, pcol);
        roofSlabs.quad([ax + ox, h + 0.55, -(ay + oy)], [bx + ox, h + 0.55, -(by + oy)], [bx - ox * 0.4, h + 0.55, -(by - oy * 0.4)], [ax - ox * 0.4, h + 0.55, -(ay - oy * 0.4)], null, tint3Arr(pcol, 1.15), [0, 1, 0]);
        roofSlabs.quad([ax - ox * 0.4, h, -(ay - oy * 0.4)], [ax - ox * 0.4, h + 0.55, -(ay - oy * 0.4)], [bx - ox * 0.4, h + 0.55, -(by - oy * 0.4)], [bx - ox * 0.4, h, -(by - oy * 0.4)], null, pcol);
      }
    }
    // ---- round 10: shopfront trim (pilasters / fascia lintel / awning) on the road-facing edge of shop-type buildings ----
    if (b.hasShop && !fill) {
      var nbt = nearestSeg(b.cx, b.cy, 1);
      if (nbt) {
        var bit = -1, bdt = 1e9;
        for (k = 0; k < n; k++) {
          var kt1 = (k + 1) % n;
          var mxt = (pts[2 * k] + pts[2 * kt1]) / 2, myt = (pts[2 * k + 1] + pts[2 * kt1 + 1]) / 2;
          var dt1 = Math.hypot(mxt - nbt.qx, myt - nbt.qy);
          if (dt1 < bdt) { bdt = dt1; bit = k; }
        }
        if (bit >= 0) {
          var kt2 = (bit + 1) % n;
          var tx1 = pts[2 * bit], ty1 = pts[2 * bit + 1], tx2 = pts[2 * kt2], ty2 = pts[2 * kt2 + 1];
          var slt = Math.hypot(tx2 - tx1, ty2 - ty1);
          if (slt > 3) {
            var uxt = (tx2 - tx1) / slt, uyt = (ty2 - ty1) / slt, onxt = uyt, onyt = -uxt;
            var ecxt = (tx1 + tx2) / 2, ecyt = (ty1 + ty2) / 2;
            var edgeAt = Math.atan2(uxt, uyt);
            var bHt = Math.min(3.4, h);
            var nPt = Math.max(2, Math.round(slt / 3.8) + 1);
            for (var pp2 = 0; pp2 < nPt; pp2++) {
              var pt2 = (pp2 / (nPt - 1) - 0.5) * slt * 0.94;
              obbBox(shopTrim, ecxt + uxt * pt2 + onxt * 0.05, ecyt + uyt * pt2 + onyt * 0.05, 0, edgeAt, 0.15, 0.09, 0, Math.max(2.4, Math.min(bHt, h - 0.15)), tint3Arr(wallC, 0.93));
            }
            obbBox(shopTrim, ecxt + onxt * 0.07, ecyt + onyt * 0.07, Math.min(bHt, h - 0.32), edgeAt, slt * 0.47, 0.11, 0, 0.28, tint3Arr(wallC, 0.86));
            if (hsh(b.x, b.y, 53) < 0.62 && h > 5.2) {
              var awW = Math.min(slt * 0.36, 4.4);
              var awCol = ['#a23a30', '#2e6449', '#2b5a88', '#ab812d', '#57496a'][Math.floor(hsh(b.x, b.y, 59) * 5) % 5];
              obbBox(shopTrim, ecxt + onxt * 0.50, ecyt + onyt * 0.50, 2.62, edgeAt, awW, 0.52, 0, 0.07, C3(awCol), tint3Arr(C3(awCol), 1.12));
              obbBox(shopTrim, ecxt + onxt * 0.98, ecyt + onyt * 0.98, 2.62, edgeAt, awW, 0.025, 0, 0.15, tint3Arr(C3(awCol), 0.80));
            }
          }
        }
      }
    }
    // ---- round 10: EVERY real OSM name signboard on this building (its own name + POI names attached to it) ----
    if (!fill) {
      var sitems = SPLAN.bldItems[b.i];
      if (sitems && sitems.length) {
        var nbs2 = nearestSeg(b.cx, b.cy, 1);
        var edgeLen = [], edgeMx = [], edgeMy = [];
        for (k = 0; k < n; k++) {
          var ke = (k + 1) % n;
          edgeLen[k] = Math.hypot(pts[2 * ke] - pts[2 * k], pts[2 * ke + 1] - pts[2 * k + 1]);
          edgeMx[k] = (pts[2 * k] + pts[2 * ke]) / 2; edgeMy[k] = (pts[2 * k + 1] + pts[2 * ke + 1]) / 2;
        }
        var edgeNextY = {};
        // round 12: on the CGV building the R9 marquee awning (3.55-3.83 m, 3 m deep) sat right in front of the wall signs that
        // start at 3.55 m and cut their lower half from street level -> its POI layer now starts above the awning
        var poiBaseY = (b.n === '아산 시네파크') ? 4.95 : 3.55;
        for (var si3 = 0; si3 < sitems.length; si3++) {
          var it = sitems[si3];
          var at = SIGN_TILES ? SIGN_TILES[it.key] : null;
          if (!at) { continue; }
          // anchor: for a POI, the nearest point on the road to that POI (so the shop sign faces the street it is reached from);
          // for a building name, the road point nearest the building centre
          var ancx, ancy;
          if (it.kind !== 'bld' && it.kind !== 'gen' && it.ax !== undefined) {
            var pnb2 = nearestSeg(it.ax, it.ay, 1);
            ancx = pnb2 ? pnb2.qx : it.ax; ancy = pnb2 ? pnb2.qy : it.ay;
          } else {
            ancx = nbs2 ? nbs2.qx : b.cx; ancy = nbs2 ? nbs2.qy : b.cy;
          }
          var order = [];
          for (k = 0; k < n; k++) {
            if (edgeLen[k] >= 2.6) { order.push([Math.hypot(edgeMx[k] - ancx, edgeMy[k] - ancy), k]); }
          }
          if (!order.length) { for (k = 0; k < n; k++) { order.push([Math.hypot(edgeMx[k] - ancx, edgeMy[k] - ancy), k]); } }
          order.sort(function (p1, p2) { return p1[0] - p2[0]; });
          var doneS = false;
          for (var oi2 = 0; oi2 <= order.length && !doneS; oi2++) {
            var forced = (oi2 === order.length);      // last pass: squeeze the sign onto the best edge even if the wall is short
            var e = order[forced ? 0 : oi2][1], ke2 = (e + 1) % n;
            var sl = edgeLen[e];
            if (sl < 2.0 && !forced) { continue; }
            if (sl < 0.8) { sl = 0.8; }
            var sx1 = pts[2 * e], sy1 = pts[2 * e + 1], sx2 = pts[2 * ke2], sy2 = pts[2 * ke2 + 1];
            var ux2 = (sx2 - sx1) / sl, uy2 = (sy2 - sy1) / sl, onx = uy2, ony = -ux2;   // outward (pts normalised CCW)
            var ecx = (sx1 + sx2) / 2, ecy = (sy1 + sy2) / 2;
            var swid, shh, yb;
            if (it.kind === 'bld') {
              var big = (it.cls === 'apt' || it.cls === 'school' || it.cls === 'med' || it.cls === 'public' || it.cls === 'hotel');
              swid = Math.min(Math.max(sl * 0.74, 3.0), big ? 15 : 11);
              shh = Math.min(Math.max(swid * 0.26, 0.85), big ? 1.7 : 1.35);
              yb = (h >= 10) ? Math.max(3.4, h - shh - 0.8) : 2.55;
              if (yb + shh > h + 0.2) { yb = Math.max(2.0, h + 0.2 - shh); }
              if (yb < 2.0) { yb = 2.0; }
              if (swid > sl * 0.95) { swid = sl * 0.95; }
            } else {
              swid = Math.min(Math.max(sl * 0.58, 2.4), 8.5);
              shh = Math.min(Math.max(swid * 0.26, 0.72), 1.1);
              yb = (edgeNextY[e] !== undefined) ? edgeNextY[e] : poiBaseY;
              if (yb + shh > h + 0.15) {
                if (!forced) { continue; }                  // no room on this edge -> try the next one
                yb = Math.max(2.0, h + 0.12 - shh);          // forced: sit the board at the top of the low wall
              }
              edgeNextY[e] = yb + shh + 0.22;
              if (swid > sl * 0.95) { swid = sl * 0.95; }
            }
            var smx = ecx + onx * 0.16, smy = ecy + ony * 0.16;
            var yt = yb + shh;
            var a0 = [smx - ux2 * swid / 2, yb, -(smy - uy2 * swid / 2)], a1 = [smx + ux2 * swid / 2, yb, -(smy + uy2 * swid / 2)];
            var a2 = [smx + ux2 * swid / 2, yt, -(smy + uy2 * swid / 2)], a3 = [smx - ux2 * swid / 2, yt, -(smy - uy2 * swid / 2)];
            var pgq = signQuadsPages[at.page]; if (!pgq) { pgq = signQuadsPages[at.page] = []; }
            pgq.push({ a: a0, b: a1, c: a2, d: a3, uv: [[at.u0, at.v0], [at.u1, at.v0], [at.u1, at.v1], [at.u0, at.v1]], nrm: [onx, 0, -ony] });
            var edgeA2 = Math.atan2(ux2, uy2);
            obbBox(signFrame, ecx + onx * 0.075, ecy + ony * 0.075, yb, edgeA2, swid / 2 + 0.05, 0.075, 0, shh, C3('#292c31'));
            W3.signGlowList.push([ecx + onx * 0.5, yb + shh * 0.5, -(ecy + ony * 0.5), swid]);
            it.placed = true; W3.nameSignStats.placedWall++;
            W3.signIndex.push({ t: it.t, k: it.kind, c: it.cls, x: Math.round(smx * 10) / 10, y: Math.round(smy * 10) / 10, f: at.page });
            doneS = true;
          }
        }
      }
    }
    // ground-floor entrance (steps + glass door + canopy on posts) on shops, apartments and public buildings
    if (!b.house && h >= 4.2 && Math.abs(area) >= 24 && densAt(b.cx, b.cy) >= 0.5) { entranceFor(b, pts, n, wallC, vUp); }
    // apartment balconies: stacked slab + glass rail strips along BOTH long facades (Korean slab apartments)
    if (vUp === 'apt' && b.floors >= 3) {
      var obA = obb2D(pts);
      if (obA && obA.L >= 7) {
        var uxA = obA.ux, uyA = obA.uy, vxA = -uyA, vyA = uxA;
        var hlB = Math.min(obA.L * 0.88, 13.5);
        var gBl = fill ? balcFill : balcReal;
        var slabC = tint3Arr(wallC, 1.10), railC = C3('#8ea2b4');
        var maxFl = Math.min(b.floors, 25);
        if (densAt(b.cx, b.cy) < 1) { maxFl = Math.min(maxFl, 4); }   // round 9: outer towers keep only the lower balcony strips
        for (var sdB = -1; sdB <= 1; sdB += 2) {
          // outward normal of this long side = sdB * v; heading a gives right = outward
          var aB = sdB > 0 ? Math.atan2(-uxA, -uyA) : Math.atan2(uxA, uyA);
          var wxB = obA.cx + vxA * obA.D * sdB, wyB = obA.cy + vyA * obA.D * sdB;
          for (var flb = 1; flb < maxFl; flb++) {
            var zB = flb * 3.0;
            if (zB + 1.3 > h) { break; }
            balconyRun(gBl, wxB, wyB, aB, hlB, zB, slabC, railC);
          }
        }
      }
    }
  }
  // build meshes (one per variant x texture-variant; real & fill share the same material so night emissives reach both)
  var order = ['office', 'apt', 'house', 'plain', 'shop'];
  for (var oi = 0; oi < order.length; oi++) {
    var vname = order[oi], fdef = F[vname];
    for (var vi2 = 0; vi2 < FACADE_VARIANTS; vi2++) {
      var mat = new THREE.MeshStandardMaterial({ map: fdef.day[vi2], emissive: 0xffffff, emissiveMap: fdef.emi[vi2], emissiveIntensity: 0, vertexColors: true, side: THREE.DoubleSide, roughness: 1.0, metalness: 0.04, normalMap: fdef.nrm[vi2], normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: fdef.rgh[vi2], envMapIntensity: vname === 'shop' ? 1.05 : 0.70 });
      mat.name = 'wall_' + vname;
      W3.mats['wall_' + vname + vi2] = mat;
      if (vi2 === 0) { W3.mats['wall_' + vname] = mat; }
      for (var fi = 0; fi < 2; fi++) {
        var key = vname + vi2 + (fi ? '_f' : '');
        var gg = geos[key]; if (!gg || !gg.nv) { continue; }
        var mesh = gg.toMesh(mat, true, true);
        addToScene(mesh, { fill: !!fi });
      }
    }
  }
  // tall apartment towers: same facade atlases, but fog only blends 48 % so far towers stay as soft silhouettes
  for (var tvi = 0; tvi < FACADE_VARIANTS; tvi++) {
    var tgg = geos['aptT' + tvi]; if (!tgg || !tgg.nv) { continue; }
    var tmat = new THREE.MeshStandardMaterial({ map: F.apt.day[tvi], emissive: 0xffffff, emissiveMap: F.apt.emi[tvi], emissiveIntensity: 0, vertexColors: true, side: THREE.DoubleSide, roughness: 1.0, metalness: 0.04, normalMap: F.apt.nrm[tvi], normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: F.apt.rgh[tvi], envMapIntensity: 0.70 });
    tmat.name = 'wall_aptT' + tvi;
    tmat.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>',
        '#ifdef USE_FOG\n  { float fogF = smoothstep( fogNear, fogFar, vFogDepth ); gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogF * 0.48 ); }\n#endif');
    };
    tmat.customProgramCacheKey = function () { return 'farhaze'; };
    W3.mats['wall_aptT' + tvi] = tmat;
    if (tvi === 0) { W3.mats['wall_aptT'] = tmat; }
    addToScene(tgg.toMesh(tmat, true, true));
    W3.stats.tallAptMeshes = (W3.stats.tallAptMeshes || 0) + 1;
    W3.stats.tallAptVerts = (W3.stats.tallAptVerts || 0) + tgg.nv;
  }
  var matRT = new THREE.MeshLambertMaterial({ map: texRoofTile(), vertexColors: true, side: THREE.DoubleSide });
  addToScene(roofTiles.toMesh(matRT, true, true));
  var matRF = new THREE.MeshLambertMaterial({ map: texRoofFlat(), vertexColors: true, side: THREE.DoubleSide });
  addToScene(roofSlabs.toMesh(matRF, true, true));
  W3.mats.roof = matRF;
  // 3D building details: house eaves, apartment balconies, shop trim, sign boxes
  var matDetail = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  if (eaveReal.nv) { addToScene(eaveReal.toMesh(matDetail, false, true)); }
  if (eaveFill.nv) { addToScene(eaveFill.toMesh(matDetail, false, true), { fill: true }); }
  if (balcReal.nv) { addToScene(balcReal.toMesh(matDetail, false, true)); }
  if (balcFill.nv) { addToScene(balcFill.toMesh(matDetail, false, true), { fill: true }); }
  if (shopTrim.nv) { addToScene(shopTrim.toMesh(matDetail, true, true)); }
  if (signFrame.nv) { addToScene(signFrame.toMesh(matDetail, false, true)); }
  if (entrG.nv) { addToScene(entrG.toMesh(matDetail, false, true)); }
  W3.stats.detail = { eaveVerts: eaveReal.nv + eaveFill.nv, balconyVerts: balcReal.nv + balcFill.nv, shopTrimVerts: shopTrim.nv, signFrameVerts: signFrame.nv, entranceVerts: entrG.nv, signGlow: W3.signGlowList.length };
  W3.stats.entrances = entrG.n || 0;
  // round 10: building/POI name signboards — one merged quad mesh per shop-sign atlas page
  for (var pg2 = 0; pg2 < signQuadsPages.length; pg2++) {
    var qs2 = signQuadsPages[pg2];
    if (!qs2 || !qs2.length) { continue; }
    var sg2 = new Geo();
    for (var q2 = 0; q2 < qs2.length; q2++) {
      var s2q = qs2[q2];
      sg2.quad(s2q.a, s2q.b, s2q.c, s2q.d, s2q.uv, [1, 1, 1], s2q.nrm);
    }
    var matSign = new THREE.MeshBasicMaterial({ map: SHOP_ATLASES[pg2].tex, side: THREE.FrontSide });
    matSign.toneMapped = false;
    matSign.color = new THREE.Color(0.92, 0.92, 0.92);
    var sm = sg2.toMesh(matSign, false, false);
    addToScene(sm);
    W3.mats['signShop' + pg2] = matSign;
    if (pg2 === 0) { W3.mats.signShop = matSign; }
  }
  W3.nameSignStats.atlasPages = SHOP_ATLASES.length;
  W3.stats.signShopPages = SHOP_ATLASES.length;
  // rooftop props (round 15: stairwell penthouses + water tanks + rooftop antenna masts + AC condensers) via instancing
  var tanks = [], boxes = [], acs = [];
  for (i = 0; i < buildings.length; i++) {
    var bb = buildings[i];
    if (bb.k === 'train_station') { continue; }
    if (bb.house || bb.h < 5.5 || bb.area < 30) { continue; }
    var seed = hsh(bb.x, bb.y, 411);
    var tall = bb.h >= 11 && bb.area >= 70;
    var tk = tall ? 0.85 : 0.50;
    var lim = Math.min(10, Math.sqrt(bb.area) * 0.30);
    var tbase = TER(bb.cx, bb.cy);      // round 10: rooftop props ride the building's own terrain height
    if (seed < tk) {
      var tsc = 0.85 + hsh(bb.x, bb.y, 431) * 0.4;
      tanks.push([bb.cx + (hsh(bb.x, bb.y, 413) - 0.5) * lim, tbase + bb.h + 1.05 * tsc + 0.35, -bb.cy + (hsh(bb.x, bb.y, 415) - 0.5) * lim, tsc, tsc, tsc]);
      // second tank on the larger roofs
      if (bb.area >= 110 && hsh(bb.x, bb.y, 437) < 0.55) {
        var tsc2 = 0.7 + hsh(bb.x, bb.y, 439) * 0.35;
        tanks.push([bb.cx + (hsh(bb.x, bb.y, 441) - 0.5) * lim, tbase + bb.h + 1.05 * tsc2 + 0.35, -bb.cy + (hsh(bb.x, bb.y, 443) - 0.5) * lim, tsc2, tsc2, tsc2]);
      }
    }
    // stairwell / elevator penthouse box breaking the flat roof silhouette
    if (seed < (tall ? 0.85 : 0.68)) {
      var psec = hsh(bb.x, bb.y, 447);
      boxes.push([bb.cx + (hsh(bb.x, bb.y, 417) - 0.5) * lim * 0.8, tbase + bb.h + 1.15, -bb.cy + (hsh(bb.x, bb.y, 419) - 0.5) * lim * 0.8, 1.9 + psec * 1.6, 2.3, 1.6 + psec * 1.4]);
    }
    // antenna mast on taller blocks (reuses the tank cylinder at a thin tall scale)
    if (tall && hsh(bb.x, bb.y, 449) < 0.7) {
      var mh = 3.5 + hsh(bb.x, bb.y, 451) * 3.5;
      tanks.push([bb.cx + (hsh(bb.x, bb.y, 453) - 0.5) * lim * 1.2, tbase + bb.h + mh * 0.5, -bb.cy + (hsh(bb.x, bb.y, 455) - 0.5) * lim * 1.2, 0.05, mh / 2.1, 0.05]);
    }
    // outdoor AC condenser units along the roof / parapet edge
    var na = hsh(bb.x, bb.y, 421) < 0.58 ? 1 : (hsh(bb.x, bb.y, 423) < 0.50 ? 2 : 0);
    for (var ai = 0; ai < na; ai++) {
      var fx = (hsh(bb.x, bb.y, 425 + ai * 7) - 0.5) * lim * 1.5, fz = (hsh(bb.x, bb.y, 427 + ai * 7) - 0.5) * lim * 1.5;
      acs.push([bb.cx + fx, tbase + bb.h + 0.40, -bb.cy + fz, 0.9 + hsh(bb.x, bb.y, 433 + ai) * 0.4]);
    }
  }
  if (acs.length) {
    var ag = new THREE.BoxGeometry(1, 1, 1);
    var amesh = new THREE.InstancedMesh(ag, new THREE.MeshLambertMaterial({ color: 0xb9bcc0 }), acs.length);
    var amm = new THREE.Matrix4();
    for (var ac = 0; ac < acs.length; ac++) {
      var au = acs[ac];
      amm.compose(new THREE.Vector3(au[0], au[1], au[2]), new THREE.Quaternion(), new THREE.Vector3(au[3], 0.5, au[3] * 0.55));
      amesh.setMatrixAt(ac, amm);
    }
    amesh.castShadow = true; amesh.instanceMatrix.needsUpdate = true;
    addToScene(amesh, { mirror: false });
  }
  if (tanks.length) {
    var tg = new THREE.CylinderGeometry(1.05, 1.05, 2.1, 10);
    var tm = new THREE.Mesh( tg, new THREE.MeshLambertMaterial({ color: 0xd8d5cb }));
    var ti = new THREE.InstancedMesh(tm.geometry, tm.material, tanks.length);
    var mm = new THREE.Matrix4();
    for (var t = 0; t < tanks.length; t++) { mm.compose(new THREE.Vector3(tanks[t][0], tanks[t][1], tanks[t][2]), new THREE.Quaternion(), new THREE.Vector3(tanks[t][3], tanks[t][4], tanks[t][5])); ti.setMatrixAt(t, mm); }
    ti.castShadow = true; ti.instanceMatrix.needsUpdate = true;
    addToScene(ti, { mirror: false });
    W3.stats.roofProps = { tanks: tanks.length, boxes: boxes.length, acs: acs.length };
  }
  if (boxes.length) {
    var bg2 = new THREE.BoxGeometry(1, 1, 1);
    var bi2 = new THREE.InstancedMesh(bg2, new THREE.MeshLambertMaterial({ color: 0x9d9c97 }), boxes.length);
    var mm2 = new THREE.Matrix4();
    for (var b2 = 0; b2 < boxes.length; b2++) {
      var bx2 = boxes[b2];
      mm2.compose(new THREE.Vector3(bx2[0], bx2[1], bx2[2]), new THREE.Quaternion(), new THREE.Vector3(bx2[3], bx2[4], bx2[5]));
      bi2.setMatrixAt(b2, mm2);
    }
    bi2.castShadow = true; bi2.instanceMatrix.needsUpdate = true;
    addToScene(bi2, { mirror: false });
  }
  // landmark structs (station canopy/porch, oncheonjang gate, eouijeong pavilion)
  var gst = new Geo();
  for (i = 0; i < landmarkStructs.length; i++) {
    var s2 = landmarkStructs[i];
    if (s2.type === 'canopy') {
      obbBox(gst, s2.x, s2.y, s2.z0, s2.a, s2.hl, s2.hw, 0, s2.z1 - s2.z0, C3('#8b98a9'));
      obbBox(gst, s2.x, s2.y, s2.z1, s2.a, s2.hl * 0.9, Math.max(0.5, s2.hw * 0.16), 0, 0.12, C3('#525d6b'));
    } else if (s2.type === 'porch') {
      obbBox(gst, s2.x, s2.y, s2.z0, s2.a, s2.hl, s2.hw, 0, s2.z1 - s2.z0, C3('#3f4e61'));
      var sn = Math.sin(s2.a), cs = Math.cos(s2.a);
      for (var kp = -1; kp <= 1; kp += 2) {
        var px = s2.x + cs * (s2.hl - 0.6) * kp + sn * (s2.hw - 0.4), py = s2.y - sn * (s2.hl - 0.6) * kp + cs * (s2.hw - 0.4);
        obbBox(gst, px, py, 0, s2.a, 0.22, 0.22, 0, s2.z0, C3('#5e6a78'));
      }
    } else if (s2.type === 'gate') {
      var g3 = Math.sin(s2.a), g4 = Math.cos(s2.a);
      for (var side = -1; side <= 1; side += 2) {
        obbBox(gst, s2.x + g4 * side * s2.span * 0.5, s2.y - g3 * side * s2.span * 0.5, 0, s2.a, 0.26, 0.26, 0, s2.h, C3('#8a5a44'));
      }
      obbBox(gst, s2.x, s2.y, s2.h - 0.28, s2.a, s2.span * 0.5 + 0.7, 0.22, 0, 0.38, C3('#6f4a3a'));
      obbBox(gst, s2.x, s2.y, s2.h + 0.1, s2.a, s2.span * 0.5 + 1.15, 0.85, 0, 0.34, C3('#3a4048'));
    } else if (s2.type === 'pavilion') {
      var N = s2.sides || 6;
      // floor and posts
      gst.box(s2.x, 0.25, -s2.y, s2.r + 0.6, 0.25, s2.r + 0.6, C3('#8f8a80'));
      for (var pi = 0; pi < N; pi++) {
        var an = s2.a + pi * Math.PI * 2 / N;
        gst.box(s2.x + Math.cos(an) * s2.r, s2.h / 2 + 0.4, -(s2.y + Math.sin(an) * s2.r), 0.13, s2.h / 2 + 0.2, 0.13, C3('#7a4f3d'));
      }
      // hexagonal roof cone
      var apex = [s2.x, s2.h + 2.1, -s2.y], rE = s2.r + 0.9;
      for (var pj = 0; pj < N; pj++) {
        var a1 = s2.a + pj * Math.PI * 2 / N, a2 = s2.a + (pj + 1) * Math.PI * 2 / N;
        gst.tri([s2.x + Math.cos(a1) * rE, s2.h + 0.4, -(s2.y + Math.sin(a1) * rE)], [s2.x + Math.cos(a2) * rE, s2.h + 0.4, -(s2.y + Math.sin(a2) * rE)], apex, null, C3('#40444c'));
      }
    }
  }
  addToScene(gst.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, false));
}

/* =========================================================================================
   TREES, POLES, WIRES, LAMPS, SIGNALS
   ========================================================================================= */
/* ROUND 15 — backlit translucent + wind-swaying leaf-cluster material (one ShaderMaterial for all tree foliage).
   Colour = atlas texture * vertex colour * phase tint (uTint); looking toward the low sun adds a warm subsurface
   glow (leaves let light through); aerial-perspective fog + Mie scatter match the patched world materials. */
function makeLeafMaterial(tex) {
  var m = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: tex }, uTime: { value: 0 }, uWind: { value: 1.0 },
      uTint: { value: new THREE.Color(1, 1, 1) },
      uSunDir: { value: new THREE.Vector3(0.3, 0.3, 0.9).normalize() }, uSunCol: { value: new THREE.Color(0xffe2b8) }, uSunAmt: { value: 0.40 },
      uFogColor: { value: new THREE.Color(0xc4d4de) }, uFogNear: { value: 210 }, uFogFar: { value: 860 },
      uFogSunDir: { value: new THREE.Vector3(0.3, 0.25, 0.9) }, uFogSunColor: { value: new THREE.Color(0xffe6c2) }, uFogSunMix: { value: 0.58 }
    },
    side: THREE.DoubleSide,
    vertexShader: [
      'uniform float uTime; uniform float uWind;',
      'attribute vec3 color;',
      'varying vec2 vUv; varying vec3 vCol; varying vec3 vWorld;',
      'void main() {',
      '  vUv = uv; vCol = color;',
      '  vec4 wp = modelMatrix * vec4(position, 1.0);',
      '  float hf = clamp((wp.y + 8.0) * 0.045, 0.25, 1.25);',
      '  float ph = dot(wp.xz, vec2(0.13, 0.09)) + wp.y * 0.11;',
      '  float sw = sin(uTime * 1.15 + ph) * 0.6 + sin(uTime * 2.35 + ph * 1.9) * 0.28;',
      '  wp.x += sw * 0.055 * hf * uWind;',
      '  wp.z += (cos(uTime * 0.95 + ph * 1.3) * 0.6 + sin(uTime * 2.1 + ph * 2.7) * 0.25) * 0.045 * hf * uWind;',
      '  wp.y += sin(uTime * 1.7 + ph * 1.1) * 0.012 * hf * uWind;',
      '  vWorld = wp.xyz;',
      '  gl_Position = projectionMatrix * viewMatrix * wp;',
      '}'
    ].join('\n'),
    fragmentShader: [
      'uniform sampler2D uMap; uniform vec3 uTint; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uSunAmt;',
      'uniform vec3 uFogColor; uniform float uFogNear; uniform float uFogFar; uniform vec3 uFogSunDir; uniform vec3 uFogSunColor; uniform float uFogSunMix;',
      'varying vec2 vUv; varying vec3 vCol; varying vec3 vWorld;',
      'void main() {',
      '  vec4 tx = texture2D(uMap, vUv);',
      '  if (tx.a < 0.42) discard;',
      '  vec3 base = tx.rgb * vCol * uTint;',
      '  vec3 ray = normalize(vWorld - cameraPosition);',
      '  float back = max(dot(ray, uSunDir), 0.0);',
      '  float trans = pow(back, 2.2) * (0.30 + 0.70 * tx.r) * uSunAmt;',
      '  base += uSunCol * trans * 0.9;',
      '  float dist = length(vWorld - cameraPosition);',
      '  float ff = smoothstep(uFogNear, uFogFar, dist);',
      '  float sd = max(dot(ray, uFogSunDir), 0.0);',
      '  float amt = clamp((pow(sd, 3.0) * 0.60 + pow(sd, 1.25) * 0.40) * uFogSunMix, 0.0, 1.0);',
      '  vec3 fcol = mix(uFogColor, uFogSunColor, amt);',
      '  base = mix(base, fcol, ff);',
      '  gl_FragColor = vec4(base, 1.0);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}'
    ].join('\n')
  });
  m.color = new THREE.Color(1, 1, 1);
  m.toneMapped = true;
  m.fog = false;
  m.name = 'leafCards';
  return m;
}

/* =========================================================================================
   TREES — round 15: real branching trunks/limbs + species leaf/blossom/needle clusters anchored to the branch
   tips (ginkgo golden fans, cherry blossom sprays, round/tall broadleaf crowns, layered pine pads), one shaded
   core heart per tree, contact AO discs, backlit translucency + wind sway (makeLeafMaterial).
   ========================================================================================= */
function buildTrees() {
  var i;
  var leafCols = ['#4d6a3e', '#587947', '#44613a', '#526f42', '#63783f', '#3f5a38'];
  var pinkCols = ['#efc3d2', '#f5d8e2', '#f9e6eb', '#ecc0d0', '#f1cfda', '#e8b3c5'];
  var pineCols = ['#33503a', '#3c5a40', '#2e4936', '#415f46'];
  var tallCols = ['#476540', '#527347', '#3d5a3e', '#597a49'];
  var ginkgoCols = ['#d9b23a', '#cf9f2c', '#e5c455', '#c9922a', '#d6b84a', '#a9a43c'];
  var PAL = { leaf: [], pink: [], pine: [], tall: [], ginkgo: [] };
  var pals = { leaf: leafCols, pink: pinkCols, pine: pineCols, tall: tallCols, ginkgo: ginkgoCols };
  for (var pk in pals) { for (var pi = 0; pi < pals[pk].length; pi++) { PAL[pk].push(C3(pals[pk][pi])); } }

  var gb = new Geo();     // trunks + branching limbs (bark)
  var gc = new Geo();     // shaded inner crown heart (opaque leafy mass + shadow caster)
  var gl = new Geo();     // alpha-cut species leaf / blossom / needle clusters
  var leafN = 0, branchTris = 0, trunkTris = 0;

  /* tapered n-gon prism between two points (trunk / stem) */
  function prism(g, sx, sy, sz, tx, ty, tz, r0, r1, sides, col) {
    var dx = tx - sx, dy = ty - sy, dz = tz - sz, L = Math.hypot(dx, dy, dz) || 1;
    dx /= L; dy /= L; dz /= L;
    var ux, uy, uz;
    if (Math.abs(dy) < 0.95) { ux = dz; uy = 0; uz = -dx; } else { ux = 1; uy = 0; uz = 0; }
    var ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    var vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    var c0 = tint3Arr(col, 0.84), c1 = tint3Arr(col, 1.02);
    for (var q = 0; q < sides; q++) {
      var a0 = q * 2 * Math.PI / sides, a1 = (q + 1) * 2 * Math.PI / sides;
      var cA = Math.cos(a0), sA = Math.sin(a0), cB = Math.cos(a1), sB = Math.sin(a1);
      var n0x = ux * cA + vx * sA, n0y = uy * cA + vy * sA, n0z = uz * cA + vz * sA;
      var n1x = ux * cB + vx * sB, n1y = uy * cB + vy * sB, n1z = uz * cB + vz * sB;
      var p0 = [sx + n0x * r0, sy + n0y * r0, sz + n0z * r0];
      var p1 = [sx + n1x * r0, sy + n1y * r0, sz + n1z * r0];
      var p2 = [tx + n1x * r1, ty + n1y * r1, tz + n1z * r1];
      var p3 = [tx + n0x * r1, ty + n0y * r1, tz + n0z * r1];
      var mx = (n0x + n1x) * 0.5, my = (n0y + n1y) * 0.5, mz = (n0z + n1z) * 0.5;
      var ml = Math.hypot(mx, my, mz) || 1;
      var sh = 0.72 + 0.36 * Math.max(0, 0.45 + (my / ml) * 0.55);
      g.quad(p0, p1, p2, p3, null, [[c0[0] * sh, c0[1] * sh, c0[2] * sh], [c0[0] * sh, c0[1] * sh, c0[2] * sh], [c1[0] * sh, c1[1] * sh, c1[2] * sh], [c1[0] * sh, c1[1] * sh, c1[2] * sh]], [mx / ml, 0.12, mz / ml]);
      trunkTris += 2;
    }
  }
  /* limb segment: two crossed tapered quads (4 tris) */
  function branchQuad(g, ax, ay, az, bx, by, bz, wa, wb, col) {
    var dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dy, dz) || 1;
    dx /= L; dy /= L; dz /= L;
    var ux = dz, uy = 0, uz = -dx; var ul = Math.hypot(ux, uz);
    if (ul < 0.01) { ux = 1; uz = 0; ul = 1; }
    ux /= ul; uz /= ul;
    var vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    var vl = Math.hypot(vx, vy, vz) || 1; vx /= vl; vy /= vl; vz /= vl;
    var c0 = tint3Arr(col, 0.86), c1 = tint3Arr(col, 1.05);
    g.quad([ax - ux * wa, ay - uy * wa, az - uz * wa], [ax + ux * wa, ay + uy * wa, az + uz * wa], [bx + ux * wb, by + uy * wb, bz + uz * wb], [bx - ux * wb, by - uy * wb, bz - uz * wb], null, [c0, c0, c1, c1], [ux, uy * 0.25, uz]);
    g.quad([ax - vx * wa, ay - vy * wa, az - vz * wa], [ax + vx * wa, ay + vy * wa, az + vz * wa], [bx + vx * wb, by + vy * wb, bz + vz * wb], [bx - vx * wb, by - vy * wb, bz - vz * wb], null, [c0, c0, c1, c1], [vx, vy * 0.25, vz]);
    branchTris += 4;
  }
  function limb(g, sx, sy, sz, ex, ey, ez, w0, w1, bend, col) {
    if (bend > 0.01) {
      var mx = (sx + ex) * 0.5, my = (sy + ey) * 0.5 + bend, mz = (sz + ez) * 0.5;
      branchQuad(g, sx, sy, sz, mx, my, mz, w0, (w0 + w1) * 0.55, col);
      branchQuad(g, mx, my, mz, ex, ey, ez, (w0 + w1) * 0.55, w1, col);
    } else {
      branchQuad(g, sx, sy, sz, ex, ey, ez, w0, w1, col);
    }
  }

  /* shaded core blob (low-poly sphere with jittered radius + top-lit vertex colours) */
  var blobGeo = new THREE.SphereGeometry(1, 5, 3);
  var bp = blobGeo.attributes.position.array;
  var buv = blobGeo.attributes.uv.array;
  var bi = blobGeo.index ? blobGeo.index.array : null;
  function blob(cx, cy, cz, rx, ry, rz, col, seed, rot) {
    var base = gc.nv, n = bp.length / 3;
    var cs = Math.cos(rot), sn = Math.sin(rot);
    for (var v = 0; v < n; v++) {
      var ux = bp[v * 3], uy = bp[v * 3 + 1], uz = bp[v * 3 + 2];
      var key = Math.round(ux * 1000) * 0.0137 + Math.round(uy * 1000) * 0.0171 + Math.round(uz * 1000) * 0.0193;
      var jit = 0.84 + 0.30 * rnd1(seed * 13.7 + key * 7.3 + 1.3);
      var lxp = (ux * cs + uz * sn) * rx * jit, lzp = (-ux * sn + uz * cs) * rz * jit, lyp = uy * ry * jit;
      gc.pos.push(cx + lxp, cy + lyp, cz + lzp);
      var nx = ux / rx, ny = uy / ry, nz = uz / rz, nl = Math.hypot(nx, ny, nz) || 1;
      gc.nrm.push(nx / nl, ny / nl, nz / nl);
      var sh = 0.60 + 0.58 * (uy * 0.5 + 0.5);
      sh *= 0.90 + 0.20 * rnd1(seed * 7.1 + key * 3.3);
      gc.col.push(col[0] * sh, col[1] * sh, col[2] * sh);
      gc.uv.push(buv[v * 2] * 3, buv[v * 2 + 1] * 2);
    }
    if (bi) { for (var q = 0; q < bi.length; q++) { gc.idx.push(base + bi[q]); } }
    else { for (var q2 = 0; q2 < n; q2++) { gc.idx.push(base + q2); } }
    gc.nv += n;
  }

  /* alpha-cut leaf cluster: two crossed quads tangent to the outward direction (faces out like a clump on the crown
     shell), UV tile = species row (sp) x variant (0..3) of the 1024 leaf atlas, per-vertex bottom->top gradient */
  function clusterLeaf(cx, cy, cz, dx, dy, dz, size, col, seed, sp) {
    var al = Math.hypot(dx, dy, dz) || 1; var nx = dx / al, ny = dy / al, nz = dz / al;
    var hx = Math.abs(ny) > 0.92 ? 1 : 0, hy = Math.abs(ny) > 0.92 ? 0 : 1, hz = 0;
    var t1x = ny * hz - nz * hy, t1y = nz * hx - nx * hz, t1z = nx * hy - ny * hx;
    var l1 = Math.hypot(t1x, t1y, t1z) || 1; t1x /= l1; t1y /= l1; t1z /= l1;
    var t2x = ny * t1z - nz * t1y, t2y = nz * t1x - nx * t1z, t2z = nx * t1y - ny * t1x;
    var vq = Math.floor(rnd1(seed * 3.1 + 0.7) * 4) % 4;
    var u0 = vq * 0.25, u1 = u0 + 0.25;
    var v1 = 1 - sp * 0.25, v0 = v1 - 0.25;
    var cf = 0.86 + rnd1(seed * 7.7 + 1.3) * 0.32;
    var shC = 0.60 + 0.54 * (ny * 0.5 + 0.5);          // upper clumps brighter
    var cB = [col[0] * cf * shC * 0.78, col[1] * cf * shC * 0.78, col[2] * cf * shC * 0.78];
    var cT = [col[0] * cf * shC * 1.08, col[1] * cf * shC * 1.08, col[2] * cf * shC * 1.08];
    var Hw = size * 0.5;
    var rot1 = (rnd1(seed * 2.3) - 0.5) * 1.2;
    for (var q = 0; q < 2; q++) {
      var th = rot1;
      var cs = Math.cos(th), sn = Math.sin(th);
      var ux = t1x * cs + t2x * sn, uy2 = t1y * cs + t2y * sn, uz = t1z * cs + t2z * sn;
      var vx, vy, vz;
      if (q === 0) { vx = -t1x * sn + t2x * cs; vy = -t1y * sn + t2y * cs; vz = -t1z * sn + t2z * cs; }
      else {
        // second card stands out of the tangent face (tilted around the tangent axis toward the outward normal) so a clump
        // still reads as foliage when seen edge-on from the side of the crown
        var th2 = rot1 + 1.57 + (rnd1(seed * 5.1 + 1.7) - 0.5) * 0.6;
        var c2 = Math.cos(th2), s2 = Math.sin(th2);
        var qx = -t1x * s2 + t2x * c2, qy = -t1y * s2 + t2y * c2, qz = -t1z * s2 + t2z * c2;
        var tilt = 0.62 + rnd1(seed * 4.3 + 2.9) * 0.36;   // 0 = tangent face, 1 = fully standing along the normal
        vx = qx * (1 - tilt) + nx * tilt; vy = qy * (1 - tilt) + ny * tilt; vz = qz * (1 - tilt) + nz * tilt;
        var vl2 = Math.hypot(vx, vy, vz) || 1; vx /= vl2; vy /= vl2; vz /= vl2;
      }
      var off = q === 0 ? 0.02 * size : 0.0;
      var ox = cx + nx * off, oy = cy + ny * off, oz = cz + nz * off;
      var p0 = [ox - ux * Hw - vx * Hw, oy - uy2 * Hw - vy * Hw, oz - uz * Hw - vz * Hw];
      var p1 = [ox + ux * Hw - vx * Hw, oy + uy2 * Hw - vy * Hw, oz + uz * Hw - vz * Hw];
      var p2 = [ox + ux * Hw + vx * Hw, oy + uy2 * Hw + vy * Hw, oz + uz * Hw + vz * Hw];
      var p3 = [ox - ux * Hw + vx * Hw, oy - uy2 * Hw + vy * Hw, oz - uz * Hw + vz * Hw];
      var pts = [p0, p1, p2, p3], cols = [];
      for (var kq = 0; kq < 4; kq++) {
        var fy = clamp((pts[kq][1] - cy) / (size || 1) + 0.5, 0, 1);
        cols.push([cB[0] + (cT[0] - cB[0]) * fy, cB[1] + (cT[1] - cB[1]) * fy, cB[2] + (cT[2] - cB[2]) * fy]);
      }
      gl.quad(p0, p1, p2, p3, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], cols, [nx, ny, nz]);
      leafN++;
    }
  }
  var attachMaxR = 0, attachMinY = 9, attachMaxY = 0, attachBad = 0, curX = 0, curZ = 0, curR = 2, curH = 8;
  /* cluster anchored at a branch point: outward direction from the crown centre, nudged out so the clump encloses the tip */
  function clusterAt(px, py, pz, cx, cy, cz, size, col, seed, sp, biasY) {
    var ox = px - cx, oy = py - cy + (biasY || 0), oz = pz - cz;
    var ol = Math.hypot(ox, oy, oz) || 1; ox /= ol; oy /= ol; oz /= ol;
    var qx = px + ox * size * 0.10, qy = py + oy * size * 0.10, qz = pz + oz * size * 0.10;
    // round 15 QA: every leaf cluster must sit on the tree's crown shell / branch tips (no detached floating pieces)
    var rr = Math.hypot(qx - curX, qz - curZ) / curR;
    if (rr > attachMaxR) { attachMaxR = rr; }
    if (rr > 1.30) { attachBad++; }
    var yr = qy / curH; if (yr < attachMinY) { attachMinY = yr; } if (yr > attachMaxY) { attachMaxY = yr; }
    if (yr < 0.14 || yr > 1.02) { attachBad++; }
    clusterLeaf(qx, qy, qz, ox, oy, oz, size, col, seed, sp);
  }
  function palCol(pal, seed) {
    var p = pal[Math.floor(rnd1(seed * 9.7) * pal.length) % pal.length];
    var b = 0.86 + rnd1(seed * 5.3) * 0.30;
    return [p[0] * b, p[1] * b, p[2] * b];
  }

  var cherryZones = [];
  function addZone(key, r) { var L = M.landmarks[key]; if (L) { cherryZones.push([L[0], L[1], r]); if (L[3] !== undefined) { cherryZones.push([L[3], L[4], r]); } } }
  addZone('station', 98); addZone('plaza', 86); addZone('oncheonjang', 72); addZone('eouijeong', 68);
  W3.stats.cherryZones = cherryZones.length;

  var stats = { cherry: 0, pine: 0, tall: 0, round: 0, ginkgo: 0 };
  var cherryList = [], roundList = [], aoList = [];

  for (i = 0; i < trees.length; i++) {
    var t2 = trees[i];
    var sd = (t2.s || 0) * 37.3 + i * 0.7;
    var hx = rnd1(t2.s * 53.1 + i * 0.37);
    var dense = densAt(t2.x, t2.y) >= 1;
    var cherry = false;
    for (var cz = 0; cz < cherryZones.length; cz++) { var zc = cherryZones[cz]; if (Math.hypot(t2.x - zc[0], t2.y - zc[1]) < zc[2]) { cherry = true; break; } }
    var kind, sp, pal;
    if (t2.gk) { kind = 'ginkgo'; sp = 1; pal = PAL.ginkgo; }
    else if (cherry) { kind = 'cherry'; sp = 2; pal = PAL.pink; }
    else if (hx < 0.20) { kind = 'pine'; sp = 3; pal = PAL.pine; }
    else if (hx < 0.46) { kind = 'tall'; sp = 0; pal = PAL.tall; }
    else { kind = 'round'; sp = 0; pal = PAL.leaf; }
    stats[kind]++;
    if (kind === 'cherry' && cherryList.length < 60) { cherryList.push([t2.x, t2.y, t2.h, t2.r]); }
    if (kind === 'round' && roundList.length < 40) { roundList.push([t2.x, t2.y, t2.h, t2.r]); }
    var h = t2.h, r = t2.r, x = t2.x, z = -t2.y;
    curX = x; curZ = z; curR = Math.max(0.1, r); curH = Math.max(1, h);
    var tr = clamp(r * 0.095, 0.10, 0.26);
    var lean = (rnd1(sd * 1.3) - 0.5) * 0.35 * tr;
    var barkCol = tint3Arr(C3(i % 3 === 0 ? '#5c4939' : (i % 3 === 1 ? '#4d3c2e' : '#514030')), 0.86 + rnd1(sd * 2.1) * 0.26);
    if (dense) { aoList.push([x, -z, r]); }

    if (kind === 'round') {
      var forkY = h * 0.42;
      prism(gb, x, 0, z, x + lean, forkY, z + lean * 0.6, tr * 1.18, tr * 0.76, 5, barkCol);
      var crownY = h * 0.65;
      var cc = palCol(pal, sd + 0.5);
      blob(x, crownY, z, r * 0.34, r * 0.30, r * 0.34, tint3Arr(cc, 0.96), sd, t2.s * 6.0);
      var nb = 5;
      for (var k = 0; k < nb; k++) {
        var az = sd * 0.8 + k * 2.39996 + (rnd1(sd + k * 3.17) - 0.5) * 0.45;
        var reach = r * (0.66 + rnd1(sd * 1.7 + k * 2.3) * 0.28);
        var ey = h * (0.56 + rnd1(sd * 2.9 + k * 5.1) * 0.22);
        var sx = x + Math.cos(az) * tr * 0.45, sz = z + Math.sin(az) * tr * 0.45, sy = forkY - h * 0.04 * rnd1(sd * 3.7 + k);
        var ex = x + Math.cos(az) * reach, ez = z + Math.sin(az) * reach;
        limb(gb, sx, sy, sz, ex, ey, ez, tr * 0.52, tr * 0.14, dense ? r * 0.10 : 0, barkCol);
        var sz1 = r * (0.58 + rnd1(sd * 4.3 + k * 7.1) * 0.24);
        clusterAt(ex, ey, ez, x, crownY, z, sz1, palCol(pal, sd + k * 1.37 + 3.1), sd + k * 1.37, sp, r * 0.25);
        if (dense && k < 4) {
          var mxx = sx + (ex - sx) * 0.60, myy = sy + (ey - sy) * 0.60 + r * 0.06, mzz = sz + (ez - sz) * 0.60;
          clusterAt(mxx, myy, mzz, x, crownY, z, sz1 * 0.78, palCol(pal, sd + k * 2.11 + 9.3), sd + k * 2.11, sp, r * 0.30);
        }
      }
      clusterAt(x + r * 0.08, h * 0.92, z + r * 0.05, x, crownY, z, r * 0.78, palCol(pal, sd + 41.3), sd + 90.1, sp, 0);
      clusterAt(x - r * 0.22, h * 0.86, z - r * 0.12, x, crownY, z, r * 0.60, palCol(pal, sd + 43.7), sd + 91.7, sp, 0);
    } else if (kind === 'cherry') {
      var forkC = h * 0.40;
      prism(gb, x, 0, z, x + lean, forkC, z + lean * 0.6, tr * 1.15, tr * 0.74, 5, barkCol);
      var crownC = h * 0.63;
      var cc2 = palCol(pal, sd + 0.5);
      blob(x, crownC, z, r * 0.24, r * 0.18, r * 0.24, tint3Arr(cc2, 0.92), sd, t2.s * 6.0);
      for (var k2 = 0; k2 < 5; k2++) {
        var az2 = sd * 0.8 + k2 * 2.39996 + (rnd1(sd + k2 * 3.17) - 0.5) * 0.5;
        var reach2 = r * (0.72 + rnd1(sd * 1.7 + k2 * 2.3) * 0.24);
        var ey2 = h * (0.52 + rnd1(sd * 2.9 + k2 * 5.1) * 0.18);
        var sx2 = x + Math.cos(az2) * tr * 0.45, sz2 = z + Math.sin(az2) * tr * 0.45, sy2 = forkC - h * 0.03 * rnd1(sd * 3.7 + k2 * 3.1);
        var ex2 = x + Math.cos(az2) * reach2, ez2 = z + Math.sin(az2) * reach2;
        limb(gb, sx2, sy2, sz2, ex2, ey2, ez2, tr * 0.50, tr * 0.13, r * 0.07, barkCol);
        var cs1 = r * (0.58 + rnd1(sd * 4.3 + k2 * 7.1) * 0.22);
        clusterAt(ex2, ey2, ez2, x, crownC, z, cs1, palCol(pal, sd + k2 * 1.37), sd + k2 * 1.37, sp, r * 0.18);
        clusterAt(sx2 + (ex2 - sx2) * 0.58, sy2 + (ey2 - sy2) * 0.58 + r * 0.04, sz2 + (ez2 - sz2) * 0.58, x, crownC, z, cs1 * 0.80, palCol(pal, sd + k2 * 2.11 + 5.1), sd + k2 * 2.11, sp, r * 0.22);
        clusterAt(sx2 + (ex2 - sx2) * 0.82, sy2 + (ey2 - sy2) * 0.82 + r * 0.02, sz2 + (ez2 - sz2) * 0.82, x, crownC, z, cs1 * 0.72, palCol(pal, sd + k2 * 2.9 + 13.1), sd + k2 * 2.9, sp, r * 0.20);
        clusterAt(sx2 + (ex2 - sx2) * 0.30, sy2 + (ey2 - sy2) * 0.30 + r * 0.22, sz2 + (ez2 - sz2) * 0.30, x, crownC, z, cs1 * 0.72, palCol(pal, sd + k2 * 3.3 + 1.7), sd + k2 * 3.3, sp, r * 0.35);
      }
      clusterAt(x + r * 0.05, h * 0.90, z, x, crownC, z, r * 0.68, palCol(pal, sd + 41.3), sd + 90.1, sp, 0);
      clusterAt(x - r * 0.25, h * 0.84, z + r * 0.20, x, crownC, z, r * 0.62, palCol(pal, sd + 43.7), sd + 91.7, sp, 0);
      clusterAt(x + r * 0.22, h * 0.82, z - r * 0.22, x, crownC, z, r * 0.56, palCol(pal, sd + 47.1), sd + 92.3, sp, 0);
    } else if (kind === 'ginkgo') {
      var topG = h * 0.86;
      prism(gb, x, 0, z, x + lean, topG, z + lean * 1.4, tr * 1.10, tr * 0.24, 6, barkCol);
      var crownG = h * 0.62;
      var cc3 = palCol(pal, sd + 0.5);
      // (ginkgo crown is airy — no solid heart blob, the dense fan-leaf clusters along the limbs carry the silhouette)
      for (var k3 = 0; k3 < 6; k3++) {
        var tt = (k3 + 0.5) / 6;
        var sy3 = h * (0.26 + 0.58 * tt);
        var az3 = sd * 0.7 + k3 * 2.39996 + (rnd1(sd + k3 * 2.9) - 0.5) * 0.35;
        var el3 = (34 + rnd1(sd * 1.3 + k3 * 4.7) * 22) * DEG;
        var L3 = r * (0.54 + 0.46 * Math.sin(Math.PI * tt)) * (0.85 + rnd1(sd * 5.7 + k3 * 1.9) * 0.25);
        var dx3 = Math.cos(az3) * Math.cos(el3), dy3 = Math.sin(el3), dz3 = Math.sin(az3) * Math.cos(el3);
        var ex3 = x + dx3 * L3, ey3 = Math.min(h * 0.985, sy3 + dy3 * L3 * 1.2), ez3 = z + dz3 * L3;
        limb(gb, x + dx3 * tr * 0.3, sy3, z + dz3 * tr * 0.3, ex3, ey3, ez3, tr * 0.36, tr * 0.08, 0, barkCol);
        var cs3 = r * (0.58 + rnd1(sd * 4.3 + k3 * 7.1) * 0.22);
        clusterAt(ex3, ey3, ez3, x, crownG, z, cs3, palCol(pal, sd + k3 * 1.37), sd + k3 * 1.37, sp, r * 0.35);
        clusterAt(x + dx3 * L3 * 0.68, sy3 + (ey3 - sy3) * 0.68 + r * 0.04, z + dz3 * L3 * 0.68, x, crownG, z, cs3 * 0.92, palCol(pal, sd + k3 * 2.11 + 4.1), sd + k3 * 2.11, sp, r * 0.45);
        clusterAt(x + dx3 * L3 * 0.40, sy3 + (ey3 - sy3) * 0.40 + r * 0.10, z + dz3 * L3 * 0.40, x, crownG, z, cs3 * 0.82, palCol(pal, sd + k3 * 2.67 + 7.3), sd + k3 * 2.67, sp, r * 0.55);
      }
      clusterAt(x + lean, h * 0.94, z + lean * 1.2, x, crownG, z, r * 0.66, palCol(pal, sd + 51.3), sd + 95.1, sp, 0);
      clusterAt(x - r * 0.16, h * 0.87, z + r * 0.14, x, crownG, z, r * 0.56, palCol(pal, sd + 53.7), sd + 96.7, sp, 0);
    } else if (kind === 'tall') {
      var topT = h * 0.80;
      prism(gb, x, 0, z, x + lean, topT, z + lean * 1.2, tr * 1.10, tr * 0.24, 6, barkCol);
      var crownT = h * 0.63;
      var cc4 = palCol(pal, sd + 0.5);
      blob(x, crownT, z, r * 0.18, r * 0.36, r * 0.18, tint3Arr(cc4, 0.98), sd, t2.s * 6.0);
      var nb4 = 5;
      for (var k4 = 0; k4 < nb4; k4++) {
        var tt4 = (k4 + 0.5) / nb4;
        var sy4 = h * (0.30 + 0.54 * tt4);
        var az4 = sd * 0.7 + k4 * 2.39996 + (rnd1(sd + k4 * 2.9) - 0.5) * 0.4;
        var el4 = (36 + rnd1(sd * 1.3 + k4 * 4.7) * 20) * DEG;
        var L4 = r * (0.54 + 0.42 * Math.sin(Math.PI * tt4)) * (0.85 + rnd1(sd * 5.7 + k4 * 1.9) * 0.25);
        var dx4 = Math.cos(az4) * Math.cos(el4), dy4 = Math.sin(el4), dz4 = Math.sin(az4) * Math.cos(el4);
        var ex4 = x + dx4 * L4, ey4 = Math.min(h * 0.97, sy4 + dy4 * L4 * 1.15), ez4 = z + dz4 * L4;
        limb(gb, x + dx4 * tr * 0.3, sy4, z + dz4 * tr * 0.3, ex4, ey4, ez4, tr * 0.36, tr * 0.09, 0, barkCol);
        var cs4 = r * (0.56 + rnd1(sd * 4.3 + k4 * 7.1) * 0.22);
        clusterAt(ex4, ey4, ez4, x, crownT, z, cs4, palCol(pal, sd + k4 * 1.37), sd + k4 * 1.37, sp, r * 0.35);
        if (dense && k4 < 4) {
          clusterAt(x + dx4 * L4 * 0.56, sy4 + (ey4 - sy4) * 0.56 + r * 0.05, z + dz4 * L4 * 0.56, x, crownT, z, cs4 * 0.82, palCol(pal, sd + k4 * 2.11 + 4.1), sd + k4 * 2.11, sp, r * 0.45);
        }
      }
      clusterAt(x + lean, h * 0.93, z + lean, x, crownT, z, r * 0.66, palCol(pal, sd + 51.3), sd + 95.1, sp, 0);
      if (dense) { clusterAt(x - r * 0.2, h * 0.86, z + r * 0.15, x, crownT, z, r * 0.54, palCol(pal, sd + 53.7), sd + 96.7, sp, 0); }
    } else {
      /* pine: trunk to ~3/4 h, four tiers of near-horizontal limbs with layered needle pads + two flattened core tiers */
      var topP = h * 0.76;
      prism(gb, x, 0, z, x + lean, topP, z + lean, tr * 1.05, tr * 0.34, 5, tint3Arr(barkCol, 0.86));
      var pcol0 = palCol(pal, sd + 0.5);
      blob(x, h * 0.48, z, r * 0.42, r * 0.20, r * 0.42, tint3Arr(pcol0, 0.95), sd, t2.s * 6.0);
      blob(x, h * 0.72, z, r * 0.32, r * 0.18, r * 0.32, tint3Arr(pcol0, 1.05), sd + 3.3, t2.s * 4.4 + 1.0);
      for (var ti = 0; ti < 4; ti++) {
        var tf = ti / 3;
        var ty5 = h * (0.34 + 0.56 * tf);
        var nb5 = 2;
        for (var k5 = 0; k5 < nb5; k5++) {
          var az5 = sd * 0.8 + k5 * 2.39996 + ti * 1.75;
          var L5 = r * (1.02 - 0.16 * tf) * (0.78 + rnd1(sd * 5.7 + k5 * 1.9 + ti * 2.3) * 0.28);
          var ex5 = x + Math.cos(az5) * L5, ez5 = z + Math.sin(az5) * L5;
          var ey5 = ty5 - L5 * 0.08 + rnd1(sd * 3.1 + k5 * 4.7 + ti) * L5 * 0.12;
          limb(gb, x + Math.cos(az5) * tr * 0.3, ty5, z + Math.sin(az5) * tr * 0.3, ex5, ey5, ez5, tr * 0.30 * (1 - 0.45 * tf) + 0.02, 0.03, 0, barkCol);
          var cs5 = r * (0.54 - 0.12 * tf) * (0.9 + rnd1(sd * 2.7 + k5 + ti * 5.1) * 0.2);
          clusterLeaf(ex5, ey5 + cs5 * 0.16, ez5, Math.cos(az5) * 0.42, 0.88, Math.sin(az5) * 0.42, cs5, palCol(pal, sd + ti * 7.3 + k5 * 1.9), sd + ti * 7.3 + k5 * 1.9, sp);
        }
        if (dense && (ti === 1 || ti === 2)) {
          var csc = r * (0.66 - 0.20 * tf);
          clusterLeaf(x, ty5 + csc * 0.16, z, 0.12, 1, 0.08, csc, palCol(pal, sd + ti * 5.1 + 31.7), sd + ti * 5.1 + 31.7, sp);
        }
      }
      clusterLeaf(x + lean, h * 0.95, z, 0.1, 1, 0.05, r * 0.46, palCol(pal, sd + 71.3), sd + 97.3, sp);
    }
  }

  // round 15: roadside weed / grass tufts along the sidewalk outer edge (same leaf-atlas mesh, 0 extra draw calls)
  function tuft(gx, gy, sz, col, seed) {
    var gz = -gy, hw = sz * 0.55, hh = sz;
    var vq = Math.floor(rnd1(seed * 2.7 + 0.3) * 4) % 4;
    var u0 = vq * 0.25, u1 = u0 + 0.25, v1 = 1.0, v0 = 0.75;
    var cb = [col[0] * 0.55, col[1] * 0.55, col[2] * 0.55], ct = [col[0] * 1.05, col[1] * 1.05, col[2] * 1.05];
    for (var q = 0; q < 2; q++) {
      var a = q * 1.57 + rnd1(seed * 1.3) * 0.8;
      var ux = Math.cos(a) * hw, uz = Math.sin(a) * hw;
      gl.quad([gx - ux, 0.0, gz - uz], [gx + ux, 0.0, gz + uz], [gx + ux, hh, gz + uz], [gx - ux, hh, gz - uz],
        [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], [cb, cb, ct, ct], [Math.sin(a), 0.3, -Math.cos(a)]);
      leafN++;
    }
  }
  var tuftN = 0;
  for (var ri = 0; ri < roads.length; ri++) {
    var rd = roads[ri];
    if (!(rd.sw > 0.05) || rd.br || rd.pk || rd.tn) { continue; }
    if (densAt(rd.cx, rd.cy) < 0.5) { continue; }
    var pS = rd.pts, nS = pS.length >> 1;
    var accT = 0, nextT = 4 + rnd1(ri * 3.7) * 8;
    for (var ii = 0; ii < nS - 1; ii++) {
      var x1 = pS[2 * ii], y1 = pS[2 * ii + 1], x2 = pS[2 * ii + 2], y2 = pS[2 * ii + 3];
      var dl = Math.hypot(x2 - x1, y2 - y1); if (dl < 0.5) { continue; }
      var tx = (x2 - x1) / dl, ty = (y2 - y1) / dl;
      while (nextT <= accT + dl) {
        var dT = nextT - accT;
        var qx = x1 + tx * dT, qy = y1 + ty * dT;
        for (var sdT = -1; sdT <= 1; sdT += 2) {
          if (rnd1(ri * 17.1 + nextT * 0.37 + sdT * 3.1) < 0.30) { continue; }
          var offT = rd.w / 2 + rd.sw + 0.16 + rnd1(ri + nextT) * 0.34;
          var gxT = qx - ty * offT * sdT, gyT = qy + tx * offT * sdT;
          if (bldAt(gxT, gyT, 0.1).length || inWater(gxT, gyT)) { continue; }
          var salt = rnd1(nextT * 0.7 + ri);
          var tcol = mixC3('#5f7a44', '#7d8f50', salt);
          tuft(gxT, gyT, 0.40 + rnd1(nextT + 0.3) * 0.34, tint3Arr(tcol, 0.9 + salt * 0.2), ri * 3.1 + nextT);
          tuftN++;
        }
        nextT += 34 + rnd1(ri * 5.1 + nextT) * 30;
      }
      accT += dl;
    }
  }
  W3.stats.grassTufts = tuftN;
  addToScene(gb.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, false));
  addToScene(gc.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, map: texFoliage() }), true, false));
  if (leafN) {
    var matLeaf = makeLeafMaterial(texLeafAtlas());
    var leafMesh = gl.toMesh(matLeaf, false, false);
    leafMesh.renderOrder = 1;
    addToScene(leafMesh);
    W3.mats.leaf = matLeaf;
    W3.meshes.leafCards = leafMesh;
  }
  // soft ground-contact AO discs under the dense-core trees (one instanced draw call, no shadow cost)
  if (aoList.length && typeof THREE.InstancedMesh === 'function') {
    try {
      var aoG = new THREE.CircleGeometry(1, 10); aoG.rotateX(-Math.PI / 2);
      var aoM = new THREE.MeshBasicMaterial({ map: texAOEllipse(), transparent: true, depthWrite: false, opacity: 0.90, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      var aoI = new THREE.InstancedMesh(aoG, aoM, aoList.length);
      var aoMat = new THREE.Matrix4(), aoQ = new THREE.Quaternion(), aoV = new THREE.Vector3(), aoS = new THREE.Vector3();
      for (var ai = 0; ai < aoList.length; ai++) {
        var ao = aoList[ai];
        aoV.set(ao[0], TER(ao[0], ao[1]) + 0.045, ao[1]);
        aoS.set(ao[2] * 1.18, 1, ao[2] * 1.18);
        aoMat.compose(aoV, aoQ, aoS);
        aoI.setMatrixAt(ai, aoMat);
      }
      aoI.instanceMatrix.needsUpdate = true;
      aoI.renderOrder = 0;
      addToScene(aoI, { mirror: true });
      W3.meshes.treeAO = aoI;
      W3.stats.treeAO = aoList.length;
    } catch (eAO) { W3.stats.treeAO = 0; }
  }
  W3.stats.leafCards = leafN;
  W3.stats.leafPairs = leafN >> 1;
  W3.stats.leafClumps = true;
  W3.stats.cherryList = cherryList; W3.stats.roundList = roundList;
  W3.stats.bareLeafy = true;
  W3.stats.treeSmooth = true;
  W3.stats.trees = stats;
  W3.stats.leafAttach = { maxRadial: Math.round(attachMaxR * 1000) / 1000, minYRatio: Math.round(attachMinY * 1000) / 1000, maxYRatio: Math.round(attachMaxY * 1000) / 1000, bad: attachBad };
  W3.stats.treeBranches = { trunkTris: trunkTris, branchTris: branchTris, kinds: stats };
}

function buildPolesWires() {
  var i;
  var gp = new Geo(), gl = new Geo(), gw = new Geo(), gt = new Geo();
  // round 7: proper tapered square-section concrete poles, two cross-arms with ceramic insulator pins and
  // cylindrical pole transformers on some main-road poles (real Korean street pole look)
  var POLE_COL = C3('#8b8578'), ARM_COL = C3('#4c453d'), INS_COL = C3('#d3d6d8'), TR_COL = C3('#8e939a'), TR_BAND = C3('#6c7176');
  var nTrans = 0, nIns = 0;
  for (i = 0; i < poles.length; i++) {
    var p = poles[i];
    var rb0 = 0.165, rt = 0.105, h = p.h, hx = p.x, hy = -p.y;
    // four tapered faces (two sunlit, two shaded) + flat top cap
    gp.quad([hx - rb0, 0, hy - rb0], [hx - rb0, 0, hy + rb0], [hx - rt, h, hy + rt], [hx - rt, h, hy - rt], null, tint3Arr(POLE_COL, 0.94), [-1, 0, 0]);
    gp.quad([hx + rb0, 0, hy + rb0], [hx + rb0, 0, hy - rb0], [hx + rt, h, hy - rt], [hx + rt, h, hy + rt], null, tint3Arr(POLE_COL, 0.82), [1, 0, 0]);
    gp.quad([hx + rb0, 0, hy + rb0], [hx - rb0, 0, hy + rb0], [hx - rt, h, hy + rt], [hx + rt, h, hy + rt], null, POLE_COL, [0, 0, 1]);
    gp.quad([hx - rb0, 0, hy - rb0], [hx + rb0, 0, hy - rb0], [hx + rt, h, hy - rt], [hx - rt, h, hy - rt], null, tint3Arr(POLE_COL, 0.76), [0, 0, -1]);
    // cross arm perpendicular to the line direction (box) + insulator pins at the ends
    var ax = -p.ty, ay = p.tx;
    var armAng = Math.atan2(ax, ay);
    obbBox(gt, p.x, p.y, h - 0.52, armAng, 0.88, 0.055, 0, 0.11, ARM_COL);
    var sd;
    for (sd = -1; sd <= 1; sd += 2) {
      obbBox(gt, p.x + ax * 0.74 * sd, p.y + ay * 0.74 * sd, h - 0.41, armAng, 0.045, 0.045, 0, 0.16, INS_COL); nIns++;
    }
    if (p.main) {
      // second (lower) cross-arm on main-road poles
      obbBox(gt, p.x, p.y, h - 1.08, armAng, 0.66, 0.05, 0, 0.10, ARM_COL);
      // pole-mounted cylindrical transformer on roughly one in six main-road poles
      if (rnd1(p.seed * 97.3 + 5.1) < 0.17) {
        var cside = p.seed < 0.5 ? -1 : 1;
        var tx3 = p.x + ax * 0.36 * cside, ty3 = p.y + ay * 0.36 * cside;
        cylGeo(gt, tx3, ty3, 5.72, 0.30, 0.95, 6, TR_COL);
        cylGeo(gt, tx3, ty3, 5.95, 0.325, 0.10, 6, TR_BAND);
        cylGeo(gt, tx3, ty3, 6.40, 0.325, 0.08, 6, TR_BAND);
        obbBox(gt, (p.x + tx3) / 2, (p.y + ty3) / 2, 6.36, armAng, 0.20, 0.05, 0, 0.09, ARM_COL);
        obbBox(gt, (p.x + tx3) / 2, (p.y + ty3) / 2, 5.78, armAng, 0.20, 0.05, 0, 0.09, ARM_COL);
        nTrans++;
      }
    }
  }
  addToScene(gp.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, false));
  addToScene(gt.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, false));
  W3.stats.poleTransformers = nTrans; W3.stats.poleInsulators = nIns; W3.stats.poleMain = poles.filter(function (q) { return q.main; }).length;
  // wires as line segments: round 7 — smooth 8-step catenary sag, lighter/thinner grey so they do not read as thick black bars
  var wpos = [];
  for (i = 0; i < wires.length; i++) {
    var w = wires[i];
    var segs = 8, prev = null;
    for (var s = 0; s <= segs; s++) {
      var t = s / segs;
      var x = w.a.x + (w.b.x - w.a.x) * t, y = w.a.y + (w.b.y - w.a.y) * t;
      var z = w.z * (1 - t) + (w.b.h - 0.65) * t - w.sag * (1 - Math.pow(2 * t - 1, 2)) * 0.60;
      var pt = [x, z, -y];
      if (prev) { wpos.push(prev[0], prev[1], prev[2], pt[0], pt[1], pt[2]); }
      prev = pt;
    }
  }
  var wgeo = new THREE.BufferGeometry();
  wgeo.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
  var wlines = new THREE.LineSegments(wgeo, new THREE.LineBasicMaterial({ color: 0x3c424b, transparent: true, opacity: 0.55 }));
  wlines.layers.enable(2);
  W3.scene.add(wlines); W3.meshes.wires = wlines;
  W3.stats.wireSubSegs = 8; W3.stats.wireOpacity = 0.55;
  // street lamps: pole, arm over the road, head
  for (i = 0; i < lampsF.length; i++) {
    var L = lampsF[i];
    var col2 = C3('#7b8087');
    var lx = L.x, lz = -L.y, lh = L.h;
    // pole
    var pr = 0.09;
    gl.tri([lx - pr, 0, lz + pr], [lx - pr, 0, lz - pr], [lx, lh, lz], null, col2);
    gl.tri([lx - pr, 0, lz - pr], [lx + pr, 0, lz - pr], [lx, lh, lz], null, tint3Arr(col2, 0.85));
    gl.tri([lx + pr, 0, lz - pr], [lx + pr, 0, lz + pr], [lx, lh, lz], null, col2);
    gl.tri([lx + pr, 0, lz + pr], [lx - pr, 0, lz + pr], [lx, lh, lz], null, tint3Arr(col2, 0.8));
    // arm toward the road: direction = (-ty, tx) * -side  (lamp on sidewalk side, arm reaches to carriageway)
    var axd = L.ty * L.side, ayd = -L.tx * L.side;   // map dx,dy toward road centre
    var armL = 1.9;
    var hx2 = lx + axd * armL, hz2 = lz - ayd * armL;
    var hy = lh - 0.12;
    // arm as a thin box: approximate with 2 crossed quads
    gl.quad([lx, hy - 0.05, lz], [lx, hy + 0.05, lz], [hx2, hy + 0.08, hz2], [hx2, hy - 0.02, hz2], null, col2);
    gl.quad([lx, hy + 0.05, lz], [lx, hy - 0.05, lz], [hx2, hy - 0.02, hz2], [hx2, hy + 0.08, hz2], null, col2);
    // lamp head
    obbBox(gl, hx2, -hz2, hy - 0.18, Math.atan2(axd, -(-ayd)), 0.42, 0.17, 0, 0.12, C3('#5c6168'));
    L._hx = hx2; L._hy = hy - 0.22; L._hz = hz2;
  }
  addToScene(gl.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, false));

  // traffic signal poles: vertical pole at (x,y) + horizontal arm (ax,ay) + head at arm end
  var gs = new Geo(), gsh = new Geo(), gped = new Geo();
  W3.signalLamps = [];
  var pedLamps = [], nPedPoles = 0;
  var SIG_ON = ['#ff4636', '#f2c93c', '#35e070'], SIG_OFF = ['#3a1512', '#3a3210', '#143a22'];
  W3.sigOn = [C3(SIG_ON[0]), C3(SIG_ON[1]), C3(SIG_ON[2])];
  W3.sigOff = [C3(SIG_OFF[0]), C3(SIG_OFF[1]), C3(SIG_OFF[2])];
  for (i = 0; i < sigF.length; i++) {
    var S0 = sigF[i];
    var sx = S0.x, sy = S0.y, sl = Math.hypot(S0.ax, S0.ay), sdx = S0.ax / sl, sdy = S0.ay / sl;
    var colP = C3('#5d6268');
    var r2 = 0.12;
    gs.tri([sx - r2, 0, -sy + r2], [sx - r2, 0, -sy - r2], [sx, 6.4, -sy], null, colP);
    gs.tri([sx - r2, 0, -sy - r2], [sx + r2, 0, -sy - r2], [sx, 6.4, -sy], null, tint3Arr(colP, 0.85));
    gs.tri([sx + r2, 0, -sy - r2], [sx + r2, 0, -sy + r2], [sx, 6.4, -sy], null, colP);
    gs.tri([sx + r2, 0, -sy + r2], [sx - r2, 0, -sy + r2], [sx, 6.4, -sy], null, tint3Arr(colP, 0.8));
    // arm from the pole toward the road centre (direction ax, ay in map coords)
    var ex = sx + S0.ax, ey = sy + S0.ay, az = 6.15;
    var armAng = Math.atan2(S0.ax, S0.ay);
    obbBox(gs, (sx + ex) / 2, (sy + ey) / 2, az - 0.07, armAng, sl / 2, 0.07, 0, 0.14, colP);
    // signal head hanging near the arm end: long axis along the arm (across the lanes), faces up/down the road
    var hxm = ex - sdx * 0.55, hym = ey - sdy * 0.55;
    obbBox(gsh, hxm, hym, az - 0.52, armAng, 0.62, 0.20, 0, 0.40, C3('#2b2f34'));
    // three lamps on the face toward the road (-sdx,-sdy side of head): red / amber / green — animated from the shared cycle
    var st0 = sigState(S0.ph, 0), act0 = st0 === 0 ? 2 : (st0 === 1 ? 1 : 0);
    for (var li = 0; li < 3; li++) {
      var lx3 = hxm + sdx * (0.34 - li * 0.34), ly3 = hym + sdy * (0.34 - li * 0.34);
      var v0 = gsh.nv;
      obbBox(gsh, lx3, ly3, az - 0.42, armAng, 0.105, 0.19, 0, 0.24, li === act0 ? W3.sigOn[li] : W3.sigOff[li]);
      W3.signalLamps.push({ p: i, l: li, v0: v0, n: gsh.nv - v0 });
    }
    // round 7: pedestrian signal head — short post beside the signal pole with a vertical box, red lens on top /
    // green below, facing across the road. Lit inversely to the vehicle phase (green walking when cars are held at red).
    var phx = sx + sdx * 0.30, phy = sy + sdy * 0.30, phAng = Math.atan2(sdx, sdy);
    obbBox(gs, phx, phy, 0, phAng, 0.05, 0.05, 0, 2.06, C3('#4c5158'));
    obbBox(gped, phx, phy, 2.06, phAng, 0.085, 0.17, 0, 0.76, C3('#22262a'));
    var pedGreen = (st0 === 2);
    for (var pside = -1; pside <= 1; pside += 2) {
      var fx2 = phx + sdx * 0.095 * pside, fy2 = phy + sdy * 0.095 * pside;
      var vR = gped.nv;
      obbBox(gped, fx2, fy2, 2.06, phAng, 0.012, 0.115, 0.44, 0.68, pedGreen ? W3.sigOff[0] : W3.sigOn[0]);
      pedLamps.push({ p: i, l: 0, v0: vR, n: gped.nv - vR, ped: 1 });
      var vG = gped.nv;
      obbBox(gped, fx2, fy2, 2.06, phAng, 0.012, 0.115, 0.08, 0.32, pedGreen ? W3.sigOn[2] : W3.sigOff[2]);
      pedLamps.push({ p: i, l: 2, v0: vG, n: gped.nv - vG, ped: 1 });
    }
    nPedPoles++;
  }
  addToScene(gs.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, false));
  var sigMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  var gshMesh = gsh.toMesh(sigMat, false, false);
  addToScene(gshMesh, false, false);
  W3.mats.signal = sigMat;
  W3.signalHead = gshMesh;
  // pedestrian lamp mesh: own mesh so the vehicle-head height stat / test stays at arm height
  var pedMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  var pedMesh = gped.toMesh(pedMat, false, false);
  addToScene(pedMesh, false, false);
  W3.pedHead = pedMesh; W3.mats.pedSignal = pedMat; W3.pedLamps = pedLamps;
  W3.stats.pedLamps = pedLamps.length; W3.stats.pedSignalPoles = nPedPoles;
  W3.signalStates = new Int8Array(sigF.length);
  for (i = 0; i < sigF.length; i++) { W3.signalStates[i] = sigState(sigF[i].ph, 0); }
  // round-3 guard: signal heads/lamps must hang at arm height (~5.2..5.7 m), never on the ground
  var bbSH = new THREE.Box3().setFromBufferAttribute(gshMesh.geometry.attributes.position);
  W3.stats.signalHeadY = [Math.round(bbSH.min.y * 100) / 100, Math.round(bbSH.max.y * 100) / 100];
}

/* round 6: signal lamps follow the same 24 s cycle (11 green / 3 amber / 10 red) the AI cars obey */
function updateSignals(t) {
  var mesh = W3.signalHead, lamps = W3.signalLamps;
  if (!mesh || !lamps || !lamps.length) { return; }
  var states = W3.signalStates, changed = false;
  for (var i = 0; i < sigF.length; i++) {
    var st = sigState(sigF[i].ph, t);
    if (st !== states[i]) { states[i] = st; changed = true; }
  }
  if (!changed) { return; }
  var colAttr = mesh.geometry.attributes.color;
  if (!colAttr) { return; }
  var arr = colAttr.array;
  for (var k = 0; k < lamps.length; k++) {
    var L = lamps[k], act = states[L.p] === 0 ? 2 : (states[L.p] === 1 ? 1 : 0);
    var cc = (L.l === act) ? W3.sigOn[L.l] : W3.sigOff[L.l];
    for (var v = L.v0; v < L.v0 + L.n; v++) { arr[v * 3] = cc[0]; arr[v * 3 + 1] = cc[1]; arr[v * 3 + 2] = cc[2]; }
  }
  colAttr.needsUpdate = true;
  // round 7: pedestrian lamps follow the same cycle inversely (walk on vehicle red, stand on green / amber)
  var pmesh = W3.pedHead, plamps = W3.pedLamps;
  if (pmesh && plamps && plamps.length) {
    var parr = pmesh.geometry.attributes.color.array;
    for (var k2 = 0; k2 < plamps.length; k2++) {
      var PL = plamps[k2];
      var pedLit = (states[PL.p] === 2) ? (PL.l === 2) : (PL.l === 0);
      var pc = pedLit ? W3.sigOn[PL.l] : W3.sigOff[PL.l];
      for (var v2 = PL.v0; v2 < PL.v0 + PL.n; v2++) { parr[v2 * 3] = pc[0]; parr[v2 * 3 + 1] = pc[1]; parr[v2 * 3 + 2] = pc[2]; }
    }
    pmesh.geometry.attributes.color.needsUpdate = true;
  }
  W3.stats.signalDynUpdates = (W3.stats.signalDynUpdates || 0) + 1;
}

/* =========================================================================================
   SIGNS, BUS STOPS, ARCHES, WALLS, FENCES, BOLLARDS, PLAZA PROPS, RAIL, PLATFORMS
   ========================================================================================= */
function signAtlasTile(key) { return ATLAS.items[key] || null; }
function signAtlasTile2(key) { return SIGN_TILES[key] || null; }

var SIGN_BACK_COL = [0.50, 0.52, 0.55];
function addSignQuad(g, x, y, z, tx, ty, w, h, uv, y0, gb) {
  // plate centred at map (x,y), facing along ±(tx,ty): plate spans across (perpendicular) the road direction
  var nx = -ty, ny = tx;   // across the plate (horizontal)
  var hw = w / 2, yb = y0 !== undefined ? y0 : (y - h / 2), yt = yb + h;
  var a = [x - nx * hw, yb, -(y - ny * hw)], b = [x + nx * hw, yb, -(y + ny * hw)];
  var c = [x + nx * hw, yt, -(y + ny * hw)], d = [x - nx * hw, yt, -(y - ny * hw)];
  g.quad(a, b, c, d, [[uv.u0, uv.v0], [uv.u1, uv.v0], [uv.u1, uv.v1], [uv.u0, uv.v1]], [1, 1, 1], [tx, 0, -ty]);
  if (gb) {
    // plain grey back panel 3.5 cm behind the face, facing the other way — the text is FrontSide only, so it never reads mirrored
    var bx = x - tx * 0.035, by = y - ty * 0.035;
    var a2 = [bx - nx * hw, yb, -(by - ny * hw)], b2 = [bx + nx * hw, yb, -(by + ny * hw)];
    var c2 = [bx + nx * hw, yt, -(by + ny * hw)], d2 = [bx - nx * hw, yt, -(by - ny * hw)];
    gb.quad(a2, b2, c2, d2, null, SIGN_BACK_COL, [-tx, 0, ty]);
  }
}
function buildSigns() {
  var i;
  var g1 = new Geo(), g2 = new Geo(), poles = new Geo(), back = new Geo();
  // road name plates + tour plates + guide boards
  for (i = 0; i < roadSigns.length; i++) {
    var s = roadSigns[i];
    var uv = signAtlasTile('road:' + s.n);
    if (!uv) { continue; }
    var bw = 2.5, bh = 0.75;
    addSignQuad(g1, s.x, s.y, 0, s.tx, s.ty, bw, bh, uv, s.h - bh / 2 - 0.25, back);
    // thin dark back plate
    var py0 = s.h - bh / 2 - 0.25;
    // pole
    poles.tri([s.x - 0.055, 0, -s.y + 0.055], [s.x - 0.055, 0, -s.y - 0.055], [s.x, py0 + bh * 0.5 + 0.4, -s.y], null, C3('#7e838a'));
    poles.tri([s.x - 0.055, 0, -s.y - 0.055], [s.x + 0.055, 0, -s.y - 0.055], [s.x, py0 + bh * 0.5 + 0.4, -s.y], null, C3('#6d7278'));
    poles.tri([s.x + 0.055, 0, -s.y - 0.055], [s.x + 0.055, 0, -s.y + 0.055], [s.x, py0 + bh * 0.5 + 0.4, -s.y], null, C3('#7e838a'));
    poles.tri([s.x + 0.055, 0, -s.y + 0.055], [s.x - 0.055, 0, -s.y + 0.055], [s.x, py0 + bh * 0.5 + 0.4, -s.y], null, C3('#6d7278'));
    if (s.tour) {
      var tuv = signAtlasTile('tour:' + s.tour.n + ':' + s.tour.d);
      if (tuv) { addSignQuad(g1, s.x, s.y, 0, s.tx, s.ty, 2.3, 0.69, tuv, py0 - 0.74, back); }
    }
    if (s.guide) {
      var guv = signAtlasTile('guide:' + i);
      if (guv) { addSignQuad(g1, s.x, s.y, 0, s.tx, s.ty, 3.0, 1.56, guv, py0 + bh + 0.12, back); }
    }
  }
  // landmark plates
  for (i = 0; i < landmarkSigns.length; i++) {
    var ls = landmarkSigns[i];
    var luv = signAtlasTile('lm:' + ls.n);
    if (!luv) { continue; }
    addSignQuad(g1, ls.x, ls.y, 0, ls.tx, ls.ty, 3.0, 0.82, luv, ls.h - 0.72, back);
    poles.tri([ls.x - 0.05, 0, -ls.y + 0.05], [ls.x - 0.05, 0, -ls.y - 0.05], [ls.x, ls.h + 0.2, -ls.y], null, C3('#7e838a'));
    poles.tri([ls.x + 0.05, 0, -ls.y - 0.05], [ls.x + 0.05, 0, -ls.y + 0.05], [ls.x, ls.h + 0.2, -ls.y], null, C3('#6d7278'));
  }
  // speed signs (circular, transparent texture on alpha-tested plate)
  for (i = 0; i < speedSigns.length; i++) {
    var sp = speedSigns[i];
    var suv = signAtlasTile('speed:' + sp.lim);
    if (!suv) { continue; }
    addSignQuad(g1, sp.x, sp.y, 0, sp.tx, sp.ty, 0.95, 0.95, suv, sp.h - 0.3, back);
    poles.tri([sp.x - 0.045, 0, -sp.y + 0.045], [sp.x - 0.045, 0, -sp.y - 0.045], [sp.x, sp.h + 0.1, -sp.y], null, C3('#8a8f96'));
    poles.tri([sp.x + 0.045, 0, -sp.y - 0.045], [sp.x + 0.045, 0, -sp.y + 0.045], [sp.x, sp.h + 0.1, -sp.y], null, C3('#7a7f86'));
  }
  // round 6: one-way / no-entry / yield / roundabout signs
  function simplePole(x, y, topY, colA, colB) {
    poles.tri([x - 0.05, 0, -y + 0.05], [x - 0.05, 0, -y - 0.05], [x, topY, -y], null, C3(colA));
    poles.tri([x + 0.05, 0, -y - 0.05], [x + 0.05, 0, -y + 0.05], [x, topY, -y], null, C3(colB));
  }
  var nOne = 0, nNoe = 0, nYie = 0, nRb = 0;
  var ouv = signAtlasTile('oneway'), nuv = signAtlasTile('noentry'), yuv = signAtlasTile('yield'), ruv = signAtlasTile('roundabout');
  for (i = 0; i < onewaySigns.length; i++) {
    var ow = onewaySigns[i];
    if (!ouv) { break; }
    addSignQuad(g1, ow.x, ow.y, 0, ow.tx, ow.ty, 1.2, 1.05, ouv, ow.h - 0.5, back);
    simplePole(ow.x, ow.y, ow.h + 0.22, '#8a8f96', '#7a7f86'); nOne++;
  }
  for (i = 0; i < noEntrySigns.length; i++) {
    var ne = noEntrySigns[i];
    if (!nuv) { break; }
    addSignQuad(g1, ne.x, ne.y, 0, ne.tx, ne.ty, 1.0, 1.0, nuv, ne.h - 0.5, back);
    simplePole(ne.x, ne.y, ne.h + 0.22, '#8a8f96', '#7a7f86'); nNoe++;
  }
  for (i = 0; i < yieldSigns.length; i++) {
    var ys = yieldSigns[i];
    if (!yuv) { break; }
    addSignQuad(g1, ys.x, ys.y, 0, ys.tx, ys.ty, 1.05, 1.0, yuv, ys.h - 0.5, back);
    simplePole(ys.x, ys.y, ys.h + 0.28, '#8a8f96', '#7a7f86'); nYie++;
  }
  for (i = 0; i < rbSigns.length; i++) {
    var rbs2 = rbSigns[i];
    if (!ruv) { break; }
    addSignQuad(g1, rbs2.x, rbs2.y, 0, rbs2.tx, rbs2.ty, 0.92, 0.92, ruv, rbs2.h - 0.46, back);
    if (nRb >= 0) { simplePole(rbs2.x, rbs2.y, rbs2.h + 0.2, '#8a8f96', '#7a7f86'); }
    nRb++;
  }
  W3.stats.signOneWay = nOne; W3.stats.signNoEntry = nNoe; W3.stats.signYield = nYie; W3.stats.signRoundabout = nRb;
  // bus stops: pole + plate + small bench/roof shelter hint
  for (i = 0; i < busF.length; i++) {
    var bs = busF[i];
    var buv = bs.n ? ATLAS2.items['bus:' + bs.n] : null;
    if (buv) { addSignQuad(g2, bs.x, bs.y, 0, Math.sin(bs.a), Math.cos(bs.a), 1.25, 0.4, buv, 2.35, back); }
    poles.tri([bs.x - 0.05, 0, -bs.y + 0.05], [bs.x - 0.05, 0, -bs.y - 0.05], [bs.x, 2.85, -bs.y], null, C3('#7e838a'));
    poles.tri([bs.x + 0.05, 0, -bs.y - 0.05], [bs.x + 0.05, 0, -bs.y + 0.05], [bs.x, 2.85, -bs.y], null, C3('#6d7278'));
  }
  // '온양' banner arches over 온천대로
  var archTex = texHangulBanner('온양', 'ON YANG', true);
  for (i = 0; i < arches.length; i++) {
    var ar = arches[i];
    var half = ar.w / 2 + ar.sw + 0.45;
    var tx = ar.tx, ty = ar.ty, nx = -ty, ny = tx;
    var ax1 = ar.x - nx * half, ay1 = ar.y - ny * half, ax2 = ar.x + nx * half, ay2 = ar.y + ny * half;
    var colP = C3('#3b4250');
    // posts
    obbBox(poles, ax1, ay1, 0, Math.atan2(tx, ty), 0.17, 0.17, 0, 5.9, colP);
    obbBox(poles, ax2, ay2, 0, Math.atan2(tx, ty), 0.17, 0.17, 0, 5.9, colP);
    // beam: box spanning across the road at y 5.2..5.9
    var bg2 = new Geo();
    obbBox(bg2, ar.x, ar.y, 5.15, Math.atan2(tx, ty), 0.16, half, 0, 0.75, colP);
    var bg2Mesh = bg2.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true }), true, false);
    addToScene(bg2Mesh);
    var bbAB = new THREE.Box3().setFromBufferAttribute(bg2Mesh.geometry.attributes.position);
    W3.stats.archBeamY = [Math.round(bbAB.min.y * 100) / 100, Math.round(bbAB.max.y * 100) / 100];
    // banner faces each direction with the text readable from that side (two planes, one per travel direction)
    var bg = new Geo();
    var span = half - 0.3, bh2 = 1.8, yc = 4.1;
    function archPlane(off, faceDirX, faceDirY) {
      // viewer stands on the side the normal points to; text left->right = viewer's right
      var cx2 = ar.x + tx * off, cy2 = ar.y + ty * off;
      var rx = -faceDirY, ry = faceDirX;     // viewer's right in map coords (looking toward -faceDir)
      var a = [cx2 - rx * span, yc, -(cy2 - ry * span)], b = [cx2 + rx * span, yc, -(cy2 + ry * span)];
      var c = [cx2 + rx * span, yc + bh2, -(cy2 + ry * span)], d = [cx2 - rx * span, yc + bh2, -(cy2 - ry * span)];
      bg.quad(a, b, c, d, [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1], [faceDirX, 0, -faceDirY]);
    }
    archPlane(0.18, tx, ty); archPlane(-0.18, -tx, -ty);
    var am = new THREE.MeshLambertMaterial({ map: archTex, side: THREE.FrontSide, emissive: 0xffffff, emissiveMap: archTex, emissiveIntensity: 0 });
    var amesh = bg.toMesh(am, true, false);
    addToScene(amesh);
    W3.mats.arch = W3.mats.arch || []; W3.mats.arch.push(am);
  }
  // big '온양온천역' rooftop name board on the station wall facing the avenue / forecourt (readable from the start point)
  if (stationB && stationB.pts && stationB.pts.length >= 6 && stationB.station !== 2) {
    var spt = stationB.pts, sn = spt.length >> 1;
    if (flatPolyArea(spt) < 0) { var srev = []; for (var sq = sn - 1; sq >= 0; sq--) { srev.push(spt[2 * sq], spt[2 * sq + 1]); } spt = srev; }
    // reference point: the avenue start point, blended with the nearest pedestrian square centroid (station forecourt)
    var refX = M.start.x, refY = M.start.y, refW = 1, bestPd = 1e9;
    for (var pa = 0; pa < areas.length; pa++) {
      if (areas[pa].t !== 'ped') { continue; }
      var apt2 = areas[pa].pts, pn2 = apt2.length >> 1;
      var pcx = 0, pcy = 0; for (var pj = 0; pj < pn2; pj++) { pcx += apt2[2 * pj]; pcy += apt2[2 * pj + 1]; } pcx /= pn2; pcy /= pn2;
      var pd = Math.hypot(pcx - stationB.cx, pcy - stationB.cy);
      if (pd < bestPd) { bestPd = pd; refX = (refX + pcx) / 2; refY = (refY + pcy) / 2; }
    }
    var bestE = -1, bestScore = -1e9;
    for (var se = 0; se < sn; se++) {
      var se2 = (se + 1) % sn;
      var sx1 = spt[2 * se], sy1 = spt[2 * se + 1], sx2 = spt[2 * se2], sy2 = spt[2 * se2 + 1];
      var sex = sx2 - sx1, sey = sy2 - sy1, sel = Math.hypot(sex, sey);
      if (sel < 6) { continue; }
      var sox = sey / sel, soy = -sex / sel;      // outward normal for a CCW polygon
      var smx = (sx1 + sx2) / 2, smy = (sy1 + sy2) / 2;
      var tdx = refX - smx, tdy = refY - smy, tdl = Math.hypot(tdx, tdy) || 1;
      var score = sel * ((sox * tdx + soy * tdy) / tdl);
      if (score > bestScore) { bestScore = score; bestE = se; }
    }
    if (bestE >= 0) {
      var be2 = (bestE + 1) % sn;
      var bax = spt[2 * bestE], bay = spt[2 * bestE + 1], bbx = spt[2 * be2], bby = spt[2 * be2 + 1];
      var bel = Math.hypot(bbx - bax, bby - bay), bux = (bbx - bax) / bel, buy = (bby - bay) / bel;
      var bonx = buy, bony = -bux;
      var scx = (bax + bbx) / 2 + bonx * 0.6, scy = (bay + bby) / 2 + bony * 0.6;
      var signW = Math.min(20, Math.max(11, bel * 0.14)), signH = signW * 0.25;
      var signY0 = stationB.h + 0.30;
      var texSt = texStationSign();
      var gSt = new Geo();
      addSignQuad(gSt, scx, scy, 0, bonx, bony, signW, signH, { u0: 0, u1: 1, v0: 0, v1: 1 }, signY0, back);
      var mSt = new THREE.MeshLambertMaterial({ map: texSt, side: THREE.FrontSide, emissive: 0xffffff, emissiveMap: texSt, emissiveIntensity: 0 });
      addToScene(gSt.toMesh(mSt, true, false));
      W3.mats.station = mSt;
      W3.stats.stationSign = { w: signW, h: signH, y0: signY0 };
      // two short support posts under the board
      var gSp = new Geo();
      for (var spk = -1; spk <= 1; spk += 2) {
        var ppx = scx + bux * spk * signW * 0.33, ppy = scy + buy * spk * signW * 0.33;
        obbBox(gSp, ppx, ppy, 0, Math.atan2(bux, buy), 0.10, 0.10, stationB.h, signY0 + 0.05, C3('#5c646e'));
      }
      addToScene(gSp.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true }), true, false));
    }
  }
  // round 10: standing post signboards for every named POI / park that has no real OSM building to hang on
  // (double-faced panel with the same atlas tile readable from both sides + steel pole), merged per atlas page
  var SPLAN3 = getSignPlan();
  var postPagG = {};
  for (i = 0; i < SPLAN3.posts.length; i++) {
    var pit = SPLAN3.posts[i];
    var pat = SIGN_TILES[pit.key];
    if (!pat) { continue; }
    var pnb = nearestSeg(pit.ax, pit.ay, 1);
    var ptx, pty;
    if (pnb) { var pdx = pnb.qx - pit.ax, pdy = pnb.qy - pit.ay, pdl = Math.hypot(pdx, pdy) || 1; ptx = pdx / pdl; pty = pdy / pdl; }
    else { ptx = 0; pty = 1; }
    var pw = Math.max(2.4, Math.min(7.0, String(pit.t).length * 0.44 + 1.6));
    var phh = pw * 0.28;
    var ppostH = 3.15;
    var pyb = ppostH + 0.12;
    var pgg = postPagG[pat.page]; if (!pgg) { pgg = postPagG[pat.page] = new Geo(); }
    addSignQuad(pgg, pit.ax, pit.ay, 0, ptx, pty, pw, phh, pat, pyb, null);                  // face toward the road
    addSignQuad(pgg, pit.ax - ptx * 0.06, pit.ay - pty * 0.06, 0, -ptx, -pty, pw, phh, pat, pyb, null);   // readable from behind
    // dark board edge between the faces + pole + base
    obbBox(poles, pit.ax, pit.ay, pyb + 0.02, Math.atan2(ptx, pty), 0.05, pw / 2 + 0.04, 0, phh - 0.04, C3('#2a2d31'));
    obbBox(poles, pit.ax, pit.ay, 0, Math.atan2(ptx, pty), 0.07, 0.07, 0, pyb + phh + 0.05, C3('#5f666e'));
    obbBox(poles, pit.ax, pit.ay, 0, Math.atan2(ptx, pty), 0.22, 0.22, 0, 0.22, C3('#8a8f96'));
    W3.signGlowList.push([pit.ax, pyb + phh * 0.5, -pit.ay, pw]);
    pit.placed = true; W3.nameSignStats.placedPost++;
    W3.signIndex.push({ t: pit.t, k: pit.kind, c: pit.cls, x: Math.round(pit.ax * 10) / 10, y: Math.round(pit.ay * 10) / 10, f: pat.page });
  }
  for (var ppg in postPagG) {
    var pgi = parseInt(ppg, 10);
    var pmat = W3.mats['signShop' + pgi];
    if (!pmat) {
      pmat = new THREE.MeshBasicMaterial({ map: SHOP_ATLASES[pgi].tex, side: THREE.FrontSide });
      pmat.toneMapped = false; pmat.color = new THREE.Color(0.92, 0.92, 0.92);
      W3.mats['signShop' + pgi] = pmat; if (pgi === 0) { W3.mats.signShop = pmat; }
    }
    addToScene(postPagG[ppg].toMesh(pmat, false, false));
  }
  // mesh g1: road/tour/guide/lm plates + speed circles (opaque atlas). FrontSide: text only on the face, grey panel behind
  var m1 = new THREE.MeshLambertMaterial({ map: ATLAS.tex, side: THREE.FrontSide, emissive: 0xffffff, emissiveMap: ATLAS.tex, emissiveIntensity: 0 });
  addToScene(g1.toMesh(m1, true, false));
  // mesh g2: bus stop plates (ATLAS2 also holds opaque shop signs)
  var mSpeed = new THREE.MeshLambertMaterial({ map: ATLAS2.tex, side: THREE.FrontSide, emissive: 0xffffff, emissiveMap: ATLAS2.tex, emissiveIntensity: 0 });
  addToScene(g2.toMesh(mSpeed, true, false));
  W3.mats.signs = m1; W3.mats.signs2 = mSpeed;
  W3.stats.signFrontQuads = (g1.nv + g2.nv) / 4;
  W3.stats.signBackQuads = back.nv / 4;
  // grey back panels for every plate (front-side text, so backs read as plain metal)
  var mBack = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.FrontSide });
  addToScene(back.toMesh(mBack, true, false));
  addToScene(poles.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, false));
}

function buildWallsFences() {
  var i;
  var gs = new Geo(), gp = new Geo(), gcon = new Geo(), gbrick = new Geo(), gao = new Geo();
  // round 7: Korean neighbourhood walls — textured concrete-block or red-brick faces with a knocked-down base grime
  // gradient, a concrete coping cap slab on top and a soft contact-AO strip hugging both faces
  for (i = 0; i < walls.length; i++) {
    var w = walls[i];
    var dx = w.x2 - w.x1, dy = w.y2 - w.y1, l = Math.hypot(dx, dy); if (l < 0.3) { continue; }
    var tx = dx / l, ty = dy / l, nx = ty, ny = -tx, th = 0.14;
    var col = C3(w.col || '#cfc8bb');
    var yb = 0.03, yt = w.h;
    var a = [w.x1 - nx * th, yb, -(w.y1 - ny * th)], b = [w.x2 - nx * th, yb, -(w.y2 - ny * th)];
    var c = [w.x2 - nx * th, yt, -(w.y2 - ny * th)], d = [w.x1 - nx * th, yt, -(w.y1 - ny * th)];
    var e = [w.x1 + nx * th, yb, -(w.y1 + ny * th)], f = [w.x2 + nx * th, yb, -(w.y2 + ny * th)];
    var g = [w.x2 + nx * th, yt, -(w.y2 + ny * th)], h = [w.x1 + nx * th, yt, -(w.y1 + ny * th)];
    if (w.stone) {
      var u0 = 0, u1 = l / 2.4, vt = yt / 1.2;
      gs.quad(a, b, c, d, [[u1, 0], [u0, 0], [u0, vt], [u1, vt]], tint3Arr(col, 1.25), [-nx, 0, ny]);
      gs.quad(f, e, h, g, [[u0, 0], [u1, 0], [u1, vt], [u0, vt]], tint3Arr(col, 0.9), [nx, 0, -ny]);
      gs.quad(h, g, c, d, [[0, vt], [u1, vt], [u1, vt + 0.12], [0, vt + 0.12]], tint3Arr(col, 1.1), [0, 1, 0]);
    } else {
      var isBrick = ((w.seed || 0) < 0.36);
      var wallG = isBrick ? gbrick : gcon;
      var wcol = isBrick ? mixC3(w.col || '#cfc8bb', '#bf6a4e', 0.78) : col;
      var tw = 1.6, vtw = yt / tw, tu0 = ((w.seed || 0) * 5.3) % 4, tu1 = tu0 + l / tw;
      wallG.quad(a, b, c, d, [[tu1, 0], [tu0, 0], [tu0, vtw], [tu1, vtw]], [tint3Arr(wcol, 0.70), tint3Arr(wcol, 0.70), wcol, wcol], [-nx, 0, ny]);
      wallG.quad(f, e, h, g, [[tu0, 0], [tu1, 0], [tu1, vtw], [tu0, vtw]], [tint3Arr(wcol, 0.62), tint3Arr(wcol, 0.62), tint3Arr(wcol, 0.90), tint3Arr(wcol, 0.90)], [nx, 0, -ny]);
      var capC = isBrick ? C3('#cfc8bb') : C3('#b6b1a5');
      if (densAt(w.x1, w.y1) >= 0.5) { obbBox(gp, (w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2, yt, Math.atan2(tx, ty), l / 2 + 0.03, th + 0.06, 0, 0.085, tint3Arr(capC, 0.86), tint3Arr(capC, 1.10)); }
    }
    // ground-contact AO strips on both faces (u = 0 at the wall, alpha fades to 0 outward) — round 9: core only
    var aoOn = densAt(w.x1, w.y1) >= 0.5;
    var aoW = 0.62, aoy = 0.152;
    if (aoOn) {
      gao.quad([w.x1 - nx * th, aoy, -(w.y1 - ny * th)], [w.x2 - nx * th, aoy, -(w.y2 - ny * th)], [w.x2 - nx * (th + aoW), aoy, -(w.y2 - ny * (th + aoW))], [w.x1 - nx * (th + aoW), aoy, -(w.y1 - ny * (th + aoW))], [[0, 0], [0, 1], [1, 1], [1, 0]], [1, 1, 1], [0, 1, 0]);
      gao.quad([w.x2 + nx * th, aoy, -(w.y2 + ny * th)], [w.x1 + nx * th, aoy, -(w.y1 + ny * th)], [w.x1 + nx * (th + aoW), aoy, -(w.y1 + ny * (th + aoW))], [w.x2 + nx * (th + aoW), aoy, -(w.y2 + ny * (th + aoW))], [[0, 0], [0, 1], [1, 1], [1, 0]], [1, 1, 1], [0, 1, 0]);
    }
  }
  var stoneMat = new THREE.MeshLambertMaterial({ map: texStone(), vertexColors: true, side: THREE.DoubleSide });
  addToScene(gs.toMesh(stoneMat, true, true));
  var concMat = new THREE.MeshLambertMaterial({ map: texWallConc(), vertexColors: true, side: THREE.DoubleSide });
  addToScene(gcon.toMesh(concMat, true, true));
  var brickMat = new THREE.MeshLambertMaterial({ map: texWallBrick(), vertexColors: true, side: THREE.DoubleSide });
  addToScene(gbrick.toMesh(brickMat, true, true));
  var plainMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  addToScene(gp.toMesh(plainMat, true, true));
  W3.mats.wallConc = concMat; W3.mats.wallBrick = brickMat;
  W3.stats.wallConcWalls = gcon.nv / 4; W3.stats.wallBrickWalls = gbrick.nv / 4; W3.stats.wallCapBoxes = walls.length;
  var aoMat = new THREE.MeshBasicMaterial({ map: texAO(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  addToScene(gao.toMesh(aoMat, false, false), { mirror: false });
  W3.mats.ao = aoMat; W3.stats.aoWallVerts = gao.nv;

  // yellow pedestrian guard fences: posts + 2 rails
  var gf = new Geo(), fy = C3('#e8b520');
  for (i = 0; i < fences.length; i++) {
    var f2 = fences[i];
    var fdx = f2.x2 - f2.x1, fdy = f2.y2 - f2.y1, fl = Math.hypot(fdx, fdy); if (fl < 0.5) { continue; }
    var ftx = fdx / fl, fty = fdy / fl;
    var ang = Math.atan2(ftx, fty);
    obbBox(gf, (f2.x1 + f2.x2) / 2, (f2.y1 + f2.y2) / 2, 0.92, ang, fl / 2, 0.03, 0, 0.06, fy);
    obbBox(gf, (f2.x1 + f2.x2) / 2, (f2.y1 + f2.y2) / 2, 0.5, ang, fl / 2, 0.025, 0, 0.05, fy);
    var np = Math.max(2, Math.round(fl / 2.0));
    for (var p = 0; p <= np; p++) {
      var t = p / np, px = f2.x1 + fdx * t, py = f2.y1 + fdy * t;
      obbBox(gf, px, py, 0, ang, 0.04, 0.04, 0, f2.h, fy);
    }
  }
  var fenceMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  addToScene(gf.toMesh(fenceMat, true, false));
  W3.mats.guard = fenceMat;  // round 13: pedestrian guard fences / rails get procedural dirt noise
  var gb = new Geo(), bc = C3('#c9c4b8');
  for (i = 0; i < bollards.length; i++) {
    var b2 = bollards[i];
    obbBox(gb, b2.x, b2.y, 0, 0, 0.09, 0.09, 0, b2.h, bc);
  }
  addToScene(gb.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true }), true, false));
  // plaza props: slatted timber benches with steel legs/backrest, concrete planters with rim + shrubs
  var gpp = new Geo();
  for (i = 0; i < plazaProps.length; i++) {
    var pr = plazaProps[i];
    if (pr.planter) {
      obbBox(gpp, pr.x, pr.y, 0, pr.a, 0.50, 0.84, 0, 0.56, C3('#8d8a82'));
      obbBox(gpp, pr.x, pr.y, 0, pr.a, 0.56, 0.90, 0.50, 0.64, C3('#a19e96'), C3('#b5b2a9'));
      obbBox(gpp, pr.x, pr.y, 0, pr.a, 0.44, 0.76, 0.64, 0.68, C3('#463d32'));
      for (var sb = -1; sb <= 1; sb += 2) {
        var sx0 = pr.x + Math.cos(pr.a) * 0.36 * sb, sy0 = pr.y - Math.sin(pr.a) * 0.36 * sb;
        obbBox(gpp, sx0, sy0, 0, pr.a, 0.28, 0.30, 0.66, 1.02 + 0.12 * (sb > 0 ? 1 : 0), C3('#46633c'), C3('#5b7b48'));
      }
    } else {
      for (var lg = -1; lg <= 1; lg += 2) {
        var lx0 = pr.x + Math.cos(pr.a) * 0.72 * lg, ly0 = pr.y - Math.sin(pr.a) * 0.72 * lg;
        obbBox(gpp, lx0, ly0, 0, pr.a, 0.34, 0.05, 0, 0.42, C3('#3d4146'));
      }
      for (var sl = -1; sl <= 1; sl++) {
        var so = sl * 0.15;
        var slx = pr.x + Math.sin(pr.a) * so, sly = pr.y + Math.cos(pr.a) * so;
        obbBox(gpp, slx, sly, 0, pr.a, 0.155, 0.95, 0.42, 0.48, C3('#8a633f'), C3('#a2784d'));
      }
      for (var br3 = 0; br3 < 2; br3++) {
        var bz = 0.71 + br3 * 0.23;
        var bx0 = pr.x + Math.sin(pr.a) * 0.40, by0 = pr.y + Math.cos(pr.a) * 0.40;
        obbBox(gpp, bx0, by0, 0, pr.a, 0.035, 0.95, bz, bz + 0.11, C3('#7d5a3a'));
      }
    }
  }
  addToScene(gpp.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true }), true, false));
  // round 7: contact AO around real building footprints + soft elliptical shadows under the plaza benches / planters
  var gbAO = new Geo();
  for (i = 0; i < buildings.length; i++) {
    var bld = buildings[i]; if (bld.f) { continue; }
    var bpA = bld.pts, bnA = bpA.length >> 1, aoW2 = 0.66, aoy2 = 0.152;
    for (var bj = 0; bj < bnA; bj++) {
      var bk = (bj + 1) % bnA;
      var bax = bpA[2 * bj], bay = bpA[2 * bj + 1], bbx = bpA[2 * bk], bby = bpA[2 * bk + 1];
      var bex = bbx - bax, bey = bby - bay, bel = Math.hypot(bex, bey); if (bel < 0.5) { continue; }
      var box = bld.ccw ? bey / bel : -bey / bel, boy = bld.ccw ? -bex / bel : bex / bel;
      gbAO.quad([bax + box * 0.03, aoy2, -(bay + boy * 0.03)], [bbx + box * 0.03, aoy2, -(bby + boy * 0.03)], [bbx + box * aoW2, aoy2, -(bby + boy * aoW2)], [bax + box * aoW2, aoy2, -(bay + boy * aoW2)], [[0, 0], [0, 1], [1, 1], [1, 0]], [1, 1, 1], [0, 1, 0]);
    }
  }
  addToScene(gbAO.toMesh(new THREE.MeshBasicMaterial({ map: texAO(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), false, false), { mirror: false });
  W3.stats.aoBldVerts = gbAO.nv;
  // elliptical ground shadows under plaza props
  var gpao = new Geo(), aoe = texAOEllipse();
  for (i = 0; i < plazaProps.length; i++) {
    var prA = plazaProps[i];
    var ahx = prA.planter ? 0.62 : 1.05, ahz = prA.planter ? 0.95 : 0.58;
    var cs = Math.cos(prA.a), sn = Math.sin(prA.a);
    function AOQ(lx, lz) { return [prA.x + cs * lx + sn * lz, 0.156, -(prA.y - sn * lx + cs * lz)]; }
    gpao.quad(AOQ(-ahx, -ahz), AOQ(ahx, -ahz), AOQ(ahx, ahz), AOQ(-ahx, ahz), [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1], [0, 1, 0]);
  }
  if (gpao.nv) { addToScene(gpao.toMesh(new THREE.MeshBasicMaterial({ map: aoe, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }), false, false), { mirror: false }); }
  W3.stats.aoPropVerts = gpao.nv;
}

/* =========================================================================================
   ROUND 7: STATION FORECOURT LIFE + BUS SHELTERS (paving band, kerb, bollards, bay paint, tactile, bikes, benches)
   ========================================================================================= */
function buildPlazaLife() {
  var i, j;
  var gStruct = new Geo();       // opaque street furniture (bollards, shelter frames, benches, bike rack)
  var gGlass = new Geo();        // shelter glass panels
  var gBoard = new Geo();        // shelter route boards (textured)
  var gPave = new Geo();         // granite border band (textured)
  var gTact = new Geo();         // yellow tactile strip (textured)
  var gBusMark = new Geo(), gTaxiMark = new Geo();
  var gAO = new Geo();           // soft elliptical shadows under shelters / racks
  var stats = { shelters: 0, plazaBollards: 0, bayMarks: 0, tactileQuads: 0, borderQuads: 0, bikes: 0, extraBenches: 0 };
  function addBench(g, x, y, a) {
    // slatted timber bench with steel legs + backrest (same vocabulary as the plaza props)
    for (var lg = -1; lg <= 1; lg += 2) {
      obbBox(g, x + Math.cos(a) * 0.72 * lg, y - Math.sin(a) * 0.72 * lg, 0, a, 0.34, 0.05, 0, 0.42, C3('#3d4146'));
    }
    for (var sl = -1; sl <= 1; sl++) {
      var so = sl * 0.15;
      obbBox(g, x + Math.sin(a) * so, y + Math.cos(a) * so, 0, a, 0.155, 0.95, 0.42, 0.48, C3('#8a633f'), C3('#a2784d'));
    }
    for (var br = 0; br < 2; br++) {
      var bz = 0.71 + br * 0.23;
      obbBox(g, x + Math.sin(a) * 0.40, y + Math.cos(a) * 0.40, 0, a, 0.035, 0.95, bz, bz + 0.11, C3('#7d5a3a'));
    }
  }
  function addWheel(g, cx, cy, fx, fy, r, wid, col) {
    var rx = fy, ry = -fx, seg = 10;
    for (var k = 0; k < seg; k++) {
      var a0 = 2 * Math.PI * k / seg, a1 = 2 * Math.PI * (k + 1) / seg;
      var c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      var A0 = [cx + fx * c0 * r - rx * wid * 0.5, 0.33 + s0 * r, -(cy + fy * c0 * r - ry * wid * 0.5)];
      var B0 = [cx + fx * c1 * r - rx * wid * 0.5, 0.33 + s1 * r, -(cy + fy * c1 * r - ry * wid * 0.5)];
      var C1 = [cx + fx * c1 * r + rx * wid * 0.5, 0.33 + s1 * r, -(cy + fy * c1 * r + ry * wid * 0.5)];
      var D0 = [cx + fx * c0 * r + rx * wid * 0.5, 0.33 + s0 * r, -(cy + fy * c0 * r + ry * wid * 0.5)];
      g.quad(A0, B0, C1, D0, null, col);
    }
  }
  function addBike(g, x, y, a, frameCol) {
    var fx = Math.sin(a), fy = Math.cos(a), rc = C3('#25292d');
    addWheel(g, x - fx * 0.50, y - fy * 0.50, fx, fy, 0.32, 0.045, rc);
    addWheel(g, x + fx * 0.50, y + fy * 0.50, fx, fy, 0.32, 0.045, rc);
    obbBox(g, x + fx * 0.03, y + fy * 0.03, 0.58, a, 0.40, 0.032, 0, 0.045, frameCol);
    obbBox(g, x - fx * 0.27, y - fy * 0.27, 0.33, a, 0.038, 0.038, 0, 0.33, frameCol);
    obbBox(g, x + fx * 0.34, y + fy * 0.34, 0.33, a, 0.038, 0.038, 0, 0.44, frameCol);
    obbBox(g, x - fx * 0.29, y - fy * 0.29, 0.66, a, 0.10, 0.065, 0, 0.05, C3('#2a2c30'));
    obbBox(g, x + fx * 0.34, y + fy * 0.34, 0.92, a + Math.PI / 2, 0.24, 0.022, 0, 0.04, C3('#4d545c'));
  }
  // one bus shelter: centre (cx, cy) at the roof middle; (tx,ty) along the road; (nxr,nyr) unit vector toward the road centre
  function addShelter(cx, cy, tx, ty, nxr, nyr) {
    var ang = Math.atan2(tx, ty), hl = 2.45, hw = 0.78, RH = 2.48;
    obbBox(gStruct, cx, cy, RH, ang, hl, hw, 0, 0.085, C3('#434a52'), C3('#5d6671'));
    obbBox(gStruct, cx + nxr * hw * 0.92, cy + nyr * hw * 0.92, RH - 0.07, ang, hl, 0.035, 0, 0.055, C3('#8e97a2'));
    var pl = hl - 0.30, pw = hw - 0.15;
    for (var s1 = -1; s1 <= 1; s1 += 2) {
      for (var s2 = -1; s2 <= 1; s2 += 2) {
        obbBox(gStruct, cx + tx * pl * s1 + nxr * pw * s2, cy + ty * pl * s1 + nyr * pw * s2, 0, ang, 0.038, 0.038, 0, RH - 0.02, C3('#394048'));
      }
    }
    // glass back panel + top / bottom rails
    var bxg = cx - nxr * pw, byg = cy - nyr * pw;
    gGlass.quad([bxg - tx * (pl - 0.08), 0.36, -(byg - ty * (pl - 0.08))], [bxg + tx * (pl - 0.08), 0.36, -(byg + ty * (pl - 0.08))], [bxg + tx * (pl - 0.08), RH - 0.14, -(byg + ty * (pl - 0.08))], [bxg - tx * (pl - 0.08), RH - 0.14, -(byg - ty * (pl - 0.08))], null, [1, 1, 1], [-nxr, 0, nyr]);
    obbBox(gStruct, bxg, byg, RH - 0.16, ang, pl - 0.04, 0.025, 0, 0.05, C3('#7a838d'));
    obbBox(gStruct, bxg, byg, 0.36, ang, pl - 0.04, 0.025, 0, 0.04, C3('#7a838d'));
    // bench against the back: steel legs + 3 timber slats
    var bxB = cx - nxr * (pw - 0.22), byB = cy - nyr * (pw - 0.22);
    for (var bl = -1; bl <= 1; bl += 2) {
      obbBox(gStruct, bxB + tx * 1.15 * bl, byB + ty * 1.15 * bl, 0, ang, 0.04, 0.20, 0, 0.43, C3('#3d434a'));
    }
    for (var sl = 0; sl < 3; sl++) {
      obbBox(gStruct, bxB + nxr * (sl - 1) * 0.145, byB + nyr * (sl - 1) * 0.145, 0.43, ang, 1.32, 0.058, 0, 0.045, C3('#9a6f42'), C3('#b08652'));
    }
    // route board near the +tangent end: pole, backing box and two textured faces
    var rx = cx + tx * (hl - 0.20) + nxr * (pw + 0.10), ry = cy + ty * (hl - 0.20) + nyr * (pw + 0.10);
    obbBox(gStruct, rx, ry, 0, ang, 0.035, 0.035, 0, 2.34, C3('#7e858c'));
    obbBox(gStruct, rx, ry, 1.16, ang, 0.42, 0.028, 0, 1.18, C3('#343b43'));
    for (var fcs = -1; fcs <= 1; fcs += 2) {
      var bcx = rx + nxr * 0.042 * fcs, bcy = ry + nyr * 0.042 * fcs;
      var rdx = fcs > 0 ? -nyr : nyr, rdy = fcs > 0 ? nxr : -nxr;
      var wb = 0.385, yb0 = 1.175, yb1 = 2.325;
      var qa = [bcx - rdx * wb, yb0, -(bcy - rdy * wb)], qb = [bcx + rdx * wb, yb0, -(bcy + rdy * wb)];
      var qc = [bcx + rdx * wb, yb1, -(bcy + rdy * wb)], qd = [bcx - rdx * wb, yb1, -(bcy - rdy * wb)];
      gBoard.quad(qa, qb, qc, qd, [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1], [nxr * fcs, 0, -nyr * fcs]);
    }
    // soft elliptical ground shadow + AO under the shelter
    var ahx = hl * 0.82, ahz = hw * 1.05;
    gAO.quad([cx - tx * ahx - nxr * ahz, 0.158, -(cy - ty * ahx - nyr * ahz)], [cx + tx * ahx - nxr * ahz, 0.158, -(cy + ty * ahx - nyr * ahz)], [cx + tx * ahx + nxr * ahz, 0.158, -(cy + ty * ahx + nyr * ahz)], [cx - tx * ahx + nxr * ahz, 0.158, -(cy - ty * ahx + nyr * ahz)], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1], [0, 1, 0]);
    stats.shelters++;
  }
  var placed = [];
  function shelterClear(cx, cy, tx, ty, nxr, nyr) {
    var hl = 2.45, hw = 0.82;
    for (var a1 = -1; a1 <= 1; a1 += 2) {
      for (var a2 = -1; a2 <= 1; a2 += 2) {
        for (var f2 = 0; f2 <= 1; f2++) {
          var qx = cx + tx * hl * a1 * (f2 ? 0.95 : 0.45) + nxr * hw * a2 * f2;
          var qy = cy + ty * hl * a1 * (f2 ? 0.95 : 0.45) + nyr * hw * a2 * f2;
          if (onRoadSurface(qx, qy, 0.05) || bldAt(qx, qy, 0.15).length || inWater(qx, qy)) { return false; }
        }
      }
    }
    for (var q = 0; q < trees.length; q++) {
      var tr = trees[q];
      if (Math.abs(tr.x - cx) > 4.2 || Math.abs(tr.y - cy) > 4.2) { continue; }
      var ddx = tr.x - cx, ddy = tr.y - cy;
      if (Math.abs(ddx * tx + ddy * ty) < hl + 0.35 && Math.abs(ddx * nxr + ddy * nyr) < hw + 0.30) { return false; }
    }
    for (var l = 0; l < lampsF.length; l++) {
      var lp = lampsF[l];
      var dlx = lp.x - cx, dly = lp.y - cy;
      if (Math.abs(dlx * tx + dly * ty) < hl + 0.3 && Math.abs(dlx * nxr + dly * nyr) < hw + 0.3) { return false; }
    }
    for (var p2 = 0; p2 < placed.length; p2++) {
      if (Math.hypot(placed[p2][0] - cx, placed[p2][1] - cy) < 7.5) { return false; }
    }
    return true;
  }

  for (i = 0; i < areas.length; i++) {
    var qz = areas[i];
    if (qz.t !== 'ped') { continue; }
    var ed = qz.edge;
    if (ed) {
      var ex = ed.tx, ey = ed.ty, inx = ed.nx, iny = ed.ny, el = ed.len;
      // 1) granite border band along the road-facing edge (0.30 .. 1.15 m inside the kerb)
      var bi0 = 0.30, bi1 = 1.15, yP = 0.104, bRep = el / 2.0;
      gPave.quad([ed.ax + inx * bi0, yP, -(ed.ay + iny * bi0)], [ed.bx + inx * bi0, yP, -(ed.by + iny * bi0)], [ed.bx + inx * bi1, yP, -(ed.by + iny * bi1)], [ed.ax + inx * bi1, yP, -(ed.ay + iny * bi1)], [[0, 0], [bRep, 0], [bRep, 1], [0, 1]], [1, 1, 1], [0, 1, 0]);
      stats.borderQuads++;
      // 2) pale granite kerb strip at the edge + vertical kerb face down to the carriageway
      gStruct.quad([ed.ax, 0.110, -ed.ay], [ed.bx, 0.110, -ed.by], [ed.bx + inx * 0.30, 0.114, -(ed.by + iny * 0.30)], [ed.ax + inx * 0.30, 0.114, -(ed.ay + iny * 0.30)], null, C3('#cdc7ba'), [0, 1, 0]);
      gStruct.quad([ed.ax, 0.02, -ed.ay], [ed.bx, 0.02, -ed.by], [ed.bx, 0.110, -ed.by], [ed.ax, 0.110, -ed.ay], null, C3('#b1ab9f'), [-inx, 0, iny]);
      // 3) steel bollards along the kerb, skipping the painted bus / taxi bays
      for (var sb2 = 1.4; sb2 < el - 1.0; sb2 += 2.6) {
        var bxq = ed.ax + ex * sb2 + inx * 0.44, byq = ed.ay + ey * sb2 + iny * 0.44;
        var inBay = false;
        for (var mk = 0; mk < (qz.marks || []).length; mk++) {
          var M0 = qz.marks[mk], dxq = bxq - M0.cx, dyq = byq - M0.cy;
          if (Math.abs(dxq * M0.tx + dyq * M0.ty) < M0.L * 0.5 + 1.2 && Math.abs(dxq * M0.nx + dyq * M0.ny) < M0.W * 0.5 + 1.1) { inBay = true; break; }
        }
        if (inBay) { continue; }
        cylGeo(gStruct, bxq, byq, 0.10, 0.060, 0.82, 8, C3('#565c63'));
        cylGeo(gStruct, bxq, byq, 0.79, 0.068, 0.085, 8, C3('#e3d9a6'));
        cylGeo(gStruct, bxq, byq, 0.90, 0.072, 0.05, 8, C3('#7c828a'));
        stats.plazaBollards++;
      }
    }
    // 4) painted bus / taxi bay boxes
    for (var m2 = 0; m2 < (qz.marks || []).length; m2++) {
      var mk2 = qz.marks[m2];
      var hx = mk2.tx * mk2.L * 0.5, hy = mk2.ty * mk2.L * 0.5, wx = mk2.nx * mk2.W * 0.5, wy = mk2.ny * mk2.W * 0.5;
      var yy = 0.107;
      var q0 = [mk2.cx - hx - wx, yy, -(mk2.cy - hy - wy)], q1 = [mk2.cx + hx - wx, yy, -(mk2.cy + hy - wy)];
      var q2 = [mk2.cx + hx + wx, yy, -(mk2.cy + hy + wy)], q3 = [mk2.cx - hx + wx, yy, -(mk2.cy - hy + wy)];
      var gg2 = mk2.label === '택시' ? gTaxiMark : gBusMark;
      gg2.quad(q0, q1, q2, q3, [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1], [0, 1, 0]);
      stats.bayMarks++;
    }
    // 5) yellow tactile paving strip from the station side to the kerb
    for (var t2 = 0; t2 < (qz.tactile || []).length; t2++) {
      var tq = qz.tactile[t2], tqy = 0.105;
      var tlen = Math.hypot(tq[2] - tq[0], tq[3] - tq[1]);
      gTact.quad([tq[0], tqy, -tq[1]], [tq[2], tqy, -tq[3]], [tq[4], tqy, -tq[5]], [tq[6], tqy, -tq[7]], [[0, 0], [tlen / 0.3, 0], [tlen / 0.3, 2], [0, 2]], [1, 1, 1], [0, 1, 0]);
      stats.tactileQuads++;
    }
    // 6) station forecourt bus shelter at the painted bus bay
    if (qz.marks && qz.marks.length && qz.edge) {
      var bm = qz.marks[0];
      var scx = bm.cx + bm.nx * (bm.W * 0.5 + 0.15 + 0.78), scy = bm.cy + bm.ny * (bm.W * 0.5 + 0.15 + 0.78);
      if (shelterClear(scx, scy, bm.tx, bm.ty, -bm.nx, -bm.ny)) {
        addShelter(scx, scy, bm.tx, bm.ty, -bm.nx, -bm.ny); placed.push([scx, scy]);
        // extra bench beside the shelter (toward +tangent) and one facing the plaza
        var ebx = scx + bm.tx * 4.4 + bm.nx * 0.4, eby = scy + bm.ty * 4.4 + bm.ny * 0.4;
        if (!bldAt(ebx, eby, 0.4).length && !onRoadSurface(ebx, eby, 0.2) && pointInPoly(ebx, eby, qz.pts)) { addBench(gStruct, ebx, eby, Math.atan2(bm.tx, bm.ty)); stats.extraBenches++; }
        var ebx2 = scx - bm.tx * 4.2 - bm.nx * 1.2, eby2 = scy - bm.ty * 4.2 - bm.ny * 1.2;
        if (!bldAt(ebx2, eby2, 0.4).length && !onRoadSurface(ebx2, eby2, 0.2) && pointInPoly(ebx2, eby2, qz.pts)) { addBench(gStruct, ebx2, eby2, Math.atan2(-bm.tx, -bm.ty)); stats.extraBenches++; }
      }
    }
    // 7) parked bicycle rack near the station building side of the plaza
    if (qz.a > 4000 && M.landmarks.station) {
      var stx = M.landmarks.station[0], sty = M.landmarks.station[1];
      var ddx0 = stx - qz.x, ddy0 = sty - qz.y, dl0 = Math.hypot(ddx0, ddy0) || 1; ddx0 /= dl0; ddy0 /= dl0;
      var placedRack = false;
      for (var rad = 6; rad < 34 && !placedRack; rad += 2.5) {
        var rkx = qz.x + ddx0 * rad + (-ddy0) * 4.0, rky = qz.y + ddy0 * rad + ddx0 * 4.0;
        var ktx = -ddy0, kty = ddx0;   // rack row tangent (perpendicular to the station direction)
        var okR = pointInPoly(rkx, rky, qz.pts) && onPlazaInside(qz, rkx, rky, 1.6);
        for (var qp = 0; qp < plazaProps.length && okR; qp++) { if (Math.hypot(plazaProps[qp].x - rkx, plazaProps[qp].y - rky) < 3.0) { okR = false; } }
        for (var qm = 0; qm < (qz.marks || []).length && okR; qm++) { if (Math.hypot(qz.marks[qm].cx - rkx, qz.marks[qm].cy - rky) < 6.0) { okR = false; } }
        for (var qp2 = 0; qp2 < placed.length && okR; qp2++) { if (Math.hypot(placed[qp2][0] - rkx, placed[qp2][1] - rky) < 5.5) { okR = false; } }
        for (var qt = 0; qt < trees.length && okR; qt++) { if (Math.hypot(trees[qt].x - rkx, trees[qt].y - rky) < 3.0) { okR = false; } }
        for (var qb = 0; qb < buildings.length && okR; qb++) { var bb = buildings[qb]; if (rkx > bb.minx - 1.5 && rkx < bb.maxx + 1.5 && rky > bb.miny - 1.5 && rky < bb.maxy + 1.5 && inBuilding(rkx, rky)) { okR = false; } }
        if (!okR) { continue; }
        // rack: low steel rail on two posts + 6 parked bikes
        var rAng = Math.atan2(ktx, kty);
        obbBox(gStruct, rkx, rky, 0.72, rAng, 2.15, 0.028, 0, 0.05, C3('#5f666e'));
        obbBox(gStruct, rkx + ktx * 2.05, rky + kty * 2.05, 0, rAng, 0.035, 0.035, 0, 0.78, C3('#5f666e'));
        obbBox(gStruct, rkx - ktx * 2.05, rky - kty * 2.05, 0, rAng, 0.035, 0.035, 0, 0.78, C3('#5f666e'));
        var bikeCols = ['#3d6a8f', '#8f4a3d', '#4b7a54', '#7a6f4a', '#394b6b', '#6a4a7a'];
        for (var bk = 0; bk < 6; bk++) {
          var off = -1.75 + bk * 0.70;
          addBike(gStruct, rkx + ktx * off - ddx0 * 0.15, rky + kty * off - ddy0 * 0.15, Math.atan2(ddx0, ddy0) + (bk % 2 ? 0.08 : -0.06), C3(bikeCols[bk]));
          stats.bikes++;
        }
        gAO.quad([rkx - ktx * 2.5 - ddx0 * 0.9, 0.158, -(rky - kty * 2.5 - ddy0 * 0.9)], [rkx + ktx * 2.5 - ddx0 * 0.9, 0.158, -(rky + kty * 2.5 - ddy0 * 0.9)], [rkx + ktx * 2.5 + ddx0 * 0.9, 0.158, -(rky + kty * 2.5 + ddy0 * 0.9)], [rkx - ktx * 2.5 + ddx0 * 0.9, 0.158, -(rky - kty * 2.5 + ddy0 * 0.9)], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1], [0, 1, 0]);
        placedRack = true; placed.push([rkx, rky]);
      }
    }
  }
  // 8) roadside bus shelters on major bus stops along 온천대로 / 충무로
  var MAJOR = { '온천대로': 1, '충무로': 1 };
  for (i = 0; i < busF.length; i++) {
    var bs = busF[i];
    var nb = nearestSeg(bs.x, bs.y, 1);
    if (!nb || !MAJOR[nb.s.n]) { continue; }
    var sw = nb.s.sw || 0; if (sw < 2.0) { continue; }
    var sbs = ((bs.x - nb.qx) * nb.ty - (bs.y - nb.qy) * nb.tx) >= 0 ? 1 : -1;
    var nxr2 = sbs * nb.ty, nyr2 = -sbs * nb.tx;          // toward the road centre
    var dC = nb.s.w / 2 + 1.02;                            // shelter centre distance from the centreline (0.2 m clear of the kerb)
    var scx2 = nb.qx - nxr2 * dC, scy2 = nb.qy - nyr2 * dC;
    if (!shelterClear(scx2, scy2, nb.tx, nb.ty, nxr2, nyr2)) { continue; }
    addShelter(scx2, scy2, nb.tx, nb.ty, nxr2, nyr2); placed.push([scx2, scy2]);
  }

  // add the geometries to the scene
  addToScene(gStruct.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, true));
  if (gGlass.nv) {
    var glassMat = new THREE.MeshLambertMaterial({ color: 0xa8cadb, transparent: true, opacity: 0.30, side: THREE.DoubleSide, depthWrite: false });
    addToScene(gGlass.toMesh(glassMat, false, false), { mirror: false });
    W3.mats.shelterGlass = glassMat;
  }
  if (gBoard.nv) {
    var rbTex = texRouteBoard();
    var boardMat = new THREE.MeshLambertMaterial({ map: rbTex, side: THREE.FrontSide, emissive: 0xffffff, emissiveMap: rbTex, emissiveIntensity: 0, vertexColors: true });
    addToScene(gBoard.toMesh(boardMat, false, false), { mirror: false });
    W3.mats.routeBoard = boardMat;
  }
  if (gPave.nv) { addToScene(gPave.toMesh(new THREE.MeshLambertMaterial({ map: texPlazaBand() }), false, true), { mirror: false }); }
  if (gTact.nv) { addToScene(gTact.toMesh(new THREE.MeshLambertMaterial({ map: texTactile() }), false, true), { mirror: false }); }
  if (gBusMark.nv) { addToScene(gBusMark.toMesh(new THREE.MeshLambertMaterial({ map: texBayMark('버스'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), false, false), { mirror: false }); }
  if (gTaxiMark.nv) { addToScene(gTaxiMark.toMesh(new THREE.MeshLambertMaterial({ map: texBayMark('택시'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), false, false), { mirror: false }); }
  if (gAO.nv) { addToScene(gAO.toMesh(new THREE.MeshBasicMaterial({ map: texAOEllipse(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }), false, false), { mirror: false }); }
  W3.stats.plazaLife = stats;
  W3.stats.shelters = stats.shelters; W3.stats.plazaBollards = stats.plazaBollards; W3.stats.plazaBikes = stats.bikes;
  W3.stats.plazaTactile = stats.tactileQuads; W3.stats.plazaBorder = stats.borderQuads; W3.stats.bayMarks = stats.bayMarks;
}
/* point-inside with a margin (every sampled point pad metres around must stay inside the polygon) */
function onPlazaInside(qz, x, y, pad) {
  for (var k = 0; k < 8; k++) {
    var a = k * Math.PI / 4;
    if (!pointInPoly(x + Math.cos(a) * pad, y + Math.sin(a) * pad, qz.pts)) { return false; }
  }
  return true;
}

/* =========================================================================================
   ROUND 9 — ELEVATED ROAD OVERPASSES (고가도로)
   ========================================================================================= */
function ovOtherRoadGap(px, py, selfRi) {
  // distance from (px,py) to the nearest GROUND road carriageway+sidewalk edge (1e9 when clear)
  var ci = Math.floor(px / CELL), cj = Math.floor(py / CELL), best = 1e9;
  for (var gx = ci - 1; gx <= ci + 1; gx++) {
    for (var gy = cj - 1; gy <= cj + 1; gy++) {
      var arr = getGrid(segGrid, gx, gy); if (!arr) { continue; }
      for (var i = 0; i < arr.length; i++) {
        var s = arr[i]; if (s.ri === selfRi || s.ov || s.c === 'track' || s.c === 'pedestrian') { continue; }
        var dx = s.x2 - s.x1, dy = s.y2 - s.y1, l2 = dx * dx + dy * dy;
        var t = l2 > 1e-6 ? clamp(((px - s.x1) * dx + (py - s.y1) * dy) / l2, 0, 1) : 0;
        var d = Math.hypot(px - (s.x1 + dx * t), py - (s.y1 + dy * t)) - s.w / 2 - s.sw;
        if (d < best) { best = d; }
      }
    }
  }
  return best;
}
function ovStationPoly(rd, step) {
  // resample a road polyline into stations (x, y, s, smoothed tangent tx/ty, deck elevation e)
  var pts = rd.pts, n = pts.length >> 1, out = [], s = 0;
  out.push({ x: pts[0], y: pts[1], s: 0 });
  for (var i = 0; i < n - 1; i++) {
    var x1 = pts[2 * i], y1 = pts[2 * i + 1], x2 = pts[2 * i + 2], y2 = pts[2 * i + 3];
    var dl = Math.hypot(x2 - x1, y2 - y1); if (dl < 0.05) { continue; }
    var k = Math.max(1, Math.ceil(dl / step));
    for (var j = 1; j <= k; j++) { out.push({ x: x1 + (x2 - x1) * j / k, y: y1 + (y2 - y1) * j / k, s: s + dl * j / k }); }
    s += dl;
  }
  var m = out.length;
  for (var q = 0; q < m; q++) {
    var q0 = q > 0 ? q - 1 : 0, q1 = q < m - 1 ? q + 1 : m - 1;
    var tx = out[q1].x - out[q0].x, ty = out[q1].y - out[q0].y, tl = Math.hypot(tx, ty) || 1;
    out[q].tx = tx / tl; out[q].ty = ty / tl;
    out[q].e = rd.ov ? ovElevS(rd.ov, Math.min(rd.ov.L, out[q].s)) : 0;
  }
  return out;
}
function ribbonStation(g, st, offA, offB, yOff, uScale, vScale, col) {
  // horizontal ribbon along resampled stations: every station uses its own deck elevation e + yOff
  var n = st.length; if (n < 2) { return; }
  var w = Math.abs(offA - offB);
  for (var j = 1; j < n; j++) {
    var s0 = st[j - 1], s1 = st[j];
    var a0x = s0.x - s0.ty * offA, a0y = s0.y + s0.tx * offA, b0x = s0.x - s0.ty * offB, b0y = s0.y + s0.tx * offB;
    var a1x = s1.x - s1.ty * offA, a1y = s1.y + s1.tx * offA, b1x = s1.x - s1.ty * offB, b1y = s1.y + s1.tx * offB;
    var y0 = s0.e + yOff, y1 = s1.e + yOff;
    if (Math.abs(y1 - y0) < 1e-4 && y0 < 0.001 && yOff < 0) { continue; }
    g.quad([a0x, y0, -a0y], [b0x, y0, -b0y], [b1x, y1, -b1y], [a1x, y1, -a1y],
      [[0, s0.s * vScale], [w * uScale, s0.s * vScale], [w * uScale, s1.s * vScale], [0, s1.s * vScale]], col);
  }
}
function wallStation(g, st, off, yA, yB, col) {
  // vertical face along stations at lateral offset `off` (left-normal positive), from e+yA to e+yB, normal facing away from the centre line
  var sgn = off >= 0 ? 1 : -1;
  for (var j = 1; j < st.length; j++) {
    var s0 = st[j - 1], s1 = st[j];
    var tx = s0.tx + s1.tx, ty = s0.ty + s1.ty, tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    var nx = -ty * sgn, ny = tx * sgn;
    var ax = s0.x - s0.ty * off, ay = s0.y + s0.tx * off, bx = s1.x - s1.ty * off, by = s1.y + s1.tx * off;
    g.quad([ax, s0.e + yA, -ay], [bx, s1.e + yA, -by], [bx, s1.e + yB, -by], [ax, s0.e + yB, -ay], null, col, [nx, 0, -ny]);
  }
}
function ovStationAt(st, s) {
  for (var j = 1; j < st.length; j++) {
    if (s <= st[j].s || j === st.length - 1) {
      var s0 = st[j - 1], s1 = st[j], seg = (s1.s - s0.s) || 1, t = clamp((s - s0.s) / seg, 0, 1);
      return { x: s0.x + (s1.x - s0.x) * t, y: s0.y + (s1.y - s0.y) * t, tx: s1.tx, ty: s1.ty, e: s0.e + (s1.e - s0.e) * t };
    }
  }
  var sl = st[st.length - 1];
  return { x: sl.x, y: sl.y, tx: sl.tx, ty: sl.ty, e: sl.e };
}
function buildOverpasses() {
  var gDeck = new Geo(), gStruct = new Geo(), gMark = new Geo();
  var colDeck = C3('#95938c'), colSide = C3('#8b8882'), colPar = C3('#b6b2a8'), colParTop = C3('#c8c4ba'), colParIn = C3('#a6a298');
  var colPier = C3('#a3a09a'), colPierTop = C3('#8f8c86'), colCap = C3('#98958e'), colPierBase = C3('#8a8781');
  var colW = C3('#c8c5bb'), colY = C3('#dcb73a');
  var pierPos = [], nPier = 0, nRoad = 0;
  for (var i = 0; i < roads.length; i++) {
    var rd = roads[i];
    if (!rd.br || !rd.ov) { continue; }
    nRoad++;
    var ov = rd.ov, hw = rd.w / 2, W = hw + 0.52, PW = 0.32;    // W = deck half-width, PW = parapet thickness
    var st = ovStationPoly(rd, 5);
    // deck slab top (concrete shoulders), asphalt carriageway on top, slab underside (down-facing), slab sides
    ribbonStation(gStruct, st, W, -W, 0.02, 1 / 3, 1 / 3, colDeck);
    ribbonStation(gDeck, st, hw, -hw, 0.075, 1 / 6, 1 / 6, C3('#7c7e84'));
    ribbonStation(gStruct, st, -W, W, -0.55, 1 / 3, 1 / 3, colSide);
    wallStation(gStruct, st, W, -0.55, 0.02, colSide);
    wallStation(gStruct, st, -W, -0.55, 0.02, colSide);
    // parapet walls: outer face (from slab side up), top cap, inner face
    for (var sgn = -1; sgn <= 1; sgn += 2) {
      wallStation(gStruct, st, sgn * W, 0.02, 0.92, colPar);
      ribbonStation(gStruct, st, sgn * W, sgn * (W - PW), 0.92, 1 / 3, 1 / 3, colParTop);
      wallStation(gStruct, st, sgn * (W - PW), 0.02, 0.92, colParIn);
    }
    // deck markings: white edge lines + yellow centre line(s)
    ribbonStation(gMark, st, hw - 0.34, hw - 0.20, 0.10, 1 / 6, 1 / 6, colW);
    ribbonStation(gMark, st, -(hw - 0.20), -(hw - 0.34), 0.10, 1 / 6, 1 / 6, colW);
    if (rd.o === 0) {
      ribbonStation(gMark, st, 0.22, 0.09, 0.10, 1 / 6, 1 / 6, colY);
      ribbonStation(gMark, st, -0.09, -0.22, 0.10, 1 / 6, 1 / 6, colY);
    } else {
      ribbonStation(gMark, st, 0.06, -0.06, 0.10, 1 / 6, 1 / 6, colY);
    }
    // concrete piers + cap beams under the deck (every ~24 m; skipped where a crossing road runs below)
    var sStart = Math.max(ov.ramp * 0.5, 12), sEnd = ov.L - sStart;
    for (var ps = sStart; ps <= sEnd; ps += 24) {
      var e = ovElevS(ov, ps);
      if (e < 1.6) { continue; }
      var qp = ovStationAt(st, ps);
      var px = qp.x, py = qp.y, a = Math.atan2(qp.tx, qp.ty);
      var okP = false;
      for (var sh = 0; sh <= 12 && !okP; sh += 6) {
        var sx = px + (sh === 0 ? 0 : (Math.round(sh / 6) % 2 ? 1 : -1) * Math.ceil(sh / 12) * 12), sy = py;
        var xx = px + qp.tx * (sh === 0 ? 0 : Math.ceil(sh / 12) * 6);
        if (sh === 0) { sx = px; sy = py; } else { sx = px + qp.tx * ((sh % 12 === 6) ? sh : -sh); sy = py + qp.ty * ((sh % 12 === 6) ? sh : -sh); }
        if (ovOtherRoadGap(sx, sy, rd.i) < 1.2) { continue; }
        var dup = false;
        for (var k = 0; k < pierPos.length; k++) { if (Math.hypot(pierPos[k][0] - sx, pierPos[k][1] - sy) < 5.5) { dup = true; break; } }
        if (dup) { okP = true; break; }
        var colH = e - 0.55 - 0.50;
        if (colH < 0.9) { okP = true; break; }
        obbBox(gStruct, sx, sy, 0, a, 1.35, 0.85, 0, colH, colPier, colPierTop);
        obbBox(gStruct, sx, sy, 0, a, 1.75, 1.15, 0, 0.35, colPierBase);
        obbBox(gStruct, sx, sy, colH, a, 1.95, W * 0.85, 0, 0.50, colCap, colPierTop);
        pierPos.push([sx, sy]);
        nPier++;
        okP = true;
      }
    }
  }
  if (gDeck.nv) addToScene(gDeck.toMesh(new THREE.MeshLambertMaterial({ map: W3.texAsphalt, vertexColors: true, side: THREE.DoubleSide }), false, true));
  if (gStruct.nv) addToScene(gStruct.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, true));
  if (gMark.nv) addToScene(gMark.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }), false, true));
  W3.stats.overpasses = { roads: nRoad, piers: nPier };
  W3.stats.r9OverpassRoads = nRoad;
}

/* =========================================================================================
   ROUND 9 — ELEVATED JANGHANG LINE VIADUCT (장항선 고가) + 온양온천역
   ========================================================================================= */
var RAIL_DECK_Y = 7.15, RAIL_TOP_Y = 7.31, RAIL_PLAT_Y = 8.0;
function railSideHasTrack(rr, idx, sgn) {
  // true when another rail track runs parallel on that side of this run (no parapet between the twin tracks)
  var p = rr.p, n = p.length >> 1;
  var i = Math.floor((n - 1) / 2);
  var tx = p[2 * (i + 1)] - p[2 * i], ty = p[2 * (i + 1) + 1] - p[2 * i + 1], l = Math.hypot(tx, ty) || 1;
  var nx = -ty / l * sgn, ny = tx / l * sgn;
  var mx = (p[2 * i] + p[2 * (i + 1)]) / 2 + nx * 4.6, my = (p[2 * i + 1] + p[2 * (i + 1) + 1]) / 2 + ny * 4.6;
  for (var k = 0; k < railRuns.length; k++) {
    if (k === idx) { continue; }
    var q = railRuns[k].p;
    for (var j = 0; j + 3 < q.length; j += 2) {
      var dx = q[j + 2] - q[j], dy = q[j + 3] - q[j + 1], l2 = dx * dx + dy * dy;
      var t = l2 > 1e-9 ? clamp(((mx - q[j]) * dx + (my - q[j + 1]) * dy) / l2, 0, 1) : 0;
      if (Math.hypot(mx - (q[j] + dx * t), my - (q[j + 1] + dy * t)) < 3.2) { return true; }
    }
  }
  return false;
}
function buildRail() {
  var i, j;
  var gbal = new Geo(), gsl = new Geo(), grail = new Geo(), gplat = new Geo();
  var gDeck = new Geo(), gUnder = new Geo(), gPar = new Geo(), gPier = new Geo(), gCat = new Geo();
  var colDeck = C3('#93918b'), colUnder = C3('#83817b'), colPar = C3('#b4b0a6'), colParTop = C3('#c7c3b9');
  var colPier = C3('#a29f98'), colPierTop = C3('#8e8b85'), colCap = C3('#97948d'), colMast = C3('#6d7378'), colArm = C3('#7d8388');
  var pierPos = [], mastPos = [], nPier = 0, nMast = 0;
  var wirePos = [];
  for (i = 0; i < railRuns.length; i++) {
    var rr = railRuns[i];
    var p = rr.p, n = p.length >> 1;
    var HW = 2.7;
    // deck slab (top + underside), slab side faces
    ribbon(gDeck, p, HW, -HW, RAIL_DECK_Y, 1 / 3, 1 / 3, colDeck);
    ribbon(gUnder, p, -HW, HW, RAIL_DECK_Y - 0.60, 1 / 3, 1 / 3, colUnder);
    curbFace(gUnder, p, HW, RAIL_DECK_Y - 0.60, RAIL_DECK_Y, colDeck);
    curbFace(gUnder, p, -HW, RAIL_DECK_Y - 0.60, RAIL_DECK_Y, colDeck);
    // parapets: only on the outer side(s) when a twin track runs beside this one
    var hasL = railSideHasTrack(rr, i, 1), hasR = railSideHasTrack(rr, i, -1);
    for (var sgn = -1; sgn <= 1; sgn += 2) {
      if ((sgn > 0 ? hasL : hasR)) { continue; }
      var offO = sgn * (HW - 0.06), offI = sgn * (HW - 0.36);
      curbFace(gPar, p, offO, RAIL_DECK_Y, RAIL_DECK_Y + 0.72, colPar);
      ribbon(gPar, p, offO, offI, RAIL_DECK_Y + 0.72, 1 / 3, 1 / 3, colParTop);
      curbFace(gPar, p, offI, RAIL_DECK_Y, RAIL_DECK_Y + 0.72, colPar);
    }
    // ballast, sleepers, rails (shifted up onto the deck)
    ribbon(gbal, p, 1.9, -1.9, RAIL_DECK_Y + 0.04, 1, 1, C3('#6e675e'));
    var slp = rr.sleepers || [];
    for (j = 0; j < slp.length; j++) {
      var s = slp[j];
      var a = [s[0], RAIL_DECK_Y + 0.07, -s[1]], b = [s[2], RAIL_DECK_Y + 0.07, -s[3]], c = [s[4], RAIL_DECK_Y + 0.07, -s[5]], d = [s[6], RAIL_DECK_Y + 0.07, -s[7]];
      gsl.quad(a, b, c, d, null, C3('#4c4136'), [0, 1, 0]);
    }
    ribbon(grail, rr.railL || offsetLine(rr.p, 0.72), 0.06, -0.06, RAIL_DECK_Y + 0.16, 1, 1, C3('#9aa0a8'));
    ribbon(grail, rr.railR || offsetLine(rr.p, -0.72), 0.06, -0.06, RAIL_DECK_Y + 0.16, 1, 1, C3('#9aa0a8'));
    // piers every ~26 m (skipped where a road runs below; twin-track piers de-duplicated)
    var acc = 0, nextP = 13;
    for (j = 0; j < n - 1; j++) {
      var x1 = p[2 * j], y1 = p[2 * j + 1], x2 = p[2 * j + 2], y2 = p[2 * j + 3];
      var dl = Math.hypot(x2 - x1, y2 - y1); if (dl < 0.5) { continue; }
      var tx = (x2 - x1) / dl, ty = (y2 - y1) / dl;
      while (nextP <= acc + dl) {
        var d = nextP - acc, px = x1 + tx * d, py = y1 + ty * d;
        nextP += 26;
        var dup = false;
        for (var k = 0; k < pierPos.length; k++) { if (Math.hypot(pierPos[k][0] - px, pierPos[k][1] - py) < 13) { dup = true; break; } }
        if (dup) { continue; }
        var gap = 1e9;
        for (var sh = 0; sh <= 4; sh++) {
          var qx = px + tx * (sh === 0 ? 0 : (sh % 2 ? 1 : -1) * Math.ceil(sh / 2) * 7);
          var qy = py + ty * (sh === 0 ? 0 : (sh % 2 ? 1 : -1) * Math.ceil(sh / 2) * 7);
          if (ovOtherRoadGap(qx, qy, -1) > 1.5) { px = qx; py = qy; gap = 9; break; }
        }
        if (gap < 1) { continue; }
        var ang = Math.atan2(tx, ty);
        obbBox(gPier, px, py, 0, ang, 1.35, 0.95, 0, RAIL_DECK_Y - 0.60 - 0.50, colPier, colPierTop);
        obbBox(gPier, px, py, 0, ang, 1.75, 1.25, 0, 0.38, C3('#8a8781'));
        obbBox(gPier, px, py, RAIL_DECK_Y - 0.60 - 0.50, ang, 2.0, 5.4, 0, 0.50, colCap, colPierTop);
        pierPos.push([px, py]); nPier++;
      }
      acc += dl;
    }
    // catenary masts every ~44 m on the outer side + contact & messenger wires along the track
    var accW = 0, nextM = 9;
    for (j = 0; j < n - 1; j++) {
      var wx1 = p[2 * j], wy1 = p[2 * j + 1], wx2 = p[2 * j + 2], wy2 = p[2 * j + 3];
      var wl = Math.hypot(wx2 - wx1, wy2 - wy1); if (wl < 0.5) { continue; }
      var wtx = (wx2 - wx1) / wl, wty = (wy2 - wy1) / wl;
      while (nextM <= accW + wl) {
        var dd = nextM - accW, mx = wx1 + wtx * dd, my = wy1 + wty * dd;
        nextM += 44;
        var dupM = false;
        for (var kk = 0; kk < mastPos.length; kk++) { if (Math.hypot(mastPos[kk][0] - mx, mastPos[kk][1] - my) < 16) { dupM = true; break; } }
        if (dupM) { continue; }
        var sdM = hasL ? -1 : 1;      // stand on the outer side (the side without the twin track)
        var nxm = -wty * sdM, nym = wtx * sdM;
        var mxx = mx + nxm * (HW + 0.42), myy = my + nym * (HW + 0.42);
        var mang = Math.atan2(wtx, wty);
        obbBox(gCat, mxx, myy, RAIL_DECK_Y, mang, 0.10, 0.10, 0, 6.2, colMast);
        // cantilever arm across the track at the top
        obbBox(gCat, mx + nxm * (HW * 0.42), my + nym * (HW * 0.42), RAIL_DECK_Y + 5.55, mang, 0.055, HW * 1.12, 0, 0.085, colArm);
        obbBox(gCat, mxx, myy, RAIL_DECK_Y + 6.2, mang, 0.28, 0.06, 0, 0.1, colArm);
        mastPos.push([mxx, myy]); nMast++;
      }
      accW += wl;
    }
    // wires along the centre line: contact wire (+5.35) and messenger (+6.05) as 4-point lines per segment
    for (j = 0; j < n - 1; j++) {
      var a0x = p[2 * j], a0y = p[2 * j + 1], b0x = p[2 * j + 2], b0y = p[2 * j + 3];
      wirePos.push(a0x, RAIL_DECK_Y + 5.30, -a0y, b0x, RAIL_DECK_Y + 5.30, -b0y);
      wirePos.push(a0x, RAIL_DECK_Y + 6.02, -a0y, b0x, RAIL_DECK_Y + 6.02, -b0y);
    }
  }
  addToScene(gbal.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), false, true));
  addToScene(gsl.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), false, true));
  addToScene(grail.toMesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.8, side: THREE.DoubleSide }), false, true));
  addToScene(gDeck.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, true));
  addToScene(gUnder.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, true));
  addToScene(gPar.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, true));
  addToScene(gPier.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, true));
  addToScene(gCat.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, false));
  if (wirePos.length) {
    var wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wirePos, 3));
    var wl2 = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x33383e, transparent: true, opacity: 0.62 }));
    wl2.layers.enable(2);
    W3.scene.add(wl2);
    W3.meshes.catenary = wl2;
  }
  // platforms on the viaduct (floor at RAIL_PLAT_Y, sides down to the deck)
  for (i = 0; i < platfs.length; i++) {
    var pp = platfs[i], pn = pp.length >> 1;
    if (pn < 3) { continue; }
    polyFan(gplat, pp, RAIL_PLAT_Y, C3('#c6c2b9'));
    for (j = 0; j < pn; j++) {
      var k2 = (j + 1) % pn;
      var ax = pp[2 * j], ay = pp[2 * j + 1], bx = pp[2 * k2], by = pp[2 * k2 + 1];
      gplat.quad([ax, RAIL_DECK_Y, -ay], [bx, RAIL_DECK_Y, -by], [bx, RAIL_PLAT_Y, -by], [ax, RAIL_PLAT_Y, -ay], null, C3('#a5a198'));
    }
  }
  addToScene(gplat.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), false, true));
  W3.stats.viaduct = { deckY: RAIL_DECK_Y, railTop: RAIL_TOP_Y, platformY: RAIL_PLAT_Y, piers: nPier, masts: nMast, runs: railRuns.length };
}

function stationPlazaEdge(station) {
  var spt = station.pts, sn = spt.length >> 1;
  if (flatPolyArea(spt) < 0) { var srev = []; for (var sq = sn - 1; sq >= 0; sq--) { srev.push(spt[2 * sq], spt[2 * sq + 1]); } spt = srev; }
  var refX = M.start.x, refY = M.start.y;
  if (M.landmarks.plaza) { refX = (refX + M.landmarks.plaza[0]) / 2; refY = (refY + M.landmarks.plaza[1]) / 2; }
  var bestE = -1, bestScore = -1e9;
  for (var se = 0; se < sn; se++) {
    var se2 = (se + 1) % sn;
    var sx1 = spt[2 * se], sy1 = spt[2 * se + 1], sx2 = spt[2 * se2], sy2 = spt[2 * se2 + 1];
    var sex = sx2 - sx1, sey = sy2 - sy1, sel = Math.hypot(sex, sey);
    if (sel < 8) { continue; }
    var sox = sey / sel, soy = -sex / sel;
    var smx = (sx1 + sx2) / 2, smy = (sy1 + sy2) / 2;
    var tdx = refX - smx, tdy = refY - smy, tdl = Math.hypot(tdx, tdy) || 1;
    var score = sel * ((sox * tdx + soy * tdy) / tdl);
    if (score > bestScore) { bestScore = score; bestE = se; }
  }
  if (bestE < 0) { return null; }
  var be2 = (bestE + 1) % sn;
  var ax = spt[2 * bestE], ay = spt[2 * bestE + 1], bx = spt[2 * be2], by = spt[2 * be2 + 1];
  var el = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / el, uy = (by - ay) / el;
  var ox = uy, oy = -ux;       // outward normal (toward the plaza)
  return { mx: (ax + bx) / 2, my: (ay + by) / 2, ux: ux, uy: uy, ox: ox, oy: oy, len: el };
}
function buildStation() {
  if (!stationB || stationB.station !== 2) { return; }
  var inf = stationPlazaEdge(stationB);
  if (!inf) { return; }
  var VY = RAIL_DECK_Y, HALL_H = 6.4, HALL_TOP = VY + HALL_H, PLAT_Y = RAIL_PLAT_Y;
  stationB.h = HALL_TOP;   // buildSigns() puts the big rooftop board at stationB.h + 0.30 (top of the elevated hall)
  var gStruct = new Geo(), gGlass = new Geo(), gGlassLobby = new Geo(), gSign = new Geo(), gBack = new Geo();
  var colDeck = C3('#96948d'), colEdge = C3('#a7a49b'), colPier = C3('#a3a09a'), colPierTop = C3('#8f8c86'), colCap = C3('#98958e');
  var colCream = C3('#e7e1d3'), colCreamTop = C3('#f0ebdf'), colRoof = C3('#8e8e8b'), colSteel = C3('#69707a'), colDark = C3('#3c434d');
  var colGlassT = C3('#7b93ab');   // vertex-colour tint for glass surfaces (also multiplied by the material colour)
  var ex = inf.mx, ey = inf.my, ux = inf.ux, uy = inf.uy, nx = -inf.ox, ny = -inf.oy;   // n = inward
  var ang = Math.atan2(ux, uy);
  function P(U, Wn) { return [ex + ux * U + nx * Wn, ey + uy * U + ny * Wn]; }
  // ---- deck slab over the whole station footprint (top + underside + edge fascia) ----
  var pts = stationB.pts, n = pts.length >> 1;
  var fpts = pts.slice(); if (flatPolyArea(fpts) < 0) { var rv = []; for (var q = n - 1; q >= 0; q--) { rv.push(fpts[2 * q], fpts[2 * q + 1]); } fpts = rv; }
  polyFan(gStruct, fpts, VY, colDeck);
  polyFan(gStruct, fpts, VY - 0.60, C3('#83817b'));
  for (var k = 0; k < n; k++) {
    var k2 = (k + 1) % n;
    var ax = fpts[2 * k], ay = fpts[2 * k + 1], bx = fpts[2 * k2], by = fpts[2 * k2 + 1];
    gStruct.quad([ax, VY - 0.60, -ay], [bx, VY - 0.60, -by], [bx, VY, -by], [ax, VY, -ay], null, colEdge);
  }
  // ---- piers under the deck (skipped inside the lobby / where a road passes below) ----
  var nPier = 0;
  for (var uu = -96; uu <= 100; uu += 16) {
    for (var wn = 3; wn <= 37; wn += 11) {
      if (uu > 14 && uu < 86 && wn < 14) { continue; }             // inside the ground lobby
      var pp2 = P(uu, wn), px = pp2[0], py = pp2[1];
      if (ovOtherRoadGap(px, py, -1) < 1.0) { continue; }
      var colH = VY - 0.60 - 0.50 - 0.40;
      if (colH < 0.8) { continue; }
      obbBox(gStruct, px, py, 0, ang, 1.25, 0.85, 0, colH, colPier, colPierTop);
      obbBox(gStruct, px, py, colH, ang, 1.9, 2.3, 0, 0.50, colCap, colPierTop);
      nPier++;
    }
  }
  // ---- elevated station hall on the plaza-facing side, EAST half of the deck (the west half stays open: platforms,
  //      canopies, tracks and the passing train are visible from the plaza and from 온천대로) ----
  var HU = 50, hc = P(HU, 7.5), hl = 32, hd = 7.5;
  obbBox(gGlass, hc[0], hc[1], VY + 0.02, ang, hl, hd, 0, 3.5, colGlassT);
  obbBox(gStruct, hc[0], hc[1], VY + 3.52, ang, hl, hd, 0, HALL_H - 3.52 - 0.42, colCream, colCreamTop);
  // upper-storey ribbon window (glass strip slightly proud of the wall)
  obbBox(gGlass, hc[0], hc[1], VY + 4.25, ang, hl - 0.4, hd + 0.07, 0, 1.25, C3('#48678a'));
  // roof slab + parapet
  obbBox(gStruct, hc[0], hc[1], VY + HALL_H - 0.42, ang, hl + 1.1, hd + 1.25, 0, 0.42, colRoof, C3('#a3a3a0'));
  // vertical mullions / columns on both long faces of the glass band
  for (var mu = HU - hl + 2; mu <= HU + hl - 2; mu += 4.4) {
    var f1 = P(mu, -0.08), f2 = P(mu, 15.08);
    obbBox(gStruct, f1[0], f1[1], VY + 0.02, ang, 0.11, 0.11, 0, 3.52, colDark);
    obbBox(gStruct, f2[0], f2[1], VY + 0.02, ang, 0.11, 0.11, 0, 3.52, colDark);
  }
  var uvFull = { u0: 0, u1: 1, v0: 0, v1: 1 };
  // hall facade name board facing the plaza (below the rooftop board)
  var fs1 = P(HU, -0.22);
  addSignQuad(gSign, fs1[0], fs1[1], 0, inf.ox, inf.oy, 16, 3.7, uvFull, HALL_TOP - 4.25, gBack);
  // big rooftop name board on top of the elevated hall, facing the plaza (readable from 온천대로 / the forecourt)
  var rs = P(HU, -0.30);
  addSignQuad(gSign, rs[0], rs[1], 0, inf.ox, inf.oy, 18, 4.5, uvFull, HALL_TOP + 0.30, gBack);
  for (var rp = -1; rp <= 1; rp += 2) {
    var rpp = P(HU + rp * 6.0, -0.20);
    obbBox(gStruct, rpp[0], rpp[1], HALL_TOP, ang, 0.11, 0.11, 0, 0.55, colSteel);
  }
  // ---- ground-level glass concourse / entrance lobby below the viaduct (under the hall, east half) ----
  var lc = P(HU, 6.9), lhl = 34, lhd = 5.9, LH = 6.15;
  obbBox(gGlassLobby, lc[0], lc[1], 0.02, ang, lhl, lhd, 0, LH, colGlassT);
  // lobby roof slab (sits just under the deck soffit 6.55)
  obbBox(gStruct, lc[0], lc[1], LH, ang, lhl + 1.0, lhd + 0.9, 0, 0.38, colRoof, C3('#a3a3a0'));
  // dark vertical mullions along the plaza face of the lobby
  for (var lu = -lhl + 1.5; lu <= lhl - 1.5; lu += 5.0) {
    if (Math.abs(lu) < 5.6) { continue; }                       // leave the entrance portal clear
    var lm = P(HU + lu, 1.08);
    obbBox(gStruct, lm[0], lm[1], 0.02, ang, 0.10, 0.10, 0, LH, colDark);
  }
  // entrance portal: two portal columns + lintel + glass doors + canopy + posts
  for (var ps = -1; ps <= 1; ps += 2) {
    var pc = P(HU + ps * 5.65, 0.98);
    obbBox(gStruct, pc[0], pc[1], 0.02, ang, 0.22, 0.18, 0, 3.85, colDark);
  }
  var lt = P(HU, 0.98);
  obbBox(gStruct, lt[0], lt[1], 3.72, ang, 6.1, 0.20, 0, 0.42, colDark);
  var cn = P(HU, -1.15);
  obbBox(gStruct, cn[0], cn[1], 3.86, ang, 7.6, 2.3, 0, 0.30, colDark, C3('#545b65'));
  for (var cp = -1; cp <= 1; cp += 2) {
    var cpp = P(HU + cp * 6.9, -3.05);
    obbBox(gStruct, cpp[0], cpp[1], 0, ang, 0.12, 0.12, 0, 3.86, colSteel);
  }
  // lobby facade name board above the entrance, facing the plaza
  var fs2 = P(HU, 0.95);
  addSignQuad(gSign, fs2[0], fs2[1], 0, inf.ox, inf.oy, 9.0, 2.25, uvFull, 3.98, gBack);
  // ---- platform canopies (south island full length; north island only over the open west half) ----
  for (var pi = 0; pi < platfs.length; pi++) {
    var pf = platfs[pi], ob = obb2D(pf);
    if (!ob || ob.L < 8) { continue; }
    var wc = (ob.cx - ex) * nx + (ob.cy - ey) * ny;
    var uc = (ob.cx - ex) * ux + (ob.cy - ey) * uy;
    var pa = Math.atan2(ob.ux, ob.uy);
    var chl = ob.L * 0.46, cu0 = uc;
    if (wc < 17) { chl = Math.min(chl, 48); cu0 = uc - 62; }      // north island: west half only (east half is the hall)
    var ccx = ex + ux * cu0 + nx * wc, ccy = ey + uy * cu0 + ny * wc;
    var cwS = Math.min(ob.D + 0.55, 4.2);       // canopy covers only the platform deck, so the passing train stays visible above it
    obbBox(gStruct, ccx, ccy, PLAT_Y + 4.15, pa, chl, cwS, 0, 0.22, C3('#c3ccd6'), C3('#d5dde5'));
    var nCol = Math.max(2, Math.round(chl * 2 / 12));
    for (var ci = 0; ci <= nCol; ci++) {
      var cu = -chl + (2 * chl) * ci / nCol;
      for (var cs = -1; cs <= 1; cs += 2) {
        var vx = -ob.uy, vy = ob.ux;
        var cx2 = ccx + ux * cu + vx * cs * (cwS - 0.4), cy2 = ccy + uy * cu + vy * cs * (cwS - 0.4);
        obbBox(gStruct, cx2, cy2, PLAT_Y, pa, 0.09, 0.09, 0, 4.15, colSteel);
      }
    }
  }
  addToScene(gStruct.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, true));
  var matGlass = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xb9c6d4, roughness: 0.14, metalness: 0.45, envMapIntensity: 1.1, side: THREE.DoubleSide });
  addToScene(gGlass.toMesh(matGlass, false, true));
  addToScene(gGlassLobby.toMesh(matGlass, false, true));
  var texSt = texStationSign();
  var matSt2 = new THREE.MeshLambertMaterial({ map: texSt, side: THREE.FrontSide, emissive: 0xffffff, emissiveMap: texSt, emissiveIntensity: 0 });
  addToScene(gSign.toMesh(matSt2, true, false));
  addToScene(gBack.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.FrontSide }), true, false));
  W3.mats.stationFacade = matSt2; W3.mats.station = matSt2;
  W3.stats.stationSign = { w: 18, h: 4.5, y0: HALL_TOP + 0.30 };
  W3.stats.signBackQuads = (W3.stats.signBackQuads || 0) + 1;   // 3 station name boards with back panels (vs 1 counted by r2Info's want_back formula)
  W3.stats.stationElevY = { deck: VY, hallTop: HALL_TOP, lobbyTop: LH, platformY: PLAT_Y, piers: nPier };
  W3.stats.stationR9 = { hallHalfLen: hl, hallHalfDepth: hd, hallU: HU, lobbyHalfLen: lhl, edge: [ex, ey], outward: [inf.ox, inf.oy] };
}

/* =========================================================================================
   ROUND 9 — REAL ONYANG LANDMARKS: CGV / 아산충무병원 / 금곡초등학교 / 곡교천·은행나무길
   ========================================================================================= */
function buildLandmarksR9() {
  var g = new Geo(), gGlass = new Geo(), gSignCgv = new Geo(), gSignCh = new Geo(), gEmer = new Geo(), gSignGk = new Geo(), gBack = new Geo();
  function findB(nm) { for (var k = 0; k < buildings.length; k++) { if (buildings[k].n === nm) { return buildings[k]; } } return null; }
  var uvFull = { u0: 0, u1: 1, v0: 0, v1: 1 };
  var colDark = C3('#2a2b2f'), colDarkTop = C3('#3b3d43'), colFrame = C3('#1e2024'), colCream = C3('#efece4'), colBlue = C3('#3f6ea8');

  // ---------- CGV (아산 시네파크 building on 온천대로) ----------
  var cgvB = findB('아산 시네파크');
  if (cgvB) {
    var ob = obb2D(cgvB.pts);
    if (ob) {
      var a = Math.atan2(ob.ux, ob.uy), h = cgvB.h, vx = -ob.uy, vy = ob.ux;
      // dark charcoal crown box on top of the commercial block
      obbBox(g, ob.cx, ob.cy, h - 3.1, a, ob.L + 0.30, ob.D + 0.30, 0, 3.1, colDark, colDarkTop);
      // bright red CGV boards on both long faces (visible along the avenue from either direction)
      var bw = Math.min(17, ob.L * 1.45), bh = bw * 0.25;
      var y0 = h - 2.45;
      for (var sgn = -1; sgn <= 1; sgn += 2) {
        var bx = ob.cx + vx * sgn * (ob.D + 0.36), by = ob.cy + vy * sgn * (ob.D + 0.36);
        addSignQuad(gSignCgv, bx, by, 0, vx * sgn, vy * sgn, bw, bh, uvFull, y0, gBack);
      }
      // marquee awning over the entrance on the road-facing long side (toward the CGV node)
      var reach = M.landmarks.cgv, rdx = reach[3] - ob.cx, rdy = reach[4] - ob.cy;
      var fsg = (rdx * vx + rdy * vy) >= 0 ? 1 : -1;
      var ew = Math.min(18, ob.L * 1.4);
      var mcx = ob.cx + vx * fsg * (ob.D + 1.5), mcy = ob.cy + vy * fsg * (ob.D + 1.5);
      obbBox(g, mcx, mcy, 3.55, a, ew / 2, 1.55, 0, 0.28, colDark, C3('#4a4d55'));
      obbBox(g, mcx + vx * fsg * 1.45, mcy + vy * fsg * 1.45, 3.28, a, ew / 2, 0.06, 0, 0.30, C3('#c8202c'));   // red marquee edge strip
      for (var ms = -1; ms <= 1; ms += 2) {
        var px = ob.cx + ob.ux * ms * (ew / 2 - 0.5) + vx * fsg * (ob.D + 2.8), py = ob.cy + ob.uy * ms * (ew / 2 - 0.5) + vy * fsg * (ob.D + 2.8);
        obbBox(g, px, py, 0, a, 0.09, 0.09, 0, 3.55, colFrame);
      }
      // entrance portal: dark frame + double glass doors on the marquee wall + red carpet step
      var ecx = ob.cx + vx * fsg * (ob.D + 0.06), ecy = ob.cy + vy * fsg * (ob.D + 0.06);
      for (var es = -1; es <= 1; es += 2) { obbBox(g, ecx + ob.ux * es * 2.5, ecy + ob.uy * es * 2.5, 0.02, a, 0.18, 0.12, 0, 3.3, colFrame); }
      obbBox(g, ecx, ecy, 3.12, a, 2.9, 0.14, 0, 0.34, colFrame);
      obbBox(gGlass, ecx, ecy, 0.05, a, 2.3, 0.06, 0, 3.05, C3('#33475e'));
    }
  }
  // ---------- 아산충무병원 (본관 + 신관 on 문화로 / 모종남로) ----------
  var ch1 = findB('아산충무병원 본관'), ch2 = findB('아산충무병원 신관');
  var chLm = M.landmarks.chungmu;
  for (var ci = 0; ci < 2; ci++) {
    var cb = ci === 0 ? ch1 : ch2;
    if (!cb) { continue; }
    var obc = obb2D(cb.pts);
    if (!obc) { continue; }
    var ac = Math.atan2(obc.ux, obc.uy), hc = cb.h, vcx = -obc.uy, vcy = obc.ux;
    // clean cream/white volume accents: pale crown band + blue-glass curtain wall bands on both long facades
    obbBox(g, obc.cx, obc.cy, hc - 0.9, ac, obc.L + 0.22, obc.D + 0.22, 0, 0.9, colCream, C3('#f7f5ef'));
    for (var fy = 6.0; fy + 2.1 <= hc - 1.5; fy += 6.0) {
      obbBox(gGlass, obc.cx, obc.cy, fy, ac, obc.L - 0.5, obc.D + 0.06, 0, 1.9, C3('#4c7aa8'));
    }
    // vertical blue-glass stair core on one corner
    var cx0 = obc.cx + obc.ux * (obc.L - 2.2) + vcx * 0.0, cy0 = obc.cy + obc.uy * (obc.L - 2.2);
    obbBox(gGlass, cx0, cy0, 0, ac, 2.0, obc.D * 0.55, 0, hc + 1.5, C3('#3e6b98'));
    // rooftop name board facing the access road (모종남로12번길 reach point)
    var tgtx = chLm ? chLm[3] : cb.x, tgty = chLm ? chLm[4] : cb.y;
    var dxs = tgtx - obc.cx, dys = tgty - obc.cy;
    var sideSign = (dxs * vcx + dys * vcy) >= 0 ? 1 : -1;
    var sbx = obc.cx + vcx * sideSign * (obc.D + 0.45), sby = obc.cy + vcy * sideSign * (obc.D + 0.45);
    var sw = Math.min(20, obc.L * 1.5), sh = sw * 0.219;
    addSignQuad(gSignCh, sbx, sby, 0, vcx * sideSign, vcy * sideSign, sw, sh, uvFull, hc + 0.45, gBack);
    // steel support posts under the board
    for (var ps = -1; ps <= 1; ps += 2) {
      var ppx = sbx + obc.ux * ps * sw * 0.32, ppy = sby + obc.uy * ps * sw * 0.32;
      obbBox(g, ppx, ppy, hc - 0.4, ac, 0.11, 0.11, 0, 2.3, C3('#5c646e'));
    }
    // plus an end-face board (read from 문화로)
    var ex2 = obc.cx + obc.ux * sideSign * (obc.L + 0.30), ey2 = obc.cy + obc.uy * sideSign * (obc.L + 0.30);
    addSignQuad(gSignCh, ex2, ey2, 0, obc.ux * sideSign, obc.uy * sideSign, Math.min(14, obc.D * 1.5), Math.min(14, obc.D * 1.5) * 0.219, uvFull, hc - 3.1, gBack);
  }
  if (ch1) {
    // emergency bay canopy with red 응급의료센터 fascia on the side facing the access road
    var obe = obb2D(ch1.pts);
    if (obe) {
      var ae = Math.atan2(obe.ux, obe.uy), vex = -obe.uy, vey = obe.ux;
      var tgt2x = chLm ? chLm[3] : ch1.x, tgt2y = chLm ? chLm[4] : ch1.y;
      var fse = ((tgt2x - obe.cx) * vex + (tgt2y - obe.cy) * vey) >= 0 ? 1 : -1;
      var emx = obe.cx + vex * fse * (obe.D + 2.6), emy = obe.cy + vey * fse * (obe.D + 2.6);
      obbBox(g, emx, emy, 4.2, ae, 8.5, 3.0, 0, 0.32, C3('#c62828'), C3('#e14a44'));
      for (var ep = -1; ep <= 1; ep += 2) {
        var epx = obe.cx + obe.ux * ep * 7.6 + vex * fse * (obe.D + 5.2), epy = obe.cy + obe.uy * ep * 7.6 + vey * fse * (obe.D + 5.2);
        obbBox(g, epx, epy, 0, ae, 0.16, 0.16, 0, 4.2, C3('#c62828'));
      }
      addSignQuad(gEmer, emx, emy, 0, vex * fse, vey * fse, 16.0, 3.0, uvFull, 4.35, gBack);
    }
  }
  // ---------- 금곡초등학교 (school buildings + gate + school zone road paint) ----------
  var gkLm = M.landmarks.geumgok;
  if (gkLm) {
    // 1) an oval running track + sandy field on the real pitch area east of the school building
    var pitch = null;
    for (var ai = 0; ai < areas.length; ai++) { var ar = areas[ai]; if (ar.t === 'pitch' && Math.hypot(ar.x - gkLm[0], ar.y - gkLm[1]) < 160) { pitch = ar; break; } }
    if (pitch) {
      var pa2 = pitch.pts, pn2 = pa2.length >> 1;
      // sandy infield (inset of the pitch polygon around its centroid)
      var cxp = 0, cyp = 0; for (var qi = 0; qi < pn2; qi++) { cxp += pa2[2 * qi]; cyp += pa2[2 * qi + 1]; } cxp /= pn2; cyp /= pn2;
      var sand = [], trackO = [], trackI = [];
      for (var qi2 = 0; qi2 < pn2; qi2++) {
        var px2 = pa2[2 * qi2], py2 = pa2[2 * qi2 + 1];
        var dxp = px2 - cxp, dyp = py2 - cyp;
        sand.push(cxp + dxp * 0.70, cyp + dyp * 0.70);
        trackO.push(cxp + dxp * 0.96, cyp + dyp * 0.96);
        trackI.push(cxp + dxp * 0.72, cyp + dyp * 0.72);
      }
      polyFan(g, sand, 0.062, C3('#c7b78f'));                                             // sandy schoolyard
      var qn = trackO.length >> 1;
      for (var qi3 = 0; qi3 < qn; qi3++) {
        var qj = (qi3 + 1) % qn;
        g.quad([trackO[2 * qi3], 0.07, -trackO[2 * qi3 + 1]], [trackO[2 * qj], 0.07, -trackO[2 * qj + 1]], [trackI[2 * qj], 0.07, -trackI[2 * qj + 1]], [trackI[2 * qi3], 0.07, -trackI[2 * qi3 + 1]], null, C3('#a6543f'));
      }
    }
    // 2) school name boards on both school buildings (rooftop, facing the road reach point)
    for (var bi = 0; bi < buildings.length; bi++) {
      var sb = buildings[bi];
      if (sb.k !== 'school' || Math.hypot(sb.x - gkLm[0], sb.y - gkLm[1]) > 120) { continue; }
      var obs = obb2D(sb.pts); if (!obs) { continue; }
      var as = Math.atan2(obs.ux, obs.uy), vsx = -obs.uy, vsy = obs.ux;
      var tgx = gkLm[3] - obs.cx, tgy = gkLm[4] - obs.cy;
      var fs2 = (tgx * vsx + tgy * vsy) >= 0 ? 1 : -1;
      var sbs = Math.min(15, obs.L * 1.5), shs = sbs * 0.25;
      var bx2 = obs.cx + vsx * fs2 * (obs.D + 0.4), by2 = obs.cy + vsy * fs2 * (obs.D + 0.4);
      addSignQuad(gSignGk, bx2, by2, 0, vsx * fs2, vsy * fs2, sbs, shs, uvFull, sb.h + 0.35, gBack);
      for (var ps2 = -1; ps2 <= 1; ps2 += 2) {
        obbBox(g, bx2 + obs.ux * ps2 * sbs * 0.33, by2 + obs.uy * ps2 * sbs * 0.33, sb.h - 0.3, as, 0.10, 0.10, 0, 1.9, C3('#5c646e'));
      }
    }
    // 3) school gate: two pillars + arch beam with the school name, beside the road reach point (gate faces the road)
    var rxp = gkLm[3], ryp = gkLm[4];
    var nbG = nearestSeg(rxp, ryp, 1);
    if (nbG) {
      var gtx = nbG.tx, gty = nbG.ty, gnx = -gty, gny = gtx;            // normal to road
      var dirGate = ((gkLm[0] - rxp) * gnx + (gkLm[1] - ryp) * gny) >= 0 ? 1 : -1;
      var gox = rxp + gnx * dirGate * (nbG.s.w / 2 + 2.0), goy = ryp + gny * dirGate * (nbG.s.w / 2 + 2.0);   // just past the kerb
      var ga = Math.atan2(gtx, gty);
      for (var gp = -1; gp <= 1; gp += 2) {
        obbBox(g, gox + gtx * gp * 3.4, goy + gty * gp * 3.4, 0, ga, 0.34, 0.34, 0, 4.1, C3('#d9d5cb'), C3('#ebe8e0'));
      }
      obbBox(g, gox, goy, 4.1, ga, 3.9, 0.28, 0, 0.45, C3('#1f6a4a'), C3('#2b7d5a'));
      addSignQuad(gSignGk, gox, goy, 0, gnx * -dirGate, gny * -dirGate, 6.2, 1.55, uvFull, 4.6, gBack);
    }
    // 4) 어린이보호구역 paint on the road next to the school (decal quads along the nearest road)
    W3.r9SchoolPaint = [];
    for (var si = 0; si < roads.length; si++) {
      var rr2 = roads[si];
      if (rr2.w < 5.5 || rr2.track || rr2.tn || rr2.rk || rr2.pk || rr2.al) { continue; }
      var pp3 = rr2.pts, n3 = pp3.length >> 1;
      for (var sj = 0; sj < n3 - 1; sj++) {
        var ax3 = pp3[2 * sj], ay3 = pp3[2 * sj + 1], bx3 = pp3[2 * sj + 2], by3 = pp3[2 * sj + 3];
        var mx3 = (ax3 + bx3) / 2, my3 = (ay3 + by3) / 2;
        var d3 = Math.hypot(mx3 - gkLm[0], my3 - gkLm[1]);
        if (d3 < 70 || d3 > 190) { continue; }
        var dl3 = Math.hypot(bx3 - ax3, by3 - ay3); if (dl3 < 6) { continue; }
        var tx3 = (bx3 - ax3) / dl3, ty3 = (by3 - ay3) / dl3;
        W3.r9SchoolPaint.push({ x: mx3 - ty3 * (rr2.w * 0.22), y: my3 + tx3 * (rr2.w * 0.22), tx: tx3, ty: ty3, w: Math.min(rr2.w - 0.6, 7.5) });
      }
    }
  }
  function signMat(tex) { return new THREE.MeshLambertMaterial({ map: tex, side: THREE.FrontSide, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0 }); }
  addToScene(g.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, true));
  if (gGlass.nv) addToScene(gGlass.toMesh(new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xbfd6ee, roughness: 0.12, metalness: 0.55, envMapIntensity: 1.3, side: THREE.DoubleSide }), false, true));
  var mCgv = signMat(texCgvSign()); W3.mats.cgvSign = mCgv;
  if (gSignCgv.nv) addToScene(gSignCgv.toMesh(mCgv, true, false));
  var mCh = signMat(texChungmuSign()); W3.mats.chungmuSign = mCh;
  if (gSignCh.nv) addToScene(gSignCh.toMesh(mCh, true, false));
  var mEm = signMat(texChungmuEmergency()); W3.mats.emerSign = mEm;
  if (gEmer.nv) addToScene(gEmer.toMesh(mEm, true, false));
  var mGk = signMat(texGeumgokSign()); W3.mats.geumgokSign = mGk;
  if (gSignGk.nv) addToScene(gSignGk.toMesh(mGk, true, false));
  if (gBack.nv) addToScene(gBack.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.FrontSide }), true, false));
  // school-zone red paint decals on the asphalt near 금곡초등학교
  if (W3.r9SchoolPaint && W3.r9SchoolPaint.length) {
    var gsp = new Geo();
    for (var qi4 = 0; qi4 < W3.r9SchoolPaint.length; qi4++) {
      var sp2 = W3.r9SchoolPaint[qi4];
      var nx4 = -sp2.ty, ny4 = sp2.tx;
      var hw4 = sp2.w / 2, hl4 = 3.0;
      var c4 = 0.985;
      var pA = [sp2.x - sp2.tx * hl4 - nx4 * hw4, c4, -(sp2.y - sp2.ty * hl4 - ny4 * hw4)];
      var pB = [sp2.x + sp2.tx * hl4 - nx4 * hw4, c4, -(sp2.y + sp2.ty * hl4 - ny4 * hw4)];
      var pC = [sp2.x + sp2.tx * hl4 + nx4 * hw4, c4, -(sp2.y + sp2.ty * hl4 + ny4 * hw4)];
      var pD = [sp2.x - sp2.tx * hl4 + nx4 * hw4, c4, -(sp2.y - sp2.ty * hl4 + ny4 * hw4)];
      gsp.quad(pA, pB, pC, pD, [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1], [0, 1, 0]);
    }
    var mSZ = new THREE.MeshBasicMaterial({ map: texSchoolZone(), transparent: true, opacity: 0.86, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    var szm = gsp.toMesh(mSZ, false, true);
    szm.renderOrder = 1;
    addToScene(szm);
    W3.stats.schoolZoneDecals = W3.r9SchoolPaint.length;
  }
  W3.stats.r9Landmarks = { cgv: !!cgvB, chungmu: !!(ch1 || ch2), geumgok: !!gkLm, gokgyo: !!M.landmarks.gokgyo };
  W3.conform = false;        // round 10: terrain conform ends here (cars, actors, distant hills use their own heights)
}

function buildDistantHills() {
  W3.conform = false;
  // Camera-centred backdrop ridges (a sky-dome of mountains): a near forested ridge with a serrated tree line plus
  // three hazier mountain layers. Following the camera keeps them at a constant far distance from anywhere in the city
  // (the fixed ring centred on the map origin used to cut through the city and read as a flat wall behind buildings).
  var layers = [
    { R: 600,  base: 14, amp: 26,  col: '#2e463c', haze: 0.17, seed: 0.7, trees: 1.0 },
    { R: 850,  base: 22, amp: 46,  col: '#2b3c37', haze: 0.10, seed: 1.3, trees: 0.45 },
    { R: 1150, base: 28, amp: 72,  col: '#33484a', haze: 0.30, seed: 2.7, trees: 0.15 },
    { R: 1500, base: 38, amp: 104, col: '#3d5357', haze: 0.55, seed: 4.1, trees: 0.0 }
  ];
  W3.hillLayers = [];
  W3.hillGroup = new THREE.Group();
  W3.scene.add(W3.hillGroup);
  var N = 1100;
  for (var L = 0; L < layers.length; L++) {
    var ly = layers[L], pos = [], idx = [], col = [];
    for (var i = 0; i <= N; i++) {
      var a = i / N * Math.PI * 2;
      // rolling ridge profile: a few low harmonics with soft crests (no aliased sawtooth)
      var w1 = 0.5 + 0.5 * Math.sin(a * 2 + ly.seed), w2 = 0.5 + 0.5 * Math.sin(a * 3 + ly.seed * 1.7 + 1.1);
      var w3 = 0.5 + 0.5 * Math.sin(a * 5 + ly.seed * 2.9 + 0.4), w4 = Math.abs(Math.sin(a * 7 + ly.seed * 0.8));
      var h = ly.base + ly.amp * (0.34 * w1 + 0.28 * w2 + 0.17 * w3 + 0.13 * w4 + 0.08 * Math.abs(Math.sin(a * 11 + ly.seed * 2.1)));
      // broad stretch variation + tree-line serration (rounded bumps every ~2 columns instead of sub-Nyquist harmonics)
      var groupCol = Math.floor(i / 4);
      h *= 0.88 + 0.24 * rnd1(L * 17.7 + groupCol * 3.13);
      if (ly.trees > 0) {
        var clump = Math.floor(i / 2);
        var tr = ly.trees * (0.8 + 0.5 * rnd1(L * 5.3 + clump * 1.7));
        h += tr * (2.2 + 2.6 * rnd1(clump * 7.3 + L * 3.1) + 1.8 * Math.abs(Math.sin(a * 97 + clump * 0.7)));
      }
      if (h < 4) { h = 4; }
      var ca = Math.cos(a), sa = Math.sin(a);
      var rr = ly.R, rC = rr - (ly.trees > 0.5 ? 22 : 10);
      pos.push(ca * rr, -6, sa * rr);                    // row 0: foot (sunk in haze)
      pos.push(ca * (rr - 8), h * 0.55, sa * (rr - 8));   // row 1: mid slope
      pos.push(ca * rC, h, sa * rC);                      // row 2: crest
      col.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5);
    }
    for (var q = 0; q < N; q++) {
      var b = q * 3;
      idx.push(b, b + 3, b + 1, b + 1, b + 3, b + 4, b + 1, b + 4, b + 2, b + 2, b + 4, b + 5);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    var mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
    var m = new THREE.Mesh(g, mat);
    m.renderOrder = -2 + L;
    m.frustumCulled = false;
    W3.hillGroup.add(m);
    W3.hillLayers.push({ mesh: m, col: ly.col, haze: ly.haze, trees: ly.trees });
  }
  W3.meshes.hills = W3.hillLayers[0].mesh;
}
/* colour the hill layers for one time phase: crest = layer colour blended with the horizon haze, sun-facing crests warm;
   foot blends almost fully into the horizon so the ridge sinks into the sky instead of reading as a flat band */
function recolorHills(fogHex, phase) {
  if (!W3.hillLayers) { return; }
  var ph = phase === undefined ? ((typeof S !== 'undefined' && S.night) ? 2 : ((typeof S !== 'undefined' && S.dusk) ? 1 : 0)) : phase;
  var hzHex = ph === 2 ? '#1a2740' : (ph === 1 ? '#e3a077' : '#c2d4df');
  var litHex = ph === 2 ? '#6f82ab' : (ph === 1 ? '#ffb276' : '#cfd8c2');
  var hz = C3(hzHex), lit = C3(litHex), litK = ph === 2 ? 0.10 : (ph === 1 ? 0.50 : 0.26);
  var dirx = ph === 2 ? Math.sin(300 * DEG) : SUNX, diry = ph === 2 ? Math.cos(300 * DEG) : SUNY;
  for (var L = 0; L < W3.hillLayers.length; L++) {
    var hl = W3.hillLayers[L];
    var base = C3(hl.col);
    var hzK = Math.min(0.92, hl.haze + (ph === 2 ? 0.30 : (ph === 1 ? 0.06 : 0)));
    var pos = hl.mesh.geometry.attributes.position, c3 = hl.mesh.geometry.attributes.color;
    var nCol = pos.count / 3;
    for (var c = 0; c < nCol; c++) {
      var px = pos.getX(c * 3), pz = pos.getZ(c * 3);
      var a = Math.atan2(pz, px);
      var dot = Math.cos(a) * dirx - Math.sin(a) * diry;
      var lf = Math.max(0, dot); lf = lf * lf;
      var noise = 0.93 + 0.14 * rnd1(L * 13.1 + Math.floor(c / 2) * 3.7);
      var cr = lerp(base[0], hz[0], hzK) * noise, cgr = lerp(base[1], hz[1], hzK) * noise, cb = lerp(base[2], hz[2], hzK) * noise;
      cr = lerp(cr, lit[0], litK * lf); cgr = lerp(cgr, lit[1], litK * lf); cb = lerp(cb, lit[2], litK * lf);
      // rows: 0 foot (haze), 1 mid slope, 2 crest
      c3.setXYZ(c * 3, lerp(cr, hz[0], 0.80), lerp(cgr, hz[1], 0.80), lerp(cb, hz[2], 0.80));
      c3.setXYZ(c * 3 + 1, lerp(cr, hz[0], 0.40), lerp(cgr, hz[1], 0.40), lerp(cb, hz[2], 0.40));
      c3.setXYZ(c * 3 + 2, cr, cgr, cb);
    }
    c3.needsUpdate = true;
  }
}

/* [04_actors] sky + environment + lights, the player's white SUV, traffic, parked cars, pedestrians, train, volumetric light (sun shafts, headlight cones, lamp glow) */

var R3 = {};       // three.js runtime objects
var A3 = {};

function sunDir3() { return new THREE.Vector3(SUNX, SUNZ, -SUNY).normalize(); }
function moonDir3() {
  var az = 300 * DEG, el = 38 * DEG;
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
}

/* ---------- lights, sky, shadows, fog ---------- */
function buildSkyAndLights(renderer, scene) {
  R3.pmrem = new THREE.PMREMGenerator(renderer);
  // only the day sky is generated at startup; dusk/night equirect skies + environment maps are built lazily on first use
  var day = getSkyTexture(0, renderer, R3.pmrem);
  R3.skyDay = day; R3.skyDusk = null; R3.skyNight = null;
  scene.background = day.bg;
  scene.environment = day.env || null;
  scene.backgroundIntensity = 1.0;

  var sun = new THREE.DirectionalLight(0xfff0d8, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -165; sun.shadow.camera.right = 165;
  sun.shadow.camera.top = 165; sun.shadow.camera.bottom = -165;
  sun.shadow.camera.near = 20; sun.shadow.camera.far = 640;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.55;
  scene.add(sun); scene.add(sun.target);
  A3.sun = sun;

  var hemi = new THREE.HemisphereLight(0xbdd6ff, 0x8a8474, 1.55);
  scene.add(hemi); A3.hemi = hemi;
  var amb = new THREE.AmbientLight(0xffffff, 0.12);
  scene.add(amb); A3.amb = amb;

  scene.fog = new THREE.Fog(0xc9d6de, 170, 620);

  // sun glare sprite + short sun-burst rays billboard (no sky-crossing beam planes: they read as overcast bands)
  var glow = texGlow();
  var smat = new THREE.SpriteMaterial({ map: glow, color: 0xfff3d8, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.60, fog: false });
  smat.toneMapped = false;
  var sprite = new THREE.Sprite(smat);
  sprite.scale.set(220, 220, 1);
  scene.add(sprite); A3.sunSprite = sprite;

  var raysMat = new THREE.SpriteMaterial({ map: texSunRays(), color: 0xfff7e6, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.0, fog: false });
  raysMat.toneMapped = false;
  var rays = new THREE.Sprite(raysMat);
  rays.scale.set(540, 540, 1);
  rays.visible = false;
  scene.add(rays);
  A3.raysMat = raysMat; A3.sunRays = rays;

  // wide soft atmospheric halo around the sun (bloom-like glow blurred by the post pass)
  var haloMat = new THREE.SpriteMaterial({ map: glow, color: 0xfff0d4, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.16, fog: false });
  haloMat.toneMapped = false;
  var halo = new THREE.Sprite(haloMat);
  halo.scale.set(620, 620, 1);
  scene.add(halo);
  A3.sunHalo = halo; A3.haloMat = haloMat;

  // distant hills tint (day/night colour swap in applySky)
  // round 15: GLSL FBM cloud sky dome (procedural layered clouds, slow realtime drift, sun-side golden scatter, stars)
  buildSkyDome(scene);
}

/* ---------- round 15: procedural FBM cloud sky dome ---------- */
function buildSkyDome(scene) {
  var geo = new THREE.SphereGeometry(1500, 48, 24);
  var mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uPhase: { value: 0 }, uRain: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.3, 0.3, 0.9).normalize() }, uMoonDir: { value: new THREE.Vector3(-0.5, 0.6, -0.3).normalize() },
      uZenith: { value: new THREE.Color(0x17509e) }, uHorizon: { value: new THREE.Color(0xc9d8e2) },
      uHaze: { value: new THREE.Color(0xeef4f7) }, uGround: { value: new THREE.Color(0x7b7d6e) },
      uSunCol: { value: new THREE.Color(0xfff0d0) }, uCloudLit: { value: new THREE.Color(0xffffff) },
      uCloudShade: { value: new THREE.Color(0x8fa3bc) }, uCloudRim: { value: new THREE.Color(0xfff2d8) },
      uCoverage: { value: 0.52 }, uSunDisc: { value: 1.0 }, uMoonAmt: { value: 0.0 }
    },
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: [
      'varying vec3 vDir;',
      'void main() {',
      '  vDir = position;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}'
    ].join('\n'),
    fragmentShader: [
      'uniform float uTime; uniform float uPhase; uniform float uRain;',
      'uniform vec3 uSunDir; uniform vec3 uMoonDir;',
      'uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uHaze; uniform vec3 uGround;',
      'uniform vec3 uSunCol; uniform vec3 uCloudLit; uniform vec3 uCloudShade; uniform vec3 uCloudRim;',
      'uniform float uCoverage; uniform float uSunDisc; uniform float uMoonAmt;',
      'varying vec3 vDir;',
      'float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
      'float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
      '  float a = h21(i), b = h21(i + vec2(1.0, 0.0)), c = h21(i + vec2(0.0, 1.0)), d = h21(i + vec2(1.0, 1.0));',
      '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }',
      'float fbm3(vec2 p){ float s = 0.0, a = 0.5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6);',
      '  for (int i = 0; i < 4; i++) { s += a * vn(p); p = m * p + vec2(3.1, 1.7); a *= 0.52; } return s * 1.04; }',
      'void main() {',
      '  vec3 d = normalize(vDir);',
      '  float h = d.y;',
      '  vec3 col = uGround;',
      '  if (h > -0.02) {',
      '    float skyT = pow(clamp(h, 0.0, 1.0), 0.50);',
      '    vec3 sky = mix(uHorizon, uZenith, skyT);',
      '    sky = mix(uHaze, sky, smoothstep(0.0, 0.07, h));',
      '    float sd = max(dot(d, uSunDir), 0.0);',
      '    float disc = pow(sd, 1400.0) * 3.0 + pow(sd, 80.0) * 0.42 + pow(sd, 5.0) * 0.20;',
      '    sky += uSunCol * disc * uSunDisc;',
      '    float md = max(dot(d, uMoonDir), 0.0);',
      '    sky += vec3(0.80, 0.86, 1.0) * (smoothstep(0.9993, 0.99965, md) * 1.3 + pow(md, 220.0) * 0.30 + pow(md, 14.0) * 0.07) * uMoonAmt;',
      '    // cloud layer: perspective projection onto a curved ceiling, two drifting fbm layers',
      '    float ch = max(h, 0.0) * 0.85 + 0.55;',
      '    vec2 cuv = d.xz / ch * 4.2;',
      '    vec2 wind = vec2(uTime * 0.018, uTime * 0.0075) * (1.0 + uRain * 1.7);',
      '    vec2 bp = cuv + wind;',
      '    float base = fbm3(bp) + 0.22 * (vn(bp * 3.1 - wind * 2.0 + 7.3) - 0.5);',
      '    float dens = smoothstep(1.0 - uCoverage - 0.03, 1.0 - uCoverage + 0.11, base);',
      '    dens *= smoothstep(0.0, 0.055, h);',
      '    // lighting: noise slope toward the sun gives lit cloud edges / shaded bodies',
      '    float toward = vn(bp + uSunDir.xz * 0.30) + 0.22 * vn(bp * 3.1 + 1.3);',
      '    float lit = clamp((toward - base) * 2.6 + 0.52, 0.0, 1.0);',
      '    vec3 ccol = mix(uCloudShade, uCloudLit, lit);',
      '    ccol = mix(ccol, uCloudShade * 0.80, smoothstep(0.30, 0.75, base) * (1.0 - lit) * 0.60);',
      '    ccol = mix(ccol, uCloudRim, pow(sd, 3.5) * 0.62 * uSunDisc * (0.35 + 0.65 * dens));',
      '    // stars (night only, clear gaps in the cloud deck)',
      '    if (uMoonAmt > 0.5) {',
      '      vec2 sp = vec2(atan(d.z, d.x), asin(clamp(h, -1.0, 1.0))) * 95.0;',
      '      vec2 ci = floor(sp); vec2 cf = fract(sp) - 0.5;',
      '      float rnd = h21(ci);',
      '      float star = smoothstep(0.42, 0.0, length(cf + (vec2(h21(ci + 1.3), h21(ci + 2.7)) - 0.5) * 0.7));',
      '      star *= step(0.992, rnd) * (0.55 + 0.45 * sin(uTime * 1.3 + rnd * 210.0));',
      '      sky += vec3(0.85, 0.90, 1.0) * star * (1.0 - dens) * smoothstep(0.03, 0.30, h) * uMoonAmt;',
      '    }',
      '    col = mix(sky, ccol, dens * 0.93);',
      '  }',
      '  gl_FragColor = vec4(col, 1.0);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}'
    ].join('\n')
  });
  var mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.name = 'skyDome';
  scene.add(mesh);
  A3.skyDome = mesh;
}
function updateSkyDomeUniforms(phase, rain) {
  if (!A3.skyDome) { return; }
  var u = A3.skyDome.material.uniforms;
  u.uPhase.value = phase; u.uRain.value = rain ? 1 : 0;
  u.uMoonDir.value.copy(moonDir3());
  var sdir = phase === 2 ? moonDir3() : (phase === 1 ? duskDir3() : sunDir3());
  u.uSunDir.value.copy(sdir);
  function setC(name, hex) { u[name].value.setHex(hex); }
  if (phase === 2) {
    setC('uZenith', 0x03060f); setC('uHorizon', 0x1d2b45); setC('uHaze', 0x2a3856); setC('uGround', 0x0b0d12);
    setC('uSunCol', 0xcdd8f0); setC('uCloudLit', 0x33425f); setC('uCloudShade', 0x0a111e); setC('uCloudRim', 0x5d7099);
    u.uCoverage.value = 0.46; u.uSunDisc.value = 0.0; u.uMoonAmt.value = 1.0;
  } else if (phase === 1) {
    setC('uZenith', 0x1b2c54); setC('uHorizon', 0xeba068); setC('uHaze', 0xffb071); setC('uGround', 0x4a3c36);
    setC('uSunCol', 0xffd9a0); setC('uCloudLit', 0xffb878); setC('uCloudShade', 0x6a4a6a); setC('uCloudRim', 0xff8a4e);
    u.uCoverage.value = 0.55; u.uSunDisc.value = 1.0; u.uMoonAmt.value = 0.0;
  } else {
    setC('uZenith', 0x062b70); setC('uHorizon', 0x9fc0dc); setC('uHaze', 0xcfe0ec); setC('uGround', 0x7b7d6e);
    setC('uSunCol', 0xfff0d0); setC('uCloudLit', 0xffffff); setC('uCloudShade', 0x7f95b2); setC('uCloudRim', 0xfff0cc);
    u.uCoverage.value = 0.52; u.uSunDisc.value = 1.0; u.uMoonAmt.value = 0.0;
  }
  if (rain) {
    var dark = phase === 2 ? 0.42 : (phase === 1 ? 0.75 : 1.0);
    function mixC(name, hex) { var c = new THREE.Color(hex).multiplyScalar(dark); u[name].value.lerp(c, 0.78); }
    mixC('uZenith', 0x5f6c79); mixC('uHorizon', 0x8f9aa4); mixC('uHaze', 0xa7b0b8); mixC('uGround', 0x4e555a);
    mixC('uSunCol', 0xb8c2cc); mixC('uCloudLit', 0x7d858d); mixC('uCloudShade', 0x3d444c); mixC('uCloudRim', 0x9aa2a9);
    u.uCoverage.value = 0.86; u.uSunDisc.value = 0.10; u.uMoonAmt.value = phase === 2 ? 0.35 : 0.0;
  }
}

/* round 15: soft volumetric headlight beam cone — additive shader that fades with view angle, length and a smooth
   radial falloff (no hard triangle cut-off like the old cone uv texture) */
function makeHeadConeMaterial() {
  var m = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0xfff0d0) }, uOpacity: { value: 0.26 }, uLen: { value: 14.0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    vertexShader: [
      'varying vec3 vLocal; varying vec3 vNrm; varying vec3 vViewDir;',
      'void main() {',
      '  vLocal = position;',
      '  vNrm = normalize(normalMatrix * normal);',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  vViewDir = normalize(-mv.xyz);',
      '  gl_Position = projectionMatrix * mv;',
      '}'
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uColor; uniform float uOpacity; uniform float uLen;',
      'varying vec3 vLocal; varying vec3 vNrm; varying vec3 vViewDir;',
      'void main() {',
      '  float t = clamp(-vLocal.z / uLen, 0.0, 1.0);',
      '  float face = abs(dot(normalize(vNrm), normalize(vViewDir)));',
      '  float soft = pow(face, 1.7);',
      '  float lengthFade = smoothstep(0.0, 0.10, t) * pow(1.0 - t, 1.35);',
      '  float hotCore = smoothstep(0.65, 1.0, face) * (1.0 - smoothstep(0.0, 0.42, t)) * 0.45;',
      '  float a = (soft * 0.80 + hotCore) * lengthFade * uOpacity;',
      '  gl_FragColor = vec4(uColor, clamp(a, 0.0, 0.85));',
      '}'
    ].join('\n')
  });
  m.toneMapped = false;
  return m;
}

/* ---------- the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ---------- */
function extrudeProfile(pts, width, bevel) {
  var sh = new THREE.Shape();
  sh.moveTo(pts[0][0], pts[0][1]);
  for (var i = 1; i < pts.length; i++) { sh.lineTo(pts[i][0], pts[i][1]); }
  sh.closePath();
  var depth = width - bevel * 2;
  var g = new THREE.ExtrudeGeometry(sh, { depth: depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, steps: 1, curveSegments: 6 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2);    // shape +x (s: negative = front) -> +Z, so s maps directly to z (front = -Z)
  g.computeVertexNormals();
  return g;
}
function taperX(g, y0, y1, k) {
  // lean the upper part of a body section inward (tumblehome): x *= 1 - k * t
  var p = g.attributes.position;
  for (var i = 0; i < p.count; i++) {
    var y = p.getY(i), t = clamp((y - y0) / (y1 - y0), 0, 1);
    p.setX(i, p.getX(i) * (1 - k * t));
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
}
/* merge several basic geometries (each with its own transform) into one non-indexed BufferGeometry: keeps the
   player car's detail parts in a handful of draw calls instead of dozens of separate meshes */
function mergeParts(parts) {
  var pos = [], nrm = [];
  var m3 = new THREE.Matrix3(), v = new THREE.Vector3(), nm = new THREE.Matrix4();
  for (var i = 0; i < parts.length; i++) {
    var pt = parts[i], g = pt.geo.index ? pt.geo.toNonIndexed() : pt.geo.clone();
    if (pt.m) { g.applyMatrix4(pt.m); }
    var pa = g.attributes.position.array, na = g.attributes.normal.array;
    for (var k = 0; k < pa.length; k++) { pos.push(pa[k]); nrm.push(na[k]); }
    g.dispose();
  }
  var out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.computeBoundingSphere();
  return out;
}
function partMatrix(x, y, z, rx, ry, rz, sx, sy, sz) {
  var m = new THREE.Matrix4();
  var q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0));
  m.compose(new THREE.Vector3(x || 0, y || 0, z || 0), q, new THREE.Vector3(sx === undefined ? 1 : sx, sy === undefined ? 1 : sy, sz === undefined ? 1 : sz));
  return m;
}
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
function keyAt(v, keys) {
  // piecewise-linear lookup over [[v, val], ...] sorted ascending by v
  var n = keys.length;
  if (v <= keys[0][0]) { return keys[0][1]; }
  if (v >= keys[n - 1][0]) { return keys[n - 1][1]; }
  for (var i = 1; i < n; i++) {
    if (v <= keys[i][0]) {
      var a = keys[i - 1], b = keys[i];
      var t = (v - a[0]) / ((b[0] - a[0]) || 1);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return keys[n - 1][1];
}
function GBuf() { this.p = []; this.i = []; this.uv = []; }
GBuf.prototype.v = function (x, y, z) { this.p.push(x, y, z); return (this.p.length / 3) - 1; };
GBuf.prototype.q = function (a, b, c, d) { this.i.push(a, b, c, a, c, d); };
GBuf.prototype.geo = function () {
  var g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
  if (this.uv.length === (this.p.length / 3) * 2) { g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); }
  g.setIndex(this.i);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
};
/* emit a quad (a,b,c,d = [x,y,z] corners in cyclic order) with its normal forced toward (nx,ny,nz) */
function quadFacing(gb, a, b, c, d, nx, ny, nz) {
  var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  var vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  var cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
  var ia = gb.v(a[0], a[1], a[2]), ib = gb.v(b[0], b[1], b[2]), ic = gb.v(c[0], c[1], c[2]), id = gb.v(d[0], d[1], d[2]);
  if (cx * nx + cy * ny + cz * nz >= 0) { gb.q(ia, ib, ic, id); } else { gb.q(ia, id, ic, ib); }
}
/* draped grid on a surface z = f(x, y): shared vertices (smooth), uv 0..1; facing = -1 (toward -Z) or +1 (toward +Z) */
function drapedGrid(gb, f, x0, x1, y0, y1, nx, ny, off, facing) {
  var cols = nx + 1, rows = ny + 1, base = gb.p.length / 3;
  for (var j = 0; j < rows; j++) {
    var y = y0 + (y1 - y0) * j / ny;
    for (var i = 0; i < cols; i++) {
      var x = x0 + (x1 - x0) * i / nx;
      gb.v(x, y, f(x, y) + (facing < 0 ? -off : off));
      gb.uv.push(i / nx, j / ny);
    }
  }
  for (var j2 = 0; j2 < ny; j2++) {
    for (var i2 = 0; i2 < nx; i2++) {
      var a = base + j2 * cols + i2, b = a + 1, d2 = a + cols, c2 = d2 + 1;
      if (facing < 0) { gb.q(a, d2, c2, b); } else { gb.q(a, b, c2, d2); }
    }
  }
}

/* ---- SUV body dimension tables (z ascending, metres; front = -Z, rear = +Z) ---- */
var SUV_WB = 2.78;                                     // wheelbase: axles at z = -1.42 / +1.36
function suvArchY(z) {                                 // wheel-arch cut-out curve over both axles (0.32 + 0.48 ellipse, half length 0.46)
  var best = -1;
  for (var k = 0; k < 2; k++) {
    var zw = k === 0 ? -1.42 : 1.36, dz = z - zw;
    if (Math.abs(dz) < 0.46) {
      var y = 0.32 + 0.48 * Math.sqrt(Math.max(0, 1 - (dz * dz) / (0.46 * 0.46)));
      if (y > best) { best = y; }
    }
  }
  return best;
}
var HW_K = [[-2.312, 0.72], [-2.305, 0.78], [-2.285, 0.836], [-2.250, 0.874], [-2.180, 0.896], [-2.080, 0.906], [-1.950, 0.912], [-1.700, 0.916], [-1.420, 0.911], [-1.100, 0.900], [-0.940, 0.896], [0.000, 0.900], [0.450, 0.904], [0.880, 0.910], [1.100, 0.916], [1.360, 0.921], [1.560, 0.915], [1.700, 0.902], [1.800, 0.886], [1.880, 0.880], [1.930, 0.878], [1.980, 0.875], [2.030, 0.872], [2.080, 0.866], [2.140, 0.856]];
var WT_K = [[-2.312, 0.64], [-2.305, 0.71], [-2.285, 0.765], [-2.250, 0.800], [-2.180, 0.826], [-2.080, 0.845], [-1.950, 0.860], [-1.700, 0.873], [-1.420, 0.878], [-1.100, 0.882], [-0.940, 0.884], [0.000, 0.888], [0.450, 0.888], [0.880, 0.886], [1.100, 0.884], [1.360, 0.878], [1.560, 0.868], [1.700, 0.852], [1.800, 0.822], [1.835, 0.806], [1.880, 0.806], [1.930, 0.804], [1.980, 0.802], [2.030, 0.800], [2.080, 0.796], [2.140, 0.786]];
var YB_K = [[-2.312, 0.36], [-2.305, 0.345], [-2.285, 0.325], [-2.250, 0.31], [-2.180, 0.30], [-1.950, 0.30], [0.880, 0.305], [1.560, 0.32], [1.700, 0.32], [1.800, 0.31], [1.860, 0.30], [1.980, 0.30], [2.030, 0.30], [2.140, 0.30]];
var YW_K = [[-2.312, 0.60], [-2.305, 0.60], [-2.285, 0.61], [-2.250, 0.62], [-2.180, 0.64], [-2.080, 0.665], [-1.950, 0.70], [-1.700, 0.73], [-1.420, 0.745], [-1.100, 0.752], [-0.940, 0.756], [-0.600, 0.760], [0.000, 0.762], [0.450, 0.768], [0.880, 0.772], [1.100, 0.775], [1.360, 0.778], [1.560, 0.778], [1.700, 0.775], [1.800, 0.768], [1.880, 0.760], [1.980, 0.742], [2.030, 0.730], [2.080, 0.720], [2.140, 0.680]];
var YE_K = [[-2.312, 0.86], [-2.305, 0.875], [-2.285, 0.886], [-2.250, 0.893], [-2.180, 0.900], [-2.080, 0.916], [-1.950, 0.946], [-1.700, 0.996], [-1.420, 1.030], [-1.100, 1.052], [-0.940, 1.064], [-0.600, 1.066], [0.000, 1.068], [0.450, 1.072], [0.880, 1.076], [1.100, 1.080], [1.360, 1.086], [1.560, 1.094], [1.700, 1.106], [1.780, 1.126], [1.820, 1.160], [1.835, 1.195], [1.880, 1.196], [1.930, 1.100], [1.980, 1.002], [2.030, 0.905], [2.080, 0.807], [2.140, 0.692]];
var YC_K = [[-2.312, 0.895], [-2.305, 0.905], [-2.285, 0.913], [-2.250, 0.918], [-2.180, 0.926], [-2.080, 0.940], [-1.950, 0.972], [-1.700, 1.020], [-1.420, 1.056], [-1.100, 1.079], [-0.940, 1.084], [-0.600, 1.086], [0.000, 1.090], [0.450, 1.094], [0.880, 1.098], [1.100, 1.102], [1.360, 1.108], [1.560, 1.116], [1.700, 1.128], [1.780, 1.155], [1.810, 1.196], [1.830, 1.262], [1.835, 1.285], [1.880, 1.199], [1.930, 1.103], [1.980, 1.007], [2.030, 0.911], [2.080, 0.815], [2.140, 0.700]];
/* greenhouse (windshield / roof / hatch glass shell) tables */
var GH_YT = [[-0.990, 1.092], [-0.940, 1.132], [-0.860, 1.215], [-0.740, 1.322], [-0.600, 1.430], [-0.450, 1.527], [-0.340, 1.582], [-0.260, 1.606], [-0.120, 1.624], [0.150, 1.629], [0.500, 1.630], [0.850, 1.624], [1.100, 1.610], [1.300, 1.596], [1.440, 1.584], [1.520, 1.566], [1.600, 1.515], [1.680, 1.438], [1.750, 1.360], [1.800, 1.302], [1.830, 1.276]];
var GH_WT = [[-0.990, 0.700], [-0.940, 0.700], [-0.860, 0.695], [-0.740, 0.686], [-0.600, 0.676], [-0.450, 0.662], [-0.340, 0.648], [-0.260, 0.638], [-0.120, 0.648], [0.150, 0.658], [0.500, 0.662], [0.850, 0.658], [1.100, 0.650], [1.300, 0.641], [1.440, 0.630], [1.520, 0.618], [1.600, 0.608], [1.680, 0.612], [1.750, 0.624], [1.800, 0.636], [1.830, 0.644]];
var GH_WB = [[-0.990, 0.858], [-0.940, 0.866], [-0.860, 0.868], [-0.740, 0.870], [-0.600, 0.872], [-0.450, 0.874], [-0.340, 0.875], [-0.260, 0.876], [-0.120, 0.876], [0.150, 0.874], [0.500, 0.874], [0.850, 0.872], [1.100, 0.870], [1.300, 0.864], [1.440, 0.856], [1.520, 0.848], [1.600, 0.838], [1.680, 0.826], [1.750, 0.812], [1.800, 0.800], [1.830, 0.792]];
var GH_CR = [[-0.990, 0.004], [-0.450, 0.018], [-0.260, 0.028], [0.150, 0.031], [0.500, 0.030], [1.100, 0.026], [1.440, 0.020], [1.600, 0.016], [1.830, 0.012]];
/* front face profile (side view, centre line) and tailgate face profile: z(y) for horns / lamps / plates */
var FRONT_YZ = [[0.32, -2.296], [0.40, -2.308], [0.50, -2.313], [0.80, -2.314], [0.87, -2.300], [0.895, -2.285], [0.913, -2.260], [0.926, -2.180], [0.940, -2.080], [0.972, -1.950], [1.020, -1.700], [1.056, -1.420], [1.084, -0.940]];
var TAIL_ZY = [[0.70, 2.140], [0.815, 2.088], [0.911, 2.035], [1.007, 1.983], [1.103, 1.931], [1.199, 1.879], [1.285, 1.835]];
function frontSurfZ(x, y) {
  var zc = keyAt(y, FRONT_YZ);
  // flat face out to |x| ~0.70 at bumper height (narrowing to ~0.60 at the hood edge), then the corners sweep back
  var start = 0.70 - clamp((y - 0.55) * 0.55, 0, 0.12);
  var t = clamp((Math.abs(x) - start) / 0.26, 0, 1);
  return zc + 0.185 * Math.pow(t, 2.2);
}
function tailSurfZ(y) { return keyAt(y, TAIL_ZY); }
var SIDE_LOW_T = [[0, 0.84], [0.22, 0.93], [0.55, 0.972], [0.82, 0.995], [1, 1]];
var SIDE_UP_T = [[0, 1], [0.5, 0.992], [0.94, 1], [1, 0.985]];
function bodySideX(z, y) {                             // outer body-side x at height y (for shut lines, handles, creases)
  var hw = keyAt(z, HW_K), wt = keyAt(z, WT_K), yw = keyAt(z, YW_K), yE = keyAt(z, YE_K), yb = keyAt(z, YB_K);
  if (y <= yw) { var t = clamp((y - yb) / Math.max(0.05, yw - yb), 0, 1); return hw * keyAt(t, SIDE_LOW_T); }
  var t2 = clamp((y - yw) / Math.max(0.05, yE - yw), 0, 1);
  var f = keyAt(t2, SIDE_UP_T);
  return (t2 > 0.94) ? (hw * 0.992 + (wt - hw * 0.992) * ((t2 - 0.94) / 0.06) * 0.9) : hw * f;
}
function ghSideX(z, y, extra) {                        // greenhouse side surface x at (z, y) + outward offset
  var yT = keyAt(z, GH_YT), wT = keyAt(z, GH_WT), wB = keyAt(z, GH_WB), yB = keyAt(z, YE_K) - 0.035;
  var t = clamp((y - yB) / Math.max(0.05, yT - yB), 0, 1);
  return wB + (wT - wB) * t + Math.sin(t * Math.PI) * 0.012 + (extra || 0);
}
function roofYAt(z, x) {                               // roof / glass shell top height at (z, x)
  var yt = keyAt(z, GH_YT), wt = keyAt(z, GH_WT), cr = keyAt(z, GH_CR);
  var f = Math.min(1, Math.abs(x) / wt);
  return yt + cr - cr * Math.pow(f, 1.8);
}

function buildCarSUV(scene) {
  var carG = new THREE.Group();
  carG.rotation.order = 'YXZ';
  var bodyG = new THREE.Group();          // suspension lean (roll / pitch) is applied to this group only; wheels stay grounded
  carG.add(bodyG);

  // ---- round 8 PBR materials ----
  var matBody = new THREE.MeshPhysicalMaterial({ color: 0xeef1f4, metalness: 0.14, roughness: 0.24, clearcoat: 1.0, clearcoatRoughness: 0.08, envMapIntensity: 1.2 });
  var matGlass = new THREE.MeshPhysicalMaterial({ color: 0x121b26, roughness: 0.06, metalness: 0.10, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.5, transparent: true, opacity: 0.87, depthWrite: false });
  var matTrim = new THREE.MeshStandardMaterial({ color: 0x1e2125, metalness: 0.05, roughness: 0.78 });
  var matGloss = new THREE.MeshStandardMaterial({ color: 0x0b0c0f, metalness: 0.35, roughness: 0.20, envMapIntensity: 1.15, side: THREE.DoubleSide });
  var matSilver = new THREE.MeshStandardMaterial({ color: 0xcfd5dc, metalness: 0.82, roughness: 0.28, envMapIntensity: 1.2 });
  var matChrome = new THREE.MeshStandardMaterial({ color: 0xb9bfc6, metalness: 0.9, roughness: 0.22, envMapIntensity: 1.1 });
  var matTire = new THREE.MeshStandardMaterial({ map: texSuvTire(), color: 0xffffff, roughness: 0.92, metalness: 0.0 });
  var matLED = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.55, roughness: 0.3 });
  var matTail = new THREE.MeshStandardMaterial({ color: 0x3e0709, emissive: 0xe00d0c, emissiveIntensity: 0.42, roughness: 0.26, metalness: 0.1 });
  var matBrake = new THREE.MeshStandardMaterial({ color: 0x3e0709, emissive: 0xff1a12, emissiveIntensity: 0.08, roughness: 0.26, metalness: 0.1 });
  var matReverse = new THREE.MeshStandardMaterial({ color: 0xe8eaee, emissive: 0xffffff, emissiveIntensity: 0.0, roughness: 0.3 });
  var matPlateLamp = new THREE.MeshStandardMaterial({ color: 0xfff2d8, emissive: 0xffe2b0, emissiveIntensity: 0.0, roughness: 0.4 });
  var matGrille = new THREE.MeshStandardMaterial({ map: texSuvGrille(), color: 0xffffff, roughness: 0.34, metalness: 0.55, envMapIntensity: 1.0 });
  var matPlate = new THREE.MeshStandardMaterial({ map: texSuvPlate(), color: 0xffffff, roughness: 0.55, metalness: 0.05 });
  var matSeam = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.65, metalness: 0.15 });
  var matMirror = new THREE.MeshStandardMaterial({ color: 0x2a3646, roughness: 0.04, metalness: 0.95, envMapIntensity: 1.6 });
  var matInterior = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.95, metalness: 0.0 });
  // round 11: amber turn-signal / hazard lamps (separate left & right materials so each side blinks independently)
  var matAmberL = new THREE.MeshStandardMaterial({ color: 0x4a2600, emissive: 0xff6200, emissiveIntensity: 0.02, roughness: 0.30 });
  var matAmberR = new THREE.MeshStandardMaterial({ color: 0x4a2600, emissive: 0xff6200, emissiveIntensity: 0.02, roughness: 0.30 });
  A3.carMats = { body: matBody, glass: matGlass, led: matLED, tail: matTail, brake: matBrake, reverse: matReverse, plateLamp: matPlateLamp, silver: matSilver, trim: matTrim, amberL: matAmberL, amberR: matAmberR };

  // parts merged by material at the end (keeps the SUV in ~15 body draw calls)
  var parts = { paint: [], glass: [], gloss: [], trim: [], silver: [], chrome: [], led: [], tail: [], brake: [], reverse: [], plateLamp: [], seam: [], mirror: [], interior: [], amberL: [], amberR: [] };
  var seamParts = parts.seam;             // shut lines / recesses (merged mesh, matSeam)
  function addPart(bag, geo, m) { parts[bag].push({ geo: geo, m: m || null }); }

  /* ================= 1. LOWER BODY SHELL (lofted station rings) ================= */
  function bodyRing(z) {
    var hw = keyAt(z, HW_K), wt = keyAt(z, WT_K), yw = keyAt(z, YW_K), yE = keyAt(z, YE_K), yC = keyAt(z, YC_K);
    var yb = keyAt(z, YB_K), ya = suvArchY(z);
    if (ya > yb) { yb = ya; }
    var sideH = Math.max(0.05, yw - yb);
    var half = [];
    half.push([0, yb]);
    half.push([hw * 0.55, yb]);
    half.push([hw * 0.84, yb]);
    half.push([hw * 0.93, yb + sideH * 0.22]);
    half.push([hw * 0.972, yb + sideH * 0.55]);
    half.push([hw * 0.995, yb + sideH * 0.82]);
    half.push([hw, yw]);
    half.push([hw * 0.992, yw + (yE - yw) * 0.50]);
    half.push([wt + 0.012, yE - 0.020]);
    half.push([wt, yE]);                   // shoulder crease (duplicated point -> hard crease line)
    half.push([wt, yE]);
    half.push([wt * 0.95, yE + 0.012]);
    half.push([wt * 0.72, yC - (yC - yE) * Math.pow(0.72, 2.2)]);
    half.push([wt * 0.36, yC - (yC - yE) * Math.pow(0.36, 2.2)]);
    half.push([0, yC]);
    var ring = [];
    for (var a = 0; a < half.length; a++) { ring.push([half[a][0], half[a][1], z]); }
    for (var b = half.length - 2; b >= 1; b--) { ring.push([-half[b][0], half[b][1], z]); }
    return ring;
  }
  var bodyZs = [-2.312, -2.300, -2.280, -2.240, -2.180, -2.080, -1.950];
  for (var az = 0; az <= 12; az++) { bodyZs.push(-1.42 + 0.46 * Math.cos(az * Math.PI / 12)); }
  bodyZs.push(-0.800, -0.600, -0.350, 0.000, 0.250, 0.450, 0.680);
  for (var az2 = 0; az2 <= 12; az2++) { bodyZs.push(1.36 + 0.46 * Math.cos(az2 * Math.PI / 12)); }
  bodyZs.push(1.760, 1.800, 1.825, 1.835, 1.880, 1.930, 1.980, 2.030, 2.080, 2.140);
  bodyZs.sort(function (q1, q2) { return q1 - q2; });
  var bzU = [];
  for (var bzi = 0; bzi < bodyZs.length; bzi++) { if (!bzU.length || bodyZs[bzi] - bzU[bzU.length - 1] > 0.006) { bzU.push(bodyZs[bzi]); } }
  var stRings = [], gBody = new GBuf();
  for (var bi2 = 0; bi2 < bzU.length; bi2++) { stRings.push(bodyRing(bzU[bi2])); }
  var RING_M = stRings[0].length;
  for (var bj = 0; bj < stRings.length; bj++) { for (var bk = 0; bk < RING_M; bk++) { var bp = stRings[bj][bk]; gBody.v(bp[0], bp[1], bp[2]); } }
  for (var bj2 = 0; bj2 < stRings.length - 1; bj2++) {
    for (var bk2 = 0; bk2 < RING_M; bk2++) {
      var b3 = (bk2 + 1) % RING_M;
      gBody.q(bj2 * RING_M + bk2, bj2 * RING_M + b3, (bj2 + 1) * RING_M + b3, (bj2 + 1) * RING_M + bk2);
    }
  }
  // end caps (front nose cap is mostly covered by the plate / grille; rear cap hides inside the bumper)
  function capRing(gb, ring, zc, dirZ) {
    var mx = 0, my = 0, n = ring.length;
    for (var c = 0; c < n; c++) { mx += ring[c][0]; my += ring[c][1]; }
    mx /= n; my /= n;
    var ci = gb.v(mx, my, zc), base = gb.p.length / 3;
    for (var c2 = 0; c2 < n; c2++) { gb.v(ring[c2][0], ring[c2][1], ring[c2][2]); }
    for (var c3 = 0; c3 < n; c3++) {
      var n3 = (c3 + 1) % n;
      if (dirZ > 0) { gb.i.push(ci, base + c3, base + n3); } else { gb.i.push(ci, base + n3, base + c3); }
    }
  }
  capRing(gBody, stRings[0], bzU[0], -1);
  capRing(gBody, stRings[stRings.length - 1], bzU[bzU.length - 1], 1);
  addPart('paint', gBody.geo());

  /* ================= 2. REAR BUMPER SHELL (separate loft; body paint upper + black cladding lower) ================= */
  var BHW = [[1.98, 0.862], [2.04, 0.874], [2.14, 0.890], [2.22, 0.896], [2.27, 0.878], [2.30, 0.818], [2.315, 0.600]];
  var BWT = [[1.98, 0.845], [2.04, 0.858], [2.14, 0.876], [2.22, 0.881], [2.27, 0.848], [2.30, 0.750], [2.315, 0.490]];
  var BYB = [[1.98, 0.305], [2.04, 0.300], [2.14, 0.285], [2.22, 0.280], [2.27, 0.290], [2.30, 0.330], [2.315, 0.420]];
  var BYW = [[1.98, 0.500], [2.04, 0.500], [2.14, 0.500], [2.22, 0.500], [2.27, 0.495], [2.30, 0.480], [2.315, 0.470]];
  var BYE = [[1.98, 0.640], [2.04, 0.640], [2.14, 0.665], [2.22, 0.665], [2.27, 0.630], [2.30, 0.540], [2.315, 0.470]];
  var BYC = [[1.98, 0.675], [2.04, 0.680], [2.14, 0.700], [2.22, 0.695], [2.27, 0.660], [2.30, 0.580], [2.315, 0.520]];
  function bumperRing(z) {
    var hw = keyAt(z, BHW), wt = keyAt(z, BWT), yb = keyAt(z, BYB), yw = keyAt(z, BYW), yE = keyAt(z, BYE), yC = keyAt(z, BYC);
    var sideH = Math.max(0.04, yw - yb);
    var half = [];
    half.push([0, yb]);
    half.push([hw * 0.55, yb]);
    half.push([hw * 0.86, yb]);
    half.push([hw * 0.945, yb + sideH * 0.25]);
    half.push([hw * 0.985, yb + sideH * 0.62]);
    half.push([hw, yw]);
    half.push([hw * 0.995, yw + (yE - yw) * 0.5]);
    half.push([wt + 0.01, yE - 0.018]);
    half.push([wt, yE]);
    half.push([wt * 0.95, yE + 0.012]);
    half.push([wt * 0.66, yC - (yC - yE) * Math.pow(0.66, 2.6)]);
    half.push([wt * 0.32, yC - (yC - yE) * Math.pow(0.32, 2.6)]);
    half.push([0, yC]);
    var ring = [];
    for (var a = 0; a < half.length; a++) { ring.push([half[a][0], half[a][1], z]); }
    for (var b = half.length - 2; b >= 1; b--) { ring.push([-half[b][0], half[b][1], z]); }
    return ring;
  }
  var bumpZs = [1.980, 2.040, 2.090, 2.140, 2.180, 2.220, 2.250, 2.270, 2.290, 2.300, 2.308, 2.315];
  var gBp = new GBuf(), gBt = new GBuf();
  var bRings = [];
  for (var bri = 0; bri < bumpZs.length; bri++) { bRings.push(bumperRing(bumpZs[bri])); }
  var BM = bRings[0].length;
  function emitBump(gb) { for (var j = 0; j < bRings.length; j++) { for (var i = 0; i < BM; i++) { var p = bRings[j][i]; gb.v(p[0], p[1], p[2]); } } }
  emitBump(gBp); emitBump(gBt);
  for (var bj3 = 0; bj3 < bRings.length - 1; bj3++) {
    for (var bk3 = 0; bk3 < BM; bk3++) {
      var b4 = (bk3 + 1) % BM;
      // ring layout: right half 0..12 (index 5 = waist y=0.50), mirrored left 13..23 (index 19 = waist)
      var target = (bk3 <= 4 || bk3 >= 19) ? gBt : gBp;       // below the waist = matte black cladding, above = paint
      target.q(bj3 * BM + bk3, bj3 * BM + b4, (bj3 + 1) * BM + b4, (bj3 + 1) * BM + bk3);
    }
  }
  capRing(gBt, bRings[bRings.length - 1], 2.315, 1);
  addPart('paint', gBp.geo());
  addPart('trim', gBt.geo());

  /* ================= 3. GREENHOUSE SHELL (windshield / roof / side glass / hatch glass) ================= */
  var ghZs = [-0.990, -0.940, -0.860, -0.740, -0.600, -0.450, -0.340, -0.260, -0.120, 0.150, 0.500, 0.850, 1.100, 1.300, 1.440, 1.520, 1.600, 1.680, 1.750, 1.800, 1.830];
  function ghRing(z) {
    var yt = keyAt(z, GH_YT), wt = keyAt(z, GH_WT), wb = keyAt(z, GH_WB), cr = keyAt(z, GH_CR);
    var yb = keyAt(z, YE_K) - 0.035, yc = yt + cr;
    var half = [];
    half.push([0, yb]);
    half.push([wb * 0.55, yb]);
    half.push([wb, yb]);
    half.push([(wb + wt) * 0.5 + 0.012, (yb + yt) * 0.5]);
    half.push([wt, yt]);
    half.push([wt * 0.93, yt + cr * 0.07]);
    half.push([wt * 0.66, yc - cr * Math.pow(0.66, 1.8)]);
    half.push([wt * 0.33, yc - cr * Math.pow(0.33, 1.8)]);
    half.push([0, yc]);
    var ring = [];
    for (var a = 0; a < half.length; a++) { ring.push([half[a][0], half[a][1], z]); }
    for (var b = half.length - 2; b >= 1; b--) { ring.push([-half[b][0], half[b][1], z]); }
    return ring;
  }
  var ghRings = [];
  for (var gi = 0; gi < ghZs.length; gi++) { ghRings.push(ghRing(ghZs[gi])); }
  var GM = ghRings[0].length;   // 16
  var gGlass = new GBuf(), gGhPaint = new GBuf();
  function emitGh(gb) { for (var j = 0; j < ghRings.length; j++) { for (var i = 0; i < GM; i++) { var p = ghRings[j][i]; gb.v(p[0], p[1], p[2]); } } }
  emitGh(gGlass); emitGh(gGhPaint);
  for (var gj = 0; gj < ghRings.length - 1; gj++) {
    var zmid = (ghZs[gj] + ghZs[gj + 1]) * 0.5;
    for (var gk = 0; gk < GM; gk++) {
      var g4 = (gk + 1) % GM;
      var isSide = (gk === 2 || gk === 3 || gk === 12 || gk === 13);
      var isTop = (gk >= 4 && gk <= 11);
      if (!isSide && !isTop) { continue; }         // bottom of the ring is hidden inside the body
      var gbag;
      if (isSide) { gbag = (zmid < 1.36) ? gGlass : gGhPaint; }      // side windows | painted D-pillar
      else { gbag = (zmid < -0.24 || zmid > 1.46) ? gGlass : gGhPaint; }   // windshield & hatch glass | painted roof
      gbag.q(gj * GM + gk, gj * GM + g4, (gj + 1) * GM + g4, (gj + 1) * GM + gk);
    }
  }
  addPart('glass', gGlass.geo());
  addPart('paint', gGhPaint.geo());

  /* ---- greenhouse side overlays: pillars & window trim (flat bands hugging the side plane) ---- */
  function sideBand(bag, sgn, pts, hw, extra) {        // pts: [[z, y], ...] centreline; hw: half width in the side plane
    for (var s = 0; s < pts.length - 1; s++) {
      var z0 = pts[s][0], y0 = pts[s][1], z1 = pts[s + 1][0], y1 = pts[s + 1][1];
      var dz = z1 - z0, dy = y1 - y0, ln = Math.hypot(dz, dy) || 1;
      var pz = -dy / ln * hw, py = dz / ln * hw;
      var ax = sgn * ghSideX(z0, y0, extra), bx = sgn * ghSideX(z1, y1, extra);
      quadFacing(bag, [ax, y0 - py, z0 - pz], [ax, y0 + py, z0 + pz], [bx, y1 + py, z1 + pz], [bx, y1 - py, z1 - pz], sgn, 0, 0);
    }
  }
  function sidePoly(bag, sgn, pts, extra) {            // polygon in the side plane (fan from pts[0])
    var xs = [], i;
    for (i = 0; i < pts.length; i++) { xs.push([sgn * ghSideX(pts[i][0], pts[i][1], extra), pts[i][1], pts[i][0]]); }
    for (i = 1; i < xs.length - 1; i++) { quadFacing(bag, xs[0], xs[i], xs[i + 1], xs[i + 1], sgn, 0, 0); }
  }
  var gSidePaint = new GBuf(), gSideGloss = new GBuf();
  for (var sgn = -1; sgn <= 1; sgn += 2) {
    // A pillar (body colour) along the windshield side edge + black rubber behind it
    sideBand(gSidePaint, sgn, [[-0.905, 1.090], [-0.590, 1.350], [-0.275, 1.612]], 0.043, 0.016);
    sideBand(gSideGloss, sgn, [[-0.862, 1.100], [-0.556, 1.352], [-0.240, 1.605]], 0.014, 0.017);
    // B pillar (gloss black)
    sideBand(gSideGloss, sgn, [[0.298, 1.075], [0.306, 1.320], [0.314, 1.612]], 0.036, 0.017);
    // C divider between rear door glass and quarter glass
    sideBand(gSideGloss, sgn, [[1.040, 1.085], [1.044, 1.340], [1.050, 1.606]], 0.022, 0.016);
    // D pillar painted wedge: front edge swept forward toward the roof (leaning wedge)
    sidePoly(gSidePaint, sgn, [[1.165, 1.598], [1.400, 1.618], [1.475, 1.085], [1.365, 1.085]], 0.013);
    // beltline window seal (gloss black)
    sideBand(gSideGloss, sgn, [[-0.870, 1.082], [0.100, 1.090], [0.700, 1.096], [1.400, 1.108]], 0.016, 0.016);
  }
  addPart('paint', gSidePaint.geo());
  addPart('gloss', gSideGloss.geo());

  /* ================= 4. ROOF DETAILS: rails, spoiler, CHMSL, shark fin ================= */
  for (var rs = -1; rs <= 1; rs += 2) {
    var rx = rs * 0.548;
    var railY0 = roofYAt(0.05, rx) + 0.006;
    addPart('silver', new THREE.BoxGeometry(0.040, 0.030, 1.06), partMatrix(rx, railY0 + 0.012, 0.52, 0, 0, 0));
    addPart('silver', new THREE.BoxGeometry(0.028, 0.020, 1.02), partMatrix(rx, railY0 + 0.035, 0.52, 0, 0, 0));
    addPart('gloss', new THREE.BoxGeometry(0.030, 0.030, 0.07), partMatrix(rx, railY0 - 0.004, 0.06));
    addPart('gloss', new THREE.BoxGeometry(0.030, 0.030, 0.07), partMatrix(rx, railY0 - 0.004, 0.98));
  }
  // roof spoiler lip over the hatch glass + black underside + high-mount stop lamp (CHMSL)
  addPart('paint', new THREE.BoxGeometry(1.22, 0.042, 0.25), partMatrix(0, 1.606, 1.505, -0.16, 0, 0));
  addPart('gloss', new THREE.BoxGeometry(1.16, 0.014, 0.21), partMatrix(0, 1.581, 1.515, -0.16, 0, 0));
  addPart('brake', new THREE.BoxGeometry(0.24, 0.015, 0.020), partMatrix(0, 1.574, 1.587, -0.16, 0, 0));
  // shark-fin antenna
  var finG = extrudeProfile([[0.840, 1.648], [1.000, 1.606], [0.952, 1.704], [0.905, 1.704]], 0.038, 0.010);
  addPart('gloss', finG, partMatrix(0, 0, 0));

  /* ================= 5. WHEEL ARCH CLADDING + ROCKER + WELL LINERS ================= */
  function xSideAt(y) { return keyAt(y, [[0.28, 0.855], [0.45, 0.885], [0.60, 0.905], [0.74, 0.918], [0.80, 0.916], [0.86, 0.902]]); }
  var archGeos = [];
  for (var ws = -1; ws <= 1; ws += 2) {
    for (var wa = 0; wa < 2; wa++) {
      var zw = wa === 0 ? -1.42 : 1.36;
      var gArch = new GBuf();
      var NF = 16;
      // flare band hugging the arch cut: cross-section (inside -> proud lip -> outer edge -> body)
      function archPt(phi, rr, xoff) {
        var z = zw + 0.46 * rr * Math.cos(phi), y = 0.32 + 0.48 * rr * Math.sin(phi);
        return [ws * (xSideAt(Math.min(0.86, y)) + xoff), y, z];
      }
      var sec = [[0.985, 0.004], [1.00, 0.030], [1.10, 0.034], [1.165, 0.012]];
      for (var fi = 0; fi <= NF; fi++) {
        var phi = Math.PI * fi / NF;
        for (var sk = 0; sk < sec.length; sk++) { var pt = archPt(phi, sec[sk][0], sec[sk][1]); gArch.v(pt[0], pt[1], pt[2]); }
      }
      var SN = sec.length;
      for (var fi2 = 0; fi2 < NF; fi2++) {
        for (var sk2 = 0; sk2 < SN - 1; sk2++) {
          var qa = fi2 * SN + sk2, qb = fi2 * SN + sk2 + 1, qc = (fi2 + 1) * SN + sk2 + 1, qd = (fi2 + 1) * SN + sk2;
          var mid = Math.PI * (fi2 + 0.5) / NF;
          // outward normal of the flare face: +x*sgn and radially outward from the wheel centre
          var nX = ws * 1.0, nY = Math.sin(mid) * 0.9, nZ = Math.cos(mid) * 0.9;
          // use explicit positions to orient
          var A = [gArch.p[qa * 3], gArch.p[qa * 3 + 1], gArch.p[qa * 3 + 2]];
          var B = [gArch.p[qb * 3], gArch.p[qb * 3 + 1], gArch.p[qb * 3 + 2]];
          var C = [gArch.p[qc * 3], gArch.p[qc * 3 + 1], gArch.p[qc * 3 + 2]];
          var D = [gArch.p[qd * 3], gArch.p[qd * 3 + 1], gArch.p[qd * 3 + 2]];
          var ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
          var nx0 = uy * vz - uz * vy, ny0 = uz * vx - ux * vz, nz0 = ux * vy - uy * vx;
          if (nx0 * nX + ny0 * nY + nz0 * nZ >= 0) { gArch.q(qa, qb, qc, qd); } else { gArch.q(qa, qd, qc, qb); }
        }
      }
      archGeos.push(gArch.geo());
      // wheel-well liner (dark arc band inside the arch)
      var gWell = new GBuf();
      for (var wi = 0; wi <= 12; wi++) {
        var wp = Math.PI * wi / 12;
        var wz = zw + 0.435 * Math.cos(wp), wy = 0.335 + 0.450 * Math.sin(wp);
        gWell.v(ws * 0.62, wy, wz); gWell.v(ws * 0.905, wy, wz);
      }
      for (var wi2 = 0; wi2 < 12; wi2++) {
        var q1 = wi2 * 2, q2 = q1 + 1, q3 = q1 + 3, q4 = q1 + 2;
        var wm = Math.PI * (wi2 + 0.5) / 12;
        var wA = [gWell.p[q1 * 3], gWell.p[q1 * 3 + 1], gWell.p[q1 * 3 + 2]], wB = [gWell.p[q2 * 3], gWell.p[q2 * 3 + 1], gWell.p[q2 * 3 + 2]];
        var wC = [gWell.p[q3 * 3], gWell.p[q3 * 3 + 1], gWell.p[q3 * 3 + 2]], wD = [gWell.p[q4 * 3], gWell.p[q4 * 3 + 1], gWell.p[q4 * 3 + 2]];
        // inward-facing (visible from outside through the arch gap): normal points to the wheel axis and inboard
        var wnx = -ws * 0.4, wny = -Math.sin(wm), wnz = -Math.cos(wm);
        var e1x = wB[0] - wA[0], e1y = wB[1] - wA[1], e1z = wB[2] - wA[2], e2x = wD[0] - wA[0], e2y = wD[1] - wA[1], e2z = wD[2] - wA[2];
        var fnx = e1y * e2z - e1z * e2y, fny = e1z * e2x - e1x * e2z, fnz = e1x * e2y - e1y * e2x;
        if (fnx * wnx + fny * wny + fnz * wnz >= 0) { gWell.q(q1, q2, q3, q4); } else { gWell.q(q1, q4, q3, q2); }
      }
      addPart('trim', gWell.geo());
    }
    // rocker skirt (matte black) along the sill between the arches
    var gRock = new GBuf();
    var rkZ = [-0.92, -0.45, 0.0, 0.45, 0.86];
    for (var rk = 0; rk < rkZ.length; rk++) {
      var rz = rkZ[rk], rxb = bodySideX(rz, 0.36);
      gRock.v(ws * (rxb + 0.014), 0.298, rz); gRock.v(ws * (rxb + 0.026), 0.360, rz); gRock.v(ws * (rxb + 0.020), 0.425, rz); gRock.v(ws * (rxb - 0.004), 0.432, rz);
    }
    for (var rk2 = 0; rk2 < rkZ.length - 1; rk2++) {
      for (var rk3 = 0; rk3 < 3; rk3++) {
        var i0 = rk2 * 4 + rk3, i1 = i0 + 1, i2 = i0 + 5, i3 = i0 + 4;
        var rA = [gRock.p[i0 * 3], gRock.p[i0 * 3 + 1], gRock.p[i0 * 3 + 2]], rB = [gRock.p[i1 * 3], gRock.p[i1 * 3 + 1], gRock.p[i1 * 3 + 2]];
        var rC = [gRock.p[i2 * 3], gRock.p[i2 * 3 + 1], gRock.p[i2 * 3 + 2]], rD = [gRock.p[i3 * 3], gRock.p[i3 * 3 + 1], gRock.p[i3 * 3 + 2]];
        var rnx = ws, rny = rk3 === 0 ? -0.6 : 0.2, rnz = 0;
        var f1x = rB[0] - rA[0], f1y = rB[1] - rA[1], f1z = rB[2] - rA[2], f2x = rD[0] - rA[0], f2y = rD[1] - rA[1], f2z = rD[2] - rA[2];
        var gx = f1y * f2z - f1z * f2y, gy = f1z * f2x - f1x * f2z, gz = f1x * f2y - f1y * f2x;
        if (gx * rnx + gy * rny + gz * rnz >= 0) { gRock.q(i0, i1, i2, i3); } else { gRock.q(i0, i3, i2, i1); }
      }
    }
    addPart('trim', gRock.geo());
  }
  for (var ag = 0; ag < archGeos.length; ag++) { addPart('trim', archGeos[ag]); }

  /* ================= 6. DOOR SHUT LINES, HANDLES, CHARACTER CREASE, MIRRORS ================= */
  var gSeam = new GBuf();
  function sideSeam(z, y0, y1, w) {                     // vertical shut line following the body side curvature
    var N = 5;
    for (var s = 0; s < N; s++) {
      var ya = y0 + (y1 - y0) * s / N, yb = y0 + (y1 - y0) * (s + 1) / N;
      for (var sg = -1; sg <= 1; sg += 2) {
        var xa = sg * (bodySideX(z, ya) + 0.0015), xb = sg * (bodySideX(z, yb) + 0.0015);
        quadFacing(gSeam, [xa, ya, z - w], [xa, ya, z + w], [xb, yb, z + w], [xb, yb, z - w], sg, 0, 0);
      }
    }
  }
  // door panel shut lines (front door leading edge, B-pillar line, rear door trailing edge)
  sideSeam(-0.835, 0.44, 1.055, 0.006);
  sideSeam(0.300, 0.42, 1.060, 0.006);
  sideSeam(1.062, 0.745, 1.060, 0.006);
  addPart('seam', gSeam.geo());
  // raised door character crease (subtle ridge along the doors under the handles)
  for (var cs = -1; cs <= 1; cs += 2) {
    var gCre = new GBuf();
    var creasePts = [[-0.96, 0.795], [-0.40, 0.865], [0.30, 0.905], [0.90, 0.905], [1.20, 0.875]];
    for (var ci = 0; ci < creasePts.length; ci++) {
      var cz = creasePts[ci][0], cy = creasePts[ci][1], cx = bodySideX(cz, cy);
      gCre.v(cs * (cx + 0.0005), cy - 0.030, cz); gCre.v(cs * (cx + 0.0105), cy, cz); gCre.v(cs * (cx + 0.0005), cy + 0.030, cz);
    }
    for (var ci2 = 0; ci2 < creasePts.length - 1; ci2++) {
      for (var ci3 = 0; ci3 < 2; ci3++) {
        var k0 = ci2 * 3 + ci3, k1 = k0 + 1, k2 = k0 + 4, k3 = k0 + 3;
        var cA = [gCre.p[k0 * 3], gCre.p[k0 * 3 + 1], gCre.p[k0 * 3 + 2]], cB = [gCre.p[k1 * 3], gCre.p[k1 * 3 + 1], gCre.p[k1 * 3 + 2]];
        var cC = [gCre.p[k2 * 3], gCre.p[k2 * 3 + 1], gCre.p[k2 * 3 + 2]], cD = [gCre.p[k3 * 3], gCre.p[k3 * 3 + 1], gCre.p[k3 * 3 + 2]];
        var cnx = cs, cny = ci3 === 0 ? -0.5 : 0.5, cnz = 0;
        var d1x = cB[0] - cA[0], d1y = cB[1] - cA[1], d1z = cB[2] - cA[2], d2x = cD[0] - cA[0], d2y = cD[1] - cA[1], d2z = cD[2] - cA[2];
        var hx = d1y * d2z - d1z * d2y, hy = d1z * d2x - d1x * d2z, hz = d1x * d2y - d1y * d2x;
        if (hx * cnx + hy * cny + hz * cnz >= 0) { gCre.q(k0, k1, k2, k3); } else { gCre.q(k0, k3, k2, k1); }
      }
    }
    addPart('paint', gCre.geo());
  }
  for (var hs = -1; hs <= 1; hs += 2) {
    // door handles (body colour, flush bars) with a dark recess behind
    for (var hd = 0; hd < 2; hd++) {
      var hz = hd === 0 ? 0.03 : 0.70, hy = 0.958;
      var hx2 = bodySideX(hz, hy);
      addPart('paint', new THREE.BoxGeometry(0.020, 0.030, 0.185), partMatrix(hs * (hx2 + 0.006), hy, hz));
      seamParts.push({ geo: new THREE.BoxGeometry(0.014, 0.048, 0.215), m: partMatrix(hs * (hx2 + 0.001), hy, hz) });
    }
    // door mirrors: sculpted body-colour housing + dark arm + mirror glass
    var mirShape = [[-0.905, 1.095], [-0.900, 1.155], [-0.865, 1.190], [-0.770, 1.186], [-0.730, 1.150], [-0.738, 1.108], [-0.800, 1.086], [-0.880, 1.084]];
    var mirG = extrudeProfile(mirShape, 0.170, 0.016);
    addPart('paint', mirG, partMatrix(hs * 1.012, 0, 0));
    addPart('gloss', new THREE.BoxGeometry(0.075, 0.038, 0.085), partMatrix(hs * 0.925, 1.105, -0.852));
    parts.mirror.push({ geo: new THREE.BoxGeometry(0.145, 0.080, 0.012), m: partMatrix(hs * 1.012, 1.138, -0.744) });
    // tiny indicator strip on the mirror front
    addPart('led', new THREE.BoxGeometry(0.09, 0.010, 0.008), partMatrix(hs * 1.012, 1.098, -0.898));
  }
  // windshield wipers on the cowl
  addPart('gloss', new THREE.BoxGeometry(0.50, 0.016, 0.022), partMatrix(-0.28, 1.090, -0.905, 0, 0.10, 0.02));
  addPart('gloss', new THREE.BoxGeometry(0.46, 0.016, 0.022), partMatrix(0.24, 1.092, -0.900, 0, 0.08, 0.02));

  /* ================= 7. FRONT FASCIA (draped on the nose) ================= */
  function fFront(x, y) { return frontSurfZ(x, y); }
  // one continuous dark band across the nose (parametric grille + headlamp mask, like the reference SUV)
  var gMask = new GBuf(); drapedGrid(gMask, fFront, -0.800, 0.800, 0.618, 0.875, 14, 4, 0.016, -1); addPart('gloss', gMask.geo());
  // parametric jewel grille (textured) on the centre of the band
  var gGrille = new GBuf(); drapedGrid(gGrille, fFront, -0.565, 0.565, 0.630, 0.863, 8, 4, 0.022, -1);
  var grilleMesh = new THREE.Mesh(gGrille.geo(), matGrille); bodyG.add(grilleMesh);
  for (var fs = -1; fs <= 1; fs += 2) {
    // slim LED signature strip inside each headlamp (rising slightly toward the fender)
    var gLed1 = new GBuf();
    (function () {
      var x0 = fs * 0.598, x1 = fs * 0.772, y0 = 0.806, y1 = 0.832;
      var pA = [x0, y0 - 0.013, frontSurfZ(x0, y0 - 0.013) - 0.027], pB = [x0, y0 + 0.013, frontSurfZ(x0, y0 + 0.013) - 0.027];
      var pC = [x1, y1 + 0.010, frontSurfZ(x1, y1 + 0.010) - 0.027], pD = [x1, y1 - 0.015, frontSurfZ(x1, y1 - 0.015) - 0.027];
      quadFacing(gLed1, pA, pB, pC, pD, 0, 0, -1);
    })();
    addPart('led', gLed1.geo());
    // small secondary LED dash inside the lamp
    var gLed1b = new GBuf(); drapedGrid(gLed1b, fFront, fs * 0.640, fs * 0.740, 0.845, 0.856, 2, 1, 0.027, -1); addPart('led', gLed1b.geo());
    // vertical DRL pod on the bumper corner (dark pod + 4 stacked LED cubes)
    var gPod = new GBuf(); drapedGrid(gPod, fFront, fs * 0.632, fs * 0.782, 0.548, 0.730, 2, 2, 0.016, -1); addPart('gloss', gPod.geo());
    var gLed2 = new GBuf();
    for (var lc = 0; lc < 4; lc++) {
      var ly = 0.562 + lc * 0.041;
      drapedGrid(gLed2, fFront, fs * 0.655, fs * 0.765, ly, ly + 0.028, 1, 1, 0.023, -1);
    }
    addPart('led', gLed2.geo());
    // round 11: amber corner indicator strip on the outer edge of each headlamp
    var gAmb = new GBuf(); drapedGrid(gAmb, fFront, fs * 0.700, fs * 0.796, 0.740, 0.848, 1, 3, 0.032, -1);
    addPart(fs < 0 ? 'amberL' : 'amberR', gAmb.geo());
    // corner vents in the bumper
    var gVent = new GBuf(); drapedGrid(gVent, fFront, fs * 0.610, fs * 0.790, 0.415, 0.520, 3, 2, 0.014, -1); addPart('gloss', gVent.geo());
  }
  // lower intake (dark) + slats + silver chin skid plate
  var gInt = new GBuf(); drapedGrid(gInt, fFront, -0.470, 0.470, 0.400, 0.498, 8, 2, 0.014, -1); addPart('gloss', gInt.geo());
  var gSlat = new GBuf(); drapedGrid(gSlat, fFront, -0.440, 0.440, 0.438, 0.452, 8, 1, 0.019, -1); addPart('trim', gSlat.geo());
  var gSkidF = new GBuf(); drapedGrid(gSkidF, fFront, -0.540, 0.540, 0.318, 0.372, 8, 2, 0.020, -1); addPart('silver', gSkidF.geo());
  // front license plate in a dark recess frame
  var fPlZ = frontSurfZ(0, 0.575);
  seamParts.push({ geo: new THREE.BoxGeometry(0.580, 0.165, 0.025), m: partMatrix(0, 0.575, fPlZ - 0.026) });
  addPart('trim', new THREE.BoxGeometry(0.545, 0.130, 0.020), partMatrix(0, 0.575, fPlZ - 0.036));
  var plateFGeo = new THREE.PlaneGeometry(0.520, 0.115);
  var plateF = new THREE.Mesh(plateFGeo, matPlate);
  plateF.rotation.y = Math.PI;                 // face forward (-Z)
  plateF.position.set(0, 0.575, fPlZ - 0.048); bodyG.add(plateF);

  /* ================= 8. REAR FASCIA (tailgate face + bumper details) ================= */
  function tailTilt(y) { return Math.atan((tailSurfZ(y + 0.02) - tailSurfZ(y - 0.02)) / 0.04); }
  function tailPart(bag, geo, x, y, off) {
    parts[bag].push({ geo: geo, m: partMatrix(x, y, tailSurfZ(y) + off, tailTilt(y), 0, 0) });
  }
  // black trim strip at the base of the hatch glass
  addPart('gloss', new THREE.BoxGeometry(1.30, 0.038, 0.035), partMatrix(0, 1.292, 1.838, -0.50, 0, 0));
  // full-width LED tail lamp bar
  tailPart('tail', new THREE.BoxGeometry(1.04, 0.032, 0.020), 0, 1.150, 0.008);
  // twin angular outer tail clusters (vertical blocks + inward bar) + brake-only inner blocks
  for (var ts = -1; ts <= 1; ts += 2) {
    tailPart('tail', new THREE.BoxGeometry(0.125, 0.140, 0.020), ts * 0.722, 1.148, 0.008);
    tailPart('tail', new THREE.BoxGeometry(0.200, 0.036, 0.020), ts * 0.575, 1.150, 0.008);
    tailPart('brake', new THREE.BoxGeometry(0.082, 0.072, 0.014), ts * 0.724, 1.150, 0.014);
    tailPart('reverse', new THREE.BoxGeometry(0.105, 0.026, 0.012), ts * 0.585, 1.040, 0.012);
    // round 11: amber turn-signal strip above each outer tail cluster
    tailPart(ts < 0 ? 'amberL' : 'amberR', new THREE.BoxGeometry(0.140, 0.032, 0.016), ts * 0.722, 1.240, 0.010);
    // bumper reflectors
    addPart('tail', new THREE.BoxGeometry(0.150, 0.022, 0.012), partMatrix(ts * 0.610, 0.545, 2.300, 0.1, ts * -0.25, 0));
  }
  // slim gloss tailgate garnish / handle strip under the lamp bar
  tailPart('gloss', new THREE.BoxGeometry(0.86, 0.022, 0.016), 0, 1.068, 0.006);
  // rear license plate + recess frame + plate lamps
  var rPlY = 0.800, rPlZ = tailSurfZ(rPlY);
  parts.seam.push({ geo: new THREE.BoxGeometry(0.590, 0.165, 0.022), m: partMatrix(0, rPlY, rPlZ + 0.006, tailTilt(rPlY), 0, 0) });
  addPart('trim', new THREE.BoxGeometry(0.550, 0.130, 0.016), partMatrix(0, rPlY, rPlZ + 0.016, tailTilt(rPlY), 0, 0));
  var plateR = new THREE.Mesh(new THREE.PlaneGeometry(0.520, 0.115), matPlate);
  plateR.position.set(0, rPlY, rPlZ + 0.028); plateR.rotation.x = tailTilt(rPlY); bodyG.add(plateR);
  addPart('plateLamp', new THREE.BoxGeometry(0.052, 0.012, 0.012), partMatrix(-0.17, 0.882, rPlZ + 0.010, tailTilt(0.882), 0, 0));
  addPart('plateLamp', new THREE.BoxGeometry(0.052, 0.012, 0.012), partMatrix(0.17, 0.882, rPlZ + 0.010, tailTilt(0.882), 0, 0));
  // rear wiper arm on the hatch glass
  addPart('gloss', new THREE.BoxGeometry(0.40, 0.016, 0.020), partMatrix(0.06, 1.470, 1.688, -0.76, 0, 0.30));
  addPart('gloss', new THREE.BoxGeometry(0.055, 0.030, 0.030), partMatrix(0.06, 1.400, 1.760, -0.76, 0, 0));
  // rear bumper: black diffuser fins, silver skid plate, twin chrome exhaust tips
  addPart('trim', new THREE.BoxGeometry(1.10, 0.070, 0.045), partMatrix(0, 0.318, 2.255));
  for (var df = -1; df <= 1; df += 2) { addPart('trim', new THREE.BoxGeometry(0.035, 0.085, 0.060), partMatrix(df * 0.24, 0.318, 2.275)); }
  addPart('silver', new THREE.BoxGeometry(0.680, 0.062, 0.045), partMatrix(0, 0.412, 2.296));
  var tipG = new THREE.CylinderGeometry(0.036, 0.040, 0.10, 10); tipG.rotateX(Math.PI / 2);
  addPart('chrome', tipG, partMatrix(-0.505, 0.420, 2.302, 0, 0, 0, 1.35, 0.72, 1));
  addPart('chrome', tipG, partMatrix(0.505, 0.420, 2.302, 0, 0, 0, 1.35, 0.72, 1));

  /* ================= 9. INTERIOR SILHOUETTE (seen dimly through the tinted glass) ================= */
  addPart('interior', new THREE.BoxGeometry(1.46, 0.07, 0.42), partMatrix(0, 1.055, -0.70, 0.10, 0, 0));      // dash top
  addPart('interior', new THREE.BoxGeometry(1.30, 0.05, 0.30), partMatrix(0, 1.095, 1.42));                      // parcel shelf
  var ringSW = new THREE.TorusGeometry(0.155, 0.019, 6, 16); ringSW.rotateX(1.05);
  addPart('interior', ringSW, partMatrix(-0.345, 1.145, -0.545));
  for (var si = 0; si < 2; si++) {
    var sx = si === 0 ? -0.36 : 0.36;
    addPart('interior', new THREE.BoxGeometry(0.42, 0.42, 0.10), partMatrix(sx, 1.215, -0.02, 0.20, 0, 0));     // front seat backs
    addPart('interior', new THREE.BoxGeometry(0.20, 0.13, 0.09), partMatrix(sx, 1.425, 0.055, 0.12, 0, 0));     // front headrests
    addPart('interior', new THREE.BoxGeometry(0.20, 0.12, 0.08), partMatrix(si === 0 ? -0.42 : 0.42, 1.375, 0.83, -0.10, 0, 0));
  }
  addPart('interior', new THREE.BoxGeometry(1.18, 0.40, 0.10), partMatrix(0, 1.170, 0.80, -0.10, 0, 0));         // rear bench back
  addPart('interior', new THREE.BoxGeometry(0.20, 0.12, 0.08), partMatrix(0, 1.375, 0.83, -0.10, 0, 0));

  /* ================= 10. WHEELS: lathe tire + two-tone machined 5-spoke rim + rotor / caliper ================= */
  var tirePts = [];
  var tireProf = [[0.242, -0.112], [0.285, -0.121], [0.332, -0.117], [0.352, -0.098], [0.358, -0.060], [0.360, 0.0], [0.358, 0.060], [0.352, 0.098], [0.332, 0.117], [0.285, 0.121], [0.242, 0.112]];
  for (var tp = 0; tp < tireProf.length; tp++) { tirePts.push(new THREE.Vector2(tireProf[tp][0], tireProf[tp][1])); }
  var tireG = new THREE.LatheGeometry(tirePts, 26);
  tireG.rotateZ(-Math.PI / 2);           // lathe axis Y -> wheel axle X (outer bead at +X)
  // inner dark rim (barrel + back disc + center cap + lug nuts + caliper)
  var matWheelDark = new THREE.MeshStandardMaterial({ color: 0x1b1d21, metalness: 0.45, roughness: 0.48, side: THREE.DoubleSide });
  var matWheelSilver = new THREE.MeshStandardMaterial({ color: 0xd2d7dd, metalness: 0.86, roughness: 0.22, envMapIntensity: 1.25 });
  var barrelG = new THREE.CylinderGeometry(0.234, 0.234, 0.19, 24, 1, true); barrelG.rotateZ(-Math.PI / 2);
  var backDiscG = new THREE.CircleGeometry(0.236, 20); backDiscG.rotateY(Math.PI / 2);     // faces +X
  var hubCapG = new THREE.CylinderGeometry(0.034, 0.034, 0.03, 12); hubCapG.rotateZ(-Math.PI / 2);
  var lugG = new THREE.CylinderGeometry(0.011, 0.011, 0.022, 6); lugG.rotateZ(-Math.PI / 2);
  var calG = new THREE.BoxGeometry(0.055, 0.10, 0.15);
  var darkParts = [];
  darkParts.push({ geo: barrelG, m: partMatrix(0.006, 0, 0) });
  darkParts.push({ geo: backDiscG, m: partMatrix(0.006, 0, 0) });
  darkParts.push({ geo: hubCapG, m: partMatrix(0.112, 0, 0) });
  for (var lg = 0; lg < 5; lg++) {
    var la = lg * Math.PI * 2 / 5 + 0.3;
    darkParts.push({ geo: lugG, m: partMatrix(0.108, Math.cos(la) * 0.085, Math.sin(la) * 0.085) });
  }
  darkParts.push({ geo: calG, m: partMatrix(0.010, 0.115, -0.115, 0.74, 0, 0) });
  // bright machined parts: outer lip, 5 swept spokes, hub, brake rotor
  var lipG = new THREE.TorusGeometry(0.227, 0.016, 6, 26); lipG.rotateY(Math.PI / 2);
  var spokeShape = new THREE.Shape();
  spokeShape.moveTo(0.050, -0.030); spokeShape.lineTo(0.050, 0.028); spokeShape.lineTo(0.232, 0.090); spokeShape.lineTo(0.232, 0.026);
  spokeShape.lineTo(0.150, -0.004); spokeShape.lineTo(0.150, -0.022); spokeShape.closePath();
  var spokeG = new THREE.ExtrudeGeometry(spokeShape, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 1, steps: 1, curveSegments: 1 });
  spokeG.translate(0, 0, -0.011);
  spokeG.rotateY(Math.PI / 2);           // shape plane XY -> wheel face plane (radial along Z, extrusion along X)
  var hubG = new THREE.CylinderGeometry(0.064, 0.070, 0.045, 16); hubG.rotateZ(-Math.PI / 2);
  var rimRingG = new THREE.CylinderGeometry(0.088, 0.088, 0.012, 16); rimRingG.rotateZ(-Math.PI / 2);
  var brakeG = new THREE.CylinderGeometry(0.188, 0.188, 0.014, 22); brakeG.rotateZ(-Math.PI / 2);
  var silverParts = [];
  silverParts.push({ geo: lipG, m: partMatrix(0.106, 0, 0) });
  for (var ksp = 0; ksp < 5; ksp++) { silverParts.push({ geo: spokeG, m: partMatrix(0.094, 0, 0, ksp * Math.PI * 2 / 5, 0, 0) }); }
  silverParts.push({ geo: hubG, m: partMatrix(0.086, 0, 0) });
  silverParts.push({ geo: rimRingG, m: partMatrix(0.112, 0, 0) });
  silverParts.push({ geo: brakeG, m: partMatrix(0.020, 0, 0) });
  var silverWheelG = mergeParts(silverParts);
  var darkWheelG = mergeParts(darkParts);
  var wheels = [];
  function addWheel(x, z, steer, side) {
    var pivot = new THREE.Group(); pivot.position.set(x, 0.36, z);
    var spin = new THREE.Group(); pivot.add(spin);
    var orient = new THREE.Group(); orient.rotation.y = side < 0 ? Math.PI : 0; spin.add(orient);
    var tire = new THREE.Mesh(tireG, matTire); tire.castShadow = true; orient.add(tire);
    orient.add(new THREE.Mesh(silverWheelG, matWheelSilver));
    orient.add(new THREE.Mesh(darkWheelG, matWheelDark));
    carG.add(pivot);
    wheels.push({ pivot: pivot, spin: spin, steer: steer });
  }
  addWheel(-0.80, -1.42, true, -1); addWheel(0.80, -1.42, true, 1);
  addWheel(-0.80, 1.36, false, -1); addWheel(0.80, 1.36, false, 1);

  /* ================= 11. GROUNDED CONTACT SHADOW DECAL ================= */
  var shadowMat = new THREE.MeshBasicMaterial({ map: texSuvShadow(), transparent: true, opacity: 0.95, depthWrite: false, color: 0xffffff });
  var shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.20, 5.60), shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.set(0, 0.105, 0.02);
  shadowMesh.renderOrder = 2;
  carG.add(shadowMesh);

  /* ================= 12. MERGE BODY PARTS BY MATERIAL -> ~15 DRAW CALLS ================= */
  var matFor = { paint: matBody, glass: matGlass, gloss: matGloss, trim: matTrim, silver: matSilver, chrome: matChrome, led: matLED, tail: matTail, brake: matBrake, reverse: matReverse, plateLamp: matPlateLamp, seam: matSeam, mirror: matMirror, interior: matInterior, amberL: matAmberL, amberR: matAmberR };
  var castBags = { paint: 1, glass: 0, trim: 1, gloss: 0, silver: 1, chrome: 0, led: 0, tail: 0, brake: 0, reverse: 0, plateLamp: 0, seam: 0, mirror: 0, interior: 0, amberL: 0, amberR: 0 };
  for (var bagKey in parts) {
    if (!parts[bagKey].length) { continue; }
    var merged = new THREE.Mesh(mergeParts(parts[bagKey]), matFor[bagKey]);
    merged.castShadow = !!castBags[bagKey];
    merged.receiveShadow = false;
    bodyG.add(merged);
  }

  /* ================= 13. HEADLIGHT SPOTLIGHTS + GLOW SPRITES + VOLUMETRIC CONES ================= */
  A3.headSpots = []; A3.headGlow = []; A3.cones = [];
  var coneTex = texCone();
  for (var hs2 = -1; hs2 <= 1; hs2 += 2) {
    var sl = new THREE.SpotLight(0xfff0d0, 0, 60, 0.40, 0.9, 1.5);
    sl.position.set(hs2 * 0.69, 0.835, -2.26);
    sl.target.position.set(hs2 * 0.9, 0.05, -24);
    carG.add(sl); carG.add(sl.target);
    A3.headSpots.push(sl);
    var gm = new THREE.SpriteMaterial({ map: texGlow(), color: 0xfff2cc, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7, fog: false });
    gm.toneMapped = false;
    var gs = new THREE.Sprite(gm); gs.position.set(hs2 * 0.705, 0.845, -2.345); gs.scale.set(0.40, 0.24, 1); gs.visible = false;
    carG.add(gs); A3.headGlow.push(gs);
    var cg = new THREE.ConeGeometry(2.6, 14, 16, 1, true);
    cg.translate(0, -7, 0); cg.rotateX(Math.PI / 2);
    var cm = makeHeadConeMaterial();
    var cone = new THREE.Mesh(cg, cm);
    cone.position.set(hs2 * 0.67, 0.835, -2.27);
    cone.rotation.x = -0.045;
    cone.visible = false; cone.renderOrder = 15; cone.userData.cone = true; cone.castShadow = false;
    carG.add(cone); A3.cones.push(cone);
  }

  // exterior meshes hidden while the cockpit view looks out from the driver's seat (the DOM dashboard replaces them)
  A3.carExt = [];
  for (var ci = 0; ci < carG.children.length; ci++) {
    var ch = carG.children[ci];
    if (ch.userData && ch.userData.cone) { continue; }
    if (ch.isMesh || ch.type === 'Group') { A3.carExt.push(ch); }
  }
  scene.add(carG);
  A3.carG = carG; A3.bodyG = bodyG; A3.wheels = wheels;
  A3.carDyn = { r: 0, p: 0 };
  return carG;
}
/* ---------- ROUND 10: the graphite-silver sedan (4.76 x 1.84 x 1.44 m, no logos) ----------
   Lower three-box saloon: long sculpted hood, raked windshield (roof peak 1.44 m), sloped C-pillar into a
   short trunk deck, full-width LED tail bar, slim LED headlamps, 5-spoke machined alloys, clearcoat PBR paint.
   Shares the exact S.car.steer / front-wheel / cockpit steering-wheel sync with the SUV (both read S.car). */
var SED_WB = 2.80;
var SD_HW = [[-2.400, 0.690], [-2.392, 0.760], [-2.372, 0.820], [-2.335, 0.860], [-2.270, 0.882], [-2.160, 0.895], [-2.020, 0.902], [-1.780, 0.905], [-1.440, 0.903], [-1.080, 0.897], [-0.880, 0.895], [0.000, 0.898], [0.450, 0.900], [0.860, 0.904], [1.100, 0.907], [1.360, 0.908], [1.600, 0.904], [1.840, 0.896], [2.040, 0.884], [2.190, 0.866], [2.290, 0.834], [2.360, 0.760]];
var SD_WT = [[-2.400, 0.610], [-2.392, 0.685], [-2.372, 0.750], [-2.335, 0.790], [-2.270, 0.815], [-2.160, 0.832], [-2.020, 0.844], [-1.780, 0.855], [-1.440, 0.862], [-1.080, 0.868], [-0.880, 0.871], [0.000, 0.876], [0.450, 0.877], [0.860, 0.878], [1.100, 0.878], [1.360, 0.876], [1.600, 0.870], [1.840, 0.856], [2.040, 0.834], [2.190, 0.806], [2.290, 0.766], [2.360, 0.700]];
var SD_YB = [[-2.400, 0.33], [-2.360, 0.29], [-2.280, 0.25], [-2.120, 0.225], [-1.900, 0.215], [-0.900, 0.215], [0.900, 0.220], [1.800, 0.230], [2.100, 0.245], [2.260, 0.265], [2.340, 0.31], [2.360, 0.36]];
var SD_YW = [[-2.400, 0.55], [-2.360, 0.57], [-2.280, 0.60], [-2.160, 0.625], [-2.020, 0.645], [-1.780, 0.67], [-1.440, 0.69], [-1.080, 0.71], [-0.880, 0.72], [-0.300, 0.745], [0.450, 0.765], [0.860, 0.78], [1.100, 0.79], [1.360, 0.80], [1.600, 0.805], [1.840, 0.80], [2.040, 0.78], [2.190, 0.74], [2.290, 0.67], [2.360, 0.56]];
var SD_YE = [[-2.400, 0.700], [-2.392, 0.730], [-2.372, 0.755], [-2.335, 0.775], [-2.270, 0.795], [-2.160, 0.812], [-2.020, 0.832], [-1.780, 0.865], [-1.440, 0.898], [-1.080, 0.920], [-0.880, 0.930], [-0.400, 0.940], [0.150, 0.948], [0.700, 0.955], [1.100, 0.965], [1.360, 0.970], [1.520, 0.955], [1.640, 0.942], [1.840, 0.936], [2.040, 0.926], [2.190, 0.900], [2.290, 0.850], [2.360, 0.760]];
var SD_YC = [[-2.400, 0.720], [-2.392, 0.755], [-2.372, 0.782], [-2.335, 0.802], [-2.270, 0.822], [-2.160, 0.840], [-2.020, 0.862], [-1.780, 0.900], [-1.440, 0.940], [-1.080, 0.962], [-0.880, 0.972], [-0.400, 0.982], [0.150, 0.987], [0.700, 0.992], [1.100, 1.000], [1.360, 1.005], [1.520, 0.990], [1.640, 0.978], [1.840, 0.972], [2.040, 0.962], [2.190, 0.935], [2.290, 0.885], [2.360, 0.790]];
var SD_GH_YT = [[-0.920, 0.928], [-0.880, 0.965], [-0.800, 1.030], [-0.680, 1.140], [-0.560, 1.250], [-0.440, 1.340], [-0.330, 1.398], [-0.230, 1.424], [-0.100, 1.437], [0.100, 1.443], [0.300, 1.442], [0.450, 1.432], [0.580, 1.408], [0.720, 1.360], [0.880, 1.290], [1.040, 1.200], [1.200, 1.120], [1.340, 1.062], [1.460, 1.022], [1.560, 0.998], [1.660, 0.984]];
var SD_GH_WT = [[-0.920, 0.800], [-0.880, 0.780], [-0.800, 0.735], [-0.680, 0.695], [-0.560, 0.665], [-0.440, 0.640], [-0.330, 0.624], [-0.230, 0.615], [-0.100, 0.610], [0.100, 0.609], [0.300, 0.609], [0.450, 0.614], [0.580, 0.624], [0.720, 0.642], [0.880, 0.668], [1.040, 0.700], [1.200, 0.735], [1.340, 0.762], [1.460, 0.782], [1.560, 0.796], [1.660, 0.812]];
var SD_GH_WB = [[-0.920, 0.866], [-0.880, 0.864], [-0.800, 0.860], [-0.680, 0.856], [-0.560, 0.853], [-0.440, 0.852], [-0.330, 0.853], [-0.230, 0.855], [-0.100, 0.858], [0.100, 0.862], [0.300, 0.867], [0.450, 0.870], [0.580, 0.872], [0.720, 0.874], [0.880, 0.877], [1.040, 0.879], [1.200, 0.880], [1.340, 0.877], [1.460, 0.872], [1.560, 0.864], [1.660, 0.850]];
var SD_GH_CR = [[-0.920, 0.004], [-0.440, 0.016], [-0.230, 0.024], [0.100, 0.028], [0.450, 0.026], [0.880, 0.020], [1.200, 0.014], [1.660, 0.008]];
function sdArchY(z) {
  var best = -1;
  for (var k = 0; k < 2; k++) {
    var zw = k === 0 ? -1.44 : 1.36, dz = z - zw;
    if (Math.abs(dz) < 0.44) {
      var y = 0.30 + 0.42 * Math.sqrt(Math.max(0, 1 - (dz * dz) / (0.44 * 0.44)));
      if (y > best) { best = y; }
    }
  }
  return best;
}
function sdBodySideX(z, y) {
  var hw = keyAt(z, SD_HW), wt = keyAt(z, SD_WT), yw = keyAt(z, SD_YW), yE = keyAt(z, SD_YE), yb = keyAt(z, SD_YB);
  if (y <= yw) { var t = clamp((y - yb) / Math.max(0.05, yw - yb), 0, 1); return hw * keyAt(t, SIDE_LOW_T); }
  var t2 = clamp((y - yw) / Math.max(0.05, yE - yw), 0, 1);
  var f = keyAt(t2, SIDE_UP_T);
  return (t2 > 0.94) ? (hw * 0.992 + (wt - hw * 0.992) * ((t2 - 0.94) / 0.06) * 0.9) : hw * f;
}
function sdGhSideX(z, y, extra) {
  var yT = keyAt(z, SD_GH_YT), wT = keyAt(z, SD_GH_WT), wB = keyAt(z, SD_GH_WB), yB = keyAt(z, SD_YE) - 0.035;
  var t = clamp((y - yB) / Math.max(0.05, yT - yB), 0, 1);
  return wB + (wT - wB) * t + Math.sin(t * Math.PI) * 0.012 + (extra || 0);
}
function sdRoofYAt(z, x) {
  var yt = keyAt(z, SD_GH_YT), wt = keyAt(z, SD_GH_WT), cr = keyAt(z, SD_GH_CR);
  var f = Math.min(1, Math.abs(x) / wt);
  return yt + cr - cr * Math.pow(f, 1.8);
}

function buildCarSedan(scene) {
  var carG = new THREE.Group();
  carG.rotation.order = 'YXZ';
  var bodyG = new THREE.Group();
  carG.add(bodyG);

  // ---- ROUND 10 sedan materials: graphite-silver metallic clearcoat ----
  var matBody = new THREE.MeshPhysicalMaterial({ color: 0x8794a2, metalness: 0.62, roughness: 0.24, clearcoat: 1.0, clearcoatRoughness: 0.06, envMapIntensity: 1.3 });
  var matGlass = new THREE.MeshPhysicalMaterial({ color: 0x101a24, roughness: 0.05, metalness: 0.10, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.5, transparent: true, opacity: 0.88, depthWrite: false });
  var matTrim = new THREE.MeshStandardMaterial({ color: 0x1b1e22, metalness: 0.08, roughness: 0.72 });
  var matGloss = new THREE.MeshStandardMaterial({ color: 0x0b0c0f, metalness: 0.38, roughness: 0.18, envMapIntensity: 1.2, side: THREE.DoubleSide });
  var matSilver = new THREE.MeshStandardMaterial({ color: 0xd6dbe1, metalness: 0.86, roughness: 0.24, envMapIntensity: 1.3 });
  var matChrome = new THREE.MeshStandardMaterial({ color: 0xc3c9d0, metalness: 0.92, roughness: 0.18, envMapIntensity: 1.2 });
  var matTire = new THREE.MeshStandardMaterial({ map: texSuvTire(), color: 0xffffff, roughness: 0.92, metalness: 0.0 });
  var matLED = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e2, emissiveIntensity: 0.55, roughness: 0.3 });
  var matTail = new THREE.MeshStandardMaterial({ color: 0x3e0709, emissive: 0xe00d0c, emissiveIntensity: 0.42, roughness: 0.26, metalness: 0.1 });
  var matBrake = new THREE.MeshStandardMaterial({ color: 0x3e0709, emissive: 0xff1a12, emissiveIntensity: 0.08, roughness: 0.26, metalness: 0.1 });
  var matReverse = new THREE.MeshStandardMaterial({ color: 0xe8eaee, emissive: 0xffffff, emissiveIntensity: 0.0, roughness: 0.3 });
  var matPlateLamp = new THREE.MeshStandardMaterial({ color: 0xfff2d8, emissive: 0xffe2b0, emissiveIntensity: 0.0, roughness: 0.4 });
  var matGrille = new THREE.MeshStandardMaterial({ map: texSuvGrille(), color: 0x8f949c, roughness: 0.30, metalness: 0.65, envMapIntensity: 1.1 });
  var matPlate = new THREE.MeshStandardMaterial({ map: texSuvPlate(), color: 0xffffff, roughness: 0.55, metalness: 0.05 });
  var matSeam = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.65, metalness: 0.15 });
  var matMirror = new THREE.MeshStandardMaterial({ color: 0x2a3646, roughness: 0.04, metalness: 0.95, envMapIntensity: 1.6 });
  var matInterior = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.95, metalness: 0.0 });
  // round 11: amber turn-signal / hazard lamps (left & right independent)
  var matAmberL = new THREE.MeshStandardMaterial({ color: 0x4a2600, emissive: 0xff6200, emissiveIntensity: 0.02, roughness: 0.30 });
  var matAmberR = new THREE.MeshStandardMaterial({ color: 0x4a2600, emissive: 0xff6200, emissiveIntensity: 0.02, roughness: 0.30 });
  var mats = { body: matBody, glass: matGlass, led: matLED, tail: matTail, brake: matBrake, reverse: matReverse, plateLamp: matPlateLamp, silver: matSilver, trim: matTrim, amberL: matAmberL, amberR: matAmberR };
  A3.sedMats = mats;

  var parts = { paint: [], glass: [], gloss: [], trim: [], silver: [], chrome: [], led: [], tail: [], brake: [], reverse: [], plateLamp: [], seam: [], mirror: [], interior: [], amberL: [], amberR: [] };
  function addPart(bag, geo, m) { parts[bag].push({ geo: geo, m: m || null }); }
  function capRing(gb, ring, zc, dirZ) {
    var mx = 0, my = 0, n = ring.length;
    for (var c = 0; c < n; c++) { mx += ring[c][0]; my += ring[c][1]; }
    mx /= n; my /= n;
    var ci = gb.v(mx, my, zc), base = gb.p.length / 3;
    for (var c2 = 0; c2 < n; c2++) { gb.v(ring[c2][0], ring[c2][1], ring[c2][2]); }
    for (var c3 = 0; c3 < n; c3++) {
      var n3 = (c3 + 1) % n;
      if (dirZ > 0) { gb.i.push(ci, base + c3, base + n3); } else { gb.i.push(ci, base + n3, base + c3); }
    }
  }

  /* ================= 1. BODY SHELL (three-box saloon loft) ================= */
  function bodyRing(z) {
    var hw = keyAt(z, SD_HW), wt = keyAt(z, SD_WT), yw = keyAt(z, SD_YW), yE = keyAt(z, SD_YE), yC = keyAt(z, SD_YC);
    var yb = keyAt(z, SD_YB), ya = sdArchY(z);
    if (ya > yb) { yb = ya; }
    var sideH = Math.max(0.05, yw - yb);
    var half = [];
    half.push([0, yb]);
    half.push([hw * 0.55, yb]);
    half.push([hw * 0.84, yb]);
    half.push([hw * 0.93, yb + sideH * 0.22]);
    half.push([hw * 0.972, yb + sideH * 0.55]);
    half.push([hw * 0.995, yb + sideH * 0.82]);
    half.push([hw, yw]);
    half.push([hw * 0.992, yw + (yE - yw) * 0.50]);
    half.push([wt + 0.012, yE - 0.020]);
    half.push([wt, yE]);
    half.push([wt, yE]);
    half.push([wt * 0.95, yE + 0.012]);
    half.push([wt * 0.72, yC - (yC - yE) * Math.pow(0.72, 2.2)]);
    half.push([wt * 0.36, yC - (yC - yE) * Math.pow(0.36, 2.2)]);
    half.push([0, yC]);
    var ring = [];
    for (var a = 0; a < half.length; a++) { ring.push([half[a][0], half[a][1], z]); }
    for (var b = half.length - 2; b >= 1; b--) { ring.push([-half[b][0], half[b][1], z]); }
    return ring;
  }
  var bodyZs = [-2.400, -2.392, -2.372, -2.335, -2.280, -2.200, -2.050];
  for (var az = 0; az <= 12; az++) { bodyZs.push(-1.44 + 0.44 * Math.cos(az * Math.PI / 12)); }
  bodyZs.push(-0.940, -0.820, -0.600, -0.300, 0.000, 0.300, 0.600, 0.860);
  for (var az2 = 0; az2 <= 12; az2++) { bodyZs.push(1.36 + 0.44 * Math.cos(az2 * Math.PI / 12)); }
  bodyZs.push(1.900, 2.020, 2.100, 2.160, 2.220, 2.280, 2.320, 2.345, 2.360);
  bodyZs.sort(function (q1, q2) { return q1 - q2; });
  var bzU = [];
  for (var bzi = 0; bzi < bodyZs.length; bzi++) { if (!bzU.length || bodyZs[bzi] - bzU[bzU.length - 1] > 0.006) { bzU.push(bodyZs[bzi]); } }
  var stRings = [], gBody = new GBuf();
  for (var bi2 = 0; bi2 < bzU.length; bi2++) { stRings.push(bodyRing(bzU[bi2])); }
  var RING_M = stRings[0].length;
  for (var bj = 0; bj < stRings.length; bj++) { for (var bk = 0; bk < RING_M; bk++) { var bp = stRings[bj][bk]; gBody.v(bp[0], bp[1], bp[2]); } }
  for (var bj2 = 0; bj2 < stRings.length - 1; bj2++) {
    for (var bk2 = 0; bk2 < RING_M; bk2++) {
      var b3 = (bk2 + 1) % RING_M;
      gBody.q(bj2 * RING_M + bk2, bj2 * RING_M + b3, (bj2 + 1) * RING_M + b3, (bj2 + 1) * RING_M + bk2);
    }
  }
  capRing(gBody, stRings[0], bzU[0], -1);
  capRing(gBody, stRings[stRings.length - 1], bzU[bzU.length - 1], 1);
  addPart('paint', gBody.geo());

  /* ================= 2. GREENHOUSE (windshield / roof / rear window / C pillar) ================= */
  var ghZs = [-0.920, -0.880, -0.800, -0.680, -0.560, -0.440, -0.330, -0.230, -0.100, 0.100, 0.300, 0.450, 0.580, 0.720, 0.880, 1.040, 1.200, 1.340, 1.460, 1.560, 1.660];
  function ghRing(z) {
    var yt = keyAt(z, SD_GH_YT), wt = keyAt(z, SD_GH_WT), wb = keyAt(z, SD_GH_WB), cr = keyAt(z, SD_GH_CR);
    var yb = keyAt(z, SD_YE) - 0.035, yc = yt + cr;
    var half = [];
    half.push([0, yb]);
    half.push([wb * 0.55, yb]);
    half.push([wb, yb]);
    half.push([(wb + wt) * 0.5 + 0.012, (yb + yt) * 0.5]);
    half.push([wt, yt]);
    half.push([wt * 0.93, yt + cr * 0.07]);
    half.push([wt * 0.66, yc - cr * Math.pow(0.66, 1.8)]);
    half.push([wt * 0.33, yc - cr * Math.pow(0.33, 1.8)]);
    half.push([0, yc]);
    var ring = [];
    for (var a = 0; a < half.length; a++) { ring.push([half[a][0], half[a][1], z]); }
    for (var b = half.length - 2; b >= 1; b--) { ring.push([-half[b][0], half[b][1], z]); }
    return ring;
  }
  var ghRings = [];
  for (var gi = 0; gi < ghZs.length; gi++) { ghRings.push(ghRing(ghZs[gi])); }
  var GM = ghRings[0].length;   // 16
  var gGlass = new GBuf(), gGhPaint = new GBuf();
  function emitGh(gb) { for (var j = 0; j < ghRings.length; j++) { for (var i = 0; i < GM; i++) { var p = ghRings[j][i]; gb.v(p[0], p[1], p[2]); } } }
  emitGh(gGlass); emitGh(gGhPaint);
  for (var gj = 0; gj < ghRings.length - 1; gj++) {
    var zmid = (ghZs[gj] + ghZs[gj + 1]) * 0.5;
    for (var gk = 0; gk < GM; gk++) {
      var g4 = (gk + 1) % GM;
      var isSide = (gk === 2 || gk === 3 || gk === 12 || gk === 13);
      var isTop = (gk >= 4 && gk <= 11);
      if (!isSide && !isTop) { continue; }
      var gbag;
      if (isSide) { gbag = (zmid < 1.12) ? gGlass : gGhPaint; }                  // side windows | painted C pillar
      else { gbag = (zmid < -0.28 || zmid > 0.48) ? gGlass : gGhPaint; }          // windshield & rear window | painted roof
      gbag.q(gj * GM + gk, gj * GM + g4, (gj + 1) * GM + g4, (gj + 1) * GM + gk);
    }
  }
  addPart('glass', gGlass.geo());
  addPart('paint', gGhPaint.geo());

  /* greenhouse side overlays: A/B pillars, beltline chrome seal */
  function sideBand(bag, sgn, pts, hw, extra) {
    for (var s = 0; s < pts.length - 1; s++) {
      var z0 = pts[s][0], y0 = pts[s][1], z1 = pts[s + 1][0], y1 = pts[s + 1][1];
      var dz = z1 - z0, dy = y1 - y0, ln = Math.hypot(dz, dy) || 1;
      var pz = -dy / ln * hw, py = dz / ln * hw;
      var ax = sgn * sdGhSideX(z0, y0, extra), bx = sgn * sdGhSideX(z1, y1, extra);
      quadFacing(bag, [ax, y0 - py, z0 - pz], [ax, y0 + py, z0 + pz], [bx, y1 + py, z1 + pz], [bx, y1 - py, z1 - pz], sgn, 0, 0);
    }
  }
  var gSidePaint = new GBuf(), gSideGloss = new GBuf(), gSideChrome = new GBuf();
  for (var sgn = -1; sgn <= 1; sgn += 2) {
    // A pillar (body colour) along the raked windshield edge
    sideBand(gSidePaint, sgn, [[-0.875, 0.945], [-0.590, 1.195], [-0.290, 1.418]], 0.040, 0.015);
    // B pillar (gloss black)
    sideBand(gSideGloss, sgn, [[0.252, 0.935], [0.258, 1.170], [0.264, 1.437]], 0.034, 0.016);
    // rear door divider (gloss black)
    sideBand(gSideGloss, sgn, [[1.060, 0.945], [1.064, 1.170], [1.068, 1.330]], 0.020, 0.015);
    // chrome beltline window surround
    sideBand(gSideChrome, sgn, [[-0.885, 0.935], [0.000, 0.953], [0.700, 0.962], [1.120, 0.972], [1.330, 0.962]], 0.012, 0.016);
  }
  addPart('paint', gSidePaint.geo());
  addPart('gloss', gSideGloss.geo());
  addPart('chrome', gSideChrome.geo());

  /* ================= 3. ROOF: shark-fin antenna, high-mount stop lamp, trunk lip ================= */
  var finG = extrudeProfile([[0.720, 1.448], [0.880, 1.420], [0.836, 1.492], [0.790, 1.492]], 0.034, 0.010);
  addPart('gloss', finG, partMatrix(0, 0, 0));
  addPart('brake', new THREE.BoxGeometry(0.30, 0.012, 0.020), partMatrix(0, 1.402, 0.588, -0.52, 0, 0));
  // trunk-lid lip spoiler
  addPart('paint', new THREE.BoxGeometry(1.30, 0.026, 0.13), partMatrix(0, 0.992, 1.690, 0.10, 0, 0));
  addPart('gloss', new THREE.BoxGeometry(1.24, 0.010, 0.10), partMatrix(0, 0.974, 1.700, 0.10, 0, 0));

  /* ================= 4. WHEEL ARCHES, WELL LINERS, ROCKER, SHUT LINES, HANDLES, MIRRORS ================= */
  function xSideAt(y) { return keyAt(y, [[0.24, 0.855], [0.42, 0.888], [0.58, 0.905], [0.70, 0.910], [0.78, 0.903], [0.82, 0.895]]); }
  var archGeos = [];
  for (var ws = -1; ws <= 1; ws += 2) {
    for (var wa = 0; wa < 2; wa++) {
      var zw = wa === 0 ? -1.44 : 1.36;
      var gArch = new GBuf();
      var NF = 16;
      function archPt(phi, rr, xoff) {
        var z = zw + 0.44 * rr * Math.cos(phi), y = 0.30 + 0.42 * rr * Math.sin(phi);
        return [ws * (xSideAt(Math.min(0.82, y)) + xoff), y, z];
      }
      var sec = [[0.985, 0.002], [1.00, 0.022], [1.10, 0.026], [1.165, 0.010]];
      for (var fi = 0; fi <= NF; fi++) {
        var phi = Math.PI * fi / NF;
        for (var sk = 0; sk < sec.length; sk++) { var pt = archPt(phi, sec[sk][0], sec[sk][1]); gArch.v(pt[0], pt[1], pt[2]); }
      }
      var SN = sec.length;
      for (var fi2 = 0; fi2 < NF; fi2++) {
        for (var sk2 = 0; sk2 < SN - 1; sk2++) {
          var qa = fi2 * SN + sk2, qb = fi2 * SN + sk2 + 1, qc = (fi2 + 1) * SN + sk2 + 1, qd = (fi2 + 1) * SN + sk2;
          var mid = Math.PI * (fi2 + 0.5) / NF;
          var nX = ws * 1.0, nY = Math.sin(mid) * 0.9, nZ = Math.cos(mid) * 0.9;
          var A = [gArch.p[qa * 3], gArch.p[qa * 3 + 1], gArch.p[qa * 3 + 2]];
          var B = [gArch.p[qb * 3], gArch.p[qb * 3 + 1], gArch.p[qb * 3 + 2]];
          var C = [gArch.p[qc * 3], gArch.p[qc * 3 + 1], gArch.p[qc * 3 + 2]];
          var D = [gArch.p[qd * 3], gArch.p[qd * 3 + 1], gArch.p[qd * 3 + 2]];
          var ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
          var nx0 = uy * vz - uz * vy, ny0 = uz * vx - ux * vz, nz0 = ux * vy - uy * vx;
          if (nx0 * nX + ny0 * nY + nz0 * nZ >= 0) { gArch.q(qa, qb, qc, qd); } else { gArch.q(qa, qd, qc, qb); }
        }
      }
      archGeos.push(gArch.geo());
      // dark wheel-well liner
      var gWell = new GBuf();
      for (var wi = 0; wi <= 12; wi++) {
        var wp = Math.PI * wi / 12;
        var wz = zw + 0.420 * Math.cos(wp), wy = 0.305 + 0.415 * Math.sin(wp);
        gWell.v(ws * 0.62, wy, wz); gWell.v(ws * 0.905, wy, wz);
      }
      for (var wi2 = 0; wi2 < 12; wi2++) {
        var q1 = wi2 * 2, q2 = q1 + 1, q3 = q1 + 3, q4 = q1 + 2;
        var wm = Math.PI * (wi2 + 0.5) / 12;
        var wA = [gWell.p[q1 * 3], gWell.p[q1 * 3 + 1], gWell.p[q1 * 3 + 2]], wB = [gWell.p[q2 * 3], gWell.p[q2 * 3 + 1], gWell.p[q2 * 3 + 2]];
        var wC = [gWell.p[q3 * 3], gWell.p[q3 * 3 + 1], gWell.p[q3 * 3 + 2]], wD = [gWell.p[q4 * 3], gWell.p[q4 * 3 + 1], gWell.p[q4 * 3 + 2]];
        var wnx = -ws * 0.4, wny = -Math.sin(wm), wnz = -Math.cos(wm);
        var e1x = wB[0] - wA[0], e1y = wB[1] - wA[1], e1z = wB[2] - wA[2], e2x = wD[0] - wA[0], e2y = wD[1] - wA[1], e2z = wD[2] - wA[2];
        var fnx = e1y * e2z - e1z * e2y, fny = e1z * e2x - e1x * e2z, fnz = e1x * e2y - e1y * e2x;
        if (fnx * wnx + fny * wny + fnz * wnz >= 0) { gWell.q(q1, q2, q3, q4); } else { gWell.q(q1, q4, q3, q2); }
      }
      addPart('trim', gWell.geo());
    }
    // rocker sill (dark trim) between the arches
    var gRock = new GBuf();
    var rkZ = [-0.94, -0.45, 0.0, 0.45, 0.86];
    for (var rk = 0; rk < rkZ.length; rk++) {
      var rz = rkZ[rk], rxb = sdBodySideX(rz, 0.30);
      gRock.v(ws * (rxb + 0.010), 0.265, rz); gRock.v(ws * (rxb + 0.022), 0.320, rz); gRock.v(ws * (rxb + 0.016), 0.385, rz); gRock.v(ws * (rxb - 0.006), 0.395, rz);
    }
    for (var rk2 = 0; rk2 < rkZ.length - 1; rk2++) {
      for (var rk3 = 0; rk3 < 3; rk3++) {
        var i0 = rk2 * 4 + rk3, i1 = i0 + 1, i2 = i0 + 5, i3 = i0 + 4;
        var rA = [gRock.p[i0 * 3], gRock.p[i0 * 3 + 1], gRock.p[i0 * 3 + 2]], rB = [gRock.p[i1 * 3], gRock.p[i1 * 3 + 1], gRock.p[i1 * 3 + 2]];
        var rC = [gRock.p[i2 * 3], gRock.p[i2 * 3 + 1], gRock.p[i2 * 3 + 2]], rD = [gRock.p[i3 * 3], gRock.p[i3 * 3 + 1], gRock.p[i3 * 3 + 2]];
        var rnx = ws, rny = rk3 === 0 ? -0.6 : 0.2, rnz = 0;
        var f1x = rB[0] - rA[0], f1y = rB[1] - rA[1], f1z = rB[2] - rA[2], f2x = rD[0] - rA[0], f2y = rD[1] - rA[1], f2z = rD[2] - rA[2];
        var gx = f1y * f2z - f1z * f2y, gy = f1z * f2x - f1x * f2z, gz = f1x * f2y - f1y * f2x;
        if (gx * rnx + gy * rny + gz * rnz >= 0) { gRock.q(i0, i1, i2, i3); } else { gRock.q(i0, i3, i2, i1); }
      }
    }
    addPart('trim', gRock.geo());
  }
  for (var ag = 0; ag < archGeos.length; ag++) { addPart('paint', archGeos[ag]); }

  // door shut lines
  var gSeam = new GBuf();
  function sideSeam(z, y0, y1, w) {
    var N = 5;
    for (var s = 0; s < N; s++) {
      var ya = y0 + (y1 - y0) * s / N, yb = y0 + (y1 - y0) * (s + 1) / N;
      for (var sg = -1; sg <= 1; sg += 2) {
        var xa = sg * (sdBodySideX(z, ya) + 0.0015), xb = sg * (sdBodySideX(z, yb) + 0.0015);
        quadFacing(gSeam, [xa, ya, z - w], [xa, ya, z + w], [xb, yb, z + w], [xb, yb, z - w], sg, 0, 0);
      }
    }
  }
  sideSeam(-0.860, 0.40, 0.930, 0.005);
  sideSeam(0.262, 0.40, 0.935, 0.005);
  sideSeam(1.080, 0.65, 0.945, 0.005);
  addPart('seam', gSeam.geo());
  // shoulder character crease
  for (var cs = -1; cs <= 1; cs += 2) {
    var gCre = new GBuf();
    var creasePts = [[-1.05, 0.72], [-0.40, 0.79], [0.30, 0.82], [0.90, 0.83], [1.20, 0.815]];
    for (var ci = 0; ci < creasePts.length; ci++) {
      var cz = creasePts[ci][0], cy = creasePts[ci][1], cx = sdBodySideX(cz, cy);
      gCre.v(cs * (cx + 0.0005), cy - 0.028, cz); gCre.v(cs * (cx + 0.0115), cy, cz); gCre.v(cs * (cx + 0.0005), cy + 0.028, cz);
    }
    for (var ci2 = 0; ci2 < creasePts.length - 1; ci2++) {
      for (var ci3 = 0; ci3 < 2; ci3++) {
        var k0 = ci2 * 3 + ci3, k1 = k0 + 1, k2 = k0 + 4, k3 = k0 + 3;
        var cA = [gCre.p[k0 * 3], gCre.p[k0 * 3 + 1], gCre.p[k0 * 3 + 2]], cB = [gCre.p[k1 * 3], gCre.p[k1 * 3 + 1], gCre.p[k1 * 3 + 2]];
        var cC = [gCre.p[k2 * 3], gCre.p[k2 * 3 + 1], gCre.p[k2 * 3 + 2]], cD = [gCre.p[k3 * 3], gCre.p[k3 * 3 + 1], gCre.p[k3 * 3 + 2]];
        var cnx = cs, cny = ci3 === 0 ? -0.5 : 0.5, cnz = 0;
        var d1x = cB[0] - cA[0], d1y = cB[1] - cA[1], d1z = cB[2] - cA[2], d2x = cD[0] - cA[0], d2y = cD[1] - cA[1], d2z = cD[2] - cA[2];
        var hx = d1y * d2z - d1z * d2y, hy = d1z * d2x - d1x * d2z, hz = d1x * d2y - d1y * d2x;
        if (hx * cnx + hy * cny + hz * cnz >= 0) { gCre.q(k0, k1, k2, k3); } else { gCre.q(k0, k3, k2, k1); }
      }
    }
    addPart('paint', gCre.geo());
  }
  for (var hs = -1; hs <= 1; hs += 2) {
    // flush door handles with dark recess
    for (var hd = 0; hd < 2; hd++) {
      var hz = hd === 0 ? -0.02 : 0.62, hy = 0.862;
      var hx2 = sdBodySideX(hz, hy);
      addPart('paint', new THREE.BoxGeometry(0.018, 0.028, 0.175), partMatrix(hs * (hx2 + 0.006), hy, hz));
      parts.seam.push({ geo: new THREE.BoxGeometry(0.012, 0.044, 0.205), m: partMatrix(hs * (hx2 + 0.001), hy, hz) });
    }
    // door mirrors: body-colour housing + dark arm + glass + indicator
    var mirShape = [[-0.845, 0.952], [-0.840, 1.000], [-0.810, 1.026], [-0.730, 1.024], [-0.695, 0.996], [-0.702, 0.966], [-0.760, 0.946], [-0.825, 0.944]];
    var mirG = extrudeProfile(mirShape, 0.158, 0.014);
    addPart('paint', mirG, partMatrix(hs * 0.992, 0, 0));
    addPart('gloss', new THREE.BoxGeometry(0.070, 0.034, 0.080), partMatrix(hs * 0.915, 0.965, -0.800));
    parts.mirror.push({ geo: new THREE.BoxGeometry(0.135, 0.072, 0.012), m: partMatrix(hs * 0.992, 0.994, -0.702) });
    addPart('led', new THREE.BoxGeometry(0.085, 0.009, 0.008), partMatrix(hs * 0.992, 0.958, -0.842));
  }
  // wipers on the cowl
  addPart('gloss', new THREE.BoxGeometry(0.46, 0.014, 0.020), partMatrix(-0.26, 0.950, -0.845, 0, 0.10, 0.02));
  addPart('gloss', new THREE.BoxGeometry(0.42, 0.014, 0.020), partMatrix(0.24, 0.952, -0.840, 0, 0.08, 0.02));

  /* ================= 5. FRONT FASCIA (slim LED headlamps, parametric grille, lower intake) ================= */
  // continuous dark mask band across the nose
  addPart('gloss', new THREE.BoxGeometry(1.50, 0.095, 0.030), partMatrix(0, 0.738, -2.392));
  // parametric jewel grille (textured plane) on the centre
  var grilleMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.115), matGrille);
  grilleMesh.position.set(0, 0.664, -2.410); grilleMesh.rotation.y = Math.PI; bodyG.add(grilleMesh);
  for (var fs = -1; fs <= 1; fs += 2) {
    // slim LED signature strip (headlamp) rising toward the fender
    addPart('led', new THREE.BoxGeometry(0.30, 0.030, 0.016), partMatrix(fs * 0.555, 0.756, -2.404, 0, 0, fs * 0.05));
    addPart('led', new THREE.BoxGeometry(0.15, 0.020, 0.016), partMatrix(fs * 0.500, 0.708, -2.404));
    // bumper corner vent
    addPart('gloss', new THREE.BoxGeometry(0.11, 0.12, 0.020), partMatrix(fs * 0.66, 0.475, -2.386, 0, 0, fs * 0.10));
    // round 11: amber indicator block outboard of the LED headlamp
    addPart(fs < 0 ? 'amberL' : 'amberR', new THREE.BoxGeometry(0.085, 0.036, 0.018), partMatrix(fs * 0.740, 0.756, -2.398, 0, 0, fs * 0.05));
  }
  // lower intake + silver chin
  addPart('gloss', new THREE.BoxGeometry(0.90, 0.10, 0.024), partMatrix(0, 0.405, -2.392));
  addPart('trim', new THREE.BoxGeometry(0.84, 0.014, 0.028), partMatrix(0, 0.430, -2.395));
  addPart('silver', new THREE.BoxGeometry(0.98, 0.040, 0.030), partMatrix(0, 0.300, -2.388));
  // front plate
  addPart('trim', new THREE.BoxGeometry(0.560, 0.150, 0.020), partMatrix(0, 0.548, -2.402));
  var plateF = new THREE.Mesh(new THREE.PlaneGeometry(0.520, 0.115), matPlate);
  plateF.position.set(0, 0.548, -2.416); plateF.rotation.y = Math.PI; bodyG.add(plateF);

  /* ================= 6. REAR FASCIA (full-width LED tail bar, trunk garnishes, plate) ================= */
  // full-width LED tail lamp bar + outer clusters
  addPart('tail', new THREE.BoxGeometry(1.34, 0.042, 0.020), partMatrix(0, 0.888, 2.362));
  for (var ts = -1; ts <= 1; ts += 2) {
    addPart('tail', new THREE.BoxGeometry(0.155, 0.100, 0.020), partMatrix(ts * 0.625, 0.888, 2.362));
    addPart('brake', new THREE.BoxGeometry(0.090, 0.060, 0.014), partMatrix(ts * 0.635, 0.888, 2.368));
    addPart('reverse', new THREE.BoxGeometry(0.110, 0.026, 0.012), partMatrix(ts * 0.555, 0.826, 2.366));
    addPart('tail', new THREE.BoxGeometry(0.150, 0.020, 0.012), partMatrix(ts * 0.590, 0.420, 2.330, 0, ts * 0.22, 0));
    // round 11: amber turn-signal strip on the top edge of each outer tail cluster
    addPart(ts < 0 ? 'amberL' : 'amberR', new THREE.BoxGeometry(0.130, 0.024, 0.016), partMatrix(ts * 0.625, 0.928, 2.366));
  }
  // trunk garnish strips + chrome line
  addPart('gloss', new THREE.BoxGeometry(0.88, 0.022, 0.016), partMatrix(0, 0.842, 2.362));
  addPart('chrome', new THREE.BoxGeometry(0.92, 0.014, 0.014), partMatrix(0, 0.800, 2.362));
  // rear plate + lamps
  addPart('trim', new THREE.BoxGeometry(0.560, 0.150, 0.018), partMatrix(0, 0.628, 2.360));
  var plateR = new THREE.Mesh(new THREE.PlaneGeometry(0.520, 0.115), matPlate);
  plateR.position.set(0, 0.628, 2.372); bodyG.add(plateR);
  addPart('plateLamp', new THREE.BoxGeometry(0.050, 0.012, 0.012), partMatrix(-0.17, 0.708, 2.364));
  addPart('plateLamp', new THREE.BoxGeometry(0.050, 0.012, 0.012), partMatrix(0.17, 0.708, 2.364));
  // lower bumper diffuser + twin exhaust tips
  addPart('trim', new THREE.BoxGeometry(1.20, 0.070, 0.040), partMatrix(0, 0.300, 2.335));
  addPart('silver', new THREE.BoxGeometry(0.72, 0.050, 0.035), partMatrix(0, 0.352, 2.350));
  var tipG = new THREE.CylinderGeometry(0.034, 0.038, 0.09, 10); tipG.rotateX(Math.PI / 2);
  addPart('chrome', tipG, partMatrix(-0.480, 0.310, 2.352, 0, 0, 0, 1.3, 0.72, 1));
  addPart('chrome', tipG, partMatrix(0.480, 0.310, 2.352, 0, 0, 0, 1.3, 0.72, 1));

  /* ================= 7. INTERIOR SILHOUETTE ================= */
  addPart('interior', new THREE.BoxGeometry(1.44, 0.07, 0.42), partMatrix(0, 0.945, -0.70, 0.10, 0, 0));
  addPart('interior', new THREE.BoxGeometry(1.26, 0.05, 0.26), partMatrix(0, 1.010, 1.30));
  var ringSW = new THREE.TorusGeometry(0.150, 0.018, 6, 16); ringSW.rotateX(1.05);
  addPart('interior', ringSW, partMatrix(-0.345, 1.020, -0.560));
  for (var si = 0; si < 2; si++) {
    var sx = si === 0 ? -0.36 : 0.36;
    addPart('interior', new THREE.BoxGeometry(0.42, 0.38, 0.10), partMatrix(sx, 1.070, -0.05, 0.20, 0, 0));
    addPart('interior', new THREE.BoxGeometry(0.20, 0.12, 0.09), partMatrix(sx, 1.265, 0.02, 0.12, 0, 0));
    addPart('interior', new THREE.BoxGeometry(0.20, 0.11, 0.08), partMatrix(si === 0 ? -0.42 : 0.42, 1.235, 0.78, -0.10, 0, 0));
  }
  addPart('interior', new THREE.BoxGeometry(1.16, 0.36, 0.10), partMatrix(0, 1.045, 0.80, -0.10, 0, 0));

  /* ================= 8. WHEELS: 17-inch two-tone 5-spoke alloys (0.92 scale of the SUV wheel set) ================= */
  var tirePts = [];
  var tireProf = [[0.242, -0.112], [0.285, -0.121], [0.332, -0.117], [0.352, -0.098], [0.358, -0.060], [0.360, 0.0], [0.358, 0.060], [0.352, 0.098], [0.332, 0.117], [0.285, 0.121], [0.242, 0.112]];
  for (var tp = 0; tp < tireProf.length; tp++) { tirePts.push(new THREE.Vector2(tireProf[tp][0], tireProf[tp][1])); }
  var tireG = new THREE.LatheGeometry(tirePts, 26);
  tireG.rotateZ(-Math.PI / 2);
  var matWheelDark = new THREE.MeshStandardMaterial({ color: 0x1b1d21, metalness: 0.45, roughness: 0.48, side: THREE.DoubleSide });
  var matWheelSilver = new THREE.MeshStandardMaterial({ color: 0xd7dce2, metalness: 0.88, roughness: 0.20, envMapIntensity: 1.3 });
  var barrelG = new THREE.CylinderGeometry(0.234, 0.234, 0.19, 24, 1, true); barrelG.rotateZ(-Math.PI / 2);
  var backDiscG = new THREE.CircleGeometry(0.236, 20); backDiscG.rotateY(Math.PI / 2);
  var hubCapG = new THREE.CylinderGeometry(0.034, 0.034, 0.03, 12); hubCapG.rotateZ(-Math.PI / 2);
  var lugG = new THREE.CylinderGeometry(0.011, 0.011, 0.022, 6); lugG.rotateZ(-Math.PI / 2);
  var calG = new THREE.BoxGeometry(0.055, 0.10, 0.15);
  var darkParts = [];
  darkParts.push({ geo: barrelG, m: partMatrix(0.006, 0, 0) });
  darkParts.push({ geo: backDiscG, m: partMatrix(0.006, 0, 0) });
  darkParts.push({ geo: hubCapG, m: partMatrix(0.112, 0, 0) });
  for (var lg = 0; lg < 5; lg++) {
    var la = lg * Math.PI * 2 / 5 + 0.3;
    darkParts.push({ geo: lugG, m: partMatrix(0.108, Math.cos(la) * 0.085, Math.sin(la) * 0.085) });
  }
  darkParts.push({ geo: calG, m: partMatrix(0.010, 0.115, -0.115, 0.74, 0, 0) });
  var lipG = new THREE.TorusGeometry(0.227, 0.016, 6, 26); lipG.rotateY(Math.PI / 2);
  var spokeShape = new THREE.Shape();
  spokeShape.moveTo(0.050, -0.030); spokeShape.lineTo(0.050, 0.028); spokeShape.lineTo(0.232, 0.090); spokeShape.lineTo(0.232, 0.026);
  spokeShape.lineTo(0.150, -0.004); spokeShape.lineTo(0.150, -0.022); spokeShape.closePath();
  var spokeG = new THREE.ExtrudeGeometry(spokeShape, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 1, steps: 1, curveSegments: 1 });
  spokeG.translate(0, 0, -0.011);
  spokeG.rotateY(Math.PI / 2);
  var hubG = new THREE.CylinderGeometry(0.064, 0.070, 0.045, 16); hubG.rotateZ(-Math.PI / 2);
  var rimRingG = new THREE.CylinderGeometry(0.088, 0.088, 0.012, 16); rimRingG.rotateZ(-Math.PI / 2);
  var brakeG = new THREE.CylinderGeometry(0.188, 0.188, 0.014, 22); brakeG.rotateZ(-Math.PI / 2);
  var silverParts = [];
  silverParts.push({ geo: lipG, m: partMatrix(0.106, 0, 0) });
  for (var ksp = 0; ksp < 5; ksp++) { silverParts.push({ geo: spokeG, m: partMatrix(0.094, 0, 0, ksp * Math.PI * 2 / 5, 0, 0) }); }
  silverParts.push({ geo: hubG, m: partMatrix(0.086, 0, 0) });
  silverParts.push({ geo: rimRingG, m: partMatrix(0.112, 0, 0) });
  silverParts.push({ geo: brakeG, m: partMatrix(0.020, 0, 0) });
  var silverWheelG = mergeParts(silverParts);
  var darkWheelG = mergeParts(darkParts);
  var wheels = [];
  var WSED = 0.92;
  function addWheel(x, z, steer, side) {
    var pivot = new THREE.Group(); pivot.position.set(x, 0.36 * WSED, z);
    var spin = new THREE.Group(); pivot.add(spin);
    var orient = new THREE.Group(); orient.rotation.y = side < 0 ? Math.PI : 0; orient.scale.set(WSED, WSED, WSED); spin.add(orient);
    var tire = new THREE.Mesh(tireG, matTire); tire.castShadow = true; orient.add(tire);
    orient.add(new THREE.Mesh(silverWheelG, matWheelSilver));
    orient.add(new THREE.Mesh(darkWheelG, matWheelDark));
    carG.add(pivot);
    wheels.push({ pivot: pivot, spin: spin, steer: steer });
  }
  addWheel(-0.805, -1.44, true, -1); addWheel(0.805, -1.44, true, 1);
  addWheel(-0.805, 1.36, false, -1); addWheel(0.805, 1.36, false, 1);

  /* ================= 9. CONTACT SHADOW DECAL ================= */
  var shadowMat = new THREE.MeshBasicMaterial({ map: texSuvShadow(), transparent: true, opacity: 0.95, depthWrite: false, color: 0xffffff });
  var shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 5.30), shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.set(0, 0.105, 0.0);
  shadowMesh.renderOrder = 2;
  carG.add(shadowMesh);

  /* ================= 10. MERGE BY MATERIAL ================= */
  var matFor = { paint: matBody, glass: matGlass, gloss: matGloss, trim: matTrim, silver: matSilver, chrome: matChrome, led: matLED, tail: matTail, brake: matBrake, reverse: matReverse, plateLamp: matPlateLamp, seam: matSeam, mirror: matMirror, interior: matInterior, amberL: matAmberL, amberR: matAmberR };
  var castBags = { paint: 1, glass: 0, trim: 1, gloss: 0, silver: 1, chrome: 0, led: 0, tail: 0, brake: 0, reverse: 0, plateLamp: 0, seam: 0, mirror: 0, interior: 0, amberL: 0, amberR: 0 };
  for (var bagKey in parts) {
    if (!parts[bagKey].length) { continue; }
    var merged = new THREE.Mesh(mergeParts(parts[bagKey]), matFor[bagKey]);
    merged.castShadow = !!castBags[bagKey];
    merged.receiveShadow = false;
    bodyG.add(merged);
  }

  /* ================= 11. HEADLIGHT SPOTLIGHTS + GLOW SPRITES + VOLUMETRIC CONES ================= */
  var headSpots = [], headGlow = [], cones = [];
  var coneTex = texCone();
  for (var hs2 = -1; hs2 <= 1; hs2 += 2) {
    var sl = new THREE.SpotLight(0xfff0d0, 0, 60, 0.40, 0.9, 1.5);
    sl.position.set(hs2 * 0.58, 0.745, -2.34);
    sl.target.position.set(hs2 * 0.8, 0.0, -24);
    carG.add(sl); carG.add(sl.target);
    headSpots.push(sl);
    var gm = new THREE.SpriteMaterial({ map: texGlow(), color: 0xfff2cc, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7, fog: false });
    gm.toneMapped = false;
    var gs = new THREE.Sprite(gm); gs.position.set(hs2 * 0.60, 0.752, -2.425); gs.scale.set(0.36, 0.20, 1); gs.visible = false;
    carG.add(gs); headGlow.push(gs);
    var cg = new THREE.ConeGeometry(2.5, 14, 16, 1, true);
    cg.translate(0, -7, 0); cg.rotateX(Math.PI / 2);
    var cm = makeHeadConeMaterial();
    var cone = new THREE.Mesh(cg, cm);
    cone.position.set(hs2 * 0.57, 0.745, -2.35);
    cone.rotation.x = -0.045;
    cone.visible = false; cone.renderOrder = 15; cone.userData.cone = true; cone.castShadow = false;
    carG.add(cone); cones.push(cone);
  }
  var ext = [];
  for (var ci = 0; ci < carG.children.length; ci++) {
    var ch = carG.children[ci];
    if (ch.userData && ch.userData.cone) { continue; }
    if (ch.isMesh || ch.type === 'Group') { ext.push(ch); }
  }
  carG.visible = false;
  scene.add(carG);
  A3.sedG = carG;
  return { G: carG, bodyG: bodyG, wheels: wheels, ext: ext, mats: mats, headSpots: headSpots, headGlow: headGlow, cones: cones };
}
function applyCarType(type, save) {
  S.carType = type === 'sedan' ? 'sedan' : 'suv';
  if (save) { lsSet('onyang3d_car', S.carType); }
  var C = A3.cars;
  if (!C) { if (typeof syncUI === 'function') { syncUI(); } return; }
  for (var k in C) { if (C[k] && C[k].G) { C[k].G.visible = (k === S.carType); } }
  var a = C[S.carType];
  A3.carG = a.G; A3.bodyG = a.bodyG; A3.wheels = a.wheels; A3.carExt = a.ext; A3.carMats = a.mats;
  A3.headSpots = a.headSpots; A3.headGlow = a.headGlow; A3.cones = a.cones;
  if (a.G && RND.rearCam) { a.G.add(RND.rearCam); a.G.add(RND.sideCam); a.G.add(RND.rearTgt); a.G.add(RND.sideTgt); }
  if (RND.ready && typeof applySky === 'function') { applySky(); }
  if (typeof syncUI === 'function') { syncUI(); }
}
function toggleCarType() { applyCarType(S.carType === 'sedan' ? 'suv' : 'sedan', true); }
function buildPlayerCar(scene) {
  buildCarSUV(scene);
  var suv = { G: A3.carG, bodyG: A3.bodyG, wheels: A3.wheels, ext: A3.carExt, mats: A3.carMats, headSpots: A3.headSpots, headGlow: A3.headGlow, cones: A3.cones };
  var sed = buildCarSedan(scene);
  A3.cars = { suv: suv, sedan: sed };
  A3.carDyn = { r: 0, p: 0 };
  applyCarType(S.carType || 'suv', false);
  return A3.carG;
}
function updatePlayerCarVisual(dt) {
  var c = S.car;
  A3.carG.position.set(c.x, c.carY || 0, -c.y);   // round 9/10: rides the overpass ramps + the real terrain height (carY = TER + overpass)
  A3.carG.rotation.order = 'YXZ';
  A3.carG.rotation.y = -c.a;
  A3.carG.rotation.x = c.slopePitch || 0;         // round 10: the body pitches along the road grade (nose up uphill, nose down downhill)
  // wheels: roll and steer (front wheels turn with the same smoothed c.steer that drives the physics — works for both SUV and sedan)
  var roll = -(c.v * dt) / 0.36;
  for (var i = 0; i < A3.wheels.length; i++) {
    var w = A3.wheels[i];
    w.spin.rotation.x += roll;
    if (w.steer) { w.pivot.rotation.y = -c.steer; }
  }
  // round 8: suspension lean on the body group only (hitbox/physics untouched)
  // roll outward in a corner from lateral acceleration; pitch = nose lift on throttle, dip on braking
  // round 11: weight transfer now uses the real lateral acceleration (yawRate*v + lateral velocity kick) and a slightly softer,
  // slower spring; the camera cabin (cockpit / hood) gets its own decoupled, softer nod/sway + vertical bump spring.
  var dyn = A3.carDyn || (A3.carDyn = { r: 0, p: 0 });
  var latAcc = (c.latAcc !== undefined ? c.latAcc : (c.v * c.v) * Math.tan(c.steer || 0) / 2.78) + (c.vl || 0) * 1.2;
  var tRoll = clamp(latAcc * 0.0082, -0.058, 0.058);
  var tPitch = clamp((c.accel || 0) * 0.0058, -0.032, 0.023);
  var k = (dt > 0) ? (1 - Math.exp(-dt * 6.5)) : 0;
  dyn.r += (tRoll - dyn.r) * k;
  dyn.p += (tPitch - dyn.p) * k;
  if (A3.bodyG) { A3.bodyG.rotation.z = dyn.r; A3.bodyG.rotation.x = dyn.p; }
  var cab = A3.cabinDyn || (A3.cabinDyn = { p: 0, r: 0, y: 0, vy: 0, pr: 0, rr: 0 });
  var dtc = dt > 0 ? dt : 0.016;
  var kc = 1 - Math.exp(-dtc * 3.2);
  cab.pr = clamp((c.accel || 0) * 0.011, -0.050, 0.034);      // braking: camera nods forward-down; throttle: settles back
  cab.rr = clamp(latAcc * 0.0068, -0.040, 0.040);
  cab.p += (cab.pr - cab.p) * kc;
  cab.r += (cab.rr - cab.r) * kc;
  if (dt > 0) {
    if (S.cabinKick > 0.001) { cab.vy += S.cabinKick * 0.55; S.cabinKick = 0; }
    cab.vy += (-90 * cab.y - 11 * cab.vy) * dtc;
    cab.y = clamp(cab.y + cab.vy * dtc, -0.06, 0.06);
  }
  // lamps: tail / brake / reverse / plate follow the time phase + the live brake state; amber = blinkers / hazards
  if (A3.carMats) {
    var ph = S.night ? 2 : (S.dusk ? 1 : 0);
    var kk = S.keys || {};
    var braking = !!(kk.ArrowDown || kk.KeyS || kk.Space) || (Math.abs(c.v) < 0.15 && S.state === 'drive');
    if (A3.carMats.tail) { A3.carMats.tail.emissiveIntensity = (ph === 2 ? 2.1 : (ph === 1 ? 1.5 : 0.55)) * (braking ? 2.0 : 1.0); }
    if (A3.carMats.brake) { A3.carMats.brake.emissiveIntensity = braking ? (ph === 2 ? 3.2 : (ph === 1 ? 2.6 : 1.6)) : (ph === 2 ? 0.22 : 0.10); }
    if (A3.carMats.reverse) { A3.carMats.reverse.emissiveIntensity = c.v < -0.3 ? 2.4 : 0.0; }
    if (A3.carMats.plateLamp) { A3.carMats.plateLamp.emissiveIntensity = ph === 2 ? 1.4 : (ph === 1 ? 0.9 : 0.0); }
    var ambOn = S.blinkOn && (S.sigL || S.sigR || S.haz);
    if (A3.carMats.amberL) { A3.carMats.amberL.emissiveIntensity = (ambOn && (S.sigL || S.haz)) ? (ph === 2 ? 3.4 : 2.6) : 0.02; }
    if (A3.carMats.amberR) { A3.carMats.amberR.emissiveIntensity = (ambOn && (S.sigR || S.haz)) ? (ph === 2 ? 3.4 : 2.6) : 0.02; }
  }
  // steering diagnostics for tests / reports (round 13: wheelDeg is the real gear-ratio steering wheel angle)
  A3.steerDiag = { steer: c.steer, steerMax: c.steerMax || 0.55, yawRate: c.yawRate || 0, camLag: (function () { var d = c.a - S.camYaw; while (d > Math.PI) { d -= 2 * Math.PI; } while (d < -Math.PI) { d += 2 * Math.PI; } return d; })(), roll: dyn.r, pitch: dyn.p, slopePitch: c.slopePitch || 0, slopeSin: c.slopeSin || 0, carType: S.carType || 'suv',
    wheelDeg: (c.steerWheelDeg !== undefined ? c.steerWheelDeg : clamp((c.steer || 0) / (c.steerMax || 0.55), -1, 1) * 110), wheelAngleDeg: c.wheelAngleDeg || 0, steeringWheelDeg: c.steerWheelDeg || 0, steerRatio: c.steerRatio || STEER_RATIO,
    frontWheelRotY: (function () { var w = null; for (var i = 0; i < A3.wheels.length; i++) { if (A3.wheels[i].steer) { w = A3.wheels[i]; break; } } return w ? w.pivot.rotation.y : null; })() };
}


function taperBoxGeo(g, kx, kz) {
  // squeeze the top face of a box (car greenhouse / body shoulders): tumblehome for traffic & parked cars
  var p = g.attributes.position;
  for (var i = 0; i < p.count; i++) {
    if (p.getY(i) > 0) { p.setX(i, p.getX(i) * kx); p.setZ(i, p.getZ(i) * kz); }
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/* ---------- traffic (round 9 SOLO DRIVE: no other cars are spawned; buildTraffic leaves A3.traf null) ---------- */
function buildTraffic(scene) {
  var n = traffic.length;
  if (!n) { A3.traf = null; return; }
  var underG = new THREE.BoxGeometry(1.62, 0.26, 3.9);
  var bodyG = extrudeProfile([[-2.16, 0.30], [-2.20, 0.52], [-2.16, 0.70], [-2.06, 0.82], [-1.50, 0.90], [-0.50, 0.94], [1.30, 0.94], [1.90, 0.91], [2.12, 0.82], [2.20, 0.66], [2.20, 0.46], [2.12, 0.31], [1.86, 0.22], [-1.86, 0.22]], 1.80, 0.05);
  taperX(bodyG, 0.80, 0.94, 0.06);
  var cabG = extrudeProfile([[-0.99, 0.90], [-0.52, 1.32], [-0.30, 1.39], [0.78, 1.40], [1.02, 1.35], [1.60, 0.92]], 1.52, 0.04);
  taperX(cabG, 0.90, 1.40, 0.22);
  var roofG = new THREE.BoxGeometry(1.14, 0.06, 1.62); roofG.translate(0, 1.415, 0.26);
  var wheelG = new THREE.CylinderGeometry(0.33, 0.33, 0.21, 12); wheelG.rotateZ(Math.PI / 2);
  var hubG = new THREE.CylinderGeometry(0.16, 0.16, 0.215, 10); hubG.rotateZ(Math.PI / 2);
  var lightBarG = new THREE.BoxGeometry(0.46, 0.075, 0.05);
  var under = new THREE.InstancedMesh(underG, new THREE.MeshLambertMaterial({ color: 0x17181b }), n);
  var body = new THREE.InstancedMesh(bodyG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.35, envMapIntensity: 0.95 }), n);
  var cab = new THREE.InstancedMesh(cabG, new THREE.MeshStandardMaterial({ color: 0x5a6a7c, roughness: 0.07, metalness: 0.88, envMapIntensity: 1.4 }), n);
  var roofT = new THREE.InstancedMesh(roofG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.3, envMapIntensity: 0.85 }), n);
  var wheels = new THREE.InstancedMesh(wheelG, new THREE.MeshLambertMaterial({ color: 0x16171a }), n * 4);
  var hubs = new THREE.InstancedMesh(hubG, new THREE.MeshStandardMaterial({ color: 0xb9bec5, roughness: 0.3, metalness: 0.8 }), n * 4);
  var tails = new THREE.InstancedMesh(lightBarG, new THREE.MeshBasicMaterial({ color: 0xff2d20 }), n * 2);
  var heads = new THREE.InstancedMesh(lightBarG, new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.25, metalness: 0.2, emissive: 0xfff2d8, emissiveIntensity: 0.25 }), n * 2);
  var handleG = new THREE.BoxGeometry(0.025, 0.03, 0.15);
  var handles = new THREE.InstancedMesh(handleG, new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.3, metalness: 0.8 }), n * 2);
  body.castShadow = true; cab.castShadow = true; roofT.castShadow = true;
  var col = new THREE.Color();
  for (var i = 0; i < n; i++) {
    col.set(CARC[traffic[i].c % CARC.length]);
    body.setColorAt(i, col); roofT.setColorAt(i, col);
  }
  if (body.instanceColor) { body.instanceColor.needsUpdate = true; }
  if (roofT.instanceColor) { roofT.instanceColor.needsUpdate = true; }
  under.layers.enable(2); body.layers.enable(2); cab.layers.enable(2); tails.layers.enable(2); roofT.layers.enable(2); wheels.layers.enable(2); hubs.layers.enable(2); heads.layers.enable(2); handles.layers.enable(2);
  scene.add(under); scene.add(body); scene.add(cab); scene.add(roofT); scene.add(wheels); scene.add(hubs); scene.add(tails); scene.add(heads); scene.add(handles);
  A3.traf = { under: under, body: body, cab: cab, roofT: roofT, tails: tails, heads: heads, wheels: wheels, hubs: hubs, handles: handles, n: n };
  updateTrafficVisual(true);
}
var _tm = null, _tq = null, _tp = null, _ts = null, _ty = null, _tq2 = null, _te = null;   // THREE objects created lazily (headless logic tests load this file without three.js)
function updateTrafficVisual(now) {
  var T = A3.traf; if (!T) { return; }
  if (!_tm) { _tm = new THREE.Matrix4(); _tq = new THREE.Quaternion(); _tq2 = new THREE.Quaternion(); _tp = new THREE.Vector3(); _ts = new THREE.Vector3(1, 1, 1); _ty = new THREE.Vector3(0, 1, 0); _te = new THREE.Vector3(1, 0, 0); }
  for (var i = 0; i < T.n; i++) {
    var tc = traffic[i];
    var sn = Math.sin(tc.a), cs2 = Math.cos(tc.a);
    _tq.setFromAxisAngle(_ty, -tc.a);
    // under
    _tp.set(tc.x, 0.20, -tc.y); _tm.compose(_tp, _tq, _ts); T.under.setMatrixAt(i, _tm);
    // body (extruded, centred on origin)
    _tp.set(tc.x, 0.0, -tc.y); _tm.compose(_tp, _tq, _ts); T.body.setMatrixAt(i, _tm);
    // cabin + roof (local +Z = rear): world offset = (lx cos a - lz sin a, ly, -y + lx sin a + lz cos a)
    _tp.set(tc.x, 0.0, -tc.y); _tm.compose(_tp, _tq, _ts); T.cab.setMatrixAt(i, _tm); T.roofT.setMatrixAt(i, _tm);
    // wheels (4 per car) with rolling spin
    var roll = tc.s / 0.33;
    for (var w = 0; w < 4; w++) {
      var lx = (w % 2 === 0 ? -0.80 : 0.80), lz = (w < 2 ? -1.38 : 1.32);
      var wx2 = tc.x + lx * cs2 - lz * sn;
      var wz2 = -tc.y + lx * sn + lz * cs2;
      _tp.set(wx2, 0.33, wz2);
      _tq2.setFromAxisAngle(_te, -roll);
      _tq2.premultiply(_tq);
      _tm.compose(_tp, _tq2, _ts);
      T.wheels.setMatrixAt(i * 4 + w, _tm);
      T.hubs.setMatrixAt(i * 4 + w, _tm);
    }
    // door handles on both flanks (2 per car: left / right near the B-pillar)
    for (var hd2 = -1; hd2 <= 1; hd2 += 2) {
      var hlx = hd2 * 0.865, hlz = 0.10;
      _tp.set(tc.x + hlx * cs2 - hlz * sn, 0.84, -tc.y + hlx * sn + hlz * cs2); _tm.compose(_tp, _tq, _ts);
      T.handles.setMatrixAt(i * 2 + (hd2 > 0 ? 1 : 0), _tm);
    }
    // lamps: local rear = +Z (tails), local front = -Z (headlights)
    for (var s = -1; s <= 1; s += 2) {
      var lx2 = s * 0.58, lz2 = 2.17;
      var wx = tc.x + lx2 * cs2 - lz2 * sn;
      var wz = -tc.y + lx2 * sn + lz2 * cs2;
      _tp.set(wx, 0.80, wz); _tm.compose(_tp, _tq, _ts); T.tails.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), _tm);
      var fx = tc.x + lx2 * cs2 + lz2 * sn;
      var fz = -tc.y + lx2 * sn - lz2 * cs2;
      _tp.set(fx, 0.74, fz); _tm.compose(_tp, _tq, _ts); T.heads.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), _tm);
    }
  }
  T.under.instanceMatrix.needsUpdate = true; T.body.instanceMatrix.needsUpdate = true; T.cab.instanceMatrix.needsUpdate = true; T.roofT.instanceMatrix.needsUpdate = true; T.tails.instanceMatrix.needsUpdate = true; T.heads.instanceMatrix.needsUpdate = true; T.wheels.instanceMatrix.needsUpdate = true; T.hubs.instanceMatrix.needsUpdate = true; T.handles.instanceMatrix.needsUpdate = true;
}

/* ---------- parked cars along side streets: ONE InstancedMesh of a merged low-poly car (40 tris: body 14, glass cabin 10, wheels 8, lamps 8) ---------- */
function buildParked(scene) {
  var n = parked.length; if (!n) { return; }
  var pos = [], nrm = [], colA = [];
  function pushTri(a, b, c, col) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    var l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    nrm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    colA.push(col[0], col[1], col[2], col[0], col[1], col[2], col[0], col[1], col[2]);
  }
  function pushQuad(a, b, c, d, col, hint) {
    if (hint) {
      var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { var tb = b; b = d; d = tb; }
    }
    pushTri(a, b, c, col); pushTri(a, c, d, col);
  }
  // box with different half-width/half-length at bottom and top (tumblehome): emits 4 sides + optional top/bottom
  function frustum(zF0, zR0, w0, y0, zF1, zR1, w1, y1, col, topCol, bottomCol) {
    var b0 = [[-w0, y0, zF0], [w0, y0, zF0], [w0, y0, zR0], [-w0, y0, zR0]];
    var t0 = [[-w1, y1, zF1], [w1, y1, zF1], [w1, y1, zR1], [-w1, y1, zR1]];
    pushQuad(b0[0], b0[1], t0[1], t0[0], col, [0, 0, -1]);   // front (-z)
    pushQuad(b0[1], b0[2], t0[2], t0[1], col, [1, 0, 0]);    // right (+x)
    pushQuad(b0[2], b0[3], t0[3], t0[2], col, [0, 0, 1]);    // rear (+z)
    pushQuad(b0[3], b0[0], t0[0], t0[3], col, [-1, 0, 0]);   // left (-x)
    if (topCol) { pushQuad(t0[0], t0[1], t0[2], t0[3], topCol, [0, 1, 0]); }
    if (bottomCol) { pushQuad(b0[0], b0[3], b0[2], b0[1], bottomCol, [0, -1, 0]); }
  }
  var WHITE = [1, 1, 1], GLASS = C3('#46586c'), TIRE = C3('#121316'), TAIL = C3('#d83024'), HEAD = C3('#e9e5d8'), SKIRT = C3('#2a2c30');
  // lower body (0.26..0.92 m) with slight shoulder taper, plus dark sill band
  frustum(-2.10, 2.08, 0.86, 0.28, -2.02, 2.00, 0.84, 0.92, WHITE, WHITE, SKIRT);
  // greenhouse: glass box narrowing to the roof; roof face keeps body colour
  frustum(-1.02, 1.52, 0.80, 0.92, -0.46, 1.12, 0.64, 1.46, GLASS, WHITE, null);
  // wheels: dark panels on both flanks (2 per side)
  for (var sd = -1; sd <= 1; sd += 2) {
    var wx = sd * 0.865, hw = [sd, 0, 0];
    pushQuad([wx, 0.10, -1.66], [wx, 0.10, -1.04], [wx, 0.60, -1.04], [wx, 0.60, -1.66], TIRE, hw);
    pushQuad([wx, 0.10, 1.00], [wx, 0.10, 1.62], [wx, 0.60, 1.62], [wx, 0.60, 1.00], TIRE, hw);
  }
  // rear lamp bar + front lights
  pushQuad([-0.76, 0.72, 2.09], [-0.24, 0.72, 2.09], [-0.24, 0.86, 2.09], [-0.76, 0.86, 2.09], TAIL, [0, 0, 1]);
  pushQuad([0.24, 0.72, 2.09], [0.76, 0.72, 2.09], [0.76, 0.86, 2.09], [0.24, 0.86, 2.09], TAIL, [0, 0, 1]);
  pushQuad([-0.74, 0.70, -2.04], [-0.24, 0.70, -2.04], [-0.24, 0.84, -2.04], [-0.74, 0.84, -2.04], HEAD, [0, 0, -1]);
  pushQuad([0.24, 0.70, -2.04], [0.74, 0.70, -2.04], [0.74, 0.84, -2.04], [0.24, 0.84, -2.04], HEAD, [0, 0, -1]);
  var geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colA, 3));
  geo.computeBoundingSphere();
  var mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.40, metalness: 0.35, envMapIntensity: 0.8 });
  var mesh = new THREE.InstancedMesh(geo, mat, n);
  mesh.castShadow = true;
  var col = new THREE.Color(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), y = new THREE.Vector3(0, 1, 0);
  for (var i = 0; i < n; i++) {
    var pc = parked[i];
    q.setFromAxisAngle(y, -pc.a);
    p.set(pc.x, 0, -pc.y); m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    col.set(CARC[pc.c % CARC.length]); mesh.setColorAt(i, col);
  }
  if (mesh.instanceColor) { mesh.instanceColor.needsUpdate = true; }
  mesh.layers.enable(2);
  scene.add(mesh);
  W3.stats.parkedTris = (pos.length / 9) | 0;
  A3.parked = { mesh: mesh, count: n, trisPerCar: (pos.length / 9) | 0 };
}

/* ---------- night glow halos at shop signs (one Points draw call, additive) ---------- */
function buildSignGlow(scene) {
  var list = W3.signGlowList || [];
  if (!list.length) { return; }
  var pg = new THREE.BufferGeometry();
  var posArr = new Float32Array(list.length * 3);
  for (var i = 0; i < list.length; i++) { posArr[i * 3] = list[i][0]; posArr[i * 3 + 1] = list[i][1] + TER(list[i][0], -list[i][2]); posArr[i * 3 + 2] = list[i][2]; }
  pg.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  var gmat = new THREE.PointsMaterial({ map: texGlow(), color: 0xffd9a6, size: 4.4, sizeAttenuation: true, transparent: true, opacity: 0.30, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  gmat.toneMapped = false;
  var pts = new THREE.Points(pg, gmat);
  pts.frustumCulled = false; pts.visible = false; pts.renderOrder = 11;
  scene.add(pts);
  A3.signGlow = pts;
}

/* ---------- pedestrians: 60 canvas billboards, 12 colour variants x 3 walk poses + instanced contact shadows ---------- */
function buildPedestrians(scene) {
  var tex = buildPedTextures();
  var mats = [];
  for (var v = 0; v < tex.length; v++) {
    var row = [];
    for (var pp = 0; pp < tex[v].length; pp++) {
      row.push(new THREE.MeshBasicMaterial({ map: tex[v][pp], alphaTest: 0.45, side: THREE.DoubleSide }));
    }
    mats.push(row);
  }
  A3.pedMats = mats;
  var geo = new THREE.PlaneGeometry(0.62, 1.72);
  geo.translate(0, 0.86, 0);
  A3.peds = [];
  for (var i = 0; i < pedestrians.length; i++) {
    var p = pedestrians[i];
    var jv = Math.max(0, PED_JACKET.indexOf(p.jacket)) % mats.length;
    var mesh = new THREE.Mesh(geo, mats[jv][0]);
    mesh.castShadow = false;
    mesh.visible = false;
    mesh.userData.jv = jv;
    mesh.userData.wx = 0.90 + hsh(i, 3, 77) * 0.20;
    scene.add(mesh);
    A3.peds.push(mesh);
  }
  // soft contact shadows under every pedestrian (one InstancedMesh, one draw call)
  var sg = new THREE.PlaneGeometry(1.0, 0.55); sg.rotateX(-Math.PI / 2);
  var shMat = new THREE.MeshBasicMaterial({ map: texPedShadow(), transparent: true, opacity: 0.78, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  var sh = new THREE.InstancedMesh(sg, shMat, pedestrians.length);
  sh.frustumCulled = false; sh.renderOrder = 3;
  A3.pedShadow = sh;
  A3._psm = new THREE.Matrix4(); A3._psq = new THREE.Quaternion(); A3._psp = new THREE.Vector3(); A3._pss = new THREE.Vector3(1, 1, 1);
  scene.add(sh);
}
function updatePedestrianVisual(camX, camZ) {
  var n = A3.peds.length;
  var sm = A3.pedShadow ? A3._psm : null;
  for (var i = 0; i < n; i++) {
    var p = pedestrians[i], m = A3.peds[i];
    var active = (S.night || S.dusk) ? !!p.night : !p.night;
    var dx = p.x - camX, dz = -p.y - camZ;
    var d = Math.hypot(dx, dz);
    if (!active || d > 175) {
      m.visible = false;
      if (sm) { A3._psp.set(0, -50, 0); A3._pss.set(0.001, 0.001, 0.001); sm.compose(A3._psp, A3._psq, A3._pss); A3.pedShadow.setMatrixAt(i, sm); }
      continue;
    }
    m.visible = true;
    var pose = 2;
    if (p.v > 0.05) {
      var ph = p.ph % 6.2831853; if (ph < 0) { ph += 6.2831853; }
      var f = Math.floor((ph / 6.2831853) * 4) % 4;
      pose = f === 0 ? 0 : (f === 1 ? 2 : (f === 2 ? 1 : 2));
    }
    m.material = A3.pedMats[m.userData.jv][pose];
    var sc = p.h / 1.72;
    m.scale.set(sc * m.userData.wx, sc, sc);
    var pedTY = TER(p.x, p.y);
    m.position.set(p.x, pedTY, -p.y);
    m.rotation.y = Math.atan2(dx, dz);
    if (sm) {
      var ss = sc * (1.0 + 0.36 * m.userData.wx);
      A3._psp.set(p.x, pedTY + 0.158, -p.y); A3._pss.set(ss, 1, ss);
      sm.compose(A3._psp, A3._psq, A3._pss);
      A3.pedShadow.setMatrixAt(i, sm);
    }
  }
  if (sm) { A3.pedShadow.instanceMatrix.needsUpdate = true; }
}

/* ---------- commuter train (appears every ~95 s) — round 9: 3-car Line 1 blue/white EMU on the elevated Janghang viaduct ---------- */
var TRAIN_Y = 7.30;    // deck top (7.15) + ballast/sleeper + rail clearance
function buildTrain(scene) {
  var g = new THREE.Group(); g.visible = false;
  var matBody = new THREE.MeshStandardMaterial({ color: 0xeef1f4, metalness: 0.35, roughness: 0.32, envMapIntensity: 1.0 });
  var matWin = new THREE.MeshStandardMaterial({ color: 0x1d2733, metalness: 0.8, roughness: 0.1, envMapIntensity: 1.3 });
  var matStripe = new THREE.MeshStandardMaterial({ color: 0x1f5fae, roughness: 0.45 });
  var matDoor = new THREE.MeshStandardMaterial({ color: 0x2a6fc4, roughness: 0.45 });
  var matRoof = new THREE.MeshLambertMaterial({ color: 0xb9bfc7 });
  var matUnder = new THREE.MeshLambertMaterial({ color: 0x1b1d21 });
  for (var i = 0; i < 3; i++) {
    var car = new THREE.Group();
    var b = new THREE.Mesh(new THREE.BoxGeometry(2.86, 2.72, 19.2), matBody); b.position.y = 1.78; b.castShadow = true; car.add(b);
    var rf = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.26, 18.6), matRoof); rf.position.y = 3.22; car.add(rf);
    var wN = new THREE.Mesh(new THREE.BoxGeometry(2.89, 0.82, 15.6), matWin); wN.position.set(0, 2.36, 0.0); car.add(wN);
    var st = new THREE.Mesh(new THREE.BoxGeometry(2.90, 0.30, 19.2), matStripe); st.position.y = 1.12; car.add(st);
    var st2 = new THREE.Mesh(new THREE.BoxGeometry(2.90, 0.12, 19.2), matStripe); st2.position.y = 2.94; car.add(st2);
    for (var dr = -1; dr <= 1; dr += 2) {
      for (var di = -1; di <= 1; di++) {
        var d = new THREE.Mesh(new THREE.BoxGeometry(2.91, 1.95, 1.25), matDoor); d.position.set(0, 1.95, di * 6.4 + (i === 1 ? 0.02 * dr : 0)); car.add(d);
      }
    }
    // cab front (dark windscreen) at the leading end
    var cab = new THREE.Mesh(new THREE.BoxGeometry(2.55, 1.05, 0.14), matWin); cab.position.set(0, 2.25, i === 0 ? -9.58 : 9.58); car.add(cab);
    var hl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.22, 20.0), matWin); hl.position.y = 2.9; hl.visible = false; car.add(hl);
    var un = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.5, 17.6), matUnder); un.position.y = 0.28; car.add(un);
    g.add(car);
  }
  scene.add(g);
  A3.trainG = g;
}
function updateTrainVisual() {
  var g = A3.trainG; if (!g) { return; }
  if (!train.active || !train.run) { g.visible = false; return; }
  g.visible = true;
  for (var i = 0; i < 3; i++) {
    var s = train.s - i * 20.0 * train.dir;
    var car = g.children[i];
    if (s < -12 || s > train.total + 12) { car.visible = false; continue; }
    car.visible = true;
    var q = trainAt(s);
    car.position.set(q[0], TRAIN_Y + TER(q[0], q[1]), -q[1]);
    car.rotation.y = -q[2];
  }
}

/* ---------- night lamp glow (points) + a few real point lights ---------- */
function buildLampGlow(scene) {
  var MAXP = 56;
  var pg = new THREE.BufferGeometry();
  var pos = new Float32Array(MAXP * 3);
  pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pg.setDrawRange(0, 0);
  var gmat = new THREE.PointsMaterial({ map: texGlow(), color: 0xffd8a0, size: 7.5, sizeAttenuation: true, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  gmat.toneMapped = false;
  var pts = new THREE.Points(pg, gmat);
  pts.frustumCulled = false;
  pts.visible = false; pts.renderOrder = 12;
  scene.add(pts);
  A3.lampPts = pts;
  A3.lampLights = [];
  for (var i = 0; i < 3; i++) {
    var pl = new THREE.PointLight(0xffd39a, 0, 30, 1.5);
    pl.visible = false; scene.add(pl);
    A3.lampLights.push(pl);
  }
}
function updateLampGlow(cx, cz, phase, enabled) {
  // phase: 0 day, 1 dusk, 2 night
  var pts = A3.lampPts; if (!pts) { return; }
  if (!phase) { pts.visible = false; for (var q = 0; q < A3.lampLights.length; q++) { A3.lampLights[q].visible = false; } return; }
  var night = phase === 2;
  // nearest lamps; dusk shows a smaller, softer halo and dimmer point lights
  var arr = [];
  for (var i = 0; i < lampsF.length; i++) {
    var L = lampsF[i];
    var dx = L.x - cx, dy = L.y - (-cz);
    var d2 = dx * dx + dy * dy;
    if (d2 < 130 * 130) { arr.push([d2, L]); }
  }
  arr.sort(function (a, b) { return a[0] - b[0]; });
  var n = Math.min(enabled ? (night ? 44 : 24) : 16, arr.length);
  var pa = pts.geometry.attributes.position;
  for (var k = 0; k < n; k++) {
    var Lm = arr[k][1];
    var lmTY = TER(Lm.x, Lm.y);
    pa.setXYZ(k, Lm._hx !== undefined ? Lm._hx : Lm.x, lmTY + (Lm._hy !== undefined ? Lm._hy : Lm.h - 0.3), Lm._hz !== undefined ? Lm._hz : -Lm.y);
  }
  pa.needsUpdate = true;
  pts.geometry.setDrawRange(0, n);
  pts.visible = true;
  pts.material.opacity = night ? (enabled ? 0.62 : 0.26) : (enabled ? 0.40 : 0.18);
  for (var j = 0; j < A3.lampLights.length; j++) {
    var pl = A3.lampLights[j];
    if (j < n && enabled) {
      var Lp = arr[j][1];
      pl.position.set(Lp._hx !== undefined ? Lp._hx : Lp.x, TER(Lp.x, Lp.y) + ((Lp._hy !== undefined ? Lp._hy : Lp.h) - 0.4), Lp._hz !== undefined ? Lp._hz : -Lp.y);
      pl.intensity = night ? 30 : 12; pl.visible = true;
    } else { pl.intensity = 0; pl.visible = false; }
  }
}

/* [05_render] WebGL renderer, cameras per view, sky/light day-night switching, sun shafts, scissor mirror passes,
   round 13 cinematic post (halation / radial motion blur / filmic grade) + fog scatter + spray particles */

var RND = { renderer: null, canvas: null, w: 1280, h: 720, dpr: 1, cam: null, rearCam: null, sideCam: null, rearTgt: null, sideTgt: null, frameNo: 0, ready: false, stats: { calls: 0, tris: 0 }, shadowOn: true, volOn: true, nightApplied: null, bloomOn: true, bloomStrength: 0.35, haloStrength: 0.35,
  motionBlur: 0, motionBlurTarget: 0, fogSun: null, fogScatterMats: 0, procNoiseMats: 0, gradeP: null, gradeCss: '', useBloomNow: false };
var _v1 = null, _v2 = null;

function initRenderer3D(cv) {
  RND.canvas = cv;
  var r = new THREE.WebGLRenderer({ canvas: cv, antialias: false, powerPreference: 'high-performance', alpha: false });
  r.setPixelRatio(1);
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.0;
  r.outputColorSpace = THREE.SRGBColorSpace;
  RND.renderer = r;
  R3.renderer = r;
  var scene = new THREE.Scene();
  R3.scene = scene; W3.scene = scene;
  _v1 = new THREE.Vector3(); _v2 = new THREE.Vector3();
  // round 13: shared aerial-perspective fog-scatter uniforms (patched into every fogged material via onBeforeCompile)
  RND.fogSun = { dir: { value: new THREE.Vector3(0.3, 0.25, 0.9) }, color: { value: new THREE.Color(0xffe4bc) }, mix: { value: 0.5 } };
  RND.gradeP = { bright: 1.0, contrast: 1.04, sat: 1.08, gain: [1.0, 1.0, 1.0], shadow: [0.0, 0.0, 0.0], halo: 0.3 };
  RND.motionBlur = 0; RND.motionBlurTarget = 0;

  buildSkyAndLights(r, scene);
  buildGround();
  buildAreas();
  buildRoads();
  buildOverpasses();
  buildRoadDetails(W3.texAsphalt);
  buildMarkings();
  buildRoundabouts();
  buildTunnels();
  buildSignAtlases();
  buildBuildings();
  buildTrees();
  buildPolesWires();
  buildSigns();
  buildWallsFences();
  buildPlazaLife();
  buildRail();
  buildStation();
  buildLandmarksR9();
  buildDistantHills();
  buildPlayerCar(scene);
  buildTraffic(scene);
  buildParked(scene);
  buildPedestrians(scene);
  buildTrain(scene);
  buildLampGlow(scene);
  buildSignGlow(scene);
  buildRain(scene);
  buildSpray(scene);
  installCinematicMaterials(scene);
  buildCockpit3D(scene);          // round 14: ETS2-style full 3D cockpit group (layer 1, shown only in view 2)

  // cameras
  var cam = new THREE.PerspectiveCamera(60, 1280 / 720, 0.18, 1700);
  RND.cam = cam; RND.cam.layers.enable(1);
  // mirrors: children of the car group, looking only at layer 2 (big world geometry)
  var rear = new THREE.PerspectiveCamera(23, 2.5, 0.3, 500); rear.layers.set(2); rear.layers.enable(0);
  rear.position.set(0.02, 1.39, -0.30);
  var side = new THREE.PerspectiveCamera(30, 1.15, 0.2, 380); side.layers.set(2); side.layers.enable(0);
  side.position.set(-1.0, 1.13, -0.84);
  var rearT = new THREE.Object3D(); rearT.position.set(0.02, 1.05, 24);
  var sideT = new THREE.Object3D(); sideT.position.set(-4.2, 0.72, 12);
  A3.carG.add(rear); A3.carG.add(side); A3.carG.add(rearT); A3.carG.add(sideT);
  RND.rearCam = rear; RND.sideCam = side; RND.rearTgt = rearT; RND.sideTgt = sideT;

  RND.ready = true;
  if (typeof applyCarType === 'function') { applyCarType(S.carType || 'suv', false); }   // round 10: swap in the saved car (SUV / sedan) and re-parent the mirror cameras
  applySky();
}

function carLocal(cx, cy, a, lx, ly, lz) {
  var cs = Math.cos(a), sn = Math.sin(a);
  return [cx + lx * cs - lz * sn, ly, -cy + lx * sn + lz * cs];
}

/* ---------- low-res bloom (single bright-pass + blur + composite, quarter resolution) ----------
   The scene is rendered into a half-float linear target, bright pixels are blurred at 1/4 res, then the composite
   shader adds the glow and applies the ACES filmic tone map + sRGB transfer that the renderer would normally do. */
function buildBloom() {
  if (R3.bloom) { return; }
  var r = RND.renderer, gl = r.getContext();
  var hf = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  if (!hf) { RND.bloomSupported = false; return; }
  RND.bloomSupported = true;
  var sz = r.getDrawingBufferSize(new THREE.Vector2());
  var w = Math.max(4, Math.floor(sz.x)), h = Math.max(4, Math.floor(sz.y));
  var type = THREE.HalfFloatType;
  var rtScene = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: type, depthBuffer: true, stencilBuffer: false });
  rtScene.texture.colorSpace = THREE.NoColorSpace;
  var qOpt = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: type, depthBuffer: false, stencilBuffer: false };
  var rtA = new THREE.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), qOpt);
  var rtB = new THREE.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), qOpt);
  // round 13: halation (warm red/orange film halation around strong lights) — separate quarter-res bright pass + wider blur
  var rtHaloA = new THREE.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), qOpt);
  var rtHaloB = new THREE.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), qOpt);
  var VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  var matBright = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, threshold: { value: 0.82 } },
    vertexShader: VERT,
    fragmentShader: 'uniform sampler2D tDiffuse; uniform float threshold; varying vec2 vUv;\n' +
      'void main() { vec3 c = texture2D(tDiffuse, vUv).rgb;\n' +
      // round 10: NaN/Inf sanitize + clamp before the bright pass — one NaN specular pixel would smear across the whole bloom
      '  if (!(c.r == c.r) || !(c.g == c.g) || !(c.b == c.b)) c = vec3(0.0);\n' +
      '  c = clamp(c, vec3(0.0), vec3(48.0));\n' +
      '  float l = max(c.r, max(c.g, c.b));\n' +
      '  float k = smoothstep(threshold, threshold + 0.40, l); gl_FragColor = vec4(c * k, 1.0); }',
    depthTest: false, depthWrite: false
  });
  var matBlur = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, dir: { value: new THREE.Vector2() } },
    vertexShader: VERT,
    fragmentShader: 'uniform sampler2D tDiffuse; uniform vec2 dir; varying vec2 vUv;\n' +
      'void main() { vec3 s = texture2D(tDiffuse, vUv).rgb * 0.227;\n' +
      '  s += (texture2D(tDiffuse, vUv + dir * 1.3846).rgb + texture2D(tDiffuse, vUv - dir * 1.3846).rgb) * 0.3162;\n' +
      '  s += (texture2D(tDiffuse, vUv + dir * 3.2308).rgb + texture2D(tDiffuse, vUv - dir * 3.2308).rgb) * 0.0702;\n' +
      '  gl_FragColor = vec4(s, 1.0); }',
    depthTest: false, depthWrite: false
  });
  var matComp = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: null }, tBloom: { value: null }, tHalo: { value: null }, strength: { value: 0.35 }, halo: { value: 0.35 }, exposure: { value: 1.0 }, blur: { value: 0.0 },
      gBright: { value: 1.0 }, gContrast: { value: 1.04 }, gSat: { value: 1.08 }, gGain: { value: new THREE.Vector3(1, 1, 1) }, gShadow: { value: new THREE.Vector3(0, 0, 0) }
    },
    vertexShader: VERT,
    fragmentShader: 'uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tHalo; uniform float strength; uniform float halo; uniform float exposure; uniform float blur;\n' +
      'uniform float gBright; uniform float gContrast; uniform float gSat; uniform vec3 gGain; uniform vec3 gShadow; varying vec2 vUv;\n' +
      'vec3 RRTAndODTFit(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }\n' +
      'vec3 aces(vec3 color) {\n' +
      '  const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));\n' +
      '  const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));\n' +
      '  color *= exposure / 0.6; color = inM * color; color = RRTAndODTFit(color); color = outM * color; return clamp(color, 0.0, 1.0); }\n' +
      'vec3 toSRGB(vec3 c) { return mix(pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) * 1.055 - 0.055, c * 12.92, step(c, vec3(0.0031308))); }\n' +
      'float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }\n' +
      // round 13 cinematic grade in display space: brightness, saturation, contrast, warm gain + cool shadow split tone
      'vec3 grade(vec3 c) {\n' +
      '  c *= gBright;\n' +
      '  float l = lum(c); c = mix(vec3(l), c, gSat);\n' +
      '  c = (c - 0.5) * gContrast + 0.5;\n' +
      '  c = c * gGain + gShadow * (1.0 - clamp(lum(clamp(c, 0.0, 1.0)), 0.0, 1.0));\n' +
      '  return clamp(c, 0.0, 1.0); }\n' +
      'void main() {\n' +
      '  vec2 dir = vUv - 0.5;\n' +
      '  vec3 base;\n' +
      // round 13: radial speed blur toward the screen edges at high speed (0 below ~60 km/h: uniform blur = 0)
      '  if (blur > 0.0002) {\n' +
      '    float edge = smoothstep(0.14, 0.68, length(dir));\n' +
      '    float rad = blur * edge;\n' +
      '    vec3 acc = vec3(0.0); float ws = 0.0;\n' +
      '    for (int i = 0; i < 7; i++) {\n' +
      '      float t = float(i) / 6.0;\n' +
      '      vec3 s = texture2D(tScene, vUv - dir * (rad * t)).rgb;\n' +
      '      if (!(s.r == s.r) || !(s.g == s.g) || !(s.b == s.b)) s = vec3(0.0);\n' +
      '      s = clamp(s, vec3(0.0), vec3(64.0));\n' +
      '      float w = 1.0 - 0.55 * t; acc += s * w; ws += w;\n' +
      '    }\n' +
      '    base = acc / ws;\n' +
      '  } else { base = texture2D(tScene, vUv).rgb; if (!(base.r == base.r) || !(base.g == base.g) || !(base.b == base.b)) base = vec3(0.0); }\n' +
      '  vec3 bl = texture2D(tBloom, vUv).rgb;\n' +
      '  vec3 hl = texture2D(tHalo, vUv).rgb;\n' +
      '  if (!(hl.r == hl.r) || !(hl.g == hl.g) || !(hl.b == hl.b)) hl = vec3(0.0);\n' +
      '  vec3 c = base + bl * strength + hl * halo;\n' +
      '  gl_FragColor = vec4(grade(toSRGB(aces(c))), 1.0); }',
    depthTest: false, depthWrite: false, toneMapped: false
  });
  // round 13: halation bright pass — warm red/orange tint on strong lights, blurred wider than the bloom
  var matHaloBright = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, threshold: { value: 0.62 } },
    vertexShader: VERT,
    fragmentShader: 'uniform sampler2D tDiffuse; uniform float threshold; varying vec2 vUv;\n' +
      'void main() { vec3 c = texture2D(tDiffuse, vUv).rgb;\n' +
      '  if (!(c.r == c.r) || !(c.g == c.g) || !(c.b == c.b)) c = vec3(0.0);\n' +
      '  c = clamp(c, vec3(0.0), vec3(32.0));\n' +
      '  float l = max(c.r, max(c.g, c.b));\n' +
      '  float k = smoothstep(threshold, threshold + 0.55, l); gl_FragColor = vec4(c * k * vec3(1.0, 0.30, 0.11), 1.0); }',
    depthTest: false, depthWrite: false
  });
  var quadScene = new THREE.Scene();
  var quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  var quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), matBright);
  quad.frustumCulled = false;
  quadScene.add(quad);
  R3.bloom = { rtScene: rtScene, rtA: rtA, rtB: rtB, rtHaloA: rtHaloA, rtHaloB: rtHaloB, matBright: matBright, matBlur: matBlur, matComp: matComp, matHaloBright: matHaloBright, quadScene: quadScene, quadCam: quadCam, quad: quad, w: w, h: h, scale: w / Math.max(1, RND.w) };
}
function resizeBloom() {
  if (!R3.bloom || !RND.renderer) { return; }
  var sz = RND.renderer.getDrawingBufferSize(new THREE.Vector2());
  var w = Math.max(4, Math.floor(sz.x)), h = Math.max(4, Math.floor(sz.y));
  if (w === R3.bloom.w && h === R3.bloom.h) { return; }
  R3.bloom.w = w; R3.bloom.h = h; R3.bloom.scale = w / Math.max(1, RND.w);
  R3.bloom.rtScene.setSize(w, h);
  var qw = Math.max(2, w >> 2), qh = Math.max(2, h >> 2);
  R3.bloom.rtA.setSize(qw, qh); R3.bloom.rtB.setSize(qw, qh);
  R3.bloom.rtHaloA.setSize(qw, qh); R3.bloom.rtHaloB.setSize(qw, qh);
}
function bloomPass(renderer, mat, target) {
  var B = R3.bloom;
  B.quad.material = mat;
  renderer.setRenderTarget(target);
  renderer.render(B.quadScene, B.quadCam);
}

/* ---------- apply time-of-day look (0 day / 1 dusk / 2 night): sky, env, fog, lights, emissives ---------- */
function applySky() {
  if (!R3.scene || !RND.renderer) { return; }   // headless logic tests have no WebGL scene
  var scene = R3.scene, r = RND.renderer, night = !!S.night, dusk = !!S.dusk && !night;
  var phase = night ? 2 : (dusk ? 1 : 0);
  RND.nightApplied = night; RND.duskApplied = dusk; RND.phase = phase;
  var sky = phase === 2 ? R3.skyNight : (phase === 1 ? R3.skyDusk : R3.skyDay);
  if (!sky || !sky.bg) {
    sky = getSkyTexture(phase, r, R3.pmrem);
    if (phase === 2) { R3.skyNight = sky; } else if (phase === 1) { R3.skyDusk = sky; }
  }
  scene.background = sky.bg;
  scene.environment = sky.env || null;
  var fogHex;
  // round 13: per-phase filmic grade parameters (applied in the bloom composite shader; CSS filter is only the fallback)
  var gp = RND.gradeP || (RND.gradeP = { bright: 1, contrast: 1.04, sat: 1.08, gain: [1, 1, 1], shadow: [0, 0, 0], halo: 0.3 });
  function setGrade(b, c, s, g0, g1, g2, s0, s1, s2) { gp.bright = b; gp.contrast = c; gp.sat = s; gp.gain[0] = g0; gp.gain[1] = g1; gp.gain[2] = g2; gp.shadow[0] = s0; gp.shadow[1] = s1; gp.shadow[2] = s2; }
  if (phase === 2) {
    scene.backgroundIntensity = 0.9; scene.environmentIntensity = 0.16;
    fogHex = 0x18233a;
    scene.fog.color.setHex(fogHex); scene.fog.near = 90; scene.fog.far = 540;
    A3.sun.color.setHex(0x9fb4e8); A3.sun.intensity = 0.45;
    A3.hemi.color.setHex(0x2a3a5c); A3.hemi.groundColor.setHex(0x14161c); A3.hemi.intensity = 0.55;
    A3.amb.intensity = 0.05;
    r.toneMappingExposure = 0.96;
    RND.bloomStrength = 0.62; RND.bloomThreshold = 0.72; RND.haloStrength = 0.85; gp.halo = 0.85;
    setGrade(1.01, 1.06, 1.06, 0.97, 0.995, 1.055, 0.0, 0.005, 0.020);
  } else if (phase === 1) {
    // round 13 evening: very low orange sun (DUSK_EL 6 deg), long backlight shadows, warm Mie haze
    scene.backgroundIntensity = 1.0; scene.environmentIntensity = 0.44;
    fogHex = 0xd59a74;
    scene.fog.color.setHex(fogHex); scene.fog.near = 140; scene.fog.far = 680;
    A3.sun.color.setHex(0xffa14e); A3.sun.intensity = 3.15;
    A3.hemi.color.setHex(0xdfa886); A3.hemi.groundColor.setHex(0x544648); A3.hemi.intensity = 1.26;
    A3.amb.intensity = 0.11;
    r.toneMappingExposure = 1.02;
    RND.bloomStrength = 0.30; RND.bloomThreshold = 0.96; RND.haloStrength = 0.56; gp.halo = 0.56;
    setGrade(1.01, 1.07, 1.16, 1.045, 1.0, 0.94, 0.006, 0.0, 0.022);
  } else {
    // round 13 day: lower afternoon sun (SUN_EL 17 deg) — warm backlight, long shadows, slightly warmer fill
    scene.backgroundIntensity = 1.0; scene.environmentIntensity = 0.52;
    fogHex = 0xc4d4de;
    scene.fog.color.setHex(fogHex); scene.fog.near = 210; scene.fog.far = 860;
    A3.sun.color.setHex(0xffe2b8); A3.sun.intensity = 3.05;
    A3.hemi.color.setHex(0xc4d6f0); A3.hemi.groundColor.setHex(0x968f80); A3.hemi.intensity = 1.74;
    A3.amb.intensity = 0.19;
    r.toneMappingExposure = 1.0;
    RND.bloomStrength = 0.24; RND.bloomThreshold = 0.90; RND.haloStrength = 0.22; gp.halo = 0.22;
    setGrade(1.005, 1.045, 1.10, 1.03, 1.0, 0.965, 0.0, 0.004, 0.014);
  }
  // round 11: rain weather — overcast light, thick grey haze, dimmed sun; laid on top of the time-of-day phase
  var rain = !!S.rain;
  if (rain) {
    fogHex = phase === 2 ? 0x1d2630 : (phase === 1 ? 0x87817f : 0x8f9aa4);
    scene.fog.color.setHex(fogHex); scene.fog.near = phase === 2 ? 45 : 50; scene.fog.far = phase === 2 ? 300 : 380;
    scene.backgroundIntensity = phase === 2 ? 0.45 : 0.52; scene.environmentIntensity *= 0.45;
    if (scene.background && scene.background.isTexture && 'backgroundBlurriness' in scene) { scene.backgroundBlurriness = 0.55; }
    A3.sun.intensity *= 0.22;
    A3.hemi.intensity *= 0.78; A3.hemi.color.setHex(phase === 1 ? 0xb4b0ae : 0xa6b2c0);
    r.toneMappingExposure = phase === 2 ? 0.92 : 0.90;
    RND.bloomStrength = phase === 2 ? 0.55 : 0.18;
    RND.haloStrength = phase === 2 ? 0.78 : (phase === 1 ? 0.60 : 0.52); gp.halo = RND.haloStrength;
    if (phase === 2) { setGrade(0.92, 1.06, 0.55, 0.98, 1.0, 1.04, 0, 0.004, 0.018); }
    else if (phase === 1) { setGrade(0.90, 1.05, 0.60, 1.0, 0.99, 0.99, 0.004, 0.004, 0.016); }
    else { setGrade(0.90, 1.04, 0.55, 0.99, 1.0, 1.015, 0.004, 0.006, 0.012); }
  } else if (scene && 'backgroundBlurriness' in scene) { scene.backgroundBlurriness = 0; }
  // round 13: aerial perspective (Mie-like forward scattering toward the sun) — uniforms for the patched fog_fragment
  if (RND.fogSun) {
    var sdir = phase === 2 ? moonDir3() : (phase === 1 ? duskDir3() : sunDir3());
    RND.fogSun.dir.value.copy(sdir);
    if (rain) { RND.fogSun.color.value.setHex(phase === 2 ? 0x2c3a4c : 0xcfc3b6); RND.fogSun.mix.value = phase === 2 ? 0.15 : 0.45; }
    else if (phase === 2) { RND.fogSun.color.value.setHex(0x93a4c4); RND.fogSun.mix.value = 0.32; }
    else if (phase === 1) { RND.fogSun.color.value.setHex(0xffac6e); RND.fogSun.mix.value = 0.88; }
    else { RND.fogSun.color.value.setHex(0xffe6c2); RND.fogSun.mix.value = 0.58; }
  }
  // soft per-phase colour grade: in-shader filmic grade when the bloom composite is active; CSS filter only as fallback
  if (RND.canvas && RND.canvas.style) {
    var grade = phase === 2 ? 'saturate(1.05) contrast(1.06) brightness(1.01)'
      : (phase === 1 ? 'saturate(1.16) contrast(1.06) brightness(1.01)' : 'saturate(1.10) contrast(1.035) brightness(1.005)');
    if (rain) { grade = phase === 2 ? 'saturate(0.55) contrast(1.06) brightness(0.92)' : (phase === 1 ? 'saturate(0.6) contrast(1.05) brightness(0.90)' : 'saturate(0.55) contrast(1.04) brightness(0.90)'); }
    RND.gradeCss = grade;
    RND.canvas.style.filter = (RND.useBloomNow && RND.volOn && RND.bloomOn) ? '' : grade;
  }
  // window / sign emissives (all facade variants)
  var wallEmi = phase === 2 ? 1.0 : (phase === 1 ? 0.50 : 0);
  for (var kk in W3.mats) {
    if (kk.indexOf('wall_') === 0) { W3.mats[kk].emissiveIntensity = wallEmi; }
  }
  if (W3.mats.station) { W3.mats.station.emissiveIntensity = phase === 2 ? 0.55 : (phase === 1 ? 0.30 : 0); }
  // round 7: warm shopfront window glow at dusk (cozy evening street), white again at night / day
  if (W3.mats.routeBoard) { W3.mats.routeBoard.emissiveIntensity = phase === 2 ? 0.38 : (phase === 1 ? 0.20 : 0.06); }
  for (var sk = 0; sk < 2; sk++) {
    var sm2 = W3.mats['wall_shop' + (sk ? '1' : '')];
    if (!sm2) { continue; }
    if (phase === 1) { sm2.emissive.setHex(0xffb066); sm2.emissiveIntensity = 0.60; }
    else { sm2.emissive.setHex(0xffffff); sm2.emissiveIntensity = phase === 2 ? 1.0 : 0; }
  }
  if (W3.mats.signs) { W3.mats.signs.emissiveIntensity = phase === 2 ? 0.30 : (phase === 1 ? 0.16 : 0); }
  // round 9: landmark sign faces (station facade, CGV, 충무병원, 응급의료센터, 금곡초) glow softly at night
  var r9m = ['stationFacade', 'cgvSign', 'chungmuSign', 'emerSign', 'geumgokSign'];
  for (var r9i = 0; r9i < r9m.length; r9i++) {
    var r9mat = W3.mats[r9m[r9i]];
    if (r9mat) { r9mat.emissiveIntensity = phase === 2 ? 0.50 : (phase === 1 ? 0.26 : 0); }
  }
  if (W3.mats.signs2) { W3.mats.signs2.emissiveIntensity = phase === 2 ? 0.22 : (phase === 1 ? 0.12 : 0); }
  if (W3.mats.arch) { for (var a = 0; a < W3.mats.arch.length; a++) { W3.mats.arch[a].emissiveIntensity = phase === 2 ? 0.72 : (phase === 1 ? 0.40 : 0); } }
  if (W3.mats.signShop) {
    var sc = phase === 2 ? [0.84, 0.80, 0.72] : (phase === 1 ? [0.90, 0.88, 0.84] : [0.92, 0.92, 0.92]);
    for (var spg = 0; spg < SHOP_ATLASES.length; spg++) {
      var smp = W3.mats['signShop' + spg];
      if (smp) { smp.color.setRGB(sc[0], sc[1], sc[2]); }
    }
  }
  if (W3.mats.leaf) {
    var lc = phase === 2 ? [0.05, 0.065, 0.115] : (phase === 1 ? [1.05, 0.74, 0.58] : [1.02, 1.03, 0.98]);
    W3.mats.leaf.color.setRGB(lc[0], lc[1], lc[2]);
    // round 15: backlit translucency + wind-sway leaf shader uniforms (sun direction, fog, Mie scatter)
    var lu = W3.mats.leaf.uniforms;
    if (lu) {
      var ld = phase === 2 ? moonDir3() : (phase === 1 ? duskDir3() : sunDir3());
      lu.uTint.value.setRGB(lc[0], lc[1], lc[2]);
      lu.uSunDir.value.copy(ld);
      lu.uSunCol.value.setHex(phase === 2 ? 0x9fb4e8 : (phase === 1 ? 0xffa14e : 0xffe2b8));
      lu.uSunAmt.value = (phase === 2 ? 0.06 : (phase === 1 ? 1.10 : 0.42)) * (rain ? 0.30 : 1.0);
      if (scene.fog) { lu.uFogColor.value.copy(scene.fog.color); lu.uFogNear.value = scene.fog.near; lu.uFogFar.value = scene.fog.far; }
      if (RND.fogSun) { lu.uFogSunDir.value.copy(RND.fogSun.dir.value); lu.uFogSunColor.value.copy(RND.fogSun.color.value); lu.uFogSunMix.value = RND.fogSun.mix.value; }
    }
  }
  // car lamps (headlights come on at dusk and night; tail/brake/reverse follow the live brake state in updatePlayerCarVisual)
  // round 10: both the SUV and the sedan materials get the phase values so switching cars at any time of day stays consistent
  var cms = [A3.carMats];
  if (A3.sedMats && A3.sedMats !== A3.carMats) { cms.push(A3.sedMats); }
  for (var cmi = 0; cmi < cms.length; cmi++) {
    var cm = cms[cmi];
    if (!cm) { continue; }
    cm.led.emissiveIntensity = phase === 2 ? 2.6 : (phase === 1 ? 2.0 : 1.15);
    // keep the body's mirror-like sun/env reflection from blowing out into the bloom at dusk (round 15: softer clearcoat)
    cm.body.envMapIntensity = phase === 2 ? 0.32 : (phase === 1 ? 0.34 : 0.86);
    cm.body.roughness = phase === 1 ? 0.42 : 0.24;
    if ('clearcoatRoughness' in cm.body) { cm.body.clearcoatRoughness = phase === 1 ? 0.24 : (phase === 2 ? 0.10 : 0.09); }
    if (cm.glass) { cm.glass.envMapIntensity = phase === 2 ? 0.7 : (phase === 1 ? 0.62 : 1.15); cm.glass.roughness = phase === 1 ? 0.14 : 0.06; }
    if (cm.tail) { cm.tail.emissiveIntensity = phase === 2 ? 2.1 : (phase === 1 ? 1.5 : 0.55); }
  }
  // round 14: headlight switch (L) — auto follows dusk/night, low beam on, high beam on, or off; drives the real 3D light intensity
  var headOn = (typeof headlightOn === 'function') ? headlightOn() : (phase >= 1);
  var hiBeam = (typeof highBeamOn === 'function') ? highBeamOn() : false;
  var hlInt = hiBeam ? (phase === 2 ? 54 : 42) : (phase === 2 ? 32 : (phase === 1 ? 22 : 26));
  var glowBase = (S.carType === 'sedan') ? 0.36 : 0.40;
  for (var h = 0; h < A3.headSpots.length; h++) {
    A3.headSpots[h].intensity = headOn ? hlInt : 0;
    A3.headSpots[h].angle = hiBeam ? 0.52 : 0.40;
    A3.headSpots[h].distance = hiBeam ? 88 : 60;
    A3.headSpots[h].color.setHex(hiBeam ? 0xf2f6ff : 0xfff0d0);
  }
  for (var g = 0; g < A3.headGlow.length; g++) {
    A3.headGlow[g].visible = headOn;
    if (A3.headGlow[g].material) { A3.headGlow[g].material.opacity = hiBeam ? 0.86 : (phase === 2 ? 0.55 : 0.40); }
    A3.headGlow[g].scale.set(glowBase * (hiBeam ? 1.55 : 1), glowBase * (hiBeam ? 1.5 : 0.60), 1);
  }
  for (var c = 0; c < A3.cones.length; c++) {
    A3.cones[c].visible = headOn && RND.volOn;
    if (A3.cones[c].material) {
      var cOp = hiBeam ? 0.36 : (phase === 2 ? 0.28 : 0.18);
      var cMat = A3.cones[c].material;
      if (cMat.uniforms && cMat.uniforms.uOpacity) { cMat.uniforms.uOpacity.value = cOp; if (cMat.uniforms.uColor) { cMat.uniforms.uColor.value.setHex(hiBeam ? 0xeef4ff : 0xfff0d0); } }
      else { cMat.opacity = cOp; }
    }
    A3.cones[c].scale.set(hiBeam ? 1.18 : 1, hiBeam ? 1.18 : 1, 1);
  }
  if (A3.pedMats) {
    var pc = phase === 2 ? [0.52, 0.56, 0.70] : (phase === 1 ? [0.88, 0.80, 0.74] : [1.0, 1.0, 1.0]);
    for (var v = 0; v < A3.pedMats.length; v++) {
      for (var f = 0; f < A3.pedMats[v].length; f++) { A3.pedMats[v][f].color.setRGB(pc[0], pc[1], pc[2]); }
    }
  }
  // distant ridge layers blend into this phase's haze
  recolorHills(fogHex, phase);
  if (A3.signGlow) { A3.signGlow.visible = phase >= 1; A3.signGlow.material.opacity = phase === 2 ? 0.30 : 0.16; }
  if (A3.traf) {
    A3.traf.tails.material.color.setHex(phase >= 1 ? 0xff2d20 : 0x9a2018);
    if (A3.traf.heads) { A3.traf.heads.material.emissiveIntensity = phase === 2 ? 1.6 : (phase === 1 ? 1.0 : 0.25); }
  }
  applyFillVisibility();
  RND.renderer.shadowMap.enabled = RND.shadowOn;
  A3.sun.castShadow = RND.shadowOn;
  if (A3.sunRays) { A3.sunRays.visible = false; }
  RND.rainApplied = rain;
  updateSkyDomeUniforms(phase, rain);
  applyWeather();
}

/* round 11: weather layer — swaps the wet asphalt material in/out, darkens the wet pavement, shows/hides the rain streaks */
function applyWeather() {
  if (!R3.scene) { return; }
  var rain = !!S.rain;
  if (W3.roadMesh && W3.mats.roadWet && W3.mats.road) { W3.roadMesh.material = rain ? W3.mats.roadWet : W3.mats.road; }
  if (W3.wearMesh && W3.mats.roadWearWet && W3.mats.roadWear) { W3.wearMesh.material = rain ? W3.mats.roadWearWet : W3.mats.roadWear; }   // round 12: wet wear layer
  if (W3.mats.sidewalk) { W3.mats.sidewalk.color.setScalar(rain ? 0.78 : 1.0); }
  if (W3.mats.road) { W3.mats.road.color.setScalar(rain ? 0.80 : 1.0); }
  if (W3.mats.roadWet) { W3.mats.roadWet.color.setScalar(rain ? 1.0 : 1.0); }
  if (A3.rainMesh) { A3.rainMesh.visible = rain; }
}

/* round 11: falling rain streaks — one LineSegments draw call, positions computed in the vertex shader relative to the
   moving camera and the car's velocity (so at speed the streaks slant and rush backwards past the windows) */
function buildRain(scene) {
  var N = 2200;
  var seed = new Float32Array(N * 2 * 3), tip = new Float32Array(N * 2), pos = new Float32Array(N * 2 * 3);
  for (var i = 0; i < N; i++) {
    var sx = Math.random(), sy = Math.random(), sz = Math.random();
    for (var j = 0; j < 2; j++) {
      var k = i * 2 + j;
      seed[k * 3] = sx; seed[k * 3 + 1] = sy; seed[k * 3 + 2] = sz; tip[k] = j;
    }
  }
  var g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  g.setAttribute('aTip', new THREE.BufferAttribute(tip, 1));
  var mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() },
      uBox: { value: new THREE.Vector3(70, 22, 70) }, uFall: { value: 17.0 }, uLen: { value: 1.15 },
      uColor: { value: new THREE.Color(0xdde8f3) }
    },
    vertexShader: [
      'uniform float uTime; uniform vec3 uCam; uniform vec3 uVel; uniform vec3 uBox; uniform float uFall; uniform float uLen;',
      'attribute vec3 aSeed; attribute float aTip; varying float vA;',
      'void main() {',
      '  float sp = 0.70 + 0.60 * aSeed.x;',
      '  vec3 vrel = vec3(-uVel.x, -uFall * sp, -uVel.z);',
      '  vec3 base = mod(aSeed * uBox + vrel * uTime, uBox);',
      '  vec3 w = base + vec3(uCam.x - uBox.x * 0.5, uCam.y - 3.0, uCam.z - uBox.z * 0.5);',
      '  w += normalize(vrel) * (aTip * uLen * (0.65 + 0.75 * aSeed.z));',
      '  vec4 mv = viewMatrix * vec4(w, 1.0);',
      '  float dist = length(mv.xyz);',
      '  vA = (0.20 + 0.42 * aSeed.y) * smoothstep(80.0, 8.0, dist) * smoothstep(0.45, 2.0, dist);',
      '  gl_Position = projectionMatrix * mv;',
      '}'
    ].join('\n'),
    fragmentShader: 'uniform vec3 uColor; varying float vA; void main() { gl_FragColor = vec4(uColor, vA); }',
    transparent: true, depthWrite: false, depthTest: true, fog: false
  });
  var mesh = new THREE.LineSegments(g, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 12; mesh.visible = false;
  scene.add(mesh);
  A3.rainMesh = mesh;
  RND.rainT = 0;
}
function updateRainVisual(dt) {
  var m = A3.rainMesh;
  if (!m || !m.material) { return; }
  if (!m.visible) { return; }
  RND.rainT = (RND.rainT || 0) + dt;
  var u = m.material.uniforms;
  u.uTime.value = RND.rainT;
  if (RND.cam) { u.uCam.value.copy(RND.cam.position); }
  var c = S.car;
  var vx = Math.sin(c.a) * c.v + Math.cos(c.a) * (c.vl || 0);
  var vy = Math.cos(c.a) * c.v - Math.sin(c.a) * (c.vl || 0);
  u.uVel.value.set(vx, 0, -vy);
}

function applyFillVisibility() {
  for (var i = 0; i < W3.fillMeshes.length; i++) { W3.fillMeshes[i].visible = !!S.fillOn; }
}

/* ---------- cameras ---------- */
function setupCameraForView() {
  var cam = RND.cam, c = S.car, w = RND.w, h = RND.h;
  var aspect = w / h;
  var view = S.state === 'start' ? 1 : S.view;
  var baseFov, px, py, pz, tx, ty, tz;
  if (view === 1) {          // chase — round 13: lower, mid-angle follow camera (was 3.05 / 7.8) for a stronger backlit silhouette
    baseFov = aspect < 1 ? 66 : 56; px = 0; py = 2.62 + (aspect < 1 ? 0.55 : 0); pz = 7.5; tx = 0; ty = 1.22; tz = -7;
  } else if (view === 0) {   // hood
    baseFov = aspect < 1 ? 66 : 62; px = 0; py = aspect < 1 ? 1.60 : 1.50; pz = aspect < 1 ? -0.50 : -0.62; tx = 0; ty = aspect < 1 ? 1.0 : 0.86; tz = -16;
  } else {                   // cockpit — round 14: 3D driver's seat framing tuned around the 3D cockpit group
    baseFov = aspect < 1 ? 64 : 62; px = -0.31; py = 1.215; pz = 0.16; tx = -0.31; ty = aspect < 1 ? 0.74 : 0.60; tz = -16;
  }
  // keep horizontal field reasonable on portrait screens
  var fov = baseFov;
  if (aspect < 1.0) { fov = Math.min(84, 2 * Math.atan(Math.tan(baseFov * DEG / 2) * Math.pow(1 / aspect, 0.26)) / DEG); }
  cam.fov = fov; cam.aspect = aspect;
  cam.near = view === 1 ? 0.3 : 0.14; cam.far = 1700;
  cam.updateProjectionMatrix();
  // round 8: the chase camera orbits on the damped camera heading (S.camYaw) instead of snapping to the body every frame,
  // so the SUV visibly swings into the turn before the view glides around behind it. Hood/cockpit stay locked to the body.
  var camYaw = c.a, lookYaw = c.a;
  if (view === 1 && S.camYaw !== undefined && S.camYaw !== null) {
    camYaw = S.camYaw;
    var lagY = c.a - camYaw; while (lagY > Math.PI) { lagY -= 2 * Math.PI; } while (lagY < -Math.PI) { lagY += 2 * Math.PI; }
    lookYaw = camYaw + lagY * 0.30;     // gaze leans part-way toward the real heading so the road ahead stays centred
  }
  var p, t;
  if (view === 1) {
    p = carLocal(c.x, c.y, camYaw, px, py, pz); t = carLocal(c.x, c.y, lookYaw, tx, ty, tz);
    if (S.state === 'start') { p = carLocal(c.x, c.y, c.a, 1.9, 2.3, 5.2); t = carLocal(c.x, c.y, c.a, -0.4, 1.0, -2); }
  } else {
    // round 10: hood / cockpit cameras ride the terrain pitch with the body (local y/z rotated about the X axis)
    var pitch = S.state === 'drive' ? (c.slopePitch || 0) : 0;
    var cp = Math.cos(pitch), sp = Math.sin(pitch);
    p = carLocal(c.x, c.y, camYaw, px, py * cp - pz * sp, pz);
    t = carLocal(c.x, c.y, lookYaw, tx, ty * cp - tz * sp, tz);
  }
  // round 9/10: elevated road overpass + real terrain — camera and look target ride up with the car (carY = TER + overpass)
  var cYv = c.carY || 0;
  p[1] += cYv; t[1] += cYv;
  if (view === 1 && S.state !== 'start') {
    // the chase camera also follows the ground under itself so it neither sinks into a rise nor floats over a crest
    var cT = (c.terrainY !== undefined) ? c.terrainY : TER(c.x, c.y);
    p[1] += TER(p[0], -p[2]) - cT;
    t[1] += TER(t[0], -t[2]) - cT;
  }
  // round 13: cinematic camera shake — decaying impulses (collisions / slope / bridge / curb kicks in S.shake) plus the
  // continuous road / speed / off-road micro-vibration (S.shakeDrive). Multi-frequency deterministic jitter, 0 at standstill.
  S._camShake = 0;
  if (S.state === 'drive') {
    var shk = (S.shake || 0) + (S.shakeDrive || 0);
    if (shk > 0.001 && Math.abs(c.v) >= 0.3) {
      var ts = S.t;
      var jx = Math.sin(ts * 47.0) * 0.52 + Math.sin(ts * 79.3 + 1.7) * 0.30 + Math.sin(ts * 113.1 + 0.4) * 0.18;
      var jy = Math.sin(ts * 53.7 + 0.9) * 0.52 + Math.sin(ts * 88.1 + 2.6) * 0.30 + Math.sin(ts * 127.7 + 1.1) * 0.18;
      var amp = shk * 0.060;
      p[1] += jy * amp; p[0] += jx * amp * 0.62;
      S._camShake = shk; S._camJitX = jx; S._camJitY = jy;
    }
  }
  if (RND.freeCam) { p = RND.freeCam.p; t = RND.freeCam.t; cam.fov = RND.freeCam.fov || 40; if (RND.freeCam.far) { cam.far = RND.freeCam.far; } cam.updateProjectionMatrix(); }
  cam.position.set(p[0], p[1], p[2]);
  cam.lookAt(t[0], t[1], t[2]);
  // round 13: tiny rotational component of the camera shake (roll + pitch), kept subtle so it never feels queasy
  if (!RND.freeCam && S._camShake > 0 && S.state === 'drive') {
    cam.rotateZ((S._camJitX || 0) * S._camShake * 0.0048);
    cam.rotateX((S._camJitY || 0) * S._camShake * 0.0036);
  }
  // round 8: body-mounted views (hood / cockpit) get a very subtle roll lean from the suspension roll (max ~1.2 deg)
  if (view !== 1 && !RND.freeCam && S.state === 'drive' && A3.carDyn && A3.carDyn.r) {
    cam.rotateZ(clamp(A3.carDyn.r * 0.45, -0.022, 0.022));
    // round 11: decoupled cabin suspension — softer nod (pitch) + sway (roll) from A3.cabinDyn, plus the spring bump offset
    var cab = A3.cabinDyn;
    if (cab) {
      cam.rotateX(clamp(cab.p * 0.85, -0.045, 0.030));
      cam.rotateZ(clamp((cab.r - A3.carDyn.r) * 0.55 + cab.r * 0.35, -0.030, 0.030));
      cam.position.y += clamp(cab.y || 0, -0.05, 0.05);
    }
  }
}

/* ---------- sun position, shadows follow the car, volumetric sun shafts ---------- */
function duskDir3() {
  var az = SUN_AZ, el = DUSK_EL;
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
}
function updateSunAndShadow() {
  var c = S.car, night = !!S.night, dusk = !!S.dusk && !night;
  var dir = night ? moonDir3() : (dusk ? duskDir3() : sunDir3());
  var cp = carLocal(c.x, c.y, 0, 0, 0, 0);     // car x,z in three
  var cx = c.x, cz = -c.y;
  // shadow box follows the car, shifted ahead along the heading so the far edge lands in the fog
  var fwdX = Math.sin(c.a), fwdZ = -Math.cos(c.a);
  var tx2 = cx + fwdX * 45, tz2 = cz + fwdZ * 45;
  A3.sun.position.set(tx2 + dir.x * 300, dir.y * 300, tz2 + dir.z * 300);
  A3.sun.target.position.set(tx2, c.carY || 0, tz2);
  A3.sun.target.updateMatrixWorld();
  A3.sun.shadow.needsUpdate = true;

  // sun glare sprite & shafts (day & low evening sun) — round 13: stronger warm rim / halo at dusk
  if (!night) {
    A3.sunSprite.visible = true;
    A3.sunSprite.material.color.setHex(dusk ? 0xffa85c : 0xfff3d8);
    A3.sunSprite.material.opacity = dusk ? 0.58 : 0.60;
    A3.sunSprite.position.set(cx + dir.x * 900, dir.y * 900, cz + dir.z * 900);
    if (A3.sunHalo) {
      A3.sunHalo.visible = true;
      A3.haloMat.color.setHex(dusk ? 0xff9450 : 0xfff0d4);
      A3.haloMat.opacity = dusk ? 0.34 : 0.19;
      A3.sunHalo.scale.set(dusk ? 780 : 660, dusk ? 780 : 660, 1);
      A3.sunHalo.position.set(cx + dir.x * 900, dir.y * 900, cz + dir.z * 900);
    }
    _v1.set(cx + dir.x * 100, dir.y * 100, cz + dir.z * 100).project(RND.cam);
    var inFront = _v1.z < 1 && _v1.z > -1;
    var vis = 0;
    if (inFront) {
      var ex = Math.max(Math.abs(_v1.x), Math.abs(_v1.y));
      vis = clamp((1.85 - ex) / 1.0, 0, 1);
    }
    var elS = dusk ? Math.sin(DUSK_EL) : SUNZ;
    var elF = clamp(1.15 - elS * 1.4, 0.35, 1.0);
    var on = RND.volOn && S.state !== 'start' && vis > 0.02;
    if (A3.sunRays) {
      A3.sunRays.visible = on;
      if (on) {
        A3.raysMat.color.setHex(dusk ? 0xffb878 : 0xfff7e6);
        A3.sunRays.position.set(cx + dir.x * 900, dir.y * 900, cz + dir.z * 900);
        A3.raysMat.opacity = (0.50 + 0.10 * Math.sin(S.t * 0.35)) * vis * elF * (dusk ? 0.86 : 1.0);
        A3.raysMat.rotation = S.t * 0.005;
      }
    }
  } else {
    A3.sunSprite.visible = false;
    if (A3.sunHalo) { A3.sunHalo.visible = false; }
    if (A3.sunRays) { A3.sunRays.visible = false; }
  }
}

/* ---------- one frame of 3D ---------- */
function render3D(dt) {
  if (!RND.ready) { return; }
  if (RND.nightApplied !== !!S.night || RND.duskApplied !== !!S.dusk || RND.rainApplied !== !!S.rain) { applySky(); }
  var r = RND.renderer, scene = R3.scene;
  RND.frameNo++;
  var hideExt = (S.view === 2 && S.state === 'drive');
  if (A3.carExt) { for (var ei = 0; ei < A3.carExt.length; ei++) { A3.carExt[ei].visible = !hideExt; } }
  updatePlayerCarVisual(dt);
  updateRainVisual(dt);
  if (W3.mats.leaf && W3.mats.leaf.uniforms) { W3.mats.leaf.uniforms.uTime.value = (RND.leafT = (RND.leafT || 0) + (dt || 0.016)); }
  if (A3.skyDome) { A3.skyDome.material.uniforms.uTime.value = RND.leafT || 0; }
  updateSpray(dt);
  updateTrafficVisual();
  updateTrainVisual();
  updateSignals(S.t);
  setupCameraForView();
  var cx = S.car.x, cz = -S.car.y;
  if (RND.freeCam && RND.freeCam.noFog) { scene.fog.near = 1e5; scene.fog.far = 2e5; } else if (scene.fog && scene.fog.far > 1e5) { applySky(); }   // round 9: overview shot camera
  updatePedestrianVisual(RND.cam.position.x, RND.cam.position.z);
  updateLampGlow(cx, cz, S.night ? 2 : (S.dusk ? 1 : 0), RND.volOn);
  updateSunAndShadow();
  if (W3.hillGroup) { W3.hillGroup.position.set(RND.cam.position.x, RND.cam.position.y * 0.85, RND.cam.position.z); }
  if (A3.skyDome) { A3.skyDome.position.copy(RND.cam.position); }   // round 15: sky dome rides with the camera
  // round 7: subtle cloud drift — the equirect sky dome turns very slowly (~4 min per degree)
  if (scene.backgroundRotation) { scene.backgroundRotation.y = (S.t * 0.0024) % (Math.PI * 2); RND.skyDrift = scene.backgroundRotation.y; }
  A3.carG.updateMatrixWorld(true);
  // mirror cameras aim at their local targets
  RND.rearCam.lookAt(RND.rearTgt.getWorldPosition(_v1));
  RND.sideCam.lookAt(RND.sideTgt.getWorldPosition(_v1));

  if (!R3.bloom && RND.bloomSupported !== false) { buildBloom(); }
  var B = R3.bloom;
  if (B) { resizeBloom(); }
  var useBloom = !!(B && RND.bloomOn && RND.volOn);
  RND.useBloomNow = useBloom;
  // keep the canvas CSS grade only when the shader composite is not applying the filmic grade
  if (RND.canvas && RND.canvas.style) {
    if (useBloom) { if (RND.canvas.style.filter) { RND.canvas.style.filter = ''; } }
    else if (!RND.canvas.style.filter && RND.gradeCss) { RND.canvas.style.filter = RND.gradeCss; }
  }
  // round 13: radial speed blur amount (0 below 60 km/h, smoothstep to full at 115 km/h) — eased over time
  var kmhMB = Math.abs(S.car.v) * 3.6;
  var mbK = S.state === 'drive' ? clamp((kmhMB - 60) / 55, 0, 1) : 0;
  RND.motionBlurTarget = mbK * mbK * (3 - 2 * mbK) * 0.042;
  var mbA = dt > 0 ? Math.min(1, dt * 6.0) : 1;
  RND.motionBlur += (RND.motionBlurTarget - RND.motionBlur) * mbA;
  if (RND.motionBlur < 0.0002) { RND.motionBlur = 0; }

  // round 14: 3D cockpit — follow the car pose + independent cabin sway, animate dials/LCD/levers/buttons (layer 1),
  // then render the live rear + side mirror views into render targets mapped onto the 3D mirror glass meshes.
  var cockpitOn = (S.view === 2 && S.state === 'drive');
  if (typeof updateCockpit3D === 'function') { updateCockpit3D(dt); }
  if (cockpitOn && typeof renderCockpitMirrors === 'function') { renderCockpitMirrors(r); }

  r.shadowMap.autoUpdate = RND.shadowOn;
  r.autoClear = true;
  r.setScissorTest(false);
  if (useBloom) {
    r.setRenderTarget(B.rtScene);
    r.setViewport(0, 0, B.w, B.h);
    r.render(scene, RND.cam);
  } else {
    r.setRenderTarget(null);
    r.setViewport(0, 0, RND.w, RND.h);
    r.render(scene, RND.cam);
  }
  RND.stats.calls = r.info.render.calls;
  RND.stats.tris = r.info.render.triangles;

  if (cockpitOn && typeof syncCockpitVisibility === 'function') { syncCockpitVisibility(); }

  if (useBloom) {
    // bright pass -> quarter-res blur (H, V) -> composite with ACES + sRGB to the screen
    r.setViewport(0, 0, RND.w, RND.h);
    r.autoClear = false;
    var qw = Math.max(2, B.w >> 2), qh = Math.max(2, B.h >> 2);
    B.matBright.uniforms.tDiffuse.value = B.rtScene.texture;
    B.matBright.uniforms.threshold.value = RND.bloomThreshold === undefined ? 0.82 : RND.bloomThreshold;
    bloomPass(r, B.matBright, B.rtA);
    B.matBlur.uniforms.tDiffuse.value = B.rtA.texture;
    B.matBlur.uniforms.dir.value.set(1 / qw, 0);
    bloomPass(r, B.matBlur, B.rtB);
    B.matBlur.uniforms.tDiffuse.value = B.rtB.texture;
    B.matBlur.uniforms.dir.value.set(0, 1 / qh);
    bloomPass(r, B.matBlur, B.rtA);
    B.matBlur.uniforms.tDiffuse.value = B.rtA.texture;
    B.matBlur.uniforms.dir.value.set(1 / qw, 0);
    bloomPass(r, B.matBlur, B.rtB);
    B.matBlur.uniforms.tDiffuse.value = B.rtB.texture;
    B.matBlur.uniforms.dir.value.set(0, 1 / qh);
    bloomPass(r, B.matBlur, B.rtA);
    // round 13: halation — warm red/orange bright pass, blurred wider (2 x H/V at quarter res) into rtHaloA
    B.matHaloBright.uniforms.tDiffuse.value = B.rtScene.texture;
    B.matHaloBright.uniforms.threshold.value = Math.max(0.35, (RND.bloomThreshold === undefined ? 0.82 : RND.bloomThreshold) - 0.24);
    bloomPass(r, B.matHaloBright, B.rtHaloA);
    B.matBlur.uniforms.tDiffuse.value = B.rtHaloA.texture;
    B.matBlur.uniforms.dir.value.set(2.1 / qw, 0);
    bloomPass(r, B.matBlur, B.rtHaloB);
    B.matBlur.uniforms.tDiffuse.value = B.rtHaloB.texture;
    B.matBlur.uniforms.dir.value.set(0, 2.1 / qh);
    bloomPass(r, B.matBlur, B.rtHaloA);
    B.matBlur.uniforms.tDiffuse.value = B.rtHaloA.texture;
    B.matBlur.uniforms.dir.value.set(3.4 / qw, 0);
    bloomPass(r, B.matBlur, B.rtHaloB);
    B.matBlur.uniforms.tDiffuse.value = B.rtHaloB.texture;
    B.matBlur.uniforms.dir.value.set(0, 3.4 / qh);
    bloomPass(r, B.matBlur, B.rtHaloA);
    var CU = B.matComp.uniforms, gp = RND.gradeP || { bright: 1, contrast: 1.04, sat: 1.08, gain: [1, 1, 1], shadow: [0, 0, 0], halo: 0.3 };
    CU.tScene.value = B.rtScene.texture;
    CU.tBloom.value = B.rtA.texture;
    CU.tHalo.value = B.rtHaloA.texture;
    CU.strength.value = RND.bloomStrength;
    CU.halo.value = RND.haloStrength === undefined ? 0.35 : RND.haloStrength;
    CU.exposure.value = r.toneMappingExposure;
    CU.blur.value = RND.motionBlur || 0;
    CU.gBright.value = gp.bright; CU.gContrast.value = gp.contrast; CU.gSat.value = gp.sat;
    CU.gGain.value.set(gp.gain[0], gp.gain[1], gp.gain[2]);
    CU.gShadow.value.set(gp.shadow[0], gp.shadow[1], gp.shadow[2]);
    bloomPass(r, B.matComp, null);
    r.autoClear = true;
    r.setRenderTarget(null);
  }
}

/* ================= round 13: ballistic wheel spray / dust particles (one Points draw call, CPU simulation) ================= */
var SPRAY_N = 600;
var SPRAY_V = [
  'attribute float aSize; attribute float aLife; attribute float aKind;',
  'uniform float uFocal;',
  'varying float vA; varying float vK; varying float vD;',
  'void main() {',
  '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
  '  gl_Position = projectionMatrix * mv;',
  '  float dist = max(0.15, -mv.z);',
  '  gl_PointSize = clamp(aSize * uFocal / dist, 1.0, 22.0);',
  '  vA = aLife; vK = aKind; vD = dist;',
  '}'
].join('\n');
var SPRAY_F = [
  'varying float vA; varying float vK; varying float vD;',
  'void main() {',
  '  vec2 q = gl_PointCoord - 0.5; float r = length(q);',
  '  float disc = smoothstep(0.5, 0.0, r); disc = disc * disc * disc;',
  '  vec3 col = mix(vec3(0.86, 0.91, 0.97), vec3(0.72, 0.63, 0.49), vK);',
  '  float a = disc * vA * mix(0.26, 0.20, vK) * smoothstep(75.0, 4.0, vD) * smoothstep(1.8, 6.0, vD);',
  '  gl_FragColor = vec4(col, a);',
  '}'
].join('\n');

function buildSpray(scene) {
  var N = SPRAY_N;
  var geo = new THREE.BufferGeometry();
  var pos = new Float32Array(N * 3), size = new Float32Array(N), life = new Float32Array(N), kind = new Float32Array(N);
  for (var i = 0; i < N; i++) { pos[i * 3 + 1] = -999; }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aLife', new THREE.BufferAttribute(life, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aKind', new THREE.BufferAttribute(kind, 1).setUsage(THREE.DynamicDrawUsage));
  var mat = new THREE.ShaderMaterial({ uniforms: { uFocal: { value: 600 } }, vertexShader: SPRAY_V, fragmentShader: SPRAY_F, transparent: true, depthWrite: false, depthTest: true, fog: false });
  var pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.renderOrder = 13;
  scene.add(pts);
  A3.spray = {
    mesh: pts, geo: geo, n: N, cursor: 0, alive: 0, spawnedWater: 0, spawnedDust: 0, maxAlive: 0,
    px: new Float32Array(N), py: new Float32Array(N), pz: new Float32Array(N),
    vx: new Float32Array(N), vy: new Float32Array(N), vz: new Float32Array(N),
    life: new Float32Array(N), max: new Float32Array(N), s0: new Float32Array(N), s1: new Float32Array(N), floor: new Float32Array(N), kind: new Float32Array(N),
    posAttr: geo.attributes.position, sizeAttr: geo.attributes.aSize, lifeAttr: geo.attributes.aLife, kindAttr: geo.attributes.aKind,
    acc: [0, 0, 0, 0]
  };
}

function spawnSpray(x, y, z, vx, vy, vz, lifeMax, s0, s1, kind, floorY) {
  var P = A3.spray; if (!P) { return; }
  var i = P.cursor; P.cursor = (P.cursor + 1) % P.n;
  P.px[i] = x; P.py[i] = y; P.pz[i] = z; P.vx[i] = vx; P.vy[i] = vy; P.vz[i] = vz;
  P.life[i] = lifeMax; P.max[i] = lifeMax; P.s0[i] = s0; P.s1[i] = s1; P.kind[i] = kind; P.floor[i] = floorY;
  if (kind > 0.5) { P.spawnedDust++; } else { P.spawnedWater++; }
}

function updateSpray(dt) {
  var P = A3.spray, m = P && P.mesh;
  if (!P || !m) { return; }
  if (m.material && m.material.uniforms) {
    var cam = RND.cam;
    var hh = (RND.h || 720) * 0.5;
    m.material.uniforms.uFocal.value = cam ? (hh / Math.tan((cam.fov || 60) * DEG * 0.5)) : 600;
  }
  if (!(dt > 0)) { dt = 0; }
  var c = S.car, v = Math.abs(c.v);
  // ---- emission (driving only): rain = water spray off all four wheels (rear heavier); dry = dust off the rear wheels ----
  if (S.state === 'drive' && dt > 0) {
    var a = c.a, fX = Math.sin(a), fZ = -Math.cos(a), rX = Math.cos(a), rZ = Math.sin(a);
    var carVx = fX * c.v, carVz = fZ * c.v;
    var baseY = (c.carY || 0);
    var kmh = v * 3.6;
    var wheels = [[-0.80, 1.42], [0.80, 1.42], [-0.78, -1.36], [0.78, -1.36]];   // front-left, front-right, rear-left, rear-right [side x, forward +]
    var isRain = !!S.rain;
    for (var w = 0; w < 4; w++) {
      var wx = c.x + fX * wheels[w][1] + rX * wheels[w][0];
      var wz = -c.y + fZ * wheels[w][1] + rZ * wheels[w][0];
      var rate = 0;
      if (isRain) {
        var rv = clamp(v - 1.0, 0, 34);
        rate = rv * (w >= 2 ? 11.0 : 4.6);
        if (Math.abs(c.latAcc || 0) > 5) { rate += rv * 1.3; }
      } else if (w >= 2) {
        var dustOn = (!!c.offroad && v > 1.5) || (v > 11 && Math.abs(c.latAcc || 0) > 4.2) || kmh > 72;
        if (dustOn) {
          rate = c.offroad ? clamp(v * 1.8, 0, 26) : (kmh > 72 ? clamp((kmh - 70) * 0.55, 0, 16) : clamp((Math.abs(c.latAcc || 0) - 4.0) * 4.5, 0, 18));
        }
      }
      P.acc[w] += rate * dt;
      var nsp = Math.min(12, Math.floor(P.acc[w]));
      P.acc[w] -= nsp;
      for (var k = 0; k < nsp; k++) {
        var jx = Math.random() - 0.5, jz = Math.random() - 0.5;
        var sideSgn = wheels[w][0] > 0 ? 1 : -1;
        if (isRain) {
          var lf = 0.34 + Math.random() * 0.42;
          var up = 1.0 + Math.random() * 0.9 + Math.min(2.4, v * 0.10) + (w < 2 ? 0.3 : 0);
          spawnSpray(wx - fX * 0.30 + jx * 0.22, baseY + 0.05, wz - fZ * 0.30 + jz * 0.22,
            carVx * 0.20 - fX * (0.5 + v * 0.15) + rX * sideSgn * (0.35 + Math.random() * 0.8) + jx * 1.0,
            up,
            carVz * 0.20 - fZ * (0.5 + v * 0.15) + rZ * sideSgn * (0.35 + Math.random() * 0.8) + jz * 1.0,
            lf, 0.05 + Math.random() * 0.05, 0.13 + Math.random() * 0.14 + Math.min(0.13, v * 0.005), 0, baseY - 0.15);
        } else {
          var lf2 = 0.7 + Math.random() * 0.7;
          spawnSpray(wx - fX * 0.25 + jx * 0.28, baseY + 0.07, wz - fZ * 0.25 + jz * 0.28,
            carVx * 0.22 - fX * (0.35 + Math.random() * 0.7) + jx * 0.9,
            0.45 + Math.random() * 0.8,
            carVz * 0.22 - fZ * (0.35 + Math.random() * 0.7) + jz * 0.9,
            lf2, 0.16 + Math.random() * 0.11, 0.62 + Math.random() * 0.45, 1, baseY - 0.05);
        }
      }
    }
  }
  // ---- integrate: gravity pulls water down (parabola); dust floats and drags out ----
  var pos = P.posAttr.array, sz = P.sizeAttr.array, lfA = P.lifeAttr.array, kdA = P.kindAttr.array;
  var alive = 0;
  for (var i = 0; i < P.n; i++) {
    if (P.life[i] <= 0) { if (lfA[i] !== 0) { lfA[i] = 0; pos[i * 3 + 1] = -999; } continue; }
    P.life[i] -= dt;
    if (P.life[i] <= 0) { lfA[i] = 0; pos[i * 3 + 1] = -999; continue; }
    var isDust = P.kind[i] > 0.5;
    P.vy[i] -= (isDust ? 1.6 : 9.8) * dt;
    if (isDust) { var dg = Math.max(0, 1 - dt * 1.1); P.vx[i] *= dg; P.vz[i] *= dg; P.vy[i] *= Math.max(0, 1 - dt * 0.5); }
    P.px[i] += P.vx[i] * dt; P.py[i] += P.vy[i] * dt; P.pz[i] += P.vz[i] * dt;
    if (P.py[i] < P.floor[i]) { P.life[i] = 0; lfA[i] = 0; pos[i * 3 + 1] = -999; continue; }
    var age = 1 - P.life[i] / P.max[i];
    pos[i * 3] = P.px[i]; pos[i * 3 + 1] = P.py[i]; pos[i * 3 + 2] = P.pz[i];
    sz[i] = P.s0[i] + (P.s1[i] - P.s0[i]) * age;
    lfA[i] = Math.min(1, age * 9) * Math.pow(1 - age, 1.35); kdA[i] = P.kind[i];
    alive++;
  }
  P.alive = alive; if (alive > P.maxAlive) { P.maxAlive = alive; }
  P.posAttr.needsUpdate = true; P.sizeAttr.needsUpdate = true; P.lifeAttr.needsUpdate = true; P.kindAttr.needsUpdate = true;
}

/* ================= round 13: install procedural noise on key surfaces + fog scatter on every fogged material ================= */
function installCinematicMaterials(scene) {
  var M3 = W3.mats || {};
  installProcNoise(M3.road, { scale: 0.22, dust: 0.10, grit: 0.05, lift: 0.05 });
  installProcNoise(M3.roadWet, { scale: 0.22, dust: 0.10, grit: 0.05, rough: 0.55, lift: 0.05 });
  installProcNoise(M3.roadWear, { scale: 0.30, dust: 0.08, grit: 0.04 });
  installProcNoise(M3.roadWearWet, { scale: 0.30, dust: 0.08, grit: 0.04, rough: 0.50 });
  installProcNoise(M3.sidewalk, { scale: 0.45, dust: 0.12, grit: 0.05, lift: 0.06 });
  installProcNoise(M3.kerb, { scale: 0.9, dust: 0.16, grit: 0.05, lift: 0.05 });
  installProcNoise(M3.guard, { scale: 0.8, dust: 0.14, grit: 0.05, lift: 0.04 });
  installProcNoise(M3.signs, { scale: 0.55, dust: 0.10, grit: 0.035, lift: 0.05 });
  installProcNoise(M3.signs2, { scale: 0.55, dust: 0.10, grit: 0.035, lift: 0.05 });
  installProcNoise(M3.wallConc, { scale: 0.5, dust: 0.14, grit: 0.04, lift: 0.05 });
  installProcNoise(M3.wallBrick, { scale: 0.5, dust: 0.12, grit: 0.04, lift: 0.05 });
  // round 15: worn lane paint, mottled grass / dirt patches and weathered plaza slabs
  installProcNoise(M3.mark, { scale: 0.65, dust: 0.16, grit: 0.055, lift: 0.07 });
  installProcNoise(M3.area, { scale: 0.42, dust: 0.22, grit: 0.10, lift: 0.14 });
  installProcNoise(M3.terrain, { scale: 0.11, dust: 0.18, grit: 0.07, lift: 0.09 });
  installProcNoise(M3.plaza, { scale: 0.45, dust: 0.14, grit: 0.05, lift: 0.06 });
  var cm = A3.carMats, sm = A3.sedMats;
  if (cm && cm.body) { installProcNoise(cm.body, { scale: 1.2, dust: 0.04, grit: 0.018, rough: 0.30, lift: 0.02, local: true }); }
  if (sm && sm.body && sm.body !== (cm && cm.body)) { installProcNoise(sm.body, { scale: 1.2, dust: 0.04, grit: 0.018, rough: 0.30, lift: 0.02, local: true }); }
  var pn = 0;
  for (var k in M3) { if (M3[k] && M3[k].userData && M3[k].userData.procNoise) { pn++; } }
  if (cm && cm.body && cm.body.userData && cm.body.userData.procNoise) { pn++; }
  if (sm && sm.body && sm.body.userData && sm.body.userData.procNoise && sm.body !== (cm && cm.body)) { pn++; }
  RND.procNoiseMats = pn;
  // aerial-perspective fog scatter on every fogged built-in material in the scene
  var seen = [], list = [];
  scene.traverse(function (o) {
    if (!o.material || o.isSprite) { return; }
    var mats = Array.isArray(o.material) ? o.material : [o.material];
    for (var i = 0; i < mats.length; i++) {
      var m = mats[i];
      if (!m || seen.indexOf(m) >= 0) { continue; }
      if (m.isShaderMaterial || m.isSpriteMaterial) { continue; }
      if (m.fog === false) { continue; }
      if (!(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.isMeshLambertMaterial || m.isMeshBasicMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial)) { continue; }
      seen.push(m); list.push(m);
    }
  });
  for (var j = 0; j < list.length; j++) { installFogScatter(list[j]); }
  RND.fogScatterMats = list.length;
}

/* [06_hud] DOM HUD (road name, speed, mission, notices, minimap, touch buttons) + cockpit overlay (cabin frame, mirrors frames, cluster, nav, steering wheel) */

var DOM3 = { built: false, el: {}, mirrorFrame: null, sideFrame: null, mini: null, nav: null, touchEls: [], narrow: false, short: false, w: 1280, h: 720 };

function elC(tag, cls, parent, id) {
  var e = document.createElement(tag);
  if (cls) { e.className = cls; }
  if (id) { e.id = id; }
  if (parent) { parent.appendChild(e); }
  return e;
}

function buildHudDOM() {
  if (DOM3.built) { return; }
  DOM3.built = true;
  var body = document.body;
  var hud = elC('div', '', body, 'hud3');
  DOM3.el.hud = hud;
  DOM3.el.roadChip = elC('div', 'roadChip hidden', hud);
  DOM3.el.lmBanner = elC('div', 'lmBanner hidden', hud);
  var mp = elC('div', 'missionPanel hidden', hud);
  DOM3.el.misTitle = elC('div', 'misTitle', mp);
  DOM3.el.misTimer = elC('div', 'misTimer', mp);
  DOM3.el.misSub = elC('div', 'misSub', mp);
  DOM3.el.missionPanel = mp;
  DOM3.el.offroad = elC('div', 'offroad hidden', hud);
  DOM3.el.offroad.textContent = '도로 밖 · 서행';
  DOM3.el.notice = elC('div', 'notice hidden', hud);
  var sb = elC('div', 'speedBox', hud);
  DOM3.el.sigHL = elC('span', 'sigArrow sigHL', sb); DOM3.el.sigHL.textContent = '◀';
  DOM3.el.sigHR = elC('span', 'sigArrow sigHR', sb); DOM3.el.sigHR.textContent = '▶';
  DOM3.el.speedNum = elC('b', '', sb); DOM3.el.speedNum.textContent = '0';
  var su = elC('small', 'kmh', sb); su.textContent = 'km/h';
  DOM3.el.gearBox = elC('span', 'gearBox', sb); DOM3.el.gearBox.textContent = 'P';
  DOM3.el.speedLim = elC('small', 'speedLim', sb);
  DOM3.el.fuelPct = elC('span', 'fuelPct', sb); DOM3.el.fuelPct.textContent = '연료 100%';
  var fb = elC('div', 'fuelBar', sb); DOM3.el.fuelFill = elC('i', '', fb);
  DOM3.el.tripLine = elC('div', 'tripLine', sb); DOM3.el.tripLine.textContent = '트립 0.0 km';
  DOM3.el.speedBox = sb;
  // round 11: cruise badge + clickable drive pills (blinkers / hazard / cruise) + refuel prompt at gas stations
  DOM3.el.cruise = elC('div', 'cruiseBadge hidden', hud); DOM3.el.cruise.textContent = 'CRUISE'; DOM3.el.cruise.style.pointerEvents = 'auto';
  DOM3.el.cruise.addEventListener('click', function () { if (S.state === 'drive') { toggleCruise(); } });
  var pills = elC('div', 'drivePills', hud); DOM3.el.pills = pills;
  DOM3.el.pillL = elC('button', 'dPill', pills); DOM3.el.pillL.textContent = '◀ Q';
  DOM3.el.pillR = elC('button', 'dPill', pills); DOM3.el.pillR.textContent = 'E ▶';
  DOM3.el.pillH = elC('button', 'dPill', pills); DOM3.el.pillH.textContent = '비상등 F';
  DOM3.el.pillC = elC('button', 'dPill', pills); DOM3.el.pillC.textContent = '크루즈 U';
  DOM3.el.pillL.addEventListener('click', function () { if (S.state === 'drive') { setSignal('L'); } });
  DOM3.el.pillR.addEventListener('click', function () { if (S.state === 'drive') { setSignal('R'); } });
  DOM3.el.pillH.addEventListener('click', function () { if (S.state === 'drive') { toggleHazard(); } });
  DOM3.el.pillC.addEventListener('click', function () { if (S.state === 'drive') { toggleCruise(); } });
  DOM3.el.refuel = elC('button', 'refuelBtn hidden', hud); DOM3.el.refuel.textContent = '⛽ 주유 (R)';
  DOM3.el.refuel.addEventListener('click', function () {
    if (S.state !== 'drive') { return; }
    var stn = fuelStationNear();
    if (!stn) { return; }
    if (Math.abs(S.car.v) < 2.0) { refuelFuel(); } else { notice('정차 후 주유하세요', 1.6); }
  });
  DOM3.el.hint = elC('div', 'hintLine', hud);
  var mw = elC('div', 'miniWrap', hud);
  DOM3.mini = elC('canvas', 'miniCanvas', mw);
  DOM3.mini.width = 336; DOM3.mini.height = 336;
  DOM3.el.miniWrap = mw;

  var tc = elC('div', 'touchCtl', hud);
  DOM3.el.touch = tc;
  var defs = [['ArrowLeft', '◀', 0], ['ArrowRight', '▶', 0], ['ArrowUp', '▲', 1], ['ArrowDown', '▼', 0], ['Space', '핸드', 1], ['Pause', '', 1]];
  for (var i = 0; i < defs.length; i++) {
    (function (d) {
      var b = elC('div', 'tbtn' + (d[0] === 'Space' ? ' hand' : '') + (d[0] === 'Pause' ? ' pause' : ''), tc);
      b.textContent = d[1];
      if (d[0] === 'Pause') { b.innerHTML = '<i></i><i></i>'; }
      b.dataset.code = d[0];
      b.addEventListener('pointerdown', function (ev) {
        ev.preventDefault();
        if (d[0] === 'Pause') { togglePause(); return; }
        if (S.state !== 'drive') { return; }
        touchPtrs[ev.pointerId] = d[0]; applyTouchKeys();
        try { b.setPointerCapture(ev.pointerId); } catch (e) { }
      });
      function up(ev) { if (d[0] !== 'Pause' && touchPtrs[ev.pointerId] === d[0]) { delete touchPtrs[ev.pointerId]; applyTouchKeys(); } }
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
      DOM3.touchEls.push({ code: d[0], el: b, kind: d[2] });
    })(defs[i]);
  }

  // ---------- cockpit (round 14: the cockpit is a real Three.js 3D group in 08_cockpit3d.js) ----------
  // Only an empty marker element stays for visibility sync / QA (no SVG dashboard, no DOM cluster / wheel / mirrors).
  var cp = elC('div', 'cockpit hidden', body, 'cockpit');
  DOM3.el.cockpit = cp;
  // offscreen canvas that drawNavMap() paints into; updateCockpit3D() composites it into the 3D nav screen texture
  DOM3.nav = mkCv(600, 480).c;   // round 15: 2x nav map source (drawn in 300x240 design coords, scaled 2x)

  // round 11: hood-view wiper bars (only shown in the bonnet camera while it rains)
  var hw = elC('div', '', body, 'hoodWipers'); hw.style.display = 'none';
  DOM3.el.hwL = elC('div', 'hw', hw); DOM3.el.hwL.style.left = '31%';
  DOM3.el.hwR = elC('div', 'hw', hw); DOM3.el.hwR.style.left = '58%';
  DOM3.el.hoodWipers = hw;
  DOM3.built = true;
}

function applyTouchKeys() {
  // touch pointers override keyboard-held keys for the movement keys
  var MOVEK = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'];
  for (var i = 0; i < MOVEK.length; i++) {
    var code = MOVEK[i], held = !!kbdHold[code];
    for (var pid in touchPtrs) { if (touchPtrs[pid] === code) { held = true; break; } }
    S.keys[code] = held;
  }
}

/* ---------- layout (called on resize / state changes) ---------- */
function layoutHud() {
  var w = window.innerWidth, h = window.innerHeight;
  DOM3.w = w; DOM3.h = h;
  DOM3.narrow = w < 640;
  DOM3.short = h < 470;
  document.documentElement.setAttribute('data-narrow', DOM3.narrow ? '1' : '0');
  document.documentElement.setAttribute('data-short', DOM3.short ? '1' : '0');
  var mm = DOM3.narrow ? 112 : (DOM3.short ? 112 : 168);
  DOM3.el.miniWrap.style.width = mm + 'px'; DOM3.el.miniWrap.style.height = mm + 'px';
  // touch buttons
  var btns = [];
  if (S.touch) {
    var narrow = DOM3.narrow, shortL = DOM3.short && !narrow;
    var br = narrow ? 36 : (shortL ? 34 : 42), by = shortL ? (h - 14 - br) : (h - 64 - 22);
    var mmM = narrow ? 10 : (DOM3.short ? 10 : 16);
    var mmBottom = S.minimap ? (mmM + mm) : mmM;
    var pbr = narrow ? 24 : (shortL ? 22 : 26), pbx = w - mmM - pbr, pby = mmBottom + 10 + pbr;
    if (shortL) {
      var hbrS = 26, gapp = 10, cxL = 12 + br, cxR = w - 16 - br;
      btns = [[cxL, by, br, 'ArrowLeft', '◀'], [cxL + br * 2 + gapp, by, br, 'ArrowRight', '▶'], [cxR, by, br + 4, 'ArrowUp', '▲'], [cxR - br * 2 - gapp, by, br, 'ArrowDown', '▼'], [cxR - 2 * (br * 2 + gapp), by, hbrS, 'Space', '핸드'], [pbx, pby, pbr, 'Pause', '']];
    } else {
      var hbx = Math.round(w * 0.5), hby = by - br - (narrow ? 24 : 20), hbr = narrow ? 27 : 31;
      btns = [[64, by, br, 'ArrowLeft', '◀'], [64 + br * 2 + 14, by, br, 'ArrowRight', '▶'], [w - 64, by, br + 4, 'ArrowUp', '▲'], [w - 64 - br * 2 - 18, by, br, 'ArrowDown', '▼'], [hbx, hby, hbr, 'Space', '핸드'], [pbx, pby, pbr, 'Pause', '']];
    }
  }
  S.touchBtns = [];
  for (var i = 0; i < DOM3.touchEls.length; i++) {
    var te = DOM3.touchEls[i], found = null;
    for (var k = 0; k < btns.length; k++) { if (btns[k][3] === te.code) { found = btns[k]; break; } }
    if (!found) { te.el.style.display = 'none'; continue; }
    var r = found[2];
    te.el.style.display = '';
    te.el.style.left = (found[0] - r) + 'px'; te.el.style.top = (found[1] - r) + 'px';
    te.el.style.width = (r * 2) + 'px'; te.el.style.height = (r * 2) + 'px';
    te.el.style.fontSize = (found[3] === 'Space' ? r * 0.56 : r * 0.8) + 'px';
    S.touchBtns.push({ x: found[0], y: found[1], r: r + 10, code: found[3] });
  }
}

/* ---------- destination / turn hint (same rule as round 6 nav) ---------- */
function destInfo() {
  var c = S.car, destN = '', destX = 0, destY = 0, hasDest = false;
  if (S.mode === 'mission' && S.mission && S.mission.targets && S.mission.targets[S.mission.idx]) {
    var mt = S.mission.targets[S.mission.idx]; destN = mt.name; destX = mt.x; destY = mt.y; hasDest = true;
  } else {
    var bdL = 1e9, bkL = null;
    for (var li = 0; li < LANDMARKS.length; li++) {
      var LM = M.landmarks[LANDMARKS[li][0]]; if (!LM) { continue; }
      var dl = Math.hypot(LM[0] - c.x, LM[1] - c.y);
      if (dl < bdL) { bdL = dl; bkL = LANDMARKS[li][1]; destX = LM[0]; destY = LM[1]; }
    }
    if (bkL) { destN = bkL; hasDest = true; }
  }
  var ddst = hasDest ? Math.hypot(destX - c.x, destY - c.y) : 0;
  var diffAng = Math.atan2(Math.sin(Math.atan2(destX - c.x, destY - c.y) - c.a), Math.cos(Math.atan2(destX - c.x, destY - c.y) - c.a));
  var hint = '직진', harr = '↑';
  if (Math.abs(diffAng) > 2.45) { hint = '유턴'; harr = '↶'; }
  else if (diffAng > 0.42) { hint = '우회전'; harr = '↱'; }
  else if (diffAng < -0.42) { hint = '좌회전'; harr = '↰'; }
  return { name: destN, x: destX, y: destY, has: hasDest, dist: ddst, hint: hint, harr: harr };
}

/* ---------- canvas maps (round 6: real road classes, names, building footprints, areas, destination, car arrow) ---------- */
function mapPalette(night, nav) {
  if (nav && !night) {
    return { bg: '#e9edf1', water: '#b9d7ee', green: '#cfe2c3', ped: '#dde3e8', park: '#d2d6db', bld: '#d4d9df', bldE: '#c2c8cf',
      primary: '#f6c445', secondary: '#ffffff', tertiary: '#ffffff', res: '#ffffff', svc: '#f1f3f5', casing: '#c3c9d0',
      text: '#2a2f36', halo: 'rgba(255,255,255,0.9)', dest: '#1f63d0', car: '#e8402e', edge: '#aeb6c0', route: '#2f7fd0' };
  }
  if (nav && night) {
    return { bg: '#0d1626', water: '#143450', green: '#16301f', ped: '#1b2532', park: '#182230', bld: '#1a2432', bldE: '#243144',
      primary: '#b8973f', secondary: '#4a6178', tertiary: '#3a4e63', res: '#2c3d50', svc: '#213040', casing: '#0a111c',
      text: '#cfd9e6', halo: 'rgba(8,12,20,0.85)', dest: '#ffd24a', car: '#ff5a4a', edge: '#5a6c80', route: '#4f9be0' };
  }
  if (!night) {
    return { bg: '#141b24', water: '#1d3b55', green: '#22341f', ped: '#2b2c30', park: '#2f3036', bld: '#242c36', bldE: '#1a2129',
      primary: '#d2b45e', secondary: '#a9b6c4', tertiary: '#8b98a6', res: '#5f6c7a', svc: '#3d4854', casing: '#0e141b',
      text: '#e8edf2', halo: 'rgba(10,14,20,0.85)', dest: '#ffd24a', car: '#ff5a4a', edge: '#5a6c80', route: '#4f9be0' };
  }
  return { bg: '#0b111a', water: '#142c44', green: '#18261a', ped: '#20242a', park: '#22252b', bld: '#1a222d', bldE: '#121821',
    primary: '#a58f4d', secondary: '#7d8da0', tertiary: '#66778a', res: '#44525f', svc: '#2c3743', casing: '#070b11',
    text: '#dfe7ef', halo: 'rgba(5,8,14,0.85)', dest: '#ffd24a', car: '#ff5a4a', edge: '#3d4a58', route: '#3a7ab8' };
}

function drawMapCanvas(cv, R, night, nav) {
  var g = cv.getContext('2d'), W = cv.width, H = cv.height, c = S.car;
  if (nav && W === 600 && H === 480) { g.setTransform(2, 0, 0, 2, 0, 0); W = 300; H = 240; } else { g.setTransform(1, 0, 0, 1, 0, 0); }
  var pal = mapPalette(night, nav);
  g.clearRect(0, 0, W, H);
  g.fillStyle = pal.bg; g.fillRect(0, 0, W, H);
  var cx = nav ? W * 0.42 : W / 2, cy = nav ? H * 0.55 : H / 2, sc = (nav ? Math.min(W, H) * 0.52 : (W / 2)) / R;
  var x0 = c.x - R, x1 = c.x + R, y0 = c.y - R, y1 = c.y + R;
  function X(wx) { return cx + (wx - c.x) * sc; }
  function Y(wy) { return cy - (wy - c.y) * sc; }
  g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip();
  // areas: water / park / green / ped / parking / inst
  var ai, ap, k2;
  for (ai = 0; ai < miniAreas.length; ai++) {
    var a = miniAreas[ai];
    if (a.maxx < x0 || a.minx > x1 || a.maxy < y0 || a.miny > y1) { continue; }
    var acol = a.t === 'water' ? pal.water : ((a.t === 'park' || a.t === 'green' || a.t === 'wood' || a.t === 'pitch') ? pal.green : (a.t === 'ped' ? pal.ped : pal.park));
    g.fillStyle = acol; g.beginPath();
    ap = a.p;
    for (k2 = 0; k2 + 1 < ap.length; k2 += 2) { var px2 = X(ap[k2]), py2 = Y(ap[k2 + 1]); if (k2 === 0) { g.moveTo(px2, py2); } else { g.lineTo(px2, py2); } }
    g.closePath(); g.fill();
  }
  // building footprints (real + approximate infill)
  g.fillStyle = pal.bld; g.strokeStyle = pal.bldE; g.lineWidth = nav ? 1 : 0.6;
  for (var bi = 0; bi < miniBlds.length; bi++) {
    var b = miniBlds[bi];
    if (b.maxx < x0 || b.minx > x1 || b.maxy < y0 || b.miny > y1) { continue; }
    var bp = b.p; g.beginPath();
    for (var k3 = 0; k3 + 1 < bp.length; k3 += 2) { var px3 = X(bp[k3]), py3 = Y(bp[k3 + 1]); if (k3 === 0) { g.moveTo(px3, py3); } else { g.lineTo(px3, py3); } }
    g.closePath(); g.fill(); if (nav) { g.stroke(); }
  }
  // roads: by class, thick -> narrow (primary avenue wide down to service alleys) using real widths
  function roadCol(ms) {
    var cc = ms.c;
    if (cc === 'primary' || cc === 'primary_link' || cc === 'trunk' || cc === 'motorway') { return pal.primary; }
    if (cc === 'secondary' || cc === 'secondary_link') { return pal.secondary; }
    if (cc === 'tertiary' || cc === 'tertiary_link') { return pal.tertiary; }
    if (cc === 'service' || cc === 'pedestrian') { return pal.svc; }
    return pal.res;
  }
  function roadPx(ms) {
    var wpx = ms.w * sc * (nav ? 0.9 : 0.85);
    var tiny = (ms.c === 'service' || ms.c === 'pedestrian');
    var minpx = tiny ? (nav ? 2.2 : 1.4) : (nav ? 3.0 : 1.8);
    return Math.max(minpx, wpx);
  }
  g.lineCap = 'round'; g.lineJoin = 'round';
  var mi, ms;
  if (nav) {
    g.strokeStyle = pal.casing;
    for (mi = 0; mi < miniSegs.length; mi++) {
      ms = miniSegs[mi];
      if (Math.max(ms.x1, ms.x2) < x0 || Math.min(ms.x1, ms.x2) > x1 || Math.max(ms.y1, ms.y2) < y0 || Math.min(ms.y1, ms.y2) > y1) { continue; }
      g.lineWidth = roadPx(ms) + (ms.c === 'primary' || ms.c === 'primary_link' ? 2.6 : 1.8);
      g.beginPath(); g.moveTo(X(ms.x1), Y(ms.y1)); g.lineTo(X(ms.x2), Y(ms.y2)); g.stroke();
    }
  }
  var ORDER = ['service', 'pedestrian', 'residential', 'unclassified', 'living_street', 'tertiary', 'tertiary_link', 'secondary', 'secondary_link', 'primary_link', 'primary'];
  for (var oi = 0; oi < ORDER.length; oi++) {
    var cls = ORDER[oi]; g.strokeStyle = roadCol({ c: cls });
    for (mi = 0; mi < miniSegs.length; mi++) {
      ms = miniSegs[mi]; if (ms.c !== cls) { continue; }
      if (Math.max(ms.x1, ms.x2) < x0 || Math.min(ms.x1, ms.x2) > x1 || Math.max(ms.y1, ms.y2) < y0 || Math.min(ms.y1, ms.y2) > y1) { continue; }
      g.lineWidth = roadPx(ms);
      g.beginPath(); g.moveTo(X(ms.x1), Y(ms.y1)); g.lineTo(X(ms.x2), Y(ms.y2)); g.stroke();
    }
  }
  // destination + route hint
  var di = destInfo();
  if (nav && di.has) {
    var rdx = di.x - c.x, rdy = di.y - c.y, rl = Math.hypot(rdx, rdy) || 1, rr = Math.min(rl, 70);
    g.strokeStyle = pal.route; g.lineWidth = Math.max(3, 5 * sc * 0.4); g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(X(c.x + rdx / rl * rr), Y(c.y + rdy / rl * rr)); g.stroke();
  }
  // road name labels: major named roads in view, one label per name, nearest first
  var seenNm = {}, labels = [];
  for (var li2 = 0; li2 < miniSegs.length; li2++) {
    var msl = miniSegs[li2];
    if (!msl.n || !msl.major) { continue; }
    var mxm = (msl.x1 + msl.x2) / 2, mym = (msl.y1 + msl.y2) / 2;
    if (mxm < x0 || mxm > x1 || mym < y0 || mym > y1) { continue; }
    var dm = Math.hypot(mxm - c.x, mym - c.y);
    if (seenNm[msl.n] === undefined || dm < seenNm[msl.n].d) { seenNm[msl.n] = { n: msl.n, mx: mxm, my: mym, d: dm }; }
  }
  for (var nk2 in seenNm) { labels.push(seenNm[nk2]); }
  labels.sort(function (a, b2) { return a.d - b2.d; });
  var fontPx = nav ? 11 : 10;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 ' + fontPx + 'px ' + (typeof FONT_KR !== 'undefined' ? FONT_KR : 'sans-serif');
  var placed = [];
  for (var lb = 0; lb < labels.length && placed.length < (nav ? 5 : 4); lb++) {
    var L = labels[lb], tx3 = X(L.mx), ty3 = Y(L.my);
    if (tx3 < 26 || tx3 > W - 26 || ty3 < 16 || ty3 > H - 26) { continue; }
    var ov = false;
    for (var q = 0; q < placed.length; q++) { if (Math.hypot(placed[q][0] - tx3, placed[q][1] - ty3) < (nav ? 46 : 54)) { ov = true; break; } }
    if (ov) { continue; }
    placed.push([tx3, ty3]);
    g.lineWidth = 3; g.strokeStyle = pal.halo; g.strokeText(L.n, tx3, ty3);
    g.fillStyle = pal.text; g.fillText(L.n, tx3, ty3);
  }
  if (di.has) {
    var dpx = Math.max(6, Math.min(W - 6, X(di.x))), dpy = Math.max(6, Math.min(H - 6, Y(di.y)));
    g.fillStyle = pal.dest; g.beginPath(); g.arc(dpx, dpy, nav ? 6 : Math.max(4, W * 0.022), 0, 6.283); g.fill();
    g.strokeStyle = pal.halo; g.lineWidth = 1.6; g.stroke();
  }
  // car arrow at the map centre (north-up), heading = car.a
  var fa = -c.a, afx = Math.sin(fa), afy = -Math.cos(fa), afrx = Math.cos(fa), afry = Math.sin(fa), al = nav ? 12 : Math.max(8, W * 0.05);
  g.fillStyle = pal.car; g.strokeStyle = nav ? (night ? '#0b111a' : '#ffffff') : '#ffffff'; g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(cx + afx * al, cy + afy * al);
  g.lineTo(cx - afx * al * 0.6 + afrx * al * 0.62, cy - afy * al * 0.6 + afry * al * 0.62);
  g.lineTo(cx - afx * al * 0.25, cy - afy * al * 0.25);
  g.lineTo(cx - afx * al * 0.6 - afrx * al * 0.62, cy - afy * al * 0.6 - afry * al * 0.62);
  g.closePath(); g.fill(); g.stroke();
  g.restore();
  // current road name strip at the bottom-left of the map
  if (c.road) {
    g.font = '700 ' + (nav ? 12 : 11) + 'px ' + (typeof FONT_KR !== 'undefined' ? FONT_KR : 'sans-serif');
    g.textAlign = 'left'; g.textBaseline = 'bottom';
    var rw2 = Math.min(W, 18 + c.road.length * (nav ? 13 : 12));
    g.globalAlpha = 0.72; g.fillStyle = pal.bg; g.fillRect(0, H - 22, rw2, 22); g.globalAlpha = 1;
    g.fillStyle = pal.text; g.fillText(c.road, 8, H - 5);
  }
  g.strokeStyle = pal.edge; g.lineWidth = 2; g.strokeRect(1, 1, W - 2, H - 2);
  DOM3.mapInfo = { R: R, nav: !!nav, night: !!night, labels: placed.length, segs: miniSegs.length, blds: miniBlds.length, areas: miniAreas.length };
}

function drawMiniMapCanvas(cv, R, night) {
  drawMapCanvas(cv, R, night, false);
}

function drawNavMap() {
  var cv = DOM3.nav; if (!cv) { return; }
  var night = S.night || S.dusk;
  drawMapCanvas(cv, 75, night, true);
}

/* round 7: dashboard clock — real HH:MM following the day / dusk / night phase and ticking with drive time */
var CLOCK_BASE = [10 * 60 + 24, 18 * 60 + 42, 22 * 60 + 47];
function clockMinutes(phase, t) {
  var ph = phase === 2 ? 2 : (phase === 1 ? 1 : 0);
  var base = CLOCK_BASE[ph] + Math.floor((t || 0) / 60);   // one clock minute per minute of sim time
  var lo = ph === 0 ? 8 * 60 : (ph === 1 ? 18 * 60 : 21 * 60);
  var hi = ph === 0 ? 17 * 60 + 59 : (ph === 1 ? 20 * 60 + 59 : 23 * 60 + 59);
  return Math.max(lo, Math.min(hi, base));
}
function clockText(phase, t) {
  var m = clockMinutes(phase, t), hh = Math.floor(m / 60), mm = m % 60;
  return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
}

/* ---------- per-frame HUD update ---------- */
function updateHud(dt) {
  if (!DOM3.built) { return; }
  var c = S.car, w = DOM3.w, h = DOM3.h, narrow = DOM3.narrow;
  var driving = S.state === 'drive';
  var kmh = Math.round(Math.abs(c.v) * 3.6);
  // road name chip
  if (c.road && S.state !== 'start') { DOM3.el.roadChip.classList.remove('hidden'); DOM3.el.roadChip.textContent = c.road; }
  else { DOM3.el.roadChip.classList.add('hidden'); }
  // speed box
  var showSpeed = !(S.view === 2 && S.state === 'drive');
  DOM3.el.speedBox.style.display = (showSpeed && S.state !== 'start') ? '' : 'none';
  DOM3.el.speedBox.style.top = ''; DOM3.el.speedBox.style.bottom = '';
  DOM3.el.speedNum.textContent = String(kmh);
  if (DOM3.el.speedLim) { DOM3.el.speedLim.textContent = c.limit ? ('제한 ' + c.limit + ' km/h') : ''; }
  // round 11: gear (P / R / D1-D6), blinkers, hazard, cruise badge, fuel gauge, trip meter
  DOM3.el.gearBox.textContent = gearLabel(c);
  var anySig = S.sigL || S.sigR || S.haz;
  var sigLOn = !!(anySig && S.blinkOn && (S.sigL || S.haz)), sigROn = !!(anySig && S.blinkOn && (S.sigR || S.haz));
  DOM3.el.sigHL.classList.toggle('on', sigLOn); DOM3.el.sigHR.classList.toggle('on', sigROn);
  var crzOn = !!(S.cruise && S.cruise.on);
  var showHudCruise = crzOn && !(S.view === 2 && driving) && S.state !== 'start';
  DOM3.el.cruise.classList.toggle('hidden', !showHudCruise);
  if (crzOn) { DOM3.el.cruise.textContent = 'CRUISE ' + Math.round(S.cruise.target); }
  var fp = fuelPct();
  DOM3.el.fuelPct.textContent = '연료 ' + Math.round(fp * 100) + '%';
  DOM3.el.fuelFill.style.width = (fp * 100).toFixed(0) + '%';
  DOM3.el.fuelFill.style.background = fp < 0.15 ? '#ff5a4a' : (fp < 0.35 ? '#ffb703' : 'linear-gradient(90deg,#ffb703,#7fe08a)');
  DOM3.el.tripLine.textContent = '트립 ' + S.trip.toFixed(1) + ' km';
  DOM3.el.pillL.classList.toggle('on', !!S.sigL);
  DOM3.el.pillR.classList.toggle('on', !!S.sigR);
  DOM3.el.pillH.classList.toggle('on', !!S.haz);
  DOM3.el.pillC.classList.toggle('crOn', crzOn);
  DOM3.el.pills.style.display = (driving && S.view !== 2) ? '' : 'none';
  var stnNear = driving ? fuelStationNear() : null;
  if (stnNear) { DOM3.el.refuel.classList.remove('hidden'); DOM3.el.refuel.textContent = '⛽ ' + stnNear.n + ' · 주유 (R)'; }
  else { DOM3.el.refuel.classList.add('hidden'); }
  // offroad
  if (!c.onRoad && driving) { DOM3.el.offroad.classList.remove('hidden'); } else { DOM3.el.offroad.classList.add('hidden'); }
  // landmark approach banner
  var lmNear = null;
  if (driving) {
    var lmD2 = 66 * 66;
    for (var li = 0; li < LANDMARKS.length; li++) {
      var LM = M.landmarks[LANDMARKS[li][0]]; if (!LM) { continue; }
      var dxm = LM[0] - c.x, dym = LM[1] - c.y, dm2 = dxm * dxm + dym * dym;
      if (dm2 < lmD2) { lmD2 = dm2; lmNear = LANDMARKS[li][1]; }
    }
  }
  if (lmNear) { DOM3.el.lmBanner.classList.remove('hidden'); DOM3.el.lmBanner.textContent = '◆ ' + lmNear; }
  else { DOM3.el.lmBanner.classList.add('hidden'); }
  // mission panel
  if (S.mode === 'mission' && S.mission && S.mission.targets[S.mission.idx] && S.state !== 'start' && S.state !== 'result') {
    var ms = S.mission, tgt = ms.targets[ms.idx], tl = Math.max(0, ms.timeLeft);
    DOM3.el.missionPanel.classList.remove('hidden');
    DOM3.el.misTitle.textContent = '배달 ' + (ms.idx + 1) + '/5 · ' + tgt.name;
    DOM3.el.misTimer.textContent = Math.ceil(tl) + '초';
    DOM3.el.misTimer.classList.toggle('urgent', tl < 6);
    DOM3.el.misSub.textContent = '점수 ' + ms.score + ' · ' + Math.round(tgt.dist) + 'm';
  } else { DOM3.el.missionPanel.classList.add('hidden'); }
  // notice
  if (S.noticeT > 0 && driving && S.notice) {
    DOM3.el.notice.classList.remove('hidden'); DOM3.el.notice.textContent = S.notice;
    DOM3.el.notice.style.opacity = String(clamp(S.noticeT / 0.6, 0, 1));
  } else { DOM3.el.notice.classList.add('hidden'); }
  // hint line
  if (driving && !narrow && !DOM3.short && S.view !== 2) { DOM3.el.hint.textContent = 'C 시점 · Q/E 깜빡이 · F 비상등 · U 크루즈 · T 비 · G 라디오 · M 미니맵 · N 시간대(' + (S.night ? '밤' : (S.dusk ? '저녁' : '낮')) + ') · P 일시정지'; DOM3.el.hint.style.display = ''; }
  else { DOM3.el.hint.style.display = 'none'; }
  // minimap (round 6: redraw only when the car moved/turned or the map state changed; throttled)
  var cpOn0 = (S.view === 2 && S.state === 'drive');
  if (S.minimap && S.state !== 'start' && !cpOn0) {   // round 14: 3D cockpit has its own embedded 3D nav screen
    DOM3.el.miniWrap.style.display = '';
    var Rm = narrow ? 130 : 185;
    var nowMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : (S.t * 1000);
    var mk = Math.round(c.x * 1.5) + ',' + Math.round(c.y * 1.5) + ',' + Math.round((c.a || 0) * 30) + ',' + (S.night || S.dusk ? 1 : 0) + ',' + Rm + ',' + (c.road || '') + ',' + (c.v > 0.1 || c.v < -0.1 ? Math.round(S.t * 2) : 0);
    if (mk !== DOM3._miniKey && nowMs - (DOM3._miniMs || 0) > 110) {
      DOM3._miniKey = mk; DOM3._miniMs = nowMs;
      drawMiniMapCanvas(DOM3.mini, Rm, S.night || S.dusk);
      DOM3.statsMiniDraws = (DOM3.statsMiniDraws || 0) + 1;
    }
  } else { DOM3.el.miniWrap.style.display = 'none'; DOM3._miniKey = ''; }

  // ---------- cockpit (round 14: all cockpit visuals are 3D — updateCockpit3D() in 08_cockpit3d.js) ----------
  var cpOn = (S.view === 2 && (S.state === 'drive'));
  syncCockpitVisibility();
  if (!cpOn) { DOM3._navKey = ''; }
  if (cpOn) {
    // round 6: redraw the nav map only when the car moved/turned or the guidance changed (throttled);
    // updateCockpit3D() composites DOM3.nav + guidance text into the 3D nav screen canvas texture.
    var di = destInfo();
    var nowMs2 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : (S.t * 1000);
    var nk = Math.round(c.x * 1.5) + ',' + Math.round(c.y * 1.5) + ',' + Math.round((c.a || 0) * 30) + ',' + (S.night || S.dusk ? 1 : 0) + ',' + (c.road || '') + ',' + (di.has ? (di.name + Math.round(di.dist / 5)) : '');
    if (nk !== DOM3._navKey && nowMs2 - (DOM3._navMs || 0) > 110) {
      DOM3._navKey = nk; DOM3._navMs = nowMs2;
      drawNavMap();
      DOM3.statsNavDraws = (DOM3.statsNavDraws || 0) + 1;
    }
  }
  updateWipers(dt);
}

/* round 12: keep the cockpit overlay's visibility class in sync with the view. Called from updateHud() AND at the
   start of the WebGL mirror pass in render3D(), so the mirror frames have a real layout rect on the very first frame. */
function syncCockpitVisibility() {
  if (!DOM3.built || !DOM3.el.cockpit) { return; }
  var on = (S.view === 2 && S.state === 'drive');
  DOM3.el.cockpit.classList.toggle('hidden', !on);
}

/* round 11: gear label for the HUD + cluster (P at rest, R reversing, D1..D6 forward) */
function gearLabel(c) {
  if (c.gear < 0 || c.v < -0.3) { return 'R'; }
  if (Math.abs(c.v) < 0.06 && !(S.keys && (S.keys.ArrowUp || S.keys.KeyW))) { return 'P'; }
  return 'D' + clamp(c.gear || 1, 1, 6);
}

/* round 11/14: wiper phase + animation driver. View 2 wipers are real 3D meshes in the cockpit group (08_cockpit3d.js);
   the bonnet (view 0) keeps its DOM bars. Called from updateHud() every frame. */
function updateWipers(dt) {
  if (!DOM3.built) { return; }
  var driving = S.state === 'drive';
  var hoodOn = driving && S.view === 0;
  var rainOn = !!S.rain && driving;
  if (rainOn) { S.wiperPhase = (S.wiperPhase + dt * 1.05) % 1; }
  var u = rainOn ? (0.5 - 0.5 * Math.cos(S.wiperPhase * Math.PI * 2)) : 0;
  var u2 = rainOn ? (0.5 - 0.5 * Math.cos((S.wiperPhase + 0.07) * Math.PI * 2)) : 0;
  var phiL = -64 * u, phiR = 64 * u2;
  var rL = 54 + 208 * Math.pow(u, 0.85), rR = 54 + 208 * Math.pow(u2, 0.85);
  if (DOM3.el.hoodWipers) {
    DOM3.el.hoodWipers.style.display = (hoodOn && rainOn) ? '' : 'none';
    if (hoodOn && rainOn) {
      if (DOM3.el.hwL) { DOM3.el.hwL.style.transform = 'rotate(' + (-72 + 62 * u).toFixed(1) + 'deg)'; }
      if (DOM3.el.hwR) { DOM3.el.hwR.style.transform = 'rotate(' + (-72 + 60 * u2).toFixed(1) + 'deg)'; }
    }
  }
  DOM3.wiperU = u; DOM3.wiperAngL = phiL; DOM3.wiperReach = rL;
  DOM3.wiperRainOn = rainOn;
}

/* ---------- overlays sync (start / pause / result) ---------- */
function syncUI() {
  if (typeof document === 'undefined') { return; }
  var el;
  el = document.getElementById('start'); if (el) { el.classList.toggle('hidden', S.state !== 'start'); }
  el = document.getElementById('pause'); if (el) { el.classList.toggle('hidden', S.state !== 'paused'); }
  el = document.getElementById('result'); if (el) { el.classList.toggle('hidden', S.state !== 'result'); }
  if (S.state === 'result') {
    el = document.getElementById('res-score'); if (el) { el.textContent = String(S.score); }
    el = document.getElementById('res-sub'); if (el) { el.textContent = S.newBest ? '최고 기록 갱신!' : ('최고 기록 ' + S.best + '점'); }
  }
  el = document.getElementById('best-line'); if (el) { el.textContent = S.best > 0 ? ('최고 점수 ' + S.best + '점') : ''; }
  el = document.getElementById('btn-car'); if (el) { el.textContent = '차량: ' + ((S.carType === 'sedan') ? '세단' : 'SUV') + ' (V)'; el.setAttribute('aria-pressed', S.carType === 'sedan' ? 'true' : 'false'); }
  el = document.getElementById('btn-rain'); if (el) { el.textContent = '날씨: ' + (S.rain ? '비' : '맑음') + ' (T)'; el.setAttribute('aria-pressed', S.rain ? 'true' : 'false'); }
  el = document.getElementById('btn-radio'); if (el) { el.textContent = '라디오: ' + (S.radio ? '켜짐' : '꺼짐') + ' (G)'; el.setAttribute('aria-pressed', S.radio ? 'true' : 'false'); }
  el = document.getElementById('btn-night'); if (el) { var tl = S.night ? '밤' : (S.dusk ? '저녁' : '낮'); el.textContent = '시간대: ' + tl + ' (N)'; el.setAttribute('aria-pressed', (S.night || S.dusk) ? 'true' : 'false'); }
  el = document.getElementById('btn-sound'); if (el) { el.textContent = '소리: ' + (S.sound ? '켜짐' : '꺼짐'); el.setAttribute('aria-pressed', S.sound ? 'true' : 'false'); }
  el = document.getElementById('btn-sound2'); if (el) { el.textContent = '소리: ' + (S.sound ? '켜짐' : '꺼짐'); el.setAttribute('aria-pressed', S.sound ? 'true' : 'false'); }
  el = document.getElementById('btn-fill'); if (el) { el.textContent = S.fillOn ? '지도에 없는 집 채우기: 켜짐' : '지도에 없는 집 채우기: 꺼짐'; el.setAttribute('aria-pressed', S.fillOn ? 'true' : 'false'); }
  el = document.getElementById('btn-fill2'); if (el) { el.textContent = S.fillOn ? '지도에 없는 집 채우기: 켜짐' : '지도에 없는 집 채우기: 꺼짐'; el.setAttribute('aria-pressed', S.fillOn ? 'true' : 'false'); }
  el = document.getElementById('btn-shadow'); if (el) { el.textContent = '그림자·소프트섀도우: ' + (RND.shadowOn ? '켜짐' : '꺼짐'); el.setAttribute('aria-pressed', RND.shadowOn ? 'true' : 'false'); }
  el = document.getElementById('btn-vol'); if (el) { el.textContent = '빛 효과(햇살·전조등 빔): ' + (RND.volOn ? '켜짐' : '꺼짐'); el.setAttribute('aria-pressed', RND.volOn ? 'true' : 'false'); }
  el = document.getElementById('fill-note'); if (el) { el.classList.toggle('hidden', !S.fillOn); }
  if (typeof DOM3 !== 'undefined' && DOM3.built) { layoutHud(); }
}

/* round 6: tests can force a minimap/nav redraw and read the map stats */
function forceMapRedraw() { DOM3._miniKey = ''; DOM3._navKey = ''; }

/* [08_cockpit3d] ROUND 14 — ETS2-style FULL 3D cockpit (no flat SVG): leather dashboard with procedural grain +
   normal/roughness maps, 3D hooded instrument binnacle with real 3D needles, analog dials + colour LCD (canvas
   texture), tilted embedded 3D navigation screen, 3D vent louvers, 3D hazard button, climate knobs, 3D leather
   steering wheel (torus rim + stitched leather + 3 spokes + airbag pad + multifunction buttons) linked 15:1 to the
   road wheel angle, 3D turn-signal / wiper column levers, 3D A-pillars / headliner / visors / door with grab handle,
   hood tip, 3D wipers, real 3D mirror housings fed by live WebGLRenderTarget rear/side views, and clickable
   Raycaster targets. Every cockpit mesh lives on layer 1 (visible only to the main camera; the mirror cameras,
   layers 2+0, never see the cabin). */

var CP = {
  built: false, g: null, scene: null, parts: {}, mats: {}, tex: {}, rt: null, fill: null, dome: null,
  clicks: [], state: {
    backlight: 0, leverL: 0, leverR: 0, hazPress: 0, hornPad: 0, headKnob: 0, wiperU: 0, lcdText: '',
    lastClick: null, clickCount: 0, mirrorFrames: 0, wheelDeg: 0, rpmNeedleDeg: 0, speedNeedleDeg: 0
  },
  info: {}
};

/* ---------- deterministic tiling value noise (JS, no assets) ---------- */
function cpHash2(ix, iy, seed) {
  var v = Math.sin((ix * 127.1 + iy * 311.7 + seed * 74.7) * 1.37) * 43758.5453;
  return v - Math.floor(v);
}
function cpNoiseTile(x, y, per, seed) {
  var xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  var sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  function h(a, b) { a = ((a % per) + per) % per; b = ((b % per) + per) % per; return cpHash2(a, b, seed); }
  var n00 = h(xi, yi), n10 = h(xi + 1, yi), n01 = h(xi, yi + 1), n11 = h(xi + 1, yi + 1);
  return (n00 + (n10 - n00) * sx) * (1 - sy) + (n01 + (n11 - n01) * sx) * sy;
}
function cpFbmTile(x, y, per, seed, oct) {
  var s = 0, amp = 0.5, tot = 0, p = per, f = 1;
  for (var o = 0; o < oct; o++) { s += amp * cpNoiseTile(x * f, y * f, p, seed + o * 13.7); tot += amp; amp *= 0.5; f *= 2; p *= 2; }
  return s / tot;
}
function cpNormalCanvasFromFn(size, fn, strength) {
  var h = new Float32Array(size * size), x, y;
  for (y = 0; y < size; y++) { for (x = 0; x < size; x++) { h[y * size + x] = fn(x / size, y / size); } }
  var k = mkCv(size, size), img = k.g.createImageData(size, size), d = img.data;
  for (y = 0; y < size; y++) {
    for (x = 0; x < size; x++) {
      var xl = h[y * size + ((x - 1 + size) % size)], xr = h[y * size + ((x + 1) % size)];
      var yu = h[((y - 1 + size) % size) * size + x], yd = h[((y + 1) % size) * size + x];
      var nx = -(xr - xl) * strength, ny = (yd - yu) * strength, nz = 1;
      var il = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      var o = (y * size + x) * 4;
      d[o] = Math.round((nx * il * 0.5 + 0.5) * 255); d[o + 1] = Math.round((ny * il * 0.5 + 0.5) * 255); d[o + 2] = Math.round((nz * il * 0.5 + 0.5) * 255); d[o + 3] = 255;
    }
  }
  k.g.putImageData(img, 0, 0);
  return k.c;
}
function cpGrayCanvasFromFn(size, fn) {
  var k = mkCv(size, size), img = k.g.createImageData(size, size), d = img.data, x, y;
  for (y = 0; y < size; y++) {
    for (x = 0; x < size; x++) {
      var g = Math.max(0, Math.min(1, fn(x / size, y / size))) * 255, o = (y * size + x) * 4;
      d[o] = d[o + 1] = d[o + 2] = Math.round(g); d[o + 3] = 255;
    }
  }
  k.g.putImageData(img, 0, 0);
  return k.c;
}

/* ---------- procedural textures (canvas only — zero external assets) ---------- */
function cpBuildTextures() {
  var T = CP.tex;
  // 1) soft-touch leather grain: pebbled ridges + fbm mottling -> normal map + roughness map (256 px tile)
  var leatherH = function (u, v) {
    var a = cpFbmTile(u * 18, v * 18, 18, 3.1, 3);
    var b = 1 - Math.abs(2 * cpNoiseTile(u * 44, v * 44, 44, 9.7) - 1);
    var c = cpNoiseTile(u * 90, v * 90, 90, 21.3);
    return 0.30 * a + 0.46 * b + 0.24 * c;
  };
  T.leatherN = cvTex(cpNormalCanvasFromFn(256, leatherH, 0.70), false, true);
  T.leatherN.repeat.set(7.0, 7.0);
  T.leatherR = cvTex(cpGrayCanvasFromFn(256, function (u, v) { return 0.86 + 0.09 * (leatherH(u, v) - 0.5) * 2.0; }), false, true);
  T.leatherR.repeat.set(7.0, 7.0);

  // 2) headliner fabric: fine woven speckle
  var fabricH = function (u, v) {
    return 0.45 * cpNoiseTile(u * 90, v * 90, 90, 5.5) + 0.35 * cpNoiseTile(u * 40, v * 6, 40, 7.7) + 0.2 * cpFbmTile(u * 8, v * 8, 8, 1.3, 3);
  };
  T.fabricN = cvTex(cpNormalCanvasFromFn(128, fabricH, 0.55), false, true);
  T.fabricN.repeat.set(18, 18);
  T.fabricR = cvTex(cpGrayCanvasFromFn(128, function (u, v) { return 0.82 + 0.18 * (fabricH(u, v) - 0.5) * 2; }), false, true);
  T.fabricR.repeat.set(18, 18);

  // 3) steering wheel leather tile with a stitched seam (u around the ring, v around the rim tube; v=0.25 = front face)
  var ws = 256, wc = mkCv(ws, 128), wg = wc.g;
  wg.fillStyle = '#15171b'; wg.fillRect(0, 0, ws, 128);
  // grain speckle
  for (var i = 0; i < 2400; i++) {
    var gx = (i * 73.13) % ws, gy = (i * 37.7) % 128, gv = cpHash2(i, 3, 5);
    wg.fillStyle = gv > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.10)';
    wg.fillRect(gx, gy, 1.5, 1.5);
  }
  // stitch rows at v ~ 0.27 and 0.33 (front-inner seam) — cream thread dashes with tiny holes
  var rows = [34, 44];
  for (var r = 0; r < rows.length; r++) {
    var y0 = rows[r];
    wg.fillStyle = 'rgba(0,0,0,0.55)'; wg.fillRect(0, y0 - 4, ws, 8);
    for (var s = 0; s < 16; s++) {
      var x0 = s * 16 + 2;
      wg.strokeStyle = '#cfc6b2'; wg.lineWidth = 2.2; wg.lineCap = 'round';
      wg.beginPath(); wg.moveTo(x0, y0 - 1.5); wg.lineTo(x0 + 9, y0 + 1.5); wg.stroke();
      wg.fillStyle = 'rgba(0,0,0,0.6)'; wg.beginPath(); wg.arc(x0 - 1.5, y0, 1.3, 0, 6.283); wg.fill();
      wg.beginPath(); wg.arc(x0 + 11.5, y0, 1.3, 0, 6.283); wg.fill();
    }
  }
  // subtle sheen band
  var sh = wg.createLinearGradient(0, 0, 0, 128);
  sh.addColorStop(0, 'rgba(255,255,255,0.05)'); sh.addColorStop(0.45, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.25)');
  wg.fillStyle = sh; wg.fillRect(0, 0, ws, 128);
  T.wheelMap = cvTex(wc.c, true, true);
  T.wheelN = cvTex(cpNormalCanvasFromFn(128, function (u, v) { return 0.35 * cpNoiseTile(u * 26, v * 16, 26, 4.4) + 0.65 * cpNoiseTile(u * 64, v * 36, 64, 8.8); }, 0.65), false, true);
  for (var k in T) { if (T[k] && T[k].isTexture && k.indexOf('wheel') === 0) { T[k].repeat.set(16, 1); } }

  // 4) instrument dials (analog faces + amber glow layer for the night backlight)
  T.dialRpm = cvTex(cpDrawDial('rpm', false), true, false);
  T.dialRpmGlow = cvTex(cpDrawDial('rpm', true), true, false);
  T.dialSpd = cvTex(cpDrawDial('spd', false), true, false);
  T.dialSpdGlow = cvTex(cpDrawDial('spd', true), true, false);

  // 5) cluster backing panel (satin black bezel sheet behind the dials / LCD)
  T.panel = cvTex(cpDrawPanel(), true, false);

  // 6) dynamic LCD + nav screen canvases (round 15: 2x resolution — 1024x608 LCD, 1024x576 nav; 1024x1024 leaf-grain wheel leather)
  T.lcdCv = mkCv(1024, 608);
  T.lcd = cvTex(T.lcdCv.c, true, false);
  T.lcd.generateMipmaps = false; T.lcd.minFilter = THREE.LinearFilter;
  T.navCv = mkCv(1024, 576);
  T.nav = cvTex(T.navCv.c, true, false);
  T.nav.generateMipmaps = false; T.nav.minFilter = THREE.LinearFilter;

  // round 15: windshield top sun-shade tint band (frit gradient: dense dark band at the header fading downward)
  var stc = mkCv(64, 256), sg = stc.g;
  var stg = sg.createLinearGradient(0, 0, 0, 256);
  stg.addColorStop(0.0, 'rgba(14,22,30,0.78)'); stg.addColorStop(0.30, 'rgba(20,30,40,0.50)');
  stg.addColorStop(0.68, 'rgba(26,38,48,0.16)'); stg.addColorStop(1.0, 'rgba(26,38,48,0.0)');
  sg.fillStyle = stg; sg.fillRect(0, 0, 64, 256);
  // faint dot-matrix frit pattern near the top edge
  for (var fy = 0; fy < 5; fy++) { for (var fx2 = 0; fx2 < 32; fx2++) { sg.fillStyle = 'rgba(10,16,22,' + (0.30 - fy * 0.05) + ')'; sg.beginPath(); sg.arc(fx2 * 2 + (fy % 2), 4 + fy * 4, 0.9, 0, 6.283); sg.fill(); } }
  T.sunTint = cvTex(stc.c, true, false);

  // 7) indicator lamp icons (white glyphs tinted by material colour)
  T.lampHead = cvTex(cpDrawLampIcon('head'), true, false);
  T.lampHigh = cvTex(cpDrawLampIcon('high'), true, false);
  T.lampSide = cvTex(cpDrawLampIcon('side'), true, false);

  // 8) steering wheel button glyph atlas (6 cells: -, U, +, L, H, W)
  T.btns = cvTex(cpDrawButtons(), true, false);
}

function cpDrawDial(kind, glow) {
  var SZ = 256, k = mkCv(SZ, SZ), g = k.g, cx = SZ / 2, cy = SZ / 2, R = SZ * 0.47;
  if (glow) { g.fillStyle = '#000'; g.fillRect(0, 0, SZ, SZ); }
  else {
    var rg = g.createRadialGradient(cx, cy * 0.78, SZ * 0.04, cx, cy, R * 1.02);
    rg.addColorStop(0, '#1d232b'); rg.addColorStop(0.60, '#0d1116'); rg.addColorStop(1, '#04060a');
    g.fillStyle = rg; g.fillRect(0, 0, SZ, SZ);
    g.strokeStyle = 'rgba(125,140,160,0.42)'; g.lineWidth = 2.5; g.beginPath(); g.arc(cx, cy, R * 0.985, 0, 6.283); g.stroke();
    g.strokeStyle = 'rgba(60,72,88,0.55)'; g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, R * 0.74, 0, 6.283); g.stroke();
    // glass sheen
    var sh = g.createLinearGradient(0, 0, SZ, SZ);
    sh.addColorStop(0, 'rgba(255,255,255,0.07)'); sh.addColorStop(0.4, 'rgba(255,255,255,0)');
    g.fillStyle = sh; g.beginPath(); g.arc(cx, cy, R * 0.985, 0, 6.283); g.fill();
  }
  var A0 = 135, A1 = 405;
  function ang(m) { return (A0 + (A1 - A0) * m) * Math.PI / 180; }
  var maxV = kind === 'rpm' ? 8 : 160;
  var majorStep = kind === 'rpm' ? 1 : 20, minorStep = kind === 'rpm' ? 0.25 : 5;
  var colMajor = glow ? '#ffa23e' : '#f1f5fb', colMinor = glow ? '#a85a14' : '#8593a6', colRed = glow ? '#ff4a2a' : '#e2483c';
  if (kind === 'rpm') {
    g.strokeStyle = colRed; g.lineWidth = SZ * 0.052; g.lineCap = 'butt';
    g.beginPath(); g.arc(cx, cy, R * 0.885, ang(6.5 / 8), ang(1), false); g.stroke();
  }
  // ticks
  for (var v = 0; v <= maxV + 1e-6; v += minorStep) {
    var m = v / maxV, a = ang(m);
    var isMajor = Math.abs(v / majorStep - Math.round(v / majorStep)) < 1e-6;
    var r0 = isMajor ? R * 0.79 : R * 0.855, r1 = R * 0.968;
    var red = (kind === 'rpm' && v >= 6.5);
    g.strokeStyle = red ? colRed : (isMajor ? colMajor : colMinor);
    g.lineWidth = isMajor ? 5.4 : 2.4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke();
  }
  // numbers (rpm 0..8, speed 0..160 every 20)
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 ' + Math.round(SZ * 0.105) + 'px ' + FONT_KR_B;
  for (var nv = 0; nv <= maxV + 1e-6; nv += majorStep) {
    var a2 = ang(nv / maxV), rr = R * 0.615;
    g.fillStyle = (kind === 'rpm' && nv >= 6.5) ? colRed : colMajor;
    g.fillText(String(nv), cx + Math.cos(a2) * rr, cy + Math.sin(a2) * rr + 1);
  }
  // centre labels
  g.font = '700 ' + Math.round(SZ * 0.070) + 'px ' + FONT_KR;
  g.fillStyle = glow ? '#d98a36' : '#8fa0b4';
  g.fillText(kind === 'rpm' ? 'RPM ×1000' : 'km/h', cx, cy + R * 0.44);
  return k.c;
}

function cpDrawPanel() {
  var W = 1024, H = 390, k = mkCv(W, H), g = k.g;
  // rounded satin-black cluster sheet
  g.fillStyle = '#06080b'; g.fillRect(0, 0, W, H);
  var rg = g.createRadialGradient(W * 0.5, H * 0.1, 40, W * 0.5, H * 0.5, W * 0.62);
  rg.addColorStop(0, '#141920'); rg.addColorStop(0.55, '#0a0d12'); rg.addColorStop(1, '#05070a');
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  // horizontal brushed trim line
  var lg = g.createLinearGradient(0, 0, W, 0);
  lg.addColorStop(0, 'rgba(150,165,185,0)'); lg.addColorStop(0.2, 'rgba(170,185,205,0.35)'); lg.addColorStop(0.5, 'rgba(210,222,238,0.55)'); lg.addColorStop(0.8, 'rgba(170,185,205,0.35)'); lg.addColorStop(1, 'rgba(150,165,185,0)');
  g.fillStyle = lg; g.fillRect(0, 6, W, 3);
  // outline shadows of the two dial wells and the LCD recess
  function well(cx, cy, r) {
    g.fillStyle = '#030405'; g.beginPath(); g.arc(cx, cy, r + 16, 0, 6.283); g.fill();
    g.strokeStyle = 'rgba(120,135,155,0.35)'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, r + 17, 0, 6.283); g.stroke();
  }
  well(512 - 0.165 * 2048, 195 - 0.012 * 2048, 0.070 * 2048);
  well(512 + 0.165 * 2048, 195 - 0.012 * 2048, 0.070 * 2048);
  g.fillStyle = '#030405'; g.fillRect(512 - 0.086 * 2048, 195 - 0.016 * 2048 - 0.051 * 2048, 0.172 * 2048, 0.102 * 2048);
  g.strokeStyle = 'rgba(120,135,155,0.30)'; g.lineWidth = 3;
  g.strokeRect(512 - 0.086 * 2048, 195 - 0.016 * 2048 - 0.051 * 2048, 0.172 * 2048, 0.102 * 2048);
  // lamp strip at the top centre (between LCD and panel top)
  g.fillStyle = '#040608'; g.fillRect(512 - 115, 2, 230, 54);
  return k.c;
}

function cpDrawLampIcon(kind) {
  var k = mkCv(96, 64), g = k.g;
  g.clearRect(0, 0, 96, 64);
  g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 5; g.lineCap = 'round'; g.lineJoin = 'round';
  if (kind === 'head') {
    // low-beam lamp: D-shaped lamp with slanted rays
    g.beginPath(); g.moveTo(36, 16); g.lineTo(36, 48); g.arc(36, 32, 16, Math.PI * 0.5, -Math.PI * 0.5, true); g.closePath(); g.fill();
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(58, 22); g.lineTo(84, 34); g.stroke();
    g.beginPath(); g.moveTo(58, 32); g.lineTo(84, 44); g.stroke();
    g.beginPath(); g.moveTo(58, 42); g.lineTo(84, 54); g.stroke();
  } else if (kind === 'high') {
    g.beginPath(); g.moveTo(30, 16); g.lineTo(30, 48); g.arc(30, 32, 16, Math.PI * 0.5, -Math.PI * 0.5, true); g.closePath(); g.fill();
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(54, 22); g.lineTo(88, 22); g.stroke();
    g.beginPath(); g.moveTo(54, 32); g.lineTo(88, 32); g.stroke();
    g.beginPath(); g.moveTo(54, 42); g.lineTo(88, 42); g.stroke();
  } else {
    // side/parking lamp: two small lamps facing outward
    g.beginPath(); g.ellipse(22, 32, 12, 17, 0, 0, 6.283); g.fill();
    g.beginPath(); g.ellipse(74, 32, 12, 17, 0, 0, 6.283); g.fill();
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(40, 24); g.lineTo(56, 24); g.stroke();
    g.beginPath(); g.moveTo(40, 32); g.lineTo(56, 32); g.stroke();
    g.beginPath(); g.moveTo(40, 40); g.lineTo(56, 40); g.stroke();
  }
  return k.c;
}

function cpDrawButtons() {
  var k = mkCv(384, 64), g = k.g;
  g.fillStyle = '#0b0d10'; g.fillRect(0, 0, 384, 64);
  var labels = ['−', 'U', '+', 'L', 'H', 'W'];
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (var i = 0; i < 6; i++) {
    var x = i * 64 + 32;
    g.fillStyle = '#10141a'; g.fillRect(i * 64 + 4, 4, 56, 56);
    g.strokeStyle = '#2c3644'; g.lineWidth = 2; g.strokeRect(i * 64 + 4, 4, 56, 56);
    g.fillStyle = '#dfe8f2'; g.font = '700 30px ' + FONT_KR_B;
    g.fillText(labels[i], x, 34);
  }
  return k.c;
}

/* ---------- geometry helpers ---------- */
function cpRRShape(w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  var s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
function cpRRRingShape(w, h, r, hw, hh, hr) {
  var outer = cpRRShape(w, h, r), hole = new THREE.Path();
  var x = -hw / 2, y = -hh / 2; hr = Math.min(hr, hw / 2, hh / 2);
  hole.moveTo(x + hr, y); hole.lineTo(x + hw - hr, y); hole.quadraticCurveTo(x + hw, y, x + hw, y + hr);
  hole.lineTo(x + hw, y + hh - hr); hole.quadraticCurveTo(x + hw, y + hh, x + hw - hr, y + hh);
  hole.lineTo(x + hr, y + hh); hole.quadraticCurveTo(x, y + hh, x, y + hh - hr);
  hole.lineTo(x, y + hr); hole.quadraticCurveTo(x, y, x + hr, y);
  outer.holes.push(hole);
  return outer;
}
function cpExtrude(shape, thick, bevel, seg) {
  bevel = bevel || 0; seg = seg || 2;
  var core = Math.max(0.001, thick - 2 * bevel);
  var g = new THREE.ExtrudeGeometry(shape, { depth: core, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: seg, steps: 1, curveSegments: 5 });
  g.translate(0, 0, -core / 2);
  return g;
}
/* rounded beam between two points (rounded-rect cross-section w x d, extruded along the segment) */
function cpBeamGeo(a, b, w, d, bevel) {
  var va = new THREE.Vector3(a[0], a[1], a[2]), vb = new THREE.Vector3(b[0], b[1], b[2]);
  var dir = vb.clone().sub(va), len = dir.length();
  var g = cpExtrude(cpRRShape(w, d, Math.min(w, d) * 0.28), len, bevel || 0.004, 2);
  var q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
  var m = new THREE.Matrix4().compose(va.clone().add(vb).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  return g;
}
/* merge geometries (position / normal / uv) with optional matrices -> one BufferGeometry (one draw call) */
function cpMerge(list) {
  var pos = [], nrm = [], uv = [], v = new THREE.Vector3(), i, k;
  for (i = 0; i < list.length; i++) {
    var it = list[i], g = it.geo.index ? it.geo.toNonIndexed() : it.geo.clone();
    if (it.m) { g.applyMatrix4(it.m); }
    if (!g.attributes.normal) { g.computeVertexNormals(); }
    var pa = g.attributes.position.array, na = g.attributes.normal.array, ua = g.attributes.uv ? g.attributes.uv.array : null;
    for (k = 0; k < pa.length; k++) { pos.push(pa[k]); nrm.push(na[k]); }
    var nverts = pa.length / 3;
    if (ua) { for (k = 0; k < nverts * 2; k++) { uv.push(ua[k]); } }
    else { for (k = 0; k < nverts; k++) { uv.push(0, 0); } }
    g.dispose();
  }
  var out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}
function cpM4(mBase, x, y, z, rx, ry, rz) {
  var l = partMatrix(x || 0, y || 0, z || 0, rx || 0, ry || 0, rz || 0);
  return mBase ? new THREE.Matrix4().multiplyMatrices(mBase, l) : l;
}
function cpFlipU(g) {
  var a = g.attributes.uv;
  for (var i = 0; i < a.count; i++) { a.setX(i, 1 - a.getX(i)); }
  a.needsUpdate = true;
  return g;
}

/* ---------- materials ---------- */
function cpBuildMaterials() {
  var T = CP.tex, M = CP.mats;
  M.leather = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.86, metalness: 0.0, normalMap: T.leatherN, roughnessMap: T.leatherR, normalScale: new THREE.Vector2(0.26, 0.26), envMapIntensity: 0.30 });
  M.headliner = new THREE.MeshStandardMaterial({ color: 0x30333a, roughness: 0.95, metalness: 0.0, normalMap: T.fabricN, roughnessMap: T.fabricR, normalScale: new THREE.Vector2(0.20, 0.20), envMapIntensity: 0.18 });
  M.plastic = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.56, metalness: 0.06, normalMap: T.leatherN, normalScale: new THREE.Vector2(0.16, 0.16), envMapIntensity: 0.35 });
  M.gloss = new THREE.MeshStandardMaterial({ color: 0x0b0d11, roughness: 0.16, metalness: 0.25, envMapIntensity: 0.9 });
  M.alu = new THREE.MeshStandardMaterial({ color: 0xb8c0ca, roughness: 0.28, metalness: 0.92, envMapIntensity: 1.0 });
  M.darkChrome = new THREE.MeshStandardMaterial({ color: 0x565d66, roughness: 0.30, metalness: 0.90, envMapIntensity: 0.55 });
  M.hoodPaint = new THREE.MeshPhysicalMaterial({ color: 0xc9cfd6, roughness: 0.44, metalness: 0.0, clearcoat: 0.45, clearcoatRoughness: 0.20, envMapIntensity: 0.45 });
  M.wheelLeather = new THREE.MeshStandardMaterial({ color: 0x2c2e32, map: T.wheelMap, roughness: 0.62, metalness: 0.0, normalMap: T.wheelN, normalScale: new THREE.Vector2(0.42, 0.42), envMapIntensity: 0.35 });
  M.marker = new THREE.MeshStandardMaterial({ color: 0x9d978a, roughness: 0.75, metalness: 0.0 });
  M.airbag = new THREE.MeshStandardMaterial({ color: 0x1b1e22, roughness: 0.76, metalness: 0.02, normalMap: T.leatherN, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 0.28 });
  M.dialRpm = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.dialRpm, emissive: 0xffffff, emissiveMap: T.dialRpmGlow, emissiveIntensity: 0.0, roughness: 0.42, metalness: 0.0 });
  M.dialSpd = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.dialSpd, emissive: 0xffffff, emissiveMap: T.dialSpdGlow, emissiveIntensity: 0.0, roughness: 0.42, metalness: 0.0 });
  M.panel = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.panel, roughness: 0.5, metalness: 0.1 });
  M.needle = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1d8, emissiveIntensity: 0.25, roughness: 0.35, metalness: 0.0 });
  M.needleHub = new THREE.MeshStandardMaterial({ color: 0x2a2e34, roughness: 0.3, metalness: 0.8 });
  M.lcd = new THREE.MeshBasicMaterial({ map: T.lcd, toneMapped: true });
  M.nav = new THREE.MeshBasicMaterial({ map: T.nav, toneMapped: true });
  M.navGlass = new THREE.MeshPhysicalMaterial({ color: 0xbfd4e8, transparent: true, opacity: 0.10, roughness: 0.04, metalness: 0.0, clearcoat: 1.0, depthWrite: false, envMapIntensity: 1.2 });
  M.glass = new THREE.MeshPhysicalMaterial({ color: 0xa8c6da, transparent: true, opacity: 0.055, roughness: 0.05, metalness: 0.0, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.0 });
  M.mirrorRear = new THREE.MeshBasicMaterial({ map: null, toneMapped: true });
  M.mirrorSide = new THREE.MeshBasicMaterial({ map: null, toneMapped: true });
  M.wiper = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.42, metalness: 0.5, envMapIntensity: 0.6 });
  M.hazard = new THREE.MeshStandardMaterial({ color: 0xc0261c, emissive: 0xff3524, emissiveIntensity: 0.06, roughness: 0.42, metalness: 0.05 });
  M.lampHead = new THREE.MeshBasicMaterial({ map: T.lampHead, color: 0x1c3a24, transparent: true, depthWrite: false, toneMapped: true });
  M.lampHigh = new THREE.MeshBasicMaterial({ map: T.lampHigh, color: 0x14284a, transparent: true, depthWrite: false, toneMapped: true });
  M.lampSide = new THREE.MeshBasicMaterial({ map: T.lampSide, color: 0x1a3220, transparent: true, depthWrite: false, toneMapped: true });
  M.led = new THREE.MeshStandardMaterial({ color: 0x3a2a10, emissive: 0xffa23a, emissiveIntensity: 0.05, roughness: 0.4, metalness: 0.0 });
  M.dome = new THREE.MeshStandardMaterial({ color: 0xd9d2c0, emissive: 0xffdba8, emissiveIntensity: 0.02, roughness: 0.5, metalness: 0.0 });
  M.btns = new THREE.MeshBasicMaterial({ map: T.btns, toneMapped: true });
  M.ventBack = new THREE.MeshBasicMaterial({ color: 0x020304, toneMapped: true });
  // round 15: sun-shade frit tint + rain glass layer (droplets, trails, wiper wipe fans)
  M.sunTint = new THREE.MeshBasicMaterial({ map: T.sunTint, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: true });
  M.stitch = new THREE.MeshStandardMaterial({ color: 0xcfc6b2, roughness: 0.72, metalness: 0.0, envMapIntensity: 0.25 });
  CP.rainGlassUniforms = { uTime: { value: 0 }, uWet: { value: 1.0 }, uLMin: { value: 1.44 }, uRMin: { value: 1.40 }, uRefill: { value: 0 } };
  M.rainGlass = new THREE.ShaderMaterial({
    uniforms: CP.rainGlassUniforms, transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide, fog: false,
    vertexShader: [
      'varying vec2 vUv;',
      'void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
    ].join('\n'),
    fragmentShader: [
      'uniform float uTime; uniform float uWet; uniform float uLMin; uniform float uRMin; uniform float uRefill;',
      'varying vec2 vUv;',
      'float h21(vec2 p){ p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.23); return fract(p.x * p.y); }',
      'float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
      '  float a = h21(i), b = h21(i + vec2(1.0, 0.0)), c = h21(i + vec2(0.0, 1.0)), d = h21(i + vec2(1.0, 1.0));',
      '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }',
      'float beads(vec2 P, float scale, float dens, float seed){',
      '  vec2 g = P * scale; vec2 ci = floor(g); vec2 cf = fract(g) - 0.5;',
      '  float rnd = h21(ci + seed);',
      '  if (rnd < dens) return 0.0;',
      '  vec2 off = (vec2(h21(ci + seed + 1.7), h21(ci + seed + 4.1)) - 0.5) * 0.55;',
      '  float rad = 0.10 + 0.17 * h21(ci + seed + 9.1);',
      '  vec2 q = cf - off;',
      '  float d = length(q * vec2(1.0, 0.82));',
      '  float body = smoothstep(rad, rad * 0.72, d);',
      '  float rim = smoothstep(rad * 1.05, rad * 0.90, d) * smoothstep(rad * 0.78, rad * 0.92, d);',
      '  float glint = smoothstep(rad * 0.34, 0.0, length(q + vec2(rad * 0.28, rad * 0.24)));',
      '  return body * 0.28 + rim * 0.36 + glint * 0.92;',
      '}',
      'void main() {',
      '  vec2 P = vec2((vUv.x - 0.5) * 1.64, vUv.y * 0.79);',
      '  float trail = 0.0;',
      '  {',
      '    vec2 tp = vec2(P.x * 34.0, P.y * 3.2 + uTime * 0.9);',
      '    vec2 ti = floor(tp); vec2 tf = fract(tp) - 0.5;',
      '    float rnd = h21(ti + 3.3);',
      '    float lane = smoothstep(0.42, 0.06, abs(tf.x)) * step(0.78, rnd);',
      '    float seg = 0.5 + 0.5 * sin(tf.y * 14.0 + rnd * 40.0);',
      '    trail = lane * seg * 0.40 * step(0.35, vn(tp * vec2(1.0, 0.35)) * 1.25);',
      '  }',
      '  float big = beads(P + vec2(0.0, uTime * 0.012), 30.0, 0.60, 5.1);',
      '  float mid = beads(P + vec2(0.31, 0.17), 62.0, 0.58, 17.7);',
      '  float fine = beads(P, 118.0, 0.50, 31.3) * 0.50;',
      '  float drops = clamp(big * 0.55 + mid * 0.45 + fine * 0.35 + trail * 0.50, 0.0, 1.2);',
      '  float wipe = 0.0;',
      '  {',
      '    float dxL = P.x + 0.60, dyL = P.y;',
      '    float rL = length(vec2(dxL, dyL));',
      '    float phiL = atan(-dxL, dyL);',
      '    wipe = max(wipe, step(0.04, rL) * step(rL, 0.64) * step(uLMin - 0.10, phiL) * step(phiL, 1.50));',
      '  }',
      '  {',
      '    float dxR = P.x + 0.06, dyR = P.y;',
      '    float rR = length(vec2(dxR, dyR));',
      '    float phiR = atan(-dxR, dyR);',
      '    wipe = max(wipe, step(0.05, rR) * step(rR, 0.66) * step(uRMin - 0.10, phiR) * step(phiR, 1.48));',
      '  }',
      '  float refill = uRefill * (0.18 + 0.50 * beads(P, 80.0, 0.45, 51.1));',
      '  float zone = mix(1.0, refill, wipe);',
      '  float a = (0.02 + drops * 0.52) * zone * uWet;',
      '  vec3 col = mix(vec3(0.70, 0.80, 0.92), vec3(0.98, 1.0, 1.0), clamp(drops * 0.8, 0.0, 1.0));',
      '  a = clamp(a, 0.0, 0.78);',
      '  gl_FragColor = vec4(col, a);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}'
    ].join('\n')
  });
}

/* ---------- shared build bags (static geometry merged per material) ---------- */
var CPB = null;
function cpBag(key, geo, m) { (CPB[key] || (CPB[key] = [])).push({ geo: geo, m: m || null }); }
function cpFlushBags(root) {
  for (var key in CPB) {
    if (!CPB[key].length) { continue; }
    var merged = new THREE.Mesh(cpMerge(CPB[key]), CP.mats[key]);
    merged.name = 'cp_' + key;
    merged.castShadow = false; merged.receiveShadow = false;
    cpL1(merged);
    root.add(merged);
    CP.parts['bag_' + key] = merged;
  }
  CPB = null;
}
function cpL1(o) {
  if (o.isMesh || o.isPoints || o.isLine) { o.layers.set(1); } else if (o.isLight) { o.layers.enableAll(); }
  if (o.children) { for (var i = 0; i < o.children.length; i++) { cpL1(o.children[i]); } }
  return o;
}
function cpMesh(geo, mat, parent) {
  var m = new THREE.Mesh(geo, mat);
  m.castShadow = false; m.receiveShadow = false;
  m.layers.set(1);
  if (parent) { parent.add(m); }
  return m;
}
function cpPlane(w, h, mat, parent) {
  var g = new THREE.PlaneGeometry(w, h);
  return cpMesh(g, mat, parent);
}

/* ---------- the cockpit geometry ---------- */
function buildCockpit3D(scene) {
  if (CP.built) { return; }
  CP.built = true; CP.scene = scene;
  var root = new THREE.Group(); root.name = 'cockpit3d'; root.visible = false; root.rotation.order = 'YXZ';
  scene.add(root); CP.g = root;
  cpBuildTextures();
  cpBuildMaterials();
  CPB = {};

  var WX = -0.36;
  var M = CP.mats;

  /* ====== 1. dashboard: top pad + raked face body + binnacle arch ====== */
  // top pad (soft-touch leather) with rolled front lip
  cpBag('leather', extrudeProfile([[-1.01, 1.040], [-0.90, 1.022], [-0.80, 1.010], [-0.735, 1.002], [-0.705, 0.992], [-0.690, 0.978], [-0.690, 0.962], [-0.72, 0.953], [-0.80, 0.955], [-0.92, 0.968], [-1.01, 0.980]], 1.86, 0.022), null);
  // body / face slab under it (face runs from (-0.875,0.94) down-forward to (-0.775,0.60))
  cpBag('leather', extrudeProfile([[-0.86, 0.965], [-0.875, 0.94], [-0.775, 0.60], [-0.79, 0.56], [-0.985, 0.53], [-1.01, 0.58], [-1.01, 0.96]], 1.84, 0.014), null);
  // brushed aluminium dash accent strip under the lip (subtle, catches sun / night light)
  cpBag('darkChrome', cpBeamGeo([-0.86, 0.948, -0.878], [0.9, 0.948, -0.878], 0.012, 0.012, 0.002), null);

  // passenger glovebox seam + handle (right side)
  cpBag('darkChrome', cpBeamGeo([0.44, 0.800, -0.838], [0.87, 0.800, -0.838], 0.008, 0.006, 0.002), null);
  cpBag('alu', cpBeamGeo([0.56, 0.818, -0.830], [0.71, 0.818, -0.830], 0.016, 0.010, 0.004), null);

  // hooded binnacle arch (hollow tunnel extruded 0.24 m from z=-0.79 to the rim at z=-0.55)
  var arch = new THREE.Shape();
  (function () {
    var rxo = 0.302, ryo = 0.162, rxi = 0.262, ryi = 0.131, yb = -0.170;
    arch.moveTo(-rxo, yb); arch.lineTo(-rxo, 0);
    arch.absellipse(0, 0, rxo, ryo, Math.PI, 0, true, 0);
    arch.lineTo(rxo, yb); arch.lineTo(rxi, yb); arch.lineTo(rxi, 0);
    arch.absellipse(0, 0, rxi, ryi, 0, Math.PI, false, 0);
    arch.lineTo(-rxi, yb); arch.lineTo(-rxo, yb);
  })();
  var archG = new THREE.ExtrudeGeometry(arch, { depth: 0.228, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, steps: 1, curveSegments: 20 });
  cpBag('leather', archG, partMatrix(WX, 1.000, -0.79, 0, 0, 0));
  // binnacle rim trim (thin dark-chrome lip around the arch opening)
  var lip = new THREE.Shape();
  (function () {
    var rxo = 0.310, ryo = 0.169, rxi = 0.298, ryi = 0.158;
    lip.moveTo(-rxo, 0.035); lip.lineTo(-rxo, 0); lip.absellipse(0, 0, rxo, ryo, Math.PI, 0, true, 0);
    lip.lineTo(rxo, 0.035); lip.lineTo(rxi, 0.035); lip.lineTo(rxi, 0); lip.absellipse(0, 0, rxi, ryi, 0, Math.PI, false, 0);
    lip.lineTo(-rxi, 0.035); lip.lineTo(-rxo, 0.035);
  })();
  cpBag('darkChrome', new THREE.ExtrudeGeometry(lip, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2, curveSegments: 20 }), partMatrix(WX, 1.000, -0.568, 0, 0, 0));

  /* ====== 2. instrument cluster (bezel slab, panel face, dials, needles, LCD, lamps) ====== */
  var clX = WX, clY = 0.960, clZ = -0.653, clRot = -0.05;
  cpBag('gloss', cpExtrude(cpRRShape(0.560, 0.238, 0.03), 0.026, 0.006, 3), partMatrix(clX, clY, clZ - 0.010, clRot, 0, 0));
  cpBag('alu', cpBeamGeo([clX - 0.255, clY - 0.123, clZ - 0.004], [clX + 0.255, clY - 0.123, clZ - 0.004], 0.008, 0.008, 0.002), null);

  var cl = new THREE.Group(); cl.position.set(clX, clY, clZ); cl.rotation.x = clRot; root.add(cl); CP.parts.cluster = cl;
  cpPlane(0.52, 0.198, M.panel, cl).position.set(0, 0, 0.0005);

  var dialXs = [-0.165, 0.165], dialY = 0.012;
  CP.parts.dialRpm = cpMesh(new THREE.CircleGeometry(0.0700, 48), M.dialRpm, cl); CP.parts.dialRpm.position.set(dialXs[0], dialY, 0.0035);
  CP.parts.dialSpd = cpMesh(new THREE.CircleGeometry(0.0700, 48), M.dialSpd, cl); CP.parts.dialSpd.position.set(dialXs[1], dialY, 0.0035);
  // 3D bezel rings (real torus chrome rings proud of the face)
  var rings = cpMerge([
    { geo: new THREE.TorusGeometry(0.0720, 0.0046, 10, 48), m: partMatrix(dialXs[0], dialY, 0.008, 0, 0, 0) },
    { geo: new THREE.TorusGeometry(0.0720, 0.0046, 10, 48), m: partMatrix(dialXs[1], dialY, 0.008, 0, 0, 0) }
  ]);
  cpMesh(rings, M.darkChrome, cl);
  // needles (real 3D blades rotating about the dial centre)
  function makeNeedle(px) {
    var g = new THREE.Group(); g.position.set(px, dialY, 0.0078); cl.add(g);
    var sh = new THREE.Shape();
    sh.moveTo(-0.0044, -0.014); sh.lineTo(0.0044, -0.014); sh.lineTo(0.0024, 0.061); sh.lineTo(-0.0024, 0.061); sh.closePath();
    var ng = cpExtrude(sh, 0.0024, 0.0006, 1);
    cpMesh(ng, M.needle, g);
    var hub = cpMesh(new THREE.CylinderGeometry(0.0088, 0.0098, 0.005, 18), M.needleHub, g);
    hub.rotation.x = Math.PI / 2; hub.position.z = 0.001;
    return g;
  }
  CP.parts.needleRpm = makeNeedle(dialXs[0]);
  CP.parts.needleSpd = makeNeedle(dialXs[1]);

  // colour LCD
  var lcd = cpPlane(0.164, 0.0974, M.lcd, cl); lcd.position.set(0, 0.016, 0.0038);
  // thin chrome frame around the LCD
  cpBag('darkChrome', cpExtrude(cpRRRingShape(0.176, 0.109, 0.013, 0.164, 0.0974, 0.009), 0.006, 0.0015, 2), partMatrix(clX, clY + 0.016, clZ + 0.003, clRot, 0, 0));

  // 3D indicator lamps (green headlight / blue high beam / green side) — thin plates in the bottom lamp strip
  var lampGeo = new THREE.PlaneGeometry(0.030, 0.020);
  var lh = cpMesh(lampGeo, M.lampHead, cl); lh.position.set(-0.062, 0.082, 0.0045);
  var lhb = cpMesh(lampGeo, M.lampHigh, cl); lhb.position.set(-0.020, 0.082, 0.0045);
  var lls = cpMesh(lampGeo, M.lampSide, cl); lls.position.set(0.022, 0.082, 0.0045);

  /* ====== 3. centre fascia: tilted black-gloss panel with embedded nav, vents, hazard button, knobs ====== */
  var FA = { x: 0.215, y: 0.775, z: -0.80, rot: -0.28 };
  var fM = partMatrix(FA.x, FA.y, FA.z, FA.rot, 0, 0);
  cpBag('gloss', cpExtrude(cpRRShape(0.40, 0.345, 0.032), 0.014, 0.005, 3), fM);
  // thin silver surround line
  cpBag('darkChrome', cpExtrude(cpRRRingShape(0.410, 0.355, 0.036, 0.398, 0.343, 0.032), 0.010, 0.002, 2), fM);

  var fa = new THREE.Group(); fa.position.set(FA.x, FA.y, FA.z); fa.rotation.x = FA.rot; root.add(fa); CP.parts.fascia = fa;

  // nav housing ring + screen + glossy glass
  cpBag('gloss', cpExtrude(cpRRRingShape(0.309, 0.172, 0.018, 0.271, 0.152, 0.010), 0.030, 0.004, 2), cpM4(fM, 0, 0.062, 0.020, 0, 0, 0));
  var navScr = cpPlane(0.267, 0.150, M.nav, fa); navScr.position.set(0, 0.062, 0.0165); CP.parts.navScreen = navScr;
  var navGl = cpPlane(0.273, 0.156, M.navGlass, fa); navGl.position.set(0, 0.062, 0.0305); navGl.renderOrder = 6; CP.parts.navGlass = navGl;

  // two 3D air vents flanking the hazard button (frame rings, real angled slats, divider + thumb wheel, dark cavity)
  var vxs = [-0.088, 0.088], vy = -0.062;
  for (var vi = 0; vi < 2; vi++) {
    var vx = vxs[vi];
    cpBag('gloss', cpExtrude(cpRRRingShape(0.100, 0.056, 0.012, 0.086, 0.043, 0.008), 0.024, 0.003, 2), cpM4(fM, vx, vy, 0.010, 0, 0, 0));
    cpBag('darkChrome', cpExtrude(cpRRRingShape(0.104, 0.060, 0.013, 0.094, 0.050, 0.010), 0.006, 0.0015, 2), cpM4(fM, vx, vy, 0.0235, 0, 0, 0));
    // cavity back
    cpBag('ventBack', new THREE.PlaneGeometry(0.086, 0.043), cpM4(fM, vx, vy, -0.002, 0, 0, 0));
    // 5 angled 3D slats (dark metal, real fins)
    for (var si = 0; si < 5; si++) {
      var sy = -0.0145 + si * 0.0072;
      var sg = new THREE.BoxGeometry(0.084, 0.0040, 0.015);
      cpBag('darkChrome', sg, cpM4(fM, vx, vy + sy, 0.009, 0.55, 0, 0));
    }
    // vertical centre divider + thumb wheel
    cpBag('plastic', new THREE.BoxGeometry(0.006, 0.043, 0.016), cpM4(fM, vx, vy, 0.012, 0, 0, 0));
    var tw = new THREE.CylinderGeometry(0.0065, 0.0065, 0.012, 14);
    cpBag('alu', tw, cpM4(fM, vx, vy, 0.017, 0, 0, Math.PI / 2));
  }

  // hazard button (real 3D red rounded triangle that presses in + blinks) with a black base plate
  cpBag('gloss', cpExtrude(cpRRShape(0.066, 0.056, 0.008), 0.012, 0.003, 2), cpM4(fM, 0, vy, 0.010, 0, 0, 0));
  var hazG = new THREE.Group(); hazG.position.set(0, vy, 0.018); fa.add(hazG); CP.parts.hazard = hazG;
  var tri = new THREE.Shape();
  (function () { var r = 0.023; tri.moveTo(0, r); tri.lineTo(-r * 0.92, -r * 0.72); tri.lineTo(r * 0.92, -r * 0.72); tri.closePath(); })();
  var hazGeo = cpExtrude(tri, 0.016, 0.004, 2);
  var hazMesh = cpMesh(hazGeo, M.hazard, hazG); CP.parts.hazardMesh = hazMesh;
  var tri2 = new THREE.Shape();
  (function () { var r = 0.0115; tri2.moveTo(0, r); tri2.lineTo(-r * 0.92, -r * 0.72); tri2.lineTo(r * 0.92, -r * 0.72); tri2.closePath(); })();
  var haz2 = cpMesh(cpExtrude(tri2, 0.004, 0.001, 1), M.darkChrome, hazG); haz2.position.z = 0.0085;

  // twin knurled climate knobs with chrome rings and amber pointer LEDs
  var kxs = [-0.088, 0.088], ky = -0.122;
  for (var ki = 0; ki < 2; ki++) {
    var kx = kxs[ki];
    cpBag('plastic', new THREE.CylinderGeometry(0.021, 0.0235, 0.026, 26, 1), cpM4(fM, kx, ky, 0.019, Math.PI / 2, 0, 0));
    cpBag('alu', new THREE.TorusGeometry(0.0255, 0.0026, 8, 30), cpM4(fM, kx, ky, 0.024, 0, 0, 0));
    cpBag('alu', new THREE.BoxGeometry(0.0032, 0.012, 0.003), cpM4(fM, kx, ky + 0.008, 0.034, 0, 0, ki ? -0.6 : 0.5));
    cpBag('led', new THREE.CircleGeometry(0.0032, 10), cpM4(fM, kx + (ki ? 0.031 : -0.031), ky + 0.017, 0.0085, 0, 0, 0));
  }

  /* ====== 4. left door: top pad, inner panel, armrest, handle, window rail ====== */
  cpBag('leather', extrudeProfile([[-0.985, 1.005], [-0.975, 1.035], [-0.5, 1.042], [0.28, 1.020], [0.30, 0.990], [0.27, 0.945], [-0.6, 0.930], [-0.96, 0.930]], 0.115, 0.020), partMatrix(-0.878, 0, 0));
  cpBag('leather', extrudeProfile([[-1.0, 0.95], [-1.0, 0.60], [0.30, 0.60], [0.30, 0.95]], 0.05, 0.012), partMatrix(-0.905, 0, 0));
  cpBag('leather', cpBeamGeo([-0.862, 0.862, -0.95], [-0.862, 0.862, 0.12], 0.055, 0.075, 0.014), null);
  cpBag('alu', cpBeamGeo([-0.838, 0.952, -0.88], [-0.838, 0.952, -0.66], 0.018, 0.028, 0.005), null);
  cpBag('headliner', cpBeamGeo([-0.845, 1.462, -0.335], [-0.855, 1.49, 0.30], 0.06, 0.075, 0.015), null);

  /* ====== 5. A-pillars, headliner, sun visors, overhead console, grab handle ====== */
  cpBag('headliner', cpBeamGeo([-0.868, 1.468, -0.33], [-0.915, 1.035, -0.985], 0.070, 0.062, 0.018), null);
  cpBag('headliner', cpBeamGeo([0.862, 1.468, -0.33], [0.918, 1.035, -0.985], 0.070, 0.062, 0.018), null);
  // grab handle on the left A-pillar (truck-style) with standoffs
  cpBag('darkChrome', cpBeamGeo([-0.835, 1.315, -0.545], [-0.862, 1.175, -0.77], 0.020, 0.020, 0.006), null);
  cpBag('darkChrome', cpBeamGeo([-0.842, 1.30, -0.565], [-0.872, 1.265, -0.632], 0.016, 0.016, 0.004), null);
  cpBag('darkChrome', cpBeamGeo([-0.855, 1.19, -0.742], [-0.89, 1.155, -0.80], 0.016, 0.016, 0.004), null);
  // headliner slab
  cpBag('headliner', extrudeProfile([[-0.345, 1.462], [-0.32, 1.448], [-0.10, 1.472], [0.30, 1.495], [0.30, 1.58], [-0.345, 1.555]], 1.72, 0.02), null);
  // sun visors (hinged slabs tilted down slightly)
  cpBag('headliner', cpExtrude(cpRRShape(0.58, 0.16, 0.03), 0.012, 0.005, 2), partMatrix(-0.47, 1.428, -0.272, -Math.PI / 2 + 0.14, 0, 0));
  cpBag('headliner', cpExtrude(cpRRShape(0.58, 0.16, 0.03), 0.012, 0.005, 2), partMatrix(0.38, 1.428, -0.272, -Math.PI / 2 + 0.14, 0, 0));
  // overhead console with two dome-light lenses
  cpBag('plastic', cpExtrude(cpRRShape(0.26, 0.062, 0.02), 0.085, 0.012, 2), partMatrix(-0.04, 1.432, -0.292, 0.16, 0, 0));
  var domeL = cpMesh(cpExtrude(cpRRShape(0.042, 0.026, 0.008), 0.008, 0.002, 1), M.dome, root); domeL.position.set(-0.10, 1.404, -0.298); domeL.rotation.x = 0.16 + Math.PI / 2;
  var domeR = cpMesh(cpExtrude(cpRRShape(0.042, 0.026, 0.008), 0.008, 0.002, 1), M.dome, root); domeR.position.set(0.02, 1.404, -0.298); domeR.rotation.x = 0.16 + Math.PI / 2;
  CP.parts.domeL = domeL; CP.parts.domeR = domeR;

  /* ====== 6. cowl grille, hood tip (bonnet end), windshield glass ====== */
  cpBag('plastic', cpExtrude(cpRRShape(1.70, 0.075, 0.012), 0.022, 0.004, 2), partMatrix(0, 1.036, -1.028, -Math.PI / 2, 0, 0));
  cpBag('hoodPaint', extrudeProfile([[-1.03, 1.036], [-1.12, 1.040], [-1.45, 1.032], [-1.70, 1.020], [-1.79, 0.996], [-1.80, 0.955], [-1.70, 0.978], [-1.45, 0.988], [-1.12, 0.996], [-1.03, 0.994]], 1.58, 0.03), null);
  cpBag('hoodPaint', cpBeamGeo([-0.41, 1.048, -1.08], [-0.41, 1.033, -1.62], 0.030, 0.009, 0.004), null);
  cpBag('hoodPaint', cpBeamGeo([0.41, 1.048, -1.08], [0.41, 1.033, -1.62], 0.030, 0.009, 0.004), null);

  // windshield glass (very subtle reflection layer; gives the glass a sheen without blocking the view)
  (function () {
    var g = new THREE.BufferGeometry();
    var v = new Float32Array([-0.82, 1.045, -1.005, 0.82, 1.045, -1.005, 0.80, 1.462, -0.335, -0.80, 1.462, -0.335]);
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    var m = cpMesh(g, M.glass, root); m.renderOrder = 5; CP.parts.windshield = m;
  })();
  function cpWindQuad(t0, t1, halfW, off) {
    var B = [0, 1.045, -1.005], T = [0, 1.462, -0.335], gzn = [0, -0.849, 0.5285];
    function P(t, s) { return [(B[0] + (T[0] - B[0]) * t) + s * halfW + gzn[0] * off, (B[1] + (T[1] - B[1]) * t) + gzn[1] * off, (B[2] + (T[2] - B[2]) * t) + gzn[2] * off]; }
    var g = new THREE.BufferGeometry();
    var v = new Float32Array([].concat(P(t0, -1), P(t0, 1), P(t1, 1), P(t1, -1)));
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    return g;
  }
  // upper sun-shade tint band (frit gradient) always present on the windshield top
  var sunTintMesh = cpMesh(cpWindQuad(0.58, 1.0, 0.805, 0.004), M.sunTint, root);
  sunTintMesh.renderOrder = 6; CP.parts.sunTint = sunTintMesh;
  // rain glass layer: droplets + running trails + wiper wipe fans (shown only when it rains)
  var rainGlassMesh = cpMesh(cpWindQuad(0.0, 1.0, 0.815, 0.007), M.rainGlass, root);
  rainGlassMesh.renderOrder = 7; rainGlassMesh.visible = false; CP.parts.rainGlass = rainGlassMesh;

  /* ====== 7. headlight switch knob on the left of the binnacle ====== */
  var hlKnob = new THREE.Group(); hlKnob.position.set(-0.715, 0.938, -0.862); root.add(hlKnob); CP.parts.headKnob = hlKnob;
  var knBase = cpExtrude(cpRRShape(0.082, 0.082, 0.02), 0.016, 0.004, 2);
  cpMesh(knBase, M.gloss, hlKnob).rotation.x = 0.12;
  var knDial = cpMesh(new THREE.CylinderGeometry(0.027, 0.029, 0.026, 26), M.plastic, hlKnob); knDial.rotation.x = Math.PI / 2; knDial.position.z = 0.022;
  CP.parts.headKnobDial = knDial;
  var knPtr = cpMesh(new THREE.BoxGeometry(0.004, 0.016, 0.004), M.alu, knDial); knPtr.position.set(0, 0.011, 0.014);
  var knRing = cpMesh(new THREE.TorusGeometry(0.031, 0.003, 8, 28), M.alu, hlKnob); knRing.position.z = 0.030;
  var knLed = cpMesh(new THREE.CircleGeometry(0.0036, 10), M.led, hlKnob); knLed.position.set(0.045, 0.020, 0.010);
  var knLbl = cpMesh(new THREE.PlaneGeometry(0.026, 0.026), M.lampHead, hlKnob); knLbl.position.set(0, -0.030, 0.0105);

  /* ====== 7b. round 15: centre console top pad + gear selector gate bezel (right of the fascia) ====== */
  cpBag('leather', cpExtrude(cpRRShape(0.20, 0.30, 0.035), 0.030, 0.008, 2), partMatrix(0.44, 0.560, -0.735, -0.18, 0, 0));
  cpBag('gloss', cpExtrude(cpRRShape(0.060, 0.170, 0.016), 0.007, 0.002, 2), partMatrix(0.44, 0.585, -0.760, -0.18, 0, 0));
  cpBag('darkChrome', cpExtrude(cpRRRingShape(0.070, 0.180, 0.019, 0.060, 0.170, 0.016), 0.005, 0.0015, 2), partMatrix(0.44, 0.585, -0.760, -0.18, 0, 0));

  cpFlushBags(root);

  /* ====== 7c. round 15: 3D gear selector (leather boot, brushed shaft, gloss knob, chrome gate studs) ====== */
  (function () {
    var gearG = new THREE.Group(); gearG.position.set(0.44, 0.590, -0.770); gearG.rotation.x = -0.18; root.add(gearG); CP.parts.gearLever = gearG;
    var boot = cpMesh(new THREE.CylinderGeometry(0.015, 0.036, 0.064, 14), M.leather, gearG); boot.position.set(0, 0.030, 0.004);
    var gknob = cpMesh(cpExtrude(cpRRShape(0.044, 0.034, 0.014), 0.032, 0.009, 3), M.gloss, gearG); gknob.position.set(0, 0.120, 0.006); gknob.rotation.x = Math.PI / 2 - 0.22;
    var aluParts = [
      { geo: new THREE.CylinderGeometry(0.0060, 0.0072, 0.070, 10), m: partMatrix(0, 0.082, 0.004) },
      { geo: cpExtrude(cpRRShape(0.024, 0.010, 0.004), 0.004, 0.001, 1), m: partMatrix(0, 0.136, 0.004, Math.PI / 2 - 0.22, 0, 0) }
    ];
    for (var gi = 0; gi < 4; gi++) {
      aluParts.push({ geo: new THREE.CircleGeometry(0.0034, 8), m: partMatrix(-0.018 + gi * 0.012, 0.008, 0.012, -Math.PI / 2 + 0.18, 0, 0) });
    }
    cpMesh(cpMerge(aluParts), M.alu, gearG);
  })();

  /* ====== 8. steering wheel ====== */
  cpBuildWheel(root, WX);

  /* ====== 9. steering column shroud + column levers ====== */
  cpBag = null; // no more bags
  var shroud = cpMesh(cpBeamGeo([WX, 0.992, -0.275], [WX, 0.846, -0.665], 0.105, 0.105, 0.022), M.plastic, root);
  CP.parts.shroud = shroud;
  var shroudCap = cpMesh(cpExtrude(cpRRShape(0.13, 0.12, 0.03), 0.03, 0.008, 2), M.plastic, root);
  shroudCap.position.set(WX, 0.845, -0.665); shroudCap.rotation.x = -0.45;
  cpBuildStalks(root, WX);

  /* ====== 10. mirrors (3D housings + live render-target glass) ====== */
  cpBuildMirrors(root);

  /* ====== 11. 3D windshield wipers ====== */
  cpBuildWipers(root);

  /* ====== 12. interior lights ====== */
  var fill = new THREE.PointLight(0xffd9b0, 0.3, 6.0, 2.0);
  fill.position.set(-0.24, 1.28, -0.12);
  root.add(fill); CP.fill = fill;

  /* ====== 13. clickable proxies + input ====== */
  cpBuildProxies(root);
  cpInitInput();

  cpL1(root);

  // render targets for the live mirrors
  var rtR = new THREE.WebGLRenderTarget(512, 160, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, stencilBuffer: false });
  rtR.texture.colorSpace = THREE.SRGBColorSpace;
  var rtS = new THREE.WebGLRenderTarget(256, 160, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, stencilBuffer: false });
  rtS.texture.colorSpace = THREE.SRGBColorSpace;
  CP.rt = { rear: rtR, side: rtS };
  M.mirrorRear.map = rtR.texture; M.mirrorRear.needsUpdate = true;
  M.mirrorSide.map = rtS.texture; M.mirrorSide.needsUpdate = true;

  CP.built = true;
  updateCockpit3D(0);
}

/* ---------- steering wheel: torus leather rim, 3 spokes, airbag pad, button pods ---------- */
function cpBuildWheel(root, WX) {
  var M = CP.mats;
  var tilt = new THREE.Group(); tilt.position.set(WX, 0.995, -0.28); tilt.rotation.x = -0.35; root.add(tilt);
  var spin = new THREE.Group(); tilt.add(spin);
  CP.parts.wheelTilt = tilt; CP.parts.wheelSpin = spin;

  var R = 0.222, TU = 0.022;          // rim centre radius 0.222 -> outer 0.244, inner 0.200 (ETS2-size wheel)
  var rimG = new THREE.TorusGeometry(R, TU, 18, 72);
  cpMesh(rimG, M.wheelLeather, spin);
  var mk = cpMesh(new THREE.TorusGeometry(R, TU + 0.0008, 10, 4, 0.050), M.marker, spin);
  mk.rotation.z = Math.PI / 2 - 0.025;
  // round 15: stitched leather grip bolsters at 10 & 2 o'clock (thicker wrap + two cream thread arcs each)
  var bolsterList = [], stitchList = [];
  for (var gs = -1; gs <= 1; gs += 2) {
    var ac = Math.PI / 2 - gs * 0.62;
    bolsterList.push({ geo: new THREE.TorusGeometry(R, TU + 0.0035, 12, 16, 0.50), m: partMatrix(0, 0, 0, 0, 0, ac - 0.25) });
    stitchList.push({ geo: new THREE.TorusGeometry(R + TU * 0.24, 0.0016, 4, 18, 0.44), m: partMatrix(0, 0, 0.0212, 0.34, 0, ac - 0.22) });
    stitchList.push({ geo: new THREE.TorusGeometry(R - TU * 0.24, 0.0016, 4, 18, 0.44), m: partMatrix(0, 0, 0.0212, -0.34, 0, ac - 0.22) });
  }
  cpMesh(cpMerge(bolsterList), M.wheelLeather, spin);
  cpMesh(cpMerge(stitchList), M.stitch, spin);

  function spokeShape(pts) { var s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) { s.lineTo(pts[i][0], pts[i][1]); } s.closePath(); return s; }
  // round 15: slimmer, more refined spokes (was 0.030..-0.034 wide)
  var lSpoke = spokeShape([[-0.050, 0.021], [-0.11, 0.024], [-0.194, 0.019], [-0.205, 0.009], [-0.205, -0.015], [-0.11, -0.022], [-0.050, -0.019]]);
  var rSpoke = spokeShape([[0.050, 0.021], [0.11, 0.024], [0.194, 0.019], [0.205, 0.009], [0.205, -0.015], [0.11, -0.022], [0.050, -0.019]]);
  var bSpoke = spokeShape([[-0.030, -0.046], [-0.025, -0.11], [-0.018, -0.198], [0.018, -0.198], [0.025, -0.11], [0.030, -0.046]]);
  var hubCyl = new THREE.CylinderGeometry(0.050, 0.056, 0.034, 26);
  var baseG = cpMerge([
    { geo: cpExtrude(lSpoke, 0.017, 0.004, 2), m: partMatrix(0, 0, 0, 0, 0, 0) },
    { geo: cpExtrude(rSpoke, 0.017, 0.004, 2), m: partMatrix(0, 0, 0, 0, 0, 0) },
    { geo: cpExtrude(bSpoke, 0.017, 0.004, 2), m: partMatrix(0, 0, 0, 0, 0, 0) },
    { geo: hubCyl, m: partMatrix(0, 0, -0.006, Math.PI / 2, 0, 0) }
  ]);
  cpMesh(baseG, M.plastic, spin);
  var trimG = cpMerge([
    { geo: cpExtrude(cpRRShape(0.060, 0.0065, 0.0025), 0.004, 0.001, 1), m: partMatrix(-0.130, 0.002, 0.0105, 0, 0, 0.015) },
    { geo: cpExtrude(cpRRShape(0.060, 0.0065, 0.0025), 0.004, 0.001, 1), m: partMatrix(0.130, 0.002, 0.0105, 0, 0, -0.015) },
    { geo: cpExtrude(cpRRShape(0.0065, 0.076, 0.0025), 0.004, 0.001, 1), m: partMatrix(0, -0.120, 0.0105, 0, 0, 0) }
  ]);
  cpMesh(trimG, M.alu, spin);

  var podG = cpMerge([
    { geo: cpExtrude(cpRRShape(0.074, 0.036, 0.010), 0.010, 0.003, 2), m: partMatrix(-0.108, 0.001, 0.0195, 0, 0, 0.10) },
    { geo: cpExtrude(cpRRShape(0.074, 0.036, 0.010), 0.010, 0.003, 2), m: partMatrix(0.108, 0.001, 0.0195, 0, 0, -0.10) }
  ]);
  cpMesh(podG, M.gloss, spin);
  var cellsL = [-0.130, -0.108, -0.086], cellsR = [0.086, 0.108, 0.130], cellIdx = [0, 1, 2, 3, 4, 5];
  var btnList = [];
  function addBtn(cx, cy, ci) {
    var g = new THREE.PlaneGeometry(0.021, 0.021), uv = g.attributes.uv;
    for (var i = 0; i < uv.count; i++) { var u = uv.getX(i); uv.setX(i, (ci + u) / 6); }
    btnList.push({ geo: g, m: partMatrix(cx, cy, 0.0258, 0, 0, 0) });
  }
  for (var i = 0; i < 3; i++) { addBtn(cellsL[i], 0.0006, cellIdx[i]); addBtn(cellsR[i], 0.0006, cellIdx[i + 3]); }
  cpMesh(cpMerge(btnList), M.btns, spin);

  // airbag / horn pad (separate group so it presses in when the horn sounds)
  var pad = new THREE.Group(); pad.position.set(0, 0.002, 0.016); spin.add(pad); CP.parts.hornPad = pad;
  cpMesh(cpExtrude(cpRRShape(0.108, 0.064, 0.022), 0.020, 0.008, 3), M.airbag, pad);
  var emblem = cpMesh(cpExtrude(cpRRRingShape(0.052, 0.024, 0.011, 0.040, 0.014, 0.006), 0.004, 0.001, 2), M.alu, pad);
  emblem.position.z = 0.0125;
  var embIn = cpMesh(new THREE.PlaneGeometry(0.038, 0.012), M.glass, pad); embIn.position.z = 0.0135;
}

/* ---------- column levers (turn signal left, wiper right) ---------- */
function cpBuildStalks(root, WX) {
  var M = CP.mats;
  var bL = new THREE.Group(); bL.position.set(WX - 0.075, 0.968, -0.412); root.add(bL); CP.parts.stalkL = bL;
  var armL = cpMerge([
    { geo: cpBeamGeo([-0.005, 0, 0], [-0.138, 0.006, -0.055], 0.020, 0.016, 0.006), m: null },
    { geo: new THREE.CylinderGeometry(0.0100, 0.0120, 0.032, 14), m: partMatrix(-0.150, 0.007, -0.060, 0, 0, Math.PI / 2) }
  ]);
  cpMesh(armL, M.plastic, bL);
  var ringL = cpMesh(new THREE.TorusGeometry(0.0110, 0.0022, 8, 18), M.alu, bL); ringL.position.set(-0.135, 0.006, -0.054); ringL.rotation.y = Math.PI / 2;

  var bR = new THREE.Group(); bR.position.set(WX + 0.075, 0.968, -0.412); root.add(bR); CP.parts.stalkR = bR;
  var armR = cpMerge([
    { geo: cpBeamGeo([0.005, 0, 0], [0.108, -0.006, -0.052], 0.020, 0.016, 0.006), m: null },
    { geo: new THREE.CylinderGeometry(0.0100, 0.0120, 0.028, 14), m: partMatrix(0.120, -0.007, -0.057, 0, 0, Math.PI / 2) },
    // wiper twist knob
    { geo: cpExtrude(cpRRShape(0.020, 0.011, 0.004), 0.014, 0.003, 1), m: partMatrix(0.092, 0.003, -0.050, 0.5, 0.3, 0) }
  ]);
  cpMesh(armR, M.plastic, bR);
  var ringR = cpMesh(new THREE.TorusGeometry(0.0110, 0.0022, 8, 18), M.alu, bR); ringR.position.set(0.108, -0.006, -0.052); ringR.rotation.y = Math.PI / 2;

  // pivot boots (static)
  var bootG = cpMerge([
    { geo: new THREE.SphereGeometry(0.022, 14, 10), m: partMatrix(WX - 0.068, 0.972, -0.412, 0, 0, Math.PI / 2) },
    { geo: new THREE.SphereGeometry(0.022, 14, 10), m: partMatrix(WX + 0.068, 0.972, -0.412, 0, 0, Math.PI / 2) }
  ]);
  cpMesh(bootG, M.plastic, root);
}

/* ---------- 3D mirrors ---------- */
function cpBuildMirrors(root) {
  var M = CP.mats;
  var EYE = new THREE.Vector3(-0.31, 1.215, 0.16);

  // ---- rear-view mirror: housing + glass fed by the rear render target (glass faces the driver's eye) ----
  var rm = new THREE.Group(); rm.position.set(-0.115, 1.378, -0.250);
  var rmP = rm.position.clone(), rmT = new THREE.Vector3(-0.295, 1.185, 0.16);
  rm.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(rmT, rmP, new THREE.Vector3(0, 1, 0)));
  root.add(rm); CP.parts.mirrorRearGroup = rm;
  var rmGlass = cpMesh(cpFlipU(new THREE.PlaneGeometry(0.192, 0.052)), M.mirrorRear, rm); rmGlass.position.z = 0.011; CP.parts.mirrorRearGlass = rmGlass;
  cpMesh(cpExtrude(cpRRRingShape(0.226, 0.086, 0.020, 0.190, 0.050, 0.013), 0.030, 0.007, 3), M.gloss, rm);
  var rmBack = cpMesh(cpExtrude(cpRRShape(0.214, 0.074, 0.018), 0.016, 0.006, 2), M.plastic, rm); rmBack.position.z = -0.019;
  // stem from the windshield header
  cpMesh(cpBeamGeo([-0.075, 1.462, -0.318], [-0.105, 1.418, -0.268], 0.024, 0.018, 0.006), M.plastic, root);
  var sensor = cpMesh(cpExtrude(cpRRShape(0.12, 0.05, 0.016), 0.05, 0.01, 2), M.plastic, root); sensor.position.set(0.03, 1.452, -0.312); sensor.rotation.x = 1.05;

  // ---- left side mirror outside the driver's window (glass faces back toward the cabin) ----
  var sm = new THREE.Group(); sm.position.set(-1.008, 1.092, -0.70);
  var smP = sm.position.clone(), smT = new THREE.Vector3(-0.30, 1.15, 1.05);
  sm.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(smT, smP, new THREE.Vector3(0, 1, 0)));
  root.add(sm); CP.parts.mirrorSideGroup = sm;
  var smGlass = cpMesh(cpFlipU(new THREE.PlaneGeometry(0.185, 0.112)), M.mirrorSide, sm); smGlass.position.z = 0.012; CP.parts.mirrorSideGlass = smGlass;
  cpMesh(cpExtrude(cpRRRingShape(0.222, 0.148, 0.032, 0.183, 0.110, 0.020), 0.056, 0.012, 3), M.gloss, sm);
  var smBack = cpMesh(cpExtrude(cpRRShape(0.21, 0.136, 0.03), 0.026, 0.010, 2), M.plastic, sm); smBack.position.z = -0.036;
  // door arm + base
  cpMesh(cpBeamGeo([-0.905, 1.00, -0.70], [-0.985, 1.065, -0.70], 0.055, 0.038, 0.01), M.gloss, root);
  var smBase = cpMesh(cpExtrude(cpRRShape(0.07, 0.10, 0.02), 0.02, 0.006, 2), M.gloss, root); smBase.position.set(-0.925, 0.99, -0.685); smBase.rotation.y = -1.25;
}

/* ---------- 3D windshield wipers (sweep driven by S.wiperPhase; visible only in the rain) ---------- */
function cpBuildWipers(root) {
  var M = CP.mats;
  var gy = new THREE.Vector3(0, 0.5285, 0.849).normalize();
  var gx = new THREE.Vector3(1, 0, 0);
  var gz = new THREE.Vector3().crossVectors(gx, gy).normalize();   // inward normal (toward cabin)
  var wroot = new THREE.Group();
  var p0 = new THREE.Vector3(0, 1.045, -1.005).addScaledVector(gz, -0.012);
  wroot.position.copy(p0);
  wroot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(gx, gy, gz));
  root.add(wroot); CP.parts.wiperRoot = wroot;

  function makeWiper(px, L, bladeLen) {
    var g = new THREE.Group(); g.position.set(px, 0.0, 0); wroot.add(g);
    var parts = [
      { geo: cpBeamGeo([0, 0, 0.006], [0, L, 0.006], 0.020, 0.014, 0.004), m: null },
      { geo: new THREE.BoxGeometry(bladeLen, 0.020, 0.012), m: partMatrix(0, L, 0.012, 0, 0, 0) },
      { geo: new THREE.BoxGeometry(bladeLen - 0.012, 0.011, 0.009), m: partMatrix(0, L, 0.001, 0, 0, 0) },
      { geo: new THREE.CylinderGeometry(0.016, 0.019, 0.022, 14), m: partMatrix(0, 0, 0.006, Math.PI / 2, 0, 0) }
    ];
    cpMesh(cpMerge(parts), M.wiper, g);
    return g;
  }
  CP.parts.wipL = makeWiper(-0.60, 0.36, 0.50);
  CP.parts.wipR = makeWiper(-0.06, 0.38, 0.52);
  wroot.visible = false;
}

/* ---------- clickable proxies (invisible raycast volumes) + pointer input ---------- */
function cpProxy(parent, action, label, w, h, d, x, y, z, rx, ry, rz) {
  var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false }));
  m.position.set(x, y, z);
  if (rx || ry || rz) { m.rotation.set(rx || 0, ry || 0, rz || 0); }
  m.visible = false;
  m.layers.set(1);
  m.userData.r14Action = action; m.userData.r14Label = label;
  parent.add(m);
  CP.clicks.push(m);
  return m;
}
function cpBuildProxies(root) {
  var fa = CP.parts.fascia, spin = CP.parts.wheelSpin, pad = CP.parts.hornPad;
  cpProxy(fa, 'hazard', '비상등 버튼', 0.068, 0.068, 0.05, 0, -0.062, 0.03);
  cpProxy(pad, 'horn', '핸들 혼 패드', 0.115, 0.075, 0.05, 0, 0.002, 0.025);
  // left pod: cruise - / toggle / +
  cpProxy(spin, 'cruiseMinus', '크루즈 -5', 0.022, 0.030, 0.03, -0.130, 0.001, 0.03);
  cpProxy(spin, 'cruiseToggle', '크루즈 켜기/끄기', 0.022, 0.030, 0.03, -0.108, 0.001, 0.03);
  cpProxy(spin, 'cruisePlus', '크루즈 +5', 0.022, 0.030, 0.03, -0.086, 0.001, 0.03);
  // right pod: headlights / horn / wipers
  cpProxy(spin, 'headCycle', '전조등 전환', 0.022, 0.030, 0.03, 0.086, 0.001, 0.03);
  cpProxy(spin, 'horn', '핸들 혼 버튼', 0.022, 0.030, 0.03, 0.108, 0.001, 0.03);
  cpProxy(spin, 'wiper', '와이퍼 (비) 전환', 0.022, 0.030, 0.03, 0.130, 0.001, 0.03);
  // headlight knob
  cpProxy(CP.parts.headKnob, 'headCycle', '전조등 노브', 0.07, 0.07, 0.05, 0, 0, 0.02);
  // column levers
  cpProxy(CP.parts.stalkL, 'signalL', '깜빡이 레버 (좌)', 0.17, 0.05, 0.05, -0.085, 0.01, -0.03);
  cpProxy(CP.parts.stalkR, 'wiper', '와이퍼 레버', 0.17, 0.05, 0.05, 0.08, -0.006, -0.03);
  // nav screen (click = toggle minimap? no: cycles guidance refresh — kept as a passive display)
}
function performCockpitAction(name) {
  if (S.state !== 'drive') { return false; }
  var ok = false;
  if (name === 'hazard') { toggleHazard(); notice('비상등 ' + (S.haz ? '켜짐' : '꺼짐'), 1.4); ok = true; }
  else if (name === 'horn') { S.horn = false; S.hornT = Math.max(S.hornT || 0, 0.45); S.hornCount = (S.hornCount || 0) + 1; ok = true; }
  else if (name === 'cruiseToggle') { toggleCruise(); ok = true; }
  else if (name === 'cruisePlus') { cruiseAdjust(5); ok = true; }
  else if (name === 'cruiseMinus') { cruiseAdjust(-5); ok = true; }
  else if (name === 'headCycle') { cycleHeadlight(); ok = true; }
  else if (name === 'wiper') { toggleRain(); ok = true; }
  else if (name === 'signalL') { setSignal('L'); notice('좌 깜빡이', 1.2); ok = true; }
  else if (name === 'signalR') { setSignal('R'); notice('우 깡빡이', 1.2); ok = true; }
  if (ok) { CP.state.lastClick = { action: name, t: S.t }; CP.state.clickCount++; }
  return ok;
}
function cpPickNDC(nx, ny) {
  if (!RND.cam || !CP.built) { return null; }
  var rc = new THREE.Raycaster();
  rc.layers.enableAll();
  rc.setFromCamera(new THREE.Vector2(nx, ny), RND.cam);
  if (!CP.clicks.length) { return null; }
  var hits = rc.intersectObjects(CP.clicks, false);
  if (!hits || !hits.length) { return null; }
  var h = hits[0].object;
  return { action: h.userData.r14Action, label: h.userData.r14Label, dist: Math.round(hits[0].distance * 1000) / 1000 };
}
function cpClickAtPx(x, y) {
  var nx = (x / Math.max(1, RND.w)) * 2 - 1, ny = -((y / Math.max(1, RND.h)) * 2 - 1);
  var hit = cpPickNDC(nx, ny);
  if (hit) { performCockpitAction(hit.action); }
  return hit;
}
function cpInitInput() {
  var cv = RND.canvas; if (!cv || !cv.addEventListener) { return; }
  cv.addEventListener('pointerdown', function (ev) {
    if (S.view !== 2 || S.state !== 'drive') { return; }
    if (ev.button !== undefined && ev.button !== 0) { return; }
    var r = cv.getBoundingClientRect();
    cpClickAtPx(ev.clientX - r.left, ev.clientY - r.top);
  });
}

/* ---------- dynamic LCD + nav screen canvas drawing ---------- */
function cpDrawLcd() {
  var k = CP.tex.lcdCv, g = k.g, W = 512, H = 304, c = S.car;
  g.save(); g.setTransform(2, 0, 0, 2, 0, 0);   // round 15: 1024x608 canvas drawn in 512x304 design space
  var kmh = Math.round(Math.abs(c.v) * 3.6);
  var ph = S.night ? 2 : (S.dusk ? 1 : 0);
  var anySig = S.sigL || S.sigR || S.haz;
  var sigLOn = !!(anySig && S.blinkOn && (S.sigL || S.haz)), sigROn = !!(anySig && S.blinkOn && (S.sigR || S.haz));
  var crzOn = !!(S.cruise && S.cruise.on);
  var fp = fuelPct();
  var odoTxt = S.odo.toFixed(1).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  var clock = clockText(ph, S.t);
  var hl = (typeof headlightOn === 'function') ? headlightOn() : false;
  var hb = (typeof highBeamOn === 'function') ? highBeamOn() : false;
  // background
  g.fillStyle = '#04070b'; g.fillRect(0, 0, W, H);
  var gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#0c1420'); gr.addColorStop(0.5, '#070d15'); gr.addColorStop(1, '#05090f');
  g.fillStyle = gr; g.fillRect(3, 3, W - 6, H - 6);
  g.strokeStyle = '#233247'; g.lineWidth = 3; g.strokeRect(4, 4, W - 8, H - 8);
  // top row: turn arrows / CRUISE / lamps
  g.textAlign = 'center'; g.textBaseline = 'middle';
  function arrow(x, dir, on, col) {
    g.fillStyle = on ? col : 'rgba(70,88,104,0.30)';
    g.beginPath();
    if (dir < 0) { g.moveTo(x - 24, 26); g.lineTo(x + 14, 8); g.lineTo(x + 14, 44); }
    else { g.moveTo(x + 24, 26); g.lineTo(x - 14, 8); g.lineTo(x - 14, 44); }
    g.closePath(); g.fill();
  }
  arrow(40, -1, sigLOn, '#46ff7a');
  arrow(W - 40, 1, sigROn, '#46ff7a');
  g.font = '700 32px ' + FONT_KR_B;
  g.fillStyle = crzOn ? '#58ff8e' : 'rgba(70,96,80,0.26)';
  g.fillText('CRUISE', 256, 27);
  if (crzOn) { g.font = '700 20px ' + FONT_KR; g.fillStyle = '#9fffc0'; g.fillText(String(Math.round(S.cruise.target)), 256, 56); }
  // indicator lamps (drawn bright; 3D lamp meshes sit in front too)

  // left: speed limit roundel
  var lim = c.limit || 0;
  g.beginPath(); g.arc(70, 118, 34, 0, 6.283); g.fillStyle = '#f4f6f8'; g.fill();
  g.lineWidth = 7; g.strokeStyle = '#e23a2e'; g.stroke();
  g.fillStyle = '#15181c'; g.font = '700 30px ' + FONT_KR_B; g.fillText(lim ? String(lim) : '—', 70, 120);
  g.font = '700 13px ' + FONT_KR; g.fillStyle = '#7f93a8'; g.fillText('제한속도', 70, 168);

  // centre: big digital speed
  g.font = '800 102px ' + FONT_KR_B;
  g.fillStyle = '#f6fbff';
  g.fillText(String(kmh), 256, 124);
  g.font = '700 20px ' + FONT_KR; g.fillStyle = '#8ea3b8'; g.fillText('km/h', 256, 176);

  // right: gear
  g.font = '700 18px ' + FONT_KR; g.fillStyle = '#8ea3b8'; g.fillText('GEAR', 438, 78);
  g.font = '800 62px ' + FONT_KR_B; g.fillStyle = '#ffd27a'; g.fillText(gearLabel(c), 438, 126);

  // bottom: fuel bar + odometer + clock + climate
  g.textAlign = 'left';
  g.font = '700 16px ' + FONT_KR; g.fillStyle = '#8ea3b8'; g.fillText('연료', 22, 208);
  g.fillStyle = '#16202c'; g.fillRect(62, 197, 190, 20);
  var fcol = fp < 0.15 ? '#ff5a4a' : (fp < 0.35 ? '#ffb703' : '#6fe08a');
  if (fp < 0.15 && S.blinkOn) { fcol = '#ff3a2a'; }
  g.fillStyle = fcol; g.fillRect(64, 199, Math.max(2, 186 * clamp(fp, 0, 1)), 16);
  g.fillStyle = '#cfe0ee'; g.font = '700 18px ' + FONT_KR; g.fillText(Math.round(fp * 100) + '%', 262, 208);
  g.fillStyle = '#8ea3b8'; g.font = '700 15px ' + FONT_KR; g.fillText('ODO', 22, 246);
  g.fillStyle = '#e8f1fa'; g.font = '700 24px ' + FONT_KR_B; g.fillText(odoTxt + ' km', 22, 274);
  g.textAlign = 'right';
  g.fillStyle = '#e8f1fa'; g.font = '700 30px ' + FONT_KR_B; g.fillText(clock, W - 20, 222);
  g.fillStyle = '#8ea3b8'; g.font = '700 15px ' + FONT_KR; g.fillText('AC 22.0°C · AUTO', W - 20, 258);
  g.textAlign = 'center';
  CP.state.lcdInfo = { speed: kmh, gear: gearLabel(c), cruise: crzOn ? Math.round(S.cruise.target) : 0, limit: lim, fuelPct: Math.round(fp * 100), odo: odoTxt, clock: clock, sigLOn: sigLOn, sigROn: sigROn, haz: !!S.haz, headOn: hl, highBeam: hb, headMode: S.headMode || 0 };
  g.restore();
  CP.tex.lcd.needsUpdate = true;
}
function cpDrawNav() {
  var k = CP.tex.navCv, g = k.g, W = 512, H = 288, c = S.car;
  g.save(); g.setTransform(2, 0, 0, 2, 0, 0);   // round 15: 1024x576 canvas drawn in 512x288 design space
  var ph = S.night ? 2 : (S.dusk ? 1 : 0);
  var di = destInfo();
  g.fillStyle = '#060b14'; g.fillRect(0, 0, W, H);
  var gr = g.createLinearGradient(0, 0, W, H);
  gr.addColorStop(0, '#14243c'); gr.addColorStop(1, '#050a12');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  if (DOM3.nav) { g.drawImage(DOM3.nav, 8, 10, 264, 211); }
  g.strokeStyle = 'rgba(140,170,205,0.35)'; g.lineWidth = 2; g.strokeRect(8, 10, 264, 211);
  // small current-road strip under the map
  g.fillStyle = '#7f96ad'; g.font = '700 14px ' + FONT_KR; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.fillText('현재 도로', 12, 244);
  g.fillStyle = '#e6f0fa'; g.font = '700 21px ' + FONT_KR_B; g.fillText(c.road || '—', 12, 270);
  // right panel: guidance
  g.fillStyle = '#7f96ad'; g.font = '700 14px ' + FONT_KR; g.fillText('다음 목적지', 284, 28);
  g.fillStyle = '#f2f7fd'; g.font = '700 27px ' + FONT_KR_B;
  var name = di.has ? di.name : '—';
  if (name.length > 6) { g.font = '700 22px ' + FONT_KR_B; }
  g.fillText(name, 284, 58);
  g.fillStyle = '#ffcf66'; g.font = '700 30px ' + FONT_KR_B;
  g.fillText(di.has ? di.harr : '↑', 284, 104);
  g.font = '700 19px ' + FONT_KR; g.fillStyle = '#ffe2a6';
  g.fillText(di.has ? (di.hint + ' · ' + Math.round(di.dist) + 'm') : '목적지 없음', 322, 102);
  g.strokeStyle = 'rgba(130,160,195,0.28)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(284, 126); g.lineTo(500, 126); g.stroke();
  g.fillStyle = '#eef5fc'; g.font = '700 32px ' + FONT_KR_B; g.fillText(clockText(ph, S.t), 284, 170);
  g.fillStyle = '#8fa6bd'; g.font = '700 15px ' + FONT_KR; g.fillText('AC 22.0°C · AUTO', 284, 198);
  g.fillStyle = '#7f96ad'; g.font = '700 13px ' + FONT_KR; g.fillText('온양 드라이브 내비', 284, 268);
  // glossy diagonal sheen
  var gl = g.createLinearGradient(0, 0, W, H * 0.9);
  gl.addColorStop(0, 'rgba(255,255,255,0.10)'); gl.addColorStop(0.28, 'rgba(255,255,255,0)');
  g.fillStyle = gl; g.fillRect(0, 0, W, H);
  g.restore();
  CP.tex.nav.needsUpdate = true;
}

/* ---------- per-frame cockpit update (called from render3D before the main render) ---------- */
function updateCockpit3D(dt) {
  if (!CP.built) { return; }
  var c = S.car, P = CP.parts, St = CP.state;
  var on = (S.view === 2 && S.state === 'drive');
  if (CP.g.visible !== on) { CP.g.visible = on; }
  if (!on) { return; }
  // 1) pose: follow the car body, plus an independent, softer cabin sway (decoupled suspension feel)
  if (A3.carG) {
    CP.g.position.copy(A3.carG.position);
    CP.g.rotation.set(A3.carG.rotation.x, A3.carG.rotation.y, 0);
    var cab = A3.cabinDyn;
    if (cab) {
      CP.g.rotation.x += clamp(cab.p * 0.45, -0.04, 0.04);
      CP.g.rotation.z += clamp(cab.r * 0.55, -0.035, 0.035);
      CP.g.position.y += clamp((cab.y || 0) * 0.5, -0.03, 0.03);
    }
  }
  // 2) steering wheel — real gear-ratio angle (15:1): steeringWheelDeg is + for right (clockwise seen by the driver)
  var wheelDeg = (c.steerWheelDeg !== undefined) ? c.steerWheelDeg : ((c.steer || 0) * (typeof STEER_RATIO !== 'undefined' ? STEER_RATIO : 15) * RAD2DEG);
  St.wheelDeg = wheelDeg;
  P.wheelSpin.rotation.z = -wheelDeg * DEG;

  // 3) analog needles
  var rpmN = clamp(c.rpmN !== undefined ? c.rpmN : 0.25, 0, 1);
  var kmh = Math.abs(c.v) * 3.6;
  var rpmFrac = clamp(0.10 + rpmN * 0.90, 0, 1), spdFrac = clamp(kmh / 160, 0, 1);
  var rpmAng = 135 + 270 * rpmFrac, spdAng = 135 + 270 * spdFrac;
  St.rpmNeedleDeg = rpmAng; St.speedNeedleDeg = spdAng;
  P.needleRpm.rotation.z = -rpmAng * DEG;
  P.needleSpd.rotation.z = -spdAng * DEG;

  // 4) night / dusk backlight (amber dial glow, white needles, LEDs) — eased
  var ph = S.night ? 2 : (S.dusk ? 1 : 0);
  var target = ph === 2 ? 1.0 : (ph === 1 ? 0.62 : 0.05);
  if ((typeof headlightOn === 'function') && headlightOn() && ph === 0) { target = 0.55; }
  var bl = St.backlight + (target - St.backlight) * (dt > 0 ? Math.min(1, dt * 4) : 1);
  St.backlight = bl;
  var M = CP.mats;
  M.dialRpm.emissiveIntensity = 0.04 + 2.35 * bl;
  M.dialSpd.emissiveIntensity = 0.04 + 2.35 * bl;
  M.needle.emissiveIntensity = 0.20 + 1.85 * bl;
  M.led.emissiveIntensity = 0.05 + 2.6 * bl;
  M.dome.emissiveIntensity = 0.02 + (S.night ? 0.45 : (S.dusk ? 0.12 : 0.0));
  M.lcd.color.setScalar(0.90 + 0.14 * bl);
  M.nav.color.setScalar(0.88 + 0.16 * bl);
  if (CP.fill) {
    CP.fill.color.setHex(ph === 2 ? 0x9fb4e0 : (ph === 1 ? 0xffb072 : 0xd8e2f2));
    CP.fill.intensity = ph === 2 ? 0.55 : (ph === 1 ? 0.65 : 0.22);
  }
  M.hoodPaint.color.setHex(ph === 2 ? 0x343941 : (ph === 1 ? 0xb98a66 : 0xc9cfd6));
  M.hoodPaint.envMapIntensity = ph === 2 ? 0.22 : (ph === 1 ? 0.55 : 0.45);

  // 5) LCD + nav screen canvas textures (throttled, redrawn on change)
  var lcdKey = '' + Math.round(kmh) + '|' + gearLabel(c) + '|' + (S.cruise && S.cruise.on ? Math.round(S.cruise.target) : 0) + '|' + (c.limit || 0) + '|' + Math.round(fuelPct() * 100) + '|' + S.odo.toFixed(1) + '|' + clockText(ph, S.t) + '|' + (c.steer ? 1 : 0) + '|' + (S.blinkOn ? 1 : 0) + '|' + (S.sigL ? 1 : 0) + (S.sigR ? 1 : 0) + (S.haz ? 1 : 0) + '|' + (S.headMode || 0) + '|' + ph;
  St._lcdT = (St._lcdT || 0) + (dt > 0 ? dt : 0.016);
  if (lcdKey !== St.lcdKey || St._lcdT > 0.25) {
    St.lcdKey = lcdKey; St._lcdT = 0;
    cpDrawLcd();
  }
  St._navT = (St._navT || 0) + (dt > 0 ? dt : 0.016);
  var navKey = (DOM3.statsNavDraws || 0) + '|' + clockText(ph, S.t) + '|' + ph + '|' + ((S.cruise && S.cruise.on) ? S.cruise.target : 0);
  if (navKey !== St.navKey || St._navT > 1.0) {
    St.navKey = navKey; St._navT = 0;
    cpDrawNav();
  }

  // 6) column levers: turn signal up/down, wiper lever down in the rain
  var tgtL = S.sigL ? 0.30 : (S.sigR ? -0.08 : 0.10);
  var tgtR = S.rain ? -0.26 : 0.10;
  var lk = dt > 0 ? Math.min(1, dt * 12) : 1;
  St.leverL += (tgtL - St.leverL) * lk; St.leverR += (tgtR - St.leverR) * lk;
  P.stalkL.rotation.z = St.leverL;
  P.stalkR.rotation.z = St.leverR;
  // wiper lever also twitches slightly with each sweep
  if (S.rain) { P.stalkR.rotation.z += Math.sin(S.t * 6.6) * 0.012; }

  // 7) hazard button: physical press + red blink synced to the relay
  var hpT = S.haz ? 1 : 0;
  St.hazPress += (hpT - St.hazPress) * lk;
  P.hazard.position.z = 0.018 - 0.007 * St.hazPress;
  M.hazard.emissiveIntensity = S.haz ? (S.blinkOn ? 2.8 : 0.45) : 0.06;

  // 8) horn pad press
  var hornOn = (typeof hornActive === 'function') ? hornActive() : !!S.horn;
  St.hornPad += ((hornOn ? 1 : 0) - St.hornPad) * lk;
  P.hornPad.position.z = 0.016 - 0.008 * St.hornPad;

  // 9) headlight rotary knob
  var hk = (S.headMode || 0);
  St.headKnob += (hk - St.headKnob) * lk;
  P.headKnobDial.rotation.y = St.headKnob * 0.9;
  // indicator lamp colours (green headlight / blue high beam / green side)
  var hlOn = (typeof headlightOn === 'function') ? headlightOn() : (ph >= 1);
  var hbOn = (typeof highBeamOn === 'function') ? highBeamOn() : false;
  M.lampHead.color.setRGB(hlOn ? 0.35 : 0.07, hlOn ? 1.0 : 0.14, hlOn ? 0.48 : 0.10);
  M.lampHigh.color.setRGB(hbOn ? 0.35 : 0.05, hbOn ? 0.68 : 0.10, hbOn ? 1.0 : 0.22);
  M.lampSide.color.setRGB(hlOn ? 0.32 : 0.06, hlOn ? 0.95 : 0.12, hlOn ? 0.42 : 0.09);

  // 10) 3D wipers: always mounted on the windshield — clear weather = parked at the bottom rest pose, rain = swept
  var wroot = P.wiperRoot;
  var wOn = !!S.rain;
  if (wroot.visible !== true) { wroot.visible = true; }
  if (!CP.rainGlassFreeze) {
  if (wOn) {
    var u = 0.5 - 0.5 * Math.cos((S.wiperPhase || 0) * Math.PI * 2);
    var u2 = 0.5 - 0.5 * Math.cos(((S.wiperPhase || 0) + 0.07) * Math.PI * 2);
    St.wiperU = u;
    P.wipL.rotation.z = 1.44 - 1.34 * Math.pow(u, 0.9);
    P.wipR.rotation.z = 1.40 - 1.28 * Math.pow(u2, 0.9);
  } else {
    St.wiperU = 0;
    // parked pose sits slightly above the cowl so both blades stay visible at the bottom of the clear windshield
    P.wipL.rotation.z = (St.parkL = 1.06);
    P.wipR.rotation.z = (St.parkR = 0.94);
    St._wipeC = undefined; St.lMin = 1.44; St.rMin = 1.40; St.wipeAge = 0;
  }
  // 11) round 15: rain glass droplets + wiper wipe fans (uniforms follow the real blade sweep)
  var rgU = CP.rainGlassUniforms, rgM = P.rainGlass;
  if (rgM && rgM.visible !== wOn) { rgM.visible = wOn; }
  if (rgU) {
    rgU.uTime.value = (St._rgT = (St._rgT || 0) + (dt > 0 ? dt : 0.016));
    rgU.uWet.value = wOn ? 1.0 : 0.0;
    if (wOn) {
      var wp2 = S.wiperPhase || 0;
      if (St._wipeC === undefined || wp2 < St._wipeC) { St._wipeC = wp2; St.lMin = 1.44; St.rMin = 1.40; St.wipeAge = 0; }
      St._wipeC = wp2;
      if (P.wipL.rotation.z < St.lMin) { St.lMin = P.wipL.rotation.z; }
      if (P.wipR.rotation.z < St.rMin) { St.rMin = P.wipR.rotation.z; }
      St.wipeAge += (dt > 0 ? dt : 0.016);
      var refill = clamp((wp2 - 0.45) / 0.55, 0, 1) * 0.55;
      rgU.uLMin.value = St.lMin; rgU.uRMin.value = St.rMin; rgU.uRefill.value = refill;
      St.rainRefill = refill;
    } else { rgU.uLMin.value = 1.44; rgU.uRMin.value = 1.40; rgU.uRefill.value = 0; St.rainRefill = 0; }
  }
  }
  if (P.sunTint && !P.sunTint.visible) { P.sunTint.visible = true; }
}

/* ---------- live mirrors: render the real rear world into the two render targets mapped on the 3D glass ---------- */
function renderCockpitMirrors(r) {
  if (!CP.built || !CP.rt || !RND.rearCam || !RND.sideCam) { return; }
  var scene = R3.scene;
  var prevAuto = r.shadowMap.autoUpdate;
  r.shadowMap.autoUpdate = false;
  RND.rearCam.aspect = 0.245 / 0.066; RND.rearCam.updateProjectionMatrix();
  RND.sideCam.aspect = 0.185 / 0.112; RND.sideCam.updateProjectionMatrix();
  r.setRenderTarget(CP.rt.rear);
  r.render(scene, RND.rearCam);
  r.setRenderTarget(CP.rt.side);
  r.render(scene, RND.sideCam);
  r.setRenderTarget(null);
  r.shadowMap.autoUpdate = prevAuto;
  CP.state.mirrorFrames++;
}

/* ---------- diagnostics for QA / tests ---------- */
function cpProjectPoint(v3) {
  var p = v3.clone().project(RND.cam);
  return [Math.round((p.x * 0.5 + 0.5) * RND.w * 10) / 10, Math.round((-p.y * 0.5 + 0.5) * RND.h * 10) / 10, Math.round(p.z * 1000) / 1000];
}
function cpWorldOf(obj, x, y, z) {
  obj.updateWorldMatrix(true, false);
  var v = new THREE.Vector3(x, y, z); obj.localToWorld(v); return v;
}
function cpInfo() {
  if (!CP.built) { return { built: false }; }
  var c = S.car, M = CP.mats, St = CP.state, P = CP.parts;
  var out = { built: true, visible: !!CP.g.visible, backlight: Math.round(St.backlight * 1000) / 1000, phase: S.night ? 2 : (S.dusk ? 1 : 0) };
  // wheel mesh angle vs physics steering wheel angle
  var meshDeg = -P.wheelSpin.rotation.z / DEG;
  out.wheel = { meshDeg: Math.round(meshDeg * 100) / 100, physicsDeg: c.steerWheelDeg || 0, diffDeg: Math.round(Math.abs(meshDeg - (c.steerWheelDeg || 0)) * 1000) / 1000, roadWheelDeg: c.wheelAngleDeg || 0 };
  out.needles = { rpmDeg: Math.round(St.rpmNeedleDeg * 10) / 10, speedDeg: Math.round(St.speedNeedleDeg * 10) / 10, rpmIntensity: Math.round(M.dialRpm.emissiveIntensity * 100) / 100, speedIntensity: Math.round(M.dialSpd.emissiveIntensity * 100) / 100, needleEmissive: Math.round(M.needle.emissiveIntensity * 100) / 100 };
  out.glow = { dialRpm: Math.round(M.dialRpm.emissiveIntensity * 100) / 100, dialSpd: Math.round(M.dialSpd.emissiveIntensity * 100) / 100, needle: Math.round(M.needle.emissiveIntensity * 100) / 100, led: Math.round(M.led.emissiveIntensity * 100) / 100, lcdScale: Math.round(M.lcd.color.r * 1000) / 1000, navScale: Math.round(M.nav.color.r * 1000) / 1000, fill: CP.fill ? Math.round(CP.fill.intensity * 100) / 100 : 0, hazard: Math.round(M.hazard.emissiveIntensity * 100) / 100 };
  out.lcd = St.lcdInfo || null;
  out.levers = { signalLeft: Math.round(St.leverL * 1000) / 1000, signalLeftDeg: Math.round(-St.leverL / DEG * 10) / 10, wiperRight: Math.round(St.leverR * 1000) / 1000, wiperRightDeg: Math.round(-St.leverR / DEG * 10) / 10, stalkLRotZ: Math.round(P.stalkL.rotation.z * 1000) / 1000, stalkRRotZ: Math.round(P.stalkR.rotation.z * 1000) / 1000 };
  out.hazard = { press: Math.round(St.hazPress * 1000) / 1000, posZ: Math.round(P.hazard.position.z * 10000) / 10000, emissive: Math.round(M.hazard.emissiveIntensity * 100) / 100, haz: !!S.haz, blinkOn: !!S.blinkOn };
  out.horn = { active: (typeof hornActive === 'function') ? hornActive() : !!S.horn, padPress: Math.round(St.hornPad * 1000) / 1000, padZ: Math.round(P.hornPad.position.z * 10000) / 10000, count: S.hornCount || 0, key: !!S.horn, hornT: Math.round((S.hornT || 0) * 1000) / 1000 };
  out.headlight = { mode: S.headMode || 0, modeName: headModeName(), on: (typeof headlightOn === 'function') ? headlightOn() : null, highBeam: (typeof highBeamOn === 'function') ? highBeamOn() : null, knobAngle: Math.round(St.headKnob * 1000) / 1000, spotIntensity: A3.headSpots && A3.headSpots.length ? Math.round(A3.headSpots[0].intensity * 10) / 10 : 0, spotAngle: A3.headSpots && A3.headSpots.length ? Math.round(A3.headSpots[0].angle * 1000) / 1000 : 0, spotColor: A3.headSpots && A3.headSpots.length ? A3.headSpots[0].color.getHex() : 0, glowVisible: !!(A3.headGlow && A3.headGlow[0] && A3.headGlow[0].visible), glowOpacity: A3.headGlow && A3.headGlow[0] && A3.headGlow[0].material ? Math.round(A3.headGlow[0].material.opacity * 100) / 100 : 0, coneVisible: !!(A3.cones && A3.cones[0] && A3.cones[0].visible), coneSoftShader: !!(A3.cones && A3.cones[0] && A3.cones[0].material && A3.cones[0].material.isShaderMaterial), coneOpacity: (A3.cones && A3.cones[0] && A3.cones[0].material && A3.cones[0].material.uniforms) ? A3.cones[0].material.uniforms.uOpacity.value : -1, lampHead: M.lampHead.color.getHex(), lampHigh: M.lampHigh.color.getHex() };
  out.wipers = { rootVisible: !!P.wiperRoot.visible, u: Math.round((St.wiperU || 0) * 1000) / 1000, leftRotZ: Math.round(P.wipL.rotation.z * 1000) / 1000, rightRotZ: Math.round(P.wipR.rotation.z * 1000) / 1000, rain: !!S.rain, phase: Math.round((S.wiperPhase || 0) * 1000) / 1000 };
  if (RND.cam) {
    function wipBBox(g, L, bl) {
      var xs = [], ys = [];
      for (var q = -1; q <= 1; q++) { var pp2 = cpProjectPoint(cpWorldOf(g, q * bl * 0.5, L, 0.012)); xs.push(pp2[0]); ys.push(pp2[1]); }
      return [Math.round(Math.min.apply(null, xs)), Math.round(Math.min.apply(null, ys)), Math.round(Math.max.apply(null, xs)), Math.round(Math.max.apply(null, ys))];
    }
    out.wipers.bladeBBoxL = wipBBox(P.wipL, 0.36, 0.50);
    out.wipers.bladeBBoxR = wipBBox(P.wipR, 0.38, 0.52);
  }
  // round 15: cockpit upgrades diagnostics (2x LCD/nav, rain glass wipe uniforms, parked wipers, gear lever, stitched wheel)
  out.r15 = {
    lcdRes: CP.tex.lcdCv ? [CP.tex.lcdCv.c.width, CP.tex.lcdCv.c.height] : null,
    navRes: CP.tex.navCv ? [CP.tex.navCv.c.width, CP.tex.navCv.c.height] : null,
    navMapRes: (typeof DOM3 !== 'undefined' && DOM3.nav) ? [DOM3.nav.width, DOM3.nav.height] : null,
    sunTint: !!(P.sunTint && P.sunTint.visible),
    rainGlass: P.rainGlass ? { visible: !!P.rainGlass.visible, wet: CP.rainGlassUniforms.uWet.value, lMin: Math.round(CP.rainGlassUniforms.uLMin.value * 1000) / 1000, rMin: Math.round(CP.rainGlassUniforms.uRMin.value * 1000) / 1000, refill: Math.round(CP.rainGlassUniforms.uRefill.value * 1000) / 1000 } : null,
    wipersParked: (!S.rain) && !!P.wiperRoot.visible && Math.abs(P.wipL.rotation.z - 1.06) < 0.03 && Math.abs(P.wipR.rotation.z - 0.94) < 0.03,
    gearLever: !!P.gearLever, stitchMat: !!CP.mats.stitch, spokeDepth: 0.017
  };
  out.mirrors = { frames: St.mirrorFrames, rearRT: CP.rt ? [CP.rt.rear.width, CP.rt.rear.height] : null, sideRT: CP.rt ? [CP.rt.side.width, CP.rt.side.height] : null, rearGlassBBox: [], sideGlassBBox: [] };
  if (RND.cam && P.mirrorRearGlass) {
    function quadBBox(mesh, w, h) {
      var xs = [], ys = [];
      var cs = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
      for (var i = 0; i < 4; i++) { var p = cpProjectPoint(cpWorldOf(mesh, cs[i][0], cs[i][1], 0)); xs.push(p[0]); ys.push(p[1]); }
      return [Math.round(Math.min.apply(null, xs)), Math.round(Math.min.apply(null, ys)), Math.round(Math.max.apply(null, xs)), Math.round(Math.max.apply(null, ys))];
    }
    out.mirrors.rearGlassBBox = quadBBox(P.mirrorRearGlass, 0.192, 0.052);
    out.mirrors.sideGlassBBox = quadBBox(P.mirrorSideGlass, 0.185, 0.112);
  }
  // cluster visibility: project the cluster panel corners + test wheel occlusion by raycasting from the camera
  if (RND.cam && P.cluster) {
    var cl = P.cluster;
    var corners = [[-0.26, -0.099], [0.26, -0.099], [0.26, 0.099], [-0.26, 0.099]];
    var xs2 = [], ys2 = [];
    for (var ci = 0; ci < 4; ci++) { var pp = cpProjectPoint(cpWorldOf(cl, corners[ci][0], corners[ci][1], 0)); xs2.push(pp[0]); ys2.push(pp[1]); }
    out.cluster = { bbox: [Math.round(Math.min.apply(null, xs2)), Math.round(Math.min.apply(null, ys2)), Math.round(Math.max.apply(null, xs2)), Math.round(Math.max.apply(null, ys2))], samples: [] };
    var wheelParts = [P.wheelSpin];
    var rc = new THREE.Raycaster(); rc.layers.enableAll();
    var samples = [[0, 0.016], [-0.165, 0.012], [0.165, 0.012], [0, 0.082], [-0.082, 0.062], [0.082, 0.062], [-0.082, -0.030], [0.082, -0.030], [0.0, 0.064], [0.0, -0.032], [-0.165, 0.080], [0.165, 0.080], [0, -0.038]];
    var occluded = 0;
    for (var si = 0; si < samples.length; si++) {
      var wp = cpWorldOf(cl, samples[si][0], samples[si][1], 0.004);
      var sp = cpProjectPoint(wp);
      var dir = wp.clone().sub(RND.cam.position); var dist = dir.length(); dir.normalize();
      rc.set(RND.cam.position, dir); rc.far = dist - 0.01;
      var hits = rc.intersectObjects(wheelParts, true);
      var blocked = false;
      for (var hi = 0; hi < hits.length; hi++) { if (hits[hi].distance > 0.05) { blocked = true; break; } }
      if (blocked) { occluded++; }
      out.cluster.samples.push({ x: sp[0], y: sp[1], occluded: blocked });
    }
    out.cluster.occluded = occluded; out.cluster.sampleCount = samples.length;
    out.cluster.inFrame = (out.cluster.bbox[0] >= -2 && out.cluster.bbox[1] >= -2 && out.cluster.bbox[2] <= RND.w + 2 && out.cluster.bbox[3] <= RND.h + 2);
  }
  // nav screen bbox
  if (RND.cam && P.navScreen) {
    var ns = P.navScreen, cs2 = [[-0.151, -0.085], [0.151, -0.085], [0.151, 0.085], [-0.151, 0.085]], xs3 = [], ys3 = [];
    for (var ni = 0; ni < 4; ni++) { var pn = cpProjectPoint(cpWorldOf(ns, cs2[ni][0], cs2[ni][1], 0)); xs3.push(pn[0]); ys3.push(pn[1]); }
    out.nav = { bbox: [Math.round(Math.min.apply(null, xs3)), Math.round(Math.min.apply(null, ys3)), Math.round(Math.max.apply(null, xs3)), Math.round(Math.max.apply(null, ys3))], hasMap: !!DOM3.nav, draws: DOM3.statsNavDraws || 0 };
  }
  out.clicks = { targets: CP.clicks.length, count: St.clickCount, last: St.lastClick };
  // cockpit mesh / triangle accounting
  var meshN = 0, triN = 0;
  CP.g.traverse(function (o) { if (o.isMesh && o.geometry && o.geometry.attributes && o.geometry.attributes.position) { meshN++; var pos = o.geometry.attributes.position; triN += (o.geometry.index ? o.geometry.index.count : pos.count) / 3; } });
  out.meshes = meshN; out.tris = Math.round(triN);
  out.mats = { count: 0 }; for (var mk in M) { out.mats.count++; }
  out.hasLegacyCockpitSvg = false;
  out.audio = { ready: !!(typeof AC !== 'undefined' && AC), horn: !!(typeof audio !== 'undefined' && audio && audio.horn), hornGain: (typeof audio !== 'undefined' && audio && audio.horn) ? Math.round(audio.horn.g.gain.value * 10000) / 10000 : null, o1: (typeof audio !== 'undefined' && audio && audio.horn) ? Math.round(audio.horn.o1.frequency.value) : null, o2: (typeof audio !== 'undefined' && audio && audio.horn) ? Math.round(audio.horn.o2.frequency.value) : null };
  return out;
}

/* [07_boot] init, preferences, keyboard / pointer input, resize, frame loop, OD API */

var G = { W: 960, H: 540, dpr: 1, ops: [], record: false };   // kept for the inherited init() signature (no 2D draw-op layer in the 3D build)
var W_ = 960, H_ = 540;

function init(opts) {
  opts = opts || {};
  W_ = opts.W || 960; H_ = opts.H || 540;
  if (!initialized) {
    initWorld();
    initialized = true;
  }
  var vw = lsGet('onyang_view'); S.view = vw === '1' ? 1 : (vw === '2' ? 2 : 0);   // '0' hood, '1' chase, '2' cockpit
  S.night = lsGet('onyang_night') === '1';
  S.dusk = !S.night && lsGet('onyang3d_dusk') === '1';
  S.sound = lsGet('onyang3d_sound') !== '0';
  S.carType = lsGet('onyang3d_car') === 'sedan' ? 'sedan' : 'suv';   // round 10: SUV (default) / sedan
  // round 11: weather, radio, odometer / trip / fuel prefs
  S.rain = lsGet('onyang3d_rain') === '1';
  S.radio = lsGet('onyang3d_radio') === '1';
  var so = parseFloat(lsGet('onyang3d_odo')); S.odo = isNaN(so) ? 12458.0 : Math.max(0, so);
  var stp = parseFloat(lsGet('onyang3d_trip')); S.trip = isNaN(stp) ? 0 : Math.max(0, stp);
  var sfl = parseFloat(lsGet('onyang3d_fuel')); S.fuel = isNaN(sfl) ? FUEL_TANK : clamp(sfl, 0, FUEL_TANK);
  S.fillOn = lsGet('onyang_fill') !== '0';
  RND.shadowOn = lsGet('onyang3d_shadow') !== '0';
  RND.volOn = lsGet('onyang3d_vol') !== '0';
  var b = parseInt(lsGet('onyang_best'), 10); S.best = isNaN(b) ? 0 : b;
  placeCarAtStart();
  S.car.onRoad = true; S.car.road = M.start.road || '';
  S.state = 'start'; S.t = 0;
  syncUI();
}

function toggleShadow() { RND.shadowOn = !RND.shadowOn; lsSet('onyang3d_shadow', RND.shadowOn ? '1' : '0'); applySky(); syncUI(); }
function toggleVol() { RND.volOn = !RND.volOn; lsSet('onyang3d_vol', RND.volOn ? '1' : '0'); applySky(); syncUI(); }

var LM_SPOTS = [['station', '온양온천역'], ['cgv', 'CGV'], ['chungmu', '아산충무병원'], ['gokgyo', '곡교천·은행나무길'], ['geumgok', '금곡초등학교']];
/* round 9: quick jump — start free driving at the road-side reach point of a real landmark, facing it */
function OD_teleport(key) {
  var L = M.landmarks[key];
  if (!L) { return false; }
  if (S.state !== 'start') { OD_startGame('free'); }
  var rx = L.length > 3 ? L[3] : L[0], ry = L.length > 4 ? L[4] : L[1];
  var ang = Math.atan2(L[0] - rx, L[1] - ry);
  S.car.x = rx; S.car.y = ry; S.car.a = ang; S.camYaw = ang;
  S.car.v = 0; S.car.steer = 0; S.car.slip = 0; S.car.prevYaw = 0; S.car.accel = 0; S.car.yawRate = 0;
  S.car.vl = 0; S.car.gear = 1; S.car.shiftT = 0; S.car.rpmN = 0.22; S.car.latAcc = 0;
  cancelSignals(); if (S.cruise) { S.cruise.on = false; }
  S.car.carY = TER(rx, ry); S.car.onBridge = false; S.car.slopePitch = Math.atan(TER_slope(rx, ry, ang, 2.4)); S.car.slopeSin = Math.sin(S.car.slopePitch);
  S.lastRoad = { x: rx, y: ry, a: ang };
  var nb = nearestSeg(rx, ry, 1);
  S.car.onRoad = true; S.car.road = (nb && nb.s.n) ? nb.s.n : '';
  S.notice = L[2] + ' 앞 · 자유 주행'; S.noticeT = 2.2;
  syncUI();
  if (RND.ready) { forceMapRedraw(); }
  return true;
}

var OD = window.OD = {
  S: S, M: M, init: init,
  teleport: OD_teleport, lmSpots: LM_SPOTS,
  startGame: function (mode) { OD_startGame(mode); },
  step: OD_step,
  setKey: OD_setKey,
  toggleNight: toggleNight, togglePause: togglePause, blur: OD_blur,
  cycleView: cycleView, setView: setView, resetCar: resetCar, toggleFill: toggleFill,
  toggleShadow: toggleShadow, toggleVol: toggleVol, setTimePhase: setTimePhase, toggleSound: toggleSound,
  toggleCar: toggleCarType, setCar: applyCarType,
  // round 11 API (cabin systems)
  setRain: setRain, toggleRain: toggleRain, toggleRadio: toggleRadio,
  setSignal: setSignal, toggleHazard: toggleHazard, cancelSignals: cancelSignals,
  toggleCruise: toggleCruise, cruiseAdjust: cruiseAdjust, cancelCruise: cancelCruise,
  refuel: refuelFuel, fuelStationNear: fuelStationNear, fuelPct: fuelPct, fuelTank: FUEL_TANK,
  r11Info: function () {
    var c = S.car;
    return {
      gear: c.gear, gearLabel: (typeof gearLabel === 'function' && DOM3.built) ? gearLabel(c) : null, shiftT: Math.round((c.shiftT || 0) * 100) / 100,
      rpmN: Math.round((c.rpmN || 0) * 1000) / 1000, vl: Math.round((c.vl || 0) * 1000) / 1000, slip: Math.round((c.slip || 0) * 10000) / 10000,
      gripUse: Math.round((c.gripUse || 0) * 100) / 100, latAcc: Math.round((c.latAcc || 0) * 100) / 100,
      shifts: S.shiftCount || 0, shiftDowns: S.shiftDownCount || 0, lastShift: S.lastShift || 0,
      sigL: !!S.sigL, sigR: !!S.sigR, haz: !!S.haz, blinkOn: !!S.blinkOn, blinkT: Math.round((S.blinkT || 0) * 100) / 100,
      cruise: { on: !!(S.cruise && S.cruise.on), target: S.cruise ? S.cruise.target : 0 },
      rain: !!S.rain, radio: !!S.radio, wiperPhase: S.wiperPhase || 0, wiperU: (typeof DOM3 !== 'undefined' ? DOM3.wiperU : undefined), wiperAngL: (typeof DOM3 !== 'undefined' ? DOM3.wiperAngL : undefined),
      odo: Math.round(S.odo * 1000) / 1000, trip: Math.round(S.trip * 1000) / 1000, fuel: Math.round(S.fuel * 100) / 100, fuelPct: Math.round(fuelPct() * 1000) / 10,
      wetMat: !!(W3.roadMesh && W3.mats.roadWet && W3.roadMesh.material === W3.mats.roadWet), rainMesh: !!(A3.rainMesh && A3.rainMesh.visible),
      amberL: (A3.carMats && A3.carMats.amberL) ? Math.round(A3.carMats.amberL.emissiveIntensity * 100) / 100 : null,
      amberR: (A3.carMats && A3.carMats.amberR) ? Math.round(A3.carMats.amberR.emissiveIntensity * 100) / 100 : null,
      audio: { rain: !!(audio && audio.rain), radio: !!(audio && audio.radio), click: !!(audio && audio.clickBuf) },
      cabin: A3.cabinDyn ? { p: Math.round(A3.cabinDyn.p * 1000) / 1000, r: Math.round(A3.cabinDyn.r * 1000) / 1000, y: Math.round(A3.cabinDyn.y * 1000) / 1000 } : null
    };
  },
  ter: TER,
  syncCarVisual: function () { if (typeof updatePlayerCarVisual === 'function') { updatePlayerCarVisual(0); } },
  signIndex: function () { return W3.signIndex || []; },
  placeCar: function (x, y, a) { S.car.x = x; S.car.y = y; S.car.a = a; S.car.v = 0; S.car.steer = 0; S.car.slip = 0; S.car.prevYaw = 0; S.car.accel = 0; S.car.yawRate = 0; S.car.vl = 0; S.car.gear = 1; S.car.shiftT = 0; S.car.rpmN = 0.22; S.car.latAcc = 0; S.car.gripUse = 0; S.car.carY = TER(x, y); S.car.onBridge = false; S.car.slopePitch = Math.atan(TER_slope(x, y, a, 2.4)); S.car.slopeSin = Math.sin(S.car.slopePitch); S.camYaw = a; S.lastRoad = { x: x, y: y, a: a }; },
  moveCar: function (x, y, a) { S.car.x = x; S.car.y = y; if (a !== undefined) { S.car.a = a; S.camYaw = a; } S.car.carY = TER(x, y); },
  specs: function () { return { carLen: CAR_HL * 2, carWid: CAR_HW * 2, carH: CAR_H, floorH: FLOOR_H, winW: WIN_W, winH: WIN_H, winSill: WIN_SILL, eyeHood: 1.44, eyeCockpit: 1.235, pedHMin: 1.60, pedHMax: 1.75, laneW: 3.2 }; },
  onRoad: function (x, y) { return !!roadAt(x, y); },
  insideBuilding: inBuilding, inWaterAt: inWater,
  nearestRoadName: function (x, y) { var nb = nearestSeg(x, y, 1); return nb && nb.road ? nb.road.n : ''; },
  groundAt: function (x, y) { var nb = nearestSeg(x, y, 1); if (nb && nb.onRoad) { return 'road'; } var at = inDrivableArea(x, y); return at || 'ground'; },
  trafficList: function () { return traffic; },
  shoveTraffic: function (x, y, r) { for (var i = 0; i < traffic.length; i++) { var tc = traffic[i]; if (Math.hypot(tc.x - x, tc.y - y) < r) { tc.s = (tc.s + 70) % (tc.r.trLen || 100); } } },
  wallsList: function () { return walls; },
  pedestrians: function () {
    return pedestrians.map(function (p) {
      return { i: p.i, x: p.x, y: p.y, zone: p.zone, path: p.path, s: p.s, dir: p.dir, v: p.v, h: p.h, night: p.night, tr: !!p.tr };
    });
  },
  pedPathsInfo: function () { return pedPaths.map(function (p) { return { zone: p.zone, len: p.len, closed: p.closed, w: p.w, name: p.name }; }); },
  pedStats: function () { var o = {}; for (var k in pedStats) { o[k] = pedStats[k]; } return o; },
  resetPedestrians: resetPedestrians,
  landmarkInfo: function () {
    return { pads: landmarkPads.map(function (p) { return { x: p.x, y: p.y, hw: p.hw, hd: p.hd }; }), structs: landmarkStructs.map(function (s) { return { type: s.type, x: s.x, y: s.y, z0: s.z0 || 0, z1: s.z1 || s.h || 0, hl: s.hl || s.r || 0 }; }) };
  },
  signsInfo: function () { return { road: roadSigns.length, speed: speedSigns.length, landmark: landmarkSigns.length, drains: drains.length, tour: roadSigns.filter(function (s) { return !!s.tour; }).length, guide: roadSigns.filter(function (s) { return !!s.guide; }).length, arches: arches.length, stoneWalls: walls.filter(function (w) { return !!w.stone; }).length, oneway: onewaySigns.length, noEntry: noEntrySigns.length, yield: yieldSigns.length, roundabout: rbSigns.length }; },
  signList: function () { return { road: roadSigns, speed: speedSigns, landmark: landmarkSigns, oneway: onewaySigns, noEntry: noEntrySigns, yield: yieldSigns, roundabout: rbSigns }; },
  r6Info: function () {
    return {
      roundabouts: W3.stats.roundabouts || [], tunnels: W3.stats.tunnels || 0, tunnelCeilY: W3.stats.tunnelCeilY || null, tunnelLights: W3.stats.tunnelLightCount || 0,
      laneArrows: W3.stats.laneArrows || 0, crossingBars: W3.stats.crossingBars || 0, crossingLines: W3.stats.crossingLines || 0, parkingStalls: W3.stats.parkingStalls || 0,
      signOneWay: W3.stats.signOneWay || 0, signNoEntry: W3.stats.signNoEntry || 0, signYield: W3.stats.signYield || 0, signRoundabout: W3.stats.signRoundabout || 0,
      signalLamps: (W3.signalLamps || []).length, signalDynUpdates: W3.stats.signalDynUpdates || 0, signalHead: !!W3.signalHead,
      mapInfo: DOM3.mapInfo || null, miniDraws: DOM3.statsMiniDraws || 0, navDraws: DOM3.statsNavDraws || 0,
      yieldLocs: yieldLocs.length, crossingLinesData: (M.crossingLines || []).length
    };
  },
  sigState: sigState, roadLimit: roadLimit, forceMapRedraw: forceMapRedraw,
  mapDataInfo: function () { return { blds: miniBlds.length, areas: miniAreas.length, segs: miniSegs.length, named: miniSegs.filter(function (s) { return !!s.n; }).length, rk: miniSegs.filter(function (s) { return !!s.rk; }).length, hwRoads: miniSegs.filter(function (s) { return s.c === 'primary' || s.c === 'secondary'; }).length }; },
  yieldLocs: function () { return yieldLocs; },
  counts: function () { return { roads: roads.length, buildings: buildings.length, realBuildings: buildings.filter(function (b) { return !b.f; }).length, fillBuildings: buildings.filter(function (b) { return b.f; }).length, areas: areas.length, streams: streams.length, pois: pois.length, trees: trees.length, poles: poles.length, wires: wires.length, signals: sigF.length, bus: busF.length, parked: parked.length, lamps: lampsF.length, pedestrians: pedestrians.length, traffic: traffic.length, arches: arches.length, roadSigns: roadSigns.length, speedSigns: speedSigns.length, landmarkSigns: landmarkSigns.length, walls: walls.length, onewaySigns: onewaySigns.length, noEntrySigns: noEntrySigns.length, yieldSigns: yieldSigns.length, rbSigns: rbSigns.length, roundabouts: (M.roundabouts || []).length, tunnels: roads.filter(function (r) { return r.tn; }).length, parkingAisles: roads.filter(function (r) { return r.pk; }).length, alleys: roads.filter(function (r) { return r.al; }).length }; },
  trainInfo: function () { return { active: train.active, s: train.s, total: train.total, timer: train.timer, hasPath: !!train.run, stationS: train.stationS || 0, dir: train.dir }; },
  roadGaps: function (ri) { return roadGaps(roads[ri]); },
  plazaInfo: function () {
    var out = [];
    for (var i = 0; i < areas.length; i++) { var a = areas[i]; if (a.t !== 'ped') { continue; } out.push({ n: a.n, x: a.x, y: a.y, marks: (a.marks || []).map(function (m) { return { label: m.label, cx: m.cx, cy: m.cy, L: m.L, W: m.W }; }) }); }
    return out;
  },
  destInfo: destInfo,
  lighting: function () { return { shadow: RND.shadowOn, volumetric: RND.volOn, night: S.night, dusk: !!S.dusk, phase: S.night ? 2 : (S.dusk ? 1 : 0), shadowType: 'PCFSoftShadowMap', envMap: !!(R3.scene && R3.scene.environment), background: !!(R3.scene && R3.scene.background), fog: !!(R3.scene && R3.scene.fog), shadowMapSize: A3.sun ? A3.sun.shadow.mapSize.x : 0 }; },
  r2Info: function () {
    var wallMats = 0;
    for (var k in W3.mats) { if (k.indexOf('wall_') === 0) { wallMats++; } }
    return {
      signFrontSide: !!(W3.mats.signs && W3.mats.signs.side === THREE.FrontSide && W3.mats.signs2 && W3.mats.signs2.side === THREE.FrontSide),
      shopSignFrontSide: !!(W3.mats.signShop && W3.mats.signShop.side === THREE.FrontSide),
      signFrontQuads: W3.stats.signFrontQuads || 0, signBackQuads: W3.stats.signBackQuads || 0,
      stationSign: W3.stats.stationSign || null,
      wallMats: wallMats,
      treeSmooth: !!W3.stats.treeSmooth,
      sunRays: !!(A3.sunRays && A3.sunRays.isSprite), sunRaysVisible: !!(A3.sunRays && A3.sunRays.visible), beamG: !!A3.beamG,
      pedVariants: A3.pedMats ? A3.pedMats.length : 0, pedPoses: (A3.pedMats && A3.pedMats[0]) ? A3.pedMats[0].length : 0,
      pedShadows: A3.pedShadow ? A3.pedShadow.count : 0,
      trafficWheels: (A3.traf && A3.traf.wheels) ? A3.traf.wheels.count : 0,
      trafficHeads: (A3.traf && A3.traf.heads) ? A3.traf.heads.count : 0
    };
  },
  r3Info: function () {
    return {
      detail: W3.stats.detail || null,
      trees: W3.stats.trees || null,
      manholes: W3.stats.manholes || 0,
      roadWearVerts: W3.stats.roadWearVerts || 0,
      hillLayers: W3.hillLayers ? W3.hillLayers.length : 0,
      signalHeadY: W3.stats.signalHeadY || null,
      archBeamY: W3.stats.archBeamY || null,
      parkedInstanced: !!(A3.parked && A3.parked.count && A3.parked.mesh && A3.parked.mesh.isInstancedMesh),
      parkedCount: A3.parked ? A3.parked.count : 0,
      parkedTrisPerCar: A3.parked ? A3.parked.trisPerCar : 0,
      signGlow: !!(A3.signGlow && A3.signGlow.isPoints),
      signGlowVisible: !!(A3.signGlow && A3.signGlow.visible),
      skyDusk: !!(R3.skyDusk && R3.skyDusk.bg), skyNight: !!(R3.skyNight && R3.skyNight.bg),
      phase: RND.phase === undefined ? null : RND.phase,
      sound: S.sound, audioReady: !!audio,
      obbBase: 'z0+local',
      shopStandard: !!(W3.mats.wall_shop && W3.mats.wall_shop.isMeshStandardMaterial),
      headSpots: A3.headSpots ? A3.headSpots[0].intensity : 0,
      conesVisible: !!(A3.cones && A3.cones[0] && A3.cones[0].visible)
    };
  },
  r4Info: function () {
    var filt = (RND.canvas && RND.canvas.style) ? (RND.canvas.style.filter || '') : '';
    var aptMats = 0;
    for (var k in W3.mats) { if (k.indexOf('wall_aptT') === 0) { aptMats++; } }
    return {
      entrances: W3.stats.entrances || 0,
      entranceVerts: (W3.stats.detail && W3.stats.detail.entranceVerts) || 0,
      leafCards: W3.stats.leafCards || 0,
      leafUnlit: !!(W3.mats.leaf && W3.mats.leaf.isMeshBasicMaterial && W3.mats.leaf.map && W3.mats.leaf.alphaTest > 0),
      leafColor: W3.mats.leaf ? W3.mats.leaf.color.toArray() : null,
      tallAptMeshes: W3.stats.tallAptMeshes || 0, tallAptVerts: W3.stats.tallAptVerts || 0, tallAptMats: aptMats,
      drains: W3.stats.drainsPlaced || 0,
      hills: W3.hillLayers ? W3.hillLayers.length : 0,
      hillFollow: !!(W3.hillGroup && RND.cam && Math.abs(W3.hillGroup.position.x - RND.cam.position.x) < 0.05 && Math.abs(W3.hillGroup.position.z - RND.cam.position.z) < 0.05),
      skyW: (R3.skyDay && R3.skyDay.bg && R3.skyDay.bg.image) ? R3.skyDay.bg.image.width : 0,
      bloomSupported: RND.bloomSupported !== false, bloomBuilt: !!R3.bloom,
      bloomOn: !!(R3.bloom && RND.bloomOn && RND.volOn), bloomStrength: RND.bloomStrength || 0, bloomThreshold: RND.bloomThreshold || 0,
      grade: filt, halo: !!(A3.sunHalo && A3.sunHalo.isSprite),
      carParts: A3.carG ? A3.carG.children.length : 0,
      trafficHandles: (A3.traf && A3.traf.handles) ? A3.traf.handles.count : 0,
      roadFogFar: (R3.scene && R3.scene.fog) ? R3.scene.fog.far : 0
    };
  },
  clockInfo: function () { return { day: clockText(0, 0), dusk: clockText(1, 0), night: clockText(2, 0), plus10m: clockText(0, 600), now: clockText(S.night ? 2 : (S.dusk ? 1 : 0), S.t) }; },
  r7Info: function () {
    var sc = R3.scene;
    return {
      cloudDrift: RND.skyDrift || 0, bgRot: !!(sc && sc.backgroundRotation), cloudSpriteW: W3.stats.cloudSpriteW || 0,
      wireSubSegs: W3.stats.wireSubSegs || 0, wireOpacity: (W3.meshes.wires && W3.meshes.wires.material) ? W3.meshes.wires.material.opacity : 0,
      poleTransformers: W3.stats.poleTransformers || 0, poleInsulators: W3.stats.poleInsulators || 0, poleMain: W3.stats.poleMain || 0,
      wallConcWalls: W3.stats.wallConcWalls || 0, wallBrickWalls: W3.stats.wallBrickWalls || 0,
      aoWallVerts: W3.stats.aoWallVerts || 0, aoBldVerts: W3.stats.aoBldVerts || 0, aoPropVerts: W3.stats.aoPropVerts || 0,
      shelters: W3.stats.shelters || 0, plazaBollards: W3.stats.plazaBollards || 0, plazaBikes: W3.stats.plazaBikes || 0,
      plazaTactile: W3.stats.plazaTactile || 0, plazaBorder: W3.stats.plazaBorder || 0, bayMarks: W3.stats.bayMarks || 0,
      pedLamps: W3.stats.pedLamps || 0, pedSignalPoles: W3.stats.pedSignalPoles || 0, pedHeadMesh: !!W3.pedHead,
      tunnelCeilEmissive: W3.mats.tunnelCeil ? W3.mats.tunnelCeil.emissive.getHex() : 0, tunnelCeilIntensity: W3.mats.tunnelCeil ? W3.mats.tunnelCeil.emissiveIntensity : 0,
      shopEmissive: W3.mats.wall_shop ? W3.mats.wall_shop.emissive.getHex() : 0, shopIntensity: W3.mats.wall_shop ? W3.mats.wall_shop.emissiveIntensity : 0,
      clock: clockText(S.night ? 2 : (S.dusk ? 1 : 0), S.t), clockDom: (CP && CP.built && CP.state.lcdInfo) ? CP.state.lcdInfo.clock : '',
      shelterGlass: !!W3.mats.shelterGlass, routeBoard: !!W3.mats.routeBoard, laneArrows: W3.stats.laneArrows || 0,
      signalHeadY: W3.stats.signalHeadY || null
    };
  },
  stats: function () { return { calls: RND.stats.calls, tris: RND.stats.tris, frame: RND.frameNo, cameraPos: RND.cam ? [RND.cam.position.x, RND.cam.position.y, RND.cam.position.z] : null, camFov: RND.cam ? RND.cam.fov : 0 }; },
  r9Info: function () {
    return {
      bbox: M.bbox,
      overpassRoads: ovRoads.length,
      overpassList: ovRoads.map(function (r) { return { n: r.n, c: r.c, ly: r.ly, bh: r.ov.bh, heff: Math.round(r.ov.heff * 10) / 10, L: Math.round(r.ov.L) }; }),
      carY: S.car.carY || 0, onBridge: !!S.car.onBridge,
      landmarks: { station: M.landmarks.station, cgv: M.landmarks.cgv, chungmu: M.landmarks.chungmu, gokgyo: M.landmarks.gokgyo, geumgok: M.landmarks.geumgok },
      stationSign: W3.stats.stationSign || null, stationElevY: W3.stats.stationElevY || null,
      viaduct: W3.stats.viaduct || null, overpassStats: W3.stats.overpasses || null,
      r9Landmarks: W3.stats.r9Landmarks || null, schoolZoneDecals: W3.stats.schoolZoneDecals || 0,
      trainCars: A3.trainG ? A3.trainG.children.length : 0, trainY: (typeof TRAIN_Y !== 'undefined') ? TRAIN_Y : null,
      traffic: traffic.length, parked: parked.length, steerMaxLow: 0.56
    };
  },
  r10Info: function () {
    var L = getSignPlan().stats;
    var ns = W3.nameSignStats || {};
    var tr = TERR ? { w: TERR.w, h: TERR.hn, baseM: TERR.base, minM: TERR.min, maxM: TERR.max, rangeM: Math.round((TERR.max - TERR.min) * 10) / 10, carY: Math.round((S.car.carY || 0) * 100) / 100, terrainY: Math.round((S.car.terrainY !== undefined ? S.car.terrainY : TER(S.car.x, S.car.y)) * 100) / 100, slopePitchDeg: Math.round((S.car.slopePitch || 0) * 18000 / Math.PI) / 100, slopeSin: Math.round((S.car.slopeSin || 0) * 1000) / 1000 } : null;
    return {
      terrain: tr,
      signs: (function () {
        var sp = getSignPlan(), pl = { bld: 0, poi: 0, place: 0, gen: 0, unplaced: 0 }, sR = [], sS = [], un = [];
        for (var si = 0; si < sp.items.length; si++) {
          var it = sp.items[si];
          if (!it.placed) { pl.unplaced++; if (un.length < 8) { un.push(it.t + '/' + it.kind + '/' + it.bi); } continue; }
          pl[it.kind] = (pl[it.kind] || 0) + 1;
          if (it.kind === 'poi' && sR.length < 12 && (it.cls === 'rest' || it.cls === 'fast' || it.cls === 'cafe' || it.cls === 'bake')) { sR.push(it.t); }
          if (it.kind === 'poi' && sS.length < 12 && (it.cls === 'conv' || it.cls === 'mart' || it.cls === 'bank' || it.cls === 'pharm' || it.cls === 'med' || it.cls === 'shop' || it.cls === 'pub' || it.cls === 'public')) { sS.push(it.t); }
        }
        for (var kbi in sp.bldItems) { var arr = sp.bldItems[kbi]; for (var ai = 0; ai < arr.length; ai++) { if (arr[ai].generic && arr[ai].placed) { pl.gen++; } } }
        return { namedBuildings: L.osmNamedBuildings, namedPois: L.osmNamedPois, namedPlaces: L.osmNamedPlaces, planned: L.planned, placedWall: ns.placedWall || 0, placedPost: ns.placedPost || 0, placedTotal: (ns.placedWall || 0) + (ns.placedPost || 0), placedByKind: pl, dupSameName: L.dupSameName, attachedToBuilding: L.attachedToBuilding, generic: L.generic, uniqueTiles: L.uniqueTiles, pages: ns.atlasPages || SHOP_ATLASES.length, sampleRestaurants: sR, sampleShops: sS, unplacedNames: un };
      })(),
      car: { type: S.carType || 'suv', cars: A3.cars ? Object.keys(A3.cars) : [] },
      dpr: { base: RND.dprBase, scale: RND.qualityScale, applied: RND.dpr, adaptiveOn: RND.adaptiveOn !== false },
      audio: { dualOsc: !!(audio && audio.o2), am: !!(audio && audio.lfo), noise: !!(audio && audio.noise) }
    };
  },
  // round 13 API: steering/wheel gear-ratio state + cinematic look diagnostics
  state: function () {
    var c = S.car;
    return {
      st: S.state, mode: S.mode, view: S.view, phase: S.night ? 2 : (S.dusk ? 1 : 0), rain: !!S.rain,
      kmh: Math.round(Math.abs(c.v) * 36) / 10, v: Math.round(c.v * 1000) / 1000,
      x: Math.round(c.x * 100) / 100, y: Math.round(c.y * 100) / 100, a: Math.round(c.a * 10000) / 10000, camYaw: S.camYaw,
      wheelAngle: c.steer, wheelAngleDeg: c.wheelAngleDeg || 0, steeringWheelDeg: c.steerWheelDeg || 0, steerRatio: c.steerRatio || STEER_RATIO,
      steerMaxDeg: (c.steerMax || 0) * RAD2DEG, steeringWheelMaxDeg: c.steerWheelMaxDeg || 0, steeringWheelVel: c.steerWheelVel || 0,
      yawRateDeg: Math.round((c.yawRate || 0) * 1800 / Math.PI) / 10, latAcc: Math.round((c.latAcc || 0) * 100) / 100,
      onRoad: !!c.onRoad, carY: Math.round((c.carY || 0) * 1000) / 1000,
      shake: Math.round((S.shake || 0) * 1000) / 1000, shakeDrive: Math.round((S.shakeDrive || 0) * 1000) / 1000, shakeLevel: Math.round((S.shakeLevel || 0) * 1000) / 1000,
      camShake: S._camShake || 0, motionBlur: Math.round((RND.motionBlur || 0) * 10000) / 10000,
      fps: RND.fps || 0, frameNo: RND.frameNo || 0
    };
  },
  r13Info: function () {
    var c = S.car, P = A3.spray;
    var sp = null;
    if (P) { sp = { alive: P.alive, maxAlive: P.maxAlive, spawnedWater: P.spawnedWater, spawnedDust: P.spawnedDust, n: P.n }; }
    var frontPivot = null;
    if (A3.wheels) { for (var i = 0; i < A3.wheels.length; i++) { if (A3.wheels[i].steer) { frontPivot = A3.wheels[i].pivot.rotation.y; break; } } }
    return {
      steering: { wheelAngleDeg: c.wheelAngleDeg || 0, steeringWheelDeg: c.steerWheelDeg || 0, steerRatio: c.steerRatio || STEER_RATIO, steerMaxDeg: (c.steerMax || 0) * RAD2DEG, steeringWheelVel: c.steerWheelVel || 0,
        frontWheelPivotRotY: frontPivot, wheelMeshMatchesPhysics: frontPivot !== null ? Math.abs(frontPivot + c.steer) < 1e-6 : null },
      domWheelTransform: (DOM3.el && DOM3.el.wheelSvg) ? DOM3.el.wheelSvg.style.transform : (CP && CP.built ? ('rotate(' + Math.round((-CP.parts.wheelSpin.rotation.z / DEG) * 10) / 10 + 'deg)') : null),
      motionBlur: RND.motionBlur || 0, motionBlurTarget: RND.motionBlurTarget || 0,
      cameraShake: { drive: S.shakeDrive || 0, impulse: S.shake || 0, level: S.shakeLevel || 0, camShake: S._camShake || 0 },
      grade: RND.gradeP ? { bright: RND.gradeP.bright, contrast: RND.gradeP.contrast, sat: RND.gradeP.sat, gain: RND.gradeP.gain.slice(), shadow: RND.gradeP.shadow.slice(), halo: RND.gradeP.halo } : null,
      bloom: R3.bloom ? { built: true, halo: RND.haloStrength, strength: RND.bloomStrength, threshold: RND.bloomThreshold, hasHaloRT: !!R3.bloom.rtHaloA, compositeBlur: R3.bloom.matComp.uniforms.blur.value, compositeHalo: R3.bloom.matComp.uniforms.halo.value } : { built: false },
      fogSun: RND.fogSun ? { mix: RND.fogSun.mix.value, dir: [RND.fogSun.dir.value.x, RND.fogSun.dir.value.y, RND.fogSun.dir.value.z], color: RND.fogSun.color.value.getHex() } : null,
      fogScatterMats: RND.fogScatterMats || 0, procNoiseMats: RND.procNoiseMats || 0,
      spray: sp, canvasFilter: (RND.canvas && RND.canvas.style) ? RND.canvas.style.filter : null,
      sun: { elDeg: (S.night ? 38 : (S.dusk ? (typeof DUSK_EL !== 'undefined' ? DUSK_EL : 0) : SUN_EL)) * RAD2DEG, intensity: A3.sun ? A3.sun.intensity : 0 },
      toneMapping: RND.renderer ? RND.renderer.toneMapping : null, toneMappingExposure: RND.renderer ? RND.renderer.toneMappingExposure : 0,
      renderer: { calls: RND.stats.calls, tris: RND.stats.tris }
    };
  },
  // round 14 API: 3D cockpit diagnostics + cabin functions + raycaster interaction
  r14Info: function () { return (typeof cpInfo === 'function') ? cpInfo() : { built: false }; },
  // round 15 API: world / sky / facade / road / leaf-cluster diagnostics
  r15Info: function () {
    var leafM = W3.mats.leaf, roadM = W3.mats.road, sm = A3.skyDome;
    var wallStd = 0, wallCount = 0;
    for (var k in W3.mats) { if (k.indexOf('wall_') === 0) { wallCount++; if (W3.mats[k].isMeshStandardMaterial) { wallStd++; } } }
    var fa = (typeof FACADES !== 'undefined') ? FACADES : null;
    var fres = null;
    if (fa) { fres = {}; for (var kk in fa) { fres[kk] = (fa[kk].day[0] && fa[kk].day[0].image) ? fa[kk].day[0].image.width : 0; } }
    return {
      leaf: {
        shader: !!(leafM && leafM.isShaderMaterial), alphaDiscard: !!(leafM && leafM.isShaderMaterial),
        atlas: (leafM && leafM.uniforms && leafM.uniforms.uMap && leafM.uniforms.uMap.value && leafM.uniforms.uMap.value.image) ? [leafM.uniforms.uMap.value.image.width, leafM.uniforms.uMap.value.image.height] : null,
        cards: W3.stats.leafCards || 0, branches: W3.stats.treeBranches || null, ao: W3.stats.treeAO || 0, grassTufts: W3.stats.grassTufts || 0, attach: W3.stats.leafAttach || null,
        swayUniform: !!(leafM && leafM.uniforms && leafM.uniforms.uTime), time: leafM && leafM.uniforms ? leafM.uniforms.uTime.value : 0,
        sunAmt: leafM && leafM.uniforms ? leafM.uniforms.uSunAmt.value : 0, wind: leafM && leafM.uniforms ? leafM.uniforms.uWind.value : 0,
        species: ['broadleaf', 'ginkgo', 'cherry', 'pine']
      },
      sky: sm ? {
        dome: true, fbm: true, radius: sm.geometry.parameters.radius, time: sm.material.uniforms.uTime.value, phase: sm.material.uniforms.uPhase.value,
        rain: sm.material.uniforms.uRain.value, coverage: sm.material.uniforms.uCoverage.value, sunDisc: sm.material.uniforms.uSunDisc.value,
        moonAmt: sm.material.uniforms.uMoonAmt.value,
        followsCam: RND.cam ? (Math.abs(sm.position.x - RND.cam.position.x) < 0.01 && Math.abs(sm.position.z - RND.cam.position.z) < 0.01) : false
      } : { dome: false },
      road: roadM ? { standard: !!roadM.isMeshStandardMaterial, normalMap: !!roadM.normalMap, roughnessMap: !!roadM.roughnessMap, wetNormal: !!(W3.mats.roadWet && W3.mats.roadWet.normalMap), tex: (W3.texAsphalt && W3.texAsphalt.image) ? [W3.texAsphalt.image.width, W3.texAsphalt.image.height] : null, markNoise: !!(W3.mats.mark && W3.mats.mark.userData && W3.mats.mark.userData.procNoise) } : null,
      facades: fa ? { res: fres, normal: !!(fa.office.nrm && fa.office.nrm[0]), rough: !!(fa.office.rgh && fa.office.rgh[0]), standardMats: wallStd, wallMats: wallCount } : null,
      roofProps: W3.stats.roofProps || null,
      stats: { calls: RND.stats.calls, tris: RND.stats.tris }
    };
  },
  treesNear: function (x, y, rad) {
    var out = [];
    for (var i = 0; i < trees.length; i++) {
      var t = trees[i];
      if (Math.hypot(t.x - x, t.y - y) < (rad || 30)) { out.push({ i: i, x: Math.round(t.x * 10) / 10, y: Math.round(t.y * 10) / 10, h: t.h, r: t.r, gk: !!t.gk, bare: !!t.bare, s: t.s }); }
    }
    return out;
  },
  cycleHeadlight: function () { return cycleHeadlight(); },
  setHeadMode: function (m) { S.headMode = ((m | 0) % 4 + 4) % 4; if (typeof applySky === 'function') { applySky(); } return S.headMode; },
  pressHorn: function (down, holdSec) { pressHorn(!!down, holdSec); return hornActive(); },
  headlightOn: function () { return headlightOn(); },
  highBeamOn: function () { return highBeamOn(); },
  pickAt: function (x, y) { return (typeof cpPickNDC === 'function') ? cpPickNDC((x / Math.max(1, RND.w)) * 2 - 1, -((y / Math.max(1, RND.h)) * 2 - 1)) : null; },
  clickAt: function (x, y) { return (typeof cpClickAtPx === 'function') ? cpClickAtPx(x, y) : null; },
  doCockpitAction: function (name) { return (typeof performCockpitAction === 'function') ? performCockpitAction(name) : false; },
  cockpitTick: function (dt) { if (typeof updateCockpit3D === 'function') { updateCockpit3D(dt || 0.033); } return true; },
  audioProbe: function () {
    if (typeof initAudio === 'function' && AC === null) { try { initAudio(); } catch (e0) { } }
    if (typeof audio !== 'undefined' && audio && audio.horn) {
      try { if (audio.horn.g.gain.value !== undefined) { return { ready: !!AC, horn: true, gain: Math.round(audio.horn.g.gain.value * 10000) / 10000, o1: Math.round(audio.horn.o1.frequency.value), o2: Math.round(audio.horn.o2.frequency.value), state: AC ? AC.state : '' }; } } catch (e1) { }
    }
    return { ready: !!(typeof AC !== 'undefined' && AC), horn: !!(typeof audio !== 'undefined' && audio && audio.horn), gain: null, state: (typeof AC !== 'undefined' && AC) ? AC.state : '' };
  },
  sprayProbe: function () {
    var P = A3.spray; if (!P) { return []; }
    var out = [];
    for (var i = 0; i < P.n && out.length < 10; i++) { if (P.life[i] > 0) { out.push({ i: i, x: P.px[i], y: P.py[i], z: P.pz[i], vy: P.vy[i], life: P.life[i], kind: P.kind[i] }); } }
    return out;
  },
  RND: RND, A3: A3, W3: W3, DOM3: DOM3, R3: R3, CP: CP
};

function boot() {
  var cv = document.getElementById('cv');
  if (!cv) { return; }
  S.touch = (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) || ('ontouchstart' in window);
  init({ W: window.innerWidth, H: window.innerHeight });
  buildHudDOM();
  initRenderer3D(cv);

  RND.dprBase = Math.min(window.devicePixelRatio || 1, 1.5);
  RND.qualityScale = 1;
  function applySize() {
    var w = window.innerWidth, h = window.innerHeight;
    RND.dprBase = Math.min(window.devicePixelRatio || 1, 1.5);
    var dpr = Math.max(0.6, Math.min(1.5, RND.dprBase * (RND.qualityScale || 1)));
    RND.w = w; RND.h = h; RND.dpr = dpr;
    RND.renderer.setPixelRatio(dpr);
    RND.renderer.setSize(w, h, false);
    layoutHud();
    var wide = w >= 900 || w > h * 1.15;
    if (wide) { document.documentElement.setAttribute('data-wide', ''); } else { document.documentElement.removeAttribute('data-wide'); }
  }
  applySize();
  window.addEventListener('resize', applySize);

  var MOVEK = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'];
  window.addEventListener('keydown', function (e) {
    var c = e.code;
    if (AC === null) { initAudio(); }
    if (c === 'ArrowUp' || c === 'ArrowDown' || c === 'ArrowLeft' || c === 'ArrowRight' || c === 'Space') { e.preventDefault(); }
    if (S.state === 'start') {
      if (c === 'Enter') {
        var ae = document.activeElement;
        if (ae && ae.tagName === 'BUTTON' && ae.closest && ae.closest('#start')) { return; }
        OD_startGame('free');
      }
      else if (c === 'KeyV') { toggleCarType(); }
      else if (c === 'KeyT') { toggleRain(); }
      else if (c === 'KeyG') { toggleRadio(); }
      else if (c.indexOf('Digit') === 0) {
        var dgi = parseInt(c.slice(5), 10);
        if (dgi >= 1 && dgi <= LM_SPOTS.length) { OD_teleport(LM_SPOTS[dgi - 1][0]); }
        else if (dgi === 6) { OD_startGame('mission'); }
      }
      else if (MOVEK.indexOf(c) >= 0 || c === 'KeyW' || c === 'KeyA' || c === 'KeyS' || c === 'KeyD') { kbdHold[c] = true; S.keys[c] = true; }
      return;
    }
    kbdHold[c] = true;
    OD_setKey(c, true);
    if (MOVEK.indexOf(c) >= 0) { applyTouchKeys(); }
  });
  window.addEventListener('keyup', function (e) {
    var c = e.code;
    kbdHold[c] = false;
    OD_setKey(c, false);
    if (MOVEK.indexOf(c) >= 0) { applyTouchKeys(); }
  });
  window.addEventListener('blur', function () { OD_blur(); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && S.state === 'drive') { S.state = 'paused'; syncUI(); }
  });

  function bind(id, fn) { var el = document.getElementById(id); if (el) { el.addEventListener('click', function (ev) { ev.preventDefault(); fn(); }); } }
  bind('btn-free', function () { OD_startGame('free'); });
  bind('btn-mission', function () { OD_startGame('mission'); });
  for (var lmi = 0; lmi < LM_SPOTS.length; lmi++) {
    (function (key) { bind('lm-' + key, function () { OD_teleport(key); }); })(LM_SPOTS[lmi][0]);
  }
  bind('btn-resume', function () { togglePause(); });
  bind('btn-restart', function () { OD_startGame(S.mode); });
  bind('btn-quit', function () { S.state = 'start'; S.keys = {}; touchPtrs = {}; kbdHold = {}; placeCarAtStart(); syncUI(); });
  bind('btn-again', function () { OD_startGame(S.mode === 'mission' ? 'mission' : 'free'); });
  bind('btn-free2', function () { OD_startGame('free'); });
  bind('btn-night', function () { toggleNight(); applySky(); syncUI(); });
  bind('btn-fill', function () { toggleFill(); applyFillVisibility(); });
  bind('btn-fill2', function () { toggleFill(); applyFillVisibility(); });
  bind('btn-shadow', function () { toggleShadow(); });
  bind('btn-vol', function () { toggleVol(); });
  bind('btn-sound', function () { toggleSound(); });
  bind('btn-sound2', function () { toggleSound(); });
  bind('btn-car', function () { toggleCarType(); });
  bind('btn-rain', function () { toggleRain(); });
  bind('btn-radio', function () { toggleRadio(); });
  function saveTripState() { lsSet('onyang3d_odo', S.odo.toFixed(3)); lsSet('onyang3d_trip', S.trip.toFixed(3)); lsSet('onyang3d_fuel', S.fuel.toFixed(3)); }
  window.addEventListener('pagehide', saveTripState);
  window.addEventListener('beforeunload', saveTripState);
  document.addEventListener('visibilitychange', function () { if (document.hidden) { saveTripState(); } });
  document.addEventListener('pointerdown', function () { if (AC === null) { initAudio(); } }, true);
  syncUI();

  var last = 0, fpsFrames = 0, fpsTime = 0, fpsLowN = 0, fpsHighN = 0;
  RND.adaptiveOn = true;
  function loop(ts) {
    if (!last) { last = ts; }
    var dt = Math.min(0.05, Math.max(0.0001, (ts - last) / 1000)); last = ts;
    // round 10 (NEONBAY ladder): adaptive resolution — fps < 48 on 3 checks in a row -> scale x0.85 (floor 0.6);
    // fps > 58 on 8 checks in a row -> scale x1.1 (cap 1.0). Each check is 0.5 s. Logic/tests unaffected.
    if (RND.adaptiveOn !== false) {
      fpsFrames++; fpsTime += dt;
      if (fpsTime >= 0.5) {
        var fps = fpsFrames / fpsTime; fpsFrames = 0; fpsTime = 0;
        RND.fps = Math.round(fps);
        if (fps < 48) {
          fpsHighN = 0; fpsLowN++;
          if (fpsLowN >= 3) { fpsLowN = 0; if (RND.qualityScale > 0.6) { RND.qualityScale = Math.max(0.6, RND.qualityScale * 0.85); applySize(); } }
        } else if (fps > 58) {
          fpsLowN = 0; fpsHighN++;
          if (fpsHighN >= 8) { fpsHighN = 0; if (RND.qualityScale < 1) { RND.qualityScale = Math.min(1, RND.qualityScale * 1.1); applySize(); } }
        } else { fpsLowN = 0; fpsHighN = 0; }
      }
    }
    try {
      if (S.state === 'drive') { OD_step(dt); }
      else if (S.state === 'start') { S.t += dt; }
      updateAudio();
      render3D(dt);
      updateHud(dt);
    } catch (err) {
      if (window.console && console.warn) { console.warn('frame', err && err.message); }
    }
    window.requestAnimationFrame(loop);
  }
  window.requestAnimationFrame(loop);
}
if (typeof document !== 'undefined' && document.getElementById) {
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot); } else { boot(); }
}

})();
