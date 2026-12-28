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
function buildPlayerCar(scene) {
  var carG = new THREE.Group();
  var matBody = new THREE.MeshStandardMaterial({ color: 0xf1f2f3, metalness: 0.25, roughness: 0.30, envMapIntensity: 0.95 });
  var matGlass = new THREE.MeshStandardMaterial({ color: 0x77869a, metalness: 0.86, roughness: 0.06, envMapIntensity: 1.5 });
  var matTrim = new THREE.MeshStandardMaterial({ color: 0x141619, metalness: 0.25, roughness: 0.55 });
  var matSilver = new THREE.MeshStandardMaterial({ color: 0xc4c8ce, metalness: 0.85, roughness: 0.24, envMapIntensity: 1.2 });
  var matTire = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.92, metalness: 0.0 });
  var matLED = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.35, roughness: 0.3 });
  var matTail = new THREE.MeshStandardMaterial({ color: 0x5a0d0d, emissive: 0xff1e14, emissiveIntensity: 0.35, roughness: 0.4 });
  var matGrille = new THREE.MeshStandardMaterial({ map: texGrille(), roughness: 0.55, metalness: 0.3, color: 0xffffff });
  var matPlate = new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.6 });
  var matSeam = new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.7, metalness: 0.1 });
  var matMirror = new THREE.MeshStandardMaterial({ color: 0x2a3646, roughness: 0.04, metalness: 0.95, envMapIntensity: 1.6 });
  A3.carMats = { body: matBody, glass: matGlass, led: matLED, tail: matTail, silver: matSilver, trim: matTrim };
  var seamParts = [], mirrorParts = [], streakParts = [];   // merged into three meshes at the end

  // lower body: gentle wedge with rounded nose, hood slope, shoulders and tailgate
  var lower = extrudeProfile([[-2.30, 0.44], [-2.31, 0.62], [-2.31, 0.78], [-2.27, 0.90], [-2.21, 0.99], [-1.90, 1.05], [-1.10, 1.11], [-0.95, 1.15], [0.30, 1.16], [1.90, 1.15], [2.10, 1.13], [2.24, 1.06], [2.30, 0.95], [2.31, 0.78], [2.30, 0.44], [2.19, 0.34], [2.06, 0.31], [1.40, 0.31], [-1.40, 0.31], [-2.06, 0.31], [-2.22, 0.34]], 1.86, 0.055);
  taperX(lower, 0.95, 1.16, 0.045);
  var mLower = new THREE.Mesh(lower, matBody); mLower.castShadow = true; mLower.receiveShadow = true;
  carG.add(mLower);
  // greenhouse (dark reflective glass) + white roof panel
  var green = extrudeProfile([[-1.02, 1.08], [-0.86, 1.28], [-0.56, 1.50], [-0.29, 1.59], [0.30, 1.62], [0.86, 1.62], [1.10, 1.60], [1.34, 1.42], [1.56, 1.22], [1.68, 1.08]], 1.62, 0.035);
  taperX(green, 1.10, 1.60, 0.17);
  var mGreen = new THREE.Mesh(green, matGlass); mGreen.castShadow = true;
  carG.add(mGreen);
  var roof = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.08, 1.44), matBody);
  roof.position.set(0, 1.63, 0.44); roof.castShadow = true; carG.add(roof);
  // pillars (A, B, C each side) in body colour
  function beam(x, z0, y0, z1, y1, w, d) {
    var len = Math.hypot(z1 - z0, y1 - y0);
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, d, len), matBody);
    m.position.set(x, (y0 + y1) / 2, (z0 + z1) / 2);
    m.rotation.x = Math.atan2(-(y1 - y0), (z1 - z0)) + Math.PI;
    m.castShadow = true; carG.add(m); return m;
  }
  // beam: box long along Z; need rotation.x such that its +Z end goes to (z1, y1)
  function beam2(x, z0, y0, z1, y1, w, d) {
    var dz = z1 - z0, dy = y1 - y0, len = Math.hypot(dz, dy);
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, d, len), matBody);
    m.position.set(x, (y0 + y1) / 2, (z0 + z1) / 2);
    m.rotation.x = Math.atan2(-dy, dz);
    m.castShadow = true; carG.add(m); return m;
  }
  for (var sgn = -1; sgn <= 1; sgn += 2) {
    var xp = sgn * 0.775;
    beam2(xp, -0.98, 1.11, -0.30, 1.585, 0.075, 0.09);    // A pillar (windshield side)
    beam2(xp * 0.92, 0.35, 1.13, 0.35, 1.60, 0.06, 0.10); // B pillar
    beam2(xp, 1.08, 1.60, 1.70, 1.09, 0.10, 0.11);       // C pillar
    // roof rails
    var rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.045, 1.40), matSilver);
    rail.position.set(sgn * 0.60, 1.685, 0.44); carG.add(rail);
    // dark wheel-arch trims (half tori hugging the tyres)
    for (var wa = 0; wa < 2; wa++) {
      var tg = new THREE.TorusGeometry(0.44, 0.06, 6, 16, Math.PI);
      tg.rotateY(Math.PI / 2);
      var arch = new THREE.Mesh(tg, matTrim);
      arch.position.set(sgn * 0.90, 0.36, wa === 0 ? -1.42 : 1.36); carG.add(arch);
    }
    // mirrors
    var mir = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.125, 0.12), matBody);
    mir.position.set(sgn * 1.02, 1.20, -0.86); mir.castShadow = true; carG.add(mir);
    var mirLow = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.11), matTrim);
    mirLow.position.set(sgn * 1.02, 1.135, -0.86); carG.add(mirLow);
    var mirArm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.035, 0.05), matTrim);
    mirArm.position.set(sgn * 0.91, 1.16, -0.88); carG.add(mirArm);
    // sill / lower cladding
    var sill = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.15, 2.55), matTrim);
    sill.position.set(sgn * 0.925, 0.40, 0); carG.add(sill);
    // door handles (with a small dark recess behind each)
    for (var dh = 0; dh < 2; dh++) {
      var hd = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.17), matSilver);
      hd.position.set(sgn * 0.935, 1.0, dh === 0 ? 0.12 : -0.78); carG.add(hd);
      seamParts.push({ geo: new THREE.BoxGeometry(0.012, 0.055, 0.21), m: partMatrix(sgn * 0.928, 1.0, dh === 0 ? 0.12 : -0.78) });
    }
    // door panel shut lines (three vertical seams per side: front edge, B-pillar line, rear door edge)
    var seamZ = [-0.88, 0.36, 1.12];
    for (var sm = 0; sm < 3; sm++) {
      var sTop = sm === 2 ? 0.86 : 1.14, sBot = sm === 2 ? 0.84 : 0.42;
      seamParts.push({ geo: new THREE.BoxGeometry(0.008, sTop - sBot, 0.014), m: partMatrix(sgn * 0.9305, (sTop + sBot) / 2, seamZ[sm], 0, 0, sgn * 0.08) });
    }
    // door mirror glass on the rear face of the mirror housing
    mirrorParts.push({ geo: new THREE.BoxGeometry(0.17, 0.09, 0.012), m: partMatrix(sgn * 1.02, 1.20, -0.796) });
    // side-window sky reflection streak (additive alpha band following the glass tumblehome)
    streakParts.push({ geo: new THREE.PlaneGeometry(1.12, 0.22), m: partMatrix(sgn * 0.752, 1.44, 0.42, 0, sgn * Math.PI / 2, sgn * 0.17) });
    // LED headlights (thin) + lower vertical DRL
    var hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 0.06), matLED);
    hl.position.set(sgn * 0.67, 0.955, -2.30); carG.add(hl);
    var drl = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.16, 0.05), matLED);
    drl.position.set(sgn * 0.80, 0.75, -2.285); carG.add(drl);
    // tail lamps
    var tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.10, 0.06), matTail);
    tl.position.set(sgn * 0.64, 0.99, 2.29); carG.add(tl);
  }
  // front grille (wide black parametric grille) + lower intake + skid plates + light bar
  var grille = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.34, 0.06), matGrille);
  grille.position.set(0, 0.83, -2.325); carG.add(grille);
  var intake = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.16, 0.06), matTrim);
  intake.position.set(0, 0.46, -2.30); carG.add(intake);
  var skidF = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.075, 0.07), matSilver);
  skidF.position.set(0, 0.35, -2.27); carG.add(skidF);
  var skidR = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.08, 0.07), matSilver);
  skidR.position.set(0, 0.36, 2.28); carG.add(skidR);
  var tbar = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.05, 0.05), matTail);
  tbar.position.set(0, 1.0, 2.29); carG.add(tbar);
  // number-plate recess frames (blank plates, no characters or logos)
  seamParts.push({ geo: new THREE.BoxGeometry(0.58, 0.17, 0.02), m: partMatrix(0, 0.60, -2.318) });
  var plateF = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.11, 0.03), matPlate);
  plateF.position.set(0, 0.60, -2.328); carG.add(plateF);
  seamParts.push({ geo: new THREE.BoxGeometry(0.58, 0.17, 0.02), m: partMatrix(0, 0.70, 2.315) });
  var plateR = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.11, 0.03), matPlate);
  plateR.position.set(0, 0.70, 2.325); carG.add(plateR);
  var valanceF = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.16, 0.09), matTrim);
  valanceF.position.set(0, 0.41, -2.28); carG.add(valanceF);
  var valanceR = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.16, 0.09), matTrim);
  valanceR.position.set(0, 0.41, 2.27); carG.add(valanceR);
  // rear window trim + wiper hint
  var rwiper = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.025, 0.03), matTrim);
  rwiper.position.set(0.05, 1.17, 1.865); rwiper.rotation.z = 0.08; carG.add(rwiper);
  // rear spoiler lip
  var spoil = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.045, 0.2), matBody);
  spoil.position.set(0, 1.63, 1.28); carG.add(spoil);

  // wheels: tyre + [merged silver assembly: rim lips, 5 spokes, hub, brake rotor] + [merged dark assembly: inner disc, centre cap, lug bolts, caliper]
  var tireG = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 22); tireG.rotateZ(Math.PI / 2);
  var discG = new THREE.CylinderGeometry(0.235, 0.235, 0.272, 20); discG.rotateZ(Math.PI / 2);
  var hubG = new THREE.CylinderGeometry(0.065, 0.065, 0.30, 12); hubG.rotateZ(Math.PI / 2);
  var lipG = new THREE.TorusGeometry(0.228, 0.026, 6, 20); lipG.rotateY(Math.PI / 2);
  var spokeG = new THREE.BoxGeometry(0.288, 0.205, 0.05); spokeG.translate(0, 0.135, 0);
  var capG = new THREE.CylinderGeometry(0.042, 0.042, 0.02, 12); capG.rotateZ(Math.PI / 2);
  var lugG = new THREE.BoxGeometry(0.012, 0.012, 0.012);
  var brakeG = new THREE.CylinderGeometry(0.185, 0.185, 0.018, 18); brakeG.rotateZ(Math.PI / 2);
  var calG = new THREE.BoxGeometry(0.05, 0.11, 0.07);
  var matBrake = new THREE.MeshStandardMaterial({ color: 0x9aa1a8, roughness: 0.45, metalness: 0.75 });
  var silverParts = [];
  silverParts.push({ geo: lipG, m: partMatrix(0.135, 0, 0) });
  silverParts.push({ geo: lipG, m: partMatrix(-0.135, 0, 0) });
  for (var ksp = 0; ksp < 5; ksp++) { silverParts.push({ geo: spokeG, m: partMatrix(0, 0, 0, ksp * Math.PI * 2 / 5, 0, 0) }); }
  silverParts.push({ geo: hubG, m: partMatrix(0, 0, 0) });
  silverParts.push({ geo: brakeG, m: partMatrix(0, 0, 0) });
  var silverWheelG = mergeParts(silverParts);
  var darkParts = [];
  darkParts.push({ geo: discG, m: partMatrix(0, 0, 0) });
  darkParts.push({ geo: calG, m: partMatrix(0, 0.10, -0.10) });
  darkParts.push({ geo: capG, m: partMatrix(0.158, 0, 0) });
  for (var lg = 0; lg < 5; lg++) {
    var la = lg * Math.PI * 2 / 5;
    darkParts.push({ geo: lugG, m: partMatrix(0.156, Math.cos(la) * 0.088, Math.sin(la) * 0.088) });
  }
  var darkWheelG = mergeParts(darkParts);
  var matWheelSilver = new THREE.MeshStandardMaterial({ color: 0xc4c8ce, metalness: 0.85, roughness: 0.24, envMapIntensity: 1.2 });
  var matWheelDark = new THREE.MeshStandardMaterial({ color: 0x1a1c1f, metalness: 0.25, roughness: 0.55 });
  var wheels = [];
  function addWheel(x, z, steer) {
    var pivot = new THREE.Group(); pivot.position.set(x, 0.36, z);
    var spin = new THREE.Group(); pivot.add(spin);
    var tire = new THREE.Mesh(tireG, matTire); tire.castShadow = true; spin.add(tire);
    spin.add(new THREE.Mesh(silverWheelG, matWheelSilver));
    spin.add(new THREE.Mesh(darkWheelG, matWheelDark));
    carG.add(pivot);
    wheels.push({ pivot: pivot, spin: spin, steer: steer });
  }
  addWheel(-0.86, -1.42, true); addWheel(0.86, -1.42, true);
  addWheel(-0.86, 1.36, false); addWheel(0.86, 1.36, false);

  // headlight spotlights + glow sprites + volumetric cones
  A3.headSpots = []; A3.headGlow = []; A3.cones = [];
  var coneTex = texCone();
  for (var hs = -1; hs <= 1; hs += 2) {
    var sl = new THREE.SpotLight(0xfff0d0, 0, 60, 0.40, 0.9, 1.5);
    sl.position.set(hs * 0.64, 0.95, -2.25);
    sl.target.position.set(hs * 0.9, 0.05, -24);
    carG.add(sl); carG.add(sl.target);
    A3.headSpots.push(sl);
    var gm = new THREE.SpriteMaterial({ map: texGlow(), color: 0xfff2cc, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7, fog: false });
    gm.toneMapped = false;
    var gs = new THREE.Sprite(gm); gs.position.set(hs * 0.67, 0.955, -2.36); gs.scale.set(0.44, 0.30, 1); gs.visible = false;
    carG.add(gs); A3.headGlow.push(gs);
    var cg = new THREE.ConeGeometry(2.6, 14, 16, 1, true);
    cg.translate(0, -7, 0); cg.rotateX(Math.PI / 2);
    var cm = new THREE.MeshBasicMaterial({ map: coneTex, transparent: true, opacity: 0.36, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    cm.toneMapped = false;
    var cone = new THREE.Mesh(cg, cm);
    cone.position.set(hs * 0.64, 0.95, -2.28);
    cone.rotation.x = -0.045;      // dip slightly toward the road
    cone.visible = false; cone.renderOrder = 15; cone.userData.cone = true; cone.castShadow = false;
    carG.add(cone); A3.cones.push(cone);
  }

  // merged detail meshes (shut lines + recesses, mirror glass, glass reflection streaks)
  if (seamParts.length) { var seamMesh = new THREE.Mesh(mergeParts(seamParts), matSeam); carG.add(seamMesh); }
  if (mirrorParts.length) { var mirMesh = new THREE.Mesh(mergeParts(mirrorParts), matMirror); carG.add(mirMesh); }
  if (streakParts.length) {
    var stMat = new THREE.MeshBasicMaterial({ map: texGlassStreak(), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
    stMat.toneMapped = false;
    var stMesh = new THREE.Mesh(mergeParts(streakParts), stMat);
    carG.add(stMesh);
  }
  // exterior meshes hidden while the cockpit view looks out from the driver's seat (the DOM dashboard replaces them)
  A3.carExt = [];
  for (var ci = 0; ci < carG.children.length; ci++) {
    var ch = carG.children[ci];
    if (ch.userData && ch.userData.cone) { continue; }
    if (ch.isMesh || ch.type === 'Group') { A3.carExt.push(ch); }
  }
  scene.add(carG);
  A3.carG = carG; A3.wheels = wheels;
  return carG;
}
function updatePlayerCarVisual(dt) {
  var c = S.car;
  A3.carG.position.set(c.x, 0, -c.y);
  A3.carG.rotation.y = -c.a;
  // wheels: roll and steer
  var roll = -(c.v * dt) / 0.36;
  for (var i = 0; i < A3.wheels.length; i++) {
    var w = A3.wheels[i];
    w.spin.rotation.x += roll;
    if (w.steer) { w.pivot.rotation.y = -c.steer; }
  }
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

/* ---------- traffic (16 moving cars, instanced): extruded beveled body + glass cabin + wheels + lamps ---------- */
function buildTraffic(scene) {
  var n = traffic.length;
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
  for (var i = 0; i < list.length; i++) { posArr[i * 3] = list[i][0]; posArr[i * 3 + 1] = list[i][1]; posArr[i * 3 + 2] = list[i][2]; }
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
    m.position.set(p.x, 0, -p.y);
    m.rotation.y = Math.atan2(dx, dz);
    if (sm) {
      var ss = sc * (1.0 + 0.36 * m.userData.wx);
      A3._psp.set(p.x, 0.158, -p.y); A3._pss.set(ss, 1, ss);
      sm.compose(A3._psp, A3._psq, A3._pss);
      A3.pedShadow.setMatrixAt(i, sm);
    }
  }
  if (sm) { A3.pedShadow.instanceMatrix.needsUpdate = true; }
}

/* ---------- commuter train (appears every ~95 s) ---------- */
function buildTrain(scene) {
  var g = new THREE.Group(); g.visible = false;
  var matBody = new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.4, roughness: 0.35, envMapIntensity: 1.0 });
  var matWin = new THREE.MeshStandardMaterial({ color: 0x1d2733, metalness: 0.8, roughness: 0.1, envMapIntensity: 1.3 });
  var matStripe = new THREE.MeshStandardMaterial({ color: 0x2a63b8, roughness: 0.5 });
  for (var i = 0; i < 4; i++) {
    var car = new THREE.Group();
    var b = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.7, 18.8), matBody); b.position.y = 1.75; b.castShadow = true; car.add(b);
    var w = new THREE.Mesh(new THREE.BoxGeometry(2.84, 0.85, 16.6), matWin); w.position.y = 2.25; car.add(w);
    var st = new THREE.Mesh(new THREE.BoxGeometry(2.86, 0.28, 18.8), matStripe); st.position.y = 1.15; car.add(st);
    var un = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.5, 17.5), new THREE.MeshLambertMaterial({ color: 0x1b1d21 })); un.position.y = 0.3; car.add(un);
    g.add(car);
  }
  scene.add(g);
  A3.trainG = g;
}
function updateTrainVisual() {
  var g = A3.trainG; if (!g) { return; }
  if (!train.active || !train.run) { g.visible = false; return; }
  g.visible = true;
  for (var i = 0; i < 4; i++) {
    var s = train.s - i * 19.6 * train.dir;
    var car = g.children[i];
    if (s < -10 || s > train.total + 10) { car.visible = false; continue; }
    car.visible = true;
    var q = trainAt(s);
    car.position.set(q[0], 0, -q[1]);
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
    pa.setXYZ(k, Lm._hx !== undefined ? Lm._hx : Lm.x, Lm._hy !== undefined ? Lm._hy : Lm.h - 0.3, Lm._hz !== undefined ? Lm._hz : -Lm.y);
  }
  pa.needsUpdate = true;
  pts.geometry.setDrawRange(0, n);
  pts.visible = true;
  pts.material.opacity = night ? (enabled ? 0.62 : 0.26) : (enabled ? 0.40 : 0.18);
  for (var j = 0; j < A3.lampLights.length; j++) {
    var pl = A3.lampLights[j];
    if (j < n && enabled) {
      var Lp = arr[j][1];
      pl.position.set(Lp._hx !== undefined ? Lp._hx : Lp.x, (Lp._hy !== undefined ? Lp._hy : Lp.h) - 0.4, Lp._hz !== undefined ? Lp._hz : -Lp.y);
      pl.intensity = night ? 30 : 12; pl.visible = true;
    } else { pl.intensity = 0; pl.visible = false; }
  }
}
