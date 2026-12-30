/* [04_actors] sky + environment + lights, the player's white SUV, traffic, parked cars, pedestrians, train, volumetric light (sun shafts, headlight cones, lamp glow) */

var R3 = {};       // three.js runtime objects
var A3 = {};

function sunDir3() { return new THREE.Vector3(SUNX, SUNZ, -SUNY).normalize(); }
function moonDir3() {
  var az = 300 * DEG, el = 38 * DEG;
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
}

/* ---------- lights, sky, shadows, fog ---------- */
function buildSkyAndLights(renderer, scene) {
  R3.pmrem = new THREE.PMREMGenerator(renderer);
  // only the day sky is generated at startup; dusk/night equirect skies + environment maps are built lazily on first use
  var day = getSkyTexture(0, renderer, R3.pmrem);
  R3.skyDay = day; R3.skyDusk = null; R3.skyNight = null;
  scene.background = day.bg;
  scene.environment = day.env || null;
  scene.backgroundIntensity = 1.0;

  var sun = new THREE.DirectionalLight(0xfff0d8, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -165; sun.shadow.camera.right = 165;
  sun.shadow.camera.top = 165; sun.shadow.camera.bottom = -165;
  sun.shadow.camera.near = 20; sun.shadow.camera.far = 640;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.55;
  scene.add(sun); scene.add(sun.target);
  A3.sun = sun;

  var hemi = new THREE.HemisphereLight(0xbdd6ff, 0x8a8474, 1.55);
  scene.add(hemi); A3.hemi = hemi;
  var amb = new THREE.AmbientLight(0xffffff, 0.12);
  scene.add(amb); A3.amb = amb;

  scene.fog = new THREE.Fog(0xc9d6de, 170, 620);

  // sun glare sprite + short sun-burst rays billboard (no sky-crossing beam planes: they read as overcast bands)
  var glow = texGlow();
  var smat = new THREE.SpriteMaterial({ map: glow, color: 0xfff3d8, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.60, fog: false });
  smat.toneMapped = false;
  var sprite = new THREE.Sprite(smat);
  sprite.scale.set(220, 220, 1);
  scene.add(sprite); A3.sunSprite = sprite;

  var raysMat = new THREE.SpriteMaterial({ map: texSunRays(), color: 0xfff7e6, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.0, fog: false });
  raysMat.toneMapped = false;
  var rays = new THREE.Sprite(raysMat);
  rays.scale.set(540, 540, 1);
  rays.visible = false;
  scene.add(rays);
  A3.raysMat = raysMat; A3.sunRays = rays;

  // wide soft atmospheric halo around the sun (bloom-like glow blurred by the post pass)
  var haloMat = new THREE.SpriteMaterial({ map: glow, color: 0xfff0d4, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.16, fog: false });
  haloMat.toneMapped = false;
  var halo = new THREE.Sprite(haloMat);
  halo.scale.set(620, 620, 1);
  scene.add(halo);
  A3.sunHalo = halo; A3.haloMat = haloMat;

  // distant hills tint (day/night colour swap in applySky)
  // round 15: GLSL FBM cloud sky dome (procedural layered clouds, slow realtime drift, sun-side golden scatter, stars)
  buildSkyDome(scene);
}

/* ---------- round 15: procedural FBM cloud sky dome ---------- */
function buildSkyDome(scene) {
  var geo = new THREE.SphereGeometry(1500, 48, 24);
  var mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uPhase: { value: 0 }, uRain: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.3, 0.3, 0.9).normalize() }, uMoonDir: { value: new THREE.Vector3(-0.5, 0.6, -0.3).normalize() },
      uZenith: { value: new THREE.Color(0x17509e) }, uHorizon: { value: new THREE.Color(0xc9d8e2) },
      uHaze: { value: new THREE.Color(0xeef4f7) }, uGround: { value: new THREE.Color(0x7b7d6e) },
      uSunCol: { value: new THREE.Color(0xfff0d0) }, uCloudLit: { value: new THREE.Color(0xffffff) },
      uCloudShade: { value: new THREE.Color(0x8fa3bc) }, uCloudRim: { value: new THREE.Color(0xfff2d8) },
      uCoverage: { value: 0.52 }, uSunDisc: { value: 1.0 }, uMoonAmt: { value: 0.0 }
    },
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: [
      'varying vec3 vDir;',
      'void main() {',
      '  vDir = position;',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '}'
    ].join('\n'),
    fragmentShader: [
      'uniform float uTime; uniform float uPhase; uniform float uRain;',
      'uniform vec3 uSunDir; uniform vec3 uMoonDir;',
      'uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uHaze; uniform vec3 uGround;',
      'uniform vec3 uSunCol; uniform vec3 uCloudLit; uniform vec3 uCloudShade; uniform vec3 uCloudRim;',
      'uniform float uCoverage; uniform float uSunDisc; uniform float uMoonAmt;',
      'varying vec3 vDir;',
      'float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
      'float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
      '  float a = h21(i), b = h21(i + vec2(1.0, 0.0)), c = h21(i + vec2(0.0, 1.0)), d = h21(i + vec2(1.0, 1.0));',
      '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }',
      'float fbm3(vec2 p){ float s = 0.0, a = 0.5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6);',
      '  for (int i = 0; i < 4; i++) { s += a * vn(p); p = m * p + vec2(3.1, 1.7); a *= 0.52; } return s * 1.04; }',
      'void main() {',
      '  vec3 d = normalize(vDir);',
      '  float h = d.y;',
      '  vec3 col = uGround;',
      '  if (h > -0.02) {',
      '    float skyT = pow(clamp(h, 0.0, 1.0), 0.50);',
      '    vec3 sky = mix(uHorizon, uZenith, skyT);',
      '    sky = mix(uHaze, sky, smoothstep(0.0, 0.07, h));',
      '    float sd = max(dot(d, uSunDir), 0.0);',
      '    float disc = pow(sd, 1400.0) * 3.0 + pow(sd, 80.0) * 0.42 + pow(sd, 5.0) * 0.20;',
      '    sky += uSunCol * disc * uSunDisc;',
      '    float md = max(dot(d, uMoonDir), 0.0);',
      '    sky += vec3(0.80, 0.86, 1.0) * (smoothstep(0.9993, 0.99965, md) * 1.3 + pow(md, 220.0) * 0.30 + pow(md, 14.0) * 0.07) * uMoonAmt;',
      '    // cloud layer: perspective projection onto a curved ceiling, two drifting fbm layers',
      '    float ch = max(h, 0.0) * 0.85 + 0.55;',
      '    vec2 cuv = d.xz / ch * 4.2;',
      '    vec2 wind = vec2(uTime * 0.018, uTime * 0.0075) * (1.0 + uRain * 1.7);',
      '    vec2 bp = cuv + wind;',
      '    float base = fbm3(bp) + 0.22 * (vn(bp * 3.1 - wind * 2.0 + 7.3) - 0.5);',
      '    float dens = smoothstep(1.0 - uCoverage - 0.03, 1.0 - uCoverage + 0.11, base);',
      '    dens *= smoothstep(0.0, 0.055, h);',
      '    // lighting: noise slope toward the sun gives lit cloud edges / shaded bodies',
      '    float toward = vn(bp + uSunDir.xz * 0.30) + 0.22 * vn(bp * 3.1 + 1.3);',
      '    float lit = clamp((toward - base) * 2.6 + 0.52, 0.0, 1.0);',
      '    vec3 ccol = mix(uCloudShade, uCloudLit, lit);',
      '    ccol = mix(ccol, uCloudShade * 0.80, smoothstep(0.30, 0.75, base) * (1.0 - lit) * 0.60);',
      '    ccol = mix(ccol, uCloudRim, pow(sd, 3.5) * 0.62 * uSunDisc * (0.35 + 0.65 * dens));',
      '    // stars (night only, clear gaps in the cloud deck)',
      '    if (uMoonAmt > 0.5) {',
      '      vec2 sp = vec2(atan(d.z, d.x), asin(clamp(h, -1.0, 1.0))) * 95.0;',
      '      vec2 ci = floor(sp); vec2 cf = fract(sp) - 0.5;',
      '      float rnd = h21(ci);',
      '      float star = smoothstep(0.42, 0.0, length(cf + (vec2(h21(ci + 1.3), h21(ci + 2.7)) - 0.5) * 0.7));',
      '      star *= step(0.992, rnd) * (0.55 + 0.45 * sin(uTime * 1.3 + rnd * 210.0));',
      '      sky += vec3(0.85, 0.90, 1.0) * star * (1.0 - dens) * smoothstep(0.03, 0.30, h) * uMoonAmt;',
      '    }',
      '    col = mix(sky, ccol, dens * 0.93);',
      '  }',
      '  gl_FragColor = vec4(col, 1.0);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}'
    ].join('\n')
  });
  var mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.name = 'skyDome';
  scene.add(mesh);
  A3.skyDome = mesh;
}
function updateSkyDomeUniforms(phase, rain) {
  if (!A3.skyDome) { return; }
  var u = A3.skyDome.material.uniforms;
  u.uPhase.value = phase; u.uRain.value = rain ? 1 : 0;
  u.uMoonDir.value.copy(moonDir3());
  var sdir = phase === 2 ? moonDir3() : (phase === 1 ? duskDir3() : sunDir3());
  u.uSunDir.value.copy(sdir);
  function setC(name, hex) { u[name].value.setHex(hex); }
  if (phase === 2) {
    setC('uZenith', 0x03060f); setC('uHorizon', 0x1d2b45); setC('uHaze', 0x2a3856); setC('uGround', 0x0b0d12);
    setC('uSunCol', 0xcdd8f0); setC('uCloudLit', 0x33425f); setC('uCloudShade', 0x0a111e); setC('uCloudRim', 0x5d7099);
    u.uCoverage.value = 0.46; u.uSunDisc.value = 0.0; u.uMoonAmt.value = 1.0;
  } else if (phase === 1) {
    setC('uZenith', 0x1b2c54); setC('uHorizon', 0xeba068); setC('uHaze', 0xffb071); setC('uGround', 0x4a3c36);
    setC('uSunCol', 0xffd9a0); setC('uCloudLit', 0xffb878); setC('uCloudShade', 0x6a4a6a); setC('uCloudRim', 0xff8a4e);
    u.uCoverage.value = 0.55; u.uSunDisc.value = 1.0; u.uMoonAmt.value = 0.0;
  } else {
    setC('uZenith', 0x062b70); setC('uHorizon', 0x9fc0dc); setC('uHaze', 0xcfe0ec); setC('uGround', 0x7b7d6e);
    setC('uSunCol', 0xfff0d0); setC('uCloudLit', 0xffffff); setC('uCloudShade', 0x7f95b2); setC('uCloudRim', 0xfff0cc);
    u.uCoverage.value = 0.52; u.uSunDisc.value = 1.0; u.uMoonAmt.value = 0.0;
  }
  if (rain) {
    var dark = phase === 2 ? 0.42 : (phase === 1 ? 0.75 : 1.0);
    function mixC(name, hex) { var c = new THREE.Color(hex).multiplyScalar(dark); u[name].value.lerp(c, 0.78); }
    mixC('uZenith', 0x5f6c79); mixC('uHorizon', 0x8f9aa4); mixC('uHaze', 0xa7b0b8); mixC('uGround', 0x4e555a);
    mixC('uSunCol', 0xb8c2cc); mixC('uCloudLit', 0x7d858d); mixC('uCloudShade', 0x3d444c); mixC('uCloudRim', 0x9aa2a9);
    u.uCoverage.value = 0.86; u.uSunDisc.value = 0.10; u.uMoonAmt.value = phase === 2 ? 0.35 : 0.0;
  }
}

/* round 15: soft volumetric headlight beam cone — additive shader that fades with view angle, length and a smooth
   radial falloff (no hard triangle cut-off like the old cone uv texture) */
function makeHeadConeMaterial() {
  var m = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0xfff0d0) }, uOpacity: { value: 0.26 }, uLen: { value: 14.0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    vertexShader: [
      'varying vec3 vLocal; varying vec3 vNrm; varying vec3 vViewDir;',
      'void main() {',
      '  vLocal = position;',
      '  vNrm = normalize(normalMatrix * normal);',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  vViewDir = normalize(-mv.xyz);',
      '  gl_Position = projectionMatrix * mv;',
      '}'
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uColor; uniform float uOpacity; uniform float uLen;',
      'varying vec3 vLocal; varying vec3 vNrm; varying vec3 vViewDir;',
      'void main() {',
      '  float t = clamp(-vLocal.z / uLen, 0.0, 1.0);',
      '  float face = abs(dot(normalize(vNrm), normalize(vViewDir)));',
      '  float soft = pow(face, 1.7);',
      '  float lengthFade = smoothstep(0.0, 0.10, t) * pow(1.0 - t, 1.35);',
      '  float hotCore = smoothstep(0.65, 1.0, face) * (1.0 - smoothstep(0.0, 0.42, t)) * 0.45;',
      '  float a = (soft * 0.80 + hotCore) * lengthFade * uOpacity;',
      '  gl_FragColor = vec4(uColor, clamp(a, 0.0, 0.85));',
      '}'
    ].join('\n')
  });
  m.toneMapped = false;
  return m;
}

/* ---------- the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ---------- */
function extrudeProfile(pts, width, bevel) {
  var sh = new THREE.Shape();
  sh.moveTo(pts[0][0], pts[0][1]);
  for (var i = 1; i < pts.length; i++) { sh.lineTo(pts[i][0], pts[i][1]); }
  sh.closePath();
  var depth = width - bevel * 2;
  var g = new THREE.ExtrudeGeometry(sh, { depth: depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, steps: 1, curveSegments: 6 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2);    // shape +x (s: negative = front) -> +Z, so s maps directly to z (front = -Z)
  g.computeVertexNormals();
  return g;
}
function taperX(g, y0, y1, k) {
  // lean the upper part of a body section inward (tumblehome): x *= 1 - k * t
  var p = g.attributes.position;
  for (var i = 0; i < p.count; i++) {
    var y = p.getY(i), t = clamp((y - y0) / (y1 - y0), 0, 1);
    p.setX(i, p.getX(i) * (1 - k * t));
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
}
/* merge several basic geometries (each with its own transform) into one non-indexed BufferGeometry: keeps the
   player car's detail parts in a handful of draw calls instead of dozens of separate meshes */
function mergeParts(parts) {
  var pos = [], nrm = [];
  var m3 = new THREE.Matrix3(), v = new THREE.Vector3(), nm = new THREE.Matrix4();
  for (var i = 0; i < parts.length; i++) {
    var pt = parts[i], g = pt.geo.index ? pt.geo.toNonIndexed() : pt.geo.clone();
    if (pt.m) { g.applyMatrix4(pt.m); }
    var pa = g.attributes.position.array, na = g.attributes.normal.array;
    for (var k = 0; k < pa.length; k++) { pos.push(pa[k]); nrm.push(na[k]); }
    g.dispose();
  }
  var out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.computeBoundingSphere();
  return out;
}
function partMatrix(x, y, z, rx, ry, rz, sx, sy, sz) {
  var m = new THREE.Matrix4();
  var q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0));
  m.compose(new THREE.Vector3(x || 0, y || 0, z || 0), q, new THREE.Vector3(sx === undefined ? 1 : sx, sy === undefined ? 1 : sy, sz === undefined ? 1 : sz));
  return m;
}
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
/* ---------- ROUND 8: the player's white SUV (4.63 x 1.87 x 1.66 m, no logos) ----------
   Sculpted lofted body shell (smooth normals; hard crease only on the shoulder line), PBR paint / clearcoat glass,
   detailed front & rear fascias, two-tone 5-spoke alloys with brake rotors, soft contact-shadow decal. */
function keyAt(v, keys) {
  // piecewise-linear lookup over [[v, val], ...] sorted ascending by v
  var n = keys.length;
  if (v <= keys[0][0]) { return keys[0][1]; }
  if (v >= keys[n - 1][0]) { return keys[n - 1][1]; }
  for (var i = 1; i < n; i++) {
    if (v <= keys[i][0]) {
      var a = keys[i - 1], b = keys[i];
      var t = (v - a[0]) / ((b[0] - a[0]) || 1);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return keys[n - 1][1];
}
function GBuf() { this.p = []; this.i = []; this.uv = []; }
GBuf.prototype.v = function (x, y, z) { this.p.push(x, y, z); return (this.p.length / 3) - 1; };
GBuf.prototype.q = function (a, b, c, d) { this.i.push(a, b, c, a, c, d); };
GBuf.prototype.geo = function () {
  var g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
  if (this.uv.length === (this.p.length / 3) * 2) { g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); }
  g.setIndex(this.i);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
};
/* emit a quad (a,b,c,d = [x,y,z] corners in cyclic order) with its normal forced toward (nx,ny,nz) */
function quadFacing(gb, a, b, c, d, nx, ny, nz) {
  var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  var vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  var cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
  var ia = gb.v(a[0], a[1], a[2]), ib = gb.v(b[0], b[1], b[2]), ic = gb.v(c[0], c[1], c[2]), id = gb.v(d[0], d[1], d[2]);
  if (cx * nx + cy * ny + cz * nz >= 0) { gb.q(ia, ib, ic, id); } else { gb.q(ia, id, ic, ib); }
}
/* draped grid on a surface z = f(x, y): shared vertices (smooth), uv 0..1; facing = -1 (toward -Z) or +1 (toward +Z) */
function drapedGrid(gb, f, x0, x1, y0, y1, nx, ny, off, facing) {
  var cols = nx + 1, rows = ny + 1, base = gb.p.length / 3;
  for (var j = 0; j < rows; j++) {
    var y = y0 + (y1 - y0) * j / ny;
    for (var i = 0; i < cols; i++) {
      var x = x0 + (x1 - x0) * i / nx;
      gb.v(x, y, f(x, y) + (facing < 0 ? -off : off));
      gb.uv.push(i / nx, j / ny);
    }
  }
  for (var j2 = 0; j2 < ny; j2++) {
    for (var i2 = 0; i2 < nx; i2++) {
      var a = base + j2 * cols + i2, b = a + 1, d2 = a + cols, c2 = d2 + 1;
      if (facing < 0) { gb.q(a, d2, c2, b); } else { gb.q(a, b, c2, d2); }
    }
  }
}

/* ---- SUV body dimension tables (z ascending, metres; front = -Z, rear = +Z) ---- */
var SUV_WB = 2.78;                                     // wheelbase: axles at z = -1.42 / +1.36
function suvArchY(z) {                                 // wheel-arch cut-out curve over both axles (0.32 + 0.48 ellipse, half length 0.46)
  var best = -1;
  for (var k = 0; k < 2; k++) {
    var zw = k === 0 ? -1.42 : 1.36, dz = z - zw;
    if (Math.abs(dz) < 0.46) {
      var y = 0.32 + 0.48 * Math.sqrt(Math.max(0, 1 - (dz * dz) / (0.46 * 0.46)));
      if (y > best) { best = y; }
    }
  }
  return best;
}
var HW_K = [[-2.312, 0.72], [-2.305, 0.78], [-2.285, 0.836], [-2.250, 0.874], [-2.180, 0.896], [-2.080, 0.906], [-1.950, 0.912], [-1.700, 0.916], [-1.420, 0.911], [-1.100, 0.900], [-0.940, 0.896], [0.000, 0.900], [0.450, 0.904], [0.880, 0.910], [1.100, 0.916], [1.360, 0.921], [1.560, 0.915], [1.700, 0.902], [1.800, 0.886], [1.880, 0.880], [1.930, 0.878], [1.980, 0.875], [2.030, 0.872], [2.080, 0.866], [2.140, 0.856]];
var WT_K = [[-2.312, 0.64], [-2.305, 0.71], [-2.285, 0.765], [-2.250, 0.800], [-2.180, 0.826], [-2.080, 0.845], [-1.950, 0.860], [-1.700, 0.873], [-1.420, 0.878], [-1.100, 0.882], [-0.940, 0.884], [0.000, 0.888], [0.450, 0.888], [0.880, 0.886], [1.100, 0.884], [1.360, 0.878], [1.560, 0.868], [1.700, 0.852], [1.800, 0.822], [1.835, 0.806], [1.880, 0.806], [1.930, 0.804], [1.980, 0.802], [2.030, 0.800], [2.080, 0.796], [2.140, 0.786]];
var YB_K = [[-2.312, 0.36], [-2.305, 0.345], [-2.285, 0.325], [-2.250, 0.31], [-2.180, 0.30], [-1.950, 0.30], [0.880, 0.305], [1.560, 0.32], [1.700, 0.32], [1.800, 0.31], [1.860, 0.30], [1.980, 0.30], [2.030, 0.30], [2.140, 0.30]];
var YW_K = [[-2.312, 0.60], [-2.305, 0.60], [-2.285, 0.61], [-2.250, 0.62], [-2.180, 0.64], [-2.080, 0.665], [-1.950, 0.70], [-1.700, 0.73], [-1.420, 0.745], [-1.100, 0.752], [-0.940, 0.756], [-0.600, 0.760], [0.000, 0.762], [0.450, 0.768], [0.880, 0.772], [1.100, 0.775], [1.360, 0.778], [1.560, 0.778], [1.700, 0.775], [1.800, 0.768], [1.880, 0.760], [1.980, 0.742], [2.030, 0.730], [2.080, 0.720], [2.140, 0.680]];
var YE_K = [[-2.312, 0.86], [-2.305, 0.875], [-2.285, 0.886], [-2.250, 0.893], [-2.180, 0.900], [-2.080, 0.916], [-1.950, 0.946], [-1.700, 0.996], [-1.420, 1.030], [-1.100, 1.052], [-0.940, 1.064], [-0.600, 1.066], [0.000, 1.068], [0.450, 1.072], [0.880, 1.076], [1.100, 1.080], [1.360, 1.086], [1.560, 1.094], [1.700, 1.106], [1.780, 1.126], [1.820, 1.160], [1.835, 1.195], [1.880, 1.196], [1.930, 1.100], [1.980, 1.002], [2.030, 0.905], [2.080, 0.807], [2.140, 0.692]];
var YC_K = [[-2.312, 0.895], [-2.305, 0.905], [-2.285, 0.913], [-2.250, 0.918], [-2.180, 0.926], [-2.080, 0.940], [-1.950, 0.972], [-1.700, 1.020], [-1.420, 1.056], [-1.100, 1.079], [-0.940, 1.084], [-0.600, 1.086], [0.000, 1.090], [0.450, 1.094], [0.880, 1.098], [1.100, 1.102], [1.360, 1.108], [1.560, 1.116], [1.700, 1.128], [1.780, 1.155], [1.810, 1.196], [1.830, 1.262], [1.835, 1.285], [1.880, 1.199], [1.930, 1.103], [1.980, 1.007], [2.030, 0.911], [2.080, 0.815], [2.140, 0.700]];
/* greenhouse (windshield / roof / hatch glass shell) tables */
var GH_YT = [[-0.990, 1.092], [-0.940, 1.132], [-0.860, 1.215], [-0.740, 1.322], [-0.600, 1.430], [-0.450, 1.527], [-0.340, 1.582], [-0.260, 1.606], [-0.120, 1.624], [0.150, 1.629], [0.500, 1.630], [0.850, 1.624], [1.100, 1.610], [1.300, 1.596], [1.440, 1.584], [1.520, 1.566], [1.600, 1.515], [1.680, 1.438], [1.750, 1.360], [1.800, 1.302], [1.830, 1.276]];
var GH_WT = [[-0.990, 0.700], [-0.940, 0.700], [-0.860, 0.695], [-0.740, 0.686], [-0.600, 0.676], [-0.450, 0.662], [-0.340, 0.648], [-0.260, 0.638], [-0.120, 0.648], [0.150, 0.658], [0.500, 0.662], [0.850, 0.658], [1.100, 0.650], [1.300, 0.641], [1.440, 0.630], [1.520, 0.618], [1.600, 0.608], [1.680, 0.612], [1.750, 0.624], [1.800, 0.636], [1.830, 0.644]];
var GH_WB = [[-0.990, 0.858], [-0.940, 0.866], [-0.860, 0.868], [-0.740, 0.870], [-0.600, 0.872], [-0.450, 0.874], [-0.340, 0.875], [-0.260, 0.876], [-0.120, 0.876], [0.150, 0.874], [0.500, 0.874], [0.850, 0.872], [1.100, 0.870], [1.300, 0.864], [1.440, 0.856], [1.520, 0.848], [1.600, 0.838], [1.680, 0.826], [1.750, 0.812], [1.800, 0.800], [1.830, 0.792]];
var GH_CR = [[-0.990, 0.004], [-0.450, 0.018], [-0.260, 0.028], [0.150, 0.031], [0.500, 0.030], [1.100, 0.026], [1.440, 0.020], [1.600, 0.016], [1.830, 0.012]];
/* front face profile (side view, centre line) and tailgate face profile: z(y) for horns / lamps / plates */
var FRONT_YZ = [[0.32, -2.296], [0.40, -2.308], [0.50, -2.313], [0.80, -2.314], [0.87, -2.300], [0.895, -2.285], [0.913, -2.260], [0.926, -2.180], [0.940, -2.080], [0.972, -1.950], [1.020, -1.700], [1.056, -1.420], [1.084, -0.940]];
var TAIL_ZY = [[0.70, 2.140], [0.815, 2.088], [0.911, 2.035], [1.007, 1.983], [1.103, 1.931], [1.199, 1.879], [1.285, 1.835]];
function frontSurfZ(x, y) {
  var zc = keyAt(y, FRONT_YZ);
  // flat face out to |x| ~0.70 at bumper height (narrowing to ~0.60 at the hood edge), then the corners sweep back
  var start = 0.70 - clamp((y - 0.55) * 0.55, 0, 0.12);
  var t = clamp((Math.abs(x) - start) / 0.26, 0, 1);
  return zc + 0.185 * Math.pow(t, 2.2);
}
function tailSurfZ(y) { return keyAt(y, TAIL_ZY); }
var SIDE_LOW_T = [[0, 0.84], [0.22, 0.93], [0.55, 0.972], [0.82, 0.995], [1, 1]];
var SIDE_UP_T = [[0, 1], [0.5, 0.992], [0.94, 1], [1, 0.985]];
function bodySideX(z, y) {                             // outer body-side x at height y (for shut lines, handles, creases)
  var hw = keyAt(z, HW_K), wt = keyAt(z, WT_K), yw = keyAt(z, YW_K), yE = keyAt(z, YE_K), yb = keyAt(z, YB_K);
  if (y <= yw) { var t = clamp((y - yb) / Math.max(0.05, yw - yb), 0, 1); return hw * keyAt(t, SIDE_LOW_T); }
  var t2 = clamp((y - yw) / Math.max(0.05, yE - yw), 0, 1);
  var f = keyAt(t2, SIDE_UP_T);
  return (t2 > 0.94) ? (hw * 0.992 + (wt - hw * 0.992) * ((t2 - 0.94) / 0.06) * 0.9) : hw * f;
}
function ghSideX(z, y, extra) {                        // greenhouse side surface x at (z, y) + outward offset
  var yT = keyAt(z, GH_YT), wT = keyAt(z, GH_WT), wB = keyAt(z, GH_WB), yB = keyAt(z, YE_K) - 0.035;
  var t = clamp((y - yB) / Math.max(0.05, yT - yB), 0, 1);
  return wB + (wT - wB) * t + Math.sin(t * Math.PI) * 0.012 + (extra || 0);
}
function roofYAt(z, x) {                               // roof / glass shell top height at (z, x)
  var yt = keyAt(z, GH_YT), wt = keyAt(z, GH_WT), cr = keyAt(z, GH_CR);
  var f = Math.min(1, Math.abs(x) / wt);
  return yt + cr - cr * Math.pow(f, 1.8);
}

function buildCarSUV(scene) {
  var carG = new THREE.Group();
  carG.rotation.order = 'YXZ';
  var bodyG = new THREE.Group();          // suspension lean (roll / pitch) is applied to this group only; wheels stay grounded
  carG.add(bodyG);

  // ---- round 8 PBR materials ----
  var matBody = new THREE.MeshPhysicalMaterial({ color: 0xeef1f4, metalness: 0.14, roughness: 0.24, clearcoat: 1.0, clearcoatRoughness: 0.08, envMapIntensity: 1.2 });
  var matGlass = new THREE.MeshPhysicalMaterial({ color: 0x121b26, roughness: 0.06, metalness: 0.10, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.5, transparent: true, opacity: 0.87, depthWrite: false });
  var matTrim = new THREE.MeshStandardMaterial({ color: 0x1e2125, metalness: 0.05, roughness: 0.78 });
  var matGloss = new THREE.MeshStandardMaterial({ color: 0x0b0c0f, metalness: 0.35, roughness: 0.20, envMapIntensity: 1.15, side: THREE.DoubleSide });
  var matSilver = new THREE.MeshStandardMaterial({ color: 0xcfd5dc, metalness: 0.82, roughness: 0.28, envMapIntensity: 1.2 });
  var matChrome = new THREE.MeshStandardMaterial({ color: 0xb9bfc6, metalness: 0.9, roughness: 0.22, envMapIntensity: 1.1 });
  var matTire = new THREE.MeshStandardMaterial({ map: texSuvTire(), color: 0xffffff, roughness: 0.92, metalness: 0.0 });
  var matLED = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.55, roughness: 0.3 });
  var matTail = new THREE.MeshStandardMaterial({ color: 0x3e0709, emissive: 0xe00d0c, emissiveIntensity: 0.42, roughness: 0.26, metalness: 0.1 });
  var matBrake = new THREE.MeshStandardMaterial({ color: 0x3e0709, emissive: 0xff1a12, emissiveIntensity: 0.08, roughness: 0.26, metalness: 0.1 });
  var matReverse = new THREE.MeshStandardMaterial({ color: 0xe8eaee, emissive: 0xffffff, emissiveIntensity: 0.0, roughness: 0.3 });
  var matPlateLamp = new THREE.MeshStandardMaterial({ color: 0xfff2d8, emissive: 0xffe2b0, emissiveIntensity: 0.0, roughness: 0.4 });
  var matGrille = new THREE.MeshStandardMaterial({ map: texSuvGrille(), color: 0xffffff, roughness: 0.34, metalness: 0.55, envMapIntensity: 1.0 });
  var matPlate = new THREE.MeshStandardMaterial({ map: texSuvPlate(), color: 0xffffff, roughness: 0.55, metalness: 0.05 });
  var matSeam = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.65, metalness: 0.15 });
  var matMirror = new THREE.MeshStandardMaterial({ color: 0x2a3646, roughness: 0.04, metalness: 0.95, envMapIntensity: 1.6 });
  var matInterior = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.95, metalness: 0.0 });
  // round 11: amber turn-signal / hazard lamps (separate left & right materials so each side blinks independently)
  var matAmberL = new THREE.MeshStandardMaterial({ color: 0x4a2600, emissive: 0xff6200, emissiveIntensity: 0.02, roughness: 0.30 });
  var matAmberR = new THREE.MeshStandardMaterial({ color: 0x4a2600, emissive: 0xff6200, emissiveIntensity: 0.02, roughness: 0.30 });
  A3.carMats = { body: matBody, glass: matGlass, led: matLED, tail: matTail, brake: matBrake, reverse: matReverse, plateLamp: matPlateLamp, silver: matSilver, trim: matTrim, amberL: matAmberL, amberR: matAmberR };

  // parts merged by material at the end (keeps the SUV in ~15 body draw calls)
  var parts = { paint: [], glass: [], gloss: [], trim: [], silver: [], chrome: [], led: [], tail: [], brake: [], reverse: [], plateLamp: [], seam: [], mirror: [], interior: [], amberL: [], amberR: [] };
  var seamParts = parts.seam;             // shut lines / recesses (merged mesh, matSeam)
  function addPart(bag, geo, m) { parts[bag].push({ geo: geo, m: m || null }); }

  /* ================= 1. LOWER BODY SHELL (lofted station rings) ================= */
  function bodyRing(z) {
    var hw = keyAt(z, HW_K), wt = keyAt(z, WT_K), yw = keyAt(z, YW_K), yE = keyAt(z, YE_K), yC = keyAt(z, YC_K);
    var yb = keyAt(z, YB_K), ya = suvArchY(z);
    if (ya > yb) { yb = ya; }
    var sideH = Math.max(0.05, yw - yb);
    var half = [];
    half.push([0, yb]);
    half.push([hw * 0.55, yb]);
    half.push([hw * 0.84, yb]);
    half.push([hw * 0.93, yb + sideH * 0.22]);
    half.push([hw * 0.972, yb + sideH * 0.55]);
    half.push([hw * 0.995, yb + sideH * 0.82]);
    half.push([hw, yw]);
    half.push([hw * 0.992, yw + (yE - yw) * 0.50]);
    half.push([wt + 0.012, yE - 0.020]);
    half.push([wt, yE]);                   // shoulder crease (duplicated point -> hard crease line)
    half.push([wt, yE]);
    half.push([wt * 0.95, yE + 0.012]);
    half.push([wt * 0.72, yC - (yC - yE) * Math.pow(0.72, 2.2)]);
    half.push([wt * 0.36, yC - (yC - yE) * Math.pow(0.36, 2.2)]);
    half.push([0, yC]);
    var ring = [];
    for (var a = 0; a < half.length; a++) { ring.push([half[a][0], half[a][1], z]); }
    for (var b = half.length - 2; b >= 1; b--) { ring.push([-half[b][0], half[b][1], z]); }
    return ring;
  }
  var bodyZs = [-2.312, -2.300, -2.280, -2.240, -2.180, -2.080, -1.950];
  for (var az = 0; az <= 12; az++) { bodyZs.push(-1.42 + 0.46 * Math.cos(az * Math.PI / 12)); }
  bodyZs.push(-0.800, -0.600, -0.350, 0.000, 0.250, 0.450, 0.680);
  for (var az2 = 0; az2 <= 12; az2++) { bodyZs.push(1.36 + 0.46 * Math.cos(az2 * Math.PI / 12)); }
  bodyZs.push(1.760, 1.800, 1.825, 1.835, 1.880, 1.930, 1.980, 2.030, 2.080, 2.140);
  bodyZs.sort(function (q1, q2) { return q1 - q2; });
  var bzU = [];
  for (var bzi = 0; bzi < bodyZs.length; bzi++) { if (!bzU.length || bodyZs[bzi] - bzU[bzU.length - 1] > 0.006) { bzU.push(bodyZs[bzi]); } }
  var stRings = [], gBody = new GBuf();
  for (var bi2 = 0; bi2 < bzU.length; bi2++) { stRings.push(bodyRing(bzU[bi2])); }
  var RING_M = stRings[0].length;
  for (var bj = 0; bj < stRings.length; bj++) { for (var bk = 0; bk < RING_M; bk++) { var bp = stRings[bj][bk]; gBody.v(bp[0], bp[1], bp[2]); } }
  for (var bj2 = 0; bj2 < stRings.length - 1; bj2++) {
    for (var bk2 = 0; bk2 < RING_M; bk2++) {
      var b3 = (bk2 + 1) % RING_M;
      gBody.q(bj2 * RING_M + bk2, bj2 * RING_M + b3, (bj2 + 1) * RING_M + b3, (bj2 + 1) * RING_M + bk2);
    }
  }
  // end caps (front nose cap is mostly covered by the plate / grille; rear cap hides inside the bumper)
  function capRing(gb, ring, zc, dirZ) {
    var mx = 0, my = 0, n = ring.length;
    for (var c = 0; c < n; c++) { mx += ring[c][0]; my += ring[c][1]; }
    mx /= n; my /= n;
    var ci = gb.v(mx, my, zc), base = gb.p.length / 3;
    for (var c2 = 0; c2 < n; c2++) { gb.v(ring[c2][0], ring[c2][1], ring[c2][2]); }
    for (var c3 = 0; c3 < n; c3++) {
      var n3 = (c3 + 1) % n;
      if (dirZ > 0) { gb.i.push(ci, base + c3, base + n3); } else { gb.i.push(ci, base + n3, base + c3); }
    }
  }
  capRing(gBody, stRings[0], bzU[0], -1);
  capRing(gBody, stRings[stRings.length - 1], bzU[bzU.length - 1], 1);
  addPart('paint', gBody.geo());

  /* ================= 2. REAR BUMPER SHELL (separate loft; body paint upper + black cladding lower) ================= */
  var BHW = [[1.98, 0.862], [2.04, 0.874], [2.14, 0.890], [2.22, 0.896], [2.27, 0.878], [2.30, 0.818], [2.315, 0.600]];
  var BWT = [[1.98, 0.845], [2.04, 0.858], [2.14, 0.876], [2.22, 0.881], [2.27, 0.848], [2.30, 0.750], [2.315, 0.490]];
  var BYB = [[1.98, 0.305], [2.04, 0.300], [2.14, 0.285], [2.22, 0.280], [2.27, 0.290], [2.30, 0.330], [2.315, 0.420]];
  var BYW = [[1.98, 0.500], [2.04, 0.500], [2.14, 0.500], [2.22, 0.500], [2.27, 0.495], [2.30, 0.480], [2.315, 0.470]];
  var BYE = [[1.98, 0.640], [2.04, 0.640], [2.14, 0.665], [2.22, 0.665], [2.27, 0.630], [2.30, 0.540], [2.315, 0.470]];
  var BYC = [[1.98, 0.675], [2.04, 0.680], [2.14, 0.700], [2.22, 0.695], [2.27, 0.660], [2.30, 0.580], [2.315, 0.520]];
  function bumperRing(z) {
    var hw = keyAt(z, BHW), wt = keyAt(z, BWT), yb = keyAt(z, BYB), yw = keyAt(z, BYW), yE = keyAt(z, BYE), yC = keyAt(z, BYC);
    var sideH = Math.max(0.04, yw - yb);
    var half = [];
    half.push([0, yb]);
    half.push([hw * 0.55, yb]);
    half.push([hw * 0.86, yb]);
    half.push([hw * 0.945, yb + sideH * 0.25]);
    half.push([hw * 0.985, yb + sideH * 0.62]);
    half.push([hw, yw]);
    half.push([hw * 0.995, yw + (yE - yw) * 0.5]);
    half.push([wt + 0.01, yE - 0.018]);
    half.push([wt, yE]);
    half.push([wt * 0.95, yE + 0.012]);
    half.push([wt * 0.66, yC - (yC - yE) * Math.pow(0.66, 2.6)]);
    half.push([wt * 0.32, yC - (yC - yE) * Math.pow(0.32, 2.6)]);
    half.push([0, yC]);
    var ring = [];
    for (var a = 0; a < half.length; a++) { ring.push([half[a][0], half[a][1], z]); }
    for (var b = half.length - 2; b >= 1; b--) { ring.push([-half[b][0], half[b][1], z]); }
    return ring;
  }
  var bumpZs = [1.980, 2.040, 2.090, 2.140, 2.180, 2.220, 2.250, 2.270, 2.290, 2.300, 2.308, 2.315];
  var gBp = new GBuf(), gBt = new GBuf();
  var bRings = [];
  for (var bri = 0; bri < bumpZs.length; bri++) { bRings.push(bumperRing(bumpZs[bri])); }
  var BM = bRings[0].length;
  function emitBump(gb) { for (var j = 0; j < bRings.length; j++) { for (var i = 0; i < BM; i++) { var p = bRings[j][i]; gb.v(p[0], p[1], p[2]); } } }
  emitBump(gBp); emitBump(gBt);
  for (var bj3 = 0; bj3 < bRings.length - 1; bj3++) {
    for (var bk3 = 0; bk3 < BM; bk3++) {
      var b4 = (bk3 + 1) % BM;
      // ring layout: right half 0..12 (index 5 = waist y=0.50), mirrored left 13..23 (index 19 = waist)
      var target = (bk3 <= 4 || bk3 >= 19) ? gBt : gBp;       // below the waist = matte black cladding, above = paint
      target.q(bj3 * BM + bk3, bj3 * BM + b4, (bj3 + 1) * BM + b4, (bj3 + 1) * BM + bk3);
    }
  }
  capRing(gBt, bRings[bRings.length - 1], 2.315, 1);
  addPart('paint', gBp.geo());
  addPart('trim', gBt.geo());

  /* ================= 3. GREENHOUSE SHELL (windshield / roof / side glass / hatch glass) ================= */
  var ghZs = [-0.990, -0.940, -0.860, -0.740, -0.600, -0.450, -0.340, -0.260, -0.120, 0.150, 0.500, 0.850, 1.100, 1.300, 1.440, 1.520, 1.600, 1.680, 1.750, 1.800, 1.830];
  function ghRing(z) {
    var yt = keyAt(z, GH_YT), wt = keyAt(z, GH_WT), wb = keyAt(z, GH_WB), cr = keyAt(z, GH_CR);
    var yb = keyAt(z, YE_K) - 0.035, yc = yt + cr;
    var half = [];
    half.push([0, yb]);
    half.push([wb * 0.55, yb]);
    half.push([wb, yb]);
    half.push([(wb + wt) * 0.5 + 0.012, (yb + yt) * 0.5]);
    half.push([wt, yt]);
    half.push([wt * 0.93, yt + cr * 0.07]);
    half.push([wt * 0.66, yc - cr * Math.pow(0.66, 1.8)]);
    half.push([wt * 0.33, yc - cr * Math.pow(0.33, 1.8)]);
    half.push([0, yc]);
    var ring = [];
    for (var a = 0; a < half.length; a++) { ring.push([half[a][0], half[a][1], z]); }
    for (var b = half.length - 2; b >= 1; b--) { ring.push([-half[b][0], half[b][1], z]); }
    return ring;
  }
  var ghRings = [];
  for (var gi = 0; gi < ghZs.length; gi++) { ghRings.push(ghRing(ghZs[gi])); }
  var GM = ghRings[0].length;   // 16
  var gGlass = new GBuf(), gGhPaint = new GBuf();
  function emitGh(gb) { for (var j = 0; j < ghRings.length; j++) { for (var i = 0; i < GM; i++) { var p = ghRings[j][i]; gb.v(p[0], p[1], p[2]); } } }
  emitGh(gGlass); emitGh(gGhPaint);
  for (var gj = 0; gj < ghRings.length - 1; gj++) {
    var zmid = (ghZs[gj] + ghZs[gj + 1]) * 0.5;
    for (var gk = 0; gk < GM; gk++) {
      var g4 = (gk + 1) % GM;
      var isSide = (gk === 2 || gk === 3 || gk === 12 || gk === 13);
      var isTop = (gk >= 4 && gk <= 11);
      if (!isSide && !isTop) { continue; }         // bottom of the ring is hidden inside the body
      var gbag;
      if (isSide) { gbag = (zmid < 1.36) ? gGlass : gGhPaint; }      // side windows | painted D-pillar
      else { gbag = (zmid < -0.24 || zmid > 1.46) ? gGlass : gGhPaint; }   // windshield & hatch glass | painted roof
      gbag.q(gj * GM + gk, gj * GM + g4, (gj + 1) * GM + g4, (gj + 1) * GM + gk);
    }
  }
  addPart('glass', gGlass.geo());
  addPart('paint', gGhPaint.geo());

  /* ---- greenhouse side overlays: pillars & window trim (flat bands hugging the side plane) ---- */
  function sideBand(bag, sgn, pts, hw, extra) {        // pts: [[z, y], ...] centreline; hw: half width in the side plane
    for (var s = 0; s < pts.length - 1; s++) {
      var z0 = pts[s][0], y0 = pts[s][1], z1 = pts[s + 1][0], y1 = pts[s + 1][1];
      var dz = z1 - z0, dy = y1 - y0, ln = Math.hypot(dz, dy) || 1;
      var pz = -dy / ln * hw, py = dz / ln * hw;
      var ax = sgn * ghSideX(z0, y0, extra), bx = sgn * ghSideX(z1, y1, extra);
      quadFacing(bag, [ax, y0 - py, z0 - pz], [ax, y0 + py, z0 + pz], [bx, y1 + py, z1 + pz], [bx, y1 - py, z1 - pz], sgn, 0, 0);
    }
  }
  function sidePoly(bag, sgn, pts, extra) {            // polygon in the side plane (fan from pts[0])
    var xs = [], i;
    for (i = 0; i < pts.length; i++) { xs.push([sgn * ghSideX(pts[i][0], pts[i][1], extra), pts[i][1], pts[i][0]]); }
    for (i = 1; i < xs.length - 1; i++) { quadFacing(bag, xs[0], xs[i], xs[i + 1], xs[i + 1], sgn, 0, 0); }
  }
  var gSidePaint = new GBuf(), gSideGloss = new GBuf();
  for (var sgn = -1; sgn <= 1; sgn += 2) {
    // A pillar (body colour) along the windshield side edge + black rubber behind it
    sideBand(gSidePaint, sgn, [[-0.905, 1.090], [-0.590, 1.350], [-0.275, 1.612]], 0.043, 0.016);
    sideBand(gSideGloss, sgn, [[-0.862, 1.100], [-0.556, 1.352], [-0.240, 1.605]], 0.014, 0.017);
    // B pillar (gloss black)
    sideBand(gSideGloss, sgn, [[0.298, 1.075], [0.306, 1.320], [0.314, 1.612]], 0.036, 0.017);
    // C divider between rear door glass and quarter glass
    sideBand(gSideGloss, sgn, [[1.040, 1.085], [1.044, 1.340], [1.050, 1.606]], 0.022, 0.016);
    // D pillar painted wedge: front edge swept forward toward the roof (leaning wedge)
    sidePoly(gSidePaint, sgn, [[1.165, 1.598], [1.400, 1.618], [1.475, 1.085], [1.365, 1.085]], 0.013);
    // beltline window seal (gloss black)
    sideBand(gSideGloss, sgn, [[-0.870, 1.082], [0.100, 1.090], [0.700, 1.096], [1.400, 1.108]], 0.016, 0.016);
  }
  addPart('paint', gSidePaint.geo());
  addPart('gloss', gSideGloss.geo());

  /* ================= 4. ROOF DETAILS: rails, spoiler, CHMSL, shark fin ================= */
  for (var rs = -1; rs <= 1; rs += 2) {
    var rx = rs * 0.548;
    var railY0 = roofYAt(0.05, rx) + 0.006;
    addPart('silver', new THREE.BoxGeometry(0.040, 0.030, 1.06), partMatrix(rx, railY0 + 0.012, 0.52, 0, 0, 0));
    addPart('silver', new THREE.BoxGeometry(0.028, 0.020, 1.02), partMatrix(rx, railY0 + 0.035, 0.52, 0, 0, 0));
    addPart('gloss', new THREE.BoxGeometry(0.030, 0.030, 0.07), partMatrix(rx, railY0 - 0.004, 0.06));
    addPart('gloss', new THREE.BoxGeometry(0.030, 0.030, 0.07), partMatrix(rx, railY0 - 0.004, 0.98));
  }
  // roof spoiler lip over the hatch glass + black underside + high-mount stop lamp (CHMSL)
  addPart('paint', new THREE.BoxGeometry(1.22, 0.042, 0.25), partMatrix(0, 1.606, 1.505, -0.16, 0, 0));
  addPart('gloss', new THREE.BoxGeometry(1.16, 0.014, 0.21), partMatrix(0, 1.581, 1.515, -0.16, 0, 0));
  addPart('brake', new THREE.BoxGeometry(0.24, 0.015, 0.020), partMatrix(0, 1.574, 1.587, -0.16, 0, 0));
  // shark-fin antenna
  var finG = extrudeProfile([[0.840, 1.648], [1.000, 1.606], [0.952, 1.704], [0.905, 1.704]], 0.038, 0.010);
  addPart('gloss', finG, partMatrix(0, 0, 0));

  /* ================= 5. WHEEL ARCH CLADDING + ROCKER + WELL LINERS ================= */
  function xSideAt(y) { return keyAt(y, [[0.28, 0.855], [0.45, 0.885], [0.60, 0.905], [0.74, 0.918], [0.80, 0.916], [0.86, 0.902]]); }
  var archGeos = [];
  for (var ws = -1; ws <= 1; ws += 2) {
    for (var wa = 0; wa < 2; wa++) {
      var zw = wa === 0 ? -1.42 : 1.36;
      var gArch = new GBuf();
      var NF = 16;
      // flare band hugging the arch cut: cross-section (inside -> proud lip -> outer edge -> body)
      function archPt(phi, rr, xoff) {
        var z = zw + 0.46 * rr * Math.cos(phi), y = 0.32 + 0.48 * rr * Math.sin(phi);
        return [ws * (xSideAt(Math.min(0.86, y)) + xoff), y, z];
      }
      var sec = [[0.985, 0.004], [1.00, 0.030], [1.10, 0.034], [1.165, 0.012]];
      for (var fi = 0; fi <= NF; fi++) {
        var phi = Math.PI * fi / NF;
        for (var sk = 0; sk < sec.length; sk++) { var pt = archPt(phi, sec[sk][0], sec[sk][1]); gArch.v(pt[0], pt[1], pt[2]); }
      }
      var SN = sec.length;
      for (var fi2 = 0; fi2 < NF; fi2++) {
        for (var sk2 = 0; sk2 < SN - 1; sk2++) {
          var qa = fi2 * SN + sk2, qb = fi2 * SN + sk2 + 1, qc = (fi2 + 1) * SN + sk2 + 1, qd = (fi2 + 1) * SN + sk2;
          var mid = Math.PI * (fi2 + 0.5) / NF;
          // outward normal of the flare face: +x*sgn and radially outward from the wheel centre
          var nX = ws * 1.0, nY = Math.sin(mid) * 0.9, nZ = Math.cos(mid) * 0.9;
          // use explicit positions to orient
          var A = [gArch.p[qa * 3], gArch.p[qa * 3 + 1], gArch.p[qa * 3 + 2]];
          var B = [gArch.p[qb * 3], gArch.p[qb * 3 + 1], gArch.p[qb * 3 + 2]];
          var C = [gArch.p[qc * 3], gArch.p[qc * 3 + 1], gArch.p[qc * 3 + 2]];
          var D = [gArch.p[qd * 3], gArch.p[qd * 3 + 1], gArch.p[qd * 3 + 2]];
          var ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
          var nx0 = uy * vz - uz * vy, ny0 = uz * vx - ux * vz, nz0 = ux * vy - uy * vx;
          if (nx0 * nX + ny0 * nY + nz0 * nZ >= 0) { gArch.q(qa, qb, qc, qd); } else { gArch.q(qa, qd, qc, qb); }
        }
      }
      archGeos.push(gArch.geo());
      // wheel-well liner (dark arc band inside the arch)
      var gWell = new GBuf();
      for (var wi = 0; wi <= 12; wi++) {
        var wp = Math.PI * wi / 12;
        var wz = zw + 0.435 * Math.cos(wp), wy = 0.335 + 0.450 * Math.sin(wp);
        gWell.v(ws * 0.62, wy, wz); gWell.v(ws * 0.905, wy, wz);
      }
      for (var wi2 = 0; wi2 < 12; wi2++) {
        var q1 = wi2 * 2, q2 = q1 + 1, q3 = q1 + 3, q4 = q1 + 2;
        var wm = Math.PI * (wi2 + 0.5) / 12;
        var wA = [gWell.p[q1 * 3], gWell.p[q1 * 3 + 1], gWell.p[q1 * 3 + 2]], wB = [gWell.p[q2 * 3], gWell.p[q2 * 3 + 1], gWell.p[q2 * 3 + 2]];
        var wC = [gWell.p[q3 * 3], gWell.p[q3 * 3 + 1], gWell.p[q3 * 3 + 2]], wD = [gWell.p[q4 * 3], gWell.p[q4 * 3 + 1], gWell.p[q4 * 3 + 2]];
        // inward-facing (visible from outside through the arch gap): normal points to the wheel axis and inboard
        var wnx = -ws * 0.4, wny = -Math.sin(wm), wnz = -Math.cos(wm);
        var e1x = wB[0] - wA[0], e1y = wB[1] - wA[1], e1z = wB[2] - wA[2], e2x = wD[0] - wA[0], e2y = wD[1] - wA[1], e2z = wD[2] - wA[2];
        var fnx = e1y * e2z - e1z * e2y, fny = e1z * e2x - e1x * e2z, fnz = e1x * e2y - e1y * e2x;
        if (fnx * wnx + fny * wny + fnz * wnz >= 0) { gWell.q(q1, q2, q3, q4); } else { gWell.q(q1, q4, q3, q2); }
      }
      addPart('trim', gWell.geo());
    }
    // rocker skirt (matte black) along the sill between the arches
    var gRock = new GBuf();
    var rkZ = [-0.92, -0.45, 0.0, 0.45, 0.86];
    for (var rk = 0; rk < rkZ.length; rk++) {
      var rz = rkZ[rk], rxb = bodySideX(rz, 0.36);
      gRock.v(ws * (rxb + 0.014), 0.298, rz); gRock.v(ws * (rxb + 0.026), 0.360, rz); gRock.v(ws * (rxb + 0.020), 0.425, rz); gRock.v(ws * (rxb - 0.004), 0.432, rz);
    }
    for (var rk2 = 0; rk2 < rkZ.length - 1; rk2++) {
      for (var rk3 = 0; rk3 < 3; rk3++) {
        var i0 = rk2 * 4 + rk3, i1 = i0 + 1, i2 = i0 + 5, i3 = i0 + 4;
        var rA = [gRock.p[i0 * 3], gRock.p[i0 * 3 + 1], gRock.p[i0 * 3 + 2]], rB = [gRock.p[i1 * 3], gRock.p[i1 * 3 + 1], gRock.p[i1 * 3 + 2]];
        var rC = [gRock.p[i2 * 3], gRock.p[i2 * 3 + 1], gRock.p[i2 * 3 + 2]], rD = [gRock.p[i3 * 3], gRock.p[i3 * 3 + 1], gRock.p[i3 * 3 + 2]];
        var rnx = ws, rny = rk3 === 0 ? -0.6 : 0.2, rnz = 0;
        var f1x = rB[0] - rA[0], f1y = rB[1] - rA[1], f1z = rB[2] - rA[2], f2x = rD[0] - rA[0], f2y = rD[1] - rA[1], f2z = rD[2] - rA[2];
        var gx = f1y * f2z - f1z * f2y, gy = f1z * f2x - f1x * f2z, gz = f1x * f2y - f1y * f2x;
        if (gx * rnx + gy * rny + gz * rnz >= 0) { gRock.q(i0, i1, i2, i3); } else { gRock.q(i0, i3, i2, i1); }
      }
    }
    addPart('trim', gRock.geo());
  }
  for (var ag = 0; ag < archGeos.length; ag++) { addPart('trim', archGeos[ag]); }

  /* ================= 6. DOOR SHUT LINES, HANDLES, CHARACTER CREASE, MIRRORS ================= */
  var gSeam = new GBuf();
  function sideSeam(z, y0, y1, w) {                     // vertical shut line following the body side curvature
    var N = 5;
    for (var s = 0; s < N; s++) {
      var ya = y0 + (y1 - y0) * s / N, yb = y0 + (y1 - y0) * (s + 1) / N;
      for (var sg = -1; sg <= 1; sg += 2) {
        var xa = sg * (bodySideX(z, ya) + 0.0015), xb = sg * (bodySideX(z, yb) + 0.0015);
        quadFacing(gSeam, [xa, ya, z - w], [xa, ya, z + w], [xb, yb, z + w], [xb, yb, z - w], sg, 0, 0);
      }
    }
  }
  // door panel shut lines (front door leading edge, B-pillar line, rear door trailing edge)
  sideSeam(-0.835, 0.44, 1.055, 0.006);
  sideSeam(0.300, 0.42, 1.060, 0.006);
  sideSeam(1.062, 0.745, 1.060, 0.006);
  addPart('seam', gSeam.geo());
  // raised door character crease (subtle ridge along the doors under the handles)
  for (var cs = -1; cs <= 1; cs += 2) {
    var gCre = new GBuf();
    var creasePts = [[-0.96, 0.795], [-0.40, 0.865], [0.30, 0.905], [0.90, 0.905], [1.20, 0.875]];
    for (var ci = 0; ci < creasePts.length; ci++) {
      var cz = creasePts[ci][0], cy = creasePts[ci][1], cx = bodySideX(cz, cy);
      gCre.v(cs * (cx + 0.0005), cy - 0.030, cz); gCre.v(cs * (cx + 0.0105), cy, cz); gCre.v(cs * (cx + 0.0005), cy + 0.030, cz);
    }
    for (var ci2 = 0; ci2 < creasePts.length - 1; ci2++) {
      for (var ci3 = 0; ci3 < 2; ci3++) {
        var k0 = ci2 * 3 + ci3, k1 = k0 + 1, k2 = k0 + 4, k3 = k0 + 3;
        var cA = [gCre.p[k0 * 3], gCre.p[k0 * 3 + 1], gCre.p[k0 * 3 + 2]], cB = [gCre.p[k1 * 3], gCre.p[k1 * 3 + 1], gCre.p[k1 * 3 + 2]];
        var cC = [gCre.p[k2 * 3], gCre.p[k2 * 3 + 1], gCre.p[k2 * 3 + 2]], cD = [gCre.p[k3 * 3], gCre.p[k3 * 3 + 1], gCre.p[k3 * 3 + 2]];
        var cnx = cs, cny = ci3 === 0 ? -0.5 : 0.5, cnz = 0;
        var d1x = cB[0] - cA[0], d1y = cB[1] - cA[1], d1z = cB[2] - cA[2], d2x = cD[0] - cA[0], d2y = cD[1] - cA[1], d2z = cD[2] - cA[2];
        var hx = d1y * d2z - d1z * d2y, hy = d1z * d2x - d1x * d2z, hz = d1x * d2y - d1y * d2x;
        if (hx * cnx + hy * cny + hz * cnz >= 0) { gCre.q(k0, k1, k2, k3); } else { gCre.q(k0, k3, k2, k1); }
      }
    }
    addPart('paint', gCre.geo());
  }
  for (var hs = -1; hs <= 1; hs += 2) {
    // door handles (body colour, flush bars) with a dark recess behind
    for (var hd = 0; hd < 2; hd++) {
      var hz = hd === 0 ? 0.03 : 0.70, hy = 0.958;
      var hx2 = bodySideX(hz, hy);
      addPart('paint', new THREE.BoxGeometry(0.020, 0.030, 0.185), partMatrix(hs * (hx2 + 0.006), hy, hz));
      seamParts.push({ geo: new THREE.BoxGeometry(0.014, 0.048, 0.215), m: partMatrix(hs * (hx2 + 0.001), hy, hz) });
    }
    // door mirrors: sculpted body-colour housing + dark arm + mirror glass
    var mirShape = [[-0.905, 1.095], [-0.900, 1.155], [-0.865, 1.190], [-0.770, 1.186], [-0.730, 1.150], [-0.738, 1.108], [-0.800, 1.086], [-0.880, 1.084]];
    var mirG = extrudeProfile(mirShape, 0.170, 0.016);
    addPart('paint', mirG, partMatrix(hs * 1.012, 0, 0));
    addPart('gloss', new THREE.BoxGeometry(0.075, 0.038, 0.085), partMatrix(hs * 0.925, 1.105, -0.852));
    parts.mirror.push({ geo: new THREE.BoxGeometry(0.145, 0.080, 0.012), m: partMatrix(hs * 1.012, 1.138, -0.744) });
    // tiny indicator strip on the mirror front
    addPart('led', new THREE.BoxGeometry(0.09, 0.010, 0.008), partMatrix(hs * 1.012, 1.098, -0.898));
  }
  // windshield wipers on the cowl
  addPart('gloss', new THREE.BoxGeometry(0.50, 0.016, 0.022), partMatrix(-0.28, 1.090, -0.905, 0, 0.10, 0.02));
  addPart('gloss', new THREE.BoxGeometry(0.46, 0.016, 0.022), partMatrix(0.24, 1.092, -0.900, 0, 0.08, 0.02));

  /* ================= 7. FRONT FASCIA (draped on the nose) ================= */
  function fFront(x, y) { return frontSurfZ(x, y); }
  // one continuous dark band across the nose (parametric grille + headlamp mask, like the reference SUV)
  var gMask = new GBuf(); drapedGrid(gMask, fFront, -0.800, 0.800, 0.618, 0.875, 14, 4, 0.016, -1); addPart('gloss', gMask.geo());
  // parametric jewel grille (textured) on the centre of the band
  var gGrille = new GBuf(); drapedGrid(gGrille, fFront, -0.565, 0.565, 0.630, 0.863, 8, 4, 0.022, -1);
  var grilleMesh = new THREE.Mesh(gGrille.geo(), matGrille); bodyG.add(grilleMesh);
  for (var fs = -1; fs <= 1; fs += 2) {
    // slim LED signature strip inside each headlamp (rising slightly toward the fender)
    var gLed1 = new GBuf();
    (function () {
      var x0 = fs * 0.598, x1 = fs * 0.772, y0 = 0.806, y1 = 0.832;
      var pA = [x0, y0 - 0.013, frontSurfZ(x0, y0 - 0.013) - 0.027], pB = [x0, y0 + 0.013, frontSurfZ(x0, y0 + 0.013) - 0.027];
      var pC = [x1, y1 + 0.010, frontSurfZ(x1, y1 + 0.010) - 0.027], pD = [x1, y1 - 0.015, frontSurfZ(x1, y1 - 0.015) - 0.027];
      quadFacing(gLed1, pA, pB, pC, pD, 0, 0, -1);
    })();
    addPart('led', gLed1.geo());
    // small secondary LED dash inside the lamp
    var gLed1b = new GBuf(); drapedGrid(gLed1b, fFront, fs * 0.640, fs * 0.740, 0.845, 0.856, 2, 1, 0.027, -1); addPart('led', gLed1b.geo());
    // vertical DRL pod on the bumper corner (dark pod + 4 stacked LED cubes)
    var gPod = new GBuf(); drapedGrid(gPod, fFront, fs * 0.632, fs * 0.782, 0.548, 0.730, 2, 2, 0.016, -1); addPart('gloss', gPod.geo());
    var gLed2 = new GBuf();
    for (var lc = 0; lc < 4; lc++) {
      var ly = 0.562 + lc * 0.041;
      drapedGrid(gLed2, fFront, fs * 0.655, fs * 0.765, ly, ly + 0.028, 1, 1, 0.023, -1);
    }
    addPart('led', gLed2.geo());
    // round 11: amber corner indicator strip on the outer edge of each headlamp
    var gAmb = new GBuf(); drapedGrid(gAmb, fFront, fs * 0.700, fs * 0.796, 0.740, 0.848, 1, 3, 0.032, -1);
    addPart(fs < 0 ? 'amberL' : 'amberR', gAmb.geo());
    // corner vents in the bumper
    var gVent = new GBuf(); drapedGrid(gVent, fFront, fs * 0.610, fs * 0.790, 0.415, 0.520, 3, 2, 0.014, -1); addPart('gloss', gVent.geo());
  }
  // lower intake (dark) + slats + silver chin skid plate
  var gInt = new GBuf(); drapedGrid(gInt, fFront, -0.470, 0.470, 0.400, 0.498, 8, 2, 0.014, -1); addPart('gloss', gInt.geo());
  var gSlat = new GBuf(); drapedGrid(gSlat, fFront, -0.440, 0.440, 0.438, 0.452, 8, 1, 0.019, -1); addPart('trim', gSlat.geo());
  var gSkidF = new GBuf(); drapedGrid(gSkidF, fFront, -0.540, 0.540, 0.318, 0.372, 8, 2, 0.020, -1); addPart('silver', gSkidF.geo());
  // front license plate in a dark recess frame
  var fPlZ = frontSurfZ(0, 0.575);
  seamParts.push({ geo: new THREE.BoxGeometry(0.580, 0.165, 0.025), m: partMatrix(0, 0.575, fPlZ - 0.026) });
  addPart('trim', new THREE.BoxGeometry(0.545, 0.130, 0.020), partMatrix(0, 0.575, fPlZ - 0.036));
  var plateFGeo = new THREE.PlaneGeometry(0.520, 0.115);
  var plateF = new THREE.Mesh(plateFGeo, matPlate);
  plateF.rotation.y = Math.PI;                 // face forward (-Z)
  plateF.position.set(0, 0.575, fPlZ - 0.048); bodyG.add(plateF);

  /* ================= 8. REAR FASCIA (tailgate face + bumper details) ================= */
  function tailTilt(y) { return Math.atan((tailSurfZ(y + 0.02) - tailSurfZ(y - 0.02)) / 0.04); }
  function tailPart(bag, geo, x, y, off) {
    parts[bag].push({ geo: geo, m: partMatrix(x, y, tailSurfZ(y) + off, tailTilt(y), 0, 0) });
  }
  // black trim strip at the base of the hatch glass
  addPart('gloss', new THREE.BoxGeometry(1.30, 0.038, 0.035), partMatrix(0, 1.292, 1.838, -0.50, 0, 0));
  // full-width LED tail lamp bar
  tailPart('tail', new THREE.BoxGeometry(1.04, 0.032, 0.020), 0, 1.150, 0.008);
  // twin angular outer tail clusters (vertical blocks + inward bar) + brake-only inner blocks
  for (var ts = -1; ts <= 1; ts += 2) {
    tailPart('tail', new THREE.BoxGeometry(0.125, 0.140, 0.020), ts * 0.722, 1.148, 0.008);
    tailPart('tail', new THREE.BoxGeometry(0.200, 0.036, 0.020), ts * 0.575, 1.150, 0.008);
    tailPart('brake', new THREE.BoxGeometry(0.082, 0.072, 0.014), ts * 0.724, 1.150, 0.014);
    tailPart('reverse', new THREE.BoxGeometry(0.105, 0.026, 0.012), ts * 0.585, 1.040, 0.012);
    // round 11: amber turn-signal strip above each outer tail cluster
    tailPart(ts < 0 ? 'amberL' : 'amberR', new THREE.BoxGeometry(0.140, 0.032, 0.016), ts * 0.722, 1.240, 0.010);
    // bumper reflectors
    addPart('tail', new THREE.BoxGeometry(0.150, 0.022, 0.012), partMatrix(ts * 0.610, 0.545, 2.300, 0.1, ts * -0.25, 0));
  }
  // slim gloss tailgate garnish / handle strip under the lamp bar
  tailPart('gloss', new THREE.BoxGeometry(0.86, 0.022, 0.016), 0, 1.068, 0.006);
  // rear license plate + recess frame + plate lamps
  var rPlY = 0.800, rPlZ = tailSurfZ(rPlY);
  parts.seam.push({ geo: new THREE.BoxGeometry(0.590, 0.165, 0.022), m: partMatrix(0, rPlY, rPlZ + 0.006, tailTilt(rPlY), 0, 0) });
  addPart('trim', new THREE.BoxGeometry(0.550, 0.130, 0.016), partMatrix(0, rPlY, rPlZ + 0.016, tailTilt(rPlY), 0, 0));
  var plateR = new THREE.Mesh(new THREE.PlaneGeometry(0.520, 0.115), matPlate);
  plateR.position.set(0, rPlY, rPlZ + 0.028); plateR.rotation.x = tailTilt(rPlY); bodyG.add(plateR);
  addPart('plateLamp', new THREE.BoxGeometry(0.052, 0.012, 0.012), partMatrix(-0.17, 0.882, rPlZ + 0.010, tailTilt(0.882), 0, 0));
  addPart('plateLamp', new THREE.BoxGeometry(0.052, 0.012, 0.012), partMatrix(0.17, 0.882, rPlZ + 0.010, tailTilt(0.882), 0, 0));
  // rear wiper arm on the hatch glass
  addPart('gloss', new THREE.BoxGeometry(0.40, 0.016, 0.020), partMatrix(0.06, 1.470, 1.688, -0.76, 0, 0.30));
  addPart('gloss', new THREE.BoxGeometry(0.055, 0.030, 0.030), partMatrix(0.06, 1.400, 1.760, -0.76, 0, 0));
  // rear bumper: black diffuser fins, silver skid plate, twin chrome exhaust tips
  addPart('trim', new THREE.BoxGeometry(1.10, 0.070, 0.045), partMatrix(0, 0.318, 2.255));
  for (var df = -1; df <= 1; df += 2) { addPart('trim', new THREE.BoxGeometry(0.035, 0.085, 0.060), partMatrix(df * 0.24, 0.318, 2.275)); }
  addPart('silver', new THREE.BoxGeometry(0.680, 0.062, 0.045), partMatrix(0, 0.412, 2.296));
  var tipG = new THREE.CylinderGeometry(0.036, 0.040, 0.10, 10); tipG.rotateX(Math.PI / 2);
  addPart('chrome', tipG, partMatrix(-0.505, 0.420, 2.302, 0, 0, 0, 1.35, 0.72, 1));
  addPart('chrome', tipG, partMatrix(0.505, 0.420, 2.302, 0, 0, 0, 1.35, 0.72, 1));

  /* ================= 9. INTERIOR SILHOUETTE (seen dimly through the tinted glass) ================= */
  addPart('interior', new THREE.BoxGeometry(1.46, 0.07, 0.42), partMatrix(0, 1.055, -0.70, 0.10, 0, 0));      // dash top
  addPart('interior', new THREE.BoxGeometry(1.30, 0.05, 0.30), partMatrix(0, 1.095, 1.42));                      // parcel shelf
  var ringSW = new THREE.TorusGeometry(0.155, 0.019, 6, 16); ringSW.rotateX(1.05);
  addPart('interior', ringSW, partMatrix(-0.345, 1.145, -0.545));
  for (var si = 0; si < 2; si++) {
    var sx = si === 0 ? -0.36 : 0.36;
    addPart('interior', new THREE.BoxGeometry(0.42, 0.42, 0.10), partMatrix(sx, 1.215, -0.02, 0.20, 0, 0));     // front seat backs
    addPart('interior', new THREE.BoxGeometry(0.20, 0.13, 0.09), partMatrix(sx, 1.425, 0.055, 0.12, 0, 0));     // front headrests
    addPart('interior', new THREE.BoxGeometry(0.20, 0.12, 0.08), partMatrix(si === 0 ? -0.42 : 0.42, 1.375, 0.83, -0.10, 0, 0));
  }
  addPart('interior', new THREE.BoxGeometry(1.18, 0.40, 0.10), partMatrix(0, 1.170, 0.80, -0.10, 0, 0));         // rear bench back
  addPart('interior', new THREE.BoxGeometry(0.20, 0.12, 0.08), partMatrix(0, 1.375, 0.83, -0.10, 0, 0));

  /* ================= 10. WHEELS: lathe tire + two-tone machined 5-spoke rim + rotor / caliper ================= */
  var tirePts = [];
  var tireProf = [[0.242, -0.112], [0.285, -0.121], [0.332, -0.117], [0.352, -0.098], [0.358, -0.060], [0.360, 0.0], [0.358, 0.060], [0.352, 0.098], [0.332, 0.117], [0.285, 0.121], [0.242, 0.112]];
  for (var tp = 0; tp < tireProf.length; tp++) { tirePts.push(new THREE.Vector2(tireProf[tp][0], tireProf[tp][1])); }
  var tireG = new THREE.LatheGeometry(tirePts, 26);
  tireG.rotateZ(-Math.PI / 2);           // lathe axis Y -> wheel axle X (outer bead at +X)
  // inner dark rim (barrel + back disc + center cap + lug nuts + caliper)
  var matWheelDark = new THREE.MeshStandardMaterial({ color: 0x1b1d21, metalness: 0.45, roughness: 0.48, side: THREE.DoubleSide });
  var matWheelSilver = new THREE.MeshStandardMaterial({ color: 0xd2d7dd, metalness: 0.86, roughness: 0.22, envMapIntensity: 1.25 });
  var barrelG = new THREE.CylinderGeometry(0.234, 0.234, 0.19, 24, 1, true); barrelG.rotateZ(-Math.PI / 2);
  var backDiscG = new THREE.CircleGeometry(0.236, 20); backDiscG.rotateY(Math.PI / 2);     // faces +X
  var hubCapG = new THREE.CylinderGeometry(0.034, 0.034, 0.03, 12); hubCapG.rotateZ(-Math.PI / 2);
  var lugG = new THREE.CylinderGeometry(0.011, 0.011, 0.022, 6); lugG.rotateZ(-Math.PI / 2);
  var calG = new THREE.BoxGeometry(0.055, 0.10, 0.15);
  var darkParts = [];
  darkParts.push({ geo: barrelG, m: partMatrix(0.006, 0, 0) });
  darkParts.push({ geo: backDiscG, m: partMatrix(0.006, 0, 0) });
  darkParts.push({ geo: hubCapG, m: partMatrix(0.112, 0, 0) });
  for (var lg = 0; lg < 5; lg++) {
    var la = lg * Math.PI * 2 / 5 + 0.3;
    darkParts.push({ geo: lugG, m: partMatrix(0.108, Math.cos(la) * 0.085, Math.sin(la) * 0.085) });
  }
  darkParts.push({ geo: calG, m: partMatrix(0.010, 0.115, -0.115, 0.74, 0, 0) });
  // bright machined parts: outer lip, 5 swept spokes, hub, brake rotor
  var lipG = new THREE.TorusGeometry(0.227, 0.016, 6, 26); lipG.rotateY(Math.PI / 2);
  var spokeShape = new THREE.Shape();
  spokeShape.moveTo(0.050, -0.030); spokeShape.lineTo(0.050, 0.028); spokeShape.lineTo(0.232, 0.090); spokeShape.lineTo(0.232, 0.026);
  spokeShape.lineTo(0.150, -0.004); spokeShape.lineTo(0.150, -0.022); spokeShape.closePath();
  var spokeG = new THREE.ExtrudeGeometry(spokeShape, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 1, steps: 1, curveSegments: 1 });
  spokeG.translate(0, 0, -0.011);
  spokeG.rotateY(Math.PI / 2);           // shape plane XY -> wheel face plane (radial along Z, extrusion along X)
  var hubG = new THREE.CylinderGeometry(0.064, 0.070, 0.045, 16); hubG.rotateZ(-Math.PI / 2);
  var rimRingG = new THREE.CylinderGeometry(0.088, 0.088, 0.012, 16); rimRingG.rotateZ(-Math.PI / 2);
  var brakeG = new THREE.CylinderGeometry(0.188, 0.188, 0.014, 22); brakeG.rotateZ(-Math.PI / 2);
  var silverParts = [];
  silverParts.push({ geo: lipG, m: partMatrix(0.106, 0, 0) });
  for (var ksp = 0; ksp < 5; ksp++) { silverParts.push({ geo: spokeG, m: partMatrix(0.094, 0, 0, ksp * Math.PI * 2 / 5, 0, 0) }); }
  silverParts.push({ geo: hubG, m: partMatrix(0.086, 0, 0) });
  silverParts.push({ geo: rimRingG, m: partMatrix(0.112, 0, 0) });
  silverParts.push({ geo: brakeG, m: partMatrix(0.020, 0, 0) });
  var silverWheelG = mergeParts(silverParts);
  var darkWheelG = mergeParts(darkParts);
  var wheels = [];
  function addWheel(x, z, steer, side) {
    var pivot = new THREE.Group(); pivot.position.set(x, 0.36, z);
    var spin = new THREE.Group(); pivot.add(spin);
    var orient = new THREE.Group(); orient.rotation.y = side < 0 ? Math.PI : 0; spin.add(orient);
    var tire = new THREE.Mesh(tireG, matTire); tire.castShadow = true; orient.add(tire);
    orient.add(new THREE.Mesh(silverWheelG, matWheelSilver));
    orient.add(new THREE.Mesh(darkWheelG, matWheelDark));
    carG.add(pivot);
    wheels.push({ pivot: pivot, spin: spin, steer: steer });
  }
  addWheel(-0.80, -1.42, true, -1); addWheel(0.80, -1.42, true, 1);
  addWheel(-0.80, 1.36, false, -1); addWheel(0.80, 1.36, false, 1);

  /* ================= 11. GROUNDED CONTACT SHADOW DECAL ================= */
  var shadowMat = new THREE.MeshBasicMaterial({ map: texSuvShadow(), transparent: true, opacity: 0.95, depthWrite: false, color: 0xffffff });
  var shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.20, 5.60), shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.set(0, 0.105, 0.02);
  shadowMesh.renderOrder = 2;
  carG.add(shadowMesh);

  /* ================= 12. MERGE BODY PARTS BY MATERIAL -> ~15 DRAW CALLS ================= */
  var matFor = { paint: matBody, glass: matGlass, gloss: matGloss, trim: matTrim, silver: matSilver, chrome: matChrome, led: matLED, tail: matTail, brake: matBrake, reverse: matReverse, plateLamp: matPlateLamp, seam: matSeam, mirror: matMirror, interior: matInterior, amberL: matAmberL, amberR: matAmberR };
  var castBags = { paint: 1, glass: 0, trim: 1, gloss: 0, silver: 1, chrome: 0, led: 0, tail: 0, brake: 0, reverse: 0, plateLamp: 0, seam: 0, mirror: 0, interior: 0, amberL: 0, amberR: 0 };
  for (var bagKey in parts) {
    if (!parts[bagKey].length) { continue; }
    var merged = new THREE.Mesh(mergeParts(parts[bagKey]), matFor[bagKey]);
    merged.castShadow = !!castBags[bagKey];
    merged.receiveShadow = false;
    bodyG.add(merged);
  }

  /* ================= 13. HEADLIGHT SPOTLIGHTS + GLOW SPRITES + VOLUMETRIC CONES ================= */
  A3.headSpots = []; A3.headGlow = []; A3.cones = [];
  var coneTex = texCone();
  for (var hs2 = -1; hs2 <= 1; hs2 += 2) {
    var sl = new THREE.SpotLight(0xfff0d0, 0, 60, 0.40, 0.9, 1.5);
    sl.position.set(hs2 * 0.69, 0.835, -2.26);
    sl.target.position.set(hs2 * 0.9, 0.05, -24);
    carG.add(sl); carG.add(sl.target);
    A3.headSpots.push(sl);
    var gm = new THREE.SpriteMaterial({ map: texGlow(), color: 0xfff2cc, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7, fog: false });
    gm.toneMapped = false;
    var gs = new THREE.Sprite(gm); gs.position.set(hs2 * 0.705, 0.845, -2.345); gs.scale.set(0.40, 0.24, 1); gs.visible = false;
    carG.add(gs); A3.headGlow.push(gs);
    var cg = new THREE.ConeGeometry(2.6, 14, 16, 1, true);
    cg.translate(0, -7, 0); cg.rotateX(Math.PI / 2);
    var cm = makeHeadConeMaterial();
    var cone = new THREE.Mesh(cg, cm);
    cone.position.set(hs2 * 0.67, 0.835, -2.27);
    cone.rotation.x = -0.045;
    cone.visible = false; cone.renderOrder = 15; cone.userData.cone = true; cone.castShadow = false;
    carG.add(cone); A3.cones.push(cone);
  }

  // exterior meshes hidden while the cockpit view looks out from the driver's seat (the DOM dashboard replaces them)
  A3.carExt = [];
  for (var ci = 0; ci < carG.children.length; ci++) {
    var ch = carG.children[ci];
    if (ch.userData && ch.userData.cone) { continue; }
    if (ch.isMesh || ch.type === 'Group') { A3.carExt.push(ch); }
  }
  scene.add(carG);
  A3.carG = carG; A3.bodyG = bodyG; A3.wheels = wheels;
  A3.carDyn = { r: 0, p: 0 };
  return carG;
}
/* ---------- ROUND 10: the graphite-silver sedan (4.76 x 1.84 x 1.44 m, no logos) ----------
   Lower three-box saloon: long sculpted hood, raked windshield (roof peak 1.44 m), sloped C-pillar into a
   short trunk deck, full-width LED tail bar, slim LED headlamps, 5-spoke machined alloys, clearcoat PBR paint.
   Shares the exact S.car.steer / front-wheel / cockpit steering-wheel sync with the SUV (both read S.car). */
var SED_WB = 2.80;
var SD_HW = [[-2.400, 0.690], [-2.392, 0.760], [-2.372, 0.820], [-2.335, 0.860], [-2.270, 0.882], [-2.160, 0.895], [-2.020, 0.902], [-1.780, 0.905], [-1.440, 0.903], [-1.080, 0.897], [-0.880, 0.895], [0.000, 0.898], [0.450, 0.900], [0.860, 0.904], [1.100, 0.907], [1.360, 0.908], [1.600, 0.904], [1.840, 0.896], [2.040, 0.884], [2.190, 0.866], [2.290, 0.834], [2.360, 0.760]];
var SD_WT = [[-2.400, 0.610], [-2.392, 0.685], [-2.372, 0.750], [-2.335, 0.790], [-2.270, 0.815], [-2.160, 0.832], [-2.020, 0.844], [-1.780, 0.855], [-1.440, 0.862], [-1.080, 0.868], [-0.880, 0.871], [0.000, 0.876], [0.450, 0.877], [0.860, 0.878], [1.100, 0.878], [1.360, 0.876], [1.600, 0.870], [1.840, 0.856], [2.040, 0.834], [2.190, 0.806], [2.290, 0.766], [2.360, 0.700]];
var SD_YB = [[-2.400, 0.33], [-2.360, 0.29], [-2.280, 0.25], [-2.120, 0.225], [-1.900, 0.215], [-0.900, 0.215], [0.900, 0.220], [1.800, 0.230], [2.100, 0.245], [2.260, 0.265], [2.340, 0.31], [2.360, 0.36]];
var SD_YW = [[-2.400, 0.55], [-2.360, 0.57], [-2.280, 0.60], [-2.160, 0.625], [-2.020, 0.645], [-1.780, 0.67], [-1.440, 0.69], [-1.080, 0.71], [-0.880, 0.72], [-0.300, 0.745], [0.450, 0.765], [0.860, 0.78], [1.100, 0.79], [1.360, 0.80], [1.600, 0.805], [1.840, 0.80], [2.040, 0.78], [2.190, 0.74], [2.290, 0.67], [2.360, 0.56]];
var SD_YE = [[-2.400, 0.700], [-2.392, 0.730], [-2.372, 0.755], [-2.335, 0.775], [-2.270, 0.795], [-2.160, 0.812], [-2.020, 0.832], [-1.780, 0.865], [-1.440, 0.898], [-1.080, 0.920], [-0.880, 0.930], [-0.400, 0.940], [0.150, 0.948], [0.700, 0.955], [1.100, 0.965], [1.360, 0.970], [1.520, 0.955], [1.640, 0.942], [1.840, 0.936], [2.040, 0.926], [2.190, 0.900], [2.290, 0.850], [2.360, 0.760]];
var SD_YC = [[-2.400, 0.720], [-2.392, 0.755], [-2.372, 0.782], [-2.335, 0.802], [-2.270, 0.822], [-2.160, 0.840], [-2.020, 0.862], [-1.780, 0.900], [-1.440, 0.940], [-1.080, 0.962], [-0.880, 0.972], [-0.400, 0.982], [0.150, 0.987], [0.700, 0.992], [1.100, 1.000], [1.360, 1.005], [1.520, 0.990], [1.640, 0.978], [1.840, 0.972], [2.040, 0.962], [2.190, 0.935], [2.290, 0.885], [2.360, 0.790]];
var SD_GH_YT = [[-0.920, 0.928], [-0.880, 0.965], [-0.800, 1.030], [-0.680, 1.140], [-0.560, 1.250], [-0.440, 1.340], [-0.330, 1.398], [-0.230, 1.424], [-0.100, 1.437], [0.100, 1.443], [0.300, 1.442], [0.450, 1.432], [0.580, 1.408], [0.720, 1.360], [0.880, 1.290], [1.040, 1.200], [1.200, 1.120], [1.340, 1.062], [1.460, 1.022], [1.560, 0.998], [1.660, 0.984]];
var SD_GH_WT = [[-0.920, 0.800], [-0.880, 0.780], [-0.800, 0.735], [-0.680, 0.695], [-0.560, 0.665], [-0.440, 0.640], [-0.330, 0.624], [-0.230, 0.615], [-0.100, 0.610], [0.100, 0.609], [0.300, 0.609], [0.450, 0.614], [0.580, 0.624], [0.720, 0.642], [0.880, 0.668], [1.040, 0.700], [1.200, 0.735], [1.340, 0.762], [1.460, 0.782], [1.560, 0.796], [1.660, 0.812]];
var SD_GH_WB = [[-0.920, 0.866], [-0.880, 0.864], [-0.800, 0.860], [-0.680, 0.856], [-0.560, 0.853], [-0.440, 0.852], [-0.330, 0.853], [-0.230, 0.855], [-0.100, 0.858], [0.100, 0.862], [0.300, 0.867], [0.450, 0.870], [0.580, 0.872], [0.720, 0.874], [0.880, 0.877], [1.040, 0.879], [1.200, 0.880], [1.340, 0.877], [1.460, 0.872], [1.560, 0.864], [1.660, 0.850]];
var SD_GH_CR = [[-0.920, 0.004], [-0.440, 0.016], [-0.230, 0.024], [0.100, 0.028], [0.450, 0.026], [0.880, 0.020], [1.200, 0.014], [1.660, 0.008]];
function sdArchY(z) {
  var best = -1;
  for (var k = 0; k < 2; k++) {
    var zw = k === 0 ? -1.44 : 1.36, dz = z - zw;
    if (Math.abs(dz) < 0.44) {
      var y = 0.30 + 0.42 * Math.sqrt(Math.max(0, 1 - (dz * dz) / (0.44 * 0.44)));
      if (y > best) { best = y; }
    }
  }
  return best;
}
function sdBodySideX(z, y) {
  var hw = keyAt(z, SD_HW), wt = keyAt(z, SD_WT), yw = keyAt(z, SD_YW), yE = keyAt(z, SD_YE), yb = keyAt(z, SD_YB);
  if (y <= yw) { var t = clamp((y - yb) / Math.max(0.05, yw - yb), 0, 1); return hw * keyAt(t, SIDE_LOW_T); }
  var t2 = clamp((y - yw) / Math.max(0.05, yE - yw), 0, 1);
  var f = keyAt(t2, SIDE_UP_T);
  return (t2 > 0.94) ? (hw * 0.992 + (wt - hw * 0.992) * ((t2 - 0.94) / 0.06) * 0.9) : hw * f;
}
function sdGhSideX(z, y, extra) {
  var yT = keyAt(z, SD_GH_YT), wT = keyAt(z, SD_GH_WT), wB = keyAt(z, SD_GH_WB), yB = keyAt(z, SD_YE) - 0.035;
  var t = clamp((y - yB) / Math.max(0.05, yT - yB), 0, 1);
  return wB + (wT - wB) * t + Math.sin(t * Math.PI) * 0.012 + (extra || 0);
}
function sdRoofYAt(z, x) {
  var yt = keyAt(z, SD_GH_YT), wt = keyAt(z, SD_GH_WT), cr = keyAt(z, SD_GH_CR);
  var f = Math.min(1, Math.abs(x) / wt);
  return yt + cr - cr * Math.pow(f, 1.8);
}

function buildCarSedan(scene) {
  var carG = new THREE.Group();
  carG.rotation.order = 'YXZ';
  var bodyG = new THREE.Group();
  carG.add(bodyG);

  // ---- ROUND 10 sedan materials: graphite-silver metallic clearcoat ----
  var matBody = new THREE.MeshPhysicalMaterial({ color: 0x8794a2, metalness: 0.62, roughness: 0.24, clearcoat: 1.0, clearcoatRoughness: 0.06, envMapIntensity: 1.3 });
  var matGlass = new THREE.MeshPhysicalMaterial({ color: 0x101a24, roughness: 0.05, metalness: 0.10, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.5, transparent: true, opacity: 0.88, depthWrite: false });
  var matTrim = new THREE.MeshStandardMaterial({ color: 0x1b1e22, metalness: 0.08, roughness: 0.72 });
  var matGloss = new THREE.MeshStandardMaterial({ color: 0x0b0c0f, metalness: 0.38, roughness: 0.18, envMapIntensity: 1.2, side: THREE.DoubleSide });
  var matSilver = new THREE.MeshStandardMaterial({ color: 0xd6dbe1, metalness: 0.86, roughness: 0.24, envMapIntensity: 1.3 });
  var matChrome = new THREE.MeshStandardMaterial({ color: 0xc3c9d0, metalness: 0.92, roughness: 0.18, envMapIntensity: 1.2 });
  var matTire = new THREE.MeshStandardMaterial({ map: texSuvTire(), color: 0xffffff, roughness: 0.92, metalness: 0.0 });
  var matLED = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e2, emissiveIntensity: 0.55, roughness: 0.3 });
  var matTail = new THREE.MeshStandardMaterial({ color: 0x3e0709, emissive: 0xe00d0c, emissiveIntensity: 0.42, roughness: 0.26, metalness: 0.1 });
  var matBrake = new THREE.MeshStandardMaterial({ color: 0x3e0709, emissive: 0xff1a12, emissiveIntensity: 0.08, roughness: 0.26, metalness: 0.1 });
  var matReverse = new THREE.MeshStandardMaterial({ color: 0xe8eaee, emissive: 0xffffff, emissiveIntensity: 0.0, roughness: 0.3 });
  var matPlateLamp = new THREE.MeshStandardMaterial({ color: 0xfff2d8, emissive: 0xffe2b0, emissiveIntensity: 0.0, roughness: 0.4 });
  var matGrille = new THREE.MeshStandardMaterial({ map: texSuvGrille(), color: 0x8f949c, roughness: 0.30, metalness: 0.65, envMapIntensity: 1.1 });
  var matPlate = new THREE.MeshStandardMaterial({ map: texSuvPlate(), color: 0xffffff, roughness: 0.55, metalness: 0.05 });
  var matSeam = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.65, metalness: 0.15 });
  var matMirror = new THREE.MeshStandardMaterial({ color: 0x2a3646, roughness: 0.04, metalness: 0.95, envMapIntensity: 1.6 });
  var matInterior = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.95, metalness: 0.0 });
  // round 11: amber turn-signal / hazard lamps (left & right independent)
  var matAmberL = new THREE.MeshStandardMaterial({ color: 0x4a2600, emissive: 0xff6200, emissiveIntensity: 0.02, roughness: 0.30 });
  var matAmberR = new THREE.MeshStandardMaterial({ color: 0x4a2600, emissive: 0xff6200, emissiveIntensity: 0.02, roughness: 0.30 });
  var mats = { body: matBody, glass: matGlass, led: matLED, tail: matTail, brake: matBrake, reverse: matReverse, plateLamp: matPlateLamp, silver: matSilver, trim: matTrim, amberL: matAmberL, amberR: matAmberR };
  A3.sedMats = mats;

  var parts = { paint: [], glass: [], gloss: [], trim: [], silver: [], chrome: [], led: [], tail: [], brake: [], reverse: [], plateLamp: [], seam: [], mirror: [], interior: [], amberL: [], amberR: [] };
  function addPart(bag, geo, m) { parts[bag].push({ geo: geo, m: m || null }); }
  function capRing(gb, ring, zc, dirZ) {
    var mx = 0, my = 0, n = ring.length;
    for (var c = 0; c < n; c++) { mx += ring[c][0]; my += ring[c][1]; }
    mx /= n; my /= n;
    var ci = gb.v(mx, my, zc), base = gb.p.length / 3;
    for (var c2 = 0; c2 < n; c2++) { gb.v(ring[c2][0], ring[c2][1], ring[c2][2]); }
    for (var c3 = 0; c3 < n; c3++) {
      var n3 = (c3 + 1) % n;
      if (dirZ > 0) { gb.i.push(ci, base + c3, base + n3); } else { gb.i.push(ci, base + n3, base + c3); }
    }
  }

  /* ================= 1. BODY SHELL (three-box saloon loft) ================= */
  function bodyRing(z) {
    var hw = keyAt(z, SD_HW), wt = keyAt(z, SD_WT), yw = keyAt(z, SD_YW), yE = keyAt(z, SD_YE), yC = keyAt(z, SD_YC);
    var yb = keyAt(z, SD_YB), ya = sdArchY(z);
    if (ya > yb) { yb = ya; }
    var sideH = Math.max(0.05, yw - yb);
    var half = [];
    half.push([0, yb]);
    half.push([hw * 0.55, yb]);
    half.push([hw * 0.84, yb]);
    half.push([hw * 0.93, yb + sideH * 0.22]);
    half.push([hw * 0.972, yb + sideH * 0.55]);
    half.push([hw * 0.995, yb + sideH * 0.82]);
    half.push([hw, yw]);
    half.push([hw * 0.992, yw + (yE - yw) * 0.50]);
    half.push([wt + 0.012, yE - 0.020]);
    half.push([wt, yE]);
    half.push([wt, yE]);
    half.push([wt * 0.95, yE + 0.012]);
    half.push([wt * 0.72, yC - (yC - yE) * Math.pow(0.72, 2.2)]);
    half.push([wt * 0.36, yC - (yC - yE) * Math.pow(0.36, 2.2)]);
    half.push([0, yC]);
    var ring = [];
    for (var a = 0; a < half.length; a++) { ring.push([half[a][0], half[a][1], z]); }
    for (var b = half.length - 2; b >= 1; b--) { ring.push([-half[b][0], half[b][1], z]); }
    return ring;
  }
  var bodyZs = [-2.400, -2.392, -2.372, -2.335, -2.280, -2.200, -2.050];
  for (var az = 0; az <= 12; az++) { bodyZs.push(-1.44 + 0.44 * Math.cos(az * Math.PI / 12)); }
  bodyZs.push(-0.940, -0.820, -0.600, -0.300, 0.000, 0.300, 0.600, 0.860);
  for (var az2 = 0; az2 <= 12; az2++) { bodyZs.push(1.36 + 0.44 * Math.cos(az2 * Math.PI / 12)); }
  bodyZs.push(1.900, 2.020, 2.100, 2.160, 2.220, 2.280, 2.320, 2.345, 2.360);
  bodyZs.sort(function (q1, q2) { return q1 - q2; });
  var bzU = [];
  for (var bzi = 0; bzi < bodyZs.length; bzi++) { if (!bzU.length || bodyZs[bzi] - bzU[bzU.length - 1] > 0.006) { bzU.push(bodyZs[bzi]); } }
  var stRings = [], gBody = new GBuf();
  for (var bi2 = 0; bi2 < bzU.length; bi2++) { stRings.push(bodyRing(bzU[bi2])); }
  var RING_M = stRings[0].length;
  for (var bj = 0; bj < stRings.length; bj++) { for (var bk = 0; bk < RING_M; bk++) { var bp = stRings[bj][bk]; gBody.v(bp[0], bp[1], bp[2]); } }
  for (var bj2 = 0; bj2 < stRings.length - 1; bj2++) {
    for (var bk2 = 0; bk2 < RING_M; bk2++) {
      var b3 = (bk2 + 1) % RING_M;
      gBody.q(bj2 * RING_M + bk2, bj2 * RING_M + b3, (bj2 + 1) * RING_M + b3, (bj2 + 1) * RING_M + bk2);
    }
  }
  capRing(gBody, stRings[0], bzU[0], -1);
  capRing(gBody, stRings[stRings.length - 1], bzU[bzU.length - 1], 1);
  addPart('paint', gBody.geo());

  /* ================= 2. GREENHOUSE (windshield / roof / rear window / C pillar) ================= */
  var ghZs = [-0.920, -0.880, -0.800, -0.680, -0.560, -0.440, -0.330, -0.230, -0.100, 0.100, 0.300, 0.450, 0.580, 0.720, 0.880, 1.040, 1.200, 1.340, 1.460, 1.560, 1.660];
  function ghRing(z) {
    var yt = keyAt(z, SD_GH_YT), wt = keyAt(z, SD_GH_WT), wb = keyAt(z, SD_GH_WB), cr = keyAt(z, SD_GH_CR);
    var yb = keyAt(z, SD_YE) - 0.035, yc = yt + cr;
    var half = [];
    half.push([0, yb]);
    half.push([wb * 0.55, yb]);
    half.push([wb, yb]);
    half.push([(wb + wt) * 0.5 + 0.012, (yb + yt) * 0.5]);
    half.push([wt, yt]);
    half.push([wt * 0.93, yt + cr * 0.07]);
    half.push([wt * 0.66, yc - cr * Math.pow(0.66, 1.8)]);
    half.push([wt * 0.33, yc - cr * Math.pow(0.33, 1.8)]);
    half.push([0, yc]);
    var ring = [];
    for (var a = 0; a < half.length; a++) { ring.push([half[a][0], half[a][1], z]); }
    for (var b = half.length - 2; b >= 1; b--) { ring.push([-half[b][0], half[b][1], z]); }
    return ring;
  }
  var ghRings = [];
  for (var gi = 0; gi < ghZs.length; gi++) { ghRings.push(ghRing(ghZs[gi])); }
  var GM = ghRings[0].length;   // 16
  var gGlass = new GBuf(), gGhPaint = new GBuf();
  function emitGh(gb) { for (var j = 0; j < ghRings.length; j++) { for (var i = 0; i < GM; i++) { var p = ghRings[j][i]; gb.v(p[0], p[1], p[2]); } } }
  emitGh(gGlass); emitGh(gGhPaint);
  for (var gj = 0; gj < ghRings.length - 1; gj++) {
    var zmid = (ghZs[gj] + ghZs[gj + 1]) * 0.5;
    for (var gk = 0; gk < GM; gk++) {
      var g4 = (gk + 1) % GM;
      var isSide = (gk === 2 || gk === 3 || gk === 12 || gk === 13);
      var isTop = (gk >= 4 && gk <= 11);
      if (!isSide && !isTop) { continue; }
      var gbag;
      if (isSide) { gbag = (zmid < 1.12) ? gGlass : gGhPaint; }                  // side windows | painted C pillar
      else { gbag = (zmid < -0.28 || zmid > 0.48) ? gGlass : gGhPaint; }          // windshield & rear window | painted roof
      gbag.q(gj * GM + gk, gj * GM + g4, (gj + 1) * GM + g4, (gj + 1) * GM + gk);
    }
  }
  addPart('glass', gGlass.geo());
  addPart('paint', gGhPaint.geo());

  /* greenhouse side overlays: A/B pillars, beltline chrome seal */
  function sideBand(bag, sgn, pts, hw, extra) {
    for (var s = 0; s < pts.length - 1; s++) {
      var z0 = pts[s][0], y0 = pts[s][1], z1 = pts[s + 1][0], y1 = pts[s + 1][1];
      var dz = z1 - z0, dy = y1 - y0, ln = Math.hypot(dz, dy) || 1;
      var pz = -dy / ln * hw, py = dz / ln * hw;
      var ax = sgn * sdGhSideX(z0, y0, extra), bx = sgn * sdGhSideX(z1, y1, extra);
      quadFacing(bag, [ax, y0 - py, z0 - pz], [ax, y0 + py, z0 + pz], [bx, y1 + py, z1 + pz], [bx, y1 - py, z1 - pz], sgn, 0, 0);
    }
  }
  var gSidePaint = new GBuf(), gSideGloss = new GBuf(), gSideChrome = new GBuf();
  for (var sgn = -1; sgn <= 1; sgn += 2) {
    // A pillar (body colour) along the raked windshield edge
    sideBand(gSidePaint, sgn, [[-0.875, 0.945], [-0.590, 1.195], [-0.290, 1.418]], 0.040, 0.015);
    // B pillar (gloss black)
    sideBand(gSideGloss, sgn, [[0.252, 0.935], [0.258, 1.170], [0.264, 1.437]], 0.034, 0.016);
    // rear door divider (gloss black)
    sideBand(gSideGloss, sgn, [[1.060, 0.945], [1.064, 1.170], [1.068, 1.330]], 0.020, 0.015);
    // chrome beltline window surround
    sideBand(gSideChrome, sgn, [[-0.885, 0.935], [0.000, 0.953], [0.700, 0.962], [1.120, 0.972], [1.330, 0.962]], 0.012, 0.016);
  }
  addPart('paint', gSidePaint.geo());
  addPart('gloss', gSideGloss.geo());
  addPart('chrome', gSideChrome.geo());

  /* ================= 3. ROOF: shark-fin antenna, high-mount stop lamp, trunk lip ================= */
  var finG = extrudeProfile([[0.720, 1.448], [0.880, 1.420], [0.836, 1.492], [0.790, 1.492]], 0.034, 0.010);
  addPart('gloss', finG, partMatrix(0, 0, 0));
  addPart('brake', new THREE.BoxGeometry(0.30, 0.012, 0.020), partMatrix(0, 1.402, 0.588, -0.52, 0, 0));
  // trunk-lid lip spoiler
  addPart('paint', new THREE.BoxGeometry(1.30, 0.026, 0.13), partMatrix(0, 0.992, 1.690, 0.10, 0, 0));
  addPart('gloss', new THREE.BoxGeometry(1.24, 0.010, 0.10), partMatrix(0, 0.974, 1.700, 0.10, 0, 0));

  /* ================= 4. WHEEL ARCHES, WELL LINERS, ROCKER, SHUT LINES, HANDLES, MIRRORS ================= */
  function xSideAt(y) { return keyAt(y, [[0.24, 0.855], [0.42, 0.888], [0.58, 0.905], [0.70, 0.910], [0.78, 0.903], [0.82, 0.895]]); }
  var archGeos = [];
  for (var ws = -1; ws <= 1; ws += 2) {
    for (var wa = 0; wa < 2; wa++) {
      var zw = wa === 0 ? -1.44 : 1.36;
      var gArch = new GBuf();
      var NF = 16;
      function archPt(phi, rr, xoff) {
        var z = zw + 0.44 * rr * Math.cos(phi), y = 0.30 + 0.42 * rr * Math.sin(phi);
        return [ws * (xSideAt(Math.min(0.82, y)) + xoff), y, z];
      }
      var sec = [[0.985, 0.002], [1.00, 0.022], [1.10, 0.026], [1.165, 0.010]];
      for (var fi = 0; fi <= NF; fi++) {
        var phi = Math.PI * fi / NF;
        for (var sk = 0; sk < sec.length; sk++) { var pt = archPt(phi, sec[sk][0], sec[sk][1]); gArch.v(pt[0], pt[1], pt[2]); }
      }
      var SN = sec.length;
      for (var fi2 = 0; fi2 < NF; fi2++) {
        for (var sk2 = 0; sk2 < SN - 1; sk2++) {
          var qa = fi2 * SN + sk2, qb = fi2 * SN + sk2 + 1, qc = (fi2 + 1) * SN + sk2 + 1, qd = (fi2 + 1) * SN + sk2;
          var mid = Math.PI * (fi2 + 0.5) / NF;
          var nX = ws * 1.0, nY = Math.sin(mid) * 0.9, nZ = Math.cos(mid) * 0.9;
          var A = [gArch.p[qa * 3], gArch.p[qa * 3 + 1], gArch.p[qa * 3 + 2]];
          var B = [gArch.p[qb * 3], gArch.p[qb * 3 + 1], gArch.p[qb * 3 + 2]];
          var C = [gArch.p[qc * 3], gArch.p[qc * 3 + 1], gArch.p[qc * 3 + 2]];
          var D = [gArch.p[qd * 3], gArch.p[qd * 3 + 1], gArch.p[qd * 3 + 2]];
          var ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
          var nx0 = uy * vz - uz * vy, ny0 = uz * vx - ux * vz, nz0 = ux * vy - uy * vx;
          if (nx0 * nX + ny0 * nY + nz0 * nZ >= 0) { gArch.q(qa, qb, qc, qd); } else { gArch.q(qa, qd, qc, qb); }
        }
      }
      archGeos.push(gArch.geo());
      // dark wheel-well liner
      var gWell = new GBuf();
      for (var wi = 0; wi <= 12; wi++) {
        var wp = Math.PI * wi / 12;
        var wz = zw + 0.420 * Math.cos(wp), wy = 0.305 + 0.415 * Math.sin(wp);
        gWell.v(ws * 0.62, wy, wz); gWell.v(ws * 0.905, wy, wz);
      }
      for (var wi2 = 0; wi2 < 12; wi2++) {
        var q1 = wi2 * 2, q2 = q1 + 1, q3 = q1 + 3, q4 = q1 + 2;
        var wm = Math.PI * (wi2 + 0.5) / 12;
        var wA = [gWell.p[q1 * 3], gWell.p[q1 * 3 + 1], gWell.p[q1 * 3 + 2]], wB = [gWell.p[q2 * 3], gWell.p[q2 * 3 + 1], gWell.p[q2 * 3 + 2]];
        var wC = [gWell.p[q3 * 3], gWell.p[q3 * 3 + 1], gWell.p[q3 * 3 + 2]], wD = [gWell.p[q4 * 3], gWell.p[q4 * 3 + 1], gWell.p[q4 * 3 + 2]];
        var wnx = -ws * 0.4, wny = -Math.sin(wm), wnz = -Math.cos(wm);
        var e1x = wB[0] - wA[0], e1y = wB[1] - wA[1], e1z = wB[2] - wA[2], e2x = wD[0] - wA[0], e2y = wD[1] - wA[1], e2z = wD[2] - wA[2];
        var fnx = e1y * e2z - e1z * e2y, fny = e1z * e2x - e1x * e2z, fnz = e1x * e2y - e1y * e2x;
        if (fnx * wnx + fny * wny + fnz * wnz >= 0) { gWell.q(q1, q2, q3, q4); } else { gWell.q(q1, q4, q3, q2); }
      }
      addPart('trim', gWell.geo());
    }
    // rocker sill (dark trim) between the arches
    var gRock = new GBuf();
    var rkZ = [-0.94, -0.45, 0.0, 0.45, 0.86];
    for (var rk = 0; rk < rkZ.length; rk++) {
      var rz = rkZ[rk], rxb = sdBodySideX(rz, 0.30);
      gRock.v(ws * (rxb + 0.010), 0.265, rz); gRock.v(ws * (rxb + 0.022), 0.320, rz); gRock.v(ws * (rxb + 0.016), 0.385, rz); gRock.v(ws * (rxb - 0.006), 0.395, rz);
    }
    for (var rk2 = 0; rk2 < rkZ.length - 1; rk2++) {
      for (var rk3 = 0; rk3 < 3; rk3++) {
        var i0 = rk2 * 4 + rk3, i1 = i0 + 1, i2 = i0 + 5, i3 = i0 + 4;
        var rA = [gRock.p[i0 * 3], gRock.p[i0 * 3 + 1], gRock.p[i0 * 3 + 2]], rB = [gRock.p[i1 * 3], gRock.p[i1 * 3 + 1], gRock.p[i1 * 3 + 2]];
        var rC = [gRock.p[i2 * 3], gRock.p[i2 * 3 + 1], gRock.p[i2 * 3 + 2]], rD = [gRock.p[i3 * 3], gRock.p[i3 * 3 + 1], gRock.p[i3 * 3 + 2]];
        var rnx = ws, rny = rk3 === 0 ? -0.6 : 0.2, rnz = 0;
        var f1x = rB[0] - rA[0], f1y = rB[1] - rA[1], f1z = rB[2] - rA[2], f2x = rD[0] - rA[0], f2y = rD[1] - rA[1], f2z = rD[2] - rA[2];
        var gx = f1y * f2z - f1z * f2y, gy = f1z * f2x - f1x * f2z, gz = f1x * f2y - f1y * f2x;
        if (gx * rnx + gy * rny + gz * rnz >= 0) { gRock.q(i0, i1, i2, i3); } else { gRock.q(i0, i3, i2, i1); }
      }
    }
    addPart('trim', gRock.geo());
  }
  for (var ag = 0; ag < archGeos.length; ag++) { addPart('paint', archGeos[ag]); }

  // door shut lines
  var gSeam = new GBuf();
  function sideSeam(z, y0, y1, w) {
    var N = 5;
    for (var s = 0; s < N; s++) {
      var ya = y0 + (y1 - y0) * s / N, yb = y0 + (y1 - y0) * (s + 1) / N;
      for (var sg = -1; sg <= 1; sg += 2) {
        var xa = sg * (sdBodySideX(z, ya) + 0.0015), xb = sg * (sdBodySideX(z, yb) + 0.0015);
        quadFacing(gSeam, [xa, ya, z - w], [xa, ya, z + w], [xb, yb, z + w], [xb, yb, z - w], sg, 0, 0);
      }
    }
  }
  sideSeam(-0.860, 0.40, 0.930, 0.005);
  sideSeam(0.262, 0.40, 0.935, 0.005);
  sideSeam(1.080, 0.65, 0.945, 0.005);
  addPart('seam', gSeam.geo());
  // shoulder character crease
  for (var cs = -1; cs <= 1; cs += 2) {
    var gCre = new GBuf();
    var creasePts = [[-1.05, 0.72], [-0.40, 0.79], [0.30, 0.82], [0.90, 0.83], [1.20, 0.815]];
    for (var ci = 0; ci < creasePts.length; ci++) {
      var cz = creasePts[ci][0], cy = creasePts[ci][1], cx = sdBodySideX(cz, cy);
      gCre.v(cs * (cx + 0.0005), cy - 0.028, cz); gCre.v(cs * (cx + 0.0115), cy, cz); gCre.v(cs * (cx + 0.0005), cy + 0.028, cz);
    }
    for (var ci2 = 0; ci2 < creasePts.length - 1; ci2++) {
      for (var ci3 = 0; ci3 < 2; ci3++) {
        var k0 = ci2 * 3 + ci3, k1 = k0 + 1, k2 = k0 + 4, k3 = k0 + 3;
        var cA = [gCre.p[k0 * 3], gCre.p[k0 * 3 + 1], gCre.p[k0 * 3 + 2]], cB = [gCre.p[k1 * 3], gCre.p[k1 * 3 + 1], gCre.p[k1 * 3 + 2]];
        var cC = [gCre.p[k2 * 3], gCre.p[k2 * 3 + 1], gCre.p[k2 * 3 + 2]], cD = [gCre.p[k3 * 3], gCre.p[k3 * 3 + 1], gCre.p[k3 * 3 + 2]];
        var cnx = cs, cny = ci3 === 0 ? -0.5 : 0.5, cnz = 0;
        var d1x = cB[0] - cA[0], d1y = cB[1] - cA[1], d1z = cB[2] - cA[2], d2x = cD[0] - cA[0], d2y = cD[1] - cA[1], d2z = cD[2] - cA[2];
        var hx = d1y * d2z - d1z * d2y, hy = d1z * d2x - d1x * d2z, hz = d1x * d2y - d1y * d2x;
        if (hx * cnx + hy * cny + hz * cnz >= 0) { gCre.q(k0, k1, k2, k3); } else { gCre.q(k0, k3, k2, k1); }
      }
    }
    addPart('paint', gCre.geo());
  }
  for (var hs = -1; hs <= 1; hs += 2) {
    // flush door handles with dark recess
    for (var hd = 0; hd < 2; hd++) {
      var hz = hd === 0 ? -0.02 : 0.62, hy = 0.862;
      var hx2 = sdBodySideX(hz, hy);
      addPart('paint', new THREE.BoxGeometry(0.018, 0.028, 0.175), partMatrix(hs * (hx2 + 0.006), hy, hz));
      parts.seam.push({ geo: new THREE.BoxGeometry(0.012, 0.044, 0.205), m: partMatrix(hs * (hx2 + 0.001), hy, hz) });
    }
    // door mirrors: body-colour housing + dark arm + glass + indicator
    var mirShape = [[-0.845, 0.952], [-0.840, 1.000], [-0.810, 1.026], [-0.730, 1.024], [-0.695, 0.996], [-0.702, 0.966], [-0.760, 0.946], [-0.825, 0.944]];
    var mirG = extrudeProfile(mirShape, 0.158, 0.014);
    addPart('paint', mirG, partMatrix(hs * 0.992, 0, 0));
    addPart('gloss', new THREE.BoxGeometry(0.070, 0.034, 0.080), partMatrix(hs * 0.915, 0.965, -0.800));
    parts.mirror.push({ geo: new THREE.BoxGeometry(0.135, 0.072, 0.012), m: partMatrix(hs * 0.992, 0.994, -0.702) });
    addPart('led', new THREE.BoxGeometry(0.085, 0.009, 0.008), partMatrix(hs * 0.992, 0.958, -0.842));
  }
  // wipers on the cowl
  addPart('gloss', new THREE.BoxGeometry(0.46, 0.014, 0.020), partMatrix(-0.26, 0.950, -0.845, 0, 0.10, 0.02));
  addPart('gloss', new THREE.BoxGeometry(0.42, 0.014, 0.020), partMatrix(0.24, 0.952, -0.840, 0, 0.08, 0.02));

  /* ================= 5. FRONT FASCIA (slim LED headlamps, parametric grille, lower intake) ================= */
  // continuous dark mask band across the nose
  addPart('gloss', new THREE.BoxGeometry(1.50, 0.095, 0.030), partMatrix(0, 0.738, -2.392));
  // parametric jewel grille (textured plane) on the centre
  var grilleMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.115), matGrille);
  grilleMesh.position.set(0, 0.664, -2.410); grilleMesh.rotation.y = Math.PI; bodyG.add(grilleMesh);
  for (var fs = -1; fs <= 1; fs += 2) {
    // slim LED signature strip (headlamp) rising toward the fender
    addPart('led', new THREE.BoxGeometry(0.30, 0.030, 0.016), partMatrix(fs * 0.555, 0.756, -2.404, 0, 0, fs * 0.05));
    addPart('led', new THREE.BoxGeometry(0.15, 0.020, 0.016), partMatrix(fs * 0.500, 0.708, -2.404));
    // bumper corner vent
    addPart('gloss', new THREE.BoxGeometry(0.11, 0.12, 0.020), partMatrix(fs * 0.66, 0.475, -2.386, 0, 0, fs * 0.10));
    // round 11: amber indicator block outboard of the LED headlamp
    addPart(fs < 0 ? 'amberL' : 'amberR', new THREE.BoxGeometry(0.085, 0.036, 0.018), partMatrix(fs * 0.740, 0.756, -2.398, 0, 0, fs * 0.05));
  }
  // lower intake + silver chin
  addPart('gloss', new THREE.BoxGeometry(0.90, 0.10, 0.024), partMatrix(0, 0.405, -2.392));
  addPart('trim', new THREE.BoxGeometry(0.84, 0.014, 0.028), partMatrix(0, 0.430, -2.395));
  addPart('silver', new THREE.BoxGeometry(0.98, 0.040, 0.030), partMatrix(0, 0.300, -2.388));
  // front plate
  addPart('trim', new THREE.BoxGeometry(0.560, 0.150, 0.020), partMatrix(0, 0.548, -2.402));
  var plateF = new THREE.Mesh(new THREE.PlaneGeometry(0.520, 0.115), matPlate);
  plateF.position.set(0, 0.548, -2.416); plateF.rotation.y = Math.PI; bodyG.add(plateF);

  /* ================= 6. REAR FASCIA (full-width LED tail bar, trunk garnishes, plate) ================= */
  // full-width LED tail lamp bar + outer clusters
  addPart('tail', new THREE.BoxGeometry(1.34, 0.042, 0.020), partMatrix(0, 0.888, 2.362));
  for (var ts = -1; ts <= 1; ts += 2) {
    addPart('tail', new THREE.BoxGeometry(0.155, 0.100, 0.020), partMatrix(ts * 0.625, 0.888, 2.362));
    addPart('brake', new THREE.BoxGeometry(0.090, 0.060, 0.014), partMatrix(ts * 0.635, 0.888, 2.368));
    addPart('reverse', new THREE.BoxGeometry(0.110, 0.026, 0.012), partMatrix(ts * 0.555, 0.826, 2.366));
    addPart('tail', new THREE.BoxGeometry(0.150, 0.020, 0.012), partMatrix(ts * 0.590, 0.420, 2.330, 0, ts * 0.22, 0));
    // round 11: amber turn-signal strip on the top edge of each outer tail cluster
    addPart(ts < 0 ? 'amberL' : 'amberR', new THREE.BoxGeometry(0.130, 0.024, 0.016), partMatrix(ts * 0.625, 0.928, 2.366));
  }
  // trunk garnish strips + chrome line
  addPart('gloss', new THREE.BoxGeometry(0.88, 0.022, 0.016), partMatrix(0, 0.842, 2.362));
  addPart('chrome', new THREE.BoxGeometry(0.92, 0.014, 0.014), partMatrix(0, 0.800, 2.362));
  // rear plate + lamps
  addPart('trim', new THREE.BoxGeometry(0.560, 0.150, 0.018), partMatrix(0, 0.628, 2.360));
  var plateR = new THREE.Mesh(new THREE.PlaneGeometry(0.520, 0.115), matPlate);
  plateR.position.set(0, 0.628, 2.372); bodyG.add(plateR);
  addPart('plateLamp', new THREE.BoxGeometry(0.050, 0.012, 0.012), partMatrix(-0.17, 0.708, 2.364));
  addPart('plateLamp', new THREE.BoxGeometry(0.050, 0.012, 0.012), partMatrix(0.17, 0.708, 2.364));
  // lower bumper diffuser + twin exhaust tips
  addPart('trim', new THREE.BoxGeometry(1.20, 0.070, 0.040), partMatrix(0, 0.300, 2.335));
  addPart('silver', new THREE.BoxGeometry(0.72, 0.050, 0.035), partMatrix(0, 0.352, 2.350));
  var tipG = new THREE.CylinderGeometry(0.034, 0.038, 0.09, 10); tipG.rotateX(Math.PI / 2);
  addPart('chrome', tipG, partMatrix(-0.480, 0.310, 2.352, 0, 0, 0, 1.3, 0.72, 1));
  addPart('chrome', tipG, partMatrix(0.480, 0.310, 2.352, 0, 0, 0, 1.3, 0.72, 1));

  /* ================= 7. INTERIOR SILHOUETTE ================= */
  addPart('interior', new THREE.BoxGeometry(1.44, 0.07, 0.42), partMatrix(0, 0.945, -0.70, 0.10, 0, 0));
  addPart('interior', new THREE.BoxGeometry(1.26, 0.05, 0.26), partMatrix(0, 1.010, 1.30));
  var ringSW = new THREE.TorusGeometry(0.150, 0.018, 6, 16); ringSW.rotateX(1.05);
  addPart('interior', ringSW, partMatrix(-0.345, 1.020, -0.560));
  for (var si = 0; si < 2; si++) {
    var sx = si === 0 ? -0.36 : 0.36;
    addPart('interior', new THREE.BoxGeometry(0.42, 0.38, 0.10), partMatrix(sx, 1.070, -0.05, 0.20, 0, 0));
    addPart('interior', new THREE.BoxGeometry(0.20, 0.12, 0.09), partMatrix(sx, 1.265, 0.02, 0.12, 0, 0));
    addPart('interior', new THREE.BoxGeometry(0.20, 0.11, 0.08), partMatrix(si === 0 ? -0.42 : 0.42, 1.235, 0.78, -0.10, 0, 0));
  }
  addPart('interior', new THREE.BoxGeometry(1.16, 0.36, 0.10), partMatrix(0, 1.045, 0.80, -0.10, 0, 0));

  /* ================= 8. WHEELS: 17-inch two-tone 5-spoke alloys (0.92 scale of the SUV wheel set) ================= */
  var tirePts = [];
  var tireProf = [[0.242, -0.112], [0.285, -0.121], [0.332, -0.117], [0.352, -0.098], [0.358, -0.060], [0.360, 0.0], [0.358, 0.060], [0.352, 0.098], [0.332, 0.117], [0.285, 0.121], [0.242, 0.112]];
  for (var tp = 0; tp < tireProf.length; tp++) { tirePts.push(new THREE.Vector2(tireProf[tp][0], tireProf[tp][1])); }
  var tireG = new THREE.LatheGeometry(tirePts, 26);
  tireG.rotateZ(-Math.PI / 2);
  var matWheelDark = new THREE.MeshStandardMaterial({ color: 0x1b1d21, metalness: 0.45, roughness: 0.48, side: THREE.DoubleSide });
  var matWheelSilver = new THREE.MeshStandardMaterial({ color: 0xd7dce2, metalness: 0.88, roughness: 0.20, envMapIntensity: 1.3 });
  var barrelG = new THREE.CylinderGeometry(0.234, 0.234, 0.19, 24, 1, true); barrelG.rotateZ(-Math.PI / 2);
  var backDiscG = new THREE.CircleGeometry(0.236, 20); backDiscG.rotateY(Math.PI / 2);
  var hubCapG = new THREE.CylinderGeometry(0.034, 0.034, 0.03, 12); hubCapG.rotateZ(-Math.PI / 2);
  var lugG = new THREE.CylinderGeometry(0.011, 0.011, 0.022, 6); lugG.rotateZ(-Math.PI / 2);
  var calG = new THREE.BoxGeometry(0.055, 0.10, 0.15);
  var darkParts = [];
  darkParts.push({ geo: barrelG, m: partMatrix(0.006, 0, 0) });
  darkParts.push({ geo: backDiscG, m: partMatrix(0.006, 0, 0) });
  darkParts.push({ geo: hubCapG, m: partMatrix(0.112, 0, 0) });
  for (var lg = 0; lg < 5; lg++) {
    var la = lg * Math.PI * 2 / 5 + 0.3;
    darkParts.push({ geo: lugG, m: partMatrix(0.108, Math.cos(la) * 0.085, Math.sin(la) * 0.085) });
  }
  darkParts.push({ geo: calG, m: partMatrix(0.010, 0.115, -0.115, 0.74, 0, 0) });
  var lipG = new THREE.TorusGeometry(0.227, 0.016, 6, 26); lipG.rotateY(Math.PI / 2);
  var spokeShape = new THREE.Shape();
  spokeShape.moveTo(0.050, -0.030); spokeShape.lineTo(0.050, 0.028); spokeShape.lineTo(0.232, 0.090); spokeShape.lineTo(0.232, 0.026);
  spokeShape.lineTo(0.150, -0.004); spokeShape.lineTo(0.150, -0.022); spokeShape.closePath();
  var spokeG = new THREE.ExtrudeGeometry(spokeShape, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 1, steps: 1, curveSegments: 1 });
  spokeG.translate(0, 0, -0.011);
  spokeG.rotateY(Math.PI / 2);
  var hubG = new THREE.CylinderGeometry(0.064, 0.070, 0.045, 16); hubG.rotateZ(-Math.PI / 2);
  var rimRingG = new THREE.CylinderGeometry(0.088, 0.088, 0.012, 16); rimRingG.rotateZ(-Math.PI / 2);
  var brakeG = new THREE.CylinderGeometry(0.188, 0.188, 0.014, 22); brakeG.rotateZ(-Math.PI / 2);
  var silverParts = [];
  silverParts.push({ geo: lipG, m: partMatrix(0.106, 0, 0) });
  for (var ksp = 0; ksp < 5; ksp++) { silverParts.push({ geo: spokeG, m: partMatrix(0.094, 0, 0, ksp * Math.PI * 2 / 5, 0, 0) }); }
  silverParts.push({ geo: hubG, m: partMatrix(0.086, 0, 0) });
  silverParts.push({ geo: rimRingG, m: partMatrix(0.112, 0, 0) });
  silverParts.push({ geo: brakeG, m: partMatrix(0.020, 0, 0) });
  var silverWheelG = mergeParts(silverParts);
  var darkWheelG = mergeParts(darkParts);
  var wheels = [];
  var WSED = 0.92;
  function addWheel(x, z, steer, side) {
    var pivot = new THREE.Group(); pivot.position.set(x, 0.36 * WSED, z);
    var spin = new THREE.Group(); pivot.add(spin);
    var orient = new THREE.Group(); orient.rotation.y = side < 0 ? Math.PI : 0; orient.scale.set(WSED, WSED, WSED); spin.add(orient);
    var tire = new THREE.Mesh(tireG, matTire); tire.castShadow = true; orient.add(tire);
    orient.add(new THREE.Mesh(silverWheelG, matWheelSilver));
    orient.add(new THREE.Mesh(darkWheelG, matWheelDark));
    carG.add(pivot);
    wheels.push({ pivot: pivot, spin: spin, steer: steer });
  }
  addWheel(-0.805, -1.44, true, -1); addWheel(0.805, -1.44, true, 1);
  addWheel(-0.805, 1.36, false, -1); addWheel(0.805, 1.36, false, 1);

  /* ================= 9. CONTACT SHADOW DECAL ================= */
  var shadowMat = new THREE.MeshBasicMaterial({ map: texSuvShadow(), transparent: true, opacity: 0.95, depthWrite: false, color: 0xffffff });
  var shadowMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 5.30), shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.set(0, 0.105, 0.0);
  shadowMesh.renderOrder = 2;
  carG.add(shadowMesh);

  /* ================= 10. MERGE BY MATERIAL ================= */
  var matFor = { paint: matBody, glass: matGlass, gloss: matGloss, trim: matTrim, silver: matSilver, chrome: matChrome, led: matLED, tail: matTail, brake: matBrake, reverse: matReverse, plateLamp: matPlateLamp, seam: matSeam, mirror: matMirror, interior: matInterior, amberL: matAmberL, amberR: matAmberR };
  var castBags = { paint: 1, glass: 0, trim: 1, gloss: 0, silver: 1, chrome: 0, led: 0, tail: 0, brake: 0, reverse: 0, plateLamp: 0, seam: 0, mirror: 0, interior: 0, amberL: 0, amberR: 0 };
  for (var bagKey in parts) {
    if (!parts[bagKey].length) { continue; }
    var merged = new THREE.Mesh(mergeParts(parts[bagKey]), matFor[bagKey]);
    merged.castShadow = !!castBags[bagKey];
    merged.receiveShadow = false;
    bodyG.add(merged);
  }

  /* ================= 11. HEADLIGHT SPOTLIGHTS + GLOW SPRITES + VOLUMETRIC CONES ================= */
  var headSpots = [], headGlow = [], cones = [];
  var coneTex = texCone();
  for (var hs2 = -1; hs2 <= 1; hs2 += 2) {
    var sl = new THREE.SpotLight(0xfff0d0, 0, 60, 0.40, 0.9, 1.5);
    sl.position.set(hs2 * 0.58, 0.745, -2.34);
    sl.target.position.set(hs2 * 0.8, 0.0, -24);
    carG.add(sl); carG.add(sl.target);
    headSpots.push(sl);
    var gm = new THREE.SpriteMaterial({ map: texGlow(), color: 0xfff2cc, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7, fog: false });
    gm.toneMapped = false;
    var gs = new THREE.Sprite(gm); gs.position.set(hs2 * 0.60, 0.752, -2.425); gs.scale.set(0.36, 0.20, 1); gs.visible = false;
    carG.add(gs); headGlow.push(gs);
    var cg = new THREE.ConeGeometry(2.5, 14, 16, 1, true);
    cg.translate(0, -7, 0); cg.rotateX(Math.PI / 2);
    var cm = makeHeadConeMaterial();
    var cone = new THREE.Mesh(cg, cm);
    cone.position.set(hs2 * 0.57, 0.745, -2.35);
    cone.rotation.x = -0.045;
    cone.visible = false; cone.renderOrder = 15; cone.userData.cone = true; cone.castShadow = false;
    carG.add(cone); cones.push(cone);
  }
  var ext = [];
  for (var ci = 0; ci < carG.children.length; ci++) {
    var ch = carG.children[ci];
    if (ch.userData && ch.userData.cone) { continue; }
    if (ch.isMesh || ch.type === 'Group') { ext.push(ch); }
  }
  carG.visible = false;
  scene.add(carG);
  A3.sedG = carG;
  return { G: carG, bodyG: bodyG, wheels: wheels, ext: ext, mats: mats, headSpots: headSpots, headGlow: headGlow, cones: cones };
}
function applyCarType(type, save) {
  S.carType = type === 'sedan' ? 'sedan' : 'suv';
  if (save) { lsSet('onyang3d_car', S.carType); }
  var C = A3.cars;
  if (!C) { if (typeof syncUI === 'function') { syncUI(); } return; }
  for (var k in C) { if (C[k] && C[k].G) { C[k].G.visible = (k === S.carType); } }
  var a = C[S.carType];
  A3.carG = a.G; A3.bodyG = a.bodyG; A3.wheels = a.wheels; A3.carExt = a.ext; A3.carMats = a.mats;
  A3.headSpots = a.headSpots; A3.headGlow = a.headGlow; A3.cones = a.cones;
  if (a.G && RND.rearCam) { a.G.add(RND.rearCam); a.G.add(RND.sideCam); a.G.add(RND.rearTgt); a.G.add(RND.sideTgt); }
  if (RND.ready && typeof applySky === 'function') { applySky(); }
  if (typeof syncUI === 'function') { syncUI(); }
}
function toggleCarType() { applyCarType(S.carType === 'sedan' ? 'suv' : 'sedan', true); }
function buildPlayerCar(scene) {
  buildCarSUV(scene);
  var suv = { G: A3.carG, bodyG: A3.bodyG, wheels: A3.wheels, ext: A3.carExt, mats: A3.carMats, headSpots: A3.headSpots, headGlow: A3.headGlow, cones: A3.cones };
  var sed = buildCarSedan(scene);
  A3.cars = { suv: suv, sedan: sed };
  A3.carDyn = { r: 0, p: 0 };
  applyCarType(S.carType || 'suv', false);
  return A3.carG;
}
function updatePlayerCarVisual(dt) {
  var c = S.car;
  A3.carG.position.set(c.x, c.carY || 0, -c.y);   // round 9/10: rides the overpass ramps + the real terrain height (carY = TER + overpass)
  A3.carG.rotation.order = 'YXZ';
  A3.carG.rotation.y = -c.a;
  A3.carG.rotation.x = c.slopePitch || 0;         // round 10: the body pitches along the road grade (nose up uphill, nose down downhill)
  // wheels: roll and steer (front wheels turn with the same smoothed c.steer that drives the physics — works for both SUV and sedan)
  var roll = -(c.v * dt) / 0.36;
  for (var i = 0; i < A3.wheels.length; i++) {
    var w = A3.wheels[i];
    w.spin.rotation.x += roll;
    if (w.steer) { w.pivot.rotation.y = -c.steer; }
  }
  // round 8: suspension lean on the body group only (hitbox/physics untouched)
  // roll outward in a corner from lateral acceleration; pitch = nose lift on throttle, dip on braking
  // round 11: weight transfer now uses the real lateral acceleration (yawRate*v + lateral velocity kick) and a slightly softer,
  // slower spring; the camera cabin (cockpit / hood) gets its own decoupled, softer nod/sway + vertical bump spring.
  var dyn = A3.carDyn || (A3.carDyn = { r: 0, p: 0 });
  var latAcc = (c.latAcc !== undefined ? c.latAcc : (c.v * c.v) * Math.tan(c.steer || 0) / 2.78) + (c.vl || 0) * 1.2;
  var tRoll = clamp(latAcc * 0.0082, -0.058, 0.058);
  var tPitch = clamp((c.accel || 0) * 0.0058, -0.032, 0.023);
  var k = (dt > 0) ? (1 - Math.exp(-dt * 6.5)) : 0;
  dyn.r += (tRoll - dyn.r) * k;
  dyn.p += (tPitch - dyn.p) * k;
  if (A3.bodyG) { A3.bodyG.rotation.z = dyn.r; A3.bodyG.rotation.x = dyn.p; }
  var cab = A3.cabinDyn || (A3.cabinDyn = { p: 0, r: 0, y: 0, vy: 0, pr: 0, rr: 0 });
  var dtc = dt > 0 ? dt : 0.016;
  var kc = 1 - Math.exp(-dtc * 3.2);
  cab.pr = clamp((c.accel || 0) * 0.011, -0.050, 0.034);      // braking: camera nods forward-down; throttle: settles back
  cab.rr = clamp(latAcc * 0.0068, -0.040, 0.040);
  cab.p += (cab.pr - cab.p) * kc;
  cab.r += (cab.rr - cab.r) * kc;
  if (dt > 0) {
    if (S.cabinKick > 0.001) { cab.vy += S.cabinKick * 0.55; S.cabinKick = 0; }
    cab.vy += (-90 * cab.y - 11 * cab.vy) * dtc;
    cab.y = clamp(cab.y + cab.vy * dtc, -0.06, 0.06);
  }
  // lamps: tail / brake / reverse / plate follow the time phase + the live brake state; amber = blinkers / hazards
  if (A3.carMats) {
    var ph = S.night ? 2 : (S.dusk ? 1 : 0);
    var kk = S.keys || {};
    var braking = !!(kk.ArrowDown || kk.KeyS || kk.Space) || (Math.abs(c.v) < 0.15 && S.state === 'drive');
    if (A3.carMats.tail) { A3.carMats.tail.emissiveIntensity = (ph === 2 ? 2.1 : (ph === 1 ? 1.5 : 0.55)) * (braking ? 2.0 : 1.0); }
    if (A3.carMats.brake) { A3.carMats.brake.emissiveIntensity = braking ? (ph === 2 ? 3.2 : (ph === 1 ? 2.6 : 1.6)) : (ph === 2 ? 0.22 : 0.10); }
    if (A3.carMats.reverse) { A3.carMats.reverse.emissiveIntensity = c.v < -0.3 ? 2.4 : 0.0; }
    if (A3.carMats.plateLamp) { A3.carMats.plateLamp.emissiveIntensity = ph === 2 ? 1.4 : (ph === 1 ? 0.9 : 0.0); }
    var ambOn = S.blinkOn && (S.sigL || S.sigR || S.haz);
    if (A3.carMats.amberL) { A3.carMats.amberL.emissiveIntensity = (ambOn && (S.sigL || S.haz)) ? (ph === 2 ? 3.4 : 2.6) : 0.02; }
    if (A3.carMats.amberR) { A3.carMats.amberR.emissiveIntensity = (ambOn && (S.sigR || S.haz)) ? (ph === 2 ? 3.4 : 2.6) : 0.02; }
  }
  // steering diagnostics for tests / reports (round 13: wheelDeg is the real gear-ratio steering wheel angle)
  A3.steerDiag = { steer: c.steer, steerMax: c.steerMax || 0.55, yawRate: c.yawRate || 0, camLag: (function () { var d = c.a - S.camYaw; while (d > Math.PI) { d -= 2 * Math.PI; } while (d < -Math.PI) { d += 2 * Math.PI; } return d; })(), roll: dyn.r, pitch: dyn.p, slopePitch: c.slopePitch || 0, slopeSin: c.slopeSin || 0, carType: S.carType || 'suv',
    wheelDeg: (c.steerWheelDeg !== undefined ? c.steerWheelDeg : clamp((c.steer || 0) / (c.steerMax || 0.55), -1, 1) * 110), wheelAngleDeg: c.wheelAngleDeg || 0, steeringWheelDeg: c.steerWheelDeg || 0, steerRatio: c.steerRatio || STEER_RATIO,
    frontWheelRotY: (function () { var w = null; for (var i = 0; i < A3.wheels.length; i++) { if (A3.wheels[i].steer) { w = A3.wheels[i]; break; } } return w ? w.pivot.rotation.y : null; })() };
}


function taperBoxGeo(g, kx, kz) {
  // squeeze the top face of a box (car greenhouse / body shoulders): tumblehome for traffic & parked cars
  var p = g.attributes.position;
  for (var i = 0; i < p.count; i++) {
    if (p.getY(i) > 0) { p.setX(i, p.getX(i) * kx); p.setZ(i, p.getZ(i) * kz); }
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/* ---------- traffic (round 9 SOLO DRIVE: no other cars are spawned; buildTraffic leaves A3.traf null) ---------- */
function buildTraffic(scene) {
  var n = traffic.length;
  if (!n) { A3.traf = null; return; }
  var underG = new THREE.BoxGeometry(1.62, 0.26, 3.9);
  var bodyG = extrudeProfile([[-2.16, 0.30], [-2.20, 0.52], [-2.16, 0.70], [-2.06, 0.82], [-1.50, 0.90], [-0.50, 0.94], [1.30, 0.94], [1.90, 0.91], [2.12, 0.82], [2.20, 0.66], [2.20, 0.46], [2.12, 0.31], [1.86, 0.22], [-1.86, 0.22]], 1.80, 0.05);
  taperX(bodyG, 0.80, 0.94, 0.06);
  var cabG = extrudeProfile([[-0.99, 0.90], [-0.52, 1.32], [-0.30, 1.39], [0.78, 1.40], [1.02, 1.35], [1.60, 0.92]], 1.52, 0.04);
  taperX(cabG, 0.90, 1.40, 0.22);
  var roofG = new THREE.BoxGeometry(1.14, 0.06, 1.62); roofG.translate(0, 1.415, 0.26);
  var wheelG = new THREE.CylinderGeometry(0.33, 0.33, 0.21, 12); wheelG.rotateZ(Math.PI / 2);
  var hubG = new THREE.CylinderGeometry(0.16, 0.16, 0.215, 10); hubG.rotateZ(Math.PI / 2);
  var lightBarG = new THREE.BoxGeometry(0.46, 0.075, 0.05);
  var under = new THREE.InstancedMesh(underG, new THREE.MeshLambertMaterial({ color: 0x17181b }), n);
  var body = new THREE.InstancedMesh(bodyG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.35, envMapIntensity: 0.95 }), n);
  var cab = new THREE.InstancedMesh(cabG, new THREE.MeshStandardMaterial({ color: 0x5a6a7c, roughness: 0.07, metalness: 0.88, envMapIntensity: 1.4 }), n);
  var roofT = new THREE.InstancedMesh(roofG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.3, envMapIntensity: 0.85 }), n);
  var wheels = new THREE.InstancedMesh(wheelG, new THREE.MeshLambertMaterial({ color: 0x16171a }), n * 4);
  var hubs = new THREE.InstancedMesh(hubG, new THREE.MeshStandardMaterial({ color: 0xb9bec5, roughness: 0.3, metalness: 0.8 }), n * 4);
  var tails = new THREE.InstancedMesh(lightBarG, new THREE.MeshBasicMaterial({ color: 0xff2d20 }), n * 2);
  var heads = new THREE.InstancedMesh(lightBarG, new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.25, metalness: 0.2, emissive: 0xfff2d8, emissiveIntensity: 0.25 }), n * 2);
  var handleG = new THREE.BoxGeometry(0.025, 0.03, 0.15);
  var handles = new THREE.InstancedMesh(handleG, new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.3, metalness: 0.8 }), n * 2);
  body.castShadow = true; cab.castShadow = true; roofT.castShadow = true;
  var col = new THREE.Color();
  for (var i = 0; i < n; i++) {
    col.set(CARC[traffic[i].c % CARC.length]);
    body.setColorAt(i, col); roofT.setColorAt(i, col);
  }
  if (body.instanceColor) { body.instanceColor.needsUpdate = true; }
  if (roofT.instanceColor) { roofT.instanceColor.needsUpdate = true; }
  under.layers.enable(2); body.layers.enable(2); cab.layers.enable(2); tails.layers.enable(2); roofT.layers.enable(2); wheels.layers.enable(2); hubs.layers.enable(2); heads.layers.enable(2); handles.layers.enable(2);
  scene.add(under); scene.add(body); scene.add(cab); scene.add(roofT); scene.add(wheels); scene.add(hubs); scene.add(tails); scene.add(heads); scene.add(handles);
  A3.traf = { under: under, body: body, cab: cab, roofT: roofT, tails: tails, heads: heads, wheels: wheels, hubs: hubs, handles: handles, n: n };
  updateTrafficVisual(true);
}
var _tm = null, _tq = null, _tp = null, _ts = null, _ty = null, _tq2 = null, _te = null;   // THREE objects created lazily (headless logic tests load this file without three.js)
function updateTrafficVisual(now) {
  var T = A3.traf; if (!T) { return; }
  if (!_tm) { _tm = new THREE.Matrix4(); _tq = new THREE.Quaternion(); _tq2 = new THREE.Quaternion(); _tp = new THREE.Vector3(); _ts = new THREE.Vector3(1, 1, 1); _ty = new THREE.Vector3(0, 1, 0); _te = new THREE.Vector3(1, 0, 0); }
  for (var i = 0; i < T.n; i++) {
    var tc = traffic[i];
    var sn = Math.sin(tc.a), cs2 = Math.cos(tc.a);
    _tq.setFromAxisAngle(_ty, -tc.a);
    // under
    _tp.set(tc.x, 0.20, -tc.y); _tm.compose(_tp, _tq, _ts); T.under.setMatrixAt(i, _tm);
    // body (extruded, centred on origin)
    _tp.set(tc.x, 0.0, -tc.y); _tm.compose(_tp, _tq, _ts); T.body.setMatrixAt(i, _tm);
    // cabin + roof (local +Z = rear): world offset = (lx cos a - lz sin a, ly, -y + lx sin a + lz cos a)
    _tp.set(tc.x, 0.0, -tc.y); _tm.compose(_tp, _tq, _ts); T.cab.setMatrixAt(i, _tm); T.roofT.setMatrixAt(i, _tm);
    // wheels (4 per car) with rolling spin
    var roll = tc.s / 0.33;
    for (var w = 0; w < 4; w++) {
      var lx = (w % 2 === 0 ? -0.80 : 0.80), lz = (w < 2 ? -1.38 : 1.32);
      var wx2 = tc.x + lx * cs2 - lz * sn;
      var wz2 = -tc.y + lx * sn + lz * cs2;
      _tp.set(wx2, 0.33, wz2);
      _tq2.setFromAxisAngle(_te, -roll);
      _tq2.premultiply(_tq);
      _tm.compose(_tp, _tq2, _ts);
      T.wheels.setMatrixAt(i * 4 + w, _tm);
      T.hubs.setMatrixAt(i * 4 + w, _tm);
    }
    // door handles on both flanks (2 per car: left / right near the B-pillar)
    for (var hd2 = -1; hd2 <= 1; hd2 += 2) {
      var hlx = hd2 * 0.865, hlz = 0.10;
      _tp.set(tc.x + hlx * cs2 - hlz * sn, 0.84, -tc.y + hlx * sn + hlz * cs2); _tm.compose(_tp, _tq, _ts);
      T.handles.setMatrixAt(i * 2 + (hd2 > 0 ? 1 : 0), _tm);
    }
    // lamps: local rear = +Z (tails), local front = -Z (headlights)
    for (var s = -1; s <= 1; s += 2) {
      var lx2 = s * 0.58, lz2 = 2.17;
      var wx = tc.x + lx2 * cs2 - lz2 * sn;
      var wz = -tc.y + lx2 * sn + lz2 * cs2;
      _tp.set(wx, 0.80, wz); _tm.compose(_tp, _tq, _ts); T.tails.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), _tm);
      var fx = tc.x + lx2 * cs2 + lz2 * sn;
      var fz = -tc.y + lx2 * sn - lz2 * cs2;
      _tp.set(fx, 0.74, fz); _tm.compose(_tp, _tq, _ts); T.heads.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), _tm);
    }
  }
  T.under.instanceMatrix.needsUpdate = true; T.body.instanceMatrix.needsUpdate = true; T.cab.instanceMatrix.needsUpdate = true; T.roofT.instanceMatrix.needsUpdate = true; T.tails.instanceMatrix.needsUpdate = true; T.heads.instanceMatrix.needsUpdate = true; T.wheels.instanceMatrix.needsUpdate = true; T.hubs.instanceMatrix.needsUpdate = true; T.handles.instanceMatrix.needsUpdate = true;
}

/* ---------- parked cars along side streets: ONE InstancedMesh of a merged low-poly car (40 tris: body 14, glass cabin 10, wheels 8, lamps 8) ---------- */
function buildParked(scene) {
  var n = parked.length; if (!n) { return; }
  var pos = [], nrm = [], colA = [];
  function pushTri(a, b, c, col) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    var l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    nrm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    colA.push(col[0], col[1], col[2], col[0], col[1], col[2], col[0], col[1], col[2]);
  }
  function pushQuad(a, b, c, d, col, hint) {
    if (hint) {
      var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { var tb = b; b = d; d = tb; }
    }
    pushTri(a, b, c, col); pushTri(a, c, d, col);
  }
  // box with different half-width/half-length at bottom and top (tumblehome): emits 4 sides + optional top/bottom
  function frustum(zF0, zR0, w0, y0, zF1, zR1, w1, y1, col, topCol, bottomCol) {
    var b0 = [[-w0, y0, zF0], [w0, y0, zF0], [w0, y0, zR0], [-w0, y0, zR0]];
    var t0 = [[-w1, y1, zF1], [w1, y1, zF1], [w1, y1, zR1], [-w1, y1, zR1]];
    pushQuad(b0[0], b0[1], t0[1], t0[0], col, [0, 0, -1]);   // front (-z)
    pushQuad(b0[1], b0[2], t0[2], t0[1], col, [1, 0, 0]);    // right (+x)
    pushQuad(b0[2], b0[3], t0[3], t0[2], col, [0, 0, 1]);    // rear (+z)
    pushQuad(b0[3], b0[0], t0[0], t0[3], col, [-1, 0, 0]);   // left (-x)
    if (topCol) { pushQuad(t0[0], t0[1], t0[2], t0[3], topCol, [0, 1, 0]); }
    if (bottomCol) { pushQuad(b0[0], b0[3], b0[2], b0[1], bottomCol, [0, -1, 0]); }
  }
  var WHITE = [1, 1, 1], GLASS = C3('#46586c'), TIRE = C3('#121316'), TAIL = C3('#d83024'), HEAD = C3('#e9e5d8'), SKIRT = C3('#2a2c30');
  // lower body (0.26..0.92 m) with slight shoulder taper, plus dark sill band
  frustum(-2.10, 2.08, 0.86, 0.28, -2.02, 2.00, 0.84, 0.92, WHITE, WHITE, SKIRT);
  // greenhouse: glass box narrowing to the roof; roof face keeps body colour
  frustum(-1.02, 1.52, 0.80, 0.92, -0.46, 1.12, 0.64, 1.46, GLASS, WHITE, null);
  // wheels: dark panels on both flanks (2 per side)
  for (var sd = -1; sd <= 1; sd += 2) {
    var wx = sd * 0.865, hw = [sd, 0, 0];
    pushQuad([wx, 0.10, -1.66], [wx, 0.10, -1.04], [wx, 0.60, -1.04], [wx, 0.60, -1.66], TIRE, hw);
    pushQuad([wx, 0.10, 1.00], [wx, 0.10, 1.62], [wx, 0.60, 1.62], [wx, 0.60, 1.00], TIRE, hw);
  }
  // rear lamp bar + front lights
  pushQuad([-0.76, 0.72, 2.09], [-0.24, 0.72, 2.09], [-0.24, 0.86, 2.09], [-0.76, 0.86, 2.09], TAIL, [0, 0, 1]);
  pushQuad([0.24, 0.72, 2.09], [0.76, 0.72, 2.09], [0.76, 0.86, 2.09], [0.24, 0.86, 2.09], TAIL, [0, 0, 1]);
  pushQuad([-0.74, 0.70, -2.04], [-0.24, 0.70, -2.04], [-0.24, 0.84, -2.04], [-0.74, 0.84, -2.04], HEAD, [0, 0, -1]);
  pushQuad([0.24, 0.70, -2.04], [0.74, 0.70, -2.04], [0.74, 0.84, -2.04], [0.24, 0.84, -2.04], HEAD, [0, 0, -1]);
  var geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colA, 3));
  geo.computeBoundingSphere();
  var mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.40, metalness: 0.35, envMapIntensity: 0.8 });
  var mesh = new THREE.InstancedMesh(geo, mat, n);
  mesh.castShadow = true;
  var col = new THREE.Color(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), y = new THREE.Vector3(0, 1, 0);
  for (var i = 0; i < n; i++) {
    var pc = parked[i];
    q.setFromAxisAngle(y, -pc.a);
    p.set(pc.x, 0, -pc.y); m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    col.set(CARC[pc.c % CARC.length]); mesh.setColorAt(i, col);
  }
  if (mesh.instanceColor) { mesh.instanceColor.needsUpdate = true; }
  mesh.layers.enable(2);
  scene.add(mesh);
  W3.stats.parkedTris = (pos.length / 9) | 0;
  A3.parked = { mesh: mesh, count: n, trisPerCar: (pos.length / 9) | 0 };
}

/* ---------- night glow halos at shop signs (one Points draw call, additive) ---------- */
function buildSignGlow(scene) {
  var list = W3.signGlowList || [];
  if (!list.length) { return; }
  var pg = new THREE.BufferGeometry();
  var posArr = new Float32Array(list.length * 3);
  for (var i = 0; i < list.length; i++) { posArr[i * 3] = list[i][0]; posArr[i * 3 + 1] = list[i][1] + TER(list[i][0], -list[i][2]); posArr[i * 3 + 2] = list[i][2]; }
  pg.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  var gmat = new THREE.PointsMaterial({ map: texGlow(), color: 0xffd9a6, size: 4.4, sizeAttenuation: true, transparent: true, opacity: 0.30, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  gmat.toneMapped = false;
  var pts = new THREE.Points(pg, gmat);
  pts.frustumCulled = false; pts.visible = false; pts.renderOrder = 11;
  scene.add(pts);
  A3.signGlow = pts;
}

/* ---------- pedestrians: 60 canvas billboards, 12 colour variants x 3 walk poses + instanced contact shadows ---------- */
function buildPedestrians(scene) {
  var tex = buildPedTextures();
  var mats = [];
  for (var v = 0; v < tex.length; v++) {
    var row = [];
    for (var pp = 0; pp < tex[v].length; pp++) {
      row.push(new THREE.MeshBasicMaterial({ map: tex[v][pp], alphaTest: 0.45, side: THREE.DoubleSide }));
    }
    mats.push(row);
  }
  A3.pedMats = mats;
  var geo = new THREE.PlaneGeometry(0.62, 1.72);
  geo.translate(0, 0.86, 0);
  A3.peds = [];
  for (var i = 0; i < pedestrians.length; i++) {
    var p = pedestrians[i];
    var jv = Math.max(0, PED_JACKET.indexOf(p.jacket)) % mats.length;
    var mesh = new THREE.Mesh(geo, mats[jv][0]);
    mesh.castShadow = false;
    mesh.visible = false;
    mesh.userData.jv = jv;
    mesh.userData.wx = 0.90 + hsh(i, 3, 77) * 0.20;
    scene.add(mesh);
    A3.peds.push(mesh);
  }
  // soft contact shadows under every pedestrian (one InstancedMesh, one draw call)
  var sg = new THREE.PlaneGeometry(1.0, 0.55); sg.rotateX(-Math.PI / 2);
  var shMat = new THREE.MeshBasicMaterial({ map: texPedShadow(), transparent: true, opacity: 0.78, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  var sh = new THREE.InstancedMesh(sg, shMat, pedestrians.length);
  sh.frustumCulled = false; sh.renderOrder = 3;
  A3.pedShadow = sh;
  A3._psm = new THREE.Matrix4(); A3._psq = new THREE.Quaternion(); A3._psp = new THREE.Vector3(); A3._pss = new THREE.Vector3(1, 1, 1);
  scene.add(sh);
}
function updatePedestrianVisual(camX, camZ) {
  var n = A3.peds.length;
  var sm = A3.pedShadow ? A3._psm : null;
  for (var i = 0; i < n; i++) {
    var p = pedestrians[i], m = A3.peds[i];
    var active = (S.night || S.dusk) ? !!p.night : !p.night;
    var dx = p.x - camX, dz = -p.y - camZ;
    var d = Math.hypot(dx, dz);
    if (!active || d > 175) {
      m.visible = false;
      if (sm) { A3._psp.set(0, -50, 0); A3._pss.set(0.001, 0.001, 0.001); sm.compose(A3._psp, A3._psq, A3._pss); A3.pedShadow.setMatrixAt(i, sm); }
      continue;
    }
    m.visible = true;
    var pose = 2;
    if (p.v > 0.05) {
      var ph = p.ph % 6.2831853; if (ph < 0) { ph += 6.2831853; }
      var f = Math.floor((ph / 6.2831853) * 4) % 4;
      pose = f === 0 ? 0 : (f === 1 ? 2 : (f === 2 ? 1 : 2));
    }
    m.material = A3.pedMats[m.userData.jv][pose];
    var sc = p.h / 1.72;
    m.scale.set(sc * m.userData.wx, sc, sc);
    var pedTY = TER(p.x, p.y);
    m.position.set(p.x, pedTY, -p.y);
    m.rotation.y = Math.atan2(dx, dz);
    if (sm) {
      var ss = sc * (1.0 + 0.36 * m.userData.wx);
      A3._psp.set(p.x, pedTY + 0.158, -p.y); A3._pss.set(ss, 1, ss);
      sm.compose(A3._psp, A3._psq, A3._pss);
      A3.pedShadow.setMatrixAt(i, sm);
    }
  }
  if (sm) { A3.pedShadow.instanceMatrix.needsUpdate = true; }
}

/* ---------- commuter train (appears every ~95 s) — round 9: 3-car Line 1 blue/white EMU on the elevated Janghang viaduct ---------- */
var TRAIN_Y = 7.30;    // deck top (7.15) + ballast/sleeper + rail clearance
function buildTrain(scene) {
  var g = new THREE.Group(); g.visible = false;
  var matBody = new THREE.MeshStandardMaterial({ color: 0xeef1f4, metalness: 0.35, roughness: 0.32, envMapIntensity: 1.0 });
  var matWin = new THREE.MeshStandardMaterial({ color: 0x1d2733, metalness: 0.8, roughness: 0.1, envMapIntensity: 1.3 });
  var matStripe = new THREE.MeshStandardMaterial({ color: 0x1f5fae, roughness: 0.45 });
  var matDoor = new THREE.MeshStandardMaterial({ color: 0x2a6fc4, roughness: 0.45 });
  var matRoof = new THREE.MeshLambertMaterial({ color: 0xb9bfc7 });
  var matUnder = new THREE.MeshLambertMaterial({ color: 0x1b1d21 });
  for (var i = 0; i < 3; i++) {
    var car = new THREE.Group();
    var b = new THREE.Mesh(new THREE.BoxGeometry(2.86, 2.72, 19.2), matBody); b.position.y = 1.78; b.castShadow = true; car.add(b);
    var rf = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.26, 18.6), matRoof); rf.position.y = 3.22; car.add(rf);
    var wN = new THREE.Mesh(new THREE.BoxGeometry(2.89, 0.82, 15.6), matWin); wN.position.set(0, 2.36, 0.0); car.add(wN);
    var st = new THREE.Mesh(new THREE.BoxGeometry(2.90, 0.30, 19.2), matStripe); st.position.y = 1.12; car.add(st);
    var st2 = new THREE.Mesh(new THREE.BoxGeometry(2.90, 0.12, 19.2), matStripe); st2.position.y = 2.94; car.add(st2);
    for (var dr = -1; dr <= 1; dr += 2) {
      for (var di = -1; di <= 1; di++) {
        var d = new THREE.Mesh(new THREE.BoxGeometry(2.91, 1.95, 1.25), matDoor); d.position.set(0, 1.95, di * 6.4 + (i === 1 ? 0.02 * dr : 0)); car.add(d);
      }
    }
    // cab front (dark windscreen) at the leading end
    var cab = new THREE.Mesh(new THREE.BoxGeometry(2.55, 1.05, 0.14), matWin); cab.position.set(0, 2.25, i === 0 ? -9.58 : 9.58); car.add(cab);
    var hl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.22, 20.0), matWin); hl.position.y = 2.9; hl.visible = false; car.add(hl);
    var un = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.5, 17.6), matUnder); un.position.y = 0.28; car.add(un);
    g.add(car);
  }
  scene.add(g);
  A3.trainG = g;
}
function updateTrainVisual() {
  var g = A3.trainG; if (!g) { return; }
  if (!train.active || !train.run) { g.visible = false; return; }
  g.visible = true;
  for (var i = 0; i < 3; i++) {
    var s = train.s - i * 20.0 * train.dir;
    var car = g.children[i];
    if (s < -12 || s > train.total + 12) { car.visible = false; continue; }
    car.visible = true;
    var q = trainAt(s);
    car.position.set(q[0], TRAIN_Y + TER(q[0], q[1]), -q[1]);
    car.rotation.y = -q[2];
  }
}

/* ---------- night lamp glow (points) + a few real point lights ---------- */
function buildLampGlow(scene) {
  var MAXP = 56;
  var pg = new THREE.BufferGeometry();
  var pos = new Float32Array(MAXP * 3);
  pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pg.setDrawRange(0, 0);
  var gmat = new THREE.PointsMaterial({ map: texGlow(), color: 0xffd8a0, size: 7.5, sizeAttenuation: true, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  gmat.toneMapped = false;
  var pts = new THREE.Points(pg, gmat);
  pts.frustumCulled = false;
  pts.visible = false; pts.renderOrder = 12;
  scene.add(pts);
  A3.lampPts = pts;
  A3.lampLights = [];
  for (var i = 0; i < 3; i++) {
    var pl = new THREE.PointLight(0xffd39a, 0, 30, 1.5);
    pl.visible = false; scene.add(pl);
    A3.lampLights.push(pl);
  }
}
function updateLampGlow(cx, cz, phase, enabled) {
  // phase: 0 day, 1 dusk, 2 night
  var pts = A3.lampPts; if (!pts) { return; }
  if (!phase) { pts.visible = false; for (var q = 0; q < A3.lampLights.length; q++) { A3.lampLights[q].visible = false; } return; }
  var night = phase === 2;
  // nearest lamps; dusk shows a smaller, softer halo and dimmer point lights
  var arr = [];
  for (var i = 0; i < lampsF.length; i++) {
    var L = lampsF[i];
    var dx = L.x - cx, dy = L.y - (-cz);
    var d2 = dx * dx + dy * dy;
    if (d2 < 130 * 130) { arr.push([d2, L]); }
  }
  arr.sort(function (a, b) { return a[0] - b[0]; });
  var n = Math.min(enabled ? (night ? 44 : 24) : 16, arr.length);
  var pa = pts.geometry.attributes.position;
  for (var k = 0; k < n; k++) {
    var Lm = arr[k][1];
    var lmTY = TER(Lm.x, Lm.y);
    pa.setXYZ(k, Lm._hx !== undefined ? Lm._hx : Lm.x, lmTY + (Lm._hy !== undefined ? Lm._hy : Lm.h - 0.3), Lm._hz !== undefined ? Lm._hz : -Lm.y);
  }
  pa.needsUpdate = true;
  pts.geometry.setDrawRange(0, n);
  pts.visible = true;
  pts.material.opacity = night ? (enabled ? 0.62 : 0.26) : (enabled ? 0.40 : 0.18);
  for (var j = 0; j < A3.lampLights.length; j++) {
    var pl = A3.lampLights[j];
    if (j < n && enabled) {
      var Lp = arr[j][1];
      pl.position.set(Lp._hx !== undefined ? Lp._hx : Lp.x, TER(Lp.x, Lp.y) + ((Lp._hy !== undefined ? Lp._hy : Lp.h) - 0.4), Lp._hz !== undefined ? Lp._hz : -Lp.y);
      pl.intensity = night ? 30 : 12; pl.visible = true;
    } else { pl.intensity = 0; pl.visible = false; }
  }
}
