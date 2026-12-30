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
