/* [07_boot] init, preferences, keyboard / pointer input, resize, frame loop, OD API */

var G = { W: 960, H: 540, dpr: 1, ops: [], record: false };   // kept for the inherited init() signature (no 2D draw-op layer in the 3D build)
var W_ = 960, H_ = 540;

function init(opts) {
  opts = opts || {};
  W_ = opts.W || 960; H_ = opts.H || 540;
  if (!initialized) {
    initWorld();
    initialized = true;
  }
  var vw = lsGet('onyang_view'); S.view = vw === '1' ? 1 : (vw === '2' ? 2 : 0);   // '0' hood, '1' chase, '2' cockpit
  S.night = lsGet('onyang_night') === '1';
  S.dusk = !S.night && lsGet('onyang3d_dusk') === '1';
  S.sound = lsGet('onyang3d_sound') !== '0';
  S.carType = lsGet('onyang3d_car') === 'sedan' ? 'sedan' : 'suv';   // round 10: SUV (default) / sedan
  // round 11: weather, radio, odometer / trip / fuel prefs
  S.rain = lsGet('onyang3d_rain') === '1';
  S.radio = lsGet('onyang3d_radio') === '1';
  var so = parseFloat(lsGet('onyang3d_odo')); S.odo = isNaN(so) ? 12458.0 : Math.max(0, so);
  var stp = parseFloat(lsGet('onyang3d_trip')); S.trip = isNaN(stp) ? 0 : Math.max(0, stp);
  var sfl = parseFloat(lsGet('onyang3d_fuel')); S.fuel = isNaN(sfl) ? FUEL_TANK : clamp(sfl, 0, FUEL_TANK);
  S.fillOn = lsGet('onyang_fill') !== '0';
  RND.shadowOn = lsGet('onyang3d_shadow') !== '0';
  RND.volOn = lsGet('onyang3d_vol') !== '0';
  var b = parseInt(lsGet('onyang_best'), 10); S.best = isNaN(b) ? 0 : b;
  placeCarAtStart();
  S.car.onRoad = true; S.car.road = M.start.road || '';
  S.state = 'start'; S.t = 0;
  syncUI();
}

function toggleShadow() { RND.shadowOn = !RND.shadowOn; lsSet('onyang3d_shadow', RND.shadowOn ? '1' : '0'); applySky(); syncUI(); }
function toggleVol() { RND.volOn = !RND.volOn; lsSet('onyang3d_vol', RND.volOn ? '1' : '0'); applySky(); syncUI(); }

var LM_SPOTS = [['station', '온양온천역'], ['cgv', 'CGV'], ['chungmu', '아산충무병원'], ['gokgyo', '곡교천·은행나무길'], ['geumgok', '금곡초등학교']];
/* round 9: quick jump — start free driving at the road-side reach point of a real landmark, facing it */
function OD_teleport(key) {
  var L = M.landmarks[key];
  if (!L) { return false; }
  if (S.state !== 'start') { OD_startGame('free'); }
  var rx = L.length > 3 ? L[3] : L[0], ry = L.length > 4 ? L[4] : L[1];
  var ang = Math.atan2(L[0] - rx, L[1] - ry);
  S.car.x = rx; S.car.y = ry; S.car.a = ang; S.camYaw = ang;
  S.car.v = 0; S.car.steer = 0; S.car.slip = 0; S.car.prevYaw = 0; S.car.accel = 0; S.car.yawRate = 0;
  S.car.vl = 0; S.car.gear = 1; S.car.shiftT = 0; S.car.rpmN = 0.22; S.car.latAcc = 0;
  cancelSignals(); if (S.cruise) { S.cruise.on = false; }
  S.car.carY = TER(rx, ry); S.car.onBridge = false; S.car.slopePitch = Math.atan(TER_slope(rx, ry, ang, 2.4)); S.car.slopeSin = Math.sin(S.car.slopePitch);
  S.lastRoad = { x: rx, y: ry, a: ang };
  var nb = nearestSeg(rx, ry, 1);
  S.car.onRoad = true; S.car.road = (nb && nb.s.n) ? nb.s.n : '';
  S.notice = L[2] + ' 앞 · 자유 주행'; S.noticeT = 2.2;
  syncUI();
  if (RND.ready) { forceMapRedraw(); }
  return true;
}

var OD = window.OD = {
  S: S, M: M, init: init,
  teleport: OD_teleport, lmSpots: LM_SPOTS,
  startGame: function (mode) { OD_startGame(mode); },
  step: OD_step,
  setKey: OD_setKey,
  toggleNight: toggleNight, togglePause: togglePause, blur: OD_blur,
  cycleView: cycleView, setView: setView, resetCar: resetCar, toggleFill: toggleFill,
  toggleShadow: toggleShadow, toggleVol: toggleVol, setTimePhase: setTimePhase, toggleSound: toggleSound,
  toggleCar: toggleCarType, setCar: applyCarType,
  // round 11 API (cabin systems)
  setRain: setRain, toggleRain: toggleRain, toggleRadio: toggleRadio,
  setSignal: setSignal, toggleHazard: toggleHazard, cancelSignals: cancelSignals,
  toggleCruise: toggleCruise, cruiseAdjust: cruiseAdjust, cancelCruise: cancelCruise,
  refuel: refuelFuel, fuelStationNear: fuelStationNear, fuelPct: fuelPct, fuelTank: FUEL_TANK,
  r11Info: function () {
    var c = S.car;
    return {
      gear: c.gear, gearLabel: (typeof gearLabel === 'function' && DOM3.built) ? gearLabel(c) : null, shiftT: Math.round((c.shiftT || 0) * 100) / 100,
      rpmN: Math.round((c.rpmN || 0) * 1000) / 1000, vl: Math.round((c.vl || 0) * 1000) / 1000, slip: Math.round((c.slip || 0) * 10000) / 10000,
      gripUse: Math.round((c.gripUse || 0) * 100) / 100, latAcc: Math.round((c.latAcc || 0) * 100) / 100,
      shifts: S.shiftCount || 0, shiftDowns: S.shiftDownCount || 0, lastShift: S.lastShift || 0,
      sigL: !!S.sigL, sigR: !!S.sigR, haz: !!S.haz, blinkOn: !!S.blinkOn, blinkT: Math.round((S.blinkT || 0) * 100) / 100,
      cruise: { on: !!(S.cruise && S.cruise.on), target: S.cruise ? S.cruise.target : 0 },
      rain: !!S.rain, radio: !!S.radio, wiperPhase: S.wiperPhase || 0, wiperU: (typeof DOM3 !== 'undefined' ? DOM3.wiperU : undefined), wiperAngL: (typeof DOM3 !== 'undefined' ? DOM3.wiperAngL : undefined),
      odo: Math.round(S.odo * 1000) / 1000, trip: Math.round(S.trip * 1000) / 1000, fuel: Math.round(S.fuel * 100) / 100, fuelPct: Math.round(fuelPct() * 1000) / 10,
      wetMat: !!(W3.roadMesh && W3.mats.roadWet && W3.roadMesh.material === W3.mats.roadWet), rainMesh: !!(A3.rainMesh && A3.rainMesh.visible),
      amberL: (A3.carMats && A3.carMats.amberL) ? Math.round(A3.carMats.amberL.emissiveIntensity * 100) / 100 : null,
      amberR: (A3.carMats && A3.carMats.amberR) ? Math.round(A3.carMats.amberR.emissiveIntensity * 100) / 100 : null,
      audio: { rain: !!(audio && audio.rain), radio: !!(audio && audio.radio), click: !!(audio && audio.clickBuf) },
      cabin: A3.cabinDyn ? { p: Math.round(A3.cabinDyn.p * 1000) / 1000, r: Math.round(A3.cabinDyn.r * 1000) / 1000, y: Math.round(A3.cabinDyn.y * 1000) / 1000 } : null
    };
  },
  ter: TER,
  syncCarVisual: function () { if (typeof updatePlayerCarVisual === 'function') { updatePlayerCarVisual(0); } },
  signIndex: function () { return W3.signIndex || []; },
  placeCar: function (x, y, a) { S.car.x = x; S.car.y = y; S.car.a = a; S.car.v = 0; S.car.steer = 0; S.car.slip = 0; S.car.prevYaw = 0; S.car.accel = 0; S.car.yawRate = 0; S.car.vl = 0; S.car.gear = 1; S.car.shiftT = 0; S.car.rpmN = 0.22; S.car.latAcc = 0; S.car.gripUse = 0; S.car.carY = TER(x, y); S.car.onBridge = false; S.car.slopePitch = Math.atan(TER_slope(x, y, a, 2.4)); S.car.slopeSin = Math.sin(S.car.slopePitch); S.camYaw = a; S.lastRoad = { x: x, y: y, a: a }; },
  moveCar: function (x, y, a) { S.car.x = x; S.car.y = y; if (a !== undefined) { S.car.a = a; S.camYaw = a; } S.car.carY = TER(x, y); },
  specs: function () { return { carLen: CAR_HL * 2, carWid: CAR_HW * 2, carH: CAR_H, floorH: FLOOR_H, winW: WIN_W, winH: WIN_H, winSill: WIN_SILL, eyeHood: 1.44, eyeCockpit: 1.235, pedHMin: 1.60, pedHMax: 1.75, laneW: 3.2 }; },
  onRoad: function (x, y) { return !!roadAt(x, y); },
  insideBuilding: inBuilding, inWaterAt: inWater,
  nearestRoadName: function (x, y) { var nb = nearestSeg(x, y, 1); return nb && nb.road ? nb.road.n : ''; },
  groundAt: function (x, y) { var nb = nearestSeg(x, y, 1); if (nb && nb.onRoad) { return 'road'; } var at = inDrivableArea(x, y); return at || 'ground'; },
  trafficList: function () { return traffic; },
  shoveTraffic: function (x, y, r) { for (var i = 0; i < traffic.length; i++) { var tc = traffic[i]; if (Math.hypot(tc.x - x, tc.y - y) < r) { tc.s = (tc.s + 70) % (tc.r.trLen || 100); } } },
  wallsList: function () { return walls; },
  pedestrians: function () {
    return pedestrians.map(function (p) {
      return { i: p.i, x: p.x, y: p.y, zone: p.zone, path: p.path, s: p.s, dir: p.dir, v: p.v, h: p.h, night: p.night, tr: !!p.tr };
    });
  },
  pedPathsInfo: function () { return pedPaths.map(function (p) { return { zone: p.zone, len: p.len, closed: p.closed, w: p.w, name: p.name }; }); },
  pedStats: function () { var o = {}; for (var k in pedStats) { o[k] = pedStats[k]; } return o; },
  resetPedestrians: resetPedestrians,
  landmarkInfo: function () {
    return { pads: landmarkPads.map(function (p) { return { x: p.x, y: p.y, hw: p.hw, hd: p.hd }; }), structs: landmarkStructs.map(function (s) { return { type: s.type, x: s.x, y: s.y, z0: s.z0 || 0, z1: s.z1 || s.h || 0, hl: s.hl || s.r || 0 }; }) };
  },
  signsInfo: function () { return { road: roadSigns.length, speed: speedSigns.length, landmark: landmarkSigns.length, drains: drains.length, tour: roadSigns.filter(function (s) { return !!s.tour; }).length, guide: roadSigns.filter(function (s) { return !!s.guide; }).length, arches: arches.length, stoneWalls: walls.filter(function (w) { return !!w.stone; }).length, oneway: onewaySigns.length, noEntry: noEntrySigns.length, yield: yieldSigns.length, roundabout: rbSigns.length }; },
  signList: function () { return { road: roadSigns, speed: speedSigns, landmark: landmarkSigns, oneway: onewaySigns, noEntry: noEntrySigns, yield: yieldSigns, roundabout: rbSigns }; },
  r6Info: function () {
    return {
      roundabouts: W3.stats.roundabouts || [], tunnels: W3.stats.tunnels || 0, tunnelCeilY: W3.stats.tunnelCeilY || null, tunnelLights: W3.stats.tunnelLightCount || 0,
      laneArrows: W3.stats.laneArrows || 0, crossingBars: W3.stats.crossingBars || 0, crossingLines: W3.stats.crossingLines || 0, parkingStalls: W3.stats.parkingStalls || 0,
      signOneWay: W3.stats.signOneWay || 0, signNoEntry: W3.stats.signNoEntry || 0, signYield: W3.stats.signYield || 0, signRoundabout: W3.stats.signRoundabout || 0,
      signalLamps: (W3.signalLamps || []).length, signalDynUpdates: W3.stats.signalDynUpdates || 0, signalHead: !!W3.signalHead,
      mapInfo: DOM3.mapInfo || null, miniDraws: DOM3.statsMiniDraws || 0, navDraws: DOM3.statsNavDraws || 0,
      yieldLocs: yieldLocs.length, crossingLinesData: (M.crossingLines || []).length
    };
  },
  sigState: sigState, roadLimit: roadLimit, forceMapRedraw: forceMapRedraw,
  mapDataInfo: function () { return { blds: miniBlds.length, areas: miniAreas.length, segs: miniSegs.length, named: miniSegs.filter(function (s) { return !!s.n; }).length, rk: miniSegs.filter(function (s) { return !!s.rk; }).length, hwRoads: miniSegs.filter(function (s) { return s.c === 'primary' || s.c === 'secondary'; }).length }; },
  yieldLocs: function () { return yieldLocs; },
  counts: function () { return { roads: roads.length, buildings: buildings.length, realBuildings: buildings.filter(function (b) { return !b.f; }).length, fillBuildings: buildings.filter(function (b) { return b.f; }).length, areas: areas.length, streams: streams.length, pois: pois.length, trees: trees.length, poles: poles.length, wires: wires.length, signals: sigF.length, bus: busF.length, parked: parked.length, lamps: lampsF.length, pedestrians: pedestrians.length, traffic: traffic.length, arches: arches.length, roadSigns: roadSigns.length, speedSigns: speedSigns.length, landmarkSigns: landmarkSigns.length, walls: walls.length, onewaySigns: onewaySigns.length, noEntrySigns: noEntrySigns.length, yieldSigns: yieldSigns.length, rbSigns: rbSigns.length, roundabouts: (M.roundabouts || []).length, tunnels: roads.filter(function (r) { return r.tn; }).length, parkingAisles: roads.filter(function (r) { return r.pk; }).length, alleys: roads.filter(function (r) { return r.al; }).length }; },
  trainInfo: function () { return { active: train.active, s: train.s, total: train.total, timer: train.timer, hasPath: !!train.run, stationS: train.stationS || 0, dir: train.dir }; },
  roadGaps: function (ri) { return roadGaps(roads[ri]); },
  plazaInfo: function () {
    var out = [];
    for (var i = 0; i < areas.length; i++) { var a = areas[i]; if (a.t !== 'ped') { continue; } out.push({ n: a.n, x: a.x, y: a.y, marks: (a.marks || []).map(function (m) { return { label: m.label, cx: m.cx, cy: m.cy, L: m.L, W: m.W }; }) }); }
    return out;
  },
  destInfo: destInfo,
  lighting: function () { return { shadow: RND.shadowOn, volumetric: RND.volOn, night: S.night, dusk: !!S.dusk, phase: S.night ? 2 : (S.dusk ? 1 : 0), shadowType: 'PCFSoftShadowMap', envMap: !!(R3.scene && R3.scene.environment), background: !!(R3.scene && R3.scene.background), fog: !!(R3.scene && R3.scene.fog), shadowMapSize: A3.sun ? A3.sun.shadow.mapSize.x : 0 }; },
  r2Info: function () {
    var wallMats = 0;
    for (var k in W3.mats) { if (k.indexOf('wall_') === 0) { wallMats++; } }
    return {
      signFrontSide: !!(W3.mats.signs && W3.mats.signs.side === THREE.FrontSide && W3.mats.signs2 && W3.mats.signs2.side === THREE.FrontSide),
      shopSignFrontSide: !!(W3.mats.signShop && W3.mats.signShop.side === THREE.FrontSide),
      signFrontQuads: W3.stats.signFrontQuads || 0, signBackQuads: W3.stats.signBackQuads || 0,
      stationSign: W3.stats.stationSign || null,
      wallMats: wallMats,
      treeSmooth: !!W3.stats.treeSmooth,
      sunRays: !!(A3.sunRays && A3.sunRays.isSprite), sunRaysVisible: !!(A3.sunRays && A3.sunRays.visible), beamG: !!A3.beamG,
      pedVariants: A3.pedMats ? A3.pedMats.length : 0, pedPoses: (A3.pedMats && A3.pedMats[0]) ? A3.pedMats[0].length : 0,
      pedShadows: A3.pedShadow ? A3.pedShadow.count : 0,
      trafficWheels: (A3.traf && A3.traf.wheels) ? A3.traf.wheels.count : 0,
      trafficHeads: (A3.traf && A3.traf.heads) ? A3.traf.heads.count : 0
    };
  },
  r3Info: function () {
    return {
      detail: W3.stats.detail || null,
      trees: W3.stats.trees || null,
      manholes: W3.stats.manholes || 0,
      roadWearVerts: W3.stats.roadWearVerts || 0,
      hillLayers: W3.hillLayers ? W3.hillLayers.length : 0,
      signalHeadY: W3.stats.signalHeadY || null,
      archBeamY: W3.stats.archBeamY || null,
      parkedInstanced: !!(A3.parked && A3.parked.count && A3.parked.mesh && A3.parked.mesh.isInstancedMesh),
      parkedCount: A3.parked ? A3.parked.count : 0,
      parkedTrisPerCar: A3.parked ? A3.parked.trisPerCar : 0,
      signGlow: !!(A3.signGlow && A3.signGlow.isPoints),
      signGlowVisible: !!(A3.signGlow && A3.signGlow.visible),
      skyDusk: !!(R3.skyDusk && R3.skyDusk.bg), skyNight: !!(R3.skyNight && R3.skyNight.bg),
      phase: RND.phase === undefined ? null : RND.phase,
      sound: S.sound, audioReady: !!audio,
      obbBase: 'z0+local',
      shopStandard: !!(W3.mats.wall_shop && W3.mats.wall_shop.isMeshStandardMaterial),
      headSpots: A3.headSpots ? A3.headSpots[0].intensity : 0,
      conesVisible: !!(A3.cones && A3.cones[0] && A3.cones[0].visible)
    };
  },
  r4Info: function () {
    var filt = (RND.canvas && RND.canvas.style) ? (RND.canvas.style.filter || '') : '';
    var aptMats = 0;
    for (var k in W3.mats) { if (k.indexOf('wall_aptT') === 0) { aptMats++; } }
    return {
      entrances: W3.stats.entrances || 0,
      entranceVerts: (W3.stats.detail && W3.stats.detail.entranceVerts) || 0,
      leafCards: W3.stats.leafCards || 0,
      leafUnlit: !!(W3.mats.leaf && W3.mats.leaf.isMeshBasicMaterial && W3.mats.leaf.map && W3.mats.leaf.alphaTest > 0),
      leafColor: W3.mats.leaf ? W3.mats.leaf.color.toArray() : null,
      tallAptMeshes: W3.stats.tallAptMeshes || 0, tallAptVerts: W3.stats.tallAptVerts || 0, tallAptMats: aptMats,
      drains: W3.stats.drainsPlaced || 0,
      hills: W3.hillLayers ? W3.hillLayers.length : 0,
      hillFollow: !!(W3.hillGroup && RND.cam && Math.abs(W3.hillGroup.position.x - RND.cam.position.x) < 0.05 && Math.abs(W3.hillGroup.position.z - RND.cam.position.z) < 0.05),
      skyW: (R3.skyDay && R3.skyDay.bg && R3.skyDay.bg.image) ? R3.skyDay.bg.image.width : 0,
      bloomSupported: RND.bloomSupported !== false, bloomBuilt: !!R3.bloom,
      bloomOn: !!(R3.bloom && RND.bloomOn && RND.volOn), bloomStrength: RND.bloomStrength || 0, bloomThreshold: RND.bloomThreshold || 0,
      grade: filt, halo: !!(A3.sunHalo && A3.sunHalo.isSprite),
      carParts: A3.carG ? A3.carG.children.length : 0,
      trafficHandles: (A3.traf && A3.traf.handles) ? A3.traf.handles.count : 0,
      roadFogFar: (R3.scene && R3.scene.fog) ? R3.scene.fog.far : 0
    };
  },
  clockInfo: function () { return { day: clockText(0, 0), dusk: clockText(1, 0), night: clockText(2, 0), plus10m: clockText(0, 600), now: clockText(S.night ? 2 : (S.dusk ? 1 : 0), S.t) }; },
  r7Info: function () {
    var sc = R3.scene;
    return {
      cloudDrift: RND.skyDrift || 0, bgRot: !!(sc && sc.backgroundRotation), cloudSpriteW: W3.stats.cloudSpriteW || 0,
      wireSubSegs: W3.stats.wireSubSegs || 0, wireOpacity: (W3.meshes.wires && W3.meshes.wires.material) ? W3.meshes.wires.material.opacity : 0,
      poleTransformers: W3.stats.poleTransformers || 0, poleInsulators: W3.stats.poleInsulators || 0, poleMain: W3.stats.poleMain || 0,
      wallConcWalls: W3.stats.wallConcWalls || 0, wallBrickWalls: W3.stats.wallBrickWalls || 0,
      aoWallVerts: W3.stats.aoWallVerts || 0, aoBldVerts: W3.stats.aoBldVerts || 0, aoPropVerts: W3.stats.aoPropVerts || 0,
      shelters: W3.stats.shelters || 0, plazaBollards: W3.stats.plazaBollards || 0, plazaBikes: W3.stats.plazaBikes || 0,
      plazaTactile: W3.stats.plazaTactile || 0, plazaBorder: W3.stats.plazaBorder || 0, bayMarks: W3.stats.bayMarks || 0,
      pedLamps: W3.stats.pedLamps || 0, pedSignalPoles: W3.stats.pedSignalPoles || 0, pedHeadMesh: !!W3.pedHead,
      tunnelCeilEmissive: W3.mats.tunnelCeil ? W3.mats.tunnelCeil.emissive.getHex() : 0, tunnelCeilIntensity: W3.mats.tunnelCeil ? W3.mats.tunnelCeil.emissiveIntensity : 0,
      shopEmissive: W3.mats.wall_shop ? W3.mats.wall_shop.emissive.getHex() : 0, shopIntensity: W3.mats.wall_shop ? W3.mats.wall_shop.emissiveIntensity : 0,
      clock: clockText(S.night ? 2 : (S.dusk ? 1 : 0), S.t), clockDom: (CP && CP.built && CP.state.lcdInfo) ? CP.state.lcdInfo.clock : '',
      shelterGlass: !!W3.mats.shelterGlass, routeBoard: !!W3.mats.routeBoard, laneArrows: W3.stats.laneArrows || 0,
      signalHeadY: W3.stats.signalHeadY || null
    };
  },
  stats: function () { return { calls: RND.stats.calls, tris: RND.stats.tris, frame: RND.frameNo, cameraPos: RND.cam ? [RND.cam.position.x, RND.cam.position.y, RND.cam.position.z] : null, camFov: RND.cam ? RND.cam.fov : 0 }; },
  r9Info: function () {
    return {
      bbox: M.bbox,
      overpassRoads: ovRoads.length,
      overpassList: ovRoads.map(function (r) { return { n: r.n, c: r.c, ly: r.ly, bh: r.ov.bh, heff: Math.round(r.ov.heff * 10) / 10, L: Math.round(r.ov.L) }; }),
      carY: S.car.carY || 0, onBridge: !!S.car.onBridge,
      landmarks: { station: M.landmarks.station, cgv: M.landmarks.cgv, chungmu: M.landmarks.chungmu, gokgyo: M.landmarks.gokgyo, geumgok: M.landmarks.geumgok },
      stationSign: W3.stats.stationSign || null, stationElevY: W3.stats.stationElevY || null,
      viaduct: W3.stats.viaduct || null, overpassStats: W3.stats.overpasses || null,
      r9Landmarks: W3.stats.r9Landmarks || null, schoolZoneDecals: W3.stats.schoolZoneDecals || 0,
      trainCars: A3.trainG ? A3.trainG.children.length : 0, trainY: (typeof TRAIN_Y !== 'undefined') ? TRAIN_Y : null,
      traffic: traffic.length, parked: parked.length, steerMaxLow: 0.56
    };
  },
  r10Info: function () {
    var L = getSignPlan().stats;
    var ns = W3.nameSignStats || {};
    var tr = TERR ? { w: TERR.w, h: TERR.hn, baseM: TERR.base, minM: TERR.min, maxM: TERR.max, rangeM: Math.round((TERR.max - TERR.min) * 10) / 10, carY: Math.round((S.car.carY || 0) * 100) / 100, terrainY: Math.round((S.car.terrainY !== undefined ? S.car.terrainY : TER(S.car.x, S.car.y)) * 100) / 100, slopePitchDeg: Math.round((S.car.slopePitch || 0) * 18000 / Math.PI) / 100, slopeSin: Math.round((S.car.slopeSin || 0) * 1000) / 1000 } : null;
    return {
      terrain: tr,
      signs: (function () {
        var sp = getSignPlan(), pl = { bld: 0, poi: 0, place: 0, gen: 0, unplaced: 0 }, sR = [], sS = [], un = [];
        for (var si = 0; si < sp.items.length; si++) {
          var it = sp.items[si];
          if (!it.placed) { pl.unplaced++; if (un.length < 8) { un.push(it.t + '/' + it.kind + '/' + it.bi); } continue; }
          pl[it.kind] = (pl[it.kind] || 0) + 1;
          if (it.kind === 'poi' && sR.length < 12 && (it.cls === 'rest' || it.cls === 'fast' || it.cls === 'cafe' || it.cls === 'bake')) { sR.push(it.t); }
          if (it.kind === 'poi' && sS.length < 12 && (it.cls === 'conv' || it.cls === 'mart' || it.cls === 'bank' || it.cls === 'pharm' || it.cls === 'med' || it.cls === 'shop' || it.cls === 'pub' || it.cls === 'public')) { sS.push(it.t); }
        }
        for (var kbi in sp.bldItems) { var arr = sp.bldItems[kbi]; for (var ai = 0; ai < arr.length; ai++) { if (arr[ai].generic && arr[ai].placed) { pl.gen++; } } }
        return { namedBuildings: L.osmNamedBuildings, namedPois: L.osmNamedPois, namedPlaces: L.osmNamedPlaces, planned: L.planned, placedWall: ns.placedWall || 0, placedPost: ns.placedPost || 0, placedTotal: (ns.placedWall || 0) + (ns.placedPost || 0), placedByKind: pl, dupSameName: L.dupSameName, attachedToBuilding: L.attachedToBuilding, generic: L.generic, uniqueTiles: L.uniqueTiles, pages: ns.atlasPages || SHOP_ATLASES.length, sampleRestaurants: sR, sampleShops: sS, unplacedNames: un };
      })(),
      car: { type: S.carType || 'suv', cars: A3.cars ? Object.keys(A3.cars) : [] },
      dpr: { base: RND.dprBase, scale: RND.qualityScale, applied: RND.dpr, adaptiveOn: RND.adaptiveOn !== false },
      audio: { dualOsc: !!(audio && audio.o2), am: !!(audio && audio.lfo), noise: !!(audio && audio.noise) }
    };
  },
  // round 13 API: steering/wheel gear-ratio state + cinematic look diagnostics
  state: function () {
    var c = S.car;
    return {
      st: S.state, mode: S.mode, view: S.view, phase: S.night ? 2 : (S.dusk ? 1 : 0), rain: !!S.rain,
      kmh: Math.round(Math.abs(c.v) * 36) / 10, v: Math.round(c.v * 1000) / 1000,
      x: Math.round(c.x * 100) / 100, y: Math.round(c.y * 100) / 100, a: Math.round(c.a * 10000) / 10000, camYaw: S.camYaw,
      wheelAngle: c.steer, wheelAngleDeg: c.wheelAngleDeg || 0, steeringWheelDeg: c.steerWheelDeg || 0, steerRatio: c.steerRatio || STEER_RATIO,
      steerMaxDeg: (c.steerMax || 0) * RAD2DEG, steeringWheelMaxDeg: c.steerWheelMaxDeg || 0, steeringWheelVel: c.steerWheelVel || 0,
      yawRateDeg: Math.round((c.yawRate || 0) * 1800 / Math.PI) / 10, latAcc: Math.round((c.latAcc || 0) * 100) / 100,
      onRoad: !!c.onRoad, carY: Math.round((c.carY || 0) * 1000) / 1000,
      shake: Math.round((S.shake || 0) * 1000) / 1000, shakeDrive: Math.round((S.shakeDrive || 0) * 1000) / 1000, shakeLevel: Math.round((S.shakeLevel || 0) * 1000) / 1000,
      camShake: S._camShake || 0, motionBlur: Math.round((RND.motionBlur || 0) * 10000) / 10000,
      fps: RND.fps || 0, frameNo: RND.frameNo || 0
    };
  },
  r13Info: function () {
    var c = S.car, P = A3.spray;
    var sp = null;
    if (P) { sp = { alive: P.alive, maxAlive: P.maxAlive, spawnedWater: P.spawnedWater, spawnedDust: P.spawnedDust, n: P.n }; }
    var frontPivot = null;
    if (A3.wheels) { for (var i = 0; i < A3.wheels.length; i++) { if (A3.wheels[i].steer) { frontPivot = A3.wheels[i].pivot.rotation.y; break; } } }
    return {
      steering: { wheelAngleDeg: c.wheelAngleDeg || 0, steeringWheelDeg: c.steerWheelDeg || 0, steerRatio: c.steerRatio || STEER_RATIO, steerMaxDeg: (c.steerMax || 0) * RAD2DEG, steeringWheelVel: c.steerWheelVel || 0,
        frontWheelPivotRotY: frontPivot, wheelMeshMatchesPhysics: frontPivot !== null ? Math.abs(frontPivot + c.steer) < 1e-6 : null },
      domWheelTransform: (DOM3.el && DOM3.el.wheelSvg) ? DOM3.el.wheelSvg.style.transform : (CP && CP.built ? ('rotate(' + Math.round((-CP.parts.wheelSpin.rotation.z / DEG) * 10) / 10 + 'deg)') : null),
      motionBlur: RND.motionBlur || 0, motionBlurTarget: RND.motionBlurTarget || 0,
      cameraShake: { drive: S.shakeDrive || 0, impulse: S.shake || 0, level: S.shakeLevel || 0, camShake: S._camShake || 0 },
      grade: RND.gradeP ? { bright: RND.gradeP.bright, contrast: RND.gradeP.contrast, sat: RND.gradeP.sat, gain: RND.gradeP.gain.slice(), shadow: RND.gradeP.shadow.slice(), halo: RND.gradeP.halo } : null,
      bloom: R3.bloom ? { built: true, halo: RND.haloStrength, strength: RND.bloomStrength, threshold: RND.bloomThreshold, hasHaloRT: !!R3.bloom.rtHaloA, compositeBlur: R3.bloom.matComp.uniforms.blur.value, compositeHalo: R3.bloom.matComp.uniforms.halo.value } : { built: false },
      fogSun: RND.fogSun ? { mix: RND.fogSun.mix.value, dir: [RND.fogSun.dir.value.x, RND.fogSun.dir.value.y, RND.fogSun.dir.value.z], color: RND.fogSun.color.value.getHex() } : null,
      fogScatterMats: RND.fogScatterMats || 0, procNoiseMats: RND.procNoiseMats || 0,
      spray: sp, canvasFilter: (RND.canvas && RND.canvas.style) ? RND.canvas.style.filter : null,
      sun: { elDeg: (S.night ? 38 : (S.dusk ? (typeof DUSK_EL !== 'undefined' ? DUSK_EL : 0) : SUN_EL)) * RAD2DEG, intensity: A3.sun ? A3.sun.intensity : 0 },
      toneMapping: RND.renderer ? RND.renderer.toneMapping : null, toneMappingExposure: RND.renderer ? RND.renderer.toneMappingExposure : 0,
      renderer: { calls: RND.stats.calls, tris: RND.stats.tris }
    };
  },
  // round 14 API: 3D cockpit diagnostics + cabin functions + raycaster interaction
  r14Info: function () { return (typeof cpInfo === 'function') ? cpInfo() : { built: false }; },
  // round 15 API: world / sky / facade / road / leaf-cluster diagnostics
  r15Info: function () {
    var leafM = W3.mats.leaf, roadM = W3.mats.road, sm = A3.skyDome;
    var wallStd = 0, wallCount = 0;
    for (var k in W3.mats) { if (k.indexOf('wall_') === 0) { wallCount++; if (W3.mats[k].isMeshStandardMaterial) { wallStd++; } } }
    var fa = (typeof FACADES !== 'undefined') ? FACADES : null;
    var fres = null;
    if (fa) { fres = {}; for (var kk in fa) { fres[kk] = (fa[kk].day[0] && fa[kk].day[0].image) ? fa[kk].day[0].image.width : 0; } }
    return {
      leaf: {
        shader: !!(leafM && leafM.isShaderMaterial), alphaDiscard: !!(leafM && leafM.isShaderMaterial),
        atlas: (leafM && leafM.uniforms && leafM.uniforms.uMap && leafM.uniforms.uMap.value && leafM.uniforms.uMap.value.image) ? [leafM.uniforms.uMap.value.image.width, leafM.uniforms.uMap.value.image.height] : null,
        cards: W3.stats.leafCards || 0, branches: W3.stats.treeBranches || null, ao: W3.stats.treeAO || 0, grassTufts: W3.stats.grassTufts || 0, attach: W3.stats.leafAttach || null,
        swayUniform: !!(leafM && leafM.uniforms && leafM.uniforms.uTime), time: leafM && leafM.uniforms ? leafM.uniforms.uTime.value : 0,
        sunAmt: leafM && leafM.uniforms ? leafM.uniforms.uSunAmt.value : 0, wind: leafM && leafM.uniforms ? leafM.uniforms.uWind.value : 0,
        species: ['broadleaf', 'ginkgo', 'cherry', 'pine']
      },
      sky: sm ? {
        dome: true, fbm: true, radius: sm.geometry.parameters.radius, time: sm.material.uniforms.uTime.value, phase: sm.material.uniforms.uPhase.value,
        rain: sm.material.uniforms.uRain.value, coverage: sm.material.uniforms.uCoverage.value, sunDisc: sm.material.uniforms.uSunDisc.value,
        moonAmt: sm.material.uniforms.uMoonAmt.value,
        followsCam: RND.cam ? (Math.abs(sm.position.x - RND.cam.position.x) < 0.01 && Math.abs(sm.position.z - RND.cam.position.z) < 0.01) : false
      } : { dome: false },
      road: roadM ? { standard: !!roadM.isMeshStandardMaterial, normalMap: !!roadM.normalMap, roughnessMap: !!roadM.roughnessMap, wetNormal: !!(W3.mats.roadWet && W3.mats.roadWet.normalMap), tex: (W3.texAsphalt && W3.texAsphalt.image) ? [W3.texAsphalt.image.width, W3.texAsphalt.image.height] : null, markNoise: !!(W3.mats.mark && W3.mats.mark.userData && W3.mats.mark.userData.procNoise) } : null,
      facades: fa ? { res: fres, normal: !!(fa.office.nrm && fa.office.nrm[0]), rough: !!(fa.office.rgh && fa.office.rgh[0]), standardMats: wallStd, wallMats: wallCount } : null,
      roofProps: W3.stats.roofProps || null,
      stats: { calls: RND.stats.calls, tris: RND.stats.tris }
    };
  },
  treesNear: function (x, y, rad) {
    var out = [];
    for (var i = 0; i < trees.length; i++) {
      var t = trees[i];
      if (Math.hypot(t.x - x, t.y - y) < (rad || 30)) { out.push({ i: i, x: Math.round(t.x * 10) / 10, y: Math.round(t.y * 10) / 10, h: t.h, r: t.r, gk: !!t.gk, bare: !!t.bare, s: t.s }); }
    }
    return out;
  },
  cycleHeadlight: function () { return cycleHeadlight(); },
  setHeadMode: function (m) { S.headMode = ((m | 0) % 4 + 4) % 4; if (typeof applySky === 'function') { applySky(); } return S.headMode; },
  pressHorn: function (down, holdSec) { pressHorn(!!down, holdSec); return hornActive(); },
  headlightOn: function () { return headlightOn(); },
  highBeamOn: function () { return highBeamOn(); },
  pickAt: function (x, y) { return (typeof cpPickNDC === 'function') ? cpPickNDC((x / Math.max(1, RND.w)) * 2 - 1, -((y / Math.max(1, RND.h)) * 2 - 1)) : null; },
  clickAt: function (x, y) { return (typeof cpClickAtPx === 'function') ? cpClickAtPx(x, y) : null; },
  doCockpitAction: function (name) { return (typeof performCockpitAction === 'function') ? performCockpitAction(name) : false; },
  cockpitTick: function (dt) { if (typeof updateCockpit3D === 'function') { updateCockpit3D(dt || 0.033); } return true; },
  audioProbe: function () {
    if (typeof initAudio === 'function' && AC === null) { try { initAudio(); } catch (e0) { } }
    if (typeof audio !== 'undefined' && audio && audio.horn) {
      try { if (audio.horn.g.gain.value !== undefined) { return { ready: !!AC, horn: true, gain: Math.round(audio.horn.g.gain.value * 10000) / 10000, o1: Math.round(audio.horn.o1.frequency.value), o2: Math.round(audio.horn.o2.frequency.value), state: AC ? AC.state : '' }; } } catch (e1) { }
    }
    return { ready: !!(typeof AC !== 'undefined' && AC), horn: !!(typeof audio !== 'undefined' && audio && audio.horn), gain: null, state: (typeof AC !== 'undefined' && AC) ? AC.state : '' };
  },
  sprayProbe: function () {
    var P = A3.spray; if (!P) { return []; }
    var out = [];
    for (var i = 0; i < P.n && out.length < 10; i++) { if (P.life[i] > 0) { out.push({ i: i, x: P.px[i], y: P.py[i], z: P.pz[i], vy: P.vy[i], life: P.life[i], kind: P.kind[i] }); } }
    return out;
  },
  RND: RND, A3: A3, W3: W3, DOM3: DOM3, R3: R3, CP: CP
};

function boot() {
  var cv = document.getElementById('cv');
  if (!cv) { return; }
  S.touch = (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) || ('ontouchstart' in window);
  init({ W: window.innerWidth, H: window.innerHeight });
  buildHudDOM();
  initRenderer3D(cv);

  RND.dprBase = Math.min(window.devicePixelRatio || 1, 1.5);
  RND.qualityScale = 1;
  function applySize() {
    var w = window.innerWidth, h = window.innerHeight;
    RND.dprBase = Math.min(window.devicePixelRatio || 1, 1.5);
    var dpr = Math.max(0.6, Math.min(1.5, RND.dprBase * (RND.qualityScale || 1)));
    RND.w = w; RND.h = h; RND.dpr = dpr;
    RND.renderer.setPixelRatio(dpr);
    RND.renderer.setSize(w, h, false);
    layoutHud();
    var wide = w >= 900 || w > h * 1.15;
    if (wide) { document.documentElement.setAttribute('data-wide', ''); } else { document.documentElement.removeAttribute('data-wide'); }
  }
  applySize();
  window.addEventListener('resize', applySize);

  var MOVEK = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'];
  window.addEventListener('keydown', function (e) {
    var c = e.code;
    if (AC === null) { initAudio(); }
    if (c === 'ArrowUp' || c === 'ArrowDown' || c === 'ArrowLeft' || c === 'ArrowRight' || c === 'Space') { e.preventDefault(); }
    if (S.state === 'start') {
      if (c === 'Enter') {
        var ae = document.activeElement;
        if (ae && ae.tagName === 'BUTTON' && ae.closest && ae.closest('#start')) { return; }
        OD_startGame('free');
      }
      else if (c === 'KeyV') { toggleCarType(); }
      else if (c === 'KeyT') { toggleRain(); }
      else if (c === 'KeyG') { toggleRadio(); }
      else if (c.indexOf('Digit') === 0) {
        var dgi = parseInt(c.slice(5), 10);
        if (dgi >= 1 && dgi <= LM_SPOTS.length) { OD_teleport(LM_SPOTS[dgi - 1][0]); }
        else if (dgi === 6) { OD_startGame('mission'); }
      }
      else if (MOVEK.indexOf(c) >= 0 || c === 'KeyW' || c === 'KeyA' || c === 'KeyS' || c === 'KeyD') { kbdHold[c] = true; S.keys[c] = true; }
      return;
    }
    kbdHold[c] = true;
    OD_setKey(c, true);
    if (MOVEK.indexOf(c) >= 0) { applyTouchKeys(); }
  });
  window.addEventListener('keyup', function (e) {
    var c = e.code;
    kbdHold[c] = false;
    OD_setKey(c, false);
    if (MOVEK.indexOf(c) >= 0) { applyTouchKeys(); }
  });
  window.addEventListener('blur', function () { OD_blur(); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && S.state === 'drive') { S.state = 'paused'; syncUI(); }
  });

  function bind(id, fn) { var el = document.getElementById(id); if (el) { el.addEventListener('click', function (ev) { ev.preventDefault(); fn(); }); } }
  bind('btn-free', function () { OD_startGame('free'); });
  bind('btn-mission', function () { OD_startGame('mission'); });
  for (var lmi = 0; lmi < LM_SPOTS.length; lmi++) {
    (function (key) { bind('lm-' + key, function () { OD_teleport(key); }); })(LM_SPOTS[lmi][0]);
  }
  bind('btn-resume', function () { togglePause(); });
  bind('btn-restart', function () { OD_startGame(S.mode); });
  bind('btn-quit', function () { S.state = 'start'; S.keys = {}; touchPtrs = {}; kbdHold = {}; placeCarAtStart(); syncUI(); });
  bind('btn-again', function () { OD_startGame(S.mode === 'mission' ? 'mission' : 'free'); });
  bind('btn-free2', function () { OD_startGame('free'); });
  bind('btn-night', function () { toggleNight(); applySky(); syncUI(); });
  bind('btn-fill', function () { toggleFill(); applyFillVisibility(); });
  bind('btn-fill2', function () { toggleFill(); applyFillVisibility(); });
  bind('btn-shadow', function () { toggleShadow(); });
  bind('btn-vol', function () { toggleVol(); });
  bind('btn-sound', function () { toggleSound(); });
  bind('btn-sound2', function () { toggleSound(); });
  bind('btn-car', function () { toggleCarType(); });
  bind('btn-rain', function () { toggleRain(); });
  bind('btn-radio', function () { toggleRadio(); });
  function saveTripState() { lsSet('onyang3d_odo', S.odo.toFixed(3)); lsSet('onyang3d_trip', S.trip.toFixed(3)); lsSet('onyang3d_fuel', S.fuel.toFixed(3)); }
  window.addEventListener('pagehide', saveTripState);
  window.addEventListener('beforeunload', saveTripState);
  document.addEventListener('visibilitychange', function () { if (document.hidden) { saveTripState(); } });
  document.addEventListener('pointerdown', function () { if (AC === null) { initAudio(); } }, true);
  syncUI();

  var last = 0, fpsFrames = 0, fpsTime = 0, fpsLowN = 0, fpsHighN = 0;
  RND.adaptiveOn = true;
  function loop(ts) {
    if (!last) { last = ts; }
    var dt = Math.min(0.05, Math.max(0.0001, (ts - last) / 1000)); last = ts;
    // round 10 (NEONBAY ladder): adaptive resolution — fps < 48 on 3 checks in a row -> scale x0.85 (floor 0.6);
    // fps > 58 on 8 checks in a row -> scale x1.1 (cap 1.0). Each check is 0.5 s. Logic/tests unaffected.
    if (RND.adaptiveOn !== false) {
      fpsFrames++; fpsTime += dt;
      if (fpsTime >= 0.5) {
        var fps = fpsFrames / fpsTime; fpsFrames = 0; fpsTime = 0;
        RND.fps = Math.round(fps);
        if (fps < 48) {
          fpsHighN = 0; fpsLowN++;
          if (fpsLowN >= 3) { fpsLowN = 0; if (RND.qualityScale > 0.6) { RND.qualityScale = Math.max(0.6, RND.qualityScale * 0.85); applySize(); } }
        } else if (fps > 58) {
          fpsLowN = 0; fpsHighN++;
          if (fpsHighN >= 8) { fpsHighN = 0; if (RND.qualityScale < 1) { RND.qualityScale = Math.min(1, RND.qualityScale * 1.1); applySize(); } }
        } else { fpsLowN = 0; fpsHighN = 0; }
      }
    }
    try {
      if (S.state === 'drive') { OD_step(dt); }
      else if (S.state === 'start') { S.t += dt; }
      updateAudio();
      render3D(dt);
      updateHud(dt);
    } catch (err) {
      if (window.console && console.warn) { console.warn('frame', err && err.message); }
    }
    window.requestAnimationFrame(loop);
  }
  window.requestAnimationFrame(loop);
}
if (typeof document !== 'undefined' && document.getElementById) {
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot); } else { boot(); }
}
