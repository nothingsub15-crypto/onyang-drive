/* [05_render] WebGL renderer, cameras per view, sky/light day-night switching, sun shafts, scissor mirror passes */

var RND = { renderer: null, canvas: null, w: 1280, h: 720, dpr: 1, cam: null, rearCam: null, sideCam: null, rearTgt: null, sideTgt: null, frameNo: 0, ready: false, stats: { calls: 0, tris: 0 }, shadowOn: true, volOn: true, nightApplied: null };
var _v1 = null, _v2 = null;

function initRenderer3D(cv) {
  RND.canvas = cv;
  var r = new THREE.WebGLRenderer({ canvas: cv, antialias: false, powerPreference: 'high-performance', alpha: false });
  r.setPixelRatio(1);
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.0;
  r.outputColorSpace = THREE.SRGBColorSpace;
  RND.renderer = r;
  R3.renderer = r;
  var scene = new THREE.Scene();
  R3.scene = scene; W3.scene = scene;
  _v1 = new THREE.Vector3(); _v2 = new THREE.Vector3();

  buildSkyAndLights(r, scene);
  buildGround();
  buildAreas();
  buildRoads();
  buildRoadDetails(W3.texAsphalt);
  buildMarkings();
  buildSignAtlases();
  buildBuildings();
  buildTrees();
  buildPolesWires();
  buildSigns();
  buildWallsFences();
  buildRail();
  buildDistantHills();
  buildPlayerCar(scene);
  buildTraffic(scene);
  buildParked(scene);
  buildPedestrians(scene);
  buildTrain(scene);
  buildLampGlow(scene);
  buildSignGlow(scene);

  // cameras
  var cam = new THREE.PerspectiveCamera(60, 1280 / 720, 0.18, 1700);
  RND.cam = cam; RND.cam.layers.enable(1);
  // mirrors: children of the car group, looking only at layer 2 (big world geometry)
  var rear = new THREE.PerspectiveCamera(23, 2.5, 0.3, 500); rear.layers.set(2); rear.layers.enable(0);
  rear.position.set(0.02, 1.39, -0.30);
  var side = new THREE.PerspectiveCamera(30, 1.15, 0.2, 380); side.layers.set(2); side.layers.enable(0);
  side.position.set(-1.0, 1.13, -0.84);
  var rearT = new THREE.Object3D(); rearT.position.set(0.02, 1.05, 24);
  var sideT = new THREE.Object3D(); sideT.position.set(-4.2, 0.72, 12);
  A3.carG.add(rear); A3.carG.add(side); A3.carG.add(rearT); A3.carG.add(sideT);
  RND.rearCam = rear; RND.sideCam = side; RND.rearTgt = rearT; RND.sideTgt = sideT;

  RND.ready = true;
  applySky();
}

function carLocal(cx, cy, a, lx, ly, lz) {
  var cs = Math.cos(a), sn = Math.sin(a);
  return [cx + lx * cs - lz * sn, ly, -cy + lx * sn + lz * cs];
}

/* ---------- apply time-of-day look (0 day / 1 dusk / 2 night): sky, env, fog, lights, emissives ---------- */
function applySky() {
  if (!R3.scene || !RND.renderer) { return; }   // headless logic tests have no WebGL scene
  var scene = R3.scene, r = RND.renderer, night = !!S.night, dusk = !!S.dusk && !night;
  var phase = night ? 2 : (dusk ? 1 : 0);
  RND.nightApplied = night; RND.duskApplied = dusk; RND.phase = phase;
  var sky = phase === 2 ? R3.skyNight : (phase === 1 ? R3.skyDusk : R3.skyDay);
  scene.background = sky.bg;
  scene.environment = sky.env || null;
  var fogHex;
  if (phase === 2) {
    scene.backgroundIntensity = 0.9; scene.environmentIntensity = 0.16;
    fogHex = 0x18233a;
    scene.fog.color.setHex(fogHex); scene.fog.near = 80; scene.fog.far = 400;
    A3.sun.color.setHex(0x9fb4e8); A3.sun.intensity = 0.45;
    A3.hemi.color.setHex(0x2a3a5c); A3.hemi.groundColor.setHex(0x14161c); A3.hemi.intensity = 0.55;
    A3.amb.intensity = 0.05;
    r.toneMappingExposure = 0.96;
  } else if (phase === 1) {
    // evening: low orange sun, long shadows, warm haze
    scene.backgroundIntensity = 1.0; scene.environmentIntensity = 0.44;
    fogHex = 0xd39f7c;
    scene.fog.color.setHex(fogHex); scene.fog.near = 150; scene.fog.far = 600;
    A3.sun.color.setHex(0xffab63); A3.sun.intensity = 2.35;
    A3.hemi.color.setHex(0xd9a98a); A3.hemi.groundColor.setHex(0x4c4246); A3.hemi.intensity = 1.15;
    A3.amb.intensity = 0.10;
    r.toneMappingExposure = 1.0;
  } else {
    // day: slightly warm, soft
    scene.backgroundIntensity = 1.0; scene.environmentIntensity = 0.52;
    fogHex = 0xc9d6de;
    scene.fog.color.setHex(fogHex); scene.fog.near = 175; scene.fog.far = 640;
    A3.sun.color.setHex(0xffe9cc); A3.sun.intensity = 2.55;
    A3.hemi.color.setHex(0xc4d6f0); A3.hemi.groundColor.setHex(0x968f80); A3.hemi.intensity = 1.62;
    A3.amb.intensity = 0.17;
    r.toneMappingExposure = 1.0;
  }
  // window / sign emissives (all facade variants)
  var wallEmi = phase === 2 ? 1.0 : (phase === 1 ? 0.50 : 0);
  for (var kk in W3.mats) {
    if (kk.indexOf('wall_') === 0) { W3.mats[kk].emissiveIntensity = wallEmi; }
  }
  if (W3.mats.station) { W3.mats.station.emissiveIntensity = phase === 2 ? 0.55 : (phase === 1 ? 0.30 : 0); }
  if (W3.mats.signs) { W3.mats.signs.emissiveIntensity = phase === 2 ? 0.30 : (phase === 1 ? 0.16 : 0); }
  if (W3.mats.signs2) { W3.mats.signs2.emissiveIntensity = phase === 2 ? 0.22 : (phase === 1 ? 0.12 : 0); }
  if (W3.mats.arch) { for (var a = 0; a < W3.mats.arch.length; a++) { W3.mats.arch[a].emissiveIntensity = phase === 2 ? 0.72 : (phase === 1 ? 0.40 : 0); } }
  if (W3.mats.signShop) {
    var sc = phase === 2 ? [0.84, 0.80, 0.72] : (phase === 1 ? [0.90, 0.88, 0.84] : [0.92, 0.92, 0.92]);
    W3.mats.signShop.color.setRGB(sc[0], sc[1], sc[2]);
  }
  // car lamps (headlights come on at dusk and night)
  if (A3.carMats) {
    A3.carMats.led.emissiveIntensity = phase === 2 ? 2.6 : (phase === 1 ? 1.8 : 0.35);
    A3.carMats.tail.emissiveIntensity = phase === 2 ? 2.0 : (phase === 1 ? 1.4 : 0.35);
  }
  var headOn = phase >= 1;
  for (var h = 0; h < A3.headSpots.length; h++) { A3.headSpots[h].intensity = phase === 2 ? 38 : (phase === 1 ? 24 : 0); }
  for (var g = 0; g < A3.headGlow.length; g++) { A3.headGlow[g].visible = headOn; if (A3.headGlow[g].material) { A3.headGlow[g].material.opacity = phase === 2 ? 0.7 : 0.5; } }
  for (var c = 0; c < A3.cones.length; c++) { A3.cones[c].visible = headOn && RND.volOn; if (A3.cones[c].material) { A3.cones[c].material.opacity = phase === 2 ? 0.36 : 0.22; } }
  if (A3.pedMats) {
    var pc = phase === 2 ? [0.52, 0.56, 0.70] : (phase === 1 ? [0.88, 0.80, 0.74] : [1.0, 1.0, 1.0]);
    for (var v = 0; v < A3.pedMats.length; v++) {
      for (var f = 0; f < A3.pedMats[v].length; f++) { A3.pedMats[v][f].color.setRGB(pc[0], pc[1], pc[2]); }
    }
  }
  // distant ridge layers blend into this phase's haze
  recolorHills('#' + ('000000' + fogHex.toString(16)).slice(-6));
  if (A3.signGlow) { A3.signGlow.visible = phase >= 1; A3.signGlow.material.opacity = phase === 2 ? 0.30 : 0.16; }
  if (A3.traf) {
    A3.traf.tails.material.color.setHex(phase >= 1 ? 0xff2d20 : 0x9a2018);
    if (A3.traf.heads) { A3.traf.heads.material.emissiveIntensity = phase === 2 ? 1.6 : (phase === 1 ? 1.0 : 0.25); }
  }
  applyFillVisibility();
  RND.renderer.shadowMap.enabled = RND.shadowOn;
  A3.sun.castShadow = RND.shadowOn;
  if (A3.sunRays) { A3.sunRays.visible = false; }
}

function applyFillVisibility() {
  for (var i = 0; i < W3.fillMeshes.length; i++) { W3.fillMeshes[i].visible = !!S.fillOn; }
}

/* ---------- cameras ---------- */
function setupCameraForView() {
  var cam = RND.cam, c = S.car, w = RND.w, h = RND.h;
  var aspect = w / h;
  var view = S.state === 'start' ? 1 : S.view;
  var baseFov, px, py, pz, tx, ty, tz;
  if (view === 1) {          // chase
    baseFov = aspect < 1 ? 66 : 56; px = 0; py = 3.05 + (aspect < 1 ? 0.6 : 0); pz = 7.8; tx = 0; ty = 1.15; tz = -7;
  } else if (view === 0) {   // hood
    baseFov = aspect < 1 ? 66 : 62; px = 0; py = aspect < 1 ? 1.60 : 1.50; pz = aspect < 1 ? -0.50 : -0.62; tx = 0; ty = aspect < 1 ? 1.0 : 0.86; tz = -16;
  } else {                   // cockpit
    baseFov = aspect < 1 ? 68 : 66; px = -0.36; py = 1.235; pz = 0.18; tx = -0.36; ty = aspect < 1 ? 0.82 : 0.72; tz = -16;
  }
  // keep horizontal field reasonable on portrait screens
  var fov = baseFov;
  if (aspect < 1.0) { fov = Math.min(84, 2 * Math.atan(Math.tan(baseFov * DEG / 2) * Math.pow(1 / aspect, 0.26)) / DEG); }
  cam.fov = fov; cam.aspect = aspect;
  cam.near = view === 1 ? 0.3 : 0.14; cam.far = 1700;
  cam.updateProjectionMatrix();
  var p = carLocal(c.x, c.y, c.a, px, py, pz), t = carLocal(c.x, c.y, c.a, tx, ty, tz);
  if (S.state === 'start') { p = carLocal(c.x, c.y, c.a, 1.9, 2.3, 5.2); t = carLocal(c.x, c.y, c.a, -0.4, 1.0, -2); }
  // shake (driving only)
  if (S.shake > 0 && S.state === 'drive') {
    var sh = S.shake * 0.06;
    p[1] += Math.sin(S.t * 61) * sh; p[0] += Math.cos(S.t * 47) * sh * 0.6;
  }
  if (RND.freeCam) { p = RND.freeCam.p; t = RND.freeCam.t; cam.fov = RND.freeCam.fov || 40; cam.updateProjectionMatrix(); }
  cam.position.set(p[0], p[1], p[2]);
  cam.lookAt(t[0], t[1], t[2]);
}

/* ---------- sun position, shadows follow the car, volumetric sun shafts ---------- */
function duskDir3() {
  var az = SUN_AZ, el = DUSK_EL;
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
}
function updateSunAndShadow() {
  var c = S.car, night = !!S.night, dusk = !!S.dusk && !night;
  var dir = night ? moonDir3() : (dusk ? duskDir3() : sunDir3());
  var cp = carLocal(c.x, c.y, 0, 0, 0, 0);     // car x,z in three
  var cx = c.x, cz = -c.y;
  // shadow box follows the car, shifted ahead along the heading so the far edge lands in the fog
  var fwdX = Math.sin(c.a), fwdZ = -Math.cos(c.a);
  var tx2 = cx + fwdX * 45, tz2 = cz + fwdZ * 45;
  A3.sun.position.set(tx2 + dir.x * 300, dir.y * 300, tz2 + dir.z * 300);
  A3.sun.target.position.set(tx2, 0, tz2);
  A3.sun.target.updateMatrixWorld();
  A3.sun.shadow.needsUpdate = true;

  // sun glare sprite & shafts (day & low evening sun)
  if (!night) {
    A3.sunSprite.visible = true;
    A3.sunSprite.material.color.setHex(dusk ? 0xffb066 : 0xfff3d8);
    A3.sunSprite.material.opacity = dusk ? 0.55 : 0.60;
    A3.sunSprite.position.set(cx + dir.x * 900, dir.y * 900, cz + dir.z * 900);
    _v1.set(cx + dir.x * 100, dir.y * 100, cz + dir.z * 100).project(RND.cam);
    var inFront = _v1.z < 1 && _v1.z > -1;
    var vis = 0;
    if (inFront) {
      var ex = Math.max(Math.abs(_v1.x), Math.abs(_v1.y));
      vis = clamp((1.85 - ex) / 1.0, 0, 1);
    }
    var elS = dusk ? Math.sin(DUSK_EL) : SUNZ;
    var elF = clamp(1.15 - elS * 1.4, 0.35, 1.0);
    var on = RND.volOn && S.state !== 'start' && vis > 0.02;
    if (A3.sunRays) {
      A3.sunRays.visible = on;
      if (on) {
        A3.raysMat.color.setHex(dusk ? 0xffb878 : 0xfff7e6);
        A3.sunRays.position.set(cx + dir.x * 900, dir.y * 900, cz + dir.z * 900);
        A3.raysMat.opacity = (0.50 + 0.10 * Math.sin(S.t * 0.35)) * vis * elF * (dusk ? 0.72 : 1.0);
        A3.raysMat.rotation = S.t * 0.005;
      }
    }
  } else {
    A3.sunSprite.visible = false;
    if (A3.sunRays) { A3.sunRays.visible = false; }
  }
}

/* ---------- one frame of 3D ---------- */
function render3D(dt) {
  if (!RND.ready) { return; }
  if (RND.nightApplied !== !!S.night || RND.duskApplied !== !!S.dusk) { applySky(); }
  var r = RND.renderer, scene = R3.scene;
  RND.frameNo++;
  var hideExt = (S.view === 2 && S.state === 'drive');
  if (A3.carExt) { for (var ei = 0; ei < A3.carExt.length; ei++) { A3.carExt[ei].visible = !hideExt; } }
  updatePlayerCarVisual(dt);
  updateTrafficVisual();
  updateTrainVisual();
  setupCameraForView();
  var cx = S.car.x, cz = -S.car.y;
  updatePedestrianVisual(RND.cam.position.x, RND.cam.position.z);
  updateLampGlow(cx, cz, S.night ? 2 : (S.dusk ? 1 : 0), RND.volOn);
  updateSunAndShadow();
  A3.carG.updateMatrixWorld(true);
  // mirror cameras aim at their local targets
  RND.rearCam.lookAt(RND.rearTgt.getWorldPosition(_v1));
  RND.sideCam.lookAt(RND.sideTgt.getWorldPosition(_v1));

  r.shadowMap.autoUpdate = RND.shadowOn;
  r.autoClear = true;
  r.setScissorTest(false);
  r.setViewport(0, 0, RND.w, RND.h);
  r.render(scene, RND.cam);
  RND.stats.calls = r.info.render.calls;
  RND.stats.tris = r.info.render.triangles;
  // cockpit mirrors: direct scissor renders of the real rear world
  var cockpitOn = (S.view === 2 && S.state === 'drive');
  if (cockpitOn && typeof document !== 'undefined' && DOM3.mirrorFrame && DOM3.sideFrame) {
    r.shadowMap.autoUpdate = false;
    r.autoClear = false;
    var H = window.innerHeight;
    var rc = DOM3.mirrorFrame.getBoundingClientRect();
    var mw = rc.width - 12, mh = rc.height - 8;
    if (mw > 8 && mh > 6) {
      RND.rearCam.aspect = mw / mh; RND.rearCam.updateProjectionMatrix();
      var rx = Math.round(rc.left + 6), ry = Math.round(H - (rc.bottom - 4));
      r.setViewport(rx, ry, Math.round(mw), Math.round(mh));
      r.setScissor(rx, ry, Math.round(mw), Math.round(mh));
      r.setScissorTest(true);
      r.clearDepth();
      r.render(scene, RND.rearCam);
    }
    var sc = DOM3.sideFrame.getBoundingClientRect();
    var sw = sc.width - 8, sh = sc.height - 6;
    if (sw > 8 && sh > 6) {
      RND.sideCam.aspect = sw / sh; RND.sideCam.updateProjectionMatrix();
      var sx = Math.round(sc.left + 4), sy = Math.round(H - (sc.bottom - 3));
      r.setViewport(sx, sy, Math.round(sw), Math.round(sh));
      r.setScissor(sx, sy, Math.round(sw), Math.round(sh));
      r.setScissorTest(true);
      r.clearDepth();
      r.render(scene, RND.sideCam);
    }
    r.setScissorTest(false);
    r.autoClear = true;
    r.setViewport(0, 0, RND.w, RND.h);
  }
}
