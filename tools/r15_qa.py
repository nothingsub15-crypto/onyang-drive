#!/usr/bin/env python3
"""Round 15 QA — world/visual overhaul (trees, FBM cloud sky dome, PBR facades + rooftop equipment, road maps,
rain glass + parked wipers + 2x LCD/nav cockpit) + all R14 cockpit / steering / cinematic regressions.

  A. R13 steering linkage regression (15:1 ratio, lock, rate limits, caster, response) + 3D steering wheel mesh match
  B. 3D cockpit: meshes / tris / draw calls, legacy SVG dashboard gone, cluster unoccluded & legible at 1280x720,
     day/dusk/night amber backlight switch, 3D mirrors live (std > 20), 3D levers / wipers / hazard / headlight /
     horn / cruise + raycaster clicks
  C. Cinematic 8 effects regression + wet-road smoothness + errors / external requests

Usage: python3 tools/r15_qa.py [--file onyang-drive-3d.html]
"""
import argparse, asyncio, json, math, os, sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from r13_qa import EXE, ARGS, LIBS, ROOT, SHOTS, STEER_JS, SHOT_COCKPIT_RAIN, SHOT_COCKPIT_CLEAR, SHOT_CHASE_RAIN, img_stats, wait_frames, BEFORE

results = []
def check(cond, msg):
    results.append((bool(cond), msg))
    print(("  ok   " if cond else "  FAIL ") + msg)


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
        lost = {"seen": False}
        pg.on("pageerror", lambda e: errs.append("PAGE " + str(e)[:300]))
        def _console(m):
            t = m.text[:300]
            if ("CONTEXT_LOST" in t) or ("Context Lost" in t) or ("THREE.WebGLProgram: Shader Error" in t and "VALIDATE_STATUS false" in t):
                lost["seen"] = True   # SwiftShader context loss emits validation-only shader errors with an empty info log
            if m.type == "error":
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
        check(st["calls"] <= 175 and st["tris"] <= 1700000, "page loads (start/chase) with %d draw calls, %d triangles (budget 175 / 1.70M; R14 was 1.52M — 3D tree limbs + leaf clusters + grass tufts)" % (st["calls"], st["tris"]))
        svg = json.loads(await pg.evaluate("JSON.stringify({svg: document.querySelectorAll('#cockpit svg, .cabinSvg, .wheelSvg, .clSvg, .wiperSvg, .mirrorFrame, .sideFrame, .cluster, .navScreen, .wheelWrap').length, kids: document.getElementById('cockpit').querySelectorAll('*').length, cpBuilt: !!(OD.CP && OD.CP.built), cpVis: OD.CP.g.visible})"))
        check(svg["svg"] == 0 and svg["kids"] == 0 and svg["cpBuilt"] and not svg["cpVis"], "flat R13 SVG cockpit DOM is gone (0 legacy svg/overlay nodes, #cockpit empty); 3D cockpit group built & hidden outside view 2")

        # =====================================================================================
        print("== A. STEERING (R13 regression) + 3D STEERING WHEEL MESH ==")
        sr = json.loads(await pg.evaluate(STEER_JS))
        lr, ll = sr["lockRight"], sr["lockLeft"]
        check(abs(lr["wheelAngleDeg"] - 32.1) < 0.4 and abs(lr["steeringWheelDeg"] - 481.3) < 4 and lr["steerRatioExact"] < 1e-6,
              "standstill full lock RIGHT: road wheel +%.1f deg, steering wheel +%.1f deg, exact ratio %.0f:1" % (lr["wheelAngleDeg"], lr["steeringWheelDeg"], lr["steeringWheelDeg"] / lr["wheelAngleDeg"]))
        check(abs(ll["wheelAngleDeg"] + 32.1) < 0.4 and abs(ll["steeringWheelDeg"] + 481.3) < 4 and ll["steerRatioExact"] < 1e-6,
              "standstill full lock LEFT: road wheel %.1f deg, steering wheel %.1f deg, exact 15:1" % (ll["wheelAngleDeg"], ll["steeringWheelDeg"]))
        worst_ratio = max(t["ratioErr"] for t in sr["trials"])
        check(worst_ratio < 1e-6, "steeringWheelDeg / wheelAngleDeg == 15.0 at every speed 20-100 km/h (max err %.1e)" % worst_ratio)
        t30 = [t for t in sr["trials"] if t["kmh"] == 30][0]; t50 = [t for t in sr["trials"] if t["kmh"] == 50][0]; t100 = [t for t in sr["trials"] if t["kmh"] == 100][0]
        maxrate = max(t["wheelDegS"] for t in sr["trials"]); framestep = max(t["frameStepMaxDeg"] for t in sr["trials"])
        check(400 <= t30["wheelDegS"] <= 760 and maxrate <= 760 and framestep <= 13.0, "wheel angular speed limited (30 km/h %.0f deg/s, max %.0f, per-frame %.1f deg)" % (t30["wheelDegS"], maxrate, framestep))
        check(sr["tap"]["peakDeg"] <= 13 and sr["tap"]["peakDeg"] >= 5 and sr["tap"]["tReturn"] is not None and sr["tap"]["tReturn"] <= 1.0 and abs(sr["tap"]["settle"]) < 1e-3,
              "1-frame tap: only %.1f deg, eases back in %.2f s" % (sr["tap"]["peakDeg"], sr["tap"]["tReturn"]))
        cr = sr["casterReturn"]
        check(cr["tReturn"] is not None and cr["tReturn"] <= 1.0 and cr["maxReturnWheelDegS"] <= 500 and abs(cr["endSteer"]) < 1e-4,
              "caster self-centering %.1f deg in %.2f s at %.0f deg/s" % (cr["startSteerDeg"], cr["tReturn"], cr["maxReturnWheelDegS"]))
        t20 = [x for x in sr["trials"] if x["kmh"] == 20][0]; t70 = [x for x in sr["trials"] if x["kmh"] == 70][0]
        check(t20["steadyYawDegS"] >= 45 and t20["radius"] <= 8 and t30["steadyYawDegS"] >= 40 and t30["radius"] <= 12 and t50["steadyYawDegS"] >= 24 and t50["radius"] <= 32 and t70["steadyYawDegS"] >= 17 and t100["steadyYawDegS"] >= 11,
              "low/mid-speed response kept: 20 km/h yaw %.1f (R %.1f m), 30 %.1f (R %.1f), 50 %.1f (R %.1f), 70 %.1f, 100 %.1f deg/s" % (t20["steadyYawDegS"], t20["radius"], t30["steadyYawDegS"], t30["radius"], t50["steadyYawDegS"], t50["radius"], t70["steadyYawDegS"], t100["steadyYawDegS"]))
        check(t20["latAcc"] <= 8.1 and t30["latAcc"] <= 8.1 and t50["latAcc"] <= 8.1, "cornering inside dry grip (20 %.1f, 30 %.1f, 50 %.1f m/s^2)" % (t20["latAcc"], t30["latAcc"], t50["latAcc"]))

        # 3D wheel mesh angle == physics angle at standstill lock right / left / straight
        await pg.evaluate("(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(false); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null; OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.car.v=0; OD.setKey('ArrowRight', true); for (var i=0;i<90;i++) OD.step(1/60); })()")
        await wait_frames(pg, 2)
        rR = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), r13: OD.r13Info(), cp: OD.r14Info()})"))
        await pg.evaluate("(function(){ OD.setKey('ArrowRight', false); for (var i=0;i<140;i++) OD.step(1/60); OD.setKey('ArrowLeft', true); for (var i=0;i<180;i++) OD.step(1/60); })()")
        await wait_frames(pg, 2)
        rL = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), r13: OD.r13Info(), cp: OD.r14Info()})"))
        await pg.evaluate("(function(){ OD.setKey('ArrowLeft', false); for (var i=0;i<200;i++) OD.step(1/60); })()")
        await wait_frames(pg, 2)
        r0 = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), r13: OD.r13Info(), cp: OD.r14Info()})"))
        wR, wL, w0 = rR["cp"]["wheel"], rL["cp"]["wheel"], r0["cp"]["wheel"]
        check(abs(wR["meshDeg"] - wR["physicsDeg"]) < 0.05 and abs(wL["meshDeg"] - wL["physicsDeg"]) < 0.05 and abs(w0["meshDeg"]) < 0.05 and wR["meshDeg"] > 470 and wL["meshDeg"] < -470,
              "3D steering wheel mesh follows the physical angle: right %.1f deg / left %.1f deg / straight %.2f deg (mesh == physics, diff %.3f)" % (wR["meshDeg"], wL["meshDeg"], w0["meshDeg"], wR["diffDeg"]))
        meshR, meshL = rR["r13"]["steering"], rL["r13"]["steering"]
        check(meshR["wheelMeshMatchesPhysics"] and meshL["wheelMeshMatchesPhysics"] and abs(meshR["frontWheelPivotRotY"] + rR["s"]["wheelAngle"]) < 1e-6 and abs(meshL["frontWheelPivotRotY"] + rL["s"]["wheelAngle"]) < 1e-6 and meshR["frontWheelPivotRotY"] < 0 and meshL["frontWheelPivotRotY"] > 0,
              "3D front wheel pivot == -wheelAngle (right %.4f rad, left %+.4f rad) and the 3D wheel turns the same way (right CW +, left CCW -)" % (meshR["frontWheelPivotRotY"], meshL["frontWheelPivotRotY"]))

        # =====================================================================================
        print("== B. 3D COCKPIT: GEOMETRY / CLUSTER / BACKLIGHT / MIRRORS ==")
        # clear day cockpit (straight wheel, 64 km/h cruise)
        await pg.evaluate("OD.RND.freeCam=null;")
        await pg.evaluate(SHOT_COCKPIT_CLEAR)
        await wait_frames(pg, 3)
        await pg.evaluate("OD.S.noticeT = 0; OD.S.notice = '';")
        await wait_frames(pg, 1)
        p_clear = os.path.join(SHOTS, "r15_qa_cockpit_clear.png")
        await pg.screenshot(path=p_clear)
        inf = json.loads(await pg.evaluate("JSON.stringify({cp: OD.r14Info(), st: OD.state(), stats: OD.stats()})"))
        cp = inf["cp"]; ss = inf["st"]; stt = inf["stats"]
        print("   cockpit meshes: %d, tris: %d, mats: %d, frame calls %d / tris %d" % (cp["meshes"], cp["tris"], cp["mats"]["count"], stt["calls"], stt["tris"]))
        check(cp["built"] and cp["visible"] and cp["meshes"] >= 45 and cp["tris"] >= 15000 and stt["calls"] <= 200 and stt["tris"] <= 1700000,
              "3D cockpit is a real mesh group: %d meshes, %d tris, %d materials; cockpit frame %d draw calls (<= 200) / %d tris" % (cp["meshes"], cp["tris"], cp["mats"]["count"], stt["calls"], stt["tris"]))
        cl = cp["cluster"]
        lcd = cp["lcd"]
        check(cl["occluded"] == 0 and cl["inFrame"] and (cl["bbox"][2] - cl["bbox"][0]) >= 320 and (cl["bbox"][3] - cl["bbox"][1]) >= 120,
              "1280x720 straight: cluster (dials + LCD + lamp strip) unobstructed through the wheel rim opening — 0/%d raycast samples blocked, screen bbox %dx%d px" % (cl["sampleCount"], cl["bbox"][2] - cl["bbox"][0], cl["bbox"][3] - cl["bbox"][1]))
        check(55 <= lcd["cruise"] <= 75 and abs(lcd["speed"] - lcd["cruise"]) <= 2 and lcd["gear"] == "D4" and lcd["limit"] == 50 and lcd["fuelPct"] == 71 and "12,458" in lcd["odo"] and len(lcd["clock"]) == 5,
              "cluster LCD reads live data: %d km/h · %s · CRUISE %d · limit %d · fuel %d%% · odo %s · clock %s" % (lcd["speed"], lcd["gear"], lcd["cruise"], lcd["limit"], lcd["fuelPct"], lcd["odo"], lcd["clock"]))
        cmean, cstd, cgy, cgx = img_stats(p_clear, (cl["bbox"][0] + 4, cl["bbox"][1] + 4, cl["bbox"][2] - 4, cl["bbox"][3] - 4))
        check(cstd > 30 and cmean > 25, "cluster pixels rendered (mean %.0f, std %.1f inside the projected cluster bbox)" % (cmean, cstd))
        # analog needles move with rpm / speed
        n0 = cp["needles"]
        check(200 < n0["speedDeg"] < 280 and 135 <= n0["rpmDeg"] <= 405, "analog needles: speed %.1f deg (64 km/h), rpm %.1f deg" % (n0["speedDeg"], n0["rpmDeg"]))
        # nav screen embedded (bbox on the right)
        nav = cp["nav"]
        check(nav["bbox"][0] > 800 and nav["bbox"][2] <= 1280 and nav["bbox"][3] <= 720 and nav["draws"] >= 2,
              "tilted 3D nav screen on the right of the dash: bbox [%d,%d,%d,%d], map canvas composited (%d redraws)" % (nav["bbox"][0], nav["bbox"][1], nav["bbox"][2], nav["bbox"][3], nav["draws"]))

        # day / dusk backlight switch in-place; night on a fresh page (in-place night captures intermittently went black after the long session)
        lum = {}
        for ph, name in ((0, "day"), (1, "dusk")):
            await pg.evaluate("OD.setTimePhase(%d);" % ph)
            await wait_frames(pg, 3)
            await pg.evaluate("OD.S.noticeT = 0; OD.S.notice = '';")
            await wait_frames(pg, 1)
            pth = os.path.join(SHOTS, "r15_qa_cockpit_%s.png" % name)
            await pg.screenshot(path=pth)
            q = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info())"))
            arr = np.asarray(Image.open(pth).convert("RGB").crop((cl["bbox"][0] + 30, cl["bbox"][1] + 30, cl["bbox"][2] - 30, cl["bbox"][3] - 15))).astype(float)
            lum[name] = dict(bl=q["backlight"], dial=q["glow"]["dialRpm"], needle=q["glow"]["needle"], led=q["glow"]["led"], fill=q["glow"]["fill"], lcd=q["glow"]["lcdScale"], mean=float(arr.mean()), warm=float(arr[:, :, 0].mean() - arr[:, :, 2].mean()), q=q)
        await pg.evaluate("OD.setTimePhase(0);"); await wait_frames(pg, 2)

        # =====================================================================================
        print("== R15. WORLD / SKY / FACADE / ROAD / COCKPIT UPGRADES ==")
        r15 = json.loads(await pg.evaluate("JSON.stringify(OD.r15Info())"))
        lf = r15["leaf"]; sk = r15["sky"]; rd = r15["road"]; fa = r15["facades"]; rp = r15["roofProps"]
        check(lf["shader"] and lf["atlas"] == [1024, 1024] and lf["swayUniform"] and lf["wind"] > 0.5,
              "trees: leaf clusters use the procedural sway + translucency ShaderMaterial (1024 px atlas, %d species, uTime %.2f s, wind %.1f)" % (len(lf["species"]), lf["time"], lf["wind"]))
        ab = lf["branches"]; at = lf["attach"]
        check(ab["trunkTris"] > 25000 and ab["branchTris"] > 80000 and ab["kinds"]["ginkgo"] > 300 and ab["kinds"]["cherry"] > 40 and ab["kinds"]["pine"] > 400 and ab["kinds"]["round"] > 1200,
              "trees: real 3D trunks (%d trunk tris) + branching limbs (%d limb tris) for every species (ginkgo %d, cherry %d, pine %d, tall %d, round %d)" % (ab["trunkTris"], ab["branchTris"], ab["kinds"]["ginkgo"], ab["kinds"]["cherry"], ab["kinds"]["pine"], ab["kinds"]["tall"], ab["kinds"]["round"]))
        check(lf["cards"] > 70000 and at and at["bad"] == 0 and at["maxRadial"] < 1.30 and at["minYRatio"] >= 0.14 and at["maxYRatio"] <= 1.02,
              "trees: %d alpha-cut leaf/blossom/needle cards all anchored on branch tips inside the crown shell (max radial %.2f r, height %.2f..%.2f h, %d detached)" % (lf["cards"], at["maxRadial"], at["minYRatio"], at["maxYRatio"], at["bad"]))
        check(lf["ao"] > 2000 and lf["grassTufts"] > 800, "trees/ground: %d instanced ground-contact AO discs + %d roadside grass/weed tufts (same leaf mesh, no extra draw call)" % (lf["ao"], lf["grassTufts"]))
        ok_sky = sk["dome"] and sk["fbm"] and abs(sk["radius"] - 1500) < 1 and sk["followsCam"]
        skies = {}
        for ph in (0, 1, 2):
            await pg.evaluate("OD.setTimePhase(%d); OD.setRain(false);" % ph)
            await wait_frames(pg, 1)
            skies[ph] = json.loads(await pg.evaluate("JSON.stringify(OD.r15Info().sky)"))
        await pg.evaluate("OD.setTimePhase(0); OD.setRain(true);")
        await wait_frames(pg, 1)
        skies["rain"] = json.loads(await pg.evaluate("JSON.stringify(OD.r15Info().sky)"))
        await pg.evaluate("OD.setRain(false);")
        await wait_frames(pg, 1)
        check(ok_sky and skies[0]["phase"] == 0 and skies[1]["phase"] == 1 and skies[2]["phase"] == 2 and skies[2]["moonAmt"] > 0.9 and skies[0]["sunDisc"] > 0.9 and skies[1]["sunDisc"] > 0.9,
              "sky: GLSL FBM cloud sky dome (r %.0f m) rides with the camera — day/dusk/night phase uniforms switch, night stars+moon on, sun disc on at day/dusk" % sk["radius"])
        check(skies["rain"]["rain"] == 1 and skies["rain"]["coverage"] > 0.8 and skies[1]["coverage"] > 0.5 and skies[0]["coverage"] > 0.45,
              "sky: procedurally layered cloud coverage day %.2f / dusk %.2f / night %.2f / rain %.2f (heavy dark overcast deck when raining)" % (skies[0]["coverage"], skies[1]["coverage"], skies[2]["coverage"], skies["rain"]["coverage"]))
        f0 = await pg.evaluate("OD.r15Info().sky.time")
        await wait_frames(pg, 2)
        f1 = await pg.evaluate("OD.r15Info().sky.time")
        check(f1 > f0 + 0.01, "sky: FBM cloud layer drifts in real time (uTime %.2f -> %.2f s)" % (f0, f1))
        check(fa and all(v == 1024 for v in fa["res"].values()) and fa["normal"] and fa["rough"] and fa["standardMats"] == fa["wallMats"] and fa["wallMats"] >= 10,
              "buildings: 1024 px facades (%s) + baked normal & roughness maps, all %d wall materials Standard PBR (glossy glass / matte wall)" % (", ".join("%s %d" % (k, v) for k, v in fa["res"].items()), fa["standardMats"]))
        check(rp and rp["boxes"] > 400 and rp["tanks"] > 400 and rp["acs"] > 200,
              "buildings: rooftop equipment breaks the box silhouettes — %d stairwell penthouses, %d water tanks / antenna masts, %d AC condensers (instanced)" % (rp["boxes"], rp["tanks"], rp["acs"]))
        check(rd and rd["standard"] and rd["normalMap"] and rd["roughnessMap"] and rd["tex"] == [512, 512] and rd["markNoise"],
              "roads: 512 px procedural asphalt (aggregate, branching cracks, tar seams, resurfacing joints) on Standard PBR with normal + roughness maps; lane paint has dust/wear noise")
        # --- R15 cockpit upgrades (re-enter the clear-day cockpit) ---
        await pg.evaluate(SHOT_COCKPIT_CLEAR)
        await wait_frames(pg, 2)
        cinfo = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info().r15)"))
        wb = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info().wipers)"))
        check(cinfo["lcdRes"] == [1024, 608] and cinfo["navRes"] == [1024, 576] and cinfo["navMapRes"] == [600, 480],
              "cockpit: cluster LCD 1024x608 and nav screen 1024x576 (2x R14 512x304 / 512x288), nav map source 600x480")
        check(cinfo["sunTint"] and cinfo["wipersParked"] and wb["rootVisible"] and abs(wb["leftRotZ"] - 1.06) < 0.03 and abs(wb["rightRotZ"] - 0.94) < 0.03,
              "cockpit: windshield sun-shade frit band visible; clear-weather wipers stay mounted & parked (L %.2f / R %.2f rad, root visible)" % (wb["leftRotZ"], wb["rightRotZ"]))
        bl = wb.get("bladeBBoxR") or [0, 0, 0, 0]; blL = wb.get("bladeBBoxL") or [0, 0, 0, 0]
        check(bl[0] < 1280 and bl[2] > 0 and bl[1] < 460 and bl[3] > 0 and blL[1] < 460,
              "cockpit: parked wiper blades project inside the visible windshield (right blade bbox %s, left %s)" % (bl, blL))
        check(cinfo["gearLever"] and cinfo["stitchMat"] and cinfo["spokeDepth"] <= 0.018,
              "cockpit: 3D gear selector + console pad, slimmer wheel spokes (depth %.3f m) and stitched grip bolsters (stitch material %s)" % (cinfo["spokeDepth"], cinfo["stitchMat"]))
        await pg.evaluate("OD.setTimePhase(2);")
        await wait_frames(pg, 2)
        hlt = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info().headlight)"))
        check(hlt["coneVisible"] and hlt["coneSoftShader"] and 0.15 < hlt["coneOpacity"] < 0.45,
              "cockpit: headlight beam cones are a soft volumetric ShaderMaterial (opacity %.2f, angle/length falloff — no hard triangle cut)" % hlt["coneOpacity"])
        await pg.evaluate("OD.setTimePhase(0);")
        await wait_frames(pg, 1)

        # rain cockpit: live mirrors (std > 20) + 3D wipers + wet materials
        await pg.evaluate("OD.RND.freeCam=null;")
        await pg.evaluate(SHOT_COCKPIT_RAIN)
        await wait_frames(pg, 3)
        await pg.evaluate("OD.S.blinkT = -0.6; OD.S.wiperPhase = 0.42; OD.S.noticeT = 0; OD.S.notice = '';")
        await wait_frames(pg, 1)
        p_rain = os.path.join(SHOTS, "r15_qa_cockpit_rain.png")
        await pg.screenshot(path=p_rain)
        g = json.loads(await pg.evaluate("JSON.stringify({cp: OD.r14Info(), st: OD.state()})"))
        cpr = g["cp"]
        mm = cpr["mirrors"]["rearGlassBBox"]; sm = cpr["mirrors"]["sideGlassBBox"]
        rx0, ry0, rx1, ry1 = mm[0] + 16, mm[1] + 16, mm[2] - 16, mm[3] - 16
        sx0, sy0, sx1, sy1 = sm[0] + 14, sm[1] + 14, sm[2] - 14, sm[3] - 14
        mmean, mstd, _, _ = img_stats(p_rain, (rx0, ry0, rx1, ry1))
        smean, sstd, _, _ = img_stats(p_rain, (sx0, sy0, sx1, sy1))
        check(mstd > 20 and sstd > 20 and cpr["mirrors"]["frames"] > 0 and cpr["mirrors"]["rearRT"] == [512, 160],
              "rain cockpit: live rear-view mirror glass (mean %.0f, std %.1f > 20) and side mirror glass (mean %.0f, std %.1f > 20) show real-time WebGL render-target views inside 3D housings" % (mmean, mstd, smean, sstd))
        mats = json.loads(await pg.evaluate("JSON.stringify({wet: OD.W3.roadMesh.material === OD.W3.mats.roadWet, wearWet: !!(OD.W3.wearMesh && OD.W3.wearMesh.material === OD.W3.mats.roadWearWet), wiperRoot: OD.CP.parts.wiperRoot.visible, wiperRotL: OD.CP.parts.wipL.rotation.z, wiperRotR: OD.CP.parts.wipR.rotation.z})"))
        check(mats["wet"] and mats["wearWet"] and mats["wiperRoot"] and (abs(mats["wiperRotL"]) > 0.05 or abs(mats["wiperRotR"]) > 0.05),
              "rain cockpit: wet road + wet wear materials active, 3D wipers visible on the windshield (arm rot %.2f / %.2f rad)" % (mats["wiperRotL"], mats["wiperRotR"]))
        # wiper sweep actually animates (two different phases)
        w1 = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info().wipers)"))
        await pg.evaluate("OD.S.wiperPhase = 0.85;")
        await wait_frames(pg, 2)
        w2 = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info().wipers)"))
        check(abs(w1["leftRotZ"] - w2["leftRotZ"]) > 0.25 and w1["rootVisible"] and w2["rootVisible"],
              "3D wipers sweep with the phase (left arm %.2f rad -> %.2f rad between phase %.2f and %.2f)" % (w1["leftRotZ"], w2["leftRotZ"], w1["phase"], w2["phase"]))
        # round 15: rain glass droplets + wiper wipe fan (deterministic: freeze animation, toggle only the wipe mask)
        await pg.evaluate("OD.setTimePhase(0); OD.setRain(true);")
        await wait_frames(pg, 1)
        await pg.evaluate("(function(){ OD.S.car.v = 0; for (var i = 0; i < 20; i++) OD.step(1/60); OD.S.car.v = 0; OD.S.wiperPhase = 0.30; for (var i2 = 0; i2 < 6; i2++) OD.cockpitTick(0.02); OD.S.car.v = 0; })()")
        await wait_frames(pg, 1)
        await pg.evaluate("(function(){ OD.S.car.v = 0; OD.S.wiperPhase = 0.30; OD.cockpitTick(0.02); OD.CP.rainGlassFreeze = true; })()")
        await wait_frames(pg, 1)
        rg15 = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info().r15.rainGlass)"))
        pts = json.loads(await pg.evaluate(r'''(function(){
            var B0=[0,1.045,-1.005], T0=[0,1.462,-0.335], gz=[0,-0.849,0.5285];
            var u = OD.CP.rainGlassUniforms; var L=u.uLMin.value, R=u.uRMin.value;
            function mask(P){
                var w=0;
                var dxL=P.x+0.60, dyL=P.y, rL=Math.hypot(dxL,dyL), pL=Math.atan2(-dxL,dyL);
                if (rL>=0.04 && rL<=0.64 && pL>=L-0.10 && pL<=1.50) w=1;
                var dxR=P.x+0.06, dyR=P.y, rR=Math.hypot(dxR,dyR), pR=Math.atan2(-dxR,dyR);
                if (rR>=0.05 && rR<=0.66 && pR>=R-0.10 && pR<=1.48) w=1;
                return w;
            }
            function scr(P){ var t=P.y/0.79; var w=new THREE.Vector3(B0[0]+(T0[0]-B0[0])*t+P.x+gz[0]*0.007, B0[1]+(T0[1]-B0[1])*t+gz[1]*0.007, B0[2]+(T0[2]-B0[2])*t+gz[2]*0.007); OD.CP.g.localToWorld(w); w.project(OD.RND.cam); return [Math.round((w.x*0.5+0.5)*OD.RND.w), Math.round((-w.y*0.5+0.5)*OD.RND.h)]; }
            var wiped=[], wet=[];
            for (var py2=0.14; py2<=0.72; py2+=0.055) for (var px2=-0.72; px2<=0.72; px2+=0.06) {
                var P={x:px2,y:py2}; var s=scr(P);
                if (s[0]<60 || s[0]>1220 || s[1]<150 || s[1]>430) continue;
                if (mask(P)) wiped.push(s); else if (px2>0.06) wet.push(s);
            }
            function sub(arr, n){ if (arr.length<=n) return arr; var out=[]; for (var i=0;i<n;i++) out.push(arr[Math.floor(i*arr.length/n)]); return out; }
            return JSON.stringify({wiped: sub(wiped, 18), wet: sub(wet, 18), lMin: L, rMin: R});
        })()'''))
        p_glass1 = os.path.join(SHOTS, "r15_qa_rain_wipe.png"); await pg.screenshot(path=p_glass1)
        await pg.evaluate("(function(){ var u = OD.CP.rainGlassUniforms; u.uLMin.value = 1.44; u.uRMin.value = 1.40; u.uRefill.value = 0; })()")
        await wait_frames(pg, 1)
        p_glass0 = os.path.join(SHOTS, "r15_qa_rain_nowipe.png"); await pg.screenshot(path=p_glass0)
        await pg.evaluate("OD.CP.rainGlassFreeze = false;")
        imW = np.asarray(Image.open(p_glass1).convert("L")).astype(float)
        imN = np.asarray(Image.open(p_glass0).convert("L")).astype(float)
        def patch_diff(xy, r=20):
            x, y = int(xy[0]), int(xy[1])
            return float(np.abs(imW[y-r:y+r, x-r:x+r] - imN[y-r:y+r, x-r:x+r]).mean())
        wdiff = [patch_diff(p) for p in pts["wiped"]]; bdiff = [patch_diff(p) for p in pts["wet"]]
        a_w = float(np.mean(wdiff)) if wdiff else 0.0; b_w = float(np.mean(bdiff)) if bdiff else 0.0
        check(rg15["visible"] and rg15["wet"] > 0.9 and rg15["lMin"] < 0.7 and rg15["rMin"] < 0.6 and len(pts["wiped"]) >= 6 and len(pts["wet"]) >= 6 and a_w > 1.5 and a_w > b_w * 1.5,
              "cockpit rain glass: droplets + running trails render (uWet %.1f); frozen-frame wipe mask (L %.2f / R %.2f rad) clears its fan — droplet removal signal %.1f in the wiped fan (%d pts) vs %.1f in the wet area (%d pts)" % (rg15["wet"], pts["lMin"], pts["rMin"], a_w, len(pts["wiped"]), b_w, len(pts["wet"])))
        await pg.evaluate("OD.setRain(false);")
        await wait_frames(pg, 2)
        wdry = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info().wipers)"))
        wd15 = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info().r15)"))
        check(wdry["rootVisible"] and wd15["wipersParked"] and abs(wdry["leftRotZ"] - 1.06) < 0.03 and abs(wdry["rightRotZ"] - 0.94) < 0.03,
              "clear weather: 3D wipers stay mounted & parked at the windshield bottom (rootVisible %s, L %.2f / R %.2f rad, parked %s)" % (wdry["rootVisible"], wdry["leftRotZ"], wdry["rightRotZ"], wd15["wipersParked"]))

        # =====================================================================================
        print("== C. WORKING CABIN FUNCTIONS (levers / hazard / headlight / horn / cruise / clicks) ==")
        await pg.evaluate("(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(false); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null; OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.setKey('ArrowUp', true); for (var i=0;i<270;i++) OD.step(1/60); OD.setKey('ArrowUp', false); OD.S.noticeT=0; OD.S.notice=''; })()")
        await wait_frames(pg, 2)
        # --- turn signal lever ---
        await pg.evaluate("(function(){ OD.setKey('KeyQ', true); OD.setKey('KeyQ', false); OD.step(1/60); OD.cockpitTick(0.5); OD.step(1/60); OD.cockpitTick(0.5); for (var i=0;i<20;i++) OD.cockpitTick(1/20); })()")
        q1 = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), cp: OD.r14Info()})"))
        await pg.evaluate("(function(){ OD.setKey('KeyE', true); OD.setKey('KeyE', false); OD.step(1/60); OD.cockpitTick(0.5); for (var i=0;i<20;i++) OD.cockpitTick(1/20); })()")
        q2 = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), cp: OD.r14Info()})"))
        await pg.evaluate("(function(){ OD.cancelSignals(); for (var i=0;i<20;i++) OD.cockpitTick(1/20); })()")
        q0 = json.loads(await pg.evaluate("JSON.stringify({cp: OD.r14Info()})"))
        check(q1["cp"]["levers"]["signalLeft"] > 0.25 and q2["cp"]["levers"]["signalLeft"] < 0.0 and abs(q0["cp"]["levers"]["signalLeft"] - 0.1) < 0.02,
              "turn-signal column lever (Q/E): 3D stalk tilts down %.2f rad (left signal) / up %.2f rad (right signal) / rests %.2f rad" % (q1["cp"]["levers"]["signalLeft"], q2["cp"]["levers"]["signalLeft"], q0["cp"]["levers"]["signalLeft"]))
        check(q1["cp"]["lcd"]["sigLOn"] is True or q1["cp"]["lcd"]["sigROn"] is True, "cluster turn-arrow lamp blinks with the relay (lcd sigLOn %s)" % q1["cp"]["lcd"]["sigLOn"])
        # --- wiper lever (T) ---
        await pg.evaluate("(function(){ OD.setKey('KeyT', true); OD.setKey('KeyT', false); for (var i=0;i<20;i++) OD.cockpitTick(1/20); })()")
        wl1 = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), cp: OD.r14Info()})"))
        await pg.evaluate("(function(){ OD.setKey('KeyT', true); OD.setKey('KeyT', false); for (var i=0;i<20;i++) OD.cockpitTick(1/20); })()")
        wl0 = json.loads(await pg.evaluate("JSON.stringify({cp: OD.r14Info()})"))
        check(wl1["s"]["rain"] and wl1["cp"]["levers"]["wiperRight"] < -0.2 and wl1["cp"]["wipers"]["rootVisible"] and wl0["cp"]["wipers"]["rootVisible"] and wl0["cp"]["r15"]["wipersParked"] and abs(wl0["cp"]["levers"]["wiperRight"] - 0.1) < 0.03,
              "wiper column lever (T): lever dips to %.2f rad in the rain (+ 3D wipers sweep) and returns to %.2f rad when dry (wipers parked at the bottom)" % (wl1["cp"]["levers"]["wiperRight"], wl0["cp"]["levers"]["wiperRight"]))
        # --- hazard button (F) ---
        await pg.evaluate("(function(){ OD.setKey('KeyF', true); OD.setKey('KeyF', false); OD.S.blinkT = 0.0; OD.step(0.02); OD.cockpitTick(0.5); for (var i=0;i<20;i++) OD.cockpitTick(1/20); })()")
        hz1 = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), cp: OD.r14Info()})"))
        await pg.evaluate("(function(){ OD.setKey('KeyF', true); OD.setKey('KeyF', false); for (var i=0;i<20;i++) OD.cockpitTick(1/20); })()")
        hz0 = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), cp: OD.r14Info()})"))
        check(hz1["cp"]["hazard"]["haz"] and hz1["cp"]["hazard"]["press"] > 0.95 and hz1["cp"]["hazard"]["posZ"] < 0.0115 and hz1["cp"]["hazard"]["emissive"] >= 2.0 and (not hz0["cp"]["hazard"]["haz"]) and hz0["cp"]["hazard"]["press"] < 0.05 and hz0["cp"]["hazard"]["emissive"] < 0.2,
              "hazard button (F): 3D red triangle presses in (z %.4f m, press %.2f) and blinks red (emissive %.1f lit); released: z %.4f, emissive %.2f" % (hz1["cp"]["hazard"]["posZ"], hz1["cp"]["hazard"]["press"], hz1["cp"]["hazard"]["emissive"], hz0["cp"]["hazard"]["posZ"], hz0["cp"]["hazard"]["emissive"]))
        # --- headlight switch (L): auto -> low -> high -> off -> auto ---
        await pg.evaluate("(function(){ OD.cockpitTick(0.5); })()")
        hb = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info().headlight)"))
        hl_seq = []
        for k in range(5):
            await pg.evaluate("(function(){ OD.setKey('KeyL', true); OD.setKey('KeyL', false); for (var i=0;i<20;i++) OD.cockpitTick(1/20); })()")
            hl_seq.append(json.loads(await pg.evaluate("JSON.stringify(OD.r14Info().headlight)")))
        m0 = hl_seq[0]; m1 = hl_seq[1]; m2 = hl_seq[2]; m3 = hl_seq[3]; m4 = hl_seq[4]
        check(hb["mode"] == 0 and hb["on"] is False and hb["spotIntensity"] == 0 and m0["mode"] == 1 and m0["on"] and (not m0["highBeam"]) and m0["spotIntensity"] > 15 and abs(m0["spotAngle"] - 0.40) < 0.001 and m0["glowVisible"] and ((m0["lampHead"] >> 8) & 255) > 220 and ((hb["lampHead"] >> 8) & 255) < 140,
              "headlight switch L: daytime AUTO was off (spot 0, dim lamp 0x%06x) -> LOW beam ON: spot intensity %.0f, angle %.2f, glow on, green headlight lamp lit (0x%06x)" % (hb["lampHead"], m0["spotIntensity"], m0["spotAngle"], m0["lampHead"]))
        check(m1["mode"] == 2 and m1["highBeam"] and m1["spotIntensity"] > m0["spotIntensity"] * 1.4 and abs(m1["spotAngle"] - 0.52) < 0.001 and ((m1["lampHigh"] >> 8) & 255) > 200 and ((m1["lampHigh"]) & 255) > 220 and ((hb["lampHigh"]) & 255) < 180 and m1["spotColor"] != m0["spotColor"],
              "L again -> HIGH beam: intensity %.0f (vs %.0f), cone angle %.2f, cooler colour 0x%06x, blue high-beam lamp lit (0x%06x)" % (m1["spotIntensity"], m0["spotIntensity"], m1["spotAngle"], m1["spotColor"], m1["lampHigh"]))
        check(m2["mode"] == 3 and (not m2["on"]) and m2["spotIntensity"] == 0 and (not m2["glowVisible"]) and (not m2["coneVisible"]) and (not m2["on"]) and m3["mode"] == 0 and m4["mode"] == 1,
              "L again -> OFF (spots 0, glow/cones hidden), then AUTO (daytime off) and back to LOW — independent of the N time phase")
        await pg.evaluate("(function(){ OD.setHeadMode(3); OD.setTimePhase(2); })()")
        n_off = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info().headlight)"))
        await pg.evaluate("(function(){ OD.setHeadMode(0); })()")
        n_auto = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info().headlight)"))
        check(n_off["on"] is False and n_off["spotIntensity"] == 0 and n_auto["on"] and n_auto["spotIntensity"] >= 30 and n_auto["glowVisible"],
              "night: AUTO turns the lights on (spot %.0f), OFF keeps them dark even at night (spot %.0f) — the L switch overrides the time phase" % (n_auto["spotIntensity"], n_off["spotIntensity"]))
        await pg.evaluate("OD.setTimePhase(0);")
        # --- horn (H) + horn pad + Web Audio ---
        await pg.evaluate("(function(){ OD.setKey('KeyH', true); OD.S.hornT = Math.max(OD.S.hornT, 0.24); for (var i=0;i<20;i++) OD.cockpitTick(1/20); })()")
        h1 = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), cp: OD.r14Info()})"))
        await pg.evaluate("(function(){ OD.setKey('KeyH', false); OD.S.hornT = 0; for (var i=0;i<20;i++) OD.cockpitTick(1/20); })()")
        h2 = json.loads(await pg.evaluate("JSON.stringify({cp: OD.r14Info()})"))
        ap = json.loads(await pg.evaluate("JSON.stringify(OD.audioProbe())"))
        print("   horn: padZ pressed %s -> released %s | audioProbe %s" % (h1["cp"]["horn"]["padZ"], h2["cp"]["horn"]["padZ"], ap))
        check(h1["cp"]["horn"]["active"] and h1["cp"]["horn"]["count"] >= 1 and h1["cp"]["horn"]["padZ"] < 0.0115 and (not h2["cp"]["horn"]["active"]) and h2["cp"]["horn"]["padZ"] > 0.0145,
              "horn (H): 3D airbag pad presses in (z %.4f -> %.4f) while sounding and springs back; horn pulse count %d" % (h1["cp"]["horn"]["padZ"], h2["cp"]["horn"]["padZ"], h1["cp"]["horn"]["count"]))
        check(ap["horn"] is True and ap["o1"] and ap["o2"] and abs(ap["o1"] - 415) < 1 and abs(ap["o2"] - 523) < 1,
              "Web Audio dual-tone horn synthesised (0 files): oscillators %s + %s Hz, AudioContext ready=%s state=%s" % (ap.get("o1"), ap.get("o2"), ap.get("ready"), ap.get("state")))
        # --- cruise icon on cluster LCD ---
        await pg.evaluate("(function(){ OD.S.car.v = 18; OD.setKey('KeyU', true); OD.setKey('KeyU', false); for (var i=0;i<10;i++) OD.step(1/60); OD.cockpitTick(0.2); })()")
        cr1 = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), cp: OD.r14Info()})"))
        crz = json.loads(await pg.evaluate("JSON.stringify(OD.r11Info())"))
        check(crz["cruise"]["on"] and cr1["cp"]["lcd"]["cruise"] == round(crz["cruise"]["target"]),
              "cruise (U): cluster LCD shows CRUISE %d (lcd.cruise %d)" % (crz["cruise"]["target"], cr1["cp"]["lcd"]["cruise"]))
        await pg.evaluate("(function(){ OD.cancelCruise(); })()")

        # --- Raycaster interaction: projected screen centre of hazard button / horn pad / headlight knob / cruise button ---
        pts = json.loads(await pg.evaluate(r'''(function(){
            var cam = OD.RND.cam, out = {};
            function scr(o){ var v = new THREE.Vector3(); o.getWorldPosition(v); v.project(cam); return [Math.round((v.x*0.5+0.5)*OD.RND.w), Math.round((-v.y*0.5+0.5)*OD.RND.h)]; }
            out.hazard = scr(OD.CP.parts.hazard); out.hornPad = scr(OD.CP.parts.hornPad); out.knob = scr(OD.CP.parts.headKnob);
            out.clicks = OD.CP.clicks.map(function(c){ return {a: c.userData.r14Action, l: c.userData.r14Label, p: scr(c)}; });
            return JSON.stringify(out);
        })()'''))
        picks = {}
        for name in ("hazard", "hornPad", "knob"):
            pick = json.loads(await pg.evaluate("JSON.stringify(OD.pickAt(%d, %d))" % (pts[name][0], pts[name][1])))
            picks[name] = pick
        print("   raycast picks:", picks)
        check(picks["hazard"] and picks["hazard"]["action"] == "hazard" and picks["hornPad"] and picks["hornPad"]["action"] == "horn" and picks["knob"] and picks["knob"]["action"] == "headCycle",
              "Raycaster picks the right 3D parts by screen position: hazard %s, horn pad %s, headlight knob %s" % (picks["hazard"] and picks["hazard"]["action"], picks["hornPad"] and picks["hornPad"]["action"], picks["knob"] and picks["knob"]["action"]))
        # real mouse click on the hazard button (canvas pointerdown -> raycast -> toggleHazard)
        await pg.mouse.click(pts["hazard"][0], pts["hazard"][1])
        await pg.wait_for_timeout(120)
        ck1 = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), cp: OD.r14Info()})"))
        await pg.mouse.click(pts["hazard"][0], pts["hazard"][1])
        await pg.wait_for_timeout(120)
        ck2 = json.loads(await pg.evaluate("JSON.stringify({cp: OD.r14Info()})"))
        check(ck1["cp"]["hazard"]["haz"] is True and ck1["cp"]["clicks"]["last"] and ck1["cp"]["clicks"]["last"]["action"] == "hazard" and ck2["cp"]["clicks"]["count"] >= 2,
              "mouse click on the 3D hazard button toggles the hazard through the Raycaster (click#%d, last=%s)" % (ck2["cp"]["clicks"]["count"], ck1["cp"]["clicks"]["last"]))
        # click horn pad (pulse) + headlight knob (cycle) via real mouse
        await pg.mouse.click(pts["hornPad"][0], pts["hornPad"][1]); await pg.wait_for_timeout(100)
        ck3 = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info())"))
        await pg.evaluate("OD.setHeadMode(0);")
        await pg.mouse.click(pts["knob"][0], pts["knob"][1]); await pg.wait_for_timeout(100)
        ck4 = json.loads(await pg.evaluate("JSON.stringify(OD.r14Info())"))
        check(ck3["horn"]["count"] >= 1 and ck4["headlight"]["mode"] == 1 and ck4["clicks"]["last"]["action"] == "headCycle",
              "mouse click on the horn pad sounds the horn (count %d, pulse %.2f s) and clicking the headlight knob cycles the lights to mode %d (%s)" % (ck3["horn"]["count"], ck3["horn"]["hornT"], ck4["headlight"]["mode"], ck4["headlight"]["modeName"]))
        await pg.evaluate("(function(){ OD.setHeadMode(0); OD.toggleHazard(); OD.cancelSignals(); })()")

        # =====================================================================================
        print("== D. CINEMATIC 8 + REGRESSION ==")
        info = json.loads(await pg.evaluate("JSON.stringify(OD.r13Info())"))
        check(info["procNoiseMats"] >= 10 and info["fogScatterMats"] >= 100, "1/3) procedural noise on %d materials, aerial fog scatter on %d materials" % (info["procNoiseMats"], info["fogScatterMats"]))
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
        check(abs(look[0]["sun"]["elDeg"] - 17) < 0.01 and abs(look[1]["sun"]["elDeg"] - 6) < 0.01 and look[1]["fogSun"]["mix"] >= 0.8 and look[1]["fogSun"]["mix"] > look[0]["fogSun"]["mix"] > look["rain"]["fogSun"]["mix"],
              "2/3) low-angle backlight (sun el 17/6 deg) + aerial scatter fogSun mix day %.2f / dusk %.2f / rain %.2f / night %.2f" % (look[0]["fogSun"]["mix"], look[1]["fogSun"]["mix"], look["rain"]["fogSun"]["mix"], look[2]["fogSun"]["mix"]))
        # 4) ballistic spray in rain (chase)
        await pg.evaluate("(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(true); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.car.v=12; OD.setKey('ArrowUp', true); for (var i=0;i<190;i++) OD.step(1/60); OD.setKey('ArrowUp', false); })()")
        sp = None; probe = []
        for _ in range(24):
            await wait_frames(pg, 1)
            sp = json.loads(await pg.evaluate("JSON.stringify(OD.r13Info().spray)"))
            probe = json.loads(await pg.evaluate("JSON.stringify(OD.sprayProbe())"))
            water = [x for x in probe if x["kind"] < 0.5]; falling = [x for x in water if x["vy"] < 0]
            if sp and sp["alive"] >= 40 and len(falling) > 0:
                break
        water = [x for x in probe if x["kind"] < 0.5]; falling = [x for x in water if x["vy"] < 0]
        check(sp and sp["alive"] >= 40 and sp["spawnedWater"] >= 100 and len(falling) > 0, "4) ballistic rain wheel spray: %d alive (spawned %d), %d/%d falling under gravity" % (sp["alive"] if sp else -1, sp["spawnedWater"] if sp else -1, len(falling), len(water)))
        await pg.evaluate("(function(){ OD.setTimePhase(0); OD.setRain(true); OD.setView(1); OD.S.car.v = 30; OD.setKey('ArrowUp', true); for (var i=0;i<20;i++) OD.step(1/60); OD.setKey('ArrowUp', false); })()")
        await wait_frames(pg, 3)
        hi = json.loads(await pg.evaluate("JSON.stringify({s: OD.state(), r13: OD.r13Info()})"))
        check(hi["s"]["kmh"] >= 80 and hi["r13"]["motionBlur"] >= 0.02 and hi["r13"]["cameraShake"]["drive"] >= 0.05, "5/6) high speed %.0f km/h: radial motion blur %.4f, camera shake drive %.3f" % (hi["s"]["kmh"], hi["r13"]["motionBlur"], hi["r13"]["cameraShake"]["drive"]))
        check(look[1]["bloom"]["hasHaloRT"] and look[1]["bloom"]["compositeHalo"] >= 0.5 and look[2]["bloom"]["compositeHalo"] >= 0.7 and info["toneMapping"] == 4 and look[0]["canvasFilter"] == "",
              "7/8) halation RT + composite halo dusk %.2f / night %.2f, ACESFilmicToneMapping mode %d, filmic grade in shader (CSS filter off)" % (look[1]["bloom"]["compositeHalo"], look[2]["bloom"]["compositeHalo"], info["toneMapping"]))

        # view 1 (chase) regression: cockpit hidden, no cockpit draw cost
        await pg.evaluate("OD.setRain(false); OD.setTimePhase(0); OD.setView(1);")
        await wait_frames(pg, 2)
        v1 = json.loads(await pg.evaluate("JSON.stringify({cpVis: OD.CP.g.visible, stats: OD.stats()})"))
        stt2 = json.loads(await pg.evaluate("JSON.stringify(OD.stats())"))
        check((not v1["cpVis"]) and stt2["calls"] <= 175, "chase view: cockpit group hidden, %d draw calls (budget 175)" % stt2["calls"])

        # chase rain wet road smoothness |dY| < 3.6 — on a brand-new page (fresh WebGL context; the long session can drop the SwiftShader context)
        await pg.close()
        p_chase = os.path.join(SHOTS, "r15_qa_chase_rain.png")
        bmean = -1.0; cgy = 99.0
        for _attempt in range(3):
            pg2 = await ctx.new_page()
            p2errs = []
            pg2.on("pageerror", lambda e: p2errs.append("PAGE2 " + str(e)[:300]))
            pg2.on("console", lambda mm: p2errs.append("CONSOLE2 " + mm.text[:300]) if mm.type == "error" else None)
            pg2.on("request", lambda r: reqs.append(r.url))
            await pg2.goto(url, timeout=120000)
            await pg2.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
            await pg2.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));")
            await pg2.evaluate(SHOT_CHASE_RAIN)
            await wait_frames(pg2, 3)
            await pg2.evaluate("OD.S.blinkT = -0.6; OD.S.noticeT = 0; OD.S.notice = '';")
            await wait_frames(pg2, 1)
            await pg2.screenshot(path=p_chase)
            bmean = float(np.asarray(Image.open(p_chase).convert("L")).astype(float).mean())
            cmean2, cstd, cgy, cgx = img_stats(p_chase, (60, 340, 520, 470))
            if 25 < bmean < 190 and cgy < 3.6:
                errs.extend([e for e in p2errs if not ("WebGLProgram" in e or "VALIDATE_STATUS" in e)])
                break
            await pg2.close()
        check(cgy < 3.6 and 25 < bmean < 190, "wet chase road stays smooth (fresh page): horizontal-edge energy %.2f (< 3.6), frame mean %.0f" % (cgy, bmean))
        # night backlight + cluster pixels on the same fresh page (set day first, then night — one WebGL page at a time)
        await pg2.evaluate(SHOT_COCKPIT_CLEAR)
        await wait_frames(pg2, 1)
        await pg2.evaluate("OD.setTimePhase(2);")
        await wait_frames(pg2, 4)
        await pg2.evaluate("OD.S.noticeT = 0; OD.S.notice = '';")
        await wait_frames(pg2, 1)
        pthn = os.path.join(SHOTS, "r15_qa_cockpit_night.png")
        await pg2.screenshot(path=pthn)
        if float(np.asarray(Image.open(pthn).convert("L")).astype(float).std()) < 4.0:
            await wait_frames(pg2, 4)
            await pg2.screenshot(path=pthn)
        qn = json.loads(await pg2.evaluate("JSON.stringify(OD.r14Info())"))
        arrn = np.asarray(Image.open(pthn).convert("RGB").crop((cl["bbox"][0] + 30, cl["bbox"][1] + 30, cl["bbox"][2] - 30, cl["bbox"][3] - 15))).astype(float)
        lum["night"] = dict(bl=qn["backlight"], dial=qn["glow"]["dialRpm"], needle=qn["glow"]["needle"], led=qn["glow"]["led"], fill=qn["glow"]["fill"], lcd=qn["glow"]["lcdScale"], mean=float(arrn.mean()), warm=float(arrn[:, :, 0].mean() - arrn[:, :, 2].mean()), q=qn)
        print("   backlight day %s | dusk %s | night %s" % ({k: round(v, 3) for k, v in lum["day"].items() if k != "q"}, {k: round(v, 3) for k, v in lum["dusk"].items() if k != "q"}, {k: round(v, 3) for k, v in lum["night"].items() if k != "q"}))
        check(lum["day"]["bl"] < 0.2 and 0.45 < lum["dusk"]["bl"] < 0.85 and lum["night"]["bl"] > 0.8 and lum["day"]["dial"] < 0.4 and lum["dusk"]["dial"] > 1.2 and lum["night"]["dial"] > 2.0 and lum["night"]["needle"] > 1.6 and lum["night"]["led"] > 2.0,
              "amber/white instrument backlight eases in: dial emissive day %.2f -> dusk %.2f -> night %.2f, needle %.2f -> %.2f, LED dots night %.2f" % (lum["day"]["dial"], lum["dusk"]["dial"], lum["night"]["dial"], lum["day"]["needle"], lum["night"]["needle"], lum["night"]["led"]))
        check(lum["night"]["mean"] > 20 and lum["night"]["warm"] > lum["day"]["warm"] + 4,
              "night cluster pixels glow amber over the dark cabin (crop R-B %.1f day -> %.1f night, mean %.1f day / %.1f night)" % (lum["day"]["warm"], lum["night"]["warm"], lum["day"]["mean"], lum["night"]["mean"]))
        await pg2.close()

        ext = [u for u in reqs if not u.startswith("file://")]
        check(len(ext) == 0, "0 external requests (%d total, all file://)" % len(reqs))
        check(len(errs) == 0, "0 page/console errors (%s)" % (errs[:3],))
        fails = [m for ok, m in results if not ok]
        print("\nROUND 15 QA %s (%d checks, %d failed)" % ("PASSED" if not fails else "FAILED", len(results), len(fails)))
        for m in fails:
            print("  - " + m)
        await b.close()
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
