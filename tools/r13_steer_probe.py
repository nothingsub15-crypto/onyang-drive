#!/usr/bin/env python3
"""Round 13 steering feel probe (quickjs logic build, no browser).

Drives the car on a long straight (시민로, 487 m straight) and measures, for 20 / 30 / 50 / 70 / 100 km/h:
  - speed-sensitive max road-wheel angle (deg) and max steering-wheel angle (deg)
  - time to reach 90% of the steering lock (key press response)
  - time to turn 90 deg of heading
  - max steering-wheel angular velocity (deg/s) — "휙휙" check
  - steady yaw rate (deg/s), turning radius (m), lateral acceleration (m/s^2) in the on-road window (t 0.4–0.9 s)
  - steering wheel degrees vs front wheel degrees ratio (must equal STEER_RATIO)
Usage: python3 tools/r13_steer_probe.py
"""
import sys, os, json

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import jsrun3d as jsrun

JS = r'''(function(){
  var rr = null;
  for (var k = 0; k < OD.M.roads.length; k++) { if (OD.M.roads[k].n === '시민로' && !OD.M.roads[k].br) { rr = OD.M.roads[k]; break; } }
  var p = rr.p, i0 = 1;
  var px = p[2*i0], py = p[2*i0+1];
  var hx = p[2*i0+2] - px, hy = p[2*i0+3] - py, ha = Math.atan2(hx, hy);
  function trial(kmh, steerKey, frames) {
    OD.startGame("free"); OD.placeCar(px, py, ha); OD.S.camYaw = ha; OD.S.car.v = kmh/3.6;
    OD.setKey("ArrowUp", true); OD.setKey("ArrowDown", false); OD.setKey("ArrowLeft", false); OD.setKey("ArrowRight", false);
    var targetV = kmh / 3.6;
    var t = 0, maxSteer = 0, steerMaxAtSpeed = 0, tSteer90 = null, tYaw90 = null, tYaw45 = null, maxWheelVel = 0, prevSteer = OD.S.car.steer, maxYaw = 0;
    var a0 = OD.S.car.a, yawSum = 0, cnt = 0, offAt = null, wheelRatioErr = 0, swMax = 0;
    for (var i = 0; i < frames; i++) {
      var c = OD.S.car;
      OD.setKey("ArrowUp", c.v < targetV); OD.setKey("ArrowDown", c.v > targetV + 0.5); OD.setKey(steerKey, true);
      OD.step(1/60); t += 1/60;
      var ds = Math.abs(c.steer - prevSteer) / (1/60); if (ds > maxWheelVel) maxWheelVel = ds; prevSteer = c.steer;
      if (Math.abs(c.steer) > maxSteer) maxSteer = Math.abs(c.steer);
      if (c.onRoad && c.steerMax > steerMaxAtSpeed) steerMaxAtSpeed = c.steerMax;
      if (tSteer90 === null && Math.abs(c.steer) >= 0.9 * (c.steerMax || 1)) tSteer90 = t;
      var da = c.a - a0; while (da > Math.PI) da -= 6.2831853; while (da < -Math.PI) da += 6.2831853;
      if (tYaw90 === null && Math.abs(da) >= Math.PI / 2) tYaw90 = t;
      if (tYaw45 === null && Math.abs(da) >= Math.PI / 4) tYaw45 = t;
      if (offAt === null && !c.onRoad) offAt = t;
      if (t > 0.4 && t < 0.9 && c.onRoad) { yawSum += Math.abs(c.yawRate); cnt++; }
      if (Math.abs(c.yawRate) > maxYaw) maxYaw = Math.abs(c.yawRate);
      if (c.steerWheelDeg !== undefined) { if (Math.abs(c.steerWheelDeg) > swMax) swMax = Math.abs(c.steerWheelDeg);
        if (c.wheelAngleDeg) { var e = Math.abs(c.steerWheelDeg / c.wheelAngleDeg - (c.steerRatio || 0)); if (e > wheelRatioErr) wheelRatioErr = e; } }
    }
    OD.setKey("ArrowUp", false); OD.setKey("ArrowDown", false); OD.setKey(steerKey, false);
    var c = OD.S.car, steady = yawSum / Math.max(1, cnt);
    var avgKmh = (kmh + Math.round(c.v * 36) / 10) / 2;
    return {
      kmh: kmh, kmhEnd: Math.round(c.v * 36) / 10, offAt: offAt === null ? null : Math.round(offAt * 100) / 100,
      steerMaxDeg: Math.round(steerMaxAtSpeed * 1800 / Math.PI) / 10, maxSteerDeg: Math.round(maxSteer * 1800 / Math.PI) / 10,
      maxSteerWheelDeg: Math.round(swMax * 10) / 10,
      tSteer90: tSteer90 === null ? null : Math.round(tSteer90 * 1000) / 1000,
      tYaw45: tYaw45 === null ? null : Math.round(tYaw45 * 1000) / 1000,
      tYaw90: tYaw90 === null ? null : Math.round(tYaw90 * 1000) / 1000,
      rackRadS: Math.round(maxWheelVel * 1000) / 1000,
      wheelDegS: Math.round(maxWheelVel * (c.steerRatio || 0) * 180 / Math.PI) || null,
      steadyYawDegS: Math.round(steady * 1800 / Math.PI) / 10, maxYawDegS: Math.round(maxYaw * 1800 / Math.PI) / 10,
      radius: steady > 0.01 ? Math.round(kmh / 3.6 / steady * 10) / 10 : null, latAcc: Math.round(kmh / 3.6 * steady * 100) / 100,
      steerRatio: c.steerRatio || null, ratioErr: Math.round(wheelRatioErr * 10000) / 10000, yawDeg: Math.round(Math.abs(c.a - a0) * 180 / Math.PI)
    };
  }
  var out = [];
  var ks = [20, 30, 50, 70, 100];
  for (var i = 0; i < ks.length; i++) { out.push(trial(ks[i], "ArrowRight", 75)); }
  out.push(trial(30, "ArrowLeft", 75));
  // hands-off caster centering after a turn: steer right at 30 km/h then release and measure the wheel return time
  OD.startGame("free"); OD.placeCar(px, py, ha); OD.S.camYaw = ha; OD.S.car.v = 30 / 3.6;
  OD.setKey("ArrowRight", true); OD.setKey("ArrowUp", true);
  for (var i2 = 0; i2 < 30; i2++) { OD.step(1/60); }
  var s0 = Math.abs(OD.S.car.steer);
  OD.setKey("ArrowRight", false); OD.setKey("ArrowUp", false);
  var tRet = null, maxRetVel = 0, prevSt = OD.S.car.steer, tRet90 = null;
  for (var j = 0; j < 240; j++) {
    OD.step(1/60);
    var v = Math.abs(OD.S.car.steer - prevSt) / (1/60); if (v > maxRetVel) maxRetVel = v; prevSt = OD.S.car.steer;
    if (tRet90 === null && Math.abs(OD.S.car.steer) < s0 * 0.1) tRet90 = (j + 1) / 60;
    if (tRet === null && Math.abs(OD.S.car.steer) < 0.02) tRet = (j + 1) / 60;
  }
  out.push({ casterReturn: { startSteerDeg: Math.round(s0 * 1800 / Math.PI) / 10, tReturn90: tRet90, tReturn: tRet, maxReturnRadS: Math.round(maxRetVel * 1000) / 1000, maxReturnWheelDegS: Math.round(maxRetVel * (OD.S.car.steerRatio || 0) * 180 / Math.PI) || null, endSteer: Math.round(OD.S.car.steer * 10000) / 10000 } });
  // keyboard tap: 1 frame key press at standstill — the wheel must move only a few degrees, never snap to lock
  OD.startGame("free"); OD.placeCar(px, py, ha); OD.S.camYaw = ha; OD.S.car.v = 0;
  OD.setKey("ArrowRight", true); OD.step(1/60); OD.setKey("ArrowRight", false);
  function swDeg() { var c = OD.S.car; return c.steerWheelDeg !== undefined ? Math.abs(c.steerWheelDeg) : Math.abs(c.steer * 180 / Math.PI) / 0.56 * 110; }
  var tapOne = swDeg(), tapPeak = tapOne;
  for (var q = 0; q < 90; q++) { OD.step(1/60); if (swDeg() > tapPeak) tapPeak = swDeg(); }
  out.push({ tap: { oneFrameSteeringWheelDeg: Math.round(tapOne * 10) / 10, peakSteeringWheelDeg: Math.round(tapPeak * 10) / 10, settleSteer: Math.round(OD.S.car.steer * 10000) / 10000 } });
  // full-lock hold at standstill: wheel angle reached and lock ratio
  OD.startGame("free"); OD.placeCar(px, py, ha); OD.S.camYaw = ha; OD.S.car.v = 0;
  OD.setKey("ArrowRight", true); for (var w = 0; w < 120; w++) { OD.step(1/60); }
  var cLock = OD.S.car;
  out.push({ lockRight: { wheelAngleDeg: cLock.wheelAngleDeg !== undefined ? Math.round(cLock.wheelAngleDeg * 10) / 10 : Math.round(cLock.steer * 1800 / Math.PI) / 10, steeringWheelDeg: cLock.steerWheelDeg !== undefined ? Math.round(cLock.steerWheelDeg * 10) / 10 : null, ratio: cLock.steerRatio || null } });
  OD.setKey("ArrowRight", false); OD.setKey("ArrowLeft", true); for (var w2 = 0; w2 < 200; w2++) { OD.step(1/60); }
  var cLockL = OD.S.car;
  out.push({ lockLeft: { wheelAngleDeg: cLockL.wheelAngleDeg !== undefined ? Math.round(cLockL.wheelAngleDeg * 10) / 10 : Math.round(cLockL.steer * 1800 / Math.PI) / 10, steeringWheelDeg: cLockL.steerWheelDeg !== undefined ? Math.round(cLockL.steerWheelDeg * 10) / 10 : null } });
  OD.setKey("ArrowLeft", false);
  return JSON.stringify(out);
})()'''


def main():
    ctx = jsrun.new_ctx(1280, 720)
    res = json.loads(ctx.eval(JS))
    for r in res:
        print(json.dumps(r, ensure_ascii=False))


if __name__ == '__main__':
    main()
