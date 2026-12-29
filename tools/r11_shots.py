#!/usr/bin/env python3
"""Round 11 verification + screenshots (headless Chrome + SwiftShader WebGL).

「유로트럭 in 온양」 — ETS2-style weighty driving:
 6-speed auto gearbox + flywheel rpm, lateral velocity (vl) + Pacejka-like progressive grip + friction ellipse,
 wet road grip 0.72x, turn signals / hazards with amber 3D lamps + cockpit arrows + relay clicks + auto-cancel,
 cruise control (U, ] [ ±5, brake cancels), weather Clear <-> Rain (T) with wet asphalt + rain streaks + wipers,
 cozy Web Audio radio (G), odometer / trip / fuel gauge with refuel at real OSM gas stations (R / 주유 pill).

Shots: shots/r11_cockpit_rain_wipers.png, r11_chase_rain_blinker.png, r11_cockpit_clear_cruise.png, r11_start_controls.png
Usage: python3 tools/r11_shots.py [--file onyang-drive-3d.html]
"""
import argparse, asyncio, json, os, sys

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]

results = []
def check(cond, msg):
    results.append((bool(cond), msg))
    print(("  ok   " if cond else "  FAIL ") + msg)


CHECKS_JS = r"""(function(){
  var out = {}, R = function(v, n) { var m = Math.pow(10, n === undefined ? 2 : n); return Math.round(v * m) / m; };
  // audio context is created by the first key event (unmapped code so it changes nothing)
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F13' }));

  OD.setCar('suv', false); OD.setRain(false); OD.setTimePhase(0);
  OD.startGame('free'); OD.setView(1); OD.RND.freeCam = null;
  OD.placeCar(641.7, -314.4, 1.84); OD.S.camYaw = 1.84;

  // ---- 1. left turn signal: blink pulse, amber lamp only on the left, relay clicks ready ----
  OD.setKey('KeyQ', true); OD.setKey('KeyQ', false);
  var sigLOn = OD.S.sigL, trans = 0, prevB = !!OD.S.blinkOn, onFrames = 0;
  var ambOnL = 0, ambOnR = 0, ambOffL = 0;
  for (var i = 0; i < 150; i++) {
    OD.step(1/60);
    if (!!OD.S.blinkOn !== prevB) { trans++; prevB = !!OD.S.blinkOn; }
    OD.syncCarVisual();
    if (OD.S.blinkOn) { onFrames++; ambOnL = Math.max(ambOnL, OD.A3.carMats.amberL.emissiveIntensity); ambOnR = Math.max(ambOnR, OD.A3.carMats.amberR.emissiveIntensity); }
    else { ambOffL = Math.max(ambOffL, OD.A3.carMats.amberL.emissiveIntensity); }
  }
  out.sigL = { on: sigLOn, transitions: trans, onFrames: onFrames, amberOnL: R(ambOnL), amberOnR: R(ambOnR), amberOffL: R(ambOffL) };
  OD.setKey('KeyQ', true); OD.setKey('KeyQ', false);     // same key again -> cancel
  out.sigLToggleOff = !OD.S.sigL;

  // right signal: only right lamp
  OD.setKey('KeyE', true); OD.setKey('KeyE', false);
  var rL = 0, rR = 0;
  for (var i = 0; i < 80; i++) { OD.step(1/60); OD.syncCarVisual(); if (OD.S.blinkOn) { rL = Math.max(rL, OD.A3.carMats.amberL.emissiveIntensity); rR = Math.max(rR, OD.A3.carMats.amberR.emissiveIntensity); } }
  out.sigR = { sigR: OD.S.sigR, sigL: OD.S.sigL, amberR: R(rR), amberL: R(rL) };

  // hazard: both lamps, clears the side signal
  OD.setKey('KeyF', true); OD.setKey('KeyF', false);
  var hL = 0, hR = 0;
  for (var i = 0; i < 80; i++) { OD.step(1/60); OD.syncCarVisual(); if (OD.S.blinkOn) { hL = Math.max(hL, OD.A3.carMats.amberL.emissiveIntensity); hR = Math.max(hR, OD.A3.carMats.amberR.emissiveIntensity); } }
  out.hazard = { haz: OD.S.haz, sigL: OD.S.sigL, sigR: OD.S.sigR, amberL: R(hL), amberR: R(hR) };
  OD.setKey('KeyF', true); OD.setKey('KeyF', false);
  out.hazardOff = !OD.S.haz;

  // ---- 2. auto-cancel after a completed right turn ----
  OD.cancelSignals();
  OD.placeCar(641.7, -314.4, 1.84); OD.S.camYaw = 1.84; OD.S.car.v = 9;
  OD.setKey('KeyE', true); OD.setKey('KeyE', false);
  OD.setKey('ArrowUp', true); OD.setKey('ArrowRight', true);
  for (var i = 0; i < 50; i++) OD.step(1/60);
  var mid = { sigR: OD.S.sigR, armed: OD.S.sigArmed, yaw: R(OD.S.sigYaw) };
  OD.setKey('ArrowRight', false); OD.setKey('ArrowUp', false);
  for (var i = 0; i < 120; i++) OD.step(1/60);
  out.autoCancel = { mid: mid, sigRAfter: OD.S.sigR, steer: R(OD.S.car.steer, 3), yawRate: R(OD.S.car.yawRate, 3) };

  // ---- 3. cruise control ----
  OD.placeCar(641.7, -314.4, 1.84); OD.S.camYaw = 1.84; OD.S.car.v = 0;
  OD.setKey('KeyU', true); OD.setKey('KeyU', false);
  var cruiseAtRest = OD.S.cruise.on;
  OD.setKey('ArrowUp', true);
  for (var i = 0; i < 330; i++) OD.step(1/60);
  OD.setKey('ArrowUp', false);
  var v0 = OD.S.car.v * 3.6;
  OD.setKey('KeyU', true); OD.setKey('KeyU', false);
  var c1 = { on: OD.S.cruise.on, target: OD.S.cruise.target, kmh: R(v0, 1), gear: OD.S.car.gear };
  for (var i = 0; i < 45; i++) OD.step(1/60);
  var held = OD.S.car.v * 3.6;
  OD.setKey('BracketRight', true); OD.setKey('BracketRight', false);
  var tUp = OD.S.cruise.target;
  OD.setKey('BracketLeft', true); OD.setKey('BracketLeft', false);
  OD.setKey('BracketLeft', true); OD.setKey('BracketLeft', false);
  var tDn = OD.S.cruise.target;
  for (var i = 0; i < 45; i++) OD.step(1/60);
  var held2 = OD.S.car.v * 3.6;
  OD.setKey('ArrowDown', true); OD.step(1/60); OD.setKey('ArrowDown', false);
  out.cruise = { atRest: cruiseAtRest, on: c1.on, target: c1.target, kmh: c1.kmh, heldKmh: R(held, 1), gear: c1.gear, plus5: tUp, minus10: tDn, heldAfterAdjust: R(held2, 1), afterBrake: OD.S.cruise.on };

  // ---- 4. weather / rain / grip ----
  OD.setRain(false); OD.setTimePhase(0);
  var fogDry = OD.R3.scene.fog.far, roughDry = (OD.W3.mats.road.roughness !== undefined ? OD.W3.mats.road.roughness : 1.0);
  OD.placeCar(641.7, -314.4, 1.84); OD.S.car.v = 20;
  OD.setKey('ArrowDown', true); for (var i = 0; i < 30; i++) OD.step(1/60); OD.setKey('ArrowDown', false);
  var vDry = OD.S.car.v;
  OD.placeCar(641.7, -314.4, 1.84); OD.S.camYaw = 1.84; OD.S.car.v = 24;
  var maxVlDry = 0;
  OD.setKey('ArrowRight', true); for (var i = 0; i < 40; i++) { OD.step(1/60); maxVlDry = Math.max(maxVlDry, Math.abs(OD.S.car.vl || 0)); } OD.setKey('ArrowRight', false);

  OD.setKey('KeyT', true); OD.setKey('KeyT', false);       // rain on
  var rainOn = OD.S.rain, rainLS = localStorage.getItem('onyang3d_rain');
  var wetMat = !!(OD.W3.roadMesh && OD.W3.mats.roadWet && OD.W3.roadMesh.material === OD.W3.mats.roadWet);
  var wetRough = OD.W3.mats.roadWet ? OD.W3.mats.roadWet.roughness : -1;
  var rainMesh = !!(OD.A3.rainMesh && OD.A3.rainMesh.visible);
  var fogWet = OD.R3.scene.fog.far, grade = OD.RND.canvas.style.filter;
  OD.placeCar(641.7, -314.4, 1.84); OD.S.car.v = 20;
  OD.setKey('ArrowDown', true); for (var i = 0; i < 30; i++) OD.step(1/60); OD.setKey('ArrowDown', false);
  var vWet = OD.S.car.v;
  OD.placeCar(641.7, -314.4, 1.84); OD.S.camYaw = 1.84; OD.S.car.v = 24;
  var maxVlWet = 0;
  OD.setKey('ArrowRight', true); for (var i = 0; i < 40; i++) { OD.step(1/60); maxVlWet = Math.max(maxVlWet, Math.abs(OD.S.car.vl || 0)); } OD.setKey('ArrowRight', false);
  out.rain = { rain: rainOn, ls: rainLS, wetMat: wetMat, wetRough: wetRough, dryRough: roughDry, rainMesh: rainMesh, fogDry: fogDry, fogWet: fogWet, grade: grade,
    brakeDry: R(vDry), brakeWet: R(vWet), vlDry: R(maxVlDry), vlWet: R(maxVlWet) };
  OD.setKey('KeyT', true); OD.setKey('KeyT', false);       // rain off
  out.rainOff = { rain: OD.S.rain, ls: localStorage.getItem('onyang3d_rain'), wetMat: !!(OD.W3.roadMesh && OD.W3.roadMesh.material === OD.W3.mats.roadWet), rainMesh: !!(OD.A3.rainMesh && OD.A3.rainMesh.visible) };

  // ---- 5. 6-speed gearbox + rpm flywheel + engine braking ----
  OD.setCar('suv', false); OD.startGame('free'); OD.setView(1);
  OD.placeCar(641.7, -314.4, 1.84); OD.S.camYaw = 1.84; OD.S.car.v = 0;
  var gears = [OD.S.car.gear], prevG = OD.S.car.gear, rpms = [], shiftsSeen = 0, dipRatio = 0;
  var dvPrev = [], dvShift = [];
  OD.setKey('ArrowUp', true);
  for (var i = 0; i < 360; i++) {
    var vb = OD.S.car.v; OD.step(1/60); var dv = OD.S.car.v - vb;
    var g = OD.S.car.gear;
    if (g !== prevG) { gears.push(g); shiftsSeen++; }
    if (OD.S.car.shiftT > 0.05) { dvShift.push(dv); } else if (OD.S.car.shiftT === 0 && g === prevG) { dvPrev.push(dv); }
    prevG = g;
    if (i % 20 === 0) rpms.push(R(OD.S.car.rpmN, 2));
  }
  OD.setKey('ArrowUp', false);
  var avgS = dvShift.reduce(function (a, b) { return a + b; }, 0) / Math.max(1, dvShift.length);
  var avgN = dvPrev.reduce(function (a, b) { return a + b; }, 0) / Math.max(1, dvPrev.length);
  out.gearbox = { gears: gears, gear: OD.S.car.gear, kmh: R(OD.S.car.v * 3.6, 1), shiftCount: OD.S.shiftCount || 0, rpmN: R(OD.S.car.rpmN, 3),
    dvShiftAvg: R(avgS, 4), dvNormalAvg: R(avgN, 4), dipRatio: R(avgS / Math.max(1e-6, avgN), 2) };
  // coast engine braking from 15 m/s
  OD.placeCar(641.7, -314.4, 1.84); OD.S.car.v = 15; OD.S.car.gear = 3; OD.S.car.shiftT = 0;
  for (var i = 0; i < 60; i++) OD.step(1/60);
  out.engineBrake = { from: 15, to: R(OD.S.car.v, 2), decel: R(15 - OD.S.car.v, 2), gearAfter: OD.S.car.gear };

  // ---- 6. odometer / trip / fuel / refuel ----
  OD.placeCar(641.7, -314.4, 1.84); OD.S.camYaw = 1.84; OD.S.fuel = 40; OD.S.odo = 12458; OD.S.trip = 0; OD.S.car.v = 0;
  OD.setKey('ArrowUp', true); for (var i = 0; i < 300; i++) OD.step(1/60); OD.setKey('ArrowUp', false);
  out.odoFuel = { odoDelta: R(OD.S.odo - 12458, 3), trip: R(OD.S.trip, 3), fuelUsed: R(40 - OD.S.fuel, 3), fuelPct: R(OD.fuelPct() * 100, 1) };
  OD.placeCar(1196.1, -474.8, 0); OD.S.car.v = 0; OD.S.fuel = 12;
  var stn = OD.fuelStationNear();
  OD.setKey('KeyR', true); OD.setKey('KeyR', false);
  out.refuel = { station: stn ? stn.n : null, fuelAfter: R(OD.S.fuel, 1), x: R(OD.S.car.x, 1), y: R(OD.S.car.y, 1) };
  OD.placeCar(641.7, -314.4, 1.84); OD.S.lastRoad = { x: 650, y: -316, a: 1.84 }; OD.S.car.v = 0;
  OD.setKey('KeyR', true); OD.setKey('KeyR', false);
  out.resetR = { x: R(OD.S.car.x, 1), y: R(OD.S.car.y, 1) };

  // ---- 7. radio + audio graph ----
  var radioBefore = OD.S.radio;
  OD.setKey('KeyG', true); OD.setKey('KeyG', false);
  var rb = OD.r11Info().audio;
  out.radio = { before: radioBefore, after: OD.S.radio, ls: localStorage.getItem('onyang3d_radio'), nodes: rb };
  OD.setKey('KeyG', true); OD.setKey('KeyG', false);

  // ---- 8. cabin suspension dynamic fields exist ----
  out.cabin = OD.r11Info().cabin;

  // leave a clean state for the shots
  OD.cancelSignals(); OD.cancelCruise(); OD.setRain(false); OD.setTimePhase(0); OD.setCar('suv', false);
  OD.S.fuel = 58; OD.S.odo = 12458.4; OD.S.trip = 12.6;
  return JSON.stringify(out);
})()"""

SHOT_JS = {
    "r11_cockpit_rain_wipers.png": "(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(true); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null; "
        "OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.odo=12458.4; OD.S.trip=12.6; OD.S.fuel=41; "
        "OD.setKey('ArrowUp', true); for (var i=0;i<270;i++) OD.step(1/60); OD.setKey('ArrowUp', false); "
        "OD.setKey('KeyU', true); OD.setKey('KeyU', false); OD.setKey('KeyQ', true); OD.setKey('KeyQ', false); })()",
    "r11_chase_rain_blinker.png": "(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(true); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; "
        "OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.odo=12458.4; OD.S.trip=13.0; OD.S.fuel=41; "
        "OD.setKey('ArrowUp', true); for (var i=0;i<170;i++) OD.step(1/60); OD.setKey('ArrowUp', false); "
        "OD.setKey('KeyQ', true); OD.setKey('KeyQ', false); })()",
    "r11_cockpit_clear_cruise.png": "(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(false); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null; "
        "OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.odo=12458.4; OD.S.trip=12.6; OD.S.fuel=41; "
        "OD.setKey('ArrowUp', true); for (var i=0;i<290;i++) OD.step(1/60); OD.setKey('ArrowUp', false); "
        "OD.setKey('KeyU', true); OD.setKey('KeyU', false); OD.cancelSignals(); })()",
}
# sync the blink/wipers right before the capture so the on-phase lines up with the screenshot
SHOT_SYNC_JS = {
    "r11_cockpit_rain_wipers.png": "OD.S.blinkT = 0.01; OD.S.wiperPhase = 0.10; OD.S.noticeT = 0; OD.S.notice = '';",
    "r11_chase_rain_blinker.png": "OD.S.blinkT = 0.01; OD.S.noticeT = 0; OD.S.notice = '';",
    "r11_cockpit_clear_cruise.png": "OD.S.noticeT = 0; OD.S.notice = '';",
}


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
        pg.on("pageerror", lambda e: errs.append("PAGE " + str(e)[:400]))
        pg.on("console", lambda m: errs.append("CONSOLE " + m.text[:300]) if m.type == "error" else None)
        pg.on("request", lambda r: reqs.append(r.url))
        await pg.goto(url, timeout=120000)
        await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
        info = json.loads(await pg.evaluate("JSON.stringify({r11: OD.r11Info(), stats: OD.stats()})"))
        st = info["stats"]
        await pg.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));")
        await pg.evaluate("['onyang3d_odo','onyang3d_trip','onyang3d_fuel'].forEach(function(k){ localStorage.removeItem(k); });")
        print("stats:", st)
        check(st["calls"] <= 210 and st["tris"] <= 1550000, "page loads with %d draw calls, %d triangles (budget 210 calls / 1.55M)" % (st["calls"], st["tris"]))

        print("== functional checks ==")
        r = json.loads(await pg.evaluate(CHECKS_JS))
        print(json.dumps(r, ensure_ascii=False))
        s = r["sigL"]
        check(s["on"] and s["transitions"] >= 3 and s["onFrames"] > 30, "left blinker (Q): S.sigL on, %d relay transitions, %d on-frames in 2.5 s" % (s["transitions"], s["onFrames"]))
        check(s["amberOnL"] > 1.0 and s["amberOnR"] < 0.2 and s["amberOffL"] < 0.2, "3D amber lamp: left on %.2f, right stays %.2f, left off-phase %.2f" % (s["amberOnL"], s["amberOnR"], s["amberOffL"]))
        check(r["sigLToggleOff"], "same blinker key again cancels the signal")
        sr = r["sigR"]
        check(sr["sigR"] and not sr["sigL"] and sr["amberR"] > 1.0 and sr["amberL"] < 0.2, "right blinker (E): only right lamp lit (R %.2f / L %.2f)" % (sr["amberR"], sr["amberL"]))
        h = r["hazard"]
        check(h["haz"] and not h["sigL"] and not h["sigR"] and h["amberL"] > 1.0 and h["amberR"] > 1.0, "hazard (F): both amber lamps blink together (L %.2f / R %.2f)" % (h["amberL"], h["amberR"]))
        check(r["hazardOff"], "hazard off with F again")
        ac = r["autoCancel"]
        check(ac["mid"]["sigR"] and ac["mid"]["armed"] and not ac["sigRAfter"], "blinker auto-cancels after the right turn is completed and the wheel straightens (yaw %.2f rad, steer after %.3f)" % (ac["mid"]["yaw"], ac["steer"]))
        c = r["cruise"]
        check(not c["atRest"], "cruise (U) refuses to engage at 0 km/h (min 20 km/h)")
        check(c["on"] and c["target"] == round(c["kmh"]) and abs(c["heldKmh"] - c["target"]) <= 2.5, "cruise locks to current speed %d km/h and holds %.1f km/h after 0.75 s" % (c["target"], c["heldKmh"]))
        check(c["plus5"] == c["target"] + 5 and c["minus10"] == c["target"] - 5, "] adds +5 (%d) and [ [-5] twice removes 10 (%d)" % (c["plus5"], c["minus10"]))
        check(abs(c["heldAfterAdjust"] - (c["target"] - 5)) <= 4.0, "cruise holds the adjusted target %.0f km/h (measured %.1f after 0.75 s)" % (c["target"] - 5, c["heldAfterAdjust"]))
        check(not c["afterBrake"], "tapping the brake cancels cruise control")
        rn = r["rain"]
        check(rn["rain"] and rn["ls"] == "1", "T toggles rain on and persists onyang3d_rain=%s" % rn["ls"])
        check(rn["wetMat"] and rn["wetRough"] < rn["dryRough"] and rn["rainMesh"], "wet asphalt material swapped in (wet standard roughness %.2f vs dry lambert %.2f) + rain streak mesh visible" % (rn["wetRough"], rn["dryRough"]))
        check(rn["fogWet"] < rn["fogDry"] - 100 and "saturate(0.55)" in rn["grade"], "rain overcast: fog far %d -> %d m, canvas grade '%s'" % (rn["fogDry"], rn["fogWet"], rn["grade"]))
        check(rn["brakeWet"] > rn["brakeDry"] + 1.0, "wet braking from 20 m/s for 0.5 s: dry %.2f -> wet %.2f m/s (0.72x grip)" % (rn["brakeDry"], rn["brakeWet"]))
        check(rn["vlWet"] > rn["vlDry"] * 1.25, "lateral slide at 24 m/s in a right steer: dry |vl| %.2f -> wet %.2f m/s" % (rn["vlDry"], rn["vlWet"]))
        ro = r["rainOff"]
        check(not ro["rain"] and ro["ls"] == "0" and not ro["wetMat"] and not ro["rainMesh"], "T toggles back to clear (dry material restored, streaks hidden)")
        g = r["gearbox"]
        check(g["gears"] == [1, 2, 3, 4] and g["shiftCount"] >= 4, "6-speed auto shifts up through %s in 6 s (shiftCount %d, ends D%d at %.0f km/h)" % (g["gears"], g["shiftCount"], g["gear"], g["kmh"]))
        check(g["dipRatio"] < 0.85, "torque dip during shifts: accel %.4f m/s²/frame vs %.4f normal (ratio %.2f)" % (g["dvShiftAvg"], g["dvNormalAvg"], g["dipRatio"]))
        eb = r["engineBrake"]
        check(eb["decel"] >= 1.0, "lifting off: engine braking %.2f m/s² (15 -> %.2f m/s in 1 s, gear D%d)" % (eb["decel"], eb["to"], eb["gearAfter"]))
        of = r["odoFuel"]
        check(of["odoDelta"] > 0.02 and abs(of["trip"] - of["odoDelta"]) < 0.002, "odometer +%.3f km and trip %.3f km advance while driving" % (of["odoDelta"], of["trip"]))
        check(of["fuelUsed"] > 0.005 and of["fuelPct"] < 100, "fuel gauge drops %.3f L in 5 s (%.1f%% left of 58 L tank)" % (of["fuelUsed"], of["fuelPct"]))
        rf = r["refuel"]
        check(rf["station"] is not None and rf["fuelAfter"] == 58.0 and abs(rf["x"] - 1196.1) < 0.5, "R at '%s' (OSM fuel POI) refills 12 L -> %.0f L without moving the car" % (rf["station"], rf["fuelAfter"]))
        rr = r["resetR"]
        check(abs(rr["x"] - 650) < 0.5 and abs(rr["y"] + 316) < 0.5, "R away from a gas station still resets to the road (%.1f, %.1f)" % (rr["x"], rr["y"]))
        rd = r["radio"]
        check(rd["after"] and rd["after"] != rd["before"] and rd["nodes"]["radio"] and rd["nodes"]["rain"] and rd["nodes"]["click"], "radio (G) toggles + Web Audio nodes ready (rain %s, radio %s, relay-click buf %s)" % (rd["nodes"]["rain"], rd["nodes"]["radio"], rd["nodes"]["click"]))
        check(r["cabin"] is not None, "decoupled cabin suspension state present (A3.cabinDyn)")

        # ---- shots ----
        print("== shots ==")
        for name, js in SHOT_JS.items():
            await pg.evaluate("OD.RND.freeCam=null;")
            await pg.evaluate(js)
            await pg.wait_for_timeout(700)
            sync = SHOT_SYNC_JS.get(name, "")
            if sync:
                await pg.evaluate(sync)
                await pg.wait_for_timeout(60)
            path = os.path.join(ROOT, "shots", name)
            await pg.screenshot(path=path)
            stt = json.loads(await pg.evaluate("JSON.stringify(OD.stats())"))
            print("  %-30s calls %3d tris %d" % (name, stt["calls"], stt["tris"]))
            check(stt["calls"] <= 210 and stt["tris"] <= 1550000, "%s within budget (calls %d, tris %d)" % (name, stt["calls"], stt["tris"]))
            dom = json.loads(await pg.evaluate("JSON.stringify({view: OD.S.view, gearBox: OD.DOM3.el.gearBox.textContent, cruiseTxt: OD.DOM3.el.cruise.textContent, cruiseHidden: OD.DOM3.el.cruise.classList.contains('hidden'), clCruiseHidden: OD.DOM3.el.clCruise.classList.contains('hidden'), clGear: OD.DOM3.el.clGear.textContent, clOdo: OD.DOM3.el.clOdo.textContent, clFuel: OD.DOM3.el.clFuel.textContent, trip: OD.DOM3.el.tripLine.textContent, wiperSvg: OD.DOM3.el.wiperSvg.style.display, wpL: OD.DOM3.el.wpL.getAttribute('transform'), sigHL: OD.DOM3.el.sigHL.classList.contains('on'), clSigL: OD.DOM3.el.clSigL.classList.contains('on'), wiperU: OD.DOM3.wiperU, wiperAngL: OD.DOM3.wiperAngL, speed: OD.DOM3.el.speedNum.textContent, cabin: OD.r11Info().cabin, amberL: OD.r11Info().amberL, rain: OD.r11Info().rain, cruise: OD.r11Info().cruise})"))
            print("     DOM:", json.dumps(dom, ensure_ascii=False))
            if name == "r11_cockpit_rain_wipers.png":
                check(dom["wiperSvg"] != "none" and dom["wiperU"] > 0.15 and dom["clGear"] in ("D3", "D4") and not dom["clCruiseHidden"] and dom["clSigL"] and dom["rain"], "cockpit rain shot: wipers sweeping (u %.2f, angle %.1f°), cluster gear %s, CRUISE shown, left arrow lit, odometer %s, fuel %s" % (dom["wiperU"], dom["wiperAngL"], dom["clGear"], dom["clOdo"], dom["clFuel"]))
                # wiper animation moves across frames
                await pg.wait_for_timeout(260)
                dom2 = json.loads(await pg.evaluate("JSON.stringify({u: OD.DOM3.wiperU, tr: OD.DOM3.el.wpL.getAttribute('transform')})"))
                check(abs(dom2["u"] - dom["wiperU"]) > 0.001 or dom2["tr"] != dom["wpL"], "wipers animate across frames (u %.3f -> %.3f)" % (dom["wiperU"], dom2["u"]))
            elif name == "r11_chase_rain_blinker.png":
                check(dom["sigHL"] and dom["amberL"] > 1.0 and dom["rain"], "chase rain shot: HUD left arrow lit, 3D amber lamp %.2f, speed %s km/h, gear %s" % (dom["amberL"], dom["speed"], dom["gearBox"]))
            elif name == "r11_cockpit_clear_cruise.png":
                check(dom["clGear"] in ("D3", "D4") and not dom["clCruiseHidden"] and dom["wiperSvg"] == "none" and not dom["rain"] and float(dom["clOdo"].split()[0].replace(",", "")) > 12458.0, "cockpit clear shot: gear %s, CRUISE %s, odometer %s, no wipers in clear weather" % (dom["clGear"], dom["cruise"]["target"], dom["clOdo"]))

        # ---- shot 4: clean start screen (new key legend + weather / radio toggles) ----
        await pg.evaluate("['onyang3d_rain','onyang3d_radio','onyang3d_odo','onyang3d_trip','onyang3d_fuel','onyang3d_car'].forEach(function(k){ localStorage.removeItem(k); });")
        await pg.reload(timeout=120000)
        await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
        await pg.wait_for_timeout(800)
        path = os.path.join(ROOT, "shots", "r11_start_controls.png")
        await pg.screenshot(path=path)
        stt = json.loads(await pg.evaluate("JSON.stringify(OD.stats())"))
        print("  %-30s calls %3d tris %d" % ("r11_start_controls.png", stt["calls"], stt["tris"]))
        check(stt["calls"] <= 210 and stt["tris"] <= 1550000, "r11_start_controls.png within budget (calls %d, tris %d)" % (stt["calls"], stt["tris"]))
        starttxt = await pg.evaluate("document.querySelector('#start').innerText")
        check("Q · E" in starttxt and "비상등" in starttxt and "크루즈" in starttxt and "날씨: 맑음 (T)" in starttxt and "라디오: 꺼짐 (G)" in starttxt and "차량: SUV (V)" in starttxt,
              "start screen shows the new key legend (깜빡이/비상등/크루즈/날씨/라디오) + weather & radio & SUV/세단 toggles")
        check(await pg.evaluate("document.querySelector('#btn-rain').offsetParent !== null && document.querySelector('#btn-radio').offsetParent !== null"), "start screen weather & radio buttons visible")

        ext = [u for u in reqs if not u.startswith("file://")]
        check(len(ext) == 0, "0 external requests (%d total requests = the file itself)" % len(reqs))
        check(len(errs) == 0, "0 page/console errors (%s)" % (errs[:3],))
        fails = [m for ok, m in results if not ok]
        print("\nROUND 11 VERIFICATION %s (%d checks, %d failed)" % ("PASSED" if not fails else "FAILED", len(results), len(fails)))
        for m in fails:
            print("  - " + m)
        await b.close()
    sys.exit(1 if fails else 0)


asyncio.run(main())
