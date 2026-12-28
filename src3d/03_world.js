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
Geo.prototype.toMesh = function (mat, cast, recv) {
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
  var g = new Geo();
  for (var i = 0; i < groundCells.length; i++) {
    var c = groundCells[i], x0 = c.x, x1 = c.x + c.w, y0 = c.y, y1 = c.y + c.h;
    var col = C3(c.col);
    g.quad([x0, 0, -y0], [x0, 0, -y1], [x1, 0, -y1], [x1, 0, -y0], null, col, [0, 1, 0]);
  }
  var mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  var m = g.toMesh(mat, false, true);
  addToScene(m);

  // base plane far outside the patchwork
  var bg = mkCv(64, 64), bgx = bg.g;
  bgx.fillStyle = '#7e866c'; bgx.fillRect(0, 0, 64, 64);
  for (var q = 0; q < 300; q++) { bgx.fillStyle = 'rgba(0,0,0,' + (rnd1(q) * 0.10) + ')'; bgx.fillRect(rnd1(q * 3.3) * 64, rnd1(q * 5.1) * 64, 4, 4); }
  var bt = cvTex(bg.c, true, true); bt.repeat.set(90, 90);
  var base = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000), new THREE.MeshLambertMaterial({ map: bt }));
  base.rotation.x = -Math.PI / 2; base.position.y = -0.08;
  addToScene(base, { mirror: false });
}

function areaColor(t) {
  if (t === 'water') { return null; }
  if (t === 'ped') { return '#b7b1a4'; }
  if (t === 'park' || t === 'wood' || t === 'green') { return '#6d8759'; }
  if (t === 'pitch') { return '#7b8a62'; }
  if (t === 'parking') { return '#606266'; }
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
  addToScene(g.toMesh(mat, false, true));
  var matP = new THREE.MeshLambertMaterial({ map: texPlaza(), vertexColors: true, side: THREE.DoubleSide });
  applyGroundFade(matP, 12, 40, 0.80);
  addToScene(gp.toMesh(matP, false, true));
  var matW = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.35, envMapIntensity: 1.3, side: THREE.DoubleSide });
  addToScene(gw.toMesh(matW, false, true));
  W3.mats.water = matW;
  // streams
  var gs = new Geo();
  var swMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.10, metalness: 0.35, envMapIntensity: 1.4, side: THREE.DoubleSide });
  for (var s = 0; s < streams.length; s++) {
    var st = streams[s];
    ribbon(gs, st.pts, st.w / 2, -st.w / 2, 0.05, 1, 1, C3('#2e4d63'));
  }
  addToScene(gs.toMesh(swMat, false, true));
}

/* =========================================================================================
   ROADS, SIDEWALKS, MARKINGS
   ========================================================================================= */
function roadBaseColor(r) {
  if (r.b) { return '#5a5b5f'; }
  if (r.c === 'service' || r.c === 'track') { return '#636468'; }
  if (r.c === 'pedestrian') { return '#8f8b82'; }
  if (r.c === 'primary' || r.c === 'secondary' || r.c === 'tertiary' || r.c === 'primary_link' || r.c === 'secondary_link' || r.c === 'tertiary_link' || r.c === 'trunk' || r.c === 'motorway') { return r.seed < 0.5 ? '#7c7e84' : '#82848a'; }
  return r.seed < 0.33 ? '#88898e' : (r.seed < 0.66 ? '#8d8e93' : '#84858a');
}
function roadY(r) {
  var y = 0.06;
  if (r.b) { y = 0.074; }
  else if (r.c === 'service' || r.c === 'track') { y = 0.050; }
  else if (r.c === 'pedestrian' || r.c === 'living_street') { y = 0.054; }
  else if (r.c === 'primary' || r.c === 'primary_link' || r.c === 'trunk') { y = 0.070; }
  else if (r.c === 'secondary' || r.c === 'secondary_link') { y = 0.066; }
  else if (r.c === 'tertiary' || r.c === 'tertiary_link') { y = 0.062; }
  return y + ((r.i || 0) % 5) * 0.0007;
}
function buildRoads() {
  var texA = texAsphalt();
  W3.texAsphalt = texA;
  // single asphalt texture shared across road classes: repeat unit = 6 m across / along
  var g = new Geo();
  for (var i = 0; i < roads.length; i++) {
    var r = roads[i];
    ribbon(g, r.pts, r.w / 2, -r.w / 2, roadY(r), 1 / 6, 1 / 6, C3(roadBaseColor(r)));
  }
  var matA = new THREE.MeshLambertMaterial({ map: texA, vertexColors: true, side: THREE.DoubleSide });
  var m = g.toMesh(matA, false, true);
  addToScene(m); W3.mats.road = matA;

  // sidewalks + kerbs
  var texS = texSidewalk();
  var gs = new Geo(), gk = new Geo();
  for (var j = 0; j < roads.length; j++) {
    var rd = roads[j];
    if (!(rd.sw > 0.05)) { continue; }
    var y = 0.145;
    var col = tint3('#d6d1c6', 0.94 + (rd.seed || 0) * 0.1);
    ribbon(gs, rd.pts, rd.w / 2 + rd.sw, rd.w / 2, y, 1 / 2, 1 / 2, col);
    ribbon(gs, rd.pts, -rd.w / 2, -rd.w / 2 - rd.sw, y, 1 / 2, 1 / 2, col);
    curbFace(gk, rd.pts, rd.w / 2, roadY(rd), y, C3('#a9a49a'));
    curbFace(gk, rd.pts, -rd.w / 2, roadY(rd), y, C3('#a9a49a'));
  }
  var matS = new THREE.MeshLambertMaterial({ map: texS, vertexColors: true, side: THREE.DoubleSide });
  applyGroundFade(matS, 11, 34, 0.80);
  addToScene(gs.toMesh(matS, false, true));
  var matK = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  addToScene(gk.toMesh(matK, false, false));
  W3.mats.sidewalk = matS;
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
  var cross = M.crossings || [];
  function nearCrossing(x, y, r) {
    for (var c = 0; c < cross.length; c++) {
      var dx = cross[c][0] - x, dy = cross[c][1] - y;
      if (dx * dx + dy * dy < r * r) { return true; }
    }
    return false;
  }
  for (var i = 0; i < roads.length; i++) {
    var r = roads[i];
    if (r.b || r.c === 'service' || r.c === 'track' || r.c === 'pedestrian' || r.w < 5.5) { continue; }
    var y0 = roadY(r);
    var base = C3(roadBaseColor(r));
    var pts = r.pts, n = pts.length >> 1;
    // 1) wheel tracks: two slightly darker bands per lane
    var lanes = Math.max(1, Math.round((r.w - (r.o ? 0.8 : 1.4)) / 3.2));
    var trA = tint3Arr(base, 0.86), trB = tint3Arr(base, 0.82);
    for (var ln = 0; ln < lanes; ln++) {
      var off = -r.w / 2 + (ln + 0.5) * r.w / lanes;
      ribbon(gWear, pts, off + 0.56, off + 0.96, y0 + 0.0035, 1 / 6, 1 /6, trA);
      ribbon(gWear, pts, off - 0.96, off - 0.56, y0 + 0.0035, 1 / 6, 1 / 6, trB);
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
        if (h1 < 0.55) {
          var pl = 2.4 + h2 * 4.2, pw = Math.min(1.2 + h3 * 1.8, r.w - 1.2);
          if (pw > 0.8) {
            var po = (rnd1(k * 6.1) - 0.5) * (r.w - pw - 1.0);
            var pcx = px - ty * po + tx * (pl * 0.2), pcy = py + tx * po + ty * (pl * 0.2);
            var pa = [pcx - tx * pl / 2 - ty * pw / 2, pcy - ty * pl / 2 + tx * pw / 2];
            var pb = [pcx + tx * pl / 2 - ty * pw / 2, pcy + ty * pl / 2 + tx * pw / 2];
            var pc2 = [pcx + tx * pl / 2 + ty * pw / 2, pcy + ty * pl / 2 - tx * pw / 2];
            var pd = [pcx - tx * pl / 2 + ty * pw / 2, pcy - ty * pl / 2 - tx * pw / 2];
            var pcol = tint3Arr(base, h3 < 0.5 ? 0.82 : 1.07);
            var yP = y0 + 0.0042;
            gWear.quad([pa[0], yP, -pa[1]], [pb[0], yP, -pb[1]], [pc2[0], yP, -pc2[1]], [pd[0], yP, -pd[1]],
              [[pa[0] / 6, pa[1] / 6], [pb[0] / 6, pb[1] / 6], [pc2[0] / 6, pc2[1] / 6], [pd[0] / 6, pd[1] / 6]], pcol, [0, 1, 0]);
          }
        }
        // manhole
        if (h2 < 0.55 && MAN.length < 320 && !nearCrossing(px, py, 9)) {
          var mo = (rnd1(k * 8.9) - 0.5) * (r.w - 2.4);
          MAN.push([px - ty * mo, y0 + 0.0125, -(py + tx * mo), h3 * 6.283]);
        }
      }
      acc += dl;
    }
  }
  if (gWear.nv) {
    var matWear = new THREE.MeshLambertMaterial({ map: texA, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: THREE.DoubleSide });
    addToScene(gWear.toMesh(matWear, false, true));
    W3.mats.roadWear = matWear;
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
  W3.stats.roadWearVerts = gWear.nv;
}
function scene_addDetail(mesh) { mesh.layers.enable(2); W3.scene.add(mesh); return mesh; }

function buildMarkings() {
  var g = new Geo();       // white / yellow paint, vertex colours
  var colY = C3('#dcb73a'), colW = C3('#cbc8be'), colD = C3('#c3c0b6');
  var i, j;
  function paintTape(ax, ay, bx, by, w, y, col) {
    if (!isFinite(ax + ay + bx + by)) { return; }
    var dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy); if (l < 1e-3) { return; }
    var nx = -dy / l * w / 2, ny = dx / l * w / 2;
    // three coords; order for upward normal: A(left at a) -> B(right at a)?? build CCW from above
    var a = [ax + nx, y, -(ay + ny)], b = [ax - nx, y, -(ay - ny)], c = [bx - nx, y, -(by - ny)], d = [bx + nx, y, -(by + ny)];
    g.quad(a, b, c, d, null, col, [0, 1, 0]);
  }
  function polyQuad(p) {
    // p: [x0,y0, x1,y1, x2,y2, x3,y3] map coords
    var pts = [[p[0], 0.094, -p[1]], [p[2], 0.094, -p[3]], [p[4], 0.094, -p[5]], [p[6], 0.094, -p[7]]];
    g.quad(pts[0], pts[1], pts[2], pts[3], null, colW, [0, 1, 0]);
  }
  for (i = 0; i < roads.length; i++) {
    var r = roads[i];
    var pts = r.pts, n = pts.length >> 1;
    var main = (r.c === 'primary' || r.c === 'secondary' || r.c === 'tertiary' || r.c === 'primary_link' || r.c === 'secondary_link' || r.c === 'tertiary_link');
    // edge lines
    if (r.c !== 'service' && r.c !== 'track' && r.c !== 'pedestrian' && !r.b && r.w >= 5) {
      for (var side = -1; side <= 1; side += 2) {
        var runs = edgeRuns(r, side);
        for (var ri = 0; ri < runs.length; ri++) {
          var run = runs[ri];
          for (var k = 0; k + 3 < run.length; k += 4) { paintTape(run[k], run[k + 1], run[k + 2], run[k + 3], 0.16, 0.092, colD); }
        }
      }
    }
    // centre / lane lines
    if (r.w >= 5.6 && r.c !== 'pedestrian' && r.c !== 'service' && r.c !== 'track' && !r.b) {
      var lanes = Math.max(1, Math.round((r.w - (r.o ? 0.8 : 1.4)) / 3.2));
      var gaps = roadGaps(r);
      for (j = 0; j < n - 1; j++) {
        if (r.skipC && r.skipC[j]) { continue; }
        var x1 = pts[2 * j], y1 = pts[2 * j + 1], x2 = pts[2 * j + 2], y2 = pts[2 * j + 3];
        var dl = Math.hypot(x2 - x1, y2 - y1); if (dl < 0.5) { continue; }
        var tx = (x2 - x1) / dl, ty = (y2 - y1) / dl;
        (function (x1, y1, tx, ty, dl, r, lanes) {
          segVisible(gaps[j], function (ta, tb) {
            var ax = x1 + tx * dl * ta, ay = y1 + ty * dl * ta, bx = x1 + tx * dl * tb, by = y1 + ty * dl * tb;
            if (!r.o) {
              for (var sgn = -1; sgn <= 1; sgn += 2) {
                var ox = -ty * 0.13 * sgn, oy = tx * 0.13 * sgn;
                paintTape(ax + ox, ay + oy, bx + ox, by + oy, 0.12, 0.094, colY);
              }
            } else if (lanes >= 2) {
              var runLen = dl * (tb - ta);
              for (var ln = 1; ln < lanes; ln++) {
                var off = -r.w / 2 + ln * r.w / lanes;
                var ox2 = -ty * off, oy2 = tx * off;
                // 3 m dash / 5 m gap along the run
                var s = 0;
                while (s < runLen) {
                  var e = Math.min(runLen, s + 3.0);
                  paintTape(ax + (bx - ax) * (s / runLen) + ox2, ay + (by - ay) * (s / runLen) + oy2, ax + (bx - ax) * (e / runLen) + ox2, ay + (by - ay) * (e / runLen) + oy2, 0.13, 0.093, colW);
                  s += 8.0;
                }
              }
            }
          });
        })(x1, y1, tx, ty, dl, r, lanes);
      }
    }
  }
  // crosswalks + stop lines (same rule as round 6)
  for (i = 0; i < M.crossings.length; i++) {
    var cr = M.crossings[i];
    var nb = nearestSeg(cr[0], cr[1], 1);
    if (!nb || nb.d > 16) { continue; }
    var tx = nb.tx, ty = nb.ty, nx = ty, ny = -tx;
    var w = Math.min(nb.s.w, 22);
    var barLen = 4.0, barW = 0.5, pitch = 1.0;
    var nbars = Math.max(2, Math.floor((w - 0.8) / pitch));
    var startU = -(nbars * pitch - (pitch - barW)) / 2;
    var colX = nb.qx, colY = nb.qy;
    var yC = roadY(nb.s) + 0.012;
    for (j = 0; j < nbars; j++) {
      var u0 = startU + j * pitch, u1 = u0 + barW;
      var ax = colX + tx * (-barLen / 2) + nx * u0, ay = colY + ty * (-barLen / 2) + ny * u0;
      var bx = colX + tx * (-barLen / 2) + nx * u1, by = colY + ty * (-barLen / 2) + ny * u1;
      var cxx = colX + tx * (barLen / 2) + nx * u1, cyy = colY + ty * (barLen / 2) + ny * u1;
      var dxx = colX + tx * (barLen / 2) + nx * u0, dyy = colY + ty * (barLen / 2) + ny * u0;
      g.quad([ax, yC, -ay], [bx, yC, -by], [cxx, yC, -cyy], [dxx, yC, -dyy], null, colW, [0, 1, 0]);
    }
    if (cr[2]) {
      var slOff = 4.0 + 1.3;
      for (var sd = -1; sd <= 1; sd += 2) {
        polyQuad([colX + tx * slOff * sd + nx * (-w / 2), colY + ty * slOff * sd + ny * (-w / 2),
          colX + tx * (slOff - 0.45) * sd + nx * (-w / 2), colY + ty * (slOff - 0.45) * sd + ny * (-w / 2),
          colX + tx * (slOff - 0.45) * sd + nx * (w / 2), colY + ty * (slOff - 0.45) * sd + ny * (w / 2),
          colX + tx * slOff * sd + nx * (w / 2), colY + ty * slOff * sd + ny * (w / 2)]);
      }
    }
  }
  var mat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
  addToScene(g.toMesh(mat, false, true));
  W3.mats.mark = mat;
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
  var signQuads = [];            // collect [cx, cz, nx, nz, w, h, y, uvRect]
  var eaveReal = new Geo(), eaveFill = new Geo();      // house eave fascia boards
  var balcReal = new Geo(), balcFill = new Geo();      // apartment balcony slabs + rails
  var shopTrim = new Geo();                             // shop pilasters / lintel / awnings
  var signFrame = new Geo();                            // sign box sides
  W3.signGlowList = [];
  for (i = 0; i < buildings.length; i++) {
    var b = buildings[i];
    var fill = !!b.f;
    var pts = b.pts, n = pts.length >> 1;
    if (n < 3) { continue; }
    var area = flatPolyArea(pts);
    if (area < 0) { // make CCW
      var rev = [];
      for (k = n - 1; k >= 0; k--) { rev.push(pts[2 * k], pts[2 * k + 1]); }
      pts = rev;
    }
    var h = Math.max(2.4, b.h);
    var wallC = tint3Arr(C3(WALLC[b.pal] || '#d8d2c6'), 0.92 + hsh(b.x, b.y, 31) * 0.14);
    var vUp = bldVariant(b);
    var shopBand = !!b.hasShop && h > 3.6;
    // per-building texture variant + horizontal phase so the same window pattern never repeats wall after wall
    var vi = hsh(b.x, b.y, 29) < 0.5 ? 0 : 1;
    var svi = hsh(b.x, b.y, 37) < 0.5 ? 0 : 1;
    var uOff = hsh(b.x, b.y, 23) * 4;
    var gUp = getG(vUp, vi, fill);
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
    // shop sign board on the wall edge nearest a road
    if (b.hasShop && !fill) {
      var nb = nearestSeg(b.cx, b.cy, 1);
      if (nb) {
        var text = b.sign || GEN_SIGN[Math.floor(b.av * 1000) % GEN_SIGN.length];
        var at = signAtlasTile2(text, b.signCol);
        if (at) {
          // choose edge whose midpoint is closest to the road-snap point and length >= 4
          var bi = -1, bd = 1e9;
          for (k = 0; k < n; k++) {
            var k3 = (k + 1) % n;
            var mx = (pts[2 * k] + pts[2 * k3]) / 2, my = (pts[2 * k + 1] + pts[2 * k3 + 1]) / 2;
            var d = Math.hypot(mx - nb.qx, my - nb.qy);
            if (d < bd) { bd = d; bi = k; }
          }
          if (bi >= 0) {
            var k4 = (bi + 1) % n;
            var sx1 = pts[2 * bi], sy1 = pts[2 * bi + 1], sx2 = pts[2 * k4], sy2 = pts[2 * k4 + 1];
            var sl = Math.hypot(sx2 - sx1, sy2 - sy1);
            if (sl > 3) {
              var ux2 = (sx2 - sx1) / sl, uy2 = (sy2 - sy1) / sl, onx = uy2, ony = -ux2; // outward
              var swid = Math.min(sl * 0.82, 16), shh = Math.min(1.25, swid * 0.30);
              var ecx = (sx1 + sx2) / 2, ecy = (sy1 + sy2) / 2;
              var smx = ecx + onx * 0.16, smy = ecy + ony * 0.16;
              var yb = Math.min(h - 0.3, 3.45), yt = yb + shh;
              if (yt > h + 0.15) { yt = h + 0.15; yb = yt - shh; }
              if (yb < 2.2) { yb = 2.2; yt = yb + shh; }
              var a0 = [smx - ux2 * swid / 2, yb, -(smy - uy2 * swid / 2)], a1 = [smx + ux2 * swid / 2, yb, -(smy + uy2 * swid / 2)];
              var a2 = [smx + ux2 * swid / 2, yt, -(smy + uy2 * swid / 2)], a3 = [smx - ux2 * swid / 2, yt, -(smy - uy2 * swid / 2)];
              signQuads.push({ a: a0, b: a1, c: a2, d: a3, uv: [[at.u0, at.v0], [at.u1, at.v0], [at.u1, at.v1], [at.u0, at.v1]], nrm: [onx, 0, -ony] });
              // thick sign box behind the face (sides, top, bottom, back)
              var edgeA = Math.atan2(ux2, uy2);
              obbBox(signFrame, ecx + onx * 0.075, ecy + ony * 0.075, yb, edgeA, swid / 2 + 0.05, 0.075, 0, shh, C3('#292c31'));
              W3.signGlowList.push([ecx + onx * 0.5, yb + shh * 0.5, -(ecy + ony * 0.5), swid]);
              // 3D ground floor: pilasters between bays, fascia lintel, striped awning (some shops)
              var bH = Math.min(3.4, h);
              var nP = Math.max(2, Math.round(sl / 3.8) + 1);
              for (var pp2 = 0; pp2 < nP; pp2++) {
                var pt2 = (pp2 / (nP - 1) - 0.5) * sl * 0.94;
                obbBox(shopTrim, ecx + ux2 * pt2 + onx * 0.05, ecy + uy2 * pt2 + ony * 0.05, 0, edgeA, 0.15, 0.09, 0, Math.max(2.4, Math.min(bH, h - 0.15)), tint3Arr(wallC, 0.93));
              }
              obbBox(shopTrim, ecx + onx * 0.07, ecy + ony * 0.07, Math.min(bH, h - 0.32), edgeA, sl * 0.47, 0.11, 0, 0.28, tint3Arr(wallC, 0.86));
              if (hsh(b.x, b.y, 53) < 0.62 && h > 5.2) {
                var awW = Math.min(sl * 0.36, 4.4);
                var awCol = ['#a23a30', '#2e6449', '#2b5a88', '#ab812d', '#57496a'][Math.floor(hsh(b.x, b.y, 59) * 5) % 5];
                obbBox(shopTrim, ecx + onx * 0.50, ecy + ony * 0.50, 2.62, edgeA, awW, 0.52, 0, 0.07, C3(awCol), tint3Arr(C3(awCol), 1.12));
                obbBox(shopTrim, ecx + onx * 0.98, ecy + ony * 0.98, 2.62, edgeA, awW, 0.025, 0, 0.15, tint3Arr(C3(awCol), 0.80));
              }
            }
          }
        }
      }
    }
    // apartment balconies: stacked slab + glass rail strips along BOTH long facades (Korean slab apartments)
    if (vUp === 'apt' && b.floors >= 3) {
      var obA = obb2D(pts);
      if (obA && obA.L >= 7) {
        var uxA = obA.ux, uyA = obA.uy, vxA = -uyA, vyA = uxA;
        var hlB = Math.min(obA.L * 0.88, 13.5);
        var gBl = fill ? balcFill : balcReal;
        var slabC = tint3Arr(wallC, 1.10), railC = C3('#8ea2b4');
        var maxFl = Math.min(b.floors, 25);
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
      var mat = (vname === 'shop')
        ? new THREE.MeshStandardMaterial({ map: fdef.day[vi2], emissive: 0xffffff, emissiveMap: fdef.emi[vi2], emissiveIntensity: 0, vertexColors: true, side: THREE.DoubleSide, roughness: 0.36, metalness: 0.28, envMapIntensity: 0.9 })
        : new THREE.MeshLambertMaterial({ map: fdef.day[vi2], emissive: 0xffffff, emissiveMap: fdef.emi[vi2], emissiveIntensity: 0, vertexColors: true, side: THREE.DoubleSide });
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
  W3.stats.detail = { eaveVerts: eaveReal.nv + eaveFill.nv, balconyVerts: balcReal.nv + balcFill.nv, shopTrimVerts: shopTrim.nv, signFrameVerts: signFrame.nv, signGlow: W3.signGlowList.length };
  // building signs (one merged quad mesh using the shop atlas)
  if (signQuads.length) {
    var sg = new Geo();
    for (var q = 0; q < signQuads.length; q++) {
      var s = signQuads[q];
      sg.quad(s.a, s.b, s.c, s.d, s.uv, [1, 1, 1], s.nrm);
    }
    var matSign = new THREE.MeshBasicMaterial({ map: ATLAS2.tex, side: THREE.FrontSide });
    matSign.toneMapped = false;
    matSign.color = new THREE.Color(0.92, 0.92, 0.92);
    var sm = sg.toMesh(matSign, false, false);
    addToScene(sm);
    W3.mats.signShop = matSign;
  }
  // rooftop props (water tanks, penthouses, AC units) via instancing
  var tanks = [], boxes = [], acs = [];
  for (i = 0; i < buildings.length; i++) {
    var bb = buildings[i];
    if (bb.house || bb.h < 7 || bb.area < 40) { continue; }
    var seed = hsh(bb.x, bb.y, 411);
    var tall = bb.h >= 11 && bb.area >= 70;
    var tk = tall ? 0.75 : 0.40;
    var lim = Math.min(10, Math.sqrt(bb.area) * 0.30);
    if (seed < tk) {
      tanks.push([bb.cx + (hsh(bb.x, bb.y, 413) - 0.5) * lim, bb.h + 1.25, -bb.cy + (hsh(bb.x, bb.y, 415) - 0.5) * lim, 0.85 + hsh(bb.x, bb.y, 431) * 0.4]);
    }
    if (seed < (tall ? 0.45 : 0.30)) { boxes.push([bb.cx + (hsh(bb.x, bb.y, 417) - 0.5) * 4, bb.h + 0.9, -bb.cy + (hsh(bb.x, bb.y, 419) - 0.5) * 4, 1.6 + seed * 3, 1.7, 1.4 + seed * 2]); }
    // outdoor AC condenser units along the roof / parapet edge on mid and low flat roofs
    if (bb.hsh_ === undefined) { /* noop */ }
    var na = hsh(bb.x, bb.y, 421) < 0.5 ? 1 : (hsh(bb.x, bb.y, 423) < 0.35 ? 2 : 0);
    for (var ai = 0; ai < na; ai++) {
      var fx = (hsh(bb.x, bb.y, 425 + ai * 7) - 0.5) * lim * 1.5, fz = (hsh(bb.x, bb.y, 427 + ai * 7) - 0.5) * lim * 1.5;
      acs.push([bb.cx + fx, bb.h + 0.40, -bb.cy + fz, 0.9 + hsh(bb.x, bb.y, 433 + ai) * 0.4]);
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
    for (var t = 0; t < tanks.length; t++) { mm.compose(new THREE.Vector3(tanks[t][0], tanks[t][1], tanks[t][2]), new THREE.Quaternion(), new THREE.Vector3(tanks[t][3], 1, tanks[t][3])); ti.setMatrixAt(t, mm); }
    ti.castShadow = true; ti.instanceMatrix.needsUpdate = true;
    addToScene(ti, { mirror: false });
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
function buildTrees() {
  var i;
  // trunks (all trees) merged thin prisms with a slight lean
  var gt = new Geo();
  var leafCols = ['#4d6a3e', '#587947', '#44613a', '#526f42', '#63783f', '#3f5a38'];
  for (i = 0; i < trees.length; i++) {
    var t = trees[i];
    var th = t.h * (t.bare ? 0.62 : 0.52);
    var tr = Math.max(0.10, Math.min(0.24, t.r * 0.10));
    var lx = ((t.s || 0) - 0.5) * 0.3 * tr, lz = (rnd1(t.s * 91.7 + i) - 0.5) * 0.3 * tr;
    gt.tri([t.x - tr, 0, -t.y + tr], [t.x - tr, 0, -t.y - tr], [t.x + lx + tr * 0.7, th, -t.y + lz], null, C3('#5c4939'));
    gt.tri([t.x - tr, 0, -t.y - tr], [t.x + tr, 0, -t.y - tr], [t.x + lx + tr * 0.7, th, -t.y + lz], null, C3('#4d3c2e'));
    gt.tri([t.x + tr, 0, -t.y - tr], [t.x + tr, 0, -t.y + tr], [t.x + lx + tr * 0.7, th, -t.y + lz], null, C3('#5c4939'));
    gt.tri([t.x + tr, 0, -t.y + tr], [t.x - tr, 0, -t.y + tr], [t.x + lx + tr * 0.7, th, -t.y + lz], null, C3('#514030'));
  }
  addToScene(gt.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, false));

  // canopies: rounded, jittered blobs (6x4 sphere = 36 tris each) with smooth normals and top-lit vertex colours;
  // 3 blobs per leafy tree (+ a small crown blob on the larger ones). Per-tree colour, size and rotation vary.
  var gc = new Geo();
  var blobGeo = new THREE.SphereGeometry(1, 6, 4);
  var bp = blobGeo.attributes.position.array;
  var bi = blobGeo.index ? blobGeo.index.array : null;
  function blob(cx, cy, cz, rx, ry, rz, col, seed, rot) {
    var base = gc.nv, n = bp.length / 3;
    var cs = Math.cos(rot), sn = Math.sin(rot);
    for (var v = 0; v < n; v++) {
      var ux = bp[v * 3], uy = bp[v * 3 + 1], uz = bp[v * 3 + 2];
      // jitter keyed on the unit direction so seam and pole duplicates stay welded
      var key = Math.round(ux * 1000) * 0.0137 + Math.round(uy * 1000) * 0.0171 + Math.round(uz * 1000) * 0.0193;
      var jit = 0.84 + 0.30 * rnd1(seed * 13.7 + key * 7.3 + 1.3);
      var lxp = (ux * cs + uz * sn) * rx * jit, lzp = (-ux * sn + uz * cs) * rz * jit, lyp = uy * ry * jit;
      gc.pos.push(cx + lxp, cy + lyp, cz + lzp);
      var nx = ux / rx, ny = uy / ry, nz = uz / rz, nl = Math.hypot(nx, ny, nz) || 1;
      gc.nrm.push(nx / nl, ny / nl, nz / nl);
      var sh = 0.62 + 0.56 * (uy * 0.5 + 0.5);
      sh *= 0.90 + 0.20 * rnd1(seed * 7.1 + key * 3.3);
      gc.col.push(col[0] * sh, col[1] * sh, col[2] * sh);
      gc.uv.push(0, 0);
    }
    if (bi) { for (var q = 0; q < bi.length; q++) { gc.idx.push(base + bi[q]); } }
    else { for (var q2 = 0; q2 < n; q2++) { gc.idx.push(base + q2); } }
    gc.nv += n;
  }
  var gb = new Geo(); // bare branches
  // round street trees, tall oval trees, stacked-disc pines; cherry blossoms near the station forecourt, 온양온천장 and 어의정
  var pinkCols = ['#efc3d2', '#f5d8e2', '#f9e6eb', '#ecc0d0', '#f1cfda', '#e8b3c5'];
  var pineCols = ['#33503a', '#3c5a40', '#2e4936', '#415f46'];
  var tallCols = ['#476540', '#527347', '#3d5a3e', '#597a49'];
  var cherryZones = [];
  function addZone(key, r) { var L = M.landmarks[key]; if (L) { cherryZones.push([L[0], L[1], r]); if (L[3] !== undefined) { cherryZones.push([L[3], L[4], r]); } } }
  addZone('station', 98); addZone('plaza', 86); addZone('oncheonjang', 72); addZone('eouijeong', 68);
  W3.stats.cherryZones = cherryZones.length;
  var nCherry = 0, nPine = 0, nTall = 0;
  for (i = 0; i < trees.length; i++) {
    var t2 = trees[i];
    var col = C3(leafCols[t2.leaf % leafCols.length]);
    var br = 0.84 + (t2.s || 0) * 0.32;
    col = [col[0] * br, col[1] * br, col[2] * br];
    if (t2.bare) {
      for (var b = 0; b < 4; b++) {
        var an = b * 1.571 + t2.s * 6.0;
        var bx = t2.x + Math.cos(an) * t2.r * 0.52, by = t2.y + Math.sin(an) * t2.r * 0.52, bh = t2.h * (0.72 + 0.08 * b + 0.10 * rnd1(t2.s * 17 + b));
        gb.tri([t2.x - 0.07, t2.h * 0.45, -t2.y], [t2.x + 0.07, t2.h * 0.45, -t2.y], [bx, bh, -by], null, C3('#4e3d2f'));
        gb.tri([t2.x, t2.h * 0.45, -t2.y + 0.07], [t2.x, t2.h * 0.45, -t2.y - 0.07], [bx, bh, -by], null, C3('#44362b'));
      }
      continue;
    }
    var r = t2.r, sd = (t2.s || 0) * 37.3 + i * 0.7;
    var hx = rnd1(t2.s * 53.1 + i * 0.37);
    var cherry = false;
    for (var cz = 0; cz < cherryZones.length; cz++) {
      var zc = cherryZones[cz];
      if (Math.hypot(t2.x - zc[0], t2.y - zc[1]) < zc[2]) { cherry = true; break; }
    }
    if (cherry) {
      nCherry++;
      var pc = C3(pinkCols[Math.floor(hx * pinkCols.length) % pinkCols.length]);
      var pb = 0.94 + (t2.s || 0) * 0.14;
      pc = [pc[0] * pb, pc[1] * pb, pc[2] * pb];
      // wide umbrella canopy of pale pink blossom
      blob(t2.x, t2.h * 0.60, -t2.y + 0.08, r * 1.06, r * 0.68, r * 1.06, pc, sd, t2.s * 6.0);
      blob(t2.x + r * 0.38 * Math.cos(sd), t2.h * 0.76, -t2.y - r * 0.24, r * 0.70, r * 0.50, r * 0.70, tint3Arr(pc, 1.10), sd + 3.1, t2.s * 4.0 + 1.0);
      blob(t2.x - r * 0.36 * Math.cos(sd * 0.7), t2.h * 0.54, -t2.y + r * 0.30, r * 0.64, r * 0.46, r * 0.64, tint3Arr(pc, 0.90), sd + 7.7, t2.s * 5.0 + 2.0);
      if (r > 2.0) {
        blob(t2.x + r * 0.10 * Math.sin(sd), t2.h * 0.88, -t2.y + r * 0.05, r * 0.44, r * 0.34, r * 0.44, tint3Arr(pc, 1.18), sd + 11.3, t2.s * 3.0 + 0.5);
      }
    } else if (hx < 0.20) {
      // pine: stacked flattened dark-green tiers
      nPine++;
      var pgc = C3(pineCols[Math.floor(rnd1(t2.s * 71.3 + i * 0.91) * pineCols.length) % pineCols.length]);
      var pbr = 0.82 + (t2.s || 0) * 0.30;
      pgc = [pgc[0] * pbr, pgc[1] * pbr, pgc[2] * pbr];
      blob(t2.x, t2.h * 0.50, -t2.y, r * 1.10, r * 0.46, r * 1.10, pgc, sd, t2.s * 6.0);
      blob(t2.x, t2.h * 0.68, -t2.y, r * 0.84, r * 0.42, r * 0.84, tint3Arr(pgc, 1.12), sd + 3.3, t2.s * 4.4 + 1.0);
      blob(t2.x, t2.h * 0.86, -t2.y, r * 0.54, r * 0.38, r * 0.54, tint3Arr(pgc, 1.24), sd + 6.6, t2.s * 5.1 + 2.0);
    } else if (hx < 0.46) {
      // tall oval street tree (poplar / ginkgo-like)
      nTall++;
      var tc = C3(tallCols[Math.floor(rnd1(t2.s * 61.7 + i * 1.31) * tallCols.length) % tallCols.length]);
      var tbr = 0.84 + (t2.s || 0) * 0.28;
      tc = [tc[0] * tbr, tc[1] * tbr, tc[2] * tbr];
      blob(t2.x, t2.h * 0.62, -t2.y + 0.06, r * 0.80, r * 1.05, r * 0.80, tc, sd, t2.s * 6.0);
      blob(t2.x + r * 0.22 * Math.cos(sd), t2.h * 0.86, -t2.y - r * 0.16, r * 0.58, r * 0.80, r * 0.58, tint3Arr(tc, 1.12), sd + 3.1, t2.s * 4.0 + 1.0);
      blob(t2.x - r * 0.26 * Math.cos(sd * 0.7), t2.h * 0.44, -t2.y + r * 0.22, r * 0.56, r * 0.62, r * 0.56, tint3Arr(tc, 0.86), sd + 7.7, t2.s * 5.0 + 2.0);
    } else {
      blob(t2.x, t2.h * 0.64, -t2.y + 0.08, r * 1.02, r * 0.80, r * 1.02, col, sd, t2.s * 6.0);
      blob(t2.x + r * 0.32 * Math.cos(sd), t2.h * 0.83, -t2.y - r * 0.22, r * 0.66, r * 0.56, r * 0.66, tint3Arr(col, 1.12), sd + 3.1, t2.s * 4.0 + 1.0);
      blob(t2.x - r * 0.30 * Math.cos(sd * 0.7), t2.h * 0.54, -t2.y + r * 0.30, r * 0.60, r * 0.50, r * 0.60, tint3Arr(col, 0.86), sd + 7.7, t2.s * 5.0 + 2.0);
      if (r > 2.3) {
        blob(t2.x + r * 0.10 * Math.sin(sd), t2.h * 0.97, -t2.y + r * 0.05, r * 0.44, r * 0.40, r * 0.44, tint3Arr(col, 1.18), sd + 11.3, t2.s * 3.0 + 0.5);
      }
    }
  }
  addToScene(gc.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true }), true, false));
  addToScene(gb.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, false));
  W3.stats.treeSmooth = true;
  W3.stats.trees = { cherry: nCherry, pine: nPine, tall: nTall, round: trees.length - nCherry - nPine - nTall };
}

function buildPolesWires() {
  var i;
  var gp = new Geo(), gl = new Geo(), gw = new Geo();
  // utility poles
  for (i = 0; i < poles.length; i++) {
    var p = poles[i];
    var r = 0.14, h = p.h;
    var col = C3('#6e6559');
    gp.tri([p.x - r, 0, -p.y + r], [p.x - r, 0, -p.y - r], [p.x - r * 0.7, h, -p.y], null, col);
    gp.tri([p.x - r, 0, -p.y - r], [p.x + r, 0, -p.y - r], [p.x - r * 0.7, h, -p.y], null, tint3Arr(col, 0.85));
    gp.tri([p.x + r, 0, -p.y - r], [p.x + r, 0, -p.y + r], [p.x - r * 0.7, h, -p.y], null, col);
    gp.tri([p.x + r, 0, -p.y + r], [p.x - r, 0, -p.y + r], [p.x - r * 0.7, h, -p.y], null, tint3Arr(col, 0.8));
    // cross arm (perpendicular to line direction)
    var ax = -p.ty, ay = p.tx;
    var hx = p.x, hy = -p.y;
    gp.tri([hx - ax * 0.8, h - 0.5, hy - ay * 0.8], [hx + ax * 0.8, h - 0.5, hy + ay * 0.8], [hx + ax * 0.8, h - 0.38, hy + ay * 0.8], null, C3('#4e463d'));
    gp.tri([hx - ax * 0.8, h - 0.5, hy - ay * 0.8], [hx + ax * 0.8, h - 0.38, hy + ay * 0.8], [hx - ax * 0.8, h - 0.38, hy - ay * 0.8], null, C3('#4e463d'));
  }
  addToScene(gp.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, false));
  // wires as line segments (catenary with 4 sub-segments)
  var wpos = [];
  for (i = 0; i < wires.length; i++) {
    var w = wires[i];
    var segs = 4, prev = null;
    for (var s = 0; s <= segs; s++) {
      var t = s / segs;
      var x = w.a.x + (w.b.x - w.a.x) * t, y = w.a.y + (w.b.y - w.a.y) * t;
      var z = w.z * (1 - t) + (w.b.h - 0.65) * t - w.sag * 4 * t * (1 - t) * 0.6;
      var pt = [x, z, -y];
      if (prev) { wpos.push(prev[0], prev[1], prev[2], pt[0], pt[1], pt[2]); }
      prev = pt;
    }
  }
  var wgeo = new THREE.BufferGeometry();
  wgeo.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
  var wlines = new THREE.LineSegments(wgeo, new THREE.LineBasicMaterial({ color: 0x24262a, transparent: true, opacity: 0.75 }));
  wlines.layers.enable(2);
  W3.scene.add(wlines); W3.meshes.wires = wlines;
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
  var gs = new Geo(), gsh = new Geo();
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
    // three lamps on the face toward the road (-sdx,-sdy side of head): red / amber / green (phase per pole)
    var phase = Math.floor(S0.ph) % 3;
    var lamCols = phase === 0 ? ['#3a1512', '#3a3210', '#35d06a'] : (phase === 1 ? ['#3a1512', '#e8c33a', '#143a22'] : ['#ff4636', '#3a3210', '#143a22']);
    var fillCols = phase === 0 ? ['#7a4a44', '#6a6240', '#9affd0'] : (phase === 1 ? ['#7a4a44', '#ffe27a', '#3a7a5a'] : ['#ff9a8a', '#6a6240', '#3a7a5a']);
    for (var li = 0; li < 3; li++) {
      var lx3 = hxm + sdx * (0.34 - li * 0.34), ly3 = hym + sdy * (0.34 - li * 0.34);
      obbBox(gsh, lx3, ly3, az - 0.42, armAng, 0.105, 0.19, 0, 0.24, C3(lamCols[li]));
    }
  }
  addToScene(gs.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true, false));
  var sigMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  var gshMesh = gsh.toMesh(sigMat, false, false);
  addToScene(gshMesh, false, false);
  W3.mats.signal = sigMat;
  // round-3 guard: signal heads/lamps must hang at arm height (~5.2..5.7 m), never on the ground
  var bbSH = new THREE.Box3().setFromBufferAttribute(gshMesh.geometry.attributes.position);
  W3.stats.signalHeadY = [Math.round(bbSH.min.y * 100) / 100, Math.round(bbSH.max.y * 100) / 100];
}

/* =========================================================================================
   SIGNS, BUS STOPS, ARCHES, WALLS, FENCES, BOLLARDS, PLAZA PROPS, RAIL, PLATFORMS
   ========================================================================================= */
function signAtlasTile(key) { return ATLAS.items[key] || null; }
function signAtlasTile2(text, col) { return ATLAS2.items['shop:' + text + '|' + col] || null; }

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
  if (stationB && stationB.pts && stationB.pts.length >= 6) {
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
  var gs = new Geo(), gp = new Geo();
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
      gs.quad(a, b, c, d, null, col, [-nx, 0, ny]);
      gs.quad(f, e, h, g, null, tint3Arr(col, 0.88), [nx, 0, -ny]);
      gs.quad(h, g, c, d, null, tint3Arr(col, 1.08), [0, 1, 0]);
      // cap line
      gp.quad([w.x1 - nx * (th + 0.04), yt, -(w.y1 - ny * (th + 0.04))], [w.x2 - nx * (th + 0.04), yt, -(w.y2 - ny * (th + 0.04))], [w.x2 + nx * (th + 0.04), yt, -(w.y2 + ny * (th + 0.04))], [w.x1 + nx * (th + 0.04), yt, -(w.y1 + ny * (th + 0.04))], null, tint3Arr(col, 0.72), [0, 1, 0]);
      gp.quad([w.x1 - nx * (th + 0.05), yt - 1, -(w.y1 - ny * (th + 0.05))], [w.x2 - nx * (th + 0.05), yt - 1, -(w.y2 - ny * (th + 0.05))], [w.x2 - nx * (th + 0.05), yt, -(w.y2 - ny * (th + 0.05))], [w.x1 - nx * (th + 0.05), yt, -(w.y1 - ny * (th + 0.05))], null, tint3Arr(col, 0.78));
    }
  }
  var stoneMat = new THREE.MeshLambertMaterial({ map: texStone(), vertexColors: true, side: THREE.DoubleSide });
  addToScene(gs.toMesh(stoneMat, true, true));
  var plainMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  addToScene(gp.toMesh(plainMat, true, true));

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
  addToScene(gf.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true }), true, false));
  // bollards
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
}

function buildRail() {
  var i, j;
  var gbal = new Geo(), gsl = new Geo(), grail = new Geo(), gplat = new Geo();
  for (i = 0; i < railRuns.length; i++) {
    var rr = railRuns[i];
    ribbon(gbal, rr.p, 1.9, -1.9, 0.04, 1, 1, C3('#6e675e'));
    var slp = rr.sleepers || [];
    for (j = 0; j < slp.length; j++) {
      var s = slp[j];
      var a = [s[0], 0.07, -s[1]], b = [s[2], 0.07, -s[3]], c = [s[4], 0.07, -s[5]], d = [s[6], 0.07, -s[7]];
      gsl.quad(a, b, c, d, null, C3('#4c4136'), [0, 1, 0]);
    }
    ribbon(grail, rr.railL || offsetLine(rr.p, 0.72), 0.06, -0.06, 0.16, 1, 1, C3('#9aa0a8'));
    ribbon(grail, rr.railR || offsetLine(rr.p, -0.72), 0.06, -0.06, 0.16, 1, 1, C3('#9aa0a8'));
  }
  addToScene(gbal.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), false, true));
  addToScene(gsl.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), false, true));
  addToScene(grail.toMesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.8, side: THREE.DoubleSide }), false, true));
  for (i = 0; i < platfs.length; i++) {
    var pp = platfs[i], pn = pp.length >> 1;
    if (pn < 3) { continue; }
    var pcx = 0, pcy = 0; for (j = 0; j < pn; j++) { pcx += pp[2 * j]; pcy += pp[2 * j + 1]; } pcx /= pn; pcy /= pn;
    polyFan(gplat, pp, 0.92, C3('#c3bfb6'));
    // sides
    for (j = 0; j < pn; j++) {
      var k = (j + 1) % pn;
      var ax = pp[2 * j], ay = pp[2 * j + 1], bx = pp[2 * k], by = pp[2 * k + 1];
      gplat.quad([ax, 0.05, -ay], [bx, 0.05, -by], [bx, 0.92, -by], [ax, 0.92, -ay], null, C3('#a5a198'));
    }
  }
  addToScene(gplat.toMesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), false, true));
}

function buildDistantHills() {
  // three ridge layers at different radii/heights: low hazy mountain silhouettes that sink into the horizon haze
  // (replace the single bright dome ring; colours are (re)set per time phase in recolorHills / applySky)
  var layers = [
    { R: 820,  base: 8,  amp: 21, col: '#2b3c37', haze: 0.10, seed: 1.3 },
    { R: 1120, base: 10, amp: 29, col: '#33484a', haze: 0.30, seed: 2.7 },
    { R: 1480, base: 12, amp: 37, col: '#3d5357', haze: 0.55, seed: 4.1 }
  ];
  W3.hillLayers = [];
  var N = 160;
  for (var L = 0; L < layers.length; L++) {
    var ly = layers[L], pos = [], idx = [], col = [];
    for (var i = 0; i <= N; i++) {
      var a = i / N * Math.PI * 2;
      // jagged ridged profile: abs() harmonics give sharp crest lines and valleys like a distant mountain range
      var h = ly.base
        + ly.amp * 0.34 * Math.sin(a * 2 + ly.seed)
        + ly.amp * 0.30 * Math.abs(Math.sin(a * 5 + ly.seed * 2.3))
        + ly.amp * 0.26 * Math.abs(Math.sin(a * 11 + ly.seed * 0.7))
        + ly.amp * 0.18 * Math.abs(Math.sin(a * 23 + ly.seed * 1.9))
        + ly.amp * 0.10 * Math.abs(Math.sin(a * 37 + ly.seed * 3.1));
      h *= 0.80 + 0.40 * rnd1(L * 17.7 + i * 3.13);
      if (h < 4) { h = 4; }
      pos.push(Math.cos(a) * ly.R, -5, Math.sin(a) * ly.R, Math.cos(a) * ly.R, h, Math.sin(a) * ly.R);
      col.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5);
      if (i < N) { var b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    var mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
    var m = new THREE.Mesh(g, mat);
    m.renderOrder = -2 + L;
    W3.scene.add(m);
    W3.hillLayers.push({ mesh: m, col: ly.col, haze: ly.haze });
  }
  W3.meshes.hills = W3.hillLayers[0].mesh;
}
/* colour the hill layers for one time phase: blend each layer's base colour toward that phase's horizon haze */
function recolorHills(fogHex) {
  if (!W3.hillLayers) { return; }
  var fog = C3(fogHex);
  for (var L = 0; L < W3.hillLayers.length; L++) {
    var hl = W3.hillLayers[L];
    var base = C3(hl.col), hz = hl.haze;
    var tr = lerp(base[0], fog[0], hz), tg = lerp(base[1], fog[1], hz), tb = lerp(base[2], fog[2], hz);
    var br = lerp(tr, fog[0], 0.42), bg = lerp(tg, fog[1], 0.42), bb = lerp(tb, fog[2], 0.42);
    var c3 = hl.mesh.geometry.attributes.color;
    for (var k = 0; k < c3.count; k++) {
      if (k % 2 === 1) { c3.setXYZ(k, tr, tg, tb); }
      else { c3.setXYZ(k, br, bg, bb); }
    }
    c3.needsUpdate = true;
  }
}
