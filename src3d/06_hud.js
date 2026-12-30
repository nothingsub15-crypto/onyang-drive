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
    '<radialGradient id="cgS" cx="0.30" cy="0.04" r="0.86"><stop offset="0" stop-color="rgba(255,255,255,0.085)"/><stop offset="0.55" stop-color="rgba(255,255,255,0.028)"/><stop offset="1" stop-color="rgba(255,255,255,0)"/></radialGradient>' +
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
    // round 7: soft glass sheen inside the windshield (the two harsh diagonal streak slabs were removed)
    '<g clip-path="url(#wsClip)">' +
    '  <rect x="0" y="0" width="1000" height="380" fill="url(#cgS)"/>' +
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
  // round 11: animated windshield wipers over the cockpit windshield (arm + perpendicular blade, sweeping up from the cowl)
  var wsv = document.createElementNS(svgNS, 'svg');
  wsv.setAttribute('class', 'wiperSvg'); wsv.setAttribute('viewBox', '0 0 1000 562'); wsv.setAttribute('preserveAspectRatio', 'none');
  function wiperArm(id, px, py) {
    return '<g id="' + id + '" transform="translate(' + px + ',' + py + ')">' +
      '<line id="' + id + 'Arm" x1="0" y1="0" x2="0" y2="-54" stroke="#0b0d10" stroke-width="6" stroke-linecap="round"/>' +
      '<g id="' + id + 'Blade" transform="translate(0,-54)">' +
      '<rect x="-175" y="-5.5" width="350" height="11" rx="4" fill="#0b0d10"/>' +
      '<rect x="-168" y="5.5" width="336" height="3.4" rx="1.6" fill="#1d2229"/>' +
      '<rect x="-17" y="-11" width="34" height="21" rx="4" fill="#171a1f" stroke="#30363f" stroke-width="1.5"/>' +
      '</g>' +
      '<circle cx="0" cy="0" r="7" fill="#15181c" stroke="#2c333d" stroke-width="2"/>' +
      '</g>';
  }
  wsv.innerHTML = wiperArm('wpL', 330, 356) + wiperArm('wpR', 668, 354);
  cp.appendChild(wsv);
  DOM3.el.wiperSvg = wsv;
  DOM3.el.wpL = wsv.querySelector('#wpL'); DOM3.el.wpR = wsv.querySelector('#wpR');
  DOM3.el.wpLArm = wsv.querySelector('#wpLArm'); DOM3.el.wpRArm = wsv.querySelector('#wpRArm');
  DOM3.el.wpLBlade = wsv.querySelector('#wpLBlade'); DOM3.el.wpRBlade = wsv.querySelector('#wpRBlade');
  DOM3.wpL = [330, 356]; DOM3.wpR = [668, 354];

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
    '<div class="clSig clSigL" id="clSigL">◀</div>' +
    '<div class="clSig clSigR" id="clSigR">▶</div>' +
    '<div class="clCruise hidden" id="clCruise">CRUISE</div>' +
    '<div class="clGear" id="clGear">P</div>' +
    '<div class="clOdo" id="clOdo">12,458 km</div>' +
    '<div class="clFuel" id="clFuel">연료 100%</div>' +
    '<div class="clLimit" id="clLimit"></div>';
  DOM3.el.cluster = cl;
  DOM3.el.clLimit = cl.querySelector('#clLimit');
  DOM3.el.clSpeed = cl.querySelector('#clSpeed');
  DOM3.el.clGear = cl.querySelector('#clGear');
  DOM3.el.clOdo = cl.querySelector('#clOdo');
  DOM3.el.clFuel = cl.querySelector('#clFuel');
  DOM3.el.clSigL = cl.querySelector('#clSigL'); DOM3.el.clSigR = cl.querySelector('#clSigR');
  DOM3.el.clCruise = cl.querySelector('#clCruise');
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
  nhvac.innerHTML = '<span id="navClock">10:24</span><span>AC 22.0°C · AUTO</span>';
  DOM3.el.navClock = nhvac.querySelector('#navClock'); DOM3.el.navHvac = nhvac;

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
    '<path d="M 56,126 A 168,168 0 0 1 190,32" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="8" stroke-linecap="round"/>' +
    '</svg>';
  DOM3.el.wheel = ww;
  DOM3.el.wheelSvg = ww.querySelector('svg');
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
  if (S.minimap && S.state !== 'start' && !(cpOn0 && narrow)) {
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

  // ---------- cockpit ----------
  var cpOn = (S.view === 2 && (S.state === 'drive'));
  syncCockpitVisibility();
  if (!cpOn) { DOM3._navKey = ''; }
  if (cpOn) {
    DOM3.el.clSpeed.textContent = kmh + '';
    DOM3.el.clGear.textContent = gearLabel(c);
    DOM3.el.clOdo.textContent = S.odo.toFixed(1).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' km';
    if (DOM3.el.clFuel) { DOM3.el.clFuel.textContent = '연료 ' + Math.round(fuelPct() * 100) + '%'; DOM3.el.clFuel.style.color = fuelPct() < 0.15 ? '#ff6b5e' : '#8ea3b8'; }
    if (DOM3.el.clSigL) { DOM3.el.clSigL.classList.toggle('on', sigLOn); DOM3.el.clSigR.classList.toggle('on', sigROn); }
    if (DOM3.el.clCruise) { DOM3.el.clCruise.classList.toggle('hidden', !crzOn); if (crzOn) { DOM3.el.clCruise.textContent = 'CRUISE ' + Math.round(S.cruise.target); } }
    // round 11: rpm arc follows the flywheel rpm (6-speed auto), speed arc unchanged
    var rpmFrac = clamp(0.10 + (c.rpmN !== undefined ? c.rpmN : 0.25) * 0.86, 0, 1);
    DOM3.el.clRpm.setAttribute('stroke-dasharray', (rpmFrac * 168).toFixed(0) + ' 400');
    if (DOM3.el.clSpd) { DOM3.el.clSpd.setAttribute('stroke-dasharray', (clamp(kmh / 110, 0.02, 1) * 168).toFixed(0) + ' 400'); }
    // round 13: the cockpit wheel is linked to the front road-wheel angle by the real steering ratio (15:1):
    // steeringWheelDeg = wheelAngleDeg × 15 (right turn / steer > 0 -> clockwise +deg, left -> counter-clockwise).
    var wheelDeg = (c.steerWheelDeg !== undefined) ? c.steerWheelDeg : ((c.steer || 0) * (typeof STEER_RATIO !== 'undefined' ? STEER_RATIO : 15) * (typeof RAD2DEG !== 'undefined' ? RAD2DEG : 57.2958));
    DOM3.el.wheelSvg.style.transform = 'rotate(' + wheelDeg.toFixed(1) + 'deg)';
    // nav
    var di = destInfo();
    DOM3.el.navDest.textContent = di.has ? di.name : '—';
    DOM3.el.navTurn.textContent = di.has ? (di.harr + ' ' + di.hint + ' · ' + Math.round(di.dist) + 'm') : '';
    DOM3.el.navRoad.textContent = c.road || '';
    if (DOM3.el.clLimit) { DOM3.el.clLimit.textContent = c.limit ? ('제한 ' + c.limit) : ''; }
    // round 7: live dashboard clock matched to the current time phase
    var phNow = S.night ? 2 : (S.dusk ? 1 : 0);
    var ct = clockText(phNow, S.t);
    if (ct !== DOM3._clockTxt && DOM3.el.navClock) { DOM3._clockTxt = ct; DOM3.el.navClock.textContent = ct; }
    // round 6: redraw the nav map only when the car moved/turned or the guidance changed (throttled)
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

/* round 11: animated wipers — cockpit SVG arms (view 2) + hood-view bars (view 0), only while it rains */
function updateWipers(dt) {
  if (!DOM3.built) { return; }
  var driving = S.state === 'drive';
  var cpOn = driving && S.view === 2;
  var hoodOn = driving && S.view === 0;
  var rainOn = !!S.rain && driving;
  if (rainOn) { S.wiperPhase = (S.wiperPhase + dt * 1.05) % 1; }
  var u = rainOn ? (0.5 - 0.5 * Math.cos(S.wiperPhase * Math.PI * 2)) : 0;
  var u2 = rainOn ? (0.5 - 0.5 * Math.cos((S.wiperPhase + 0.07) * Math.PI * 2)) : 0;
  // arm swings outward from vertical (0°) up to ±64° while its 2D reach grows from the parked pose (54) to full arm (262)
  var phiL = -64 * u, phiR = 64 * u2;
  var rL = 54 + 208 * Math.pow(u, 0.85), rR = 54 + 208 * Math.pow(u2, 0.85);
  if (DOM3.el.wpL) { DOM3.el.wpL.setAttribute('transform', 'translate(330,356) rotate(' + phiL.toFixed(1) + ')'); }
  if (DOM3.el.wpR) { DOM3.el.wpR.setAttribute('transform', 'translate(668,354) rotate(' + phiR.toFixed(1) + ')'); }
  if (DOM3.el.wpLArm) { DOM3.el.wpLArm.setAttribute('y2', (-rL).toFixed(1)); }
  if (DOM3.el.wpRArm) { DOM3.el.wpRArm.setAttribute('y2', (-rR).toFixed(1)); }
  if (DOM3.el.wpLBlade) { DOM3.el.wpLBlade.setAttribute('transform', 'translate(0,' + (-rL).toFixed(1) + ')'); }
  if (DOM3.el.wpRBlade) { DOM3.el.wpRBlade.setAttribute('transform', 'translate(0,' + (-rR).toFixed(1) + ')'); }
  if (DOM3.el.wiperSvg) { DOM3.el.wiperSvg.style.display = (cpOn && rainOn) ? '' : 'none'; }
  if (DOM3.el.hoodWipers) {
    DOM3.el.hoodWipers.style.display = (hoodOn && rainOn) ? '' : 'none';
    if (hoodOn && rainOn) {
      if (DOM3.el.hwL) { DOM3.el.hwL.style.transform = 'rotate(' + (-72 + 62 * u).toFixed(1) + 'deg)'; }
      if (DOM3.el.hwR) { DOM3.el.hwR.style.transform = 'rotate(' + (-72 + 60 * u2).toFixed(1) + 'deg)'; }
    }
  }
  DOM3.wiperU = u; DOM3.wiperAngL = phiL; DOM3.wiperReach = rL;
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
