#!/usr/bin/env python3
"""Render real game frames to PNGs through the quickjs harness + Pillow rasteriser."""
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import jsrun, raster

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTDIR = os.path.join(ROOT, 'shots')
os.makedirs(OUTDIR, exist_ok=True)


def shot(name, W, H, js, out_ops=None):
    ctx = jsrun.new_ctx(W, H)
    ctx.eval(js)
    ctx.eval("OD.render();")
    ops = jsrun.ops(ctx)
    path = os.path.join(OUTDIR, name)
    t = time.time()
    raster.raster(ops, W, H, path)
    print('%-28s ops=%5d  %.1fs' % (name, len(ops), time.time() - t))
    if out_ops:
        import json
        json.dump(ops, open(out_ops, 'w'))
    return ctx, ops


START_DRIVE = "OD.startGame('free');"

SHOTS = [
    # 1. start view at Onyangoncheon station (hood view, day)
    ('01_start_station.png', 960, 540, START_DRIVE),
    # 2. driving along the main street (Oncheon-daero) toward the hot-spring area
    ('02_main_street.png', 960, 540, START_DRIVE + "OD.setKey('ArrowUp',true); for(var i=0;i<200;i++) OD.step(1/60);"),
    # 3. signalised junction near the station
    ('03_junction_signals.png', 960, 540,
     "OD.placeCar(588,-296, Math.atan2(62,-14)); OD.startGame('free'); OD.placeCar(588,-296, Math.atan2(62,-14)); OD.setKey('ArrowUp',true); for(var i=0;i<70;i++) OD.step(1/60);"),
    # 4. the stream Oncheoncheon and a bridge (Beonyeong-ro)
    ('04_stream_bridge.png', 960, 540,
     "OD.startGame('free'); OD.placeCar(337,272, Math.atan2(22.7,-1.5)); OD.setKey('ArrowUp',true); for(var i=0;i<110;i++) OD.step(1/60);"),
    # 5. chase view while driving
    ('05_chase_view.png', 960, 540,
     START_DRIVE + "OD.setView(1); OD.setKey('ArrowUp',true); for(var i=0;i<190;i++) OD.step(1/60);"),
    # 6. night mode
    ('06_night.png', 960, 540,
     START_DRIVE + "OD.toggleNight(); OD.setKey('ArrowUp',true); for(var i=0;i<130;i++) OD.step(1/60);"),
    # 7. mission mode HUD + minimap
    ('07_mission_hud.png', 960, 540,
     "OD.startGame('mission'); OD.setKey('ArrowUp',true); for(var i=0;i<120;i++) OD.step(1/60);"),
    # 8. phone portrait (hood view)
    ('08_phone.png', 390, 844, START_DRIVE + "OD.setKey('ArrowUp',true); for(var i=0;i<120;i++) OD.step(1/60);"),
]


if __name__ == '__main__':
    only = sys.argv[1:] if len(sys.argv) > 1 else None
    for name, W, H, js in SHOTS:
        if only and not any(o in name for o in only):
            continue
        shot(name, W, H, js)
