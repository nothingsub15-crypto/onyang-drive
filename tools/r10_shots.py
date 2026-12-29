#!/usr/bin/env python3
"""Round 10 verification + screenshots (headless Chrome + SwiftShader WebGL).

Checks: 0 page/console errors, 0 external requests, real terrain (min/max/grades, uphill driving + gravity feel),
SUV <-> sedan toggle (V key, persisted), steering sync on both cars, caster self-centering, bloom NaN guard,
adaptive DPR ladder present, every planned OSM name sign placed, multi-page sign atlases.

Shots: shots/r10_signs_street.png, r10_signs_ontcheon.png, r10_signs_chungmu.png, r10_hill_slope.png,
       r10_sedan_chase.png, r10_suv_chase.png
Usage: python3 tools/r10_shots.py [--file onyang-drive-3d.html]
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


SHOTS = [
    # 1. downtown shopping street (온중로, 용화동) — lots of real OSM restaurant/shop signs: 김가네 용화점, 실키헤어, 달콤한샵 ...
    ("r10_signs_street.png", "(function(){ OD.setCar('suv', false); OD.startGame('free'); OD.setTimePhase(0); OD.setView(1); OD.RND.freeCam=null; "
     "OD.placeCar(-8,-1410,0.169); OD.S.camYaw=0.169; OD.setKey('ArrowUp', true); for(var i=0;i<45;i++) OD.step(1/60); OD.setKey('ArrowUp', false); })()"),
    # 2. 온천대로 — the avenue with the 골드마트 building sign and the street's post signs
    ("r10_signs_ontcheon.png", "(function(){ OD.setCar('suv', false); OD.startGame('free'); OD.setTimePhase(0); OD.setView(1); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.S.camYaw=1.84; "
     "OD.RND.freeCam={p:[668, OD.ter(668,-322)+3.4, 322], t:[745, OD.ter(745,-312)+3.4, 312], fov:56}; })()"),
    # 3. 온궁로 pedestrian shopping street by 온천대로 — 서브웨이, Cafe Terrace, 맘스터치, 롯데리아 ...
    ("r10_signs_ongung.png", "(function(){ OD.setCar('suv', false); OD.startGame('free'); OD.setTimePhase(0); OD.setView(1); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; "
     "OD.RND.freeCam={p:[612, OD.ter(612,-222)+3.4, 222], t:[655, OD.ter(655,-238)+4.2, 238], fov:58}; })()"),
    # 4. 충무로 — driving north along the avenue past the 골드마트 / 뚜레쥬르 / 정창호내과 building
    ("r10_signs_chungmu.png", "(function(){ OD.setCar('suv', false); OD.startGame('free'); OD.setTimePhase(0); OD.setView(1); OD.RND.freeCam=null; "
     "OD.placeCar(704.7,-320.5,0.275); OD.S.camYaw=0.275; OD.setKey('ArrowUp', true); for(var i=0;i<45;i++) OD.step(1/60); OD.setKey('ArrowUp', false); })()"),
    # 5. real uphill: 방축로54번길 climbs ~15 % — the SUV pitched nose-up on the grade
    ("r10_hill_slope.png", "(function(){ OD.setCar('suv', false); OD.startGame('free'); OD.setTimePhase(0); OD.setView(1); OD.RND.freeCam=null; "
     "OD.placeCar(-303.5,-247,3.105); OD.S.camYaw=3.105; OD.setKey('ArrowUp', true); for(var i=0;i<75;i++) OD.step(1/60); OD.setKey('ArrowUp', false); "
     "var c=OD.S.car; OD.RND.freeCam={p:[c.x+2.0, c.carY+2.0, -c.y+7.5], t:[c.x-0.1, c.carY+0.9, -c.y], fov:40}; })()"),
    # 6. sedan chase view driving on 온천대로
    ("r10_sedan_chase.png", "(function(){ OD.setCar('sedan', false); OD.startGame('free'); OD.setTimePhase(0); OD.setView(1); OD.RND.freeCam=null; "
     "OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.setKey('ArrowUp', true); for(var i=0;i<70;i++) OD.step(1/60); OD.setKey('ArrowUp', false); })()"),
    # 7. white SUV still intact (same spot)
    ("r10_suv_chase.png", "(function(){ OD.setCar('suv', false); OD.startGame('free'); OD.setTimePhase(0); OD.setView(1); OD.RND.freeCam=null; "
     "OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.setKey('ArrowUp', true); for(var i=0;i<70;i++) OD.step(1/60); OD.setKey('ArrowUp', false); })()"),
]

CHECKS_JS = r"""(function(){
  var out = {}, R = function(v, n) { var m = Math.pow(10, n === undefined ? 2 : n); return Math.round(v * m) / m; };
  // ---- 1. real terrain heights ----
  out.ter = { start: R(OD.ter(641.7, -314.4)), gokgyo: R(OD.ter(1711.6, 1703.2)), geumgok: R(OD.ter(4024.0, -3752.7)), cityhall: R(OD.ter(565.8, 598.2)), hillSE: R(OD.ter(3050, -4000)) };
  // ---- 2. uphill drive on 방축로54번길 ----
  OD.setCar('suv', false);
  OD.startGame('free'); OD.setView(1);
  OD.placeCar(-303.5, -247, 3.105); OD.S.car.v = 0; OD.S.camYaw = 3.105;
  var y0 = OD.S.car.carY, maxP = 0, minV = 99;
  OD.setKey('ArrowUp', true);
  for (var i = 0; i < 200; i++) { OD.step(1/60); if (Math.abs(OD.S.car.slopePitch) > Math.abs(maxP)) maxP = OD.S.car.slopePitch; }
  OD.setKey('ArrowUp', false);
  out.hill = { y0: R(y0), y1: R(OD.S.car.carY), climb: R(OD.S.car.carY - y0), pitchDeg: R(maxP * 180 / Math.PI), v: R(OD.S.car.v), x: R(OD.S.car.x), y: R(OD.S.car.y) };
  // gravity feel: coast 1 s from 10 m/s uphill vs flat
  OD.placeCar(-305, -274, 3.105); OD.S.car.v = 10; for (var i = 0; i < 60; i++) OD.step(1/60);
  var vUp = OD.S.car.v;
  OD.placeCar(641.7, -314.4, 1.84); OD.S.car.v = 10; for (var i = 0; i < 60; i++) OD.step(1/60);
  var vFlat = OD.S.car.v;
  OD.placeCar(-305, -274, 0.105); OD.S.car.v = 10; for (var i = 0; i < 60; i++) OD.step(1/60);   // downhill (reversed heading)
  var vDown = OD.S.car.v;
  out.gravity = { coastUphill: R(vUp), coastFlat: R(vFlat), coastDownhill: R(vDown) };
  // ---- 3. SUV <-> sedan toggle (V key) ----
  OD.setCar('suv', false);
  var suvG = OD.A3.cars.suv.G, sedG = OD.A3.cars.sedan.G;
  OD.setKey('KeyV', true); OD.setKey('KeyV', false);
  out.toggle1 = { type: OD.S.carType, activeIsSedan: OD.A3.carG === sedG, suvVisible: suvG.visible, sedanVisible: sedG.visible, saved: localStorage.getItem('onyang3d_car') };
  // ---- 3b. steering wheel visual sync on the sedan: steer right for 0.5 s at 6 m/s, then update the visual once ----
  OD.startGame('free'); OD.placeCar(641.7, -314.4, 1.84); OD.S.camYaw = 1.84; OD.S.car.v = 6;
  OD.setKey('ArrowRight', true); for (var i = 0; i < 30; i++) OD.step(1/60);
  var c = OD.S.car;
  OD.syncCarVisual();
  var fw = OD.A3.wheels.filter(function (w) { return w.steer; });
  out.steerSedan = { steer: R(c.steer, 4), wheelY: R(fw[0].pivot.rotation.y, 4), sync: Math.abs(fw[0].pivot.rotation.y + c.steer) < 1e-6, wheelDeg: R(OD.A3.steerDiag.wheelDeg, 2), wheelDegExpected: R(Math.max(-1, Math.min(1, c.steer / c.steerMax)) * 110, 2), frontWheels: fw.length };
  // caster self-centering: release steering while rolling > 4 m/s -> steer decays toward the caster target
  var sBefore = c.steer;
  OD.setKey('ArrowRight', false); for (var i = 0; i < 30; i++) OD.step(1/60);
  out.caster = { before: R(sBefore, 4), after: R(c.steer, 4), decayed: Math.abs(c.steer) < Math.abs(sBefore) * 0.8 };
  OD.setKey('KeyV', true); OD.setKey('KeyV', false);
  out.toggle2 = { type: OD.S.carType, activeIsSuv: OD.A3.carG === OD.A3.cars.suv.G, suvVisible: OD.A3.cars.suv.G.visible, saved: localStorage.getItem('onyang3d_car') };
  // ---- 4. bloom NaN guard in the bright-pass shader ----
  var fs = (OD.R3.bloom && OD.R3.bloom.matBright) ? OD.R3.bloom.matBright.fragmentShader : '';
  out.bloom = { built: !!OD.R3.bloom, nanGuard: fs.indexOf('c.r == c.r') >= 0, clamp48: fs.indexOf('48.0') >= 0 };
  // ---- 5. adaptive resolution ladder ----
  out.adaptive = { scale: OD.RND.qualityScale, base: OD.RND.dprBase, applied: OD.RND.dpr };
  // ---- 6. sign atlases ----
  var pages = 0; for (var pg = 0; pg < 4; pg++) { if (OD.W3.mats['signShop' + pg]) pages++; }
  out.signMats = { pages: pages, statsPages: OD.W3.stats.signShopPages };
  // ---- 7. audio (needs a key event to init the AudioContext) ----
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }));
  out.audio = OD.r10Info().audio;
  return JSON.stringify(out);
})()"""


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
        info = json.loads(await pg.evaluate("JSON.stringify({r10: OD.r10Info(), stats: OD.stats(), counts: OD.counts()})"))
        r10, st, cnt = info["r10"], info["stats"], info["counts"]
        await pg.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));")
        await pg.evaluate("localStorage.removeItem('onyang3d_car');")
        print("r10Info:", json.dumps(r10, ensure_ascii=False))
        print("stats:", st)
        check(True, "page loads with %d draw calls, %d triangles (budget 210 calls / 1.55M)" % (st["calls"], st["tris"]))
        check(st["calls"] <= 210 and st["tris"] <= 1550000, "start screen within draw-call / triangle budget")

        # ---- JS functional checks ----
        print("== functional checks ==")
        r = json.loads(await pg.evaluate(CHECKS_JS))
        print(json.dumps(r, ensure_ascii=False))
        t = r10["terrain"]
        check(t["w"] == 80 and t["h"] == 80, "baked terrain grid 80x80")
        check(abs(t["baseM"] - 26.73) < 0.1, "start elevation base %.2f m ASL" % t["baseM"])
        check(t["minM"] < 9 and t["maxM"] > 260, "real DEM range %.2f..%.2f m ASL (range %.1f m)" % (t["minM"], t["maxM"], t["rangeM"]))
        check(r["ter"]["gokgyo"] < r["ter"]["start"] - 10, "곡교천 is below the city (%.1f m rel start)" % r["ter"]["gokgyo"])
        check(r["ter"]["geumgok"] > r["ter"]["start"] + 10, "금곡초 is up on the hill (%.1f m rel start)" % r["ter"]["geumgok"])
        check(r["hill"]["climb"] > 2.5, "uphill drive: car climbs %.1f m along 방축로54번길 in 3.3 s (carY %.1f -> %.1f, v %.1f m/s)" % (r["hill"]["climb"], r["hill"]["y0"], r["hill"]["y1"], r["hill"]["v"]))
        check(r["hill"]["pitchDeg"] > 5, "car pitches nose-up on the grade (%.1f deg)" % r["hill"]["pitchDeg"])
        check(r["gravity"]["coastUphill"] < r["gravity"]["coastFlat"] - 0.3 and r["gravity"]["coastDownhill"] > r["gravity"]["coastFlat"] + 0.3,
              "gravity feel: coast 1 s from 10 m/s -> uphill %.2f, flat %.2f, downhill %.2f m/s" % (r["gravity"]["coastUphill"], r["gravity"]["coastFlat"], r["gravity"]["coastDownhill"]))
        check(r["toggle1"]["type"] == "sedan" and r["toggle1"]["activeIsSedan"] and r["toggle1"]["sedanVisible"] and not r["toggle1"]["suvVisible"] and r["toggle1"]["saved"] == "sedan",
              "V key switches to the sedan (sedan visible, SUV hidden, saved '%s')" % r["toggle1"]["saved"])
        check(r["toggle2"]["type"] == "suv" and r["toggle2"]["activeIsSuv"] and r["toggle2"]["suvVisible"] and r["toggle2"]["saved"] == "suv",
              "V key switches back to the white SUV (saved '%s')" % r["toggle2"]["saved"])
        check(r["steerSedan"]["sync"] and abs(r["steerSedan"]["wheelDeg"] - r["steerSedan"]["wheelDegExpected"]) < 1.0,
              "sedan front wheels + cockpit steering wheel follow S.car.steer 1:1 (steer %.4f rad, wheelDeg %.1f)" % (r["steerSedan"]["steer"], r["steerSedan"]["wheelDeg"]))
        check(r["caster"]["decayed"], "caster self-centering after release (steer %.3f -> %.3f rad)" % (r["caster"]["before"], r["caster"]["after"]))
        check(r["bloom"]["built"] and r["bloom"]["nanGuard"] and r["bloom"]["clamp48"], "bloom bright-pass has NaN guard + clamp(48)")
        check(r10["dpr"]["adaptiveOn"] is True and r["adaptive"]["scale"] == 1.0, "adaptive resolution ladder present (on=%s, scale %.2f of dpr %.2f)" % (r10["dpr"]["adaptiveOn"], r["adaptive"]["scale"], r["adaptive"]["base"]))
        s = r10["signs"]
        check(s["placedWall"] + s["placedPost"] == s["planned"] + s["generic"] and s["placedByKind"]["unplaced"] == 0,
              "every planned sign placed: %d wall (bld %d, poi %d, gen %d) + %d post (poi-post %d, place %d) = %d (planned %d + generic %d, unplaced %d %s)" % (
                  s["placedWall"], s["placedByKind"]["bld"], s["placedByKind"]["poi"], s["placedByKind"]["gen"], s["placedPost"], s["placedByKind"]["post"], s["placedByKind"]["place"], s["placedTotal"], s["planned"], s["generic"], s["placedByKind"]["unplaced"], s.get("unplacedNames")))
        check(s["pages"] >= 2 and r["signMats"]["pages"] == s["pages"], "multi-page sign atlases built (%d pages, %d unique tiles)" % (s["pages"], s["uniqueTiles"]))
        check(r["audio"]["dualOsc"] and r["audio"]["am"] and r["audio"]["noise"], "engine audio: dual detuned saw + ignition AM + noise band")

        # ---- shots ----
        print("== shots ==")
        await pg.evaluate("OD.setCar('suv', false); localStorage.removeItem('onyang3d_car');")
        for name, js in SHOTS:
            await pg.evaluate("OD.RND.freeCam=null;")
            await pg.evaluate(js)
            await pg.wait_for_timeout(900)
            path = os.path.join(ROOT, "shots", name)
            await pg.screenshot(path=path)
            stt = json.loads(await pg.evaluate("JSON.stringify(OD.stats())"))
            print("  %-26s calls %3d tris %d" % (name, stt["calls"], stt["tris"]))
            check(stt["calls"] <= 210 and stt["tris"] <= 1550000, "%s within budget (calls %d, tris %d)" % (name, stt["calls"], stt["tris"]))
        await pg.evaluate("OD.RND.freeCam=null;")

        ext = [u for u in reqs if not u.startswith("file://")]
        check(len(ext) == 0, "0 external requests (%d total requests = the file itself)" % len(reqs))
        check(len(errs) == 0, "0 page/console errors (%s)" % (errs[:3],))
        fails = [m for ok, m in results if not ok]
        print("\nROUND 10 VERIFICATION %s (%d checks, %d failed)" % ("PASSED" if not fails else "FAILED", len(results), len(fails)))
        for m in fails:
            print("  - " + m)
        await b.close()
    sys.exit(1 if fails else 0)


asyncio.run(main())
