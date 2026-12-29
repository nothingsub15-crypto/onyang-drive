#!/usr/bin/env python3
"""Round 6 real-driving verification (key input via OD.setKey + OD.step) in headless Chrome.
Checks: player laps the primary roundabout on the ring without collision, drives through Namsan tunnel end to end,
enters a one-way street (and gets the wrong-way notice when going against it), AI cars stop on red and only drive
allowed one-way directions. Saves cut screenshots to shots/r6_drive_*.png and prints state values.
Usage: python3 tools/r6_drive.py [--file onyang-drive-3d.html]"""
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
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)[:300]))
        pg.on("console", lambda m: errs.append("console " + m.text[:200]) if m.type == "error" else None)
        await pg.goto(url)
        await pg.wait_for_timeout(4000)
        await pg.evaluate("localStorage.clear()")
        await pg.reload()
        await pg.wait_for_timeout(4000)

        # ---------- 1. roundabout lap with key steering ----------
        print("== roundabout lap (key input) ==")
        js_rb = """(function(){
          OD.startGame('free'); OD.setTimePhase(0); OD.setView(1);
          var rb = OD.M.roundabouts[0];
          OD.placeCar(rb.x + rb.rc, rb.y, 0); OD.S.car.v = 0;
          OD.setKey('ArrowUp', true);
          var off = 0, n = 0, lap = 0, minR = 1e9, maxR = -1e9, prevAng = 0, turnAcc = 0, lastA = OD.S.car.a, maxV = 0;
          var coll = 0, minV = 1e9, stopped = 0;
          for (var i = 0; i < 60 * 26; i++) {
            var c = OD.S.car;
            var ang = Math.atan2(c.y - rb.y, c.x - rb.x);
            var dAng = ang - prevAng; while (dAng > Math.PI) dAng -= 6.2831853; while (dAng < -Math.PI) dAng += 6.2831853;
            if (i > 0) turnAcc += dAng;
            prevAng = ang;
            var target = -ang;                        // counter-clockwise tangent (right-hand traffic in KR)
            var err = target - c.a; while (err > Math.PI) err -= 6.2831853; while (err < -Math.PI) err += 6.2831853;
            OD.setKey('ArrowRight', err > 0.025); OD.setKey('ArrowLeft', err < -0.025);
            OD.setKey('ArrowUp', Math.abs(c.v) < 5.2);
            OD.step(1 / 60);
            n++;
            var r = Math.hypot(c.x - rb.x, c.y - rb.y);
            if (r < minR) minR = r; if (r > maxR) maxR = r;
            if (!c.onRoad) off++;
            if (Math.abs(c.v) > maxV) maxV = Math.abs(c.v);
            if (Math.abs(c.v) < 0.2) stopped++;
          }
          OD.setKey('ArrowUp', false); OD.setKey('ArrowLeft', false); OD.setKey('ArrowRight', false);
          return JSON.stringify({ frames: n, offRoad: off, laps: turnAcc / 6.2831853, minR: +minR.toFixed(2), maxR: +maxR.toFixed(2), rc: rb.rc, maxKmh: Math.round(maxV * 3.6), stopped: stopped, x: +OD.S.car.x.toFixed(1), y: +OD.S.car.y.toFixed(1) });
        })()"""
        rr = json.loads(await pg.evaluate(js_rb))
        print("   ", rr)
        check(rr["laps"] >= 1.0, "player laps the primary roundabout on the ring by key input (%.2f laps, 26 s)" % rr["laps"])
        check(rr["offRoad"] <= 5, "car stays on the ring carriageway during the lap (%d off-road frames of %d)" % (rr["offRoad"], rr["frames"]))
        check(rr["minR"] >= rr["rc"] - 5.0 and rr["maxR"] <= rr["rc"] + 5.0, "car keeps to the ring band (radius %.1f..%.1f around rc %.1f)" % (rr["minR"], rr["maxR"], rr["rc"]))
        check(rr["stopped"] <= 5, "no collision stop while lapping (%d near-stop frames, max %.0f km/h)" % (rr["stopped"], rr["maxKmh"]))
        await pg.wait_for_timeout(900)
        await pg.screenshot(path=os.path.join(ROOT, "shots", "r6_drive_roundabout.png"))
        # second roundabout (secondary): short drive on its ring
        js_rb2 = """(function(){
          OD.startGame('free'); OD.setView(1);
          var rb = OD.M.roundabouts[1];
          OD.placeCar(rb.x + rb.rc, rb.y, 0); OD.S.car.v = 0;
          OD.setKey('ArrowUp', true);
          var off = 0, turn = 0, prev = Math.atan2(OD.S.car.y - rb.y, OD.S.car.x - rb.x), minR = 1e9, maxR = -1e9;
          for (var i = 0; i < 60 * 22; i++) {
            var c = OD.S.car, ang = Math.atan2(c.y - rb.y, c.x - rb.x);
            var da = ang - prev; while (da > Math.PI) da -= 6.2831853; while (da < -Math.PI) da += 6.2831853;
            if (i > 0) turn += da; prev = ang;
            var err = (-ang) - c.a; while (err > Math.PI) err -= 6.2831853; while (err < -Math.PI) err += 6.2831853;
            OD.setKey('ArrowRight', err > 0.025); OD.setKey('ArrowLeft', err < -0.025);
            OD.setKey('ArrowUp', Math.abs(c.v) < 5.3);
            OD.step(1 / 60);
            var r = Math.hypot(c.x - rb.x, c.y - rb.y); if (r < minR) minR = r; if (r > maxR) maxR = r;
            if (!c.onRoad) off++;
          }
          OD.setKey('ArrowUp', false); OD.setKey('ArrowLeft', false); OD.setKey('ArrowRight', false);
          return JSON.stringify({ offRoad: off, laps: +(turn / 6.2831853).toFixed(2), minR: +minR.toFixed(2), maxR: +maxR.toFixed(2), rc: rb.rc });
        })()"""
        rr2 = json.loads(await pg.evaluate(js_rb2))
        print("   ", rr2)
        check(rr2["laps"] >= 0.8 and rr2["offRoad"] <= 4, "player laps the secondary roundabout (%.2f laps, %d off-road frames, radius %.1f..%.1f)" % (rr2["laps"], rr2["offRoad"], rr2["minR"], rr2["maxR"]))

        # ---------- 2. Namsan tunnel traverse (key input, autopilot steering to the next centreline point) ----------
        print("== Namsan tunnel traverse (key input) ==")
        js_tun = """(function(){
          OD.startGame('free'); OD.setTimePhase(0); OD.setView(0);
          var ri = -1; for (var i = 0; i < OD.M.roads.length; i++) { if (OD.M.roads[i].tn && OD.M.roads[i].n === '남산터널') ri = i; }
          var r = OD.M.roads[ri], p = r.p, n = p.length >> 1;
          var st = OD.W3 && 0; // (no world access needed in headless)
          OD.placeCar(p[0], p[1], Math.atan2(p[2] - p[0], p[3] - p[1])); OD.S.car.v = 0;
          OD.setKey('ArrowUp', true);
          var off = 0, minV = 1e9, maxV = 0, onTun = 0, done = -1, frames = 0;
          for (var f = 0; f < 60 * 30; f++) {
            var c = OD.S.car;
            // nearest point on the tunnel centreline, then aim 12 m ahead along it
            var bd = 1e9, bi = 0, bt = 0;
            for (var j = 0; j < n - 1; j++) {
              var x1 = p[2*j], y1 = p[2*j+1], x2 = p[2*j+2], y2 = p[2*j+3], dx = x2-x1, dy = y2-y1, l2 = dx*dx+dy*dy;
              var t = Math.max(0, Math.min(1, ((c.x-x1)*dx + (c.y-y1)*dy) / l2));
              var d = Math.hypot(c.x - (x1+dx*t), c.y - (y1+dy*t));
              if (d < bd) { bd = d; bi = j; bt = t; }
            }
            var s = bi + bt + 0.55; if (s > n - 1) s = n - 1;
            var j2 = Math.min(n - 2, Math.floor(s)), t2 = s - j2;
            var tx = p[2*j2] + (p[2*j2+2] - p[2*j2]) * t2, ty = p[2*j2+1] + (p[2*j2+3] - p[2*j2+1]) * t2;
            var err = Math.atan2(tx - c.x, ty - c.y) - c.a; while (err > Math.PI) err -= 6.2831853; while (err < -Math.PI) err += 6.2831853;
            OD.setKey('ArrowRight', err > 0.02); OD.setKey('ArrowLeft', err < -0.02);
            OD.step(1 / 60); frames++;
            if (!c.onRoad) off++;
            if (c.road === '남산터널') onTun++;
            var v = Math.abs(c.v); if (v < minV) minV = v; if (v > maxV) maxV = v;
            var de = Math.hypot(c.x - p[2*(n-1)], c.y - p[2*(n-1)+1]);
            if (de < 6 && done < 0) { done = frames / 60; break; }
          }
          OD.setKey('ArrowUp', false); OD.setKey('ArrowLeft', false); OD.setKey('ArrowRight', false);
          return JSON.stringify({ ri: ri, endDist: +Math.hypot(OD.S.car.x - p[2*(n-1)], OD.S.car.y - p[2*(n-1)+1]).toFixed(1), doneSec: done, offRoad: off, onTunnelFrames: onTun, frames: frames, maxKmh: Math.round(maxV * 3.6), minKmh: Math.round(minV * 3.6), road: OD.S.car.road, x: +OD.S.car.x.toFixed(1), y: +OD.S.car.y.toFixed(1) });
        })()"""
        rt = json.loads(await pg.evaluate(js_tun))
        print("   ", rt)
        check(rt["ri"] >= 0 and rt["endDist"] <= 6.5, "player drives through Namsan tunnel to the far portal (end distance %.1f m)" % rt["endDist"])
        check(rt["doneSec"] > 0 and rt["offRoad"] == 0 and rt["onTunnelFrames"] > 300, "tunnel road is continuous and on-road the whole way (%.1f s, %d off-road frames, %d frames with road name 남산터널)" % (rt["doneSec"], rt["offRoad"], rt["onTunnelFrames"]))
        # cut screenshot mid-tunnel: drive again and stop halfway
        await pg.evaluate("""(function(){ OD.startGame('free'); OD.setView(1); var r = OD.M.roads[27]; var p = r.p; OD.placeCar(-625.0, -1459.3, -1.666); OD.S.car.v = 0; OD.setKey('ArrowUp', true); for (var i=0;i<70;i++) OD.step(1/60); OD.setKey('ArrowUp', false); })()""")
        await pg.wait_for_timeout(900)
        await pg.screenshot(path=os.path.join(ROOT, "shots", "r6_drive_tunnel.png"))

        # ---------- 3. one-way entry + wrong-way notice ----------
        print("== one-way drive (key input) ==")
        js_ow = """(function(){
          OD.startGame('free'); OD.setView(1);
          var ri = -1; for (var i = 0; i < OD.M.roads.length; i++) { var r = OD.M.roads[i]; if (r.n === '충무로' && r.c === 'primary' && r.o === 1 && r.ln === 2 && r.w === 7.2) { ri = i; break; } }
          var r = OD.M.roads[ri], p = r.p;
          var a = Math.atan2(p[2] - p[0], p[3] - p[1]);
          OD.placeCar(p[0], p[1], a); OD.S.car.v = 0;
          OD.setKey('ArrowUp', true);
          var off = 0; for (var f = 0; f < 150; f++) { OD.step(1/60); if (!OD.S.car.onRoad) off++; }
          OD.setKey('ArrowUp', false);
          var fwd = Math.hypot(OD.S.car.x - p[0], OD.S.car.y - p[1]);
          var gotRoad = OD.S.car.road, lim = OD.S.car.limit;
          // now the wrong way: turn the car around at the same spot and drive 4.5 s
          OD.placeCar(p[0] + (p[2]-p[0]) * 0.15, p[1] + (p[3]-p[1]) * 0.15, a + Math.PI); OD.S.car.v = 0;
          OD.S.wrongT = 0; OD.S.wrongCd = 0; OD.S.notice = ''; OD.S.noticeT = 0;
          OD.setKey('ArrowUp', true);
          var sawNotice = '';
          for (var f2 = 0; f2 < 60 * 5; f2++) { OD.step(1/60); if (OD.S.notice && OD.S.notice.indexOf('일방통행') >= 0) { sawNotice = OD.S.notice; break; } }
          OD.setKey('ArrowUp', false);
          return JSON.stringify({ ri: ri, w: r.w, ln: r.ln, offRoad: off, fwdM: +fwd.toFixed(1), road: gotRoad, limit: lim, wrongNotice: sawNotice, wrongT: +(OD.S.wrongT || 0).toFixed(2) });
        })()"""
        ro = json.loads(await pg.evaluate(js_ow))
        print("   ", ro)
        check(ro["ri"] >= 0 and ro["fwdM"] > 15 and ro["offRoad"] == 0 and ro["road"] == "충무로", "player enters the one-way 충무로 (7.2 m, 2 lanes) and drives %.0f m on it (limit %s)" % (ro["fwdM"], ro["limit"]))
        check("일방통행" in (ro["wrongNotice"] or ""), "wrong-way driving for 3+ s shows the one-way notice (%s)" % ro["wrongNotice"])
        await pg.evaluate("OD.setTimePhase(0); OD.setView(0); OD.placeCar(691.2, -333.8, 1.765); OD.S.car.v = 0;")
        await pg.wait_for_timeout(1000)
        await pg.screenshot(path=os.path.join(ROOT, "shots", "r6_drive_oneway.png"))

        # ---------- 4. AI traffic: signals (red stop / green go) + one-way direction ----------
        print("== AI traffic: signal stop + one-way direction ==")
        js_ai = """(function(){
          OD.startGame('free'); OD.placeCar(-1300.0, -1300.0, 0);   // player parked far from the traffic
          var redHeld = 0, redFrames = 0, redRun = 0, onewayBad = 0, greenFrames = 0, movedOnGreen = 0;
          var prevV = {};
          for (var f = 0; f < 60 * 150; f++) {
            OD.step(1 / 60);
            var tl = OD.trafficList();
            for (var i = 0; i < tl.length; i++) {
              var tc = tl[i];
              if (tc.r.o === 1 && tc.dir !== 1) onewayBad++;
              if (tc.r.o === -1 && tc.dir !== -1) onewayBad++;
              if (tc.sigRed && tc.sigGap <= 1.3 && tc.sigGap >= -0.6) {
                redFrames++;
                if (tc.v < 0.4) redHeld++;
                if (tc.v > 1.5) redRun++;
              }
              if (!tc.sigRed && tc.sigGap >= 0 && tc.sigGap < 14) {
                greenFrames++;
                if (tc.v > 1.5) movedOnGreen++;
              }
              prevV[i] = tc.v;
            }
          }
          return JSON.stringify({ redFrames: redFrames, redHeld: redHeld, redRun: redRun, greenFrames: greenFrames, movedOnGreen: movedOnGreen, onewayBad: onewayBad, cars: OD.trafficList().length });
        })()"""
        ra = json.loads(await pg.evaluate(js_ai))
        print("   ", ra)
        check(ra["redFrames"] > 50 and ra["redHeld"] >= ra["redFrames"] * 0.97 and ra["redRun"] == 0, "AI cars hold at the stop line on red (held %d / %d frames at the line, ran %d)" % (ra["redHeld"], ra["redFrames"], ra["redRun"]))
        check(ra["greenFrames"] > 10 and ra["movedOnGreen"] >= ra["greenFrames"] * 0.5, "AI cars move on green (%d of %d frames passed the line at >1.5 m/s)" % (ra["movedOnGreen"], ra["greenFrames"]))
        check(ra["onewayBad"] == 0, "AI cars only travel in the allowed one-way direction (%d violations)" % ra["onewayBad"])

        # cut: an AI car stopping at a red signal — set game time to a red phase for a signalised crossing, park the player behind the stopped car
        js_shot = """(function(){
          OD.startGame('free'); OD.setTimePhase(0); OD.setView(1);
          // run until some AI car is held at a red line, then place the player 11 m behind it in the same lane
          for (var f = 0; f < 60 * 120; f++) {
            OD.step(1 / 60);
            var tl = OD.trafficList();
            for (var i = 0; i < tl.length; i++) {
              var tc = tl[i];
              if (tc.sigRed && tc.sigGap <= 1.4 && tc.sigGap >= -0.4 && tc.v < 0.2) {
                OD.placeCar(tc.x - Math.sin(tc.a) * 12, tc.y - Math.cos(tc.a) * 12, tc.a); OD.S.car.v = 0; OD.S.camYaw = tc.a;
                return JSON.stringify({ found: true, i: i, x: +tc.x.toFixed(1), y: +tc.y.toFixed(1), a: +tc.a.toFixed(2), gap: +tc.sigGap.toFixed(2), road: tc.r.n, t: +OD.S.t.toFixed(1) });
              }
            }
          }
          return JSON.stringify({ found: false });
        })()"""
        rs = json.loads(await pg.evaluate(js_shot))
        print("   ", rs)
        await pg.wait_for_timeout(700)
        await pg.screenshot(path=os.path.join(ROOT, "shots", "r6_drive_signalstop.png"))
        check(rs.get("found") is True, "found an AI car stopped at a red signal for the cut screenshot (%s)" % rs)

        check(len(errs) == 0, "page/console errors 0 during driving (%s)" % errs[:3])
        await b.close()

    fails = [m for ok, m in results if not ok]
    print()
    if fails:
        print("FAILED %d:" % len(fails))
        for f in fails: print("  -", f)
        sys.exit(1)
    print("R6 DRIVING VERIFICATION PASSED (%d checks)" % len(results))

asyncio.run(main())
