"""quickjs harness for the 3D build's logic tests (no browser, no three.js, no DOM)."""
import json, os, quickjs

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src')


def new_ctx(W=1280, H=720, game=True, data='data.js'):
    ctx = quickjs.Context()
    ctx.eval("""
var window = globalThis;
window.localStorage = { _d: {}, getItem: function(k){ return this._d.hasOwnProperty(k) ? this._d[k] : null; },
  setItem: function(k, v){ this._d[k] = String(v); }, removeItem: function(k){ delete this._d[k]; } };
function requestAnimationFrame(){}
""")
    ctx.eval(open(os.path.join(SRC, data), encoding='utf-8').read())
    if game:
        ctx.eval(open(os.path.join(SRC, 'game3d.js'), encoding='utf-8').read())
        ctx.eval("OD.init({W:%d,H:%d,headless:true});" % (W, H))
    return ctx


def step(ctx, n=1, dt=1 / 60.0):
    for _ in range(n):
        ctx.eval("OD.step(%r);" % dt)


def key(ctx, code, down=True):
    ctx.eval("OD.setKey(%s, %s);" % (json.dumps(code), 'true' if down else 'false'))
