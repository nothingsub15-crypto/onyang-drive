#!/usr/bin/env python3
"""Real-browser functional verification of the single-file 3D build (headless Chrome + SwiftShader WebGL)."""
import argparse, asyncio, json, os, sys, time

EXE = "/workspace/candy-tools/chrome-headless-shell-linux64/chrome-headless-shell"
LIBS = "/workspace/candy-tools/debs-root/usr/lib/x86_64-linux-gnu:/workspace/candy-tools/debs-root/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARGS = ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--disable-gpu-sandbox"]

results = []
def check(cond, msg):
    results.append((bool(cond), msg))
    print(('  ok   ' if cond else '  FAIL ') + msg)


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="onyang-drive-3d.html")
    a = ap.parse_args()
    url = "file://" + os.path.abspath(os.path.join(ROOT, a.file))
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        # round 3: load-to-first-frames timing on software WebGL
        ctx0 = await b.new_context(viewport={"width": 1280, "height": 720})
        pg0 = await ctx0.new_page()
        t0 = time.time()
        await pg0.goto(url, wait_until="commit")
        try:
            await pg0.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=20000)
            dt_load = time.time() - t0
        except Exception:
            dt_load = 99.0
        print('   load to 2nd rendered frame: %.2f s' % dt_load)
        check(dt_load < 10.0, 'page opens and renders within 10 s on software WebGL (%.2fs to 2nd frame)' % dt_load)
        await ctx0.close()
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page()
        errs, cons, reqs = [], [], []
        pg.on("pageerror", lambda e: errs.append(str(e)[:300]))
        pg.on("console", lambda m: (cons if m.type in ("error",) else errs if False else cons).append(m.type + ": " + m.text[:200]) if m.type == "error" else None)
        pg.on("request", lambda r: reqs.append(r.url))
        await pg.goto(url)
        await pg.wait_for_timeout(4500)
        await pg.evaluate("localStorage.clear()")
        await pg.reload()
        await pg.wait_for_timeout(4500)

        print('== load ==')
        ext = [u for u in reqs if not u.startswith('file://')]
        check(len(ext) == 0, 'no external network requests (%d of %d requests)' % (len(ext), len(reqs)))
        check(len(errs) == 0 and len(cons) == 0, 'page errors 0, console errors 0 (%s %s)' % (errs[:2], cons[:2]))
        light = await pg.evaluate("OD.lighting()")
        check(light['envMap'] and light['background'] and light['fog'], 'environment map + sky background + fog are set %s' % light)
        check(light['shadowType'] == 'PCFSoftShadowMap' and light['shadowMapSize'] == 2048 and light['shadow'], 'PCFSoftShadowMap active, 2048 shadow map, shadow toggle default on')
        st = await pg.evaluate("JSON.stringify(OD.stats())"); st = json.loads(st)
        check(st['calls'] > 20 and st['tris'] > 100000, 'start scene renders: %d draw calls, %d triangles' % (st['calls'], st['tris']))
        vw = await pg.evaluate("OD.S.state")
        check(vw == 'start', 'starts on the start screen')
        vis = await pg.evaluate("!document.getElementById('start').classList.contains('hidden') && !!document.getElementById('btn-free') && !!document.getElementById('btn-mission') && document.getElementById('btn-night') && document.getElementById('btn-fill') && document.getElementById('btn-shadow') && document.getElementById('btn-vol') && document.getElementById('btn-sound')")
        check(vis, 'start overlay shows both modes, help, toggles (time of day / sound / fill / shadow / light effects)')
        cred = await pg.evaluate("document.querySelector('.credit').textContent")
        check('OpenStreetMap contributors (ODbL)' in cred and '근사' in cred, 'OSM credit line present')

        print('== start / drive / keys ==')
        await pg.keyboard.press("Enter")
        await pg.wait_for_timeout(700)
        check(await pg.evaluate("OD.S.state") == 'drive', 'Enter starts free drive')
        check(await pg.evaluate("document.getElementById('start').classList.contains('hidden')"), 'start overlay hidden while driving')
        x0 = await pg.evaluate("OD.S.car.x"); y0 = await pg.evaluate("OD.S.car.y")
        await pg.keyboard.down("ArrowUp")
        await pg.wait_for_timeout(3500)
        v_up = await pg.evaluate("OD.S.car.v")
        hud_speed = await pg.evaluate("document.querySelector('.speedBox b').textContent")
        await pg.keyboard.up("ArrowUp")
        moved = await pg.evaluate("Math.hypot(OD.S.car.x-(%r), OD.S.car.y-(%r))" % (x0, y0))
        check(v_up > 0.5 and moved > 0.1, 'ArrowUp accelerates (%0.2f m/s, moved %.2f m, HUD speed %s km/h; software renderer advances few frames)' % (v_up, moved, hud_speed))
        check(int(hud_speed) > 0, 'speedometer HUD updates (%s km/h)' % hud_speed)
        a0 = await pg.evaluate("OD.S.car.a")
        await pg.keyboard.down("ArrowUp"); await pg.keyboard.down("ArrowLeft")
        await pg.wait_for_timeout(3500)
        await pg.keyboard.up("ArrowLeft"); await pg.keyboard.up("ArrowUp")
        a1 = await pg.evaluate("OD.S.car.a"); st_l = await pg.evaluate("OD.S.car.steer")
        check(abs(a1 - a0) > 0.02, 'ArrowLeft steers (heading %.3f -> %.3f, steer %.3f)' % (a0, a1, st_l))
        # C cycles views
        seq = [await pg.evaluate("OD.S.view")]
        for _ in range(3):
            await pg.keyboard.press("KeyC"); await pg.wait_for_timeout(250)
            seq.append(await pg.evaluate("OD.S.view"))
        check(seq == [0, 2, 1, 0], 'C cycles hood(0) -> cockpit(2) -> chase(1) -> hood(0): %s' % seq)
        await pg.keyboard.press("KeyC"); await pg.wait_for_timeout(1400)
        check(await pg.evaluate("OD.S.view") == 2 and await pg.evaluate("!document.getElementById('cockpit').classList.contains('hidden')"), 'cockpit overlay (cluster/nav/wheel/mirrors) visible in cockpit view')
        cl = await pg.evaluate("({speed: document.getElementById('clSpeed').textContent, gear: document.getElementById('clGear').textContent, odo: document.getElementById('clOdo').textContent, dest: document.getElementById('navDest').textContent, turn: document.getElementById('navTurn').textContent, wheel: document.querySelector('.wheelSvg').style.transform})")
        check(len(cl['speed']) >= 1 and 'km' in cl['odo'] and cl['dest'] == '온양온천역' and ('직진' in cl['turn'] or '회전' in cl['turn']), 'cluster shows speed/gear/odometer, nav shows destination + turn + distance: %s' % cl)
        check('rotate' in cl['wheel'], 'steering wheel SVG rotates with steering input (%s)' % cl['wheel'])
        await pg.keyboard.press("KeyC"); await pg.wait_for_timeout(1100)   # -> chase
        check(await pg.evaluate("OD.S.view") == 1, 'back to chase view')
        await pg.keyboard.press("KeyN"); await pg.wait_for_timeout(2800)
        ni = await pg.evaluate("(function(){var s=OD.A3.sun, d=s.position.clone().sub(s.target.position); return {dusk:OD.S.dusk, n:OD.S.night, ls:localStorage.getItem('onyang_night'), ls2:localStorage.getItem('onyang3d_dusk'), bgDusk:OD.R3.scene.background===OD.R3.skyDusk.bg, cone:OD.A3.cones[0].visible, spot:OD.A3.headSpots[0].intensity, sunCol:s.color.getHexString(), sunEl:Math.round(Math.asin(d.y/d.length())*180/Math.PI*10)/10, fog:OD.R3.scene.fog.color.getHexString(), signGlow:OD.A3.signGlow.visible};})()")
        check(ni['dusk'] and not ni['n'] and ni['ls'] == '0' and ni['ls2'] == '1' and ni['bgDusk'] and ni['cone'] and ni['spot'] > 0 and ni['sunCol'] == 'ffa957' and ni['sunEl'] < 12 and ni['fog'] == 'd39f7c', 'N (1st press) -> dusk: low warm sun (%.1f deg), warm haze, long shadows, headlights + glow on %s' % (ni['sunEl'], ni))
        await pg.keyboard.press("KeyN"); await pg.wait_for_timeout(2400)
        ni2 = await pg.evaluate("({n:OD.S.night, dusk:OD.S.dusk, ls:localStorage.getItem('onyang_night'), ls2:localStorage.getItem('onyang3d_dusk'), env:!!OD.R3.scene.environment, bg:OD.R3.scene.background===OD.R3.skyNight.bg, cone:OD.A3.cones[0].visible, spot:OD.A3.headSpots[0].intensity, signGlow:OD.A3.signGlow.visible})")
        check(ni2['n'] and not ni2['dusk'] and ni2['ls'] == '1' and ni2['ls2'] == '0' and ni2['bg'] and ni2['cone'] and ni2['spot'] > 0 and ni2['signGlow'], 'N (2nd press) -> night sky + headlights + sign glow (cone visible, spot %.0f) %s' % (ni2['spot'], ni2))
        await pg.keyboard.press("KeyN"); await pg.wait_for_timeout(1800)
        ni3 = await pg.evaluate("({n:OD.S.night, dusk:OD.S.dusk, ls:localStorage.getItem('onyang_night'), ls2:localStorage.getItem('onyang3d_dusk'), bgDay:OD.R3.scene.background===OD.R3.skyDay.bg, spot:OD.A3.headSpots[0].intensity, cone:OD.A3.cones[0].visible, signGlow:OD.A3.signGlow.visible})")
        check(not ni3['n'] and not ni3['dusk'] and ni3['ls'] == '0' and ni3['ls2'] == '0' and ni3['bgDay'] and ni3['spot'] == 0 and not ni3['cone'] and not ni3['signGlow'], 'N (3rd press) -> back to day (headlights off) %s' % ni3)
        await pg.keyboard.press("KeyM"); await pg.wait_for_timeout(1200)
        mm1 = await pg.evaluate("({on:OD.S.minimap, d:getComputedStyle(document.querySelector('.miniWrap')).display})")
        await pg.keyboard.press("KeyM"); await pg.wait_for_timeout(1200)
        mm2 = await pg.evaluate("({on:OD.S.minimap, d:getComputedStyle(document.querySelector('.miniWrap')).display})")
        check((not mm1['on']) and mm1['d'] == 'none' and mm2['on'] and mm2['d'] != 'none', 'M toggles minimap visibility (%s -> %s)' % (mm1, mm2))
        await pg.keyboard.press("KeyP"); await pg.wait_for_timeout(300)
        check(await pg.evaluate("OD.S.state") == 'paused' and await pg.evaluate("!document.getElementById('pause').classList.contains('hidden')"), 'P pauses and shows pause overlay')
        await pg.keyboard.press("KeyP"); await pg.wait_for_timeout(300)
        check(await pg.evaluate("OD.S.state") == 'drive', 'P resumes')
        # R reset
        await pg.evaluate("OD.moveCar(900, 120); OD.S.car.v = 5;")
        await pg.keyboard.press("KeyR"); await pg.wait_for_timeout(400)
        d_reset = await pg.evaluate("Math.hypot(OD.S.car.x-OD.S.lastRoad.x, OD.S.car.y-OD.S.lastRoad.y)")
        check(d_reset < 0.01 and await pg.evaluate("OD.S.car.v") == 0, 'R resets to the last road position')

        print('== toggles ==')
        await pg.evaluate("OD.togglePause();")
        await pg.wait_for_timeout(200)
        await pg.evaluate("document.getElementById('btn-shadow').click()")
        await pg.wait_for_timeout(300)
        sh = await pg.evaluate("({on:OD.RND.shadowOn, en:OD.RND.renderer.shadowMap.enabled, sun:OD.A3.sun.castShadow})")
        check((not sh['on']) and (not sh['en']), 'shadow toggle turns shadows off (%s)' % sh)
        await pg.evaluate("document.getElementById('btn-shadow').click()")
        await pg.wait_for_timeout(300)
        sh2 = await pg.evaluate("({on:OD.RND.shadowOn, en:OD.RND.renderer.shadowMap.enabled})")
        check(sh2['on'] and sh2['en'], 'shadow toggle back on')
        await pg.evaluate("document.getElementById('btn-vol').click()")
        await pg.wait_for_timeout(300)
        check(not await pg.evaluate("OD.RND.volOn"), 'light-effect toggle off')
        await pg.evaluate("document.getElementById('btn-vol').click()")
        await pg.wait_for_timeout(300)
        fillv = await pg.evaluate("(function(){var n=0,v=0; OD.W3.fillMeshes.forEach(function(m){n++; if(m.visible)v++;}); return {n:n,v:v};})()")
        await pg.evaluate("document.getElementById('btn-fill').click()")
        await pg.wait_for_timeout(300)
        fillv2 = await pg.evaluate("(function(){var v=0; OD.W3.fillMeshes.forEach(function(m){ if(m.visible)v++; }); return v;})()")
        check(fillv['n'] > 0 and fillv['v'] == fillv['n'] and fillv2 == 0, 'fill toggle hides the approximate infill buildings (%d meshes: %d -> %d visible)' % (fillv['n'], fillv['v'], fillv2))
        await pg.evaluate("document.getElementById('btn-fill').click()")
        await pg.wait_for_timeout(300)
        await pg.evaluate("OD.togglePause();")    # resume (was paused from toggles)
        await pg.wait_for_timeout(200)

        print('== round 2 polish ==')
        r2 = await pg.evaluate("OD.r2Info()")
        check(r2['signFrontSide'] and r2['shopSignFrontSide'], 'sign plates and shop signs render FrontSide only (text never mirrored from behind) %s' % {k: r2[k] for k in ('signFrontSide', 'shopSignFrontSide')})
        want_back = r2['signFrontQuads'] + (1 if r2['stationSign'] else 0)
        check(r2['signFrontQuads'] > 300 and r2['signBackQuads'] == want_back, 'every sign face has a grey back panel (%d faces, %d back panels)' % (r2['signFrontQuads'], r2['signBackQuads']))
        check(r2['stationSign'] and r2['stationSign']['w'] >= 11, '온양온천역 rooftop name board stands above the station wall %s' % r2['stationSign'])
        check(r2['wallMats'] >= 10, 'facade variants: %d wall materials (5 kinds x 2 textures)' % r2['wallMats'])
        check(r2['treeSmooth'], 'tree canopies use smooth-shaded rounded blobs')
        check(r2['sunRays'] and not r2['beamG'], 'sun burst sprite replaces the sky-crossing beam planes')
        check(r2['pedVariants'] == 12 and r2['pedPoses'] == 3 and r2['pedShadows'] == 60, 'pedestrians: %d variants x %d poses + %d instanced contact shadows' % (r2['pedVariants'], r2['pedPoses'], r2['pedShadows']))
        check(r2['trafficWheels'] == 64 and r2['trafficHeads'] == 32, 'traffic cars have 4 wheels + 2 headlights each (16 cars: %d wheels, %d lamps)' % (r2['trafficWheels'], r2['trafficHeads']))
        await pg.evaluate("OD.setView(1); OD.placeCar(641.7, -314.4, -1.955); OD.S.car.v = 0;")
        await pg.wait_for_timeout(1800)
        ray_on = await pg.evaluate("OD.r2Info().sunRaysVisible")
        await pg.evaluate("OD.toggleVol()")
        await pg.wait_for_timeout(1500)
        ray_off = await pg.evaluate("OD.r2Info().sunRaysVisible")
        await pg.evaluate("OD.toggleVol()")
        await pg.wait_for_timeout(900)
        check(ray_on and not ray_off, 'light-effect toggle switches the sun burst on/off (%s -> %s)' % (ray_on, ray_off))

        print('== round 3 polish ==')
        r3 = await pg.evaluate("OD.r3Info()")
        shy = r3['signalHeadY'] or [0, 0]
        check(shy[0] > 5.0 and shy[1] > 5.4, 'signal heads/lamps hang at arm height (y %.2f..%.2f m — not lying on the road)' % (shy[0], shy[1]))
        aby = r3['archBeamY'] or [0, 0]
        check(aby[0] >= 5.1 and aby[1] >= 5.8, '온양 arch top beam sits above the banner (y %.2f..%.2f m)' % (aby[0], aby[1]))
        det = r3['detail'] or {}
        check(det.get('balconyVerts', 0) > 20000 and det.get('eaveVerts', 0) > 10000 and det.get('shopTrimVerts', 0) > 5000 and det.get('signFrameVerts', 0) > 1000,
              'building 3D detail: balconies %d verts, eave fascia %d, shop trim %d, sign boxes %d' % (det.get('balconyVerts', 0), det.get('eaveVerts', 0), det.get('shopTrimVerts', 0), det.get('signFrameVerts', 0)))
        tr = r3['trees'] or {}
        check(tr.get('cherry', 0) >= 30 and tr.get('pine', 0) > 200 and tr.get('tall', 0) > 200 and tr.get('round', 0) > 500, 'tree variety + cherry blossoms: %s' % tr)
        check(r3['hillLayers'] == 4, 'distant hills are 4 layered ridges (round 4: camera-following backdrop + near tree line)')
        check(r3['parkedInstanced'] and 900 <= r3['parkedCount'] <= 990 and 30 <= r3['parkedTrisPerCar'] <= 60, 'parked cars: ONE InstancedMesh, %d cars x %d tris each' % (r3['parkedCount'], r3['parkedTrisPerCar']))
        check(r3['manholes'] >= 100 and r3['roadWearVerts'] > 20000, 'road details: %d manholes, %d wear-track/patch verts' % (r3['manholes'], r3['roadWearVerts']))
        check(r3['skyDusk'] and r3['skyNight'] and r3['shopStandard'] and r3['signGlow'], 'dusk sky texture, env-mapped shopfront material, sign-glow points present')

        print('== round 4 polish ==')
        r4 = await pg.evaluate("OD.r4Info()")
        check(r4['skyW'] >= 2560, 'sky equirect canvas is 2560x1280 for the cloud layers (%d)' % r4['skyW'])
        check(r4['entrances'] >= 500 and r4['entranceVerts'] >= 80000, 'ground-floor entrances built: %d entrances, %d verts (steps/door/canopy/posts)' % (r4['entrances'], r4['entranceVerts']))
        check(r4['leafCards'] >= 20000 and r4['leafUnlit'], 'alpha-tested leaf-cluster cards around canopies: %d quads, unlit + phase-tinted material (%s)' % (r4['leafCards'], r4['leafColor']))
        check(r4['tallAptMeshes'] >= 2 and r4['tallAptVerts'] >= 8000 and r4['tallAptMats'] >= 2, 'tall apartment towers: %d haze-reduced meshes (%d verts, %d materials)' % (r4['tallAptMeshes'], r4['tallAptVerts'], r4['tallAptMats']))
        check(r4['drains'] >= 1000 and r4['hills'] == 4 and r4['hillFollow'], 'road storm-drain grates %d, 4 hill layers following the camera (%s)' % (r4['drains'], r4['hillFollow']))
        check(r4['bloomSupported'] and r4['bloomBuilt'] and r4['bloomOn'] and r4['bloomStrength'] > 0.1, 'quarter-res bloom pass active on half-float HDR target (strength %.2f, threshold %.2f)' % (r4['bloomStrength'], r4['bloomThreshold']))
        check('saturate' in r4['grade'] and r4['halo'], 'per-phase canvas colour grade (%s) + sun halo sprite' % r4['grade'])
        check(r4['carParts'] <= 70 and r4['trafficHandles'] == 32 and r4['roadFogFar'] >= 800, 'SUV detail parts merged (%d car meshes), 32 traffic door handles, day fog far %.0f m' % (r4['carParts'], r4['roadFogFar']))
        # cockpit layout + elements (day)
        await pg.evaluate("OD.setView(2)"); await pg.wait_for_timeout(1300)
        ck = await pg.evaluate("(function(){var r=function(s){var b=document.querySelector(s).getBoundingClientRect(); return {t:Math.round(b.top),bo:Math.round(b.bottom),l:Math.round(b.left),r:Math.round(b.right)};}; var els={cluster:r('.cluster'), nav:r('.navScreen'), wheel:r('.wheelWrap'), mirror:r('.mirrorFrame')}; var W=innerWidth,H=innerHeight; var band={t:Math.round(H*0.32),b:Math.round(H*0.58),l:Math.round(W*0.25),r:Math.round(W*0.75)}; function hit(a,b){return !(a.r<b.l||a.l>b.r||a.bo<b.t||a.t>b.b);} var blocked=[]; for(var k in els){ if(hit(els[k],band)) blocked.push(k); if(k!=='mirror' && els[k].t < Math.round(H*0.6)) blocked.push(k+'-high'); } return {blocked:blocked, paths:document.querySelectorAll('.clSvg path, .clSvg line').length, hvac:(document.querySelector('.navHvac')||{}).textContent||'', wheel:document.querySelector('.wheelSvg').style.transform, cluster:els.cluster, nav:els.nav, wheelR:els.wheel, mirror:els.mirror};})()")
        check(len(ck['blocked']) == 0 and ck['cluster']['t'] >= 720 * 0.6 and ck['nav']['t'] >= 720 * 0.6, 'cockpit 1280x720: dash pieces sit below the road band (cluster top %d, nav top %d, wheel top %d, mirror bottom %d; blocked %s)' % (ck['cluster']['t'], ck['nav']['t'], ck['wheelR']['t'], ck['mirror']['bo'], ck['blocked']))
        check(ck['paths'] >= 20 and 'AC' in ck['hvac'] and 'rotate' in ck['wheel'], 'cockpit details: cluster dials + ticks (%d svg paths/lines), nav climate strip, steering wheel rotation' % ck['paths'])
        await pg.evaluate("OD.S.car.v = 14;"); await pg.wait_for_timeout(700)
        spdd = await pg.evaluate("document.getElementById('clSpd').getAttribute('stroke-dasharray')")
        await pg.evaluate("OD.S.car.v = 0;"); await pg.wait_for_timeout(400)
        check(float(str(spdd).split()[0] or 0) > 10, 'speed dial arc fills with speed (dasharray %s)' % spdd)
        # sound toggle button
        await pg.evaluate("document.getElementById('btn-sound').click()"); await pg.wait_for_timeout(300)
        snd = await pg.evaluate("({s:OD.S.sound, ls:localStorage.getItem('onyang3d_sound'), t:document.getElementById('btn-sound').textContent, night:document.getElementById('btn-night').textContent})")
        check(snd['s'] is False and snd['ls'] == '0' and '꺼짐' in snd['t'], 'sound toggle button mutes engine audio (%s)' % snd)
        await pg.evaluate("document.getElementById('btn-sound').click()"); await pg.wait_for_timeout(300)
        check(await pg.evaluate("OD.S.sound") is True, 'sound toggle button back on')
        await pg.evaluate("OD.setView(1)"); await pg.wait_for_timeout(500)

        print('== round 6: real road data in the browser ==')
        await pg.evaluate("OD.startGame('free'); OD.setTimePhase(0);")
        await pg.wait_for_timeout(600)
        r6 = await pg.evaluate("OD.r6Info()")
        check(r6['tunnels'] == 4 and r6['tunnelCeilY'] and 4.0 < r6['tunnelCeilY'][0] < 5.2 and r6['tunnelLights'] >= 20, 'four tunnels built with ceiling slab at %.2f m and %d ceiling lights' % (r6['tunnelCeilY'][0] if r6['tunnelCeilY'] else 0, r6['tunnelLights']))
        check(len(r6['roundabouts']) == 2 and r6['roundabouts'][0]['ri'] < r6['roundabouts'][0]['rc'] < r6['roundabouts'][0]['ro'], 'two roundabout islands built (ri %.1f < rc %.1f < ro %.1f)' % (r6['roundabouts'][0]['ri'], r6['roundabouts'][0]['rc'], r6['roundabouts'][0]['ro']))
        check(r6['laneArrows'] >= 12 and r6['crossingLines'] >= 100 and r6['crossingBars'] >= 800, 'lane arrows %d, zebra from %d real crossing lines (%d bars)' % (r6['laneArrows'], r6['crossingLines'], r6['crossingBars']))
        check(r6['parkingStalls'] >= 300 and r6['signOneWay'] >= 20 and r6['signNoEntry'] >= 20 and r6['signYield'] >= 6 and r6['signRoundabout'] >= 6, 'parking stall dividers %d; one-way %d / no-entry %d / yield %d / roundabout %d signs' % (r6['parkingStalls'], r6['signOneWay'], r6['signNoEntry'], r6['signYield'], r6['signRoundabout']))
        check(r6['signalHead'] and r6['signalLamps'] >= 400, 'signal lamp heads are dynamic (%d lamps)' % r6['signalLamps'])
        upd0 = r6['signalDynUpdates']
        await pg.evaluate("OD.S.t += 13;")
        try:
            await pg.wait_for_function("OD.r6Info().signalDynUpdates > %d" % upd0, timeout=7000)
        except Exception:
            pass
        upd1 = await pg.evaluate("OD.r6Info().signalDynUpdates")
        check(upd1 > upd0, 'signal lamps re-colour with the shared cycle (%d -> %d updates)' % (upd0, upd1))
        md = json.loads(await pg.evaluate("JSON.stringify(OD.mapDataInfo())"))
        check(md['blds'] == 3492 and md['areas'] >= 100 and md['segs'] > 5000 and md['named'] > 200, 'map layers: %d buildings, %d areas, %d segments (%d named)' % (md['blds'], md['areas'], md['segs'], md['named']))
        await pg.evaluate("OD.setView(2); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.forceMapRedraw();")
        await pg.wait_for_timeout(1500)
        d0 = await pg.evaluate("OD.r6Info()")
        mi0 = d0['miniDraws']; nv0 = d0['navDraws']
        await pg.wait_for_timeout(900)
        d1 = await pg.evaluate("OD.r6Info()")
        check(mi0 >= 1 and nv0 >= 1 and d1['miniDraws'] == mi0 and d1['navDraws'] == nv0, 'minimap/nav redraw once, then stay cached while standing still (mini %d, nav %d)' % (mi0, nv0))
        # (software WebGL runs the sim clock very slowly, so move the car directly to trigger the redraw)
        await pg.evaluate("OD.moveCar(646.5, -315.8, 1.84);")
        await pg.wait_for_timeout(1400)
        d2 = await pg.evaluate("OD.r6Info()")
        check(d2['miniDraws'] > mi0 and d2['navDraws'] > nv0 and d2['mapInfo'] and d2['mapInfo']['blds'] == 3492 and d2['mapInfo']['labels'] >= 1, 'minimap/nav redraw after the car moves, with buildings + road labels (mini +%d, nav +%d, %s)' % (d2['miniDraws'] - mi0, d2['navDraws'] - nv0, d2['mapInfo']))
        lim = await pg.evaluate("({lim: OD.S.car.limit, txt: (document.querySelector('.speedLim')||{}).textContent||'', cl: (document.querySelector('#clLimit')||{}).textContent||''})")
        check(lim['lim'] == 50 and '50' in lim['txt'] and '50' in lim['cl'], 'speed-limit readout beside the speedometer and in the cluster (%s / %s)' % (lim['txt'], lim['cl']))
        await pg.evaluate("OD.setView(1);")
        await pg.wait_for_timeout(400)
        print('== round 7: polish ==')
        await pg.wait_for_timeout(500)
        r7 = await pg.evaluate("OD.r7Info()")
        check(r7['cloudSpriteW'] == 448 and r7['bgRot'] and r7['cloudDrift'] > 0, 'round 7: painterly 448x224 cloud sprites + slow sky drift (rotation %.4f)' % r7['cloudDrift'])
        check(r7['wireSubSegs'] == 8 and 0.3 <= r7['wireOpacity'] <= 0.65, 'round 7: 8-step catenary wires, lighter grey (%d sub-segments, opacity %.2f)' % (r7['wireSubSegs'], r7['wireOpacity']))
        check(r7['poleTransformers'] >= 50 and r7['poleInsulators'] >= 2000 and r7['poleMain'] >= 300, 'round 7: pole cross-arms with %d insulators, %d cylindrical transformers on %d main-road poles' % (r7['poleInsulators'], r7['poleTransformers'], r7['poleMain']))
        check(r7['wallConcWalls'] >= 1000 and r7['wallBrickWalls'] >= 200 and r7['aoWallVerts'] >= 10000 and r7['aoBldVerts'] >= 5000 and r7['aoPropVerts'] >= 60, 'round 7: textured walls (concrete %d quads, brick %d quads), ground-contact AO (wall %d, building %d, props %d verts)' % (r7['wallConcWalls'], r7['wallBrickWalls'], r7['aoWallVerts'], r7['aoBldVerts'], r7['aoPropVerts']))
        check(r7['shelters'] >= 8 and r7['plazaBollards'] >= 10 and r7['plazaBikes'] >= 4 and r7['plazaTactile'] >= 5 and r7['bayMarks'] >= 2 and r7['shelterGlass'] and r7['routeBoard'], 'round 7: station plaza life — %d bus shelters (glass+route board), %d bollards, %d bikes, %d tactile quads, %d bay marks' % (r7['shelters'], r7['plazaBollards'], r7['plazaBikes'], r7['plazaTactile'], r7['bayMarks']))
        check(r7['pedLamps'] >= 400 and r7['pedHeadMesh'] and r7['signalHeadY'] and r7['signalHeadY'][0] > 5.0, 'round 7: pedestrian signal heads (%d lamps, own mesh) leave vehicle heads at arm height %s' % (r7['pedLamps'], r7['signalHeadY']))
        check(r7['tunnelCeilEmissive'] == 0x414a4e and r7['tunnelCeilIntensity'] >= 0.5 and r7['clockDom'] and len(r7['clockDom']) == 5 and r7['clockDom'][2] == ':', 'round 7: neutral tunnel ceiling emissive 0x%06x + dashboard clock shows %s' % (r7['tunnelCeilEmissive'], r7['clockDom']))
        pedchk_js = "(function(){ var w=OD.W3, pl=w.pedLamps, arr=w.pedHead.geometry.attributes.color.array, ok=0, bad=0; for (var k=0;k<pl.length;k+=2){ var L=pl[k], G=pl[k+1], st=w.signalStates[L.p]; var red=arr[L.v0*3], green=arr[G.v0*3+1]; var eR=(st!==2)?w.sigOn[0][0]:w.sigOff[0][0]; var eG=(st===2)?w.sigOn[2][1]:w.sigOff[2][1]; if(Math.abs(red-eR)<1e-3 && Math.abs(green-eG)<1e-3) ok++; else bad++; } return {ok:ok,bad:bad}; })()"
        p1 = await pg.evaluate(pedchk_js)
        await pg.evaluate("OD.S.t += 13;")
        try:
            await pg.wait_for_function("OD.r6Info().signalDynUpdates > %d" % upd1, timeout=7000)
        except Exception:
            pass
        p2 = await pg.evaluate(pedchk_js)
        check(p1['bad'] == 0 and p2['bad'] == 0 and p1['ok'] >= 100, 'round 7: pedestrian red/green lamps lit inversely to the vehicle phase (%d poles ok, 0 bad, re-checked after cycle flip)' % p1['ok'])
        await pg.evaluate("OD.setTimePhase(1);")
        await pg.wait_for_timeout(900)
        r7d = await pg.evaluate("OD.r7Info()")
        clock_dusk_ok = r7d['clock'][:2] in ('18', '19', '20') and r7d['shopEmissive'] == 0xffb066 and r7d['shopIntensity'] >= 0.5
        await pg.evaluate("OD.setTimePhase(2);")
        await pg.wait_for_timeout(900)
        r7n = await pg.evaluate("OD.r7Info()")
        clock_night_ok = r7n['clock'][:2] in ('21', '22', '23') and r7n['shopEmissive'] == 0xffffff
        await pg.evaluate("OD.setTimePhase(0);")
        await pg.wait_for_timeout(700)
        r7day = await pg.evaluate("OD.r7Info()")
        check(clock_dusk_ok and clock_night_ok and r7day['clock'][:2] in ('08', '09', '10', '11', '12', '13', '14', '15', '16', '17') and r7day['shopIntensity'] == 0,
              'round 7: clock follows the phase (dusk %s, night %s, day %s) and dusk shopfront glow is warm 0x%06x at %.2f' % (r7d['clock'], r7n['clock'], r7day['clock'], r7d['shopEmissive'], r7d['shopIntensity']))
        await pg.evaluate("OD.setView(2);")
        try:
            await pg.wait_for_function("!document.getElementById('cockpit').classList.contains('hidden')", timeout=5000)
        except Exception:
            pass
        await pg.wait_for_timeout(500)
        cd = await pg.evaluate("({t:(document.getElementById('navClock')||{}).textContent||'', hvac:(document.querySelector('.navHvac')||{}).textContent||''})")
        check(len(cd['t']) == 5 and cd['t'][2] == ':' and cd['t'] in cd['hvac'] and 'AC' in cd['hvac'], 'round 7: cockpit dash clock DOM shows %s (nav strip "%s")' % (cd['t'], cd['hvac']))
        print('== round 8: SUV realism + steering / wheel sync ==')
        await pg.evaluate("OD.startGame('free'); OD.setTimePhase(0); OD.setView(2); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.S.camYaw=1.84; OD.keys={}; OD.setKey('ArrowUp', false);")
        await pg.wait_for_timeout(700)
        s8 = json.loads(await pg.evaluate("(function(){ var A=OD.A3, m=A.carMats, body=A.bodyG; var b=body?body.children.length:0; return JSON.stringify({paintPhys: !!(m.body && m.body.isMeshPhysicalMaterial && m.body.clearcoat===1), glassPhys: !!(m.glass && m.glass.isMeshPhysicalMaterial), brakeMat: !!m.brake, brakeEm: m.brake?m.brake.emissiveIntensity:0, tailEm: m.tail?m.tail.emissiveIntensity:0, bodyKids: b, grille: !!m.body && b>0, parts: OD.r4Info().carParts}); })()"))
        check(s8['paintPhys'] and s8['glassPhys'] and s8['brakeMat'] and 6 <= s8['bodyKids'] <= 22 and s8['parts'] <= 70,
              'round 8: PBR pearl-white clearcoat paint + clearcoat tinted glass, body merged by material (%d body meshes, %d car parts)' % (s8['bodyKids'], s8['parts']))
        check(s8['brakeEm'] > 1.0 and s8['tailEm'] > 0.4, 'round 8: stopped -> brake lamps glow (brake %.2f, tail %.2f)' % (s8['brakeEm'], s8['tailEm']))
        # ---- RIGHT turn: steering wheel clockwise (+deg), front wheels right (pivot.rotation.y < 0), heading increases ----
        await pg.evaluate("OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.S.camYaw=1.84; OD.setKey('ArrowUp', true); for (var _r8a=0;_r8a<120;_r8a++) OD.step(1/60); OD.setKey('ArrowRight', true); for (var _r8b=0;_r8b<40;_r8b++) OD.step(1/60);")
        await pg.wait_for_timeout(1300)
        R8_READ = "(function(){ var c=OD.S.car, A=OD.A3; var tr=document.querySelector('.wheelSvg').style.transform||''; var m=tr.match(/-?[0-9]+(?:[.][0-9]+)?/); return JSON.stringify({steer:c.steer, deg: m?parseFloat(m[0]):null, wheelY:A.wheels[0].pivot.rotation.y, wheelYL: A.wheels[1].pivot.rotation.y, a:c.a, yaw:c.yawRate||0, camLag:c.a-OD.S.camYaw, brakeEm: A.carMats.brake?A.carMats.brake.emissiveIntensity:9}); })()"
        rt8 = json.loads(await pg.evaluate(R8_READ))
        check(rt8['steer'] > 0.03 and rt8['deg'] is not None and rt8['deg'] > 20 and rt8['wheelY'] < -0.03 and rt8['wheelYL'] < -0.03 and rt8['yaw'] > 0.05 and rt8['a'] > 1.84 + 0.02 and rt8['camLag'] > 0.01 and rt8['brakeEm'] < 0.5,
              'round 8 RIGHT: steer %.3f, steering wheel %s deg (clockwise), front wheels rot.y %.3f, yaw %.3f, heading +%.3f, camera lags +%.3f rad, brake off (%.2f)' % (rt8['steer'], rt8['deg'], rt8['wheelY'], rt8['yaw'], rt8['a'] - 1.84, rt8['camLag'], rt8['brakeEm']))
        await pg.screenshot(path=os.path.join(ROOT, 'shots', 'r8_cockpit_turn_right.png'))
        # ---- LEFT turn: steering wheel counter-clockwise (-deg), front wheels left (pivot.rotation.y > 0), heading decreases ----
        await pg.evaluate("OD.setKey('ArrowRight', false); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0; OD.S.camYaw=1.84; OD.setKey('ArrowUp', true); for (var _r8c=0;_r8c<120;_r8c++) OD.step(1/60); OD.setKey('ArrowLeft', true); for (var _r8d=0;_r8d<40;_r8d++) OD.step(1/60);")
        await pg.wait_for_timeout(1300)
        lt8 = json.loads(await pg.evaluate(R8_READ))
        check(lt8['steer'] < -0.03 and lt8['deg'] is not None and lt8['deg'] < -20 and lt8['wheelY'] > 0.03 and lt8['wheelYL'] > 0.03 and lt8['yaw'] < -0.05 and lt8['a'] < 1.84 - 0.02 and lt8['camLag'] < -0.01,
              'round 8 LEFT: steer %.3f, steering wheel %s deg (counter-clockwise), front wheels rot.y %.3f, yaw %.3f, heading %.3f, camera lags %.3f rad' % (lt8['steer'], lt8['deg'], lt8['wheelY'], lt8['yaw'], lt8['a'] - 1.84, lt8['camLag']))
        await pg.screenshot(path=os.path.join(ROOT, 'shots', 'r8_cockpit_turn_left.png'))
        # ---- RELEASE: steering wheel, front wheels, yaw and camera lag all settle back to ~0 together ----
        await pg.evaluate("OD.setKey('ArrowLeft', false); OD.setKey('ArrowUp', false); for (var _r8e=0;_r8e<120;_r8e++) OD.step(1/60);")
        await pg.wait_for_timeout(1100)
        rl8 = json.loads(await pg.evaluate(R8_READ))
        check(abs(rl8['steer']) < 0.004 and rl8['deg'] is not None and abs(rl8['deg']) < 2 and abs(rl8['wheelY']) < 0.004 and abs(rl8['yaw']) < 0.02 and abs(rl8['camLag']) < 0.02,
              'round 8 RELEASE: steer %.4f, wheel %s deg, front wheel rot.y %.4f, yaw %.4f, camera lag %.4f (all back to centre together)' % (rl8['steer'], rl8['deg'], rl8['wheelY'], rl8['yaw'], rl8['camLag']))
        await pg.evaluate("OD.setView(1); OD.setTimePhase(0);")
        await pg.wait_for_timeout(400)
        print('== mission ==')
        await pg.evaluate("OD.togglePause();"); await pg.wait_for_timeout(200)
        await pg.evaluate("document.getElementById('btn-quit').click()"); await pg.wait_for_timeout(500)
        check(await pg.evaluate("OD.S.state") == 'start', 'pause -> 처음 화면으로 returns to start')
        await pg.evaluate("document.getElementById('btn-mission').click()"); await pg.wait_for_timeout(1600)
        ms = await pg.evaluate("({mode:OD.S.mode, state:OD.S.state, n:OD.S.mission && OD.S.mission.targets.length, panel:!document.querySelector('.missionPanel').classList.contains('hidden'), title:document.querySelector('.misTitle').textContent})")
        check(ms['mode'] == 'mission' and ms['state'] == 'drive' and ms['n'] == 5 and ms['panel'], '배달 미션 button starts a 5-stop mission with HUD panel (%s)' % ms['title'])
        tgt = await pg.evaluate("JSON.stringify(OD.S.mission.targets[0])"); tgt = json.loads(tgt)
        await pg.evaluate("OD.moveCar(%r,%r)" % (tgt['x'], tgt['y']))
        await pg.wait_for_timeout(1600)
        m1 = await pg.evaluate("({idx:OD.S.mission.idx, score:OD.S.score, notice:OD.S.notice})")
        check(m1['idx'] == 1 and m1['score'] >= 100, 'driving to the first target completes the leg (+%d points)' % m1['score'])
        for k in range(1, 5):
            tg = json.loads(await pg.evaluate("JSON.stringify(OD.S.mission.targets[%d])" % k))
            await pg.evaluate("OD.moveCar(%r,%r)" % (tg['x'], tg['y']))
            await pg.wait_for_timeout(1500)
        rs = await pg.evaluate("({state:OD.S.state, score:OD.S.score, best:OD.S.best, resVisible:!document.getElementById('result').classList.contains('hidden'), sub:document.getElementById('res-sub').textContent, saved:localStorage.getItem('onyang_best')})")
        check(rs['state'] == 'result' and rs['resVisible'] and rs['score'] >= 500 and rs['saved'] == str(rs['score']), 'mission finishes in result screen, best saved (%s pts, "%s")' % (rs['score'], rs['sub']))
        await pg.evaluate("document.getElementById('btn-free2').click()"); await pg.wait_for_timeout(600)
        check(await pg.evaluate("OD.S.state") == 'drive' and await pg.evaluate("OD.S.mode") == 'free', 'result -> 자유 주행으로 works')
        # reload: record persists
        await pg.reload(); await pg.wait_for_timeout(4500)
        best_after = await pg.evaluate("OD.S.best")
        best_line = await pg.evaluate("document.getElementById('best-line').textContent")
        check(best_after == rs['score'] and str(rs['score']) in best_line, 'after reload the record persists (best %s, line "%s")' % (best_after, best_line))
        print('desktop errors:', len(errs), errs[:2], 'console errors:', len(cons), cons[:2])
        check(len(errs) == 0 and len(cons) == 0, 'still 0 page/console errors after full session (%s %s)' % (errs[:1], cons[:1]))
        await ctx.close()   # free the desktop WebGL context before the phone contexts (software GL memory)
        await ctx.close()

        print('== phone 390x844 (touch) ==')
        ctxp = await b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, device_scale_factor=1)
        pgp = await ctxp.new_page()
        perrs = []
        pgp.on("pageerror", lambda e: perrs.append(str(e)[:200]))
        pgp.on("console", lambda m: perrs.append(m.text[:200]) if m.type == "error" else None)
        await pgp.goto(url); await pgp.wait_for_timeout(4500)
        await pgp.tap("#btn-free"); await pgp.wait_for_timeout(700)
        touch = await pgp.evaluate("({touch:OD.S.touch, n:OD.S.touchBtns.length, btns:OD.S.touchBtns.map(function(b){return {c:b.code,x:Math.round(b.x),y:Math.round(b.y),r:b.r};})})")
        check(touch['touch'] and touch['n'] == 6, 'phone shows 6 touch buttons: %s' % [(x['c'], x['x'], x['y']) for x in touch['btns']])
        # buttons do not cover the centre road region (x 110..280, y 250..620) nor the cockpit cluster/nav
        over_centre = [x for x in touch['btns'] if abs(x['x'] - 195) < x['r'] + 60 and 300 < x['y'] < 640]
        check(len(over_centre) == 0, 'touch buttons keep clear of the centre of the screen (%s)' % over_centre)
        upbtn = pgp.locator(".tbtn[data-code='ArrowUp']")
        box = await upbtn.bounding_box()
        await pgp.touchscreen.tap(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2) if False else None
        await pgp.dispatch_event(".tbtn[data-code='ArrowUp']", "pointerdown", {"pointerId": 11, "pointerType": "touch", "isPrimary": True})
        await pgp.wait_for_timeout(2500)
        ku = await pgp.evaluate("({up:!!OD.S.keys.ArrowUp, v:OD.S.car.v})")
        await pgp.dispatch_event(".tbtn[data-code='ArrowUp']", "pointerup", {"pointerId": 11, "pointerType": "touch", "isPrimary": True})
        await pgp.wait_for_timeout(200)
        check(ku['up'] and ku['v'] > 1.0, 'holding the ▲ touch button accelerates (%.2f m/s)' % ku['v'])
        check(await pgp.evaluate("OD.S.keys.ArrowUp") is False, 'releasing the touch button stops accelerating')
        # cockpit on portrait: cluster & nav above the touch row, minimap hidden
        await pgp.evaluate("OD.setView(2)")
        try: await pgp.wait_for_function("!document.getElementById('cockpit').classList.contains('hidden')", timeout=5000)
        except Exception: pass
        await pgp.wait_for_timeout(400)
        lay = await pgp.evaluate("(function(){ var r=function(id){var e=document.querySelector(id); var b=e.getBoundingClientRect(); return {t:Math.round(b.top),b:Math.round(b.bottom),l:Math.round(b.left),r:Math.round(b.right), vis:getComputedStyle(e).display!=='none'};}; return {cluster:r('.cluster'), nav:r('.navScreen'), mirror:r('.mirrorFrame'), mini:r('.miniWrap'), tbtns:OD.S.touchBtns.map(function(x){return {c:x.code,x:Math.round(x.x),y:Math.round(x.y),r:x.r};})};})()")
        btn_top = min(x['y'] - x['r'] for x in lay['tbtns'] if x['c'] != 'Pause')
        ok_overlap = lay['cluster']['b'] <= btn_top + 2 and lay['nav']['b'] <= btn_top + 2 and lay['mini']['vis'] is False and lay['mirror']['vis']
        check(ok_overlap, 'portrait cockpit: cluster/nav sit above the touch row (buttons top y=%d, cluster bottom %d, nav bottom %d), mirror visible, minimap hidden' % (btn_top, lay['cluster']['b'], lay['nav']['b']))
        check(len(perrs) == 0, 'phone 390x844: page/console errors %d' % len(perrs))
        await ctxp.close()

        print('== phone 844x390 (touch landscape) ==')
        ctxl = await b.new_context(viewport={"width": 844, "height": 390}, has_touch=True, is_mobile=True, device_scale_factor=1)
        pgl = await ctxl.new_page()
        ler = []
        pgl.on("pageerror", lambda e: ler.append(str(e)[:200]))
        pgl.on("console", lambda m: ler.append(m.text[:200]) if m.type == "error" else None)
        await pgl.goto(url); await pgl.wait_for_timeout(4500)
        await pgl.tap("#btn-free"); await pgl.wait_for_timeout(800)
        ll = await pgl.evaluate("(function(){ var sb=document.querySelector('.speedBox').getBoundingClientRect(); return {btns:OD.S.touchBtns.map(function(b){return {c:b.code,x:Math.round(b.x),y:Math.round(b.y),r:b.r};}), speed:{t:Math.round(sb.top),b:Math.round(sb.bottom),l:Math.round(sb.left),r:Math.round(sb.right)}, stats:OD.stats()};})()")
        centre = [x for x in ll['btns'] if 240 < x['x'] < 604 and x['y'] > 220]
        check(len(centre) == 0, '844x390: touch buttons stay in the lower corners, clear of the road centre (%s)' % centre)
        sb = ll['speed']
        hit = [x for x in ll['btns'] if not (sb['r'] < x['x'] - x['r'] or sb['l'] > x['x'] + x['r'] or sb['b'] < x['y'] - x['r'] or sb['t'] > x['y'] + x['r'])]
        check(len(hit) == 0, '844x390: speed panel does not overlap touch buttons (speed box t%d b%d l%d r%d)' % (sb['t'], sb['b'], sb['l'], sb['r']))
        await pgl.evaluate("OD.setView(2)")
        try: await pgl.wait_for_function("!document.getElementById('cockpit').classList.contains('hidden')", timeout=5000)
        except Exception: pass
        await pgl.wait_for_timeout(400)
        lc = await pgl.evaluate("(function(){var r=function(s){var b=document.querySelector(s).getBoundingClientRect();return {t:b.top,b:b.bottom,l:b.left,r:b.right};}; var els=[r('.cluster'), r('.navScreen')]; var bad=[]; OD.S.touchBtns.forEach(function(bt){ els.forEach(function(e,i){ if(!(e.r < bt.x-bt.r || e.l > bt.x+bt.r || e.b < bt.y-bt.r || e.t > bt.y+bt.r)) bad.push([bt.code,i]); }); }); return {bad:bad, wheelShown:getComputedStyle(document.querySelector('.wheelWrap')).display!=='none', cluster:els[0], nav:els[1]};})()")
        check(len(lc['bad']) == 0 and not lc['wheelShown'], '844x390 cockpit: cluster/nav clear of the 6 touch buttons, wheel hidden (bad %s)' % lc['bad'])
        check(len(ler) == 0, 'phone 844x390: page/console errors %d %s' % (len(ler), ler[:2]))
        await ctxl.close()
        await b.close()

    fails = [m for ok, m in results if not ok]
    print()
    if fails:
        print('FAILED %d:' % len(fails))
        for f in fails: print('  -', f)
        sys.exit(1)
    print('BROWSER VERIFICATION PASSED (%d checks)' % len(results))

asyncio.run(main())
