#!/usr/bin/env python3
"""Round 12 QA — final pass over every corner of the map + the 3 visual fixes.

Headless Chrome + SwiftShader WebGL. Everything is driven through the OD API (OD.step / OD.setKey),
so it is deterministic logic + real WebGL frames.

  A. Fix verification  (cockpit mirrors in rain / wet asphalt / cluster clearance)
  B. Map tour          (station, CGV, Chungmu hospital, Gokgyocheon, Geumgok school, Namsan tunnel,
                        roundabout, Chungmu overpass, Bangchuk-ro 54beon-gil hill, downtown streets, map boundary)
  C. 6 proof screenshots -> shots/r12_*.png

Usage: python3 tools/r12_qa.py [--file onyang-drive-3d.html] [--compare-v11]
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

HELPERS = r"""(function(){
  window.__rq = {
    reset: function(car, view, rain, phase){
      OD.setCar(car || 'suv', false); OD.setTimePhase(phase || 0); OD.setRain(!!rain);
      OD.cancelSignals(); OD.cancelCruise();
      OD.startGame('free'); OD.setView(view === undefined ? 1 : view); OD.RND.freeCam = null;
      OD.S.car.v = 0; OD.S.noticeT = 0; OD.S.notice = ''; OD.S.noticeQ = [];
    },
    sample: function(){
      var c = OD.S.car, p = OD.RND.cam.position;
      return { x: c.x, y: c.y, a: c.a, v: c.v, carY: c.carY, ter: OD.ter(c.x, c.y), road: c.road || '', onRoad: !!c.onRoad, onB: !!c.onBridge,
        cam: [p.x, p.y, p.z], notice: OD.S.notice || '',
        nan: !(isFinite(c.x) && isFinite(c.y) && isFinite(c.v) && isFinite(c.a) && isFinite(c.carY) && isFinite(p.x) && isFinite(p.y) && isFinite(p.z)) };
    },
    ring: function(frames){
      var rb = OD.M.roundabouts[0];
      OD.placeCar(rb.x + rb.rc, rb.y, 0); OD.S.car.v = 0; OD.S.camYaw = 0;
      var off = 0, n = 0, minR = 1e9, maxR = -1e9, prevAng = Math.atan2(OD.S.car.y - rb.y, OD.S.car.x - rb.x), turnAcc = 0, nan = 0, stopped = 0, maxV = 0;
      var L = 0.30, rT = rb.rc - 0.3;
      for (var i = 0; i < frames; i++) {
        var c = OD.S.car;
        var ang = Math.atan2(c.y - rb.y, c.x - rb.x);
        var dAng = ang - prevAng; while (dAng > Math.PI) dAng -= 6.2831853; while (dAng < -Math.PI) dAng += 6.2831853;
        if (i > 0) turnAcc += dAng;
        prevAng = ang;
        var tx = rb.x + rT * Math.cos(ang + L), ty = rb.y + rT * Math.sin(ang + L);
        var err = Math.atan2(tx - c.x, ty - c.y) - c.a; while (err > Math.PI) err -= 6.2831853; while (err < -Math.PI) err += 6.2831853;
        OD.setKey('ArrowRight', err > 0.02); OD.setKey('ArrowLeft', err < -0.02);
        OD.setKey('ArrowUp', Math.abs(c.v) < 5.0);
        OD.step(1 / 60); n++;
        if (__rq.sample().nan) nan++;
        var r = Math.hypot(c.x - rb.x, c.y - rb.y);
        if (r < minR) minR = r; if (r > maxR) maxR = r;
        if (!c.onRoad) off++;
        if (Math.abs(c.v) > maxV) maxV = Math.abs(c.v);
        if (Math.abs(c.v) < 0.2) stopped++;
      }
      OD.setKey('ArrowUp', false); OD.setKey('ArrowLeft', false); OD.setKey('ArrowRight', false);
      return { frames: n, offRoad: off, laps: turnAcc / 6.2831853, minR: Math.round(minR * 100) / 100, maxR: Math.round(maxR * 100) / 100, rc: rb.rc,
        maxKmh: Math.round(maxV * 3.6), stopped: stopped, nan: nan, x: Math.round(OD.S.car.x * 10) / 10, y: Math.round(OD.S.car.y * 10) / 10, onRoad: !!OD.S.car.onRoad };
    },
    placeOn: function(name, cx, cy){
      var best = null, bd = 1e9, bi = 0;
      for (var k = 0; k < OD.M.roads.length; k++) {
        var r = OD.M.roads[k]; if (r.n !== name || r.br) continue;
        var p = r.p, n = p.length >> 1;
        for (var j = 0; j < n - 1; j++) { var d = Math.hypot(p[2*j] - cx, p[2*j+1] - cy); if (d < bd) { bd = d; best = r; bi = j; } }
      }
      if (!best) return null;
      var q = best.p, a = Math.atan2(q[2*bi+2] - q[2*bi], q[2*bi+3] - q[2*bi+1]);
      OD.placeCar(q[2*bi], q[2*bi+1], a); OD.S.camYaw = a; return { x: q[2*bi], y: q[2*bi+1], a: a };
    },
    nearest: function(x, y){
      var best = null, bd = 1e9, bj = 0, bt = 0;
      var rs = OD.M.roads;
      for (var i = 0; i < rs.length; i++) {
        var r = rs[i];
        if (r.br || r.pk || r.al || r.b || r.c === 'service' || r.c === 'track' || !r.n) continue;
        var p = r.p, n = p.length >> 1; if (n < 2) continue;
        for (var j = 0; j < n - 1; j++) {
          var x1 = p[2*j], y1 = p[2*j+1], x2 = p[2*j+2], y2 = p[2*j+3];
          var dx = x2-x1, dy = y2-y1, l2 = dx*dx + dy*dy;
          var t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x-x1)*dx + (y-y1)*dy)/l2)) : 0;
          var d = Math.hypot(x - (x1+dx*t), y - (y1+dy*t));
          if (d < bd) { bd = d; best = r; bj = j; bt = t; }
        }
      }
      return best ? { r: best, j: bj, t: bt, d: bd, name: best.n || '' } : null;
    },
    // simple pure-pursuit autopilot along the named street nearest to the car (drives the car for real: key steering + throttle)
    follow: function(n, opts){
      opts = opts || {};
      var maxVs = (opts.maxKmh || 32) / 3.6, look = opts.look || 11;
      var nan = 0, off = 0, maxSlope = 0, maxKmh = 0, sx = OD.S.car.x, sy = OD.S.car.y, minY = 1e9, maxY = -1e9, name = '', cur = null, dir = 0;
      for (var i = 0; i < n; i++) {
        var c = OD.S.car;
        if (!cur || i % 45 === 0) {
          var nb = __rq.nearest(c.x, c.y);
          if (nb) {
            cur = nb; name = nb.name;
            var p0 = nb.r.p; var tx0 = p0[2*nb.j+2] - p0[2*nb.j], ty0 = p0[2*nb.j+3] - p0[2*nb.j+1];
            dir = (tx0 * Math.sin(c.a) + ty0 * Math.cos(c.a)) >= 0 ? 1 : -1;
            if (i === 0 && opts.align) {
              // teleport reach points face the landmark (perpendicular to the street): snap the heading along the street before driving
              var tl = Math.hypot(tx0, ty0) || 1;
              c.a = Math.atan2(dir * tx0 / tl, dir * ty0 / tl); OD.S.camYaw = c.a;
            }
          }
        }
        var tgt = null;
        if (cur) {
          var p = cur.r.p, nn = p.length >> 1, bd = 1e9, bj = 0, bt = 0;
          for (var j = 0; j < nn - 1; j++) {
            var x1 = p[2*j], y1 = p[2*j+1], x2 = p[2*j+2], y2 = p[2*j+3];
            var dx = x2-x1, dy = y2-y1, l2 = dx*dx + dy*dy;
            var t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((c.x-x1)*dx + (c.y-y1)*dy)/l2)) : 0;
            var d = Math.hypot(c.x - (x1+dx*t), c.y - (y1+dy*t));
            if (d < bd) { bd = d; bj = j; bt = t; }
          }
          var rem = look, jj = bj, tt = bt;
          while (rem > 0 && jj >= 0 && jj < nn - 1) {
            var sl = Math.hypot(p[2*jj+2] - p[2*jj], p[2*jj+3] - p[2*jj+1]) || 0.001;
            var avail = dir > 0 ? (1 - tt) * sl : tt * sl;
            if (avail >= rem) { tt += dir * rem / sl; rem = 0; }
            else { rem -= avail; jj += dir; tt = dir > 0 ? 0 : 1; }
          }
          if (jj < 0) jj = 0; if (jj > nn - 2) jj = nn - 2; if (tt < 0) tt = 0; if (tt > 1) tt = 1;
          tgt = [p[2*jj] + (p[2*jj+2] - p[2*jj]) * tt, p[2*jj+1] + (p[2*jj+3] - p[2*jj+1]) * tt];
        }
        if (tgt) {
          var err = Math.atan2(tgt[0] - c.x, tgt[1] - c.y) - c.a; while (err > Math.PI) err -= 6.2831853; while (err < -Math.PI) err += 6.2831853;
          OD.setKey('ArrowRight', err > 0.03); OD.setKey('ArrowLeft', err < -0.03);
        }
        OD.setKey('ArrowUp', c.v < maxVs);
        OD.step(1 / 60);
        var s2 = __rq.sample(); if (s2.nan) nan++;
        if (!s2.onRoad) off++;
        if (s2.carY < minY) minY = s2.carY; if (s2.carY > maxY) maxY = s2.carY;
        if (s2.v > maxKmh) maxKmh = s2.v;
        var sp = Math.abs(OD.S.car.slopePitch || 0); if (sp > maxSlope) maxSlope = sp;
      }
      OD.setKey('ArrowUp', false); OD.setKey('ArrowLeft', false); OD.setKey('ArrowRight', false);
      var e = __rq.sample();
      return { frames: n, nan: nan, offRoad: off, dist: Math.hypot(e.x - sx, e.y - sy), maxKmh: maxKmh * 3.6, maxSlopeDeg: maxSlope * 180 / Math.PI,
        minY: minY, maxY: maxY, road: name, end: e };
    },
    drive: function(n, opts){
      opts = opts || {};
      var nan = 0, off = 0, minTer = 1e9, maxTer = -1e9, maxV = 0, minY = 1e9, maxY = -1e9, maxSlope = 0, reset = 0;
      var sx = OD.S.car.x, sy = OD.S.car.y;
      OD.setKey('ArrowUp', true);
      if (opts.steer) { OD.setKey(opts.steer, true); }
      for (var i = 0; i < n; i++) {
        OD.step(1 / 60);
        var s = __rq.sample();
        if (s.nan) nan++;
        if (!s.onRoad) off++;
        if (s.carY < minY) minY = s.carY; if (s.carY > maxY) maxY = s.carY;
        if (s.v > maxV) maxV = s.v;
        var sp = Math.abs(OD.S.car.slopePitch || 0); if (sp > maxSlope) maxSlope = sp;
        if (s.notice && s.notice.indexOf('복귀') >= 0) reset++;
      }
      OD.setKey('ArrowUp', false);
      if (opts.steer) { OD.setKey(opts.steer, false); }
      var e = __rq.sample();
      return { frames: n, nan: nan, offRoad: off, minY: minY, maxY: maxY, maxKmh: Math.max(0, maxV) * 3.6, maxSlopeDeg: maxSlope * 180 / Math.PI,
        dist: Math.hypot(e.x - sx, e.y - sy), resets: reset, end: e, notice: e.notice };
    }
  };
  return true;
})()"""

GEOM_JS = r"""(function(){
  var r = function(b){ return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)]; };
  var out = {};
  out.cluster = r(OD.DOM3.el.cluster.getBoundingClientRect());
  out.boxes = {};
  ['clLimit','clCruise','clSpeed','clGear','clOdo','clFuel'].forEach(function(k){ var e = OD.DOM3.el[k]; out.boxes[k] = e ? r(e.getBoundingClientRect()) : null; });
  var sm = OD.DOM3.el.cluster.querySelector('.clSpeed small'); out.boxes.clKmh = sm ? r(sm.getBoundingClientRect()) : null;
  out.text = { limit: OD.DOM3.el.clLimit.textContent, cruise: OD.DOM3.el.clCruise.textContent, speed: OD.DOM3.el.clSpeed.textContent,
               gear: OD.DOM3.el.clGear.textContent, odo: OD.DOM3.el.clOdo.textContent, fuel: OD.DOM3.el.clFuel.textContent,
               kmhHidden: OD.DOM3.el.clCruise.classList.contains('hidden') };
  var ws = OD.DOM3.el.wheelSvg, m = ws.getScreenCTM();
  function pt(x, y){ var p = ws.createSVGPoint(); p.x = x; p.y = y; var q = p.matrixTransform(m); return [q.x, q.y]; }
  var c = pt(200, 200), rinT = pt(200, 51), rL = pt(51, 200), rOutL = pt(9, 200), rOutT = pt(200, 9), hub = pt(200, 168);
  out.wheel = { cx: c[0], cy: c[1], rxIn: Math.abs(c[0] - rL[0]), ryIn: c[1] - rinT[1], rxOut: Math.abs(c[0] - rOutL[0]), ryOut: c[1] - rOutT[1], hubTop: hub[1], deg: OD.DOM3.el.wheelSvg.style.transform };
  out.mirror = r(OD.DOM3.mirrorFrame.getBoundingClientRect());
  out.side = r(OD.DOM3.sideFrame.getBoundingClientRect());
  return JSON.stringify(out);
})()"""

# ---------- shot setups (same framing as the Round 11 shots, plus the new ones) ----------
SHOT_COCKPIT_RAIN = """(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(true); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null;
  OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.odo=12458.4; OD.S.trip=12.6; OD.S.fuel=41;
  OD.setKey('ArrowUp', true); for (var i=0;i<270;i++) OD.step(1/60); OD.setKey('ArrowUp', false);
  OD.setKey('KeyU', true); OD.setKey('KeyU', false); OD.setKey('KeyQ', true); OD.setKey('KeyQ', false); })()"""
SHOT_CHASE_RAIN = """(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(true); OD.startGame('free'); OD.setView(1); OD.RND.freeCam=null;
  OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.odo=12458.4; OD.S.trip=13.0; OD.S.fuel=41;
  OD.setKey('ArrowUp', true); for (var i=0;i<170;i++) OD.step(1/60); OD.setKey('ArrowUp', false);
  OD.setKey('KeyQ', true); OD.setKey('KeyQ', false); })()"""
SHOT_COCKPIT_CLEAR = """(function(){ OD.setCar('suv', false); OD.setTimePhase(0); OD.setRain(false); OD.startGame('free'); OD.setView(2); OD.RND.freeCam=null;
  OD.placeCar(641.7,-314.4,1.84); OD.S.camYaw=1.84; OD.S.odo=12458.4; OD.S.trip=12.6; OD.S.fuel=41;
  OD.setKey('ArrowUp', true); for (var i=0;i<290;i++) OD.step(1/60); OD.setKey('ArrowUp', false);
  OD.setKey('KeyU', true); OD.setKey('KeyU', false); OD.cancelSignals(); })()"""


def img_stats(path, box):
    a = np.asarray(Image.open(path).convert('L').crop(box)).astype(float)
    return float(a.mean()), float(a.std()), float(np.abs(np.diff(a, axis=0)).mean()), float(np.abs(np.diff(a, axis=1)).mean())


BLINK_SYNC = "OD.S.blinkT = -0.6; OD.S.wiperPhase = 0.08; OD.S.noticeT = 0; OD.S.notice = '';"


async def grab(pg, name, sync=None, wait=550, state_js=None):
    await pg.wait_for_timeout(wait)
    if sync:
        await pg.evaluate(sync)               # blinkT -0.6 keeps the relay on for ~1 s of sim, so the read below is after the capture
        await pg.wait_for_timeout(250)
    # make sure the capture shows a freshly rendered frame of the current state: wait for a new frameNo and, if the
    # headless SwiftShader context was lost for a moment (GPU watchdog in long runs), wait until three.js restored it
    f0 = await pg.evaluate("OD.RND.frameNo")
    for _ in range(60):
        alive = await pg.evaluate("(function(){ try { return !OD.RND.renderer.getContext().isContextLost(); } catch (e) { return false; } })()")
        fn = await pg.evaluate("OD.RND.frameNo")
        if alive and fn > f0:
            break
        await pg.wait_for_timeout(300)
    p = os.path.join(SHOTS, name)
    await pg.screenshot(path=p)
    state = json.loads(await pg.evaluate(state_js)) if state_js else None
    return p, state


async def fresh_shot(ctx, url, name, js, valid=(30, 200), sync=None, tries=3):
    """proof shot on a brand-new page (fresh WebGL context): the headless SwiftShader context can be dropped after long
    runs, which darkens/blankens frames — a retry loop keeps the proof images clean and verified"""
    m = -1.0
    for attempt in range(tries):
        pg2 = await ctx.new_page()
        perrs = []
        pg2.on("pageerror", lambda e: perrs.append("PAGE " + str(e)[:200]))
        await pg2.goto(url, timeout=120000)
        await pg2.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
        await pg2.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));")
        await pg2.evaluate(HELPERS)
        await pg2.evaluate(js)
        f0 = await pg2.evaluate("OD.RND.frameNo")
        for _ in range(40):
            await pg2.wait_for_timeout(300)
            if await pg2.evaluate("OD.RND.frameNo") >= f0 + 3:
                break
        if sync:
            await pg2.evaluate(sync)
            await pg2.wait_for_timeout(300)
        path = os.path.join(SHOTS, name)
        await pg2.screenshot(path=path)
        m = float(np.asarray(Image.open(path).convert("L")).astype(float).mean())
        await pg2.close()
        if valid[0] <= m <= valid[1]:
            return True, m, perrs
        print("   retry %s: frame mean %.1f outside %s" % (name, m, valid))
    return False, m, perrs


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="onyang-drive-3d.html")
    ap.add_argument("--compare-v11", action="store_true", help="also capture the Round-11 backup at the same wet-chase framing for the stripe metric")
    ap.add_argument("--skip-c", action="store_true", help="stop after the fix checks + map tour (proof shots 4-6 are taken by tools/r12_proof.py)")
    a = ap.parse_args()
    url = "file://" + os.path.abspath(os.path.join(ROOT, a.file))
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=ARGS)
        ctx = await b.new_context(viewport={"width": 1280, "height": 720})
        pg = await ctx.new_page()
        errs, reqs = [], []
        warns, sw_errs = [], []
        lost = {"seen": False}      # headless SwiftShader watchdog can drop the GL context on long runs; three.js logs shader re-validate errors while it restores
        pg.on("pageerror", lambda e: errs.append("PAGE " + str(e)[:400]))
        def _console(m):
            t = m.text[:300]
            if ("CONTEXT_LOST" in t) or ("Context Lost" in t):
                lost["seen"] = True
            if m.type == "warning" or m.type == "log":
                warns.append(m.type + " " + t[:240])
            elif m.type == "error":
                if lost["seen"] and ("WebGLProgram" in t or "VALIDATE_STATUS" in t):
                    sw_errs.append(t[:120])
                else:
                    errs.append("CONSOLE " + t)
        pg.on("console", _console)
        pg.on("request", lambda r: reqs.append(r.url))
        await pg.goto(url, timeout=120000)
        await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
        await pg.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));")
        await pg.evaluate("['onyang3d_odo','onyang3d_trip','onyang3d_fuel','onyang3d_rain','onyang3d_car'].forEach(function(k){ localStorage.removeItem(k); });")
        await pg.evaluate(HELPERS)
        st = json.loads(await pg.evaluate("JSON.stringify(OD.stats())"))
        print("stats (start):", st)
        check(st["calls"] <= 210 and st["tris"] <= 1550000, "page loads with %d draw calls, %d triangles (budget 210 / 1.55M)" % (st["calls"], st["tris"]))

        # =====================================================================================
        import time as _time
        _t0 = _time.time()
        def _el(tag): print("   [elapsed %.0fs] %s" % (_time.time() - _t0, tag))
        print("== A. FIX VERIFICATION ==")
        # ---- A1. cockpit + rain: live mirrors, cluster unobstructed, wipers, blinker ----
        await pg.evaluate("OD.setView(1); OD.RND.freeCam=null;")
        await pg.evaluate(SHOT_COCKPIT_RAIN)
        dom_js = "JSON.stringify({wipers: OD.DOM3.el.wiperSvg.style.display !== 'none', u: OD.DOM3.wiperU, ang: OD.DOM3.wiperAngL, sigL: OD.DOM3.el.clSigL.classList.contains('on'), blinkOn: OD.S.blinkOn, blinkT: OD.S.blinkT, rain: OD.S.rain, amberL: OD.r11Info().amberL})"
        p_rain, dom = await grab(pg, "r12_cockpit_rain_fixed.png", BLINK_SYNC, state_js=dom_js)
        g = json.loads(await pg.evaluate(GEOM_JS))
        print("   geom:", json.dumps(g["wheel"]), json.dumps(g["boxes"]), json.dumps(g["text"], ensure_ascii=False))
        w = g["wheel"]
        # cluster clearance: every text box must sit inside the steering rim opening and above the hub dome
        worst = 0.0; worstK = ""
        for k, bx in g["boxes"].items():
            if not bx or (bx[2] - bx[0]) <= 0: continue
            for (x, y) in [(bx[0], bx[1]), (bx[2], bx[1]), (bx[0], bx[3]), (bx[2], bx[3])]:
                e = math.sqrt(((x - w["cx"]) / w["rxIn"]) ** 2 + ((y - w["cy"]) / w["ryIn"]) ** 2)
                if e > worst: worst, worstK = e, k
        low = max((bx[3] for bx in g["boxes"].values() if bx), default=0)
        check(worst < 0.97, "cluster text sits inside the steering-wheel rim opening (worst corner ellipse radius %.2f at %s, limit 0.97)" % (worst, worstK))
        check(low <= w["hubTop"] - 4, "cluster bottom row clears the wheel hub dome (lowest text y %d vs hub top %.0f -> %.0f px clear)" % (low, w["hubTop"], w["hubTop"] - low))
        check(g["cluster"][3] - g["cluster"][1] > 100 and g["text"]["limit"].startswith("제한") and "CRUISE" in g["text"]["cruise"] and g["text"]["gear"] in ("D3", "D4") and "%" in g["text"]["fuel"],
              "cluster shows 제한 %s / %s / %s / %s / %s (rain shot)" % (g["text"]["limit"], g["text"]["cruise"], g["text"]["gear"], g["text"]["odo"], g["text"]["fuel"]))
        # mirrors: pixels inside the bezels must contain the live rear view (not flat fog colour)
        mm = g["mirror"]; sm = g["side"]
        mbox = (int(mm[0] + 12), int(mm[1] + 12), int(mm[2] - 12), int(mm[3] - 10))
        sbox = (int(sm[0] + 9), int(sm[1] + 9), int(sm[2] - 9), int(sm[3] - 9))
        mmean, mstd, mgy, mgx = img_stats(p_rain, mbox)
        smean, sstd, sgy, sgx = img_stats(p_rain, sbox)
        check(mstd > 12 and smean > 0 and sstd > 10, "rain cockpit: live rear-view mirror (mean %.0f, std %.1f) and side mirror (mean %.0f, std %.1f) render real world pixels" % (mmean, mstd, smean, sstd))
        check(dom["wipers"] and dom["u"] > 0.12 and dom["sigL"] and dom["rain"], "rain cockpit: wipers sweeping (u %.2f, %.1f°), left blinker arrow lit, rain on" % (dom["u"], dom["ang"]))
        bmean = float(np.asarray(Image.open(p_rain).convert("L")).astype(float).mean())
        check(25 < bmean < 190, "r12_cockpit_rain_fixed.png is a full rendered frame (mean %.0f)" % bmean)
        # water/material state
        mats = json.loads(await pg.evaluate("JSON.stringify({wet: OD.W3.roadMesh.material === OD.W3.mats.roadWet, wearWet: !!(OD.W3.wearMesh && OD.W3.wearMesh.material === OD.W3.mats.roadWearWet), wetRough: OD.W3.mats.roadWet.roughness, wearRough: OD.W3.mats.roadWearWet ? OD.W3.mats.roadWearWet.roughness : -1})"))
        check(mats["wet"] and mats["wearWet"], "rain: wet road + wet wear layer materials active (roughness %.2f / %.2f)" % (mats["wetRough"], mats["wearRough"]))

        # ---- A2. chase + rain: smooth wet asphalt ----
        await pg.evaluate("OD.RND.freeCam=null;")
        await pg.evaluate(SHOT_CHASE_RAIN)
        p_chase, domc = await grab(pg, "r12_chase_rain_wet_fixed.png", "OD.S.blinkT = -0.6; OD.S.noticeT = 0; OD.S.notice = '';",
                                   state_js="JSON.stringify({sigHL: OD.DOM3.el.sigHL.classList.contains('on'), amberL: OD.r11Info().amberL, rain: OD.S.rain, view: OD.S.view})")
        cmean, cstd, cgy, cgx = img_stats(p_chase, (60, 340, 520, 470))
        print("   wet-chase road region: mean %.1f std %.1f |dY| %.2f |dX| %.2f" % (cmean, cstd, cgy, cgx))
        check(cgy < 3.6, "wet asphalt road band is smooth & cohesive: horizontal-edge energy %.2f (broken v11 stripes measured 5.34; no-wear floor 2.47)" % cgy)
        check(domc["sigHL"] and domc["amberL"] > 1.0 and domc["rain"], "chase rain shot: HUD left arrow lit, 3D amber lamp %.2f, rain on" % domc["amberL"])
        cmean_i = float(np.asarray(Image.open(p_chase).convert("L")).astype(float).mean())
        check(25 < cmean_i < 190, "r12_chase_rain_wet_fixed.png is a full rendered frame (mean %.0f)" % cmean_i)

        # ---- A3. cockpit + clear ----
        await pg.evaluate("OD.RND.freeCam=null;")
        await pg.evaluate(SHOT_COCKPIT_CLEAR)
        p_clear, _ = await grab(pg, "r12_cockpit_clear_fixed.png", "OD.S.noticeT = 0; OD.S.notice = '';")
        g2 = json.loads(await pg.evaluate(GEOM_JS))
        w2 = g2["wheel"]
        worst2 = 0.0; worstK2 = ""
        for k, bx in g2["boxes"].items():
            if not bx or (bx[2] - bx[0]) <= 0: continue
            for (x, y) in [(bx[0], bx[1]), (bx[2], bx[1]), (bx[0], bx[3]), (bx[2], bx[3])]:
                e = math.sqrt(((x - w2["cx"]) / w2["rxIn"]) ** 2 + ((y - w2["cy"]) / w2["ryIn"]) ** 2)
                if e > worst2: worst2, worstK2 = e, k
        low2 = max((bx[3] for bx in g2["boxes"].values() if bx), default=0)
        mm2 = g2["mirror"]; sm2 = g2["side"]
        m2 = img_stats(p_clear, (int(mm2[0] + 12), int(mm2[1] + 12), int(mm2[2] - 12), int(mm2[3] - 10)))
        s2 = img_stats(p_clear, (int(sm2[0] + 9), int(sm2[1] + 9), int(sm2[2] - 9), int(sm2[3] - 9)))
        check(worst2 < 0.97 and low2 <= w2["hubTop"] - 4, "clear cockpit: cluster text inside rim opening (%.2f at %s) and %.0f px above hub dome" % (worst2, worstK2, w2["hubTop"] - low2))
        check(m2[1] > 12 and s2[1] > 10, "clear cockpit: live rear-view (std %.1f) + side mirrors (std %.1f)" % (m2[1], s2[1]))
        mats2 = json.loads(await pg.evaluate("JSON.stringify({dry: OD.W3.roadMesh.material === OD.W3.mats.road, wearDry: OD.W3.wearMesh.material === OD.W3.mats.roadWear, wiper: OD.DOM3.el.wiperSvg.style.display, cruise: OD.DOM3.el.clCruise.textContent, hidden: OD.DOM3.el.clCruise.classList.contains('hidden'), gear: OD.DOM3.el.clGear.textContent, odo: OD.DOM3.el.clOdo.textContent, fuel: OD.DOM3.el.clFuel.textContent, speed: OD.DOM3.el.clSpeed.textContent})"))
        check(mats2["dry"] and mats2["wearDry"] and mats2["wiper"] == "none", "clear weather: dry road + dry wear material restored, wipers hidden")
        cmean2 = float(np.asarray(Image.open(p_clear).convert("L")).astype(float).mean())
        check(40 < cmean2 < 200, "r12_cockpit_clear_fixed.png is a full rendered frame (mean %.0f)" % cmean2)
        check(not mats2["hidden"] and "CRUISE" in mats2["cruise"] and mats2["gear"] in ("D3", "D4") and "%" in mats2["fuel"] and "km" in mats2["odo"],
              "clear cockpit cluster reads %s | %s | %s | %s | %s" % (mats2["cruise"], mats2["speed"], mats2["gear"], mats2["odo"], mats2["fuel"]))

        if a.compare_v11:
            v11 = os.path.join(ROOT, "onyang-drive-3d-v11-ets2.html")
            if os.path.exists(v11):
                pg2 = await ctx.new_page()
                await pg2.goto("file://" + v11, timeout=120000)
                await pg2.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
                await pg2.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));")
                await pg2.evaluate(SHOT_CHASE_RAIN)
                await pg2.wait_for_timeout(800)
                await pg2.screenshot(path=os.path.join(SHOTS, "r12_qa_v11_ref.png"))
                vmean, vstd, vgy, vgx = img_stats(os.path.join(SHOTS, "r12_qa_v11_ref.png"), (60, 340, 520, 470))
                print("   v11 backup, same framing: |dY| %.2f (new %.2f)" % (vgy, cgy))
                await pg2.close()

        # =====================================================================================
        _el("A done")
        print("== B. MAP TOUR (drive every corner) ==")
        tour = {}

        # 1. 온양온천역 — plaza / elevated viaduct — clear chase along 온양역길 + rain cockpit from the station approach
        await pg.evaluate("OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0); OD.placeCar(543.0, -431.8, 1.858); OD.S.camYaw = 1.858;")
        r = json.loads(await pg.evaluate("JSON.stringify(__rq.follow(260, {maxKmh: 34}))"))
        tour["station"] = r
        await grab(pg, "r12_qa_station_clear.png", wait=550)
        check(r["nan"] == 0 and r["maxSlopeDeg"] < 30 and r["end"]["onRoad"] and r["dist"] > 25, "station: drove %.0f m along %s past the plaza/elevated viaduct (max %.0f km/h, slope %.1f°, off-road %d/%d, NaN %d)" % (r["dist"], r["road"], r["maxKmh"], r["maxSlopeDeg"], r["offRoad"], r["frames"], r["nan"]))
        # rain cockpit at the station approach (teleport faces the elevated station)
        await pg.evaluate("(function(){ __rq.reset('suv', 2, true, 0); OD.teleport('station'); for (var k = 0; k < 12; k++) OD.step(1/60); OD.S.noticeT = 0; OD.S.notice = ''; })()")
        await grab(pg, "r12_qa_station_rain_cockpit.png", "OD.S.wiperPhase = 0.08;", wait=550)

        # 2. CGV 아산 시네파크 — approach shot + drive along the street in front
        await pg.evaluate("(function(){ OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0); OD.teleport('cgv'); for (var k = 0; k < 8; k++) OD.step(1/60); OD.S.noticeT = 0; OD.S.notice = ''; })()")
        await grab(pg, "r12_qa_cgv_approach.png", wait=550)
        # whole CGV facade from the avenue (red landmark board + marquee + wall signs) — free camera, like the R9 shot
        await pg.evaluate("(function(){ var c = OD.S.car, L = OD.M.landmarks['cgv'], dx = L[0] - c.x, dy = L[1] - c.y, dl = Math.hypot(dx, dy) || 1; OD.RND.freeCam = { p: [c.x - dx/dl*40, 10.5, -(c.y - dy/dl*40)], t: [L[0], 9.5, -L[1]], fov: 58 }; })()")
        await grab(pg, "r12_qa_cgv_facade.png", wait=550)
        await pg.evaluate("OD.RND.freeCam = null;")
        r = json.loads(await pg.evaluate("JSON.stringify(__rq.follow(300, {maxKmh: 30, align: true}))"))
        tour["cgv"] = r
        await grab(pg, "r12_qa_cgv.png", wait=550)
        check(r["nan"] == 0 and r["dist"] > 25 and r["offRoad"] <= r["frames"] * 0.03, "CGV: drove %.0f m along %s in front of the cinema (max %.0f km/h, off-road %d/%d, NaN %d)" % (r["dist"], r["road"], r["maxKmh"], r["offRoad"], r["frames"], r["nan"]))

        # 3. 아산충무병원 — approach shot + drive on the hospital access street
        await pg.evaluate("(function(){ OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0); OD.teleport('chungmu'); for (var k = 0; k < 8; k++) OD.step(1/60); OD.S.noticeT = 0; OD.S.notice = ''; })()")
        await grab(pg, "r12_qa_chungmu_approach.png", wait=550)
        r = json.loads(await pg.evaluate("JSON.stringify(__rq.follow(300, {maxKmh: 26, align: true}))"))
        tour["chungmu"] = r
        await grab(pg, "r12_qa_chungmu.png", wait=550)
        check(r["nan"] == 0 and r["dist"] > 20 and r["offRoad"] <= r["frames"] * 0.03, "chungmu hospital: drove %.0f m along %s (max %.0f km/h, off-road %d/%d, NaN %d)" % (r["dist"], r["road"], r["maxKmh"], r["offRoad"], r["frames"], r["nan"]))

        # 4. 곡교천·은행나무길 — approach shot + drive along the ginkgo avenue / riverside
        await pg.evaluate("(function(){ OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0); OD.teleport('gokgyo'); for (var k = 0; k < 8; k++) OD.step(1/60); OD.S.noticeT = 0; OD.S.notice = ''; })()")
        await grab(pg, "r12_qa_gokgyo_approach.png", wait=550)
        r = json.loads(await pg.evaluate("JSON.stringify(__rq.follow(380, {maxKmh: 30, align: true}))"))
        tour["gokgyo"] = r
        await grab(pg, "r12_qa_gokgyo.png", wait=550)
        check(r["nan"] == 0 and r["dist"] > 25 and (r["maxY"] - r["minY"]) < 12 and r["offRoad"] <= r["frames"] * 0.03, "gokgyocheon: drove %.0f m along %s (carY %.1f→%.1f, max %.0f km/h, off-road %d/%d, NaN %d)" % (r["dist"], r["road"], r["minY"], r["maxY"], r["maxKmh"], r["offRoad"], r["frames"], r["nan"]))

        # 5. 금곡초등학교 — sedan (V toggle): start on 고불로 ~35 m before the gate, drive up to the gate arch
        await pg.evaluate("OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0); OD.setKey('KeyV', true); OD.setKey('KeyV', false);")
        carType = await pg.evaluate("OD.S.carType")
        await pg.evaluate("(function(){ OD.startGame('free'); OD.setView(1); OD.RND.freeCam = null; OD.placeCar(4072.2, -3791.3, -0.895); OD.S.camYaw = -0.895; OD.S.noticeT = 0; OD.S.notice = ''; })()")
        r = json.loads(await pg.evaluate("JSON.stringify(__rq.drive(290))"))
        tour["geumgok"] = r
        p_geum = await grab(pg, "r12_qa_geumgok.png", wait=550)
        check(carType == "sedan" and r["nan"] == 0 and r["dist"] > 12 and r["end"]["onRoad"],
              "geumgok elementary with sedan (V toggled SUV→%s): drove %.0f m on %s toward the gate arch (max %.1f° slope, NaN %d)" % (carType, r["dist"], r["end"]["road"], r["maxSlopeDeg"], r["nan"]))
        await pg.evaluate("OD.setKey('KeyV', true); OD.setKey('KeyV', false);")   # back to SUV
        carType2 = await pg.evaluate("OD.S.carType")
        check(carType2 == "suv", "V toggles back to SUV (%s)" % carType2)

        _el("tour part 1 done")
        # 6. 남산터널 — autopilot through the tube
        await pg.evaluate("OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0);")
        tun = json.loads(await pg.evaluate(r"""(function(){
          var ri = -1; for (var i = 0; i < OD.M.roads.length; i++) { if (OD.M.roads[i].tn && OD.M.roads[i].n === '남산터널') ri = i; }
          var r = OD.M.roads[ri], p = r.p, n = p.length >> 1;
          OD.placeCar(p[0], p[1], Math.atan2(p[2] - p[0], p[3] - p[1])); OD.S.car.v = 0;
          OD.setKey('ArrowUp', true);
          var off = 0, nan = 0, minV = 1e9, maxV = 0, onTun = 0, done = -1, frames = 0, minY = 1e9, maxY = -1e9, tunnelMinY = 1e9, tunnelMaxY = -1e9, midFrame = -1, half = 0;
          for (var j = 0; j < n - 1; j++) half += Math.hypot(p[2*j+2]-p[2*j], p[2*j+3]-p[2*j+1]); half *= 0.5;
          var trav = 0;
          for (var f = 0; f < 60 * 30; f++) {
            var c = OD.S.car;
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
            var sm = __rq.sample(); if (sm.nan) nan++;
            if (!c.onRoad) off++;
            if (c.road === '남산터널') onTun++;
            if (c.road === '남산터널') { if (c.carY < tunnelMinY) tunnelMinY = c.carY; if (c.carY > tunnelMaxY) tunnelMaxY = c.carY; }
            if (c.carY < minY) minY = c.carY; if (c.carY > maxY) maxY = c.carY;
            var v = Math.abs(c.v); if (v < minV) minV = v; if (v > maxV) maxV = v;
            var de = Math.hypot(c.x - p[2*(n-1)], c.y - p[2*(n-1)+1]);
            if (de < 6 && done < 0) { done = frames / 60; break; }
          }
          OD.setKey('ArrowUp', false); OD.setKey('ArrowLeft', false); OD.setKey('ArrowRight', false);
          return JSON.stringify({ ri: ri, roadLen: Math.round(half * 2), endDist: +Math.hypot(OD.S.car.x - p[2*(n-1)], OD.S.car.y - p[2*(n-1)+1]).toFixed(1), doneSec: done, offRoad: off, nan: nan, onTunnelFrames: onTun, frames: frames, maxKmh: Math.round(maxV * 3.6), minKmh: Math.round(minV * 3.6), tunnelMinY: tunnelMinY, tunnelMaxY: tunnelMaxY, road: OD.S.car.road, x: +OD.S.car.x.toFixed(1), y: +OD.S.car.y.toFixed(1), mid: [p[2*Math.floor(n/2)], p[2*Math.floor(n/2)+1]] });
        })()"""))
        tour["tunnel"] = tun
        print("   tunnel:", json.dumps(tun))
        check(tun["ri"] >= 0 and tun["endDist"] <= 6.5 and tun["nan"] == 0, "남산터널: drove end-to-end in %s s (%.0f m, %.0f km/h max, %d tunnel frames, %d off-road, NaN %d)" % (str(tun["doneSec"])[:5], tun["roadLen"], tun["maxKmh"], tun["onTunnelFrames"], tun["offRoad"], tun["nan"]))
        # tunnel interior shot (mid-tube, chase view)
        await pg.evaluate("OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0);")
        await pg.evaluate("""(function(){ var ri=-1; for (var i=0;i<OD.M.roads.length;i++){ if (OD.M.roads[i].tn && OD.M.roads[i].n==='남산터널') ri=i; }
          var r=OD.M.roads[ri], p=r.p, n=p.length>>1; var m=Math.floor(n/2); OD.placeCar(p[2*m], p[2*m+1], Math.atan2(p[2*m+2]-p[2*m], p[2*m+3]-p[2*m+1]) - 0.12); OD.S.car.v=8;
          OD.setKey('ArrowUp', true); for (var k=0;k<40;k++) OD.step(1/60); OD.setKey('ArrowUp', false); })()""")
        await grab(pg, "r12_qa_tunnel.png", wait=550)

        # 7. 회전교차로 — lap the ring with pure-pursuit steering (key input)
        await pg.evaluate("OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0);")
        rb = json.loads(await pg.evaluate("JSON.stringify(__rq.ring(1440))"))
        tour["roundabout"] = rb
        print("   roundabout:", json.dumps(rb))
        check(rb["laps"] >= 0.9 and rb["offRoad"] <= rb["frames"] * 0.03 and rb["nan"] == 0,
              "roundabout: %.2f laps in %d s with %.2f..%.2f m radius around the %.1f m ring (off-road %d/%d frames, %d near-stop, NaN %d)" % (rb["laps"], rb["frames"] // 60, rb["minR"], rb["maxR"], rb["rc"], rb["offRoad"], rb["frames"], rb["stopped"], rb["nan"]))
        # mid-lap gallery frame (the proof image r12_tunnel_or_roundabout.png is taken on a fresh page by tools/r12_proof.py)
        await pg.evaluate("__rq.reset('suv', 1, false, 0); __rq.ring(330);")
        await grab(pg, "r12_qa_roundabout.png", wait=550)

        # 8. 충무로 고가도로 (충무교) — ramp climb, deck cruise, descend
        await pg.evaluate("OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0); OD.placeCar(1127.0, 1266.0, -0.19); OD.S.camYaw = -0.19;")
        ov = json.loads(await pg.evaluate(r"""(function(){
          OD.setKey('ArrowUp', true);
          var onB = 0, maxY = -1e9, minY = 1e9, nan = 0, off = 0, path = [], maxSlope = 0, deckFrames = 0;
          for (var i = 0; i < 1100; i++) {
            OD.step(1 / 60);
            var s = __rq.sample(); if (s.nan) nan++;
            if (s.onB) onB++;
            if (s.carY > maxY) maxY = s.carY; if (s.carY < minY) minY = s.carY;
            if (!s.onRoad) off++;
            var sp = Math.abs(OD.S.car.slopePitch || 0); if (sp > maxSlope) maxSlope = sp;
            if (i % 100 === 0) path.push([Math.round(s.x), Math.round(s.y), Math.round(s.carY * 10) / 10, s.onB ? 1 : 0]);
          }
          OD.setKey('ArrowUp', false);
          var e = __rq.sample();
          return JSON.stringify({ onB: onB, maxY: maxY, minY: minY, nan: nan, offRoad: off, maxSlopeDeg: maxSlope * 180 / Math.PI, path: path, end: { x: Math.round(e.x), y: Math.round(e.y), carY: Math.round(e.carY * 10) / 10, onB: e.onB, road: e.road } });
        })()"""))
        tour["overpass"] = ov
        print("   overpass:", json.dumps(ov))
        # on-deck shot for the QA gallery (fresh page + fresh run up the ramp, stopped mid-deck)
        await pg.reload(timeout=120000)
        await pg.wait_for_function("window.OD && OD.RND && OD.RND.frameNo >= 2", timeout=120000)
        await pg.evaluate("OD.RND.adaptiveOn=false; OD.RND.qualityScale=1; window.dispatchEvent(new Event('resize'));")
        await pg.evaluate(HELPERS)
        await pg.evaluate("(function(){ OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0); OD.placeCar(1127.0, 1266.0, -0.19); OD.S.camYaw = -0.19; OD.S.noticeT = 0; OD.S.notice = ''; OD.setKey('ArrowUp', true); for (var k = 0; k < 520; k++) OD.step(1/60); OD.setKey('ArrowUp', false); })()")
        await grab(pg, "r12_qa_overpass.png", wait=550)
        climb = ov["maxY"] - ov["minY"]
        check(ov["nan"] == 0 and climb > 4.0 and ov["onB"] > 100 and (not ov["end"]["onB"] or ov["end"]["carY"] < ov["maxY"] - 2.0),
              "충무교 overpass: ramp climbs %.1f m onto the deck, %d on-bridge frames, then descends to %.1f m (carY %.1f→%.1f, max slope %.1f°, off-road %d, NaN %d)" % (climb, ov["onB"], ov["end"]["carY"], ov["minY"], ov["maxY"], ov["maxSlopeDeg"], ov["offRoad"], ov["nan"]))

        # 9. 방축로54번길 steep hill — sedan (already back on SUV? test in sedan again for V coverage)
        await pg.evaluate("OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0);")
        hill = json.loads(await pg.evaluate(r"""(function(){
          OD.setCar('sedan', false); OD.startGame('free'); OD.setView(1);
          OD.placeCar(-303.5, -247, 3.105); OD.S.car.v = 0; OD.S.camYaw = 3.105;
          var y0 = OD.S.car.carY, maxP = 0, nan = 0;
          OD.setKey('ArrowUp', true);
          for (var i = 0; i < 200; i++) { OD.step(1/60); if (__rq.sample().nan) nan++; if (Math.abs(OD.S.car.slopePitch) > Math.abs(maxP)) maxP = OD.S.car.slopePitch; }
          OD.setKey('ArrowUp', false);
          var climb = OD.S.car.carY - y0;
          OD.placeCar(-305, -274, 3.105); OD.S.car.v = 10; for (var i = 0; i < 60; i++) OD.step(1/60);
          var vUp = OD.S.car.v;
          OD.placeCar(641.7, -314.4, 1.84); OD.S.car.v = 10; for (var i = 0; i < 60; i++) OD.step(1/60);
          var vFlat = OD.S.car.v;
          OD.placeCar(-305, -274, 0.105); OD.S.car.v = 10; for (var i = 0; i < 60; i++) OD.step(1/60);
          var vDown = OD.S.car.v;
          return JSON.stringify({ climb: climb, pitchDeg: maxP * 180 / Math.PI, vUp: vUp, vFlat: vFlat, vDown: vDown, nan: nan });
        })()"""))
        tour["hill"] = hill
        print("   hill:", json.dumps(hill))
        check(hill["nan"] == 0 and hill["climb"] > 2.0 and hill["pitchDeg"] > 4 and hill["vUp"] < hill["vFlat"] - 0.2 and hill["vDown"] > hill["vFlat"] + 0.2,
              "방축로54번길 (sedan): climbs %.2f m in 3.3 s, pitch %.1f°, coast 1 s uphill %.2f < flat %.2f < downhill %.2f m/s" % (hill["climb"], hill["pitchDeg"], hill["vUp"], hill["vFlat"], hill["vDown"]))
        # hill shot: drive up a little then capture
        await pg.evaluate("(function(){ OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0); OD.placeCar(-303.5, -247, 3.105); OD.S.camYaw = 3.105; OD.setKey('ArrowUp', true); for (var i=0;i<90;i++) OD.step(1/60); OD.setKey('ArrowUp', false); })()")
        await grab(pg, "r12_qa_hill.png", wait=550)
        diag = await pg.evaluate("""JSON.stringify({sun: OD.A3.sun.intensity, hemi: OD.A3.hemi.intensity, amb: OD.A3.amb.intensity, expo: OD.RND.renderer.toneMappingExposure,
            bg: !!OD.R3.scene.background, env: !!OD.R3.scene.environment, bgInt: OD.R3.scene.backgroundIntensity, envInt: OD.R3.scene.environmentIntensity,
            lost: OD.RND.renderer.getContext().isContextLost(), phase: OD.RND.phase, applied: [OD.RND.nightApplied, OD.RND.duskApplied, OD.RND.rainApplied], state: [OD.S.night, OD.S.dusk, OD.S.rain],
            volOn: OD.RND.volOn, bloomOn: OD.RND.bloomOn, shadowOn: OD.RND.shadowOn, fog: [OD.R3.scene.fog.near, OD.R3.scene.fog.far], frameNo: OD.RND.frameNo})""")
        print("   [diag after hill shot]", diag)
        print("   [console warnings so far]", warns[-8:])

        # 10. downtown restaurant streets — 온중로 / 온궁로 / 충무로 (autopilot along the street, dense OSM shop signs)
        await pg.evaluate("(function(){ OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0); __rq.placeOn('온중로', 0, -1450); })()")
        r1 = json.loads(await pg.evaluate("JSON.stringify(__rq.follow(260, {maxKmh: 24}))"))
        await grab(pg, "r12_qa_downtown_ongjung.png", wait=550)
        await pg.evaluate("(function(){ OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0); __rq.placeOn('온궁로', 700, -250); })()")
        r2 = json.loads(await pg.evaluate("JSON.stringify(__rq.follow(260, {maxKmh: 24}))"))
        await grab(pg, "r12_qa_downtown_ongung.png", wait=550)
        await pg.evaluate("(function(){ OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0); __rq.placeOn('충무로', 800, 100); })()")
        r3 = json.loads(await pg.evaluate("JSON.stringify(__rq.follow(260, {maxKmh: 26}))"))
        await grab(pg, "r12_qa_downtown_chungmu.png", wait=550)
        tour["downtown"] = {"ongjung": r1, "ongung": r2, "chungmu": r3}
        for nm, rr_ in (("온중로", r1), ("온궁로", r2), ("충무로", r3)):
            check(rr_["nan"] == 0 and rr_["dist"] > 20 and rr_["offRoad"] <= rr_["frames"] * 0.03 and nm in rr_["road"],
                  "downtown %s: drove %.0f m along %s (%.0f km/h, off-road %d/%d, NaN %d)" % (nm, rr_["dist"], rr_["road"], rr_["maxKmh"], rr_["offRoad"], rr_["frames"], rr_["nan"]))

        # 11. outer map boundary — drive off the west edge: must reset to the road, never fall into the void
        await pg.evaluate("OD.RND.freeCam=null; __rq.reset('suv', 1, false, 0); OD.placeCar(-1450, 1200, -1.5708); OD.S.camYaw = -1.5708;")
        bd = json.loads(await pg.evaluate(r"""(function(){
          OD.setKey('ArrowUp', true);
          var nan = 0, reset = 0, minY = 1e9, maxY = -1e9, notice = '', off = 0, minCarY = 1e9, minX = 1e9, prevX = OD.S.car.x;
          for (var i = 0; i < 600; i++) {
            OD.step(1 / 60);
            var s = __rq.sample(); if (s.nan) nan++;
            if (s.notice && s.notice.indexOf('맵 밖') >= 0) { reset++; notice = s.notice; }
            if (s.x > prevX + 3) { reset++; if (!notice) notice = s.notice || '(snap-back reset)'; }
            if (s.x < minX) minX = s.x;
            prevX = s.x;
            if (!s.onRoad) off++;
            if (s.carY < minCarY) minCarY = s.carY;
            var d = Math.abs(s.carY - s.ter); if (d > maxY) maxY = d;
          }
          OD.setKey('ArrowUp', false);
          var e = __rq.sample();
          return JSON.stringify({ nan: nan, resetNotice: reset, notice: notice, offRoad: off, minX: Math.round(minX), minCarY: minCarY, maxCarYvsTer: maxY, end: { x: Math.round(e.x), y: Math.round(e.y), road: e.road, onRoad: e.onRoad } });
        })()"""))
        tour["boundary"] = bd
        print("   boundary:", json.dumps(bd))
        await grab(pg, "r12_qa_boundary.png", wait=550)
        check(bd["nan"] == 0 and bd["resetNotice"] >= 1 and bd["minX"] >= -1495 and bd["end"]["x"] > -1489 and bd["maxCarYvsTer"] < 12,
              "map boundary: driving west off the edge (min x %d vs edge ~-1489) triggers '%s' and snaps the car back (%d frames with the notice, ends inside at %.0f, %.0f), car never leaves the terrain (max |carY−TER| %.1f m), NaN %d" % (bd["minX"], bd["notice"], bd["resetNotice"], bd["end"]["x"], bd["end"]["y"], bd["maxCarYvsTer"], bd["nan"]))

        def final_checks(tag):
            if lost["seen"]:
                # after the headless context loss, three.js re-validates programs and logs "Shader Error ... VALIDATE_STATUS false"
                # with an empty info log — those are artifacts of the dropped SwiftShader context, not page errors of the game
                keep = []
                for e in errs:
                    if e.startswith("CONSOLE") and ("WebGLProgram" in e or "VALIDATE_STATUS" in e):
                        sw_errs.append(e[:120])
                    else:
                        keep.append(e)
                errs[:] = keep
            ext = [u for u in reqs if not u.startswith("file://")]
            check(len(ext) == 0, "0 external requests (%d total, all file://)" % len(reqs))
            check(len(errs) == 0, "0 page/console errors (%s)" % (errs[:3],))
            if sw_errs or lost["seen"]:
                print("   note: headless SwiftShader dropped the WebGL context once during the long tour (three.js logged 'Context Lost' -> 'Context Restored'); %d shader re-validate console errors appeared only after that loss (not counted above)" % len(sw_errs))
            fails = [m for ok, m in results if not ok]
            print("\nROUND 12 QA %s %s (%d checks, %d failed)" % (tag, "PASSED" if not fails else "FAILED", len(results), len(fails)))
            for m in fails:
                print("  - " + m)
            return fails

        if a.skip_c:
            fails = final_checks("(A fixes + B tour)")
            await b.close()
            return 1 if fails else 0

        # =====================================================================================
        _el("tour done")
        print("== C. PROOF SHOTS 4-6 (fresh pages: clean WebGL context, verified non-blank frames) ==")
        # SHOT 4 — 온양온천역 at dusk (N)
        DUSK_JS = ("(function(){ OD.setCar('suv', false); OD.setTimePhase(1); OD.setRain(false); OD.startGame('free'); OD.setView(1); OD.RND.freeCam = null; "
                   "OD.RND.freeCam = { p: [590, 14, 330], t: [616, 9.0, 404], fov: 55 }; })()")
        ok4, m4, e4 = await fresh_shot(ctx, url, "r12_station_dusk.png", DUSK_JS, valid=(60, 170))
        errs.extend(e4)
        check(ok4, "r12_station_dusk.png: dusk (N) sky + elevated 온양온천역 station/signs rendered cleanly (frame mean %.0f)" % m4)
        # SHOT 5 — 회전교차로 mid-lap (chase view, 5.5 s into a lap on the ring)
        RING_JS = "(function(){ __rq.reset('suv', 1, false, 0); __rq.ring(330); })()"
        ok5, m5, e5 = await fresh_shot(ctx, url, "r12_tunnel_or_roundabout.png", RING_JS, valid=(40, 200))
        errs.extend(e5)
        check(ok5, "r12_tunnel_or_roundabout.png: roundabout mid-lap chase frame rendered cleanly (frame mean %.0f)" % m5)
        # SHOT 6 — 금곡초등학교 with the sedan (V)
        GEUM_JS = ("(function(){ __rq.reset('suv', 1, false, 0); OD.setKey('KeyV', true); OD.setKey('KeyV', false); OD.startGame('free'); OD.setView(1); OD.RND.freeCam = null; "
                   "OD.placeCar(4072.2, -3791.3, -0.895); OD.S.camYaw = -0.895; OD.S.noticeT = 0; OD.S.notice = ''; "
                   "OD.setKey('ArrowUp', true); for (var i = 0; i < 290; i++) OD.step(1 / 60); OD.setKey('ArrowUp', false); })()")
        ok6, m6, e6 = await fresh_shot(ctx, url, "r12_geumgok_sedan.png", GEUM_JS, valid=(40, 200))
        errs.extend(e6)
        check(ok6, "r12_geumgok_sedan.png: Geumgok Elementary gate/school-zone decal with the sedan rendered cleanly (frame mean %.0f)" % m6)

        # stats after all shots
        stt = json.loads(await pg.evaluate("JSON.stringify(OD.stats())"))
        print("stats (end):", stt)
        check(stt["calls"] <= 210 and stt["tris"] <= 1550000, "final frame within budget (%d calls, %d tris)" % (stt["calls"], stt["tris"]))

        fails = final_checks("(full run)")
        await b.close()
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
