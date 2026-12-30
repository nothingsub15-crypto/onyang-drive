/* [05_render] WebGL renderer, cameras per view, sky/light day-night switching, sun shafts, scissor mirror passes,
   round 13 cinematic post (halation / radial motion blur / filmic grade) + fog scatter + spray particles */

var RND = { renderer: null, canvas: null, w: 1280, h: 720, dpr: 1, cam: null, rearCam: null, sideCam: null, rearTgt: null, sideTgt: null, frameNo: 0, ready: false, stats: { calls: 0, tris: 0 }, shadowOn: true, volOn: true, nightApplied: null, bloomOn: true, bloomStrength: 0.35, haloStrength: 0.35,
  motionBlur: 0, motionBlurTarget: 0, fogSun: null, fogScatterMats: 0, procNoiseMats: 0, gradeP: null, gradeCss: '', useBloomNow: false };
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
  // round 13: shared aerial-perspective fog-scatter uniforms (patched into every fogged material via onBeforeCompile)
  RND.fogSun = { dir: { value: new THREE.Vector3(0.3, 0.25, 0.9) }, color: { value: new THREE.Color(0xffe4bc) }, mix: { value: 0.5 } };
  RND.gradeP = { bright: 1.0, contrast: 1.04, sat: 1.08, gain: [1.0, 1.0, 1.0], shadow: [0.0, 0.0, 0.0], halo: 0.3 };
  RND.motionBlur = 0; RND.motionBlurTarget = 0;

  buildSkyAndLights(r, scene);
  buildGround();
  buildAreas();
  buildRoads();
  buildOverpasses();
  buildRoadDetails(W3.texAsphalt);
  buildMarkings();
  buildRoundabouts();
  buildTunnels();
  buildSignAtlases();
  buildBuildings();
  buildTrees();
  buildPolesWires();
  buildSigns();
  buildWallsFences();
  buildPlazaLife();
  buildRail();
  buildStation();
  buildLandmarksR9();
  buildDistantHills();
  buildPlayerCar(scene);
  buildTraffic(scene);
  buildParked(scene);
  buildPedestrians(scene);
  buildTrain(scene);
  buildLampGlow(scene);
  buildSignGlow(scene);
  buildRain(scene);
  buildSpray(scene);
  installCinematicMaterials(scene);
  buildCockpit3D(scene);          // round 14: ETS2-style full 3D cockpit group (layer 1, shown only in view 2)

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
  if (typeof applyCarType === 'function') { applyCarType(S.carType || 'suv', false); }   // round 10: swap in the saved car (SUV / sedan) and re-parent the mirror cameras
  applySky();
}

function carLocal(cx, cy, a, lx, ly, lz) {
  var cs = Math.cos(a), sn = Math.sin(a);
  return [cx + lx * cs - lz * sn, ly, -cy + lx * sn + lz * cs];
}

/* ---------- low-res bloom (single bright-pass + blur + composite, quarter resolution) ----------
   The scene is rendered into a half-float linear target, bright pixels are blurred at 1/4 res, then the composite
   shader adds the glow and applies the ACES filmic tone map + sRGB transfer that the renderer would normally do. */
function buildBloom() {
  if (R3.bloom) { return; }
  var r = RND.renderer, gl = r.getContext();
  var hf = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  if (!hf) { RND.bloomSupported = false; return; }
  RND.bloomSupported = true;
  var sz = r.getDrawingBufferSize(new THREE.Vector2());
  var w = Math.max(4, Math.floor(sz.x)), h = Math.max(4, Math.floor(sz.y));
  var type = THREE.HalfFloatType;
  var rtScene = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: type, depthBuffer: true, stencilBuffer: false });
  rtScene.texture.colorSpace = THREE.NoColorSpace;
  var qOpt = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: type, depthBuffer: false, stencilBuffer: false };
  var rtA = new THREE.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), qOpt);
  var rtB = new THREE.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), qOpt);
  // round 13: halation (warm red/orange film halation around strong lights) — separate quarter-res bright pass + wider blur
  var rtHaloA = new THREE.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), qOpt);
  var rtHaloB = new THREE.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), qOpt);
  var VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  var matBright = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, threshold: { value: 0.82 } },
    vertexShader: VERT,
    fragmentShader: 'uniform sampler2D tDiffuse; uniform float threshold; varying vec2 vUv;\n' +
      'void main() { vec3 c = texture2D(tDiffuse, vUv).rgb;\n' +
      // round 10: NaN/Inf sanitize + clamp before the bright pass — one NaN specular pixel would smear across the whole bloom
      '  if (!(c.r == c.r) || !(c.g == c.g) || !(c.b == c.b)) c = vec3(0.0);\n' +
      '  c = clamp(c, vec3(0.0), vec3(48.0));\n' +
      '  float l = max(c.r, max(c.g, c.b));\n' +
      '  float k = smoothstep(threshold, threshold + 0.40, l); gl_FragColor = vec4(c * k, 1.0); }',
    depthTest: false, depthWrite: false
  });
  var matBlur = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, dir: { value: new THREE.Vector2() } },
    vertexShader: VERT,
    fragmentShader: 'uniform sampler2D tDiffuse; uniform vec2 dir; varying vec2 vUv;\n' +
      'void main() { vec3 s = texture2D(tDiffuse, vUv).rgb * 0.227;\n' +
      '  s += (texture2D(tDiffuse, vUv + dir * 1.3846).rgb + texture2D(tDiffuse, vUv - dir * 1.3846).rgb) * 0.3162;\n' +
      '  s += (texture2D(tDiffuse, vUv + dir * 3.2308).rgb + texture2D(tDiffuse, vUv - dir * 3.2308).rgb) * 0.0702;\n' +
      '  gl_FragColor = vec4(s, 1.0); }',
    depthTest: false, depthWrite: false
  });
  var matComp = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: null }, tBloom: { value: null }, tHalo: { value: null }, strength: { value: 0.35 }, halo: { value: 0.35 }, exposure: { value: 1.0 }, blur: { value: 0.0 },
      gBright: { value: 1.0 }, gContrast: { value: 1.04 }, gSat: { value: 1.08 }, gGain: { value: new THREE.Vector3(1, 1, 1) }, gShadow: { value: new THREE.Vector3(0, 0, 0) }
    },
    vertexShader: VERT,
    fragmentShader: 'uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tHalo; uniform float strength; uniform float halo; uniform float exposure; uniform float blur;\n' +
      'uniform float gBright; uniform float gContrast; uniform float gSat; uniform vec3 gGain; uniform vec3 gShadow; varying vec2 vUv;\n' +
      'vec3 RRTAndODTFit(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }\n' +
      'vec3 aces(vec3 color) {\n' +
      '  const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));\n' +
      '  const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));\n' +
      '  color *= exposure / 0.6; color = inM * color; color = RRTAndODTFit(color); color = outM * color; return clamp(color, 0.0, 1.0); }\n' +
      'vec3 toSRGB(vec3 c) { return mix(pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) * 1.055 - 0.055, c * 12.92, step(c, vec3(0.0031308))); }\n' +
      'float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }\n' +
      // round 13 cinematic grade in display space: brightness, saturation, contrast, warm gain + cool shadow split tone
      'vec3 grade(vec3 c) {\n' +
      '  c *= gBright;\n' +
      '  float l = lum(c); c = mix(vec3(l), c, gSat);\n' +
      '  c = (c - 0.5) * gContrast + 0.5;\n' +
      '  c = c * gGain + gShadow * (1.0 - clamp(lum(clamp(c, 0.0, 1.0)), 0.0, 1.0));\n' +
      '  return clamp(c, 0.0, 1.0); }\n' +
      'void main() {\n' +
      '  vec2 dir = vUv - 0.5;\n' +
      '  vec3 base;\n' +
      // round 13: radial speed blur toward the screen edges at high speed (0 below ~60 km/h: uniform blur = 0)
      '  if (blur > 0.0002) {\n' +
      '    float edge = smoothstep(0.14, 0.68, length(dir));\n' +
      '    float rad = blur * edge;\n' +
      '    vec3 acc = vec3(0.0); float ws = 0.0;\n' +
      '    for (int i = 0; i < 7; i++) {\n' +
      '      float t = float(i) / 6.0;\n' +
      '      vec3 s = texture2D(tScene, vUv - dir * (rad * t)).rgb;\n' +
      '      if (!(s.r == s.r) || !(s.g == s.g) || !(s.b == s.b)) s = vec3(0.0);\n' +
      '      s = clamp(s, vec3(0.0), vec3(64.0));\n' +
      '      float w = 1.0 - 0.55 * t; acc += s * w; ws += w;\n' +
      '    }\n' +
      '    base = acc / ws;\n' +
      '  } else { base = texture2D(tScene, vUv).rgb; if (!(base.r == base.r) || !(base.g == base.g) || !(base.b == base.b)) base = vec3(0.0); }\n' +
      '  vec3 bl = texture2D(tBloom, vUv).rgb;\n' +
      '  vec3 hl = texture2D(tHalo, vUv).rgb;\n' +
      '  if (!(hl.r == hl.r) || !(hl.g == hl.g) || !(hl.b == hl.b)) hl = vec3(0.0);\n' +
      '  vec3 c = base + bl * strength + hl * halo;\n' +
      '  gl_FragColor = vec4(grade(toSRGB(aces(c))), 1.0); }',
    depthTest: false, depthWrite: false, toneMapped: false
  });
  // round 13: halation bright pass — warm red/orange tint on strong lights, blurred wider than the bloom
  var matHaloBright = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, threshold: { value: 0.62 } },
    vertexShader: VERT,
    fragmentShader: 'uniform sampler2D tDiffuse; uniform float threshold; varying vec2 vUv;\n' +
      'void main() { vec3 c = texture2D(tDiffuse, vUv).rgb;\n' +
      '  if (!(c.r == c.r) || !(c.g == c.g) || !(c.b == c.b)) c = vec3(0.0);\n' +
      '  c = clamp(c, vec3(0.0), vec3(32.0));\n' +
      '  float l = max(c.r, max(c.g, c.b));\n' +
      '  float k = smoothstep(threshold, threshold + 0.55, l); gl_FragColor = vec4(c * k * vec3(1.0, 0.30, 0.11), 1.0); }',
    depthTest: false, depthWrite: false
  });
  var quadScene = new THREE.Scene();
  var quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  var quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), matBright);
  quad.frustumCulled = false;
  quadScene.add(quad);
  R3.bloom = { rtScene: rtScene, rtA: rtA, rtB: rtB, rtHaloA: rtHaloA, rtHaloB: rtHaloB, matBright: matBright, matBlur: matBlur, matComp: matComp, matHaloBright: matHaloBright, quadScene: quadScene, quadCam: quadCam, quad: quad, w: w, h: h, scale: w / Math.max(1, RND.w) };
}
function resizeBloom() {
  if (!R3.bloom || !RND.renderer) { return; }
  var sz = RND.renderer.getDrawingBufferSize(new THREE.Vector2());
  var w = Math.max(4, Math.floor(sz.x)), h = Math.max(4, Math.floor(sz.y));
  if (w === R3.bloom.w && h === R3.bloom.h) { return; }
  R3.bloom.w = w; R3.bloom.h = h; R3.bloom.scale = w / Math.max(1, RND.w);
  R3.bloom.rtScene.setSize(w, h);
  var qw = Math.max(2, w >> 2), qh = Math.max(2, h >> 2);
  R3.bloom.rtA.setSize(qw, qh); R3.bloom.rtB.setSize(qw, qh);
  R3.bloom.rtHaloA.setSize(qw, qh); R3.bloom.rtHaloB.setSize(qw, qh);
}
function bloomPass(renderer, mat, target) {
  var B = R3.bloom;
  B.quad.material = mat;
  renderer.setRenderTarget(target);
  renderer.render(B.quadScene, B.quadCam);
}

/* ---------- apply time-of-day look (0 day / 1 dusk / 2 night): sky, env, fog, lights, emissives ---------- */
function applySky() {
  if (!R3.scene || !RND.renderer) { return; }   // headless logic tests have no WebGL scene
  var scene = R3.scene, r = RND.renderer, night = !!S.night, dusk = !!S.dusk && !night;
  var phase = night ? 2 : (dusk ? 1 : 0);
  RND.nightApplied = night; RND.duskApplied = dusk; RND.phase = phase;
  var sky = phase === 2 ? R3.skyNight : (phase === 1 ? R3.skyDusk : R3.skyDay);
  if (!sky || !sky.bg) {
    sky = getSkyTexture(phase, r, R3.pmrem);
    if (phase === 2) { R3.skyNight = sky; } else if (phase === 1) { R3.skyDusk = sky; }
  }
  scene.background = sky.bg;
  scene.environment = sky.env || null;
  var fogHex;
  // round 13: per-phase filmic grade parameters (applied in the bloom composite shader; CSS filter is only the fallback)
  var gp = RND.gradeP || (RND.gradeP = { bright: 1, contrast: 1.04, sat: 1.08, gain: [1, 1, 1], shadow: [0, 0, 0], halo: 0.3 });
  function setGrade(b, c, s, g0, g1, g2, s0, s1, s2) { gp.bright = b; gp.contrast = c; gp.sat = s; gp.gain[0] = g0; gp.gain[1] = g1; gp.gain[2] = g2; gp.shadow[0] = s0; gp.shadow[1] = s1; gp.shadow[2] = s2; }
  if (phase === 2) {
    scene.backgroundIntensity = 0.9; scene.environmentIntensity = 0.16;
    fogHex = 0x18233a;
    scene.fog.color.setHex(fogHex); scene.fog.near = 90; scene.fog.far = 540;
    A3.sun.color.setHex(0x9fb4e8); A3.sun.intensity = 0.45;
    A3.hemi.color.setHex(0x2a3a5c); A3.hemi.groundColor.setHex(0x14161c); A3.hemi.intensity = 0.55;
    A3.amb.intensity = 0.05;
    r.toneMappingExposure = 0.96;
    RND.bloomStrength = 0.62; RND.bloomThreshold = 0.72; RND.haloStrength = 0.85; gp.halo = 0.85;
    setGrade(1.01, 1.06, 1.06, 0.97, 0.995, 1.055, 0.0, 0.005, 0.020);
  } else if (phase === 1) {
    // round 13 evening: very low orange sun (DUSK_EL 6 deg), long backlight shadows, warm Mie haze
    scene.backgroundIntensity = 1.0; scene.environmentIntensity = 0.44;
    fogHex = 0xd59a74;
    scene.fog.color.setHex(fogHex); scene.fog.near = 140; scene.fog.far = 680;
    A3.sun.color.setHex(0xffa14e); A3.sun.intensity = 3.15;
    A3.hemi.color.setHex(0xdfa886); A3.hemi.groundColor.setHex(0x544648); A3.hemi.intensity = 1.26;
    A3.amb.intensity = 0.11;
    r.toneMappingExposure = 1.02;
    RND.bloomStrength = 0.30; RND.bloomThreshold = 0.96; RND.haloStrength = 0.56; gp.halo = 0.56;
    setGrade(1.01, 1.07, 1.16, 1.045, 1.0, 0.94, 0.006, 0.0, 0.022);
  } else {
    // round 13 day: lower afternoon sun (SUN_EL 17 deg) — warm backlight, long shadows, slightly warmer fill
    scene.backgroundIntensity = 1.0; scene.environmentIntensity = 0.52;
    fogHex = 0xc4d4de;
    scene.fog.color.setHex(fogHex); scene.fog.near = 210; scene.fog.far = 860;
    A3.sun.color.setHex(0xffe2b8); A3.sun.intensity = 3.05;
    A3.hemi.color.setHex(0xc4d6f0); A3.hemi.groundColor.setHex(0x968f80); A3.hemi.intensity = 1.74;
    A3.amb.intensity = 0.19;
    r.toneMappingExposure = 1.0;
    RND.bloomStrength = 0.24; RND.bloomThreshold = 0.90; RND.haloStrength = 0.22; gp.halo = 0.22;
    setGrade(1.005, 1.045, 1.10, 1.03, 1.0, 0.965, 0.0, 0.004, 0.014);
  }
  // round 11: rain weather — overcast light, thick grey haze, dimmed sun; laid on top of the time-of-day phase
  var rain = !!S.rain;
  if (rain) {
    fogHex = phase === 2 ? 0x1d2630 : (phase === 1 ? 0x87817f : 0x8f9aa4);
    scene.fog.color.setHex(fogHex); scene.fog.near = phase === 2 ? 45 : 50; scene.fog.far = phase === 2 ? 300 : 380;
    scene.backgroundIntensity = phase === 2 ? 0.45 : 0.52; scene.environmentIntensity *= 0.45;
    if (scene.background && scene.background.isTexture && 'backgroundBlurriness' in scene) { scene.backgroundBlurriness = 0.55; }
    A3.sun.intensity *= 0.22;
    A3.hemi.intensity *= 0.78; A3.hemi.color.setHex(phase === 1 ? 0xb4b0ae : 0xa6b2c0);
    r.toneMappingExposure = phase === 2 ? 0.92 : 0.90;
    RND.bloomStrength = phase === 2 ? 0.55 : 0.18;
    RND.haloStrength = phase === 2 ? 0.78 : (phase === 1 ? 0.60 : 0.52); gp.halo = RND.haloStrength;
    if (phase === 2) { setGrade(0.92, 1.06, 0.55, 0.98, 1.0, 1.04, 0, 0.004, 0.018); }
    else if (phase === 1) { setGrade(0.90, 1.05, 0.60, 1.0, 0.99, 0.99, 0.004, 0.004, 0.016); }
    else { setGrade(0.90, 1.04, 0.55, 0.99, 1.0, 1.015, 0.004, 0.006, 0.012); }
  } else if (scene && 'backgroundBlurriness' in scene) { scene.backgroundBlurriness = 0; }
  // round 13: aerial perspective (Mie-like forward scattering toward the sun) — uniforms for the patched fog_fragment
  if (RND.fogSun) {
    var sdir = phase === 2 ? moonDir3() : (phase === 1 ? duskDir3() : sunDir3());
    RND.fogSun.dir.value.copy(sdir);
    if (rain) { RND.fogSun.color.value.setHex(phase === 2 ? 0x2c3a4c : 0xcfc3b6); RND.fogSun.mix.value = phase === 2 ? 0.15 : 0.45; }
    else if (phase === 2) { RND.fogSun.color.value.setHex(0x93a4c4); RND.fogSun.mix.value = 0.32; }
    else if (phase === 1) { RND.fogSun.color.value.setHex(0xffac6e); RND.fogSun.mix.value = 0.88; }
    else { RND.fogSun.color.value.setHex(0xffe6c2); RND.fogSun.mix.value = 0.58; }
  }
  // soft per-phase colour grade: in-shader filmic grade when the bloom composite is active; CSS filter only as fallback
  if (RND.canvas && RND.canvas.style) {
    var grade = phase === 2 ? 'saturate(1.05) contrast(1.06) brightness(1.01)'
      : (phase === 1 ? 'saturate(1.16) contrast(1.06) brightness(1.01)' : 'saturate(1.10) contrast(1.035) brightness(1.005)');
    if (rain) { grade = phase === 2 ? 'saturate(0.55) contrast(1.06) brightness(0.92)' : (phase === 1 ? 'saturate(0.6) contrast(1.05) brightness(0.90)' : 'saturate(0.55) contrast(1.04) brightness(0.90)'); }
    RND.gradeCss = grade;
    RND.canvas.style.filter = (RND.useBloomNow && RND.volOn && RND.bloomOn) ? '' : grade;
  }
  // window / sign emissives (all facade variants)
  var wallEmi = phase === 2 ? 1.0 : (phase === 1 ? 0.50 : 0);
  for (var kk in W3.mats) {
    if (kk.indexOf('wall_') === 0) { W3.mats[kk].emissiveIntensity = wallEmi; }
  }
  if (W3.mats.station) { W3.mats.station.emissiveIntensity = phase === 2 ? 0.55 : (phase === 1 ? 0.30 : 0); }
  // round 7: warm shopfront window glow at dusk (cozy evening street), white again at night / day
  if (W3.mats.routeBoard) { W3.mats.routeBoard.emissiveIntensity = phase === 2 ? 0.38 : (phase === 1 ? 0.20 : 0.06); }
  for (var sk = 0; sk < 2; sk++) {
    var sm2 = W3.mats['wall_shop' + (sk ? '1' : '')];
    if (!sm2) { continue; }
    if (phase === 1) { sm2.emissive.setHex(0xffb066); sm2.emissiveIntensity = 0.60; }
    else { sm2.emissive.setHex(0xffffff); sm2.emissiveIntensity = phase === 2 ? 1.0 : 0; }
  }
  if (W3.mats.signs) { W3.mats.signs.emissiveIntensity = phase === 2 ? 0.30 : (phase === 1 ? 0.16 : 0); }
  // round 9: landmark sign faces (station facade, CGV, 충무병원, 응급의료센터, 금곡초) glow softly at night
  var r9m = ['stationFacade', 'cgvSign', 'chungmuSign', 'emerSign', 'geumgokSign'];
  for (var r9i = 0; r9i < r9m.length; r9i++) {
    var r9mat = W3.mats[r9m[r9i]];
    if (r9mat) { r9mat.emissiveIntensity = phase === 2 ? 0.50 : (phase === 1 ? 0.26 : 0); }
  }
  if (W3.mats.signs2) { W3.mats.signs2.emissiveIntensity = phase === 2 ? 0.22 : (phase === 1 ? 0.12 : 0); }
  if (W3.mats.arch) { for (var a = 0; a < W3.mats.arch.length; a++) { W3.mats.arch[a].emissiveIntensity = phase === 2 ? 0.72 : (phase === 1 ? 0.40 : 0); } }
  if (W3.mats.signShop) {
    var sc = phase === 2 ? [0.84, 0.80, 0.72] : (phase === 1 ? [0.90, 0.88, 0.84] : [0.92, 0.92, 0.92]);
    for (var spg = 0; spg < SHOP_ATLASES.length; spg++) {
      var smp = W3.mats['signShop' + spg];
      if (smp) { smp.color.setRGB(sc[0], sc[1], sc[2]); }
    }
  }
  if (W3.mats.leaf) {
    var lc = phase === 2 ? [0.05, 0.065, 0.115] : (phase === 1 ? [1.05, 0.74, 0.58] : [1.02, 1.03, 0.98]);
    W3.mats.leaf.color.setRGB(lc[0], lc[1], lc[2]);
    // round 15: backlit translucency + wind-sway leaf shader uniforms (sun direction, fog, Mie scatter)
    var lu = W3.mats.leaf.uniforms;
    if (lu) {
      var ld = phase === 2 ? moonDir3() : (phase === 1 ? duskDir3() : sunDir3());
      lu.uTint.value.setRGB(lc[0], lc[1], lc[2]);
      lu.uSunDir.value.copy(ld);
      lu.uSunCol.value.setHex(phase === 2 ? 0x9fb4e8 : (phase === 1 ? 0xffa14e : 0xffe2b8));
      lu.uSunAmt.value = (phase === 2 ? 0.06 : (phase === 1 ? 1.10 : 0.42)) * (rain ? 0.30 : 1.0);
      if (scene.fog) { lu.uFogColor.value.copy(scene.fog.color); lu.uFogNear.value = scene.fog.near; lu.uFogFar.value = scene.fog.far; }
      if (RND.fogSun) { lu.uFogSunDir.value.copy(RND.fogSun.dir.value); lu.uFogSunColor.value.copy(RND.fogSun.color.value); lu.uFogSunMix.value = RND.fogSun.mix.value; }
    }
  }
  // car lamps (headlights come on at dusk and night; tail/brake/reverse follow the live brake state in updatePlayerCarVisual)
  // round 10: both the SUV and the sedan materials get the phase values so switching cars at any time of day stays consistent
  var cms = [A3.carMats];
  if (A3.sedMats && A3.sedMats !== A3.carMats) { cms.push(A3.sedMats); }
  for (var cmi = 0; cmi < cms.length; cmi++) {
    var cm = cms[cmi];
    if (!cm) { continue; }
    cm.led.emissiveIntensity = phase === 2 ? 2.6 : (phase === 1 ? 2.0 : 1.15);
    // keep the body's mirror-like sun/env reflection from blowing out into the bloom at dusk (round 15: softer clearcoat)
    cm.body.envMapIntensity = phase === 2 ? 0.32 : (phase === 1 ? 0.34 : 0.86);
    cm.body.roughness = phase === 1 ? 0.42 : 0.24;
    if ('clearcoatRoughness' in cm.body) { cm.body.clearcoatRoughness = phase === 1 ? 0.24 : (phase === 2 ? 0.10 : 0.09); }
    if (cm.glass) { cm.glass.envMapIntensity = phase === 2 ? 0.7 : (phase === 1 ? 0.62 : 1.15); cm.glass.roughness = phase === 1 ? 0.14 : 0.06; }
    if (cm.tail) { cm.tail.emissiveIntensity = phase === 2 ? 2.1 : (phase === 1 ? 1.5 : 0.55); }
  }
  // round 14: headlight switch (L) — auto follows dusk/night, low beam on, high beam on, or off; drives the real 3D light intensity
  var headOn = (typeof headlightOn === 'function') ? headlightOn() : (phase >= 1);
  var hiBeam = (typeof highBeamOn === 'function') ? highBeamOn() : false;
  var hlInt = hiBeam ? (phase === 2 ? 54 : 42) : (phase === 2 ? 32 : (phase === 1 ? 22 : 26));
  var glowBase = (S.carType === 'sedan') ? 0.36 : 0.40;
  for (var h = 0; h < A3.headSpots.length; h++) {
    A3.headSpots[h].intensity = headOn ? hlInt : 0;
    A3.headSpots[h].angle = hiBeam ? 0.52 : 0.40;
    A3.headSpots[h].distance = hiBeam ? 88 : 60;
    A3.headSpots[h].color.setHex(hiBeam ? 0xf2f6ff : 0xfff0d0);
  }
  for (var g = 0; g < A3.headGlow.length; g++) {
    A3.headGlow[g].visible = headOn;
    if (A3.headGlow[g].material) { A3.headGlow[g].material.opacity = hiBeam ? 0.86 : (phase === 2 ? 0.55 : 0.40); }
    A3.headGlow[g].scale.set(glowBase * (hiBeam ? 1.55 : 1), glowBase * (hiBeam ? 1.5 : 0.60), 1);
  }
  for (var c = 0; c < A3.cones.length; c++) {
    A3.cones[c].visible = headOn && RND.volOn;
    if (A3.cones[c].material) {
      var cOp = hiBeam ? 0.36 : (phase === 2 ? 0.28 : 0.18);
      var cMat = A3.cones[c].material;
      if (cMat.uniforms && cMat.uniforms.uOpacity) { cMat.uniforms.uOpacity.value = cOp; if (cMat.uniforms.uColor) { cMat.uniforms.uColor.value.setHex(hiBeam ? 0xeef4ff : 0xfff0d0); } }
      else { cMat.opacity = cOp; }
    }
    A3.cones[c].scale.set(hiBeam ? 1.18 : 1, hiBeam ? 1.18 : 1, 1);
  }
  if (A3.pedMats) {
    var pc = phase === 2 ? [0.52, 0.56, 0.70] : (phase === 1 ? [0.88, 0.80, 0.74] : [1.0, 1.0, 1.0]);
    for (var v = 0; v < A3.pedMats.length; v++) {
      for (var f = 0; f < A3.pedMats[v].length; f++) { A3.pedMats[v][f].color.setRGB(pc[0], pc[1], pc[2]); }
    }
  }
  // distant ridge layers blend into this phase's haze
  recolorHills(fogHex, phase);
  if (A3.signGlow) { A3.signGlow.visible = phase >= 1; A3.signGlow.material.opacity = phase === 2 ? 0.30 : 0.16; }
  if (A3.traf) {
    A3.traf.tails.material.color.setHex(phase >= 1 ? 0xff2d20 : 0x9a2018);
    if (A3.traf.heads) { A3.traf.heads.material.emissiveIntensity = phase === 2 ? 1.6 : (phase === 1 ? 1.0 : 0.25); }
  }
  applyFillVisibility();
  RND.renderer.shadowMap.enabled = RND.shadowOn;
  A3.sun.castShadow = RND.shadowOn;
  if (A3.sunRays) { A3.sunRays.visible = false; }
  RND.rainApplied = rain;
  updateSkyDomeUniforms(phase, rain);
  applyWeather();
}

/* round 11: weather layer — swaps the wet asphalt material in/out, darkens the wet pavement, shows/hides the rain streaks */
function applyWeather() {
  if (!R3.scene) { return; }
  var rain = !!S.rain;
  if (W3.roadMesh && W3.mats.roadWet && W3.mats.road) { W3.roadMesh.material = rain ? W3.mats.roadWet : W3.mats.road; }
  if (W3.wearMesh && W3.mats.roadWearWet && W3.mats.roadWear) { W3.wearMesh.material = rain ? W3.mats.roadWearWet : W3.mats.roadWear; }   // round 12: wet wear layer
  if (W3.mats.sidewalk) { W3.mats.sidewalk.color.setScalar(rain ? 0.78 : 1.0); }
  if (W3.mats.road) { W3.mats.road.color.setScalar(rain ? 0.80 : 1.0); }
  if (W3.mats.roadWet) { W3.mats.roadWet.color.setScalar(rain ? 1.0 : 1.0); }
  if (A3.rainMesh) { A3.rainMesh.visible = rain; }
}

/* round 11: falling rain streaks — one LineSegments draw call, positions computed in the vertex shader relative to the
   moving camera and the car's velocity (so at speed the streaks slant and rush backwards past the windows) */
function buildRain(scene) {
  var N = 2200;
  var seed = new Float32Array(N * 2 * 3), tip = new Float32Array(N * 2), pos = new Float32Array(N * 2 * 3);
  for (var i = 0; i < N; i++) {
    var sx = Math.random(), sy = Math.random(), sz = Math.random();
    for (var j = 0; j < 2; j++) {
      var k = i * 2 + j;
      seed[k * 3] = sx; seed[k * 3 + 1] = sy; seed[k * 3 + 2] = sz; tip[k] = j;
    }
  }
  var g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  g.setAttribute('aTip', new THREE.BufferAttribute(tip, 1));
  var mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() },
      uBox: { value: new THREE.Vector3(70, 22, 70) }, uFall: { value: 17.0 }, uLen: { value: 1.15 },
      uColor: { value: new THREE.Color(0xdde8f3) }
    },
    vertexShader: [
      'uniform float uTime; uniform vec3 uCam; uniform vec3 uVel; uniform vec3 uBox; uniform float uFall; uniform float uLen;',
      'attribute vec3 aSeed; attribute float aTip; varying float vA;',
      'void main() {',
      '  float sp = 0.70 + 0.60 * aSeed.x;',
      '  vec3 vrel = vec3(-uVel.x, -uFall * sp, -uVel.z);',
      '  vec3 base = mod(aSeed * uBox + vrel * uTime, uBox);',
      '  vec3 w = base + vec3(uCam.x - uBox.x * 0.5, uCam.y - 3.0, uCam.z - uBox.z * 0.5);',
      '  w += normalize(vrel) * (aTip * uLen * (0.65 + 0.75 * aSeed.z));',
      '  vec4 mv = viewMatrix * vec4(w, 1.0);',
      '  float dist = length(mv.xyz);',
      '  vA = (0.20 + 0.42 * aSeed.y) * smoothstep(80.0, 8.0, dist) * smoothstep(0.45, 2.0, dist);',
      '  gl_Position = projectionMatrix * mv;',
      '}'
    ].join('\n'),
    fragmentShader: 'uniform vec3 uColor; varying float vA; void main() { gl_FragColor = vec4(uColor, vA); }',
    transparent: true, depthWrite: false, depthTest: true, fog: false
  });
  var mesh = new THREE.LineSegments(g, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 12; mesh.visible = false;
  scene.add(mesh);
  A3.rainMesh = mesh;
  RND.rainT = 0;
}
function updateRainVisual(dt) {
  var m = A3.rainMesh;
  if (!m || !m.material) { return; }
  if (!m.visible) { return; }
  RND.rainT = (RND.rainT || 0) + dt;
  var u = m.material.uniforms;
  u.uTime.value = RND.rainT;
  if (RND.cam) { u.uCam.value.copy(RND.cam.position); }
  var c = S.car;
  var vx = Math.sin(c.a) * c.v + Math.cos(c.a) * (c.vl || 0);
  var vy = Math.cos(c.a) * c.v - Math.sin(c.a) * (c.vl || 0);
  u.uVel.value.set(vx, 0, -vy);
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
  if (view === 1) {          // chase — round 13: lower, mid-angle follow camera (was 3.05 / 7.8) for a stronger backlit silhouette
    baseFov = aspect < 1 ? 66 : 56; px = 0; py = 2.62 + (aspect < 1 ? 0.55 : 0); pz = 7.5; tx = 0; ty = 1.22; tz = -7;
  } else if (view === 0) {   // hood
    baseFov = aspect < 1 ? 66 : 62; px = 0; py = aspect < 1 ? 1.60 : 1.50; pz = aspect < 1 ? -0.50 : -0.62; tx = 0; ty = aspect < 1 ? 1.0 : 0.86; tz = -16;
  } else {                   // cockpit — round 14: 3D driver's seat framing tuned around the 3D cockpit group
    baseFov = aspect < 1 ? 64 : 62; px = -0.31; py = 1.215; pz = 0.16; tx = -0.31; ty = aspect < 1 ? 0.74 : 0.60; tz = -16;
  }
  // keep horizontal field reasonable on portrait screens
  var fov = baseFov;
  if (aspect < 1.0) { fov = Math.min(84, 2 * Math.atan(Math.tan(baseFov * DEG / 2) * Math.pow(1 / aspect, 0.26)) / DEG); }
  cam.fov = fov; cam.aspect = aspect;
  cam.near = view === 1 ? 0.3 : 0.14; cam.far = 1700;
  cam.updateProjectionMatrix();
  // round 8: the chase camera orbits on the damped camera heading (S.camYaw) instead of snapping to the body every frame,
  // so the SUV visibly swings into the turn before the view glides around behind it. Hood/cockpit stay locked to the body.
  var camYaw = c.a, lookYaw = c.a;
  if (view === 1 && S.camYaw !== undefined && S.camYaw !== null) {
    camYaw = S.camYaw;
    var lagY = c.a - camYaw; while (lagY > Math.PI) { lagY -= 2 * Math.PI; } while (lagY < -Math.PI) { lagY += 2 * Math.PI; }
    lookYaw = camYaw + lagY * 0.30;     // gaze leans part-way toward the real heading so the road ahead stays centred
  }
  var p, t;
  if (view === 1) {
    p = carLocal(c.x, c.y, camYaw, px, py, pz); t = carLocal(c.x, c.y, lookYaw, tx, ty, tz);
    if (S.state === 'start') { p = carLocal(c.x, c.y, c.a, 1.9, 2.3, 5.2); t = carLocal(c.x, c.y, c.a, -0.4, 1.0, -2); }
  } else {
    // round 10: hood / cockpit cameras ride the terrain pitch with the body (local y/z rotated about the X axis)
    var pitch = S.state === 'drive' ? (c.slopePitch || 0) : 0;
    var cp = Math.cos(pitch), sp = Math.sin(pitch);
    p = carLocal(c.x, c.y, camYaw, px, py * cp - pz * sp, pz);
    t = carLocal(c.x, c.y, lookYaw, tx, ty * cp - tz * sp, tz);
  }
  // round 9/10: elevated road overpass + real terrain — camera and look target ride up with the car (carY = TER + overpass)
  var cYv = c.carY || 0;
  p[1] += cYv; t[1] += cYv;
  if (view === 1 && S.state !== 'start') {
    // the chase camera also follows the ground under itself so it neither sinks into a rise nor floats over a crest
    var cT = (c.terrainY !== undefined) ? c.terrainY : TER(c.x, c.y);
    p[1] += TER(p[0], -p[2]) - cT;
    t[1] += TER(t[0], -t[2]) - cT;
  }
  // round 13: cinematic camera shake — decaying impulses (collisions / slope / bridge / curb kicks in S.shake) plus the
  // continuous road / speed / off-road micro-vibration (S.shakeDrive). Multi-frequency deterministic jitter, 0 at standstill.
  S._camShake = 0;
  if (S.state === 'drive') {
    var shk = (S.shake || 0) + (S.shakeDrive || 0);
    if (shk > 0.001 && Math.abs(c.v) >= 0.3) {
      var ts = S.t;
      var jx = Math.sin(ts * 47.0) * 0.52 + Math.sin(ts * 79.3 + 1.7) * 0.30 + Math.sin(ts * 113.1 + 0.4) * 0.18;
      var jy = Math.sin(ts * 53.7 + 0.9) * 0.52 + Math.sin(ts * 88.1 + 2.6) * 0.30 + Math.sin(ts * 127.7 + 1.1) * 0.18;
      var amp = shk * 0.060;
      p[1] += jy * amp; p[0] += jx * amp * 0.62;
      S._camShake = shk; S._camJitX = jx; S._camJitY = jy;
    }
  }
  if (RND.freeCam) { p = RND.freeCam.p; t = RND.freeCam.t; cam.fov = RND.freeCam.fov || 40; if (RND.freeCam.far) { cam.far = RND.freeCam.far; } cam.updateProjectionMatrix(); }
  cam.position.set(p[0], p[1], p[2]);
  cam.lookAt(t[0], t[1], t[2]);
  // round 13: tiny rotational component of the camera shake (roll + pitch), kept subtle so it never feels queasy
  if (!RND.freeCam && S._camShake > 0 && S.state === 'drive') {
    cam.rotateZ((S._camJitX || 0) * S._camShake * 0.0048);
    cam.rotateX((S._camJitY || 0) * S._camShake * 0.0036);
  }
  // round 8: body-mounted views (hood / cockpit) get a very subtle roll lean from the suspension roll (max ~1.2 deg)
  if (view !== 1 && !RND.freeCam && S.state === 'drive' && A3.carDyn && A3.carDyn.r) {
    cam.rotateZ(clamp(A3.carDyn.r * 0.45, -0.022, 0.022));
    // round 11: decoupled cabin suspension — softer nod (pitch) + sway (roll) from A3.cabinDyn, plus the spring bump offset
    var cab = A3.cabinDyn;
    if (cab) {
      cam.rotateX(clamp(cab.p * 0.85, -0.045, 0.030));
      cam.rotateZ(clamp((cab.r - A3.carDyn.r) * 0.55 + cab.r * 0.35, -0.030, 0.030));
      cam.position.y += clamp(cab.y || 0, -0.05, 0.05);
    }
  }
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
  A3.sun.target.position.set(tx2, c.carY || 0, tz2);
  A3.sun.target.updateMatrixWorld();
  A3.sun.shadow.needsUpdate = true;

  // sun glare sprite & shafts (day & low evening sun) — round 13: stronger warm rim / halo at dusk
  if (!night) {
    A3.sunSprite.visible = true;
    A3.sunSprite.material.color.setHex(dusk ? 0xffa85c : 0xfff3d8);
    A3.sunSprite.material.opacity = dusk ? 0.58 : 0.60;
    A3.sunSprite.position.set(cx + dir.x * 900, dir.y * 900, cz + dir.z * 900);
    if (A3.sunHalo) {
      A3.sunHalo.visible = true;
      A3.haloMat.color.setHex(dusk ? 0xff9450 : 0xfff0d4);
      A3.haloMat.opacity = dusk ? 0.34 : 0.19;
      A3.sunHalo.scale.set(dusk ? 780 : 660, dusk ? 780 : 660, 1);
      A3.sunHalo.position.set(cx + dir.x * 900, dir.y * 900, cz + dir.z * 900);
    }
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
        A3.raysMat.opacity = (0.50 + 0.10 * Math.sin(S.t * 0.35)) * vis * elF * (dusk ? 0.86 : 1.0);
        A3.raysMat.rotation = S.t * 0.005;
      }
    }
  } else {
    A3.sunSprite.visible = false;
    if (A3.sunHalo) { A3.sunHalo.visible = false; }
    if (A3.sunRays) { A3.sunRays.visible = false; }
  }
}

/* ---------- one frame of 3D ---------- */
function render3D(dt) {
  if (!RND.ready) { return; }
  if (RND.nightApplied !== !!S.night || RND.duskApplied !== !!S.dusk || RND.rainApplied !== !!S.rain) { applySky(); }
  var r = RND.renderer, scene = R3.scene;
  RND.frameNo++;
  var hideExt = (S.view === 2 && S.state === 'drive');
  if (A3.carExt) { for (var ei = 0; ei < A3.carExt.length; ei++) { A3.carExt[ei].visible = !hideExt; } }
  updatePlayerCarVisual(dt);
  updateRainVisual(dt);
  if (W3.mats.leaf && W3.mats.leaf.uniforms) { W3.mats.leaf.uniforms.uTime.value = (RND.leafT = (RND.leafT || 0) + (dt || 0.016)); }
  if (A3.skyDome) { A3.skyDome.material.uniforms.uTime.value = RND.leafT || 0; }
  updateSpray(dt);
  updateTrafficVisual();
  updateTrainVisual();
  updateSignals(S.t);
  setupCameraForView();
  var cx = S.car.x, cz = -S.car.y;
  if (RND.freeCam && RND.freeCam.noFog) { scene.fog.near = 1e5; scene.fog.far = 2e5; } else if (scene.fog && scene.fog.far > 1e5) { applySky(); }   // round 9: overview shot camera
  updatePedestrianVisual(RND.cam.position.x, RND.cam.position.z);
  updateLampGlow(cx, cz, S.night ? 2 : (S.dusk ? 1 : 0), RND.volOn);
  updateSunAndShadow();
  if (W3.hillGroup) { W3.hillGroup.position.set(RND.cam.position.x, RND.cam.position.y * 0.85, RND.cam.position.z); }
  if (A3.skyDome) { A3.skyDome.position.copy(RND.cam.position); }   // round 15: sky dome rides with the camera
  // round 7: subtle cloud drift — the equirect sky dome turns very slowly (~4 min per degree)
  if (scene.backgroundRotation) { scene.backgroundRotation.y = (S.t * 0.0024) % (Math.PI * 2); RND.skyDrift = scene.backgroundRotation.y; }
  A3.carG.updateMatrixWorld(true);
  // mirror cameras aim at their local targets
  RND.rearCam.lookAt(RND.rearTgt.getWorldPosition(_v1));
  RND.sideCam.lookAt(RND.sideTgt.getWorldPosition(_v1));

  if (!R3.bloom && RND.bloomSupported !== false) { buildBloom(); }
  var B = R3.bloom;
  if (B) { resizeBloom(); }
  var useBloom = !!(B && RND.bloomOn && RND.volOn);
  RND.useBloomNow = useBloom;
  // keep the canvas CSS grade only when the shader composite is not applying the filmic grade
  if (RND.canvas && RND.canvas.style) {
    if (useBloom) { if (RND.canvas.style.filter) { RND.canvas.style.filter = ''; } }
    else if (!RND.canvas.style.filter && RND.gradeCss) { RND.canvas.style.filter = RND.gradeCss; }
  }
  // round 13: radial speed blur amount (0 below 60 km/h, smoothstep to full at 115 km/h) — eased over time
  var kmhMB = Math.abs(S.car.v) * 3.6;
  var mbK = S.state === 'drive' ? clamp((kmhMB - 60) / 55, 0, 1) : 0;
  RND.motionBlurTarget = mbK * mbK * (3 - 2 * mbK) * 0.042;
  var mbA = dt > 0 ? Math.min(1, dt * 6.0) : 1;
  RND.motionBlur += (RND.motionBlurTarget - RND.motionBlur) * mbA;
  if (RND.motionBlur < 0.0002) { RND.motionBlur = 0; }

  // round 14: 3D cockpit — follow the car pose + independent cabin sway, animate dials/LCD/levers/buttons (layer 1),
  // then render the live rear + side mirror views into render targets mapped onto the 3D mirror glass meshes.
  var cockpitOn = (S.view === 2 && S.state === 'drive');
  if (typeof updateCockpit3D === 'function') { updateCockpit3D(dt); }
  if (cockpitOn && typeof renderCockpitMirrors === 'function') { renderCockpitMirrors(r); }

  r.shadowMap.autoUpdate = RND.shadowOn;
  r.autoClear = true;
  r.setScissorTest(false);
  if (useBloom) {
    r.setRenderTarget(B.rtScene);
    r.setViewport(0, 0, B.w, B.h);
    r.render(scene, RND.cam);
  } else {
    r.setRenderTarget(null);
    r.setViewport(0, 0, RND.w, RND.h);
    r.render(scene, RND.cam);
  }
  RND.stats.calls = r.info.render.calls;
  RND.stats.tris = r.info.render.triangles;

  if (cockpitOn && typeof syncCockpitVisibility === 'function') { syncCockpitVisibility(); }

  if (useBloom) {
    // bright pass -> quarter-res blur (H, V) -> composite with ACES + sRGB to the screen
    r.setViewport(0, 0, RND.w, RND.h);
    r.autoClear = false;
    var qw = Math.max(2, B.w >> 2), qh = Math.max(2, B.h >> 2);
    B.matBright.uniforms.tDiffuse.value = B.rtScene.texture;
    B.matBright.uniforms.threshold.value = RND.bloomThreshold === undefined ? 0.82 : RND.bloomThreshold;
    bloomPass(r, B.matBright, B.rtA);
    B.matBlur.uniforms.tDiffuse.value = B.rtA.texture;
    B.matBlur.uniforms.dir.value.set(1 / qw, 0);
    bloomPass(r, B.matBlur, B.rtB);
    B.matBlur.uniforms.tDiffuse.value = B.rtB.texture;
    B.matBlur.uniforms.dir.value.set(0, 1 / qh);
    bloomPass(r, B.matBlur, B.rtA);
    B.matBlur.uniforms.tDiffuse.value = B.rtA.texture;
    B.matBlur.uniforms.dir.value.set(1 / qw, 0);
    bloomPass(r, B.matBlur, B.rtB);
    B.matBlur.uniforms.tDiffuse.value = B.rtB.texture;
    B.matBlur.uniforms.dir.value.set(0, 1 / qh);
    bloomPass(r, B.matBlur, B.rtA);
    // round 13: halation — warm red/orange bright pass, blurred wider (2 x H/V at quarter res) into rtHaloA
    B.matHaloBright.uniforms.tDiffuse.value = B.rtScene.texture;
    B.matHaloBright.uniforms.threshold.value = Math.max(0.35, (RND.bloomThreshold === undefined ? 0.82 : RND.bloomThreshold) - 0.24);
    bloomPass(r, B.matHaloBright, B.rtHaloA);
    B.matBlur.uniforms.tDiffuse.value = B.rtHaloA.texture;
    B.matBlur.uniforms.dir.value.set(2.1 / qw, 0);
    bloomPass(r, B.matBlur, B.rtHaloB);
    B.matBlur.uniforms.tDiffuse.value = B.rtHaloB.texture;
    B.matBlur.uniforms.dir.value.set(0, 2.1 / qh);
    bloomPass(r, B.matBlur, B.rtHaloA);
    B.matBlur.uniforms.tDiffuse.value = B.rtHaloA.texture;
    B.matBlur.uniforms.dir.value.set(3.4 / qw, 0);
    bloomPass(r, B.matBlur, B.rtHaloB);
    B.matBlur.uniforms.tDiffuse.value = B.rtHaloB.texture;
    B.matBlur.uniforms.dir.value.set(0, 3.4 / qh);
    bloomPass(r, B.matBlur, B.rtHaloA);
    var CU = B.matComp.uniforms, gp = RND.gradeP || { bright: 1, contrast: 1.04, sat: 1.08, gain: [1, 1, 1], shadow: [0, 0, 0], halo: 0.3 };
    CU.tScene.value = B.rtScene.texture;
    CU.tBloom.value = B.rtA.texture;
    CU.tHalo.value = B.rtHaloA.texture;
    CU.strength.value = RND.bloomStrength;
    CU.halo.value = RND.haloStrength === undefined ? 0.35 : RND.haloStrength;
    CU.exposure.value = r.toneMappingExposure;
    CU.blur.value = RND.motionBlur || 0;
    CU.gBright.value = gp.bright; CU.gContrast.value = gp.contrast; CU.gSat.value = gp.sat;
    CU.gGain.value.set(gp.gain[0], gp.gain[1], gp.gain[2]);
    CU.gShadow.value.set(gp.shadow[0], gp.shadow[1], gp.shadow[2]);
    bloomPass(r, B.matComp, null);
    r.autoClear = true;
    r.setRenderTarget(null);
  }
}

/* ================= round 13: ballistic wheel spray / dust particles (one Points draw call, CPU simulation) ================= */
var SPRAY_N = 600;
var SPRAY_V = [
  'attribute float aSize; attribute float aLife; attribute float aKind;',
  'uniform float uFocal;',
  'varying float vA; varying float vK; varying float vD;',
  'void main() {',
  '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
  '  gl_Position = projectionMatrix * mv;',
  '  float dist = max(0.15, -mv.z);',
  '  gl_PointSize = clamp(aSize * uFocal / dist, 1.0, 22.0);',
  '  vA = aLife; vK = aKind; vD = dist;',
  '}'
].join('\n');
var SPRAY_F = [
  'varying float vA; varying float vK; varying float vD;',
  'void main() {',
  '  vec2 q = gl_PointCoord - 0.5; float r = length(q);',
  '  float disc = smoothstep(0.5, 0.0, r); disc = disc * disc * disc;',
  '  vec3 col = mix(vec3(0.86, 0.91, 0.97), vec3(0.72, 0.63, 0.49), vK);',
  '  float a = disc * vA * mix(0.26, 0.20, vK) * smoothstep(75.0, 4.0, vD) * smoothstep(1.8, 6.0, vD);',
  '  gl_FragColor = vec4(col, a);',
  '}'
].join('\n');

function buildSpray(scene) {
  var N = SPRAY_N;
  var geo = new THREE.BufferGeometry();
  var pos = new Float32Array(N * 3), size = new Float32Array(N), life = new Float32Array(N), kind = new Float32Array(N);
  for (var i = 0; i < N; i++) { pos[i * 3 + 1] = -999; }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aLife', new THREE.BufferAttribute(life, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aKind', new THREE.BufferAttribute(kind, 1).setUsage(THREE.DynamicDrawUsage));
  var mat = new THREE.ShaderMaterial({ uniforms: { uFocal: { value: 600 } }, vertexShader: SPRAY_V, fragmentShader: SPRAY_F, transparent: true, depthWrite: false, depthTest: true, fog: false });
  var pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.renderOrder = 13;
  scene.add(pts);
  A3.spray = {
    mesh: pts, geo: geo, n: N, cursor: 0, alive: 0, spawnedWater: 0, spawnedDust: 0, maxAlive: 0,
    px: new Float32Array(N), py: new Float32Array(N), pz: new Float32Array(N),
    vx: new Float32Array(N), vy: new Float32Array(N), vz: new Float32Array(N),
    life: new Float32Array(N), max: new Float32Array(N), s0: new Float32Array(N), s1: new Float32Array(N), floor: new Float32Array(N), kind: new Float32Array(N),
    posAttr: geo.attributes.position, sizeAttr: geo.attributes.aSize, lifeAttr: geo.attributes.aLife, kindAttr: geo.attributes.aKind,
    acc: [0, 0, 0, 0]
  };
}

function spawnSpray(x, y, z, vx, vy, vz, lifeMax, s0, s1, kind, floorY) {
  var P = A3.spray; if (!P) { return; }
  var i = P.cursor; P.cursor = (P.cursor + 1) % P.n;
  P.px[i] = x; P.py[i] = y; P.pz[i] = z; P.vx[i] = vx; P.vy[i] = vy; P.vz[i] = vz;
  P.life[i] = lifeMax; P.max[i] = lifeMax; P.s0[i] = s0; P.s1[i] = s1; P.kind[i] = kind; P.floor[i] = floorY;
  if (kind > 0.5) { P.spawnedDust++; } else { P.spawnedWater++; }
}

function updateSpray(dt) {
  var P = A3.spray, m = P && P.mesh;
  if (!P || !m) { return; }
  if (m.material && m.material.uniforms) {
    var cam = RND.cam;
    var hh = (RND.h || 720) * 0.5;
    m.material.uniforms.uFocal.value = cam ? (hh / Math.tan((cam.fov || 60) * DEG * 0.5)) : 600;
  }
  if (!(dt > 0)) { dt = 0; }
  var c = S.car, v = Math.abs(c.v);
  // ---- emission (driving only): rain = water spray off all four wheels (rear heavier); dry = dust off the rear wheels ----
  if (S.state === 'drive' && dt > 0) {
    var a = c.a, fX = Math.sin(a), fZ = -Math.cos(a), rX = Math.cos(a), rZ = Math.sin(a);
    var carVx = fX * c.v, carVz = fZ * c.v;
    var baseY = (c.carY || 0);
    var kmh = v * 3.6;
    var wheels = [[-0.80, 1.42], [0.80, 1.42], [-0.78, -1.36], [0.78, -1.36]];   // front-left, front-right, rear-left, rear-right [side x, forward +]
    var isRain = !!S.rain;
    for (var w = 0; w < 4; w++) {
      var wx = c.x + fX * wheels[w][1] + rX * wheels[w][0];
      var wz = -c.y + fZ * wheels[w][1] + rZ * wheels[w][0];
      var rate = 0;
      if (isRain) {
        var rv = clamp(v - 1.0, 0, 34);
        rate = rv * (w >= 2 ? 11.0 : 4.6);
        if (Math.abs(c.latAcc || 0) > 5) { rate += rv * 1.3; }
      } else if (w >= 2) {
        var dustOn = (!!c.offroad && v > 1.5) || (v > 11 && Math.abs(c.latAcc || 0) > 4.2) || kmh > 72;
        if (dustOn) {
          rate = c.offroad ? clamp(v * 1.8, 0, 26) : (kmh > 72 ? clamp((kmh - 70) * 0.55, 0, 16) : clamp((Math.abs(c.latAcc || 0) - 4.0) * 4.5, 0, 18));
        }
      }
      P.acc[w] += rate * dt;
      var nsp = Math.min(12, Math.floor(P.acc[w]));
      P.acc[w] -= nsp;
      for (var k = 0; k < nsp; k++) {
        var jx = Math.random() - 0.5, jz = Math.random() - 0.5;
        var sideSgn = wheels[w][0] > 0 ? 1 : -1;
        if (isRain) {
          var lf = 0.34 + Math.random() * 0.42;
          var up = 1.0 + Math.random() * 0.9 + Math.min(2.4, v * 0.10) + (w < 2 ? 0.3 : 0);
          spawnSpray(wx - fX * 0.30 + jx * 0.22, baseY + 0.05, wz - fZ * 0.30 + jz * 0.22,
            carVx * 0.20 - fX * (0.5 + v * 0.15) + rX * sideSgn * (0.35 + Math.random() * 0.8) + jx * 1.0,
            up,
            carVz * 0.20 - fZ * (0.5 + v * 0.15) + rZ * sideSgn * (0.35 + Math.random() * 0.8) + jz * 1.0,
            lf, 0.05 + Math.random() * 0.05, 0.13 + Math.random() * 0.14 + Math.min(0.13, v * 0.005), 0, baseY - 0.15);
        } else {
          var lf2 = 0.7 + Math.random() * 0.7;
          spawnSpray(wx - fX * 0.25 + jx * 0.28, baseY + 0.07, wz - fZ * 0.25 + jz * 0.28,
            carVx * 0.22 - fX * (0.35 + Math.random() * 0.7) + jx * 0.9,
            0.45 + Math.random() * 0.8,
            carVz * 0.22 - fZ * (0.35 + Math.random() * 0.7) + jz * 0.9,
            lf2, 0.16 + Math.random() * 0.11, 0.62 + Math.random() * 0.45, 1, baseY - 0.05);
        }
      }
    }
  }
  // ---- integrate: gravity pulls water down (parabola); dust floats and drags out ----
  var pos = P.posAttr.array, sz = P.sizeAttr.array, lfA = P.lifeAttr.array, kdA = P.kindAttr.array;
  var alive = 0;
  for (var i = 0; i < P.n; i++) {
    if (P.life[i] <= 0) { if (lfA[i] !== 0) { lfA[i] = 0; pos[i * 3 + 1] = -999; } continue; }
    P.life[i] -= dt;
    if (P.life[i] <= 0) { lfA[i] = 0; pos[i * 3 + 1] = -999; continue; }
    var isDust = P.kind[i] > 0.5;
    P.vy[i] -= (isDust ? 1.6 : 9.8) * dt;
    if (isDust) { var dg = Math.max(0, 1 - dt * 1.1); P.vx[i] *= dg; P.vz[i] *= dg; P.vy[i] *= Math.max(0, 1 - dt * 0.5); }
    P.px[i] += P.vx[i] * dt; P.py[i] += P.vy[i] * dt; P.pz[i] += P.vz[i] * dt;
    if (P.py[i] < P.floor[i]) { P.life[i] = 0; lfA[i] = 0; pos[i * 3 + 1] = -999; continue; }
    var age = 1 - P.life[i] / P.max[i];
    pos[i * 3] = P.px[i]; pos[i * 3 + 1] = P.py[i]; pos[i * 3 + 2] = P.pz[i];
    sz[i] = P.s0[i] + (P.s1[i] - P.s0[i]) * age;
    lfA[i] = Math.min(1, age * 9) * Math.pow(1 - age, 1.35); kdA[i] = P.kind[i];
    alive++;
  }
  P.alive = alive; if (alive > P.maxAlive) { P.maxAlive = alive; }
  P.posAttr.needsUpdate = true; P.sizeAttr.needsUpdate = true; P.lifeAttr.needsUpdate = true; P.kindAttr.needsUpdate = true;
}

/* ================= round 13: install procedural noise on key surfaces + fog scatter on every fogged material ================= */
function installCinematicMaterials(scene) {
  var M3 = W3.mats || {};
  installProcNoise(M3.road, { scale: 0.22, dust: 0.10, grit: 0.05, lift: 0.05 });
  installProcNoise(M3.roadWet, { scale: 0.22, dust: 0.10, grit: 0.05, rough: 0.55, lift: 0.05 });
  installProcNoise(M3.roadWear, { scale: 0.30, dust: 0.08, grit: 0.04 });
  installProcNoise(M3.roadWearWet, { scale: 0.30, dust: 0.08, grit: 0.04, rough: 0.50 });
  installProcNoise(M3.sidewalk, { scale: 0.45, dust: 0.12, grit: 0.05, lift: 0.06 });
  installProcNoise(M3.kerb, { scale: 0.9, dust: 0.16, grit: 0.05, lift: 0.05 });
  installProcNoise(M3.guard, { scale: 0.8, dust: 0.14, grit: 0.05, lift: 0.04 });
  installProcNoise(M3.signs, { scale: 0.55, dust: 0.10, grit: 0.035, lift: 0.05 });
  installProcNoise(M3.signs2, { scale: 0.55, dust: 0.10, grit: 0.035, lift: 0.05 });
  installProcNoise(M3.wallConc, { scale: 0.5, dust: 0.14, grit: 0.04, lift: 0.05 });
  installProcNoise(M3.wallBrick, { scale: 0.5, dust: 0.12, grit: 0.04, lift: 0.05 });
  // round 15: worn lane paint, mottled grass / dirt patches and weathered plaza slabs
  installProcNoise(M3.mark, { scale: 0.65, dust: 0.16, grit: 0.055, lift: 0.07 });
  installProcNoise(M3.area, { scale: 0.42, dust: 0.22, grit: 0.10, lift: 0.14 });
  installProcNoise(M3.terrain, { scale: 0.11, dust: 0.18, grit: 0.07, lift: 0.09 });
  installProcNoise(M3.plaza, { scale: 0.45, dust: 0.14, grit: 0.05, lift: 0.06 });
  var cm = A3.carMats, sm = A3.sedMats;
  if (cm && cm.body) { installProcNoise(cm.body, { scale: 1.2, dust: 0.04, grit: 0.018, rough: 0.30, lift: 0.02, local: true }); }
  if (sm && sm.body && sm.body !== (cm && cm.body)) { installProcNoise(sm.body, { scale: 1.2, dust: 0.04, grit: 0.018, rough: 0.30, lift: 0.02, local: true }); }
  var pn = 0;
  for (var k in M3) { if (M3[k] && M3[k].userData && M3[k].userData.procNoise) { pn++; } }
  if (cm && cm.body && cm.body.userData && cm.body.userData.procNoise) { pn++; }
  if (sm && sm.body && sm.body.userData && sm.body.userData.procNoise && sm.body !== (cm && cm.body)) { pn++; }
  RND.procNoiseMats = pn;
  // aerial-perspective fog scatter on every fogged built-in material in the scene
  var seen = [], list = [];
  scene.traverse(function (o) {
    if (!o.material || o.isSprite) { return; }
    var mats = Array.isArray(o.material) ? o.material : [o.material];
    for (var i = 0; i < mats.length; i++) {
      var m = mats[i];
      if (!m || seen.indexOf(m) >= 0) { continue; }
      if (m.isShaderMaterial || m.isSpriteMaterial) { continue; }
      if (m.fog === false) { continue; }
      if (!(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.isMeshLambertMaterial || m.isMeshBasicMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial)) { continue; }
      seen.push(m); list.push(m);
    }
  });
  for (var j = 0; j < list.length; j++) { installFogScatter(list[j]); }
  RND.fogScatterMats = list.length;
}
