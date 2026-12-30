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
