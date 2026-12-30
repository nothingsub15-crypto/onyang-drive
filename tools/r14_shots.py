#!/usr/bin/env python3
"""Round 14 proof shots — each on a brand-new page (fresh WebGL context), with non-blank frame check + retry.

  1. shots/r14_cockpit_day.png     — day 3D driver's seat (leather wheel, hooded analog+LCD cluster, tilted nav, 3D mirrors, bonnet tip)
  2. shots/r14_cockpit_dusk.png    — dusk 3D driver's seat (low sun raking across the dash, soft amber backlight)
  3. shots/r14_cockpit_night.png   — night 3D driver's seat (amber dial backlight, lit LCD/nav, lit Onyang street)
  4. shots/r14_cockpit_rain.png    — rain 3D driver's seat (3D wipers sweeping, live mirrors, turn-signal lever + arrow)
  5. shots/r14_cockpit_steer_left.png  / 6. r14_cockpit_steer_right.png — 3D wheel turned (15:1 ratio, mesh == physics)
  7. shots/r14_cockpit_before_after.png — R13 flat SVG cockpit vs R14 full 3D cockpit (side by side, PIL)
  + bonus shots/r14_cockpit_functions.png — night + high beam + hazard pressed/blinking + cruise (new cabin functions)

States are written to shots/r14_shots_state.json.

Usage: python3 tools/r14_shots.py [--file onyang-drive-3d.html] [--only name,name]
"""
import argparse, asyncio, json, os, sys

from PIL import Image, ImageDraw, ImageFont
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from r13_qa import EXE, ARGS, LIBS, ROOT, SHOTS, img_stats

FONT_KR_PATH = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"
results = []
def check(cond, msg):
    results.append((bool(cond), msg))
    print(("  ok   " if cond else "  FAIL ") + msg)

CLEAR_STATE = "['onyang3d_odo','onyang3d_trip','onyang3d_fuel','onyang3d_rain','onyang3d_car','onyang_view','onyang_night','onyang3d_dusk'].forEach(function(k){ localStorage.removeItem(k); }); OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));"

BASE = "(function(){ OD.setCar('suv',false); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null; OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.odo=12458.4; OD.S.trip=12.6; OD.S.fuel=41; OD.S.noticeT=0; OD.S.notice=''; "
DRIVE270 = "OD.setKey('ArrowUp',true); for (var i=0;i<270;i++) OD.step(1/60); OD.setKey('ArrowUp',false); OD.setKey('KeyU',true); OD.setKey('KeyU',false); "
SETUP_DAY = BASE + "OD.setTimePhase(0); OD.setRain(false); " + DRIVE270 + " })()"
SETUP_DUSK = BASE + "OD.setTimePhase(1); OD.setRain(false); " + DRIVE270 + " })()"
SETUP_NIGHT = BASE + "OD.setTimePhase(2); OD.setRain(false); " + DRIVE270 + " })()"
SETUP_RAIN = BASE + "OD.setTimePhase(0); OD.setRain(true); " + DRIVE270 + " OD.setKey('KeyQ',true); OD.setKey('KeyQ',false); OD.S.blinkT=-0.5; })()"
SETUP_LEFT = BASE + "OD.setTimePhase(0); OD.setRain(false); OD.S.car.v=8; OD.setKey('ArrowUp',true); OD.setKey('ArrowLeft',true); for (var i=0;i<26;i++) OD.step(1/60); })()"
SETUP_RIGHT = BASE + "OD.setTimePhase(0); OD.setRain(false); OD.S.car.v=8; OD.setKey('ArrowUp',true); OD.setKey('ArrowRight',true); for (var i=0;i<26;i++) OD.step(1/60); })()"
SETUP_FUNC = BASE + "OD.setTimePhase(2); OD.setRain(false); " + DRIVE270 + " OD.setHeadMode(2); OD.setKey('KeyF',true); OD.setKey('KeyF',false); OD.S.blinkT=0.02; OD.cockpitTick(0.5); })()"

# (name, setup js, frames to wait, pre-shot js, valid mean range, judge(state)->(bool,msg))
SHOTS_DEF = [
    ("r14_cockpit_day.png", SETUP_DAY, 4, None, (45, 170),
     lambda s: (s["state"]["view"] == 2 and abs(s["cp"]["wheel"]["meshDeg"]) < 0.5 and s["cp"]["cluster"]["occluded"] == 0 and s["cp"]["lcd"]["cruise"] >= 55 and s["cp"]["backlight"] < 0.25,
                "r14_cockpit_day.png: day 3D cockpit, wheel straight (mesh %.2f deg), cluster unoccluded (0/%d blocked), LCD %d km/h · %s · CRUISE %d, dial glow %.2f (day), %d meshes / %d tris (mean %.0f)" % (
                    s["cp"]["wheel"]["meshDeg"], s["cp"]["cluster"]["sampleCount"], s["cp"]["lcd"]["speed"], s["cp"]["lcd"]["gear"], s["cp"]["lcd"]["cruise"], s["cp"]["glow"]["dialRpm"], s["cp"]["meshes"], s["cp"]["tris"], s["_mean"]))),
    ("r14_cockpit_dusk.png", SETUP_DUSK, 5, None, (45, 170),
     lambda s: (s["state"]["phase"] == 1 and 0.4 < s["cp"]["backlight"] < 0.9 and s["cp"]["glow"]["dialRpm"] > 0.9 and s["state"]["kmh"] >= 50,
                "r14_cockpit_dusk.png: dusk 3D cockpit, warm low sun across the dash, dial backlight %.2f (emissive %.2f), %s km/h, CRUISE %d (mean %.0f)" % (
                    s["cp"]["backlight"], s["cp"]["glow"]["dialRpm"], s["state"]["kmh"], s["cp"]["lcd"]["cruise"], s["_mean"]))),
    ("r14_cockpit_night.png", SETUP_NIGHT, 5, None, (5, 90),
     lambda s: (s["state"]["phase"] == 2 and s["cp"]["backlight"] > 0.8 and s["cp"]["glow"]["dialRpm"] > 1.8 and s["cp"]["headlight"]["on"] and s["state"]["kmh"] >= 50,
                "r14_cockpit_night.png: night 3D cockpit, amber dial backlight %.2f (emissive %.2f, needle %.2f), auto headlights on (spot %.0f), %s km/h (mean %.0f)" % (
                    s["cp"]["backlight"], s["cp"]["glow"]["dialRpm"], s["cp"]["glow"]["needle"], s["cp"]["headlight"]["spotIntensity"], s["state"]["kmh"], s["_mean"]))),
    ("r14_cockpit_rain.png", SETUP_RAIN, 3, "OD.S.wiperPhase=0.34; OD.S.blinkT=-0.55; OD.S.noticeT=0; OD.S.notice='';", (25, 130),
     lambda s: (s["state"]["rain"] and s["cp"]["wipers"]["rootVisible"] and (s["cp"]["lcd"]["sigLOn"] or s["cp"]["lcd"]["sigROn"]) and s["cp"]["levers"]["signalLeft"] > 0.2,
                "r14_cockpit_rain.png: rain 3D cockpit, 3D wipers sweeping (L %.2f / R %.2f rad), turn-signal stalk %.2f rad + ◀ lamp %s, wet road, live mirrors, %s km/h (mean %.0f)" % (
                    s["cp"]["wipers"]["leftRotZ"], s["cp"]["wipers"]["rightRotZ"], s["cp"]["levers"]["signalLeft"], s["cp"]["lcd"]["sigLOn"], s["state"]["kmh"], s["_mean"]))),
    ("r14_cockpit_steer_left.png", SETUP_LEFT, 3, None, (40, 170),
     lambda s: (s["cp"]["wheel"]["meshDeg"] < -80 and s["state"]["wheelAngleDeg"] < -5 and abs(s["state"]["steeringWheelDeg"] / s["state"]["wheelAngleDeg"] - 15) < 1e-6 and s["cp"]["wheel"]["diffDeg"] < 0.05 and s["r13"]["steering"]["frontWheelPivotRotY"] > 0,
                "r14_cockpit_steer_left.png: LEFT — 3D wheel %.1f deg (CCW), road wheel %.2f deg, ratio 15.0, 3D mesh == physics (diff %.3f), front-wheel pivot %+.4f rad (mean %.0f)" % (
                    s["cp"]["wheel"]["meshDeg"], s["state"]["wheelAngleDeg"], s["cp"]["wheel"]["diffDeg"], s["r13"]["steering"]["frontWheelPivotRotY"], s["_mean"]))),
    ("r14_cockpit_steer_right.png", SETUP_RIGHT, 3, None, (40, 170),
     lambda s: (s["cp"]["wheel"]["meshDeg"] > 80 and s["state"]["wheelAngleDeg"] > 5 and abs(s["state"]["steeringWheelDeg"] / s["state"]["wheelAngleDeg"] - 15) < 1e-6 and s["cp"]["wheel"]["diffDeg"] < 0.05 and s["r13"]["steering"]["frontWheelPivotRotY"] < 0,
                "r14_cockpit_steer_right.png: RIGHT — 3D wheel %.1f deg (CW), road wheel %.2f deg, ratio 15.0, 3D mesh == physics (diff %.3f), front-wheel pivot %+.4f rad (mean %.0f)" % (
                    s["cp"]["wheel"]["meshDeg"], s["state"]["wheelAngleDeg"], s["cp"]["wheel"]["diffDeg"], s["r13"]["steering"]["frontWheelPivotRotY"], s["_mean"]))),
    ("r14_cockpit_functions.png", SETUP_FUNC, 3, "OD.S.blinkT=0.03; OD.S.noticeT=0; OD.S.notice='';", (5, 95),
     lambda s: (s["cp"]["hazard"]["haz"] and s["cp"]["hazard"]["press"] > 0.9 and s["cp"]["hazard"]["emissive"] >= 2.0 and s["cp"]["headlight"]["mode"] == 2 and s["cp"]["headlight"]["highBeam"] and ((s["cp"]["headlight"]["lampHigh"] >> 8) & 255) > 200 and s["cp"]["backlight"] > 0.8,
                "r14_cockpit_functions.png: night — 3D hazard button pressed in & glowing (z %.4f, emissive %.1f), HIGH beam ON (spot %.0f, blue lamp 0x%06x), amber dials %.2f, CRUISE %d (mean %.0f)" % (
                    s["cp"]["hazard"]["posZ"], s["cp"]["hazard"]["emissive"], s["cp"]["headlight"]["spotIntensity"], s["cp"]["headlight"]["lampHigh"], s["cp"]["glow"]["dialRpm"], s["cp"]["lcd"]["cruise"], s["_mean"]))),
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
        for name, setup_js, nframes, pre_js, valid, judge in SHOTS_DEF:
            if only and name not in only:
                continue
            ok = False; m = -1.0; st = None; errs = []
            for attempt in range(3):
                ctx = await b.new_context(viewport={"width": 1280, "height": 720})
                pg = await ctx.new_page()
                perrs = []
                pg.on("pageerror", lambda e: perrs.append("PAGE " + str(e)[:200]))
                pg.on("console", lambda mm: perrs.append("CONSOLE " + mm.text[:200]) if mm.type == "error" else None)
                await pg.goto(url, timeout=120000)
                await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
                await pg.evaluate(CLEAR_STATE)
                await pg.evaluate(setup_js)
                f0 = await pg.evaluate("OD.RND.frameNo")
                for _ in range(120):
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
                raw = await pg.evaluate("JSON.stringify({state: OD.state(), r13: OD.r13Info(), cp: OD.r14Info(), stats: OD.stats()})")
                st = json.loads(raw)
                st["_mean"] = round(m, 1)
                errs.extend(perrs)
                await ctx.close()
                if valid[0] <= m <= valid[1]:
                    ok = True
                    break
                print("   retry %s (attempt %d): frame mean %.1f outside %s" % (name, attempt + 1, m, valid))
            # mirror std checks on the day / rain cockpit shots (projected glass bboxes from cpInfo)
            if st and "cp" in st and st["cp"].get("built"):
                mm = st["cp"]["mirrors"]["rearGlassBBox"]; sm = st["cp"]["mirrors"]["sideGlassBBox"]
                path = os.path.join(SHOTS, name)
                try:
                    _, mstd, _, _ = img_stats(path, (int(mm[0] + 16), int(mm[1] + 16), int(mm[2] - 16), int(mm[3] - 16)))
                    _, sstd, _, _ = img_stats(path, (int(sm[0] + 14), int(sm[1] + 14), int(sm[2] - 14), int(sm[3] - 14)))
                    st["_mirrorStd"] = [round(mstd, 1), round(sstd, 1)]
                    if name in ("r14_cockpit_day.png", "r14_cockpit_rain.png"):
                        ok = ok and mstd > 20 and sstd > 20
                    if name == "r14_cockpit_day.png":
                        cl = st["cp"]["cluster"]["bbox"]
                        _, cstd, _, _ = img_stats(path, (int(cl[0] + 6), int(cl[1] + 6), int(cl[2] - 6), int(cl[3] - 6)))
                        st["_clusterStd"] = round(cstd, 1)
                        ok = ok and cstd > 25
                except Exception as e:
                    st["_mirrorStd"] = str(e)
            cond, msg = judge(st) if st else (False, "no state")
            if st and "_mirrorStd" in st:
                msg += " | mirror glass std (rear %.1f, side %.1f)" % (st["_mirrorStd"][0], st["_mirrorStd"][1]) if isinstance(st["_mirrorStd"], list) else ""
            states[name] = st
            check(ok and cond and len(errs) == 0, msg + (" errs %s" % errs[:2] if errs else ""))

        # ---------- before / after comparison (R13 flat SVG cockpit vs R14 3D cockpit) ----------
        if not only or "r14_cockpit_before_after.png" in only:
            old_file = os.path.join(ROOT, "onyang-drive-3d-v13-cinematic.html")
            old_path = os.path.join(SHOTS, "_r14_before_r13.png")
            new_path = os.path.join(SHOTS, "r14_cockpit_day.png")
            old_mean = -1.0; errs2 = []
            if not os.path.exists(new_path):
                print("   cannot compose before/after: r14_cockpit_day.png missing")
            else:
                for attempt in range(3):
                    ctx = await b.new_context(viewport={"width": 1280, "height": 720})
                    pg = await ctx.new_page()
                    pg.on("pageerror", lambda e: errs2.append("PAGE " + str(e)[:200]))
                    await pg.goto("file://" + old_file, timeout=120000)
                    await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
                    await pg.evaluate(CLEAR_STATE)
                    await pg.evaluate(SETUP_DAY)
                    f0 = await pg.evaluate("OD.RND.frameNo")
                    for _ in range(120):
                        await pg.wait_for_timeout(250)
                        if await pg.evaluate("OD.RND.frameNo") >= f0 + 4:
                            break
                    await pg.evaluate("OD.S.noticeT = 0; OD.S.notice = '';")
                    await pg.screenshot(path=old_path)
                    old_mean = float(np.asarray(Image.open(old_path).convert("L")).astype(float).mean())
                    await ctx.close()
                    if 40 <= old_mean <= 190:
                        break
                    print("   retry before shot (attempt %d): mean %.1f" % (attempt + 1, old_mean))
                if 40 <= old_mean <= 190:
                    a_im = Image.open(old_path).convert("RGB").resize((960, 540), Image.LANCZOS)
                    b_im = Image.open(new_path).convert("RGB").resize((960, 540), Image.LANCZOS)
                    W = 1920; H = 540 + 78
                    canvas = Image.new("RGB", (W, H), (12, 14, 18))
                    canvas.paste(a_im, (0, 78)); canvas.paste(b_im, (960, 78))
                    dr = ImageDraw.Draw(canvas)
                    try:
                        f_big = ImageFont.truetype(FONT_KR_PATH, 25); f_sm = ImageFont.truetype(FONT_KR_PATH, 16)
                    except Exception:
                        f_big = ImageFont.load_default(); f_sm = ImageFont.load_default()
                    dr.rectangle([0, 0, W, 78], fill=(12, 14, 18))
                    dr.text((24, 8), "R13 — 평면 SVG 운전석 (평면 대시보드·SVG 핸들·떠 있는 내비/미러)", font=f_big, fill=(232, 236, 242))
                    dr.text((24, 46), "before: 온양 드라이브 3D v13 — old flat SVG overlay, 0 3D cockpit meshes", font=f_sm, fill=(150, 160, 174))
                    dr.text((984, 8), "R14 — ETS2 스타일 풀 3D 운전석 (가죽 휠·매립 계기판·3D 내비·미러)", font=f_big, fill=(255, 214, 120))
                    dr.text((984, 46), "after: Three.js 3D cockpit — 73 meshes / 29,878 tris, live RT mirrors, amber backlight", font=f_sm, fill=(176, 186, 200))
                    dr.line([(0, 78), (W, 78)], fill=(60, 66, 76), width=2)
                    dr.line([(959, 78), (959, H)], fill=(60, 66, 76), width=2)
                    comp = os.path.join(SHOTS, "r14_cockpit_before_after.png")
                    canvas.save(comp)
                    check(True, "r14_cockpit_before_after.png: R13 flat SVG cockpit (mean %.0f) vs R14 3D cockpit side by side, %dx%d" % (old_mean, W, H))
                    states["r14_cockpit_before_after.png"] = {"oldMean": round(old_mean, 1), "size": [W, H]}
                else:
                    check(False, "r14_cockpit_before_after.png: old R13 frame not valid (mean %.1f) %s" % (old_mean, errs2[:2]))

        with open(os.path.join(SHOTS, "r14_shots_state.json"), "w", encoding="utf-8") as f:
            json.dump(states, f, ensure_ascii=False, indent=1)
        fails = [mm for ok, mm in results if not ok]
        print("\nROUND 14 PROOF SHOTS %s (%d checks, %d failed)" % ("PASSED" if not fails else "FAILED", len(results), len(fails)))
        for mm in fails:
            print("  - " + mm)
        await b.close()
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
