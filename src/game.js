/* 온양 드라이브 — flat-world 3D street driving game (Canvas 2D, no external libs).
   Map data: (c) OpenStreetMap contributors, ODbL. */
(function () {
'use strict';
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

/* ================= draw-op layer G ================= */
var G = { ops: [], W: 960, H: 540, ctx: null, dpr: 1, record: true };
var FONTS = [
  '"Pretendard","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif',
  '"Black Han Sans","Jua","Malgun Gothic","Noto Sans KR",sans-serif'
];
G.poly = function (p, c, a) { if (p && p.length >= 6) { G.ops.push({ k: 0, p: p, c: c, a: a === undefined ? 1 : a }); } };
G.line = function (p, c, w, a) { if (p && p.length >= 4) { G.ops.push({ k: 1, p: p, c: c, w: w, a: a === undefined ? 1 : a }); } };
G.rect = function (x, y, w, h, c, a) { G.ops.push({ k: 2, x: x, y: y, w: w, h: h, c: c, a: a === undefined ? 1 : a }); };
G.circle = function (x, y, r, c, a) { if (r > 0.2) { G.ops.push({ k: 3, x: x, y: y, r: r, c: c, a: a === undefined ? 1 : a }); } };
G.text = function (x, y, s, size, c, align, a, font, rot) {
  G.ops.push({ k: 4, x: x, y: y, s: String(s), size: size, c: c, align: align || 0, a: a === undefined ? 1 : a, font: font || 0, rot: rot || 0 });
};
G.vgrad = function (x, y, w, h, c1, c2) { G.ops.push({ k: 5, x: x, y: y, w: w, h: h, c1: c1, c2: c2 }); };
G.image = function (img, x, y, w, h) { if (img) { G.ops.push({ k: 6, img: img, x: x, y: y, w: w, h: h }); } };
function textWidth(str, size) {
  var w = 0;
  for (var i = 0; i < str.length; i++) { var ch = str.charCodeAt(i); w += ch > 0x2E80 ? size * 1.0 : (ch === 32 ? size * 0.32 : size * 0.56); }
  return w;
}
G.label = function (x, y, str, size, fg, bg, a, font) {
  var w = textWidth(str, size) + size * 0.72, h = size * 1.42;
  if (bg) { G.rect(x - w / 2, y - h / 2, w, h, bg, a * 0.94); }
  G.text(x, y, str, size, fg, 1, a, font || 0);
};

function flush() {
  var ctx = G.ctx; if (!ctx) { return; }
  var ops = G.ops, n = ops.length;
  for (var i = 0; i < n; i++) {
    var o = ops[i];
    if (o.k === 0) {
      ctx.globalAlpha = o.a; ctx.fillStyle = o.c;
      ctx.beginPath(); ctx.moveTo(o.p[0], o.p[1]);
      for (var j = 2; j < o.p.length; j += 2) { ctx.lineTo(o.p[j], o.p[j + 1]); }
      ctx.closePath(); ctx.fill();
    } else if (o.k === 1) {
      ctx.globalAlpha = o.a; ctx.strokeStyle = o.c; ctx.lineWidth = o.w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(o.p[0], o.p[1]);
      for (var j2 = 2; j2 < o.p.length; j2 += 2) { ctx.lineTo(o.p[j2], o.p[j2 + 1]); }
      ctx.stroke();
    } else if (o.k === 2) {
      ctx.globalAlpha = o.a; ctx.fillStyle = o.c; ctx.fillRect(o.x, o.y, o.w, o.h);
    } else if (o.k === 3) {
      ctx.globalAlpha = o.a; ctx.fillStyle = o.c; ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, 6.2831853); ctx.fill();
    } else if (o.k === 4) {
      ctx.globalAlpha = o.a; ctx.fillStyle = o.c;
      ctx.font = (o.font === 1 ? '700 ' : '600 ') + o.size + 'px ' + FONTS[o.font];
      ctx.textAlign = o.align === 0 ? 'left' : (o.align === 1 ? 'center' : 'right');
      ctx.textBaseline = 'middle';
      if (o.rot) { ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(o.rot); ctx.fillText(o.s, 0, 0); ctx.restore(); }
      else { ctx.fillText(o.s, o.x, o.y); }
    } else if (o.k === 5) {
      var g = ctx.createLinearGradient(0, o.y, 0, o.y + o.h);
      g.addColorStop(0, o.c1); g.addColorStop(1, o.c2);
      ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(o.x, o.y, o.w, o.h);
    } else if (o.k === 6) {
      ctx.globalAlpha = 1;
      try { ctx.drawImage(o.img, o.x, o.y, o.w, o.h); } catch (e) { }
    }
  }
  ctx.globalAlpha = 1;
}

/* ================= state ================= */
var S = {
  state: 'start', mode: 'free', view: 0, night: false, minimap: true, touch: false,
  t: 0, shake: 0, notice: '', noticeT: 0, collCd: 0,
  car: { x: 0, y: 0, a: 0, v: 0, steer: 0, onRoad: true, offroad: false, road: '' },
  lastRoad: { x: 0, y: 0, a: 0 }, keys: {},
  best: 0, mission: null, score: 0, touchBtns: [], resultTime: 0, fillOn: true, camYaw: 0, camLag: 0,
  noticeQ: [], newBest: false
};
var kbdHold = {}, touchPtrs = {};
var cam = { x: 0, y: 0, z: 1.5, yaw: 0, pitch: 0.03, fov: 70 * DEG, f: 385, rx: 1, ry: 0, ux: 0, uy: 0, uz: 1, fx: 0, fy: 1, fz: 0, horizon: 270, DD: 420, fogA: 120, fogB: 400, narrow: false, short: false };
var NEAR = 0.28, W_ = 960, H_ = 540;

/* ================= world data ================= */
var roads = [], buildings = [], areas = [], streams = [], pois = [], platfs = [], rails = [];
var bldGrid = {}, segGrid = {}, areaGrid = {}, miniSegs = [], miniGrid = {};
var trees = [], poles = [], wires = [], lampsF = [], sigF = [], parked = [], busF = [], guards = [], sleepers = [], ripples = [], roadLabels = [], railRuns = [];
var walls = [], fences = [], bollards = [], groundCells = [], plazaProps = [], landmarkPads = [], landmarkStructs = [];
var roadSigns = [], speedSigns = [], landmarkSigns = [], drains = [], arches = [];
var stationB = null;
var pedPaths = [], pedestrians = [], pedStats = {}, pedSeed = 20261229, pedFrameNo = 0, pedDrawn = 0;
var CELL = 16, ACELL = 32, GOFF = 1024, MCELL = 100;
var SUN_AZ = 248 * DEG, SUN_EL = 23 * DEG;
var SUNX = Math.sin(SUN_AZ) * Math.cos(SUN_EL), SUNY = Math.cos(SUN_AZ) * Math.cos(SUN_EL), SUNZ = Math.sin(SUN_EL);
var SH_TAN = SUNZ / Math.cos(SUN_EL); // tan(elevation)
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
      cx: cx, cy: cy, rad: rad, seed: hsh(i, 3, 1), i: i,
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
    for (j = 0; j < n - 1; j++) {
      var x1 = pts[2 * j], y1 = pts[2 * j + 1], x2 = pts[2 * j + 2], y2 = pts[2 * j + 3];
      var seg = { x1: x1, y1: y1, x2: x2, y2: y2, w: r.w, sw: r.sw, o: r.o, b: r.b, ri: i, n: r.n, c: r.c, len: Math.hypot(x2 - x1, y2 - y1) };
      var ix0 = Math.floor((Math.min(x1, x2) - r.w - 2) / CELL), ix1 = Math.floor((Math.max(x1, x2) + r.w + 2) / CELL);
      var iy0 = Math.floor((Math.min(y1, y2) - r.w - 2) / CELL), iy1 = Math.floor((Math.max(y1, y2) + r.w + 2) / CELL);
      if ((ix1 - ix0) * (iy1 - iy0) > 400) continue;
      for (var gx = ix0; gx <= ix1; gx++) { for (var gy = iy0; gy <= iy1; gy++) { addGrid(segGrid, gx, gy, seg); } }
      // minimap
      if (r.c !== 'service' && r.c !== 'track') {
        var ms = { x1: x1, y1: y1, x2: x2, y2: y2, major: (r.c === 'primary' || r.c === 'secondary' || r.c === 'tertiary' || r.c === 'primary_link' || r.c === 'secondary_link' || r.c === 'tertiary_link') ? 1 : 0 };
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
  for (var gcx = -1520; gcx < 1520; gcx += GC) {
    for (var gcy = -1560; gcy < 1560; gcy += GC) {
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
    qz.marks = []; qz.tactile = []; qz.kerb = qp;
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

  initTrainPath();
  initFeatures();
  initLandmarks();
  initTraffic();
  initPedestrians();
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
function initTrainPath() {
  var best = null, bestL = 0, cum = [];
  for (var i = 0; i < railRuns.length; i++) {
    var c2 = [], L = pathLen(railRuns[i].p, c2);
    if (L > bestL) { bestL = L; best = railRuns[i].p; cum = c2.slice(); }
  }
  if (!best || bestL < 120) { train.active = false; return; }
  train.run = best; train.cum = cum; train.total = bestL;
}
function updateTrain(dt) {
  if (!train.run) { return; }
  if (!train.active) {
    train.timer -= dt;
    if (train.timer <= 0) { train.active = true; train.s = train.dir > 0 ? 0 : train.total; }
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
      }
    }
  }
  if (!best) { return null; }
  best.onRoad = (best.d <= best.s.w / 2 + best.s.sw * 0.75 + 0.4);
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
  var nb0 = nearestSeg(x, y, 1);
  if (nb0 && nb0.s.b && nb0.d <= nb0.s.w / 2 + 0.25) { return false; }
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
  var nb = nearestSeg(x, y, 1);
  return !!(nb && nb.d < nb.s.w / 2 + (pad || 0.3));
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
    if (!r.n) { continue; }
    var isMain = (r.c === 'primary' || r.c === 'secondary' || r.c === 'tertiary' || r.c === 'primary_link' || r.c === 'secondary_link' || r.c === 'tertiary_link');
    var isSub = (r.c === 'residential' || r.c === 'unclassified' || r.c === 'living_street');
    if (!isMain && !(isSub && r.seed < 0.45)) { continue; }
    var step = isMain ? 17 : 30;
    var side = r.seed < 0.5 ? 1 : -1;
    walkPolyline(r.pts, step, (function (rr, sd, isM) {
      return function (x, y, tx, ty) {
        var off = rr.w / 2 + rr.sw + (isM ? 1.25 : 1.0);
        var px = x - ty * off * sd, py = y + tx * off * sd;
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
    var sp = a.t === 'pitch' ? 30 : 16;
    var cnt = 0, maxc = a.t === 'pitch' ? 3 : 36;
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
  /* utility poles + wires + street lamps */
  for (i = 0; i < roads.length; i++) {
    var rd = roads[i];
    if (!rd.n || rd.b) { continue; }
    var c = rd.c;
    var isMain = (c === 'primary' || c === 'secondary' || c === 'tertiary' || c === 'primary_link' || c === 'secondary_link' || c === 'tertiary_link');
    var isSub2 = (c === 'residential' || c === 'unclassified' || c === 'living_street');
    if (!isMain && !isSub2) { continue; }
    var sideP = rd.seed < 0.5 ? -1 : 1;
    var lastPole = null;
    walkPolyline(rd.pts, 36, (function (rr, sd, isM) {
      return function (x, y, tx, ty) {
        var off = rr.w / 2 + rr.sw + 0.35;
        var px = x - ty * off * sd, py = y + tx * off * sd;
        if (bldAt(px, py, 0.2).length || onRoadSurface(px, py, 0.2)) { lastPole = null; return; }
        var pole = { x: px, y: py, h: 8.8 + hsh(px, py, 41) * 0.8, tx: tx, ty: ty, arm: 1.5 };
        poles.push(pole);
        if (lastPole && Math.hypot(lastPole.x - px, lastPole.y - py) < 52) {
          wires.push({ a: lastPole, b: pole, z: 8.15, sag: 0.95 });
          wires.push({ a: lastPole, b: pole, z: 7.45, sag: 0.8 });
        }
        lastPole = pole;
        if (isM) {
          var off2 = rr.w / 2 + rr.sw + 0.3;
          var lx = x + ty * off2 * sd, ly = y - tx * off2 * sd;
          if (!bldAt(lx, ly, 0.2).length && !onRoadSurface(lx, ly, 0.2)) { lampsF.push({ x: lx, y: ly, tx: tx, ty: ty, side: sd, h: 8.2 }); }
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
  /* parked cars along narrow side streets */
  for (i = 0; i < roads.length; i++) {
    var rp = roads[i];
    if (!(rp.c === 'residential' || rp.c === 'unclassified' || rp.c === 'living_street')) { continue; }
    if (rp.w > 7.2) { continue; }
    if (rp.n === '온천대로' || rp.n === '충무로' || rp.n === '번영로' || rp.n === '문화로' || rp.n === '시민로') { continue; }
    walkPolyline(rp.pts, 34, function (x, y, tx, ty) {
      var h0 = hsh(x * 0.71, y * 0.37, 61);
      if (h0 > 0.46) { return true; }
      var sd = hsh(x, y, 63) < 0.5 ? 1 : -1;
      var off = rp.w / 2 - 0.85;
      var px = x - ty * off * sd, py = y + tx * off * sd;
      if (bldAt(px, py, 1.4).length || inWater(px, py)) { return true; }
      // keep clear of junctions with other roads
      var nb0 = nearestSeg(px, py, 1);
      if (nb0 && nb0.s.ri !== rp.i && nb0.d < 7) { return true; }
      var ang = Math.atan2(tx * sd, ty * sd) + (hsh(x, y, 65) < 0.5 ? 0 : Math.PI);
      parked.push({ x: px, y: py, a: ang, c: Math.floor(hsh(x, y, 67) * CARC.length) });
      return true;
    });
  }
  /* guardrails along bridge roads */
  for (i = 0; i < roads.length; i++) {
    var rb = roads[i];
    if (!rb.b) { continue; }
    guards.push(rb); // draw rails from edge strips
  }
  /* road name labels: only at junction entries on main roads, in one lane, small and faint */
  for (i = 0; i < roads.length; i++) {
    var rl = roads[i];
    if (!rl.n || rl.c === 'service' || rl.c === 'track' || rl.c === 'pedestrian') { continue; }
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
    if (!rsg.n || rsg.c === 'service' || rsg.c === 'track' || rsg.c === 'pedestrian') { continue; }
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
  /* speed-limit signs along main and residential roads (Korean urban limits: 대로 60, 그 외 50, 이면도로 30) */
  for (i = 0; i < roads.length; i++) {
    var rsp = roads[i];
    if (rsp.b || !rsp.n) { continue; }
    var spLim = 0;
    if (rsp.c === 'primary' || rsp.c === 'secondary' || rsp.c === 'tertiary' || rsp.c === 'primary_link' || rsp.c === 'secondary_link' || rsp.c === 'tertiary_link') { spLim = 50; if (rsp.c === 'primary' && rsp.w >= 16) { spLim = 60; } }
    else if (rsp.c === 'residential' || rsp.c === 'living_street' || rsp.c === 'unclassified') { spLim = 30; }
    if (!spLim) { continue; }
    var stepSp = spLim === 30 ? 260 : 190;
    walkPolyline(rsp.pts, stepSp, (function (rr, lim) {
      return function (x, y, tx, ty) {
        for (var sside2 = 1; sside2 >= -1; sside2 -= 2) {
          var off2 = rr.w / 2 + rr.sw + 0.55;
          var px2 = x - ty * off2 * sside2, py2 = y + tx * off2 * sside2;
          if (!strictGround(px2, py2, 0.1) || bldAt(px2, py2, 0.3).length || inWater(px2, py2)) { continue; }
          var dup2 = false;
          for (var q2 = 0; q2 < speedSigns.length; q2++) { if (Math.hypot(speedSigns[q2].x - px2, speedSigns[q2].y - py2) < 55) { dup2 = true; break; } }
          if (dup2) { continue; }
          speedSigns.push({ x: px2, y: py2, lim: lim, h: 2.55, tx: tx, ty: ty });
          return true;
        }
        return true;
      };
    })(rsp, spLim));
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
    if (rdg.b || rdg.c === 'service' || rdg.c === 'track' || rdg.c === 'pedestrian' || rdg.w < 5.6) { continue; }
    walkPolyline(rdg.pts, 21, (function (rr) {
      return function (x, y, tx, ty) {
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
    station.sign = '온양온천역'; station.signCol = '#2f6fbf'; station.station = 1;
    for (i = 0; i < platfs.length; i++) {
      var pp = platfs[i], n = pp.length >> 1;
      if (n < 3) { continue; }
      var cxs = 0, cys = 0; for (j = 0; j < n; j++) { cxs += pp[2 * j]; cys += pp[2 * j + 1]; } cxs /= n; cys /= n;
      var dx = pp[2] - pp[0], dy = pp[3] - pp[1], L = Math.hypot(dx, dy);
      var w = Math.hypot(pp[4] - pp[2], pp[5] - pp[3]);
      if (L < 1) { dx = pp[4] - pp[2]; dy = pp[5] - pp[3]; L = Math.hypot(dx, dy); }
      if (L < 4) { continue; }
      // platform canopies stand on the platform axis, above the station roof line so they read from the street
      landmarkStructs.push({ type: 'canopy', x: cxs, y: cys, a: Math.atan2(dx / L, dy / L), hl: L * 0.40, hw: Math.max(1.5, Math.min(w, 9) * 0.38), z0: station.h + 0.25, z1: station.h + 0.85 });
    }
    var pl = null; for (i = 0; i < areas.length; i++) { if (areas[i].t === 'ped') { pl = areas[i]; break; } }
    var px0 = pl ? pl.x : station.cx, py0 = pl ? pl.y : station.cy - 40;
    var sp2 = station.pts, sn = sp2.length >> 1, bE = -1, bD = 1e9;
    for (i = 0; i < sn; i++) {
      k = (i + 1) % sn; var mx2 = (sp2[2 * i] + sp2[2 * k]) / 2, my2 = (sp2[2 * i + 1] + sp2[2 * k + 1]) / 2;
      var dd2 = Math.hypot(mx2 - px0, my2 - py0);
      if (dd2 < bD) { bD = dd2; bE = i; }
    }
    if (bE >= 0) {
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
function drawLandmarkStruct(s, dist) {
  var i;
  if (s.type === 'canopy') {
    drawSimpleBox(s.x, s.y, s.hl, s.hw, s.z0, s.z1, '#8b98a9', dist, s.a);
    drawSimpleBox(s.x, s.y, s.hl * 0.90, Math.max(0.5, s.hw * 0.16), s.z1, s.z1 + 0.09, '#525d6b', dist, s.a);
  } else if (s.type === 'porch') {
    drawSimpleBox(s.x, s.y, s.hl, s.hw, s.z0, s.z1, '#3f4e61', dist, s.a);
    var sn = Math.sin(s.a), cs = Math.cos(s.a);
    for (var kp = -1; kp <= 1; kp += 2) {
      var px = s.x + cs * (s.hl - 0.6) * kp + sn * (s.hw - 0.4), py = s.y - sn * (s.hl - 0.6) * kp + cs * (s.hw - 0.4);
      drawSimpleBox(px, py, 0.2, 0.2, 0, s.z0, '#5e6a78', dist, s.a);
    }
  } else if (s.type === 'gate') {
    // two pillars + lintel + small tiled roof strip: generic Korean gate shape (not a specific real structure)
    var g = Math.sin(s.a), gcs = Math.cos(s.a);
    for (var side = -1; side <= 1; side += 2) {
      drawSimpleBox(s.x + gcs * side * s.span * 0.5, s.y - g * side * s.span * 0.5, 0.24, 0.24, 0, s.h, '#8a5a44', dist, s.a);
    }
    drawSimpleBox(s.x, s.y, s.span * 0.5 + 0.7, 0.2, s.h - 0.28, s.h + 0.1, '#6f4a3a', dist, s.a);
    drawSimpleBox(s.x, s.y, s.span * 0.5 + 1.15, 0.85, s.h + 0.1, s.h + 0.44, '#3a4048', dist, s.a);
  } else if (s.type === 'pavilion') {
    var N = s.sides || 6, rE = s.r + 0.6;
    var apex = [s.x, s.y, s.h + 1.75];
    var roofC = S.night ? '#20242b' : fog('#4a4f57', dist), roofD = S.night ? '#161a20' : fog('#3a3f46', dist);
    // floor slab
    var fl = [];
    for (i = 0; i < N; i++) { var an0 = s.a + i * Math.PI * 2 / N; fl.push(s.x + Math.cos(an0) * (s.r + 0.45), s.y + Math.sin(an0) * (s.r + 0.45)); }
    var fls = projFlat(clipForward(fl, 2.2) || [], 0.22);
    if (fls) { G.poly(fls, S.night ? '#3a3d42' : fog('#8f8a80', dist), 1); }
    // posts
    for (i = 0; i < N; i++) {
      var an2 = s.a + i * Math.PI * 2 / N;
      var px2 = s.x + Math.cos(an2) * s.r, py2 = s.y + Math.sin(an2) * s.r;
      var b0 = projPoint(px2, py2, 0.2), t0 = projPoint(px2, py2, s.h);
      if (b0 && t0) { G.line([b0[0], b0[1], t0[0], t0[1]], S.night ? '#3a2a22' : fog('#7a4f3d', dist), Math.max(1.2, cam.f * 0.2 / Math.max(4, dist)), 1); }
    }
    // hipped roof: triangles from the eave ring to the apex (back faces darker)
    for (i = 0; i < N; i++) {
      var j2 = (i + 1) % N;
      var ea = s.a + i * Math.PI * 2 / N, eb2 = s.a + j2 * Math.PI * 2 / N;
      var x1 = s.x + Math.cos(ea) * rE, y1 = s.y + Math.sin(ea) * rE, x2 = s.x + Math.cos(eb2) * rE, y2 = s.y + Math.sin(eb2) * rE;
      var midx = (x1 + x2) / 2 - s.x, midy = (y1 + y2) / 2 - s.y;
      var tri = proj3([x1, y1, s.h, x2, y2, s.h, apex[0], apex[1], apex[2]]);
      if (tri) { G.poly(tri, (midx * (cam.x - s.x) + midy * (cam.y - s.y) > 0) ? roofD : roofC, 1); }
    }
    // eave line and finial
    var rp = [];
    for (i = 0; i <= N; i++) { var an3 = s.a + (i % N) * Math.PI * 2 / N; var pr = projPoint(s.x + Math.cos(an3) * rE, s.y + Math.sin(an3) * rE, s.h); if (pr) { rp.push(pr[0], pr[1]); } }
    if (rp.length >= 4) { G.line(rp, roofD, Math.max(1.2, cam.f * 0.2 / Math.max(4, dist)), 0.95); }
    var fp = projPoint(s.x, s.y, s.h + 1.75), fb = projPoint(s.x, s.y, s.h + 2.15);
    if (fp && fb) { G.line([fp[0], fp[1], fb[0], fb[1]], roofD, Math.max(1.5, cam.f * 0.16 / Math.max(4, dist)), 1); }
  }
}

/* ================= moving traffic (round 3): simple cars on primary / secondary roads, right-hand lanes ================= */
var traffic = [], trafficSeed = 20261228, trafficTotal = 16;
function trRand() { trafficSeed = (trafficSeed * 1664525 + 1013904223) >>> 0; return trafficSeed / 4294967296; }
function laneOff(r) { var o = r.w * 0.25; if (o < 1.5) { o = 1.5; } var mx = r.w * 0.5 - 1.05; if (o > mx) { o = mx; } return o; }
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
    if (!r.trLen) { var L = 0; for (var j = 0; j + 3 < r.pts.length; j += 2) { L += Math.hypot(r.pts[j + 2] - r.pts[j], r.pts[j + 3] - r.pts[j + 1]); } r.trLen = L; }
    if (r.trLen > 30) { elig.push(r); }
    // endpoint adjacency (junction nodes): other eligible roads with an endpoint within 16 m
    r.trEnds = [null, null];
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
        if (d0 < 8.5 && d0 <= d1) { list.push([rb, 1, d0]); }
        else if (d1 < 8.5) { list.push([rb, -1, d1]); }
      }
      ra.trEnds[e] = list;
    }
  }
  // spawn trafficTotal cars spread over the network (min 30 m apart)
  var tries = 0;
  while (traffic.length < trafficTotal && tries < 4000) {
    tries++;
    var rr = elig[Math.floor(trRand() * elig.length)];
    var dir = trRand() < 0.5 ? 1 : -1;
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
    var want = tc.base;
    if (leadD < 7.5) { want = 0; }
    else if (leadD < 22) { want = tc.base * (leadD - 7.5) / 14.5; }
    // brake a little harder when the gap is already short (e.g. the player cut in close ahead)
    tc.v += (want - tc.v) * Math.min(1, dt * (want < tc.v && leadD < 9 ? 4.2 : 2.2));
    if (tc.v < 0.02) { tc.v = 0; }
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
        tc.s = tc.r.trLen; tc.turn = 1.6; tc.turnDur = 1.6; tc.turnFrom = tc.a; tc.v = 0;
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
function drawTrafficCar(tc, dist) {
  drawCarBox(tc.x, tc.y, tc.a, CARC[tc.c], dist);
  if (dist < 95 && ((-Math.sin(tc.a)) * (cam.x - tc.x) - Math.cos(tc.a) * (cam.y - tc.y)) > 0.3) {
    var sn = Math.sin(tc.a), cs = Math.cos(tc.a);
    if (S.night) {
      // tail lights glow red, faint headlight glow in front
      for (var s = -1; s <= 1; s += 2) {
        var p = projPoint(tc.x - sn * 2.16 + cs * 0.64 * s, tc.y - cs * 2.16 - sn * 0.64 * s, 0.80);
        if (p) { var rr = Math.max(1.4, cam.f * 0.14 / p[2]); G.circle(p[0], p[1], rr * 2.8, '#ff3b2a', 0.22); G.circle(p[0], p[1], rr, '#ff6a55', 0.95); }
        var hp = projPoint(tc.x + sn * 2.18 + cs * 0.66 * s, tc.y + cs * 2.18 - sn * 0.66 * s, 0.62);
        if (hp) { var r2 = Math.max(1.2, cam.f * 0.11 / hp[2]); G.circle(hp[0], hp[1], r2 * 2.4, '#fff0c0', 0.16); G.circle(hp[0], hp[1], r2, '#fff4d8', 0.9); }
      }
    } else {
      // daytime: brighter red tail lamp dots than the parked cars
      for (var s2 = -1; s2 <= 1; s2 += 2) {
        var p2 = projPoint(tc.x - sn * 2.16 + cs * 0.64 * s2, tc.y - cs * 2.16 - sn * 0.64 * s2, 0.80);
        if (p2) { G.circle(p2[0], p2[1], Math.max(1.2, cam.f * 0.12 / p2[2]), '#d8473a', 0.9); }
      }
    }
  }
}

/* ================= projection ================= */
function projFlat(pts, z) {
  var n = pts.length >> 1;
  if (n < 3) { return null; }
  var cx = cam.x, cy = cam.y, cz = cam.z, rx = cam.rx, ry = cam.ry, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
  var X = [], Y = [], Z = [], anyFront = false, i;
  for (i = 0; i < n; i++) {
    var vx = pts[2 * i] - cx, vy = pts[2 * i + 1] - cy, vz = z - cz;
    var a = vx * rx + vy * ry, b = vx * ux + vy * uy + vz * uz, c = vx * fx + vy * fy + vz * fz;
    X.push(a); Y.push(b); Z.push(c);
    if (c >= NEAR) { anyFront = true; }
  }
  if (!anyFront) { return null; }
  var ox = [], oy = [], oz = [];
  var px = X[n - 1], py = Y[n - 1], pz = Z[n - 1];
  for (i = 0; i < n; i++) {
    var qx = X[i], qy = Y[i], qz = Z[i];
    var qin = qz >= NEAR, pin = pz >= NEAR;
    if (qin !== pin) { var t = (NEAR - pz) / (qz - pz); ox.push(px + (qx - px) * t); oy.push(py + (qy - py) * t); oz.push(NEAR); }
    if (qin) { ox.push(qx); oy.push(qy); oz.push(qz); }
    px = qx; py = qy; pz = qz;
  }
  return emitScreen(ox, oy, oz);
}
function proj3(arr) {
  var n = arr.length / 3;
  if (n < 3) { return null; }
  var cx = cam.x, cy = cam.y, cz = cam.z, rx = cam.rx, ry = cam.ry, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz;
  var X = [], Y = [], Z = [], anyFront = false, i;
  for (i = 0; i < n; i++) {
    var vx = arr[3 * i] - cx, vy = arr[3 * i + 1] - cy, vz = arr[3 * i + 2] - cz;
    var a = vx * rx + vy * ry, b = vx * ux + vy * uy + vz * uz, c = vx * fx + vy * fy + vz * fz;
    X.push(a); Y.push(b); Z.push(c);
    if (c >= NEAR) { anyFront = true; }
  }
  if (!anyFront) { return null; }
  var ox = [], oy = [], oz = [];
  var px = X[n - 1], py = Y[n - 1], pz = Z[n - 1];
  for (i = 0; i < n; i++) {
    var qx = X[i], qy = Y[i], qz = Z[i];
    var qin = qz >= NEAR, pin = pz >= NEAR;
    if (qin !== pin) { var t = (NEAR - pz) / (qz - pz); ox.push(px + (qx - px) * t); oy.push(py + (qy - py) * t); oz.push(NEAR); }
    if (qin) { ox.push(qx); oy.push(qy); oz.push(qz); }
    px = qx; py = qy; pz = qz;
  }
  return emitScreen(ox, oy, oz);
}
function emitScreen(ox, oy, oz) {
  var m = ox.length; if (m < 3) { return null; }
  var out = new Array(m * 2), hw = W_ * 0.5, hh = H_ * 0.5, f = cam.f;
  for (var i = 0; i < m; i++) {
    var iz = f / oz[i];
    out[2 * i] = Math.round((hw + ox[i] * iz) * 10) / 10;
    out[2 * i + 1] = Math.round((hh - oy[i] * iz) * 10) / 10;
  }
  return out;
}
function projPoint(wx, wy, wz) {
  var vx = wx - cam.x, vy = wy - cam.y, vz = wz - cam.z;
  var z = vx * cam.fx + vy * cam.fy + vz * cam.fz;
  if (z < NEAR) { return null; }
  var x = vx * cam.rx + vy * cam.ry;
  var y = vx * cam.ux + vy * cam.uy + vz * cam.uz;
  var iz = cam.f / z;
  return [W_ * 0.5 + x * iz, H_ * 0.5 - y * iz, z];
}
// ---- vertical faces: subdivision + 3D near-clipped line helpers (round 3) ----
var VSEG = 6.0;            // max length (m) of one vertical-face chunk before projection / near-plane clipping
var VSKIP = 0.55;          // a vertical face whose chunk passes this close to the eye (camera inside/against it) is not drawn
var subStats = { wallChunks: 0, wallFaces: 0, wallNearSkip: 0, wallEdgeSkip: 0, fenceChunks: 0, bldChunks: 0, roofChunks: 0, maxChunk: 0 };
function segCount(len) { return Math.max(1, Math.ceil(len / VSEG - 1e-6)); }
function ptSegDist(px, py, x1, y1, x2, y2) {
  var dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
  var t = l2 > 1e-9 ? clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1) : 0;
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}
// Clip a horizontal segment so nothing closer to the eye than fmin (along the view heading) is drawn.
// Vertical geometry sweeping past the eye (a wall the camera is pressed against) would otherwise project to
// a giant wedge filling a corner of the screen; cutting it a little ahead of the eye keeps it a wall.
var VFWD = 0.9;
function clipSegFwd(x1, y1, x2, y2, fmin) {
  var fm = fmin || VFWD;
  var hx = cam.hx, hy = cam.hy, cx = cam.x, cy = cam.y;
  var f1 = (x1 - cx) * hx + (y1 - cy) * hy, f2 = (x2 - cx) * hx + (y2 - cy) * hy;
  if (f1 < fm && f2 < fm) { return null; }
  if (f1 < fm) { var t = (fm - f1) / (f2 - f1); return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, x2, y2]; }
  if (f2 < fm) { var t2 = (fm - f2) / (f1 - f2); return [x1, y1, x2 + (x1 - x2) * t2, y2 + (y1 - y2) * t2]; }
  return [x1, y1, x2, y2];
}
function projLine3(ax, ay, az, bx, by, bz) {
  // 3D segment clipped at the near plane, projected to a screen segment [x1,y1,x2,y2] (null if fully behind)
  var c = cam, nm = NEAR + 0.0001;
  var adx = ax - c.x, ady = ay - c.y, adz = az - c.z;
  var bdx = bx - c.x, bdy = by - c.y, bdz = bz - c.z;
  var fa = adx * c.fx + ady * c.fy + adz * c.fz, fb = bdx * c.fx + bdy * c.fy + bdz * c.fz;
  if (fa < nm && fb < nm) { return null; }
  var t0 = 0, t1 = 1;
  if (fa < nm) { t0 = (nm - fa) / (fb - fa); } else if (fb < nm) { t1 = (nm - fa) / (fb - fa); }
  var p = projPoint(ax + (bx - ax) * t0, ay + (by - ay) * t0, az + (bz - az) * t0);
  var q = projPoint(ax + (bx - ax) * t1, ay + (by - ay) * t1, az + (bz - az) * t1);
  if (!p || !q) { return null; }
  return [p[0], p[1], q[0], q[1]];
}
// Clip a ground polygon in world space to the camera's view frustum (near distance + left/right sides, with margin).
// Without this, a huge ground polygon straddling the near plane projects to coordinates of tens of thousands
// of pixels and canvas rasterisers draw slivers across the sky.
function clipHalf(pts, nx, ny, d) {
  var n = pts.length >> 1;
  if (n < 3) { return null; }
  var out = [], cx = cam.x, cy = cam.y;
  var px = pts[2 * (n - 1)], py = pts[2 * (n - 1) + 1];
  var pd = nx * (px - cx) + ny * (py - cy) - d;
  for (var i = 0; i < n; i++) {
    var qx = pts[2 * i], qy = pts[2 * i + 1];
    var qd = nx * (qx - cx) + ny * (qy - cy) - d;
    if ((qd >= 0) !== (pd >= 0)) { var t = pd / (pd - qd); out.push(px + (qx - px) * t, py + (qy - py) * t); }
    if (qd >= 0) { out.push(qx, qy); }
    px = qx; py = qy; pd = qd;
  }
  return out.length >= 6 ? out : null;
}
function clipForward(pts, minF) {
  var mf = minF || 2.2;
  var ht = Math.tan(cam.fov * 0.5) * (W_ / H_) * 1.10 + 0.08;
  var out = clipHalf(pts, cam.hx, cam.hy, mf); if (!out) { return null; }
  out = clipHalf(out, cam.hx * ht - cam.rx, cam.hy * ht - cam.ry, 0); if (!out) { return null; }
  out = clipHalf(out, cam.hx * ht + cam.rx, cam.hy * ht + cam.ry, 0); if (!out) { return null; }
  return out;
}

function projLine(pts, z, maxDist) {
  // project a ground polyline into screen flat array (no near clip, drop behind-camera points)
  var out = [], n = pts.length >> 1, cx = cam.x, cy = cam.y, cz = cam.z;
  var rx = cam.rx, ry = cam.ry, ux = cam.ux, uy = cam.uy, uz = cam.uz, fx = cam.fx, fy = cam.fy, fz = cam.fz, f = cam.f, hw = W_ * 0.5, hh = H_ * 0.5;
  for (var i = 0; i < n; i++) {
    var vx = pts[2 * i] - cx, vy = pts[2 * i + 1] - cy, vz = z - cz;
    var zz = vx * fx + vy * fy + vz * fz;
    if (zz < NEAR) { if (out.length >= 4) { break; } out = []; continue; }
    out.push(hw + (vx * rx + vy * ry) * f / zz, hh - (vx * ux + vy * uy + vz * uz) * f / zz);
  }
  return out.length >= 4 ? out : null;
}

/* ================= colour ================= */
var fogCache = {}, shadeCache = {};
function fog(hex, dist) {
  var t = (dist - cam.fogA) / (cam.fogB - cam.fogA); if (t <= 0) { return hex; } if (t > 1) { t = 1; }
  t = Math.round(t * 24) / 24;
  var key = hex + '|' + t, c = fogCache[key]; if (c) { return c; }
  c = mixHex(hex, S.night ? HAZE_N : HAZE_D, t * t * (3 - 2 * t) * 0.96 + t * 0.04);
  fogCache[key] = c; return c;
}
function shade(hex, nds, dist) {
  var q = Math.round(nds * 10);
  var key = hex + '|' + q + '|' + (S.night ? 1 : 0), c = shadeCache[key];
  if (!c) {
    var A = hexToRgb(hex), k, r, g, b;
    if (S.night) {
      k = 0.22 + 0.06 * Math.max(0, nds);
      r = lerp(A[0] * k, 26, 0.34); g = lerp(A[1] * k, 38, 0.34); b = lerp(A[2] * k, 70, 0.34);
    } else {
      // sun from the WSW at 23 deg: sunlit faces warm and bright, shaded faces cool (sky fill) and dim
      k = 0.42 + 0.62 * Math.max(0, nds) + 0.04 * nds;
      r = A[0] * k; g = A[1] * k; b = A[2] * k;
      var lit = Math.max(0, nds);
      if (lit > 0.05) { r += 10 * lit; g += 4 * lit; b -= 8 * lit; }
      var cool = Math.max(0, 0.18 - lit) / 0.18;
      r = lerp(r, r * 0.86 + 14, cool * 0.55); g = lerp(g, g * 0.90 + 22, cool * 0.55); b = lerp(b, b * 0.96 + 40, cool * 0.55);
      // slight desaturation so walls read as painted concrete / brick, not game primaries
      var lum = r * 0.30 + g * 0.59 + b * 0.11;
      r = lerp(r, lum, 0.12); g = lerp(g, lum, 0.12); b = lerp(b, lum, 0.12);
      if (r > 255) { r = 255; } if (g > 255) { g = 255; } if (b > 255) { b = 255; }
    }
    c = rgbHex(r, g, b); shadeCache[key] = c;
  }
  return fog(c, dist);
}
function flatCol(hex, dist) {
  var key = hex + '||' + (S.night ? 1 : 0), c = shadeCache[key];
  if (!c) {
    var A = hexToRgb(hex), k = S.night ? 0.36 : 1.0;
    c = S.night ? rgbHex(lerp(A[0] * k, 24, 0.25), lerp(A[1] * k, 34, 0.25), lerp(A[2] * k, 62, 0.25)) : hex;
    shadeCache[key] = c;
  }
  return fog(c, dist);
}

/* ================= rendering ================= */
var items = [];
function setDayNight(sky) {
  if (S.night) { return ['#050a16', '#0e1a2e', '#1a2942']; }
  return ['#39699f', '#7fa6cc', '#c9d6de'];
}

function render() {
  W_ = G.W; H_ = G.H;
  setupCam();
  pedFrameNo++; pedDrawn = 0;
  G.ops.length = 0;
  subStats.wallChunks = 0; subStats.wallFaces = 0; subStats.wallNearSkip = 0; subStats.wallEdgeSkip = 0; subStats.fenceChunks = 0; subStats.bldChunks = 0; subStats.roofChunks = 0; subStats.maxChunk = 0;
  drawSky();
  drawHills();
  drawGroundBase();
  drawGroundLayers();
  drawShadows();
  collectAndDrawVertical();
  if (S.view === 0) { drawHood(); }
  else if (S.view === 2) { drawCockpit(); }
  if (S.state !== 'start') { drawHUD(); }
  flush();
  if (S.view === 2 && G.ctx && typeof document !== 'undefined') {
    if ((pedFrameNo % 3) === 1 || !G.mirrorCv) { renderMirrorPass(); }
  }
}

function setupCam() {
  var c = S.car, sp = Math.abs(c.v), sf = clamp(sp / 30, 0, 1);
  cam.narrow = W_ < 560;
  cam.short = H_ < 500;   // short viewport (landscape phone, small window): HUD / touch layout compacts by height too
  // first-person (hood) view composition taken from reference games (see NOTES.md):
  // horizon ~44% from top, vertical FOV ~57-66 deg (wider on portrait phones), driver seat on the left, hood in the bottom ~11%
  if (S.view === 1) {
    cam.x = c.x - Math.sin(c.a) * 6.3; cam.y = c.y - Math.cos(c.a) * 6.3; cam.z = 2.7;
    cam.yaw = S.camYaw; cam.pitch = 0.12 + 0.012 * sf; cam.fov = ((cam.narrow ? 64 : 59) + 5 * sf) * DEG;
  } else if (S.view === 2) {
    // cockpit (driver's seat): left seat, eye 1.42 m, horizon ~44 % from the top, vertical FOV ~58 deg
    var rx2 = Math.cos(c.a), ry2 = -Math.sin(c.a);
    cam.x = c.x + Math.sin(c.a) * 0.18 + rx2 * -0.36;
    cam.y = c.y + Math.cos(c.a) * 0.18 + ry2 * -0.36;
    cam.z = 1.42 + Math.sin(S.t * 9.5) * 0.011 * sf;
    cam.yaw = S.camYaw + Math.sin(S.t * 3.1) * 0.0015 * sf;
    cam.pitch = 0.066 + 0.014 * sf + Math.sin(S.t * 6.1) * 0.0018 * sf + Math.sin(S.t * 17.3) * 0.0007 * sf;
    cam.fov = ((cam.narrow ? 70 : 58) + 8 * sf) * DEG;
  } else {
    var rx = Math.cos(c.a), ry = -Math.sin(c.a);
    cam.x = c.x + Math.sin(c.a) * 0.42 + rx * -0.36 + ry * 0;
    cam.y = c.y + Math.cos(c.a) * 0.42 + ry * -0.36;
    cam.z = 1.42 + Math.sin(S.t * 9.5) * 0.011 * sf;
    cam.yaw = S.camYaw + Math.sin(S.t * 3.1) * 0.0015 * sf;
    cam.pitch = 0.082 + 0.016 * sf + Math.sin(S.t * 6.1) * 0.0018 * sf + Math.sin(S.t * 17.3) * 0.0007 * sf;
    cam.fov = ((cam.narrow ? 68 : 57) + 9 * sf) * DEG;
  }
  if (S.shake > 0.002) {
    cam.x += Math.sin(S.t * 61) * 0.05 * S.shake; cam.y += Math.cos(S.t * 47) * 0.05 * S.shake;
    cam.pitch += Math.sin(S.t * 55) * 0.004 * S.shake;
  }
  cam.f = (H_ * 0.5) / Math.tan(cam.fov * 0.5);
  cam.hx = Math.sin(cam.yaw); cam.hy = Math.cos(cam.yaw);
  cam.rx = Math.cos(cam.yaw); cam.ry = -Math.sin(cam.yaw);
  var sp2 = Math.sin(cam.pitch), cp2 = Math.cos(cam.pitch);
  cam.fx = cam.hx * cp2; cam.fy = cam.hy * cp2; cam.fz = -sp2;
  cam.ux = cam.hx * sp2; cam.uy = cam.hy * sp2; cam.uz = cp2;
  cam.horizon = H_ * 0.5 - cam.f * Math.tan(cam.pitch);
  cam.DD = cam.narrow ? 215 : 430;
  cam.latK = Math.tan(cam.fov * 0.5) * (W_ / H_) * 1.06 + 0.05;   // horizontal half-FOV tangent (with margin)
  cam.fogA = cam.DD * 0.26; cam.fogB = cam.DD * 0.98;
}
function distTo(x, y) { return Math.hypot(x - cam.x, y - cam.y); }

function drawSky() {
  var sky = setDayNight();
  var hy = Math.ceil(cam.horizon);
  G.vgrad(0, 0, W_, Math.max(1, hy), sky[0], sky[2]);
  // clouds: layered soft translucent puffs with a warm sunlit side and a shaded underside, fading near the horizon
  var cl = [
    [15, 12, 150, 0.9], [58, 15, 190, 1.0], [118, 10, 120, 0.8], [176, 16, 210, 1.0],
    [238, 12, 140, 0.85], [295, 15, 200, 0.95], [340, 10, 130, 0.8]
  ];
  var lit = S.night ? '#2b3c5c' : '#fff2e0', mid = S.night ? '#1d2c48' : '#f2ddc9', shd = S.night ? '#111b2f' : '#ccb8ac';
  var al = S.night ? 0.24 : 0.17;
  function ell2(cx2, cy2, rx, ry, col, alpha) {
    var pp = [];
    for (var k = 0; k < 18; k++) { var an = k * 0.3491; var cs2 = Math.cos(an), sn2 = Math.sin(an); var ex = rx * cs2, ey = ry * sn2; if (ey < 0) { ex *= 0.9; } pp.push(cx2 + ex, cy2 + ey); }
    G.poly(pp, col, alpha);
  }
  for (var ci2 = 0; ci2 < cl.length; ci2++) {
    var az = cl[ci2][0] * DEG, el = cl[ci2][1] * DEG;
    var dx = Math.sin(az) * Math.cos(el), dy = Math.cos(az) * Math.cos(el), dz = Math.sin(el);
    var z = dx * cam.fx + dy * cam.fy + dz * cam.fz; if (z < 0.15) { continue; }
    var sx = W_ * 0.5 + (dx * cam.rx + dy * cam.ry) * cam.f / z;
    var sy = H_ * 0.5 - (dx * cam.ux + dy * cam.uy + dz * cam.uz) * cam.f / z;
    if (sx < -420 || sx > W_ + 420) { continue; }
    var r = cam.f * cl[ci2][2] / 600 * cl[ci2][3];
    // shaded underside (wide, low, cool)
    ell2(sx + r * 0.02, sy + r * 0.16, r * 1.12, r * 0.30, shd, al * 1.1);
    ell2(sx + r * 0.02, sy + r * 0.13, r * 1.00, r * 0.26, shd, al * 1.0);
    // body puffs across the cloud: mid tone then warm lit top, slightly toward the sun
    for (var pk = 0; pk < 4; pk++) {
      var u = (pk / 3 - 0.5) * 1.45, ph = 1 - Math.abs(u) * 0.8;
      var cxx = sx + u * r * 0.90, cyy = sy + r * 0.05 - ph * r * 0.09 + (hsh(ci2, pk, 301) - 0.5) * r * 0.05;
      ell2(cxx, cyy, r * 0.50 * (0.78 + 0.28 * ph), r * 0.28 * (0.82 + 0.24 * ph), mid, al * 1.15);
      ell2(cxx - r * 0.07, cyy - r * 0.09, r * 0.40 * (0.72 + 0.28 * ph), r * 0.22 * (0.78 + 0.24 * ph), lit, al * 1.25);
      if (ph > 0.5) { ell2(cxx - r * 0.03, cyy - r * 0.15, r * 0.28, r * 0.14, lit, al * 1.35); }
    }
    // warm sunlit crown
    ell2(sx - r * 0.10, sy - r * 0.20, r * 0.66, r * 0.18, lit, al * 1.1);
  }
  if (!S.night) {
    // sun glow
    var saz = SUN_AZ, sel = SUN_EL;
    var sdx = Math.sin(saz) * Math.cos(sel), sdy = Math.cos(saz) * Math.cos(sel), sdz = Math.sin(sel);
    var sz = sdx * cam.fx + sdy * cam.fy + sdz * cam.fz;
    if (sz > 0.1) {
      var ssx = W_ * 0.5 + (sdx * cam.rx + sdy * cam.ry) * cam.f / sz;
      var ssy = H_ * 0.5 - (sdx * cam.ux + sdy * cam.uy + sdz * cam.uz) * cam.f / sz;
      G.circle(ssx, ssy, cam.f * 0.32, '#ffd7a0', 0.10);
      G.circle(ssx, ssy, cam.f * 0.16, '#ffe2b8', 0.16);
      G.circle(ssx, ssy, cam.f * 0.055, '#fff3dc', 0.95);
    }
  }
}

function drawHills() {
  // distant ridge silhouettes by compass direction (approximated; 남산/남산공원 to SW, low hills north & east)
  var hy = cam.horizon;
  var hw = cam.fov * 0.5 + 0.1;
  var steps = 24, prevX = null, prevY = null, pts = [];
  // build polygon strips: for each az sample compute elevation
  var sil = [];
  for (var i = 0; i <= steps; i++) {
    var rel = -hw + (2 * hw) * i / steps;
    var az = cam.yaw + rel;
    // ridge function (radians of elevation)
    if (az < 0) { az += 6.2831853; }
    var e2 = 0.02 + 0.045 * Math.pow(Math.max(0, Math.cos(az - 3.95)), 3) + 0.032 * Math.pow(Math.max(0, Math.cos(az - 1.1)), 2) + 0.022 * Math.pow(Math.max(0, Math.cos(az - 4.95)), 4) + 0.012 * Math.sin(az * 11.0) + 0.008 * Math.sin(az * 23.0 + 1.1);
    if (e2 < 0.01) { e2 = 0.01; }
    var x = W_ * 0.5 + Math.tan(rel) * cam.f * 0.86;
    var y = hy - cam.f * Math.tan(Math.min(0.2, e2));
    sil.push([x, y]);
  }
  var col = S.night ? '#111b2c' : '#93a4b6', col2 = S.night ? '#0d1524' : '#a3b2c1';
  for (var pass = 0; pass < 2; pass++) {
    var base = pass === 0 ? 0.754 : 1.0;
    var poly = [sil[0][0], hy + 3];
    for (var j = 0; j < sil.length; j++) {
      var yy = hy - (hy - sil[j][1]) * base;
      poly.push(sil[j][0], yy);
    }
    poly.push(sil[sil.length - 1][0], hy + 3);
    G.poly(poly, pass === 0 ? col2 : col, pass === 0 ? 0.9 : 0.75);
  }
}

function drawGroundBase() {
  var hy = Math.max(0, cam.horizon);
  var gcol = S.night ? '#11151d' : '#8b9179';
  var fogc = S.night ? HAZE_N : HAZE_D;
  G.vgrad(0, hy, W_, H_ - hy, mixHex(gcol, fogc, 0.9), gcol);
}

function drawGroundLayers() {
  var i, j, DD = cam.DD;
  var cx = cam.x, cy = cam.y;
  // ---- coarse ground cells: patchy lawn greens in town, farm earth toward the rural edges ----
  var cellD = Math.min(DD, 300);
  for (i = 0; i < groundCells.length; i++) {
    var gc = groundCells[i];
    var gd = Math.hypot(gc.mx - cx, gc.my - cy);
    if (gd > cellD + 48) { continue; }
    var gq = projFlat(clipForward([gc.x, gc.y, gc.x + gc.w, gc.y, gc.x + gc.w, gc.y + gc.h, gc.x, gc.y + gc.h], 2.2) || [], -0.02);
    if (gq) { G.poly(gq, flatCol(gc.col, Math.max(0, gd - 40)), 1); }
  }
  // ---- landuse / parks / green ----
  for (i = 0; i < areas.length; i++) {
    var a = areas[i];
    var d = Math.hypot(a.x - cx, a.y - cy);
    if (d - Math.max(a.maxx - a.minx, a.maxy - a.miny) * 0.8 > DD) { continue; }
    if (a.t === 'parking') { continue; }
    if (a.t === 'ped') { continue; }
    var col;
    if (a.t === 'park') { col = '#7ea566'; } else if (a.t === 'wood') { col = '#587a4d'; } else if (a.t === 'green') { col = '#86ab6c'; }
    else if (a.t === 'pitch') { col = '#6f9a6f'; } else if (a.t === 'lu:residential') { col = '#8e987f'; }
    else if (a.t === 'lu:commercial' || a.t === 'lu:retail') { col = '#a39a8c'; } else if (a.t === 'lu:construction') { col = '#a69a86'; }
    else if (a.t === 'inst') { col = '#ada28d'; } else { col = '#9a978b'; }
    var sc = projFlat(clipForward(a.pts, 2.2) || [], 0);
    if (sc) { G.poly(sc, flatCol(col, d), 1); }
  }
  // ---- parking lots ----
  for (i = 0; i < areas.length; i++) {
    var pa = areas[i];
    if (pa.t !== 'parking') { continue; }
    var pd = Math.hypot(pa.x - cx, pa.y - cy);
    if (pd - Math.max(pa.maxx - pa.minx, pa.maxy - pa.miny) * 0.8 > DD) { continue; }
    var psc = projFlat(clipForward(pa.pts, 2.2) || [], 0);
    if (psc) { G.poly(psc, flatCol('#73757a', pd), 1); }
    // parking edge kerb line
    if (pd < 150) {
      var pedge = pa.pts.slice(); pedge.push(pa.pts[0], pa.pts[1]);
      var pel = projLine(pedge, 0.02, 150);
      if (pel) { G.line(pel, S.night ? '#3a3d42' : '#a7a59c', Math.max(1, cam.f * 0.12 / Math.max(6, pd)), 0.7); }
    }
  }
  // ---- pedestrian plazas: paved tile grid with subtle tone blocks, kerb, tactile strip, painted bus / taxi boxes ----
  for (i = 0; i < areas.length; i++) {
    var pz = areas[i];
    if (pz.t !== 'ped') { continue; }
    var pzd = Math.hypot(pz.x - cx, pz.y - cy);
    if (pzd - Math.max(pz.maxx - pz.minx, pz.maxy - pz.miny) * 0.8 > DD) { continue; }
    var pzs = projFlat(clipForward(pz.pts, 2.2) || [], 0);
    if (pzs) { G.poly(pzs, flatCol('#9c978d', pzd), 1); }
    if (!pz.tiles) { continue; }
    // 8 m tone blocks (light / mid / dark pavers)
    if (pzd < 130) {
      var ppc = pz.patches;
      for (j = 0; j < ppc.length; j++) {
        var pq = ppc[j];
        var qd2 = Math.hypot((pq[0] + pq[4]) * 0.5 - cx, (pq[1] + pq[5]) * 0.5 - cy);
        if (qd2 > 95) { continue; }
        var qsp = projFlat(clipForward([pq[0], pq[1], pq[2], pq[3], pq[4], pq[5], pq[6], pq[7]], 2.2) || [], 0.012);
        if (qsp) { G.poly(qsp, flatCol(pq[8] === 1 ? '#a7a298' : (pq[8] === 0 ? '#928d84' : '#a09b91'), qd2), 0.9); }
      }
    }
    // tactile paving strip (generic yellow braille blocks)
    for (j = 0; j < pz.tactile.length; j++) {
      var tq = pz.tactile[j];
      var tqd = Math.hypot((tq[0] + tq[4]) * 0.5 - cx, (tq[1] + tq[5]) * 0.5 - cy);
      if (tqd > 110) { continue; }
      var tqs = projFlat(clipForward(tq, 2.2) || [], 0.02);
      if (tqs) { G.poly(tqs, flatCol(S.night ? '#8a7320' : '#e0b52c', tqd), 0.92); }
    }
    // painted bus bay / taxi stand boxes (generic words painted on the paving only)
    for (j = 0; j < pz.marks.length; j++) {
      var mk = pz.marks[j];
      var mkd = Math.hypot(mk.cx - cx, mk.cy - cy);
      if (mkd > 115) { continue; }
      var hl2 = mk.L * 0.5, hw2 = mk.W * 0.5;
      var c4 = [];
      var cxs = [[-hl2, -hw2], [hl2, -hw2], [hl2, hw2], [-hl2, hw2]];
      for (var cq = 0; cq < 4; cq++) { c4.push(mk.cx + mk.tx * cxs[cq][0] + mk.nx * cxs[cq][1], mk.cy + mk.ty * cxs[cq][0] + mk.ny * cxs[cq][1]); }
      var mks = projFlat(clipForward(c4, 1.6) || [], 0.022);
      if (mks) { G.poly(mks, flatCol('#6c6f73', mkd), 0.88); }
      var edgeCol = S.night ? '#8e9098' : '#e8e6de';
      var elw = clamp(cam.f * 0.12 / Math.max(6, mkd), 1, 5);
      for (var ce = 0; ce < 4; ce++) {
        var n1 = ce, n2 = (ce + 1) % 4;
        var es = projLine3(c4[n1 * 2], c4[n1 * 2 + 1], 0.03, c4[n2 * 2], c4[n2 * 2 + 1], 0.03);
        if (es) { G.line(es, edgeCol, elw, 0.85); }
      }
      // word painted along the box (rotated to the ground, like a road marking)
      var pw2 = projPoint(mk.cx, mk.cy, 0.04), pw3 = projPoint(mk.cx + mk.tx * 3, mk.cy + mk.ty * 3, 0.04);
      if (pw2 && pw3 && mkd > 3) {
        var prot = Math.atan2(pw3[1] - pw2[1], pw3[0] - pw2[0]);
        if (prot > Math.PI / 2) { prot -= Math.PI; } else if (prot < -Math.PI / 2) { prot += Math.PI; }
        var psz = clamp(cam.f * 0.62 / Math.max(6, mkd), 4, 40);
        G.text(pw2[0], pw2[1], mk.label, psz, S.night ? '#c9ccd2' : '#f2f0e8', 1, clamp(0.95 - mkd / 160, 0.25, 0.9), 1, prot);
      }
    }
    // 2.5 m tile joints (near) and kerb outline
    var tcol = S.night ? '#3d4045' : '#7c786f';
    for (j = 0; j < pz.tiles.length; j++) {
      var tl = pz.tiles[j];
      var tmd = Math.hypot((tl[0] + tl[2]) * 0.5 - cx, (tl[1] + tl[3]) * 0.5 - cy);
      if (tmd > 62) { continue; }
      var tseg = projLine3(tl[0], tl[1], 0.02, tl[2], tl[3], 0.02);
      if (tseg) { G.line(tseg, tcol, clamp(cam.f * 0.045 / Math.max(4, tmd), 0.6, 2), 0.55); }
    }
    var kpts = pz.kerb;
    if (kpts && pzd < 150) {
      var kcol = S.night ? '#4d5056' : '#d2cec4';
      for (j = 0; j < kpts.length; j += 2) {
        var k2 = (j + 2) % kpts.length;
        var kseg = projLine3(kpts[j], kpts[j + 1], 0.03, kpts[k2], kpts[k2 + 1], 0.03);
        if (kseg) { G.line(kseg, kcol, clamp(cam.f * 0.14 / Math.max(6, pzd), 1, 6), 0.85); }
      }
    }
  }
  // ---- landmark squares (round 3): small paved patches near 온양온천장 / 어의정 (approximations) ----
  for (i = 0; i < landmarkPads.length; i++) {
    var lpd2 = landmarkPads[i], lmx = lpd2.x, lmy = lpd2.y, lhw = lpd2.hw, lhd = lpd2.hd;
    var lpdist = Math.hypot(lmx - cx, lmy - cy);
    if (lpdist > DD) { continue; }
    var lq = [lmx - lhw, lmy - lhd, lmx + lhw, lmy - lhd, lmx + lhw, lmy + lhd, lmx - lhw, lmy + lhd];
    var lqs = projFlat(clipForward(lq, 2.2) || [], 0.02);
    if (lqs) { G.poly(lqs, flatCol(lpd2.stone ? '#aba79d' : '#aca69a', lpdist), 1); }
    if (lpdist < 95) {
      var ltcol = S.night ? '#3d4045' : '#827d74';
      var lstep = lpd2.stone ? 1.6 : 2.2, lw2 = clamp(cam.f * 0.04 / Math.max(4, lpdist), 0.6, 2);
      for (var lx2 = lmx - lhw + lstep; lx2 < lmx + lhw - 0.1; lx2 += lstep) {
        var lsg1 = projLine3(lx2, lmy - lhd, 0.04, lx2, lmy + lhd, 0.04);
        if (lsg1) { G.line(lsg1, ltcol, lw2, 0.5); }
      }
      for (var ly2 = lmy - lhd + lstep; ly2 < lmy + lhd - 0.1; ly2 += lstep) {
        var lsg2 = projLine3(lmx - lhw, ly2, 0.04, lmx + lhw, ly2, 0.04);
        if (lsg2) { G.line(lsg2, ltcol, lw2, 0.5); }
      }
      var lkcol = S.night ? '#4d5056' : '#d0ccc2', lkw = clamp(cam.f * 0.12 / Math.max(6, lpdist), 1, 5);
      for (var ke2 = 0; ke2 < 8; ke2 += 2) {
        var lsg3 = projLine3(lq[ke2], lq[ke2 + 1], 0.03, lq[(ke2 + 2) % 8], lq[(ke2 + 3) % 8], 0.03);
        if (lsg3) { G.line(lsg3, lkcol, lkw, 0.85); }
      }
    }
  }
  // ---- building parcels: lawns/yards, aprons, hedges, driveways ----
  var parcelD = Math.min(DD, cam.narrow ? 180 : 290);
  for (i = 0; i < buildings.length; i++) {
    var pbd = buildings[i];
    if (pbd.f && !S.fillOn) { continue; }
    if (!pbd.parcel) { continue; }
    var pdd = Math.hypot(pbd.x - cx, pbd.y - cy);
    if (pdd - pbd.rad - 5 > parcelD) { continue; }
    var prd = Math.max(0, pdd - pbd.rad);
    var pq = projFlat(clipForward(pbd.parcel.pts, 2.2) || [], -0.012);
    if (pq) { G.poly(pq, flatCol(pbd.parcel.col, prd), 1); }
    if (pbd.parcel.hedge && pdd < 110) {
      var hpts = pbd.parcel.pts.slice(); hpts.push(pbd.parcel.pts[0], pbd.parcel.pts[1]);
      var hl = projLine(hpts, 0.02, 120);
      if (hl) { G.line(hl, flatCol('#5f7650', prd), Math.max(1, cam.f * 0.22 / Math.max(6, prd)), 0.7); }
    }
    if (pbd.drv && pdd < 150) {
      var dq = projFlat(clipForward(pbd.drv, 2.2) || [], 0.005);
      if (dq) { G.poly(dq, flatCol('#5e6063', prd), 1); }
    }
  }
  // ---- sidewalks & curbs (only near) ----
  var nearD = Math.min(DD, 170);
  for (i = 0; i < roads.length; i++) {
    var r = roads[i];
    if (!r.swPolyL) { continue; }
    var rd = Math.hypot(r.cx - cx, r.cy - cy) - r.rad * 0.6;
    if (rd > nearD) { continue; }
    var dcol = flatCol('#b5b0a5', Math.max(0, rd)), ccol = flatCol('#d8d4ca', Math.max(0, rd));
    var p1 = r.swPolyL, p2 = r.swPolyR, p3 = r.curbL, p4 = r.curbR;
    var s1 = projFlat(clipForward(p1, 1.6) || [], 0); if (s1) { G.poly(s1, dcol, 1); }
    var s2 = projFlat(clipForward(p2, 1.6) || [], 0); if (s2) { G.poly(s2, dcol, 1); }
    var s3 = projFlat(clipForward(p3, 1.6) || [], 0); if (s3) { G.poly(s3, ccol, 1); }
    var s4 = projFlat(clipForward(p4, 1.6) || [], 0); if (s4) { G.poly(s4, ccol, 1); }
  }
  // ---- roads (non-bridge), ordered by class so big roads sit on top ----
  drawRoadClass(['service', 'track', 'living_street', 'residential', 'unclassified', 'road'], false);
  drawRoadClass(['pedestrian'], false);
  drawRoadClass(['tertiary', 'tertiary_link', 'secondary_link', 'secondary', 'primary_link', 'primary', 'trunk_link', 'trunk', 'motorway_link', 'motorway'], false);
  // ---- rail: ballast + platforms in ground layer ----
  drawRailGround();
  // ---- stream water ----
  for (i = 0; i < streams.length; i++) {
    var st = streams[i];
    var sd = 0;
    var dmin = 1e9;
    for (j = 0; j < st.pts.length; j += 8) { var dd = Math.hypot(st.pts[j] - cx, st.pts[j + 1] - cy); if (dd < dmin) { dmin = dd; } }
    if (dmin > DD) { continue; }
    var wsc = projFlat(clipForward(st.poly, 2.2) || [], 0);
    if (wsc) { G.poly(wsc, flatCol('#4d82a8', dmin), 1); }
    var el1 = projLine(st.eL, 0.02), el2 = projLine(st.eR, 0.02);
    var ew = Math.max(1, cam.f * 0.4 / Math.max(8, dmin));
    if (el1) { G.line(el1, flatCol('#35617f', dmin), ew, 0.75); }
    if (el2) { G.line(el2, flatCol('#35617f', dmin), ew, 0.75); }
  }
  // ---- water polygons ----
  for (i = 0; i < areas.length; i++) {
    var wa = areas[i];
    if (wa.t !== 'water') { continue; }
    var wd = Math.hypot(wa.x - cx, wa.y - cy);
    if (wd - Math.max(wa.maxx - wa.minx, wa.maxy - wa.miny) * 0.7 > DD) { continue; }
    var scw = projFlat(clipForward(wa.pts, 2.2) || [], 0);
    if (scw) { G.poly(scw, flatCol('#4d82a8', wd), 1); }
  }
  // ---- bridge decks over water ----
  drawRoadClass(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service', 'track', 'pedestrian', 'primary_link', 'secondary_link', 'tertiary_link', 'road'], true);
  // ---- ripples on streams ----
  for (i = 0; i < ripples.length; i++) {
    var rp = ripples[i];
    var mx = (rp[0] + rp[2]) * 0.5, my = (rp[1] + rp[3]) * 0.5;
    var d2 = Math.hypot(mx - cx, my - cy);
    if (d2 > Math.min(DD, 220) || d2 < 2) { continue; }
    if (rp[4] > 0.55) { continue; }
    var a1 = projPoint(rp[0], rp[1], 0.02), a2 = projPoint(rp[2], rp[3], 0.02);
    if (a1 && a2) { G.line([a1[0], a1[1], a2[0], a2[1]], S.night ? '#2b4a6a' : '#b6d3e2', Math.max(1, cam.f * 0.09 / d2), 0.45); }
  }
  // ---- markings ----
  if (!S.mirror) { drawMarkings(); }
  // ---- night headlight cones on the road ahead ----
  if (S.night) {
    var hc = S.car, hd = Math.sin(hc.a), he = Math.cos(hc.a), hrx = Math.cos(hc.a), hry = -Math.sin(hc.a);
    for (var hs = -1; hs <= 1; hs += 2) {
      var nx0 = hc.x + hd * 1.8 + hrx * 0.65 * hs, ny0 = hc.y + he * 1.8 + hry * 0.65 * hs;
      var fx0 = hc.x + hd * 17 + hrx * 3.2 * hs, fy0 = hc.y + he * 17 + hry * 3.2 * hs;
      var fxi = hc.x + hd * 17 + hrx * 0.2 * hs, fyi = hc.y + he * 17 + hry * 0.2 * hs;
      var cone = projFlat([nx0 - hrx * 0.25, ny0 - hry * 0.25, fx0, fy0, fxi, fyi, nx0 + hrx * 0.25, ny0 + hry * 0.25], 0.02);
      if (cone) { G.poly(cone, '#ffe9b0', 0.10); }
    }
  }
}

function drawRoadClass(classes, bridge) {
  var cx = cam.x, cy = cam.y, DD = cam.DD;
  for (var i = 0; i < roads.length; i++) {
    var r = roads[i];
    if (!!r.b !== bridge) { continue; }
    if (classes.indexOf(r.c) < 0) { continue; }
    var d = Math.hypot(r.cx - cx, r.cy - cy) - r.rad;
    if (d > DD) { continue; }
    var d2 = Math.max(0, d);
    var base;
    if (bridge) { base = '#5a5b5f'; }
    else if (r.c === 'service' || r.c === 'track') { base = '#5c5d60'; }
    else if (r.c === 'pedestrian') { base = '#8f8b82'; }
    else if (r.c === 'primary' || r.c === 'secondary' || r.c === 'tertiary' || r.c === 'primary_link' || r.c === 'secondary_link' || r.c === 'tertiary_link' || r.c === 'trunk' || r.c === 'motorway') { base = r.seed < 0.5 ? '#43454a' : '#484a4f'; }
    else { base = r.seed < 0.33 ? '#4d4e52' : (r.seed < 0.66 ? '#515256' : '#4a4b50'); }
    var sc = projFlat(clipForward(r.roadPoly, 2.2) || [], 0);
    if (sc) { G.poly(sc, flatCol(base, d2), 1); }
    if (!bridge && d2 < 115 && r.wearL && r.w >= 5.6) {
      var wl = projFlat(clipForward(r.wearL, 1.8) || [], 0.004);
      if (wl) { G.poly(wl, flatCol('#787b82', d2), 0.22); }
      var wr = projFlat(clipForward(r.wearR, 1.8) || [], 0.004);
      if (wr) { G.poly(wr, flatCol('#787b82', d2), 0.22); }
    }
    if (!bridge && d2 < 190) {
      if (r.gutL) {
        var g1 = projFlat(clipForward(r.gutL, 1.6) || [], 0), g2 = projFlat(clipForward(r.gutR, 1.6) || [], 0);
        var gc = flatCol('#34363a', d2);
        if (g1) { G.poly(g1, gc, 0.5); }
        if (g2) { G.poly(g2, gc, 0.5); }
      }
      for (var pk = 0; pk < r.patches.length; pk++) {
        var pt = r.patches[pk];
        var psc = projFlat(clipForward(pt, 1.6) || [], 0.005);
        if (psc) { G.poly(psc, flatCol(pt[8] === 0 ? '#35373b' : '#565a60', d2), 0.42); }
      }
    }
    // bridge guardrails (vertical, small): skip here, drawn in vertical pass
  }
}

function drawRailGround() {
  var cx = cam.x, cy = cam.y, DD = cam.DD;
  for (var i = 0; i < railRuns.length; i++) {
    var rr = railRuns[i];
    var p = rr.p, dmin = 1e9;
    for (var j = 0; j < p.length; j += 4) { var dd = Math.hypot(p[j] - cx, p[j + 1] - cy); if (dd < dmin) { dmin = dd; } }
    if (dmin > DD) { continue; }
    // ballast
    var strip = makeStrip(p, 1.9, -1.9);
    var sc = projFlat(clipForward(strip, 2.2) || [], 0);
    if (sc) { G.poly(sc, flatCol('#726a60', dmin), 1); }
    // sleepers + two steel rails
    if (dmin < 150) {
      var slp = rr.sleepers || [];
      for (var k = 0; k < slp.length; k++) {
        var s = slp[k];
        var mx = (s[0] + s[4]) * 0.5, my = (s[1] + s[5]) * 0.5;
        var sd = Math.hypot(mx - cx, my - cy);
        if (sd > 125) { continue; }
        var q = projFlat(s, 0.02);
        if (q) { G.poly(q, flatCol(sd < 55 ? '#4c4136' : '#5b5045', sd), 1); }
      }
      if (rr.railL && rr.railR) {
        var rw = Math.max(1, cam.f * 0.10 / Math.max(4, dmin));
        var rcol = S.night ? '#70767e' : fog('#a3a8af', dmin);
        var l1 = projLine(rr.railL, 0.06, 140), l2 = projLine(rr.railR, 0.06, 140);
        if (l1) { G.line(l1, rcol, rw, 0.95); }
        if (l2) { G.line(l2, rcol, rw, 0.95); }
      }
    }
  }
  // platforms as raised pale slabs (flat top drawn in ground layer)
  for (var pi = 0; pi < platfs.length; pi++) {
    var pp = platfs[pi], pmx = 0, pmy = 0, pn = pp.length >> 1;
    for (var jj = 0; jj < pn; jj++) { pmx += pp[2 * jj]; pmy += pp[2 * jj + 1]; }
    pmx /= pn; pmy /= pn;
    var pd = Math.hypot(pmx - cx, pmy - cy);
    if (pd > DD) { continue; }
    var ps = projFlat(clipForward(pp, 1.6) || [], 0.9);
    if (ps) { G.poly(ps, flatCol('#c3bfb6', pd), 1); }
  }
}

/* ---- junction gaps for road markings ----
   Centre / edge lines are cut where a segment passes through another road's carriageway box (a little before the
   crossing road's edge), so no road's lines run across a junction entry or across another road's mouth. ---- */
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

function drawMarkings() {
  if (S.mirror) { return; }
  var cx = cam.x, cy = cam.y, i, j;
  var nearM = cam.narrow ? 95 : 150;
  for (i = 0; i < roads.length; i++) {
    var r = roads[i];
    var d = Math.hypot(r.cx - cx, r.cy - cy) - r.rad;
    if (d > nearM) { continue; }
    var d2 = Math.max(1, d);
    var f = cam.f;
    var pts = r.pts, n = pts.length >> 1;
    // edges (split into runs at junction gaps)
    if (r.c !== 'service' && r.c !== 'track' && r.c !== 'pedestrian' && !r.b) {
      var wpx = clamp(f * 0.16 / Math.max(8, d2), 0.6, 4.5);
      var ecol = S.night ? '#7a7d84' : '#dcdad2';
      var runL = edgeRuns(r, 1), runR = edgeRuns(r, -1);
      for (var ert = 0; ert < runL.length; ert++) { var eL = projLine(runL[ert], 0, nearM); if (eL) { G.line(eL, ecol, wpx, 0.75); } }
      for (var eru = 0; eru < runR.length; eru++) { var eR = projLine(runR[eru], 0, nearM); if (eR) { G.line(eR, ecol, wpx, 0.75); } }
    }
    // sidewalk paving seams (short strokes across each sidewalk at every road node)
    if (r.sw > 0.3 && d < 72) {
      var sn = pts.length >> 1;
      for (j = 0; j < sn; j++) {
        var spx = pts[2 * j], spy = pts[2 * j + 1];
        if (Math.hypot(spx - cx, spy - cy) > 72) { continue; }
        var sj0 = j > 0 ? j - 1 : j, sj1 = j < sn - 1 ? j + 1 : j;
        var stx = pts[2 * sj1] - pts[2 * sj0], sty = pts[2 * sj1 + 1] - pts[2 * sj0 + 1], sl = Math.hypot(stx, sty) || 1;
        stx /= sl; sty /= sl;
        for (var sgn2 = -1; sgn2 <= 1; sgn2 += 2) {
          var s1a = projPoint(spx - sty * (r.w / 2 + 0.36) * sgn2, spy + stx * (r.w / 2 + 0.36) * sgn2, 0.02);
          var s2a = projPoint(spx - sty * (r.w / 2 + r.sw) * sgn2, spy + stx * (r.w / 2 + r.sw) * sgn2, 0.02);
          if (s1a && s2a) { G.line([s1a[0], s1a[1], s2a[0], s2a[1]], S.night ? '#33363b' : '#9d988d', Math.max(1, f * 0.05 / s1a[2]), 0.55); }
        }
      }
    }
    // centre / lane lines
    if (r.w >= 5.6 && r.c !== 'pedestrian' && r.c !== 'service' && r.c !== 'track' && !r.b) {
      var lanes = Math.max(1, Math.round((r.w - (r.o ? 0.8 : 1.4)) / 3.2));
      var gapsM = roadGaps(r);
      // walk segments, dashes
      for (j = 0; j < n - 1; j++) {
        var x1 = pts[2 * j], y1 = pts[2 * j + 1], x2 = pts[2 * j + 2], y2 = pts[2 * j + 3];
        var segMx = (x1 + x2) / 2, segMy = (y1 + y2) / 2;
        var sd = Math.hypot(segMx - cx, segMy - cy);
        if (sd > nearM) { continue; }
        var dx = x2 - x1, dy = y2 - y1, dl = Math.hypot(dx, dy); if (dl < 0.5) { continue; }
        if (r.skipC && r.skipC[j]) { continue; }
        var tx = dx / dl, ty = dy / dl;
        var wx = clamp(f * 0.17 / Math.max(6, sd), 0.7, 5);
        segVisible(gapsM[j], (function (x1, y1, dx, dy, tx, ty, wx, r, lanes, j, dl) {
          return function (ta, tb) {
            var ax = x1 + dx * ta, ay = y1 + dy * ta, bx = x1 + dx * tb, by = y1 + dy * tb;
            if (!r.o) {
              // yellow centre line (double solid in Korea): draw two close lines
              var off1 = 0.12;
              for (var sgn = -1; sgn <= 1; sgn += 2) {
                var ox = -ty * off1 * sgn, oy = tx * off1 * sgn;
                var q1 = projPoint(ax + ox, ay + oy, 0.02), q2 = projPoint(bx + ox, by + oy, 0.02);
                if (q1 && q2) { G.line([q1[0], q1[1], q2[0], q2[1]], S.night ? '#8a7320' : '#e3b62f', wx * 0.8, 0.85); }
              }
            } else if (lanes >= 2) {
              for (var ln = 1; ln < lanes; ln++) {
                var off = -r.w / 2 + ln * r.w / lanes;
                var p1 = projPoint(ax - ty * off, ay + tx * off, 0), p2 = projPoint(bx - ty * off, by + tx * off, 0);
                if (!p1 || !p2) { continue; }
                // dashed: draw 3m dash / 5m gap pattern by parity of segment index
                if ((j % 2) === 0 || dl > 14) {
                  G.line([p1[0], p1[1], p2[0], p2[1]], S.night ? '#777a82' : '#d9d7cf', wx * 0.8, 0.7);
                }
              }
            }
          };
        })(x1, y1, dx, dy, tx, ty, wx, r, lanes, j, dl));
      }
    }
  }
  // road name text on surface: small and faint, only at junction entries in one lane
  for (i = 0; i < roadLabels.length; i++) {
    var rl = roadLabels[i];
    var dd = Math.hypot(rl.x - cx, rl.y - cy);
    if (dd > 50 || dd < 4) { continue; }
    var p0 = projPoint(rl.x, rl.y, 0.02); if (!p0) { continue; }
    var p1b = projPoint(rl.x + rl.tx * 3, rl.y + rl.ty * 3, 0.02); if (!p1b) { continue; }
    var rot = Math.atan2(p1b[1] - p0[1], p1b[0] - p0[0]);
    if (rot > Math.PI / 2) { rot -= Math.PI; } else if (rot < -Math.PI / 2) { rot += Math.PI; }
    var size = clamp(cam.f * 0.40 / dd, 5, 13);
    var al = clamp(0.50 - dd / 120, 0.10, 0.30);
    G.text(p0[0], p0[1], rl.n, size, S.night ? '#9aa0aa' : '#eceae2', 1, al, 0, rot);
  }
  // crosswalks + stop lines
  for (i = 0; i < M.crossings.length; i++) {
    var cr = M.crossings[i];
    var cd = Math.hypot(cr[0] - cx, cr[1] - cy);
    if (cd > 85) { continue; }
    var nb = nearestSeg(cr[0], cr[1], 1);
    if (!nb || nb.d > 16) { continue; }
    var tx = nb.tx, ty = nb.ty, nx = ty, ny = -tx; // across road
    var w = Math.min(nb.s.w, 22);
    // bars: long axis along road travel (4m), bars side by side across road
    var barLen = 4.0, barW = 0.5, pitch = 1.0;
    var nbars = Math.max(2, Math.floor((w - 0.8) / pitch));
    var startU = -(nbars * pitch - (pitch - barW)) / 2;
    var colX = nb.qx, colY = nb.qy;
    var bcol = S.night ? '#8e9098' : '#e8e6de';
    for (j = 0; j < nbars; j++) {
      var u0 = startU + j * pitch, u1 = u0 + barW;
      var ax = colX + tx * (-barLen / 2) + nx * u0, ay = colY + ty * (-barLen / 2) + ny * u0;
      var bx = colX + tx * (-barLen / 2) + nx * u1, by = colY + ty * (-barLen / 2) + ny * u1;
      var cxx = colX + tx * (barLen / 2) + nx * u1, cyy = colY + ty * (barLen / 2) + ny * u1;
      var dxx = colX + tx * (barLen / 2) + nx * u0, dyy = colY + ty * (barLen / 2) + ny * u0;
      var poly = projFlat(clipForward([ax, ay, bx, by, cxx, cyy, dxx, dyy], 1.2) || [], 0);
      if (poly) { G.poly(poly, bcol, 0.8); }
    }
    if (cr[2]) {
      // stop lines both sides
      var slOff = 4.0 + 1.3;
      for (var side = -1; side <= 1; side += 2) {
        var px0 = colX + tx * slOff * side + nx * (-w / 2), py0 = colY + ty * slOff * side + ny * (-w / 2);
        var px1 = colX + tx * slOff * side + nx * (w / 2), py1 = colY + ty * slOff * side + ny * (w / 2);
        var pxa = colX + tx * (slOff - 0.45) * side + nx * (-w / 2), pya = colY + ty * (slOff - 0.45) * side + ny * (-w / 2);
        var pxb = colX + tx * (slOff - 0.45) * side + nx * (w / 2), pyb = colY + ty * (slOff - 0.45) * side + ny * (w / 2);
        var sp = projFlat(clipForward([px0, py0, px1, py1, pxb, pyb, pxa, pya], 1.2) || [], 0);
        if (sp) { G.poly(sp, bcol, 0.85); }
      }
    }
  }
  // manholes (deterministic along roads)
  for (i = 0; i < roads.length; i++) {
    var rm = roads[i];
    if (rm.c === 'service' || rm.c === 'track') { continue; }
    var rmd = Math.hypot(rm.cx - cx, rm.cy - cy) - rm.rad;
    if (rmd > Math.min(nearM, 70)) { continue; }
    var mp = rm.pts, mn = mp.length >> 1;
    for (j = 0; j < mn - 1; j += 2) {
      var mh = hsh(mp[2 * j], mp[2 * j + 1], 71);
      if (mh > 0.55) { continue; }
      var mx1 = mp[2 * j], my1 = mp[2 * j + 1], mx2 = mp[2 * j + 2], my2 = mp[2 * j + 3];
      if (Math.hypot(mx1 - cx, my1 - cy) > 60) { continue; }
      var offM = (mh - 0.27) * rm.w * 0.6;
      var ddx = mx2 - mx1, ddy = my2 - my1, ddl = Math.hypot(ddx, ddy) || 1;
      var mcx = mx1 - ddy / ddl * offM, mcy = my1 + ddx / ddl * offM;
      var pm = projPoint(mcx, mcy, 0.01);
      if (pm) { G.circle(pm[0], pm[1], Math.max(1, cam.f * 0.27 / pm[2]), S.night ? '#26282c' : '#3f4145', 0.55); }
    }
  }
  // kerb drain grates (near only)
  for (i = 0; i < drains.length; i++) {
    var dr = drains[i];
    if (dr.x < cx - 44 || dr.x > cx + 44 || dr.y < cy - 44 || dr.y > cy + 44) { continue; }
    var ddr = Math.hypot(dr.x - cx, dr.y - cy);
    if (ddr > 42) { continue; }
    var dtx = dr.tx, dty = dr.ty, dnx = -dty, dny = dtx, dhw = 0.36, dhd = 0.19;
    var dq = projFlat(clipForward([dr.x - dtx * dhw - dnx * dhd, dr.y - dty * dhw - dny * dhd, dr.x + dtx * dhw - dnx * dhd, dr.y + dty * dhw - dny * dhd, dr.x + dtx * dhw + dnx * dhd, dr.y + dty * dhw + dny * dhd, dr.x - dtx * dhw + dnx * dhd, dr.y - dty * dhw + dny * dhd], 1.2) || [], 0.012);
    if (dq) { G.poly(dq, S.night ? '#16191e' : '#23262b', 0.88); }
  }
}
function edgePts(r, side) {
  // offset polyline for road edges (cached lazily on road)
  var key = side > 0 ? '_eL' : '_eR';
  if (!r[key]) { r[key] = makeStrip(r.pts, 0, 0); /* placeholder replaced below */ r[key] = offsetLine(r.pts, side * (r.w / 2 - 0.27)); }
  return r[key];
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

/* ---- shadows ---- */
function drawShadows() {
  var cx = cam.x, cy = cam.y, DD = cam.DD, i;
  var scol = S.night ? '#05080f' : '#1b2436', sa = S.night ? 0.3 : 0.26;
  for (i = 0; i < buildings.length; i++) {
    var b = buildings[i];
    if (b.f && !S.fillOn) { continue; }
    var d = Math.hypot(b.x - cx, b.y - cy);
    if (d - b.rad - b.h > DD) { continue; }
    var sc = projFlat(clipForward(b.sh, 1.6) || [], 0);
    if (sc) { G.poly(sc, scol, sa * clamp(1.15 - d / DD, 0.2, 1)); }
  }
}

/* ---- verticals ---- */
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
function pedPt(p, lat, z) { return projPoint(p.x + cam.rx * lat, p.y + cam.ry * lat, z); }
function pedCol(hex, nd, dist) {
  // like shade(), with a small night lift so walkers stay readable under the street lamps
  var c = shade(hex, nd, dist);
  if (!S.night) { return c; }
  var key = 'pn' + c, v = shadeCache[key];
  if (!v) { v = mixHex(c, '#7d89a2', 0.27); shadeCache[key] = v; }
  return v;
}
function drawPedestrian(p, dist) {
  // the car overlaps this person: skip the figure for this frame instead of drawing an overlap
  var dx = p.x - S.car.x, dy = p.y - S.car.y;
  if (dx > -3 && dx < 3 && dy > -3 && dy < 3) {
    var cs0 = Math.cos(S.car.a), sn0 = Math.sin(S.car.a);
    var fwd = dx * sn0 + dy * cs0, rgt = dx * cs0 - dy * sn0;
    if (Math.abs(fwd) < CAR_HL + 0.36 && Math.abs(rgt) < CAR_HW + 0.30) { return; }
  }
  if (dist < 1.15) { return; }
  var base = projPoint(p.x, p.y, 0), top = projPoint(p.x, p.y, p.h);
  if (!base || !top) { return; }
  var hpx = base[1] - top[1];
  if (hpx < 2.4) { return; }
  p._f = pedFrameNo; pedDrawn++;
  var fade = clamp((PED_DD - dist) / 24, 0, 1);
  var wpx = cam.f / Math.max(2, dist), f = p.h / PED_H, sw = Math.sin(p.ph);
  var bob = (0.012 + 0.012 * Math.abs(sw)) * f;
  if (dist <= PED_FULL && hpx >= 9) {
    // ground shadow (only near)
    if (dist < 62) {
      var sc0 = projPoint(p.x - SUNX * p.h * 0.55 / SH_TAN, p.y - SUNY * p.h * 0.55 / SH_TAN, 0.02);
      if (sc0) {
        var rx0 = wpx * 0.30, ry0 = rx0 * 0.42, shp = [];
        for (var k = 0; k < 8; k++) { var an = k * 0.7854; shp.push(sc0[0] + Math.cos(an) * rx0, sc0[1] + Math.sin(an) * ry0); }
        G.poly(shp, '#141b29', (S.night ? 0.12 : 0.20) * fade);
      }
    }
    // legs: two-phase walk cycle (one leg swings forward while the other trails, with a small heel lift)
    for (var l = 0; l < 2; l++) {
      var sd = l === 0 ? -1 : 1, sgn = l === 0 ? 1 : -1;
      var swing = sw * 0.17 * f * sgn;
      var hix = sd * 0.075, fcx = hix + swing;
      var lift = Math.max(0, -sw * sgn) * 0.055 * f;
      var hipA = pedPt(p, hix - 0.052, 0.86 + bob), hipB = pedPt(p, hix + 0.052, 0.86 + bob);
      var ftB = pedPt(p, fcx + 0.040, lift), ftA = pedPt(p, fcx - 0.040, lift);
      if (hipA && hipB && ftA && ftB) {
        G.poly([hipA[0], hipA[1], hipB[0], hipB[1], ftB[0], ftB[1], ftA[0], ftA[1]], pedCol(p.pants, sw * sgn > 0 ? 0.70 : 0.46, dist), fade);
      }
    }
    // coat / torso
    var tzs = [0.86, 1.04, 1.39, 1.46], tls = [0.155, 0.15, 0.21, 0.075], jp = [];
    for (var ti = 0; ti < 4; ti++) { var a1 = pedPt(p, -tls[ti], tzs[ti] + bob); if (a1) { jp.push(a1[0], a1[1]); } }
    for (var tj = 3; tj >= 0; tj--) { var a2 = pedPt(p, tls[tj], tzs[tj] + bob); if (a2) { jp.push(a2[0], a2[1]); } }
    if (jp.length >= 8) { G.poly(jp, pedCol(p.jacket, 0.58, dist), fade); }
    // arms swinging opposite to the legs
    if (dist < 58) {
      var aw = Math.max(1.2, wpx * 0.082), acol = pedCol(p.jacket, 0.40, dist);
      for (var ar = 0; ar < 2; ar++) {
        var asd = ar === 0 ? -1 : 1;
        var ash = pedPt(p, asd * 0.205, 1.37 + bob);
        var ahd = pedPt(p, asd * 0.235 + asd * sw * 0.13 * f, 0.92 + bob);
        if (ash && ahd) { G.line([ash[0], ash[1], ahd[0], ahd[1]], acol, aw, fade); }
      }
    }
    // bag
    if (p.bag && dist < 48) {
      var bs = p.bag * 0.31;
      var b1 = pedPt(p, bs - 0.065, 0.64), b2 = pedPt(p, bs + 0.065, 0.64), b3 = pedPt(p, bs + 0.065, 0.90), b4 = pedPt(p, bs - 0.065, 0.90);
      if (b1 && b2 && b3 && b4) { G.poly([b1[0], b1[1], b2[0], b2[1], b3[0], b3[1], b4[0], b4[1]], pedCol(p.bagCol, 0.42, dist), fade); }
    }
    // hair + face
    var hc = pedPt(p, 0, 1.583 + bob), fc = pedPt(p, 0, 1.540 + bob);
    if (hc) { G.circle(hc[0], hc[1], Math.max(1.1, wpx * 0.106 * f), pedCol(p.hair, 0.40, dist), fade); }
    if (fc) { G.circle(fc[0], fc[1], Math.max(0.9, wpx * 0.088 * f), pedCol(p.skin, 0.62, dist), fade); }
    return;
  }
  // simplified distant figure (beyond ~80 m, or too small on screen for detail)
  var cx0 = base[0], topY = top[1], by = base[1], sw2 = hpx * 0.118, lw2 = hpx * 0.086;
  if (dist > 130 || hpx < 6) {
    G.poly([cx0 - sw2, topY + hpx * 0.16, cx0 + sw2, topY + hpx * 0.16, cx0 + lw2, by, cx0 - lw2, by], pedCol(p.jacket, 0.55, dist), fade);
    G.circle(cx0, topY + hpx * 0.09, Math.max(1.0, hpx * 0.068), pedCol(p.farHead, 0.5, dist), fade);
    return;
  }
  G.poly([cx0 - lw2, topY + hpx * 0.50, cx0 + lw2, topY + hpx * 0.50, cx0 + lw2 * 0.75, by, cx0 - lw2 * 0.75, by], pedCol(p.pants, 0.5, dist), fade);
  G.poly([cx0 - sw2, topY + hpx * 0.14, cx0 + sw2, topY + hpx * 0.14, cx0 + lw2, topY + hpx * 0.53, cx0 - lw2, topY + hpx * 0.53], pedCol(p.jacket, 0.56, dist), fade);
  G.circle(cx0, topY + hpx * 0.09, Math.max(1.1, hpx * 0.065), pedCol(p.farHead, 0.5, dist), fade);
}

function collectAndDrawVertical() {
  items.length = 0;
  var cx = cam.x, cy = cam.y, DD = cam.DD, i, d;
  // buildings
  for (i = 0; i < buildings.length; i++) {
    var b = buildings[i];
    if (b.f && !S.fillOn) { continue; }
    d = Math.hypot(b.x - cx, b.y - cy);
    if (d - b.rad - b.h > DD) { continue; }
    // behind camera test: dot((b - cam), heading) < -b.rad → skip
    if ((b.x - cx) * cam.hx + (b.y - cy) * cam.hy < -b.rad - 4) { continue; }
    items.push([d + b.rad * 0.5, 0, i]);
  }
  // trees
  for (i = 0; i < trees.length; i++) {
    var t = trees[i]; d = Math.hypot(t.x - cx, t.y - cy);
    if (d > DD || d < 4.5) { continue; }
    if ((t.x - cx) * cam.hx + (t.y - cy) * cam.hy < -3) { continue; }
    items.push([d + 2, 1, i]);
  }
  // poles + wires (wires drawn with the pole)
  for (i = 0; i < poles.length; i++) {
    var p = poles[i]; d = Math.hypot(p.x - cx, p.y - cy);
    if (d > DD || d < 1) { continue; }
    if ((p.x - cx) * cam.hx + (p.y - cy) * cam.hy < -2) { continue; }
    items.push([d, 2, i]);
  }
  // lamps
  for (i = 0; i < lampsF.length; i++) {
    var l = lampsF[i]; d = Math.hypot(l.x - cx, l.y - cy);
    if (d > DD || d < 1) { continue; }
    if ((l.x - cx) * cam.hx + (l.y - cy) * cam.hy < -2) { continue; }
    items.push([d, 3, i]);
  }
  // signals
  for (i = 0; i < sigF.length; i++) {
    var sg = sigF[i]; d = Math.hypot(sg.x - cx, sg.y - cy);
    if (d > DD || d < 1) { continue; }
    if ((sg.x - cx) * cam.hx + (sg.y - cy) * cam.hy < -2) { continue; }
    items.push([d, 4, i]);
  }
  // bus stops
  for (i = 0; i < busF.length; i++) {
    var bs = busF[i]; d = Math.hypot(bs.x - cx, bs.y - cy);
    if (d > 130 || d < 1) { continue; }
    if ((bs.x - cx) * cam.hx + (bs.y - cy) * cam.hy < -2) { continue; }
    items.push([d, 5, i]);
  }
  // parked cars (near only: at 170 m and beyond they are a few fogged pixels; dropping them trims the op peak)
  for (i = 0; i < parked.length; i++) {
    var pc = parked[i]; d = Math.hypot(pc.x - cx, pc.y - cy);
    if (d > Math.min(DD, 170) || d < 1) { continue; }
    if ((pc.x - cx) * cam.hx + (pc.y - cy) * cam.hy < -3) { continue; }
    items.push([d, 6, i]);
  }
  // guardrails (bridge roads)
  for (i = 0; i < guards.length; i++) {
    var gr = guards[i]; d = Math.hypot(gr.cx - cx, gr.cy - cy) - gr.rad;
    if (d > 150) { continue; }
    items.push([Math.max(0, d), 7, i]);
  }
  // neighbourhood walls
  for (i = 0; i < walls.length; i++) {
    var wl = walls[i];
    if (wl.f && !S.fillOn) { continue; }
    var wmx = (wl.x1 + wl.x2) * 0.5, wmy = (wl.y1 + wl.y2) * 0.5;
    d = Math.hypot(wmx - cx, wmy - cy);
    if (d > 125) { continue; }
    if ((wmx - cx) * cam.hx + (wmy - cy) * cam.hy < -4) { continue; }
    items.push([d, 10, i]);
  }
  // pedestrian guard fences
  for (i = 0; i < fences.length; i++) {
    var fn = fences[i];
    var fmx = (fn.x1 + fn.x2) * 0.5, fmy = (fn.y1 + fn.y2) * 0.5;
    d = Math.hypot(fmx - cx, fmy - cy);
    if (d > 105) { continue; }
    if ((fmx - cx) * cam.hx + (fmy - cy) * cam.hy < -4) { continue; }
    items.push([d, 11, i]);
  }
  // bollards
  for (i = 0; i < bollards.length; i++) {
    var bo = bollards[i]; d = Math.hypot(bo.x - cx, bo.y - cy);
    if (d > 70 || d < 1) { continue; }
    if ((bo.x - cx) * cam.hx + (bo.y - cy) * cam.hy < -1) { continue; }
    items.push([d, 12, i]);
  }
  // plaza benches and planters
  for (i = 0; i < plazaProps.length; i++) {
    var ppz = plazaProps[i]; d = Math.hypot(ppz.x - cx, ppz.y - cy);
    if (d > 110 || d < 1) { continue; }
    if ((ppz.x - cx) * cam.hx + (ppz.y - cy) * cam.hy < -2) { continue; }
    items.push([d, 13, i]);
  }
  // pedestrians (round 5): only those within the pedestrian draw distance (and the night subset after dark)
  if (!S.mirror) for (i = 0; i < pedestrians.length; i++) {
    var ped = pedestrians[i];
    if (S.night && !ped.night) { continue; }
    d = Math.hypot(ped.x - cx, ped.y - cy);
    if (d > PED_DD || d < 1.0) { continue; }
    var pfwd = (ped.x - cx) * cam.hx + (ped.y - cy) * cam.hy;
    if (pfwd < -1.5) { continue; }
    var plat = (ped.x - cx) * cam.rx + (ped.y - cy) * cam.ry;
    if (Math.abs(plat) > (Math.max(0, pfwd) + 2.5) * cam.latK + 1.4) { continue; }
    items.push([d, 16, i]);
  }
  /* moving traffic */
  for (i = 0; i < traffic.length; i++) {
    var tcar = traffic[i]; d = Math.hypot(tcar.x - cx, tcar.y - cy);
    if (d > DD) { continue; }
    if ((tcar.x - cx) * cam.hx + (tcar.y - cy) * cam.hy < -4.4) { continue; }
    items.push([d, 14, i]);
  }
  // landmark structures (station canopies / porch, generic gate, pavilion)
  for (i = 0; i < landmarkStructs.length; i++) {
    var lmst = landmarkStructs[i]; d = Math.hypot(lmst.x - cx, lmst.y - cy);
    var lmLim = (lmst.type === 'canopy' || lmst.type === 'porch') ? 320 : 150;
    if (d > lmLim) { continue; }
    if ((lmst.x - cx) * cam.hx + (lmst.y - cy) * cam.hy < -(lmst.hl || 4) - 5) { continue; }
    items.push([d, 15, i]);
  }
  // street signs: road-name plates, speed limits, landmark plates (round 6)
  if (!S.mirror) for (i = 0; i < roadSigns.length; i++) {
    var rsg2 = roadSigns[i]; d = Math.hypot(rsg2.x - cx, rsg2.y - cy);
    if (d > 78 || d < 1.5) { continue; }
    if ((rsg2.x - cx) * cam.hx + (rsg2.y - cy) * cam.hy < -1) { continue; }
    items.push([d, 17, i]);
  }
  if (!S.mirror) for (i = 0; i < speedSigns.length; i++) {
    var spg = speedSigns[i]; d = Math.hypot(spg.x - cx, spg.y - cy);
    if (d > 68 || d < 1.5) { continue; }
    if ((spg.x - cx) * cam.hx + (spg.y - cy) * cam.hy < -1) { continue; }
    items.push([d, 18, i]);
  }
  if (!S.mirror) for (i = 0; i < landmarkSigns.length; i++) {
    var lmg = landmarkSigns[i]; d = Math.hypot(lmg.x - cx, lmg.y - cy);
    if (d > 80 || d < 1.5) { continue; }
    if ((lmg.x - cx) * cam.hx + (lmg.y - cy) * cam.hy < -1) { continue; }
    items.push([d, 19, i]);
  }
  if (!S.mirror) for (i = 0; i < arches.length; i++) {
    var ar2 = arches[i]; d = Math.hypot(ar2.x - cx, ar2.y - cy);
    if (d > 130) { continue; }
    if ((ar2.x - cx) * cam.hx + (ar2.y - cy) * cam.hy < -4) { continue; }
    items.push([d, 21, i]);
  }
  // occasional commuter train on the railway (3 cars); drawn only when the line is in view
  if (!S.mirror && train.active && train.run) {
    for (var tci = 0; tci < 3; tci++) {
      var ts = train.s - tci * 19.6 * train.dir;
      if (ts < 0 || ts > train.total) { continue; }
      var tq = trainAt(ts);
      var tdx2 = tq[0] - cx, tdy2 = tq[1] - cy; d = Math.hypot(tdx2, tdy2);
      if (d > 300) { continue; }
      if (tdx2 * cam.hx + tdy2 * cam.hy < -16) { continue; }
      items.push([d, 20, tci]);
    }
  }
  // player car in chase view
  if (S.view === 1 && !S.mirror) { items.push([2, 8, 0]); }
  // POI labels near
  var poisNear = [];
  if (!S.mirror) for (i = 0; i < pois.length; i++) {
    var po = pois[i]; d = Math.hypot(po.x - cx, po.y - cy);
    if (d < 85) { poisNear.push([d, i]); }
  }
  poisNear.sort(function (a, b2) { return a[0] - b2[0]; });
  for (i = 0; i < poisNear.length && i < 10; i++) { items.push([poisNear[i][0], 9, poisNear[i][1]]); }

  items.sort(function (a, b2) { return b2[0] - a[0]; });
  for (i = 0; i < items.length; i++) {
    var it = items[i];
    switch (it[1]) {
      case 0: drawBuilding(buildings[it[2]], it[0]); break;
      case 1: drawTree(trees[it[2]], it[0]); break;
      case 2: drawPole(poles[it[2]], it[0]); break;
      case 3: drawLamp(lampsF[it[2]], it[0]); break;
      case 4: drawSignal(sigF[it[2]], it[0]); break;
      case 5: drawBusStop(busF[it[2]], it[0]); break;
      case 6: drawCarBox(parked[it[2]].x, parked[it[2]].y, parked[it[2]].a, CARC[parked[it[2]].c], it[0]); break;
      case 7: drawGuard(guards[it[2]], it[0]); break;
      case 8: drawCarBox(S.car.x, S.car.y, S.car.a, '#eef0f2', 3.0); break;
      case 9: drawPoiLabel(pois[it[2]], it[0]); break;
      case 10: drawWall(walls[it[2]], it[0]); break;
      case 11: drawFence(fences[it[2]], it[0]); break;
      case 12: drawBollard(bollards[it[2]], it[0]); break;
      case 13: drawPlazaProp(plazaProps[it[2]], it[0]); break;
      case 14: drawTrafficCar(traffic[it[2]], it[0]); break;
      case 15: drawLandmarkStruct(landmarkStructs[it[2]], it[0]); break;
      case 16: drawPedestrian(pedestrians[it[2]], it[0]); break;
      case 17: drawRoadSign(roadSigns[it[2]], it[0]); break;
      case 18: drawSpeedSign(speedSigns[it[2]], it[0]); break;
      case 19: drawLandmarkSign(landmarkSigns[it[2]], it[0]); break;
      case 20: drawTrainCar(train.s - it[2] * 19.6 * train.dir, it[0]); break;
      case 21: drawArch(arches[it[2]], it[0]); break;
    }
  }
  // The station's name sign goes after all nearby structures (its platform canopies and porch are separate items),
  // so canopy diagonals never cut across the letters.
  if (!S.mirror && stationB && stationB.sign && (!stationB.f || S.fillOn)) {
    var stD = Math.hypot(stationB.x - cx, stationB.y - cy);
    if (stD < 280) { drawBuildingSign(stationB, stD); }
  }
}

function drawBuilding(b, dist) {
  var p = b.pts, n = p.length >> 1, h = b.h, ccw = b.ccw;
  var wallHex = WALLC[b.pal];
  // approximate infill houses use simple windows; approximate apartment slabs (pal 12) get the full balcony facade
  var aptFill = b.f && b.pal === 12;
  var near = (!b.f || aptFill) && dist < (cam.narrow ? 110 : 170);
  var detail = (!b.f || aptFill) && dist < (cam.narrow ? 80 : 100);
  var sunUp = SUNZ;
  // walls
  for (var i = 0; i < n; i++) {
    var j = (i + 1) % n;
    var ax = p[2 * i], ay = p[2 * i + 1], bx = p[2 * j], by = p[2 * j + 1];
    var ex = bx - ax, ey = by - ay, len = Math.hypot(ex, ey);
    if (len < 0.8) { continue; }
    var nx = ccw ? ey / len : -ey / len, ny = ccw ? -ex / len : ex / len;
    var mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
    var toCam = nx * (cam.x - mx) + ny * (cam.y - my);
    if (toCam <= 0) { continue; }
    var nds = nx * SUNX + ny * SUNY;
    var wcol = shade(wallHex, nds, dist);
    var uxE = ex / len, uyE = ey / len;
    // long faces are cut into <= VSEG (6 m) pieces before projection, so every piece (the wall and each layer on it)
    // is near-clipped on its own instead of one huge quad stretching past the camera
    var nch = (dist > len * 1.6 + 12) ? 1 : segCount(len);   // LOD: far faces need no near-plane chunking
    if (nch > 1 && len / nch > subStats.maxChunk) { subStats.maxChunk = len / nch; }
    if (len > VSEG && nch > 1) { subStats.bldChunks += nch; }
    var chunksU = [];
    for (var chi = 0; chi < nch; chi++) {
      var uA = chi * len / nch, uB = (chi + 1) * len / nch;
      var cax = ax + uxE * uA, cay = ay + uyE * uA, cbx = ax + uxE * uB, cby = ay + uyE * uB;
      if (ptSegDist(cam.x, cam.y, cax, cay, cbx, cby) < VSKIP) { continue; }
      var cs = clipSegFwd(cax, cay, cbx, cby, VFWD);
      if (!cs) { continue; }
      var cu0 = (cs[0] - ax) * uxE + (cs[1] - ay) * uyE, cu1 = (cs[2] - ax) * uxE + (cs[3] - ay) * uyE;
      if (cu1 - cu0 < 0.02) { continue; }
      chunksU.push([cu0, cu1]);
    }
    if (!chunksU.length) { continue; }
    // one layer of this wall face between z0 and z1, with extra offsets (bottom / top) from the wall plane
    var eq = function (u0, u1, z0, z1, bxo, byo, txo, tyo) {
      var p0x = ax + uxE * u0, p0y = ay + uyE * u0, p1x = ax + uxE * u1, p1y = ay + uyE * u1;
      return proj3([p0x + bxo, p0y + byo, z0, p1x + bxo, p1y + byo, z0, p1x + txo, p1y + tyo, z1, p0x + txo, p0y + tyo, z1]);
    };
    var eqDraw = function (col, alpha, z0, z1, bxo, byo, txo, tyo, uMin, uMax) {
      for (var q = 0; q < chunksU.length; q++) {
        var a = chunksU[q][0], b = chunksU[q][1];
        if (uMin !== undefined && uMax !== undefined) { if (a < uMin) { a = uMin; } if (b > uMax) { b = uMax; } if (b - a < 0.05) { continue; } }
        var b2 = b + 0.04; if (b2 > len) { b2 = len; }   // tiny overlap hides antialiasing seams between pieces
        var pl = eq(a, b2, z0, z1, bxo, byo, txo, tyo);
        if (pl) { G.poly(pl, col, alpha); }
      }
    };
    // main wall: one quad per <=6 m chunk with a small per-chunk tone shift (brick / render / tile read)
    for (var qc = 0; qc < chunksU.length; qc++) {
      var qa = chunksU[qc][0], qb = chunksU[qc][1] + 0.04; if (qb > len) { qb = len; }
      var qpl = eq(qa, qb, 0, h, 0, 0, 0, 0);
      if (qpl) {
        var qcol = (chunksU.length === 1) ? wcol : fog(mixHex(wcol, (qc % 2) ? '#ffffff' : '#141414', 0.015 + 0.045 * hsh(b.seed * 17.3, qc * 2.7, 41)), dist);
        G.poly(qpl, qcol, 1);
      }
    }
    // detail layers for near buildings
    if (detail && len > 3) {
      // base strip (darker granite plinth) and grime right above it
      eqDraw(shade('#86817a', nds, dist), 1, 0, 0.75, 0, 0, 0, 0);
      eqDraw('#6e675c', 0.22, 0.75, 1.7, 0, 0, 0, 0);
      // brick or tile lower band on some buildings
      if (!b.house && b.floors >= 2 && b.seed > 0.28 && b.seed < 0.64 && len > 3.5 && !b.villa) {
        var bz1 = Math.min(h - 0.45, 4.0);
        var bandHex = b.seed < 0.46 ? '#8b5a48' : '#b0a89b';
        eqDraw(shade(bandHex, nds, dist), 0.9, 0.75, bz1, 0, 0, 0, 0);
      }
      // floor slab lines between storeys (near only; capped so tall towers stay inside the op budget)
      if (dist < 68) {
        var maxFl = Math.min(b.floors, 8);
        for (var fr = 1; fr < maxFl; fr++) {
          var fz = FLOOR_H * fr;
          if (fz > h - 0.6) { continue; }
          eqDraw(shade(wallHex, nds * 0.62, dist), 0.5, fz - 0.07, fz + 0.07, 0, 0, 0, 0);
        }
      }
    }
    // parapet band along the roof edge (same pieces, so a long roofline stays straight near the camera)
    if (!b.house && h > 3.4 && (near || detail)) {
      eqDraw(shade(mixHex(wallHex, '#55524c', 0.35), nds, dist), 1, h - 0.5, h, 0, 0, 0, 0);
    }
    // simple windows for approximate (infill) houses / shops at close range
    if (b.f && !aptFill && len > 2.4 && dist < 66 && toCam > 0) {
      var ux0 = ex / len, uy0 = ey / len, ox0 = nx * 0.04, oy0 = ny * 0.04;
      // infill shop: glass front + coloured sign band (generic)
      if (b.hasShop && dist < 72 && h > 5.5) {
        eqDraw(S.night ? '#ffdf9f' : shade('#3d5163', nds, dist), S.night ? 0.8 : 0.94, 0.45, 2.5, ox0, oy0, ox0, oy0, len * 0.14, len * 0.86);
        eqDraw(fog(S.night ? mixHex(b.signCol, '#000000', 0.25) : mixHex(b.signCol, '#ffffff', 0.06), dist), 1, 2.62, 3.42, ox0, oy0, ox0, oy0);
        if (dist < 46 && len > 4.2) {
          var gtp = projPoint(ax + ux0 * len * 0.5 + nx * 0.12, ay + uy0 * len * 0.5 + ny * 0.12, 3.02);
          if (gtp) {
            var gl2 = hexToRgb(b.signCol), glum = gl2[0] * 0.3 + gl2[1] * 0.6 + gl2[2] * 0.1;
            G.text(gtp[0], gtp[1], GEN_SIGN[Math.floor(b.seed * 97) % GEN_SIGN.length], clamp(cam.f * 0.62 / Math.max(5, dist), 5, 14), glum > 150 ? '#1c1c1c' : '#f7f5ef', 1, clamp(1.15 - dist / 70, 0.25, 0.95), 1);
          }
        }
      }
      var fcols = Math.floor(len / 2.7); if (fcols < 1) { fcols = 1; } if (fcols > 3) { fcols = 3; }
      var fstart = (len - (fcols - 1) * 2.7 - WIN_W) / 2;
      for (var fr2 = 0; fr2 < b.floors; fr2++) {
        if (fr2 === 0 && b.hasShop) { continue; }
        var fz0 = FLOOR_H * fr2 + WIN_SILL, fz1 = fz0 + WIN_H;
        if (fz1 > h - 0.3) { continue; }
        for (var fc = 0; fc < fcols; fc++) {
          var fu0 = fstart + fc * 2.7; if (fu0 < 0.3) { continue; }
          var fx1 = ax + ux0 * fu0 + ox0, fy1 = ay + uy0 * fu0 + oy0;
          var fx2 = ax + ux0 * (fu0 + WIN_W) + ox0, fy2 = ay + uy0 * (fu0 + WIN_W) + oy0;
          var fws = proj3([fx1, fy1, fz0, fx2, fy2, fz0, fx2, fy2, fz1, fx1, fy1, fz1]);
          if (!fws) { continue; }
          var flit = S.night && hsh(b.seed * 71 + fc * 5.1, fr2 * 2.3, 19) < 0.4;
          var fwc = S.night ? (flit ? '#ffdd96' : '#16202f') : fog(mixHex(nds > 0.25 ? '#7f9ab0' : '#4d6274', '#93a3ae', 0.25), dist);
          G.poly(fws, fwc, 0.92);
        }
      }
    }
    // facade details for real buildings
    if (near && len > 2.0 && toCam > 0) {
      var ux = ex / len, uy = ey / len;
      var ox = nx * 0.04, oy = ny * 0.04; // offset outward slightly
      // ground floor shop front: wide glass, door, awning and signboard band (commercial / retail / named buildings only)
      if (detail && b.hasShop) {
        var gcol = S.night ? '#ffdf9f' : shade('#3d5163', nds, dist);
        eqDraw(gcol, S.night ? 0.82 : 0.95, 0.42, 2.5, ox, oy, ox, oy, len * 0.12, len * 0.88);
        // glass mullions and door frame (near)
        if (dist < 46) {
          var mcol = shade('#20262d', nds, dist), nm2 = Math.floor((len * 0.88 - len * 0.12) / 2.2);
          for (var mq = 1; mq < nm2; mq++) {
            var mu = len * 0.12 + mq * 2.2;
            eqDraw(mcol, 0.85, 0.42, 2.5, ox, oy, ox, oy, mu - 0.05, mu + 0.05);
          }
          var doorU = len * 0.12 + (hsh(b.seed * 43, 3, 7) < 0.5 ? 0.4 : len * 0.76 - 1.4);
          eqDraw(S.night ? '#ffe6b0' : shade('#2c3a47', nds, dist), 0.96, 0.05, 2.3, ox, oy, ox, oy, doorU, doorU + 1.05);
        }
        // awning over the storefront glass on some buildings
        if (b.av < 0.62 && h > 4.1 && len > 3.6) {
          var avCols = ['#9c4438', '#3d6b59', '#3c587f', '#b08a3c', '#6b4a3f'];
          var avHex = avCols[Math.floor(b.av * 53) % 5];
          eqDraw(shade(avHex, nds + 0.12, dist), 0.96, 2.58, 2.96, ox + nx * 0.95, oy + ny * 0.95, ox, oy);
        }
        // signboard band
        eqDraw(fog(S.night ? mixHex(b.signCol, '#000000', 0.25) : mixHex(b.signCol, '#ffffff', 0.06), dist), 1, 2.74, 3.66, ox, oy, ox, oy);
        // generic Korean shop word on unnamed shops (named ones show their OSM name via drawBuildingSign)
        if (!b.sign && dist < 44 && len > 3.2) {
          var stp = projPoint(ax + uxE * len * 0.5 + nx * 0.12, ay + uyE * len * 0.5 + ny * 0.12, 3.2);
          if (stp && stp[0] > -40 && stp[0] < W_ + 40) {
            var sc2 = hexToRgb(b.signCol), sl2 = sc2[0] * 0.3 + sc2[1] * 0.6 + sc2[2] * 0.1;
            G.text(stp[0], stp[1], GEN_SIGN[Math.floor(b.seed * 97) % GEN_SIGN.length], clamp(cam.f * 0.66 / Math.max(5, dist), 5.5, 15), sl2 > 150 ? '#1c1c1c' : '#f7f5ef', 1, clamp(1.15 - dist / 72, 0.25, 0.95), 1);
          }
        }
      }
      // windows / balconies (storey 3 m, window 1.2 x 1.5 m)
      if (detail) {
        var floors = b.floors, winW = WIN_W, pitch = 2.4, margin = 0.9;
        var cols = Math.floor((len - 2 * margin + (pitch - winW)) / pitch);
        if (cols < 1) { cols = 1; } if (cols > 12) { cols = 12; }
        var startU = (len - (cols * pitch - (pitch - winW))) / 2;
        var balcony = (b.pal === 12) || (b.villa && len > 6);
        var tower = floors > 15;
        var farBand = (tower && dist > 34) || dist > 62;     // distant / tall facades: one glass strip per storey (LOD)
        var veryFar = tower && dist > 72;
        for (var r = 0; r < floors; r++) {
          var z0 = FLOOR_H * r + WIN_SILL, z1 = z0 + WIN_H;
          if (z1 > h - 0.35) { continue; }
          if (r === 0 && b.hasShop) { continue; }
          var litRow = hsh(b.seed * 97, r, 5);
          if (balcony && r > 0 && len > 6) {
            var litB = S.night && litRow < 0.42;
            if (veryFar) {
              eqDraw(S.night ? (litB ? '#e8c886' : '#2a3444') : shade(nds > 0.2 ? '#9aa9b4' : '#6b7f90', nds, dist), 0.92, z0 - 0.3, z1 + 0.1, ox, oy, ox, oy, 0.3, len - 0.3);
            } else {
              eqDraw(S.night ? (r % 2 === 0 ? '#4d4130' : '#262c38') : shade('#c4c9ce', nds, dist), 0.95, z0 - 0.35, z1 + 0.15, ox, oy, ox, oy, 0.3, len - 0.3);
              eqDraw(litB ? '#ffdd96' : shade(nds > 0.2 ? '#8fb3d2' : '#56708a', nds, dist), 0.9, z0, z1 - 0.2, ox, oy, ox, oy, 0.5, len - 0.5);
              if (dist < (tower ? 20 : 46)) {
                eqDraw(S.night ? '#39424f' : shade('#dfe3e6', nds + 0.1, dist), 0.82, z0 + 0.74, z0 + 0.80, ox * 2.4, oy * 2.4, ox * 2.4, oy * 2.4, 0.3, len - 0.3);
              }
            }
            continue;
          }
          if (farBand) {
            var stripC = S.night ? (litRow < 0.36 ? '#e8c886' : '#1a2333') : shade(nds > 0.25 ? '#8ea5b8' : '#586c7e', nds, dist);
            eqDraw(stripC, 0.86, z0 + 0.05, z1 - 0.15, ox, oy, ox, oy, 0.6, len - 0.6);
            continue;
          }
          for (var c = 0; c < cols; c++) {
            var u0 = startU + c * pitch, u1 = u0 + winW;
            if (u0 < 0.25 || u1 > len - 0.25) { continue; }
            var wx1 = ax + ux * u0 + ox, wy1 = ay + uy * u0 + oy, wx2 = ax + ux * u1 + ox, wy2 = ay + uy * u1 + oy;
            var ws = proj3([wx1, wy1, z0, wx2, wy2, z0, wx2, wy2, z1, wx1, wy1, z1]);
            if (!ws) { continue; }
            var hv = hsh(b.seed * 131 + c * 7.3, r * 3.1, 9);
            var wc;
            if (S.night) { wc = hv < 0.36 ? (hv < 0.18 ? '#ffd98c' : '#ffe6b0') : '#141d2e'; }
            else { wc = shade(nds > 0.25 ? (hv < 0.5 ? '#8fb2cf' : '#a6c4dc') : (hv < 0.5 ? '#566f88' : '#627b93'), 1, dist); }
            if (dist < 44) {
              // window frame (slightly larger than the glass), and a lit top strip inside the glass for sky reflection
              var fw1 = 0.10;
              var frm = proj3([wx1 - ux * fw1, wy1 - uy * fw1, z0 - fw1, wx2 + ux * fw1, wy2 + uy * fw1, z0 - fw1, wx2 + ux * fw1, wy2 + uy * fw1, z1 + fw1, wx1 - ux * fw1, wy1 - uy * fw1, z1 + fw1]);
              if (frm) { G.poly(frm, shade(hv < 0.5 ? '#d8d4ca' : '#4c4f55', nds, dist), 0.92); }
            }
            G.poly(ws, wc, 0.94);
            if (dist < 30) {
              var gl2b = proj3([wx1 + ox, wy1 + oy, z1 - 0.5, wx2 + ox, wy2 + oy, z1 - 0.5, wx2 + ox, wy2 + oy, z1 - 0.08, wx1 + ox, wy1 + oy, z1 - 0.08]);
              if (gl2b) { G.poly(gl2b, S.night ? '#fff0c8' : shade('#c3d6e4', 1, dist), 0.34); }
            }
            if (dist < 44) {
              var sill = proj3([wx1 + ox * 2.5, wy1 + oy * 2.5, z0 - 0.13, wx2 + ox * 2.5, wy2 + oy * 2.5, z0 - 0.13, wx2 + ox * 2.5, wy2 + oy * 2.5, z0 - 0.04, wx1 + ox * 2.5, wy1 + oy * 2.5, z0 - 0.04]);
              if (sill) { G.poly(sill, shade('#d2ccc0', nds + 0.2, dist), 0.9); }
            }
          }
        }
      }
    }
  }
    // roof
  if (b.house) {
    var apexZ = h + Math.min(2.0, Math.max(1.1, b.rad * 0.35));
    var cx0 = b.cx, cy0 = b.cy;
    for (var k = 0; k < n; k++) {
      var k2 = (k + 1) % n;
      var rx1 = p[2 * k], ry1 = p[2 * k + 1], rx2 = p[2 * k2], ry2 = p[2 * k2 + 1];
      var rex = rx2 - rx1, rey = ry2 - ry1, rl = Math.hypot(rex, rey) || 1;
      var rnx = ccw ? rey / rl : -rey / rl, rny = ccw ? -rex / rl : rex / rl;
      if (rnx * (cam.x - rx1) + rny * (cam.y - ry1) <= 0) { continue; }
      // long roof edges are fanned in <= VSEG pieces to the ridge apex
      var rk = (dist > rl * 1.6 + 12) ? 1 : segCount(rl);
      if (rk > 1 && rl / rk > subStats.maxChunk) { subStats.maxChunk = rl / rk; }
      for (var rj = 0; rj < rk; rj++) {
        var ra = rj / rk, rb = (rj + 1) / rk;
        var qx1 = rx1 + rex * ra, qy1 = ry1 + rey * ra, qx2 = rx1 + rex * rb, qy2 = ry1 + rey * rb;
        if (ptSegDist(cam.x, cam.y, qx1, qy1, qx2, qy2) < VSKIP) { continue; }
        var tri = proj3([qx1, qy1, h - 0.3, qx2, qy2, h - 0.3, cx0, cy0, apexZ]);
        if (tri) { G.poly(tri, shade(b.houseRoof, rnx * SUNX + rny * SUNY + 0.25, dist), 1); if (rk > 1) { subStats.roofChunks++; } }
      }
    }
    // eave edge line under the roof (near houses)
    if (dist < 52 && h > 2.4) {
      var evl = projLine3(p[0], p[1], h - 0.32, p[2], p[3], h - 0.32);
      if (evl) { G.line(evl, S.night ? '#16181c' : fog('#3e3a36', dist), Math.max(1, cam.f * 0.08 / Math.max(4, dist)), 0.8); }
    }
    // rooftop water tank or TV antenna on some houses
    if (near && dist < 68) {
      var th = hsh(b.seed * 61, 7, 3);
      if (th < 0.40) {
        var ttx = b.cx + (hsh(b.seed * 53, 11, 2) - 0.5) * b.rad * 0.5, tty = b.cy + (hsh(b.seed * 57, 13, 4) - 0.5) * b.rad * 0.5;
        drawSimpleBox(ttx, tty, 0.72, 0.72, h + 0.55, h + 1.7, '#bdb8ac', dist);
      } else if (th < 0.72) {
        var amx = b.cx + (hsh(b.seed * 59, 17, 5) - 0.5) * b.rad * 0.55, amy = b.cy + (hsh(b.seed * 67, 19, 6) - 0.5) * b.rad * 0.55;
        var ab = projPoint(amx, amy, h + 0.7), at = projPoint(amx, amy, h + 2.8);
        if (ab && at) {
          var acol = S.night ? '#111317' : fog('#55595f', dist);
          var alw = Math.max(1, cam.f * 0.05 / dist);
          G.line([ab[0], ab[1], at[0], at[1]], acol, alw, 0.95);
          var ak = Math.max(2, cam.f * 0.32 / dist);
          G.line([at[0] - ak, at[1] - 1, at[0] + ak, at[1] - 1], acol, alw * 0.8, 0.9);
          G.line([at[0] - ak * 0.7, at[1] + 3, at[0] + ak * 0.7, at[1] + 3], acol, alw * 0.8, 0.9);
        }
      }
    }
  } else {
    // flat roof: clipped to the view frustum in world space first, so a very large roof (station, mall) does not
    // become one giant polygon stretched to tens of thousands of pixels near the camera
    var top = projFlat(clipForward(p, 2.2) || [], h);
    if (top) { G.poly(top, shade(b.roofCol, sunUp, dist), 1); }
    // parapet edge & rooftop box / water tank for tall buildings
    if (near && h > 9 && !b.f) {
      var hb = hsh(b.seed * 53, 17, 2);
      var bx = b.cx + (hb - 0.5) * b.rad * 0.5, by = b.cy + (hsh(b.seed, 3, 8) - 0.5) * b.rad * 0.5;
      drawSimpleBox(bx, by, 3.0, 2.4, h, h + 1.6, b.pal === 12 ? '#c9c4b8' : '#b9b6b0', dist);
      if (dist < 52 && !b.villa) {
        // cylindrical-looking rooftop water tank (round tank on a low frame) on some buildings
        if (b.seed < 0.42) {
          var wtx = b.cx + (hsh(b.seed * 41, 5, 6) - 0.5) * b.rad * 0.6, wty = b.cy + (hsh(b.seed * 37, 9, 7) - 0.5) * b.rad * 0.6;
          var wt = projPoint(wtx, wty, h + 1.15);
          if (wt) {
            var wr2 = cam.f * 0.85 / wt[2];
            if (wr2 > 1.5) {
              G.rect(wt[0] - wr2, wt[1] - wr2 * 0.72, wr2 * 2, wr2 * 1.44, shade(S.night ? '#5c6470' : '#b8bcc0', 0.55, dist), 0.95);
              G.circle(wt[0], wt[1] - wr2 * 0.72, wr2, shade(S.night ? '#6a727e' : '#cfd2d4', 0.8, dist), 0.95);
            }
          }
        }
      }
    }
  }
  // name sign onto facade: camera-facing label at wall centre (the station's name is drawn bigger and from farther away)
  if (b.sign && !b.station) {
    if (detail) { drawBuildingSign(b, dist); }
  }
}

function drawBuildingSign(b, dist) {
  if (!b.sign || b.house) { return; }
  var p = b.pts, n = p.length >> 1, h = b.h;
  var stn = b.station === 1;
  var detail = (!b.f || (b.f && b.pal === 12)) && dist < (cam.narrow ? 80 : 100);
  if (!(detail || (stn && dist < 280))) { return; }
  var lx = b.cx, ly = b.cy;
  // pick facade point: direction from centroid toward camera, pushed to radius
  var ddx = cam.x - b.cx, ddy = cam.y - b.cy, dl2 = Math.hypot(ddx, ddy) || 1;
  var fx = b.cx + ddx / dl2 * b.rad, fy = b.cy + ddy / dl2 * b.rad;
  if (stn) {
    // station: put the name exactly on the wall the camera faces (ray from centroid toward camera meets a polygon edge)
    var uxr = ddx / dl2, uyr = ddy / dl2, bestT = 1e9;
    for (var ei = 0; ei < n; ei++) {
      var ej = (ei + 1) % n, x1s = p[2 * ei], y1s = p[2 * ei + 1], exs = p[2 * ej] - x1s, eys = p[2 * ej + 1] - y1s;
      var den = uxr * eys - uyr * exs;
      if (Math.abs(den) < 1e-9) { continue; }
      var ts = ((x1s - b.cx) * eys - (y1s - b.cy) * exs) / den, us = ((x1s - b.cx) * uyr - (y1s - b.cy) * uxr) / den;
      if (ts > 0 && us >= 0 && us <= 1 && ts < bestT) { bestT = ts; fx = b.cx + uxr * ts; fy = b.cy + uyr * ts; }
    }
  }
  var sz = 12;
  var pp = projPoint(fx, fy, stn ? Math.min(7.4, h * 0.66) : Math.min(4.3, h * 0.55 + 1.2));
  if (stn) { sz = clamp(cam.f * 4.6 / Math.max(8, pp ? pp[2] : dist), 24, 64); }
  else { sz = clamp(cam.f * 0.62 / Math.max(8, dist), 8.5, 20); }
  if (pp && pp[0] > -160 && pp[0] < W_ + 160) {
    var fga = '#ffffff', bg = b.signCol;
    var bgl = hexToRgb(bg), lum = bgl[0] * 0.3 + bgl[1] * 0.6 + bgl[2] * 0.1;
    if (lum > 150) { fga = '#1c1c1c'; }
    if (S.night) { bg = mixHex(bg, '#ffefc0', 0.25); }
    var al = stn ? clamp(1.3 - dist / 280, 0.35, 1) : clamp(1.25 - dist / 150, 0.25, 1);
    G.label(pp[0], pp[1], b.sign, sz, fga, bg, al, 1);
  }
}

function drawSimpleBox(x, y, hl, hw, z0, z1, hex, dist, heading) {
  var a = heading || 0; var sn = Math.sin(a), cs = Math.cos(a);
  var corner = function (u, v) { return [x + cs * u + sn * v, y - sn * u + cs * v]; };
  // 4 side faces + top
  var faces = [
    [[-hw, hl], [hw, hl], sn, cs], [[hw, -hl], [-hw, -hl], -sn, -cs],
    [[hw, hl], [hw, -hl], cs, -sn], [[-hw, -hl], [-hw, hl], -cs, sn]
  ];
  for (var i = 0; i < 4; i++) {
    var f = faces[i]; var p1 = corner(f[0][0], f[0][1]), p2 = corner(f[1][0], f[1][1]);
    var nx = f[2], ny = f[3], mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
    if (nx * (cam.x - mx) + ny * (cam.y - my) <= 0) { continue; }
    var sc = proj3([p1[0], p1[1], z0, p2[0], p2[1], z0, p2[0], p2[1], z1, p1[0], p1[1], z1]);
    if (sc) { G.poly(sc, shade(hex, nx * SUNX + ny * SUNY, dist), 1); }
  }
  var c1 = corner(-hw, -hl), c2 = corner(hw, -hl), c3 = corner(hw, hl), c4 = corner(-hw, hl);
  var tp = proj3([c1[0], c1[1], z1, c2[0], c2[1], z1, c3[0], c3[1], z1, c4[0], c4[1], z1]);
  if (tp) { G.poly(tp, shade(hex, SUNZ, dist), 1); }
}

function drawArch(s, dist) {
  // '온양' welcome arch across Oncheon-daero: two poles, a dark-blue banner beam with a flower band, big '온양' + small 'ONYANG'
  var nx = -s.ty, ny = s.tx, half = s.w * 0.5 + s.sw + 0.35;
  var lx = s.x - nx * half, ly = s.y - ny * half, rx = s.x + nx * half, ry = s.y + ny * half;
  var pc = S.night ? '#2a2e34' : fog('#6e7276', dist), pw = Math.max(1.2, cam.f * 0.16 / Math.max(4, dist));
  var pb = projPoint(lx, ly, 0), pt = projPoint(lx, ly, 5.15), rb = projPoint(rx, ry, 0), rt = projPoint(rx, ry, 5.15);
  if (!pb || !pt || !rb || !rt) { return; }
  G.line([pb[0], pb[1], pt[0], pt[1]], pc, pw, 1);
  G.line([rb[0], rb[1], rt[0], rt[1]], pc, pw, 1);
  // beam band (front and lower edge)
  var t1 = proj3([lx, ly, 5.15, rx, ry, 5.15, rx, ry, 6.35, lx, ly, 6.35]);
  if (t1) { G.poly(t1, S.night ? '#16263f' : '#22395a', 0.97); }
  var t2 = proj3([lx, ly, 4.95, rx, ry, 4.95, rx, ry, 5.15, lx, ly, 5.15]);
  if (t2) { G.poly(t2, S.night ? '#101c30' : '#182a45', 0.97); }
  // flower band along the bottom of the banner
  var t3 = proj3([lx, ly, 5.15, rx, ry, 5.15, rx, ry, 5.42, lx, ly, 5.42]);
  if (t3) { G.poly(t3, S.night ? '#3a3550' : '#c07a9a', 0.85); }
  var cw = projPoint(s.x, s.y, 5.78);
  if (cw) {
    var sz = clamp(cam.f * 1.05 / cw[2], 8, 90);
    G.text(cw[0], cw[1] - sz * 0.08, '온양', sz, '#ffffff', 1, 0.97, 1);
    var sz2 = clamp(cam.f * 0.26 / cw[2], 4, 22);
    if (sz2 >= 5) { G.text(cw[0], cw[1] + sz * 0.56, 'ONYANG', sz2, '#cfe0f5', 1, 0.9, 0); }
  }
}
function drawTrainCar(ts, dist) {
  // one commuter-rail car (about 19 m x 2.9 m, 3.4 m tall): light steel body, green-blue band, window strip, roof
  var q = trainAt(ts);
  var x = q[0], y = q[1], a = q[2], hl = 9.3, hw = 1.45;
  drawBox3(x, y, a, hl, hw, 0.35, 3.7, '#dfe3e8', dist);
  if (dist < 220) {
    var sn = Math.sin(a), cs = Math.cos(a);
    // livery band along the visible sides and window strip
    for (var side = -1; side <= 1; side += 2) {
      var nx = cs * side, ny = -sn * side;
      if (nx * (cam.x - x) + ny * (cam.y - y) <= 0) { continue; }
      var ox = nx * 0.03, oy = ny * 0.03;
      var bp = proj3([x - sn * hl + ox, y - cs * hl + oy, 1.05, x + sn * hl + ox, y + cs * hl + oy, 1.05, x + sn * hl + ox, y + cs * hl + oy, 1.5, x - sn * hl + ox, y - cs * hl + oy, 1.5]);
      if (bp) { G.poly(bp, S.night ? '#1f4b48' : fog('#2b7a76', dist), 0.95); }
      if (dist < 140) {
        var wp = proj3([x - sn * (hl - 0.9) + ox, y - cs * (hl - 0.9) + oy, 1.9, x + sn * (hl - 0.9) + ox, y + cs * (hl - 0.9) + oy, 1.9, x + sn * (hl - 0.9) + ox, y + cs * (hl - 0.9) + oy, 2.65, x - sn * (hl - 0.9) + ox, y - cs * (hl - 0.9) + oy, 2.65]);
        if (wp) { G.poly(wp, S.night ? '#ffe7ae' : fog('#3d5566', dist), 0.9); }
      }
    }
    // front lights when heading toward the camera
    if (S.night && dist < 120) {
      var hx = x + sn * hl, hy = y + cs * hl;
      if (sn * (cam.x - x) + cs * (cam.y - y) > 0) {
        var hp = projPoint(hx, hy, 0.95);
        if (hp) {
          G.circle(hp[0], hp[1], Math.max(1.2, cam.f * 0.3 / hp[2]), '#fff4d0', 0.95);
          G.circle(hp[0], hp[1], Math.max(2.5, cam.f * 0.9 / hp[2]), '#ffe9b0', 0.16);
        }
      }
    }
  }
}
function drawCarBox(x, y, heading, hex, dist) {
  // ---- compact SUV (white in the player's case): procedural look of the reference SUV, no badges or brand text ----
  // length 4.63 m, width 1.87 m, height 1.66 m (1:1 metres); faces are shaded by the sun direction and occluded by
  // the camera-side test, with a soft contact shadow on the ground.
  var sn = Math.sin(heading), cs = Math.cos(heading);
  var HL = CAR_HL, HW = CAR_HW, H = CAR_H;
  var cx0 = cam.x, cy0 = cam.y;
  // contact shadow first (falls away from the sun, WSW)
  if (dist < 85) {
    var scx = x - SUNX * 0.85, scy = y - SUNY * 0.85, srx = 2.78, sry = 1.05, sp = [];
    for (var k = 0; k < 10; k++) { var an = k * 0.6283, lx = Math.cos(an) * srx, ly = Math.sin(an) * sry; sp.push(scx + cs * lx + sn * ly, scy - sn * lx + cs * ly); }
    var ssp = projFlat(sp, 0.015);
    if (ssp) { G.poly(ssp, S.night ? '#05080f' : '#151b28', S.night ? 0.32 : 0.28); }
  }
  function P(l, t, z) { return [x + sn * l + cs * t, y + cs * l - sn * t, z]; }
  function faceVisN(nx, ny, mx, my) {
    if (nx * (cx0 - mx) + ny * (cy0 - my) <= 0) { return 0; }
    return nx * SUNX + ny * SUNY;
  }
  function q3(ptsIn, col, alpha) {
    var arr = [], i2;
    for (i2 = 0; i2 < ptsIn.length; i2++) { arr.push(ptsIn[i2][0], ptsIn[i2][1], ptsIn[i2][2]); }
    var sp2 = proj3(arr);
    if (sp2) { G.poly(sp2, col, alpha === undefined ? 1 : alpha); }
  }
  function F(l, t, z) { return P(l, t, z); }
  function csh(hexIn, nd, d) { return shade(hexIn, 0.55 + nd * 0.45, d); }   // car paint keeps ambient light on the shade side
  var dark = '#1a1d21', trim = '#23272c';
  // ---- lower body box: white, z 0.34..1.00 ----
  drawBox3(x, y, heading, HL, HW, 0.34, 1.00, hex, dist);
  // ---- wheel arches / lower black cladding along the sides ----
  var ndR = -cs * SUNX + sn * SUNY, ndL = cs * SUNX - sn * SUNY;   // right side normal = (cs,-sn), left = (-cs, sn)
  for (var side = -1; side <= 1; side += 2) {
    var nxS = cs * side, nyS = -sn * side;
    if (nxS * (cx0 - x) + nyS * (cy0 - y) <= 1.1) { continue; }
    var tS = side * (HW + 0.012), colsS = csh(dark, nxS * SUNX + nyS * SUNY, dist);
    // sill strip (dark plastic cladding) and a body crease line
    q3([P(-HL + 0.15, tS, 0.36), P(HL - 0.15, tS, 0.36), P(HL - 0.15, tS, 0.50), P(-HL + 0.15, tS, 0.50)], colsS, 1);
    if (dist < 55) {
      var lcol = csh(mixHex(hex, '#000000', 0.28), nxS * SUNX + nyS * SUNY, dist);
      var ln = projLine3(P(-HL + 0.3, tS, 0.78)[0], P(-HL + 0.3, tS, 0.78)[1], 0.78, P(HL - 0.3, tS, 0.78)[0], P(HL - 0.3, tS, 0.78)[1], 0.78);
      if (ln) { G.line(ln, lcol, Math.max(1, cam.f * 0.028 / Math.max(4, dist)), 0.7); }
    }
    // wheels on this side: front & rear, dark tyre + silver alloy hub disc
    for (var wl = -1; wl <= 1; wl += 2) {
      var wlc = wl * 1.42;
      // arch cut: a dark half-box around the wheel opening
      q3([P(wlc - 0.46, tS + side * 0.006, 0.30), P(wlc + 0.46, tS + side * 0.006, 0.30), P(wlc + 0.42, tS + side * 0.006, 0.72), P(wlc - 0.42, tS + side * 0.006, 0.72)], colsS, 1);
      // tyre disc as a box on the outer face (z 0.04..0.68)
      var to = side * (HW + 0.012), ti = side * (HW - 0.14);
      var wheelFace = [P(wlc - 0.35, to, 0.05), P(wlc + 0.35, to, 0.05), P(wlc + 0.35, to, 0.70), P(wlc - 0.35, to, 0.70)];
      q3(wheelFace, S.night ? '#08090b' : csh('#121417', nxS * SUNX + nyS * SUNY, dist), 1);
      if (dist < 46) {
        var hub = [P(wlc - 0.21, to + side * 0.006, 0.16), P(wlc + 0.21, to + side * 0.006, 0.16), P(wlc + 0.21, to + side * 0.006, 0.60), P(wlc - 0.21, to + side * 0.006, 0.60)];
        q3(hub, S.night ? '#4c535c' : fog('#b9bec4', dist), 0.95);
        var hubC = [P(wlc - 0.09, to + side * 0.01, 0.28), P(wlc + 0.09, to + side * 0.01, 0.28), P(wlc + 0.09, to + side * 0.01, 0.48), P(wlc - 0.09, to + side * 0.01, 0.48)];
        q3(hubC, S.night ? '#1e2227' : fog('#3a3f45', dist), 0.95);
      }
    }
    // side mirror (small box at the front door)
    var mxx = x + sn * 0.78 + cs * side * (HW + 0.13), myy = y + cs * 0.78 - sn * side * (HW + 0.13);
    drawBox3(mxx, myy, heading, 0.09, 0.11, 1.0, 1.12, mixHex(hex, '#20252c', 0.25), dist);
  }
  // ---- front face: big dark grille, slim LED lights, silver skid guard ----
  var frontN = faceVisN(sn, cs, x + sn * HL, y + cs * HL);
  var fT = HL + 0.014;
  if (frontN !== 0) {
    var fsh = frontN;
    // grille
    q3([P(fT, -0.62, 0.60), P(fT, 0.62, 0.60), P(fT, 0.56, 0.95), P(fT, -0.56, 0.95)], S.night ? '#0b0c0e' : csh('#15171a', fsh, dist), 1);
    if (dist < 46) {
      // grille slats
      for (var gi = 0; gi < 3; gi++) {
        var gz = 0.66 + gi * 0.09;
        q3([P(fT + 0.004, -0.56 + gi * 0.02, gz), P(fT + 0.004, 0.56 - gi * 0.02, gz), P(fT + 0.004, 0.56 - gi * 0.02, gz + 0.03), P(fT + 0.004, -0.56 + gi * 0.02, gz + 0.03)], S.night ? '#15171a' : csh('#34383e', fsh, dist), 0.95);
      }
    }
    // slim LED headlights (upper outer corners)
    var ledC = S.night ? '#f4f7fb' : fog('#e8edf3', dist);
    for (var sd2 = -1; sd2 <= 1; sd2 += 2) {
      q3([P(fT + 0.004, sd2 * 0.44, 0.88), P(fT + 0.004, sd2 * 0.88, 0.88), P(fT + 0.004, sd2 * 0.88, 0.95), P(fT + 0.004, sd2 * 0.44, 0.95)], ledC, 0.95);
    }
    // silver lower skid plate + black lower intake
    q3([P(fT + 0.004, -0.74, 0.34), P(fT + 0.004, 0.74, 0.34), P(fT + 0.004, 0.70, 0.45), P(fT + 0.004, -0.70, 0.45)], S.night ? '#3a3f45' : fog('#b9bec3', dist), 1);
    q3([P(fT + 0.006, -0.52, 0.46), P(fT + 0.006, 0.52, 0.46), P(fT + 0.006, 0.52, 0.58), P(fT + 0.006, -0.52, 0.58)], S.night ? '#0b0c0e' : csh('#141619', fsh, dist), 1);
  }
  // ---- rear face: red tail-light strips + silver skid ----
  var rearN = faceVisN(-sn, -cs, x - sn * HL, y - cs * HL);
  var rT = -HL - 0.014;
  if (rearN !== 0) {
    for (var sd3 = -1; sd3 <= 1; sd3 += 2) {
      q3([P(rT, sd3 * 0.44, 0.82), P(rT, sd3 * 0.88, 0.82), P(rT, sd3 * 0.88, 0.95), P(rT, sd3 * 0.44, 0.95)], '#c0392b', 0.95);
    }
    q3([P(rT, -0.72, 0.34), P(rT, 0.72, 0.34), P(rT, 0.68, 0.44), P(rT, -0.68, 0.44)], S.night ? '#3a3f45' : fog('#b4b9be', dist), 1);
    // dark lower bumper cladding
    q3([P(rT - 0.002, -HW, 0.42), P(rT - 0.002, HW, 0.42), P(rT - 0.002, HW, 0.60), P(rT - 0.002, -HW, 0.60)], S.night ? '#0c0d10' : csh('#1a1d21', rearN, dist), 0.92);
  }
  // ---- bonnet: slightly sloping top plane over the front part ----
  var hz0 = 1.00, hz1 = 1.045;
  q3([P(1.05, -HW + 0.03, hz0), P(HL - 0.02, -HW + 0.05, 0.95), P(HL - 0.02, HW - 0.05, 0.95), P(1.05, HW - 0.03, hz0)], csh(mixHex(hex, '#ffffff', 0.10), 0.9, dist), 1);
  // ---- greenhouse (cabin) trapezoid: white pillars, dark glass, roof ----
  var cBL = -1.52, cBR = 1.22, cTL = -1.32, cTR = 0.74, bHW = 0.90, tHW = 0.74;
  // roof and rear roof spoiler
  q3([P(cTL, -tHW, H), P(cTR, -tHW, H), P(cTR, tHW, H), P(cTL, tHW, H)], shade(mixHex(hex, '#ffffff', 0.18), SUNZ + 0.15, dist), 1);
  q3([P(cTL + 0.04, -tHW + 0.03, H + 0.004), P(cTL - 0.22, -tHW + 0.03, H - 0.015), P(cTL - 0.22, tHW - 0.03, H - 0.015), P(cTL + 0.04, tHW - 0.03, H + 0.004)], csh(mixHex(hex, '#20252c', 0.20), SUNZ, dist), 1);
  // sides
  for (var side2 = -1; side2 <= 1; side2 += 2) {
    var nxC = cs * side2, nyC = -sn * side2, tB = side2 * (bHW + 0.02), tT = side2 * (tHW + 0.02);
    if (nxC * (cx0 - x) + nyC * (cy0 - y) <= 0.6) { continue; }
    var nsh = nxC * SUNX + nyC * SUNY;
    // pillar body
    q3([P(cBL, tB, 1.00), P(cBR, tB, 1.00), P(cTR, tT, H), P(cTL, tT, H)], csh(hex, nsh, dist), 1);
    // side glass band (front & rear door windows + quarter glass)
    var glassC = S.night ? '#0f1622' : fog(shade('#2f4459', nsh, dist), dist);
    q3([P(cBL + 0.16, tB + side2 * 0.006, 1.14), P(cBR - 0.08, tB + side2 * 0.006, 1.14), P(cTR - 0.05, tT + side2 * 0.006, H - 0.10), P(cTL + 0.14, tT + side2 * 0.006, H - 0.10)], glassC, 0.95);
    if (dist < 42) {
      // B pillar divider and roof rail
      q3([P(0.08, tB + side2 * 0.008, 1.14), P(0.20, tB + side2 * 0.008, 1.14), P(0.18, tT + side2 * 0.008, H - 0.10), P(0.06, tT + side2 * 0.008, H - 0.10)], csh(mixHex(hex, '#000000', 0.55), nsh, dist), 0.95);
      // chrome belt line at the bottom of the glass
      var bl = projLine3(P(cBL + 0.14, tB + side2 * 0.01, 1.125)[0], P(cBL + 0.14, tB + side2 * 0.01, 1.125)[1], 1.125, P(cBR - 0.06, tB + side2 * 0.01, 1.125)[0], P(cBR - 0.06, tB + side2 * 0.01, 1.125)[1], 1.125);
      if (bl) { G.line(bl, S.night ? '#4f5864' : fog('#d4d9de', dist), Math.max(1, cam.f * 0.045 / Math.max(4, dist)), 0.85); }
    }
    // roof rail (silver line above the roof edge)
    var rr1 = P(cTL + 0.08, side2 * (tHW - 0.04), H + 0.05), rr2 = P(cTR - 0.10, side2 * (tHW - 0.04), H + 0.05);
    var rrl = projLine3(rr1[0], rr1[1], H + 0.05, rr2[0], rr2[1], H + 0.05);
    if (rrl) { G.line(rrl, S.night ? '#4a515a' : fog('#b9bec5', dist), Math.max(1, cam.f * 0.05 / Math.max(4, dist)), 0.95); }
  }
  // windscreen (front) and rear window: dark glass with body-colour surround
  var wfN = faceVisN(sn, cs, x + sn * cBR, y + cs * cBR);
  if (wfN !== 0) {
    q3([P(cBR + 0.008, -bHW + 0.05, 1.045), P(cBR + 0.008, bHW - 0.05, 1.045), P(cTR + 0.008, tHW, H - 0.02), P(cTR + 0.008, -tHW, H - 0.02)], S.night ? '#0d141f' : fog(shade('#32485d', wfN, dist), dist), 0.96);
  }
  var wrN = faceVisN(-sn, -cs, x + sn * cBL, y + cs * cBL);
  if (wrN !== 0) {
    q3([P(cBL - 0.008, bHW - 0.04, 1.045), P(cBL - 0.008, -bHW + 0.04, 1.045), P(cTL - 0.008, -tHW, H - 0.03), P(cTL - 0.008, tHW, H - 0.03)], S.night ? '#0e1520' : fog(shade('#2b4054', wrN, dist), dist), 0.96);
  }
  // ---- lights: rear tail lamps (red discs) for the cars seen from behind; headlight glow at night ----
  var rearVis = (-sn * (cx0 - x) - cs * (cy0 - y)) > 0.3;
  if (dist < 60 && rearVis) {
    for (var s4 = -1; s4 <= 1; s4 += 2) {
      var lx = x - sn * (HL + 0.02) + cs * 0.66 * s4, ly = y - cs * (HL + 0.02) - sn * 0.66 * s4;
      var p = projPoint(lx, ly, 0.89);
      if (p) { G.circle(p[0], p[1], Math.max(1.2, cam.f * 0.13 / p[2]), S.night ? '#ff5340' : '#c0392b', 0.92); }
    }
  }
  if (S.night && dist < 90) {
    var fp = projPoint(x + sn * (HL + 0.05), y + cs * (HL + 0.05), 0.90);
    if (fp && sn * (cx0 - x) + cs * (cy0 - y) > 0) {
      G.circle(fp[0], fp[1], Math.max(1.5, cam.f * 0.5 / fp[2]), '#fff1c8', 0.2);
    }
  }
}
function drawBox3(x, y, heading, hl, hw, z0, z1, hex, dist) {
  var sn = Math.sin(heading), cs = Math.cos(heading);
  var corner = function (u, v) { return [x + cs * u + sn * v, y - sn * u + cs * v]; };
  var faces = [
    [[-hw, hl], [hw, hl], sn, cs], [[hw, -hl], [-hw, -hl], -sn, -cs],
    [[hw, hl], [hw, -hl], cs, -sn], [[-hw, -hl], [-hw, hl], -cs, sn]
  ];
  // back to front by distance of face midpoint
  var order = [], i;
  for (i = 0; i < 4; i++) {
    var f = faces[i]; var p1 = corner(f[0][0], f[0][1]), p2 = corner(f[1][0], f[1][1]);
    var nx = f[2], ny = f[3], mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
    if (nx * (cam.x - mx) + ny * (cam.y - my) <= 0) { continue; }
    order.push([Math.hypot(mx - cam.x, my - cam.y), p1, p2, nx, ny]);
  }
  order.sort(function (a, b) { return b[0] - a[0]; });
  for (i = 0; i < order.length; i++) {
    var o = order[i];
    var sc = proj3([o[1][0], o[1][1], z0, o[2][0], o[2][1], z0, o[2][0], o[2][1], z1, o[1][0], o[1][1], z1]);
    if (sc) { G.poly(sc, shade(hex, o[3] * SUNX + o[4] * SUNY, dist), 1); }
  }
  var c1 = corner(-hw, -hl), c2 = corner(hw, -hl), c3 = corner(hw, hl), c4 = corner(-hw, hl);
  var tp = proj3([c1[0], c1[1], z1, c2[0], c2[1], z1, c3[0], c3[1], z1, c4[0], c4[1], z1]);
  if (tp) { G.poly(tp, shade(hex, SUNZ, dist), 1); }
}

function drawTree(t, dist) {
  var base = projPoint(t.x, t.y, 0);
  if (!base) { return; }
  var wpx = Math.max(1, cam.f * 0.24 / dist);
  var trunkCol = S.night ? '#1d1813' : fog('#59483a', dist);
  var topZ = t.bare ? t.h * 0.62 : t.h * 0.58;
  var top = projPoint(t.x, t.y, topZ);
  if (top && dist < 260) { G.line([base[0], base[1], top[0], top[1]], fog(trunkCol, 0) && trunkCol, wpx, 1); }
  if (!S.night && top && dist < 42) {
    var th = projPoint(t.x + SUNX * 0.10, t.y + SUNY * 0.10, 0);
    if (th) { G.line([th[0], th[1], top[0], top[1]], fog('#7a6450', dist), wpx * 0.35, 0.7); }
  }
  // ground shadow: elongated ellipse projected along the sun direction
  if (dist < 75) {
    var sx0 = t.x - SUNX * t.h * 0.85 / SH_TAN, sy0 = t.y - SUNY * t.h * 0.85 / SH_TAN;
    var e0 = projPoint(sx0, sy0, 0.01);
    var e1 = projPoint(sx0 - SUNX * 2, sy0 - SUNY * 2, 0.01);
    if (e0 && e1) {
      var rx = cam.f * t.r * 1.15 / e0[2], ry = rx * 0.30;
      var rot = Math.atan2(e1[1] - e0[1], e1[0] - e0[0]);
      var cr = Math.cos(rot), sr = Math.sin(rot), poly = [];
      for (var k = 0; k < 10; k++) { var an = k * 0.6283; var lx = Math.cos(an) * rx, ly = Math.sin(an) * ry; poly.push(e0[0] + lx * cr - ly * sr, e0[1] + lx * sr + ly * cr); }
      G.poly(poly, '#141b29', S.night ? 0.16 : 0.19);
    }
  }
  if (t.bare) {
    // winter branches
    var bw = Math.max(1, cam.f * 0.09 / dist);
    var br = t.br;
    for (var i = 0; i < br.length; i += 2) {
      var a = projPoint(t.x, t.y, topZ - 0.3);
      var b = projPoint(br[i][0], br[i][1], br[i][2]);
      if (a && b) { G.line([a[0], a[1], b[0], b[1]], fog('#4e4034', dist), bw, 0.95); }
      var c = projPoint(t.x, t.y, topZ - 0.3);
      var d = projPoint(br[i + 1][0], br[i + 1][1], br[i + 1][2]);
      if (c && d) { G.line([c[0], c[1], d[0], d[1]], fog('#55463a', dist), bw * 0.8, 0.9); }
    }
    return;
  }
  // evergreen canopy: layered blobs, darker underneath and lighter toward the sun
  var cc = projPoint(t.x, t.y, t.h * 0.76);
  if (!cc) { return; }
  var gre = S.night ? ['#1a2a20', '#223826', '#2a442c'] : [['#47603f', '#3a5238', '#647d5c'], ['#4e6649', '#415743', '#6b8263'], ['#435d40', '#354d37', '#5c7556']][t.leaf];
  var blobs = t.blobs;
  var R0 = cam.f * t.r / cc[2];
  if (R0 < 0.7) { return; }
  if (dist > 115) {
    // distant canopy: layered silhouette in 2-3 ops (2 beyond 230 m, where the crown highlight is a single pixel)
    G.circle(cc[0], cc[1] + R0 * 0.10, R0 * 0.94, fog(gre[1], dist), 1);
    G.circle(cc[0] - R0 * 0.10, cc[1] - R0 * 0.16, R0 * 0.68, fog(gre[0], dist), 0.95);
    if (dist < 230) { G.circle(cc[0] - R0 * 0.18, cc[1] - R0 * 0.28, R0 * 0.36, fog(gre[2], dist), 0.85); }
    return;
  }
  var nbl = dist > 58 ? 5 : blobs.length;
  for (var b2 = 0; b2 < nbl; b2++) {
    var b1 = blobs[b2];
    var p = projPoint(t.x + b1[0], t.y + b1[1], t.h * 0.76 + b1[2]);
    if (!p) { continue; }
    var rr = cam.f * b1[3] / p[2];
    var shadeIdx = b1[2] > 0 ? 2 : (b1[2] > -0.4 * t.r * 0.85 ? 0 : 1);
    var col = S.night ? gre[shadeIdx % 3] : gre[shadeIdx];
    if (b1[2] > 0 && dist < 48) { G.circle(p[0] - rr * 0.16, p[1] - rr * 0.2, rr * 0.62, fog(gre[2], dist), 0.5); }
    G.circle(p[0], p[1], rr, fog(col, dist), 1);
  }
  // sunlit crown highlight toward the sun direction on screen + shaded underside
  var sdx = SUNX * cam.rx + SUNY * cam.ry, sdy = SUNX * cam.ux + SUNY * cam.uy, sdl = Math.hypot(sdx, sdy) || 1;
  if (dist < 75) { G.circle(cc[0] + (sdx / sdl) * R0 * 0.26, cc[1] + (sdy / sdl) * R0 * 0.26, R0 * 0.46, fog(gre[2], dist), 0.34); }
  G.circle(cc[0], cc[1] + R0 * 0.28, R0 * 0.78, fog(gre[1], dist), 0.5);
}

function drawPole(p, dist) {
  var base = projPoint(p.x, p.y, 0), top = projPoint(p.x, p.y, p.h);
  if (!base || !top) { return; }
  var col = S.night ? '#14161a' : fog('#6d6a64', dist);
  var wpx = Math.max(1, cam.f * 0.28 / dist);
  G.line([base[0], base[1], top[0], top[1]], col, wpx, 1);
  if (dist > 95) { return; }
  // crossarms perpendicular to camera heading
  var px = -cam.hy * 0.9, py = cam.hx * 0.9;
  var a1 = projPoint(p.x - px, p.y - py, p.h - 0.5), a2 = projPoint(p.x + px, p.y + py, p.h - 0.5);
  if (a1 && a2) { G.line([a1[0], a1[1], a2[0], a2[1]], col, Math.max(1, cam.f * 0.1 / dist), 1); }
  var b1 = projPoint(p.x - px * 0.75, p.y - py * 0.75, p.h - 1.25), b2 = projPoint(p.x + px * 0.75, p.y + py * 0.75, p.h - 1.25);
  if (b1 && b2) { G.line([b1[0], b1[1], b2[0], b2[1]], col, Math.max(1, cam.f * 0.09 / dist), 1); }
  // transformer box on some poles
  if (hsh(p.x, p.y, 43) < 0.3 && dist < 72) {
    var tb = projPoint(p.x, p.y, p.h - 2.1);
    if (tb) { var s = cam.f * 0.42 / dist; G.circle(tb[0], tb[1], s, col, 1); }
  }
}
function drawWiresFor(p, dist) {
  for (var i = 0; i < wires.length; i++) {
    var w = wires[i];
    if (w.a !== p) { continue; }
    var b = w.b, pts = [], N = 7;
    for (var k = 0; k <= N; k++) {
      var t = k / N;
      var z = w.z - w.sag * 4 * t * (1 - t);
      var pr = projPoint(lerp(w.a.x, b.x, t), lerp(w.a.y, b.y, t), z);
      if (!pr) { pts = []; break; }
      pts.push(pr[0], pr[1]);
    }
    if (pts.length >= 4) { G.line(pts, S.night ? '#0d0f13' : '#2a2d33', Math.max(0.8, cam.f * 0.035 / dist), 0.8); }
  }
}
function drawLamp(l, dist) {
  var base = projPoint(l.x, l.y, 0), top = projPoint(l.x, l.y, l.h);
  if (!base || !top) { return; }
  var col = S.night ? '#2a2d33' : fog('#7a7c80', dist);
  G.line([base[0], base[1], top[0], top[1]], col, Math.max(1, cam.f * 0.16 / dist), 1);
  // arm toward road
  var ax = l.x - (-l.ty) * 1.7 * l.side * -1, ay = l.y - (l.tx) * 1.7 * l.side * -1;
  var hx = l.x + l.ty * l.side * 1.7, hy = l.y - l.tx * l.side * 1.7;
  var head = projPoint(hx, hy, l.h + 0.1);
  if (head && top) { G.line([top[0], top[1], head[0], head[1]], col, Math.max(1, cam.f * 0.1 / dist), 1); }
  if (head) {
    var hc = S.night ? '#ffe8a8' : fog('#d9d6cc', dist);
    var r = Math.max(1.2, cam.f * (S.night ? 0.5 : 0.26) / dist);
    if (S.night) { G.circle(head[0], head[1], r * 3.2, '#ffe3a0', 0.13); G.circle(head[0], head[1], r * 1.8, '#ffe9b8', 0.3); }
    G.circle(head[0], head[1], r, hc, 1);
    if (S.night) {
      var gp = projPoint(hx, hy, 0.02);
      if (gp) { G.circle(gp[0], gp[1], cam.f * 3.0 / gp[2], '#ffdd90', 0.11); }
    }
  }
}
function drawSignal(s, dist) {
  var base = projPoint(s.x, s.y, 0), top = projPoint(s.x, s.y, 5.7);
  if (!base || !top) { return; }
  var col = S.night ? '#1a1d22' : fog('#55585c', dist);
  G.line([base[0], base[1], top[0], top[1]], col, Math.max(1, cam.f * 0.16 / dist), 1);
  var ex = s.x + s.ax, ey = s.y + s.ay;
  var end = projPoint(ex, ey, 5.6);
  if (end) {
    G.line([top[0], top[1], end[0], end[1]], col, Math.max(1, cam.f * 0.13 / dist), 1);
    // head box near the end of the arm (over the road)
    var hx = lerp(top[0], end[0], 0.84), hy = lerp(top[1], end[1], 0.84);
    var hw = Math.max(3, cam.f * 1.05 / dist), hh = Math.max(1.5, cam.f * 0.36 / dist);
    G.rect(hx - hw / 2, hy - hh / 2, hw, hh, S.night ? '#101214' : '#22262a', 1);
    // cycle
    var cyc = ((S.t + s.ph) % 22);
    var state = cyc < 9 ? 2 : (cyc < 11 ? 1 : 0); // 2 green (9s), 1 amber (2s), 0 red (11s)
    var cols = ['#ff3b30', '#ffcc00', '#35d07f'];
    if (dist < 90) {
      for (var i = 0; i < 3; i++) {
        var cx = hx - hw * 0.32 + i * hw * 0.32;
        var on = (i === state);
        G.circle(cx, hy, hh * 0.36, cols[i], S.night ? (on ? 1 : 0.2) : (on ? 1 : 0.35));
        if (on && S.night) { G.circle(cx, hy, hh * 0.85, cols[i], 0.22); }
      }
    } else {
      G.circle(hx, hy, Math.max(1.2, hh * 0.5), cols[state], 0.9);
    }
  }
}
function drawBusStop(b, dist) {
  var base = projPoint(b.x, b.y, 0), top = projPoint(b.x, b.y, 2.9);
  if (!base || !top) { return; }
  var col = S.night ? '#3a3f45' : fog('#6c7076', dist);
  if (dist < 70) {
    // shelter: thin roof slab, back glass panel, bench
    var hx = Math.sin(b.a), hy = Math.cos(b.a); // along road
    var px = -hy, py = hx;                      // into roadside
    drawBox3(b.x, b.y, b.a, 1.8, 0.85, 2.42, 2.56, '#5b6068', dist);
    var g1 = proj3([b.x - hx * 1.7 + px * 0.7, b.y - hy * 1.7 + py * 0.7, 0.4, b.x + hx * 1.7 + px * 0.7, b.y + hy * 1.7 + py * 0.7, 0.4,
      b.x + hx * 1.7 + px * 0.7, b.y + hy * 1.7 + py * 0.7, 2.35, b.x - hx * 1.7 + px * 0.7, b.y - hy * 1.7 + py * 0.7, 2.35]);
    if (g1) { G.poly(g1, S.night ? '#22303c' : fog('#7fa0b8', dist), 0.42); }
    var pb1 = projPoint(b.x + px * 0.7 - hx * 1.7, b.y + py * 0.7 - hy * 1.7, 0), pb2 = projPoint(b.x + px * 0.7 + hx * 1.7, b.y + py * 0.7 + hy * 1.7, 0);
    if (pb1 && pb2) { G.line([pb1[0], pb1[1], pb2[0], pb2[1]], col, Math.max(1, cam.f * 0.1 / dist), 1); }
  }
  G.line([base[0], base[1], top[0], top[1]], col, Math.max(1, cam.f * 0.12 / dist), 1);
  var r = Math.max(2, cam.f * 0.34 / dist);
  G.circle(top[0], top[1] - r * 0.5, r, S.night ? '#3f78c8' : '#2f6fbf', 1);
  if (dist < 60) {
    // route plates under the stop sign (colour blocks only — no invented route names)
    var pr = Math.max(2, cam.f * 0.19 / dist);
    G.rect(top[0] - pr * 0.95, top[1] - r * 0.1, pr * 1.9, pr * 0.72, '#2f6fbf', 0.95);
    G.rect(top[0] - pr * 0.95, top[1] + r * 0.78, pr * 1.9, pr * 0.72, '#3c9a5f', 0.95);
  }
  if (dist < 45 && b.n) {
    var sz = clamp(cam.f * 0.3 / dist, 7, 13);
    G.label(top[0], top[1] - r * 2.0, b.n, sz, '#ffffff', '#2f6fbf', 0.92, 0);
  }
}
function drawGuard(r, dist) {
  // rails along both edges of a bridge road, z=0.55 & 0.95, cut into <= VSEG pieces and near-clipped per piece
  var pts = r.pts, n = pts.length >> 1;
  for (var side = -1; side <= 1; side += 2) {
    var line = offsetLine(pts, side * (r.w / 2 + 0.05));
    for (var zz = 0; zz < 2; zz++) {
      var z = zz === 0 ? 0.55 : 0.95;
      var gcol = S.night ? '#4b4f56' : fog('#b4b8bd', dist);
      var glw = Math.max(1, cam.f * 0.11 / Math.max(6, dist));
      for (var gi = 0; gi < n - 1; gi++) {
        var gx1 = line[2 * gi], gy1 = line[2 * gi + 1], gx2 = line[2 * gi + 2], gy2 = line[2 * gi + 3];
        var glen = Math.hypot(gx2 - gx1, gy2 - gy1); if (glen < 0.05) { continue; }
        var gk = segCount(glen);
        if (glen / gk > subStats.maxChunk) { subStats.maxChunk = glen / gk; }
        for (var gj = 0; gj < gk; gj++) {
          var ga = gj / gk, gb = (gj + 1) / gk;
          var ax1 = gx1 + (gx2 - gx1) * ga, ay1 = gy1 + (gy2 - gy1) * ga, ax2 = gx1 + (gx2 - gx1) * gb, ay2 = gy1 + (gy2 - gy1) * gb;
          if (ptSegDist(cam.x, cam.y, ax1, ay1, ax2, ay2) < VSKIP) { continue; }
          var sp = projLine3(ax1, ay1, z, ax2, ay2, z);
          if (sp) { G.line(sp, gcol, glw, 0.95); }
        }
      }
    }
    // posts every node
    for (var i = 0; i < n; i++) {
      var px = line[2 * i], py = line[2 * i + 1];
      if (Math.hypot(px - cam.x, py - cam.y) > 120) { continue; }
      var a = projPoint(px, py, 0), c = projPoint(px, py, 1.0);
      if (a && c) { G.line([a[0], a[1], c[0], c[1]], S.night ? '#3c4046' : fog('#8f9398', dist), Math.max(1, cam.f * 0.1 / Math.max(5, dist)), 1); }
    }
  }
}
function drawRoadSign(s, dist) {
  // Korean road-name plate: white rectangle, blue border, black road name, on a grey pole (~3 m)
  var base = projPoint(s.x, s.y, 0), top = projPoint(s.x, s.y, s.h + 0.1);
  if (!base || !top) { return; }
  var poleCol = S.night ? '#2a2d33' : fog('#6f7276', dist);
  G.line([base[0], base[1], top[0], top[1]], poleCol, Math.max(1, cam.f * 0.10 / Math.max(3, dist)), 1);
  var c = projPoint(s.x, s.y, s.h - 0.05);
  if (!c) { return; }
  var hw = cam.f * 1.18 / c[2], hh = cam.f * 0.34 / c[2];
  if (hw < 5 || c[0] < -hw * 2 || c[0] > W_ + hw * 2) { return; }
  var plateC = S.night ? '#d7dde6' : '#f4f6f8';
  G.rect(c[0] - hw, c[1] - hh, hw * 2, hh * 2, plateC, 0.96);
  // blue border (two strokes along top and bottom + sides drawn as a thin rectangle outline via lines)
  var bd = Math.max(1, hw * 0.07), bc = S.night ? '#7fa5d8' : '#1f5fa6';
  G.line([c[0] - hw, c[1] - hh, c[0] + hw, c[1] - hh, c[0] + hw, c[1] + hh, c[0] - hw, c[1] + hh, c[0] - hw, c[1] - hh], bc, bd, 0.95);
  var sz = hh * 1.25;
  if (sz >= 3.2) { G.text(c[0], c[1] + hh * 0.04, s.n, sz, S.night ? '#10161f' : '#16233a', 1, clamp(1.25 - dist / 85, 0.35, 0.98), 1); }
  // brown tourist guide plate under the road-name plate (real landmark name + straight-line distance)
  if (s.tour && dist < 70) {
    var tc = projPoint(s.x, s.y, s.h - 0.72);
    if (tc) {
      var tw2 = cam.f * 1.25 / tc[2], th2 = cam.f * 0.30 / tc[2];
      if (tw2 >= 6) {
        G.rect(tc[0] - tw2, tc[1] - th2, tw2 * 2, th2 * 2, S.night ? '#4a3424' : '#6b4a2e', 0.96);
        G.line([tc[0] - tw2, tc[1] - th2, tc[0] + tw2, tc[1] - th2, tc[0] + tw2, tc[1] + th2, tc[0] - tw2, tc[1] + th2, tc[0] - tw2, tc[1] - th2], '#f0e6d8', Math.max(1, tw2 * 0.05), 0.9);
        var dstr = s.tour.d >= 1000 ? ((s.tour.d / 1000).toFixed(1) + 'km') : (s.tour.d + 'm');
        G.text(tc[0], tc[1] + th2 * 0.04, s.tour.n + ' ' + dstr, th2 * 1.15, '#ffffff', 1, 0.97, 1);
      }
    }
  }
  // blue junction guide board above the road-name plate (three landmark names + distances)
  if (s.guide && dist < 70) {
    var gc = projPoint(s.x, s.y, s.h + 0.86);
    if (gc) {
      var gw2 = cam.f * 1.62 / gc[2], gh2 = cam.f * 0.52 / gc[2];
      if (gw2 >= 8) {
        G.rect(gc[0] - gw2, gc[1] - gh2, gw2 * 2, gh2 * 2, S.night ? '#21406b' : '#1f5fa6', 0.96);
        G.line([gc[0] - gw2, gc[1] - gh2, gc[0] + gw2, gc[1] - gh2, gc[0] + gw2, gc[1] + gh2, gc[0] - gw2, gc[1] + gh2, gc[0] - gw2, gc[1] - gh2], '#f2f5f8', Math.max(1, gw2 * 0.045), 0.9);
        var glsz = gh2 * 0.52;
        for (var gq = 0; gq < s.guide.length; gq++) {
          var gy2 = gc[1] - gh2 * 0.60 + gq * gh2 * 0.60;
          var gd = s.guide[gq].d, gds = gd >= 1000 ? ((gd / 1000).toFixed(1) + 'km') : (gd + 'm');
          G.text(gc[0] - gw2 * 0.88, gy2, s.guide[gq].n, glsz, '#ffffff', 0, 0.97, 1);
          G.text(gc[0] + gw2 * 0.88, gy2, gds, glsz * 0.9, '#ffe9a8', 2, 0.97, 0);
        }
      }
    }
  }
}
function drawSpeedSign(s, dist) {
  // Korean speed-limit sign: white disc, red ring, black limit number on a pole
  var base = projPoint(s.x, s.y, 0), top = projPoint(s.x, s.y, s.h);
  if (!base || !top) { return; }
  G.line([base[0], base[1], top[0], top[1]], S.night ? '#2a2d33' : fog('#6f7276', dist), Math.max(1, cam.f * 0.09 / Math.max(3, dist)), 1);
  var c = projPoint(s.x, s.y, s.h + 0.42);
  if (!c) { return; }
  var r = cam.f * 0.42 / c[2];
  if (r < 2.2 || c[0] < -r * 2 || c[0] > W_ + r * 2) { return; }
  G.circle(c[0], c[1], r, S.night ? '#b34a42' : '#cf3a30', 0.97);
  G.circle(c[0], c[1], r * 0.74, S.night ? '#d9dde2' : '#f6f6f2', 1);
  var sz = r * 0.95;
  if (sz >= 3.6) { G.text(c[0], c[1] + r * 0.02, String(s.lim), sz, '#15191f', 1, 0.97, 1); }
}
function drawLandmarkSign(s, dist) {
  // Korean tourist / place plate: blue panel with white name, white border, on a pole
  var base = projPoint(s.x, s.y, 0), top = projPoint(s.x, s.y, s.h + 0.1);
  if (!base || !top) { return; }
  G.line([base[0], base[1], top[0], top[1]], S.night ? '#2a2d33' : fog('#6c7075', dist), Math.max(1, cam.f * 0.11 / Math.max(3, dist)), 1);
  var c = projPoint(s.x, s.y, s.h - 0.08);
  if (!c) { return; }
  var hw = cam.f * 1.55 / c[2], hh = cam.f * 0.38 / c[2];
  if (hw < 6 || c[0] < -hw * 2 || c[0] > W_ + hw * 2) { return; }
  var bg = S.night ? '#274a7a' : '#1f5fa6';
  G.rect(c[0] - hw, c[1] - hh, hw * 2, hh * 2, bg, 0.96);
  G.line([c[0] - hw, c[1] - hh, c[0] + hw, c[1] - hh, c[0] + hw, c[1] + hh, c[0] - hw, c[1] + hh, c[0] - hw, c[1] - hh], S.night ? '#a9bfe0' : '#f2f5f8', Math.max(1, hw * 0.06), 0.95);
  var sz = hh * 1.12;
  if (sz >= 3.4) { G.text(c[0], c[1] + hh * 0.04, s.n, sz, '#ffffff', 1, clamp(1.3 - dist / 95, 0.3, 0.98), 1); }
}
function drawPoiLabel(po, dist) {
  var p = projPoint(po.x, po.y, 3.9);
  if (!p) { return; }
  if (p[0] < -60 || p[0] > W_ + 60 || dist > 82) { return; }
  var sz = clamp(cam.f * 0.42 / dist, 8, 15);
  var col = po.c === 'a' ? '#2f6fbf' : (po.c === 's' ? '#b8442e' : '#2a7a54');
  if (S.night) { col = mixHex(col, '#ffefc0', 0.25); }
  G.label(p[0], p[1], po.n, sz, '#ffffff', col, clamp(1.15 - dist / 90, 0.2, 0.92), 0);
}
function drawWall(w, dist) {
  var dx = w.x2 - w.x1, dy = w.y2 - w.y1, len = Math.hypot(dx, dy);
  if (len < 0.3) { return; }
  var nx = -dy / len, ny = dx / len;
  if (nx * (cam.x - w.x1) + ny * (cam.y - w.y1) < 0) { nx = -nx; ny = -ny; }
  var nds = nx * SUNX + ny * SUNY;
  var faceCol = shade(w.col, nds, dist);
  var capCol = shade(mixHex(w.col, w.stone ? '#3f3c38' : '#4f4c46', 0.55), nds, dist);
  var lc = fog(mixHex(w.col, '#6b665c', 0.55), dist);
  var rowH = w.stone ? 0.36 : 0.30;
  var rows = Math.floor((w.h - 0.17) / rowH);
  var lw = Math.max(1, cam.f * 0.022 / Math.max(4, dist));
  var cols = Math.floor(len / 0.95);
  // the wall is cut into chunks no longer than VSEG (6 m) so every projected face and every course line is
  // clipped at the near plane on its own, instead of one huge quad stretching past the camera
  var n = segCount(len);
  if (len / n > subStats.maxChunk) { subStats.maxChunk = len / n; }
  subStats.wallFaces++;
  var hx = cam.hx, hy = cam.hy;
  for (var si = 0; si < n; si++) {
    var t0 = si / n, t1 = (si + 1) / n;
    var x1 = w.x1 + dx * t0, y1 = w.y1 + dy * t0, x2 = w.x1 + dx * t1, y2 = w.y1 + dy * t1;
    // keep vertical geometry a little ahead of the eye (see clipSegFwd); this is the near clip of vertical faces
    if (ptSegDist(cam.x, cam.y, x1, y1, x2, y2) < VSKIP) { subStats.wallNearSkip++; continue; }
    var cs = clipSegFwd(x1, y1, x2, y2, VFWD);
    if (!cs) { subStats.wallNearSkip++; continue; }
    x1 = cs[0]; y1 = cs[1]; x2 = cs[2]; y2 = cs[3];
    var sdx = x2 - x1, sdy = y2 - y1, sll = Math.hypot(sdx, sdy) || 1;
    if (sll > 0.1) { x2 += sdx / sll * 0.05; y2 += sdy / sll * 0.05; }   // slight overlap so pieces show no seam
    var scr = proj3([x1, y1, 0, x2, y2, 0, x2, y2, w.h, x1, y1, w.h]);
    if (!scr) { continue; }
    // edge-on pieces (a wall running almost along the view ray right beside the eye) project to thin floating slivers:
    // skip a piece whose projected width is far below its height
    var sbx0 = 1e9, sbx1 = -1e9, sby0 = 1e9, sby1 = -1e9;
    for (var sq = 0; sq < scr.length; sq += 2) { var sxq = scr[sq], syq = scr[sq + 1]; if (sxq < sbx0) { sbx0 = sxq; } if (sxq > sbx1) { sbx1 = sxq; } if (syq < sby0) { sby0 = syq; } if (syq > sby1) { sby1 = syq; } }
    var swq = sbx1 - sbx0, shq = sby1 - sby0;
    if (swq < 2 || (shq > 6 && swq < shq * 0.9)) { subStats.wallEdgeSkip++; continue; }
    subStats.wallChunks++;
    G.poly(scr, faceCol, 1);
    // darker cap along the top
    var cap = proj3([x1, y1, w.h - 0.15, x2, y2, w.h - 0.15, x2, y2, w.h, x1, y1, w.h]);
    if (cap) { G.poly(cap, capCol, 1); }
    // block coursing: horizontal mortar courses, plus staggered joints when close (LOD by distance)
    if (dist < 44) {
      for (var r = 1; r <= rows; r++) {
        var z = r * rowH;
        var ln = projLine3(x1, y1, z, x2, y2, z);
        if (ln) { G.line(ln, lc, lw, 0.5); }
      }
      if (dist < 22 && !w.stone) {
        for (var c = 1; c <= cols; c++) {
          var u = c * 0.95;
          if (u <= t0 * len || u >= t1 * len) { continue; }
          var zl = (c % 2) ? 0.30 : 0.0;
          if (zl + 0.30 > w.h - 0.17) { continue; }
          var jx = w.x1 + dx * (u / len), jy = w.y1 + dy * (u / len);
          var j1 = projPoint(jx, jy, zl), j2 = projPoint(jx, jy, zl + 0.30);
          if (j1 && j2) { G.line([j1[0], j1[1], j2[0], j2[1]], lc, lw, 0.44); }
        }
      }
    }
    // grime at the base
    if (dist < 40) {
      var db = proj3([x1, y1, 0, x2, y2, 0, x2, y2, 0.32, x1, y1, 0.32]);
      if (db) { G.poly(db, fog('#6f6a60', dist), 0.26); }
    }
  }
}
function drawFence(f, dist) {
  var dx = f.x2 - f.x1, dy = f.y2 - f.y1, len = Math.hypot(dx, dy); if (len < 1) { return; }
  var col = S.night ? '#8a7a24' : fog('#e6c022', dist);
  var lw = Math.max(1, cam.f * 0.075 / Math.max(4, dist));
  var n = segCount(len);
  if (len / n > subStats.maxChunk) { subStats.maxChunk = len / n; }
  for (var si = 0; si < n; si++) {
    var t0 = si / n, t1 = (si + 1) / n;
    var x1 = f.x1 + dx * t0, y1 = f.y1 + dy * t0, x2 = f.x1 + dx * t1, y2 = f.y1 + dy * t1;
    if (ptSegDist(cam.x, cam.y, x1, y1, x2, y2) < VSKIP) { continue; }
    var a1 = projLine3(x1, y1, f.h, x2, y2, f.h);
    if (a1) { G.line(a1, col, lw, 0.95); subStats.fenceChunks++; }
    var a0 = projLine3(x1, y1, f.h * 0.5, x2, y2, f.h * 0.5);
    if (a0) { G.line(a0, col, lw * 0.8, 0.9); }
  }
  var nposts = Math.max(2, Math.round(len / 3.2) + 1);
  for (var k = 0; k < nposts; k++) {
    var t = k / (nposts - 1);
    var px = f.x1 + dx * t, py = f.y1 + dy * t;
    var pb = projPoint(px, py, 0), pt = projPoint(px, py, f.h);
    if (pb && pt) { G.line([pb[0], pb[1], pt[0], pt[1]], col, lw, 0.95); }
  }
}
function drawBollard(b, dist) {
  var pb = projPoint(b.x, b.y, 0), pt = projPoint(b.x, b.y, b.h);
  if (!pb || !pt) { return; }
  var col = S.night ? '#5a5d62' : fog('#4a4d52', dist);
  G.line([pb[0], pb[1], pt[0], pt[1]], col, Math.max(1, cam.f * 0.11 / Math.max(3, dist)), 1);
  G.circle(pt[0], pt[1], Math.max(1, cam.f * 0.09 / Math.max(3, dist)), S.night ? '#c9a43a' : fog('#e6c022', dist), 0.95);
}

function drawPlazaProp(p, dist) {
  if (p.planter) {
    // stone planter box with a clipped evergreen shrub
    drawSimpleBox(p.x, p.y, 0.85, 0.85, 0, 0.55, '#a09a90', dist, p.a);
    drawSimpleBox(p.x, p.y, 0.72, 0.72, 0.55, 0.62, '#6b6355', dist, p.a);
    var cc = projPoint(p.x, p.y, 1.07);
    if (cc) {
      var R = cam.f * 0.72 / cc[2];
      if (R > 0.6) {
        var g1 = S.night ? '#1d2b20' : fog('#4c6a45', dist), g2 = S.night ? '#26392a' : fog('#5f8052', dist), g3 = S.night ? '#2f482f' : fog('#74965f', dist);
        G.circle(cc[0], cc[1] + R * 0.1, R * 0.95, g1, 1);
        G.circle(cc[0] - R * 0.18, cc[1] - R * 0.16, R * 0.62, g2, 1);
        G.circle(cc[0] - R * 0.3, cc[1] - R * 0.3, R * 0.3, g3, 0.85);
      }
    }
  } else {
    // bench: wooden seat slats on two dark legs, with a low back
    var sn = Math.sin(p.a), cs = Math.cos(p.a);
    drawSimpleBox(p.x, p.y, 0.95, 0.24, 0.38, 0.46, '#8a6a45', dist, p.a);
    for (var s = -1; s <= 1; s += 2) {
      drawSimpleBox(p.x + cs * 0.78 * s, p.y - sn * 0.78 * s, 0.06, 0.22, 0, 0.38, '#3a3d42', dist, p.a);
    }
    drawSimpleBox(p.x - sn * 0.22, p.y - cs * 0.22, 0.95, 0.05, 0.46, 0.86, '#7d5f3e', dist, p.a);
  }
}

/* ---- hood / dashboard in hood view ---- */
function drawHood() {
  var w = W_, h = H_, i;
  var dark = S.night;
  // dashboard cowl at the very bottom
  G.poly([0, h * 0.952, w, h * 0.952, w, h, 0, h], dark ? '#0a0b0e' : '#15171b', 1);
  G.poly([0, h * 0.952, w, h * 0.952, w, h * 0.962, 0, h * 0.962], dark ? '#1c2028' : '#343941', 0.8);
  // hood: curved top edge (fenders lower, centre arch higher), bottom edge at the cowl
  var lx = w * 0.035, rx = w * 0.965;
  var edge = [];
  var N = 14;
  for (i = 0; i <= N; i++) {
    var t = i / N;
    var x = rx + (lx - rx) * t;
    var arch = Math.sin(Math.PI * t);
    var y = h * (0.905 - 0.040 * arch - 0.006 * arch * t);
    edge.push(x, y);
  }
  var poly = edge.slice();
  poly.push(lx, h * 0.955, rx, h * 0.955);
  // reverse order of bottom for polygon: edge goes right->left, so add bottom right then left
  poly = edge.slice();
  poly.push(lx, h * 0.955, rx, h * 0.955);
  G.poly(poly, dark ? '#0f1116' : '#20242a', 1);
  // sky reflection streaks on the paint
  var i1 = 2 * Math.round(N * 0.76) + 1, i2 = 2 * Math.round(N * 0.68) + 1, i3 = 2 * Math.round(N * 0.32) + 1, i4 = 2 * Math.round(N * 0.24) + 1;
  var s1 = [w * 0.24, edge[i1] + h * 0.012, w * 0.27, edge[i2] + h * 0.012, w * 0.30, h * 0.945, w * 0.22, h * 0.945];
  G.poly(s1, dark ? '#1d2433' : '#55637a', 0.30);
  var s2 = [w * 0.69, edge[i3] + h * 0.012, w * 0.72, edge[i4] + h * 0.012, w * 0.78, h * 0.945, w * 0.71, h * 0.945];
  G.poly(s2, dark ? '#1d2433' : '#55637a', 0.24);
  // hood rim highlight (catches the sky) along the curved edge
  var rim = [];
  for (i = 0; i <= N; i++) { rim.push(edge[2 * i], edge[2 * i + 1] + 0.8); }
  G.line(rim, dark ? '#2b3444' : '#8fa3b8', Math.max(1.5, h * 0.003), 0.55);
  // centre crease
  var cxp = [];
  for (i = 0; i <= 8; i++) { var tt = i / 8; cxp.push(w * (0.5 - 0.012 * tt * tt), h * (0.869 + 0.082 * tt)); }
  G.line(cxp, dark ? '#0a0c10' : '#15181d', Math.max(1, h * 0.0022), 0.7);
  // wiper hint
  G.line([w * 0.10, h * 0.951, w * 0.43, h * 0.928], dark ? '#22262d' : '#3d424a', Math.max(2, h * 0.004), 0.95);
  // instrument binnacle hint in the cowl (two dim gauges under glass)
  var gcx = w * 0.38, gcy = h * 0.975, gr = h * 0.022;
  G.circle(gcx - gr * 1.15, gcy, gr, dark ? '#161a22' : '#232830', 0.9);
  G.circle(gcx + gr * 1.15, gcy, gr, dark ? '#161a22' : '#232830', 0.9);
  G.circle(gcx - gr * 1.15, gcy, gr * 0.62, dark ? '#0c0f15' : '#12151a', 1);
  G.circle(gcx + gr * 1.15, gcy, gr * 0.62, dark ? '#0c0f15' : '#12151a', 1);
  // subtle glass tint at the top edge
  G.rect(0, 0, w, h * 0.03, dark ? '#05070c' : '#0a1018', 0.32);
}

/* ---- cockpit view (third camera): dashboard, cluster, steering wheel, thin A-pillars ---- */
function arcPts(cx, cy, r, a0, a1, n) {
  var p = [];
  n = n || 20;
  for (var i = 0; i <= n; i++) { var a = a0 + (a1 - a0) * i / n; p.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  return p;
}
var cockCache = {};
function cockpitLayout(w, h, narrow, short) {
  // shared geometry of the driver's cabin for every viewport: dashboard line, cluster, nav screen, mirrors, wheel
  var dashTopY = narrow ? 0.755 : 0.742, edgeDrop = narrow ? 0.075 : 0.058;
  var dashTop = function (x) { var u = (x / w) * 2 - 1; return h * (dashTopY - edgeDrop * u * u); };
  var r;
  if (narrow) { r = Math.min(h * 0.056, w * 0.092); }
  else if (short) { r = Math.max(h * 0.056, Math.min(w * 0.042, 38)); }
  else { r = h * 0.056; }
  var ccx = narrow ? w * 0.325 : (short ? w * 0.26 : w * 0.295);
  var ccy = dashTop(ccx) + r * 0.15;
  if (narrow && S.touch) { ccy -= r * 0.10; }
  var pw = r * 4.35, ph = r * 1.58;
  var nx0, ny0, nw, nh;
  if (narrow) { nw = w * 0.40; nh = nw * 0.44; nx0 = w - nw - w * 0.045; ny0 = dashTop(w * 0.5) - nh - h * 0.035; }
  else if (short) { nw = Math.min(w * 0.235, h * 0.50); nh = nw * 0.44; nx0 = w * 0.635; ny0 = h * 0.60; }
  else { nw = w * 0.205; nh = nw * 0.48; nx0 = w * 0.625; ny0 = h * 0.675; }
  var mw = narrow ? w * 0.36 : (short ? w * 0.14 : w * 0.155), mh = mw * 0.295;
  var mx0 = w * 0.5 - mw * 0.5, my0 = narrow ? h * 0.108 : (short ? h * 0.022 : h * 0.026);
  var wR = narrow ? Math.min(h * 0.225, w * 0.36) : (short ? h * 0.215 : h * 0.235);
  var wcx = ccx, wcy = narrow ? h * 1.06 : (short ? h * 1.10 : h * 1.085);
  var smx = 0, smy = narrow ? h * 0.60 : (short ? h * 0.52 : h * 0.555), smw = narrow ? w * 0.052 : (short ? w * 0.035 : w * 0.032), smh = smw * 1.25;
  return { dashTop: dashTop, dashTopY: dashTopY, r: r, ccx: ccx, ccy: ccy, pw: pw, ph: ph, nx0: nx0, ny0: ny0, nw: nw, nh: nh, mx0: mx0, my0: my0, mw: mw, mh: mh, wR: wR, wcx: wcx, wcy: wcy, smx: smx, smy: smy, smw: smw, smh: smh, narrow: narrow, short: short };
}
function rrect(c, x, y, w, h, r) {
  r = Math.min(r, w * 0.5, h * 0.5);
  c.beginPath();
  c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
  c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
}
function paintCockpitStatic(c, w, h, night, L) {
  // static cabin trim, painted once per viewport into an offscreen canvas (blended under the dynamic cluster/nav/mirror)
  var frame = night ? '#05070a' : '#0f1216', dash0 = night ? '#0a0c11' : '#1a1e25', dash1 = night ? '#040508' : '#0b0d11';
  var i, x;
  // faint sheen bands on the windscreen
  c.fillStyle = 'rgba(255,255,255,' + (night ? 0.02 : 0.035) + ')';
  c.beginPath(); c.moveTo(w * 0.24, h * 0.05); c.lineTo(w * 0.34, h * 0.05); c.lineTo(w * 0.14, h * 0.70); c.lineTo(w * 0.05, h * 0.64); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(w * 0.68, h * 0.05); c.lineTo(w * 0.72, h * 0.05); c.lineTo(w * 0.60, h * 0.40); c.lineTo(w * 0.565, h * 0.40); c.closePath(); c.fill();
  // roof header (curved top band)
  var hdC = h * 0.024, hdE = h * 0.058;
  c.fillStyle = frame; c.beginPath(); c.moveTo(0, 0); c.lineTo(w, 0); c.lineTo(w, hdE); c.lineTo(w * 0.86, h * 0.040); c.lineTo(w * 0.5, hdC); c.lineTo(w * 0.14, h * 0.040); c.lineTo(0, hdE); c.closePath(); c.fill();
  c.strokeStyle = night ? '#1a2230' : '#2c343e'; c.lineWidth = Math.max(1, h * 0.0022); c.globalAlpha = 0.8;
  c.beginPath(); c.moveTo(0, hdE); c.lineTo(w * 0.14, h * 0.040); c.lineTo(w * 0.5, hdC); c.lineTo(w * 0.86, h * 0.040); c.lineTo(w, hdE); c.stroke();
  c.globalAlpha = 1;
  // A-pillars (left & right wedges from roof corners down to the dashboard)
  var pw2 = L.narrow ? 0.050 : 0.034;
  var dL = L.dashTop(0), dR = L.dashTop(w);
  c.fillStyle = frame;
  c.beginPath(); c.moveTo(0, hdE * 0.9); c.lineTo(w * pw2, h * 0.040); c.lineTo(w * (pw2 + 0.046), dL - h * 0.02); c.lineTo(0, dL - h * 0.05); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(w, hdE * 0.9); c.lineTo(w * (1 - pw2), h * 0.040); c.lineTo(w * (1 - pw2 - 0.046), dR - h * 0.02); c.lineTo(w, dR - h * 0.05); c.closePath(); c.fill();
  c.strokeStyle = night ? '#161d29' : '#2f3843'; c.lineWidth = Math.max(1, h * 0.002); c.globalAlpha = 0.75;
  c.beginPath(); c.moveTo(w * pw2, h * 0.040); c.lineTo(w * (pw2 + 0.046), dL - h * 0.02); c.stroke();
  c.beginPath(); c.moveTo(w * (1 - pw2), h * 0.040); c.lineTo(w * (1 - pw2 - 0.046), dR - h * 0.02); c.stroke();
  c.globalAlpha = 1;
  // dashboard body: gradient from the soft top edge down into the dark footwell
  var N = 20, i2;
  c.beginPath(); c.moveTo(0, L.dashTop(0));
  for (i2 = 1; i2 <= N; i2++) { x = w * i2 / N; c.lineTo(x, L.dashTop(x)); }
  c.lineTo(w, h); c.lineTo(0, h); c.closePath();
  var gr = c.createLinearGradient(0, h * 0.70, 0, h);
  gr.addColorStop(0, dash0); gr.addColorStop(0.45, dash1); gr.addColorStop(1, night ? '#020304' : '#050608');
  c.fillStyle = gr; c.fill();
  // dashboard top edge sheen
  c.strokeStyle = night ? '#1b2330' : '#4b5563'; c.lineWidth = Math.max(1.5, h * 0.0035); c.globalAlpha = night ? 0.55 : 0.7;
  c.beginPath(); c.moveTo(0, L.dashTop(0));
  for (i2 = 1; i2 <= N; i2++) { x = w * i2 / N; c.lineTo(x, L.dashTop(x)); }
  c.stroke(); c.globalAlpha = 1;
  // stitched leather seam + passenger airbag line
  c.strokeStyle = night ? '#0d1015' : '#2a3038'; c.lineWidth = Math.max(1, h * 0.0018); c.globalAlpha = 0.85;
  c.beginPath(); c.moveTo(w * 0.12, L.dashTop(w * 0.12) + h * 0.035); c.quadraticCurveTo(w * 0.5, L.dashTop(w * 0.5) + h * 0.018, w * 0.90, L.dashTop(w * 0.90) + h * 0.04); c.stroke();
  c.globalAlpha = 1;
  // centre air vents + hazard button (between cluster and nav)
  var vx = (L.ccx + L.pw * 0.5 + L.nx0) * 0.5;
  if (L.nx0 - (L.ccx + L.pw * 0.5) > w * 0.08) {
    c.fillStyle = night ? '#030406' : '#0b0e12'; rrect(c, vx - w * 0.022, L.dashTop(vx) + h * 0.035, w * 0.044, h * 0.045, 4); c.fill();
    c.fillStyle = night ? '#0a0d13' : '#1c2128';
    for (i2 = 0; i2 < 3; i2++) { c.fillRect(vx - w * 0.018, L.dashTop(vx) + h * 0.042 + i2 * h * 0.011, w * 0.036, h * 0.0045); }
  }
  // instrument cluster bezel
  c.fillStyle = night ? '#050608' : '#0b0d11'; rrect(c, L.ccx - L.pw * 0.5, L.ccy - L.ph * 0.5, L.pw, L.ph, L.r * 0.28); c.fill();
  c.strokeStyle = night ? '#2a3442' : '#3d4755'; c.lineWidth = Math.max(1, h * 0.0016); c.globalAlpha = 0.8;
  rrect(c, L.ccx - L.pw * 0.5 + 1, L.ccy - L.ph * 0.5 + 1, L.pw - 2, L.ph - 2, L.r * 0.26); c.stroke(); c.globalAlpha = 1;
  // navigation screen bezel
  c.fillStyle = night ? '#040507' : '#080a0d'; rrect(c, L.nx0 - 5, L.ny0 - 5, L.nw + 10, L.nh + 10, 8); c.fill();
  c.strokeStyle = night ? '#303a46' : '#4a5562'; c.lineWidth = 1.4; c.globalAlpha = 0.85;
  rrect(c, L.nx0 - 3.5, L.ny0 - 3.5, L.nw + 7, L.nh + 7, 7); c.stroke(); c.globalAlpha = 1;
  // steering column shroud under the cluster
  c.fillStyle = night ? '#050608' : '#0d1014';
  c.beginPath(); c.ellipse(L.wcx, L.wcy + L.wR * 0.10, L.wR * 0.62, L.wR * 0.55, 0, Math.PI, Math.PI * 2); c.fill();
  // rear-view mirror housing + stalk to the roof
  c.fillStyle = frame;
  c.beginPath(); c.moveTo(w * 0.5 - w * 0.035, 0); c.lineTo(w * 0.5 + w * 0.035, 0); c.lineTo(w * 0.5 + w * 0.02, L.my0 + 2); c.lineTo(w * 0.5 - w * 0.02, L.my0 + 2); c.closePath(); c.fill();
  c.fillStyle = night ? '#07090d' : '#101318'; rrect(c, L.mx0 - 5, L.my0 - 4, L.mw + 10, L.mh + 8, 7); c.fill();
  c.strokeStyle = night ? '#252e3a' : '#39424e'; c.lineWidth = 1.2; c.globalAlpha = 0.9;
  rrect(c, L.mx0 - 3, L.my0 - 2, L.mw + 6, L.mh + 4, 5); c.stroke(); c.globalAlpha = 1;
  // left door mirror (outside, small pale glass with a hint of the road behind)
  var sx = L.smx, sy = L.smy, sw = L.smw, sh = L.smh;
  c.fillStyle = night ? '#0a0c10' : '#15181d'; rrect(c, sx - sw * 0.5, sy - sh * 0.32, sw, sh, sw * 0.22); c.fill();
  c.fillStyle = night ? '#14212f' : '#8fa5b8'; rrect(c, sx - sw * 0.38, sy - sh * 0.24, sw * 0.76, sh * 0.78, sw * 0.14); c.fill();
  c.fillStyle = night ? '#0c141d' : '#5d6b78';
  c.beginPath(); c.moveTo(sx - sw * 0.30, sy + sh * 0.42); c.lineTo(sx + sw * 0.30, sy + sh * 0.42); c.lineTo(sx + sw * 0.12, sy + sh * 0.02); c.lineTo(sx - sw * 0.10, sy + sh * 0.02); c.closePath(); c.fill();
  // lower door/window sill hint
  c.fillStyle = night ? '#050709' : '#0e1115';
  c.beginPath(); c.moveTo(0, L.dashTop(0) - h * 0.05); c.lineTo(w * 0.10, L.dashTop(w * 0.10) - h * 0.02); c.lineTo(w * 0.12, L.dashTop(w * 0.12) + h * 0.03); c.lineTo(0, L.dashTop(0) + h * 0.02); c.closePath(); c.fill();
}
function emitCockpitStaticOps(w, h, night, L) {
  // headless fallback: a compact op set describing the same static cabin trim (no canvas available)
  var frame = night ? '#05070a' : '#0f1216', dashCol = night ? '#06080c' : '#12161b';
  G.poly([0, 0, w, 0, w, h * 0.056, w * 0.5, h * 0.024, 0, h * 0.056], frame, 1);
  G.poly([0, h * 0.05, w * 0.05, h * 0.04, w * 0.095, L.dashTop(0) - h * 0.02, 0, L.dashTop(0) - h * 0.05], frame, 1);
  G.poly([w, h * 0.05, w * 0.95, h * 0.04, w * 0.905, L.dashTop(w) - h * 0.02, w, L.dashTop(w) - h * 0.05], frame, 1);
  var N = 14, dp = [], i;
  for (i = 0; i <= N; i++) { var x = w * i / N; dp.push(x, L.dashTop(x)); }
  dp.push(w, h, 0, h);
  G.poly(dp, dashCol, 1);
  G.rect(L.ccx - L.pw * 0.5, L.ccy - L.ph * 0.5, L.pw, L.ph, night ? '#050608' : '#0b0d11', 1);
  G.rect(L.nx0 - 5, L.ny0 - 5, L.nw + 10, L.nh + 10, night ? '#040507' : '#080a0d', 1);
  G.rect(L.mx0 - 5, L.my0 - 4, L.mw + 10, L.mh + 8, night ? '#07090d' : '#101318', 1);
  G.rect(L.smx - L.smw * 0.5, L.smy - L.smh * 0.32, L.smw, L.smh, night ? '#0a0c10' : '#15181d', 1);
}
function getCockpitStatic(w, h, night, L) {
  if (typeof document === 'undefined') { return null; }
  var key = Math.round(w) + 'x' + Math.round(h) + (night ? 'n' : 'd');
  if (cockCache[key]) { return cockCache[key]; }
  var dpr = Math.min(G.dpr || 1, 2), cv;
  try { cv = document.createElement('canvas'); } catch (e) { return null; }
  cv.width = Math.max(1, Math.round(w * dpr)); cv.height = Math.max(1, Math.round(h * dpr));
  var c = cv.getContext('2d'); if (!c) { return null; }
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  paintCockpitStatic(c, w, h, night, L);
  var keys = Object.keys(cockCache);
  if (keys.length > 5) { delete cockCache[keys[0]]; }
  cockCache[key] = cv;
  return cv;
}
function renderMirrorPass() {
  // low-resolution rear view for the interior mirror: a tiny second pass (180x54) with a short draw distance,
  // updated every third frame. No pedestrians, signs, train, POI labels or road markings in this pass.
  if (typeof document === 'undefined' || !G.ctx) { return; }
  if (!G.mirrorCv) {
    try {
      G.mirrorCv = document.createElement('canvas'); G.mirrorCv.width = 180; G.mirrorCv.height = 54;
      G.mirrorCtx = G.mirrorCv.getContext('2d');
    } catch (e) { G.mirrorCv = null; return; }
    if (!G.mirrorCtx) { return; }
  }
  var mainOps = G.ops, mainCtx = G.ctx, mainW = W_, mainH = H_, mainGW = G.W, mainGH = G.H;
  var mc = G.mirrorCtx;
  mc.setTransform(1, 0, 0, 1, 0, 0); mc.clearRect(0, 0, 180, 54);
  G.ops = []; G.ctx = mc; G.W = W_ = 180; G.H = H_ = 54;
  var c = S.car;
  cam.x = c.x + Math.sin(c.a) * 0.25; cam.y = c.y + Math.cos(c.a) * 0.25; cam.z = 1.40;
  cam.yaw = S.camYaw + Math.PI;
  cam.pitch = 0.055; cam.fov = 66 * DEG;
  cam.hx = Math.sin(cam.yaw); cam.hy = Math.cos(cam.yaw); cam.rx = Math.cos(cam.yaw); cam.ry = -Math.sin(cam.yaw);
  var sp2 = Math.sin(cam.pitch), cp2 = Math.cos(cam.pitch);
  cam.fx = cam.hx * cp2; cam.fy = cam.hy * cp2; cam.fz = -sp2;
  cam.ux = cam.hx * sp2; cam.uy = cam.hy * sp2; cam.uz = cp2;
  cam.f = (H_ * 0.5) / Math.tan(cam.fov * 0.5);
  cam.horizon = H_ * 0.5 - cam.f * Math.tan(cam.pitch);
  cam.DD = 165; cam.fogA = 55; cam.fogB = 160; cam.narrow = false; cam.short = true;
  cam.latK = Math.tan(cam.fov * 0.5) * (W_ / H_) * 1.06 + 0.05;
  S.mirror = true;
  drawSky(); drawHills(); drawGroundBase(); drawGroundLayers(); drawShadows(); collectAndDrawVertical();
  S.mirror = false;
  flush();
  G.ops = mainOps; G.ctx = mainCtx; G.W = mainGW; G.H = mainGH; W_ = mainW; H_ = mainH;
  G.mirrorFrame = pedFrameNo;
  setupCam();   // restore the main driver camera (the mirror pass overwrote cam.*)
}
function drawCockpit() {
  var w = W_, h = H_, c = S.car, narrow = cam.narrow || w < 560, short = cam.short;
  var night = S.night;
  var steer = c.steer || 0;
  var kmh = Math.abs(c.v) * 3.6;
  var thr = (S.keys.ArrowUp || S.keys.KeyW) ? 1 : 0;
  var L = cockpitLayout(w, h, narrow, short);
  var r = L.r, ccx = L.ccx, ccy = L.ccy;
  // ---- static cabin trim: offscreen canvas (one drawImage op) or a compact op fallback in headless tests ----
  var scv = getCockpitStatic(w, h, night, L);
  if (scv) { G.image(scv, 0, 0, w, h); }
  else { emitCockpitStaticOps(w, h, night, L); }
  // ---- night ambience: soft warm glow behind the cluster and the nav screen ----
  if (night) {
    G.circle(ccx, ccy, r * 2.7, '#ffb347', 0.06);
    G.circle(ccx - r * 1.1, ccy + r * 0.05, r * 1.5, '#ffb347', 0.05);
    G.circle(L.nx0 + L.nw * 0.5, L.ny0 + L.nh * 0.5, Math.max(L.nw, L.nh) * 0.62, '#ffb347', 0.045);
  }
  var txtC = night ? '#ffe2b0' : '#f3f6f9', dimC = night ? '#c9a26a' : '#8f9ba8', accC = night ? '#ff9d45' : '#4da3ff';
  var i, x;
  // ---- digital instrument cluster: speed digits, gear, odometer, rpm arc, temp/fuel arc ----
  var dispC = night ? '#0c0a09' : '#0a0c10';
  G.rect(ccx - L.pw * 0.5 + r * 0.18, ccy - L.ph * 0.5 + r * 0.16, L.pw - r * 0.36, L.ph - r * 0.32, dispC, night ? 0.55 : 0.35);
  // left rpm arc
  var rpm = clamp(0.85 + Math.abs(c.v) * 0.155 + thr * 0.45, 0.8, 7.6);
  var ax = ccx - r * 1.42, ay = ccy + r * 0.02;
  G.line(arcPts(ax, ay, r * 0.62, Math.PI * 0.72, Math.PI * 2.28, 18), night ? '#3a2f22' : '#2a323c', Math.max(1.5, r * 0.085), 0.9);
  G.line(arcPts(ax, ay, r * 0.62, Math.PI * 0.72, Math.PI * 0.72 + Math.PI * 1.56 * clamp(rpm / 8, 0, 1), 14), accC, Math.max(1.5, r * 0.085), 0.95);
  G.text(ax, ay + r * 0.02, String(Math.round(rpm)), r * 0.40, txtC, 1, 1, 1);
  G.text(ax, ay + r * 0.40, 'RPM', r * 0.17, dimC, 1, 0.9, 0);
  // right arc (coolant / fuel style)
  var bx = ccx + r * 1.42, by = ccy + r * 0.02;
  G.line(arcPts(bx, by, r * 0.62, Math.PI * 0.72, Math.PI * 2.28, 18), night ? '#3a2f22' : '#2a323c', Math.max(1.5, r * 0.085), 0.9);
  G.line(arcPts(bx, by, r * 0.62, Math.PI * 0.72, Math.PI * 0.72 + Math.PI * 1.56 * 0.62, 14), night ? '#e0b27a' : '#7fb0d8', Math.max(1.5, r * 0.085), 0.9);
  G.text(bx, by + r * 0.02, 'D', r * 0.42, txtC, 1, 1, 1);
  G.text(bx, by + r * 0.40, '기어', r * 0.17, dimC, 1, 0.9, 0);
  // speed digits (centre)
  G.text(ccx, ccy - r * 0.22, String(Math.round(kmh)), r * 0.96, txtC, 1, 1, 1);
  G.text(ccx, ccy + r * 0.36, 'km/h', r * 0.30, dimC, 1, 0.95, 0);
  G.text(ccx, ccy + r * 0.66, '12,458 km', r * 0.22, dimC, 1, 0.85, 0);
  // ---- navigation screen: local mini map + next destination name / distance / turn hint ----
  var nx0 = L.nx0, ny0 = L.ny0, nw = L.nw, nh = L.nh;
  G.rect(nx0, ny0, nw, nh, night ? '#0a1520' : '#0d1b26', 0.97);
  // destination: mission target, or the nearest real landmark in free drive
  var destN = '', destX = 0, destY = 0, hasDest = false;
  if (S.mode === 'mission' && S.mission && S.mission.targets && S.mission.targets[S.mission.idx]) {
    var mt = S.mission.targets[S.mission.idx]; destN = mt.name; destX = mt.x; destY = mt.y; hasDest = true;
  } else {
    var bdL = 1e9, bkL = null;
    for (var li = 0; li < LANDMARKS.length; li++) { var LM = M.landmarks[LANDMARKS[li][0]]; if (!LM) { continue; } var dl = Math.hypot(LM[0] - c.x, LM[1] - c.y); if (dl < bdL) { bdL = dl; bkL = LANDMARKS[li][1]; destX = LM[0]; destY = LM[1]; } }
    if (bkL) { destN = bkL; hasDest = true; }
  }
  var ddst = hasDest ? Math.hypot(destX - c.x, destY - c.y) : 0;
  var mapX = nx0 + nh * 0.06, mapW = nw * 0.56;
  // local mini map: nearby road segments around the car, scaled to fit
  var scale = (nh * 0.66) / 150;     // +-75 m visible
  var cnt = 0;
  for (var mi = 0; mi < miniSegs.length && cnt < 26; mi++) {
    var ms = miniSegs[mi];
    if (Math.abs(ms.x1 - c.x) > 80 && Math.abs(ms.x2 - c.x) > 80) { continue; }
    if (Math.abs(ms.y1 - c.y) > 80 && Math.abs(ms.y2 - c.y) > 80) { continue; }
    var sx1 = mapX + mapW * 0.5 + (ms.x1 - c.x) * scale, sy1 = ny0 + nh * 0.5 - (ms.y1 - c.y) * scale;
    var sx2 = mapX + mapW * 0.5 + (ms.x2 - c.x) * scale, sy2 = ny0 + nh * 0.5 - (ms.y2 - c.y) * scale;
    if ((sx1 < mapX - 4 && sx2 < mapX - 4) || (sx2 > mapX + mapW + 4 && sx1 > mapX + mapW + 4)) { continue; }
    G.line([sx1, sy1, sx2, sy2], ms.major ? (night ? '#5c7ea6' : '#7f9fc2') : (night ? '#324a62' : '#425a70'), ms.major ? Math.max(1.4, nh * 0.035) : Math.max(1, nh * 0.022), 0.9);
    cnt++;
  }
  // car arrow on the map (points up, rotated by heading relative to north)
  var amx = mapX + mapW * 0.5, amy = ny0 + nh * 0.5, fa = -c.a;
  var afx = Math.sin(fa), afy = -Math.cos(fa), afrx = Math.cos(fa), afry = Math.sin(fa), al = Math.max(4, nh * 0.10);
  G.poly([amx + afx * al, amy + afy * al, amx - afx * al * 0.6 + afrx * al * 0.62, amy - afy * al * 0.6 + afry * al * 0.62, amx - afx * al * 0.25, amy - afy * al * 0.25, amx - afx * al * 0.6 - afrx * al * 0.62, amy - afy * al * 0.6 - afry * al * 0.62], '#ff5a4a', 1);
  // route line from the car toward the destination (short guide line)
  if (hasDest) {
    var rdx = destX - c.x, rdy = destY - c.y, rl2 = Math.hypot(rdx, rdy) || 1;
    var rl3 = Math.min(rl2, 60);
    G.line([amx, amy, mapX + mapW * 0.5 + rdx / rl2 * rl3 * scale, ny0 + nh * 0.5 - rdy / rl2 * rl3 * scale], night ? '#3f8fd8' : '#2f7fd0', Math.max(1.6, nh * 0.04), 0.9);
  }
  // right info column: destination name, distance, turn hint
  var infoX = nx0 + mapW + nw * 0.045;
  G.text(infoX, ny0 + nh * 0.24, '다음 목적지', Math.max(5, nh * 0.095), dimC, 0, 0.9, 0);
  if (hasDest) {
    var nameSz = Math.max(6, nh * 0.15);
    G.text(infoX, ny0 + nh * 0.46, destN, nameSz, '#ffffff', 0, 1, 1);
    var diffAng = Math.atan2(Math.sin(Math.atan2(destX - c.x, destY - c.y) - S.camYaw), Math.cos(Math.atan2(destX - c.x, destY - c.y) - S.camYaw));
    var hint = '직진', harr = '↑';
    if (Math.abs(diffAng) > 2.45) { hint = '유턴'; harr = '↶'; }
    else if (diffAng > 0.42) { hint = '우회전'; harr = '↱'; }
    else if (diffAng < -0.42) { hint = '좌회전'; harr = '↰'; }
    G.text(infoX, ny0 + nh * 0.70, harr + ' ' + hint + ' · ' + Math.round(ddst) + 'm', Math.max(6, nh * 0.135), night ? '#8fd0ff' : '#5fb8ff', 0, 1, 1);
  }
  // current road name in the corner of the nav screen
  if (c.road) { G.text(nx0 + nw - Math.max(4, nw * 0.02), ny0 + nh * 0.12, c.road, Math.max(5, nh * 0.095), dimC, 2, 0.9, 0); }
  // ---- interior rear-view mirror: live low-res rear view (a cached canvas image), else a simple glass look ----
  var mx0 = L.mx0, my0 = L.my0, mw = L.mw, mh = L.mh;
  if (G.mirrorCv && G.ctx) {
    G.image(G.mirrorCv, mx0, my0, mw, mh);
    G.poly([mx0 + mw * 0.06, my0, mx0 + mw * 0.34, my0, mx0 + mw * 0.16, my0 + mh, mx0 - mw * 0.10, my0 + mh], '#ffffff', night ? 0.05 : 0.09);
  } else {
    G.rect(mx0, my0, mw, mh, night ? '#0b1422' : '#31485f', 0.94);
    G.poly([mx0, my0 + mh * 0.56, mx0 + mw, my0 + mh * 0.56, mx0 + mw, my0 + mh, mx0, my0 + mh], night ? '#0d1118' : '#4c5661', 0.95);
    G.poly([mx0 + mw * 0.40, my0 + mh, mx0 + mw * 0.60, my0 + mh, mx0 + mw * 0.53, my0 + mh * 0.56, mx0 + mw * 0.47, my0 + mh * 0.56], night ? '#161b24' : '#6c7884', 0.9);
    G.poly([mx0 + mw * 0.08, my0, mx0 + mw * 0.34, my0, mx0 + mw * 0.16, my0 + mh, mx0 - mw * 0.10, my0 + mh], '#ffffff', night ? 0.04 : 0.08);
  }
  // ---- steering wheel (rim turns with the steering input; three spokes + hub rotate with it) ----
  var wR = L.wR, wcx = L.wcx, wcy = L.wcy, rot = steer * 5.4;
  var rimCol = night ? '#16191f' : '#22262d', rimHi = night ? '#465062' : '#6b7684';
  var rimW = Math.max(7, wR * 0.125);
  G.line(arcPts(wcx, wcy, wR, Math.PI * 0.84, Math.PI * 2.16, 30), rimCol, rimW, 1);
  G.line(arcPts(wcx, wcy, wR + rimW * 0.26, Math.PI * 1.10, Math.PI * 1.78, 16), rimHi, Math.max(1.5, rimW * 0.15), night ? 0.55 : 0.8);
  G.line(arcPts(wcx, wcy, wR - rimW * 0.34, Math.PI * 1.10, Math.PI * 1.78, 16), night ? '#090b0f' : '#13161b', Math.max(1.5, rimW * 0.14), 0.7);
  var mAng = Math.PI * 1.5 + rot;
  G.line([wcx + Math.cos(mAng) * (wR - rimW * 0.40), wcy + Math.sin(mAng) * (wR - rimW * 0.40), wcx + Math.cos(mAng) * (wR + rimW * 0.40), wcy + Math.sin(mAng) * (wR + rimW * 0.40)], night ? '#b8bfc9' : '#d7dde4', Math.max(1.5, rimW * 0.16), 0.85);
  var spokeW = Math.max(6, wR * 0.18), spokeCol = night ? '#1a1f27' : '#2a3038';
  for (var sp = 0; sp < 3; sp++) {
    var sAn = Math.PI * (210 / 180) + sp * Math.PI * (120 / 180) + rot;
    var ex2 = wcx + Math.cos(sAn) * wR * 0.97, ey2 = wcy + Math.sin(sAn) * wR * 0.97;
    G.line([wcx + Math.cos(sAn) * wR * 0.12, wcy + Math.sin(sAn) * wR * 0.12, ex2, ey2], spokeCol, spokeW, 1);
    G.line([wcx + Math.cos(sAn) * wR * 0.36, wcy + Math.sin(sAn) * wR * 0.36, ex2, ey2], night ? '#333c49' : '#48525f', Math.max(1.2, spokeW * 0.20), 0.65);
  }
  G.circle(wcx, wcy, wR * 0.30, rimHi, 1);
  G.circle(wcx, wcy, wR * 0.27, night ? '#14181d' : '#1e232a', 1);
  // left/right spoke button pods (small dark blocks near the hub, rotating with the wheel)
  for (var bp2 = -1; bp2 <= 1; bp2 += 2) {
    var bAn = rot + (bp2 > 0 ? 0 : Math.PI);
    var px2 = wcx + Math.cos(bAn) * wR * 0.56, py2 = wcy + Math.sin(bAn) * wR * 0.56;
    G.circle(px2, py2, wR * 0.10, night ? '#20262f' : '#2c333d', 0.95);
  }
}

/* ================= HUD ================= */
function drawHUD() {
  var w = W_, h = H_, c = S.car;
  var kmh = Math.round(Math.abs(c.v) * 3.6);
  var narrow = cam.narrow;
  S.touchBtns = [];
  // ---- speed panel (in cockpit view on wide screens the gauges already show speed; keep it on phone layouts) ----
  var showSpeed = !(S.view === 2 && !narrow && !S.touch);
  if (showSpeed) {
    var spW = narrow ? 112 : 148, spH = narrow ? 62 : 82;
    var spx = 14, spy = S.touch ? 14 + (S.mode === 'mission' ? (narrow ? 78 : 86) : 42) : h - spH - 16;
    G.rect(spx, spy, spW, spH, '#0e1218', 0.62);
    G.rect(spx, spy, 4, spH, '#ffb703', 0.95);
    G.text(spx + spW - 12, spy + spH * 0.42, String(kmh), narrow ? 30 : 40, '#ffffff', 2, 1, 1);
    G.text(spx + spW - 12, spy + spH * 0.82, 'km/h', narrow ? 11 : 13, '#c9d2dc', 2, 0.95, 0);
  }
  // ---- road name ----
  var rn = c.road;
  if (rn) {
    var rsz = narrow ? 13 : 16;
    var rw = textWidth(rn, rsz) + 26;
    G.rect(14, 14, rw, rsz + 16, '#0e1218', 0.55);
    G.rect(14, 14, 4, rsz + 16, '#4da3ff', 0.9);
    G.text(14 + 14, 14 + (rsz + 16) / 2, rn, rsz, '#ffffff', 0, 1, 1);
  }
  if (!c.onRoad) {
    G.label(w * 0.5, h * 0.22, '도로 밖 · 서행', narrow ? 13 : 16, '#1b1300', '#ffcf4a', 0.95, 1);
  }
  // ---- real landmark approach banner (only when a real OSM landmark is nearby) ----
  if (S.state === 'drive') {
    var lmNear = null, lmD2 = 66 * 66;
    for (var li = 0; li < LANDMARKS.length; li++) {
      var LM = M.landmarks[LANDMARKS[li][0]]; if (!LM) { continue; }
      var dxm = LM[0] - c.x, dym = LM[1] - c.y, dm2 = dxm * dxm + dym * dym;
      if (dm2 < lmD2) { lmD2 = dm2; lmNear = LANDMARKS[li][1]; }
    }
    if (lmNear) {
      var bsz = narrow ? 13 : 16, bym = (S.mode === 'mission' && !narrow) ? 98 : (narrow ? 46 : 54);
      var bl = textWidth(lmNear, bsz) + 46;
      G.rect(w * 0.5 - bl / 2, bym - 17, bl, 34, '#0e2a4d', 0.72);
      G.rect(w * 0.5 - bl / 2, bym - 17, 4, 34, '#4da3ff', 0.95);
      G.text(w * 0.5, bym, '◆ ' + lmNear, bsz, '#ffffff', 1, 0.96, 1);
    }
  }
  // ---- mission panel ----
  if (S.mode === 'mission' && S.mission) {
    var ms = S.mission, tgt = ms.targets[ms.idx];
    if (tgt) {
      var mw = Math.min(w - 28, narrow ? 250 : 360), mh = narrow ? 58 : 68;
      var mx = (w - mw) / 2, my = 12;
      G.rect(mx, my, mw, mh, '#0e1218', 0.66);
      G.rect(mx, my, mw, 4, '#ffb703', 0.95);
      var tl = Math.max(0, ms.timeLeft);
      var urgent = tl < 6;
      G.text(mx + 12, my + mh * 0.34, '배달 ' + (ms.idx + 1) + '/5 · ' + tgt.name, narrow ? 14 : 17, '#ffffff', 0, 1, 1);
      G.text(mx + mw - 12, my + mh * 0.34, Math.ceil(tl) + '초', narrow ? 15 : 19, urgent ? '#ff6b5e' : '#ffd24a', 2, 1, 1);
      G.text(mx + 12, my + mh * 0.76, '점수 ' + ms.score + ' · ' + Math.round(tgt.dist) + 'm', narrow ? 12 : 14, '#c9d2dc', 0, 0.95, 0);
    }
  }
  // ---- minimap ----
  if (S.minimap) drawMinimap();
  // ---- notices (drive only: never over the start / pause / result screens) ----
  if (S.noticeT > 0 && S.state === 'drive') {
    var al = clamp(S.noticeT / 0.6, 0, 1);
    var nsz = narrow ? 14 : 19;
    G.label(w * 0.5, h * 0.78, S.notice, nsz, '#ffffff', '#b03020', al, 1);
  }
  // ---- touch controls ----
  if (S.touch) {
    // short landscape (e.g. 844x390): buttons stay in the two lower corners, clear of the road centre
    var shortL = cam.short && !narrow;
    var br = narrow ? 36 : (shortL ? 34 : 42), by = shortL ? (h - 14 - br) : (h - 64 - 22);
    var mmSize = narrow ? 112 : (cam.short ? 104 : 168), mmM = narrow ? 10 : (cam.short ? 10 : 16);
    var mmBottom = S.minimap ? (mmM + mmSize) : mmM;
    var pbr = narrow ? 24 : (shortL ? 22 : 26), pbx = w - mmM - pbr, pby = mmBottom + 10 + pbr;
    var btns;
    if (shortL) {
      var hbrS = 26, gapp = 10, cxL = 12 + br, cxR = w - 16 - br;
      btns = [
        [cxL, by, br, 'ArrowLeft', '◀'], [cxL + br * 2 + gapp, by, br, 'ArrowRight', '▶'],
        [cxR, by, br + 4, 'ArrowUp', '▲'], [cxR - br * 2 - gapp, by, br, 'ArrowDown', '▼'],
        [cxR - 2 * (br * 2 + gapp), by, hbrS, 'Space', '핸드'],
        [pbx, pby, pbr, 'Pause', '']
      ];
    } else {
      var hbx = Math.round(w * 0.5), hby = by - br - (narrow ? 24 : 20), hbr = narrow ? 27 : 31;
      btns = [
        [64, by, br, 'ArrowLeft', '◀'], [64 + br * 2 + 14, by, br, 'ArrowRight', '▶'],
        [w - 64, by, br + 4, 'ArrowUp', '▲'], [w - 64 - br * 2 - 18, by, br, 'ArrowDown', '▼'],
        [hbx, hby, hbr, 'Space', '핸드'],
        [pbx, pby, pbr, 'Pause', '']
      ];
    }
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i], down = !!S.keys[b[3]];
      if (b[3] === 'Pause') {
        G.circle(b[0], b[1], b[2], '#0e1218', 0.72);
        var pw = Math.max(2.4, b[2] * 0.16), ph2 = b[2] * 0.36;
        G.line([b[0] - b[2] * 0.28, b[1] - ph2, b[0] - b[2] * 0.28, b[1] + ph2], '#ffffff', pw, 0.95);
        G.line([b[0] + b[2] * 0.28, b[1] - ph2, b[0] + b[2] * 0.28, b[1] + ph2], '#ffffff', pw, 0.95);
      } else {
        G.circle(b[0], b[1], b[2], down ? '#ffb703' : '#0e1218', down ? 0.85 : 0.55);
        G.text(b[0], b[1], b[4], (b[3] === 'Space' ? b[2] * 0.56 : b[2] * 0.8), down ? '#1b1300' : '#ffffff', 1, 0.95, b[3] === 'Space' ? 1 : 0);
      }
      S.touchBtns.push({ x: b[0], y: b[1], r: b[2] + 10, code: b[3] });
    }
  }
  // ---- view / mode hints ----
  if (S.state === 'drive') {
    if (!narrow && !cam.short) {
      G.text(w - 14, h - 16, 'C 시점 · M 미니맵 · R 복귀 · N ' + (S.night ? '주간' : '야간') + ' · P 일시정지', 12, '#ffffff', 2, 0.55, 0);
    }
  }
}
function drawMinimap() {
  var w = W_, h = H_, narrow = cam.narrow;
  var size = narrow ? 112 : (cam.short ? 104 : 168), m = narrow ? 10 : (cam.short ? 10 : 16);
  var x0 = w - size - m, y0 = m;
  var cx = x0 + size / 2, cy = y0 + size / 2;
  var R = narrow ? 130 : 185; // metres shown from centre to edge
  var sc = (size / 2) / R;
  G.rect(x0 - 2, y0 - 2, size + 4, size + 4, '#0e1218', 0.72);
  G.rect(x0, y0, size, size, '#1c2634', 0.85);
  var c = S.car, k, i;
  // water areas
  for (i = 0; i < areas.length; i++) {
    var a = areas[i];
    if (a.t !== 'water') { continue; }
    if (a.maxx < c.x - R || a.minx > c.x + R || a.maxy < c.y - R || a.miny > c.y + R) { continue; }
    var poly = [];
    for (k = 0; k < a.pts.length; k += 2) {
      var sx = cx + (a.pts[k] - c.x) * sc, sy = cy - (a.pts[k + 1] - c.y) * sc;
      poly.push(clamp(sx, x0 + 1, x0 + size - 1), clamp(sy, y0 + 1, y0 + size - 1));
    }
    G.poly(poly, '#2f5f88', 0.9);
  }
  for (i = 0; i < streams.length; i++) {
    var st = streams[i];
    var line = [];
    for (k = 0; k < st.pts.length; k += 2) {
      var wx = st.pts[k], wy = st.pts[k + 1];
      if (Math.abs(wx - c.x) > R + 40 || Math.abs(wy - c.y) > R + 40) { if (line.length >= 4) { G.line(line, '#3f79a8', 3, 0.9); } line = []; continue; }
      line.push(cx + (wx - c.x) * sc, cy - (wy - c.y) * sc);
    }
    if (line.length >= 4) { G.line(line, '#3f79a8', narrow ? 2.5 : 3.5, 0.9); }
  }
  // roads
  var cxm = Math.floor(c.x / MCELL), cym = Math.floor(c.y / MCELL), seen = [];
  var rad = Math.ceil(R / MCELL) + 1;
  for (var gx = cxm - rad; gx <= cxm + rad; gx++) {
    for (var gy = cym - rad; gy <= cym + rad; gy++) {
      var arr = getGrid(miniGrid, gx, gy); if (!arr) { continue; }
      for (i = 0; i < arr.length; i++) {
        var s = arr[i];
        var ax = cx + (s.x1 - c.x) * sc, ay = cy - (s.y1 - c.y) * sc, bx = cx + (s.x2 - c.x) * sc, by = cy - (s.y2 - c.y) * sc;
        if ((ax < x0 && bx < x0) || (ax > x0 + size && bx > x0 + size) || (ay < y0 && by < y0) || (ay > y0 + size && by > y0 + size)) { continue; }
        G.line([ax, ay, bx, by], s.major ? '#d5dae2' : '#8e97a4', s.major ? (narrow ? 1.5 : 2.2) : (narrow ? 0.8 : 1.1), 0.9);
      }
    }
  }
  // mission target
  if (S.mode === 'mission' && S.mission && S.mission.targets[S.mission.idx]) {
    var tgt = S.mission.targets[S.mission.idx];
    var tx = clamp(cx + (tgt.x - c.x) * sc, x0 + 7, x0 + size - 7), ty = clamp(cy - (tgt.y - c.y) * sc, y0 + 7, y0 + size - 7);
    var pu = (S.t * 2) % 1;
    G.circle(tx, ty, 5 + pu * 9, '#ffd24a', 0.35 * (1 - pu));
    G.circle(tx, ty, narrow ? 4 : 5.5, '#ffd24a', 1);
    G.circle(tx, ty, narrow ? 1.8 : 2.4, '#7a3b00', 1);
  }
  // car arrow
  var ang = c.a, dx = Math.sin(ang), dy = -Math.cos(ang), rx = Math.cos(ang), ry = Math.sin(ang);
  var L = narrow ? 7 : 9;
  G.poly([cx + dx * L, cy + dy * L, cx - dx * L * 0.6 + rx * L * 0.62, cy - dy * L * 0.6 + ry * L * 0.62, cx - dx * L * 0.25, cy - dy * L * 0.25, cx - dx * L * 0.6 - rx * L * 0.62, cy - dy * L * 0.6 - ry * L * 0.62], '#ff5a4a', 1);
  G.text(x0 + size - 5, y0 + size - 9, 'N', narrow ? 9 : 11, '#ffffff', 2, 0.6, 1);
}

/* ================= game logic ================= */
var LANDMARKS = [
  ['station', '온양온천역'], ['pocha', '포장마차골목'], ['eouijeong', '어의정'], ['museum', '온양민속박물관'],
  ['cityhall', '아산시청'], ['oncheonjang', '온양온천장'], ['hyeondae', '현대병원'], ['jeil', '온양제일호텔'],
  ['market', '온양온천시장'], ['d2', '온양2동 행정복지센터']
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
  S.car.x = st.x; S.car.y = st.y; S.car.a = st.a; S.car.v = 0; S.car.steer = 0;
  S.camYaw = st.a;
  S.lastRoad = { x: st.x, y: st.y, a: st.a };
  S.shake = 0;
}
function OD_startGame(mode) {
  S.mode = mode; S.state = 'drive'; S.t = 0; S.shake = 0; S.noticeT = 0; S.notice = ''; S.noticeQ = []; S.collCd = 0; S.newBest = false;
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
  S.car.x = lr.x; S.car.y = lr.y; S.car.a = lr.a; S.car.v = 0;
  S.camYaw = lr.a;
  S.shake = 0;
  notice(msg || '도로로 복귀했습니다', 2.0);
}

function OD_step(dt) {
  S.t += dt;
  if (S.noticeT > 0) {
    S.noticeT -= dt;
    if (S.noticeT <= 0 && S.noticeQ && S.noticeQ.length) { var nq = S.noticeQ.shift(); S.notice = nq[0]; S.noticeT = nq[1]; }
  }
  if (S.shake > 0) { S.shake = Math.max(0, S.shake - dt * 1.8); }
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
  c.road = (onRoad && nb.s.n) ? nb.s.n : '';

  // ---- physics ----
  var v = c.v;
  var maxV = offroad ? 8.3 : 34;
  if (thr) {
    if (v < 0) { v += 12 * dt; }
    else { v += (offroad ? 2.4 : 5.4 * (1 - 0.55 * Math.abs(v) / maxV)) * dt; }
  }
  if (brk) {
    if (v > 0.4) { v -= 11.5 * dt; }
    else { v -= (offroad ? 2.2 : 4.2) * dt; }
  }
  if (!thr && !brk) {
    var dec = (offroad ? 3.6 : 0.75) * dt + Math.abs(v) * 0.022 * dt;
    if (Math.abs(v) <= dec) { v = 0; } else { v -= Math.sign(v) * dec; }
  }
  if (hand) {
    var hdec = 9 * dt;
    if (Math.abs(v) <= hdec) { v = 0; } else { v -= Math.sign(v) * hdec; }
  }
  if (Math.abs(v) > maxV) { if (offroad) { v = Math.sign(v) * maxV; } else { v -= Math.sign(v) * (Math.abs(v) - maxV) * 2.2 * dt; } }
  if (v < -9) { v = -9; }
  // steering
  var steerMax = 0.56 / (1 + Math.abs(v) * 0.30);
  var targetSteer = st * steerMax;
  c.steer += (targetSteer - c.steer) * Math.min(1, dt * 7.5);
  var yawRate = (v / 2.7) * Math.tan(c.steer);
  if (hand) { yawRate *= 1.55; }
  // slight slip: heading changes a bit faster than velocity path at speed
  c.a += yawRate * dt;
  if (c.a > Math.PI) { c.a -= 2 * Math.PI; } else if (c.a < -Math.PI) { c.a += 2 * Math.PI; }
  var dyaw = c.a - S.camYaw; if (dyaw > Math.PI) { dyaw -= 2 * Math.PI; } else if (dyaw < -Math.PI) { dyaw += 2 * Math.PI; }
  S.camYaw += dyaw * Math.min(1, dt * 7.5);
  var nx = c.x + Math.sin(c.a) * v * dt, ny = c.y + Math.cos(c.a) * v * dt;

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
  if (offroad) { S.shake = Math.max(S.shake, Math.min(0.35, Math.abs(v) / 30)); }
  if (!offroad && nb) {
    var lr = S.lastRoad;
    if (Math.hypot(c.x - lr.x, c.y - lr.y) > 9) {
      // record a point slightly behind the car along the road, keeping current heading
      S.lastRoad = { x: c.x, y: c.y, a: c.a };
    }
  }
  if (S.mode === 'mission') { updateMission(dt); }
}

/* ---- engine sound: quiet hum whose pitch follows speed (only after a user tap/key) ---- */
var AC = null, audio = null;
function initAudio() {
  if (audio || AC === null) { return; }
  try {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) { AC = null; return; }
    AC = new Ctx();
    var o = AC.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 52;
    var f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
    var gn = AC.createGain(); gn.gain.value = 0;
    o.connect(f); f.connect(gn); gn.connect(AC.destination); o.start();
    audio = { o: o, f: f, g: gn };
  } catch (e) { audio = null; }
}
function updateAudio() {
  if (!audio || !AC) { return; }
  try {
    var v = Math.abs(S.car.v), thr = (S.keys.ArrowUp || S.keys.KeyW) ? 1 : 0;
    var t = AC.currentTime;
    // 4-step gear feel: within a gear the pitch climbs with speed, and it drops slightly on each upshift
    var gLo = [0, 7.0, 14.5, 23.5], gHi = [7.0, 14.5, 23.5, 40];
    var gi = 0; while (gi < 3 && v > gHi[gi]) { gi++; }
    var inGear = clamp((v - gLo[gi]) / (gHi[gi] - gLo[gi]), 0, 1);
    var rev = 0.32 + inGear * 0.68;
    audio.o.frequency.setTargetAtTime(42 + gi * 4 + rev * 38 + thr * 6, t, 0.06);
    audio.f.frequency.setTargetAtTime(240 + rev * 250 + thr * 90, t, 0.08);
    var vol = S.state === 'drive' ? (0.012 + thr * 0.018 + Math.min(0.022, v * 0.0014)) : 0;
    audio.g.gain.setTargetAtTime(vol, t, 0.09);
  } catch (e) { }
}

/* ---- keys & prefs ---- */
function lsGet(key) { try { return window.localStorage.getItem(key); } catch (e) { return null; } }
function lsSet(key, val) { try { window.localStorage.setItem(key, String(val)); } catch (e) { } }
// camera modes: 0 = hood (bonnet), 1 = chase, 2 = cockpit (driver's seat). Saved in onyang_view ('0' / '1' / '2').
function setView(v) { var nv = v === 2 ? 2 : (v ? 1 : 0); if (nv !== S.view) { S.view = nv; lsSet('onyang_view', S.view); } }
function cycleView() { setView(S.view === 0 ? 2 : (S.view === 2 ? 1 : 0)); }
function toggleNight() { S.night = !S.night; lsSet('onyang_night', S.night ? '1' : '0'); }
function toggleFill() { S.fillOn = !S.fillOn; lsSet('onyang_fill', S.fillOn ? '1' : '0'); syncUI(); }
function OD_setKey(code, down) {
  if (down) {
    if (S.keys[code] && (code === 'KeyC' || code === 'KeyM' || code === 'KeyN' || code === 'KeyR' || code === 'KeyP' || code === 'Escape')) { return; }
    if (code === 'KeyC' && S.state === 'drive') { cycleView(); }
    else if (code === 'KeyM') { S.minimap = !S.minimap; }
    else if (code === 'KeyN') { toggleNight(); }
    else if (code === 'KeyR' && S.state === 'drive') { resetCar('도로로 복귀했습니다'); }
    else if ((code === 'KeyP' || code === 'Escape') && (S.state === 'drive' || S.state === 'paused')) { togglePause(); }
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

/* ================= init & bootstrap ================= */
function init(opts) {
  opts = opts || {};
  G.W = W_ = opts.W || 960; G.H = H_ = opts.H || 540;
  G.headless = !!opts.headless;
  if (!initialized) {
    initWorld();
    initialized = true;
  }
  var vw = lsGet('onyang_view'); S.view = vw === '1' ? 1 : (vw === '2' ? 2 : 0);   // old values: '0' hood, '1' chase; new: '2' cockpit
  S.night = lsGet('onyang_night') === '1';
  S.fillOn = lsGet('onyang_fill') !== '0';
  var b = parseInt(lsGet('onyang_best'), 10); S.best = isNaN(b) ? 0 : b;
  placeCarAtStart();
  S.car.onRoad = true; S.car.road = M.start.road || '';
  S.state = 'start'; S.t = 0;
}
function resizeTo(w, h, dpr) {
  G.W = W_ = w; G.H = H_ = h; G.dpr = dpr || 1;
  cockCache = {}; G.mirrorCv = null; G.mirrorCtx = null;
}

var OD = window.OD = {
  G: G, S: S, M: M, cam: cam, init: init, resize: resizeTo,
  project: function (x, y, z) { var r = projPoint(x, y, z); return r ? [r[0], r[1], r[2]] : null; },
  specs: function () { return { carLen: CAR_HL * 2, carWid: CAR_HW * 2, carH: CAR_H, floorH: FLOOR_H, winW: WIN_W, winH: WIN_H, winSill: WIN_SILL, eyeHood: 1.42, eyeCockpit: 1.42, pedHMin: 1.60, pedHMax: 1.75, laneW: 3.2 }; },
  startGame: function (mode) { OD_startGame(mode); },
  step: OD_step, render: render, setKey: OD_setKey, toggleNight: toggleNight, togglePause: togglePause,
  blur: OD_blur, signalPoles: function () { return sigF; },
  wallsList: function () { return walls; },
  trafficList: function () { return traffic; },
  plazaProps: function () { return plazaProps; },
  pedestrians: function () {
    return pedestrians.map(function (p) {
      return { i: p.i, x: p.x, y: p.y, zone: p.zone, path: p.path, s: p.s, dir: p.dir, v: p.v, h: p.h, night: p.night, tr: !!p.tr, drawn: p._f === pedFrameNo };
    });
  },
  pedPathsInfo: function () {
    return pedPaths.map(function (p) { return { zone: p.zone, len: p.len, closed: p.closed, w: p.w, lk0: p.lk0, lk1: p.lk1, name: p.name, pts: p.pts }; });
  },
  pedStats: function () { var o = {}; for (var k in pedStats) { o[k] = pedStats[k]; } o.drawn = pedDrawn; o.frame = pedFrameNo; return o; },
  pedClassify: pedClassify, resetPedestrians: resetPedestrians,
  pedDrawDist: function () { return PED_DD; },
  landmarkInfo: function () {
    return {
      pads: landmarkPads.map(function (p) { return { x: p.x, y: p.y, hw: p.hw, hd: p.hd }; }),
      structs: landmarkStructs.map(function (s) { return { type: s.type, x: s.x, y: s.y, z0: s.z0 || 0, z1: s.z1 || s.h || 0, hl: s.hl || s.r || 0 }; })
    };
  },
  plazaInfo: function () {
    var out = [];
    for (var i = 0; i < areas.length; i++) {
      var a = areas[i]; if (a.t !== 'ped') { continue; }
      out.push({ n: a.n, x: a.x, y: a.y, tiles: a.tiles ? a.tiles.length : 0, patches: a.patches ? a.patches.length : 0, tactile: a.tactile ? a.tactile.length : 0, marks: (a.marks || []).map(function (m) { return { label: m.label, cx: m.cx, cy: m.cy, L: m.L, W: m.W }; }) });
    }
    return out;
  },
  subdivStats: function () { return subStats; },
  roadGaps: function (ri) { return roadGaps(roads[ri]); },
  wallPlan: function () {
    var tot = 0, mx = 0, mxWall = 0;
    for (var i = 0; i < walls.length; i++) {
      var w = walls[i], len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
      var n = segCount(len); tot += n; if (len / n > mx) { mx = len / n; } if (len > mxWall) { mxWall = len; }
    }
    var fch = 0, fmx = 0;
    for (var k = 0; k < fences.length; k++) {
      var fl = Math.hypot(fences[k].x2 - fences[k].x1, fences[k].y2 - fences[k].y1); var fn = segCount(fl); fch += fn; if (fl / fn > fmx) { fmx = fl / fn; }
    }
    return { walls: walls.length, chunks: tot, maxChunk: mx, maxWall: mxWall, seg: VSEG, skip: VSKIP, fenceChunks: fch, maxFenceChunk: fmx };
  },
  layerCounts: function () { return { walls: walls.length, fences: fences.length, bollards: bollards.length, labels: roadLabels.length, cells: groundCells.length }; },
  resetCar: resetCar, setView: function (v) { S.view = v === 2 ? 2 : (v ? 1 : 0); }, cycleView: cycleView, toggleFill: toggleFill,
  onRoad: function (x, y) { return !!roadAt(x, y); },
  insideBuilding: inBuilding, inWaterAt: inWater,
  nearestRoadName: function (x, y) { var nb = nearestSeg(x, y, 1); return nb && nb.onRoad ? nb.s.n : ''; },
  groundAt: function (x, y) { var nb = nearestSeg(x, y, 1); if (nb && nb.onRoad) { return 'road'; } var at = inDrivableArea(x, y); return at || 'ground'; },
  placeCar: function (x, y, a) { S.car.x = x; S.car.y = y; S.car.a = a; S.car.v = 0; S.camYaw = a; S.lastRoad = { x: x, y: y, a: a }; },
  moveCar: function (x, y, a) { S.car.x = x; S.car.y = y; if (a !== undefined) { S.car.a = a; S.camYaw = a; } },
  signsInfo: function () { return { road: roadSigns.length, speed: speedSigns.length, landmark: landmarkSigns.length, drains: drains.length, tour: roadSigns.filter(function(s){return !!s.tour;}).length, guide: roadSigns.filter(function(s){return !!s.guide;}).length, arches: arches.length, stoneWalls: walls.filter(function(w){return !!w.stone;}).length }; },
  signList: function () { return { road: roadSigns, speed: speedSigns, landmark: landmarkSigns }; },
  trainInfo: function () { return { active: train.active, s: train.s, total: train.total, timer: train.timer, hasPath: !!train.run }; },
  counts: function () { return { roads: roads.length, buildings: buildings.length, realBuildings: buildings.filter(function (b) { return !b.f; }).length, fillBuildings: buildings.filter(function (b) { return b.f; }).length, areas: areas.length, streams: streams.length, pois: pois.length, trees: trees.length, poles: poles.length, wires: wires.length, signals: sigF.length, bus: busF.length, parked: parked.length, lamps: lampsF.length }; }
};

/* ---- DOM bootstrap (skipped in headless tests) ---- */
function syncUI() {
  if (typeof document === 'undefined') { return; }
  var el;
  el = document.getElementById('start'); if (el) { el.classList.toggle('hidden', S.state !== 'start'); }
  el = document.getElementById('pause'); if (el) { el.classList.toggle('hidden', S.state !== 'paused'); }
  el = document.getElementById('result'); if (el) { el.classList.toggle('hidden', S.state !== 'result'); }
  if (S.state === 'result') {
    el = document.getElementById('res-score'); if (el) { el.textContent = String(S.score); }
    el = document.getElementById('res-sub'); if (el) {
      el.textContent = S.newBest ? '최고 기록 갱신!' : ('최고 기록 ' + S.best + '점');
    }
  }
  el = document.getElementById('best-line'); if (el) { el.textContent = S.best > 0 ? ('최고 점수 ' + S.best + '점') : ''; }
  el = document.getElementById('btn-night'); if (el) { el.textContent = S.night ? '야간 모드: 켜짐' : '야간 모드: 꺼짐'; }
  el = document.getElementById('btn-fill'); if (el) { el.textContent = S.fillOn ? '지도에 없는 집 채우기: 켜짐' : '지도에 없는 집 채우기: 꺼짐'; el.setAttribute('aria-pressed', S.fillOn ? 'true' : 'false'); }
  el = document.getElementById('btn-fill2'); if (el) { el.textContent = S.fillOn ? '지도에 없는 집 채우기: 켜짐' : '지도에 없는 집 채우기: 꺼짐'; el.setAttribute('aria-pressed', S.fillOn ? 'true' : 'false'); }
  el = document.getElementById('fill-note'); if (el) { el.classList.toggle('hidden', !S.fillOn); }
}
function boot() {
  var cv = document.getElementById('cv');
  if (!cv) { return; }
  S.touch = (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) || ('ontouchstart' in window);
  init({ W: window.innerWidth, H: window.innerHeight, headless: false });
  G.ctx = cv.getContext('2d');
  function applySize() {
    var w = window.innerWidth, h = window.innerHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    G.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    resizeTo(w, h, dpr);
    var wide = w >= 900 || w > h * 1.15;
    if (wide) { document.documentElement.setAttribute('data-wide', ''); } else { document.documentElement.removeAttribute('data-wide'); }
  }
  applySize();
  window.addEventListener('resize', applySize);
  syncUI();

  var MOVEK = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'];
  function applyHeld() {
    for (var i = 0; i < 4; i++) {
      var code = MOVEK[i], held = !!kbdHold[code];
      for (var pid in touchPtrs) { if (touchPtrs[pid] === code) { held = true; break; } }
      S.keys[code] = held;
    }
    var sp = !!kbdHold.Space;
    for (var pid2 in touchPtrs) { if (touchPtrs[pid2] === 'Space') { sp = true; break; } }
    S.keys.Space = sp;
  }
  window.addEventListener('keydown', function (e) {
    var c = e.code;
    if (AC === null) { initAudio(); }
    if (c === 'ArrowUp' || c === 'ArrowDown' || c === 'ArrowLeft' || c === 'ArrowRight' || c === 'Space') { e.preventDefault(); }
    if (S.state === 'start') {
      if (c === 'Enter') {
        var ae = document.activeElement;
        if (ae && ae.tagName === 'BUTTON' && ae.closest && ae.closest('#start')) { return; }  // let the focused button's click start its own mode
        OD_startGame('free');
      }
      else if (c === 'Digit2') { OD_startGame('mission'); }
      else if (MOVEK.indexOf(c) >= 0 || c === 'KeyW' || c === 'KeyA' || c === 'KeyS' || c === 'KeyD') { kbdHold[c] = true; S.keys[c] = true; }
      return;
    }
    kbdHold[c] = true;
    OD_setKey(c, true);
    if (MOVEK.indexOf(c) >= 0) { applyHeld(); }
  });
  window.addEventListener('keyup', function (e) {
    var c = e.code;
    kbdHold[c] = false;
    OD_setKey(c, false);
    if (MOVEK.indexOf(c) >= 0) { applyHeld(); }
  });
  window.addEventListener('blur', function () { OD_blur(); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && S.state === 'drive') { S.state = 'paused'; syncUI(); }
  });

  function bind(id, fn) { var el = document.getElementById(id); if (el) { el.addEventListener('click', function (ev) { ev.preventDefault(); fn(); }); } }
  bind('btn-free', function () { OD_startGame('free'); });
  bind('btn-mission', function () { OD_startGame('mission'); });
  bind('btn-resume', function () { togglePause(); });
  bind('btn-restart', function () { OD_startGame(S.mode); });
  bind('btn-quit', function () { S.state = 'start'; S.keys = {}; touchPtrs = {}; kbdHold = {}; placeCarAtStart(); syncUI(); });
  bind('btn-again', function () { OD_startGame(S.mode === 'mission' ? 'mission' : 'free'); });
  bind('btn-free2', function () { OD_startGame('free'); });
  bind('btn-night', function () { toggleNight(); syncUI(); });
  bind('btn-fill', function () { toggleFill(); });
  bind('btn-fill2', function () { toggleFill(); });

  // touch controls
  function touchAt(ev) {
    var r = cv.getBoundingClientRect();
    var x = ev.clientX - r.left, y = ev.clientY - r.top, found = null;
    for (var i = 0; i < S.touchBtns.length; i++) {
      var b = S.touchBtns[i];
      if (Math.hypot(x - b.x, y - b.y) <= b.r) { found = b.code; break; }
    }
    return found;
  }
  // multi-touch: each active pointer is tracked by pointerId so gas + steer + brake + handbrake can be held together
  function pidOf(ev) { return ev.pointerId !== undefined ? ev.pointerId : 0; }
  cv.addEventListener('pointerdown', function (ev) {
    if (AC === null) { initAudio(); }
    if (S.state !== 'drive') { return; }
    ev.preventDefault();
    var code = touchAt(ev);
    if (!code) { return; }
    if (code === 'Pause') { togglePause(); return; }
    touchPtrs[pidOf(ev)] = code;
    applyHeld();
    try { if (cv.setPointerCapture) { cv.setPointerCapture(ev.pointerId); } } catch (e) { }
  });
  document.addEventListener('pointerdown', function () { if (AC === null) { initAudio(); } }, true);
  cv.addEventListener('pointermove', function (ev) {
    if (S.state !== 'drive' || ev.buttons === 0) { return; }
    var pid = pidOf(ev);
    if (!(pid in touchPtrs)) { return; }
    var code = touchAt(ev);
    if (code && code !== 'Pause' && pid in touchPtrs && touchPtrs[pid] !== code) { touchPtrs[pid] = code; applyHeld(); }
  });
  function releasePtr(ev) {
    var pid = pidOf(ev);
    if (pid in touchPtrs) { delete touchPtrs[pid]; applyHeld(); }
  }
  cv.addEventListener('pointerup', releasePtr);
  cv.addEventListener('pointercancel', releasePtr);
  cv.addEventListener('lostpointercapture', releasePtr);

  var last = 0;
  function loop(ts) {
    if (!last) { last = ts; }
    var dt = Math.min(0.05, (ts - last) / 1000); last = ts;
    try {
      if (S.state === 'drive') { OD_step(dt); }
      else if (S.state === 'start') { S.t += dt; }
      updateAudio();
      render();
    } catch (err) {
      // never let a single bad frame kill the render loop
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
