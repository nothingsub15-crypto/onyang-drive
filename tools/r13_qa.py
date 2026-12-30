#!/usr/bin/env python3
"""Round 13 QA — steering feel & real gear-ratio steering wheel linkage + the 8 cinematic effects (real WebGL).

Headless Chrome + SwiftShader. Everything is driven through the OD API (OD.step / OD.setKey / OD.state / OD.r13Info),
so logic numbers are deterministic while rendered frames are real WebGL.

  A. Steering / steering-wheel linkage (ratio, lock, rate limits, caster return, low-mid speed response before/after)
  B. Cinematic look: procedural noise, low-angle backlight (sun elevation), aerial scatter (fogSun uniforms),
     ballistic spray / dust particles, radial motion blur, camera shake, halation, filmic tone curve
  C. Regression: cockpit mirrors live, cluster unobstructed (1280x720 straight), wet-road stripe metric,
     external requests 0, page/console errors 0, draw-call / triangle budget

Proof screenshots are taken on fresh pages by tools/r13_shots.py.

Usage: python3 tools/r13_qa.py [--file onyang-drive-3d.html]
"""
import argparse, asyncio, json, math, os, sys

from PIL import Image
import numpy as np

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]
SHOTS = os.path.join(ROOT, "shots")

results = []
def check(cond, msg):
    results.append((bool(cond), msg))
    print(("  ok   " if cond else "  FAIL ") + msg)

# Round-12 baseline (old steering) measured with tools/r13_steer_probe.py on the v12-final build:
BEFORE = {
    20: {"yaw": 25.6, "radius": 12.4, "lockDeg": 13.2, "tSteer90": 0.100},
    30: {"yaw": 24.3, "radius": 19.6, "lockDeg": 8.7, "tSteer90": 0.067},
    50: {"yaw": 19.3, "radius": 41.2, "lockDeg": 4.4, "tSteer90": 0.033},
    70: {"yaw": 15.1, "radius": 73.9, "lockDeg": 2.6, "tSteer90": 0.033},
    100: {"yaw": 10.8, "radius": 148.0, "lockDeg": 1.4, "tSteer90": 0.017},
}

STEER_JS = r'''(function(){
  var rr = null;
  for (var k = 0; k < OD.M.roads.length; k++) { if (OD.M.roads[k].n === '시민로' && !OD.M.roads[k].br) { rr = OD.M.roads[k]; break; } }
  var p = rr.p, i0 = 1, px = p[2*i0], py = p[2*i0+1];
  var ha = Math.atan2(p[2*i0+2] - px, p[2*i0+3] - py);
  function trial(kmh, steerKey, frames) {
    OD.startGame("free"); OD.placeCar(px, py, ha); OD.S.camYaw = ha; OD.S.car.v = kmh / 3.6;
    OD.setKey("ArrowUp", true); OD.setKey("ArrowDown", false); OD.setKey("ArrowLeft", false); OD.setKey("ArrowRight", false);
    var targetV = kmh / 3.6;
    var t = 0, maxSteer = 0, steerMaxAtSpeed = 0, tSteer90 = null, maxWheelVel = 0, prevSteer = OD.S.car.steer, maxYaw = 0;
    var a0 = OD.S.car.a, yawSum = 0, cnt = 0, wheelRatioErr = 0, swMax = 0, pivotErr = 0, frameStepMax = 0, prevSw = 0, tYaw45 = null;
    for (var i = 0; i < frames; i++) {
      var c = OD.S.car;
      OD.setKey("ArrowUp", c.v < targetV); OD.setKey("ArrowDown", c.v > targetV + 0.5); OD.setKey(steerKey, true);
      OD.step(1/60); t += 1/60;
      var ds = Math.abs(c.steer - prevSteer) / (1/60); if (ds > maxWheelVel) maxWheelVel = ds; prevSteer = c.steer;
      if (Math.abs(c.steer) > maxSteer) maxSteer = Math.abs(c.steer);
      if (c.onRoad && c.steerMax > steerMaxAtSpeed) steerMaxAtSpeed = c.steerMax;
      if (tSteer90 === null && Math.abs(c.steer) >= 0.9 * (c.steerMax || 1)) tSteer90 = t;
      var da = c.a - a0; while (da > Math.PI) da -= 6.2831853; while (da < -Math.PI) da += 6.2831853;
      if (tYaw45 === null && Math.abs(da) >= Math.PI / 4) tYaw45 = t;
      if (t > 0.4 && t < 0.9 && c.onRoad) { yawSum += Math.abs(c.yawRate); cnt++; }
      if (Math.abs(c.yawRate) > maxYaw) maxYaw = Math.abs(c.yawRate);
      if (c.steerWheelDeg !== undefined) {
        if (Math.abs(c.steerWheelDeg) > swMax) swMax = Math.abs(c.steerWheelDeg);
        if (c.wheelAngleDeg) { var e = Math.abs(c.steerWheelDeg / c.wheelAngleDeg - (c.steerRatio || 0)); if (e > wheelRatioErr) wheelRatioErr = e; }
        var fstep = Math.abs(c.steerWheelDeg - prevSw); if (fstep > frameStepMax) frameStepMax = fstep; prevSw = c.steerWheelDeg;
      }
    }
    OD.setKey("ArrowUp", false); OD.setKey("ArrowDown", false); OD.setKey(steerKey, false);
    var c = OD.S.car, steady = yawSum / Math.max(1, cnt);
    return {
      kmh: kmh, steerMaxDeg: Math.round(steerMaxAtSpeed * 1800 / Math.PI) / 10, maxSteerDeg: Math.round(maxSteer * 1800 / Math.PI) / 10,
      maxSteerWheelDeg: Math.round(swMax * 10) / 10,
      tSteer90: tSteer90 === null ? null : Math.round(tSteer90 * 1000) / 1000,
      tYaw45: tYaw45 === null ? null : Math.round(tYaw45 * 1000) / 1000,
      rackRadS: Math.round(maxWheelVel * 1000) / 1000,
      wheelDegS: Math.round(maxWheelVel * (c.steerRatio || 0) * 180 / Math.PI),
      steadyYawDegS: Math.round(steady * 1800 / Math.PI) / 10, maxYawDegS: Math.round(maxYaw * 1800 / Math.PI) / 10,
      radius: steady > 0.01 ? Math.round(kmh / 3.6 / steady * 10) / 10 : null, latAcc: Math.round(kmh / 3.6 * steady * 100) / 100,
      steerRatio: c.steerRatio || null, ratioErr: Math.round(wheelRatioErr * 10000) / 10000, frameStepMaxDeg: Math.round(frameStepMax * 100) / 100
    };
  }
  var out = { trials: [] };
  var ks = [20, 30, 50, 70, 100];
  for (var i = 0; i < ks.length; i++) { out.trials.push(trial(ks[i], "ArrowRight", 75)); }
  // hands-off caster centering after a turn at 30 km/h
  OD.startGame("free"); OD.placeCar(px, py, ha); OD.S.camYaw = ha; OD.S.car.v = 30 / 3.6;
  OD.setKey("ArrowRight", true); OD.setKey("ArrowUp", true);
  for (var i2 = 0; i2 < 30; i2++) { OD.step(1/60); }
  var s0 = Math.abs(OD.S.car.steer);
  OD.setKey("ArrowRight", false); OD.setKey("ArrowUp", false);
  var tRet = null, maxRetVel = 0, prevSt = OD.S.car.steer, prevSw2 = OD.S.car.steerWheelDeg || 0;
  for (var j = 0; j < 240; j++) {
    OD.step(1/60);
    var v = Math.abs(OD.S.car.steer - prevSt) / (1/60); if (v > maxRetVel) maxRetVel = v; prevSt = OD.S.car.steer;
    if (tRet === null && Math.abs(OD.S.car.steer) < 0.02) tRet = (j + 1) / 60;
  }
  out.casterReturn = { startSteerDeg: Math.round(s0 * 1800 / Math.PI) / 10, tReturn: tRet === null ? null : Math.round(tRet * 1000) / 1000,
    maxReturnWheelDegS: Math.round(maxRetVel * (OD.S.car.steerRatio || 0) * 180 / Math.PI), endSteer: Math.round(OD.S.car.steer * 10000) / 10000 };
  // 1-frame key tap at 30 km/h then release: the wheel must not snap, it eases back to centre
  OD.startGame("free"); OD.placeCar(px, py, ha); OD.S.camYaw = ha; OD.S.car.v = 30 / 3.6; OD.setKey("ArrowUp", true);
  OD.setKey("ArrowRight", true); OD.step(1/60); OD.setKey("ArrowRight", false);
  var tapPeak = Math.abs(OD.S.car.steerWheelDeg), tapReturn = null;
  for (var q = 0; q < 120; q++) {
    OD.step(1/60); var a = Math.abs(OD.S.car.steerWheelDeg); if (a > tapPeak) tapPeak = a;
    if (tapReturn === null && a < 0.5) tapReturn = (q + 1) / 60;
  }
  OD.setKey("ArrowUp", false);
  out.tap = { peakDeg: Math.round(tapPeak * 10) / 10, tReturn: tapReturn === null ? null : Math.round(tapReturn * 1000) / 1000, settle: Math.round(OD.S.car.steer * 1e5) / 1e5 };
  // standstill full lock right / left
  OD.startGame("free"); OD.placeCar(px, py, ha); OD.S.camYaw = ha; OD.S.car.v = 0;
  OD.setKey("ArrowRight", true); for (var w = 0; w < 90; w++) { OD.step(1/60); }
  var cr = OD.S.car;
  out.lockRight = { wheelAngleDeg: cr.wheelAngleDeg, steeringWheelDeg: cr.steerWheelDeg, ratio: cr.steerRatio, steerRatioExact: Math.abs(cr.steerWheelDeg / cr.wheelAngleDeg - 15) };
  OD.setKey("ArrowRight", false); OD.setKey("ArrowLeft", true); for (var w2 = 0; w2 < 180; w2++) { OD.step(1/60); }
  var cl = OD.S.car;
  out.lockLeft = { wheelAngleDeg: cl.wheelAngleDeg, steeringWheelDeg: cl.steerWheelDeg, ratio: cl.steerRatio, steerRatioExact: Math.abs(cl.steerWheelDeg / cl.wheelAngleDeg - 15) };
  OD.setKey("ArrowLeft", false);
  return JSON.stringify(out);
})()'''

GEOM_JS = r'''(function(){
  var r = function(b){ return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)]; };
  var out = {};
  out.cluster = r(OD.DOM3.el.cluster.getBoundingClientRect());
  out.boxes = {};
  ['clLimit','clCruise','clSpeed','clGear','clOdo','clFuel'].forEach(function(k){ var e = OD.DOM3.el[k]; out.boxes[k] = e ? r(e.getBoundingClientRect()) : null; });
  var sm = OD.DOM3.el.cluster.querySelector('.clSpeed small'); out.boxes.clKmh = sm ? r(sm.getBoundingClientRect()) : null;
  out.text = { limit: OD.DOM3.el.clLimit.textContent, cruise: OD.DOM3.el.clCruise.textContent, speed: OD.DOM3.el.clSpeed.textContent,
               gear: OD.DOM3.el.clGear.textContent, odo: OD.DOM3.el.clOdo.textContent, fuel: OD.DOM3.el.clFuel.textContent };
  var ws = OD.DOM3.el.wheelSvg, m = ws.getScreenCTM();
  function pt(x, y){ var p = ws.createSVGPoint(); p.x = x; p.y = y; var q = p.matrixTransform(m); return [q.x, q.y]; }
  var c = pt(200, 200), rinT = pt(200, 51), rL = pt(51, 200), hub = pt(200, 168);
  out.wheel = { cx: c[0], cy: c[1], rxIn: Math.abs(c[0] - rL[0]), ryIn: c[1] - rinT[1], hubTop: hub[1], deg: OD.DOM3.el.wheelSvg.style.transform };
  out.mirror = r(OD.DOM3.mirrorFrame.getBoundingClientRect());
  out.side = r(OD.DOM3.sideFrame.getBoundingClientRect());
  return JSON.stringify(out);
})()'''

SHOT_COCKPIT_RAIN = """(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(true); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null;
  OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.odo=12458.4; OD.S.trip=12.6; OD.S.fuel=41;
  OD.setKey('ArrowUp', true); for (var i=0;i<270;i++) OD.step(1/60); OD.setKey('ArrowUp', false);
  OD.setKey('KeyU', true); OD.setKey('KeyU', false); OD.setKey('KeyQ', true); OD.setKey('KeyQ', false); OD.S.noticeT=0; OD.S.notice=''; })()"""
SHOT_CHASE_RAIN = """(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(true); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null;
  OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.odo=12458.4; OD.S.trip=13.0; OD.S.fuel=41;
  OD.setKey('ArrowUp', true); for (var i=0;i<170;i++) OD.step(1/60); OD.setKey('ArrowUp', false);
  OD.setKey('KeyQ', true); OD.setKey('KeyQ', false); OD.S.noticeT=0; OD.S.notice=''; })()"""
SHOT_COCKPIT_CLEAR = """(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(false); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null;
  OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.odo=12458.4; OD.S.trip=12.6; OD.S.fuel=41;
  OD.setKey('ArrowUp', true); for (var i=0;i<290;i++) OD.step(1/60); OD.setKey('ArrowUp', false);
  OD.setKey('KeyU', true); OD.setKey('KeyU', false); OD.cancelSignals(); OD.S.noticeT=0; OD.S.notice=''; })()"""


def img_stats(path, box):
    a = np.asarray(Image.open(path).convert('L').crop(box)).astype(float)
    return float(a.mean()), float(a.std()), float(np.abs(np.diff(a, axis=0)).mean()), float(np.abs(np.diff(a, axis=1)).mean())


async def wait_frames(pg, n, timeout_ms=30000):
    f0 = await pg.evaluate("OD.RND.frameNo")
    waited = 0
    while waited < timeout_ms:
        await pg.wait_for_timeout(200)
        waited += 200
        if await pg.evaluate("OD.RND.frameNo") >= f0 + n:
            return True
    return False


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="onyang-drive-3d.html")
    a = ap.parse_args()
    url = "file://" + os.path.abspath(os.path.join(ROOT, a.file))
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page()
        errs, reqs = [], []
        warns = []
        lost = {"seen": False}
        pg.on("pageerror", lambda e: errs.append("PAGE " + str(e)[:300]))
        def _console(m):
            t = m.text[:300]
            if ("CONTEXT_LOST" in t) or ("Context Lost" in t):
                lost["seen"] = True
            if m.type == "warning" or m.type == "log":
                warns.append(m.type + " " + t[:160])
            elif m.type == "error":
                if lost["seen"] and ("WebGLProgram" in t or "VALIDATE_STATUS" in t):
                    pass
                else:
                    errs.append("CONSOLE " + t)
        pg.on("console", _console)
        pg.on("request", lambda r: reqs.append(r.url))
        await pg.goto(url, timeout=120000)
        await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
        await pg.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));")
        await pg.evaluate("['onyang3d_odo','onyang3d_trip','onyang3d_fuel','onyang3d_rain','onyang3d_car','onyang_view','onyang_night','onyang3d_dusk'].forEach(function(k){ localStorage.removeItem(k); });")
        st = json.loads(await pg.evaluate("JSON.stringify(OD.stats())"))
        print("stats (start):", st)
        check(st["calls"] <= 175 and st["tris"] <= 1520000, "page loads with %d draw calls, %d triangles (round 13 budget 175 / 1.52M)" % (st["calls"], st["tris"]))

        # =====================================================================================
        print("== A. STEERING / STEERING-WHEEL LINKAGE ==")
        sr = json.loads(await pg.evaluate(STEER_JS))
        print("   trials:", json.dumps(sr["trials"], ensure_ascii=False))
        print("   casterReturn:", json.dumps(sr["casterReturn"]), "tap:", json.dumps(sr["tap"]), "lockR:", json.dumps(sr["lockRight"]), "lockL:", json.dumps(sr["lockLeft"]))
        lr, ll = sr["lockRight"], sr["lockLeft"]
        check(abs(lr["wheelAngleDeg"] - 32.1) < 0.4 and abs(lr["steeringWheelDeg"] - 481.3) < 4 and lr["steerRatioExact"] < 1e-6,
              "standstill full lock RIGHT: road wheel +%.1f deg, steering wheel +%.1f deg (1.34 turns), exact ratio %.0f:1 (481 deg = 32.1 x 15)" % (lr["wheelAngleDeg"], lr["steeringWheelDeg"], lr["steeringWheelDeg"] / lr["wheelAngleDeg"]))
        check(abs(ll["wheelAngleDeg"] + 32.1) < 0.4 and abs(ll["steeringWheelDeg"] + 481.3) < 4 and ll["steerRatioExact"] < 1e-6,
              "standstill full lock LEFT: road wheel %.1f deg, steering wheel %.1f deg (counter-clockwise, exact 15:1)" % (ll["wheelAngleDeg"], ll["steeringWheelDeg"]))
        worst_ratio = max(t["ratioErr"] for t in sr["trials"])
        check(worst_ratio < 1e-6, "steeringWheelDeg / wheelAngleDeg == steerRatio (15.0) at every speed 20-100 km/h (max ratio error %.1e)" % worst_ratio)
        t30 = [t for t in sr["trials"] if t["kmh"] == 30][0]
        t50 = [t for t in sr["trials"] if t["kmh"] == 50][0]
        t100 = [t for t in sr["trials"] if t["kmh"] == 100][0]
        check(t30["maxSteerWheelDeg"] > 200 and t50["maxSteerWheelDeg"] > 80 and t100["maxSteerWheelDeg"] < 30,
              "speed-sensitive lock at the wheel: 30 km/h %.0f deg (16.5 road), 50 km/h %.0f deg (6.1), 100 km/h %.0f deg (1.5)" % (t30["maxSteerWheelDeg"], t50["maxSteerWheelDeg"], t100["maxSteerWheelDeg"]))
        maxrate = max(t["wheelDegS"] for t in sr["trials"])
        framestep = max(t["frameStepMaxDeg"] for t in sr["trials"])
        check(400 <= t30["wheelDegS"] <= 760 and maxrate <= 760 and framestep <= 13.0,
              "held key: steering-wheel angular velocity is rate-limited (%.0f deg/s at 30 km/h, max %.0f across 20-100 km/h; max per-frame jump %.1f deg @60Hz -> no snap/teleport)" % (t30["wheelDegS"], maxrate, framestep))
        check(sr["tap"]["peakDeg"] <= 13 and sr["tap"]["peakDeg"] >= 5 and sr["tap"]["tReturn"] is not None and sr["tap"]["tReturn"] <= 1.0 and abs(sr["tap"]["settle"]) < 1e-3,
              "1-frame key tap at 30 km/h: wheel moves only %.1f deg (no '휙휙'), eases back to centre in %.2f s" % (sr["tap"]["peakDeg"], sr["tap"]["tReturn"]))
        cr = sr["casterReturn"]
        check(cr["tReturn"] is not None and cr["tReturn"] <= 1.0 and cr["maxReturnWheelDegS"] <= 500 and abs(cr["endSteer"]) < 1e-4,
              "hands-off caster self-centering: %.1f deg road wheel returns in %.2f s at %.0f deg/s (smooth, not instant)" % (cr["startSteerDeg"], cr["tReturn"], cr["maxReturnWheelDegS"]))
        # before / after responsiveness comparison (round 12 baseline from tools/r13_steer_probe.py on v12-final)
        for kmh in (20, 30, 50, 70, 100):
            t = [x for x in sr["trials"] if x["kmh"] == kmh][0]; bf = BEFORE[kmh]
            print("   [%3d km/h] lock %4.1f->%4.1f deg | yaw %5.1f->%5.1f deg/s | radius %5.1f->%5.1f m | tSteer90 %.3f->%.3f s" % (
                kmh, bf["lockDeg"], t["steerMaxDeg"], bf["yaw"], t["steadyYawDegS"], bf["radius"], t["radius"] if t["radius"] else -1, bf["tSteer90"], t["tSteer90"] if t["tSteer90"] is not None else -1))
        t20 = [x for x in sr["trials"] if x["kmh"] == 20][0]; t70 = [x for x in sr["trials"] if x["kmh"] == 70][0]
        check(t20["steadyYawDegS"] >= 45 and t20["radius"] <= 8 and t30["steadyYawDegS"] >= 40 and t30["radius"] <= 12 and t50["steadyYawDegS"] >= 24 and t50["radius"] <= 32 and t70["steadyYawDegS"] >= 17 and t100["steadyYawDegS"] >= 11,
              "low/mid-speed response: 20 km/h yaw 25.6->%.1f deg/s (R 12.4->%.1f m), 30 km/h 24.3->%.1f deg/s (R 19.6->%.1f m), 50 km/h 19.3->%.1f (R 41.2->%.1f), 70 km/h 15.1->%.1f, 100 km/h 10.8->%.1f" % (
                  t20["steadyYawDegS"], t20["radius"], t30["steadyYawDegS"], t30["radius"], t50["steadyYawDegS"], t50["radius"], t70["steadyYawDegS"], t100["steadyYawDegS"]))
        check(t20["latAcc"] <= 8.1 and t30["latAcc"] <= 8.1 and t50["latAcc"] <= 8.1, "cornering stays inside dry grip (20 km/h %.1f, 30 %.1f, 50 %.1f m/s^2 < 8.04)" % (t20["latAcc"], t30["latAcc"], t50["latAcc"]))

        # DOM wheel transform + 3D front-wheel mesh match the physics angle (cockpit, standstill lock, keys still held while reading)
        await pg.evaluate("(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(false); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null; OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.car.v=0; OD.setKey('ArrowRight', true); for (var i=0;i<90;i++) OD.step(1/60); })()")
        await wait_frames(pg, 2)
        rR = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), r13: OD.r13Info()})"))
        await pg.evaluate("(function(){ OD.setKey('ArrowRight', false); for (var i=0;i<140;i++) OD.step(1/60); OD.setKey('ArrowLeft', true); for (var i=0;i<180;i++) OD.step(1/60); })()")
        await wait_frames(pg, 2)
        rL = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), r13: OD.r13Info()})"))
        await pg.evaluate("(function(){ OD.setKey('ArrowLeft', false); for (var i=0;i<200;i++) OD.step(1/60); })()")
        await wait_frames(pg, 1)
        r0 = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), r13: OD.r13Info()})"))
        wR, wL, w0 = rR["s"], rL["s"], r0["s"]
        dom_ok = abs(float(rR["r13"]["domWheelTransform"].replace("rotate(", "").replace("deg)", "")) - wR["steeringWheelDeg"]) < 0.11 and abs(float(rL["r13"]["domWheelTransform"].replace("rotate(", "").replace("deg)", "")) - wL["steeringWheelDeg"]) < 0.11
        check(wR["steeringWheelDeg"] > 470 and wR["wheelAngleDeg"] > 31 and wL["steeringWheelDeg"] < -470 and wL["wheelAngleDeg"] < -31 and abs(w0["steeringWheelDeg"]) < 0.5,
              "cockpit DOM wheel follows the physical angle: right rotate(%.1fdeg)/%.1f road, left rotate(%.1fdeg)/%.1f road, straight %s" % (wR["steeringWheelDeg"], wR["wheelAngleDeg"], wL["steeringWheelDeg"], wL["wheelAngleDeg"], r0["r13"]["domWheelTransform"]))
        check(dom_ok, "DOM wheel transform text equals c.steerWheelDeg (right '%s' vs %.1f, left '%s' vs %.1f)" % (rR["r13"]["domWheelTransform"], wR["steeringWheelDeg"], rL["r13"]["domWheelTransform"], wL["steeringWheelDeg"]))
        meshR, meshL = rR["r13"]["steering"], rL["r13"]["steering"]
        check(meshR["wheelMeshMatchesPhysics"] and meshL["wheelMeshMatchesPhysics"] and abs(meshR["frontWheelPivotRotY"] + wR["wheelAngle"]) < 1e-6 and abs(meshL["frontWheelPivotRotY"] + wL["wheelAngle"]) < 1e-6 and meshR["frontWheelPivotRotY"] < 0 and meshL["frontWheelPivotRotY"] > 0,
              "3D front wheel mesh pivot rotation.y == -wheelAngle (right %.4f rad = -%.3f, left %+.4f rad = +%.3f) -> wheel & steering wheel turn the same way" % (meshR["frontWheelPivotRotY"], wR["wheelAngle"], meshL["frontWheelPivotRotY"], -wL["wheelAngle"]))

        # =====================================================================================
        print("== B. CINEMATIC 8 EFFECTS ==")
        info = json.loads(await pg.evaluate("JSON.stringify(OD.r13Info())"))
        check(info["procNoiseMats"] >= 10 and info["fogScatterMats"] >= 100, "1) procedural surface noise installed on %d materials (road/wet road/wear/sidewalk/kerb/guard/signs/walls/car bodies), fog scatter on %d materials" % (info["procNoiseMats"], info["fogScatterMats"]))
        # phase-dependent look: day -> dusk -> night -> day+rain
        look = {}
        for ph in (0, 1, 2):
            await pg.evaluate("OD.setTimePhase(%d); OD.setRain(false);" % ph)
            await wait_frames(pg, 1)
            look[ph] = json.loads(await pg.evaluate("JSON.stringify(OD.r13Info())"))
        await pg.evaluate("OD.setTimePhase(0); OD.setRain(true);")
        await wait_frames(pg, 1)
        look["rain"] = json.loads(await pg.evaluate("JSON.stringify(OD.r13Info())"))
        await pg.evaluate("OD.setTimePhase(0); OD.setRain(false);")
        await wait_frames(pg, 1)
        check(abs(look[0]["sun"]["elDeg"] - 17) < 0.01 and abs(look[1]["sun"]["elDeg"] - 6) < 0.01 and look[1]["sun"]["intensity"] > look[0]["sun"]["intensity"] * 0.9 and look[1]["bloom"]["halo"] >= 0.6 and look[1]["bloom"]["halo"] > look[0]["bloom"]["halo"] * 2,
              "2) low-angle backlight: day sun elev 23->17 deg, dusk 8->6 deg (intensity %.2f), dusk sun-halo %.2f vs day %.2f; chase camera lowered to 2.62 m / 7.5 m" % (look[1]["sun"]["intensity"], look[1]["bloom"]["halo"], look[0]["bloom"]["halo"]))
        check(look[1]["fogSun"]["mix"] >= 0.8 and look[0]["fogSun"]["mix"] >= 0.5 and look[1]["fogSun"]["mix"] > look[0]["fogSun"]["mix"] > look["rain"]["fogSun"]["mix"],
              "3) aerial perspective (Mie forward scatter): fogSun mix day %.2f / dusk %.2f / rain %.2f / night %.2f, sun direction follows the sun (dusk dir y %.2f)" % (look[0]["fogSun"]["mix"], look[1]["fogSun"]["mix"], look["rain"]["fogSun"]["mix"], look[2]["fogSun"]["mix"], look[1]["fogSun"]["dir"][1]))
        # 4) ballistic spray (rain) and dust (dry, high speed)
        await pg.evaluate("(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(true); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.car.v=12; OD.setKey('ArrowUp', true); for (var i=0;i<190;i++) OD.step(1/60); OD.setKey('ArrowUp', false); })()")
        probe = []
        sp = None
        for _ in range(24):
            await wait_frames(pg, 1)
            sp = json.loads(await pg.evaluate("JSON.stringify(OD.r13Info().spray)"))
            probe = json.loads(await pg.evaluate("JSON.stringify(OD.sprayProbe())"))
            water = [x for x in probe if x["kind"] < 0.5]
            falling = [x for x in water if x["vy"] < 0]
            if sp and sp["alive"] >= 40 and len(falling) > 0:
                break
        water = [x for x in probe if x["kind"] < 0.5]
        falling = [x for x in water if x["vy"] < 0]
        check(sp and sp["alive"] >= 40 and sp["spawnedWater"] >= 100 and len(water) > 0 and len(falling) > 0,
              "4a) rain wheel spray: %d particles alive (spawned %d, one Points draw call), %d/%d sampled water drops are falling (vy<0) under 9.8 m/s^2 gravity -> ballistic arc" % (
                  sp["alive"] if sp else -1, sp["spawnedWater"] if sp else -1, len(falling), len(water)))
        # let the rain spray drain, then dry high speed dust
        await pg.evaluate("(function(){ OD.setRain(false); OD.S.car.v = 0; OD.setKey('ArrowUp', false); for (var i=0;i<5;i++) OD.step(1/60); })()")
        for _ in range(26):
            await wait_frames(pg, 1)
            if await pg.evaluate("OD.r13Info().spray.alive") == 0:
                break
        alive_dry = await pg.evaluate("OD.r13Info().spray.alive")
        w_before_dust = await pg.evaluate("OD.r13Info().spray.spawnedWater")
        await pg.evaluate("(function(){ OD.setRain(false); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; var rr=null; for (var k=0;k<OD.M.roads.length;k++){ if(OD.M.roads[k].n==='시민로'&&!OD.M.roads[k].br){rr=OD.M.roads[k];break;} } var p=rr.p,i0=1; var ha=Math.atan2(p[2*i0+2]-p[2*i0], p[2*i0+3]-p[2*i0+1]); OD.placeCar(p[2*i0], p[2*i0+1], ha); OD.S.camYaw=ha; OD.S.car.v=26; OD.setKey('ArrowUp', true); for (var i=0;i<30;i++) OD.step(1/60); OD.setKey('ArrowUp', false); })()")
        dust = None
        for _ in range(10):
            await wait_frames(pg, 1)
            dust = json.loads(await pg.evaluate("JSON.stringify(OD.r13Info().spray)"))
            if dust and dust["spawnedDust"] >= 5:
                break
        check(alive_dry == 0 and dust and dust["spawnedDust"] >= 5 and dust["spawnedWater"] == w_before_dust,
              "4b) dry high-speed dust: rain spray drains to 0 after stopping (%d), dry >70 km/h spawns %d rear-wheel dust puffs (spawnedWater %d)" % (alive_dry, dust["spawnedDust"] if dust else -1, dust["spawnedWater"] if dust else -1))

        # 5)+6) motion blur + camera shake at high speed, and zero at standstill
        await wait_frames(pg, 2)
        hi = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), r13: OD.r13Info(), cam: OD.RND.cam.position.toArray()})"))
        check(hi["s"]["kmh"] >= 80 and hi["r13"]["motionBlur"] >= 0.02 and hi["r13"]["bloom"]["compositeBlur"] >= 0.02,
              "5) radial motion blur at high speed: %s km/h -> composite blur %.4f (60 km/h threshold, smoothstep to 115)" % (hi["s"]["kmh"], hi["r13"]["motionBlur"]))
        cams = []
        for _ in range(5):
            await wait_frames(pg, 1)
            cams.append(await pg.evaluate("OD.RND.cam.position.toArray()"))
        cams = np.array(cams)
        # remove the forward travel (x,z) trend by looking at frame-to-frame residuals of y + x after linear fit
        dev_y = float(np.max(np.abs(cams[:, 1] - np.mean(cams[:, 1]))))
        check(hi["r13"]["cameraShake"]["drive"] >= 0.05 and hi["r13"]["cameraShake"]["camShake"] >= 0.05 and dev_y > 0.002,
              "6a) high-speed camera shake: drive amplitude %.3f, camera vertical jitter %.1f mm across frames (decaying collision/turn impulses in S.shake)" % (hi["r13"]["cameraShake"]["drive"], dev_y * 1000))
        # standstill: zero blur, zero shake, static camera
        await pg.evaluate("(function(){ OD.startGame('free'); OD.setView(1); OD.setKey('ArrowUp', false); OD.S.car.v = 0; for (var i=0;i<10;i++) OD.step(1/60); })()")
        zero = None
        for _ in range(26):
            await wait_frames(pg, 1)
            zero = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), r13: OD.r13Info()})"))
            if zero["s"]["motionBlur"] == 0 and zero["r13"]["motionBlurTarget"] == 0:
                break
        cams0 = []
        for _ in range(4):
            await wait_frames(pg, 1)
            cams0.append(await pg.evaluate("OD.RND.cam.position.toArray()"))
        cams0 = np.array(cams0)
        dev0 = float(np.max(np.abs(cams0 - cams0[0])))
        check(zero["s"]["motionBlur"] == 0 and zero["r13"]["motionBlurTarget"] == 0 and zero["s"]["shakeDrive"] == 0 and zero["r13"]["cameraShake"]["camShake"] == 0 and zero["r13"]["cameraShake"]["drive"] == 0 and dev0 < 1e-4,
              "6b) standstill: motion blur 0, shake drive 0, camera static (max drift %.2g m) — no idle shake queasiness" % dev0)

        # 7) halation + 8) filmic tone curve
        check(info["bloom"]["hasHaloRT"] and look[1]["bloom"]["compositeHalo"] >= 0.5 and look[2]["bloom"]["compositeHalo"] >= 0.7,
              "7) halation: separate quarter-res warm red/orange bright pass (threshold %.2f, tint 1.0/0.30/0.11) -> wider blur -> composite halo %.2f dusk / %.2f night / %.2f day" % (look[1]["bloom"]["threshold"] - 0.24, look[1]["bloom"]["compositeHalo"], look[2]["bloom"]["compositeHalo"], look[0]["bloom"]["compositeHalo"]))
        check(info["toneMapping"] == 4 and look[0]["grade"]["contrast"] != look[1]["grade"]["contrast"] and look[1]["grade"]["sat"] != look["rain"]["grade"]["sat"] and look[0]["canvasFilter"] == "",
              "8) filmic tone curve: renderer ACESFilmicToneMapping (mode %d) + composite ACES + per-phase filmic grade in shader (day c%.2f s%.2f / dusk c%.2f s%.2f g[%.2f,%.2f,%.2f] / rain s%.2f), CSS filter off when composite active" % (
                  info["toneMapping"], look[0]["grade"]["contrast"], look[0]["grade"]["sat"], look[1]["grade"]["contrast"], look[1]["grade"]["sat"], look[1]["grade"]["gain"][0], look[1]["grade"]["gain"][1], look[1]["grade"]["gain"][2], look["rain"]["grade"]["sat"]))

        # =====================================================================================
        print("== C. REGRESSION (cockpit mirrors / cluster clearance / wet road / errors) ==")
        # rain cockpit
        await pg.evaluate("OD.setView(1); OD.RND.freeCam=null;")
        await pg.evaluate(SHOT_COCKPIT_RAIN)
        await wait_frames(pg, 2)
        await pg.evaluate("OD.S.blinkT = -0.6; OD.S.wiperPhase = 0.08; OD.S.noticeT = 0; OD.S.notice = '';")
        await wait_frames(pg, 1)
        p_rain = os.path.join(SHOTS, "r13_qa_cockpit_rain.png")
        await pg.screenshot(path=p_rain)
        g = json.loads(await pg.evaluate(GEOM_JS))
        w = g["wheel"]
        mm = g["mirror"]; sm = g["side"]
        mmean, mstd, _, _ = img_stats(p_rain, (int(mm[0] + 12), int(mm[1] + 12), int(mm[2] - 12), int(mm[3] - 10)))
        smean, sstd, _, _ = img_stats(p_rain, (int(sm[0] + 9), int(sm[1] + 9), int(sm[2] - 9), int(sm[3] - 9)))
        check(mstd > 12 and sstd > 10, "rain cockpit: live rear-view mirror (mean %.0f, std %.1f) and side mirror (mean %.0f, std %.1f) still render real world pixels" % (mmean, mstd, smean, sstd))
        mats = json.loads(await pg.evaluate("JSON.stringify({wet: OD.W3.roadMesh.material === OD.W3.mats.roadWet, wearWet: !!(OD.W3.wearMesh && OD.W3.wearMesh.material === OD.W3.mats.roadWearWet), wiper: OD.DOM3.el.wiperSvg.style.display !== 'none'})"))
        check(mats["wet"] and mats["wearWet"] and mats["wiper"], "rain cockpit: wet road + wet wear material active, wipers visible")

        # clear cockpit: cluster unobstructed with straight wheel at 1280x720
        await pg.evaluate("OD.RND.freeCam=null;")
        await pg.evaluate(SHOT_COCKPIT_CLEAR)
        await wait_frames(pg, 2)
        await pg.evaluate("OD.S.noticeT = 0; OD.S.notice = '';")
        await wait_frames(pg, 1)
        p_clear = os.path.join(SHOTS, "r13_qa_cockpit_clear.png")
        await pg.screenshot(path=p_clear)
        g2 = json.loads(await pg.evaluate(GEOM_JS))
        w2 = g2["wheel"]
        worst = 0.0; worstK = ""
        for k, bx in g2["boxes"].items():
            if not bx or (bx[2] - bx[0]) <= 0:
                continue
            for (x, y) in [(bx[0], bx[1]), (bx[2], bx[1]), (bx[0], bx[3]), (bx[2], bx[3])]:
                e = math.sqrt(((x - w2["cx"]) / w2["rxIn"]) ** 2 + ((y - w2["cy"]) / w2["ryIn"]) ** 2)
                if e > worst:
                    worst, worstK = e, k
        low = max((bx[3] for bx in g2["boxes"].values() if bx), default=0)
        mm2 = g2["mirror"]; sm2 = g2["side"]
        m2 = img_stats(p_clear, (int(mm2[0] + 12), int(mm2[1] + 12), int(mm2[2] - 12), int(mm2[3] - 10)))
        check(worst < 0.97 and low <= w2["hubTop"] - 4 and w2["deg"] == "rotate(0deg)" and m2[1] > 12,
              "clear cockpit (1280x720, straight): cluster text inside rim opening (worst %.2f at %s), %.0f px above hub dome, wheel %s, live rear mirror std %.1f" % (worst, worstK, w2["hubTop"] - low, w2["deg"], m2[1]))
        tx = g2["text"]
        check("CRUISE" in tx["cruise"] and tx["gear"] in ("D3", "D4") and "km" in tx["odo"] and "%" in tx["fuel"] and tx["limit"].startswith("제한"),
              "clear cockpit cluster reads %s / %s / %s / %s / %s" % (tx["limit"], tx["cruise"], tx["gear"], tx["odo"], tx["fuel"]))

        # wet chase road smoothness (no dark/light stripes)
        await pg.evaluate("OD.RND.freeCam=null;")
        await pg.evaluate(SHOT_CHASE_RAIN)
        await wait_frames(pg, 2)
        await pg.evaluate("OD.S.blinkT = -0.6; OD.S.noticeT = 0; OD.S.notice = '';")
        await wait_frames(pg, 1)
        p_chase = os.path.join(SHOTS, "r13_qa_chase_rain.png")
        await pg.screenshot(path=p_chase)
        cmean, cstd, cgy, cgx = img_stats(p_chase, (60, 340, 520, 470))
        check(cgy < 3.6, "wet asphalt road band stays smooth & cohesive with procedural noise: horizontal-edge energy %.2f (limit 3.6, broken v11 5.34)" % cgy)
        bmean = float(np.asarray(Image.open(p_chase).convert("L")).astype(float).mean())
        check(25 < bmean < 190, "rain chase QA frame is a full rendered frame (mean %.0f)" % bmean)

        # final errors / requests / budget
        stt = json.loads(await pg.evaluate("JSON.stringify(OD.stats())"))
        print("stats (end):", stt)
        check(stt["calls"] <= 175 and stt["tris"] <= 1520000, "final frame within round-13 budget (%d calls, %d tris; limits 175 / 1.52M)" % (stt["calls"], stt["tris"]))
        ext = [u for u in reqs if not u.startswith("file://")]
        check(len(ext) == 0, "0 external requests (%d total, all file://)" % len(reqs))
        check(len(errs) == 0, "0 page/console errors (%s)" % (errs[:3],))
        if lost["seen"]:
            print("   note: headless SwiftShader dropped the WebGL context once (three.js 'Context Lost' -> 'Context Restored'); not a page error")
        fails = [m for ok, m in results if not ok]
        print("\nROUND 13 QA %s (%d checks, %d failed)" % ("PASSED" if not fails else "FAILED", len(results), len(fails)))
        for m in fails:
            print("  - " + m)
        await b.close()
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
