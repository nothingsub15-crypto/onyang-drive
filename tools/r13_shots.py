#!/usr/bin/env python3
"""Round 13 proof shots — each on a brand-new page (fresh WebGL context), with a non-blank frame check + retry.

  1. shots/r13_dusk_cinematic_chase.png   — dusk low-angle backlight + aerial scatter + halation + filmic grade (chase)
  2. shots/r13_day_cinematic_cockpit.png  — day cockpit: live mirrors, unobstructed cluster, noise/filmic, straight wheel
  3. shots/r13_rain_particles_chase.png   — rain chase: ballistic wheel spray, wet road, brake-lamp halation
  4. shots/r13_steer_left_cockpit.png     — cockpit steering left: wheel CCW, road wheel -deg (ratio 15:1)
  5. shots/r13_steer_right_cockpit.png    — cockpit steering right: wheel CW, road wheel +deg (ratio 15:1)
  6. shots/r13_highspeed_blur.png         — 100+ km/h radial motion blur + camera shake

The headless SwiftShader context can drop on long sessions, so every proof image is taken on a fresh page and verified
(mean luminance inside the expected range + the driving/steering state checked after the capture). States are written to
shots/r13_shots_state.json.

Usage: python3 tools/r13_shots.py [--file onyang-drive-3d.html] [--only name,name]
"""
import argparse, asyncio, json, os, sys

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

# (name, setup JS, wait frames, pre-shot JS (just before the capture; 2 frames), valid luminance range, judge(js_state) -> (cond, msg))
SHOTS_DEF = [
    ("r13_dusk_cinematic_chase.png",
     "(function(){ OD.setCar('suv',false); OD.setTimePhase(1); OD.setRain(false); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; "
     "OD.placeCar(-105, 1824, -1.924); OD.S.camYaw=-1.924; OD.S.car.v=10; OD.setKey('ArrowUp',true); for (var i=0;i<140;i++) OD.step(1/60); OD.setKey('ArrowUp',false); })()",
     8, None, (70, 170),
     lambda s: (s["state"]["phase"] == 1 and s["state"]["onRoad"] and s["state"]["kmh"] > 35 and s["r13"]["fogSun"]["mix"] >= 0.8 and s["r13"]["bloom"]["compositeHalo"] >= 0.5,
                "r13_dusk_cinematic_chase.png: dusk low sun (elev %.0f deg) backlit chase, fog scatter mix %.2f, halo %.2f, %s km/h on %s (mean %.0f)" % (
                    s["r13"]["sun"]["elDeg"], s["r13"]["fogSun"]["mix"], s["r13"]["bloom"]["compositeHalo"], s["state"]["kmh"], "road" if s["state"]["onRoad"] else "off-road", s["_mean"]))),

    ("r13_day_cinematic_cockpit.png",
     "(function(){ OD.setCar('suv',false); OD.setTimePhase(0); OD.setRain(false); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null; "
     "OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.setKey('ArrowUp',true); for (var i=0;i<270;i++) OD.step(1/60); OD.setKey('ArrowUp',false); "
     "OD.setKey('KeyU',true); OD.setKey('KeyU',false); OD.S.noticeT=0; OD.S.notice=''; })()",
     6, None, (55, 200),
     lambda s: (s["state"]["view"] == 2 and abs(s["state"]["steeringWheelDeg"]) < 0.5 and s["r13"]["domWheelTransform"] == "rotate(0deg)" and s["r13"]["procNoiseMats"] >= 10 and s["r13"]["fogScatterMats"] >= 100,
                "r13_day_cinematic_cockpit.png: day cockpit, straight wheel (%s), %d noise materials, %d fog-scatter materials, grade sat %.2f contrast %.2f (mean %.0f)" % (
                    s["r13"]["domWheelTransform"], s["r13"]["procNoiseMats"], s["r13"]["fogScatterMats"], s["r13"]["grade"]["sat"], s["r13"]["grade"]["contrast"], s["_mean"]))),

    ("r13_rain_particles_chase.png",
     "(function(){ OD.setCar('suv',false); OD.setTimePhase(0); OD.setRain(true); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; "
     "OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.car.v=12; OD.setKey('ArrowUp',true); for (var i=0;i<190;i++) OD.step(1/60); OD.setKey('ArrowUp',false); OD.S.noticeT=0; OD.S.notice=''; })()",
     12, "OD.setKey('ArrowDown', true); OD.setKey('KeyQ', true); OD.setKey('KeyQ', false); OD.S.noticeT=0; OD.S.notice='';", (40, 170),
     lambda s: (s["r13"]["spray"]["alive"] >= 40 and s["r13"]["spray"]["spawnedWater"] >= 100 and s["state"]["rain"] and s["state"]["onRoad"],
                "r13_rain_particles_chase.png: rain chase %s km/h, water spray alive %d (spawned %d), wet road, brake lamps on (mean %.0f)" % (
                    s["state"]["kmh"], s["r13"]["spray"]["alive"], s["r13"]["spray"]["spawnedWater"], s["_mean"]))),

    ("r13_steer_left_cockpit.png",
     "(function(){ OD.setCar('suv',false); OD.setTimePhase(0); OD.setRain(false); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null; "
     "OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.car.v=8; OD.setKey('ArrowUp',true); OD.setKey('ArrowLeft',true); for (var i=0;i<26;i++) OD.step(1/60); OD.S.noticeT=0; OD.S.notice=''; })()",
     3, None, (50, 190),
     lambda s: (s["state"]["steeringWheelDeg"] < -80 and s["state"]["wheelAngleDeg"] < -5 and abs(s["state"]["steeringWheelDeg"] / s["state"]["wheelAngleDeg"] - 15) < 1e-6
                and s["r13"]["steering"]["wheelMeshMatchesPhysics"] and s["r13"]["domWheelTransform"].startswith("rotate(-"),
                "r13_steer_left_cockpit.png: LEFT — steering wheel %.1f deg (CCW), front road wheel %.2f deg, ratio %.1f, 3D front-wheel pivot %.4f rad (mean %.0f)" % (
                    s["state"]["steeringWheelDeg"], s["state"]["wheelAngleDeg"], s["state"]["steeringWheelDeg"] / s["state"]["wheelAngleDeg"], s["r13"]["steering"]["frontWheelPivotRotY"], s["_mean"]))),

    ("r13_steer_right_cockpit.png",
     "(function(){ OD.setCar('suv',false); OD.setTimePhase(0); OD.setRain(false); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null; "
     "OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.car.v=8; OD.setKey('ArrowUp',true); OD.setKey('ArrowRight',true); for (var i=0;i<26;i++) OD.step(1/60); OD.S.noticeT=0; OD.S.notice=''; })()",
     3, None, (50, 190),
     lambda s: (s["state"]["steeringWheelDeg"] > 80 and s["state"]["wheelAngleDeg"] > 5 and abs(s["state"]["steeringWheelDeg"] / s["state"]["wheelAngleDeg"] - 15) < 1e-6
                and s["r13"]["steering"]["wheelMeshMatchesPhysics"] and s["r13"]["domWheelTransform"].startswith("rotate("),
                "r13_steer_right_cockpit.png: RIGHT — steering wheel %.1f deg (CW), front road wheel %.2f deg, ratio %.1f, 3D front-wheel pivot %.4f rad (mean %.0f)" % (
                    s["state"]["steeringWheelDeg"], s["state"]["wheelAngleDeg"], s["state"]["steeringWheelDeg"] / s["state"]["wheelAngleDeg"], s["r13"]["steering"]["frontWheelPivotRotY"], s["_mean"]))),

    ("r13_highspeed_blur.png",
     "(function(){ var rr=null; for (var k=0;k<OD.M.roads.length;k++){ if(OD.M.roads[k].n==='\\uc2dc\\ubbfc\\ub85c'&&!OD.M.roads[k].br){rr=OD.M.roads[k];break;} } var p=rr.p,i0=1; "
     "var ha=Math.atan2(p[2*i0+2]-p[2*i0], p[2*i0+3]-p[2*i0+1]); OD.setCar('suv',false); OD.setTimePhase(0); OD.setRain(false); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; "
     "OD.placeCar(p[2*i0], p[2*i0+1], ha); OD.S.camYaw=ha; OD.S.car.v=29; OD.setKey('ArrowUp',true); for (var i=0;i<40;i++) OD.step(1/60); OD.setKey('ArrowUp',false); OD.S.noticeT=0; OD.S.notice=''; })()",
     10, None, (70, 180),
     lambda s: (s["state"]["kmh"] >= 90 and s["r13"]["motionBlur"] >= 0.02 and s["r13"]["bloom"]["compositeBlur"] >= 0.02 and s["r13"]["cameraShake"]["drive"] >= 0.04,
                "r13_highspeed_blur.png: %s km/h chase, radial blur %.4f, camera shake drive %.3f (mean %.0f)" % (
                    s["state"]["kmh"], s["r13"]["motionBlur"], s["r13"]["cameraShake"]["drive"], s["_mean"]))),
]


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="onyang-drive-3d.html")
    ap.add_argument("--only", default="")
    a = ap.parse_args()
    only = set(x for x in a.only.split(",") if x)
    url = "file://" + os.path.abspath(os.path.join(ROOT, a.file))
    from playwright.async_api import async_playwright
    states = {}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        for name, setup_js, nframes, pre_js, valid, judge in SHOTS_DEF:
            if only and name not in only:
                continue
            ok = False; m = -1.0; st = None; errs = []
            for attempt in range(4):
                pg = await ctx.new_page()
                perrs = []
                pg.on("pageerror", lambda e: perrs.append("PAGE " + str(e)[:200]))
                pg.on("console", lambda mm: perrs.append("CONSOLE " + mm.text[:200]) if mm.type == "error" else None)
                await pg.goto(url, timeout=120000)
                await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
                await pg.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));")
                await pg.evaluate(setup_js)
                f0 = await pg.evaluate("OD.RND.frameNo")
                for _ in range(90):
                    await pg.wait_for_timeout(250)
                    if await pg.evaluate("OD.RND.frameNo") >= f0 + nframes:
                        break
                if pre_js:
                    await pg.evaluate(pre_js)
                    f1 = await pg.evaluate("OD.RND.frameNo")
                    for _ in range(40):
                        await pg.wait_for_timeout(200)
                        if await pg.evaluate("OD.RND.frameNo") >= f1 + 2:
                            break
                await pg.evaluate("OD.S.noticeT = 0; OD.S.notice = '';")
                path = os.path.join(SHOTS, name)
                await pg.screenshot(path=path)
                m = float(np.asarray(Image.open(path).convert("L")).astype(float).mean())
                raw = await pg.evaluate("JSON.stringify({state: OD.state(), r13: OD.r13Info(), stats: OD.stats()})")
                st = json.loads(raw)
                st["_mean"] = round(m, 1)
                errs.extend(perrs)
                await pg.close()
                if valid[0] <= m <= valid[1]:
                    ok = True
                    break
                print("   retry %s (attempt %d): frame mean %.1f outside %s" % (name, attempt + 1, m, valid))
            cond, msg = judge(st) if st else (False, "no state")
            states[name] = st
            check(ok and cond and len(errs) == 0, msg + (" errs %s" % errs[:2] if errs else ""))
        with open(os.path.join(SHOTS, "r13_shots_state.json"), "w", encoding="utf-8") as f:
            json.dump(states, f, ensure_ascii=False, indent=1)
        fails = [mm for ok, mm in results if not ok]
        print("\nROUND 13 PROOF SHOTS %s (%d checks, %d failed)" % ("PASSED" if not fails else "FAILED", len(results), len(fails)))
        for mm in fails:
            print("  - " + mm)
        await b.close()
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
