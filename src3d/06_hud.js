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
  DOM3.el.speedNum = elC('b', '', sb); DOM3.el.speedNum.textContent = '0';
  var su = elC('small', '', sb); su.textContent = 'km/h';
  DOM3.el.speedBox = sb;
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

  // ---------- cockpit overlay ----------
  var cp = elC('div', 'cockpit hidden', body, 'cockpit');
  DOM3.el.cockpit = cp;
  // cabin frame (A pillars, roof edge, dashboard silhouette) as SVG with an even-odd cut-out for the windshield
  var svgNS = 'http://www.w3.org/2000/svg';
  var svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'cabinSvg'); svg.setAttribute('viewBox', '0 0 1000 562'); svg.setAttribute('preserveAspectRatio', 'none');
  svg.innerHTML = '' +
    '<defs>' +
    '<linearGradient id="cgA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#262b31"/><stop offset="0.35" stop-color="#15181d"/><stop offset="1" stop-color="#0b0d10"/></linearGradient>' +
    '<linearGradient id="cgB" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#20242a"/><stop offset="1" stop-color="#0a0c0f"/></linearGradient>' +
    '<linearGradient id="cgP" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3a4048"/><stop offset="0.25" stop-color="#1a1e24"/><stop offset="1" stop-color="#12151a"/></linearGradient>' +
    '</defs>' +
    '<path fill="url(#cgA)" fill-rule="evenodd" d="M0,0 H1000 V562 H0 Z M118,26 L882,26 Q930,30 948,92 L1000,300 L1000,392 Q760,372 500,368 Q240,372 0,392 L0,300 L56,92 Q72,30 118,26 Z"/>' +
    '<path fill="url(#cgP)" d="M118,26 L56,92 Q20,200 0,300 L0,392 L58,386 Q88,210 150,36 Z"/>' +
    '<path fill="url(#cgB)" d="M882,26 L948,92 L1000,300 L1000,392 L944,386 Q912,214 850,36 Z"/>' +
    '<path fill="#0d1013" d="M0,392 Q240,372 500,368 Q760,372 1000,392 L1000,562 L0,562 Z"/>' +
    '<path fill="none" stroke="#2c323a" stroke-width="3" d="M0,392 Q240,372 500,368 Q760,372 1000,392"/>' +
    '<path fill="#14171c" opacity="0.85" d="M0,398 Q250,380 500,376 Q750,380 1000,398 L1000,430 Q750,410 500,406 Q250,410 0,430 Z"/>' +
    '<path fill="#0e1013" d="M0,0 H1000 V28 Q500,16 0,28 Z"/>';
  cp.appendChild(svg);
  DOM3.el.cabinSvg = svg;

  // rear-view mirror bezel (transparent centre shows the scissored WebGL render behind it)
  var mf = elC('div', 'mirrorFrame', cp);
  DOM3.mirrorFrame = mf;
  var sf = elC('div', 'sideFrame', cp);
  DOM3.sideFrame = sf;

  // instrument cluster
  var cl = elC('div', 'cluster', cp);
  cl.innerHTML = '<svg class="clSvg" viewBox="0 0 260 130">' +
    '<path d="M10,100 A44,44 0 1 1 96,100" fill="none" stroke="#1b2430" stroke-width="7" stroke-linecap="round"/>' +
    '<path id="clRpm" d="M10,100 A44,44 0 1 1 96,100" fill="none" stroke="#49b7ff" stroke-width="7" stroke-linecap="round" stroke-dasharray="40 400"/>' +
    '<path d="M164,100 A44,44 0 1 1 250,100" fill="none" stroke="#1b2430" stroke-width="7" stroke-linecap="round"/>' +
    '<path d="M164,100 A44,44 0 1 1 222,44" fill="none" stroke="#49b7ff" stroke-width="7" stroke-linecap="round" opacity="0.55"/>' +
    '</svg>' +
    '<div class="clSpeed"><b id="clSpeed">0</b><small>km/h</small></div>' +
    '<div class="clGear" id="clGear">P</div>' +
    '<div class="clOdo" id="clOdo">12,458 km</div>';
  DOM3.el.cluster = cl;
  DOM3.el.clSpeed = cl.querySelector('#clSpeed');
  DOM3.el.clGear = cl.querySelector('#clGear');
  DOM3.el.clOdo = cl.querySelector('#clOdo');
  DOM3.el.clRpm = cl.querySelector('#clRpm');

  // navigation screen
  var nav = elC('div', 'navScreen', cp);
  var nm = elC('canvas', 'navMap', nav);
  nm.width = 300; nm.height = 240;
  DOM3.nav = nm;
  var ninfo = elC('div', 'navInfo', nav);
  ninfo.innerHTML = '<div class="navSmall">다음 목적지</div><div class="navDest" id="navDest">—</div><div class="navTurn" id="navTurn">↑ 직진</div><div class="navRoad" id="navRoad"></div>';
  DOM3.el.navDest = ninfo.querySelector('#navDest');
  DOM3.el.navTurn = ninfo.querySelector('#navTurn');
  DOM3.el.navRoad = ninfo.querySelector('#navRoad');
  DOM3.el.nav = nav;

  // steering wheel (rotates with the steering input)
  var ww = elC('div', 'wheelWrap', cp);
  ww.innerHTML = '<svg viewBox="0 0 400 400" class="wheelSvg">' +
    '<defs><radialGradient id="rimG" cx="0.5" cy="0.5" r="0.5"><stop offset="0.70" stop-color="#0c0e11"/><stop offset="0.80" stop-color="#2a3038"/><stop offset="0.90" stop-color="#15181d"/><stop offset="0.97" stop-color="#3a424c"/><stop offset="1" stop-color="#0d0f12"/></radialGradient></defs>' +
    '<circle cx="200" cy="200" r="168" fill="none" stroke="url(#rimG)" stroke-width="34"/>' +
    '<circle cx="200" cy="200" r="150" fill="none" stroke="#3d4650" stroke-width="2" opacity="0.55"/>' +
    '<g fill="#1a1f26" stroke="#2f3741" stroke-width="2">' +
    '<path d="M200,185 L62,232 L56,262 L200,238 Z"/><path d="M200,185 L338,232 L344,262 L200,238 Z"/><path d="M186,214 L214,214 L222,352 L178,352 Z"/>' +
    '</g>' +
    '<ellipse cx="200" cy="212" rx="52" ry="34" fill="#1e232b" stroke="#39414c" stroke-width="3"/>' +
    '<path d="M168,150 L168,176 L148,176 L148,150 Z" fill="#0f1216" opacity="0"/>' +
    '<g fill="#0f1216"><rect x="172" y="134" width="56" height="6" rx="3"/></g>' +
    '</svg>';
  DOM3.el.wheel = ww;
  DOM3.el.wheelSvg = ww.querySelector('svg');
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
  var diffAng = Math.atan2(Math.sin(Math.atan2(destX - c.x, destY - c.y) - S.camYaw), Math.cos(Math.atan2(destX - c.x, destY - c.y) - S.camYaw));
  var hint = '직진', harr = '↑';
  if (Math.abs(diffAng) > 2.45) { hint = '유턴'; harr = '↶'; }
  else if (diffAng > 0.42) { hint = '우회전'; harr = '↱'; }
  else if (diffAng < -0.42) { hint = '좌회전'; harr = '↰'; }
  return { name: destN, x: destX, y: destY, has: hasDest, dist: ddst, hint: hint, harr: harr };
}

/* ---------- canvas maps ---------- */
function drawMiniMapCanvas(cv, R, night) {
  var g = cv.getContext('2d'), W = cv.width, H = cv.height, c = S.car;
  g.clearRect(0, 0, W, H);
  g.fillStyle = night ? 'rgba(8,12,20,0.80)' : 'rgba(14,18,24,0.72)';
  g.fillRect(0, 0, W, H);
  var cx = W / 2, cy = H / 2, sc = (W / 2) / R;
  g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip();
  for (var mi = 0; mi < miniSegs.length; mi++) {
    var ms = miniSegs[mi];
    if (Math.abs(ms.x1 - c.x) > R + 20 && Math.abs(ms.x2 - c.x) > R + 20) { continue; }
    if (Math.abs(ms.y1 - c.y) > R + 20 && Math.abs(ms.y2 - c.y) > R + 20) { continue; }
    g.strokeStyle = ms.major ? (night ? '#5c7ea6' : '#8ea7c4') : (night ? '#2f4459' : '#4a6076');
    g.lineWidth = ms.major ? Math.max(2, W * 0.016) : Math.max(1.2, W * 0.009);
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx + (ms.x1 - c.x) * sc, cy - (ms.y1 - c.y) * sc);
    g.lineTo(cx + (ms.x2 - c.x) * sc, cy - (ms.y2 - c.y) * sc);
    g.stroke();
  }
  // destination dot
  var di = destInfo();
  if (di.has) {
    var dx = cx + (di.x - c.x) * sc, dy = cy - (di.y - c.y) * sc;
    var cl = Math.max(-R * sc, Math.min(R * sc, (di.x - c.x) * sc));
    var cr = (x2) => Math.max(0, Math.min(W, x2));
    var px = Math.max(4, Math.min(W - 4, dx)), py = Math.max(4, Math.min(H - 4, dy));
    g.fillStyle = '#ffd24a'; g.beginPath(); g.arc(px, py, W * 0.028, 0, 6.283); g.fill();
  }
  // car arrow (heading up)
  var fa = -c.a, afx = Math.sin(fa), afy = -Math.cos(fa), afrx = Math.cos(fa), afry = Math.sin(fa), al = W * 0.055;
  g.fillStyle = '#ff5a4a';
  g.beginPath();
  g.moveTo(cx + afx * al, cy + afy * al);
  g.lineTo(cx - afx * al * 0.6 + afrx * al * 0.62, cy - afy * al * 0.6 + afry * al * 0.62);
  g.lineTo(cx - afx * al * 0.25, cy - afy * al * 0.25);
  g.lineTo(cx - afx * al * 0.6 - afrx * al * 0.62, cy - afy * al * 0.6 - afry * al * 0.62);
  g.closePath(); g.fill();
  g.restore();
  g.strokeStyle = 'rgba(120,140,160,0.45)'; g.lineWidth = 2; g.strokeRect(1, 1, W - 2, H - 2);
}

function drawNavMap() {
  var cv = DOM3.nav; if (!cv) { return; }
  var g = cv.getContext('2d'), W = cv.width, H = cv.height, c = S.car, night = S.night;
  g.fillStyle = night ? '#0d1626' : '#dfe7ee'; g.fillRect(0, 0, W, H);
  var R = 75, cx = W * 0.42, cy = H * 0.55, sc = (Math.min(W, H) * 0.52) / R;
  // road blocks (green patches) - skipped; draw roads
  for (var mi = 0; mi < miniSegs.length; mi++) {
    var ms = miniSegs[mi];
    if (Math.abs(ms.x1 - c.x) > R + 15 && Math.abs(ms.x2 - c.x) > R + 15) { continue; }
    if (Math.abs(ms.y1 - c.y) > R + 15 && Math.abs(ms.y2 - c.y) > R + 15) { continue; }
    g.strokeStyle = ms.major ? (night ? '#4f7fb8' : '#9fb4c8') : (night ? '#2c4763' : '#c3ced8');
    g.lineWidth = ms.major ? 9 : 4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx + (ms.x1 - c.x) * sc, cy - (ms.y1 - c.y) * sc); g.lineTo(cx + (ms.x2 - c.x) * sc, cy - (ms.y2 - c.y) * sc); g.stroke();
  }
  // route hint line toward destination
  var di = destInfo();
  if (di.has) {
    var rdx = di.x - c.x, rdy = di.y - c.y, rl = Math.hypot(rdx, rdy) || 1, rr = Math.min(rl, 60);
    g.strokeStyle = '#2f7fd0'; g.lineWidth = 7; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + rdx / rl * rr * sc, cy - rdy / rl * rr * sc); g.stroke();
  }
  // car arrow (north-up)
  var fa = -c.a, afx = Math.sin(fa), afy = -Math.cos(fa), afrx = Math.cos(fa), afry = Math.sin(fa), al = 17;
  g.fillStyle = '#e8402e'; g.beginPath();
  g.moveTo(cx + afx * al, cy + afy * al);
  g.lineTo(cx - afx * al * 0.6 + afrx * al * 0.62, cy - afy * al * 0.6 + afry * al * 0.62);
  g.lineTo(cx - afx * al * 0.25, cy - afy * al * 0.25);
  g.lineTo(cx - afx * al * 0.6 - afrx * al * 0.62, cy - afy * al * 0.6 - afry * al * 0.62);
  g.closePath(); g.fill();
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
  if (driving && !narrow && !DOM3.short && S.view !== 2) { DOM3.el.hint.textContent = 'C 시점 · M 미니맵 · R 복귀 · N ' + (S.night ? '주간' : '야간') + ' · P 일시정지'; DOM3.el.hint.style.display = ''; }
  else { DOM3.el.hint.style.display = 'none'; }
  // minimap
  var cpOn0 = (S.view === 2 && S.state === 'drive');
  if (S.minimap && S.state !== 'start' && !(cpOn0 && narrow)) { DOM3.el.miniWrap.style.display = ''; drawMiniMapCanvas(DOM3.mini, narrow ? 130 : 185, S.night); }
  else { DOM3.el.miniWrap.style.display = 'none'; }

  // ---------- cockpit ----------
  var cpOn = (S.view === 2 && (S.state === 'drive'));
  DOM3.el.cockpit.classList.toggle('hidden', !cpOn);
  if (cpOn) {
    DOM3.el.clSpeed.textContent = kmh + '';
    var gear = 'P';
    if (c.v < -0.3) { gear = 'R'; }
    else if (Math.abs(c.v) > 0.25) { gear = c.v < 7 ? 'D1' : (c.v < 14.5 ? 'D2' : (c.v < 23.5 ? 'D3' : 'D4')); }
    DOM3.el.clGear.textContent = gear;
    var odo = 12458 + S.t * 0.012;
    DOM3.el.clOdo.textContent = odo.toFixed(1).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' km';
    // rpm arc: 4-step gear feel, arc length 226
    var v = Math.abs(c.v), gLo = [0, 7.0, 14.5, 23.5], gHi = [7.0, 14.5, 23.5, 40], gi = 0;
    while (gi < 3 && v > gHi[gi]) { gi++; }
    var inGear = clamp((v - gLo[gi]) / (gHi[gi] - gLo[gi]), 0, 1);
    var thr = (S.keys.ArrowUp || S.keys.KeyW) ? 0.12 : 0;
    var frac = clamp(0.12 + inGear * 0.72 + thr, 0, 1);
    DOM3.el.clRpm.setAttribute('stroke-dasharray', (frac * 210).toFixed(0) + ' 400');
    // steering wheel rotates with the wheel angle (max ~ +-0.56 rad -> ~ +-180 deg feel)
    var deg = -(c.steer || 0) * 330;
    DOM3.el.wheelSvg.style.transform = 'rotate(' + deg.toFixed(1) + 'deg)';
    // nav
    var di = destInfo();
    DOM3.el.navDest.textContent = di.has ? di.name : '—';
    DOM3.el.navTurn.textContent = di.has ? (di.harr + ' ' + di.hint + ' · ' + Math.round(di.dist) + 'm') : '';
    DOM3.el.navRoad.textContent = c.road || '';
    drawNavMap();
  }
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
  el = document.getElementById('btn-night'); if (el) { el.textContent = S.night ? '야간 모드: 켜짐' : '야간 모드: 꺼짐'; }
  el = document.getElementById('btn-fill'); if (el) { el.textContent = S.fillOn ? '지도에 없는 집 채우기: 켜짐' : '지도에 없는 집 채우기: 꺼짐'; el.setAttribute('aria-pressed', S.fillOn ? 'true' : 'false'); }
  el = document.getElementById('btn-fill2'); if (el) { el.textContent = S.fillOn ? '지도에 없는 집 채우기: 켜짐' : '지도에 없는 집 채우기: 꺼짐'; el.setAttribute('aria-pressed', S.fillOn ? 'true' : 'false'); }
  el = document.getElementById('btn-shadow'); if (el) { el.textContent = '그림자·소프트섀도우: ' + (RND.shadowOn ? '켜짐' : '꺼짐'); el.setAttribute('aria-pressed', RND.shadowOn ? 'true' : 'false'); }
  el = document.getElementById('btn-vol'); if (el) { el.textContent = '빛 효과(햇살·전조등 빔): ' + (RND.volOn ? '켜짐' : '꺼짐'); el.setAttribute('aria-pressed', RND.volOn ? 'true' : 'false'); }
  el = document.getElementById('fill-note'); if (el) { el.classList.toggle('hidden', !S.fillOn); }
  if (typeof DOM3 !== 'undefined' && DOM3.built) { layoutHud(); }
}
