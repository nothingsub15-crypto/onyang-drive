#!/usr/bin/env python3
"""Round 15 proof shots — each on a brand-new page (fresh WebGL context), with non-blank frame check + retry.

  1. shots/r15_dusk_chase.png    — dusk 은행나무길: branching ginkgo + FBM sunset cloud dome + rebuilt road
  2. shots/r15_cockpit_day.png   — day 3D cockpit: sharp 2x LCD/nav, parked wipers on a clear day, new sky/buildings/trees
  3. shots/r15_cockpit_dusk.png  — dusk 3D cockpit: sunset cloud sky + low sun on the dash + amber cluster
  4. shots/r15_cockpit_night.png — night 3D cockpit: soft volumetric headlights + lit windows + amber backlight
  5. shots/r15_cockpit_rain.png  — rain 3D cockpit: rain-glass droplets wiped by the 3D wipers + live mirrors
  6. shots/r15_station_day.png   — 온양온천역 plaza: new cherry trees + rooftop equipment + FBM cloud sky
  7. shots/r15_before_after.png  — R14 vs R15 (dusk chase, day cockpit, night cockpit) side by side (PIL)

States are written to shots/r15_shots_state.json.

Usage: python3 tools/r15_shots.py [--file onyang-drive-3d.html] [--only name,name]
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

SETUP_DUSK_CHASE = ("(function(){ OD.setCar('suv',false); OD.setTimePhase(1); OD.setRain(false); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; "
                    "OD.placeCar(-105, 1824, -1.924); OD.S.camYaw=-1.924; OD.S.car.v=10; OD.setKey('ArrowUp',true); for (var i=0;i<140;i++) OD.step(1/60); OD.setKey('ArrowUp',false); OD.S.noticeT=0; OD.S.notice=''; })()")

BASE = "(function(){ OD.setCar('suv',false); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null; OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.odo=12458.4; OD.S.trip=12.6; OD.S.fuel=41; OD.S.noticeT=0; OD.S.notice=''; "
DRIVE270 = "OD.setKey('ArrowUp',true); for (var i=0;i<270;i++) OD.step(1/60); OD.setKey('ArrowUp',false); OD.setKey('KeyU',true); OD.setKey('KeyU',false); "
SETUP_DAY = BASE + "OD.setTimePhase(0); OD.setRain(false); " + DRIVE270 + " })()"
SETUP_DUSK = BASE + "OD.setTimePhase(1); OD.setRain(false); " + DRIVE270 + " })()"
SETUP_NIGHT = BASE + "OD.setTimePhase(2); OD.setRain(false); " + DRIVE270 + " })()"
SETUP_RAIN = BASE + "OD.setTimePhase(0); OD.setRain(true); " + DRIVE270 + " OD.setKey('KeyQ',true); OD.setKey('KeyQ',false); OD.S.blinkT=-0.5; OD.S.wiperPhase=0.34; })()"
SETUP_STATION = ("(function(){ OD.setCar('suv',false); OD.setTimePhase(0); OD.setRain(false); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; "
                 "OD.placeCar(651.8,-358.3,-0.6); OD.S.camYaw=-0.6; OD.setKey('ArrowUp',true); for (var i=0;i<40;i++) OD.step(1/60); OD.setKey('ArrowUp',false); OD.S.car.v=0; "
                 "OD.S.noticeT=0; OD.S.notice=''; OD.RND.freeCam={p:[736,6.4,328], t:[666,4.5,386], fov:56}; })()")


def _judge_dusk_chase(s):
    r15 = s["r15"]
    return (s["state"]["phase"] == 1 and s["state"]["onRoad"] and s["state"]["kmh"] > 35 and s["r13"]["fogSun"]["mix"] >= 0.8
            and r15["sky"]["dome"] and r15["sky"]["phase"] == 1 and r15["sky"]["coverage"] > 0.5 and r15["leaf"]["shader"]
            and r15["leaf"]["branches"]["kinds"]["ginkgo"] > 300 and r15["roofProps"]["boxes"] > 400,
            "r15_dusk_chase.png: dusk 은행나무길 — FBM sunset cloud dome (coverage %.2f), %d branching ginkgo limbs-clusters (%d leaf cards), %d rooftop boxes, fog scatter mix %.2f, %s km/h on %s (mean %.0f)" % (
                r15["sky"]["coverage"], r15["leaf"]["branches"]["kinds"]["ginkgo"], r15["leaf"]["cards"], r15["roofProps"]["boxes"],
                s["r13"]["fogSun"]["mix"], s["state"]["kmh"], "road" if s["state"]["onRoad"] else "off-road", s["_mean"]))


def _judge_cp_day(s):
    cp = s["cp"]; r15 = s["r15"]; c15 = cp.get("r15", {})
    return (s["state"]["view"] == 2 and abs(cp["wheel"]["meshDeg"]) < 0.5 and cp["cluster"]["occluded"] == 0 and cp["lcd"]["cruise"] >= 55
            and cp["backlight"] < 0.25 and c15.get("lcdRes") == [1024, 608] and c15.get("navRes") == [1024, 576]
            and c15.get("sunTint") and c15.get("wipersParked") and r15["sky"]["phase"] == 0,
            "r15_cockpit_day.png: day 3D cockpit — 2x LCD/nav (%s / %s), parked wipers visible on a clear day, sun-shade tint, cluster unoccluded (0/%d), LCD %d km/h · %s · CRUISE %d, %d meshes / %d tris (mean %.0f)" % (
                c15.get("lcdRes"), c15.get("navRes"), cp["cluster"]["sampleCount"], cp["lcd"]["speed"], cp["lcd"]["gear"], cp["lcd"]["cruise"], cp["meshes"], cp["tris"], s["_mean"]))


def _judge_cp_dusk(s):
    cp = s["cp"]; r15 = s["r15"]
    return (s["state"]["phase"] == 1 and 0.4 < cp["backlight"] < 0.9 and cp["glow"]["dialRpm"] > 0.9 and s["state"]["kmh"] >= 50
            and r15["sky"]["phase"] == 1 and r15["sky"]["coverage"] > 0.5,
            "r15_cockpit_dusk.png: dusk 3D cockpit — FBM sunset sky (coverage %.2f), low sun on the dash, amber backlight %.2f (emissive %.2f), %s km/h, CRUISE %d (mean %.0f)" % (
                r15["sky"]["coverage"], cp["backlight"], cp["glow"]["dialRpm"], s["state"]["kmh"], cp["lcd"]["cruise"], s["_mean"]))


def _judge_cp_night(s):
    cp = s["cp"]; r15 = s["r15"]; hl = cp["headlight"]
    return (s["state"]["phase"] == 2 and cp["backlight"] > 0.8 and cp["glow"]["dialRpm"] > 1.8 and hl["on"]
            and hl.get("coneSoftShader") and r15["sky"]["phase"] == 2 and r15["sky"]["moonAmt"] > 0.9 and s["state"]["kmh"] >= 50,
            "r15_cockpit_night.png: night 3D cockpit — soft volumetric headlight cone (shader opacity %.2f), night sky dome (moon/stars), amber backlight %.2f (emissive %.2f), %s km/h (mean %.0f)" % (
                hl.get("coneOpacity", -1), cp["backlight"], cp["glow"]["dialRpm"], s["state"]["kmh"], s["_mean"]))


def _judge_cp_rain(s):
    cp = s["cp"]; c15 = cp.get("r15", {}); rg = c15.get("rainGlass") or {}; w = cp["wipers"]
    return (s["state"]["rain"] and w["rootVisible"] and rg.get("visible") and rg.get("wet", 0) > 0.9 and rg.get("lMin", 9) < 1.0
            and (cp["lcd"]["sigLOn"] or cp["lcd"]["sigROn"]) and cp["levers"]["signalLeft"] > 0.2,
            "r15_cockpit_rain.png: rain 3D cockpit — rain-glass droplets + trails (uWet %.1f), wiper wipe fan active (lMin %.2f / rMin %.2f), wipers sweeping (L %.2f / R %.2f rad), turn stalk %.2f rad + ◀ lamp %s, %s km/h (mean %.0f)" % (
                rg.get("wet", -1), rg.get("lMin", -1), rg.get("rMin", -1), w["leftRotZ"], w["rightRotZ"], cp["levers"]["signalLeft"], cp["lcd"]["sigLOn"], s["state"]["kmh"], s["_mean"]))


def _judge_station(s):
    r15 = s["r15"]; cam = s["stats"]["cameraPos"]
    return (r15["sky"]["dome"] and r15["sky"]["phase"] == 0 and r15["sky"]["coverage"] > 0.45 and abs(cam[0] - 736) < 1.5 and abs(cam[2] - 328) < 1.5
            and all(v == 1024 for v in r15["facades"]["res"].values()) and r15["roofProps"]["boxes"] > 400 and r15["leaf"]["branches"]["kinds"]["cherry"] > 40,
            "r15_station_day.png: 온양온천역 plaza — FBM cumulus sky (coverage %.2f), %d cherry trees, 1024 px facades + %d rooftop penthouses, freeCam %s (mean %.0f)" % (
                r15["sky"]["coverage"], r15["leaf"]["branches"]["kinds"]["cherry"], r15["roofProps"]["boxes"], [round(v, 1) for v in cam], s["_mean"]))


# (name, setup js, frames to wait, pre-shot js, valid mean range, judge(state)->(bool,msg))
SHOTS_DEF = [
    ("r15_dusk_chase.png", SETUP_DUSK_CHASE, 5, None, (75, 165), _judge_dusk_chase),
    ("r15_cockpit_day.png", SETUP_DAY, 4, None, (45, 160), _judge_cp_day),
    ("r15_cockpit_dusk.png", SETUP_DUSK, 5, None, (45, 160), _judge_cp_dusk),
    ("r15_cockpit_night.png", SETUP_NIGHT, 5, None, (5, 90), _judge_cp_night),
    ("r15_cockpit_rain.png", SETUP_RAIN, 4, "OD.S.wiperPhase=0.30; for (var _wi=0;_wi<6;_wi++) OD.cockpitTick(0.02); OD.S.blinkT=-0.55; OD.S.noticeT=0; OD.S.notice='';", (25, 125), _judge_cp_rain),
    ("r15_station_day.png", SETUP_STATION, 4, "OD.S.noticeT=0; OD.S.notice='';", (100, 200), _judge_station),
]


async def grab(b, url, setup_js, nframes, pre_js, valid, out_path):
    """fresh page -> setup -> wait frames -> optional pre js -> screenshot; retries if frame mean out of range"""
    for attempt in range(3):
        errs = []
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page()
        pg.on("pageerror", lambda e: errs.append("PAGE " + str(e)[:200]))
        pg.on("console", lambda mm: errs.append("CONSOLE " + mm.text[:200]) if mm.type == "error" else None)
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
        await pg.screenshot(path=out_path)
        # transient black capture guard
        for _try in range(3):
            arr = np.asarray(Image.open(out_path).convert("L")).astype(float)
            if arr.mean() > 2.0 and arr.std() > 4.0:
                break
            f2 = await pg.evaluate("OD.RND.frameNo")
            for _ in range(30):
                await pg.wait_for_timeout(250)
                if await pg.evaluate("OD.RND.frameNo") >= f2 + 3:
                    break
            await pg.screenshot(path=out_path)
        m = float(np.asarray(Image.open(out_path).convert("L")).astype(float).mean())
        raw = await pg.evaluate("JSON.stringify({state: OD.state(), r13: OD.r13Info(), cp: OD.r14Info(), r15: (OD.r15Info ? OD.r15Info() : null), stats: OD.stats()})")
        st = json.loads(raw)
        st["_mean"] = round(m, 1)
        st["_errs"] = errs
        await ctx.close()
        if valid[0] <= m <= valid[1]:
            return st
        print("   retry %s (attempt %d): frame mean %.1f outside %s" % (os.path.basename(out_path), attempt + 1, m, valid))
    return st


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="onyang-drive-3d.html")
    ap.add_argument("--only", default="")
    a = ap.parse_args()
    only = set(x for x in a.only.split(",") if x)
    url = "file://" + os.path.abspath(os.path.join(ROOT, a.file))
    old_url = "file://" + os.path.abspath(os.path.join(ROOT, "onyang-drive-3d-v14-cockpit3d.html"))
    from playwright.async_api import async_playwright
    states = {}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        for name, setup_js, nframes, pre_js, valid, judge in SHOTS_DEF:
            if only and name not in only:
                continue
            path = os.path.join(SHOTS, name)
            st = await grab(b, url, setup_js, nframes, pre_js, valid, path)
            # mirror glass std on the cockpit day/rain shots
            if st and st.get("cp", {}).get("built"):
                mm = st["cp"]["mirrors"]["rearGlassBBox"]; sm = st["cp"]["mirrors"]["sideGlassBBox"]
                try:
                    _, mstd, _, _ = img_stats(path, (int(mm[0] + 16), int(mm[1] + 16), int(mm[2] - 16), int(mm[3] - 16)))
                    _, sstd, _, _ = img_stats(path, (int(sm[0] + 14), int(sm[1] + 14), int(sm[2] - 14), int(sm[3] - 14)))
                    st["_mirrorStd"] = [round(mstd, 1), round(sstd, 1)]
                except Exception as e:
                    st["_mirrorStd"] = str(e)
            cond, msg = judge(st) if st else (False, "no state")
            if st and isinstance(st.get("_mirrorStd"), list):
                msg += " | mirror glass std (rear %.1f, side %.1f)" % tuple(st["_mirrorStd"])
            errs = st.get("_errs", []) if st else []
            ok = bool(cond) and len(errs) == 0
            if name == "r15_cockpit_rain.png" and isinstance((st or {}).get("_mirrorStd"), list):
                ok = ok and st["_mirrorStd"][0] > 20 and st["_mirrorStd"][1] > 20
            states[name] = st
            check(ok, msg + ((" errs %s" % errs[:2]) if errs else ""))

        # ---------- before / after comparison: R14 vs R15 (dusk chase, day cockpit, night cockpit) ----------
        if not only or "r15_before_after.png" in only:
            scenes = [("dusk", SETUP_DUSK_CHASE, 5, None, "_r15_before_dusk.png"),
                      ("day", SETUP_DAY, 4, None, "_r15_before_cpday.png"),
                      ("night", SETUP_NIGHT, 5, None, "_r15_before_cpnight.png")]
            old_states = {}
            ok_old = True
            for key, sj, nf, pj, fn in scenes:
                op = os.path.join(SHOTS, fn)
                ost = await grab(b, old_url, sj, nf, pj, (5, 200), op)
                old_states[key] = ost
                if not ost or not (5 <= ost.get("_mean", 0) <= 200):
                    ok_old = False
                    print("   before shot %s invalid: %s" % (key, (ost or {}).get("_mean")))
            pairs = [("dusk", "r15_dusk_chase.png", "R14 — 저녁 은행나무길 (막대기 줄기 + 둥둥 뜬 잎, 스티커 구름, 편평 도로)", "R15 — 분지형 은행나무 + FBM 노을 구름 돔 + 골재/균열/보수 패치 도로"),
                     ("day", "r15_cockpit_day.png", "R14 — 낮 3D 운전석 (512x304 LCD·내비, 맑은 날 와이퍼 숨김)", "R15 — 2배 해상도 LCD·내비 + 주차 와이퍼 + 선쉐이드 + 볼륨감 있는 건물·나무"),
                     ("night", "r15_cockpit_night.png", "R14 — 밤 3D 운전석 (하드한 삼각형 빔콘, 단순 창문 발광)", "R15 — 부드러운 볼륨 전조등 빛 + 깊이감 있는 창문 불빛 + 별/달 하늘")]
            if ok_old and all(os.path.exists(os.path.join(SHOTS, p[1])) for p in pairs):
                cw, ch = 960, 540
                W = cw * 2; top = 78
                H = top + ch * 3 + 58 * 3
                canvas = Image.new("RGB", (W, H), (12, 14, 18))
                dr = ImageDraw.Draw(canvas)
                try:
                    f_big = ImageFont.truetype(FONT_KR_PATH, 24); f_sm = ImageFont.truetype(FONT_KR_PATH, 15)
                except Exception:
                    f_big = ImageFont.load_default(); f_sm = ImageFont.load_default()
                y = 0
                old_files = {"dusk": "_r15_before_dusk.png", "day": "_r15_before_cpday.png", "night": "_r15_before_cpnight.png"}
                for key, new_fn, la, lb in pairs:
                    old_fn = old_files[key]
                    dr.rectangle([0, y, W, y + 58], fill=(16, 18, 24))
                    dr.text((24, y + 14), la, font=f_big, fill=(232, 236, 242))
                    dr.text((cw + 24, y + 14), lb, font=f_big, fill=(255, 214, 120))
                    y += 58
                    a_im = Image.open(os.path.join(SHOTS, old_fn)).convert("RGB").resize((cw, ch), Image.LANCZOS)
                    b_im = Image.open(os.path.join(SHOTS, new_fn)).convert("RGB").resize((cw, ch), Image.LANCZOS)
                    canvas.paste(a_im, (0, y)); canvas.paste(b_im, (cw, y))
                    y += ch
                dr.text((24, 16), "온양 드라이브 3D — R14 vs R15 (유로트럭급 전면 대개편)", font=f_big, fill=(240, 244, 250))
                dr.text((24, 46), "left: R14 (onyang-drive-3d-v14-cockpit3d.html) | right: R15 — 3D branching trees, FBM cloud dome, PBR facades, 2x cockpit glass", font=f_sm, fill=(150, 160, 174))
                dr.line([(0, top), (W, top)], fill=(60, 66, 76), width=2)
                dr.line([(cw, top), (cw, H)], fill=(60, 66, 76), width=2)
                comp = os.path.join(SHOTS, "r15_before_after.png")
                canvas.save(comp)
                check(True, "r15_before_after.png: R14 vs R15 side by side (dusk chase, day cockpit, night cockpit) %dx%d" % (W, H))
                states["r15_before_after.png"] = {"size": [W, H], "oldMeans": {k: v.get("_mean") for k, v in old_states.items()}, "newMeans": {k: round(float(np.asarray(Image.open(os.path.join(SHOTS, p[1])).convert("L")).astype(float).mean()), 1) for k, p in zip(["dusk", "day", "night"], pairs)}}
            else:
                check(False, "r15_before_after.png: R14 before shots invalid (ok_old=%s)" % ok_old)

        with open(os.path.join(SHOTS, "r15_shots_state.json"), "w", encoding="utf-8") as f:
            json.dump(states, f, ensure_ascii=False, indent=1)
        fails = [mm for ok, mm in results if not ok]
        print("\nROUND 15 PROOF SHOTS %s (%d checks, %d failed)" % ("PASSED" if not fails else "FAILED", len(results), len(fails)))
        for mm in fails:
            print("  - " + mm)
        await b.close()
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
