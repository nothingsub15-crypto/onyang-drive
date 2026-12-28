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
function texAsphalt() {
  var k = mkCv(256, 256), g = k.g;
  g.fillStyle = '#d6d6d9'; g.fillRect(0, 0, 256, 256);
  for (var i = 0; i < 9000; i++) {
    var x = rnd1(i * 3.1) * 256, y = rnd1(i * 7.7 + 5) * 256, s = 0.6 + rnd1(i * 1.3) * 1.6;
    var v = rnd1(i * 9.9);
    var c = v < 0.5 ? 255 : 20;
    g.fillStyle = 'rgba(' + c + ',' + c + ',' + c + ',' + (0.05 + rnd1(i) * 0.12) + ')';
    g.fillRect(x, y, s, s);
  }
  // faint long cracks and repair lines
  for (var j = 0; j < 5; j++) {
    g.strokeStyle = 'rgba(30,30,34,0.10)'; g.lineWidth = 1;
    g.beginPath(); var x0 = rnd1(j * 5.3) * 256, y0 = rnd1(j * 2.9) * 256; g.moveTo(x0, y0);
    for (var q = 0; q < 6; q++) { x0 += (rnd1(j + q) - 0.5) * 40; y0 += 14 + rnd1(j * q + 3) * 18; g.lineTo(x0, y0); }
    g.stroke();
  }
  return cvTex(k.c, true, true);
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

/* ---------- building facades: [kind] = {day, emi, tileW, tileH(m), floors} ---------- */
function facadeOffice(night, v) {
  // 512x512 = 12 m wide x 12 m tall (4 storeys): ribbon window bands with mullions (v = 0/1 variant: mullion rhythm + tint)
  v = v | 0;
  var k = mkCv(512, 512), g = k.g;
  if (!night) {
    g.fillStyle = v === 0 ? '#f2f1ee' : '#e9e7e2'; g.fillRect(0, 0, 512, 512);
    var mull = v === 0 ? 8 : 4, mw = 512 / mull;
    for (var fl = 0; fl < 4; fl++) {
      var y0 = 512 - (fl + 1) * 128;           // canvas y of storey top
      // spandrel wall 0..30 px (0.7 m)
      g.fillStyle = v === 0 ? 'rgba(0,0,0,0.05)' : 'rgba(0,0,0,0.09)'; g.fillRect(0, y0 + 96, 512, 32);
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, y0 + 95, 512, 3);
      // glass band: 30..96 px (1.55 m tall, sill 0.75 m)
      var gr = g.createLinearGradient(0, y0 + 30, 0, y0 + 96);
      if (v === 0) { gr.addColorStop(0, '#9fb2c6'); gr.addColorStop(0.45, '#7c90a6'); gr.addColorStop(1, '#62748a'); }
      else { gr.addColorStop(0, '#92a8be'); gr.addColorStop(0.45, '#70869b'); gr.addColorStop(1, '#566a7e'); }
      g.fillStyle = gr; g.fillRect(0, y0 + 30, 512, 66);
      // reflection streaks
      for (var m2 = 0; m2 < 4; m2++) {
        g.fillStyle = 'rgba(220,235,250,0.18)';
        var sx0 = m2 * 128 + (v === 0 ? 10 : 62);
        g.beginPath(); g.moveTo(sx0, y0 + 96); g.lineTo(sx0 + 38, y0 + 30); g.lineTo(sx0 + 60, y0 + 30); g.lineTo(sx0 + 22, y0 + 96); g.fill();
      }
      // mullions and frames
      g.fillStyle = v === 0 ? '#59616b' : '#4a515a';
      for (var mx = 0; mx < mull; mx++) { g.fillRect(mx * mw - 2, y0 + 28, v === 0 ? 5 : 7, 70); }
      g.fillRect(0, y0 + 28, 512, 4); g.fillRect(0, y0 + 94, 512, 4);
      // projecting sill + shadow beneath it, lintel shadow above (3D depth cue)
      g.fillStyle = v === 0 ? '#f8f7f4' : '#efede8'; g.fillRect(0, y0 + 94, 512, 6);
      g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(0, y0 + 100, 512, 6);
      g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, y0 + 24, 512, 5);
      // random dark/curtain panes
      for (var p = 0; p < 8; p++) {
        var hh = rnd1(fl * 31 + p * 7.3 + v * 19.7);
        if (hh < 0.22) { g.fillStyle = 'rgba(40,50,62,0.42)'; g.fillRect(p * 64 + 3, y0 + 34, 58, 60); }
        else if (hh > 0.8) { g.fillStyle = 'rgba(235,228,214,0.5)'; g.fillRect(p * 64 + 3, y0 + 34, 58, 22); }
      }
    }
  } else {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
    for (var fl2 = 0; fl2 < 4; fl2++) {
      var y1 = 512 - (fl2 + 1) * 128;
      for (var p2 = 0; p2 < 8; p2++) {
        var h2 = rnd1(fl2 * 13.7 + p2 * 5.1 + 3 + v * 23.1);
        if (h2 < (v === 0 ? 0.55 : 0.44)) {
          var br = 0.55 + rnd1(fl2 + p2 * 2.2 + v * 5) * 0.45;
          var gg = g.createLinearGradient(0, y1 + 32, 0, y1 + 94);
          gg.addColorStop(0, 'rgba(255,232,180,' + br + ')'); gg.addColorStop(1, 'rgba(255,200,120,' + (br * 0.8) + ')');
          g.fillStyle = gg; g.fillRect(p2 * 64 + 3, y1 + 32, 58, 62);
          if (h2 < 0.25) { g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(p2 * 64 + 3, y1 + 32, 58, 24); }
        }
      }
    }
  }
  return k.c;
}
function facadeApt(night, v) {
  // 512x512 = 12 m x 12 m: Korean apartment slab: balcony windows + railing band (v: pier rhythm / enclosed balconies)
  v = v | 0;
  var k = mkCv(512, 512), g = k.g;
  if (!night) {
    g.fillStyle = v === 0 ? '#f3f1ec' : '#ece9e3'; g.fillRect(0, 0, 512, 512);
    for (var fl = 0; fl < 4; fl++) {
      var y0 = 512 - (fl + 1) * 128;
      // vertical piers every 6 m (256 px); variant 1 has a 4 m rhythm
      if (v === 0) { g.fillStyle = 'rgba(0,0,0,0.07)'; g.fillRect(0, y0, 256, 128); }
      else { g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(0, y0, 170, 128); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(342, y0, 170, 128); }
      var gr = g.createLinearGradient(0, y0 + 22, 0, y0 + 86);
      if (v === 0) { gr.addColorStop(0, '#a7b8c8'); gr.addColorStop(0.5, '#8095aa'); gr.addColorStop(1, '#6b7f95'); }
      else { gr.addColorStop(0, '#b6c4d2'); gr.addColorStop(0.5, '#8c9fb2'); gr.addColorStop(1, '#74879b'); }
      g.fillStyle = gr; g.fillRect(18, y0 + 24, 220, 62); g.fillRect(274, y0 + 24, 220, 62);
      g.fillStyle = 'rgba(235,238,240,0.55)';
      g.fillRect(18, y0 + 58, 220, 4); g.fillRect(274, y0 + 58, 220, 4);
      g.fillStyle = '#c7ccd2';
      for (var b = 0; b < 10; b++) { g.fillRect(24 + b * 23, y0 + 24, 3, 62); g.fillRect(280 + b * 23, y0 + 24, 3, 62); }
      g.fillStyle = '#717985'; g.fillRect(16, y0 + 22, 224, 4); g.fillRect(16, y0 + 84, 224, 5); g.fillRect(272, y0 + 22, 224, 4); g.fillRect(272, y0 + 84, 224, 5);
      // balcony slab shadow under the rail + outer slab lip highlight
      g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(14, y0 + 89, 228, 7); g.fillRect(270, y0 + 89, 228, 7);
      g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(16, y0 + 84, 224, 2); g.fillRect(272, y0 + 84, 224, 2);
      g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(0, y0, 512, 6);
      g.fillRect(124, y0 + 22, 5, 64); g.fillRect(380, y0 + 22, 5, 64);
      g.fillStyle = 'rgba(0,0,0,0.05)'; g.fillRect(0, y0 + 122, 512, 4);
      for (var p = 0; p < 4; p++) { if (rnd1(fl * 9 + p * 3.1 + v * 13.3) < 0.3) { g.fillStyle = 'rgba(45,55,66,0.3)'; g.fillRect(20 + p * 128, y0 + 28, 118, 56); } }
    }
  } else {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
    for (var fl2 = 0; fl2 < 4; fl2++) {
      var y1 = 512 - (fl2 + 1) * 128;
      for (var p2 = 0; p2 < 4; p2++) {
        var h2 = rnd1(fl2 * 7.1 + p2 * 4.7 + 1 + v * 9.7);
        if (h2 < (v === 0 ? 0.42 : 0.50)) {
          var br = 0.5 + rnd1(fl2 + p2 * 1.3 + v * 3) * 0.5;
          g.fillStyle = 'rgba(255,214,150,' + br + ')';
          g.fillRect(20 + p2 * 128, y1 + 26, 118, 58);
          g.fillStyle = 'rgba(255,236,196,' + (br * 0.6) + ')'; g.fillRect(26 + p2 * 128, y1 + 34, 50, 44);
        }
      }
    }
  }
  return k.c;
}
function facadeHouse(night, v) {
  // 512x512 = 8 m wide x 6 m tall (2 storeys): stucco wall with 2 windows per storey (v: window frames / wall tint)
  v = v | 0;
  var k = mkCv(512, 512), g = k.g;
  if (!night) {
    g.fillStyle = v === 0 ? '#f6f4ef' : '#efece5'; g.fillRect(0, 0, 512, 512);
    for (var i = 0; i < 700; i++) { g.fillStyle = 'rgba(0,0,0,' + (0.015 + rnd1(i + v * 77) * 0.03) + ')'; g.fillRect(rnd1(i * 2.1 + v * 9) * 512, rnd1(i * 5.7 + v * 3) * 512, 3, 2); }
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
        var gr = g.createLinearGradient(0, wy, 0, wy + 110);
        if (v === 0) { gr.addColorStop(0, '#9fb0c2'); gr.addColorStop(1, '#5f7186'); }
        else { gr.addColorStop(0, '#a9b8a6'); gr.addColorStop(1, '#67786c'); }
        g.fillStyle = gr; g.fillRect(wx, wy, 120, 110);
        g.fillStyle = '#e9e7e2'; g.fillRect(wx + 57, wy, 6, 110); g.fillRect(wx, wy + 52, 120, 5);
        g.strokeStyle = v === 0 ? '#c8c6c0' : '#b3aea4'; g.lineWidth = 5; g.strokeRect(wx, wy, 120, 110);
        if (rnd1(fl * 3 + w * 5.1 + v * 7.7) < 0.3) { g.fillStyle = 'rgba(50,60,70,0.35)'; g.fillRect(wx + 3, wy + 3, 54, 106); }
      }
    }
  } else {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
    for (var fl2 = 0; fl2 < 2; fl2++) {
      var y1 = 512 - (fl2 + 1) * 256;
      for (var w2 = 0; w2 < 2; w2++) {
        if (rnd1(fl2 * 5.3 + w2 * 2.9 + 4 + v * 11.1) < 0.42) {
          var wx2 = 70 + w2 * 256 + (v === 1 ? (w2 === 0 ? 16 : -16) : 0);
          g.fillStyle = 'rgba(255,206,130,0.9)';
          g.fillRect(wx2 + 2, y1 + 78, 116, 106);
          g.fillStyle = 'rgba(255,235,190,0.5)'; g.fillRect(wx2 + 8, y1 + 84, 46, 96);
        }
      }
    }
  }
  return k.c;
}
function facadePlain(night, v) {
  // 512x512 = 12 m x 12 m: concrete panels with plain square windows (v: 3 wide vs 4 narrow windows per panel)
  v = v | 0;
  var k = mkCv(512, 512), g = k.g;
  if (!night) {
    g.fillStyle = v === 0 ? '#f1f0ed' : '#e8e6e1'; g.fillRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(0,0,0,0.07)'; g.lineWidth = 2;
    for (var l = 0; l <= 4; l++) { g.beginPath(); g.moveTo(l * 128, 0); g.lineTo(l * 128, 512); g.stroke(); }
    var nW = v === 0 ? 3 : 4, wW = v === 0 ? 92 : 68, step = 512 / nW;
    for (var fl = 0; fl < 4; fl++) {
      var y0 = 512 - (fl + 1) * 128;
      g.fillStyle = 'rgba(0,0,0,0.03)'; g.fillRect(0, y0 + 124, 512, 3);
      for (var w = 0; w < nW; w++) {
        var wx = (step - wW) / 2 + w * step, wy = y0 + 42;
        var gr = g.createLinearGradient(0, wy, 0, wy + 62);
        if (v === 0) { gr.addColorStop(0, '#a9b8c8'); gr.addColorStop(1, '#6f8195'); }
        else { gr.addColorStop(0, '#9db0a8'); gr.addColorStop(1, '#647a72'); }
        g.fillStyle = gr; g.fillRect(wx, wy, wW, 62);
        g.strokeStyle = '#dfe0e1'; g.lineWidth = 4; g.strokeRect(wx, wy, wW, 62);
        g.fillStyle = '#dfe0e1'; g.fillRect(wx + wW / 2 - 2, wy, 4, 62);
        // sill + shadow, lintel shadow
        g.fillStyle = v === 0 ? '#f6f5f2' : '#efede8'; g.fillRect(wx - 6, wy + 62, wW + 12, 6);
        g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(wx - 6, wy + 68, wW + 12, 6);
        g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(wx, wy - 4, wW, 4);
      }
    }
  } else {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
    var nW2 = v === 0 ? 3 : 4, wW2 = v === 0 ? 92 : 68, step2 = 512 / nW2;
    for (var fl2 = 0; fl2 < 4; fl2++) {
      var y1 = 512 - (fl2 + 1) * 128;
      for (var w2 = 0; w2 < nW2; w2++) {
        if (rnd1(fl2 * 3.7 + w2 * 6.1 + 2 + v * 8.9) < 0.45) {
          g.fillStyle = 'rgba(235,240,215,0.85)'; g.fillRect((step2 - wW2) / 2 + w2 * step2 + 2, y1 + 44, wW2 - 4, 58);
        }
      }
    }
  }
  return k.c;
}
function facadeShop(night, v) {
  // 512x256 = 12 m wide x 3.4 m tall: ground-floor storefront glass with doors and columns (v: awning layout + door placement)
  v = v | 0;
  var k = mkCv(512, 256), g = k.g;
  if (!night) {
    g.fillStyle = v === 0 ? '#efede8' : '#e7e3dc'; g.fillRect(0, 0, 512, 256);
    for (var bay = 0; bay < 4; bay++) {
      var x0 = bay * 128;
      g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(x0, 0, 10, 256);
      var gy0 = 256 - 2.55 * 75.3, gy1 = 256 - 0.35 * 75.3;
      var gr = g.createLinearGradient(0, gy0, 0, gy1);
      if (v === 0) { gr.addColorStop(0, '#b3c4d4'); gr.addColorStop(0.5, '#8ea3b8'); gr.addColorStop(1, '#6d8298'); }
      else { gr.addColorStop(0, '#bcc9c0'); gr.addColorStop(0.5, '#93a597'); gr.addColorStop(1, '#6e8174'); }
      g.fillStyle = gr; g.fillRect(x0 + 12, gy0, 104, gy1 - gy0);
      var hv = rnd1(bay * 7.7 + 1 + v * 17.3);
      g.fillStyle = 'rgba(255,240,210,' + (0.10 + hv * 0.15) + ')'; g.fillRect(x0 + 20, gy0 + 30, 88, 50);
      // sky reflection streaks across the shop glass
      g.save(); g.beginPath(); g.rect(x0 + 12, gy0, 104, gy1 - gy0); g.clip();
      g.fillStyle = 'rgba(235,244,255,0.22)'; g.beginPath(); g.moveTo(x0 + 20, gy1); g.lineTo(x0 + 62, gy0); g.lineTo(x0 + 82, gy0); g.lineTo(x0 + 40, gy1); g.fill();
      g.fillStyle = 'rgba(235,244,255,0.12)'; g.beginPath(); g.moveTo(x0 + 78, gy1); g.lineTo(x0 + 103, gy0 + 20); g.lineTo(x0 + 112, gy0 + 20); g.lineTo(x0 + 94, gy1); g.fill();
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
      g.fillRect(x0 + 12, gy0, 104, 4); g.fillRect(x0 + 60, gy0, 5, gy1 - gy0); g.fillRect(x0 + 12, gy0, 4, gy1 - gy0); g.fillRect(x0 + 112, gy0, 4, gy1 - gy0);
      g.fillStyle = '#8c8a86'; g.fillRect(x0 + 10, gy1, 110, 256 - gy1);
      // awning strip above glass (variant 1 leaves every other bay without an awning)
      if (v === 0 || bay % 2 === 0) {
        g.fillStyle = ['#b23b32', '#2e6a4b', '#2b5a8c', '#b7872c'][Math.floor(hv * 4) % 4];
        g.fillRect(x0 + 12, gy0 - 14, 104, 10);
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x0 + 12, gy0 - 4, 104, 5);
      }
    }
  } else {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 256);
    for (var bay2 = 0; bay2 < 4; bay2++) {
      var x1 = bay2 * 128;
      var hv2 = rnd1(bay2 * 3.3 + 9 + v * 5.3);
      if (hv2 < (v === 0 ? 0.72 : 0.60)) {
        var gy0b = 256 - 2.55 * 75.3, gy1b = 256 - 0.35 * 75.3;
        var gg = g.createLinearGradient(0, gy0b, 0, gy1b);
        gg.addColorStop(0, 'rgba(255,236,190,0.95)'); gg.addColorStop(1, 'rgba(255,196,120,0.75)');
        g.fillStyle = gg; g.fillRect(x1 + 14, gy0b + 4, 100, gy1b - gy0b - 4);
        g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(x1 + 60, gy0b, 5, gy1b - gy0b);
      }
    }
  }
  return k.c;
}

var FACADES = null;
var FACADE_VARIANTS = 2;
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
    var day = [], emi = [];
    for (var v = 0; v < FACADE_VARIANTS; v++) {
      day.push(cvTex(d[1](false, v), true, true));
      emi.push(cvTex(d[1](true, v), true, true));
    }
    FACADES[d[0]] = { day: day, emi: emi, tileW: d[2], tileH: d[3], floors: d[4] };
  }
  return FACADES;
}

/* ---------- generic effect textures ---------- */
function texGlow() {
  var k = mkCv(128, 128), g = k.g;
  var gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,250,235,0.85)');
  gr.addColorStop(0.45, 'rgba(255,240,210,0.22)'); gr.addColorStop(1, 'rgba(255,235,200,0)');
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
  gr.addColorStop(0, 'rgba(255,252,242,1)'); gr.addColorStop(0.10, 'rgba(255,246,224,0.8)');
  gr.addColorStop(0.30, 'rgba(255,240,206,0.20)'); gr.addColorStop(1, 'rgba(255,235,200,0)');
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
function texGrille() {
  var k = mkCv(128, 64), g = k.g;
  g.fillStyle = '#0d0e10'; g.fillRect(0, 0, 128, 64);
  g.strokeStyle = '#2a2d33'; g.lineWidth = 2;
  for (var x = 6; x < 128; x += 12) { g.beginPath(); g.moveTo(x, 4); g.lineTo(x + 6, 60); g.stroke(); }
  g.strokeStyle = '#3b3f47'; g.lineWidth = 1;
  for (var y = 8; y < 64; y += 12) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke(); }
  return cvTex(k.c, true, false);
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
var ATLAS2 = null;         // shop signs & bus stop plates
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
  // shop sign faces: real OSM names + generic category words
  var shopTiles = {};
  for (i = 0; i < buildings.length; i++) {
    var b = buildings[i];
    if (!b.hasShop || b.f) { continue; }
    var txt = b.sign || GEN_SIGN[Math.floor(b.av * 1000) % GEN_SIGN.length];
    var key = txt + '|' + b.signCol;
    if (shopTiles[key]) { continue; }
    shopTiles[key] = 1;
    (function (name, col, isReal) {
      A2.add('shop:' + name + '|' + col, 256, 72, function (g, w, h) {
        g.fillStyle = col; g.fillRect(0, 0, w, h);
        var c = hexToRgb(col), lum = (c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1);
        g.fillStyle = lum > 165 ? '#22262c' : '#ffffff';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        var fs = name.length > 7 ? 29 : (name.length > 5 ? 35 : 42);
        g.font = '700 ' + fs + 'px ' + FONT_KR_B;
        g.fillText(name, w / 2, h / 2 + 3, w - 20);
      });
    })(txt, b.signCol, !!b.sign);
  }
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
var DUSK_EL = 8 * DEG;   // low evening sun (long shadows)
function buildSkyCanvas(phase) {
  var W = 2048, H = 1024, k = mkCv(W, H), g = k.g;
  var KS = W / 1024;   // pixel scale relative to the 1024x512 design
  var night = phase === 2, dusk = phase === 1;
  // sky vertical gradient
  var gr = g.createLinearGradient(0, 0, 0, H);
  if (!night && !dusk) {
    gr.addColorStop(0.00, '#0d3f8f');
    gr.addColorStop(0.18, '#1b58ad');
    gr.addColorStop(0.34, '#3a7cc4');
    gr.addColorStop(0.44, '#7fb0dd');
    gr.addColorStop(0.488, '#bcd8ec');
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
    gr.addColorStop(0.00, '#04060d');
    gr.addColorStop(0.30, '#0a1327');
    gr.addColorStop(0.46, '#182742');
    gr.addColorStop(0.495, '#2a3752');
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
    // warm haze around the sun + bright horizon under it
    bigGlow(sx, sy, 230 * KS, 'rgba(255,248,226,0.95)', 'rgba(255,240,205,0.30)');
    bigGlow(sx, sy, 60 * KS, 'rgba(255,255,250,1)', 'rgba(255,250,235,0.85)');
    g.fillStyle = '#fffdf6'; g.beginPath(); g.arc(sx, sy, 13 * KS, 0, 6.283); g.fill();
    // bright horizon glow near sun azimuth (drawn with horizontal wrap duplicates so the equirect seam never shows)
    for (var oxh = -W; oxh <= W; oxh += W) {
      var hg = g.createRadialGradient(sx + oxh, H * 0.5, 0, sx + oxh, H * 0.5, 300 * KS);
      hg.addColorStop(0, 'rgba(255,244,220,0.55)'); hg.addColorStop(0.5, 'rgba(240,236,224,0.18)'); hg.addColorStop(1, 'rgba(240,236,224,0)');
      g.save(); g.beginPath(); g.rect(0, H * 0.30, W, H * 0.22); g.clip(); g.fillStyle = hg; g.fillRect(0, H * 0.30, W, H * 0.22); g.restore();
    }
    // clouds: soft layered ellipses above horizon
    for (var c2 = 0; c2 < 260; c2++) {
      var cu = rnd1(c2 * 3.3 + 1.1), cv = 0.12 + rnd1(c2 * 7.9 + 2.3) * 0.30;
      var cx2 = cu * W, cy2 = cv * H;
      var rw = (26 + rnd1(c2 * 2.1) * 90) * KS, rh = rw * (0.20 + rnd1(c2 * 4.7) * 0.14);
      var cl = 0.20 + rnd1(c2 * 5.3) * 0.38;
      for (var ox2 = -W; ox2 <= W; ox2 += W) {
        var rg2 = g.createRadialGradient(cx2 + ox2, cy2, 0, cx2 + ox2, cy2, rw);
        rg2.addColorStop(0, 'rgba(255,255,255,' + cl + ')'); rg2.addColorStop(0.55, 'rgba(244,247,252,' + (cl * 0.55) + ')'); rg2.addColorStop(1, 'rgba(240,244,250,0)');
        g.fillStyle = rg2; g.save(); g.translate(cx2 + ox2, cy2); g.scale(1, rh / rw); g.translate(-(cx2 + ox2), -cy2);
        g.beginPath(); g.arc(cx2 + ox2, cy2, rw, 0, 6.283); g.fill(); g.restore();
      }
    }
  } else if (dusk) {
    // low orange sun: big warm halo, bright band along the horizon, lit cloud undersides
    bigGlow(sx, sy, 360 * KS, 'rgba(255,176,96,0.92)', 'rgba(255,140,70,0.30)');
    bigGlow(sx, sy, 80 * KS, 'rgba(255,232,180,1)', 'rgba(255,208,140,0.85)');
    g.fillStyle = '#fff4d2'; g.beginPath(); g.arc(sx, sy, 15 * KS, 0, 6.283); g.fill();
    for (var oxh2 = -W; oxh2 <= W; oxh2 += W) {
      var hg2 = g.createRadialGradient(sx + oxh2, H * 0.5, 0, sx + oxh2, H * 0.5, 380 * KS);
      hg2.addColorStop(0, 'rgba(255,196,120,0.62)'); hg2.addColorStop(0.45, 'rgba(240,150,110,0.22)'); hg2.addColorStop(1, 'rgba(240,150,110,0)');
      g.save(); g.beginPath(); g.rect(0, H * 0.28, W, H * 0.24); g.clip(); g.fillStyle = hg2; g.fillRect(0, H * 0.28, W, H * 0.24); g.restore();
    }
    // 40 faint early stars high up
    for (var st = 0; st < 40; st++) {
      g.fillStyle = 'rgba(230,235,250,' + (0.12 + rnd1(st * 3.1) * 0.25) + ')';
      g.fillRect(rnd1(st * 2.3 + 4) * W, rnd1(st * 5.1 + 7) * H * 0.22, 1.5, 1.5);
    }
    // clouds: violet-grey bodies with warm orange undersides near the sun
    for (var c3 = 0; c3 < 230; c3++) {
      var cu3 = rnd1(c3 * 3.3 + 1.7), cv3 = 0.16 + rnd1(c3 * 7.9 + 2.9) * 0.28;
      var cx3 = cu3 * W, cy3 = cv3 * H;
      var rw3 = (30 + rnd1(c3 * 2.1) * 96) * KS, rh3 = rw3 * (0.18 + rnd1(c3 * 4.7) * 0.14);
      var cl3 = 0.18 + rnd1(c3 * 5.3) * 0.34;
      var du = Math.min(1, Math.abs(cu3 - su) / 0.28);
      var warm = 1 - du;
      for (var ox3 = -W; ox3 <= W; ox3 += W) {
        var rg3 = g.createRadialGradient(cx3 + ox3, cy3, 0, cx3 + ox3, cy3, rw3);
        rg3.addColorStop(0, 'rgba(' + Math.round(150 + 90 * warm) + ',' + Math.round(120 + 20 * warm) + ',' + Math.round(150 - 30 * warm) + ',' + cl3 + ')');
        rg3.addColorStop(0.55, 'rgba(' + Math.round(120 + 110 * warm) + ',' + Math.round(92 + 35 * warm) + ',' + Math.round(130 - 25 * warm) + ',' + (cl3 * 0.5) + ')');
        rg3.addColorStop(1, 'rgba(140,120,150,0)');
        g.fillStyle = rg3; g.save(); g.translate(cx3 + ox3, cy3); g.scale(1, rh3 / rw3); g.translate(-(cx3 + ox3), -cy3);
        g.beginPath(); g.arc(cx3 + ox3, cy3, rw3, 0, 6.283); g.fill(); g.restore();
      }
    }
  } else {
    // stars
    for (var s2 = 0; s2 < 300; s2++) {
      var sx2 = rnd1(s2 * 2.3 + 4) * W, sy2 = rnd1(s2 * 5.1 + 7) * H * 0.45;
      var br = 0.25 + rnd1(s2 * 7.7) * 0.55;
      g.fillStyle = 'rgba(220,230,250,' + br + ')'; g.fillRect(sx2, sy2, 1.5, 1.5);
    }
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
