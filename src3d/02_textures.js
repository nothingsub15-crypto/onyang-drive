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
