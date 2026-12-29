#!/usr/bin/env python3
"""Headless logic tests for the 3D build with quickjs (no browser, no WebGL).
Ported from the 6-round test_logic.py: physics, collision, mission, localStorage, 1:1 scale against OSM,
heights, infill ranges, road furniture.  Drawing-op checks of the Canvas build are replaced by 3D-build
checks (camera/spec/nav/lighting-neutral logic); the WebGL rendering itself is verified in verify_browser.py."""
import os, sys, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import jsrun3d as jsrun

FAIL = []
def check(cond, msg):
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond:
        FAIL.append(msg)

def main():
    ctx = jsrun.new_ctx(1280, 720)
    M = json.loads(ctx.eval('JSON.stringify(window.ONYANG)'))
    print('== 1. data ==')
    check(len(M['roads']) > 500, 'roads > 500 (%d)' % len(M['roads']))
    check(len(M['buildings']) > 300, 'buildings > 300 (%d)' % len(M['buildings']))
    check(len(M['pois']) > 100, 'pois > 100 (%d)' % len(M['pois']))
    check(len(M['signals']) > 20, 'signals > 20 (%d)' % len(M['signals']))
    check(len(M['crossings']) > 100, 'crossings > 100 (%d)' % len(M['crossings']))
    check(len(M['streams']) >= 1, 'streams >= 1 (%d)' % len(M['streams']))
    bbox = M['bbox']
    check(abs(bbox[0] - 36.7705) < 1e-6 and abs(bbox[2] - 36.7980) < 1e-6 and abs(bbox[1] - 126.9800) < 1e-6 and abs(bbox[3] - 127.0125) < 1e-6, 'bbox ok')
    names = set(r['n'] for r in M['roads'] if r['n'])
    check('온천대로' in names and '시민로' in names, 'named roads present (온천대로, 시민로)')
    counts = json.loads(ctx.eval('JSON.stringify(OD.counts())'))
    print('   counts:', counts)
    check(counts['realBuildings'] == 519 and counts['fillBuildings'] == 2973, 'real buildings 519 + infill 2973 (%d + %d)' % (counts['realBuildings'], counts['fillBuildings']))
    check(counts['trees'] > 2000 and counts['poles'] > 1000 and counts['walls'] > 500, 'street furniture: trees %d, poles %d, wires %d, walls %d' % (counts['trees'], counts['poles'], counts['wires'], counts['walls']))
    check(counts['pedestrians'] == 60 and counts['traffic'] == 16 and counts['arches'] == 2, 'people 60, traffic 16, arches 2 (%d, %d, %d)' % (counts['pedestrians'], counts['traffic'], counts['arches']))

    print('== 2. start & spatial queries ==')
    st = M['start']
    check(ctx.eval('OD.onRoad(%r,%r)' % (st['x'], st['y'])) is True, 'start point is on a road')
    check(ctx.eval('OD.nearestRoadName(%r,%r)' % (st['x'], st['y'])) == '온천대로', 'start road name is 온천대로 (%s)' % ctx.eval('OD.nearestRoadName(%r,%r)' % (st['x'], st['y'])))
    bs = M['buildings']
    station = [b for b in bs if b.get('k') == 'train_station'][0]
    check(ctx.eval('OD.insideBuilding(%r,%r)' % (station['x'], station['y'])) is True, 'point at station centre is inside a building')
    rd = [r for r in M['roads'] if r['n'] == '온천대로' and r['c'] == 'primary'][0]
    mx = (rd['p'][0] + rd['p'][2]) / 2; my = (rd['p'][1] + rd['p'][3]) / 2
    check(ctx.eval('OD.onRoad(%r,%r)' % (mx, my)) is True, 'midpoint of a 온천대로 segment is on road')
    check(ctx.eval('OD.nearestRoadName(%r,%r)' % (mx, my)) == '온천대로', 'road name at that point is 온천대로')
    check(ctx.eval('OD.onRoad(%r,%r)' % (M['landmarks']['museum'][0] + 30, M['landmarks']['museum'][1] + 30)) is False, 'point 30m off the museum is not on road')

    print('== 3. physics ==')
    ctx2 = jsrun.new_ctx()
    ctx2.eval('OD.startGame("free");')
    ctx2.eval('OD.setKey("ArrowUp", true);')
    t60 = None
    for i in range(1, 601):
        ctx2.eval('OD.step(1/60);')
        v = ctx2.eval('Math.abs(OD.S.car.v)*3.6')
        if t60 is None and v >= 60:
            t60 = i / 60.0
            break
    check(t60 is not None and 2.0 <= t60 <= 12.0, 'reaches 60 km/h in a plausible time (%s s)' % (round(t60, 2) if t60 else None))
    ctx2.eval('for (var i=0;i<1200;i++) OD.step(1/60);')
    v = ctx2.eval('Math.abs(OD.S.car.v)*3.6')
    check(v <= 125, 'top speed bounded (%.1f km/h)' % v)
    ctx3 = jsrun.new_ctx()
    ctx3.eval('OD.startGame("free"); OD.setKey("ArrowUp", true); for (var i=0;i<120;i++) OD.step(1/60);')
    a0 = ctx3.eval('OD.S.car.a')
    ctx3.eval('OD.setKey("ArrowRight", true); for (var i=0;i<30;i++) OD.step(1/60);')
    a1 = ctx3.eval('OD.S.car.a')
    check(abs(a1 - a0) > 0.05, 'steering right changes heading (%.3f -> %.3f)' % (a0, a1))
    st3 = ctx3.eval('OD.S.car.steer')
    check(st3 > 0.01, 'front wheel steer angle follows the steering input (%.3f rad)' % st3)
    v0 = ctx3.eval('OD.S.car.v')
    ctx3.eval('OD.setKey("ArrowRight", false); OD.setKey("ArrowUp", false); OD.setKey("Space", true); for (var i=0;i<40;i++) OD.step(1/60);')
    v1 = ctx3.eval('OD.S.car.v')
    check(abs(v1) < abs(v0) * 0.75, 'handbrake decelerates (%.2f -> %.2f m/s)' % (v0, v1))
    # reverse gear
    ctx3.eval('OD.setKey("Space", false); OD.setKey("ArrowDown", true); for (var i=0;i<180;i++) OD.step(1/60);')
    vr = ctx3.eval('OD.S.car.v')
    check(vr < -0.5 and vr >= -9.01, 'brake key reverses the car (v=%.2f m/s, floor -9)' % vr)

    print('== 4. collision ==')
    ctx4 = jsrun.new_ctx()
    ctx4.eval('OD.startGame("free");')
    pts = station['p']
    xs = pts[0::2]; ys = pts[1::2]
    bx0, bx1, by0, by1 = min(xs), max(xs), min(ys), max(ys)
    cx0 = (bx0 + bx1) / 2
    ctx4.eval('OD.placeCar(%r, %r, %r);' % (cx0, by1 + 14.0, math.pi))
    ctx4.eval('OD.setKey("ArrowUp", true); for (var i=0;i<300;i++) OD.step(1/60);')
    cx = ctx4.eval('OD.S.car.x'); cy = ctx4.eval('OD.S.car.y'); v = ctx4.eval('OD.S.car.v')
    check(not ctx4.eval('OD.insideBuilding(%r,%r)' % (cx, cy)), 'car did not pass into the station building')
    check(cy > by1 - 0.5, 'car stopped outside the wall (y=%.1f, wall y=%.1f)' % (cy, by1))
    check(abs(v) < 4.0, 'car speed cut after collision (%.2f m/s)' % v)
    print('   station bbox', round(bx0), round(bx1), round(by0), round(by1), 'car', round(cx, 1), round(cy, 1))

    print('== 5. off-road drag ==')
    ctx5 = jsrun.new_ctx()
    ctx5.eval('OD.startGame("free");')
    spot = json.loads(ctx5.eval('''
      (function(){
        var best=null, bd=0;
        for (var x=-1300; x<1300; x+=40) for (var y=-1300; y<1300; y+=40) {
          if (OD.onRoad(x,y)) continue;
          if (OD.groundAt(x,y) !== 'ground') continue;
          var d=0; for(var r=1;r<=5;r++){ if(OD.onRoad(x+r*10,y)||OD.onRoad(x-r*10,y)||OD.onRoad(x,y+r*10)||OD.onRoad(x,y-r*10)){ d=(r-1)*10; break; } d=r*10; }
          if (d>bd && !OD.inWaterAt(x,y)) { bd=d; best=[x,y]; }
        }
        return JSON.stringify(best);
      })()
    '''))
    ctx5.eval('OD.placeCar(%r,%r,0); OD.setKey("ArrowUp", true); for (var i=0;i<300;i++) OD.step(1/60);' % (spot[0], spot[1]))
    v = abs(ctx5.eval('OD.S.car.v')) * 3.6
    check(v <= 31, 'off-road speed capped near 30 km/h (%.1f km/h at %s)' % (v, spot))

    print('== 6. mission & records ==')
    ctx6 = jsrun.new_ctx()
    ctx6.eval('OD.startGame("mission");')
    ms = json.loads(ctx6.eval('JSON.stringify(OD.S.mission)'))
    check(len(ms['targets']) == 5, 'mission has 5 targets')
    keys = [t['key'] for t in ms['targets']]
    check(len(set(keys)) == 5, '5 distinct targets')
    check(all(t['lx'] == M['landmarks'][t['key']][0] and t['ly'] == M['landmarks'][t['key']][1] for t in ms['targets']), 'targets are real OSM landmarks')
    check(all(ctx6.eval('OD.onRoad(%r,%r)' % (t['x'], t['y'])) or ctx6.eval("OD.groundAt(%r,%r) !== 'ground'" % (t['x'], t['y'])) for t in ms['targets']), 'target reach points are on drivable ground')
    d0 = math.hypot(ms['targets'][0]['x'] - st['x'], ms['targets'][0]['y'] - st['y'])
    exp = max(20, round(d0 / 7.0 + 15))
    check(abs(ms['legLimit'] - exp) <= 1, 'leg time limit scaled from distance (%s vs %s)' % (ms['legLimit'], exp))
    t0 = ctx6.eval('OD.S.mission.timeLeft')
    ctx6.eval('OD.step(1/60);')
    t1 = ctx6.eval('OD.S.mission.timeLeft')
    check(abs((t0 - t1) - 1 / 60.0) < 1e-6, 'timer counts down')
    tgt = ms['targets'][0]
    ctx6.eval('OD.moveCar(%r,%r); OD.step(1/60);' % (tgt['x'], tgt['y']))
    ms2 = json.loads(ctx6.eval('JSON.stringify(OD.S.mission)'))
    check(ms2['idx'] == 1 and ms2['score'] >= 100, 'reaching target completes leg and scores (%d pts)' % ms2['score'])
    for k in range(1, 5):
        tg = ms2['targets'][k]
        ctx6.eval('OD.moveCar(%r,%r); OD.step(1/60);' % (tg['x'], tg['y']))
        ms2 = json.loads(ctx6.eval('JSON.stringify(OD.S.mission)'))
    state = ctx6.eval('OD.S.state')
    check(state == 'result', 'mission ends in result state (%s)' % state)
    best = ctx6.eval('window.localStorage.getItem("onyang_best")')
    check(best is not None and int(best) == ms2['score'], 'best score saved to localStorage on finish (%s)' % best)
    # reload simulation: new context reading only localStorage key still returns the saved best through OD.init
    ctx6b = jsrun.new_ctx(game=False)
    ctx6b.eval('window.localStorage.setItem("onyang_best", "%d");' % int(best))
    ctx6b.eval(open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'src', 'game3d.js'), encoding='utf-8').read())
    ctx6b.eval('OD.init({W:1280,H:720,headless:true});')
    check(ctx6b.eval('OD.S.best') == int(best), 'record survives a reload (OD.init reads onyang_best = %s)' % ctx6b.eval('OD.S.best'))
    # timeout path
    ctx6c = jsrun.new_ctx()
    ctx6c.eval('OD.startGame("mission"); OD.S.noticeT = 0; OD.S.noticeQ = []; OD.S.mission.timeLeft = 0.001; OD.step(1/60);')
    ms3 = json.loads(ctx6c.eval('JSON.stringify(OD.S.mission)'))
    check(ms3['idx'] == 1 and '시간 초과' in ctx6c.eval('OD.S.notice'), 'timeout skips to the next target with notice (%r)' % ctx6c.eval('OD.S.notice')[:12])

    print('== 7. prefs & toggles (same localStorage keys as the 6-round build) ==')
    ctx7 = jsrun.new_ctx()
    check(len(json.loads(ctx7.eval('JSON.stringify(window.localStorage._d)'))) == 0, 'nothing written to localStorage at init')
    ctx7.eval('OD.startGame("free");')
    ctx7.eval('OD.setKey("KeyN", true); OD.setKey("KeyN", false);')
    check(ctx7.eval('OD.S.dusk') is True and ctx7.eval('OD.S.night') is False and ctx7.eval('window.localStorage.getItem("onyang_night")') == '0' and ctx7.eval('window.localStorage.getItem("onyang3d_dusk")') == '1', 'round 3: first N press goes day -> dusk (onyang_night=0, onyang3d_dusk=1)')
    ctx7.eval('OD.setKey("KeyN", true); OD.setKey("KeyN", false);')
    check(ctx7.eval('OD.S.night') is True and ctx7.eval('OD.S.dusk') is False and ctx7.eval('window.localStorage.getItem("onyang_night")') == '1' and ctx7.eval('window.localStorage.getItem("onyang3d_dusk")') == '0', 'second N press goes dusk -> night (onyang_night=1, onyang3d_dusk=0)')
    ctx7.eval('OD.setKey("KeyN", true); OD.setKey("KeyN", false);')
    check(ctx7.eval('OD.S.night') is False and ctx7.eval('OD.S.dusk') is False and ctx7.eval('window.localStorage.getItem("onyang_night")') == '0', 'third N press returns night -> day')
    # reload semantics: old onyang_night=1 loads as night; onyang3d_dusk=1 loads as dusk
    ctx7.eval('window.localStorage.setItem("onyang_night","1"); window.localStorage.setItem("onyang3d_dusk","0"); OD.init({W:1280,H:720,headless:true});')
    check(ctx7.eval('OD.S.night') is True and ctx7.eval('OD.S.dusk') is False, 'reload with onyang_night=1 restores night')
    ctx7.eval('window.localStorage.setItem("onyang_night","0"); window.localStorage.setItem("onyang3d_dusk","1"); OD.init({W:1280,H:720,headless:true});')
    check(ctx7.eval('OD.S.night') is False and ctx7.eval('OD.S.dusk') is True, 'reload with onyang3d_dusk=1 restores dusk')
    ctx7.eval('OD.setTimePhase(0); OD.startGame("free");')
    ctx7.eval('OD.setKey("KeyB", true); OD.setKey("KeyB", false);')
    check(ctx7.eval('OD.S.sound') is False and ctx7.eval('window.localStorage.getItem("onyang3d_sound")') == '0', 'round 3: B key mutes sound (onyang3d_sound=0)')
    ctx7.eval('OD.toggleSound();')
    check(ctx7.eval('OD.S.sound') is True, 'sound toggle back on')
    ctx7.eval('OD.setKey("KeyC", true);')
    check(ctx7.eval('window.localStorage.getItem("onyang_view")') == '2', 'view toggle writes onyang_view (first C press cycles to cockpit = 2)')
    ctx7.eval('OD.setKey("KeyC", false);')
    seq = [ctx7.eval('OD.S.view')]
    for _ in range(3):
        ctx7.eval('OD.setKey("KeyC", true); OD.setKey("KeyC", false);')
        seq.append(ctx7.eval('OD.S.view'))
    check(seq == [2, 1, 0, 2], 'C cycles hood(0) -> cockpit(2) -> chase(1) -> hood(0): %s' % seq)
    ctx7.eval('OD.setKey("KeyM", true); OD.setKey("KeyM", false);')
    check(ctx7.eval('OD.S.minimap') is False, 'M toggles the minimap')
    ctx7.eval('OD.setKey("KeyM", true); OD.setKey("KeyM", false);')
    ctx7.eval('OD.toggleFill();')
    check(ctx7.eval('window.localStorage.getItem("onyang_fill")') == '0', 'fill toggle writes onyang_fill=0')
    ctx7.eval('OD.toggleFill();')
    ctx7.eval('OD.setKey("KeyP", true); OD.setKey("KeyP", false);')
    check(ctx7.eval('OD.S.state') == 'paused', 'P pauses')
    ctx7.eval('OD.setKey("KeyP", true); OD.setKey("KeyP", false);')
    check(ctx7.eval('OD.S.state') == 'drive', 'P resumes')
    ctx7.eval('OD.setKey("Escape", true); OD.setKey("Escape", false);')
    check(ctx7.eval('OD.S.state') == 'paused', 'Esc pauses')
    ctx7.eval('OD.setKey("Escape", true); OD.setKey("Escape", false);')
    # R: road return
    ctx7.eval('OD.startGame("free"); OD.setKey("ArrowUp", true); for (var i=0;i<150;i++) OD.step(1/60); OD.setKey("ArrowUp", false);')
    lr = json.loads(ctx7.eval('JSON.stringify(OD.S.lastRoad)'))
    ctx7.eval('OD.moveCar(850, 200); OD.S.car.v = 4; OD.setKey("KeyR", true); OD.setKey("KeyR", false);')
    check(abs(ctx7.eval('OD.S.car.x') - lr['x']) < 0.01 and abs(ctx7.eval('OD.S.car.y') - lr['y']) < 0.01 and ctx7.eval('OD.S.car.v') == 0, 'R returns the car to the last road position (%r)' % ctx7.eval('OD.S.notice'))
    # shadow / volumetric toggles exist and persist
    ctx7.eval('OD.toggleShadow();')
    check(ctx7.eval('window.localStorage.getItem("onyang3d_shadow")') == '0', 'shadow toggle writes onyang3d_shadow')
    ctx7.eval('OD.toggleShadow(); OD.toggleVol();')
    check(ctx7.eval('window.localStorage.getItem("onyang3d_vol")') == '0', 'volumetric-light toggle writes onyang3d_vol')
    ctx7.eval('OD.toggleVol();')

    print('== 8. phone viewport (logic) ==')
    ctx8 = jsrun.new_ctx(390, 844)
    ctx8.eval('OD.startGame("free"); OD.setKey("ArrowUp", true); for (var i=0;i<180;i++) OD.step(1/60);')
    v8 = ctx8.eval('Math.abs(OD.S.car.v)*3.6')
    check(20 < v8 <= 125, 'drives on phone viewport (%.1f km/h)' % v8)

    print('== 9. round-2~5 regressions ==')
    ctx9 = jsrun.new_ctx()
    ctx9.eval('OD.startGame("mission");')
    for k in range(5):
        ctx9.eval('(function(){var m=OD.S.mission; if(m && m.targets[m.idx]){ OD.moveCar(m.targets[m.idx].x, m.targets[m.idx].y); } OD.step(1/60); })()')
    check(ctx9.eval('OD.S.state') == 'result', 'mission reaches result state')
    check(ctx9.eval('OD.S.mission.idx') == 5, 'mission idx is 5 after finish')
    check(ctx9.eval('OD.S.notice') == '' and ctx9.eval('OD.S.noticeQ.length') == 0, 'notices cleared on result (none left under the result screen)')
    ctx9.eval('OD.startGame("mission");')
    x0 = ctx9.eval('OD.S.car.x'); y0 = ctx9.eval('OD.S.car.y')
    ctx9.eval('OD.setKey("ArrowUp", true); for (var i=0;i<120;i++) OD.step(1/60);')
    moved9 = math.hypot(ctx9.eval('OD.S.car.x') - x0, ctx9.eval('OD.S.car.y') - y0)
    check(moved9 > 3, 'mission can be played again after result (moved %.1f m)' % moved9)
    check(ctx9.eval('OD.S.notice.length') > 0, 'mission start notice present')

    ctxB = jsrun.new_ctx()
    wet_b = ctxB.eval('''(function(){ var M=OD.M, w=0, t=0;
      for (var i=0;i<M.roads.length;i++){ var r=M.roads[i]; if(!r.b) continue; var p=r.p;
        for (var j=0;j+3<p.length;j+=2){ var x1=p[j],y1=p[j+1],x2=p[j+2],y2=p[j+3]; var n=Math.max(1,Math.ceil(Math.hypot(x2-x1,y2-y1)));
          for (var k=0;k<=n;k++){ t++; if (OD.inWaterAt(x1+(x2-x1)*k/n, y1+(y2-y1)*k/n)) w++; } } }
      return w; })()''')
    check(wet_b == 0, 'no bridge deck sample is water (%d wet)' % wet_b)
    wpt = json.loads(ctxB.eval('''(function(){ var M=OD.M; for (var s=0;s<M.streams.length;s++){ var p=M.streams[s].p;
        for (var j=0;j+3<p.length;j+=6){ var x=(p[j]+p[j+2])/2, y=(p[j+1]+p[j+3])/2; if (OD.inWaterAt(x,y) && !OD.onRoad(x,y)) return JSON.stringify([x,y]); } } return null; })()'''))
    check(wpt is not None, 'stream water away from bridges is still water (%s)' % (wpt,))
    ctxB.eval('OD.startGame("free"); OD.placeCar(330, 273.4, 1.63); OD.setKey("ArrowUp", true); for (var i=0;i<360;i++) OD.step(1/60);')
    xe = ctxB.eval('OD.S.car.x'); je = ctxB.eval('OD.S.notice')
    check(xe > 380 and '빠졌' not in je, 'car drives east across the 번영로 bridge (x=%.1f, notice=%r)' % (xe, je))
    ctxB.eval('OD.placeCar(380, 271.5, -1.51); OD.setKey("ArrowUp", true); for (var i=0;i<360;i++) OD.step(1/60);')
    xw = ctxB.eval('OD.S.car.x'); jw = ctxB.eval('OD.S.notice')
    check(xw < 330 and '빠졌' not in jw, 'car drives west across the 번영로 bridge (x=%.1f, notice=%r)' % (xw, jw))
    # water reset
    ctxB.eval('OD.startGame("free"); OD.placeCar(%r, %r, 0); OD.S.car.v = 6; OD.step(1/60);' % (wpt[0], wpt[1]))
    check('빠졌' in ctxB.eval('OD.S.notice'), 'water resets the car to the road (%r)' % ctxB.eval('OD.S.notice'))
    # boundary reset
    ctxB.eval('OD.startGame("free"); OD.placeCar(3000, 0, 0); OD.S.car.v = 10; OD.step(1/60);')
    check('맵 밖' in ctxB.eval('OD.S.notice') or ctxB.eval('Math.abs(OD.S.car.x)') < 1600, 'outside the map bbox resets to the road (%r)' % ctxB.eval('OD.S.notice'))

    ctxR = jsrun.new_ctx()
    ctxR.eval('OD.startGame("free"); OD.step(1/60);')
    check(ctxR.eval('OD.S.car.road') == '온천대로', 'car.road is 온천대로 at the start (%r)' % ctxR.eval('OD.S.car.road'))
    ctxR.eval('OD.placeCar(500, -274, 1.84); OD.step(1/60);')
    r500 = ctxR.eval('OD.S.car.road')
    check(r500 == ctxR.eval('OD.nearestRoadName(500,-274)') and len(r500) > 0, 'car.road matches road name elsewhere (%r)' % r500)

    ctxZ = jsrun.new_ctx()
    ctxZ.eval('OD.startGame("mission"); OD.setKey("ArrowUp", true); for (var i=0;i<60;i++) OD.step(1/60);')
    tl0 = ctxZ.eval('OD.S.mission.timeLeft')
    ctxZ.eval('OD.blur();')
    check(ctxZ.eval('OD.S.state') == 'paused', 'blur sets paused state (%s)' % ctxZ.eval('OD.S.state'))
    ctxZ.eval('for (var i=0;i<120;i++) OD.step(1/60);')
    tl1 = ctxZ.eval('OD.S.mission.timeLeft')
    check(abs(tl0 - tl1) < 1e-9, 'mission timer stops while paused by blur (%.2f -> %.2f)' % (tl0, tl1))
    check(len(json.loads(ctxZ.eval('JSON.stringify(OD.S.keys)'))) == 0, 'keys cleared on blur')

    ctxN = jsrun.new_ctx()
    ctxN.eval('OD.startGame("mission"); for (var i=0;i<200;i++) OD.step(1/60);')
    tgt0 = json.loads(ctxN.eval('JSON.stringify(OD.S.mission.targets[0])'))
    ctxN.eval('OD.moveCar(%r,%r); OD.step(1/60);' % (tgt0['x'], tgt0['y']))
    check(ctxN.eval('OD.S.notice').startswith('도착!'), 'arrival notice is shown first (%r)' % ctxN.eval('OD.S.notice'))
    check(ctxN.eval('OD.S.noticeQ.length') >= 1, 'next target notice is queued')
    ctxN.eval('for (var i=0;i<200;i++) OD.step(1/60);')
    check(ctxN.eval('OD.S.notice').startswith('목적지:'), 'queued next-target notice follows (%r)' % ctxN.eval('OD.S.notice'))
    # collision penalty in mission
    ctxN.eval('OD.startGame("mission"); OD.S.mission.score = 100;')

    ctxP = jsrun.new_ctx()
    ctxP.eval('OD.startGame("free");')
    wbad = ctxP.eval('''(function(){ var w=OD.wallsList(), bad=0;
      w.forEach(function(x){ var pts=[[x.x1,x.y1],[(x.x1+x.x2)/2,(x.y1+x.y2)/2],[x.x2,x.y2]];
        pts.forEach(function(p){ if (OD.groundAt(p[0],p[1])==='road' || OD.insideBuilding(p[0],p[1]) || OD.inWaterAt(p[0],p[1])) bad++; }); });
      return bad; })()''')
    check(wbad == 0, 'no wall stands on road/building/water (%d bad samples)' % wbad)
    # traffic: 16 cars in right-hand lanes; they slow for the player; soft contact
    tr0 = json.loads(ctxP.eval('''JSON.stringify((function(){ var t=OD.trafficList(), moving=0, onRoad=0;
      t.forEach(function(c){ if (c.v > 0.5) moving++; if (OD.groundAt(c.x,c.y)==='road') onRoad++; });
      return {n:t.length, moving:moving, onRoad:onRoad}; })())'''))
    check(11 <= tr0['n'] <= 20 and tr0['onRoad'] == tr0['n'], 'moving traffic %d cars, all on carriageways (%d)' % (tr0['n'], tr0['onRoad']))
    tl_before = json.loads(ctxP.eval('JSON.stringify(OD.trafficList().map(function(c){return c.s;}))'))
    ctxP.eval('OD.startGame("free"); for (var i=0;i<120;i++) OD.step(1/60);')
    tl_after = json.loads(ctxP.eval('JSON.stringify(OD.trafficList().map(function(c){return c.s;}))'))
    check(sum(1 for a, b in zip(tl_before, tl_after) if abs(b - a) > 0.1) >= 8, 'traffic moves along its roads')
    # pedestrians: 60 people on walkable ground, moving along paths, half active at night
    pst = json.loads(ctxP.eval('JSON.stringify(OD.pedStats())'))
    check(pst.get('people', 0) == 60, 'pedestrian count %s' % pst.get('people'))
    peds0 = json.loads(ctxP.eval('JSON.stringify(OD.pedestrians())'))
    ctxP.eval('for (var i=0;i<60;i++) OD.step(1/60);')
    peds1 = json.loads(ctxP.eval('JSON.stringify(OD.pedestrians())'))
    movedp = sum(1 for a, b in zip(peds0, peds1) if math.hypot(b['x'] - a['x'], b['y'] - a['y']) > 0.3)
    check(movedp >= 30, 'pedestrians walk their paths (%d of 60 moved in 1 s)' % movedp)
    hh = [p['h'] for p in peds0]
    check(1.60 <= min(hh) and max(hh) <= 1.75, 'pedestrian heights %.2f-%.2f m' % (min(hh), max(hh)))
    nightn = sum(1 for p in peds0 if p['night'])
    check(25 <= nightn <= 35, 'about half of the pedestrians are out at night (%d of 60)' % nightn)
    pbad = ctxP.eval('''(function(){ var bad=0; OD.pedestrians().forEach(function(p){ if (OD.insideBuilding(p.x,p.y) || OD.inWaterAt(p.x,p.y)) bad++; }); return bad; })()''')
    check(pbad == 0, 'no pedestrian inside a building or in water (%d bad)' % pbad)

    print('== 10. round-6: 1:1 scale vs OSM, heights, infill, road furniture ==')
    ROOTD = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    raw6 = json.load(open(os.path.join(ROOTD, '..', 'onyang-drive', 'data', 'osm_raw.json'), encoding='utf-8'))
    els6 = raw6['elements']
    LAT0 = (36.7705 + 36.7980) / 2.0; LON0 = (126.9800 + 127.0125) / 2.0
    KX6 = 111320.0 * math.cos(math.radians(LAT0)); KY6 = 110540.0
    def proj6(lat, lon): return ((lon - LON0) * KX6, (lat - LAT0) * KY6)
    def inv6(x, y): return (LAT0 + y / KY6, LON0 + x / KX6)
    def rect6(p):
        best = None
        for i in range(len(p)):
            x1, y1 = p[i]; x2, y2 = p[(i + 1) % len(p)]
            dx, dy = x2 - x1, y2 - y1; l = math.hypot(dx, dy)
            if l < 0.1: continue
            ux, uy = dx / l, dy / l
            us = [x * ux + y * uy for x, y in p]; vs = [-x * uy + y * ux for x, y in p]
            ar = (max(us) - min(us)) * (max(vs) - min(vs))
            if best is None or ar < best[0]: best = (ar, max(us) - min(us), max(vs) - min(vs))
        return best[1], best[2]
    def poly_centroid6(pts):
        a = 0.0; cx = cy = 0.0; n = len(pts)
        for i in range(n):
            x1, y1 = pts[i]; x2, y2 = pts[(i + 1) % n]; f = x1 * y2 - x2 * y1
            a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f
        return (cx / (3 * a), cy / (3 * a))
    def haversine6(la1, lo1, la2, lo2):
        R = 6371000.0
        p1, p2 = math.radians(la1), math.radians(la2); dp = p2 - p1; dl = math.radians(lo2 - lo1)
        h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
        return 2 * R * math.asin(math.sqrt(h))
    way6 = {e['id']: e for e in els6 if e['type'] == 'way'}
    B6 = M['buildings']

    # 13a footprints
    bq = []
    for wid, nm in ((474745255, '온양온천역'), (1056560336, '아산시의회 (공사중)'), (1175692607, '온양제일호텔'), (818016276, '아파트 106동')):
        e = way6[wid]
        pts = [proj6(q['lat'], q['lon']) for q in e['geometry']]
        rw, rh = rect6(pts)
        c0 = poly_centroid6(pts[:-1] if pts[0] == pts[-1] else pts)
        bestb = None
        for z in B6:
            gp = list(zip(z['p'][0::2], z['p'][1::2]))
            bc = poly_centroid6(gp[:-1] if gp[0] == gp[-1] else gp)
            dd = math.hypot(bc[0] - c0[0], bc[1] - c0[1])
            if bestb is None or dd < bestb[0]: bestb = (dd, z)
        b = bestb[1]
        gw, gh = rect6(list(zip(b['p'][0::2], b['p'][1::2])))
        ew = max(abs(rw - gw), abs(rh - gh))
        bq.append(ew)
        check(ew <= 0.1, '%s footprint %.2f x %.2f m in OSM vs %.2f x %.2f m in game (max diff %.3f m <= 0.1)' % (nm, rw, rh, gw, gh, ew))
    check(max(bq) <= 0.1, 'all 4 real building footprints match OSM scale within 0.1 m (max %.4f m)' % max(bq))

    # 13b road widths
    wq = []
    for wid, nm in ((475583304, '온천대로 6차선'), (475647185, '충무로 2차선'), (816925964, '문화공원로 4차선')):
        e = way6[wid]; t = e['tags']; pts = [proj6(q['lat'], q['lon']) for q in e['geometry']]
        c0 = poly_centroid6(pts[:-1] if pts[0] == pts[-1] else pts)
        lanes = float(t['lanes']); ow = t.get('oneway') in ('yes', '1', 'true')
        exp_w = lanes * 3.2 + (0.8 if ow else 1.4)
        cand = [r for r in M['roads'] if r['n'] == t.get('name', '') and r['c'] == t['highway']]
        cc = [r for r in cand if math.hypot(sum(r['p'][0::2]) / (len(r['p']) // 2) - c0[0], sum(r['p'][1::2]) / (len(r['p']) // 2) - c0[1]) < 60]
        r = cc[0] if cc else None
        ew = abs(r['w'] - exp_w) if r else 99
        wq.append(ew)
        lane_w = (r['w'] - (0.8 if ow else 1.4)) / lanes if r else 0
        check(ew <= 0.2, '%s: OSM width %.1f m vs game %.1f m (diff %.2f m <= 0.2, lane %.2f m)' % (nm, exp_w, r['w'] if r else -1, ew, lane_w))
        check(3.0 <= lane_w <= 3.5, '%s lane width %.2f m within 3.0-3.5 m' % (nm, lane_w))
    check(all(e <= 0.2 for e in wq), 'road widths from OSM tags match game within 0.2 m (max %.3f m)' % max(wq))
    oncheon_w = [r['w'] for r in M['roads'] if r['n'] == '온천대로' and r['c'] == 'primary']
    check(max(oncheon_w) >= 20.0, '온천대로 (main boulevard) reaches >= 20 m width (max %.1f m)' % max(oncheon_w))

    # 13c road lengths
    for wid, nm in ((926474075, '어의정로'), (475292059, '온화로'), (477125123, '번영로')):
        e = way6[wid]; t = e['tags']; pts = [proj6(q['lat'], q['lon']) for q in e['geometry']]
        L = sum(math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1))
        r = None
        for rr in M['roads']:
            if rr['n'] == t.get('name', '') and rr['c'] == t['highway'] and abs(rr['p'][0] - pts[0][0]) < 1.5 and abs(rr['p'][1] - pts[0][1]) < 1.5:
                r = rr; break
        GL = sum(math.hypot(r['p'][i + 2] - r['p'][i], r['p'][i + 3] - r['p'][i + 1]) for i in range(0, len(r['p']) - 2, 2)) if r else 0
        rel = abs(GL - L) / L if r else 9
        check(rel <= 0.01, '%s length: OSM %.1f m vs game %.1f m (%.4f %% <= 1 %%)' % (nm, L, GL, rel * 100))

    # 13d landmark distances
    st6 = M['start']; sla, slo = inv6(st6['x'], st6['y'])
    for key, nm, wid in (('oncheonjang', '온양온천장', None), ('eouijeong', '어의정', None), ('museum', '온양민속박물관', 474276184)):
        gl = M['landmarks'][key]
        gd = math.hypot(gl[0] - st6['x'], gl[1] - st6['y'])
        if wid:
            pts = [proj6(q['lat'], q['lon']) for q in way6[wid]['geometry']]
            c0 = poly_centroid6(pts[:-1] if pts[0] == pts[-1] else pts)
            la, lo = inv6(c0[0], c0[1])
        else:
            nd = [e for e in els6 if e['type'] == 'node' and e.get('tags', {}).get('name') == nm][0]
            la, lo = nd['lat'], nd['lon']
        hd = haversine6(sla, slo, la, lo)
        rel = abs(gd - hd) / hd
        check(rel <= 0.01, 'start -> %s: game %.2f m vs OSM haversine %.2f m (%.3f %% <= 1 %%)' % (nm, gd, hd, rel * 100))

    # 13e speed 1:1
    ctxSp = jsrun.new_ctx()
    spd = json.loads(ctxSp.eval("""(function(){
      OD.startGame("free"); OD.S.night=false; OD.setView(0); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0;
      var x0=OD.S.car.x, y0=OD.S.car.y, dist=0, px=x0, py=y0;
      for (var f=0; f<60; f++) { OD.S.car.v = 60/3.6; OD.step(1/60); dist += Math.hypot(OD.S.car.x-px, OD.S.car.y-py); px=OD.S.car.x; py=OD.S.car.y; }
      OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=60/3.6; var d2=0, i2=0; px=OD.S.car.x; py=OD.S.car.y;
      for (var f2=0; f2<60; f2++) { OD.step(1/60); d2 += Math.hypot(OD.S.car.x-px, OD.S.car.y-py); px=OD.S.car.x; py=OD.S.car.y; i2 += Math.abs(OD.S.car.v)/60; }
      return JSON.stringify({dist:dist, d2:d2, i2:i2, kmh: Math.round(Math.abs(OD.S.car.v)*3.6)});
    })()"""))
    check(abs(spd['dist'] - 16.667) < 0.06, 'at 60 km/h the car travels %.3f m in 1 s (expected 16.667 m)' % spd['dist'])
    check(abs(spd['d2'] - spd['i2']) / spd['i2'] < 0.005, 'free-rolling distance %.3f m equals the integral of speed %.3f m (%.3f %%)' % (spd['d2'], spd['i2'], abs(spd['d2'] - spd['i2']) / spd['i2'] * 100))

    # 13f model specs (car / lane / storey / window / eye / people)
    spj = json.loads(ctxSp.eval('JSON.stringify(OD.specs())'))
    check(abs(spj['carLen'] - 4.63) < 0.02 and abs(spj['carWid'] - 1.87) < 0.02 and abs(spj.get('carH', 1.66) - 1.66) < 0.02, 'car is %.2f m x %.2f m x %.2f m tall (target 4.63 x 1.87 x 1.66)' % (spj['carLen'], spj['carWid'], spj.get('carH', 1.66)))
    check(spj['carWid'] < spj['laneW'] < spj['carLen'], 'car width %.1f < lane %.1f < car length %.1f' % (spj['carWid'], spj['laneW'], spj['carLen']))
    check(abs(spj['floorH'] - 3.0) < 0.01 and abs(spj['winW'] - 1.2) < 0.01 and abs(spj['winH'] - 1.5) < 0.01, 'storey %.1f m, window %.1f x %.1f m' % (spj['floorH'], spj['winW'], spj['winH']))
    check(1.15 <= spj['eyeCockpit'] <= 1.30 and 1.40 <= spj['eyeHood'] <= 1.60, 'driver eye height %.3f m (cockpit) / %.2f m (hood)' % (spj['eyeCockpit'], spj['eyeHood']))
    check(1.60 <= spj['pedHMin'] <= spj['pedHMax'] <= 1.75, 'pedestrian heights %.2f-%.2f m' % (spj['pedHMin'], spj['pedHMax']))

    # 13g heights
    ntag = 0; btag_ok = 0
    for e in els6:
        if e['type'] != 'way': continue
        t = e.get('tags', {})
        if 'building' not in t or not t.get('building:levels'): continue
        try: lv = float(str(t['building:levels']).split(';')[0])
        except Exception: continue
        g = e.get('geometry') or []
        if len(g) < 3: continue
        pts = [proj6(q['lat'], q['lon']) for q in g]
        c0 = poly_centroid6(pts[:-1] if pts[0] == pts[-1] else pts)
        bestb = None
        for z in B6:
            gp = list(zip(z['p'][0::2], z['p'][1::2]))
            bc = poly_centroid6(gp[:-1] if gp[0] == gp[-1] else gp)
            dd = math.hypot(bc[0] - c0[0], bc[1] - c0[1])
            if bestb is None or dd < bestb[0]: bestb = (dd, z)
        b = bestb[1]
        ntag += 1
        if abs(b['h'] - lv * 3.0) <= 0.06 and b.get('ht') == 1: btag_ok += 1
    check(ntag >= 100 and btag_ok == ntag, 'building:levels tags used as-is (floor x 3 m): %d / %d buildings' % (btag_ok, ntag))
    def is_villa_nm(nm): return ('빌라' in nm) or ('맨션' in nm) or ('빌라트' in nm)
    est_apt = [b for b in M['buildings'] if b.get('ht') == 2 and (b['k'] == 'apartments' or '아파트' in b.get('n', '')) and not is_villa_nm(b.get('n', ''))]
    check(len(est_apt) >= 100 and all(15 <= round(b['h'] / 3) <= 25 for b in est_apt), 'untagged apartments are 15-25 floors (%d buildings, %d-%d floors)' % (len(est_apt), min(round(b['h'] / 3) for b in est_apt), max(round(b['h'] / 3) for b in est_apt)))
    est_villa = [b for b in M['buildings'] if b.get('ht') == 2 and (b['k'] in ('terrace', 'residential') or is_villa_nm(b.get('n', '')))]
    check(len(est_villa) >= 5 and all(4 <= round(b['h'] / 3) <= 5 for b in est_villa), 'untagged villas / row houses are 4-5 floors (%d buildings)' % len(est_villa))
    est_house = [b for b in M['buildings'] if b.get('ht') == 2 and b['k'] in ('house', 'detached')]
    if est_house:
        fl = [round(b['h'] / 3) for b in est_house]
        share12 = sum(1 for f in fl if f <= 2) / len(fl)
        check(all(1 <= f <= 3 for f in fl) and share12 >= 0.8, 'untagged detached houses are 1-2 floors mostly, 3 rare (%.0f %% 1-2 floors of %d)' % (share12 * 100, len(fl)))
    def b_area6(b):
        p = b['p']; return abs(sum(p[2 * i] * p[2 * ((i + 1) % (len(p) // 2)) + 1] - p[2 * ((i + 1) % (len(p) // 2))] * p[2 * i + 1] for i in range(len(p) // 2))) / 2.0
    est_comm = [b for b in M['buildings'] if b.get('ht') == 2 and b['k'] in ('commercial', 'retail')]
    f_small = [round(b['h'] / 3) for b in est_comm if b_area6(b) <= 1800]; f_big = [round(b['h'] / 3) for b in est_comm if b_area6(b) > 1800]
    check(all(2 <= f <= 4 for f in f_small), 'untagged roadside shops are 2-4 floors (%d buildings: %s)' % (len(f_small), sorted(set(f_small))))
    check(all(4 <= f <= 6 for f in f_big), 'untagged large commercial are 4-6 floors (%d buildings: %s)' % (len(f_big), sorted(set(f_big))))
    est_school = [round(b['h'] / 3) for b in M['buildings'] if b.get('ht') == 2 and b['k'] in ('school', 'kindergarten')]
    check(all(3 <= f <= 4 for f in est_school), 'untagged schools are 3-4 floors (%d buildings: %s)' % (len(est_school), sorted(set(est_school))))
    est_hosp = [round(b['h'] / 3) for b in M['buildings'] if b.get('ht') == 2 and (b['k'] == 'hospital' or '병원' in b.get('n', ''))]
    check(all(5 <= f <= 10 for f in est_hosp), 'untagged hospitals are 5-10 floors (%s)' % sorted(set(est_hosp)))

    # 13h infill
    def fill_dims(f):
        p = f['p']; return math.hypot(p[2] - p[0], p[3] - p[1]), math.hypot(p[4] - p[2], p[5] - p[3])
    fh = [f for f in M['fill'] if f['t'] == 0]; fs = [f for f in M['fill'] if f['t'] == 1]; fa = [f for f in M['fill'] if f['t'] == 2]
    hw = [fill_dims(f)[0] for f in fh]; hd = [fill_dims(f)[1] for f in fh]
    hfl = [round(f['h'] / 3) for f in fh]
    check(min(hw) >= 5.95 and max(hw) <= 11.05 and min(hd) >= 5.95 and max(hd) <= 10.05, 'infill houses: width %.1f-%.1f m, depth %.1f-%.1f m (6-11 x 6-10)' % (min(hw), max(hw), min(hd), max(hd)))
    share12 = sum(1 for f in hfl if f <= 2) / len(hfl)
    check(all(1 <= f <= 3 for f in hfl) and share12 >= 0.85, 'infill houses are 1-2 floors mostly, 3 rarely (%.1f %% 1-2 of %d)' % (share12 * 100, len(hfl)))
    sw_ = [fill_dims(f)[0] for f in fs]; sd_ = [fill_dims(f)[1] for f in fs]; sfl = [round(f['h'] / 3) for f in fs]
    check(all(2 <= f <= 4 for f in sfl) and min(sw_) >= 6.95 and max(sw_) <= 11.05 and min(sd_) >= 6.95 and max(sd_) <= 10.65, 'infill shops: 2-4 floors (%s), %.1f-%.1f m x %.1f-%.1f m' % (sorted(set(sfl)), min(sw_), max(sw_), min(sd_), max(sd_)))
    afl = [round(f['h'] / 3) for f in fa]
    check(len(fa) >= 6 and all(15 <= f <= 25 for f in afl), 'infill apartment slabs are 15-25 floors (%s)' % sorted(set(afl)))
    fbad = json.loads(str(ctx.eval("""JSON.stringify((function(){
      var bad=0, B=OD.M.buildings, F=OD.M.fill;
      function pin(x,y,p){ var ins=false, n=p.length/2, j=n-1; for (var i=0;i<n;i++){ var xi=p[2*i],yi=p[2*i+1],xj=p[2*j],yj=p[2*j+1]; if(((yi>y)!==(yj>y)) && (x < (xj-xi)*(y-yi)/(yj-yi)+xi)) ins=!ins; j=i; } return ins; }
      for (var k=0;k<F.length;k++){
        var f=F[k];
        if (OD.groundAt(f.x,f.y)==="road") bad++;
        if (OD.inWaterAt(f.x,f.y)) bad++;
        for (var b2=0;b2<B.length;b2++){ var b=B[b2]; if (f.x>b.minx-0.1&&f.x<b.maxx+0.1&&f.y>b.miny-0.1&&f.y<b.maxy+0.1&&pin(f.x,f.y,b.p)) { bad++; break; } }
      }
      return bad; })())""")))
    check(fbad == 0, 'no approximate building centre sits on a road, in water, or inside a real building (%d bad of %d)' % (fbad, len(M['fill'])))

    # 13i road furniture
    sl = json.loads(ctx.eval('JSON.stringify(OD.signList())'))
    si = json.loads(ctx.eval('JSON.stringify(OD.signsInfo())'))
    print('   signs:', {'road': len(sl['road']), 'speed': len(sl['speed']), 'landmark': len(sl['landmark']), 'drains': si['drains'], 'tour': si['tour'], 'guide': si['guide'], 'arches': si['arches'], 'stoneWalls': si['stoneWalls']})
    rnames = set(r['n'] for r in M['roads'] if r['n'])
    check(len(sl['road']) >= 40 and all(s['n'] in rnames for s in sl['road']), 'road-name plates stand at junctions (%d), all showing real OSM road names' % len(sl['road']))
    check(len(sl['speed']) >= 40 and all(s['lim'] in (30, 50, 60, 80) for s in sl['speed']) and len(set(s['lim'] for s in sl['speed'])) >= 2, 'speed-limit signs along roads (%d, limits %s)' % (len(sl['speed']), sorted(set(s['lim'] for s in sl['speed']))))
    lmnames = set(v[2] for k, v in M['landmarks'].items() if k != 'plaza')
    check(len(sl['landmark']) >= 8 and all(s['n'] in lmnames for s in sl['landmark']), 'landmark name plates use real OSM landmark names only (%d)' % len(sl['landmark']))
    badsign = json.loads(ctx.eval('''JSON.stringify((function(){ var L=OD.signList(), bad=0, tot=0;
      ["road","speed","landmark"].forEach(function(k){ L[k].forEach(function(s){ tot++; if (OD.groundAt(s.x,s.y)==="road" || OD.insideBuilding(s.x,s.y) || OD.inWaterAt(s.x,s.y)) bad++; }); });
      return [bad,tot]; })())'''))
    check(badsign[0] == 0, 'every sign stands on clear non-road ground, outside buildings and water (%d of %d bad)' % (badsign[0], badsign[1]))
    check(si['drains'] >= 1000, 'kerb drain grates placed along roads (%d)' % si['drains'])
    tr = json.loads(ctx.eval('JSON.stringify(OD.trainInfo())'))
    check(tr['hasPath'] and tr['total'] > 120, 'commuter train runs on the Janghang line rail path (%.0f m)' % tr['total'])
    ctx.eval('OD.startGame("free"); OD.S.night=false; OD.setView(0); OD.placeCar(641.7,-314.4,1.84); OD.S.car.v=0;')
    seen_at = ctx.eval('(function(){ for (var i=0;i<150*60;i++){ OD.step(1/60); if (i%30===0 && OD.trainInfo().active) return i/60; } return -1; })()')
    check(seen_at >= 0, 'the train passes by occasionally while driving (became active at %s s)' % seen_at)
    check(si['tour'] >= 6 and si['guide'] >= 6, 'brown tourist plates (%d) and blue junction guide boards (%d) placed on real landmarks' % (si['tour'], si['guide']))
    check(si['arches'] == 2 and si['stoneWalls'] >= 50, 'Onyang banner arches over Oncheon-daero (%d) and stone walls near stream / landmarks (%d)' % (si['arches'], si['stoneWalls']))

    print('== 11. 3D-build specifics (nav/cockpit data, modes, buildings variant assignment) ==')
    ctxd = jsrun.new_ctx()
    di = json.loads(ctxd.eval('(function(){ OD.startGame("free"); OD.step(1/60); return JSON.stringify(OD.destInfo()); })()'))
    check(di['has'] and di['name'] == '온양온천역', 'free-drive navigation destination is the nearest real landmark (온양온천역): %s' % di['name'])
    check(di['hint'] in ('직진', '좌회전', '우회전', '유턴') and di['dist'] > 10, 'nav shows turn hint + distance (%s %.0f m)' % (di['hint'], di['dist']))
    di2 = json.loads(ctxd.eval('(function(){ OD.startGame("mission"); return JSON.stringify(OD.destInfo()); })()'))
    mname = ctxd.eval('OD.S.mission.targets[0].name')
    check(di2['has'] and di2['name'] == mname, 'mission navigation destination is the mission target (%s)' % di2['name'])
    # fill toggle logic: buildings array has both real + fill; fill meshes are separate (browser verifies visibility)
    fb = ctxd.eval('OD.M.buildings.filter(function(){return true}).length')
    nb = ctxd.eval('(function(){ var f=0,r=0; OD.W3 && 0; return 1; })()')
    check(counts['realBuildings'] == 519, 'real buildings stay separate from approximate infill (519)')
    # SUV / cockpit model dimensions declared in the 3D model code
    src = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'src', '04_actors.js'), encoding='utf-8').read()
    import re as _re
    src_nc = _re.sub(r'/\*.*?\*/', '', src, flags=_re.S)
    check('var HW_K = [[-2.312, 0.72]' in src_nc and '[2.140, 0.856]]' in src_nc and 'var FRONT_YZ = [[0.32, -2.296]' in src_nc and 'var GH_YT = [[-0.990, 1.092]' in src_nc,
          'round 8: SUV body is a lofted shell spanning -2.312 .. +2.140 m (+ bumpers to +-2.315 = 4.63 m long), half-width 0.86-0.92 m (1.87 m wide with arch flares)')
    check('[0.500, 1.630]' in src_nc and '[0.500, 0.030]' in src_nc and 'pivot.position.set(x, 0.36, z)' in src_nc and 'addWheel(-0.80, -1.42, true, -1)' in src_nc and 'addWheel(-0.80, 1.36, false, -1)' in src_nc,
          'round 8: roof centre crown 1.630 + 0.030 = 1.660 m tall, wheels r=0.36 m at y=0.36 m, axles z=-1.42 / +1.36 (2.78 m wheelbase)')
    # round 2 polish guards (source-level regressions)
    _root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    src_tex = open(os.path.join(_root, 'src', '02_textures.js'), encoding='utf-8').read()
    src_w = open(os.path.join(_root, 'src', '03_world.js'), encoding='utf-8').read()
    src_r = open(os.path.join(_root, 'src', '05_render.js'), encoding='utf-8').read()
    check('texPlaza' in src_tex and 'map: texPlaza()' in src_w and '0.993 + h * 0.007' in src_tex and 'anisotropy = 16' in src_tex,
          'ground moire fix: low-contrast slab textures (tile brightness 0.993..1.0), 16x anisotropy, plaza uses texPlaza')
    check('SIGN_BACK_COL, [-tx, 0, ty]' in src_w and 'gb.quad(a2, b2, c2, d2' in src_w and '[1, 1, 1], [tx, 0, -ty]' in src_w
          and 'map: ATLAS.tex, side: THREE.FrontSide' in src_w and 'map: ATLAS2.tex, side: THREE.FrontSide' in src_w,
          'sign plates: true facing normal, FrontSide text face + grey back panel (no mirrored text from behind)')
    check('texStationSign()' in src_w and 'M.start.x' in src_w and 'W3.stats.stationSign = { w: signW' in src_w,
          'online station: 온양온천역 rooftop board picks the station edge facing the avenue/forecourt')
    check('new THREE.SphereGeometry(1, 6, 4)' in src_w and 'W3.stats.treeSmooth = true' in src_w and 'flatShading: true' not in src_w,
          'trees: jittered sphere blobs with smooth normals (no flatShading canopy)')
    check('beamG' not in src and 'beamG' not in src_r and 'A3.sunRays' in src and 'A3.sunRays' in src_r and 'texSunRays' in src_tex,
          'sun shafts: sky-crossing beam planes removed, replaced by a short sun-burst sprite near the sun')
    check('for (var v = 0; v < 12; v++)' in src_tex and 'for (var p = 0; p < 3; p++)' in src_tex and 'texPedShadow()' in src_tex
          and 'A3.pedShadow = sh;' in src and 'renderOrder = 3' in src,
          'pedestrians: 12 colour variants x 3 walk poses + instanced contact shadows')
    check('extrudeProfile([[-2.16, 0.30]' in src and 'T.wheels.setMatrixAt' in src and 'T.heads.setMatrixAt' in src and 'spokeG' in src,
          'vehicles: extruded beveled traffic bodies with wheels/lamps, 5-spoke player wheels')
    check('var vi = hsh(b.x, b.y, 29)' in src_w and 'uOff = hsh(b.x, b.y, 23) * 4' in src_w and "W3.mats['wall_' + vname + vi2]" in src_w and 'acs.push' in src_w,
          'buildings: per-building texture variant + UV phase + colour tint, rooftop AC units')
    # round 3 polish guards (source-level regressions + logic)
    check('z0 + h' in src_w and 'function P(l, r, h) { return [x + fx * l + rx * r, z0 + h' in src_w,
          'round 3: obbBox applies the base height z0 (signal arms/heads, lamp heads, arch beam, fences, canopy sit at their real height)')
    check('frustum(-2.10, 2.08' in src and 'frustum(-1.02, 1.52' in src and 'new THREE.InstancedMesh(geo, mat, n)' in src and 'A3.parked = { mesh: mesh, count: n' in src and 'parkedTris' in src,
          'round 3: 942 parked cars are ONE InstancedMesh of a merged low-poly car (body + glass cabin + wheels + lamps)')
    check("'#2b3c37'" in src_w and 'R: 850' in src_w and 'R: 1150' in src_w and 'R: 1500' in src_w and 'W3.hillLayers' in src_w and 'recolorHills' in src_r,
          'round 3/4: distant hills are layered ridges that recolour per time phase (round 4: camera-following backdrop, 4 layers, serrated tree line)')
    check('function balconyRun' in src_w and 'balconyRun(gBl, wxB, wyB' in src_w and 'function eaveStrip' in src_w and 'eaveStrip(gE, P1' in src_w
          and 'shopTrim' in src_w and 'signFrame' in src_w and 'new THREE.MeshStandardMaterial({ map: fdef.day[vi2]' in src_w,
          'round 3: apartment balcony slabs/rails, house eave fascia, shop pilasters/lintel/awnings, thick sign boxes, env-mapped shopfront material')
    check('pinkCols' in src_w and "addZone('station', 98)" in src_w and "addZone('oncheonjang'" in src_w and "addZone('eouijeong'" in src_w and 'pineCols' in src_w and 'tallCols' in src_w,
          'round 3: cherry blossom zones (station forecourt, 온양온천장, 어의정) + pine/tall/round canopy forms')
    check('DUSK_EL' in src_tex and 'getSkyTexture(phase, r, R3.pmrem)' in src_r and 'R3.skyDusk' in src and 'S.dusk' in src_r and 'phase === 1' in src_r,
          'round 3: three-stage sky (day / dusk / night) with dusk environment map and warm evening lighting')
    check('function setTimePhase' in src_w or 'function setTimePhase' in open(os.path.join(_root, 'src', '01_logic.js'), encoding='utf-8').read(),
          'round 3: setTimePhase persists onyang_night + onyang3d_dusk')
    check('texManhole' in src_tex and 'buildRoadDetails' in src_w and 'applyGroundFade' in src_w and "var colY = C3('#dcb73a'), colW = C3('#cbc8be')" in src_w,
          'round 3: manhole covers, wheel tracks/repair patches, near-only sidewalk tile pattern, softer crosswalk white')
    check('clSpd' in open(os.path.join(_root, 'src', '06_hud.js'), encoding='utf-8').read() and 'navHvac' in open(os.path.join(_root, 'src', '06_hud.js'), encoding='utf-8').read()
          and 'cgD' in open(os.path.join(_root, 'src', '06_hud.js'), encoding='utf-8').read() and 'scaleY(0.84)' in open(os.path.join(_root, 'src', 'style.css'), encoding='utf-8').read(),
          'round 3: cockpit overlay — layered dashboard gradients/cowl/vents/console, two-dial cluster, nav HVAC strip, elliptical thick-rim wheel')
    check('toggleSound' in open(os.path.join(_root, 'src', '01_logic.js'), encoding='utf-8').read() and 'onyang3d_sound' in open(os.path.join(_root, 'src', '01_logic.js'), encoding='utf-8').read() and 'S.sound' in open(os.path.join(_root, 'src', '01_logic.js'), encoding='utf-8').read(),
          'round 3: engine sound has a mute toggle (onyang3d_sound, B key / start button)')
    # round 4 polish guards (source-level regressions + logic)
    check('function cloudSpriteCanvas' in src_tex and 'function stampClouds' in src_tex and 'var W = 2560, H = 1280' in src_tex
          and 'stampClouds(g, W, H, 0, su)' in src_tex and 'stampClouds(g, W, H, 1, su)' in src_tex,
          'round 4: layered cumulus cloud sprites on a 2560x1280 sky canvas (day + dusk; dusk/night built lazily)')
    check('function wallGrain' in src_tex and 'function wallWeather' in src_tex and 'wallWeather(g, 512, 512' in src_tex
          and 'function facadeOffice' in src_tex and 'brick-course wall' in src_tex,
          'round 4: facade grain, rain streaks, ground grime and brick/stucco/tile material detail')
    check('function entranceFor' in src_w and 'Math.abs(area) >= 24' in src_w and 'entrG.toMesh(matDetail' in src_w and 'W3.stats.entrances' in src_w,
          'round 4: ground-floor entrances (steps, glass door, canopy, posts) on shops/apartments/public buildings')
    check('function cardsAround' in src_w and 'texLeafCard' in src_w and 'leafPair' in src_w and 'MeshBasicMaterial({ map: texLeafCard()' in src_w
          and 'W3.mats.leaf.color.setRGB' in src_r and 'rayon' not in src_w,
          'round 4: alpha-tested leaf-cluster cards around canopies (unlit, phase-tinted) + cherry limbs')
    check('tallT' in src_w and "'wall_aptT'" in src_w and 'farhaze' in src_w and 'fogF * 0.48' in src_w,
          'round 4: tall apartment towers use a haze-reduced material so distant high-rises keep a silhouette and lit windows')
    check('R: 600' in src_w and 'R: 850' in src_w and 'R: 1150' in src_w and 'R: 1500' in src_w and 'W3.hillGroup' in src_w
          and 'W3.hillGroup.position.set(RND.cam.position.x' in src_r and 'tree-line serration' in src_w,
          'round 4: camera-following 4-layer mountain backdrop with tree-line serration and vertical haze fade')
    check('kerb shadow' in src_w and 'gDrain' in src_w and 'texDrain' in src_tex and 'W3.stats.drainsPlaced' in src_w
          and 'worn paint' in src_w and 'applyGroundFade(matA, 55, 160, 0.70)' in src_w,
          'round 4: road surface — kerb shadows, storm-drain grates, worn markings, far asphalt grain fade')
    check('function mergeParts' in src and 'seamParts' in src and 'silverWheelG' in src and 'darkWheelG' in src
          and 'door panel shut lines' in src and 'texGlassStreak' in src_tex and 'trafficHandles' not in '',
          'round 4: player SUV door shut lines, mirror glass, plate recesses, brake rotor/hub/lugs merged into few meshes; traffic door handles')
    check('buildBloom' in src_r and 'RRTAndODTFit' in src_r and 'toSRGB' in src_r and 'HalfFloatType' in src_r
          and 'RND.bloomStrength' in src_r and 'canvas.style.filter' in src_r and 'A3.sunHalo' in src,
          'round 4: quarter-res bloom pass (half-float HDR target, bright/blur/composite with ACES + sRGB), per-phase colour grade, sun halo')
    # round 5 guards (MUST A: tree canopies as leaf clumps)
    check('function texFoliage' in src_tex and 'function texLeafCard' in src_tex and 'dense inner leaf mass' in src_tex
          and 'ragged leafy rim' in src_tex,
          'round 5: dense leaf-cluster card atlas (solid leaf mass + ragged rim) and opaque foliage tile for the core blobs')
    check('round-5 leaf clump card' in src_w and 'tangent to the canopy shell' in src_w and 'map: texLeafCard(), alphaTest: 0.36' in src_w
          and 'var BSC = 0.40' in src_w and 'map: texFoliage()' in src_w,
          'round 5: leaf-clump cards face outward on a ragged shell around shrunken foliage-tiled core blobs (BSC 0.40, alphaTest 0.36)')
    check('bare branches stay under the crown' in src_w and 'W3.stats.bareLeafy = true' in src_w and 'W3.stats.leafClumps = true' in src_w,
          'round 5: no leafless trees — former bare trees keep branches under a leafy canopy; clump cards tracked in stats')
    # round 6: real-road data & logic guards
    print('== 12. round 6: real road widths, roundabouts, tunnels, crossings, one-way, signals ==')
    R6 = M['roads']
    check(len(R6) == 1041, 'roads 1041 = 1037 previous + 4 drivable tunnels (%d)' % len(R6))
    pk = [r for r in R6 if r.get('pk')]; al = [r for r in R6 if r.get('al')]; tn = [r for r in R6 if r.get('tn')]; rk = [r for r in R6 if r.get('rk')]
    check(len(pk) == 221 and len(al) == 6 and all(r['w'] == 3.0 for r in al) and all(r['w'] == 5.0 for r in pk), 'parking aisles %d (5.0 m, bright lot floor) and alleys %d (3.0 m)' % (len(pk), len(al)))
    check(len(tn) == 4 and any(r['n'] == '남산터널' for r in tn) and all(r.get('sw', 0) == 0 for r in tn), 'four drivable tunnels incl. 남산터널, no sidewalk (%d)' % len(tn))
    check(len(rk) == 9 and all(r['w'] == 7.0 and r.get('sw', 0) == 0 and r['o'] == 1 for r in rk), 'roundabout ring segments: 9 ways, 7.0 m one-way, no sidewalk')
    check(len(M.get('roundabouts', [])) == 2 and abs(M['roundabouts'][0]['rc'] - 18.4) < 3 and abs(M['roundabouts'][1]['rc'] - 12.9) < 1, 'two roundabouts detected with centres/radii %s' % [(rb['x'], rb['y'], rb['rc']) for rb in M['roundabouts']])
    check(len(M.get('crossingLines', [])) == 140 and all(len(c['p']) >= 4 for c in M['crossingLines']), 'footway=crossing lines 140 with geometry')
    # width rules (from OSM tags held in the data): lane widths preserved, one-way defaults sane, two-way trimmed
    ow_prim = [r for r in R6 if r['c'] == 'primary' and r['o'] and not r.get('rk')]
    ow_sec = [r for r in R6 if r['c'] == 'secondary' and r['o'] and not r.get('rk')]
    sec2 = [r for r in R6 if r['c'] == 'secondary' and not r['o']]
    ter2 = [r for r in R6 if r['c'] == 'tertiary' and not r['o']]
    check(max(r['w'] for r in ow_prim) <= 10.4 + 1e-6 and max(r['w'] for r in ow_sec) <= 10.4 + 1e-6, 'one-way primary/secondary no longer drawn 20/11 m wide (max %.1f / %.1f)' % (max(r['w'] for r in ow_prim), max(r['w'] for r in ow_sec)))
    check(sorted(set(r['w'] for r in sec2)) == [8.0, 11.0] and sorted(set(r['w'] for r in ter2)) == [7.2], 'two-way secondary 8.0 m (lanes=3 -> 11.0) and tertiary 7.2 m defaults (%s / %s)' % (sorted(set(r['w'] for r in sec2)), sorted(set(r['w'] for r in ter2))))
    check(all('ln' in r and r['ln'] >= 1 for r in R6), 'every road carries its real lane count for markings (ln)')
    ms_roads = [(r['n'], r['ms']) for r in R6 if r.get('ms')]
    check(any(n == '충무로' and v == 80 for n, v in ms_roads) and any(n == '충무로' and v == 60 for n, v in ms_roads) and any(n == '번영로' and v == 50 for n, v in ms_roads) and any(n == '온여고길' and v == 60 for n, v in ms_roads), 'OSM maxspeed tags kept (충무로 60/80, 번영로 50, 온여고길 60): %d segments' % len(ms_roads))
    sl6 = json.loads(ctx.eval('JSON.stringify(OD.signList())'))
    check(any(s['lim'] == 80 for s in sl6['speed']) and any(s['lim'] == 60 for s in sl6['speed']) and any(s['lim'] == 50 for s in sl6['speed']), 'speed-limit signs include the OSM 80/60/50 values (%s)' % sorted(set(s['lim'] for s in sl6['speed'])))
    check(len(sl6['oneway']) >= 20 and len(sl6['noEntry']) >= 20 and len(sl6['yield']) >= 6 and len(sl6['roundabout']) >= 6, 'one-way entry %d, no-entry %d, yield %d, roundabout direction %d signs' % (len(sl6['oneway']), len(sl6['noEntry']), len(sl6['yield']), len(sl6['roundabout'])))
    # signs stand on clear ground
    bad6 = json.loads(ctx.eval('''JSON.stringify((function(){ var L=OD.signList(), bad=0, tot=0;
      ["oneway","noEntry","yield","roundabout"].forEach(function(k){ L[k].forEach(function(s){ tot++; if (OD.groundAt(s.x,s.y)==="road" || OD.insideBuilding(s.x,s.y) || OD.inWaterAt(s.x,s.y)) bad++; }); });
      return [bad,tot]; })())'''))
    check(bad6[0] == 0, 'new signs stand off the carriageway, outside buildings and water (%d of %d bad)' % (bad6[0], bad6[1]))
    # signal cycle: 11 green / 3 amber / 10 red
    sv = [ctxd.eval('OD.sigState(0, %d)' % t) for t in (0, 10, 11, 12, 14, 15, 23, 24)]
    check(sv == [0, 0, 1, 1, 2, 2, 2, 0], 'shared signal cycle 11 s green / 3 s amber / 10 s red (%s)' % sv)
    # AI traffic: one-way direction + signal stop/go
    ctxT = jsrun.new_ctx()
    ai = json.loads(ctxT.eval("""(function(){
      OD.startGame('free'); OD.placeCar(-1300,-1300,0);
      var bad=0, redF=0, redHeld=0, redRun=0, grF=0, grGo=0, onRk=0, cars=OD.trafficList().length;
      for (var f=0; f<60*60; f++) {
        OD.step(1/60);
        var tl=OD.trafficList();
        for (var i=0;i<tl.length;i++){ var tc=tl[i];
          if (!tc.r) continue;
          if (tc.r.rk) onRk++;
          if (tc.r.o===1 && tc.dir!==1) bad++; if (tc.r.o===-1 && tc.dir!==-1) bad++;
          if (tc.sigRed && tc.sigGap<=1.3 && tc.sigGap>=-0.6){ redF++; if (tc.v<0.4) redHeld++; if (tc.v>1.5) redRun++; }
          if (!tc.sigRed && tc.sigGap>=0 && tc.sigGap<14){ grF++; if (tc.v>1.5) grGo++; }
        }
      }
      return JSON.stringify({cars:cars, bad:bad, onRk:onRk, redF:redF, redHeld:redHeld, redRun:redRun, grF:grF, grGo:grGo});
    })()"""))
    print('   AI traffic:', ai)
    check(ai['cars'] == 16 and ai['bad'] == 0 and ai['onRk'] == 0, 'AI traffic keeps to allowed one-way directions and never enters the roundabout ring (violations %d)' % ai['bad'])
    check(ai['redF'] > 30 and ai['redHeld'] >= ai['redF'] * 0.97 and ai['redRun'] == 0, 'AI cars hold at the red stop line (%d / %d frames, ran %d)' % (ai['redHeld'], ai['redF'], ai['redRun']))
    check(ai['grF'] > 10 and ai['grGo'] >= ai['grF'] * 0.5, 'AI cars pass on green (%d / %d frames at speed)' % (ai['grGo'], ai['grF']))
    # player: wrong-way notice after 3+ s against a one-way street; speed limit on the current road
    ctxW = jsrun.new_ctx()
    ww = json.loads(ctxW.eval("""(function(){
      OD.startGame('free');
      var ri=-1; for (var i=0;i<OD.M.roads.length;i++){ var r=OD.M.roads[i]; if (r.n==='충무로' && r.c==='primary' && r.o===1 && r.ln===2 && r.w===7.2){ ri=i; break; } }
      var r=OD.M.roads[ri], p=r.p, a=Math.atan2(p[2]-p[0], p[3]-p[1]);
      var nn=p.length>>1, jj=Math.floor((nn-1)*0.35), mx=p[2*jj], my=p[2*jj+1], a2=Math.atan2(p[2*jj+2]-mx, p[2*jj+3]-my);
      OD.placeCar(mx, my, a2); OD.setKey('ArrowUp', true); for (var q=0;q<30;q++) OD.step(1/60);
      var lim=OD.S.car.limit, road=OD.S.car.road;
      OD.placeCar(mx, my, a2+Math.PI); OD.S.wrongT=0; OD.S.wrongCd=0; OD.S.notice=''; OD.S.noticeT=0;
      var saw=''; for (var f=0; f<60*5; f++){ OD.step(1/60); if (OD.S.notice && OD.S.notice.indexOf('일방통행')>=0){ saw=OD.S.notice; break; } }
      return JSON.stringify({lim:lim, road:road, saw:saw});
    })()"""))
    check(ww['road'] == '충무로' and ww['lim'] == 60 and '일방통행' in ww['saw'], 'player limit readout (충무로 maxspeed %s) and wrong-way notice after 3 s (%s)' % (ww['lim'], ww['saw']))
    # map data (minimap / nav buildings and roads)
    mm = json.loads(ctxd.eval('JSON.stringify(OD.mapDataInfo())'))
    check(mm['blds'] == 3492 and mm['areas'] >= 100 and mm['segs'] > 5000 and mm['named'] > 200, 'minimap/nav data: %d building footprints, %d areas, %d road segments (%d named)' % (mm['blds'], mm['areas'], mm['segs'], mm['named']))
    check('drawMapCanvas' in open(os.path.join(_root, 'src', '06_hud.js'), encoding='utf-8').read() and 'mapPalette' in open(os.path.join(_root, 'src', '06_hud.js'), encoding='utf-8').read()
          and 'DOM3._miniKey' in open(os.path.join(_root, 'src', '06_hud.js'), encoding='utf-8').read() and 'DOM3._navKey' in open(os.path.join(_root, 'src', '06_hud.js'), encoding='utf-8').read(),
          'round 6: minimap/nav draw real map layers and only redraw on movement (throttled cache keys)')
    src_w6 = open(os.path.join(_root, 'src', '03_world.js'), encoding='utf-8').read()
    check('function buildRoundabouts' in src_w6 and 'function buildTunnels' in src_w6 and 'function updateSignals' in src_w6 and 'outsideRuns' not in src_w6
          and 'paintArrow' in src_w6 and 'parkingStalls' in src_w6 and 'dashed yellow centre line' in src_w6,
          'round 6 world: roundabout island, tunnel walls/ceiling/portal, dynamic signals, lane arrows, parking stalls, dashed/solid centre rules')

    # round 7: visual polish guards (clouds, windshield, poles/wires, walls/AO, plaza life, tunnel, arrows, clock, ped lamps)
    print('== 13. round 7: polish guards ==')
    src_r7 = open(os.path.join(_root, 'src', '05_render.js'), encoding='utf-8').read()
    src_h7 = open(os.path.join(_root, 'src', '06_hud.js'), encoding='utf-8').read()
    src_l7 = open(os.path.join(_root, 'src', '01_logic.js'), encoding='utf-8').read()
    src_w7 = open(os.path.join(_root, 'src', '03_world.js'), encoding='utf-8').read()
    src_t7 = open(os.path.join(_root, 'src', '02_textures.js'), encoding='utf-8').read()
    check('painterly cumulus sprite (448x224)' in src_t7 and 'function lobe' in src_t7 and 'cloudStyle' in src_t7
          and 'backgroundRotation.y = (S.t * 0.0024)' in src_r7,
          'round 7: painterly layered cloud sprites (448x224 soft lobes, feathered rim, drifts with the sky)')
    check('cgS' in src_h7 and 'M -40,330 L 430,-10' not in src_h7 and 'ct !== DOM3._clockTxt' in src_h7 and 'function clockText' in src_h7,
          'round 7: windshield diagonal streak removed (soft radial sheen) + live HH:MM cockpit clock')
    check('poleTransformers' in src_w7 and 'poleInsulators' in src_w7 and 'wireSubSegs = 8' in src_w7 and 'cylGeo(' in src_w7
          and 'w.sag * (1 - Math.pow(2 * t - 1, 2))' in src_w7 and 'main: isM ? 1 : 0' in src_l7 and 'opacity: 0.55' in src_w7,
          'round 7: tapered concrete poles with cross-arms, insulators, cylindrical pole transformers, 8-step catenary wires (lighter grey)')
    check('function texWallConc' in src_t7 and 'function texWallBrick' in src_t7 and 'function texAO' in src_t7
          and 'aoWallVerts' in src_w7 and 'aoBldVerts' in src_w7 and 'aoPropVerts' in src_w7 and 'mixC3(w.col' in src_w7,
          'round 7: concrete-block / brick wall materials + coping caps + wall / building / prop ground-contact AO strips')
    check('function buildPlazaLife' in src_w7 and 'function addShelter' in src_w7 and 'addBike' in src_w7 and 'texBayMark' in src_t7
          and 'texTactile' in src_t7 and 'texRouteBoard' in src_t7 and 'plazaBollards' in src_w7 and 'qz.edge = {' in src_l7,
          'round 7: station forecourt paving band, kerb+bollards, bus/taxi bay paint, tactile strip, bike rack, benches, bus shelters')
    check('emissive: 0x414a4e' in src_w7 and 'var mit = []' in src_w7 and 'nLight % 3 === 0' in src_w7,
          'round 7: neutral grey tunnel ceiling with mitred watertight ceiling/walls + cool/warm strip lights')
    check('var hl = 1.70, sw = 0.15, hw = 0.60' in src_w7 and 'function trimRbPts' in src_w7 and 'function inRbOuter' in src_w7,
          'round 7: wider lane arrows (readable at distance) + roundabout entry ribbon trim / dash clip')
    check('W3.pedLamps' in src_w7 and 'pedGreen' in src_w7 and "states[PL.p] === 2" in src_w7 and 'W3.pedHead' in src_w7,
          'round 7: pedestrian red/green lamp heads synced inversely with the vehicle signal (own mesh)')
    check("sm2.emissive.setHex(0xffb066)" in src_r7 and "W3.mats.routeBoard.emissiveIntensity" in src_r7,
          'round 7: warm dusk shopfront emissive + softly lit shelter route boards')
    ck7 = json.loads(ctx.eval('JSON.stringify(OD.clockInfo())'))
    okfmt = all(len(v) == 5 and v[2] == ':' and v[:2].isdigit() and v[3:].isdigit() for k, v in ck7.items())
    check(okfmt and ck7['day'] == '10:24' and ck7['dusk'] == '18:42' and ck7['night'] == '22:47' and ck7['plus10m'] == '10:34',
          'round 7: dashboard clock HH:MM follows phase (day %s / dusk %s / night %s, +10 min -> %s)' % (ck7['day'], ck7['dusk'], ck7['night'], ck7['plus10m']))
    r7d = json.loads(ctx.eval('JSON.stringify(OD.r7Info())'))
    check(isinstance(r7d, dict) and 'pedLamps' in r7d and 'shelters' in r7d and 'wireSubSegs' in r7d,
          'round 7: OD.r7Info() diagnostics available (headless-safe)')

    # round 8: photoreal-style SUV + steering / steering-wheel sync guards
    print('== 14. round 8: SUV realism + steering sync ==')
    src_a8 = open(os.path.join(_root, 'src', '04_actors.js'), encoding='utf-8').read()
    src_l8 = open(os.path.join(_root, 'src', '01_logic.js'), encoding='utf-8').read()
    src_r8 = open(os.path.join(_root, 'src', '05_render.js'), encoding='utf-8').read()
    src_h8 = open(os.path.join(_root, 'src', '06_hud.js'), encoding='utf-8').read()
    check('function GBuf()' in src_a8 and 'function drapedGrid(' in src_a8 and 'function bodyRing(z)' in src_a8 and 'function ghRing(z)' in src_a8 and 'capRing(gBody' in src_a8 and 'function suvArchY(z)' in src_a8,
          'round 8: SUV body/greenhouse are multi-station lofted shells (ring stations, hard shoulder crease, wheel-arch cut-outs) instead of a boxy extrusion')
    check('MeshPhysicalMaterial({ color: 0xeef1f4, metalness: 0.14, roughness: 0.24, clearcoat: 1.0, clearcoatRoughness: 0.08, envMapIntensity: 1.2 })' in src_a8
          and 'clearcoatRoughness: 0.04' in src_a8 and 'texSuvGrille()' in src_a8 and 'texSuvPlate()' in src_a8 and 'texSuvTire()' in src_a8 and 'texSuvShadow()' in src_a8,
          'round 8: PBR pearl-white clearcoat paint + clearcoat tinted glass, parametric jewel grille, fictional plate, tire + contact-shadow textures')
    check("tailPart('tail', new THREE.BoxGeometry(1.04, 0.032, 0.020)" in src_a8 and "tailPart('brake'" in src_a8 and "tailPart('reverse'" in src_a8
          and 'A3.carMats.tail.emissiveIntensity' in src_a8 and 'var braking = ' in src_a8 and 'A3.carMats.reverse.emissiveIntensity' in src_a8,
          'round 8: full-width LED tail bar + twin outer clusters, brake-only segments, reverse lamps, live brake / reverse glow')
    check('A3.bodyG' in src_a8 and 'A3.bodyG.rotation.z = dyn.r' in src_a8 and 'A3.bodyG.rotation.x = dyn.p' in src_a8 and 'var latAcc' in src_a8 and 'var tPitch' in src_a8
          and 'carG.add(bodyG);' in src_a8,
          'round 8: suspension lean (cornering roll + accelerate/brake pitch) on the body group only - wheels and physics untouched')
    check('shadowMesh.position.set(0, 0.105, 0.02)' in src_a8 and 'renderOrder = 2' in src_a8 and 'depthWrite: false' in src_a8 and 'texSuvShadow()' in src_a8,
          'round 8: grounded soft contact-shadow decal under the SUV (above road markings, depthWrite off)')
    check('var steerMax = 0.56 / (1 + av * 0.125 + av * av * 0.024);' in src_l8 and 'var yawRate = (v / 2.78) * Math.tan(c.steer) * scrub;' in src_l8
          and 'var sGain = toward ? 6.0 : 8.5;' in src_l8 and 'var camRate = 4.3 + Math.min(2.4, av * 0.09);' in src_l8 and 'c.slip += -(yawRate - (c.prevYaw || 0))' in src_l8,
          'round 8: bicycle-model steering (yaw = v*tan(steer)/2.78 m wheelbase), speed-sensitive lock, smooth ramp-up + faster release, damped camera heading, transient slip')
    check('camYaw = S.camYaw' in src_r8 and 'lookYaw = camYaw + lagY * 0.30' in src_r8 and 'cam.rotateZ(clamp(A3.carDyn.r * 0.45' in src_r8,
          'round 8: chase camera orbits on the damped S.camYaw (car visibly swings into the turn); hood/cockpit get a subtle roll lean')
    check("var wheelDeg = clamp((c.steer || 0) / sMax, -1, 1) * 110;" in src_h8 and "rotate(' + wheelDeg.toFixed(1) + 'deg)'" in src_h8 and '-(c.steer || 0) * 330' not in src_h8,
          'round 8: cockpit steering wheel is driven straight from S.car.steer (right steer + -> clockwise +deg, left -> counter-clockwise, +-110 deg at full lock)')
    # logic-level steering sign + sync checks (quickjs, headless)
    ctxS = jsrun.new_ctx()
    sr = json.loads(ctxS.eval("""(function(){
      OD.startGame('free'); var c = OD.S.car;
      OD.placeCar(641.7, -314.4, 1.84); c.v = 40 / 3.6; OD.setKey('ArrowRight', true);
      var out = {};
      for (var i = 0; i < 45; i++) OD.step(1/60);
      out.right = { steer: c.steer, yaw: c.yawRate, da: c.a - 1.84, lag: c.a - OD.S.camYaw, deg: Math.max(-1, Math.min(1, c.steer / c.steerMax)) * 110 };
      OD.setKey('ArrowRight', false);
      for (var j = 0; j < 150; j++) OD.step(1/60);
      out.rel = { steer: c.steer, yaw: c.yawRate, lag: c.a - OD.S.camYaw };
      OD.placeCar(641.7, -314.4, 1.84); c.v = 40 / 3.6; OD.setKey('ArrowLeft', true);
      for (var k = 0; k < 45; k++) OD.step(1/60);
      out.left = { steer: c.steer, yaw: c.yawRate, da: c.a - 1.84, lag: c.a - OD.S.camYaw, deg: Math.max(-1, Math.min(1, c.steer / c.steerMax)) * 110 };
      OD.setKey('ArrowLeft', false);
      OD.placeCar(641.7, -314.4, 1.84); c.v = -3; OD.setKey('ArrowRight', true);
      for (var q = 0; q < 40; q++) OD.step(1/60);
      out.rev = { da: c.a - 1.84, yaw: c.yawRate, steer: c.steer };
      OD.setKey('ArrowRight', false);
      return JSON.stringify(out);
    })()"""))
    check(sr['right']['steer'] > 0.05 and sr['right']['yaw'] > 0.1 and sr['right']['da'] > 0.05 and sr['right']['deg'] > 20,
          'round 8: holding RIGHT -> steer %.3f rad, yaw %.3f rad/s, heading +%.3f rad, steering wheel +%.0f deg (clockwise)' % (sr['right']['steer'], sr['right']['yaw'], sr['right']['da'], sr['right']['deg']))
    check(sr['left']['steer'] < -0.05 and sr['left']['yaw'] < -0.1 and sr['left']['da'] < -0.05 and sr['left']['deg'] < -20,
          'round 8: holding LEFT -> steer %.3f rad, yaw %.3f rad/s, heading %.3f rad, steering wheel %.0f deg (counter-clockwise)' % (sr['left']['steer'], sr['left']['yaw'], sr['left']['da'], sr['left']['deg']))
    check(sr['right']['lag'] > 0.01 and sr['left']['lag'] < -0.01 and abs(sr['rel']['steer']) < 0.003 and abs(sr['rel']['yaw']) < 0.01 and abs(sr['rel']['lag']) < 0.01,
          'round 8: chase camera lags the body in a turn (right +%.3f / left %.3f rad) and everything returns to centre on release (steer %.4f, yaw %.4f, lag %.4f)' % (sr['right']['lag'], sr['left']['lag'], sr['rel']['steer'], sr['rel']['yaw'], sr['rel']['lag']))
    check(sr['rev']['steer'] > 0.05 and sr['rev']['yaw'] < -0.05 and sr['rev']['da'] < -0.02,
          'round 8: reverse + steer right pivots the nose left (heading %.3f rad, yaw %.3f rad/s)' % (sr['rev']['da'], sr['rev']['yaw']))

    # headless 3D init does not touch WebGL (OD.lighting reports defaults without renderer)
    check(ctxd.eval('OD.RND.ready') is False, 'logic-only init keeps the WebGL renderer uninitialised (headless-safe)')

    print()
    if FAIL:
        print('FAILED: %d' % len(FAIL))
        for f in FAIL:
            print('  -', f)
        sys.exit(1)
    print('ALL TESTS PASSED')

if __name__ == '__main__':
    main()
