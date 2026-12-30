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
