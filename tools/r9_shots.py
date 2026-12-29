#!/usr/bin/env python3
"""Round 9 verification shots + quick functional checks (headless Chrome + SwiftShader WebGL).
Outputs: shots/r9_station_elevated.png, r9_cgv.png, r9_chungmu_hospital.png, r9_gokgyocheon.png,
         r9_geumgok_school.png, r9_overpass.png, r9_solo_chase.png, r9_map_overview.png
"""
import asyncio, json, os, sys

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]

# three coords: x = map x, y = up, z = -map y

def freecam(cx, cy, ch, tx, ty, th, fov=52, far=1500, nofog=False):
    return "OD.RND.freeCam={p:[%r,%r,%r],t:[%r,%r,%r],fov:%r%s%s};" % (cx, ch, -cy, tx, ty, -th, fov, ",far:%r" % far if far != 1500 else "", ",noFog:true" if nofog else "")

SHOTS = [
    # 1. elevated Onyangoncheon Station viaduct + 3-car Line 1 train passing the open platforms (low plaza view)
    ("r9_station_elevated.png", "station",
     "(function(){ OD.setTimePhase(0); OD.startGame('free'); OD.setKey('ArrowUp',false); "
     " for(var i=0;i<3200;i++){ OD.step(1/60); var t=OD.trainInfo(); if(t.active && t.s >= t.stationS - 30) break; } "
     + freecam(668, -335, 7.2, 610, 9.2, -404, 58) + " })()", 1200),
    # 2. CGV — elevated street view facing the cinema facade & red CGV board
    ("r9_cgv.png", "cgv", "(function(){ OD.setTimePhase(0); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; OD.teleport('cgv'); for(var k=0;k<10;k++) OD.step(1/60); var c=OD.S.car, L=OD.M.landmarks['cgv'], dx=L[0]-c.x, dy=L[1]-c.y, dl=Math.hypot(dx,dy)||1; OD.RND.freeCam={p:[c.x - dx/dl*16, 11.0, -(c.y - dy/dl*16)], t:[L[0], 11.0, -L[1]], fov:60}; })()", 900),
    # 3. 아산충무병원 — view from above its access road toward the main building & blue sign
    ("r9_chungmu_hospital.png", "chungmu", "(function(){ OD.setTimePhase(0); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; OD.teleport('chungmu'); for(var k=0;k<10;k++) OD.step(1/60); var c=OD.S.car, L=OD.M.landmarks['chungmu'], dx=L[0]-c.x, dy=L[1]-c.y, dl=Math.hypot(dx,dy)||1; OD.RND.freeCam={p:[c.x - dx/dl*55, 42.0, -(c.y - dy/dl*55)], t:[L[0], 14.0, -L[1]], fov:60}; })()", 900),
    # 4. 곡교천 river + 은행나무길 ginkgo avenue
    ("r9_gokgyocheon.png", "gokgyo", "(function(){ OD.setTimePhase(0); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; OD.teleport('gokgyo'); for(var k=0;k<10;k++) OD.step(1/60); var c=OD.S.car, L=OD.M.landmarks['gokgyo'], dx=L[0]-c.x, dy=L[1]-c.y, dl=Math.hypot(dx,dy)||1; OD.RND.freeCam={p:[c.x - dx/dl*34, 13.0, -(c.y - dy/dl*34)], t:[L[0], 3.0, -L[1]], fov:64}; })()", 900),
    # 5. 금곡초등학교 schoolyard, gate & school-zone paint
    ("r9_geumgok_school.png", "geumgok", "(function(){ OD.setTimePhase(0); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; OD.teleport('geumgok'); for(var k=0;k<10;k++) OD.step(1/60); var c=OD.S.car, L=OD.M.landmarks['geumgok'], dx=L[0]-c.x, dy=L[1]-c.y, dl=Math.hypot(dx,dy)||1; OD.RND.freeCam={p:[c.x - dx/dl*34, 10.0, -(c.y - dy/dl*34)], t:[L[0], 4.0, -L[1]], fov:62}; })()", 900),
    # 6. elevated road overpass (충무로 over 곡교천) — chase camera driving up the ramp onto the deck
    ("r9_overpass.png", "overpass",
     "(function(){ OD.setTimePhase(0); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; OD.placeCar(1127.0, 1266.0, -0.19); OD.S.car.v=0; OD.S.camYaw=-0.19; "
     " OD.setKey('ArrowUp', true); for (var i=0;i<105;i++) OD.step(1/60); OD.setKey('ArrowUp', false); })()", 900),
    # 7. solo chase on 온천대로 (no other cars)
    ("r9_solo_chase.png", "solo",
     "(function(){ OD.setTimePhase(0); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null; OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.S.camYaw=1.84; "
     " OD.setKey('ArrowUp', true); for (var i=0;i<150;i++) OD.step(1/60); OD.setKey('ArrowUp', false); })()", 900),
    # 8. top-down map overview (fog & far plane lifted just for this shot)
    ("r9_map_overview.png", "overview",
     "(function(){ OD.setTimePhase(0); OD.startGame('free'); for(var k=0;k<6;k++) OD.step(1/60); "
     + freecam(1400, -1040, 8700, 1400, -1070, 0, 44, 40000, True) + " })()", 1300),
]


async def main():
    from playwright.async_api import async_playwright
    url = "file://" + os.path.join(ROOT, "onyang-drive-3d.html")
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:400]))
        pg.on("console", lambda m: errs.append("console " + m.text[:200]) if m.type == "error" else None)
        await pg.goto(url)
        await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=60000)
        await pg.evaluate("localStorage.clear()")
        r9 = json.loads(await pg.evaluate("JSON.stringify(OD.r9Info())"))
        print('r9Info:', json.dumps({k: r9[k] for k in ('overpassRoads', 'carY', 'onBridge', 'trainCars', 'trainY', 'traffic', 'parked', 'stationSign', 'stationElevY', 'viaduct', 'overpassStats', 'r9Landmarks', 'schoolZoneDecals')}, ensure_ascii=False))
        for k in ('station', 'cgv', 'chungmu', 'gokgyo', 'geumgok'):
            print('  landmark', k, r9['landmarks'].get(k))

        # ---- quick functional checks ----
        res = await pg.evaluate('''(function(){
          var out={};
          // teleport via hotkey-like API
          OD.startGame('free');
          out.tp = OD.teleport('geumgok'); out.tpCar=[Math.round(OD.S.car.x), Math.round(OD.S.car.y), Math.round(OD.S.car.a*100)/100];
          // overpass: place at 충무로 bridge start, drive up the ramp
          OD.startGame('free'); OD.placeCar(1127.0, 1266.0, -0.19); OD.S.car.v=0; OD.S.camYaw=-0.19;
          OD.setKey('ArrowUp', true);
          var maxY=0, onB=0, xs=[];
          for (var i=0;i<600;i++){ OD.step(1/60); if (OD.S.car.carY>maxY) maxY=OD.S.car.carY; if (OD.S.car.onBridge) onB++; if(i%120===0) xs.push([Math.round(OD.S.car.x),Math.round(OD.S.car.y),Math.round(OD.S.car.carY*10)/10]); }
          OD.setKey('ArrowUp', false);
          out.ov = {maxY: Math.round(maxY*10)/10, onB: onB, path: xs, end:[Math.round(OD.S.car.x), Math.round(OD.S.car.y), Math.round(OD.S.car.carY*10)/10], v: Math.round(OD.S.car.v*10)/10};
          // ground road crossing UNDER the same overpass: 곡교천로 passes under 충무로 bridge (approx 1114,1264) — cross with perpendicular heading
          OD.startGame('free'); OD.placeCar(1040.0, 1295.0, 1.57); for (var k=0;k<3;k++) OD.step(1/60);
          out.under = {carY: OD.S.car.carY, onB: OD.S.car.onBridge, x:Math.round(OD.S.car.x), y:Math.round(OD.S.car.y)};
          return out;
        })()''')
        print('functional:', json.dumps(res, ensure_ascii=False))

        for name, mode, js, settle in SHOTS:
            await pg.evaluate("OD.RND.freeCam=null;")
            await pg.evaluate(js)
            await pg.wait_for_timeout(settle)
            path = os.path.join(ROOT, "shots", name)
            await pg.screenshot(path=path)
            st = json.loads(await pg.evaluate("JSON.stringify(OD.stats())"))
            print('shot', name, 'calls', st['calls'], 'tris', st['tris'])
        print('page/console errors:', len(errs), errs[:4])
        await b.close()

asyncio.run(main())
