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
  // cabin frame (slim A pillars, wide windshield, layered dashboard with cowl, vents, console) as SVG
  var svgNS = 'http://www.w3.org/2000/svg';
  var svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'cabinSvg'); svg.setAttribute('viewBox', '0 0 1000 562'); svg.setAttribute('preserveAspectRatio', 'none');
  var WS_PATH = 'M 84,24 L 916,24 Q 950,30 962,96 L 1000,318 L 1000,372 Q 760,346 500,342 Q 240,346 0,372 L 0,318 L 38,96 Q 50,30 84,24 Z';
  var FRAME_PATH = 'M0,0 H1000 V562 H0 Z ' + WS_PATH;
  var dialTicks = '';
  (function () {
    function ticks(cx, cy) {
      var out = '';
      for (var i = 0; i <= 8; i++) {
        var an = (150 + i * 30) * Math.PI / 180;
        var r0 = i % 2 === 0 ? 32 : 35, r1 = 38;
        out += '<line x1="' + (cx + Math.cos(an) * r0).toFixed(1) + '" y1="' + (cy + Math.sin(an) * r0).toFixed(1) + '" x2="' + (cx + Math.cos(an) * r1).toFixed(1) + '" y2="' + (cy + Math.sin(an) * r1).toFixed(1) + '" stroke="' + (i >= 7 ? '#c45a4c' : '#5e7188') + '" stroke-width="' + (i % 2 === 0 ? '2' : '1.2') + '"/>';
        if (i % 2 === 0) {
          out += '<text x="' + (cx + Math.cos(an) * 25).toFixed(1) + '" y="' + (cy + Math.sin(an) * 25 + 3).toFixed(1) + '" text-anchor="middle" font-size="8" fill="#7d91a8">' + i + '</text>';
        }
      }
      return out;
    }
    dialTicks = ticks(62, 74) + ticks(198, 74);
  })();
  svg.innerHTML = '' +
    '<defs>' +
    '<linearGradient id="cgA" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#2e333a"/><stop offset="0.4" stop-color="#171a1f"/><stop offset="1" stop-color="#090b0d"/></linearGradient>' +
    '<linearGradient id="cgP" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4a515b"/><stop offset="0.45" stop-color="#252a31"/><stop offset="1" stop-color="#101317"/></linearGradient>' +
    '<linearGradient id="cgR" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c1f24"/><stop offset="1" stop-color="#2c3138"/></linearGradient>' +
    '<linearGradient id="cgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3f47"/><stop offset="0.16" stop-color="#262a31"/><stop offset="0.5" stop-color="#15181c"/><stop offset="1" stop-color="#0b0d10"/></linearGradient>' +
    '<linearGradient id="cgC" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3c424b"/><stop offset="0.35" stop-color="#22262c"/><stop offset="1" stop-color="#0e1013"/></linearGradient>' +
    '<linearGradient id="cgG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="rgba(255,255,255,0.13)"/><stop offset="0.55" stop-color="rgba(255,255,255,0.02)"/><stop offset="1" stop-color="rgba(255,255,255,0)"/></linearGradient>' +
    '<linearGradient id="cgH" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgba(255,225,195,0)"/><stop offset="1" stop-color="rgba(255,225,195,0.12)"/></linearGradient>' +
    '<linearGradient id="cgV" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16191e"/><stop offset="1" stop-color="#07080a"/></linearGradient>' +
    '<clipPath id="wsClip"><path d="' + WS_PATH + '"/></clipPath>' +
    '<clipPath id="frameClip"><path clip-rule="evenodd" d="' + FRAME_PATH + '"/></clipPath>' +
    '</defs>' +
    // frame body (everything outside the windshield)
    '<path fill="url(#cgA)" fill-rule="evenodd" d="' + FRAME_PATH + '"/>' +
    '<g clip-path="url(#frameClip)">' +
    '  <path fill="url(#cgP)" d="M 84,24 L 0,0 L 0,372 L 0,318 L 38,96 Q 50,30 84,24 Z"/>' +
    '  <path fill="url(#cgP)" d="M 916,24 L 1000,0 L 1000,372 L 1000,318 L 962,96 Q 950,30 916,24 Z"/>' +
    '</g>' +
    // A-pillar rubber seals + highlight
    '<path fill="none" stroke="#07080a" stroke-width="6" d="M 84,24 Q 50,30 38,96 L 0,318"/>' +
    '<path fill="none" stroke="#07080a" stroke-width="6" d="M 916,24 Q 950,30 962,96 L 1000,318"/>' +
    '<path fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="2" d="M 62,24 Q 30,32 18,98 L -14,300"/>' +
    '<path fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="2" d="M 938,24 Q 970,32 982,98 L 1014,300"/>' +
    // faint glass reflections inside the windshield
    '<g clip-path="url(#wsClip)">' +
    '  <path fill="url(#cgG)" d="M -40,330 L 430,-10 L 600,-10 L 70,356 Z"/>' +
    '  <path fill="rgba(255,255,255,0.055)" d="M 720,-10 L 1040,190 L 1040,270 L 660,20 Z"/>' +
    '  <rect x="0" y="268" width="1000" height="112" fill="url(#cgH)"/>' +
    '</g>' +
    // headliner, overhead console, mirror stem
    '<path fill="url(#cgR)" d="M 0,0 H 1000 V 26 Q 500,12 0,26 Z"/>' +
    '<path fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1.5" d="M 0,25 Q 500,11 1000,25"/>' +
    '<rect x="448" y="0" width="104" height="30" rx="7" fill="#1a1d22" stroke="#333a43" stroke-width="1.5"/>' +
    '<circle cx="470" cy="14" r="5" fill="#2d333c" stroke="#4b535f"/>' +
    '<circle cx="530" cy="14" r="5" fill="#2d333c" stroke="#4b535f"/>' +
    '<rect x="491" y="9" width="18" height="10" rx="3" fill="#3a2a2a" stroke="#5a3d3a"/>' +
    '<rect x="495" y="26" width="10" height="16" fill="#101216"/>' +
    // dashboard top surface
    '<path fill="url(#cgD)" d="M 0,372 Q 240,346 500,342 Q 760,346 1000,372 L 1000,562 L 0,562 Z"/>' +
    '<path fill="#060708" opacity="0.55" d="M 0,372 Q 240,346 500,342 Q 760,346 1000,372 L 1000,386 Q 760,360 500,356 Q 240,360 0,386 Z"/>' +
    '<path fill="none" stroke="#79818d" stroke-width="2.4" opacity="0.85" d="M 0,372 Q 240,346 500,342 Q 760,346 1000,372"/>' +
    '<path fill="none" stroke="#414851" stroke-width="1.5" opacity="0.55" d="M 0,422 Q 250,399 500,395 Q 750,399 1000,422"/>' +
    '<path fill="none" stroke="#5d646f" stroke-width="1.2" stroke-dasharray="7 5" opacity="0.55" d="M 660,388 Q 830,396 992,418"/>' +
    '<path fill="none" stroke="#08090b" stroke-width="2" opacity="0.8" d="M 760,452 Q 880,456 1000,468"/>' +
    // cluster cowl (hooded binnacle)
    '<path fill="url(#cgC)" stroke="#4d5560" stroke-width="1.5" d="M 198,540 Q 202,424 345,410 Q 488,424 492,540 L 492,562 L 198,562 Z"/>' +
    '<rect x="214" y="428" width="262" height="140" rx="18" fill="#07080a"/>' +
    // center air vents + hazard + console
    '<g>' +
    '  <rect x="516" y="434" width="70" height="44" rx="7" fill="#0b0d10" stroke="#454d58" stroke-width="1.5"/>' +
    '  <rect x="604" y="434" width="70" height="44" rx="7" fill="#0b0d10" stroke="#454d58" stroke-width="1.5"/>' +
    '  <g stroke="#4b5460" stroke-width="2"><line x1="524" y1="444" x2="578" y2="444"/><line x1="524" y1="453" x2="578" y2="453"/><line x1="524" y1="462" x2="578" y2="462"/><line x1="524" y1="471" x2="578" y2="471"/><line x1="612" y1="444" x2="666" y2="444"/><line x1="612" y1="453" x2="666" y2="453"/><line x1="612" y1="462" x2="666" y2="462"/><line x1="612" y1="471" x2="666" y2="471"/></g>' +
    '  <rect x="542" y="449" width="6" height="14" rx="2" fill="#8a94a2"/><rect x="630" y="449" width="6" height="14" rx="2" fill="#8a94a2"/>' +
    '  <rect x="560" y="490" width="66" height="22" rx="5" fill="#14171b" stroke="#3c444f" stroke-width="1.5"/>' +
    '  <path d="M 593,496 L 603,510 L 583,510 Z" fill="#b3382c" stroke="#e0614f" stroke-width="1"/>' +
    '</g>' +
    '<path fill="url(#cgV)" stroke="#343b45" stroke-width="1.2" d="M 470,562 L 520,514 L 660,514 L 710,562 Z"/>' +
    '<rect x="566" y="526" width="48" height="20" rx="6" fill="#23272d" stroke="#4c5561" stroke-width="1.5"/>' +
    '<rect x="584" y="520" width="12" height="7" rx="2" fill="#7e8895"/>';
  cp.appendChild(svg);
  DOM3.el.cabinSvg = svg;

  // rear-view mirror bezel (transparent centre shows the scissored WebGL render behind it)
  var mf = elC('div', 'mirrorFrame', cp);
  DOM3.mirrorFrame = mf;
  var sf = elC('div', 'sideFrame', cp);
  DOM3.sideFrame = sf;

  // instrument cluster (two round dials with ticks, digital speed, gear, odometer)
  var cl = elC('div', 'cluster', cp);
  cl.innerHTML = '<svg class="clSvg" viewBox="0 0 260 130">' +
    '<path d="M 27.4,92 A 40,40 0 1 1 96.6,92" fill="none" stroke="#1b2532" stroke-width="7" stroke-linecap="round"/>' +
    '<path id="clRpm" d="M 27.4,92 A 40,40 0 1 1 96.6,92" fill="none" stroke="#49b7ff" stroke-width="7" stroke-linecap="round" stroke-dasharray="40 400"/>' +
    '<path d="M 163.4,92 A 40,40 0 1 1 232.6,92" fill="none" stroke="#1b2532" stroke-width="7" stroke-linecap="round"/>' +
    '<path id="clSpd" d="M 163.4,92 A 40,40 0 1 1 232.6,92" fill="none" stroke="#49b7ff" stroke-width="7" stroke-linecap="round" stroke-dasharray="0 400" opacity="0.85"/>' +
    dialTicks +
    '<circle cx="130" cy="72" r="24" fill="#0a0d11" stroke="#26303c" stroke-width="1.5"/>' +
    '</svg>' +
    '<div class="clSpeed"><b id="clSpeed">0</b><small>km/h</small></div>' +
    '<div class="clGear" id="clGear">P</div>' +
    '<div class="clOdo" id="clOdo">12,458 km</div>';
  DOM3.el.cluster = cl;
  DOM3.el.clSpeed = cl.querySelector('#clSpeed');
  DOM3.el.clGear = cl.querySelector('#clGear');
  DOM3.el.clOdo = cl.querySelector('#clOdo');
  DOM3.el.clRpm = cl.querySelector('#clRpm');
  DOM3.el.clSpd = cl.querySelector('#clSpd');

  // navigation screen with glossy bezel, map, guidance and a small climate strip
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
  var nhvac = elC('div', 'navHvac', nav);
  nhvac.innerHTML = '<span>10:24</span><span>AC 22.0°C · AUTO</span>';

  // steering wheel: thick leather rim, three spokes with silver trim and button pods, horn pad hub
  var ww = elC('div', 'wheelWrap', cp);
  ww.innerHTML = '<svg viewBox="0 0 400 400" class="wheelSvg">' +
    '<defs>' +
    '<radialGradient id="rimG" cx="0.38" cy="0.28" r="0.82"><stop offset="0" stop-color="#4a525d"/><stop offset="0.32" stop-color="#262c34"/><stop offset="0.72" stop-color="#13161a"/><stop offset="1" stop-color="#08090b"/></radialGradient>' +
    '<linearGradient id="spokeG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#343b45"/><stop offset="1" stop-color="#111418"/></linearGradient>' +
    '<linearGradient id="silverG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c3cad3"/><stop offset="1" stop-color="#5a626e"/></linearGradient>' +
    '</defs>' +
    '<circle cx="200" cy="200" r="170" fill="none" stroke="url(#rimG)" stroke-width="42"/>' +
    '<circle cx="200" cy="200" r="191" fill="none" stroke="#050608" stroke-width="2.5" opacity="0.85"/>' +
    '<circle cx="200" cy="200" r="149" fill="none" stroke="#3c444f" stroke-width="2.5" opacity="0.65"/>' +
    '<circle cx="200" cy="200" r="170" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="1.4" stroke-dasharray="5 8"/>' +
    '<path d="M 200,176 L 44,214 Q 38,238 42,264 L 200,236 Z" fill="url(#spokeG)" stroke="#3a424d" stroke-width="2"/>' +
    '<path d="M 200,176 L 356,214 Q 362,238 358,264 L 200,236 Z" fill="url(#spokeG)" stroke="#3a424d" stroke-width="2"/>' +
    '<path d="M 176,230 L 224,230 L 236,376 Q 200,386 164,376 Z" fill="url(#spokeG)" stroke="#3a424d" stroke-width="2"/>' +
    '<path d="M 72,234 L 176,212 L 176,222 L 74,244 Z" fill="url(#silverG)" opacity="0.82"/>' +
    '<path d="M 328,234 L 224,212 L 224,222 L 326,244 Z" fill="url(#silverG)" opacity="0.82"/>' +
    '<path d="M 196,300 L 204,300 L 206,360 L 194,360 Z" fill="url(#silverG)" opacity="0.65"/>' +
    '<g fill="#0d1013" stroke="#474f5b" stroke-width="1.5">' +
    '<rect x="84" y="214" width="64" height="26" rx="8" transform="rotate(-6 116 227)"/>' +
    '<rect x="252" y="214" width="64" height="26" rx="8" transform="rotate(6 284 227)"/>' +
    '</g>' +
    '<g fill="#73808f"><circle cx="100" cy="227" r="3"/><circle cx="118" cy="226" r="3"/><circle cx="136" cy="225" r="3"/><circle cx="264" cy="225" r="3"/><circle cx="282" cy="226" r="3"/><circle cx="300" cy="227" r="3"/></g>' +
    '<path d="M 200,168 C 236,168 252,188 252,212 C 252,238 234,254 200,254 C 166,254 148,238 148,212 C 148,188 164,168 200,168 Z" fill="url(#spokeG)" stroke="#3e4651" stroke-width="2.5"/>' +
    '<ellipse cx="200" cy="210" rx="30" ry="22" fill="none" stroke="#5a6370" stroke-width="2.5" opacity="0.8"/>' +
    '<ellipse cx="200" cy="210" rx="10" ry="8" fill="#3d4550" opacity="0.9"/>' +
    '<rect x="186" y="120" width="28" height="5" rx="2.5" fill="#2b3139" stroke="#4c5560" stroke-width="1"/>' +
    '<path d="M 56,126 A 168,168 0 0 1 190,32" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="8" stroke-linecap="round"/>' +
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
  var g = cv.getContext('2d'), W = cv.width, H = cv.height, c = S.car, night = S.night || S.dusk;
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
  if (driving && !narrow && !DOM3.short && S.view !== 2) { DOM3.el.hint.textContent = 'C 시점 · M 미니맵 · R 복귀 · N 시간대(' + (S.night ? '밤' : (S.dusk ? '저녁' : '낮')) + ') · P 일시정지'; DOM3.el.hint.style.display = ''; }
  else { DOM3.el.hint.style.display = 'none'; }
  // minimap
  var cpOn0 = (S.view === 2 && S.state === 'drive');
  if (S.minimap && S.state !== 'start' && !(cpOn0 && narrow)) { DOM3.el.miniWrap.style.display = ''; drawMiniMapCanvas(DOM3.mini, narrow ? 130 : 185, S.night || S.dusk); }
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
    DOM3.el.clRpm.setAttribute('stroke-dasharray', (frac * 168).toFixed(0) + ' 400');
    if (DOM3.el.clSpd) { DOM3.el.clSpd.setAttribute('stroke-dasharray', (clamp(kmh / 110, 0.02, 1) * 168).toFixed(0) + ' 400'); }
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
