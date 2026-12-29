#!/usr/bin/env python3
"""Round 8 steering / chase-camera diagnostic (quickjs, headless logic only).
Prints a step response of steer angle, yaw rate, chase-camera lag and heading during a right turn at 40 km/h,
a low-speed roundabout-rate turn, a release, and a reverse turn. Usage: python3 tools/r8_steer_diag.py [--src game3d.js]"""
import argparse, json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import jsrun3d as jsrun

def run(file_name):
    ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    import quickjs
    ctx = quickjs.Context()
    ctx.eval("""
var window = globalThis;
window.localStorage = { _d: {}, getItem: function(k){ return this._d.hasOwnProperty(k) ? this._d[k] : null; },
  setItem: function(k, v){ this._d[k] = String(v); }, removeItem: function(k){ delete this._d[k]; } };
function requestAnimationFrame(){}
""")
    ctx.eval(open(os.path.join(ROOT, 'src', 'data.js'), encoding='utf-8').read())
    ctx.eval(open(os.path.join(ROOT, 'src', file_name), encoding='utf-8').read())
    ctx.eval("OD.init({W:1280,H:720,headless:true});")
    out = {}
    # 1) 40 km/h right-turn step + release
    ctx.eval("""
(function(){
  OD.startGame('free');
  var c = OD.S.car;
  c.v = 40 / 3.6; c.steer = 0; c.slip = 0; c.accel = 0; OD.S.camYaw = c.a;
  window.__log = [];
  function snap(tag){
    var ca = c.a - OD.S.camYaw; while (ca > Math.PI) ca -= 6.2831853; while (ca < -Math.PI) ca += 6.2831853;
    window.__log.push({ tag: tag, t: +(OD.S.t).toFixed(2), steer: +(c.steer).toFixed(4), yawRate: +(c.yawRate || 0).toFixed(4),
      camLag: +ca.toFixed(4), heading: +c.a.toFixed(4), v: +c.v.toFixed(2), slip: +(c.slip || 0).toFixed(4) });
  }
  OD.setKey('ArrowRight', true);
  snap('t0');
  for (var i = 1; i <= 60; i++) { OD.step(1/60); if (i % 6 === 0) snap('hold'); }
  OD.setKey('ArrowRight', false);
  for (var j = 1; j <= 60; j++) { OD.step(1/60); if (j % 6 === 0) snap('rel'); }
})();
""")
    out['turn40'] = json.loads(ctx.eval("JSON.stringify(window.__log)"))
    # 2) low-speed 5.2 m/s steady turn (roundabout speed)
    ctx.eval("""
(function(){
  OD.startGame('free'); var c = OD.S.car; c.v = 5.2; c.steer = 0; c.slip = 0; OD.S.camYaw = c.a;
  OD.setKey('ArrowRight', true); OD.setKey('ArrowUp', true);
  for (var i = 0; i < 180; i++) OD.step(1/60);
  window.__low = { steer: c.steer, yawRate: c.yawRate, radius: Math.abs(c.v / (c.yawRate || 1e-9)), v: c.v };
  OD.setKey('ArrowRight', false); OD.setKey('ArrowUp', false);
})();
""")
    out['lowSpeed'] = json.loads(ctx.eval("JSON.stringify(window.__low)"))
    # 3) reverse: steer right while reversing -> nose left (heading decreases)
    ctx.eval("""
(function(){
  OD.startGame('free'); var c = OD.S.car; c.v = -3; c.steer = 0; c.slip = 0; OD.S.camYaw = c.a;
  var a0 = c.a; OD.setKey('ArrowRight', true);
  for (var i = 0; i < 60; i++) OD.step(1/60);
  window.__rev = { da: c.a - a0, steer: c.steer, yawRate: c.yawRate };
  OD.setKey('ArrowRight', false);
})();
""")
    out['reverse'] = json.loads(ctx.eval("JSON.stringify(window.__rev)"))
    return out

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default='game3d.js')
    ap.add_argument('--brief', action='store_true')
    a = ap.parse_args()
    r = run(a.src)
    if a.brief:
        print('40km/h right-turn step:')
        for row in r['turn40']:
            print('  t=%-5s %-4s steer=%.4f yaw=%.4f lag=%.4f head=%.4f v=%.1f slip=%.4f' % (row['t'], row['tag'], row['steer'], row['yawRate'], row['camLag'], row['heading'], row['v'], row['slip']))
        print('low speed 5.2 m/s:', r['lowSpeed'])
        print('reverse right-steer:', r['reverse'])
    else:
        print(json.dumps(r, ensure_ascii=False))
